import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {targetStamp} from '../../scripts/transfer/provenance.mjs'
import {context} from '../../scripts/transfer/restore.mjs'
import {seal,work,ledger,groups,product} from '../../scripts/transfer/snapshot.mjs'
import {idFor} from '../../scripts/engine/core.mjs'
import {paths} from '../../scripts/transfer/views.mjs'
import {collect} from '../../scripts/briefing/collect.mjs'

const r={project:'测试',name:'样例',id:'old1',key:'a'.repeat(20),group:'测试',manager:'综合/测试',projectId:'repo:old',workspace:'old::sample',generation:1}
function write(f,v){fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,v)}
// 只读历史档案夹具，不调用建聊、迁移或注册。
function seed({user,root}){
 const center=path.join(user,'Desktop/注意事项/全局规则管理')
 const a={...r,key:idFor('new1'),id:'new1',ready:true,workspaceId:'测试::'+path.join(root,'测试'),origin:'a'.repeat(64)}
 a.target=targetStamp(a)
 write(path.join(center,'state/transfer/bindings.json'),JSON.stringify({'测试/样例':a}))
 for(const name of ['RULES.md','memory.md'])write(path.join(center,'conversations/restored',a.key,name),name)
}
function lab(t){
 const user=fs.mkdtempSync(path.join(os.tmpdir(),'third-'))
 t.after(()=>fs.rmSync(user,{recursive:true,force:true}))
 const root=path.join(user,'projects'),desk=path.join(user,'Desktop'),base=path.join(desk,'注意事项/全局规则管理')
 const opts={user,root,apply:true,adapter:{workspace:(p,f)=>p+'::'+f,launch:()=> 'new1',rename(){}}}
 const read=()=>context(user,'new1',path.join(root,'测试')).files
 return {opts,base,read,desk}
}
test('原生同键仅 scope 后逐文件接续并保全原件',t=>{
 const {opts,read,base}=lab(t)
 seed(opts)
 const before=read(),dir=path.join(base,'conversations/codex/unit')
 write(path.join(dir,'scope.json'),JSON.stringify({platform:'codex',key:idFor('new1'),scope:'general'}))
 assert.deepEqual(read(),before)
 write(path.join(dir,'memory.md'),'manual')
 assert.deepEqual(read(),[before[0],path.join(dir,'memory.md')])
 assert.equal(fs.readFileSync(read()[1],'utf8'),'manual')
 assert.equal(fs.readFileSync(before[1],'utf8'),'memory.md')
})
test('真实安装布局无 tests，只有恢复档案，T01 经兼容入口读写',async t=>{
 const {opts,desk,base}=lab(t)
 const env={...process.env,USERPROFILE:opts.user,HOME:opts.user}
 const run=args=>execFileSync(process.execPath,['--no-warnings',...args],{env,encoding:'utf8'})
 assert.equal(run(['-p','require("os").homedir()']).trim(),opts.user)
 run(['scripts/transfer/install.mjs'])
 const source=path.join(desk,'工作积累/skill/global-rule-manager')
 assert.equal(fs.existsSync(path.join(source,'tests')),false)
 const load=f=>import(pathToFileURL(path.join(source,'scripts',f+'.mjs')))
 const {stage}=await load('transfer/archive')
 seed(opts)
 const a=JSON.parse(fs.readFileSync(path.join(base,'state/transfer/bindings.json')))['测试/样例']
 const row={...r,id:a.id,key:a.key,workspace:a.workspaceId,path:path.join(opts.root,'测试')}
 for(const f of ['calendar.mjs','core.mjs','fixes.mjs','ledger.mjs','narrative.mjs','quotes.mjs','render.mjs','run.mjs','test.mjs','tmc.py'])write(path.join(desk,work,f),'sample')
 for(const g of groups)write(path.join(base,'外置记忆',g,'sample.md'),'sample')
 const reminder=path.join(opts.user,'reminder.py')
 write(reminder,'sample');write(path.join(desk,ledger),'manual')
 const cfg={desk,source,reminder,sessionRows:[row]}
 const {root}=stage(cfg)
 stage(cfg)
 assert.throws(()=>stage({...cfg,sessionRows:[{...row,key:'e'.repeat(20)}]}))
 write(path.join(root,'生效.json'),'{"schema":1}')
 assert.equal(context(opts.user,a.id,row.path).files.length,2)
 const {replaceLedger,readLedger}=await load('automation/ledger')
 replaceLedger(root,'manual','manual2')
 assert.equal(readLedger(desk).toString(),'manual2')
 assert.equal(fs.readFileSync(path.join(desk,ledger),'utf8'),'manual2')
})
test('晨报读取生效记忆、原业务正本与本地回执',t=>{
 const {desk,opts}=lab(t),seen=[]
 write(path.join(desk,product,'生效.json'),'{"schema":1}')
 collect('2026-06-01',{home:opts.user,load:f=>{seen.push(f);return null}})
 for(const p of ['Desktop/工作区与记忆管家/注意事项/全局规则管理','Desktop/日志','Desktop/报价记录','AppData/Local/WorkRecords'])
  assert.ok(seen.some(f=>f.startsWith(path.join(opts.user,p))),p)
})

test('档案入口核平台及原生端别',async t=>{
 const x={...r,provider:'claude',path:path.join(os.tmpdir(),'测试')}
 const {active}=await import('../../scripts/transfer/snapshot.mjs')
 const trees=[{...x,id:x.workspace,displayName:x.project}]
 const rows=[{...x,workspaceId:x.workspace,thread:'same'}]
 assert.equal(active(rows,trees).length,0)
 rows[0].provider='codex'
 assert.equal(active(rows,trees).length,1)
 const {stageRegistry}=await import('../../scripts/transfer/archive.mjs')
 assert.throws(()=>stageRegistry({},[x],{}),/来源端/)
 x.provider='codex'

})

test('原生元数据 provider 单独变更后不可继续认领',async t=>{
 const {opts}=lab(t)
 const {DatabaseSync}=await import('node:sqlite')
 const {inventoryAt}=await import('../../scripts/transfer/snapshot.mjs')
 const f=path.join(opts.user,'sample.db'),db=new DatabaseSync(f)
 const trees=()=>[{projectId:'repo:测试',displayName:'测试',path:path.join(opts.root,'测试'),id:'workspace'}]
 try{
  db.exec('CREATE TABLE agent_session_records(session_id,record_json); CREATE TABLE agent_session_store_meta(key,value)')
  for(const provider of ['codex','claude',null]){
   db.exec('DELETE FROM agent_session_records')
   db.prepare('INSERT INTO agent_session_records VALUES(?,?)').run('same',JSON.stringify({provider,location:{workspaceId:'workspace'},conversationName:'样例',providerHandleChain:[{handle:{threadId:'thread'}}]}))
   assert.equal(inventoryAt(f,trees).length,provider==='codex'?1:0)
  }
 }finally{db.close()}
})
