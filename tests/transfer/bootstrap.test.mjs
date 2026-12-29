import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {starter,chooseSource,discover} from '../../scripts/transfer/bootstrap.mjs'
import {restore,context} from '../../scripts/transfer/restore.mjs'
import {verify,work,groups,ledger,product} from '../../scripts/transfer/snapshot.mjs'
import {stage} from '../../scripts/transfer/archive.mjs'
import {scheduledArgs,taskSpec} from '../../scripts/automation/windows-schedule.mjs'
import {actionPlan,activate,revert} from '../../scripts/automation/cutover.mjs'
import {workspaceHome} from '../../scripts/engine/layout.mjs'
import {idFor} from '../../scripts/engine/core.mjs'
import {readRows} from '../../scripts/transfer/dispatch.mjs'
function machine(t,tag){
 const user=fs.mkdtempSync(path.join(os.tmpdir(),'fresh-'))
 t.after(()=>fs.rmSync(user,{recursive:true,force:true}))
 const root=path.join(user,'projects'),desk=path.join(user,'Desktop'),center=path.join(desk,'注意事项/全局规则管理')
 let n=0
 const live=[],dirs=new Set(),adapter={
  inventory:()=>live,
  workspace:(p,d)=>{dirs.add(p);return tag+p+'::'+d},
  launch:(w,name)=>{
   const project=path.basename(w),id=tag+(++n)
   live.push({id,key:idFor(id),project,workspace:w,projectId:'repo:'+w.split('::')[0],name,path:path.join(root,project),manager:'综合/'+(['综合','杂活'].includes(project)?'综合':project)})
   return id
  },rename:()=>{}
 }
 return {opts:{user,root,adapter,apply:true},live,dirs,desk,center}
}
test('空白五项目与十八新身份、重复、异机及私库故障隔离',t=>{
 const blank=chooseSource({blank:true,remote:()=>{throw Error('offline')}})
 assert.throws(()=>chooseSource({remote:()=>{throw Error('private unavailable')}}))
 assert.throws(()=>chooseSource({blank:true,file:'ambiguous'}))
 const files=verify(blank)
 assert.equal(blank.body.sessions.filter(r=>r.name==='报价插件').length,2)
 assert.ok(!blank.body.sessions.some(x=>['报价','飞书','执行'].includes(x.project)))
 for(const [n,b] of files)if(n.endsWith('memory.md'))assert.equal(b.toString(),'# 已确认记忆\n')
 const a=machine(t,'first'),b=machine(t,'other')
 for(const m of [a,b]){
  assert.equal(restore(blank,{...m.opts,apply:false}).sessions,18)
  assert.equal(m.live.length,0)
  assert.equal(restore(blank,m.opts).training.ready,0)
  assert.deepEqual(restore(blank,m.opts).conflicts,[])
  assert.equal(m.live.length,18);assert.equal(m.dirs.size,5)
  assert.equal(readRows(m.center).length,17)
 }
 assert.ok(!b.live.some(x=>a.live.some(y=>y.id===x.id)))
})
test('部分数据按身份接回，不用同名认领，保留原件',t=>{
 const m=machine(t,'local'),s=starter(),a=m.opts.adapter
 const cwd=path.join(m.opts.root,'开发')
 const id=a.launch(a.workspace('开发',cwd),'报价插件')
 const r=m.live[0],dir=path.join(m.center,'conversations/codex','example-'+r.key.slice(0,8))
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'scope.json'),JSON.stringify({platform:'codex',scope:'general',key:r.key}))
 fs.writeFileSync(path.join(dir,'memory.md'),'prior')
 const plan=restore(s,m.opts)
 assert.ok(plan.reconnected.includes('开发/报价插件'));assert.equal(m.live.length,18)
 assert.equal(fs.readFileSync(path.join(dir,'memory.md'),'utf8'),'prior')
 assert.ok(context(m.opts.user,id,cwd).files.includes(path.join(dir,'memory.md')))
 assert.throws(()=>discover([{...r,key:'a'.repeat(20)}],m.live,m.opts.root))
 assert.throws(()=>discover([r],[r,{...r}],m.opts.root,true))
 assert.throws(()=>discover([r],[{...r,platform:'claude'}],m.opts.root))
})
test('Windows 四项隔离迁移、注册与故障回滚，不写业务原件',t=>{
 const {desk,center,opts}=machine(t,'fixture'),root=path.join(desk,product)
 const source=path.join(opts.user,'src')
 const write=(f,v='sample')=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,v)}
 for(const p of ['SKILL.md','agents/spec','references/ref','adapters/entry','scripts/daily-memory.mjs','tests/demo'])write(path.join(source,p))
 for(const f of ['calendar.mjs','core.mjs','fixes.mjs','ledger.mjs','narrative.mjs','quotes.mjs','render.mjs','run.mjs','test.mjs','tmc.py'])write(path.join(desk,work,f))
 for(const g of groups)write(path.join(center,'外置记忆',g,'test.md'))
 const reminder=path.join(opts.user,'reminder.py')
 write(reminder);write(path.join(desk,ledger),'manual')
 const cfg={desk,source,reminder,sessionRows:[]}
 stage(cfg);stage(cfg)
 const env={...process.env}
 t.after(()=>{for(const n of ['KEEPER_REMINDER','KEEPER_PYTHONW'])if(env[n]===undefined)delete process.env[n];else process.env[n]=env[n]})
 process.env.KEEPER_REMINDER=reminder
 process.env.KEEPER_PYTHONW=path.join(desk,'pythonw.exe')
 const before=Object.fromEntries(['daily','weekly','memory','thesis'].map(id=>{
  const mail=id==='thesis',entry=mail?reminder:id==='memory'?path.join(desk,'工作积累/skill/global-rule-manager/scripts/daily-memory.mjs'):path.join(desk,work,'run.mjs')
  return [id,{exe:mail?process.env.KEEPER_PYTHONW:taskSpec().executable,cwd:path.dirname(entry),args:mail?'-B "'+entry+'"':scheduledArgs(entry,id),state:'Ready',zone:'China Standard Time',triggers:'same'}]
 }))
 const registry=structuredClone(before)
 const adapter={read:k=>registry[k],write:(k,v)=>{registry[k]=v}}
 assert.throws(()=>actionPlan(root,{read:k=>({...registry[k],cwd:root})}))
 const wrong=path.resolve(opts.user,'other/run.mjs')
 assert.throws(()=>actionPlan(root,{read:k=>k==='daily'?{...registry[k],args:scheduledArgs(wrong,k),cwd:path.dirname(wrong)}:registry[k]}),/未核实启动器/)
 const plan=actionPlan(root,adapter)
 const approval={independentReview:'isolated',dependencies:true,idle:true,serverVerified:true,briefingVerified:true}
 assert.throws(()=>activate(root,plan,adapter,{}))
 write(reminder,'changed')
 assert.throws(()=>activate(root,plan,adapter,approval),/变化/)
 assert.deepEqual(registry,before)
 write(reminder)
 assert.throws(()=>activate(root,plan,{...adapter,write:(k,v)=>{if(k==='memory'&&v!==before.memory&&v.args!==before.memory.args)throw Error('fault');registry[k]=v}},approval))
 assert.deepEqual(registry,before)
 assert.ok(fs.readdirSync(path.join(root,'备份')).some(x=>x.includes('.failed-')))
 activate(root,plan,adapter,approval)
 assert.equal(workspaceHome(opts.user),root)
 assert.equal(fs.existsSync(path.join(root,ledger)),false)
 assert.ok(Object.values(registry).every(x=>x.args.includes(root)&&x.triggers==='same'))
 assert.throws(()=>activate(root,plan,adapter,approval))
 revert(root,adapter)
 activate(root,plan,adapter,approval)
 revert(root,adapter)
 assert.equal(fs.readdirSync(path.join(root,'备份')).filter(x=>x.includes('.reverted-')).length,2)
 assert.equal(workspaceHome(opts.user),desk)
 assert.deepEqual(registry,before);assert.equal(fs.readFileSync(path.join(desk,ledger),'utf8'),'manual')
})
