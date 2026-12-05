// Display-only guides. Kept outside the canvas so covers and exports never contain platform UI.
const canvas=document.getElementById('canvas'),stage=document.getElementById('stage');
const names={none:'None',tiktok:'TikTok',shorts:'YouTube Shorts',reels:'Instagram Reels'};
const paths={
 phone:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 18h6"/>',
 tiktok:'<path d="M14 3v12.5a4 4 0 1 1-3-3.9M14 3c.5 4 2.5 5 6 5"/>',
 shorts:'<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3Z" fill="currentColor" stroke="none"/>',
 reels:'<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/>',
 heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
 comment:'<path d="M21 11a9 9 0 0 1-9 9H4l-3 2 2-7a9 9 0 1 1 18-4Z"/><path d="M7 10h10M7 14h7"/>',
 bookmark:'<path d="M6 3h12v19l-6-4-6 4Z"/>',
 share:'<path d="m14 3 8 7-8 7v-5C6 12 3 16 2 20c0-9 5-13 12-13Z"/>',
 send:'<path d="m22 2-7 20-4-9L2 9 22 2ZM11 13 22 2"/>',
 like:'<path d="M8 10 12 2c3 0 3 3 2 6h6c2 0 2 2 1 5l-2 8H8ZM3 10h5v11H3Z"/>',
 dislike:'<path d="m8 14 4 8c3 0 3-3 2-6h6c2 0 2-2 1-5l-2-8H8ZM3 3h5v11H3Z"/>',
 remix:'<path d="M4 10a8 8 0 0 1 14-5l3 3M21 2v6h-6M20 14a8 8 0 0 1-14 5l-3-3M3 22v-6h6"/>',
 search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
 dots:'<circle cx="12" cy="4" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="20" r="1"/>',
 camera:'<path d="M3 6h5l2-3h4l2 3h5v15H3Z"/><circle cx="12" cy="13" r="4"/>',
 user:'<circle cx="12" cy="8" r="4" fill="currentColor" stroke="none"/><path d="M4 21v-3a8 6 0 0 1 16 0v3" fill="currentColor" stroke="none"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
};
const icon=(name,x=0,y=0,size=24)=>`<svg x="${x}" y="${y}" width="${size}" height="${size}" style="width:${size}px;height:${size}px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const button=document.createElement('button');
button.id='socialPreview';button.className='icon';button.type='button';
button.setAttribute('aria-label','Social media preview: None');button.title='Social media preview';
button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','socialPreviewMenu');
button.innerHTML=icon('phone');document.querySelector('.transport .right').prepend(button);

const menu=document.createElement('div');menu.id='socialPreviewMenu';menu.className='socialPreviewMenu';menu.popover='auto';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Preview your video for social media');
menu.innerHTML='<div class="socialPreviewHeading" role="presentation">Preview your video for social media<small>Approximate layout; varies by device.<br>Preview only — not included in exports.</small></div>'+['tiktok','shorts','reels','none'].map(mode=>`<button type="button" role="menuitemradio" aria-checked="${mode==='none'}" data-social-preview="${mode}" tabindex="-1">${icon(mode==='none'?'phone':mode)}<span>${names[mode]}</span><span class="socialPreviewCheck">${icon('check')}</span></button>`).join('');
document.body.append(menu);
const overlay=document.createElement('div');overlay.id='socialOverlay';overlay.className='socialOverlay';overlay.hidden=true;overlay.setAttribute('aria-hidden','true');stage.insertBefore(overlay,canvas.nextSibling);
let mode='none',drawn='';
const items=[...menu.querySelectorAll('button')];
function positionMenu(){
 if(!menu.matches(':popover-open'))return;
 const r=button.getBoundingClientRect(),m=menu.getBoundingClientRect();
 menu.style.left=Math.max(8,Math.min(r.right-m.width,innerWidth-m.width-8))+'px';
 menu.style.top=Math.max(8,r.top-m.height-8)+'px';
}
function openMenu(){menu.showPopover();positionMenu();items.find(item=>item.dataset.socialPreview===mode).focus()}
button.onclick=()=>menu.matches(':popover-open')?menu.hidePopover():openMenu();
button.onkeydown=e=>{if(['ArrowDown','ArrowUp','Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation();openMenu()}};
menu.addEventListener('toggle',()=>button.setAttribute('aria-expanded',String(menu.matches(':popover-open'))));
menu.addEventListener('keydown',e=>{
 // Menu shortcuts must not reach the editor's timeline keyboard handler.
 e.stopPropagation();
 const i=items.indexOf(document.activeElement);
 if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
  e.preventDefault();items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
 }else if(e.key==='Escape'){e.preventDefault();menu.hidePopover();button.focus()}
 else if(e.key==='Tab'){menu.hidePopover();button.focus()}
});
for(const item of items)item.onclick=()=>{
 mode=item.dataset.socialPreview;overlay.dataset.platform=mode;
 for(const choice of items)choice.setAttribute('aria-checked',String(choice===item));
 button.setAttribute('aria-label','Social media preview: '+names[mode]);button.title='Social media preview: '+names[mode];button.classList.toggle('active',mode!=='none');
 button.innerHTML=icon(mode==='none'?'phone':mode)+(mode==='none'?'':`<span class="socialPreviewBadge">${icon('check')}</span>`);
 syncOverlay();menu.hidePopover();button.focus();
};

function markup(w,h){
 const portrait=h>w,side=w-39;
 const text=(x,y,value,size=12,weight=400)=>`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}">${value}</text>`;
 const avatar=(x,y)=>`<circle cx="${x+16}" cy="${y+16}" r="16" fill="white" fill-opacity=".85"/><g color="#666">${icon('user',x+5,y+5,22)}</g>`;
 const actions=mode==='tiktok'?['heart','comment','bookmark','share']:mode==='shorts'?['like','dislike','comment','share','remix']:['heart','comment','send','dots'];
 const gap=portrait?58:39,first=h-73-gap*(actions.length-1);
 let body=`<defs><linearGradient id="socialShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="black" stop-opacity=".18"/><stop offset=".22" stop-color="black" stop-opacity="0"/><stop offset=".68" stop-color="black" stop-opacity="0"/><stop offset="1" stop-color="black" stop-opacity=".38"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#socialShade)"/>`;
 body+=text(14,22,'9:41',12,600)+`<path d="M${w-65} 20v-3m4 3v-6m4 6v-9m4 9V8" stroke="currentColor" stroke-width="2"/><rect x="${w-27}" y="10" width="16" height="9" rx="2" fill="none" stroke="currentColor"/><path d="M${w-9} 13v3" stroke="currentColor"/>`;
 if(mode==='tiktok')body+=text(w/2-102,53,'Explore',13)+text(w/2-38,53,'Following',13)+text(w/2+41,53,'For You',13,700)+`<path d="M${w/2+43} 61h28" stroke="currentColor" stroke-width="2"/>`+icon('search',w-34,37,20);
 else if(mode==='shorts')body+=icon('search',w-68,39,23)+icon('dots',w-34,39,22);
 else body+=text(14,54,'Reels',20,700)+icon('camera',w-36,35,24);
 if(mode==='tiktok')body+=avatar(side-3,first-51);
 actions.forEach((action,i)=>{
  const y=first+i*gap;
  body+=icon(action,side,y,26);
  if(action!=='dots')body+=`<text x="${side+13}" y="${y+(portrait?40:36)}" font-size="10" text-anchor="middle">${action==='dislike'?'Dislike':i===0?'2.8M':'28K'}</text>`;
 });
 const bottom=portrait?88:67;
 if(mode==='tiktok')body+=text(13,h-bottom,'Your name',16,600);
 else body+=avatar(13,h-bottom-21)+text(53,h-bottom,'@yourname',13,600);
 body+=text(13,h-bottom+25,'Your video description',12)+icon('tiktok',13,h-30,15)+text(34,h-18,'Original audio',11);
 body+=icon(mode,w-35,h-31,21);
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" height="100%" font-family="Segoe UI, Arial, sans-serif" fill="currentColor">${body}</svg>`;
}
function syncOverlay(){
 overlay.hidden=mode==='none'||canvas.hidden;
 if(overlay.hidden)return;
 const r=canvas.getBoundingClientRect(),s=stage.getBoundingClientRect(),scale=Math.min(r.width/canvas.width,r.height/canvas.height);
 const width=canvas.width*scale,height=canvas.height*scale;
 Object.assign(overlay.style,{left:r.left-s.left+(r.width-width)/2+'px',top:r.top-s.top+(r.height-height)/2+'px',width:width+'px',height:height+'px'});
 const key=mode+':'+canvas.width+':'+canvas.height;
 if(drawn!==key){drawn=key;const unit=Math.min(canvas.width,canvas.height)/360;overlay.innerHTML=markup(canvas.width/unit,canvas.height/unit)}
}
new ResizeObserver(()=>{syncOverlay();positionMenu()}).observe(stage);
new MutationObserver(syncOverlay).observe(canvas,{attributes:true,attributeFilter:['hidden','width','height']});
document.addEventListener('fullscreenchange',()=>{menu.hidePopover();syncOverlay()});
addEventListener('resize',positionMenu);
