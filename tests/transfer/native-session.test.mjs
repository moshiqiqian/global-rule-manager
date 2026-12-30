import {test} from 'node:test'
import assert from 'node:assert/strict'
import {nativeSession} from '../../scripts/transfer/native-session.mjs'

function lab(platform='codex',start=true){
 const ask={platform,project:'p1',workspace:'w1',role:'review'}
 const permission={...ask,roleClass:'fixed',fixedVerified:true,temporary:false,version:platform==='codex'?'1.4.318':'2.3.2',host:'local',principal:'lead',account:'account',instance:'instance',directory:'/lab/r',grant:'scope-v1',read:true,create:true,exclusive:true}
 const roles=[],sessions=[],calls=[],records=new Map()
 const one='ses_one',two='ses_two'
 let proof=null,creates=0,saves=0
 function add(id,role=ask.role){
  sessions.push(platform==='codex'?{orcaSessionId:id,worktreeId:'w1',kind:'chat',agent:'codex',title:'相同名称'}:
   {id,projectID:'p1',location:{directory:'/lab/r'},title:'相同名称',time:{created:1,updated:2}})
  roles.push({id,workspace:'w1',role,instance:'instance',source:'official-'+id})
 }
 if(start)add(one)
 const journal={
  async load(op){return structuredClone(records.get(op)??null)},
  async save(op,row){records.set(op,structuredClone(row));saves++}
 }
 const adapter={
  async authorize(){return {...permission}},
  async list(ctx,query){
   calls.push(query)
   if(platform==='codex')return {agents:structuredClone(sessions),truncated:false}
   const n=query.cursor?Number(query.cursor.slice(1)):0
   if(!n)assert.deepEqual(query,{project:'p1',archived:'false'})
   else assert.deepEqual(query,{cursor:'n'+n})
   return sessions[n]?{data:[structuredClone(sessions[n])],cursor:{next:'n'+(n+1),previous:'p'+n}}:{data:[],cursor:{}}
  },
  async bindings(){return {...permission,revision:'roster-v'+roles.length,complete:true,entries:structuredClone(roles)}},
  async get(ctx,id){
   if(platform==='codex')return {kind:'chat',orcaSessionId:'orca_session_id:'+id,places:[structuredClone(sessions.find(s=>s.orcaSessionId===id))]}
   return {data:structuredClone(sessions.find(s=>s.id===id))}
  },
  async create(ctx,{operation,expected}){
   assert.equal(records.get(operation).state,'intent')
   assert.equal(expected.id,null)
   assert.equal(expected.revision,'roster-v'+roles.length)
   assert.equal(ctx.grant,permission.grant)
   creates++
   add(two)
   proof={id:two,operation,grant:ctx.grant,source:'receipt',kind:platform==='codex'?'chat':'session'}
   return {...proof}
  },
  async recover(){return proof&&{...proof}}
 }
 const run=(extra={})=>nativeSession({...ask,...extra},adapter,journal)
 return {permission,adapter,roles,sessions,calls,records,journal,run,add,one,two,get creates(){return creates},get saves(){return saves}}
}

for(const platform of ['codex','opencode']){
 test(platform+' 按独立职责复用并在再次调用时重核，不采信同名或系统计划',async()=>{
  const x=lab(platform)
  x.add(x.two,'execute')
  const r=await x.run({originalId:x.one})
  assert.equal(r.status,'reused')
  assert.equal(r.id,x.one)
  assert.equal(r.dispatched,false)
  assert.equal(r.systemPlan,'unverified')
  if(platform==='opencode')assert.deepEqual(x.calls.slice(1,3),[{cursor:'n1'},{cursor:'n2'}])
  assert.deepEqual(await x.run({create:true}),r)
  assert.equal(x.saves,1)
  await assert.rejects(x.run({originalId:x.two,create:true}),/指定会话/)
  x.roles.reverse()
  x.roles[0].role='review'
  await assert.rejects(x.run(),/多个会话/)
  x.roles.pop()
  await assert.rejects(x.run({create:true}),/名册/)
  assert.equal(x.creates,0)
 })
 test(platform+' 独立证据缺失、异端或换任不能以创建代替',async()=>{
  const x=lab(platform)
  await x.run()
  x.permission.grant='changed'
  await assert.rejects(x.run({create:true}),/原操作/)
  x.permission.grant='scope-v1'
  x.sessions.length=x.roles.length=0
  await assert.rejects(x.run({create:true}),/原会话/)
  x.add(x.two)
  await assert.rejects(x.run({create:true}),/原会话/)
  x.permission.read=false
  await assert.rejects(x.run(),/权限/)
  assert.equal(x.creates,0)
 })
 test(platform+' 明确缺席与缺能力分判，独占合法补建只一次',async()=>{
  const x=lab(platform,false)
  await assert.rejects(x.run({create:true,originalId:x.one}),/指定会话/)
  assert.equal((await x.run()).status,'missing')
  x.permission.exclusive=false
  await assert.rejects(x.run({create:true}),/独占/)
  x.permission.exclusive=true
  x.permission.create=false
  await assert.rejects(x.run({create:true}),/创建权限/)
  x.permission.create=true
  assert.equal(x.saves,0)
  assert.equal((await x.run({create:true})).status,'created')
  assert.equal((await x.run({create:true})).id,x.two)
  assert.equal(x.creates,1)
 })
 test(platform+' 创建回执中断，只可用原操作及原编号复核',async()=>{
  const x=lab(platform,false)
  const create=x.adapter.create,recover=x.adapter.recover
  x.adapter.create=async(...args)=>{await create(...args);throw Error('EIO')}
  await assert.rejects(x.run({create:true}),/EIO/)
  assert.equal([...x.records.values()][0].state,'intent')
  x.adapter.recover=async()=>null
  await assert.rejects(x.run({create:true}),/回执/)
  x.adapter.recover=async()=>({...await recover(),id:x.one})
  await assert.rejects(x.run({create:true}),/不一致/)
  x.adapter.recover=async()=>({...await recover(),operation:'wrong'})
  await assert.rejects(x.run({create:true}),/回执/)
  x.adapter.recover=recover
  assert.equal((await x.run({create:true})).status,'recovered')
  assert.equal(x.creates,1)
 })
 test(platform+' 预留期间已有同岗或撤权，禁止继续或重发',async()=>{
  for(const conflict of ['add','revoke','io','journal']){
   const x=lab(platform,false),save=x.journal.save
   x.journal.save=async(...args)=>{
    await save(...args)
    if(conflict==='io')throw Error('EIO')
    if(conflict==='journal'){
     const list=x.adapter.list
     x.adapter.list=async(...q)=>{x.records.set(args[0],{manual:true});return list(...q)}
     return
    }
    if(conflict==='add')x.add(x.one)
    else x.permission.read=false
   }
   await assert.rejects(x.run({create:true}))
   assert.equal(x.creates,0)
   x.permission.read=true
   await assert.rejects(x.run({create:true}),conflict==='journal'?/原操作记录/:/回执/)
   if(conflict==='journal')assert.deepEqual([...x.records.values()],[{manual:true}])
   assert.equal(x.creates,0)
  }
 })
 test(platform+' 落盘后读回变化或旧登记外改均不报可用',async()=>{
  const x=lab(platform),save=x.journal.save
  x.journal.save=async(...args)=>{await save(...args);x.roles[0].instance='new'}
  await assert.rejects(x.run(),/实例/)
  x.roles[0].instance='instance'
  const key=[...x.records.keys()][0]
  const list=x.adapter.list
  x.adapter.list=async(...args)=>{x.records.set(key,{manual:true});return list(...args)}
  await assert.rejects(x.run(),/记录/)
  assert.deepEqual(x.records.get(key),{manual:true})
  assert.equal(x.creates,0)
 })
}

test('CX 不完整清单、无位置、错端、重复位置或终端回退均拒绝',async()=>{
 for(const kind of ['partial','empty','platform','duplicate','terminal']){
  const x=lab('codex',kind!=='terminal'),get=x.adapter.get,create=x.adapter.create
  if(kind==='partial')x.adapter.list=async()=>({agents:[],truncated:true})
  if(kind==='terminal')x.adapter.create=async(...args)=>({...await create(...args),kind:'terminal'})
  x.adapter.get=async(...args)=>{
   const r=await get(...args)
   if(kind==='empty')r.places=[]
   if(kind==='platform')r.places[0].agent='other'
   if(kind==='duplicate')r.places.push({...r.places[0]})
   return r
  }
  await assert.rejects(x.run({create:true}))
  assert.equal(x.creates,kind==='terminal'?1:0)
 }
})

test('OpenCode 丢页、续页回环、同号、错项目、归档及 get 错位均拒绝',async()=>{
 for(const kind of ['missing','loop','duplicate','project','archive','readback','end']){
  const x=lab('opencode'),list=x.adapter.list,get=x.adapter.get
  if(kind==='duplicate')x.add(x.one,'other')
  if(kind==='project')x.sessions[0].projectID='other'
  if(kind==='archive')x.sessions[0].time.archived=4
  x.adapter.list=async(ctx,q)=>{
   const page=await list(ctx,kind==='loop'?{project:ctx.project,archived:'false'}:q)
   if(kind==='missing')delete page.cursor.next
   if(kind==='end'&&!page.data.length)page.cursor.next='stray'
   return page
  }
  x.adapter.get=async(...args)=>{const result=await get(...args);if(kind==='readback')result.data.id=x.two;return result}
  await assert.rejects(x.run({create:true}))
  assert.equal(x.creates,0)
 }
})
