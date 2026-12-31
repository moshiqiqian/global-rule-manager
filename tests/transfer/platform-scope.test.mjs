import assert from 'node:assert/strict'
import test from 'node:test'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {sha} from '../../scripts/engine/roots.mjs'
import {verifiedScope,anchor,platformHint,under,platforms} from '../../scripts/engine/platform-scope.mjs'
import {initialize} from '../../scripts/transfer/platform-command.mjs'
import {transfer} from '../../scripts/transfer/platform-recovery.mjs'
import {recoveryInput} from '../../scripts/transfer/recovery-input.mjs'
import {readItem} from '../../scripts/memory/platform-read.mjs'
import {runScheduled,taskState} from '../../scripts/automation/platform-tasks.mjs'

const entry=fileURLToPath(new URL('../../scripts/keeper.mjs',import.meta.url))
const directory=p=>{fs.mkdirSync(p,{recursive:true});return p}
const save=(file,value)=>{directory(path.dirname(file));fs.writeFileSync(file,value,{flag:'wx'})}
function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'domain-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const manager=directory(path.join(base,'shared'))
 const open=(platform,alias='one')=>{
  const proof={manager,platform,session:'same',thread:'same',grant:'initial',instance:'main',project:'one',
   groups:[],workspace:directory(path.join(base,platform,alias)),sandbox:true}
  const ctx=verifiedScope(()=>proof)
  const first=initialize(ctx,{})
  assert.equal(fs.existsSync(anchor(ctx.scope).file),false)
  assert.equal(initialize(ctx,{apply:true,expect:first.token}).applied,1)
  assert.deepEqual(initialize(ctx,{}).create,[])
  return {ctx,proof,s:ctx.scope}
 }
 return {open,base,manager}
}
function batch(s,rel='sessions/成员/memory.md',value='isolated'){
 const dir=under(s.personal,'inbox/case')
 save(path.join(dir,rel),value)
 const data={schema:1,owner:s.owner,platform:s.platform,sandbox:true,items:[{rel,sha256:sha(value)}]}
 save(path.join(dir,'selection.json'),JSON.stringify(data))
 return {batch:'case'}
}
test('入口先核平台。父目录、来源声明和候选 ID 都不能当成实际身份',t=>{
 const {base}=fixture(t)
 const pending=platformHint('opencode',{OPENCODE_SESSION_ID:'sample'})
 assert.ok(pending.reason)
 assert.ok(platformHint('antigravity',{CODEX_THREAD_ID:'same'}).reason)
 const fail=path.join(base,'before.cjs')
 save(fail,[
  "const f=require('node:fs'),m=require('node:module')",
  "for(const n of ['lstatSync','existsSync','readFileSync','mkdirSync','openSync','readdirSync']){",
  " const old=f[n];f[n]=function(p,...a){if(typeof p==='string'&&p.includes('forbidden'))process.exit(77);return old.call(this,p,...a)}}",
  "m.syncBuiltinESMExports()"
 ].join('\n'))
 const root=path.join(base,'forbidden')
 for(const mark of ['','candidate']){
  const env={SystemRoot:process.env.SystemRoot,USERPROFILE:root,HOME:root,OPENCODE_SESSION_ID:mark}
  const run=(...a)=>spawnSync(process.execPath,['--no-warnings','--require',fail,entry,...a],{env,encoding:'utf8',cwd:base})
  for(const src of [root,root+'.zip']){
   const x=run('recover','--file',src,'--parent',root)
   assert.equal(x.status,1,x.stderr)
   assert.match(x.stderr,/待核/)
  }
  for(const p of platforms){
   const x=run('platform','status','--platform',p,'--workspace',root,'--manager',root)
   assert.equal(x.status,0,x.stderr)
   assert.equal(JSON.parse(x.stdout).identity,'pending')
   assert.equal(run('platform','init','--platform',p,'--sandbox',root).status,1)
  }
 }
 assert.equal(fs.existsSync(root),false)
})
test('旧资料发现跳过分域库，直接指定内部目录也在访问前停下',t=>{
 const {base}=fixture(t)
 const manager=path.join(base,'AI管家')
 save(path.join(base,'工作区/演示/手册.md'),'允许的工作区说明')
 const blocked=['自动任务/platforms','自动任务/common','全局规则管理/platforms','对话完整记录/codex',
  '迁移备份/codex','对话完整记录/opencode','对话完整记录/antigravity']
 for(const rel of blocked)save(path.join(manager,rel,'history/私有.md'),'不可选择')
 const {snapshot}=recoveryInput(base)
 assert.deepEqual(snapshot.body.materials.map(v=>v.file),['演示/手册.md'])
 for(const rel of blocked){
  assert.throws(()=>recoveryInput(path.join(manager,rel)),/分域资料/)
  assert.throws(()=>recoveryInput(path.join(manager,rel,'未核包.zip')),/分域资料/)
 }
})
test('三域同号、同名不复用身份。共用偏好，缺成员或换任停读',t=>{
 const {manager,open}=fixture(t)
 save(path.join(manager,'全局规则管理/global/AGENTS.md'),'common')
 const contexts=platforms.map(p=>open(p))
 assert.equal(new Set(contexts.map(x=>x.s.owner)).size,3)
 for(const {s} of contexts)save(under(s.personal,'memory.md'),s.platform)
 for(const {ctx,s,proof} of contexts){
  assert.equal(readItem(ctx,'memory').text,s.platform)
  assert.equal(readItem(ctx,'preference').text,'common')
  assert.throws(()=>readItem(ctx,'group:development'))
  assert.throws(()=>readItem(ctx,'external:note'))
  proof.grant='changed'
  assert.throws(()=>readItem(ctx,'memory'))
 }
})
test('共同索引只建一次。相同项目名与原生号在各工具及项目间隔离',t=>{
 const {open}=fixture(t)
 const list=platforms.map(p=>open(p))
 const {s,ctx,proof}=list[0]
 save(under(s.center,'全局规则/AGENTS.md'),'公共正文')
 for(const {s} of list)save(under(s.profile,'memory.md'),s.platform)
 for(const {s,ctx} of list){
  assert.equal(readItem(ctx,'memory').text,s.platform)
  assert.equal(readItem(ctx,'preference').text,'公共正文')
  assert.deepEqual(initialize(ctx,{}).directories,[])
 }
 const other=verifiedScope(()=>({...proof,project:'second',session:'new'}))
 assert.notEqual(s.profile,other.scope.profile)
 assert.equal(readItem(other,'memory').pending,true)
 assert.equal(readItem(verifiedScope(()=>({...proof,session:'new'})),'memory').text,s.platform)
 save(under(s.personal,'memory.md'),'旧域另一原件')
 assert.throws(()=>readItem(ctx,'memory'),/多处/)
 assert.equal(fs.readFileSync(under(s.profile,'memory.md'),'utf8'),s.platform)
})

test('索引初始化中身份撤回，已落索引回退，原件不动',t=>{
 const {manager,base}=fixture(t)
 const proof={manager,platform:'antigravity',project:'a',session:'s',thread:'t',grant:'g',instance:'i',
  groups:[],workspace:directory(path.join(base,'one'))}
 const ctx=verifiedScope(()=>proof)
 const source=under(ctx.scope.center,'外置记忆/示例.md')
 save(source,'原文')
 const plan=initialize(ctx,{})
 const guide=under(ctx.scope.center,plan.index)
 const wrapped={scope:ctx.scope,recheck(){
  if(fs.existsSync(guide))throw Error('撤回')
  ctx.recheck()
 }}
 assert.throws(()=>initialize(wrapped,{apply:true,expect:plan.token}),/撤回/)
 assert.equal(fs.existsSync(guide),false)
 assert.equal(anchor(ctx.scope).present,false)
 assert.equal(fs.readFileSync(source,'utf8'),'原文')
})

test('相对路径和链接、摘要变化、异端包和无权申请被拒绝',t=>{
 const {open}=fixture(t)
 const a=open('codex'),b=open('opencode')
 for(const p of ['../B/a','A/../../B','a\\b','C:/data','A/./b','A/b.','A/b:stream','/x'])
  assert.throws(()=>under(a.s.personal,p))
 fs.symlinkSync(b.s.personal,path.join(a.s.personal,'redirect'),'junction')
 assert.throws(()=>under(a.s.personal,'redirect/memory.md'))
 const opts=batch(a.s)
 const prepare=transfer(a.ctx,'backup',opts)
 const made=transfer(a.ctx,'backup',{...opts,apply:true,expect:prepare.token})
 assert.equal(made.applied,1)
 const name=made.archive+'.zip',from=under(a.s.backup,name),copy=under(b.s.backup,name)
 save(copy,fs.readFileSync(from))
 assert.throws(()=>transfer(b.ctx,'restore',{archive:made.archive}),/平台/)
 fs.appendFileSync(from,'x')
 assert.throws(()=>transfer(a.ctx,'verify',{archive:made.archive}))
 a.proof.grant='withdrawn'
 assert.throws(()=>transfer(a.ctx,'backup',opts))
})
test('预演后撤权、提交中断与外改，只保留有实值的资料',t=>{
 const {open}=fixture(t)
 const {s,ctx,proof}=open('codex'),o=batch(s)
 const p=transfer(ctx,'restore',o)
 const options={...o,apply:true,expect:p.token}
 const file=p.write[0]
 assert.throws(()=>transfer(ctx,'restore',options,stage=>{if(stage==='after')throw Error('EIO')}),/EIO/)
 assert.equal(fs.existsSync(file),false)
 assert.throws(()=>transfer(ctx,'restore',options,stage=>{if(stage==='after')proof.grant='stale'}),/授权/)
 assert.equal(fs.existsSync(file),false)
 proof.grant='initial'
 assert.throws(()=>transfer(ctx,'restore',options,(stage,f)=>{
  if(stage==='after'){fs.writeFileSync(f,'external change');throw Error('EIO')}
 }),/保留外改/)
 assert.equal(fs.readFileSync(file,'utf8'),'external change')
 assert.throws(()=>transfer(ctx,'restore',options))
})
test('逐件提交前重核，第三件后撤权，后续不发布，前三件撤回',t=>{
 const {open}=fixture(t),{s,proof,ctx}=open('codex')
 const dir=under(s.personal,'inbox/group')
 const items=Array.from({length:8},(_,i)=>{
  const rel='工作区/开发/样例'+i+'.txt'
  save(path.join(dir,rel),'sample')
  return {rel,sha256:sha('sample')}
 })
 save(path.join(dir,'selection.json'),JSON.stringify({schema:1,owner:s.owner,platform:s.platform,sandbox:true,items}))
 const plan=transfer(ctx,'restore',{batch:'group'})
 assert.equal(plan.write.length,8)
 let count=0
 assert.throws(()=>transfer(ctx,'restore',{batch:'group',apply:true,expect:plan.token},stage=>{
  if(stage==='after'&&++count===3)proof.grant='revoked'
 }),/授权/)
 assert.equal(count,3)
 assert.ok(plan.write.every(p=>!fs.existsSync(p)))
})
test('一次执行已请求失联，重启先核原号。不靠名称或缺失回执重复执行',async t=>{
 const {open}=fixture(t)
 const a=open('codex'),b=open('opencode')
 let count=0,found=false
 const job={id:'briefing',period:'2030-03-26',kind:'common'}
 const driver={
  definition:()=>job,authorize:e=>({...e,allowed:true}),
  execute:()=>{count++;throw Error('lost')},
  readBack:operation=>found?{state:'completed',operation,digest:sha('ok'),platform:'codex',owner:a.s.owner}:
   count?null:{operation,state:'not-run',period:job.period,kind:job.kind,platform:'codex',complete:true}
 }
 assert.equal((await runScheduled(a.ctx,'x',{...driver,readBack:()=>null})).state,'pending')
 assert.equal(count,0)
 assert.equal((await runScheduled(a.ctx,'x',driver)).state,'held')
 assert.equal((await runScheduled(b.ctx,'x',driver)).invoked,false)
 found=true
 assert.equal((await runScheduled(verifiedScope(()=>a.proof),'x',driver)).state,'completed')
 assert.equal((await runScheduled(a.ctx,'x',driver)).invoked,false)
 assert.equal(taskState(b.s,job).state,'held')
 assert.equal(count,1)
 await assert.rejects(runScheduled(a.ctx,'x',{...driver,definition:()=>({...job,kind:'platform'})}))
 await assert.rejects(runScheduled(a.ctx,'x',{...driver,authorize:()=>({allowed:true})}))
})

test('公共占位竞争与权限迟变，执行前后均复核',async t=>{
 const {open}=fixture(t),a=open('codex'),b=open('opencode')
 const job={id:'briefing',period:'2030-04-02',kind:'common'}
 let runs=0
 function service({s}){
  const observed=new Set()
  return {definition:()=>job,authorize:q=>({...q,allowed:true}),
   async execute(k,operation){runs++;observed.add(operation)},
   async readBack(operation){
    return observed.has(operation)?{operation,platform:s.platform,owner:s.owner,state:'completed',digest:sha('ok')}:
     {operation,platform:s.platform,kind:job.kind,period:job.period,state:'not-run',complete:true}
   }}
 }
 const outcomes=await Promise.all([a,b].map(x=>runScheduled(x.ctx,'once',service(x))))
 assert.equal(runs,1)
 assert.deepEqual(outcomes.map(x=>x.state).sort(),['completed','held'])
 job.period='2030-04-03'
 let n=0
 await assert.rejects(runScheduled(a.ctx,'x',{...service(a),
  authorize:q=>({...q,allowed:++n<3})}),/权限/)
 assert.equal(runs,1)
 assert.equal(taskState(a.s,job).state,'held')
 assert.equal((await runScheduled(a.ctx,'x',service(a))).invoked,false)
 assert.equal(runs,1)
})

test('新引用必须按单件有效授权。撤权、换件、换根不会沿用',t=>{
 const {open,manager}=fixture(t),{s,proof}=open('codex')
 const file=path.join(manager,'外部资料','经核.txt')
 save(file,'only here')
 proof.references=[{id:'note',active:true,owner:s.owner,platform:s.platform,binding:s.binding,
  file:'经核.txt',sha256:sha('only here'),version:'v1'}]
 const ctx=verifiedScope(()=>proof)
 assert.equal(readItem(ctx,'external:note').text,'only here')
 fs.writeFileSync(file,'changed')
 assert.throws(()=>readItem(ctx,'external:note'),/版本/)
 proof.references[0].active=false
 assert.throws(()=>readItem(ctx,'external:note'),/授权/)
 assert.throws(()=>readItem(verifiedScope(()=>proof),'external:note'),/授权/)
 proof.instance='different'
 assert.throws(()=>anchor(verifiedScope(()=>proof).scope),/根已变化/)
})
