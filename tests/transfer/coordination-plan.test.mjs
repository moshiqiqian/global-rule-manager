import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {withLock} from '../../scripts/engine/core.mjs'
import {plan} from '../../scripts/transfer/coordination-plan.mjs'

// 脱敏的 relations 输出形态。无宿主、真实消息或实际派发。
const sha=value=>createHash('sha256').update(value).digest('hex')
function member(label,duty='主对话',pair=null){
 const [project,name]=label.split('/')
 const manager=project==='综合'?'综合/综合':'综合/'+project
 const group=project==='调度'||label==='综合/调度'?null:['开发','质检'].includes(project)?'开发与质检':project
 return {project,name,manager,duty,pair,group,nonBusiness:project==='调度',
  key:sha('thread:'+label).slice(0,20),id:sha('chat:'+label).slice(0,20),source:sha('binding:'+label)}
}
function roster(){
 return [...['综合','开发','质检','测试'].map(name=>member('综合/'+name)),member('综合/调度','调度主对话'),
  member('开发/样例','实现与自测','质检/样例'),member('质检/样例','独立复核与复检','开发/样例'),
  member('调度/纸舟','临时执行'),member('调度/纸舟核验','独立核验')]
}
const step=(id,owner,role,after=[])=>({id,owner,role,after,duty:'核对'+id,criteria:'比对结果一致',eta:'2027-01-01T10:00:00+08:00'})
const request=()=>({schema:1,order:'demo-101',requester:'综合',complex:true,steps:[
 step('dev','开发/样例','执行'),step('qa','质检/样例','验证',['dev'])]})
const event=(step,type,id=step+'-'+type)=>({step,type,id,evidence:sha(id)})
const verified=id=>[event(id,'submitted'),event(id,'verified')]
function inspect(input,events=[],people=roster()){
 const before=structuredClone([input,people,events])
 const result=plan(input,people,events)
 assert.deepEqual([input,people,events],before)
 assert.equal(result.enabled,false)
 assert.equal(result.acceptedByHost,false)
 assert.equal(result.cleanupAllowed,false)
 for(const s of result.steps)assert.equal(s.businessAllowed,false)
 return result
}
const statuses=result=>result.steps.map(x=>x.status)

test('简单直答、单项直办、复杂默认调度，显式指定须与负责人一致',()=>{
 const q=request(),one=q.steps.slice(0,1)
 assert.equal(inspect({...q,simple:true,complex:false,steps:[]}).route,'直答')
 assert.equal(inspect({...q,complex:false,steps:one}).route,'直办')
 assert.equal(inspect(q).route,'调度')
 assert.equal(inspect({...q,complex:false}).route,'调度')
 assert.equal(inspect({...q,steps:one,designated:one[0].owner}).route,'指定')
 assert.equal(inspect({...q,designated:q.steps[1].owner}).route,'指定')
 assert.throws(()=>plan({...q,steps:one,designated:'质检/样例'},roster()))
 assert.throws(()=>plan({...q,complex:false,steps:one},roster(),verified('dev')))
 assert.throws(()=>plan({...q,designated:q.steps[1].owner},roster(),verified('dev')))
})

test('独立步骤可以并行，依赖步骤只在上游已验收时接续',()=>{
 const q=request()
 q.steps.push(step('prep','调度/纸舟','执行'),step('check','调度/纸舟核验','验证',['prep','dev']))
 const events=[]
 const start=inspect(q)
 assert.deepEqual(start.ready,['dev','prep'])
 assert.deepEqual(start.steps.map(x=>x.manager),['综合/开发','综合/质检','综合/调度','综合/调度'])
 assert.deepEqual(start.steps.map(x=>x.temporary),[false,false,true,true])
 assert.deepEqual(statuses(start),['待接续','等待依赖','待接续','等待依赖'])
 events.push(event('dev','blocked'),...verified('prep'))
 assert.deepEqual(statuses(inspect(q,events)),['受阻','等待依赖','已核回执','等待依赖'])
 assert.throws(()=>plan(q,roster(),[...events,event('check','submitted')]))
 events.push(event('dev','resume'),event('dev','submitted'))
 assert.deepEqual(statuses(inspect(q,events)),['已回报待验收','等待依赖','已核回执','等待依赖'])
 events.push(event('dev','verified'))
 assert.deepEqual(statuses(inspect(q,events)),['已核回执','待接续','已核回执','待接续'])
})

test('私有台账按原顺序重放，重复回执幂等，验收齐备再结单，清理只作建议',()=>{
 const q=request(),events=[...verified('dev'),...verified('qa')]
 assert.equal(inspect(q,events).closed,false)
 events.push(event('all','accepted'))
 const final=inspect(q,events)
 assert.equal(final.closed,true)
 assert.deepEqual(statuses(final),['已核回执','已核回执'])
 assert.deepEqual(inspect(q,JSON.parse(JSON.stringify(events))),final)
 assert.deepEqual(inspect(q,[events[0],...events,events.at(-1)]),final)
 assert.throws(()=>plan(q,roster(),[events[0],{...events[0],evidence:sha('changed')}]))
 assert.throws(()=>plan(q,roster(),[events[0],{...events[0],step:'qa'}]))
 assert.throws(()=>plan(q,roster(),[...verified('dev'),{...event('qa','submitted'),evidence:events[0].evidence}]))
 assert.throws(()=>plan(q,roster(),[...events,event('all','accepted','another-acceptance')]))
})

test('无依据、越序、未完成即收单、未知步骤均拒绝',()=>{
 for(const events of [[{...event('dev','submitted'),evidence:'短号'}],[event('dev','verified')],
  [event('dev','resume')],[event('dev','blocked'),event('dev','submitted')],
  [event('qa','submitted')],[event('other','submitted')],[...verified('dev'),event('all','accepted')]]){
  assert.throws(()=>plan(request(),roster(),events),JSON.stringify(events))
 }
})

test('步骤标识或依赖缺失、重复、成环不产生可执行规划',()=>{
 for(const change of [s=>s[1].id='dev',s=>s[0].after=['dev'],s=>s[0].after=['qa'],
  s=>s[0].after=['absent'],s=>s[1].owner='质检/未知',s=>s[0].criteria='']){
  const q=request()
  change(q.steps)
  assert.throws(()=>plan(q,roster()),String(change))
 }
})

test('固定同名配对与临时岗职责分开，执行者不可自验，不能用缺失或矛盾身份替代',()=>{
 const q=request()
 for(const [i,owner] of [[0,'调度/纸舟核验'],[1,'调度/纸舟'],[1,'开发/样例']]){
  const other=structuredClone(q)
  other.steps[i].owner=owner
  assert.throws(()=>plan(other,roster()),owner)
 }
 for(const change of [p=>p[5].pair=null,p=>p[6].manager='综合/开发',p=>p.push({...p[5]}),p=>p.splice(6,1)]){
  const people=roster()
  change(people)
  assert.throws(()=>plan(q,people),String(change))
 }
})

test('质检不能验收其他配对的开发步骤，参与人、直属或配对变更使旧步骤绑定失效',()=>{
 const q=request(),people=roster()
 people.push(member('开发/另一项','实现与自测','质检/另一项'),member('质检/另一项','独立复核与复检','开发/另一项'))
 const devBinding=p=>inspect(q,[],p).steps[0].binding
 const first=devBinding(people)
 assert.match(first,/^[0-9a-f]{64}$/)
 assert.equal(devBinding([...people].reverse()),first)
 for(const label of ['开发/样例','综合/开发','质检/样例']){
  const next=structuredClone(people)
  const p=next.find(x=>x.project+'/'+x.name===label)
  p.source=sha('rebound:'+label)
  assert.notEqual(devBinding(next),first,label)
  p.source=null
  assert.throws(()=>devBinding(next),label)
 }
 q.steps[1].owner='质检/另一项'
 assert.throws(()=>plan(q,people))
})

test('缺独立调度主管或临时岗越权则阻断，直答无需查名册',()=>{
 const q=request()
 assert.throws(()=>plan(q,roster().filter(x=>x.project!=='调度'&&x.name!=='调度')))
 assert.equal(inspect({...q,simple:true,steps:[],complex:false},[],[]).route,'直答')
 q.steps=[step('prep','调度/纸舟','执行')]
 const people=roster()
 assert.equal(inspect(q,[],people).steps[0].manager,'综合/调度')
 assert.throws(()=>plan({...q,complex:false},people))
 for(const changes of [{group:'综合'},{nonBusiness:false},{manager:'综合/开发'},{duty:'新增成员'}]){
  const next=structuredClone(people)
  Object.assign(next.find(x=>x.name==='纸舟'),changes)
  assert.throws(()=>plan(q,next),JSON.stringify(changes))
 }
})

test('固定岗反向与单边越岗在预演、直办、回执重放和闭单均拒绝',()=>{
 const events=[...verified('dev'),...verified('qa'),event('all','accepted')]
 for(const ids of [[0],[1],[0,1]]){
  const q=request()
  for(const i of ids)q.steps[i].role=i?'执行':'验证'
  for(let n=0;n<=events.length;n++)assert.throws(()=>plan(q,roster(),events.slice(0,n)),/角色/)
  const only={...q.steps[ids[0]],after:[]}
  assert.throws(()=>plan({...q,complex:false,steps:[only]},roster()),/角色/)
  assert.throws(()=>plan({...q,designated:only.owner},roster()),/角色/)
 }
})

test('多级中转与合流核开发质检配对，不误拒无关并行分支',()=>{
 const people=roster()
 people.push(member('开发/乙','专项实现','质检/乙'),member('质检/乙','独立复核','开发/乙'))
 const q=request(),[dev,qa]=q.steps
 const other=step('second','开发/乙','执行'),verify=step('verify','质检/乙','验证',['second'])
 const relay=step('relay','调度/纸舟','执行',['dev'])
 const relay2=step('relay2','调度/纸舟核验','验证',['relay'])
 qa.after=['relay2']
 q.steps=[verify,qa,dev,other,relay2,relay]
 assert.deepEqual(inspect(q,[],people).ready,['dev','second'])
 const events=['dev','relay','relay2','qa','second','verify'].flatMap(verified)
 events.push(event('all','accepted'))
 assert.equal(inspect(q,events,people).closed,true)
 for(const via of [qa,relay,relay2]){
  const was=via.after
  for(const after of [['second'],[...was,'second']]){
   via.after=after
   for(const log of [[],events])assert.throws(()=>plan(q,people,log),/同名独立配对/)
  }
  via.after=was
 }
})

test('独立主管与既有综合内主管按职责、直属与绑定核实，错岗或双主管不回退',()=>{
 const local=roster()
 for(const name of ['开发','质检','测试']){
  const lead=local.find(p=>p.name===name)
  Object.assign(lead,member(name+'/'+name),{manager:'综合/综合'})
  for(const p of local)if(p.manager==='综合/'+name)p.manager=name+'/'+name
 }
 local.push({...member('杂活/杂活'),manager:'综合/综合',group:null})
 for(const people of [roster(),local]){
  for(const office of ['开发','质检','测试',...(people===local?['杂活']:[])]){
   const q={...request(),requester:office}
   assert.equal(inspect(q,[],people).requester,office)
   for(const mod of [{duty:'临时执行'},{manager:'综合/调度'},{source:null},{nonBusiness:true}]){
    const copy=structuredClone(people)
    Object.assign(copy.find(p=>p.name===office),mod)
    assert.throws(()=>plan(q,copy),office)
   }
  }
 }
 const q={...request(),requester:'测试'}
 const two=[...roster(),member('测试/测试')]
 assert.throws(()=>plan(q,two),/不唯一/)
 const bad=roster()
 bad.find(p=>p.name==='调度').duty='临时执行'
 assert.throws(()=>plan(q,bad),/职责/)
})

// 每次开新进程，只有身份来源是合成数据。台账读写、版本、摘要和独占锁走实际模块。
test('本地私有台账预演不写，换任、中断和外改阻断，恢复后显式重试只登记一次',t=>{
 const box=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'plan-ledger-')))
 t.after(()=>fs.rmSync(box,{recursive:true,force:true}))
 const input=path.join(box,'input.json'),memo=path.join(box,'event.json'),q=request()
 fs.writeFileSync(input,JSON.stringify(q))
 fs.writeFileSync(memo,JSON.stringify(event('dev','submitted')))
 const src=new URL('../../scripts/transfer/coordination-ledger.mjs',import.meta.url)
 const child=`
  import {registerHooks} from 'node:module'
  import os from 'node:os'
  import path from 'node:path'
  import assert from 'node:assert/strict'
  const {box,args,actor,people}=JSON.parse(process.argv[1])
  assert.equal(os.homedir(),box)
  const input={people,target:people.find(x=>x.project==='综合'&&x.name===actor),authority:'test'}
  registerHooks({load(url,ctx,next){
   if(url===new URL('./offline-codex.mjs',${JSON.stringify(src.href)}).href)return {
    format:'module',shortCircuit:true,source:'export function participants(){return '+JSON.stringify(input)+'}'
   }
   return next(url,ctx)
  }})
  const {coordinateLocal}=await import(${JSON.stringify(src.href)})
  const {defaults}=await import(${JSON.stringify(new URL('../engine/roots.mjs',src).href)})
  const center=defaults(box).center
  assert.ok(center.startsWith(box+path.sep))
  process.stdout.write(JSON.stringify({center,...coordinateLocal(args)}))
 `
 function run(args,{actor='调度',people=roster(),failure}={}){
  const r=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',child,JSON.stringify({args,actor,people,box})],
   {encoding:'utf8',cwd:box,env:{HOME:box,USERPROFILE:box,LOCALAPPDATA:box,APPDATA:box,CODEX_HOME:path.join(box,'.codex'),SystemRoot:process.env.SystemRoot}})
  if(failure){
   assert.equal(r.status,1,r.stdout)
   assert.match(r.stderr,failure)
   return
  }
  assert.equal(r.status,0,r.stderr)
  return JSON.parse(r.stdout)
 }
 const draft=['--file',input],resume=['--resume',q.order],add=[...resume,'--event',memo]
 const commit=(args,preview)=>[...args,'--apply','--expect',preview.token]
 const first=run(draft),file=path.join(first.center,'state','coordination',q.order+'.json')
 assert.equal(fs.existsSync(file),false)
 run(commit(draft,first),{actor:'综合',failure:/仅调度/})
 const changed=roster()
 changed[5].source=sha('new-session')
 run(commit(draft,first),{people:changed,failure:/重新核实/})
 assert.equal(fs.existsSync(file),false)
 assert.equal(run(commit(draft,first)).changed,true)
 const before=fs.readFileSync(file),next=run(add)
 assert.deepEqual(fs.readFileSync(file),before)
 assert.equal(run(resume,{actor:'综合'}).eventCount,0)
 run(resume,{actor:'测试',failure:/不属于/})
 run(resume,{people:changed,failure:/保留原单/})
 const lock=path.join(first.center,'state','locks','coordination.lock')
 assert.equal(withLock({center:first.center},'coordination',()=>{
  const held=fs.readFileSync(lock)
  run(commit(add,next),{failure:/写入方/})
  assert.deepEqual(fs.readFileSync(lock),held)
  assert.deepEqual(fs.readFileSync(file),before)
  return true
 }),true)
 const applied=run(commit(add,next))
 assert.equal(applied.changed,true)
 assert.equal(applied.eventCount,1)
 const after=fs.readFileSync(file)
 assert.equal(run(commit(add,next)).changed,false)
 assert.deepEqual(statuses(run(resume)),['已回报待验收','等待依赖'])
 assert.deepEqual(fs.readFileSync(file),after)
 const other=JSON.parse(after)
 other.body.events=[]
 fs.writeFileSync(file,JSON.stringify(other))
 run(commit(add,next),{failure:/台账版本待核/})
 assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(other))
})
