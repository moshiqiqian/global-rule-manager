import fs from 'node:fs';
import path from 'node:path';
import {hash,idFor,noLinks,fail} from '../engine/core.mjs';
import {verifyCodexProject} from '../sessions/codex-projects.mjs';
import {learnUserMessage,describeFact,evidenceKind,extractorVersion} from '../engine/experience.mjs';
import {walkRecords} from './record-stream.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const sourceID=(id,platform='codex')=>idFor(platform+'\0'+id);
const stamp=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('/');
const parseISO=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
const keyPattern=/^[a-f0-9]{20}$/;
export function activeDay(thread,b){
  if(!uuid.test(thread)||sourceID(thread)!==b.key)return null;
  const ms=thread[14]==='7'?parseInt(thread.replaceAll('-','').slice(0,12),16):Date.parse(b.createdAt);
  if(!Number.isFinite(ms)||ms<1577808000000||ms>4102444800000)return null;
  return new Date(ms).toISOString().slice(0,10);
}
function locate(ctx,b,date,registered,allowWaiting){
  if(!datePattern.test(date)||!Number.isFinite(Date.parse(date))||!keyPattern.test(b.key))fail('对话登记无效');
  const root=noLinks(path.join(ctx.codex,'sessions'),ctx.codex);
  if(!fs.lstatSync(root).isDirectory())fail('会话根目录不可用');
  const found=[];
  for(const n of registered?[0]:[0,1,-1]){
    const day=new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
    const dir=noLinks(path.join(root,...day.split('-')),ctx.codex);
    if(!fs.lstatSync(dir,{throwIfNoEntry:false}))continue;
    for(const f of fs.readdirSync(dir,{withFileTypes:true})){
      const m=f.name.match(/^rollout-\d{4}-\d\d-\d\dT[\d-]+-([0-9a-f-]{36})\.jsonl$/i);
      if(!m||!uuid.test(m[1])||sourceID(m[1])!==b.key)continue;
      if(f.isSymbolicLink()||!f.isFile())fail('拒绝对话路径跳转');
      found.push({file:noLinks(path.join(dir,f.name),ctx.codex),day});
    }
  }
  if(!found.length&&allowWaiting&&!registered)return null;
  if(found.length!==1)fail('未找到唯一的对话来源');
  return found[0];
}
function verifyHeader(raw,b,ctx){
  const e=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  const m=e?.payload;
  if(e.type!=='session_meta'||!uuid.test(m?.id)||sourceID(m.id)!==b.key||
    m.forked_from_id||m.parent_thread_id||m.source?.subagent||typeof m.cwd!=='string')fail('会话头信息异常');
  if(b.birth&&(m.source!=='vscode'||m.originator!=='Codex Desktop'))fail('迁移来源未核验');
  verifyCodexProject(ctx,m.cwd,b);
}
function readAt(fd,offset,length){
  const bytes=Buffer.alloc(length);let used=0;
  while(used<length){
    const n=fs.readSync(fd,bytes,used,length-used,offset+used);
    if(!n)fail('对话文件读取中断');
    used+=n;
  }
  return bytes;
}
function guard(fd,offset){
  const n=Math.min(offset,384);
  return hash(readAt(fd,offset-n,n));
}
function observe(item,row,state,quote){
  if(!row.length||row.length>131072||!row.includes('"user"')||!row.includes('"response_item"'))return;
  let e;
  try{e=JSON.parse(row.toString('utf8'));}catch{return;}
  const m=e?.payload;
  if(e?.type!=='response_item'||m?.role!=='user'||m.type!=='message'||!Array.isArray(m.content)||!parseISO(e.timestamp))return;
  state.userRecords++;
  if(!m.content.length||m.content.length>8||m.content.some(p=>p?.type!=='input_text'||typeof p.text!=='string')){
    state.filtered++;return;
  }
  const result=learnUserMessage(m.content.map(p=>p.text).join('\n'),{quote});
  if(result.reason!=='none')state.filtered++;
  if(result.needsReview&&!result.items.length){
    if(state.reviewLines.length<80)state.reviewLines.push(item);else state.limited=true;
  }
  for(const {fact,type} of result.items){
    if(!describeFact(fact)||!Object.hasOwn(evidenceKind,type))continue;
    const related=state.facts.filter(r=>r.fact===fact);
    if(related.length>=8)state.facts.splice(state.facts.indexOf(related[1]),1);
    if(state.facts.length>=600){state.limited=true;continue;}
    state.facts.push({fact,type,line:item,time:new Date(e.timestamp).toISOString()});
  }
}

// 只前进到完整 JSONL 记录的边界。大段工具输出在逐块读取时跳过，禁止读取原会话链接以外的文件。
export function readSessionLog(ctx,b,date,old=null,{maxBytes=16*1024*1024,deadline=Infinity,allowWaiting=false}={}){
  if(b.platform!=='codex'||!['综合','报价','其他'].includes(b.label)||(b.label==='其他'&&!b.project)||(b.label==='报价')!==(b.scope==='quote'))fail('对话不在登记范围');
  // 启动绑定可以早于第一条会话记录。只有尚未核验、非当前的普通自动绑定可等待。
  const source=locate(ctx,b,date,!!old,allowWaiting&&b.scope==='general');
  if(!source)return {state:null,unchanged:true,userRecords:0,bytes:0,complete:true,awaiting:true};
  const {file,day}=source;
  if(old?.extractor!==extractorVersion)old=null;
  const before=fs.lstatSync(file,{bigint:true});
  if(!before.isFile()||before.nlink!==1n||before.size>BigInt(Number.MAX_SAFE_INTEGER))fail('不支持的对话文件');
  const size=Number(before.size),sig=stamp(before),identity=[before.dev,before.ino].join('/');
  if(old&&old.schema===1&&old.key===b.key&&old.stamp===sig&&old.offset===size&&!old.dropping)
    return {state:old,bytes:0,userRecords:0,complete:true,unchanged:true};
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    if(stamp(fs.fstatSync(fd,{bigint:true}))!==sig)fail('对话文件发生变化');
    let start=readAt(fd,0,Math.min(size,32768)),headerEnd=start.indexOf(10);
    if(headerEnd<0&&size>32768){start=readAt(fd,0,Math.min(size,262144));headerEnd=start.indexOf(10);}
    if(headerEnd<0)fail('会话头信息不完整');
    const header=start.subarray(0,headerEnd);
    verifyHeader(header,b,ctx);
    const headerKey=hash(header);
    const reuse=old?.schema===1&&old.key===b.key&&old.identity===identity&&old.headerKey===headerKey&&
      Number.isSafeInteger(old.offset)&&old.offset>=headerEnd+1&&old.offset<=size&&old.tailKey===guard(fd,old.offset)&&
      (old.offset!==size||old.stamp===sig);
    const state=reuse?structuredClone(old):{schema:1,extractor:extractorVersion,key:b.key,day,identity,headerKey,offset:headerEnd+1,
      lines:1,userRecords:0,filtered:0,facts:[],reviewLines:[],dropping:false,limited:false};
    const count=state.userRecords;
    const block=walkRecords(fs,fd,state,size,Math.max(262144,maxBytes),deadline,(line,data)=>observe(line,data,state,b.scope==='quote'));
    const after=fs.fstatSync(fd,{bigint:true});
    if(after.dev!==before.dev||after.ino!==before.ino||after.nlink!==1n||after.size<before.size||
        (after.size===before.size&&stamp(after)!==sig))fail('原会话发生变化，稍后重试');
    state.tailKey=guard(fd,state.offset);state.stamp=sig;
    return {state,...block,userRecords:state.userRecords-count,unchanged:false};
  }finally{fs.closeSync(fd);}
}
