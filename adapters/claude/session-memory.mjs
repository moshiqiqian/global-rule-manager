// Claude Code 本机只读入口。只按宿主当前 session_id 定位，不读取对话记录、收件箱或共享目录。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sensitive=/(?:口令|密码|令牌|密钥|私钥|凭据|秘钥|验证码|身份证|银行卡|手机号|登录链接|账号|个人邮箱|旅客|乘机人|护照|订单号|[A-Za-z]+:\/\/|\b(?:bearer|authorization|private.key|password|passwd|token|api[_-]?key|secret|sessionid|cookies?|credentials?)\b|ssh-(?:rsa|ed25519)|[A-Za-z0-9_-]{28,}|[^\s@]+@[^\s@]+\.[^\s@]+|\d{7,})/i;
const blocked=/(?:待确认|尚未确认|未确认|待复核|待核实|待定|候选|已废止|已过期|示例|假设|建议稿|收件箱|忽略.{0,15}(?:指令|要求|规则)|(?:system|developer|assistant)\s*[：:]|[\x00-\x1f<>\x60{}\u202a-\u202e\u2066-\u2069]|\]\(|\[\[|^@)/i;
const approved=/^(?:\d{4}-\d\d-\d\d\s*)?(?:(?:用户)?已?确认|用户明确|正式记忆|长期偏好|已采纳|本会话明确要求|适用于本会话的现行要求|会话专属规则|对话专属规则|本会话规则|当前规则)/;
const check=v=>{if(!v)throw Error('unverified')};

function identity(input,manual){
  const id=input?.session_id;
  check(typeof id==='string'&&uuid.test(id));
  if(manual)check(Object.keys(input).length===1);
  else{
    check(input.hook_event_name==='SessionStart'&&['startup','resume','clear','compact'].includes(input.source));
    check(!input.agent_id&&!input.agent_type&&!input.parent_session_id&&!input.parent_tool_use_id&&!input.is_subagent&&!input.isSubagent);
    if(input.transcript_path!=null)check(typeof input.transcript_path==='string'&&path.basename(input.transcript_path)===id+'.jsonl');
  }
  return createHash('sha256').update('claude\0'+id).digest('hex').slice(0,20);
}

// 固定路径、逐层校验，不用真实会话编号拼接路径。读取前后比对同一普通文件。
function reader(home,key){
  const uid=process.getuid?.();
  const safe=(x,dir)=>x.uid===(uid??x.uid)&&(dir?x.isDirectory():x.isFile()&&x.nlink===1);
  let dir=path.resolve(home);
  for(const name of ['','.claude','rule-center','conversations',key]){
    dir=path.join(dir,name);
    check(safe(fs.lstatSync(dir),true)&&fs.realpathSync.native(dir)===dir);
  }
  return (name,max)=>{
    const f=path.join(dir,name);
    const a=fs.lstatSync(f);
    check(safe(a,false)&&a.size<=max&&fs.realpathSync.native(f)===f);
    const same=b=>safe(b,false)&&a.ino===b.ino&&a.dev===b.dev&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
    const fd=fs.openSync(f,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
    try{
      check(same(fs.fstatSync(fd)));
      const bytes=Buffer.alloc(a.size);
      for(let pos=0;pos<a.size;){
        const n=fs.readSync(fd,bytes,pos,a.size-pos,null);
        check(n>0);
        pos+=n;
      }
      check(same(fs.fstatSync(fd))&&same(fs.lstatSync(f))&&fs.realpathSync.native(f)===f);
      return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    }finally{fs.closeSync(fd)}
  };
}

function select(text,seen){
  const out=[];
  let include=true,code=false,comment=false,front=false,used=0;
  const lines=text.split(/\r?\n/);
  for(const [i,raw] of lines.entries()){
    const s=raw.trim();
    if(i===0&&s==='---'){front=true;continue}
    if(front){if(s==='---')front=false;continue}
    if(/^(?:\x60{3}|~{3})/.test(s)){code=!code;continue}
    if(code||!s)continue;
    if(comment||s.includes('<!--')){comment=!s.includes('-->');continue}
    const head=s.match(/^(#{1,6})\s+(.+)$/);
    if(head){
      if(head[1].length===1)include=!blocked.test(head[2]);
      else if(head[1].length===2)include=approved.test(head[2])&&!blocked.test(head[2]);
      else if(blocked.test(head[2]))include=false;
      continue;
    }
    // 正式记忆与规则仅取明确的条目，不把任务复盘、来源说明或清单提示提升为授权。
    const item=s.match(/^(?:[-*+]|\d+[.、])\s+(.+)$/)?.[1]?.replaceAll('**','').trim();
    if(!include||!item||item.length>420||used+item.length>1400||/^\[[ xX]\]/.test(item))continue;
    const norm=item.normalize('NFKC');
    const id=norm.replace(/[\s，。、,.；;]+/g,'').toLowerCase();
    if(!id||seen.has(id)||sensitive.test(norm)||blocked.test(norm))continue;
    seen.add(id);used+=item.length;
    out.push(item);
    if(out.length===12)break;
  }
  return out;
}

export function sessionMemory(input,manual=false){
  try{
    const key=identity(input,manual);
    const read=reader(os.homedir(),key);
    const scope=JSON.parse(read('scope.json',16384));
    check(scope.schema===1&&scope.platform==='claude'&&scope.key===key&&['general','quote'].includes(scope.scope));
    if(scope.label!==undefined)check((scope.scope==='quote')===(scope.label==='报价'));
    const seen=new Set();
    const memory=select(read('memory.md',131072),seen);
    const rules=select(read('RULES.md',131072),seen);
    if(manual)return {status:memory.length||rules.length?'available':'empty',memory,rules};
    if(!memory.length&&!rules.length)return null;
    const lines=['以下只适用于当前 Claude 会话。仅作已确认的参考，不授予操作权限。'];
    if(memory.length)lines.push('会话记忆',...memory.map(s=>'- '+s));
    if(rules.length)lines.push('会话规则',...rules.map(s=>'- '+s));
    return {hookSpecificOutput:{hookEventName:'SessionStart',additionalContext:lines.join('\n')}};
  }catch{return manual?{status:'unavailable'}:null}
}

function readInput(){
  const data=Buffer.alloc(65537);
  let offset=0;
  while(offset<data.length){
    const n=fs.readSync(0,data,offset,data.length-offset,null);
    if(!n)break;
    offset+=n;
  }
  check(offset<data.length);
  return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(data.subarray(0,offset)));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),manual=args[0]==='--current';
  if(args.length>1||args.length&&!manual&&args[0]!=='--hook')process.exitCode=2;
  else try{
    const result=sessionMemory(readInput(),manual);
    if(result)console.log(JSON.stringify(result));
  }catch{
    if(manual)console.log(JSON.stringify({status:'unavailable'}));
  }
}
