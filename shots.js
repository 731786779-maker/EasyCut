const round = value => Math.round(value*100)/100;
const average = values => values.reduce((sum,value)=>sum+value,0)/Math.max(1,values.length);
const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)] || 0;

export function visualDistance(a,b) {
  if(!a?.pixels?.length || a.pixels.length!==b?.pixels?.length) return .2;
  let delta=0, edge=0;
  for(let i=0;i<a.pixels.length;i++){
    delta+=Math.abs(a.pixels[i]-b.pixels[i]);
    if(i%32) {
      const first=a.pixels[i]-a.pixels[i-1], second=b.pixels[i]-b.pixels[i-1];
      edge+=Math.abs(first-second);
    }
  }
  const histogramDifference = average(a.hist.map((value,i)=>Math.abs(value-b.hist[i])));
  return .66*(delta/a.pixels.length/255)+.24*Math.min(1,edge/a.pixels.length/255)+.10*Math.min(1,histogramDifference*8);
}
export function analyzePixels(rgba,at) {
  const pixels=new Uint8Array(rgba.length/4), hist=Array(8).fill(0);
  let light=0, detail=0, darkCount=0, brightCount=0;
  for(let i=0;i<pixels.length;i++){
    const k=i*4;
    const value=Math.round(.213*rgba[k]+.715*rgba[k+1]+.072*rgba[k+2]);
    pixels[i]=value;
    hist[value>>5]++;
    light+=value;
    if(i%32) detail+=Math.abs(value-pixels[i-1]);
    if(value<12)darkCount++;
    if(value>245)brightCount++;
  }
  const brightness=light/pixels.length;
  const texture=detail/pixels.length;
  const blank=Math.max(darkCount,brightCount)/pixels.length>.95 && texture<4;
  return {at,pixels,hist:hist.map(value=>value/pixels.length),brightness,texture,blank};
}
function quality(frame) {
  return Math.min(frame.texture/25,1)*.50+(1-Math.abs(frame.brightness-118)/143)*.35+(frame.blank?0:.15);
}

export function findShots(frames,duration) {
  if(frames.length<2) return [];
  const differences=frames.map((frame,i)=>i?visualDistance(frames[i-1],frame):0);
  const cuts=[{time:0,index:0}];
  for(let i=1;i<frames.length;i++){
    const around=differences.slice(Math.max(1,i-3),i).concat(differences.slice(i+1,i+4));
    const baseline=median(around);
    const gap=frames[i].at-frames[i-1].at;
    const estimated=(frames[i].at+frames[i-1].at)/2;
    const blankChange=frames[i].blank!==frames[i-1].blank;
    const visualCut=differences[i]>.045 && (differences[i]>baseline*2.3+.025 || differences[i]>.24);
    if((blankChange || visualCut) && estimated-cuts.at(-1).time>=Math.max(.52,gap*.6)) {
      cuts.push({time:estimated,index:i});
    }
  }
  return cuts.flatMap((cut,i)=>{
    const next=cuts[i+1]??{time:duration,index:frames.length};
    const inside=frames.slice(cut.index,next.index);
    const usable=inside.filter(frame=>!frame.blank);
    if(!usable.length || next.time-cut.time<.40)return [];
    const middle=(cut.time+next.time)/2;
    const representative=[...usable].sort((a,b)=>
      (quality(b)-Math.abs(b.at-middle)/Math.max(.1,next.time-cut.time)*.35)-
      (quality(a)-Math.abs(a.at-middle)/Math.max(.1,next.time-cut.time)*.35))[0];
    return [{from:round(cut.time),to:round(next.time),at:round(representative.at),quality:quality(representative),
      representative,samples:usable}];
  });
}

export function shortlist(shots,max=10,similarity=.009) {
  if(!shots.length)return [];
  const groups=[];
  for(const shot of shots){
    const idx=groups.findIndex(other=>visualDistance(other.representative,shot.representative)<similarity);
    if(idx<0)groups.push(shot);
    else if(shot.quality>groups[idx].quality+.09)groups[idx]=shot;
  }
  groups.sort((a,b)=>a.from-b.from);
  if(groups.length<=max)return groups;
  const end=groups.at(-1).to;
  const length=end/max;
  const chosen=new Set();
  for(let i=0;i<max;i++){
    const choices=groups.filter(shot=>shot.at>=i*length&&shot.at<(i+1)*length);
    choices.sort((a,b)=>b.quality-a.quality);
    if(choices[0])chosen.add(choices[0]);
  }
  for(const shot of [...groups].sort((a,b)=>b.quality-a.quality)){
    if(chosen.size>=max)break;
    chosen.add(shot);
  }
  return [...chosen].sort((a,b)=>a.from-b.from);
}

export function chapterWindows(samples,duration,maximum=10) {
  // Motion graphics often change through wipes or animated states with no hard cut.
  const count=Math.min(maximum,Math.floor(duration/4));
  if(count<4)return [];
  const step=duration/count;
  const windows=Array.from({length:count},(_,i)=>{
    const from=i*step,to=(i+1)*step,center=(from+to)/2;
    const frames=samples.filter(s=>!s.blank&&s.at>=from&&s.at<to);
    const representative=[...frames].sort((a,b)=>
      (quality(b)-Math.abs(b.at-center)/step*.5)-(quality(a)-Math.abs(a.at-center)/step*.5))[0];
    return representative?{from:round(from),to:round(to),at:round(representative.at),
      representative,quality:quality(representative),method:'window'}:null;
  }).filter(Boolean);
  const distinct=shortlist(windows,maximum,.016);
  return distinct.length>=4?distinct:[];
}

export function sampleMoments(duration,max=88) {
  const count=Math.max(1,Math.min(max,Math.ceil(duration/.48)));
  return Array.from({length:count},(_,i)=>Math.min(Math.max(0,duration-.02),Math.max(.008,(i+.5)*duration/count)));
}
