import {inferSettings, verifyDraft, factualCaptions} from './logic.js';
import {contactSheets, scanVideo} from './visual-analysis.js';
import {analyzePixels, visualDistance} from './shots.js';
import {FILM_STYLES, designFilm, directionFor, filmStyle} from './film-design.js';
import {checkStoryboard, compareStoryboard} from './storyboard.js';

const get = id => document.getElementById(id);
const ui = Object.fromEntries(['Brief','Duration','Preset','Language','Mode','Style','StyleDescription','Status','Generate','Cancel','Draft','Adopt','Discard','Example','Options','Privacy','Consent','ConsentLabel','ConsentText','Provider','ProviderLabel','Intelligence','Model','Effort','Best','RefreshModels','ModelHint'].map(key=>[key,get('auto'+key)]));
const notes = text => {ui.Status.textContent=text;};
const userEdits = new Set();
const coarseCache = new WeakMap();
const transcriptCache = new WeakMap();
const soundCache = new WeakMap();
let running = null, draftSession = null, layoutSession = null;
window.autoDraftActive = () => !!draftSession;
window.canPreviewExternalDraft = () => !running && !draftSession && !busy && !importsRunning;
window.previewExternalDraft = (next,selection,library,changed) => {
  if (!window.canPreviewExternalDraft()) throw new Error('请先结束当前操作，或采用、放弃已有草稿。');
  stage(next,selection,'外部 AI 改稿',library,changed);
};

async function api(path,data,signal) {
  const options = data === undefined ? {signal} : {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal
  };
  let response;
  try { response=await fetch('/api/'+path,options); }
  catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('本地服务无法连接，请确认启动窗口仍在运行。');
  }
  const value=await response.json();
  if (!response.ok) throw Object.assign(new Error(value.error || '请求失败（'+response.status+'）。'),{status:response.status});
  return value;
}

let config, catalog=[], catalogRequest=0, modelLoading=false;
const effortLabel={minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最高'};
function modelState(){
  const selected=catalog.find(item=>item.id===ui.Model.value);
  const choices=(selected?.efforts??[]).filter(e=>Object.hasOwn(effortLabel,e));
  ui.Effort.replaceChildren(new Option('模型默认',''),...choices.map(e=>new Option(effortLabel[e],e)));
  const saved=sessionStorage.getItem('framedesk-effort-'+ui.Provider.value+'-'+(selected?.id??''));
  if(choices.includes(saved))ui.Effort.value=saved;
  ui.Effort.disabled=!choices.length||!!running;
  ui.Best.disabled=ui.Provider.value!=='codex'||!catalog.length||!!running||modelLoading;
  if(selected)ui.ModelHint.textContent=selected.description||'是否有使用权限以实际请求为准。';
  return selected;
}
async function loadModels(refresh=false){
  const provider=ui.Provider.value;
  if(!provider)return;
  const query=++catalogRequest;
  modelLoading=true;catalog=[];
  ui.RefreshModels.disabled=true;
  ui.Model.replaceChildren(new Option('客户端默认',''));
  ui.Model.disabled=true;
  modelState();
  ui.ModelHint.textContent='正在读取模型目录…';
  try{
    const response=await api('models?provider='+encodeURIComponent(provider)+(refresh?'&refresh=1':''));
    if(query!==catalogRequest)return;
    catalog=response.models;
    for(const model of catalog)ui.Model.add(new Option(model.label,model.id));
    const saved=sessionStorage.getItem('framedesk-model-'+provider);
    if(catalog.some(model=>model.id===saved))ui.Model.value=saved;
    const selected=modelState();
    if(!selected)ui.ModelHint.textContent=catalog.length
      ? (provider==='codex'?'Codex 模型目录 · 可选推理强度，权限以实际请求为准。':'已加载本机配置的模型。')
      : (provider==='codex'?'未取得模型目录，仍可用客户端默认。':'使用 WorkBuddy 默认模型；可在本机配置中增加选项。');
  }catch(error){if(query===catalogRequest)ui.ModelHint.textContent=error.message;}
  finally{
    if(query===catalogRequest){
      modelLoading=false;
      ui.RefreshModels.disabled=!!running;
      ui.Model.disabled=!!running;
      ui.Best.disabled=provider!=='codex'||!catalog.length||!!running;
    }
  }
}
ui.Model.onchange=()=>{
  sessionStorage.setItem('framedesk-model-'+ui.Provider.value,ui.Model.value);
  if(!modelState())ui.ModelHint.textContent='使用客户端的默认模型。';
};
ui.Effort.onchange=()=>sessionStorage.setItem('framedesk-effort-'+ui.Provider.value+'-'+ui.Model.value,ui.Effort.value);
ui.RefreshModels.onclick=()=>loadModels(true);
ui.Best.onclick=()=>{
  const score=model=>(/\bastra\b/i.test(model.id)?40:0)+(/most capable|most advanced|best for complex/i.test(model.description)?100:0)+(model.isDefault?10:0);
  const selected=[...catalog].sort((a,b)=>score(b)-score(a))[0];
  if(!selected)return;
  ui.Model.value=selected.id;
  ui.Model.onchange();
  ui.Effort.value=['max','xhigh','high','medium','low'].find(e=>selected.efforts.includes(e))||'';
  ui.Effort.onchange();
  ui.ModelHint.textContent='质量优先 · '+selected.label+(ui.Effort.value?' / '+effortLabel[ui.Effort.value]+'推理':'')+'。生成可能需要更久。';
};
function showConfig(status) {
  config=status;
  if (status.mode==='subscription') {
    const options=status.providers ?? [];
    const last=sessionStorage.getItem('framedesk-provider');
    ui.Provider.replaceChildren(...options.map(({id,label})=>new Option(label,id)));
    if(options.some(p=>p.id===last))ui.Provider.value=last;
    else if(options.some(p=>p.id==='codex'))ui.Provider.value='codex';
    ui.ProviderLabel.hidden=!options.length;
    ui.Intelligence.hidden=!options.length;
    updateSubscriptionNotice();
    if(options.length)loadModels();
    notes(options.length?'订阅模式已就绪。导入素材，写一句想剪成什么样。':'没有找到本机 WorkBuddy 或 Codex。请先安装并登录。');
  } else if (status.mode==='mock') {
    notes('模拟模式 · 用于测试剪辑流程，不调用 AI，也不发送素材到外部。');
    ui.Privacy.textContent='模拟模式只在本机处理缩略图与带时间戳的抽帧。';
  } else {
    ui.Privacy.textContent='原始素材保留在浏览器。生成初剪时，需求、素材名称与尺寸、缩略图和带时间戳的抽帧会发送给 '+(status.endpoint||'配置的模型服务')+'。启用转录时，转录文字也会用于剪辑规划。';
    if (status.mode==='unconfigured') notes('模型未配置，仍可手动剪辑。配置模型后重启本地服务。');
  }
  ui.ConsentLabel.hidden=!status.transcription;
  if (status.transcription) {
    ui.ConsentText.textContent='允许将这次从所选视频和音频提取的单声道音频发送到 '+status.asrEndpoint+' 转录。每项最多分析前 180 秒。';
  }
}
api('status').then(showConfig).catch(error=>notes(error.message));
function updateSubscriptionNotice(){
  const label=ui.Provider.selectedOptions[0]?.textContent || '所选助手';
  ui.Privacy.textContent='点击「生成初剪」时，'+label+' 会收到剪辑要求、素材信息与带时间码的参考画面。原始视频、图片和音频保留在本机。此模式使用客户端订阅，仍需联网。';
}
ui.Provider.onchange=()=>{
  sessionStorage.setItem('framedesk-provider',ui.Provider.value);
  updateSubscriptionNotice();
  loadModels();
};

const fields = {target:ui.Duration,preset:ui.Preset,language:ui.Language};
for (const field of Object.values(fields)) field.addEventListener('input',()=>{
  if (field.value) userEdits.add(field.id); else userEdits.delete(field.id);
});
ui.Brief.addEventListener('input',()=>{
  const inferred = inferSettings(ui.Brief.value);
  for (const [name,field] of Object.entries(fields)) {
    if (!userEdits.has(field.id)) field.value=inferred[name] ?? '';
  }
});

function settingValues() {
  const inferred=inferSettings(ui.Brief.value);
  const mode=ui.Mode.value;
  const entered=ui.Duration.value;
  const target=entered ? Number(entered) : inferred.target ?? (mode==='new'?15:null);
  if (target!==null && (!Number.isFinite(target)||target<1||target>600)) throw new Error('请输入 1–600 秒之间的目标时长。');
  return {mode,target,preset:ui.Preset.value || inferred.preset || canvasPreset(),
    language:ui.Language.value.trim() || inferred.language || '与用户要求相同'};
}
function sceneClip(title,start,duration,extra){
  return newClip('scene',title,start,duration,{...extra,scene:normalizeScene(extra.scene)});
}
ui.Style.onchange=()=>{
  const value=ui.Style.value;
  ui.StyleDescription.textContent=FILM_STYLES[value]?.summary || '根据素材与提示词选择构图、色彩和标题节奏。';
  if(!layoutSession || running || busy)return;
  if(JSON.stringify(project)!==layoutSession.snapshot){
    notes('草稿已有手动修改。下次生成新初剪时会使用所选风格。');
    return;
  }
  try {
    const composed=designFilm(structuredClone(layoutSession.raw),{...layoutSession.options,style:value});
    remember();
    const at=time;
    restoreProject(composed.draft,selected);
    seek(at);
    layoutSession.snapshot=JSON.stringify(project);
    notes(composed.applied?'已应用「'+FILM_STYLES[composed.style].label+'」版式。':'已显示未套版的原剪辑。');
  } catch(error){notes('版式无法应用：'+error.message);}
};

ui.Example.onclick=()=>{
  if (busy || importsRunning || draftSession || running) return;
  remember();
  restoreProject(structuredClone(exampleProject),null);
  seek(0);
  say('示例工程已打开，可随时撤销。');
};

function mediaEvent(media,name,signal,action=()=>{}) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    function clean() {
      clearTimeout(timer);
      media.removeEventListener(name,success);
      media.removeEventListener('error',error);
      signal.removeEventListener('abort',abort);
    }
    function finish(handler,value) {clean();handler(value);}
    function success(){finish(resolve);}
    function error(){finish(reject,new Error('浏览器无法解码这项素材。'));}
    function abort(){finish(reject,signal.reason);}
    const timer=setTimeout(()=>finish(reject,new Error('读取帧超时。')),5700);
    media.addEventListener(name,success,{once:true});
    media.addEventListener('error',error,{once:true});
    signal.addEventListener('abort',abort,{once:true});
    try {action();} catch (reason) {finish(reject,reason);}
  });
}
function frameOf(media,at,pass) {
  const width=media.videoWidth || media.naturalWidth;
  const height=media.videoHeight || media.naturalHeight;
  if (!width || !height) throw new Error('画面尺寸不可用。');
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,420/Math.max(width,height));
  canvas.width=Math.max(1,Math.round(width*scale));
  canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  ctx.drawImage(media,0,0,canvas.width,canvas.height);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let detail=0, exposure=0, previous=0;
  for (let i=0;i<pixels.length;i+=44) {
    const y=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
    detail+=Math.abs(y-previous);
    exposure+=y;
    previous=y;
  }
  const count=Math.ceil(pixels.length/44);
  const score=Math.round((detail/count)*(1-Math.abs(exposure/count-125)/135));
  const jpeg=canvas.toDataURL('image/jpeg',.72);
  const image=jpeg.length<=65000 ? jpeg : canvas.toDataURL('image/jpeg',.45);
  if (image.length>65000) throw new Error('画面缩略图超限。');
  return {at:Math.round(at*1000)/1000,pass,score,image};
}
async function withVideo(asset,signal,action) {
  const media=document.createElement('video');
  media.preload='auto';
  media.muted=true;
  media.playsInline=true;
  try {
    await mediaEvent(media,'loadeddata',signal,()=>{media.src=asset.url;});
    const move=async at=>{
      const target=Math.max(0,Math.min(asset.duration-.018,at));
      if (Math.abs(media.currentTime-target)>.001) {
        await mediaEvent(media,'seeked',signal,()=>{media.currentTime=target;});
      }
      signal.throwIfAborted();
    };
    return await action(media,move);
  } finally {
    media.removeAttribute('src');
    media.load();
  }
}
async function videoFrames(asset,times,pass,signal) {
  return withVideo(asset,signal,async(media,move)=>{
    const frames=[];
    for(const time of times){
      await move(time);
      frames.push(frameOf(media,Math.min(asset.duration,media.currentTime),pass));
    }
    return frames;
  });
}
window.exchangeReferenceFrames=async (library,clips)=>{
  const frames=[];
  const signal=AbortSignal.timeout(22000);
  for (const asset of [...library.values()].filter(item=>item.kind==='image'||item.kind==='video').slice(0,16)) {
    if (signal.aborted) break;
    try {
      const sourceClips=clips.filter(clip=>clip.asset===asset.id);
      if (asset.kind==='image') {
        const image=frameOf(asset.image,0,'thumbnail').image;
        frames.push({asset:asset.id,sourceAt:0,image});
      } else {
        const times=sourceClips.slice(0,3).map(clip=>(clip.offset??0)+clip.duration/2);
        const samples=await videoFrames(asset,times.length?times:[asset.duration/2],'thumbnail',signal);
        frames.push(...samples.map(frame=>({asset:asset.id,sourceAt:frame.at,image:frame.image})));
      }
    } catch { /* An unreadable reference does not prevent exporting its timeline. */ }
  }
  return frames;
};

async function decodeSound(asset, signal) {
  if ((asset.file?.size ?? asset.url.length) > 150_000_000) throw new Error('素材过大，跳过本地声音分析。');
  // All original bytes are read locally. Only this downmixed derivative leaves the browser.
  const bytes=asset.file ? await asset.file.arrayBuffer() : await (await fetch(asset.url,{signal})).arrayBuffer();
  signal.throwIfAborted();
  const decode=new OfflineAudioContext(1,1,16000);
  const decoded=await decode.decodeAudioData(bytes);
  signal.throwIfAborted();
  return decoded;
}
async function wavFromAsset(asset, signal) {
  const decoded=await decodeSound(asset,signal);
  const count=Math.min(decoded.length,180*decoded.sampleRate);
  if (!count) throw new Error('素材没有可分析的声音。');
  const wave=new ArrayBuffer(44+2*count);
  const view=new DataView(wave);
  const ascii=(at,s)=>{for(let i=0;i<s.length;i++) view.setUint8(at+i,s.charCodeAt(i));};
  ascii(0,'RIFF'); view.setUint32(4,36+2*count,true); ascii(8,'WAVE'); ascii(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,decoded.sampleRate,true); view.setUint32(28,decoded.sampleRate*2,true);
  view.setUint16(32,2,true); view.setUint16(34,16,true); ascii(36,'data'); view.setUint32(40,count*2,true);
  const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  for(let i=0;i<count;i++) {
    let value=0;
    for(const channel of channels) value+=channel[i];
    view.setInt16(44+2*i,Math.round(32767*Math.max(-1,Math.min(1,value/channels.length))),true);
  }
  const url=await dataUrl(new Blob([wave],{type:'audio/wav'}));
  signal.throwIfAborted();
  return url;
}
async function inspectSound(asset, signal){
  if(soundCache.has(asset))return soundCache.get(asset);
  const decoded=await decodeSound(asset,signal);
  const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  const coverage=Math.min(180,decoded.duration);
  const window=Math.round(decoded.sampleRate*.12);
  const energy=[];
  for(let at=0;at<coverage*decoded.sampleRate;at+=window){
    let power=0,total=0;
    for(let i=at;i<Math.min(decoded.length,at+window);i+=8){
      for(const channel of channels){power+=channel[i]**2;total++;}
    }
    energy.push(Math.sqrt(power/Math.max(1,total)));
  }
  const loud=[...energy].sort((a,b)=>a-b)[Math.floor(energy.length*.85)]||0;
  const threshold=Math.max(.004,loud*.12);
  const quiet=[];
  let start=-1;
  for(let i=0;i<=energy.length;i++){
    if(i<energy.length&&energy[i]<threshold){if(start<0)start=i;continue;}
    if(start>=0&&i-start>=3)quiet.push({from:Number((start*.12).toFixed(2)),to:Number(Math.min(coverage,i*.12).toFixed(2))});
    start=-1;
  }
  const result={coverage:Number(coverage.toFixed(2)),audible:loud>.006,
    quiet:quiet.slice(0,40),measurement:'音量停顿，仅供选切点，不能当作对白。'};
  soundCache.set(asset,result);
  return result;
}
async function transcriptFor(asset,signal) {
  if (transcriptCache.has(asset)) return transcriptCache.get(asset);
  let audio;
  try { audio=await wavFromAsset(asset,signal); }
  catch (error) {
    if (signal.aborted) throw error;
    throw new Error('无法从该格式解码声音；可另行导入 WAV/MP3 音轨。');
  }
  const {segments}=await api('transcribe',{audio,consent:true},signal);
  const transcript=segments.filter(p=>p.text&&p.start>=0&&p.end<=asset.duration+.03)
    .map(p=>({...p,end:Math.min(p.end,asset.duration)}));
  signal.throwIfAborted();
  transcriptCache.set(asset,transcript);
  return transcript;
}
async function collectAssets(input,transcribe,signal,warnings,subscription=false) {
  const evidence=[];
  const photos=[];
  const videos=input.filter(x=>x.kind==='video').length;
  const maxVideoFrames=Math.min(10,Math.max(2,Math.floor((68-input.length)/Math.max(1,videos))));
  const sampleLimit=Math.max(8,Math.min(96,Math.floor(260/Math.max(1,videos))));
  for (const [i,asset] of input.entries()) {
    signal.throwIfAborted();
    const {id,title,kind,width,height,duration}=asset;
    const item={id,title,kind,width,height,duration,frames:[]};
    notes('正在分析素材 '+(i+1)+' / '+input.length+' · '+title);
    try {
      const cached=coarseCache.get(asset);
      if (cached?.maxVideoFrames===maxVideoFrames && cached?.sampleLimit===sampleLimit) Object.assign(item,cached.result);
      else if (kind==='image') item.frames=[frameOf(asset.image,0,'thumbnail')];
      else if (kind==='video') {
        const scanned=await withVideo(asset,signal,(media,move)=>scanVideo(media,asset,move,frameOf,maxVideoFrames,sampleLimit,signal));
        Object.assign(item,scanned);
      }
      if (item.frames.length) coarseCache.set(asset,{maxVideoFrames,sampleLimit,
        result:{frames:item.frames,shots:item.shots,scan:item.scan}});
    } catch (error) {
      if (signal.aborted) throw error;
      warnings.push(title+'：画面分析失败，AI 只能参考素材信息。');
    }
    if(kind==='image' && item.frames.length) {
      const canvas=document.createElement('canvas');
      canvas.width=32;
      canvas.height=18;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      try {
        ctx.drawImage(asset.image,0,0,32,18);
        const signature=analyzePixels(ctx.getImageData(0,0,32,18).data,0);
        const duplicate=photos.find(other=>visualDistance(other.signature,signature)<.022);
        if(duplicate)item.looksLike=duplicate.id;
        photos.push({id,signature});
      } catch {} // Duplicate hints are optional.
    }
    if(subscription && ['audio','video'].includes(kind)) {
      try {item.sound=await inspectSound(asset,signal);}
      catch(error) {
        if(signal.aborted)throw error;
        item.sound={audible:null,measurement:'本机未能读取音轨或源视频无音轨。'};
      }
    }
    if (transcribe && ['audio','video'].includes(kind)) {
      try {
        item.transcript=await transcriptFor(asset,signal);
        if (duration>180) warnings.push(title+'：对白分析覆盖前 180 秒。');
      } catch (error) {
        if (signal.aborted) throw error;
        warnings.push(title+'：'+error.message+' 已跳过该素材字幕和对白保护。');
      }
    }
    evidence.push(item);
  }
  return evidence;
}

async function refine(input,evidence,candidates,signal,warnings,perRange=4) {
  const sourceMap=new Map(input.map(asset=>[asset.id,asset]));
  const items=new Map(evidence.map(item=>[item.id,item]));
  let budget=120-evidence.reduce((sum,item)=>sum+item.frames.length,0);
  for (const {asset,from,to} of candidates) {
    if (budget<=0) break;
    const item=items.get(asset);
    const count=Math.min(perRange,budget);
    const times=Array.from({length:count},(_,i)=>from+(to-from)*(i+.5)/count);
    try {
      const frames=await videoFrames(sourceMap.get(asset),times,'refined',signal);
      item.frames=[...item.frames,...frames];
      budget-=frames.length;
    } catch (error) {
      if (signal.aborted) throw error;
      warnings.push(item.title+'：候选区间加密抽帧失败，使用粗抽帧。');
    }
  }
}
function ensureCurrent(job) {
  job.controller.signal.throwIfAborted();
  if (running!==job || sourceRevision!==job.revision || projectRevision!==job.projectRevision || importsRunning ||
      JSON.stringify(project)!==job.snapshot || busy) {
    throw new Error('素材或时间线已变化，已丢弃这次生成结果。');
  }
}
function refreshDraftUI() {
  ui.Draft.hidden=!draftSession;
  ui.Example.disabled=!!draftSession||!!running;
  get('openProject').disabled=!!draftSession||busy;
  refreshAssetSelection();
}
function stage(next, selection, label='初剪草稿', library=null, changes=[]) {
  if (!draftSession) {
    draftSession={original:project,selection:selected,undo:undoStack,redo:redoStack,time,changed:changedClips,
      library:library?new Map(assets):null};
    undoStack=[];
    redoStack=[];
  } else {
    remember(); // An editable draft has its own history.
  }
  clearPlanPreview();
  changedClips=new Set(changes);
  if (library) swapAssetLibrary(library);
  restoreProject(next,selection);
  seek(0);
  ui.Mode.value='revise';
  ui.Draft.querySelector('strong').textContent=label;
  refreshDraftUI();
}
function finishDraft(adopt) {
  if (busy || !draftSession || running) return;
  const original=draftSession, completed=project, completionSelection=selected;
  draftSession=null;
  layoutSession=null;
  undoStack=original.undo;
  redoStack=original.redo;
  changedClips=original.changed;
  project=original.original;
  if (adopt) {
    remember(original.library?{library:original.library}:null);
    changedClips=new Set();
    restoreProject(completed,completionSelection);
    notes('已采用草稿。可用「撤销」恢复采用前的工程。');
  } else {
    if (original.library) swapAssetLibrary(original.library);
    restoreProject(original.original,original.selection);
    seek(original.time);
    notes('已放弃草稿，恢复采用前的工程。');
  }
  ui.Mode.value=project.clips.length?'revise':'new';
  refreshDraftUI();
}
ui.Adopt.onclick=()=>finishDraft(true);
ui.Discard.onclick=()=>finishDraft(false);
ui.Cancel.onclick=()=>{
  running?.controller.abort();
  notes('已取消生成。');
};
function planningView(base) {
  return base.clips.map(({id,kind,title,asset,start,duration,offset,x,y,scale,rotation,opacity,layer,volume,audioRole,caption,animationOffset})=>({
    id,kind,title,asset,start,duration,offset,x,y,scale,rotation,opacity,layer,volume,audioRole,caption,animationOffset
  }));
}
function rangeSlice(clip,from,to,id=clip.id) {
  const delta=from-clip.start;
  const piece={...clip,id,start:from,duration:to-from,
    animationOffset:(clip.animationOffset??0)+delta};
  if (['video','audio','scene','art'].includes(clip.kind)) piece.offset=(clip.offset??0)+delta;
  if ((clip.kind==='text' && clip.fade) || clip.audioFadeIn || clip.audioFadeOut) {
    piece.fadeWindow={offset:(clip.fadeWindow?.offset??0)+delta,duration:clip.fadeWindow?.duration??clip.duration};
  }
  return piece;
}

get('rangeRemove').onclick=()=>{
  if (!aiRange || busy) return;
  if (running || importsRunning) {say('请先等待当前操作结束。');return;}
  const {from,to}=aiRange;
  const duration=Math.max(0,...project.clips.map(clip=>clip.start+clip.duration));
  if (to>duration+.0005) {say('区间已超出当前时间线，请重新选择。');return;}
  const cut=Math.min(to,duration)-from;
  const clips=[];
  for (const clip of project.clips) {
    const finish=clip.start+clip.duration;
    if (finish<=from+1e-8) {clips.push(clip);continue;}
    if (clip.start>=to-1e-8) {clips.push({...clip,start:Math.max(from,clip.start-cut)});continue;}
    const keepHead=clip.start<from-1e-8;
    const keepTail=finish>to+1e-8;
    if ((keepHead && from-clip.start<.05-1e-8) || (keepTail && finish-to<.05-1e-8)) {
      say('切点会留下不足 0.05 秒的片段。请稍微移动范围边界。');
      return;
    }
    if (keepHead) clips.push(rangeSlice(clip,clip.start,from));
    if (keepTail) clips.push({...rangeSlice(clip,to,finish,keepHead?uid():clip.id),start:from});
  }
  if (clips.length>1000) {say('剪掉区间后的片段数超过 1000 个。');return;}
  remember();
  layoutSession=null;
  setAIRange(0,0);
  restoreProject({...project,clips},null);
  seek(from);
  say('已剪掉 '+Number(cut.toFixed(3))+' 秒，并接上后面的内容。可撤销。');
};

function rangeContext(original,{from,to}) {
  const clips=[];
  const external=new Map();
  for (const clip of original.clips) {
    const end=clip.start+clip.duration;
    const startInside=Math.max(clip.start,from), endInside=Math.min(end,to);
    if (endInside-startInside<.05-1e-8) continue;
    const sides=[];
    if (clip.start<from-1e-8) sides.push([clip.start,from]);
    if (end>to+1e-8) sides.push([to,end]);
    if (sides.some(([start,finish])=>finish-start<.05-1e-8)) continue;
    if (sides.length) external.set(clip.id,sides.map(([start,finish])=>rangeSlice(clip,start,finish,uid())));
    clips.push(sides.length?rangeSlice(clip,startInside,endInside):clip);
  }
  return {base:{...original,clips},external};
}

function mergeRange(original,context,result) {
  const before=new Map(validateProject(context.base,assets).map(clip=>[clip.id,JSON.stringify(clip)]));
  const after=new Map(result.clips.map(clip=>[clip.id,clip]));
  const clips=original.clips.flatMap(clip=>{
    if (!before.has(clip.id)) return [clip];
    const next=after.get(clip.id);
    after.delete(clip.id);
    if (before.get(clip.id)===JSON.stringify(next)) return [clip];
    return [...(context.external.get(clip.id)??[]),...(next?[next]:[])];
  });
  clips.push(...after.values());
  if (clips.length>1000) throw new Error('区间修改后的片段超过 1000 个。');
  if (JSON.stringify(clips)===JSON.stringify(original.clips)) throw new Error('方案没有修改任何片段。');
  return {...original,clips};
}

const rangeDialog=get('rangeDialog');
const rangeStatus=text=>{get('rangeStatus').textContent=text;};
function fillRange(from,to) {
  get('rangeFrom').value=Number(from.toFixed(3));
  get('rangeTo').value=Number(to.toFixed(3));
}
get('rangeAI').onclick=()=>{
  if (busy || !end()) return;
  stop();
  const from=Math.min(time,Math.max(0,end()-.05));
  fillRange(aiRange?.from??from,aiRange?.to??Math.min(end(),from+2));
  get('rangeUseClip').disabled=!current();
  if (!running) rangeStatus('');
  rangeDialog.showModal();
};
get('rangeUseClip').onclick=()=>{
  const clip=current();
  if (clip) fillRange(clip.start,clip.start+clip.duration);
};
get('rangeClose').onclick=()=>rangeDialog.close();
get('rangeCancel').onclick=()=>running?.controller.abort();

get('rangeForm').onsubmit=async event=>{
  event.preventDefault();
  if (busy || running || importsRunning) {rangeStatus('请先等待当前操作结束。');return;}
  const range={from:get('rangeFrom').valueAsNumber,to:get('rangeTo').valueAsNumber};
  const brief=get('rangeBrief').value.trim();
  const actualEnd=Math.max(0,...project.clips.map(clip=>clip.start+clip.duration));
  if (!brief || !Number.isFinite(range.from) || !Number.isFinite(range.to) ||
      range.from<0 || range.to-range.from<.05-1e-7 || range.to>actualEnd+.0005) {
    rangeStatus('请输入修改要求，选取成片内至少 0.05 秒的区间。');
    return;
  }
  range.to=Math.min(range.to,actualEnd);
  const original=structuredClone(project), context=rangeContext(original,range);
  const job={controller:new AbortController(),snapshot:JSON.stringify(project),revision:sourceRevision,projectRevision};
  const {signal}=job.controller;
  const provider=ui.Provider.value;
  const modelSelection=ui.Model.value?{id:ui.Model.value,effort:ui.Effort.value||null}:null;
  running=job;
  setAIRange(range.from,range.to);
  get('rangeGenerate').disabled=ui.Generate.disabled=ui.Adopt.disabled=ui.Discard.disabled=true;
  get('rangeCancel').hidden=ui.Cancel.hidden=false;
  refreshDraftUI();
  rangeStatus('正在分析选中的区间…');
  notes('正在修改 '+range.from+'–'+range.to+' 秒…');
  try {
    const runtime=config ?? await api('status',undefined,signal);
    if (runtime.mode==='unconfigured') throw new Error('模型未配置，请先完成 AI 设置。');
    const subscription=runtime.mode==='subscription';
    const selectedProvider=provider || runtime.providers?.find(item=>item.id==='codex')?.id || runtime.providers?.[0]?.id;
    if (subscription && !selectedProvider) throw new Error('请先安装并登录 WorkBuddy 或 Codex。');
    const localIds=new Set(context.base.clips.map(clip=>clip.asset));
    const input=[...assets.values()].filter(item=>item.kind!=='art');
    input.sort((a,b)=>Number(localIds.has(b.id))-Number(localIds.has(a.id)));
    const warnings=[];
    const palette=await collectAssets(input.slice(0,30),false,signal,warnings,subscription);
    const evidence=new Map(palette.map(item=>[item.id,item]));
    const settings={mode:'revise',target:null,localized:true,preset:canvasPreset(),
      language:ui.Language.value.trim()||'与用户要求相同'};
    const sheets=subscription?await contactSheets(palette,signal,{compact:selectedProvider==='workbuddy'}):undefined;
    const request={phase:'range-edit',range,brief,settings,sheets,
      assets:subscription?palette.map(({frames,...asset})=>({...asset,frames:[]})):palette,
      timeline:context.base.clips,
      ...(subscription?{provider:selectedProvider,modelSelection}:{})};
    let correction;
    for (let attempt=0;attempt<2;attempt++) {
      ensureCurrent(job);
      rangeStatus(attempt?'正在修正越界或无效操作…':'正在为选中的区间生成修改方案…');
      const {plan}=await api('plan',{...request,...(correction?{repair:{error:correction}}:{})},signal);
      ensureCurrent(job);
      try {
        const verify=(draft,operations)=>{
          if (operations.operations.some(operation=>operation.op==='project') ||
              draft.clips.some(clip=>clip.start<range.from-1e-7 || clip.start+clip.duration>range.to+1e-7)) {
            throw new Error('剪辑操作超出了所选时间区间，或试图修改工程设置。');
          }
          if (draft.clips.length) verifyDraft(draft,operations,context.base,settings,evidence,animationProperties,[],brief);
        };
        const result=executePlan(plan,false,context.base,null,verify);
        const next=mergeRange(original,context,result.draft);
        stage(next,result.selection,'区间修改草稿');
        layoutSession=null;
        seek(range.from);
        if (rangeDialog.open) rangeDialog.close();
        notes((runtime.mode==='mock'?'模拟区间草稿':'区间草稿已就绪')+' · '+range.from+'–'+range.to+' 秒');
        showStoryboard(null,['修改区间 '+range.from+'–'+range.to+' 秒',brief,...warnings]);
        break;
      } catch (error) {
        correction=error.message;
        if (attempt) throw new Error('区间方案无法应用。'+correction);
      }
    }
  } catch (error) {
    const message=signal.aborted?'已取消区间修改。':error.message;
    rangeStatus(message);
    notes(message);
  } finally {
    if (running===job) running=null;
    get('rangeGenerate').disabled=ui.Generate.disabled=ui.Adopt.disabled=ui.Discard.disabled=false;
    get('rangeCancel').hidden=ui.Cancel.hidden=true;
    refreshDraftUI();
  }
};
function showStoryboard(storyboard,report,designLabel,alternative) {
  const body=get('studioScriptContent');
  body.replaceChildren();
  const add=(tag,copy,parent=body)=>{
    const node=document.createElement(tag);
    node.textContent=copy;
    parent.append(node);
    return node;
  };
  for (const line of [storyboard?.story,storyboard?.pace,designLabel,...report,...(storyboard?.changes??[])]) {
    if (line) add('p',line);
  }
  if (storyboard) {
    const list=add('ol','');
    for (const shot of storyboard.shots) {
      const row=add('li','',list);
      add('strong',shot.start.toFixed(2)+'–'+(shot.start+shot.duration).toFixed(2)+' 秒 · '+shot.purpose,row);
      const timed=['video','audio'].includes(shot.kind);
      const sourceRange=timed?' · 源 '+shot.offset.toFixed(2)+'–'+(shot.offset+shot.duration).toFixed(2)+' 秒':'';
      if (shot.sourceTitle) add('p',shot.sourceTitle+sourceRange,row);
      add('p',[shot.visual,shot.copy&&'文案「'+shot.copy+'」',shot.transition,shot.sound,shot.evidence].filter(Boolean).join(' · '),row);
    }
  }
  const retry=get('studioUseAlternative');
  retry.hidden=!alternative;
  retry.onclick=alternative?()=>{
    if (running || busy) return;
    const revision='\n本次采用替代方案，可放宽原要求中缺少素材的部分。'+alternative;
    ui.Brief.value=ui.Brief.value.slice(0,ui.Brief.maxLength-revision.length)+revision;
    ui.Brief.dispatchEvent(new Event('input',{bubbles:true}));
    get('studioScriptDialog').close();
    window.focusAutoBrief();
    ui.Generate.click();
  }:null;
  get('studioScriptButton').hidden=false;
  get('studioScriptInSheet').hidden=!!storyboard;
}
get('studioScriptButton').onclick=get('studioScriptInSheet').onclick=()=>get('studioScriptDialog').showModal();

async function planStoryboard(request,context,job,report) {
  let repair, designIntegration, alternative;
  for (let attempt=0;attempt<3;attempt++) {
    ensureCurrent(job);
    notes(attempt?'分镜和素材有出入，正在改写并复检（'+(attempt+1)+'/3）…':'正在编写故事、分镜、转场和声音安排…');
    try {
      const result=await api('plan',{...request,phase:'storyboard',
        ...(repair?{repair}:{})},job.controller.signal);
      ensureCurrent(job);
      designIntegration=result.designIntegration;
      alternative=typeof result.script?.alternative==='string'?result.script.alternative.slice(0,500):alternative;
      if (Array.isArray(result.script?.missing) && result.script.missing.length) {
        throw new Error(result.script.missing.filter(item=>typeof item==='string').slice(0,5).join('；').slice(0,600)||'分镜缺少必要素材。');
      }
      const storyboard=checkStoryboard(result.script,context);
      notes('正在复核选中视频的入点与出点…');
      const checked=await checkSelectedFrames(storyboard.shots,context.input,job.controller.signal);
      ensureCurrent(job);
      report.push('已核对 '+storyboard.shots.length+' 个分镜的素材引用与时间范围。');
      if (checked) report.push('已抽查 '+checked+' 个视频分镜的入出点，浏览器可解码。');
      return {storyboard,designIntegration};
    } catch (error) {
      ensureCurrent(job);
      if (error.status && error.status!==422) throw error;
      report.push('第 '+(attempt+1)+' 轮 · '+error.message);
      repair={error:error.message,...(alternative?{alternative}:{})};
    }
  }
  if (alternative) report.push('可行替代方案 · '+alternative);
  showStoryboard(null,report,'',alternative);
  throw new Error('素材与脚本仍有缺口。'+repair.error+(alternative?' 可选方案：'+alternative:''));
}
async function checkSelectedFrames(shots,input,signal) {
  const videoShots=shots.filter(shot=>shot.kind==='video');
  if (!videoShots.length) return 0;
  const sampleCount=Math.min(videoShots.length,6);
  const samples=Array.from({length:sampleCount},(_,index)=>videoShots[
    sampleCount===1?0:Math.round(index*(videoShots.length-1)/(sampleCount-1))
  ]);
  const sources=new Map(input.map(asset=>[asset.id,asset]));
  for (const shot of samples) {
    const inset=Math.min(.08,shot.duration/3);
    const source=sources.get(shot.asset);
    try {
      await videoFrames(source,[shot.offset+inset,shot.offset+shot.duration-inset],'review',signal);
    } catch (error) {
      signal.throwIfAborted();
      throw new Error('「'+(source?.title??shot.asset)+'」的选段无法解码，请换一段素材或选择不同的入出点。',{cause:error});
    }
  }
  return samples.length;
}
ui.Generate.onclick=async()=>{
  if (running || busy) return;
  const brief=ui.Brief.value.trim() || (ui.Mode.value==='revise'
    ? '检查当前草稿，移除明显重复和无效空白，保留已建立的剪辑结构与原声。'
    : '根据素材制作一条短片。用最清楚、有辨识度的画面开场，再给不同细节，结尾停在主体。避免重复，保护原画比例。');
  if (importsRunning) {notes('素材仍在导入，请稍等。');return;}
  const input=[...assets.values()].filter(a=>a.kind!=='art');
  if (!input.length) {notes('请先导入图片、视频或音频。');return;}
  if (input.length>30) {notes('每次可分析最多 30 项素材。');return;}
  let settings;
  try { settings=settingValues(); }
  catch(error) {notes(error.message);return;}
  const job={controller:new AbortController(),snapshot:JSON.stringify(project),revision:sourceRevision,projectRevision};
  const {signal}=job.controller;
  const requestedTranscription=ui.Consent.checked;
  const provider=ui.Provider.value;
  const modelSelection=ui.Model.value?{id:ui.Model.value,effort:ui.Effort.value||null}:null;
  const designChoice=ui.Style.value;
  ui.Consent.checked=false;
  const base=settings.mode==='new' ? {version:1,name:'自动初剪',preset:settings.preset,clips:[]} : structuredClone(project);
  const warnings=[];
  const scriptReport=[];
  get('studioScriptButton').hidden=true;
  get('studioScriptInSheet').hidden=true;
  running=job;
  ui.Generate.disabled=true;
  ui.Provider.disabled=true;
  ui.Model.disabled=ui.Effort.disabled=ui.Best.disabled=ui.RefreshModels.disabled=true;
  ui.Style.disabled=true;
  ui.Cancel.hidden=false;
  ui.Adopt.disabled=ui.Discard.disabled=true;
  refreshDraftUI();
  try {
    const runtime=config ?? await api('status',undefined,signal);
    if (runtime.mode==='unconfigured') throw new Error('模型未配置。请在本地服务配置模型名称和密钥后重启。');
    const subscription=runtime.mode==='subscription';
    const selectedProvider=provider || runtime.providers?.find(p=>p.id==='codex')?.id || runtime.providers?.[0]?.id;
    if(subscription && !selectedProvider)throw new Error('请先安装并登录 WorkBuddy 或 Codex。');
    const withTranscription=runtime.transcription&&requestedTranscription;
    if (!withTranscription && input.some(a=>['audio','video'].includes(a.kind))) warnings.push('本次未转录音频，无法识别对白切点或生成对白字幕。');
    const assetsView=await collectAssets(input,withTranscription,signal,warnings,subscription);
    ensureCurrent(job);
    const styleId=filmStyle(designChoice,brief,assetsView);
    const request={brief,settings,assets:assetsView,timeline:planningView(base),direction:directionFor(styleId),
      ...(subscription?{provider:selectedProvider,...(modelSelection?{modelSelection}:{})}:{})};
    let candidates=[];
    if (assetsView.some(a=>a.kind==='video'&&a.frames.length)) {
      notes('正在筛选候选镜头…');
      try {
        ({candidates}=await api('ranges',request,signal));
      } catch (error) {
        if (signal.aborted) throw error;
        if (!error.message.includes('JSON')&&!error.message.includes('候选区间')) throw error;
        warnings.push('候选区间不可用，使用粗抽帧。');
      }
      if (!candidates.length) warnings.push('模型没有给出可用的候选区间，使用粗抽帧。');
      if (candidates.length) {
        notes('正在加密抽取候选镜头…');
        await refine(input,assetsView,candidates,signal,warnings,subscription?2:4);
      }
    }
    if (subscription) {
      notes('正在整理给订阅助手的镜头参考…');
      request.sheets=await contactSheets(assetsView,signal,{compact:selectedProvider==='workbuddy'});
      request.assets=assetsView.map(({frames,...asset})=>({...asset,frames:[],frameTimes:frames.map(({at,pass})=>({at,pass}))}));
    }
    const evidence=new Map(assetsView.map(item=>[item.id,item]));
    const {storyboard,designIntegration}=await planStoryboard({...request,candidates},
      {settings,evidence,timeline:request.timeline,candidates,input},job,scriptReport);
    const selection=settings.mode==='new'?null:selected;
    const verify=(next,plan)=>verifyDraft(next,plan,base,settings,evidence,animationProperties,candidates,brief);
    let validated, previousPlan, correction;
    for(let attempt=0;attempt<2;attempt++) {
      ensureCurrent(job);
      notes(attempt ? '计划未通过校验，正在修正一次…' : subscription
        ? (modelSelection?.id??'订阅助手')+' 正在看图、选镜头并编排时间线…' : '正在编排时间线…');
      ({plan:previousPlan}=await api('plan',{...request,candidates,storyboard,
        ...(attempt?{repair:{error:correction,prior:previousPlan.slice(0,16000)}}:{})},signal));
      ensureCurrent(job);
      try {
        validated=executePlan(previousPlan,false,base,selection,verify);
        compareStoryboard(storyboard,validated.draft,settings.mode);
        break;
      } catch (error) {
        correction=error.message;
        scriptReport.push('时间线复检 · '+correction);
        if (attempt) {
          showStoryboard(storyboard,scriptReport,'剪辑操作需要重新生成。');
          throw new Error('无法生成有效草稿。'+correction);
        }
      }
    }
    const captions=/(?:不要|不用|无须|无需|去掉|关闭|不加)\s*(?:对白)?字幕|no subtitles/i.test(brief)
      ? [] : factualCaptions(validated.draft,evidence);
    const captionCount=brief.match(/字幕[^。\n，,]{0,20}?(\d+|[一二两三四五六七八九十])\s*(?:条|个重点|句)/)?.[1];
    if (captionCount && captions.length) {
      const chineseCounts={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
      const limit=Math.min(captions.length,chineseCounts[captionCount]??Number(captionCount));
      const selectedCaptions=Array.from({length:limit},(_,index)=>captions[
        limit===1?0:Math.round(index*(captions.length-1)/(limit-1))
      ]);
      captions.splice(0,captions.length,...selectedCaptions);
    }
    validated.draft.clips.push(...captions.map(c=>newClip('text',c.title,c.start,c.duration,
      {size:40,fade:0,caption:true,layer:90})));
    const raw=validated.draft;
    const designOptions={brief,design:validated.design,assets:evidence,createScene:sceneClip,mode:settings.mode};
    const composed=designFilm(raw,{...designOptions,style:designChoice});
    if (composed.draft.clips.length>1000) throw new Error('草稿超出工程可保存的片段上限。');
    const editorialIds=new Set(raw.clips.map(clip=>clip.id));
    compareStoryboard(storyboard,{clips:composed.draft.clips.filter(clip=>editorialIds.has(clip.id))},settings.mode);
    ensureCurrent(job);
    stage(composed.draft,validated.selection);
    layoutSession=settings.mode==='new'?{raw:structuredClone(raw),options:designOptions,snapshot:JSON.stringify(project)}:null;
    const shotCount=raw.clips.filter(c=>['video','image','art','axis','scene'].includes(c.kind)).length;
    const styled=composed.applied?' · '+FILM_STYLES[composed.style].label:'';
    const designLabel=composed.applied?directionFor(composed.style).source+' · '+FILM_STYLES[composed.style].label:'沿用原画版式';
    showStoryboard(storyboard,scriptReport,designLabel+(designIntegration==='skill-reference'?' · 已读取配置的 OpenDesign Skill':
      designIntegration==='fallback'?' · 本机 Skill 无法读取，已使用本地方案':''));
    const ready=runtime.mode==='mock'?'已生成模拟草稿 · 未调用 AI'+styled:`初剪已就绪 · ${end()} 秒 · ${shotCount} 个画面片段${styled}`;
    notes([ready,...new Set(warnings)].join('\n'));
  } catch (error) {
    notes(signal.aborted?'已取消生成。':error.message);
  } finally {
    if (running===job) running=null;
    ui.Generate.disabled=false;
    ui.Provider.disabled=false;
    ui.Model.disabled=ui.RefreshModels.disabled=modelLoading;
    if(ui.Provider.value)modelState();
    ui.Style.disabled=false;
    ui.Cancel.hidden=true;
    ui.Adopt.disabled=ui.Discard.disabled=false;
    refreshDraftUI();
  }
};
