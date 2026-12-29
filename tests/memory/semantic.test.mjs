import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../support/fixture.mjs';
import {set,get} from '../../scripts/engine/core.mjs';
import {weeklySlot,semantic} from '../../scripts/semantic/semantic.mjs';
import {brief} from '../../scripts/semantic/semantic-sources.mjs';
import {secrets} from '../../scripts/engine/policy.mjs';
const cfg={firstMonday:'2026-12-28'};
test('北京时间周日结束后复核上周，漏跑顺延且同周幂等',()=>{
  assert.equal(weeklySlot('2026-12-27',cfg.firstMonday,null),null);
  for(const date of ['2026-12-28','2026-12-29','2027-01-03']){
    assert.equal(weeklySlot(date,cfg.firstMonday,null),'2026-12-28');
    assert.equal(weeklySlot(date,cfg.firstMonday,'2026-12-28'),null);
  }
  assert.equal(weeklySlot('2027-01-04',cfg.firstMonday,'2026-12-28'),'2027-01-04');
});
test('语义分析使用受限片段，过滤敏感行和代码',()=>{
  const s=brief('description: 新要求，先写台账\n不要发送密码\n~~~\n禁止隐含规则\n~~~\n手机号13812345678',secrets);
  assert.equal(s,'新要求，先写台账');
});
function setup(t){
  const f=fixture(t),{ctx}=f;
  const a={id:'G01',kind:'规则',hash:'1',scope:'common',rules:[{topic:'ui',mode:'ask'}]};
  const b={...a,id:'G02',scope:'claude',rules:[{topic:'ui',mode:'deny'}]};
  const update=()=>{for(const p of ['','state/quote/'])set(ctx,p+'state/fingerprints.json',{entries:{G01:a,G02:b},memory:[],findings:[]})};
  update();
  const calls=[];
  ctx.infer=input=>{calls.push(input);return {summary:'请复核例外。',conflicts:[{a:0,b:1,why:'需核实适用主体。'}]}};
  const run=d=>semantic(ctx,{rows:[],findings:[]},{issues:[]},cfg,d);
  return {...f,run,calls,a,update};
}
test('未变零推理，周一一次凝练，用户处理后不重复，证据变化重核',t=>{
  const {ctx,run,content,calls,a,update}=setup(t);
  const first=run('2026-12-26');
  assert.equal(first.findings.length,1);
  assert.equal(run('2026-12-27').ran,false);
  assert.equal(calls.length,1);
  const id=first.findings[0].id;
  set(ctx,'global/reviews.json',{schema:1,items:[{id,decision:'resolved',domain:'ai',recordedAt:'2026-12-26T09:00:00Z'}]});
  assert.equal(run('2026-12-28').findings.length,0);
  assert.match(content('reports/每周凝练/2026-12-28.md'),/2026-12-21 至 2026-12-27/);
  assert.equal(run('2026-12-28').ran,false);
  assert.equal(calls.length,2);
  a.hash='2';update();const newer=run('2026-12-29');
  assert.notEqual(newer.findings[0].id,id);assert.equal(newer.count,1);
});
test('AI 返回无效证据时保留旧快照，不把失败登记为周总结成功',t=>{
  const {ctx,run,content}=setup(t);run('2026-12-26');
  const before=content('state/semantic.json');
  ctx.infer=()=>({summary:'测试摘要',conflicts:[{a:0,b:22,why:'缺证据'}]});
  assert.throws(()=>run('2026-12-28'));
  assert.equal(content('state/semantic.json'),before);
});
