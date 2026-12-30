import test from 'node:test'
import assert from 'node:assert/strict'
import {reducePool,poolRows,idleTargets} from '../../scripts/transfer/helper-pool.mjs'

const flags = {
  request:'independent boundary available demand candidatesChecked', create:'absent settled boundary noMatch demand',
  found:'unique owned original leaf', absent:'settled neverCreated receiptChecked',
  start:'unique owned original briefed trained registered boundary incremental restated',
  finish:'unique owned original returned evidence accepted dependenciesClear idle',
  remove:'unique owned original leaf birthLocked exclusive singleDelete readBack protectedSafe idle dependenciesClear receiptChecked evidence returned accepted demandChecked',
  retained:'unique owned original receiptChecked settled',
  deleted:'receiptChecked deletedReceipt original uniqueAbsence settled',
  cancel:'settled absent', restart:'coordinator', uncertain:'',
  reuse:'unique owned original scope isolation idle dependenciesClear priority noFlight',
  reconcile:'unique owned original accepted delivered evidence idle dependenciesClear receiptChecked',
  settle:'coordinator order accepted delivered evidence preserved dependenciesClear idle',
  notice:'coordinator original noSafeInterface'
}
const subject = op => ({session:'s-'+op,native:'n-'+op,kind:'temporary'})
const request = (op,opts={}) => ({task:'job',duty:op,manager:'boss',role:'开发',
  priority:'normal',platform:'synthetic',host:'local',project:'调度',
  workspace:'local1::E:\\fixture\\调度',instance:'inst',...opts})
function fixture() {
  let state = null, view = {revision:0,rows:[]}, serial = 0, boot = 'boot1'
  const row = op => view.rows.find(x => x.op === op)
  function prepare(type,op='a',options={}) {
    const event = {type,key:options.key ?? 'k'+(++serial)}
    if (!['restart','settle','notice'].includes(type)) event.op = op
    if(['settle','notice'].includes(type))Object.assign(event,{task:'job',origin:'origin'})
    if(type==='reuse')Object.assign(event,{from:options.from,subject:options.subject??subject(options.from)})
    if(type==='remove')event.demand=options.demand??null
    if (type === 'request') event.request = request(op,options.request)
    if (type === 'found') event.subject = options.subject ?? subject(op)
    const old = row(event.op)
    const q = event.request ?? old?.request ?? null
    const proof = structuredClone({boot,revision:view.revision,actor:q?.manager ?? 'dispatcher',
      authorized:true,main:true,locked:true,event,request:q,
      profile:q?(old?.profile??{origin:'origin',manager:'stable',class:options.job??op,access:'area',isolation:'current',mode:'执行'}):null,
      inventory:type==='remove'?idleTargets(view.rows,'job','origin').map(x=>({op:x.op,subject:x.subject,
        accepted:true,delivered:true,idle:true,clear:true,leaf:x.op!==options.child,safe:true})):null,
      subject:event.subject ?? old?.subject ?? null,
      attempt:old?.attempt ?? null,flags:Object.fromEntries(flags[type].split(' ').filter(Boolean)
        .map(k => [k,k !== options.deny])),...options.proof})
    return [event,proof]
  }
  function apply(...args) {
    const snapshot = structuredClone([state,...args])
    try {
      const result = reducePool(state,...args)
      assert.deepEqual([state,...args],snapshot)
      state = result.state
      view = result.view
      return view
    } catch (error) {
      assert.deepEqual([state,...args],snapshot)
      throw error
    }
  }
  const run = (...args) => apply(...prepare(...args))
  function running(op='a',opts={}) {
    run('request',op,{request:opts})
    run('create',op)
    run('found',op)
    run('start',op)
  }
  return {prepare,apply,run,row,running,get state(){return state},
    reboot(){state=JSON.parse(JSON.stringify(state));boot='boot2'}}
}
test('one pool, single-sided helpers, urgent then flexible development preference',()=>{
  const {run,row} = fixture()
  for (const role of ['测试','调度','杂活','质检']) run('request',role,{request:{role}})
  for (const op of ['first','a','b','urgent']) {
    const request = op === 'first' ? {role:'测试'} : op === 'urgent' ? {role:'杂活',priority:'urgent'} : {}
    assert.equal(run('request',op,{request}).retained,4)
    assert.equal(row(op).phase,'queued')
  }
  assert.throws(()=>run('create','urgent'))
  for (const [old,next] of [['测试','urgent'],['调度','a'],['杂活','b'],['质检','first']]) {
    assert.equal(run('cancel',old).retained,4)
    assert.equal(row(next).phase,'reserved')
  }
})
test('operation, duty, replay and stale concurrent writers',()=>{
  const {run,prepare,apply} = fixture()
  const stale = prepare('request','b')
  run('request')
  assert.throws(()=>apply(...stale),/stale/)
  assert.equal(run('request').retained,1)
  assert.throws(()=>run('request','a',{request:{manager:'other'}}))
  assert.throws(()=>run('request','b',{request:{duty:'a',role:'测试'}}))
  const v = run('create','a',{key:'make'})
  assert.equal(v.action.kind,'create')
  assert.equal(v.retained,1)
  assert.equal(run('create','a',{key:'make'}).action,null)
  assert.throws(()=>run('uncertain','a',{key:'make'}))
  assert.throws(()=>run('create'))
})
test('strict scope, exact event and trusted authorization',()=>{
  const {run,prepare,apply} = fixture()
  for (const proof of [{main:false},{locked:false},{actor:'other'},{authorized:false},{authorized:1}])
    assert.throws(()=>run('request','a',{proof}))
  for (const request of [{host:'remote'},{project:'开发'},{instance:''},{role:'主管'},
    {workspace:'other'},{extra:'x'},{platform:'unknown'}])
    assert.throws(()=>run('request','a',{request}))
  const args = prepare('request')
  args[0].request.instance = 'changed'
  assert.throws(()=>apply(...args))
  run('request')
  assert.throws(()=>run('create','a',{deny:'absent'}))
  assert.throws(()=>run('create','a',{proof:{request:request('a',{instance:'wrong'})}}))
})
test('identity, training, no recursion or fixed position',()=>{
  const {run,running} = fixture()
  running()
  assert.throws(()=>run('request','b',{request:{manager:'s-a'}}))
  run('request','b')
  run('create','b')
  for (const bad of [{session:'boss'},{native:'n-a'},{session:'s-a'},{kind:'fixed'}])
    assert.throws(()=>run('found','b',{subject:{...subject('b'),...bad}}))
  run('found','b')
  for (const deny of ['briefed','trained','registered']) assert.throws(()=>run('start','b',{deny}))
  assert.throws(()=>run('start','b',{proof:{subject:subject('a')}}))
})
test('unknown holds slot, reboot fences old writer, probe before retry',()=>{
  const f = fixture(), {run,row} = f
  f.running()
  run('request','b')
  run('create','b',{key:'original'})
  run('uncertain','b')
  for (const op of ['c','d','e']) run('request',op)
  f.reboot()
  assert.throws(()=>run('finish'),/restart/)
  assert.equal(run('restart').retained,4)
  assert.equal(row('e').phase,'queued')
  assert.throws(()=>run('create','b'))
  assert.throws(()=>run('cancel','c'))
  assert.throws(()=>run('found','c'),/no outstanding creation/)
  assert.throws(()=>run('absent','b',{deny:'settled'}))
  assert.throws(()=>run('absent','a'))
  assert.throws(()=>run('found','a',{subject:subject('other')}))
  run('found')
  run('start')
  run('absent','b')
  run('uncertain','b')
  assert.throws(()=>run('found','b'),/no outstanding creation/)
  run('absent','b')
  assert.equal(run('create','b').action.op,'b')
  assert.throws(()=>run('found','b',{proof:{attempt:'original'}}))
  run('found','b')
  assert.equal(run('start','b').retained,4)
})
test('journal rejects malformed state and view mutations cannot alter persisted identity',()=>{
  const f = fixture()
  f.run('request')
  const v = f.run('create')
  v.action.request.instance = 'altered'
  assert.equal(f.state.journal[0].event.request.instance,'inst')
  const args = f.prepare('found')
  for (const mutate of [
    s => { s.version = 0 },
    s => { s.journal[1].event.type = 'finish' },
    s => { s.journal[1].boot = 'another' },
    s => { s.journal[1].event.key = s.journal[0].event.key },
    s => { delete s.journal[0] }
  ]) {
    const s = structuredClone(f.state)
    mutate(s)
    assert.throws(()=>reducePool(s,...args))
  }
})

test('four idle sessions keep their seats, no demand no eviction, urgent demand first',()=>{
 const {run,running,row}=fixture()
 for(const k of ['a','b','c','d'])running(k)
 assert.equal(poolRows({version:1,journal:[{event:{type:'request',op:'s',key:'k',request:request('s')},permitted:false,boot:'b'}]}).retained,1)
 for(const deny of ['returned','evidence','accepted','dependenciesClear','idle'])assert.throws(()=>run('finish','a',{deny}))
 for(const k of ['a','b','c','d']){
  const v=run('finish',k)
  assert.equal(v.retained,4)
  assert.equal(row(k).phase,'idle')
  assert.equal(v.action,null)
 }
 assert.throws(()=>run('remove'))
 assert.equal(run('request','e').used,0)
 assert.equal(run('request','f',{request:{priority:'urgent'}}).demand,'f')
 assert.throws(()=>run('remove','a',{demand:'e'}))
 assert.throws(()=>run('remove','d',{demand:'f'}))
 const v=run('remove','b',{demand:'f',child:'a'})
 assert.equal(v.action.subject.native,'n-b')
 assert.equal(v.retained,4)
 assert.throws(()=>run('remove','a',{demand:'f'}))
 assert.equal(run('deleted','b').retained,4)
 assert.equal(row('f').phase,'reserved')
 assert.equal(row('e').phase,'queued')
})
test('reuse exact scope first, no stale authority or duplicate attribution',()=>{
 const {run,running,row}=fixture()
 running();run('finish')
 const v=run('request','b',{job:'a'})
 assert.deepEqual(v.reuse,['b'])
 assert.equal(v.retained,1)
 assert.throws(()=>run('create','b'))
 for(const deny of flags.reuse.split(' '))assert.throws(()=>run('reuse','b',{from:'a',deny}))
 assert.throws(()=>run('reuse','b',{from:'a',subject:subject('other')}))
 assert.equal(run('reuse','b',{from:'a'}).retained,1)
 assert.equal(row('b').subject.session,'s-a')
 assert.equal(row('a').phase,'transferred')
 assert.throws(()=>run('start','b',{deny:'restated'}))
 assert.throws(()=>run('start','b',{deny:'incremental'}))
 assert.equal(run('start','b').used,1)
 run('finish','b')
 for(const [k,change] of [['review',{role:'质检'}],['other',{task:'other'}],['boss',{manager:'another'}]]){
  run('request',k,{request:change,job:'a'})
  assert.throws(()=>run('reuse',k,{from:'b'}))
 }
})
test('failed delete, receipt reconciliation, restart and per-ID readback',()=>{
 const {run,running,reboot,row}=fixture()
 running()
 assert.throws(()=>run('settle'))
 run('finish')
 for(const deny of flags.settle.split(' '))assert.throws(()=>run('settle','a',{deny}))
 run('settle')
 assert.throws(()=>run('request','new'))
 const action=run('remove','a',{key:'del1'}).action
 assert.deepEqual(action,{kind:'delete',op:'a',key:'del1',request:request('a'),subject:subject('a')})
 assert.equal(run('uncertain').retained,1)
 assert.throws(()=>run('remove'))
 assert.throws(()=>run('retained','a',{deny:'receiptChecked'}))
 run('retained')
 assert.equal(run('remove','a',{key:'del2'}).action.kind,'delete')
 reboot()
 assert.equal(run('restart').retained,1)
 assert.equal(row('a').cleanup,'verify')
 assert.throws(()=>run('remove'))
 assert.throws(()=>run('deleted','a',{proof:{attempt:'del1'}}))
 assert.throws(()=>run('deleted','a',{deny:'uniqueAbsence'}))
 assert.equal(run('deleted').retained,0)
 assert.equal(row('a').cleanup,'deleted')
 assert.throws(()=>run('remove'))
})
test('real adapters stay pending, no safe receipt no release, one handoff',()=>{
 for(const platform of ['orca','opencode']){
  const {run,running,row}=fixture()
  running('a',{platform});run('finish');run('settle')
  assert.equal(run('remove').action,null)
  assert.equal(row('a').cleanup,'pending')
  assert.throws(()=>run('deleted'))
  const v=run('notice','a',{key:'alert'})
  assert.equal(v.action.kind,'handoff')
  assert.equal(v.retained,1)
  assert.equal(run('notice','a',{key:'alert'}).action,null)
  assert.throws(()=>run('notice'))
 }
 for(const deny of flags.remove.split(' ')){
  const {run,running}=fixture()
  running();run('finish');run('settle')
  assert.equal(run('remove','a',{deny}).action,null)
 }
})
test('v1 finish、closed 与旧删除标记不推定已删，重启依旧占保留量',()=>{
 const {state:old}=(()=>{
  const f=fixture()
  f.running();f.run('finish')
  return f
 })()
 const v1={version:1,journal:old.journal.map(({event,boot,permitted})=>({event,boot,permitted}))}
 for(let i=0;i<2;i++){
  if(i)v1.journal.push({event:{type:'remove',op:'a',key:'del'},boot:'boot1',permitted:true},
   {event:{type:'deleted',op:'a',key:'done'},boot:'boot1',permitted:false})
  const before=JSON.stringify(v1)
  const v=poolRows(JSON.parse(before))
  assert.equal(v.retained,1)
  assert.equal(v.rows[0].phase,'unknown')
  const args=fixture().prepare('restart','a',{proof:{revision:v.revision,boot:'next'}})
  args[0].key=args[1].event.key='restart'
  const out=reducePool(v1,...args)
  assert.equal(out.state.version,2)
  assert.equal(poolRows(out.state).retained,1)
  const confirmed=fixture().prepare('reconcile','a',{proof:{
    revision:v.revision+1,boot:'next',actor:'boss',request:request('a'),subject:subject('a'),
    attempt:i?'del':v.rows[0].attempt,profile:{origin:'origin',manager:'stable',class:'a',access:'area',isolation:'current',mode:'执行'}
  }})
  confirmed[0].key=confirmed[1].event.key='recheck'
  const next=reducePool(out.state,...confirmed)
  assert.equal(next.view.rows[0].phase,'idle')
  assert.equal(next.view.retained,1)
  assert.equal(JSON.stringify(v1),before)
 }
})
