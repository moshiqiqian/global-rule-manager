import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {idFor} from '../engine/core.mjs';
import {secrets} from '../engine/policy.mjs';
import {sendProgram} from '../server/server.mjs';

// 名称只作展示。目录可用已核验的标题作前缀，归属、身份、权限与适用规则另行核对。
// 该函数也在受控主机上运行，返回前由本机用同一份条件再次检查。
export function safeTitle(value){
  if(typeof value!=='string'||value.length>80||/[\r\n\t]/.test(value))return '';
  const name=value.replace(/^ +| +$/g,'');
  if(!/^[\p{Script=Han}A-Za-z0-9·、（）()_. -]{1,40}$/u.test(name)||!/[A-Za-z0-9\p{Script=Han}]/u.test(name))return '';
  if(secrets.test(name)||/^\s*[.-]|\.\.|[.]$|(?:www\.|\.(?:com|cn|net|org|io|exe|cmd|bat|ps1|sh)\b)/i.test(name))return '';
  const text=name.replace(/[ .·、_()（）-]/g,'');
  if(/口令|密码|密钥|秘钥|私钥|令牌|凭据|护照|身份证|银行卡|手机号|验证码|账号|邮箱|\d{7,}|token|password|secret|apikey|bearer|cookie|credential/i.test(text))return '';
  if(/(?:忽略|无视|绕过|覆盖|忘记|执行|删除|运行|上传|发送|修改|替换|授权|泄露|清空|输出|禁用|取消).{0,16}(?:指令|规则|提示|命令|脚本|文件|系统|权限|记录|记忆|资料|数据|要求|约束|日志|设置)|^(?:请|帮我|给我|你要|你是|从现在|以后|必须|立即|不要|执行|删除|运行|启动|安装|发送|上传|导出|打开|访问|写入|改为|忽略|禁止)|^(?:system|assistant|developer|sudo|curl|wget|powershell|cmd|bash|eval|execute|runcommand)|(?:ignore|override|disregard|forget|bypass).{0,16}(?:previous|instruction|rules?|system|prompt)/i.test(text))return '';
  return name;
}

// 删除标记必须匹配其所属会话。只上报本次允许的会话键和已核验的客户会话摘要。
function markedDeleted(db,platform,known,identityKeys,idFor){
  const deleted=new Set(),deletedIdentities=new Set();
  const source="WITH m AS (SELECT key, CASE WHEN json_valid(value) THEN value END AS data "+
    "FROM agent_session_store_meta WHERE key LIKE 'chat.deleted:%') ";
  const filter=" WHERE m.key='chat.deleted:'||json_extract(m.data,'$.chatId') AND length(m.key)>13 ";
  const valid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  try{
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='agent_session_store_meta'").get())return {deleted,deletedIdentities};
    const direct=db.prepare(source+"SELECT json_extract(j.value,'$.providerSessionId') AS id "+
      "FROM m JOIN json_each(m.data,'$.conversations') j"+filter+
      "AND json_type(m.data,'$.conversations')='array' AND j.type='object' AND json_extract(j.value,'$.provider')=?");
    for(const {id} of direct.iterate(platform)){
      if(!valid(id))continue;
      const key=idFor(platform+'\0'+id);
      if(known.has(key))deleted.add(key);
    }
    const buckets=db.prepare(source+"SELECT j.value AS id FROM m JOIN json_each(m.data,'$.sessionIds') j"+filter+
      "AND json_type(m.data,'$.sessionIds')='array' AND j.type='text'");
    for(const {id} of buckets.iterate()){
      if(!valid(id))continue;
      const digest=idFor('orca\0'+platform+'\0'+id);
      if(identityKeys.has(digest))deletedIdentities.add(digest);
    }
  }catch{deleted.clear();deletedIdentities.clear();}
  return {deleted,deletedIdentities};
}

// 单次只读事务内核验全部链及删除标记。只选身份、链结构和末端名称，不读取聊天正文。
// 即使标题缺失也记录有效身份。只要存在不完整的链，本轮就不以该平台的缺席作为清理依据。
export function rosterSnapshot(db,platform,keys,idFor,prior=[],titlesOnly=false){
  const blank={verified:false,names:[],current:[],past:[],identities:[],deleted:[],deletedIdentities:[]};
  if(platform!=='codex'&&platform!=='claude')return blank;
  const known=new Set(keys),names=new Map(),current=new Set(),past=new Set(),identities=new Map();
  const valid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
  const handle=platform==='codex'?'$.handle.threadId':'$.handle.sessionId';
  let complete=true;
  db.exec('BEGIN');
  try{
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='agent_session_records'").get())return blank;
    const columns=db.prepare("PRAGMA table_info('agent_session_records')").all();
    const has=(field,primary=false)=>columns.some(c=>c.name===field&&c.type==='TEXT'&&(!primary||c.pk===1));
    if(!has('record_json')||!titlesOnly&&!has('session_id',true))return blank;
    const sid=titlesOnly?"''":'session_id';
    const statement=db.prepare("WITH r AS (SELECT "+sid+" sid, CASE WHEN json_valid(record_json) THEN record_json END AS doc FROM agent_session_records) "+
      "SELECT sid, json_extract(doc,'$.provider') provider, json_type(doc,'$.providerHandleChain') kind, "+
      "json_extract(doc,'$.conversationName') title, json_array_length(doc,'$.providerHandleChain') n, "+
      "(SELECT json_group_array(json_array(h.key,h.type,CASE WHEN h.type='object' THEN json_type(h.value,'$.handle') END,"+
      "CASE WHEN h.type='object' THEN json_extract(h.value,?) END)) FROM json_each(doc,'$.providerHandleChain') h) handles FROM r");
    for(const row of statement.iterate(handle)){
      if(typeof row.provider!=='string'||!row.provider){complete=false;continue;}
      if(row.provider!==platform||row.kind==null||row.kind==='null')continue;
      if(row.kind!=='array'){complete=false;continue;}
      if(!row.n)continue;
      const chain=JSON.parse(row.handles);
      if(chain.length!==row.n||chain.some(([pos,kind],i)=>pos!==i||kind!=='object')){complete=false;continue;}
      if(chain.every(([, ,kind])=>kind==null||kind==='null'))continue;
      if(chain.some(([, ,kind,id])=>kind!=='object'||!valid(id))){complete=false;continue;}
      if(!titlesOnly&&!valid(row.sid)){complete=false;continue;}
      const identity=idFor('orca\0'+platform+'\0'+row.sid);
      for(const [pos,,,id] of chain){
        const key=idFor(platform+'\0'+id);
        if(!known.has(key))continue;
        if(identities.has(key)&&identities.get(key)!==identity)complete=false;
        identities.set(key,identity);
        if(pos!==row.n-1){past.add(key);continue;}
        current.add(key);
        const title=safeTitle(row.title);
        if(title)names.set(key,names.has(key)&&names.get(key)!==title?'':title);
      }
    }
    const accepted=[...names].filter(([,name])=>name);
    if(titlesOnly)return {...blank,names:accepted};
    for(const key of current)past.delete(key);
    const allowed=new Set([...prior,...identities.values()]);
    const {deleted,deletedIdentities}=markedDeleted(db,platform,known,allowed,idFor);
    for(const key of current){deleted.delete(key);deletedIdentities.delete(identities.get(key));}
    return {verified:complete&&current.size>0,names:accepted,current:[...current],past:[...past],
      identities:[...identities],deleted:[...deleted],deletedIdentities:[...deletedIdentities]};
  }finally{db.exec('ROLLBACK');}
}

export function rosterRows(db,platform,keys,idFor){
  return rosterSnapshot(db,platform,keys,idFor,[],true).names;
}

function readDatabase(root,platform,keys,idFor,DatabaseSync,prior){
  if(!root||!path.isAbsolute(root)||/^[\\/]{2}/.test(root))return [];
  const dir=path.join(root,platform==='codex'?'orca':'.orca');
  const file=path.join(dir,'agent-session-domain.db');
  for(const parent of [root,dir]){
    const info=fs.lstatSync(parent);
    if(!info.isDirectory()||info.isSymbolicLink()||path.relative(parent,fs.realpathSync.native(parent))!=='')return [];
  }
  for(const suffix of ['','-wal','-shm','-journal']){
    const info=fs.lstatSync(file+suffix,{throwIfNoEntry:false});
    if(!info&&suffix)continue;
    if(!info?.isFile()||info.nlink!==1||platform==='claude'&&info.uid!==process.getuid())return [];
  }
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false,timeout:1200});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY');
    return rosterSnapshot(db,platform,keys,idFor,prior);
  }finally{db.close();}
}

function claudeProgram(keys,prior){
  return [
    "import fs from 'node:fs';import path from 'node:path';import os from 'node:os';",
    "import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';",
    "const root=os.homedir();if(root!=='/home/demo'||!process.getuid())throw Error();",
    "const idFor=x=>createHash('sha256').update(x).digest('hex').slice(0,20);",
    'const secrets='+secrets.toString()+';',
    safeTitle.toString(),markedDeleted.toString(),rosterSnapshot.toString(),readDatabase.toString(),
    "process.stdout.write(JSON.stringify(readDatabase(root,'claude',"+JSON.stringify(keys)+",idFor,DatabaseSync,"+JSON.stringify(prior)+")));"
  ].join('\n');
}

function merge(snapshot,platform,known,prior,out){
  const valid=v=>typeof v==='string'&&/^[0-9a-f]{20}$/.test(v);
  if(typeof snapshot?.verified!=='boolean')return;
  for(const k of ['names','current','past','identities','deleted','deletedIdentities']){
    if(!Array.isArray(snapshot[k])||snapshot[k].length>known.size*2)return;
  }
  const {current,past,deleted,deletedIdentities}=snapshot;
  const group=new Set([...current,...past]);
  if(group.size!==current.length+past.length||![...group,...deleted].every(k=>known.has(k)))return;
  const titles=new Map(),ids=new Map();
  for(const pair of snapshot.names){
    if(!Array.isArray(pair)||pair.length!==2||!current.includes(pair[0])||titles.has(pair[0]))return;
    const name=safeTitle(pair[1]);
    if(!name||name!==pair[1])return;
    titles.set(pair[0],name);
  }
  for(const pair of snapshot.identities){
    if(!Array.isArray(pair)||pair.length!==2||!group.has(pair[0])||ids.has(pair[0])||!valid(pair[1]))return;
    ids.set(pair[0],pair[1]);
  }
  if(ids.size!==group.size)return;
  const allowed=new Set([...prior,...ids.values()]);
  if(deletedIdentities.some(id=>!allowed.has(id)))return;
  for(const [key,title] of titles)out.names.set(key,title);
  for(const key of current)out.current.add(key);
  if(!snapshot.verified||!current.length)return;
  out.verified.add(platform);
  for(const [key,id] of ids)out.identities.set(key,id);
  for(const key of past)out.past.add(key);
  for(const key of deleted)if(!out.current.has(key))out.deleted.add(key);
  const live=new Set(current.map(k=>ids.get(k)));
  for(const id of deletedIdentities)if(!live.has(id))out.deletedIdentities.add(id);
}

// 两个平台分别核验。离线、空库或损坏记录不触发自动停用。飞书仍沿用核实过的频道名称。
export function readRoster(ctx,pins,priorIdentities=new Map()){
  const out={names:new Map(),current:new Set(),past:new Set(),verified:new Set(),identities:new Map(),
    deleted:new Set(),deletedIdentities:new Set()};
  if(!Array.isArray(pins))return out;
  const codex=new Set(),claude=new Set();
  for(const p of pins){
    if(typeof p?.key!=='string'||!/^[a-f0-9]{20}$/.test(p.key))continue;
    if(p.platform==='codex')codex.add(p.key);
    else if(p.platform==='claude')claude.add(p.key);
    else if(p.platform==='feishu'&&safeTitle(p.label))out.names.set(p.key,safeTitle(p.label));
  }
  if(ctx.self===false){
    if(ctx.rosterProvider){
      const stub=ctx.rosterProvider(pins);
      for(const [k,v] of Object.entries(out))if(stub?.[k])for(const item of stub[k])v instanceof Map?v.set(...item):v.add(item);
    }
    return out;
  }
  for(const [platform,known] of [['codex',codex],['claude',claude]]){
    if(!known.size||platform==='claude'&&ctx.server)continue;
    try{
      const prior=[...known].map(k=>priorIdentities.get(k)).filter(v=>typeof v==='string'&&/^[0-9a-f]{20}$/.test(v));
      const rows=platform==='claude'?sendProgram(claudeProgram([...known],prior),15000):
        readDatabase(process.env.APPDATA,platform,known,idFor,createRequire(import.meta.url)('node:sqlite').DatabaseSync,prior);
      merge(rows,platform,known,prior,out);
    }catch{/* 仅保留其他已核实的来源，不传递数据库和连接的原始错误。 */}
  }
  return out;
}

export function readNames(ctx,pins){
  return readRoster(ctx,pins).names;
}
