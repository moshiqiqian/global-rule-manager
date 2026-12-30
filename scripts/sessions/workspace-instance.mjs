import path from 'node:path'
import {repositoryPage} from '../engine/host-response.mjs'

const id=x=>typeof x==='string'&&x.length>0&&!/[\s\x00-\x1f]/.test(x)
function check(ok){if(!ok)throw Error('主目录实例、主机或项目依据不一致')}
export function rootStamp(t,trees){
 check(t&&t.hostId==='local'&&!t.isArchived&&t.isMainWorktree!==false&&
  path.isAbsolute(t.path)&&path.basename(t.path)===t.displayName&&
  t.projectId.startsWith('repo:')&&t.id===t.projectId.slice(5)+'::'+t.path)
 if(t.instanceId==null)return null
 check(id(t.instanceId)&&id(t.repoId)&&id(t.projectHostSetupId)&&t.isMainWorktree===true&&
  t.projectId==='repo:'+t.repoId&&t.isArchived===false&&
  trees.filter(x=>x.instanceId===t.instanceId).length===1&&
  trees.filter(x=>x.hostId==='local'&&x.isMainWorktree===true&&!x.isArchived&&
    (x.repoId===t.repoId||path.relative(x.path,t.path)==='')).length===1)
 return JSON.stringify([t.hostId,t.projectId,t.repoId,t.id,t.path,t.displayName,t.instanceId,t.projectHostSetupId])
}

// A scoped lookup confirms one root only. Never use it as the population.
export function currentRoot(t,trees){
 const stamp=rootStamp(t,trees)
 if(!stamp)return null
 const page=repositoryPage(t.repoId)
 check(page.hostScope&&(page.truncated===false||page.totalCount===page.worktrees.length)&&page.worktrees.every(x=>x.repoId===t.repoId)&&
  page.worktrees.some(x=>x.id===t.id&&rootStamp(x,page.worktrees)===stamp))
 return stamp
}
export function pinRoot(ctx,t,stamp){
 const pins=ctx.rootPins??=new Map()
 check(!pins.has(t.id)||pins.get(t.id)===stamp)
 pins.set(t.id,stamp)
}
