import {inspectTrail} from './training-proof.mjs'
export {scope,inspectTrail,transitionIssue} from './training-proof.mjs'
import fs from 'node:fs'
import {get,hash,json,target} from '../engine/core.mjs'

// 只绑定读方实际使用的独立依据。内容相同的替换也必须重新开始一次事务。
const memberFile='state/group-memory/development-members.json'
const recoveryFile='state/legacy-roster-recovery.json'
export function pinWitnesses(base,membersOnly=false){
 const files=(membersOnly?[memberFile]:[memberFile,recoveryFile])
 const sample=()=>files.map(rel=>{
  const file=target({center:base},rel)
  const s=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
  if(!s)return null
  if(!s.isFile()||s.nlink!==1n)throw Error('见证文件不安全')
  return [s.dev,s.ino,s.ctimeNs,s.mtimeNs,hash(fs.readFileSync(file))].map(String)
 })
 const snapshot=sample(),initial=json(snapshot)
 const guard=()=>{if(json(sample())!==initial)throw Error('独立见证已变化，暂停派单并保留现场')}
 guard.files=files.flatMap((rel,i)=>snapshot[i]?[target({center:base},rel)]:[])
 return guard
}
export function witnesses(base){
 const ctx={center:base},state=get(ctx,'state/group-memory/development-members.json',null)
 const recovery=get(ctx,'state/legacy-roster-recovery.json',null)
 if(state&&(state.schema!==1||!Array.isArray(state.members)||!Array.isArray(state.stopped??[])))throw Error('独立见证损坏')
 if(recovery&&(!Array.isArray(recovery.before)||hash(json(recovery.before))!==recovery.hash))throw Error('旧表备份损坏')
 return {members:state?.members??[],stopped:state?.stopped??[],original:recovery?JSON.parse(recovery.before[3]).rows:[]}
}

export function assertTrails(rows,base){
 const w=base?witnesses(base):{}
 for(const row of rows){
  const issue=inspectTrail(row,rows,w)
  if(issue)throw Error(issue+'，保留原表')
 }
}
