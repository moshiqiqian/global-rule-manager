import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fixture} from '../support/fixture.mjs';
import {hash,set} from '../../scripts/engine/core.mjs';
import {init} from '../../scripts/init-session.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {readServer} from '../../scripts/server/server-worker.mjs';
import {buildProgram} from '../../scripts/server/server.mjs';
import {readHostedSessions} from '../../scripts/server/hosted-worker.mjs';
import {mergeHosted} from '../../scripts/server/hosted-dialogue.mjs';
import {learnUserMessage} from '../../scripts/engine/experience.mjs';
import {walkRecords} from '../../scripts/memory/record-stream.mjs';
import {extract} from '../../scripts/engine/policy.mjs';

const session='00000000-0000-4000-8000-000000000005';
const other='00000000-0000-4000-8000-000000000006';
const message=(content,more={})=>JSON.stringify({sessionId:session,timestamp:'2026-12-25T01:00:00.000Z',
  type:'user',message:{role:'user',content},...more})+'\n';
function environment(t,platform='claude'){
  const f=fixture(t),{ctx,put,cwd,home}=f;
  ctx.synthetic=path.join(fs.realpathSync(home),'remote');
  const root=ctx.synthetic,folder='.claude/projects/-home-demo'+(platform==='feishu'?'-feishu-chat/':'/');
  const file=put('synthetic',folder+session+'.jsonl',message('以后使用中文回复。')+
    message('以后使用英文回复。',{sessionId:other})+message('以后使用英文回复。',{isMeta:true})+
    message('以后使用英文回复。',{isSidechain:true})+message('以后使用英文回复。',{type:'assistant'})+
    message([{type:'tool_result',content:'以后使用英文回复。'}])+message('我的密码是SENSITIVE_TEXT'));
  const foreign=put('synthetic',folder+other+'.jsonl',message('以后使用英文回复。',{sessionId:other}));
  set(ctx,'global/server.json',{schema:1,enabled:true,alias:'demo-server',transport:'ssh'});
  set(ctx,'global/dialogue.json',{schema:1,enabled:true});
  const requests=[],results=[],opened=[];
  const b=init(ctx,{session,platform,cwd});
  const readers={fs:{...fs,openSync:(file,...args)=>{opened.push(file);return fs.openSync(file,...args);}},path,root,hash,learnUserMessage,walkRecords};
  const remote=job=>{
    requests.push(structuredClone(job));
    const data=readServer({fs,path,root,hash,extract},job);
    if(job.hosted){
      data.hosted=readHostedSessions(readers,job.hosted,Date.now()+5000);
      results.push(structuredClone(data.hosted[0]));
    }
    return data;
  };
  ctx.serverTransport=remote;
  const run=(args={})=>scan(ctx,{dialogues:true,...args});
  return {...f,b,file,foreign,requests,results,opened,run,remote};
}

for(const platform of ['claude','feishu'])test(platform+' 需逐个选定绑定，默认不读其他会话，增量只回传归纳编号',t=>{
  const {ctx,requests,results,opened,b,run,read,scanText,file,foreign}=environment(t,platform);
  run();assert(!requests.at(-1).hosted);
  run({platform,session:other});assert(!requests.at(-1).hosted);
  assert.equal(opened.length,0);
  const first=run({platform,session});
  assert.equal(first.dialogue.signals,1);assert.equal(first.dialogue.unavailable,0);
  assert.deepEqual(requests.at(-1).hosted,[{platform,key:b.key,quote:false}]);
  assert.equal(read('memory/index.json').items[0].fact,'language zh');
  assert.equal(results.at(-1).status,'ok');
  assert.deepEqual(opened,[file]);
  assert.equal(run().dialogue.bytes,0);assert.equal(results.at(-1).status,'same');
  fs.appendFileSync(file,message([{type:'text',text:'以后核对表格时，先对照原表，再核对行数。'}]));
  scan(ctx);assert(!requests.at(-1).hosted);assert.deepEqual(opened,[file]);
  const next=run();assert.equal(next.dialogue.newUserRecords,1);assert.equal(next.dialogue.signals,2);
  assert(!opened.includes(foreign));assert(!JSON.stringify(requests).includes('language zh'));
  assert(!JSON.stringify(requests).includes(session));assert(!JSON.stringify(results).includes(session));
  assert.doesNotMatch(JSON.stringify(results)+scanText(),/SENSITIVE_TEXT|以后使用中文回复|以后核对表格时/);
  const program=buildProgram(requests.at(-1));
  const result=spawnSync(process.execPath,['--input-type=module','--check'],{encoding:'utf8',input:program,windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  assert(!program.includes(session));assert(!program.includes('SENSITIVE_TEXT'));
});
test('服务器异常消息字段不能进入持久状态，文件替换后不重复采信上次结论',t=>{
  const {ctx,run,results,b,read,remote,file,scanText}=environment(t);
  run({platform:'claude',session});
  const first=read('state/dialogue/'+b.key+'.json');
  const row=results[0];
  for(const data of [{...row,tailKey:'SECRET'},{...row,stamp:'123/4/SECRET'},
    {...row,facts:[{...row.facts[0],fact:'flow table SECRET'}]},{...row,facts:[{...row.facts[0],line:row.lines+1}]},
    {...row,facts:[{...row.facts[0],type:['verified']}]},{...row,key:'not-this-session'}]){
    assert.throws(()=>mergeHosted(data,null,b));
  }
  ctx.serverTransport=job=>{const data=remote(job);data.hosted[0]={key:b.key,status:'blocked'};return data;};
  assert.equal(run().dialogue.unavailable,1);
  assert.deepEqual(first,read('state/dialogue/'+b.key+'.json'));
  ctx.serverTransport=remote;
  fs.writeFileSync(file,message('以后使用英文回复。'));
  const replaced=run();assert.equal(replaced.dialogue.signals,1);
  assert.equal(read('memory/index.json').items[0].fact,'language en');
  assert(!scanText().includes('SECRET'));
});
