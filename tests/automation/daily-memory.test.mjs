import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,countReads} from '../support/fixture.mjs';
import {day,get,set} from '../../scripts/engine/core.mjs';
import {runDaily} from '../../scripts/daily-memory.mjs';
import {taskSpec,summarizeTask} from '../../scripts/automation/windows-schedule.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';

const due=ctx=>set(ctx,'global/consolidation.json',{...get(ctx,'global/consolidation.json'),anchorDate:day(0)});
test('系统入口提前触发只写运行状态，到期后只巩固普通范围一次',t=>{
  const {ctx,read,content}=fixture(t);
  const early=countReads(()=>runDaily(ctx));
  assert.equal(early.result.reason,'not-due');
  assert(!early.reads.some(f=>f.endsWith('.md')||f.endsWith('fingerprints.json')));
  assert.equal(get(ctx,'memory/last-period.json',null),null);
  due(ctx);
  const first=runDaily(ctx);
  assert.equal(first.outcome,'completed');assert.equal(first.batches,1);
  assert.equal(read('memory/last-period.json').periodDays,1);
  const receipt=content('memory/last-period.json');
  const after=runDaily(ctx);
  assert.equal(after.reason,'already-completed');
  assert.equal(content('memory/last-period.json'),receipt);
  assert.equal(get(ctx,'state/quote/memory/last-period.json',null),null);
});
test('保留断点时继续同一周期，断网和忙锁交给 Windows 重试，异常正文不落盘',t=>{
  const {ctx,read,content}=fixture(t);due(ctx);
  for(const [value,reason] of [[{complete:false,ran:false,server:{status:'offline'}},'server'],
    [{busy:true},'busy'],[{complete:true,ran:true,periodCompleted:false},'unverified']]){
    const result=runDaily(ctx,()=>value);
    assert.equal(result.outcome,'retry');assert.equal(result.reason,reason);assert.equal(result.batches,1);
    assert.equal(get(ctx,'memory/last-period.json',null),null);
  }
  assert.equal(runDaily(ctx,()=>{throw Error('SHOULD_NEVER_BE_SAVED');}).reason,'error');
  assert(!content('state/daily-run.json').includes('SHOULD_NEVER_BE_SAVED'));
  let n=0;
  const result=runDaily(ctx,(context,args)=>{
    assert.deepEqual(args,{'if-due':true,dialogues:true,seconds:35});
    if(++n===1)return {complete:false,dialogue:{incomplete:true}};
    return scan(context,{...args,limit:4});
  });
  assert.equal(result.outcome,'completed');assert(result.batches>2);
  assert.equal(read('memory/last-period.json').periodStart,day(0)+'T00:00:00+08:00');
  assert.deepEqual(result,read('state/daily-run.json'));
});
test('没有进展时停在限额，配置异常不扫描',t=>{
  const {ctx}=fixture(t);due(ctx);
  const r=runDaily(ctx,()=>({complete:false,dialogue:{incomplete:true}}));
  assert.equal(r.outcome,'retry');assert.equal(r.batches,12);
  set(ctx,'global/consolidation.json',{...get(ctx,'global/consolidation.json'),periodDays:2});
  assert.equal(runDaily(ctx).reason,'configuration');
});
test('只把已启用、正确账户和入口、每天北京时间零点的任务识别为有效触发器',()=>{
  const spec=taskSpec();
  const data={registered:true,enabled:true,actions:1,triggers:1,kind:2,interval:1,exe:spec.executable,args:spec.args,
    cwd:spec.workingDirectory,account:true,logon:3,level:0,missed:true,concurrent:2,attempts:3,retry:'PT15M',
    start:'2026-12-26T00:00:00+08:00',next:'2026-12-25T16:00:00Z'};
  const res=summarizeTask(spec,data);assert.equal(res.status,'active');assert.equal(res.nextRun,data.start);
  for(const change of [{account:false},{args:'wrong'},{next:'2026-12-25T16:01:00Z'},{interval:2},{triggers:2},{repeat:'PT1H'},{delay:'PT5M'}])
    assert.equal(summarizeTask(spec,{...data,...change}).status,'changed');
  assert.equal(summarizeTask(spec,{...data,enabled:false}).status,'disabled');
  assert.equal(summarizeTask(spec,{registered:false}).status,'absent');
  assert.equal(summarizeTask(spec,null).status,'unavailable');
});
