import {workspaceHome} from '../engine/layout.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {hash,idFor} from '../engine/core.mjs'
export const home=os.homedir(),desktop=workspaceHome(home),center=path.join(desktop,'注意事项/全局规则管理')
export {ledger} from '../automation/ledger.mjs'
export const work='工作积累/工作记录自动更新',product='工作区与记忆管家'
export const projects=['综合','开发','质检','测试','杂活'],groups=['开发与质检','综合','测试']
export const cli=(...args)=>JSON.parse(execFileSync('orca',[...args,'--json'],{encoding:'utf8',maxBuffer:32e6})).result
export function check(ok,m){if(!ok)throw Error(m)}
export function desktopCodex(r){
 return ['provider','platform'].every(k=>!(k in r)||r[k]==='codex')&&(!r.side||r.side==='desktop')
}
export function active(rows,trees){
 const map=new Map(trees.filter(t=>projects.includes(t.displayName)&&path.basename(t.path)===t.displayName&&t.projectId?.startsWith('repo:')).map(t=>[t.id,t]))
 return rows.flatMap(r=>{
  const t=map.get(r.workspaceId)
  if(!desktopCodex(r)||!t||!r.name||!r.thread||r.deleted||/历史|已解散|子代理|飞书/.test(r.name))return []
  const project=t.displayName
  if(project==='综合'&&!['综合','开发','质检','测试'].includes(r.name))return []
  return [{platform:"codex",provider:"codex",side:"desktop",project,projectId:t.projectId,workspace:t.id,path:t.path,name:r.name,id:r.id,key:idFor('codex\0'+r.thread),
   manager:['综合','杂活'].includes(project)?'综合/综合':'综合/'+project,
   group:project==='测试'?'测试':['开发','质检'].includes(project)?'开发与质检':project==='综合'?'综合':null}]
 })
}
export function inventory(){return inventoryAt(path.join(process.env.APPDATA,'orca/agent-session-domain.db'),()=>cli('worktree','list').worktrees)}
export function inventoryAt(file,trees){
 const db=new DatabaseSync(file,{readOnly:true})
 try{
 const rows=db.prepare("SELECT session_id id,json_extract(record_json,'$.provider') provider,json_extract(record_json,'$.location.workspaceId') workspaceId,json_extract(record_json,'$.conversationName') name,json_extract(record_json,'$.providerHandleChain[#-1].handle.threadId') thread FROM agent_session_records").all()
 const gone=new Set(db.prepare("select value from agent_session_store_meta where key like 'chat.deleted:%' and json_valid(value)").all().flatMap(r=>JSON.parse(r.value).sessionIds||[]))
 return active(rows.map(r=>({...r,deleted:gone.has(r.id)})),trees())
 }finally{db.close()}
}
const secret=/-----BEGIN .*PRIVATE KEY|github_pat_|gh[pousr]_[\w]{20,}|sk-[\w-]{20,}|Bearer\s+[\w.-]{12,}|(?:password|access_token|app_token|api_key|secret|cookie)["']?\s*[:=]\s*["']?[\w-]{8,}|:\/\/[^/\s]+:[^/\s]+@/i
export function safe(name,data){
 check(!name.includes('\\')&&!name.includes(':')&&name.split('/').every(x=>x&&!/^\.+$|[. ]$|^(?:逐项确认|\.git|报价|飞书|执行|node_modules|cache|auth|credentials)(?:\.|$)/i.test(x)),name)
 check(/^(?:advice\/(?:开发与质检|综合|测试)\/.+\.(?:md|png|jpe?g|webp)|sessions\/[a-f0-9]{20}\/(?:RULES|memory)\.md|projects\/(?:开发|综合|质检|测试|杂活)\/AGENTS\.md|global\/(?:AGENTS\.md|adopted\.md|rulings\.json)|tasks\/(?:T01\.md|dependencies\.json|schedule\.json|(?:core|calendar|run|fixes|ledger|narrative|quotes|render|test)\.mjs|tmc\.py|calendar-extra\.json|server\/(?:codex\.json|[\w-]+\.py)))$/.test(name),'禁止收录 '+name)
 check(!secret.test(data.toString()),'疑似敏感内容 '+name)
}
export function seal(meta,files){
 const items=Object.entries(files).map(([name,b])=>{safe(name,b);return {name,sha256:hash(b),data:b.toString('base64')}})
 const body={schema:1,product,time:new Date().toISOString(),...meta,items}
 return {body,sha256:hash(JSON.stringify(body))}
}
export function verify(s){
 check(s.body.schema===1&&s.body.product===product&&hash(JSON.stringify(s.body))===s.sha256,'快照校验失败')
 const names=new Set(),keys=new Set()
 for(const r of s.body.sessions){
  const n=r.project+'/'+r.name
  check(typeof r.id==='string'&&/^[a-z0-9-]+$/i.test(r.id)&&projects.includes(r.project)&&!names.has(n)&&!keys.has(r.key)&&/^[a-f0-9]{20}$/.test(r.key)&&typeof r.name==='string'&&!/[\r\n|]|历史|飞书|子代理/.test(r.name)&&(!r.group||groups.includes(r.group)),'会话冲突 '+n)
  names.add(n);keys.add(r.key)
 }
 const files=new Map()
 check(!secret.test(JSON.stringify({...s.body,items:[]})),'元数据不合规')
 for(const i of s.body.items){
  const b=Buffer.from(i.data,'base64')
  safe(i.name,b);check(hash(b)===i.sha256&&!files.has(i.name),'文件校验失败')
  files.set(i.name,b)
 }
 return files
}
