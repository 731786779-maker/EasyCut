import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {askSubscription} from '../subscription.mjs';

const fake=`#!/usr/bin/env node
const fs=require('node:fs');
const a=process.argv.slice(2);
const expected='{"version":1,"operations":[{"op":"project","name":"Fixture"}]}';
if(a[0]==='login') {
  console.log('Logged in using ChatGPT');
} else if(a.includes('exec')) {
  if(process.env.FRAMEDESK_API_KEY || !a.includes('read-only') || !a.includes('--ephemeral')) process.exit(2);
  const at=a.indexOf('--output-last-message');
  const image=a[a.indexOf('--image')+1];
  if(!fs.readFileSync(image).length)process.exit(3);
  let text='';process.stdin.on('data',c=>{text+=c;});
  process.stdin.on('end',()=>{if(!text.includes('Return this edit plan'))process.exit(4);
    fs.writeFileSync(a[at+1],JSON.stringify({payload:expected}));});
} else {
  let text=''; process.stdin.on('data',c=>{text+=c;});
  process.stdin.on('end',()=>{
    const message=JSON.parse(text);
    if(!a.includes('--no-session-persistence') || a[a.indexOf('--tools')+1]!=='')process.exit(5);
    if(message.message.content[1]?.source?.media_type!=='image/jpeg')process.exit(6);
    console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify({payload:expected})}));
  });
}
`;
const payload={brief:'synthetic',assets:[{id:'test',kind:'image',frames:[{
  at:0,pass:'thumbnail',image:'data:image/jpeg;base64,/9j/'
}]}]};
test('subscription adapters pass local vision references and return the scoped plan without API keys',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'framedesk-fixture-'));
  try {
    const executable=join(dir,'test-cli');
    await writeFile(executable,fake,{mode:0o700});
    const program={executable,label:'Fixture'};
    const result=await Promise.all(['codex','workbuddy'].map(name=>askSubscription(name,program,payload,'Return this edit plan.',AbortSignal.timeout(9000))));
    for(const reply of result)assert.equal(JSON.parse(reply).operations[0].name,'Fixture');
  } finally {await rm(dir,{force:true,recursive:true});}
});
