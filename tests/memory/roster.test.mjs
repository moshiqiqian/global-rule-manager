import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fixture} from '../support/fixture.mjs'
import {init} from '../../scripts/init-session.mjs'
import {get,set} from '../../scripts/engine/core.mjs'
import {syncGroupIndex} from '../../scripts/reports/group-index.mjs'
const {sourceBundle}=await import('../../scripts/memory/development-approval.mjs').catch(()=>({}))
import {resolve} from '../../scripts/resolve-rules.mjs'

import {stageRegistry} from '../../scripts/transfer/archive.mjs'
import {validateManaged} from '../../scripts/validate.mjs'
import {catalog} from '../../scripts/catalog/catalog.mjs'

const topics=['验证完整流程','保全原始数据','异常恢复','真实使用者验收']
function setup(t,n,installed=false){
 const {ctx,b,put}=fixture(t,true)
 if(installed)ctx.project=path.join(path.dirname(ctx.center),'sample-area','codex')
 ctx.testThread='unit-session'
 ctx.domainFile=path.join(ctx.codex,'domain.db')
 const native=new DatabaseSync(path.join(ctx.codex,'state_5.sqlite'))
 const domain=new DatabaseSync(ctx.domainFile)
 native.exec('CREATE TABLE threads(id TEXT,cwd TEXT,rollout_path TEXT,archived INTEGER,source TEXT,agent_path TEXT,agent_role TEXT,attached_thread_parent_id TEXT,memory_mode TEXT)')
 domain.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT);CREATE TABLE agent_session_store_meta(key TEXT,value TEXT)')
 const rows=[],pins=[],table='management/从对话派单表.json'
 function add(project,name,manager){
  const thread=randomUUID(),id=randomUUID(),cwd=path.join(ctx.project,project),workspace=project+'::'+cwd
  fs.mkdirSync(cwd,{recursive:true})
  const a=init(ctx,{session:thread,cwd})
  const log=put('codex','sessions/2026/01/01/rollout-2026-01-01T00-00-00-'+thread+'.jsonl',JSON.stringify({type:'session_meta',payload:{id:thread,cwd,source:'vscode'}})+'\n')
  native.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?,?)').run(thread,cwd,log,0,'vscode',null,null,null,'enabled')
  domain.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(id,JSON.stringify({location:{workspaceId:workspace},provider:'codex',conversationName:name,providerHandleChain:[{handle:{threadId:thread}}]}))
  const row={id,key:a.key,project,name,path:cwd,projectId:'repo:'+project,workspace,address:'orca_session_id:'+id,active:true,verified:true,manager:'综合/'+(manager?.name||'综合'),managerKey:manager?.key,managerWorkspace:manager?.workspace,managerId:manager?.id,folder:a.folder}
  rows.push(row)
  if(project!=='质检')pins.push({platform:'codex',label:a.label,key:a.key,day:'2026-01-01',scope:'general',...(project==='综合'?{}:{project})})
  return row
 }
 const dev=add('综合','开发'),qa=add('综合','质检')
 for(let i=0;i<n;i++){
  const a=add('开发','项目'+i,dev),q=add('质检',a.name,qa)
  a.pair=q.address;q.pair=a.address
 }
 native.close();domain.close()
 const save=()=>set(ctx,table,{schema:1,rows})
 save()
 set(ctx,'global/management.json',{schema:1,key:b.key,platform:'codex',daily:true,access:'all-sessions'})
 set(ctx,'global/managed-sessions.json',{schema:1,entries:pins})
 set(ctx,'global/session-groups.json',{schema:1,groups:[{id:'development',owner:dev.key,members:[qa.key]}]})
 const rules=topics.map(k=>k+'。要求按原件核验')
 const setRules=list=>put('center',dev.folder+'/RULES.md','## 组内共享规则\n'+list.map(k=>'- '+k).join('\n'))
 setRules(rules)
 put('center','外置记忆/开发与质检/开发与质检规则.md','## 二、开发时\n### 开发自测的四项检查\n'+topics.map((k,i)=>(i+1)+'. **'+k+'。** 统一要求请核对实际结果').join('\n'))
 const cases=count=>put('center','外置记忆/开发与质检/开发与质检注意事项.md','## 一、先排除版本和环境不一致\n### 四项独立验收与反例\n合成案例经样例用户确认。\n'+topics.slice(0,count).map(k=>'| '+k+' | 样例问题'+k+' | 核对实际结果 |').join('\n'))
 cases(topics.length)
 if(sourceBundle)ctx.testDevelopmentDigest=sourceBundle(ctx,dev.key,rules).digest
 const refresh=()=>syncGroupIndex(ctx)
 const check=()=>true
 return {ctx,rows,save,refresh,check,cases,setRules,rules}
}
import {publishManagement} from '../../scripts/reports/management-index.mjs'
import {pathToFileURL} from 'node:url'
import {discoverCodex} from '../../scripts/sessions/codex-projects.mjs'
import {skill} from '../../scripts/engine/core.mjs'
import {scan} from '../../scripts/scan-conflicts.mjs'
import {groupRoster} from '../../scripts/sessions/groups.mjs'
async function installedFixture(t,alternate=false){
 const base=setup(t,6,alternate)
 const {ctx}=base
 function copy(src,dst){
  for(const file of fs.readdirSync(src,{recursive:true})){
   if(!fs.statSync(path.join(src,file)).isFile())continue
   fs.mkdirSync(path.dirname(path.join(dst,file)),{recursive:true})
   fs.copyFileSync(path.join(src,file),path.join(dst,file))
  }
 }
 const installed=path.join(ctx.codex,'skills/global-rule-manager')
 fs.mkdirSync(path.dirname(installed),{recursive:true})
 const code=path.join(ctx.desktop,'工作积累/skill/global-rule-manager')
 for(const f of ['scripts','references','agents','adapters'])copy(path.join(skill,f),path.join(code,f))
 for(const n of ['SKILL.md','README.md'])fs.copyFileSync(path.join(skill,n),path.join(code,n))
 fs.symlinkSync(code,installed,'junction')
 t.after(()=>{if(fs.existsSync(installed))fs.unlinkSync(installed)})
 const {validate}=await import(pathToFileURL(path.join(installed,'scripts/validate.mjs')))
 for(const f of ['reports/主动汇报.md','reports/CC共享记忆核验.md','conversations/claude/服务器档案.md'])set(ctx,f,'# 隔离样例')
 const bin=path.join(ctx.project,'node-runtime')
 fs.symlinkSync(path.dirname(process.execPath),bin,'junction')
 const hookFile=path.join(ctx.project,'综合/.codex/hooks.json')
 fs.mkdirSync(path.dirname(hookFile),{recursive:true})
 fs.writeFileSync(hookFile,JSON.stringify({hooks:{SessionStart:[{hooks:[{command:path.join(bin,path.basename(process.execPath))+' "'+path.join(installed,'scripts/init-session.mjs')+'" --hook',timeout:3,additionalContextLimit:350}]}]}}))
 set(ctx,'global/dialogue.json',{schema:1,enabled:false})
 return {...base,validate,installed}
}
test('独立名册交叉校验、发现回写、空表保护及正式停用',async t=>{
 const {ctx,rows,save,refresh,validate}=await installedFixture(t)
 const ledger='global/managed-sessions.json',before=get(ctx,ledger)
 const manager=get(ctx,'global/management.json')
 const main={key:manager.key,platform:'codex',label:'综合',scope:'general',day:'2026-01-01'}
 const discover=()=>discoverCodex(ctx).entries
 const count=()=>discover().filter(p=>p.project==='质检').length
 const expected=rows.filter(r=>r.project==='质检').length
 assert.equal(before.entries.filter(p=>p.project==='质检').length,0)
 const calls=[count(),count()]
 const staged=stageRegistry(ctx,rows,before)
 assert.equal(staged.entries.filter(r=>r.project==='质检').length,expected)
 assert.deepEqual(stageRegistry(ctx,rows,staged),staged)
 assert.deepEqual(get(ctx,ledger),before)
 assert.throws(()=>stageRegistry(ctx,rows.slice(1),before),/迁移名册/)
 console.log('stage missing QA',expected,'original unchanged')
 set(ctx,ledger,{schema:1,entries:[main,...discover()]})
 calls.push(count(),count())
 assert.deepEqual(calls,Array(4).fill(expected))
 const formal=()=>groupRoster(ctx).formal.size
 console.log('discoverCodex',calls,'formal',formal())
 assert.equal(formal(),rows.length-2)
 const rescan=()=>{
  publishManagement(ctx)
  assert.ok(scan(ctx).complete)
  assert.equal(validateManaged(ctx).authorized,true)
  assert.equal(validate(ctx).ok,true)
  console.log('validateManaged + validate OK',formal())
 }
 rescan()
 const table='management/从对话派单表.json'
 const files=['management/主从对话.md','state/group-memory/development-shared.json',...rows.map(r=>r.folder+'/sources.json')]
 const read=()=>files.map(n=>fs.readFileSync(path.join(ctx.center,n),'utf8'))
 const {registerDevelopment}=await import('../../scripts/sessions/development-registration.mjs')
 const reg=get(ctx,ledger)
 const witness='state/group-memory/development-members.json'
 const reset=()=>{
  for(const file of [table,witness])fs.rmSync(path.join(ctx.center,file),{force:true})
 }
 const note='人工工单 orca_session_id:old-dead 备注'
 const page=path.join(ctx.center,files[0])
 for(const point of ['tail','end','before','legacy','beforeLegacy']){
  if(point==='legacy'||point==='beforeLegacy')reset()
  const old=fs.readFileSync(page,'utf8')
  fs.writeFileSync(page,point.startsWith('before')?old.replace('## 使用说明','普通批注\n'+note+'\n## 使用说明'):point==='end'?old.replace('<!-- teams-end -->','普通批注\n'+note+'\n<!-- teams-end -->'):old+'\n'+note)
  refresh();refresh()
  const result=fs.readFileSync(page,'utf8')
  assert.ok(!result.includes('old-dead')&&result.includes('人工工单')&&(!point.startsWith('before')&&point!=='end'||result.includes('普通批注')))
  if(point.startsWith('before')){
   assert.equal(result.split('普通批注').length,2)
   assert.equal(result.split('人工工单').length,2)
   console.log(point,'manual retained, stale address disabled')
  }
  fs.writeFileSync(page,old)
 }
 const steps=[refresh,()=>scan(ctx),()=>validateManaged(ctx),()=>validate(ctx),()=>registerDevelopment(ctx)]
 for(const omitted of [rows.filter(r=>r.project==='质检'),rows.slice(-2)]){
  const broken={...reg,entries:reg.entries.filter(p=>!omitted.some(r=>r.key===p.key))}
  for(const sequence of [...steps.map(fn=>[fn]),steps]){
   reset()
   set(ctx,ledger,broken)
   const orig=read()
   for(const act of sequence){
    assert.throws(act,/缺少在用身份/)
    assert.deepEqual(read(),orig)
    assert.deepEqual(get(ctx,ledger),broken)
    assert.equal(get(ctx,witness,null),null)
   }
  }
  console.log('legacy missing',omitted.length,'isolated + sequence blocked, originals unchanged')
 }
 set(ctx,ledger,reg)
 save()
 refresh()
 const initial=read(),checkResult=fn=>{try{fn();return 'accepted'}catch(e){return e.message}}
 for(const [name,value] of [['empty',{schema:1,rows:[]}],['one lost',{schema:1,rows:rows.slice(0,-1)}],['partial',{schema:1,rows:rows.slice(0,-2)}],['leads only',{schema:1,rows:rows.slice(0,2)}],['damaged','{'],['absent',null]]){
  if(value===null)fs.unlinkSync(path.join(ctx.center,table))
  else set(ctx,table,value)
  const outcomes=[refresh,()=>validateManaged(ctx),()=>validate(ctx)].map(checkResult)
  console.log(name,outcomes.map(x=>x.slice(0,24)), 'unchanged',JSON.stringify(initial)===JSON.stringify(read()))
  assert.ok(outcomes.every(x=>/派单表|名册缩减/.test(x)))
  assert.deepEqual(read(),initial)
  assert.throws(()=>scan(ctx))
  assert.deepEqual(read(),initial)
  save()
 }
 refresh()
 for(const r of rows)r.generation=1
 save();refresh()
 const single=rows.at(-1)
 single.active=false
 save()
 assert.throws(refresh,/缩减/)
 const last=rows.slice(-2)
 const lost=last[0]
 function stop(r){
  r.active=false;r.status='停用';r.proof=randomUUID()
  r.history=[{status:r.status,proof:r.proof,id:r.id,actor:r.managerId,workspace:r.workspace,
   scope:JSON.stringify([r.generation,r.managerId,r.managerKey,r.managerWorkspace,r.projectId,r.workspace,r.id,r.key,r.name,r.pair])}]
 }
 stop(single)
 save()
 for(let i=0;i<2;i++){
  refresh()
  rescan()
  assert.equal(formal(),rows.length-3)
  assert.ok(!get(ctx,single.folder+'/sources.json').ids.includes('D01'))
  assert.ok(get(ctx,lost.folder+'/sources.json').ids.includes('D01'))
  const {developmentCheck}=await import('../../scripts/reports/development-check.mjs')
  const report=developmentCheck(ctx)
  assert.equal(report.passed,rows.length-1,JSON.stringify(report.issues.concat(report.rows.flatMap(x=>x.errors))))
  assert.equal(report.rows.filter(x=>x.pairStatus).length,1)
 }
 single.history[0].actor=lost.managerId
 save()
 assert.throws(refresh,/缩减/)
 single.history[0].actor=single.managerId
 stop(lost)
 save()
 rescan()
 refresh()
 assert.equal(formal(),rows.length-4)
 for(const r of last)assert.ok(!get(ctx,r.folder+'/sources.json').ids.includes('D01'))
})

test('无表完整旧登记页尾保留普通批注和工单',t=>{
 const {ctx,rows,refresh}=setup(t,6)
 const ledger='global/managed-sessions.json'
 const manager=get(ctx,'global/management.json')
 const main={key:manager.key,platform:'codex',label:'综合',scope:'general',day:'2026-01-01'}
 const pins=discoverCodex(ctx).entries
 assert.ok(rows.every(r=>pins.some(p=>p.key===r.key)))
 set(ctx,ledger,{schema:1,entries:[main,...pins]})
 const table=path.join(ctx.center,'management/从对话派单表.json')
 fs.unlinkSync(table)
 refresh()
 const file=path.join(ctx.center,'management/主从对话.md')
 fs.appendFileSync(file,'\n普通批注 C\n旧工单 D orca_session_id:old2 保留正文\n')
 for(let step=1;step<=2;step++){
  refresh()
  const page=fs.readFileSync(file,'utf8')
  console.log('legacy',step,'preserved',page.includes('普通批注 C'),'old',page.includes('orca_session_id:old2'))
  assert.equal(page.split('普通批注 C\n旧工单 D 【地址停用，待核】 保留正文').length,2)
  assert.doesNotMatch(page,/orca_session_id:old2/i)
  assert.equal(fs.existsSync(table),false)
  assert.equal(groupRoster(ctx).formal.size,rows.length-2)
 }
})

import {spawnSync} from 'node:child_process'
import {registerDevelopment} from '../../scripts/sessions/development-registration.mjs'

function stopWithProof(r,generation=r.generation){
 r.active=false
 r.status='停用'
 r.proof=randomUUID()
 r.history=[{status:r.status,proof:r.proof,id:r.id,actor:r.managerId,workspace:r.workspace,
  scope:JSON.stringify([generation,r.managerId,r.managerKey,r.managerWorkspace,r.projectId,r.workspace,r.id,r.key,r.name,r.pair])}]
}
async function generationFixture(t,alternate){
 const base=await installedFixture(t,alternate)
 const {ctx,rows,refresh,validate,installed}=base
 const ledger='global/managed-sessions.json',witness='state/group-memory/development-members.json'
 const main={key:get(ctx,'global/management.json').key,platform:'codex',label:'综合',scope:'general',day:'2026-01-01'}
 set(ctx,ledger,{schema:1,entries:[main,...discoverCodex(ctx).entries]})
 const files=[ledger,'state/group-memory/development-shared.json','management/主从对话.md',...rows.map(r=>r.folder+'/sources.json')]
 const bytes=()=>[...files,witness].map(f=>fs.readFileSync(path.join(ctx.center,f)))
 const start=()=>{
  base.save();refresh();publishManagement(ctx)
  assert.ok(scan(ctx).complete)
  assert.equal(validateManaged(ctx).authorized,true)
  assert.equal(validate(ctx).ok,true)
 }
 const child=()=>{
  const script=[
   "import fs from 'node:fs'",
   "const {ctx,root}=JSON.parse(fs.readFileSync(0,'utf8'))",
   "if(ctx.self!==false)throw Error('isolated only')",
   "const {developmentCheck}=await import(root+'reports/development-check.mjs')",
   "const {syncGroupIndex}=await import(root+'reports/group-index.mjs')",
   "try{syncGroupIndex(ctx);const r=developmentCheck(ctx);console.log(JSON.stringify([r.passed,r.expected]))}catch(e){console.log(JSON.stringify(e.message))}"
  ].join('\n')
  const input=JSON.stringify({ctx,root:pathToFileURL(path.join(installed,'scripts')+path.sep).href})
  const proc=spawnSync(process.execPath,['--no-warnings','--input-type=module','--eval',script],{encoding:'utf8',input})
  assert.equal(proc.status,0,proc.stderr)
  return JSON.parse(proc.stdout)
 }
 return {...base,bytes,start,child,witness,files}
}
for(const alternate of [false,true])test('已核代次拒绝名册和停用凭据一起退代 '+(alternate?'自定义根':'默认根'),async t=>{
 const {ctx,rows,start,save,refresh,validate,child,bytes,witness,files}=await generationFixture(t,alternate)
 for(const r of rows)r.generation=2
 start()
 const original=bytes()
 const r=rows.find(x=>x.project==='质检')
 r.generation=1
 stopWithProof(r)
 save()
 const actions=[refresh,()=>scan(ctx),()=>validateManaged(ctx),()=>validate(ctx),()=>registerDevelopment(ctx)]
 const invoke=fn=>{try{fn();return 'accepted'}catch(e){return /代次/.test(e.message)?'blocked':e.message.slice(0,22)}}
 const states=[]
 for(const run of [...actions.map(fn=>[fn]),actions]){
  const outcome=run.map(invoke)
  if(run.length>1)outcome.push(child())
  const same=bytes().map((b,i)=>b.equals(original[i]))
  console.log('generation',alternate,actions.indexOf(run[0]),JSON.stringify(outcome),'unchanged',same.slice(0,-1).filter(Boolean).length,'of',files.length,'witness',same.at(-1))
  states.push(same.every(Boolean)&&outcome.every(x=>x==='blocked'||typeof x==='string'&&/代次/.test(x)))
  if(!same.every(Boolean))for(const [i,f] of [...files,witness].entries())fs.writeFileSync(path.join(ctx.center,f),original[i])
 }
 assert.ok(states.every(Boolean))
 assert.equal(get(ctx,witness).members.find(p=>p.key===r.key).generation,2)
})
test('已核代次兼容无代次旧登记、升级和双侧合法停用',async t=>{
 const {ctx,rows,save,start,child,bytes,refresh,witness}=await generationFixture(t,true)
 start()
 const r=rows.find(x=>x.project==='开发'),peer=rows.find(x=>x.address===r.pair)
 const active=structuredClone(r)
 const deny=()=>{
  save()
  const before=bytes()
  assert.throws(refresh,/代次|名册缩减/)
  assert.deepEqual(bytes(),before)
 }
 stopWithProof(r);deny()
 r.generation=1;stopWithProof(r);deny()
 const restore=()=>{for(const k of Object.keys(r))delete r[k];Object.assign(r,active)}
 restore()
 for(const x of rows)x.generation=1
 start()
 const prior=get(ctx,witness)
 assert.equal(prior.members.find(p=>p.key===r.key).generation,1)
 r.generation=2;stopWithProof(r);deny()
 restore();r.generation=2;start()
 assert.deepEqual(child(),[rows.length,rows.length])
 for(const v of [1,undefined,null,0,-1,1.5,'2']){
  r.generation=v
  deny()
 }
 r.generation=2
 stopWithProof(r,1);deny()
 const page=path.join(ctx.center,'management/主从对话.md')
 const obsolete='- '+r.manager+' → '+r.project+'/'+r.name
 fs.writeFileSync(page,fs.readFileSync(page,'utf8').replace('<!-- teams-end -->','<!-- teams-end -->\n## 开发与质检直属关系\n'+obsolete+'\n'))
 stopWithProof(r)
 start()
 assert.deepEqual(child(),[rows.length-1,rows.length-1])
 assert.ok(!fs.readFileSync(page,'utf8').includes(obsolete))
 console.log('retired legacy relation removed after restart')
 assert.ok(get(ctx,peer.folder+'/sources.json').ids.includes('D01'))
 assert.ok(!get(ctx,r.folder+'/sources.json').ids.includes('D01'))
 r.generation=1;stopWithProof(r);deny()
 r.generation=2;stopWithProof(r)
 stopWithProof(peer)
 start()
 assert.deepEqual(child(),[rows.length-2,rows.length-2])
})
