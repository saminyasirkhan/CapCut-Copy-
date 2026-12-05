// Makes speech clearer: takes out background noise, then evens out the volume. The player and exports both use it.
// Returns what to connect the speech to.
export async function cleanVoice(ctx,out){
 await ctx.audioWorklet.addModule(new URL('./denoise.js',import.meta.url));
 const denoise=new AudioWorkletNode(ctx,'denoise',{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]});
 await new Promise((ok,fail)=>{denoise.port.onmessage=e=>e.data?fail(Error(e.data)):ok()});
 const even=new DynamicsCompressorNode(ctx,{threshold:-38,knee:12,ratio:4,attack:.005,release:.2}),lift=new GainNode(ctx,{gain:1.6});
 const peaks=new DynamicsCompressorNode(ctx,{threshold:-4,knee:0,ratio:20,attack:.001,release:.1});
 denoise.connect(even).connect(lift).connect(peaks).connect(out);
 return denoise;
}
