import {activation} from './activation.mjs'
export const caseLimit=1024
import {helperLimits} from './helper-pool.mjs'
import path from 'node:path'
import {createHash} from 'node:crypto'

// These are requirements on a trusted local adapter, not fields inferred from Chat JSON.
export const leads=['综合','开发','质检','测试','调度']
export const verificationGuide='按实际后果分级，混合改动只提高相互影响部分。纯文字由维护人核冲突、去重和适用身份实读，未读记生效待核，不另派独检。局部可退且可复现、影响明确的小修由开发修复自测，两主管沿原单交接一次，同名质检同版快核原例及影响。只记版本、复现步骤、自测结果和独立结论。普通功能由开发自测，测试在获准真实环境用隔离数据走用户流程，质检对照需求和实证补缺。涉及核心架构、数据安全或现实重大风险须完整独验关键链路、保护及失败回退。配置也按执行、权限和数据后果判断。已过且无影响的只引原证，缺证只核相关项。沿用原授权和放行条件。'
export const reviewGuide=verificationGuide+'需要完整验收或已采用正式台账时，调度从需求阶段统一协调版本、依赖、接口、标准和部署条件，归集期间小修及遗留。测试与质检并行独立设计。变更用 coordinate --resume ORDER --project PROJECT --amend FILE 核对原授权、原单和台账，按影响更新用例、重新确认。全部实现、自测和同范围确认后统一送检。正式退回由两主管联合查因、集中修复、同版复验，未过扩验。回执用北京时间，次数不作放行依据。逐例登记负责人、前证版本与范围、变更依赖及判断依据。仅不受影响的独验通过项可引用，不计新跑。缺证、失败或受影响须补验。质检接单、变更和复验前评估并行，先复用调度内同权隔离助手，再申请名额。记分工、交回、验收或不拆理由。三时点各留原回执，变更不替代接单。首项完成或实现交齐前先评估，送验后首次复验交接前再评估，迟报留痕且保留缺口。自测、辅助交回、独验与放行按用途分开。固定同名专项独判，主管放行。零点自检先查原操作和复发见证，再按原号接续，未知不重发，次期有据复核。保留原号跨期用途，历史或更正依据不足不得闭单、续次或重复发送。'
export const projectGuide='调度主管在综合项目，临时岗在调度项目的已核工作区。按任务、职责与完整身份查重。执行和独立验证分开，每人仅有一个直属。受托时由综合项目的调度主对话全程负责。首项任务前核实交代、本人复述和直属验收。不得读取其他任务记忆，不继承业务资格或共享组。'+reviewGuide
export const reviewEntry={schema:2,impact:['parallel','matrix','helperReceipt'],caseLimit,entry:'coordinate --file FILE',resume:'coordinate --resume ORDER --project PROJECT',
  analysis:{intent:'coordinate',source:'evidence',fields:['facts','requirements','inferences','evidence','unknowns','conflicts'],authority:false},
  amend:'coordinate --resume ORDER --project PROJECT --amend FILE',timezone:'Asia/Shanghai',
  localEvidenceOnly:true,policy:reviewGuide+' 原单变更用 --amend 预演并按原消息核准，重核台账基线、受影响步骤、用例与确认。未核送达不重派。',automaticApproval:false}
const requireProof=(v,m)=>{if(!v)throw Error(m)}
const text=x=>typeof x==='string'&&!!x.trim()&&x===x.trim()&&!/[\x00-\x1f]/.test(x)
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export function coordinationPlan(){
 return {policy:'指定优先，简单直答，单岗直办，跨组或并行任务交调度，原主管负责交付',entry:'coordinate --file / --resume',helpers:'coordinate --helpers',project:'调度',manager:'综合/调度',roles:['执行','验证'],enabled:false,review:reviewEntry,
  pending:['原生主线程与绑定连续性','主管及权限现行性','专用范围完整回查及撤销','真实收件人与送达、复述和验收']}
}
function subject(x,w){
 requireProof(x&&x.platform==='codex'&&x.main===true&&x.active===true&&x.bound===true&&
  [x.id,x.key,x.thread,x.version].every(text)&&Number.isSafeInteger(x.generation)&&x.generation>0&&
  x.workspace===w.id&&x.projectId===w.projectId&&x.cwd===w.path,'主线程或身份待核')
 return digest([x.platform,x.id,x.key,x.thread,x.workspace,x.projectId,x.cwd,x.generation,x.version])
}
function workspace(w,name){
 requireProof(w&&w.local===true&&w.folder===true&&w.active===true&&w.continuity===true&&
  w.name===name&&text(w.path)&&path.isAbsolute(w.path)&&path.basename(w.path)===name&&
  text(w.repoId)&&w.projectId==='repo:'+w.repoId&&w.id===w.repoId+'::'+w.path,'项目或工作区待核')
}
function duty(q){
 requireProof(q&&[q.task,q.duty].every(text)&&['执行','验证'].includes(q.role),'任务或职责待核')
 return digest([q.task,q.role,q.duty])
}
function identitySet(s){
 requireProof(s.complete===true&&s.authorized===true,'缺少完整身份或权限依据')
 workspace(s.root,'综合');workspace(s.pool,'调度')
 requireProof(s.root.projectId!==s.pool.projectId,'项目不独立')
 const all=[...s.leaders,...s.children]
 for(const k of ['id','key','thread'])requireProof(new Set(all.map(x=>x[k])).size===all.length,'身份冲突')
 const leaders=new Map()
 for(const x of s.leaders){
  requireProof((leads.includes(x.office)||x.office==='杂活')&&!leaders.has(x.office)&&x.managerVerified===true,'主管待核')
  const w=x.office==='杂活'?x.root:s.root
  if(x.office==='杂活'){
   workspace(w,'杂活')
   requireProof(x.currentAuthority===true&&text(w.instanceId)&&text(w.projectHostSetupId)&&
    ![s.root.projectId,s.pool.projectId].includes(w.projectId),'杂活主管实例或现行授权待核')
  }
  leaders.set(x.office,subject(x,w))
 }
 requireProof(leads.every(n=>leaders.has(n)),'主管缺失')
 const used=new Set()
 for(const c of s.children){
  subject(c,s.pool)
  const k=duty(c)
  requireProof(!used.has(k)&&c.temporary===true&&(!Object.hasOwn(c,'business')||c.business===false)&&(!Object.hasOwn(c,'shared')||c.shared===false)&&
   typeof c.delegated==='boolean'&&leaders.has(c.requester)&&c.owner===(c.delegated?'调度':c.requester)&&(!c.delegated||c.requester!=='调度')&&
   leaders.get(c.owner)===c.parent&&text(c.parent),'归属不明或重复')
  used.add(k)
 }
 return leaders
}

// The snapshot and actor come only from the adapter. No CLI-supplied identity or proof.
export function decide(s,q){
 const leaders=identitySet(s),key=duty(q)
 const requester=leaders.get(q.requester),owner=q.delegated?'调度':q.requester,parent=leaders.get(owner)
 requireProof(typeof q.delegated==='boolean'&&requester&&(!q.delegated||owner!==q.requester),'委托关系不明')
 const c=s.children.find(x=>duty(x)===key)
 const child=c?subject(c,s.pool):null
 requireProof(s.actor===parent||s.actor===requester||(child&&s.actor===child),'不属于当前任务')
 requireProof(s.permitted===true&&s.fixedMatch===false&&s.eventsComplete===true,'优先复用固定专项或补核依据')
 requireProof(text(s.pool.instanceId)&&text(s.pool.projectHostSetupId),'实例待核')
 const fields=[key,requester,parent,s.pool.id,q.delegated,s.pool.instanceId,s.pool.projectHostSetupId]
 const route=digest(fields)
 if(c)requireProof(c.requester===q.requester&&c.delegated===q.delegated&&c.parent===parent&&c.route===route,'已有其他直属或需重新核验')
 let stamp
 if(c){
  const e=c.activation
  const state=activation({manager:owner,id:c.id,workspaceId:c.workspace,project:'调度'},e,c.activationDigest)
  requireProof(c.activationDigest&&e.managerKey===s.leaders.find(x=>x.office===owner).key&&
   e.thread===c.thread&&e.key===c.key&&e.root.instanceId===s.pool.instanceId&&
   e.root.projectHostSetupId===s.pool.projectHostSetupId,'已有会话绑定变化')
  if(!state.active)return {route,next:'待激活',reuse:true,mayCreate:false,trained:false,assignable:false,groups:[],business:false}
  stamp=state.digest
 }
 const binding=digest(stamp?[route,child,stamp]:[route,child])
 const events=new Map(),seen=new Set()
 for(const e of s.events){
  if(events.has(e.id)&&digest(events.get(e.id))===digest(e))continue
  requireProof(text(e.id)&&text(e.original)&&!seen.has(e.original)&&!events.has(e.id),'重复或冲突事件')
  seen.add(e.original);events.set(e.id,e)
 }
 const stages=[]
 if(q.delegated)stages.push(['委托',requester,parent,route])
 if(c)stages.push(['交代',parent,child,binding],['复述',child,parent,binding],['验收',parent,child,binding],
  ['回执',child,parent,binding])
 if(c&&q.delegated)stages.push(['交回',parent,requester,binding])
 const relevant=[...events.values()].filter(e=>e.binding===route||e.binding===binding)
 let last=null,time=0,trained=false
 for(const [i,e] of relevant.entries()){
  const [kind,from,to,scope]=stages[i]||[]
  requireProof(kind&&e.kind===kind&&e.from===from&&e.to===to&&e.binding===scope&&
   e.reply===last&&e.verified===true&&e.delivered===true&&e.current===true&&
   Number.isSafeInteger(e.order)&&e.order>time,'回执、顺序或有效性待核')
  time=e.order;last=e.id
  if(kind==='验收')trained=true
 }
 const next=stages[relevant.length]?.[0]||(!c?'建聊':'完成')
 const mayCreate=next==='建聊'&&s.actor===parent
 return {route,binding,next,reuse:!!c,mayCreate,trained,
  assignable:trained&&next==='回执'&&s.actor===parent,groups:[],business:false,
  receipt:next==='完成'?last:null}
}
export function coordinate(adapter,q){
 // The adapter must serialize discovery + creation and recheck current authority.
 return adapter.exclusive(()=>{
  const first=decide(adapter.snapshot(q),q)
  if(!first.mayCreate)return first
  const current=adapter.snapshot(q)
  const now=decide(current,q)
  requireProof(now.route===first.route&&now.mayCreate,'建聊条件变化')
  requireProof(typeof adapter.reservation==='function','缺调度预留，禁止创建')
  const ticket=adapter.reservation(now.route)
  requireProof(ticket&&ticket.local===true&&ticket.exclusive===true&&ticket.current===true&&ticket.state==='creating'&&
   ticket.demand===true&&ticket.noMatch===true&&ticket.task===q.task&&ticket.duty===q.duty&&ticket.role===q.role&&
   Number.isSafeInteger(ticket.retained)&&ticket.retained>0&&ticket.retained<=helperLimits.retentionLimit&&
   Number.isSafeInteger(ticket.used)&&ticket.used>=0&&ticket.used<ticket.retained&&ticket.used<helperLimits.executionLimit&&
   text(ticket.operation)&&text(ticket.instance)&&ticket.route===now.route&&ticket.manager===current.actor&&
   ticket.workspace===current.pool.id&&ticket.instance===current.pool.instanceId&&ticket.projectId===current.pool.projectId&&
   text(ticket.setup)&&ticket.setup===current.pool.projectHostSetupId,
   '预留、实例或唯一直属不符，禁止创建')
  adapter.createOnce(now.route,{task:q.task,duty:q.duty,role:q.role,requester:q.requester,delegated:q.delegated},ticket)
  const result=decide(adapter.snapshot(q),q)
  requireProof(result.reuse&&result.route===now.route&&!result.trained,'创建结果待核')
  return result
 })
}
// Private backup stores only a task fingerprint and routing intent. Never a grant.
export function bookmark(s,q){
 const plan=decide(s,q)
 requireProof(plan.reuse&&s.actor===identitySet(s).get(q.delegated?'调度':q.requester),'仅直属保存本项')
 return {schema:1,key:duty(q),role:q.role,requester:q.requester,delegated:q.delegated}
}
export function rebind(s,q,mark){
 requireProof(mark?.schema===1&&mark.key===duty(q)&&mark.role===q.role&&
  mark.requester===q.requester&&mark.delegated===q.delegated,'任务不匹配')
 return decide(s,q)
}
export {subject}

// Only an independently verified roster may establish the fifth lead.
// Missing from the evidence is never sufficient to authorize creation.
export function initializeLead(adapter,rootPath){
 return adapter.exclusive(()=>{
  function inspect(){
   const s=adapter.snapshot()
   if(rootPath)requireProof(s.root.path===path.resolve(rootPath,'综合')&&s.pool.path===path.resolve(rootPath,'调度'),'目标目录不符')
   const original=leads.slice(0,-1).map(role=>s.leaders.find(x=>x.office===role))
   requireProof(original.every(x=>x?.managerVerified===true),'原主管缺证')
   const route=digest([original.map(x=>subject(x,s.root)),s.pool.id,s.pool.instanceId,s.pool.projectHostSetupId,s.root.instanceId,s.root.projectHostSetupId,s.actor])
   if(s.leaders.some(x=>x.office==='调度')){
    const leaders=identitySet(s)
    requireProof(s.actor===leaders.get('综合')&&s.permitted===true,'仅综合核验调度主管')
    const proof=s.leadWitness
    requireProof(proof?.verified===true&&proof.subject===leaders.get('调度')&&proof.route===route&&
     ['created','existing'].includes(proof.kind)&&text(proof.event),'调度主管来源或创建见证待核')
    return {reuse:true,office:'调度',route,kind:proof.kind}
   }
   workspace(s.root,'综合');workspace(s.pool,'调度')
   requireProof(s.pool.projectId!==s.root.projectId,'项目不独立')
   const root=s.leaders.find(x=>x.office==='综合')
   requireProof(s.actor===subject(root,s.root)&&s.complete===true&&s.authorized===true&&
    s.permitted===true&&s.absenceVerified===true&&!s.leadWitness&&s.children.length===0&&
    s.leaders.length===leads.length-1&&leads.slice(0,-1).every(role=>s.leaders.some(x=>x.office===role&&x.managerVerified===true)),
    '调度主管缺失或权限待核')
   const keys=s.leaders.map(x=>subject(x,s.root))
   for(const k of ['id','key','thread'])requireProof(new Set(s.leaders.map(x=>x[k])).size===keys.length,'主管冲突')
   return {reuse:false,route}
  }
  const a=inspect()
  if(a.reuse)return a
  const second=inspect()
  requireProof(!second.reuse&&a.route===second.route,'主管变化')
  adapter.createLeadOnce(a.route,'综合','调度')
  const after=inspect()
  requireProof(after.reuse&&after.kind==='created'&&after.route===a.route,'调度主对话待核')
  return {reuse:false,office:'调度'}
 })
}

// 只生成留史建议，禁止通过此结果直接删聊、改权限或复用授权。
export function closure(s,q){
 const plan=decide(s,q)
 const lead=identitySet(s).get(q.delegated?'调度':q.requester)
 requireProof(s.actor===lead&&plan.reuse&&plan.next==='完成'&&text(plan.receipt),'仅直属在完整回执后整理')
 return {schema:1,task:duty(q),role:q.role,owner:lead,binding:plan.binding,receipt:plan.receipt,
  state:'已回报，保留审计，待主管核实停用',dispatchable:false,deleteAllowed:false}
}
