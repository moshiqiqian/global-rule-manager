import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {init} from '../../scripts/init-session.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {fixture,countReads} from '../support/fixture.mjs';
import {extract} from '../../scripts/engine/policy.mjs';
import {day} from '../../scripts/engine/core.mjs';

test('无变化时不重复读取原件、不重发报告、缓存不改时间',t=>{
  const {ctx,content,pathFor}=fixture(t);
  const first=scan(ctx);
  assert(first.hashed>2&&first.reportWritten);
  const stat=()=>fs.statSync(pathFor('center','reports/conflicts/current.md')).mtimeMs;
  const mtime=stat();
  const {reads,result:b}=countReads(()=>scan(ctx));
  assert.equal(b.bytes,0);assert.equal(b.hashed,0);assert.equal(b.compared,0);assert.equal(b.localReviews,0);
  assert.equal(b.reportWritten,false);assert.equal(stat(),mtime);
  assert(!reads.some(p=>p.startsWith(ctx.desktop)||p.startsWith(ctx.codex)||p.endsWith('RULES.md')||p.endsWith('memory.md')));
  assert.match(content('reports/pending/current.md'),new RegExp(day(1)));
});
test('时间变化但哈希相同不再解析。修改一份正文只解析一份',t=>{
  const {ctx,file}=fixture(t);scan(ctx);
  const later=new Date(Date.now()+5000);fs.utimesSync(file,later,later);
  const touch=scan(ctx);assert.equal(touch.hashed,1);assert.equal(touch.unchangedHash,1);assert.equal(touch.parsed,0);assert(!touch.reportWritten);
  fs.appendFileSync(file,'- @rule ui ask\n');
  const edit=scan(ctx);assert.equal(edit.hashed,1);assert.equal(edit.parsed,1);
  fs.writeFileSync(file,'- @rule ui deny\n');
  assert.equal(resolve(ctx,{session:'unit-session',topic:'ui'}).items.find(x=>x.id==='G01').status,'待更新');
  assert.equal(scan(ctx).parsed,1);
});
test('限额中断后仅扫描剩余文件。核验模式也可以分批完成',t=>{
  const {ctx,content}=fixture(t);
  const initial=content('reports/conflicts/current.md');
  const first=scan(ctx,{limit:2});assert.equal(first.hashed,2);assert(!first.complete);
  assert.equal(content('reports/conflicts/current.md'),initial);
  const rest=scan(ctx);assert.equal(rest.hashed+2,rest.tracked);assert(rest.resumed);
  let last,count=0;
  for(let i=0;i<10;i++){last=scan(ctx,{limit:2,verify:true});count+=last.hashed;if(last.complete)break;}
  assert(last.complete);assert.equal(count,last.tracked);
});
test('插件与对话、规则与记忆的冲突可以定位到来源和行号，解决后消失',t=>{
  const {ctx,plugin,alter,b,read,content}=fixture(t);
  fs.writeFileSync(plugin,'# Test\n- @rule push allow\n- @rule language en\n');
  alter('RULES.md','- @rule push deny\n');alter('memory.md','- @fact language zh\n');
  const result=scan(ctx);assert.equal(result.open,2);
  const findings=read('state/fingerprints.json').findings;
  assert(findings.every(x=>x.kind==='明确矛盾'&&x.refs.some(r=>r.id.startsWith('P-'))&&x.refs.some(r=>r.session===b.key)));
  assert.match(content(b.folder+'/pending.md'),/明确矛盾/);
  assert.match(content('reports/conflicts/current.md'),/第 2 行/);
  assert.equal(resolve(ctx,{session:'unit-session',skill:'excel-live-control'}).issues.length,2);
  assert.equal(resolve(ctx,{session:'unit-session'}).issues.length,0);
  fs.writeFileSync(plugin,'# 已移除\n');
  const next=scan(ctx);assert.equal(next.open,0);assert(next.reportWritten);
  assert.doesNotMatch(content(b.folder+'/pending.md'),/明确矛盾/);
});
test('五种分类完整，同一话题不跨独立对话误判',t=>{
  const {ctx,alter,file,plugin,cwd,put,read}=fixture(t);
  fs.writeFileSync(file,'@rule commit deny\n@rule backup require\n@rule review ask\n@rule sync deny\n');
  fs.writeFileSync(plugin,'@rule backup require\n@rule review deny\n@rule sync allow replaces=G01\n');
  alter('RULES.md','@rule quote all scope=common\n@rule commit allow\n@rule language zh\n');
  const other=init(ctx,{session:'different',cwd});put('center',other.folder+'/RULES.md','@rule language en\n');
  scan(ctx);
  const result=read('state/fingerprints.json').findings;
  assert.deepEqual(new Set(result.map(x=>x.kind)),new Set(['明确矛盾','适用范围冲突','重复/漂移','旧规则未废止','待人工判断']));
  assert(!result.some(x=>x.topic==='language'));
});
test('待复核额度每批最多十项，逐批清空，已有结论不重复检查',t=>{
  const {ctx,file,put,cwd,read}=fixture(t);
  fs.writeFileSync(file,'@rule ui ask\n');
  for(let i=0;i<12;i++){
    const b=init(ctx,{session:'separate-'+i,cwd});
    put('center',b.folder+'/RULES.md','@rule ui unknown\n');
  }
  const a=scan(ctx);
  assert.equal(a.localReviews,10);assert.equal(a.waiting,2);
  const b=scan(ctx);
  assert.equal(b.hashed,0);assert.equal(b.compared,0);assert.equal(b.localReviews,2);
  assert.equal(read('state/fingerprints.json').findings.length,12);
  assert(!scan(ctx).reportWritten);assert.throws(()=>scan(ctx,{budget:11}));
});
test('受限词表、一次性内容和敏感样例不会进入缓存、候选或报告',t=>{
  const {ctx,alter,scanText,read,b}=fixture(t);
  alter('inbox.md','- @fact language zh\n- 长期偏好：默认用中文回复\n- 本次：用英文回复\n- @fact language en 临时\n- 长期偏好：密码 EXAMPLE_FAKE_DO_NOT_COPY\n- 账号 dummy@example.invalid\n- @fact arbitrary REJECTTHIS\n');
  const first=scan(ctx);
  assert.equal(first.newMemory,1);assert.equal(first.duplicates,1);assert(first.excludedLines>=2);
  const c=read('memory/index.json').items[0];
  assert.equal(c.sources.length,2);assert.equal(c.scope,'session-'+b.key);assert(c.firstSeen&&c.lastSeen);
  assert.doesNotMatch(scanText(),/EXAMPLE_FAKE_DO_NOT_COPY|dummy@example|REJECTTHIS|本次：用英文|language en 临时/);
  assert.equal(scan(ctx).newMemory,0);
  alter('memory.md','@fact language zh\n');
  const known=scan(ctx);assert.equal(known.candidates,0);
  assert.equal(read('memory/index.json').items.length,0);
});
test('人工处理只影响对应指纹，原件修改后新判断不会被旧决定吞掉',t=>{
  const {ctx,alter,file,read,put}=fixture(t);
  fs.writeFileSync(file,'@rule ui deny\n');alter('RULES.md','@rule ui allow\n');
  assert.equal(scan(ctx).open,1);
  const id=read('state/fingerprints.json').findings[0].id;
  put('center','global/reviews.json',JSON.stringify({items:[{id,decision:'accepted-exception'}]}));
  assert.equal(scan(ctx).open,0);
  alter('RULES.md','@rule ui require\n');
  assert.equal(scan(ctx).open,1);
  assert.equal(fs.readFileSync(file,'utf8'),'@rule ui deny\n');
});
test('服务器只读目录接入、镜像差异、飞书范围和断开状态',t=>{
  const {ctx,put,home,read,content}=fixture(t);
  ctx.server=path.join(home,'mount');
  put('server','.claude/CLAUDE.md','@rule send deny\n');
  put('server','.claude/projects/-home-demo/memory/feishu-conversation-rules.md','@rule send allow\n');
  put('server','.claude/projects/-home-demo/memory/MEMORY.md','@fact style brief\n');
  put('server','工作积累镜像/通用规则与资料索引.md','不同内容\n');
  const mounted=scan(ctx);
  assert(!mounted.gaps.includes('G02'));assert.equal(mounted.open,2);
  assert(read('state/fingerprints.json').findings.some(i=>i.kind==='重复/漂移'));
  ctx.server=null;const noServer=scan(ctx);assert(noServer.gaps.includes('F01'));
  assert.match(content('reports/conflicts/current.md'),/未核验/);
});
test('识别自然语言，忽略代码块、隐私条目与模板示例',()=>{
  const {rules}=extract({kind:'规则',scope:'common'},'# 规则\n- 使用 Computer Use 前必须征得用户同意。\n- 未经许可不要创建定时任务。\n- 示例：直接提交代码\n~~~\n@rule commit allow\n~~~\n- 密码写入正式记忆\n');
  assert(rules.some(r=>r.topic==='ui'&&r.mode==='ask'));
  assert(!rules.some(r=>r.topic==='memory'||r.topic==='commit'));
});
