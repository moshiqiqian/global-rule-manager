import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {reconcile,record,lookup,table,trainingPlan,ready} from '../../scripts/transfer/dispatch.mjs'
function row(project,name,id){
 const dir=path.resolve('unit',project)
 return {project,name,id,path:dir,workspace:project+'::'+dir,projectId:'repo:'+project,key:'key-'+id,
  manager:'综合/'+(project==='综合'?'综合':project)}
}
const live=[row('综合','综合','root'),row('综合','开发','dev'),row('综合','质检','qa'),row('开发','报价插件','a'),row('质检','报价插件','b')]
const proof=rows=>({...rows.find(x=>x.id==='a'),delivery:'sent',reply:'reply',approval:'ok',verdict:'通过'})
test('按直属查询、同名隔离、回执区别和版本去重',()=>{
 const rows=reconcile(live)
 assert.equal(trainingPlan(rows,'root','v1').length,2)
 assert.equal(lookup(rows,'综合/开发','报价插件').address,null)
 assert.throws(()=>record(rows,'qa','a','v1','已通过','receipt'))
 record(rows,'dev','a','v1','已送达待复述','sent')
 assert.equal(trainingPlan(rows,'dev','v1')[0].action,'等主动回信')
 assert.equal(lookup(rows,'dev','报价插件').dispatchable,false)
 assert.ok(record(rows,'dev','a','v1','已通过',proof(rows)))
 assert.ok(!record(rows,'dev','a','v1','已通过',proof(rows)))
 assert.equal(lookup(rows,'dev','修复报价插件','开发').address,'orca_session_id:a')
 assert.equal(lookup(rows,'qa','报价插件').address,null)
 assert.equal(trainingPlan(rows,'dev','v2')[0].action,'仅补变化')
 record(rows,'dev','a','v2','待补训','change')
 assert.equal(rows.filter(ready).length,0)
 assert.throws(()=>record(rows,'dev','a','v1','已通过','stale'))
 assert.match(table(rows),/待补训/)
})
test('映射异常保留、停用和换机不继承',()=>{
 const rows=reconcile(live)
 record(rows,'dev','a','v1','已送达待复述','sent')
 record(rows,'dev','a','v1','已通过',proof(rows))
 assert.equal(reconcile(live,rows).filter(ready).length,1)
 assert.equal(reconcile(live.slice(0,-1),rows).filter(ready).length,0)
 assert.equal(reconcile([...live,row('开发','报价插件','c')],rows).filter(ready).length,0)
 assert.equal(reconcile(live.map(x=>x.id==='a'?{...x,id:'fresh'}:x),rows).filter(ready).length,0)
 assert.equal(reconcile(live.map(x=>x.id==='dev'?{...x,key:'new'}:x),rows).filter(ready).length,0)
 record(rows,'dev','a','v1','停用','retire')
 assert.throws(()=>lookup(rows,'dev','报价插件'))
 assert.equal(reconcile(live,rows).filter(ready).length,0)
})
test('D2 拒绝换人、跨组或旧证明，版本门槛即刻生效',()=>{
 const rows=reconcile(live)
 record(rows,'dev','a','v1','已送达待复述','sent')
 record(rows,'dev','a','v1','已通过',proof(rows))
 record(rows,'qa','b','v1','已送达待复述','second')
 assert.throws(()=>record(rows,'qa','b','v1','已通过',proof(rows)))
 assert.throws(()=>record(rows,'qa','b','v1','已通过',{...proof(rows),...rows.find(x=>x.id==='b'),delivery:'second'}))
 trainingPlan(rows,'dev','v2')
 assert.equal(lookup(rows,'dev','报价插件').address,null)
 assert.equal(lookup(reconcile(live,rows),'dev','报价插件').address,null)
})
test('D3 同改名可用同版本新证据，不能沿用旧凭证',()=>{
 const first=reconcile(live)
 record(first,'dev','a','v1','已送达待复述','sent')
 record(first,'dev','a','v1','已通过',proof(first))
 const rows=reconcile(live.map(x=>x.project==='综合'?x:{...x,name:'新名称'}),first)
 assert.equal(lookup(rows,'dev','新名称').address,null)
 record(rows,'dev','a','v1','已送达待复述','newSent')
 assert.throws(()=>record(rows,'dev','a','v1','已通过',proof(rows)))
 record(rows,'dev','a','v1','已通过',{...proof(rows),delivery:'newSent',approval:'approved',reply:'retell'})
 assert.equal(lookup(rows,'dev','新名称').address,'orca_session_id:a')
})
