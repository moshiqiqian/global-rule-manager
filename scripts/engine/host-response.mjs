import {execFileSync} from 'node:child_process'

function check(ok,message){if(!ok)throw Error(message)}
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
const text=value=>typeof value==='string'&&value.trim().length>0

// 仅核实过这些只读命令。请求编号和运行时编号不是身份或授权。
function metadata(args,key,value){
 const command=args.slice(0,2).join(' ')
 if(!['worktree list','agent list','agent show','project list','project setups'].includes(command))return false
 const identifier=x=>text(x)&&x===x.trim()&&/^[A-Za-z0-9._:-]+$/.test(x)
 if(key==='id')return identifier(value)
 return key==='_meta'&&object(value)&&Object.keys(value).length===1&&identifier(value.runtimeId)
}

// 清单用于本机身份判断。远端、遗漏主机、混合范围及未知选择条件均不能证明本机完整性。
function localPage(data,field){
 const {hostScope,...page}=data
 if(Object.hasOwn(data,'hostScope')){
  check(object(hostScope)&&Object.keys(hostScope).length===2&&
   Array.isArray(hostScope.hostIds)&&hostScope.hostIds.length===1&&hostScope.hostIds[0]==='local'&&
   Array.isArray(hostScope.omittedHostIds)&&!hostScope.omittedHostIds.length,'主机清单范围不完整')
 }
 for(const row of data[field]){
  check(object(row)&&((hostScope===undefined&&!Object.hasOwn(row,'hostId'))||row.hostId==='local')&&
   (!Object.hasOwn(row,'host_id')||row.host_id==='local'),'清单含未核实主机')
 }
 return page
}

// 先核整个响应。失败必须抛给调用方，禁止取部分结果或重读掩盖。
export function hostResult(...args){
 return request(false,args)
}
export function repositoryPage(repoId){
 check(text(repoId)&&!/[\s:]/.test(repoId),'仓库标识无效')
 return request(true,['worktree','list','--repo','id:'+repoId])
}
// Only the platform entry can use the current host tool. Existing callers still require Codex.
export function currentPlace(allowUnmounted=false){
 const id=sessionId(process.env.ORCA_AGENT_SESSION_ID)
 return request(false,['agent','show','orca_session_id:'+id],allowUnmounted?'registered':true).places[0]
}
function request(scoped,args,current=false){
 const raw=execFileSync('orca',[...args,'--json'],{encoding:'utf8',maxBuffer:32e6})
 const envelope=JSON.parse(raw)
 if(current)check(envelope?.ok===true,'当前工具来源未确认')
 check(object(envelope)&&Object.hasOwn(envelope,'result')&&Object.entries(envelope).every(([k,v])=>
  k==='result'||(['ok','success'].includes(k)&&v===true)||metadata(args,k,v)),'宿主响应未确认')
 const data=envelope.result
 check(object(data)&&!['ok','success','error','errors','failure','failed'].some(k=>Object.hasOwn(data,k)),'宿主结果异常')
 const [domain,action]=args
 if(action==='list'&&['worktree','agent'].includes(domain))check(args.length===2||scoped,'筛选结果不可替代默认清单')
 if(domain==='project'){
  const field=action==='list'?'projects':'setups',rows=data[field]
  check(envelope.ok===true&&Array.isArray(rows)&&rows.every(r=>object(r)&&text(r.id))&&
   new Set(rows.map(x=>x.id)).size===rows.length,'项目或本地设置清单不完整')
  complete(data,rows.length,field)
  return data
 }
 if(domain==='worktree'&&action==='list')return worktreeList(data)
 if(domain==='agent'&&action==='list')return agentResult(data)
 if(domain==='agent'&&action==='show')return agentResult(data,sessionId(args[2]),current)
 return data
}

// 只处理会话读取。原生号允许带地址前缀，比较时必须归一到同一个完整编号。
export function sessionId(value){
 check(text(value)&&/^(?:orca_session_id:)?[A-Za-z0-9_-]+$/.test(value),'会话编号缺失或格式不明')
 return value.replace(/^orca_session_id:/,'')
}
function agentResult(data,target,current=false){
 const show=target!==undefined,field=show?'places':'agents',rows=data[field]
 check(Array.isArray(rows),'会话结果缺少列表')
 const page=localPage(data,field)
 if(show&&(Object.hasOwn(page,'orcaSessionId')||Object.hasOwn(page,'kind'))){
  check(page.kind==='chat'&&sessionId(page.orcaSessionId)===target,'外层会话身份不符')
  delete page.kind
  delete page.orcaSessionId
 }
 complete(page,rows.length,field)
 if(show&&current==='registered'&&!rows.length){
  check(data.kind==='chat'&&sessionId(data.orcaSessionId)===target,'缺少本机 Chat 原号')
  return data
 }
 if(show)check(rows.length===1,'会话位置不唯一')
 else check(data.truncated===false||['total','totalCount','total_count','hasMore','has_more','hasNextPage','has_next_page','more'].some(k=>Object.hasOwn(data,k)),'会话清单缺少完整性依据')
 const ids=new Set()
 for(const row of rows){
  check(object(row)&&text(row.worktreeId)&&row.worktreeId===row.worktreeId.trim(),'会话工作区缺证')
  const id=sessionId(row.orcaSessionId)
  check(!ids.has(id),'会话编号重复')
  ids.add(id)
  check((!Object.hasOwn(row,'orca_session_id')||sessionId(row.orca_session_id)===id)&&
   (!Object.hasOwn(row,'worktree_id')||row.worktree_id===row.worktreeId),'会话身份字段冲突')
  check(['isArchived','is_archived','archived','deleted','isDeleted','is_deleted'].every(k=>!Object.hasOwn(row,k)||row[k]===false),'会话状态待核')
  if(show){
   const expected=current?row.agent:'codex'
   if(current)check(envelopePlace(data,row,expected,target),'当前工具与会话归属待核')
   check(['provider','platform','agent'].every(k=>!Object.hasOwn(row,k)||row[k]===expected)&&
    sessionId(target)===id&&(!Object.hasOwn(row,'kind')||row.kind==='chat')&&
    (!Object.hasOwn(row,'title')||text(row.title)||current&&row.title===''),'会话位置与请求不符')
  }else check(['chat','terminal'].includes(row.kind)&&text(row.title),'会话清单类型或标题缺证')
 }
 return data
}

function envelopePlace(data,row,tool,id){
 return ['codex','opencode','opencode2','antigravity'].includes(tool)&&data.kind==='chat'&&
  sessionId(data.orcaSessionId)===id&&row.kind==='chat'&&row.hostId==='local'
}

// 存档是已取出的清单，不能借其绕过和当前宿主相同的完整性检查。
export function worktreeList(data){
 const rows=data?.worktrees
 if(Array.isArray(rows))check(rows.every(t=>object(t)&&text(t.projectId)),'缺少独立项目标识，不能以仓库编号代替')
 check(object(data)&&Array.isArray(rows)&&rows.every(t=>object(t)&&
  [t.id,t.path,t.projectId,t.displayName].every(text)&&
  (!Object.hasOwn(t,'repoId')||text(t.repoId)&&t.projectId==='repo:'+t.repoId)&&
  (!Object.hasOwn(t,'isArchived')||typeof t.isArchived==='boolean'))&&
  new Set(rows.map(t=>t.id)).size===rows.length,'工作区清单无效或重复')
 complete(localPage(data,'worktrees'),rows.length,'worktrees')
 return data
}

// 旧清单可只有数组。所有明示的总数和结束信号必须同时成立。
export function complete(data,count,field="messages",nested=false){
 const fail='无法确认宿主清单完整'
 check(data&&typeof data==='object'&&!Array.isArray(data),fail)
 let proof=false
 for(const [key,value] of Object.entries(data)){
  if(!nested&&key===field)continue
  if(!nested&&['pagination','pageInfo','page_info'].includes(key)){
   complete(value,count,field,true)
   proof=true
  }else if(['total','totalCount','total_count'].includes(key)){
   check(Number.isSafeInteger(value)&&value===count,fail)
   proof=true
  }else if(['hasMore','has_more','hasNextPage','has_next_page','more'].includes(key)){
   check(value===false,fail)
   proof=true
  }else if(['truncated','isTruncated','is_truncated','partial'].includes(key)){
   check(value===false,fail)
  }else if(['nextCursor','next_cursor','nextPage','next_page','nextPageToken','next_page_token','nextToken','next_token','next'].includes(key)){
   check(value===null||value==='',fail)
  }else check(false,fail)
 }
 check(proof||(!nested&&field!=='messages'),fail)
}
