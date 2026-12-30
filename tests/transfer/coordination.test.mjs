import {activation} from '../../scripts/transfer/activation.mjs'
import fs from 'node:fs'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {starter} from '../../scripts/transfer/bootstrap.mjs'
import {verify} from '../../scripts/transfer/snapshot.mjs'
import {idFor} from '../../scripts/engine/core.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {closure,coordinate,decide,bookmark,rebind,leads,subject,initializeLead} from '../../scripts/transfer/coordination.mjs'
import {active} from '../../scripts/transfer/snapshot.mjs'

function lab(tag='lab'){
 function space(name){
  const p=path.resolve(tag,name),repoId=tag+name
  return {path:p,repoId,id:repoId+'::'+p,projectId:'repo:'+repoId,name,local:true,active:true,folder:true,continuity:true}
 }
 const root=space('综合'),pool=space('调度')
 Object.assign(pool,{instanceId:'pool',projectHostSetupId:'host'})
 function person(n,w){
  return {id:tag+n,key:'key'+tag+n,thread:'thread'+tag+n,platform:'codex',active:true,main:true,
   bound:true,version:'v1',generation:2,workspace:w.id,projectId:w.projectId,cwd:w.path}
 }
 const s={root,pool,leaders:leads.map((office,i)=>({...person(i,root),office,managerVerified:true})),
  children:[],events:[],complete:true,authorized:true,permitted:true,eventsComplete:true,fixedMatch:false}
 const lead=n=>subject(s.leaders.find(x=>x.office===n),root)
 s.actor=lead('开发')
 const adapter={snapshot:query=>{adapter.query=query;return structuredClone(s)},exclusive:f=>f(),
  reservation:route=>({route,local:true,current:true,exclusive:true,state:'creating',operation:'test-operation',instance:s.pool.instanceId,
   demand:true,noMatch:true,retained:1,used:0,task:adapter.query.task,duty:adapter.query.duty,role:adapter.query.role,
   workspace:s.pool.id,manager:s.actor,projectId:s.pool.projectId,setup:s.pool.projectHostSetupId}),
  createLeadOnce:(route,p,name)=>{assert.equal(p,'综合');s.leaders.push({...person(4,root),office:name,managerVerified:true});s.leadWitness={subject:lead(name),route,kind:'created',verified:true,event:'test-only'}},
  createOnce:(route,q)=>{
   const c={...person(100+s.children.length,pool),...q,route,temporary:true,owner:q.delegated?'调度':q.requester,parent:s.actor}
   s.children.push(c)
   c.key=idFor('codex\0'+c.thread)
   const root={...pool,displayName:'调度',isMainWorktree:true,isArchived:false,hostId:'local'}
   const e=c.activation={authorized:true,current:true,main:true,platform:'codex',manager:c.owner,id:c.id,workspace:c.workspace,
    thread:c.thread,key:c.key,managerKey:s.leaders.find(x=>x.office===c.owner).key,launchId:c.id,operation:{launchId:c.id,id:c.id,workspace:c.workspace},
    root,cwd:c.cwd,unique:true,places:[{orcaSessionId:c.id,worktreeId:c.workspace,kind:'chat',hostId:'local'}]}
   c.activationDigest=activation({manager:c.owner,id:c.id,workspaceId:c.workspace,project:'调度'},e).digest
  }}
 function add(kind,from,to,binding,reply=null){
  const id='e'+s.events.length
  s.events.push({id,original:'origin'+id,kind,from,to,binding,reply,order:s.events.length+1,verified:true,delivered:true,current:true})
  return id
 }
 return {s,adapter,lead,add}
}
const q={task:'one',duty:'check',role:'执行',requester:'开发',delegated:false}
test('调度主管在综合，缺行无独立依据拒建，重启复用',()=>{
 const {s,adapter,lead}=lab()
 s.actor=lead('综合');s.leaders.pop()
 assert.throws(()=>initializeLead(adapter))
 s.absenceVerified=true
 assert.equal(initializeLead(adapter).reuse,false)
 assert.equal(initializeLead(adapter).reuse,true)
 assert.equal(s.leaders.length,5)
})
test('五主自建复用，执行与验证分人，越权、重复、固定专项拒绝',()=>{
 const {s,adapter,lead}=lab()
 for(const requester of leads){
  s.actor=lead(requester)
  const a={...q,requester,task:requester}
  assert.equal(coordinate(adapter,a).assignable,false)
  assert.equal(coordinate(adapter,a).reuse,true)
 }
 assert.equal(s.children.length,5)
 assert.throws(()=>decide(s,q))
 s.actor=lead('开发')
 coordinate(adapter,q);coordinate(adapter,{...q,role:'验证'})
 assert.equal(s.children.length,7)
 assert.throws(()=>coordinate(adapter,{...q,requester:'调度'}))
 s.actor=subject(s.children.at(-1),s.pool)
 assert.throws(()=>decide(s,q))
 s.actor=lead('开发');s.fixedMatch=true
 assert.throws(()=>decide(s,q))
 s.fixedMatch=false;s.children.push({...s.children.at(-1)})
 assert.throws(()=>decide(s,q))
})
test('委托、交代、复述、验收、回执和沿原单交回，重启去重、撤销、换机',()=>{
 const {s,adapter,lead,add}=lab(),a={...q,delegated:true}
 const m=lead('调度'),r=lead('开发'),p=decide(s,a)
 assert.equal(p.next,'委托')
 const first=add('委托',r,m,p.route)
 assert.equal(decide(s,a).mayCreate,false)
 s.actor=m
 const {binding:b}=coordinate(adapter,a),c=subject(s.children[0],s.pool)
 const d=add('交代',m,c,b,first),e=add('复述',c,m,b,d)
 assert.equal(decide(s,a).assignable,false)
 const f=add('验收',m,c,b,e)
 assert.equal(decide(s,a).assignable,true)
 const mark=JSON.parse(JSON.stringify(bookmark(s,a)))
 const g=add('回执',c,m,b,f)
 assert.equal(decide(s,a).next,'交回')
 assert.throws(()=>closure(s,a))
 const h=add('交回',m,r,b,g)
 s.events.push({...s.events.at(-1)})
 assert.equal(decide(JSON.parse(JSON.stringify(s)),a).receipt,h)
 assert.equal(decide(s,a).assignable,false)
 assert.equal(closure(s,a).receipt,h)
 assert.equal(closure(s,a).deleteAllowed,false)
 assert.deepEqual(closure(s,a),closure(structuredClone(s),a))
 s.events[1].current=false;assert.throws(()=>decide(s,a))
 const fresh=lab('fresh')
 fresh.s.actor=fresh.lead('调度');fresh.s.events=s.events
 const next=rebind(fresh.s,a,mark)
 assert.equal(next.next,'委托');assert.equal(next.trained,false)
 assert.throws(()=>rebind(fresh.s,{...a,task:'two'},mark))
})
test('身份、版本、完整性、单一主管和交代方向，未送达拒绝',()=>{
 const {s,adapter,lead,add}=lab(),a=coordinate(adapter,q)
 const c=s.children[0],id=subject(c,s.pool)
 add('交代',id,lead('开发'),a.binding)
 assert.throws(()=>decide(s,q))
 s.events=[];add('交代',lead('开发'),id,a.binding)
 s.events[0].delivered=false;assert.throws(()=>decide(s,q))
 c.version='v2';assert.equal(decide(s,q).next,'交代')
 for(const patch of [{platform:'claude'},{main:false},{parent:lead('质检')},{shared:true},{business:true},{bound:false},{workspace:s.root.id}]){
  assert.throws(()=>decide({...s,children:[{...c,...patch}]},q))
 }
 for(const k of ['complete','authorized','permitted','eventsComplete'])assert.throws(()=>decide({...s,[k]:false},q))
 assert.deepEqual(active([{...c,name:'同名',workspaceId:s.pool.id}],[{...s.pool,displayName:'调度'}]),[])
})
test('实际 CLI 只给条件，不接受手填授权',()=>{
 const cli=(...args)=>spawnSync(process.execPath,['--no-warnings','scripts/keeper.mjs','coordinate',...args],{encoding:'utf8'})
 const res=cli()
 assert.equal(res.status,0);assert.equal(JSON.parse(res.stdout).enabled,false)
 assert.equal(cli('--confirmed').status,1)
})
test('在查重后变化时禁止创建，重试只复用已落地的项',()=>{
 const {s,adapter}=lab()
 let calls=0
 assert.throws(()=>coordinate({...adapter,snapshot:()=>({...s,complete:++calls===1})},q))
 assert.equal(s.children.length,0)
 assert.throws(()=>coordinate({...adapter,createOnce:(...args)=>{adapter.createOnce(...args);throw Error('interrupted')}},q))
 assert.equal(coordinate(adapter,q).reuse,true);assert.equal(s.children.length,1)
})
test('换主管、重复事件冲突、伪造业务表和仅受理拒绝',()=>{
 const {s,adapter,lead,add}=lab()
 const p=coordinate(adapter,q)
 add('交代',lead('开发'),subject(s.children[0],s.pool),p.binding)
 s.events.push({...s.events[0],kind:'复述'})
 assert.throws(()=>decide(s,q))
 s.events.pop();s.leaders[1].generation++
 assert.throws(()=>decide(s,q))
 const x=starter()
 x.body.sessions[1].name='调度'
 x.sha256=createHash('sha256').update(JSON.stringify(x.body)).digest('hex')
 assert.throws(()=>verify(x),/调度主管/)
})
test('调度有实例，空位置只等待，不重建不交代，激活后按原单续办',()=>{
 const {s,adapter}=lab()
 const w=s.pool
 Object.assign(w,{instanceId:'pool',projectHostSetupId:'host'})
 const create=adapter.createOnce
 let count=0
 adapter.createOnce=(route,q)=>{
  create(route,q);count++
  const c=s.children[0]
  c.key=idFor('codex\0'+c.thread)
  const root={...w,displayName:'调度',isMainWorktree:true,isArchived:false,hostId:'local'}
  const e=c.activation={authorized:true,current:true,main:true,platform:'codex',manager:c.owner,id:c.id,workspace:c.workspace,
   thread:c.thread,key:c.key,managerKey:s.leaders[1].key,launchId:'L',operation:{launchId:'L',id:c.id,workspace:c.workspace},
   root,cwd:c.cwd,unique:true,places:[]}
  c.activationDigest=activation({manager:c.owner,id:c.id,workspaceId:c.workspace,project:'调度'},e).digest
 }
 for(let i=0;i<2;i++){
  const result=coordinate(adapter,q)
  assert.equal(result.next,'待激活');assert.equal(result.assignable,false);assert.equal(result.mayCreate,false)
 }
 const c=s.children[0]
 c.activation.places=[{kind:'chat',hostId:'local',worktreeId:c.workspace,orcaSessionId:c.id}]
 assert.equal(coordinate(adapter,q).next,'交代')
 c.activation.authorized=false
 assert.throws(()=>coordinate(adapter,q))
 c.activation.authorized=true;w.instanceId='replaced'
 assert.throws(()=>coordinate(adapter,q))
 assert.equal(count,1)
})

test('建后换任、旧见证与子记录权限冲突均不复用',()=>{
 for(const i of [0,1,4]){
  const {s,adapter,lead}=lab()
  s.actor=lead('综合');s.leaders.pop();s.absenceVerified=true
  const create=adapter.createLeadOnce
  let count=0
  adapter.createLeadOnce=(...args)=>{count++;create(...args);s.leaders[i].generation++;s.actor=lead('综合')}
  assert.throws(()=>initializeLead(adapter))
  assert.throws(()=>initializeLead(adapter))
  s.leadWitness=null;s.absenceVerified=false
  assert.throws(()=>initializeLead(adapter))
  assert.equal(count,1)
 }
 for(const patch of [{requester:'测试',delegated:true},{shared:'true'},{business:1}]){
  const {s,adapter}=lab()
  coordinate(adapter,q)
  Object.assign(s.children[0],patch)
  assert.throws(()=>decide(structuredClone(s),q))
 }
})

test('无预留、错直属或错实例的调度请求不调用创建',()=>{
 for(const change of [null,{operation:''},{current:false},{local:false},{route:'other'},{manager:'other'},
  {projectId:'other'},{instance:'other'},{setup:'other'},{workspace:'other'},{exclusive:false},{state:'queued'},
  {retained:5},{demand:false},{noMatch:false},{used:4},{task:'other'},{duty:'other'},{role:'other'}]){
  const {adapter,s}=lab(),reserve=adapter.reservation
  adapter.reservation=change?route=>({...reserve(route),...change}):undefined
  assert.throws(()=>coordinate(adapter,q),/预留/)
  assert.equal(s.children.length,0)
 }
})
test('已证杂活主管可申请单侧助手，不新增固定位或自动配对',()=>{
 const {s,adapter}=lab(),w={...s.pool,name:'杂活',repoId:'misc',projectId:'repo:misc',path:path.resolve('lab','杂活')}
 w.id='misc::'+w.path
 const lead={...s.leaders[0],id:'misc',thread:'m',key:'m',office:'杂活',root:w,currentAuthority:true,
  workspace:w.id,projectId:w.projectId,cwd:w.path}
 s.leaders.push(lead)
 s.actor=subject(lead,w)
 const r={...q,requester:'杂活'}
 assert.equal(coordinate(adapter,r).next,'交代')
 assert.equal(s.children.length,1)
 assert.equal(leads.length,5)
 lead.currentAuthority=false
 assert.throws(()=>coordinate(adapter,r),/杂活/)
})
