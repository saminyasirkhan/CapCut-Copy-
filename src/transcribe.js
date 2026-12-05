import {pipeline,env} from '@huggingface/transformers';
// The speech model ships with the app, so nothing is downloaded and it works offline.
env.allowRemoteModels=false;env.allowLocalModels=true;env.useBrowserCache=false;
env.localModelPath=new URL('./models/',import.meta.url).href;
env.backends.onnx.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
env.backends.onnx.wasm.numThreads=Math.max(1,Math.min(4,navigator.hardwareConcurrency>>1)); // More than 4 is slower.

// Short lines that suit a phone screen: a new one after a pause, at the end of a sentence, or when full.
function lines(words){
 const out=[];
 for(const {text,timestamp:[start,end]} of words){
  const last=out.at(-1),word=text.trim();if(!word)continue;
  if(last&&start-last.end<.6&&!/[.?!]$/.test(last.text)&&(last.text+' '+word).length<=26){last.text+=' '+word;last.end=end??start+.4}
  else out.push({text:word,start,end:end??start+.4});
 }
 // Hold each line until the next one when the gap is small, so captions don't flicker.
 out.forEach((l,i)=>{const next=out[i+1];if(next&&next.start-l.end<.6)l.end=next.start});
 return out;
}

let model;
self.onmessage=async({data})=>{
 try{
  model??=pipeline('automatic-speech-recognition','whisper-base.en',{device:'wasm',dtype:'q8'});
  const result=await (await model)(data.audio,{return_timestamps:'word',chunk_length_s:30,stride_length_s:5});
  self.postMessage({lines:lines(result.chunks||[])});
 }catch(e){self.postMessage({error:e.message})}
};
