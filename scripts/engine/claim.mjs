import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import path from 'node:path'
export const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase()
export function digest(f){
 const st=fs.lstatSync(f,{throwIfNoEntry:false})
 if(!st)return null
 assert.ok(st.isFile()&&st.nlink===1&&fs.realpathSync.native(f)===f,'目标或备份重定向')
 return sha(fs.readFileSync(f))
}
// 旧名只移动到唯一保全目录，核对实际移出的文件。发布只允许目标不存在。
export function claim(f,from,bytes,to=bytes===null?null:sha(bytes)){
 if(bytes!==null)assert.equal(sha(bytes),to)
 assert.equal(digest(f),from,'写入前外部变更')
 const dir=fs.mkdtempSync(path.join(path.dirname(f),'.claim-'+randomUUID()))
 const old=path.join(dir,'previous'),tmp=path.join(dir,'new')
 try{
  if(to!==null){
   fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600})
   assert.equal(digest(tmp),to)
  }
  if(from!==null){
   assert.equal(digest(f),from)
   fs.renameSync(f,old)
   assert.equal(digest(old),from,'已移出文件有外部变更')
  }
  if(to!==null){
   fs.linkSync(tmp,f)
   fs.unlinkSync(tmp)
  }
  assert.equal(digest(f),to)
  if(from!==null){
   assert.equal(digest(old),from,'保全件有外部变更')
   fs.unlinkSync(old)
  }
 }catch(e){
  if(fs.existsSync(old)&&!fs.existsSync(f)){
   fs.linkSync(old,f)
   fs.unlinkSync(old)
  }
  if(fs.existsSync(old))throw Error('目标已变化，保留现场与保全件 '+old+' '+e.message,{cause:e})
  throw e
 }finally{
  if(fs.existsSync(tmp))fs.unlinkSync(tmp)
  if(!fs.readdirSync(dir).length)fs.rmdirSync(dir)
 }
}
