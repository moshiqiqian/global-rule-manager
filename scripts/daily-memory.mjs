import {get,main,parse,paths,set} from './engine/core.mjs';
import {finish as reportMaintenance} from './reports/alerts.mjs';
import {scan} from './scan-conflicts.mjs';
import {periodStatus} from './automation/cadence.mjs';
import {dailyPermit,hostThread,managerPolicy,requireManager} from './catalog/access.mjs';
import {refreshManaged} from './sessions/managed-registry.mjs';
import {publishManagement} from './reports/management-index.mjs';
import {recheckLayout} from './cc-install.mjs';

// 到期检查和手动维护共享断点。手动维护不提前登记周期完成。
export function runDomain(ctx,run,quote,daily,deadline){
  const event={batches:0};
  const finish=(outcome,reason)=>({...event,outcome,reason});
  try{
    const args={dialogues:true,seconds:35};
    if(daily)args['if-due']=true;
    if(quote){
      args.quote=true;
      if(daily)args[dailyPermit]=true;
    }
    // 进度中断立即续读。忙锁、断网和来源故障交给系统延时重试，避免在本机连续空转。
    while(event.batches<12&&Date.now()<deadline){
      event.batches++;
      const result=run(ctx,args);
      if(result?.busy)return finish('retry','busy');
      if(result?.complete&&result.ran===false&&result.period?.due===false)
        return finish('skipped',result.period.latestCompleted?'already-completed':'not-due');
      if(result?.server&&['offline','timeout','invalid','skipped'].includes(result.server.status))
        return finish('retry','server');
      if(result?.complete&&(daily?result.periodCompleted===true:
        !result.dialogue?.limited&&!result.dialogue?.unavailable&&!result.limited?.length)){
        event.sources=result.dialogue?.registered||0;
        event.waitingForFirstRecord=result.dialogue?.awaiting||0;
        event.candidates=result.candidates;
        event.newMemory=result.newMemory;
        return finish('completed',daily?'period-confirmed':'manual');
      }
      if(result?.dialogue?.incomplete||result?.complete===false&&result.ran!==false&&Number.isSafeInteger(result.hashed))continue;
      return finish('retry','unverified');
    }
    return finish('retry','checkpoint');
  }catch{
    // 故障摘要中不写入任何外部文本、路径、命令行或对话信息。
    return finish('retry','error');
  }
}
export function processBoth(ctx,run=scan,daily=false){
  if(!daily||hostThread(ctx))requireManager(ctx);
  const permit=daily?dailyPermit:undefined;
  const due=prefix=>!daily||periodStatus(ctx,prefix).due;
  const needed={general:due(''),quote:due('state/quote/')};
  const refresh=needed.general||needed.quote;
  if(daily&&refresh&&ctx.self!==false){
    try{recheckLayout(ctx,permit)}catch{ /* 继续走原有严格核验，未通过仍报告失败。 */ }
  }
  const discovery=refresh?refreshManaged(ctx,permit):null;
  if(discovery?.busy)return {batches:0,outcome:'retry',reason:'busy'};
  const domains={},deadline=Date.now()+8*60*1000;
  for(const scope of ['general','quote']){
    const quote=scope==='quote';
    if(needed[scope]&&discovery.blocked.includes(scope))domains[scope]={batches:0,outcome:'retry',reason:'missing'};
    else if(needed[scope])domains[scope]=runDomain(ctx,run,quote,daily,deadline);
    else domains[scope]={batches:0,outcome:'skipped',reason:periodStatus(ctx,quote?'state/quote/':'').latestCompleted?'already-completed':'not-due'};
  }
  const parts=Object.values(domains);
  const failed=parts.find(x=>x.outcome==='retry'),completed=parts.some(x=>x.outcome==='completed');
  const out={domains,batches:parts.reduce((n,x)=>n+x.batches,0),
    outcome:failed?'retry':completed?'completed':'skipped',
    reason:failed?.reason||(completed?(daily?'period-confirmed':'manual'):domains.general.reason)};
  if(refresh){
    out.registered=discovery.managed;
    out.added=discovery.created;
    out.removed=discovery.removed;
    if(publishManagement(ctx,permit).busy)return {...out,outcome:'retry',reason:'busy'};
  }
  return out;
}
export function runDaily(ctx,run=scan){
  const started=Date.now();
  const event={schema:1,startedAt:new Date(started).toISOString(),batches:0,outcome:'retry',reason:'error'};
  try{
    const settings=get(ctx,'global/consolidation.json');
    if(settings.periodDays!==1||settings.localTime!=='00:00'||settings.timezone!=='Asia/Shanghai')
      event.reason='configuration';
    else Object.assign(event,managerPolicy(ctx)?.daily?processBoth(ctx,run,true):
      runDomain(ctx,run,false,true,started+8*60*1000));
  }catch{ /* 故障只记录状态，不写入来源原文。 */ }
  Object.assign(event,reportMaintenance(ctx,event,dailyPermit));
  event.finishedAt=new Date().toISOString();
  set(ctx,'state/daily-run.json',event);
  return event;
}
main(import.meta.url,()=>{
  parse();
  const result=runDaily(paths());
  if(result.outcome==='retry')process.exitCode=1;
  return result;
});
