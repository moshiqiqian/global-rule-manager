import {rootStamp,pinRoot} from './workspace-instance.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {hostResult,worktreeList} from '../engine/host-response.mjs'
import {get,hash,idFor} from '../engine/core.mjs'
import {formalWorkspaces,normalizeCodexPin} from './codex-projects.mjs'

const only=rows=>rows.length===1?rows[0]:null
const bad=()=>{throw Error('历史工作区实例依据待核，保留原索引')}
const overlaps=(x,r)=>x.key===r.key||x.id===r.id||x.workspace===r.workspace
// sessionIds 是完整的宿主编号数组。删除标记不会产生退役、接续或清理授权。
function deletedIds(db){
 const ids=new Set()
 for(const {key,value} of db.prepare("SELECT key,value FROM agent_session_store_meta WHERE key GLOB 'chat.deleted:?*' AND json_valid(value)").all()){
  const m=JSON.parse(value)
  if(!Array.isArray(m?.sessionIds)||('chatId' in m&&key!=='chat.deleted:'+m.chatId))continue
  for(const id of m.sessionIds)if(typeof id==='string')ids.add(id)
 }
 return ids
}
function priorBinding(ctx,r,project){
 const registry=get(ctx,'global/managed-sessions.json',null)
 const p=only(registry?.entries.filter(x=>x.key===r.key)??[])
 if(registry?.schema!==1||!p||normalizeCodexPin(p).project!==project||p.previousProject||
    registry.missing?.some(x=>x.key===r.key))bad()
 const clients=get(ctx,'state/client-roster.json',{schema:1,entries:[]})
 if(clients.schema!==1||!Array.isArray(clients.entries))bad()
 const saved=clients.entries.filter(x=>x.key===r.key)
 if(saved.length&&(saved.length!==1||saved[0].identity!==idFor('orca\0codex\0'+r.id)))bad()
}
// 只隔离同一项目目录中已拆分的非根实例。旧证据不产生权限，不能排除已见证的在用身份。
export function historicalKeys(ctx,candidates,rows,native){
 const result=new Set(),inactive=new Set()
 ctx.inactiveHistory=inactive
 const proof=ctx.instanceReview??get(ctx,'state/instance-history.json',null)
 if(!proof)return result
 if(proof.schema!==1||!Array.isArray(proof.records)||!path.isAbsolute(proof.archive))bad()
 const table=get(ctx,'management/从对话派单表.json',null)
 const seen=get(ctx,'state/group-memory/development-members.json',null)
 const links=[...rows,...(table?.rows||[]),...(seen?.members||[]),...(seen?.stopped||[])]
 const current=[process.env.CODEX_THREAD_ID,ctx.self===false&&ctx.testThread].filter(Boolean).map(id=>idFor('codex\0'+id))
 const manager=get(ctx,'global/management.json',null)?.key
 // 在筛选缺员之前核对原表和独立见证，避免历史与当前同键时相互抵消。
 for(const r of proof.records){
  if(!r||typeof r.id!=='string'||!/^[A-Za-z0-9_-]+$/.test(r.id)||!/^[a-f0-9]{20}$/.test(r.key)||
    !only(proof.records.filter(x=>x?.key===r.key||x?.id===r.id))||links.some(x=>overlaps(x,r))||
    r.id===process.env.ORCA_AGENT_SESSION_ID?.replace(/^orca_session_id:/i,'')||
    current.includes(r.key)||r.key===manager)bad()
 }
 if(!candidates.length)return result
 const st=fs.lstatSync(proof.archive)
 if(!st.isFile()||st.nlink!==1||st.size>16000000)bad()
 const bytes=fs.readFileSync(proof.archive)
 if(hash(bytes)!==proof.sha256)bad()
 const old=worktreeList(JSON.parse(bytes.toString().replace(/^\uFEFF/,'')))
 const now=ctx.self===false?worktreeList(ctx.currentWorktrees):hostResult('worktree','list')
 const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
 const db=new DatabaseSync(ctx.domainFile||path.join(process.env.APPDATA,'orca/agent-session-domain.db'),{readOnly:true,allowExtension:false,timeout:150})
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN')
  const live=db.prepare("SELECT session_id id,json_extract(record_json,'$.provider') provider,json_extract(record_json,'$.location.workspaceId') workspace,json_extract(record_json,'$.providerHandleChain[#-1].handle.threadId') thread FROM agent_session_records").all()
  const deleted=deletedIds(db)
  const dirs=native||formalWorkspaces(ctx,new Set(candidates.map(p=>p.key)))
  for(const p of candidates){
   const r=only(proof.records.filter(x=>x.key===p.key))
   if(!r)continue
   const matches=live.filter(x=>x.id===r.id||x.thread&&idFor('codex\0'+x.thread)===p.key)
   const session=only(matches)
   const dir=dirs.get(p.key)
   const prior=only(old.worktrees.filter(x=>x.id===r.workspace||x.instanceId===r.instanceId))
   const base=only(now.worktrees.filter(x=>x.id===r.root))
   const root=only(old.worktrees.filter(x=>x.id===r.root))
   // 已删除的旧宿主记录只可作为失效历史隔离。当前主体、在用表和根实例冲突仍拦截。
   const tombstone=deleted.has(r.id)
   if(matches.length){
    if(!session?.thread||session.provider!=='codex'||session.id!==r.id||
       idFor('codex\0'+session.thread)!==p.key||session.workspace!==r.workspace)bad()
   }else{
    if(!tombstone)bad()
    priorBinding(ctx,r,p.project)
   }
   if(!dir||!r.instanceId||
    r.workspace!==r.root+'::workspace:'+r.instanceId||prior?.instanceId!==r.instanceId||prior.id!==r.workspace||
    !base||base.isArchived||root?.instanceId!==base.instanceId||base.id!==base.projectId.slice(5)+'::'+dir||base.projectId!=='repo:'+base.id.split('::')[0]||
    ![base,prior,root].every(x=>x?.path===dir&&x.projectId===base.projectId&&x.hostId==='local')||
    base.displayName!==p.project||path.basename(dir)!==p.project||
    now.worktrees.some(x=>x.id===r.workspace||x.instanceId===r.instanceId)||
    rows.length&&!rows.some(x=>x.project===p.project&&x.workspace===r.root&&
      (x.active===true||native&&x.active===undefined&&x.provider==='codex'&&native.get(x.key)===dir)))bad()
   const stamp=rootStamp(base,now.worktrees)
   if(stamp!==rootStamp(root,old.worktrees))bad()
   pinRoot(ctx,base,stamp)
   if(tombstone)inactive.add(r.key)
   result.add(r.key)
   ctx.checkedInstances?.add(r.key)
  }
 }finally{db.close()}
 return result
}
