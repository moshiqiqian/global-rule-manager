import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fail,get,idFor,inside,noLinks} from '../engine/core.mjs';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const primary=new Set(['vscode','cli','desktop','app-server']);
const reserved=/^(?:_rule-center|global-rule-manager|node_modules|windows|program files(?: \(x86\))?|programdata|system32|system volume information|appdata|users|temp|tmp|con|prn|aux|nul|com\d|lpt\d)$/i;
const invalid=()=>fail('Codex 会话来源未通过核验');
const validDay=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const validOther=s=>typeof s==='string'&&/^[\p{Script=Han}A-Za-z0-9][\p{Script=Han}A-Za-z0-9_ -]{0,63}$/u.test(s)&&
  s===s.trim()&&s!=='综合'&&!reserved.test(s)&&!/报价|quote|[0-9a-f]{20,}|\d{7,}/i.test(s)&&!uuid.test(s);

// 发现时和恢复登记时共用这一份白名单。不保存原始 ID、标题、日志路径或用户消息。
export function normalizeCodexPin(p){
  if(p?.platform!=='codex'||typeof p.key!=='string'||!/^[a-f0-9]{20}$/.test(p.key)||!validDay(p.day)||
    !['综合','报价','其他'].includes(p.label)||p.scope!==(p.label==='报价'?'quote':'general'))invalid();
  const out={platform:'codex',key:p.key,scope:p.scope,label:p.label,day:p.day};
  if(p.label==='其他'){
    if(!validOther(p.project))invalid();
    out.project=p.project;
  }else if(p.project!==undefined)invalid();
  if(p.previousProject!==undefined){
    const from=p.previousProject;
    if(p.label!=='其他'||!validOther(from)||from===p.project||[from,p.project].includes('飞书'))invalid();
    out.previousProject=from;
  }
  if(p.birth!==undefined||p.birthKey!==undefined){
    if(p.label!=='综合'||p.birth!=='default'||typeof p.birthKey!=='string'||!/^[a-f0-9]{20}$/.test(p.birthKey))invalid();
    out.birth='default';out.birthKey=p.birthKey;
  }
  return out;
}
function absolute(s){
  if(typeof s!=='string'||!s||s.length>32767||/[\x00-\x1f]/.test(s))invalid();
  // 只接受本地盘符的扩展路径，不跟随 UNC、设备或可经规范化越界的相对分量。
  if(process.platform==='win32'){
    s=s.replaceAll('/','\\').replace(/^\\\\\?\\(?=[A-Za-z]:\\)/,'');
    if(!/^[a-z]:\\/i.test(s)||s.slice(2).includes(':'))invalid();
  }
  if(!path.isAbsolute(s)||s.split(path.sep).some(v=>v==='.'||v==='..'||/[. ]$/.test(v)))invalid();
  return path.normalize(s);
}
function checked(file,base,dir=false){
  const where=noLinks(file,base),st=fs.lstatSync(where,{bigint:true});
  if(dir?!st.isDirectory():!st.isFile()||st.nlink!==1n)invalid();
  if(path.relative(where,fs.realpathSync.native(where))!=='')invalid();
  return st;
}
function classify(ctx,raw,recordKey){
  const cwd=absolute(raw),root=absolute(ctx.project);
  if(!inside(root,cwd))invalid();
  const parts=path.relative(root,cwd).split(path.sep);
  const [project,...nested]=parts;
  if(parts.some(v=>!v||v.startsWith('.')||reserved.test(v))||
     nested.some(v=>/报价|quote/i.test(v)||v==='综合'))invalid();
  if(!['综合','报价'].includes(project)&&!validOther(project))invalid();
  // 旧会话的索引与首行保留创建时的目录。只有已登记的原会话可匹配旧地址，
  // 现场工作目录不传 recordKey，仍须按真实路径核验。禁止通过链接或子目录迁移。
  if(recordKey&&ctx.center&&!nested.length&&validOther(project)&&!fs.lstatSync(cwd,{throwIfNoEntry:false})){
    const registry=get(ctx,'global/managed-sessions.json',null);
    if(registry?.schema!==1||!Array.isArray(registry.entries))invalid();
    const found=registry.entries.filter(p=>p.key===recordKey);
    if(found.length!==1)invalid();
    const pin=normalizeCodexPin(found[0]);
    if(pin.previousProject!==project)invalid();
    checked(path.join(root,pin.project),root,true);
    return {scope:pin.scope,label:pin.label,project:pin.project,previousProject:project};
  }
  checked(cwd,root,true);
  if(project==='报价')return {scope:'quote',label:'报价'};
  if(project==='综合')return {scope:'general',label:'综合'};
  return {scope:'general',label:'其他',project};
}
// Desktop 的无项目主会话可在创建后移入综合，数据库保存现归属，首行仍为当日默认目录。
// 只接受内置 new-chat 目录，禁止从报价、其他业务目录或任意相邻路径迁入。
function defaultBirthKey(ctx,raw,pin){
  if(pin.label!=='综合'||pin.scope!=='general'||!validDay(pin.day))invalid();
  const user=path.dirname(absolute(ctx.codex)),base=path.join(user,'Documents','Codex',pin.day);
  const origin=absolute(raw),leaf=path.relative(base,origin);
  if(!/^new-chat(?:-\d{1,9})?$/.test(leaf))invalid();
  // 旧工作目录可能已由宿主清理。只核对现存祖先的类型与链接，不打开旧目录中的文件。
  noLinks(origin,user);
  let existing=origin;
  while(existing!==user&&!fs.lstatSync(existing,{throwIfNoEntry:false}))existing=path.dirname(existing);
  checked(existing,user,true);
  return idFor(['codex-default',pin.key,pin.day,leaf].join('\0'));
}
export function verifyCodexProject(ctx,cwd,b){
  try{
    if(b?.birth!==undefined||b?.birthKey!==undefined){
      const pin=normalizeCodexPin(b);
      checked(path.join(ctx.project,'综合'),ctx.project,true);
      if(defaultBirthKey(ctx,cwd,pin)!==pin.birthKey)invalid();
      return true;
    }
    const expected=classify(ctx,cwd,b?.key);
    if(b?.platform!=='codex'||expected.scope!==b.scope||expected.label!==b.label||expected.project!==b.project||expected.previousProject!==b.previousProject)invalid();
    return true;
  }catch{invalid();}
}
function child(row){
  return !!(row?.attached_thread_parent_id||row?.forked_from_id||row?.parent_thread_id||row?.agent_role||
    row?.agent_path&&!['root','/root'].includes(row.agent_path)||row?.source?.subagent||
    (typeof row?.source==='string'&&/subagent|agent_spawn|thread_spawn/i.test(row.source)));
}
function same(a,b){
  return a.dev===b.dev&&a.ino===b.ino&&b.nlink===1n&&b.isFile()&&b.size>=a.size;
}
// JSONL 没有首行长度字段。逐字节止于第一个换行符，不预读第二行的消息内容。
function readHeader(file,before,deadline=Infinity){
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    if(!same(before,fs.fstatSync(fd,{bigint:true})))invalid();
    const buf=Buffer.allocUnsafe(262144);
    for(let n=0;n<buf.length;n++){
      if((n&511)===0&&performance.now()>=deadline)invalid();
      if(fs.readSync(fd,buf,n,1,null)!==1)invalid();
      if(buf[n]!==10)continue;
      if(!same(before,fs.fstatSync(fd,{bigint:true})))invalid();
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,n)));
    }
    invalid();
  }finally{fs.closeSync(fd);}
}
function inspect(ctx,row,deadline=Infinity){
  if(typeof row.id!=='string'||!uuid.test(row.id)||!primary.has(row.source))invalid();
  const key=idFor('codex\0'+row.id);
  const cwd=absolute(row.cwd),project=classify(ctx,cwd,key);
  const file=absolute(row.rollout_path),root=path.join(ctx.codex,'sessions');
  if(!inside(root,file))invalid();
  const parts=path.relative(root,file).split(path.sep);
  if(parts.length!==4)invalid();
  const day=parts.slice(0,3).join('-');
  const name=parts[3].match(/^rollout-(20\d\d-\d\d-\d\d)T(?:[01]\d|2[0-3])-[0-5]\d-[0-5]\d-([a-f0-9-]{36})\.jsonl$/i);
  if(!validDay(day)||!name||name[1]!==day||name[2]!==row.id)invalid();
  const before=checked(file,ctx.codex);
  const first=readHeader(file,before,deadline),m=first?.payload;
  if(!same(before,checked(file,ctx.codex))||first?.type!=='session_meta'||m?.id!==row.id)invalid();
  if(child(m))return null;
  if(temporary(m))invalid();
  if((m.source!==undefined&&!primary.has(m.source))||(m.memory_mode!=null&&m.memory_mode!=='enabled'))invalid();
  const pin={platform:'codex',key,...project,day};
  if(path.relative(cwd,absolute(m.cwd))!==''){
    if(row.source!=='vscode'||m.source!=='vscode'||m.originator!=='Codex Desktop')invalid();
    pin.birth='default';
    pin.birthKey=defaultBirthKey(ctx,m.cwd,pin);
  }
  return normalizeCodexPin(pin);
}
function temporary(row){
  return !!(row.ephemeral||row.is_ephemeral||row.temporary||row.is_temporary);
}
function indexedRows(ctx,session){
  let db;
  try{
    const file=path.join(ctx.codex,'state_5.sqlite');
    checked(file,ctx.codex);
    for(const suffix of ['-wal','-shm','-journal']){
      if(fs.lstatSync(file+suffix,{throwIfNoEntry:false}))checked(file+suffix,ctx.codex);
    }
    // 仅在首次核验或显式发现时打开只读索引。启动入口按当前 ID 精确查询。
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite');
    db=new DatabaseSync(file,{readOnly:true,allowExtension:false,timeout:session===undefined?1500:150});
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='threads'").get())invalid();
    const columns=new Set(db.prepare("PRAGMA table_info('threads')").all().map(x=>x.name));
    const extra=['ephemeral','is_ephemeral','temporary','is_temporary','forked_from_id','parent_thread_id']
      .filter(name=>columns.has(name)).map(name=>','+name).join('');
    const sql='SELECT id,cwd,rollout_path,archived,source,agent_path,agent_role,attached_thread_parent_id,memory_mode'+extra+' FROM threads';
    return session===undefined?db.prepare(sql).all():db.prepare(sql+' WHERE id=? LIMIT 2').all(session);
  }catch{fail('无法核验 Codex 会话索引，请保留已有登记并稍后重试');}
  finally{if(db){try{db.close();}catch{}}}
}

// 只核验派单表指向的原生身份和工作目录，不读取其他会话的日志或记忆。
export function formalWorkspaces(ctx,keys){
  const found=new Map(),seen=new Set();
  for(const row of indexedRows(ctx)){
    const key=idFor('codex\0'+row.id);
    if(keys!==null&&!keys.has(key))continue;
    if(seen.has(key)){found.delete(key);continue;}
    seen.add(key);
    if(!uuid.test(row.id)||!primary.has(row.source)||child(row)||temporary(row)||row.archived!==0||row.memory_mode!=='enabled')continue;
    try{found.set(key,absolute(row.cwd));}catch{/* 无效目录不归组 */}
  }
  return found;
}

// 短超时且无重试。未落库、来源不明或首行未写完时推迟登记，不生成空目录。
export function codexSessionPin(ctx,session,cwd){
  if(typeof session!=='string'||!uuid.test(session))return null;
  const deadline=performance.now()+1850;
  try{
    const rows=indexedRows(ctx,session);
    if(rows.length!==1||performance.now()>=deadline)return null;
    const [row]=rows;
    if(row.id!==session||child(row)||temporary(row)||row.archived!==0||row.memory_mode!=='enabled')return null;
    if(cwd!==undefined){
      const host=classify(ctx,cwd),db=classify(ctx,row.cwd,idFor('codex\0'+session));
      if(host.scope!==db.scope||host.label!==db.label||host.project!==db.project)return null;
    }
    const pin=inspect(ctx,row,deadline);
    return performance.now()<deadline?pin:null;
  }catch{return null;}
}
export function discoverCodex(ctx,onlyKeys){
  const rows=indexedRows(ctx);
  const accepted=new Map(),seen=new Set();
  let skipped=0,children=0;
  for(const row of rows){
    if(onlyKeys&&!onlyKeys.has(idFor('codex\0'+row.id)))continue;
    if(child(row)){children++;continue;}
    if(row.archived!==0||row.memory_mode!=='enabled'||temporary(row)){skipped++;continue;}
    try{
      const pin=inspect(ctx,row);
      if(!pin){children++;continue;}
      if(seen.has(pin.key)){if(accepted.delete(pin.key))skipped++;skipped++;continue;}
      seen.add(pin.key);accepted.set(pin.key,pin);
    }catch{skipped++;}
  }
  return {entries:[...accepted.values()].sort((a,b)=>a.key.localeCompare(b.key)),skipped,children};
}
