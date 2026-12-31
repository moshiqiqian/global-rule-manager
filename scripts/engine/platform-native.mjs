// Local Orca Chat only. Identity fields for the current session or an exact role workspace.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {checked,ensure,same,sha} from './roots.mjs'
import {sessionId} from './host-response.mjs'
import {toolWorktree} from './layout-host.mjs'

export function nativeHint(platform,env){
 if(platform==='antigravity'){
  const {ANTIGRAVITY_CONVERSATION_ID:a,ANTIGRAVITY_SESSION_ID:b}=env
  return a&&b&&a!==b?null:a||b
 }
 if(platform==='opencode')return env.OPENCODE_SESSION_ID
 if(platform==='codex')return env.CODEX_THREAD_ID
}

function withRecords(fn){
 const {APPDATA,ORCA_USER_DATA_PATH}=process.env
 ensure(APPDATA&&path.isAbsolute(APPDATA),'宿主目录待核')
 const dir=path.join(APPDATA,'orca')
 ensure(!ORCA_USER_DATA_PATH||same(dir,ORCA_USER_DATA_PATH),'宿主目录冲突')
 const file=checked(path.join(dir,'agent-session-domain.db'))
 const stamp=()=>{
  const s=fs.lstatSync(checked(file),{bigint:true})
  ensure(s.isFile()&&s.ino>0n&&s.nlink===1n,'宿主登记不独立')
  return [s.dev,s.ino,s.birthtimeNs].join('/')
 }
 const before=stamp()
 const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
 const db=new DatabaseSync(file,{readOnly:true,allowExtension:false,timeout:150})
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF')
  const result=fn(db)
  ensure(stamp()===before,'宿主登记发生变化')
  return result
 }finally{db.close()}
}

function currentHandle(id,provider,workspace,expected){
 return withRecords(db=>{
  const end='$.providerHandleChain[#-1].handle'
  const fields={schema:'$.schemaVersion',session:'$.sessionId',provider:'$.provider',host:'$.location.executionHostId',
   workspace:'$.location.workspaceId',tool:end+'.agent',transport:end+'.transport',native:end+'.nativeId'}
  const select=Object.entries(fields).map(([k,v])=>"json_extract(record_json,'"+v+"') AS "+k)
  const rows=db.prepare('SELECT '+select.join(',')+' FROM agent_session_records WHERE session_id=? LIMIT 2').all(id)
  const r=rows[0]
  ensure(rows.length===1&&r.schema===2&&r.session===id&&r.host==='local'&&r.workspace===workspace&&
   r.provider===provider,'当前宿主登记不符')
  // Orca's ACP link records the provider's session ID as handle.nativeId.
  // A previous link may represent an abandoned or replaced session.
  ensure(r.tool===provider&&r.transport==='acp','当前原生句柄工具待核')
  ensure(typeof r.native==='string'&&r.native,'原生号字段缺失')
  ensure(r.native===expected&&r.native!==id,'当前原生会话不符')
  return sha(JSON.stringify([provider,expected]))
 })
}

// An empty places array only says that the exact local Chat is not mounted.
// The cwd is corroboration, never a way to pick a session or a workspace.
function unmounted(id,platform,signal){
 ensure((!process.env.ORCA_ENVIRONMENT||process.env.ORCA_ENVIRONMENT==='local')&&
  !process.env.ORCA_PAIRING_CODE,'无面板对话限本机核身')
 const place=withRecords(db=>{
  const rows=db.prepare("SELECT json_extract(record_json,'$.location.workspaceId') workspace,"+
   "json_extract(record_json,'$.provider') provider FROM agent_session_records WHERE session_id=? LIMIT 2").all(id)
  const r=rows[0]
  ensure(rows.length===1&&typeof r.workspace==='string'&&r.workspace&&
   (r.provider===platform||platform==='opencode'&&r.provider==='opencode2'),'原号和工具登记待核')
  return {kind:'chat',orcaSessionId:id,worktreeId:r.workspace,agent:r.provider,hostId:'local',cwd:process.cwd()}
 })
 currentHandle(id,place.agent,place.worktreeId,signal)
 return place
}

// Open panes are only a view. Inspect the durable record at the exact
// workspace, including records with no title, no pane or an unfinished handle.
// Never select a transcript, a conversation name or the complete record.
export function registered(w,provider,self){
 return withRecords(db=>{
  const end='$.providerHandleChain[#-1].handle'
  const fields={schema:'$.schemaVersion',session:'$.sessionId',provider:'$.provider',host:'$.location.executionHostId',
   workspace:'$.location.workspaceId',instance:'$.location.workspaceInstanceId',project:'$.location.projectId',
   archived:'$.archived',deleted:'$.deleted',isArchived:'$.isArchived',isDeleted:'$.isDeleted',
   distribution:'$.location.wslDistro',otherInstance:'$.location.instanceId',
   tool:end+'.agent',transport:end+'.transport',native:end+(provider==='codex'?'.threadId':'.nativeId')}
  const select=Object.entries(fields).map(([k,v])=>"json_extract(record_json,'"+v+"') AS "+k)
  // For self-service, project only the current record. A duplicate ACP
  // identity at this workspace is a conflict, not a choice of registrations.
  const clause=self?" AND (session_id=? OR (json_extract(record_json,'$.provider')=? AND "+
   "json_extract(record_json,'$.providerHandleChain[#-1].handle.nativeId')=?))":''
  const rows=db.prepare("SELECT session_id id,json_type(record_json,'$.providerHandleChain') shape,"+select.join(',')+
   " FROM agent_session_records WHERE json_extract(record_json,'$.location.workspaceId')=?"+clause+
   " LIMIT 513").all(w.id,...(self?[self.id,provider,self.signal]:[]))
  const check=value=>ensure(value,'原生记录不完整或冲突')
  check(self?rows.length===1&&rows[0].id===self.id&&rows[0].native===self.signal:rows.length<=512)
  check(!db.prepare("SELECT 1 FROM agent_session_store_meta WHERE key LIKE 'chat.deleted:%' "+
   "AND json_type(value,'$.sessionIds') IS NOT 'array' LIMIT 1").get())
  const marked=db.prepare("SELECT 1 FROM agent_session_store_meta m WHERE m.key LIKE 'chat.deleted:%' AND "+
   "EXISTS (SELECT 1 FROM json_each(m.value,'$.sessionIds') x WHERE x.value=?) LIMIT 1")
  const ids=new Set(),handles=new Set()
  for(const r of rows){
   check(r.schema===2&&sessionId(r.id)===r.id&&r.id===r.session&&r.host==='local'&&r.workspace===w.id&&
    r.provider===provider&&(r.project===null||r.project===w.project)&&(r.instance===null||r.instance===w.instance)&&
    !r.distribution&&(r.otherInstance===null||r.otherInstance===w.instance)&&
    !r.archived&&!r.deleted&&!r.isDeleted&&!r.isArchived&&!marked.get(r.id)&&!ids.has(r.id))
   ids.add(r.id)
   if(provider!=='codex')check((r.transport===null||r.transport==='acp')&&(r.tool===null||r.tool===provider))
   if(!r.native)continue
   check(r.shape==='array')
   check(typeof r.native==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(r.native)&&r.native!==r.id&&!handles.has(r.native)&&
    (provider==='codex'||r.transport==='acp'&&r.tool===provider))
   handles.add(r.native)
  }
  return rows.map(r=>({id:r.id,native:!!r.native,version:sha(JSON.stringify(r)),
   key:r.native?sha(provider+'\0'+r.native).slice(0,20):null})).sort((a,b)=>a.id.localeCompare(b.id))
 })
}

export function currentNative(platform,workspace){
 const id=sessionId(process.env.ORCA_AGENT_SESSION_ID)
 const signal=nativeHint(platform,process.env)
 ensure(typeof signal==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(signal),'原生会话信号待核')
 let detached=false
 const actor=toolWorktree(platform,workspace,()=>{
  detached=true
  return unmounted(id,platform,signal)
 })
 if(detached){
  registered({id:actor.root,instance:actor.instance,project:actor.project},actor.provider,{id,signal})
 }
 const key=currentHandle(id,actor.provider,actor.root,signal)
 return {actor,id,key}
}
