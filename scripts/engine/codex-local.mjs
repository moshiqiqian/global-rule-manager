// This entry has no dependency on the implicit layout resolver, Desktop,
// scheduled jobs or server/catalog initializers. Only explicit siblings qualify.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {checked,ensure,same,sha} from './roots.mjs'
import {sessionId,worktreeList} from './host-response.mjs'
import {worktree} from './layout-host.mjs'
import {rootStamp} from '../sessions/workspace-instance.mjs'

const reference=fileURLToPath(new URL('../../references/lineage.json',import.meta.url))
export const digest=x=>sha(JSON.stringify(x))
export const keyFor=id=>sha('codex\0'+id).slice(0,20)
export const clientFor=id=>sha('orca\0codex\0'+id).slice(0,20)
export const unique=(rows,test)=>{const hits=rows.filter(test);return hits.length===1?hits[0]:null}
const stamp=s=>[s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.ctimeNs,s.size,s.nlink].join('/')
export function load(file,limit=1048576){
 const stat=()=>fs.lstatSync(checked(file),{bigint:true})
 const a=stat()
 ensure(a.isFile()&&a.ino>0n&&a.nlink===1n&&a.size<=BigInt(limit),'文件不独立或超出限额')
 const fd=fs.openSync(file,'r')
 try{
  ensure(stamp(a)===stamp(fs.fstatSync(fd,{bigint:true})),'文件在打开前变化')
  const b=fs.readFileSync(fd)
  ensure(BigInt(b.length)===a.size&&stamp(a)===stamp(stat()),'文件在读取时变化')
  return b
 }finally{fs.closeSync(fd)}
}
export const decode=b=>new TextDecoder('utf8',{fatal:true}).decode(b)
export const read=file=>JSON.parse(decode(load(file)))
export function pair(workspace,manager){
 ensure([workspace,manager].every(p=>typeof p==='string'&&path.isAbsolute(p)&&path.normalize(p)===p)&&
  path.basename(workspace)==='codex'&&path.basename(manager)==='AI管家'&&
  same(path.dirname(manager),path.dirname(workspace)),'请明确同一总根下的 codex 和 AI管家')
 const roots={workspace,manager,center:path.join(manager,'全局规则管理'),tasks:path.join(manager,'自动任务')}
 return roots
}
export function current(roots){
 const thread=process.env.CODEX_THREAD_ID
 ensure(!process.env.OPENCODE_SESSION_ID&&typeof thread==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(thread),'需本机 Codex 当前线程')
 const id=sessionId(process.env.ORCA_AGENT_SESSION_ID)
 const actor=worktree(roots.workspace)
 ensure(same(actor.dir,path.join(roots.workspace,actor.name))&&
  ['综合','开发','质检','测试','杂活','调度'].includes(actor.name),'项目与本机根不匹配')
 ensure(fs.statSync(checked(roots.manager)).isDirectory(),'缺少指定的本机目录')
 return {actor,id,key:keyFor(thread)}
}
export function registry({center}){
 const doc=f=>read(path.join(center,f))
 for(const suffix of ['.lock','.pending'])
  ensure(!has(path.join(center,'management/从对话派单表.json'+suffix)),'派单表维护中，保留原件待核')
 const managed=doc('global/managed-sessions.json'),clients=doc('state/client-roster.json')
 const dispatch=doc('management/从对话派单表.json')
 ensure([managed,clients].every(d=>d.schema===1)&&[1,2].includes(dispatch.schema)&&
  [managed.entries,managed.missing??[],clients.entries,dispatch.rows].every(Array.isArray),'本机登记格式待核')
 return {managed,clients:clients.entries,rows:dispatch.rows,schema:dispatch.schema}
}
export function identify({managed,clients,rows},key,id){
 const p=unique(managed.entries,x=>x.key===key)
 const link=unique(clients,x=>x.key===key||x.identity===clientFor(id))
 const row=unique(rows,x=>x.key===key||x.id===id)
 ensure(p?.platform==='codex'&&p.scope==='general'&&!p.previousProject&&
  !managed.missing?.some(x=>x.key===key)&&link?.key===key&&link.identity===clientFor(id)&&
  row?.key===key&&row.id===id&&row.address==='orca_session_id:'+id&&
  (!row.platform||row.platform==='codex')&&row.active===true&&row.verified===true&&
  !row.retired&&!row.temporary&&!row.subagent&&!row.archived&&!row.previousProject&&
  typeof row.name==='string'&&row.name.trim()&&!/历史|已解散|子代理/.test(row.name)&&
  (row.project==='综合'?p.label==='综合':p.label==='其他'&&p.project===row.project),
  '当前成员的会话、身份、在用派单或管理登记不符')
 return row
}
export function currentBinding(roots,who,reg){
 const {actor,id,key}=who
 const row=identify(reg,key,id)
 ensure(!actor.child&&row.workspace===actor.root&&row.projectId===actor.project&&
  row.project===actor.name&&same(row.path,actor.dir),'项目或主工作区与登记不符')
 return row
}
const has=f=>!!fs.lstatSync(checked(f),{throwIfNoEntry:false})
// A split workspace can be shown as historical without attributing the old
// session to anyone or treating a missing host row as evidence of retirement.
export function history(roots,who,reg){
 const {workspace,center}=roots
 const f=path.join(center,'state/instance-history.json')
 if(!has(f))return {status:'absent',count:0}
 const h=read(f)
 const dir=path.join(center,'state/local-instances')
 ensure(h.schema===1&&Array.isArray(h.records)&&typeof h.archive==='string'&&
  path.isAbsolute(h.archive)&&path.normalize(h.archive)===h.archive&&same(path.dirname(h.archive),dir)&&
  path.extname(h.archive)==='.json','历史存证不在本机指定目录')
 const b=load(h.archive,16000000)
 ensure(sha(b)===h.sha256,'历史存证摘要不符')
 const before=worktreeList(JSON.parse(decode(b))).worktrees,now=who.actor.localRows
 const seen=path.join(center,'state/group-memory/development-members.json')
 const members=has(seen)?read(seen):null
 ensure(!members||members.schema===1&&Array.isArray(members.members),'成员见证缺失')
 const links=[...reg.rows,...members?.members??[],...members?.stopped??[]]
 const result=[]
 for(const r of h.records){
  ensure(/^[a-f0-9]{20}$/.test(r.key)&&sessionId(r.id)===r.id&&r.id!==who.id&&r.key!==who.key&&
   unique(h.records,x=>x.key===r.key||x.id===r.id||x.workspace===r.workspace)&&
   !links.some(x=>x.key===r.key||x.id===r.id||x.workspace===r.workspace),'历史实例与当期见证冲突')
  const p=unique(reg.managed.entries,x=>x.key===r.key)
  const link=unique(reg.clients,x=>x.key===r.key||x.identity===clientFor(r.id))
  const prior=unique(before,x=>x.id===r.workspace||x.instanceId===r.instanceId)
  const root=unique(before,x=>x.id===r.root),live=unique(now,x=>x.id===r.root)
  ensure(p?.platform==='codex'&&p.scope==='general'&&!p.previousProject&&p.label==='其他'&&
   !reg.managed.missing?.some(x=>x.key===r.key)&&link?.key===r.key&&link.identity===clientFor(r.id)&&
   root&&live&&prior&&p.project===live.displayName&&live.path===path.join(workspace,p.project)&&
   r.instanceId&&r.workspace===r.root+'::workspace:'+r.instanceId&&prior.id===r.workspace&&
   prior.instanceId===r.instanceId&&prior.hostId==='local'&&prior.projectId===live.projectId&&prior.path===live.path&&
   rootStamp(live,now)&&rootStamp(root,before)===rootStamp(live,now)&&
   !now.some(x=>x.id===r.workspace||x.instanceId===r.instanceId),'历史实例、当前根或独立身份依据不符')
  result.push(digest([r.key,r.workspace,r.root,live.instanceId]))
 }
 return {status:'separate',count:result.length,version:digest([h.sha256,result]),retirement:false,grants:false}
}

const localIds=['G01','S01','C01','M02','H01','T01']
export function localSources({center}){
 const data=read(path.join(center,'global/sources.json')),base=read(reference)
 ensure(data.schema===1&&Array.isArray(data.nodes),'来源登记待核')
 // Compare each local descriptor with the shipped one. No arbitrary locator
 // from the saved catalog is ever opened. Inventory is not effective access.
 const match=localIds.map(id=>{
  const saved=unique(data.nodes,r=>r.id===id),standard=unique(base.nodes,r=>r.id===id)
  return {id,matched:!!saved&&!!standard&&digest(saved)===digest(standard)}
 })
 return {status:match.every(s=>s.matched)?'matched':'pending',match,version:digest(match),fullCatalog:false}
}
const result=(f,label)=>{
 try{return f()}catch(e){return {status:'pending',reason:label+'，'+(e.code??(/^[\p{Script=Han}、，]+$/u.test(e.message)?e.message:'资料或格式待核'))}}
}
export function snapshot(roots,who){
 const {actor}=who
 const project=result(()=>({status:'read',version:sha(load(path.join(actor.dir,'AGENTS.md')))}),'项目约定')
 const sources=result(()=>localSources(roots),'来源登记')
 const tasks=result(()=>{
  ensure(sources.match?.find(x=>x.id==='T01')?.matched,'清单登记不符')
  return {status:'read',version:sha(load(path.join(roots.tasks,'定时任务清单.md'))),execution:false}
 },'清单待核')
 const binding=result(()=>{
  const row=currentBinding(roots,who,registry(roots))
  return {status:'matched',version:digest([who.key,actor.owner,row.id]),authorization:false}
 },'成员核对')
 const past=result(()=>history(roots,who,registry(roots)),'历史实例')
 return {project,sources,tasks,binding,history:past}
}
export function inspect(roots,expect){
 const who=current(roots)
 const data=snapshot(roots,who)
 const version=digest([roots,who.actor.proof,who.key,data])
 const next=current(roots)
 ensure(version===digest([roots,next.actor.proof,next.key,snapshot(roots,next)]),'读回期间根、身份或来源变化')
 ensure(!expect||expect===version,'读回与预期版本不一致')
 return {platform:'codex',mode:'read-only',project:who.actor.name,roots,version,checks:data,
  pending:Object.keys(data).filter(k=>data[k].status==='pending'),globalRefresh:false,authorization:false}
}
