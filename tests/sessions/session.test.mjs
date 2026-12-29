import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {init,hook} from '../../scripts/init-session.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {catalog,sessions} from '../../scripts/catalog/catalog.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {model} from '../../scripts/lineage.mjs';
import {withLock,target,set} from '../../scripts/engine/core.mjs';
import {fixture,countReads} from '../support/fixture.mjs';

test('冷启动与恢复只读取路由和绑定，原件及对话正文读取次数为零',t=>{
  const {ctx,cwd}=fixture(t);
  const {reads,result}=countReads(()=>[init(ctx,{session:'brand-new',cwd}),init(ctx,{session:'brand-new',cwd})]);
  assert.equal(result[0].created,true);assert.equal(result[1].created,false);
  assert.equal(result[0].folder,result[1].folder);assert(result[0].text.length<180);
  const allowed=/^(?:global\/routes\.json|state\/locks\/session-[0-9a-f]{8}\.lock|state\/bindings\/codex\/[0-9a-f]{20}\.json|conversations\/codex\/待核名-[0-9a-f]{8}\/(?:sources|scope)\.json)$/;
  assert(reads.every(p=>allowed.test(path.relative(ctx.center,p).replaceAll('\\','/'))),reads.join(','));
  assert(!reads.some(p=>p.endsWith('.md')));
});
test('同名对话与跨平台相同会话号隔离，改工作目录后不会变为报价对话',t=>{
  const {ctx,cwd,b}=fixture(t);
  const a=init(ctx,{session:'second',cwd});
  const c=init(ctx,{session:'second',platform:'claude',cwd});
  const f=init(ctx,{session:'second',platform:'feishu',channel:'日常',cwd});
  assert.equal(new Set([a.key,b.key,c.key,f.key]).size,4);
  assert(!a.sources.includes('F01'));assert(!c.sources.includes('F01'));assert(f.sources.includes('F01'));
  assert.equal(init(ctx,{session:'unit-session',cwd:path.join(ctx.project,'报价')}).scope,'general');
  assert.throws(()=>init(ctx,{session:'unit-session',scope:'quote'}));
  assert.equal(sessions(ctx).length,4);
});
test('启动事件只认受支持的主会话，无稳定 ID 的事件安静退出',t=>{
  const {ctx,cwd,scanText}=fixture(t);
  const e={session_id:'internal-opaque-id',source:'startup',cwd,transcript_path:'SHOULD_NOT_BE_READ',prompt:'NEVER_STORE_USER_TEXT'};
  const before=sessions(ctx).length;
  for(const d of [{...e,source:'compact'},{...e,source:'clear'},{...e,agent_id:'worker'},{source:'startup'}])assert.deepEqual(hook(ctx,d),{});
  assert.equal(sessions(ctx).length,before);
  const first=hook(ctx,e);assert.equal(first.hookSpecificOutput.hookEventName,'SessionStart');
  assert.deepEqual(hook(ctx,{...e,source:'resume'}),first);
  assert.equal(sessions(ctx).length,before+1);
  assert.doesNotMatch(scanText(),/internal-opaque-id|SHOULD_NOT_BE_READ|NEVER_STORE_USER_TEXT/);
});
test('报价隔离覆盖扫描和检索。已注册缓存技能不会跨范围加载',t=>{
  const {ctx,q,cwd}=fixture(t);
  const quote=init(ctx,{session:'seller',cwd:path.join(ctx.project,'报价')});
  assert(quote.sources.includes('Q01'));
  fs.writeFileSync(path.join(ctx.center,quote.folder,'RULES.md'),'- @rule commit deny\n');
  const a=countReads(()=>scan(ctx));
  assert(!a.reads.includes(q)&&!a.reads.some(p=>p.includes(quote.folder.replaceAll('/',path.sep))&&p.endsWith('.md')));
  assert(!a.reads.some(p=>p.includes('20.0.0')&&p.endsWith('SKILL.md')));
  assert.throws(()=>scan(ctx,{quote:true,session:'unit-session'}));
  const b=countReads(()=>scan(ctx,{quote:true,session:'seller'}));
  assert(b.reads.includes(q));assert(b.result.complete);
  assert(resolve(ctx,{session:'seller',topic:'language'}).items.some(x=>x.id==='Q01'));
  assert(!resolve(ctx,{session:'unit-session'}).items.some(x=>x.id==='Q01'));
  assert.throws(()=>resolve(ctx,{session:'unit-session',skill:'../../bad'}));
  assert.throws(()=>resolve(ctx,{session:'missing',cwd}));
});
test('总索引中缓存与在用版本分开，树节点有唯一父链',t=>{
  const {ctx}=fixture(t),cat=catalog(ctx),view=model(ctx,cat);
  assert.equal(view.cache,1);assert.equal(view.enabled,1);
  assert.equal(view.rows.find(x=>x.id==='G04').p,'G03');
  assert.deepEqual(view.rows.find(x=>x.id==='F02').anc,['G03','G02','M01','F01']);
  assert.equal(view.rows.filter(x=>!x.p).length,1);
  assert.equal(new Set(view.rows.map(x=>x.id)).size,view.rows.length);
});
test('未信任路径、目录跳转和硬链接都不能写入或读取外部原件',t=>{
  const {ctx,home,plugin,file}=fixture(t);
  assert.throws(()=>target(ctx,'state/../../unsafe'));
  assert.throws(()=>target(ctx,'C:/data'));
  const external=path.join(home,'external');
  fs.mkdirSync(external);
  const link=path.join(ctx.center,'redirect');
  fs.symlinkSync(external,link,process.platform==='win32'?'junction':'dir');
  try{assert.throws(()=>set(ctx,'redirect/blocked.md','no'));assert(!fs.existsSync(path.join(external,'blocked.md')));}
  finally{fs.unlinkSync(link);}
  fs.unlinkSync(plugin);fs.linkSync(file,plugin);
  const {reads}=countReads(()=>scan(ctx));
  assert(!reads.includes(plugin));assert(!reads.includes(file));
});
test('持有维护锁时，重复扫描返回忙，异常退出后可继续执行',t=>{
  const {ctx}=fixture(t);
  assert.equal(withLock(ctx,'maintenance',()=>scan(ctx)).busy,true);
  assert.throws(()=>withLock(ctx,'maintenance',()=>{throw Error('fixture');}));
  assert(scan(ctx).complete);
});
