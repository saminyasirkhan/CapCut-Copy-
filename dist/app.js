import {timeline,timelineCaptions,musicTime} from './timeline.js';
import {captionLayout,canvasPoint} from './caption-layout.js';
import {standardMp4} from './mp4.js';

const $=id=>document.getElementById(id);
// alpha:false matters for export: with transparency on, colours shift and 16:9 videos lose frames.
const video=$('video'),canvas=$('canvas'),ctx=canvas.getContext('2d',{alpha:false});
const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));

const styles=[{name:'Classic',font:'Arial',weight:700},{name:'BIG ENERGY',font:'Arial',weight:900,upper:true,stroke:10},{name:'Neon',font:'Arial',weight:700,glow:true},{name:'The Highlight',font:'Arial',weight:700,bg:'#c7f18e',ink:'#16210e'},{name:'Editorial',font:'Georgia',weight:400},{name:'Typewriter',font:'monospace',weight:500,bg:'#111111'},{name:'Pop',font:'Arial',weight:900,upper:true,shadow:'#ec4785',stroke:5},{name:'Cinema',font:'Georgia',weight:400,italic:true},{name:'Subtitle',font:'Arial',weight:400,bg:'#000000bb',small:true},{name:'Sticker',font:'Arial',weight:900,bg:'#ffffff',ink:'#171717',italic:true}];

// media: imported files. clips: pieces of them, in timeline order.
// A clip's start/end and its captions' times are seconds in the source file.
let media=[],clips=[],selected=-1,playhead=0,style=0;
let playing=false,switching=false,busy=false;
const picked=new Set();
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
 busy=on;document.body.classList.toggle('busy',on);
 if(!on){clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('status').classList.remove('show'),6000)}
 refreshButtons();
}
let stopTask=null;
function setStop(label,action){stopTask=action;$('stopTask').hidden=!action;$('stopTask').textContent=label||''}
$('stopTask').onclick=()=>stopTask?.();

// ---------- Undo ----------
const copyClip=c=>({...c,captions:c.captions.map(t=>({...t,position:t.position&&{...t.position}}))});
const fingerprint=list=>JSON.stringify(list.map(c=>[media.indexOf(c.src),c.start,c.end,c.captions]));
let history=[[]],step=0;
function commit(){
 if(fingerprint(clips)===fingerprint(history[step]))return;
 history=[...history.slice(Math.max(0,step-99),step+1),clips.map(copyClip)];step=history.length-1;refreshButtons();
}
async function travel(to){
 if(busy||!history[to])return;
 pause();step=to;clips=history[step].map(copyClip);picked.clear();await settle();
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
function seekTo(t){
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
 for(const c of picked)if(!clips.includes(c))picked.delete(c);
 if(!clips.length){selected=-1;playhead=0;video.pause();video.removeAttribute('src');video.load()}
 else selected=clamp(selected,0,clips.length-1);
 refresh();
 try{await seekTo(playhead)}catch(e){status(e.message)}
 refresh();
}

// ---------- Playback ----------
const music=new Audio();music.preload='auto';
let musicURL=null,audioContext,clipGain,musicGain,audioDest;
async function setupAudio(){
 audioContext??=new AudioContext();await audioContext.resume();
 if(!clipGain){
  audioDest=audioContext.createMediaStreamDestination();
  const wire=el=>{const gain=audioContext.createGain();audioContext.createMediaElementSource(el).connect(gain);gain.connect(audioDest);gain.connect(audioContext.destination);return gain};
  clipGain=wire(video);musicGain=wire(music);
 }
 setVolumes();
}
function setVolumes(){
 for(const [id,gain] of [['voiceVolume',clipGain],['musicVolume',musicGain]]){if(gain)gain.gain.value=$(id).value/100;$(id+'Value').textContent=$(id).value+'%'}
}
$('voiceVolume').oninput=$('musicVolume').oninput=setVolumes;
async function startMusic(){
 if(!musicURL)return;
 if(!Number.isFinite(music.duration))await once(music,'loadedmetadata');
 music.loop=$('musicLoop').checked;music.currentTime=musicTime(playhead,music.duration,music.loop);
 if(music.loop||playhead<music.duration)await music.play();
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
const boxFor=c=>captionLayout(ctx,c.text,styles[style],canvas.width,canvas.height,c.position,+$('position').value);
function drawCaption(c){
 const s=styles[style],colour=$('color').value;ctx.save();
 const {size,lines,x,y,lh}=boxFor(c);ctx.textAlign='center';ctx.textBaseline='middle';
 lines.forEach((line,i)=>{
  const cy=y+(i-(lines.length-1)/2)*lh,width=ctx.measureText(line).width;
  if(s.bg){ctx.fillStyle=s.bg;ctx.fillRect(x-width/2-size*.3,cy-lh/2,width+size*.6,lh)}
  ctx.lineJoin='round';ctx.strokeStyle='#121212';ctx.lineWidth=s.stroke||size*.1;
  if(s.glow){ctx.shadowColor=colour;ctx.shadowBlur=25}
  else if(s.shadow){ctx.shadowColor=s.shadow;ctx.shadowOffsetX=5;ctx.shadowOffsetY=5}
  else{ctx.shadowColor='#000';ctx.shadowBlur=5}
  if(!s.bg)ctx.strokeText(line,x,cy);
  ctx.fillStyle=s.ink&&colour==='#ffffff'?s.ink:colour;ctx.fillText(line,x,cy);
 });
 ctx.restore();
}
const pad=n=>String(Math.floor(n)).padStart(2,'0');
const timecode=t=>{const frames=Math.round(t*30);return [frames/108000,frames/1800%60,frames/30%60,frames%30].map(pad).join(':')};
const short=t=>`${pad(Math.round(t)/60)}:${pad(Math.round(t)%60)}`;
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
  const caption=!video.srcObject&&activeCaption();if(caption)drawCaption(caption);
 }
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
function fitTimeline(){
 const room=($('tracks').clientWidth-160)*.9;
 if(total()*scale()>room)$('zoom').value=clamp(Math.log(room/total()/2)/Math.log(100)*100,0,100);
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
  name.textContent=`${c.src.name}  ${short(c.end-c.start)}`;el.append(name);
  el.onclick=e=>{
   if(busy)return;
   if(e.ctrlKey||e.shiftKey){picked.has(c)?picked.delete(c):picked.add(c)}
   else{picked.clear();picked.add(c);pause();seekTo(offsetOf(i)+(e.clientX-el.getBoundingClientRect().left)/px).catch(err=>status(err.message))}
   refreshTimeline();refreshButtons();
  };
  el.ondragstart=e=>{dragged={clip:c};e.dataTransfer.effectAllowed='move'};el.ondragend=endDrag;
  return el;
 }));

 const words=timelineCaptions(clips);$('textTrack').hidden=!words.length;
 $('textTrack').replaceChildren(...words.map(t=>{
  const el=block('textBlock',t.text,t.start*px,(t.end-t.start)*px);
  el.onclick=()=>{if(busy)return;pause();seekTo(t.start+.01).catch(err=>status(err.message));openTool('captions','edit')};return el;
 }));

 $('musicTrack').hidden=!musicURL||!has;
 if(musicURL&&has){
  const el=block('musicBlock','♫ '+$('musicName').textContent,0,($('musicLoop').checked||!music.duration?length:Math.min(length,music.duration))*px);
  el.onclick=()=>openTool('audio','music');$('musicTrack').replaceChildren(el);
 }

 const gap=[1,2,5,10,15,30,60,120,300,600].find(s=>s*px>=80)||1800,marks=[];
 const end=Math.max(length,($('tracks').clientWidth-120)/px);
 if(has)for(let t=0;t<=end;t+=gap){const m=document.createElement('span');m.textContent=short(t);m.style.left=t*px+'px';marks.push(m)}
 $('ruler').replaceChildren(...marks);
 $('lane').style.width=length*px+60+'px';
}
$('zoom').oninput=refreshTimeline;
for(const [id,by] of [['zoomOut',-8],['zoomIn',8]])$(id).onclick=()=>{$('zoom').value=+$('zoom').value+by;refreshTimeline();followPlayhead()};
addEventListener('resize',refreshTimeline);

function scrub(e){if(busy||!clips.length)return;pause();seekTo((e.clientX-$('ruler').getBoundingClientRect().left)/scale()).catch(err=>status(err.message))}
$('ruler').onpointerdown=e=>{$('ruler').setPointerCapture(e.pointerId);scrub(e)};
$('ruler').onpointermove=e=>{if($('ruler').hasPointerCapture(e.pointerId))scrub(e)};

// ---------- Drag and drop: files, library items and clips all land on the timeline ----------
let dragged=null;
function endDrag(){dragged=null;$('dropLine').hidden=true;document.body.classList.remove('dropping')}
function dropIndex(x){
 const mid=[...$('clipTrack').children].findIndex(el=>{const r=el.getBoundingClientRect();return x<r.left+r.width/2});
 return mid<0?clips.length:mid;
}
document.addEventListener('dragover',e=>{
 e.preventDefault();if(busy)return;
 document.body.classList.toggle('dropping',!dragged?.clip);
 const over=$('tracks').contains(e.target)&&clips.length;$('dropLine').hidden=!over;
 if(over)$('dropLine').style.left=offsetOf(dropIndex(e.clientX))*scale()+(dropIndex(e.clientX)===clips.length?total()*scale():0)+'px';
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)endDrag()});
document.addEventListener('drop',e=>{
 e.preventDefault();const item=dragged,onTimeline=$('tracks').contains(e.target);endDrag();if(busy)return;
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
async function inspect(file){
 const el=document.createElement('video'),url=URL.createObjectURL(file);el.muted=true;el.preload='auto';
 try{
  const ready=once(el,'loadeddata');el.src=url;await ready;
  // Camera recordings don't store their length; jumping to the end reveals it.
  if(!Number.isFinite(el.duration)){const found=once(el,'durationchange');el.currentTime=1e10;await found}
  if(!(el.duration>0)||!el.videoWidth)throw Error('No video found in this file');
  const item={file,url,name:file.name||'Camera recording',duration:el.duration,thumb:''};
  try{
   const seeked=once(el,'seeked',5000);el.currentTime=Math.min(1,el.duration/3);await seeked;
   const t=document.createElement('canvas');t.height=96;t.width=Math.round(96*el.videoWidth/el.videoHeight);
   t.getContext('2d').drawImage(el,0,0,t.width,t.height);item.thumb=t.toDataURL('image/jpeg',.7);
  }catch{} // A missing thumbnail is no reason to refuse the video.
  return item;
 }catch(e){URL.revokeObjectURL(url);throw e}
 finally{el.removeAttribute('src');el.load()}
}
async function addFiles(files,at=clips.length){
 if(busy||!files.length)return;
 const songs=files.filter(f=>f.type.startsWith('audio/')),videos=files.filter(f=>!f.type.startsWith('audio/')),added=[],errors=[];
 if(songs.length)setMusic(songs[0]);
 if(!videos.length)return;
 pause();lock(true);status('Importing…');
 try{for(const f of videos)try{added.push(await inspect(f))}catch(e){errors.push(`${f.name}: ${e.message}`)}}
 finally{lock(false)}
 media.push(...added);refreshMedia();
 if(added.length)await insertMedia(added,at);
 if(errors.length)status(errors.join('; '));else $('status').classList.remove('show');
}
async function insertMedia(items,at){
 if(busy)return;pause();
 const fresh=items.map(src=>({src,start:0,end:src.duration,captions:[]}));
 clips.splice(at,0,...fresh);selected=at;playhead=offsetOf(at);picked.clear();picked.add(fresh[0]);
 commit();fitTimeline();await settle();
}
function refreshMedia(){
 $('mediaDrop').classList.toggle('hasMedia',media.length>0);
 $('mediaList').replaceChildren(...media.map(m=>{
  const item=document.createElement('div'),thumb=document.createElement('div'),length=document.createElement('span'),add=document.createElement('button'),name=document.createElement('p');
  item.className='mediaItem';item.draggable=true;item.title=m.name;thumb.className='thumb';if(m.thumb)thumb.style.backgroundImage=`url(${m.thumb})`;
  length.textContent=short(m.duration);name.textContent=m.name;add.innerHTML='<svg><use href="#i-plus"/></svg>';add.title='Add to timeline';add.setAttribute('aria-label','Add '+m.name+' to timeline');
  add.onclick=()=>insertMedia([m],clips.length);item.ondragstart=()=>{dragged={media:m}};item.ondragend=endDrag;
  thumb.append(length,add);item.append(thumb,name);return item;
 }));
}
$('file').onchange=e=>{addFiles([...e.target.files]);e.target.value=''};

function setMusic(file){
 if(busy)return;pause();if(musicURL)URL.revokeObjectURL(musicURL);
 musicURL=file&&URL.createObjectURL(file);$('musicName').textContent=file?file.name:'No music added';$('removeMusic').disabled=!file;
 if(file){music.src=musicURL;openTool('audio','music')}else{music.removeAttribute('src');music.load()}
 refreshTimeline();
}
music.onerror=()=>{if(!musicURL)return;setMusic(null);status('That music file cannot be played. Try MP3, WAV, AAC or OGG.')};
music.onloadedmetadata=$('musicLoop').onchange=refreshTimeline;
$('musicFile').onchange=e=>{if(e.target.files[0])setMusic(e.target.files[0]);e.target.value=''};
$('removeMusic').onclick=()=>setMusic(null);

// ---------- Cutting ----------
const cutPoint=()=>{const c=current();if(!c)return null;const t=c.start+playhead-offsetOf(selected);return t>c.start+.05&&t<c.end-.05?t:null};
async function cut(kind){
 const c=current(),t=cutPoint();if(busy)return;
 if(t===null){if(c)status('Move the playhead inside a clip first.');return}
 pause();
 if(kind==='split'){
  const right=copyClip(c);right.start=t;right.captions=right.captions.filter(x=>x.end>t);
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
 clips=clips.filter(c=>!gone.has(c));picked.clear();playhead=keep;commit();await settle();
}
$('remove').onclick=removeClips;
for(const id of ['start','end'])$(id).onchange=async()=>{
 const c=current();if(!c||busy)return;
 const value=$(id).value===''?c[id]:+$(id).value;
 if(id==='start')c.start=clamp(value,0,c.end-.05);else c.end=clamp(value,c.start+.05,c.src.duration);
 pause();playhead=offsetOf(selected)+(id==='end'?Math.max(0,c.end-c.start-.04):0);commit();await settle();
};

// ---------- Panels ----------
const openTool=(...names)=>document.dispatchEvent(new CustomEvent('showtool',{detail:names}));
function refreshButtons(){
 const none=busy||!clips.length;
 for(const id of ['play','export','add','split','cutLeft','cutRight'])$(id).disabled=none;
 $('generate').disabled=$('autoCaptions').disabled=busy;
 $('remove').disabled=none||!picked.size;
 $('undo').disabled=busy||step===0;$('redo').disabled=busy||step===history.length-1;
 $('srt').disabled=none||!clips.some(c=>c.captions.length);
}
function refreshDetails(){
 const c=current();
 $('filename').textContent=c?c.src.name:'No clip selected';$('clipLength').textContent=c?(c.end-c.start).toFixed(1)+' sec':'–';
 for(const id of ['start','end']){$(id).disabled=!c;$(id).value=c?+c[id].toFixed(2):''}
}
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
styles.forEach((s,i)=>{
 const b=document.createElement('button');b.textContent=s.name;b.style.fontFamily=s.font;b.style.fontWeight=s.weight;b.style.fontStyle=s.italic?'italic':'normal';b.className=i===0?'selected':'';
 b.onclick=()=>{style=i;[...$('templates').children].forEach((el,j)=>el.classList.toggle('selected',j===i))};$('templates').append(b);
});
$('add').onclick=()=>{
 const c=current();if(!c)return;pause();
 const at=clamp(video.currentTime,c.start,Math.max(c.start,c.end-.2)),t={start:at,end:Math.min(c.end,at+3),text:'Edit your caption'};
 c.captions.push(t);c.captions.sort((a,b)=>a.start-b.start);commit();refresh();openTool('captions','edit');
 const box=$('captionList').children[c.captions.indexOf(t)].querySelector('textarea');box.focus();box.select();
};
$('resetPosition').onclick=()=>{const c=activeCaption();if(c){delete c.position;commit()}else status('Move the playhead to a caption first.')};

let drag=null,editing=null;
const hit=(p,b)=>b&&p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom;
const captionAt=e=>{const c=activeCaption();return c&&hit(canvasPoint(canvas,e.clientX,e.clientY),boxFor(c))?c:null};
function place(c,x,y){c.position={x:x/canvas.width,y:y/canvas.height};const b=boxFor(c);c.position={x:b.x/canvas.width,y:b.y/canvas.height}}
canvas.onpointerdown=e=>{
 const c=captionAt(e);if(busy||e.button!==0||!c)return;
 e.preventDefault();pause();canvas.focus({preventScroll:true});
 const p=canvasPoint(canvas,e.clientX,e.clientY),b=boxFor(c);drag={c,dx:p.x-b.x,dy:p.y-b.y};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';
};
canvas.onpointermove=e=>{
 if(!drag){canvas.style.cursor=captionAt(e)?'grab':'default';return}
 const p=canvasPoint(canvas,e.clientX,e.clientY);place(drag.c,p.x-drag.dx,p.y-drag.dy);
};
canvas.onlostpointercapture=()=>{if(drag){drag=null;canvas.style.cursor='grab';commit()}};
canvas.ondblclick=e=>{
 const c=captionAt(e);if(busy||!c)return;
 pause();editing=c;$('overlayEdit').hidden=false;$('overlayEdit').value=c.text;$('overlayEdit').focus();$('overlayEdit').select();
};
canvas.onkeydown=e=>{
 const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key],c=activeCaption();if(busy||!move||!c)return;
 e.preventDefault();const by=e.shiftKey?20:4,b=boxFor(c);place(c,b.x+move[0]*by,b.y+move[1]*by);
};
canvas.onkeyup=e=>{if(e.key.startsWith('Arrow'))commit()};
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
 $('ratioText').textContent=portrait?'9:16':'16:9';$('dimensions').textContent=`${canvas.width} × ${canvas.height}`;
};
$('fullscreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen().catch(e=>status(e.message));

// ---------- Saving ----------
const today=new Date();$('projectName').value=pad(today.getMonth()+1)+pad(today.getDate());
$('projectName').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
const saveName=ext=>($('projectName').value.replace(/[<>:"/\\|?*]/g,'').trim()||'clip-studio')+'.'+ext;
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
$('srt').onclick=()=>{
 const stamp=t=>new Date(t*1000).toISOString().slice(11,23).replace('.',',');
 download(new Blob([timelineCaptions(clips).map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n')],{type:'text/plain'}),saveName('srt'));
};
$('export').onclick=async()=>{
 if(busy||!clips.length)return;
 pause();lock(true);const back=playhead,chunks=[];let cancelled=false,stream,recorder;
 setStop('Stop export',()=>{cancelled=true});document.title='Exporting – Clip Studio'; // main.cjs blocks minimising while this is set.
 try{
  await setupAudio();stream=canvas.captureStream(30);audioDest.stream.getAudioTracks().forEach(t=>stream.addTrack(t.clone()));
  const mimeType=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus'].find(m=>MediaRecorder.isTypeSupported(m));
  recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:6000000});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=e=>reject(e.error)});
  // Warm up the encoder on a throwaway recording, or the real one opens with a freeze.
  await showClip(0,clips[0].start);
  const warm=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:6000000}),warmed=new Promise(r=>{warm.onstop=r});
  warm.start();await new Promise(r=>setTimeout(r,600));warm.stop();await warmed;
  for(let i=0;i<clips.length&&!cancelled;i++){
   const c=clips[i];await showClip(i,c.start);await new Promise(r=>requestAnimationFrame(r));
   const moving=new Promise(r=>video.requestVideoFrameCallback(r));
   await video.play();await startMusic();await Promise.race([moving,new Promise(r=>setTimeout(r,1000))]);
   if(recorder.state==='inactive')recorder.start(250);else recorder.resume();
   const limit=Date.now()+(c.end-c.start+30)*1000;
   await new Promise((resolve,reject)=>{const timer=setInterval(()=>{
    status(`Exporting… ${Math.round(playhead/total()*100)}%. You can use other apps, but don't minimise this one.`);
    if(cancelled||video.currentTime>=c.end||video.ended){clearInterval(timer);resolve()}
    else if(Date.now()>limit){clearInterval(timer);reject(Error('playback stalled'))}
   },20)});
   if(recorder.state==='recording')recorder.pause();
   video.pause();music.pause();
  }
  recorder.stop();await stopped;
  if(!cancelled){
   const mp4=recorder.mimeType.includes('mp4');let file=new Blob(chunks,{type:recorder.mimeType});
   // The recording already plays; if it can't be tidied up, save it as it is.
   if(mp4)try{file=await standardMp4(file)}catch(e){console.warn('Saved the recording unconverted:',e.message)}
   download(file,saveName(mp4?'mp4':'webm'));
  }
  status(cancelled?'Export stopped.':'Video exported.');
 }catch(e){if(recorder&&recorder.state!=='inactive')recorder.stop();status('Export failed: '+e.message)}
 finally{
  video.pause();music.pause();stream?.getTracks().forEach(t=>t.stop());setStop();lock(false);document.title='Clip Studio';
  seekTo(back).catch(e=>status(e.message));
 }
};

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

// ---------- Keyboard ----------
document.addEventListener('keydown',e=>{
 if(busy||e.target.matches('input:not([type=range]),textarea,select'))return;
 const key=e.key.toLowerCase(),ctrl=e.ctrlKey;
 const action=ctrl&&key==='z'?()=>travel(e.shiftKey?step+1:step-1):ctrl&&key==='y'?()=>travel(step+1):ctrl&&key==='b'?()=>cut('split'):ctrl?null
  :key===' '?play:key==='delete'||key==='backspace'?removeClips:key==='q'?()=>cut('left'):key==='w'?()=>cut('right'):null;
 if(action){e.preventDefault();if(!e.repeat)action()} // A held key must not delete clip after clip.
});

refresh();tick();
