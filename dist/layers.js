// Text, videos and photos that sit on top of the main video. Their start and end are seconds on the timeline.
// Ones with a src are videos or photos (size 1 is the full width of the picture); the rest are text.
export const isOn=(l,t)=>t>=l.start&&t<l.end;
export function mediaBox(l,w,h){
 const width=l.size*w,height=width/l.src.aspect,x=l.position.x*w,y=l.position.y*h;
 return {x,y,width,height,left:x-width/2,right:x+width/2,top:y-height/2,bottom:y+height/2};
}
// Rows on the timeline. Whatever covers something on screen also sits above it here.
export function rows(layers){
 const placed=[];
 for(const l of layers)placed.push({l,row:1+Math.max(-1,...placed.filter(o=>o.l.start<l.end&&o.l.end>l.start).map(o=>o.row))});
 return placed;
}

// The player needs a video element for each overlay video, kept in step with the main one.
const players=new Map();
export function playLayers(layers,t,playing,volume){
 const near=new Map(layers.filter(l=>l.src&&!l.src.image&&t>l.start-1&&t<l.end).map(l=>[l.id,l]));
 for(const [id,el] of players)if(!near.has(id)){el.pause();el.removeAttribute('src');el.load();players.delete(id)}
 for(const [id,l] of near){
  let el=players.get(id);
  if(!el){el=document.createElement('video');el.preload='auto';el.src=l.src.url;players.set(id,el)}
  const on=playing&&isOn(l,t),at=Math.min(l.from+Math.max(0,t-l.start),l.src.duration-.05);
  el.volume=volume*l.volume;
  if(on&&el.paused)el.play().catch(()=>{});
  if(!on&&!el.paused)el.pause();
  // While playing, small differences aren't visible but correcting them would stutter.
  if(!el.seeking&&Math.abs(el.currentTime-at)>(on?.2:.02))el.currentTime=at;
 }
}
export function pictureOf(l){
 const p=l.src.image||players.get(l.id);
 return p&&(l.src.image?p.complete:p.readyState>=2)?p:null;
}
