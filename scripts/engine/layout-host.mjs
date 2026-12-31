import fs from 'node:fs'
import path from 'node:path'
import {hostResult,sessionId,currentPlace} from './host-response.mjs'
import {sha,same,checked,ensure} from './roots.mjs'

const text=x=>typeof x==='string'&&x.trim()===x&&!!x
const unique=(list,reason)=>{ensure(list.length===1,reason);return list[0]}
export function worktree(allowedWorkspace){
 const id=sessionId(process.env.ORCA_AGENT_SESSION_ID)
 const [p]=hostResult('agent','show','orca_session_id:'+id).places
 return locate(id,p,'codex',allowedWorkspace)
}
export function toolWorktree(platform,allowedWorkspace,unmounted){
 const p=currentPlace(!!unmounted)??unmounted()
 ensure(['opencode','antigravity'].includes(platform)&&allowedWorkspace&&
  (p.agent===platform||platform==='opencode'&&p.agent==='opencode2'),'工具或根待核')
 return {...locate(sessionId(p.orcaSessionId),p,p.agent,allowedWorkspace),provider:p.agent}
}
function locate(id,p,tool,allowedWorkspace){
 const list=hostResult('worktree','list')
 const w=unique(list.worktrees.filter(t=>t.id===p.worktreeId),'会话工作区缺失或重复')
 const projects=hostResult('project','list').projects
 const setups=hostResult('project','setups','--host','local').setups
 const one=(t,tree)=>{
  ensure(t.hostId==='local'&&t.isArchived===false&&typeof t.isMainWorktree==='boolean'&&
   [t.id,t.instanceId,t.projectHostSetupId,t.projectId,t.repoId].every(text)&&
   t.displayName===path.basename(t.path),'位置、主机、项目或实例依据冲突')
  ensure(list.worktrees.filter(r=>r.instanceId===t.instanceId&&r.hostId==='local').length===1,'工作区实例重复')
  const project=unique(projects.filter(r=>r.id===t.projectId),'项目绑定缺失或重复')
  const setup=unique(setups.filter(r=>r.id===t.projectHostSetupId),'本机设置缺失或重复')
  ensure(project.kind==='folder'&&Array.isArray(project.sourceRepoIds)&&project.sourceRepoIds.includes(t.repoId)&&
   setup.hostId==='local'&&setup.projectId===project.id&&setup.repoId===t.repoId&&
   setup.setupState==='ready'&&setup.kind==='folder','项目与本机设置不一致')
  const siblings=list.worktrees.filter(x=>x.hostId==='local'&&x.projectId===project.id&&x.projectHostSetupId===setup.id)
  const main=unique(siblings.filter(x=>x.isMainWorktree===true),'项目默认工作区缺失或多解')
  ensure(main.repoId===t.repoId&&text(main.instanceId)&&main.isArchived===false&&main.path===setup.path&&
   main.displayName===project.displayName&&path.basename(main.path)===main.displayName&&
   !main.parentWorktreeId&&new Set(siblings.map(x=>x.instanceId)).size===siblings.length,'项目主工作区绑定不符')
  if(tree){
   // Bound the native paths lexically before the first filesystem probe.
   if(allowedWorkspace)ensure(t===main&&path.isAbsolute(t.path)&&path.normalize(t.path)===t.path&&
    same(allowedWorkspace,path.dirname(t.path))&&
    (tool!=='codex'||['综合','开发','质检','测试','杂活','调度'].includes(main.displayName)),
    '当前工作区不在明示的项目根')
   for(const dir of [t.path,main.path])ensure(fs.statSync(checked(dir)).isDirectory()&&
    list.worktrees.filter(x=>same(x.path,dir)).length===1,'当前工作区位置不唯一，候选 '+dir)
  }
  return {dir:main.path,name:main.displayName,project:project.id,setup:setup.id,root:main.id,instance:main.instanceId,
   workspaces:siblings.filter(x=>x.isArchived===false).map(x=>({id:x.id,instance:x.instanceId,name:x.displayName,path:x.path,main:x.isMainWorktree})).sort((a,b)=>a.id.localeCompare(b.id))}
 }
 ensure(p.kind==='chat'&&p.agent===tool&&p.hostId==='local'&&
  (!p.projectId||p.projectId===w.projectId)&&(!p.instanceId||p.instanceId===w.instanceId)&&
  (!p.cwd||same(p.cwd,w.path)),'当前对话与工作区冲突')
 const main=one(w,true)
 const owner=sha(JSON.stringify([p.hostId,main.setup,main.project,main.root,main.instance]))
 const proof=sha(JSON.stringify([id,owner,w.id,w.instanceId,main]))
 const hierarchy=workspace=>[...new Set(['综合','开发','质检','测试','杂活','调度'])].map(name=>{
  const dir=path.join(workspace,name),members=list.worktrees.filter(x=>same(dir,x.path))
  const setup=setups.filter(x=>x.hostId==='local'&&same(dir,x.path))
  if(!members.length&&!setup.length)return {name,workspaces:[],binding:null}
  const t=unique(members,'项目位置冲突 '+name)
  const match=one(t,true)
  ensure(t.isMainWorktree&&match.name===name&&setup.length===1&&setup[0].id===match.setup,'项目绑定冲突 '+name)
  for(const row of match.workspaces){
   const tree=unique(list.worktrees.filter(x=>x.id===row.id),'工作区冲突')
   one(tree,true)
  }
  const pin=sha(JSON.stringify(['local',match.setup,match.project,match.root,match.instance]))
  return {name,pin,workspaces:match.workspaces.map(({name,path,main})=>({name,path,main})),binding:sha(JSON.stringify(match))}
 })
 function origin(dir,pin){
  const row=unique(list.worktrees.filter(t=>same(t.path,dir)),'原始环境位置缺失或冲突')
  const match=one(row,true)
  ensure(row.isMainWorktree&&pin===sha(JSON.stringify(['local',match.setup,match.project,match.root,match.instance])),'原始环境实例已变，暂停读取')
 }
 function primary(name){
  const dir=path.join(allowedWorkspace,name)
  const t=unique(list.worktrees.filter(t=>same(t.path,dir)),'本端岗位位置待核')
  const role=one(t,false)
  ensure(t.isMainWorktree&&t.path===dir&&role.name===name&&
   setups.filter(x=>x.hostId==='local'&&same(x.path,dir)).length===1,'缺少本端主工作区')
  return role
 }
 return {...main,owner,proof,hierarchy,origin,primary,current:w.path,child:!w.isMainWorktree,
  ...(allowedWorkspace?{localRows:list.worktrees}:{})}
}
