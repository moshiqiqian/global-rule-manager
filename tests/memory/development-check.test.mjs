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
import {sourceBundle} from '../../scripts/memory/development-approval.mjs'
import {resolve} from '../../scripts/resolve-rules.mjs'
import {developmentCheck} from '../../scripts/reports/development-check.mjs'
import {validateManaged} from '../../scripts/validate.mjs'
import {catalog} from '../../scripts/catalog/catalog.mjs'

const topics=['验证完整流程','保全原始数据','异常恢复','真实使用者验收']
function setup(t,n,installed=false){
 const {ctx,b,put}=fixture(t)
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
  native.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?,?)').run(thread,cwd,'',0,'vscode',null,null,null,'enabled')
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
 ctx.testDevelopmentDigest=sourceBundle(ctx,dev.key,rules).digest
 const refresh=()=>syncGroupIndex(ctx)
 const check=()=>developmentCheck(ctx)
 return {ctx,rows,save,refresh,check,cases,setRules,rules}
}
test('按权威名册逐人解析，缺组但路由自洽仍须失败，规则与受控经验分开',t=>{
 const {ctx,rows,refresh,check,cases}=setup(t,6)
 refresh()
 const valid=check()
 assert.ok(valid.ok,JSON.stringify(valid.rows.filter(r=>r.errors.length).slice(0,1)))
 assert.equal(valid.expected,rows.length)
 assert.ok(valid.rows.every(r=>r.rules===4&&r.experiences===4&&r.approvedExperiences.every(x=>!x.authorizesAction&&x.sources.length===3)&&r.shortRules.length===4&&r.cases.length===4&&!r.pendingRefresh))
 const cat=catalog(ctx)
 for(const r of rows.filter(x=>x.project==='质检')){
  const file=r.folder+'/sources.json'
  set(ctx,file,{...get(ctx,file),ids:['G03'],groupDocs:[]})
  delete cat.bound.find(x=>x.key===r.key).groupRoles
 }
 const bad=check()
 assert.equal(bad.expected,rows.length)
 assert.equal(bad.passed,rows.filter(x=>x.project!=='质检').length)
 assert.throws(()=>validateManaged(ctx,cat,{},{}),/覆盖异常/)
 refresh();refresh();assert.ok(check().ok)
 const rulesFile='外置记忆/开发与质检/开发与质检规则.md'
 const body=fs.readFileSync(path.join(ctx.center,rulesFile),'utf8')
 set(ctx,rulesFile,body+'\n## 新版要求\n')
 assert.ok(check().rows.every(r=>r.pendingRefresh))
 refresh()
 const changed=check()
 assert.ok(changed.ok)
 assert.notEqual(changed.rows[0].version,valid.rows[0].version)
 cases(3)
 assert.equal(check().ok,false)
 refresh();assert.equal(check().ok,false)
 cases(4);refresh();assert.equal(check().ok,true)
 ctx.testThread='other';assert.throws(check,/授权/)
})
test('四项批准绑定原文和出处，拒绝普通条款、篡改、失效和冒用来源',t=>{
 const {ctx,rows,refresh,check,setRules,rules}=setup(t,1)
 const read=()=>resolve(ctx,{target:rows.at(-1).key,lessons:true}).groups.find(x=>x.id==='development')
 const pin=ctx.testDevelopmentDigest
 const foreign=init(ctx,{session:randomUUID(),platform:'claude',cwd:path.join(ctx.project,'开发')})
 const outsider=init(ctx,{session:randomUUID(),cwd:path.join(ctx.project,'测试')})
 delete ctx.testDevelopmentDigest
 refresh();assert.equal(read().experiences.length,0);assert.equal(check().ok,false)
 ctx.testDevelopmentDigest=pin
 setRules([...rules,'其他约定。禁止替代验收'])
 refresh()
 const first=read()
 assert.equal(first.rules.length,5)
 assert.equal(first.experiences.length,4)
 for(const [i,x] of first.experiences.entries()){
  assert.equal(x.text,rules[i]);assert.equal(x.example,'样例问题'+topics[i])
  assert.equal(x.verification,'核对实际结果');assert.equal(x.authorizesAction,false)
  assert.deepEqual(x.sources.map(s=>s.id),['development.owner','D01','D02'])
 }
 assert.equal(resolve(ctx,{lessons:true}).groups?.some(g=>g.id==='development')||false,false)
 for(const b of [foreign,outsider]){
  const other=resolve(ctx,{target:b.key,lessons:true})
  assert.ok(!other.groups?.some(g=>g.id==='development'))
  assert.ok(!other.scopeIds.includes('D01'))
  assert.ok(!JSON.stringify(other).includes('样例问题'))
 }
 refresh();assert.deepEqual(read(),first)
 const file='外置记忆/开发与质检/开发与质检注意事项.md'
 const body=fs.readFileSync(path.join(ctx.center,file),'utf8')
 for(const altered of [body.replace('样例问题','其他问题'),body.replace('四项独立验收与反例','同名旧记录')]){
  set(ctx,file,altered)
  assert.equal(read().pendingRefresh,true)
  refresh();assert.equal(read().experiences.length,0)
  set(ctx,file,body);refresh();assert.equal(read().experiences.length,4)
 }
 const d01='外置记忆/开发与质检/开发与质检规则.md'
 const checkBody=fs.readFileSync(path.join(ctx.center,d01),'utf8')
 set(ctx,d01,checkBody.replace('实际结果','其他结果'))
 refresh();assert.equal(read().experiences.length,0)
 set(ctx,d01,checkBody);refresh();assert.equal(read().experiences.length,4)
 const page='state/group-memory/development-shared.json'
 const cached=get(ctx,page);cached.rules[0]+='修改'
 set(ctx,page,cached)
 assert.equal(read().pendingRefresh,true)
 setRules([rules[0]+'改动',...rules.slice(1)])
 refresh();assert.equal(read().experiences.length,0)
 setRules(rules);refresh();assert.equal(read().experiences.length,4)
 const cfg=get(ctx,'global/session-groups.json')
 cfg.groups[0].owner=rows[1].key;cfg.groups[0].members=[rows[0].key]
 set(ctx,'global/session-groups.json',cfg)
 assert.throws(refresh,/直属身份待核/)
 assert.equal(read().pendingRefresh,true)
 assert.equal(read().experiences,undefined)
 cfg.groups[0].owner=rows[0].key;cfg.groups[0].members=[rows[1].key]
 set(ctx,'global/session-groups.json',cfg);refresh()
 assert.equal(read().experiences.length,4)
 ctx.testDevelopmentDigest='0'.repeat(64)
 assert.equal(read().pendingRefresh,true)
 refresh();assert.equal(read().experiences.length,0)
})
test('非固定规模、缺证不缩小分母，停用和移出后两次刷新均撤销',t=>{
 const {rows,save,refresh,check,ctx}=setup(t,2)
 refresh();assert.equal(check().passed,rows.length)
 const last=rows.at(-1)
 last.verified=false;save()
 assert.equal(check().expected,rows.length)
 assert.ok(check().rows.find(r=>r.key===last.key).errors.length)
 last.verified=true
 const removed=rows.slice(-2)
 last.active=false;rows.splice(-2,1);save()
 assert.throws(refresh,/名册缩减/)
 set(ctx,'global/retired-sessions.json',{schema:1,items:removed.map(r=>({key:r.key,platform:'codex'}))})
 refresh();refresh()
 const result=check()
 assert.ok(result.ok)
 assert.equal(result.expected,rows.length-1)
 assert.ok(!get(ctx,last.folder+'/sources.json').ids.includes('D01'))
})
import {spawnSync} from 'node:child_process'
import {skill} from '../../scripts/engine/core.mjs'

for(const legacy of [false,true])test('安装目录联接入口 '+(legacy?'无表旧登记':'有表缺质检')+' 自动发现与受控持久化',t=>{
 const {ctx,rows,rules}=setup(t,6,true)
 const user=path.dirname(ctx.center),app=path.join(user,'AppData','Roaming')
 const code=path.join(user,'Desktop/工作积累/skill/global-rule-manager')
 const link=path.join(user,'.codex/skills/global-rule-manager')
 const original=path.join(user,'Desktop/注意事项/全局规则管理')
 fs.mkdirSync(path.dirname(link),{recursive:true})
 fs.mkdirSync(path.join(app,'orca'),{recursive:true})
 function copy(src,dst){
 for(const f of fs.readdirSync(src,{recursive:true})){
  const from=path.join(src,f),to=path.join(dst,f)
  if(!fs.statSync(from).isFile())continue
  fs.mkdirSync(path.dirname(to),{recursive:true})
  fs.copyFileSync(from,to)
 }
 }
 for(const src of ['scripts','references','agents','adapters'])copy(path.join(skill,src),path.join(code,src))
 fs.copyFileSync(path.join(skill,'SKILL.md'),path.join(code,'SKILL.md'))
 fs.symlinkSync(code,link,'junction')
 copy(ctx.center,original)
 copy(ctx.codex,path.join(user,'.codex'))
 fs.copyFileSync(ctx.domainFile,path.join(app,'orca/agent-session-domain.db'))
 const approval=path.join(code,'scripts/memory/development-approval.mjs')
 const sample=fs.readFileSync(approval,'utf8').replace(/const approvedDigest=[^\n]+/,"const approvedDigest='"+ctx.testDevelopmentDigest+"'")
 fs.writeFileSync(approval,sample)
 const call=(entry,args=[],manager=true)=>{
  const env={...process.env,USERPROFILE:user,HOME:user,APPDATA:app,CODEX_THREAD_ID:manager?'unit-session':'unbound-test'}
  delete env.CODEX_HOME
  delete env.ORCA_AGENT_SESSION_ID
  const res=spawnSync(process.execPath,['--no-warnings',path.join(link,'scripts',entry+'.mjs'),...args],{cwd:user,env,encoding:'utf8'})
  return {status:res.status,output:res.stdout,error:res.stderr}
 }
 function success(entry,args){
  const result=call(entry,args)
  assert.equal(result.status,0,result.error||result.output.slice(0,500))
  return JSON.parse(result.output)
 }
 const pins=path.join(original,'global/managed-sessions.json')
 if(legacy){
  fs.unlinkSync(path.join(original,'management/从对话派单表.json'))
  const data=JSON.parse(fs.readFileSync(pins))
  for(const r of rows.filter(x=>x.project==='质检'))data.entries.push({key:r.key,label:'其他',scope:'general',project:r.project,platform:'codex',day:'2026-01-01'})
  fs.writeFileSync(pins,JSON.stringify(data))
 }
 const before=fs.readFileSync(pins)
 assert.equal(JSON.parse(before).entries.filter(x=>x.project==='质检').length,legacy?rows.filter(x=>x.project==='质检').length:0)
 const sync=['--sync-groups'],check='reports/development-check'
 assert.match(call('manage-sessions',sync,false).error,/仅获授权/)
 assert.match(call(check,[],false).error,/仅获授权/)
 const probe=path.join(code,'scripts/root-probe.mjs')
 fs.writeFileSync(probe, `import {paths} from './engine/core.mjs'
 import {sessions} from './catalog/catalog.mjs'
 import {route} from './init-session.mjs'
 const ctx=paths(process.argv[2]?{project:process.argv[2]}:{})
 console.log(JSON.stringify(sessions(ctx).filter(b=>['D01','D02'].every(id=>route(ctx,b).includes(id))).length))`)
 const sequence=[success('root-probe'),success('root-probe',[ctx.project]),success('root-probe')]
 console.log('default explicit restart',sequence)
 assert.deepEqual(sequence,Array(3).fill(rows.length))
 const savedRoot=path.join(original,'state/transfer/project-root.json')
 assert.equal(fs.existsSync(savedRoot),false)
 const report=[]
 for(let i=1;i<=2;i++){
  success('manage-sessions',sync)
  const result=success(check)
  assert.deepEqual(result.root,{verified:true,count:rows.length})
  assert.equal(result.passed,rows.length)
  assert.deepEqual(fs.readFileSync(pins),before)
  assert.equal(new Set(result.rows.map(r=>r.version)).size,1)
  for(const row of result.rows){
   assert.deepEqual(row.sources,['D01','D02'])
   assert.equal(row.pendingRefresh,false)
   assert.equal(row.rules,4)
   assert.equal(row.experiences,4)
   assert.deepEqual(row.shortRules,topics)
  }
  report.push(result.rows)
  console.log('sync',i,'expected',result.expected,'passed',result.passed,'rules 4 experiences 4')
 }
 assert.deepEqual(report[0],report[1])
 assert.match(call('resolve-rules',['--target',rows.at(-1).key,'--lessons'],false).error,/仅获授权/)
 const answer=success('resolve-rules',['--target',rows.at(-1).key,'--lessons'])
 const group=answer.groups.find(g=>g.id==='development')
 assert.deepEqual(group.rules,rules)
 for(const [i,x] of group.experiences.entries()){
  assert.equal(x.text,rules[i])
  assert.equal(x.check,(i+1)+'. **'+topics[i]+'。** 统一要求请核对实际结果')
  assert.equal(x.example,'样例问题'+topics[i])
  assert.equal(x.verification,'核对实际结果')
  assert.equal(x.authorizesAction,false)
  assert.deepEqual(x.sources.map(s=>[s.id,s.title]),[['development.owner','组内共享规则'],['D01','开发自测的四项检查'],['D02','四项独立验收与反例']])
  assert.deepEqual(x.sources.map(s=>s.locator),['RULES.md','center:外置记忆/开发与质检/开发与质检规则.md','center:外置记忆/开发与质检/开发与质检注意事项.md'])
  console.log(JSON.stringify(x))
 }
 const index=path.join(original,'management/主从对话.md'),saved=fs.readFileSync(index)
 assert.equal(saved.toString().split('\n').filter(s=>s.startsWith('- 综合/开发 → 开发/')||s.startsWith('- 综合/质检 → 质检/')).length,rows.length-2)
 const register=['--register-development']
 assert.match(call('manage-sessions',register,false).error,/仅获授权/)
 const registered=success('manage-sessions',register)
 assert.equal(registered.added,legacy?0:rows.filter(x=>x.project==='质检').length)
 assert.equal(JSON.parse(fs.readFileSync(savedRoot)).root,ctx.project)
 assert.equal(success('manage-sessions',register).added,0)
 assert.equal(success('root-probe'),rows.length)
 assert.deepEqual(success(check).rows,report[0])
 console.log('persisted',registered,'restart',rows.length)
 const rootBefore=fs.readFileSync(savedRoot)
 fs.writeFileSync(savedRoot,JSON.stringify({schema:1,root:user}))
 const wrong=call('manage-sessions',sync)
 assert.match(wrong.error,/默认项目根与在用名册不一致/)
 assert.deepEqual(fs.readFileSync(index),saved)
 fs.writeFileSync(savedRoot,rootBefore)
 assert.ok(success('manage-sessions',['--undo-development']).restored)
 assert.deepEqual(fs.readFileSync(pins),before)
 assert.equal(fs.existsSync(savedRoot),false)
 const mod=path.join(code,'scripts/memory/group-sync.mjs')
 const contents=fs.readFileSync(mod,'utf8')
 fs.writeFileSync(mod,contents.replace('push(...approved.entries)','push(...approved.entries.slice(1))'))
 const lost=JSON.parse(call(check).output)
 assert.equal(lost.passed,0)
 assert.ok(lost.rows.every(r=>r.errors.includes(topics[0]+'经验缺失或重复')))
 fs.writeFileSync(path.join(code,'scripts/validate-probe.mjs'),`import {validateManaged} from './validate.mjs'
 import {paths} from './engine/core.mjs'
 import {catalog} from './catalog/catalog.mjs'
 const ctx=paths()
 validateManaged(ctx,catalog(ctx),{},{})`)
 const failed=call('validate-probe')
 assert.notEqual(failed.status,0)
 assert.match(failed.error,/验证完整流程经验缺失或重复/)
 console.log('validate missing experience',lost.passed,lost.expected,topics[0])
 fs.writeFileSync(mod,contents)
 if(legacy)return
 const table=path.join(original,'management/从对话派单表.json'),data=JSON.parse(fs.readFileSync(table))
 const changed=data.rows.at(-1)
 changed.path=path.join(user,'other',changed.project)
 changed.workspace=changed.projectId.slice(5)+'::'+changed.path
 fs.writeFileSync(table,JSON.stringify(data))
 const ambiguous=call('manage-sessions',sync)
 assert.match(ambiguous.error,/项目根有歧义/)
 console.log(ambiguous.error.trim())
 assert.deepEqual(fs.readFileSync(index),saved)
 fs.writeFileSync(table,JSON.stringify({schema:1,rows}))
 fs.renameSync(ctx.project,ctx.project+'-offline')
 const missing=call('manage-sessions',sync)
 assert.match(missing.error,/默认项目根缺失/)
 console.log(missing.error.trim())
 assert.deepEqual(fs.readFileSync(index),saved)
})

import {scan} from '../../scripts/scan-conflicts.mjs'
import {definitions,groupRoster} from '../../scripts/sessions/groups.mjs'
test('顶层正常但组整体缺失，按派单表逐人拒绝，管理页单计经验',t=>{
 const {ctx,rows,refresh,check,rules,setRules}=setup(t,6)
 const qa=rows.filter(x=>x.project==='质检')
 const pins=()=>get(ctx,'global/managed-sessions.json').entries
 const before=pins()
 assert.equal(before.filter(p=>p.project==='质检').length,0)
 assert.equal(before.filter(p=>p.project==='开发').length,6)
 assert.equal(before.filter(p=>p.label==='综合').length,2)
 setRules([...rules,'普通条款只作规则'])
 const previous=definitions.development.projects
 t.after(()=>{definitions.development.projects=previous})
 definitions.development.projects=['开发']
 refresh()
 scan(ctx)
 const cat=catalog(ctx)
 const read=r=>resolve(ctx,{target:r.key,lessons:true})
 const a=read(qa[0])
 console.log(a.reused,a.lessons.pendingRefresh,a.scopeIds,a.groups?.length)
 for(const r of qa){
  const x=read(r)
  assert.equal(x.reused,false)
  assert.equal(x.lessons.pendingRefresh,false)
  assert.equal(x.groups,undefined)
  assert.ok(!x.scopeIds.some(id=>['D01','D02'].includes(id)))
 }
 const bad=check()
 console.log(bad.expected,bad.passed,bad.rows.find(r=>r.errors.length)?.errors)
 assert.equal(bad.passed,rows.length-qa.length)
 assert.ok(qa.every(r=>bad.rows.find(b=>b.key===r.key).errors.includes('目标未解析到同一业务组')))
 assert.throws(()=>validateManaged(ctx,cat,{},{}),/覆盖异常/)
 definitions.development.projects=previous
 for(let i=0;i<2;i++){
 refresh()
 const good=check()
 assert.ok(good.ok)
 assert.ok(good.rows.every(x=>x.rules===5&&x.experiences===4))
 assert.ok(qa.every(x=>groupRoster(ctx).pins.get(x.key)?.project==='质检'))
 assert.deepEqual(pins(),before)
 const row=fs.readFileSync(path.join(ctx.center,'management/主从对话.md'),'utf8').split('\n').find(s=>s.startsWith('| 开发与质检 |'))
 assert.match(row,/\[4 条\]\(.*共享经验\.md\)/)
 console.log('refresh',i+1,good.expected,good.passed,'rules',good.rows[0].rules,'experiences',good.rows[0].experiences,'page',4)
 }
})

test('只撤销 D02 批准说明也失效，缓存与重刷均停发',t=>{
 const {ctx,rows,refresh,check}=setup(t,6)
 refresh()
 const file='外置记忆/开发与质检/开发与质检注意事项.md'
 const before=fs.readFileSync(path.join(ctx.center,file),'utf8')
 const groups=()=>rows.map(r=>resolve(ctx,{target:r.key,lessons:true}).groups.find(g=>g.id==='development'))
 assert.ok(groups().every(g=>g.experiences.length===4))
 set(ctx,file,before.replace('经样例用户确认','待确认'))
 assert.ok(groups().every(g=>!g.experiences?.length))
 refresh()
 assert.ok(groups().every(g=>!g.experiences?.length))
 assert.equal(check().ok,false)
})
