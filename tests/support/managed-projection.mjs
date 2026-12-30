import {syncBuiltinESMExports} from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import cp from 'node:child_process'
import assert from 'node:assert/strict'
const home=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-test-only-'))
process.env.USERPROFILE=process.env.HOME=home
assert.equal(os.homedir(),home)
const desk=path.join(home,'Desktop'),file=path.join(desk,'注意事项/通用/定时任务清单.md')
fs.mkdirSync(path.dirname(file),{recursive:true})
const name='工作记录-每日21点更新'
fs.writeFileSync(file,'| '+name+' | 每天 21:00 | daily | windows |\n')
const run=cp.execFileSync
let state='Ready',fault=false,writes=0,calls=0
cp.execFileSync=(exe,args)=>{
 assert.equal(exe,'powershell.exe')
 const code=Buffer.from(args.at(-1),'base64').toString('utf16le')
 const control=code.includes('Disable-ScheduledTask')
 const synthetic=code.replaceAll('Get-ScheduledTaskInfo','Read-SyntheticInfo').replaceAll('Get-ScheduledTask','Read-SyntheticTasks').replaceAll('Disable-ScheduledTask','Set-SyntheticStatus').replaceAll('[TimeZoneInfo]::Local.Id',"'Asia/Shanghai'")
 assert.doesNotMatch(synthetic,/ScheduledTask|Invoke-|Register-|Start-Process/i)
 const funcs=String.raw`
function Read-SyntheticTasks {
 $arg='"'+$env:TESTDIR+'\run.mjs" daily'
 [pscustomobject]@{TaskName='工作记录-每日21点更新';TaskPath=$env:TP;Description='';State=$env:TESTSTATE;Actions=@([pscustomobject]@{Execute=$env:TESTEXE;WorkingDirectory=$env:TESTDIR;Arguments=$arg});Triggers=@([pscustomobject]@{DaysInterval=1;StartBoundary='2026-01-01T21:00:00'})}
}
function Read-SyntheticInfo {process{[pscustomobject]@{LastRunTime=$null;NextRunTime=$null}}}
function Set-SyntheticStatus($InputObject){if($InputObject.TaskPath -ne '\'){throw 'wrong target'};[Console]::WriteLine('HIT')}
`
 const tp=control&&fault?'\\Else\\':'\\'
 if(control)calls++
 const result=run(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(funcs+synthetic,'utf16le').toString('base64')],{env:{...process.env,TESTEXE:process.execPath,TESTDIR:path.join(desk,'工作积累/工作记录自动更新'),TP:tp,TESTSTATE:state},encoding:'utf8',windowsHide:true,stdio:'pipe'})
 if(control){assert.equal(result.trim(),'HIT');writes++;state='Disabled'}
 return result
}
syncBuiltinESMExports()
const {manage,status}=await import(pathToFileURL(path.join(process.argv[2],'scripts/automation/tasks.mjs')))
const first=status()[0]
assert.equal(first.verified,true)
assert.deepEqual(first.issues,[])
assert.equal(first.last,null);assert.equal(first.next,null);assert.equal(first.exit,null)
fault=true
assert.throws(()=>manage('daily','disable',true))
assert.equal(writes,0);assert.equal(calls,1)
assert.ok(!fs.readFileSync(file,'utf8').includes('disable'))
fault=false
manage('daily','disable',true)
assert.equal(writes,1);assert.equal(calls,2)
assert.ok(fs.readFileSync(file,'utf8').includes('disable'))
fs.rmSync(home,{recursive:true,force:false})
console.log('PowerShell simulated object control: final path changed 0, valid root 1; synthetic ledger ok')
