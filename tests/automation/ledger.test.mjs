import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fixture} from '../support/fixture.mjs'
import {hash} from '../../scripts/engine/core.mjs'
import {manage,tasks,audit} from '../../scripts/automation/tasks.mjs'
import {probe} from '../../scripts/catalog/catalog.mjs'
import {scan} from '../../scripts/scan-conflicts.mjs'
import {resolve} from '../../scripts/resolve-rules.mjs'
import {ledger,ledgerPath,readLedger,linkLedger,replaceLedger,ledgerLinks} from '../../scripts/automation/ledger.mjs'

const source={id:'T01',locator:'desktop:'+ledger}
function setup(t){
 const f=fixture(t),desk=f.ctx.desktop
 const main=ledgerPath(desk),alias=path.join(desk,'本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 const root=path.join(desk,'工作区与记忆管家')
 fs.mkdirSync(path.dirname(alias),{recursive:true})
 fs.linkSync(main,alias)
 return {...f,desk,main,alias,root}
}
test('T01 原硬链接同源、完整指纹、受控替换、进程重启和切换后仍读唯一正本',t=>{
 const {ctx,read,desk,main,alias,root}=setup(t)
 assert.equal(probe(ctx,source).status,'ready')
 assert.equal(probe(ctx,{...source,id:'S06'}).status,'blocked')
 assert.equal(probe(ctx,{...source,id:'S07'}).status,'blocked')
 assert.equal(probe(ctx,{...source,locator:'desktop:'+path.relative(desk,alias).replaceAll('\\','/')}).status,'blocked')
 const current=()=>resolve(ctx,{session:'unit-session',task:'定时任务'}).items.find(x=>x.id==='T01')
 function verify(){
  scan(ctx)
  const item=read('state/fingerprints.json').entries.T01
  assert.equal(item.hash,hash(fs.readFileSync(main)))
  assert.equal(current().status,'已索引')
  assert.equal(current().authorizesAction,false)
  assert.deepEqual(item.rules,[])
  return item.hash
 }
 const old=verify()
 linkLedger(desk)
 const next='修改时间\n人工备注\n'
 replaceLedger(desk,readLedger(desk),next)
 assert.equal(fs.readFileSync(alias,'utf8'),next)
 assert.equal(current().status,'待更新')
 assert.notEqual(old,verify())
 assert.throws(()=>replaceLedger(desk,'旧值','不得覆盖'))
 const proc=spawnSync(process.execPath,['--input-type=module','-e',
  'import {readLedger} from '+JSON.stringify(new URL('../../scripts/automation/ledger.mjs',import.meta.url).href)+';process.stdout.write(readLedger(process.argv[1]))',root])
 assert.equal(proc.status,0)
 assert.equal(proc.stdout.toString(),next)
 const link=ledgerLinks(root,'../通用/定时任务清单.md')
 assert.equal(path.resolve(root,'注意事项/全局规则管理',link),main)
 const tmp=main+'.new'
 fs.writeFileSync(tmp,'外部替换\n')
 fs.renameSync(tmp,main)
 assert.equal(probe(ctx,source).status,'blocked')
 assert.notEqual(current().status,'已索引')
 linkLedger(desk)
 assert.equal(fs.readFileSync(alias,'utf8'),'外部替换\n')
 assert.equal(verify(),hash('外部替换\n'))
})
test('T01 只同步已核实的计划与备注，保留同一硬链接',t=>{
 const {desk,main,alias}=setup(t)
 const name=tasks.daily[0]
 fs.writeFileSync(main,'| '+name+' | 每天 21:00 | 手工 21:00 |\n历史')
 const cwd=path.join(desk,'工作积累/工作记录自动更新')
 const read=()=>audit([{taskPath:'\\',managed:false,endpoint:'windows',name,time:'22:00',state:'Ready',exe:process.execPath,cwd,
  args:'"'+path.join(cwd,'run.mjs')+'" daily',daily:true,timezone:'Asia/Shanghai'}],fs.readFileSync(main,'utf8'),desk)
 manage('daily','sync',true,read,()=>assert.fail('不得触发系统任务'),desk)
 assert.match(fs.readFileSync(alias,'utf8'),/每天 22:00 .*手工 21:00 .*\n历史/)
 assert.deepEqual(readLedger(desk),fs.readFileSync(alias))
})
test('T01 额外链接、无凭据分叉、伪造目标、目录重定向一律拒绝',t=>{
 const {ctx,desk,main,alias}=setup(t)
 function reject(){
  assert.equal(probe(ctx,source).status,'blocked')
  assert.throws(()=>readLedger(desk))
  assert.throws(()=>linkLedger(desk))
 }
 const third=main+'.other'
 fs.linkSync(main,third)
 reject()
 fs.unlinkSync(third)
 fs.unlinkSync(alias)
 fs.writeFileSync(alias,fs.readFileSync(main))
 reject()
 fs.unlinkSync(alias)
 linkLedger(desk)
 fs.unlinkSync(alias)
 fs.writeFileSync(alias,'wrong')
 reject()
 assert.equal(fs.readFileSync(alias,'utf8'),'wrong')
 fs.unlinkSync(alias)
 const dir=path.dirname(alias)
 fs.renameSync(dir,dir+'-old')
 fs.symlinkSync(dir+'-old',dir,'junction')
 reject()
})

test('固定控制必须是唯一根计划，额外受管项只盘点，四个动作动态重验',t=>{
 const {desk,main,alias}=setup(t)
 const name=tasks.daily[0],cwd=path.join(desk,'工作积累/工作记录自动更新')
 const original='| '+name+' | 每天 21:00 | daily | windows |\n人工备注'
 fs.writeFileSync(main,original)
 const base={name,managed:false,endpoint:'windows',taskPath:'\\',state:'Ready',time:'21:00',timezone:'Asia/Shanghai',daily:true,
  exe:process.execPath,cwd,args:'"'+path.join(cwd,'run.mjs')+'" daily'}
 const extra={...base,taskPath:'\\临时\\',managed:true,id:'extra'}
 const list=rows=>audit(rows,fs.readFileSync(main,'utf8'),desk)
 assert.equal(list([base])[0].verified,true)
 assert.equal(list([{...extra,state:'Running'}]).filter(x=>x.matches).length,1)
 assert.deepEqual(list([extra]).filter(x=>x.matches).map(x=>x.id),['extra'])
 const bad=[[extra],[base,extra],[{...base,taskPath:null}],[{...base,endpoint:'cron'}],[{...extra,id:'daily'}],
  [base,{...extra,id:'daily',name:'冲突'}],[{...base,taskPath:'\\其他\\'}],[{...base,managed:true,id:'extra'}]]
 let writes=0
 const send=()=>writes++
 for(const action of ['run','enable','disable','sync']){
  for(const rows of bad)assert.throws(()=>manage('daily',action,true,()=>list(rows),send,desk))
  for(const at of [2,3]){
   let calls=0
   const init={...base,state:action==='enable'?'Disabled':'Ready',time:action==='sync'?'22:00':'21:00'}
   assert.throws(()=>manage('daily',action,true,()=>list([++calls===at?extra:init]),send,desk))
   assert.equal(calls,at)
  }
 }
 assert.equal(writes,0)
 assert.equal(fs.readFileSync(alias,'utf8'),original)
 assert.equal(fs.existsSync(path.join(desk,'工作积累/skill-backups')),false)
 assert.throws(()=>list([{...extra,id:'tail\n'}]))
 let state='Ready'
 for(const action of ['disable','enable','run']){
  manage('daily',action,true,()=>list([{...base,state}]),command=>{
   assert.match(command,/-InputObject \$t/)
   assert.match(command,/TaskPath -cne/)
   state=action==='disable'?'Disabled':'Ready'
   writes++
  },desk)
 }
 assert.equal(writes,3)
})

function controlCase(t,action){
 const f=setup(t),{desk,main}=f,name=tasks.daily[0],cwd=path.join(desk,'工作积累/工作记录自动更新')
 const line='| '+name+' | 每天 21:00 | daily | windows |',dup='| 日结别名 | 每天 18:00 | daily | windows |'
 const row={taskPath:'\\',managed:false,endpoint:'windows',name,time:action==='sync'?'22:00':'21:00',state:action==='enable'?'Disabled':'Ready',
  exe:process.execPath,cwd,args:'"'+path.join(cwd,'run.mjs')+'" daily',daily:true,timezone:'Asia/Shanghai'}
 const file=()=>fs.readFileSync(main,'utf8')
 const archive=path.join(desk,'工作积累/skill-backups')
 let reads=0,calls=0,extern
 const run=at=>manage('daily',action,true,()=>{
  if(++reads===at){
   fs.appendFileSync(main,'\n'+dup)
   extern=file()
  }
  return audit([row],file(),desk)
 },()=>{calls++;row.state=action==='disable'?'Disabled':'Ready'},desk)
 const result=()=>({reads,calls,extern,archives:fs.existsSync(archive)?fs.readdirSync(archive).length:0})
 return {...f,run,file,result,line,dup,row}
}
for(const action of ['run','enable','disable','sync'])test('T01 同端唯一与逐轮 '+action,async t=>{
 for(const reverse of [false,true])await t.test('别名重复 '+reverse,tt=>{
  const f=controlCase(tt,action)
  const lines=[f.line,f.dup],original=(reverse?lines.reverse():lines).join('\r\n')+'\r\n人工区'
  fs.writeFileSync(f.main,original)
  assert.throws(()=>f.run())
  assert.equal(f.file(),original)
  assert.equal(fs.readFileSync(f.alias,'utf8'),original)
  assert.equal(f.result().calls,0)
  assert.equal(f.result().archives,0)
  fs.writeFileSync(f.main,f.line+'\r\n人工区')
  f.run()
  assert.equal(f.result().calls,action==='sync'?0:1)
  assert.equal(f.result().archives,action==='sync'?1:0)
  assert.match(f.file(),/人工区/)
 })
 const final=action==='run'||action==='sync'?7:5
 for(let at=2;at<=final;at++)await t.test('第 '+at+' 次核对新增冲突',tt=>{
  const f=controlCase(tt,action)
  fs.writeFileSync(f.main,f.line+'\n人工区')
  const sent=action!=='sync'&&at>(action==='run'?6:3),saved=action==='sync'&&at>5
  assert.throws(()=>f.run(at),sent||saved?/待核/:/T01/)
  const a=f.result()
  assert.equal(a.reads,at)
  assert.equal(a.calls,Number(sent))
  assert.equal(a.archives,Number(saved))
  assert.equal(f.file(),a.extern)
  assert.equal(fs.readFileSync(f.alias,'utf8'),a.extern)
  assert.equal(f.file().includes('每天 22:00'),action==='sync'&&at===7)
 })
})
test('旧行、同名异号、同号跨端、缺端和匿名冲突',t=>{
 const {desk,line,dup,row}=controlCase(t,'run')
 const verified=text=>audit([row],text,desk)[0].verified
 for(const bad of [dup,line.replace('daily','other'),dup.replace('windows',''),dup.replace('windows','win'),dup.replace('日结别名',''),dup.replace('daily','DAILY')])
  for(const text of [line+'\n'+bad,bad+'\n'+line])assert.equal(verified(text),false,text)
 assert.equal(verified(line+'\n'+dup.replace('windows','cron')),true)
 assert.equal(verified(line.replace('daily | windows','手工 21:00')),true)
 assert.equal(verified('| 日结 | 每天 21:00 |'),true)
 assert.equal(verified(line+'\n| 日结 | 每天 21:00 |'),false)
})
