import {createHash} from 'node:crypto'
import {isAbsolute, win32} from 'node:path'
import {isDeepStrictEqual} from 'node:util'

const demand=(ok,msg)=>{if(!ok)throw Error(msg)}
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const text=x=>typeof x==='string'&&x.length>0&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x)
const exact=(o,keys)=>object(o)&&Object.keys(o).every(k=>keys.includes(k))
const match=(o,s,keys)=>object(o)&&keys.every(k=>Object.hasOwn(o,k)&&o[k]===s[k])
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const fields=['platform','project','workspace','role']
const identity=[...fields,'host','account','instance']
const idOf=(ctx,id)=>{
 demand(text(id)&&(ctx.platform==='codex'? /^(?:orca_session_id:)?[a-zA-Z0-9_-]+$/:/^ses[a-zA-Z0-9_-]*$/).test(id),'会话编号无效')
 return ctx.platform==='codex'?id.replace(/^orca_session_id:/,''):id
}

// authorize 从本机独立核当前调用者、授权、完整项目与实例。grant 是版本引用，不能是口令。
// bindings 是独立在用职责名册，覆盖本机目标工作区全部 Chat 或 OpenCode 项目的全部未归档会话。
// list/get 只可返回已核进程状态及响应的原生结果（CX 复用 hostResult，OpenCode 核 HTTP 和 schema）。
// create 在排他窗口内核 expected 和当前授权、确认仍缺席后仅创建一次。recover 只取同操作原始创建见证。
// journal 由外层按操作键独占，load 唯一空值 null，save 必须在调用返回前独立持久化，不得随异常回滚。
async function authority(adapter,scope){
 const a=await adapter.authorize(scope)
 demand(match(a,scope,fields)&&a.read===true&&typeof a.create==='boolean'&&a.roleClass==='fixed'&&a.fixedVerified===true&&a.temporary===false&&
  ['host','account','instance','principal','grant','directory'].every(k=>text(a[k]))&&
  (isAbsolute(a.directory)||win32.isAbsolute(a.directory)),'当前身份、项目或权限未核准')
 demand(scope.platform==='codex'?a.version==='1.4.318'&&a.host==='local':a.version==='2.3.2','平台版本或主机未核准')
 return Object.freeze({...scope,...Object.fromEntries(['host','account','instance','principal','grant','directory','version','read','create','exclusive','roleClass','fixedVerified','temporary'].map(k=>[k,a[k]]))})
}
function ocInfo(ctx,row){
 demand(object(row)&&row.projectID===ctx.project&&object(row.location)&&text(row.location.directory)&&
  object(row.time)&&Number.isSafeInteger(row.time.created)&&Number.isSafeInteger(row.time.updated)&&!Object.hasOwn(row.time,'archived'),'OpenCode 归属或归档不符')
 demand(row.parentID===undefined||row.parentID===null||text(row.parentID),'无效上级会话')
 demand(!Object.hasOwn(row,'fork')&&!Object.hasOwn(row,'forkedFrom'),'分叉会话无法独立确认职责')
 return {id:idOf(ctx,row.id),directory:row.location.directory,created:row.time.created,parent:row.parentID??null}
}
async function openCodeList(ctx,adapter){
 const cursors=new Set(),rows=[]
 let cursor
 for(let n=0;n<1000;n++){
  // v2.3.2 的每个非空页都带前后游标。过滤器随游标带回，短页不代表结束。
  const p=await adapter.list(ctx,cursor===undefined?{project:ctx.project,archived:'false'}:{cursor})
  demand(exact(p,['data','cursor'])&&Array.isArray(p.data)&&exact(p.cursor,['previous','next']),'OpenCode 清单缺页')
  if(!p.data.length){
   demand(!Object.keys(p.cursor).length,'OpenCode 空页仍有游标')
   return rows
  }
  const {next,previous}=p.cursor
  demand(text(next)&&text(previous)&&next!==previous&&!cursors.has(next),'OpenCode 游标缺失或重复')
  rows.push(...p.data.map(r=>ocInfo(ctx,r)))
  cursors.add(next)
  cursor=next
 }
 throw Error('OpenCode 清单未收齐')
}
function cxRow(ctx,r,show=false){
 demand(object(r)&&text(r.worktreeId)&&(show?!Object.hasOwn(r,'kind')||r.kind==='chat':['chat','terminal'].includes(r.kind)&&text(r.title))&&
  (!Object.hasOwn(r,'hostId')||r.hostId===ctx.host)&&
  ['archived','isArchived','deleted','isDeleted'].every(k=>!Object.hasOwn(r,k)||r[k]===false),'CX 会话状态不符')
 if(r.worktreeId===ctx.workspace&&r.kind!=='terminal')
  demand(['agent','platform','provider'].every(k=>!Object.hasOwn(r,k)||r[k]==='codex'),'CX 会话平台不符')
 return {id:idOf(ctx,r.orcaSessionId),workspace:r.worktreeId}
}
async function cxList(ctx,adapter){
 // hostResult('agent','list') 先校外层、total、hostScope、truncated 和身份别名冲突。
 const p=await adapter.list(ctx,{})
 demand(Array.isArray(p?.agents)&&p.truncated===false,'CX 清单不完整')
 const seen=new Set(),rows=[]
 for(const r of p.agents){
  const row=cxRow(ctx,r)
  demand(!seen.has(row.id),'CX 清单会话重复')
  seen.add(row.id)
  if(r.kind==='chat'&&row.workspace===ctx.workspace)rows.push(row)
 }
 return rows
}
async function inspect(ctx,adapter){
 const rows=ctx.platform==='codex'?await cxList(ctx,adapter):await openCodeList(ctx,adapter)
 const byId=new Map(rows.map(r=>[r.id,r]))
 demand(byId.size===rows.length,'原生会话重复')
 const b=await adapter.bindings(ctx)
 demand(match(b,ctx,identity)&&b.complete===true&&text(b.revision)&&Array.isArray(b.entries)&&b.entries.length===rows.length,'独立职责名册缺证')
 const history=[],candidates=[]
 for(const e of b.entries){
  const id=idOf(ctx,e?.id),row=byId.get(id)
  demand(row&&[e.workspace,e.instance,e.role,e.source].every(text),'职责证据缺失或重复')
  byId.delete(id)
  if(e.workspace===ctx.workspace){
   demand(e.instance===ctx.instance&&(ctx.platform==='codex'||row.directory===ctx.directory),'工作区实例或地址冲突')
   if(e.role===ctx.role)candidates.push(row)
  }else demand(ctx.platform==='opencode'&&row.directory!==ctx.directory,'会话工作区证据冲突')
  history.push([id,e.workspace,e.instance,e.role,e.source,row])
 }
 demand(candidates.length<=1,'同一职责存在多个会话')
 const target=candidates[0]
 if(target){
  demand(ctx.platform==='codex'||target.parent===null,'不从子会话继承主岗')
  const p=await adapter.get(ctx,target.id)
  let actual
  if(ctx.platform==='codex'){
   demand(p?.places?.length===1&&Array.isArray(p.places)&&
    ['agent','provider','platform'].every(k=>!Object.hasOwn(p,k)||p[k]==='codex')&&
    ['archived','isArchived','deleted','isDeleted'].every(k=>!Object.hasOwn(p,k)||p[k]===false)&&
    (!Object.hasOwn(p,'orcaSessionId')||idOf(ctx,p.orcaSessionId)===target.id)&&
    (!Object.hasOwn(p,'kind')||p.kind==='chat'),'CX 会话未激活或位置冲突')
   actual=cxRow(ctx,p.places[0],true)
  }else{
   demand(exact(p,['data']),'OpenCode 会话读回失败')
   actual=ocInfo(ctx,p.data)
  }
  demand(isDeepStrictEqual(actual,target),'会话身份或原始绑定已变化')
 }
 history.sort((a,b)=>a[0]<b[0]?-1:1)
 return Object.freeze({id:target?.id??null,revision:b.revision,digest:sha(history)})
}

export async function nativeSession(input,adapter,journal){
 demand(exact(input,[...fields,'originalId','create'])&&fields.every(k=>text(input[k]))&&
  ['codex','opencode'].includes(input.platform)&&(!Object.hasOwn(input,'create')||typeof input.create==='boolean'),'请求范围无效')
 const scope=Object.freeze(Object.fromEntries(fields.map(k=>[k,input[k]])))
 const original=Object.hasOwn(input,'originalId')?idOf(scope,input.originalId):null,allow=input.create===true
 const operation=sha(['native-session-v1',...fields.map(k=>scope[k])])
 const ctx=await authority(adapter,scope)
 const seal=sha([operation,...['host','account','instance','principal','grant','directory','version'].map(k=>ctx[k])])
 const check=async()=>demand(isDeepStrictEqual(await authority(adapter,scope),ctx),'会话权限或绑定已变化')
 let previous=await journal.load(operation)
 if(previous!==null){
  demand(previous?.seal===seal&&previous.operation===operation&&['intent','receipt','verified'].includes(previous.state)&&
   (previous.state==='intent'?previous.id===null:idOf(ctx,previous.id)===previous.id),'原操作记录或授权不一致')
  previous=structuredClone(previous)
 }
 const unchanged=async()=>demand(isDeepStrictEqual(await journal.load(operation),previous),'操作记录已被改动')
 async function store(state,id){
  await unchanged()
  const next=Object.freeze({operation,seal,state,id})
  await journal.save(operation,next)
  demand(isDeepStrictEqual(await journal.load(operation),next),'操作记录未确认落盘')
  previous=next
 }
 const read=async()=>{await check();const s=await inspect(ctx,adapter);await check();return s}
 const consistent=async first=>demand(isDeepStrictEqual(await read(),first),'会话清单或职责已变化')
 const result=(status,id)=>({operation,status,id,systemPlan:'unverified',dispatched:false})
 let live=await read(),status='reused'
 if(original!==null)demand(live.id===original,'指定会话缺失或不符，禁止补建')
 if(previous?.id)demand(live.id===previous.id,'原会话缺失或被替换，禁止补建')
 const receipt=r=>{
  demand(r?.operation===operation&&r.grant===ctx.grant&&text(r.source)&&
   r.kind===(ctx.platform==='codex'?'chat':'session'),'创建回执缺失、串单或退为终端')
  return idOf(ctx,r.id)
 }
 if(previous?.state==='intent'){
  demand(typeof adapter.recover==='function','原创建结果待核，禁止重发')
  const id=receipt(await adapter.recover(ctx,{operation}))
  demand(live.id===id,'创建回执与当前会话不一致')
  status='recovered'
 }else if(!live.id){
  await consistent(live)
  await unchanged()
  if(!allow)return result('missing',null)
  demand(ctx.create&&ctx.exclusive===true&&typeof adapter.create==='function','无创建权限或无法独占，禁止创建')
  await store('intent',null)
  await consistent(live)
  await unchanged()
  await check()
  const id=receipt(await adapter.create(ctx,{operation,expected:live}))
  await store('receipt',id)
  live=await read()
  demand(live.id===id,'新建会话未核准，禁止重发')
  status='created'
 }else if(previous?.state==='receipt')status='recovered'
 await consistent(live)
 if(previous?.state!=='verified')await store('verified',live.id)
 await consistent(live)
 await unchanged()
 await check()
 return result(status,live.id)
}
