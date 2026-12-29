import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {collect} from '../../scripts/briefing/collect.mjs';

const day='2026-12-31',date='2027-01-01',at=date+'T01:10:20';
const block=k=>'<!-- work-records:'+k+' -->PRIVATE_TEXT_ONLY_NOT_FOR_OUTPUT<!-- /work-records:'+k+' -->';
function fixture(){
  const source={
    'runs.jsonl':[
      {at:day+'T21:01:50',day,stage:'daily',status:'retry',tmc:false},
      {at,day,stage:'daily',status:'complete',tmc:true,ai:true,ledger:'verified',gaps:3,fixes:{status:'verified',total:8}},
      {at:date+'T01:12:00',mode:'daily',status:'no-due-report'}
    ],
    'progress.json':{days:{[day]:{done:true,at}},weeks:{[day]:{at,phase:21}}},
    'attempts.jsonl':[{at:day+'T21:01:50+08:00',task:'daily',attempt:1,exit:1},{at,task:'daily',attempt:2,exit:0}],
    'inquiries.json':{checked:{[day]:{at:date+'T01:09:50'}},retry:[],rows:{}},
    '12月31测试实习生日志.md':'date: '+day+'\n'+block('daily'),
    '12.31任务清单.md':'date: '+day+'\n'+block('daily'),
    '业绩记录.md':'## 一、总览（截至 '+day+'）\n'+block(day),
    '报价记录.md':'**'+day+'**\n'+block('overview'),
    '2026-12-31.md':'# 报价记录 '+day+'\n'+block('summary'),
    '测试实习周报｜2026.12.28–12.31.md':'2026-12-28 至 '+day+block('weekly'),
    'daily-run.json':{finishedAt:day+'T16:03:00Z',outcome:'completed',domains:{general:{outcome:'completed',candidates:2,newMemory:2}},alerts:{open:3,important:1,delta:{rules:2},failures:[],ai:{ran:true,targets:4}}},
    'last-period.json':{periodStart:date+'T00:00:00+08:00',completedAt:day+'T16:02:00Z'},
    '主动汇报.md':'最近检查时间为 '+date+'，含 1 组明确矛盾。',
    'semantic.json':{day:date},
  };
  for(const [i,d,kind,pay] of [[1,'2026-11-30','won',300],[2,day,'wait',200],[3,'2026-12-10','no',0]]){
    const id='12345678901234567'+i;
    source['inquiries.json'].rows[id]={id,kind,day:d,pay,confirm:day+' 16:50',co:'PRIVATE_CUSTOMER'};
  }
  return {source,run:()=>collect(date,{home:'virtual',load:file=>source[path.basename(file)]??null})};
}

test('跨年日结采用对应业务日期，报价按询价日，成交按确认日，不返回单号或原文',()=>{
  const x=fixture().run();
  assert.equal(x.day,day);
  assert.equal(x.daily.verified,true);
  assert.equal(x.daily.previousFailures,1);
  assert.equal(x.daily.gaps,3);
  assert.equal(x.retry.daily.attempt,2);
  assert.equal(x.retry.daily.failedAttempts,1);
  assert.deepEqual(x.amounts.day,{handled:1,quotes:1,amount:200,won:1,sales:300,ratePct:0,pending:1,pendingAmount:200});
  assert.equal(x.amounts.month.handled,2);
  assert.equal(x.weekly.stage,21);
  assert.equal(x.weekly.file,true);
  assert.doesNotMatch(JSON.stringify(x),/PRIVATE|12345678901234567/);
});
test('回执与产物须同时有效，旧状态、空白和历史复核不能当作成功',()=>{
  const {source,run}=fixture();
  source['报价记录.md']=source['报价记录.md'].replace(day,'2026-12-30');
  assert.equal(run().daily.verified,false);
  source['progress.json'].days[day].review=true;
  assert.equal(run().daily.status,'historical-review');
  source['inquiries.json'].checked[date]={at};
  assert.equal(run().amounts,null);
  source['runs.jsonl']=[{day:'2026-12-30',at,stage:'daily',status:'complete'},{mode:'weekly',at:day+'T18:00:00',status:'no-due-report'}];
  delete source['progress.json'];
  assert.equal(run().weekly.status,'no-due-report');
  assert.equal(run().daily.status,null);
  assert.equal(run().daily.gaps,null);
});
test('记忆按北京时间核对，候选和明确矛盾分开，过期结果不得沿用',()=>{
  const {source,run}=fixture(),m=run().memory;
  assert.equal(m.at,date+'T00:03:00');
  assert.equal(m.general.complete,true);
  assert.equal(m.general.newCandidates,2);
  assert.equal(m.conflicts,1);
  assert.equal(m.open,3);
  assert.equal(m.changedReviews,2);
  assert.equal(m.ai.targets,4);
  source['daily-run.json'].finishedAt=day+'T15:59:59Z';
  source['last-period.json'].periodStart=day+'T00:00:00+08:00';
  source['主动汇报.md']=source['主动汇报.md'].replace(date,day);
  const old=run().memory;
  assert.equal(old.outcome,null);
  assert.equal(old.general.complete,false);
  assert.equal(old.open,null);
  assert.equal(old.conflicts,null);
});
test('文件缺失时不以零替代，拒绝非法日期',()=>{
  const opts={home:'virtual',load:()=>null},result=collect(date,opts);
  assert.equal(result.daily.verified,false);
  assert.equal(result.amounts,null);
  assert.equal(result.memory.ai,null);
  assert.equal(result.memory.failures,null);
  for(const bad of ['2026-02-29','../junk','2026-2-2'])assert.throws(()=>collect(bad,opts));
});
