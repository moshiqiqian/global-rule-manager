import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {fixture} from '../support/fixture.mjs'
import {init} from '../../scripts/init-session.mjs'
import {set,hash,skill} from '../../scripts/engine/core.mjs'
import {reconcile,record} from '../../scripts/transfer/dispatch.mjs'
import {active} from '../../scripts/transfer/snapshot.mjs'

function mirror(source,to){
 fs.mkdirSync(to,{recursive:true})
 for(const e of fs.readdirSync(source,{withFileTypes:true})){
  const a=path.join(source,e.name),b=path.join(to,e.name)
  if(e.isDirectory())mirror(a,b)
  else if(e.isFile()&&!fs.existsSync(b))fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL)
  else assert.ok(e.isFile())
 }
}
function lab(t,variant,numbered=false,layout){
 const {ctx,home,put}=fixture(t,true)
 const parent=path.join(home,'isolated','目标',layout?.source?'甲盘 旧根':'乙盘 新根')
 if(layout&&!layout.same){
  copySamples(t,{home})
  const root=layout.advanced?path.join(home,'isolated','分设 路径'):parent
  ctx.project=path.join(root,layout.advanced?'01 工作空间':'codex')
  const next=path.join(root,layout.advanced?'02 规则中心':'AI管家/全局规则管理')
  mirror(ctx.center,next,{recursive:true,force:false})
  ctx.center=next
 }
 const app=path.join(home,'app'),root=ctx.project
 fs.mkdirSync(path.join(app,'orca'),{recursive:true})
 const db=new DatabaseSync(path.join(app,'orca/agent-session-domain.db'))
 db.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT);CREATE TABLE agent_session_store_meta(key TEXT,value TEXT)')
 const native=new DatabaseSync(path.join(ctx.codex,'state_5.sqlite'))
 native.exec('CREATE TABLE threads(id TEXT,cwd TEXT,rollout_path TEXT,archived INTEGER,source TEXT,agent_path TEXT,agent_role TEXT,attached_thread_parent_id TEXT,memory_mode TEXT)')
 const trees=['综合','开发','质检','测试','杂活',...(layout?['调度']:[])].map(displayName=>{
  const dir=path.join(root,displayName)
  fs.mkdirSync(dir,{recursive:true})
  return {displayName,id:displayName+'::'+dir,projectId:'repo:'+displayName,path:dir,hostId:'local'}
 })
 if(numbered)for(const w of numbered==='one'?trees.slice(0,1):trees)Object.assign(w,{
  repoId:w.displayName,isMainWorktree:true,isArchived:false,instanceId:randomUUID(),projectHostSetupId:randomUUID()
 })
 const pins=[],sessions=[]
 function add(i,name,instance='',other=false){
  const {path:cwd,id:workspace}=trees[i],thread=randomUUID(),id=randomUUID()
  // 异端样本不生成虚假的本端线程和在用登记。
  const b=other?{key:null}:init(ctx,{session:thread,cwd})
  if(!other){
  const log=put('codex','sessions/2026/01/01/rollout-2026-01-01T00-00-00-'+thread+'.jsonl',JSON.stringify({type:'session_meta',payload:{id:thread,cwd,source:'vscode'}})+'\n')
  native.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?,?)').run(thread,cwd,log,0,'vscode',null,null,null,'enabled')
  }
  const workspaceId=workspace+instance,provider=other?'claude':variant==='错端'&&!sessions.length?'claude':'codex'
  db.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(id,JSON.stringify({location:{workspaceId},provider,conversationName:name,providerHandleChain:[{handle:{threadId:thread}}]}))
  if(!other)pins.push({platform:'codex',key:b.key,label:b.label,scope:'general',day:'2026-01-01',...(i?{project:trees[i].displayName}:{})})
  sessions.push({id,thread,workspaceId,name,provider})
  return {key:b.key,id,thread}
 }
 let manager,dev,qa
 const roster=[]
 if(layout){
  const root=layout.source?'甲':'乙'
  const lines=fs.readFileSync(path.join(process.env.KEEPER_SAMPLES,'身份.tsv'),'utf8').trim().split(/\r?\n/).filter(l=>l.startsWith(root+'\t'))
  for(const line of lines){
   const [_,platform,project,work,instance,thread,source,name,lead,pair,duty]=line.split('\t')
   const p=work
   const other=platform==='模拟端二'
   const actor=add(trees.findIndex(t=>t.displayName===p),name,'',other)
   roster.push({...actor,other,source,duty,name,lead,pair,work,p})
   if(name==='综合')manager=actor
   if(name==='开发')dev=actor
   if(name==='质检')qa=actor
  }
  assert.equal(roster.length,layout.source?11:12)
 }else{
  manager=add(0,'综合');dev=add(0,'开发');qa=add(0,'质检');add(0,'测试')
  for(let i=0;i<6;i++){add(1,'样例'+i);add(2,'样例'+i)}
  add(3,'测试样例');add(4,'杂活甲');add(4,'杂活乙')
 }
 native.close();db.close()
 set(ctx,'global/management.json',{schema:1,key:manager.key,platform:'codex',daily:true,access:'all-sessions'})
 set(ctx,'global/managed-sessions.json',{schema:1,entries:pins})
 set(ctx,'global/session-groups.json',{schema:1,groups:[{id:'development',owner:dev.key,members:[qa.key]}]})
 const live=active(sessions,trees,!!layout),rows=reconcile(live,[],undefined,!!layout)
 assert.equal(live.length,layout?(layout.source?10:11):19)
 assert.equal(rows.length,live.length-1)
 for(const [i,r] of rows.entries()){
  if(layout){
   const person=roster.find(x=>x.id===r.id)
   assert.equal(r.managerId,roster.find(x=>x.source===person.lead).id)
   r.duty=person.duty
   if(r.project==='调度')r.business=false
   continue
  }
  const proof='d'+i
  record(rows,r.managerId,r.id,'v1','已送达待复述',proof)
  record(rows,r.managerId,r.id,'v1','已通过',{...r,version:'v1',delivery:proof,reply:'r'+i,approval:'a'+i,verdict:'通过'})
 }
 if(variant!=='完整'){
  for(const [i,r] of rows.entries()){
   if(i>=15){r.status='待核';r.history=[];r.proof=null}
   if(i===0)r.history.shift()
   for(const e of r.history){delete e.scope;delete e.review;if(e.status==='已通过')r.proof=e.proof='aggregate'}
  }
  assert.equal(rows.flatMap(r=>r.history).length,29)
 }
 for(const r of rows)delete r.generation
 if(variant==='缺根')delete rows[0].path
 if(variant==='错根')set(ctx,'state/transfer/project-root.json',{schema:1,root:home})
 if(variant==='歧义'){
  rows[0].path=path.join(home,'综合')
  rows[0].workspace='综合::'+rows[0].path
 }
 if(variant==='漏员')rows.splice(4,1)
 set(ctx,'management/从对话派单表.json',{schema:1,rows})
 for(const file of ['从对话派单表','主从对话','派单入口'])set(ctx,'management/'+file+'.md','人工备注\n')
 // 只模拟宿主提供的清单及定位。原生登记、主管、根和实例均走生产代码。
 const host=put('codex','host.cjs',[
  "const cp=require('node:child_process')",
  "const trees="+JSON.stringify(trees),
  "const sessions="+JSON.stringify(sessions),
  "cp.execFileSync=(exe,args)=>{if(exe==='powershell.exe'){const q=Buffer.from(args.at(-1),'base64').toString('utf16le');if(!q.includes('Get-ScheduledTaskInfo')||/(?:Set|Register|Start|Enable|Disable)-ScheduledTask/.test(q)){process.stderr.write('[network]');throw Error('mutation')}return process.env.TEST_WINDOWS||'[]'}if(exe==='orca'&&args[0]==='project'){const rows=trees.map(w=>args[1]==='list'?{kind:'folder',id:w.projectId,sourceRepoIds:[w.repoId],displayName:w.displayName}:{kind:'folder',id:w.projectHostSetupId,hostId:'local',setupState:'ready',path:w.path,repoId:w.repoId,projectId:w.projectId});return JSON.stringify({ok:true,result:{[args[1]==='list'?'projects':'setups']:rows}})}if(exe==='orca'&&args[0]==='agent'&&args[1]==='show'){const s=sessions.find(r=>'orca_session_id:'+r.id===args[2]);const place={kind:'chat',orcaSessionId:s.id,worktreeId:s.workspaceId,hostId:'local',agent:'codex',...JSON.parse(process.env.PLACE||'{}')};return JSON.stringify({ok:true,result:{places:[place]}})}if(exe!=='orca'||args[0]!=='worktree'||args[1]!=='list')throw Error('unexpected host request');const worktrees=args[2]==='--repo'?trees.filter(t=>'id:'+t.repoId===args[3]):trees;return JSON.stringify({ok:true,result:{worktrees,truncated:false,hostScope:{hostIds:['local'],omittedHostIds:[]}}})}",
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const env={ORCA_AGENT_SESSION_ID:manager.id,SystemRoot:process.env.SystemRoot,USERPROFILE:home,HOME:home,APPDATA:app,CODEX_HOME:ctx.codex,
  CODEX_THREAD_ID:variant==='无权'?dev.thread:manager.thread,NODE_OPTIONS:'--require="' +host.split(path.sep).join('/')+'"'}
 const artifacts=()=>{
  const files=['从对话派单表.json','从对话派单表.md','主从对话.md','派单入口.md'].map(name=>fs.readFileSync(path.join(ctx.center,'management',name)))
  return [...files.map(b=>hash(b)),hash(JSON.stringify(JSON.parse(files[0]).rows.map(r=>r.history)))]
 }
 return {home,parent,artifacts,ctx,sessions,trees,hostEnv:env}
}
import {pack,unpack} from '../../scripts/transfer/offline-zip.mjs'
import {archiveOf} from '../../scripts/transfer/bootstrap.mjs'
function cli(x,args,success=true,cwd=x.home,env=x.hostEnv){
 const r=spawnSync(process.execPath,['--no-warnings',x.entry??path.join(skill,'scripts/keeper.mjs'),...args],{encoding:'utf8',cwd,env,maxBuffer:16*1024*1024})
 assert.ok(!r.stderr.includes('[network]'))
 assert.equal(r.status,success?0:1,args.join(' ')+' '+r.stderr+' '+r.stdout.slice(0,150))
 return success?JSON.parse(r.stdout):r.stderr
}
function applyOffline(x,args){
 const p=cli(x,args)
 assert.deepEqual(p.conflicts,[])
 return cli(x,[...args,'--apply','--expect',p.token])
}
function sourceLab(t){
 const x=lab(t,'完整',true)
 set(x.ctx,'state/transfer/project-root.json',{schema:1,root:x.ctx.project})
 return x
}
test('离线全程 双机',t=>{
 const x=sourceLab(t)
 const receipt=cli(x,['prepare'])
 assert.equal(receipt.sessions,19)
 const pkg=unpack(fs.readFileSync(receipt.file))
 const y=sourceLab(t)
 const target=cli(y,['prepare'])
 const to=unpack(fs.readFileSync(target.file))
 const map=path.join(y.home,'map.json')
 fs.writeFileSync(map,JSON.stringify(pkg.body.sessions.map(a=>({source:a.key,target:to.body.sessions.find(b=>b.name===a.name&&b.project===a.project).key}))))
 const args=['recover','--file',receipt.file,'--map',map]
 const original=JSON.parse(fs.readFileSync(map))
 fs.writeFileSync(map,JSON.stringify(original.map((x,i)=>({...x,target:original[original.length-1-i].target}))))
 cli(y,args,false)
 fs.writeFileSync(map,JSON.stringify(original))
 const report=applyOffline(y,args)
 assert.equal(report.bindings.length,19)
 assert.equal(cli(y,args).write.length,0)
})

function fingerprint(root){
 if(!fs.existsSync(root))return []
 return fs.readdirSync(root,{recursive:true}).sort().map(file=>{
  const f=path.join(root,file),s=fs.statSync(f,{bigint:true})
  return [file,String(s.mtimeNs),s.isDirectory()?'dir':hash(fs.readFileSync(f))]
 })
}
function copySamples(t,x){
 const sample=process.env.KEEPER_SAMPLES
 const dir=path.join(x.home,'isolated')
 const index=fs.readFileSync(path.join(sample,'清单.tsv'),'utf8').trim().split(/\r?\n/).slice(1)
 mirror(path.join(sample,'样本'),dir,{recursive:true})
 const paths=fingerprint(dir).filter(r=>r[2]!=='dir')
 assert.equal(paths.length,index.length)
 for(const line of index){
  const [p,h]=line.split('\t')
  assert.equal(hash(fs.readFileSync(path.join(dir,...p.split('/').slice(1)))),h)
 }
 return dir
}
function endpoint(t,mode,source){
 const x=lab(t,'完整',true,{advanced:mode,source})
 const dir=path.join(x.home,'isolated')
 const from=path.join(dir,source?'甲盘 旧根':'乙盘 新根')
 const args=['paths','--parent',x.parent]
 const flags=['root','center','history','output','backup-output']
 if(mode){
  const advanced=path.join(dir,'分设 路径')
  args.push('--tasks',path.join(dir,'任务 分设'))
  const names=fs.readdirSync(advanced).sort()
  for(const [i,n] of names.entries())args.push('--'+flags[i],path.join(advanced,n))
 }
 const plan=applyOffline(x,args)
 const roots=plan.roots
 for(const [k,n] of Object.entries({center:'全局规则管理',workspace:'工作区',external:'外部资料',tasks:'自动任务',history:'对话完整记录',output:'迁移备份'}))
  if(roots[k]!==path.join(from,n))mirror(path.join(from,n),roots[k],{recursive:true,force:false})
 assert.equal(roots.workspace,x.ctx.project)
 assert.equal(roots.center,x.ctx.center)
 assert.equal(roots.output===roots.backup,!mode)
 const host=path.join(x.ctx.codex,'offline.cjs')
 fs.writeFileSync(host,[
  "const fs=require('node:fs'),cp=require('node:child_process')",
  "const fail=()=>{process.stderr.write('[network]');throw Error('offline')}",
  "for(const k of ['spawnSync','spawn','exec','execFile'])cp[k]=fail",
  "require('node:net').Socket.prototype.connect=fail;global.fetch=fail",
  "const run=cp.execFileSync;cp.execFileSync=(f,...a)=>['orca','powershell.exe'].includes(f)?run(f,...a):fail()",
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 x.hostEnv.NODE_OPTIONS+=' --require="'+host.split(path.sep).join('/')+'"'
 return {...x,roots,dir,from}
}
function installed(x,location=[]){
 const source=process.env.KEEPER_PACKAGE||skill
 const file=path.join(source,'scripts/transfer/install.mjs')
 const run=(...args)=>{
  const r=spawnSync(process.execPath,['--no-warnings',file,...args],{env:x.hostEnv,encoding:'utf8',cwd:x.home})
  assert.equal(r.status,0,r.stderr)
  return r.stdout.trim()
 }
 const executable=run()
 x.entry=executable
 const target=fs.realpathSync(path.join(executable,'../..'))
 assert.equal(target,path.join(x.roots.skill,'global-rule-manager'))
 assert.ok(!fs.existsSync(path.join(target,'tests')))
 const snapshot=()=>['workspace','center','history','external','tasks','backup','output'].map(k=>fingerprint(x.roots[k]))
 const before=snapshot()
 const read=()=>JSON.parse(run('--preview'))
 const original=read()
 assert.equal(original.incoming,original.previous)
 const old=path.join(target,'scripts/retired-demo.mjs')
 fs.writeFileSync(old,'throw Error("obsolete")')
 const prior=read()
 assert.notEqual(prior.previous,original.previous)
 assert.equal(prior.runtimeVerified,false)
 assert.equal(prior.differences.find(d=>d.name.endsWith('retired-demo.mjs')).effect,'仅留回退，不生效')
 run('--upgrade',prior.previous)
 assert.equal(read().previous,original.previous)
 assert.ok(!fs.existsSync(old))
 assert.deepEqual(cli(x,['paths',...location]).roots,x.roots)
 run('--rollback',prior.previous,original.previous)
 assert.ok(fs.existsSync(old))
 assert.deepEqual(cli(x,['paths',...location]).roots,x.roots)
 run('--rollback',original.previous,prior.previous)
 assert.equal(read().previous,original.previous)
 assert.deepEqual(snapshot(),before)
 return x
}
function selectData(x){
 const r=x.roots
 const guide=path.join(r.workspace,'开发/docs/导航.md')
 fs.mkdirSync(path.dirname(guide),{recursive:true})
 fs.writeFileSync(guide,'[同项目](手册.md) · [本批外部资料]('+path.join(r.external,'许可件.txt').replaceAll('\\','/')+')')
 fs.writeFileSync(path.join(r.workspace,'开发/docs/手册.md'),'合成指南')
 const items=['workspace/开发/docs/导航.md','workspace/开发/docs/手册.md','center/global/共享.txt','center/memory/组内/松果.txt','center/外置记忆/模拟组/约定.txt','center/memory/同名.txt','external/许可件.txt','tasks/示例配置.txt'].map(n=>{
  const [root,...file]=n.split('/')
  return {root,file:file.join('/'),sha256:hash(fs.readFileSync(path.join(r[root],...file))),approved:true,platform:'codex'}
 })
 set(x.ctx,'state/offline-export.json',{schema:1,items})
 const rows=JSON.parse(fs.readFileSync(path.join(r.center,'management/从对话派单表.json'))).rows
 for(const [k,project] of [['D','开发'],['Q','质检']]){
  const {key}=rows.find(o=>o.project===project&&o.name==='松果')
  fs.copyFileSync(path.join(r.center,'conversations/甲-'+k+'/松果/已确认.txt'),path.join(archiveOf(r.center,key),'memory.md'))
  if(k==='D'){
   const file='片段.txt'
   fs.mkdirSync(path.join(r.history,key))
   const f=path.join(r.history,key,file)
   fs.copyFileSync(path.join(r.history,'甲-D',file),f)
   fs.writeFileSync(path.join(r.history,'portable.json'),JSON.stringify({schema:1,items:[{key,file,sha256:hash(fs.readFileSync(f)),cut:'2025-02-01T00:00:00Z',approved:true,platform:'codex',side:'desktop'}]}))
  }
 }
}
if(process.env.KEEPER_SAMPLES)for(const advanced of [false,true])test('离线调度样本 '+(advanced?'高级':'统一'),t=>{
 const x=endpoint(t,advanced,true),y=endpoint(t,advanced,false)
 seedJobs(x)
 const extra={id:'extra',endpoint:'windows',managed:true,state:'Running',name:'受管样例'}
 x.hostEnv.TEST_WINDOWS=JSON.stringify([...JSON.parse(x.hostEnv.TEST_WINDOWS),extra,{id:'other',name:'无关',state:'Ready'}])
 installed(x)
 const cold=cli(y,['tasks'],true,y.home,{...y.hostEnv,TEST_WINDOWS:JSON.stringify([extra])}).list
 assert.equal(cold.find(d=>d.id==='extra').target,'运行中')
 const local=cli(x,['tasks']).list
 assert.equal(local.find(d=>d.id==='extra').target,'运行中')
 assert.ok(!local.some(d=>d.id==='other'));installed(y)
 selectData(x)
 y.hostEnv.TEST_WINDOWS=JSON.stringify(Array(2).fill({name:'工作记录-每日21点更新',endpoint:'windows',taskPath:'\\',managed:false,state:'Ready'}))
 if(advanced)for(const [flag,other] of [['--output',x.roots.backup],['--backup-output',x.roots.output]]){
  for(const dest of [other,path.join(other,'child'),path.dirname(other)])cli(x,['paths',flag,dest],false)
 }
 cli(x,['local-backup','--output',x.roots.output],false)
 if(advanced)for(const p of [x.roots.backup,path.join(x.roots.backup,'内层'),path.dirname(x.roots.backup)])cli(x,['prepare','--output',p],false)
 const before=x.artifacts(),newer=y.artifacts(),backup=fingerprint(x.roots.backup)
 const pkg=cli(x,['prepare'])
 assert.equal(path.dirname(pkg.file),x.roots.output)
 if(advanced)assert.deepEqual(fingerprint(x.roots.backup),backup)
 const prior=fingerprint(x.roots.output)
 const back=cli(x,['local-backup'])
 assert.equal(path.dirname(back.file),x.roots.backup)
 if(advanced)assert.deepEqual(fingerprint(x.roots.output),prior)
 const data=unpack(fs.readFileSync(pkg.file)).body
 assert.equal(data.sessions.length,10)
 assert.equal(data.sessions.filter(s=>s.name==='松果').length,2)
 assert.ok(data.sessions.some(s=>s.project==='综合'&&s.name==='调度'))
 assert.deepEqual(data.sessions.filter(x=>x.project==='调度').map(r=>r.duty).sort(),['临时执行','独立核验'].sort())
 assert.equal(pkg.taskDigest,back.taskDigest)
 assert.deepEqual(unpack(fs.readFileSync(back.file)).body.automation,data.automation)
 assert.equal(data.extras.length,8)
 assert.match(data.extras.find(x=>x.file.endsWith('导航.md')).text,/\{\{external\}\}\/许可件.txt/)
 assert.equal(data.history.length,1)
 assert.deepEqual(x.artifacts(),before)
 const all=JSON.stringify(data)+data.items.map(o=>Buffer.from(o.data,'base64').toString()).join('\n')
 for(const line of fs.readFileSync(path.join(process.env.KEEPER_SAMPLES,'清单.tsv'),'utf8').trim().split(/\r?\n/)){
  const [p,,type]=line.split('\t')
  if(['禁带','范围外','输出禁收'].includes(type)||p.includes('甲-X/松果'))assert.ok(!all.includes(fs.readFileSync(path.join(x.dir,...p.split('/').slice(1)),'utf8').trim()),p)
 }
 const file=path.join(y.dir,'另选 输入','手选.zip')
 fs.copyFileSync(pkg.file,file)
 fs.renameSync(x.dir,x.dir+'.offline')
 const args=['recover','--file',file]
 const old=fingerprint(y.home)
 assert.equal(cli(y,['verify',file]).ok,true)
 const p=cli(y,args)
 assert.deepEqual(fingerprint(y.home),old)
 assert.equal(p.retained.length,2)
 assert.equal(p.projectFiles.length,2)
 assert.ok(p.projectFiles.every(f=>f.ref.startsWith('{{workspace}}/开发/docs/')&&f.action==='拟建'))
 assert.equal(p.pending.length,data.sessions.length)
 assert.equal(p.tasks.length,definitions().length+2)
 assert.equal(p.tasks.find(r=>r.id==='daily').target,'同名冲突')
 assert.equal(p.tasks.find(r=>r.id==='daily').origin,'运行中')
 assert.equal(p.tasks.find(r=>r.id==='summary').originReceipt.status,'failed')
 cli(y,[...args,'--parent',path.join(y.home,'new')],false)
 assert.equal(p.independentHistory,1)
 const bytes=fs.readFileSync(file)
 const bad=Buffer.from(bytes)
 bad[80]^=1
 fs.writeFileSync(file,bad)
 cli(y,[...args,'--apply','--expect',p.token],false)
 assert.deepEqual(fs.readFileSync(file),bad)
 fs.writeFileSync(file,bytes)
 const original=path.join(y.roots.external,'许可件.txt')
 const manual=fs.readFileSync(original)
 const next=cli(y,args)
 fs.appendFileSync(original,'manual')
 cli(y,[...args,'--apply','--expect',next.token],false)
 assert.ok(fs.readFileSync(original,'utf8').endsWith('manual'))
 fs.writeFileSync(original,manual)
 const final=cli(y,args)
 assert.equal(cli(y,[...args,'--apply','--expect',final.token]).source,pkg.version)
 const restart=cli(y,args)
 assert.ok(restart.projectFiles.every(f=>f.action==='复用'))
 const nav=fs.readFileSync(path.join(y.roots.workspace,'开发/docs/导航.md'),'utf8')
 assert.ok(nav.includes('{{external}}/许可件.txt')&&nav.includes('(手册.md)')&&!nav.includes(x.dir))
 const platform=path.join(path.dirname(y.entry),'transfer/offline-codex.mjs')
 const originalAdapter=fs.readFileSync(platform)
 fs.renameSync(platform,platform+'.disabled')
 assert.equal(cli(y,['verify',file]).ok,true)
 assert.match(cli(y,['prepare'],false),/平台/)
 fs.writeFileSync(platform,'throw Error("broken")')
 assert.equal(cli(y,['verify',file]).ok,true)
 assert.match(cli(y,['prepare'],false),/平台/)
 fs.writeFileSync(platform,originalAdapter)
 const tasks=cli(y,['tasks']).list
 assert.equal(tasks.length,p.tasks.length)
 assert.equal(tasks.find(d=>d.id==='extra').origin,'运行中')
 assert.equal(tasks.find(d=>d.id==='extra').target,'未登记')
 for(const [id,status] of [['memory','completed'],['summary','failed'],['briefing',undefined]]){
  const r=tasks.find(x=>x.id===id)
  assert.equal(r.originReceipt?.status,status);assert.equal(r.actual.exit,null)
  assert.ok(r.requires.includes('需重配凭据'))
 }
 for(const op of ['enable','run'])cli(y,['task','daily',op,'--confirmed'],false)
 assert.equal(cli(y,['tasks','summary']).list.length,1)
 assert.equal(tasks.find(r=>r.id==='briefing').originReceipt,null)
 for(const r of data.automation.rows)for(const f of r.files){
  assert.notEqual(f.name,'config/extra.json')
  assert.equal(hash(fs.readFileSync(path.join(y.roots.tasks,'待重接',r.endpoint,r.id,f.name))),f.sha256)
 }
 assert.equal(hash(fs.readFileSync(path.join(y.roots.tasks,'定时任务清单.md'))),data.automation.t01.sha256)
 const brief=cli({...y,entry:path.join(path.dirname(y.entry),'briefing/collect.mjs')},[])
 assert.equal(brief.taskReview.list.find(d=>d.id==='extra').origin,'运行中')
 assert.equal(brief.taskReview.t01,data.automation.t01.sha256)
 assert.equal(brief.taskReview.list.find(r=>r.id==='summary').originReceipt.status,'failed')
 const dest=unpack(fs.readFileSync(cli(y,['prepare']).file)).body
 assert.equal(dest.sessions.length,data.sessions.length+1)
 assert.ok(dest.sessions.some(s=>s.name==='青芽'&&s.project==='调度'&&s.nonBusiness&&s.manager==='综合/调度'))
 const map=path.join(y.home,'map.json')
 const links=data.sessions.map(a=>({source:a.key,target:dest.sessions.find(b=>b.name===a.name&&b.project===a.project).key}))
 fs.writeFileSync(map,JSON.stringify(links))
 const mapped=[...args,'--map',map]
 const rebound=applyOffline(y,mapped)
 assert.equal(rebound.bindings.length,data.sessions.length)
 assert.equal(cli(y,mapped).write.length,0)
 const open=(project,ok=true)=>{
  const a=y.sessions.find(x=>x.name==='松果'&&x.workspaceId.startsWith(project+'::'))
  return cli(y,['context'],ok,path.join(y.ctx.project,project),{...y.hostEnv,CODEX_THREAD_ID:a.thread,ORCA_AGENT_SESSION_ID:a.id})
 }
 for(const [letter,project] of [['D','开发'],['Q','质检']]){
  const read=open(project)
  assert.equal(read.history.length,letter==='D'?1:0)
  const original=fs.readFileSync(path.join(x.dir+'.offline','甲盘 旧根/全局规则管理/conversations/甲-'+letter+'/松果/已确认.txt'))
  assert.deepEqual(fs.readFileSync(read.files.find(f=>f.endsWith('memory.md'))),original)
 }
 const independent=path.join(y.ctx.center,'state/offline',pkg.version,'catalog.json')
 fs.renameSync(independent,independent+'.missing')
 open('开发',false)
 fs.renameSync(independent+'.missing',independent)
 open('开发')
 const policy=path.join(y.ctx.center,'global/management.json'),bytesBefore=fs.readFileSync(policy)
 const race=path.join(y.home,'edit.cjs')
 fs.writeFileSync(race,"const fs=require('node:fs'),read=fs.readFileSync;fs.readFileSync=(f,...a)=>{const b=read(f,...a);if(f==="+JSON.stringify(independent)+"){const p="+JSON.stringify(policy)+";fs.writeFileSync(p,JSON.stringify({...JSON.parse(read(p)),access:'denied'}))}return b}")
 const beforeOptions=y.hostEnv.NODE_OPTIONS
 y.hostEnv.NODE_OPTIONS+=' --require="'+race.split(path.sep).join('/')+'"'
 open('开发',false)
 assert.equal(JSON.parse(fs.readFileSync(policy)).access,'denied')
 fs.writeFileSync(policy,bytesBefore);y.hostEnv.NODE_OPTIONS=beforeOptions
 const stop=['offline-revoke','--confirmed','--source',pkg.version,'--target']
 const d=dest.sessions.find(r=>r.project==='开发'&&r.name==='松果')
 fs.renameSync(independent,independent+'.missing')
 assert.match(cli(y,[...stop,d.key],false),/撤销已保留/)
 fs.renameSync(independent+'.missing',independent)
 open('开发',false);open('质检')
 cli(y,[...stop,d.key]);cli(y,[...stop,d.key])
 open('开发',false);open('质检')
 fs.renameSync(independent,independent+'.missing')
 assert.match(cli(y,[...stop,'all'],false),/撤销已保留/)
 fs.renameSync(independent+'.missing',independent)
 open('质检',false)
 cli(y,[...stop,'all']);open('质检',false)
 cli(y,mapped,false)
 assert.deepEqual(y.artifacts(),newer)
 assert.equal(hash(fs.readFileSync(file)),pkg.sha256)
 t.diagnostic(JSON.stringify({advanced,identities:data.sessions.map(r=>[r.project,r.name,r.manager,r.duty,r.pair]),newcomer:'调度/青芽',excluded:'X',taskAudit:p.tasks.map(r=>[r.endpoint,r.id,r.origin,r.target,r.originReceipt?.status]),sha256:pkg.sha256,items:pkg.items,linked:rebound.bindings.length,retained:p.retained.length,history:pkg.history,network:0}))
})

test('离线缺证、跨端及原生位置冲突阻断，保全原历史',t=>{
 const x=sourceLab(t),old=x.artifacts()
 for(const p of [{agent:'claude'},{isArchived:true},{worktreeId:'other'},{orcaSessionId:'other'}]){
  cli(x,['prepare'],false,x.home,{...x.hostEnv,PLACE:JSON.stringify(p)})
 }
 const f=path.join(x.ctx.center,'management/从对话派单表.json')
 const bytes=fs.readFileSync(f)
 for(const change of [{path:'wrong'},{projectId:'wrong'},{managerKey:'wrong'},{requester:'测试',delegated:true},{business:1},{shared:'true'}]){
  const copy=JSON.parse(bytes)
  Object.assign(copy.rows[0],change)
  fs.writeFileSync(f,JSON.stringify(copy))
  cli(x,['prepare'],false)
  assert.deepEqual(JSON.parse(fs.readFileSync(f)),copy)
 }
 fs.writeFileSync(f,bytes)
 assert.deepEqual(x.artifacts(),old)
 const no=lab(t,'无权',true)
 set(no.ctx,'state/transfer/project-root.json',{schema:1,root:no.ctx.project})
 cli(no,['prepare'],false)
})

import {blankLedger,definitions} from '../../scripts/automation/bundle.mjs'
function seedJobs(x){
 const root=x.roots.tasks
 const put=(n,b)=>{
  const f=path.resolve(root,n)
  fs.mkdirSync(path.dirname(f),{recursive:true})
  fs.writeFileSync(f,b)
  return hash(b)
 }
 const ledgerSha256=put(x.sameLedger||'定时任务清单.md',blankLedger().toString()+'\n人工工单不可删\n')
 const defs=definitions()
 const items=[...defs,{...defs.find(r=>r.id==='compact'),endpoint:'codex'}].map(({id,endpoint,time,timezone})=>{
  const prefix='jobs/'+endpoint+'/'+id+'/'
  const docs=[
   ['script','bin/main.mjs',"import './lib/helper.mjs'\nthrow Error('不得执行')"],
   ['dependency','bin/lib/helper.mjs','export const mode=0'],
   ['config','config/plan.json','{"limit":3}'],
   ['dedupe','state/last.json','{"period":"2026-01-01","count":1}'],
   ['config','config/extra.json','{"password":"excluded-demo"}']
  ]
  if(id!=='briefing')docs.push(['receipt','state/result.json',JSON.stringify({status:id==='summary'?'failed':'completed',at:'2026-01-01T00:10:00+08:00'})])
  return {id,endpoint,time,timezone,approved:true,version:'v2',enabled:true,exceptions:['节假日待复核'],entry:'bin/main.mjs',args:['--dry'],requires:['Node','需重配凭据'],
   files:docs.map(([kind,name,data])=>({name,kind,sha256:put(prefix+name,data)}))}
 })
 put('迁移范围.json',JSON.stringify({schema:1,items,ledgerSha256}))
 x.hostEnv.TEST_WINDOWS=JSON.stringify([{name:'工作记录-每日21点更新',endpoint:'windows',taskPath:'\\',managed:false,state:'Running'}])
}

if(process.env.KEEPER_TEST_VOLUME&&process.env.KEEPER_SAMPLES)for(const advanced of [false,true])
test('跨卷真包与唯一安装链接 '+(advanced?'高级':'统一'),t=>{
 const x=endpoint(t,advanced,true),old=endpoint(t,advanced,false)
 seedJobs(x)
 installed(x);installed(old)
 const out=cli(x,['prepare']),volume=process.env.KEEPER_TEST_VOLUME
 assert.notEqual(path.parse(x.home).root,path.parse(volume).root)
 const tmp=fs.mkdtempSync(path.join(volume,'keeper-transfer-'))
 t.after(async()=>{
  const real=fs.realpathSync.native(tmp)
  assert.equal(path.dirname(real),volume)
  assert.match(path.basename(real),/^keeper-transfer-[\w-]{6}$/)
  await fs.promises.rm(real,{recursive:true,maxRetries:3})
 })
 const file=path.join(tmp,'本人选择.zip')
 fs.copyFileSync(out.file,file)
 fs.renameSync(x.dir,x.dir+'.offline')
 const parent=path.join(tmp,'中文 总根')
 const args=['recover','--file',file,'--parent',parent]
 if(advanced)args.push('--tasks',path.join(tmp,'任务 专用'),'--output',path.join(tmp,'迁移'),'--backup-output',path.join(tmp,'备份'))
 const link=fs.realpathSync.native(old.entry),stamp=fingerprint(old.home)
 assert.match(cli(old,args,false),/入口冲突/)
 assert.deepEqual(fingerprint(old.home),stamp)
 assert.equal(fs.realpathSync.native(old.entry),link)
 assert.ok(!fs.existsSync(parent))
 const y=lab(t,'完整',true)
 y.entry=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/keeper.mjs')
 const initial=fingerprint(y.home)
 const plan=cli(y,args)
 assert.ok(!fs.existsSync(parent))
 assert.deepEqual(fingerprint(y.home),initial)
 const result=cli(y,[...args,'--apply','--expect',plan.token])
 y.roots=result.roots
 assert.equal(result.source,out.version)
 assert.equal(fs.readdirSync(y.roots.workspace).length,6)
 assert.deepEqual(fs.readdirSync(parent).sort(),['AI管家','codex'])
 assert.equal(fs.readdirSync(path.join(parent,'AI管家')).length,advanced?4:6)
 // 目标卷只有离线文件，没有本机注册。原宿主仍报旧项目，不能拿它作为新卷身份。
 assert.match(cli(y,['paths'],false),/候选|待核/)
 y.hostEnv={...y.hostEnv,CODEX_THREAD_ID:'',ORCA_AGENT_SESSION_ID:''}
 assert.match(cli(y,args,false),/不能选择平台/)
 args.push('--offline-codex')
 installed(y,['--offline-codex','--parent',parent])
 assert.equal(cli(y,args).write.length,0)
 assert.equal(cli(y,['tasks','summary']).list[0].originReceipt.status,'failed')
 assert.equal(cli(y,['verify',file]).taskDigest,out.taskDigest)
 assert.equal(fs.realpathSync.native(y.entry),path.join(y.roots.skill,'global-rule-manager/scripts/keeper.mjs'))
 const b=unpack(fs.readFileSync(file)).body.automation
 for(const r of b.rows)for(const f of r.files){
  const actual=path.join(y.roots.tasks,'待重接',r.endpoint,r.id,f.name)
  assert.equal(hash(fs.readFileSync(actual)),f.sha256)
 }
 const conflict=path.join(y.roots.tasks,'定时任务清单.md')
 fs.appendFileSync(conflict,'manual')
 const again=cli(y,args)
 assert.ok(again.conflicts.includes(conflict))
 cli(y,[...args,'--apply','--expect',again.token],false)
 assert.ok(fs.readFileSync(conflict,'utf8').endsWith('manual'))
 t.diagnostic(JSON.stringify({advanced,taskFiles:b.rows.flatMap(r=>r.files).length,taskDigest:b.sha256,mutation:0}))
})

if(process.env.KEEPER_SAMPLES)test('实装双向反查登记和原生主线程，双缺及同名对不产生包',t=>{
 const x=endpoint(t,false,true)
 installed(x)
 const file=path.join(x.ctx.center,'management/从对话派单表.json'),old=fs.readFileSync(file)
 const pkg=cli(x,['prepare']),before=fingerprint(x.roots.output)
 assert.equal(pkg.sessions,10)
 const host=path.join(x.hostEnv.APPDATA,'orca/agent-session-domain.db')
 const change=(name,remove)=>{
  const db=new DatabaseSync(host)
  try{
   if(remove){for(const a of remove)db.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(a.session_id,a.record_json);return}
   const found=db.prepare('SELECT * FROM agent_session_records').all().filter(r=>x.sessions.some(s=>s.id===r.session_id&&s.name===name&&s.provider==='codex'))
   for(const a of found)db.prepare('DELETE FROM agent_session_records WHERE session_id=?').run(a.session_id)
   return found
  }finally{db.close()}
 }
 for(const name of ['纸舟核验','松果']){
  const doc=JSON.parse(old)
  doc.rows=doc.rows.filter(r=>r.name!==name)
  fs.writeFileSync(file,JSON.stringify(doc))
  cli(x,['prepare'],false)
  const removed=change(name)
  assert.equal(removed.length,name==='松果'?2:1)
  for(const op of ['prepare','local-backup'])assert.match(cli(x,[op],false),/待核|缺失/)
  fs.writeFileSync(file,old)
  cli(x,['prepare'],false)
  change(name,removed)
  assert.deepEqual(fingerprint(x.roots.output),before)
  t.diagnostic(name+' 双缺和单缺拒绝，原包不变')
 }
 const inject=path.join(x.home,'change.cjs')
 fs.writeFileSync(inject,[
  "const cp=require('node:child_process'),exec=cp.execFileSync;let n=0",
  "cp.execFileSync=(f,a,...z)=>{if(f==='orca'&&a[0]==='worktree'&&++n===3){const db=new (require('node:sqlite').DatabaseSync)("+JSON.stringify(host)+");db.prepare('DELETE FROM agent_session_records WHERE session_id=?').run("+JSON.stringify(x.sessions.find(r=>r.name==='纸舟核验').id)+");db.close();process.stderr.write('hit ')}return exec(f,a,...z)}",
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const saved=fs.readFileSync(host)
 assert.match(cli(x,['prepare'],false,x.home,{...x.hostEnv,NODE_OPTIONS:x.hostEnv.NODE_OPTIONS+' --require="'+inject.split(path.sep).join('/')+'"'}),/hit /)
 assert.deepEqual(fingerprint(x.roots.output),before)
 fs.writeFileSync(host,saved)
 assert.equal(cli(x,['local-backup']).sessions,10)
})

if(process.env.KEEPER_TEST_VOLUME&&process.env.KEEPER_SAMPLES)test('同用户跨卷交接、故障保全、试恢复及反向切回',t=>{
 const x=lab(t,'完整',true,{source:true,same:true})
 set(x.ctx,'state/transfer/project-root.json',{schema:1,root:x.ctx.project})
 const desk=path.join(x.home,'Desktop')
 x.roots={tasks:path.join(desk,'工作积累/工作记录自动更新')}
 const main=x.sameLedger=path.join(desk,'注意事项/通用/定时任务清单.md')
 seedJobs(x)
 const alias=path.join(desk,'本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 fs.mkdirSync(path.dirname(alias),{recursive:true})
 fs.linkSync(main,alias)
 x.hostEnv.TEST_WINDOWS='[]'
 const source=process.env.KEEPER_PACKAGE||skill
 const run=spawnSync(process.execPath,['--no-warnings',path.join(source,'scripts/transfer/install.mjs')],{env:x.hostEnv,encoding:'utf8',cwd:x.home})
 assert.equal(run.status,0,run.stderr)
 x.entry=run.stdout.trim()
 const volume=process.env.KEEPER_TEST_VOLUME
 assert.notEqual(path.parse(x.home).root,path.parse(volume).root)
 const tmp=fs.mkdtempSync(path.join(volume,'keeper-transfer-'))
 t.after(async()=>{
  const real=fs.realpathSync.native(tmp)
  assert.equal(path.dirname(real),volume)
  assert.match(path.basename(real),/^keeper-transfer-[\w-]{6}$/)
  await fs.promises.rm(real,{recursive:true,maxRetries:3})
 })
 const original=fs.realpathSync.native(x.entry),before=x.artifacts()
 const pkg=cli(x,['local-backup'])
 for(const step of ['bind','link','config','foreign','success']){
  const parent=path.join(tmp,step==='foreign'?'保留 外改':'新 总根')
  const args=['handover','--file',pkg.file,'--parent',parent]
  const old=fingerprint(x.home),preview=cli(x,args)
  assert.equal(preview.allowed,false)
  assert.equal(preview.ledger.links,2)
  assert.deepEqual(fingerprint(x.home),old)
  assert.ok(!fs.existsSync(parent))
  const r=spawnSync(process.execPath,['--no-warnings',path.join(skill,'tests/support/handover-run.mjs')],{encoding:'utf8',cwd:x.home,env:{...x.hostEnv,STEP:step,ENTRY:x.entry,FILE:pkg.file,PARENT:parent,TOKEN:preview.token}})
  assert.equal(r.status,0,r.stderr)
  assert.equal(fs.realpathSync.native(x.entry),original)
  assert.deepEqual(x.artifacts(),before)
  assert.equal(fs.statSync(main).ino,fs.statSync(alias).ino)
  if(step!=='foreign')assert.ok(!fs.existsSync(parent))
  if(step==='foreign')assert.match(fs.readFileSync(path.join(parent,'AI管家/自动任务/定时任务清单.md'),'utf8'),/manual$/)
  t.diagnostic(step+' 真实文件与联接回退、旧四件和双入口保留，宿主及互斥模拟')
 }
})

if(process.env.KEEPER_SAMPLES)test('异端 X 无本端依据，改报端别并去掉派单不能排除本端在用成员',t=>{
 const x=endpoint(t,false,true)
 const install=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
 const res=spawnSync(process.execPath,['--no-warnings',install],{encoding:'utf8',cwd:x.home,env:x.hostEnv})
 assert.equal(res.status,0,res.stderr)
 x.entry=res.stdout.trim()
 const table=path.join(x.ctx.center,'management/从对话派单表.json'),original=fs.readFileSync(table)
 const doc=JSON.parse(original),m=doc.rows.find(r=>r.name==='纸舟核验')
 const host=path.join(x.hostEnv.APPDATA,'orca/agent-session-domain.db'),old=fs.readFileSync(host)
 const baseline=cli(x,['prepare'])
 assert.equal(baseline.sessions,10)
 assert.ok(baseline.skipped.includes('异端隔离'))
 const before=fingerprint(x.roots.output)
 const db=new DatabaseSync(host)
 assert.equal(db.prepare("UPDATE agent_session_records SET record_json=json_set(record_json,'$.provider','claude') WHERE session_id=?").run(m.id).changes,1)
 db.close()
 fs.writeFileSync(table,JSON.stringify({...doc,rows:doc.rows.filter(r=>r.id!==m.id)}))
 for(const op of ['prepare','local-backup'])assert.match(cli(x,[op],false),/端别冲突/)
 assert.deepEqual(fingerprint(x.roots.output),before)
 fs.writeFileSync(table,original)
 cli(x,['prepare'],false)
 fs.writeFileSync(host,old)
 assert.equal(cli(x,['local-backup']).sessions,10)
})
test('同用户原位无布局 T01 硬链接、计划与早报同源，资料缺失与只读校验分开',t=>{
 const y=sourceLab(t)
 const install=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
 const res=spawnSync(process.execPath,['--no-warnings',install],{encoding:'utf8',cwd:y.home,env:y.hostEnv})
 assert.equal(res.status,0,res.stderr)
 y.entry=res.stdout.trim()
 const main=path.join(y.home,'Desktop/注意事项/通用/定时任务清单.md')
 const alias=path.join(y.home,'Desktop/本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 fs.mkdirSync(path.dirname(alias),{recursive:true})
 fs.linkSync(main,alias)
 const extra={taskPath:'\\演练\\',name:'工作记录-每日21点更新',id:'extra',endpoint:'windows',managed:true,state:'Running'}
 y.hostEnv.TEST_WINDOWS=JSON.stringify([extra])
 const brief=()=>cli({...y,entry:path.join(path.dirname(y.entry),'briefing/collect.mjs')},[]).taskReview
 const status=()=>cli(y,['tasks'])
 const unapproved=cli(y,['local-backup'])
 for(const row of [unapproved,cli(y,['verify',unapproved.file])]){
  assert.equal(row.readable,true);assert.equal(row.complete,false)
  assert.equal(row.taskItems,0);assert.equal(row.t01,null);assert.equal(row.taskComplete,false)
 }
 y.roots={tasks:path.join(y.home,'Desktop/工作积累/工作记录自动更新')}
 y.sameLedger=main;seedJobs(y)
 y.hostEnv.TEST_WINDOWS=JSON.stringify([extra])
 const out=cli(y,['local-backup'])
 const automation=unpack(fs.readFileSync(out.file)).body.automation
 assert.equal(cli(y,['prepare']).taskComplete,false)
 const digest=obj=>hash(JSON.stringify(obj))
 for(const [issue,edit] of [
  ['缺执行脚本',(_,r)=>r.files=[]],
  ['缺核准资料',a=>a.rows=a.rows.filter(r=>r.id!=='daily')],
  ['缺独立部署观测',a=>a.observed=[]],
  ['T01 缺行',a=>a.t01.text=a.t01.text.split('\n').filter(l=>!l.includes(' daily | windows')).join('\n')],
  ['周期或时刻',a=>a.t01.text=a.t01.text.replace('每天 21:00','每天 未定')],
  ['定义与计划',(_,r)=>r.timezone='UTC'],
  ...['dependency','config','receipt','dedupe'].map((kind,i)=>[['依赖文件','分项配置','来源回执','去重记录'][i],(_,r)=>r.files=r.files.filter(f=>f.kind!==kind)])
 ]){
  const s=unpack(fs.readFileSync(out.file)),a=s.body.automation
  a.issues=[]
  edit(a,a.rows.find(r=>r.id==='daily'&&r.endpoint==='windows'))
  a.t01.sha256=hash(a.t01.text)
  const {sha256,...raw}=a
  a.sha256=digest(raw);s.sha256=digest(s.body)
  const file=path.join(y.home,'proof.zip')
  fs.writeFileSync(file,pack(s))
  const v=cli(y,['verify',file])
  assert.equal(v.readable,true);assert.equal(v.taskComplete,false)
  assert.ok(v.taskIssues.some(i=>i.includes(issue)),issue+JSON.stringify(v.taskIssues))
  if(issue==='缺执行脚本'){
   const z=sourceLab(t)
   const preview=cli(z,['recover','--file',file,'--parent',path.join(z.home,'临时预演')])
   assert.deepEqual(preview.taskIssues,v.taskIssues)
   assert.equal(preview.taskComplete,false)
  }
 }
 assert.equal(automation.observed.find(d=>d.id==='extra').origin,'运行中')
 for(const data of [status(),brief(),brief()]){
  assert.equal(data.t01,hash(fs.readFileSync(alias)))
  assert.equal(data.list.find(d=>d.id==='extra').target,'运行中')
  assert.equal(data.list.find(d=>d.id==='memory').originReceipt.status,'completed')
  assert.equal(data.list.find(d=>d.id==='summary').originReceipt.status,'failed')
  assert.equal(data.list.find(d=>d.id==='briefing').originReceipt,null)
 }
 y.hostEnv.TEST_WINDOWS='bad-response'
 assert.ok(brief().issues.some(i=>i.includes('不可用')))
 fs.linkSync(main,alias+'.third')
 assert.ok(brief().issues.some(i=>i.includes('待核')))
 cli(y,['tasks'],false);cli(y,['local-backup'],false)
})

if(process.env.KEEPER_SAMPLES)test('实装端别变化各轮重验和旧包保全',t=>{
 const x=endpoint(t,false,true)
 const install=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
 const r=spawnSync(process.execPath,['--no-warnings',install],{encoding:'utf8',cwd:x.home,env:x.hostEnv})
 assert.equal(r.status,0,r.stderr)
 x.entry=r.stdout.trim()
 const host=path.join(x.hostEnv.APPDATA,'orca/agent-session-domain.db')
 const table=path.join(x.ctx.center,'management/从对话派单表.json')
 const hostBytes=fs.readFileSync(host),dispatch=fs.readFileSync(table)
 const inject=path.join(x.home,'both.cjs'),count=path.join(x.home,'read.txt')
 fs.writeFileSync(inject,[
  "const cp=require('node:child_process'),exec=cp.execFileSync,fs=require('node:fs');let n=0",
  "cp.execFileSync=(f,a,...z)=>{if(f==='orca'&&a[0]==='worktree'&&!a.includes('--repo')){fs.writeFileSync(process.env.COUNT,String(++n));if(n===Number(process.env.FAIL_AT)){",
  "const file=process.env.TABLE,q=JSON.parse(fs.readFileSync(file)),r=q.rows.find(x=>x.name==='纸舟核验');q.rows=q.rows.filter(x=>x!==r);fs.writeFileSync(file,JSON.stringify(q));",
  "const db=new (require('node:sqlite').DatabaseSync)(process.env.DB);db.prepare('UPDATE agent_session_records SET record_json=json_set(record_json,\\'$.provider\\',\\'claude\\') WHERE session_id=?').run(r.id);db.close();process.stderr.write('dualhit ')",
  "}}return exec(f,a,...z)};require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const env={...x.hostEnv,COUNT:count,TABLE:table,DB:host,NODE_OPTIONS:x.hostEnv.NODE_OPTIONS+' --require="'+inject.split(path.sep).join('/')+'"'}
 for(const op of ['prepare','local-backup']){
  cli(x,[op],true,x.home,env)
  const n=Number(fs.readFileSync(count))
  assert.ok(n>=4)
  const before=fingerprint(x.roots.output)
  for(let i=1;i<=n;i++){
   const err=cli(x,[op],false,x.home,{...env,FAIL_AT:String(i)})
   assert.match(err,/dualhit/)
   assert.deepEqual(fingerprint(x.roots.output),before)
   fs.writeFileSync(host,hostBytes);fs.writeFileSync(table,dispatch)
  }
  t.diagnostic(op+' 独立跨进程切换端别并去掉派单，命中并拒绝 '+n+'/'+n+'，所有输出原封保留')
 }
})

test('无布局安装包 00:10 包装与 T01 同端唯一跨查询、早报、双包',t=>{
 const x=sourceLab(t)
 const runner=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
 const result=spawnSync(process.execPath,['--no-warnings',runner],{encoding:'utf8',cwd:x.home,env:x.hostEnv})
 assert.equal(result.status,0,result.stderr)
 x.entry=result.stdout.trim()
 const cwd=path.dirname(path.dirname(fs.realpathSync.native(x.entry)))
 const entry=path.join(cwd,'scripts/briefing/experience-summary.mjs')
 const main=path.join(x.home,'Desktop/注意事项/通用/定时任务清单.md')
 fs.renameSync(main,main+'.initial')
 const args="-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command \"$ErrorActionPreference='Stop'; & '"+process.execPath+"' --no-warnings '"+entry+"' --write; exit $LASTEXITCODE\""
 const row={name:'全局规则管理-每日经验总结',exe:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
  cwd,args,count:1,state:'Ready',daily:true,timezone:'China Standard Time',time:'00:10',taskPath:'\\',managed:false,endpoint:'windows'}
 const read=()=>[cli(x,['tasks']),cli({...x,entry:path.join(cwd,'scripts/briefing/collect.mjs')},[]).taskReview]
 const both=(expected,conflict=false)=>{
  const before=fs.existsSync(main)&&hash(fs.readFileSync(main))
  for(const data of read()){
   const summary=data.list.find(r=>r.id==='summary')
   assert.equal(summary.target,expected)
   if(conflict)assert.ok(summary.issues.includes('T01 重复'))
  }
  for(const op of ['prepare','local-backup']){
   const pkg=cli(x,[op]),b=unpack(fs.readFileSync(pkg.file)).body.automation
   const verified=cli(x,['verify',pkg.file])
   assert.ok(verified.ok)
   assert.equal(b.observed.find(r=>r.id==='summary').origin,expected)
   assert.equal(verified.taskComplete,false)
   if(!before){assert.equal(verified.taskItems,0);assert.equal(verified.t01,null)}
   if(conflict)assert.ok(verified.taskIssues.some(z=>z.includes('T01 重复')))
  }
  assert.equal(fs.existsSync(main)&&hash(fs.readFileSync(main)),before)
 }
 x.hostEnv.TEST_WINDOWS=JSON.stringify([row])
 both('配置不一致')
 x.roots={tasks:path.join(x.home,'Desktop/工作积累/工作记录自动更新')}
 x.sameLedger=main;seedJobs(x)
 x.hostEnv.TEST_WINDOWS=JSON.stringify([row])
 both('已登记')
 cli(x,['task','summary','run','--confirmed'],false)
 const old=fs.readFileSync(main),index=path.join(x.roots.tasks,'迁移范围.json'),initial=fs.readFileSync(index)
 fs.appendFileSync(main,'\n| 别名 | 05:00 | summary | windows |\n人工备注')
 fs.writeFileSync(index,JSON.stringify({...JSON.parse(initial),ledgerSha256:hash(fs.readFileSync(main))}))
 both('配置不一致',true)
 fs.writeFileSync(main,old);fs.writeFileSync(index,initial)
 x.hostEnv.TEST_WINDOWS=JSON.stringify([{...row,args:args+'\n'}])
 both('配置不一致')
 x.hostEnv.TEST_WINDOWS=JSON.stringify([row])
 assert.ok(read().every(d=>d.list.find(r=>r.id==='summary').target==='已登记'))
 t.diagnostic('清单缺失、已核、追加同端重复、包装尾随、还原后重启均核对；未执行任务')
})

test('记录导航按主线程绑定，重启、失效和无档不补造',t=>{
 const x=endpoint(t,false,true)
 installed(x)
 const cwd=path.join(x.roots.workspace,'综合')
 const call=(args,ok=true)=>cli(x,args,ok,cwd)
 const p=call(['records'])
 assert.equal(p.bound,false)
 assert.ok(!fs.existsSync(p.folder))
 assert.match(p.folder,/Codex.*综合.*综合-[a-f0-9]{20}$/)
 call(['records','--apply','--expect',p.token])
 const q=call(['records'])
 assert.equal(q.pending.length,0)
 assert.equal(q.bound,true)
 assert.equal(q.permissionGranted,false)
 assert.equal(q.staticPresent,false)
 assert.ok(!fs.existsSync(path.join(p.folder,'截断备份/server')))
 fs.writeFileSync(path.join(p.folder,'对话记录/history.jsonl'),'{}\n')
 assert.equal(call(['records']).staticPresent,true)
 assert.equal(call(['resume']).mode,'unavailable')
 const source=path.join(p.folder,'来源.json')
 const old=fs.readFileSync(source)
 fs.writeFileSync(source,Buffer.from('{}'))
 call(['records'],false)
 fs.writeFileSync(source,old)
 assert.equal(call(['records']).bound,true)
 cli(x,['records'],false,cwd,{...x.hostEnv,ORCA_AGENT_SESSION_ID:'someone-else'})
})

if(process.env.KEEPER_SAMPLES)test('实装外置唯一原件随包，换根只作待核资料，拒绝双路径和缓存授权',t=>{
 const x=endpoint(t,false,true),y=endpoint(t,true,false)
 for(const lab of [x,y]){
  const install=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
  const r=spawnSync(process.execPath,['--no-warnings',install],{encoding:'utf8',cwd:lab.home,env:lab.hostEnv})
  assert.equal(r.status,0,r.stderr)
  lab.entry=r.stdout.trim()
  assert.equal(fs.realpathSync(lab.entry),path.join(lab.roots.skill,'global-rule-manager/scripts/keeper.mjs'))
 }
 const group='开发与质检',docs=['规则','注意事项'].map((kind,i)=>{
  const name=group+kind+'.md',file='外置记忆/'+group+'/'+name
  const text='# '+kind+'\n## 样例\n### 共享 '+(i?'experience check1':'rule flow1')+' group\n- 要点：合成条目'+i+'\n完整详情仅此一份'+i+'\n'
  set(x.ctx,file,text)
  return {file,text,id:'advice/'+group+'/'+name}
 })
 const sentinel='仅合成旧机审核标记'
 for(const path of ['state/group-sources/development/grant.json','state/group-sources/development/operations/old.json',
  'state/group-memory/development-shared.json','外置记忆/开发与质检/共享经验.md','外置记忆/开发与质检/逐项确认/old.md'])
  set(x.ctx,path,sentinel)
 const active=path.join(y.roots.center,docs[0].file)
 set(y.ctx,docs[0].file,'新机独立原件')
 const saved=x.artifacts(),other=y.artifacts(),local=fingerprint(path.join(y.roots.center,'外置记忆'))
 const zip=cli(x,['prepare'])
 const snapshot=unpack(fs.readFileSync(zip.file))
 for(const pkg of [snapshot,unpack(fs.readFileSync(cli(x,['local-backup']).file))]){
  const body=pkg.body,items=body.items.map(r=>[r.name,Buffer.from(r.data,'base64').toString()])
  assert.ok(!JSON.stringify([body,items]).includes(sentinel))
  for(const d of docs){
   assert.deepEqual(items.filter(([name,text])=>name===d.id||text===d.text),[[d.id,d.text]])
   assert.ok(!body.extras.some(e=>e.file===d.file||e.text===d.text))
  }
 }
 const {text,file}=docs[0],extra={root:'center',file,sha256:hash(text)}
 set(x.ctx,'state/offline-export.json',{schema:1,items:[{...extra,platform:'codex',approved:true}]})
 const previous=fingerprint(x.roots.output)
 cli(x,['prepare'],false)
 assert.deepEqual(fingerprint(x.roots.output),previous)
 assert.deepEqual(x.artifacts(),saved)
 const input=path.join(y.home,'换根输入.zip')
 fs.copyFileSync(zip.file,input)
 fs.renameSync(x.dir,x.dir+'.offline')
 const args=['recover','--file',input]
 const before=fingerprint(y.home)
 assert.equal(cli(y,['verify',input]).ok,true)
 const p=cli(y,args)
 assert.equal(p.source,zip.version)
 assert.deepEqual(p.bindings,[])
 assert.match(p.sharedIndex,/未授予/)
 assert.deepEqual(p.conflicts,[])
 assert.deepEqual(fingerprint(y.home),before)
 const done=cli(y,[...args,'--apply','--expect',p.token])
 assert.equal(done.result.permissionsGranted,false)
 assert.equal(done.result.scheduled,false)
 const base=path.join(y.roots.center,'state/offline',zip.version)
 for(const d of docs)assert.equal(fs.readFileSync(path.join(base,d.id),'utf8'),d.text)
 assert.equal(fs.readFileSync(active,'utf8'),'新机独立原件')
 assert.deepEqual(fingerprint(path.join(y.roots.center,'外置记忆')),local)
 assert.ok(!fs.existsSync(path.join(y.roots.center,'state/group-sources/development/grant.json')))
 const applied=fingerprint(y.home)
 assert.equal(cli(y,args).write.length,0)
 assert.deepEqual(fingerprint(y.home),applied)
 assert.deepEqual(y.artifacts(),other)
 // 从不能信任的 ZIP 反向核实，重算封装摘要也不得将同件直写到有效原件位置。
 snapshot.body.extras.push({...extra,text})
 snapshot.sha256=hash(JSON.stringify(snapshot.body))
 const duplicate=path.join(y.home,'重复来源.zip')
 fs.writeFileSync(duplicate,pack(snapshot))
 const proof=fingerprint(y.home)
 cli(y,['verify',duplicate],false)
 cli(y,['recover','--file',duplicate],false)
 assert.deepEqual(fingerprint(y.home),proof)
 t.diagnostic('统一源到分设目标，D01/D02 两份完整原件各一件，重启零写，新机原件与权限保留，重复来源双向阻断')
})


test('实装夜间就绪仍须核回执、晨报送达及迁移资料',t=>{
 const x=sourceLab(t)
 // 本例模拟实际默认目录拼写。collect 只读取经过规范路径核对的文件。
 const desktop=path.join(x.home,'Desktop')
 if(fs.realpathSync.native(desktop)!==desktop){
  fs.renameSync(desktop,desktop+'.case')
  fs.renameSync(desktop+'.case',desktop)
 }
 const install=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
 const res=spawnSync(process.execPath,['--no-warnings',install],{encoding:'utf8',cwd:x.home,env:x.hostEnv})
 assert.equal(res.status,0,res.stderr)
 x.entry=res.stdout.trim()
 const cwd=path.dirname(path.dirname(fs.realpathSync.native(x.entry)))
 const summary=path.join(cwd,'scripts/briefing/experience-summary.mjs')
 const main=path.join(x.home,'Desktop/注意事项/通用/定时任务清单.md')
 const alias=path.join(x.home,'Desktop/本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 const scope=path.join(x.home,'Desktop/工作积累/工作记录自动更新/迁移范围.json')
 const text='| 记忆巩固 | 每天 00:00 | memory | windows |\n| 每日经验总结 | 每天 00:10 | summary | windows |\n| 晨报 | Codex 每天 08:30 | briefing | codex |\n'
 fs.writeFileSync(main,text)
 fs.mkdirSync(path.dirname(alias),{recursive:true})
 fs.linkSync(main,alias)
 assert.equal(fs.existsSync(scope),false)
 const day='2026-04-08',at=time=>day+'T'+time+':00+08:00'
 const action=(time,name,file,mode='')=>({name,exe:process.execPath,cwd,args:'--no-warnings "'+file+'"'+mode,
  count:1,state:'Ready',time,last:at(time),exit:1,daily:true,timezone:'China Standard Time',taskPath:'\\',managed:false,endpoint:'windows'})
 x.hostEnv.TEST_WINDOWS=JSON.stringify([
  action('00:00','全局规则管理-每日零点记忆巩固',path.join(cwd,'scripts/daily-memory.mjs')),
  action('00:10','全局规则管理-每日经验总结',summary,' --write')
 ])
 const clock=path.join(x.home,'clock.cjs')
 fs.writeFileSync(clock,'Date.now=()=>Date.parse(process.env.NIGHT_NOW)')
 x.hostEnv.NODE_OPTIONS+=' --require="'+clock.split(path.sep).join('/')+'"'
 x.hostEnv.NIGHT_NOW=at('00:10')
 set(x.ctx,'state/daily-run.json',{schema:1,finishedAt:at('00:08'),outcome:'retry',alerts:{failures:['snapshot']},domains:{}})
 const before=x.artifacts()
 const written=spawnSync(process.execPath,['--no-warnings',summary,'--write'],{encoding:'utf8',cwd:x.home,env:x.hostEnv})
 assert.equal(written.status,1,written.stderr)
 const receipt=JSON.parse(written.stdout)
 assert.equal(receipt.retry,true)
 assert.equal(receipt.counts.exceptions,1)
 x.hostEnv.NIGHT_NOW=at('08:30')
 const tasks=cli(x,['tasks'])
 const read=cli({...x,entry:summary},['--read'])
 const brief=cli({...x,entry:path.join(cwd,'scripts/briefing/collect.mjs')},['--date',day])
 assert.deepEqual(brief.experience,read)
 assert.equal(read.night,'未完整')
 assert.equal(read.data.retry,true)
 assert.deepEqual(read.data.counts,{...receipt.counts,judgments:0})
 assert.equal(brief.memory.outcome,'retry')
 for(const report of [tasks,brief.taskReview]){
  assert.equal(report.t01,hash(text))
  assert.ok(report.issues.some(i=>i.includes('缺迁移范围.json')))
  for(const id of ['memory','summary','briefing']){
   const item=report.list.find(r=>r.id===id)
   assert.equal(item.originReceipt,null)
   assert.equal(item.status,'待核，未自动接入')
   assert.ok(item.issues.includes('缺核准任务材料'))
   assert.equal(item.target,id==='briefing'?'不可查':'已登记')
   if(report===tasks&&id!=='briefing'){
    assert.equal(item.actual.state,'Ready')
    assert.equal(item.actual.exit,1)
   }
  }
 }
 for(const op of ['prepare','local-backup']){
  const pkg=cli(x,[op])
  for(const v of [pkg,cli(x,['verify',pkg.file])]){
   assert.equal(v.readable,true);assert.equal(v.complete,false)
   assert.equal(v.taskItems,0);assert.equal(v.t01,null)
   assert.equal(v.taskComplete,false);assert.equal(v.taskMaterialsComplete,false);assert.equal(v.executionVerified,false)
  }
 }
 assert.equal(fs.existsSync(scope),false)
 for(const file of [main,alias])assert.equal(fs.readFileSync(file,'utf8'),text)
 assert.deepEqual(x.artifacts(),before)
 t.diagnostic('00:00、00:10 模拟 Ready 及退出 1；总结 retry 异常 1，08:30 只读取数、送达无证；两包可读但任务资料不完整')
})


function installCoordination(...endpoints){
 const exe=path.join(process.env.KEEPER_PACKAGE||skill,'scripts/transfer/install.mjs')
 for(const env of endpoints){
  const installed=spawnSync(process.execPath,['--no-warnings',exe],{encoding:'utf8',cwd:env.home,env:env.hostEnv})
  assert.equal(installed.status,0,installed.stderr)
  env.entry=installed.stdout.trim()
  assert.equal(fs.realpathSync.native(env.entry),path.join(env.roots.skill,'global-rule-manager/scripts/keeper.mjs'))
  const guard=path.join(env.home,'no-dispatch.cjs')
  fs.writeFileSync(guard,[
   "const cp=require('node:child_process'),run=cp.execFileSync",
   "cp.execFileSync=(f,a,...rest)=>{if(f==='orca'&&!['project list','project setups','worktree list','agent show'].includes(a.slice(0,2).join(' '))){process.stderr.write('[network]');throw Error('no-dispatch')}return run(f,a,...rest)}",
   "require('node:module').syncBuiltinESMExports()"
  ].join('\n'))
  env.hostEnv.NODE_OPTIONS+=' --require="'+guard.split(path.sep).join('/')+'"'
 }
 return (env,label,args,ok=true)=>{
  const [project,name]=label.split('/')
  const found=env.sessions.filter(s=>s.provider==='codex'&&s.name===name&&s.workspaceId.startsWith(project+'::'))
  assert.equal(found.length,1)
  const [{thread,id}]=found
  return cli(env,['coordinate',...args],ok,path.join(env.ctx.project,project),{...env.hostEnv,LOCALAPPDATA:path.join(env.home,'local'),CODEX_THREAD_ID:thread,ORCA_AGENT_SESSION_ID:id})
 }
}
if(process.env.KEEPER_SAMPLES)test('实装分工预演与调度本地续办，两包换根不转交凭证或台账',t=>{
 const x=endpoint(t,false,true),y=endpoint(t,true,false)
 const call=installCoordination(x,y)
 const owner='综合/调度',lead='综合/综合',order='demo-101',sentinel='仅在本机核对的合成验收条件'
 const eta=new Date(Date.now()+86400000+28800000).toISOString().slice(0,19)+'+08:00'
 const request={schema:1,order,requester:'综合',complex:true,steps:[
  {id:'dev',owner:'开发/松果',role:'执行',duty:'检查',after:[],criteria:sentinel,eta},
  {id:'qa',owner:'质检/松果',role:'验证',duty:'复核',after:['dev'],criteria:'核对',eta}
 ]}
 const file=path.join(x.home,'合成分工.json')
 fs.writeFileSync(file,JSON.stringify(request))
 const args=['--file',file],resume=['--resume',order]
 const ledger=z=>path.join(z.roots.center,'state/coordination',order+'.json')
 const source=x.artifacts(),target=y.artifacts(),before=fingerprint(x.home)
 const check=(p,first='待接续')=>{
  assert.equal(p.enabled,false)
  assert.equal(p.route,'调度')
  assert.deepEqual(p.steps.map(r=>r.status),[first,'等待依赖'])
  assert.deepEqual(p.steps.map(r=>r.owner),request.steps.map(r=>r.owner))
 }
 const preview=call(x,lead,args)
 check(preview)
 const plan=call(x,owner,args)
 check(plan)
 assert.ok(plan.token)
 const apply=token=>[...args,'--apply','--expect',token]
 call(x,lead,apply(preview.token),false)
 call(x,owner,apply('0'.repeat(64)),false)
 call(x,'开发/松果',apply(plan.token),false)
 assert.deepEqual(fingerprint(x.home),before)
 const policy=path.join(x.ctx.center,'global/management.json'),original=fs.readFileSync(policy)
 const denied=JSON.stringify({...JSON.parse(original),access:'denied'})
 fs.writeFileSync(policy,denied)
 call(x,owner,apply(plan.token),false)
 assert.ok(!fs.existsSync(ledger(x)))
 assert.equal(fs.readFileSync(policy,'utf8'),denied)
 fs.writeFileSync(policy,original)
 const accepted=call(x,owner,args)
 check(accepted)
 const done=call(x,owner,apply(accepted.token))
 check(done)
 assert.equal(done.changed,true)
 assert.ok(fs.existsSync(ledger(x)))
 const after=fingerprint(x.home)
 check(call(x,owner,resume))
 assert.equal(call(x,owner,apply(accepted.token)).changed,false)
 call(x,'质检/松果',resume,false)
 assert.deepEqual(fingerprint(x.home),after)
 const event=path.join(x.home,'受阻事件.json'),evidence=hash('合成受阻凭据')
 fs.writeFileSync(event,JSON.stringify({id:'evt-1',step:'dev',type:'blocked',evidence}))
 const update=[...resume,'--event',event]
 const first=call(x,owner,update)
 const save=[...update,'--apply','--expect',first.token]
 call(x,'质检/松果',save,false)
 const changed=call(x,owner,save)
 check(changed,'受阻')
 assert.equal(changed.changed,true)
 const held=fs.readFileSync(ledger(x))
 assert.ok(held.toString().includes(evidence))
 const stable=fingerprint(x.home)
 check(call(x,owner,resume),'受阻')
 assert.equal(call(x,owner,save).changed,false)
 assert.deepEqual(fingerprint(x.home),stable)
 fs.writeFileSync(event,JSON.stringify({id:'evt-1',step:'dev',type:'blocked',evidence:hash('改变凭据')}))
 call(x,owner,save,false)
 assert.deepEqual(fs.readFileSync(ledger(x)),held)
 check(call(x,owner,resume),'受阻')
 const packages=[]
 for(const command of ['prepare','local-backup']){
  const pkg=cli(x,[command]),bytes=fs.readFileSync(pkg.file),body=unpack(bytes).body
  const content=JSON.stringify([body,body.items.map(r=>Buffer.from(r.data,'base64').toString())])
  for(const denied of [sentinel,order,evidence,plan.token,accepted.token,first.token,hash(held)])assert.ok(!content.includes(denied))
  const input=path.join(y.home,command+'.zip')
  fs.writeFileSync(input,bytes)
  packages.push(input)
 }
 assert.deepEqual(fs.readFileSync(ledger(x)),held)
 assert.deepEqual(x.artifacts(),source)
 fs.renameSync(x.dir,x.dir+'.offline')
 for(const input of packages){
  const recover=['recover','--file',input]
  const before=fingerprint(y.home)
  assert.equal(cli(y,['verify',input]).ok,true)
  const p=cli(y,recover)
  assert.deepEqual(p.conflicts,[])
  assert.deepEqual(fingerprint(y.home),before)
  const applied=cli(y,[...recover,'--apply','--expect',p.token])
  assert.equal(applied.result.permissionsGranted,false)
  assert.equal(applied.result.scheduled,false)
  assert.ok(!fs.existsSync(ledger(y)))
  call(y,owner,resume,false)
  assert.ok(!fs.existsSync(ledger(y)))
  assert.deepEqual(y.artifacts(),target)
 }
 t.diagnostic('综合与调度仅预演，调度确认本地一份。重启复核同单；两包换根均无旧台账、资格和自动投递')
})

function directCase(t,requester){
 const x=endpoint(t,false,true)
 const call=installCoordination(x)
 const order='demo-101',who=requester+'/'+requester,coord='综合/调度'
 const base={criteria:'逐条比对',eta:'2027-01-01T10:00:00+08:00'}
 const draft={schema:1,order,requester,complex:true,steps:[
  {...base,id:'dev',owner:'开发/松果',role:'执行',duty:'核对',after:[]},
  {...base,id:'qa',owner:'质检/松果',role:'验证',duty:'复核',after:['dev']}
 ]}
 const file=path.join(x.home,'direct.json'),log=path.join(x.roots.center,'state/coordination',order+'.json')
 fs.writeFileSync(file,JSON.stringify(draft))
 return {x,who,coord,draft,file,log,run:(...args)=>call(x,...args),preview:['--file',file],resume:['--resume',order]}
}

if(process.env.KEEPER_SAMPLES)for(const office of ['开发','质检','测试','杂活'])test('实装直达主管预演与重启 '+office,t=>{
 const {x,who,coord,log,run,preview,resume}=directCase(t,office)
 const artifacts=x.artifacts(),before=fingerprint(x.home)
 const original=run(who,preview),delegate=run(coord,preview)
 for(const out of [original,delegate]){
  assert.equal(out.requester,office)
  assert.equal(out.requesterLabel,who)
  assert.equal(out.route,'调度')
  assert.equal(out.enabled,false)
 }
 const apply=[...preview,'--apply','--expect',delegate.token]
 run(who,apply,false)
 run('综合/综合',preview,false)
 run('开发/松果',preview,false)
 assert.deepEqual(fingerprint(x.home),before)
 assert.equal(run(coord,apply).changed,true)
 const saved=fs.readFileSync(log)
 assert.equal(JSON.parse(saved).body.request.requester,office)
 assert.equal(run(who,resume).requester,office)
 assert.equal(run(coord,resume).eventCount,0)
 run('综合/综合',resume,false)
 if(office==='杂活'){
  const registry=path.join(x.ctx.center,'management','从对话派单表.json')
  const source=fs.readFileSync(registry)
  const eventFile=path.join(x.home,'回执.json')
  fs.writeFileSync(eventFile,JSON.stringify({id:'e1',step:'dev',type:'submitted',evidence:hash('合成检查')}))
  const update=[...resume,'--event',eventFile]
  const submit=[...update,'--apply','--expect',run(coord,update).token]
  for(const changes of [{generation:2},{duty:'普通成员'},{active:false},{platform:'claude'},{manager:'综合/调度'}]){
   const record=JSON.parse(source)
   Object.assign(record.rows.find(r=>r.project==='杂活'&&r.name==='杂活'),changes)
   const raw=Buffer.from(JSON.stringify(record))
   fs.writeFileSync(registry,raw)
   run(who,resume,false)
   run(coord,submit,false)
   assert.deepEqual(fs.readFileSync(log),saved)
   assert.deepEqual(fs.readFileSync(registry),raw)
  }
  fs.writeFileSync(registry,source)
  assert.equal(run(who,resume).eventCount,0)
 }
 assert.deepEqual(fs.readFileSync(log),saved)
 assert.deepEqual(x.artifacts(),artifacts)
 t.diagnostic(office+' 本人及调度可预演及续查，仅调度写 1 次。四件和历史不变')
})

if(process.env.KEEPER_SAMPLES)test('实装开发质检角色互换，预演确认与旧错单闭单重放均拒绝',t=>{
 const {x,who,coord,draft,file,log,run,preview,resume}=directCase(t,'综合')
 const artifacts=x.artifacts(),token=run(coord,preview).token
 const swapped=structuredClone(draft)
 swapped.steps[0].role='验证';swapped.steps[1].role='执行'
 fs.writeFileSync(file,JSON.stringify(swapped))
 run(coord,preview,false)
 run(who,preview,false)
 run(coord,[...preview,'--apply','--expect',token],false)
 assert.ok(!fs.existsSync(log))
 fs.writeFileSync(file,JSON.stringify(draft))
 assert.equal(run(coord,[...preview,'--apply','--expect',token]).changed,true)
 const normal=fs.readFileSync(log)
 const actions=[['dev','submitted'],['dev','verified'],['qa','submitted'],['qa','verified'],['all','accepted']]
 const events=actions.map(([step,type],i)=>({step,type,id:'evt-'+i,evidence:hash('模拟证据'+i)}))
 const eventFile=path.join(x.home,'回执.json')
 fs.writeFileSync(eventFile,JSON.stringify(events[0]))
 const event=[...resume,'--event',eventFile],save=[...event,'--apply','--expect',run(coord,event).token]
 for(const history of [[],events]){
  const body={...JSON.parse(normal).body,request:swapped,events:history}
  const raw=Buffer.from(JSON.stringify({body,version:hash(JSON.stringify(body))}))
  fs.writeFileSync(log,raw)
  for(const args of [resume,event,save])assert.match(run(coord,args,false),/角色/)
  assert.match(run(who,resume,false),/角色/)
  assert.deepEqual(fs.readFileSync(log),raw)
 }
 fs.writeFileSync(log,normal)
 assert.equal(run(coord,save).eventCount,1)
 assert.equal(run(who,resume).eventCount,1)
 assert.deepEqual(x.artifacts(),artifacts)
 t.diagnostic('正向执行验收可续办，反向角色建单 0 次，旧错单 0/5 事件均拒绝并原样保留')
})

if(process.env.KEEPER_SAMPLES)test('合版实装 小修直办、同号异项目、在办增量、异常重试及双包断源恢复',t=>{
 const x=endpoint(t,false,true),targets=[endpoint(t,true,false),endpoint(t,false,false)]
 seedJobs(x)
 selectData(x)
 const call=installCoordination(x,...targets)
 const lead='开发/开发',dispatch='综合/调度',order='demo-mini'
 const run=(args,ok=true,who=lead)=>call(x,who,args,ok)
 const src=x.artifacts(),dst=targets.map(y=>y.artifacts())
 const write=(name,data)=>fs.writeFileSync(name,JSON.stringify(data))
 const log=(side,project)=>path.join(side.roots.center,'state/coordination/reviews',project+'.json')
 const alpha=log(x,'alpha'),beta=log(x,'beta')
 const file=path.join(x.home,'本轮合成需求.json'),event=path.join(x.home,'合成提前回执.json')
 const args=['--file',file],resume=['--resume',order,'--project','alpha'],update=[...resume,'--event',event]
 const apply=(options,token)=>[...options,'--apply','--expect',token]
 const at=m=>'2026-12-30T19:'+m+':00+08:00'
 const sentinel='合成甲仅本机的检查依据'
 const scope={schema:2,order,project:'alpha',requester:'开发',revision:1,baseline:'a'.repeat(40),at:at(20),
  id:'s1',evidence:hash('合成首版依据'),priority:'normal',mode:'minor',problem:sentinel,repro:'先预演再读回',
  change:'修正提示',impact:'只影响提示文本',bounded:true,risk:'low',criteria:'提示准确',interfaces:'离线命令',deployment:'未部署',
  steps:[{id:'dev',owner:'开发/松果',role:'执行',duty:'更正提示',after:[],criteria:'预演与结果一致',eta:'2026-12-31T08:30:00+08:00'}]}
 write(file,scope)
 const unchanged=fingerprint(x.home),first=run(args)
 assert.match(first.token,/^[a-f0-9]{64}$/)
 assert.equal(first.enabled,false)
 run(apply(args,first.token),false,'开发/松果')
 run(apply(args,'0'.repeat(64)),false)
 assert.deepEqual(fingerprint(x.home),unchanged)
 const enter=apply(args,first.token)
 assert.equal(run(enter).changed,true)
 assert.equal(run(enter).changed,false)
 const initial=fs.readFileSync(alpha)
 assert.ok(initial.toString().includes(scope.evidence))
 run(resume)
 run(resume,true,dispatch)
 run(resume,false,'开发/松果')
 run(['--resume',order,'--project','beta'],false)
 const alternate={...scope,project:'beta',problem:'合成乙的检查依据',id:'b1',evidence:hash('合成乙依据')}
 write(file,alternate)
 run(enter,false)
 assert.ok(!fs.existsSync(beta))
 assert.equal(run(apply(args,run(args).token)).changed,true)
 const other=fs.readFileSync(beta)
 assert.ok(other.toString().includes(alternate.evidence))
 assert.ok(!other.toString().includes(scope.evidence))
 assert.deepEqual(fs.readFileSync(alpha),initial)

 const receipt={type:'early',id:'e1',revision:1,at:at(25),evidence:hash('合成提前核验原件'),note:'合成未验反例待查'}
 write(event,receipt)
 const early=run(update),save=apply(update,early.token)
 const policy=path.join(x.ctx.center,'global/management.json'),policyBytes=fs.readFileSync(policy)
 const denied=Buffer.from(JSON.stringify({...JSON.parse(policyBytes),access:'denied'}))
 fs.writeFileSync(policy,denied)
 run(resume,false)
 run(save,false)
 assert.deepEqual(fs.readFileSync(alpha),initial)
 assert.deepEqual(fs.readFileSync(policy),denied)
 fs.writeFileSync(policy,policyBytes)
 const registry=path.join(x.ctx.center,'management/从对话派单表.json'),registryBytes=fs.readFileSync(registry)
 const changed=JSON.parse(registryBytes)
 changed.rows.find(r=>r.project==='开发'&&r.name==='开发').generation=9
 const moved=Buffer.from(JSON.stringify(changed))
 fs.writeFileSync(registry,moved)
 run(resume,false)
 run(save,false)
 assert.deepEqual(fs.readFileSync(alpha),initial)
 assert.deepEqual(fs.readFileSync(registry),moved)
 fs.writeFileSync(registry,registryBytes)

 // 合成用户的单次写故障。旧目标已移到保全位置，新目标还没有发布。
 const guard=path.join(x.home,'合成台账中断.cjs'),hit=path.join(x.home,'故障点')
 fs.writeFileSync(guard,[
  "const fs=require('node:fs'),path=require('node:path'),link=fs.linkSync",
  "fs.linkSync=function(from,to,...rest){",
  " if(path.basename(from)==='new'&&to===process.env.REVIEW_TARGET){",
  "  fs.writeFileSync(process.env.REVIEW_HIT,'hit',{flag:'wx'})",
  "  throw Object.assign(Error('EIO'),{code:'EIO'})",
  " }return link(from,to,...rest)",
  "}"
 ].join('\n'))
 const env=x.hostEnv
 x.hostEnv={...env,REVIEW_TARGET:alpha,REVIEW_HIT:hit,NODE_OPTIONS:env.NODE_OPTIONS+' --require="'+guard.split(path.sep).join('/')+'"'}
 try{run(save,false)}finally{x.hostEnv=env}
 assert.equal(fs.readFileSync(hit,'utf8'),'hit')
 assert.deepEqual(fs.readFileSync(alpha),initial)
 assert.equal(run(save).changed,true)
 assert.equal(run(save).changed,false)
 const recorded=fs.readFileSync(alpha)
 assert.ok(recorded.toString().includes(receipt.evidence))
 write(event,{...receipt,evidence:hash('同号错证')})
 run(update,false)
 assert.deepEqual(fs.readFileSync(alpha),recorded)
 const late={...receipt,id:'e2',at:at(26),evidence:hash('未办理的旧预演')}
 write(event,late)
 const stale=apply(update,run(update).token)
 const revised={...scope,revision:2,id:'s2',at:at(27),evidence:hash('在办更正范围'),change:'同步更正本机提示'}
 write(file,revised)
 run(args,false)
 const amend=[...resume,'--amend',file],amendment={message:'msg_synthetic1',next:revised}
 write(file,amendment)
 const unchangedScope=run(resume),prior=fingerprint(x.home)
 const review=run(amend)
 assert.equal(review.approvalRequired,true)
 assert.equal(review.proposal.fromRevision,1)
 assert.equal(review.proposal.fromScope,unchangedScope.scope)
 assert.equal(review.proposal.ledger,unchangedScope.ledger)
 assert.match(unchangedScope.ledger,/^[a-f0-9]{64}$/)
 assert.match(review.proposal.delta,/^[a-f0-9]{64}$/)
 assert.deepEqual(review.proposal.affected,['dev'])
 assert.notEqual(review.proposal.toScope,unchangedScope.scope)
 run(apply(amend,review.token||'0'.repeat(64)),false)
 assert.deepEqual(fingerprint(x.home),prior)
 write(file,{...amendment,approval:review.proposal})
 const accepted=run(amend),next=apply(amend,accepted.token)
 run(next,false,dispatch)
 run(next,false,'开发/松果')
 assert.deepEqual(fs.readFileSync(alpha),recorded)
 const external=Buffer.concat([recorded,Buffer.from('外改待核')])
 fs.writeFileSync(alpha,external)
 run(next,false)
 assert.deepEqual(fs.readFileSync(alpha),external)
 fs.writeFileSync(alpha,recorded)
 assert.equal(run(next).changed,true)
 const done=fs.readFileSync(alpha)
 assert.equal(run(next).changed,false)
 const latest=run(resume)
 assert.equal(latest.revision,2)
 assert.equal(latest.scope,review.proposal.toScope)
 assert.notEqual(latest.ledger,unchangedScope.ledger)
 assert.deepEqual(latest.amendment,review.proposal)
 write(file,{...amendment,next:{...revised,change:'同号异文'},approval:review.proposal})
 run(next,false)
 write(file,{message:amendment.message,next:{...revised,revision:3,id:'s3',at:at(28),change:'原授权号不得复用',evidence:hash('合成另一件')}})
 run(amend,false)
 for(const ref of [scope.evidence,receipt.evidence,revised.evidence])assert.ok(done.toString().includes(ref))
 assert.ok(!done.toString().includes(late.evidence))
 run(stale,false)
 run(resume,true,dispatch)
 assert.deepEqual(fs.readFileSync(alpha),done)
 assert.deepEqual(fs.readFileSync(beta),other)
 assert.deepEqual(x.artifacts(),src)

 // 同一隐私件也可能误入任务配置，要求实际内容检查，不能只看台账目录。
 const manifest=path.join(x.roots.tasks,'迁移范围.json'),bound=JSON.parse(fs.readFileSync(manifest))
 const daily=bound.items.find(r=>r.endpoint==='windows'&&r.id==='daily'),extra=daily.files.find(f=>f.name==='config/extra.json')
 fs.writeFileSync(path.join(x.roots.tasks,'jobs/windows/daily',extra.name),done)
 extra.sha256=hash(done)
 write(manifest,bound)
 const inputs=[]
 for(const command of ['prepare','local-backup']){
  const pack=cli(x,[command]),bytes=fs.readFileSync(pack.file),body=unpack(bytes).body
  const tasks=body.automation.rows.flatMap(r=>r.files)
  assert.ok(tasks.length&&body.extras.length&&body.history.length&&body.items.length)
  const all=JSON.stringify(body)+'\n'+[...body.items,...tasks].map(r=>Buffer.from(r.data,'base64').toString()).join('\n')
  for(const value of [order,sentinel,alternate.problem,receipt.note,receipt.evidence,scope.evidence,revised.evidence,alternate.evidence,
   first.token,early.token,accepted.token,amendment.message,review.proposal.toScope,unchangedScope.ledger])
   assert.ok(!all.includes(value),command)
  const input=path.join(targets[inputs.length].home,command+'.zip')
  fs.writeFileSync(input,bytes)
  inputs.push(input)
 }
 assert.deepEqual(fs.readFileSync(alpha),done)
 assert.deepEqual(fs.readFileSync(beta),other)
 assert.deepEqual(x.artifacts(),src)
 fs.renameSync(x.dir,x.dir+'.offline')
 for(const [i,input] of inputs.entries()){
  const y=targets[i]
  const start=fingerprint(y.home)
  assert.equal(cli(y,['verify',input]).ok,true)
  const recover=['recover','--file',input],p=cli(y,recover)
  assert.deepEqual(p.conflicts,[])
  assert.deepEqual(fingerprint(y.home),start)
  const applied=cli(y,apply(recover,p.token))
  assert.equal(applied.result.permissionsGranted,false)
  assert.equal(applied.result.scheduled,false)
  for(const project of ['alpha','beta']){
   call(y,dispatch,['--resume',order,'--project',project],false)
   assert.ok(!fs.existsSync(log(y,project)))
  }
  assert.deepEqual(y.artifacts(),dst[i])
 }
 t.diagnostic('合成小修拒绝直接升版和未核增量。按原范围审核后只记一次，换任、撤权、同号异文和旧令牌拒写。EIO 命中后可重试。两包断源恢复未带台账、增量审批、回报或资格')
})

if(process.env.KEEPER_SAMPLES)test('合版实装 大修统一版本，需求增量与提前反例、回执和复验独立重放',t=>{
 const x=endpoint(t,false,true),call=installCoordination(x)
 const dispatch='综合/调度',lead='开发/开发',order='merge-one',project='project-demo'
 const file=path.join(x.home,'local-review.json'),log=path.join(x.roots.center,'state/coordination/reviews',project+'.json')
 const request=['--file',file],resume=['--resume',order,'--project',project],update=[...resume,'--event',file]
 const exec=(args,ok=true,who=dispatch)=>call(x,who,args,ok)
 const put=o=>fs.writeFileSync(file,JSON.stringify(o))
 let n=0
 const receipt=()=>({at:new Date(Date.UTC(2026,0,10,20,30,++n)).toISOString().slice(0,19)+'+08:00',
  id:'local-'+n,evidence:hash('sample-'+n)})
 const scope={schema:2,order,project,requester:'开发',mode:'major',priority:'urgent',bounded:true,risk:'low',
  revision:1,baseline:'a'.repeat(40),range:'本次甲版',problem:'误删旧条款',repro:'独立标签夹带范围',
  change:'调整判定',impact:'旧文完整性',criteria:'有指代不执行',interfaces:'离线预演',deployment:'只在隔离核程序',
  mergeAt:'2026-01-10T20:30:10+08:00',steps:[
   {id:'main',owner:'开发/松果',role:'执行',duty:'保全',criteria:'全文相等',eta:'2026-01-11T08:30:00+08:00'},
   {id:'other',owner:'质检/松果',role:'验证',duty:'同名独验',criteria:'核对回退',eta:'2026-01-11T08:30:00+08:00'}
  ].map((s,i)=>({...s,after:i?['main']:[]})),...receipt()}
 const save=args=>[...args,'--apply','--expect',exec(args).token]
 const begin=q=>{put(q);return exec(save(request))}
 const event=(type,extra={})=>({revision:2,type,...receipt(),...extra})
 const add=(type,extra={})=>{put(event(type,extra));return exec(save(update))}
 const fail=(type,extra)=>{const h=hash(fs.readFileSync(log));put(event(type,extra));exec(update,false);assert.equal(hash(fs.readFileSync(log)),h)}
 put(scope)
 const manager=exec(request,true,lead)
 exec([...request,'--apply','--expect',manager.token],false,lead)
 assert.ok(!fs.existsSync(log))
 const original=begin(scope)
 const assess=(stage,status)=>add('parallel',{revision:status.revision,scope:status.scope,stage,reviewer:'质检/松果',lookup:hash(stage+n),
  independent:false,benefit:false,available:true,jobs:[],reason:'同一条原文与回退必须连续核对'})
 assess('intake',original)
 put(event('ack',{office:'开发',revision:1,scope:original.scope}))
 const stale=save(update)
 const old=JSON.parse(fs.readFileSync(file))
 // 两次审查的增量正文完全相同，但原单在此期间收到一份旧范围的确认。
 const amend=[...resume,'--amend',file]
 const draft={message:'msg_demo2',next:{...scope,...receipt(),revision:2,range:'本次乙版',backlog:['held']}}
 const unchanged=fs.readFileSync(log)
 put(draft.next)
 exec(request,false)
 put(draft)
 const beforeAck=exec(amend)
 assert.equal(beforeAck.approvalRequired,true)
 assert.equal(beforeAck.proposal.ledger,exec(resume).ledger)
 put({...draft,approval:beforeAck.proposal})
 const race=save(amend)
 assert.deepEqual(fs.readFileSync(log),unchanged)
 put(old)
 const partial=exec(stale)
 assert.deepEqual(partial.acknowledged,['开发'])
 const partialBytes=fs.readFileSync(log)
 put({...draft,approval:beforeAck.proposal})
 exec(race,false)
 assert.deepEqual(fs.readFileSync(log),partialBytes)
 put(draft)
 const fresh=exec(amend)
 assert.equal(fresh.approvalRequired,true)
 assert.equal(fresh.proposal.fromScope,original.scope)
 assert.equal(fresh.proposal.ledger,exec(resume).ledger)
 assert.notEqual(fresh.proposal.ledger,beforeAck.proposal.ledger)
 assert.deepEqual(fresh.proposal.affected,['main','other'])
 put({...draft,approval:fresh.proposal})
 exec(race,false)
 const attempt=exec(amend,true,lead)
 exec([...amend,'--apply','--expect',attempt.token],false,lead)
 assert.deepEqual(fs.readFileSync(log),partialBytes)
 const accept=save(amend),revised=exec(accept)
 assert.equal(revised.changed,true)
 assert.equal(revised.scope,fresh.proposal.toScope)
 assert.deepEqual(revised.acknowledged,[])
 const revisedBytes=fs.readFileSync(log)
 assert.equal(exec(accept).changed,false)
 assert.deepEqual(exec(resume,true,lead).amendment,fresh.proposal)
 assert.ok(revised.urgent)
 // 摘要自洽不证明关联过原清单。独立进程重放时仍须逐次复核变更依据。
 const {body}=JSON.parse(revisedBytes)
 const scopeRow=body.entries.find(row=>row.kind==='scope'&&row.data.revision===2)
 assert.deepEqual(scopeRow.approval,fresh.proposal)
 scopeRow.approval.ledger=beforeAck.proposal.ledger
 const divergent=Buffer.from(JSON.stringify({body,version:hash(JSON.stringify(body))}))
 fs.writeFileSync(log,divergent)
 exec(resume,false)
 exec(resume,false,lead)
 assert.deepEqual(fs.readFileSync(log),divergent)
 fs.writeFileSync(log,revisedBytes)
 put(old);exec(stale,false)
 assert.equal(exec(resume).revision,2)
 assert.deepEqual(fs.readFileSync(log),revisedBytes)
 assert.ok(revisedBytes.toString().includes(old.evidence))
 assess('change',revised)
 const early=add('early',{note:'并列行号同组原文'})
 assess('change',revised)
 // Independent synthetic case IDs exercise the former single-order limit.
 const cases=Array.from({length:410},(_,i)=>({id:'isolated-'+i,normal:'独立输入'+i,exception:'对应例外'+i,expected:'按编号保全'+i}))
 fail('scenario',{office:'测试',cases:Array.from({length:1025},(_,i)=>({...cases[0],id:'overflow-'+i}))})
 for(const office of ['测试','质检'])add('scenario',{office,cases:[{
  id:office==='测试'?'test':'qa',normal:'单独条款',exception:'多条依附',expected:'保留全部主句'},...office==='测试'?cases:[]]})
 const tree='b'.repeat(40),steps=scope.steps.map(s=>s.id)
 const all=add('implemented',{steps,tree})
 const rows=all.assessment.checklist.map(({id,scope})=>({id,owner:'质检/松果',reason:'对照独立回执和模块差异',
  modules:[id==='test'?'standalone':'shared'],depends:[],prior:id!=='test'?null:{
   project,id,scope,owner:'质检/松果',version:original.baseline,receipt:'evidence-01',evidence:hash('independent'),
   independent:true,result:'pass'}}))
 const impact={scope:revised.scope,tree,changed:['shared'],rows}
 fail('matrix',{...impact,rows:rows.slice(1)})
 const matrix=add('matrix',impact)
 assert.deepEqual(matrix.assessment.carried,['test'])
 assert.deepEqual(exec(resume).assessment,matrix.assessment)
 const results=matrix.assessment.required.map(id=>({id,evidence:hash('check-'+id),result:'pass',basis:'observed',actual:'合成预演原文一致'}))
 const checked={tree,results,included:[]}
 assert.ok(early.cases.includes('held'))
 fail('selftest',{...checked,results:results.slice(1)})
 add('selftest',checked);add('assembled',{tree})
 const version={tree,scope:revised.scope}
 fail('freeze',version)
 for(const office of revised.required)add('ack',{office,scope:revised.scope})
 add('freeze',version);add('submit',{tree});assess('recheck',revised)
 const issues=[{id:'qa-one',note:'新例单独核'}]
 const independent={...checked,reviewer:['质检/松果'],issues}
 fail('returned',independent)
 independent.results=results.map((row,i)=>({...row,evidence:hash('own-'+row.id),result:i?'pass':'fail'}))
 add('returned',independent)
 const readback=exec(resume).assessment
 assert.equal(readback.independent.observed,results.length)
 assert.equal(readback.development.observed,results.length)
 assert.deepEqual(readback.independent.remaining,[results[0].id,'qa-one'])
 assert.deepEqual(readback.development.remaining,['qa-one'])
 assert.deepEqual(readback.carried,['test'])
 assert.deepEqual(readback.independent.rows,independent.results)
 assert.deepEqual(readback.development.rows,results)
 t.diagnostic(JSON.stringify({synthetic:true,order,cases:readback.checklist.length,carried:readback.carried,
 development:readback.development.observed,independent:readback.independent.observed,outstanding:readback.independent.remaining}))
 add('supplement',{tree,issues})
 add('joint',{tree,note:'联合核对',development:hash('dev'),quality:hash('qa')})
 const corrected=add('fixed',{tree:'c'.repeat(40),steps,note:'更正统一入口'})
 assert.equal(corrected.rounds.length,1)
 assert.equal(corrected.counts.corrections.after,1)
 assert.equal(corrected.counts.early.before,1)
 assert.equal(corrected.counts.changes.before,1)
 fail('passed',{...checked,reviewer:['质检/松果']})
 const restart=exec(resume,true,lead)
 assert.equal(restart.independentReceipt,false)
 assert.ok(restart.cases.includes('qa-one'))
 assert.equal(restart.selftested,false)
 assert.equal(restart.enabled,false)
 assert.equal(restart.cleanupAllowed,false)
 assert.deepEqual(restart.history,corrected.history)
 assert.deepEqual(restart.assessment.stages.map(r=>r.stage),['intake','change','change','recheck','change'])
 assert.deepEqual(restart.assessment.stageGaps.map(r=>r.stage),['change'])
 const correctedTree=corrected.tree
 const next=assess('change',corrected)
 const before=next.assessment.checklist
 const newRows=before.map(({id})=>({id,owner:'质检/松果',modules:['standalone'],depends:[],prior:null,reason:'逐项核清旧版本的原始证据'}))
 const plan={tree:correctedTree,scope:corrected.scope,changed:['shared'],rows:newRows}
 const own=results.find(r=>r.id==='original')
 const qaEvent=next.recorded.find(r=>r.type==='returned')
 const setPrior=(row,receipt)=>Object.assign(newRows.find(r=>r.id===row.id),{prior:{
  id:row.id,project,version:tree,owner:'质检/松果',scope:before.find(r=>r.id===row.id).scope,
  receipt,evidence:row.evidence,independent:true,result:'pass'}})
 setPrior({...own,evidence:next.recorded.find(r=>r.type==='selftest').evidence},'alias-total')
 fail('matrix',plan)
 setPrior(own,'alias-detail')
 fail('matrix',plan)
 const failed=independent.results.find(r=>r.result==='fail')
 setPrior(failed,qaEvent.id)
 fail('matrix',plan)
 newRows.find(r=>r.id===own.id).prior=null
 const valid=independent.results.find(r=>r.id==='impact')
 setPrior(valid,qaEvent.id)
 const approved=add('matrix',plan)
 assert.deepEqual(approved.assessment.carried,['impact'])
 const secondResults=role=>approved.assessment.required.map(id=>({id,actual:'重新定位实值',basis:'observed',
  result:'pass',evidence:hash(role+id)}))
 const current={tree:correctedTree,included:[]}
 add('selftest',{...current,results:secondResults('dev2')})
 add('assembled',{tree:correctedTree})
 add('freeze',{tree:correctedTree,scope:corrected.scope})
 add('submit',{tree:correctedTree})
 assess('recheck',corrected)
 const accepted={...current,results:secondResults('qa2'),reviewer:['质检/松果']}
 fail('passed',{...accepted,release:valid.evidence})
 add('passed',{...accepted,release:hash('release-v2')})
 const end=exec(resume)
 assert.ok(end.independentReceipt)
 for(const side of ['development','independent'])assert.ok(end.assessment[side].rows.some(x=>x.id==='original'))
 const sealed=fs.readFileSync(log)
 // Preserve a malformed historical ledger. Neither the first read nor a restart may accept it.
 for(const change of [
  items=>{items.findLast(r=>r.data.type==='passed').data.release=valid.evidence},
  items=>{items.findLast(r=>r.data.type==='matrix').data.rows.find(r=>r.id==='impact').prior.evidence=own.evidence}
 ]){
  const {body}=JSON.parse(sealed)
  change(body.entries)
  const bad=Buffer.from(JSON.stringify({body,version:hash(JSON.stringify(body))}))
  fs.writeFileSync(log,bad)
  exec(resume,false);exec(resume,false,lead)
  assert.deepEqual(fs.readFileSync(log),bad)
  fs.writeFileSync(log,sealed)
 }
 assert.ok(exec(resume).independentReceipt)
 t.diagnostic(JSON.stringify({stages:end.assessment.stages.map(x=>x.stage),gaps:end.assessment.stageGaps.length,
  carried:end.assessment.carried,required:end.assessment.required.length,observed:[end.assessment.development.observed,
   end.assessment.independent.observed],selfAliasRejected:true,releaseAliasRejected:true,invalidRestartRejected:2,
   authority:end.enabled}))
 t.diagnostic(JSON.stringify({counts:restart.counts,timeline:restart.history.map(r=>[r.type,r.at])}))
})

if(process.env.KEEPER_SAMPLES)test('实装离线 ZIP 与普通解压目录等效，异根重绑、重启和撤权不回退',t=>{
 const x=endpoint(t,false,true),y=endpoint(t,true,false)
 seedJobs(x)
 installCoordination(x,y)
 selectData(x)
 const source=x.artifacts(),target=y.artifacts()
 const pkg=cli(x,['prepare']),bytes=fs.readFileSync(pkg.file),data=unpack(bytes).body
 assert.equal(hash(bytes),pkg.sha256)
 const inbox=path.join(y.home,'另选 输入'),file=path.join(inbox,'同版.zip'),folder=path.join(inbox,'普通解压')
 fs.mkdirSync(folder,{recursive:true})
 fs.copyFileSync(pkg.file,file)
 // 仅针对本轮 pack 生成的两个 STORED 成员，核局部头后保留原字节，不采信包内路径。
 let offset=0
 for(const name of ['snapshot.json','manifest.json']){
  assert.equal(bytes.readUInt32LE(offset),0x04034b50)
  assert.equal(bytes.readUInt16LE(offset+6),0)
  assert.equal(bytes.readUInt16LE(offset+8),0)
  const size=bytes.readUInt32LE(offset+18),start=offset+30
  assert.equal(size,bytes.readUInt32LE(offset+22))
  const end=start+bytes.readUInt16LE(offset+26)
  assert.equal(bytes.toString('utf8',start,end),name)
  const body=end+bytes.readUInt16LE(offset+28)
  offset=body+size
  fs.writeFileSync(path.join(folder,name),bytes.subarray(body,offset),{flag:'wx'})
 }
 assert.equal(bytes.readUInt32LE(offset),0x02014b50)
 const manifest=path.join(folder,'manifest.json'),snapshot=path.join(folder,'snapshot.json')
 const input=fingerprint(inbox),initial=fingerprint(y.home)
 const zipCheck=cli(y,['verify',file]),dirCheck=cli(y,['verify',folder])
 for(const check of [zipCheck,dirCheck]){
  assert.equal(check.ok,true)
  assert.equal(check.version,pkg.version)
  assert.equal(check.taskDigest,pkg.taskDigest)
  assert.equal(check.executionVerified,false)
 }
 for(const k of ['items','missing','taskItems','t01','taskComplete','taskMaterialsComplete','taskIssues','complete'])
  assert.deepEqual(dirCheck[k],zipCheck[k],k)
 const zip=['recover','--file',file],dir=['recover','--file',folder]
 const compare=(left,right)=>{
  assert.equal(left.source,pkg.version)
  assert.deepEqual(left.conflicts,[])
  for(const k of ['source','write','existing','conflicts','roots','projects','projectFiles','provisioning','retained',
   'bindings','pending','independentHistory','tasks','taskIssues','taskComplete','authorization'])
   assert.deepEqual(right[k],left[k],k)
 }
 // 核同一未落地目标，仅传入路径与其证据有别，不要求两个输入令牌相同。
 const z=cli(y,zip),d=cli(y,dir)
 compare(z,d)
 assert.ok(d.write.length)
 assert.equal(d.pending.length,data.sessions.length)
 assert.equal(d.independentHistory,data.history.length)
 assert.deepEqual(fingerprint(y.home),initial)
 const original=fs.readFileSync(manifest),bad=JSON.parse(original)
 bad.sha256=(bad.sha256.startsWith('0')?'1':'0')+bad.sha256.slice(1)
 fs.writeFileSync(manifest,JSON.stringify(bad))
 const changed=fingerprint(y.home)
 cli(y,['verify',folder],false)
 cli(y,dir,false)
 cli(y,[...dir,'--apply','--expect',d.token],false)
 assert.deepEqual(fingerprint(y.home),changed)
 fs.writeFileSync(manifest,original)
 for(const single of [snapshot,manifest]){
  const half=path.join(y.home,'仅有 '+path.basename(single))
  fs.mkdirSync(half)
  fs.copyFileSync(single,path.join(half,path.basename(single)))
  const before=fingerprint(y.home)
  cli(y,['verify',half],false)
  cli(y,['recover','--file',half],false)
  assert.deepEqual(fingerprint(y.home),before)
 }
 // 恢复原字节后重取凭据。两次应用分别核对文件数和目标实值。
 const sealed=fingerprint(inbox)
 const applied=applyOffline(y,dir)
 assert.equal(applied.source,pkg.version)
 assert.equal(applied.result.written,d.write.length)
 assert.equal(applied.result.scheduled,false)
 assert.equal(applied.result.permissionsGranted,false)
 const plain=fingerprint(y.home)
 assert.equal(applyOffline(y,zip).result.written,0)
 assert.deepEqual(fingerprint(y.home),plain)
 const current=unpack(fs.readFileSync(cli(y,['prepare']).file)).body.sessions
 const identify=(r,s)=>s.project===r.project&&s.name===r.name
 const links=data.sessions.map(r=>{
  const to=current.filter(s=>identify(r,s))
  assert.equal(to.length,1)
  assert.notEqual(to[0].key,r.key)
  return {source:r.key,target:to[0].key}
 })
 const map=path.join(y.home,'合成映射.json')
 fs.writeFileSync(map,JSON.stringify(links),{flag:'wx'})
 const zipMap=[...zip,'--map',map],dirMap=[...dir,'--map',map]
 const beforeMap=fingerprint(y.home)
 compare(cli(y,zipMap),cli(y,dirMap))
 assert.deepEqual(fingerprint(y.home),beforeMap)
 const mapped=applyOffline(y,dirMap)
 assert.equal(mapped.bindings.length,links.length)
 assert.equal(mapped.result.permissionsGranted,false)
 const bound=fingerprint(y.home)
 assert.equal(applyOffline(y,zipMap).result.written,0)
 assert.deepEqual(fingerprint(y.home),bound)
 const view=(project,ok=true,extra={})=>{
  const actors=y.sessions.filter(r=>r.provider==='codex'&&r.name==='松果'&&r.workspaceId.startsWith(project+'::'))
  assert.equal(actors.length,1)
  const [r]=actors
  return cli(y,['context'],ok,path.join(y.ctx.project,project),{...y.hostEnv,CODEX_THREAD_ID:r.thread,ORCA_AGENT_SESSION_ID:r.id,...extra})
 }
 const dev=view('开发'),qa=view('质检')
 for(const [v,tag] of [[dev,'D'],[qa,'Q']]){
  assert.equal(v.rights,false)
  assert.deepEqual(v.groups,[])
  assert.equal(v.history.length,tag==='D'?1:0)
  assert.deepEqual(fs.readFileSync(v.files.find(f=>f.endsWith('memory.md'))),
   fs.readFileSync(path.join(x.roots.center,'conversations/甲-'+tag+'/松果/已确认.txt')))
 }
 view('开发',false,{PLACE:JSON.stringify({agent:'claude'})})
 assert.deepEqual(view('开发'),dev)
 assert.deepEqual(fingerprint(y.home),bound)
 const key=current.find(r=>r.project==='开发'&&r.name==='松果').key
 const stop=['offline-revoke','--confirmed','--source',pkg.version,'--target',key]
 assert.equal(cli(y,stop).disabled,true)
 const denied=fingerprint(y.home)
 for(const args of [dirMap,zipMap]){
  cli(y,args,false)
  view('开发',false)
  assert.deepEqual(view('质检'),qa)
 }
 assert.equal(cli(y,stop).disabled,true)
 assert.deepEqual(fingerprint(y.home),denied)
 assert.deepEqual(fingerprint(inbox),sealed)
 assert.deepEqual(sealed.map(([p,,h])=>[p,h]),input.map(([p,,h])=>[p,h]))
 assert.equal(hash(fs.readFileSync(pkg.file)),pkg.sha256)
 assert.deepEqual(x.artifacts(),source)
 assert.deepEqual(y.artifacts(),target)
 t.diagnostic(JSON.stringify({inputs:2,previewWrites:0,restored:applied.result.written,linked:mapped.bindings.length,
  retryWrites:0,malformed:3,wrongPlatformRejected:true,revoked:1,otherPreserved:true,network:0}))
})

if(process.env.KEEPER_SAMPLES)test('实装逐件关联仅限当期核准的本人，目录、材料包与解压件重启重验',async t=>{
 const {generateKeyPairSync,sign}=await import('node:crypto')
 const y=endpoint(t,true,false)
 installCoordination(y)
 const before=y.artifacts(),live=unpack(fs.readFileSync(cli(y,['prepare']).file)).body.sessions
 const find=project=>{
  const matches=live.filter(r=>r.project===project&&r.name==='松果')
  assert.equal(matches.length,1)
  return matches[0]
 }
 const dev=find('开发'),qa=find('质检')
 assert.notEqual(dev.key,qa.key)
 const as=(project,args,ok,extra={})=>{
  const actors=y.sessions.filter(r=>r.provider==='codex'&&r.name==='松果'&&r.workspaceId.startsWith(project+'::'))
  assert.equal(actors.length,1)
  const [{id,thread}]=actors
  return cli(y,args,ok,path.join(y.ctx.project,project),{...y.hostEnv,ORCA_AGENT_SESSION_ID:id,CODEX_THREAD_ID:thread,...extra})
 }

 const root=path.join(y.home,'离线样例'),raw=path.join(root,'原目录'),folder=path.join(root,'普通解压')
 const bytes=Buffer.from('# 仅作测试\n逐件接续的合成资料。\n')
 const item={area:'memory',file:'开发/封存/memory.md',sha256:hash(bytes)}
 const origin=path.join(raw,'sessions',item.file)
 fs.mkdirSync(path.dirname(origin),{recursive:true})
 fs.writeFileSync(origin,bytes)
 const pkg=cli(y,['prepare','--from',raw,'--output',path.join(root,'制包')])
 const snapshot=unpack(fs.readFileSync(pkg.file)),plain=Buffer.from(JSON.stringify(snapshot))
 const source=snapshot.sha256
 fs.mkdirSync(folder)
 fs.writeFileSync(path.join(folder,'snapshot.json'),plain)
 fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify({format:'keeper-offline',version:1,sha256:hash(plain),size:plain.length}))
 const inputs=[raw,pkg.file,folder],manifest=path.join(y.home,'单项.json')
 fs.writeFileSync(manifest,JSON.stringify([{...item,target:dev.key}]))
 const args=f=>['recover','--file',f,'--associate',manifest]
 const untouched=fingerprint(root),start=fingerprint(y.home)
 const keys=['workspace','center','history','output','skill','tasks','external','backup']
 const chain=live.filter(r=>['综合/综合','开发/松果',dev.manager,dev.pair].includes(r.project+'/'+r.name)).map(r=>r.source).sort()
 const scope={schema:'local-reference-v1',platform:'codex',source,target:dev.key,owner:dev.source,
  chain,environment:hash(JSON.stringify([keys.map(k=>y.roots[k]),chain])),items:[item]}
 for(const f of inputs){
  const v=cli(y,['verify',f])
  assert.equal(v.version,source)
  assert.deepEqual(v.materials,[item])
  const p=cli(y,args(f))
  assert.deepEqual(p.references,[{scope,approval:null}])
  assert.deepEqual(p.bindings,[])
  assert.deepEqual(p.recovery.materials,[item])
  cli(y,[...args(f),'--apply','--expect',p.token],false)
 }
 assert.deepEqual(fingerprint(y.home),start)

 // 独立合成密钥只在本测试进程生成。公钥与测试签署仅进入临时用户，永不写私钥。
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const trust=path.join(y.home,'.codex','keeper-trust')
 const proof=path.join(trust,'recovery',source,dev.key+'.json')
 fs.mkdirSync(path.dirname(proof),{recursive:true})
 fs.writeFileSync(path.join(trust,'recovery.pem'),publicKey.export({type:'spki',format:'pem'}),{flag:'wx'})
 const now=Date.now(),expires=now+600000
 const issue=(current,end)=>{
  const approval={scope:current,issued:now-60000,expires:end}
  const signature=sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64')
  fs.writeFileSync(proof,JSON.stringify({approval,signature}))
 }
 for(const [wrong,end] of [[{...scope,target:qa.key},expires],[scope,now-1]]){
  issue(wrong,end)
  const old=fingerprint(y.home)
  cli(y,args(raw),false)
  assert.deepEqual(fingerprint(y.home),old)
 }
 issue(scope,expires)
 const saved=fingerprint(y.home)
 as('开发',args(raw),false)
 const signed=inputs.map(f=>cli(y,args(f)))
 assert.deepEqual(fingerprint(y.home),saved)
 for(const p of signed){
  assert.deepEqual(p.references[0].scope,scope)
  assert.match(p.references[0].approval,/^[a-f0-9]{64}$/)
  assert.deepEqual(p.references,signed[0].references)
  assert.deepEqual(p.bindings,[{session:'开发/松果',target:dev.key,files:[item.file]}])
  assert.deepEqual(p.write,signed[0].write)
 }
 const applied=cli(y,[...args(raw),'--apply','--expect',signed[0].token])
 assert.equal(applied.result.permissionsGranted,false)
 assert.equal(applied.result.scheduled,false)
 const copy=path.join(y.roots.center,'state/offline',source,'materials/memory',item.file)
 const visible=()=>as('开发',['context'],true)
 const result=visible()
 assert.deepEqual(result,{files:[copy],history:[],rights:false,manager:dev.manager,groups:[],common:[],independent:true})
 assert.deepEqual(fs.readFileSync(copy),bytes)
 const stable=fingerprint(y.home)
 for(const f of inputs){
  assert.equal(applyOffline(y,args(f)).result.written,0)
  assert.deepEqual(visible(),result)
  as('质检',['context'],false)
 }
 assert.deepEqual(fingerprint(y.home),stable)
 // 不改签署，独立进程模拟恰好到期。
 const clock=path.join(y.home,'clock.cjs')
 fs.writeFileSync(clock,'Date.now=()=>'+expires)
 const late={NODE_OPTIONS:y.hostEnv.NODE_OPTIONS+' --require="'+clock.split(path.sep).join('/')+'"'}
 assert.match(as('开发',['context'],false,late),/有效期/)
 const stop=['offline-revoke','--confirmed','--source',source,'--target',dev.key]
 as('开发',stop,false)
 assert.equal(cli(y,stop).disabled,true)
 const revoked=fingerprint(y.home)
 for(const f of inputs){
  cli(y,args(f),false)
  as('开发',['context'],false)
 }
 assert.equal(cli(y,stop).disabled,true)
 assert.deepEqual(fingerprint(y.home),revoked)
 assert.deepEqual(fingerprint(root),untouched)
 assert.deepEqual(fs.readFileSync(copy),bytes)
 assert.deepEqual(y.artifacts(),before)
 t.diagnostic(JSON.stringify({sources:inputs.length,bound:1,rights:false,otherDenied:true,expiredDenied:true,replayDenied:true,network:0}))
})

if(process.env.SYNTHETIC_R2&&process.env.KEEPER_SAMPLES)for(const input of ['输入/直接复制','证据/归档核对-78E7/bsdtar','输入/Skill.zip']){
 test('实装最终落点及静态逐件回读 '+input,async t=>{
 const {generateKeyPairSync,sign}=await import('node:crypto')
 const y=endpoint(t,true,false)
 installCoordination(y)
 const base=process.env.SYNTHETIC_R2,source=path.join(base,input)
 const output=path.join(y.home,'review.json')
 const lines=name=>fs.readFileSync(path.join(base,'预期',name+'.tsv'),'utf8').trim().split(/\r?\n/).slice(1).map(x=>x.split('\t'))
 const index=lines('逐件对照'),permissions=lines('目标权限')
 const byHash=new Map(index.map(([id,,h])=>[h.toLowerCase(),id]))
 assert.equal(byHash.size,26)
 const expected=id=>permissions.find(([name])=>name===id)[4].split(',').filter(n=>n!=='-').sort()
 const to=id=>index.find(x=>x[0]===id)[2].toLowerCase()
 const roster=unpack(fs.readFileSync(cli(y,['prepare']).file)).body.sessions
 const byLabel=n=>roster.find(x=>x.project+'/'+x.name===n)
 const targets={甲星:byLabel('开发/松果'),甲云:byLabel('开发/开发'),乙星:byLabel('测试/测试'),旧星:byLabel('质检/松果'),待定:byLabel('调度/纸舟')}
 const as=(k,ok)=>{
  const who=targets[k],actors=y.sessions.filter(s=>s.provider==='codex'&&s.name===who.name&&s.workspaceId.startsWith(who.project+'::'))
  assert.equal(actors.length,1)
  const [{thread,id}]=actors
  return cli(y,['context'],ok,path.join(y.ctx.project,who.project),{...y.hostEnv,ORCA_AGENT_SESSION_ID:id,CODEX_THREAD_ID:thread})
 }
 const roots=y.roots,start=path.join(base,'预期/目标初态')
 const initial=[]
 for(const [from,to] of [['工作区',roots.workspace],['册架',roots.external],['记忆/外置',path.join(roots.center,'外置记忆')]]){
  const src=path.join(start,from)
  mirror(src,to)
  for(const [file,,sum] of fingerprint(src).filter(x=>x[2]!=='dir'))initial.push([path.join(to,file),sum])
 }
 assert.equal(initial.length,4)
 const cmd=['recover','--file',source,'--include','external=册架|memory=记忆/个人|shared=记忆/共享|advice=记忆/外置|history=历史/获准片段']
 const unchanged=fingerprint(y.home)
 const p=cli(y,cmd)
 assert.deepEqual(fingerprint(y.home),unchanged)
 const check=v=>{
  const r=v.recovery,byId=i=>r.mapping.find(x=>x.sha256===to(i))
  assert.equal(r.mapping.length,20)
  assert.deepEqual(r.unresolved.map(k=>byHash.get(r.mapping.find(x=>x.id===k).sha256)).sort(),['M01','M03','P02','T04'])
  for(const [k,to] of [['M01','M02'],['P02','P01']]){
   const item=byId(k),c=item.referenceChecks[0]
   assert.equal(c.source,byId(to).id)
   assert.equal(c.target,byId(to).target)
   assert.equal(c.sha256,byId(to).sha256)
   assert.equal(c.location,'target-disconnected')
   assert.equal(c.access,'pending')
   assert.equal(item.conflict,k==='P02')
  }
  for(const k of ['M03','T04'])assert.ok(byId(k).referenceChecks.some(c=>c.location==='source-unverified'))
  for(const k of ['T01','T02'])assert.ok(byId(k).referenceChecks.every(c=>c.location==='matched'&&c.access==='pending'))
  assert.equal(r.mapping.some(x=>x.visible),false)
  return byId
 }
 check(p)
 const done=cli(y,[...cmd,'--apply','--expect',p.token])
 const byId=check(done)
 assert.equal(done.result.scheduled,false)
 const disk=k=>{
  const [role,...tail]=byId(k).target.split('/')
  const dest=path.join(roots[role.slice(2,-2)],...tail)
  assert.equal(hash(fs.readFileSync(dest)),to(k))
  return dest
 }
 for(const [from,to] of [['P02','P01'],['M01','M02']]){
  const src=disk(from),text=fs.readFileSync(src,'utf8')
  const rel=text.match(/\]\(([^)]+)\)/)[1],dest=path.resolve(path.dirname(src),rel)
  assert.notEqual(dest,disk(to))
  assert.equal(fs.existsSync(dest),false)
 }
 const prior=initial.find(([name])=>name.endsWith('方法.md'))[0]
 assert.doesNotMatch(fs.readFileSync(prior,'utf8'),/\]\(/)
 const again=cli(y,cmd)
 check(again)
 assert.equal(again.write.length,0)
 for(const k of Object.keys(targets))as(k,false)
 const scopes={甲星:['M01','M02','M03','M04','M05','M07','H01'],甲云:['M01','M02','M03','M04','M05'],乙星:['M06','M08']}
 const claims=Object.entries(scopes).flatMap(([k,items])=>items.map(code=>{
  const {id,sha256}=byId(code)
  const [area,...parts]=id.split('/')
  return {target:targets[k].key,area,file:parts.join('/'),sha256,...(['shared','advice'].includes(area)?{reviewGroup:targets[k].group}:{})}
 }))
 const args=[...cmd,'--associate',output]
 const write=rows=>fs.writeFileSync(output,JSON.stringify(rows))
 for(const extra of [{...claims[0],target:targets.乙星.key},{...claims[0],target:targets.待定.key},claims[0]]){
  write([...claims,extra]);cli(y,args,false)
 }
 write(claims)
 const unsigned=cli(y,args)
 assert.equal(unsigned.bindings.length,0)
 cli(y,[...args,'--apply','--expect',unsigned.token],false)
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),trust=path.join(y.home,'.codex/keeper-trust')
 const dir=path.join(trust,'recovery',p.source)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(trust,'recovery.pem'),publicKey.export({type:'spki',format:'pem'}),{flag:'wx'})
 for(const {scope} of unsigned.references){
  const approval={scope,issued:Date.now()-2000,expires:Date.now()+600000}
  const signature=sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64')
  fs.writeFileSync(path.join(dir,scope.target+'.json'),JSON.stringify({approval,signature}))
 }
 const approved=applyOffline(y,args)
 assert.equal(approved.bindings.length,3)
 assert.equal(approved.result.permissionsGranted,false)
 const actual={}
 const read=k=>{
  const v=as(k,true)
  assert.equal(v.rights,false);assert.deepEqual(v.groups,[])
  const values=[...v.review.map(x=>x.file),...v.files,...v.history]
  for(const item of v.review){
   assert.equal(item.active,false)
   assert.equal(hash(fs.readFileSync(item.file)),item.sha256)
   if(item.sha256===to('M01'))assert.deepEqual(item.edges,[{location:'target-disconnected',access:'pending'}])
  }
  return values.map(file=>byHash.get(hash(fs.readFileSync(file)))).sort()
 }
 for(const k of Object.keys(targets)){
  if(scopes[k]){actual[k]=read(k);assert.deepEqual(read(k),actual[k])}
  else{as(k,false);actual[k]=[]}
  assert.deepEqual(actual[k],expected(k))
 }
 assert.equal(applyOffline(y,args).result.written,0)
 const revoke=k=>cli(y,['offline-revoke','--confirmed','--source',p.source,'--target',k])
 revoke(targets.甲星.key)
 as('甲星',false);as('甲星',false)
 for(const k of ['甲云','乙星'])assert.deepEqual(read(k),expected(k))
 revoke('all')
 for(const k of Object.keys(targets))as(k,false)
 cli(y,args,false)
 for(const [name,sum] of initial)assert.equal(hash(fs.readFileSync(name)),sum)
 t.diagnostic(JSON.stringify({input,version:p.source,unresolved:p.recovery.unresolved,actual,retained:initial.length,
  written:done.result.written,restart:again.write.length,revoked:true,scheduled:false}))
 })
}

if(process.env.KEEPER_SAMPLES)test('实装评估截止，接单和变更迟报均留痕不放行，先评估的同序正例可重启读回',t=>{
 const x=endpoint(t,false,true),call=installCoordination(x)
 const file=path.join(x.home,'window-event.json'),reviewer='质检/松果'
 for(const mode of ['lateIntake','lateChange','ok']){
  const project='sample-'+mode.toLowerCase(),order='review-window',tree='b'.repeat(40)
  const log=path.join(x.roots.center,'state/coordination/reviews',project+'.json')
  const run=(args,ok=true)=>call(x,'综合/调度',args,ok)
  const resume=['--resume',order,'--project',project],update=[...resume,'--event',file]
  let n=0
  const proof=()=>({at:new Date(Date.UTC(2026,0,10,20,30,++n)).toISOString().slice(0,19)+'+08:00',
   id:'local-'+n,evidence:hash(project+'-'+n)})
  const send=(data,args=update,ok=true)=>{
   fs.writeFileSync(file,JSON.stringify(data))
   if(!ok)return run(args,false)
   const view=run(args)
   return run([...args,'--apply','--expect',view.token])
  }
  const add=(type,fields)=>send({type,revision:1,...proof(),...fields})
  const opening=send({schema:2,order,project,requester:'开发',mode:'major',priority:'urgent',bounded:true,risk:'low',
   revision:1,baseline:'a'.repeat(40),range:'同项目',problem:'验前留证',repro:'先实现再评估',interfaces:'本地流程',
   criteria:'原序可核',impact:'评估窗口',change:'保留迟评',deployment:'隔离验证',
   steps:[{id:'main',owner:'开发/松果',role:'执行',duty:'保全',after:[],criteria:'保留记录',eta:'2026-01-11T08:30:00+08:00'},
    {id:'other',owner:reviewer,role:'验证',duty:'同名独验',after:['main'],criteria:'核对回退',eta:'2026-01-11T08:30:00+08:00'}],
   ...proof()},['--file',file])
  const scope=opening.scope
  const assess=stage=>add('parallel',{stage,scope,reviewer,lookup:hash('lookup-'+n),jobs:[],
   independent:false,benefit:false,available:true,reason:'单条时序不可拆分'})
  if(mode!=='lateIntake')assess('intake')
  if(mode==='lateChange')add('early',{note:'紧急先保全'})
  for(const office of opening.required)add('ack',{office,scope})
  for(const office of ['测试','质检'])add('scenario',{office,cases:[{id:office==='测试'?'probe':'check',
   normal:'预先评估',exception:'完成后才报',expected:'迟报保留'}]})
  const steps=['main','other']
  for(const step of steps)add('completed',{step})
  const done=add('implemented',{tree,steps})
  const rows=done.assessment.checklist.map(({id})=>({id,owner:reviewer,reason:'核流程实值',
   modules:['review'],depends:[],prior:null}))
  const impact={scope,tree,changed:['review'],rows}
  const measurement=who=>({tree,included:[],results:rows.map(({id})=>({
   id,actual:'本地实测一致',result:'pass',basis:'observed',evidence:hash(who+id)}))})
  if(mode==='ok'){
   add('matrix',impact);add('selftest',measurement('dev'));add('assembled',{tree})
   add('freeze',{scope,tree});add('submit',{tree});assess('recheck')
   add('passed',{...measurement('qa'),reviewer:[reviewer],release:hash('release')})
  }else{
   const late=assess(mode==='lateChange'?'change':'intake')
   assert.equal(late.assessment.stageGaps.length,1)
   const prev=fs.readFileSync(log)
   for(const [type,fields] of [['matrix',impact],['selftest',measurement('dev')],['freeze',{scope,tree}],
    ['submit',{tree}],['passed',{...measurement('qa'),reviewer:[reviewer],release:hash('release')}]])
    send({type,revision:1,...proof(),...fields},update,false)
   assert.deepEqual(prev,fs.readFileSync(log))
  }
  const bytes=fs.readFileSync(log)
  const final=run(resume)
  assert.equal(final.independentReceipt,mode==='ok');assert.equal(final.enabled,false)
  assert.equal(final.assessment.stageGaps.length,mode==='ok'?0:1)
  assert.equal(final.canFreeze,false)
  if(mode!=='ok'){assert.equal(final.coverage,null);assert.equal(final.submitted,null);assert.equal(final.frozen,false)}
  assert.deepEqual(bytes,fs.readFileSync(log))
  t.diagnostic(JSON.stringify({mode,gaps:[done.assessment.stageGaps.length,final.assessment.stageGaps.length],
   stages:final.assessment.stages.map(v=>[v.stage,v.trigger,v.cutoff?.id,v.late?.id,v.receipt?.id]),
   localReceipt:final.independentReceipt,enabled:final.enabled,hash:hash(bytes)}))
 }
})
