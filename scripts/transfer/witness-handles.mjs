import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn} from 'node:child_process'

// Node 的普通只读句柄仍允许写入和删除。Windows 本机用只共享读的句柄
// 保护已有见证，直到四件替换返回。路径通过环境传递，不拼入命令。
const holder=String.raw`
$ErrorActionPreference='Stop'
$root=$env:KEEPER_LEASE_DIR
$held=@()
try {
 $owner=[Diagnostics.Process]::GetProcessById([int]$env:KEEPER_LEASE_PID)
 foreach($file in ($env:KEEPER_LEASE_PATHS | ConvertFrom-Json)){
  $held += [IO.File]::Open($file,'Open','Read','Read')
 }
 [IO.File]::WriteAllText([IO.Path]::Combine($root,'ready'),'')
 while(!$owner.HasExited -and ![IO.File]::Exists([IO.Path]::Combine($root,'release'))){
  [Threading.Thread]::Sleep(10)
 }
} finally {
 foreach($stream in $held){ $stream.Dispose() }
 [IO.File]::WriteAllText([IO.Path]::Combine($root,'closed'),'')
}
`
export function withWitnessHandles(files,replace){
 if(!files.length)return replace()
 if(process.platform!=='win32')throw Error('当前平台无法独占见证写入，暂停替换')
 const exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
 fs.accessSync(exe)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-lease-'))
 const name=x=>path.join(dir,x)
 const closed=()=>fs.existsSync(name('closed'))
 const wait=predicate=>{
  const tick=new Int32Array(new SharedArrayBuffer(4))
  const end=performance.now()+15000
  while(!predicate()){
   if(performance.now()>=end)throw Error('见证保护进程未确认，暂停派单')
   Atomics.wait(tick,0,0,10)
  }
 }
 const child=spawn(exe,['-NoProfile','-NonInteractive','-Command',holder],{
  windowsHide:true,stdio:'ignore',env:{SystemRoot:process.env.SystemRoot,TEMP:os.tmpdir(),TMP:os.tmpdir(),
   KEEPER_LEASE_DIR:dir,KEEPER_LEASE_PID:String(process.pid),KEEPER_LEASE_PATHS:JSON.stringify(files)}
 })
 child.once('error',()=>{}) // 同步路径以握手结果为准
 try{
  if(!child.pid)throw Error('不能启动见证保护')
  wait(()=>closed()||fs.existsSync(name('ready')))
  if(closed())throw Error('见证占用或无法取得只读保护')
  const result=replace()
  if(closed())throw Error('见证保护提前结束')
  return result
 }finally{
  fs.writeFileSync(name('release'),'',{flag:'wx'})
  if(child.pid)wait(closed)
  for(const item of ['ready','closed','release'])if(fs.existsSync(name(item)))fs.unlinkSync(name(item))
  fs.rmdirSync(dir)
 }
}
