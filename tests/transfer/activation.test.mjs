import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {activation} from '../../scripts/transfer/activation.mjs'
import {idFor} from '../../scripts/engine/core.mjs'


function sample(t){
 const user=fs.mkdtempSync(path.join(os.tmpdir(),'activate-'))
 t.after(()=>fs.rmSync(user,{recursive:true,force:true}))
 const base=path.join(user,'projects'),project='综合',cwd=path.join(base,project),workspace='sample::'+cwd
 const root={id:workspace,hostId:'local',isArchived:false,isMainWorktree:true,path:cwd,displayName:project,
  repoId:'sample',projectId:'repo:sample',instanceId:'current',projectHostSetupId:'setup'}
 const id='current',key=idFor('codex\0main'),manager='综合/综合',name='开发'
 const e={authorized:true,current:true,main:true,platform:'codex',manager,id,workspace,thread:'main',key,managerKey:'owner',
  launchId:'launch',operation:{launchId:'launch',id,workspace},root,cwd,unique:true,places:[]}
 const place={orcaSessionId:id,kind:'chat',hostId:'local',worktreeId:workspace}
 return {e,place,a:{manager,id,workspaceId:workspace,project}}
}
test('独立激活凭据复核，位置空保留待核，单项冲突拒绝',t=>{
 const {e,place,a}=sample(t)
 const pending=activation(a,e)
 assert.equal(pending.active,false)
 e.places=[place]
 assert.equal(activation(a,e,pending.digest).active,true)
 for(const diff of [{agent:'claude'},{isArchived:true},{orcaSessionId:'another'},{worktreeId:'wrong'}])
  assert.throws(()=>activation(a,{...e,places:[{...place,...diff}]},pending.digest))
 for(const diff of [{current:false},{authorized:false},{thread:'another'},{managerKey:'new'},{root:{...e.root,instanceId:'another'}},{places:[place,place]}])
  assert.throws(()=>activation(a,{...e,...diff},pending.digest))
})
