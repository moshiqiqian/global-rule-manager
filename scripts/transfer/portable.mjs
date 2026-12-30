import {mappings,inspectLinks} from './portable-links.mjs'
import {localRecord} from '../engine/local-records.mjs'
import {checkPeople} from './offline-people.mjs'
import {extras,checkExtras} from './offline-selection.mjs'
import fs from 'node:fs'
import path from 'node:path'

import {ordinary,checked,sha,ensure,same} from '../engine/roots.mjs'
import {center,home,projects,verify,seal,safe} from './snapshot.mjs'


import {documents} from './collect.mjs'
import {configured} from '../engine/roots.mjs'
import {captureJobs,verifyJobs,definitions} from '../automation/bundle.mjs'


export const projectNames=[...projects,'调度']
function privacy(text){
 ensure(!localRecord(text),'包含本机台账或维护证据，禁止迁移')
 ensure(!/(?:^|\n)\s*(?:用户|助理|assistant|user|system)\s*[:：]|(?:api[_-]?token|client[_-]?secret|密钥|授权码|登录态|密码|旧授权|凭据|个人令牌)\s*[:=：]\s*\S/i.test(text),'疑似原文或旧授权')
 ensure(!/-----BEGIN |(?:密钥|口令|密码|令牌|验证码|私钥|token|password|secret|api[_-]?key|authorization|cookie|session[_-]?token|access[_-]?key)\s*["']?\s*[:=：]\s*\S|(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w-]{8,}|Bearer\s+\S|(?:orca_session_id:|msg_)[a-z0-9-]{8,}|["'](?:role|session_id|refresh_token)["']\s*:|(?:[A-Z]:[\\/]|\/(?:Users|home)\/)|\x00/i.test(text),'存在私密字段、旧地址或原始流水')
}
export function portableText(b){
 const s=new TextDecoder('utf-8',{fatal:true}).decode(b)
 privacy(s)
 return s
}
function scrub(s,live){
 for(const x of live){
  for(const token of [x.id,x.key])s=s.replaceAll(token,'[旧身份待核]')
 }
 s=s.replace(/orca_session_id:[\w-]+/ig,'[旧地址停用]')
 privacy(s)
 return Buffer.from(s)
}
export function historyRecords(roots,people,missing){
 const file=path.join(roots.history,'portable.json')
 if(!fs.existsSync(file)){missing.push('缺独立授权的归档清单');return []}
 const index=JSON.parse(ordinary(file)),seen=new Set()
 ensure(index.schema===1&&Array.isArray(index.items),'归档清单无效')
 return index.items.map(x=>{
  ensure(x.approved===true&&x.platform==='codex'&&x.side==='desktop'&&people.some(p=>p.key===x.key)&&
   /^[a-f0-9]{20}$/.test(x.key)&&/^[\p{L}\p{N}_-]{1,80}\.(?:md|txt)$/u.test(x.file)&&
   Number.isFinite(Date.parse(x.cut))&&!seen.has(x.sha256),'归档授权、来源或重复异常')
  const data=ordinary(path.join(roots.history,x.key,x.file))
  ensure(sha(data)===x.sha256,'归档校验失败')
  seen.add(x.sha256)
  return {key:x.key,cut:x.cut,sha256:x.sha256,text:portableText(data)}
 })
}
export function capture(roots,source){
 const {live,people}=source
 const inputs=new Map(),names=new Map(),contents=new Map()
 ensure(same(roots.center,center)&&live.every(x=>same(x.path,path.join(roots.workspace,x.project))),'来源根与当前绑定不符')
 const files={},missing=[],skipped=['非本端身份、未核成员及调度业务权限','聊天原文、登录信息、旧权限、业务底稿、未批准的归档、共享投影和经验候选','独立报价、飞书及其他客户端']
 const add=(n,f,transform)=>{
  checked(f)
  if(!fs.existsSync(f)){missing.push(n);return}
  const raw=ordinary(f);inputs.set(f,sha(raw))
  try{
   const text=new TextDecoder('utf-8',{fatal:true}).decode(raw)
   contents.set(n,transform?transform(text):text);names.set(n,f)
  }catch{skipped.push(n)}
 }
 skipped.push(...live.excluded??[])
 documents(live,add,files,missing,skipped)
 const selected=()=>extras(roots,b=>new TextDecoder('utf-8',{fatal:true}).decode(b))
 const raw=selected(),map=mappings(roots,names,raw)
 const portable=raw.map(x=>{
  const text=scrub(map(path.join(roots[x.root],x.file),x.text),live).toString()
  return {...x,text,sha256:sha(text)}
 })
 for(const [name,body] of contents){
  const text=map(names.get(name),body)
  try{
   const bytes=scrub(text,live)
   safe(name,bytes);files[name]=bytes
  }catch{skipped.push(name)}
 }
 const history=historyRecords(roots,people,missing)
 const readTasks=()=>captureJobs(roots.tasks,undefined,!configured(home))
 const automation=readTasks()
 files['tasks/schedule.json']=Buffer.from(JSON.stringify(definitions()))
 missing.push(...automation.issues)
 source.recheck()
 const snapshot=seal({offline:1,core:1,adapter:'codex/1',extras:portable,source:'codex-desktop',sessions:people,history,automation,missing,skipped},files)
 const again=source.recheck
 source.recheck=()=>{
  again()
  ensure(readTasks().sha256===automation.sha256,'任务来源已变化')
  for(const [file,digest] of inputs)ensure(sha(ordinary(file))===digest,'文件已改变')
  ensure(JSON.stringify(historyRecords(roots,people,[]))===JSON.stringify(history)&&JSON.stringify(selected())===JSON.stringify(raw),'清单已改变')
 }
 inspect(snapshot)
 return snapshot
}
export function inspect(s){
 const files=verify(s),b=s.body
 ensure(b.offline===1&&b.source==='codex-desktop'&&Number.isFinite(Date.parse(b.time)),'非受支持的离线包')
 ensure(b.core===1&&b.adapter==='codex/1','版本不兼容')
 if(b.automation){verifyJobs(b.automation);ensure(files.get('tasks/schedule.json')?.equals(Buffer.from(JSON.stringify(definitions()))),'任务定义需核验')}
 checkExtras(b.extras)
 checkPeople(b.sessions)
 privacy(JSON.stringify({...b,items:[]}))
 const unique=new Set()
 for(const x of b.history){
  ensure(b.sessions.some(r=>r.key===x.key)&&Number.isFinite(Date.parse(x.cut))&&
   sha(x.text)===x.sha256&&!unique.has(x.sha256),'独立历史缺失或重复')
  unique.add(x.sha256)
 }
 for(const [name,data] of files){
  ensure(!unique.has(name.toLowerCase())&&(/^(global|advice|projects|sessions)\//.test(name)||name==='tasks/schedule.json'),'禁止载入该类文件')
  unique.add(name.toLowerCase())
  portableText(data)
  if(name.startsWith('projects/'))ensure(projectNames.some(n=>name==='projects/'+n+'/AGENTS.md'),'工作区不在当前范围')
  if(name.startsWith('sessions/'))ensure(/^sessions\/[a-f0-9]{20}\/(?:RULES|memory)\.md$/.test(name),'会话文件未核准')
  if(name.startsWith('sessions/'))ensure(b.sessions.some(x=>x.key===name.split('/')[1]),'会话缺失')
 }
 inspectLinks(files,b.extras)
 return files
}
