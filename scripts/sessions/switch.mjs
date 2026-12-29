import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {claim,digest} from '../engine/claim.mjs'
const base=path.dirname(fileURLToPath(import.meta.url))
const [root,mode='check',approval]=process.argv.slice(2)
assert.ok(root&&path.isAbsolute(root)&&fs.statSync(root).isDirectory())
assert.ok(['apply','rollback','check'].includes(mode))
const manifest=fs.readFileSync(path.join(base,'manifest.json'))
const pin=null
assert.equal(createHash('sha256').update(manifest).digest('hex'),pin,'未核准清单')
const {target,files:rows}=JSON.parse(manifest)
assert.equal(fs.realpathSync.native(root),target,'目标根不符')
assert.equal(root,target)
assert.equal(rows.length,new Set(rows.map(x=>x.file)).size)
const backup=path.join(base,'backup')
const files=rows.map(({file,before,after})=>{
 assert.match(file,/^scripts\/(?:engine\/|sessions\/|reports\/|memory\/)?[a-z-]+\.mjs$/)
 const dst=path.join(root,file),src=path.join(base,'candidate',file),prev=path.join(backup,file)
 assert.equal(fs.realpathSync(path.dirname(dst)),path.dirname(dst))
 if(fs.existsSync(dst)){
  const info=fs.lstatSync(dst)
  assert.ok(info.isFile()&&info.nlink===1)
 }
 assert.equal(digest(src),after)
 assert.equal(digest(dst),mode==='rollback'?after:before,'版本变化，请重新核对 '+file)
 if(mode==='rollback')assert.equal(digest(prev),before)
 return {dst,src,prev,before,after}
})
function write(f,from,to,input){
 claim(f,from,to===null?null:fs.readFileSync(input),to)
}
if(mode!=='check'){
 assert.equal(approval,'--approved','需独立通过和阶段切换授权')
 const lock=path.join(base,'switch.lock')
 fs.writeFileSync(lock,mode,{flag:'wx'})
 const done=[]
 const apply=(x,forward)=>forward?write(x.dst,x.before,x.after,x.src):write(x.dst,x.after,x.before,x.prev)
 try{
  if(mode==='apply'){
   fs.mkdirSync(backup,{recursive:true})
   for(const x of files){
    if(!x.before)continue
    fs.mkdirSync(path.dirname(x.prev),{recursive:true})
    assert.equal(fs.realpathSync.native(path.dirname(x.prev)),path.dirname(x.prev))
    if(!fs.existsSync(x.prev))fs.copyFileSync(x.dst,x.prev,fs.constants.COPYFILE_EXCL)
    assert.equal(digest(x.prev),x.before)
   }
  }
  for(const x of files){
   done.push(x)
   apply(x,mode==='apply')
  }
 }catch(e){
  const conflicts=[]
  for(const x of done.reverse()){
   try{
    const old=mode==='apply'?x.before:x.after
    if(digest(x.dst)!==old)apply(x,mode!=='apply')
    assert.equal(digest(x.dst),old)
   }catch{conflicts.push(x.dst)}
  }
  if(conflicts.length)throw Error('存在外改或持续故障，保留备份和现场 '+conflicts.join('、'))
  throw e
 }finally{fs.unlinkSync(lock)}
}
console.log(mode,files.length,'OK')