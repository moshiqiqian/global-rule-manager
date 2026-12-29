import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import {briefing} from '../../scripts/transfer/brief.mjs'
test('直属交代、存量补交代、已知交代去重、变化、同名、异机和失败恢复',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'brief-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 function row(project,name,id,manager){
  const p=path.resolve('sample',project)
  return {project,name,id,manager,projectId:project,workspace:'sample::'+p,path:p}
 }
 const rows=[row('综合','综合','root'),row('综合','开发','dev','综合/综合'),row('综合','质检','qa','综合/综合'),row('开发','示例','d','综合/开发'),row('质检','示例','q','综合/质检')]
 const sent=[]
 const run=(from,target,opts={})=>briefing({rows,from,target,dir,send:(...args)=>sent.push(args),...opts})
 assert.equal(run('root','dev').state,'initial')
 assert.throws(()=>run('root','d'))
 assert.throws(()=>run('dev','q'))
 assert.match(run('dev','d').text,/职责|自测/)
 assert.equal(run('dev','d').text,'')
 assert.equal(run('dev','d',{change:{回归:'须覆盖重试与并发'}}).text,'补充·回归　须覆盖重试与并发')
 assert.equal(run('dev','d').state,'unchanged')
 run('qa','q',{adopt:true})
 assert.equal(run('qa','q').text,'')
 assert.equal(sent.length,3)
 rows[3].id='fresh'
 assert.equal(run('dev','fresh').state,'initial')
 rows[3].id='lost'
 assert.throws(()=>run('dev','lost',{send:()=>{throw Error('offline')}}))
 assert.throws(()=>run('dev','lost'))
 run('dev','lost',{adopt:true})
 assert.equal(run('dev','lost').state,'unchanged')
 rows[3].path=path.resolve('other')
 assert.throws(()=>run('dev','lost'))
})
