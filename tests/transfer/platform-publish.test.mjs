import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {verifiedScope,platforms} from '../../scripts/engine/platform-scope.mjs'
import {initialize} from '../../scripts/transfer/platform-command.mjs'
import {runScheduled} from '../../scripts/automation/platform-tasks.mjs'
import {publish} from '../../scripts/transfer/offline-io.mjs'

function temporary(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'claim-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 return root
}
function context(root,platform){
 const proof={manager:path.join(root,'manager'),workspace:path.join(root,platform),
  platform,session:'demo',thread:'thread',grant:'local',project:'project',instance:'current',groups:[],sandbox:true}
 return verifiedScope(()=>proof)
}
function init(root){
 fs.mkdirSync(path.join(root,'manager'))
 for(const p of platforms){
  fs.mkdirSync(path.join(root,p))
  const ctx=context(root,p)
  initialize(ctx,{apply:true,expect:initialize(ctx,{}).token})
 }
}

async function child(root,platform,kind,index,cold){
 const ctx=context(root,platform)
 const id=kind==='common'?'briefing':'memory',period='2032-04-08'
 const job={id,period,kind}
 let calls=0,barrier=false
 // Test-only barrier after discovery of the missing parent, before the real
 // mkdir. Never synthesize EEXIST. Each participant has its own Node process.
 const mkdir=fs.mkdirSync
 if(cold)fs.mkdirSync=function(dir,...args){
  if(!barrier&&dir===path.join(root,'manager','自动任务')){
   barrier=true
   fs.writeFileSync(path.join(root,'ready-'+index),'',{flag:'wx'})
   const until=Date.now()+15000,signal=new Int32Array(new SharedArrayBuffer(4))
   while(![0,1,2].every(i=>fs.existsSync(path.join(root,'ready-'+i)))){
    if(Date.now()>=until)throw Error('未到齐')
    Atomics.wait(signal,0,0,5)
   }
  }
  return mkdir(dir,...args)
 }
 const driver={
  definition:()=>job,authorize:e=>({...e,allowed:true}),
  execute:()=>{calls++},
  readBack:operation=>calls?{operation,platform,owner:ctx.scope.owner,state:'completed',digest:'a'.repeat(64)}:
   {operation,platform,kind,period,state:'not-run',complete:true}
 }
 const result=await runScheduled(ctx,id,driver)
 return {pid:process.pid,platform,barrier,calls,...result}
}

const url=name=>new URL('../../scripts/'+name+'.mjs',import.meta.url).href
function launch(root,p,kind,i,cold){
 const program=[
  "import fs from 'node:fs';import path from 'node:path'",
  'import {verifiedScope} from '+JSON.stringify(url('engine/platform-scope')),
  'import {runScheduled} from '+JSON.stringify(url('automation/platform-tasks')),
  context.toString(),child.toString(),
  'console.log(JSON.stringify(await child(...JSON.parse(process.argv[1]))))'
 ].join('\n')
 return new Promise((resolve,reject)=>{
  const sub=spawn(process.execPath,['--input-type=module','--eval',program,JSON.stringify([root,p,kind,i,cold])],
   {cwd:root,env:{SystemRoot:process.env.SystemRoot,HOME:root,USERPROFILE:root,TMP:root,TEMP:root}})
  let out='',err=''
  sub.stdout.on('data',b=>{out+=b})
  sub.stderr.on('data',b=>{err+=b})
  sub.on('error',reject)
  sub.on('close',code=>{
   try{resolve(code?{code,err}:JSON.parse(out))}catch(e){reject(e)}
  })
 })
}
for(const [kind,same,ready] of [['platform',false,false],['platform',false,true],['common',false,false],['platform',true,false]]){
 test('三进程首次争用及重启 '+kind+(same?' 同一端':' 三端')+(ready?' 预置':' 冷目录'),async t=>{
  const root=temporary(t)
  init(root)
  const tasks=path.join(root,'manager','自动任务')
  if(ready)for(const p of platforms)for(const part of ['once','receipts'])
   fs.mkdirSync(path.join(tasks,'platforms',p,part),{recursive:true})
  const count=kind==='common'||same?1:3
  for(const round of [1,2]){
   const rows=await Promise.all(platforms.map((p,i)=>launch(root,same?'codex':p,kind,i,!ready&&round===1)))
   t.diagnostic(JSON.stringify({kind,same,ready,round,rows}))
   assert.ok(rows.every(x=>!x.code&&x.barrier===(!ready&&round===1)),JSON.stringify(rows))
   assert.equal(new Set(rows.map(x=>x.pid)).size,3)
   assert.equal(new Set(rows.map(x=>x.operation)).size,count)
   assert.equal(rows.reduce((n,x)=>n+x.calls,0),round===1?count:0)
   assert.ok(rows.every(x=>x.invoked===(x.calls===1)))
   const files=fs.readdirSync(tasks,{recursive:true}).filter(x=>x.endsWith('.json'))
   for(const sub of ['once','receipts']){
    const found=files.filter(n=>n.split(path.sep).includes(sub))
    assert.equal(found.length,count)
    assert.deepEqual(found.map(f=>JSON.parse(fs.readFileSync(path.join(tasks,f))).operation).sort(),
     [...new Set(rows.map(x=>x.operation))].sort())
   }
   if(round===2)assert.equal(rows.filter(x=>x.state==='completed').length,kind==='common'?1:3)
  }
 })
}

test('复用其他写方创建的父目录，冲突、链接和其他错误不放行，回退不移除他方目录',t=>{
 const base=temporary(t),mkdir=fs.mkdirSync
 const target=path.join(base,'peer')
 for(const mode of ['folder','file','link','io']){
  const dir=path.join(base,mode)
  const file=path.join(dir,'data')
  fs.mkdirSync=function(p,...args){
   if(p===dir){
    if(mode==='file')fs.writeFileSync(dir,'peer')
    else if(mode==='link'){mkdir(target);fs.symlinkSync(target,dir,'junction')}
    else mkdir(dir)
    if(mode==='io')throw Object.assign(Error('injected'),{code:'EIO'})
   }
   return mkdir(p,...args)
  }
  try{
   assert.throws(()=>publish([[file,Buffer.from('test')]],undefined,stage=>{
    if(stage==='after')throw Error('rollback')
   },[dir]),mode==='folder'?/rollback/:mode==='file'?/目录冲突/:mode==='io'?/injected/:/链接/)
   assert.ok(fs.lstatSync(dir))
   assert.ok(!fs.existsSync(file))
  }finally{fs.mkdirSync=mkdir}
 }
})
test('写入遇到其他错误，即使同号文件出现也不吞错或冒领',async t=>{
 const root=temporary(t)
 init(root)
 const ctx=context(root,'codex'),link=fs.linkSync
 let calls=0
 const job={id:'memory',period:'2032-04-08',kind:'platform'}
 const driver={definition:()=>job,authorize:q=>({...q,allowed:true}),
  readBack:operation=>({...job,operation,platform:'codex',state:'not-run',complete:true}),execute:()=>{calls++}}
 fs.linkSync=(file,target)=>{
  fs.copyFileSync(file,target,fs.constants.COPYFILE_EXCL)
  throw Object.assign(Error('other publication error'),{code:'EIO'})
 }
 try{
  await assert.rejects(runScheduled(ctx,'x',driver),/other publication error/)
 }finally{fs.linkSync=link}
 assert.equal((await runScheduled(ctx,'x',driver)).state,'held')
 assert.equal(calls,0)
})
test('目标目录被换成另一空目录时保留现状',t=>{
 const dir=path.join(temporary(t),'once')
 assert.throws(()=>publish([],undefined,undefined,[dir],()=>{
  fs.renameSync(dir,dir+'-first')
  fs.mkdirSync(dir)
  throw Error('stop')
 }),/stop/)
 assert.ok(fs.existsSync(dir))
 assert.ok(fs.existsSync(dir+'-first'))
})
