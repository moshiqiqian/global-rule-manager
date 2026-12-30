import fs from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import {mappings,inspectLinks,resolveReference} from '../../scripts/transfer/portable-links.mjs'
import {allowed,extras} from '../../scripts/transfer/offline-selection.mjs'
import {sha} from '../../scripts/engine/roots.mjs'

const isolated=t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'docs-case-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const layout=x=>Object.fromEntries(['workspace','center','external'].map(k=>[k,path.join(tmp,x,k)]))
 const a=layout('旧 环境'),b=layout('改名后 环境')
 const put=(file,text)=>{
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,text)
  return file
 }
 const rules=put(path.join(a.center,'外置记忆/开发与质检/开发与质检规则.md'),'规则')
 const handbook=put(path.join(a.external,'手册 文件.md'),'限定参考')
 const detail=put(path.join(a.workspace,'开发/docs/示例.md'),'测试')
 const index=put(path.join(a.workspace,'开发/AGENTS.md'),'项目')
 const names=new Map([['projects/开发/AGENTS.md',index],['advice/开发与质检/开发与质检规则.md',rules]])
 const extra=[{root:'external',file:'手册 文件.md',text:'限定参考'},{root:'workspace',file:'开发/docs/示例.md',text:'测试'}]
 return {tmp,a,b,index,handbook,detail,rules,names,extra,put,map:mappings(a,names,extra)}
}
test('按项目相对定位、跨根和独立离线批次定位，移开来源后重读',t=>{
 const x=isolated(t)
 const {a,b,index,detail,handbook,rules,names,put,extra,map}=x
 const doc=map(index,'[同项目]('+detail+') [外部]('+handbook+') [规则]('+rules+'#条款) '+path.dirname(index))
 assert.equal(doc,'[同项目](docs/示例.md) [外部]({{external}}/手册%20文件.md) [规则]({{center}}/state/offline/{{source}}/advice/开发与质检/开发与质检规则.md#条款) {{workspace}}/开发')
 const files=new Map([...names].map(([n,f])=>[n,Buffer.from(f===index?doc:'规则')]))
 inspectLinks(files,extra)
 const version='a'.repeat(64)
 for(const r of extra)put(path.join(b[r.root],r.file),r.text)
 put(path.join(b.center,'state/offline',version,'advice/开发与质检/开发与质检规则.md'),'规则')
 fs.renameSync(a.workspace,a.workspace+'.detached')
 fs.renameSync(a.center,a.center+'.detached')
 fs.renameSync(a.external,a.external+'.detached')
 assert.equal(resolveReference(b,'{{external}}/手册%20文件.md#导航').exists,true)
 const ref='{{center}}/state/offline/{{source}}/advice/开发与质检/开发与质检规则.md'
 assert.throws(()=>resolveReference(b,ref))
 assert.equal(fs.readFileSync(resolveReference(b,ref,version).path,'utf8'),'规则')
 assert.equal(resolveReference(b,'{{workspace}}/开发/docs/示例.md').exists,true)
 assert.equal(resolveReference(b,'{{workspace}}/开发/docs/无.md').exists,false)
})
test('根越界、非授权链接、身份串读、硬链接和联接均拒绝',t=>{
 const {tmp,a,index,map,names,extra}=isolated(t)
 for(const ref of ['https://example.invalid','../其他人/未纳管.md','file:///private','//server/data','%2e%2e/未核.md'])
  assert.throws(()=>map(index,'[越界]('+ref+')'))
 const files=new Map([...names].map(([n])=>[n,Buffer.from('文本')]))
 files.set('sessions/'+'a'.repeat(20)+'/memory.md',Buffer.from('隔离'))
 for(const ref of ['{{external}}/../路由.md','{{home}}/私有.md','{{workspace}}/未登/AGENTS.md','{{external}}/未核.md',
  '{{center}}/state/offline/{{source}}/sessions/'+'a'.repeat(20)+'/memory.md','file:///private','%252e%252e/x','//server','../其他人/资料.md']){
  files.set('projects/开发/AGENTS.md',Buffer.from('[越界]('+ref+')'))
  assert.throws(()=>inspectLinks(files,extra))
 }
 fs.symlinkSync(a.center,path.join(a.external,'重定向'),'junction')
 fs.linkSync(index,path.join(a.external,'硬链接.md'))
 for(const p of ['重定向/资料.md','硬链接.md','../越界.md','绝对\\路径.md','secret/x.md'])
  assert.throws(()=>resolveReference(a,'{{external}}/'+p))
 assert.ok(fs.existsSync(tmp))
})
test('显式核准补充项目文档，禁全仓、范围外和覆盖约定，内容变化停用',t=>{
 const {a,detail,put}=isolated(t)
 for(const file of ['其他/规则.md','开发/AGENTS.md','测试/docs/RULES.md','测试/.git/资料.txt','调度/secret.md'])assert.throws(()=>allowed('workspace',file))
 const row={root:'workspace',file:'开发/docs/示例.md',platform:'codex',approved:true,sha256:sha(fs.readFileSync(detail))}
 put(path.join(a.center,'state/offline-export.json'),JSON.stringify({schema:1,items:[row]}))
 assert.equal(extras(a,b=>b.toString())[0].text,'测试')
 fs.appendFileSync(detail,'人工修改')
 assert.throws(()=>extras(a,b=>b.toString()),/来源变化/)
})
