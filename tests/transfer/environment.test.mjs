import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto'
import {pack} from '../../scripts/transfer/offline-zip.mjs'
const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
function estate(t,legacy=false){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-scope-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const mock=path.join(home,'adapter.cjs')
 fs.writeFileSync(mock,[
  "const cp=require('node:child_process'),d=JSON.parse(process.env.TEST_SCOPE)",
  "cp.execFileSync=(e,a)=>{if(e!=='orca')throw Error('禁止外部调用');const k=a.slice(0,2).join(' '),t=d.commands[k];if(!t)throw Error(k);return JSON.stringify({id:'test',ok:true,result:t,_meta:{runtimeId:'sample'}})}",
  'if(d.observe)('+observe.toString()+')(d.observe)',
  'if(d.fault)('+interrupt.toString()+')(d.fault)',
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const base=path.join(home,'旧环境'),blank=path.join(home,'独立 空白区')
 const mkdir=p=>{fs.mkdirSync(p,{recursive:true});return p}
 mkdir(blank)
 const all=[],projects=[],setups=[]
 function project(id,dir){
  const name=path.basename(dir),main={id:id+'-main',displayName:name,path:mkdir(dir),projectId:'repo:'+id,repoId:id,hostId:'local',instanceId:'i-'+id,projectHostSetupId:'s-'+id,isArchived:false,isMainWorktree:true}
  all.push(main)
  projects.push({kind:'folder',id:main.projectId,sourceRepoIds:[id],displayName:name})
  setups.push({kind:'folder',id:main.projectHostSetupId,hostId:'local',projectId:main.projectId,repoId:id,setupState:'ready',path:dir})
  return main
 }
 function run(args,w,opts={}){
  const {expect=0,cwd=home,user='sample-a',modify=()=>{}}=opts
  const env={...process.env,USERPROFILE:home,HOME:home,CODEX_HOME:path.join(home,'.codex'),LOCALAPPDATA:path.join(home,'local'),
   APPDATA:path.join(home,'app'),ORCA_AGENT_SESSION_ID:w?user:'',CODEX_THREAD_ID:opts.thread||'',NODE_OPTIONS:'--require="'+mock.split(path.sep).join('/')+'"'}
  const commands=structuredClone({
   'agent show':{kind:'chat',orcaSessionId:user,places:[{orcaSessionId:user,kind:'chat',worktreeId:w?.id,agent:'codex',hostId:'local'}]},
   'worktree list':{worktrees:all,hostScope:{hostIds:['local'],omittedHostIds:[]},truncated:false,totalCount:all.length},
   'project list':{projects},'project setups':{setups}
  })
  modify(commands)
  env.TEST_SCOPE=JSON.stringify({commands,observe:opts.observe,fault:opts.fault})
  const r=spawnSync(process.execPath,['--no-warnings',path.join(opts.runtime||root,'scripts',opts.entry||'keeper.mjs'),...args],{cwd,env,encoding:'utf8'})
  if(opts.observe)return r
  assert.equal(r.status,expect,r.stderr+' '+r.stdout.slice(0,130))
  if(expect){assert.equal(r.stdout,'');return r.stderr}
  return opts.plain?r.stdout.trim():JSON.parse(r.stdout)
 }
 const apply=(a,w,opts)=>{
  const p=run(a,w,opts)
  assert.deepEqual(p.conflicts,[])
  const q=run([...a,'--apply','--expect',p.token],w,opts)
  assert.deepEqual(q.roots,p.roots)
  assert.deepEqual(q.write,p.write)
  return q
 }
 const init=['init','--blank']
 const old=legacy?null:apply([...init,'--offline-codex','--parent',base])
 if(old)for(const x of old.projects.slice(0,5))fs.appendFileSync(path.join(x.folder,'AGENTS.md'),'旧资料')
 const digest=(dir=base)=>createHash('sha256').update(JSON.stringify(fs.readdirSync(dir,{recursive:true}).sort().map(n=>{
  const p=path.join(dir,n),s=fs.statSync(p)
  return [n,s.mtimeMs,s.isFile()?fs.readFileSync(p):null]
 }))).digest('hex')
 return {all,projects,setups,project,home,blank,base,apply,run,digest,init,mkdir,old}
}
test('旧环境五项差异与独立空白环境隔离，子工作区和多对话从项目默认绑定复用',t=>{
 const {run,project,home,all,blank,base,apply,digest,init,mkdir,old}=estate(t)
 const actor=project('empty',blank),saved=digest()
 const p=run(init,actor,{cwd:base})
 assert.equal(p.projects.length,6)
 assert.equal(p.roots.workspace,path.join(blank,'codex'))
 assert.equal(p.conflicts.length,0)
 assert.ok(p.write.every(f=>!f.startsWith(base)))
 assert.equal(p.projects.every(x=>x.directory==='拟建'&&!x.binding),true)
 assert.deepEqual(fs.readdirSync(blank),[])
 const start=apply(init,actor)
 if(process.env.KEEPER_EXAMPLE){
  const clean=JSON.stringify({preview:p,result:start.result,written:start.applied},null,2).split(JSON.stringify(home).slice(1,-1)).join('<隔离用户>')
  fs.writeFileSync(process.env.KEEPER_EXAMPLE,clean)
 }
 assert.deepEqual(start.roots,p.roots)
 assert.equal(run(init,actor).write.length,0)
 const group=start.projects.map((p,i)=>project('p'+i,p.folder))
 const dev=group.find(p=>p.displayName==='开发')
 const side={...dev,id:'aux-dev',instanceId:'aux-one',parentWorktreeId:dev.id,isMainWorktree:false,
  path:mkdir(path.join(home,'分支','临时验证')),displayName:'临时验证'}
 all.push(side)
 for(const [w,user] of [[dev,'dev-a'],[dev,'dev-b'],[side,'side-a'],[side,'side-b']]){
  const opts={user,cwd:mkdir(path.join(w.path,'深层','含空格 的目录'))}
  const plan=run(init,w,opts)
  assert.deepEqual(plan.roots,p.roots)
  assert.equal(plan.anchor.subworkspace,w===side)
  assert.equal(plan.write.length,0)
  const row=plan.projects.find(p=>p.name==='开发')
  assert.equal(row.workspaces.length,2)
  assert.equal(row.folder,dev.path)
  assert.equal(plan.projects.every(x=>x.binding&&x.directory==='复用'),true)
  assert.ok(!fs.existsSync(path.join(dev.path,'开发')))
  assert.ok(!fs.existsSync(path.join(side.path,'codex')))
 }
 const prev=project('old',old.projects[0].folder)
 assert.deepEqual(run(['paths'],prev).roots,old.roots)
 assert.equal(digest(),saved)
 const config=fs.readdirSync(path.join(home,'.codex/keeper-layout'),{recursive:true}).filter(n=>n.endsWith('.json'))
 assert.equal(config.length,2)
 for(const file of config)assert.equal(fs.readFileSync(path.join(home,'.codex/keeper-layout',file),'utf8').includes(JSON.stringify(home).slice(1,-1)),false)
})
test('独立核对设置、实例及当前会话，错端、冲突、无宿主和预演后换人均零写',t=>{
 const {project,run,home,blank,digest,init}=estate(t)
 const actor=project('empty',blank),saved=digest()
 const p=run(init,actor)
 for(const modify of [
  d=>d['project list'].projects[0].sourceRepoIds=[],
  d=>d['project setups'].setups[0].setupState='pending',
  d=>d['worktree list'].worktrees[0].isMainWorktree=false,
  d=>d['worktree list'].worktrees[0].isArchived=true,
  d=>d['agent show'].places[0].worktreeId='other',
  d=>d['agent show'].places[0].agent='claude',
  d=>d['worktree list'].truncated=true,
  d=>d['project setups'].setups[0].path=home,
  d=>d['project list'].projects=[]
 ])assert.match(run(init,actor,{expect:1,modify}),/待核/)
 assert.match(run(init,null,{expect:1}),/候选/)
 assert.match(run([...init,'--apply','--expect',p.token],actor,{user:'changed',expect:1}),/预演失效/)
 assert.equal(digest(),saved)
 assert.deepEqual(fs.readdirSync(blank),[])
})
test('同一用户在第二环境显式分设，自选输出重启复用，不接管第一环境',t=>{
 const {run,apply,project,base,blank,digest,home,init}=estate(t)
 const actor=project('empty',blank),saved=digest()
 const other=path.join(home,'分设')
 const args=[...init,'--parent',blank,'--output',path.join(other,'移动包'),'--backup-output',path.join(other,'保全')]
 const start=apply(args,actor)
 assert.deepEqual(run(['paths'],actor).roots,start.roots)
 assert.equal(run(init,actor).write.length,0)
 assert.match(run(['paths','--tasks',path.join(base,'AI管家','自动任务')],actor,{expect:1}),/重叠/)
 assert.equal(digest(),saved)
})

test('原机三版配置不能被 B 单项覆盖或完整显式分设改写',t=>{
 const {home,blank,base,run,project,apply,init,digest,old}=estate(t)
 const active=project('machine',old.projects[0].folder),b=project('blank',blank)
 for(const v of ['二','三'])apply(['paths','--offline-codex','--parent',base,'--external',path.join(base,'资料'+v)])
 const profile=path.join(home,'.codex/keeper-layout')
 const versions=()=>fs.readdirSync(profile).filter(n=>/\.json$/.test(n)).map(n=>fs.readFileSync(path.join(profile,n),'utf8'))
 const before=versions(),saved=digest(),a=run(['paths'],active)
 assert.equal(before.length,3)
 assert.match(run([...init,'--root',blank],b,{expect:1}),/--parent/)
 assert.match(run([...init,'--root',blank],null,{expect:1,cwd:blank}),/候选/)
 const one=run([...init,'--root',path.join(blank,'独立项目区')],b)
 assert.equal(one.roots.workspace,path.join(blank,'独立项目区'))
 assert.ok(one.write.every(f=>!f.startsWith(base)))
 assert.equal(one.provisioning.t01,'拟建')
 assert.equal(one.projects.length,6)
 assert.deepEqual(fs.readdirSync(blank),[])
 const custom=['root','center','history','tasks','external','output','backup-output','skill'].flatMap(k=>['--'+k,path.join(blank,'位置 '+k)])
 const after=apply([...init,...custom],b)
 assert.equal(after.result.t01,'已落盘，未启用')
 assert.equal(after.result.scheduled,false)
 assert.ok(fs.existsSync(path.join(after.roots.tasks,'定时任务清单.md')))
 assert.equal(after.applied.filter(n=>n.startsWith(after.roots.workspace)).length,6)
 assert.deepEqual(run(['paths'],b).roots,after.roots)
 assert.equal(run(init,b).write.length,0)
 assert.deepEqual(run(['paths'],active).roots,a.roots)
 assert.equal(digest(),saved)
 assert.deepEqual(versions(),before)
})

test('单独指定 B 项目目录也只在 B 生成模板和 T01，保全 A 安装联接及配置',t=>{
 const {home,blank,run,project,apply,init,digest,old}=estate(t)
 const b=project('blank',blank)
 const prev=project('machine',old.projects[0].folder)
 const link=path.join(home,'.codex/skills/global-rule-manager')
 const program=path.join(old.roots.skill,'global-rule-manager')
 fs.mkdirSync(path.dirname(link),{recursive:true})
 fs.mkdirSync(path.join(program,'scripts'),{recursive:true})
 fs.writeFileSync(path.join(program,'scripts/keeper.mjs'),'// synthetic')
 fs.symlinkSync(program,link,'junction')
 const before=digest()
 const adopted=path.join(blank,'项目区')
 const result=apply([...init,'--root',adopted],b)
 assert.equal(result.roots.workspace,adopted)
 assert.equal(result.roots.tasks,path.join(blank,'AI管家','自动任务'))
 assert.ok(fs.existsSync(path.join(result.roots.tasks,'定时任务清单.md')))
 assert.match(result.programEntry,/其他环境/)
 assert.equal(run(init,b).write.length,0)
 assert.equal(fs.realpathSync.native(link),program)
 assert.deepEqual(run(['paths'],prev).roots,old.roots)
 assert.equal(digest(),before)
})
test('未绑定的脚本从另一目录调用，缺证停办，完整选择不顶替已有环境',t=>{
 const {home,blank,run,project,apply,init,digest,old}=estate(t)
 const prev=project('machine',old.projects[0].folder),saved=digest()
 assert.match(run(init,null,{cwd:blank,expect:1}),/缺少/)
 assert.match(run([...init,'--parent',blank],null,{expect:1}),/不能选择平台/)
 const b=apply([...init,'--offline-codex','--parent',blank],null,{cwd:blank})
 assert.equal(run([...init,'--offline-codex','--parent',blank],null).write.length,0)
 assert.deepEqual(run(['paths'],prev).roots,old.roots)
 assert.deepEqual(run(['paths','--offline-codex','--parent',blank],null).roots,b.roots)
 assert.equal(digest(),saved)
})

// 在目标进程加载第一份模块前拦截，记录尝试打开、读文本或列内容。配置链本身可以读取。
function observe({data,file,change}){
 const fs=require('node:fs'),path=require('node:path')
 const cp=require('node:child_process'),host=cp.execFileSync
 const counts={files:0,dirs:0,t01:0,changed:0}
 for(const fn of ['execSync','exec','execFile','spawnSync','spawn','fork'])cp[fn]=()=>{throw Error('禁止外部调用')}
 let lists=0
 cp.execFileSync=(e,a)=>{
  const raw=host(e,a)
  if(change&&a.slice(0,2).join(' ')==='worktree list'&&++lists>=2){
   const value=JSON.parse(raw)
   value.result.worktrees.find(x=>x.id===change).instanceId='changed'
   counts.changed++
   return JSON.stringify(value)
  }
  return raw
 }
 function hit(arg,dir){
  if(typeof arg!=='string'||!path.isAbsolute(arg))return
  if(![data,path.join(process.env.HOME,'Desktop/工作区与记忆管家')].some(root=>{
   const rel=path.relative(root,arg)
   return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)
  }))return
  counts[dir?'dirs':'files']++
  if(path.basename(arg)==='定时任务清单.md')counts.t01++
 }
 let inside=false
 for(const api of [fs,fs.promises])for(const name of ['readFile','open','readdir','opendir']){
  const key=api===fs?name+'Sync':name,original=api[key]
  api[key]=function(p,...args){
   if(inside)return original.call(this,p,...args)
   hit(p,name.endsWith('dir'))
   inside=true
   try{return original.call(this,p,...args)}finally{inside=false}
  }
 }
 process.on('exit',()=>fs.writeFileSync(file,JSON.stringify(counts)))
}

const hash=value=>createHash('sha256').update(value).digest('hex')
function previousLayout(t){
 const lab=estate(t,true),{home,base,blank,run,digest,mkdir,project}=lab
 const data=mkdir(path.join(base,'AI管家')),profile=mkdir(path.join(home,'.codex/keeper-layout'))
 const roots={workspace:mkdir(path.join(base,'codex')),center:mkdir(path.join(data,'全局规则管理')),
  history:mkdir(path.join(data,'对话完整记录')),output:mkdir(path.join(data,'迁移备份')),
  skill:mkdir(path.join(data,'Skill')),tasks:mkdir(path.join(data,'自动任务')),external:mkdir(path.join(data,'外部资料'))}
 roots.backup=roots.output
 for(const folder of ['conversations','global','management','memory','plugins','reports','state','外置记忆'])mkdir(path.join(roots.center,folder))
 const names=['综合','开发','质检','测试','杂活','调度']
 const A=names.map((name,i)=>project('a'+i,path.join(roots.workspace,name)))
 for(const name of names)for(const dir of [roots.workspace,blank])
  fs.writeFileSync(path.join(mkdir(path.join(dir,name)),'AGENTS.md'),'# '+name+' 工作约定')
 const ledger=path.join(roots.tasks,'定时任务清单.md')
 fs.writeFileSync(ledger,'# A 的 T01\n| 工作记录-每日21点更新 | 每天 21:00 | daily | windows |\n')
 const starter=mkdir(path.join(roots.center,'state/offline','starter-'+hash('old')))
 for(const rel of ['global/AGENTS.md','catalog.json',...Array.from({length:6},(_,i)=>'advice/'+i+'.md'),
  ...Array.from({length:18},(_,i)=>['RULES.md','memory.md'].map(name=>'sessions/'+hash(String(i)).slice(0,20)+'/'+name)).flat()]){
  const p=path.join(starter,rel)
  mkdir(path.dirname(p))
  fs.writeFileSync(p,rel==='catalog.json'?'{}':'# 旧模板')
 }
 const group=name=>project('b'+names.indexOf(name),path.join(blank,name))
 let previous=null,n=0,before=null
 const append=(workspace=roots.workspace)=>{
  const r={schema:1,previous,before,roots:{...roots,workspace}}
  r.hash=hash(JSON.stringify([r.previous,r.before,r.roots]))
  const bytes=JSON.stringify(r)
  fs.writeFileSync(path.join(profile,String(++n).padStart(8,'0')+'.json'),bytes,{flag:'wx'})
  previous=hash(bytes);before=r.roots
 }
 for(let i=0;i<3;i++)append()
 const body={schema:1,product:'工作区与记忆管家',time:'2025-09-07T00:00:00Z',offline:1,core:1,adapter:'codex/1',
  source:'codex-desktop',extras:[],missing:[],skipped:[],history:[],items:[],sessions:[{
   id:'demo-lead',key:hash('demo').slice(0,20),project:'综合',name:'综合',manager:'综合/综合'}]}
 const zip=path.join(home,'独立包.zip')
 fs.writeFileSync(zip,pack({body,sha256:hash(JSON.stringify(body))}))
 const results=[]
 const sample=(label,w,args,entry)=>{
  const file=path.join(home,'counter-'+results.length+'.json')
  const before=[base,blank,profile].map(p=>digest(p))
  const r=run(args,w,{entry,observe:{data,file},cwd:blank})
  assert.ifError(r.error)
  const counts=JSON.parse(fs.readFileSync(file))
  assert.deepEqual([base,blank,profile].map(p=>digest(p)),before,'须保全 A、B 及配置历史 '+label)
  const value=r.status===0?JSON.parse(r.stdout):null
  const proof={label,exit:r.status,...counts,output:!!r.stdout}
  if(value?.projects)Object.assign(proof,{bindings:value.projects.filter(x=>x.binding).length,conflicts:value.conflicts.length})
  if(value?.t01)proof.sameT01=value.t01===hash(fs.readFileSync(ledger))
  results.push(proof)
  t.diagnostic(JSON.stringify(proof))
  return {value,counts,stderr:r.stderr}
 }
 function blocked(){
  const failed=results.filter(x=>x.exit!==1||x.files||x.dirs||x.output).map(x=>x.label)
  assert.deepEqual(failed,[],'应在读取 A 资料之前阻断')
 }
 return {...lab,roots,names,A,group,append,sample,blocked,zip}
}

test('混合布局只变更 workspace，单项目和六项齐全均须在读取中心或 T01 之前阻断',t=>{
 const {group,A,names,sample,blocked,append,blank,zip,base}=previousLayout(t)
 append(blank)
 const b=group('质检')
 for(const actor of [b,null]){
  const tag=actor?'单项':'无宿主'
  sample(tag+' paths',actor,['paths'])
  sample(tag+' tasks',actor,['tasks'])
  sample(tag+' init',actor,['init','--blank'])
  sample(tag+' install',actor,['--preview'],'transfer/install.mjs')
  sample(tag+' recover',actor,['recover','--file',zip])
 }
 sample('指定 B',b,['paths','--root',blank])
 sample('指定 A',A[0],['paths','--parent',base])
 for(const name of names)if(name!=='质检')group(name)
 sample('六项 paths',b,['paths'])
 sample('六项 tasks',b,['tasks'])
 sample('六项 init',b,['init','--blank'])
 sample('六项接续',b,['context'])
 sample('六项档案',b,['records'])
 sample('六项规则',b,['--lessons'],'resolve-rules.mjs')
 sample('六项早报',b,['--date','2025-09-07'],'briefing/collect.mjs')
 sample('六项夜间读取',b,['--read'],'briefing/experience-summary.mjs')
 sample('六项 install',b,['--preview'],'transfer/install.mjs')
 sample('六项重启',b,['tasks'])
 append()
 sample('第五版恢复 A',A[0],['tasks'])
 sample('第五版无宿主',null,['tasks'])
 blocked()
})

test('混合布局不影响纯离线验包，校验过程不读取环境资料',t=>{
 const {sample,append,blank,zip,home,mkdir}=previousLayout(t)
 append(blank)
 const marker=path.join(mkdir(path.join(home,'Desktop/工作区与记忆管家')),'生效.json')
 fs.writeFileSync(marker,'{损坏')
 const result=sample('独立验包',null,['verify',zip])
 assert.equal(result.value?.ok,true,result.stderr)
 assert.deepEqual(result.counts,{files:0,dirs:0,t01:0,changed:0})
 assert.equal(fs.readFileSync(marker,'utf8'),'{损坏')
})

test('旧三版无独立身份标记时不默认授权，显式核对后若配置分裂，确认令牌作废',t=>{
 const {A,append,base,sample,blocked,blank,run}=previousLayout(t)
 const plan=run(['paths','--parent',base],A[0])
 assert.deepEqual(plan.conflicts,[])
 sample('无绑定旧版默认',A[0],['tasks'])
 sample('旧版无身份任务',null,['tasks'])
 append(blank)
 sample('预演到应用分裂',A[0],['paths','--parent',base,'--apply','--expect',plan.token])
 blocked()
})

test('空白 B 应用复查才换实例时保全，合法方重试一次后换号仍不能读 T01',t=>{
 const {project,blank,run,init,home,digest,apply}=estate(t)
 const w=project('some',blank),a=digest()
 const preview=run(init,w),file=path.join(home,'read.json'),data=path.join(blank,'AI管家')
 const result=run([...init,'--apply','--expect',preview.token],w,{observe:{data,file,change:w.id}})
 const proof=JSON.parse(fs.readFileSync(file))
 t.diagnostic(JSON.stringify({label:'应用前第二轮换实例',exit:result.status,...proof}))
 assert.equal(result.status,1)
 assert.equal(result.stdout,'')
 assert.ok(proof.changed>0)
 assert.deepEqual(fs.readdirSync(blank),[])
 const applied=apply(init,w)
 assert.equal(applied.applied.length,54)
 const before=digest(blank)
 const drift=run(['tasks'],w,{observe:{data,file},modify:d=>{d['worktree list'].worktrees[0].instanceId='changed'}})
 const count=JSON.parse(fs.readFileSync(file))
 t.diagnostic(JSON.stringify({label:'同目录换实例',exit:drift.status,...count}))
 assert.equal(drift.status,1)
 assert.equal(drift.stdout,'')
 assert.equal(count.files+count.dirs,0)
 assert.equal(run(init,w).write.length,0)
 assert.equal(digest(blank),before)
 assert.equal(digest(),a)
})

test('同名换目录或复用旧见证改指其他组，重启不得读取，原件与配置保全',t=>{
 const {home,base,blank,run,old,digest,project}=estate(t)
 const actor=project('host',old.projects[0].folder)
 const profile=path.join(home,'.codex/keeper-layout')
 const first=path.join(profile,'00000001.json')
 const original=fs.readFileSync(first),saved=digest(profile)
 const foreign=path.join(blank,'他组任务')
 function duplicate(from,to){
  fs.mkdirSync(to)
  for(const name of fs.readdirSync(from)){
   const f=path.join(from,name),dst=path.join(to,name)
   if(fs.lstatSync(f).isDirectory())duplicate(f,dst)
   else{
    assert.ok(fs.lstatSync(f).isFile())
    fs.writeFileSync(dst,fs.readFileSync(f),{flag:'wx'})
    assert.deepEqual(fs.readFileSync(dst),fs.readFileSync(f))
   }
  }
 }
 duplicate(old.roots.tasks,foreign)
 function reject(label,data){
  const file=path.join(home,'reads.json')
  const stable=[base,blank,profile].map(d=>digest(d))
  const r=run(['tasks'],actor,{observe:{data,file}})
  const counts=JSON.parse(fs.readFileSync(file))
  t.diagnostic(JSON.stringify({label,exit:r.status,...counts}))
  assert.equal(r.status,1)
  assert.equal(r.stdout,'')
  assert.match(r.stderr,/身份|待核/)
  assert.equal(counts.files+counts.dirs,0)
  assert.deepEqual([base,blank,profile].map(d=>digest(d)),stable)
 }
 for(const dir of [old.roots.tasks,old.projects.find(x=>x.name==='质检').folder]){
  const held=dir+'.held',copy=dir+'.copy'
  fs.renameSync(dir,held)
  duplicate(held,dir)
  assert.notEqual(fs.statSync(dir,{bigint:true}).ino,fs.statSync(held,{bigint:true}).ino)
  reject('同路径重建 '+path.basename(dir),base)
  fs.renameSync(dir,copy)
  fs.renameSync(held,dir)
  assert.deepEqual(run(['paths'],actor).roots,old.roots)
  assert.equal(digest(profile),saved)
 }
 const {hash:previousHash,...body}=JSON.parse(original)
 body.previous=hash(original)
 body.roots.tasks={root:'home',relative:path.relative(home,foreign).split(path.sep).join('/')}
 fs.writeFileSync(path.join(profile,'00000002.json'),JSON.stringify({...body,hash:hash(JSON.stringify(body))}),{flag:'wx'})
 reject('原见证改指他组',blank)
 assert.deepEqual(fs.readFileSync(first),original)
})

test('三版旧配置须显式全量核对，只在授权应用后追加见证，分设时不得丢失旧实例',t=>{
 const {home,base,A,run,apply,roots,digest}=previousLayout(t)
 const config=path.join(home,'.codex/keeper-layout')
 const versions=()=>fs.readdirSync(config).sort().map(n=>hash(fs.readFileSync(path.join(config,n))))
 const saved=versions(),materials=digest(base)
 const args=['paths','--parent',base]
 assert.equal(saved.length,3)
 assert.match(run(args,null,{expect:1}),/待核/)
 const preview=run(args,A[0])
 assert.equal(preview.write.length,1)
 assert.match(preview.anchor.basis,/追加/)
 assert.deepEqual(versions(),saved)
 assert.deepEqual(apply(args,A[0]).roots,roots)
 assert.equal(digest(base),materials)
 assert.deepEqual(versions().slice(0,3),saved)
 assert.equal(run(['paths'],A[0]).write.length,0)
 const changes=['paths','--parent',base,'--output',path.join(base,'迁移输出')]
 apply(changes,null)
 assert.equal(run(['paths'],A[1]).roots.output,changes.at(-1))
 for(const slot of [0,1,5])assert.match(run(['tasks'],A[0],{expect:1,modify:d=>{
  d['worktree list'].worktrees[slot].instanceId+='-changed'
 }}),/实例/)
 assert.deepEqual(versions().slice(0,3),saved)
})

function interrupt({phase,hit}){
 const fs=require('node:fs'),link=fs.linkSync,flush=fs.fsyncSync
 if(phase==='flush')fs.fsyncSync=fd=>{flush(fd);fs.writeFileSync(hit,phase);throw Object.assign(Error('注入刷盘失败'),{code:'EIO'})}
 fs.linkSync=(p,f)=>{
  if(p.endsWith('continuity.pending')){
   fs.writeFileSync(hit,phase)
   if(phase==='after')link(p,f)
   throw Object.assign(Error('注入替换失败'),{code:'EIO'})
  }
  return link(p,f)
 }
}

function signedLayout(t){
 const lab=previousLayout(t)
 const {mkdir,home,base,blank,roots,A,append,group,run}=lab
 append(blank)
 const b=group('质检')
 const trust=mkdir(path.join(home,'.codex/keeper-trust'))
 const journal=path.join(home,'.codex/keeper-layout/continuity')
 const file=path.join(trust,'layout-current.json')
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 fs.writeFileSync(path.join(trust,'layout.pub'),publicKey.export({type:'spki',format:'pem'}))
 const user='lead',thread=randomUUID(),key=hash('codex\0'+thread).slice(0,20)
 const db=new DatabaseSync(path.join(mkdir(path.join(home,'app/orca')),'agent-session-domain.db'))
 db.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT);CREATE TABLE agent_session_store_meta(key TEXT,value TEXT)')
 db.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(user,JSON.stringify({location:{workspaceId:A[0].id},provider:'codex',conversationName:'综合',providerHandleChain:[{handle:{threadId:thread}}]}))
 db.close()
 const native=new DatabaseSync(path.join(home,'.codex/state_5.sqlite'))
 native.exec('CREATE TABLE threads(id TEXT,cwd TEXT,archived INTEGER,source TEXT,agent_path TEXT,agent_role TEXT,attached_thread_parent_id TEXT,memory_mode TEXT)')
 native.prepare('INSERT INTO threads VALUES(?,?,?,?,?,?,?,?)').run(thread,A[0].path,0,'vscode',null,null,null,'enabled')
 native.close()
 const registry=path.join(roots.center,'global/management.json')
 const content=JSON.stringify({schema:1,key,platform:'codex',access:'all-sessions',daily:true})
 fs.writeFileSync(registry,content)
 const pin={key,label:'综合',scope:'general',platform:'codex'}
 fs.writeFileSync(path.join(roots.center,'global/managed-sessions.json'),JSON.stringify({schema:1,entries:[pin]}))
 const args=['--version','3','--parent',base]
 const admin=(a=args,options={})=>run(a,A[0],{entry:'layout-reconcile.mjs',user,thread,...options})
 const issue=(p,until=Date.now()+3600000)=>{
  const data={decision:p.decision,request:p.request,management:hash(content),registration:hash(JSON.stringify(pin)),
   from:new Date(Date.now()-60000).toISOString(),until:new Date(until).toISOString()}
  fs.writeFileSync(file,JSON.stringify({...data,signature:sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')}))
 }
 const apply=(plan,options={})=>admin([...(plan.decision==='revoke'?['--revoke']:args),'--apply','--expect',plan.token],options)
 return {...lab,admin,args,issue,apply,b,file,journal,registry,content}
}

test('独立管理签署的接续只认分裂前六项目和在位目录，隔离错误根并可签署撤回',t=>{
 const {home,A,b,admin,apply,issue,run,roots,digest,blank,base,file,journal,args,sample,blocked,zip}=signedLayout(t)
 const past=()=>[1,2,3,4].map(i=>hash(fs.readFileSync(path.join(home,'.codex/keeper-layout','0000000'+i+'.json'))))
 const saved=past(),old=digest(base),other=digest(blank)
 const review=admin()
 assert.equal(review.allowed,false)
 assert.equal(review.request.projects.length,6)
 assert.deepEqual(review.excluded,[blank])
 assert.ok(!fs.existsSync(journal))
 assert.match(admin(['--version','4','--parent',blank],{expect:1}),/目标/)
 assert.match(admin(['--version','4','--parent',base],{expect:1}),/目标/)
 issue(review)
 const signed=admin()
 assert.equal(signed.allowed,true)
 assert.equal(signed.applied,false)
 assert.equal(admin(args,{user:'other'}).allowed,false)
 assert.match(run(['tasks'],A[0],{expect:1}),/分裂|候选/)
 assert.equal(apply(signed).changed,true)
 assert.equal(apply(signed).changed,false)
 for(const w of A){
  const paths=run(['paths'],w)
  assert.deepEqual(paths.roots,roots)
  assert.equal(paths.write.length,0)
  assert.match(paths.anchor.basis,/签署/)
 }
 assert.equal(run(['tasks'],A[1]).t01,hash(fs.readFileSync(path.join(roots.tasks,'定时任务清单.md'))))
 for(const args of [['tasks'],['paths'],['init','--blank'],['recover','--file',zip],['paths','--parent',base],['local-backup']])sample('B 隔离 '+args[0],b,args)
 sample('无宿主时不采信旧见证',null,['tasks'])
 sample('B 安装预检',b,['--preview'],'transfer/install.mjs')
 sample('B 早报',b,[],'briefing/collect.mjs')
 blocked()
 assert.match(run(['paths','--rollback'],A[0],{expect:1}),/回退/)
 const original=fs.readFileSync(file)
 const stop=admin(['--revoke'])
 issue(stop)
 assert.match(run(['tasks'],A[0],{expect:1}),/已撤回/)
 const q=admin(['--revoke'])
 assert.ok(q.allowed)
 assert.equal(apply(q).changed,true)
 assert.equal(apply(q).changed,false)
 fs.writeFileSync(file,original)
 assert.match(run(['paths'],A[0],{expect:1}),/已撤回/)
 assert.equal(admin().allowed,false)
 assert.equal(fs.readdirSync(journal).length,2)
 assert.equal(run(['verify',zip]).ok,true)
 assert.deepEqual(past(),saved)
 assert.equal(digest(base),old)
 assert.equal(digest(blank),other)
})

test('接续独立授权过期、宿主换号、撤权、主管换任、同名换目录及追加旧版本均停读',t=>{
 const {A,base,admin,run,apply,issue,args,file,content,registry,append,sample,blocked}=signedLayout(t)
 const p=admin()
 issue(p,Date.now()-5000)
 assert.match(admin(args,{expect:1}),/过期/)
 issue(p)
 const valid=fs.readFileSync(file)
 const x=JSON.parse(valid)
 x.request.version=4
 fs.writeFileSync(file,JSON.stringify(x))
 assert.match(admin(args,{expect:1}),/签名/)
 fs.writeFileSync(file,valid)
 const q=admin()
 const change=d=>{d['worktree list'].worktrees[5].instanceId='other'}
 assert.match(apply(q,{expect:1,modify:change}),/不符/)
 assert.equal(apply(q).changed,true)
 assert.match(run(['paths'],A[0],{expect:1,modify:change}),/变化/)
 assert.match(run(['paths'],A[0],{expect:1,modify:d=>d['project setups'].setups.splice(5,1)}),/待核/)
 for(const alter of [{key:hash('other').slice(0,20)},{access:'denied'}]){
  fs.writeFileSync(registry,JSON.stringify({...JSON.parse(content),...alter}))
  assert.match(run(['tasks'],A[2],{expect:1}),/登记/)
 }
 fs.writeFileSync(registry,content)
 const reg=path.join(path.dirname(registry),'managed-sessions.json')
 const original=fs.readFileSync(reg),other=JSON.parse(original)
 other.entries[0].generation=5
 fs.writeFileSync(reg,JSON.stringify(other))
 assert.match(run(['tasks'],A[1],{expect:1}),/主管/)
 fs.writeFileSync(reg,original)
 fs.renameSync(file,file+'.held')
 sample('核准缺失',A[4],['tasks'])
 fs.renameSync(file+'.held',file)
 const external=path.join(base,'AI管家','外部资料')
 fs.renameSync(external,external+'.held')
 fs.mkdirSync(external)
 sample('同名目录换入',A[1],['tasks'])
 fs.renameSync(external,external+'.new')
 fs.renameSync(external+'.held',external)
 append()
 sample('追加历史不能套用接续',A[0],['paths'])
 blocked()
})

test('接续写前和原生发布后抛错，两种情况下均不启用并可核对后重试',t=>{
 const {A,home,admin,run,issue,apply,journal}=signedLayout(t)
 issue(admin())
 const plan=admin()
 for(const phase of ['before','after','flush']){
  const hit=path.join(home,phase)
  assert.match(apply(plan,{expect:1,fault:{phase,hit}}),/EIO/)
  assert.equal(fs.readFileSync(hit,'utf8'),phase)
  assert.deepEqual(fs.readdirSync(journal),[])
  assert.equal(admin().applied,false)
  assert.match(run(['tasks'],A[0],{expect:1}),/分裂|候选/)
 }
 assert.equal(apply(plan).changed,true)
 assert.ok(run(['tasks'],A[0]).t01)
})

test('接续原六项目后仍须独立核准本机来源，升级、联接重启和两种撤回互不代替',t=>{
 const {A,home,roots,admin,run,issue,apply}=signedLayout(t)
 issue(admin())
 apply(admin())
 const setup=(args,plain=false)=>run(args,A[0],{entry:'transfer/install.mjs',plain})
 const link=path.join(home,'.codex/skills/global-rule-manager')
 const target=path.join(roots.skill,'global-rule-manager')
 const global=path.join(roots.center,'global')
 setup([],true)
 assert.equal(fs.realpathSync.native(link),target)
 const doc=path.join(target,'references/lineage.json'),standard=JSON.parse(fs.readFileSync(doc))
 for(const row of standard.nodes){
  if(['M01','F01'].includes(row.id))row.locator=row.locator.replace('-home-demo','-home-sample')
  if(['S04','S05','S06'].includes(row.id))row.name+='-adapted'
 }
 fs.writeFileSync(doc,JSON.stringify(standard))
 const write=(n,v)=>fs.writeFileSync(path.join(global,n+'.json'),JSON.stringify({schema:1,...v}),{flag:'wx'})
 write('sources',{nodes:standard.nodes,skillInventory:standard.skillInventory,skillInventoryDate:standard.skillInventoryDate})
 write('memory-allowlist',{codex:[],claude:['MEMORY.md']})
 write('scopes',{groups:[],scopes:{}})
 const first=setup(['--preview'])
 assert.equal(first.allowed,false)
 const request=first.registration.adaptation.request
 assert.equal(request.changes.length,5)
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const folder=path.join(home,'.codex/keeper-trust/lineage')
 fs.mkdirSync(folder)
 fs.writeFileSync(path.join(folder,'../lineage.pub'),publicKey.export({type:'spki',format:'pem'}))
 const data={...request,decision:'approve',issuedAt:new Date(Date.now()-10000).toISOString(),until:new Date(Date.now()+300000).toISOString()}
 fs.writeFileSync(path.join(folder,request.environment+'.json'),JSON.stringify({...data,signature:sign(null,Buffer.from(JSON.stringify(data)),privateKey).toString('base64')}))
 const preview=setup(['--preview'])
 assert.equal(preview.allowed,true,JSON.stringify(preview.issues))
 setup(['--upgrade',preview.previous],true)
 assert.equal(fs.realpathSync.native(link),target)
 assert.equal(setup(['--preview']).previous,preview.incoming)
 assert.deepEqual(run(['paths'],A[1],{runtime:link}).roots,roots)
 const current=()=>run([],A[0],{runtime:link,entry:'lineage.mjs'})
 const summary=current()
 assert.ok(summary.nodes>=standard.nodes.length)
 assert.match(fs.readFileSync(summary.page,'utf8'),/-home-sample/)
 fs.writeFileSync(path.join(folder,hash(JSON.stringify(data))+'.revoked'),'')
 assert.equal(setup(['--preview']).allowed,false)
 run([],A[0],{runtime:link,entry:'lineage.mjs',expect:1})
 assert.deepEqual(run(['paths'],A[0],{runtime:link}).roots,roots)
 issue(admin(['--revoke']))
 apply(admin(['--revoke']))
 run(['paths'],A[0],{runtime:link,expect:1})
})

test('合版边界 分裂接续核准后后台缺身份或归属不符，禁止借用已有主管证明读取资料',t=>{
 const {A,b,admin,issue,apply,run,sample,blocked,roots}=signedLayout(t)
 issue(admin())
 assert.equal(apply(admin()).changed,true)
 const entries=[
  ['paths',['paths']],
  ['tasks',['tasks']],
  ['00:00',[],'daily-memory.mjs'],
  ['00:10',['--write'],'briefing/experience-summary.mjs'],
  ['重核',['--read'],'briefing/experience-summary.mjs'],
  ['08:30',['--date','2025-09-07'],'briefing/collect.mjs'],
  ['规则',['--lessons'],'resolve-rules.mjs']
 ]
 for(const [label,w] of [['无宿主',null],['隔离环境',b]]){
  for(const [name,args,entry] of entries){
   const r=sample(label+' '+name,w,args,entry)
   assert.match(r.stderr,/环境待核/)
   assert.deepEqual(r.counts,{files:0,dirs:0,t01:0,changed:0})
  }
 }
 blocked()
 assert.deepEqual(run(['paths'],A[0]).roots,roots)
 assert.equal(run(['tasks'],A[1]).t01,hash(fs.readFileSync(path.join(roots.tasks,'定时任务清单.md'))))
})
