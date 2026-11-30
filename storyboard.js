const pictureKinds = new Set(['image','video','art','axis','scene']);
const timedKinds = new Set(['video','audio']);
const close = (a,b,tolerance) => Math.abs(a-b) <= tolerance;
const string = (value,max=220) => typeof value==='string' ? value.trim().slice(0,max) : '';
const time = value => Number.isFinite(value) && value>=0 && value<=3600;

export function checkStoryboard(reply,{settings,evidence,timeline,candidates}) {
  const source = reply?.storyboard;
  if (!source || !string(source.story) || !string(source.pace) ||
      !Array.isArray(source.shots) || !source.shots.length || source.shots.length>60) {
    throw new Error('脚本需要故事框架、整体节奏和 1–60 个带时间的分镜。');
  }
  const baseline = new Map(timeline.map(clip=>[clip.id,clip]));
  let covered = 0;
  const shots = source.shots.map((shot,index)=>{
    const label = '分镜 '+(index+1);
    const {asset,clip,start,duration,offset=0,evidenceAt} = shot ?? {};
    if (!time(start) || !time(duration) || duration<.05 || !time(offset) ||
        !string(shot?.purpose) || !string(shot?.visual) || !string(shot?.transition) ||
        !string(shot?.sound) || !string(shot?.evidence)) {
      throw new Error(label+'缺少有效的成片时间、画面、衔接、声音或证据说明。');
    }
    const existing = settings.mode==='revise' ? baseline.get(clip) : null;
    const item = evidence.get(asset ?? existing?.asset);
    if ((!item && !existing) || (existing && asset && asset!==existing.asset)) {
      const reference = string(asset ?? clip,90) || '未指定素材';
      throw new Error(label+'需要的素材「'+reference+'」不在素材库。请用已导入素材改写这一段。');
    }
    if (timedKinds.has(item?.kind) && (!Number.isFinite(item.duration) || offset+duration>item.duration+.012)) {
      throw new Error(label+'超出了「'+item.title+'」的源时长。请缩短选段或切换素材。');
    }
    if (item?.kind==='image' && offset!==0) throw new Error(label+'的图片入点应为 0。');
    if (item?.kind==='video') {
      const ranges = candidates.filter(range=>range.asset===item.id);
      const inCut = at=>Number.isFinite(at) && at>=offset-.012 && at<=offset+duration+.012;
      const hasProof = (item.frames ?? []).some(frame=>inCut(frame.at)) ||
        (item.transcript ?? []).some(line=>line.start<offset+duration && line.end>offset);
      if (!inCut(evidenceAt) || (!hasProof && !(item.shots ?? []).some(range=>range.from<=evidenceAt && range.to>=evidenceAt))) {
        throw new Error(label+'需要源选段内的画面或语音时间证据。');
      }
      if (ranges.length && !ranges.some(range=>Math.min(offset+duration,range.to)-Math.max(offset,range.from)>.04)) {
        throw new Error(label+'未落入已分析的候选区间。');
      }
    }
    if (item?.kind==='image' && !item.frames?.length) throw new Error(label+'的图片缺少可用缩略图。');
    if (settings.mode==='new' && !close(start,covered,.18)) throw new Error(label+'与上一段之间有空档或重叠。');
    covered = Math.max(covered,start+duration);
    return {asset:item?.id,clip:existing?.id,kind:item?.kind ?? existing.kind,
      sourceTitle:string(item?.title ?? existing?.title,120),start,duration,offset,
      evidenceAt:Number.isFinite(evidenceAt)?evidenceAt:null,evidence:string(shot.evidence),
      purpose:string(shot.purpose),visual:string(shot.visual),copy:string(shot.copy,140),
      transition:string(shot.transition),sound:string(shot.sound)};
  });
  if (settings.mode==='new' && settings.target!==null && !close(covered,settings.target,.2)) {
    throw new Error('分镜总长 '+covered.toFixed(2)+' 秒，目标为 '+settings.target+' 秒。');
  }
  return {story:string(source.story,400),pace:string(source.pace,300),
    audience:string(source.audience),platform:string(source.platform),
    shots,changes:(Array.isArray(source.changes)?source.changes:[]).map(value=>string(value)).filter(Boolean).slice(0,8)};
}

export function compareStoryboard(storyboard,draft,mode) {
  const visuals = draft.clips.filter(clip=>pictureKinds.has(clip.kind));
  const media = visuals.length ? visuals : draft.clips.filter(clip=>clip.kind==='audio');
  const matches = (shot,clip) => (!shot.clip || shot.clip===clip.id) &&
    (!shot.asset || shot.asset===clip.asset) && close(shot.start,clip.start,.08) &&
    close(shot.duration,clip.duration,.08) && close(shot.offset,clip.offset??0,.08);
  for (const [index,shot] of storyboard.shots.entries()) {
    if (!draft.clips.some(clip=>matches(shot,clip))) throw new Error('时间线和已校验分镜 '+(index+1)+' 的素材或时间不一致。');
  }
  if (mode==='new' && media.some(clip=>!storyboard.shots.some(shot=>matches(shot,clip)))) {
    throw new Error('时间线存在未经过分镜校验的主要镜头。');
  }
}
