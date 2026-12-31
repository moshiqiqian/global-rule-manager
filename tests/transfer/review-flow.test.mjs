import test from 'node:test'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {reviewLedger} from '../../scripts/transfer/review-ledger.mjs'
import {beijing,classify,digest} from '../../scripts/transfer/review-flow.mjs'
import {localRecord} from '../../scripts/engine/local-records.mjs'

const head='a'.repeat(40),tree='b'.repeat(40),second='c'.repeat(40),third='d'.repeat(40)
const dispatch='综合/调度',dev='开发/开发',qa='质检/松果'
const clock=n=>new Date(Date.UTC(2026,11,30,20,29,0)+n*1000).toISOString().slice(0,19)+'+08:00'
const people=['综合/综合','综合/调度','开发/开发','质检/质检','测试/测试','开发/松果',qa].map(n=>{
 const [project,name]=n.split('/'),manager=project===name||name==='调度'?'综合/综合':project+'/'+project
 return {name,project,manager,duty:name==='调度'?'调度主对话':name==='松果'?'独立专项':'主对话',nonBusiness:false,
  pair:name!=='松果'?null:n===qa?'开发/松果':qa,key:digest('key'+n).slice(0,20),id:digest(n).slice(0,20),source:digest('sample:'+n)}
})
const step=(id,owner,role,after=[])=>({id,owner,role,after,duty:id+'核验',criteria:'对照完整原文',eta:clock(8000)})
const spec=(order='merge',mode='major')=>({
 schema:2,project:'alpha',order,revision:1,requester:'开发',priority:'normal',baseline:head,mode,bounded:true,risk:'low',
 problem:'旧文含附注',change:'按完整语境对照',impact:'旧节整理',repro:'输入带注释的脱敏原文',interfaces:'清退预演与回退',
 criteria:'保留原件',deployment:'现场停办，程序另验',mergeAt:clock(119),range:'组合一版',
 steps:[step('build','开发/松果','执行'),...(mode==='major'?[step('test','测试/测试','验证'),step('verify',qa,'验证',['build'])]:[])]
})
function world(replay=reviewLedger){
 let saved,n=0,last,at=1
 const input=(x)=>({id:'event-'+(++n),at:clock(at++),evidence:digest('receipt'+n),...x})
 function invoke(data,role,order,apply=true,amendment){
  order=order??data?.order??last.order
  const actor=role??(data?.mode==='minor'?'开发/开发':dispatch)
  const target=people.find(x=>x.project+'/'+x.name===actor)
  const context={workspace:'lab',center:'data',authority:'synthetic',people,target,proof:{}}
  return replay({project:'alpha',order,context,saved:saved&&JSON.parse(saved),actor,apply,amendment,
   input:data?.schema?data:null,item:data?.schema?null:data})
 }
 function run(d,actor,order){
  const response=invoke(d,actor,order)
  saved=response.bytes;last=response.view
  return last
 }
 function amend(next,actor=dispatch){
  const data={message:'msg_change'+next.revision,next}
  const p=invoke(next,actor,next.order,false,data)
  const res=invoke(next,actor,next.order,true,{...data,approval:p.view.proposal})
  saved=res.bytes;last=res.view
  return last
 }
 const event=(type,extra={})=>input({revision:last.revision,type,...extra})
 const add=(type,extra={})=>run(event(type,extra),last.editor)
 function parallel(stage,extra={}){
  return add('parallel',{scope:last.scope,stage,reviewer:qa,lookup:digest('lookup'+n),independent:false,benefit:false,available:true,
   reason:'同一故障顺序回查不可拆分',jobs:[],...extra})
 }
 function matrix(){
  return add('matrix',{scope:last.scope,tree:last.tree,changed:['rule'],rows:last.assessment.checklist.map(({id})=>({
   id,owner:qa,reason:'无独立前证',modules:['rule'],depends:[],prior:null}))})
 }
 function prep(){
  parallel(last.revision===1?'intake':'change')
  for(const office of last.required)add('ack',{office,scope:last.scope})
  for(const office of last.grade==='major'?['测试','质检']:['质检'])
   add('scenario',{office,cases:[{id:office==='测试'?'probe':'check',normal:'明确动作',exception:'指代冲突',expected:'冲突保全'}]})
 }
 function measured(status='pass'){
  return {tree:last.tree,results:last.cases.map(id=>({id,evidence:digest('observed-'+n+'-'+id),actual:'原件哈希对照',result:status,basis:'observed'})),
   included:last.carry.map(({order,head})=>({order,head,evidence:digest('order-'+n+'-'+order),actual:'原例回归一致',result:status,basis:'observed'}))}
 }
 const implement=(t=tree)=>{add('implemented',{tree:t,steps:last.steps.map(r=>r.id)});return matrix()}
 function submit(){
  const tree=last.tree
  add('selftest',measured());add('assembled',{tree});add('freeze',{tree,scope:last.scope});add('submit',{tree});parallel('recheck')
 }
 function pass(){return add('passed',{...measured(),reviewer:[qa],release:digest('release'+n)})}
 return {run,amend,invoke,input,prep,event,add,implement,measured,submit,pass,parallel,matrix,get state(){return last},get bytes(){return saved},
  jump:m=>{at=m}}
}

test('原问题可复现、边界及风险均有据才直办。异常时区、无效日和不完整依据拒绝',()=>{
 const minor=spec('single','minor')
 const q={...minor,id:'open',at:clock(1),evidence:digest('receipt')}
 assert.equal(classify(q),'minor')
 for(const patch of [{priority:'safety'},{risk:'high'},{bounded:false},{risk:'unknown'},{repro:'未复现'},{impact:'未知'},{interfaces:'待核'}])
  assert.equal(classify({...q,...patch}),'major')
 for(const bad of ['2026-02-31T08:00:00+08:00','2026-12-30T00:00:00Z','2026-12-30T20:00:00+07:00','08:00'])assert.ok(!beijing(bad))
 const x=world(),d=x.input({...minor,bounded:false})
 assert.throws(()=>x.run(d,dev));assert.equal(x.run(d,dispatch).grade,'major')
 assert.throws(()=>x.add('pushed',{tree,authorization:digest('not enough')}))
})

test('本机实用验收仅筛新增建议，现实重大风险和缺证定向复核，不冲销原例',()=>{
 const x=world()
 x.run(x.input({...spec('local','minor'),backlog:['known']}))
 x.parallel('intake')
 for(const office of x.state.required)x.add('ack',{office,scope:x.state.scope})
 const row=(id,source,severity='normal')=>({id,normal:'本人读取规则',exception:'根不符',expected:'读取其他目录前拒绝',
  basis:{source,severity,rare:true,impact:'本机读取',reason:'核首访记录和原件摘要'}})
 const proposals=[row('other','hypothesis'),row('minor','risk','minor')]
 const design=cases=>x.add('scenario',{office:'质检',cases})
 assert.throws(()=>design(proposals))
 design([...proposals,row('known','risk','minor'),row('daily','usage'),row('real','incident'),
  row('safety','risk','major'),row('check','gap'),row('agreed','request','minor')])
 const view=x.implement()
 assert.deepEqual(view.assessment.advisory.map(a=>a.id),['other','minor'])
 assert.deepEqual(view.assessment.required,['original','impact','known','daily','real','safety','check','agreed'])
 const failed=x.measured()
 failed.results=failed.results.filter(r=>r.id!=='safety')
 assert.throws(()=>x.add('selftest',failed))
 x.submit()
 assert.deepEqual(x.pass().assessment.advisory,view.assessment.advisory)
})

test('小修直办仍有独立验收。大修以项目上次独验树为界，已验去重，未验不消失',()=>{
 const x=world()
 x.run(x.input(spec('small','minor')));x.prep();x.implement()
 assert.throws(()=>x.add('freeze',{tree,scope:x.state.scope}))
 x.submit()
 assert.throws(()=>x.add('passed',{...x.measured(),reviewer:['开发/松果']}))
 assert.ok(x.pass().independentReceipt)
 x.run(x.input(spec('open','minor')))
 const scope=x.run(x.input(spec()))
 assert.deepEqual(scope.carry.map(s=>[s.order,s.passed]),[['small',true],['open',false]])
 x.prep();x.implement()
 assert.throws(()=>x.add('selftest',{...x.measured(),included:[]}))
 x.submit();x.pass()
 x.run(x.input({type:'deployed',tree,revision:1,authorization:digest('lab-install')}),dev,'small')
 assert.throws(()=>x.run(x.input(spec('next'))))
 const next=x.run(x.input({...spec('next'),baseline:tree}))
 assert.deepEqual(next.carry.map(s=>s.order),['open'])
 assert.equal(next.independentReceipt,false)
 assert.ok(localRecord(x.bytes.toString()))
})

test('增量使旧确认过期。相关疑点和依赖局部暂停，答复须同步，重大风险先预警',()=>{
 const x=world(),q=spec()
 const prior=x.run(x.input(q))
 assert.deepEqual(prior.ready,['build','test'])
 x.prep()
 const issue=x.event('question',{note:'入口变化待复核',affects:['build']})
 assert.deepEqual(x.run(issue).ready,['test'])
 const previous=x.bytes
 assert.throws(()=>x.add('answer',{note:'只答一岗',question:issue.id,synced:['build']}))
 assert.deepEqual(x.bytes,previous)
 x.add('completed',{step:'test'})
 assert.throws(()=>x.add('completed',{step:'verify'}))
 x.add('answer',{note:'原单同一答复',question:issue.id,synced:['verify','build']})
 assert.deepEqual(x.add('completed',{step:'build'}).ready,['verify'])
 const next=x.amend(x.input({...q,change:'在办新增两项',priority:'urgent',revision:2,backlog:['followup']}))
 assert.notEqual(next.scope,prior.scope);assert.equal(next.acknowledged.length,0)
 assert.ok(next.cases.includes('followup'));assert.equal(next.counts.changes.before,1)
 assert.throws(()=>x.run(issue))
 assert.throws(()=>x.add('ack',{office:'开发',scope:prior.scope}))
 x.prep();x.implement()
 const bad=x.add('selftest',x.measured('pending'))
 assert.equal(bad.selftested,false);assert.throws(()=>x.add('assembled',{tree}))
 const mock=x.measured()
 mock.results[0].basis='simulated'
 assert.equal(x.add('selftest',mock).selftested,false)
 x.add('risk',{note:'新发现跨目录风险，原地保全'})
 assert.ok(x.state.needsRevision);assert.equal(x.state.canFreeze,false)
 assert.throws(()=>x.add('selftest',x.measured()))
 assert.throws(()=>x.run(x.input({...q,revision:3,mode:'minor'}),dev))
})

test('正式汇总和实际修订才计一轮，多消息、提前预警及重跑分列，复验不过扩验，无次数放行',t=>{
 const x=world(),q=spec()
 x.run(x.input(q));x.prep()
 const early=x.event('early',{note:'提前发现同级限制'})
 x.run(early)
 const before=x.bytes
 x.run(early);assert.deepEqual(x.bytes,before)
 assert.throws(()=>x.run({...early,note:'同号矛盾'}))
 assert.throws(()=>x.run({...early,id:'alias'}))
 x.parallel('change');x.implement()
 const issues=[{id:'cross',note:'补验隔项指代'}]
 assert.throws(()=>x.add('returned',{tree,issues}))
 x.submit()
 x.add('returned',{tree,issues})
 assert.equal(x.state.rounds.length,0)
 assert.throws(()=>x.pass())
 assert.throws(()=>x.add('fixed',{tree:second,steps:['build','test','verify'],note:'无联合依据'}))
 const joint=()=>x.add('joint',{tree:x.state.tree,development:digest(x.state.tree+'dev'),quality:digest(x.state.tree+'qa'),note:'两岗集中查因'})
 const fix=newTree=>{x.add('fixed',{tree:newTree,steps:['build','test','verify'],note:'合修同一原件'});x.parallel('change');x.matrix()}
 joint();x.add('supplement',{tree,issues})
 fix(second);assert.equal(x.state.rounds.length,1)
 assert.throws(()=>x.add('selftest',{...x.measured(),tree}))
 x.add('selftest',x.measured('fail'));x.submit()
 x.jump(121)
 x.add('returned',{tree:second,issues});joint();fix(third)
 assert.ok(x.state.cases.includes('expanded'));assert.ok(x.state.needsExpansion)
 assert.equal(x.state.canFreeze,false)
 assert.deepEqual(x.state.counts.corrections,{before:1,after:1})
 assert.deepEqual(x.state.counts.early,{before:1,after:0})
 assert.deepEqual(x.state.counts.selftests,{before:3,after:0})
 assert.deepEqual(x.state.counts.reruns,{before:1,after:0})
 x.submit()
 assert.throws(()=>x.add('passed',{...x.measured(),results:x.measured().results.slice(1),reviewer:[qa]}))
 x.pass()
 x.add('pushed',{tree:third,authorization:digest('synthetic-release')})
 x.add('deployed',{tree:third,authorization:digest('synthetic-install')})
 assert.equal(x.state.firstComplete.tree,tree)
 assert.equal(x.state.acceptedByHost,false)
 assert.equal(x.state.cleanupAllowed,false)
 t.diagnostic(JSON.stringify({counts:x.state.counts,localOnly:x.state.localEvidenceOnly,stages:x.state.history.map(v=>v.type)}))
})

test('大修期间新增小修在原单补入，旧版不得冻结，未对照的早期遗留仍在',()=>{
 const x=world()
 x.run(x.input({...spec(),backlog:['first']}));x.prep();x.implement()
 x.add('selftest',x.measured());x.add('assembled',{tree})
 const freeze=x.event('freeze',{tree,scope:x.state.scope})
 x.run(x.input({...spec('new','minor'),priority:'urgent'}))
 assert.deepEqual(x.state.queue.map(q=>q.order),['new','merge'])
 assert.throws(()=>x.run(freeze))
 const next=x.amend(x.input({...spec(),revision:2,backlog:['first']}))
 assert.ok(next.cases.includes('first'));assert.equal(next.carry.length,1)
 assert.throws(()=>x.run(freeze))
 assert.ok(!next.selftested)
})


test('部分完成后只修执行岗，重验下游并保留独立步骤的来源，需求变更不能走普通登记',()=>{
 const x=world(),base=spec()
 x.run(x.input(base));x.prep()
 x.add('completed',{step:'test'});x.add('completed',{step:'build'})
 const v=x.input({...base,revision:2,steps:base.steps.map(s=>s.id==='build'?{...s,duty:'补验条件'}:s)})
 assert.throws(()=>x.run(v))
 assert.throws(()=>x.amend({...v,steps:[...base.steps].reverse()}))
 assert.throws(()=>x.amend(v,dev))
 const a=x.amend(v)
 assert.deepEqual(a.amendment.affected,['build','verify'])
 assert.deepEqual(a.completed,['test'])
 assert.deepEqual(a.ready,['build'])
 assert.equal(a.amendment.preserved.length,1)
 assert.equal(a.priorChecks.length,2)
 assert.deepEqual(a.scenarios,[])
 assert.deepEqual(a.acknowledged,[])
 assert.throws(()=>x.amend({...v,revision:3}))
 assert.equal(x.invoke(null,dispatch).view.revision,2)
})

test('冻结后增量须先重核范围，变更号、原授权、前版台账及差异不可换用',()=>{
 const x=world(),q=spec()
 x.run(x.input(q));x.prep();x.implement()
 x.add('selftest',x.measured());x.add('assembled',{tree});x.add('freeze',{tree,scope:x.state.scope})
 const next=x.input({...q,revision:2,impact:'补查归档入口'})
 const request={message:'msg_delta',next}
 const approval=x.invoke(next,dispatch,next.order,false,request).view.proposal
 assert.ok(localRecord(JSON.stringify(approval)))
 assert.ok(localRecord(JSON.stringify(x.state)))
 const before=x.bytes
 for(const k of Object.keys(approval)){
  assert.throws(()=>x.invoke(next,dispatch,next.order,true,{...request,approval:{...approval,[k]:null}}),k)
 }
 assert.deepEqual(x.bytes,before)
 const v=x.amend(next)
 assert.ok(!v.selftested&&!v.assembled&&!v.frozen&&!v.submitted&&!v.canFreeze)
 assert.throws(()=>x.add('submit',{tree}))
 assert.equal(v.history.filter(r=>r.type==='freeze').length,1)
})

test('原生交接记录按版本、动作、对象与原消息查重，跨版未核不重复，回信也不产生批准',()=>{
 const x=world(),q=spec()
 x.run(x.input(q));x.parallel('intake')
 const event={action:'scope',target:'质检',message:'msg_draft'}
 const h=x.event('handoff',event)
 x.run(h);assert.equal(x.run(h).handoffs.length,1)
 assert.throws(()=>x.add('handoff',{...event,message:'msg_retry'}))
 assert.throws(()=>x.add('handoff',{...event,target:'测试'}))
 x.amend(x.input({...q,revision:2,impact:'扩查关联依赖'}))
 assert.throws(()=>x.add('handoff',{...event,message:'msg_retry'}))
 const reply={...event,message:'msg_answer',original:event.message}
 assert.throws(()=>x.add('reply',{...reply,target:'测试'}))
 x.add('reply',reply)
 assert.equal(x.state.acknowledged.length,0)
 assert.equal(x.state.handoffs[0].revision,1)
 assert.equal(x.state.handoffs[0].reply.revision,2)
 assert.equal(x.add('handoff',{...event,message:'msg_new'}).handoffs.length,2)
 x.prep();x.implement();x.add('selftest',x.measured());x.add('assembled',{tree})
 assert.ok(!x.state.canFreeze)
 assert.throws(()=>x.add('freeze',{tree,scope:x.state.scope}))
})

test('合并在办资料恢复需求。按证据区分推断，异议阻止冻结，获准实变后过期确认失效',()=>{
 const x=world()
 const a=x.input({...spec(),range:'scope-a'})
 const evidence=a.evidence
 const analysis={schema:1,intent:'coordinate',source:evidence,facts:['已核单一输入'],requirements:['支持同一资料直接接续'],
  inferences:['可能是同一项目'],evidence:['本轮受控指令及位置对照'],unknowns:['另两种输入的等价性'],conflicts:[]}
 assert.throws(()=>classify({...a,analysis:{...analysis,source:digest('wrong')}}))
 assert.throws(()=>classify({...a,analysis:{...analysis,approved:true}}))
 assert.equal(classify({...a,mode:'minor',steps:[a.steps[0]],analysis}),'major')
 const original=x.run({...a,analysis})
 x.prep()
 x.implement()
 x.add('selftest',x.measured())
 x.add('assembled',{tree})
 assert.ok(x.state.missing.some(x=>x.includes('未知')))
 assert.throws(()=>x.add('freeze',{scope:original.scope,tree}))
 const b=x.input({...spec(),revision:2,change:'目录和压缩包同一入口逐件复核，增加双端核验',range:'scope-b'})
 const next=x.amend({...b,analysis:{...analysis,source:b.evidence,unknowns:[],facts:['三种输入已确定为同一范围']}})
 assert.equal(next.interpretation.authorization,false)
 assert.deepEqual(next.acknowledged,[])
 assert.notEqual(next.scope,original.scope)
 assert.equal(next.tree,null)
 assert.throws(()=>x.add('ack',{office:'开发',scope:original.scope}))
 x.prep();x.implement(second);x.submit()
 assert.equal(x.state.rounds.length,0)
})

test('逐项判据按直接影响、间接依赖、失败、缺证、范围和版本失效，沿用不作新跑',()=>{
 const x=world()
 x.run(x.input({...spec(),backlog:['legacy','absent','wrong','unsure']}));x.prep()
 const v=x.add('implemented',{tree,steps:['build','test','verify']})
 const rows=v.assessment.checklist.map(({id,scope})=>({
  id,owner:qa,modules:[id==='impact'?'changed':'unrelated'],depends:id==='probe'?['impact']:id==='check'?['probe']:[],
  reason:'独验模块和调用依赖对照',prior:id==='absent'?null:{id,project:'alpha',owner:qa,
   scope:id==='wrong'?digest('not-same'):scope,version:id==='legacy'?second:head,
   receipt:'past-'+id,evidence:digest('earlier-'+id),independent:id!=='unsure',result:id==='regression'?'fail':'pass'}}))
 const submit=rows=>x.add('matrix',{tree,scope:v.scope,changed:['changed'],rows})
 assert.throws(()=>submit(rows.slice(1)))
 assert.throws(()=>submit(rows.map(r=>r.id==='impact'?{...r,depends:['check']}:r)))
 const r=submit(rows)
 assert.deepEqual(r.assessment.carried,['original'])
 assert.equal(r.assessment.newObserved,0)
 assert.deepEqual(r.assessment.plan.rows.filter(x=>x.decision==='未覆盖').map(x=>x.id).sort(),['absent','unsure'])
 assert.ok(['impact','probe','check','wrong','legacy','regression'].every(id=>r.assessment.required.includes(id)))
 const full=x.measured()
 assert.throws(()=>x.add('selftest',full))
 const results=full.results.filter(v=>v.id!=='original')
 const done=x.add('selftest',{...full,results})
 assert.equal(done.assessment.newObserved,results.length)
 assert.deepEqual(done.assessment.remaining,[])
 assert.ok(done.selftested)
})
test('可拆质检保留原操作和交回依据，冲突不能新派，主验与主管放行不可用助手代替',()=>{
 const x=world()
 x.run(x.input(spec()));x.prep();x.implement()
 x.add('selftest',x.measured());x.add('assembled',{tree});x.add('freeze',{tree,scope:x.state.scope});x.add('submit',{tree})
 const job={op:'qa-job',identity:digest('helper'),supervisor:digest('head'),mode:'reuse',cases:['probe'],boundary:digest('scope')}
 const split=jobs=>x.parallel('recheck',{independent:true,benefit:true,available:true,reason:'独立取证，原号复用',jobs})
 assert.throws(()=>split([]));assert.throws(()=>split([{...job,identity:job.supervisor}]))
 assert.throws(()=>split([job,{...job,op:'another',identity:digest('another')}]))
 assert.deepEqual(split([job]).assessment.pending,[job.op])
 assert.throws(()=>x.pass())
 const receipt={op:job.op,identity:job.identity,supervisor:job.supervisor,scope:x.state.scope,returned:digest('return'),accepted:digest('accept')}
 assert.throws(()=>x.add('helperReceipt',{...receipt,identity:digest('wrong')}))
 assert.deepEqual(x.add('helperReceipt',receipt).assessment.pending,[])
 assert.throws(()=>x.add('passed',{...x.measured(),reviewer:[qa],release:receipt.accepted}))
 assert.ok(x.pass().independentReceipt)
})
test('需求变更不遗失旧分工。无名额有依据可继续，旧范围回执不能冲销新验收',()=>{
 const x=world(),q=spec()
 const prev=x.run(x.input(q))
 const job={op:'intake-job',identity:digest('member'),supervisor:digest('head'),mode:'reserve',cases:['original'],boundary:digest('scope')}
 x.parallel('intake',{independent:true,benefit:true,jobs:[job]})
 const revised=x.amend(x.input({...q,revision:2,criteria:'新增目标调用影响核验'}))
 assert.deepEqual(revised.assessment.pending,[job.op])
 assert.throws(()=>x.parallel('change',{independent:true,benefit:true,jobs:[{...job,op:'re-dispatch'}]}))
 x.parallel('change',{independent:true,benefit:true,available:false,reason:'已查双上限，暂时无空位'})
 const receipt={op:job.op,identity:job.identity,supervisor:job.supervisor,returned:digest('e1'),accepted:digest('e2')}
 assert.throws(()=>x.add('helperReceipt',{...receipt,scope:prev.scope}))
 assert.deepEqual(x.add('helperReceipt',{...receipt,scope:revised.scope}).assessment.pending,[])
 assert.equal(x.state.independentReceipt,false)
})

function impactRows(x,prior=null){
 return {tree:x.state.tree,scope:x.state.scope,changed:['touched'],rows:x.state.assessment.checklist.map(({id,scope})=>({
  id,owner:qa,reason:'对照基线逐项回执',modules:['static'],depends:[],
  prior:id!=='original'||!prior?null:{project:'alpha',id,owner:qa,scope,version:head,
   independent:true,result:'pass',receipt:'external-original',...prior}}))}
}
function measuredNeeded(x){
 const m=x.measured()
 return {...m,results:m.results.filter(r=>x.state.assessment.required.includes(r.id))}
}
test('原单嵌套证据不能跨职责、跨事项或改回执名抵扣。主管与辅助用途双向隔离',t=>{
 const x=world()
 x.run(x.input(spec()));x.prep()
 x.add('implemented',{tree,steps:['build','test','verify']})
 const prior=digest('external')
 x.add('matrix',impactRows(x,{evidence:prior}))
 const self=measuredNeeded(x)
 x.add('selftest',self);x.add('assembled',{tree});x.add('freeze',{tree,scope:x.state.scope});x.add('submit',{tree})
 const j={op:'side',identity:digest('helper'),supervisor:digest('supervisor'),mode:'reuse',cases:['impact'],boundary:digest('read-only')}
 x.parallel('recheck',{jobs:[j],independent:true,benefit:true})
 const receipt={scope:x.state.scope,identity:j.identity,supervisor:j.supervisor,op:j.op,returned:digest('aux'),accepted:digest('checked')}
 const release=digest('release')
 const pass=(m,r=release)=>x.add('passed',{...m,reviewer:[qa],release:r})
 assert.throws(()=>pass(measuredNeeded(x)))
 for(const bad of [prior,self.results[0].evidence,x.state.recorded[0].evidence])
  assert.throws(()=>x.add('helperReceipt',{...receipt,accepted:bad}))
 x.add('helperReceipt',receipt)
 const stable=x.bytes
 const hashes=[prior,receipt.accepted,receipt.returned,self.results[0].evidence,x.state.recorded[0].evidence]
 for(const value of hashes){
  assert.throws(()=>pass(measuredNeeded(x),value))
  const m=measuredNeeded(x);m.results[0].evidence=value
  assert.throws(()=>pass(m))
  assert.throws(()=>x.add('passed',{...measuredNeeded(x),evidence:value,release,reviewer:[qa]}))
  assert.deepEqual(x.bytes,stable)
 }
 const good=measuredNeeded(x)
 assert.throws(()=>pass(good,good.results[0].evidence))
 pass(good)
 assert.equal(x.run(undefined).independentReceipt,true)
 t.diagnostic(JSON.stringify({rejectedRoles:hashes.length*3,carried:x.state.assessment.carried,independent:x.state.independentReceipt}))
})
test('归集明细、独判明细和其他原单自测均保留用途，历史明细不能当主管签放',()=>{
 const x=world()
 x.run(x.input(spec('first','minor')));x.prep();x.implement();x.submit();x.pass()
 const first=x.state
 const proof=first.assessment.development.rows[0]
 const peer=first.assessment.independent.rows[0]
 x.run(x.input(spec()));x.prep()
 x.add('implemented',{tree,steps:['build','test','verify']})
 for(const evidence of [proof.evidence,peer.evidence,first.recorded.find(z=>z.type==='passed').evidence]){
  assert.throws(()=>x.add('matrix',impactRows(x,{evidence})))
 }
 x.matrix()
 const m=x.measured()
 assert.equal(m.included.length,1)
 assert.throws(()=>x.add('selftest',{...m,included:[{...m.included[0],evidence:m.results[0].evidence}]}))
 x.add('selftest',m);x.add('assembled',{tree});x.add('freeze',{tree,scope:x.state.scope});x.add('submit',{tree});x.parallel('recheck')
 const bad=x.measured()
 bad.results[0].evidence=m.included[0].evidence
 assert.throws(()=>x.add('passed',{...bad,reviewer:[qa],release:digest('release')}))
 assert.throws(()=>x.add('passed',{...x.measured(),reviewer:[qa],release:m.included[0].evidence}))
 x.pass()
 assert.throws(()=>x.add('pushed',{tree,authorization:x.state.assessment.independent.rows[0].evidence}))
 assert.ok(x.state.independentReceipt)
})
test('接单在首版变更、连续紧急增量前独立留证。缺席可报风险，后续评估不能代签',t=>{
 for(const flow of ['early','amend','twice']){
  for(const intake of [false,true]){
   const q=spec(),x=world()
   const start=x.run(x.input(q))
   if(intake)x.parallel('intake')
   if(flow==='amend')x.amend(x.input({...q,revision:2,priority:'urgent',criteria:'扩查受影响范围'}))
   else x.add('early',{note:'提前预警'})
   if(flow==='twice')x.add('early',{note:'第二处纠偏'})
   assert.throws(()=>x.parallel('intake',{scope:start.scope}))
   if(flow==='amend')x.prep()
   else{
    x.parallel('change')
    for(const office of x.state.required)x.add('ack',{office,scope:x.state.scope})
    for(const office of ['测试','质检'])x.add('scenario',{office,cases:[{id:office==='测试'?'probe':'check',normal:'明确动作',exception:'指代冲突',expected:'冲突保全'}]})
   }
   x.add('implemented',{tree,steps:['build','test','verify']})
   const gaps=x.state.assessment.stageGaps.map(g=>g.stage)
   assert.deepEqual(gaps,[...(!intake?['intake']:[]),...(flow==='twice'?['change']:[])])
   if(gaps.length){
    const before=x.bytes
    assert.throws(()=>x.matrix());assert.deepEqual(x.bytes,before)
    assert.equal(x.run(undefined).canFreeze,false)
    assert.equal(x.state.independentReceipt,false)
   }else{
    x.matrix();x.submit();x.pass()
    assert.ok(x.run(undefined).independentReceipt)
    assert.deepEqual(x.state.assessment.stages.map(v=>v.stage),['intake','change','recheck'])
   }
   t.diagnostic(JSON.stringify({flow,intake,gaps,independent:x.state.independentReceipt}))
  }
 }
})

test('上次退回同份报告的两个通过明细各归原项。归集 head、树或角色变化不能抵扣',()=>{
 const x=world()
 x.run(x.input(spec('minor','minor')));x.prep();x.implement(head);x.submit();x.pass()
 x.run(x.input(spec()));x.prep();x.implement();x.submit()
 const observed=x.measured()
 const r=x.event('returned',{...observed,issues:[{id:'finding',note:'边界待补核'}],reviewer:[qa]})
 x.run(r)
 x.add('joint',{tree,development:digest('dev'),quality:digest('qa'),note:'核查实值'})
 x.add('fixed',{tree:second,steps:['build','test','verify'],note:'合修'})
 x.parallel('change')
 const m=impactRows(x)
 const original=m.rows.find(r=>r.id==='original'),included=m.rows.find(r=>r.id==='order/minor')
 const use=(row,evidence)=>({project:'alpha',id:row.id,owner:qa,receipt:r.id,version:tree,
   scope:x.state.assessment.checklist.find(k=>k.id===row.id).scope,evidence,result:'pass',independent:true})
 original.prior=use(original,observed.results.find(a=>a.id==='original').evidence)
 included.prior=use(included,observed.included[0].evidence)
 for(const variation of [{evidence:r.evidence},{receipt:'other'},{version:head},{scope:digest('other')},{owner:'质检/其他'},{result:'fail'}]){
  const bad=structuredClone(m)
  Object.assign(bad.rows.find(row=>row.id===included.id).prior,variation)
  assert.throws(()=>x.add('matrix',bad))
 }
 const a=x.add('matrix',m)
 assert.deepEqual(a.assessment.carried,['original','order/minor'])
 assert.ok(a.assessment.required.includes('finding'))
 const result={...measuredNeeded(x),included:[]}
 x.add('selftest',result)
 const invalidated=x.add('early',{note:'关联改动'})
 assert.equal(invalidated.coverage,null)
 assert.equal(invalidated.coverageSource,null)
 assert.equal(invalidated.assessment.carried.length,0)
 assert.ok(invalidated.assessment.required.includes('order/minor'))
})
test('首版未评估时直接升版留缺证，旧版已误认的结论在重放入口保全停用',async t=>{
 const q=spec(),x=world()
 x.run(x.input(q));x.amend(x.input({...q,revision:2,impact:'受影响条件改变'}))
 x.prep()
 assert.throws(()=>x.implement())
 assert.deepEqual(x.state.assessment.stageGaps.map(s=>[s.stage,s.revision]),[['intake',1]])
 assert.equal(x.state.canFreeze,false)
 const prior=world()
 prior.run(prior.input(q));prior.prep();prior.implement();prior.submit();prior.pass()
 const original=JSON.parse(prior.bytes)
 for(const variant of ['detail','release','phase']){
  const log=structuredClone(original)
  const entries=log.body.entries.map(e=>e.data)
  const bad=entries.find(e=>e.type==='passed')
  if(variant==='detail')bad.results[0].evidence=entries.find(e=>e.type==='selftest').results[0].evidence
  if(variant==='release')bad.release=bad.results[0].evidence
  if(variant==='phase')entries.find(e=>e.stage==='intake').stage='change'
  for(const e of log.body.entries)delete e.impactPolicy
  log.version=digest(log.body)
  const snapshot=JSON.stringify(log)
  const ctx={workspace:'lab',center:'data',authority:'synthetic',people,target:people[1],proof:{}}
  for(let i=0;i<2;i++)assert.throws(()=>reviewLedger({project:'alpha',order:q.order,saved:log,actor:dispatch,apply:false,context:ctx}))
  assert.equal(JSON.stringify(log),snapshot)
 }
 t.diagnostic('旧明细串用、签放串用、接单错期三种各重启两次，原记录不变')
})

test('复验影响沿依赖传播，四种变更均只保留已核独立项',t=>{
 for(const change of ['dependency','default','permission','root']){
  const x=world()
  x.run(x.input({...spec(),backlog:['free']}));x.prep()
  x.add('implemented',{tree,steps:['build','test','verify']})
  const rows=x.state.assessment.checklist.map(({id,scope})=>({
   id,owner:qa,reason:'本次变更经模块传递',modules:[id==='impact'?change:'unchanged'],
   depends:id==='probe'?['impact']:id==='check'?['probe']:[],
   prior:{id,owner:qa,scope,version:head,result:'pass',independent:true,project:'alpha',
    evidence:digest('source-'+id),receipt:'previous-'+id}}))
  const a=x.add('matrix',{tree,scope:x.state.scope,rows,changed:[change]})
  assert.deepEqual(a.assessment.required,['impact','probe','check'])
  assert.ok(a.assessment.carried.includes('free'))
  assert.throws(()=>x.add('selftest',x.measured()))
  const report=x.add('selftest',measuredNeeded(x))
  assert.equal(report.assessment.development.observed,3)
  assert.equal(report.assessment.independent.observed,0)
  t.diagnostic(JSON.stringify({change,required:report.assessment.required,carried:report.assessment.carried}))
 }
})

if(process.env.KEEPER_FROZEN_5)test('隔离保留旧单的四种错误认定，按新判据重查原件不减验',async t=>{
 const old=await import(pathToFileURL(path.join(process.env.KEEPER_FROZEN_5,'scripts/transfer/review-ledger.mjs')))
 const ctx={workspace:'lab',center:'data',authority:'synthetic',people,target:people[1],proof:{}}
 for(const kind of ['prior','release','intake','auxiliary']){
  const x=world(old.reviewLedger),q=spec()
  x.run(x.input(q))
  if(kind==='intake')x.amend(x.input({...q,revision:2,priority:'urgent'}))
  x.prep()
  x.add('implemented',{tree,steps:['build','test','verify']})
  const prior=digest('prior-original')
  x.add('matrix',impactRows(x,kind==='release'?{evidence:prior}:null))
  const m=measuredNeeded(x)
  x.add('selftest',m);x.add('assembled',{tree});x.add('freeze',{tree,scope:x.state.scope});x.add('submit',{tree})
  const helper=digest('return-only')
  if(kind==='auxiliary'){
   const job={op:'check-op',identity:digest('assistant'),supervisor:digest('lead'),mode:'reuse',cases:['probe'],boundary:digest('scope')}
   x.parallel('recheck',{jobs:[job],benefit:true,independent:true})
   x.add('helperReceipt',{scope:x.state.scope,op:job.op,identity:job.identity,supervisor:job.supervisor,
    returned:helper,accepted:digest('answer')})
  }else x.parallel('recheck')
  if(kind==='prior'){
   x.add('returned',{tree,issues:[{id:'cross',note:'补验隔项指代'}]})
   x.add('joint',{tree,development:digest('cause-dev'),quality:digest('cause-qa'),note:'核对前证'})
   x.add('fixed',{tree:second,steps:['build','test','verify'],note:'联动修订'})
   x.parallel('change')
   x.add('matrix',impactRows(x,{evidence:m.results[0].evidence,version:tree}))
   assert.deepEqual(x.state.assessment.carried,['original'])
   x.add('selftest',measuredNeeded(x));x.add('assembled',{tree:second})
   x.add('freeze',{tree:second,scope:x.state.scope});x.add('submit',{tree:second});x.parallel('recheck')
  }
  const peer=measuredNeeded(x)
  if(kind==='auxiliary')peer.results[0].evidence=helper
  x.add('passed',{...peer,reviewer:[qa],release:kind==='release'?prior:digest('signoff')})
  assert.ok(x.run(undefined).independentReceipt)
  const bytes=Buffer.from(x.bytes)
  const verify=()=>reviewLedger({project:'alpha',order:q.order,saved:JSON.parse(bytes),actor:dispatch,apply:false,context:ctx})
  assert.throws(verify,/冲突|并行评估/)
  assert.throws(verify,/冲突|并行评估/)
  assert.deepEqual(x.bytes,bytes)
  t.diagnostic(JSON.stringify({kind,previous:true,now:'held',digest:digest(JSON.parse(bytes))}))
 }
})

function testedWindow(x,change,late,mode){
 const q=spec(),order=q.order
 x.run(x.input(q))
 const stage=change?'change':'intake'
 if(change){
  x.parallel('intake')
  if(mode==='revision')x.amend(x.input({...q,revision:2,priority:'urgent'}))
  else x.add('early',{note:'紧急纠偏'})
 }
 const assess=()=>x.parallel(stage)
 for(const office of x.state.required)x.add('ack',{office,scope:x.state.scope})
 for(const office of ['测试','质检'])
  x.add('scenario',{office,cases:[{id:office==='测试'?'probe':'check',normal:'明确动作',exception:'指代冲突',expected:'冲突保全'}]})
 const tie=()=>{if(mode==='tied')x.jump(43)}
 tie()
 if(!late)assess()
 if(mode!=='implicit'){
  tie();x.add('completed',{step:'build'})
  if(mode!=='first'){tie();x.add('completed',{step:'verify'})}
 }
 const implement=()=>x.add('implemented',{tree,steps:['build','test','verify']})
 if(mode!=='first'){tie();implement()}
 if(late){tie();assess()}
 if(mode==='first')implement()
 return order
}
test('接单及变更评估以首个完成或整批实现封窗。同秒看事件次序，迟报保留但不抵缺',t=>{
 for(const change of [false,true])for(const mode of ['implicit','first','tied','steps',...change?['revision']:[]]){
  for(const late of [false,true]){
   const x=world(),order=testedWindow(x,change,late,mode)
   const before=x.bytes,report=x.run(undefined,dispatch,order)
   assert.deepEqual(x.bytes,before)
   const window=report.assessment.stages.at(-1)
   const gaps=report.assessment.stageGaps
   if(late){
    assert.equal(gaps.length,1);assert.equal(window.receipt,null)
    assert.equal(window.cutoff.type,mode==='implicit'?'implemented':'completed')
    if(mode==='tied')assert.equal(window.late.at,window.cutoff.at)
    assert.ok(window.late.id)
    assert.throws(()=>x.parallel(window.stage))
    assert.throws(()=>x.matrix(),/逾期/)
    assert.throws(()=>x.add('selftest',x.measured()))
    assert.throws(()=>x.add('assembled',{tree}))
    assert.throws(()=>x.add('freeze',{tree,scope:report.scope}))
    assert.throws(()=>x.add('submit',{tree}))
    assert.throws(()=>x.pass())
    assert.equal(report.independentReceipt,false)
    assert.equal(report.coverage,null);assert.equal(report.canFreeze,false)
    assert.deepEqual(x.bytes,before)
   }else{
    assert.ok(window.receipt);assert.equal(gaps.length,0)
    x.matrix();x.submit();x.pass();assert.ok(x.run(undefined).independentReceipt)
   }
   t.diagnostic(JSON.stringify({change,mode,late,cutoff:window.cutoff?.id,
    recorded:window.late?.id??window.receipt.id,gaps:gaps.length,accepted:x.state.independentReceipt}))
  }
 }
})
test('错过复验前分工不能由交接后评估补齐，已登记的紧急问题与旧迟报跨版保留',()=>{
 const x=world(),q=spec()
 x.run(x.input(q));x.prep();x.implement()
 x.add('selftest',x.measured());x.add('assembled',{tree});x.add('freeze',{tree,scope:x.state.scope});x.add('submit',{tree})
 x.add('handoff',{action:'verify',target:'verify',message:'msg_review'})
 x.parallel('recheck')
 assert.equal(x.state.assessment.stageGaps[0].cutoff.type,'handoff')
 assert.throws(()=>x.pass())
 assert.throws(()=>x.add('returned',{tree,issues:[{id:'extra',note:'前置条件误用'}]}))
 const z=world()
 testedWindow(z,false,true,'steps')
 z.add('early',{note:'提前上报关联缺证'})
 z.parallel('change')
 z.amend(z.input({...q,revision:2,priority:'urgent'}))
 z.parallel('change')
 assert.deepEqual(z.state.assessment.stageGaps.map(v=>v.stage),['intake'])
 assert.ok(z.run(undefined).assessment.stageGaps[0].late)
})
if(process.env.KEEPER_FROZEN_519)test('冻结件迟评通过的旧单重新打开不能当已验。接单和纠偏逾期均保全不改',async t=>{
 const old=await import(pathToFileURL(path.join(process.env.KEEPER_FROZEN_519,'scripts/transfer/review-ledger.mjs')))
 const context={workspace:'lab',center:'data',authority:'synthetic',people,target:people[1],proof:{}}
 for(const change of [false,true])for(const late of [false,true]){
  const x=world(old.reviewLedger),order=testedWindow(x,change,late,'steps')
  x.matrix();x.submit();x.pass()
  assert.ok(x.run(undefined).independentReceipt)
  const bytes=Buffer.from(x.bytes)
  const check=()=>reviewLedger({project:'alpha',order,saved:JSON.parse(bytes),actor:dispatch,apply:false,context})
  for(let i=0;i<2;i++)if(late)assert.throws(check,/逾期/)
  else assert.ok(check().view.independentReceipt)
  assert.deepEqual(bytes,x.bytes)
  t.diagnostic(JSON.stringify({change,late,baseline:true,accepted:!late,retained:digest(JSON.parse(bytes))}))
 }
})
