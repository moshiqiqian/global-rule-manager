import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fixture} from '../support/fixture.mjs';
import {hash,idFor,set,get} from '../../scripts/engine/core.mjs';
import {init} from '../../scripts/init-session.mjs';
import {catalog} from '../../scripts/catalog/catalog.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {discoverClaude,normalizeClaudePin} from '../../scripts/server/hosted-projects.mjs';
import {hostedPlans,mergeHosted} from '../../scripts/server/hosted-dialogue.mjs';
import {claudeProject,inspectClaudeProjects,readHostedSessions} from '../../scripts/server/hosted-worker.mjs';
import {walkRecords} from '../../scripts/memory/record-stream.mjs';
import {learnUserMessage} from '../../scripts/engine/experience.mjs';
import {extract} from '../../scripts/engine/policy.mjs';
import {readServer} from '../../scripts/server/server-worker.mjs';
import {buildProgram,claudeProjectsProgram} from '../../scripts/server/server.mjs';

const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const key=i=>idFor('claude\0'+id(i));
const encode=e=>JSON.stringify(e)+'\n';
function lab(t){
  const f=fixture(t),{ctx,home,put}=f;
  ctx.synthetic=path.join(fs.realpathSync(home),'remote');
  const root=ctx.synthetic,base=path.join(root,'.claude','projects'),uid=fs.lstatSync(home).uid;
  fs.mkdirSync(base,{recursive:true});
  const cwd=p=>path.join(root,...claudeProject(p).parts);
  const putLog=(p,i,text)=>{
    fs.mkdirSync(cwd(p),{recursive:true});
    return put('synthetic','.claude/projects/'+claudeProject(p).slug+'/'+id(i)+'.jsonl',text);
  };
  const user=(p,i,text='以后默认使用中文回复。',more={})=>encode({sessionId:id(i),cwd:cwd(p),timestamp:'2026-12-25T03:00:00Z',
    type:'user',entrypoint:'orca',promptSource:'sdk',userType:'external',message:{role:'user',content:text},...more});
  const jobs=[],outputs=[],opened=[];
  const readers={fs:{...fs,openSync:(file,...args)=>{opened.push(file);return fs.openSync(file,...args);}},
    path,root,uid,hash,learnUserMessage,walkRecords};
  set(ctx,'global/server.json',{schema:1,enabled:true,transport:'ssh',alias:'demo-server'});
  set(ctx,'global/dialogue.json',{schema:1,enabled:true});
  ctx.claudeTransport=known=>inspectClaudeProjects(readers,Date.now()+6000,known);
  ctx.serverTransport=job=>{
    jobs.push(structuredClone(job));
    const result=readServer({fs,path,root,hash,extract},job);
    if(job.hosted)result.hosted=readHostedSessions(readers,job.hosted,Date.now()+6000);
    outputs.push(structuredClone(result));return result;
  };
  const bind=(p,i)=>init(ctx,{platform:'claude',session:id(i),
    scope:claudeProject(p).scope,cwd:p==='zonghe'?f.cwd:ctx.project});
  const save=entries=>set(ctx,'global/managed-sessions.json',{schema:1,entries});
  return {...f,root,base,uid,jobs,outputs,opened,putLog,user,bind,save,readers};
}

test('发现五个固定项目的主会话，同项目多会话独立，跳过空壳、工具、继承、自动调用和链接',t=>{
  const {ctx,putLog,user,opened,put,base}=lab(t);
  const profiles=['baojia','lunwen','demo','zonghe','home','baojia'];
  profiles.forEach((p,i)=>putLog(p,i,user(p,i,undefined,i===4?{entrypoint:'claude-vscode',origin:{kind:'human'}}:{})));
  const bad=[{isMeta:true},{isSidechain:true},{agentId:'hidden'},{toolUseResult:{}},{origin:{kind:'channel'}},
    {entrypoint:'sdk-cli'},{isInteractive:false},{promptSource:'scheduled'},{isCompactSummary:true},
    {type:'assistant'},{message:{role:'user',content:[{type:'tool_result',content:'无效'}]}}];
  putLog('home',100,bad.map(m=>user('home',100,undefined,m)).join(''));
  putLog('baojia',101,user('baojia',100)+user('zonghe',101)+user('baojia',101,'<command-name>工具</command-name>'));
  putLog('zonghe',102,'');
  const link=putLog('lunwen',103,user('lunwen',103));fs.linkSync(link,link+'.other');
  const foreign=put('synthetic','.claude/projects/-home-demo-feishu-chat/'+id(104)+'.jsonl',user('home',104));
  const agent=put('synthetic','.claude/projects/-home-demo/'+id(3)+'/subagents/'+id(105)+'.jsonl',user('home',105));
  putLog('demo',106,user('demo',106));putLog('baojia',106,user('baojia',106));
  const result=discoverClaude(ctx);
  assert.equal(result.entries.length,6);assert.equal(result.skipped,6);
  for(const [i,p] of profiles.entries()){
    const item=result.entries.find(x=>x.key===key(i));
    assert.deepEqual(item,{platform:'claude',key:key(i),scope:p==='baojia'?'quote':'general',
      label:({zonghe:'综合',baojia:'报价'})[p]||'其他',profile:p});
  }
  for(const file of [link,foreign,agent])assert(!opened.includes(file));
  assert(!JSON.stringify(result).includes(base));
  assert.doesNotMatch(JSON.stringify(result),/默认使用中文|00000000-0000|\.jsonl/);
});
test('已核验的项目只查路径及元数据，不重读首条消息。新增文件另验，缺失、链接和空壳不沿用',t=>{
  const {ctx,opened,putLog,user}=lab(t);
  const gone=putLog('baojia',1,user('baojia',1));
  const linked=putLog('lunwen',2,user('lunwen',2));
  putLog('demo',3,user('demo',3));
  const empty=putLog('home',4,user('home',4));
  const first=discoverClaude(ctx);assert.equal(first.entries.length,4);
  opened.length=0;
  const old=first.entries.map(pin=>({...pin,secret:'DO_NOT_TRANSMIT',id:id(3)}));
  const second=discoverClaude(ctx,old);
  assert.deepEqual(opened,[]);assert.deepEqual(second,first);
  assert.doesNotMatch(claudeProjectsProgram(old),/DO_NOT_TRANSMIT|00000000-0000/);
  fs.renameSync(gone,gone+'.paused');fs.linkSync(linked,linked+'.link');fs.truncateSync(empty,0);
  const added=putLog('zonghe',5,user('zonghe',5));
  const third=discoverClaude(ctx,first.entries);
  assert.deepEqual(opened,[added]);
  assert.deepEqual(third.entries.map(x=>x.key).sort(),[key(3),key(5)].sort());
  assert.throws(()=>discoverClaude(ctx,[{...first.entries[0],profile:'bad'}]));
});
test('固定项目在普通与报价区分别建立进度，跨范围不打开正文，身份与工作目录每条核验',t=>{
  const {ctx,putLog,user,bind,save,opened,jobs,outputs,read,scanText}=lab(t);
  const general=putLog('lunwen',1,user('lunwen',1));
  const quote=putLog('baojia',2,user('baojia',2,'以后做报价时，先核对表头，再按单号去重。')+
    user('home',2,'以后使用英文回复。')+user('baojia',2,'以后使用英文回复。',{entrypoint:'sdk-cli'}));
  const entries=discoverClaude(ctx).entries;
  bind('lunwen',1);bind('baojia',2);save(entries);
  opened.length=0;
  const first=scan(ctx,{dialogues:true});assert.equal(first.dialogue.registered,1);assert.equal(first.dialogue.signals,1);
  assert.equal(first.dialogue.unavailable,0);assert.deepEqual(opened,[general]);
  assert.deepEqual(jobs.at(-1).hosted,[{platform:'claude',key:key(1),quote:false,profile:'lunwen'}]);
  const opt={dialogues:true,quote:true,platform:'claude',session:id(2)};
  opened.length=0;
  const second=scan(ctx,opt);assert.equal(second.dialogue.unavailable,0);
  assert.equal(second.dialogue.registered,1);assert.equal(second.dialogue.newUserRecords,1);assert.equal(second.dialogue.signals,1);
  assert.deepEqual(opened,[quote]);assert.deepEqual(jobs.at(-1).hosted,[{platform:'claude',key:key(2),quote:true,profile:'baojia'}]);
  assert.equal(read('state/quote/state/dialogue/'+key(2)+'.json').profile,'baojia');
  assert.equal(get(ctx,'state/dialogue/'+key(2)+'.json',null),null);
  assert.equal(get(ctx,'state/quote/state/dialogue/'+key(1)+'.json',null),null);
  opened.length=0;assert.equal(scan(ctx,opt).dialogue.bytes,0);assert.deepEqual(opened,[]);
  fs.appendFileSync(quote,user('baojia',2,'以后默认简洁回答。'));
  assert.equal(scan(ctx,opt).dialogue.newUserRecords,1);
  assert.doesNotMatch(JSON.stringify(jobs)+JSON.stringify(outputs)+scanText(),/00000000-0000|以后做报价|以后使用英文|以后默认简洁/);
  save([]);assert.throws(()=>hostedPlans(ctx,catalog(ctx),opt));
});
test('受管理的飞书扩展继续核对来源身份，非该群、伪造工具、自动任务与报价计划均无权读取',t=>{
  const {ctx,root,put,save,jobs,opened,read}=lab(t);
  const who='ou_'+'f'.repeat(32),room='oc_'+'3'.repeat(32),key=idFor('feishu\0'+id(200));
  const pin={platform:'feishu',label:'日常',profile:'channel',scope:'general',key,
    channelKey:hash(['feishu-v1',key,room,who].join('\0'))};
  const make=(n,actor=who,more={})=>encode({
    type:'user',message:{role:'user',content:'<channel source="feishu" chat_id="'+room+'" message_id="om_'+
      String(n).padStart(10,'0')+'" user="'+actor+'" chat_type="group">以后默认简洁回答。</channel>'},
    sessionId:id(200),cwd:path.join(root,'feishu-chat'),timestamp:'2026-12-26T01:01:01Z',
    origin:{kind:'channel',server:'feishu'},isMeta:true,...more});
  const file=put('synthetic','.claude/projects/-home-demo-feishu-chat/'+id(200)+'.jsonl',
    make(1)+make(2,'ou_'+'c'.repeat(32))+make(3,who,{agentId:'other'})+make(4,who,{origin:{kind:'tool'}}));
  init(ctx,{platform:'feishu',session:id(200),channel:'日常',cwd:ctx.project});
  save([pin]);assert.deepEqual(hostedPlans(ctx,catalog(ctx),{quote:true,dialogues:true}),[]);
  const result=scan(ctx,{dialogues:true});
  assert.deepEqual(opened,[file]);assert.equal(result.dialogue.newUserRecords,1);assert.equal(result.dialogue.signals,1);
  assert.equal(jobs.at(-1).hosted[0].channelKey,pin.channelKey);
  assert(!Object.hasOwn(read('state/dialogue/'+key+'.json'),'channelKey'));
  save([{...pin,channelKey:'invalid'}]);assert.throws(()=>hostedPlans(ctx,catalog(ctx),{dialogues:true}));
});
test('无效范围、伪造配置和未绑定会话均拒绝，旧进度切换来源须重新核验',t=>{
  const {ctx,save,bind,putLog,user,readers}=lab(t);
  putLog('home',1,user('home',1));
  const pin=discoverClaude(ctx).entries[0];assert.deepEqual(normalizeClaudePin({...pin,raw:'DROP'}),pin);
  for(const bad of [{key:'fake'},{scope:'quote'},{profile:'../secret'},{platform:'feishu'},{label:'综合'},{channelKey:'a'.repeat(64)}])
    assert.throws(()=>normalizeClaudePin({...pin,...bad}));
  save([pin]);assert.throws(()=>hostedPlans(ctx,catalog(ctx),{dialogues:true}));
  const b=bind('home',1);
  set(ctx,'state/dialogue/'+pin.key+'.json',{schema:1,key:pin.key,hosted:true,extractor:1,offset:4});
  const [plan]=hostedPlans(ctx,catalog(ctx),{dialogues:true});assert(!('offset' in plan));
  const blocked=readHostedSessions(readers,[{...plan,quote:true},{...plan,profile:'baojia'},{...plan,platform:'feishu'}],Date.now()+3000);
  assert(blocked.every(x=>x.status==='blocked'));
  assert.throws(()=>mergeHosted({key:pin.key,status:'same'},null,b,plan));
  ctx.claudeTransport=()=>({entries:[pin,pin],skipped:0});assert.throws(()=>discoverClaude(ctx));
  delete ctx.claudeTransport;assert.throws(()=>discoverClaude(ctx),/测试环境/);
});
test('对话超过 16 MiB 时按完整记录边界分批续读，首条用户消息出现在第二批也能发现',t=>{
  const {ctx,putLog,user,readers,bind}=lab(t);
  const large=encode({type:'tool_output',text:'x'.repeat(16*1024*1024+50000)});
  putLog('demo',1,large+user('demo',1));
  const [pin]=discoverClaude(ctx).entries;assert.equal(pin.profile,'demo');
  const b=bind('demo',1),plan={key:pin.key,platform:'claude',profile:'demo',quote:false};
  const [first]=readHostedSessions(readers,[plan],Date.now()+6000);
  assert(!first.complete&&first.dropping);assert.equal(first.bytes,16*1024*1024);
  const prev=mergeHosted(first,null,b,plan).state;
  const {stamp,identity,lines,offset,dropping,tailKey}=prev;
  const next={...plan,stamp,identity,lines,offset,dropping,tailKey};
  const [last]=readHostedSessions(readers,[next],Date.now()+6000);
  assert(last.complete&&!last.reset);assert(last.bytes<100000);
  const state=mergeHosted(last,prev,b,next).state;
  assert.equal(state.facts.length,1);assert.equal(state.facts[0].line,2);
});
test('在合成沙盒执行与主机一致的发现和提炼程序，不传出消息或原始路径',t=>{
  const {root,uid,putLog,user}=lab(t);
  putLog('baojia',3,user('baojia',3,'以后使用中文回复。'));
  const fakeRoot='const root='+JSON.stringify(root)+',uid='+uid+';';
  const run=program=>{
    const input=program.replace(/const root=os\.homedir\(\).*?throw Error\(\);/,fakeRoot);
    assert(!input.includes('os.homedir()'));assert(!input.includes('process.getuid()'));
    assert.doesNotMatch(input,/child_process|writeFileSync|appendFileSync|createWriteStream/);
    const proc=spawnSync(process.execPath,['--input-type=module','-'],{input,encoding:'utf8',windowsHide:true});
    assert.equal(proc.status,0,proc.stderr);
    assert(!proc.stdout.includes('以后使用中文'));assert(!proc.stdout.includes(id(3)));assert(!proc.stdout.includes(root));
    return JSON.parse(proc.stdout);
  };
  const found=run(claudeProjectsProgram());assert.equal(found.entries[0].key,key(3));
  assert.deepEqual(run(claudeProjectsProgram(found.entries)),found);
  const output=run(buildProgram({items:[],limit:5,milliseconds:5000,hosted:[{platform:'claude',profile:'baojia',quote:true,key:key(3)}]}));
  assert.equal(output.hosted[0].facts[0].fact,'language zh');
});
