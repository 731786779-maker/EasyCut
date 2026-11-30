import test from 'node:test';
import assert from 'node:assert/strict';
import '../text-ink.js';
const {chooseInk,luminance,ratio}=globalThis.FrameDeskInk;
test('white on white and dark on dark get readable ink with no added plate',()=>{
  for(const [text,bg] of [['#ffffff','#ffffff'],['#181818','#111111']]){
    const backdrop=luminance(bg);
    const result=chooseInk(text,Array(70).fill(backdrop));
    assert.notEqual(result.ink,text);
    assert.equal(result.plate,null);
    assert.ok(ratio(luminance(result.ink),backdrop)>=4.5);
  }
});
test('high-contrast brand ink is preserved, mixed backgrounds get a single plate',()=>{
  assert.deepEqual(chooseInk('#203a31',Array(30).fill(luminance('#f6f4ed'))),{ink:'#203a31',plate:null});
  const result=chooseInk('#ffffff',Array(25).fill(0).concat(Array(25).fill(1)),true);
  assert.ok(result.plate);
  assert.ok(ratio(luminance(result.ink),luminance(result.plate))>=4.5);
});
