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
