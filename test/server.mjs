import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const upstreamCalls=[];
const upstream=createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const input=Buffer.concat(chunks);
  if (req.headers.authorization!=='Bearer fixture-key') {
    res.writeHead(401).end();
    return;
  }
  if (req.url==='/v1/audio/transcriptions'){
    const multipart=input.toString('latin1');
    assert.ok(multipart.includes('verbose_json')&&multipart.includes('timestamp_granularities[]')&&multipart.includes('RIFF'));
    upstreamCalls.push({route:'asr'});
    res.end(JSON.stringify({segments:[{start:1,end:2,text:' real transcript '}]}));
    return;
  }
  const data=JSON.parse(input);
  const request=JSON.parse(data.messages[1].content[0].text);
  assert.equal(data.model,'fixture-model');
  assert.equal(data.response_format.type,'json_object');
  assert.equal(Object.hasOwn(request.assets[0],'data'),false);
  assert.equal(Object.hasOwn(request.assets[0].frames[0],'image'),false);
  assert.deepEqual(data.messages[1].content.slice(1).map(part=>part.type),['text','image_url']);
  assert.match(data.messages[1].content[1].text,/2s/);
  upstreamCalls.push({route:'planner',request});
  if(request.brief==='provider fails') {
    res.writeHead(429).end();
    return;
  }
  const result=data.messages[0].content.includes('最多 12 个')
    ? {candidates:[{asset:'vid',from:1,to:3,reason:'evidence'},{asset:'bogus',from:0,to:9}]}
    : {version:1,operations:[{op:'project',name:'fixture'}]};
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(result)}}]}));
});
upstream.listen(0,'127.0.0.1');
await once(upstream,'listening');
const endpoint='http://127.0.0.1:'+upstream.address().port+'/v1';
const server=fileURLToPath(new URL('../server.mjs',import.meta.url));
async function withApp(config,run){
  const child=spawn(process.execPath,[server],{env:{PATH:process.env.PATH,NODE_ENV:'test',PORT:'0',...config},stdio:['ignore','pipe','inherit']});
  try {
    const [output]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(([code])=>{throw new Error('Server exited: '+code);})]);
    const url=output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    await run(url);
  } finally {
    if(child.exitCode===null){child.kill();await once(child,'exit');}
  }
}
const payload={brief:'fixture',settings:{mode:'new',preset:'tall1080',target:3},
  assets:[{id:'vid',kind:'video',duration:8,frames:[{at:2,pass:'coarse',image:'data:image/jpeg;base64,/9j/'}]}],timeline:[]};
const input=(url,route,data=payload,origin=url)=>fetch(url+'/api/'+route,{
  method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(data)
});
try {
  await withApp({},async url=>{
    assert.equal((await (await fetch(url+'/api/status')).json()).mode,'unconfigured');
    assert.equal((await input(url,'plan')).status,503);
    assert.equal((await input(url,'plan',payload,'http://somewhere.invalid')).status,403);
  });
  await withApp({FRAMEDESK_MODEL_URL:endpoint,FRAMEDESK_MODEL:'fixture-model',
    FRAMEDESK_API_KEY:'fixture-key',FRAMEDESK_ASR_MODEL:'fixture-asr'},async url=>{
    assert.equal((await (await fetch(url+'/api/status')).json()).transcription,true);
    const ranges=await (await input(url,'ranges')).json();
    assert.deepEqual(ranges.candidates,[{asset:'vid',from:1,to:3,reason:'evidence'}]);
    const response=await input(url,'plan',{...payload,candidates:ranges.candidates,
      assets:[{...payload.assets[0],frames:[{...payload.assets[0].frames[0],pass:'refined'}]}]});
    assert.deepEqual(JSON.parse((await response.json()).plan).operations,[{op:'project',name:'fixture'}]);
    assert.equal(upstreamCalls[1].request.assets[0].frames[0].pass,'refined');
    assert.equal((await input(url,'plan',{...payload,brief:'provider fails'})).status,502);
    const wav='data:audio/wav;base64,'+Buffer.from('RIFFtestWAVE').toString('base64');
    assert.equal((await input(url,'transcribe',{audio:wav,consent:false})).status,400);
    const speech=await (await input(url,'transcribe',{audio:wav,consent:true})).json();
    assert.deepEqual(speech.segments,[{start:1,end:2,text:'real transcript'}]);
  });
  console.log('PASS local provider fixture: unconfigured, request origin, vision frames + timestamps, range filtering, provider error, audio consent and timed ASR response');
} finally {
  upstream.close();
}
