import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fixture} from '../support/fixture.mjs'
import {skill} from '../../scripts/engine/core.mjs'
import {defaults,select,sha,settings} from '../../scripts/engine/roots.mjs'
import {planFiles,publish,preflight} from '../../scripts/transfer/offline-io.mjs'
import {pack,unpack} from '../../scripts/transfer/offline-zip.mjs'
import {allowed} from '../../scripts/transfer/offline-selection.mjs'
import {portableText} from '../../scripts/transfer/portable.mjs'
import {capability,exchange} from '../../scripts/transfer/offline-platform.mjs'
const b=Buffer.from('文本')
const digest=p=>fs.existsSync(p)?fs.readdirSync(p,{recursive:true}).sort().map(n=>{
 const f=path.join(p,n)
 return [n,fs.statSync(f).isDirectory()?null:sha(fs.readFileSync(f))]
}):null
function root(t){
 const {home}=fixture(t)
 const parent=path.join(home,'案例 空格')
 return {home,parent,roots:select(home,{parent})}
}
test('双层六目录、嵌套、重复与越界',t=>{
 const {parent,home,roots}=root(t)
 assert.equal(new Set(Object.values(roots)).size,7)
 for(const p of Object.values(roots))assert.equal(path.dirname(p),p===roots.workspace?parent:path.join(parent,'AI管家'))
 for(const opts of [{history:roots.center},{history:path.join(roots.output,'nested')},{parent:roots.center},
  {workspace:path.join(home,'.codex','foo')},{backup:roots.tasks},{history:'..'},{history:parent+path.sep+'..'+path.sep+'escape'}])
  assert.throws(()=>select(home,{parent,...opts}))
 for(const name of ['../x.txt','x/../y.txt','token.txt','子目录/聊天原文.md','历史.zip.txt'])assert.throws(()=>allowed('external',name))
 for(const content of ['password=forbidden','api_key: xyz','{"role":"user"}','Bearer example','-----BEGIN PRIVATE KEY-----'])assert.throws(()=>portableText(Buffer.from(content)))
 assert.equal(fs.existsSync(parent),false)
})
test('完整 ZIP 双成员和篡改、路径更改、截断、多余成员',()=>{
 const pkg={body:{hello:1}},bytes=pack(pkg)
 assert.deepEqual(unpack(bytes),pkg)
 for(const at of [0,15,30,45,bytes.length-1]){
  const other=Buffer.from(bytes);other[at]^=1
  assert.throws(()=>unpack(other))
 }
 assert.throws(()=>unpack(bytes.subarray(0,-5)))
 assert.throws(()=>unpack(Buffer.concat([bytes,b])))
})
test('不可写、空间不足均在写入前停止',t=>{
 const {roots,parent}=root(t)
 const entry=[[path.join(roots.output,'pack.zip'),b]]
 assert.throws(()=>preflight(entry,{accessSync(){throw Error('EACCES')}}),/EACCES/)
 assert.throws(()=>preflight(entry,{accessSync(){},statfsSync:()=>({bavail:0,bsize:1})}),/空间不足/)
 assert.ok(!fs.existsSync(parent))
})
for(const failure of ['package','files','config','after'])test('中断与原件保全 '+failure,t=>{
 const {home,roots,parent}=root(t)
 const original=digest(home),file=path.join(roots.center,'state/item.md')
 let hits=0
 const plan=()=>planFiles(home,roots,[[file,b]],'input',{folders:[roots.center]})
 const inject=(when,f)=>{
  if(when==='after'&&(failure==='package'||failure==='files'&&f===file||failure==='config'&&f!==file||failure==='after')){
   hits++
   if(failure==='after')fs.writeFileSync(file,'manual')
   throw Error('EIO')
  }
 }
 const p=plan()
 assert.deepEqual(digest(home),original)
 assert.throws(()=>failure==='package'?publish([[path.join(roots.output,'out.zip'),b]],undefined,inject):p.apply(p.token,undefined,inject),/EIO/)
 assert.equal(hits,1)
 assert.equal(settings(home),null)
 if(failure==='after'){
  assert.equal(fs.readFileSync(file,'utf8'),'manual')
  assert.deepEqual(plan().conflicts,[file])
  assert.throws(()=>plan().apply(p.token))
 }else{
  assert.equal(fs.existsSync(parent),false)
  assert.deepEqual(digest(home),original)
  const again=plan()
  again.apply(again.token)
  assert.equal(plan().write.length,0)
  assert.deepEqual(defaults(home),roots)
 }
})
test('路径预演、不同工作目录重启、回退与拒绝废弃参数',t=>{
 const {home,parent}=root(t)
 const env={SystemRoot:process.env.SystemRoot,USERPROFILE:home,HOME:home,APPDATA:home}
 const run=(args,ok=true,cwd=home)=>{
  const r=spawnSync(process.execPath,['--no-warnings',path.join(skill,'scripts/keeper.mjs'),...args],{env,cwd,encoding:'utf8'})
  assert.equal(r.status,ok?0:1,r.stderr)
  if(ok)return JSON.parse(r.stdout)
 }
 const before=digest(home)
 for(const a of [['init'],['recover'],['init','--blank','--version','a'],['init','--blank','--file','x.zip'],['init','--blank','--bad'],['backup','--confirmed'],['paths','--root','relative']])run(a,false)
 const args=['init','--blank','--offline-codex','--parent',parent]
 const p=run(args)
 assert.deepEqual(digest(home),before)
 run([...args,'--apply','--expect','wrong'],false)
 assert.deepEqual(digest(home),before)
 run([...args,'--apply','--expect',p.token])
 assert.deepEqual(fs.readdirSync(parent).sort(),['AI管家','codex'])
 assert.equal(fs.readdirSync(path.join(parent,'AI管家')).length,6)
 assert.ok(p.pending.some(x=>x.session==='综合/调度'))
 assert.equal(fs.readdirSync(p.roots.workspace).length,6)
 run(['paths'],false,parent)
 assert.deepEqual(run(['paths','--offline-codex','--parent',parent],true,parent).roots,p.roots)
 const old=run(['paths','--rollback'])
 run(['paths','--rollback','--apply','--expect',old.token])
 assert.deepEqual(defaults(home),p.previous)
 assert.ok(fs.existsSync(parent))
})
test('同一数据格式的模拟平台替换、加载失败和单文件授权',()=>{
 const cx={platform:'codex',version:1,read:()=>[]},demo={...cx,platform:'demo'}
 const load=(x,k)=>capability(()=>x,k,'read')()
 assert.deepEqual(load(cx,'codex'),[])
 assert.deepEqual(load(demo,'demo'),[])
 assert.throws(()=>load(demo,'codex'))
 assert.throws(()=>load({...demo,version:2},'demo'))
 assert.throws(()=>capability(()=>{throw Error()},'demo','read'))
 assert.throws(()=>capability(()=>cx,'codex','write'))
 assert.deepEqual(load(cx,'codex'),[])
 const from={platform:'codex',group:'a',key:'123'},to={...from,platform:'demo'},data={file:'a.md',bytes:b}
 const approval={active:true,scope:'file',from,to,file:data.file,digest:sha(b)}
 assert.deepEqual(exchange(data,from,to,approval),b)
 for(const change of [{active:false},{file:'x.md'},{to:from},{from:{...from,key:'x'}},{to:{...to,group:'x'}}])
  assert.throws(()=>exchange(data,from,to,{...approval,...change}))
})
import {pathToFileURL} from 'node:url'

test('模拟定时入口和重载使用同一中心，回退后重读',t=>{
 const {home,parent,roots}=root(t)
 const start=defaults(home),plan=planFiles(home,roots,[],'boot',{folders:Object.values(roots)})
 plan.apply(plan.token)
 const read=()=>{
  const r=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',
   "import {paths} from "+JSON.stringify(pathToFileURL(path.join(skill,'scripts/engine/core.mjs')).href)+
   ";import {collect} from "+JSON.stringify(pathToFileURL(path.join(skill,'scripts/briefing/collect.mjs')).href)+
   ";const calls=[];collect('2026-01-01',{load:f=>{calls.push(f);return null}});console.log(JSON.stringify({center:paths().center,calls}))"],
   {env:{SystemRoot:process.env.SystemRoot,USERPROFILE:home,HOME:home},cwd:parent,encoding:'utf8'})
  assert.equal(r.status,0,r.stderr)
  const out=JSON.parse(r.stdout)
  assert.ok(out.calls.some(f=>f.startsWith(out.center+path.sep)))
  return out.center
 }
 assert.equal(read(),roots.center)
 assert.equal(read(),roots.center)
 const back=planFiles(home,select(home,{rollback:true}),[],'restore')
 back.apply(back.token)
 assert.equal(read(),start.center)
})
