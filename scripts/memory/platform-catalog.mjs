// The index describes locations only. Never take identities, grants or read targets from it.
import fs from 'node:fs'
import path from 'node:path'
import {under,anchor} from '../engine/platform-scope.mjs'
import {checked,ensure,sha} from '../engine/roots.mjs'
import {digest,load} from '../engine/codex-local.mjs'

const index='全局规则/索引.json'
const layout={schema:1,base:'全局规则管理',global:'全局规则',external:'外置记忆',
 shared:'共享记忆/platforms',personal:'个人记忆/platforms',lookup:'platform read --item index'}
const bytes=Buffer.from(JSON.stringify(layout,null,2)+'\n')
const stat=file=>fs.lstatSync(checked(file),{throwIfNoEntry:false,bigint:true})
export function catalogPlan(s){
 const entries=[],folders=[],ids=[]
 const {file,bytes:binding,present}=anchor(s)
 const rel=f=>path.relative(s.center,f).split(path.sep).join('/')
 for(const dir of [under(s.center,layout.global),under(s.center,layout.external),s.summaries,s.profile]){
  const st=stat(dir)
  if(!st)folders.push(dir)
  else{
   ensure(st.isDirectory()&&st.ino>0n,'分类目录冲突，保留现有内容')
   ids.push([rel(dir),String(st.dev),String(st.ino),String(st.birthtimeNs)])
  }
 }
 const guide=under(s.center,index)
 if(!stat(guide))entries.push([guide,bytes])
 else ensure(load(guide).equals(bytes),'已有相对索引不符，原样保留，请核对来源')
 if(!present)entries.push([file,binding])
 return {entries,folders,ids,create:entries.map(([f])=>f===file?'binding.json':rel(f)),
  directories:folders.map(rel),index,layoutVersion:sha(bytes)}
}
export function catalogState(s){
 try{
  const file=under(s.center,index)
  return !stat(file)?'missing':load(file).equals(bytes)?'matched':'conflict'
 }catch{return 'conflict'}
}

// A missing index cannot revoke valid originals or authorize any new path.
function onlyFile(files){
 const found=files.filter(f=>stat(f))
 ensure(found.length<=1,'同类原件存在多处，保留原件并核实唯一位置')
 return found[0]
}
export function globalSource(s){
 return onlyFile([under(s.center,'global/AGENTS.md'),under(s.center,'全局规则/AGENTS.md')])
}
export function personalSource(s,name){
 const current=under(s.profile,name)
 const legacy=anchor(s).present?[under(s.personal,name)]:[]
 return onlyFile([current,...legacy])
}

// Computed afresh for this caller. Never persist a roster, a list of grants,
// another person's path, or a second copy of any text in the shared index.
export function currentIndex(s,existing,expect){
 const rel=file=>file?path.relative(s.center,file).split(path.sep).join('/'):null
 const available=fn=>{try{return rel(fn())}catch{return null}}
 const local=s.platform==='codex'&&!s.sandbox
 const personal=local?existing?.items.find(x=>x.id==='M02')?.locator.slice(7)??null:
  available(()=>personalSource(s,'memory.md'))
 const groups=(existing?.groups??[]).filter(g=>s.groups.some(y=>y.id===g.id)).map(g=>({
  id:g.id,role:g.role,shared:g.sharedRead===false?null:'group:'+g.id,
  sources:g.documents.map(d=>({id:d.id,file:d.locator.slice(7)}))
 }))
 const map={base:layout.base,index:catalogState(s),preference:available(()=>globalSource(s)),personal,groups}
 const version=digest([s.version,map,existing?.version])
 ensure(!expect||version===expect,'目录、角色或来源版本已变化')
 return {map,version}
}
