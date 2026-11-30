import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const fixtures = resolve(process.argv[2] || './fixtures');
const scratch = await mkdtemp(join(tmpdir(),'framedesk-browser-'));
const browser = spawn(chrome,[
  '--headless=new','--disable-background-networking','--no-first-run','--no-default-browser-check',
  '--remote-debugging-pipe','--window-size=1280,960','--user-data-dir='+join(scratch,'profile'),'about:blank'
],{stdio:['ignore','ignore','pipe','pipe','pipe']});
browser.stderr.on('data',()=>{});
let next=0, buffer='';
const pending=new Map(), exceptions=[];
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data', chunk=>{
  buffer+=chunk;
  let end;
  while ((end=buffer.indexOf('\0'))>=0){
    const message=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
    if(message.id && pending.has(message.id)){
      const {resolve,reject,timer}=pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if(message.method==='Runtime.exceptionThrown') {
      exceptions.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    }
  }
});
function command(method,params={},sessionId){
  return new Promise((resolve,reject)=>{
    const id=++next;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error('Browser timeout: '+method));},15000);
    pending.set(id,{resolve,reject,timer});
    browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
}
browser.on('exit',(code,signal)=>{
  for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(new Error('Browser exited: '+code+' / '+signal));}
  pending.clear();
});
async function poll(fn,label,timeout=22000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    const result=await fn();
    if(result)return result;
    await wait(110);
  }
  throw new Error('Timed out: '+label);
}
try {
  const {targetInfos}=await command('Target.getTargets');
  const {sessionId}=await command('Target.attachToTarget',{targetId:targetInfos.find(t=>t.type==='page').targetId,flatten:true});
  const c=(method,params)=>command(method,params,sessionId);
  await c('Page.enable');
  await c('Runtime.enable');
  await command('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:scratch});
  await c('Page.navigate',{url:process.env.TEST_URL || 'http://127.0.0.1:8787'});
  const evaluate=async expression=>{
    const result=await c('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  await poll(()=>evaluate("Boolean(document.querySelector('#autoGenerate')?.onclick)"),'app loaded');
  await evaluate("byId('autoStyle').value='source';byId('autoStyle').dispatchEvent(new Event('change'));void 0");
  const upload=async (selector,files)=>{
    const {root:{nodeId}}=await c('DOM.getDocument');
    const node=await c('DOM.querySelector',{nodeId,selector});
    await c('DOM.setFileInputFiles',{nodeId:node.nodeId,files});
  };
  const state=()=>evaluate(`({
    count:project.clips.length,preset:canvasPreset(),end:end(),playing,time,
    assetCount:[...assets.values()].filter(a=>a.kind!=='art').length,
    offsets:project.clips.filter(c=>c.kind==='video').map(c=>c.offset),
    open:!byId('autoDraft').hidden,status:byId('autoStatus').textContent,engine:byId('status').textContent
  })`);
  const click=id=>evaluate(`byId(${JSON.stringify(id)}).click(); void 0;`);
  const brief=text=>evaluate(`byId('autoBrief').value=${JSON.stringify(text)};
    byId('autoBrief').dispatchEvent(new Event('input',{bubbles:true}));void 0;`);
  const checkStatus=str=>poll(async()=>(await state()).status.includes(str),str);
  assert.equal((await state()).count,0);
  await upload('#mediaInput',['still-a.png','clip-a.webm','still-b.png','clip-b.webm','tone.wav'].map(file=>join(fixtures,file)));
  await poll(async()=>(await state()).assetCount===5,'fixture imports');
  await upload('#mediaInput',[join(fixtures,'broken.png')]);
  await poll(async()=>(await state()).engine.includes('无法读取素材'),'broken asset reported');
  assert.equal((await state()).assetCount,5);
  await brief('把这些素材剪成 15 秒、9:16 的短片，保留清晰画面。');
  assert.deepEqual(await evaluate("[byId('autoDuration').value,byId('autoPreset').value]"),['15','tall1080']);
  await click('autoGenerate');
  try {await poll(async()=>(await state()).open,'rough cut');}
  catch(error) {throw new Error(error.message+' · '+JSON.stringify(await state())+' · '+exceptions.join(' / '));}
  const draft=await state();
  assert.equal(draft.preset,'tall1080');
  assert.equal(draft.end,15);
  assert.equal(draft.offsets.length,2);
  assert.ok(draft.offsets.every(offset=>offset>0),'selects by timestamp evidence');
  const expected=await evaluate("project.clips.find(c=>c.kind==='video').start");
  await evaluate(`seek(${expected+.4});void 0`);
  await poll(()=>evaluate("[...players.values()].some(p=>p.media.readyState>=2)"),'video decoded');
  await click('play');
  await poll(async()=>(await state()).time>expected+.5,'shared player advances');
  await click('play');
  await evaluate("choose(project.clips[0].id);void 0");
  const renamed=await evaluate(`(() => {const field=document.querySelector('#properties textarea');field.value='Edited shot';
    field.dispatchEvent(new Event('change',{bubbles:true}));return project.clips[0].title;})()`);
  assert.equal(renamed,'Edited shot');
  await click('undo');
  assert.notEqual(await evaluate('project.clips[0].title'),'Edited shot');

  await c('Emulation.setDeviceMetricsOverride',{width:1280,height:960,deviceScaleFactor:1,mobile:false});
  const {data}=await c('Page.captureScreenshot',{format:'png'});
  await writeFile(join(scratch,'verified.png'),Buffer.from(data,'base64'));

  await click('autoAdopt');
  assert.equal((await state()).open,false);
  await click('saveProject');
  const file=await poll(async()=> (await readdir(scratch)).find(n=>n.endsWith('.json')),'project download');
  const saved=JSON.parse(await readFile(join(scratch,file),'utf8'));
  assert.equal(saved.version,1);
  assert.equal(saved.preset,'tall1080');
  assert.equal(saved.assets.length,5);
  assert.ok(saved.assets.every(a=>a.data.startsWith('data:')));
  if (process.env.TEST_EXPORT==='1'){
    await click('export');
    await poll(()=>evaluate("!byId('exportSave').hidden"),'video export',30000);
    await click('exportSave');
    const name=await poll(async()=>(await readdir(scratch)).find(n=>/\.(webm|mp4)$/i.test(n)),'video download');
    const bytes=await readFile(join(scratch,name));
    assert.ok(bytes.length>5000);
    assert.ok(bytes.subarray(0,4).toString('hex')==='1a45dfa3'||bytes.subarray(4,8).toString()==='ftyp');
    console.log('PASS real browser video export:',name);
  }
  await click('undo');
  assert.equal((await state()).count,0);
  await upload('#projectInput',[join(scratch,file)]);
  await poll(async()=>(await state()).engine.includes('已打开'),'project reopened');
  assert.equal((await state()).end,15);
  assert.equal((await state()).count,draft.count);

  await brief('把开头缩短两秒');
  await click('autoGenerate');
  await poll(async()=>(await state()).open,'prompt revision');
  assert.equal(await evaluate('project.clips[0].duration'),Number((saved.clips[0].duration-2).toFixed(2)));
  await click('autoDiscard');
  assert.equal(await evaluate('project.clips[0].duration'),saved.clips[0].duration);
  await brief('保持 15 秒 9:16，再检查一次画面。');

  async function inject(asset,duration,status=200){
    await evaluate(`(() => {const saved=window.fetch;window.resetFetch=()=>{window.fetch=saved;};
    const id=${JSON.stringify(asset)} || [...assets.values()].find(a=>a.kind==='video').id;
    const value=${status}===200?{plan:JSON.stringify({version:1,operations:[
      {op:'add',clip:{id:'invalid',kind:'video',title:'invalid',asset:id,start:1,duration:${duration}}}
    ]})}:{error:'测试上游失败'};
    window.fetch=(path,options)=>path==='/api/plan'?Promise.resolve(new Response(JSON.stringify(value),
      {status:${status},headers:{'Content-Type':'application/json'}})):saved(path,options);})()`);
    await click('autoGenerate');
  }
  for(const [asset,duration] of [['unknown',1],[null,100]]){
    await inject(asset,duration);
    await checkStatus('无法生成有效草稿');
    assert.equal((await state()).count,draft.count);
    assert.equal((await state()).open,false);
    await evaluate('resetFetch();void 0');
  }
  await inject(null,1,502);
  await checkStatus('测试上游失败');
  assert.equal((await state()).count,draft.count);
  await evaluate('resetFetch();void 0');

  await evaluate("(() => { const old=window.fetch;window.resetFetch=()=>{window.fetch=old;}; window.fetch=async(p,o)=>{if(p==='/api/plan')await new Promise(r=>setTimeout(r,800));return old(p,o);}; })()");
  await click('autoGenerate');
  await checkStatus('正在编排时间线');
  await evaluate("byId('name').value='同步编辑';byId('name').dispatchEvent(new Event('change'));void 0");
  await checkStatus('已丢弃这次生成结果');
  assert.equal(await evaluate('project.name'),'同步编辑');
  await evaluate('resetFetch();void 0');

  await click('autoGenerate');
  await click('autoCancel');
  await checkStatus('已取消生成');
  assert.equal((await state()).count,draft.count);
  const minimalOld = {...saved,preset:undefined,clips:saved.clips.map(({id,kind,title,asset,start,duration,offset})=>({id,kind,title,asset,start,duration,offset}))};
  await writeFile(join(scratch,'legacy-v1.json'),JSON.stringify(minimalOld));
  await upload('#projectInput',[join(scratch,'legacy-v1.json')]);
  await poll(async()=>(await state()).preset==='wide720','legacy v1 opened with defaults');
  assert.deepEqual(await evaluate("project.clips.map(c=>c.asset).filter(Boolean)"),minimalOld.clips.map(c=>c.asset).filter(Boolean));
  assert.deepEqual(exceptions,[]);
  console.log('PASS Chrome: timed media, playback, draft editing, adoption / undo, save and reopen, invalid ID / range, provider failure, cancel');
  console.log('Artifacts: '+scratch);
} finally {
  browser.kill();
  if(browser.exitCode===null && browser.signalCode===null) await once(browser,'exit');
}
