// Local Orca Chat only. Select identity fields of this session, never a transcript or a list of other sessions.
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

function currentHandle(id,provider,workspace,expected){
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
  const end='$.providerHandleChain[#-1].handle'
  const fields={schema:'$.schemaVersion',session:'$.sessionId',provider:'$.provider',host:'$.location.executionHostId',
   workspace:'$.location.workspaceId',tool:end+'.agent',transport:end+'.transport',native:end+'.nativeId'}
  const select=Object.entries(fields).map(([k,v])=>"json_extract(record_json,'"+v+"') AS "+k)
  const rows=db.prepare('SELECT '+select.join(',')+' FROM agent_session_records WHERE session_id=? LIMIT 2').all(id)
  const r=rows[0]
  ensure(rows.length===1&&r.schema===2&&r.session===id&&r.host==='local'&&r.workspace===workspace&&
   r.provider===provider&&stamp()===before,'当前宿主登记不符')
  // Orca's ACP link records the provider's session ID as handle.nativeId.
  // A previous link may represent an abandoned or replaced session.
  ensure(r.tool===provider&&r.transport==='acp','当前原生句柄工具待核')
  ensure(typeof r.native==='string'&&r.native,'原生号字段缺失')
  ensure(r.native===expected&&r.native!==id,'当前原生会话不符')
  return sha(JSON.stringify([provider,expected]))
 }finally{db.close()}
}

export function currentNative(platform,workspace){
 const id=sessionId(process.env.ORCA_AGENT_SESSION_ID)
 const signal=nativeHint(platform,process.env)
 ensure(typeof signal==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(signal),'原生会话信号待核')
 const actor=toolWorktree(platform,workspace)
 const key=currentHandle(id,actor.provider,actor.root,signal)
 return {actor,id,key}
}
