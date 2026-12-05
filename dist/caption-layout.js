export function captionLayout(ctx,text,style,w,h,position,defaultY=.78,scale=1){
 const spacing=style.line||1.25;
 let size=Math.round(scale*(style.size?Math.min(w,h)*style.size:w*(style.small?.046:.06))),lines=[],width=0;
 const content=style.upper?text.toUpperCase():text;
 for(;;){
  ctx.font=`${style.italic?'italic ':''}${style.weight} ${size}px ${style.font}`;
  lines=[];
  for(const part of content.split('\n')){
   let line='';
   for(const word of part.trim().split(/\s+/)){
    if(ctx.measureText(word).width>w*.82){
     if(line){lines.push(line);line=''}
     for(const char of word){if(ctx.measureText(line+char).width>w*.82&&line){lines.push(line);line=''}line+=char}
    }else if(line&&ctx.measureText(line+' '+word).width>w*.82){lines.push(line);line=word}else line=line?line+' '+word:word;
   }
   if(line)lines.push(line);
  }
  if(!lines.length)lines=[''];
  width=Math.max(...lines.map(t=>ctx.measureText(t).width));
  if(lines.length*size*spacing+size<=h*.9||size<=4)break;
  size=Math.max(4,Math.floor(size*.9));
 }
 const pad=Math.max(size*.4,style.glow?28:12),halfW=Math.min(w/2-4,width/2+pad),halfH=Math.min(h/2-4,lines.length*size*spacing/2+pad);
 const x=Math.max(halfW+4,Math.min(w-halfW-4,(position?.x??.5)*w));
 const y=Math.max(halfH+4,Math.min(h-halfH-4,(position?.y??defaultY)*h));
 return {size,lines,x,y,lh:size*spacing,left:x-halfW,right:x+halfW,top:y-halfH,bottom:y+halfH};
}
export function canvasPoint(canvas,clientX,clientY){
 const r=canvas.getBoundingClientRect(),scale=Math.min(r.width/canvas.width,r.height/canvas.height);
 const left=r.left+(r.width-canvas.width*scale)/2,top=r.top+(r.height-canvas.height*scale)/2;
 return {x:(clientX-left)/scale,y:(clientY-top)/scale};
}
