const close = (a,b,tolerance=.012) => Math.abs(a-b)<=tolerance;
const finite = (value,min,max) => Number.isFinite(value) && value>=min && value<=max;
const visibleKinds = new Set(['art','axis','scene','image','video']);

// Arabic and common Chinese numerals in time requests.
export function inferSettings(brief) {
  const durations = [...brief.matchAll(/(\d+(?:\.\d+)?|[一二两三四五六七八九十百零]+)\s*(秒钟?|分钟|分半|分|seconds?\b|secs?\b|s\b)/gi)];
  const match = durations.find(candidate => {
    const prefix = brief.slice(0,candidate.index).trimEnd();
    return /(?:约|做成|剪成|总长|时长|长度|控制在|duration|about|make it)\s*[:：为]?\s*$/i.test(prefix);
  }) ?? durations.find(candidate => {
    const before = brief.slice(0,candidate.index).trimEnd();
    const after = brief.slice(candidate.index+candidate[0].length);
    return !/(?:缩短|剪掉|剪去|延长|前|后|第|at)\s*$/i.test(before) && !/^\s*(?:处|开始|切换)/.test(after);
  });
  const units = '零一二三四五六七八九';
  let amount = match ? Number(match[1]) : null;
  if (match && !Number.isFinite(amount)) {
    let sum = 0, digit = 0;
    for (const char of match[1].replace(/两/g,'二')) {
      if (char === '十' || char === '百') {sum += (digit || 1)*(char==='十'?10:100); digit=0;}
      else digit = units.indexOf(char);
    }
    amount = sum+digit;
  }
  const seconds = match ? (match[2][0]==='分' ? amount*60+(match[2]==='分半'?30:0) : amount) : null;
  const preset = /竖屏|9\s*[:：/]\s*16/.test(brief)?'tall1080'
    : /横屏|16\s*[:：/]\s*9/.test(brief)?(/1080|全高清/.test(brief)?'wide1080':'wide720'):null;
  const language = brief.match(/(?:用|使用)(简体中文|繁体中文|中文|英文|英语|日文|日语|韩文|法语|西班牙语)|(?:简体中文|繁体中文|中文|英文|英语|日文|日语|韩文|法语|西班牙语)(?=字幕|文案|旁白)/);
  return {target:finite(seconds,1,600)?seconds:null,preset,language:language?.[1]||language?.[0]||null};
}

function verifyKeys(frames,property,clip,limits) {
  if (!Array.isArray(frames) || !limits || frames.length>120) throw new Error('关键帧格式或属性无效。');
  const [,min,max] = limits;
  const start = clip?.animationOffset ?? 0;
  const end = clip && Number.isFinite(clip.duration) ? start+clip.duration : 3600;
  const seen = new Set();
  for (const frame of frames) {
    if (!frame || !finite(frame.t,start,end+1e-8) || !finite(frame.v,min,max) ||
        seen.has(frame.t) || (frame.ease !== undefined && !['linear','smooth'].includes(frame.ease))) {
      throw new Error('关键帧必须在对应片段范围内，时间不得重复。');
    }
    seen.add(frame.t);
  }
}

export function verifyDraft(draft,plan,base,settings,evidence,limitsFor,selectedRanges,brief='') {
  const original = new Map(base.clips.map(clip=>[clip.id,clip]));
  const result = new Map(draft.clips.map(clip=>[clip.id,clip]));
  for (const op of plan.operations) {
    if (op?.clip?.caption === true || op?.changes?.caption === true) {
      throw new Error('纪录型字幕由系统按实录生成，请移除 caption 操作。');
    }
    if (op.op === 'keyframes') {
      const clip = result.get(op.id);
      if (clip) verifyKeys(op.frames,op.property,clip,limitsFor(clip.kind)[op.property]);
    }
    if (op.op === 'add') {
      const clip = result.get(op.clip.id) ?? op.clip;
      for (const [property,frames] of Object.entries(op.clip.keyframes ?? {})) {
        verifyKeys(frames,property,clip,limitsFor(clip.kind)[property]);
      }
    }
  }
  if ((draft.preset ?? 'wide720')!==settings.preset) throw new Error('草稿画幅与所选画幅不同。');
  const media = draft.clips.filter(c=>visibleKinds.has(c.kind)||c.kind==='audio');
  const end = Math.max(0,...draft.clips.map(c=>c.start+c.duration));
  if (!settings.localized && (!media.length || end < .05)) throw new Error('草稿需要至少一个画面或音频片段。');
  if (settings.target!==null && !close(end,settings.target,.2)) {
    throw new Error('草稿长 '+end.toFixed(2)+' 秒，目标是 '+settings.target+' 秒，请调整片段。');
  }
  if(settings.mode==='new' && media.some(clip=>visibleKinds.has(clip.kind)) &&
    !/(要黑场|保留黑场|纯黑|黑屏停顿|fade to black)/i.test(brief)) {
    const visible=draft.clips.filter(c=>c.kind!=='audio' && !(c.kind==='text'&&c.caption) &&
      ((c.opacity ?? 1)>.05 || c.keyframes?.opacity?.some(frame=>frame.v>.05))).sort((a,b)=>a.start-b.start);
    let covered=0;
    for(const clip of visible) {
      if(clip.start-covered>.25)throw new Error('时间线在 '+covered.toFixed(2)+' 秒后有意外空档。请接齐画面或安排明确的标题卡。');
      covered=Math.max(covered,clip.start+clip.duration);
    }
    if(end-covered>.25)throw new Error('画面结束后仍有 '+(end-covered).toFixed(2)+' 秒空档。请让画面和音频结尾对齐。');
  }
  const inputs=[...evidence.values()].filter(item=>['video','image'].includes(item.kind));
  const only=inputs.length===1 && inputs[0].kind==='video'?inputs[0]:null;
  if(settings.mode==='new' && only?.shots?.length>=4 && settings.target>=6 &&
    only.duration>=settings.target*1.55 && !/(完整保留|一镜到底|连续片段|连续截|不切|只截|continuous|single take)/i.test(brief)) {
    const excerpts=draft.clips.filter(c=>c.kind==='video'&&c.asset===only.id&&c.duration>=.7);
    const distinct=new Set(excerpts.map(c=>{
      const center=(c.offset??0)+c.duration/2;
      return only.shots.findIndex(shot=>center>=shot.from&&center<shot.to);
    }).filter(i=>i>=0));
    if(distinct.size<3)throw new Error('长源视频已有多个可辨认镜头。请用不同 offset 至少选三个镜头，避免只连续截一段。');
  }
  for (const clip of draft.clips) {
    const old = original.get(clip.id);
    const sameSource = old?.asset===clip.asset;
    if (!sameSource && ['audio','image','video','art'].includes(clip.kind) && !evidence.has(clip.asset)) {
      throw new Error('新片段引用了素材清单外的 ID：'+String(clip.asset));
    }
    if (!old?.caption && clip.caption) throw new Error('自动生成的字幕必须来自真实转录。');
    if (!['audio','video'].includes(clip.kind)) continue;
    const from = clip.offset ?? 0, to = from+clip.duration;
    const changed = !old || !sameSource || !close(from,old.offset ?? 0) || !close(clip.duration,old.duration);
    const item = evidence.get(clip.asset);
    if (changed && clip.kind==='video' && !sameSource) {
      const ranges = selectedRanges.filter(range=>range.asset===clip.asset);
      if (ranges.length && !ranges.some(range=>Math.min(to,range.to)-Math.max(from,range.from)>.04)) {
        throw new Error('视频 '+clip.asset+' 的新选段必须与至少一个候选区间重叠。');
      }
    }
    if ((changed || old?.volume===0) && clip.volume!==0) {
      for (const piece of item?.transcript ?? []) {
        if ([from,to].some(t=>t>piece.start+.12 && t<piece.end-.12)) {
          throw new Error('片段 '+clip.id+' 的源入点或出点切进对白，请移动到句子边界或在不需要同期声时静音。');
        }
      }
    }
  }
}

export function factualCaptions(draft,evidence) {
  const seen = new Set(draft.clips.filter(c=>c.caption).map(c=>c.title+'\u0001'+c.start.toFixed(2)));
  const subtitles = [];
  for (const clip of draft.clips) {
    if (!['video','audio'].includes(clip.kind) || clip.volume===0 || ['music','effect'].includes(clip.audioRole)) continue;
    const offset = clip.offset ?? 0;
    for (const p of evidence.get(clip.asset)?.transcript ?? []) {
      if (!p.text || p.start<offset-.012 || p.end>offset+clip.duration+.012) continue;
      const start = Math.max(clip.start, clip.start+p.start-offset);
      const end = Math.min(clip.start+clip.duration,clip.start+p.end-offset);
      const key = p.text+'\u0001'+start.toFixed(2);
      if (end-start<.05 || seen.has(key)) continue;
      seen.add(key);
      subtitles.push({title:p.text,start,duration:end-start});
    }
  }
  return subtitles.sort((a,b)=>a.start-b.start).slice(0,120);
}
