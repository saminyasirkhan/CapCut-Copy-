// The only things the editor page can ask the desktop app to do.
const {contextBridge,ipcRenderer,webUtils}=require('electron');
const actions=['makeSpeed','exportFolder','pickFolder','createFile','writeFile','finishFile','discardFile','showFile','listProjects','readProject','changeProject','copyProject','deleteProject','openFiles'];
contextBridge.exposeInMainWorld('desktop',{
 ...Object.fromEntries(actions.map(name=>[name,(...args)=>ipcRenderer.invoke(name,...args)])),
 pathOf:file=>webUtils.getPathForFile(file),
 saveProject:(id,data)=>ipcRenderer.sendSync('saveProject',id,data), // Waits, so closing the window can't cut it off.
});
