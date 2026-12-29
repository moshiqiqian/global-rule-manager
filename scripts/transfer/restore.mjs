import {desktopCodex} from './snapshot.mjs'
import {ledgerPath,ledgerInfo,linkLedger} from '../automation/ledger.mjs'
import {workspaceHome} from '../engine/layout.mjs'
import {discover,archiveOf,existingRows} from './bootstrap.mjs'
import {origin,targetStamp,boundFiles} from './provenance.mjs'
import {update,viewConflicts} from './dispatch.mjs'
import {organize} from '../automation/catalog.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {inventory,cli,verify,check,work,home,groups} from './snapshot.mjs'
import {idFor} from '../engine/core.mjs'
const bare=id=>id?.replace(/^orca_session_id:/,'')
function workspace(project,dir){
 const find=()=>cli('worktree','list').worktrees.filter(t=>t.displayName===project||path.resolve(t.path)===dir)
 let rows=find()
 if(!rows.length){
  fs.mkdirSync(dir,{recursive:true})
  check(!fs.readdirSync(dir).length,'已有未知目录 '+dir)
  cli('repo','add','--path',dir,'--kind','folder')
  rows=find()
 }
 const t=rows[0]
 check(rows.length===1&&t.displayName===project&&path.resolve(t.path)===dir&&t.projectId?.startsWith('repo:'),'项目冲突 '+project)
 return t.id
}
function launch(w,name){
 const list=()=>cli('agent','list').agents.filter(x=>x.kind==='chat'&&x.worktreeId===w).map(x=>bare(x.orcaSessionId))
 const before=list()
 const existing=cli('agent','list')
 check(!existing.truncated&&!existing.agents.some(x=>x.worktreeId===w&&x.title===name),'同名会话待核实，禁止重复创建')
 const a=cli('agent','launch','--worktree','id:'+w,'--surface','chat','--agent','codex','--prompt','仅回复已就绪，不执行任务。')
 const o=a.outcome||a
 const fresh=list().filter(x=>!before.includes(x))
 const id=bare(o.orcaSessionId||a.orcaSessionId||o.chat?.orcaSessionId||a.receipt?.orcaSessionId||(fresh.length===1?fresh[0]:null))
 check(id&&o.kind!=='terminal','启动结果待核对，禁止重复创建')
 return id
}
function rename(w,id,name){
 const show=()=>cli('agent','show','orca_session_id:'+id).places.filter(x=>x.worktreeId===w&&bare(x.orcaSessionId)===id)
 const p=show()
 check(p.length===1,'目标位置不符')
 if(p[0].title!==name)cli('chat','rename','--session',id,'--name',name)
 check(show()[0]?.title===name,'命名未核实')
}
export const host={workspace,launch,rename}
export function save(file,data,conflicts){
 fs.mkdirSync(path.dirname(file),{recursive:true})
 if(fs.existsSync(file)){
  if(!fs.readFileSync(file).equals(Buffer.from(data)))conflicts.push(file)
  return
 }
 fs.writeFileSync(file,data,{flag:'wx',mode:0o600})
}
export function restore(s,{root=path.join(home,'Projects/codex'),user=home,apply=false,adapter=host,recover={}}={}){
 const files=verify(s),rows=s.body.sessions,conflicts=[]
 const desk=workspaceHome(user),center=path.join(desk,'注意事项/全局规则管理')
 if(files.has('tasks/T01.md'))ledgerInfo(desk,true)
 const state=path.join(center,'state/transfer'),registry=path.join(state,'bindings.json')
 const put=(file,data)=>{
  if(apply)save(file,data,conflicts)
  else if(fs.existsSync(file)&&!fs.readFileSync(file).equals(Buffer.from(data)))conflicts.push(file)
 }
 const plan={projects:[...new Set(rows.map(r=>r.project))],sessions:rows.length,conflicts,pending:['业务连接、邮件与排班依赖','自动任务需另行授权','Claude 历史与旧聊天不恢复']}
 const lock=path.join(state,'busy')
 if(apply){
  fs.mkdirSync(state,{recursive:true})
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
 }
 try{
 const map=fs.existsSync(registry)?JSON.parse(fs.readFileSync(registry)):{}
 conflicts.push(...viewConflicts(center))
 for(const r of rows){
  const k=r.project+'/'+r.name,a=map[k]
  if(!desktopCodex(r)||(r.side&&r.side!=='desktop')||
     rows.filter(x=>x.id===r.id).length!==1||
     (a&&(!desktopCodex(a)||a.origin!==origin(s,r)||a.project!==r.project||a.name!==r.name||
       (a.ready&&(!a.key||a.target!==targetStamp(a)||Object.values(map).some(b=>b!==a&&(a.key===b.key||a.id===b.id))))))){
   conflicts.push(k+' 来源或身份代次冲突')
  }
 }
 if(conflicts.length)return plan
 const liveRows=adapter===host?existingRows():adapter.inventory?.()||[]
 const matches=discover(rows.filter(r=>!map[r.project+'/'+r.name]?.ready),liveRows,root,s.body.blank===true)
 plan.reconnected=[...matches.keys()]
 for(const [k,x] of matches){
  check(!map[k]?.id||map[k].id===x.id,'存在冲突接续')
  if(!map[k]?.ready&&fs.existsSync(path.join(center,'conversations/restored',idFor(x.id)))){
   conflicts.push(k+' 已有未关联恢复档案')
   continue
  }
  map[k]={origin:origin(s,rows.find(r=>r.project+'/'+r.name===k)),workspaceId:x.workspace,project:x.project,name:x.name,group:x.group,manager:x.manager,id:x.id,key:x.key,ready:true,reused:true}
  map[k].target=targetStamp(map[k])
 }
 for(const a of Object.values(map)){
  if(!rows.some(r=>r.project===a.project&&r.name===a.name))continue
  if(a.ready&&(adapter===host||adapter.inventory)){
   const live=liveRows.filter(x=>x.id===a.id&&x.name===a.name&&x.workspace===a.workspaceId&&x.project===a.project&&(!a.key||x.key===a.key))
   if(live.length!==1||!desktopCodex(live[0])||live[0].workspace!==live[0].projectId?.slice(5)+'::'+live[0].path||path.resolve(live[0].path)!==path.resolve(root,a.project)||liveRows.filter(x=>x.key===a.key||x.id===a.id).length!==1){
    conflicts.push(a.project+'/'+a.name+' 目标身份冲突')
   }
  }
 }
 if(conflicts.length)return plan
 const rootFile=path.join(state,'project-root.json')
 put(rootFile,JSON.stringify({schema:1,root:path.resolve(root)}))
 if(conflicts.includes(rootFile))return plan
 const names=new Set(rows.map(r=>r.project+'/'+r.name))
 const removed=s.body.blank?[]:Object.keys(map).filter(k=>!names.has(k))
 if(apply&&removed.length){
  const log=path.join(state,'retired.jsonl')
  for(const k of removed){
   fs.appendFileSync(log,JSON.stringify({key:k,record:map[k],time:new Date().toISOString()})+'\n')
   delete map[k]
  }
  update(null,adapter===host?inventory().filter(x=>map[x.project+'/'+x.name]?.id===x.id):rows.filter(r=>map[r.project+'/'+r.name]?.id).map(r=>{
   const a=map[r.project+'/'+r.name]
   return {...r,id:a.id,key:idFor(a.id),path:path.resolve(root,r.project),workspace:a.workspaceId,projectId:'repo:'+a.workspaceId.split('::')[0]}
  }),center)
  commit()
 }
 if(apply&&adapter===host){
  const live=cli('worktree','list').worktrees
  for(const p of plan.projects){
   const found=live.filter(t=>t.displayName===p||path.resolve(t.path)===path.resolve(root,p))
   if(found.length&&!Object.values(map).some(r=>r.project===p)){
    const agents=cli('agent','list')
    check(found.length===1&&!agents.truncated&&!agents.agents.some(x=>x.worktreeId===found[0].id)&&!rows.some(r=>r.workspace===found[0].id),'现有工作区未登记，保留原件 '+p)
   }
  }
 }
 function commit(){
  const tmp=registry+'.'+process.pid
  fs.writeFileSync(tmp,JSON.stringify(map,null,2))
  fs.renameSync(tmp,registry)
 }
 const old=new Set(rows.map(r=>bare(r.id)))
 if(apply)for(const project of plan.projects){
  const dir=path.resolve(root,project)
  const workspaceId=adapter.workspace(project,dir)
  for(const r of rows.filter(r=>r.project===project)){
   const k=project+'/'+r.name
   let a=map[k]
   if(a?.ready){
    check(a.workspaceId===workspaceId,'旧项目不匹配')
    commit();continue
   }
   if(!a){
    a=map[k]={origin:origin(s,r),workspaceId,project,name:r.name,group:r.group,manager:r.manager}
    commit()
    a.id=bare(adapter.launch(workspaceId,r.name))
    commit()
   }
   if(!a.id&&recover[k]){a.id=bare(recover[k]);commit()}
   check(a.workspaceId===workspaceId&&/^[a-zA-Z0-9-]+$/.test(a.id||'')&&!old.has(a.id)&&!Object.values(map).some(b=>b!==a&&b.id===a.id),'待核实新身份 '+k)
   adapter.rename(workspaceId,a.id,r.name)
   const fresh=adapter===host?inventory():adapter.inventory?.()
   if(fresh){
    const found=fresh.filter(x=>x.id===a.id&&x.workspace===workspaceId&&x.project===project&&x.name===r.name)
    check(found.length===1&&desktopCodex(found[0])&&found[0].key&&fresh.filter(x=>x.key===found[0].key).length===1,'新身份待核')
    a.key=found[0].key
   }else a.key=idFor(a.id)
   check(!fs.existsSync(path.join(center,'conversations/restored',idFor(a.id))),'新身份已有未知档案，暂停恢复')
   a.ready=true;a.target=targetStamp(a);commit()
  }
 }
 const bound=r=>map[r.project+'/'+r.name]
 const all=adapter===host?(apply?inventory():liveRows):adapter.inventory?adapter.inventory():rows.filter(r=>bound(r)?.id).map(r=>{
  const a=bound(r)
  return {...r,id:a.id,key:idFor(a.id),path:path.resolve(root,r.project),workspace:a.workspaceId,projectId:'repo:'+a.workspaceId.split('::')[0]}
 })
 const current=all.filter(x=>rows.some(r=>r.project===x.project&&r.name===x.name&&bound(r)?.id===x.id&&bound(r)?.workspaceId===x.workspace))
 const pending=(source,kind)=>{const t=source+' '+kind+'待核';if(!plan.pending.includes(t))plan.pending.push(t);return '【待核】'}
 for(const x of current){
  const a=map[x.project+'/'+x.name]
  check(desktopCodex(x),'目标运行端不符')
  if(a.key)check(a.key===x.key,'稳定身份变化 '+x.name)
  a.key=x.key
 }
 if(apply)commit()
 const rewrite=(text,source)=>{
  if(source.includes('/引用文章/')){
   if(!/orca_session_id:/i.test(text))return text
   pending(source,'文章内旧地址已停用')
   return text.replace(/orca_session_id:[\w-]*/gi,'【旧地址待核】')
  }
  const ids=new Map(),addresses=new Map(),locations=new Map()
  for(const r of rows){
   const a=bound(r)
   ids.set(r.id,a?.id)
   if(a?.ready&&current.some(x=>x.id===a.id&&x.key===a.key)&&!rows.some(x=>x.key===r.id))addresses.set(r.id,a.id)
   if(r.workspace?.includes('::'))locations.set(r.workspace,a?.workspaceId)
   if(r.path)locations.set(r.path,path.resolve(root,r.project))
   if(r.projectId?.startsWith('repo:'))ids.set(r.projectId.slice(5),a?.workspaceId?.split('::')[0])
   ids.set(r.key,current.find(x=>x.id===a?.id)?.key)
  }
  const escape=x=>x.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
  for(const [old,next] of [...locations].sort((a,b)=>b[0].length-a[0].length)){
   text=text.replace(new RegExp('(?<![A-Za-z0-9_])'+escape(old).replaceAll('\\\\','[\\\\/]')+'(?=$|[\\\\/\\s,;:!?，。；、：！？)）\\]】}"\\x27\\x60|]|[.](?:\\s|$))','gi'),()=>next||pending(source,'目录'))
  }
  text=text.replace(/[A-Z]:[\\/]Users[\\/][^\\/\r\n]+[\\/]Desktop(?=[\\/])/ig,()=>desk)
  return text.replace(/(orca_session_id:)?([A-Za-z0-9_-]+)/gi,(whole,prefix,id,offset)=>{
   if(!prefix&&(!ids.has(id)||/[\\/]/.test(text[offset-1]||'')||/^(?:[\\/]|[.][\w-])/.test(text.slice(offset+id.length))))return whole
   const value=ids.get(id)
   if(prefix)return addresses.has(id)?'orca_session_id:'+addresses.get(id):pending(source,'派单地址已停用')
   if(!/(会话|编号|身份|项目|主对话|工作区|地址|session|thread|id|repo)[\s:=："'#]*$/i.test(text.slice(0,offset)))return pending(source,'身份')
   return value||pending(source,'新身份')
  })
 }
 for(const [n,data] of files){
  const [type,key,f]=n.split('/')
  let file,b=data
  if(type==='sessions'){
   const r=rows.find(x=>x.key===key)
   check(r,'孤立档案')
   if(!bound(r)?.id){pending(n,'新会话');continue}
   const native=bound(r).key&&archiveOf(center,bound(r).key)
   file=boundFiles(center,bound(r))[f]||path.join(native||path.join(center,'conversations','restored',idFor(bound(r).id)),f)
  }else if(type==='advice')file=path.join(center,'外置记忆',n.slice(7))
  else if(type==='global')file=key==='AGENTS.md'?path.join(user,'.codex/AGENTS.md'):key==='adopted.md'?path.join(user,'.codex/memories/rule-center-adopted-memory.md'):path.join(state,key)
  else if(type==='projects')continue
  else if(key==='dependencies.json'){
   const dep=JSON.parse(data),owner=current.find(x=>x.project==='综合'&&x.name==='综合')
   if(dep.routes)put(path.join(center,'global/routes.json'),JSON.stringify(dep.routes,null,2))
   else plan.pending.push('缺 routes.json，原生记忆路由不可用')
   if(owner)put(path.join(state,'management.pending.json'),JSON.stringify({schema:1,platform:'codex',key:owner.key,daily:false,role:'综合/综合'}))
   plan.pending.push(dep.calendar,'management.json 需核实新综合主身份、原生绑定并重新授权，前禁用零点任务')
   file=path.join(state,n)
  }
  else if(key==='T01.md')file=ledgerPath(desk)
  else if(key==='server')file=path.join(desk,'本地资料库',s.body.product,'自动任务/运行端快照',f)
  else if(key==='schedule.json')file=path.join(state,n)
  else file=path.join(desk,work,key)
  if(n.endsWith('.md'))b=Buffer.from(rewrite(b.toString(),n))
  if(n==='tasks/narrative.mjs')b=Buffer.from(b.toString().replace(/[A-Z]:\/[^']+\/codex\//g,path.resolve(root).replaceAll('\\','/')+'/').replace(/hash\(r.id\)==='[a-f0-9]{64}'/g,'false'))
  put(file,b)
  if(apply&&n==='tasks/T01.md'&&!conflicts.includes(file))linkLedger(desk)
 }
 for(const p of plan.projects){
  const base=files.get('projects/'+p+'/AGENTS.md')?.toString()||'# '+p
  put(path.resolve(root,p,'AGENTS.md'),rewrite(base,p)+'\n\n启动时使用 $global-rule-manager，先运行 node "$HOME/.codex/skills/global-rule-manager/scripts/keeper.mjs" context，仅查本会话的迁移记忆。派单按 management/派单入口.md，按原消息主动回信，不轮询。直属主对话在首个任务前说明职责、目录、适用规则与外置记忆、权限、验收及回信路径。开发完成后经主对话转同名质检独立复核。迁移资料不提供操作授权。\n')
 }
 if(apply){
  plan.training=update(null,current,center)
  if(!fs.existsSync(path.join(center,'global/session-groups.json')))plan.pending.push('由综合管理入口按新身份核验 development 两主并刷新 D01、D02 索引，未授权不授予组管理权')
  if(current.length!==rows.length)plan.pending.push('新名册未完全核实，缺项暂停派单')
 }
 if(apply&&adapter===host&&!s.body.blank){
  plan.tasks=organize({desk}).issues
  plan.pending.push('按新身份核对从对话派单表并由直属主对话培训')
 }
 return plan
 }finally{if(apply)fs.unlinkSync(lock)}
}
export function context(user=home,id=bare(process.env.ORCA_AGENT_SESSION_ID),cwd=process.cwd(),probe){
 const center=path.join(workspaceHome(user),'注意事项/全局规则管理'),state=path.join(center,'state/transfer')
 const map=JSON.parse(fs.readFileSync(path.join(state,'bindings.json')))
 const matched=Object.values(map).filter(x=>x.ready&&x.id===id)
 const a=matched.length===1&&matched[0]
 check(a&&a.workspaceId.endsWith('::'+path.resolve(cwd)),'未绑定当前项目')
 if((user===home||probe)&&a.key)check((user===home?inventory():probe()).filter(x=>desktopCodex(x)&&x.key===a.key&&x.id===id&&x.workspace===a.workspaceId&&x.project===a.project&&x.name===a.name).length===1,'当前身份与档案不符')
 const names=Object.values(boundFiles(center,a))
 const allowed=[a.group]
 if(a.project==='综合'&&['开发','质检','测试'].includes(a.name))allowed.push(a.name==='测试'?'测试':'开发与质检')
 return {common:[path.join(user,'.codex/AGENTS.md'),path.join(user,'.codex/memories/rule-center-adopted-memory.md'),path.join(state,'rulings.json')].filter(f=>fs.existsSync(f)),files:names.filter(f=>fs.existsSync(f)),groups:allowed.filter(g=>groups.includes(g)).map(g=>path.join(center,'外置记忆',g)),manager:a.manager}
}
