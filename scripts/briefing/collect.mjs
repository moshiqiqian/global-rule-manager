import {evidence} from './period-proof.mjs'
import {readReport} from './experience-summary.mjs'
// 本地晨报证据。只读约定的数据文件，不加载被检查项目的代码，不输出业务正文。
import {centerOf} from '../engine/roots.mjs'
import {workspaceHome} from '../engine/layout.mjs'
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';

const valid=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const shift=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10);
const beijing=ms=>new Date(ms+28800000).toISOString().slice(0,19);
function local(s){
  if(typeof s!=='string'||!valid(s.slice(0,10))||!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(s))return null;
  const ms=Date.parse(s+(/(Z|[+-]\d\d:\d\d)$/.test(s)?'':'+08:00'));
  return Number.isFinite(ms)?beijing(ms):null;
}
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<1e8?n:null;
const flag=b=>typeof b==='boolean'?b:null;
const pick=(v,allowed)=>allowed.includes(v)?v:null;
const dayOf=s=>local(s)?.slice(0,10)??null;
const same=(v,day)=>dayOf(v)===day;
function read(file){
  try{
    const st=fs.lstatSync(file);
    if(!st.isFile()||st.size>16*1024*1024||fs.realpathSync.native(file)!==file)return null;
    const s=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
    if(file.endsWith('.jsonl'))return s.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
    return file.endsWith('.json')?JSON.parse(s):s;
  }catch{return null;}
}

function totals(rows,from,to){
  const within=d=>d>=from&&d<=to;
  const group=rows.filter(r=>within(r.day)), quoted=group.filter(r=>r.kind!=='no');
  const wins=rows.filter(r=>r.kind==='won'&&within(r.confirm.slice(0,10)));
  const pending=quoted.filter(r=>r.kind==='wait');
  const sum=a=>a.reduce((n,r)=>n+Math.round(r.pay*100),0)/100;
  return {handled:group.length,quotes:quoted.length,amount:sum(quoted),won:wins.length,sales:sum(wins),
    ratePct:quoted.length?Number((100*quoted.filter(r=>r.kind==='won').length/quoted.length).toFixed(2)):null,
    pending:pending.length,pendingAmount:sum(pending)};
}
function sales(db,day,receipt){
  const checked=local(db?.checked?.[day]?.at);
  if(!checked||receipt?.tmc!==true||checked.slice(0,10)<day||checked>local(receipt.at)||
      !db.rows||typeof db.rows!=='object'||Array.isArray(db.rows)||!Array.isArray(db.retry)||db.retry.length)return null;
  const rows=Object.values(db.rows);
  if(!rows.length||Object.keys(db.checked).some(d=>d>day)||
    rows.some(r=>!valid(r?.day)||r.day>day||typeof r.id!=='string'||!/^\d{18}$/.test(r.id)||db.rows[r.id]!==r||
      !pick(r.kind,['won','wait','closed','other','cancel','no'])||!Number.isFinite(r.pay)||r.pay<0||r.pay>=1e10||
      (r.kind==='no'?r.pay!==0:r.pay===0)||
      (r.kind==='won'&&(!dayOf(r.confirm)||dayOf(r.confirm)>day))))return null;
  return {checked,day:totals(rows,day,day),month:totals(rows,day.slice(0,7)+'-01',day)};
}

function filesFor(doc,day,amounts){
  const prefix=day>='2027-11-19'?day.slice(0,4):'';
  const [month,date]=day.slice(5).split('-').map(Number);
  function check(file,key,re){
    const s=doc(file);
    if(!s)return {day:null,ok:false};
    const d=s.match(re)?.[1], block=s.split('<!-- work-records:'+key+' -->')[1];
    const content=block?.split('<!-- /work-records:'+key+' -->');
    const ok=d===day&&content?.length===2&&content[0].trim().length>20&&!s.includes('<!-- work-records:pending -->');
    return {day:valid(d)?d:null,ok:!!ok};
  }
  return {
    log:check('日志/'+(prefix?prefix+'年':'')+month+'月'+date+'测试实习生日志.md','daily',/^date: (\d{4}-\d\d-\d\d)/m),
    tasks:check('任务清单/'+(prefix?prefix+'.':'')+day.slice(5).replace('-','.')+'任务清单.md','daily',/^date: (\d{4}-\d\d-\d\d)/m),
    performance:check('业绩/业绩记录.md',day,/^## 一、总览（截至 (\d{4}-\d\d-\d\d)/m),
    overview:check('报价记录/报价记录.md','overview',/^\*\*(\d{4}-\d\d-\d\d)\*\*/m),
    detail:amounts?.day.handled===0?{day,ok:null,notDue:true}:check('报价记录/每日/'+day+'.md','summary',/^# 报价记录 (\d{4}-\d\d-\d\d)/m)
  };
}

function work(readWork,doc,day,date){
  const runs=readWork('runs.jsonl'),progress=readWork('progress.json'), attempts=readWork('attempts.jsonl');
  const onTime=r=>local(r?.at)>=day+'T18:00:00'&&local(r.at)<date+'T18:00:00';
  const list=Array.isArray(runs)?runs.filter(onTime):[];
  const daily=list.filter(r=>r.day===day&&r.stage==='daily'),last=daily.at(-1);
  const p=progress?.days?.[day], review=p?.review===true||last?.status==='historical-review';
  const amounts=sales(readWork('inquiries.json'),day,last),files=filesFor(doc,day,amounts);
  const done=last?.status==='complete'&&p?.done===true&&onTime(p)&&!review&&last.ai===true&&last.tmc===true&&
    last.ledger==='verified'&&last.fixes?.status==='verified'&&!!amounts&&Object.values(files).every(f=>f.ok!==false);
  const week=progress?.weeks?.[day], phase=onTime(week)?pick(week.phase,[18,21]):null;
  const monday=shift(day,-((new Date(day).getUTCDay()+6)%7));
  const label=monday.replaceAll('-','.')+'–'+(monday.slice(0,4)===day.slice(0,4)?day.slice(5):day).replaceAll('-','.');
  const weekly=doc('日志/周报/测试实习周报｜'+label+'.md');
  const present=!!weekly?.includes(monday+' 至 '+day)&&weekly.includes('<!-- /work-records:weekly -->');
  const weekRun=list.findLast(r=>r.day===day&&r.stage==='weekly'||r.mode==='weekly'&&same(r.at,day));
  const retry={};
  for(const task of ['daily','weekly','memory']){
    const checked=Array.isArray(attempts)?attempts.filter(r=>onTime(r)&&r.task===task&&
      (task!=='memory'||same(r.at,date))):[];
    const latest=checked.at(-1);
    retry[task]=latest?{at:local(latest.at),attempt:count(latest.attempt),exit:count(latest.exit),
      failedAttempts:checked.filter(r=>r.exit!==0).length}:null;
  }
  return {daily:{at:local(last?.at),status:review?'historical-review':pick(last?.status,['complete','error','retry']),
    verified:done,previousFailures:daily.length?daily.slice(0,-1).filter(r=>['retry','error'].includes(r.status)).length:null,
    ai:flag(last?.ai),tmc:flag(last?.tmc),ledger:pick(last?.ledger,['verified','pending']),gaps:count(last?.gaps),
    fixes:count(last?.fixes?.total),needsWeek:flag(p?.needWeek)},
    files,amounts,weekly:{stage:phase,at:local(week?.at),file:present,status:pick(weekRun?.status,['complete','retry','error','no-due-report'])},retry};
}

function memory(get,date,at,experience){
  const run=get('state/daily-run.json'),event=same(run?.finishedAt,date)?run:null;
  const alerts=event?.alerts;
  const domain=(key,prefix)=>{
    const period=get(prefix+'memory/last-period.json')
    const proof=evidence(event,date,at,key,period,get('global/consolidation.json'),get('global/management.json'),
      experience?.data?.consolidation?.[key==='general'?'普通':'报价']?.proof)
    const complete=!!proof,info=proof?.record.domains[key]
    return {complete,at:complete?local(period.completedAt):null,sources:complete?count(info.sources):null,newCandidates:complete?count(info.newMemory):null};
  };
  const server=get('state/server.json'),cc=get('state/cc-audit.json'),semantic=get('state/semantic.json');
  const report=get('reports/主动汇报.md')||'';
  const current=report.includes('最近检查时间为 '+date);
  const monday=valid(semantic?.lastMonday)&&semantic.lastMonday<=date?semantic.lastMonday:null;
  const general=domain('general',''),quote=domain('quote','state/quote/')
  const incomplete=['completed','skipped'].includes(event?.outcome)&&(!general.complete||event.domains?.quote&&!quote.complete)
  return {at:local(event?.finishedAt),outcome:incomplete?'retry':pick(event?.outcome,['completed','retry','skipped']),
    general,quote,registered:count(event?.registered),
    night:Object.fromEntries(['general','quote'].map(k=>{
      const row=event?.night?.[k]
      return [k,row?.cycle===date&&!row.unavailable&&
        (row.proofPolicy===6||row.closed===0&&row.waiting===0)&&
        ['pending','closed','requested','waiting','failures'].every(name=>Number.isSafeInteger(row[name])&&row[name]>=0)&&
        row.pending>=row.requested+row.waiting?{
        pending:count(row.pending),closed:count(row.closed),requested:count(row.requested),waiting:count(row.waiting),failures:count(row.failures)}:null]
    })),
    failures:Array.isArray(alerts?.failures)?alerts.failures.length:null,open:count(alerts?.open),
    conflicts:current?count(Number(report.match(/含 (\d+) 组明确矛盾/)?.[1])):null,
    changedReviews:count(alerts?.delta?.rules),important:count(alerts?.important),
    cc:same(cc?.checkedAt,date)?{at:local(cc.checkedAt),checked:count(cc.checked),files:count(cc.files)}:null,
    plugins:same(server?.checkedAt,date)&&server.connected&&server.pluginReady&&server.sources?
      Object.entries(server.sources).filter(([id,s])=>id.startsWith('P-')&&s?.status==='ready').length:null,
    ai:semantic?.day===date?{ran:flag(alerts?.ai?.ran),targets:count(alerts?.ai?.targets)}:null,
    weekly:monday&&get('reports/每周凝练/'+monday+'.md')?monday:null};
}

import {configured as taskLayout} from '../engine/roots.mjs'
import {taskReport,windows} from '../automation/bundle.mjs'
function taskReview(root,query){
 if(!root&&!query)return undefined
 try{
  const {list,issues,t01,source}=taskReport(root||path.join(workspaceHome(os.homedir()),'工作积累/工作记录自动更新'),query?windows():null,{},!root)
  return {issues,t01,source,list:list.map(({id,endpoint,origin,target,originReceipt,status,issues})=>({id,endpoint,origin,target,originReceipt,status,issues}))}
 }catch{return {issues:['T01 或任务资料无法核实，保留原件待核'],t01:null,list:[]}}
}
export function collect(date,{home=os.homedir(),load=read}={}){
  if(!valid(date))throw Error('invalid-date');
  const day=shift(date,-1);
  // 迁移仅移动程序与记忆。原业务文档及 AppData 回执仍由原任务原位写入。
  const runtime=workspaceHome(home),documents=path.join(home,'Desktop');
  const doc=f=>load(path.join(documents,f));
  const root=taskLayout(home)?.tasks
  const localState=f=>load(path.join(root?path.join(root,'state'):path.join(home,'AppData/Local/WorkRecords'),f));
  const center=centerOf(home,runtime)
  const now=Date.now(),at=beijing(now).startsWith(date)?now:Date.parse(date+'T08:30:00+08:00')
  const experience=readReport(center,at)
  return {date,day,experience,taskReview:taskReview(root,home===os.homedir()),...work(localState,doc,day,date),memory:memory(f=>load(path.join(center,f)),date,at,experience),
    note:'北京时间。null 表示无可靠证据或不适用。业绩按确认日，成交率按询价日。仅查本地回执与文档日期标记，另核正文、排班、系统任务、正式记忆及远端发布。'};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync.native(process.argv[1])===fs.realpathSync.native(fileURLToPath(import.meta.url))){
  const args=process.argv.slice(2);
  try{
    if(args.length&&(args.length!==2||args[0]!=='--date'||!valid(args[1])))throw Error();
    console.log(JSON.stringify(collect(args[1]||beijing(Date.now()).slice(0,10)),null,2));
  }catch{console.error('无法核验，请检查本地数据和日期参数 --date YYYY-MM-DD');process.exitCode=1;}
}
