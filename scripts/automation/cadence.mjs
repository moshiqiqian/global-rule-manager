import {day,fail,get,set} from '../engine/core.mjs';

// 周期只做日期运算。Windows 任务和手动维护共用同一份回执，系统任务状态由命令行另行核验。
const msPerDay=86400000;
const dateOnly=/^\d{4}-\d{2}-\d{2}$/;
function dateMillis(value){
  if(typeof value!=='string'||!dateOnly.test(value))fail('周期日期格式错误');
  const ms=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)fail('周期日期无效');
  return ms;
}
function atMidnight(ms){return new Date(ms).toISOString().slice(0,10)+'T00:00:00+08:00';}
export function periodStatus(ctx,prefix='',now=Date.now()){
  const cfg=get(ctx,'global/consolidation.json',null);
  if(cfg?.schema!==1||cfg?.timezone!=='Asia/Shanghai'||![1,2].includes(cfg?.periodDays)||cfg?.localTime!=='00:00')
    fail('请核对记忆巩固周期设置');
  const base=dateMillis(cfg.anchorDate),today=dateMillis(day(0,now));
  const period=msPerDay*cfg.periodDays;
  const slot=Math.floor((today-base)/period);
  const previous=get(ctx,prefix+'memory/last-period.json',null);
  // 旧版回执只有两日间隔。切换为每日后按上次实际覆盖的日历日期换算，不能直接沿用旧序号。
  let last=-1;
  if(previous){
    const oldDays=previous.periodDays??2;
    if(previous.schema!==1||previous.anchorDate!==cfg.anchorDate||!Number.isSafeInteger(previous.slot)||previous.slot<0||
      ![1,2].includes(oldDays)||previous.periodStart!==atMidnight(base+previous.slot*oldDays*msPerDay))fail('已完成周期记录异常');
    last=Math.floor(previous.slot*oldDays/cfg.periodDays);
  }
  const due=slot>=0&&slot>last;
  return {timezone:cfg.timezone,periodDays:cfg.periodDays,anchorDate:cfg.anchorDate,trigger:'explicit-call',
    due,slot,periodStart:slot>=0?atMidnight(base+slot*period):null,nextDue:atMidnight(base+(due?slot:last+1)*period),
    latestCompleted:previous?.periodStart||null,missedIntervals:due?Math.max(0,slot-last-1):0};
}
export function markCompleted(ctx,prefix,status,result,now=Date.now()){
  if(!status.due||!result.complete||result.limited.length||result.missingRequired?.length||
      result.dialogue?.limited||result.dialogue?.unavailable||result.dialogue?.incomplete||
      (result.server&&result.server.status!=='online'))return false;
  set(ctx,prefix+'memory/last-period.json',{schema:1,anchorDate:status.anchorDate,slot:status.slot,periodDays:status.periodDays,
    periodStart:status.periodStart,completedAt:new Date(now).toISOString(),reportId:result.reportId,
    tracked:result.tracked,candidates:result.candidates});
  return true;
}
