// One authoritative journal for all roles. The adapter owns authentication,
// durable CAS, a unique boot id per writer lifetime and host transactions.
// Persist before consuming view.action, never dispatch from a saved view.
// On boot submit restart before work. A replay never emits another action.
export const helperLimits=Object.freeze({executionLimit:4,retentionLimit:4})
const check = (ok, reason = 'invalid input') => {
  if (!ok) throw new Error(reason)
}
function fields(obj, names) {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype &&
    Reflect.ownKeys(obj).length === names.length &&
    names.every(k => Object.getOwnPropertyDescriptor(obj, k)?.enumerable &&
      'value' in Object.getOwnPropertyDescriptor(obj, k)), 'invalid fields')
}
function id(s) {
  check(typeof s === 'string' && s.length <= 160 &&
    /^[\p{L}\p{N}_.:-]+$/u.test(s) && s === s.normalize('NFC'), 'invalid identifier')
}
function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  fields(a, Object.keys(b))
  return Object.keys(b).every(k => same(a[k], b[k]))
}
function request(r) {
  fields(r, ['task','duty','role','manager','priority','platform','host','project','workspace','instance'])
  for (const k of ['task','duty','manager','instance']) id(r[k])
  check(['开发','质检','杂活','调度','测试'].includes(r.role) &&
    ['normal','urgent'].includes(r.priority) &&
    ['orca','opencode','synthetic'].includes(r.platform) &&
    r.host === 'local' && r.project === '调度' &&
    typeof r.workspace === 'string' &&
    /^[a-zA-Z0-9_-]+::[A-Za-z]:\\(?:[^\\/:*?"<>|\x00-\x1f]+\\)*调度$/u.test(r.workspace) &&
    !r.workspace.split('\\').some(p => /[. ]$/.test(p)), 'invalid scope')
}
function subject(s) {
  fields(s, ['session','native','kind'])
  id(s.session)
  id(s.native)
  check(s.kind === 'temporary', 'protected target')
}
const requirements = {
  request: ['independent','boundary','available'],
  create: ['absent','settled','boundary'],
  uncertain: [],
  found: ['unique','owned','original','leaf'],
  absent: ['settled','neverCreated','receiptChecked'],
  start: ['unique','owned','original','briefed','trained','registered','boundary'],
  finish: ['unique','owned','original','returned','evidence','accepted','dependenciesClear','idle'],
  remove: ['unique','owned','original','leaf','birthLocked','exclusive','singleDelete',
    'readBack','protectedSafe','idle','dependenciesClear','receiptChecked'],
  retained: ['unique','owned','original','receiptChecked','settled'],
  deleted: ['receiptChecked','deletedReceipt','original','uniqueAbsence','settled'],
  cancel: ['settled','absent'],
  restart: ['coordinator']
}
function validate(e) {
  check(e && Object.hasOwn(requirements, e.type) && typeof e.type === 'string')
  const extra = e.type === 'request' ? ['request'] : e.type === 'found' ? ['subject'] : []
  fields(e, e.type === 'restart' ? ['type','key'] : ['type','key','op',...extra])
  id(e.key)
  if (e.type !== 'restart') id(e.op)
  if (e.type === 'request') request(e.request)
  if (e.type === 'found') subject(e.subject)
}
const occupied = row => !['queued','cancelled','closed'].includes(row.phase)
function promote(rows) {
  const active = rows.filter(occupied)
  while (active.length < 4) {
    const preferDev = active.filter(r => r.request.role === '开发').length < 2
    const score = r => (r.request.priority === 'urgent' ? 2 : 0) +
      Number(preferDev && r.request.role === '开发')
    const next = rows.filter(r => r.phase === 'queued').sort((a,b) => score(b)-score(a))[0]
    if (!next) break
    next.phase = 'reserved'
    active.push(next)
  }
}
function advance(rows, e, permitted) {
  const r = rows.find(x => x.op === e.op)
  const phase = (...allowed) => check(r && allowed.includes(r.phase), 'invalid phase')
  const pending = () => check(r?.phase === 'closed' && r.cleanup === 'pending', 'not pending')
  let action = null
  const command = kind => ({kind, op:r.op, key:e.key, request:r.request, subject:r.subject})
  switch (e.type) {
    case 'restart':
      for (const x of rows) {
        if (occupied(x)) x.phase = 'unknown'
        if (x.cleanup === 'deleting') x.cleanup = 'verify'
      }
      break
    case 'request': {
      const q = e.request
      if (r) {
        check(same(q, r.request), 'operation conflict')
        break
      }
      check(!rows.some(x => x.request.task === q.task && x.request.duty === q.duty &&
        x.phase !== 'cancelled'), 'duplicate duty')
      check(!rows.some(x => x.subject?.session === q.manager || x.subject?.native === q.manager),
        'recursive manager')
      rows.push({op:e.op,request:q,phase:'queued',subject:null,cleanup:null,attempt:null})
      break
    }
    case 'cancel':
      phase('queued','reserved')
      r.phase = 'cancelled'
      break
    case 'create':
      phase('reserved')
      r.phase = 'creating'
      r.attempt = e.key
      action = command('create')
      break
    case 'uncertain':
      if (r?.cleanup === 'deleting' || r?.cleanup === 'verify') r.cleanup = 'verify'
      else {
        phase('reserved','creating','unknown','ready','running')
        r.phase = 'unknown'
      }
      break
    case 'absent':
      phase('unknown','creating')
      check(!r.subject, 'known identity')
      r.attempt = null
      r.phase = 'reserved'
      break
    case 'found': {
      phase('creating','unknown')
      check(r.attempt !== null, 'no outstanding creation')
      const s = e.subject
      check(!r.subject || same(s, r.subject), 'identity conflict')
      check(!rows.some(x => [s.session,s.native].includes(x.request.manager) ||
        (x !== r && x.subject && [x.subject.session,x.subject.native].some(
          v => v === s.session || v === s.native))), 'protected or duplicate identity')
      r.subject = s
      r.phase = 'ready'
      break
    }
    case 'start':
      phase('ready')
      r.phase = 'running'
      break
    case 'finish':
      phase('running')
      r.phase = 'closed'
      r.cleanup = 'pending'
      break
    case 'remove':
      pending()
      // No verified single-target primitive on either deployed host.
      if (permitted) {
        check(r.request.platform === 'synthetic', 'unsupported host')
        r.cleanup = 'deleting'
        r.attempt = e.key
        action = command('delete')
      }
      break
    case 'retained':
    case 'deleted':
      check(['deleting','verify'].includes(r?.cleanup), 'no delete to verify')
      r.cleanup = e.type === 'deleted' ? 'deleted' : 'pending'
      break
  }
  promote(rows)
  return action
}


// The original journal lacks a second limit and does not prove native deletion.
// Replay it read-only. Never execute old actions, even when the old cleanup flag said deleted.
function adopt(rows) {
  for (const [i,r] of rows.entries()) {
    r.legacy = true
    r.profile = null
    r.order = i
    if (['queued','cancelled'].includes(r.phase)) continue
    r.busy = r.phase === 'running' || r.phase === 'unknown'
    r.phase = 'unknown'
    r.cleanup = 'verify'
  }
}
const retained = r => !['queued','cancelled','released','transferred'].includes(r.phase)
const running = r => r.phase === 'running' || r.busy === true
const phases = rows => ({
  used:rows.filter(running).length, retained:rows.filter(retained).length,
  queued:rows.filter(r=>r.phase==='queued').length
})
function profile(p) {
  fields(p,['origin','manager','class','access','isolation','mode'])
  for (const v of Object.values(p)) id(v)
  check(['执行','验证'].includes(p.mode), 'invalid mode')
}
function matches(x,y) {
  return x.profile && y.profile && same(x.profile,y.profile) &&
    ['manager','host','task','platform','role','project','workspace','instance'].every(k=>x.request[k]===y.request[k])
}
const idle = r=> r.phase==='idle' && !r.cleanup
const matchFor = (rows,r)=> rows.find(x=>idle(x)&&matches(x,r))
function nextQueue(rows){
  const prefer=rows.filter(x=>retained(x)&&x.request.role==='开发').length<2
  const rank=x=>(x.request.priority==='urgent'?2:0)+Number(prefer&&x.request.role==='开发')
  return rows.filter(x=>x.phase==='queued').sort((a,b)=>rank(b)-rank(a)||a.order-b.order)
}
// A claim belongs to one request and one existing operation. The same idle
// session cannot satisfy two requests. Keep the oldest *unclaimed* seat
// available to pressure relief when multiple equivalent sessions exist.
function claims(rows) {
  const available=rows.filter(x=>idle(x)&&x.subject).sort(sortIdle).reverse()
  const result=new Map()
  for(const need of [...nextQueue(rows),...rows.filter(x=>x.phase==='reserved')]){
    if(need.legacy)continue
    const i=available.findIndex(x=>matches(x,need))
    if(i!==-1)result.set(need.op,available.splice(i,1)[0].op)
  }
  return result
}
function allocate(rows) {
  while (phases(rows).retained<helperLimits.retentionLimit) {
    const next=nextQueue(rows).find(x=>!x.legacy&&!matchFor(rows,x))
    if (!next) break
    next.phase='reserved'
  }
}
const partition=(r,task,origin)=>r.request.task===task&&r.profile?.origin===origin
const orderKey=(task,origin)=>JSON.stringify([task,origin])
const blocking=x=>!['cancelled','idle','released','transferred'].includes(x.phase)
const sortIdle=(a,b)=>a.idleAt-b.idleAt||a.order-b.order
function currentDemand(rows) {
  if (phases(rows).retained!==helperLimits.retentionLimit) return null
  return nextQueue(rows).find(r=>!r.legacy&&!matchFor(rows,r))??null
}
function candidates(rows,task,origin) {
  return rows.filter(x=>partition(x,task,origin)&&idle(x)&&x.subject).sort(sortIdle)
}
// A missing observation cannot silently remove an older idle seat from consideration.
function possible(rows,task,origin,inventory) {
  const all=candidates(rows,task,origin)
  const protectedOps=new Set(claims(rows).values())
  check(Array.isArray(inventory)&&inventory.length===all.length,'incomplete cleanup inventory')
  return all.filter((r,i)=>{
    const x=inventory[i]
    fields(x,['op','subject','accepted','delivered','idle','clear','leaf','safe'])
    check(x.op===r.op&&same(x.subject,r.subject),'cleanup inventory identity')
    const values=[x.accepted,x.delivered,x.idle,x.clear,x.leaf,x.safe]
    check(values.every(v=>typeof v==='boolean'),'invalid cleanup evidence')
    return values.every(Boolean)&&!protectedOps.has(r.op)
  })
}
// The trigger, not a successful inventory, establishes the recovery boundary.
// Rebuild even journals that ended immediately after settle / request.
function reviews({rows,orders}) {
  const demand=currentDemand(rows)
  const protectedOps=new Set(claims(rows).values())
  const waiting=demand&&!rows.some(x=>x.demand===demand.op&&retained(x)&&x.cleanup)
  const result=[]
  for(const x of rows){
    if(!retained(x))continue
    const closed=x.profile&&orders.has(orderKey(x.request.task,x.profile.origin))
    const pressure=waiting&&partition(x,demand.request.task,demand.profile.origin)&&!protectedOps.has(x.op)
    if(!x.cleanup&&!(idle(x)&&(closed||pressure)))continue
    result.push({op:x.op,subject:x.subject,task:x.request.task,origin:x.profile?.origin,
      demand:closed?null:x.demand??demand?.op??null,cleanup:x.cleanup??'review',
      stage:x.legacy?'legacy':x.cleanup==='deleting'||x.cleanup==='verify'?'receipt-required':'not-called'})
  }
  return result
}
// Re-project the queue with the *proposed* handoff objects put back. Old
// eligibility is never a continuing authorisation, even for the same order.
export function noticeRows(rows,task,origin) {
  return rows.map(x=>partition(x,task,origin)&&x.cleanup==='pending'?{...x,cleanup:null}:x)
}
function handoffOptions(pool,e,inventory){
  if(!inventory)return []
  const rows=noticeRows(pool.rows,e.task,e.origin)
  const options=possible(rows,e.task,e.origin,inventory)
  const pending=x=>x.eligible&&pool.rows.some(y=>y.op===x.op&&y.cleanup==='pending')
  if(pool.orders.has(orderKey(e.task,e.origin)))return options.filter(pending)
  const next=currentDemand(rows)
  return options.slice(0,1).filter(x=>pending(x)&&next&&x.demand===next.op&&!matchFor(rows,next))
}
function apply4(pool,e,decision) {
  const {rows,orders,notices}=pool
  const {permitted,profile:scope,inventory}=decision
  const r=rows.find(x=>x.op===e.op)
  const phase=(...values)=>check(r&&values.includes(r.phase),'invalid phase')
  const command=kind=>({kind,op:r.op,key:e.key,request:r.request,subject:r.subject})
  let action=null
  if(e.type==='restart'){
    for(const x of rows){
      if(['creating','ready','reserved','running'].includes(x.phase)){
        x.busy=running(x)
        x.phase='unknown'
      }
      if(x.cleanup==='deleting')x.cleanup='verify'
    }
  } else if(e.type==='request'){
    const q=e.request
    check(!orders.has(orderKey(q.task,scope.origin)),'closed order')
    if(r)check(same(q,r.request)&&same(scope,r.profile),'operation conflict')
    else{
      check(!rows.some(x=>x.request.task===q.task&&x.request.duty===q.duty&&
        (x.legacy||x.profile?.origin===scope.origin)&&x.phase!=='cancelled'),'duplicate duty')
      check(!rows.some(x=>x.subject?.session===q.manager||x.subject?.native===q.manager),'recursive manager')
      rows.push({op:e.op,request:q,profile:scope,phase:'queued',subject:null,cleanup:null,attempt:null,order:pool.index})
    }
  } else if(e.type==='settle'||e.type==='notice'){
    const ref=orderKey(e.task,e.origin)
    const set=rows.filter(x=>partition(x,e.task,e.origin))
    check(set.length&&!rows.some(x=>x.legacy&&retained(x)&&x.request.task===e.task),'unresolved project')
    if(e.type==='settle'){
      check(!orders.has(ref)&&!set.some(blocking),'project still active')
      orders.add(ref)
    }else{
      const p=currentDemand(rows)
      const open=new Set(reviews(pool).filter(x=>x.task===e.task&&x.origin===e.origin).map(x=>x.op))
      check(!notices.has(ref)&&open.size&&
        (orders.has(ref)||p&&partition(p,e.task,e.origin)),'no outstanding handoff')
      notices.add(ref)
      const list=xs=>xs.map(x=>({op:x.op,workspace:x.request.workspace,instance:x.request.instance,
        subject:x.subject,stage:x.phase,cleanup:x.cleanup??'review',retentionHeld:retained(x)}))
      action={kind:'handoff',task:e.task,origin:e.origin,key:e.key,
        eligible:list(handoffOptions(pool,e,inventory).map(x=>set.find(y=>y.op===x.op))),
        deleted:list(set.filter(x=>x.phase==='released')),
        pending:list(set.filter(x=>open.has(x.op)))}
    }
  }else{
    check(r,'invalid phase')
    if(r.legacy){
      check(r.phase==='unknown'&&(
        (e.type==='reconcile'&&r.subject)||(e.type==='absent'&&!r.subject)
      ),'legacy requires independent reconciliation')
      r.profile=scope
      r.legacy=false
      r.busy=false;r.cleanup=null
      if(r.subject){r.phase='idle';r.idleAt=pool.index}
      else{r.phase='reserved';r.attempt=null}
    }else{
      check(same(scope,r.profile),'current scope changed')
      switch(e.type){
        case 'cancel':
          phase('reserved','queued');r.phase='cancelled';break
        case 'reuse': {
          phase('queued','reserved')
          const old=rows.find(x=>x.op===e.from)
          check(old&&idle(old)&&old.subject&&matches(old,r)&&
            claims(rows).get(r.op)===old.op,
            'reuse scope, priority or identity conflict')
          check(same(e.subject,old.subject),'reuse identity conflict')
          old.phase='transferred'
          r.subject=old.subject;r.reusedFrom=old.op;r.phase='ready';r.attempt=e.key
          break
        }
        case 'create':
          phase('reserved')
          check(!matchFor(rows,r)&&phases(rows).retained<=helperLimits.retentionLimit,'reuse required or retention limit')
          r.phase='creating';r.attempt=e.key;action=command('create')
          break
        case 'absent':
          phase('unknown','creating')
          check(!r.subject,'known identity')
          r.attempt=null;r.phase='reserved';r.busy=false
          break
        case 'found': {
          phase('creating','unknown')
          check(r.attempt!==null,'no outstanding creation')
          const s=e.subject
          check(!r.subject||same(s,r.subject),'identity conflict')
          check(!rows.some(x=>[s.session,s.native].includes(x.request.manager)||
            x!==r&&x.phase!=='transferred'&&x.subject&&[x.subject.session,x.subject.native].some(
              v=>v===s.session||v===s.native)),'protected or duplicate identity')
          r.subject=s;r.phase='ready';r.busy=false
          break
        }
        case 'start':
          phase('ready')
          check(phases(rows).used<helperLimits.executionLimit&&phases(rows).retained<=helperLimits.retentionLimit,'capacity exhausted')
          r.phase='running'
          break
        case 'finish':
          phase('running')
          r.phase='idle';r.idleAt=pool.index;r.cleanup=null;r.busy=false
          break
        case 'remove': {
          phase('idle')
          check(!r.cleanup,'verify pending deletion first')
          const {task}=r.request,{origin}=r.profile
          const settled=orders.has(orderKey(task,origin)),demand=currentDemand(rows)
          check(settled?!e.demand:demand&&demand.op===e.demand&&partition(demand,task,origin),'no cleanup trigger')
          check(settled||!rows.some(x=>x!==r&&x.demand===e.demand&&x.cleanup&&retained(x)),'demand has unresolved cleanup')
          r.demand=e.demand
          const options=possible(rows,task,origin,inventory)
          check(settled||options[0]===r,'not oldest eligible')
          // Eligibility for a handoff also requires all non-transport checks.
          r.eligible=options.includes(r)&&decision.qualified===true
          if(permitted){
            check(r.eligible&&r.request.platform==='synthetic','unsupported or protected target')
            r.cleanup='deleting';r.attempt=e.key;action=command('delete')
          }else r.cleanup='pending'
          break
        }
        case 'withheld':
          check(r.cleanup==='deleting'&&r.attempt===e.intent,'stale withheld intent')
          r.cleanup='pending';r.eligible=false
          break
        case 'uncertain':
          if(['deleting','verify'].includes(r.cleanup))r.cleanup='verify'
          else{
            phase('reserved','creating','unknown','ready','running')
            r.busy=running(r);r.phase='unknown'
          }
          break
        case 'deleted':case 'retained':
          phase('idle')
          check(e.type==='retained'&&r.cleanup==='pending'||
            ['deleting','verify'].includes(r.cleanup)&&r.request.platform==='synthetic','no delete to verify')
          if(e.type==='deleted'){r.phase='released';r.cleanup='deleted'}
          else r.cleanup=null
          break
        default:throw Error('unsupported transition')
      }
    }
  }
  allocate(rows)
  return action
}
Object.assign(requirements,{
  reuse:['unique','owned','original','scope','isolation','idle','dependenciesClear','priority','noFlight'],
  settle:['coordinator','order','accepted','delivered','evidence','preserved','dependenciesClear','idle'],
  reconcile:['unique','owned','original','accepted','delivered','evidence','idle','dependenciesClear','receiptChecked'],
  notice:['coordinator','original','noSafeInterface']
})
requirements.request.push('demand','candidatesChecked')
requirements.create.push('noMatch','demand')
requirements.start.push('restated','incremental')
requirements.remove.push('evidence','returned','accepted','demandChecked')
const control=t=>['restart','settle','notice'].includes(t)
function check4(e){
  if(e?.type==='reuse'){
    fields(e,['type','key','op','from','subject']);id(e.from);subject(e.subject)
  }else if(e?.type==='remove'){
    fields(e,['type','key','op','demand'])
    if(e.demand!==null)id(e.demand)
  }else if(e?.type==='settle'||e?.type==='notice'){
    fields(e,['type','key','task','origin']);id(e.task);id(e.origin)
  }else return validate(e)
  id(e.key)
  if(!control(e.type))id(e.op)
}

function restore(state){
  const pool={rows:[],orders:new Set(),notices:new Set(),keys:new Map(),boots:new Set(),boot:null,index:0}
  const {rows,keys,boots}=pool
  if(state===null)return pool
  fields(state,['version','journal'])
  check([1,2].includes(state.version)&&Array.isArray(state.journal)&&state.journal.length>0&&
    Reflect.ownKeys(state.journal).length===state.journal.length+1,'invalid journal')
  let legacy=true
  for(let i=0;i<state.journal.length;i++){
    const entry=Object.getOwnPropertyDescriptor(state.journal,i)?.value
    const current=entry?.policy===2
    check(current?state.version===2:legacy,'journal policy rollback')
    if(current&&legacy){adopt(rows);legacy=false}
    const qualified=Object.hasOwn(entry,'qualified')
    if(qualified)check(current&&entry.event.type==='remove'&&typeof entry.qualified==='boolean')
    fields(entry,current?['policy','event','boot','profile','inventory','permitted',...(qualified?['qualified']:[])]:['event','boot','permitted'])
    const {event:e,boot:b,permitted}=entry
    if(current){
      if(e.type==='withheld'){
        // Only the lock owner can seal this local outcome immediately after
        // the intent, before the host invocation boundary. Never client input.
        fields(e,['type','key','op','intent']);id(e.key)
        const prev=state.journal[i-1]
        check(prev?.permitted&&prev.event.type==='remove'&&e.op===prev.event.op&&
          e.intent===prev.event.key&&entry.inventory===null&&same(entry.profile,prev.profile),'invalid withheld intent')
      }else check4(e)
      if(control(e.type))check(entry.profile===null)
      else profile(entry.profile)
    }else validate(e)
    id(b)
    check(!keys.has(e.key)&&typeof permitted==='boolean'&&(!permitted||e.type==='remove'),'invalid journal')
    if(e.type==='restart')check(!boots.has(b),'boot reused')
    else check(pool.boot?b===pool.boot:e.type==='request','boot mismatch')
    pool.boot=b
    boots.add(b)
    keys.set(e.key,entry)
    pool.index=i
    if(current)apply4(pool,e,entry)
    else advance(rows,e,permitted)
  }
  check(legacy===(state.version===1),'wrong journal version')
  if(legacy)adopt(rows)
  pool.index=keys.size
  return pool
}

function viewOf(pool) {
  const {rows,orders,notices,boot,keys}=pool
  return structuredClone({rows:rows.map(({eligible,...row})=>row),boot,revision:keys.size,...phases(rows),reviews:reviews(pool),
    assignments:[...claims(rows)].map(([op,from])=>({op,from})),
    reuse:rows.filter(x=>['queued','reserved'].includes(x.phase)&&matchFor(rows,x)).map(x=>x.op),
    orders:[...orders],notices:[...notices],demand:currentDemand(rows)?.op??null})
}
export const poolRows=state=>viewOf(restore(state))
export const idleTargets=candidates
export const eligibleTargets=possible

export function reducePool(previous,event,proof) {
  check4(event)
  const pool=restore(previous)
  const {rows,keys,boots,boot}=pool
  const e=event,p=proof
  fields(p,['boot','revision','actor','authorized','main','locked','event','request','subject','attempt','flags','profile','inventory'])
  id(p.boot);id(p.actor)
  check(p.authorized===true&&p.main===true&&p.locked===true&&
    p.revision===keys.size&&same(p.event,e),'unauthorized or stale')
  const replay=keys.get(e.key)
  check(!replay||same(e,replay.event),'conflicting replay')
  if(e.type==='restart'&&!replay)check(!boots.has(p.boot),'boot reused')
  else check(!boot||p.boot===boot,'restart required')
  const row=rows.find(x=>x.op===e.op),q=e.request??row?.request??null
  if(control(e.type))check(p.profile===null)
  else{
    profile(p.profile)
    check(q&&p.actor===q.manager&&(!row?.profile||same(row.profile,p.profile)),'wrong manager or scope')
  }
  check(same(p.request,q)&&same(p.subject,e.subject??row?.subject??null)&&
    p.attempt===(row?.attempt??null),'wrong target or attempt')
  const needed=requirements[e.type]
  fields(p.flags,needed)
  check(needed.every(k=>typeof p.flags[k]==='boolean'),'invalid evidence')
  const complete=needed.every(k=>p.flags[k])
  check(complete||e.type==='remove','missing evidence')
  check(e.type==='remove'?Array.isArray(p.inventory):p.inventory===null||
    e.type==='notice'&&Array.isArray(p.inventory),'invalid inventory')
  const journal=previous?.journal.slice()??[]
  let action=null
  if(!replay){
    const permitted=e.type==='remove'&&complete&&q.platform==='synthetic'&&
      possible(rows,q.task,p.profile.origin,p.inventory).includes(row)
    const entry={policy:2,event:e,boot:p.boot,profile:p.profile,inventory:p.inventory,permitted}
    if(e.type==='remove')entry.qualified=needed.every(k=>['singleDelete','readBack'].includes(k)||p.flags[k])
    action=apply4(pool,e,entry)
    journal.push(entry);keys.set(e.key,entry);pool.boot=p.boot
  }
  return {state:structuredClone({version:2,journal}),view:{...viewOf(pool),replay:Boolean(replay),action:structuredClone(action)}}
}
