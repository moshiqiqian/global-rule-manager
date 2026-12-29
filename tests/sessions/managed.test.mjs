import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,countReads} from '../support/fixture.mjs';
import {init} from '../../scripts/init-session.mjs';
import {day,get,hash,idFor,set} from '../../scripts/engine/core.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {readServer} from '../../scripts/server/server-worker.mjs';
import {extract} from '../../scripts/engine/policy.mjs';
import {capture} from '../../scripts/capture.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {recordDecision} from '../../scripts/decisions.mjs';
import {manage} from '../../scripts/manage-sessions.mjs';
import {allowQuote,isManager} from '../../scripts/catalog/access.mjs';
import {runDaily} from '../../scripts/daily-memory.mjs';
import {markCompleted,periodStatus} from '../../scripts/automation/cadence.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';

function setup(t){
  const f=fixture(t),{ctx,b}=f;
  ctx.testThread='unit-session';
  set(ctx,'global/dialogue.json',{schema:1,enabled:true});
  set(ctx,'global/management.json',{schema:1,platform:'codex',key:b.key,access:'all-sessions',daily:true});
  set(ctx,'global/server.json',{schema:1,enabled:true,transport:'ssh',alias:'demo-server'});
  const quote=idFor('codex\0business'),other=idFor('claude\0other');
  const entries=[{key:b.key,label:'综合',scope:'general',platform:'codex',day:day(0)},
    {key:quote,label:'报价',scope:'quote',platform:'codex',day:day(0)}];
  ctx.codexDiscovery=()=>({entries,skipped:0,children:0});
  ctx.claudeTransport=()=>({entries:[{key:other,platform:'claude',scope:'general',label:'其他',profile:'lunwen'}],skipped:0});
  const due=()=>set(ctx,'global/consolidation.json',{...get(ctx,'global/consolidation.json'),anchorDate:day(0)});
  return {...f,quote,other,entries,due};
}
test('综合主会话可以跨平台查阅、登记、复核和再次发现，保留原始记忆和对话隔离',t=>{
  const {ctx,quote,other,read,content}=setup(t);
  assert(isManager(ctx));
  assert.equal(manage(ctx,{refresh:true}).discovery.created,2);
  assert.equal(manage(ctx,{refresh:true}).discovery.created,0);
  const list=manage(ctx);
  assert.equal(list.rows.filter(x=>x.manager).length,1);
  assert.equal(list.quote,1);
  assert(content(list.index).includes('论文'));
  const target=quote.slice(0,8);
  const first=capture(ctx,{target,fact:'lesson verifyhook'});
  assert(first.stored&&!first.formalMemoryChanged);
  assert.equal(capture(ctx,{target,fact:'lesson verifyhook'}).stored,false);
  set(ctx,'global/server.json',{enabled:false});
  assert(scan(ctx).complete);
  assert(scan(ctx,{quote:true}).complete);
  assert(!resolve(ctx,{management:true}).items.some(x=>x.id==='Q01'));
  assert(resolve(ctx,{target,lessons:true}).items.some(x=>x.id==='Q01'));
  assert(resolve(ctx,{target:other}).managed);
  assert(!content(first.folder+'/memory.md').includes('verifyhook'));
  assert(!content('state/fingerprints.json').includes(quote));
  const candidate=read('state/quote/state/fingerprints.json').memory.find(x=>x.scope==='session-'+quote);
  assert(candidate);
  assert.equal(recordDecision(ctx,{quote:true,id:candidate.id,decision:'dismissed'}).domain,'quote');
  assert.equal(recordDecision(ctx,{quote:true,id:candidate.id,decision:'reopen'}).domain,'quote');
});
test('名称和命令行参数不能代替综合管理授权，无会话的计划入口不能执行交互式管理',t=>{
  const {ctx,quote,cwd}=setup(t);
  manage(ctx,{refresh:true});
  init(ctx,{session:'same-label',cwd});
  for(const caller of ['same-label','business',undefined]){
    ctx.testThread=caller;
    assert(!isManager(ctx));
    assert.throws(()=>manage(ctx));
    assert.throws(()=>manage(ctx,{refresh:true}));
    assert.throws(()=>resolve(ctx,{target:quote}));
    assert.throws(()=>capture(ctx,{target:quote,fact:'style brief'}));
    assert.throws(()=>resolve(ctx,{session:'unit-session'}));
    if(caller!=='business')assert.throws(()=>allowQuote(ctx,{session:'business'}));
    else assert.doesNotThrow(()=>allowQuote(ctx));
  }
});
function simulate(ctx,args){
  if(args.quote)allowQuote(ctx,args);
  const prefix=args.quote?'state/quote/':'',period=periodStatus(ctx,prefix);
  const result={complete:true,limited:[],tracked:3,reportId:'sample',candidates:0,newMemory:0,dialogue:{registered:1}};
  return {...result,periodCompleted:markCompleted(ctx,prefix,period,result)};
}
test('无宿主身份的零点任务从两份模拟对话提炼到分区回执，下一次不重复处理',t=>{
  const {ctx,entries,due,put,home,content}=setup(t);
  delete ctx.testThread;
  const encode=o=>JSON.stringify(o)+'\n';
  for(const [i,p] of entries.entries()){
    const id='10000000-0000-4000-8000-00000000000'+i,cwd=path.join(ctx.project,p.label);
    fs.mkdirSync(cwd,{recursive:true});
    const b=init(ctx,{session:id,cwd});
    p.key=b.key;
    const head=encode({type:'session_meta',payload:{id,cwd,source:'cli'}});
    const text=i?'以后每次报价时，先核对日期，再核对金额。':'以后默认用中文回复。';
    const record=encode({timestamp:'2026-12-24T08:00:00.000Z',type:'response_item',
      payload:{type:'message',role:'user',content:[{type:'input_text',text}]}});
    put('codex','sessions/'+p.day.replaceAll('-','/')+'/rollout-'+p.day+'T09-00-00-'+id+'.jsonl',head+record);
  }
  set(ctx,'global/management.json',{...get(ctx,'global/management.json'),key:entries[0].key});
  ctx.claudeTransport=()=>({entries:[],skipped:0});
  const root=ctx.synthetic=path.join(fs.realpathSync(home),'remote');
  ctx.serverTransport=job=>{
    for(const s of job.items){
      if(s.id==='M01')fs.mkdirSync(path.join(root,s.rel),{recursive:true});
      else if(!fs.existsSync(path.join(root,s.rel)))put('synthetic',s.rel,'# sample\n');
    }
    return readServer({fs,path,root,hash,extract},job);
  };
  due();
  const r=runDaily(ctx);
  assert.equal(r.outcome,'completed',JSON.stringify(r));
  const combined=content('memory/对话经验与外置记忆.md');
  assert.match(combined,/Codex · 报价/);
  assert.match(combined,/Codex · 综合/);
  assert(!fs.existsSync(path.join(ctx.center,'quote')));
  for(const [i,p] of entries.entries()){
    const prefix=i?'state/quote/':'';
    assert.equal(r.domains[p.scope].sources,1);
    assert.equal(get(ctx,prefix+'state/dialogue/'+p.key+'.json').userRecords,1);
    assert(get(ctx,prefix+'memory/last-period.json').reportId);
    assert(!content(prefix+'state/fingerprints.json').includes(entries[1-i].key));
  }
  assert.equal(runDaily(ctx).batches,0);
});
test('无会话定时入口分区记账，首次报价失败只重试报价，未到期不发现、不扫描',t=>{
  const {ctx,due,content}=setup(t);
  delete ctx.testThread;
  let refresh=0;
  const local=ctx.codexDiscovery;
  ctx.codexDiscovery=()=>{refresh++;return local();};
  const early=countReads(()=>runDaily(ctx,simulate));
  assert.equal(early.result.reason,'not-due');
  assert.equal(refresh,0);
  assert(!early.reads.some(x=>x.endsWith('.md')||x.endsWith('fingerprints.json')));
  due();
  const first=runDaily(ctx,(c,args)=>args.quote?{busy:true}:simulate(c,args));
  assert.equal(first.domains.general.outcome,'completed');
  assert.equal(first.domains.quote.reason,'busy');
  assert.equal(first.outcome,'retry');
  const saved=content('memory/last-period.json');
  const result=runDaily(ctx,(c,args)=>{assert(args.quote);return simulate(c,args);});
  assert.equal(result.outcome,'completed');
  assert.equal(result.domains.general.reason,'already-completed');
  assert.equal(result.domains.quote.outcome,'completed');
  assert.equal(result.batches,1);
  assert.equal(content('memory/last-period.json'),saved);
  assert.equal(get(ctx,'state/quote/memory/last-period.json').periodDays,1);
  assert.equal(runDaily(ctx,simulate).reason,'already-completed');
  assert.equal(refresh,2);
});
test('已接入的报价会话失联时不误记完成，不阻止普通区，恢复后继续',t=>{
  const {ctx,due,entries}=setup(t);
  manage(ctx,{refresh:true});
  due();delete ctx.testThread;
  const last=entries.pop();
  for(let i=0;i<2;i++){
    const r=runDaily(ctx,simulate);
    assert.equal(r.domains.quote.reason,'missing');
    assert.equal(r.domains.general.outcome,i?'skipped':'completed');
    assert.equal(get(ctx,'state/quote/memory/last-period.json',null),null);
  }
  entries.push(last);
  assert.equal(runDaily(ctx,simulate).domains.quote.outcome,'completed');
});
test('登记范围不能被同编号的变更替代，服务器失败不写入异常原文',t=>{
  const {ctx,due,entries,content}=setup(t);
  manage(ctx,{refresh:true});
  const before=content('global/managed-sessions.json');
  const original=entries[1];
  entries[1]={...original,label:'综合',scope:'general'};
  assert.throws(()=>manage(ctx,{refresh:true}));
  assert.equal(content('global/managed-sessions.json'),before);
  due();delete ctx.testThread;
  ctx.claudeTransport=()=>{throw Error('NEVER_PUBLISH_ME');};
  assert.equal(runDaily(ctx,simulate).outcome,'retry');
  assert(!content('state/daily-run.json').includes('NEVER_PUBLISH_ME'));
  assert.equal(content('global/managed-sessions.json'),before);
});

test('已移除历史身份不回流，同平台报价归入同表，标题和权限各自独立',t=>{
  const {ctx,other,quote,content,entries,cwd}=setup(t);
  set(ctx,'global/retired-sessions.json',{schema:1,items:[
    {key:other,platform:'claude',scope:'general',label:'其他',profile:'lunwen'},
    {key:idFor('codex\0gone'),platform:'codex'}
  ]});
  entries.push({key:idFor('codex\0gone'),label:'综合',scope:'general',platform:'codex',day:day(0)});
  assert.equal(init(ctx,{session:'gone',cwd}).retired,true);
  for(let i=0;i<2;i++){
    const r=manage(ctx,{refresh:true});
    assert.equal(r.registered,2);
    assert.equal(r.discovery.missing,0);
    assert(!manage(ctx).rows.some(x=>other.startsWith(x.target)));
  }
  const q=manage(ctx).rows.find(x=>quote.startsWith(x.target));
  assert(q&&q.scope==='quote');
  const rel=q.folder+'/scope.json';
  set(ctx,rel,{...get(ctx,rel),title:'报价对比'});
  manage(ctx,{refresh:true});
  for(const file of ['全部对话','对话规则清单']){
    const md=content('management/'+file+'.md');
    assert.match(md,/## Codex（2）/);
    assert(md.includes('报价对比')&&md.includes('定时任务清单.md'));
    assert.doesNotMatch(md,/## (报价|普通)会话/);
  }
  assert.equal(get(ctx,rel).scope,'quote');
  assert.throws(()=>manage(ctx,{refresh:true,consolidate:true}));
});
test('退役清单不能移除管理入口',t=>{
  const {ctx,b}=setup(t);
  set(ctx,'global/retired-sessions.json',{schema:1,items:[{key:b.key,platform:'codex'}]});
  assert.throws(()=>manage(ctx,{refresh:true}));
  assert(isManager(ctx));
});
test('通用原件优先，历史参考不提供授权，内容改变后不再参与比对',t=>{
  const {ctx,generic}=setup(t);
  set(ctx,'global/server.json',{enabled:false});
  const data=fs.readFileSync(generic,'utf8'),name='通用规则与资料索引（上次核验）.md';
  set(ctx,name,data);
  set(ctx,'global/verified-reference.json',{schema:1,source:'G03',digest:hash(data)});
  const current=()=>resolve(ctx).items.find(s=>s.id==='G03');
  assert(scan(ctx).complete);
  assert(current().ref.startsWith('desktop:'));
  fs.unlinkSync(generic);
  assert(scan(ctx).complete);
  assert(current().originalMissing&&current().historical);
  assert.equal(current().authorizesAction,false);
  assert.deepEqual(current().pins,[]);
  set(ctx,name,data+'@rule ui allow\n');
  assert(scan(ctx).gaps.includes('G03'));
  fs.writeFileSync(generic,data);
  assert(scan(ctx).complete);
  assert(current().ref.startsWith('desktop:'));
});

test('按编号删除连同正式记忆、候选、复核记录、索引和存档，保留同区其他会话',t=>{
  const {ctx,b,quote,other,read,content}=setup(t);
  manage(ctx,{refresh:true});
  const row=manage(ctx).rows.find(x=>quote.startsWith(x.target));
  capture(ctx,{target:quote,fact:'lesson verifyhook'});
  set(ctx,row.folder+'/memory.md','# 已确认的对话记忆\n\n独立会话验证用记忆\n');
  set(ctx,'global/server.json',{enabled:false});
  scan(ctx);scan(ctx,{quote:true});
  const candidate=read('state/quote/state/fingerprints.json').memory.find(x=>x.scope==='session-'+quote);
  assert(candidate);
  recordDecision(ctx,{quote:true,id:candidate.id,decision:'dismissed'});
  assert.throws(()=>manage(ctx,{remove:b.key.slice(0,8)}));
  assert.throws(()=>manage(ctx,{remove:'../'+row.target}));
  assert.equal(manage(ctx,{remove:row.target}).removed,1);
  assert(!fs.existsSync(path.join(ctx.center,row.folder)));
  const remains=manage(ctx).rows;
  assert.equal(remains.length,2);
  assert(remains.some(x=>other.startsWith(x.target)));
  for(const f of fs.readdirSync(ctx.center,{recursive:true})){
    if(!/\.(md|html|json)$/.test(f)||f.endsWith('retired-sessions.json'))continue;
    const text=fs.readFileSync(path.join(ctx.center,f),'utf8');
    assert(![row.target,'独立会话验证用记忆',candidate.id].some(v=>f.includes(v)||text.includes(v)),f);
  }
  assert.throws(()=>manage(ctx,{remove:row.target}));
  set(ctx,'global/server.json',{schema:1,enabled:true,transport:'ssh',alias:'demo-server'});
  assert.equal(manage(ctx,{refresh:true}).registered,2);
});

test('夜间维护按确定的删除记录清除专有记忆，关闭标签、失联及冲突标记保留原档案',t=>{
  const {ctx,b,entries,quote,other,due,read,content}=setup(t);
  const ids=[b.key,quote,other],verified=['codex','claude'];
  const identities=ids.map(k=>[k,idFor('orca@'+k)]);
  ctx.rosterProvider=()=>({current:ids,identities,verified});
  entries.push({...entries[1],key:idFor('unrelated-old-log')});
  assert.equal(manage(ctx,{refresh:true}).registered,3);
  const q=manage(ctx).rows.find(x=>quote.startsWith(x.target)),row=manage(ctx).rows.find(x=>other.startsWith(x.target));
  set(ctx,q.folder+'/memory.md','# 确认记忆\n\n私有记忆样例\n');
  assert.equal(read('state/client-roster.json').entries.length,3);
  for(const stub of [{current:[b.key],verified},{deleted:[quote,other]},
    {current:ids,verified,deleted:ids},{current:[b.key],past:[quote,other],verified,deleted:[quote,other]}]){
    ctx.rosterProvider=()=>stub;
    const r=manage(ctx,{refresh:true});
    assert.equal(r.discovery.removed,0);
    assert.equal(r.registered,3);
    assert(content(q.folder+'/memory.md').includes('私有记忆样例'));
  }
  ctx.rosterProvider=()=>({current:[b.key],verified,deleted:[b.key,other],deletedIdentities:[identities[1][1]]});
  due();delete ctx.testThread;
  const result=runDaily(ctx,simulate);
  assert.equal(result.outcome,'completed',JSON.stringify(result));
  assert.equal(result.removed,2);
  assert.equal(result.registered,1);
  for(const f of [q.folder,row.folder])assert(!fs.existsSync(path.join(ctx.center,f)));
  assert.equal(read('state/client-roster.json').entries.length,1);
  ctx.testThread='unit-session';
  ctx.rosterProvider=()=>({current:ids,verified,identities});
  assert.equal(manage(ctx,{refresh:true}).registered,1);
  assert.equal(manage(ctx).rows.length,1);
  assert(isManager(ctx));
});
test('移除固定入口，其他已核验入口不受影响，明确移除的旧编号不再登记',async t=>{
  const {ctx,other,quote,b}=setup(t);
  const {connectHosted}=await import('../../scripts/connect-hosted.mjs');
  const fixed=[{platform:'claude',key:idFor('cc'),label:'综合',profile:'zonghe'},
    ...['日常','飞书综合'].map(label=>({platform:'feishu',profile:'channel',label,key:idFor(label),channelKey:hash(label)}))];
  ctx.feishuTransport=()=>({entries:[],skipped:0});
  ctx.rosterTransport=()=>({schema:1,entries:fixed});
  connectHosted(ctx,'connect');
  assert.equal(manage(ctx,{refresh:true}).registered,6);
  ctx.rosterProvider=()=>({verified:['codex','claude'],current:[b.key,quote,other],deleted:[fixed[0].key]});
  assert.equal(manage(ctx,{refresh:true}).registered,5);
  assert.equal(manage(ctx,{remove:fixed[1].key}).registered,4);
  assert.equal(manage(ctx,{refresh:true}).registered,4);
  assert.deepEqual(connectHosted(ctx,'status').sources.map(s=>s.registered),[false,false,true]);
  assert.throws(()=>connectHosted(ctx,'connect'));
});
test('遇到自建文件时不清理该目录，非管理会话也不能操作',t=>{
  const {ctx,quote,content}=setup(t);
  manage(ctx,{refresh:true});
  const row=manage(ctx).rows.find(x=>quote.startsWith(x.target));
  ctx.testThread='business';
  assert.throws(()=>manage(ctx,{remove:quote}));
  ctx.testThread='unit-session';
  set(ctx,row.folder+'/额外文件.md','手工记录');
  assert.throws(()=>manage(ctx,{remove:quote}));
  assert.equal(content(row.folder+'/额外文件.md'),'手工记录');
  assert.equal(manage(ctx).registered,3);
});

test('清理中断后按原编号续做，不丢失其他会话的未完成扫描',t=>{
  const {ctx,b,other,content,read}=setup(t);
  manage(ctx,{refresh:true});
  set(ctx,'global/server.json',{enabled:false});
  scan(ctx);
  const prev=read('state/fingerprints.json');
  const ids=['C-'+b.key,'C-'+other];
  set(ctx,'state/checkpoints.json',{schema:1,parserVersion:'old',base:prev.generation,entries:prev.entries,dirty:ids,verified:ids});
  set(ctx,'reports/变更与到期.md',ids.join('\n'));
  const f='global/reviews.json',before=read(f);
  set(ctx,f,'{');
  assert.throws(()=>manage(ctx,{remove:other}));
  assert(read('global/retired-sessions.json').items.some(x=>x.key===other&&x.pending));
  set(ctx,f,before);
  assert.equal(manage(ctx,{remove:other}).removed,1);
  assert(!read('global/retired-sessions.json').items.some(x=>x.pending));
  assert.equal(content('reports/变更与到期.md'),ids[0]);
  const resume=read('state/checkpoints.json');
  assert.deepEqual(resume.dirty,[ids[0]]);
  assert.deepEqual(resume.verified,[ids[0]]);
  assert(!content('state/checkpoints.json').includes(other));
  assert.equal(resume.base,read('state/fingerprints.json').generation);
  assert(!resume.complete);
});

import {groupDocs,groupFile,groupRoster} from '../../scripts/sessions/groups.mjs'
for(const lost of [false,true])test('A 真实登记暂缺主管时保留 blocked，恢复只补缺失域 lost='+lost,t=>{
 const {ctx,due,entries,content,put}=setup(t)
 const owner={...entries[0],key:idFor('codex\0testing-owner')}
 entries.push(owner)
 set(ctx,groupFile,{schema:1,groups:[{id:'testing',owner:owner.key,members:[]}]})
 for(const d of groupDocs('testing'))put('center',d.locator.slice(7),'# '+d.name+'\n')
 manage(ctx,{refresh:true})
 const before=content('state/group-memory/testing-shared.json')
 if(lost){
  const rel='global/managed-sessions.json',old=get(ctx,rel)
  set(ctx,rel,{...old,entries:old.entries.filter(p=>p.key!==owner.key)})
 }
 due();delete ctx.testThread;entries.pop()
 for(let n=0;n<2;n++){
  const check=runDaily(ctx,simulate)
  assert.equal(check.domains.general.reason,'missing')
  assert.equal(check.domains.quote.outcome,n?'skipped':'completed')
  const roster=groupRoster(ctx)
  assert.ok(roster.missing.has(owner.key)&&!roster.retired.has(owner.key))
  assert.equal(content('state/group-memory/testing-shared.json'),before)
 }
 entries.push(owner)
 const check=runDaily(ctx,simulate)
 assert.equal(check.domains.general.outcome,'completed')
 assert.equal(check.domains.quote.outcome,'skipped')
 assert.ok(groupRoster(ctx).pins.has(owner.key))
 console.log('A registry missing twice → present, blocked general only, shared unchanged')
})

for(const platform of [undefined,'claude'])test('A 发现拒绝主管登记端别缺证 '+platform,t=>{
 const {ctx,entries,content,put}=setup(t)
 const owner={...entries[0],key:idFor('codex\0testing-owner')}
 entries.push(owner)
 set(ctx,groupFile,{schema:1,groups:[{id:'testing',owner:owner.key,members:[]}]})
 for(const d of groupDocs('testing'))put('center',d.locator.slice(7),'# '+d.name+'\n')
 manage(ctx,{refresh:true})
 const rel='global/managed-sessions.json',old=get(ctx,rel)
 const before=content('state/group-memory/testing-shared.json')
 set(ctx,rel,{...old,entries:old.entries.map(p=>p.key===owner.key?{...p,platform}:p)})
 assert.throws(()=>manage(ctx,{refresh:true}))
 assert.equal(content('state/group-memory/testing-shared.json'),before)
 set(ctx,rel,old)
 manage(ctx,{refresh:true})
 assert.ok(groupRoster(ctx).pins.has(owner.key))
})
