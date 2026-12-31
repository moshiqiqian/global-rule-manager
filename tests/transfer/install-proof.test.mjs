import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'

const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function inventory(dir){
 const rows=[]
 function walk(file){
  const s=fs.lstatSync(file)
  assert.ok(!s.isSymbolicLink())
  if(s.isDirectory())for(const n of fs.readdirSync(file).sort())walk(path.join(file,n))
  else rows.push([path.relative(dir,file),digest(fs.readFileSync(file))])
 }
 walk(dir)
 return digest(JSON.stringify(rows))
}
function fixture(t,custom=false){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-proof-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:path.join(home,'.codex'),CODEX_THREAD_ID:'',ORCA_AGENT_SESSION_ID:'',
  LOCALAPPDATA:path.join(home,'local'),APPDATA:path.join(home,'app'),NODE_OPTIONS:''}
 const run=(args,addon={})=>{
  const r=spawnSync(process.execPath,['--no-warnings',...args],{env:{...env,...addon},encoding:'utf8',cwd:home})
  assert.ifError(r.error)
  return r
 }
 function ok(r){
  assert.equal(r.status,0,r.stderr)
  return r.stdout.trim()
 }
 const keeper=path.join(root,'scripts/keeper.mjs'),installer=path.join(root,'scripts/transfer/install.mjs')
 const args=[keeper,'init','--blank','--offline-codex','--parent',path.join(home,'受管 甲')]
 const p=JSON.parse(ok(run(args)))
 assert.deepEqual(p.conflicts,[])
 ok(run([...args,'--apply','--expect',p.token]))
 const target=path.join(p.roots.skill,'global-rule-manager'),link=path.join(home,'.codex/skills/global-rule-manager')
 const preview=()=>JSON.parse(ok(run([installer,'--preview'])))
 const install=(...args)=>run([installer,...args])
 ok(install())
 assert.equal(fs.realpathSync(link),target)
 const incoming=inventory(target)
 const lineage=path.join(target,'references/lineage.json')
 const standard=JSON.parse(fs.readFileSync(lineage,'utf8'))
 assert.equal(standard.nodes.length,21)
 if(custom){
  for(const row of standard.nodes){
   if(['M01','F01'].includes(row.id))row.locator=row.locator.replace('-home-demo','-home-lab')
   if(['S04','S05','S06'].includes(row.id))row.name+='-local'
  }
  fs.writeFileSync(lineage,JSON.stringify(standard))
 }
 const readme=path.join(target,'README.md')
 fs.appendFileSync(readme,'\n旧程序版本\n')
 const settings=path.join(p.roots.center,'global')
 fs.mkdirSync(settings,{recursive:true})
 const write=(name,value)=>fs.writeFileSync(path.join(settings,name+'.json'),JSON.stringify({schema:1,...value}),{flag:'wx'})
 write('sources',{nodes:standard.nodes,skillInventory:standard.skillInventory,skillInventoryDate:standard.skillInventoryDate})
 write('memory-allowlist',{claude:['MEMORY.md'],codex:['test-local.md']})
 write('server',{alias:'demo-server',enabled:true,transport:'ssh',plugin:{
  name:'sample-aicoder',version:'6.2.1',installStamp:'12/3/4/5',settingsStamp:'6/7/8/9'}})
 const pathOf=n=>JSON.stringify(pathToFileURL(path.join(link,'scripts',n+'.mjs')).href)
 // 从联接用新进程走实际入口，仅做本地登记及来源投影，不调用服务器。
 const read=()=>run(['--input-type=module','-e',[
  'import {catalog} from '+pathOf('catalog/catalog'),
  'import {initialPaths,skill} from '+pathOf('engine/core'),
  'const ctx=initialPaths(),{all}=catalog(ctx)',
  "console.log(JSON.stringify({skill,center:ctx.center,local:all.some(r=>r.locator==='codex:memories/test-local.md'),"+
  "plugin:all.some(r=>r.parent==='S05'&&r.version==='6.2.1'),origin:all.find(r=>r.id==='M01').locator}))"
 ].join('\n')])
 const active=()=>{
  assert.equal(fs.realpathSync(link),target)
  assert.deepEqual(JSON.parse(ok(read())),{skill:target,center:p.roots.center,local:true,plugin:true,origin:standard.nodes.find(r=>r.id==='M01').locator})
  return inventory(target)
 }
 const before=active(),saved=inventory(settings)
 assert.notEqual(before,incoming)
 const backup=target+'.retained-'+before
 const hook=path.join(home,'fault.cjs'),trace=path.join(home,'calls')
 fs.writeFileSync(hook,[
  "const fs=require('node:fs'),path=require('node:path'),{TO,TRACE,STEP}=process.env,rename=fs.renameSync",
  "const note=s=>fs.appendFileSync(TRACE,s+' '),fail=()=>{throw Object.assign(Error('injected EIO'),{code:'EIO'})}",
  "fs.renameSync=(a,b)=>{",
  "if(b!==TO||!a.startsWith(TO+'.install-'))return rename(a,b)",
  "note('before');if(STEP==='before')fail()",
  "rename(a,b);note('after')",
  "if(STEP==='crash')process.exit(88)",
  "if(STEP==='foreign')fs.appendFileSync(path.join(b,'README.md'),'external-value')",
  'fail()}',
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const inject=step=>run(['--require',hook,installer,'--upgrade',before],{TO:target,TRACE:trace,STEP:step})
 const applied=()=>fs.existsSync(trace)?fs.readFileSync(trace,'utf8').trim():'none'
 const checkSaved=()=>assert.equal(inventory(settings),saved)
 return {active,read,ok,preview,install,inject,applied,target,link,settings,before,incoming,backup,checkSaved,readme,home,run,pathOf,standard}
}

test('独立来源有五项不兼容，新包在写前停换，保留登记和原联接',t=>{
 const x=fixture(t,true),p=x.preview()
 const result=x.install('--upgrade',x.before)
 const probe=x.read()
 const current=inventory(x.target)
 let restored=false
 if(current===x.incoming){
  x.ok(x.install('--rollback',x.before,x.incoming))
  restored=x.active()===x.before
 }
 t.diagnostic(JSON.stringify({allowed:p.allowed??null,runtimeVerified:p.runtimeVerified,upgrade:result.status,
  effective:current===x.before?'old':'changed',catalog:probe.status,rejectedSource:probe.stderr.includes('登记的来源与安全范围不符'),rollback:restored}))
 assert.equal(result.status,1)
 assert.equal(p.allowed,false)
 assert.ok(p.issues.length)
 assert.equal(probe.status,0)
 assert.equal(current,x.before)
 assert.equal(x.active(),x.before)
 assert.ok(!fs.existsSync(x.backup))
 x.checkSaved()
})
test('合法独立配置由联接新进程实际加载，旧程序备份及回退逐件核对',t=>{
 const x=fixture(t),p=x.preview()
 assert.equal(p.previous,x.before)
 assert.equal(p.incoming,x.incoming)
 x.ok(x.install('--upgrade',x.before))
 assert.equal(x.active(),x.incoming)
 assert.equal(inventory(x.backup),x.before)
 x.checkSaved()
 x.ok(x.install('--rollback',x.before,x.incoming))
 assert.equal(x.active(),x.before)
 assert.equal(inventory(x.target+'.retained-'+x.incoming),x.incoming)
 x.checkSaved()
 t.diagnostic('新旧两版经原联接核读独立记忆允许项与插件版本，已回退，登记文件未写')
 assert.equal(p.allowed,true)
 assert.equal(p.registration.state,'verified')
})
for(const step of ['before','after'])test('原生替换 '+step+' 注入 EIO，重启辨认实值、回退及重试',t=>{
 const x=fixture(t)
 const r=x.inject(step),current=x.active(),p=x.preview()
 t.diagnostic(JSON.stringify({step,hits:x.applied(),exit:r.status,effective:current===x.before?'old':'changed',preview:p.previous===x.before?'old':'changed'}))
 assert.equal(x.applied(),step==='before'?'before':'before after')
 assert.equal(r.status,1)
 assert.equal(current,x.before)
 assert.equal(p.previous,x.before)
 x.checkSaved()
 x.ok(x.install('--upgrade',x.before))
 assert.equal(x.active(),x.incoming)
 assert.equal(inventory(x.backup),x.before)
 x.checkSaved()
})
test('原生替换后外改保留，旧备份不可覆盖，重启不自动解除待核',t=>{
 const x=fixture(t)
 const r=x.inject('foreign'),current=x.active(),p=x.preview()
 assert.equal(x.applied(),'before after')
 assert.equal(r.status,1)
 assert.ok(fs.readFileSync(x.readme,'utf8').endsWith('external-value'))
 assert.notEqual(current,x.before)
 assert.notEqual(current,x.incoming)
 assert.equal(inventory(x.backup),x.before)
 assert.equal(p.allowed,false)
 assert.equal(x.install('--upgrade',current).status,1)
 assert.equal(x.active(),current)
 x.checkSaved()
})
test('替换后进程中断，新进程先判实际版本，凭可核摘要显式恢复',t=>{
 const x=fixture(t)
 const r=x.inject('crash')
 assert.equal(r.status,88)
 assert.equal(x.applied(),'before after')
 assert.equal(x.active(),x.incoming)
 assert.equal(inventory(x.backup),x.before)
 const p=x.preview()
 assert.equal(p.allowed,false)
 assert.equal(p.pending.effective,x.incoming)
 assert.equal(p.pending.backup,x.before)
 assert.match(p.pending.digest,/^[a-f0-9]{64}$/)
 assert.equal(x.install('--resume','0'.repeat(64)).status,1)
 assert.equal(x.active(),x.incoming)
 x.ok(x.install('--resume',p.pending.digest))
 assert.equal(x.active(),x.before)
 x.checkSaved()
})

test('旧程序关联脚本缺失或外置登记超出白名单，均不得进行替换',t=>{
 const x=fixture(t)
 const server=path.join(x.settings,'server.json')
 const bytes=fs.readFileSync(server)
 const backup=path.join(x.target,'scripts/briefing/collect.mjs')
 const blocked=()=>{
  const p=x.preview()
  assert.equal(p.allowed,false)
  assert.ok(p.issues.length)
  assert.equal(x.install('--upgrade',p.previous).status,1)
  assert.equal(inventory(x.target),p.previous)
  assert.equal(fs.realpathSync(x.link),x.target)
  assert.ok(!fs.existsSync(x.target+'.retained-'+p.previous))
 }
 const changed=JSON.stringify({...JSON.parse(bytes),alias:'other-lab'})
 fs.writeFileSync(server,changed)
 blocked()
 assert.equal(fs.readFileSync(server,'utf8'),changed)
 fs.writeFileSync(server,bytes)
 fs.renameSync(backup,backup+'.orig')
 blocked()
 assert.ok(fs.existsSync(backup+'.orig'))
 fs.renameSync(backup+'.orig',backup)
 assert.equal(x.active(),x.before)
 x.checkSaved()
})

// 只在各用例的临时用户目录生成一次性合成公钥和签署样例。真实程序只验签。
function approve(x){
 const preview=x.preview(),request=preview.registration.adaptation.request
 assert.equal(preview.allowed,false)
 assert.equal(preview.registration.adaptation.state,'blocked')
 assert.equal(request.purpose,'codex-local-lineage')
 assert.deepEqual(request.changes.map(c=>c.id+'.'+c.field).sort(),
  ['F01.locator','M01.locator','S04.name','S05.name','S06.name'])
 assert.doesNotMatch(JSON.stringify(request),/home-lab|sample-aicoder|\.claude/i)
 const trust=path.join(x.home,'.codex/keeper-trust'),folder=path.join(trust,'lineage')
 fs.mkdirSync(folder,{recursive:true})
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const pub=path.join(trust,'lineage.pub')
 fs.writeFileSync(pub,publicKey.export({type:'spki',format:'pem'}))
 const file=path.join(folder,request.environment+'.json')
 const data={...request,decision:'approve',issuedAt:new Date(Date.now()-60000).toISOString(),until:new Date(Date.now()+360000).toISOString()}
 const issue=body=>{
  const signature=sign(null,Buffer.from(JSON.stringify(body)),privateKey).toString('base64')
  fs.writeFileSync(file,JSON.stringify({...body,signature}))
 }
 issue(data)
 const grant=digest(JSON.stringify(data)),revoked=path.join(folder,grant+'.revoked')
 return {issue,data,file,pub,revoked,grant}
}
function assess(x){
 const out=x.ok(x.run(['--input-type=module','-e',[
  'import {catalog} from '+x.pathOf('catalog/catalog'),
  'import {initialPaths} from '+x.pathOf('engine/core'),
  'const rows=catalog(initialPaths()).all',
  'console.log(JSON.stringify([rows.filter(s=>["M01","F01","S04","S05","S06"].includes(s.id)).map(s=>[s.id,s.locator||s.name,s.scope]),rows.find(s=>s.name==="MEMORY.md").locator]))'
 ].join('\n')]))
 const items=x.standard.nodes.filter(s=>['M01','F01','S04','S05','S06'].includes(s.id))
 assert.deepEqual(JSON.parse(out),[items.map(s=>[s.id,s.locator||s.name,s.scope]),
  items.find(s=>s.id==='M01').locator+'MEMORY.md'])
 for(const name of x.preview().references){
  assert.equal(fs.realpathSync(name),name)
  assert.ok(fs.statSync(name).isFile())
 }
}
test('独立签署仅接续五项，旧绝对入口及联接读回，撤销重启不绕过，双摘要回退',t=>{
 const x=fixture(t,true),g=approve(x),p=x.preview()
 assert.equal(p.allowed,true,JSON.stringify(p.issues))
 assert.equal(p.registration.adaptation.grant,g.grant)
 const refs=p.references
 x.ok(x.install('--upgrade',x.before))
 assert.equal(x.active(),x.incoming)
 assert.deepEqual(x.preview().references,refs)
 assess(x)
 x.checkSaved()
 assert.equal(inventory(x.backup),x.before)
 fs.writeFileSync(g.revoked,'')
 assert.equal(x.read().status,1)
 assert.equal(x.preview().allowed,false)
 g.issue(g.data)
 assert.equal(x.read().status,1)
 assert.equal(x.install('--rollback',x.before,x.incoming).status,1)
 assert.equal(inventory(x.target),x.incoming)
 g.issue({...g.data,issuedAt:new Date().toISOString()})
 assess(x)
 x.ok(x.install('--rollback',x.before,x.incoming))
 assert.equal(x.active(),x.before)
 x.checkSaved()
 t.diagnostic('五处逐项实读，撤销原签名重放已拒，合成新签名复核后可回退')
})
test('适配签名、到期、换根重放、外部公钥及范围漂移一律拒绝',t=>{
 const x=fixture(t,true),g=approve(x)
 const blocked=()=>{
  assert.equal(x.preview().allowed,false)
  assert.equal(x.install('--upgrade',x.before).status,1)
  assert.equal(inventory(x.target),x.before)
  assert.equal(fs.realpathSync(x.link),x.target)
  assert.ok(!fs.existsSync(x.backup))
 }
 g.issue({...g.data,until:new Date(Date.now()-1000).toISOString()})
 blocked()
 g.issue({...g.data,environment:'0'.repeat(64)})
 blocked()
 g.issue({...g.data,changes:g.data.changes.slice(1)})
 blocked()
 g.issue(g.data)
 const original=JSON.parse(fs.readFileSync(g.file))
 fs.writeFileSync(g.file,JSON.stringify({...original,signature:Buffer.alloc(64).toString('base64')}))
 blocked()
 g.issue(g.data)
 fs.renameSync(g.pub,g.pub+'.off')
 blocked()
 fs.renameSync(g.pub+'.off',g.pub)
 const alias=g.file+'.alias'
 fs.linkSync(g.file,alias)
 blocked()
 x.checkSaved()
})
test('替换前后 EIO 依实值恢复原适配，保留原登记和旧命令入口',t=>{
 const x=fixture(t,true)
 approve(x)
 for(const stage of ['before','after']){
  assert.equal(x.inject(stage).status,1)
  assert.equal(x.active(),x.before)
  assert.ok(x.preview().allowed)
  x.checkSaved()
 }
 assert.equal(x.applied(),'before before after')
 x.ok(x.install('--upgrade',x.before))
 assert.equal(x.active(),x.incoming)
 assess(x)
})
test('已签署后的登记修改、跨目录、异端字段和同名插件冲突不能凭旧签发读取',t=>{
 const x=fixture(t,true)
 approve(x)
 x.ok(x.install('--upgrade',x.before))
 const file=path.join(x.settings,'sources.json'),original=fs.readFileSync(file)
 for(const [id,field,value] of [
  ['M01','locator','server:.claude/projects/-home-remote/memory/'],
  ['F01','locator','server:../hidden.md'],
  ['S05','scope','general'],['S04','name','sample-aicoder-local'],
  ['S04','name','other-label'],['S06','name','private/../external']
 ]){
  const s=JSON.parse(original)
  s.nodes.find(n=>n.id===id)[field]=value
  fs.writeFileSync(file,JSON.stringify(s))
  assert.equal(x.read().status,1,id+'.'+field)
  assert.equal(x.preview().allowed,false)
 }
 fs.writeFileSync(file,original)
 assert.equal(x.active(),x.incoming)
 x.checkSaved()
})

// 运行发行包的安装预检和受控升级。仅在合成用户中改动样本，禁止启动外部程序。
// 即使检查失败后又恢复了目录，实际进入过 rename 也不能算写前阻断。
function rejectReplacement(t,x){
 const installer=path.join(root,'scripts/transfer/install.mjs')
 const hook=path.join(x.home,'no-move.cjs'),record=path.join(x.home,'no-move.json')
 fs.writeFileSync(hook,[
  "const fs=require('node:fs'),cp=require('node:child_process'),n={moves:0,external:0}",
  "fs.renameSync=()=>{n.moves++;throw Error('不应尝试替换')}",
  "for(const f of ['spawn','spawnSync','exec','execFile','execSync','execFileSync','fork'])cp[f]=()=>{n.external++;throw Error('禁止外部调用')}",
  "require('node:module').syncBuiltinESMExports()",
  "process.on('exit',()=>fs.writeFileSync(process.env.TRACE,JSON.stringify(n),{flag:'wx'}))"
 ].join('\n'))
 return (name,reason)=>{
  const parent=path.dirname(x.target)
  const snapshot=()=>[inventory(parent),inventory(x.settings),fs.realpathSync.native(x.link)]
  const before=snapshot()
  const call=(phase,...args)=>{
   const trace=record+'-'+name+'-'+phase
   const r=x.run(['--require',hook,installer,...args],{TRACE:trace})
   assert.deepEqual(JSON.parse(fs.readFileSync(trace)),{moves:0,external:0},name)
   assert.deepEqual(snapshot(),before,name)
   return r
  }
  const p=JSON.parse(x.ok(call('preview','--preview')))
  assert.equal(p.previous,inventory(x.target))
  assert.equal(p.allowed,false,name)
  assert.equal(p.runtimeVerified,false)
  assert.match(p.issues.join(' '),reason,name)
  const r=call('apply','--upgrade',p.previous)
  assert.equal(r.status,1,name)
  assert.match(r.stderr,reason,name)
  assert.equal(r.stdout,'')
  t.diagnostic(JSON.stringify({name,allowed:p.allowed,exit:r.status,moves:0,external:0,retained:true}))
 }
}

test('合版边界 五项合成核准不覆盖设备及转发六项，旧 scopes 同步也须在替换前停办',t=>{
 const x=fixture(t,true)
 approve(x)
 assert.equal(x.preview().allowed,true)
 const blocked=rejectReplacement(t,x)
 const file=path.join(x.target,'references/lineage.json'),bytes=fs.readFileSync(file)
 const fields=[
  ['device-name',doc=>{doc.devices[0].name='样机甲'}],
  ['user-a',doc=>{doc.devices[0].user='sample-a'}],
  ['user-b',doc=>{doc.devices[1].user='sample-b'}],
  ['port-a',doc=>{doc.devices[0].reversePort=31001}],
  ['port-b',doc=>{doc.devices[1].reversePort=31002}],
  ['shared-forward',doc=>{doc.sharedForwardPort=31003}]
 ]
 for(const [name,change] of fields){
  const doc=JSON.parse(bytes)
  change(doc)
  fs.writeFileSync(file,JSON.stringify(doc))
  blocked(name,/lineage/)
 }
 const all=JSON.parse(bytes)
 for(const [,change] of fields)change(all)
 fs.writeFileSync(file,JSON.stringify(all))
 const {scopes,groups,devices,channels,sharedForwardPort}=all
 fs.writeFileSync(path.join(x.settings,'scopes.json'),JSON.stringify({schema:1,scopes,groups,devices,channels,sharedForwardPort}),{flag:'wx'})
 blocked('combined-scopes',/lineage/)
 assert.equal(fs.realpathSync.native(x.link),x.target)
})

test('合版边界 启用服务的别名、插件和加载模块逐项核对，不从旧程序继承',t=>{
 const x=fixture(t),blocked=rejectReplacement(t,x)
 const server=path.join(x.settings,'server.json'),original=fs.readFileSync(server)
 const module=path.join(x.target,'scripts/server/server-catalog.mjs'),body=fs.readFileSync(module)
 const different=JSON.parse(original)
 assert.equal(different.enabled,true)
 different.alias='unapproved-example'
 fs.writeFileSync(server,JSON.stringify(different))
 blocked('alias',/服务器登记/)
 const plugin=JSON.parse(original)
 plugin.plugin.name='unapproved-plugin'
 fs.writeFileSync(server,JSON.stringify(plugin))
 blocked('plugin',/插件登记/)
 fs.writeFileSync(server,original)
 fs.appendFileSync(module,'\n// 本地合成差异\n')
 blocked('module',/加载接口/)
 fs.writeFileSync(module,body)
 assert.equal(x.preview().allowed,true)
 assert.equal(x.active(),x.before)
 x.checkSaved()
})
