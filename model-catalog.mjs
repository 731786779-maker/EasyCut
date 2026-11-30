import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline';

const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
const efforts=['minimal','low','medium','high','xhigh','max','ultra'];
export function sanitizeModelId(value){return typeof value==='string'&&idPattern.test(value)?value:null;}

export function normalizeCodexModels(data){
  const seen=new Set();
  return (Array.isArray(data)?data:[]).flatMap(item=>{
    const id=sanitizeModelId(item?.model??item?.id);
    const input=item?.inputModalities;
    if(!id||item.hidden||seen.has(id)||(Array.isArray(input)&&!input.includes('image')))return [];
    seen.add(id);
    return [{id,label:String(item.displayName||id).slice(0,90),
      description:String(item.description||'').slice(0,180),isDefault:item.isDefault===true,
      efforts:[...new Set((item.supportedReasoningEfforts??[]).map(e=>e.reasoningEffort).filter(e=>efforts.includes(e)))],
      defaultEffort:efforts.includes(item.defaultReasoningEffort)?item.defaultReasoningEffort:null}];
  }).slice(0,100);
}
function readPage(executable,env){
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,['app-server','--stdio','-c','model_provider="openai"','--disable','apps'],
      {cwd:tmpdir(),env,stdio:['pipe','pipe','ignore'],windowsHide:true});
    const lines=createInterface({input:child.stdout});
    let finished=false;
    const timer=setTimeout(()=>finish(new Error('catalog timeout')),18000);
    const collected=[];
    let nextId=2;
    function finish(error,results){
      if(finished)return;
      finished=true;clearTimeout(timer);lines.close();child.kill();
      if(error)reject(error);else resolve(results);
    }
    function send(message){child.stdin.write(JSON.stringify(message)+'\n');}
    child.stdin.on('error',error=>finish(error));
    child.on('error',error=>finish(error));
    child.on('exit',()=>finish(new Error('catalog process closed')));
    lines.on('line',line=>{
      try{
        const message=JSON.parse(line);
        if(!message.id)return;
        if(message.error)return finish(new Error('catalog query was rejected'));
        if(message.id===1){
          send({method:'initialized'});
          send({id:nextId,method:'model/list',params:{includeHidden:false,limit:50,modelProvider:'openai'}});
        }else if(message.id===nextId){
          if(!Array.isArray(message.result?.data)) return finish(new Error('invalid catalog'));
          collected.push(...message.result.data);
          const cursor=message.result.nextCursor;
          if(cursor&&collected.length<100&&nextId<5){
            nextId++;
            send({id:nextId,method:'model/list',params:{includeHidden:false,limit:50,modelProvider:'openai',cursor}});
          } else finish(null,collected);
        }
      }catch(error){finish(error);}
    });
    send({id:1,method:'initialize',params:{clientInfo:{name:'framedesk',title:'FrameDesk',version:'1.3.0'}}});
  });
}

const cache=new Map();
export async function getCatalog(provider,program,env,refresh=false){
  if(provider==='workbuddy')return {source:'configured',models:program.models??[]};
  if(!program)return {source:'unavailable',models:[]};
  const key=program.executable;
  let entry=cache.get(key);
  if(entry?.pending)return entry.pending;
  if(!refresh && entry?.value && Date.now()<entry.expires)return entry.value;
  const pending=(async()=>{
    try{
      const models=normalizeCodexModels(await readPage(program.executable,env));
      const value={source:'codex-catalog',models};
      cache.set(key,{value,expires:Date.now()+5*60_000});
      return value;
    }catch{
      if(entry?.value?.models.length){
        const value={...entry.value,source:'codex-cache'};
        cache.set(key,{value,expires:Date.now()+30_000});
        return value;
      }
      const value={source:'unavailable',models:[]};
      cache.set(key,{value,expires:Date.now()+20_000});
      return value;
    }
  })();
  cache.set(key,{pending});
  return pending;
}
export function configuredModels(ids){
  return [...new Set(ids.split(',').map(model=>sanitizeModelId(model.trim())).filter(Boolean))]
    .slice(0,30).map(id=>({id,label:id,description:'由本机设置提供。是否可用以客户端实际返回为准。',efforts:[]}));
}
