import {projectTemplate,responsibilities,monitorGuide,common} from './project-template.mjs'
export {projectTemplate}
import path from 'node:path'
import fs from 'node:fs'
import {idFor} from '../engine/core.mjs'
import {projects,groups,seal,check} from './snapshot.mjs'

const specialists=['记忆管理 Skill','报价插件','浏览器插件','AI 质检','Hexo 博客','临时开发任务']
export function starter(){
 const sessions=[],files={'global/AGENTS.md':Buffer.from('# 工作约定\n\n'+common+'\n\n'+responsibilities.综合+'\n\n'+monitorGuide)}
 files['projects/调度/AGENTS.md']=projectTemplate('调度')
 for(const project of projects){
  const names=project==='综合'?['综合','开发','质检','测试','调度']:project==='测试'?['国际机票质检测试']:project==='杂活'?['杂活']:specialists
  files['projects/'+project+'/AGENTS.md']=projectTemplate(project)
  for(const name of names){
   const key=idFor('template/'+project+'/'+name)
   const group=name==='调度'?null:['开发','质检'].includes(project)?'开发与质检':project==='杂活'?null:project
   sessions.push({project,name,key,id:'template-'+key,manager:['综合','杂活'].includes(project)?'综合/综合':'综合/'+project,group})
   files['sessions/'+key+'/RULES.md']=Buffer.from('# '+name+'\n\n'+responsibilities[project==='综合'?name:project]+'\n\n首项任务前由直属主对话核验培训。')
   files['sessions/'+key+'/memory.md']=Buffer.from('# 已确认记忆\n')
  }
 }
 for(const g of groups){
  const base='advice/'+g+'/'+g
  files[base+'规则.md']=Buffer.from('# '+g+'规则\n\n'+(g==='开发与质检'?responsibilities.开发+'\n\n'+responsibilities.质检:responsibilities[g]))
  files[base+'注意事项.md']=Buffer.from('# '+g+'注意事项\n\n'+common)
 }
 return seal({source:'public-template',blank:true,sessions,skipped:[],missing:[]},files)
}
export function archiveOf(center,key){
 const base=path.join(center,'conversations/codex')
 if(!fs.existsSync(base))return null
 const matches=[]
 for(const entry of fs.readdirSync(base,{withFileTypes:true})){
  if(!entry.isDirectory())continue
  const dir=path.join(base,entry.name),file=path.join(dir,'scope.json')
  if(!fs.existsSync(file)||fs.lstatSync(file).isSymbolicLink())continue
  const scope=JSON.parse(fs.readFileSync(file))
  if(scope.platform==='codex'&&scope.scope==='general'&&scope.key===key)matches.push(dir)
 }
 check(matches.length<2,'同身份多份档案待核')
 return matches[0]||null
}
