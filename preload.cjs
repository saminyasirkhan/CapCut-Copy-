// The only things the editor page can ask the desktop app to do.
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',Object.fromEntries(['exportFolder','pickFolder','createFile','writeFile','finishFile','discardFile','showFile'].map(name=>[name,(...args)=>ipcRenderer.invoke(name,...args)])));
