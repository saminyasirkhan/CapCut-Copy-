// MediaRecorder writes "fragmented" MP4s: many small pieces, no overall index. Some upload sites
// and editors reject those. standardMp4() rebuilds the same recording as an ordinary MP4 with its
// index first. Sound and picture data are copied as they are, never re-encoded.
const CONTAINERS=new Set(['trak','mdia','minf','stbl']);
const typeAt=(d,at)=>String.fromCharCode(...[4,5,6,7].map(i=>d.getUint8(at+i)));
function boxes(d,from=0,to=d.byteLength){
 const list=[];
 while(from<to){const size=d.getUint32(from);if(size<8||from+size>to)throw Error('Unexpected MP4 layout');list.push({type:typeAt(d,from),at:from,body:from+8,end:from+size});from+=size}
 return list;
}
const find=(d,parent,type)=>boxes(d,parent.body,parent.end).find(b=>b.type===type);
const copy=(d,b)=>new Uint8Array(d.buffer.slice(d.byteOffset+b.at,d.byteOffset+b.end));
function words(list){const d=new DataView(new ArrayBuffer(list.length*4));list.forEach((n,i)=>d.setUint32(i*4,n));return new Uint8Array(d.buffer)}
function box(type,...parts){
 const size=8+parts.reduce((n,p)=>n+p.length,0),out=new Uint8Array(size);
 out.set(words([size]));out.set([...type].map(c=>c.charCodeAt(0)),4);
 let at=8;for(const p of parts){out.set(p,at);at+=p.length}
 return out;
}
// Copies a header box (mvhd, tkhd, mdhd) with its real duration filled in.
function withDuration(d,b,duration){
 const out=copy(d,b),v=new DataView(out.buffer),long=v.getUint8(8)===1,at=b.type==='tkhd'?(long?36:28):(long?32:24);
 long?v.setBigUint64(at,BigInt(duration)):v.setUint32(at,duration);return out;
}
const timescale=(d,b)=>d.getUint32(b.body+(d.getUint8(b.body)===1?20:12));

function readFragment(d,moofAt,tracks){
 for(const traf of boxes(d,8).filter(b=>b.type==='traf')){
  const tfhd=find(d,traf,'tfhd'),tfdt=find(d,traf,'tfdt'),flags=d.getUint32(tfhd.body)&0xffffff;
  const track=tracks.get(d.getUint32(tfhd.body+4));let p=tfhd.body+8;
  if(flags&1||!(flags&0x20000))throw Error('Unexpected MP4 layout');
  if(flags&2)p+=4;
  const base={duration:track.duration,size:track.size,flags:track.flags};
  if(flags&8){base.duration=d.getUint32(p);p+=4}
  if(flags&16){base.size=d.getUint32(p);p+=4}
  if(flags&32)base.flags=d.getUint32(p);
  let time=d.getUint8(tfdt.body)===1?Number(d.getBigUint64(tfdt.body+4)):d.getUint32(tfdt.body+4);
  for(const trun of boxes(d,traf.body,traf.end).filter(b=>b.type==='trun')){
   const has=d.getUint32(trun.body)&0xffffff,count=d.getUint32(trun.body+4);let q=trun.body+8;
   if(!(has&1)||has&0x800)throw Error('Unexpected MP4 layout');
   if(count)track.chunks.push({from:moofAt+d.getInt32(q),count}); // Recordings can end with an empty piece.
   q+=4;
   let first=null;if(has&4){first=d.getUint32(q);q+=4}
   for(let i=0;i<count;i++){
    const s={time,...base};if(i===0&&first!==null)s.flags=first;
    if(has&0x100){s.duration=d.getUint32(q);q+=4}
    if(has&0x200){s.size=d.getUint32(q);q+=4}
    if(has&0x400){s.flags=d.getUint32(q);q+=4}
    track.samples.push(s);time+=s.duration;
   }
  }
 }
}

function sampleTables(track,place){
 const {samples,chunks}=track,runs=[],perChunk=[];
 samples.forEach((s,i)=>{
  // Each sample lasts until the next begins, which also closes any gap between pieces.
  const length=i+1<samples.length?samples[i+1].time-(i?s.time:0):s.duration;
  const last=runs.at(-1);if(last?.[1]===length)last[0]++;else runs.push([1,length]);
 });
 chunks.forEach((c,i)=>{if(perChunk.at(-1)?.[1]!==c.count)perChunk.push([i+1,c.count,1])});
 const keys=samples.flatMap((s,i)=>s.flags&0x10000?[]:[i+1]);
 const table=(type,rows,...head)=>box(type,words([0,...head]),words(rows));
 return [table('stts',runs.flat(),runs.length),table('stsc',perChunk.flat(),perChunk.length),table('stsz',samples.map(s=>s.size),0,samples.length),
  table('stco',chunks.map(c=>place(c.from)),chunks.length),...(keys.length<samples.length?[table('stss',keys,keys.length)]:[])];
}

export async function standardMp4(blob){
 const read=async(from,to)=>new DataView(await blob.slice(from,to).arrayBuffer()),tracks=new Map(),media=[];
 let moov=null,mediaSize=0;
 for(let at=0;at<blob.size;){
  const head=await read(at,at+16),type=typeAt(head,0);let size=head.getUint32(0),header=8;
  if(size===1){size=Number(head.getBigUint64(8));header=16}
  if(size<header||at+size>blob.size)throw Error('Unexpected MP4 layout');
  if(type==='moov'){
   moov=await read(at,at+size);
   for(const b of boxes(moov,8).filter(b=>b.type==='mvex'))for(const t of boxes(moov,b.body,b.end).filter(x=>x.type==='trex'))
    tracks.set(moov.getUint32(t.body+4),{duration:moov.getUint32(t.body+12),size:moov.getUint32(t.body+16),flags:moov.getUint32(t.body+20),samples:[],chunks:[]});
  }else if(type==='moof')readFragment(await read(at,at+size),at,tracks);
  else if(type==='mdat'){media.push({from:at+header,to:at+size,start:mediaSize});mediaSize+=size-header}
  at+=size;
 }
 if(!moov||!media.length||mediaSize>0xf0000000)throw Error('Unexpected MP4 layout');

 const top=boxes(moov,8),mvhd=top.find(b=>b.type==='mvhd'),movieScale=timescale(moov,mvhd);
 const ftyp=box('ftyp',new TextEncoder().encode('isom'),words([512]),new TextEncoder().encode('isomiso2avc1mp41'));
 const build=mediaAt=>{
  const place=from=>{const m=media.find(m=>from>=m.from&&from<m.to);if(!m)throw Error('Unexpected MP4 layout');return mediaAt+m.start+from-m.from};
  let longest=0;
  const traks=top.filter(b=>b.type==='trak').map(trak=>{
   const tkhd=find(moov,trak,'tkhd'),id=moov.getUint32(tkhd.body+(moov.getUint8(tkhd.body)===1?20:12)),track=tracks.get(id);
   if(!track?.samples.length)return null;
   const end=track.samples.at(-1),ticks=end.time+end.duration,scale=timescale(moov,find(moov,find(moov,trak,'mdia'),'mdhd')),duration=Math.round(ticks/scale*movieScale);
   longest=Math.max(longest,duration);
   const rebuild=b=>{
    if(b.type==='tkhd')return withDuration(moov,b,duration);
    if(b.type==='mdhd')return withDuration(moov,b,ticks);
    if(b.type==='stbl')return box('stbl',copy(moov,find(moov,b,'stsd')),...sampleTables(track,place));
    return CONTAINERS.has(b.type)?box(b.type,...boxes(moov,b.body,b.end).map(rebuild)):copy(moov,b);
   };
   return rebuild(trak);
  }).filter(Boolean);
  return box('moov',withDuration(moov,mvhd,longest),...traks);
 };
 // The index comes first, so its own size decides where the media starts.
 const mediaAt=ftyp.length+build(0).length+8;
 const mdat=new Uint8Array(8);mdat.set(words([mediaSize+8]));mdat.set(new TextEncoder().encode('mdat'),4);
 return new Blob([ftyp,build(mediaAt),mdat,...media.map(m=>blob.slice(m.from,m.to))],{type:'video/mp4'});
}
