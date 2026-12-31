// Resolve a current primary role, never create a registration or send a message.
import {ensure} from '../engine/roots.mjs'
import {digest,unique} from '../engine/codex-local.mjs'
import {demand} from '../engine/platform-scope.mjs'
import {roleRegistry,management,reportsTo} from '../memory/platform-roles.mjs'
import {inspectTrail,ready,scope} from './training-proof.mjs'
import {rolePosition,confirmPosition} from './platform-orca.mjs'
const original=id=>typeof id==='string'&&/^msg_[a-zA-Z0-9_-]{1,120}$/.test(id)
const offices=['开发','质检','测试','杂活','调度']

// The native inbox exposes a thread, not a direct reply. Never query it
// here. Use only an explicit delivery/reply pair on the current trail.
function assess(s,o){
 const a=s.principal
 const view={platform:s.platform,role:o.role,identity:'verified',position:'pending',candidate:false,
  association:o.reply?'pending':'not-requested',correlated:false,reusable:false,training:false,dispatchable:false,permissionsGranted:false,sent:false,missing:[]}
 let state
 try{state=rolePosition(s,o.role)}catch{
  view.missing.push('缺本端唯一项目、主工作区实例或可信 Chat 登记')
  return {view}
 }
 const {records,opened,w,dir}=state
 const single=records.length===1?records[0]:null
 view.position=!records.length?'missing':!single?'ambiguous':opened.includes(single.id)?'open':'registered-unmounted'
 view.candidate=!!single?.native
 if(!view.candidate)view.missing.push('缺本端唯一 Chat 及末端原生号')
 let reason='缺本端独立管理授权'
 const proof=[state,o.handoff,o.reply]
 let address
 try{
  const manager=management(s,a.provider)
  ensure(manager.key===a.key,reason)
  reason='缺本端受管、客户端、派单或退役登记'
  const {rows,subject,schema}=roleRegistry(s,a)
  reason='缺本端综合本人受管、客户端及在用主岗对应'
  const master=subject(a.key)
  ensure(master.pin.label==='综合'&&master.row.name==='综合'&&master.row.project==='综合'&&master.row.id===a.id,reason)
  reason='缺本端唯一在用项目主岗和正式职责'
  const r=unique(rows,r=>r.platform===a.provider&&r.active===true&&r.project===o.role&&r.name===o.role)
  ensure(r&&r.id!==a.id&&typeof r.duty==='string'&&r.duty.trim(),reason)
  reason='缺目标受管、客户端、当前工作区实例或直属关系'
  const target=subject(r.key)
  ensure(target.pin.label==='其他'&&target.pin.project===o.role&&target.pin.scope==='general'&&
   reportsTo(r,master.row)&&r.path===dir&&r.projectId===w.project&&r.workspace===w.id&&
   (r.instanceId??r.instance)===w.instance&&(r.instance===undefined||r.instance===w.instance),reason)
  reason='目标原号、末端原生号与登记不符'
  const match=unique(records,v=>v.native&&v.id===r.id&&v.key===r.key)
  ensure(match,reason)
  if(!single){
   const open=opened.includes(match.id)
   confirmPosition(match.id,w,a.provider,open)
   view.candidate=true
   view.position=open?'open':'registered-unmounted'
   view.missing=[]
  }
  proof.push(manager,master,target)
  reason='缺当期派单表或原代次、直属和凭据轨迹有冲突'
  ensure(schema===2&&!inspectTrail(r,rows),reason)
  view.training=ready(r)
  if(o.reply){
   const direct=unique(r.history,e=>e.scope===scope(r)&&e.version===r.version&&e.review&&
    e.review.delivery===o.handoff&&e.review.reply===o.reply)
   if(!direct){
    view.missing.push('原交代与回件缺直接配对，仅同一线程不能接续')
    return {view}
   }
   view.correlated=true
   view.association='direct'
   if(direct!==r.history.at(-1)||direct.status!=='已通过'){
    view.missing.push('原回件可追溯，未对应当前通过的直属验收')
    return {view}
   }
  }
  view.reusable=true
  reason='缺当期独立送达、本人复述或直属验收，或所需版本已变'
  ensure(view.training,reason)
  view.dispatchable=true
  address=r.address
 }catch{view.missing.push(reason)}
 return {view,address,version:digest([s.version,view,proof])}
}

export function findRole({scope:s,recheck},o){
 demand(s)
 ensure(!s.sandbox&&s.principal?.name==='综合'&&offices.includes(o.role)&&
  (!process.env.ORCA_ENVIRONMENT||process.env.ORCA_ENVIRONMENT==='local')&&!process.env.ORCA_PAIRING_CODE,
  '仅限本机已核综合本人按独立项目核开发、质检、测试、杂活或调度')
 ensure((!o.handoff&&!o.reply)||(original(o.handoff)&&original(o.reply)&&o.handoff!==o.reply),
  '原交代和回信须同时提供不同的原始消息号')
 const first=assess(s,o)
 recheck();demand(s)
 const again=assess(s,o)
 ensure(digest(first)===digest(again)&&(!o.expect||o.expect===again.version),'本人、位置、职责或回执变化，停止接续')
 recheck();demand(s)
 return {...again.view,...(again.view.dispatchable?{version:again.version}:{}),
  ...(again.view.dispatchable&&o.expect&&!o.summary?{address:again.address}:{})}
}
