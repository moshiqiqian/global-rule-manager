import {desktopCodex} from './snapshot.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {hash,idFor} from '../engine/core.mjs'
import {archiveOf} from './bootstrap.mjs'
import {check} from './snapshot.mjs'

export function origin(s,r){
 return hash(JSON.stringify([s.body.blank===true,s.body.source,r.platform||'codex',r.side||'desktop',
  r.project,r.projectId,r.workspace,r.path,r.name,r.id,r.key,r.generation,r.group,r.manager]))
}
export const targetStamp=a=>hash(JSON.stringify([a.project,a.name,a.workspaceId,a.id,a.key,a.origin,a.group,a.manager]))
export function boundFiles(center,a){
 check(a?.ready&&desktopCodex(a)&&a.key&&a.origin&&a.target===targetStamp(a),'缺少可核验来源或身份已变化')
 const native=archiveOf(center,a.key),restored=path.join(center,'conversations/restored',idFor(a.id))
 const result={}
 for(const folder of [native,restored].filter(Boolean)){
  if(!fs.existsSync(folder))continue
  check(!fs.lstatSync(folder).isSymbolicLink()&&path.relative(folder,fs.realpathSync.native(folder))==='','档案重定向')
  for(const name of ['RULES.md','memory.md']){
   const f=path.join(folder,name)
   if(!fs.existsSync(f)||result[name])continue
   const st=fs.lstatSync(f)
   check(st.isFile()&&st.nlink===1,'档案异常')
   result[name]=f
  }
 }
 return Object.fromEntries(['RULES.md','memory.md'].filter(n=>result[n]).map(n=>[n,result[n]]))
}
