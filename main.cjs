const {app,BrowserWindow,Menu,dialog,ipcMain,session,shell}=require('electron');
const fs=require('fs'),path=require('path');
let win;
// Two copies of the app could save over each other's projects.
if(!app.requestSingleInstanceLock())app.exit();
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
// Lets the speech model use several processor cores.
app.commandLine.appendSwitch('enable-features','SharedArrayBuffer');

// ---------- Saving exports ----------
// Videos go to disk as they're made, so a long one doesn't fill up the memory.
const open=new Map(),saved=new Set(),settings=()=>path.join(app.getPath('userData'),'settings.json');
function exportFolder(){
 try{const {folder}=JSON.parse(fs.readFileSync(settings(),'utf8'));if(fs.statSync(folder).isDirectory())return folder}catch{}
 return app.getPath('videos');
}
async function discardFile(id){const f=open.get(id);if(f){open.delete(id);await f.handle.close();await fs.promises.rm(f.file,{force:true})}}
const actions={
 exportFolder,discardFile,
 async pickFolder(){
  const {canceled,filePaths}=await dialog.showOpenDialog(win,{title:'Export to',defaultPath:exportFolder(),properties:['openDirectory','createDirectory']});
  if(!canceled)fs.writeFileSync(settings(),JSON.stringify({folder:filePaths[0]}));
  return exportFolder();
 },
 // keep: put it with the app's own files instead of the export folder.
 async createFile(name,keep){
  const folder=keep?path.join(app.getPath('userData'),'recordings'):exportFolder();if(keep)fs.mkdirSync(folder,{recursive:true});
  const {name:base,ext}=path.parse(path.basename(name));
  for(let n=0;;n++){
   const file=path.join(folder,base+(n?` (${n})`:'')+ext);
   try{const handle=await fs.promises.open(file,'wx'),id=handle.fd+':'+Date.now();open.set(id,{handle,file});return {id,file}}
   catch(e){if(e.code!=='EEXIST')throw e} // Never replace an earlier export.
  }
 },
 async writeFile(id,data,position){await open.get(id).handle.write(data,0,data.length,position)},
 async finishFile(id){const f=open.get(id);open.delete(id);await f.handle.close();saved.add(f.file)},
 showFile(file){if(saved.has(file))shell.showItemInFolder(file)},
};

// ---------- Projects ----------
// One small file each. They point to your videos rather than copying them.
const projectFile=id=>{if(!/^[0-9]+$/.test(id))throw Error('Unknown project');return path.join(app.getPath('userData'),'projects',id+'.json')};
const readProject=id=>JSON.parse(fs.readFileSync(projectFile(id),'utf8'));
function writeProject(id,data){
 const file=projectFile(id);fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file+'.new',JSON.stringify(data));fs.renameSync(file+'.new',file); // A crash can't leave half a project.
}
ipcMain.on('saveProject',(e,id,data)=>{try{writeProject(id,{...data,saved:Date.now()});e.returnValue=''}catch(error){e.returnValue=error.message}});
Object.assign(actions,{
 readProject,
 listProjects(){
  let names=[];try{names=fs.readdirSync(path.dirname(projectFile('0')))}catch{}
  return names.filter(n=>n.endsWith('.json')).flatMap(n=>{
   try{const id=n.slice(0,-5),{name,length,size,thumb,trashed,saved}=readProject(id);return [{id,name,length,size,thumb,trashed,saved}]}catch{return []}
  }).sort((a,b)=>b.saved-a.saved);
 },
 changeProject(id,changes){writeProject(id,{...readProject(id),...changes})},
 copyProject(id,name){writeProject(String(Date.now()),{...readProject(id),name,saved:Date.now()})},
 deleteProject:id=>shell.trashItem(projectFile(id)),
 // Puts files back into the page's #reopen box, the way choosing them by hand would. Web pages can't open
 // a file from its path, and this avoids copying whole videos into memory.
 async openFiles(files){
  for(const [i,file] of files.entries())if(!fs.existsSync(file)){
   const name=path.basename(file),{response}=await dialog.showMessageBox(win,{type:'question',message:`${name} has been moved, renamed or deleted.`,detail:'It was in '+path.dirname(file),buttons:['Find it','Cancel'],cancelId:1});
   if(response)return null;
   const {canceled,filePaths}=await dialog.showOpenDialog(win,{title:'Find '+name,properties:['openFile']});
   if(canceled)return null;
   files[i]=filePaths[0];
  }
  const page=win.webContents.debugger,attached=page.isAttached();if(!attached)page.attach('1.3');
  try{
   const {result}=await page.sendCommand('Runtime.evaluate',{expression:"document.getElementById('reopen')"});
   await page.sendCommand('DOM.setFileInputFiles',{files,objectId:result.objectId});
  }finally{if(!attached)page.detach()}
  return files;
 },
});
actions.makeSpeed=(file,start,end,points,pitch)=>require('./speed.cjs').makeSpeed(path.join(app.getPath('userData'),'recordings'),file,start,end,points,pitch);
for(const [name,action] of Object.entries(actions))ipcMain.handle(name,(e,...args)=>action(...args));

app.whenReady().then(()=>{
 // No default menu: its Ctrl+R shortcut would reload the page and lose the edit.
 Menu.setApplicationMenu(null);
 session.defaultSession.setPermissionRequestHandler((wc,permission,callback)=>callback(['media','fullscreen'].includes(permission) && wc.getURL().startsWith('file://')));
 win=new BrowserWindow({width:1450,height:1000,minWidth:1000,minHeight:640,icon:path.join(__dirname,'dist/clip-studio.ico'),backgroundColor:'#191919',titleBarStyle:'hidden',titleBarOverlay:{color:'#191919',symbolColor:'#d5d5d5',height:43},webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 win.loadFile(path.join(__dirname,'dist/index.html'));
});
app.on('window-all-closed',async()=>{await Promise.allSettled([...open.keys()].map(discardFile));app.quit()});
