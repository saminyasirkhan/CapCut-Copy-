const {spawn}=require('child_process'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const run=(exe,args)=>new Promise((resolve,reject)=>{let output='',error='';const p=spawn(exe,args,{windowsHide:true});p.stdout.on('data',d=>output+=d);p.stderr.on('data',d=>error=(error+d).slice(-4000));p.on('error',reject);p.on('close',code=>code?reject(Error(error||'Speed processing failed')):resolve(output))});
function binary(name){
 const root=path.join(process.env.LOCALAPPDATA,'Microsoft','WinGet','Packages');
 try{for(const folder of fs.readdirSync(root).filter(n=>n.startsWith('Gyan.FFmpeg_'))){const dir=path.join(root,folder);for(const child of fs.readdirSync(dir)){const file=path.join(dir,child,'bin',name+'.exe');if(fs.existsSync(file))return file}}}catch{}
 return name;
}
function segments(start,end,points){
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start)throw Error('Invalid clip range');
 if(!Array.isArray(points)||points.length!==5||points.some(n=>!Number.isFinite(n)||n<.25||n>4))throw Error('Speed must be between 0.25x and 4x');
 const count=points.every(n=>n===points[0])?1:32,length=end-start;
 return Array.from({length:count},(_,i)=>{const t=(i+.5)/count*4,j=Math.min(3,Math.floor(t)),rate=points[j]+(points[j+1]-points[j])*(t-j);return {start:i*length/count,end:(i+1)*length/count,rate,duration:length/count/rate}});
}
module.exports={segments,async makeSpeed(folder,file,start,end,points,pitch){
 const parts=segments(start,end,points),info=JSON.parse(await run(binary('ffprobe'),['-v','error','-show_streams','-of','json',file])),audio=info.streams.some(s=>s.codec_type==='audio');
 if(!info.streams.some(s=>s.codec_type==='video'))throw Error('Select a video clip');
 fs.mkdirSync(folder,{recursive:true});const target=path.join(folder,'speed-'+crypto.randomUUID()+'.mp4');
 const n=parts.length,filters=[];
 if(n>1&&audio)filters.push(`[0:a]asplit=${n}${parts.map((_,i)=>`[a${i}]`).join('')}`);
 let elapsed=0;const knots=parts.map(p=>{const at=elapsed;elapsed+=p.duration;return {...p,at}});let expr=String(elapsed);for(const p of knots.slice().reverse())expr=`if(lt(T,${p.end}),${p.at}+(T-${p.start})/${p.rate},${expr})`;
 filters.push(`[0:v]setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${end-start},trim=duration=${end-start},setpts='(${expr})/TB',fps=30,tpad=stop_mode=clone:stop_duration=0.1,trim=duration=${elapsed}[v]`);
 for(const [i,s] of parts.entries()){

  if(audio){const tempo=pitch?`aresample=48000,asetrate=${48000*s.rate},aresample=48000`:s.rate<.5?`atempo=0.5,atempo=${s.rate*2}`:s.rate>2?`atempo=2,atempo=${s.rate/2}`:`atempo=${s.rate}`;
   filters.push(`[${n>1?'a'+i:'0:a'}]atrim=start=${s.start}:end=${s.end},asetpts=PTS-STARTPTS,${tempo},apad,atrim=duration=${s.duration},asetpts=PTS-STARTPTS[ao${i}]`);
  }
 }
 if(audio)filters.push(parts.map((_,i)=>`[ao${i}]`).join('')+`concat=n=${n}:v=0:a=1[a]`);
 try{await run(binary('ffmpeg'),['-v','error','-nostdin','-ss',String(start),'-t',String(end-start),'-i',file,'-filter_complex',filters.join(';'),'-map','[v]',...(audio?['-map','[a]']:[]),'-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p',...(audio?['-c:a','aac','-b:a','192k']:[]),'-movflags','+faststart',target]);return {file:target,parts}}
 catch(e){await fs.promises.rm(target,{force:true});throw e}
}};
