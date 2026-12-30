import test from 'node:test'
import assert from 'node:assert/strict'
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'

// 1.4.318 的结构化观测，值均为合成。默认空清单和有项目标识的筛选样本分开验证。
let reply
cp.execFileSync=(exe,args)=>{
 assert.equal(exe,'orca')
 assert.equal(args.at(-1),'--json')
 return JSON.stringify(reply)
}
syncBuiltinESMExports()
const {hostResult,worktreeList}=await import('../../scripts/engine/host-response.mjs')
const scope={hostIds:['local'],omittedHostIds:[]}
const header={id:'request',ok:true,_meta:{runtimeId:'runtime'}}
const chat={orcaSessionId:'sample',kind:'chat',agent:'codex',hostId:'local',title:'sample',worktreeId:'unit'}
const tree={id:'unit',hostId:'local',repoId:'sample',projectId:'repo:sample',instanceId:'instance',projectHostSetupId:'setup',displayName:'sample',path:'/sample'}
for(const [name,row] of [['agent',chat],['worktree',tree]])test('宿主本地范围 '+name,()=>{
 const field=name+'s'
 const read=(data,meta=header,...args)=>{
  reply={...meta,result:data}
  return hostResult(name,'list',...args)
 }
 const base={[field]:[row],truncated:false,...(name==='agent'?{}:{totalCount:1})}
 const page={...base,hostScope:scope}
 for(const meta of [{ok:true},{ok:true,id:header.id},{ok:true,_meta:header._meta},header]){
  assert.deepEqual(read(base,meta),base)
  assert.deepEqual(read(page,meta),page)
 }
 for(const patch of [{ok:false},{success:false},{error:'denied'},{id:[]},{_meta:null},{_meta:{runtimeId:'x',hasMore:true}},{_meta:{runtimeId:''}}]){
  assert.throws(()=>read(page,{...header,...patch}))
 }
 for(const hostScope of [null,{}, {...scope,omittedHostIds:['hidden']},{...scope,hostIds:['other']},{...scope,hostIds:['local','other']},{...scope,selector:'subset'}]){
  assert.throws(()=>read({...page,hostScope}))
 }
 for(const change of [{truncated:true},{totalCount:2},{nextPageToken:'more'},{pagination:{has_more:true}},{[field]:[{...row,hostId:'else'}]}])assert.throws(()=>read({...page,...change}))
 assert.throws(()=>read(page,header,name==='agent'?'--worktree':'--repo','id:sample'))
 if(name==='agent'){
  const empty={agents:[],truncated:false,hostScope:scope}
  assert.deepEqual(read(empty),empty)
 }else{
  assert.deepEqual(worktreeList(page),page)
  for(const projectId of [undefined,'sample','repo:other']){
   const bad={...page,worktrees:[{...tree,projectId}]}
   assert.throws(()=>read(bad))
   assert.throws(()=>worktreeList(bad))
  }
 }
})
test('本人位置封装内外一致才可用',()=>{
 const show=(patch={})=>{
  reply={...header,result:{kind:'chat',orcaSessionId:'sample',places:[chat],...patch}}
  return hostResult('agent','show','orca_session_id:sample')
 }
 assert.equal(show().places[0].worktreeId,chat.worktreeId)
 for(const patch of [{kind:'terminal'},{orcaSessionId:'different'},{places:[{...chat,agent:'other'}]},{places:[{...chat,hostId:'else'}]},{hasMore:true}])assert.throws(()=>show(patch))
})
test('只有页长不证明完整',async()=>{
 const {complete}=await import('../../scripts/engine/host-response.mjs')
 assert.throws(()=>complete({messages:[],count:0},0))
})
