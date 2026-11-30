import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzePixels,findShots,shortlist,sampleMoments,visualDistance} from '../shots.js';

function picture(at,scene) {
  const bytes=new Uint8Array(32*18*4);
  for(let i=0;i<32*18;i++){
    const x=i%32,y=Math.floor(i/32);
    const value=scene===0?0:scene===1?(x>16?220:34):scene===2?(y>9?200:46):(x>y?42:215);
    bytes.set([value,value,value,255],i*4);
  }
  return analyzePixels(bytes,at);
}

test('scene scan removes black opening and repeated pictures and preserves source positions',()=>{
  const shots=findShots(Array.from({length:20},(_,i)=>picture(i*.5+.25,[0,1,2,3,1][Math.floor(i/4)])),10);
  assert.deepEqual(shots.map(({from,to})=>[from,to]),[[2,4],[4,6],[6,8],[8,10]]);
  assert.deepEqual(shortlist(shots).map(({from})=>from),[2,4,6]);
  assert.deepEqual(visualDistance(picture(0,1),picture(1,1)),0);
  assert.ok(visualDistance(picture(0,1),picture(1,2))>.15);
});
test('sample plan covers the source and respects decode budget',()=>{
  const sample=sampleMoments(60,96);
  assert.equal(sample.length,96);
  assert.ok(sample[0]<.5 && sample.at(-1)>59.5&&sample.at(-1)<60);
});
