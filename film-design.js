// Style tokens and editable scene recipes share one source for preview and export.
const profiles = {
  launch:{label:'产品发布',summary:'石墨底 · 大字留白 · 细节全幅',
    bg:'#000000',fg:'#f5f5f7',muted:'#b0b5be',line:'#272729',accent:'#2997ff',
    note:'产品或结果先出现。开场留白，中段给可读的全幅细节，结尾落回产品。避免过长口号。'},
  gallery:{label:'白场画廊',summary:'冷白展墙 · 墨色标题 · 中轴陈列',
    bg:'#f5f5f7',fg:'#1d1d1f',muted:'#6e6e73',line:'#d2d2d7',accent:'#0066cc',layout:'gallery',
    note:'清楚的完整主体与材质近景交替。用浅底深字和中轴留白，片头让人先认清主体。'},
  poster:{label:'撞色海报',summary:'青柠底 · 左图右字 · 强调切点',
    bg:'#e5ed83',fg:'#20251a',muted:'#474f31',line:'#879355',accent:'#34491e',layout:'poster',
    note:'突出轮廓或动作，以侧向构图和短标题制造节拍。充分利用背景色与主体质感反差。'},
  editorial:{label:'杂志纪实',summary:'暖纸色 · 图文分栏 · 短标题',
    bg:'#eee8df',fg:'#26231f',muted:'#675f56',line:'#c8beb0',accent:'#9c4930',
    note:'先给有表情或动作的人物，再给环境细节。肤色和视觉顺序优先，文字适合留在画面之外。'},
  screen:{label:'演示精剪',summary:'深蓝灰 · 完整界面 · 少覆盖',
    bg:'#111822',fg:'#e8eef7',muted:'#9eafc7',line:'#303c4f',accent:'#91b4fa',
    note:'以完成状态开场，按操作关系组织镜头。保证界面原有文字完整，宁可干净直切。'},
  source:{label:'仅剪辑',summary:'保留原画布局与颜色',
    note:'完成内容剪辑，不套版，不另加片头或落版。'}
};
export const FILM_STYLES=Object.freeze(profiles);
const visualKinds=new Set(['image','video']);
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const round=n=>Math.round(n*1000)/1000;
export function filmStyle(choice,brief,items=[],recommended){
  if(Object.hasOwn(profiles,choice))return choice;
  if(/保留原片版式|不[用要加]动原画|不改构图|只做裁剪|仅剪辑|preserve original layout/i.test(brief))return 'source';
  if(/白场|白底|白色底|浅色底|极简画廊|white studio|high key/i.test(brief))return 'gallery';
  if(/撞色|海报式|运动广告|大胆色彩|bold poster/i.test(brief))return 'poster';
  if(/苹果|apple|发布会|产品(?:片|广告|宣传|展示|短片)|product(?: film| spot| launch)?/i.test(brief))return 'launch';
  if(/教程|软件|演示|录屏|界面|操作步骤|mg|UI|screen recording|tutorial/i.test(brief))return 'screen';
  if(/日常|人像|旅拍|访谈|纪实|纪录|杂志|生活|vlog|portrait|editorial/i.test(brief))return 'editorial';
  if(recommended!=='source'&&Object.hasOwn(profiles,recommended))return recommended;
  const visuals=items.filter(item=>visualKinds.has(item.kind));
  return visuals.length&&visuals.filter(item=>item.kind==='image').length>visuals.length/2?'editorial':'screen';
}
export function briefTitle(brief){
  const name=brief.match(/(?:片名|标题|开场(?:写|用|打)|品牌(?:名|叫)|产品名(?:叫)?)\s*(?:是|为|叫|写|用|：|:)?\s*(?:[「『“\"《])([^」』”\"》\n]+)[」』”\"》]/i)?.[1];
  return clean(name,45);
}
function clean(value,max) {
  return typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().replace(/\s+/g,' ')).slice(0,max).join(''):'';
}
function copyFor(brief,design,style){
  if(/不要[^。；;]*(?:加字|文案|文字|叠字)|不加(?:任何)?(?:文字|标题)|无文字|no (?:titles|text)/i.test(brief))return {};
  const override=briefTitle(brief);
  const requestedEnd=clean(brief.match(/(?:结尾(?:写|用|打)|落版(?:写|用|打)|结尾标题)\s*(?:：|:)?\s*[「『“\"《]([^」』”\"》\n]+)[」』”\"》]/i)?.[1],45);
  // Only previously supplied names or model copy grounded in the material are used.
  const requested=clean(design?.title,45);
  const verifiedBrief=design?.titleOrigin==='brief'&&brief.toLowerCase().includes(requested.toLowerCase());
  let title=override || (design?.titleOrigin==='visible' || verifiedBrief?requested:'');
  if(/不加片头|不要片头/.test(brief) || (style==='screen' && !override && !/片头|标题|title/i.test(brief)))title='';
  const end=requestedEnd || (['launch','editorial','gallery','poster'].includes(style)?title:'');
  return {title,end};
}
function em(text){
  return Array.from(text).reduce((n,ch)=>n+(/[\u2e80-\uffff]/.test(ch)?1:/[ MW@#]/.test(ch)?0.76:0.6),0);
}
function typography(text,width,size){
  if(em(text)*size<=width)return {text,size};
  const units=text.includes(' ')?text.split(/\s+/):Array.from(text);
  const join=(a,b)=>a+(a&&text.includes(' ')?' ':'')+b;
  let first='',second='';
  for(const unit of units){
    if(em(join(first,unit))*size<=width*.94 && !second)first=join(first,unit);
    else second=join(second,unit);
  }
  if(!first)return {text,size:Math.min(size,Math.floor(width/Math.max(1,em(text))))};
  return {text:first+'\n'+second,size:Math.min(size,Math.floor(width/Math.max(em(first),em(second))))};
}
const rect=(x,y,width,height,fill,stroke='none',corner=0)=>({type:'rect',x,y,width,height,fill,stroke,corner,lineWidth:1});
const keys=(from,to,seconds)=>[{t:0,v:from,ease:'smooth'},{t:seconds,v:to,ease:'smooth'}];

function titleObjects(copy,profile,width,height,portrait,fit,closing=false){
  const centered=portrait||closing||profile.layout==='gallery';
  const poster=profile.layout==='poster'&&!centered;
  const t=typography(copy,centered?width*.8:width*(poster?.33:.306),
    closing?64:portrait?68:em(copy)<=3?108:78);
  const x=centered?0:poster?Math.max(width*.055,fit.x+fit.width*.5+34):-width*.42;
  const y=closing?round(Math.min(height*.36,fit.y+fit.height/2+height*.095+(t.text.includes('\n')?t.size*.32:0)))
    :centered?round(clamp(fit.y-fit.height/2-height*.118,-height*.36,-height*.13)):0;
  const lineY=y+(t.text.includes('\n')?t.size*.86:t.size*.52)+26;
  const rule=rect(centered?0:x+17,lineY,34,2,profile.accent);
  return [
    {type:'text',text:t.text,x,y,size:t.size,align:centered?'center':'left',fill:profile.fg,
      keyframes:{opacity:keys(.12,1,closing?.38:.48),y:keys(y+10,y,closing?.38:.48)}},
    ...(closing||profile.layout==='gallery'?[]:[{...rule,keyframes:{opacity:keys(0,1,.52),width:keys(9,34,.55)}}])
  ];
}
const closingBox=(width,height,portrait)=>({
  x:0,y:-height*.11,width:width*(portrait?.79:.67),height:height*(portrait?.53:.63)
});
function openingBox(profile,w,h,portrait,portraitMedia){
  if(portrait)return {x:0,y:h*.08,width:w*.86,height:h*.59};
  if(profile.layout==='gallery')return {x:0,y:h*.155,width:w*.68,height:h*.60};
  if(profile.layout==='poster')return {x:-w*.19,y:-h*.055,width:w*.515,height:h*.70};
  return {x:w*.188,y:0,width:w*.565,height:h*(portraitMedia?.80:.68)};
}
function fitMedia(clip,src,box,w,h){
  if(!src?.width || !src?.height)return null;
  const original=Math.min(w/src.width,h/src.height);
  const fitted=Math.min(box.width/src.width,box.height/src.height);
  const scale=fitted/original;
  if(!Number.isFinite(scale) || scale<.1 || scale>5)return null;
  return {x:round(box.x),y:round(box.y),scale:round(scale),
    width:src.width*fitted,height:src.height*fitted};
}
function addScene(draft,createScene,{title,start,duration,layer,objects}){
  return draft.clips.push(createScene(title,start,duration,{layer,fade:0,scene:objects}));
}
function baseGeometry(clip){
  return Math.abs(clip.x??0)<.01&&Math.abs(clip.y??0)<.01&&Math.abs((clip.scale??1)-1)<.01
    &&Math.abs(clip.animationOffset??0)<.01 && Math.abs(clip.rotation??0)<.01
    &&!['x','y','scale','rotation'].some(property=>clip.keyframes?.[property]?.length);
}
function backdropLayer(clip){
  if((clip.layer??0)<=-100)clip.layer=-99;
  return Math.min(-94,(clip.layer??0)-1);
}
function singleImageDesign(result,shot,assets,profile,copy,createScene,portrait,w,h){
  const title=copy.title || copy.end;
  if(!title || shot.kind!=='image' || shot.duration<6 || shot.start>.08 || !baseGeometry(shot))return 0;
  const reader=assets.get(shot.asset);
  const featureBox=openingBox(profile,w,h,portrait,reader?.width/reader?.height<.95);
  const focus=fitMedia(shot,reader,featureBox,w,h);
  const body=fitMedia(shot,reader,{x:0,y:0,width:w*.91,height:h*.88},w,h);
  const close=fitMedia(shot,reader,closingBox(w,h,portrait),w,h);
  if(!focus || !body || !close)return 0;
  const duration=shot.duration;
  const inTime=copy.title?2.2:0,outTime=copy.end?2.15:0;
  const values=property=>{
    const frames=[];
    if(inTime)frames.push({t:0,v:focus[property],ease:'smooth'},{t:inTime,v:focus[property],ease:'smooth'},
      {t:inTime+.52,v:body[property],ease:'smooth'});
    else frames.push({t:0,v:body[property],ease:'smooth'});
    if(outTime)frames.push({t:duration-outTime-.55,v:body[property],ease:'smooth'},
      {t:duration-outTime,v:close[property],ease:'smooth'});
    return frames;
  };
  for(const property of ['x','y','scale'])shot.keyframes={...shot.keyframes,[property]:values(property)};
  addScene(result,createScene,{title:'版式 · 图文舞台',start:shot.start,duration,layer:backdropLayer(shot),
    objects:[rect(0,0,w+4,h+4,profile.bg)]});
  if(copy.title)addScene(result,createScene,{title:'设计 · 片头',start:shot.start,duration:inTime,layer:70,
    objects:titleObjects(copy.title,profile,w,h,portrait,focus)});
  if(copy.end)addScene(result,createScene,{title:'设计 · 落版',start:round(shot.start+duration-outTime),duration:outTime,layer:70,
    objects:titleObjects(copy.end,profile,w,h,portrait,close,true)});
  return 1;
}
function layoutFilm(result,shots,assets,profile,style,copy,createScene,brief){
  const portrait=result.preset==='tall1080',w=portrait?720:1280,h=portrait?1280:720;
  const hasBakedLayout=/保留原片版式|不改构图|画面已有字幕|保持全屏|全幅展示|full bleed|original layout/i.test(brief);
  const hasExistingText=result.clips.some(c=>(c.kind==='text'&&!c.caption)||c.kind==='scene');
  const length=Math.max(...result.clips.map(c=>c.start+c.duration));
  if(length<2.4 || hasBakedLayout || shots.some((shot,i)=>i&&shot.start<shots[i-1].start+shots[i-1].duration-.08))return 0;
  if(shots.length===1&&!hasExistingText&&!/静止画面|不缩放|不运镜/i.test(brief)){
    const animated=singleImageDesign(result,shots[0],assets,profile,copy,createScene,portrait,w,h);
    if(animated)return animated;
  }
  const openingOk=!hasExistingText && copy.title && shots[0].duration>=1.15 && shots[0].start<=.08;
  const framing=[];
  const last=shots.length-1;
  for(const [i,clip] of shots.entries()){
    if(!baseGeometry(clip) || clip.opacity===0)continue;
    const src=assets.get(clip.asset);
    if(!src?.width || !src?.height)continue;
    const ratio=src.width/src.height;
    const portraitMedia=ratio<.95;
    const closing=i===last && last>=2 && !hasExistingText && copy.end && clip.duration>=1.5;
    const split=(i===0&&openingOk) || closing;
    const needsMatte=Math.abs(Math.log(ratio/(w/h)))>.2;
    const insert=i===Math.floor(shots.length/2) && shots.length>=4 && ['launch','gallery','poster'].includes(style);
    const frame=split || needsMatte || insert || (style==='screen'&&i===0) || (style==='editorial'&&i%3===0);
    if(!frame)continue;
    const box=closing ? closingBox(w,h,portrait) : split ? openingBox(profile,w,h,portrait,portraitMedia)
      : {x:0,y:0,width:w*(portrait ? .89 : .87),height:h*(portrait?.88:.83)};
    const fit=fitMedia(clip,src,box,w,h);
    if(!fit)continue;
    Object.assign(clip,{x:fit.x,y:fit.y,scale:fit.scale});
    const plate=rect(fit.x,fit.y,fit.width+2,fit.height+2,'none',profile.line);
    if(clip.kind==='image' && clip.duration>=1.9 && !/静止画面|不缩放|不运镜/i.test(brief)){
      clip.keyframes={...clip.keyframes,scale:keys(Math.max(.1,round(fit.scale*.975)),fit.scale,round(Math.min(3.8,clip.duration)))};
    }
    addScene(result,createScene,{title:split?'版式 · 主画面':'版式 · 画框',start:clip.start,duration:clip.duration,
      layer:backdropLayer(clip),objects:[rect(0,0,w+4,h+4,profile.bg),plate]});
    framing.push(i);
    if(split){
      addScene(result,createScene,{title:closing?'设计 · 落版':'设计 · 片头',start:clip.start,duration:clip.duration,
        layer:70,objects:titleObjects(closing?copy.end:copy.title,profile,w,h,portrait,fit,closing)});
    }
  }
  return framing.length;
}

export function designFilm(draft,{style,brief='',design,assets,createScene,mode='new'}){
  const styleId=filmStyle(style,brief,[...assets.values()],design?.look);
  const profile=profiles[styleId];
  if(mode!=='new'||styleId==='source' || typeof createScene!=='function')return {draft,style:styleId,applied:false};
  const result=structuredClone(draft);
  const shots=result.clips.filter(c=>visualKinds.has(c.kind)).sort((a,b)=>a.start-b.start);
  if(!shots.length)return {draft,style:styleId,applied:false};
  const copy=copyFor(brief,design,styleId);
  const changes=layoutFilm(result,shots,assets,profile,styleId,copy,createScene,brief);
  return changes?{draft:result,style:styleId,applied:true,framed:changes}:{draft,style:styleId,applied:false};
}

export function directionFor(style){
  const p=profiles[style] || profiles.screen;
  return {id:style,label:p.label,goal:p.note,
    source:['launch','gallery'].includes(style)?'OpenDesign Apple 设计系统 · 本地视频适配':'EasyCut 本地版式'};
}
