import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStoryboard,compareStoryboard} from '../storyboard.js';
import {makeMockStoryboard} from '../mock.mjs';

const shot={asset:'source',start:0,duration:3,offset:2,evidenceAt:3,purpose:'开场',
  visual:'主体全景',copy:'',transition:'直切',sound:'原声',evidence:'3 秒画面'};
const source={id:'source',title:'测试片段',duration:8,kind:'video',frames:[{at:3}]};
const settings={mode:'new',target:3};
const candidates=[{asset:'source',from:2,to:5}];
const context={settings,candidates,timeline:[],evidence:new Map([['source',source]])};
const reply=next=>({storyboard:{story:'开场到收尾',pace:'给主体三秒',shots:[next]}});

test('validates storyboard against source duration, evidence and continuous runtime',()=>{
  const valid=checkStoryboard(reply(shot),context);
  assert.equal(valid.shots[0].offset,2);
  assert.throws(()=>checkStoryboard(reply({...shot,asset:'absent'}),context),/不在素材库/);
  assert.throws(()=>checkStoryboard(reply({...shot,offset:7}),context),/超出/);
  assert.throws(()=>checkStoryboard(reply({...shot,evidenceAt:1}),context),/时间证据/);
  assert.throws(()=>checkStoryboard(reply({...shot,start:.4}),context),/空档/);
});

test('checks that editing operations actually realize the approved cuts',()=>{
  const valid=checkStoryboard(reply(shot),context);
  const clip={id:'cut',asset:'source',kind:'video',start:0,offset:2,duration:3};
  assert.doesNotThrow(()=>compareStoryboard(valid,{clips:[clip]},'new'));
  assert.throws(()=>compareStoryboard(valid,{clips:[{...clip,offset:2.5}]},'new'),/素材或时间/);
  assert.throws(()=>compareStoryboard(valid,{clips:[clip,{...clip,id:'extra',start:3}]},'new'),/未经过分镜校验/);
});

test('mock script reports a missing requested source before trying a replacement',()=>{
  const request={settings:{...settings,preset:'wide720'},candidates,timeline:[],assets:[source],
    brief:'使用素材「缺失特写」，没有时用其他镜头。'};
  assert.match(makeMockStoryboard(request).missing[0],/缺失特写/);
  const revised=makeMockStoryboard({...request,repair:{error:'缺失特写'}});
  assert.match(revised.storyboard.changes[0],/重写/);
  assert.equal(checkStoryboard(revised,context).shots[0].asset,'source');
});
