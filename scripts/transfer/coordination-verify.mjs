import {ensure} from '../engine/roots.mjs'
import {secrets} from '../engine/policy.mjs'
export const orderId=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(x)&&
 !/^(aux|nul|prn|con|com\d|lpt\d)$/i.test(x)
export const brief=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160&&
 !secrets.test(x)&&!/[\x00-\x1f]|orca_session_id:|[A-Za-z]:[\\/]/i.test(x)
export const shape=(o,names)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>names.includes(k))
// A read-only recommendation for the current handoff. It never approves a
// change or consumes an independent result in a project ledger.
const checks=[
 {grade:'文字',steps:['维护人核冲突与重复','适用身份读回原件'],record:['原件版本','读回结果'],pending:'生效待核'},
 {grade:'局部小修',steps:['开发复现、修复和自测','两主管沿原单交接一次','同名质检同版快核原例和直接影响'],
  record:['版本','复现步骤','自测结果','独立结论'],pending:'同名快核待办'},
 {grade:'普通功能',steps:['开发自测','测试在获准真实环境用隔离资料走用户流程','同名质检按需求和实证补缺'],
  record:['版本','需求与影响','自测','真实流程及缺项','独立结论'],pending:'实测与独判待核'},
 {grade:'完整独验',steps:['开发自测','获准环境隔离实测','同名独验关键链路、权限和数据保护','核失败保全和回退'],
  record:['版本','范围及风险','实测与缺证','保护与回退依据','独立结论'],pending:'完整独验待办'}
]
export function grades(rows){
 ensure(Array.isArray(rows)&&rows.length>0&&rows.length<=64,'请按实际影响分项说明改动')
 const byId=new Map()
 for(const r of rows){
  ensure(shape(r,['id','kind','effect','risk','reason','reproducible','bounded','reversible','affects'])&&
   orderId(r.id)&&!byId.has(r.id)&&brief(r.reason)&&['text','fix','feature','core'].includes(r.kind)&&
   ['none','behavior','execution','permission','data','unknown'].includes(r.effect)&&
   ['low','normal','major','unknown'].includes(r.risk)&&
   ['reproducible','bounded','reversible'].every(k=>!(k in r)||typeof r[k]==='boolean')&&
   (!('affects' in r)||Array.isArray(r.affects)&&r.affects.length<rows.length&&
    r.affects.every(k=>orderId(k)&&k!==r.id)&&new Set(r.affects).size===r.affects.length),'改动、后果、依据或影响范围不清')
  const critical=r.kind==='core'||r.risk==='major'||['permission','data'].includes(r.effect)
  const uncertain=r.effect==='unknown'||r.risk==='unknown'
  const prose=r.kind==='text'&&r.effect==='none'&&r.risk==='low'
  const local=r.kind==='fix'&&r.effect!=='execution'&&r.risk==='low'&&r.reproducible&&r.bounded&&r.reversible
  const level=critical?3:uncertain?2:prose?0:local?1:2
  byId.set(r.id,{level,gap:uncertain,source:r.id})
 }
 // Propagate only through declared effects. An independent edit in the
 // same delivery is not escalated just because another part is sensitive.
 let changed=true
 while(changed){
  changed=false
  for(const r of rows)for(const id of r.affects??[]){
   const from=byId.get(r.id),to=byId.get(id)
   ensure(to,'缺少实际受影响项')
   if(from.level>to.level){to.level=from.level;to.source=from.source;changed=true}
   if(from.gap&&!to.gap){to.gap=true;changed=true}
  }
 }
 return rows.map(({id,reason})=>{
  const {level,gap,source}=byId.get(id)
  return {id,reason,source,...structuredClone(checks[level]),independent:level>0,
   ...(gap?{pending:'仅针对缺证范围核实实际后果，未核不降级'}:{}),approved:false}
 })
}
export function verification(q){
 ensure(shape(q,['schema','order','requester','complex','steps','simple','changes'])&&
  q.schema===1&&orderId(q.order)&&['综合','开发','质检','测试','调度','杂活'].includes(q.requester)&&
  q.simple===true&&q.complex===false&&Array.isArray(q.steps)&&!q.steps.length,'仅支持四档直答，不受理派单')
 return {order:q.order,requester:q.requester,route:'直答',steps:[],closed:false,
  verification:grades(q.changes),cleanupAllowed:false,acceptedByHost:false,enabled:false,
  instruction:'按原单核实际后果和适用证据。仅分级，不派发、不授权、不代签。'}
}
