import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fixture} from '../support/fixture.mjs'
import {hash} from '../../scripts/engine/core.mjs'
import {manage,tasks,audit} from '../../scripts/automation/tasks.mjs'
import {probe} from '../../scripts/catalog/catalog.mjs'
import {scan} from '../../scripts/scan-conflicts.mjs'
import {resolve} from '../../scripts/resolve-rules.mjs'
import {ledger,ledgerPath,readLedger,linkLedger,replaceLedger,ledgerLinks} from '../../scripts/automation/ledger.mjs'

const source={id:'T01',locator:'desktop:'+ledger}
function setup(t){
 const f=fixture(t),desk=f.ctx.desktop
 const main=ledgerPath(desk),alias=path.join(desk,'本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 const root=path.join(desk,'工作区与记忆管家')
 fs.mkdirSync(path.dirname(alias),{recursive:true})
 fs.linkSync(main,alias)
 return {...f,desk,main,alias,root}
}
function sample(t){
 const f=setup(t),{desk,main,alias}=f,name=tasks.daily[0]
 const original='| '+name+' | 每天 21:00 | 手工 21:00 |\n历史'
 fs.writeFileSync(main,original)
 const both=()=>[main,alias].map(p=>fs.readFileSync(p,'utf8'))
 const cwd=path.join(desk,'工作积累/工作记录自动更新')
 const read=()=>audit([{taskPath:'\\',managed:false,endpoint:'windows',name,time:'22:00',state:'Ready',exe:process.execPath,cwd,
  args:'"'+path.join(cwd,'run.mjs')+'" daily',daily:true,timezone:'Asia/Shanghai'}],fs.readFileSync(main,'utf8'),desk)
 const sync=()=>manage('daily','sync',true,read,()=>assert.fail('禁止业务执行'),desk)
 return {...f,sync,original,both}
}
function inject(hook,run){
 const original=fs.fsyncSync
 let n=0
 fs.fsyncSync=fd=>{original(fd);hook(++n)}
 try{run()}finally{fs.fsyncSync=original}
 return n
}
for(const entry of ['alias','main'])test('T01 回读前外部改写 '+entry,t=>{
 const f=sample(t)
 assert.throws(()=>inject(n=>{if(n===1){fs.writeFileSync(f[entry],'人工值');throw Error('external')}},f.sync),/冲突/)
 console.log(entry,'manual preserved',f.both().every(v=>v==='人工值'))
 assert.deepEqual(f.both(),['人工值','人工值'])
})
test('T01 同步无第二次独立提交，重复请求不增记录',t=>{
 const f=sample(t)
 let failure=false
 try{inject(n=>{if(n===2)throw Error('second fsync')},f.sync)}catch{failure=true}
 const text=f.both()[0]
 console.log('second failure',failure,'time22',text.includes('每天 22:00'),'receipt',text.includes('同步已核实'))
 assert.equal(failure,false)
 assert.match(text,/每天 22:00/)
 assert.match(text,/同步已核实/)
 f.sync();f.sync()
 assert.deepEqual(f.both(),[text,text])
})
test('T01 独立刷盘失败恢复两入口，重试一次成功',t=>{
 const f=sample(t)
 assert.throws(()=>inject(n=>{if(n===1)throw Error('first fsync')},f.sync),/first fsync/)
 assert.deepEqual(f.both(),[f.original,f.original])
 f.sync()
 assert.equal(f.both()[0].match(/同步已核实/g)?.length,1)
})
test('T01 写入中拒绝嵌套替换',t=>{
 const f=sample(t)
 inject(n=>{if(n===1)assert.throws(()=>replaceLedger(f.desk,f.both()[0],'racing'))},f.sync)
 assert.match(f.both()[0],/同步已核实/)
})
test('T01 部分写入后故障，仅撤销本次写入',t=>{
 const f=sample(t),write=fs.writeSync
 let once=true
 fs.writeSync=(fd,bytes,offset,length,pos)=>{
  if(length>20&&once&&Buffer.isBuffer(bytes)&&bytes.toString().includes('同步已核实')){
   once=false
   return write(fd,bytes,offset,Math.floor(length/2),pos)
  }
  if(!once&&offset>0)throw Error('partial')
  return write(fd,bytes,offset,length,pos)
 }
 try{assert.throws(f.sync,/partial/)}finally{fs.writeSync=write}
 assert.deepEqual(f.both(),[f.original,f.original])
})

test('改期不需要第二次写打开',t=>{
 const f=sample(t),open=fs.openSync
 let n=0
 fs.openSync=(file,mode,...rest)=>{
  if(mode==='r+'&&++n===2)throw Error('second open')
  return open(file,mode,...rest)
 }
 try{f.sync()}finally{fs.openSync=open}
 assert.equal(n,1)
 assert.ok(f.both().every(text=>text.includes('每天 22:00')&&text.includes('同步已核实')))
})

// 在隔离副本的原生关键区插入故障，记录实际触达，不给运行代码添加测试开关。
function nativeFault(f,transform){
 const file=new URL('../../scripts/automation/ledger-commit.ps1',import.meta.url)
 const read=fs.readFileSync,hit=path.join(f.desk,'hit')
 fs.readFileSync=(p,...args)=>{
  const data=read(p,...args)
  if(p?.href!==file.href)return data
  const mark="[IO.File]::AppendAllText('"+hit.replaceAll("'","''")+"','hit')"
  return transform(data,mark)
 }
 return ()=>{fs.readFileSync=read;assert.equal(read(hit,'utf8'),'hit')}
}
for(const entry of ['main','alias'])for(const rollback of [false,true]){
 test('T01 系统拒绝末检后并写 '+entry+(rollback?' 回滚':' 提交'),t=>{
  const f=sample(t)
  const finish=nativeFault(f,(s,mark)=>{
   const probe="try{[IO.File]::WriteAllText($p."+entry+",'manual')}catch [IO.IOException]{"+mark+"}\n"
   if(rollback)s=s.replace('$stream.Write($data,0,$data.Length)',"$stream.Write($data,0,$old.Length); throw 'partial'")
   const point=rollback?'$stream.Write($old':'$stream.Write($data'
   return s.replace(point,probe+point)
  })
  try{
   if(rollback)assert.throws(f.sync,/RESTORED/)
   else f.sync()
  }finally{finish()}
  assert.ok(f.both().every(v=>rollback?v===f.original:v.includes('同步已核实')))
 })
}
for(const point of ['SetLength','Flush'])test('T01 已生效后抛错复核 '+point,t=>{
 const f=sample(t)
 const finish=nativeFault(f,(s,mark)=>s.replace(point==='Flush'?'$stream.Flush($true)':'$stream.SetLength($data.Length)',"$&; "+mark+"; throw 'EIO'"))
 try{
  if(point==='Flush')f.sync()
  else assert.equal(replaceLedger(f.desk,f.original,'short'),'VERIFIED')
 }finally{finish()}
 if(point==='Flush'){
  f.sync()
  assert.ok(f.both().every(v=>v.includes('每天 22:00')&&v.match(/同步已核实/g)?.length===1))
 }else assert.deepEqual(f.both(),['short','short'])
})

for(const key of ['main','alias'])test('T01 末次比对后独占前外改 '+key,t=>{
 const f=sample(t)
 const finish=nativeFault(f,(s,mark)=>s.replace('$stream=[IO.FileStream]',"[IO.File]::WriteAllText($p."+key+",'manual'); "+mark+"\n $stream=[IO.FileStream]"))
 try{assert.throws(f.sync,/冲突/)}finally{finish()}
 assert.deepEqual(f.both(),['manual','manual'])
})
