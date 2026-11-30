import {analyzePixels,chapterWindows,findShots,sampleMoments,shortlist} from './shots.js';

export async function scanVideo(media, asset, move, capture, maxFrames, sampleLimit, signal) {
  const points=sampleMoments(asset.duration,sampleLimit);
  const canvas=document.createElement('canvas');
  canvas.width=32;
  canvas.height=18;
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const samples=[];
  for(const time of points){
    await move(time);
    signal.throwIfAborted();
    ctx.drawImage(media,0,0,32,18);
    samples.push(analyzePixels(ctx.getImageData(0,0,32,18).data,media.currentTime));
  }
  const hardShots=shortlist(findShots(samples,asset.duration),maxFrames);
  const softShots=hardShots.length<4?chapterWindows(samples,asset.duration,maxFrames):[];
  const shots=softShots.length>hardShots.length?softShots:hardShots;
  const selected=shots.map(shot=>shot.at);
  if(selected.length===1 && maxFrames>=3 && asset.duration>5){
    const shot=shots[0], span=shot.to-shot.from;
    if(span>4)selected.push(shot.from+span*.26,shot.from+span*.74);
  }
  if(!selected.length && !samples.every(s=>s.blank))selected.push(points[Math.floor(points.length/2)]);
  const frames=[];
  for(const time of [...new Set(selected)].sort((a,b)=>a-b)){
    await move(time);
    frames.push(capture(media,media.currentTime,'shot'));
  }
  return {frames,shots:shots.map(({from,to,at,quality,method})=>({from,to,at,method:method??'cut',quality:Number(quality.toFixed(3))})),
    scan:{samples:samples.length,approximate:true}};
}

function imageFromURL(data){
  return new Promise((resolve,reject)=>{
    const picture=new Image();
    picture.onload=()=>resolve(picture);
    picture.onerror=()=>reject(new Error('无法生成画面参考图。'));
    picture.src=data;
  });
}
export async function contactSheets(assets,signal,{compact=false}={}){
  const indexed=assets.flatMap((asset,n)=>asset.frames.map(frame=>({asset:asset.id,assetIndex:n+1,...frame})));
  // Keep one high-signal frame from every selected shot before adding finer timing references.
  const coarse=indexed.filter(frame=>frame.pass!=='refined');
  const fine=indexed.filter(frame=>frame.pass==='refined');
  const budget=Math.max(0,(compact?Math.max(8,coarse.length):40)-coarse.length);
  const distributed=fine.length<=budget ? fine :
    Array.from({length:budget},(_,i)=>fine[Math.floor((i+.5)*fine.length/budget)]);
  const frames=[...coarse,...distributed].sort((a,b)=>a.assetIndex-b.assetIndex || a.at-b.at);
  const result=[];
  for(let offset=0;offset<frames.length;offset+=8){
    signal.throwIfAborted();
    const batch=frames.slice(offset,offset+8);
    const canvas=document.createElement('canvas');
    const cols=Math.min(4,batch.length), rows=Math.ceil(batch.length/cols);
    const cellWidth=310, cellHeight=235;
    canvas.width=cols*cellWidth;
    canvas.height=rows*cellHeight;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#121519';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    const images=await Promise.all(batch.map(frame=>imageFromURL(frame.image)));
    for(const [i,picture] of images.entries()){
      const x=(i%cols)*cellWidth,y=Math.floor(i/cols)*cellHeight;
      const scale=Math.min((cellWidth-12)/picture.width,(cellHeight-35)/picture.height);
      const w=picture.width*scale,h=picture.height*scale;
      ctx.drawImage(picture,x+(cellWidth-w)/2,y+(cellHeight-32-h)/2,w,h);
      ctx.fillStyle='#e4eaf0';
      ctx.font='600 14px monospace';
      ctx.fillText(`#${i+1}  Asset ${batch[i].assetIndex}  ${batch[i].at.toFixed(2)}s`,x+8,y+cellHeight-12);
    }
    let image=canvas.toDataURL('image/jpeg',.76);
    if(image.length>280000)image=canvas.toDataURL('image/jpeg',.54);
    if(image.length>360000)throw new Error('参考图超出大小限制。请减少素材数量。');
    result.push({image,labels:batch.map(({asset,at,pass},i)=>({cell:i+1,asset,at,pass}))});
  }
  return result;
}
