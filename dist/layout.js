// Tabs and menu only. Editing lives in app.js.
const all=selector=>[...document.querySelectorAll(selector)];
function showTool(name,sub){
 all('[data-pane]').forEach(p=>p.hidden=p.dataset.pane!==name);
 all('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===name));
 if(sub)showSub(sub);
}
function showSub(name){
 const tool=document.querySelector(`[data-sub="${name}"]`).closest('.tool');
 tool.querySelectorAll('[data-sub]').forEach(b=>b.classList.toggle('active',b.dataset.sub===name));
 tool.querySelectorAll('[data-subpane]').forEach(p=>p.hidden=p.dataset.subpane!==name);
}
all('[data-tool]').forEach(b=>b.onclick=()=>showTool(b.dataset.tool));
all('[data-sub]').forEach(b=>b.onclick=()=>showSub(b.dataset.sub));
document.addEventListener('showtool',e=>showTool(...e.detail));

const menu=document.getElementById('menu'),menuButton=document.getElementById('menuButton');
const presses=all('[data-press]'),target=b=>document.getElementById(b.dataset.press);
for(const b of presses)b.onclick=()=>target(b).click();
const toggleMenu=open=>{menu.hidden=!open;for(const b of presses)b.disabled=target(b).disabled;menuButton.setAttribute('aria-expanded',open)};
menuButton.onclick=()=>toggleMenu(menu.hidden);
document.addEventListener('click',e=>{if(!menuButton.contains(e.target)&&!e.target.matches('.menuGroup>button'))toggleMenu(false)});
document.getElementById('quit').onclick=()=>close();
document.addEventListener('keydown',e=>{if(e.key==='Escape')toggleMenu(false)});
for(const id of ['menuImport','railImport'])document.getElementById(id).onclick=()=>document.getElementById('file').click();
