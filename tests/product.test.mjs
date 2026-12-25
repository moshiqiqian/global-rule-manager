import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture,countReads} from './fixture.mjs';
import {capture} from '../scripts/capture.mjs';
import {recordDecision} from '../scripts/decisions.mjs';
import {checkPage} from '../scripts/validate.mjs';
import {scan} from '../scripts/scan-conflicts.mjs';
import {catalog} from '../scripts/catalog.mjs';
import {model} from '../scripts/lineage.mjs';
import {init} from '../scripts/init-session.mjs';
import {resolve} from '../scripts/resolve-rules.mjs';
import {day} from '../scripts/core.mjs';

test('日常查阅只读取当前会话的独立索引和点名插件，跳过汇总缓存与别的对话',t=>{
  const {ctx,cwd,put,b}=fixture(t);
  const second=init(ctx,{session:'second',cwd});
  put('center',second.folder+'/RULES.md','@rule language en\n');
  scan(ctx);
  const before=countReads(()=>resolve(ctx,{session:'unit-session'}));
  assert(!before.reads.some(n=>n.includes(second.key)||n.endsWith('fingerprints.json')||n.endsWith('inventory.json')||n.endsWith('.md')||path.basename(n).startsWith('P-')));
  assert(before.reads.some(n=>n.includes(b.key)));
  const after=countReads(()=>resolve(ctx,{session:'unit-session',skill:'excel-live-control'}));
  assert.equal(after.reads.filter(n=>path.basename(n).startsWith('P-')).length,1);
  assert(!after.result.items.some(x=>x.pins.some(p=>p.summary.includes('英文'))));
});
test('记忆候选命令只收允许的编号，跨对话去重独立，源删除后不残留',t=>{
  const {ctx,cwd,content,b,read,alter}=fixture(t);
  const second=init(ctx,{session:'second',cwd});
  const upload={session:'unit-session',fact:'style brief'};
  assert.throws(()=>capture(ctx,{...upload,fact:'FREE_TEXT_NOT_ALLOWED'}));
  assert(capture(ctx,upload).stored);assert(!capture(ctx,upload).stored);
  assert(capture(ctx,{...upload,session:'second'}).stored);
  const first=scan(ctx);assert.equal(first.candidates,2);
  assert.equal(first.memoryScopesProcessed,2);
  assert.equal(scan(ctx).memoryScopesProcessed,0);
  alter('inbox.md','# 清空候选\n');
  const now=scan(ctx);assert.equal(now.candidates,1);assert.equal(now.memoryScopesProcessed,1);
  assert.equal(read('memory/index.json').items[0].scope,'session-'+second.key);
  assert.equal(content(b.folder+'/memory.md'),'# 已确认的对话记忆\n\n');
});
test('只允许登记已出现的人工决定，可以重开，不写回原始规则',t=>{
  const {ctx,file,alter,read,content,b}=fixture(t);
  fs.writeFileSync(file,'- @rule commit deny\n');
  alter('RULES.md','- @rule commit allow\n');scan(ctx);
  const issue=read('state/fingerprints.json').findings[0];
  assert.throws(()=>recordDecision(ctx,{id:'R-000000000000',decision:'resolved'}));
  assert.throws(()=>recordDecision(ctx,{id:issue.id,decision:'enable'}));
  assert.equal(recordDecision(ctx,{id:issue.id,decision:'dismissed'}).sourceChanged,false);
  assert.equal(scan(ctx).open,0);
  recordDecision(ctx,{id:issue.id,decision:'reopen'});
  assert.equal(scan(ctx).open,1);
  assert.equal(content(b.folder+'/RULES.md'),'- @rule commit allow\n');
  assert.equal(fs.readFileSync(file,'utf8'),'- @rule commit deny\n');
});
test('页面目录与源一致，复核可溯源，无脚本外链，不嵌入原件正文',t=>{
  const {ctx,file,content,alter}=fixture(t);
  fs.writeFileSync(file,'@rule commit deny\nPRIVATE_BODY_NOT_ON_THE_PAGE\n');
  alter('RULES.md','@rule commit allow\n');scan(ctx);
  const shape=model(ctx,catalog(ctx)),html=content('规则族谱.html');
  assert.equal(checkPage(html,shape),shape.rows.length);
  assert.doesNotMatch(html,/PRIVATE_BODY_NOT_ON_THE_PAGE/);
  assert.equal(shape.pending.length,1);
  for(const r of shape.pending[0].refs)assert(shape.rows.some(e=>e.id===r.id));
});
test('同一原件与镜像按登记关系比对，断开后不会声称完成核验',t=>{
  const {ctx,home,put,generic,content}=fixture(t);
  ctx.server=path.join(home,'mount');
  const mirror=put('server','工作积累镜像/通用规则与资料索引.md',fs.readFileSync(generic,'utf8'));
  assert.equal(scan(ctx).open,0);
  fs.appendFileSync(mirror,'\n发现版本变化\n');assert.equal(scan(ctx).open,1);
  assert.match(content('reports/conflicts/current.md'),/镜像指纹/);
  fs.unlinkSync(mirror);assert(scan(ctx).gaps.includes('G04'));
});
test('次日待办按上海时间跨年，不受 UTC 日期影响',()=>{
  const instant=Date.parse('2026-12-30T16:00:01Z');
  assert.equal(day(0,instant),'2026-12-31');
  assert.equal(day(1,instant),'2027-01-01');
});
test('读原件的要求不等同于强制全文加载，保持为待复核项',t=>{
  const {ctx,put,generic,read}=fixture(t);
  fs.writeFileSync(generic,'# 通用规则\n所有对话开头都会读这一份。\n');
  put('desktop','工作积累/交接-全局规则管理.md','新对话只做轻量初始化。\n');
  scan(ctx);
  const issue=read('state/fingerprints.json').findings[0];
  assert.equal(issue.kind,'待人工判断');assert(issue.refs.some(r=>r.mode==='source'));
  assert(!issue.refs.some(r=>r.mode==='full'));
  assert.equal(resolve(ctx,{session:'unit-session'}).issues.length,0);
  assert.equal(resolve(ctx,{session:'unit-session',management:true}).issues.length,1);
});
test('限制界面用途与需要授权能共存，不能误判为自动授权',t=>{
  const {ctx,file,plugin,read}=fixture(t);
  fs.writeFileSync(file,'使用 Computer Use 前先征得用户同意。\n');
  fs.writeFileSync(plugin,'Use Computer Use only for application setup. Do not use it for cell edits.\n');
  const s=scan(ctx);assert.equal(s.localReviews,1);
  const issue=read('state/fingerprints.json').findings[0];
  assert(issue.refs.some(r=>r.restrictedUse));assert.equal(issue.kind,'待人工判断');
  assert.match(issue.note,/事先征得同意/);
});
test('非本回合的新对话未建内容索引时可找到自己，且提示更新',t=>{
  const {ctx,cwd}=fixture(t);scan(ctx);
  const b=init(ctx,{session:'subsequent',cwd});
  const found=resolve(ctx,{session:'subsequent'});
  assert(found.limited);assert(found.items.some(r=>r.id==='C-'+b.key));
  scan(ctx);assert(!resolve(ctx,{session:'subsequent'}).limited);
});
