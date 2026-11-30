import test from 'node:test';
import assert from 'node:assert/strict';
import {briefTitle,designFilm,filmStyle} from '../film-design.js';

const assets=new Map([['arc',{kind:'video',width:1920,height:1080,duration:28}]]);
const draft={version:1,name:'ARC',preset:'wide720',clips:[0,3,6,9,12].map((start,i)=>({
  kind:'video',id:'shot-'+i,asset:'arc',start,duration:3,offset:i*4,x:0,y:0,scale:1,layer:0
}))};
const createScene=(title,start,duration,extra)=>({kind:'scene',title,start,duration,...extra});

test('routes a one-line visual brief and honors preserved layout',()=>{
  assert.equal(filmStyle('auto','剪成苹果风格宣传片，片名「ARC」'), 'launch');
  assert.equal(filmStyle('auto','保留原片版式，苹果风格'), 'source');
  assert.equal(filmStyle('auto','软件操作演示'), 'screen');
  assert.equal(filmStyle('auto','日常人像'), 'editorial');
  assert.equal(briefTitle('苹果产品片，片名「ARC」'),'ARC');
});
test('builds editable opening, proof and closing compositions without moving cuts or source offsets',()=>{
  const result=designFilm(draft,{style:'auto',brief:'苹果产品片，片名「ARC」',assets,createScene});
  assert.ok(result.applied);
  const media=result.draft.clips.filter(c=>c.kind==='video');
  assert.equal(media.length,5);
  assert.deepEqual(media.map(({start,offset,duration})=>[start,offset,duration]),draft.clips.map(({start,offset,duration})=>[start,offset,duration]));
  assert.ok(media[0].x>0 && media[0].scale<.7 && media[1].scale===1 && media[4].x===0 && media[4].y<0);
  assert.ok(result.draft.clips.some(c=>c.title==='设计 · 落版'));
  assert.equal(draft.clips.length,5);
  assert.equal(draft.clips[0].x,0);
});
test('avoids adding duplicate titles and preserves unstyled or edited projects',()=>{
  const noTitle=designFilm(draft,{style:'launch',brief:'不要加字，片名「ARC」',assets,createScene});
  assert.ok(noTitle.applied);
  assert.equal(noTitle.draft.clips.filter(c=>c.scene?.some(o=>o.type==='text')).length,0);
  assert.equal(designFilm(draft,{style:'source',assets,createScene}).draft,draft);
  assert.equal(designFilm(draft,{style:'launch',brief:'片名「ARC」',assets,createScene,mode:'revise'}).draft,draft);
});

test('a single photo gets two brief title beats and one safe, continuous media layer',()=>{
  const still={...draft,preset:'tall1080',clips:[{...draft.clips[0],kind:'image',duration:12,layer:-100}]};
  const result=designFilm(still,{style:'editorial',brief:'片名「日常入镜」，结尾写「下一次见」',assets,createScene});
  assert.ok(result.applied);
  const media=result.draft.clips.find(c=>c.kind==='image');
  const matte=result.draft.clips.find(c=>c.title==='版式 · 图文舞台');
  assert.ok(matte.layer<media.layer);
  assert.equal(media.duration,12);
  assert.ok(media.keyframes.scale.length>=4);
  assert.equal(result.draft.clips.at(-1).scene[0].text,'下一次见');
  assert.ok(result.draft.clips.at(-1).duration<3);
});

test('gallery and poster move the image and title into different safe zones',()=>{
  const assemble=style=>designFilm(draft,{style,brief:'片名「ARC」',assets,createScene}).draft;
  const gallery=assemble('gallery'),poster=assemble('poster');
  assert.equal(gallery.clips[0].x,0);
  assert.ok(gallery.clips[0].y>0);
  assert.ok(poster.clips[0].x<0);
  const title=p=>p.clips.find(c=>c.title==='设计 · 片头').scene[0];
  assert.equal(title(gallery).align,'center');
  assert.equal(title(poster).align,'left');
  assert.ok(title(poster).x>100);
});
