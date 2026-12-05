export const transitionTypes={whiteFlash:'White Flash',whiteFade:'White Fade',blackFade:'Fade to Black'};
export function transitionAt(clips,t){
 let boundary=0;
 for(let i=0;i<clips.length-1;i++){
  const c=clips[i],next=clips[i+1];boundary+=c.end-c.start;
  const effect=c.transitionOut;if(!effect||!transitionTypes[effect.type])continue;
  const duration=Math.min(Math.max(.1,Number(effect.duration)||.5),2, c.end-c.start,next.end-next.start);
  const distance=Math.abs(t-boundary)/(duration/2);
  if(distance<1){const strength=1-distance;return {color:effect.type==='blackFade'?'#000000':'#ffffff',alpha:effect.type==='whiteFlash'?strength**3:strength*strength*(3-2*strength)}}
 }
 return null;
}
export function drawTransition(ctx,clips,t){
 const effect=transitionAt(clips,t);if(!effect)return;
 ctx.save();ctx.globalAlpha=effect.alpha;ctx.fillStyle=effect.color;ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore();
}
export function transitionUI({getClips,getSelected,isBusy,change,preview}){
 const $=id=>document.getElementById(id);let previous=-2;
 for(const [type,name]of Object.entries(transitionTypes)){
  const b=document.createElement('button');b.className='transitionTile';b.dataset.transition=type;b.innerHTML=`<span class="transitionSwatch ${type}"><i></i></span><span>${name}</span>`;
  b.onclick=()=>change(+$('transitionCut').value,{type,duration:+$('transitionDuration').value});$('transitionChoices').append(b);
 }
 $('transitionRemove').onclick=()=>change(+$('transitionCut').value,null);
 $('transitionDuration').onchange=()=>{const c=getClips()[+$('transitionCut').value];const duration=Math.max(.1,Math.min(2,+$('transitionDuration').value||.5));$('transitionDuration').value=duration;if(c?.transitionOut)change(+$('transitionCut').value,{...c.transitionOut,duration})};
 $('transitionPreview').onclick=()=>preview(+$('transitionCut').value);
 $('transitionCut').onchange=()=>update(false);
 function update(follow=true){
  const clips=getClips(),select=$('transitionCut'),selected=getSelected(),old=+select.value;
  select.replaceChildren(...clips.slice(0,-1).map((c,i)=>{const o=document.createElement('option');o.value=i;o.textContent=`${i+1}. ${c.src.name} → ${clips[i+1].src.name}`;return o}));
  select.value=Math.max(0,Math.min(clips.length-2,follow&&selected!==previous?selected:old));previous=selected;
  const effect=clips[+select.value]?.transitionOut,disabled=clips.length<2||isBusy();
  for(const e of document.querySelectorAll('[data-pane=transitions] button,[data-pane=transitions] input,[data-pane=transitions] select'))e.disabled=disabled;
  $('transitionRemove').disabled=$('transitionPreview').disabled=disabled||!effect;
  $('transitionHelp').textContent=clips.length<2?'Add two clips, or split a clip, to place a transition between them.':'Choose a cut, then click a transition to apply it. Short clips automatically use a shorter transition.';
  if(effect)$('transitionDuration').value=effect.duration;
  for(const b of $('transitionChoices').children){const on=effect?.type===b.dataset.transition;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))}
 }
 return update;
}
