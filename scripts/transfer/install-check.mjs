import fs from 'node:fs'
import path from 'node:path'
import {checked,ordinary,sha,ensure,same} from '../engine/roots.mjs'
import {serverConfig} from '../server/server-catalog.mjs'
import {skill} from '../engine/core.mjs'
import {localLineage} from '../catalog/local-lineage.mjs'

const program=['SKILL.md','README.md','agents','scripts','references','adapters']
export const stamp=file=>fs.lstatSync(file,{throwIfNoEntry:false,bigint:true})
const key=s=>s?[s.dev,s.ino,s.birthtimeNs].join(':'):null
export const identity=file=>key(stamp(file))
const modules=/(?:^\s*(?:import|export)\s*(?:[^'";]*?\bfrom\s*)?|\bimport\s*\(\s*)['"](\.\.?\/[^'"]+)['"]/gm
export function inventory(root,distribution=false){
 checked(root)
 const list=[],ids=[],imports=new Set(),calls=new Set()
 const walk=file=>{
  const s=stamp(file)
  ensure(s&&!s.isSymbolicLink()&&same(fs.realpathSync.native(file),file),'程序包含链接或位置不符，停止安装')
  ids.push(key(s))
  if(s.isDirectory()){
   for(const child of fs.readdirSync(checked(file)).sort())walk(path.join(file,child))
  }else{
   ensure(s.isFile()&&s.nlink===1n,'非独立文件')
   const fileName=path.relative(root,file),name=relative(fileName),b=fs.readFileSync(file)
   const after=stamp(file)
   ensure(after&&after.nlink===1n&&key(s)===key(after)&&s.mtimeNs===after.mtimeNs,'程序核对期间出现变化')
   list.push([fileName,sha(b)])
   if(/\.(mjs|js|ps1|py|json|ya?ml|md)$/i.test(name)){
    const text=b.toString('utf8')
    if(name.startsWith('scripts/')&&name.endsWith('.mjs'))
     for(const [,rel] of text.matchAll(modules))imports.add(path.posix.join(path.posix.dirname(name),rel))
    for(const [file] of text.matchAll(/[\p{L}0-9_-]+\.(?:mjs|js|ps1|py)\b/giu))calls.add(file.toLowerCase())
   }
  }
 }
 for(const name of (distribution?[...program]:fs.readdirSync(root)).sort())walk(path.join(root,name))
 return {list,imports,calls,hash:sha(JSON.stringify(list)),id:sha(JSON.stringify([identity(root),ids]))}
}
export function signature(version){
 return version?{hash:version.hash,id:version.id}:null
}
const relative=file=>file.split(path.sep).join('/')
const parse=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))
const digest=x=>sha(JSON.stringify(x))
const entries=['keeper','catalog/catalog','daily-memory','briefing/experience-summary','briefing/collect','transfer/install','resolve-rules']
const sourceEntries=['transfer/coordination-plan','transfer/coordination-ledger','group-source','source-detail','memory/group-source','memory/source-edit'].map(n=>'scripts/'+n+'.mjs')
function dependencies(version,required=false){
 const table=new Map(version.list.map(([name,hash])=>[relative(name),hash]))
 const needs=name=>ensure(table.has(name)&&table.get(name)!==sha(''),'安装缺少程序依赖 '+name)
 if(required||table.has('scripts/engine/layout-proof.mjs'))needs('scripts/layout-reconcile.mjs')
 if(required||sourceEntries.some(name=>table.has(name)))for(const name of sourceEntries)needs(name)
 for(const entry of entries)needs('scripts/'+entry+'.mjs')
 for(const name of ['scripts/transfer/offline-codex.mjs','scripts/automation/ledger-commit.ps1','references/lineage.json','SKILL.md','README.md'])needs(name)
 // 只检查包内文件，不执行旧程序或定制脚本。覆盖静态导入和按需引用的相对模块。
 for(const name of version.imports)needs(name)
 return table
}

export function compatibility(center,current,incoming,release){
 const files=dependencies(incoming.version,!release)
 const originals=current?dependencies(current.version):new Map()
 const issues=[]
 if(!files.has('scripts/group-source.mjs')&&stamp(checked(path.join(center,'state/group-sources'))))issues.push('已有外置审批或撤回记录，不能回退至不识别该登记的程序')
 for(const name of originals.keys())if(!files.has(name)){
  // 双摘要回退时，原版没有本次发行新增的模块。仅在当前正本与本次发行完整核符时适用。
  if(release&&current.version.hash===release.hash)continue
  // 仅文档和包内无法追溯到引用的旧程序可作为遗留项留存。外部计划另须核对。
  if(/\.md$/i.test(name))continue
  const basename=path.posix.basename(name).toLowerCase()
  if(/^scripts\/.*\.(mjs|py|ps1)$/i.test(name)&&!current.version.imports.has(name)&&
    !current.version.calls.has(basename)&&!incoming.version.calls.has(basename))continue
  issues.push('旧程序含未核准的文件或仍被引用的定制，须先核实适配去向 '+name)
 }
 const lineage=root=>{
  const doc=parse(ordinary(path.join(root,'references/lineage.json')))
  const {nodes}=doc
  ensure(Array.isArray(nodes)&&nodes.length&&nodes.every(r=>r&&typeof r.id==='string'&&r.id)&&
    new Set(nodes.map(r=>r.id)).size===nodes.length,'来源清单缺失或重复')
  return doc
 }
 const old=current&&lineage(current.root),next=lineage(incoming.root),standard=lineage(skill)
 const observations=[]
 function read(name){
  const file=checked(path.join(center,'global',name+'.json'))
  const id=identity(file),bytes=id&&ordinary(file)
  observations.push([name,id,bytes&&sha(bytes)])
  if(!bytes)return
  const row=parse(bytes)
  ensure(row&&row.schema===1,'本机登记格式待核 '+name)
  return row
 }
 const saved=read('sources'),server=read('server'),allow=read('memory-allowlist')
 if(!saved&&(allow||server||stamp(checked(path.join(center,'global/routes.json')))))issues.push('已有本机登记但来源清单缺失')
 const {nodes,adaptation}=localLineage(center,standard,saved,true)
 if(adaptation?.issue)issues.push(adaptation.issue)
 // 旧版必须原样匹配本机登记。使用公开基线的程序须具备同版验签和运行时加载入口。
 function matches(doc,index){
  if(digest(doc)===digest(standard)){
   if(!adaptation)return true
   return ['catalog','local-lineage'].every(n=>{
    const name='scripts/catalog/'+n+'.mjs'
    return index.get(name)===sha(ordinary(path.join(skill,name)))
   })
  }
  return adaptation&&digest(doc)===digest({...standard,nodes:saved.nodes})
 }
 if(!matches(next,files)||old&&!matches(old,originals))
  issues.push('前后 lineage 来源、加载接口或范围变化，保留原登记，停止升级')
 if(saved&&(!allow||!Array.isArray(saved.skillInventory?.system)))issues.push('本机来源缺少独立技能清单或记忆登记')
 if(allow&&(!Array.isArray(allow.codex)||!Array.isArray(allow.claude)))issues.push('独立记忆登记不完整')
 // 调用现有运行时白名单，绝不从已安装目录加载任意代码或执行远程动作。
 const enabled=serverConfig({center})
 ensure(digest(enabled)===digest(server?.enabled===false||!server?null:server),'本机适配发生变化')
 if(enabled){
  const module='scripts/server/server-catalog.mjs'
  if(!saved||!allow||!files.has(module)||current&&originals.get(module)!==files.get(module))
   issues.push('启用的受控登记或加载接口变化，适配未核实')
 }
 const registration={state:issues.length?'blocked':saved?'verified':'unconfigured',nodes:saved?.nodes?.length??0,
  server:!!enabled,policy:allow?'已保留独立登记':'未配置',adaptation,proof:digest([observations,nodes,adaptation?.proof])}
 return {registration,issues}
}
