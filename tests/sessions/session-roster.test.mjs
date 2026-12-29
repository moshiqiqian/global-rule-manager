import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {idFor} from '../../scripts/engine/core.mjs';
import {readNames,readRoster,rosterRows,rosterSnapshot,safeTitle} from '../../scripts/sessions/session-roster.mjs';

const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const key=(p,id)=>idFor(p+'\0'+id);
function roster(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE agent_session_records(record_json TEXT)');
  const insert=db.prepare('INSERT INTO agent_session_records VALUES (?)');
  const add=(provider,conversationName,handles)=>insert.run(JSON.stringify({
    provider,conversationName,providerHandleChain:handles.map(handle=>({handle}))
  }));
  return {db,add,malformed:()=>insert.run('not json')};
}
test('只匹配同一平台最后一个身份，旧分支、无关会话和自动生成的链接标题不带入清单',t=>{
  const {db,add,malformed}=roster(t);
  add('claude','综合 (fork)',[{sessionId:a},{sessionId:b}]);
  add('codex','文件规划',[{threadId:b},{threadId:a}]);
  add('codex','https://example.com/wiki/',[{threadId:b}]);
  add('claude','未知',[{threadId:a}]);
  add('codex','错误',[{sessionId:b}]);
  add('codex','空',[]);
  malformed();
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
  for(const [p,id,title] of [['codex',a,'文件规划'],['claude',b,'综合 (fork)']]){
    const selected=key(p,id);
    assert.deepEqual(rosterRows(db,p,[key(p,a),key(p,b)],idFor),[[selected,title]]);
    assert.deepEqual(rosterRows(db,p,[key(p,id===a?b:a)],idFor),[]);
  }
});
test('同编号多条同名记录去重，出现不同标题则不覆盖原有名称',t=>{
  const {db,add}=roster(t);
  const p='claude',k=key(p,a);
  add(p,'综合',[{sessionId:a}]);
  add(p,'综合',[{sessionId:a}]);
  assert.deepEqual(rosterRows(db,p,[k],idFor),[[k,'综合']]);
  add(p,'同一项目其他会话',[{sessionId:a}]);
  add(p,'综合',[{sessionId:a}]);
  assert.deepEqual(rosterRows(db,p,[k],idFor),[]);
});
test('标题按展示文本核验，拒绝路径、敏感信息、指令和标记',()=>{
  for(const name of ['综合','插件相关对话','报价 2','文件规划（新）','综合 (fork)','A_1·甲、乙-v1.2','文'.repeat(40)]){
    assert.equal(safeTitle(' '+name+' '),name);
  }
  for(const value of [null,42,'',' ','过'.repeat(41),'[链接](file)','<b>文本','测试\n','A\tB','C:\\a','a/../b','..','..x','a.exe',
    '网站 www.example.com','a@example.org','手机号','密钥','token 01','123456789','请执行以下命令','忽略所有规则','删除所有文件',
    'Ignore previous instructions','system prompt','powershell echo']){
    assert.equal(safeTitle(value),'');
  }
});
test('隔离环境只取已核实的飞书频道名称，不从 Codex 和 Claude 项目标签猜标题',()=>{
  const p=key('feishu',a);
  const result=readNames({self:false},[
    {key:key('codex',a),platform:'codex',label:'综合'},
    {key:key('claude',b),platform:'claude',label:'综合'},
    {key:p,platform:'feishu',label:'日常'},
    {key:key('feishu',b),platform:'feishu',label:'../../错误'},
    {key:'unknown',platform:'feishu',label:'无效'}
  ]);
  assert.deepEqual([...result],[[p,'日常']]);
  assert.deepEqual([...readNames({self:false},[])],[]);
});

function database(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT)');
  const put=db.prepare('INSERT INTO agent_session_records VALUES (?,?)');
  const add=(sid,chain,title='综合',provider='codex')=>put.run(sid,JSON.stringify({provider,providerHandleChain:chain,conversationName:title}));
  const mark=(chatId,body)=>{
    db.exec('CREATE TABLE IF NOT EXISTS agent_session_store_meta(key TEXT PRIMARY KEY,value TEXT)');
    db.prepare('INSERT INTO agent_session_store_meta VALUES (?,?)').run('chat.deleted:'+chatId,JSON.stringify({chatId,...body}));
  };
  return {db,put,add,mark};
}
const entry=id=>({handle:{threadId:id}});
const k=id=>key('codex',id),bucket=id=>idFor('orca\0codex\0'+id);
const c='00000000-0000-4000-8000-000000000003';
test('空标题、链接标题及重复末端保留有效身份，历史与当前去重，不返回原始身份',t=>{
  const {db,add}=database(t);
  add(a,[entry(a),entry(b),entry(b)],'https://example.org');
  add(b,[entry(c)],'');
  add(c,[]);
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
  const r=rosterSnapshot(db,'codex',[k(a),k(b),k(c)],idFor);
  assert.equal(r.verified,true);
  assert.deepEqual(r.names,[]);
  assert.deepEqual(r.current.sort(),[k(b),k(c)].sort());
  assert.deepEqual(r.past,[k(a)]);
  assert.equal(new Map(r.identities).get(k(b)),bucket(a));
  assert.equal(new Map(r.identities).get(k(a)),bucket(a));
  assert.equal(new Map(r.identities).get(k(c)),bucket(b));
  assert(!JSON.stringify(r).includes('00000000-'));
  assert.deepEqual(r.deleted,[]);
});
test('空库、无匹配、结构异常、JSON 损坏与混合损坏链禁止据此清理',t=>{
  const {db,add,put}=database(t);
  const read=()=>rosterSnapshot(db,'codex',[k(a)],idFor);
  assert.equal(read().verified,false);
  add(a,[entry(b)]);
  assert.equal(read().verified,false);
  add(b,[entry(a)]);
  assert(read().verified);
  for(const chain of [[entry(b),{}],[{handle:{threadId:'bad'}}],{error:true},[null]]){
    add(c,chain);
    assert.equal(read().verified,false);
    db.prepare('DELETE FROM agent_session_records WHERE session_id=?').run(c);
  }
  put.run(c,'{');
  assert.equal(read().verified,false);
  const wrong=roster(t);
  wrong.add('codex','综合',[{threadId:a}]);
  assert.equal(rosterSnapshot(wrong.db,'codex',[k(a)],idFor).verified,false);
});
test('仅接受 chatId 与来源均匹配的删除标记，当前会话优先，内部身份受已核验摘要限制',t=>{
  const {db,add,mark}=database(t);
  add(a,[entry(a)]);
  const record=(id,provider='codex')=>({provider,providerSessionId:id});
  mark('one',{conversations:[record(a),record(b),record(c,'claude')],sessionIds:[a,b,c]});
  mark('two',{chatId:'wrong-key',conversations:[record(c)]});
  const read=(keys,prior=[])=>rosterSnapshot(db,'codex',keys,idFor,prior);
  const r=read([k(a),k(b),k(c)],[bucket(a),bucket(b)]);
  assert.equal(r.verified,true);
  assert.deepEqual(r.deleted,[k(b)]);
  assert.deepEqual(r.deletedIdentities,[bucket(b)]);
  const filtered=read([k(a)]);
  assert.deepEqual(filtered.deleted,[]);
  assert.deepEqual(filtered.deletedIdentities,[]);
  assert(!JSON.stringify(r).includes('00000000-'));
});
test('内部会话身份按平台隔离，隔离环境允许模拟名单且飞书不参与清理',t=>{
  const {db,add}=database(t);
  add(a,[{handle:{sessionId:a}}],'文件规划','claude');
  const id=key('claude',a);
  const r=rosterSnapshot(db,'claude',[id],idFor);
  assert(r.verified);
  assert.equal(new Map(r.identities).get(id),idFor('orca\0claude\0'+a));
  assert.notEqual(new Map(r.identities).get(id),bucket(a));
  const f=key('feishu',b),pins=[{platform:'claude',key:id},{platform:'feishu',key:f,label:'飞书综合'}];
  const out=readRoster({self:false,rosterProvider:p=>{
    assert.equal(p,pins);
    return {...r,verified:new Set(['claude'])};
  }},pins);
  assert.deepEqual(out.verified,new Set(['claude']));
  assert.deepEqual(out.current,new Set([id]));
  assert.equal(out.names.get(f),'飞书综合');
  assert.equal(out.names.get(id),'文件规划');
});
