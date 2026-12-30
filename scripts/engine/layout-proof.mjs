// 分裂的版本链永不修写。只支持独立核准的原统一布局，不以新一版配置消除分裂。
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createPublicKey,verify} from 'node:crypto'
import {checked,directoryProof,ensure,insideRoot,keys,ordinary,same,sha,standardRoots,validate} from './roots.mjs'

const hash=x=>sha(JSON.stringify(x))
const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))
const exists=f=>!!fs.lstatSync(checked(f),{throwIfNoEntry:false})
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const trust=(home,n)=>path.join(home,'.codex','keeper-trust','layout'+n)
export const journal=home=>path.join(home,'.codex','keeper-layout','continuity')
export const number=n=>String(n).padStart(8,'0')+'.json'
const canonical=(x,fields)=>x&&Object.keys(x).join(',')===fields
const equal=(a,b)=>keys.every(k=>same(a[k],b[k]))

export function candidate(home,chain){
 const i=chain.findIndex(r=>r.split)
 ensure(i>0&&chain.every(r=>r.schema===1),'仅接续有完整分裂前见证的旧统一本机布局')
 const previous=chain[i-1],roots=validate(previous.roots,home),parent=path.dirname(roots.workspace)
 ensure(equal(standardRoots(parent),roots)&&Object.keys(roots).length===keys.length,'原版并非已知统一布局，保留待核')
 const excluded=[]
 for(const r of chain.slice(i)){
  ensure(keys.every(k=>k==='workspace'||same(r.roots[k],roots[k])),'资料根也曾分裂，需独立处理')
  const dir=r.roots.workspace
  if(!same(dir,roots.workspace)){
   ensure(path.normalize(dir)===dir&&!insideRoot(dir,parent)&&!insideRoot(parent,dir),'历史项目根重叠')
   if(!excluded.some(p=>same(p,dir)))excluded.push(dir)
  }
 }
 ensure(excluded.length,'分裂类型不明')
 const proof=directoryProof(roots)
 ensure([...proof.directories,...proof.projects].every(hex),'项目或受管目录缺件')
 return {parent,roots,proof,excluded,base:previous.n,chain:hash(chain.map(r=>r.digest)),profile:sha(home)}
}
export function identity(mapping,actor){
 const {roots}=mapping
 ensure(actor&&same(actor.dir,path.join(roots.workspace,actor.name)),'需要当前环境的宿主身份')
 const list=actor.hierarchy(roots.workspace)
 ensure(list.length===mapping.proof.projects.length&&list.every(row=>hex(row.pin)&&hex(row.binding))&&
  new Set(list.map(r=>r.pin)).size===list.length&&list.some(r=>r.pin===actor.owner&&r.name===actor.name),'六项目绑定不全或已换实例')
 for(const r of list)for(const w of r.workspaces)ensure(!mapping.excluded.some(p=>insideRoot(p,w.path)),'子工作区与隔离环境冲突')
 return list.map(({name,pin,binding})=>({name,pin,binding}))
}
export function requestFor(mapping,actor,session,thread,previous){
 ensure(actor.name==='综合'&&!actor.child&&session&&thread,'只允许当前综合主管从默认工作区核对')
 return {purpose:'codex-layout/v1',previous,version:mapping.base,chain:mapping.chain,environment:hash(mapping),
  projects:identity(mapping,actor),actor:sha(session),workspace:sha(actor.root),key:sha('codex\0'+thread).slice(0,20)}
}

function query(file,run){
 for(const suffix of ['','-wal','-shm','-journal']){
  const p=checked(file+suffix)
  if(suffix&&!exists(p))continue
  const s=fs.lstatSync(p)
  ensure(s.isFile()&&s.nlink===1,'原生索引路径不独立')
 }
 const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
 const db=new DatabaseSync(file,{readOnly:true,allowExtension:false,timeout:150})
 try{db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');return run(db)}finally{db.close()}
}

// 只在六项目及目录、独立签署的范围均匹配后核对登记。只读宿主元数据，不读对话正文。
export function manager(home,roots,request,management,registration){
 const {key}=request,codex=path.join(home,'.codex')
 ensure(process.env.APPDATA&&(!process.env.CODEX_HOME||same(checked(process.env.CODEX_HOME),codex)),'平台用户位置不符')
 const cwd=path.join(roots.workspace,'综合')
 const thread=query(path.join(process.env.APPDATA,'orca','agent-session-domain.db'),db=>{
  const matches=db.prepare("SELECT session_id id,json_extract(record_json,'$.location.workspaceId') worktree,json_extract(record_json,'$.providerHandleChain[#-1].handle.threadId') thread FROM agent_session_records WHERE json_extract(record_json,'$.provider')='codex' AND json_extract(record_json,'$.conversationName')='综合'").all().filter(x=>sha(x.id)===request.actor)
  const row=matches[0]
  ensure(matches.length===1&&sha(row.worktree)===request.workspace&&sha('codex\0'+row.thread).slice(0,20)===key,'管理身份或工作区已变化')
  for(const r of db.prepare("SELECT value FROM agent_session_store_meta WHERE key LIKE 'chat.deleted:%'").all()){
   const a=JSON.parse(r.value).sessionIds
   ensure(Array.isArray(a)&&!a.includes(row.id),'管理会话失效或证据不完整')
  }
  return row.thread
 })
 query(path.join(codex,'state_5.sqlite'),db=>{
  const optional=['ephemeral','is_ephemeral','temporary','is_temporary','forked_from_id','parent_thread_id']
  const fields=new Set(db.prepare("PRAGMA table_info('threads')").all().map(x=>x.name))
  const extra=optional.filter(n=>fields.has(n)).map(n=>','+n).join('')
  const rows=db.prepare('SELECT cwd,archived,source,agent_path,agent_role,attached_thread_parent_id,memory_mode'+extra+' FROM threads WHERE id=? LIMIT 2').all(thread)
  const r=rows[0]
  ensure(rows.length===1&&typeof thread==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(thread)&&
   !r.agent_role&&!r.attached_thread_parent_id&&(!r.agent_path||['root','/root'].includes(r.agent_path))&&
   !optional.some(n=>r[n])&&['vscode','cli','desktop','app-server'].includes(r.source)&&
   r.archived===0&&r.memory_mode==='enabled'&&same(checked(r.cwd),cwd),'综合原生主线程未核实')
 })
 const file=n=>path.join(roots.center,'global',n+'.json')
 const bytes=ordinary(file('management')),m=parse(bytes)
 ensure(sha(bytes)===management&&m.schema===1&&m.platform==='codex'&&m.key===key&&m.access==='all-sessions'&&typeof m.daily==='boolean','综合管理登记与独立核准不符')
 const r=parse(ordinary(file('managed-sessions'))),found=r.entries.filter(p=>p.key===key)
 const retired=exists(file('retired-sessions'))?parse(ordinary(file('retired-sessions'))):{schema:1,items:[]}
 const p=found[0]
 ensure(r.schema===1&&found.length===1&&hash(p)===registration&&p.platform==='codex'&&p.scope==='general'&&p.label==='综合'&&
  !p.previousProject&&!p.project&&!p.retired&&p.active!==false&&!(r.missing??[]).some(x=>x.key===key)&&
  retired.schema===1&&!retired.items.some(x=>x.key===key),'主管失联、停用或登记冲突')
}
function signed(home,bytes){
 const event=parse(bytes)
 ensure(canonical(event,'decision,request,management,registration,from,until,signature')&&['activate','revoke'].includes(event.decision)&&
  event.request?.purpose==='codex-layout/v1'&&hex(event.management)&&hex(event.registration)&&typeof event.signature==='string','核准格式或用途无效')
 const {signature,...body}=event
 const pem=ordinary(trust(home,'.pub'))
 ensure(/^-----BEGIN PUBLIC KEY-----/.test(pem.toString('utf8'))&&Buffer.from(signature,'base64').toString('base64')===signature,'须使用独立公钥及完整签章')
 const pub=createPublicKey(pem)
 ensure(pub.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(JSON.stringify(body)),pub,Buffer.from(signature,'base64')),'核准签名不符')
 return event
}
export function approval(home){
 const file=trust(home,'-current.json')
 if(!exists(file))return null
 const bytes=ordinary(file),event=signed(home,bytes)
 const stamp=s=>typeof s==='string'&&new Date(s).toISOString()===s
 ensure(stamp(event.from)&&stamp(event.until)&&Date.parse(event.from)<=Date.now()&&Date.now()<Date.parse(event.until),'核准未生效或已过期')
 return {bytes,event,digest:sha(bytes)}
}
export function ledger(home,own=false,staging=null){
 ensure(own||!exists(journal(home)+'.pending'),'接续未完成，保全中断现场')
 const dir=journal(home)
 let head=null,n=0
 if(exists(dir))for(const name of fs.readdirSync(dir).sort()){
  if(staging&&name===staging)continue
  ensure(name===number(++n),'接续记录不完整或事务尚未结束')
  const bytes=ordinary(path.join(dir,name)),event=signed(home,bytes)
  ensure(event.request.previous===(head?.digest??null),'接续见证顺序不符')
  if(event.decision==='revoke')ensure(head?.event.decision==='activate'&&event.request.stop===head.digest,'撤回对象不匹配')
  head={digest:sha(bytes),event}
 }
 return {n,head}
}

export function mappedLayout(home,chain){
 const last=chain.at(-1)??null
 const {head}=ledger(home)
 if(!head)return last
 const a=approval(home)
 ensure(a&&head.digest===a.digest&&a.event.decision==='activate','接续未核准、已撤回或发生变化')
 const current=candidate(home,chain),q=a.event.request
 ensure(q.environment===hash(current)&&q.chain===current.chain&&q.version===current.base,'接续依据或目录身份变化')
 return {schema:2,roots:current.roots,anchor:current.parent,digest:head.digest,proof:current.proof,
  pins:Object.fromEntries(q.projects.map(p=>[p.name,p.pin])),reconciled:true,excluded:current.excluded,
  authority:{home,current,request:q,management:a.event.management,registration:a.event.registration}}
}
export function verifyMapping(record,actor){
 const {home,current,request,management,registration}=record.authority
 ensure(hash(identity(current,actor))===hash(request.projects),'项目归属或实例已变化')
 manager(home,current.roots,request,management,registration)
}
