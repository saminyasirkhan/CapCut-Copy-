const {app,BrowserWindow,Menu,session}=require('electron');
const path=require('path');
// Exports freeze for a moment at the start when the graphics card encodes them; software encoding doesn't.
app.commandLine.appendSwitch('disable-accelerated-video-encode');
// Lets the speech model use several processor cores.
app.commandLine.appendSwitch('enable-features','SharedArrayBuffer');
app.whenReady().then(()=>{
 // No default menu: its Ctrl+R shortcut would reload the page and lose the edit.
 Menu.setApplicationMenu(null);
 session.defaultSession.setPermissionRequestHandler((wc,permission,callback)=>callback(['media','fullscreen'].includes(permission) && wc.getURL().startsWith('file://')));
 const win=new BrowserWindow({width:1450,height:1000,minWidth:1000,minHeight:640,icon:path.join(__dirname,'dist/clip-studio.ico'),backgroundColor:'#191919',titleBarStyle:'hidden',titleBarOverlay:{color:'#191919',symbolColor:'#d5d5d5',height:43},webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 // A minimised window stops drawing, which would leave an export with almost no frames.
 win.on('page-title-updated',(e,title)=>win.setMinimizable(!title.startsWith('Exporting')));
 win.loadFile(path.join(__dirname,'dist/index.html'));
});
app.on('window-all-closed',()=>app.quit());
