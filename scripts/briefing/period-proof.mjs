import {hash,json} from '../engine/core.mjs'
// 两个只读入口共用北京时间周期和计数判断，拒绝 Date.parse 隐式归一化的非法日期。
const count=n=>Number.isSafeInteger(n)&&n>=0
const counts=(row,names)=>names.every(name=>!Object.hasOwn(row,name)||count(row[name]))
export function stamp(s){
 if(typeof s!=='string'||!/^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(s))return NaN
 const date=s.slice(0,10),ms=Date.parse(date)
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==date)return NaN
 return Date.parse(s)
}
export function validRun(run,day,now){
 const statuses=['general','quote'].map(d=>run?.domains?.[d]?.outcome)
 const expected=statuses.includes('retry')?'retry':statuses.includes('completed')?'completed':'skipped'
 if(!run||run.outcome==='completed'&&run.reason!==undefined&&run.reason!=='period-confirmed'||run.schema!==undefined&&run.schema!==1||run.outcome!==expected||!['completed','skipped','retry'].includes(run.outcome)||
    run.outcome==='skipped'&&run.reason!=='already-completed'||!counts(run,['batches','registered'])||
    run.alerts&&!counts(run.alerts,['open','important']))return false
 const midnight=stamp(day+'T00:00:00+08:00'),end=stamp(run.finishedAt)
 const start=!Object.hasOwn(run,'startedAt')&&run.schema===undefined?midnight:stamp(run.startedAt)
 return midnight<=start&&start<=end&&end<midnight+86400000&&end<=now
}
function completed(run,day,now,domain,period,config){
 const info=run?.domains?.[domain]
 if(!validRun(run,day,now)||info?.outcome!=='completed'||!count(info.candidates)||
    !counts(info,['sources','batches','waitingForFirstRecord','newMemory'])||
    !period||!counts(period,['tracked','candidates'])||
    Object.hasOwn(period,'candidates')&&period.candidates!==info.candidates)return false
 const midnight=stamp(day+'T00:00:00+08:00'),end=stamp(period.completedAt)
 if(stamp(period.periodStart)!==midnight)return false
 if(run.schema===1&&(!config||!count(period.candidates)))return false
 if(config||['schema','anchorDate','periodDays','slot'].some(k=>Object.hasOwn(period,k))){
  if(period.schema!==1||period.periodDays!==1||!count(period.slot)||
     stamp(period.anchorDate+'T00:00:00+08:00')+period.slot*86400000!==midnight||
     config&&(config.schema!==1||config.anchorDate!==period.anchorDate||config.timezone!=='Asia/Shanghai'||
       config.periodDays!==1||config.localTime!=='00:00'))return false
 }
 const start=run.startedAt===undefined?midnight:stamp(run.startedAt)
 const from=Object.hasOwn(info,'startedAt')?stamp(info.startedAt):start
 const to=Object.hasOwn(info,'finishedAt')?stamp(info.finishedAt):stamp(run.finishedAt)
 return start<=from&&from<=end&&end<=to&&to<=stamp(run.finishedAt)
}

// 检查回执只说明此次做了什么。保留分域完成事实，不保留授权结论或组正文。
export function evidence(run,day,now,domain,period,config,manager,prior){
 if(!validRun(run,day,now)||run.schema===1&&(!manager?.daily||manager.platform!=='codex'||
    manager.access!=='all-sessions'||manager.schema!==1||!/^[a-f0-9]{20}$/.test(manager.key)))return null
 const info=run.domains?.[domain]
 const binding=hash(json([domain,day,period,config,manager]))
 if(info?.outcome==='skipped'){
  if(info.reason!=='already-completed'||run.schema===1&&!config||!counts(info,['batches','sources','candidates','newMemory','waitingForFirstRecord']))return null
  if(run.schema===1&&(!count(period?.candidates)||period.schema!==1))return null
  const proof=Object.hasOwn(run,'completions')?run.completions?.[domain]:prior
  if(!proof||proof.binding!==binding||proof.domain!==domain||proof.digest!==hash(json([binding,proof.record])))return null
  const record=proof.record
  if(!completed(record,day,now,domain,period,config)||
    stamp(record.finishedAt)>stamp(run.startedAt??run.finishedAt))return null
  return proof
 }
 if(info?.reason!==undefined&&info.reason!=='period-confirmed')return null
 if(!completed(run,day,now,domain,period,config))return null
 const row={outcome:'completed'}
 for(const key of ['sources','newMemory','candidates','startedAt','finishedAt'])if(Object.hasOwn(info,key))row[key]=info[key]
 const record={outcome:'completed',startedAt:run.startedAt??day+'T00:00:00+08:00',finishedAt:run.finishedAt,domains:{[domain]:row}}
 const proof={domain,binding,record,digest:hash(json([binding,record]))}
 if(Object.hasOwn(run,'completions')&&json(run.completions?.[domain])!==json(proof))return null
 return proof
}
