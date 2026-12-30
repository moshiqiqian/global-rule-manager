import {resumeNight,stageNight} from './automation/night-check.mjs'
import {pendingLegacy} from './briefing/experience-summary.mjs'
import {evidence} from './briefing/period-proof.mjs';
import {day,get,hash,json,main,parse,paths,set} from './engine/core.mjs';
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
    // 暂缺普通区身份时，保留分域 blocked 结果，不用不完整名册重建共享索引。
    if(!discovery.blocked.includes('general')&&publishManagement(ctx,permit).busy)return {...out,outcome:'retry',reason:'busy'};
  }
  return out;
}
export function runDaily(ctx,run=scan,nightHost=null){
  const started=Date.now();
  const event={schema:1,startedAt:new Date(started).toISOString(),batches:0,outcome:'retry',reason:'error'};
  try{
    const settings=get(ctx,'global/consolidation.json');
    if(settings.periodDays!==1||settings.localTime!=='00:00'||settings.timezone!=='Asia/Shanghai')
      event.reason='configuration';
    else {
      const both=managerPolicy(ctx)?.daily
      Object.assign(event,both?processBoth(ctx,run,true):runDomain(ctx,run,false,true,started+8*60*1000))
      event.night={}
      for(const scope of both?['general','quote']:['general']){
        const part=event.domains?.[scope]??event
        if(part.reason==='not-due'||!event.domains&&both)continue
        try{
          if(part.outcome==='retry')stageNight(ctx,scope,{runtime:part.reason})
          event.night[scope]=resumeNight(ctx,scope,nightHost,started,dailyPermit)
        }catch{event.night[scope]={unavailable:true}}
      }
    }
  }catch{ /* 故障只记录状态，不写入来源原文。 */ }
  Object.assign(event,reportMaintenance(ctx,event,dailyPermit));
  event.finishedAt=new Date().toISOString();
  // 最新检查仍如实报告失败。仅带到下一轮核对，绝不把保留凭证当作本轮成功。
  let previous
  try{previous=get(ctx,'state/daily-run.json',null)}catch{}
  const retained={}
  for(const scope of ['general','quote']){
    const proof=previous?.completions?.[scope]??previous?.lastValid?.[scope]
    const at=Date.parse(proof?.record?.finishedAt)
    if(proof?.domain===scope&&Number.isFinite(at)&&at<=started&&day(0,at)===day(0,started)&&
       proof.digest===hash(json([proof.binding,proof.record])))retained[scope]=proof
  }
  // 发现阶段就被锁住时没有分域尝试，也不能抹掉同日可重核的独立依据。
  if(!event.domains&&event.outcome==='retry'){
    for(const scope of ['general','quote']){
      if(retained[scope])continue
      try{
        const held=pendingLegacy(ctx,previous,scope,started)
        if(held)retained[scope]=held
      }catch{ /* 不生成完成状态 */ }
    }
  }
  if(event.domains){
    const completions={}
    for(const [scope,prefix] of [['general',''],['quote','state/quote/']]){
      try{
        const skipped=event.domains[scope]?.outcome==='skipped'
        const config=get(ctx,'global/consolidation.json'),manager=get(ctx,'global/management.json')
        const period=get(ctx,prefix+'memory/last-period.json',null)
        const args=[day(0,started),Date.now(),scope,period,config,manager]
        const pending=skipped&&!retained[scope]?pendingLegacy(ctx,previous,scope,started):null
        const proof=evidence(event,...args,skipped?retained[scope]??pending?.proof:null)
        if(pending&&(pending.blocked||event.outcome==='retry')){
          if(proof)retained[scope]=pending
          continue
        }
        if(proof){completions[scope]=proof;delete retained[scope]}
      }catch{ /* 凭证异常不能用旧检查结果补齐。 */ }
    }
    event.completions=completions
  }
  if(Object.keys(retained).length)event.lastValid=retained
  set(ctx,'state/daily-run.json',event);
  return event;
}
main(import.meta.url,()=>{
  parse();
  const result=runDaily(paths());
  if(result.outcome==='retry')process.exitCode=1;
  return result;
});
