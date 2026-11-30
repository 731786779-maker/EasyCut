/* File handoff for external editors and AI clients. */
{
  const dialog=byId('exchangeDialog');
  const status=byId('exchangeStatus');
  const diff=byId('exchangeDiff');
  const preview=byId('exchangePreview');
  const imageButton=byId('exchangeImages');
  const mediaHashes=new WeakMap();
  let candidate;
  let imageSheet;

  function canonical(value) {
    if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
    if (value && typeof value==='object') {
      return '{'+Object.keys(value).filter(key=>value[key]!==undefined).sort()
        .map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
    }
    return JSON.stringify(value);
  }
  async function checksum(bytes) {
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function mediaManifest(library) {
    const result=[];
    for (const asset of library.values()) {
      if (asset.kind==='art') continue;
      let hash=mediaHashes.get(asset);
      if (!hash) {
        const bytes=asset.file?await asset.file.arrayBuffer():await (await fetch(asset.url)).arrayBuffer();
        hash=await checksum(bytes);
        mediaHashes.set(asset,hash);
      }
      const {id,kind,title,duration,width,height}=asset;
      result.push({id,kind,title,duration,width,height,sha256:hash});
    }
    return result;
  }
  const normalize=(value,library)=>({version:1,
    name:String(value.name||'未命名工程').slice(0,80),
    preset:Object.hasOwn(canvasPresets,value.preset)?value.preset:'wide720',
    clips:validateProject(value,library)});
  function checkTiming(value,library) {
    if (!Array.isArray(value.clips)) throw new Error('改稿缺少时间线。');
    for (const clip of value.clips) {
      if (!clip) throw new Error('改稿包含空片段。');
      const label=String(clip.title||clip.id||'片段').slice(0,100);
      const offset=clip.offset??0;
      checkedNumber(clip.start,0,3599.95,label+'的成片起点');
      checkedNumber(clip.duration,.05-1e-8,3600-clip.start+1e-8,label+'的时长');
      checkedNumber(offset,0,(library.get(clip.asset)?.duration??3600)-clip.duration+1e-8,label+'的素材入点');
    }
  }
  async function revisionOf(timeline,manifest) {
    const sources=[...manifest].sort((a,b)=>a.id.localeCompare(b.id));
    return checksum(new TextEncoder().encode(canonical({project:timeline,assets:sources})));
  }
  function clearCandidate() {
    candidate=null;
    diff.replaceChildren();
    diff.hidden=preview.hidden=true;
  }
  function openDialog() {
    if (!dialog.open) dialog.showModal();
  }
  byId('projectExchange').onclick=()=>{
    status.textContent='';
    clearCandidate();
    imageSheet=null;
    imageButton.hidden=true;
    openDialog();
  };
  byId('exchangeFull').onclick=()=>byId('saveProject').click();
  byId('exchangeImport').onclick=()=>byId('exchangeInput').click();
  imageButton.onclick=()=>{
    if (imageSheet) download(imageSheet,'.ai-frames.jpg');
  };
  async function referenceSheet(references) {
    if (!references.length) return null;
    const tileWidth=280, tileHeight=194;
    const columns=Math.min(4,references.length);
    const grid=document.createElement('canvas');
    grid.width=columns*tileWidth;
    grid.height=Math.ceil(references.length/columns)*tileHeight;
    const ink=grid.getContext('2d');
    ink.fillStyle='#17181a';
    ink.fillRect(0,0,grid.width,grid.height);
    ink.font='15px system-ui, sans-serif';
    for (const [index,frame] of references.entries()) {
      const image=new Image();
      image.src=frame.image;
      await image.decode();
      const x=(index%columns)*tileWidth, y=Math.floor(index/columns)*tileHeight;
      const scale=Math.min((tileWidth-16)/image.width,164/image.height);
      const width=image.width*scale, height=image.height*scale;
      ink.drawImage(image,x+(tileWidth-width)/2,y+(166-height)/2,width,height);
      ink.fillStyle='#f4f4f5';
      ink.fillText('画面 '+(index+1)+' · 源 '+frame.sourceAt+' 秒',x+8,y+185);
    }
    return new Promise(resolve=>grid.toBlob(resolve,'image/jpeg',.88));
  }
  const exchangeInstructions=[
    '你是 EasyCut 剪辑助手。根据 request 和参考图修改 project。references 是素材预览，sourceAt 是源素材秒数。若附带参考图 JPG，格子编号与 references 数组顺序一致，从 1 开始。',
    '保存并返回 changes.json。沿用 baseRevision 原值，格式为 {"format":"framedesk-changes","version":1,"baseRevision":"照抄","operations":[...]}。',
    'start 和 split.at 是成片秒数；offset 是源素材秒数。保留未修改片段和素材 ID，不虚构素材或原声。新增的片段 ID 要唯一。',
    '支持操作：{"op":"project","name":"片名","preset":"wide720|wide1080|tall1080"}，{"op":"set","id":"片段ID","changes":{"title":"新标题","start":3}}，{"op":"add","clip":{"id":"新ID","kind":"text","title":"新文案","start":3,"duration":2}}，{"op":"split","id":"片段ID","at":5,"newId":"后半段ID"}，{"op":"delete","id":"片段ID"}，{"op":"keyframes","id":"片段ID","property":"opacity","frames":[{"t":0,"v":1,"ease":"linear"}]}。关键帧时间包含片段的 animationOffset。',
    '新增媒体片段时，kind 可用 image、video、audio，asset 必须来自 assets 的真实 ID。需要交付新增素材或完整时间线时，返回 {"format":"framedesk-revision","version":1,"baseRevision":"照抄","project":{"version":1,"name":"名称","preset":"画幅","clips":[]},"assets":[]}。assets 写完整素材清单，已有素材可保留 id/kind/title，新素材须提供同类型 data URL。省略 assets 表示沿用完整原素材库。'
  ].join('\n');

  byId('exchangeExport').onclick=async()=>{
    if (busy || importsRunning) return;
    clearCandidate();
    imageButton.hidden=true;
    imageSheet=null;
    setBusy(true);
    stop();
    status.textContent='正在整理时间线、素材指纹和参考画面…';
    try {
      const timeline=normalize(project,assets);
      const manifest=await mediaManifest(assets);
      const baseRevision=await revisionOf(timeline,manifest);
      const references=await window.exchangeReferenceFrames(assets,timeline.clips);
      const packet={format:'framedesk-handoff',version:1,baseRevision,
        request:byId('exchangeBrief').value.trim(),
        instructions:exchangeInstructions,project:timeline,assets:manifest,references};
      download(new Blob([JSON.stringify(packet,null,2)],{type:'application/json'}),'.ai-handoff.json');
      imageSheet=await referenceSheet(references).catch(()=>null);
      imageButton.hidden=!imageSheet;
      status.textContent='已导出给 AI 的资料，含 '+references.length+' 张参考画面。'+
        (imageSheet?'可另下载参考图，一起发给 AI。':'')+'取回 changes.json 后导入。';
    } catch (error) {
      status.textContent='导出失败 · '+error.message;
    } finally {
      setBusy(false);
    }
  };
  function describe(before,after,oldMedia,newMedia) {
    const previous=new Map(before.clips.map(clip=>[clip.id,clip]));
    const updated=new Map(after.clips.map(clip=>[clip.id,clip]));
    const entries=[];
    for (const clip of after.clips) {
      const old=previous.get(clip.id);
      if (old && canonical(old)===canonical(clip)) continue;
      const labels=[];
      if (!old) labels.push('新增');
      else {
        if (old.title!==clip.title) labels.push('文字或名称');
        if (old.start!==clip.start) labels.push('移动 '+timeLabel(old.start)+' → '+timeLabel(clip.start));
        if (old.offset!==clip.offset || old.duration!==clip.duration) labels.push('裁剪');
        if (old.asset!==clip.asset) labels.push('更换素材');
        if (canonical(old.keyframes)!==canonical(clip.keyframes)) labels.push('关键帧');
      }
      entries.push({id:clip.id,text:(labels.join(' / ')||'调整属性')+' · '+clip.title+' · '+timeLabel(clip.start)});
    }
    for (const clip of before.clips) {
      if (!updated.has(clip.id)) entries.push({text:'删除 · '+clip.title+' · '+timeLabel(clip.start)});
    }
    if (!entries.length && canonical(before.clips.map(clip=>clip.id))!==canonical(after.clips.map(clip=>clip.id))) {
      entries.push({text:'调整片段顺序'});
    }
    if (before.name!==after.name || before.preset!==after.preset) entries.push({text:'调整工程名称或画幅'});
    const beforeAssets=new Map(oldMedia.map(item=>[item.id,item]));
    const afterAssets=new Map(newMedia.map(item=>[item.id,item]));
    for (const item of newMedia) {
      const old=beforeAssets.get(item.id);
      if (!old) entries.push({text:'新增素材 · '+item.title});
      else if (canonical(old)!==canonical(item)) entries.push({text:'替换或调整素材 · '+item.title});
    }
    for (const item of oldMedia) {
      if (!afterAssets.has(item.id)) entries.push({text:'移除素材 · '+item.title});
    }
    return entries;
  }

  window.openExchangeFile=async (file,parsed)=>{
    if (!file) return;
    openDialog();
    if (!window.canPreviewExternalDraft?.()) {
      status.textContent='请先结束当前操作，或采用、放弃已有草稿。';
      return;
    }
    clearCandidate();
    stop();
    setBusy(true);
    status.textContent='正在校验改稿文件…';
    try {
      const value=parsed??JSON.parse(await file.text());
      if (!value || value.version!==1) throw new Error('改稿需要使用工程格式 version 1。');
      const before=normalize(project,assets);
      const oldMedia=await mediaManifest(assets);
      const incoming=Array.isArray(value.operations);
      if (value.baseRevision!==undefined || incoming) {
        const currentRevision=await revisionOf(before,oldMedia);
        if (typeof value.baseRevision!=='string') throw new Error('改动文件缺少 baseRevision。请让 AI 从导出的资料原样复制。');
        if (value.baseRevision!==currentRevision) {
          throw new Error('改稿基于不同版本。当前工程已保留。请另开原始工程再导入，或把当前版本重新导出给 AI。');
        }
      }
      let after, library;
      if (incoming) {
        const result=executePlan(JSON.stringify(value),false,before,null,(draft,plan)=>{
          checkTiming(draft,assets);
          for (const operation of plan.operations) {
            if (operation.op!=='keyframes' && operation.op!=='add') continue;
            const clip=draft.clips.find(item=>item.id===(operation.id??operation.clip?.id));
            if (!clip) continue;
            const frames=operation.op==='keyframes'?operation.frames:Object.values(operation.clip.keyframes??{}).flat();
            const start=clip.animationOffset??0;
            for (const frame of frames) checkedNumber(frame.t,start-.0001,start+clip.duration+.0001,'改稿关键帧时间');
          }
        });
        after=result.draft;
      } else {
        const payload=value.project??value;
        if (value.assets!==undefined || payload.assets!==undefined) {
          library=await decodeProjectAssets({assets:value.assets??payload.assets},assets);
        }
        checkTiming(payload,library??assets);
        after=normalize(payload,library??assets);
      }
      const newMedia=library?await mediaManifest(library):oldMedia;
      const changes=describe(before,after,oldMedia,newMedia);
      if (!changes.length) throw new Error('改稿与当前工程相同。');
      if (!dialog.open) return;
      candidate={after,library,changes,projectRevision,sourceRevision,snapshot:JSON.stringify(project)};
      const list=document.createElement('ul');
      for (const item of changes.slice(0,40)) {
        const line=document.createElement('li');
        line.textContent=item.text;
        list.append(line);
      }
      diff.append(list);
      diff.hidden=preview.hidden=false;
      status.textContent=changes.length+' 处改动。预览后可选择采用或放弃。'+
        (changes.length>40?' 此处显示前 40 处。':'');
    } catch (error) {
      status.textContent='导入失败 · '+error.message;
    } finally {
      setBusy(false);
    }
  };

  preview.onclick=()=>{
    if (!candidate) return;
    const {after,library,changes,projectRevision:revision,sourceRevision:sources,snapshot}=candidate;
    try {
      if (revision!==projectRevision || sources!==sourceRevision || snapshot!==JSON.stringify(project)) {
        throw new Error('工程已更新，请重新导入改稿。');
      }
      const ids=changes.map(item=>item.id).filter(Boolean);
      window.previewExternalDraft(after,ids[0]??null,library,ids);
      const first=after.clips.find(clip=>clip.id===ids[0]);
      if (first) {seek(first.start);revealTime(first.start);}
      clearCandidate();
      dialog.close();
    } catch (error) {
      status.textContent=error.message;
    }
  };
  byId('exchangeInput').onchange=event=>{
    const file=event.target.files[0];
    event.target.value='';
    window.openExchangeFile(file);
  };
  dialog.addEventListener('dragover',event=>{
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  });
  dialog.addEventListener('drop',event=>{
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (event.dataTransfer.files.length===1) window.openExchangeFile(event.dataTransfer.files[0]);
  });
  dialog.addEventListener('close',clearCandidate);
}
