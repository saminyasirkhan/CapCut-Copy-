const {app,BrowserWindow,Menu,dialog,ipcMain,session,shell}=require('electron');
const fs=require('fs'),path=require('path');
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
  const {canceled,filePaths}=await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(),{title:'Export to',defaultPath:exportFolder(),properties:['openDirectory','createDirectory']});
  if(!canceled)fs.writeFileSync(settings(),JSON.stringify({folder:filePaths[0]}));
  return exportFolder();
 },
 async createFile(name){
  const {name:base,ext}=path.parse(path.basename(name));
  for(let n=0;;n++){
   const file=path.join(exportFolder(),base+(n?` (${n})`:'')+ext);
   try{const handle=await fs.promises.open(file,'wx'),id=handle.fd+':'+Date.now();open.set(id,{handle,file});return {id,file}}
   catch(e){if(e.code!=='EEXIST')throw e} // Never replace an earlier export.
  }
 },
 async writeFile(id,data,position){await open.get(id).handle.write(data,0,data.length,position)},
 async finishFile(id){const f=open.get(id);open.delete(id);await f.handle.close();saved.add(f.file)},
 showFile(file){if(saved.has(file))shell.showItemInFolder(file)},
};
for(const [name,action] of Object.entries(actions))ipcMain.handle(name,(e,...args)=>action(...args));

app.whenReady().then(()=>{
 // No default menu: its Ctrl+R shortcut would reload the page and lose the edit.
 Menu.setApplicationMenu(null);
 session.defaultSession.setPermissionRequestHandler((wc,permission,callback)=>callback(['media','fullscreen'].includes(permission) && wc.getURL().startsWith('file://')));
 const win=new BrowserWindow({width:1450,height:1000,minWidth:1000,minHeight:640,icon:path.join(__dirname,'dist/clip-studio.ico'),backgroundColor:'#191919',titleBarStyle:'hidden',titleBarOverlay:{color:'#191919',symbolColor:'#d5d5d5',height:43},webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 win.loadFile(path.join(__dirname,'dist/index.html'));
});
app.on('window-all-closed',async()=>{await Promise.allSettled([...open.keys()].map(discardFile));app.quit()});
