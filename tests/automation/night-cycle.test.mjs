import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {fixture} from '../support/fixture.mjs'
import {hash,json,set} from '../../scripts/engine/core.mjs'

const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
const frozen=process.env.KEEPER_FROZEN_5
const ledger='state/night-check.json'
const cycle=Date.parse('2027-02-10T00:01:00+08:00')

// Each step starts without any cached adapter or in-memory state. External
// effects are only counted. An operation number alone cannot prove its result.
async function child(){
 const {pathToFileURL}=await import('node:url')
 const [source,center,params]=process.argv.slice(1)
 const q=JSON.parse(params)
 const {resumeNight}=await import(pathToFileURL(source+'/scripts/automation/night-check.mjs'))
 const {hash:h,json:format}=await import(pathToFileURL(source+'/scripts/engine/core.mjs'))
 let busy=false
 const calls=[],reads=[],auth=[],archives=[],approvals=[]
 const make=(domain,date,key)=>{
  const evidence=h('evidence-'+key)
  return {origin:h('origin'),subject:h('subject'),domain,cycle:date,platform:'codex',owner:h('manager'),
   kind:'runtime',action:'defect',version:h('version-'+key),evidence,
   ...key==='new'&&{resolves:h(q.wrong?'unrelated':'evidence-base')},
   analysis:{schema:1,intent:'night',source:evidence,facts:[q.variant?'重新核对实测':'核对实测'],requirements:['保留原文'],
    inferences:[],conflicts:[],unknowns:[],evidence:['隔离原件']}}
 }
 const host={
  delta:(d,c)=>({domain:d,cycle:c,complete:true,items:!q.input?[]:[
   make(d,c,q.input),...q.collision?[{...make(d,c,q.input),owner:h('other')}]:[]]}),
  authorize(x,c){
   auth.push(x.attempt)
   if(approvals.length){
    if(q.loss==='stop')process.exit(83)
    if(q.loss==='check')throw Error('interrupted check')
    if(q.loss==='deny')return {current:false}
   }
   return {...x,cycle:c,current:q.deny!==x.attempt,actor:h('actor'),
   grant:h('grant'),originalOwner:x.owner}},
  invokeOnce(x){calls.push(x.attempt);if(q.lost)throw Error('lost after request')},
  readBack(x,c,archived){
   const flags=archived??q
   if(!archived)reads.push(x.attempt)
   if(flags.offline)return null
   const token=kind=>h(x.operation+kind)
   const tree=(x.attempt===1?'a':'b').repeat(40)
   const r={operation:x.operation,owner:x.owner,version:x.version,cycle:c,status:'recorded',delivered:true,
    receipt:token('receipt'),repair:token('fix'),selftest:token('dev'),independent:token('peer'),
    passed:true,paired:true,reviewer:h('reviewer'),coverageComplete:true,tree}
   const row={id:h('core'),evidence:token('result'),change:true,tree,basis:'observed',independent:true,passed:true}
   r.review={id:x.id,version:x.version,reviewer:r.reviewer,selftest:r.selftest,independent:r.independent,
    tree,release:token('release'),checks:[row]}
   if(flags.follow!==undefined&&x.attempt===(flags.attempt??1)){
    r.followup=token('follow');r.recurred=flags.follow
   }
   if(flags.incomplete)delete r.independent
   if(flags.header)r[flags.header]=token(flags.value??flags.header)
   if(flags.helpers){
    const list=[{accepted:token('helper-a'),returned:token('helper-r')},
     {accepted:token('second-a'),returned:token('second-r')}]
    if(flags.helpers==='reverse')list.reverse()
    if(flags.helpers==='partial')list.shift()
    if(flags.helpers==='broken')delete list[0].accepted
    if(flags.helpers==='swap')[list[0].accepted,list[0].returned]=[list[0].returned,list[0].accepted]
    if(flags.helpers==='mixed')[list[0].accepted,list[1].accepted]=[list[1].accepted,list[0].accepted]
    const target=flags.inner?r.review:r
    target.helpers=flags.helpers==='single'?[list[0]]:list
   }
   if(flags.first==='mixed'||flags.first==='both')r.accepted=r.selftest
   if(flags.first==='half'||flags.first==='both')r.helpers=[{returned:token('lone')}]
   if(flags.first==='missing')delete r.review
   if(flags.first==='wrong')r.domain='quote'
   if(flags.first==='offline')r.delivered=false
   if(flags.first==='inner')r.review.returned=r.repair
   if(flags.first==='method')r.helpers={}
   if(flags.rows&&x.attempt===1){
    const rows=Array.from({length:3},(_,i)=>{
     const key=flags.keep===i||flags.rows==='bad'?'before':'after'
     const proof={id:h('case-'+i),basis:'observed',change:true,passed:flags.rows!=='bad'||i!==1,
      tree,evidence:token(key+i),receipt:token(key+'-receipt'+i)}
     if(i===2){
      proof.tree='c'.repeat(40)
      Object.assign(proof,{change:false,independent:true,basis:'carried',
       prior:{id:proof.id,receipt:token(key+'-prior'),evidence:proof.evidence,passed:true,independent:true,
        subject:x.subject,version:x.version,tree:proof.tree,reviewer:r.reviewer}})
     }
     return proof
    })
    if(flags.priorFault)rows[2].prior[flags.priorFault]=({result:'fail',role:'selftest'})[flags.priorFault]??false
    if(flags.moved)rows[0].evidence=token(flags.moved)
    if(flags.reverse)rows.reverse()
    r.review.checks=rows
   }
   if(flags.lineage&&x.attempt===1){
    const tokenFor=key=>token((flags.lineage==='new'&&flags.keepToken!==key?(flags.keepToken?'partial-'+flags.keepToken:'fresh-'):'old-')+key)
    const issued={id:h('kept'),evidence:tokenFor('proof'),receipt:tokenFor('check'),
     basis:'carried',change:false,tree:'c'.repeat(40),passed:true,independent:true,reviewer:r.reviewer}
    const prior={id:issued.id,evidence:issued.evidence,receipt:tokenFor('prior'),tree:issued.tree,
     reviewer:r.reviewer,subject:x.subject,version:x.version,independent:true,passed:true}
    issued.prior=prior
    r.review.checks.push(issued)
    if(flags.bad){
     const [where,key]=flags.bad.split('.')
     const target={prior,issued,review:r.review}[where]
     target[key]=key==='tree'?tree:key==='reviewer'?x.owner:h('conflicting-'+key)
    }
    if(flags.omit)delete prior[flags.omit]
    if(flags.exact)Object.assign(prior,{origin:x.origin,owner:x.owner,operation:x.operation,
     domain:x.domain,platform:x.platform,project:x.subject,scope:x.id})
   }
   if(flags.ticket&&x.attempt===1){
    r.reviewer=r.review.reviewer=h(flags.shift?'issuer-B':'reviewer')
    const item={...row,reviewer:r.reviewer,receipt:token('item-ticket')}
    if(flags.ticket==='carried'){
     Object.assign(item,{tree:'e'.repeat(40),basis:'carried',change:false})
     item.prior={...item,version:x.version,subject:x.subject,receipt:token('prior-ticket')}
     delete item.prior.basis;delete item.prior.change
    }
    const fresh=flags.fresh
    if(fresh){
     const give=k=>token(fresh+'-'+k)
     if(fresh!=='summary'){
      if(fresh!=='keep-proof')item.evidence=give('detail')
      if(fresh!=='keep-receipt')item.receipt=give('receipt')
      if(item.prior){
       item.prior.evidence=item.evidence
       if(fresh!=='keep-prior')item.prior.receipt=give('prior')
      }
     }
     if(fresh!=='items'){
      if(fresh!=='keep-report')r.independent=r.review.independent=give('independent')
      if(fresh!=='keep-release')r.review.release=give('release')
     }
    }
    if(flags.omitReviewer)delete item.reviewer
    if(flags.spare)item.origin=x.origin
    if(flags.gap)delete item[flags.gap]
    if(flags.missingReport){
     delete r.independent;delete r.review.independent
     delete r.review.release
    }
    if(flags.wrongDomain)r.domain='another-domain'
    if(flags.missingDelivery)r.delivered=false
    if(flags.badSource)item.origin=h('other')
    if(flags.extraOnly){
     item.id=h('supplement')
     item.evidence=token('supplement-key')
     if(item.prior)Object.assign(item.prior,{id:item.id,evidence:item.evidence})
     r.review.checks.push(item)
    }else{
     r.review.checks=[item]
     if(flags.neighbor)r.review.checks.push({...row,id:h('neighbor'),evidence:token('steady')})
    }
   }
   if(flags.extra&&x.attempt===1){
    const extra={...row,id:h('extra'),receipt:token('late-receipt'),evidence:token('late-proof'),
     passed:flags.extra!=='fail'}
    if(flags.extra==='invalid')extra.subject=h('elsewhere')
    if(flags.extra==='wrong-owner')r.owner=h('not-owner')
    if(flags.extra==='partial')delete r.independent
    if(flags.extra==='unreadable')return null
    if(flags.extra==='marked')r.accepted=token('late-mark')
    r.review.checks.push(extra)
   }
   if(flags.alias&&x.attempt===1)r.followup=flags.alias==='approval'?h('approved-'+x.operation):token(flags.alias)
   if(flags.borrow&&x.attempt===2)row.evidence=h(x.history[0].operation+flags.borrow)
   if(flags.fault==='replace'){
    row.evidence=token('dev')
    r.review.selftest=r.selftest=token('revised')
   }
   switch(flags.fault){
   case 'aux':r.helpers=[{returned:row.evidence,accepted:h('reply')}];break
   case 'contrary':row.result='fail';break
   case 'binding':row.scope=h('other scope');break
   case 'self':row.evidence=r.selftest;break
   case 'duplicate':r.review.checks.push({...row,id:h('second')});break
   case 'disputed':row.independent=false;break
   case 'missing':row.passed=false;break
   case 'tree':row.tree='c'.repeat(40);break
   case 'role':row.reviewer=x.owner;break
   case 'receipt':row.evidence=r.receipt;break
   case 'release':row.evidence=r.review.release;break
   case 'helper':r.review.helpers=[{returned:row.evidence,accepted:h('checked')}];break
   case 'carried':row.change=false;row.basis='carried';break
   case 'version':row.version=h('different');break
   case 'operation':r.operation=h('other');break
   case 'follow':r.followup=r.selftest;break
   case 'wrong':r.followup=token('wrong');break
   }
   return r
  }
 }
 const approval=(x,c,replacement,key,shift=q.shift)=>({
  id:x.id,operation:x.operation,version:x.version,owner:x.owner,receipt:x.receipt,domain:x.domain,
  current:true,approved:true,cycle:c,reviewer:h(shift?'issuer-B':'reviewer'),rejected:key==='wrong'?h('wrong'):x.refusal.material,
  replacement,approval:h((key==='other'?'different-':'approved-')+x.operation)
 })
 if(q.archive)host.readHistory=(x,c)=>{
  const list=q.archive[x.attempt-1]??[]
  archives.push(x.attempt)
  const records=list.map(({when,...flags},i)=>host.readBack(x,when??(i===0?x.verified??x.requested:'2027-02-11'),flags))
  const decisions=q.decisions?.[x.attempt-1]?.map(({index,key,effective})=>{
   const {cycle,followup,recurred,...content}=records[index]
   return {index,effective,response:approval(x,cycle,h(format(content)),key,list[index].shift??false)}
  })
  return {id:x.id,operation:x.operation,receipt:x.receipt,version:x.version,owner:x.owner,domain:x.domain,
   cycle:c,source:h(JSON.stringify([list,decisions])),original:true,complete:!q.incomplete,rejected:q.rejected===true,
   decisions,records}
 }
 if(q.correct)host.confirmCorrection=(x,c,replacement)=>{
  approvals.push(x.attempt)
  if(q.race){
   try{resumeNight({self:false,center},'general',null,q.at)}
   catch{busy=true}
  }
  if(q.loss==='missing')throw Error('no reply')
  return approval(x,c,replacement,q.correct)
 }
 const result=resumeNight({self:false,center},'general',q.nohost?null:host,q.at)
 console.log(JSON.stringify({calls,reads,archives,approvals,auth:auth.length,result,busy}))
}
function step(l,day,opts={},source=root){
 const cmd=['--no-warnings','--input-type=module','-e','await ('+child.toString()+')()',source,l.ctx.center,
  JSON.stringify({...opts,at:cycle+86400000*day})]
 const out=spawnSync(process.execPath,cmd,{cwd:l.home,encoding:'utf8',env:{
  ...process.env,HOME:l.home,USERPROFILE:l.home,CODEX_HOME:l.ctx.codex}})
 assert.equal(out.status,opts.loss==='stop'?83:0,out.stderr)
 const state=out.status===83?{code:out.status}:JSON.parse(out.stdout)
 const text=l.content(ledger)
 const [x]=Object.values(JSON.parse(text).data.items)
 return {...state,attempt:x.attempt,status:x.state,reason:x.reason,history:x.history?.length??0,hash:hash(text),x}
}
const next={input:'new',follow:true}
function summary(s){
 return [s.attempt,s.status,s.reason,s.auth,s.reads,s.calls,s.result.failures,s.history]
}
function start(t,source=root,fault){
 const l=fixture(t)
 const first=step(l,0,{input:'base',fault},source)
 assert.deepEqual(first.calls,[1])
 return {l,first}
}
function replay(t,source,split){
 const {l,first}=start(t,source)
 assert.equal(first.status,'verified')
 if(split)assert.equal(step(l,1,{follow:true},source).reason,'recurrence')
 const second=step(l,1,next,source)
 const retry=step(l,1,next,source)
 const last=step(l,2,{follow:false,attempt:2},source)
 assert.deepEqual(retry.calls,[])
 t.diagnostic(JSON.stringify({split,baseline:source!==root,start:first.hash,
  day1:summary(second),retry:summary(retry),day2:summary(last)}))
 return {first,second,retry,last,l}
}
test('同轮与分步的复发接续逐次一致。重启不重发，次日核实未复发后才关',t=>{
 const a=replay(t,root,false),b=replay(t,root,true)
 assert.equal(a.first.hash,b.first.hash)
 assert.equal(a.second.hash,b.second.hash)
 assert.equal(a.last.hash,b.last.hash)
 for(const {first,second,last} of [a,b]){
  assert.deepEqual(second.calls,[2])
  assert.equal(second.status,'verified')
  assert.equal(second.x.history[0].operation,first.x.operation)
  assert.equal(second.x.history[0].reason,'recurrence')
  assert.equal(last.result.closed,1)
  assert.deepEqual(last.calls,[])
 }
})
if(frozen)test('冻结件同源分叉和旧停滞接续，旧误闭明细不重新采信',t=>{
 const file=path.join(frozen,'scripts/automation/night-check.mjs')
 assert.equal(hash(fs.readFileSync(file)),'1665c9cf3ad795f9b85a40f3360e1ea9aa3a48627eb4f9f80ce0ec7d5f551c9d')
 const a=replay(t,frozen,false),b=replay(t,frozen,true)
 assert.equal(a.first.hash,b.first.hash)
 assert.deepEqual(a.second.calls,[]);assert.equal(a.last.reason,'changed')
 assert.deepEqual(b.second.calls,[2]);assert.equal(b.last.status,'closed')
 const pending=step(a.l,2,next)
 assert.equal(pending.result.held,1);assert.deepEqual(pending.calls,[])
 const restored=step(a.l,2,{...next,archive:[[{}]]})
 assert.deepEqual(restored.calls,[2]);assert.equal(restored.history,1)
 assert.deepEqual(step(a.l,2,next).calls,[])
 const old=start(t,frozen)
 assert.equal(step(old.l,1,{input:'base',variant:true,follow:false},frozen).reason,'changed')
 assert.equal(step(old.l,1,{input:'base',variant:true,follow:false,archive:[[{}]]}).status,'closed')
 for(const fault of ['self','duplicate','disputed']){
  const {l}=start(t,frozen,fault)
  const bad=step(l,1,{fault,follow:false},frozen)
  const hold=step(l,1,{nohost:true})
  const again=step(l,2,{fault,follow:false})
  assert.equal(bad.status,'closed');assert.equal(hold.result.closed,0)
  assert.equal(again.result.closed,0);assert.equal(again.result.pending,1)
  assert.deepEqual(again.calls,[])
  assert.equal(again.x.verification,bad.x.verification)
  t.diagnostic(JSON.stringify({fault,old:summary(bad),held:summary(hold),rechecked:summary(again)}))
 }
})
test('独验明细须逐条核角色、版本、回执和用途。缺证或归属矛盾两日均不通过',t=>{
 for(const fault of ['aux','contrary','binding','self','duplicate','disputed','missing','tree','role','receipt','release','helper','carried','version']){
  const {l,first}=start(t,root,fault)
  const later=step(l,1,{fault,follow:false})
  for(const row of [first,later]){
   assert.equal(row.status,'requested',fault)
   assert.ok(row.result.failures,fault)
   assert.equal(row.result.closed,0)
  }
  assert.deepEqual(later.calls,[])
  t.diagnostic(JSON.stringify({fault,first:summary(first),later:summary(later)}))
 }
})
test('同义重述、同周期假复发、迟到、失联及无权均按原操作核对',t=>{
 const {l}=start(t)
 const same=step(l,1,{input:'base',variant:true,follow:false})
 assert.equal(same.status,'closed')
 assert.deepEqual(same.reads,[1])
 assert.deepEqual(same.calls,[])
 for(const gap of [{deny:1},{deny:2},{offline:true},{fault:'operation'},{fault:'follow'},{wrong:true},{nohost:true},{collision:true}]){
  const run=start(t)
  const waiting=step(run.l,1,{...next,...gap})
  assert.deepEqual(waiting.calls,[])
  assert.equal(waiting.result.closed,0);assert.equal(waiting.attempt,1)
  const resumed=step(run.l,2,next)
  assert.deepEqual(resumed.calls,gap.collision?[]:[2])
  t.diagnostic(JSON.stringify({gap,waiting:summary(waiting),resumed:summary(resumed)}))
 }
 const early=start(t)
 assert.deepEqual(step(early.l,0,next).calls,[])
 assert.deepEqual(step(early.l,1,next).calls,[2])
 const lost=start(t)
 const requested=step(lost.l,1,{...next,lost:true})
 assert.deepEqual(requested.calls,[2]);assert.equal(requested.x.stage,'uncertain')
 const retry=step(lost.l,1,{...next,offline:true})
 assert.deepEqual(retry.calls,[])
 const found=step(lost.l,1,next)
 assert.deepEqual(found.calls,[]);assert.equal(found.status,'verified')
 assert.equal(found.x.history.length,1)
})
test('首轮请求中断先回查原号，后至的新证不能跳过复发见证',t=>{
 const l=fixture(t)
 const stale=step(l,0,{input:'base',lost:true})
 assert.equal(stale.x.stage,'uncertain')
 const first=step(l,1,next)
 assert.deepEqual(first.reads,[1]);assert.deepEqual(first.calls,[])
 assert.equal(first.x.operation,stale.x.operation)
 const retry=step(l,2,next)
 assert.deepEqual(retry.calls,[2]);assert.equal(retry.history,1)
 assert.deepEqual(step(l,2,next).calls,[])
 const run=start(t)
 const witnessed=step(run.l,1,{follow:true})
 const {data}=JSON.parse(run.l.content(ledger))
 data.items[witnessed.x.id].recurrence.anchor=hash('different')
 set(run.l.ctx,ledger,{data,checksum:hash(json(data))})
 const held=step(run.l,2,next)
 assert.deepEqual(held.calls,[]);assert.equal(held.attempt,1)
 assert.equal(held.result.closed,0);assert.ok(held.result.failures)
 t.diagnostic(JSON.stringify({lost:summary(stale),first:summary(first),retry:summary(retry),falseAnchor:summary(held)}))
})

const earlier=process.env.KEEPER_FROZEN_519
const routes=[['accepted',{header:'accepted'}],['returned',{header:'returned'}],
 ['helper-a',{helpers:'single'}],['helper-r',{helpers:'single'}]]
function preserve(t,extra,source=root){
 const l=fixture(t)
 const first=step(l,0,{input:'base',...extra},source)
 assert.deepEqual(first.calls,[1]);assert.equal(first.status,'verified')
 return {first,l}
}
function noProgress(x){
 assert.equal(x.result.waiting,0);assert.equal(x.result.closed,0)
 assert.equal(x.result.pending,1);assert.deepEqual(x.calls,[])
}
function snap(x){
 return [x.attempt,x.status,x.x.audit?.uses.length??0,x.x.history?.[0]?.audit?.uses.length??0,
  !!x.x.recurrence,x.calls,x.reads,x.archives,x.result.waiting,x.result.closed,x.result.failures]
}
test('原号已核用途在省略、可见、同轮、分步、无服务重入和恢复授权后都不能改作复发见证',t=>{
 for(const [alias,fields] of routes)for(const mode of ['joint','split','visible','noGrant']){
  const {l,first}=preserve(t,fields)
  const signal={...next,alias}
  const fault=step(l,1,{...signal,...mode==='visible'&&fields,...mode==='split'&&{input:null},
   ...mode==='noGrant'&&{deny:2}})
  noProgress(fault)
  assert.equal(fault.attempt,1);assert.ok(!fault.x.recurrence)
  assert.deepEqual(fault.x.audit,first.x.audit)
  const gap=step(l,1,{nohost:true})
  noProgress(gap)
  const again=step(l,2,signal)
  noProgress(again);assert.deepEqual(again.x.audit,first.x.audit)
  assert.equal(again.attempt,1);assert.equal(again.x.followup,undefined)
  t.diagnostic(JSON.stringify({alias,mode,start:first.hash,blocked:snap(fault),retry:snap(again)}))
 }
})
test('独立新证与同用途重放仍可用。省略、部分清单和助手次序不释放任何已知用途',t=>{
 for(const [alias,fields] of routes){
  const {l,first}=preserve(t,fields)
  const retained=step(l,0,fields)
  assert.equal(first.hash,retained.hash)
  const reduced=step(l,0)
  assert.deepEqual(reduced.x.audit,first.x.audit)
  const bad=step(l,1,{alias,follow:false})
  noProgress(bad)
  assert.equal(bad.x.followup,undefined)
  const real=step(l,2,{follow:false})
  assert.equal(real.result.closed,1);assert.deepEqual(real.calls,[])
  assert.ok(first.x.audit.uses.every(h=>real.x.audit.uses.includes(h)))
  t.diagnostic(JSON.stringify({alias,invalidClose:snap(bad),realClose:snap(real)}))
  for(const repeat of [false,true]){
   const fresh=preserve(t,fields)
   const renewed=step(fresh.l,1,{...next,...repeat&&fields})
   assert.deepEqual(renewed.calls,[2]);assert.equal(renewed.history,1)
   assert.ok(fresh.first.x.audit.uses.every(h=>renewed.x.history[0].audit.uses.includes(h)))
   assert.deepEqual(step(fresh.l,1,next).calls,[])
   assert.equal(step(fresh.l,2,{attempt:2,follow:false}).result.closed,1)
   t.diagnostic(JSON.stringify({alias,repeat,valid:snap(renewed)}))
  }
 }
})
test('助手可换序不可换位、拆对、换出处或跨角色复用。副本变更不能挤掉旧用途',t=>{
 for(const inner of [false,true]){
  const {l,first}=preserve(t,{helpers:'both',inner})
  for(const helpers of ['reverse','partial']){
   const same=step(l,0,{helpers,inner})
   assert.equal(same.status,'verified');assert.deepEqual(same.x.audit,first.x.audit)
  }
  for(const flags of [{helpers:'swap',inner},{helpers:'mixed',inner},{helpers:'broken',inner},
    {helpers:'both',inner:!inner},{helpers:'partial',alias:'helper-r',inner}]){
   const wait=step(l,1,{follow:false,...flags})
   noProgress(wait);assert.deepEqual(wait.x.audit,first.x.audit)
  }
 }
 const {l,first}=preserve(t,{header:'accepted'})
 noProgress(step(l,1,{header:'returned',value:'accepted',follow:false}))
 const partial=fixture(t)
 assert.equal(step(partial,0,{input:'base',header:'accepted',incomplete:true}).status,'requested')
 assert.equal(step(partial,1,{}).status,'verified')
 noProgress(step(partial,2,{alias:'accepted',follow:false}))
 const added=step(l,1,{header:'returned'})
 assert.equal(added.x.audit.uses.length,first.x.audit.uses.length+1)
 noProgress(step(l,2,{follow:false,alias:'accepted'}))
})
test('同号初拒与有据更正分开留存。替换自测摘要不等于独立更正',t=>{
 const {l,first}=start(t,root,'self')
 assert.equal(first.x.audit,undefined);assert.ok(first.x.refusal)
 for(const correct of [null,'wrong']){
  const held=step(l,1,{fault:'replace',follow:false,correct})
  noProgress(held);assert.deepEqual(held.x.refusal,first.x.refusal)
 }
 noProgress(step(l,1,{fault:'replace',correct:true}))
 const ok=step(l,1,{correct:true})
 assert.equal(ok.status,'verified');assert.equal(ok.x.correction.rejected,first.x.refusal.material)
 assert.deepEqual(ok.calls,[])
 const closed=step(l,2,{follow:false})
 assert.equal(closed.result.closed,1);assert.deepEqual(closed.calls,[])
 t.diagnostic(JSON.stringify({refused:snap(first),corrected:snap(ok),closed:snap(closed)}))
})

if(earlier)test('上次冻结件误闭、落锚和已调用派生号均隔离。旧用途缺失后再盖章不能自证',t=>{
 assert.equal(hash(fs.readFileSync(path.join(earlier,'scripts/automation/night-check.mjs'))),
  '889c618b9a72dffa9e6f71bcfe340d58d8a90dcef7a7179b570914642a0eaebe')
 for(const [alias,header] of routes)for(const mode of ['closed','anchor','derived']){
  const {l,first}=preserve(t,header,earlier)
  const bad={follow:mode!=='closed',alias}
  const old=step(l,1,{...bad,...mode==='derived'&&{input:'new'}},earlier)
  if(mode==='derived')assert.deepEqual(old.calls,[2])
  else if(mode==='anchor')assert.ok(old.x.recurrence)
  else assert.equal(old.result.closed,1)
  const original=old.x.history?.[0]??old.x
  assert.equal(first.x.audit.uses.length-original.audit.uses.length,header.helpers?2:1)
  const archive=[[header,bad],[{}]]
  for(const q of [{nohost:true},{},{archive,incomplete:true},{archive,deny:1},{archive}]){
   const wait=step(l,2,{...next,...q})
   noProgress(wait);assert.equal(wait.result.held,1)
   assert.deepEqual(wait.reads,[])
   assert.equal(old.x.operation,wait.x.operation);assert.equal(old.x.receipt,wait.x.receipt)
   assert.deepEqual(old.x.history,wait.x.history)
   assert.deepEqual(old.x.audit,wait.x.audit)
   assert.deepEqual(old.x.recurrence,wait.x.recurrence)
   if(q.archive&&!q.deny&&!q.incomplete)t.diagnostic(JSON.stringify({alias,mode,before:snap(old),held:snap(wait)}))
  }
 }
})
if(earlier)test('冻结件合法历史须按原操作逐号回查。补回缺失用途，只续未办，不重复已办',t=>{
 for(const mode of ['closed','anchor','derived']){
  const orig={header:'accepted'},fresh={follow:mode!=='closed'}
  const {l,first}=preserve(t,orig,earlier)
  const old=step(l,1,{...fresh,...mode==='derived'&&{input:'new'}},earlier)
  noProgress(step(l,2,{nohost:true}))
  const archive=[[orig,fresh],[{}]]
  if(mode==='derived'){
   const gap=step(l,2,{archive:[archive[0]],follow:false,attempt:2})
   noProgress(gap);assert.equal(gap.result.held,1)
   assert.deepEqual(gap.x.history,old.x.history)
  }
  const opts=mode==='anchor'?next:{follow:false,attempt:old.attempt}
  const resumed=step(l,2,{archive,...opts})
  assert.deepEqual(resumed.archives,mode==='derived'?[1,2]:[1])
  assert.deepEqual(resumed.calls,mode==='anchor'?[2]:[])
  const item=resumed.x.history?.[0]??resumed.x
  assert.ok(first.x.audit.uses.every(h=>item.audit.uses.includes(h)))
  assert.deepEqual(item.archive.original.audit,(old.x.history?.[0]??old.x).audit)
  assert.equal(resumed.result.closed,mode==='anchor'?0:1)
  const restart=step(l,3,{attempt:resumed.attempt,follow:false})
  assert.deepEqual(restart.calls,[]);assert.equal(restart.result.closed,1)
  t.diagnostic(JSON.stringify({mode,old:snap(old),recovered:snap(resumed),restart:snap(restart)}))
 }
})
if(earlier)test('旧初拒无审计和随后误闭不凭改名复活。原始拒件与明确更正两份缺一不可',t=>{
 for(const closed of [true,false]){
  const {l,first}=start(t,earlier,'self')
  assert.equal(first.status,'requested');assert.equal(first.x.audit,undefined)
  if(closed){
   step(l,1,{fault:'replace'},earlier)
   assert.equal(step(l,2,{fault:'replace',follow:false},earlier).result.closed,1)
  }
  const archive=[[{fault:'self'}]]
  noProgress(step(l,3,{fault:'replace',correct:true}))
  const pending=step(l,3,{archive,fault:'replace',rejected:true})
  noProgress(pending)
  if(closed){assert.equal(pending.result.held,1);continue}
  assert.ok(pending.x.refusal)
  noProgress(step(l,3,{fault:'replace',correct:true}))
  const recovered=step(l,3,{correct:true})
  assert.equal(recovered.status,'verified');assert.deepEqual(recovered.calls,[])
 }
})

function auditRow(v){
 const x=v.x,old=x.history?.[0]??x
 return [v.attempt,v.status,v.calls,v.reads,v.archives,v.approvals,v.result.held,v.result.closed,v.result.waiting,
  v.result.failures,old.refusal?.reason??'-',old.recurrence?.anchor.slice(0,12)??'-',v.hash.slice(0,12)]
}
function heldNoCall(v){
 noProgress(v)
 assert.equal(v.result.held,1)
 assert.deepEqual(v.reads,[])
}
const conflict=name=>({first:name})
function assertRejection(first){
 assert.ok(first.x.refusal?.reason)
 assert.ok(first.x.refusal.claims.length>=5)
 assert.equal(first.x.refusal.receipt,first.x.receipt)
 assert.equal(first.x.state,'requested')
 assert.equal(first.x.stage,'observed')
 assert.equal(first.x.audit,undefined)
 assert.equal(first.result.closed,0)
 assert.equal(first.result.waiting,0)
}
test('初拒先存再判。顶层、半对、同报多错、嵌套和早退均不能用删字段代替批准',t=>{
 for(const k of ['mixed','half','both','inner','method','early','withoutReview','incompleteRole','incompleteTree']){
  const l=fixture(t),bad={...conflict(k),
   ...k==='early'&&{helpers:'broken',incomplete:true},
   ...k==='incompleteRole'&&{fault:'role',incomplete:true},
   ...k==='incompleteTree'&&{fault:'tree',incomplete:true},
   ...k==='withoutReview'&&{first:'missing',header:'accepted',value:'dev'}}
  const a=step(l,0,{...bad,input:'base'})
  assertRejection(a)
  const refused=a.x.refusal
  if(k==='both')assert.ok(refused.reason.includes('helper-pair')&&refused.reason.includes('duplicate'))
  const replay=step(l,1,bad)
  const absent=step(l,1,{})
  for(const v of [replay,absent,step(l,1,{nohost:true}),step(l,1,{deny:1}),step(l,1,{correct:'wrong'})]){
   noProgress(v)
   assert.deepEqual(v.x.refusal,refused)
   assert.equal(v.x.receipt,a.x.receipt)
  }
  const closure=step(l,2,{follow:false})
  noProgress(closure)
  const change=step(l,2,next)
  noProgress(change)
  assert.equal(change.attempt,1);assert.equal(change.x.recurrence,undefined)
  t.diagnostic(JSON.stringify({case:k,first:auditRow(a),again:auditRow(replay),omit:auditRow(absent),close:auditRow(closure),change:auditRow(change)}))
 }
})
test('普通缺件与错号、无权、断开分判。补齐原号无须假造拒件或重发',t=>{
 for(const gap of [{incomplete:true},{first:'offline'},{first:'missing'},{offline:true},{fault:'operation'},{first:'wrong'}]){
  const l=fixture(t)
  const a=step(l,0,{input:'base',...gap})
  assert.equal(a.x.refusal,undefined)
  assert.equal(a.x.state,'requested')
  if(gap.offline||gap.fault||gap.first==='wrong')assert.equal(a.x.receipt,undefined)
  else assert.ok(a.x.reserved&&a.x.reason==='verification')
  const recovered=step(l,1,{})
  assert.equal(recovered.status,'verified');assert.deepEqual(recovered.calls,[])
  assert.equal(step(l,2,{follow:false}).result.closed,1)
  t.diagnostic(JSON.stringify({gap,original:auditRow(a),recovered:auditRow(recovered)}))
 }
 const l=fixture(t)
 const denied=step(l,0,{input:'base',deny:1,first:'mixed'})
 assert.equal(denied.x.operation,undefined);assert.equal(denied.x.refusal,undefined)
 assert.deepEqual(denied.calls,[]);assert.deepEqual(denied.reads,[])
})
test('同轮变更回查副本先落原号拒件。首次调用失联后发现矛盾，重启不复授',t=>{
 for(const k of ['mixed','half','both']){
  const l=fixture(t)
  const lost=step(l,0,{input:'base',lost:true})
  assert.equal(lost.x.stage,'uncertain')
  const blocked=step(l,1,{input:'new',first:k})
  assertRejection(blocked);assert.deepEqual(blocked.calls,[])
  assert.equal(blocked.x.operation,lost.x.operation)
  const restart=step(l,2,next)
  noProgress(restart);assert.equal(restart.x.receipt,blocked.x.receipt)
  assert.deepEqual(restart.x.refusal,blocked.x.refusal)
  const ok=step(l,2,{...k!=='mixed'&&{input:'new'},correct:true})
  assert.equal(ok.status,'verified');assert.deepEqual(ok.approvals,[1]);assert.deepEqual(ok.calls,[])
  assert.ok(ok.x.correction&&ok.x.drift);assert.equal(ok.result.waiting,0)
  const recovered=step(l,3,next)
  assert.deepEqual(recovered.calls,[2]);assert.equal(recovered.x.history[0].operation,lost.x.operation)
  assert.deepEqual(step(l,3,next).calls,[])
  t.diagnostic(JSON.stringify({probe:k,lost:auditRow(lost),rejected:auditRow(blocked),restart:auditRow(restart),corrected:auditRow(ok),resumed:auditRow(recovered)}))
 }
})

const beforeRows={input:'base',rows:'bad'}
const correction={correct:true,rows:'new'}
const itemKeys=['before0','before1','before2','before-receipt0','before-receipt1','before-receipt2','before-prior']
function originalUses(x){
 return itemKeys.map(k=>hash(x.operation+k))
}
function corrected(t,opts={},source=root){
 const l=fixture(t)
 const first=step(l,0,{...beforeRows,reverse:opts.reverse},source)
 assert.equal(first.status,'requested')
 const ok=step(l,1,{...correction,keep:opts.keep},source)
 assert.equal(ok.status,'verified');assert.deepEqual(ok.approvals,[1]);assert.deepEqual(ok.calls,[])
 return {l,first,ok}
}
test('首项、失败项、后续项与逐项回执及前证全部预留用途。更正后不能抵次期复核',t=>{
 for(const alias of [...itemKeys,'dev','approval','after0','after-receipt2','after-prior','follow']){
  for(const recurrence of [false,true]){
   const {l,first,ok}=corrected(t,{reverse:recurrence})
   assertRejection(first)
   assert.equal(ok.x.correction.rejected,first.x.refusal.material)
   for(const h of originalUses(first.x)){
    assert.ok(first.x.reserved[h]);assert.equal(ok.x.audit.bindings[h],first.x.reserved[h])
   }
   const input={alias,rows:'new',follow:recurrence,...recurrence&&{input:'new'}}
   const outcome=step(l,2,input)
   const again=step(l,3,input)
   if(alias==='follow'){
    assert.equal(outcome.result.closed,recurrence?0:1)
    assert.deepEqual(outcome.calls,recurrence?[2]:[])
    assert.deepEqual(again.calls,[])
   }else{
    noProgress(outcome);noProgress(again)
    assert.equal(again.attempt,1);assert.equal(again.x.recurrence,undefined)
    assert.deepEqual(again.x.refusal,first.x.refusal)
    assert.deepEqual(again.x.audit,ok.x.audit)
   }
   t.diagnostic(JSON.stringify({item:alias,recurrence,first:auditRow(first),corrected:auditRow(ok),
    step:auditRow(outcome),restart:auditRow(again)}))
  }
 }
})
test('同项同用途可重读，失败项不会获授。禁止换项、跨次和未批准换证',t=>{
 for(const moved of ['before1','before2','before-prior','before-receipt1']){
  const l=fixture(t)
  const first=step(l,0,beforeRows);assertRejection(first)
  const no=step(l,1,{...correction,moved})
  assert.deepEqual(no.approvals,[]);noProgress(no)
  const flipped=step(l,1,{...correction,keep:1})
  noProgress(flipped);assert.deepEqual(flipped.approvals,[])
  const noGrant=step(l,1,{rows:'new',keep:0})
  noProgress(noGrant)
  const ok=step(l,1,{...correction,keep:0})
  assert.equal(ok.result.waiting,1);assert.deepEqual(ok.approvals,[1])
  assert.equal(ok.x.refusal.material,first.x.refusal.material)
  const good=step(l,2,{rows:'new',keep:0,follow:false,reverse:true})
  assert.equal(good.result.closed,1)
  const chain=corrected(t)
  const second=step(chain.l,2,{...next,rows:'new',borrow:moved})
  assert.deepEqual(second.calls,[2]);assert.equal(second.x.attempt,2)
  assertRejection(second)
  assert.equal(second.x.history[0].operation,chain.ok.x.operation)
  noProgress(step(chain.l,3,{borrow:moved,attempt:2,follow:false}))
  t.diagnostic(JSON.stringify({moved,blocked:auditRow(no),same:auditRow(good),crossAttempt:auditRow(second)}))
 }
})

const v3=process.env.KEEPER_FROZEN_B804
const dated=(d,x={})=>({when:new Date(cycle+d*86400000+8*3600000).toISOString().slice(0,10),...x})
function unchanged(previous,after){
 heldNoCall(after)
 for(const key of ['operation','attempt','receipt','refusal','rejections','correction','audit','recurrence','history','followup'])
  assert.deepEqual(after.x[key],previous.x[key],key)
}
if(v3)test('上版丢初拒后的在途、已验、闭单、锚、派生及后日封印按权威记录核。保留原号和调用',t=>{
 assert.equal(hash(fs.readFileSync(path.join(v3,'scripts/automation/night-check.mjs'))),
  '5992ef4733cf2f395f0354f3a6c2213897486b816f265dd8ec4f080fb07d5cfe')
 for(const kind of ['mixed','half','both'])for(const mode of ['requested','verified','closed','anchor','derived','sealed']){
  const l=fixture(t)
  const bad=conflict(kind)
  const fail=step(l,0,{...bad,input:'base'},v3)
  assert.equal(fail.status,'requested')
  assert.ok(fail.x.receipt&&!fail.x.reserved&&!fail.x.refusal)
  const archive=[[dated(0,bad)]]
  let old=fail
  if(mode!=='requested'){
   old=step(l,1,{},v3);archive[0].push(dated(1))
   assert.equal(old.result.waiting,1)
   if(mode!=='verified'){
    const follow=mode!=='closed'
    const extra=mode==='derived'||mode==='sealed'
    old=step(l,2,{follow,...extra&&{input:'new'}},v3)
    archive[0].push(dated(2,{follow}))
    if(extra){
     assert.deepEqual(old.calls,[2])
     archive.push([dated(2)])
     if(mode==='sealed'){
      old=step(l,3,{attempt:2,follow:false},v3)
      archive[1].push(dated(3,{follow:false}))
      assert.equal(old.result.closed,1)
     }
    }else if(follow)assert.ok(old.x.recurrence)
    else assert.equal(old.result.closed,1)
   }
  }
  const offline=step(l,4,{nohost:true})
  unchanged(old,offline)
  unchanged(old,step(l,4,{...next,archive,incomplete:true}))
  unchanged(old,step(l,4,{...next,archive,deny:1}))
  if(mode!=='requested')unchanged(old,step(l,4,{...next,archive:[archive[0].slice(1),...archive.slice(1)]}))
  const checked=step(l,5,{...next,archive,rejected:true})
  if(mode==='requested'){
   noProgress(checked);assertRejection(checked);assert.equal(checked.x.proofPolicy,6)
   assert.equal(checked.x.archive.original.receipt,fail.x.receipt)
   const ok=step(l,5,{input:'new',correct:true})
   assert.equal(ok.result.waiting,0) // unresolved new input still needs the original follow-up
   assert.deepEqual(ok.approvals,[1]);assert.deepEqual(ok.calls,[])
   assert.deepEqual(step(l,6,next).calls,[2])
  }else{
   unchanged(old,checked)
   unchanged(old,step(l,5,{archive,correct:true}))
  }
  t.diagnostic(JSON.stringify({legacy:kind,mode,old:auditRow(old),offline:auditRow(offline),checked:auditRow(checked)}))
 }
})
if(v3)test('旧拒件和核准更正两条错锚即使派生同号，也须保留各自分支。合法原件回查后不重调',t=>{
 const same=[],anchors=new Set()
 for(const alias of ['before0','before1','follow'])for(const recurrence of [false,true]){
  const {l,first,ok}=corrected(t,{},v3)
  const proofIds=originalUses(first.x)
  for(const h of proofIds)assert.equal(ok.x.audit.uses.includes(h),false)
  const end={follow:recurrence,alias,rows:'new'}
  const old=step(l,2,{...end,...recurrence&&{input:'new'}},v3)
  assert.equal(old.result.closed,recurrence?0:1);assert.deepEqual(old.calls,recurrence?[2]:[])
  const original=old.x.history?.[0]??old.x
  const archive=[[dated(0,{rows:'bad'}),dated(1,{rows:'new'}),dated(2,end)]]
  if(recurrence){
   same.push(old.x.operation);anchors.add(original.recurrence.anchor)
   archive.push([dated(2)])
  }
  unchanged(old,step(l,3,{nohost:true}))
  unchanged(old,step(l,3,{archive}))
  unchanged(old,step(l,3,{archive,correct:'other'}))
  const checked=step(l,3,{archive,correct:true,follow:false,attempt:old.attempt,...!recurrence&&{rows:'new'}})
  const restart=step(l,4,{nohost:true})
  if(alias!=='follow'){
   unchanged(old,checked);unchanged(old,restart)
   assert.deepEqual(checked.archives,[1])
  }else{
   assert.deepEqual(checked.archives,recurrence?[1,2]:[1])
   assert.deepEqual(checked.calls,[]);assert.deepEqual(restart.calls,[])
   assert.equal(checked.result.closed,1);assert.equal(restart.result.closed,1)
   const migrated=checked.x.history?.[0]??checked.x
   assert.deepEqual(migrated.archive.original.audit,original.audit)
   assert.deepEqual(migrated.archive.original.correction,ok.x.correction)
   for(const h of proofIds)assert.ok(migrated.audit.uses.includes(h))
  }
  t.diagnostic(JSON.stringify({oldItem:alias,recurrence,old:auditRow(old),checked:auditRow(checked),restart:auditRow(restart)}))
 }
 assert.equal(new Set(same).size,1)
 assert.equal(anchors.size,3)
})

if(v3)test('冻结件增量回查失痕对照。无回执号不能凭当前单页补证，完整原链才可恢复原拒件',t=>{
 for(const name of ['mixed','half','both']){
  const l=fixture(t)
  const first=step(l,0,{input:'base',lost:true},v3)
  const second=step(l,1,{input:'new',first:name},v3)
  assert.equal(second.x.stage,'uncertain');assert.equal(second.x.receipt,undefined)
  assert.equal(second.x.refusal,undefined);assert.deepEqual(second.calls,[])
  assert.deepEqual(second.reads,[1])
  const held=step(l,2,next)
  heldNoCall(held)
  assert.equal(held.x.operation,first.x.operation)
  t.diagnostic(JSON.stringify({oldProbe:name,attempt:auditRow(first),lost:auditRow(second),
   preserved:auditRow(held),receipt:second.x.receipt??null}))
 }
})

test('沿用前证明示未过或非独验，更正时不能原摘要改标通过。保留合法的新明细',t=>{
 for(const fault of ['passed','independent','result','role']){
  const l=fixture(t)
  const first=step(l,0,{input:'base',rows:'new',keep:2,priorFault:fault})
  assertRejection(first)
  const flip=step(l,1,{...correction,keep:2})
  noProgress(flip);assert.deepEqual(flip.approvals,[])
  const corrected=step(l,1,correction)
  assert.deepEqual(corrected.approvals,[1]);assert.equal(corrected.result.waiting,1)
  assert.equal(corrected.x.audit.bindings[hash(first.x.operation+'before2')],first.x.reserved[hash(first.x.operation+'before2')])
  const end=step(l,2,{rows:'new',follow:false})
  assert.equal(end.result.closed,1);assert.deepEqual(end.calls,[])
  t.diagnostic(JSON.stringify({priorFault:fault,first:auditRow(first),flip:auditRow(flip),
   corrected:auditRow(corrected),end:auditRow(end)}))
 }
})

const frozen4=process.env.KEEPER_FROZEN_3F
const carry={lineage:'old'}
const authority={...carry,correct:true}
const renewal={lineage:'new',correct:true}
function audit5(v){
 const x=v.x,p=x.history?.[0]??x
 return {attempt:x.attempt,operation:x.operation?.slice(0,12),stage:v.status,
  refused:p.refusal?.reason,disputes:p.disputes?.length??0,returns:p.approvals?.length??0,
  effective:p.correction?.approval.slice(0,12),anchor:p.recurrence?.anchor.slice(0,12),
  parent:x.parent?.slice(0,12),calls:v.calls,reads:v.reads,history:v.archives,
  waiting:v.result?.waiting,closed:v.result?.closed,held:v.result?.held,failures:v.result?.failures,
  exit:v.code??0,checksum:v.hash.slice(0,12)}
}
const show5=(t,label,steps)=>t.diagnostic(JSON.stringify({label,
 steps:Object.fromEntries(Object.entries(steps).map(([k,r])=>[k,audit5(r)]))}))
function dispute(t,bad,src=root){
 const l=fixture(t)
 const first=step(l,0,{input:'base',...carry,bad},src)
 assertRejection(first)
 return {l,first}
}
test('逐项来源确证。前证身份、归属、版本与本项冲突不能靠改声明、删字段或批准替代',t=>{
 for(const key of ['reviewer','subject','origin','version','owner','scope','domain','operation',
   'project','platform','tree','id'])for(const where of ['prior','issued']){
  const bad=where+'.'+key
  const {l,first}=dispute(t,bad)
  const flip=step(l,1,authority)
  noProgress(flip);assert.deepEqual(flip.approvals,[])
  const retry=step(l,2,{...authority,follow:false})
  const derive=step(l,3,{...authority,...next})
  for(const s of [retry,derive]){
   noProgress(s);assert.equal(s.attempt,1);assert.equal(s.x.recurrence,undefined)
   assert.deepEqual(s.x.refusal,first.x.refusal)
  }
  show5(t,bad,{first,flip,retry,derive})
 }
})
test('前证必需字段缺失须重取原证，补写声明不能代替新凭据',t=>{
 for(const omit of ['reviewer','version','subject','receipt','independent','passed','tree']){
  const l=fixture(t)
  const first=step(l,0,{input:'base',...carry,omit})
  assertRejection(first)
  const retry=step(l,1,authority)
  noProgress(retry);assert.deepEqual(retry.approvals,[])
  const fresh=step(l,2,renewal)
  assert.equal(fresh.result.waiting,1);assert.deepEqual(fresh.calls,[])
  show5(t,'missing-prior-'+omit,{first,retry,fresh})
 }
})
test('新证与未受影响项可续。只换证据或只换一份逐项回执仍不解除原来源冲突',t=>{
 for(const key of ['reviewer','subject','origin','version']){
  const {l,first}=dispute(t,'prior.'+key)
  for(const keepToken of ['proof','check','prior']){
   const partial=step(l,1,{...renewal,keepToken})
   noProgress(partial);assert.deepEqual(partial.approvals,[])
  }
  const fresh=step(l,1,renewal)
  assert.equal(fresh.result.waiting,1);assert.deepEqual(fresh.approvals,[1])
  const same=step(l,1,{lineage:'new'})
  assert.equal(same.hash,fresh.hash)
  const derived=step(l,2,{...next,lineage:'new'})
  assert.deepEqual(derived.calls,[2])
  assert.deepEqual(step(l,2,{...next,lineage:'new'}).calls,[])
  assert.equal(derived.x.history[0].operation,first.x.operation)
  show5(t,'new-'+key,{first,fresh,same,derived})
 }
 const {first,l}=preserve(t,{...carry,exact:true})
 assert.equal(step(l,0,{...carry,exact:true}).hash,first.hash)
 assert.equal(step(l,1,{...carry,exact:true,follow:false}).result.closed,1)
})
test('审核后冲突单独保全。失败、额外、来源不符或附带角色都不释放后续凭据',t=>{
 for(const [extra,alias] of [['fail','late-proof'],['fail','late-receipt'],['positive','late-proof'],
   ['invalid','late-proof'],['marked','late-mark']])for(const recurrence of [false,true]){
  const {first,l}=start(t)
  const rejected=step(l,1,{extra})
  noProgress(rejected)
  assert.equal(rejected.x.disputes.length,1)
  assert.deepEqual(rejected.x.disputes[0].audit,first.x.audit)
  assert.deepEqual(rejected.x.audit,first.x.audit)
  for(const suffix of ['late-proof','late-receipt',alias])assert.ok(rejected.x.reserved[hash(first.x.operation+suffix)])
  const repeat=step(l,1,{extra})
  assert.deepEqual(repeat.x.disputes,rejected.x.disputes)
  const opts={alias,follow:recurrence,...recurrence&&{input:'new'}}
  const block=step(l,2,opts)
  const restart=step(l,3,opts)
  for(const s of [block,restart]){
   noProgress(s);assert.equal(s.attempt,1)
   assert.deepEqual(s.x.audit,first.x.audit);assert.deepEqual(s.x.disputes[0],rejected.x.disputes[0])
   assert.equal(s.x.recurrence,undefined)
  }
  show5(t,'after-'+extra+'-'+alias+'-'+Number(recurrence),{first,rejected,block,restart})
 }
})
test('审核后错号、失联、权限不足及普通缺件不冒认拒件。合法同号重读不增加调用',t=>{
 for(const gap of [{extra:'wrong-owner'},{extra:'unreadable'},{extra:'partial'},{deny:1},{fault:'operation'}]){
  const {l,first}=start(t)
  const missing=step(l,1,gap)
  noProgress(missing);assert.equal(missing.x.disputes,undefined)
  assert.equal(missing.x.refusal,undefined);assert.deepEqual(missing.x.audit,first.x.audit)
  const ok=step(l,2,{follow:false})
  assert.equal(ok.result.closed,1);assert.deepEqual(ok.calls,[])
  show5(t,'gap-'+JSON.stringify(gap),{missing,ok})
 }
})

const correctedApproval={correct:true,rows:'new'}
function interrupted(t,copy,loss,source=root){
 const l=fixture(t)
 const first=step(l,0,{input:'base',first:'mixed'},source)
 assertRejection(first)
 const atRisk={...correctedApproval,...copy&&{input:'new'}}
 const pending=step(l,1,{...atRisk,loss,race:true},source)
 assert.equal(pending.status,'requested')
 assert.equal(pending.x.correction,undefined)
 assert.equal(pending.x.audit,undefined)
 if(loss==='stop')assert.equal(pending.code,83)
 else{
  assert.equal(pending.busy,true)
  noProgress(pending);assert.deepEqual(pending.approvals,[1])
 }
 return {l,first,atRisk,pending}
}
test('批准已返回与最终生效分开。普通与竞争增量在失权、异常和进程中断后沿原号同用复核',t=>{
 for(const copy of [false,true])for(const loss of ['deny','check','stop','missing']){
  const {l,first,atRisk,pending}=interrupted(t,copy,loss)
  const a=hash('approved-'+first.x.operation)
  assert.equal(pending.x.reserved[a],loss==='missing'?undefined:'correction')
  assert.equal(pending.x.approvals?.length??0,Number(loss!=='missing'))
  const noService=step(l,1,{nohost:true})
  const noGrant=step(l,1,{rows:'new'})
  const noRight=step(l,1,{...atRisk,deny:1})
  for(const row of [noService,noGrant,noRight]){
   noProgress(row);assert.equal(row.x.correction,undefined)
   assert.deepEqual(row.x.approvals,pending.x.approvals)
  }
  const approved=step(l,1,atRisk)
  assert.equal(approved.status,'verified');assert.deepEqual(approved.approvals,[1])
  assert.equal(approved.x.correction.approval,a)
  assert.equal(approved.x.approvals.length,1)
  assert.equal(approved.x.audit.bindings[a],'correction')
  const done=step(l,2,{rows:'new',follow:false})
  assert.deepEqual(done.calls,[])
  if(!copy)assert.equal(done.result.closed,1)
  else assert.equal(done.result.closed,0) // the competing delta still needs a witness
  show5(t,'interrupted-'+(copy?'copy-':'normal-')+loss,{first,pending,noService,noGrant,noRight,approved,done})
 }
})
test('复权改用另一份授权不能释放先前批准。换材料、跨用及独立新证在两路径一致',t=>{
 for(const copy of [false,true])for(const mode of ['same','reassign','alt','missing']){
  const {l,atRisk,pending}=interrupted(t,copy,'deny')
  const a=hash('approved-'+pending.x.operation),b=hash('different-'+pending.x.operation)
  const mutated=step(l,1,{...atRisk,rows:undefined})
  noProgress(mutated)
  const again=step(l,1,{...atRisk,correct:mode==='missing'?false:mode==='same'?true:'other'})
  const attempt={...next,rows:'new',...mode==='reassign'&&{alias:'approval'}}
  const follow=step(l,2,attempt)
  const replay=step(l,3,attempt)
  assert.deepEqual(replay.calls,[])
  if(mode==='missing'){
   noProgress(again);noProgress(follow)
   assert.equal(again.x.correction,undefined)
  }else{
   assert.equal(again.status,'verified');assert.equal(again.x.audit.bindings[a],'correction')
   if(mode!=='same')assert.equal(again.x.audit.bindings[b],'correction')
   if(mode==='reassign'){
    noProgress(follow);noProgress(replay)
    assert.equal(follow.x.recurrence,undefined)
    assert.deepEqual(follow.x.correction,again.x.correction)
   }else{
    assert.deepEqual(follow.calls,[2]);assert.equal(follow.x.history[0].operation,pending.x.operation)
   }
  }
  show5(t,'approval-'+(copy?'copy-':'normal-')+mode,{pending,mutated,again,follow,replay})
 }
})

const wrongSource={...carry,bad:'prior.reviewer'}
function original4(t,chain,source=frozen4){
 const l=fixture(t),archive=[[]],outputs=[],decisions=[[]]
 for(const [n,flags,decision] of chain){
  const result=step(l,n,flags,source)
  outputs.push(result)
  const record=dated(n,flags)
  if(archive.length<result.attempt){
   archive[0].push(record)
   archive.push([dated(n)])
   decisions.push([])
  }else archive.at(-1).push(record)
  if(decision)decisions[0].push({index:archive[0].length-1,...decision})
 }
 return {l,outputs,old:outputs.at(-1),archive,decisions}
}
const grantA={key:true,effective:true},grantB={key:'other',effective:true}
const returnedA={key:true,effective:false}
const failure={input:'base',first:'mixed'}
function oldSteps(kind,mode='derive'){
 const renew=mode!=='close'
 const witness={...renew&&{input:'new'},follow:renew}
 if(kind==='post')return [[0,{input:'base'}],[1,{extra:'fail'}],[2,{...witness,alias:'late-proof'}]]
 if(kind==='approval')return [[0,failure],[1,{...correctedApproval,input:'new',loss:'deny'},returnedA],
  [1,{...correctedApproval,input:'new',correct:'other'},grantB],
  [2,{...witness,rows:'new',alias:'approval'}]]
 const first={input:'base',...carry,bad:'prior.'+kind}
 return [[0,first],[1,authority,grantA],[2,{...carry,...witness}]]
}
if(frozen4)test('策略4实件分叉。四种前证、已验后失败项及批准改用各保留原锚和二号事实',t=>{
 assert.equal(hash(fs.readFileSync(path.join(frozen4,'scripts/automation/night-check.mjs'))),
  '1bba13b36f0cbcaae8c63205918df0d3fdc412c6c94649d67484cb431909cd4f')
 const anchors=new Set(),parents=new Set(),ops=new Set(),receipts=new Set()
 for(const kind of ['reviewer','subject','origin','version','post','approval']){
  const {l,old,archive,decisions}=original4(t,oldSteps(kind))
  assert.deepEqual(old.calls,[2]);assert.equal(old.attempt,2)
  const prior=old.x.history[0]
  anchors.add(prior.recurrence.anchor);parents.add(old.x.parent)
  ops.add(old.x.operation);receipts.add(old.x.receipt)
  const replay=step(l,3,{attempt:2,follow:false},frozen4)
  archive[1].push(dated(3,{attempt:2,follow:false}))
  assert.equal(replay.result.closed,1);assert.deepEqual(replay.calls,[])
  const opts={archive,decisions,correct:kind==='approval'?'other':true}
  const denied=step(l,4,{...opts,deny:1})
  const offline=step(l,4,{nohost:true})
  const last=step(l,4,{...opts,archive:archive.map(a=>a.slice(-1))})
  const checked=step(l,5,{...opts,...next})
  const restart=step(l,6,{nohost:true})
  for(const s of [denied,offline,last,checked,restart])unchanged(replay,s)
  assert.deepEqual(checked.archives,[1])
  show5(t,'frozen-derived-'+kind,{old,replay,denied,offline,last,checked,restart})
 }
 assert.equal(anchors.size,6);assert.equal(parents.size,6)
 assert.equal(ops.size,1);assert.equal(receipts.size,1)
})
if(frozen4)test('策略4已验、已闭、未派生的旧锚及带后续拒件的前链须逐号重建',t=>{
 for(const kind of ['reviewer','post'])for(const mode of ['close','anchor','verified']){
  const events=oldSteps(kind,mode)
  if(mode==='verified')events.pop()
  if(mode==='anchor')delete events.at(-1)[1].input
  const {l,old,archive,decisions}=original4(t,events)
  if(mode==='close')assert.equal(old.result.closed,1)
  if(mode==='anchor')assert.ok(old.x.recurrence)
  const missing=step(l,4,{nohost:true})
  unchanged(old,missing)
  const checked=step(l,5,{...next,archive,decisions,correct:true,alias:kind==='post'?'late-proof':undefined})
  if(kind==='post'&&mode==='verified'){
   noProgress(checked);assert.equal(checked.x.disputes[0].reason,'check-result')
   assert.equal(checked.x.archive.original.operation,old.x.operation)
  }else unchanged(old,checked)
  const offline=step(l,6,{nohost:true})
  noProgress(offline)
  show5(t,'frozen-'+kind+'-'+mode,{old,missing,checked,offline})
 }
})

if(frozen4)test('策略4合法旧原链按逐次回查重建，退回批准不等于最终有权',t=>{
 for(const kind of ['plain','new','alt']){
  const events=kind==='plain'?[[0,{input:'base'}],[1,next]]:
   kind==='new'?[[0,{input:'base',...wrongSource}],[1,renewal,grantA],[2,{...next,lineage:'new'}]]:
   [...oldSteps('approval').slice(0,3),[2,{...next,rows:'new'}]]
  const {l,old,archive,decisions}=original4(t,events)
  assert.deepEqual(old.calls,[2])
  const offline=step(l,4,{nohost:true})
  unchanged(old,offline)
  const opts={archive,correct:kind==='alt'?'other':true,attempt:2,follow:false}
  const gap=kind!=='plain'?step(l,4,opts):offline
  unchanged(old,gap)
  const result=step(l,5,{...opts,decisions})
  show5(t,'frozen-valid-'+kind,{old,offline,gap,result})
  assert.equal(result.result.closed,1)
  assert.deepEqual(result.calls,[]);assert.deepEqual(result.archives,[1,2])
  const prior=result.x.history[0]
  assert.deepEqual(prior.archive.original,old.x.history[0])
  assert.equal(prior.approvals?.length??0,kind==='plain'?0:kind==='alt'?2:1)
  if(kind!=='plain')assert.equal(prior.correction.cycle,old.x.history[0].correction.cycle)
  const restart=step(l,6,{nohost:true})
  assert.equal(restart.result.closed,1);assert.deepEqual(restart.calls,[])
 }
})
if(frozen4)test('策略4批准末检撤权，保全已返回未生效的凭据后再核原号',t=>{
 for(const copy of [true,false]){
  const flags={...correctedApproval,...copy&&{input:'new'}}
  const {l,old,archive,decisions}=original4(t,[[0,failure],[1,{...flags,loss:'deny'},returnedA]])
  const gap=step(l,2,{archive,rejected:true})
  unchanged(old,gap)
  const held=step(l,3,{archive,decisions,rejected:true,offline:true})
  assert.equal(held.x.approvals?.length,1)
  assert.equal(held.x.correction,undefined)
  const result=step(l,4,flags)
  show5(t,'frozen-pending-'+copy,{old,gap,held,result})
  assert.equal(result.x.approvals[0].approval,result.x.correction.approval)
  assert.equal(result.attempt,1);assert.deepEqual(result.calls,[])
 }
})

const frozen5=process.env.KEEPER_FROZEN_EE
function record6(t,label,results){
 const steps=Object.fromEntries(Object.entries(results).map(([k,v])=>{
  const item=v.x.history?.[0]??v.x
  const summary=audit5(v)
  const key=hash(item.operation+'result')
  return [k,{...summary,issuer:item.sources?.[key]?.reviewer?.slice(0,12),
   known:Object.keys(item.sources??{}).length,approvalReads:v.approvals?.length,
   disputed:item.rejections?.at(-1)?.reason??item.disputes?.at(-1)?.reason,
   policy:item.proofPolicy,receipt:item.receipt?.slice(0,12),prior:item.operation?.slice(0,12)}]
 }))
 t.diagnostic(JSON.stringify({comparison:label,steps}))
}
function start6(t,ticket,flags={},source=root){
 const l=fixture(t)
 const q={input:'base',ticket,gap:'passed',...flags}
 const first=step(l,0,q,source)
 return {l,first,q}
}
function rejects6(s){
 noProgress(s)
 assert.equal(s.attempt,1)
 assert.equal(s.x.recurrence,undefined)
}
test('补项之前已知的主体不可替换。实测与沿用整组换人、撤去本项声明，闭单与续次均拒',t=>{
 for(const ticket of ['observed','carried']){
  for(const gap of ticket==='observed'?['passed','basis','tree','change']:['passed','prior','independent','change']){
   for(const follow of [false,true]){
    const {first,l}=start6(t,ticket,{gap})
    assertRejection(first)
    const prior=first.x.sources[hash(first.x.operation+'result')]
    assert.ok(prior.reviewer)
    const swap={ticket,shift:true,correct:true,omitReviewer:ticket==='observed'}
    const flip=step(l,1,swap)
    const later=step(l,2,{...swap,follow,...follow&&{input:'new'}})
    const reboot=step(l,3,{nohost:true})
    for(const v of [flip,later,reboot]){
     rejects6(v)
     assert.equal(v.x.sources[hash(v.x.operation+'result')].reviewer,prior.reviewer)
     assert.equal(v.x.correction,undefined);assert.deepEqual(v.approvals,[])
    }
    assert.match(flip.x.rejections.at(-1).reason,/different-source/)
    record6(t,'blocked-'+ticket+'-'+gap+'-'+Number(follow),{first,flip,later,reboot})
   }
  }
 }
})
test('原人有据补件可接续，邻项、同用重放与真正新证不误拦',t=>{
 for(const ticket of ['observed','carried']){
  for(const gap of ticket==='observed'?['passed','basis','tree','change']:['passed','prior','independent','change']){
   const {l,first}=start6(t,ticket,{gap,neighbor:true})
   const proof={ticket,neighbor:true}
   const same=step(l,1,{...proof,correct:true})
   assert.equal(same.result.waiting,1,gap);assert.deepEqual(same.approvals,[1])
   const replay=step(l,1,proof)
   assert.equal(replay.hash,same.hash)
   const closed=step(l,2,{...proof,follow:false})
   assert.equal(closed.result.closed,1);assert.deepEqual(closed.calls,[])
   record6(t,'same-'+ticket+'-'+gap,{first,same,replay,closed})
  }
  for(const follow of [false,true]){
   const {l,first}=start6(t,ticket)
   const invalid=step(l,1,{ticket,shift:true,correct:true})
   rejects6(invalid)
   const proof={ticket,shift:true,fresh:'all'}
   const approved=step(l,1,{...proof,correct:true})
   assert.equal(approved.result.waiting,1)
   assert.deepEqual(approved.approvals,[1])
   const action={...proof,follow,...follow&&{input:'new'}}
   const result=step(l,2,action)
   assert.deepEqual(result.calls,follow?[2]:[])
   assert.equal(result.result.closed,Number(!follow))
   const restart=step(l,2,action)
   assert.deepEqual(restart.calls,[])
   record6(t,'fresh-'+ticket+'-'+Number(follow),{first,invalid,approved,result,restart})
  }
 }
})
test('单项和总回执分别约束。只换一组或只留一个旧键仍然待核',t=>{
 for(const fresh of ['keep-proof','keep-receipt','keep-prior','keep-report','keep-release','summary','items']){
  const ticket='carried'
  const {l,first}=start6(t,ticket)
  const swap={ticket,fresh,shift:true,correct:true}
  const retry=step(l,1,swap)
  const later=step(l,2,{...swap,...next})
  for(const v of [retry,later]){rejects6(v);assert.deepEqual(v.approvals,[])}
  record6(t,'residual-'+fresh,{first,retry,later})
 }
})
test('归属成立后缺送达或缺总报告，保留已知发行人但不误记权威拒件。错号和失权不认领',t=>{
 for(const ticket of ['observed','carried'])for(const flag of ['missingDelivery','missingReport','wrongDomain','deny']){
  const {l,first}=start6(t,ticket,{[flag]:flag==='deny'?1:true})
  const belongs=flag.startsWith('missing')
  assert.equal(first.x.refusal,undefined)
  assert.equal(!!first.x.sources,belongs)
  const change=step(l,1,{ticket,shift:true,omitReviewer:true})
  if(belongs){
   rejects6(change)
   assert.equal(change.x.refusal.reason,'different-source')
   // If the first message had no report, the disputed issuer supplied
   // the first report. The original issuer must provide a different one.
   if(flag==='missingReport')rejects6(step(l,2,{ticket,correct:true}))
   const right=step(l,2,{ticket,correct:true,...flag==='missingReport'&&{fresh:'summary'}})
   assert.equal(right.result.waiting,1)
   assert.deepEqual(right.calls,[])
   record6(t,'partial-'+flag+'-'+ticket,{first,change,right})
  }else{
   assert.equal(change.result.waiting,1)
   record6(t,'unowned-'+flag+'-'+ticket,{first,change})
  }
 }
})

test('审核后缺项和在途增量回读，跨日不可撤声明跨用。普通路径同样保全',t=>{
 for(const ticket of ['observed','carried'])for(const copy of [false,true]){
  const {l,first}=start6(t,ticket,{gap:undefined})
  assert.equal(first.result.waiting,1)
  const late={ticket,extraOnly:true,gap:'passed',...copy&&{input:'new'}}
  const seen=step(l,1,late)
  rejects6(seen);assert.deepEqual(seen.x.audit,first.x.audit)
  const key=hash(first.x.operation+'supplement-key')
  assert.ok(seen.x.sources[key].reviewer)
  assert.equal(seen.x.reserved[key].startsWith('check/'),true)
  const missing=step(l,2,{nohost:true})
  const reset=step(l,3,{...next,ticket,alias:'supplement-key'})
  for(const v of [missing,reset]){
   rejects6(v);assert.deepEqual(v.x.audit,first.x.audit)
   assert.deepEqual(v.x.disputes[0],seen.x.disputes[0])
   assert.equal(v.x.sources[key].reviewer,seen.x.sources[key].reviewer)
  }
  record6(t,'post-gap-'+ticket+'-'+copy,{first,seen,missing,reset})
 }
 for(const ticket of ['observed','carried']){
  const {l,first}=start6(t,ticket,{lost:true})
  assert.equal(first.x.stage,'uncertain')
  const partial=step(l,1,{ticket,input:'new',gap:'passed'})
  rejects6(partial);assert.ok(partial.x.refusal)
  const flip=step(l,2,{...next,ticket,shift:true,correct:true})
  rejects6(flip);assert.deepEqual(flip.approvals,[])
  const restored=step(l,3,{ticket,input:'new',correct:true})
  assert.ok(restored.x.correction)
  const nextCycle=step(l,4,{...next,ticket})
  assert.deepEqual(nextCycle.calls,[2])
  const repeat=step(l,4,{...next,ticket})
  assert.deepEqual(repeat.calls,[])
  record6(t,'copy-gap-'+ticket,{first,partial,flip,restored,nextCycle,repeat})
 }
})
if(frozen5)test('策略5实件已核、已闭、错误锚、已派生和后日封印不能凭本地印记恢复',t=>{
 const anchors=new Set(),parents=new Set()
 for(const ticket of ['observed','carried'])for(const mode of ['verified','closed','anchor','derived','sealed']){
  const oldQ={ticket,input:'base',gap:'passed'}
  const swap={ticket,shift:true,omitReviewer:ticket==='observed'}
  const events=[[0,oldQ],[1,{...swap,correct:true},grantA]]
  if(mode!=='verified')events.push([2,{...swap,follow:mode!=='closed',
   ...['derived','sealed'].includes(mode)&&{input:'new'}}])
  if(mode==='sealed')events.push([3,{attempt:2,follow:false}])
  const {l,old,archive,decisions,outputs}=original4(t,events,frozen5)
  assert.equal(outputs[1].result.waiting,1)
  if(mode==='closed'||mode==='sealed')assert.equal(old.result.closed,1)
  if(mode==='anchor')assert.ok(old.x.recurrence)
  if(mode==='derived'||mode==='sealed'){
   assert.deepEqual(outputs[2].calls,[2]);assert.equal(old.attempt,2)
   anchors.add(old.x.history[0].recurrence.anchor)
   parents.add(old.x.parent)
  }
  const options={archive,decisions,...swap,correct:true,...next}
  const offline=step(l,4,{nohost:true})
  const cut=step(l,5,{...options,archive:archive.map(a=>a.slice(1))})
  const held=step(l,6,options)
  const again=step(l,7,{nohost:true})
  for(const v of [offline,cut,held,again])unchanged(old,v)
  assert.deepEqual(held.archives,[1]);assert.deepEqual(held.approvals,[])
  record6(t,'old5-'+ticket+'-'+mode,{first:outputs[0],accepted:outputs[1],action:outputs[2]??old,old,offline,cut,held,again})
 }
 assert.equal(anchors.size,2);assert.equal(parents.size,2)
})
if(frozen5)test('策略5在途原拒件和普通缺料按权威前链接续，已知主体不随重建丢失',t=>{
 for(const ticket of ['observed','carried'])for(const rejected of [true,false]){
  const flags={ticket,input:'base',gap:'passed',missingDelivery:!rejected}
  const {l,old,archive,decisions}=original4(t,[[0,flags]],frozen5)
  const offline=step(l,1,{nohost:true})
  const incomplete=step(l,2,{archive,decisions,incomplete:true})
  for(const v of [offline,incomplete])unchanged(old,v)
  const recovery=step(l,3,{ticket,archive,decisions,rejected,offline:true})
  rejects6(recovery)
  assert.equal(recovery.x.proofPolicy,6);assert.deepEqual(recovery.x.archive.original,old.x)
  const flip=step(l,4,{ticket,shift:true,correct:true})
  rejects6(flip);assert.deepEqual(flip.approvals,[])
  const good=step(l,5,{ticket,correct:true})
  assert.equal(good.result.waiting,1)
  const closed=step(l,6,{ticket,follow:false})
  assert.equal(closed.result.closed,1);assert.deepEqual(closed.calls,[])
  record6(t,'old5-pending-'+ticket+'-'+rejected,{old,offline,incomplete,recovery,flip,good,closed})
 }
})
if(frozen5)test('策略5合法补件和独立新证可重建，须核准原始返回与派生前链',t=>{
 for(const ticket of ['observed','carried'])for(const shift of [false,true]){
  const proof={ticket,shift,...shift&&{fresh:'all'}}
  const chain=[[0,{ticket,input:'base',gap:'passed'}],[1,{...proof,correct:true},grantA],[2,{...proof,...next}]]
  const {l,old,archive,decisions}=original4(t,chain,frozen5)
  assert.deepEqual(old.calls,[2])
  const missing=step(l,3,{archive,correct:true,shift})
  const gap=step(l,3,{archive,decisions:[[],[]],correct:true,shift})
  unchanged(old,missing);unchanged(old,gap)
  const good=step(l,4,{archive,decisions,shift,correct:true,attempt:2,follow:false})
  assert.deepEqual(good.archives,[1,2])
  assert.equal(good.result.closed,1);assert.deepEqual(good.calls,[])
  assert.deepEqual(good.x.history[0].archive.original,old.x.history[0])
  const restart=step(l,5,{nohost:true})
  assert.equal(restart.result.closed,1);assert.deepEqual(restart.calls,[])
  record6(t,'old5-valid-'+ticket+'-'+shift,{old,missing,gap,good,restart})
 }
})
