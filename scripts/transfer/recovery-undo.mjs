import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {checked,ensure,ordinary,sha,insideRoot,keys} from '../engine/roots.mjs'
import {publish,state} from './offline-io.mjs'

// 只保全本次补入的静态文件，不移动既有同文、活动关联、任务正本、目录或布局链。
const hash=x=>sha(JSON.stringify(x))
const recordFile=(home,code,journal)=>{
 ensure(/^[a-f0-9]{64}$/.test(code),'需要原始回退凭据')
 return checked(path.join(journal??path.join(home,'.codex','keeper-recovery'),code+'.json'))
}
const binding=report=>hash([report.source,keys.map(k=>report.roots[k])])
function mapped(report,row){
 const match=/^\{\{(center|tasks|workspace|external|history)\}\}\/(.+)$/.exec(row.target)
 ensure(match,'缺少文件定位依据')
 const root=report.roots[match[1]],file=checked(path.join(root,match[2]))
 ensure(insideRoot(root,file),'越界')
 return file
}
export function remember(home,report,made,journal){
 if(!report.recovery||report.references.length)return null
 const rows=[]
 for(const row of report.recovery.mapping){
  const file=mapped(report,row)
  if(!made.includes(file))continue
  const stamp=state(file)
  ensure(stamp?.at(-1)===row.sha256,'接续文件不一致')
  rows.push({id:row.id,target:row.target,stamp})
 }
 if(!rows.length)return null
 const receipt={schema:'keeper-new-files-1',binding:binding(report),operation:report.token,rows}
 const code=hash(receipt),file=recordFile(home,code,journal)
 publish([[file,Buffer.from(JSON.stringify(receipt))]])
 return code
}
function sameStamp(file,stamp){return hash(state(file))===hash(stamp)}
function absent(file){return !fs.lstatSync(checked(file),{throwIfNoEntry:false})}

export function undo(home,report,code,expected,guard,journal,finalCheck){
 const record=recordFile(home,code,journal),data=JSON.parse(ordinary(record))
 ensure(report.recovery&&hash(data)===code&&data.schema==='keeper-new-files-1'&&
  data.binding===binding(report)&&!report.references.length&&!report.write.length&&!report.conflicts.length,
  '原批、根或现有材料已变，禁止回退')
 const links=checked(path.join(report.roots.center,'state/offline-links'))
 const safe=()=>{
  guard()
  ensure(hash(JSON.parse(ordinary(record)))===code,'保全清单有外改')
  if(!absent(links))for(const n of fs.readdirSync(links))
   ensure(JSON.parse(ordinary(path.join(links,n))).source!==report.source,'该批已有关联，请先由管理方核实依赖')
 }
 safe()
 const list=data.rows.map(row=>{
  const ref=report.recovery.mapping.find(x=>x.id===row.id&&x.target===row.target)
  ensure(ref&&ref.sha256===row.stamp.at(-1),'回退材料不符')
  const file=mapped(report,ref)
  ensure(sameStamp(file,row.stamp),'原件有外改，禁止回退')
  return {file,stamp:row.stamp}
 })
 const token=hash(['hold',code,report.token,list])
 const result={token,receipt:code,move:data.rows.map(x=>x.target),action:'仅隔离本次新增件，保留配置、原包、既有资料和目录',applied:false}
 if(!expected)return result
 ensure(token===expected,'回退预演已失效')
 const moved=[]
 try{
  for(const item of list){
   safe()
   ensure(sameStamp(item.file,item.stamp),'保全前有外改')
   // On Windows mkdtemp can fail on a valid long path. Reserve one
   // same-volume directory exclusively without a recursive create.
   const base=path.dirname(item.file)
   const hold=journal?path.join(base,'.keeper-hold-'+randomUUID()):fs.mkdtempSync(path.join(base,'.keeper-hold-'))
   if(journal)fs.mkdirSync(hold,{mode:0o700})
   const file=checked(path.join(hold,'original'))
   moved.push({...item,held:file})
   fs.renameSync(item.file,file)
   ensure(sameStamp(file,item.stamp)&&absent(item.file),'移动期间发生外改')
  }
  safe()
  finalCheck?.()
  ensure(moved.every(x=>absent(x.file)&&sameStamp(x.held,x.stamp)),'移动后实值变化')
  return {...result,applied:true,retained:moved.map(x=>x.held)}
 }catch(error){
  const keep=[]
  for(const x of moved.reverse())try{
   if(absent(x.held))continue
   if(!absent(x.file)||!sameStamp(x.held,x.stamp)){keep.push(x.held);continue}
   fs.linkSync(x.held,x.file)
   fs.unlinkSync(x.held)
   ensure(sameStamp(x.file,x.stamp),'复位待核')
  }catch{keep.push(x.held)}
  if(keep.length)throw Error('保留外改，需复核 '+keep.join(', '))
  throw error
 }
}
