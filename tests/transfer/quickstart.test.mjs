import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
test('手册与实装包相对链接、脚本和独立入口一致',()=>{
 const docs=fs.readdirSync(path.join(root,'references'),{recursive:true}).filter(n=>n.endsWith('.md')).map(n=>path.join('references',n))
 for(const file of ['README.md','SKILL.md',...docs]){
  const s=fs.readFileSync(path.join(root,file),'utf8')
  for(const [,url] of s.matchAll(/\]\(([^)]+)\)/g)){
   if(/^(?:https?:|#)/.test(url))continue
   const dest=path.resolve(root,path.dirname(file),decodeURIComponent(url.split('#')[0]))
   assert.ok(!path.relative(root,dest).startsWith('..')&&fs.existsSync(dest),file+' '+url)
  }
  if(docs.includes(file))continue
  for(const [script] of s.matchAll(/scripts\/[\w/-]+\.mjs/g))assert.ok(fs.existsSync(path.join(root,script)),script)
 }
})
test('手册首次使用、已建目录、版本与重启、手工资料留存及回退',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-manual-'))
 t.after(()=>fs.rmSync(home,{force:true,recursive:true}))
 const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:path.join(home,'app'),LOCALAPPDATA:path.join(home,'local'),
  CODEX_HOME:path.join(home,'.codex'),CODEX_THREAD_ID:'',ORCA_AGENT_SESSION_ID:''}
 const parent=path.join(home,'可选 父目录'),outside=path.join(parent,'orca','保留.md')
 fs.mkdirSync(path.dirname(outside),{recursive:true})
 fs.writeFileSync(outside,'外部')
 const run=(base,script,args,ok=true)=>{
  const r=spawnSync(process.execPath,['--no-warnings',path.join(base,'scripts',script+'.mjs'),...args],
   {cwd:home,env,encoding:'utf8'})
  assert.equal(r.status,ok?0:1,JSON.stringify([args,r.stdout.slice(0,160),r.stderr]))
  return ok?r.stdout:r.stderr
 }
 const tool=(...args)=>JSON.parse(run(root,'keeper',args))
 const install=(...args)=>run(root,'transfer/install',args)
 const a=['init','--blank','--offline-codex','--parent',parent]
 const plan=tool(...a)
 assert.equal(plan.conflicts.length,0)
 assert.equal(plan.workspaceStatus.length,6)
 assert.equal(plan.coordination.review.schema,2)
 assert.equal(plan.coordination.helpers.executionLimit,4)
 assert.equal(plan.coordination.helpers.retentionLimit,4)
 assert.equal(plan.coordination.helpers.registered,false)
 assert.match(plan.coordination.review.amend,/--amend FILE$/)
 assert.equal(fs.existsSync(plan.roots.center),false)
 assert.equal(plan.roots.backup,plan.roots.output)
 assert.equal(plan.roots.workspace,path.join(parent,'codex'))
 assert.ok(tool(...a,'--apply','--expect',plan.token).applied.length)
 const t01=path.join(plan.roots.tasks,'定时任务清单.md')
 const actual=fs.readFileSync(t01,'utf8')
 const row=actual.split('\n').filter(l=>l.includes('| memory |'))
 assert.equal(row.length,1);assert.match(row[0],/00:00.*windows.*沿原号查因.*当期回执/)
 assert.match(actual,/00:10.*summary.*windows/)
 assert.match(actual,/08:30.*briefing.*codex/)
 t.diagnostic(JSON.stringify({memory:row[0],registered:plan.coordination.helpers.registered}))
 assert.equal(tool(...a).write.length,0)
 for(const p of ['综合','开发','质检','测试','杂活','调度']){
  const file=path.join(plan.roots.workspace,p,'AGENTS.md')
  const body=fs.readFileSync(file,'utf8')
  assert.equal(body.split('## 临时助手（'+p+'）').length,2)
  assert.match(body,/零点按域/)
  if(['开发','质检','测试','调度'].includes(p)){
   assert.match(body,/独验通过项可引用/)
   assert.match(body,/变更不替代接单/)
   assert.match(body,/先查原操作和复发见证/)
  }
  assert.equal(fs.readFileSync(t01,'utf8'),actual)
 }
 const userLedger=actual.split('\n').map(l=>l.includes('| memory |')?l.split('|').slice(0,5).join('|')+' | 旧说明 |':l).join('\n')+'\n人工备注保留\n'
 fs.writeFileSync(t01,userLedger)
 assert.equal(tool(...a).write.length,0)
 assert.equal(fs.readFileSync(t01,'utf8'),userLedger)
 const preview=()=>JSON.parse(install('--preview'))
 const next=preview()
 const link=path.join(home,'.codex','skills','global-rule-manager')
 install()
 assert.equal(fs.realpathSync(link),next.target)
 assert.equal(preview().previous,next.incoming)
 const keep=path.join(plan.roots.external,'个人说明.md')
 fs.writeFileSync(keep,'仅本机')
 fs.writeFileSync(path.join(next.target,'README.md'),'旧版测试')
 const old=preview()
 assert.notEqual(old.previous,next.incoming)
 install('--upgrade',old.previous)
 assert.equal(preview().previous,next.incoming)
 assert.equal(fs.readFileSync(keep,'utf8'),'仅本机')
 assert.equal(fs.readFileSync(t01,'utf8'),userLedger)
 assert.equal(JSON.parse(run(link,'keeper',['coordinate'])).enabled,false)
 assert.deepEqual(JSON.parse(run(link,'keeper',['coordinate'])).review,plan.coordination.review)
 const assistants=JSON.parse(run(link,'keeper',['coordinate','--helpers']))
 assert.equal(assistants.executionLimit,4)
 assert.equal(assistants.retentionLimit,4)
 assert.equal(assistants.enabled,false)
 assert.equal(assistants.examples.length,6)
 assert.deepEqual(JSON.parse(run(link,'keeper',['paths','--offline-codex','--parent',parent])).roots,plan.roots)
 assert.match(run(link,'keeper',['records'],false),/\S/)
 const bad=path.join(home,'占位.zip')
 fs.writeFileSync(bad,'placeholder')
 assert.match(run(link,'keeper',['verify',bad],false),/\S/)
 install('--rollback',old.previous,next.incoming)
 assert.equal(preview().previous,old.previous)
 assert.equal(fs.readFileSync(keep,'utf8'),'仅本机')
 assert.equal(fs.readFileSync(outside,'utf8'),'外部')
 assert.deepEqual(fs.readdirSync(path.dirname(outside)),['保留.md'])
 assert.equal(fs.readdirSync(plan.roots.workspace).length,6)
 assert.equal(fs.readdirSync(path.join(parent,'AI管家')).length,6)
})

test('OpenCode 候选不能发起 Codex 文件操作。离线模板重启和宿主冲突不建会话',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'preview-only-'))
 t.after(()=>fs.rmSync(home,{force:true,recursive:true}))
 const parent=path.join(home,'合成环境'),folder=path.join(parent,'codex','调度')
 const log=path.join(home,'forbidden'),guard=path.join(home,'no-host.cjs')
 fs.mkdirSync(folder,{recursive:true})
 fs.writeFileSync(guard,[
  "const cp=require('node:child_process')",
  "for(const k of ['exec','execSync','execFile','execFileSync','spawn','spawnSync','fork'])cp[k]=()=>{",
  " require('node:fs').appendFileSync(process.env.DENIED_CALL,'called');throw Error('禁止宿主调用')}",
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const cmd=['init','--blank','--parent',parent]
 const run=(args,candidate='',other='',ok=true)=>{
  const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:path.join(home,'app'),LOCALAPPDATA:path.join(home,'local'),
   CODEX_HOME:path.join(home,'.codex'),CODEX_THREAD_ID:'',ORCA_AGENT_SESSION_ID:other,OPENCODE_SESSION_ID:candidate,
   DENIED_CALL:log,NODE_OPTIONS:'--require="'+guard.replaceAll('\\','/')+'"'}
  const r=spawnSync(process.execPath,['--no-warnings',path.join(root,'scripts/keeper.mjs'),...args],
   {cwd:home,env,encoding:'utf8'})
  assert.ok(!fs.existsSync(log))
  assert.equal(r.status,ok?0:1,r.stderr)
  if(candidate)assert.ok(!r.stdout.includes(candidate))
  return ok?JSON.parse(r.stdout):r.stderr
 }
 const files=[...cmd,'--offline-codex']
 assert.match(run(cmd,'','',false),/不能选择平台/)
 for(const arg of ['ses_dummy','ses_old','ses_fork']){
  assert.match(run(cmd,arg,'',false),/来源待核/)
  assert.match(run(files,arg,'',false),/来源待核/)
  assert.equal(run(['platform','status'],arg).identity,'pending')
 }
 const noid=run(files),one=run(files),again=run(files)
 assert.deepEqual(one,again)
 assert.match(noid.openCode.initiator,/待核/)
 assert.match(one.openCode.initiator,/待核/)
 assert.equal(one.openCode.checked,false)
 for(const plan of [one,noid,run(['paths','--offline-codex','--parent',parent])]){
  assert.equal(plan.projects.length,6)
  assert.ok(plan.projects.every(x=>x.binding===null&&!x.openCode.roleBound&&!x.openCode.authorized&&
   !x.openCode.reuseVerified&&x.openCode.session==='待核'&&x.openCode.creation==='待独立核准'&&x.openCode.template===x.guide))
  assert.ok(!plan.provisioning.hostChanges&&!plan.openCode.created&&!plan.openCode.permissionsInherited)
 }
 assert.match(run(['init','--blank'],'ses_old','',false),/宿主证据/)
 assert.match(run(cmd,'ses_old','synthetic',false),/来源待核/)
 assert.match(run([...cmd,'--map',path.join(home,'无权.json')],'ses_dummy','',false),/不办理/)
 assert.equal(one.projects.find(x=>x.name==='调度').directory,'复用')
 assert.equal(fs.readdirSync(folder).length,0)
 const original=path.join(folder,'AGENTS.md')
 fs.writeFileSync(original,'合成外部差异',{flag:'wx'})
 const conflict=run(files)
 assert.equal(conflict.projects.find(x=>x.name==='调度').openCode.template,'冲突保全')
 assert.notEqual(conflict.token,one.token)
 assert.ok(!conflict.openCode.created)
 assert.deepEqual(run(files),conflict)
 assert.deepEqual(fs.readdirSync(parent),['codex'])
 assert.equal(fs.readFileSync(original,'utf8'),'合成外部差异')
 assert.ok(!fs.existsSync(path.join(home,'.codex')))
 t.diagnostic(JSON.stringify({platform:one.openCode.platform,projects:one.projects.length,preview:one.openCode.mode,
  started:0,modified:0,conflict:conflict.conflicts.length,role:false,authorized:false}))
})
