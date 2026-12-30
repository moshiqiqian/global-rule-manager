import fs from 'node:fs'
import path from 'node:path'
import {ordinary,sha,ensure,checked,same} from '../engine/roots.mjs'
import {intent} from '../engine/intent.mjs'
import {relative,verifyMaterials} from './recovery-input.mjs'
import {state} from './offline-io.mjs'

const hash=x=>sha(JSON.stringify(x))
const project=n=>relative(n)&&!n.includes('/')&&!/^(?:AI管家|Skill|codex|工作区|调度台账|state|active|pending)$/i.test(n)
const id=x=>x.area+'/'+x.file
const fieldList=(x,keys)=>x&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
function interpretation(plan,version,rows){
 if(!plan)return {hold:new Set(),names:new Map(),review:null}
 ensure(fieldList(plan,['analysis','rename','hold'])&&Array.isArray(plan.rename)&&Array.isArray(plan.hold),'计划只接收分析、改名映射、待核项')
 const review=intent(plan.analysis,'recover',version)
 const names=new Map(),hold=new Set(plan.hold)
 ensure(review&&hold.size===plan.hold.length&&plan.hold.every(k=>rows.some(x=>id(x)===k))&&
  (!review.uncertain||hold.size),'疑点必须落到待核资料，不得静默略过')
 for(const x of plan.rename){
  ensure(fieldList(x,['from','to','basis'])&&project(x.from)&&project(x.to)&&
   rows.some(v=>v.area==='workspace'&&v.file.startsWith(x.from+'/'))&&
   !names.has(x.from)&&Number.isInteger(x.basis)&&x.basis>=0&&x.basis<plan.analysis.evidence.length,'改名缺来源或越界')
  names.set(x.from,x.to)
 }
 const projects=[...new Set(rows.filter(x=>x.area==='workspace').map(x=>x.file.split('/')[0]))]
 const seen=new Set()
 for(const p of projects){
  const mapped=(names.get(p)??p).normalize('NFKC').toUpperCase()
  ensure(!seen.has(mapped),'项目改名不能合并其他项目')
  seen.add(mapped)
 }
 return {hold,names,review}
}
export function materialCoverage(snapshot){
 const rows=verifyMaterials(snapshot)
 return {version:snapshot.sha256,readable:true,items:rows.length,materials:rows.map(({area,file,sha256})=>({area,file,sha256})),
  taskItems:0,t01:null,taskComplete:false,taskMaterialsComplete:false,complete:false,executionVerified:false,
  taskIssues:['目录资料没有本端逐项核准与运行观测，清单、脚本和依赖仅供复核'],
  missing:snapshot.body.missing,skipped:snapshot.body.skipped}
}
function references(row,known,paths){
 const text=Buffer.from(row.data,'base64').toString('utf8')
 const result=[]
 if(row.area==='tasks'){
  const accept=(name,base)=>{
   paths.push({name,rooted:base===''})
   const normalized=path.posix.join(base,name)
   const k='tasks/'+normalized
   result.push(relative(normalized)&&!path.posix.isAbsolute(name)&&known.has(k)?k:null)
  }
  // 这里只核明确的相对文件声明，绝不加载模块或解释命令行。未列出的依赖不推定为齐全。
  if(/\.tsv$/i.test(row.file)){
   const [columns,...lines]=text.split(/\r?\n/)
   const positions=columns.split('\t').flatMap((x,i)=>['脚本','入口','依赖'].includes(x)?[i]:[])
   for(const line of lines.filter(Boolean))for(const i of positions){
    const value=line.split('\t')[i]
    if(!value){result.push(null);paths.push(null)}
    else for(const part of value.split(/[;,，；]/))accept(part.trim(),'')
   }
  }
  if(/\.[mc]?js$/i.test(row.file))
   for(const m of text.matchAll(/\b(?:from|import)\s*['"](\.[^'"\r\n]*)['"]/g))accept(m[1],path.posix.dirname(row.file))
 }
 if(!/\.md$/i.test(row.file))return result
 // 不跟随正文读取。跨区域、外链、未获准或未同时恢复的文件只列待核。
 for(const m of text.matchAll(/\]\(\s*<?([^)\r\n]+?)>?\s*\)|^\s*\[[^\]]+\]:\s*<?([^>\r\n]+)>?/gm)){
  let dest=(m[1]??m[2]).split('#')[0]
  if(!dest)continue
  try{dest=decodeURIComponent(dest)}catch{result.push(null);paths.push(null);continue}
  paths.push({name:dest,rooted:false})
  const ref=path.posix.join(path.posix.dirname(row.file),dest)
  const key=row.area+'/'+ref
  const isolated=['advice','workspace','memory','history','shared','external'].includes(row.area)
  result.push(!/^(?:\/|[a-z]+:)|[\\%]/i.test(dest)&&relative(ref)&&known.has(key)&&
   (!isolated||ref.split('/')[0]===row.file.split('/')[0])?key:null)
 }
 return result
}
// Validate the edge *after* allocating both ends. Never follow a link into a
// live directory to see if a similarly named file might happen to be there.
// planFiles pins every reused file and publish rechecks each written digest.
function verifyEdges(mapping,paths,version){
 const index=new Map(mapping.map(x=>[x.id,x]))
 const unresolved=[]
 for(const item of mapping){
  item.referenceChecks=item.references.map((key,n)=>{
   const dest=index.get(key),edge=paths.get(item.id)[n]
   if(!dest)return {source:null,location:'source-unverified',access:'pending'}
   const base=edge.rooted?(item.target.startsWith('{{tasks}}/recovery-hold/')?
    '{{tasks}}/recovery-hold/'+version:'{{tasks}}'):path.posix.dirname(item.target)
   const expected=path.posix.join(base,edge.name)
   const located=expected===dest.target
   return {source:key,target:dest.target,sha256:dest.sha256,
    location:located?'matched':'target-disconnected',access:'pending'}
  })
  if(item.referenceChecks.some(x=>x.location!=='matched')){
   item.status='引用待重接'
   unresolved.push(item.id)
  }
 }
 return unresolved
}
export function planMaterials(snapshot,roots,plan,add,watched,retained){
 const rows=verifyMaterials(snapshot),version=snapshot.sha256
 const {hold,names,review}=interpretation(plan,version,rows)
 const known=new Set(rows.map(id)),refs=new Map(),paths=new Map()
 const covered=materialCoverage(snapshot),mapping=[],expected=new Set(),files=new Map()
 const vault=path.join(roots.center,'state','offline',version,'materials')
 for(const row of rows){
  const key=id(row),edges=[],linked=references(row,known,edges)
  paths.set(key,edges)
  refs.set(key,linked)
  if(linked.includes(null))hold.add(key)
  const [projectName,...rest]=row.file.split('/')
  const name=names.get(projectName)??projectName
  if(row.area==='workspace'&&(!project(name)||!rest.length))hold.add(key)
  const root=({workspace:roots.workspace,external:roots.external,tasks:roots.tasks,history:roots.history,
   advice:path.join(roots.center,'外置记忆')})[row.area]
  const relativeName=row.area==='workspace'?[name,...rest].join('/'):row.file
  const dst=root?checked(path.join(root,relativeName)):null
  const old=dst&&state(dst)
  if(old&&old.at(-1)!==row.sha256)hold.add(key)
  files.set(key,{old,relativeName,dst,root,row})
 }
 // 不能让指向一份有争议或仅隔离保存的文件的引用在目标误读旧文。
 const pending=r=>!['workspace','external'].includes(r.area)||/(?:^|\/)(?:AGENTS|RULES|SKILL|memory)\.md$/i.test(r.file)
 const held=new Set([...hold,...rows.filter(pending).map(id)])
 const incoming=new Map()
 for(const [key,links] of refs)for(const edge of links){
  if(!incoming.has(edge))incoming.set(edge,[])
  incoming.get(edge).push(key)
 }
 for(const k of held)for(const key of incoming.get(k)??[]){
  held.add(key)
  if(hold.has(k)||!pending(files.get(key).row))hold.add(key)
 }
 for(const k of hold)for(const key of incoming.get(k)??[])hold.add(key)
 for(const row of rows){
  const key=id(row),{old,relativeName,dst,root}=files.get(key)
  const bytes=Buffer.from(row.data,'base64'),identical=old?.at(-1)===row.sha256
  const conflict=old&&!identical
  let base=vault,rel=key
  if(identical||!held.has(key)){base=root;rel=relativeName}
  else if(row.area==='tasks'){base=roots.tasks;rel='recovery-hold/'+version+'/'+row.file}
  else if(row.area==='history'){base=roots.history;rel='independent/'+version+'/materials/'+row.file}
  const file=checked(path.join(base,rel))
  const folded=file.normalize('NFKC').toUpperCase()
  ensure(!expected.has(folded),'映射目标冲突')
  expected.add(folded)
  if(conflict){
   retained.push({file:dst,existing:old.at(-1),incoming:row.sha256})
   watched.push([dst,old])
  }
  if(dst&&!old&&!same(dst,file))watched.push([dst,null])
  const here=state(file)
  ensure(!here||here.at(-1)===row.sha256,'隔离目录已有不同材料，保留待核')
  add(base,rel,bytes)
  const role=base===roots.tasks?'tasks':base===roots.history?'history':base===roots.external?'external':base===roots.workspace?'workspace':'center'
  const target=path.relative(roots[role],file).split(path.sep).join('/')
  mapping.push({id:key,sha256:row.sha256,target:'{{'+role+'}}/'+target,
   action:here?'复用':conflict?'保留两份':held.has(key)?'隔离待核':'补缺',
   status:hold.has(key)?'语义、同名或引用待核':pending(row)?'原资料，不授予新端权限':'文件',
   conflict:Boolean(conflict),references:refs.get(key),visible:false})
 }
 const unresolved=verifyEdges(mapping,paths,version)
 for(const key of unresolved)held.add(key)
 const projects=[...new Set(mapping.filter(i=>i.id.startsWith('workspace/')).map(i=>i.id.split('/')[1]))]
 return {...covered,mapping,unresolved,analysis:review,awaiting:[...held],
  projects:projects.map(name=>({from:name,to:names.get(name)??name,hostVerified:false})),identity:'未凭旧目录认领角色',
  authority:false,scheduled:false,unverified:'按材料核对。不能据此断言未发现的项目、原名册、授权、任务或历史齐全'}
}
