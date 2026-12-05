import {drawTransition,transitionUI,transitionTypes} from './transitions.js';
import {speedUI} from './speed-ui.js';
import {timeline,timelineCaptions,musicTime} from './timeline.js';
import {captionLayout,canvasPoint} from './caption-layout.js';
import {render,videoCodecs} from './export.js';
import {freeName,loadProjects,onOpen} from './home.js';
import {isOn,mediaBox,pictureOf,playLayers,rows} from './layers.js';
import {cleanVoice} from './voice.js';

const $=id=>document.getElementById(id);
const video=$('video'),canvas=$('canvas'),ctx=canvas.getContext('2d',{alpha:false});
const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));

const styles=[{name:'Classic',font:'Arial',weight:700},{name:'TikTok',font:'Metropolis, Arial',weight:600,size:.085,line:.98,crisp:true},{name:'BIG ENERGY',font:'Arial',weight:900,upper:true,stroke:10},{name:'Neon',font:'Arial',weight:700,glow:true},{name:'The Highlight',font:'Arial',weight:700,bg:'#c7f18e',ink:'#16210e'},{name:'Editorial',font:'Georgia',weight:400},{name:'Typewriter',font:'monospace',weight:500,bg:'#111111'},{name:'Pop',font:'Arial',weight:900,upper:true,shadow:'#ec4785',stroke:5},{name:'Cinema',font:'Georgia',weight:400,italic:true},{name:'Subtitle',font:'Arial',weight:400,bg:'#000000bb',small:true},{name:'Sticker',font:'Arial',weight:900,bg:'#ffffff',ink:'#171717',italic:true}];

// media: imported files. clips: pieces of them, in timeline order.
// A clip's start/end and its captions' times are seconds in the source file.
// layers: text, videos and photos on top, lowest first (see layers.js). style and colour are for auto captions.
let updateSpeed=()=>{},updateTransitions=()=>{};
let media=[],clips=[],layers=[],selected=-1,playhead=0,style=0,colour='#ffffff',musicStart=0;
// captionSize: how big auto captions are, 1 is normal. captionSpot: where they all go once moved together, or null.
let captionSize=1,captionSpot=null;
let playing=false,switching=false,busy=false;
const picked=new Set(); // selected clips and layers
const pickedLayer=()=>layers.find(l=>picked.has(l));
const now=()=>Math.min(playhead,Math.max(0,total()-.001));
const current=()=>clips[selected];
const total=()=>clips.reduce((sum,c)=>sum+c.end-c.start,0);
const offsetOf=i=>timeline(clips)[i]?.offset||0;

// ---------- Messages and busy state ----------
let toastTimer;
function status(text){
 $('status').textContent=text;$('status').classList.add('show');clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>{if(!busy)$('status').classList.remove('show')},6000);
}
function lock(on){
 busy=on;updateSpeed();updateTransitions();document.body.classList.toggle('busy',on);
 if(!on){clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('status').classList.remove('show'),6000)}
 refreshButtons();
}
let stopTask=null;
function setStop(label,action){stopTask=action;$('stopTask').hidden=!action;$('stopTask').textContent=label||''}
$('stopTask').onclick=()=>stopTask?.();

// ---------- Undo ----------
const copyClip=c=>({...c,captions:c.captions.map(t=>({...t,position:t.position&&{...t.position}}))});
const copyLayer=l=>({...l,position:{...l.position}});
const snapshot=()=>({clips:clips.map(copyClip),layers:layers.map(copyLayer),musicStart,captionSpot,hiddenMedia:media.filter(m=>m.hidden)});
const fingerprint=s=>JSON.stringify([s.clips.map(c=>[media.indexOf(c.src),c.start,c.end,c.captions,c.transitionOut]),s.layers.map(({src,...l})=>[media.indexOf(src),l]),s.musicStart,s.captionSpot,s.hiddenMedia.map(m=>media.indexOf(m))]);
let history=[snapshot()],step=0;
function commit(){
 const state=snapshot();if(fingerprint(state)===fingerprint(history[step]))return;
 history=[...history.slice(Math.max(0,step-99),step+1),state];step=history.length-1;refreshButtons();
}
async function travel(to){
 if(busy||!history[to])return;
 pause();step=to;clips=history[step].clips.map(copyClip);layers=history[step].layers.map(copyLayer);musicStart=history[step].musicStart;captionSpot=history[step].captionSpot;
 for(const m of media)m.hidden=history[step].hiddenMedia.includes(m);
 refreshMedia();picked.clear();await settle();
}
$('undo').onclick=()=>travel(step-1);
$('redo').onclick=()=>travel(step+1);

// ---------- Moving the playhead ----------
function once(el,type,ms=15000){
 return new Promise((resolve,reject)=>{
  const finish=(done,value)=>{clearTimeout(timer);el.removeEventListener(type,ok);el.removeEventListener('error',bad);done(value)};
  const ok=()=>finish(resolve),bad=()=>finish(reject,Error('This file could not be opened'));
  const timer=setTimeout(()=>finish(reject,Error('The video took too long to respond')),ms);
  el.addEventListener(type,ok);el.addEventListener('error',bad);
 });
}
async function seekSource(t,force){
 if(!force&&Math.abs(video.currentTime-t)<.001)return;
 const seeked=once(video,'seeked');video.currentTime=t;await seeked;
}
async function showClip(i,at){
 const c=clips[i];if(!c)return;
 switching=true;let loaded=false;
 try{
  selected=i;playhead=offsetOf(i)+at-c.start;
  if(video.srcObject||video.src!==c.src.url){
   video.pause();video.srcObject=null;video.muted=false;
   const ready=once(video,'loadeddata');video.src=c.src.url;video.load();await ready;loaded=true;
  }
  await seekSource(at,loaded); // A new video has no picture to draw until it has been sought.
 }finally{switching=false}
 refreshDetails();
 if(listed!==c)refreshCaptions(); // Rebuilding the list would interrupt typing in it.
}
// Dragging the playhead asks for many positions; only the newest one matters.
let wanted=null,moving=null;
async function seekTo(t){
 if(!clips.length)return;
 wanted=clamp(t,0,total());
 return moving??=(async()=>{
  try{
   while(wanted!==null&&clips.length){
    const t=wanted;wanted=null;
    const list=timeline(clips);let i=list.findIndex(x=>t<x.offset+x.duration);if(i<0)i=clips.length-1;
    await showClip(i,clips[i].start+Math.min(t-list[i].offset,list[i].duration));
   }
  }finally{wanted=null;moving=null}
 })();
}
// Call after the clip list changes: redraws, then shows whatever is now under the playhead.
async function settle(){
 for(const c of picked)if(!clips.includes(c)&&!layers.includes(c))picked.delete(c);
 if(!clips.length){selected=-1;playhead=0;video.pause();video.removeAttribute('src');video.load()}
 else selected=clamp(selected,0,clips.length-1);
 refresh();
 try{await seekTo(playhead)}catch(e){status(e.message)}
 refresh();
}

// ---------- Playback ----------
const music=new Audio();music.preload='auto';
let musicURL=null,musicFile=null,musicPath='',audioContext,speech,cleaner,clipGain,musicGain;
let cleaning=false; // Whether "Clean up voice" is on.
async function setupAudio(){
 audioContext??=new AudioContext({sampleRate:48000,latencyHint:'balanced'});await audioContext.resume(); // The voice cleaner needs 48 kHz.
 if(!clipGain){
  const wire=(source,gain)=>{source.connect(gain).connect(audioContext.destination);return gain};
  speech=audioContext.createMediaElementSource(video);clipGain=wire(speech,audioContext.createGain());
  musicGain=wire(audioContext.createMediaElementSource(music),audioContext.createGain());
 }
 if(cleaning)cleaner??=await cleanVoice(audioContext,clipGain);
 speech.disconnect();speech.connect(cleaning?cleaner:clipGain);
 setVolumes();
}
function setVolumes(){
 for(const [id,gain] of [['voiceVolume',clipGain],['musicVolume',musicGain]]){if(gain)gain.gain.value=$(id).value/100;$(id+'Value').textContent=$(id).value+'%'}
}
$('voiceVolume').oninput=$('musicVolume').oninput=setVolumes;
function setCleaning(on){cleaning=on;$('cleanVoice').setAttribute('aria-pressed',on)}
$('cleanVoice').onclick=async()=>{
 setCleaning(!cleaning);status(cleaning?'Voice clean-up is on. Press play to hear it.':'Voice clean-up is off.');
 if(playing)try{await setupAudio()}catch(e){setCleaning(false);status('Voice clean-up did not work: '+e.message)}
};
async function startMusic(){
 if(!musicURL||playhead<musicStart)return;
 if(!Number.isFinite(music.duration))await once(music,'loadedmetadata');
 music.loop=$('musicLoop').checked;music.currentTime=musicTime(playhead-musicStart,music.duration,music.loop);
 if(music.loop||playhead-musicStart<music.duration)await music.play();
}
function showPlaying(on){
 playing=on;$('play').querySelector('use').setAttribute('href',on?'#i-pause':'#i-play');$('play').setAttribute('aria-label',on?'Pause':'Play');
}
function pause(){showPlaying(false);video.pause();music.pause()}
async function play(){
 if(busy||!clips.length)return;
 if(playing)return pause();
 try{
  if(playhead>=total()-.05)await seekTo(0);
  await setupAudio();await video.play();showPlaying(true);await startMusic();
 }catch(e){pause();status('Playback failed: '+e.message)}
}
async function playNext(){
 const from=current(),next=clips[selected+1];
 if(!next){pause();playhead=total();return}
 // Two halves of a split clip run straight on without a reload.
 if(next.src===from.src&&Math.abs(next.start-from.end)<.02&&!video.ended){selected++;refreshDetails();refreshCaptions();return}
 try{
  video.pause();music.pause();await seekTo(offsetOf(selected+1));
  if(playing){await video.play();await startMusic()}
 }catch(e){pause();status(e.message)}
}
$('play').onclick=play;

// ---------- Drawing ----------
const activeCaption=()=>current()?.captions.find(c=>video.currentTime>=c.start&&video.currentTime<c.end);
// Text layers each have their own look. Auto captions share one.
const isText=c=>'color' in c,lookOf=c=>isText(c)?[styles.find(s=>s.name===c.style)||styles[0],c.color]:[styles[style],colour];
const boxFor=(c,out=ctx)=>c.src?mediaBox(c,canvas.width,canvas.height):captionLayout(out,c.text,lookOf(c)[0],canvas.width,canvas.height,c.position||(isText(c)?null:captionSpot),+$('position').value,isText(c)?c.size:captionSize);
// zoom: how much bigger this canvas is than the player's. Shadows don't scale by themselves.
function drawCaption(c,ctx,zoom=1){
 const [s,colour]=lookOf(c);ctx.save();ctx.scale(zoom,zoom);
 const {size,lines,x,y,lh}=boxFor(c,ctx);ctx.textAlign='center';ctx.textBaseline='middle';
 lines.forEach((line,i)=>{
  const cy=y+(i-(lines.length-1)/2)*lh,width=ctx.measureText(line).width;
  if(s.bg){ctx.fillStyle=s.bg;ctx.fillRect(x-width/2-size*.3,cy-lh/2,width+size*.6,lh)}
  ctx.lineJoin='round';ctx.strokeStyle='#121212';ctx.lineWidth=s.stroke||size*.1;
  if(s.glow){ctx.shadowColor=colour;ctx.shadowBlur=25*zoom}
  else if(s.shadow){ctx.shadowColor=s.shadow;ctx.shadowOffsetX=ctx.shadowOffsetY=5*zoom}
  else if(!s.crisp){ctx.shadowColor='#000';ctx.shadowBlur=5*zoom}
  if(!s.bg)ctx.strokeText(line,x,cy);
  ctx.fillStyle=s.ink&&colour==='#ffffff'?s.ink:colour;ctx.fillText(line,x,cy);
 });
 ctx.restore();
}
function drawText(out,caption,t,zoom){
 if(caption)drawCaption(caption,out,zoom);
 for(const l of layers)if(!l.src&&isOn(l,t))drawCaption(l,out,zoom);
}
const pad=n=>String(Math.floor(n)).padStart(2,'0');
const timecode=t=>{const frames=Math.round(t*30);return [frames/108000,frames/1800%60,frames/30%60,frames%30].map(pad).join(':')};
const short=t=>`${pad(Math.round(t)/60)}:${pad(Math.round(t)%60)}`;
let before=0;
function tick(){
 const w=canvas.width,h=canvas.height,c=current();
 if(c&&!switching&&!video.paused){
  playhead=offsetOf(selected)+clamp(video.currentTime-c.start,0,c.end-c.start);
  if(playing&&video.currentTime>=c.end-.01)playNext();
  followPlayhead();
 }else if(c&&!switching&&playing&&video.ended)playNext();
 // Keep the last frame up while the next clip loads, so cuts don't flash black.
 if(video.readyState>=2){
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
  const vw=video.videoWidth,vh=video.videoHeight,r=$('fit').value==='cover'?Math.max(w/vw,h/vh):Math.min(w/vw,h/vh);
  ctx.drawImage(video,(w-vw*r)/2,(h-vh*r)/2,vw*r,vh*r);
  if(!video.srcObject){
   for(const l of layers)if(l.src&&isOn(l,now())){const p=pictureOf(l),b=boxFor(l);if(p)ctx.drawImage(p,b.left,b.top,b.width,b.height)}
   drawText(ctx,activeCaption(),now());drawTransition(ctx,clips,now());
  }
 }
 playLayers(layers,now(),playing&&!video.paused,$('voiceVolume').value/100);
 if(playing&&before<musicStart&&playhead>=musicStart)startMusic().catch(()=>{});
 before=playhead;showSelection();
 $('time').textContent=timecode(playhead);
 $('playhead').style.transform=`translateX(${playhead*scale()}px)`;
 requestAnimationFrame(tick);
}

// ---------- Timeline ----------
const scale=()=>2*100**($('zoom').value/100); // pixels per second, 2 to 200
function followPlayhead(){
 const box=$('tracks'),x=playhead*scale()+$('lane').offsetLeft;
 if(x>box.scrollLeft+box.clientWidth-30||x<box.scrollLeft)box.scrollLeft=x-100;
}
// Zooms out when the video doesn't fit. A fresh one also zooms in, so short videos aren't tiny.
function fitTimeline(isFresh){
 const room=($('tracks').clientWidth-160)*.9,length=total();
 if(room>0&&length&&(isFresh||length*scale()>room))$('zoom').value=clamp(Math.log(room/length/2)/Math.log(100)*100,0,85);
}
function block(className,text,left,width){
 const el=document.createElement('div');el.className=className;el.textContent=el.title=text;el.style.left=left+'px';el.style.width=Math.max(3,width)+'px';return el;
}
function refreshTimeline(){
 const px=scale(),length=total(),has=clips.length>0;
 $('emptyTrack').hidden=has;$('clipTrack').hidden=!has;$('duration').textContent=timecode(length);canvas.hidden=!has&&!video.srcObject;

 $('clipTrack').replaceChildren(...clips.map((c,i)=>{
  const el=document.createElement('div'),name=document.createElement('span');
  el.className='clip'+(picked.has(c)?' picked':'');el.draggable=true;el.title=c.src.name;
  el.style.width=(c.end-c.start)*px+'px';if(c.src.thumb)el.style.backgroundImage=`url(${c.src.thumb})`;
  name.textContent=`${c.src.name}  ${short(c.end-c.start)}${c.speedConfig?"   "+(c.speedConfig.curve?c.speedConfig.preset+" curve":c.speedConfig.points[0]+" "):""}`;el.append(name);
  if(c.transitionOut&&i<clips.length-1){const badge=document.createElement('b');badge.className='transitionBadge';badge.textContent='><';badge.title=transitionTypes[c.transitionOut.type];el.append(badge)}
  el.onclick=e=>{
   if(busy)return;
   if(e.ctrlKey||e.shiftKey){picked.has(c)?picked.delete(c):picked.add(c)}
   else{picked.clear();picked.add(c);pause();seekTo(offsetOf(i)+(e.clientX-el.getBoundingClientRect().left)/px).catch(err=>status(err.message))}
   refreshTimeline();refreshButtons();refreshDetails();
  };
  el.ondragstart=e=>{dragged={clip:c};e.dataTransfer.effectAllowed='move'};el.ondragend=endDrag;
  return el;
 }));

 const words=timelineCaptions(clips);$('textTrack').hidden=!words.length;
 $('textTrack').replaceChildren(...words.map(t=>{
  const el=block('textBlock',t.text,t.start*px,(t.end-t.start)*px);
  el.onclick=()=>{if(busy)return;pause();seekTo(t.start+.01).catch(err=>status(err.message));openTool('captions','edit')};return el;
 }));

 layerTrack($('textLayers'),layers.filter(l=>!l.src),29);layerTrack($('mediaLayers'),layers.filter(l=>l.src),43);
 $('musicTrack').hidden=!musicURL||!has;
 if(musicURL&&has){
  const song={start:musicStart,end:$('musicLoop').checked||!music.duration?length:Math.min(length,musicStart+music.duration)};
  const el=block('musicBlock',$('musicName').textContent,song.start*px,(song.end-song.start)*px);
  if(musicWave){el.style.backgroundImage=`url(${musicWave})`;el.style.backgroundSize=`${music.duration*px}px 100%`;el.style.backgroundRepeat=$('musicLoop').checked?'repeat-x':'no-repeat'}
  draggable(el,song,()=>openTool('audio','music'),()=>{musicStart=song.start});$('musicTrack').replaceChildren(el);
 }

 const gap=[1,2,5,10,15,30,60,120,300,600].find(s=>s*px>=80)||1800,marks=[];
 const end=Math.max(length,($('tracks').clientWidth-120)/px);
 if(has)for(let t=0;t<=end;t+=gap){const m=document.createElement('span');m.textContent=short(t);m.style.left=t*px+'px';marks.push(m)}
 $('ruler').replaceChildren(...marks);
 $('lane').style.width=length*px+60+'px';
}
function layerTrack(track,list,height){
 const placed=rows(list),top=Math.max(-1,...placed.map(p=>p.row)),px=scale();
 track.hidden=!list.length||!clips.length;track.style.height=(top+1)*height-3+'px';
 track.replaceChildren(...placed.map(({l,row})=>{
  const el=block('layer'+(l.src?' media':'')+(picked.has(l)?' picked':''),l.src?l.src.name:l.text,l.start*px,(l.end-l.start)*px);
  el.style.top=(top-row)*height+'px';
  if(l.src){const name=document.createElement('span');name.textContent=l.src.name;el.replaceChildren(name);if(l.src.thumb)el.style.backgroundImage=`url(${l.src.thumb})`}
  draggable(el,l,e=>{choose(l);seekTo(clamp((e.clientX-track.getBoundingClientRect().left)/px,l.start,l.end-.01)).catch(err=>status(err.message))});
  return el;
 }));
}
// Moves a layer's start without shifting what it shows.
function trimStart(l,t){if(l.src)l.from+=t-l.start;l.start=t}
// Drag a block to move it, or its ends to change its length. It sticks to the playhead and the ends of other things.
function draggable(el,l,click,moveMusic){
 el.onpointerdown=e=>{
  if(busy||e.button)return;pause();
  const px=scale(),box=el.getBoundingClientRect(),x=e.clientX,was={...l},length=l.end-l.start,video=l.src&&!l.src.image;
  const marks=[0,total(),playhead,...timeline(clips).map(c=>c.offset),...layers.filter(o=>o!==l).flatMap(o=>[o.start,o.end])];
  const pull=t=>{const near=marks.reduce((a,b)=>Math.abs(b-t)<Math.abs(a-t)?b:a);return Math.abs(near-t)*px<7?near-t:0};
  const atEnd=!moveMusic&&box.right-x<8,atStart=!moveMusic&&!atEnd&&x-box.left<8;let moved=false;
  el.setPointerCapture(e.pointerId);
  el.onpointermove=m=>{
   if(!moved&&Math.abs(m.clientX-x)<4)return;moved=true;
   const by=(m.clientX-x)/px,start=was.start+by,end=was.end+by;
   if(atStart)trimStart(l,clamp(start+pull(start),video?Math.max(0,was.start-was.from):0,was.end-.1));
   else if(atEnd)l.end=clamp(end+pull(end),l.start+.1,video?Math.min(total(),l.start+l.src.duration-l.from):total());
   else{l.start=clamp(start+(pull(start)||!moveMusic&&pull(end)),0,Math.max(0,total()-(moveMusic?.5:length)));l.end=l.start+length}
   el.style.left=l.start*px+'px';el.style.width=(l.end-l.start)*px+'px';
  };
  el.onlostpointercapture=()=>{
   el.onpointermove=el.onlostpointercapture=null;if(!moved)return click(e);
   if(moveMusic)moveMusic();else{picked.clear();picked.add(l)}
   commit();refresh();
  };
 };
}
$('zoom').oninput=refreshTimeline;
for(const [id,by] of [['zoomOut',-8],['zoomIn',8]])$(id).onclick=()=>{$('zoom').value=+$('zoom').value+by;refreshTimeline();followPlayhead()};
addEventListener('resize',refreshTimeline);

function scrub(e){if(busy||!clips.length)return;pause();seekTo((e.clientX-$('ruler').getBoundingClientRect().left)/scale()).catch(err=>status(err.message))}
$('ruler').onpointerdown=e=>{$('ruler').setPointerCapture(e.pointerId);scrub(e)};
$('ruler').onpointermove=e=>{if($('ruler').hasPointerCapture(e.pointerId))scrub(e)};

// ---------- Drag and drop: files, library items and clips all land on the timeline ----------
let dragged=null;
function endDrag(){dragged=null;$('dropLine').hidden=$('overlayHint').hidden=true;document.body.classList.remove('dropping')}
function dropIndex(x){
 const mid=[...$('clipTrack').children].findIndex(el=>{const r=el.getBoundingClientRect();return x<r.left+r.width/2});
 return mid<0?clips.length:mid;
}
const above=e=>clips.length&&$('tracks').contains(e.target)&&e.clientY<$('clipTrack').getBoundingClientRect().top;
document.addEventListener('dragover',e=>{
 e.preventDefault();if(busy)return;
 document.body.classList.toggle('dropping',!dragged?.clip);
 const over=$('tracks').contains(e.target)&&clips.length&&!above(e);$('dropLine').hidden=!over;$('overlayHint').hidden=!above(e);
 if(over)$('dropLine').style.left=offsetOf(dropIndex(e.clientX))*scale()+(dropIndex(e.clientX)===clips.length?total()*scale():0)+'px';
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)endDrag()});
document.addEventListener('drop',e=>{
 e.preventDefault();const item=dragged,onTimeline=$('tracks').contains(e.target),onTop=above(e);endDrag();if(busy)return;
 if(onTop){
  const t=Math.max(0,(e.clientX-$('clipTrack').getBoundingClientRect().left)/scale());
  if(e.dataTransfer.files.length)addFiles([...e.dataTransfer.files],0,t);
  else if(item?.media)addOverlay(item.media,t);
  else if(item?.clip)liftClip(item.clip,t);
  return;
 }
 const at=onTimeline?dropIndex(e.clientX):clips.length;
 if(e.dataTransfer.files.length)addFiles([...e.dataTransfer.files],at);
 else if(item?.media&&onTimeline)insertMedia([item.media],at);
 else if(item?.clip&&onTimeline)moveClip(item.clip,at);
});
async function moveClip(c,to){
 const from=clips.indexOf(c);if(from<0||to===from||to===from+1)return;
 pause();clips.splice(from,1);clips.splice(to>from?to-1:to,0,c);
 selected=clips.indexOf(c);playhead=offsetOf(selected);commit();await settle();
}

// ---------- Importing ----------
async function inspectPhoto(file){
 const url=URL.createObjectURL(file),image=new Image();image.src=url;
 try{await image.decode()}catch{URL.revokeObjectURL(url);throw Error('This photo could not be opened. Try a JPG or PNG')}
 const t=document.createElement('canvas');t.height=96;t.width=Math.max(1,Math.round(96*image.width/image.height));t.getContext('2d').drawImage(image,0,0,t.width,t.height);
 return {file,url,name:file.name,path:desktop.pathOf(file)||await keep(file,file.name),duration:5,aspect:image.width/image.height,thumb:t.toDataURL('image/jpeg',.7),image};
}
async function inspect(file){
 if(file.type.startsWith('image/'))return inspectPhoto(file);
 const el=document.createElement('video'),url=URL.createObjectURL(file);el.muted=true;el.preload='auto';
 try{
  const ready=once(el,'loadeddata');el.src=url;await ready;
  // Camera recordings don't store their length; jumping to the end reveals it.
  if(!Number.isFinite(el.duration)){const found=once(el,'durationchange');el.currentTime=1e10;await found}
  if(!(el.duration>0)||!el.videoWidth)throw Error('No video found in this file');
  const name=file.name||'Camera recording',item={file,url,name,path:file.name&&desktop.pathOf(file)||await keep(file,name),duration:el.duration,aspect:el.videoWidth/el.videoHeight,thumb:''};
  try{
   const seeked=once(el,'seeked',5000);el.currentTime=Math.min(1,el.duration/3);await seeked;
   const t=document.createElement('canvas');t.height=96;t.width=Math.round(96*el.videoWidth/el.videoHeight);
   t.getContext('2d').drawImage(el,0,0,t.width,t.height);item.thumb=t.toDataURL('image/jpeg',.7);
  }catch{} // A missing thumbnail is no reason to refuse the video.
  return item;
 }catch(e){URL.revokeObjectURL(url);throw e}
 finally{el.removeAttribute('src');el.load()}
}
// Camera recordings aren't on the disk yet, and a saved project needs them to be.
async function keep(file,name){
 const {id,file:path}=await desktop.createFile(name+(file.type.startsWith('video/webm')?'.webm':''),true);
 for(let at=0;at<file.size;at+=2**24)await desktop.writeFile(id,new Uint8Array(await file.slice(at,at+2**24).arrayBuffer()),at);
 await desktop.finishFile(id);return path;
}
// onTop: the time to lay them over the main video, instead of adding them to it.
async function addFiles(files,at=clips.length,onTop=null){
 if(busy||!files.length)return;
 if(!project)await newProject(); // Dropped on the home page.
 const songs=files.filter(f=>f.type.startsWith('audio/')),videos=files.filter(f=>!f.type.startsWith('audio/')),added=[],errors=[];
 if(songs.length)setMusic(songs[0]);
 if(!videos.length)return;
 pause();lock(true);status('Importing…');
 try{for(const f of videos)try{added.push(await inspect(f))}catch(e){errors.push(`${f.name}: ${e.message}`)}}
 finally{lock(false)}
 media.push(...added);refreshMedia();
 const main=onTop===null?added.filter(m=>!m.image):[];
 if(main.length)await insertMedia(main,at);
 for(const m of added)if(!main.includes(m)&&!addOverlay(m,onTop??playhead))errors.push('Add a video first, then put photos and overlays on top of it');
 if(errors.length)status(errors.join('; '));else $('status').classList.remove('show');
}
function addLayer(l){
 if(busy||!clips.length)return null;
 pause();layers.push({id:Math.random(),size:1,position:{x:.5,y:.5},...l});choose(layers.at(-1));commit();return layers.at(-1);
}
function addOverlay(src,t){
 const start=clamp(t,0,Math.max(0,total()-1)),size=Math.min(.5,.5*canvas.height/canvas.width*src.aspect);
 return addLayer({src,from:0,volume:1,size,start,end:Math.min(total(),start+src.duration)});
}
// Takes a clip out of the main video and lays it on top.
async function liftClip(c,t){
 if(clips.length===1){status('The main video needs at least one clip. Import another to put on top of it.');return}
 clips.splice(clips.indexOf(c),1);
 const l=addOverlay(c.src,t);l.from=c.start;l.end=Math.min(total(),l.start+c.end-c.start);
 // addLayer saved an undo step before the clip's own trim was applied.
 history[step]=snapshot();await settle();
}
async function insertMedia(items,at){
 if(busy)return;pause();
 const fresh=items.map(src=>({src,start:0,end:src.duration,captions:[]}));
 clips.splice(at,0,...fresh);selected=at;playhead=offsetOf(at);picked.clear();picked.add(fresh[0]);
 commit();fitTimeline(clips.length===fresh.length);await settle();
}
// Keep the source available to timeline clips and undo; removing a library card never deletes a file.
function removeMedia(m){
 if(busy||m.hidden||!media.includes(m))return;
 m.hidden=true;commit();refreshMedia();saveProject();
 status('Removed from media. Timeline clips are kept. Undo to restore.');
}
function refreshMedia(){
 const visible=media.filter(m=>!m.hidden);
 $('mediaDrop').classList.toggle('hasMedia',visible.length>0);
 $('mediaList').replaceChildren(...visible.map(m=>{
  const item=document.createElement('div'),thumb=document.createElement('div'),length=document.createElement('span'),add=document.createElement('button'),name=document.createElement('p');
  item.className='mediaItem';item.draggable=true;item.tabIndex=0;item.title=m.name;item.setAttribute('aria-label',m.name+' — press Delete to remove from media');thumb.className='thumb';if(m.thumb)thumb.style.backgroundImage=`url(${m.thumb})`;
  item.onclick=e=>{if(!e.target.closest('button'))item.focus()};
  item.onkeydown=e=>{if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();e.stopPropagation();if(!e.repeat)removeMedia(m)}};
  length.textContent=short(m.duration);name.textContent=m.name;add.innerHTML='<svg><use href="#i-plus"/></svg>';add.title='Add to timeline';add.setAttribute('aria-label','Add '+m.name+' to timeline');
  add.onclick=()=>m.image?addOverlay(m,playhead)||status('Add a video first. Photos go on top of it.'):insertMedia([m],clips.length);
  const top=document.createElement('button');top.className='onTop';top.innerHTML='<svg><use href="#i-layers"/></svg>';top.title='Put on top of the video';top.setAttribute('aria-label',`Put ${m.name} on top of the video`);top.hidden=!!m.image;
  top.onclick=()=>addOverlay(m,playhead)||status('Add a video first, then put others on top of it.');item.ondragstart=()=>{dragged={media:m}};item.ondragend=endDrag;
  const remove=document.createElement('button');remove.className='removeMedia';remove.innerHTML='<svg><use href="#i-trash"/></svg>';remove.title='Remove from media (keeps timeline clips)';remove.setAttribute('aria-label','Remove '+m.name+' from media');
  remove.onclick=e=>{e.stopPropagation();removeMedia(m)};
  thumb.append(length,remove,top,add);item.append(thumb,name);return item;
 }));
}
$('file').onchange=e=>{addFiles([...e.target.files]);e.target.value=''};
const needVideo=action=>()=>clips.length?action():status('Import a video first, then put things on top of it.');
$('addText').onclick=needVideo(()=>$('add').click());$('addOverlay').onclick=needVideo(()=>$('overlayFile').click());
$('overlayFile').onchange=e=>{addFiles([...e.target.files],0,playhead);e.target.value=''};

let musicWave='';
async function drawWave(file){
 const url=musicURL;
 try{
  const sound=(await new OfflineAudioContext(1,1,8000).decodeAudioData(await file.arrayBuffer())).getChannelData(0);
  const c=document.createElement('canvas'),x=c.getContext('2d');c.width=clamp(Math.round(sound.length/400),1,16000);c.height=44;x.fillStyle='#3f8fd0';
  const part=sound.length/c.width;
  for(let i=0;i<c.width;i+=2){let peak=0;for(let n=Math.floor(i*part);n<(i+1)*part;n+=4)peak=Math.max(peak,Math.abs(sound[n]));x.fillRect(i,44-Math.max(1,peak*27),1,44)}
  if(url===musicURL){musicWave=c.toDataURL();refreshTimeline()}
 }catch{} // The music still plays without its picture.
}
function setMusic(file){
 if(busy)return;pause();if(musicURL)URL.revokeObjectURL(musicURL);
 musicWave='';musicStart=0;musicFile=file;musicPath=file?desktop.pathOf(file):'';musicURL=file&&URL.createObjectURL(file);$('musicName').textContent=file?file.name:'No music added';$('removeMusic').disabled=!file;
 if(file){music.src=musicURL;openTool('audio','music');drawWave(file)}else{music.removeAttribute('src');music.load()}
 refreshTimeline();
}
music.onerror=()=>{if(!musicURL)return;setMusic(null);status('That music file cannot be played. Try MP3, WAV, AAC or OGG.')};
music.onloadedmetadata=$('musicLoop').onchange=refreshTimeline;
$('musicFile').onchange=e=>{if(e.target.files[0])setMusic(e.target.files[0]);e.target.value=''};
$('removeMusic').onclick=()=>setMusic(null);

// ---------- Cutting ----------
const cutPoint=()=>{const c=current();if(!c)return null;const t=c.start+playhead-offsetOf(selected);return t>c.start+.05&&t<c.end-.05?t:null};
async function cut(kind){
 const c=current(),t=cutPoint(),l=pickedLayer();if(busy)return;
 if(l){
  if(playhead<l.start+.05||playhead>l.end-.05){status('Move the playhead inside the selected layer first.');return}
  pause();
  if(kind==='split'){const right={...copyLayer(l),id:Math.random()};trimStart(right,playhead);layers.splice(layers.indexOf(l)+1,0,right)}
  if(kind==='left')trimStart(l,playhead);else l.end=playhead;
  commit();refresh();return;
 }
 if(t===null){if(c)status('Move the playhead inside a clip first.');return}
 delete c.speedBase;delete c.speedConfig;
 pause();
 if(kind==='split'){
  const right=copyClip(c);delete c.transitionOut;right.start=t;right.captions=right.captions.filter(x=>x.end>t);
  c.end=t;c.captions=c.captions.filter(x=>x.start<t);
  clips.splice(selected+1,0,right);picked.clear();picked.add(right);
 }else if(kind==='left'){c.start=t;playhead=offsetOf(selected)}
 else c.end=t;
 commit();await settle();
}
$('split').onclick=()=>cut('split');$('cutLeft').onclick=()=>cut('left');$('cutRight').onclick=()=>cut('right');
async function removeClips(){
 if(busy||!clips.length)return;
 if(!picked.size){status('Click a clip to select it, then delete.');return}
 pause();const gone=new Set(picked);
 // Keep the playhead on the same footage, or where the removed clip began.
 const keep=gone.has(current())?timeline(clips).filter((x,i)=>i<selected&&!gone.has(x.clip)).reduce((n,x)=>n+x.duration,0):playhead-timeline(clips).filter((x,i)=>i<selected&&gone.has(x.clip)).reduce((n,x)=>n+x.duration,0);
 clips=clips.filter(c=>!gone.has(c));layers=layers.filter(l=>!gone.has(l));picked.clear();playhead=keep;commit();await settle();
}
$('remove').onclick=removeClips;
for(const id of ['start','end'])$(id).onchange=async()=>{
 const c=current();if(!c||busy)return;
 const value=$(id).value===''?c[id]:+$(id).value;
 if(id==='start')c.start=clamp(value,0,c.end-.05);else c.end=clamp(value,c.start+.05,c.src.duration);
 delete c.speedBase;delete c.speedConfig;
 pause();playhead=offsetOf(selected)+(id==='end'?Math.max(0,c.end-c.start-.04):0);commit();await settle();
};

// ---------- Panels ----------
const openTool=(...names)=>document.dispatchEvent(new CustomEvent('showtool',{detail:names}));
function refreshButtons(){
 const none=busy||!clips.length;
 for(const id of ['play','export','add','split','cutLeft','cutRight'])$(id).disabled=none;
 $('generate').disabled=$('autoCaptions').disabled=$('cleanVoice').disabled=busy;
 $('remove').disabled=none||!picked.size;
 $('undo').disabled=busy||step===0;$('redo').disabled=busy||step===history.length-1;
 $('srt').disabled=none||!clips.some(c=>c.captions.length)&&layers.every(l=>l.src);showLook();
}
function choose(l){picked.clear();if(l)picked.add(l);refresh();if(l&&!l.src)openTool('text','styles')}
function refreshDetails(){
 updateSpeed();updateTransitions();
 const c=current(),l=pickedLayer();
 $('clipDetails').hidden=!!l;$('layerDetails').hidden=!l;
 if(l){
  $('layerTextRow').hidden=!!l.src;$('layerVolumeRow').hidden=!l.src||!!l.src.image;
  if(!l.src&&document.activeElement!==$('layerText'))$('layerText').value=l.text;
  $('layerSize').value=l.size*100;$('layerSizeValue').textContent=Math.round(l.size*100)+'%';
  $('layerVolume').value=(l.volume??1)*100;$('layerVolumeValue').textContent=$('layerVolume').value+'%';
 }
 $('filename').textContent=c?c.src.name:'No clip selected';$('clipLength').textContent=c?(c.end-c.start).toFixed(1)+' sec':'–';
 for(const id of ['start','end']){$(id).disabled=!c;$(id).value=c?+c[id].toFixed(2):''}
}
$('layerText').oninput=()=>{const l=pickedLayer();if(l)l.text=$('layerText').value};
$('layerSize').oninput=()=>{const l=pickedLayer();if(l){l.size=$('layerSize').value/100;refreshDetails()}};
$('layerVolume').oninput=()=>{const l=pickedLayer();if(l){l.volume=$('layerVolume').value/100;refreshDetails()}};
$('layerText').onchange=$('layerSize').onchange=$('layerVolume').onchange=()=>{commit();refreshTimeline()};
let listed=null;
function refreshCaptions(){
 const c=listed=current(),list=$('captionList');
 if(!c?.captions.length){const p=document.createElement('p');p.className='muted';p.textContent=c?'This clip has no captions yet. Click Auto captions, or add text from the Text tab.':'Import a video first.';list.replaceChildren(p);return}
 list.replaceChildren(...c.captions.map((t,i)=>{
  const row=document.createElement('div');row.className='captionrow';
  for(const key of ['start','end']){
   const n=document.createElement('input');n.type='number';n.min=0;n.step=.1;n.value=+t[key].toFixed(2);n.setAttribute('aria-label',`Caption ${i+1} ${key}`);
   n.onchange=()=>{t[key]=clamp(+n.value||0,0,c.src.duration);if(t.end<=t.start)t.end=Math.min(c.src.duration,t.start+.1);commit();refreshCaptions();refreshTimeline()};row.append(n);
  }
  const remove=document.createElement('button');remove.textContent='×';remove.title='Delete caption';remove.setAttribute('aria-label',`Delete caption ${i+1}`);
  remove.onclick=()=>{c.captions.splice(i,1);commit();refresh()};
  const text=document.createElement('textarea');text.value=t.text;text.setAttribute('aria-label',`Caption ${i+1} text`);
  text.oninput=()=>{t.text=text.value};text.onchange=()=>{commit();refreshTimeline()};
  text.onfocus=()=>{if(activeCaption()!==t){pause();seekTo(offsetOf(selected)+clamp(t.start-c.start+.01,0,c.end-c.start)).catch(e=>status(e.message))}};
  row.append(remove,text);return row;
 }));
}
function refresh(){refreshTimeline();refreshButtons();refreshDetails();refreshCaptions()}

// ---------- Captions ----------
// The canvas doesn't load web fonts by itself.
document.fonts.load('600 20px Metropolis').catch(()=>{});
// Styles and colours change the selected text, or the auto captions when no text is selected.
const pickedText=()=>layers.find(l=>!l.src&&picked.has(l));
function showLook(){const [s,c]=lookOf(pickedText()||{});[...$('templates').children].forEach((el,i)=>el.classList.toggle('selected',styles[i]===s));$('color').value=c;
 $('textSize').value=Math.round((pickedText()?.size??captionSize)*100);$('textSizeValue').textContent=$('textSize').value+'%';
}
function setStyle(i){const t=pickedText();if(t)t.style=styles[i].name;else style=i;commit();showLook()}
$('color').oninput=()=>{const t=pickedText();if(t)t.color=$('color').value;else colour=$('color').value};
$('color').onchange=commit;
$('textSize').oninput=()=>{const t=pickedText(),size=$('textSize').value/100;if(t)t.size=size;else captionSize=size;showLook();refreshDetails()};
$('textSize').onchange=commit;
// Choosing a preset puts every caption that hasn't been moved by itself there.
$('position').onchange=()=>{captionSpot=null;commit()};
styles.forEach((s,i)=>{
 const b=document.createElement('button');b.textContent=s.name;b.style.fontFamily=s.font;b.style.fontWeight=s.weight;b.style.fontStyle=s.italic?'italic':'normal';
 b.onclick=()=>setStyle(i);$('templates').append(b);
});
$('add').onclick=()=>{
 const start=clamp(playhead,0,Math.max(0,total()-1));
 if(addLayer({text:'Your text',style:styles[style].name,color:colour,start,end:Math.min(total(),start+3)})){$('layerText').focus();$('layerText').select()}
};
$('resetPosition').onclick=()=>{const t=pickedText(),c=activeCaption();if(t){t.position={x:.5,y:.5};commit()}else if(c){delete c.position;commit()}else status('Move the playhead to a caption first.')};

let drag=null,editing=null;
const hit=(p,b)=>b&&p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom;
// Whatever is on top under the mouse: text first, then captions, then overlay videos and photos.
function itemAt(e){
 const p=canvasPoint(canvas,e.clientX,e.clientY),on=layers.filter(l=>isOn(l,now())).reverse();
 return [...on.filter(l=>!l.src),activeCaption(),...on.filter(l=>l.src)].find(c=>c&&hit(p,boxFor(c)))||null;
}
function place(c,x,y){c.position={x:clamp(x/canvas.width,0,1),y:clamp(y/canvas.height,0,1)};if(c.src)return;const b=boxFor(c);c.position={x:b.x/canvas.width,y:b.y/canvas.height}}
canvas.onpointerdown=e=>{
 const c=itemAt(e);if(busy||e.button!==0)return;
 if(picked.has(c)?picked.size>1:layers.includes(c)||pickedLayer())choose(layers.includes(c)?c:null);
 if(!c)return;
 e.preventDefault();pause();canvas.focus({preventScroll:true});
 const p=canvasPoint(canvas,e.clientX,e.clientY),b=boxFor(c);drag={c,dx:p.x-b.x,dy:p.y-b.y,was:JSON.stringify(c.position)};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';
};
canvas.onpointermove=e=>{
 if(!drag){canvas.style.cursor=itemAt(e)?'grab':'default';return}
 const p=canvasPoint(canvas,e.clientX,e.clientY);place(drag.c,p.x-drag.dx,p.y-drag.dy);
};
canvas.onlostpointercapture=()=>{if(drag){const {c,was}=drag;drag=null;canvas.style.cursor='grab';commit();if(JSON.stringify(c.position)!==was)offerMoveAll(c)}};
canvas.ondblclick=e=>{
 const c=itemAt(e);if(busy||!c||c.src)return;
 pause();editing=c;$('overlayEdit').hidden=false;$('overlayEdit').value=c.text;$('overlayEdit').focus();$('overlayEdit').select();
};
canvas.onkeydown=e=>{
 const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key],c=pickedLayer()||activeCaption();if(busy||!move||!c)return;
 e.preventDefault();const by=e.shiftKey?20:4,b=boxFor(c);place(c,b.x+move[0]*by,b.y+move[1]*by);
};
canvas.onkeyup=e=>{if(e.key.startsWith('Arrow')){commit();const c=activeCaption();if(c&&!pickedLayer())offerMoveAll(c)}};
let justMoved=null; // The caption that was just moved, while the question is up.
function offerMoveAll(c){
 if(isText(c)||c.src||timelineCaptions(clips).length<2)return;
 justMoved=c;$('moveAll').hidden=false;
}
function closeMoveAll(){justMoved=null;$('moveAll').hidden=true}
$('moveAllYes').onclick=()=>{
 const c=justMoved;closeMoveAll();if(!c?.position||busy)return;
 captionSpot={...c.position};for(const clip of clips)for(const t of clip.captions)delete t.position;
 commit();status('All captions moved. Undo puts them back.');
};
$('moveAllNo').onclick=closeMoveAll;
// The frame around the selected layer, with a corner to resize it by.
function showSelection(){
 const l=busy||playing?null:pickedLayer(),box=$('selectBox');box.hidden=!l||!isOn(l,now());if(box.hidden)return;
 const b=boxFor(l),r=canvas.getBoundingClientRect(),s=$('stage').getBoundingClientRect(),k=Math.min(r.width/canvas.width,r.height/canvas.height);
 const x=r.left-s.left+(r.width-canvas.width*k)/2,y=r.top-s.top+(r.height-canvas.height*k)/2;
 Object.assign(box.style,{left:x+b.left*k+'px',top:y+b.top*k+'px',width:(b.right-b.left)*k+'px',height:(b.bottom-b.top)*k+'px'});
}
$('resize').onpointerdown=e=>{
 const l=pickedLayer();if(busy||!l)return;e.preventDefault();
 const r=$('selectBox').getBoundingClientRect(),far=m=>Math.hypot(m.clientX-r.left-r.width/2,m.clientY-r.top-r.height/2),from=far(e),size=l.size;
 $('resize').setPointerCapture(e.pointerId);
 $('resize').onpointermove=m=>{l.size=clamp(size*far(m)/from,.1,3);refreshDetails()};
 $('resize').onlostpointercapture=()=>{$('resize').onpointermove=null;commit()};
};
$('overlayEdit').oninput=()=>{if(editing)editing.text=$('overlayEdit').value};
$('overlayEdit').onblur=()=>{editing=null;$('overlayEdit').hidden=true;commit();refresh()};
$('overlayEdit').onkeydown=e=>{if(e.key==='Enter'||e.key==='Escape')$('overlayEdit').blur()};

let worker=null;
// Sound of one clip, as the 16 kHz mono the speech model needs. Null when the file has no sound.
async function speechOf(c,decoded){
 if(!decoded.has(c.src)){
  const ac=new AudioContext();
  try{decoded.set(c.src,await ac.decodeAudioData(await c.src.file.arrayBuffer()))}catch{decoded.set(c.src,null)}finally{await ac.close()}
 }
 const sound=decoded.get(c.src);if(!sound)return null;
 const length=c.end-c.start,off=new OfflineAudioContext(1,Math.ceil(length*16000),16000),source=off.createBufferSource();
 source.buffer=sound;source.connect(off.destination);source.start(0,c.start,length);
 return (await off.startRendering()).getChannelData(0);
}
async function autoCaption(){
 if(busy)return;
 if(!clips.length){status('Import a video first, then click Auto captions.');return}
 pause();lock(true);const decoded=new Map();let stopped=false,found=0,stop;
 const stopping=new Promise((_,reject)=>{stop=reject});stopping.catch(()=>{});
 setStop('Stop captions',()=>{stopped=true;worker?.terminate();worker=null;stop(Error('stopped'))});
 try{
  for(const [i,c] of clips.entries()){
   status(clips.length>1?`Writing captions for clip ${i+1} of ${clips.length}…`:'Writing captions…');
   const audio=await speechOf(c,decoded);if(stopped)break;if(!audio)continue;
   worker??=new Worker('./transcribe.js',{type:'module'});
   const lines=await Promise.race([stopping,new Promise((resolve,reject)=>{
    worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data.lines);
    worker.onerror=e=>reject(Error(e.message));worker.postMessage({audio},[audio.buffer]);
   })]);
   const fresh=lines.map(t=>({start:c.start+t.start,end:Math.min(c.end,c.start+t.end),text:t.text,auto:true})).filter(t=>t.end>t.start);
   // Running it again replaces the earlier auto captions but keeps text you added yourself.
   c.captions=[...c.captions.filter(t=>!t.auto),...fresh].sort((a,b)=>a.start-b.start);found+=fresh.length;
  }
  if(!stopped){status(found?'Captions added. Check the words before you export.':'No speech found in this video.');if(found)openTool('captions','edit')}
 }catch(e){if(!stopped)status('Auto captions did not work: '+e.message)}
 finally{if(stopped)status('Auto captions stopped.');commit();setStop();lock(false);refresh()}
}
$('generate').onclick=$('autoCaptions').onclick=autoCaption;

// ---------- Canvas shape ----------
$('ratio').onchange=()=>{
 const portrait=$('ratio').value==='portrait';canvas.width=portrait?720:1280;canvas.height=portrait?1280:720;
 $('ratioText').textContent=portrait?'9:16':'16:9';
};
$('fullscreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen().catch(e=>status(e.message));

// ---------- Saving ----------
$('projectName').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
const saveName=ext=>($('projectName').value.replace(/[<>:"/\\|?*]/g,'').trim()||'clip-studio')+'.'+ext;
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
$('srt').onclick=()=>{
 const stamp=t=>new Date(t*1000).toISOString().slice(11,23).replace('.',',');
 download(new Blob([[...timelineCaptions(clips),...layers.filter(l=>!l.src)].sort((a,b)=>a.start-b.start).map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n')],{type:'text/plain'}),saveName('srt'));
};

// ---------- Export ----------
let exporting=null,exported=null,cover=null;
const exportSize=()=>{const short=+$('resolution').value,long=short*16/9;return canvas.width<canvas.height?[short,long]:[long,short]};
function exportBitrate(){
 const [w,h]=exportSize(),fps=+$('fps').value;
 return Math.round(8e6*(w*h/2073600)**.8*(fps>30?1.5:1)*($('codec').value==='avc'?1:.65)*$('bitrate').value);
}
async function refreshExport(){
 const [w,h]=exportSize(),can=await videoCodecs(w,h);
 for(const o of $('codec').options)o.hidden=o.disabled=!can.includes(o.value);
 if(!can.includes($('codec').value))$('codec').value=can[0]||'avc';
 const s=Math.max(1,Math.round(total())),on=$('videoOn').checked,wav=$('audioFormat').value==='wav';
 const bits=(on?exportBitrate()+192000:0)+($('audioOn').checked?(wav?1536000:192000):0),mb=bits*total()/8e6;
 $('exportInfo').textContent=`Duration: ${s>59?Math.floor(s/60)+'m ':''}${s%60}s | Size: about ${mb<10?Math.max(.1,mb).toFixed(1):Math.round(mb)} MB`;
 $('startExport').disabled=!on&&!$('audioOn').checked;
}
function showCover(){const c=$('cover');c.width=canvas.width;c.height=canvas.height;c.getContext('2d').drawImage(canvas,0,0)}
// 'ready' to choose settings, 'working', or 'done'.
function exportStage(stage){
 $('exportOptions').disabled=$('editCover').disabled=$('coverTime').disabled=stage!=='ready';
 $('exportProgress').hidden=stage!=='working';$('startExport').hidden=stage==='working';
 $('startExport').textContent=stage==='done'?'Open folder':'Export';$('closeExport').textContent=stage==='done'?'Close':'Cancel';
}
$('export').onclick=async()=>{
 if(busy||!clips.length)return;
 pause();lock(true);exported=cover=null;exportStage('ready');
 $('exportName').value=$('projectName').value;$('coverPick').hidden=true;$('coverTime').max=total();$('coverTime').value=playhead;
 $('exportTo').textContent=$('exportTo').title=await desktop.exportFolder();
 await refreshExport();showCover();$('exportBox').showModal();$('startExport').focus();
};
$('exportOptions').onchange=refreshExport;
$('exportName').oninput=()=>{$('projectName').value=$('exportName').value};
$('pickFolder').onclick=async()=>{$('exportTo').textContent=$('exportTo').title=await desktop.pickFolder()};
$('editCover').onclick=()=>{$('coverPick').hidden=!$('coverPick').hidden};
let coverSeek=null;
$('coverTime').oninput=async()=>{
 cover=true;if(coverSeek)return;
 // Follow the slider one frame at a time, and finish on wherever it stopped.
 for(let t;t!==$('coverTime').value;){t=$('coverTime').value;coverSeek=seekTo(Math.min(+t,total()-.05)).catch(()=>{});await coverSeek;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);showCover()}
 coverSeek=null;
};
$('startExport').onclick=async()=>{
 if(exported)return desktop.showFile(exported);
 await coverSeek;
 const stop=exporting=new AbortController(),made=[],[width,height]=exportSize(),zoom=width/canvas.width;
 const create=async extension=>{const {id,file}=await desktop.createFile(saveName(extension));made.push({id,file});return {write:(data,position)=>desktop.writeFile(id,data,position)}};
 exportStage('working');$('exportProgress').value=0;$('exportInfo').textContent='Getting the sound ready…';
 try{
  const picture=cover&&new Uint8Array(await (await new Promise(r=>$('cover').toBlob(r,'image/jpeg',.92))).arrayBuffer());
  await render({
   clips,create,signal:stop.signal,layers:layers.filter(l=>l.src&&l.start<total()),
   video:$('videoOn').checked&&{format:$('format').value,codec:$('codec').value,width,height,fit:$('fit').value==='cover'?'cover':'contain',fps:+$('fps').value,bitrate:exportBitrate(),cover:picture},
   audio:$('audioOn').checked&&{format:$('audioFormat').value},
   sound:{clean:cleaning,voice:$('voiceVolume').value/100,music:$('musicVolume').value/100,musicFile,musicStart,loop:$('musicLoop').checked},
   text:(out,clip,time,t)=>{drawText(out,clip.captions.find(c=>time>=c.start&&time<c.end),t,zoom);drawTransition(out,clips,t)},
   progress(done){$('exportProgress').value=done;$('exportInfo').textContent=`Exporting… ${Math.floor(done*100)}%`},
  });
  if(picture&&$('videoOn').checked)await (await create('cover.jpg')).write(picture,0);
  for(const f of made)await desktop.finishFile(f.id);
  exported=made.find(f=>f.file.endsWith($('format').value))?.file||made[0].file;exportStage('done');$('exportInfo').textContent='Saved to '+exported;
 }catch(e){
  for(const f of made)await desktop.discardFile(f.id);
  exportStage('ready');await refreshExport();if(!stop.signal.aborted)$('exportInfo').textContent='Export failed: '+e.message;
 }finally{exporting=null}
};
// Cancel stops an export first, then closes the box.
$('closeExport').onclick=()=>{
 if(exporting)return exporting.abort();
 $('exportBox').close();lock(false);seekTo(playhead).catch(e=>status(e.message));
};
$('exportBox').oncancel=e=>{e.preventDefault();$('closeExport').onclick()};

// ---------- Camera ----------
$('record').onclick=async()=>{
 if(busy)return;pause();lock(true);let camera;
 try{
  camera=await navigator.mediaDevices.getUserMedia({video:{width:1280,height:720},audio:true});
  switching=true;video.removeAttribute('src');video.load();video.srcObject=camera;video.muted=true;canvas.hidden=false;await video.play();
  const chunks=[],recorder=new MediaRecorder(camera,{mimeType:'video/webm;codecs=vp8,opus'});
  const stopped=new Promise(resolve=>{recorder.onstop=resolve});recorder.ondataavailable=e=>chunks.push(e.data);recorder.start();
  status('Recording from your camera.');setStop('Stop recording',()=>recorder.stop());await stopped;
  closeCamera();await addFiles([new Blob(chunks,{type:recorder.mimeType})]);
 }catch(e){closeCamera();status('Could not record: '+e.message);await settle()}
 function closeCamera(){camera?.getTracks().forEach(t=>t.stop());video.srcObject=null;video.muted=false;switching=false;setStop();lock(false)}
};

// ---------- Projects ----------
const choices=['ratio','fit','position','voiceVolume','musicVolume'],fresh=Object.fromEntries(choices.map(id=>[id,$(id).value]));
let project=null,lastSave=''; // project: the open one's id, or null on the home page.
const projectData=()=>{
 // Hidden sources are saved only while the timeline still uses them.
 const sources=media.filter(m=>!m.hidden||clips.some(c=>c.src===m||c.speedBase?.src===m)||layers.some(l=>l.src===m));
 return {
 name:$('projectName').value.trim()||'Untitled',length:total(),size:sources.reduce((sum,m)=>sum+m.file.size,musicFile?.size||0),
 choices:Object.fromEntries(choices.map(id=>[id,$(id).value])),style:styles[style].name,colour,musicLoop:$('musicLoop').checked,music:musicPath,musicStart,cleaning,captionSize,captionSpot,
 media:sources.map(({path,name,duration,aspect,thumb,image,hidden})=>({path,name,duration,aspect,thumb,photo:!!image,hidden:!!hidden})),
 layers:layers.map(({src,id,...l})=>({...l,media:sources.indexOf(src)})),
 clips:clips.map(({src,start,end,captions,speedBase,speedConfig,transitionOut})=>({media:sources.indexOf(src),start,end,captions,speedConfig,transitionOut,speedBase:speedBase&&{...speedBase,src:undefined,media:sources.indexOf(speedBase.src)}})),
};};
function projectPicture(){
 if(!clips.length||video.readyState<2)return media.find(m=>!m.hidden)?.thumb||'';
 const c=document.createElement('canvas');c.width=320;c.height=320*canvas.height/canvas.width;c.getContext('2d').drawImage(canvas,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.8);
}
function saveProject(){
 if(!project||!media.length&&!musicFile&&!lastSave)return;
 const data=projectData(),text=JSON.stringify(data);if(text===lastSave)return;
 const error=desktop.saveProject(project,{...data,thumb:projectPicture()});
 if(error)status("This project couldn't be saved: "+error);else lastSave=text;
}
setInterval(saveProject,2000);addEventListener('beforeunload',saveProject);

// Fills the editor with a saved project, or empties it.
async function fill(saved,files=[]){
 pause();project=null;await moving?.catch(()=>{});
 for(const m of media)URL.revokeObjectURL(m.url);
 const {choices:chosen=fresh,style:look,colour:ink='#ffffff',musicStart:songStart=0,musicLoop=true,cleaning:clean=false,captionSize:size=1,captionSpot:spot=null,name='',music:song}=saved||{};
 for(const id of choices)$(id).value=chosen[id]??fresh[id];
 media=[];clips=[];layers=[];picked.clear();colour=ink;
 $('musicLoop').checked=musicLoop;$('ratio').onchange();setVolumes();setCleaning(clean);closeMoveAll();captionSize=size;captionSpot=spot;style=Math.max(0,styles.findIndex(s=>s.name===look));
 $('projectName').value=name;setMusic(song?files.at(-1):null);musicStart=songStart;
 media=(saved?.media||[]).map(({photo,...m},i)=>{const url=URL.createObjectURL(files[i]);return {...m,file:files[i],url,image:photo?Object.assign(new Image(),{src:url}):undefined}});
 clips=(saved?.clips||[]).map(({media:i,...c})=>({src:media[i],...c,speedBase:c.speedBase&&{...c.speedBase,src:media[c.speedBase.media]}}));
 layers=(saved?.layers||[]).map(({media:i,...l})=>({...l,id:Math.random(),...i>=0&&{src:media[i]}}));
 selected=clips.length?0:-1;playhead=0;history=[snapshot()];step=0;
 refreshMedia();openTool('media');document.body.classList.toggle('atHome',!saved);fitTimeline(true);await settle();
}
async function newProject(){
 if(busy)return;saveProject();await loadProjects();
 const now=new Date();await fill({name:freeName(pad(now.getMonth()+1)+pad(now.getDate()))});lastSave='';project=String(Date.now());
}
async function openProject(id){
 if(busy)return;lock(true);
 try{
  const saved=await desktop.readProject(id),paths=[...saved.media.map(m=>m.path),...saved.music?[saved.music]:[]];
  $('reopen').value='';const found=await desktop.openFiles(paths);if(!found)return;
  const files=[...$('reopen').files];saved.media.forEach((m,i)=>{m.path=found[i]});
  lock(false);await fill(saved,files);lastSave=JSON.stringify(projectData());project=id;
 }catch(e){status("This project couldn't be opened: "+e.message)}
 finally{lock(false)}
}
async function goHome(){if(busy)return;pause();saveProject();await fill(null);await loadProjects()}
onOpen(openProject);$('createProject').onclick=$('newProject').onclick=newProject;$('goHome').onclick=goHome;

// ---------- Keyboard ----------
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||busy||!project||e.target.matches('input:not([type=range]),textarea,select'))return;
 const key=e.key.toLowerCase(),ctrl=e.ctrlKey;
 const action=ctrl&&key==='z'?()=>travel(e.shiftKey?step+1:step-1):ctrl&&key==='y'?()=>travel(step+1):ctrl&&key==='b'?()=>cut('split'):ctrl?null
  :key===' '?play:key==='delete'||key==='backspace'?removeClips:key==='q'?()=>cut('left'):key==='w'?()=>cut('right'):null;
 if(action){e.preventDefault();if(!e.repeat)action()} // A held key must not delete clip after clip.
});


// Speed is prepared from the original clip, so the existing playback/export paths stay in sync.
updateSpeed=speedUI({getClip:()=>pickedLayer()?null:current(),isBusy:()=>busy,
 async apply(points,pitch,config){
  const c=current();if(!c||busy)return;pause();lock(true);status('Preparing speed change ');
  try{
   const base=c.speedBase||{src:c.src,start:c.start,end:c.end,captions:c.captions.map(t=>({...t}))};
   const result=await desktop.makeSpeed(base.src.path,base.start,base.end,points,pitch);
   const found=await desktop.openFiles([result.file]);if(!found)throw Error('Could not open the processed clip');
   const source=await inspect($('reopen').files[0]);source.hidden=true;source.name=base.src.name;media.push(source);
   const map=t=>{let out=0;for(const part of result.parts){if(t<=part.start)return out;if(t<part.end)return out+(t-part.start)/part.rate;out+=part.duration}return out};
   c.src=source;c.start=0;c.end=source.duration;c.captions=base.captions.filter(t=>t.end>base.start&&t.start<base.end).map(t=>({...t,start:map(Math.max(0,t.start-base.start)),end:map(Math.min(base.end-base.start,t.end-base.start))}));
   c.speedBase=base;c.speedConfig={...config,points,pitch};playhead=offsetOf(selected);commit();await settle();saveProject();status('Speed applied. Undo restores the previous version.');
  }catch(e){status('Speed change failed: '+e.message)}finally{lock(false);updateSpeed()}
 },
 async reset(){const c=current();if(!c?.speedBase||busy)return;pause();Object.assign(c,c.speedBase);delete c.speedBase;delete c.speedConfig;playhead=offsetOf(selected);commit();await settle();saveProject();updateSpeed()}
});

updateTransitions=transitionUI({getClips:()=>clips,getSelected:()=>selected,isBusy:()=>busy,
 change(i,effect){if(busy||!clips[i+1])return;pause();if(effect)clips[i].transitionOut=effect;else delete clips[i].transitionOut;commit();refresh();saveProject()},
 async preview(i){if(busy||!clips[i+1])return;pause();await seekTo(Math.max(0,offsetOf(i+1)-(clips[i].transitionOut?.duration||.5)/2-.3));await play()}
});
refresh();tick();goHome();
