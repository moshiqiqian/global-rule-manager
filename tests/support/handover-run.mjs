import {pathToFileURL} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
const {ENTRY,STEP,FILE,PARENT,TOKEN}=process.env
assert.ok(ENTRY.startsWith(process.cwd()+path.sep)&&path.basename(path.dirname(PARENT)).startsWith('keeper-transfer-'))
const {handover}=await import(pathToFileURL(path.join(path.dirname(ENTRY),'transfer/handover.mjs')))
const plan=handover(FILE,PARENT)
assert.equal(plan.preview.token,TOKEN)
const cli=(entry,args)=>{
 const r=spawnSync(process.execPath,['--no-warnings',entry,...args],{encoding:'utf8',env:{...process.env,ORCA_AGENT_SESSION_ID:'',CODEX_THREAD_ID:''}})
 assert.equal(r.status,0,r.stderr)
 return JSON.parse(r.stdout)
}
let hit=0,bound=false
const bridge={
 exclusive:(s,fn)=>fn({check:key=>key===TOKEN,protected:()=>true}),
 bind(){bound=true;if(STEP==='bind'){hit++;return false}return true},
 restore(){bound=false;return true},
 verify(s,entry){
  if(STEP==='foreign'){
   hit++;fs.appendFileSync(path.join(s.roots.tasks,'定时任务清单.md'),'manual')
   return true
  }
  const root=path.dirname(path.dirname(fs.realpathSync.native(ENTRY)))
  assert.equal(root,path.join(s.roots.skill,'global-rule-manager'))
  const old=path.join(s.prev.skill,'global-rule-manager')
  fs.renameSync(old,old+'.offline')
  try{
   assert.deepEqual(cli(ENTRY,['paths','--parent',PARENT]).roots,s.roots)
   const file=path.join(s.roots.backup,path.basename(FILE))
   assert.equal(cli(ENTRY,['verify',file]).ok,true)
   const list=cli(ENTRY,['tasks']).list
   assert.equal(list.find(t=>t.id==='summary').originReceipt.status,'failed')
   const report=cli(path.join(entry,'scripts/briefing/collect.mjs'),[])
   assert.equal(report.taskReview.t01,s.ledger.hash)
   assert.deepEqual(fs.readdirSync(PARENT).sort(),['AI管家','codex'])
   assert.equal(fs.readdirSync(path.join(PARENT,'AI管家')).length,6)
   assert.equal(fs.readdirSync(s.roots.workspace).length,6)
   hit++
   return true
  }finally{fs.renameSync(old+'.offline',old)}
 }
}
const rename=fs.renameSync,link=fs.linkSync
fs.renameSync=(p,q)=>{if(STEP==='link'&&path.basename(p)==='next'){hit++;throw Error('link failure')}return rename(p,q)}
fs.linkSync=(p,q)=>{if(STEP==='config'&&q.includes('keeper-layout')){hit++;throw Error('config failure')}return link(p,q)}
if(STEP==='success')plan.transfer(TOKEN,bridge).rollback()
else assert.throws(()=>plan.transfer(TOKEN,bridge),/禁止无证|link failure|config failure|保留外改/)
assert.equal(hit,1)
assert.equal(bound,false)
