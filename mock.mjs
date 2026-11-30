const round = n => Math.round(n * 100) / 100;

// Local fixture only: test the timestamp handoff without claiming to understand the footage.
export function chooseMockRanges({assets}) {
  const visual=assets.filter(asset=>['image','video'].includes(asset.kind));
  if(visual.length===1 && visual[0].kind==='video' && visual[0].shots?.length>=4){
    const main=visual[0];
    return main.shots.slice(0,12).map(({from,to})=>({asset:main.id,from,to,reason:'本机镜头扫描。'}));
  }
  return assets.filter(asset=>asset.kind==='video' && asset.frames.length && asset.duration>=.05).slice(0,12).map(asset => {
    const best = [...asset.frames].sort((a,b)=>(b.score || 0)-(a.score || 0))[0];
    const from = round(Math.max(0,Math.min(asset.duration*.52,best.at-.6)));
    return {asset:asset.id,from,to:round(Math.min(asset.duration,Math.max(best.at+.7,from+2.8))),
      reason:'测试模式：优先使用细节分数较高的抽帧附近。'};
  });
}

function montage(asset,ranges,target,brief){
  if(ranges.length<4 || asset.duration<target*1.55 ||
      /完整保留|一镜到底|连续片段|连续截|不切|只截|continuous/i.test(brief))return null;
  const usable=ranges.filter(r=>r.to-r.from>=.9);
  if(usable.length<3)return null;
  const want=Math.min(usable.length,Math.max(3,Math.round(target/2.8)));
  const selected=new Set();
  for(let i=0;i<want;i++)selected.add(usable[Math.round(i*(usable.length-1)/(want-1))]);
  for(const range of usable){
    if([...selected].reduce((n,r)=>n+r.to-r.from,0)>=target+.3)break;
    selected.add(range);
  }
  const shots=[...selected].sort((a,b)=>a.from-b.from);
  const remaining=shots.reduce((n,r)=>n+r.to-r.from-.10,0);
  if(remaining<target)return null;
  const sizes=shots.map(()=>Math.round(target/shots.length*100));
  const max=shots.map(r=>Math.floor((r.to-r.from-.10)*100));
  for(let i=0;i<sizes.length;i++)sizes[i]=Math.min(sizes[i],max[i]);
  let left=Math.round(target*100)-sizes.reduce((a,b)=>a+b,0);
  while(left>0){
    const i=max.findIndex((limit,j)=>limit>sizes[j]);
    if(i<0)return null;
    sizes[i]++;
    left--;
  }
  if(left<0)sizes[sizes.length-1]+=left;
  let cursor=0;
  return shots.map((range,i)=>{
    const duration=sizes[i]/100;
    const offset=round(Math.min(range.to-duration-.04,range.from+.10));
    const clip={kind:'video',id:'shot-'+(i+1),asset:asset.id,title:asset.title+' · '+(i+1),
      start:round(cursor),offset,duration,volume:0};
    cursor+=duration;
    return {op:'add',clip};
  });
}

export function makeMockPlan({settings,assets,candidates=[],timeline=[],brief=''}) {
  const project = {op:'project',preset:settings.preset};
  if (settings.mode === 'revise') {
    const first = [...timeline].filter(c=>['video','image','art','scene','axis'].includes(c.kind)).sort((a,b)=>a.start-b.start)[0];
    const trim = brief.match(/(?:缩短|剪掉|剪去)\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十])\s*秒/);
    if (!first || !trim) return {version:1,operations:[project]};
    const amount = Number(trim[1]) || ('一二三四五六七八九十'.indexOf(trim[1].replace('两','二'))+1);
    const cut = Math.min(amount,first.duration-.05);
    return {version:1,operations:[project,{op:'set',id:first.id,changes:{duration:round(first.duration-cut)}}]};
  }
  project.name = '自动初剪 · 模拟';
  const visual = assets.filter(a=>['image','video'].includes(a.kind));
  const inputs = visual.length ? visual : assets.filter(a=>a.kind==='audio');
  const target = settings.target ?? 15;
  if(visual.length===1 && visual[0].kind==='video'){
    const cuts=montage(visual[0],candidates,target,brief);
    if(cuts)return {version:1,operations:[project,...cuts]};
  }
  const operations = [project];
  let cursor = 0;
  let remaining = target;
  for (const [i,asset] of inputs.entries()) {
    if (remaining < .05) break;
    const range = candidates.find(item=>item.asset===asset.id);
    let offset = range?.from ?? 0;
    const speech = asset.transcript ?? [];
    const containing = speech.find(s=>offset>s.start&&offset<s.end);
    if (containing) offset = containing.start;
    const still = asset.kind === 'image';
    const limit = still ? remaining : Math.max(0,asset.duration-offset);
    const share = remaining/(inputs.length-i);
    const duration = round(Math.min(limit,share));
    if (duration < .05) continue;
    const clip = {kind:asset.kind,id:'auto-'+(i+1),title:asset.title,asset:asset.id,start:cursor,duration,offset:round(offset)};
    if (asset.kind === 'video' && speech.some(s=>offset+duration>s.start&&offset+duration<s.end)) clip.volume = 0;
    operations.push({op:'add',clip});
    cursor = round(cursor+duration);
    remaining = round(target-cursor);
  }
  if (remaining >= .05) {
    const still = [...operations].reverse().find(op=>op.clip?.kind==='image');
    if (still) {
      still.clip.duration = round(still.clip.duration+remaining);
      for (const op of operations) if (op.clip?.start>still.clip.start) op.clip.start = round(op.clip.start+remaining);
    }
  }
  return {version:1,operations};
}

export function makeMockStoryboard(request) {
  const {assets,timeline,settings,brief,repair}=request;
  const operations=makeMockPlan(request).operations;
  const explicit=brief.match(/(?:使用|保留|先给)素材[「“]([^」”]+)[」”]/)?.[1];
  const missing=explicit && !assets.some(asset=>asset.title.includes(explicit));
  const strict=brief.includes('必须使用素材')&&!brief.includes('本次采用替代方案');
  const cut=operations.find(operation=>operation.op==='set');
  const visuals=timeline.filter(clip=>['video','image','art','scene','axis'].includes(clip.kind));
  let clips=settings.mode==='new' ? operations.filter(op=>op.op==='add').map(op=>op.clip)
    : [cut ? {...timeline.find(clip=>clip.id===cut.id),...cut.changes} : (visuals[0] ?? timeline[0])].filter(Boolean);
  if (missing && (!repair || strict)) {
    return {missing:[explicit+'未导入，影响指定镜头。'],alternative:'从现有素材中选一段可用画面替代。'};
  }
  clips=clips.filter(Boolean);
  if (!clips.length) return {missing:['缺少可用的分镜素材。'],alternative:'补充一张可用图像或更长的视频。'};
  const shots=clips.map((clip,index)=>{
    const item=assets.find(asset=>asset.id===clip.asset);
    const offset=clip.offset??0;
    const frame=item?.frames?.find(frame=>frame.at>=offset-.012 && frame.at<=offset+clip.duration+.012);
    return {asset:clip.asset,clip:settings.mode==='revise'?clip.id:undefined,
      start:clip.start,duration:clip.duration,offset,evidenceAt:frame?.at ?? offset,
      purpose:index===0?'主体开场':index===clips.length-1?'收尾':'补充细节',
      visual:'保留源画面比例',transition:index===0?'开场':'直切',
      sound:clip.volume===0?'静音':'保留所选素材原声',
      evidence:frame?'源时间 '+frame.at+' 秒抽帧':'使用实际素材或当前工程片段'};
  });
  return {storyboard:{story:'主体开场，再按可用素材展示细节并收尾。',pace:'依照可用片段分配时长。',
    changes:missing?['缺少「'+explicit+'」，以现有素材重写指定镜头。']:[],shots}};
}

export function makeMockRangeEdit({brief,timeline,range}) {
  const text = timeline.find(clip=>clip.kind==='text' && !clip.caption);
  const title = brief.match(/[「“]([^」”]+)[」”]/)?.[1];
  const operation = title && text
    ? {op:'set',id:text.id,changes:{title}}
    : title
      ? {op:'add',clip:{kind:'text',title,start:range.from,duration:range.to-range.from,fade:0}}
      : {op:'delete',id:'unimplemented-mock-request'};
  return {version:1,operations:[operation]};
}
