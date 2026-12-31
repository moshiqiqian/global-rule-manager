import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {platformHint} from '../../scripts/engine/platform-scope.mjs'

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
function fixture(t,platform){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grm-native-'))
 const manager=path.join(dir,'AI管家'),root=path.join(dir,platform),cwd=path.join(root,'示例')
 const app=path.join(dir,'profile'),home=path.join(app,'orca')
 for(const f of [manager,cwd,home])fs.mkdirSync(f,{recursive:true})
 const db=new DatabaseSync(path.join(home,'agent-session-domain.db'))
 db.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT)')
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
const name='示例',base=process.cwd(),root={hostId:'local',projectId:'repo:folder',repoId:'folder',path:base}
for(const m of ['lstatSync','readdirSync','readFileSync','openSync','existsSync','mkdirSync']){
 const fn=f[m]
 f[m]=function(p,...args){
  if(typeof p==='string'&&p.includes('forbidden'))process.exit(77)
  return fn.call(this,p,...args)
 }
}
c.execFileSync=(bin,args)=>{
 if(bin!=='orca'||args.at(-1)!=='--json')throw Error('unexpected tool')
 const cmd=args.slice(0,-1).join(' ')
 const place={kind:'chat',agent:e.MOCK_TOOL,hostId:'local',worktreeId:'workspace',orcaSessionId:'demo-host'}
 const responses={
  'agent show orca_session_id:demo-host':{orcaSessionId:'demo-host',kind:'chat',places:e.DUPLICATE?[place,place]:[place]},
  'worktree list':{worktrees:[{...root,id:'workspace',instanceId:e.INSTANCE||'one',isArchived:false,
   isMainWorktree:true,displayName:name,projectHostSetupId:'setup'}]},
  'project list':{projects:[{id:root.projectId,kind:'folder',sourceRepoIds:['folder'],displayName:name}]},
  'project setups --host local':{setups:[{...root,id:'setup',kind:'folder',setupState:'ready'}]}
 }
 if(!responses[cmd])throw Error('unexpected command')
 return JSON.stringify({ok:true,result:responses[cmd]})
}
require('node:module').syncBuiltinESMExports()
`)
 function run(args,overrides={},ok=true,base=root){
  const env={HOME:dir,USERPROFILE:dir,SystemRoot:process.env.SystemRoot,APPDATA:app,ORCA_USER_DATA_PATH:home,
   ORCA_AGENT_SESSION_ID:host,[native]:raw,MOCK_TOOL:platform,...overrides}
  const r=spawnSync(process.execPath,['--no-warnings','--require',mock,entry,'platform',...args,
   '--workspace',base,'--manager',manager],{cwd,env,encoding:'utf8'})
  assert.equal(r.status,ok?0:1,JSON.stringify([args,r.stderr,r.stdout.slice(0,200)]))
  return ok?JSON.parse(r.stdout):r.stderr
 }
 return {run,manager,cwd,root,record,native}
}
test('OpenCode 的原生工具编号必须与当前登记逐字相同',t=>{
 const {record,run}=fixture(t,'opencode')
 const env={MOCK_TOOL:'opencode2'}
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
  assert.equal(view.bindingOnly,true)
  assert.equal(view.access,false)
  const plan=run(['init'])
  assert.deepEqual(plan.create,['binding.json'])
  assert.equal(plan.applied,0)
  const apply=['init','--apply','--expect',plan.token]
  run(apply,{INSTANCE:'replacement'},false)
  assert.deepEqual(fs.readdirSync(manager),[])
  const written=run(apply)
  assert.equal(written.applied,1)
  assert.equal(written.permissionsGranted,false)
  const file=path.join(manager,plan.paths.personal,'binding.json')
  const bytes=fs.readFileSync(file,'utf8')
  assert.equal(bytes.includes(raw),false)
  assert.equal(JSON.parse(bytes).platform,platform)
  const again=run(['init'])
  assert.deepEqual(again.create,[])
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
  for(const item of ['C01','group:testing','memory'])run(['read','--item',item],{},false)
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
