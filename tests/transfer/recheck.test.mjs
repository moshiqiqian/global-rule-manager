import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {seal} from '../../scripts/transfer/snapshot.mjs'
import {restore} from '../../scripts/transfer/restore.mjs'
import * as d from '../../scripts/transfer/dispatch.mjs'
import {audit,tasks} from '../../scripts/automation/tasks.mjs'
const row=(project,name,id)=>({project,name,id,path:'C:\\old\\'+project,workspace:'repo::C:\\old\\'+project,projectId:'repo:repo',manager:project==='综合'?'综合/综合':'综合/'+project,key:id.padEnd(20,'0')})
const live=[row('综合','综合','c'),row('综合','测试','d'),row('测试','样例','a')]
for(const x of live){x.path=path.resolve('sample',x.project);x.workspace='repo::'+x.path}
const sample=n=>seal({sessions:['old1','old2'].slice(0,n).map((id,i)=>({...row('测试','专项'+i,id),key:String(i).repeat(20)}))},{'advice/测试/测试规则.md':Buffer.from('目录 C:\\old\\测试 会话 old1 地址 orca_session_id:old1，保留 old10demo')})
function fixture(t){
 const user=fs.mkdtempSync(path.join(os.tmpdir(),'recheck-')),root=path.join(user,'projects'),dir=path.join(user,'Desktop/注意事项/全局规则管理')
 t.after(()=>fs.rmSync(user,{recursive:true,force:true}))
 let i=0
 const opts={user,root,apply:true,adapter:{workspace:(p,d)=>'repo::'+d,launch:()=> 'fresh'+(++i),rename(){}}}
 return {opts,dir,rule:path.join(dir,'外置记忆/测试/测试规则.md')}
}
test('R1 控制引用重绑且不替换正文子串',t=>{
 const {opts,rule}=fixture(t);restore(sample(1),opts)
 const text=fs.readFileSync(rule,'utf8')
 assert.ok(text.includes(path.join(opts.root,'测试'))&&text.includes('fresh1')&&text.includes('old10demo')&&!text.includes('orca_session_id:old1'))
})
test('R2 预演和应用同报共享冲突',t=>{
 const {opts,rule}=fixture(t);restore(sample(1),opts);fs.writeFileSync(rule,'manual')
 for(const apply of [false,true])assert.deepEqual(restore(sample(1),{...opts,apply}).conflicts,[rule])
 assert.equal(fs.readFileSync(rule,'utf8'),'manual')
})
test('R3 缩编撤销旧地址',t=>{
 const {opts,dir}=fixture(t);restore(sample(2),opts);restore(sample(1),opts)
 for(const f of ['management/派单入口.md','state/transfer/bindings.json','management/从对话派单表.md','management/主从对话.md'])
  assert.ok(!fs.readFileSync(path.join(dir,f),'utf8').includes('fresh2'))
})
const dailyFixture=desk=>{
 const cwd=path.join(desk,'工作积累/工作记录自动更新')
 return {name:tasks.daily[0],time:'22:00',cwd,exe:process.execPath,args:'"'+path.join(cwd,'run.mjs')+'" daily',state:'Ready',timezone:'Asia/Shanghai',daily:true}
}
test('T1 实际计划与清单一致才放行',()=>{
 const name=tasks.daily[0],r=dailyFixture(os.tmpdir())
 const run=(row,time)=>audit([row],'| '+name+' | 每天 '+time+' |',os.tmpdir())[0].issues
 assert.deepEqual(run(r,'22:00'),[])
 for(const x of [{timezone:'UTC'},{args:'other-run.mjs daily'},{time:'21:00'}])assert.ok(run({...r,...x},'22:00').length)
})
test('D1 空机无表安全提示',t=>{
 const {dir}=fixture(t)
 assert.doesNotThrow(()=>d.readRows(dir))
 assert.match(d.trainingPlan([], 'd','v1')[0].action,/待/)
})
test('D2 送达不能当验收',()=>{
 const rows=d.reconcile(live)
 d.record(rows,'d','a','v1','已送达待复述','sent1')
 assert.throws(()=>d.record(rows,'d','a','v1','已通过','sent1'))
})
test('D3 旧身份撤销、主管冲突',()=>{
 const prior=d.reconcile(live)
 const rows=d.reconcile([...live.slice(0,2),{...live[2],id:'fresh'}],prior)
 assert.ok(!rows.find(x=>x.id==='a')?.active)
 assert.ok(!d.reconcile([...live,{...live[1],name:'开发'}]).find(x=>x.id==='a').verified)
})
test('D4 写入失败不改权威数据',t=>{
 const {dir}=fixture(t),base=path.join(dir,'management/从对话派单表')
 // Never exercise a legacy writer without an injectable sandbox.
 assert.ok(d.transactional)
 d.update(null,live,dir)
 const before=fs.readFileSync(base+'.json','utf8')
 fs.mkdirSync(base+'.md.tmp')
 assert.throws(()=>d.update(rows=>d.record(rows,'d','a','v1','已送达待复述','sent'),live,dir))
 assert.equal(fs.readFileSync(base+'.json','utf8'),before)
 fs.rmdirSync(base+'.md.tmp')
 d.update(null,live,dir)
 assert.throws(()=>d.update(()=>d.update(null,live,dir),live,dir))
})
test('D1 空机十八个身份、十七条关系，所有入口按同一证据变化',t=>{
 const {dir,opts}=fixture(t)
 const roles=['综合','开发','质检','测试'].map(n=>['综合',n])
 for(const p of ['开发','质检'])for(let i=1;i<=6;i++)roles.push([p,'专项'+i])
 roles.push(['测试','复核'],['杂活','杂活'])
 const sessions=roles.map(([p,n],i)=>({...row(p,n,'old'+i),manager:['综合','杂活'].includes(p)?'综合/综合':'综合/'+p,key:i.toString(16).padStart(20,'0')}))
 const s=seal({sessions},{})
 const result=restore(s,opts)
 assert.deepEqual(result.training,{total:17,verified:17,ready:0})
 const rows=d.readRows(dir),current=Object.values(JSON.parse(fs.readFileSync(path.join(dir,'state/transfer/bindings.json'))))
 const members=[...rows,{...current.find(x=>x.name==='综合'),key:'root',workspace:rows[0].managerWorkspace,projectId:rows[0].projectId,path:path.join(opts.root,'综合')}]
 members.at(-1).key=rows[0].managerKey
 const a=rows.find(x=>x.project==='测试')
 function apply(fn){d.update(fn,members,dir)}
 function views(has){
  for(const name of ['派单入口','主从对话','从对话派单表']){
   assert.equal(fs.readFileSync(path.join(dir,'management',name+'.md'),'utf8').includes(a.address),has)
  }
 }
 views(false)
 apply(list=>{
  d.record(list,a.managerId,a.id,'v1','已送达待复述','delivered')
  d.record(list,a.managerId,a.id,'v1','已通过',{...a,version:'v1',delivery:'delivered',reply:'reply',approval:'checked',verdict:'通过'})
 })
 views(true)
 apply(list=>d.trainingPlan(list,a.managerId,'v2'))
 views(false)
 assert.equal(d.lookup(d.readRows(dir),a.manager,a.name).dispatchable,false)
})
test('T1 八项计划与运行依据、模拟执行防重、服务器禁止本机执行',async t=>{
 const {opts:{user}}=fixture(t)
 const {schedule,manage}=await import('../../scripts/automation/tasks.mjs')
 const local=audit([dailyFixture(user)],'| '+tasks.daily[0]+' | 每天 22:00 |',user)
 const list=schedule(local)
 assert.equal(list.length,8);assert.equal(list[0].time,'22:00')
 assert.ok(list.every(r=>r.host&&r.source&&r.timezone&&r.basis))
 assert.ok(list.slice(4).every(r=>r.state==='待核'))
 let runs=0
 const mock=()=>{runs++;local[0].state='Running'}
 for(const id of ['compact','slim','biweekly','briefing'])assert.throws(()=>manage(id,'run',true,()=>local,mock,user))
 assert.throws(()=>manage('daily','run',false,()=>local,mock,user))
 manage('daily','run',true,()=>local,mock,user)
 assert.throws(()=>manage('daily','run',true,()=>local,mock,user))
 assert.equal(runs,1)
})
test('T1 不带旧管理权，重建候选，缺少扩展日历仍沿用内置',async t=>{
 const {dependencies}=await import('../../scripts/automation/dependencies.mjs')
 const {dir,opts}=fixture(t)
 fs.mkdirSync(path.join(dir,'global'),{recursive:true})
 fs.writeFileSync(path.join(dir,'global/routes.json'),JSON.stringify({common:['G01'],quote:['Q01']}))
 const dep=dependencies(dir,false)
 assert.deepEqual(dep.routes.quote,[])
 assert.match(dep.calendar,/内置/)
 fs.unlinkSync(path.join(dir,'global/routes.json'))
 const sessions=[{...live[0],key:'a'.repeat(20)}]
 const s=seal({sessions},{'tasks/dependencies.json':Buffer.from(JSON.stringify(dep))})
 restore(s,opts)
 assert.ok(fs.existsSync(path.join(dir,'global/routes.json')))
 assert.ok(!fs.existsSync(path.join(dir,'global/management.json')))
 const owner=JSON.parse(fs.readFileSync(path.join(dir,'state/transfer/management.pending.json')))
 assert.notEqual(owner.key,sessions[0].key)
 assert.equal(owner.daily,false)
})
