import {fail,get,json,set,withLock} from '../engine/core.mjs';
import {hostThread,requireManager,managerPolicy,dailyPermit} from '../catalog/access.mjs';
import {protectDevelopment} from './development.mjs';
import {discoverCodex,normalizeCodexPin} from './codex-projects.mjs';
import {discoverClaude,normalizeClaudePin} from '../server/hosted-projects.mjs';
import {discoverFeishuWorker,normalizeFeishuPin} from '../server/feishu-projects.mjs';
import {parseChannelMessage} from '../server/feishu-message.mjs';
import {walkRecords} from '../memory/record-stream.mjs';
import {normalizeRoster,pinnedSessions} from '../server/hosted-pins.mjs';
import {register,validateFolder} from '../connect-hosted.mjs';
import {serverConfig} from '../server/server-catalog.mjs';
import {retiredSessions,sessionTitle} from './session-identity.mjs';
import {sessions} from '../catalog/catalog.mjs';
import {forgetLocked,resumeCleanup} from './session-cleanup.mjs';
import {alignCodex,migrateChannels} from './session-layout.mjs';
import {readRoster} from './session-roster.mjs';
import {binding} from '../init-session.mjs';
import {sendProgram,liveRoster} from '../server/server.mjs';

import {isHostedCC} from '../claude/cc-location.mjs';
import {identity,operate} from '../claude/cc-store.mjs';
const registry='global/managed-sessions.json';
const clean=p=>p?.platform==='codex'?normalizeCodexPin(p):p?.platform==='claude'?normalizeClaudePin(p):normalizeFeishuPin(p);
const check=ok=>{if(!ok)fail('受管理会话的身份或范围未通过校验');};
export function managedEntries(ctx){
  const saved=get(ctx,registry,{schema:1,entries:[]});
  check(saved.schema===1&&Array.isArray(saved.entries));
  const keys=new Set(pinnedSessions(ctx).map(p=>p.key));
  return saved.entries.map(row=>{
    const pin=clean(row);
    check(!keys.has(pin.key));keys.add(pin.key);
    return pin;
  });
}
export function feishuProgram(pins,known){
  const rows=pins.map(p=>normalizeFeishuPin({...p,scope:'general'}));
  check(rows.length===2&&known.every(k=>typeof k==='string'&&/^[a-f0-9]{20}$/.test(k)));
  return [
    "import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';",
    "const root=os.homedir();if(root!=='/home/demo'||!process.getuid())throw Error();",
    "const hash=x=>createHash('sha256').update(x).digest('hex');",
    walkRecords.toString(),parseChannelMessage.toString(),discoverFeishuWorker.toString(),
    'const sources='+JSON.stringify(rows)+',known='+JSON.stringify(known)+';',
    'process.stdout.write(JSON.stringify(discoverFeishuWorker({fs,path,root,hash,walkRecords,parseChannelMessage},sources,Date.now()+10000,known)));'
  ].join('\n');
}
function discoverChannels(ctx,fixed,old){
  const pins=fixed.filter(p=>p.platform==='feishu');
  if(pins.length!==2)return {entries:[],skipped:0};
  const known=old.filter(p=>p.platform==='feishu').map(p=>p.key);
  if(!serverConfig(ctx))fail('飞书服务器不可用');
  const data=ctx.self===false?ctx.feishuTransport(pins,known):sendProgram(feishuProgram(pins,known),18000);
  check(Array.isArray(data?.entries)&&data.entries.length<=4096&&Number.isSafeInteger(data.skipped)&&data.skipped>=0);
  return {entries:data.entries.map(normalizeFeishuPin),skipped:data.skipped};
}
// 仅从可信索引发现主会话。同一 key 不重分配业务范围，不覆盖已有规则、正式记忆或进度。
export function refreshManaged(ctx,permit){
  const policy=managerPolicy(ctx);
  if(!(permit===dailyPermit&&policy?.daily&&!hostThread(ctx)))requireManager(ctx);
  check(get(ctx,'global/dialogue.json',null)?.enabled===true);
  return withLock(ctx,'maintenance',()=>{
    protectDevelopment(ctx);
    migrateChannels(ctx);
    const resumed=resumeCleanup(ctx,permit);
    let fixed=pinnedSessions(ctx);
    const retired=retiredSessions(ctx);
    check(!retired.has(policy.key)&&fixed.every(p=>!retired.has(p.key)));
    const history=[...retired.values()];
    let old=managedEntries(ctx).filter(p=>!retired.has(p.key));
    const local=ctx.self===false&&ctx.codexDiscovery?ctx.codexDiscovery():discoverCodex(ctx);
    const known=old.filter(p=>p.platform==='claude').concat(fixed.filter(p=>p.platform==='claude').map(p=>({...p,scope:'general'})));
    const remote=discoverClaude(ctx,known.concat(history.filter(p=>p.platform==='claude'&&p.profile)));
    const channels=discoverChannels(ctx,fixed,old.concat(history));
    // 数据库只用于核对客户端身份。没有明确删除标记时，失联、关闭标签和改名都不删除。
    const bound=sessions(ctx),existingKeys=new Set(bound.map(b=>b.key));
    const ledger='state/client-roster.json',saved=get(ctx,ledger,{schema:1,entries:[]});
    check(saved.schema===1&&Array.isArray(saved.entries));
    const prior=new Map(),digest=x=>typeof x==='string'&&/^[a-f0-9]{20}$/.test(x);
    for(const e of saved.entries){
      check(digest(e?.key)&&digest(e.identity)&&!prior.has(e.key));
      prior.set(e.key,e.identity);
    }
    const inputs=new Map();
    for(const p of [...bound,...fixed,...old,...local.entries,...remote.entries]){
      if(retired.has(p.key))continue;
      if(inputs.has(p.key))check(p.platform===inputs.get(p.key).platform);
      inputs.set(p.key,p);
    }
    const view=readRoster(ctx,[...inputs.values()],prior);
    const activeIds=new Set([...view.current].map(key=>view.identities.get(key)||prior.get(key)).filter(Boolean));
    const deleted=b=>{
      // 拆分历史的删除标记只证明其不在用，不能由自动发现触发清档。
      if(b.platform==='codex'&&ctx.inactiveHistory?.has(b.key))return false;
      if(b.platform==='feishu'||!view.verified.has(b.platform)||view.current.has(b.key)||view.past.has(b.key))return false;
      const id=prior.get(b.key);
      if(id&&activeIds.has(id))return false;
      return view.deleted.has(b.key)||!!id&&view.deletedIdentities.has(id);
    };
    const targets=bound.filter(b=>b.key!==policy.key&&deleted(b));
    const removing=new Set(targets.map(b=>b.key));
    fixed=fixed.filter(p=>!removing.has(p.key));
    old=old.filter(p=>!removing.has(p.key));
    let activeChannels=[];
    if(channels.entries.length&&(ctx.self!==false||ctx.rosterTransport)){
      try{activeChannels=normalizeRoster(liveRoster(ctx),true).filter(x=>x.platform==='feishu');}
      catch{/* 无法核验活跃频道时不从历史文件新建档案。 */}
    }
    const base=new Map(fixed.map(p=>[p.key,clean({...p,scope:'general'})]));
    const previous=new Map(old.map(p=>[p.key,p]));
    const all=new Map(old.filter(p=>p.platform==='feishu').map(p=>[p.key,p]));
    const include=(item,platform)=>{
      const p=clean(item);
      check(p.platform===platform);
      if(retired.has(p.key)){check(retired.get(p.key).platform===platform);return;}
      if(removing.has(p.key))return;
      if(!existingKeys.has(p.key)&&!previous.has(p.key)&&!base.has(p.key)&&p.key!==policy.key){
        if(platform==='feishu'){
          if((ctx.self!==false||ctx.rosterTransport)&&!activeChannels.some(a=>a.key===p.key&&a.channelKey===p.channelKey&&a.label===p.label))return;
        }else if((ctx.self!==false||ctx.rosterProvider)&&(!view.verified.has(platform)||!view.current.has(p.key)))return;
      }
      check(!all.has(p.key));
      const existing=base.get(p.key)||previous.get(p.key);
      if(existing)check(json(p)===json(existing));
      if(!base.has(p.key))all.set(p.key,p);
    };
    for(const x of local.entries)include(x,'codex');
    for(const x of remote.entries)include(x,'claude');
    for(const x of channels.entries)include(x,'feishu');
    check(all.get(policy.key)?.platform==='codex'&&all.get(policy.key)?.label==='综合');
    // 缺行并不证明主管被撤销。旧组证据仅用于标记缺口，恢复必须来自本轮宿主发现。
    const knownOwners=new Set((get(ctx,'global/session-groups.json',null)?.groups||[])
      .filter(g=>g.id!=='quote').map(g=>g.owner))
    for(const id of ['coordination','development','testing']){
      const owner=get(ctx,'state/group-memory/'+id+'-shared.json',null)?.owner
      if(owner)knownOwners.add(owner)
    }
    const unlisted=bound.filter(b=>b.platform==='codex'&&b.scope==='general'&&b.label==='综合'&&
      knownOwners.has(b.key)&&!previous.has(b.key)&&!base.has(b.key)&&!retired.has(b.key)&&!removing.has(b.key))
    for(const b of unlisted){
      const found=all.get(b.key)
      if(found)check(found.platform===b.platform&&found.label===b.label&&found.scope===b.scope)
    }
    const missing=old.concat(unlisted).filter(p=>!all.has(p.key));
    // 未再次验证者不再读取历史。旧目录保留以便排查，不将失联悄悄解释为成功。
    const entries=[...all.values()].sort((a,b)=>a.key.localeCompare(b.key));
    const withTitle=p=>p.platform==='codex'?{...p,title:view.names.get(p.key)}:p;
    for(const p of entries)validateFolder(ctx,withTitle(p));
    for(const b of targets)forgetLocked(ctx,b,permit);
    let created=0;
    for(const p of entries){
      const r=register(ctx,withTitle(p));
      if(r.busy)fail('会话登记忙，稍后重试');
      if(r.created)created++;
    }
    const current=[...fixed,...entries];
    const names=view.names;
    for(const p of current){
      const b=binding(ctx,p),title=names.get(p.key);
      if(b.platform==='codex'){
        if(title||p.project==='飞书')alignCodex(ctx,b,p,title,b.key===policy.key);
        continue;
      }
      if(!title||title===b.title)continue;
      const rel=b.folder+'/scope.json',scope=get(ctx,rel);
      try{sessionTitle({...scope,title});}catch{continue;}
      if(isHostedCC(b))operate(ctx,'rename',[{...identity(b),title}]);
      set(ctx,rel,{...scope,title});
    }
    const count=platform=>current.filter(p=>p.platform===platform).length;
    const stats={codex:count('codex'),claude:count('claude'),feishu:count('feishu'),excluded:{codex:local.skipped,claude:remote.skipped,feishu:channels.skipped},
      children:local.children};
    // 保留无法核验的编号，不再打开对应记录。恢复可核验后按原编号接续。
    const present=new Set(entries.map(p=>p.key));
    const pending=get(ctx,registry,{missing:[]}).missing||[];
    check(Array.isArray(pending)&&pending.every(p=>/^[0-9a-f]{20}$/.test(p.key)&&['quote','general'].includes(p.scope)));
    const absent=[...new Map([...pending,...missing].filter(p=>!present.has(p.key)&&!retired.has(p.key)&&!removing.has(p.key))
      .map(({key,scope})=>[key,{key,scope}])).values()];
    const blocked=[...new Set(absent.map(p=>p.scope))];
    set(ctx,registry,{schema:1,entries,stats,missing:absent});
    const clients=[];
    for(const key of new Set([...existingKeys,...current.map(p=>p.key)])){
      if(retired.has(key)||removing.has(key))continue;
      const identity=view.identities.get(key)||prior.get(key);
      if(digest(identity))clients.push({key,identity});
    }
    set(ctx,ledger,{schema:1,entries:clients.sort((a,b)=>a.key.localeCompare(b.key))});
    return {created,removed:targets.length+resumed.length,missing:absent.length,blocked,managed:entries.length+fixed.length,
      quote:entries.filter(p=>p.scope==='quote').length,...stats};
  });
}
