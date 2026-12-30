import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'

test('任务入口与清单只读当前根，重启拒绝旧根、联接、缺件和跨界工作目录',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'job-roots-'))
 const home=path.join(base,'用户')
 fs.mkdirSync(home)
 const source=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../..',import.meta.url))
 function copy(dir,dest){
  fs.mkdirSync(dest,{recursive:true})
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   const a=path.join(dir,e.name),b=path.join(dest,e.name)
   if(e.isDirectory())copy(a,b)
   else if(e.isFile()&&e.name.endsWith('.mjs'))fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL)
  }
 }
 const program=path.join(base,'程序 根','global-rule-manager')
 copy(path.join(source,'scripts'),path.join(program,'scripts'))
 const invoke=(mode)=>{
  const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:path.join(home,'app'),
   LOCALAPPDATA:path.join(home,'local'),CODEX_HOME:path.join(home,'.codex'),ORCA_AGENT_SESSION_ID:'',CODEX_THREAD_ID:'',
   ISOLATED:base,MODE:mode,URL_ROOT:pathToFileURL(program+path.sep).href}
  const result=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e','('+exercise.toString()+')()'],
   {cwd:mode==='first'?base:home,env,encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
 }
 invoke('first')
 invoke('new')
 invoke('restart')
})
async function exercise(){
 const {default:fs}=await import('node:fs'),{default:path}=await import('node:path')
 const {default:assert}=await import('node:assert/strict')
 const {default:os}=await import('node:os')
 const base=process.env.ISOLATED,home=os.homedir(),mode=process.env.MODE
 assert.equal(home,path.join(base,'用户'))
 const load=file=>import(new URL('scripts/'+file+'.mjs',process.env.URL_ROOT))
 const {select,configFile,sealConfig,approveLayout}=await load('engine/roots')
 const put=(file,data)=>{
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,data,{flag:'wx'})
 }
 const make=x=>select(home,{parent:path.join(base,x),skill:path.join(base,'程序 根'),tasks:path.join(base,x,'定时 资料')})
 const old=make('一'),fresh=make('二'),now=mode==='first'?old:fresh
 if(mode!=='restart'){
  const config=configFile(home,now)
  assert.throws(()=>approveLayout({roots:now}),/独立目录见证/)
  put(path.join(now.tasks,'定时任务清单.md'),mode)
  put(path.join(now.tasks,'active/daily/run.mjs'),'throw Error("不可执行")')
  // 与实际落盘顺序一致。只生成配置正文，没有目录见证时不能当作已核环境。
  sealConfig(config,now)
  put(...config)
 }
 const desk=path.join(home,'Desktop')
 const {ledgerLinks,readLedger,ledgerPath}=await load('automation/ledger')
 const {verifiedAction}=await load('automation/tasks')
 assert.equal(ledgerPath(desk),path.join(now.tasks,'定时任务清单.md'))
 assert.equal(readLedger(desk).toString(),mode==='first'?'first':'new')
 assert.equal(ledgerLinks(desk,'../../通用/定时任务清单.md'),'{{tasks}}/定时任务清单.md')
 const cmd=(entry,extra=' daily')=>({cwd:path.dirname(entry),exe:process.execPath,count:1,args:'"'+entry+'"'+extra})
 const entry=(root,dir='daily')=>path.join(root.tasks,'active',dir,'run.mjs')
 const current=cmd(entry(now))
 assert.ok(verifiedAction('daily',current,desk))
 assert.equal(verifiedAction('daily',{...current,cwd:current.cwd+path.sep+'..'+path.sep+'daily'},desk),false)
 assert.equal(verifiedAction('weekly',cmd(entry(now,'weekly'),' weekly'),desk),false)
 if(mode!=='first')assert.equal(verifiedAction('daily',cmd(entry(old)),desk),false)
 const program=path.join(now.skill,'global-rule-manager')
 for(const [id,file,opt] of [['summary','briefing/experience-summary.mjs',' --write'],['memory','daily-memory.mjs','']]){
  assert.ok(verifiedAction(id,{...cmd(path.join(program,'scripts',file),opt),cwd:program},desk))
  assert.equal(verifiedAction(id,cmd(path.join(base,'旧程序',file),opt),desk),false)
 }
 if(mode==='new'){
  const other=path.join(base,'外部')
  put(path.join(other,'run.mjs'),'throw Error()')
  fs.symlinkSync(other,path.dirname(entry(now,'weekly')),'junction')
 }
}
