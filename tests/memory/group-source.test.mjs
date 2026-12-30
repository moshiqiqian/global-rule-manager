import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const script=n=>path.join(root,'scripts',n+'.mjs')
const old='# 个人规则\n- 保留个人项目\n## 组内共享规则\n- 先查范围再处理\n- 旧要求仅供核对\n- 两种范围保留\n## 其他\n- 留作工作记录\n'
const policy='# 规则\n## 验收\n### 共享 rule flow1 group\n- 要点：先查范围再处理\n这里是详情\n'+
 '### 共享 rule work1 group\n- 要点：两种范围保留\n独立依据\n'+
 '### 共享 rule work2 owner\n- 要点：两种范围保留\n只供主管的说明\n'
const notes='# 注意事项\n## 样例\n### 共享 experience case1 group\n- 要点：复跑日志可供对照\n只看一份日志可能遗漏另一分支\n'+
 '### 共享 exception edge1 group\n- 要点：未登记的分支单独复核\n留存失败位置\n'+
 '### 共享 exception own1 owner\n- 要点：主管复核摘要\n仅主管可查看的例外\n'

// 仅合成会话元数据。由真实建档、来源路由及 CLI 核验稳定身份，不注入身份判定或读取真实主机。
function world(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'group-source-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const codex=path.join(home,'.codex'),app=path.join(home,'app'),project=path.join(home,'Projects/codex')
 const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:codex,APPDATA:app,LOCALAPPDATA:path.join(home,'local'),
  ORCA_AGENT_SESSION_ID:'',CODEX_THREAD_ID:'',NODE_OPTIONS:''}
 const domain=path.join(app,'orca/agent-session-domain.db')
 fs.mkdirSync(path.dirname(domain),{recursive:true})
 fs.mkdirSync(codex)
 const native=new DatabaseSync(path.join(codex,'state_5.sqlite')),host=new DatabaseSync(domain)
 native.exec('CREATE TABLE threads(id TEXT,cwd TEXT,rollout_path TEXT,archived INTEGER,source TEXT,agent_path TEXT,agent_role TEXT,attached_thread_parent_id TEXT,memory_mode TEXT)')
 host.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT);CREATE TABLE agent_session_store_meta(key TEXT,value TEXT)')
 const roles={}
 function add(id,folder,name){
  const cwd=path.join(project,folder),thread=randomUUID(),log=path.join(codex,'sessions/2026/01/01/rollout-2026-01-01T00-00-00-'+thread+'.jsonl')
  fs.mkdirSync(cwd,{recursive:true})
  fs.mkdirSync(path.dirname(log),{recursive:true})
  fs.writeFileSync(log,JSON.stringify({type:'session_meta',payload:{id:thread,cwd,source:'vscode'}})+'\n')
  native.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?,?)').run(thread,cwd,log,0,'vscode',null,null,null,'enabled')
  host.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(randomUUID(),JSON.stringify({location:{workspaceId:folder+'::'+cwd},provider:'codex',conversationName:name,providerHandleChain:[{handle:{threadId:thread}}]}))
  roles[id]={cwd,thread,project:folder}
 }
 add('main','综合','综合')
 add('owner','综合','开发')
 add('review','综合','质检')
 add('dev','开发','同名专项')
 add('qa','质检','同名专项')
 add('other','测试','组外')
 host.close();native.close()
 const run=(id,args,ok=true,more={})=>{
  const subject=roles[id]
  const r=spawnSync(process.execPath,['--no-warnings',...args],{encoding:'utf8',cwd:subject.cwd,
   env:{...env,CODEX_THREAD_ID:subject.thread,...more}})
  assert.equal(r.status,ok?0:1,r.stderr+' '+r.stdout.slice(0,100))
  if(!ok){assert.equal(r.stdout,'');return r.stderr}
  return JSON.parse(r.stdout)
 }
 const src=n=>JSON.stringify(pathToFileURL(script(n)).href)
 const imported=[
  'import {paths,set} from '+src('engine/core'),
  'import {bootstrap} from '+src('catalog/catalog'),
  'import {init} from '+src('init-session'),
  'import {groupDocs} from '+src('sessions/groups'),
  'import {syncGroupIndex} from '+src('reports/group-index'),
  'const ctx=paths()'
 ]
 const evaluate=body=>run('main',['--input-type=module','-e',[...imported,...body].join('\n')])
 const {center,docs,accounts}=evaluate([
  'bootstrap(ctx)',
  'const roles='+JSON.stringify(roles)+',accounts={},entries=[]',
  'for(const [id,r] of Object.entries(roles)){',
  'const a=init(ctx,{session:r.thread,cwd:r.cwd});if(!a.folder)throw Error("合成主线程未核实")',
  'accounts[id]=a;entries.push({platform:a.platform,label:a.label,scope:a.scope,key:a.key,day:"2026-01-01",project:a.label==="其他"?r.project:undefined})}',
  'set(ctx,"global/managed-sessions.json",{schema:1,entries})',
  'set(ctx,"global/management.json",{schema:1,key:accounts.main.key,platform:"codex",daily:true,access:"all-sessions"})',
  'set(ctx,"global/session-groups.json",{schema:1,groups:[{id:"development",owner:accounts.owner.key,members:[accounts.review.key]}]})',
  'console.log(JSON.stringify({center:ctx.center,accounts,docs:groupDocs("development")}))'
 ])
 assert.equal(center,path.join(home,'Desktop/注意事项/全局规则管理'))
 const rules=path.join(center,accounts.owner.folder,'RULES.md')
 const [first,second]=docs.map(d=>path.join(center,d.locator.slice(7)))
 const put=(f,b)=>fs.writeFileSync(f,b)
 const read=f=>fs.readFileSync(f,'utf8')
 const refresh=()=>evaluate(['console.log(JSON.stringify(syncGroupIndex(ctx)))'])
 put(rules,old)
 put(path.join(center,accounts.dev.folder,'memory.md'),'私人记忆不分享\n')
 put(first,'# 旧原件\n');put(second,'# 旧原件\n')
 refresh()
 put(first,policy);put(second,notes)
 const cmd=(id,args=[],ok=true,more)=>run(id,[script('group-source'),'--group','development',...args],ok,more)
 const preview=(...args)=>cmd('owner',args)
 const apply=(p,...args)=>cmd('owner',[...args,'--apply','--expect',p.token])
 const resolve=id=>run(id,[script('resolve-rules'),'--lessons'])
 const view=id=>resolve(id).groups?.find(g=>g.id==='development')
 const detail=(who,row,ok=true)=>run(who,[script('source-detail'),'--group','development','--id',row.id,'--version',row.version],ok)
 const digest=()=>hash(JSON.stringify(fs.readdirSync(center,{recursive:true}).sort().map(rel=>{
  const f=path.join(center,rel)
  return [rel,fs.statSync(f).isFile()?hash(fs.readFileSync(f)):null]
 })))
 return {rules,first,second,home,center,accounts,read,put,view,cmd,preview,apply,refresh,detail,digest,run}
}

test('外置原件只读预演，原有规则不得回落。确认后按身份和版本读要点、例外与指定正文',t=>{
 const x=world(t)
 const before=x.digest()
 const start=x.view('dev')
 assert.equal(start.pendingRefresh,true)
 assert.ok(!start.rules?.includes('旧要求仅供核对'))
 const p=x.preview()
 assert.ok(!JSON.stringify(p).includes('保留个人项目'))
 assert.equal(x.digest(),before)
 for(const who of ['main','other','dev','review'])x.cmd(who,[],false)
 x.cmd('dev',['--apply','--expect',p.token],false)
 assert.equal(x.digest(),before)
 assert.equal(x.apply(p).changed,true)
 assert.equal(x.apply(p).changed,false)
 assert.equal(x.read(x.rules),old)
 const dev=x.view('dev'),qa=x.view('qa'),owner=x.view('owner')
 assert.equal(dev.pendingRefresh,false)
 assert.equal(dev.version,qa.version)
 assert.deepEqual(qa.rules,dev.rules)
 assert.equal(dev.rules.filter(s=>s==='先查范围再处理').length,1)
 assert.ok(!dev.rules.includes('旧要求仅供核对'))
 assert.ok(dev.experiences.some(r=>r.text==='复跑日志可供对照'&&!r.authorizesAction))
 assert.ok(dev.exceptions.some(r=>r.text==='未登记的分支单独复核'))
 assert.equal(x.view('other'),undefined)
 assert.doesNotMatch(JSON.stringify(dev),/仅主管可查看|主管复核摘要|只供主管|私人记忆|保留个人项目|这里是详情/)
 assert.equal(owner.references.filter(r=>r.id==='work1'||r.id==='work2').length,2)
 assert.ok(dev.references.every(r=>r.scope==='group'))
 const a=dev.references.find(r=>r.id==='flow1'),b=owner.references.find(r=>r.id==='own1')
 assert.ok(a&&b)
 assert.equal(a.source,'D01')
 assert.equal(a.kind,'rule')
 const detail=x.detail('qa',a)
 assert.match(detail.detail,/这里是详情/)
 assert.doesNotMatch(detail.detail,/独立依据|主管/)
 assert.equal(detail.authorizesAction,false)
 assert.match(x.detail('owner',b).detail,/仅主管可查看/)
 for(const who of ['dev','review','other'])x.detail(who,b,false)
 x.detail('other',a,false)
 x.refresh();x.refresh()
 const twice=x.view('qa')
 assert.equal(twice.version,dev.version)
 assert.deepEqual(twice.references,dev.references)
 assert.equal(twice.experiences.filter(r=>r.id==='case1').length,1)
 assert.equal(twice.rules.filter(s=>s==='先查范围再处理').length,1)
 const page=x.read(path.join(path.dirname(x.first),'共享经验.md'))
 assert.equal(page.split('先查范围再处理').length,2)
 assert.doesNotMatch(page,/这里是详情|私人记忆|主管复核摘要|只供主管|旧要求仅供核对/)
 assert.equal(x.read(x.first),policy);assert.equal(x.read(x.second),notes)
})

test('原件换版、撤销、缺件和越权均停发。原文恢复不可复活已撤销的确认',t=>{
 const x=world(t)
 const p=x.preview()
 x.put(x.first,policy.replace('这里是详情','修订过的详情'))
 x.cmd('owner',['--apply','--expect',p.token],false)
 x.apply(x.preview())
 const oldRef=x.view('dev').references.find(r=>r.id==='flow1')
 x.put(x.first,policy.replace('先查范围再处理','先核新范围再处理'))
 assert.ok(x.view('qa').pendingRefresh)
 x.detail('dev',oldRef,false)
 const next=x.preview()
 x.apply(next)
 assert.ok(x.view('qa').rules.includes('先核新范围再处理'))
 x.detail('dev',oldRef,false)
 fs.renameSync(x.second,x.second+'.held')
 assert.ok(x.view('qa').pendingRefresh)
 x.cmd('owner',[],false)
 fs.renameSync(x.second+'.held',x.second)
 const revoke=x.preview('--revoke')
 x.cmd('review',['--revoke','--apply','--expect',revoke.token],false)
 x.apply(revoke,'--revoke')
 assert.ok(!x.view('dev').rules?.includes('先核新范围再处理'))
 x.cmd('owner',['--apply','--expect',next.token],false)
 x.put(x.first,policy)
 x.refresh()
 assert.ok(!x.view('qa').rules?.includes('旧要求仅供核对'))
 assert.equal(x.read(x.rules),old)
})

test('清理只处理唯一同文同范围规则，原始字节可恢复，人工改动受保护',t=>{
 const x=world(t)
 const initial=old.replaceAll('\n','\r\n')
 x.put(x.rules,initial)
 const p=x.preview('--prune')
 assert.equal(p.pruneCount,1)
 assert.deepEqual(p.lines.filter(r=>r.prune).map(r=>r.line),[4])
 assert.equal(x.read(x.rules),initial)
 x.apply(p,'--prune')
 assert.equal(x.apply(p,'--prune').changed,false)
 const trimmed=initial.replace('- 先查范围再处理\r\n','')
 assert.equal(x.read(x.rules),trimmed)
 const back=['--rollback',p.token],confirm=x.preview(...back)
 const before=x.digest()
 x.cmd('owner',[...back,'--expect',confirm.token],false)
 assert.equal(x.digest(),before)
 x.put(x.rules,trimmed+'后补工单\r\n')
 x.cmd('owner',[...back,'--apply','--expect',confirm.token],false)
 assert.equal(x.read(x.rules),trimmed+'后补工单\r\n')
 x.put(x.rules,trimmed)
 assert.equal(x.apply(confirm,...back).changed,true)
 assert.equal(x.apply(confirm,...back).changed,false)
 assert.equal(x.read(x.rules),initial)
 assert.equal(x.read(x.first),policy)
 assert.equal(x.read(x.second),notes)
 x.cmd('owner',['--prune','--apply','--expect',p.token],false)
 const folder=path.join(x.center,'state/group-sources/development')
 assert.equal(JSON.parse(x.read(path.join(folder,'grant.json'))).active,false)
 const audit=x.read(path.join(folder,'operations',p.token+'.json'))
 assert.doesNotMatch(audit,/保留个人项目|留作工作记录|主管复核摘要/)
})
test('未另写个人规则时，仍可只维护外置原件。旧节缺失不允许清理',t=>{
 const x=world(t)
 fs.renameSync(x.rules,x.rules+'.isolated')
 const p=x.preview()
 x.cmd('owner',['--prune'],false)
 assert.equal(x.apply(p).changed,true)
 assert.equal(x.view('dev').rules.filter(v=>v==='先查范围再处理').length,1)
 assert.equal(fs.existsSync(x.rules),false)
 assert.equal(x.read(x.rules+'.isolated'),old)
 const revoked=x.preview('--revoke')
 const before=x.digest()
 x.cmd('owner',['--revoke','--expect',revoked.token],false)
 assert.equal(x.digest(),before)
 x.apply(revoked,'--revoke')
 assert.ok(x.view('dev').disabled)
 assert.equal(fs.existsSync(x.rules),false)
})

test('同组重号、同范围重复、候选和含敏感信息的摘要不通过预演',t=>{
 const x=world(t)
 for(const more of [
  '### 共享 rule flow1 group\n- 要点：其他内容',
  '### 共享 rule retry group\n- 要点：先查范围再处理',
  '### 共享 rule test1 group\n- 要点：候选未确认',
  '### 共享 rule test2 group\n- 要点：个人记忆',
  '### 共享 experience bad1 group\n- 要点：范围错误',
  '### 共享 rule bad2 group\n- 要点：甲\n- 要点：乙'
 ]){
  x.put(x.first,policy+more+'\n')
  const stamp=x.digest()
  x.cmd('owner',[],false)
  assert.equal(x.digest(),stamp)
 }
})

test('原件仍在，成员被停用后须按当前权限复核，其他成员仍可读',t=>{
 const x=world(t)
 x.apply(x.preview())
 x.refresh()
 const d=x.view('qa').references.find(r=>r.id==='flow1')
 const file=path.join(x.center,'global/retired-sessions.json')
 x.put(file,JSON.stringify({schema:1,items:[{platform:'codex',key:x.accounts.qa.key}]}))
 x.detail('qa',d,false)
 assert.match(x.detail('dev',d).detail,/这里是详情/)
 const groups=path.join(x.center,'global/session-groups.json')
 const data=JSON.parse(x.read(groups))
 data.groups[0]={id:'development',owner:x.accounts.review.key,members:[x.accounts.owner.key]}
 x.put(groups,JSON.stringify(data))
 x.cmd('owner',[],false)
 x.detail('dev',d,false)
})

for(const point of ['before','commit','foreign'])test('清理异常与重启 '+point,t=>{
 const x=world(t),p=x.preview('--prune')
 const file=path.join(x.home,'fault.cjs'),hit=path.join(x.home,'hit.txt')
 const grant=path.join(x.center,'state/group-sources/development/grant.json')
 x.put(file,[
  "const fs=require('node:fs'),move=fs.renameSync,{POINT,RULES,GRANT,HIT}=process.env",
  "fs.renameSync=(a,b)=>{",
  " if(a===(POINT==='before'?RULES:GRANT)&&!fs.existsSync(HIT)){",
  "  fs.writeFileSync(HIT,'hit',{flag:'wx'})",
  "  if(POINT==='foreign')fs.appendFileSync(RULES,'人工补记')",
  "  throw Object.assign(Error('EIO'),{code:'EIO'})",
  " } return move(a,b)",
  "}"
 ].join('\n'))
 x.cmd('owner',['--prune','--apply','--expect',p.token],false,{
  NODE_OPTIONS:'--require="'+file.split(path.sep).join('/')+'"',RULES:x.rules,POINT:point,GRANT:grant,HIT:hit})
 assert.equal(x.read(hit),'hit')
 assert.equal(JSON.parse(x.read(grant)).active,false)
 assert.ok(!x.view('dev').rules?.includes('先查范围再处理'))
 assert.equal(x.read(x.first),policy)
 if(point==='foreign'){
  const expected=old.replace('- 先查范围再处理\n','')+'人工补记'
  assert.equal(x.read(x.rules),expected)
  x.cmd('owner',['--prune','--apply','--expect',p.token],false)
  assert.equal(x.read(x.rules),expected)
 }else{
  assert.equal(x.read(x.rules),old)
  assert.equal(x.apply(p,'--prune').changed,true)
  assert.equal(x.apply(p,'--prune').changed,false)
  assert.equal(x.read(x.rules),old.replace('- 先查范围再处理\n',''))
 }
})

test('缺原件仍可撤销，丢失审核记录或回填旧登记不能复活，重试不增加操作',t=>{
 const x=world(t),p=x.preview()
 x.apply(p)
 x.refresh()
 const base=path.join(x.center,'state/group-sources/development')
 const grant=path.join(base,'grant.json'),audit=path.join(base,'operations',p.token+'.json')
 const saved=x.read(grant),r=x.view('qa').references.find(i=>i.id==='flow1')
 const stopped=()=>{
  const view=x.view('dev')
  assert.ok(view.pendingRefresh||view.disabled)
  assert.ok(!view.rules?.includes('先查范围再处理'))
  x.detail('qa',r,false)
 }
 for(const f of [audit,grant]){
  fs.renameSync(f,f+'.held')
  stopped()
  fs.renameSync(f+'.held',f)
 }
 fs.renameSync(x.first,x.first+'.held')
 const rev=x.preview('--revoke')
 assert.equal(x.apply(rev,'--revoke').changed,true)
 const stamp=x.digest()
 assert.equal(x.apply(rev,'--revoke').changed,false)
 assert.equal(x.digest(),stamp)
 fs.renameSync(x.first+'.held',x.first)
 stopped()
 assert.equal(JSON.parse(x.read(path.join(base,'superseded',p.token+'.json'))).previous,p.token)
 x.put(grant,saved)
 stopped()
 x.cmd('owner',['--apply','--expect',p.token],false)
 stopped()
})

test('附属例外跨空行不拆开，受控清理及回退逐字节可复核',t=>{
 const x=world(t)
 const line='- 先查范围再处理'
 const sample=old.replace(line,line+'\n\n  例外：试用项目必须另行复核，不能按此执行。')
 x.put(x.rules,sample)
 const preview=x.preview('--prune')
 const result=preview.lines.find(l=>l.line===4)
 x.apply(preview,'--prune')
 const same=x.read(x.rules)===sample
 t.diagnostic(JSON.stringify({line:result.line,pruneCount:preview.pruneCount,prune:result.prune,kept:same}))
 assert.equal(preview.pruneCount,0)
 assert.equal(result.prune,false)
 assert.equal(same,true)
 assert.equal(x.apply(preview,'--prune').changed,false)
 const rollback=['--rollback',preview.token],p=x.preview(...rollback)
 x.apply(p,...rollback);assert.equal(x.apply(p,...rollback).changed,false)
 assert.equal(x.read(x.rules),sample)
 for(const suffix of ['续段说明','  - 子项','\t保留依据','1. 证据见原件','- 例外：外部项保留','* 条件：须先核对','> 依据另见附录',
  '<!-- 说明 -->','<!--\n- 其他\n-->','~~~md\n- 示例\n~~~','\x60\x60\x60\n示例\n\x60\x60\x60','### 例外\n本条另有条件']){
  const original=old.replace(line,line+'\n\n\n'+suffix).replaceAll('\n','\r\n')
  x.put(x.rules,original)
  assert.equal(x.preview('--prune').pruneCount,0,suffix)
  assert.equal(x.read(x.rules),original)
 }
 const independent=old.replace(line,line+'\n\n').replaceAll('\n','\r\n')
 x.put(x.rules,independent)
 const confirmed=x.preview('--prune')
 assert.equal(confirmed.pruneCount,1)
 x.put(x.rules,sample)
 x.cmd('owner',['--prune','--apply','--expect',confirmed.token],false)
 assert.equal(x.read(x.rules),sample)
 x.put(x.rules,independent)
 x.apply(confirmed,'--prune')
 assert.equal(x.read(x.rules),independent.replace(line+'\r\n',''))
 const back=['--rollback',confirmed.token],r=x.preview(...back)
 x.apply(r,...back);assert.equal(x.apply(r,...back).changed,false)
 assert.equal(x.read(x.rules),independent)
})

const draft='### 共享 rule hidden group\n- 要点：仅适用于另一个测试环境\n草拟正文'
test('多行注释中的草稿在预演、确认和刷新后均不可见',t=>{
 const x=world(t)
 const input=policy+'\n<!--\n'+draft+'\n-->\n'
 x.put(x.first,input)
 const p=x.preview()
 x.apply(p);x.refresh();x.refresh()
 const v=x.view('qa')
 t.diagnostic(JSON.stringify({hidden:p.items.some(i=>i.id==='hidden'),leaked:v.rules.includes('仅适用于另一个测试环境')}))
 assert.ok(!p.items.some(i=>i.id==='hidden'))
 assert.ok(v.rules.includes('先查范围再处理'))
 assert.doesNotMatch(JSON.stringify(v),/hidden|草拟正文|另一个测试环境/)
 assert.doesNotMatch(x.read(path.join(path.dirname(x.first),'共享经验.md')),/草拟正文|另一个测试环境/)
 assert.equal(x.read(x.first),input)
})

test('可见正文隔离注释、匹配围栏和跨节详情，歧义拒绝且旧版失效',t=>{
 const x=world(t)
 const body=policy.replace('这里是详情','第一段\n<!-- 草稿\n## 隐藏标题\n'+draft+'\n-->\n第二段\n~~~~md\n~~~\n'+draft+'\n~~~~\n第三段')
 x.put(x.first,body)
 const p=x.preview()
 x.apply(p);x.refresh()
 const ref=x.view('qa').references.find(i=>i.id==='flow1')
 const d=x.detail('qa',ref)
 assert.match(d.detail,/第一段[\s\S]*第二段[\s\S]*第三段/)
 assert.doesNotMatch(d.detail,/草拟|隐藏|hidden|另一|~~~|<!--/)
 const oldGrant=x.read(path.join(x.center,'state/group-sources/development/grant.json'))
 for(const malformed of ['<!--','<!-- 已开\n<!-- 又开 -->','-->','~~~md\n'+draft+'\n\x60\x60\x60',
  '\x60\x60\x60\x60\n'+draft+'\n\x60\x60\x60','<!-- --> 正文','正文<!-- 未知范围 -->']){
  x.put(x.first,body+'\n'+malformed)
  const before=x.digest()
  x.cmd('owner',[],false)
  x.cmd('owner',['--apply','--expect',p.token],false)
  x.detail('qa',ref,false)
  assert.ok(x.view('qa').pendingRefresh)
  assert.equal(x.digest(),before)
 }
 x.put(x.first,policy.replace('- 要点：先查范围再处理','<!--\n- 要点：先查范围再处理\n-->'))
 x.cmd('owner',[],false)
 assert.ok(x.view('qa').pendingRefresh)
 assert.equal(x.read(path.join(x.center,'state/group-sources/development/grant.json')),oldGrant)
 x.put(x.first,policy.replace('这里是详情','附件已换版'))
 x.detail('qa',ref,false)
 x.apply(x.preview())
 x.detail('qa',ref,false)
})

test('无确认时隐藏标题不构成授权，旧共享页须依可见正文重新建立',t=>{
 const x=world(t)
 x.put(x.first,'<!--\n'+draft+'\n-->\n~~~~md\n'+draft+'\n~~~~\n')
 x.put(x.second,'# 普通注意事项\n')
 x.put(x.rules,'<!--\n## 组内共享规则\n- 隐藏要求\n-->\n## 组内共享规则\n- 独立要求\n<!--\n- 隐藏草稿\n-->\n~~~~\n~~~\n- 隐藏示例\n~~~~\n- 末项要求\n')
 x.cmd('owner',[],false)
 x.refresh()
 assert.deepEqual(x.view('qa').rules,['独立要求','末项要求'])
 const file=path.join(x.center,'state/group-memory/development-shared.json')
 const page=JSON.parse(x.read(file))
 delete page.visibility
 x.put(file,JSON.stringify(page))
 assert.ok(x.view('qa').pendingRefresh)
 x.refresh()
 assert.deepEqual(x.view('qa').rules,['独立要求','末项要求'])
 x.put(x.first,'<!--\n'+draft)
 x.cmd('owner',[],false)
 assert.ok(x.view('qa').pendingRefresh)
})

// 独立冻结包仅供跨版对照，常规安装和维护不依赖此目录。
if(process.env.KEEPER_FROZEN_SHARED)test('跨版旧误核缓存，当前原件只读复核后停发，维护人重新确认才恢复',t=>{
 const x=world(t)
 const at=file=>path.join(process.env.KEEPER_FROZEN_SHARED,'scripts',file+'.mjs')
 assert.equal(hash(fs.readFileSync(at('memory/group-source'))),'c838b47b129ed605fa797e0019e9ad9774364acc5fceea311edbde576b4b0e51')
 x.put(x.first,policy+'\n<!--\n'+draft+'\n-->\n')
 const run=(...args)=>x.run('owner',[at('group-source'),'--group','development',...args])
 const p=run()
 assert.ok(p.items.some(i=>i.id==='hidden'))
 assert.equal(run('--apply','--expect',p.token).changed,true)
 const sync=['--input-type=module','-e',[
  "import {paths} from "+JSON.stringify(pathToFileURL(at('engine/core')).href),
  "import {syncGroupIndex} from "+JSON.stringify(pathToFileURL(at('reports/group-index')).href),
  "console.log(JSON.stringify(syncGroupIndex(paths())))"
 ].join('\n')]
 x.run('main',sync)
 const previous=x.run('qa',[at('resolve-rules'),'--lessons']).groups.find(g=>g.id==='development')
 const hidden=previous.references.find(i=>i.id==='hidden')
 assert.ok(previous.rules.includes('仅适用于另一个测试环境'))
 const stamp=x.digest()
 for(const actor of ['dev','qa']){
  const group=x.view(actor)
  assert.equal(group.pendingRefresh,true)
  assert.doesNotMatch(JSON.stringify(group),/hidden|另一个测试环境|旧要求/)
  x.detail(actor,hidden,false)
 }
 x.cmd('owner',['--apply','--expect',p.token],false)
 assert.equal(x.digest(),stamp)
 const safe=x.preview()
 assert.notEqual(safe.token,p.token)
 x.apply(safe);x.refresh()
 const current=x.view('qa')
 assert.notEqual(current.version,previous.version)
 assert.ok(current.rules.includes('先查范围再处理'))
 assert.doesNotMatch(JSON.stringify(current),/hidden|另一个测试环境/)
 x.detail('qa',hidden,false)
})


// 逐次通过独立进程预演、确认和回退。先核实原件及操作结果，再集中比对清退集合，
// 让旧运行包也能留下每个子例的实值，不在第一个偏差处丢失后续证据。
test('同级指代、跨项条件与独立条款的清退须按整节核对，重试及回退保全原字节',t=>{
 const x=world(t),main='- 先查范围再处理',weekly='- 按周归档'
 const one='# 规则\n## 验收\n### 共享 rule flow1 group\n- 要点：先查范围再处理\n这里是详情\n'
 const two=one+'### 共享 rule week1 group\n- 要点：按周归档\n核对工作周期\n'
 const notes='# 注意事项\n'
 x.put(x.second,notes)
 const examples=[
  ['例外',[main,'','- 例外：试用项目不执行上一条。']],
  ['方头例外',[main,'','- 【例外】试用项目不执行上一条。']],
  ['回指范围',[main,'','- 上一条仅适用于正式发布，试用项目除外。']],
  ['条件后置',[main,'','- 仅限本机使用上一条。']],
  ['独立条款',[main,'','- 独立条款：按周归档。'],[2]],
  ['前指下一条',['- 下一条只在测试期执行。','',main]],
  ['隔项回指',[main,'- 独立条款：按周归档。','','- 前两条仅供试用。']],
  ['方头前提',[main,'- 【前提】需负责人复核。']],
  ['强调前提',[main,'','* **前提**：需负责人复核。']],
  ['同级含义不明',[main,'- 具体事项另议。']],
  ['无附属项',[main],[2]],
  ['连续回指',[main,weekly,'','- 前两条仅供试用。'],[],two],
  ['连续独立',[main,weekly],[2,3],two]
 ]
 const actual={},expected={}
 for(const [id,rows,allowed=[],source=one] of examples){
  const sep=source===two?'\r\n':'\n'
  const lines=['## 组内共享规则',...rows]
  const bytes=removed=>Buffer.from(lines.filter((_,i)=>!removed.includes(i+1)).join(sep)+sep)
  const original=bytes([]),raw=()=>fs.readFileSync(x.rules)
  x.put(x.first,source);x.put(x.rules,original)
  const before=x.digest()
  assert.equal(x.preview().pruneCount,0,id)
  const p=x.preview('--prune')
  assert.equal(x.digest(),before,id)
  const selected=p.lines.filter(r=>r.prune).map(r=>r.line)
  const numbered=lines.flatMap((line,i)=>i&&line?[i+1]:[])
  assert.deepEqual(p.lines.map(r=>r.line),numbered,id)
  assert.ok(p.lines.every(r=>typeof r.reason==='string'&&r.reason.trim()),id)
  assert.equal(p.pruneCount,selected.length,id)
  const external=Buffer.concat([original,Buffer.from('- 另行补充的范围说明。\n')])
  x.put(x.rules,external)
  const changed=x.digest()
  x.cmd('owner',['--prune','--apply','--expect',p.token],false)
  assert.equal(x.digest(),changed,id)
  assert.deepEqual(raw(),external,id)
  x.put(x.rules,original)
  const fresh=x.preview('--prune')
  assert.deepEqual(fresh.lines,p.lines,id)
  const applied=x.apply(fresh,'--prune')
  assert.equal(applied.applied,true,id)
  assert.deepEqual(applied.lines,p.lines,id)
  assert.deepEqual(raw(),bytes(selected),id)
  const exact=raw().equals(bytes(allowed))
  assert.equal(x.apply(fresh,'--prune').changed,false,id)
  assert.deepEqual(raw(),bytes(selected),id)
  const back=['--rollback',applied.token],undo=x.preview(...back)
  assert.deepEqual(raw(),bytes(selected),id)
  assert.equal(x.apply(undo,...back).applied,true,id)
  assert.deepEqual(raw(),original,id)
  assert.equal(x.apply(undo,...back).changed,false,id)
  assert.deepEqual(raw(),original,id)
  assert.equal(x.read(x.first),source,id)
  assert.equal(x.read(x.second),notes,id)
  actual[id]=selected;expected[id]=allowed
  t.diagnostic(JSON.stringify({id,review:p.lines.map(r=>[r.line,r.reason]),selected,allowed,exact,staleRejected:true,retryUnchanged:true,restored:true}))
 }
 assert.deepEqual(actual,expected)
})

test('清退锁内复核应看到隔项外改，已提交后手工放回原文不得沿用令牌',t=>{
 const x=world(t)
 const before='\uFEFF## 组内共享规则\r\n- 先查范围再处理\r\n\r\n- 独立条款：按周归档。'
 const note='\r\n- 前两条只在测试期执行。'
 const hit=path.join(x.home,'entered.txt'),hook=path.join(x.home,'check.cjs')
 x.put(x.rules,before)
 const first=x.preview('--prune')
 assert.deepEqual(first.lines.filter(r=>r.prune).map(r=>r.line),[2])
 x.put(hook,[
  "const fs=require('node:fs'),path=require('node:path'),write=fs.writeFileSync",
  "fs.writeFileSync=function(f,...args){",
  " const out=write(f,...args)",
  " if(typeof f==='string'&&path.basename(f)==='maintenance.lock'){",
  "  write(process.env.HIT,'locked',{flag:'wx'})",
  "  fs.appendFileSync(process.env.RULES,process.env.NOTE)",
  " } return out",
  "}"
 ].join('\n'))
 x.cmd('owner',['--prune','--apply','--expect',first.token],false,{
  NODE_OPTIONS:'--require="'+hook.split(path.sep).join('/')+'"',HIT:hit,RULES:x.rules,NOTE:note})
 assert.equal(x.read(hit),'locked')
 assert.equal(x.read(x.rules),before+note)
 assert.equal(fs.existsSync(path.join(x.center,'state/group-sources/development/grant.json')),false)
 const blocked=x.preview('--prune')
 assert.equal(blocked.pruneCount,0)
 assert.match(blocked.lines[0].reason,/第5行/)
 x.put(x.rules,before)
 const p=x.preview('--prune')
 x.apply(p,'--prune')
 const after=before.replace('- 先查范围再处理\r\n','')
 assert.equal(x.read(x.rules),after)
 x.put(x.rules,before)
 const stamp=x.digest()
 x.cmd('owner',['--prune','--apply','--expect',p.token],false)
 assert.equal(x.digest(),stamp)
 x.put(x.rules,after)
 const rollback=['--rollback',p.token]
 x.apply(x.preview(...rollback),...rollback)
 assert.deepEqual(fs.readFileSync(x.rules),Buffer.from(before))
})

test('清退整节复核包括同样在正本出现的指代、明确独立但附带条件及嵌套格式',t=>{
 const x=world(t),main='- 先查范围再处理'
 for(const tail of ['- 前两条只在试用期间执行。','- 独立条款：按周归档，上一条除外。',
  '- **独立条款**：上一条不得用于发布','+ 仅在本机','1) 需复核','- 证据只作存档','- 旧要求仅供核对，但上一条须另议。',
  '  - 【条件】测试项目另核','### 其他\n- 下一项需复核','<!-- 补充 -->','~~~\n普通说明\n~~~']){
  const body='## 组内共享规则\n'+main+'\n\n- 独立条款：按周归档。\n\n'+tail+'\n'
  x.put(x.first,policy+'### 共享 rule extra1 group\n- 要点：前两条只在试用期间执行。\n独立记录\n')
  x.put(x.rules,body)
  const p=x.preview('--prune')
  assert.equal(p.pruneCount,0,tail)
  assert.match(p.lines[0].reason,/第6行/)
  assert.equal(x.read(x.rules),body)
 }
})

if(process.env.KEEPER_FROZEN_PRUNE)test('旧版清退令牌不可续用，原已完成操作仍可核原文字节回退',t=>{
 const x=world(t),at=file=>path.join(process.env.KEEPER_FROZEN_PRUNE,'scripts',file+'.mjs')
 assert.equal(hash(fs.readFileSync(at('memory/source-edit'))),'c205a62c9a06703c74a0fafe6573446bdeb9b461aa360a594f135dc794e94b1b')
 assert.equal(hash(fs.readFileSync(at('memory/shared-markdown'))),'44b01b36f4b882b044fa5db91bff6e982bf5da82274499a79e803e2ebb202eb5')
 const run=(...args)=>x.run('owner',[at('group-source'),'--group','development','--prune',...args])
 const main='- 先查范围再处理\r\n',alone='## 组内共享规则\r\n'+main
 for(const original of [alone,alone+'\r\n- 【例外】试用项目不执行上一条。']){
  x.put(x.rules,original)
  const previous=run()
  assert.equal(previous.pruneCount,1)
  const current=x.preview('--prune')
  assert.equal(current.pruneCount,original===alone?1:0)
  assert.notEqual(previous.token,current.token)
  const initial=x.digest()
  x.cmd('owner',['--prune','--apply','--expect',previous.token],false)
  assert.equal(x.digest(),initial)
  assert.equal(run('--apply','--expect',previous.token).changed,true)
  assert.equal(x.read(x.rules),original.replace(main,''))
  const old=x.digest()
  x.cmd('owner',['--prune','--apply','--expect',previous.token],false)
  assert.equal(x.digest(),old)
  const args=['--rollback',previous.token],back=x.preview(...args)
  assert.equal(x.apply(back,...args).changed,true)
  assert.equal(x.apply(back,...args).changed,false)
  assert.deepEqual(fs.readFileSync(x.rules),Buffer.from(original))
 }
})


// 用安装入口核对同文、独立标签和多行指代。编号对应下列输入顺序，日志不输出原文。
test('并列指代和区间不能借同文或独立标签清退，确认与回退保持原字节',t=>{
 const x=world(t),lead='先查范围再处理',peer='按周归档。'
 const a='- '+lead,b='* '+peer,anchor='## 组内共享规则'
 const local='仅在试用期执行该要求。',limit='该要求仅在试用期间执行。'
 const copy='- 独立条款：保存本地副本。',pair='第2、3行只能用于测试。'
 const cases=[
  {items:[a,'','- '+local],grant:local,stop:4},
  {items:[a,'','- 独立条款：'+limit],stop:4},
  {items:[a,b,'','- 独立条款：第2、3行只能用于测试。'],stop:5},
  {items:[a,'- '+limit],grant:limit,stop:3},
  {items:[a,b],take:[2,3]},
  {items:[a,'','- 独立条款：保存本地副本。'],take:[2]},
  {items:[a,b],owner:true,take:[3]},
  {items:[a,b,'- 独立条款：第2至3行须另核。'],stop:4},
  {items:[a,b,'','* 独立条款：第２—３行另有约定。'],stop:5},
  {items:['* 独立条款：后述两项须先复核。','',a,b],stop:2},
  {items:[a,b,'','- 独立条款：上述两项须先复核。'],stop:5},
  {items:[a,'- 独立条款：该要求执行前先复核。'],stop:3},
  // 13–25 在下一组。交换相对位置、指代行及范围写法，并检查前后隔项时的全节判定。
  {id:26,items:['- '+limit,a],grant:limit,stop:2},
  {id:27,items:['- '+local,'',a],grant:local,stop:2},
  {id:28,items:['- 独立条款：'+limit,'',a],stop:2},
  {id:29,items:[a,'',b,'- 针对随后要求，仅启用一天。'],stop:5},
  {id:30,items:['- 前两项试用期不得执行。','',copy,'',a],stop:2},
  {id:31,items:['- 独立条款：'+pair,b,'',a],stop:2},
  {id:32,items:[a,b,'','- 独立条款：第2至3行只能用于测试。'],stop:5},
  {id:33,items:[a,b,'','- 独立条款：第2-3行只能用于测试。'],stop:5},
  {id:34,items:[a,b,'','- 独立条款：第2至第3行只能用于测试。'],stop:5},
  {id:35,items:['- 独立条款：第4、5行只能用于测试。','',b,a],stop:2},
  {id:36,items:[a,b,'- '+pair],grant:pair,stop:4},
  {id:37,items:[a,copy,'- '+limit],grant:limit,stop:4},
  {id:38,items:['- '+limit,copy,a],grant:limit,stop:2},
  {id:39,items:[b,a],take:[2,3]}
 ]
 const mismatch=[],read=()=>fs.readFileSync(x.rules)
 const entry=(id,summary,scope='group')=>'### 共享 rule '+id+' '+scope+'\n- 要点：'+summary+'\n核验详情\n'
 const basis='# 共享依据\n'+entry('flow1',lead)+entry('week1',peer)
 const notes='# 合成说明\n'
 x.put(x.second,notes)
 for(const [index,{items,grant,owner,stop,take=[]}] of cases.entries()){
  const id=cases[index].id??(index+1),lines=[anchor,...items]
  const file=omit=>Buffer.from('\uFEFF'+lines.filter((_,i)=>!omit.includes(i+1)).join('\r\n')+'\r\n')
  const original=file([]),source=basis+(grant?entry('case1',grant):owner?entry('local1',lead,'owner'):'')
  x.put(x.rules,original);x.put(x.first,source)
  const stamp=x.digest(),ordinary=x.preview(),p=x.preview('--prune')
  assert.equal(ordinary.pruneCount,0,id)
  assert.equal(x.digest(),stamp,id)
  const review=p.lines.map(r=>r.line),selected=p.lines.filter(r=>r.prune).map(r=>r.line)
  assert.deepEqual(review,items.flatMap((v,i)=>v?[i+2]:[]),id)
  assert.equal(selected.length,p.pruneCount,id)
  assert.ok(p.lines.every(r=>r.reason?.trim()),id)
  const primary=p.lines.find(r=>r.line===lines.indexOf(a)+1)
  const reason=stop?primary.reason.includes('第'+stop+'行'):owner?/范围/.test(primary.reason):primary.prune
  const modified=Buffer.concat([original,Buffer.from('- 第2行新增限制。\r\n')])
  x.put(x.rules,modified)
  const edited=x.digest()
  x.cmd('owner',['--prune','--apply','--expect',p.token],false)
  assert.equal(x.digest(),edited,id)
  assert.deepEqual(read(),modified,id)
  x.put(x.rules,original)
  const fresh=x.preview('--prune')
  assert.deepEqual(fresh.lines,p.lines,id)
  const committed=x.apply(fresh,'--prune')
  assert.deepEqual(committed.lines,p.lines,id)
  assert.equal(committed.applied,true,id)
  const final=read(),exact=final.equals(file(take))
  assert.deepEqual(final,file(selected),id)
  assert.equal(x.apply(fresh,'--prune').changed,false,id)
  assert.deepEqual(read(),final,id)
  const back=['--rollback',committed.token],undo=x.preview(...back)
  assert.deepEqual(read(),final,id)
  assert.equal(x.apply(undo,...back).applied,true,id)
  assert.deepEqual(read(),original,id)
  assert.equal(x.apply(undo,...back).changed,false,id)
  assert.deepEqual(read(),original,id)
  assert.equal(x.read(x.first),source,id)
  assert.equal(x.read(x.second),notes,id)
  if(id>=26){
   const def=x.preview(),approved=x.apply(def)
   assert.equal(approved.pruneCount,0,id)
   assert.deepEqual(read(),original,id)
   const revert=['--rollback',approved.token]
   x.apply(x.preview(...revert),...revert)
   assert.deepEqual(read(),original,id)
  }
  const reasonLines=p.lines.map(r=>Number(/^第(\d+)行/.exec(r.reason)?.[1]??0))
  t.diagnostic(JSON.stringify({id,review,stop:stop??0,reasonLines,reason,selected,take,exact,defaultCount:ordinary.pruneCount,staleRejected:true,retryStable:true,restored:true}))
  if(!reason||!exact||JSON.stringify(selected)!==JSON.stringify(take))mismatch.push(id)
 }
 // 合法两项默认确认仅登记，不改旧件。独立核实后才回退本次登记。
 x.put(x.first,basis)
 const plain=Buffer.from('\uFEFF'+[anchor,a,b].join('\r\n')+'\r\n')
 x.put(x.rules,plain)
 const p=x.preview(),ok=x.apply(p)
 assert.equal(ok.pruneCount,0)
 assert.equal(x.apply(p).changed,false)
 assert.deepEqual(read(),plain)
 const back=['--rollback',ok.token]
 x.apply(x.preview(...back),...back)
 assert.deepEqual(read(),plain)
 assert.deepEqual(mismatch,[])
})


test('并列指代相邻结构：正文可见、同文同域和整节独立缺一仍保留',t=>{
 const x=world(t),a='- 先查范围再处理',b='* 按周归档。'
 const both='试用期间不执行这两项。'
 const common='# 核验\n### 共享 rule flow1 group\n- 要点：先查范围再处理\n例句\n'+
  '### 共享 rule week1 group\n- 要点：按周归档。\n说明\n'
 x.put(x.second,'# 其他说明\n')
 const rows=[
  [[a,'','   按照临时通知补核。']],
  [['- 针对随后要求，仅启用一天。','',b,a]],
  [[a,'','- 独立条款：保存本地副本。','','- 前两项试用期不得执行。']],
  [[a,b,'','- '+both],'### 共享 rule peer1 group\n- 要点：'+both+'\n另外核实\n'],
  [[a,'- 是否用于测试由维护人另定。']],
  [[a,'  + 附加提示']],
  [[a,a]],
  [[a],'### 共享 rule private1 owner\n- 要点：先查范围再处理\n另有范围\n'],
  [[a,'~~~md','- 限制要点','~~~']],
  [['<!--',a,'-->',b]],
  [[a,'## 组内共享规则',b]],
  [[a,b,'- 独立条款：第2行仅在测试期有效。']],
  [[a,'### 附注','- 限制上句。']]
 ]
 const missed=[]
 for(const [index,[items,extra='']] of rows.entries()){
  const id=index+13
  x.put(x.first,common+extra)
  x.put(x.rules,['\uFEFF## 组内共享规则',...items,''].join('\r\n'))
  const before=x.digest(),p=x.preview('--prune')
  const exact=x.digest()===before
  assert.ok(exact,id)
  assert.ok(p.lines.length&&p.lines.every(r=>r.line>1&&r.reason?.trim()),id)
  const selected=p.lines.filter(r=>r.prune).map(r=>r.line)
  const original=fs.readFileSync(x.rules)
  assert.equal(x.preview().pruneCount,0)
  const applied=x.apply(p,'--prune')
  assert.deepEqual(fs.readFileSync(x.rules),original)
  assert.equal(x.apply(p,'--prune').changed,false)
  const rollback=['--rollback',applied.token]
  x.apply(x.preview(...rollback),...rollback)
  assert.deepEqual(fs.readFileSync(x.rules),original)
  t.diagnostic(JSON.stringify({id,review:p.lines.map(r=>r.line),selected,exact,retryStable:true,restored:true}))
  if(p.pruneCount||selected.length)missed.push(id)
 }
 assert.deepEqual(missed,[])
})

test('当前助手的依据只可缩小维护范围，无法覆盖歧义和前后文',t=>{
 const x=world(t),p=x.preview(),prior=x.digest(),a=path.join(x.home,'判断.json')
 const draft={schema:1,intent:'memory',source:p.sourceProof,facts:['旧节同时出现两种适用范围'],requirements:['保留限制及说明'],
  inferences:['可能有交叉引用'],evidence:['对照本次原件及完整上下文'],unknowns:[],conflicts:['存在未定范围']}
 const choose=(d)=>x.put(a,JSON.stringify({...draft,...d}))
 const args=['--analysis',a]
 choose({})
 x.cmd('owner',args,false)
 choose({source:'a'.repeat(64),conflicts:[]})
 x.cmd('owner',args,false)
 choose({conflicts:[],approval:true})
 x.cmd('owner',args,false)
 choose({conflicts:[]})
 const q=x.preview(...args)
 assert.equal(q.assessment.authorization,false)
 assert.equal(q.pruneCount,0)
 choose({requirements:['先核完整原文'],conflicts:[]})
 x.cmd('owner',[...args,'--apply','--expect',q.token],false)
 assert.equal(x.digest(),prior)
 const now=x.preview(...args)
 x.apply(now,...args)
 assert.equal(x.read(x.rules),old)
 assert.ok(x.view('dev'))
})
