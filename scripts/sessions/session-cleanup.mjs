import fs from 'node:fs';
import {fail,dirEntries,get,set,target,withLock,inside} from '../engine/core.mjs';
import {managerPolicy,requireManager,dailyPermit,hostThread} from '../catalog/access.mjs';
import {binding} from '../init-session.mjs';
import {catalog,recordInventory,sessions} from '../catalog/catalog.mjs';
import {retiredSessions} from './session-identity.mjs';
import {sessionLock,folderFor} from './session-folders.mjs';
import {pinnedSessions} from '../server/hosted-pins.mjs';
import {publish} from '../lineage.mjs';
import {report} from '../reports/reports.mjs';
import {buildLookups} from '../catalog/lookups.mjs';
import {expiryState} from '../catalog/changes.mjs';
import {dialogueBatch,publishLearning} from '../memory/dialogue.mjs';

const check=ok=>{if(!ok)fail('未能确认待移除会话的身份或文件范围');};
import {baseFolder,isHostedCC} from '../claude/cc-location.mjs';
import {removeCC} from '../claude/cc-store.mjs';
const owned=['scope.json','sources.json','RULES.md','memory.md','inbox.md','pending.md','conflicts.md'];
const matches=(s,key)=>typeof s==='string'&&s.includes(key);
const related=(x,key)=>x.session===key||x.scope==='session-'+key||matches(x.id,key)||
  [...x.refs||[],...x.sources||[],...x.external||[]].some(r=>r.session===key||matches(r.id,key));
function checkedFile(ctx,rel){
  const f=target(ctx,rel),st=fs.lstatSync(f,{throwIfNoEntry:false});
  if(!st)return null;
  check(inside(ctx.center,f)&&st.isFile()&&st.nlink===1);
  return f;
}

// 旧报告可能再次被归档。先按来源编号移除目标块，再清掉对应的待办及复核编号。
// 仅调整生成器自己的文件，保留其他会话的证据、报告编号和引用。
function cleanReports(ctx,prefix,key,ids){
  for(const group of ['reports/conflicts','memory/candidates','reports/pending']){
    const root=prefix+group;
    for(const f of dirEntries(target(ctx,root))){
      if(!/^(?:current|\d{4}-\d\d-\d\d-[a-f0-9]{10})\.md$/.test(f.name))continue;
      const rel=root+'/'+f.name,file=checkedFile(ctx,rel);
      const original=fs.readFileSync(file,'utf8');
      let md=original.replace(/^## ([RM]-[a-f0-9]{12,14})[^\n]*\n(?:(?!^## )[\s\S])*/gm,(block,id)=>{
        if(!block.includes(key)&&!ids.has(id))return block;
        ids.add(id);return '';
      });
      md=md.split('\n').filter(line=>!line.includes(key)&&!(line.match(/\b[RM]-[a-f0-9]{12,14}\b/g)||[]).some(x=>ids.has(x))).join('\n');
      if(md!==original)set(ctx,rel,md);
    }
  }
}

function forgetDerived(ctx,b){
  const prefix=b.scope==='quote'?'state/quote/':'',quote=!!prefix,key=b.key;
  const base=prefix+'state/',state=base+'fingerprints.json',prior=get(ctx,state,null);
  const cat=catalog(ctx);
  const ids=new Set();
  const drop=x=>{if(!related(x,key))return false;ids.add(x.id);return true;};
  const memory={candidates:(prior?.memory||[]).filter(x=>!drop(x))};
  const findings=(prior?.findings||[]).filter(x=>!drop(x));
  const queue=(prior?.queue||[]).filter(x=>!drop(x));
  const health=get(ctx,base+'dialogue-health.json',null);
  if(health){
    for(const k of ['unavailable','awaiting'])health[k]=(health[k]||[]).filter(x=>x!=='D-'+key);
    set(ctx,base+'dialogue-health.json',health);
  }
  const lookup=checkedFile(ctx,base+'lookup/C-'+key+'.json');
  if(lookup)fs.unlinkSync(lookup);
  cleanReports(ctx,prefix,key,ids);
  const reviews=get(ctx,'global/reviews.json',{schema:1,items:[]});
  reviews.items=reviews.items.filter(r=>(r.domain||'general')!==b.scope||!ids.has(r.id));
  set(ctx,'global/reviews.json',reviews);
  const overrides=get(ctx,'global/overrides.json',{schema:1,confirmed:[]});
  overrides.confirmed=overrides.confirmed.filter(o=>!matches(o.higher,key)&&!matches(o.lower,key));
  set(ctx,'global/overrides.json',overrides);
  const checkpoint=base+'checkpoints.json',progress=get(ctx,checkpoint,null);
  const keep=map=>Object.fromEntries(Object.entries(map).filter(([id,e])=>!matches(id,key)&&e.session!==key));
  const withoutKey=list=>(list||[]).filter(x=>!matches(x,key));
  // 已中断的扫描仍是未完成状态，保留其他来源和已核验的进度。
  const generation=(prior?.generation||0)+(prior?1:0);
  if(progress?.entries&&progress.base===(prior?.generation||0)){
    set(ctx,checkpoint,{...progress,base:generation,entries:keep(progress.entries),dirty:withoutKey(progress.dirty),verified:withoutKey(progress.verified)});
  }else if(progress||prior){
    set(ctx,checkpoint,progress?.complete&&prior?{schema:1,completedGeneration:generation,complete:true}:{schema:1,complete:false});
  }
  const expiryReport=prefix+'reports/变更与到期.md',file=checkedFile(ctx,expiryReport);
  if(file)set(ctx,expiryReport,withoutKey(fs.readFileSync(file,'utf8').split('\n')).join('\n'));
  if(prior){
    const entries=keep(prior.entries);
    const marks={...prior.dialogueMarks};delete marks['session-'+key];
    set(ctx,state,{...prior,entries,generation,findings,queue,memory:memory.candidates,dialogueMarks:marks});
    const learning=dialogueBatch(ctx,cat,entries,marks,{quote,dialogues:false});
    buildLookups(ctx,{cat,entries,findings,quote,candidates:memory.candidates,pending:learning.pending});
    const summary=get(ctx,base+'summary.json',{}),coverage=Object.values(entries);
    const gaps=withoutKey(summary.gaps),limited=withoutKey(summary.limited);
    const expiries=expiryState(entries);
    const count=k=>coverage.reduce((n,e)=>n+(e[k]||0),0);
    const outcome=report(ctx,{cat,entries,findings,queue,memory,quote,gaps,limited,skipped:count('skipped'),unmapped:count('unmapped'),expiries});
    publishLearning(ctx,learning,memory,quote);
    set(ctx,base+'summary.json',{...summary,tracked:coverage.length,open:outcome.open,candidates:outcome.candidates,gaps,limited,
      waiting:queue.length,expiryWarnings:expiries.length,reportId:outcome.reportId});
  }else{
    // 首次完整扫描之前，处理可能先于指纹文件发布的临时结果。
    const idx=prefix+'memory/index.json',items=get(ctx,idx,null);
    if(items?.items)set(ctx,idx,{...items,items:items.items.filter(x=>!related(x,key))});
    const overview=get(ctx,base+'overview.json',null);
    if(overview)set(ctx,base+'overview.json',overview.filter(x=>!related(x,key)));
    const manifest=base+'lookup/manifest.json',lookups=get(ctx,manifest,null);
    if(lookups){delete lookups.hashes['C-'+key];set(ctx,manifest,lookups);}
    const rel=prefix+'memory/对话经验与外置记忆.md',page=checkedFile(ctx,rel);
    if(page){
      const s=fs.readFileSync(page,'utf8').replace(/^### [^\n]*\n(?:(?!^##+ )[\s\S])*/gm,block=>block.split('\n')[0].endsWith(' · '+key.slice(0,8))?'':block);
      set(ctx,rel,s.split('\n').filter(x=>!x.includes(b.folder+'/')&&!x.includes(key)).join('\n'));
    }
  }
  const changes=base+'changes.json',ch=get(ctx,changes,null);
  if(ch?.expired&&Array.isArray(ch.expired))set(ctx,changes,{...ch,expired:ch.expired.filter(x=>!related(x,key))});
  if(quote){
    // 汇总表只保留仍在用的入口，另一批次即使离线也不能继续列出旧会话。
    const rel='memory/对话经验与外置记忆.md',f=checkedFile(ctx,rel);
    if(f)set(ctx,rel,fs.readFileSync(f,'utf8').split('\n').filter(x=>!x.includes(b.folder+'/')).join('\n'));
  }
  recordInventory(ctx,cat);publish(ctx,cat);
}

// 维护锁和会话锁下执行。清理意图仅含经核验的目录标识。中断后可以继续，成功只留防重建标识。
function authorized(ctx,permit){
  const policy=managerPolicy(ctx);
  if(!(permit===dailyPermit&&policy?.daily&&!hostThread(ctx)))requireManager(ctx);
  return policy;
}
export function forgetLocked(ctx,b,permit,resume=false){
  const policy=authorized(ctx,permit);
  check(policy&&policy.key!==b.key&&/^[0-9a-f]{20}$/.test(b.key));
  const r=withLock(ctx,sessionLock(b),()=>{
    const banned=retiredSessions(ctx),prior=banned.get(b.key);
    const name=b.folder.split('/').at(-1);
    check(folderFor(b,name,ctx)===b.folder&&['quote','general'].includes(b.scope)&&(b.label==='报价')===(b.scope==='quote'));
    if(resume)check(prior?.platform===b.platform&&prior.pending?.name===name&&prior.pending.scope===b.scope&&prior.pending.label===b.label);
    else check(!prior);
    const linked=binding(ctx,b);
    if(!resume||linked)check(linked&&linked.folder===b.folder&&linked.key===b.key&&linked.scope===b.scope&&linked.label===b.label);
    const pins=pinnedSessions(ctx),managed=get(ctx,'global/managed-sessions.json');
    const fixed=pins.find(p=>p.key===b.key);
    const source=fixed||managed.entries.find(x=>x.key===b.key)||b;
    check(source.platform===b.platform&&(source.scope||'general')===b.scope&&source.label===b.label);
    const folder=target(ctx,b.folder),exists=fs.existsSync(folder);
    check(inside(target(ctx,baseFolder(ctx,b.platform)),folder)&&(exists?fs.lstatSync(folder).isDirectory():resume));
    const files=exists?fs.readdirSync(folder):[];
    check(files.every(n=>owned.includes(n))&&(files.includes('scope.json')||resume&&files.length===0));
    if(files.length){
      const spec=get(ctx,b.folder+'/scope.json');
      check(spec.key===b.key&&spec.platform===b.platform&&spec.label===b.label&&spec.scope===b.scope);
    }
    const cursor=(b.scope==='quote'?'state/quote/':'')+'state/dialogue/'+b.key+'.json';
    const ptr='state/bindings/'+b.platform+'/'+b.key+'.json',progress=get(ctx,cursor,null);
    check(!progress||progress.key===b.key);
    const paths=[cursor,...files.filter(n=>n!=='scope.json').map(f=>b.folder+'/'+f),ptr,b.folder+'/scope.json'].map(rel=>checkedFile(ctx,rel)).filter(Boolean);
    const marker={platform:b.platform,key:b.key};
    if(b.platform==='claude'){
      const profile=source.profile||progress?.profile||prior?.profile;
      if(profile){
        check(['home','baojia','lunwen','demo','zonghe'].includes(profile));
        Object.assign(marker,{label:b.label,scope:b.scope,profile});
      }
    }
    const save=value=>{
      banned.set(b.key,value);
      set(ctx,'global/retired-sessions.json',{schema:1,items:[...banned.values()]});
    };
    check(banned.size<4096||resume);
    if(!resume)save({...marker,pending:{label:b.label,scope:b.scope,name,title:b.title,section:b.section}});
    if(isHostedCC(b))removeCC(ctx,b);
    const ledger='state/client-roster.json',snapshot=get(ctx,ledger,null);
    if(snapshot){snapshot.entries=snapshot.entries.filter(p=>p.key!==b.key);set(ctx,ledger,snapshot);}
    managed.entries=managed.entries.filter(x=>x.key!==b.key);
    managed.missing=(managed.missing||[]).filter(x=>x.key!==b.key);
    const other=pins.filter(p=>p.key!==b.key);
    const remaining=managed.entries.concat(other);
    const stats=managed.stats||{};
    for(const p of ['codex','claude','feishu'])stats[p]=remaining.filter(s=>s.platform===p).length;
    managed.stats=stats;
    if(fixed)set(ctx,'global/hosted.json',{schema:1,entries:other,partial:true,removed:[...(get(ctx,'global/hosted.json').removed||[]),b.key]});
    set(ctx,'global/managed-sessions.json',managed);
    for(const f of paths)fs.unlinkSync(f);
    if(exists)fs.rmdirSync(folder);
    forgetDerived(ctx,b);
    save(marker);
    return {removed:1,platform:b.platform,scope:b.scope};
  });
  if(r?.busy)fail('对话正在更新，请稍后重试');
  return r;
}
export function resumeCleanup(ctx,permit){
  authorized(ctx,permit);
  const completed=[];
  for(const {platform,key,pending} of retiredSessions(ctx).values()){
    if(!pending)continue;
    const b={platform,key,label:pending.label,scope:pending.scope,title:pending.title,section:pending.section};
    b.folder=folderFor(b,pending.name,ctx);
    completed.push({...forgetLocked(ctx,b,permit,true),key});
  }
  return completed;
}
export function forgetTarget(ctx,name){
  requireManager(ctx);
  check(typeof name==='string'&&/^(?:[0-9a-f]{8}|[0-9a-f]{12}|[0-9a-f]{20})$/.test(name));
  return withLock(ctx,'maintenance',()=>{
    const resumed=resumeCleanup(ctx);
    const group=sessions(ctx).filter(b=>b.key.startsWith(name));
    const done=resumed.filter(b=>b.key.startsWith(name));
    check(group.length+done.length===1);
    if(done.length)return {removed:1,platform:done[0].platform,scope:done[0].scope};
    return forgetLocked(ctx,group[0]);
  });
}
