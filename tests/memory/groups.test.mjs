import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture,countReads} from '../support/fixture.mjs';
import {set} from '../../scripts/engine/core.mjs';
import {init,hook} from '../../scripts/init-session.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {groupDocs,groupFile} from '../../scripts/sessions/groups.mjs';
import {syncGroupIndex} from '../../scripts/reports/group-index.mjs';

function world(t){
  const f=fixture(t),{ctx,b,put}=f;
  ctx.testThread='unit-session';
  const list=[];
  function pin(s,project,previousProject){
    const {platform,label,scope,key}=s;
    list.push({platform,label,scope,key,day:'2026-12-29',project,previousProject});
    return s;
  }
  function create(session,name='综合',previousProject){
    const cwd=path.join(ctx.project,name);
    fs.mkdirSync(cwd,{recursive:true});
    return pin(init(ctx,{session,cwd}),['综合','报价'].includes(name)?undefined:name,previousProject);
  }
  pin(b);
  const dev=create('dev'),review=create('review'),tester=create('tester');
  const child=create('child','开发'),peer=create('peer','开发'),active=create('active','测试');
  const retired=create('history','测试','旧测试'),other=create('other','飞书');
  const quote=create('quote','报价'),compare=create('compare','报价');
  const group=(id,owner,...members)=>({id,owner:owner.key,members:members.map(x=>x.key)});
  const groups=[group('coordination',b,dev,review,tester),group('development',dev,review),
    group('testing',tester),group('quote',quote,compare)];
  set(ctx,'global/managed-sessions.json',{schema:1,entries:list});
  set(ctx,'global/management.json',{schema:1,key:b.key,platform:'codex',daily:true,access:'all-sessions'});
  set(ctx,groupFile,{schema:1,groups});
  for(const {id} of groups)if(id!=='quote'){
    for(const d of groupDocs(id))put('center',d.locator.slice(7),'# '+d.name+'\n');
  }
  const view=(s,opts={})=>{
    ctx.testThread=s;
    try{return resolve(ctx,{lessons:true,...opts});}finally{ctx.testThread='unit-session';}
  };
  const change=(m,file,body)=>put('center',m.folder+'/'+file,body);
  change(dev,'RULES.md','# 个人要求\n- 不得分发\n## 组内共享规则\n- 交付前回归测试\n- 本次临时处理\n## 后续\n- 未公开事项\n');
  change(child,'memory.md','- @fact lesson sourcecheck\n- 私人原文\n');
  change(child,'inbox.md','- @fact lesson rulechanges\n');
  return {...f,dev,review,tester,child,peer,active,retired,other,quote,compare,view,change,groups,list,create};
}
test('质检成员在受限同步后与开发使用相同来源，历史路径不继承',t=>{
  const {ctx,create,list,view,read,child}=world(t);
  const qa=create('formal-review','质检');
  create('past-review','质检','旧组');
  set(ctx,'global/managed-sessions.json',{schema:1,entries:list});
  syncGroupIndex(ctx);
  const src=x=>read(x.folder+'/sources.json');
  assert.deepEqual(src(qa).groupDocs,['development']);
  assert.deepEqual(src(qa).ids,src(child).ids);
  assert.deepEqual(view('formal-review').groups[0].documents,view('child').groups[0].documents);
  assert.equal(view('past-review').groups,undefined);
});
test('按工作区和稳定编号归组，开发、测试、报价独立，兼任主对话不跨组传播',t=>{
  const {ctx,view,dev,peer,read,content}=world(t);
  const rows=syncGroupIndex(ctx);
  assert.equal(rows.length,4);
  assert.deepEqual(view('dev').groups.map(g=>[g.role,g.id]),[['member','coordination'],['owner','development']]);
  for(const [s,ids] of [['active',['TS01','TS02']],['child',['D01','D02']],['compare',['Q01','Q02']],['unit-session',['CG01','CG02']]]){
    const {result,reads}=countReads(()=>view(s));
    assert.deepEqual(result.groups[0].documents.map(d=>d.id),ids);
    assert.ok(ids.every(id=>result.scopeIds.includes(id)));
    assert.ok(!reads.some(r=>/(?:RULES|memory|inbox)\.md$/.test(r)));
  }
  for(const s of ['history','other'])assert.equal(view(s).groups,undefined);
  const start=hook(ctx,{source:'resume',session_id:'peer'}).hookSpecificOutput.additionalContext;
  assert.match(start,/D01、D02/);
  assert.match(start,/--lessons/);
  assert.deepEqual(hook(ctx,{source:'startup',session_id:'child',agent_id:'agent'}),{});
  assert.deepEqual(read(peer.folder+'/sources.json').groupDocs,['development']);
  assert.deepEqual(read(dev.folder+'/sources.json').groupDocs,['coordination','development']);
  const text=content('management/主从对话.md');
  syncGroupIndex(ctx);
  assert.equal(content('management/主从对话.md'),text);
});
test('常规扫描自动向同组下发经验，未确认项只回传主对话，编辑后停用过期内容',t=>{
  const {ctx,view,change,dev,child,put,content}=world(t);
  scan(ctx);
  scan(ctx,{quote:true});
  const first=view('peer'),g=first.groups[0];
  assert.deepEqual(g.rules,['交付前回归测试']);
  assert.equal(g.experiences.length,1);
  assert.equal(g.experiences[0].authorizesAction,false);
  assert.equal(g.feedback,undefined);
  assert.equal(view('dev').groups[1].feedback.length,1);
  for(const s of ['unit-session','compare','active'])assert.deepEqual(view(s).groups[0].experiences,[]);
  assert.doesNotMatch(content('外置记忆/开发与质检/共享经验.md'),/私人原文|不得分发|未公开|本次临时/);
  if(first.contextKey)assert.equal(view('peer',{seen:first.contextKey}).reused,true);
  change(dev,'RULES.md','## 组内共享规则\n- 变更后分发\n');
  assert.equal(view('peer').groups[0].pendingRefresh,true);
  syncGroupIndex(ctx);
  assert.deepEqual(view('peer').groups[0].rules,['变更后分发']);
  put('center',g.documents[0].locator.slice(7),'# 新版原件\n');
  const newer=view('peer').groups[0];
  assert.notEqual(newer.documents[0].version,g.documents[0].version);
  assert.equal(newer.pendingRefresh,true);
  change(child,'memory.md','# 已撤回\n');
  scan(ctx);
  assert.deepEqual(view('peer').groups[0].experiences,[]);
});
test('撤销绑定、停用或新增业务成员后重建共享范围，人工改动受保护',t=>{
  const {ctx,view,child,list,create,put,content}=world(t);
  scan(ctx);
  assert.equal(view('peer').groups[0].experiences.length,1);
  set(ctx,'global/retired-sessions.json',{schema:1,items:[{platform:'codex',key:child.key}]});
  assert.equal(view('peer').groups[0].pendingRefresh,true);
  syncGroupIndex(ctx);
  assert.deepEqual(view('peer').groups[0].experiences,[]);
  create('new-project','开发');
  set(ctx,'global/managed-sessions.json',{schema:1,entries:list.filter(x=>x.key!==child.key)});
  syncGroupIndex(ctx);
  assert.deepEqual(view('new-project').groups[0].rules,['交付前回归测试']);
  const name='外置记忆/开发与质检/共享经验.md';
  put('center',name,'留给用户的原件\n');
  assert.throws(()=>syncGroupIndex(ctx),/人工修改/);
  assert.equal(content(name),'留给用户的原件\n');
});

import {generateKeyPairSync,sign} from 'node:crypto'
import {ruleDecision} from '../../scripts/memory/group-sync.mjs'
import {resolveBinding} from '../../scripts/catalog/access.mjs'
function decisionLab(t){
 const w=world(t),{ctx,put}=w
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 put('center','global/rule-confirmation.pub',publicKey.export({type:'spki',format:'pem'}))
 scan(ctx)
 function decision(event,session='dev',group='development'){
  ctx.testThread=session
  try{return ruleDecision(ctx,resolveBinding(ctx),group,event)}finally{ctx.testThread='unit-session'}
 }
 const signed=(item,decision='approve',until='2099-01-01T00:00:00Z')=>{
  const data={item,decision,until}
  return {...data,signature:sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')}
 }
 return {...w,decision,signed}
}
test('逐项确认正例，经验、候选与正式分栏，撤销后重刷不复活',t=>{
 const {ctx,view,decision,signed}=decisionLab(t)
 const [{item,stage}]=decision()
 assert.equal(stage,'候选')
 assert.doesNotMatch(JSON.stringify(item),/私人原文|未公开|child|会话编号/)
 const peer=()=>view('peer').groups[0]
 assert.ok(!peer().rules.includes(item.text))
 const ok=signed(item)
 decision(ok)
 assert.equal(decision(ok).repeat,true)
 assert.equal(decision()[0].stage,'正式')
 const key=view('peer').contextKey
 assert.equal(peer().rules.filter(x=>x===item.text).length,1)
 assert.ok(peer().confirmed.every(x=>!x.authorizesAction))
 assert.ok(!view('active').groups[0].rules.includes(item.text))
 assert.ok(!view('review').groups[0].rules.includes(item.text))
 const revoke=signed(item,'revoke')
 decision(revoke)
 assert.equal(decision(revoke).repeat,true)
 assert.ok(!view('peer',{seen:key}).reused)
 assert.throws(()=>decision(ok))
 for(let i=0;i<2;i++){
  scan(ctx)
  assert.ok(!peer().rules.includes(item.text))
  assert.ok(peer().rules.includes('交付前回归测试'))
  assert.equal(peer().experiences.length,1)
 }
})
test('逐项确认拒绝越权、代批、扩域、改文、旧版本、过期、拒绝后重放',t=>{
 const {decision,signed,change,child,ctx}=decisionLab(t)
 const [{item}]=decision()
 const ok=signed(item)
 assert.throws(()=>decision(ok,'peer'))
 assert.throws(()=>decision(ok,'dev','testing'))
 assert.throws(()=>decision({...ok,signature:''}))
 for(const diff of [{text:'替换'},{scope:'全部'},{version:'0'.repeat(64)},{group:'testing'}]){
  assert.throws(()=>decision(signed({...item,...diff})))
 }
 assert.throws(()=>decision(signed(item,'approve','2020-01-01T00:00:00Z')))
 decision(signed(item,'reject'))
 assert.throws(()=>decision(ok))
 change(child,'memory.md','无可用事实')
 scan(ctx)
 assert.deepEqual(decision(),[])
 assert.throws(()=>decision(ok))
})
test('撤销遇原件人工编辑，先停用，保留原文',t=>{
 const {decision,signed,ctx,view}=decisionLab(t)
 const [{item}]=decision()
 decision(signed(item))
 const f=path.join(ctx.center,'外置记忆/开发与质检/逐项确认',item.version+'.md')
 fs.appendFileSync(f,'人工注释')
 assert.throws(()=>decision(signed(item,'revoke')),/人工/)
 assert.ok(fs.readFileSync(f,'utf8').includes('人工注释'))
 assert.ok(!view('peer').groups[0].rules.includes(item.text))
})

test('正式版本过期、撤销后重启及外来快照不会恢复条款',async t=>{
 const {decision,signed,ctx,view,dev,change}=decisionLab(t)
 const [{item}]=decision()
 const now=Date.now
 const grant=signed(item,'approve',new Date(now()+60000).toISOString())
 decision(grant)
 const key=view('peer').contextKey
 try{
  Date.now=()=>now()+120000
  assert.ok(!view('peer',{seen:key}).reused)
  assert.ok(!view('peer').groups[0].rules.includes(item.text))
 }finally{Date.now=now}
 decision(signed(item,'revoke'))
 const {safe}=await import('../../scripts/transfer/snapshot.mjs')
 assert.throws(()=>safe('advice/开发与质检/逐项确认/'+item.version+'.md',Buffer.from('x')))
 const {effective}=await import('../../scripts/memory/promotions.mjs?restart')
 const page=JSON.parse(fs.readFileSync(path.join(ctx.center,'state/group-memory/development-shared.json')))
 assert.deepEqual(effective(ctx,page),[])
 change(dev,'RULES.md','## 组内共享规则\n- 已有独立批准\n')
 scan(ctx)
 assert.throws(()=>decision(grant))
 assert.deepEqual(view('peer').groups[0].rules,['已有独立批准'])
})

import {spawnSync} from 'node:child_process'
import {readGroups} from '../../scripts/memory/group-sync.mjs'
function restoredCount(ctx){
  const js=[
   "import fs from 'node:fs'",
   "import {resolve} from './scripts/resolve-rules.mjs'",
   "const ctx=JSON.parse(fs.readFileSync(0,'utf8'))",
   "if(ctx.self!==false)throw Error('isolated only')",
   "const r=resolve({...ctx,testThread:'peer'},{lessons:true})",
   "console.log(JSON.stringify(r.groups?.find(g=>g.id==='development')?.confirmed?.length||0))"
  ].join('\n')
  const result=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',js],{input:JSON.stringify(ctx),encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  return JSON.parse(result.stdout)
 }
test('A 同步主管暂缺不撤组，恢复依当前证据，正式停用清除',t=>{
 const {ctx,decision,signed,view,dev,peer,read,content}=decisionLab(t)
 const [{item}]=decision()
 decision(signed(item))
 const cached={...peer,groupRoles:{development:'member'}}
 const restart=()=>restoredCount(ctx)
 assert.equal(restart(),1)
 const active=view('peer'),reg='global/managed-sessions.json',registry=read(reg),cfg=read(groupFile)
 assert.ok(active.groups[0].confirmed.length)
 const bytes=()=>['state/group-memory/development-shared.json','state/group-memory/development-owner.json','外置记忆/开发与质检/共享经验.md'].map(content)
 const prior=bytes()
 const missing={...registry,entries:registry.entries.filter(e=>e.key!==dev.key),missing:[{key:dev.key,scope:'general'}]}
 set(ctx,groupFile,{...cfg,groups:cfg.groups.filter(g=>g.id!=='development')})
 assert.throws(()=>scan(ctx),/待检名单|遗漏/)
 assert.deepEqual(bytes(),prior)
 set(ctx,reg,missing)
 let error
 try{scan(ctx)}catch(e){error=e}
 console.log('A scan blocked',!!error,'shared preserved',JSON.stringify(bytes())===JSON.stringify(prior))
 assert.match(error?.message||'',/失联/)
 assert.deepEqual(bytes(),prior)
 for(const listed of [false,true]){
  if(listed)set(ctx,groupFile,cfg)
  assert.throws(()=>syncGroupIndex(ctx),/失联/)
  assert.throws(()=>scan(ctx),/失联/)
  assert.deepEqual(bytes(),prior)
  assert.ok(!readGroups(ctx,cached,true).some(g=>g.confirmed?.length))
  const current=view('peer',{seen:active.contextKey})
  assert.ok(!current.reused&&!current.groups?.some(g=>g.id==='development'))
  assert.equal(restart(),0)
 }
 set(ctx,reg,registry)
 scan(ctx)
 assert.ok(view('peer').groups[0].confirmed.some(c=>c.version===item.version))
 assert.equal(restart(),1)
 set(ctx,groupFile,{...cfg,groups:cfg.groups.filter(g=>g.id!=='development')})
 set(ctx,'global/retired-sessions.json',{schema:1,items:[{key:dev.key,platform:'codex'}]})
 scan(ctx)
 assert.ok(!view('peer').groups?.some(g=>g.id==='development'))
 assert.ok(!readGroups(ctx,cached,true).some(g=>g.confirmed?.length))
 assert.equal(read('state/group-memory/development-shared.json').owner,'')
 assert.equal(restart(),0)
 console.log('A sync recovered and retired, stale cache denied')
})

for(const configured of [true,false])for(const sequence of ['scan','sync','both','platform','wrong-end'])test('A 登记缺行 '+configured+' '+sequence,t=>{
 const {ctx,decision,signed,view,dev,content,read}=decisionLab(t)
 const [{item}]=decision();decision(signed(item))
 syncGroupIndex(ctx)
 const reg='global/managed-sessions.json',cfg=read(groupFile),all=read(reg)
 const files=['state/group-memory/development-shared.json','state/group-memory/development-owner.json','外置记忆/开发与质检/共享经验.md','management/主从对话.md']
 fs.appendFileSync(path.join(ctx.center,files[3]),'\n人工工单\n')
 const bytes=()=>files.map(content),before=bytes(),cache=view('peer').contextKey
 const partial=['platform','wrong-end'].includes(sequence)
 set(ctx,reg,{...all,entries:all.entries.flatMap(p=>p.key!==dev.key?[p]:partial?[{...p,platform:sequence==='platform'?undefined:'claude'}]:[])})
 if(!configured)set(ctx,groupFile,{...cfg,groups:cfg.groups.filter(g=>g.id!=='development')})
 const ops={scan:()=>scan(ctx),sync:()=>syncGroupIndex(ctx)}
 const blocked=[]
 for(const op of partial||sequence==='both'?['scan','sync','scan']: [sequence]){
  try{ops[op]();blocked.push(false)}catch(e){blocked.push(/失联|缺项|遗漏|身份/.test(e.message))}
 }
 const same=bytes().filter((x,i)=>x===before[i]).length
 console.log('A absent',configured,sequence,'blocked',blocked,'unchanged',same)
 assert.ok(blocked.every(Boolean))
 assert.equal(same,4)
 assert.equal(restoredCount(ctx),0)
 const suspended=view('peer',{seen:cache})
 assert.ok(!suspended.reused&&!suspended.groups?.some(g=>g.id==='development'))
 set(ctx,reg,all)
 if(!configured){
  assert.throws(ops.sync,/遗漏|缺项/)
  assert.deepEqual(bytes(),before)
  set(ctx,groupFile,cfg)
 }
 ops.scan();ops.sync()
 assert.ok(view('peer').groups[0].confirmed.some(c=>c.version===item.version))
 assert.equal(restoredCount(ctx),1)
 assert.match(content(files[3]),/人工工单/)
 set(ctx,'global/retired-sessions.json',{schema:1,items:[{key:dev.key,platform:'codex'}]})
 ops.scan();ops.sync()
 assert.equal(read(files[0]).owner,'')
 assert.equal(restoredCount(ctx),0)
 assert.ok(!view('peer').groups?.some(g=>g.id==='development'))
})

for(const target of ['original','audit','key','revoke'])test('逐项原件缓存及决定故障 '+target,t=>{
 const {ctx,decision,signed,view}=decisionLab(t)
 const [{item}]=decision()
 decision(signed(item))
 const seen=view('peer').contextKey
 const suffix=target==='audit'?item.version+'.json':target==='key'?'rule-confirmation.pub':item.version+'.md'
 const read=fs.readFileSync
 let hits=0
 const revoke=signed(item,'revoke')
 try{
  fs.readFileSync=function(file,...args){
   if(String(file).endsWith(suffix)){hits++;throw Object.assign(Error('EIO'),{code:'EIO'})}
   return read.call(this,file,...args)
  }
  const held=view('peer',{seen})
  assert.ok(hits>0&&held.limited&&!held.contextKey&&!held.reused)
  assert.ok(held.groups[0].pendingRefresh&&!held.groups[0].confirmed)
  if(target==='revoke'){
   assert.throws(()=>decision(revoke),/EIO/)
   assert.equal(restoredCount(ctx),0)
  }
 }finally{fs.readFileSync=read}
 assert.equal(restoredCount(ctx),target==='revoke'?0:1)
 if(target==='revoke'){
  assert.ok(decision(revoke).repeat)
  assert.ok(!view('peer').groups[0].confirmed)
 }
})
