import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {get,set,hash,json,idFor} from '../../scripts/engine/core.mjs';
import {groupDocs} from '../../scripts/sessions/groups.mjs';
import {dates,build,writeReport,readReport,datedCases} from '../../scripts/briefing/experience-summary.mjs';

const now=Date.parse('2027-01-01T00:10:00+08:00'),day='2026-12-31';
const instant='2026-12-31T16:04:00Z',fact='flow report check-source mark-risk';
const summary='reports/每日经验总结/'+day+'.json';
function fixture(t){
  const base=fs.realpathSync(os.tmpdir());
  const home=fs.mkdtempSync(path.join(base,'experience-test-'));
  t.after(()=>{
    if(path.dirname(fs.realpathSync(home))===base&&path.basename(home).startsWith('experience-test-'))
      fs.rmSync(home,{recursive:true,force:true});
  });
  const center=path.join(home,'Desktop/注意事项/全局规则管理')
  const x={center,home};
  const groups=['coordination','testing'].map((id,i)=>({id,owner:String(i+1).repeat(20),members:[]}));
  set(x,'global/session-groups.json',{schema:1,groups});
  set(x,'global/managed-sessions.json',{schema:1,entries:groups.map(g=>({key:g.owner,platform:'codex',day,
    label:g.id==='quote'?'报价':'综合',scope:g.id==='quote'?'quote':'general'}))});
  set(x,'global/management.json',{key:groups[0].owner});
  set(x,'global/reviews.json',{schema:1,items:[]});
  const info={outcome:'completed',candidates:1};
  set(x,'state/daily-run.json',{outcome:'completed',finishedAt:instant,domains:{general:info,quote:info},alerts:{failures:[],open:0}});
  for(const prefix of ['','state/quote/']){
    set(x,prefix+'memory/last-period.json',{periodStart:'2027-01-01T00:00:00+08:00',completedAt:instant});
    set(x,prefix+'memory/index.json',{schema:1,items:[]});
  }
  for(const {id,owner} of groups){
    const proof={};
    for(const d of groupDocs(id)){
      const rel=d.locator.slice(7);
      set(x,rel,'不应披露的正文');
      const st=fs.statSync(path.join(center,rel),{bigint:true});
      proof[rel]=[st.mtimeNs,st.ctimeNs,st.size,st.ino].join('/');
    }
    const page={visibility:'visible-lines-v1',digest:hash(json([id,owner])),schema:1,group:id,owner,proof,reviews:hash(json([])),membership:hash(json(['owner/'+owner])),
        rules:['不应披露的正文'],rows:[{fact,status:'verified',sources:['S1']},{fact:'不应披露的正文',status:'verified'}]};
    page.contentHash=hash(json([page.digest,page.rules,page.rows]))
    set(x,'state/group-memory/'+id+'-shared.json',page)
  }
  const k=groups[0].owner,scope='session-'+k;
  const source=(line,time)=>({id:'D-'+k,line,time,type:'verified',raw:'不应披露的正文'});
  const first=source(1,'2026-12-30T16:00:00Z');
  const item={scope,id:'M-'+idFor(scope+'|'+fact).slice(0,14),review:'待确认',fact,sources:[
    first,first,source(2,'2026-12-31T15:59:59Z'),source(3,'2026-12-31T16:00:00Z')]};
  set(x,'memory/index.json',{schema:1,items:[item]});
  return x;
}

test('北京时间跨年、跨月，午夜不串日',()=>{
  assert.equal(dates(now).day,day);
  assert.equal(dates(now-600001).day,'2026-12-30');
  assert.equal(dates(Date.parse('2028-03-01T00:10:00+08:00')).day,'2028-02-29');
});
test('只汇总有组共享依据的核验记录，脱敏、去重、隔离、不审批',t=>{
  const x=fixture(t),before=get(x,'global/reviews.json'),v=build(x.center,now);
  assert.deepEqual(v.issues,[]);
  assert.equal(v.checked.length,2);
  assert.equal(v.lessons.length,1);
  assert.equal(v.lessons[0].verified,2);
  assert.equal(v.lessons[0].scope,'综合');
  assert.equal(v.proposals.length,1);
  assert.match(v.proposals[0].status,/未生效/);
  assert.doesNotMatch(JSON.stringify(v),/不应披露|1111111111|session-/);
  assert.deepEqual(get(x,'global/reviews.json'),before);
});
test('未经核验、不同组、已否决均不进入建议',t=>{
  const x=fixture(t),idx=get(x,'memory/index.json');
  idx.items[0].sources.forEach(s=>s.type='candidate');
  set(x,'memory/index.json',idx);
  assert.equal(build(x.center,now).lessons.length,0);
  idx.items[0].sources.forEach(s=>s.type='verified');
  idx.items[0].sources[0].id='D-'+'3'.repeat(20);
  set(x,'memory/index.json',idx);
  assert.equal(build(x.center,now).proposals.length,0);
  idx.items[0].sources[0].id='D-'+'1'.repeat(20);
  set(x,'memory/index.json',idx);
  const declined=[{id:idx.items[0].id,decision:'dismissed'}];
  set(x,'global/reviews.json',{items:declined});
  const rel='state/group-memory/coordination-shared.json';
  set(x,rel,{...get(x,rel),reviews:hash(json(declined))});
  assert.equal(build(x.center,now).lessons.length,0);
});
test('旧巩固回执提示重试，补跑后同日只保留一份，重复执行不重写',t=>{
  const x=fixture(t),run=get(x,'state/daily-run.json');
  set(x,'state/daily-run.json',{...run,finishedAt:'2026-12-30T16:05:00Z'});
  assert.equal(writeReport(x.center,now).data.retry,true);
  set(x,'state/daily-run.json',run);
  const fixed=writeReport(x.center,now+900000);
  assert.equal(fixed.data.retry,false);
  assert.deepEqual(writeReport(x.center,now+950000),fixed);
  assert.equal(fs.readdirSync(path.dirname(path.join(x.center,summary))).length,1);
});
test('早报只读，缺回执不报零，撤销或来源变化不沿用旧内容',t=>{
  const x=fixture(t);
  assert.equal(readReport(x.center,now).night,'未核实');
  const r=writeReport(x.center,now);
  assert.equal(readReport(x.center,now+30000000).night,'已生成');
  assert.equal(readReport(x.center,now+86400000).night,'未核实');
  set(x,groupDocs('coordination')[0].locator.slice(7),'已修改');
  const seen=readReport(x.center,now+30000000);
  assert.equal(seen.data.lessons.length,0);
  assert.equal(seen.data.retry,true);
  assert.deepEqual(get(x,summary),r);
});
test('复盘只取当天已确认、两个指定文档和共享规则均对应的案例',()=>{
  const a='**异常恢复。**',b='### 四项独立验收与反例\n以下案例来自 '+day+' 开发与质检复盘，经样例用户确认。\n| 异常恢复 | 模拟写失败后回滚 | 范围外拒绝 |';
  const rules=['异常恢复。用例'];
  const approved={digest:hash('demo'),entries:[{text:rules[0],check:a,topic:'异常恢复'}]}
  assert.equal(datedCases(day,a,b,rules).length,0);
  assert.equal(datedCases(day,a,b,rules,approved).length,1);
  assert.equal(datedCases(day,a,b.replace('经样例用户确认','未批准'),rules,approved).length,0);
  assert.equal(datedCases(day,a,b,[],approved).length,0);
  assert.equal(datedCases('2026-12-30',a,b,rules,approved).length,0);
});

import {spawnSync} from 'node:child_process'
import {generateKeyPairSync,sign} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {decide,proposals} from '../../scripts/memory/promotions.mjs'
const pageName='state/group-memory/coordination-shared.json'
const shared='外置记忆/综合/共享经验.md'
function signed(t){
 const x=fixture(t),page=get(x,pageName)
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 set(x,'global/rule-confirmation.pub',publicKey.export({type:'spki',format:'pem'}))
 const body='# 共享样例\n'
 set(x,shared,'<!-- global-rule-manager / group-v1 '+hash(body)+' -->\n'+body)
 const item=proposals(page)[0]
 function event(decision){
  const data={item,decision,until:'2099-01-01T00:00:00Z'}
  const signature=sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')
  decide(x,{key:page.owner,platform:'codex',scope:'general'},page.group,()=>({page,valid:true}),{...data,signature})
 }
 event('approve')
 return {...x,event,item,file:path.join(x.center,shared)}
}
function install(x,source=path.resolve("scripts")){
 const {home}=x,root=path.join(home,'Desktop/工作积累/skill/global-rule-manager')
 for(const rel of fs.readdirSync(source,{recursive:true})){
  const src=path.resolve(source,rel),dst=path.join(root,'scripts',rel)
  if(fs.statSync(src).isDirectory())continue
  fs.mkdirSync(path.dirname(dst),{recursive:true})
  fs.copyFileSync(src,dst)
 }
 assert.ok(fs.existsSync(path.join(root,'scripts/briefing/collect.mjs')),JSON.stringify(fs.readdirSync(root,{recursive:true}).slice(0,10)))
 const clock=path.join(home,'clock.mjs')
 fs.writeFileSync(clock,'Date.now=()=>Number(process.env.FAKE_NOW)')
 return (mode,at=now,status=0)=>{
  const entry=['collect','full'].includes(mode)?'collect':'experience-summary'
  const r=spawnSync(process.execPath,['--no-warnings','--import',pathToFileURL(clock).href,
   path.relative(home,path.join(root,'scripts/briefing',entry+'.mjs')),...(entry==='collect'?[]:[mode])],
   {cwd:home,encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home,FAKE_NOW:String(at),
    APPDATA:path.join(home,'app'),CODEX_HOME:path.join(home,'.codex')}})
  assert.equal(r.status,status,r.stderr+r.stdout)
  const value=JSON.parse(r.stdout)
  return mode==='collect'?value.experience:value
 }
}
test('隔离安装 00:10 --write → 08:30 --read 和 collect，重启去重、撤销和人工尾注',t=>{
 const x=signed(t),cli=install(x),morning=now+30000000
 assert.equal(cli('collect',morning).night,'未核实')
 const first=cli('--write')
 assert.equal(first.counts.organized,1)
 fs.appendFileSync(x.file,'\n人工尾注')
 const before=fs.readFileSync(x.file,'utf8')
 assert.ok(before.includes(x.item.version))
 assert.deepEqual(cli('--write',now+60000),first)
 assert.equal(fs.readFileSync(x.file,'utf8'),before)
 const r=cli('--read',morning)
 assert.deepEqual(cli('collect',morning),r)
 assert.equal(r.data.entries.coordination.length,1)
 assert.deepEqual(r.data.entries.testing,[])
 assert.equal(r.data.proposals.length,0)
 assert.doesNotMatch(JSON.stringify(r),/不应披露|1111111111/)
 x.event('revoke')
 assert.ok(!fs.readFileSync(x.file,'utf8').includes(x.item.version))
 assert.equal(cli('collect',morning).data.counts.organized,0)
 cli('--write',now+120000)
 const text=fs.readFileSync(x.file,'utf8')
 assert.ok(text.endsWith('人工尾注')&&!text.includes(x.item.version))
 console.log('00:10 write → 08:30 read = collect, organized 1 → revoked 0')
})
test('整理回执提交故障回退、迟到和受控段外改阻断',t=>{
 const x=signed(t),link=fs.linkSync,before=fs.readFileSync(x.file,'utf8')
 let hit=0
 fs.linkSync=(a,b)=>{if(b===path.join(x.center,summary)){hit++;throw Error('EIO')}return link(a,b)}
 try{assert.throws(()=>writeReport(x.center,now),/EIO/)}finally{fs.linkSync=link}
 assert.equal(hit,1)
 assert.equal(fs.readFileSync(x.file,'utf8'),before)
 assert.equal(readReport(x.center,now).night,'未核实')
 const cli=install(x)
 cli('--write',now+31000000)
 assert.equal(cli('collect',now+32000000).night,'迟到补跑')
 const edited=fs.readFileSync(x.file,'utf8').replace('已核实要点','人工编辑')
 fs.writeFileSync(x.file,edited)
 assert.throws(()=>writeReport(x.center,now+33000000),/人工/)
 assert.equal(fs.readFileSync(x.file,'utf8'),edited)
})
test('同一流程不同次序只进待判断，次日不重复提醒',t=>{
 const x=fixture(t),idx=get(x,'memory/index.json'),page=get(x,pageName)
 const reverse='flow report mark-risk check-source',item=idx.items[0]
 idx.items.push({...item,fact:reverse,id:'M-'+idFor(item.scope+'|'+reverse).slice(0,14)})
 page.rows.push({...page.rows[0],fact:reverse})
 page.contentHash=hash(json([page.digest,page.rules,page.rows]))
 set(x,pageName,page);set(x,'memory/index.json',idx)
 const cli=install(x)
 cli('--write')
 const today=cli('collect',now+30000000).data
 assert.equal(today.questions[0].choices.length,2)
 assert.equal(today.proposals.length,0)
 assert.equal(today.lessons.length,0)
 const later='2027-01-01T16:04:00Z',next=now+86400000
 set(x,'state/daily-run.json',{...get(x,'state/daily-run.json'),finishedAt:later})
 for(const p of ['','state/quote/'])set(x,p+'memory/last-period.json',{periodStart:'2027-01-02T00:00:00+08:00',completedAt:later})
 cli('--write',next)
 const result=cli('collect',next+30000000).data
 assert.equal(result.questions.length,0)
 assert.equal(result.retry,false)
})

test('来源分歧、成员撤权和跨端不沿用前次整理',t=>{
 const x=signed(t)
 writeReport(x.center,now)
 const reg=get(x,'global/managed-sessions.json')
 const page=get(x,pageName)
 set(x,pageName,{...page,rows:[...page.rows,{...page.rows[0],status:'approved'}],
  contentHash:hash(json([page.digest,page.rules,[...page.rows,{...page.rows[0],status:'approved'}]]))})
 const ambiguous=build(x.center,now)
 assert.equal(ambiguous.counts.organized,0)
 assert.equal(ambiguous.questions.length,1)
 set(x,pageName,page)
 const preserved=fs.readFileSync(x.file)
 reg.entries[0].platform='claude'
 set(x,'global/managed-sessions.json',reg)
 const cli=install(x)
 assert.equal(cli('--write',now+1,1).retry,true)
 const state=cli('--read',now+2).data
 assert.equal(state.counts.missing,1)
 assert.equal(state.counts.organized,0)
 assert.equal(state.lessons.length,0)
 assert.deepEqual(state.withdraw,[])
 assert.deepEqual(fs.readFileSync(x.file),preserved)
 reg.entries[0].platform='codex'
 set(x,'global/managed-sessions.json',reg)
 set(x,'global/retired-sessions.json',{schema:1,items:[{key:page.owner,platform:'codex'}]})
 cli('--write',now+3)
 assert.deepEqual(cli('--read',now+4).data.withdraw,['coordination'])
 assert.ok(!fs.readFileSync(x.file,'utf8').includes(x.item.version))
})

for(const fault of ['period','count','group'])test('预警原例独立复位 '+fault,t=>{
 const x=signed(t),cli=install(x)
 cli('--write')
 fs.appendFileSync(x.file,'\n人工备注')
 const before=fs.readFileSync(x.file,'utf8')
 const period='memory/last-period.json',run='state/daily-run.json',cfg='global/session-groups.json'
 if(fault==='period')set(x,period,{...get(x,period),periodStart:'2027-01-01T23:59:00+08:00'})
 if(fault==='count'){
  const r=get(x,run);r.domains.general.candidates=-1;set(x,run,r)
 }
 if(fault==='group'){
  const g=get(x,cfg);g.groups=g.groups.filter(v=>v.id!=='coordination');set(x,cfg,g)
 }
 const stale=cli('--read',now+1)
 const report=writeReport(x.center,now+2)
 const read=cli('--read',now+30000000),morning=cli('collect',now+30000000)
 console.log('warning',fault,read.night,JSON.stringify(read.data.counts),'retry',report.data.retry,'retained',before===fs.readFileSync(x.file,'utf8'))
 assert.equal(stale.data.retry,true)
 assert.equal(report.data.retry,true)
 assert.equal(read.night,'未完整')
 assert.equal(read.data.counts.organized,0)
 assert.equal(read.data.counts.exceptions,1)
 assert.equal(read.data.counts.missing,1)
 assert.deepEqual(read,morning)
 assert.equal(cli('--write',now+3,1).retry,true)
 assert.equal(fs.readFileSync(x.file,'utf8'),before)
 if(fault==='group'){
  assert.deepEqual(read.data.checked,['测试'])
  assert.match(read.data.issues.join(','),/综合/)
  assert.equal(read.data.entries.coordination,undefined)
  x.event('revoke')
  assert.ok(!fs.readFileSync(x.file,'utf8').includes(x.item.version))
  assert.ok(fs.readFileSync(x.file,'utf8').includes('人工备注'))
 }else assert.equal(cli('full',now+30000000).memory.general.complete,false)
})

test('预警原例独立复位 skipped',t=>{
 const x=signed(t),cli=install(x),run='state/daily-run.json'
 cli('--write')
 const before=fs.readFileSync(x.file,'utf8')
 const skip={outcome:'skipped',reason:'already-completed',batches:0}
 set(x,run,{...get(x,run),...skip,finishedAt:new Date(now+60000).toISOString(),domains:{general:skip,quote:skip}})
 const result=writeReport(x.center,now+120000),read=cli('--read',now+30000000)
 console.log('warning skipped',read.night,JSON.stringify(read.data.counts),'retry',result.data.retry,'retained',before===fs.readFileSync(x.file,'utf8'))
 assert.equal(read.night,'已生成')
 assert.equal(read.data.counts.organized,1)
 assert.equal(read.data.retry,false)
 assert.equal(fs.readFileSync(x.file,'utf8'),before)
 assert.equal(cli('full',now+30000000).memory.general.complete,true)
 assert.deepEqual(cli('collect',now+30000000),read)
 const period='memory/last-period.json'
 set(x,period,{...get(x,period),completedAt:new Date(now-1000).toISOString()})
 assert.equal(cli('--read',now+30000000).data.retry,true)
})

import {fixture as managedRoot} from '../support/fixture.mjs'
import {init} from '../../scripts/init-session.mjs'
import {runDaily} from '../../scripts/daily-memory.mjs'
import {readServer} from '../../scripts/server/server-worker.mjs'
import {extract} from '../../scripts/engine/policy.mjs'
import {scan} from '../../scripts/scan-conflicts.mjs'
function dualRoot(t){
 t.mock.timers.enable({apis:['Date'],now:now-540000})
 const {ctx,put,home}=managedRoot(t,true)
 const installed=path.join(home,'Desktop')
 fs.renameSync(ctx.desktop,path.join(home,'test-layout'))
 fs.renameSync(path.join(home,'test-layout'),installed)
 ctx.desktop=installed
 ctx.center=path.join(installed,'注意事项/全局规则管理')
 let b
 const inputs=[{key:null,label:'综合',scope:'general',platform:'codex',day:'2027-01-01'},
  {key:idFor('codex\0demo-quote'),label:'报价',scope:'quote',platform:'codex',day:'2027-01-01'}]
 for(const [i,p] of inputs.entries()){
  const id='10000000-0000-4000-8000-00000000000'+i,cwd=path.join(ctx.project,p.label)
  fs.mkdirSync(cwd,{recursive:true})
  const binding=init(ctx,{session:id,cwd})
  if(!i)b=binding
  p.key=binding.key
  const header={type:'session_meta',payload:{id,cwd,source:'cli'}}
  const sample={timestamp:'2026-12-31T13:00:00Z',type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'样例'}]}}
  put('codex','sessions/2027/01/01/rollout-2027-01-01T00-00-00-'+id+'.jsonl',JSON.stringify(header)+'\n'+JSON.stringify(sample)+'\n')
 }
 ctx.codexDiscovery=()=>({entries:inputs,skipped:0,children:0})
 ctx.claudeTransport=()=>({entries:[],skipped:0})
 set(ctx,'global/dialogue.json',{schema:1,enabled:true})
 set(ctx,'global/management.json',{schema:1,key:b.key,platform:'codex',daily:true,access:'all-sessions'})
 set(ctx,'global/server.json',{schema:1,enabled:true,transport:'ssh',alias:'demo-server'})
  const root=ctx.synthetic=path.join(fs.realpathSync(home),'remote');
  ctx.serverTransport=job=>{
    for(const s of job.items){
      if(s.id==='M01')fs.mkdirSync(path.join(root,s.rel),{recursive:true});
      else if(!fs.existsSync(path.join(root,s.rel)))put('synthetic',s.rel,'# sample\n');
    }
    return readServer({fs,path,root,hash,extract},job);
  };

 set(ctx,'global/consolidation.json',{...get(ctx,'global/consolidation.json'),anchorDate:'2027-01-01'})
 set(ctx,'global/session-groups.json',{schema:1,groups:[{id:'coordination',owner:b.key,members:[]}]})
 for(const d of groupDocs('coordination'))put('center',d.locator.slice(7),'# '+d.name+'\n')
 put('center',b.folder+'/memory.md','- @fact lesson sourcecheck\n- 私人样例\n')
 const docs=()=>groupDocs('coordination').map(d=>hash(fs.readFileSync(path.join(ctx.center,d.locator.slice(7)))))
 const originals=docs(),cli=install({home})
 return {ctx,home,b,docs,originals,cli}
}
function approveSample(ctx,b){
 const page=get(ctx,pageName),item=proposals(page)[0]
 assert.ok(item,JSON.stringify(page.rows))
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 set(ctx,'global/rule-confirmation.pub',publicKey.export({type:'spki',format:'pem'}))
 const signEvent=decision=>{
  const data={item,decision,until:'2027-01-01T12:00:00+08:00'}
  decide(ctx,b,page.group,()=>({page,valid:true}),{...data,signature:sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')})
 }
 return {item,signEvent}
}
for(const retry of [false,true])test('真实双域入口 '+(retry?'单域忙后补跑':'双域完成再检查'),t=>{
 const {ctx,home,b,docs,originals,cli}=dualRoot(t)
 const first=runDaily(ctx,(c,a)=>a.quote&&retry?{busy:true}:scan(c,a))
 assert.equal(first.outcome,retry?'retry':'completed',JSON.stringify(first))
 assert.ok(first.completions.general,JSON.stringify(first))
 const dayProof=first.completions.general
 const originalPeriod=get(ctx,'memory/last-period.json')
 console.log('initial',first.outcome,'completion evidence',Object.keys(first.completions).join(','))
 if(retry){
  const pending=cli('--write',now-420000,1)
  assert.equal(pending.counts.missing,1)
  assert.match(pending.issues.join(),/报价/)
  t.mock.timers.tick(240000)
  const repaired=runDaily(ctx,(c,a)=>{assert.ok(a.quote);return scan(c,a)})
  assert.equal(repaired.outcome,'completed')
  assert.deepEqual(repaired.completions.general,dayProof)
  assert.ok(repaired.completions.quote)
  console.log('retry repaired',repaired.domains.general.outcome,repaired.domains.quote.outcome,'general evidence unchanged')
 }
 const {item,signEvent}=approveSample(ctx,b)
 signEvent('approve')
 const generated=cli('--write')
 assert.equal(generated.counts.organized,1,JSON.stringify(generated))
 const file=path.join(ctx.center,shared)
 fs.appendFileSync(file,'\n人工尾注\n')
 const before=fs.readFileSync(file,'utf8'),prior=get(ctx,summary)
 assert.ok(before.includes(item.version)&&!before.includes('私人样例'))
 t.mock.timers.setTime(now+60000)
 const repeated=runDaily(ctx,()=>assert.fail('已完成不执行'))
 assert.equal(repeated.outcome,'skipped')
 assert.deepEqual(repeated.completions.general,dayProof)
 assert.deepEqual(get(ctx,'state/daily-run.json'),repeated)
 assert.equal(repeated.domains.quote.reason,'already-completed')
 assert.deepEqual(cli('--write',now+120000),generated)
 assert.deepEqual(get(ctx,summary),prior)
 assert.equal(fs.readFileSync(file,'utf8'),before)
 const morning=cli('full',now+30000000)
 assert.deepEqual(morning.experience,cli('--read',now+30000000))
 assert.equal(morning.experience.night,'已生成')
 assert.ok(morning.memory.general.complete&&morning.memory.quote.complete)
 assert.equal(morning.memory.outcome,'skipped')
 assert.equal(morning.experience.data.counts.organized,1)
 console.log('daily',first.outcome,'→',repeated.outcome,'both verified',morning.memory.general.complete,morning.memory.quote.complete,'organized',generated.counts.organized,'receipt stable')
 assert.deepEqual(get(ctx,'memory/last-period.json'),originalPeriod)
 if(!retry){
  const cfg='global/session-groups.json',r='state/daily-run.json',p='memory/last-period.json'
  for(const [name,rel,bad] of [
    ['period',p,{...originalPeriod,periodStart:'2027-01-01T23:59:00+08:00'}],
    ['count',r,{...first,domains:{...first.domains,general:{...first.domains.general,candidates:-1}}}],
    ['group',cfg,{schema:1,groups:[]}]
  ]){
   const original=get(ctx,rel)
   set(ctx,rel,bad)
   const incomplete=cli('--write',now+180000,1)
   assert.equal(incomplete.counts.missing,1)
   assert.equal(incomplete.counts.organized,0)
   assert.equal(cli('collect',now+30000000).night,'未完整')
   assert.equal(fs.readFileSync(file,'utf8'),before)
   assert.deepEqual(docs(),originals)
   set(ctx,rel,original)
   assert.equal(cli('--write',now+240000).counts.organized,1)
   console.log('daily fault',name,'missing 1 → 0, original and projection unchanged')
  }
 }
 if(!retry){
  const period='memory/last-period.json'
  t.mock.timers.setTime(now+300000)
  set(ctx,period,{...originalPeriod,periodStart:'2027-01-01T23:59:00+08:00'})
  const failed=runDaily(ctx,()=>assert.fail('非法周期不应运行'))
  assert.equal(failed.outcome,'retry')
  assert.deepEqual(failed.lastValid.general,dayProof)
  assert.equal(cli('--write',now+360000,1).counts.organized,0)
  set(ctx,period,originalPeriod)
  t.mock.timers.setTime(now+420000)
  const healed=runDaily(ctx,()=>assert.fail('同周期不重跑'))
  assert.deepEqual(healed.completions.general,dayProof)
  assert.equal(cli('--write',now+480000).counts.organized,1)
  console.log('B runDaily completions: invalid period retry → exact proof restored on skipped, organized 1/0/1')
 }
 assert.equal(cli('--read',now+45000000).data.counts.organized,0)
 signEvent('revoke')
 assert.equal(cli('collect',now+30000000).data.counts.organized,0)
 assert.equal(cli('--read',now+86400000).night,'未核实')
 assert.ok(fs.readFileSync(file,'utf8').endsWith('人工尾注\n'))
 assert.deepEqual(docs(),originals)
})

import {compose,splitPage} from '../../scripts/briefing/night-area.mjs'
test('整段规范化、修正旧相对引用，人工区与正式原件不动',t=>{
 const x=signed(t),cli=install(x)
 const {entries}=build(x.center,now)
 const item=entries.coordination[0]
 const bad={...item,links:['[旧引用](./stale/example.md)']}
 const tail='\n人工备注 [本地引用](./manual.md)\n'
 const base=fs.readFileSync(x.file,'utf8')
 fs.writeFileSync(x.file,compose(base,tail,[bad,bad]))
 const real=path.join(path.dirname(x.file),'逐项确认',item.version+'.md')
 const original=fs.readFileSync(real)
 const first=cli('--write')
 const fixed=fs.readFileSync(x.file,'utf8')
 assert.deepEqual(splitPage(fixed),{base,tail})
 assert.equal(fixed,compose(base,tail,[item]))
 assert.ok(!fixed.includes('stale/'))
 const links=[...fixed.slice(base.length,-tail.length).matchAll(/\]\((\.\/[^)]+)\)/g)]
 assert.equal(links.length,1)
 assert.equal(path.resolve(path.dirname(x.file),links[0][1]),real)
 assert.deepEqual(fs.readFileSync(real),original)
 assert.deepEqual(cli('--write',now+60000),first)
 assert.equal(fs.readFileSync(x.file,'utf8'),fixed)
 console.log('projection duplicated=2 stale=2 → canonical=1 resolved=1 original unchanged, tail unchanged, repeat byte stable')
})
test('周期边界、同日错序、非法计数、零值和迟到补跑',t=>{
 const x=fixture(t),run='state/daily-run.json',period='memory/last-period.json'
 const r=get(x,run),p=get(x,period)
 const time=n=>new Date(now+n).toISOString()
 const invalid=[
  [{startedAt:time(-600001)},{}],[{startedAt:time(-359999)},{}],
  [{finishedAt:time(-360001)},{}],[{finishedAt:time(1)},{}],
  [{},{periodStart:time(-599999)}],[{},{periodStart:time(-600001)}],
  [{},{completedAt:time(-600001)}],[{},{completedAt:time(-359999)}],
  [{},{slot:-1}],[{},{tracked:-1}],[{},{candidates:2}],[{},{periodDays:2}]
 ]
 for(const [a,b] of invalid){
  set(x,run,{...r,...a});set(x,period,{...p,...b})
  assert.equal(build(x.center,now).retry,true,JSON.stringify([a,b]))
 }
 set(x,period,p)
 for(const n of [-1,0.5,null,'0',Number.MAX_SAFE_INTEGER+1]){
  set(x,run,{...r,domains:{...r.domains,general:{outcome:'completed',candidates:n}}})
  const answer=build(x.center,now)
  assert.ok(answer.retry&&!answer.consolidation.普通&&answer.consolidation.报价)
 }
 const zero={outcome:'completed',candidates:0,sources:0,newMemory:0}
 set(x,run,{...r,startedAt:time(-600000),domains:{general:zero,quote:zero}})
 set(x,period,{...p,completedAt:time(-600000),candidates:0})
 assert.equal(build(x.center,now).consolidation.普通.memoryCandidates,0)
 set(x,run,{...get(x,run),finishedAt:time(31800000)})
 assert.equal(build(x.center,now).retry,true)
 assert.equal(writeReport(x.center,now+31800000).data.retry,false)
 assert.equal(readReport(x.center,now+31800000).night,'迟到补跑')
 console.log('invalid boundaries',invalid.length,'bad counts 5; zero and late accepted')
})
test('跳过缺独立证据、跨域替换、当前失败与过期不复用成功',t=>{
 const x=signed(t),file='state/daily-run.json',r=get(x,file)
 const skipped={outcome:'skipped',reason:'already-completed'}
 const repeat={...r,...skipped,domains:{general:skipped,quote:skipped},finishedAt:new Date(now+60000).toISOString()}
 set(x,file,repeat)
 assert.equal(build(x.center,now+120000).counts.missing,2)
 set(x,file,r)
 const prior=writeReport(x.center,now).data.consolidation
 set(x,file,{...repeat,completions:{general:prior.报价.proof,quote:prior.普通.proof}})
 assert.equal(build(x.center,now+120000).counts.missing,2)
 set(x,file,{...repeat,completions:{general:prior.普通.proof,quote:prior.报价.proof}})
 assert.equal(build(x.center,now+120000).retry,false)
 assert.equal(build(x.center,now+86400000).retry,true)
 set(x,file,{...repeat,outcome:'retry',reason:'busy'})
 assert.equal(build(x.center,now+120000).retry,true)
 set(x,file,repeat)
 set(x,'global/management.json',{key:'9'.repeat(20)})
 assert.equal(build(x.center,now+120000).retry,true)
})

for(const listed of [false,true])test('A 夜间主管暂失联、恢复、正式停用 listed='+listed,t=>{
 const x=signed(t),cli=install(x),reg='global/managed-sessions.json',cfg='global/session-groups.json'
 const registry=get(x,reg),groups=get(x,cfg),key=groups.groups[0].owner
 const first=cli('--write')
 assert.equal(first.counts.organized,1)
 fs.appendFileSync(x.file,'\n人工工单')
 const bytes=()=>[x.file,path.join(x.center,pageName)].map(p=>hash(fs.readFileSync(p)))
 const before=bytes()
 if(!listed)set(x,cfg,{...groups,groups:groups.groups.slice(1)})
 set(x,reg,{...registry,entries:registry.entries.slice(1),missing:[{key,scope:'general'}]})
 const result=writeReport(x.center,now+120000)
 const morning=cli('collect',now+30000000)
 console.log('A listed',listed,morning.night,'retry',result.data.retry,'missing',morning.data.counts.missing,'preserved',json(bytes())===json(before))
 assert.equal(morning.night,'未完整')
 assert.equal(result.data.counts.missing,1)
 assert.match(result.data.issues.join(),/综合.*失联/)
 assert.deepEqual(morning.data.checked,['测试'])
 assert.equal(morning.data.counts.organized,0)
 assert.equal(cli('--write',now+130000,1).retry,true)
 assert.deepEqual(bytes(),before)
 set(x,reg,registry);set(x,cfg,groups)
 assert.deepEqual(cli('--write',now+180000),first)
 assert.deepEqual(cli('--write',now+190000),first)
 assert.equal(cli('--read',now+30000000).data.counts.organized,1)
 assert.deepEqual(bytes(),before)
 set(x,cfg,{...groups,groups:groups.groups.slice(1)})
 set(x,'global/retired-sessions.json',{schema:1,items:[{key,platform:'claude'}]})
 assert.equal(writeReport(x.center,now+200000).data.retry,true)
 assert.deepEqual(bytes(),before)
 set(x,'global/retired-sessions.json',{schema:1,items:[{key,platform:'codex'}]})
 const retired=cli('--write',now+240000)
 assert.equal(retired.counts.organized,0)
 assert.equal(retired.retry,false)
 assert.equal(cli('collect',now+30000000).data.entries.coordination,undefined)
 const text=fs.readFileSync(x.file,'utf8')
 assert.ok(!text.includes(x.item.version)&&text.endsWith('人工工单'))
 console.log('A recovered 1 → independently retired 0, human tail preserved')
})
test('B 旧格式同日跳过，周期异常后逐进程恢复',t=>{
 const x=signed(t),cli=install(x),run='state/daily-run.json',period='memory/last-period.json'
 const original=get(x,period),skip={outcome:'skipped',reason:'already-completed',batches:0}
 cli('--write')
 const projection=fs.readFileSync(x.file,'utf8')
 set(x,run,{...get(x,run),...skip,finishedAt:new Date(now+60000).toISOString(),domains:{general:skip,quote:skip}})
 const evidence=[]
 for(const n of [2,3,4]){
  if(n===3)set(x,period,{...original,periodStart:'2027-01-01T23:59:00+08:00'})
  if(n===4)set(x,period,original)
  const at=now+60000*n
  const status=spawnSyncReport(x,at)
  const summaryNow=get(x,summary).data
  evidence.push([status,!!summaryNow.consolidation.普通?.proof,summaryNow.counts.organized,summaryNow.retry])
  assert.ok(summaryNow.consolidation.报价.proof)
  assert.equal(fs.readFileSync(x.file,'utf8'),projection)
 }
 const morning=cli('full',now+30000000)
 console.log('B 12/13/14',JSON.stringify(evidence),'morning',morning.experience.night,morning.memory.general.complete,morning.memory.quote.complete)
 assert.deepEqual(evidence,[[0,true,1,false],[1,false,0,true],[0,true,1,false]])
 assert.equal(morning.experience.night,'已生成')
 assert.ok(morning.memory.general.complete&&morning.memory.quote.complete)
 assert.deepEqual(morning.experience,cli('--read',now+30000000))
})
function spawnSyncReport(x,at,allowed=[0,1]){
 const entry=path.join(x.home,'Desktop/工作积累/skill/global-rule-manager/scripts/briefing/experience-summary.mjs')
 const r=spawnSync(process.execPath,['--no-warnings','--import',pathToFileURL(path.join(x.home,'clock.mjs')).href,entry,'--write'],
  {cwd:x.home,encoding:'utf8',env:{...process.env,HOME:x.home,USERPROFILE:x.home,FAKE_NOW:String(at),APPDATA:path.join(x.home,'app'),CODEX_HOME:path.join(x.home,'.codex')}})
 assert.ok(allowed.includes(r.status),r.stderr)
 return r.status
}

test('B 旧凭证恢复须重核域、主管、时效、授权、来源、版本和完整性',t=>{
 for(const fault of ['day','scope','owner','version','source','revoke','digest']){
  const x=signed(t),run='state/daily-run.json',period='memory/last-period.json'
  const original=get(x,period),skip={outcome:'skipped',reason:'already-completed'}
  writeReport(x.center,now)
  set(x,run,{...get(x,run),...skip,finishedAt:new Date(now+60000).toISOString(),domains:{general:skip,quote:skip}})
  set(x,period,{...original,periodStart:'2027-01-01T23:59:00+08:00'})
  assert.equal(writeReport(x.center,now+120000).data.counts.organized,0)
  set(x,period,original)
  if(fault==='scope'||fault==='digest'){
   const old=get(x,summary)
   if(fault==='scope')old.lastValid.普通=old.lastValid.报价
   else old.lastValid.普通.digest='0'.repeat(64)
   set(x,summary,old)
  }
  if(fault==='owner')set(x,'global/management.json',{key:'9'.repeat(20)})
  if(fault==='source')set(x,groupDocs('coordination')[0].locator.slice(7),'来源改变')
  if(fault==='version'){
   const p=get(x,pageName)
   p.digest=hash('new')
   p.contentHash=hash(json([p.digest,p.rules,p.rows]))
   set(x,pageName,p)
  }
  if(fault==='revoke')x.event('revoke')
  const at=now+(fault==='day'?86400000:180000)
  const read=readReport(x.center,at)
  assert.ok(!read.data?.counts.organized,fault)
  if(fault==='scope'||fault==='digest')assert.throws(()=>writeReport(x.center,at),/回执内容异常/)
  else assert.equal(writeReport(x.center,at).data.counts.organized,0)
 }
})

for(const configured of [true,false])test('A 无标记缺行夜间 '+configured,t=>{
 const x=signed(t),cli=install(x)
 cli('--write')
 fs.appendFileSync(x.file,'\n人工工单')
 const before=fs.readFileSync(x.file)
 const reg='global/managed-sessions.json',cfg='global/session-groups.json'
 const all=get(x,reg),groups=get(x,cfg)
 set(x,reg,{...all,entries:all.entries.slice(1)})
 if(!configured)set(x,cfg,{...groups,groups:groups.groups.slice(1)})
 const r=writeReport(x.center,now+120000)
 const m=cli('collect',now+30000000)
 console.log('A nightly configured',configured,'missing',m.data.counts.missing,'withdraw',r.data.withdraw,'preserved',fs.readFileSync(x.file).equals(before))
 assert.equal(m.data.counts.missing,1)
 assert.equal(m.data.counts.organized,0)
 assert.ok(!r.data.withdraw.includes('coordination'))
 assert.deepEqual(fs.readFileSync(x.file),before)
 set(x,reg,all)
 if(!configured){
  assert.equal(cli('--write',now+180000,1).counts.missing,1)
  assert.deepEqual(fs.readFileSync(x.file),before)
  set(x,cfg,groups)
 }
 assert.equal(cli('--write',now+240000).counts.organized,1)
 assert.equal(cli('--read',now+30000000).data.counts.organized,1)
 assert.deepEqual(fs.readFileSync(x.file),before)
})

const legacy=process.env.KEEPER_LEGACY_SOURCE
function previousInstallation(home){
 const source=path.join(legacy,'scripts')
 const files=fs.readdirSync(source,{recursive:true}).filter(a=>fs.statSync(path.join(source,a)).isFile())
 const manifest=files.map(a=>a.split(path.sep).join('/')).sort().map(a=>[a,hash(fs.readFileSync(path.join(source,a)))])
 assert.equal(hash(JSON.stringify(manifest)),'b19b60d75639fb8dfe7c1a0ecce46376e14ca4d86f7e97498a66de3b2800cfa9')
 return install({home},source)
}
function firstUpgrade(t){
 const {ctx,home,b,docs,originals}=dualRoot(t)
 const first=runDaily(ctx)
 assert.equal(first.outcome,'completed')
 delete first.completions
 delete first.lastValid
 set(ctx,'state/daily-run.json',first)
 const {item,signEvent}=approveSample(ctx,b)
 signEvent('approve')
 const writeOld=previousInstallation(home)
 assert.equal(writeOld('--write').counts.organized,1)
 const cli=install({home})
 assert.equal(cli('--read').data.counts.organized,1)
 t.mock.timers.setTime(now+60000)
 return {ctx,home,cli,item,signEvent,docs,originals}
}
for(const required of ['none','quote','general'])test('B 20b4cf9 真实旧写入器首次升级 '+required,{skip:!legacy&&'需提供已核验旧源码目录 KEEPER_LEGACY_SOURCE'},t=>{
 const {ctx,home,cli,docs,originals}=firstUpgrade(t)
 if(required!=='none')fs.unlinkSync(path.join(ctx.center,required==='quote'?'state/quote/':'','memory/last-period.json'))
 const hits=[]
 const next=runDaily(ctx,(c,a)=>{hits.push(a.quote?'quote':'general');return scan(c,a)})
 const status=spawnSyncReport({home},now+120000)
 const morning=cli('full',now+30000000)
 const state=morning.memory
 console.log('B upgrade',required,'scan',hits,'proof',Object.keys(next.completions||{}),'exit',status,'morning',state.general.complete,state.quote.complete,'organized',morning.experience.data.counts.organized)
 assert.deepEqual(hits,required==='none'?[]:[required])
 assert.equal(status,0)
 assert.ok(next.completions.general&&next.completions.quote)
 assert.ok(state.general.complete&&state.quote.complete)
 assert.equal(morning.experience.data.counts.organized,1)
 assert.deepEqual(morning.experience,cli('--read',now+30000000))
 assert.deepEqual(docs(),originals)
})

for(const problem of ['absent','busy','failed','next-day','owner','changed','revoke','altered','cross-domain']){
 test('B 20b4cf9 首次接手拒绝 '+problem,{skip:!legacy&&'需要旧源码目录'},t=>{
  const {ctx,cli,signEvent}=firstUpgrade(t)
  const report=path.join(ctx.center,summary)
  if(problem==='absent')fs.unlinkSync(report)
  if(problem==='owner')set(ctx,'global/management.json',{...get(ctx,'global/management.json'),daily:false})
  if(problem==='changed')set(ctx,groupDocs('coordination')[0].locator.slice(7),'新来源')
  if(problem==='revoke')signEvent('revoke')
  if(problem==='altered'||problem==='cross-domain'){
   const old=get(ctx,summary)
   if(problem==='altered')old.data.consolidation.普通.proof.digest='0'.repeat(64)
   else{
    old.data.consolidation.普通.proof=old.data.consolidation.报价.proof
    old.integrity=hash(json([old.data,old.notices]))
   }
   set(ctx,summary,old)
  }
  if(['busy','failed'].includes(problem))fs.unlinkSync(path.join(ctx.center,'state/quote/memory/last-period.json'))
  if(problem==='next-day')t.mock.timers.tick(86400000)
  const next=runDaily(ctx,()=>{if(problem==='failed')throw Error('EIO');return {busy:true}})
  assert.ok(!next.completions?.general,problem)
  const result=cli('full',now+30000000+(problem==='next-day'?86400000:0))
  assert.ok(!result.experience.data?.counts.organized)
  assert.ok(!result.memory.general.complete)
 })
}

for(const defect of ['platform','scope','label','day','wrong-end'])test('A 主管字段待核 '+defect,t=>{
 const x=signed(t),cli=install(x),reg='global/managed-sessions.json'
 cli('--write')
 fs.appendFileSync(x.file,'\n人工工单')
 const before=fs.readFileSync(x.file),all=get(x,reg),bad=structuredClone(all)
 if(defect==='wrong-end')bad.entries[0].platform='claude'
 else delete bad.entries[0][defect]
 set(x,reg,bad)
 cli('--write',now+120000,1)
 const data=get(x,summary).data,m=cli('collect',now+30000000)
 console.log('A partial',defect,data.withdraw,m.data.counts.missing,fs.readFileSync(x.file).equals(before))
 assert.deepEqual(data.withdraw,[])
 assert.ok(m.data.retry&&m.data.counts.missing&&!m.data.counts.organized)
 assert.deepEqual(cli('--read',now+30000000),m)
 assert.deepEqual(fs.readFileSync(x.file),before)
 set(x,reg,all)
 assert.equal(cli('--write',now+180000).counts.organized,1)
 assert.deepEqual(fs.readFileSync(x.file),before)
 set(x,'global/retired-sessions.json',{schema:1,items:[{key:all.entries[0].key,platform:'codex'}]})
 cli('--write',now+240000)
 assert.deepEqual(get(x,summary).data.withdraw,['coordination'])
 assert.match(fs.readFileSync(x.file,'utf8'),/人工工单/)
})

function interrupted(t,required,problem){
 const x=firstUpgrade(t),{ctx,home}=x
 const healthy=required==='quote'?'general':'quote',hits=[]
 fs.unlinkSync(path.join(ctx.center,required==='quote'?'state/quote/':'','memory/last-period.json'))
 function attempt(minute){
  t.mock.timers.setTime(now+60000*minute)
  const failed=runDaily(ctx,(c,a)=>{
   hits.push(a.quote?'quote':'general')
   if(problem==='busy')return {busy:true}
   throw Object.assign(Error('EIO'),{code:'EIO'})
  })
  assert.equal(failed.domains[required].reason,problem==='busy'?'busy':'error')
  assert.deepEqual(failed.completions,{})
  assert.equal(spawnSyncReport({home},now+60000*(minute+1)),1)
  const data=get(ctx,summary).data
  assert.ok(data.retry&&!data.counts.organized)
  return failed.lastValid?.[healthy]
 }
 const pending=attempt(1)
 return {...x,pending,healthy,attempt,hits}
}
for(const required of ['general','quote'])for(const fault of ['busy','EIO']){
 test('B 首次中断补跑 '+required+' '+fault,{skip:!legacy},t=>{
  const {ctx,home,cli,hits,pending,docs,originals}=interrupted(t,required,fault)
  t.mock.timers.setTime(now+180000)
  const done=runDaily(ctx,(c,a)=>{hits.push(a.quote?'quote':'general');return scan(c,a)})
  const status=spawnSyncReport({home},now+240000)
  const morning=cli('full',now+30000000),m=morning.memory
  console.log('B interrupted',required,fault,hits,!!pending,status,m.general.complete,m.quote.complete,morning.experience.data.counts.organized)
  assert.deepEqual(hits,[required,required])
  assert.equal(status,0)
  assert.ok(pending&&done.completions.general&&done.completions.quote)
  assert.ok(m.general.complete&&m.quote.complete)
  assert.equal(morning.experience.data.counts.organized,1)
  assert.deepEqual(morning.experience,cli('--read',now+30000000))
  assert.deepEqual(docs(),originals)
 })
}

for(const change of ['repeat','revoke','source','expired','digest','day','period','manager','report']){
 test('B 中断重核 '+change,{skip:!legacy},t=>{
  const {ctx,home,cli,hits,pending,attempt,signEvent}=interrupted(t,'quote','busy')
  assert.ok(pending?.pending)
  if(change==='repeat')assert.deepEqual(attempt(3),pending)
  if(change==='revoke')signEvent('revoke')
  if(change==='source')set(ctx,groupDocs('coordination')[0].locator.slice(7),'修改来源')
  if(change==='manager')set(ctx,'global/management.json',{...get(ctx,'global/management.json'),daily:false})
  if(change==='period'){
   const p='memory/last-period.json'
   set(ctx,p,{...get(ctx,p),extra:'changed'})
  }
  if(change==='report'){
   const r=get(ctx,summary)
   r.lastValid.普通.digest='f'.repeat(64)
   set(ctx,summary,r)
  }
  if(change==='digest'){
   const r=get(ctx,'state/daily-run.json')
   r.lastValid.general.digest='f'.repeat(64)
   set(ctx,'state/daily-run.json',r)
  }
  const at=now+(change==='day'?86400000:change==='expired'?43200000:300000)
  t.mock.timers.setTime(at)
  const r=runDaily(ctx,(c,a)=>{
   hits.push(a.quote?'quote':'general')
   return change==='day'?{busy:true}:scan(c,a)
  })
  assert.equal(!!r.completions?.general,change==='repeat')
  if(change==='repeat')assert.deepEqual(hits,['quote','quote','quote'])
  const status=spawnSyncReport({home},at+60000,change==='report'?[2]:[0,1])
  assert.equal(status===0,change==='repeat')
  const m=cli('full',at+120000)
  assert.equal(!!m.memory.general.complete,change==='repeat')
  assert.equal(!!m.experience.data?.counts.organized,change==='repeat')
 })
}

for(const required of ['quote','general'])test('B 解除故障前撤销 '+required,{skip:!legacy},t=>{
 const {ctx,cli,hits,signEvent,attempt}=interrupted(t,required,'EIO')
 signEvent('revoke')
 const held=attempt(3)
 assert.equal(!!held,required==='general')
 t.mock.timers.setTime(now+300000)
 const done=runDaily(ctx,(c,a)=>{hits.push(a.quote?'quote':'general');return scan(c,a)})
 assert.deepEqual(hits,[required,required,required])
 assert.equal(!!done.completions.general,required==='general')
 assert.ok(done.completions.quote)
 cli('--write',now+360000,required==='general'?0:1)
 const m=cli('full',now+30000000)
 assert.equal(m.experience.data.counts.organized,0)
 assert.equal(m.memory.general.complete,required==='general')
})

function faultClock(home,version){
 const clock=path.join(home,'clock.mjs'),hit=path.join(home,'read-hits.txt')
 const original=fs.readFileSync(clock,'utf8')
 fs.appendFileSync(clock,"\nimport fs from 'node:fs'\nconst read=fs.readFileSync\n"+
  "fs.readFileSync=function(file,...args){if(String(file).endsWith("+JSON.stringify(version+'.md')+
  ")){fs.appendFileSync("+JSON.stringify(hit)+",'x');throw Object.assign(Error('EIO'),{code:'EIO'})}return read.call(this,file,...args)}")
 return {count:()=>fs.existsSync(hit)?fs.statSync(hit).size:0,clear:()=>fs.writeFileSync(clock,original)}
}
for(const mode of ['write','morning','revoked'])test('逐项原件 EIO '+mode,t=>{
 const x=signed(t),cli=install(x)
 assert.equal(cli('--write').counts.organized,1)
 fs.appendFileSync(x.file,'\n人工工单')
 const file=path.join(x.center,'外置记忆/综合/逐项确认',x.item.version+'.md')
 const before=fs.readFileSync(x.file),body=fs.readFileSync(file),saved=get(x,summary)
 const fault=faultClock(x.home,x.item.version)
 const exit=mode==='morning'?null:spawnSyncReport(x,now+60000)
 const n=fault.count(),read=cli('--read',now+30000000),p=fault.count(),morning=cli('collect',now+30000000)
 const data=read.data
 console.log('confirmation EIO',mode,'hits',n,p-n,fault.count()-p,'exit',exit,'retry',data.retry,'missing',data.counts.missing,'exceptions',data.counts.exceptions,'preserved',fs.readFileSync(x.file).equals(before))
 assert.ok(p>n&&fault.count()>p)
 assert.deepEqual(read,morning)
 if(exit!==null){
  assert.ok(n>0)
  assert.equal(exit,1)
  const savedData=get(x,summary).data
  for(const key of ['organized','missing','exceptions'])assert.equal(savedData.counts[key],data.counts[key])
  assert.deepEqual(savedData.issues,data.issues)
  assert.deepEqual(get(x,summary).lastValid,saved.lastValid)
 }else assert.deepEqual(get(x,summary),saved)
 assert.ok(data.retry&&data.issues.length&&data.counts.exceptions)
 assert.equal(data.counts.missing,1)
 assert.equal(data.counts.organized,0)
 assert.ok(!Object.hasOwn(data.entries,'coordination')&&Object.hasOwn(data.entries,'testing'))
 assert.deepEqual(data.withdraw,[])
 assert.deepEqual(fs.readFileSync(x.file),before)
 assert.deepEqual(fs.readFileSync(file),body)
 if(mode==='revoked')x.event('revoke')
 fault.clear()
 const expected=mode==='revoked'?0:1
 assert.equal(cli('--write',now+30100000).counts.organized,expected)
 assert.equal(cli('collect',now+30200000).data.counts.organized,expected)
 if(expected)assert.deepEqual(fs.readFileSync(x.file),before)
 else assert.ok(!fs.readFileSync(x.file,'utf8').includes(x.item.version))
 assert.match(fs.readFileSync(x.file,'utf8'),/人工工单/)
})

for(const revoke of [false,true])test('旧凭证重核原件 EIO 撤销 '+revoke,{skip:!legacy},t=>{
 const {ctx,home,cli,item,signEvent}=firstUpgrade(t)
 const fault=faultClock(home,item.version),read=fs.readFileSync
 let hits=0
 try{
  fs.readFileSync=function(file,...args){
   if(String(file).endsWith(item.version+'.md')){hits++;throw Object.assign(Error('EIO'),{code:'EIO'})}
   return read.call(this,file,...args)
  }
  const held=runDaily(ctx)
  assert.ok(hits>0&&!held.completions.general&&held.completions.quote)
  assert.ok(held.lastValid.general.pending)
  assert.equal(spawnSyncReport({home},now+120000),1)
 }finally{fs.readFileSync=read}
 if(revoke)signEvent('revoke')
 fault.clear()
 t.mock.timers.setTime(now+180000)
 const done=runDaily(ctx)
 assert.equal(!!done.completions.general,!revoke)
 const report=cli('--write',now+240000,revoke?1:0)
 assert.equal(report.counts.organized,revoke?0:1)
 assert.equal(cli('collect',now+30000000).data.counts.organized,revoke?0:1)
})

for(const defect of ['missing','mismatch','journal','signature'])test('逐项依据异常保全 '+defect,t=>{
 const x=signed(t),{item}=x
 writeReport(x.center,now)
 const before=fs.readFileSync(x.file)
 const pathOf=defect==='journal'||defect==='signature'?'state/rule-decisions/'+item.version+'.json':'外置记忆/综合/逐项确认/'+item.version+'.md'
 const f=path.join(x.center,pathOf),original=fs.readFileSync(f)
 if(defect==='signature'){
  const rows=get(x,pathOf)
  rows[0].signature='invalid'
  set(x,pathOf,rows)
 }else if(defect==='mismatch')fs.appendFileSync(f,'人工修改')
 else fs.unlinkSync(f)
 const {data}=writeReport(x.center,now+1000)
 assert.ok(data.retry&&data.counts.missing===1)
 assert.deepEqual(fs.readFileSync(x.file),before)
 fs.writeFileSync(f,original)
 assert.equal(writeReport(x.center,now+2000).data.counts.organized,1)
})

test('未批准与有效拒绝均不产生回执异常',t=>{
 const x=fixture(t),page=get(x,pageName),item=proposals(page)[0]
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 set(x,'global/rule-confirmation.pub',publicKey.export({type:'spki',format:'pem'}))
 const owner={key:page.owner,platform:'codex',scope:'general'}
 for(const reject of [false,true]){
  if(reject){
   const data={item,decision:'reject',until:'2099-01-01T00:00:00Z'}
   decide(x,owner,page.group,()=>({page,valid:true}),{...data,signature:sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')})
  }
  const result=build(x.center,now)
  assert.equal(result.retry,false)
  assert.equal(result.counts.organized,0)
  assert.equal(result.counts.missing,0)
 }
})

test('夜间与晨报不沿用未核可见性的旧规则缓存，隐藏草稿不能替代有效条款',t=>{
 const x=signed(t),cli=install(x),morning=now+30000000
 const page=get(x,pageName),rel=groupDocs('coordination')[0].locator.slice(7)
 const update=(text,visible=true)=>{
  set(x,rel,text)
  const st=fs.statSync(path.join(x.center,rel),{bigint:true})
  const proof={...page.proof,[rel]:[st.mtimeNs,st.ctimeNs,st.size,st.ino].join('/')}
  const next={...page,proof}
  if(!visible)delete next.visibility
  set(x,pageName,next)
 }
 const hidden='<!-- 草稿\n### 共享 rule hidden group\n- 要点：仅为隔离草稿\n-->'
 update(hidden)
 assert.equal(cli('--write').counts.organized,1)
 fs.appendFileSync(x.file,'\n人工尾注')
 const before=fs.readFileSync(x.file)
 for(const [text,visible] of [[hidden,false],[hidden+'\n<!-- 未闭合',true],[hidden+'\n### 共享 rule new1 group\n- 要点：尚未确认',true]]){
  update(text,visible)
  const result=cli('--write',now+60000,1)
  assert.ok(result.retry&&result.counts.missing>0)
  assert.equal(result.counts.organized,0)
  const read=cli('--read',morning)
  assert.deepEqual(read,cli('collect',morning))
  assert.equal(read.night,'未完整')
  assert.doesNotMatch(JSON.stringify(read),/隔离草稿|尚未确认/)
  assert.deepEqual(fs.readFileSync(x.file),before)
 }
 update(hidden)
 assert.equal(cli('--write',now+120000).counts.organized,1)
 assert.equal(cli('collect',morning).data.counts.organized,1)
 assert.match(fs.readFileSync(x.file,'utf8'),/人工尾注/)
})

test('零点受管入口分域授权，重试仍查原操作。无身份、失联和单域失败保留另一域及总结',t=>{
 const {ctx,b,cli}=dualRoot(t)
 const calls=[],receipts=new Map(),cycles=[]
 let bad=true,reply=false,denied=false
 const adapter={exclusive(scope,fn){
  const {domain,cycle}=scope
  assert.equal(scope.manager,b.key);cycles.push(domain)
  if(domain==='quote'&&bad)throw Error('restricted')
  const actor=hash('managed')
  const evidence=hash('original-'+domain)
  const item={domain,cycle,platform:'codex',origin:hash('same'),owner:hash('manager'),subject:hash('subject'),
   version:hash('input'),action:'defect',kind:'rule',evidence,
   analysis:{schema:1,intent:'night',source:evidence,facts:['规则证据不同'],requirements:['核对例外'],
    evidence:['核准本域变动'],inferences:[],conflicts:[],unknowns:[]}}
  return fn({...scope,current:true,authenticated:!denied,actor,held:()=>true,
   delta(d,c,pending){
    assert.equal(d,domain);assert.equal(c,cycle)
    const op=pending.find(x=>x.origin===item.origin)?.operation
    if(op)assert.equal(receipts.get(op).domain,d)
    return {domain,cycle,complete:true,items:op?[]:[item]}
   },
   authorize(x){return {...x,cycle,actor,grant:hash('scope-'+domain),current:true,originalOwner:x.owner}},
   invokeOnce(x){
    assert.equal(x.domain,domain);assert.equal(receipts.has(x.operation),false)
    calls.push(domain)
    receipts.set(x.operation,{...x,status:'recorded',cycle,receipt:hash('receipt'+domain),delivered:true})
    if(domain==='general')throw Error('lost')
   },
   readBack(x){return reply?receipts.get(x.operation):null}
  })
 }}
 const start=runDaily(ctx,(c,a)=>a.quote?{busy:true}:scan(c,a),adapter)
 assert.equal(start.night.general.connection,'managed')
 assert.equal(start.night.general.requested,1)
 assert.equal(start.night.quote.unavailable,true)
 assert.deepEqual(calls,['general'])
 bad=false;reply=true
 const after=runDaily(ctx,(c,a)=>a.quote?{busy:true}:scan(c,a),adapter)
 assert.equal(after.domains.general.outcome,'skipped')
 assert.equal(after.night.quote.requested,1)
 assert.deepEqual(calls,['general','quote'])
 const healed=runDaily(ctx,(c,a)=>{assert.ok(a.quote);return scan(c,a)},adapter)
 assert.equal(healed.outcome,'completed')
 assert.equal(healed.night.general.requested,1)
 assert.equal(healed.night.quote.requested,1)
 assert.equal(receipts.size,2)
 const report=cli('full',now+30000000)
 assert.equal(report.memory.night.general.requested,1)
 assert.equal(report.memory.night.quote.requested,1)
 assert.equal(report.memory.night.general.closed,0)
 assert.equal(typeof report.experience.night,'string')
 denied=true
 const lost=runDaily(ctx,()=>assert.fail('重复巩固'),adapter)
 assert.deepEqual(calls,['general','quote'])
 assert.ok(lost.night.general.unavailable&&lost.night.quote.unavailable)
 assert.equal(cycles.length,8)
})

for(const fault of ['self','accepted','returned','clash','half','item','reviewer','subject',
 'post-fail','post-mark','grant','copy-grant','handoff-close','handoff-next'])test('零点受管双域独验反例。同一安装程序先核原号，单侧假独验不污染另一侧 '+fault,async t=>{
 const invalid=['returned','half','subject','post-mark','copy-grant','handoff-next'].includes(fault)?'quote':'general',valid=invalid==='general'?'quote':'general'
 const flipped=['reviewer','subject'].includes(fault),post=fault.startsWith('post-')
 const grant=fault.endsWith('grant')
 const handoff=fault.startsWith('handoff-'),approved=[]
 const refused=handoff||flipped||grant||['self','clash','half','item'].includes(fault)
 const corrected=fault==='item'
 const {ctx,b,cli,docs,originals}=dualRoot(t)
 const installed=process.env.KEEPER_PACKAGE
 const daily=installed?(await import(pathToFileURL(path.join(installed,'scripts/daily-memory.mjs')).href)).runDaily:runDaily
 const calls=[],reads=[]
 const code=(d,n)=>hash(d+' version '+n)
 let dayIndex=0
 const adapter={exclusive(scope,fn){
  const {domain:d,cycle}=scope
  assert.equal(scope.manager,b.key)
  const actor=hash('domain manager '+d)
  let lost=false
  const changing=d===valid||fault==='copy-grant'||dayIndex>=2+Number(grant)&&fault!=='handoff-close'||!post&&!refused
  const version=dayIndex>0&&changing?2:1
  const evidence=code(d,'proof'+version)
  const sample={domain:d,cycle,platform:'codex',origin:hash(d+' discrepancy'),owner:hash(d+' owner'),
   subject:hash(d+' subject'),kind:'runtime',version:code(d,version),action:'defect',evidence,
   ...version===2&&{resolves:code(d,'proof1')},
   analysis:{schema:1,intent:'night',source:evidence,facts:['缺确认'],requirements:['独立复验'],inferences:[],
    evidence:['本域脱敏回执'],unknowns:[],conflicts:[]}}
  return fn({...scope,authenticated:true,current:true,actor,held:()=>true,
   delta:()=>({domain:d,cycle,complete:true,items:[sample]}),
   authorize:x=>({...x,cycle,actor,current:!lost,grant:hash('domain '+d),originalOwner:x.owner}),
   invokeOnce:x=>{calls.push([dayIndex,d,x.attempt])},
   readBack(x){
    reads.push([dayIndex,d,x.attempt])
    const make=k=>hash(x.operation+k),tree=(x.attempt===1?'a':'b').repeat(40)
    const r={cycle,operation:x.operation,owner:x.owner,version:x.version,receipt:make('receipt'),status:'recorded',
     repair:make('repair'),delivered:true,passed:true,paired:true,selftest:make('selftest'),independent:make('qa'),
     reviewer:make('reviewer'),coverageComplete:true,tree}
    r.review={id:x.id,tree,version:x.version,reviewer:r.reviewer,release:make('release'),
     selftest:r.selftest,independent:r.independent,checks:[{id:make('assertion'),basis:'observed',tree,passed:true,
      change:true,independent:true,evidence:d===invalid&&fault==='self'?r.selftest:make('detail')}]}
    if(!dayIndex&&!refused&&!post)r[fault]=make('auxiliary')
    if(d===invalid){
     if(!dayIndex&&(grant||fault==='clash'))r.accepted=r.selftest
     if(handoff){
      const item=r.review.checks[0]
      r.reviewer=r.review.reviewer=make(dayIndex?'reviewer':'first-issuer')
      if(!dayIndex||fault==='handoff-next')item.reviewer=r.reviewer
      item.receipt=make('item-receipt')
      if(fault==='handoff-next'){
       item.basis='carried';item.change=false;item.tree='d'.repeat(40)
       item.prior={...item,subject:x.subject,version:x.version,receipt:make('previous')}
      }
      if(!dayIndex)delete item.passed
     }
     if(flipped){
      const row={id:make('scope'),change:false,independent:true,passed:true,evidence:make('original'),
       receipt:make('check-receipt'),tree:'d'.repeat(40)}
      const prior={...row,reviewer:r.reviewer,subject:x.subject,version:x.version,receipt:make('prior')}
      if(!dayIndex)prior[fault]=make('mismatch')
      r.review.checks.push({...row,basis:'carried',prior})
     }
     if(post&&dayIndex===1){
      if(fault==='post-mark')r.accepted=make('late')
      r.review.checks.push({...r.review.checks[0],id:make('additional'),passed:false,
       evidence:make('failed'),receipt:make('extra')})
     }
     if(!dayIndex&&fault==='half')r.helpers=[{returned:make('orphan')}]
     if(corrected){
      r.review.checks[0].evidence=make(dayIndex?'new':'former')
      r.review.checks.push({...r.review.checks[0],id:make('later'),passed:dayIndex>0,
       evidence:make(dayIndex?'confirmed':'rejected')})
     }
    }
    const alias=grant?'approval':post?(fault==='post-mark'?'late':'failed'):corrected?'rejected':'auxiliary'
    if(dayIndex>(d!==invalid?0:grant?2:corrected||post||flipped||handoff?1:0))Object.assign(r,{recurred:x.attempt===1&&(d!==invalid||fault!=='handoff-close'),
     followup:make(d!==invalid?'check':alias)})
    return r
   },
   confirmCorrection(x,c,replacement){
    approved.push(dayIndex)
    assert.ok((corrected||grant||handoff)&&d===invalid)
    lost=grant&&dayIndex===1
    return {id:x.id,owner:x.owner,operation:x.operation,receipt:x.receipt,domain:d,version:x.version,
     current:true,approved:true,cycle:c,rejected:x.refusal.material,replacement,
     reviewer:hash(x.operation+'reviewer'),approval:hash(x.operation+(grant&&!lost?'new approval':'approval'))}
   }
  })
 }}
 const history=[]
 for(dayIndex=0;dayIndex<=2+Number(grant);dayIndex++){
  if(dayIndex)t.mock.timers.tick(86400000)
  const event=daily(ctx,undefined,adapter)
  assert.equal(event.night.general.connection,'managed')
  assert.equal(event.night.quote.connection,'managed')
  assert.equal(event.night[invalid].closed,0)
  const waiting=grant?dayIndex===2&&fault==='grant':corrected?dayIndex===1:!refused&&!dayIndex
  assert.equal(event.night[invalid].waiting,Number(waiting))
  if(!waiting&&!(grant&&dayIndex===2))assert.ok(event.night[invalid].failures)
  assert.equal(event.night[valid].closed,dayIndex>=2?1:0)
  const status=cli('full',now+86400000*dayIndex+30000000).memory.night
  assert.equal(status[invalid].closed,0)
  assert.equal(status[invalid].waiting,Number(waiting))
  assert.equal(status[valid].closed,dayIndex>=2?1:0)
  history.push([status[invalid].failures,status[invalid].closed,status[valid].closed])
 }
 if(handoff)assert.deepEqual(approved,[])
 assert.deepEqual(calls,[[0,'general',1],[0,'quote',1],[1,valid,2]])
 assert.deepEqual(docs(),originals)
 t.diagnostic(JSON.stringify({invalid,valid,fault,calls,reads,history}))
})
