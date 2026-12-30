import os from 'node:os'
import {configured,checked} from '../engine/roots.mjs'
import {workspaceHome} from '../engine/layout.mjs'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {noLinks,hash,fail} from '../engine/core.mjs'

export const ledger='注意事项/通用/定时任务清单.md'
export const isLedger=s=>s.id==='T01'&&s.locator==='desktop:'+ledger
const product='工作区与记忆管家'
const stat=f=>f&&fs.lstatSync(f,{bigint:true,throwIfNoEntry:false})
const identity=s=>[s.dev,s.ino,s.birthtimeNs].join('/')
const version=s=>[identity(s),s.size,s.mtimeNs,s.ctimeNs,s.nlink].join('/')
const plain=s=>s?.isFile()&&s.size<=1048576n&&s.ino>0n
const mapped=desk=>{
 const home=os.homedir()
 return path.relative(desk,workspaceHome(home))===''?configured(home):null
}
export const taskRoot=desk=>mapped(desk)?.tasks
export const programRoot=desk=>{
 const root=mapped(desk)?.skill
 return root&&checked(path.join(root,'global-rule-manager'))
}
export const taskLedger=root=>checked(path.join(root,'定时任务清单.md'))
function files(desk,legacy=false){
 const root=!legacy&&taskRoot(desk)
 if(root)return {main:taskLedger(root)}

 const base=path.basename(desk)===product?path.dirname(desk):desk
 const main=noLinks(path.join(base,ledger),base)
 const alias=noLinks(path.join(base,'本地资料库',product,'自动任务','定时任务清单.md'),base)
 return {main,alias,receipt:noLinks(alias+'.identity.json',base)}
}
export const ledgerPath=desk=>files(desk).main
export function ledgerLinks(desk,text){
 if(taskRoot(desk))return text.replaceAll(/(?:\.\.\/)+通用\/定时任务清单\.md/g,'{{tasks}}/定时任务清单.md')
 return path.basename(desk)===product?text.replaceAll('../通用/定时任务清单.md','../../../注意事项/通用/定时任务清单.md'):text
}
export function ledgerInfo(desk,optional=false,legacy=false){
 const {main,alias}=files(desk,legacy),a=stat(main),b=stat(alias)
 if(!a&&!b&&optional)return null
 if(!plain(a)||(!b?a.nlink!==1n:!plain(b)||a.nlink!==2n||b.nlink!==2n||identity(a)!==identity(b)))
  fail('T01 正本和兼容入口不一致或有额外链接')
 return a
}
export function readLedger(desk,legacy=false){
 const a=ledgerInfo(desk,false,legacy),fd=fs.openSync(files(desk,legacy).main,'r')
 try{
  if(version(fs.fstatSync(fd,{bigint:true}))!==version(a))fail('T01 打开时已变化')
  const data=fs.readFileSync(fd)
  if(BigInt(data.length)!==a.size||version(a)!==version(ledgerInfo(desk,false,legacy)))fail('T01 读取时已变化')
  return data
 }finally{fs.closeSync(fd)}
}
function remember(desk,expected){
 const {alias,receipt}=files(desk)
 if(!stat(alias))return
 const old=stat(receipt)
 if(old&&(!plain(old)||old.nlink!==1n))fail('T01 入口凭据异常')
 const a=ledgerInfo(desk)
 const current=readLedger(desk)
 if(expected&&!current.equals(expected))fail('T01 外部修改冲突')
 const data=JSON.stringify({identity:identity(a),hash:hash(current)})
 if(old&&fs.readFileSync(receipt,'utf8')===data)return
 const tmp=receipt+'.'+randomUUID()
 fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600})
 fs.renameSync(tmp,receipt)
}
// 只在明确纳管时修复外部编辑器换 inode 留下的旧入口。读取、扫描和预演均不改文件。
export function linkLedger(desk){
 if(taskRoot(desk))return !!ledgerInfo(desk,true)
 const {main,alias,receipt}=files(desk),a=stat(main),b=stat(alias)
 if(!a&&!b)return false
 if(!plain(a))fail('T01 正本缺失')
 if(!b){
  ledgerInfo(desk)
  fs.mkdirSync(path.dirname(alias),{recursive:true})
  fs.linkSync(main,alias)
 }else if(identity(a)!==identity(b)){
  const proof=stat(receipt)
  if(!plain(b)||a.nlink!==1n||b.nlink!==1n||!plain(proof)||proof.nlink!==1n)fail('T01 入口冲突')
  const previous=JSON.parse(fs.readFileSync(receipt))
  if(previous.identity!==identity(b)||previous.hash!==hash(fs.readFileSync(alias)))fail('T01 原入口未经核实')
  const tmp=alias+'.'+randomUUID()
  fs.renameSync(alias,tmp)
  try{
   if(identity(stat(tmp))!==identity(b)||previous.hash!==hash(fs.readFileSync(tmp))||
      identity(stat(main))!==identity(a)||stat(main).nlink!==1n)fail('T01 修复期间变化')
   fs.linkSync(main,alias)
   ledgerInfo(desk)
   if(previous.hash!==hash(fs.readFileSync(tmp)))fail('T01 保全件有外改')
   fs.unlinkSync(tmp)
  }catch(e){
   if(!stat(alias)){fs.linkSync(tmp,alias);fs.unlinkSync(tmp)}
   throw e
  }
 }
 ledgerInfo(desk)
 remember(desk)
 return true
}
// 保持正本文件身份，避免仅替换其中一个入口。调用方先核对任务与写入授权。
export function replaceLedger(desk,expected,next){
 const lock=ledgerPath(desk)+'.lock'
 fs.writeFileSync(lock,randomUUID(),{flag:'wx',mode:0o600})
 try{return commit(desk,Buffer.from(expected),Buffer.from(next))}
 finally{fs.unlinkSync(lock)}
}
function commit(desk,old,data){
 const before=ledgerInfo(desk)
 if(data.length>1048576||!readLedger(desk).equals(old))fail('T01 内容已变化或超限')
 const {main,alias}=files(desk)
 if(data.equals(old))return remember(desk,data)
 if(process.platform!=='win32')fail('T01 需要 Windows 独占写入支持，未提交')
 // 先在私有暂存件验证完整写入。原件只在系统拒绝其他写入和删除的句柄内提交。
 const tmp=main+'.'+randomUUID()
 fs.writeFileSync(tmp,old,{flag:'wx',mode:0o600})
 try{
  const fd=fs.openSync(tmp,'r+')
  try{
   let n=0
   while(n<data.length){
    const len=fs.writeSync(fd,data,n,data.length-n,n)
    if(!len)fail('短写')
    n+=len
   }
   fs.ftruncateSync(fd,data.length)
   fs.fsyncSync(fd)
  }finally{fs.closeSync(fd)}
  if(!fs.readFileSync(tmp).equals(data))fail('暂存件不一致')
 }catch(e){
  if(!readLedger(desk).equals(old))fail('T01 外部修改冲突')
  fail('T01 未提交 '+e.message)
 }finally{fs.unlinkSync(tmp)}
 if(version(ledgerInfo(desk))!==version(before))fail('T01 外部修改冲突')
 const ps=fs.readFileSync(new URL('ledger-commit.ps1',import.meta.url),'utf8')
 const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')],
  {windowsHide:true,encoding:'utf8',input:Buffer.from(JSON.stringify({main,alias,ino:String(before.ino),links:Number(before.nlink),
    old:old.toString('base64'),next:data.toString('base64')})).toString('base64')})
 const state=r.stdout?.trim()||'UNKNOWN'
 if(identity(ledgerInfo(desk))!==identity(before))fail('T01 身份冲突')
 const current=readLedger(desk)
 if(!current.equals(data)&&!current.equals(old))fail('T01 外部修改冲突或写入未完成，保留现场 '+state)
 if(r.status!==0||!['APPLIED','VERIFIED'].includes(state)||!current.equals(data))
  fail('T01 '+state+(current.equals(old)?' 原值已核实，可重试':' 当前为目标值，待核实')+'，冲突或提交异常')
 remember(desk,data)
 return state
}
