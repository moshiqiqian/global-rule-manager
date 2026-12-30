import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fixture} from '../support/fixture.mjs'
import {get,set,hash,day} from '../../scripts/engine/core.mjs'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
const script=rel=>process.env.KEEPER_PACKAGE?pathToFileURL(path.join(process.env.KEEPER_PACKAGE,'scripts',rel)).href:
 new URL('../../scripts/'+rel,import.meta.url).href
const {runDaily}=await import(script('daily-memory.mjs'))
const {scan}=await import(script('scan-conflicts.mjs'))
const {resumeNight,stageNight}=await import(script('automation/night-check.mjs'))
import {safeText,blankLedger} from '../../scripts/automation/bundle.mjs'
import {ledgerRows} from '../../scripts/automation/tasks.mjs'
import {nightGuide} from '../../scripts/automation/catalog.mjs'

const now=Date.now(),tomorrow=now+86400000
const ledger='state/night-check.json'
const stored=ctx=>Object.values(get(ctx,ledger).data.items)
function issue(kind,action='defect',name=kind){
 const evidence=hash('current-'+name)
 return {origin:hash('origin-'+name),platform:'codex',subject:hash('group'),kind,owner:hash('owner'),action,
  version:hash(name),evidence,analysis:{schema:1,intent:'night',source:evidence,facts:['当期读回不一致'],
   requirements:['按原号定位'],inferences:['应先核后处理'],unknowns:[],conflicts:[],evidence:['原始记录摘要']}}
}
function lab(t){
 const f=fixture(t),{ctx}=f
 set(ctx,'global/consolidation.json',{...get(ctx,'global/consolidation.json'),anchorDate:day()})
 let items=[],actions=[],receipts=new Map(),rollbacks=[]
 const host={
  delta(domain,cycle){return {domain,cycle,complete:true,items:items.map(x=>({domain,cycle,...x}))}},
  authorize(x,cycle){return {...x,cycle,current:true,actor:hash('actor'),originalOwner:x.owner,
   grant:hash('approval'),backup:hash('preserved'),reversible:true}},
  invokeOnce(x){
   actions.push(x)
   const {operation,owner,version}=x
   receipts.set(operation,{operation,owner,version,status:'recorded',receipt:hash('receipt-'+operation),delivered:true})
  },
  readBack(x,cycle){return {cycle,...receipts.get(x.operation)}},
  rollback(x){rollbacks.push(x)}
 }
 return {...f,host,actions,receipts,rollbacks,set:a=>items=a,
  resume:(at=now)=>resumeNight(ctx,'general',host,at)}
}
const fixed={repair:hash('patch'),selftest:hash('self'),independent:hash('peer'),reviewer:hash('paired'),
 paired:true,coverageComplete:true,passed:true}
test('初装清单沿用唯一零点和说明，未把示例当调度实绩',()=>{
 const text=blankLedger().toString()
 assert.ok(text.includes(nightGuide))
 const lines=text.split('\n').filter(l=>l.includes('| memory |'))
 assert.equal(lines.length,1);assert.match(lines[0],/00:00/)
 assert.equal(ledgerRows(text).groups.get('windows/memory').rows.length,1)
 assert.equal(safeText(Buffer.from(text)),text)
})
test('到期真实扫描与重入。发现仅写摘要，无身份待核；两域分开且不进入迁移资料',t=>{
 const f=lab(t),{ctx}=f
 f.put('codex','AGENTS.md','# 示例\n- @rule language zh\n- @rule language en\n')
 const out=runDaily(ctx,scan)
 assert.equal(out.outcome,'completed')
 assert.ok(out.night.general.pending>0)
 assert.ok(stored(ctx).some(r=>r.kind==='rule'&&r.reason==='identity'))
 const before=f.content(ledger)
 assert.doesNotMatch(before,/示例|language|AGENTS|unit-session/)
 assert.throws(()=>safeText(Buffer.from(before)))
 assert.equal(runDaily(ctx).reason,'already-completed')
 assert.equal(f.content(ledger),before)
 assert.equal(get(ctx,'state/quote/'+ledger,null),null)
 stageNight(ctx,'quote',{dirty:new Set(),entries:{},findings:[],gaps:['Q01'],limited:[]})
 assert.equal(resumeNight(ctx,'quote').pending,1)
 assert.equal(f.content(ledger),before)
})
test('独立问题沿原号去重。失联不重发，已送达不算自测或复验，次期复发重开保留前证',t=>{
 const l=lab(t), item=issue('unjustified-retest')
 l.set([item,item])
 const invoke=l.host.invokeOnce
 l.host.invokeOnce=x=>{invoke(x);throw Error('lost after commit')}
 const first=runDaily(l.ctx,scan,l.host)
 assert.equal(first.night.general.requested,1)
 assert.equal(l.actions.length,1)
 const operation=l.actions[0].operation,r=l.receipts.get(operation)
 const own=()=>stored(l.ctx).find(x=>x.origin===item.origin)
 assert.equal(own().reason,'receipt')
 l.set([]);l.host.invokeOnce=invoke
 assert.equal(runDaily(l.ctx,scan,l.host).reason,'already-completed')
 assert.equal(own().reason,'verification')
 Object.assign(r,fixed,{reviewer:item.owner})
 assert.ok(l.resume().failures)
 const tree='c'.repeat(40)
 Object.assign(r,fixed,{tree,followup:hash('next'),recurred:false,
  review:{id:own().id,version:own().version,tree,selftest:fixed.selftest,independent:fixed.independent,reviewer:fixed.reviewer,
   release:hash('release'),checks:[{id:hash('unchanged'),change:false,basis:'carried',evidence:hash('old'),independent:true,passed:true},
    {id:hash('changed'),change:true,basis:'carried',evidence:hash('new'),independent:true,passed:true,tree}]}})
 assert.ok(l.resume().failures)
 r.review.checks[1].basis='observed'
 assert.ok(l.resume().failures)
 const kept=r.review.checks[0]
 kept.prior={id:kept.id,subject:item.subject,version:item.version,reviewer:r.reviewer,tree:'b'.repeat(40),
  evidence:kept.evidence,receipt:hash('old-qa'),independent:true,passed:true}
 assert.equal(l.resume().waiting,0)
 assert.ok(own().refusal)
 l.host.confirmCorrection=(x,cycle,replacement)=>({
  current:true,approved:true,cycle,replacement,id:x.id,operation:x.operation,receipt:x.receipt,
  owner:x.owner,version:x.version,domain:x.domain,reviewer:r.reviewer,rejected:x.refusal.material,
  approval:hash('reviewed-correction')
 })
 // The first report credited the owner. Reusing its independent proof
 // or re-labelling the second item is not an independent review.
 assert.equal(l.resume().waiting,0)
 r.review.independent=r.independent=hash('new-peer')
 assert.equal(l.resume().waiting,0)
 r.review.checks[1].evidence=hash('new-observed')
 assert.equal(l.resume().waiting,1);assert.equal(own().state,'verified')
 assert.equal(l.resume(tomorrow).closed,1)
 l.set([item]);l.resume(tomorrow);assert.equal(l.actions.length,1)
 l.set([{...issue(item.kind,'defect','second'),origin:item.origin}])
 l.resume(tomorrow);assert.equal(l.actions.length,2)
 assert.equal(own().id,l.actions[0].id);assert.equal(own().attempt,2)
 assert.equal(own().history[0].operation,operation)
 assert.notEqual(l.actions[1].operation,operation)
})
test('授权维护核可回退与独立读回，部分失败隔离。失效、未知、错端与越域不动作',t=>{
 const l=lab(t),file=path.join(l.home,'isolated-index')
 fs.writeFileSync(file,'old')
 const undo=fs.readFileSync(file)
 const ambiguous=issue('duplicate');ambiguous.analysis.conflicts.push('疑似同源')
 l.set([issue('index','maintain'),issue('shared','maintain'),issue('reference','maintain'),
  issue('rule','maintain'),issue('serial'),ambiguous,{...issue('runtime'),domain:'quote'},
  {...issue('recurrence'),platform:'unknown'}])
 const permit=l.host.authorize,invoke=l.host.invokeOnce,back=l.host.rollback
 l.host.authorize=(x,c)=>({...permit(x,c),reversible:x.kind!=='reference'})
 l.host.invokeOnce=x=>{
  invoke(x)
  const r=l.receipts.get(x.operation)
  if(x.kind==='index'){
   fs.writeFileSync(file,'rebuilt')
   Object.assign(r,{applied:true,readable:true,readback:hash(fs.readFileSync(file))})
  }
  if(x.kind==='shared')Object.assign(r,{applied:false,canRollback:true,unchanged:true})
 }
 l.host.rollback=x=>{back(x);Object.assign(l.receipts.get(x.operation),{restored:true,rollback:x.rollback,restoredDigest:x.backup})}
 const report=l.resume()
 assert.deepEqual(l.actions.map(x=>x.kind),['index','shared','serial'])
 assert.equal(l.rollbacks.length,1);assert.equal(report.waiting,1)
 assert.equal(fs.readFileSync(file,'utf8'),'rebuilt')
 assert.equal(undo.toString(),'old')
 assert.ok(report.failures>=3)
 l.set([]);l.resume();assert.equal(l.rollbacks.length,1)
 assert.equal(stored(l.ctx).find(x=>x.kind==='shared').reason,'restored')
 assert.equal(l.actions.length,3)
})
test('同号矛盾、过期批次和跨身份不拼接。写入原号意图已落盘后异常不重派',t=>{
 const l=lab(t),task=issue('serial')
 l.set([task,{...task,owner:hash('changed')}])
 l.resume();assert.equal(l.actions.length,0)
 const other={...task,subject:hash('another')}
 l.set([{...other,cycle:day(-1)}]);l.resume();assert.equal(l.actions.length,0)
 l.set([other]);const rename=fs.renameSync
 let hit=0
 try{
  fs.renameSync=(src,dst)=>{
   rename(src,dst)
   if(dst.endsWith('night-check.json')&&!hit++){throw Error('EIO')}
  }
  assert.throws(()=>l.resume())
 }finally{fs.renameSync=rename}
 assert.equal(hit,1);assert.equal(l.actions.length,0)
 assert.equal(l.resume().requested,1);assert.equal(l.actions.length,0)
 const corrupt=get(l.ctx,ledger);corrupt.data.revision=0;set(l.ctx,ledger,corrupt)
 assert.throws(()=>l.resume());assert.equal(l.actions.length,0)
})

test('安装包独立进程重启。已请求未回执维持一号，撤权不能借旧身份读回或续派',t=>{
 const l=lab(t)
 l.set([issue('runtime')])
 l.host.invokeOnce=x=>{l.actions.push(x);throw Error('unknown')}
 assert.equal(l.resume().requested,1)
 const file=path.join(l.ctx.center,ledger)
 const load=()=>fs.readFileSync(file)
 const source=load()
 const code=`import {resumeNight} from ${JSON.stringify(script('automation/night-check.mjs'))}
 const host={delta:(domain,cycle)=>({complete:true,domain,cycle,items:[]}),
  authorize:()=>({current:false}),invokeOnce:()=>process.exit(45),readBack:()=>process.exit(46)}
 console.log(JSON.stringify(resumeNight({self:false,center:process.argv[1]},'general',host)))`
 const r=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',code,l.ctx.center],{
  cwd:l.home,encoding:'utf8',env:{...process.env,HOME:l.home,USERPROFILE:l.home,CODEX_HOME:l.ctx.codex}})
 assert.equal(r.status,0,r.stderr)
 const a=JSON.parse(r.stdout)
 assert.equal(a.failures,1);assert.equal(a.requested,1);assert.deepEqual(load(),source)
})
test('未获授权的运行失败只保留本域待办。次期共享回读不能用旧批准或变更后的原件冒充',t=>{
 const l=lab(t)
 const run=runDaily(l.ctx,()=>({busy:true}),l.host)
 assert.equal(run.night.general.pending,1)
 assert.equal(stored(l.ctx)[0].kind,'runtime')
 assert.equal(l.actions.length,0)
 const f=issue('shared','maintain')
 l.set([f])
 const invoke=l.host.invokeOnce
 l.host.invokeOnce=x=>{
  invoke(x)
  const r=l.receipts.get(x.operation)
  Object.assign(r,{applied:true,readable:true,readback:hash('current')})
 }
 const first=l.resume()
 assert.equal(first.waiting,1)
 const r=l.receipts.get(l.actions[0].operation)
 Object.assign(r,{recurred:true,followup:hash('new-scan')})
 l.set([]);l.resume(tomorrow)
 assert.equal(stored(l.ctx).find(x=>x.kind==='shared').reason,'recurrence')
 l.set([f]);l.resume(tomorrow);assert.equal(l.actions.length,1)
 const evidence=hash('fresh same version')
 l.set([{...f,resolves:f.evidence,evidence,analysis:{...f.analysis,source:evidence}}])
 l.resume(tomorrow)
 assert.equal(l.actions.length,2)
 assert.equal(l.actions[1].history[0].reason,'recurrence')
 assert.equal(l.actions[1].version,l.actions[0].version)
 assert.equal(l.actions[1].id,l.actions[0].id)
})

test('意图已存未调用，重启先查原操作。未知保留，只有独占明确未办才按同号继续',t=>{
 const l=lab(t),input=issue('runtime')
 l.set([input])
 const authorize=l.host.authorize
 let checks=0
 l.host.authorize=(x,c)=>({...authorize(x,c),current:++checks!==2})
 assert.equal(l.resume().requested,1)
 const [intent]=stored(l.ctx)
 assert.equal(intent.stage,'intent');assert.equal(l.actions.length,0)
 l.host.authorize=authorize;l.set([])
 assert.equal(l.resume().requested,1);assert.equal(l.actions.length,0)
 const read=l.host.readBack
 let flight=true
 l.host.readBack=(x,c)=>l.receipts.has(x.operation)?read(x,c):
  {operation:x.operation,version:x.version,cycle:c,owner:x.owner,receipt:hash('verified-absence'),
   status:'not-started',exclusive:true,noFlight:!flight,applied:false,delivered:false}
 l.resume();assert.equal(l.actions.length,0)
 flight=false;l.resume();l.resume()
 assert.deepEqual(l.actions.map(r=>r.operation),[intent.operation])
 assert.equal(stored(l.ctx)[0].stage,'observed')
})
test('局部清单与过期授权不处置，冲突核清后按新证恢复。同号前链完整',t=>{
 const l=lab(t),raw=issue('duplicate')
 l.set([raw])
 const delta=l.host.delta
 l.host.delta=(...args)=>({...delta(...args),complete:false})
 assert.equal(l.resume().failures,1);assert.equal(l.actions.length,0)
 l.host.delta=delta
 l.set([raw,{...raw,action:'review'}]);l.resume()
 const [held]=stored(l.ctx)
 assert.ok(held.conflict)
 const revised={...raw,evidence:hash('corrected')}
 revised.analysis={...raw.analysis,source:revised.evidence}
 l.set([revised]);l.resume();assert.equal(l.actions.length,0)
 l.set([{...revised,resolves:raw.evidence}]);l.resume()
 const [current]=stored(l.ctx)
 assert.equal(current.id,held.id);assert.equal(current.history[0].conflict,true)
 assert.equal(l.actions.length,1)
})
test('外改发生于调用前保留异文，失联回退须查回保全摘要，禁止重复回退',t=>{
 const l=lab(t)
 l.set([issue('index','maintain')])
 const action=l.host.invokeOnce
 l.host.invokeOnce=x=>{
  action(x)
  Object.assign(l.receipts.get(x.operation),{applied:false,canRollback:true,unchanged:true})
 }
 const bytes=Buffer.from('initial'),file=path.join(l.home,'projected')
 fs.writeFileSync(file,bytes)
 const saved=fs.readFileSync(file),backup=hash(saved),permit=l.host.authorize
 l.host.authorize=(x,c)=>({...permit(x,c),backup})
 l.host.rollback=x=>{
  l.rollbacks.push(x);fs.writeFileSync(file,saved)
  Object.assign(l.receipts.get(x.operation),{restored:true,restoredDigest:hash(fs.readFileSync(file)),rollback:x.rollback})
  throw Error('reply lost')
 }
 l.resume();l.set([]);l.resume()
 assert.equal(stored(l.ctx)[0].reason,'restored')
 assert.deepEqual(fs.readFileSync(file),bytes)
 assert.equal(l.actions.length,1);assert.equal(l.rollbacks.length,1)
 const fresh=lab(t),foreign=Buffer.from('preserve outside change'),original=fresh.host.authorize
 fresh.set([issue('rule')])
 fresh.host.authorize=(x,c)=>{
  if(x.stage==='uncertain')fs.writeFileSync(path.join(fresh.ctx.center,ledger),foreign)
  return original(x,c)
 }
 assert.throws(()=>fresh.resume())
 assert.equal(fresh.actions.length,0)
 assert.deepEqual(fs.readFileSync(path.join(fresh.ctx.center,ledger)),foreign)
})
test('实际收件检查拒绝改名私账，独立资料可保留。受管日程未到期不进适配器',async t=>{
 const l=lab(t)
 const {recoveryInput}=await import(script('transfer/recovery-input.mjs'))
 const {portableText}=await import(script('transfer/portable.mjs'))
 const dir=path.join(l.home,'transfer')
 l.set([issue('reference')]);l.resume()
 const privateData=Buffer.from(l.content(ledger))
 assert.throws(()=>safeText(privateData));assert.throws(()=>portableText(privateData))
 const data=path.join(dir,'外部资料')
 fs.mkdirSync(data,{recursive:true})
 fs.writeFileSync(path.join(data,'safe.md'),'通用模板')
 fs.writeFileSync(path.join(data,'notes.md'),privateData)
 const snap=recoveryInput(dir).snapshot.body
 assert.deepEqual(snap.materials.map(x=>x.file),['safe.md'])
 assert.ok(snap.skipped.length)
 set(l.ctx,'global/consolidation.json',{...get(l.ctx,'global/consolidation.json'),anchorDate:day(2)})
 let calls=0
 const out=runDaily(l.ctx,scan,{exclusive:()=>calls++})
 assert.equal(out.reason,'not-due');assert.equal(calls,0)
})

function resolveDefect(l,row){
 const r=l.receipts.get(row.operation),tree='a'.repeat(40)
 Object.assign(r,fixed,{tree,review:{tree,id:row.id,version:row.version,selftest:fixed.selftest,
  independent:fixed.independent,reviewer:fixed.reviewer,release:hash('release'),
  checks:[{id:hash('case'),evidence:hash('case-evidence'),change:true,tree,basis:'observed',passed:true}]}})
 return r
}
function gap(l,mode,program,at){
 if(mode==='direct')return
 const code=`import {resumeNight} from ${JSON.stringify(program)}
 const host={delta:(domain,cycle)=>({complete:true,domain,cycle,items:[]}),
  authorize:()=>process.exit(44),invokeOnce:()=>process.exit(45),readBack:()=>process.exit(46)}
 console.log(JSON.stringify(resumeNight({self:false,center:process.argv[1]},'general',${mode==='empty'?'host':'null'},${at})))`
 const r=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',code,l.ctx.center],{
  cwd:l.home,encoding:'utf8',env:{...process.env,HOME:l.home,USERPROFILE:l.home,CODEX_HOME:l.ctx.codex}})
 assert.equal(r.status,0,r.stderr)
 assert.equal(JSON.parse(r.stdout).pending,1)
}
for(const legacy of [false,true])test('复发持久依据跨空增量及无服务进程，补证一次 '+(legacy?'早期版实值与旧记录接续':'当前版'),{
 skip:legacy&&!process.env.KEEPER_EARLY_NIGHT?'需要已核早期模块':false
},async t=>{
 const url=legacy?pathToFileURL(path.join(process.env.KEEPER_EARLY_NIGHT,'scripts/automation/night-check.mjs')).href:script('automation/night-check.mjs')
 const original=await import(url)
 const input=issue('runtime')
 const newer={...issue('runtime','defect','new-version'),origin:input.origin}
 const starts=new Set()
 for(const mode of ['direct','empty','nohost']){
  const l=lab(t),runEarly=at=>original.resumeNight(l.ctx,'general',l.host,at)
  l.set([input]);runEarly(now)
  const prior=l.actions[0]
  const r=resolveDefect(l,prior)
  l.set([]);runEarly(now)
  Object.assign(r,{recurred:true,followup:hash('recurred')})
  runEarly(tomorrow)
  const before=l.content(ledger)
  starts.add(hash(before))
  gap(l,mode,url,tomorrow)
  const after=l.content(ledger)
  if(!legacy)assert.equal(after,before)
  assert.equal(stored(l.ctx)[0].attempt,1)
  l.set([newer])
  let early
  if(legacy){
   // Independently replay the frozen module on a disposable copy. Never repair the journal by editing it.
   const compare=lab(t)
   set(compare.ctx,ledger,after)
   compare.set([newer]);original.resumeNight(compare.ctx,'general',compare.host,tomorrow)
   early=compare.actions.length
   assert.equal(early,mode==='direct'?1:0)
   if(mode==='nohost'){
    r.followup=hash('unrelated');l.resume(tomorrow);assert.equal(l.actions.length,1)
    r.followup=hash('recurred')
   }
  }
  if(legacy){
   l.host.readHistory=(x,cycle)=>{
    const {followup,recurred,...base}=r
    return {cycle,domain:x.domain,id:x.id,operation:x.operation,owner:x.owner,version:x.version,
     receipt:x.receipt,source:hash('archived-original'),complete:true,original:true,
     records:[{...base,cycle:day(0,now)},{...r,cycle:day(0,tomorrow)}]}
   }
  }
  const allow=l.host.authorize
  l.host.authorize=(x,c)=>({...allow(x,c),current:false})
  l.resume(tomorrow)
  assert.equal(l.actions.length,1)
  assert.equal(stored(l.ctx)[0].attempt,1)
  l.host.authorize=allow
  const second=mode==='empty'?tomorrow+86400000:tomorrow
  l.resume(second);l.resume(second);l.set([]);l.resume(second)
  const [record]=stored(l.ctx)
  assert.equal(record.attempt,2);assert.equal(record.id,prior.id)
  assert.equal(record.history[0].operation,prior.operation)
  assert.equal(record.history[0].followup,r.followup)
  assert.equal(l.actions.length,2);assert.notEqual(record.operation,prior.operation)
  t.diagnostic(JSON.stringify({mode,legacy,early,start:hash(before),gap:hash(after),next:record.attempt,
   invoked:l.actions.length-1,retained:record.history.length,closed:record.state==='closed'}))
 }
 assert.equal(starts.size,1)
})
test('同周期回执不能确认复发，同号不同证据或来源未清绝不升次',t=>{
 const l=lab(t),item=issue('runtime')
 l.set([item]);l.resume()
 const r=resolveDefect(l,l.actions[0])
 Object.assign(r,{recurred:true,followup:hash('later')})
 assert.equal(l.resume().waiting,1)
 assert.equal(stored(l.ctx)[0].recurrence,undefined)
 l.set([]);l.resume(tomorrow)
 const n={...issue('runtime','defect','different'),origin:item.origin}
 l.set([n,{...n,subject:item.subject,owner:hash('other')}])
 l.resume(tomorrow);l.set([n]);l.resume(tomorrow)
 assert.equal(l.actions.length,1)
 assert.ok(stored(l.ctx)[0].conflict)
})
