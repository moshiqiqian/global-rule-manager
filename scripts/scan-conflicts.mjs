import {protectDevelopment} from './sessions/development.mjs'
import {isLedger,ledgerInfo,readLedger} from './automation/ledger.mjs';
import {extraScopes,guardShared} from './sessions/groups.mjs';
import {devScope} from './engine/dev-quality.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {catalog,fileOf,recordInventory} from './catalog/catalog.mjs';
import {extract} from './engine/policy.mjs';
import {analyze} from './engine/compare.mjs';
import {publish} from './lineage.mjs';
import {consolidate} from './memory/memory.mjs';
import {stageNight} from './automation/night-check.mjs'
import {periodStatus,markCompleted} from './automation/cadence.mjs';
import {checkChanges} from './catalog/changes.mjs';
import {dialogueBatch,publishLearning} from './memory/dialogue.mjs';
import {hostedPlans} from './server/hosted-dialogue.mjs';
import {externalHints} from './memory/external-memory.mjs';
import {buildLookups} from './catalog/lookups.mjs';
import {report} from './reports/reports.mjs';
import {allowQuote} from './catalog/access.mjs';
import {remoteBatch} from './server/server.mjs';
import {remoteSource} from './server/server-catalog.mjs';
import {ensure,fail,get,hash,json,main,parse,paths,set,sortID,withLock} from './engine/core.mjs';

const parserVersion=8;
function signature(st){return [String(st.mtimeNs),String(st.ctimeNs),String(st.size),String(st.ino)].join('/');}
function inDomain(s,quote){
  if(s.scope==='quote')return quote;
  if(quote&&(s.session||s.scope==='general-project'||s.scope===devScope||extraScopes.includes(s.scope)))return false;
  return true;
}
function enabled(s,quote){
  return ['ready','restricted'].includes(s.status)&&s.locator&&inDomain(s,quote);
}
function compareCache(ctx,opts,cat,prefix,initial,progress,commitFile,remote){
  const entries=progress.entries,dirty=new Set(progress.dirty),counters={metadata:0,hashed:0,parsed:0,reused:0,unchangedHash:0,bytes:0};
  const eligible=cat.all.filter(s=>enabled(s,opts.quote)).sort(sortID);
  const gaps=cat.all.filter(s=>['offline','missing','blocked','registered'].includes(s.status)&&inDomain(s,opts.quote)&&s.kind!=='频道').map(s=>s.id);
  const verified=new Set(opts.verify?progress.verified||[]:[]);
  const checkpoint=()=>set(ctx,commitFile,{schema:1,parserVersion,base:initial.generation,entries,dirty:[...dirty],verified:[...verified]});
  let done=0,interrupt=false;
  if(remote){
    const stats=remote.stats;
    for(const src of eligible.filter(remoteSource)){
      const row=remote.rows.get(src.id);
      if(!row||row.status!=='ready')fail('服务器结果与登记不一致');
      counters.metadata++;
      if(row.action==='reused'){stats.reused++;counters.reused++;continue;}
      stats.bytes+=row.bytes;counters.bytes+=row.bytes;stats.hashed++;counters.hashed++;done++;
      if(opts.verify)verified.add(src.id);
      if(row.action==='unchangedHash'){
        entries[src.id].stamp=row.stamp;counters.unchangedHash++;
      }else{
        entries[src.id]={...src,remote:true,hash:row.hash,stamp:row.stamp,meta:hash(json(src)),parser:parserVersion,...row.result};
        if(src.id==='G04'||src.name==='MEMORY.md')stats.fingerprintOnly++;
        else{stats.parsed++;counters.parsed++;}
        dirty.add(src.id);
      }
    }
    if(stats.pending||stats.status==='timeout'&&opts.seconds<12){checkpoint();return {entries,dirty,counters,interrupt:true,gaps};}
  }
  const valid=new Set(eligible.map(x=>x.id));
  for(const id of Object.keys(entries))if(!valid.has(id)){delete entries[id];dirty.add(id);}
  for(const src of eligible){
    if(remote&&remoteSource(src))continue;
    const previous=entries[src.id];
    try {
      const f=fileOf(ctx,src);
      const t01=isLedger(src),before=t01?ledgerInfo(ctx.desktop):fs.statSync(f,{bigint:true});
      if(!before.isFile()||before.size>1048576n||(!t01&&before.nlink>1n))fail('来源不符合读取约束');
      const stamp=signature(before),meta=hash(json(src));
      counters.metadata++;
      if((!opts.verify||verified.has(src.id))&&previous?.stamp===stamp&&previous?.meta===meta&&previous.parser===parserVersion){
        counters.reused++;continue;
      }
      if(done>=opts.limit||Date.now()>=opts.deadline){interrupt=true;break;}
      const bytes=t01?readLedger(ctx.desktop):fs.readFileSync(f);
      if(signature(t01?ledgerInfo(ctx.desktop):fs.statSync(f,{bigint:true}))!==stamp)fail('来源在读取期间变化');
      counters.bytes+=bytes.length;
      const digest=hash(bytes);counters.hashed++;done++;
      if(src.referenceHash&&digest!==src.referenceHash)fail('历史参考与已核验版本不一致');
      if(opts.verify)verified.add(src.id);
      if(previous?.hash===digest&&previous?.meta===meta&&previous.parser===parserVersion){
        previous.stamp=stamp;counters.unchangedHash++;
      }else{
        // 清单中的命令、时间和状态只供查阅。T01 只比较文件指纹，不解析正文或提炼候选。
        let result;
        if(src.id==='T01'){
          result={rules:[],facts:[],expiries:[],skipped:0,unmapped:0,limitHit:false};
        }else{
          const decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
          result=extract(src,decoded);
          const hints=src.referenceHash?[]:externalHints(src,decoded);
          if(hints.length)result.externalHints=hints;
          counters.parsed++;
        }
        entries[src.id]={...src,hash:digest,stamp,meta,parser:parserVersion,changedAt:new Date(Number(before.mtimeMs)).toISOString(),...result};
        dirty.add(src.id);
      }
    }catch{
      gaps.push(src.id);
      if(entries[src.id]){delete entries[src.id];dirty.add(src.id);}
      continue;
    }
    if(done&&done%12===0)checkpoint();
  }
  if(interrupt)checkpoint();
  return {entries,dirty,counters,interrupt,gaps:[...new Set(gaps)].sort()};
}
export function scan(ctx,options={}){
  ensure(ctx);
  const start=performance.now();
  const opts={limit:200,seconds:20,quote:false,verify:false,budget:10,...options};
  if(!Number.isSafeInteger(opts.limit)||opts.limit<1||opts.limit>10000||!Number.isSafeInteger(opts.budget)||opts.budget<0||opts.budget>10||!Number.isFinite(opts.seconds)||opts.seconds<=0||opts.seconds>600)fail('扫描额度不合法');
  if(opts.quote)allowQuote(ctx,opts);
  opts.deadline=Date.now()+opts.seconds*1000;
  const prefix=opts.quote?'state/quote/':'';
  if(opts.status&&opts['if-due'])fail('请分别查询周期和执行到期检查');
  if(opts['if-due']&&(opts['local-only']||ctx.server))fail('周期核验不能跳过已登记的来源');
  if(opts.status)return periodStatus(ctx,prefix);
  return withLock(ctx,'maintenance',()=>{
    if(!opts.quote){guardShared(ctx);protectDevelopment(ctx)}
    const period=opts['if-due']?periodStatus(ctx,prefix):null;
    if(period&&!period.due)return {complete:true,ran:false,period,hashed:0,parsed:0,bytes:0,reportWritten:false};
    const cat=catalog(ctx);
    const state=prefix+'state/fingerprints.json',checkpoint=prefix+'state/checkpoints.json';
    const initial=get(ctx,state,{generation:0,entries:{},findings:[],queue:[],memory:[]});
    const stored=get(ctx,checkpoint,null);
    const resume=stored?.base===initial.generation&&stored.parserVersion===parserVersion&&stored.entries;
    const progress=resume?stored:{entries:{...initial.entries},dirty:[]};
    const plans=hostedPlans(ctx,cat,opts);
    const remote=remoteBatch(ctx,cat,progress,opts,parserVersion,plans);
    // 远程会话未确认时不能用空结果覆盖既有记忆索引或重建本机副本。
    if(!opts['local-only']&&cat.all.some(s=>s.session&&remoteSource(s)&&inDomain(s,opts.quote))&&
      (!remote?.view.connected||cat.all.some(s=>s.session&&remoteSource(s)&&inDomain(s,opts.quote)&&
        ['blocked','missing'].includes(remote.rows.get(s.id)?.status))))
      return {complete:false,ran:false,period,server:remote?.stats,reason:'CC 会话档案未核验，保留上次结果'};
    if(period&&remote&&!remote.view.connected)
      return {complete:false,ran:false,period,server:remote.stats,reason:'服务器核验失败，保留上次报告与本期重试资格'};
    const batch=compareCache(ctx,opts,cat,prefix,initial,progress,checkpoint,remote);
    const {entries,dirty,counters,gaps}=batch;
    if(batch.interrupt)return {complete:false,resumed:!!resume,server:remote?.stats,...counters,changed:dirty.size,reason:'已保存进度，再次运行相同扫描可续扫',durationMs:+(performance.now()-start).toFixed(1)};
    const coverage=Object.values(entries).sort(sortID);
    const overrides=get(ctx,'global/overrides.json').confirmed;
    const overrideHash=hash(json(overrides));
    if(initial.overrides!==overrideHash)for(const e of coverage)dirty.add(e.id);
    const {findings,queue,compared,reviews}=analyze(entries,dirty,initial,overrides,opts.budget);
    const learning=dialogueBatch(ctx,cat,entries,initial.dialogueMarks,opts,plans,remote?.hosted);
    if(learning.stats.incomplete){
      set(ctx,checkpoint,{schema:1,parserVersion,base:initial.generation,entries,dirty:[...dirty],verified:opts.verify?Object.keys(entries):[]});
      return {complete:false,dialogue:learning.stats,reason:'对话增量记录已保存，继续调用相同入口可续扫'};
    }
    const memory=consolidate(entries,initial.memory,dirty,initial.entries,learning);
    buildLookups(ctx,{cat,entries,findings,quote:opts.quote,candidates:memory.candidates,pending:learning.pending});
    const skipped=coverage.reduce((n,e)=>n+e.skipped,0),unmapped=coverage.reduce((n,e)=>n+e.unmapped,0);
    const limited=coverage.filter(e=>e.limitHit).map(e=>e.id);
    const changes=checkChanges(ctx,{cat,entries,initial,quote:opts.quote});
    const result=report(ctx,{localOnly:!!opts['local-only']||!!ctx.server,cat,entries,findings,queue,memory,gaps,limited,quote:opts.quote,skipped,unmapped,expiries:changes.expired});
    publishLearning(ctx,learning,memory,opts.quote);
    const changed=!!(dirty.size||counters.unchangedHash||reviews||initial.overrides!==overrideHash||learning.changes.size);
    const generation=initial.generation+(changed?1:0);
    if(period)stageNight(ctx,opts.quote?'quote':'general',{findings,entries,dirty,gaps,limited})
    if(changed)set(ctx,state,{schema:1,generation,overrides:overrideHash,entries,findings,queue,memory:memory.candidates,dialogueMarks:learning.marks});
    set(ctx,checkpoint,{schema:1,completedGeneration:generation,complete:true});
    const summary={complete:true,tracked:coverage.length,open:result.open,candidates:result.candidates,gaps,limited,waiting:queue.length,expiryWarnings:changes.expired.length,reportId:result.reportId,quote:opts.quote};
    set(ctx,prefix+'state/summary.json',summary);
    if(remote)set(ctx,prefix+'state/server.json',remote.view);
    if(!opts.quote){recordInventory(ctx,cat);publish(ctx,cat);}
    const answer={...summary,resumed:!!resume,server:remote?.stats,...counters,changed:dirty.size,compared,localReviews:reviews,newMemory:memory.added,memoryScopesProcessed:memory.touched,duplicates:memory.duplicates,excludedLines:skipped,unmapped,reportWritten:result.published,durationMs:+(performance.now()-start).toFixed(1)};
    answer.pluginUpdates=changes.updates;answer.sourcesRevised=changes.revised;answer.pluginsBlocked=changes.pluginPauses;
    answer.dialogue=learning.stats;
    if(period){
      answer.ran=true;
      answer.missingRequired=cat.all.filter(s=>s.id!=='T01'&&gaps.includes(s.id)&&s.locator&&(!remoteSource(s)||remote)).map(s=>s.id);
      answer.periodCompleted=markCompleted(ctx,prefix,period,answer);
      answer.period=periodStatus(ctx,prefix);
      if(!answer.periodCompleted)answer.reason='部分受控来源尚未完整检查，未登记本期完成';
    }
    return answer;
  });
}
export function runScan(memoryCommand=false){
  const o=parse(undefined,['quote','verify','local-only',...(memoryCommand?['if-due','status']:[])],['limit','seconds','budget','platform','session','server-mount']);
  if(o['local-only']&&o['server-mount'])fail('本机扫描与目录挂载不能同时使用');
  for(const k of ['limit','seconds','budget'])if(k in o)o[k]=Number(o[k]);
  const ctx=paths();
  if(o['server-mount']){
    const server=o['server-mount'];
    if(!path.isAbsolute(server)||/^[\\/]{2}/.test(server)||!fs.lstatSync(server).isDirectory()||fs.lstatSync(server).isSymbolicLink())fail('只支持已挂载的本地只读目录');
    ctx.server=path.resolve(server);
  }
  return scan(ctx,{...o,dialogues:memoryCommand});
}
main(import.meta.url,runScan);
