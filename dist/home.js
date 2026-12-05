// The home page: every saved project, newest first. Opening and saving one is in app.js.
const $=id=>document.getElementById(id);
let projects=[],inTrash=false,open;
export const onOpen=action=>{open=action};
export async function loadProjects(){projects=await desktop.listProjects();draw()}
export function freeName(name){
 const taken=new Set(projects.map(p=>p.name));let n=0;
 while(taken.has(name+(n?` (${n})`:'')))n++;
 return name+(n?` (${n})`:'');
}

function size(bytes){let i=0;for(;bytes>=1000&&i<4;i++)bytes/=1024;return (i?bytes.toFixed(1):bytes)+'BKMGT'[i]}
function length(seconds){const s=Math.round(seconds);return [s/60,s%60].map(n=>String(Math.floor(n)).padStart(2,'0')).join(':')}
function button(icon,label,action){
 const b=document.createElement('button');b.innerHTML=`<svg><use href="#i-${icon}"/></svg>`;b.title=label;
 b.onclick=async()=>{await action();await loadProjects()};return b;
}
function card(p){
 const el=document.createElement('div'),main=document.createElement('button'),thumb=document.createElement('span'),name=document.createElement('b'),info=document.createElement('small'),tools=document.createElement('div');
 el.className='project';main.className='openProject';thumb.className='picture';tools.className='projectTools';
 if(p.thumb)thumb.style.backgroundImage=`url(${p.thumb})`;
 name.textContent=main.title=p.name;info.textContent=`${size(p.size)} | ${length(p.length)}`;
 main.append(thumb,name,info);main.disabled=inTrash;main.onclick=()=>open(p.id);
 if(inTrash)tools.append(button('undo','Restore',()=>desktop.changeProject(p.id,{trashed:false})),button('trash','Move to the Windows Recycle Bin',()=>desktop.deleteProject(p.id)));
 else tools.append(button('copy','Duplicate',()=>desktop.copyProject(p.id,freeName(p.name+'-copy'))),button('trash','Move to Trash',()=>desktop.changeProject(p.id,{trashed:true})));
 for(const b of tools.children)b.setAttribute('aria-label',`${b.title}: ${p.name}`);
 el.append(main,tools);return el;
}
function draw(){
 const find=$('findProject').value.trim().toLowerCase();
 const shown=projects.filter(p=>!!p.trashed===inTrash&&p.name.toLowerCase().includes(find));
 $('projectsTitle').textContent=inTrash?'Trash':'Projects';$('showTrash').lastChild.textContent=inTrash?'Back to projects':'Trash';
 $('projectList').replaceChildren(...shown.map(card));
 $('noProjects').hidden=shown.length>0;
 $('noProjects').textContent=find?'No projects match your search.':inTrash?'Trash is empty.':'Your projects will show up here. They save by themselves.';
}
$('findProject').oninput=draw;
$('showTrash').onclick=()=>{inTrash=!inTrash;draw()};
