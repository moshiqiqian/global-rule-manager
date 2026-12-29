import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {restore} from '../../scripts/transfer/restore.mjs'
import {seal,work} from '../../scripts/transfer/snapshot.mjs'
import {paths} from '../../scripts/transfer/views.mjs'
import * as d from '../../scripts/transfer/dispatch.mjs'
import * as brief from '../../scripts/transfer/brief.mjs'
import {briefing} from '../../scripts/transfer/brief.mjs'
import {tasks,audit,manage,schedule} from '../../scripts/automation/tasks.mjs'
function lab(t){
 const user=fs.mkdtempSync(path.join(os.tmpdir(),'second-'))
 t.after(()=>fs.rmSync(user,{recursive:true,force:true}))
 const root=path.join(user,'projects'),dir=path.join(user,'Desktop/注意事项/全局规则管理')
 let n=0
 const opts={user,root,apply:true,adapter:{workspace:(p,f)=>p+'::'+f,launch:()=> 'new'+(++n),rename(){}}}
 return {opts,dir,user}
}
function row(project,name,id){
 const p=path.resolve('sample',project)
 return {project,name,id,path:p,projectId:'repo:'+project,workspace:project+'::'+p,key:id.padStart(20,'0'),manager:'综合/'+(project==='综合'?'综合':project)}
}
const live=[row('综合','综合','c'),row('综合','测试','d'),row('测试','样例','a')]
const sessions=[{...row('测试','样例','old1'),path:'C:\\old\\测试',key:'a'.repeat(20)}]
const sample=text=>seal({sessions},{'advice/测试/测试规则.md':Buffer.from(text),'advice/测试/引用文章/原文.md':Buffer.from(text)})
test('R1 Windows 标点、大小写、未识别地址与稳定键',t=>{
 const {opts,dir}=lab(t)
 const text='目录 C:\\old\\测试, C:\\OLD\\测试\\a，old10demo C:\\old\\测试区 ORCA_SESSION_ID:ghost orca_session_id:'+sessions[0].key+' orca_session_id:old1'
 const r=restore(sample(text),opts)
 const read=f=>fs.readFileSync(path.join(dir,'外置记忆/测试',f),'utf8')
 const result=read('测试规则.md')
 assert.ok(result.startsWith(('目录 '+path.join(opts.root,'测试')+', '+path.join(opts.root,'测试')+'\\a，')),result)
 assert.ok(result.includes('old10demo C:\\old\\测试区'))
 assert.deepEqual(result.match(/orca_session_id:[\w-]+/ig),['orca_session_id:new1'])
 assert.match(r.pending.join(' '),/派单地址/)
 assert.ok(read('引用文章/原文.md').startsWith('目录 C:\\old\\测试,'))
 assert.doesNotMatch(read('引用文章/原文.md'),/orca_session_id:/i)
})
for(const i of [0,1,2])test('R2 D1 视图 '+i+' 保留区块外工单并停用地址',t=>{
 const {opts,dir}=lab(t),s=sample('ok')
 restore(s,opts)
 const f=paths(dir).files[i],note='人工备注 联系 orca_session_id:old2 请保留这个工单信息'
 fs.appendFileSync(f,'\n'+note+'\n')
 const before=fs.readFileSync(f,'utf8')
 restore(s,{...opts,apply:false})
 assert.equal(fs.readFileSync(f,'utf8'),before)
 let rejected=false
 try{d.readRows(dir)}catch{rejected=true}
 for(let j=0;j<2;j++){
  restore(s,opts)
  const after=fs.readFileSync(f,'utf8')
  assert.match(after,/人工备注 联系 .* 请保留这个工单信息/)
  assert.doesNotMatch(after,/orca_session_id:old2/i)
  assert.equal(after.split('人工备注').length,2)
  assert.equal(rejected,true)
  assert.equal(d.readRows(dir).length,1)
 }
})
test('D4 四处暂存阻塞、四处替换故障和嵌套写锁',t=>{
 const {dir}=lab(t),p=paths(dir),write=()=>d.update(null,live,dir)
 write()
 fs.appendFileSync(p.files[1],'\n人工备注\n')
 const read=()=>p.files.map(f=>fs.readFileSync(f,'utf8')),before=read()
 for(const file of p.files){
  fs.mkdirSync(file+'.tmp')
  assert.throws(write)
  fs.rmdirSync(file+'.tmp')
  assert.deepEqual(read(),before)
  const rename=fs.renameSync
  try{
   fs.renameSync=(src,dst)=>{if(dst===file)throw Error('injected');return rename(src,dst)}
   assert.throws(write,/injected/)
  }finally{fs.renameSync=rename}
  assert.deepEqual(read(),before)
 }
 assert.throws(()=>d.update(write,live,dir))
 write()
 assert.match(read()[1],/人工备注/)
})
const deliver=rows=>d.record(rows,'d','a','v1','已送达待复述','sent1')
const review=(rows,n=1)=>d.record(rows,'d','a','v'+n,'已通过',{...rows.find(x=>x.id==='a'),version:'v'+n,delivery:'sent'+n,reply:'reply'+n,approval:'ok'+n,verdict:'通过'})
test('D2 待复述跨版后核实原回执再补训，期间不放行',t=>{
 const {dir}=lab(t),sent=[]
 const send=(id,text)=>sent.push(text)
 briefing({rows:live,from:'d',target:'a',dir,version:'v1',send})
 const rows=d.reconcile(live)
 deliver(rows)
 const plan=d.trainingPlan(rows,'d','v2')
 assert.throws(()=>d.record(rows,'d','a','v2','已送达待复述','sent2'))
 assert.match(plan[0].action,/原|复述/)
 assert.throws(()=>brief.deliveryPlan(rows[1],'d','v2',{更新:'不得沿用旧权限'}))
 assert.throws(()=>review(rows,2))
 review(rows)
 assert.throws(()=>brief.deliveryPlan(rows[1],'d','v2'))
 assert.equal(brief.deliveryPlan(rows[1],'d','v2',{更新:'不得沿用旧权限'}).onlyChanges,true)
 assert.equal(d.lookup(rows,'d','样例').dispatchable,false)
 assert.equal(d.trainingPlan(rows,'d','v2')[0].action,'仅补变化')
 assert.throws(()=>d.trainingPlan(rows,'d','v1'))
 const change={更新:'不得沿用旧权限'}
 const options=brief.deliveryPlan(rows[1],'d','v2',change)
 for(let i=0;i<2;i++)briefing({rows:live,from:'d',target:'a',dir,version:'v2',change,send,...options})
 assert.equal(sent.length,2)
 assert.ok(sent[1].includes('不得沿用旧权限')&&!sent[1].includes('岗位　'))
 d.record(rows,'d','a','v2','已送达待复述','sent2')
 review(rows,2)
 assert.equal(d.lookup(rows,'d','样例').dispatchable,true)
})
test('D3 同号同工作区换稳定身份，全量交代且旧证据不可复用',t=>{
 const {dir}=lab(t),rows=d.reconcile(live)
 deliver(rows);review(rows)
 const run=rows=>briefing({rows,from:'d',target:'a',dir,version:'v1',send:()=>{}})
 run(live)
 const next=live.map(x=>x.id==='a'?{...x,key:'b'.repeat(20)}:x)
 const fresh=d.reconcile(next,rows)
 assert.equal(run(next).state,'initial')
 assert.equal(brief.deliveryPlan(fresh[1],'d','v1').onlyChanges,false)
 assert.match(d.trainingPlan(fresh,'d','v1')[0].action,/首次/)
 assert.equal(d.lookup(fresh,'d','样例').dispatchable,false)
 assert.throws(()=>deliver(fresh))
 d.record(fresh,'d','a','v1','已送达待复述','new-proof')
 d.record(fresh,'d','a','v1','已通过',{...fresh[1],version:'v1',delivery:'new-proof',reply:'new-reply',approval:'new-ok',verdict:'通过'})
 assert.equal(d.lookup(fresh,'d','样例').dispatchable,true)
})
function fixture(t){
 const {user}=lab(t),cwd=path.join(user,work)
 const entry=path.join(cwd,'run.mjs'),name=tasks.daily[0]
 const row={name,timezone:'Asia/Shanghai',time:'22:00',state:'Ready',args:'"'+entry+'" daily',cwd,daily:true,last:'2026-01-01T22:00:00',exe:process.execPath}
 const read=(patch={})=>audit([{...row,...patch}],'| '+name+' | 每天 22:00 |',user)
 return {user,row,read}
}
test('T1 错目录、额外参数与缺失时区不得执行',t=>{
 const {user,row,read}=fixture(t)
 assert.deepEqual(read()[0].issues,[])
 for(const patch of [{args:'C:/other/run.mjs daily'},{args:row.args+' extra'},{timezone:undefined},{cwd:user},{exe:'wrong.exe'}]){
  const list=read(patch)
  assert.ok(list[0].issues.length,JSON.stringify(patch))
  let count=0
  assert.throws(()=>manage('daily','run',true,()=>list,()=>count++,user))
  assert.equal(count,0)
 }
})
test('T1 Ready 连续与并发请求互斥，完成后允许新请求',t=>{
 const {user,row,read}=fixture(t)
 let calls=0
 const run=()=>manage('daily','run',true,()=>read(),()=>{calls++;if(calls===1)assert.throws(run)},user)
 run()
 assert.throws(run)
 assert.equal(calls,1)
 row.last='2026-01-02T22:00:00'
 assert.throws(run)
 assert.throws(()=>manage('daily','run',true,()=>read(),()=>calls++,path.join(user,'工作区与记忆管家')))
 assert.throws(()=>manage('daily','run',true,()=>read(),()=>calls++,path.join(user,'独立模拟根')))
 assert.equal(calls,1)
 row.last=new Date().toISOString()
 run()
 assert.equal(calls,2)
})
test('T1 八项状态透传与缺口提示',t=>{
 const {read}=fixture(t)
 const evidence=Object.fromEntries(schedule(read()).slice(4).map(({id,time,host,timezone,source})=>[id,{time,host,timezone,source,checked:new Date().toISOString(),state:'Ready',last:'2025-01-01T00:00:00Z',next:new Date(Date.now()+86400000).toISOString(),exit:0}]))
 assert.equal(schedule(read(),{slim:{checked:'2025-01-01',last:'2099-01-01',next:'2000-01-01',state:'Ready'}}).find(x=>x.id==='slim').state,'待核')
 const list=schedule(read(),evidence)
 assert.equal(list.length,8)
 assert.ok(list.slice(4).every(x=>x.last&&x.next&&x.exit===0))
 assert.equal(schedule(read(),{slim:{...evidence.slim,timezone:'wrong'}}).find(x=>x.id==='slim').state,'待核')
 assert.ok(schedule(read()).every(x=>x.issues.some(i=>/末次|下次|运行端/.test(i))))
})

test('R1 普通路径不重绑',t=>{
 const {opts,dir}=lab(t),text='old1.md D:\\data\\old1.txt docs/old1/test'
 restore(sample(text),opts)
 assert.equal(fs.readFileSync(path.join(dir,'外置记忆/测试/测试规则.md'),'utf8'),text)
})
for(const index of [0,1,2])test('D4 第2次替换前追加外改至第'+(index+1)+'份',t=>{
 const {dir}=lab(t),p=paths(dir)
 d.update(null,live,dir)
 const rename=fs.renameSync,before=p.files.map(f=>fs.readFileSync(f,'utf8'))
 const manual='\nmanual 手工工单\n'
 let calls=0,expected
 fs.renameSync=(a,b)=>{
  if(p.files.includes(b)&&++calls===2){
   assert.equal(b,p.files[1])
   expected=fs.readFileSync(p.files[index],'utf8')+manual
   fs.appendFileSync(p.files[index],manual)
   throw Error('busy')
  }
  return rename(a,b)
 }
 try{assert.throws(()=>d.update(null,live.slice(0,2),dir))}finally{fs.renameSync=rename}
 assert.ok(expected)
 const after=p.files.map(f=>fs.readFileSync(f,'utf8'))
 console.log('D4',index+1,'preserved',after[index]===expected,'other files unchanged',after.every((s,i)=>i===index||s===before[i]))
 assert.deepEqual(after,before.map((s,i)=>i===index?expected:s))
 assert.throws(()=>d.readRows(dir))
})
test('D2 不合格复述有凭据后补训，再验收',()=>{
 const rows=d.reconcile(live),r=rows.find(x=>x.id==='a')
 deliver(rows)
 const fail={...r,delivery:'sent1',reply:'failed',approval:'rejected',verdict:'未通过'}
 assert.throws(()=>d.record(rows,'d','a','v1','待补训','no'))
 d.record(rows,'d','a','v1','待补训',fail)
 assert.equal(d.ready(r),false)
 assert.throws(()=>brief.deliveryPlan(r,'d','v1'))
 assert.equal(brief.deliveryPlan(r,'d','v1',{限制:'新补充'}).onlyChanges,true)
 d.record(rows,'d','a','v1','已送达待复述','retry')
 d.record(rows,'d','a','v1','已通过',{...r,delivery:'retry',reply:'passed',approval:'checked',verdict:'通过'})
 assert.ok(d.ready(r))
})
test('T1 空历史后补录旧记录不得再次启动',t=>{
 const {user,row,read}=fixture(t)
 row.last=null
 let calls=0
 const run=()=>manage('daily','run',true,read,()=>calls++,user)
 run();row.last='2020-01-01'
 assert.throws(run)
 assert.equal(calls,1)
})

import {syncGroupIndex} from '../../scripts/reports/group-index.mjs'
import {set} from '../../scripts/engine/core.mjs'
for(const schema of [1,2])for(const ticket of [false,true]){
 test('teams-end 前 schema'+schema+(ticket?' 旧号工单':' 普通批注'),t=>{
  const {opts,dir,user}=lab(t),s=sample('ok')
  restore(s,opts)
  const p=paths(dir),file=p.files[2],read=()=>fs.readFileSync(file,'utf8')
  const ctx={center:dir,self:false,project:opts.root,desktop:path.join(user,'Desktop'),codex:path.join(user,'.codex')}
  set(ctx,'global/session-groups.json',{schema:1,groups:[]})
  if(schema===1)set(ctx,'management/从对话派单表.json',{schema,rows:d.readRows(dir)})
  syncGroupIndex(ctx)
  const marker='<!-- teams-end -->',note=ticket?'人工工单 A orca_session_id:old2 请保留原文':'普通批注 B 请保留原文'
  assert.equal(read().split(marker).length,2)
  fs.writeFileSync(file,read().replace(marker,note+'\n'+marker))
  assert.ok(read().includes(note+'\n'+marker))
  const verify=step=>{
   const page=read(),text=ticket?note.replace('orca_session_id:old2','【地址停用，待核】'):note
   console.log('index',schema,ticket,step,'copies',page.split(text).length-1,'old',page.includes('orca_session_id:old2'))
   assert.equal(page.split(text).length,2)
   assert.doesNotMatch(page,/orca_session_id:old2/i)
   assert.ok(!d.readRows(dir).some(r=>r.address==='orca_session_id:old2'||r.id==='old2'))
  }
  if(schema===2&&ticket){
   const before=read()
   restore(s,{...opts,apply:false})
   assert.equal(read(),before)
   restore(s,opts)
   verify('restore')
   assert.ok(read().indexOf('人工工单 A')<read().indexOf(marker))
  }
  for(const step of ['sync1','sync2']){syncGroupIndex(ctx);verify(step)}
 })
}
