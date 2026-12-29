import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../support/fixture.mjs';
import {get,set,day} from '../../scripts/engine/core.mjs';
import {collect,deliver,finish,baseline,important} from '../../scripts/reports/alerts.mjs';
import {runDaily} from '../../scripts/daily-memory.mjs';
import {recordDecision} from '../../scripts/decisions.mjs';

const rule={id:'R-000000000001',kind:'待人工判断',topic:'rules',reason:'待核实',refs:[]};
const extra={...rule,id:'R-000000000002'};
const cand={id:'M-33333333333333',review:'待确认',kind:'偏好',fact:'style brief',sources:[{type:'correction'}]};
const latest='state/notifications.json';
const stats={files:2,checked:2};
function setup(t){
  const f=fixture(t),{ctx,b}=f;
  ctx.testThread='unit-session';
  set(ctx,'global/management.json',{schema:1,platform:'codex',key:b.key,access:'all-sessions',daily:true});
  for(const p of ['','state/quote/'])set(ctx,p+'state/fingerprints.json',{findings:[rule],memory:[],entries:{}});
  set(ctx,'global/reviews.json',{items:[],schema:1});
  assert.equal(baseline(ctx),1);
  const sent=[];
  ctx.notifyWindowsTransport=(_exe,_args,opts)=>{sent.push(opts.input);return {status:0,stdout:'accepted'}};
  ctx.ccTransport=code=>code.includes('function updateSnapshot')?{ok:true}:{schema:1,rows:[
    {id:'M-'+'2'.repeat(20),stamp:'1/2/3/4',hash:'a'.repeat(64),scope:'claude',category:'rules',limited:false,skipped:0,rules:[]}
  ]};
  return {...f,sent};
}
test('首次基线合并两个分区，增量只提示一次，失败恢复后再出现才通知',t=>{
  const {ctx,read,sent}=setup(t);
  const send=(items,fail=[])=>deliver(ctx,read(latest),items,fail,stats);
  const current=collect(ctx,[rule,extra]);
  assert.equal(current.issues.length,2);
  assert.equal(send(current).delta.rules,1);
  assert.equal(send(current).delivery,'unchanged');
  const items={...current,candidates:[cand]};
  assert.equal(send(items).delta.memory,1);
  assert.equal(send(items).delivery,'unchanged');
  const failed=()=>send({issues:[],candidates:[]},['server']);
  assert.equal(failed().delta.failure,1);assert.equal(failed().delivery,'unchanged');
  assert.equal(send(items).delivery,'unchanged');assert.equal(failed().delta.failure,1);
  assert.equal(sent.length,4);
  send(current);
  assert.equal(send(items).delta.memory,1);
  assert.equal(send({...items,candidates:[{...cand,review:'候选之间不一致'}]}).delta.memory,1);
});
test('重要候选与已复核证据按范围过滤，普通对话不能处理 CC 编号',t=>{
  const {ctx}=setup(t);
  assert(!important({...cand,sources:[]}));
  for(const attrs of [{kind:'经验'},{sourceCount:2},{review:'与已确认记忆不一致'},{fact:'ui ask'}])
    assert(important({...cand,sources:[],...attrs}));
  set(ctx,'state/cc-audit.json',{findings:[extra,rule]});
  recordDecision(ctx,{cc:true,id:extra.id,decision:'dismissed'});
  assert.throws(()=>recordDecision(ctx,{cc:true,id:rule.id,decision:'resolved'}));
  recordDecision(ctx,{id:rule.id,decision:'resolved'});
  assert.deepEqual(collect(ctx,[extra,rule]).issues,[rule]);
  recordDecision(ctx,{quote:true,id:rule.id,decision:'resolved'});
  assert.deepEqual(collect(ctx,[extra,rule]).issues,[]);
  ctx.testThread='wrong';
  assert.throws(()=>recordDecision(ctx,{cc:true,id:extra.id,decision:'reopen'}));
});
test('通知失败不记为已送达，周期已完成仍补送，成功后未到期不连接服务器',t=>{
  const {ctx,sent,read}=setup(t);
  const saved=ctx.notifyWindowsTransport;
  ctx.notifyWindowsTransport=()=>({status:0,stdout:'disabled'});
  assert.equal(finish(ctx,{outcome:'completed'}).outcome,'retry');
  assert.equal(read(latest).installed,false);
  ctx.notifyWindowsTransport=saved;
  assert.equal(finish(ctx,{outcome:'skipped'}).alerts.delivery,'accepted');
  assert.equal(read(latest).retry,false);
  ctx.ccTransport=()=>assert.fail('未到期不应连接');
  assert.equal(finish(ctx,{outcome:'skipped'}).alerts,undefined);
  assert.equal(sent.length,1);
});
test('零点入口处理配置故障并去重，CC 摘要发布失败独立重试，错误不包含正文',t=>{
  const {ctx,sent,content}=setup(t);
  ctx.testThread=undefined;
  set(ctx,'global/consolidation.json',{...get(ctx,'global/consolidation.json'),anchorDate:day(0),periodDays:3});
  assert.equal(runDaily(ctx).alerts.delta.failure,1);assert.equal(runDaily(ctx).alerts.delivery,'unchanged');
  assert.equal(sent.length,1);
  ctx.testThread='unit-session';
  const transport=ctx.ccTransport;
  ctx.ccTransport=code=>{if(code.includes('function updateSnapshot'))throw Error('NEVER-PERSIST');return transport(code)};
  const r=finish(ctx,{outcome:'completed'});
  assert.deepEqual(r.alerts.failures,['snapshot']);assert.equal(r.outcome,'retry');
  assert(!content(latest).includes('NEVER-PERSIST'));
  ctx.ccTransport=transport;
  assert.equal(finish(ctx,{outcome:'skipped'}).alerts.retry,false);
});

test('未送达的运行失败恢复后补报一次，正常通知不会重复',t=>{
  const {ctx,sent,read}=setup(t),data=collect(ctx);
  const send=failures=>deliver(ctx,read(latest),data,failures,stats);
  send([]);
  const first=ctx.notifyWindowsTransport;
  ctx.notifyWindowsTransport=()=>({status:0,stdout:'disabled'});
  assert.equal(send(['server']).retry,true);
  assert.deepEqual(read(latest).pendingFailures,['server']);
  ctx.notifyWindowsTransport=first;
  assert.equal(send([]).delivery,'accepted');
  assert.deepEqual(read(latest).pendingFailures,[]);
  assert.equal(send([]).delivery,'unchanged');
  assert.equal(sent.length,2);
  assert.match(Buffer.from(sent[1].split('\n')[2],'base64').toString(),/已恢复/);
});
test('扩展核验失败不覆盖完整快照，已完成的巩固不重做',t=>{
  const {ctx,read,sent}=setup(t);
  const run=outcome=>finish(ctx,{outcome});
  assert.equal(run('completed').alerts.cc.files,1);
  const good=read('state/cc-audit.json');
  const remote=ctx.ccTransport;
  ctx.ccTransport=()=>({rows:[{id:'raw record'}]});
  assert.deepEqual(run('completed').alerts.failures,['audit']);
  assert.deepEqual(read('state/cc-audit.json'),good);
  assert.equal(run('skipped').alerts.delivery,'unchanged');
  ctx.ccTransport=remote;
  assert.equal(run('skipped').alerts.retry,false);
  assert.equal(sent.length,2);
});
