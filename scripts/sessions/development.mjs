import {historicalKeys} from './instance-history.mjs'
import {retiredSessions} from './session-identity.mjs'
import path from 'node:path';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {get,target,idFor,set} from '../engine/core.mjs';
import {formalWorkspaces} from './codex-projects.mjs';

const table='management/从对话派单表.json';
export const projects=['开发','质检'];
export function expectedDevelopment(ctx){
  let data
  try{data=get(ctx,table,null)}catch{throw Error('派单表损坏，保留原索引')}
  if(data===null&&fs.existsSync(target(ctx,table)))throw Error('派单表损坏，保留原索引')
  if(data===null)return legacyRows(ctx);
  if(![1,2].includes(data.schema)||!Array.isArray(data.rows))throw Error('派单表格式待核');
  // 先确定分母。缺少绑定、配对、登记或核验证据的在用行必须报告，不能过滤掉。
  return data.rows.filter(r=>r.active===true&&!r.retired&&
    (projects.includes(r.project)||r.project==='综合'&&projects.includes(r.name)));
}
const one=a=>a.length===1?a[0]:null;

function locations(ctx,rows){
  const file=ctx.domainFile||path.join(process.env.APPDATA||'','orca/agent-session-domain.db');
  const db=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(file,{readOnly:true,allowExtension:false,timeout:150});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
    const deleted=new Set(db.prepare("SELECT value FROM agent_session_store_meta WHERE key LIKE 'chat.deleted:%' AND json_valid(value)").all().flatMap(x=>JSON.parse(x.value).sessionIds||[]));
    const query=db.prepare("SELECT json_extract(record_json,'$.location.workspaceId') workspace,json_extract(record_json,'$.providerHandleChain[#-1].handle.threadId') thread,json_extract(record_json,'$.conversationName') name FROM agent_session_records WHERE session_id=? AND json_extract(record_json,'$.provider')='codex'");
    const matched=new Set();
    for(const r of rows){
      if(!r.id||deleted.has(r.id))continue;
      const live=one(query.all(r.id));
      if(live?.thread&&live.workspace===r.workspace&&live.name===r.name&&idFor('codex\0'+live.thread)===r.key)matched.add(r);
    }
    return matched;
  }finally{db.close();}
}

// 兼容旧派单表的身份字段，不将培训状态、名称或配对关系用作授权。
export function developmentMembers(ctx,skip){
  const file=target(ctx,table);
  const accepted=new Map();
  if(fs.existsSync(file+'.lock')||fs.existsSync(file+'.pending'))throw Error('派单表维护中，暂停归组');
  const expected=expectedDevelopment(ctx);
  if(!expected)return null;
  const rows=get(ctx,table,null)?.rows.filter(r=>r.active===true&&!r.retired)||expected;
  let native,matched;
  try{
    native=formalWorkspaces(ctx,new Set(rows.map(r=>r.key)));
    matched=locations(ctx,rows);
  }catch{throw Error('无法核验工作区与原生身份，保留原索引');}
  const valid=r=>r&&matched.has(r)&&r.verified===true&&!skip.has(r.key)&&(!r.platform||r.platform==='codex')&&
    !r.previousProject&&!r.temporary&&!r.subagent&&!r.archived&&r.name&&!/历史|已解散|子代理/.test(r.name)&&
    /^[a-f0-9]{20}$/.test(r.key)&&r.id&&r.address==='orca_session_id:'+r.id&&
    /^repo:[^:]+$/.test(r.projectId)&&r.workspace===r.projectId.slice(5)+'::'+r.path&&
    r.path===path.join(ctx.project,r.project)&&native.get(r.key)===r.path&&
    one(rows.filter(x=>x.id===r.id||x.key===r.key))===r&&
    one(rows.filter(x=>x.project===r.project&&x.name===r.name))===r&&
    rows.every(x=>x.project===r.project?x.workspace===r.workspace:x.projectId!==r.projectId);
  accepted.leads=new Set(rows.filter(r=>r.project==='综合'&&projects.includes(r.name)&&valid(r)).map(r=>r.key));
  for(const r of rows){
    if(!projects.includes(r.project)||!valid(r))continue;
    const manager=one(rows.filter(m=>m.key===r.managerKey&&m.id===r.managerId&&m.workspace===r.managerWorkspace));
    if(!valid(manager)||manager.project!=='综合'||manager.name!==r.project||r.manager!=='综合/'+r.project)continue;
    accepted.set(r.key,{platform:'codex',key:r.key,label:'其他',scope:'general',project:r.project,manager:manager.key});
  }
  return accepted;
}

export function verifyDevelopmentRoot(ctx,rows=expectedDevelopment(ctx)){
  if(!rows?.length){crossCheck(ctx,rows);return null}
  const roots=new Set()
  for(const r of rows){
    if(!r.path||!path.isAbsolute(r.path)||path.basename(r.path)!==r.project||
       !r.projectId?.startsWith('repo:')||r.workspace!==r.projectId.slice(5)+'::'+r.path)
      throw Error('项目根或工作区登记缺失，保留原索引')
    roots.add(path.dirname(r.path))
  }
  if(roots.size!==1)throw Error('项目根有歧义，保留原索引')
  if(!ctx.project||!path.isAbsolute(ctx.project)||!fs.existsSync(ctx.project)||
     !fs.lstatSync(ctx.project).isDirectory()||path.relative(ctx.project,fs.realpathSync.native(ctx.project))!=='')
    throw Error('默认项目根缺失或重定向，保留原索引')
  if(!roots.has(ctx.project))throw Error('默认项目根与在用名册不一致，保留原索引')
  crossCheck(ctx,rows)
  const native=formalWorkspaces(ctx,new Set(rows.map(r=>r.key)))
  const matched=locations(ctx,rows)
  for(const r of rows){
    if(!fs.existsSync(r.path)||!fs.lstatSync(r.path).isDirectory()||!matched.has(r)||native.get(r.key)!==r.path)
      throw Error('项目目录与原生工作区身份不一致，保留原索引')
  }
  return {verified:true,count:rows.length}
}

// 老安装只用原登记键、宿主线程及实际工作区恢复读取关系。无派单表时不增加任何登记成员。
function legacyRows(ctx){
 const team=get(ctx,'global/session-groups.json',null)?.groups?.find(g=>g.id==='development')
 if(!team)return null
 if(get(ctx,witness,null)?.fromTable||get(ctx,'state/development-registration.json',null)?.fromTable)throw Error('已登记的派单表缺失，保留原索引')
 if(ctx.self===false&&!ctx.domainFile)return null
 const managed=get(ctx,'global/managed-sessions.json',null)
 if(!managed)throw Error('旧管理登记缺失，保留原索引')
 const retired=retiredSessions(ctx)
 const leads=[team.owner,...team.members]
 const pins=managed.entries.filter(p=>p.platform==='codex'&&p.scope==='general'&&!p.previousProject&&
   !retired.has(p.key)&&!managed.missing?.some(x=>x.key===p.key)&&
   (leads.includes(p.key)&&p.label==='综合'||p.label==='其他'&&projects.includes(p.project)))
 // 尚未建立综合管理的单主管启动入口只沿用宿主核实的首次建档，不生成双主管登记。
 if(leads.length===1&&pins.length===1&&pins[0].key===team.owner&&!get(ctx,'global/management.json',null))return null
 const dirs=formalWorkspaces(ctx,new Set(pins.map(p=>p.key)))
 const historical=historicalKeys(ctx,pins,[],dirs)
 for(let i=pins.length-1;i>=0;i--)if(historical.has(pins[i].key))pins.splice(i,1)
 const file=ctx.domainFile||path.join(process.env.APPDATA||'','orca/agent-session-domain.db')
 const db=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(file,{readOnly:true,allowExtension:false,timeout:150})
 let records
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF')
  const deleted=new Set(db.prepare("SELECT value FROM agent_session_store_meta WHERE key LIKE 'chat.deleted:%' AND json_valid(value)").all().flatMap(x=>JSON.parse(x.value).sessionIds||[]))
  records=db.prepare("SELECT session_id id,json_extract(record_json,'$.location.workspaceId') workspace,json_extract(record_json,'$.providerHandleChain[#-1].handle.threadId') thread,json_extract(record_json,'$.conversationName') name FROM agent_session_records WHERE json_extract(record_json,'$.provider')='codex'").all().filter(x=>!deleted.has(x.id))
 }finally{db.close()}
 // 先核宿主与线程交集。缺登记只能阻止刷新，不能授予成员资格。
 const roots=new Set(pins.filter(p=>leads.includes(p.key)&&dirs.has(p.key)).map(p=>path.dirname(dirs.get(p.key))))
 const native=formalWorkspaces(ctx,new Set(records.filter(x=>x.thread).map(x=>idFor('codex\0'+x.thread))))
 const missing=[]
 for(const x of records){
  if(!x.thread)continue
  const key=idFor('codex\0'+x.thread),dir=native.get(key)
  if(!dir||!roots.has(path.dirname(dir))||!projects.includes(path.basename(dir))||retired.has(key))continue
  if(!x.workspace?.endsWith('::'+dir)||!x.name||/历史|已解散|子代理/.test(x.name))continue
  if(!pins.some(p=>p.key===key&&p.project===path.basename(dir)))missing.push(path.basename(dir)+' '+key)
 }
 if(missing.length)throw Error('旧管理登记缺少在用身份，保留原索引 '+missing.join('、'))
 const byKey=new Map()
 for(const x of records)if(x.thread){
  const key=idFor('codex\0'+x.thread)
  if(dirs.has(key))byKey.set(key,byKey.has(key)?null:x)
 }
 const rows=pins.map(p=>{
  const x=byKey.get(p.key),dir=dirs.get(p.key),project=p.project||'综合'
  if(!x?.id||!x.workspace||!x.name||!dir||path.basename(dir)!==project||!x.workspace.endsWith('::'+dir))
    throw Error('旧管理登记与原生工作区不一致，保留原索引')
  return {active:true,verified:true,key:p.key,platform:'codex',project,path:dir,projectId:'repo:'+x.workspace.split('::')[0],
   id:x.id,address:'orca_session_id:'+x.id,workspace:x.workspace,name:x.name}
 })
 for(const project of projects){
  const lead=one(rows.filter(r=>r.project==='综合'&&r.name===project&&leads.includes(r.key)))
  if(!lead||(project==='开发')!==(lead.key===team.owner))throw Error('旧管理主管身份待核，保留原索引')
  for(const r of rows.filter(x=>x.project===project)){
   Object.assign(r,{manager:'综合/'+project,managerKey:lead.key,managerId:lead.id,managerWorkspace:lead.workspace})
   r.pair=one(rows.filter(x=>projects.includes(x.project)&&x.project!==project&&x.name===r.name))?.address
  }
 }
 return rows
}
export const savedRoot='state/transfer/project-root.json'
export function defaultRoot(ctx){
 const saved=get(ctx,savedRoot,null)
 if(saved&&(saved.schema!==1||typeof saved.root!=='string'||!path.isAbsolute(saved.root)||path.resolve(saved.root)!==saved.root))
   throw Error('已登记项目根无效，保留原索引')
 const configured=saved?.root||ctx.project
 if(!get(ctx,'global/session-groups.json',null)?.groups?.some(g=>g.id==='development'))return configured
 const rows=expectedDevelopment(ctx)
 if(!rows&&!get(ctx,'global/management.json',null))return configured
 if(!rows?.length)throw Error('开发质检在用名册缺失，保留原索引')
 const candidate=rows[0]?.path
 if(!candidate||!path.isAbsolute(candidate))throw Error('项目根缺失，保留原索引')
 const project=saved?.root||path.dirname(candidate)
 verifyDevelopmentRoot({...ctx,project},rows)
 return project
}

const witness='state/group-memory/development-members.json'
// 已核记录独立于名册及其中的停用凭据。旧登记允许只读核对，不推定第一代。
function checkGenerations(previous,rows,off,retired){
 const known=new Map()
 const valid=n=>Number.isSafeInteger(n)&&n>0
 const reject=()=>{throw Error('开发质检身份代次缺证或倒退，保留原索引')}
 for(const p of [...(previous?.members||[]),...(previous?.stopped||[])]){
  if(known.has(p.key)||p.generation!==undefined&&!valid(p.generation))reject()
  known.set(p.key,p)
 }
 for(const row of rows){
  const prior=known.get(row.key)?.generation
  if(row.generation!==undefined&&!valid(row.generation))reject()
  if(prior!==undefined&&(!valid(row.generation)||row.generation<prior))reject()
 }
 for(const r of off){
  if(!projects.includes(r.project)||r.status!=='停用'||retired.get(r.key)?.platform==='codex')continue
  const p=known.get(r.key)
  if(!valid(p?.generation)||r.generation!==p.generation||p.id!==r.id||
     p.workspace!==r.workspace||p.managerKey!==r.managerKey||p.project!==r.project||
     rows.some(x=>x.key===r.key))reject()
 }
}
// 当登记和表同时漏掉同一人时，以宿主完整根实例与原生主线程交集报警，不能自行补授权。
function checkHostCoverage(ctx,rows,expected,retired){
 const roots=new Map(rows.filter(r=>projects.includes(r.project)).map(r=>[r.workspace,r]))
 if(!roots.size||ctx.self===false&&!ctx.domainFile)return
 const file=ctx.domainFile||path.join(process.env.APPDATA||'','orca/agent-session-domain.db')
 const db=new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(file,{readOnly:true,allowExtension:false,timeout:150})
 try{
  const deleted=new Set(db.prepare("SELECT value FROM agent_session_store_meta WHERE key LIKE 'chat.deleted:%' AND json_valid(value)").all().flatMap(x=>JSON.parse(x.value).sessionIds||[]))
  const records=db.prepare("SELECT session_id id,json_extract(record_json,'$.location.workspaceId') workspace,json_extract(record_json,'$.providerHandleChain[#-1].handle.threadId') thread,json_extract(record_json,'$.conversationName') name FROM agent_session_records WHERE json_extract(record_json,'$.provider')='codex'").all()
   .filter(x=>roots.has(x.workspace)&&x.thread&&!deleted.has(x.id)&&x.name&&!/历史|已解散|子代理/.test(x.name))
  const keys=records.map(x=>idFor('codex\0'+x.thread))
  const native=formalWorkspaces(ctx,new Set(keys))
  for(const [i,x] of records.entries()){
   const key=keys[i],r=roots.get(x.workspace)
   if(native.get(key)!==r.path||retired.get(key)?.platform==='codex')continue
   if(!expected.has(key))expected.set(key,{key,project:r.project})
  }
 }finally{db.close()}
}
function crossCheck(ctx,rows){
 const previous=get(ctx,witness,null)
 const data=get(ctx,table,null)
 if(!data&&previous?.fromTable)throw Error('派单表缺失，保留原索引')
 if(!rows?.length){
  if(data||previous)throw Error('开发质检派单表为空，保留原索引')
  return
 }
 const managed=get(ctx,'global/managed-sessions.json',{entries:[]})
 const retired=retiredSessions(ctx)
 const expected=new Map()
 for(const p of managed.entries){
  if(p.platform==='codex'&&p.label==='其他'&&projects.includes(p.project)&&!p.previousProject)
   expected.set(p.key,{key:p.key,project:p.project})
 }
 if(previous&&(previous.schema!==1||!Array.isArray(previous.members)))throw Error('上次核验记录异常，保留原索引')
 for(const p of [...(previous?.members||[]),...(previous?.stopped||[])])expected.set(p.key,p)
 if(data)checkHostCoverage(ctx,rows,expected,retired)
 const candidates=[...expected.values()].filter(p=>!p.id&&!rows.some(r=>r.key===p.key)&&!retired.has(p.key))
 const historical=historicalKeys(ctx,candidates,data?.rows||rows)
 const missing=[],confirmed=[]
 const off=data?.rows.filter(r=>r.active===false||r.retired===true)||[]
 checkGenerations(previous,rows,off,retired)
 for(const p of expected.values()){
  if(retired.get(p.key)?.platform==='codex'&&!retired.get(p.key)?.pending)continue
  const row=one(rows.filter(r=>r.key===p.key&&r.project===p.project))
  if(row&&(!p.id||p.id===row.id&&p.workspace===row.workspace&&p.managerKey===row.managerKey))continue
  const stopped=one(off.filter(r=>r.key===p.key&&r.project===p.project))
  const evidence=stopped?.history?.at(-1)
  if(stopped&&p.id&&p.id===stopped.id&&p.workspace===stopped.workspace&&p.managerKey===stopped.managerKey&&
     stopped.verified===true&&stopped.status==='停用'&&evidence?.status==='停用'&&evidence.proof&&evidence.proof===stopped.proof&&
     evidence.id===p.id&&evidence.workspace===p.workspace&&evidence.actor===stopped.managerId&&
     rows.some(m=>m.key===p.managerKey&&m.id===evidence.actor&&m.workspace===stopped.managerWorkspace)&&
     evidence.scope===JSON.stringify([stopped.generation,stopped.managerId,stopped.managerKey,stopped.managerWorkspace,stopped.projectId,stopped.workspace,stopped.id,stopped.key,stopped.name,stopped.pair])&&
     locations(ctx,[stopped]).has(stopped)){confirmed.push(p);continue}
  if(!p.id&&historical.has(p.key))continue
  missing.push(p.project+' '+p.key)
 }
 if(missing.length)throw Error('开发质检名册缩减或身份变化，保留原索引 '+missing.join('、'))
 return confirmed
}
// 停用证明只解释配对缺口。停用者始终不进入在用名册。
export function stoppedPair(ctx,r,rows,confirmed=crossCheck(ctx,rows)){
 if(!r.pair||rows.some(x=>x.address===r.pair||x.name===r.name&&projects.includes(x.project)&&x.project!==r.project))return false
 const peer=one((get(ctx,table,null)?.rows||[]).filter(x=>x.address===r.pair))
 return !!peer&&peer.active===false&&peer.address==='orca_session_id:'+peer.id&&peer.pair===r.address&&
  peer.name===r.name&&projects.includes(peer.project)&&peer.project!==r.project&&peer.workspace!==r.workspace&&
  peer.key!==r.key&&peer.id!==r.id&&confirmed.some(p=>p.key===peer.key&&p.id===peer.id&&p.project===peer.project)
}
export function protectDevelopment(ctx){
 const cfg=get(ctx,'global/session-groups.json',null)?.groups?.find(g=>g.id==='development')
 if(!cfg){
  if(get(ctx,witness,null))throw Error('开发质检组登记缺失，保留原索引')
  return
 }
 const rows=expectedDevelopment(ctx)
 if(!verifyDevelopmentRoot(ctx,rows))return
 const skipped=retiredSessions(ctx)
 for(const p of get(ctx,'global/managed-sessions.json',{entries:[]}).missing||[])skipped.set(p.key,true)
 const stopped=crossCheck(ctx,rows)
 const formal=developmentMembers(ctx,skipped)
 for(const r of rows){
  const lead=r.project==='综合'
  const ok=lead?formal.leads.has(r.key)&&(r.name==='开发'?r.key===cfg.owner:cfg.members.includes(r.key)):
   formal.get(r.key)?.manager===r.managerKey&&formal.leads.has(r.managerKey)
  if(!ok)throw Error('直属身份待核，保留原索引 '+r.key)
  if(!lead&&r.pair&&!one(rows.filter(x=>projects.includes(x.project)&&x.project!==r.project&&x.name===r.name&&x.address===r.pair&&x.pair===r.address))&&!stoppedPair(ctx,r,rows,stopped))throw Error('专项配对缺失，保留原索引 '+r.key)
 }
 for(const project of projects)if(!one(rows.filter(r=>r.project==='综合'&&r.name===project)))throw Error('主管缺失或重复，保留原索引')
 return {schema:1,fromTable:!!get(ctx,table,null),stopped,members:rows.map(({project,key,id,workspace,managerKey,generation})=>({project,key,id,workspace,managerKey,generation}))}
}
export function withWitnessWriter(ctx,fn){
 // 首次创建尚无文件可持有只读句柄，与派单事务双向互斥。
 const lock=target(ctx,table+'.witness.lock')
 fs.mkdirSync(path.dirname(lock),{recursive:true})
 fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
 try{
  if(fs.existsSync(target(ctx,table+'.lock'))||fs.existsSync(target(ctx,table+'.pending')))throw Error('派单事务待恢复')
  return fn()
 }finally{fs.unlinkSync(lock)}
}
export function recordDevelopment(ctx,previous){
 if(!previous)return
 withWitnessWriter(ctx,()=>{
  const next=protectDevelopment(ctx)
  if(JSON.stringify(previous)!==JSON.stringify(next))throw Error('刷新期间名册变化')
  set(ctx,witness,next)
 })
}
