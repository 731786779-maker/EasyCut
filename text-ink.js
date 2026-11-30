/* Shared by timeline preview and video export. Existing project fields remain valid. */
(function (root) {
  'use strict';
  const dark='#14161b', light='#ffffff';
  const minRatio=4.5;
  const channel=Array.from({length:256},(_,i)=>{
    const x=i/255;
    return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  });
  const rgbLuminance=(r,g,b)=>.2126*channel[r]+.7152*channel[g]+.0722*channel[b];
  function luminance(hex){
    const match=/^#([a-f0-9]{6})(?:[a-f0-9]{2})?$/i.exec(hex);
    if (!match) return null;
    const rgb=Number.parseInt(match[1],16);
    return rgbLuminance((rgb>>16)&255,(rgb>>8)&255,rgb&255);
  }
  const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  function chooseInk(input, backgrounds, onVideo=false){
    const proposed=luminance(input)===null?light:input;
    const sorted=backgrounds.filter(Number.isFinite).sort((a,b)=>a-b);
    const low=sorted[Math.floor(sorted.length*.05)], high=sorted[Math.ceil((sorted.length-1)*.95)];
    if (low===undefined || high===undefined) return {ink:proposed,plate:luminance(proposed)>.38?'#14161b':'#f8f8f4'};
    const worst=ink=>{
      const y=luminance(ink);
      return (y>=low && y<=high)?1:Math.min(ratio(y,low),ratio(y,high));
    };
    if (worst(proposed)>=minRatio && (!onVideo || high-low<.22))return {ink:proposed,plate:null};
    const alternate=worst(dark)>worst(light)?dark:light;
    if (worst(alternate)>=minRatio && (!onVideo || high-low<.22))return {ink:alternate,plate:null};
    // A continuous panel instead of several isolated strokes on moving, mixed footage.
    return {ink:light,plate:'#16191f'};
  }
  let scratch, sampleCtx;
  function measureBackground(ctx,bounds){
    const d=ctx.getTransform();
    const points=[[bounds.x,bounds.y],[bounds.x+bounds.width,bounds.y],
      [bounds.x,bounds.y+bounds.height],[bounds.x+bounds.width,bounds.y+bounds.height]]
      .map(([x,y])=>[d.a*x+d.c*y+d.e,d.b*x+d.d*y+d.f]);
    const limits=axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))];
    const [left,right]=limits(0),[top,bottom]=limits(1),canvas=ctx.canvas;
    const x=Math.max(0,Math.floor(left)),y=Math.max(0,Math.floor(top));
    const w=Math.min(canvas.width,Math.ceil(right))-x,h=Math.min(canvas.height,Math.ceil(bottom))-y;
    if(w<1||h<1)return [];
    try{
      if(!scratch){
        scratch=document.createElement('canvas');
        scratch.width=19;scratch.height=9;
        sampleCtx=scratch.getContext('2d',{alpha:false,willReadFrequently:true});
        sampleCtx.imageSmoothingEnabled=false;
      }
      sampleCtx.drawImage(canvas,x,y,w,h,0,0,scratch.width,scratch.height);
      const pixels=sampleCtx.getImageData(0,0,scratch.width,scratch.height).data;
      const values=[];
      for(let i=0;i<pixels.length;i+=4)values.push(rgbLuminance(pixels[i],pixels[i+1],pixels[i+2]));
      return values;
    }catch{return [];}
  }
  function drawText(ctx,text,{size,ink,align=ctx.textAlign,maxWidth,spacing=1.17,onVideo=false}){
    if(!text.trim() || ink==='none' || ctx.globalAlpha<=0)return;
    const lines=text.split('\n');
    const widths=lines.map(line=>Math.min(ctx.measureText(line).width,maxWidth??Infinity));
    const width=Math.max(...widths);
    const height=size*(1+(lines.length-1)*spacing);
    const baseX=align==='left'?0:align==='right'?-width:-width/2;
    const padX=size*.25, padY=size*.16;
    const textBox={x:baseX,y:-height*.5,width,height};
    const {ink:fill,plate}=chooseInk(ink,measureBackground(ctx,textBox),onVideo);
    ctx.save();
    ctx.shadowBlur=0;
    if(plate){
      ctx.fillStyle=plate;
      ctx.beginPath();
      ctx.roundRect(textBox.x-padX,textBox.y-padY,width+padX*2,height+padY*2,Math.min(12,size*.16));
      ctx.fill();
    }
    ctx.fillStyle=fill;
    lines.forEach((line,index)=>{
      const y=(index-(lines.length-1)/2)*size*spacing;
      if(maxWidth!==undefined)ctx.fillText(line,0,y,maxWidth);
      else ctx.fillText(line,0,y);
    });
    ctx.restore();
  }
  root.FrameDeskInk=Object.freeze({chooseInk,luminance,ratio,drawText});
})(globalThis);
