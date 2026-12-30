import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {posix,win32} from 'node:path'

const check=(condition,message)=>{if(!condition)throw Error(message)}
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const text=x=>typeof x==='string'&&!!x&&x===x.trim()&&!/[\x00-\x1f\x7f]/.test(x)
const only=(x,keys)=>object(x)&&Object.keys(x).every(k=>keys.includes(k))
const same=(x,y,keys)=>object(x)&&keys.every(k=>Object.hasOwn(x,k)&&x[k]===y[k])
const subset=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x[k]]))
const scope=['platform','project','workspace','role']
const identity=[...scope,'account','instance','principal','host','directory','version','grant']
const permissions=[...identity,'read','create','exclusive','roleClass','fixedVerified','temporary']
const operationKey=c=>createHash('sha256').update(JSON.stringify(['native-session-v1',...scope.map(k=>c[k])])).digest('hex')
const absolute=s=>text(s)&&(posix.isAbsolute(s)||/^[a-z]:[\\/]/i.test(s)&&win32.isAbsolute(s))
const sessionId=(cx,id)=>{
 check(text(id)&&(cx?/^(?:orca_session_id:)?[a-zA-Z0-9_-]+$/:/^ses[a-zA-Z0-9_-]*$/).test(id),'原生会话号待核')
 return cx?id.replace(/^orca_session_id:/,''):id
}
function cxCreated(ctx,result){
 // 仅接受明确 Chat、实际 ID 与独立原始回执。不得用清单差集、launchId 或 operationId 补 ID。
 check(object(result)&&result.outcome?.kind==='chat','CX 未明确创建 Chat')
 const ids=[]
 for(const r of [result,result.outcome,result.outcome.chat,result.receipt]){
  if(r===undefined)continue
  check(object(r)&&['ok','success','failed','error','errors','failure'].every(k=>!Object.hasOwn(r,k))&&
   ['kind','surface'].every(k=>!Object.hasOwn(r,k)||r[k]==='chat')&&
   ['agent','provider','platform'].every(k=>!Object.hasOwn(r,k)||r[k]==='codex')&&
   ['hostId','host_id'].every(k=>!Object.hasOwn(r,k)||r[k]===ctx.host)&&
   ['worktreeId','worktree_id'].every(k=>!Object.hasOwn(r,k)||r[k]===ctx.workspace),'CX 创建回执矛盾')
  for(const key of ['orcaSessionId','orca_session_id'])if(Object.hasOwn(r,key))ids.push(sessionId(true,r[key]))
 }
 check(ids.length&&new Set(ids).size===1,'CX 原生会话号缺失或冲突')
 return {id:ids[0],kind:'chat'}
}
function ocCreated(ctx,result){
 const r=result?.data
 check(only(result,['data'])&&object(r)&&r.projectID===ctx.project&&r.location?.directory===ctx.directory&&
  !Object.hasOwn(r,'parentID')&&!Object.hasOwn(r,'fork')&&object(r.time)&&Number.isSafeInteger(r.time.created)&&
  Number.isSafeInteger(r.time.updated)&&!Object.hasOwn(r.time,'archived'),'OpenCode 创建位置或会话不符')
 return {id:sessionId(false,r.id),kind:'session'}
}

// service 是本机受信服务对象，不接受用户传来的函数名、地址、权限开关或回执文件。
// CX 注入仓库 hostResult。OpenCode 使用 v2.3.2 的协议参数分组，不假设某个 SDK 的调用形式。
// service.session 必须先核 HTTP 成败、版本和响应 schema，返回协议响应体，禁止回退至另一服务。
// createOnce 必须独占到调用落盘，原子复核授权、清单、角色缺席、操作与前置版本，保留原始回执。
// 缺独占、不可独立确认回执、未验证命令封装或无法保证作用域时，服务不得提供创建能力。
export function sessionAdapter(platform,service){
 const cx=platform==='codex'
 check((cx||platform==='opencode')&&typeof service?.authorize==='function'&&typeof service.bindings==='function'&&
  (cx?typeof service.hostResult==='function':typeof service.session?.list==='function'&&typeof service.session.get==='function'),'缺少平台查询或独立核身能力')
 const canCreate=[service.creationProof,service.createOnce,service.receipt,cx?service.hostResult:service.session.create].every(f=>typeof f==='function')
 async function authorize(input){
  check(only(input,scope)&&input.platform===platform&&scope.every(k=>text(input[k])),'会话请求范围不符')
  const target=Object.freeze(subset(input,scope)),a=await service.authorize(target)
  check(same(a,target,scope)&&identity.every(k=>text(a[k]))&&a.read===true&&a.current===true&&a.bound===true&&
   typeof a.create==='boolean'&&absolute(a.directory)&&(cx?a.version==='1.4.318'&&a.host==='local':a.version==='2.3.2'),'平台版本、权限或当前绑定待核')
  check(a.roleClass==='fixed'&&a.fixedVerified===true&&a.temporary===false,'临时或未核角色须按调度名额和任务操作办理')
  return Object.freeze({...subset(a,permissions),create:a.create&&canCreate,exclusive:a.exclusive===true&&canCreate})
 }
 async function current(ctx){
  check(same(await authorize(subset(ctx,scope)),ctx,permissions),'会话授权或绑定已经变化')
 }
 async function bindings(ctx){
  await current(ctx)
  const b=await service.bindings(ctx)
  check(same(b,ctx,identity)&&b.complete===true&&b.current===true&&b.independent===true&&text(b.revision)&&
   Array.isArray(b.entries)&&b.entries.every(r=>r?.active===true&&text(r.source)),'缺少独立在用职责证据')
  return b
 }
 async function list(ctx,query){
  await current(ctx)
  if(cx){
   check(only(query,[]),'不接受筛选的 CX 清单')
   return service.hostResult('agent','list')
  }
  check(only(query,['cursor'])&&text(query.cursor)||only(query,['project','archived'])&&query.project===ctx.project&&query.archived==='false','OpenCode 清单范围不符')
  return service.session.list({query:{...query}})
 }
 async function get(ctx,id){
  await current(ctx)
  const sessionID=sessionId(cx,id)
  return cx?service.hostResult('agent','show','orca_session_id:'+sessionID):service.session.get({params:{sessionID}})
 }
 async function recover(ctx,{operation}){
  await current(ctx)
  check(operation===operationKey(ctx)&&typeof service.receipt==='function','无法回查同一操作')
  const r=await service.receipt(ctx,{operation})
  check(same(r,ctx,identity)&&r.operation===operation&&r.verified===true&&r.independent===true&&text(r.source),'原生操作关联待核')
  const target=cx?cxCreated(ctx,r.original):ocCreated(ctx,r.original)
  check(sessionId(cx,r.id)===target.id&&r.kind===target.kind,'原始回执与登记冲突')
  return {...target,operation,grant:ctx.grant,source:r.source}
 }
 async function create(ctx,{operation,expected}){
  check(canCreate&&ctx.create===true&&ctx.exclusive===true&&operation===operationKey(ctx)&&
   expected?.id===null&&text(expected.revision)&&text(expected.digest)&&/^[a-f0-9]{64}$/.test(expected.digest),'创建前提不成立')
  const request=Object.freeze({operation,expected:Object.freeze({...expected})})
  const verify=async()=>{
   await current(ctx)
   const p=await service.creationProof(ctx,request)
   check(same(p,ctx,identity)&&p.operation===operation&&isDeepStrictEqual(p.expected,request.expected)&&
    p.allowed===true&&p.absent===true&&p.exclusive===true&&p.receiptSupported===true&&p.recoverable===true&&text(p.source),'缺少创建独占、原生回执或缺席证据')
   return p.source
  }
  const source=await verify()
  let active=true,calls=0,target
  try{
   await service.createOnce(ctx,request,async()=>{
    check(active&&++calls===1,'禁止再次发起创建')
    check(await verify()===source&&active&&calls===1,'调用前创建依据已改变')
    // 不传 prompt、模型、权限或 parentID。绝不以工作目录隐式选定目标。
    target=Object.freeze(cx
     ?cxCreated(ctx,await service.hostResult('agent','launch','--worktree','id:'+ctx.workspace,'--surface','chat','--agent','codex'))
     :ocCreated(ctx,await service.session.create({payload:{location:{directory:ctx.directory}}})))
    return target
   })
  }finally{active=false}
  check(calls===1&&target,'原生创建结果待核，禁止补发')
  const receipt=await recover(ctx,{operation})
  check(same(receipt,target,['id','kind']),'创建后目标与原始回执不一致')
  return receipt
 }
 return Object.freeze({authorize,bindings,list,get,create,recover})
}
