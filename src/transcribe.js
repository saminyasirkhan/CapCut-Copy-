import { pipeline, env } from '@huggingface/transformers';
env.allowLocalModels=false; env.backends.onnx.wasm.wasmPaths=new URL('./vendor/', import.meta.url).href;
env.backends.onnx.wasm.numThreads=1;
let transcriber;
self.onmessage=async({data})=>{try{transcriber??=await pipeline('automatic-speech-recognition','Xenova/whisper-tiny.en',{device:'wasm',dtype:'q8',progress_callback:p=>{if(p.status==='progress')self.postMessage({status:`Downloading speech model… ${Math.round(p.progress)}% (${p.file})`})}});self.postMessage({status:'Transcribing speech locally… this may take a few minutes.'});const result=await transcriber(data.audio,{return_timestamps:true,chunk_length_s:30,stride_length_s:5});self.postMessage({result})}catch(e){self.postMessage({error:e.message})}};

