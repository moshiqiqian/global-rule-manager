import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

const pkg=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
const mod=file=>pathToFileURL(path.join(pkg,'scripts',file+'.mjs')).href
const {helperPlan}=await import(mod('transfer/helper-plan'))
const {helperEvent}=await import(mod('transfer/helper-runtime'))
const {portableText}=await import(mod('transfer/portable'))
const hash=x=>createHash('sha256').update(x).digest('hex')
function request(duty='a',role='开发',after=[],writes=[duty]){
 return {duty,role,mode:'执行',priority:'normal',after,writes}
}
function draft(...requests){
 const plan={schema:1,task:'order-1',revision:'R3',requests}
 plan.analysis={schema:1,intent:'helpers',source:helperPlan(plan).digest,facts:['有独立工作'],
  requirements:['原岗合并'],inferences:['可拆分'],evidence:['原单'],unknowns:[],conflicts:[]}
 return plan
}
const flags={
  request:'independent boundary available demand candidatesChecked', create:'absent settled boundary noMatch demand',
  found:'unique owned original leaf', absent:'settled neverCreated receiptChecked',
  start:'unique owned original briefed trained registered boundary incremental restated',
  finish:'unique owned original returned evidence accepted dependenciesClear idle',
  remove:'unique owned original leaf birthLocked exclusive singleDelete readBack protectedSafe idle dependenciesClear receiptChecked evidence returned accepted demandChecked',
  retained:'unique owned original receiptChecked settled',
  deleted:'receiptChecked deletedReceipt original uniqueAbsence settled',
  cancel:'settled absent', restart:'coordinator', uncertain:'',
  reuse:'unique owned original scope isolation idle dependenciesClear priority noFlight',
  reconcile:'unique owned original accepted delivered evidence idle dependenciesClear receiptChecked',
  settle:'coordinator order accepted delivered evidence preserved dependenciesClear idle',
  notice:'coordinator original noSafeInterface'
}
function lab(t,platform='synthetic'){
 const stateRoot=fs.mkdtempSync(path.join(os.tmpdir(),'共池-'))
 t.after(()=>fs.rmSync(stateRoot,{recursive:true,force:true}))
 let head=null,boot='one',serial=0
 const calls=[],coordinator='dispatch'
 const workspace='lab::C:\\synthetic\\调度',instance='inst-1'
 const group=op=>op==='check'?'质检':op==='test'?'测试':'开发'
 const actor=op=>'boss-'+group(op)
 const req=op=>({task:'order-1',duty:op,role:group(op),manager:actor(op),priority:'normal',platform,host:'local',
  project:'调度',workspace,instance})
 function build(type,op='a',key='key-'+(++serial)){
  const e={type,key}
  if(!['restart','settle','notice'].includes(type))e.op=op
  if(['settle','notice'].includes(type))Object.assign(e,{origin:'origin',task:'order-1'})
  if(type==='remove')e.demand=null
  if(type==='request')e.request=req(op)
  if(type==='found')e.subject={session:'s-'+op,native:'n-'+op,kind:'temporary'}
  return e
 }
 const service={exclusive:fn=>fn(lease)}
 const lease={stateRoot,get boot(){return boot},coordinator,locked:true,global:true,current:true,isolated:platform==='synthetic',
  held:()=>true,head:()=>head,publish:(old,next)=>{assert.equal(old,head);head=next;return true},
  inventory:rows=>rows.map(x=>({op:x.op,subject:x.subject,accepted:true,delivered:true,idle:true,clear:true,leaf:!service.child?.includes(x.op),safe:true})),
  inspect(event,{revision,row,original}){
   const {type,op}=event
   const request=event.request??row?.request??null,subject=event.subject??row?.subject??null
   const manager=!op?coordinator:actor(op)
   const proof={boot,revision,actor:manager,authorized:true,main:true,locked:true,event,request,subject,
    attempt:row?.attempt??null,flags:Object.fromEntries(flags[type].split(' ').filter(Boolean).map(k=>[k,true]))}
   const plan=op?draft({duty:op,role:group(op),mode:'执行',after:[],writes:[op],priority:'normal'}):null
   const o={proof,source:hash(event.key),
    actor:{id:manager,project:'综合',platform,key:manager+'-key',workspace:'main',instance:'lead-root',host:'local',
     current:true,lead:true,temporary:false,coordinator:manager===coordinator,account:'owner',thread:'head-'+manager,grant:'g1',generation:1},
    target:{original:original?.op,originalAttempt:original?.attempt,reverified:true,host:'local',platform,project:'调度',workspace,instance,projectId:'dispatch-project',setup:'setup-1',
     account:'owner',owner:manager,current:true,unique:true,helperOnly:true,subject,operation:op},
    scope:{task:'order-1',origin:'origin',reviewed:true,dutyClass:service.jobs?.[op]??op,access:'scope',isolation:'current',approved:true,authority:manager,plan,current:true,assignment:op?helperPlan(plan).jobs[0].scope:null,
     dispatcher:coordinator,operation:op,fixedExcluded:true,coordinated:true,ready:true,independent:true,conflictFree:true}}
   service.alter?.(o,event,row)
   return o
  },
  invokeOnce(action,base){assert.equal(head,base);calls.push(action);service.after?.(action)},
  readBack(action,base){assert.equal(head,base);return build('deleted',action.op)}
 }
 const run=(type,op,key)=>helperEvent(service,build(type,op,key))
 const dir=path.join(stateRoot,'temporary-assistants')
 return {lease,service,calls,run,dir,build,boot:x=>boot=x,
  active(op){for(const step of ['request','create','found','start'])run(step,op)}}
}
test('全工作区同池，已有第五项真实需求且无匹配，满额才按号腾位',t=>{
 const x=lab(t)
 x.active()
 for(const op of ['b','test','check','later'])x.run('request',op)
 assert.equal(x.run('request','later').phase,'queued')
 assert.throws(()=>x.run('create','later'))
 const done=x.run('finish')
 assert.equal(done.used,0)
 assert.equal(done.retained,4)
 assert.equal(done.phase,'released')
 assert.equal(done.cleanup,'deleted')
 assert.deepEqual(x.calls.map(a=>[a.kind,a.op,a.subject?.session]),[['create','a',undefined],['delete','a','s-a']])
 assert.equal(x.run('create','later').result,'receipt-required')
 for(const f of fs.readdirSync(x.dir))assert.throws(()=>portableText(fs.readFileSync(path.join(x.dir,f))),/本机台账/)
})
test('两端缺少安全单删，结束后留待清理，回查前不冒认已删',t=>{
 for(const platform of ['orca','opencode']){
  const x=lab(t,platform)
  x.active()
  const v=x.run('finish')
  assert.equal(v.phase,'idle')
  assert.equal(v.backlog,0)
  assert.equal(v.retained,1)
  assert.equal(v.used,0)
  assert.throws(()=>x.run('remove'))
  const end=x.run('settle','a','end')
  assert.equal(end.backlog,1)
  assert.equal(end.retained,1)
  assert.equal(end.outcomes[0].cleanup,'pending')
  assert.equal(end.escalation,'receipt-required')
  assert.equal(x.run('settle','a','end').replay,true)
  assert.throws(()=>x.run('deleted'))
  assert.deepEqual(x.calls.map(c=>c.kind),['create','handoff'])
 }
})
test('错端、递归、同名异实例、议案冲突、失权、身兼执行验证、创建依赖未齐均写前拦截',t=>{
 const x=lab(t)
 x.run('request')
 const n=fs.readdirSync(x.dir)
 for(const [attr,change] of [
  ['target',{instance:'other'}],['target',{owner:'other'}],['target',{platform:'orca'}],
  ['target',{helperOnly:false}],['target',{unique:false}],['target',{setup:'other'}],
  ['actor',{generation:2}],['actor',{temporary:true}],['actor',{grant:'g2'}],['actor',{current:false}],
  ['scope',{fixedExcluded:false}],['scope',{ready:false}],['scope',{independent:false}],
  ['scope',{conflictFree:false}],['scope',{coordinated:false}],['scope',{authority:'other'}]
 ]){
  x.service.alter=o=>Object.assign(o[attr],change)
  assert.throws(()=>x.run('create'))
  assert.deepEqual(fs.readdirSync(x.dir),n)
 }
 x.service.alter=o=>{o.scope.plan.analysis.conflicts.push('待定')}
 assert.throws(()=>x.run('create'))
 assert.equal(x.calls.length,0)
})
test('重启接管先核原号及回执，未定不重创，已交付重放不重删',t=>{
 const x=lab(t)
 x.run('request')
 x.service.after=()=>{throw Error('timeout')}
 assert.throws(()=>x.run('create','a','created'),/结果不明/)
 x.boot('two')
 assert.throws(()=>x.run('found'),/restart/)
 assert.equal(x.run('restart').retained,1)
 assert.equal(x.run('create','a','created').replay,true)
 assert.equal(x.calls.length,1)
 x.run('found')
 x.run('start')
 x.run('finish','a','finished')
 assert.equal(x.run('settle').outcomes[0].cleanup,'verify')
 x.boot('three')
 x.run('restart')
 assert.equal(x.run('finish','a','finished').cleanup,'verify')
 assert.throws(()=>x.run('remove'))
 assert.equal(x.calls.length,2)
 x.service.after=null
 const rechecked=x.run('retained')
 assert.equal(rechecked.retained,1)
 assert.equal(rechecked.cleanup,null)
 assert.equal(x.run('remove').cleanup,'deleted')
 assert.equal(x.calls.length,3)
})
test('缺交回、验收与依赖证据不释放，独占失败或生子有疑只保留',t=>{
 for(const field of ['returned','accepted','idle','dependenciesClear','evidence','leaf','protectedSafe','birthLocked','readBack']){
  const x=lab(t)
  x.active()
  x.service.alter=({proof})=>{if(field in proof.flags)proof.flags[field]=false}
  if(flags.finish.split(' ').includes(field))assert.throws(()=>x.run('finish'))
  else {x.run('finish');assert.equal(x.run('settle').outcomes[0].cleanup,'pending')}
  assert.equal(x.calls.length,1)
 }
})
test('互斥冲突、外改、落盘未确认及调用前变更，不执行副作用',t=>{
 const a=lab(t)
 a.run('request')
 const guard=path.join(a.dir,'guard')
 fs.writeFileSync(guard,'foreign')
 assert.throws(()=>a.run('create'),/EEXIST/)
 assert.equal(fs.readFileSync(guard,'utf8'),'foreign')
 const b=lab(t)
 b.run('request')
 const file=path.join(b.dir,fs.readdirSync(b.dir)[0])
 fs.appendFileSync(file,' ')
 assert.throws(()=>b.run('create'),/见证/)
 assert.ok(fs.readFileSync(file,'utf8').endsWith(' '))
 const c=lab(t)
 c.run('request')
 c.lease.publish=()=>false
 assert.throws(()=>c.run('create'),/提交/)
 assert.throws(()=>c.run('create'),/基线/)
 const d=lab(t)
 d.run('request')
 let i=0
 d.service.alter=o=>{if(++i===3)o.actor.current=false}
 assert.throws(()=>d.run('create','a','fenced'),/主管/)
 assert.equal(d.run('create','a','fenced').replay,true)
 for(const x of [a,b,c,d])assert.equal(x.calls.length,0)
})
test('实际安装入口分工预演，隔项重叠与伪证明拒绝，新进程复跑无登记、无创建',t=>{
 const x=lab(t),root=x.lease.stateRoot
 const file=path.join(root,'助手.json')
 function run(d,...extra){
  fs.writeFileSync(file,JSON.stringify(d))
  const r=spawnSync(process.execPath,['--no-warnings',path.join(pkg,'scripts/keeper.mjs'),'coordinate','--helpers','--file',file,...extra],
   {cwd:root,encoding:'utf8',env:{...process.env,HOME:root,USERPROFILE:root,CODEX_HOME:path.join(root,'.codex'),ORCA_AGENT_SESSION_ID:'',CODEX_THREAD_ID:''}})
  assert.deepEqual(fs.readdirSync(root),['助手.json'])
  return r
 }
 const a=request('a'),b=request('b'),c={...request('c','质检',['a','b'],[]),mode:'验证'}
 const d=draft(a,b,c)
 const r=run(d)
 assert.equal(r.status,0,r.stderr)
 const out=JSON.parse(r.stdout)
 assert.deepEqual(out.waves,[['a','b'],['c']])
 assert.equal(out.created+out.deleted+out.reserved,0)
 assert.equal(out.changed,false)
 assert.equal(run(d).stdout,r.stdout)
 assert.equal(run({...d,authorized:true}).status,1)
 assert.equal(run(d,'--apply').status,1)
 for(const jobs of [[a,request('a')],[a,request('b','测试',[],['A/src'])],[a,request('b','开发',['missing'])],
  [a,b,{...c,writes:['private']}],[a,b,request('c','开发',['b'],['A'])]])
  assert.throws(()=>helperPlan({schema:1,task:'order-1',revision:'R3',requests:jobs}))
})

test('独立新进程恢复在途意图，见证连续，原操作不再触发',t=>{
 const x=lab(t)
 x.run('request')
 x.run('create','a','made')
 const result=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',[
  "import {createHash} from 'node:crypto'",
  "import {helperEvent} from "+JSON.stringify(mod('transfer/helper-runtime')),
  "let current="+JSON.stringify(x.lease.head()),
  "const e={type:'restart',key:'after-restart'}",
  "const lease={global:true,locked:true,boot:'new',coordinator:'d',stateRoot:process.cwd(),current:true,held:()=>true,"+
   "head:()=>current,publish:(a,b)=>a===current&&!!(current=b),inspect:(event,p)=>({source:'d'.repeat(64),"+
   "actor:{id:'d',project:'综合',coordinator:true,host:'local',platform:'synthetic',account:'d',workspace:'w',instance:'i',"+
   "thread:'t',grant:'g',key:'k',generation:1,current:true,lead:true,temporary:false},"+
   "proof:{actor:'d',boot:'new',revision:p.revision,request:null,subject:null,attempt:null,event,authorized:true,main:true,locked:true,flags:{coordinator:true}}})}",
  'console.log(JSON.stringify(helperEvent({exclusive:f=>f(lease)},e)))'
 ].join(';\n')],
 {encoding:'utf8',cwd:x.lease.stateRoot})
 assert.equal(result.status,0,result.stderr)
 const v=JSON.parse(result.stdout)
 assert.equal(v.used,0)
 assert.equal(v.retained,1)
 assert.equal(v.revision,3)
 assert.throws(()=>x.run('found'),/基线/)
 assert.equal(x.calls.length,1)
})

test('执行零保留三，先查复用和增量复述，跨角色不借权，重复不新增',t=>{
 const x=lab(t)
 for(const op of ['a','b','test']){x.active(op);x.run('finish',op)}
 x.service.jobs={next:'a',check:'a'}
 const v=x.run('request','next')
 assert.deepEqual([v.used,v.retained,v.queued,v.needsReuse],[0,3,1,true])
 assert.throws(()=>x.run('create','next'))
 const event={...x.build('reuse','next'),from:'a',subject:{session:'s-a',native:'n-a',kind:'temporary'}}
 const apply=()=>helperEvent(x.service,event)
 assert.throws(()=>helperEvent(x.service,{...event,subject:{...event.subject,native:'foreign'}}))
 x.service.alter=o=>{o.scope.access='wider'}
 assert.throws(apply)
 x.service.alter=null
 assert.equal(apply().phase,'ready')
 assert.equal(apply().replay,true)
 x.service.alter=o=>{o.proof.flags.restated=false}
 assert.throws(()=>x.run('start','next'))
 x.service.alter=null
 assert.equal(x.run('start','next').used,1)
 assert.equal(x.run('request','check').needsReuse,false)
 assert.equal(x.calls.length,3)
})
test('满额无需求不清，新增后跨项完整见证，跳过有关联子项的最老者，只腾一个',t=>{
 const x=lab(t)
 for(const op of ['a','b','test','check']){x.active(op);x.run('finish',op)}
 assert.equal(x.calls.length,4)
 x.service.child=['a']
 const v=x.run('request','later','one')
 assert.equal(v.retained,4)
 assert.equal(v.phase,'reserved')
 assert.equal(x.calls.at(-1).subject.native,'n-b')
 assert.equal(x.run('request','later','one').replay,true)
 assert.equal(x.calls.length,5)
})
test('项目结清逐号处理，一号回查失败不清计数，下号独立核验，原号待核不重发',t=>{
 const x=lab(t)
 for(const op of ['a','b','test']){x.active(op);x.run('finish',op)}
 x.service.alter=({proof})=>{proof.flags.preserved=false}
 assert.throws(()=>x.run('settle'))
 x.service.alter=null
 x.lease.readBack=action=>action.op==='b'?{type:'deleted',key:'wrong',op:'test'}:x.build('deleted',action.op)
 const result=x.run('settle','a','final')
 assert.equal(result.retained,1)
 assert.equal(result.backlog,1)
 assert.deepEqual(result.outcomes.map(x=>x.cleanup),['deleted','verify','deleted'])
 assert.equal(x.run('settle','a','final').replay,true)
 assert.throws(()=>x.run('request','more'))
 assert.equal(x.calls.length,6)
 x.boot('next')
 assert.equal(x.run('restart').retained,1)
 assert.throws(()=>x.run('remove','b'))
 assert.equal(x.run('deleted','b').retained,0)
})
test('无单删能力，调度只交一份按号清单，传递不明不重复唤醒',t=>{
 const x=lab(t,'orca')
 for(const op of ['a','b']){x.active(op);x.run('finish',op)}
 x.service.after=()=>{throw Error('未知')}
 const v=x.run('settle','a','final')
 assert.equal(v.retained,2)
 assert.equal(v.escalation,'pending-review')
 assert.deepEqual(x.calls.at(-1).pending.map(x=>x.subject.native),['n-a','n-b'])
 assert.throws(()=>x.run('notice'))
 assert.equal(x.run('settle','a','final').replay,true)
 assert.equal(x.calls.filter(x=>x.kind==='handoff').length,1)
 assert.equal(x.calls.filter(x=>x.kind==='delete').length,0)
})

test('安装包手册原样例与预演格式一致，确认不能由推断代替',()=>{
 const md=fs.readFileSync(path.join(pkg,'references/调度项目.md'),'utf8')
 const input=JSON.parse(md.split('## 助手申请预演')[1].split('```json')[1].split('```')[0])
 const v=helperPlan(input)
 assert.deepEqual(v.waves,[['guide','cases'],['check']])
 assert.deepEqual([v.used,v.available,v.reserved],[undefined,null,0])
 assert.equal(v.jobs.every(x=>x.needsReview),true)
 assert.equal(v.executionLimit,4)
 assert.equal(v.retentionLimit,4)
})

test('同池争用不抢写，异项目不可腾位，拒绝过期需求与不完整候选清单',t=>{
 const x=lab(t)
 for(const op of ['a','b','test','check']){x.active(op);x.run('finish',op)}
 const listing=x.lease.inventory
 x.lease.inventory=rows=>listing(rows).slice(1)
 assert.throws(()=>x.run('request','later','new'),/incomplete/)
 assert.equal(x.run('request','later','new').replay,true)
 assert.equal(x.calls.length,4)
 x.lease.inventory=listing
 const remove={...x.build('remove','a'),demand:'later'}
 x.service.alter=o=>{o.scope.origin='foreign'}
 assert.throws(()=>helperEvent(x.service,remove))
 x.service.alter=null
 assert.equal(x.run('cancel','later').retained,4)
 assert.throws(()=>helperEvent(x.service,remove))
 assert.equal(x.calls.length,4)
})
test('满额同范围两申请竞争，只有原号一次复用，另一项排队不抢席',t=>{
 const x=lab(t)
 x.active()
 x.run('finish')
 for(const op of ['b','test','check'])x.run('request',op)
 x.service.jobs={first:'a',second:'a'}
 for(const op of ['first','second']){
  const v=x.run('request',op)
  assert.equal(v.needsReuse,true)
  assert.equal(v.retained,4)
 }
 const reuse=op=>helperEvent(x.service,{...x.build('reuse',op),from:'a',subject:{session:'s-a',native:'n-a',kind:'temporary'}})
 assert.throws(()=>reuse('second'))
 const v=reuse('first')
 assert.equal(v.queued,1)
 assert.equal(v.retained,4)
 assert.throws(()=>reuse('second'))
 assert.throws(()=>x.run('create','second'))
 assert.equal(x.calls.length,1)
})

function fill(t,platform='synthetic'){
 const x=lab(t,platform)
 for(const op of ['a','b','test','check']){x.active(op);x.run('finish',op)}
 x.service.jobs={next:'a'}
 return x
}
const reuseFrom=(x,op,from)=>helperEvent(x.service,{...x.build('reuse',op),from,
 subject:{session:'s-'+from,native:'n-'+from,kind:'temporary'}})
for(const platform of ['synthetic','orca'])test('整队列保全前序唯一复用，后序腾位不认领同号 '+platform,t=>{
 const x=fill(t,platform)
 const first=x.run('request','next','one')
 assert.equal(first.revision,21)
 assert.equal(first.assignment,'a')
 const second=x.run('request','other','two')
 assert.equal(second.revision,24)
 const calls=x.calls.filter(c=>c.kind!=='create')
 assert.equal(calls.length,1)
 const c=calls[0]
 if(platform==='orca'){
  assert.deepEqual(c.eligible.map(x=>x.op),['b'])
  assert.deepEqual(c.pending.map(x=>x.op),['b'])
 }else assert.deepEqual([c.kind,c.op],['delete','b'])
 assert.equal(x.run('request','other','two').replay,true)
 x.boot('next-boot')
 x.run('restart')
 assert.equal(x.run('request','next','one').assignment,'a')
 assert.throws(()=>reuseFrom(x,'next','b'))
 assert.equal(reuseFrom(x,'next','a').phase,'ready')
 assert.equal(x.calls.length,5)
 t.diagnostic(JSON.stringify({platform,first,second,action:c.kind,selected:c.op??c.eligible[0].op}))
})

test('保全两项复用，前后同级和插队在确认时重新分配，唯一可用者不能腾位',t=>{
 const x=fill(t)
 x.service.jobs.later='b'
 x.service.jobs.fast='a'
 x.service.child=['test','check']
 assert.equal(x.run('request','later').assignment,'b')
 assert.equal(x.run('request','next').assignment,'a')
 x.service.alter=(o,e)=>{
  if(e.op!=='fast')return
  const plan=draft({...request('fast'),priority:'urgent'})
  o.scope.plan=plan;o.scope.assignment=helperPlan(plan).jobs[0].scope
 }
 const fast=x.build('request','fast')
 fast.request.priority='urgent'
 assert.equal(helperEvent(x.service,fast).assignment,'a')
 assert.throws(()=>reuseFrom(x,'next','a'))
 const result=x.run('request','other')
 assert.equal(result.retained,4)
 assert.equal(result.outcomes.length,0)
 assert.throws(()=>helperEvent(x.service,{...x.build('remove','a'),demand:'other'}))
 assert.equal(x.calls.length,4)
 assert.equal(reuseFrom(x,'fast','a').phase,'ready')
 assert.equal(reuseFrom(x,'later','b').phase,'ready')
})

test('待交接原号在通知前出现新复用或子项，旧名单不能直接沿用',t=>{
 for(const reason of ['match','child','cancel']){
  const x=fill(t,'orca')
  x.service.alter=(o,e)=>{if(e.type==='notice')o.actor.current=false}
  const r=x.run('request','other')
  assert.equal(r.backlog,1)
  assert.equal(x.calls.length,4)
  if(reason==='match')x.run('request','next')
  if(reason==='child')x.service.child=['a']
  if(reason==='cancel')x.run('cancel','other')
  x.service.alter=null
  if(reason==='cancel'){assert.throws(()=>x.run('notice'));continue}
  x.run('notice')
  assert.equal(x.calls.at(-1).kind,'handoff')
  assert.deepEqual(x.calls.at(-1).eligible,[])
 }
})

test('结清三处生子或断读，重启按原号区分未请求和请求失联',t=>{
 for(const at of [1,2,3,0]){
  const x=lab(t)
  x.active();x.run('finish')
  let n=0
  x.service.alter=({proof},e)=>{if(e.type==='remove'&&++n===at){proof.flags.leaf=false;x.service.child=['a']}}
  const first=x.run('settle','a','end')
  const second=x.run('settle','a','end')
  x.boot('next')
  const restart=x.run('restart')
  assert.equal(second.replay,true)
  assert.equal(x.calls.filter(c=>c.kind==='delete').length,at?0:1)
  for(const r of [first,second,restart]){
   assert.equal(r.backlog,at?1:0)
   assert.equal(r.retained,at?1:0)
   if(at)assert.deepEqual(r.review.map(v=>[v.op,v.stage]),[['a','not-called']])
  }
  t.diagnostic(JSON.stringify({at,n,first:first.review,restart:restart.review,deletes:x.calls.length-1}))
 }
})

test('首次结清盘点中断后独立进程恢复，未决保留，按号汇总一次',t=>{
 const x=lab(t,'orca')
 for(const op of ['a','b']){x.active(op);x.run('finish',op)}
 let n=0
 const list=x.lease.inventory
 x.lease.inventory=rows=>{if(++n===1)throw Error('EIO');return list(rows)}
 const first=x.run('settle','a','done')
 assert.equal(first.backlog,2)
 assert.deepEqual(first.review.map(x=>x.op),['a','b'])
 assert.deepEqual(x.calls.at(-1).pending.map(x=>x.op),['a','b'])
 assert.deepEqual(x.calls.at(-1).eligible.map(x=>x.op),['b'])
 const anchor=path.join(x.lease.stateRoot,'head')
 fs.writeFileSync(anchor,x.lease.head())
 const env={...process.env,POOL_CONTINUE:x.lease.stateRoot}
 const child=spawnSync(process.execPath,['--no-warnings','--test','--test-name-pattern=^回读续办进程$',fileURLToPath(import.meta.url)],{env,encoding:'utf8'})
 assert.equal(child.status,0,child.stderr+child.stdout)
 assert.equal(x.calls.filter(c=>c.kind==='handoff').length,1)
 t.diagnostic(JSON.stringify({inventory:n,first:first.review,child:child.status,handoffs:1}))
})
if(process.env.POOL_CONTINUE)test('回读续办进程',t=>{
 const x=lab(t,'orca')
 x.boot('after-interruption')
 x.lease.stateRoot=process.env.POOL_CONTINUE
 const anchor=path.join(x.lease.stateRoot,'head')
 x.lease.head=()=>fs.readFileSync(anchor,'utf8')
 x.lease.publish=(before,next)=>{assert.equal(before,x.lease.head());fs.writeFileSync(anchor,next);return true}
 const start=x.run('restart','a','restart')
 assert.equal(start.backlog,2)
 const v=x.run('settle','a','done')
 assert.ok(v.replay)
 assert.equal(v.backlog,2)
 assert.throws(()=>x.run('notice','a','no-duplicate'))
 assert.deepEqual(x.calls,[])
})

test('满额首次盘点异常先保全潜在对象，重启后只处置一号且保留复用',t=>{
 const x=fill(t)
 x.run('request','next')
 const list=x.lease.inventory
 x.lease.inventory=()=>{throw Error('EIO')}
 const result=x.run('request','other','pressure')
 assert.equal(result.result,'inventory-required')
 assert.deepEqual(result.review.map(x=>x.op),['b','test','check'])
 x.boot('second')
 assert.deepEqual(x.run('restart').review,result.review)
 assert.equal(x.calls.length,4)
 x.lease.inventory=list
 assert.equal(x.run('request','other','pressure').phase,'reserved')
 assert.equal(x.calls.at(-1).op,'b')
 x.run('request','other','pressure')
 assert.equal(x.calls.length,5)
})

test('取得本地锁前另一操作先占唯一匹配，后入者必须重新读队列',t=>{
 const x=fill(t)
 const open=fs.openSync
 let win
 try{
  fs.openSync=function(file,...args){
   if(file===path.join(x.dir,'guard')){
    fs.openSync=open
    win=x.run('request','next')
   }
   return open.call(this,file,...args)
  }
  x.run('request','other')
 }finally{fs.openSync=open}
 assert.equal(win.assignment,'a')
 assert.deepEqual(x.calls.filter(c=>c.kind==='delete').map(c=>c.op),['b'])
 assert.equal(reuseFrom(x,'next','a').phase,'ready')
})
