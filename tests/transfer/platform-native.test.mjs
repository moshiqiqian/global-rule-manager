import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {platformHint} from '../../scripts/engine/platform-scope.mjs'
import {keyFor,clientFor} from '../../scripts/engine/codex-local.mjs'
import {sha} from '../../scripts/engine/roots.mjs'
import {scope as trainingScope} from '../../scripts/transfer/training-proof.mjs'

const entry=fileURLToPath(new URL('../../scripts/keeper.mjs',import.meta.url))
const raw='demo-native'
const host='demo-host'
const tool='antigravity'
test('Orca 是宿主，工具信号仅筛选候选',()=>{
 const common={ORCA_AGENT_SESSION_ID:host}
 assert.equal(platformHint(undefined,common).platform,null)
 for(const [name,key] of [['antigravity','ANTIGRAVITY_CONVERSATION_ID'],['antigravity','ANTIGRAVITY_SESSION_ID'],
  ['opencode','OPENCODE_SESSION_ID'],['codex','CODEX_THREAD_ID']]){
  const env={...common,[key]:raw}
  assert.deepEqual(platformHint(undefined,env),{platform:name,reason:''})
  assert.ok(platformHint(name,{[key]:raw}).reason)
 }
 const ag={...common,ANTIGRAVITY_CONVERSATION_ID:raw}
 assert.ok(platformHint('codex',ag).reason)
 assert.ok(platformHint(undefined,{...ag,CODEX_THREAD_ID:raw}).reason)
 assert.ok(platformHint(undefined,{...ag,ANTIGRAVITY_SESSION_ID:'other'}).reason)
})
function fixture(t,platform,project=platform==='codex'?'综合':'示例'){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grm-native-'))
 const manager=path.join(dir,'AI管家'),root=path.join(dir,platform),cwd=path.join(root,project)
 const app=path.join(dir,'profile'),home=path.join(app,'orca')
 for(const f of [manager,cwd,home])fs.mkdirSync(f,{recursive:true})
 const db=new DatabaseSync(path.join(home,'agent-session-domain.db'))
 db.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT)')
 db.exec('CREATE TABLE agent_session_store_meta(key TEXT PRIMARY KEY,value TEXT)')
 const native=platform===tool?'ANTIGRAVITY_CONVERSATION_ID':'OPENCODE_SESSION_ID'
 function record(value=raw,workspaceId='workspace',provider=platform,fields={}){
  const handle={agent:provider,transport:'acp',nativeId:value,...fields}
  db.prepare('INSERT OR REPLACE INTO agent_session_records VALUES (?,?)').run(host,JSON.stringify({
   schemaVersion:2,sessionId:host,location:{workspaceId,executionHostId:'local'},provider,
   providerHandleChain:[{handle:{...handle,nativeId:'past'}},{handle}]}))
 }
 record()
 t.after(()=>{
  db.close()
  assert.equal(path.dirname(fs.realpathSync.native(dir)),fs.realpathSync.native(os.tmpdir()))
  fs.rmSync(dir,{recursive:true,force:true})
 })
 const mock=path.join(dir,'host.cjs')
 fs.writeFileSync(mock,`
const f=require('node:fs'),c=require('node:child_process'),e=process.env
const base=process.cwd(),name=require('node:path').basename(base),root={hostId:'local',projectId:'repo:folder',repoId:'folder',path:base}
const worktreeId=name==='综合'?'folder::'+base:'workspace'
if(e.FAIL_FILE){
 const link=f.linkSync
 f.linkSync=(tmp,target)=>{if(target===e.FAIL_FILE)throw Error('isolated failure');return link(tmp,target)}
}
if(e.ARRIVAL){
 const link=f.linkSync
 f.linkSync=(tmp,target)=>{
  link(tmp,target)
  if(target.endsWith('claim.json'))e.CLAIMED='1'
 }
}
for(const m of ['lstatSync','readdirSync','readFileSync','openSync','existsSync','mkdirSync']){
 const fn=f[m]
 f[m]=function(p,...args){
  if(typeof p==='string'&&(p.includes('forbidden')||
   e.BLOCK&&JSON.parse(e.BLOCK).some(x=>p.toLowerCase().startsWith(x.toLowerCase()))))process.exit(77)
  return fn.call(this,p,...args)
 }
}
c.execFileSync=(bin,args)=>{
 if(bin!=='orca'||args.at(-1)!=='--json')throw Error('unexpected tool')
 const cmd=args.slice(0,-1).join(' ')
 const place={kind:'chat',agent:e.MOCK_TOOL,hostId:'local',worktreeId,orcaSessionId:'demo-host'}
 if(e.EMPTY_TITLE)place.title=''
 const responses={
  'agent show orca_session_id:demo-host':{orcaSessionId:e.OUTER||'demo-host',kind:e.KIND||'chat',places:e.DUPLICATE?[place,place]:e.SELF_HIDDEN?[]:[place]},
  'worktree list':{worktrees:[{...root,id:worktreeId,instanceId:e.INSTANCE||'one',isArchived:false,
   isMainWorktree:true,displayName:name,projectHostSetupId:'setup'}]},
  'project list':{projects:[{id:root.projectId,kind:'folder',sourceRepoIds:['folder'],displayName:name}]},
  'project setups --host local':{setups:[{...root,id:'setup',kind:'folder',setupState:'ready'}]}
 }
 if(e.SIX){
  const value=require(e.SIX)(args.slice(0,-1),responses,base)
  if(value!==undefined)return JSON.stringify({ok:true,result:value})
 }
 if(!responses[cmd])throw Error('unexpected command')
 return JSON.stringify({ok:true,result:responses[cmd]})
}
require('node:module').syncBuiltinESMExports()
`)
 function run(args,overrides={},ok=true,base=root){
  const env={HOME:dir,USERPROFILE:dir,SystemRoot:process.env.SystemRoot,APPDATA:app,ORCA_USER_DATA_PATH:home,
   ORCA_AGENT_SESSION_ID:host,[native]:raw,MOCK_TOOL:platform,...overrides}
  const r=spawnSync(process.execPath,['--no-warnings','--require',mock,entry,...(overrides.DIRECT?[]:['platform']),...args,
   '--workspace',base,'--manager',manager],{cwd,env,encoding:'utf8'})
  assert.equal(r.status,ok?0:1,JSON.stringify([args,r.stderr,r.stdout.slice(0,200)]))
  return ok?JSON.parse(r.stdout):r.stderr
 }
 return {run,manager,cwd,root,record,native,db}
}
// Existing synthetic approvals travel with the issuer's exact source pin.
function grant(put,provider,master,pin,row,access){
 const source='fixture-approval'
 const data={schema:1,...master,access,source,active:true,approved:true,
  projectId:row.projectId,workspace:row.workspace,instanceId:row.instanceId}
 put('global/management/'+provider+'.json',data)
 pin.management={source,active:true,approved:true,sha256:sha(JSON.stringify(data))}
}
function twoRoles(t,project,role='开发'){
 const {run,manager,cwd,root,record,db}=fixture(t,tool,project)
 const workspace=project==='综合'?'folder::'+cwd:'workspace'
 record(raw,workspace)
 const init=run(['init'])
 run(['init','--apply','--expect',init.token])
 const center=path.join(manager,'全局规则管理')
 const put=(rel,value)=>{
  const file=path.join(center,rel)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify({schema:1,...value}))
 }
 const key=(...p)=>sha(p.join('\0')).slice(0,20)
 const row=name=>{
  const own=project===name,id=own?host:'other-host'
  return {id,key:key(tool,own?raw:'other-handle'),name,project:name,platform:tool,workspace:own?workspace:'actual-1',
   path:path.join(root,name),instanceId:own?'one':'instance1',projectId:own?'repo:folder':'repo:folder1',
   duty:'职责-'+name,active:true,verified:true,address:'orca_session_id:'+id,generation:1,history:[]}
 }
 const parent=row('综合'),child=row(role),other=project==='综合'?child:parent
 Object.assign(child,{managerId:parent.id,managerKey:parent.key,managerWorkspace:parent.workspace,manager:'综合/综合'})
 fs.mkdirSync(other.path)
 db.prepare('INSERT INTO agent_session_records VALUES (?,?)').run(other.id,JSON.stringify({
  schemaVersion:2,sessionId:other.id,provider:tool,location:{executionHostId:'local',workspaceId:other.workspace},
  providerHandleChain:[{handle:{transport:'acp',agent:tool,nativeId:'other-handle'}}]}))
 const file=path.join(path.dirname(root),'mock-state.json')
 fs.writeFileSync(file,JSON.stringify({folders:[other.path],chats:{[other.workspace]:{orcaSessionId:other.id,unmounted:true}},calls:0}))
 const env={SIX:fileURLToPath(new URL('./six-host.cjs',import.meta.url))}
 const master={platform:tool,key:parent.key,access:'all-sessions'}
 const rows=[parent,child]
 const pins=rows.map(r=>({key:r.key,platform:tool,scope:'general',day:'2026-01-01',
  ...(r===parent?{label:'综合'}:{label:'其他',project:role})}))
 function write(){
  grant(put,tool,master,pins[0],parent,['find','register','groups'])
  put('global/managed-sessions.json',{entries:pins})
  put('global/retired-sessions.json',{items:[]})
  put('state/client-roster.json',{entries:rows.map(r=>({key:r.key,identity:key('orca',tool,r.id)}))})
  put('management/从对话派单表.json',{schema:2,rows})
 }
 write()
 return {child,parent,master,write,pins,put,center,env,run,file,db}
}
test('本端登记和培训只认本端直属与原件，跨线程、复用凭据和过期授权不能通过',t=>{
 const {child:r,parent,master,pins,put,write,center,env,run,file}=twoRoles(t,'综合')
 r.required='v1'
 r.status='待核'
 const brief=path.join(parent.path,'交代.md'),evidence=path.join(parent.path,'原始回件.json')
 const body='仅核本端 `project` 中文\r\n'
 fs.writeFileSync(brief,body)
 const directory=path.join(center,'platforms',tool,'dispatch','register',tool)
 const role=['--role',r.project]
 const commands={roster:['roster',...role],training:['training',...role],
  brief:['brief',...role,'--file',brief,'--handoff','msg_delivery'],
  evidence:['evidence',...role,'--file',evidence]}
 const apply=(args,token)=>[...args,'--apply','--expect',token]
 const submit=args=>{
  const preview=run(args,env)
  assert.equal(preview.wouldWrite,true,JSON.stringify(preview))
  const result=run(apply(args,preview.token),env)
  assert.equal(result.applied,1)
  assert.equal(result.permissionsGranted||result.sent,false)
  assert.equal(run(args,env).wouldWrite,false)
  return result
 }
 master.platform='codex';write()
 const blocked={...env,BLOCK:JSON.stringify([directory,brief,evidence,path.join(center,'state')])}
 for(const cmd of Object.values(commands)){
  const v=run(cmd,blocked)
  assert.match(v.missing.join(','),/独立管理授权/)
  assert.equal(v.dispatchable,false)
 }
 master.platform=tool;r.managerKey=r.key;write()
 assert.equal(run(commands.roster,env).reusable,false)
 r.managerKey=parent.key;write()
 for(const [dest,empty] of [['global/managed-sessions.json',{entries:[]}],['state/client-roster.json',{entries:[]}],
  ['management/从对话派单表.json',{schema:2,rows:[]}]]){
  put(dest,empty)
  const refused=run(commands.roster,env)
  assert.equal(refused.applied,0)
  assert.equal(refused.registryChanged,false)
  assert.ok(!refused.token&&!refused.dispatchable)
  assert.equal(fs.existsSync(directory),false)
  write()
 }
 put('global/managed-sessions.json',{entries:pins.slice(0,1)})
 assert.equal(run(commands.roster,env).reusable,false)
 write()
 const current=run(commands.roster,env)
 master.revoked=true;write()
 run(apply(commands.roster,current.token),blocked,false)
 assert.equal(fs.existsSync(directory),false)
 delete master.revoked;write()
 const old=path.join(center,'management','从对话派单表.json'),bytes=fs.readFileSync(old)
 const dest=path.join(directory,'00000001.json')
 run(apply(commands.roster,current.token),{...env,FAIL_FILE:dest},false)
 assert.equal(fs.existsSync(dest),false)
 assert.equal(submit(commands.roster).registered,true)
 const plan=run(commands.brief,env)
 assert.equal(plan.bodySha256,sha(body))
 fs.appendFileSync(brief,'不同原件')
 run(apply(commands.brief,plan.token),env,false)
 fs.writeFileSync(brief,body)
 assert.equal(submit(commands.brief).training,false)
 run([...commands.brief.slice(0,-1),'msg_another'],env,false)
 assert.match(run(commands.training,env).status,/待核回执/)
 const d={id:'msg_delivery',from_handle:parent.address,to_handle:r.address,bodySha256:sha(body),status:'delivered',at:'2026-01-01T00:01:00.000Z'}
 const p={id:'msg_student',from_handle:r.address,to_handle:parent.address,replyTo:d.id,at:'2026-01-01T00:02:00.000Z'}
 const v={id:'msg_verdict',actor:parent.address,target:r.address,delivery:d.id,reply:p.id,verdict:'通过',at:'2026-01-01T00:03:00.000Z'}
 const doc={platform:tool,role:r.project,generation:1,instanceId:r.instanceId,version:r.required,delivery:d,reply:p,approval:v}
 const save=changes=>fs.writeFileSync(evidence,JSON.stringify({...doc,...changes}))
 for(const change of [{platform:'codex'},{instanceId:'other'},{generation:2},{version:'v0'},
  {delivery:{...d,bodySha256:sha('已改')}},{reply:{...p,replyTo:undefined,thread_id:d.id}},
  {reply:{...p,replyTo:'msg_other'}},{reply:{...p,from_handle:parent.address}},
  {delivery:{...d,status:'accepted'}},{approval:{...v,id:p.id}},{approval:{...v,actor:r.address}},{approval:undefined}]){
  save(change)
  run(commands.evidence,env,false)
 }
 save({})
 assert.equal(submit(commands.evidence).training,true)
 assert.equal(run(commands.roster,env).wouldWrite,false)
 const q=['find',...role,'--handoff',d.id,'--reply',p.id]
 const status=run([...q,'--summary'],env)
 assert.ok(status.dispatchable&&status.training&&status.correlated)
 assert.equal(run([...q,'--expect',status.version],env).address,r.address)
 assert.equal(run([...q.slice(0,-1),'msg_other'],env).dispatchable,false)
 assert.deepEqual(fs.readFileSync(old),bytes)
 assert.equal(JSON.parse(fs.readFileSync(file)).calls,0)
 assert.equal(fs.readdirSync(directory).length,3)
 assert.ok(fs.readdirSync(directory).every(f=>!fs.readFileSync(path.join(directory,f),'utf8').includes('中文')))
 r.required='v2';write()
 assert.equal(run(q,env).dispatchable,false)
 run([...q,'--expect',status.version],env,false)
 master.revoked=true;write()
 assert.equal(run(q,blocked).dispatchable,false)
})
test('正式派单与原号回信分判，未登记不借权，已验只向本端直属按版本返回地址',t=>{
 const {child:r,parent,master,write,center,env,run,file,db}=twoRoles(t,'综合')
 const blocks=['外置记忆','conversations','state/bindings','state/group-sources','共享记忆']
 env.BLOCK=JSON.stringify(blocks.map(f=>path.join(center,f)))
 const delivery='msg_delivery'
 const msg={id:'msg_response',from_handle:r.address,to_handle:parent.address,thread_id:'msg_parent'}
 const other={...msg,id:'msg_other'}
 const args=['find','--role','开发']
 const check=(m=msg,extra=['--summary'],ok=true,original=delivery)=>
  run([...args,'--handoff',original,'--reply',m.id,...extra],env,ok)
 master.platform='codex';write()
 const waiting=check()
 assert.equal(waiting.position,'registered-unmounted')
 assert.equal(waiting.reusable,false)
 assert.equal(waiting.association,'pending')
 assert.equal(waiting.dispatchable,false)
 assert.doesNotMatch(JSON.stringify(waiting),/不得回传|demo-host|other-host/)
 master.platform=tool;write()
 assert.equal(check().training,false)
 const base={actor:parent.id,workspace:r.workspace,id:r.id,version:'v1',scope:trainingScope(r)}
 const review={delivery,reply:msg.id,verdict:'通过',approval:'approval'}
 Object.assign(r,{required:'v1',version:'v1',status:'已通过',proof:review.approval,history:[
  {...base,status:'已送达待复述',at:'2026-01-01T00:01:00Z',proof:review.delivery},
  {...base,status:'已通过',at:'2026-01-01T00:02:00Z',proof:review.approval,review}]})
 write()
 const view=check()
 assert.equal(view.dispatchable,true,JSON.stringify(view))
 assert.equal(view.association,'direct')
 assert.equal(view.reusable,true)
 assert.equal(run([...args,'--summary'],env).association,'not-requested')
 assert.equal(view.sent,false)
 assert.ok(!view.address)
 assert.equal(check(msg,['--expect',view.version]).address,r.address)
 assert.equal(check(other).reusable,false)
 assert.equal(check(other).dispatchable,false)
 assert.equal(check(msg,['--summary'],true,msg.thread_id).correlated,false)
 assert.equal(check(other,['--summary'],true,msg.thread_id).dispatchable,false)
 check(other,['--expect',view.version],false)
 r.required='v2';write()
 check(msg,['--expect',view.version],false)
 assert.equal(check().dispatchable,false)
 r.required='v1';review.reply=review.delivery;write()
 assert.equal(check().dispatchable,false)
 review.reply=msg.id;r.managerWorkspace='other';write()
 assert.equal(check().dispatchable,false)
 r.managerWorkspace=parent.workspace;r.platform='codex';write()
 assert.equal(check().dispatchable,false)
 r.platform=tool;write()
 db.exec("INSERT INTO agent_session_records SELECT 'secondary',json_set(record_json,'$.sessionId','secondary','$.providerHandleChain[0].handle.nativeId','another-handle') FROM agent_session_records WHERE session_id='other-host'")
 check(msg,['--expect',view.version],false)
 const matched=check()
 assert.equal(matched.position,'registered-unmounted')
 assert.ok(matched.candidate&&matched.reusable&&matched.dispatchable)
 assert.equal(JSON.parse(fs.readFileSync(file)).calls,0)
})
for(const [role,group,id,d1,d2] of [['开发','development','D01','开发与质检/开发与质检规则.md','开发与质检/开发与质检注意事项.md'],
 ['测试','testing','TS01','测试/测试规则.md','测试/测试注意事项.md']]){
 test(role+' 独立主岗按明确本端组权访问，隔离同名他端，撤权不触访',t=>{
  const {child,master,pins,write,put,center,env,run}=twoRoles(t,role,role)
  const foreign='a'.repeat(20)
  pins.push({key:foreign,platform:'codex',scope:'general',label:'综合',day:'2026-01-01'})
  write()
  const own={id:group,owner:child.key,members:[],platform:tool}
  put('global/session-groups.json',{groups:[{id:group,owner:foreign,platform:'codex',members:[]},own]})
  const name='其他-'+child.key,base='conversations/'+tool+'/'+name+'/'
  put('state/bindings/'+tool+'/'+child.key+'.json',{name,label:'其他'})
  put(base+'scope.json',pins[1])
  put(base+'sources.json',{ids:['C01'],local:['RULES.md']})
  put(base+'RULES.md','## 组内共享规则\n- 核对原件\n- 个人记录\n## 其他\n- 不共享')
  put('外置记忆/'+d1,'本端适用')
  put('外置记忆/'+d2,'第二件')
  const none={...env,BLOCK:JSON.stringify(['外置记忆','conversations','state/bindings','state/group-sources','共享记忆'].map(f=>path.join(center,f)))}
  const args=['read','--item',id],shared=['read','--item','group:'+group]
  if(group==='development'){
   run(args,none,false)
   put('state/group-memory/development-members.json',{members:[child]})
  }
  assert.equal(run(args,env).text,'本端适用')
  assert.deepEqual(run(shared,env).document.rules,['核对原件'])
  const summary=run(['read','--summary'],env)
  assert.ok(summary.group&&summary.external&&summary.shared&&!summary.permissionsGranted)
  assert.doesNotMatch(JSON.stringify(summary),/本端适用|核对原件|other-host/)
  put('global/session-groups.json',{groups:[own,own]})
  run(args,none,false)
  put('global/session-groups.json',{groups:[own]})
  master.platform='codex';write()
  run(shared,none,false)
  master.platform=tool;child.managerId='other';write()
  run(args,none,false)
 })
}
test('OpenCode 的原生工具编号必须与当前登记逐字相同',t=>{
 const {record,run}=fixture(t,'opencode')
 const env={MOCK_TOOL:'opencode2',EMPTY_TITLE:'1'}
 assert.equal(run(['status'],env).identity,'pending')
 record(raw,'workspace','opencode2')
 assert.equal(run(['status'],env).identity,'verified')
 assert.equal(run(['status']).identity,'pending')
 assert.equal(run(['status'],{...env,OPENCODE_SESSION_ID:''}).platform,'opencode')
})
for(const platform of [tool,'opencode']){
 test(platform+' 按本人登记预演，换实例或令牌拒绝，重启只复用本人一件',t=>{
  const {run,manager,cwd}=fixture(t,platform)
  const view=run(['status'])
  assert.equal(view.identity,'verified',view.reason)
  assert.equal(view.platform,platform)
  assert.equal(view.workspace,cwd)
  assert.equal(view.readScope,'per-item')
  assert.deepEqual(run(['read','--summary']).missing,['preference','personal','group','external','shared'])
  const plan=run(['init'])
  assert.deepEqual(plan.create,['全局规则/索引.json','binding.json'])
  assert.equal(plan.directories.length,4)
  assert.equal(plan.applied,0)
  const apply=['init','--apply','--expect',plan.token]
  run(apply,{INSTANCE:'replacement'},false)
  assert.deepEqual(fs.readdirSync(manager),[])
  const written=run(apply)
  assert.equal(written.applied,1)
  assert.equal(written.filesWritten,2)
  assert.equal(written.permissionsGranted,false)
  const file=path.join(manager,plan.paths.personal,'binding.json')
  const bytes=fs.readFileSync(file,'utf8')
  assert.equal(bytes.includes(raw),false)
  assert.equal(JSON.parse(bytes).platform,platform)
  const again=run(['init'])
  assert.deepEqual(again.create,[])
  assert.deepEqual(again.directories,[])
  assert.equal(run(['init','--apply','--expect',again.token]).applied,0)
  run(apply,{},false)
  run(['init'],{INSTANCE:'replacement'},false)
  assert.equal(fs.readFileSync(file,'utf8'),bytes)
 })
 test(platform+' 交叉核工具、位置及原生末端，不进 Codex 本人或组读取分支',t=>{
  const {run,root,manager,record,native}=fixture(t,platform)
  for(const env of [{DUPLICATE:'yes'},{MOCK_TOOL:'codex'},{[native]:'past'},{[native]:''},{CODEX_THREAD_ID:raw}]){
   assert.equal(run(['status'],env).identity,'pending')
  }
  assert.equal(run(['status'],{},true,path.join(root,'forbidden')).identity,'pending')
  assert.equal(run(['status','--platform','codex']).identity,'pending')
  assert.equal(run(['read','--item','memory']).pending,true)
  for(const item of ['C01','M02','group:testing','CG01','history','desktop','external:demo'])run(['read','--item',item],{},false)
  record(raw,'wrong')
  assert.equal(run(['status']).identity,'pending')
  record(raw,'workspace','codex')
  assert.equal(run(['status']).identity,'pending')
  for(const bad of [{agent:'codex'},{transport:'other'},{nativeId:null,sessionId:raw},{agent:null,provider:platform}]){
   record(raw,'workspace',platform,bad)
   assert.equal(run(['status']).identity,'pending')
  }
  record('another')
  run(['init'],{},false)
  assert.deepEqual(fs.readdirSync(manager),[])
 })
}

test('已绑定综合从旧入口补六岗，保留手改，按真实工具换根与重入',t=>{
 const {run,manager,cwd,root,record}=fixture(t,tool,'综合')
 record(raw,'folder::'+cwd)
 const bound=run(['init'])
 run(['init','--apply','--expect',bound.token])
 const args=['init','--roles'],legacy=['init','--blank'],env={DIRECT:'1',BLOCK:JSON.stringify([
  path.join(path.dirname(root),'codex'),path.join(path.dirname(root),'opencode'),path.join(manager,'自动任务')])}
 const before=run(legacy,env)
 assert.equal(before.token,run(args).token)
 assert.equal(before.token,run(['init'],env).token)
 assert.equal(before.initialized,true)
 assert.deepEqual(before.create,[])
 assert.deepEqual(before.roles.map(r=>r.role),['综合','开发','质检','测试','杂活','调度'])
 assert.ok(before.roles.every(r=>r.template==='create'))
 assert.deepEqual(fs.readdirSync(cwd),[])
 assert.deepEqual(fs.readdirSync(root),['综合'])
 const file=path.join(cwd,'AGENTS.md')
 fs.writeFileSync(file,'手改保留')
 run([...legacy,'--apply','--expect',before.token],env,false)
 const next=run(args)
 const done=run([...legacy,'--apply','--expect',next.token],env)
 assert.equal(done.filesWritten,5)
 assert.equal(done.permissionsGranted,false)
 assert.equal(done.createdSessions,0)
 assert.ok(done.filesComplete)
 assert.equal(fs.readFileSync(file,'utf8'),'手改保留')
 for(const {role} of done.roles.slice(1)){
  const text=fs.readFileSync(path.join(root,role,'AGENTS.md'),'utf8')
  assert.ok(text.startsWith('# '+role+'\n'))
  assert.match(text,/platform read --item index/)
  assert.doesNotMatch(text,/demo-native|demo-host/)
 }
 const last=run(args)
 assert.equal(run([...args,'--apply','--expect',last.token]).applied,0)
 assert.equal(run(['init','--binding-only']).roles,undefined)
 run(args,{INSTANCE:'changed'},false)
 run(args,env,false,path.join(root,'forbidden'))
})

for(const provider of [tool,'opencode']){
 test(provider+' 无面板本人只用原号及真实末端，工具、实例、目录、归档和多位置拒绝',t=>{
  const {run,native,record,db}=fixture(t,provider)
  const env={SELF_HIDDEN:'1'}
  const status=extra=>run(['status'],{...env,...extra})
  const view=status()
  assert.equal(view.identity,'verified',view.reason)
  assert.equal(view.initialized,false)
  const preview=run(['init'],env)
  assert.equal(preview.applied,0)
  assert.equal(preview.permissionsGranted,false)
  for(const e of [{KIND:'terminal'},{OUTER:'other'},{DUPLICATE:'1'},{[native]:'past'},{[native]:''},{ORCA_ENVIRONMENT:'remote'}]){
   assert.equal(status(e).identity,'pending')
  }
  record(raw,'another')
  assert.equal(status().identity,'pending')
  record(null)
  assert.equal(status().identity,'pending')
  record(raw,'workspace','other')
  assert.equal(status().identity,'pending')
  record()
  db.exec("INSERT INTO agent_session_records SELECT 'copy',json_set(record_json,'$.sessionId','copy') FROM agent_session_records")
  assert.equal(status().identity,'pending')
  db.exec("DELETE FROM agent_session_records WHERE session_id='copy'")
  db.exec("UPDATE agent_session_records SET record_json=json_set(record_json,'$.location.instanceId','stale')")
  assert.equal(status().identity,'pending')
  record()
  db.prepare('INSERT INTO agent_session_store_meta VALUES (?,?)').run('chat.deleted:1',JSON.stringify({sessionIds:[host]}))
  assert.equal(status().identity,'pending')
 })
}
test('无面板五岗已有登记，原生号待核也不重建，不用异根同名，不授职',t=>{
 const {run,cwd,root,record,db}=fixture(t,tool,'综合')
 record(raw,'folder::'+cwd)
 const files=run(['init','--roles'])
 run(['init','--roles','--apply','--expect',files.token])
 const env={SIX:fileURLToPath(new URL('./six-host.cjs',import.meta.url))}
 const state={folders:[],chats:{},calls:0}
 for(const r of files.roles.slice(1)){
  const w='actual-'+state.folders.push(path.join(root,r.role)),id='reg-'+w
  state.chats[w]={orcaSessionId:id,unmounted:true,title:''}
  db.prepare('INSERT INTO agent_session_records VALUES (?,?)').run(id,JSON.stringify({
   schemaVersion:2,sessionId:id,provider:tool,location:{executionHostId:'local',workspaceId:w},
   providerHandleChain:[{handle:{transport:'acp',agent:tool,nativeId:w==='actual-1'?null:'native-'+w}}]}))
 }
 const file=path.join(path.dirname(root),'mock-state.json')
 fs.writeFileSync(file,JSON.stringify(state))
 const scan=()=>run(['init','--native'],env)
 const view=scan()
 assert.equal(view.roles[0].presence,'open')
 assert.equal(view.roles[1].native,'pending')
 assert.ok(view.roles.slice(1).every(r=>r.presence==='registered-unmounted'&&!r.action&&!r.command))
 assert.equal(view.managed,false)
 assert.equal(JSON.stringify(view).includes('reg-actual'),false)
 assert.deepEqual(scan(),view)
 db.prepare('INSERT INTO agent_session_store_meta VALUES (?,?)').run('chat.deleted:1',JSON.stringify({sessionIds:['reg-actual-2']}))
 db.exec("INSERT INTO agent_session_records SELECT 'another',json_set(record_json,'$.sessionId','another','$.providerHandleChain[0].handle.nativeId','native2') FROM agent_session_records WHERE session_id='reg-actual-3'")
 db.exec("UPDATE agent_session_records SET record_json=json_set(record_json,'$.location.workspaceInstanceId','other') WHERE session_id='reg-actual-4'")
 db.exec("UPDATE agent_session_records SET record_json=json_set(record_json,'$.provider','codex') WHERE session_id='reg-actual-5'")
 const conflict=scan()
 assert.ok(conflict.roles.slice(2).every(r=>r.presence==='conflict'&&!r.action&&!r.command))
 db.exec('DROP TABLE agent_session_store_meta')
 assert.ok(scan().roles.every(r=>r.presence==='unknown'&&!r.action&&!r.command))
 assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(state))
})
test('原生六岗只核本端精确位置，既有职责与授权分判，丢回包不重建',t=>{
 const {run,manager,cwd,root,record}=fixture(t,tool,'综合')
 const workspace='folder::'+cwd
 record(raw,workspace)
 const args=['init','--native'],files=['init','--roles']
 const preview=run(files)
 run([...files,'--apply','--expect',preview.token])
 const env={SIX:fileURLToPath(new URL('./six-host.cjs',import.meta.url))}
 const first=run(args,env)
 assert.equal(first.managed,false)
 assert.equal(first.roles[0].chat,'current')
 assert.deepEqual(first.roles.slice(1).map(r=>r.action),Array(5).fill('folder'))
 run([...args,'--apply','--expect',first.token],env,false)
 const state=path.join(path.dirname(root),'mock-state.json')
 assert.equal(fs.existsSync(state),false)
 const key=sha(tool+'\0'+raw).slice(0,20)
 const put=(rel,obj)=>{
  const file=path.join(manager,'全局规则管理',rel)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,JSON.stringify({schema:1,...obj}))
 }
 const pin={platform:tool,key,day:'2026-01-01',label:'综合',scope:'general'}
 grant(put,tool,{key,platform:tool},pin,{projectId:'repo:folder',workspace,instanceId:'one'},['native'])
 put('global/managed-sessions.json',{entries:[pin]})
 put('global/retired-sessions.json',{items:[]})
 put('global/session-groups.json',{groups:[{id:'coordination',owner:key,members:[]}]})
 put('state/client-roster.json',{entries:[{key,identity:sha('orca\0'+tool+'\0'+host).slice(0,20)}]})
 put('management/从对话派单表.json',{rows:[{platform:tool,key,id:host,project:'综合',projectId:'repo:folder',
  path:cwd,workspace,instanceId:'one',name:'综合',address:'orca_session_id:'+host,active:true,verified:true}]})
 const plan=run(args,env)
 assert.equal(plan.managed,true)
 const result=run([...args,'--apply','--expect',plan.token],env)
 assert.equal(result.applied,5,JSON.stringify(result.roles))
 const launch=run(args,env)
 assert.deepEqual(launch.roles.slice(1).map(r=>r.action),Array(5).fill('chat'))
 assert.ok(run(args,{...env,TRUNCATED:'1'}).roles.every(x=>!x.action))
 const done=run([...args,'--apply','--expect',launch.token],{...env,BAD_CHAT:'杂活',LOST:'测试',DETACHED:'1',ARRIVAL:launch.roles[1].role})
 assert.equal(done.roles.filter(r=>r.attempt==='confirmed'&&r.presence==='registered-unmounted').length,2)
 assert.equal(done.createdSessions,2)
 assert.equal(done.roles.filter(r=>r.attempt==='pending').length,3)
 const again=run(args,env)
 assert.ok(again.roles.every(r=>!r.action))
 assert.equal(again.roles[1].presence,'registered-unmounted')
 assert.equal(again.roles.find(r=>r.role==='测试').attempt,'pending')
 assert.equal(run([...args,'--apply','--expect',again.token],env).applied,0)
 assert.equal(JSON.parse(fs.readFileSync(state)).calls,4)
})

test('OpenCode 只在本端补缺，写入中断撤回，分级不依赖派单表',t=>{
 const {run,cwd,manager,root}=fixture(t,'opencode')
 const file=path.join(cwd,'example.json')
 const q={schema:1,order:'grade',requester:'开发',complex:false,simple:true,steps:[],changes:[
  {id:'word',kind:'text',effect:'none',risk:'low',reason:'修改提示语'}]}
 fs.writeFileSync(file,JSON.stringify(q))
 const input=['coordinate','--file',file]
 const view=run(input)
 assert.equal(view.changed,false)
 assert.equal(view.verification[0].grade,'文字')
 run(['coordinate','--file',path.join(root,'forbidden.json')],{},false)
 const plan=run(['init','--roles'])
 const apply=['init','--roles','--apply','--expect',plan.token]
 run(apply,{FAIL_FILE:path.join(root,'测试','AGENTS.md')},false)
 assert.deepEqual(fs.readdirSync(root),['示例'])
 assert.deepEqual(fs.readdirSync(manager),[])
 const done=run(apply)
 assert.equal(done.filesWritten,8)
 assert.equal(done.filesComplete,true)
 assert.equal(run(['init','--roles']).roles.filter(r=>r.template==='preserve').length,6)
 assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(q))
})

test('本人可核但未建绑定时读取公共原件，索引不能赋权，摘要不带私料',t=>{
 const {run,manager}=fixture(t,tool)
 const center=path.join(manager,'全局规则管理')
 const common=path.join(center,'全局规则','AGENTS.md')
 fs.mkdirSync(path.dirname(common),{recursive:true})
 fs.writeFileSync(common,'通用示例')
 const pref=run(['read','--item','preference'])
 assert.equal(pref.text,'通用示例')
 assert.equal(run(['status']).initialized,false)
 const empty=run(['read','--summary'])
 assert.equal(empty.publicVersion,pref.sha256)
 assert.deepEqual(empty.missing,['personal','group','external','shared'])
 const plan=run(['init'])
 run(['init','--apply','--expect',plan.token])
 const guide=path.join(center,plan.index)
 const nav=fs.readFileSync(guide,'utf8')
 assert.doesNotMatch(nav,/通用示例|demo-|[A-Za-z]:|\.{2}/)
 const file=path.join(manager,plan.paths.profile,'memory.md')
 fs.writeFileSync(file,'仅限本人示例')
 const privateRead=run(['read','--item','personal'])
 assert.equal(privateRead.text,'仅限本人示例')
 const summary=run(['read','--summary'])
 assert.equal(summary.personal,true)
 assert.doesNotMatch(JSON.stringify(summary),/示例|memory\.md|demo-|全局规则/)
 assert.equal(JSON.stringify(summary).includes(privateRead.sha256),false)
 const index=run(['read','--item','index'])
 assert.equal(index.map.index,'matched')
 assert.equal(path.resolve(center,index.map.personal),file)
 assert.deepEqual(index.map.groups,[])
 assert.equal(index.map.preference,'全局规则/AGENTS.md')
 fs.writeFileSync(guide,JSON.stringify({personal:'../forbidden',groups:['coordination']}))
 assert.equal(run(['status']).index,'conflict')
 run(['init'],{},false)
 run(['read','--item','CG01'],{},false)
 assert.equal(run(['read','--item','personal']).text,privateRead.text)
 fs.appendFileSync(file,' 改动')
 run(['read','--item','personal','--expect',privateRead.version],{},false)
 fs.mkdirSync(path.join(center,'global'))
 fs.writeFileSync(path.join(center,'global','AGENTS.md'),'不同来源')
 run(['read','--item','preference'],{},false)
 const changed=run(['read','--summary'])
 assert.equal(changed.publicVersion,null)
 assert.equal(changed.personal,true)
})

test('读正文前拒错根，合法根只打开本人及公共原件，未授组不碰同名资料',t=>{
 const {run,manager,root}=fixture(t,tool)
 const center=path.join(manager,'全局规则管理')
 const plan=run(['init'])
 const publicFile=path.join(center,'全局规则','AGENTS.md')
 const own=path.join(manager,plan.paths.profile,'memory.md')
 const strip=path.join(center,'个人记忆','platforms')
 const traps=[path.join(strip,'codex'),path.join(strip,'opencode'),path.join(center,'外置记忆'),
  path.join(center,'共享记忆'),path.join(center,'state'),path.join(center,'platforms','codex'),
  path.join(center,'global','managed-sessions.json')]
 const blocked={BLOCK:JSON.stringify(traps)}
 const write=(file,value)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,value,{flag:'wx'})}
 write(own,'本人可用')
 write(publicFile,' ')
 write(path.join(traps[2],'综合','综合规则.md'),'同名未授权')
 write(path.join(traps[3],'platforms',tool,'共享.md'),'撤权旧记录')
 for(const p of ['codex','opencode'])write(own.replace(path.sep+tool+path.sep,path.sep+p+path.sep),'他端原件')
 const wrong=path.join(root,'forbidden')
 run(['read','--item','personal'],{BLOCK:JSON.stringify([center])},false,wrong)
 assert.equal(run(['read','--summary'],blocked).publicVersion,null)
 fs.writeFileSync(publicFile,'唯一公共正文')
 assert.equal(run(['read','--item','personal'],blocked).text,'本人可用')
 assert.equal(run(['read','--item','preference'],blocked).text,'唯一公共正文')
 assert.deepEqual(run(['read','--summary'],blocked).missing,['group','external','shared'])
 for(const item of ['CG01','M02','group:coordination'])run(['read','--item',item],blocked,false)
})

for(const platform of [tool,'opencode'])test(platform+' 本端职责逐项读取，撤权和换实例不触访目标',t=>{
 const {run,manager,cwd,record,db}=fixture(t,platform,'综合')
 const workspace='folder::'+cwd
 record(raw,workspace)
 const plan=run(['init'])
 run(['init','--apply','--expect',plan.token])
 const center=path.join(manager,'全局规则管理')
 const put=(rel,value)=>{
  const file=path.join(center,rel)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify({schema:1,...value}))
 }
 const code=(...parts)=>sha(parts.join('\0')).slice(0,20)
 const key=code(platform,raw),owner=code(platform,'lead')
 const who=(key,id)=>({platform,key,id,project:'综合',projectId:'repo:folder',path:cwd,workspace,instanceId:'one',
  name:id,address:'orca_session_id:'+id,active:true,verified:true})
 const rows=[who(key,host),who(owner,'lead-host')]
 const pin=key=>({key,day:'2026-01-01',label:'综合',scope:'general',platform})
 const group={id:'coordination',owner,members:[key]}
 const lead=pin(owner)
 grant(put,platform,{key:owner,platform},lead,rows[1],['groups'])
 put('global/managed-sessions.json',{entries:[pin(key),lead]})
 db.prepare('INSERT INTO agent_session_records VALUES (?,?)').run('lead-host',JSON.stringify({
  schemaVersion:2,sessionId:'lead-host',provider:platform,location:{executionHostId:'local',workspaceId:workspace},
  providerHandleChain:[{handle:{transport:'acp',agent:platform,nativeId:'lead'}}]}))
 put('global/retired-sessions.json',{items:[]})
 put('global/session-groups.json',{groups:[group]})
 put('state/client-roster.json',{entries:rows.map(r=>({key:r.key,identity:code('orca',platform,r.id)}))})
 put('management/从对话派单表.json',{rows})
 const name='综合-'+owner,base='conversations/'+platform+'/'+name+'/'
 put('state/bindings/'+platform+'/'+owner+'.json',{label:'综合',name})
 put(base+'scope.json',pin(owner))
 put(base+'sources.json',{ids:['C01','M02'],local:['RULES.md','memory.md']})
 put(base+'RULES.md','## 组内共享规则\n- 核对原件\n- 个人记录\n## 其他\n- 不共享')
 const first='外置记忆/综合/综合规则.md',second='外置记忆/综合/综合注意事项.md'
 put(first,'原件甲')
 put(second,'原件乙')
 put('全局规则/AGENTS.md','公共甲')
 fs.writeFileSync(path.join(manager,plan.paths.profile,'memory.md'),'本人甲')
 const block=(...more)=>({BLOCK:JSON.stringify(['共享记忆','platforms/'+platform+'/groups','conversations/codex',
  '外置记忆/开发与质检',...more].map(p=>path.join(center,p)))})
 const direct=run(['read','--item','CG01'],block(second,base))
 assert.equal(direct.text,'原件甲')
 assert.equal(run(['read','--item','CG01','--expect',direct.version,'--summary'],block()).readable,true)
 const summary=run(['read','--summary'],block())
 assert.deepEqual(summary.missing,[])
 assert.doesNotMatch(JSON.stringify(summary),/原件甲|核对原件|本人甲|demo-|conversations/)
 const shared=run(['read','--item','group:coordination'],block())
 assert.deepEqual(shared.document.rules,['核对原件'])
 assert.equal(shared.document.role,'member')
 const map=run(['read','--item','index'],block()).map
 assert.deepEqual(map.groups[0].sources.map(d=>d.file),[first,second])
 run(['read','--item','D01'],block(),false)
 put(base+'RULES.md','## 组内共享规则\n- 待核\n')
 assert.deepEqual(run(['read','--summary'],block()).missing,['shared'])
 run(['read','--item','group:coordination','--expect',shared.version],block(),false)
 put(second,' ')
 assert.deepEqual(run(['read','--summary'],block(base)).missing,['external','shared'])
 put(second,'原件乙')
 const none=block('外置记忆','conversations','state/bindings','state/group-sources')
 run(['read','--summary'],{...none,INSTANCE:'new'},false)
 put('global/session-groups.json',{groups:[{...group,members:[]}]})
 const missing=run(['read','--summary'],none)
 assert.deepEqual(missing.missing,['group','external','shared'])
 assert.ok(missing.reasons.group)
 run(['read','--item','group:coordination'],none,false)
 put('global/session-groups.json',{groups:[group]})
 put('management/从对话派单表.json',{rows:[{...rows[0],platform:'codex'},rows[1]]})
 run(['read','--item','CG01'],none,false)
 put('management/从对话派单表.json',{rows})
 put('global/retired-sessions.json',{items:[{key}]})
 run(['read','--item','CG01','--expect',direct.version],none,false)
 assert.deepEqual(run(['read','--summary'],none).missing,['group','external','shared'])
})

test('Codex 原登记逐项核实，缺本人文件不挡外置，缺原件不回退生成页',t=>{
 const {run,manager}=fixture(t,'codex')
 const thread='11111111-2222-3333-4444-555555555555',key=keyFor(thread)
 const env={CODEX_THREAD_ID:thread,OPENCODE_SESSION_ID:''}
 const center=path.join(manager,'全局规则管理')
 const put=(rel,obj)=>{
  const file=path.join(center,rel)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,typeof obj==='string'?obj:JSON.stringify({schema:1,...obj}),{flag:'wx'})
 }
 const name='综合-'+key,folder='conversations/codex/'+name+'/'
 const pin={platform:'codex',key,day:'2026-01-01',scope:'general',label:'综合'}
 put('global/managed-sessions.json',{entries:[pin]})
 put('state/client-roster.json',{entries:[{key,identity:clientFor(host)}]})
 put('management/从对话派单表.json',{rows:[]})
 put('global/session-groups.json',{groups:[{id:'coordination',owner:key,members:[]}]})
 put('global/management.json',{platform:'codex',access:'all-sessions',key})
 put('global/retired-sessions.json',{items:[]})
 put('state/bindings/codex/'+key+'.json',{label:'综合',name})
 put(folder+'scope.json',pin)
 put(folder+'sources.json',{ids:['C01','M02'],local:['RULES.md','memory.md']})
 put('global/sources.json',fs.readFileSync(new URL('../../references/lineage.json',import.meta.url),'utf8'))
 const roles=run(['init','--roles'],env)
 assert.equal(roles.platform,'codex')
 assert.equal(roles.roles.length,6)
 assert.equal(roles.applied,0)
 put(folder+'RULES.md','## 组内共享规则\n- 保留核对依据\n## 其他\n- 不应发布')
 put('外置记忆/综合/综合规则.md','示例原件')
 const first=run(['read','--summary'],env)
 assert.deepEqual(first.missing,['preference','personal','external','shared'])
 assert.equal(run(['read','--item','CG01'],env).document.text,'示例原件')
 const item=run(['read','--item','group:coordination'],env)
 assert.equal(item.pending,true)
 put('外置记忆/综合/综合注意事项.md','示例注意事项')
 const second=run(['read','--summary'],env)
 assert.deepEqual(second.missing,['preference','personal'])
 put(folder+'memory.md','本人原记忆')
 const me=run(['read','--item','personal'],env)
 assert.equal(me.document.text,'本人原记忆')
 const active=run(['read','--item','group:coordination','--expect',me.version],env)
 assert.deepEqual(active.document.rules,['保留核对依据'])
 const index=run(['read','--item','index'],env)
 assert.equal(index.map.personal,folder+'memory.md')
 assert.equal(index.map.groups[0].sources[0].file,'外置记忆/综合/综合规则.md')
 run(['read','--item','D01'],env,false)
 fs.writeFileSync(path.join(center,'global/retired-sessions.json'),JSON.stringify({schema:1,items:[{key}]}))
 run(['read','--item','personal','--expect',me.version],env,false)
})
