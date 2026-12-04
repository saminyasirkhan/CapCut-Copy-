export function timeline(clips){let offset=0;return clips.map(c=>{const duration=Math.max(0,c.end-c.start),item={clip:c,offset,duration};offset+=duration;return item})}
export function timelineCaptions(clips){return timeline(clips).flatMap(({clip:c,offset})=>c.captions.filter(t=>t.end>c.start&&t.start<c.end).map(t=>({...t,start:offset+Math.max(0,t.start-c.start),end:offset+Math.min(c.end,t.end)-c.start}))).sort((a,b)=>a.start-b.start)}
export function musicTime(offset,duration,loop){return duration>0?(loop?offset%duration:Math.min(offset,duration)):0}
