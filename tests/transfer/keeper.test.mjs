import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {active,seal,verify,ledger,safe} from '../../scripts/transfer/snapshot.mjs'
import {restore,context} from '../../scripts/transfer/restore.mjs'
import {cloud} from '../../scripts/transfer/cloud.mjs'
import {audit,note,tasks} from '../../scripts/automation/tasks.mjs'

const projects=['开发','质检','报价','飞书','执行']
const trees=projects.map(p=>({displayName:p,id:p,projectId:'repo:'+p,path:path.resolve('old',p)}))
const rows=projects.map((p,i)=>({workspaceId:p,name:'报价插件',thread:'sample'+i,id:'old'+i}))
const sessions=active([...rows,{...rows[0],deleted:true},{...rows[0],name:'历史'}],trees)
const text=Buffer.from('人工备注\n| 工作记录-每日21点更新 | 每天 21:00 |\n历史\n')
const data=seal({sessions},{
 'tasks/T01.md':text,
 'advice/开发与质检/引用文章/test.md':Buffer.from('![图](a.png)'),
 'advice/开发与质检/引用文章/a.png':Buffer.from([1,2,3]),
 ...Object.fromEntries(sessions.map(r=>['sessions/'+r.key+'/memory.md',Buffer.from(r.project)]))
})
function mock(t){
 const user=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-'))
 t.after(()=>fs.rmSync(user,{recursive:true,force:true}))
 let count=0
 const root=path.join(user,'projects')
 const adapter={workspace:(p,d)=>p+'::'+d,launch:()=> 'new'+(++count),rename:()=>{}}
 return {user,root,adapter,apply:true,count:()=>count}
}
test('空机、同名隔离、再运行、附件及人工差异',t=>{
 assert.equal(sessions.length,2)
 const opts=mock(t)
 restore(data,{...opts,apply:false});assert.equal(opts.count(),0)
 restore(data,opts);restore(data,opts);assert.equal(opts.count(),2)
 for(const [i,r] of sessions.entries()){
  const c=context(opts.user,'new'+(i+1),path.join(opts.root,r.project))
  assert.equal(fs.readFileSync(c.files[0],'utf8'),r.project)
  assert.deepEqual(fs.readFileSync(path.join(c.groups[0],'引用文章/a.png')),Buffer.from([1,2,3]))
 }
 assert.throws(()=>context(opts.user,'new1',path.join(opts.root,'质检')))
 const file=path.join(opts.user,'Desktop',ledger)
 const mirror=path.join(opts.user,'Desktop/本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 assert.equal(fs.statSync(file,{bigint:true}).ino,fs.statSync(mirror,{bigint:true}).ino)
 assert.deepEqual(restore(data,{...opts,apply:false}).conflicts,[])
 const row=audit([{name:tasks.daily[0],time:'21:00',args:'"'+path.join(opts.user,'工作积累/工作记录自动更新/run.mjs')+'" daily',cwd:path.join(opts.user,'工作积累/工作记录自动更新'),exe:process.execPath,timezone:'Asia/Shanghai',daily:true,state:'Ready'}],text.toString(),opts.user)[0]
 note(file,row,'sync');note(file,row,'sync')
 const after=fs.readFileSync(file,'utf8')
 assert.ok(after.startsWith(text.toString()))
 assert.equal(fs.readFileSync(mirror,'utf8'),after)
 for(const apply of [false,true]){
  assert.ok(restore(data,{...opts,apply}).conflicts.includes(file))
  assert.equal(fs.readFileSync(mirror,'utf8'),after)
 }
 assert.equal(after.split('sync').length,2)
 assert.ok(restore(data,opts).conflicts.includes(file))
 assert.equal(fs.readFileSync(file,'utf8'),after)
})
test('中断后不重建，按已核验编号恢复',t=>{
 const opts=mock(t)
 const launch=opts.adapter.launch
 opts.adapter.launch=()=>{throw Error('lost')}
 assert.throws(()=>restore(data,opts))
 opts.adapter.launch=launch
 assert.throws(()=>restore(data,opts))
 restore(data,{...opts,recover:{'开发/报价插件':'resumed'}})
 assert.equal(opts.count(),1)
})
test('拒绝敏感材料、越界路径和损坏快照',()=>{
 for(const n of ['../test','tasks/auth.json','advice/报价/规则.md','advice/测试/../x.md'])assert.throws(()=>safe(n,text))
 assert.throws(()=>safe('tasks/T01.md',Buffer.from('password=example12345')))
 assert.throws(()=>verify({...data,sha256:'wrong'}))
})
function apiFixture(overrides={}){
 const files=new Map()
 let info={description:'Workspace Memory Keeper private snapshots v1',private:true,owner:{id:1},visibility:'private',full_name:'sample/workspace-memory-backup',permissions:{push:true,pull:true},...overrides}
 const api=(route,b)=>{
  if(route==='user')return {login:'sample',id:1}
  if(!route.includes('/contents'))return info
  if(b){files.set(route,{type:'file',encoding:'base64',content:b.content});return {commit:{sha:'example'}}}
  if(route.endsWith('/snapshots'))return [...files.keys()].map(n=>({name:n.split('/').pop()}))
  return files.get(route)
 }
 return {api,files}
}
test('隔离私库上传、回读、历史与空机恢复',t=>{
 const {api,files}=apiFixture(),c=cloud('sample',api)
 const old=c.put(data)
 c.put(seal({sessions,time:'2099-01-01T00:00:00.000Z'},{}))
 assert.equal(files.size,2);assert.notEqual(c.get().sha256,data.sha256)
 const s=c.get(old.name)
 assert.equal(s.sha256,data.sha256)
 const o=mock(t);restore(s,o);restore(s,o);assert.equal(o.count(),2)
 files.values().next().value.content='bad'
 assert.throws(()=>c.get(old.name))
})
test('错误账户、非专用、公有或只读仓库拒传',()=>{
 for(const o of [{private:false},{owner:{id:2}},{visibility:'public'},{description:'other'},{permissions:{pull:true}}]){
  const {api,files}=apiFixture(o)
  assert.throws(()=>cloud('sample',api).put(data));assert.equal(files.size,0)
 }
 assert.throws(()=>cloud('other',apiFixture().api).put(data))
})
