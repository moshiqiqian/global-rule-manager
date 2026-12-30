import {test} from 'node:test'
import assert from 'node:assert/strict'
import {nativeSession} from '../../scripts/transfer/native-session.mjs'
import {sessionAdapter} from '../../scripts/transfer/session-adapter.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
const moduleUrl=process.env.KEEPER_PACKAGE?
 pathToFileURL(path.join(process.env.KEEPER_PACKAGE,'scripts/transfer/recovery-session.mjs')).href:
 new URL('../../scripts/transfer/recovery-session.mjs',import.meta.url).href
const {restoreSession}=await import(moduleUrl)

// 仅注入合成原生结果及独立核准服务。无网络、进程、消息、计划和真实存储。
function setup(platform,initial=false){
 const cx=platform==='codex',id=cx?'chat1':'ses_demo1'
 const scope={platform,project:'project-a',workspace:'workspace-a',role:'reviewer'}
 const auth={...scope,host:'local',account:'a1',instance:'i1',principal:'lead1',grant:'g1',directory:'/lab/isolated',
  version:cx?'1.4.318':'2.3.2',bound:true,current:true,read:true,create:true,exclusive:true,
  roleClass:'fixed',fixedVerified:true,temporary:false}
 const table=new Map(),calls=[]
 const journal={async load(key){return structuredClone(table.get(key)??null)},async save(key,value){table.set(key,structuredClone(value))}}
 const record=cx?{kind:'chat',title:'显示名',agent:'codex',worktreeId:scope.workspace,orcaSessionId:id}:
  {id,projectID:scope.project,location:{directory:auth.directory},time:{created:1,updated:1}}
 let present=initial,receipt,original
 const service={
  async authorize(s){assert.deepEqual(s,scope);return {...auth}},
  async bindings(ctx){return {...ctx,revision:present?'v2':'v1',complete:true,current:true,independent:true,
   entries:present?[{id,role:ctx.role,workspace:ctx.workspace,instance:ctx.instance,active:true,source:'independent-role'}]:[]}},
  async creationProof(ctx,{operation,expected}){
   return {...ctx,operation,expected,allowed:true,absent:!present,exclusive:true,receiptSupported:true,recoverable:true,source:'verified-lease'}
  },
  async createOnce(ctx,request,invoke){
   if(table.size)assert.equal(table.get(request.operation).state,'intent')
   assert.equal(request.expected.revision,'v1')
   const result=await invoke()
   receipt={...ctx,...result,operation:request.operation,verified:true,independent:true,source:'verified-log',original:structuredClone(original)}
  },
  async receipt(){return structuredClone(receipt)},
  async hostResult(...args){
   assert.equal(cx,true)
   calls.push(args)
   if(args[1]==='list'){
    assert.deepEqual(args,['agent','list'])
    return {agents:present?[record]:[],truncated:false}
   }
   if(args[1]==='show'){
    assert.deepEqual(args,['agent','show','orca_session_id:'+id])
    return {kind:'chat',orcaSessionId:id,places:[record]}
   }
   assert.deepEqual(args,['agent','launch','--worktree','id:'+scope.workspace,'--surface','chat','--agent','codex'])
   present=true
   original={outcome:{kind:'chat',chat:{orcaSessionId:id,worktreeId:scope.workspace}},receipt:{orcaSessionId:'orca_session_id:'+id}}
   return original
  },
  session:{
   async list({query}){
    assert.equal(cx,false)
    calls.push(['session','list'])
    if(query.cursor){assert.deepEqual(query,{cursor:'next'});return {data:[],cursor:{}}}
    assert.deepEqual(query,{project:scope.project,archived:'false'})
    return present?{data:[record],cursor:{previous:'prev',next:'next'}}:{data:[],cursor:{}}
   },
   async get(q){
    assert.deepEqual(q,{params:{sessionID:id}})
    calls.push(['session','get'])
    return {data:record}
   },
   async create(q){
    assert.deepEqual(q,{payload:{location:{directory:auth.directory}}})
    calls.push(['session','create'])
    present=true
    original={data:record}
    return original
   }
  }
 }
 const run=(options={})=>nativeSession({...scope,create:true,...options},sessionAdapter(platform,service),journal)
 return {id,auth,scope,service,calls,run,table,get creations(){return calls.filter(a=>['launch','create'].includes(a[1])).length}}
}

for(const platform of ['codex','opencode']){
 test(platform+' 桥接创建时明确目标，用原号读回，重建适配器仍复用',async()=>{
  const x=setup(platform)
  const a=await x.run()
  assert.equal(a.id,x.id)
  assert.equal(a.status,'created')
  assert.equal(a.dispatched,false)
  assert.equal(a.systemPlan,'unverified')
  assert.notEqual(a.operation,x.id)
  const b=await x.run({originalId:x.id})
  assert.equal(b.status,'reused')
  assert.equal(a.operation,b.operation)
  assert.equal(x.creations,1)
 })
 test(platform+' 缺创建能力不影响授权范围内复用，不能降级补建',async()=>{
  for(const present of [true,false]){
   const x=setup(platform,present)
   delete x.service.receipt
   if(present)assert.equal((await x.run()).status,'reused')
   else await assert.rejects(x.run(),/创建权限/)
   assert.equal(x.creations,0)
  }
 })
 test(platform+' 无授权、无独立角色证、回执无法核实、失锁或重核漂移均零创建',async()=>{
  for(const variant of ['bound','current','independent','receiptSupported','exclusive','drift','unexpected']){
   const x=setup(platform),proof=x.service.creationProof,bindings=x.service.bindings
   let proofs=0
   if(['bound','current','exclusive'].includes(variant))x.auth[variant]=false
   if(variant==='independent')x.service.bindings=async(...a)=>({...await bindings(...a),independent:false})
   x.service.creationProof=async(...a)=>{
    const p=await proof(...a)
    proofs++
    if(variant==='receiptSupported')p.receiptSupported=false
    if(variant==='drift'&&proofs===2)p.source='changed'
    if(variant==='unexpected')p.expected={...p.expected,id:'other'}
    return p
   }
   await assert.rejects(x.run())
   assert.equal(x.creations,0)
   if(variant==='drift')assert.equal(proofs,2)
  }
 })
 test(platform+' 原生成效后中断，禁止回执串单或凭清单差集恢复',async()=>{
  const x=setup(platform),once=x.service.createOnce,receipt=x.service.receipt
  x.service.createOnce=async(...a)=>{await once(...a);throw Error('EIO')}
  await assert.rejects(x.run(),/EIO/)
  assert.equal([...x.table.values()][0].state,'intent')
  for(const mutation of [{operation:'other'},{original:null},{grant:'old'},{id:'ses_bad'},{independent:false}]){
   x.service.receipt=async()=>({...await receipt(),...mutation})
   await assert.rejects(x.run())
  }
  x.service.receipt=receipt
  assert.equal((await x.run()).status,'recovered')
  assert.equal(x.creations,1)
 })
 test(platform+' 外层回调重复或越过独占期均不触发第二次创建',async()=>{
  const x=setup(platform)
  let saved
  x.service.createOnce=async(_ctx,_req,invoke)=>{saved=invoke;await invoke();await invoke()}
  await assert.rejects(x.run(),/再次发起/)
  await assert.rejects(saved(),/再次发起/)
  assert.equal(x.creations,1)
 })
}
test('CX 只见启动号、错工作区、终端回退或原生编号冲突均不确认',async()=>{
 for(const bad of [
  {outcome:{kind:'chat'},launchId:'launch',operationId:'op'},
  {outcome:{kind:'chat',orcaSessionId:'chat1',worktreeId:'other'}},
  {outcome:{kind:'terminal',orcaSessionId:'chat1'}},
  {outcome:{kind:'chat',orcaSessionId:'chat1'},receipt:{orcaSessionId:'other'}}
 ]){
  const x=setup('codex'),call=x.service.hostResult
  x.service.hostResult=async(...a)=>{const r=await call(...a);return a[1]==='launch'?bad:r}
  await assert.rejects(x.run(),/CX/)
  await assert.rejects(x.run(),/关联/)
  assert.equal(x.creations,1)
 }
})
test('OpenCode 原始回执携带父会话、错误位置、归档或 HTTP 失败均待核',async()=>{
 for(const bad of [{parentID:'ses_other'},{location:{directory:'/lab/other'}},{time:{created:1,updated:1,archived:2}},null]){
  const x=setup('opencode'),create=x.service.session.create
  x.service.session.create=async q=>{
   const r=await create(q)
   if(!bad)throw Error('HTTP failed')
   return {data:{...r.data,...bad}}
  }
  await assert.rejects(x.run(),/OpenCode|HTTP/)
  await assert.rejects(x.run(),/关联/)
  assert.equal(x.creations,1)
 }
})

for(const platform of ['codex','opencode'])test(platform+' 隔离包真实状态目录。原操作中断、竞争、读回、换权与新进程复核',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'session-proof-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const x=setup(platform)
 const ask={...x.scope,create:true}
 const initial=x.service.createOnce
 let attempted=0
 x.service.createOnce=async(...args)=>{
  attempted++
  await assert.rejects(restoreSession(dir,ask,x.service),/EEXIST/)
  await initial(...args)
  throw Error('保存后中断')
 }
 await assert.rejects(restoreSession(dir,ask,x.service),/保存后中断/)
 const operation=fs.readdirSync(path.join(dir,'native-recovery'))[0]
 const base=path.join(dir,'native-recovery',operation)
 assert.deepEqual(fs.readdirSync(base),['1.json'])
 assert.equal(JSON.parse(fs.readFileSync(path.join(base,'1.json'))).state,undefined)
 assert.equal(JSON.parse(fs.readFileSync(path.join(base,'1.json'))).body.state,'intent')
 const read=await restoreSession(dir,ask,x.service)
 assert.equal(read.status,'recovered')
 assert.equal(read.id,x.id)
 const child=spawnSync(process.execPath,['--input-type=module','-e',
  "import assert from 'node:assert/strict';import {restoreSession} from "+JSON.stringify(moduleUrl)+";"+
  setup.toString()+";const x=setup("+JSON.stringify(platform)+",true);"+
  "const r=await restoreSession(process.argv[1],{...x.scope,create:true},x.service);console.log(JSON.stringify([r.status,x.creations,r.authorityInherited,r.systemPlan]))",dir],
 {cwd:dir,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,USERPROFILE:dir,HOME:dir}})
 assert.equal(child.status,0,child.stderr)
 assert.deepEqual(JSON.parse(child.stdout),['reused',0,false,'unverified'])
 x.auth.grant='other'
 await assert.rejects(restoreSession(dir,ask,x.service),/原操作/)
 x.auth.grant='g1';x.auth.read=false
 await assert.rejects(restoreSession(dir,ask,x.service))
 assert.equal(x.creations,1)
 assert.equal(attempted,1)
 t.diagnostic(JSON.stringify({platform,original:'pending',read:read.status,parallel:'rejected',retryCreations:0,revoked:'denied'}))
})

test('恢复角色不能绕过临时名额或把目录当成固定主管依据',async()=>{
 for(const platform of ['codex','opencode']){
  for(const change of [{fixedVerified:false},{temporary:true},{roleClass:'temporary'},{roleClass:undefined}]){
   const x=setup(platform)
   Object.assign(x.auth,change)
   await assert.rejects(x.run(),/临时或未核/)
   assert.equal(x.calls.length,0)
  }
 }
})
