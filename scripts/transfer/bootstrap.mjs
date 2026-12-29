import {desktopCodex} from './snapshot.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {idFor} from '../engine/core.mjs'
import {projects,groups,seal,check,inventory,cli} from './snapshot.mjs'

const specialists=['记忆管理 Skill','报价插件','浏览器插件','AI 质检','Hexo 博客','临时开发任务']
const responsibilities={
 综合:'按语义派给业务主对话，其他执行事务交杂活。主对话复用所属项目专项，按原消息主动回信，不轮询。',
 开发:'先核实主分支、最新提交与本地差异。实现和自测后交开发主对话转独立质检。按退回样例修复、回归、复检。',
 质检:'同名专项独立复核相同源码版本。列明输入、预期、实际和证据，问题退交原开发专项，复检通过才可验收。',
 测试:'隔离验证正常、异常和回归路径。保留可复现的输入与结果，区分模拟和实际环境。',
 杂活:'承接其他明确执行事项。需要开发、审查或测试时交对应主对话。'
}
const common='优先查原件、接口和命令行。操作界面、对外发送、修改计划、发布及清理需要相应授权。仅访问当前身份和适用业务组。关闭标签不表示删除。'
export function starter(){
 const sessions=[],files={'global/AGENTS.md':Buffer.from('# 工作约定\n\n'+common+'\n\n'+responsibilities.综合)}
 for(const project of projects){
  const names=project==='综合'?['综合','开发','质检','测试']:project==='测试'?['国际机票质检测试']:project==='杂活'?['杂活']:specialists
  files['projects/'+project+'/AGENTS.md']=Buffer.from('# '+project+'\n\n'+responsibilities[project]+'\n\n'+common)
  for(const name of names){
   const key=idFor('template/'+project+'/'+name)
   const group=['开发','质检'].includes(project)?'开发与质检':project==='杂活'?null:project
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
export function chooseSource({blank,file,version,read,remote}){
 check(!(blank&&(file||version))&&!(file&&version),'只能选择一种初始化来源')
 if(blank)return starter()
 return file?read(file):remote().get(version)
}
export function discover(rows,live,root,blank=false){
 const matches=new Map()
 for(const r of rows){
  const dir=path.resolve(root,r.project)
  const same=live.filter(x=>x.project===r.project&&x.name===r.name)
  const known=live.filter(x=>x.id===r.id||x.key===r.key)
  check(same.length<=1&&known.length<=1,'同名或身份存在歧义 '+r.project+'/'+r.name)
  if(!same.length&&!known.length)continue
  const x=same[0]
  check(x&&desktopCodex(x)&&x.projectId?.startsWith('repo:')&&x.workspace===x.projectId.slice(5)+'::'+x.path&&path.resolve(x.path)===dir&&
   x.key?.match(/^[a-f0-9]{20}$/)&&x.id&&live.filter(y=>y.key===x.key||y.id===x.id).length===1,'身份与项目不符，暂停 '+r.name)
  if(!blank)check(x===known[0]&&x.id===r.id&&x.key===r.key&&x.workspace===r.workspace&&r.projectId===x.projectId,'同名未核实，拒绝绑定旧记忆 '+r.name)
  matches.set(r.project+'/'+r.name,x)
 }
 return matches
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
export function existingRows(){
 if(!process.env.APPDATA)throw Error('本机平台未核实')
 const file=path.join(process.env.APPDATA,'orca/agent-session-domain.db')
 if(!fs.existsSync(file)){
  const list=cli('agent','list')
  check(list.truncated===false&&list.agents.length===0&&!cli('worktree','list').worktrees.some(t=>projects.includes(t.displayName)),'无法核验旧会话，不自动视为空机')
  return []
 }
 return inventory()
}
