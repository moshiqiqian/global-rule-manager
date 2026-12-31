import fs from 'node:fs'
import {anchor,demand,under,relative} from '../engine/platform-scope.mjs'
import {globalSource,personalSource} from './platform-catalog.mjs'
import {ensure,sha} from '../engine/roots.mjs'
import {digest,load,decode} from '../engine/codex-local.mjs'
import {externalDoc} from '../engine/external-paths.mjs'

// A file name is never a grant. External files need a live, item-specific
// decision from the adapter. No CLI option, import or inbox may supply it.
export const known={
 coordination:['CG01','CG02'],development:['D01','D02'],testing:['TS01','TS02'],quote:['Q01','Q02']
}
function select(s,item){
 if(item==='history')return [s.records,'对话记录/history.jsonl']
 if(item==='desktop'||item==='server')return [s.records,'截断备份/'+item+'/latest.zip']
 if(item.startsWith('group:')){
  ensure(s.platform==='codex','请通过本端当前组核准来源读取')
  const id=item.slice(6),g=s.groups.find(g=>g.id===id)
  ensure(g&&Object.hasOwn(known,id),'本端组权限待核')
  return [s.domain,'groups/'+id+'/'+digest([s.platform,g.owner])+'/共享.md']
 }
 if(item.startsWith('external:')){
  const ref=s.references.find(r=>r.id===item.slice(9))
  ensure(ref&&ref.active===true&&ref.platform===s.platform&&ref.owner===s.owner&&
   ref.binding===s.binding&&typeof ref.version==='string'&&ref.version&&/^[a-f0-9]{64}$/.test(ref.sha256),
   '缺当前身份和单件资料授权')
  return [under(s.manager,'外部资料'),relative(ref.file),ref.sha256]
 }
 ensure(s.groups.some(g=>Object.hasOwn(known,g.id)&&known[g.id].includes(item)),s.groupReason||'缺当前组的正本读取权限')
 return [s.center,externalDoc(item).locator.slice(7)]
}
export function readItem(ctx,item,expect){
 ensure(typeof item==='string'&&item,'请指定一个资料编号')
 const {scope:s,recheck}=ctx
 recheck()
 const read=()=>{
  anchor(s)
  let file,expected
  if(item==='preference')file=globalSource(s)
  else if(item==='memory'||item==='rules')file=personalSource(s,item==='memory'?'memory.md':'RULES.md')
  else{
   if(['history','desktop','server'].includes(item)||item.startsWith('external:')){
    ensure(s.platform==='codex','本工具未接入归档或外部资料')
    demand(s)
   }
   const [root,rel,hash]=select(s,item)
   file=under(root,rel)
   expected=hash
  }
  if(!file||!fs.lstatSync(file,{throwIfNoEntry:false}))return {pending:true,reason:'获准位置缺少原件'}
  const binary=item==='desktop'||item==='server'
  const bytes=load(file,binary?32*1024*1024:2**20)
  const hash=sha(bytes)
  ensure(!expected||hash===expected,'外部资料版本已变')
  const text=binary?null:decode(bytes)
  if(!binary&&!text.trim())return {pending:true,reason:'原件没有正文'}
  return {pending:false,sha256:hash,size:bytes.length,...(binary?{imported:false,formatVerified:false}:{text})}
 }
 const first=read()
 const version=digest([s.version,item,first.sha256])
 recheck()
 ensure(digest(first)===digest(read())&&(!expect||version===expect),'授权、原件或预期版本变化')
 recheck()
 return {item,platform:s.platform,version,...first,permissionsGranted:false}
}
