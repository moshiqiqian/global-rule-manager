import path from 'node:path'
import {ordinary,ensure,sha} from '../engine/roots.mjs'
import {intent} from '../engine/intent.mjs'
import {helperExamples} from './helper-guide.mjs'
import {helperLimits} from './helper-pool.mjs'
import {orderId} from './coordination-plan.mjs'

export const helperEntry=Object.freeze({
 entry:'coordinate --helpers [--file FILE]',project:'调度',host:'local',...helperLimits,
 allocation:'调度统一核全工作区。先复用，开发先用两席，其余弹性共享，紧急先行。排队不预留。单项验收释放执行位，空闲仍计保留。',
 cleanup:'仅满额有需求且无匹配时按最久闲置合格对象腾位，或原单项目全部结清时逐号处理。未决仍占保留位。',
 channels:{orca:'1.4.318 未核得安全单删',opencode:'2.3.2 删除含子项，未接通独占与回查'},
 temporary:true,paired:false,business:false,authorityInherited:false,registered:false,enabled:false,
 pending:'先核全局在办、唯一直属、职责、授权和预留。接续按原操作及回执重核。私人台账与授权不迁移。'
})
const hash=x=>sha(JSON.stringify(x))
const distinct=a=>Array.isArray(a)&&new Set(a).size===a.length
const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
const resource=p=>typeof p==='string'&&p.length<=200&&p.normalize('NFC')===p&&
 p.split('/').every(part=>/^[\p{L}\p{N}._-]+$/u.test(part)&&!/[.]$/.test(part)&&!/^(?:aux|nul|prn|con|com\d|lpt\d)(?:\.|$)/i.test(part))
const sameWrite=(a,b)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/')

// 请求只描述逻辑写域和职责。不能提交原生编号、证明、名额或实际文件操作。
export function helperPlan(input){
 ensure(shape(input,['schema','task','revision','requests','analysis'])&&input.schema===1&&orderId(input.task)&&
  typeof input.revision==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(input.revision)&&
  Array.isArray(input.requests)&&input.requests.length>0&&input.requests.length<=64,'须提供原单、范围版本和申请')
 const graph=new Map()
 for(const r of input.requests){
  ensure(shape(r,['duty','role','mode','priority','after','writes'])&&orderId(r.duty)&&!graph.has(r.duty)&&
   ['开发','测试','质检','杂活','调度'].includes(r.role)&&['执行','验证'].includes(r.mode)&&
   ['urgent','normal'].includes(r.priority)&&distinct(r.after)&&r.after.every(orderId)&&
   distinct(r.writes)&&r.writes.every(resource),'临时职责、角色、依赖或相对写域不符')
  const writes=r.writes.map(p=>p.toLowerCase())
  ensure(distinct(writes)&&!(r.mode==='验证'&&writes.length),'独立验证只读，写域不能重名')
  graph.set(r.duty,{...r,writes})
 }
 const {schema,task,revision}=input
 const digest=hash({schema,task,revision,requests:[...graph.values()]})
 const reasoning=intent(input.analysis,'helpers',digest)
 const deps=new Map(),waves=[]
 while(deps.size<graph.size){
  const ready=[...graph.values()].filter(r=>!deps.has(r.duty)&&r.after.every(k=>deps.has(k)))
  ensure(ready.length,'依赖不明或成环')
  waves.push(ready.map(r=>r.duty))
  for(const r of ready){
   const ancestors=new Set(r.after.flatMap(k=>[k,...deps.get(k)]))
   for(const [name] of deps){
    if(ancestors.has(name))continue
    ensure(!graph.get(name).writes.some(p=>r.writes.some(q=>sameWrite(p,q))),'并行写域重叠，先划界或登记依赖')
   }
   deps.set(r.duty,ancestors)
  }
 }
 return {...helperEntry,task,revision,digest,reasoning,waves,onlyPreview:true,changed:false,
  jobs:[...graph.values()].map(r=>({...r,scope:hash([digest,r]),needsReview:!reasoning||reasoning.uncertain})),
  available:null,reserved:0,created:0,deleted:0}
}
export function helperPreview(args){
 if(args.length===1)return {...helperEntry,examples:helperExamples}
 ensure(args.length===3&&args[1]==='--file'&&path.isAbsolute(args[2])&&/\.json$/i.test(args[2]),'仅支持 --helpers --file 绝对路径，不能直接申请名额、创建或删除')
 const bytes=ordinary(args[2])
 ensure(bytes.length<=131072,'申请过大')
 return helperPlan(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes)))
}
