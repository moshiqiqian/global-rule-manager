import fs from 'node:fs'
import path from 'node:path'
import {checked,ensure,sha} from '../engine/roots.mjs'
import {anchor,describe,under} from '../engine/platform-scope.mjs'
import {digest} from '../engine/codex-local.mjs'
import {catalogPlan} from '../memory/platform-catalog.mjs'
import {projectTemplate} from './project-template.mjs'
import {publish} from './offline-io.mjs'

// Workspace directories are independent of business leads and group membership.
export const offices=Object.freeze(['综合','开发','质检','测试','杂活','调度'])
const stat=p=>fs.lstatSync(checked(p),{throwIfNoEntry:false,bigint:true})
const identity=t=>t&&[t.dev,t.ino,t.birthtimeNs].map(String)
function files(s){
 const root=path.dirname(s.workspace)
 ensure(!s.sandbox&&path.basename(root)===s.platform&&path.dirname(root)===path.dirname(s.manager),
  '六岗须在当前工具已核工作区根下')
 const base=stat(root)
 ensure(base?.isDirectory()&&base.ino>0n,'项目根缺失或不明')
 const catalog=catalogPlan(s)
 const stamp=[identity(base),catalog.layoutVersion,catalog.ids,catalog.directories,catalog.create]
 const entries=[...catalog.entries],roles=[]
 for(const role of offices){
  const file=role+'/AGENTS.md'
  try{
   const dir=under(root,role),folder=stat(dir)
   ensure(!folder||folder.isDirectory()&&folder.ino>0n,'岗位目录不安全')
   const target=under(root,file),prior=stat(target)
   ensure(!prior||prior.isFile()&&prior.nlink===1n&&prior.ino>0n,'项目约定不独立')
   // Existing text is private. Even to preview, inspect only the file identity.
   const template=prior?null:Buffer.concat([projectTemplate(role),Buffer.from(
    '\n\n在本端项目原对话使用已启用的 global-rule-manager。先用 scripts/keeper.mjs platform status 核本人和两根。用 platform init 预演本人绑定，获准后按本次摘要补缺。用 platform read --summary 和 platform read --item index 核本人适用记忆。目录和模板不授予组权。\n')])
   if(template)entries.push([target,template])
   stamp.push([role,identity(folder),prior?[...identity(prior),String(prior.mtimeNs),String(prior.size)]:sha(template)])
   roles.push({role,directory:folder?'reuse':'create',template:prior?'preserve':'create',file})
  }catch{
   roles.push({role,file,template:'pending',directory:'pending',reason:'路径、链接或文件身份冲突，保留待核'})
   stamp.push([role,'pending'])
  }
 }
 const token=digest(['six-roles',s.version,stamp])
 return {root,catalog,roles,entries,token}
}

export async function initializeRoles(ctx,o){
 const {scope:s,recheck}=ctx
 const plan=files(s),{roles,catalog,entries,token}=plan
 recheck()
 ensure(files(s).token===token,'预演期间目录、身份或项目约定变化')
 if(o.native){
  const {nativeRoles}=await import('./platform-orca.mjs')
  return nativeRoles(ctx,plan,o)
 }
 const view={...describe(s),token,roles,create:catalog.create,directories:catalog.directories,
  index:catalog.index,filesWritten:0,applied:0,phase:'files',native:'请另用 platform init --native 逐岗核原生状态',
  roster:'未改名册',sharing:'按原权另核',complete:false}
 if(!o.apply)return view
 ensure(o.expect===token,'六岗预演已变化，须重新核对')
 if(entries.length||catalog.folders.length){
  let first=true
  publish(entries,()=>{
   recheck()
   if(first)ensure(files(s).token===token,'目录或约定在写入前已变化')
   first=false
  },undefined,catalog.folders,undefined,()=>{
   const after=files(s)
   ensure(!after.entries.length&&!after.catalog.folders.length&&anchor(s).present&&
    roles.every((r,i)=>r.template==='pending'||after.roles[i].template==='preserve'),'六岗文件回读不符')
   recheck()
  })
  view.applied=1
  view.filesWritten=entries.length
 }
 view.initialized=anchor(s).present
 view.roles=roles.map(r=>({...r,readback:r.template==='pending'?'pending':r.template==='create'?'created':'preserved'}))
 view.filesComplete=roles.every(r=>r.template!=='pending')
 return view
}
