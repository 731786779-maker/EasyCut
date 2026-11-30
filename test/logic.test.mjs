import test from 'node:test';
import assert from 'node:assert/strict';
import {inferSettings,verifyDraft,factualCaptions} from '../logic.js';
import {chooseMockRanges,makeMockPlan} from '../mock.mjs';

const video={id:'v1',kind:'video',title:'Video',duration:8,frames:[{at:1,score:2},{at:4,score:50},{at:7,score:3}]};
const video2={...video,id:'v2',frames:[{at:1,score:1},{at:3,score:50}]};
const still={id:'still',kind:'image',title:'Photo',frames:[]};
const settings={mode:'new',preset:'tall1080',target:15};
const limits=()=>({opacity:['opacity',0,1]});
const base={clips:[],preset:'tall1080'};
const clip={id:'c',asset:'v1',kind:'video',volume:1,start:0,offset:2,duration:4};
const plan={version:1,operations:[{op:'add',clip}]};

test('infers vertical 15 seconds and language, distinguishes trim amount from runtime',()=>{
  assert.deepEqual(inferSettings('剪成十五秒 9:16 短片，用英文字幕'),{target:15,preset:'tall1080',language:'英文'});
  assert.deepEqual(inferSettings('把开头缩短两秒'),{target:null,preset:null,language:null});
});
test('mock ranges use timestamped frame evidence and planner uses source offsets',()=>{
  const assets=[still,video,video2];
  const candidates=chooseMockRanges({assets});
  assert.equal(candidates[0].from,3.4);
  assert.equal(candidates[1].from,2.4);
  const result=makeMockPlan({settings,assets,candidates});
  const placements=result.operations.slice(1).map(o=>o.clip);
  assert.equal(placements[1].offset,3.4);
  assert.equal(placements[2].offset,2.4);
  assert.equal(Math.max(...placements.map(c=>c.start+c.duration)),15);
  for (let i=1;i<placements.length;i++) assert.ok(Math.abs(placements[i-1].start+placements[i-1].duration-placements[i].start)<1e-8);
});
test('blocks non-existent sources, cut dialogue, false captions and invalid keyframes',()=>{
  const evidence=new Map([[video.id,{...video,transcript:[{start:2.5,end:3.5,text:'actual speech'}]}]]);
  const verify=(clips,operations=plan.operations)=>verifyDraft({...base,clips},{operations},base,{...settings,target:null},evidence,limits,[]);
  verify([clip]);
  assert.throws(()=>verify([{...clip,asset:'imagined'}]),/素材清单/);
  assert.throws(()=>verify([{...clip,offset:3}]),/切进对白/);
  assert.throws(()=>verify([{...clip,caption:true}]),/真实转录/);
  assert.throws(()=>verify([clip],[...plan.operations,{op:'keyframes',id:'c',property:'opacity',frames:[{t:5,v:1}]}]),/范围/);
  assert.deepEqual(factualCaptions({...base,clips:[clip]},evidence),[{title:'actual speech',start:.5,duration:1}]);
  assert.deepEqual(factualCaptions({...base,clips:[{...clip,volume:0}]},evidence),[]);
});

test('rejects an accidental visual gap and one continuous excerpt from a long source',()=>{
  const assets=new Map([[video.id,{...video,duration:36,shots:[0,8,16,24].map(from=>({from,to:from+8}))}]]);
  const verify=(clips, brief='')=>verifyDraft({...base,clips},plan,base,{...settings,target:12},assets,limits,[],brief);
  const make=(n,start,offset,duration=4)=>({...clip,id:'shot-'+n,start,offset,duration});
  assert.throws(()=>verify([make(0,0,2,12)]),/至少选三个镜头/);
  assert.throws(()=>verify([make(0,0,2),make(1,5,9,3),make(2,8,25)]),/意外空档/);
  verify([make(0,0,2),make(1,4,9),make(2,8,25)]);
  verify([make(0,0,2,12)],'连续截取十二秒');
});
