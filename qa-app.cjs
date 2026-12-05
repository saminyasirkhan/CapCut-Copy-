// Drives the real app with real media, mouse and keyboard. Run: electron qa-app.cjs <output folder> <video> <video> <music>
const {app}=require('electron'),fs=require('fs'),path=require('path');
const [out,v1,v2,song]=process.argv.slice(-4);
const profile=path.join(out,'profile');app.setPath('userData',profile);fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({folder:out}));
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
const wait=ms=>new Promise(r=>setTimeout(r,ms));let failed=0;
const check=(name,ok,info='')=>{if(!ok)failed++;console.log((ok?'PASS ':'FAIL ')+name+(ok?'':'  '+JSON.stringify(info)))};
app.on('browser-window-created',(_,win)=>{
 win.setFocusable(false);win.blur(); // Keep the tester's own typing out of the test.
 const wc=win.webContents,js=code=>wc.executeJavaScript(code),cdp=(m,p)=>wc.debugger.sendCommand(m,p);
 wc.on('console-message',e=>console.log('CONSOLE',e.level,e.message));
 wc.once('did-finish-load',async()=>{try{
  const shot=async n=>{await wait(350);fs.writeFileSync(path.join(out,n+'.png'),(await wc.capturePage()).toPNG())};
  const at=sel=>js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  const press=async(x,y,modifiers=0,clicks=1)=>{for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:clicks,modifiers})};
  const click=async(sel,m)=>{const p=await at(sel);await press(p.x,p.y,m);await wait(350)};
  const key=async(k,code,vk,modifiers=0)=>{for(const type of ['rawKeyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:k,code,windowsVirtualKeyCode:vk,modifiers});await wait(450)};
  const files=async(sel,list)=>{const {root}=await cdp('DOM.getDocument');const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:sel});await cdp('DOM.setFileInputFiles',{nodeId,files:list});await wait(2500)};
  const names=()=>js(`[...document.querySelectorAll('.clip span')].map(e=>e.textContent.split('  ')[0][0]+e.textContent.slice(-5))`);
  const time=()=>js(`document.getElementById('time').textContent`);
  const rulerAt=async s=>{const p=await js(`(()=>{const r=document.getElementById('ruler').getBoundingClientRect();return {x:r.left+${s}*2*100**(document.getElementById('zoom').value/100),y:r.top+10}})()`);await press(p.x,p.y);await wait(600)};
  wc.debugger.attach();await cdp('DOM.enable');await cdp('Emulation.setFocusEmulationEnabled',{enabled:true});win.restore();win.setPosition(-6000,0);win.showInactive();await wait(700); // Off-screen, out of the tester's way.
  await shot('0-home');await click('#createProject');await shot('1-empty');
  await files('#file',[v1,v2]);let n=await names();check('import two videos',n.length===2,n);await shot('2-imported');
  const px=await js(`(()=>{const c=document.getElementById('canvas');return [...c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data].slice(0,3)})()`);check('player shows the picture after import',px.some(v=>v>30),px);
  await rulerAt(2);check('click ruler moves playhead',(await time()).startsWith('00:00:02'),await time());
  await key('b','KeyB',66,2);n=await names();check('Ctrl+B splits',n.length===3,n);
  await click('.clip:nth-child(2)');await key('Delete','Delete',46);n=await names();check('select clip, Delete key removes it',n.length===2,n);
  await click('#undo');n=await names();check('undo brings it back',n.length===3,n);
  await click('#redo');n=await names();check('redo removes again',n.length===2,n);await click('#undo');
  await click('.clip:nth-child(1)');await click('.clip:nth-child(3)',2);await click('#remove');n=await names();check('Ctrl+click two clips, trash removes both',n.length===1,n);await click('#undo');
  await rulerAt(1);await click('#cutLeft');check('delete left of playhead',(await names())[0].endsWith('00:01'),await names());await click('#undo');
  await rulerAt(1);await click('#cutRight');check('delete right of playhead',(await names())[0].endsWith('00:01'),await names());await click('#undo');
  const before=await names();
  await js(`(()=>{const t=document.getElementById('clipTrack'),a=t.children[2],b=t.children[0].getBoundingClientRect(),d=new DataTransfer(),o={bubbles:true,cancelable:true,dataTransfer:d,clientX:b.left+2,clientY:b.top+9};a.dispatchEvent(new DragEvent('dragstart',o));t.children[0].dispatchEvent(new DragEvent('dragover',o));t.children[0].dispatchEvent(new DragEvent('drop',o))})()`);
  await wait(1200);n=await names();check('drag last clip to front',n[0]===before[2]&&n[1]===before[0],{before,n});await click('#undo');
  await files('#musicFile',[song]);check('music shows on timeline',await js(`!!document.querySelector('.musicBlock')`));await shot('3-music');
  await rulerAt(1);await click('[data-tool=text]');await shot('4-text');await click('#add');
  await cdp('Input.insertText',{text:'this is my caption'});await wait(200);await js('document.activeElement.blur()');await wait(300);
  check('text typed and on timeline',await js(`document.querySelector('.layer')?.textContent`)==='this is my caption');await shot('5-caption');
  const c=await js(`(()=>{const r=document.getElementById('canvas').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height*.5}})()`);
  const m=(type,x,y)=>cdp('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:1,clickCount:1});
  await m('mousePressed',c.x,c.y);await m('mouseMoved',c.x,c.y-40);await m('mouseMoved',c.x,c.y-90);await m('mouseReleased',c.x,c.y-90);await shot('6-dragged');
  await rulerAt(0);await key(' ','Space',32);await wait(1500);const t1=await time();check('Space plays',t1>'00:00:01',t1);
  await wait(6500);const t2=await time();check('plays across cuts to the next clip',t2>'00:00:06',t2);await key(' ','Space',32);const t3=await time();await wait(400);check('Space pauses',t3===await time());
  await rulerAt(1);await files('#overlayFile',[v2]);check('overlay video goes on top',await js(`document.querySelectorAll('#mediaLayers .layer').length`)===1);await shot('6b-overlay');
  const clipCount=(await names()).length;
  await js(`(()=>{const t=document.getElementById('clipTrack'),a=t.lastChild,b=t.getBoundingClientRect(),o={bubbles:true,cancelable:true,dataTransfer:new DataTransfer(),clientX:b.left+30,clientY:b.top-12};a.dispatchEvent(new DragEvent('dragstart',o));t.dispatchEvent(new DragEvent('dragover',o));t.dispatchEvent(new DragEvent('drop',o))})()`);await wait(1200);
  check('dragging a clip up makes it an overlay',(await names()).length===clipCount-1&&await js(`document.querySelectorAll('#mediaLayers .layer').length`)===2);
  const open=()=>js(`JSON.stringify([...document.querySelectorAll('.clip,.layer')].map(e=>e.textContent))`),had=await open();
  await js(`document.getElementById('goHome').click()`);await wait(1200);check('project is on the home page',await js(`document.querySelectorAll('.project').length`)===1);
  await click('.openProject');await wait(2500);check('project reopens as it was',await open()===had,[had,await open()]);
  await js(`(()=>{const r=document.getElementById('ratio');r.value='landscape';r.onchange()})()`);await shot('7-landscape');
  await click('#export');await wait(1000);await shot('8-export');check('export screen opens',await js(`document.getElementById('exportBox').open`));
  const frames=await js(`(t=>t[1]*1800+t[2]*30+t[3])(document.getElementById('duration').textContent.split(':').map(Number))`);
  win.minimize();await click('#startExport');let info='';for(let i=0;i<200&&!/Saved|failed/.test(info);i++){await wait(200);info=await js(`document.getElementById('exportInfo').textContent`)}
  check('export saves an MP4',info.startsWith('Saved to')&&info.endsWith('.mp4'),info);const mp4=fs.readFileSync(info.slice(9));
  check('MP4 is a standard file, index first',mp4.toString('latin1',4,8)==='ftyp'&&mp4.toString('latin1',mp4.readUInt32BE(0)+4,mp4.readUInt32BE(0)+8)==='moov'&&!mp4.includes('moof'));
  const saved=mp4.readUInt32BE(mp4.indexOf('stsz')+12);check('export keeps every frame, even minimised',Math.abs(saved-frames)<=1,{saved,frames});
  win.restore();win.showInactive();await click('#closeExport');check('export screen closes',!await js(`document.getElementById('exportBox').open||document.body.classList.contains('busy')`));await click('#menuButton');await shot('9-menu');
  win.setSize(1000,640);await wait(400);await shot('10-small');
 }catch(e){failed++;console.log('ERROR',e.stack)}
 console.log(failed?failed+' FAILED':'ALL PASSED');app.exit(failed?1:0)});
});
require('./main.cjs');
