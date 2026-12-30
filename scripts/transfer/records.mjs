import fs from 'node:fs'
import path from 'node:path'
import {checked,ordinary,configured,ensure,sha} from '../engine/roots.mjs'
import {home} from './snapshot.mjs'
import {self} from './offline-codex.mjs'
import {archiveOf} from './bootstrap.mjs'
import {publish,state} from './offline-io.mjs'
const bytes=v=>Buffer.from(JSON.stringify(v,null,2)+'\n')
const table=['规则.md','来源.json','导航.md','对话记录/history.jsonl','个人记忆/memory.md']
const guardName=n=>ensure(typeof n==='string'&&/^[\p{L}\p{N} ·_.-]{1,80}$/u.test(n)&&!/^\.|[ .]$/.test(n),'导航名称待核')
export function locate(roots,identity){
 const {target,key,chain,authority}=identity
 guardName(target.project);guardName(target.name)
 ensure(/^[a-f0-9]{20}$/.test(key)&&key===target.key&&/^[a-f0-9]{64}$/.test(target.source),'记录身份不完整')
 const folder=checked(path.join(roots.history,'Codex',target.project,target.name+'-'+key))
 const origin={schema:1,platform:'Codex',side:'desktop',key,workspace:target.project,name:target.name,
  holder:target.id,scope:target.source,manager:target.manager,chain,authority}
 return {folder,origin}
}
export function records(args=[]){
 ensure(!args.length||args.length===3&&args[0]==='--apply'&&args[1]==='--expect','records 只接受预演或 --apply --expect 摘要')
 const roots=configured(home)
 ensure(roots,'未启用新记录根，保留旧档')
 const {folder,origin}=locate(roots,self(roots))
 const file=n=>checked(path.join(folder,n))
 const has=f=>!!fs.lstatSync(f,{throwIfNoEntry:false})
 const source=file('来源.json'),bound=has(source)
 if(bound)ensure(ordinary(source).equals(bytes(origin)),'记录绑定变化，保留历史待核')
 else ensure(!has(folder)||!fs.readdirSync(folder).length,'无来源的旧档不可认领')
 const owner=archiveOf(roots.center,origin.key)
 const ref=(label,n)=>{
  const f=owner&&checked(path.join(owner,n))
  if(!f||!has(f))return '# '+label+'\n\n原件待核，无可用引用。\n'
  ordinary(f)
  const relative=path.relative(roots.center,f).split(path.sep).map(encodeURIComponent).join('/')
  ensure(!relative.startsWith('../')&&!path.isAbsolute(relative),'拒绝外部引用')
  return '# '+label+'\n\n本人原件位于 {{center}}/'+relative+'\n'
 }
 const nav='# 对话记录导航\n\n[规则](规则.md) · [来源](来源.json) · [个人记忆](个人记忆/memory.md)\n\n对话记录/history.jsonl 是独立静态记录。截断备份按 desktop 和 server 分端。本机不启用 server。\n'
 const plan=[['来源.json',bytes(origin)],['导航.md',Buffer.from(nav)],['规则.md',Buffer.from(ref('规则','RULES.md'))],['个人记忆/memory.md',Buffer.from(ref('个人记忆','memory.md'))]]
 const pending=plan.filter(([n])=>!has(file(n))).map(([n,b])=>[file(n),b])
 const directories=['对话记录','个人记忆','截断备份/desktop'].map(file)
 const zip=directories[2]
 const count=has(zip)?fs.readdirSync(zip).filter(n=>/\.zip$/i.test(n)&&state(file('截断备份/desktop/'+n))).length:0
 const report={folder,bound,pending:pending.map(([n])=>n),staticPresent:!!state(file(table[3])),desktopCandidates:count,
  server:'未启用',nativeImport:false,permissionGranted:false}
 const token=sha(JSON.stringify([origin,report,plan.map(([n,b])=>[state(file(n)),sha(b)])]))
 if(args.length){
  ensure(token===args[2],'记录预演已变化')
  const recheck=()=>{
   ensure(JSON.stringify(locate(configured(home),self(roots)))===JSON.stringify({folder,origin}),'身份或授权变化')
   if(has(source))ensure(ordinary(source).equals(bytes(origin)),'记录来源改变')
  }
  recheck()
  publish(pending,made=>{if(!made.length||made.length===pending.length)recheck()},undefined,directories)
  recheck()
  return records()
 }
 return {...report,token}
}
