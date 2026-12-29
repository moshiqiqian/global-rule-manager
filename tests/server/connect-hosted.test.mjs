import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fixture} from '../support/fixture.mjs';
import {hash,idFor,get,set,day} from '../../scripts/engine/core.mjs';
import {binding} from '../../scripts/init-session.mjs';
import {connectHosted} from '../../scripts/connect-hosted.mjs';
import {inspectRoster} from '../../scripts/server/hosted-roster.mjs';
import {normalizeRoster} from '../../scripts/server/hosted-pins.mjs';
import {parseChannelMessage} from '../../scripts/server/feishu-message.mjs';
import {readHostedSessions} from '../../scripts/server/hosted-worker.mjs';
import {walkRecords} from '../../scripts/memory/record-stream.mjs';
import {readServer} from '../../scripts/server/server-worker.mjs';
import {buildProgram,rosterProgram} from '../../scripts/server/server.mjs';
import {learnUserMessage} from '../../scripts/engine/experience.mjs';
import {extract} from '../../scripts/engine/policy.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';

const ids=[1,2,3,4].map(i=>'00000000-0000-4000-8000-00000000000'+i);
const actor='ou_'+'1'.repeat(32),other='ou_'+'2'.repeat(32);
const room=i=>'oc_'+String(i).repeat(32);
const stamp='2026-12-24T21:00:00.000Z';
const lines=items=>items.map(x=>JSON.stringify(x)+'\n').join('');
function lab(t){
  const f=fixture(t),{ctx,put,home}=f;
  ctx.synthetic=path.join(fs.realpathSync(home),'remote');
  const root=ctx.synthetic,proc=path.join(root,'proc'),uid=fs.lstatSync(home).uid;
  const write=(file,text)=>put('synthetic',file,text);
  const dirs=[path.join(root,'orca','projects','zonghe'),path.join(root,'feishu-chat'),path.join(root,'feishu-chat')];
  const files=[],metas=[],opened=[],jobs=[],responses=[];
  const user=(i,text)=>({type:'user',message:{role:'user',content:text},sessionId:ids[i],timestamp:stamp,cwd:dirs[i]});
  const channel=(i,text,num=1,sender=actor,group=room(i))=>({
    ...user(i,'<channel source="feishu" chat_id="'+group+'" message_id="om_'+String(num).padStart(10,'0')+
      '" user="'+sender+'" chat_type="group" ts="2026-12-24 21:00:00" parent_id="">\n'+text+'\n</channel>'),
    isMeta:true,origin:{kind:'channel',server:'feishu'}
  });
  const record=(pid,parent=1)=>write('proc/'+pid+'/stat',pid+' (claude) S '+parent+' '+'0 '.repeat(17)+'1000 0 0');
  for(let i=0;i<3;i++){
    fs.mkdirSync(dirs[i],{recursive:true});
    const pid=300+i;
    record(pid,i===1?501:1);
    if(i===1)record(501);
    const meta={pid,kind:'interactive',procStart:'1000',cwd:dirs[i],sessionId:ids[i],name:i?'channel':'综合处理'};
    metas.push(write('.claude/sessions/'+pid+'.json',JSON.stringify(meta)));
    const dir=i?'-home-demo-feishu-chat':'-home-demo-orca-projects-zonghe';
    const valid=i===1?'以后写报告时，先核对来源，再列出改动。':'以后处理表格，先核对表头，再按单号去重。';
    const list=i?[channel(i,valid),channel(i,'普通说明',2),user(i,'以后使用英文回复。'),
      {...channel(i,'以后使用英文回复。',3),isMeta:false},{...channel(i,'以后使用英文回复。',4),origin:{kind:'tool'}},
      {...channel(i,'以后使用英文回复。',5),isSidechain:true}]
      :[user(0,'以后统一使用中文回复。'),{...user(0,'以后使用英文回复。'),isMeta:true},
        {...user(0,'以后使用英文回复。'),cwd:dirs[1]},channel(0,'以后使用英文回复。')];
    files.push(write('.claude/projects/'+dir+'/'+ids[i]+'.jsonl',lines(list)));
  }
  const extra=write('.claude/projects/-home-demo-feishu-chat/'+ids[3]+'.jsonl',lines([channel(1,'不要访问')]));
  const fake={...fs,readlinkSync:file=>dirs[Number(path.basename(path.dirname(file)))-300],
    openSync:(file,...a)=>{opened.push(file);return fs.openSync(file,...a);}};
  const settings={fs:fake,path,root,hash,uid,proc,panes:'日常\t501\n飞书综合\t302\n',parseChannelMessage,walkRecords};
  const roster=()=>inspectRoster(settings,Date.now()+5000);
  set(ctx,'global/dialogue.json',{schema:1,enabled:true});
  set(ctx,'global/server.json',{schema:1,alias:'demo-server',transport:'ssh',enabled:true});
  ctx.rosterTransport=roster;
  ctx.serverTransport=job=>{
    jobs.push(structuredClone(job));
    const res=readServer({fs,path,root,hash,extract},job);
    if(job.hosted){
      res.hosted=readHostedSessions({...settings,learnUserMessage},job.hosted,Date.now()+7000);
      responses.push(structuredClone(res.hosted));
    }
    return res;
  };
  return {...f,files,dirs,settings,jobs,metas,roster,responses,opened,extra,channel,user,
    connect:()=>connectHosted(ctx,'connect'),run:()=>scan(ctx,{dialogues:true})};
}
test('先只读核对三个实际入口，再独立绑定，重复执行不覆盖规则；身份原文不落盘',t=>{
  const {ctx,connect,roster,read,scanText,extra,opened,pathFor}=lab(t);
  const inspect=connectHosted(ctx,'check');assert(inspect.sources.every(x=>!x.registered&&x.live==='available'));
  assert.equal(get(ctx,'global/hosted.json',null),null);
  const result=connect();assert.equal(result.created,3);
  const live=roster();assert.equal(live.entries.length,3);
  for(const [i,p] of live.entries.entries()){
    assert.equal(p.key,idFor(p.platform+'\0'+ids[i]));
    const b=binding(ctx,p);assert.equal(b.label,p.label);assert.equal(b.scope,'general');
    assert(read(b.folder+'/sources.json').ids.includes('G02'));
    assert.equal(read(b.folder+'/sources.json').ids.includes('F01'),i!==0);
    assert(!read(b.folder+'/sources.json').ids.includes('Q01'));
  }
  const dir=binding(ctx,live.entries[1]).folder;
  const rule=pathFor('center',dir+'/RULES.md');fs.writeFileSync(rule,'已确认的规则');
  assert.equal(connect().created,0);
  assert.equal(fs.readFileSync(rule,'utf8'),'已确认的规则');
  assert(!opened.includes(extra));
  const saved=scanText()+JSON.stringify(result)+JSON.stringify(inspect)+JSON.stringify(live);
  for(const s of [...ids,actor,room(1),room(2),'om_0000000001','以后使用英文回复','综合处理'])assert(!saved.includes(s));
});
test('飞书仅接收已核验渠道，忽略串群、伪造、元数据、其他发言人和重复消息',t=>{
  const {ctx,run,connect,opened,extra,files,channel,jobs,responses,read,scanText}=lab(t);
  connect();
  fs.appendFileSync(files[1],lines([channel(1,'以后使用英文回复。',6,other),
    channel(1,'以后使用英文回复。',7,actor,room(2)),channel(1,'以后使用英文回复。',1),
    {...channel(1,'以后使用英文回复。',8),sessionId:ids[2]}]));
  const first=run();assert(first.complete);assert.equal(first.dialogue.registered,3);assert.equal(first.dialogue.unavailable,0);
  assert.equal(first.dialogue.newUserRecords,5);assert.equal(first.dialogue.signals,3);
  const list=read('memory/index.json').items;assert.equal(list.length,3);
  assert.equal(new Set(list.map(c=>c.scope)).size,3);
  assert(!list.some(c=>c.fact==='language en'));assert(!opened.includes(extra));
  const sent=JSON.stringify(jobs)+JSON.stringify(responses)+scanText();
  for(const s of [...ids,actor,other,room(1),room(2),'om_0000000001','以后使用英文回复'])assert(!sent.includes(s));
  const next=run();assert.equal(next.dialogue.bytes,0);assert.equal(next.newMemory,0);
  fs.appendFileSync(files[2],lines([channel(2,'以后默认使用中文回复。',10)]));
  const after=run();assert.equal(after.dialogue.newUserRecords,1);assert.equal(after.newMemory,1);
  assert(connectHosted(ctx).sources.every(x=>x.status==='processed'));
  scan(ctx);assert(!jobs.at(-1).hosted);
  for(const code of [rosterProgram(),buildProgram(jobs.at(-2))]){
    const check=spawnSync(process.execPath,['--input-type=module','--check'],{input:code,windowsHide:true,encoding:'utf8'});
    assert.equal(check.status,0,check.stderr);
    assert.doesNotMatch(code,/send-keys|capture-pane|writeFileSync|appendFileSync|createWriteStream/);
  }
});
test('每日到期检查覆盖三个来源，缺失时保留证据，恢复后只补本期一次',t=>{
  const {ctx,put,connect,files,read,content,jobs}=lab(t);
  put('synthetic','.claude/CLAUDE.md','# 平台原件\n');
  put('synthetic','工作积累镜像/通用规则与资料索引.md','# 原件镜像\n');
  put('synthetic','.claude/projects/-home-demo/memory/MEMORY.md','# 目录\n');
  put('synthetic','.claude/projects/-home-demo/memory/feishu-conversation-rules.md','# 飞书\n');
  set(ctx,'global/consolidation.json',{...read('global/consolidation.json'),anchorDate:day(0)});
  connect();
  const due=()=>scan(ctx,{'if-due':true});
  fs.renameSync(files[1],files[1]+'.paused');
  const failed=due();assert.equal(failed.dialogue.unavailable,1);assert(!failed.periodCompleted);
  assert.equal(get(ctx,'memory/last-period.json',null),null);
  fs.renameSync(files[1]+'.paused',files[1]);
  const ok=due();assert(ok.periodCompleted,JSON.stringify(ok));assert.equal(ok.dialogue.registered,3);
  const report=content('memory/对话经验与外置记忆.md');
  for(const name of ['Claude · 综合','飞书 · 日常','飞书 · 飞书综合'])assert(report.includes(name));
  assert(!report.includes('暂不可核验'));
  const count=jobs.length;assert.equal(due().ran,false);assert.equal(jobs.length,count);
});
test('进程号复用、两个频道身份不唯一、路径混淆或重复登记都不能越权接入',t=>{
  const {ctx,metas,files,roster,connect,channel,settings}=lab(t);
  const active=roster();assert.equal(active.entries.length,3);
  assert.throws(()=>normalizeRoster({schema:1,entries:[active.entries[0],active.entries[0],active.entries[2]]}));
  assert.throws(()=>normalizeRoster({schema:1,entries:active.entries.map((e,i)=>i?{...e,channelKey:'unexpected'}:e)}));
  const orig=fs.readFileSync(metas[0],'utf8');
  fs.writeFileSync(metas[0],orig.replace('1000','2000'));assert.throws(connect);fs.writeFileSync(metas[0],orig);
  const panes=settings.panes;settings.panes='飞书综合\t302\n';assert.throws(connect);settings.panes=panes;
  const first=fs.readFileSync(files[1],'utf8');
  fs.writeFileSync(files[1],first.replaceAll(room(1),room(2)));assert.throws(connect);
  fs.writeFileSync(files[1],first+lines([channel(1,'以后使用英文回复。',15,other)]));assert.throws(connect);
  assert.equal(get(ctx,'global/hosted.json',null),null);
  fs.writeFileSync(files[1],first);connect();
  const prev=get(ctx,'global/hosted.json');
  ctx.rosterTransport=()=>({schema:1,entries:prev.entries.map((e,i)=>i!==1?e:{...e,key:'a'.repeat(20)})});
  assert.throws(connect);assert.deepEqual(get(ctx,'global/hosted.json'),prev);
});
test('不接受重复身份字段、嵌套通道、错误来源、没有群身份的私聊',t=>{
  const {channel,dirs}=lab(t),opts={id:ids[1],cwd:dirs[1],key:'a'.repeat(20),hash};
  const data=channel(1,'以后使用中文回复。');
  assert.equal(parseChannelMessage(data,opts).text,'以后使用中文回复。');
  for(const edit of [s=>s.replace('source=', 'source="feishu" source='),s=>s.replace('group','p2p'),
    s=>s.replace('feishu','untrusted'),s=>s.replace('以后','<channel>以后'),s=>s.replace('parent_id=""','unknown="X"')]){
    const invalid=structuredClone(data);invalid.message.content=edit(invalid.message.content);
    assert.equal(parseChannelMessage(invalid,opts),null);
  }
});
