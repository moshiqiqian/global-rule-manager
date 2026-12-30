import fs from 'node:fs'
import path from 'node:path'
import {withLock} from '../engine/core.mjs'
import {claim,sha as signature} from '../engine/claim.mjs'
import {defaults,ordinary,checked,ensure,sha} from '../engine/roots.mjs'
import {home} from './snapshot.mjs'
import {orderId,plan,routeOf,principal} from './coordination-plan.mjs'
import {coordinationPlan} from './coordination.mjs'
import {label} from './offline-people.mjs'
import {participants} from './offline-codex.mjs'
import {eventBytes,ledgerBytes} from './review-impact.mjs'
import {reviewLedger} from './review-ledger.mjs'

const hash=x=>sha(JSON.stringify(x))
const coordinator='综合/调度'
const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))
function fileInput(file,limit=131072){
 ensure(typeof file==='string'&&path.isAbsolute(file)&&/\.json$/i.test(file),'请指定本机 JSON 绝对路径')
 const b=ordinary(checked(file))
 ensure(b.length<=limit,'输入超出上限，原单保留，禁止截断')
 return parse(b)
}
function read(file,schema=1){
 if(!fs.lstatSync(checked(file),{throwIfNoEntry:false}))return null
 const bytes=ordinary(file)
 ensure(bytes.length<=(schema===2?ledgerBytes:1048576),'台账超出本机可核范围')
 const {body,version}=parse(bytes)
 ensure(body?.schema===schema&&Array.isArray(schema===1?body.events:body.entries)&&version===hash(body),'台账版本待核，保留原件')
 return {body,bytes}
}
function parseOptions(args){
 const o={}
 for(let i=0;i<args.length;i++){
  const k=args[i]
  ensure(['--file','--apply','--expect','--resume','--event','--project','--amend'].includes(k)&&!Object.hasOwn(o,k),'不支持指定身份、授权或投递参数')
  const value=k==='--apply'?true:args[++i]
  ensure(value&&(value===true||!value.startsWith('--')),'参数缺失')
  o[k]=value
 }
 const {'--file':draft,'--resume':resume,'--event':event,'--apply':apply,'--expect':expect}=o
 const project=o['--project'],amend=o['--amend']
 ensure(!!draft!==!!resume&&(!event||resume)&&!!apply===!!expect&&(!apply||draft||event||amend),'请先预演分工或事件，查阅在办只用 --resume')
 ensure(!amend||resume&&project&&!event,'变更应单独指定原单和项目')
 ensure(!project||resume&&orderId(project),'仅按原项目代码恢复')
 return {draft,resume,event,apply,expect,project,amend}
}
function observation(options){
 const {draft,resume,event,apply}=options
 const input=draft&&fileInput(draft)
 const order=input?input.order:resume
 ensure(orderId(order),'请使用安全的原单号')
 if(input&&input.schema!==2&&routeOf(input)==='直答'){
  ensure(!apply,'直答不建台账')
  return {view:{...plan(input,[]),changed:false}}
 }
 const roots=defaults(home),dir=checked(path.join(roots.center,'state/coordination'))
 const {target,people,authority,proof}=participants(roots,{coordination:true})
 const actor=label(target)
 const lead=principal(people,target.name)
 ensure(label(lead)===actor&&lead.id===target.id&&lead.key===target.key&&lead.source===target.source,'仅限登记的当前主管')
 if(input?.schema===2||options.project){
  const project=options.project??input.project
  ensure(orderId(project),'项目代码无效')
  const file=checked(path.join(dir,'reviews',project+'.json'))
  const saved=read(file,2)
  const context={people,proof,authority,target,workspace:roots.workspace,center:roots.center}
  const amendment=options.amend&&fileInput(options.amend)
  ensure(!options.amend||amendment?.next?.schema===2,'请指定完整的第二版变更草案')
  const next=reviewLedger({project,order,input:amendment?amendment.next:input,amendment,
   item:event&&fileInput(event,eventBytes),saved,actor,apply,context})
  return {...next,file,center:roots.center,previous:saved?.bytes??null}
 }
 ensure(!apply||actor===coordinator,'仅调度主管可登记本机工作步骤')
 const file=path.join(dir,order+'.json')
 const saved=read(file)
 ensure(input||saved,'本环境没有可核的原单，请核实来源和当前身份')
 const request=input||saved.body.request
 ensure(request.order===order&&(!saved||hash(saved.body.request)===hash(request)),'原单内容冲突，请复用已登记步骤')
 const requester=label(principal(people,request.requester))
 ensure(actor===coordinator||actor===requester,'当前主管不属于该原单')
 const events=saved?.body.events??[]
 const result=plan(request,people,events)
 const route=result.route
 ensure(route==='调度'||!saved&&!apply&&!event,'仅调度路线可以登记')
 const subjects=new Set(['综合/综合',coordinator,requester,...result.steps.flatMap(s=>[s.owner,s.manager])])
 const member=people.filter(p=>subjects.has(label(p))).map(p=>[label(p),p.source,proof?.[p.key]??null]).sort()
 const binding=hash([roots.center,roots.workspace,authority,member,result.steps.map(s=>s.binding)])
 ensure(!saved||binding===saved.body.binding,'人员、平台、代次、主管或环境变化，保留原单待核')
 const item=event&&fileInput(event)
 ensure(!event||item&&actor===coordinator,'只由调度核对事件')
 const found=item?events.findIndex(e=>e.id===item.id):-1
 const after=item?plan(request,people,[...events,item]):result
 const body={schema:1,request,binding,events:item&&found<0?[...events,item]:events}
 const bytes=Buffer.from(JSON.stringify({body,version:hash(body)}))
 ensure(bytes.length<=1048576,'台账过大，保留原件')
 const token=hash([target.source,binding,request,item||null,item?events.slice(0,found<0?events.length:found):[]])
 const view={...after,changed:false,token,existing:!!saved,eventCount:body.events.length,
  coordinator,requesterLabel:requester,localEvidenceOnly:true,sharedKnowledge:'按本人 resolve-rules 当前来源编号和版本查阅，不抄录正文或传递授权'}
 return {file,center:roots.center,view,previous:saved?.bytes||null,bytes}
}
export function coordinateLocal(args){
 if(!args.length)return coordinationPlan()
 const options=parseOptions(args)
 const before=observation(options)
 const verify=o=>ensure(o.file===before.file&&o.view.token===before.view.token&&o.bytes?.equals(before.bytes),'办理期间原单或当前身份发生变化')
 if(!before.file)return before.view
 if(!options.apply){verify(observation(options));return before.view}
 ensure(options.expect===before.view.token,'请重新核实分工、主管和验收依据')
 if(before.previous?.equals(before.bytes)){verify(observation(options));return before.view}
 const result=withLock({center:before.center},'coordination',()=>{
  const fresh=observation(options)
  verify(fresh)
  const {file,previous,bytes}=fresh
  if(previous?.equals(bytes))return fresh.view
  fs.mkdirSync(checked(path.dirname(file)),{recursive:true,mode:0o700})
  const expected=previous?signature(previous):null
  claim(file,expected,bytes)
  try{
   const end=observation(options)
   verify(end)
   ensure(end.previous?.equals(bytes),'登记回读失败')
   return {...end.view,changed:true}
  }catch(e){
   if(ordinary(file).equals(bytes))claim(file,signature(bytes),previous)
   throw e
  }
 })
 ensure(!result.busy,'台账有写入方，请保留现场')
 return result
}
