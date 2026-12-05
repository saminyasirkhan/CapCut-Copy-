// Takes background noise out of speech. Runs in the sound thread, on 480 samples at a time at 48 kHz.
import {Rnnoise} from '@shiguredo/rnnoise-wasm';
globalThis.window=globalThis; // The library checks for a web page, but doesn't need one.
const loading=Rnnoise.load(),SIZE=480;

registerProcessor('denoise',class extends AudioWorkletProcessor{
 filling=new Float32Array(SIZE);ready=new Float32Array(SIZE);at=0;quiet=0;
 constructor(){
  super();
  loading.then(r=>{this.state=r.createDenoiseState();this.port.postMessage('')},e=>this.port.postMessage(String(e)));
 }
 process([[sound]],[[out]]){
  for(let i=0;i<out.length;i++){
   out[i]=this.ready[this.at]/32768;this.filling[this.at]=(sound?.[i]||0)*32768;
   if(++this.at<SIZE)continue;
   this.at=0;this.quiet=this.filling.some(x=>x)?0:this.quiet+1;
   if(this.quiet<10)this.state?.processFrame(this.filling); // Nothing to do while the video is paused.
   [this.filling,this.ready]=[this.ready,this.filling];
  }
  return true;
 }
});
