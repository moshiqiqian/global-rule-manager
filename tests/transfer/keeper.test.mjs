import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {active,seal,verify,ledger,safe} from '../../scripts/transfer/snapshot.mjs'
import {audit,note,tasks} from '../../scripts/automation/tasks.mjs'

const projects=['开发','质检','报价','飞书','执行']
const trees=projects.map(p=>({displayName:p,id:p,projectId:'repo:'+p,path:path.resolve('old',p)}))
const rows=projects.map((p,i)=>({workspaceId:p,name:'报价插件',thread:'sample'+i,id:'old'+i}))
const sessions=active([...rows,{...rows[0],deleted:true},{...rows[0],name:'历史'}],trees)
const text=Buffer.from('人工备注\n| 工作记录-每日21点更新 | 每天 21:00 |\n历史\n')
const data=seal({sessions},{
 'tasks/T01.md':text,
 'advice/开发与质检/引用文章/test.md':Buffer.from('![图](a.png)'),
 'advice/开发与质检/引用文章/a.png':Buffer.from([1,2,3]),
 ...Object.fromEntries(sessions.map(r=>['sessions/'+r.key+'/memory.md',Buffer.from(r.project)]))
})
test('拒绝敏感材料、越界路径和损坏快照',()=>{
 for(const n of ['../test','tasks/auth.json','advice/报价/规则.md','advice/测试/../x.md'])assert.throws(()=>safe(n,text))
 assert.throws(()=>safe('tasks/T01.md',Buffer.from('password=example12345')))
 assert.throws(()=>verify({...data,sha256:'wrong'}))
})
