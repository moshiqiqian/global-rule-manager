import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {skill,hash,json,fail} from '../engine/core.mjs';
import {sharedPolicy} from '../engine/portable-source.mjs';
import {topics,modes,factLabels} from '../engine/policy.mjs';
import {readServer} from './server-worker.mjs';
import {walkRecords} from '../memory/record-stream.mjs';
import {claudeProject,claudeUserText,inspectClaudeProjects,readHostedSessions} from './hosted-worker.mjs';
import {parseChannelMessage} from './feishu-message.mjs';
import {inspectRoster} from './hosted-roster.mjs';
import {serverConfig,projectStatus,remoteSource,serverTargets,serverKey,recentServerView} from './server-catalog.mjs';

const stampPattern=/^\d{1,20}\/\d{1,20}\/\d{1,7}\/\d{1,20}$/;
const hex=/^[0-9a-f]{64}$/;
const check=x=>{if(!x)throw Error('invalid snapshot');};
const numeric=(v,limit)=>Number.isSafeInteger(v)&&v>=0&&v<=limit;
const lineNo=v=>numeric(v,1048577)&&v>0;
const matches=(v,re)=>typeof v==='string'&&re.test(v);
const scopes=['','common','codex','claude','feishu','quote','session','plugin','management','general-project','skill-admin','desktop-skill'];

// 复用同一份受控词表和分类器。送出的指令仅含本程序、限定的相对路径、服务器自身的旧指纹和本批额度。
export function buildProgram(job){
  const code=sharedPolicy();
  const dep="import {idFor} from './core.mjs';";
  check(code.startsWith(dep)&&!/^\s*import\b/m.test(code.slice(dep.length)));
  let processor='';
  if(job.hosted?.length){
    const experience=fs.readFileSync(path.join(skill,'scripts','engine','experience.mjs'),'utf8');
    const relative="import {factLabels,secrets} from './policy.mjs';";
    check(experience.startsWith(relative)&&!/^\s*import\b/m.test(experience.slice(relative.length)));
    processor=[experience.slice(relative.length),walkRecords.toString(),parseChannelMessage.toString(),
      claudeProject.toString(),claudeUserText.toString(),readHostedSessions.toString()].join('\n');
  }
  return [
    "import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';",
    "const hash=x=>createHash('sha256').update(x).digest('hex'),idFor=x=>hash(x).slice(0,20);",
    "const root=os.homedir();if(root!=='/home/demo'||!process.getuid())throw Error();",
    code.slice(dep.length),readServer.toString(),processor,
    'const job='+JSON.stringify(job)+';',
    'const result=readServer({fs,path,root,hash,extract},job);',
    processor?'result.hosted=readHostedSessions({fs,path,root,hash,learnUserMessage,walkRecords},job.hosted,Date.now()+job.milliseconds);':'',
    'process.stdout.write(JSON.stringify(result));'
  ].join('\n');
}
export function rosterProgram(){
  return [
    "import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';",
    "import {execFileSync} from 'node:child_process';",
    "const root=os.homedir(),uid=process.getuid();if(root!=='/home/demo'||!uid)throw Error();",
    "const hash=x=>createHash('sha256').update(x).digest('hex');",
    "let panes='';try{panes=execFileSync('/usr/bin/tmux',['list-panes','-a','-F','#{session_name}\\t#{pane_pid}'],{encoding:'utf8',timeout:1800,maxBuffer:32768,stdio:['ignore','pipe','ignore']});}catch{}",
    walkRecords.toString(),parseChannelMessage.toString(),inspectRoster.toString(),
    'process.stdout.write(JSON.stringify(inspectRoster({fs,path,root,uid,hash,panes,parseChannelMessage,walkRecords},Date.now()+6000)));'
  ].join('\n');
}
export function liveRoster(ctx){
  if(!serverConfig(ctx))fail('尚未接入服务器规则');
  if(ctx.self===false){if(!ctx.rosterTransport)fail('测试环境禁止连接真实服务器');return ctx.rosterTransport();}
  return sendProgram(rosterProgram(),14000);
}
function knownClaudeKeys(pins){
  check(Array.isArray(pins)&&pins.length<=4096);
  return pins.map(p=>{
    check(matches(p?.key,/^[a-f0-9]{20}$/)&&claudeProject(p.profile));
    return {key:p.key,profile:p.profile};
  });
}
export function claudeProjectsProgram(knownPins=[]){
  return [
    "import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';",
    "const root=os.homedir(),uid=process.getuid();if(root!=='/home/demo'||!uid)throw Error();",
    "const hash=x=>createHash('sha256').update(x).digest('hex');",
    walkRecords.toString(),claudeProject.toString(),claudeUserText.toString(),inspectClaudeProjects.toString(),
    'const known='+JSON.stringify(knownClaudeKeys(knownPins))+';',
    'process.stdout.write(JSON.stringify(inspectClaudeProjects({fs,path,root,uid,hash,walkRecords},Date.now()+8000,known)));'
  ].join('\n');
}
export function liveClaudeProjects(ctx,knownPins=[]){
  if(!serverConfig(ctx))fail('尚未接入服务器规则');
  if(ctx.self===false){if(!ctx.claudeTransport)fail('测试环境禁止连接真实服务器');return ctx.claudeTransport(knownClaudeKeys(knownPins));}
  return sendProgram(claudeProjectsProgram(knownPins),18000);
}
function transport(job,timeout){return sendProgram(buildProgram(job),timeout);}
export function sendProgram(input,timeout){
  const exe=process.platform==='win32'?path.join(process.env.SystemRoot,'System32','OpenSSH','ssh.exe'):'/usr/bin/ssh';
  const args=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no',
    '-o','ForwardAgent=no','-o','ClearAllForwardings=yes','-o','ForwardX11=no','-o','PermitLocalCommand=no',
    '-o','ConnectTimeout=7','-o','ConnectionAttempts=1','-o','LogLevel=ERROR','demo-server',
    '/usr/bin/node --input-type=module -'];
  const res=spawnSync(exe,args,{input,encoding:'utf8',shell:false,windowsHide:true,
    maxBuffer:1024*1024,timeout,stdio:['pipe','pipe','ignore']});
  if(res.error?.code==='ETIMEDOUT')throw Error('timeout');
  if(res.error||res.status!==0)throw Error('offline');
  return JSON.parse(res.stdout);
}

// 只构造已验证的字段。远端报错、附加元数据、规则原文均不落盘，也不进入输出。
function validatedResult(row,item){
  check(typeof row.changedAt==='string'&&row.changedAt.length===24&&new Date(row.changedAt).toISOString()===row.changedAt);
  check(numeric(row.skipped,1048577)&&numeric(row.unmapped,1048577)&&typeof row.limitHit==='boolean');
  check(Array.isArray(row.rules)&&row.rules.length<=350&&Array.isArray(row.facts)&&row.facts.length<=160);
  if(item.id==='G04'||item.rel.endsWith('/MEMORY.md'))check(!row.rules.length&&!row.facts.length);
  const rules=row.rules.map(r=>{
    check(typeof r.topic==='string'&&Object.hasOwn(topics,r.topic)&&typeof r.mode==='string'&&Object.hasOwn(modes,r.mode));
    check(r.scope===item.scope&&lineNo(r.line)&&matches(r.anchor,/^[0-9a-f]{20}$/));
    const pin={topic:r.topic,mode:r.mode,scope:r.scope,line:r.line,anchor:r.anchor};
    if(r.declared!==undefined){check(scopes.includes(r.declared));pin.declared=r.declared;}
    if(r.replaces!==undefined){check(matches(r.replaces,/^(?:[A-Z]\d{2}|[PMA]-[0-9a-f]{14,20})?$/));pin.replaces=r.replaces;}
    if(r.restrictedUse===true)pin.restrictedUse=true;
    return pin;
  });
  const facts=row.facts.map(f=>{
    const approved=item.kind==='记忆';
    check((approved||item.cc&&item.kind==='记忆收件箱')&&typeof f.fact==='string'&&Object.hasOwn(factLabels,f.fact)&&lineNo(f.line)&&f.approved===approved);
    return {fact:f.fact,line:f.line,approved};
  });
  const dates=row.expiries??[];
  check(Array.isArray(dates)&&dates.length<=80);
  if(item.id==='G04'||item.kind==='记忆')check(!dates.length);
  const expiries=dates.map(d=>{
    check(lineNo(d.line)&&d.scope===item.scope&&matches(d.through,/^20\d\d-\d\d-\d\d$/));
    check(new Date(d.through+'T00:00:00Z').toISOString().slice(0,10)===d.through);
    return {line:d.line,scope:item.scope,through:d.through};
  });
  return {rules,facts,expiries,changedAt:row.changedAt,skipped:row.skipped,unmapped:row.unmapped,limitHit:row.limitHit};
}
export function decodeResponse(data,job){
  check(data?.schema===1&&typeof data.pluginReady==='boolean'&&Array.isArray(data.rows)&&data.rows.length===job.items.length);
  check(!!job.plugin||!data.pluginReady);
  const rows=new Map();let hashes=0;
  for(const [i,item] of job.items.entries()){
    const r=data.rows[i];
    check(r.id===item.id&&!rows.has(r.id));
    const row={id:item.id,status:r.status};
    rows.set(item.id,row);
    if(['blocked','missing'].includes(r.status))continue;
    check(!item.plugin||data.pluginReady);
    if(item.id==='M01'){
      check(r.status==='group'&&numeric(r.mdCount,1000000));row.mdCount=r.mdCount;continue;
    }
    if(r.status==='pending')continue;
    check(r.status==='ready'&&matches(r.stamp,stampPattern)&&matches(r.hash,hex));
    const bytes=Number(r.stamp.split('/')[2]);
    check(numeric(bytes,1048576));
    if(r.action==='reused')check(!item.verify&&item.stamp===r.stamp&&item.hash===r.hash);
    else{
      check(++hashes<=job.limit);
      if(r.action==='unchangedHash')check(item.hash===r.hash);
      else{check(r.action==='parsed');row.result=validatedResult(r,item);}
    }
    Object.assign(row,{action:r.action,hash:r.hash,stamp:r.stamp,bytes});
  }
  return {rows,pluginReady:data.pluginReady};
}
export function remoteBatch(ctx,cat,progress,opts,parserVersion,hostedPlans=[]){
  const config=serverConfig(ctx);
  if(!config)return null;
  const sameDomain=s=>s.session?(s.scope==='quote')===!!opts.quote:s.scope!=='quote';
  const allow=serverTargets(config,cat.bound),verified=new Set(opts.verify?progress.verified||[]:[]);
  const allowed=cat.all.filter(s=>remoteSource(s)&&sameDomain(s)&&allow.get(s.id)===s.locator.slice(7));
  const items=allowed.map(s=>{
    const prev=progress.entries[s.id];
    const item={id:s.id,rel:allow.get(s.id),kind:s.kind,scope:s.scope,plugin:s.parent==='S05',verify:!!opts.verify&&!verified.has(s.id)};
    if(s.session)item.cc={key:s.session,label:s.label};
    if(prev?.remote===true&&prev.parser===parserVersion&&prev.meta===hash(json({...s,status:s.scope==='quote'?'restricted':'ready'}))&&matches(prev.hash,hex)&&matches(prev.stamp,stampPattern)){
      item.stamp=prev.stamp;item.hash=prev.hash;
    }
    return item;
  });
  const job={schema:1,limit:opts.limit,milliseconds:Math.max(1,Math.min(8000,Math.floor(opts.deadline-Date.now()))),items};
  if(config.plugin)job.plugin={installStamp:config.plugin.installStamp,settingsStamp:config.plugin.settingsStamp};
  if(hostedPlans.length)job.hosted=hostedPlans;
  let rows=new Map(),pluginReady=false,connected=false,status='skipped',hosted=[];
  const timeout=Math.max(1,Math.min(12000,Math.floor(opts.deadline-Date.now())));
  if(!opts['local-only']){
    if(ctx.self===false&&!ctx.serverTransport)fail('测试环境禁止连接真实服务器');
    try{
      const data=ctx.self===false?ctx.serverTransport(job):transport(job,timeout);
      ({rows,pluginReady}=decodeResponse(data,job));connected=true;status='online';
      if(hostedPlans.length&&Array.isArray(data.hosted)&&data.hosted.length===hostedPlans.length)hosted=data.hosted;
    }catch(e){status=['offline','timeout'].includes(e?.message)?e.message:'invalid';}
  }
  const sources={},prior=recentServerView(ctx,config,opts.quote?'state/quote/':'');
  const view={schema:1,key:serverKey(ctx,config),connected,pluginReady,status,sources,checkedAt:new Date().toISOString(),lastSuccess:prior?.lastSuccess||null};
  let ready=0,blocked=0,mdCount=null,pending=0;
  for(const s of cat.all){
    if(!remoteSource(s)||!sameDomain(s))continue;
    const row=rows.get(s.id);
    const info=sources[s.id]={status:row?.status||(connected?'blocked':'offline')};
    if(row?.status==='ready'){info.stamp=row.stamp;ready++;}
    if(row?.status==='group'){mdCount=row.mdCount;info.mdCount=row.mdCount;}
    if(row?.status==='pending')pending++;
    if(['missing','blocked'].includes(info.status))blocked++;
  }
  if(connected){
    if(blocked)view.status='partial';
    if(!blocked&&!pending)view.lastSuccess=view.checkedAt;
  }
  cat.all=cat.all.map(s=>projectStatus(s.id==='S05'?{...s,status:'registered',relation:'仅登记'}:s,view));
  const stats={status:view.status,ready,blocked,pending,mdCount,pluginReady,hashed:0,parsed:0,fingerprintOnly:0,reused:0,bytes:0};
  return {view,rows,stats,hosted};
}
