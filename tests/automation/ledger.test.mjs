import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fixture} from '../support/fixture.mjs'
import {hash} from '../../scripts/engine/core.mjs'
import {manage,tasks} from '../../scripts/automation/tasks.mjs'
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
 const read=()=>[{name,id:'daily',time:'22:00',state:'Ready',expected:'21:00',issues:['计划需核对']}]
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
