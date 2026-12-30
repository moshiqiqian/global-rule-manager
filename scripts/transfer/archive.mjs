import {desktopCodex} from './snapshot.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {protectDevelopment,expectedDevelopment} from '../sessions/development.mjs'
import {discoverCodex} from '../sessions/codex-projects.mjs'
import {skill,idFor,hash,paths,get} from '../engine/core.mjs'
import {inventory,home,center,product,check,ledger,work,groups} from './snapshot.mjs'
import {ledgerPath,readLedger} from '../automation/ledger.mjs'
import {boundFiles} from './provenance.mjs'
import {archiveOf} from './bootstrap.mjs'

export function python(program,args=[],data){
 const embedded=path.join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe')
 const py=fs.existsSync(embedded)?embedded:process.platform==='win32'?'python.exe':'python3'
 return JSON.parse(execFileSync(py,['-B',path.join(skill,'scripts/archive',program),...args],{
  input:data?JSON.stringify(data):undefined,encoding:'utf8',windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}}))
}
export function resume(choice,folder){
 if(folder)return python('resume.py',['--managed',...(choice?['--choice',choice]:[])],{folder})
 const sid=process.env.CODEX_THREAD_ID,id=process.env.ORCA_AGENT_SESSION_ID?.replace(/^orca_session_id:/,'')
 const match=inventory().filter(x=>x.id===id&&x.key===idFor('codex\0'+sid)&&path.resolve(x.path)===process.cwd())
 check(sid&&match.length===1,'当前正式身份未核实，禁止读取其他档案')
 const result=python('resume.py',choice?['--choice',choice]:[])
 if(!result.continuation){
  const r=match[0],file=path.join(center,'state/transfer/bindings.json')
  const a=fs.existsSync(file)&&JSON.parse(fs.readFileSync(file))[r.project+'/'+r.name]
  if(a)check(a.id===id&&a.key===r.key&&a.workspaceId===r.workspace,'当前档案关系待核')
  const native=archiveOf(center,r.key)
  result.memory=a?Object.values(boundFiles(center,a)):native?['memory.md','RULES.md'].map(n=>path.join(native,n)).filter(f=>fs.existsSync(f)):[]
 }
 return result
}
export function linkRecords(root,storage,copyTo){
 check(storage&&fs.statSync(storage).isDirectory(),'请连接归档卷')
 const db=new DatabaseSync(path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'state_5.sqlite'),{readOnly:true})
 try{
  const ids=db.prepare('select id,cwd from threads where archived=0').all()
  const records=inventory().map(r=>{
   const rows=ids.filter(x=>idFor('codex\0'+x.id)===r.key&&path.resolve(x.cwd)===path.resolve(r.path))
   check(rows.length===1,'稳定身份未核实 '+r.name)
   const base=path.join(root,'注意事项/全局规则管理')
   const memory=archiveOf(base,r.key),registry=path.join(base,'state/transfer/bindings.json')
   const a=fs.existsSync(registry)&&JSON.parse(fs.readFileSync(registry))[r.project+'/'+r.name]
   if(a)check(a.id===r.id&&a.key===r.key&&a.workspaceId===r.workspace,'恢复绑定变化')
   const restored=a&&Object.values(boundFiles(base,a)).some(f=>path.dirname(f)!==memory)?r.id:null
   check(memory||restored,'缺少已核实的正式记忆 '+r.name)
   return {platform:'Codex',side:'desktop',project:r.project,name:r.name,key:r.key,sid:rows[0].id,memory,restored}
  })
  return python('link.py',[],{root,records,storage,copyTo})
 }finally{db.close()}
}

export function stageRegistry(ctx,sessionRows,original){
 check(sessionRows.every(desktopCodex),'归档来源端不符')
 const keys=new Set(sessionRows.map(r=>r.key))
 const {schema,entries,missing=[]}=original
 const selected=entries.filter(r=>r.platform==='codex'&&keys.has(r.key))
 if(protectDevelopment(ctx)){
  const active=expectedDevelopment(ctx)
  const pending=new Set()
  for(const row of active){
   const matches=sessionRows.filter(x=>x.key===row.key&&x.id===row.id&&x.project===row.project&&x.path===row.path&&x.workspace===row.workspace&&x.name===row.name)
   check(matches.length===1&&!missing.some(p=>p.key===row.key),'迁移名册与工作区不一致')
   const old=selected.filter(p=>p.key===row.key)
   if(old.length)check(old.length===1&&old[0].scope==='general'&&!old[0].previousProject&&
     (row.project==='综合'?old[0].label==='综合':old[0].project===row.project&&old[0].label==='其他'),'旧登记范围不符')
   else pending.add(row.key)
  }
  if(pending.size){
   const found=discoverCodex(ctx,pending).entries
   for(const key of pending){
    const pin=found.find(p=>p.key===key)
    check(pin&&pin.scope==='general'&&!pin.previousProject&&pin.project===active.find(r=>r.key===key).project,'缺少可核验原生登记')
    selected.push(pin)
   }
  }
 }
 return {schema,entries:selected,missing:missing.filter(r=>keys.has(r.key))}
}
export function stage({desk=path.join(home,'Desktop'),source=skill,sessionRows,reminder,root=path.join(desk,product)}){
 check(sessionRows.every(desktopCodex),'归档来源端不符')
 const old=path.join(desk,'注意事项/全局规则管理')
 const managed=path.join(old,'global/managed-sessions.json')
 const controlsFile=path.join(old,'global/session-groups.json')
 let prepared
 if(fs.existsSync(controlsFile)){
  const ctx=paths({desktop:desk,center:old})
  if(get(ctx,'global/session-groups.json').groups.some(x=>x.id==='development')){
   check(sessionRows.length&&fs.existsSync(managed),'缺开发质检迁移名册')
   prepared=stageRegistry(ctx,sessionRows,JSON.parse(fs.readFileSync(managed)))
  }
 }
 const entries=[]
 function add(src,rel,transform=b=>b){
  check(!path.isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..')&&!fs.lstatSync(src).isSymbolicLink(),'非法迁移路径')
  const dst=path.join(root,rel),input=fs.readFileSync(src),data=transform(input)
  fs.mkdirSync(path.dirname(dst),{recursive:true})
  if(!fs.existsSync(dst))fs.writeFileSync(dst,data,{flag:'wx',mode:0o600})
  check(hash(fs.readFileSync(dst))===hash(data)&&hash(fs.readFileSync(src))===hash(input),'源或目标变化 '+rel)
  entries.push({src,rel,original:hash(input),sha256:hash(data)})
 }
 function tree(base,rel,filter=()=>true){
  for(const f of fs.readdirSync(base,{withFileTypes:true})){
   if(!filter(f.name))continue
   check(!f.isSymbolicLink(),'拒绝链接 '+f.name)
   if(f.isDirectory())tree(path.join(base,f.name),path.join(rel,f.name),filter)
   else if(f.isFile())add(path.join(base,f.name),path.join(rel,f.name))
  }
 }
 const code='工作积累/skill/global-rule-manager'
 for(const f of ['SKILL.md','README.md','agents','references','scripts','tests','adapters']){
  const src=path.join(source,f)
  if(['tests','README.md'].includes(f)&&!fs.existsSync(src))continue
  if(fs.statSync(src).isDirectory())tree(src,path.join(code,f),n=>!['__pycache__','node_modules','.git'].includes(n))
  else add(src,path.join(code,f))
 }
 const digest=hash(readLedger(desk))
 entries.push({src:ledgerPath(desk),rel:ledger,original:digest,sha256:digest,external:true})
 for(const file of ['calendar.mjs','core.mjs','fixes.mjs','ledger.mjs','narrative.mjs','quotes.mjs','render.mjs','run.mjs','test.mjs','tmc.py','calendar-extra.json']){
  const src=path.join(desk,work,file)
  if(file.endsWith('.json')&&!fs.existsSync(src))continue
  add(src,path.join(work,file),b=>file==='narrative.mjs'?Buffer.from(b.toString().replace("path.join(desktop,'工作积累/skill/global-rule-manager/scripts')","path.join(desktop,'工作区与记忆管家/工作积累/skill/global-rule-manager/scripts')")):b)
 }
 add(reminder,'任务/毕设提醒/reminder.py',data=>{
  const code=data.toString()
  if(!code.includes('HERE = Path(__file__).resolve().parent'))return data
  return Buffer.from(code.replace('HERE = Path(__file__).resolve().parent','HERE = Path('+JSON.stringify(path.dirname(reminder))+')'))
 })
 for(const g of groups)tree(path.join(old,'外置记忆',g),path.join('注意事项/全局规则管理/外置记忆',g))
 for(const r of sessionRows){
  check(['开发','质检','测试','综合','杂活'].includes(r.project)&&r.key.match(/^[0-9a-f]{20}$/),'排除项目或身份')
  const dir=archiveOf(old,r.key)
  const registry=path.join(old,'state/transfer/bindings.json')
  const a=fs.existsSync(registry)&&JSON.parse(fs.readFileSync(registry))[r.project+'/'+r.name]
  if(a){
   check(a.id===r.id&&a.key===r.key&&a.workspaceId===r.workspace,'恢复身份待核')
   const restored=boundFiles(old,a)
   check(dir||Object.keys(restored).length,'恢复档案缺失')
   for(const file of Object.values(restored))if(path.dirname(file)!==dir)add(file,path.relative(desk,file))
  }
  check(dir||a,'会话档案未核实')
  if(dir)tree(dir,path.join('注意事项/全局规则管理/conversations/codex',path.basename(dir)),n=>/^(?:memory\.md|RULES\.md|scope\.json|sources\.json)$/.test(n))
  const ptr='state/bindings/codex/'+r.key+'.json'
  if(fs.existsSync(path.join(old,ptr)))add(path.join(old,ptr),'注意事项/全局规则管理/'+ptr)
 }
 if(sessionRows.length&&fs.existsSync(managed)){
  const keys=new Set(sessionRows.map(r=>r.key))
  add(managed,'注意事项/全局规则管理/global/managed-sessions.json',data=>{
   if(prepared)return Buffer.from(JSON.stringify(prepared))
   const {schema,entries,missing=[]}=JSON.parse(data)
   return Buffer.from(JSON.stringify({schema,entries:entries.filter(r=>r.platform==='codex'&&keys.has(r.key)),missing:missing.filter(r=>keys.has(r.key))}))
  })
  if(!fs.existsSync(path.join(old,'state/transfer/project-root.json'))){
   const roots=new Set(sessionRows.map(r=>path.dirname(r.path)))
   check(roots.size===1,'项目根目录不唯一')
   add(managed,'注意事项/全局规则管理/state/transfer/project-root.json',()=>Buffer.from(JSON.stringify({schema:1,root:[...roots][0]})))
  }
 }
 const controls=['state/group-memory/development-members.json','global/routes.json','global/management.json','global/overrides.json','global/rulings.json','global/skills.json','global/scopes.json','global/sources.json','global/session-groups.json','global/memory-allowlist.json','management/从对话派单表.json','management/从对话派单表.md','management/主从对话.md','management/派单入口.md','state/transfer/bindings.json','state/transfer/project-root.json','state/daily-run.json','memory/last-period.json']
 for(const file of controls){
  const src=path.join(old,file)
  if(fs.existsSync(src))add(src,'注意事项/全局规则管理/'+file)
 }
 const manifest=path.join(root,'备份/迁移校验.json')
 fs.mkdirSync(path.dirname(manifest),{recursive:true})
 if(!fs.existsSync(manifest))fs.writeFileSync(manifest,JSON.stringify(entries,null,2),{flag:'wx'})
 check(fs.readFileSync(manifest,'utf8')===JSON.stringify(entries,null,2),'迁移清单变化，禁止复用旧清单')
 return {root,files:entries.length,manifest}
}
