export function speedUI({getClip,apply,reset,isBusy}){
 const box=document.createElement('section');box.className='speedPanel';box.innerHTML=`<h3>Speed</h3><div class="speedTabs"><button id="speedStandard">Standard</button><button id="speedCurve">Curve</button></div><div id="standardSpeed"><label>Speed <input id="speedRate" type="number" min="0.25" max="4" step="0.05" value="1"> ×</label><input id="speedRange" aria-label="Clip speed" type="range" min="0.25" max="4" step="0.05" value="1"></div><div id="curveSpeed" hidden><div id="speedPresets"></div><svg id="speedGraph" viewBox="0 0 300 120" aria-label="Speed curve"></svg><div id="speedPoints"></div></div><p id="speedDuration"></p><label><input id="speedPitch" type="checkbox"> Change audio pitch</label><p class="muted">Apply prepares a new version of this clip. Original files stay intact.</p><div class="speedActions"><button id="speedReset">Reset</button><button id="speedApply" class="primary">Apply speed</button></div>`;
 document.querySelector('.detailsBody').append(box);
 const head=document.querySelector('.details .panelHead');head.innerHTML='<button id=detailsTab class=active>Details</button><button id=speedDetailsTab>Speed</button>';for(const id of ['detailsTab','speedDetailsTab'])document.getElementById(id).onclick=()=>{document.querySelector('.detailsBody').classList.toggle('showSpeed',id==='speedDetailsTab');for(const b of head.children)b.classList.toggle('active',b.id===id)};
 const $=id=>document.getElementById(id),presets={None:[1,1,1,1,1],Custom:[1,1,1,1,1],Montage:[1,3,.5,2,1],Hero:[1,2,.3,2,1],Bullet:[2,2,.25,2,2],'Jump cut':[.5,.5,4,.5,.5],'Flash in':[4,3,1,1,1],'Flash out':[1,1,1,3,4]};
 let points=[1,1,1,1,1],curve=false,last=null,lastConfig=null,preset='None';
 const duration=()=>{const c=getClip(),b=c?.speedBase||c;if(!b)return 0;const len=b.end-b.start;return Array.from({length:32},(_,i)=>{const t=(i+.5)/8,j=Math.min(3,Math.floor(t));return len/32/(points[j]+(points[j+1]-points[j])*(t-j))}).reduce((a,b)=>a+b,0)};
 function draw(){
  $('standardSpeed').hidden=curve;$('curveSpeed').hidden=!curve;$('speedStandard').classList.toggle('active',!curve);$('speedCurve').classList.toggle('active',curve);
  const coords=points.map((v,i)=>[10+i*70,110-(v-.25)/3.75*100]);
  $('speedGraph').innerHTML='<path d="M10 10H290M10 90H290M10 110H290" stroke="#555" stroke-dasharray="4 4"/>'+`<polyline points="${coords.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#ffd540" stroke-width="3"/>`+coords.map(([x,y],i)=>`<circle data-point="${i}" cx="${x}" cy="${y}" r="5" fill="#ffd540"/>`).join('');
  [...$('speedPoints').children].forEach((e,i)=>e.value=points[i]);
  $('speedDuration').textContent=getClip()?`Duration: ${(getClip().speedBase?.end-getClip().speedBase?.start||getClip().end-getClip().start).toFixed(2)}s → ${duration().toFixed(2)}s`:'Select a timeline video clip.';
  for(const b of $('speedPresets').children)b.classList.toggle('active',b.textContent===preset);
 }
 for(const [name,values]of Object.entries(presets)){const b=document.createElement('button');b.textContent=name;b.onclick=()=>{preset=name;points=[...values];draw()};$('speedPresets').append(b)}
 for(let i=0;i<5;i++){const n=document.createElement('input');n.type='number';n.min=.25;n.max=4;n.step=.05;n.setAttribute('aria-label',`Speed at ${i*25}%`);n.onchange=()=>{points[i]=Math.max(.25,Math.min(4,+n.value||1));preset='Custom';draw()};$('speedPoints').append(n)}
 $('speedGraph').onpointerdown=e=>{const i=+e.target.dataset.point;if(!Number.isInteger(i))return;const graph=$('speedGraph');graph.setPointerCapture(e.pointerId);const move=e=>{const r=graph.getBoundingClientRect();points[i]=Math.round(Math.max(.25,Math.min(4,.25+(110-(e.clientY-r.top)/r.height*120)/100*3.75))*100)/100;preset='Custom';draw()};graph.onpointermove=move;graph.onlostpointercapture=()=>graph.onpointermove=null;move(e)};
 $('speedStandard').onclick=()=>{curve=false;points=Array(5).fill(+$('speedRate').value);draw()};$('speedCurve').onclick=()=>{curve=true;draw()};
 for(const id of ['speedRate','speedRange'])$(id).oninput=()=>{const v=Math.max(.25,Math.min(4,+$(id).value||1));$('speedRate').value=$('speedRange').value=v;points=Array(5).fill(v);draw()};
 $('speedApply').onclick=()=>apply([...points],$('speedPitch').checked,{curve,preset});$('speedReset').onclick=reset;
 return ()=>{const c=getClip();if(c!==last||c?.speedConfig!==lastConfig){last=c;lastConfig=c?.speedConfig;const cfg=c?.speedConfig;curve=cfg?.curve||false;preset=cfg?.preset||'None';points=cfg?.points?[...cfg.points]:[1,1,1,1,1];$('speedRate').value=$('speedRange').value=points[0];$('speedPitch').checked=!!cfg?.pitch}
  for(const e of box.querySelectorAll('button,input'))e.disabled=!c||isBusy();$('speedReset').disabled=!c?.speedBase||isBusy();box.classList.toggle('disabled',!c||isBusy());draw();
 };
}
