import {readRows} from './dispatch.mjs'
import {readLedger,ledgerInfo} from '../automation/ledger.mjs'
import {dependencies} from '../automation/dependencies.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {archiveOf} from './bootstrap.mjs'
import {boundFiles} from './provenance.mjs'
import {desktopCodex,desktop,center,home,work,projects,groups,inventory,check,seal,safe,verify} from './snapshot.mjs'
export function generations(sessions,rows){
 for(const r of sessions){
  check(desktopCodex(r),'采集端不符')
  const matches=rows.filter(x=>x.id===r.id||x.key===r.key||x.active&&x.project===r.project&&x.name===r.name)
  if(!matches.length)continue
  const x=matches[0]
  check(matches.length===1&&desktopCodex(x)&&x.active&&!x.retired&&x.verified&&x.id===r.id&&x.key===r.key&&x.workspace===r.workspace&&x.project===r.project&&x.name===r.name&&Number.isSafeInteger(x.generation)&&x.generation>0,'代次待核')
  r.generation=x.generation
 }
 return sessions
}
export function collect(schedule,assets){
 const sessions=generations(inventory(),readRows(center)),files={},missing=[],skipped=[]
 const registry=path.join(center,'state/transfer/bindings.json')
 const bindings=fs.existsSync(registry)?JSON.parse(fs.readFileSync(registry)):{}
 function add(name,file,transform){
  if(!fs.existsSync(file)){missing.push(name);return}
  check(!fs.lstatSync(file).isSymbolicLink(),name)
  let b=fs.readFileSync(file)
  if(transform)b=Buffer.from(transform(b.toString()))
  try{safe(name,b);files[name]=b}catch{skipped.push(name)}
 }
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
 for(const g of groups){
  const base=path.join(center,'外置记忆',g)
  if(!fs.existsSync(base)){missing.push(g);continue}
  for(const file of fs.readdirSync(base,{recursive:true})){
   const full=path.join(base,file)
   if(fs.lstatSync(full).isFile()&&/^(?:共享经验|.*规则|.*注意事项|引用文章索引)\.md$|^引用文章[\\/]/.test(file))add('advice/'+g+'/'+file.replaceAll('\\','/'),full)
  }
 }
 add('global/AGENTS.md',path.join(home,'.codex/AGENTS.md'))
 add('global/adopted.md',path.join(home,'.codex/memories/rule-center-adopted-memory.md'))
 add('global/rulings.json',path.join(center,'global/rulings.json'),s=>JSON.stringify(JSON.parse(s).items.map(x=>x.text).filter(t=>!/报价|飞书/.test(t))))
 if(ledgerInfo(desktop,true))files['tasks/T01.md']=readLedger(desktop)
 else missing.push('tasks/T01.md')
 files['tasks/dependencies.json']=Buffer.from(JSON.stringify(dependencies(center,fs.existsSync(path.join(desktop,work,'calendar-extra.json')))))
 files['tasks/schedule.json']=Buffer.from(JSON.stringify(schedule))
 const clean=s=>s.replace(/hash\(r.id\)==='[a-f0-9]{64}'/g,'false').replace(/((?:app_token|table_id)\s*:\s*['"])[^'"]+/g,'$1').replace(/https:\/\/[\w.-]*feishu\.cn\/[^\s'")]+/g,'').replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/ig,'')
 for(const f of ['calendar.mjs','core.mjs','fixes.mjs','ledger.mjs','narrative.mjs','quotes.mjs','render.mjs','run.mjs','test.mjs','tmc.py','calendar-extra.json']){
  if(f.endsWith('.json')&&!fs.existsSync(path.join(desktop,work,f)))continue
  add('tasks/'+f,path.join(desktop,work,f),clean)
 }
 add('tasks/server/codex.json',path.join(assets,'codex.json'))
 for(const f of ['reminder','daily-cut','cut-at-compact','trim-transcripts','slim-transcripts','codex_cut','guard']){
  add('tasks/server/'+f+'.py',path.join(assets,f+'.py'),s=>clean(s).replace(/CSV = Path\(r".+?Desktop\\(.+)"\)/,'CSV = Path.home() / "Desktop" / r"$1"'))
 }
 skipped.push('独立报价、飞书、历史、临时子代理、聊天流水、连接参数、Claude 服务器档案')
 const s=seal({source:os.hostname(),sessions,missing,skipped},files)
 verify(s);return s
}
