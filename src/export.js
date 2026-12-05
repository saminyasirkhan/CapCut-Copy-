// Renders the timeline frame by frame, straight from the original files. Unlike recording the screen,
// this can't drop frames, whatever the window or the PC is doing.
import {ALL_FORMATS,AudioBufferSink,AudioBufferSource,BlobSource,CanvasSink,CanvasSource,Input,MovOutputFormat,Mp4OutputFormat,Output,StreamTarget,WavOutputFormat,getEncodableVideoCodecs} from 'mediabunny';
import {timeline} from '../dist/timeline.js';
import {isOn,mediaBox} from '../dist/layers.js';
import {cleanVoice} from '../dist/voice.js';

const RATE=48000;
export const videoCodecs=(width,height)=>getEncodableVideoCodecs(['avc','hevc','av1'],{width,height});

// sound: {clean, voice, music, musicFile, musicStart, loop}, volumes 0 to 1.
async function mix(clips,layers,open,length,sound,signal){
 const ctx=new OfflineAudioContext(2,Math.max(1,Math.ceil(length*RATE)),RATE);
 const play=(buffer,volume,at,loop=false,out=ctx.destination)=>{const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;source.loop=loop;gain.gain.value=volume;source.connect(gain).connect(out);source.start(at)};
 const voice=new GainNode(ctx,{gain:sound.voice}),speech=sound.clean?await cleanVoice(ctx,voice):voice;voice.connect(ctx.destination);
 const parts=[
  ...timeline(clips).map(({clip,offset,duration})=>({clip,offset,duration,volume:1,out:speech})),
  ...layers.filter(l=>!l.src.image&&l.volume).map(l=>({clip:{src:l.src,start:l.from,end:l.from+l.end-l.start},offset:l.start,duration:l.end-l.start,volume:l.volume,out:voice})),
 ];
 for(const {clip,offset,duration,volume,out:to} of parts){
  const track=await (await open(clip.src.file)).getPrimaryAudioTrack();
  if(!track||!await track.canDecode())continue;
  let out,next=null;
  for await(const {buffer,timestamp} of new AudioBufferSink(track).buffers(clip.start,clip.end)){
   signal.throwIfAborted();
   out??=new AudioBuffer({length:Math.ceil(duration*buffer.sampleRate),numberOfChannels:buffer.numberOfChannels,sampleRate:buffer.sampleRate});
   // Some files round their timestamps. Join pieces end to end unless there's a real gap, or they'd click.
   const exact=Math.round((timestamp-clip.start)*buffer.sampleRate),at=next!==null&&Math.abs(exact-next)<buffer.sampleRate*.05?next:exact;
   next=at+buffer.length;
   if(at<out.length&&next>0)for(let ch=0;ch<out.numberOfChannels;ch++)out.copyToChannel(buffer.getChannelData(ch).subarray(Math.max(0,-at)),ch,Math.max(0,at));
  }
  if(out)play(out,volume,offset,false,to);
 }
 if(sound.musicFile)play(await ctx.decodeAudioData(await sound.musicFile.arrayBuffer()),sound.music,sound.musicStart,sound.loop);
 return ctx.startRendering();
}
const second=(audio,s)=>{
 const from=s*RATE,length=Math.min(RATE,audio.length-from);if(length<=0)return null;
 const part=new AudioBuffer({length,numberOfChannels:2,sampleRate:RATE});
 for(const ch of [0,1])part.copyToChannel(audio.getChannelData(ch).subarray(from,from+length),ch);
 return part;
};

// video: {format, codec, width, height, fit, fps, bitrate, cover} or null. audio: {format} or null.
// layers: the videos and photos on top. text(ctx, clip, time in clip, time on timeline) draws the words.
// create(extension) opens a file to write to.
export async function render({clips,layers,video,audio,sound,text,create,progress,signal}){
 const inputs=new Map(),outputs=[],overlays=layers.map(l=>({l,frames:null}));
 const open=async file=>{if(!inputs.has(file))inputs.set(file,new Input({formats:ALL_FORMATS,source:new BlobSource(file)}));return inputs.get(file)};
 const start=async(extension,format,addTracks)=>{
  const file=await create(extension),output=new Output({format,target:new StreamTarget(new WritableStream({write:({data,position})=>file.write(data,position)}),{chunked:true})});
  outputs.push(output);addTracks(output);await output.start();return output;
 };
 try{
  const length=clips.reduce((sum,c)=>sum+c.end-c.start,0),seconds=Math.ceil(length),packets=Math.ceil(length*RATE/1024)+100;
  const mixed=await mix(clips,layers,open,length,sound,signal);
  if(audio){
   const wav=audio.format==='wav',source=new AudioBufferSource(wav?{codec:'pcm-s16'}:{codec:'aac',bitrate:192000});
   const output=await start(audio.format,wav?new WavOutputFormat():new Mp4OutputFormat({fastStart:'reserve'}),o=>o.addAudioTrack(source,{maximumPacketCount:packets}));
   for(let s=0;s<seconds;s++){signal.throwIfAborted();const part=second(mixed,s);if(part)await source.add(part)}
   await output.finalize();
  }
  if(video){
   const {width,height,fps}=video,frames=Math.max(1,Math.round(length*fps));
   const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{alpha:false});
   const picture=new CanvasSource(canvas,{codec:video.codec,bitrate:video.bitrate}),speech=new AudioBufferSource({codec:'aac',bitrate:192000});
   const output=await start(video.format,new (video.format==='mov'?MovOutputFormat:Mp4OutputFormat)({fastStart:'reserve'}),o=>{
    o.addVideoTrack(picture,{frameRate:fps,maximumPacketCount:frames+10});o.addAudioTrack(speech,{maximumPacketCount:packets});
    if(video.cover)o.setMetadataTags({images:[{data:video.cover,mimeType:'image/jpeg',kind:'coverFront'}]});
   });
   // Each overlay video hands out its next frame whenever it's on screen.
   const framesOf=async(l,from)=>{
    const track=await (await open(l.src.file)).getPrimaryVideoTrack();
    if(!track||!await track.canDecode())throw Error(`${l.src.name} can't be exported on this PC`);
    const first=await track.getFirstTimestamp(),times=[];
    for(let n=from;n<frames&&isOn(l,n/fps);n++)times.push(Math.max(first,l.from+n/fps-l.start)+.001);
    return new CanvasSink(track,{width:Math.max(2,Math.round(mediaBox(l,width,height).width)),alpha:true,poolSize:2}).canvasesAtTimestamps(times);
   };
   let f=0;const parts=timeline(clips);
   for(const [i,{clip,offset,duration}] of parts.entries()){
    const track=await (await open(clip.src.file)).getPrimaryVideoTrack();
    if(!track||!await track.canDecode())throw Error(`${clip.src.name} can't be exported on this PC`);
    const first=await track.getFirstTimestamp(),last=i===parts.length-1?frames:Math.min(frames,Math.ceil((offset+duration)*fps-1e-6)),times=[];
    // A millisecond late, so rounding never picks the frame before.
    for(let n=f;n<last;n++)times.push(Math.max(first,Math.min(clip.end,clip.start+n/fps-offset)+.001));
    const sink=new CanvasSink(track,{width,height,fit:video.fit,poolSize:2});let n=0;
    for await(const frame of sink.canvasesAtTimestamps(times)){
     signal.throwIfAborted();
     if(frame)ctx.drawImage(frame.canvas,0,0);
     for(const o of overlays)if(isOn(o.l,f/fps)){
      const b=mediaBox(o.l,width,height);let picture=o.l.src.image;
      if(!picture){o.frames??=await framesOf(o.l,f);picture=(await o.frames.next()).value?.canvas}
      if(picture)ctx.drawImage(picture,b.left,b.top,b.width,b.height);
     }
     text(ctx,clip,times[n++],f/fps);
     if(f%fps===0){const part=second(mixed,f/fps);if(part)await speech.add(part)}
     await picture.add(f/fps,1/fps);f++;progress(f/frames);
    }
   }
   await output.finalize();
  }
 }catch(e){for(const o of outputs)if(o.state!=='finalized')await o.cancel().catch(()=>{});throw e}
 finally{for(const o of overlays)await o.frames?.return();for(const i of inputs.values())i.dispose()}
}
