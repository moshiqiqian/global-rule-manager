import {coordinationPlan,leads} from './coordination.mjs'
import {label,checkPeople} from './offline-people.mjs'
import {ensure,sha} from '../engine/roots.mjs'
import {secrets} from '../engine/policy.mjs'

// 输入只描述工作和证据位置。身份与直属来自本机独立核实的当前名册。
const digest=v=>sha(JSON.stringify(v))
// 这里列的是可直达的岗位，不改变初始化时要求的主管见证。
const offices=[...leads,'杂活']
const bound=p=>p&&/^[a-f0-9]{20}$/.test(p.key)&&/^[a-f0-9]{20}$/.test(p.id)&&/^[a-f0-9]{64}$/.test(p.source)
export function principal(people,office){
 checkPeople(people)
 ensure(offices.includes(office),'仅限登记的当前主管')
 const matches=people.filter(p=>p.name===office&&
  (p.project==='综合'||office!=='调度'&&p.project===office))
 const [p]=matches
 ensure(matches.length===1&&bound(p)&&!p.pair&&p.nonBusiness===false&&p.manager==='综合/综合'&&
  p.duty===(office==='调度'?'调度主对话':'主对话'),'主管缺失、职责或当前绑定不唯一，请核对独立登记')
 return p
}
export const orderId=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(x)&&
 !/^(aux|nul|prn|con|com\d|lpt\d)$/i.test(x)
const brief=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160&&
 !secrets.test(x)&&!/[\x00-\x1f]|orca_session_id:|[A-Za-z]:[\\/]/i.test(x)
const shape=(o,names)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>names.includes(k))
const time=x=>brief(x)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x))
function validate(q){
 ensure(shape(q,['schema','order','requester','complex','steps','simple','designated','changes'])&&
  q.schema===1&&orderId(q.order)&&offices.includes(q.requester)&&typeof q.complex==='boolean'&&
  (!('simple' in q)||typeof q.simple==='boolean')&&Array.isArray(q.steps)&&q.steps.length<=64,'请核对原单、交付主管及步骤')
 const names=new Set(),jobs=new Set()
 for(const s of q.steps){
  ensure(shape(s,['id','owner','role','duty','after','criteria','eta'])&&orderId(s.id)&&s.id!=='all'&&!names.has(s.id)&&
   brief(s.owner)&&/^[^/]+\/[^/]+$/.test(s.owner)&&['执行','验证'].includes(s.role)&&brief(s.duty)&&
   brief(s.criteria)&&time(s.eta)&&Array.isArray(s.after)&&new Set(s.after).size===s.after.length,'步骤、职责、依赖、时区或验收标准待核')
  const k=digest([s.role,s.duty])
  ensure(!jobs.has(k),'同单职责重复，先查已有步骤')
  jobs.add(k);names.add(s.id)
 }
 if('changes' in q)ensure(q.simple===true,'分级判断只供直答，不登记或变更任务')
 if(q.simple)ensure(!q.complex&&!names.size&&!q.designated,'简单直答不能包含委托')
 else ensure(names.size,'缺少步骤')
 if('designated' in q)ensure(q.steps.some(s=>s.owner===q.designated),'指定对象与步骤不符')
 const done=new Set()
 while(done.size<names.size){
  const ready=q.steps.filter(s=>!done.has(s.id)&&s.after.every(k=>done.has(k)))
  ensure(ready.length,'依赖缺失或成环')
  for(const s of ready)done.add(s.id)
 }
 return q.simple?'直答':q.designated?'指定':q.complex||q.steps.length>1?'调度':'直办'
}
export function routeOf(q){return validate(q)}

function assignments(q,people,route){
 if(route==='直答')return []
 principal(people,q.requester)
 if(route==='调度')principal(people,'调度')
 const byName=new Map(people.map(p=>[label(p),p]))
 const get=n=>{
  const p=byName.get(n)
  ensure(bound(p),'负责人或其当前绑定缺失，请先由原主管核实')
  return p
 }
 const roles=new Map()
 const tasks=q.steps.map(s=>{
  const p=get(s.owner),lead=get(p.manager)
  ensure(!roles.has(p.key)||roles.get(p.key)===s.role,'执行与独立验证身份不得复用')
  roles.set(p.key,s.role)
  if(p.project==='调度')ensure(p.nonBusiness===true&&p.duty===(s.role==='执行'?'临时执行':'独立核验')&&
   p.manager==='综合/调度'&&route==='调度','临时岗位或直属关系不符')
  const pair=p.pair&&get(p.pair)
  if(pair){
   ensure(pair.pair===s.owner&&pair.name===p.name&&pair.manager!==p.manager,'开发质检配对不符')
   ensure(s.role===(p.project==='开发'?'执行':'验证'),'固定专项角色不符，开发执行、同名质检独立验证')
  }
  const binding=digest([p.source,lead.source,pair?.source??null,p.key,p.id,p.manager,s.role,s.duty])
  return {...s,manager:p.manager,binding,temporary:p.project==='调度',businessAllowed:false,
   status:s.after.length?'等待依赖':'待接续'}
 })
 // 仅检查本步的实际依赖。中转或合流不能掩盖其他专项，独立分支互不干扰。
 const byId=new Map(tasks.map(s=>[s.id,s]))
 for(const s of tasks){
  const actor=get(s.owner)
  if(actor.project!=='质检'||!actor.pair)continue
  const ancestors=new Set(s.after)
  for(const id of ancestors){
   const dep=byId.get(id),owner=get(dep.owner)
   if(owner.project==='开发'&&owner.pair)ensure(actor.pair===dep.owner,'质检须由开发同名独立配对')
   for(const parent of dep.after)ancestors.add(parent)
  }
 }
 return tasks
}
function advance(tasks,events){
 const seen=new Map(),used=new Set()
 let closed=false
 for(const e of events){
  ensure(shape(e,['id','step','type','evidence'])&&orderId(e.id)&&typeof e.evidence==='string'&&/^[a-f0-9]{64}$/.test(e.evidence),'请核对回报编号和独立证据摘要')
  if(seen.has(e.id)){ensure(seen.get(e.id)===digest(e),'同号回报冲突');continue}
  ensure(!closed&&!used.has(e.evidence),'已关闭或回执跨步骤复用')
  seen.set(e.id,digest(e));used.add(e.evidence)
  if(e.type==='accepted'){
   ensure(e.step==='all'&&tasks.length&&tasks.every(s=>s.status==='已核回执'),'先逐项取得回执，再核原派单方验收')
   closed=true;continue
  }
  const s=tasks.find(t=>t.id===e.step)
  ensure(s,'步骤不存在')
  const next=new Map([
   ['blocked',['待接续','受阻']],['resume',['受阻','待接续']],
   ['submitted',['待接续','已回报待验收']],['verified',['已回报待验收','已核回执']]
  ]).get(e.type)
  ensure(next&&s.status===next[0],'步骤尚未就绪或回报顺序错误')
  s.status=next[1];s.evidence=e.evidence
  for(const t of tasks)if(t.status==='等待依赖'&&t.after.every(k=>tasks.find(x=>x.id===k).status==='已核回执'))t.status='待接续'
 }
 return closed
}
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
function grades(rows){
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
export function plan(request,people,events=[]){
 const route=validate(request)
 ensure(Array.isArray(events)&&events.length<=2048&&(route==='调度'||!events.length),'此路线不接受调度事件')
 const steps=assignments(request,people,route),closed=advance(steps,events)
 if('changes' in request)return {order:request.order,requester:request.requester,route,steps,closed,
  verification:grades(request.changes),cleanupAllowed:false,acceptedByHost:false,enabled:false,
  instruction:'按原单核实际后果和适用证据。仅分级，不派发、不授权、不代签。'}
 return {...coordinationPlan(),order:request.order,requester:request.requester,route,steps,closed,
  ready:steps.filter(x=>x.status==='待接续').map(x=>x.id),cleanupAllowed:false,acceptedByHost:false,
  instruction:closed?'已记录验收依据。仅另行核准的无依赖工作副本可整理，保留会话和历史。':
   route==='调度'?'由原主管核当前综合/调度身份后原生 handoff。调度逐项复用在办、核交代培训与回执，按原消息 reply 交回。':
   route==='直答'?'直接答复，不派发。':'核准指定或单岗负责人，沿原单直接办理，不另建任务。'}
}
