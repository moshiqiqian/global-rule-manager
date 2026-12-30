import {checked,ordinary} from '../engine/roots.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {archiveOf,projectTemplate} from './bootstrap.mjs'
import {boundFiles} from './provenance.mjs'
import {center,home,projects,groups,check} from './snapshot.mjs'
function* approvedTree(base,dir=base){
 for(const f of fs.readdirSync(dir,{withFileTypes:true})){
  const name=path.join(dir,f.name)
  if(f.isDirectory()&&f.name==='引用文章')yield* approvedTree(base,checked(name))
  else if(f.isFile())yield path.relative(base,name)
 }
}
export function documents(sessions,add,files,missing,skipped){
 const registry=path.join(center,'state/transfer/bindings.json')
 const bindings=fs.existsSync(registry)?JSON.parse(ordinary(registry)):{}
 for(const r of sessions){
  const a=bindings[r.project+'/'+r.name],dir=archiveOf(center,r.key)
  if(a)check(a.id===r.id&&a.key===r.key&&a.workspaceId===r.workspace,'恢复来源不匹配')
  const mapped=a?boundFiles(center,a):{}
  if(!dir&&!a){missing.push(r.project+'/'+r.name);continue}
  for(const f of ['RULES.md','memory.md']){
   const file=mapped[f]||(dir&&path.join(dir,f))
   if(!file){missing.push('sessions/'+r.key+'/'+f);continue}
   add('sessions/'+r.key+'/'+f,file,s=>s.replace(/^客户端自动标题为 .*$/gm,'').replace(/^.*(?:报价会话|报价规则|报价注意事项|飞书频道).*$/gm,''))
  }
 }
 for(const p of projects){
  const r=sessions.find(x=>x.project===p)
  if(r)add('projects/'+p+'/AGENTS.md',path.join(r.path,'AGENTS.md'))
  else missing.push(p)
 }
 files['projects/调度/AGENTS.md']=projectTemplate('调度')
 skipped.push('调度项目约定仅含公共模板，任务授权不随包')
 for(const g of groups){
  const base=path.join(center,'外置记忆',g)
  checked(base)
  if(!fs.existsSync(base)){missing.push(g);continue}
  for(const file of approvedTree(base)){
   const full=path.join(base,file)
   if(fs.lstatSync(full).isFile()&&/^(?:.*规则|.*注意事项|引用文章索引)\.md$|^引用文章[\\/]/.test(file))add('advice/'+g+'/'+file.replaceAll('\\','/'),full)
  }
 }
 add('global/AGENTS.md',path.join(home,'.codex/AGENTS.md'))
 add('global/adopted.md',path.join(home,'.codex/memories/rule-center-adopted-memory.md'))
 add('global/rulings.json',path.join(center,'global/rulings.json'),s=>JSON.stringify(JSON.parse(s).items.map(x=>x.text).filter(t=>!/报价|飞书/.test(t))))
}
