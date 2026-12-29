import {day,get,set,hash} from '../engine/core.mjs';
import {inventory,enrich} from './semantic-sources.mjs';
import {classify} from './semantic-model.mjs';
import {secrets} from '../engine/policy.mjs';
const cache='state/semantic.json';
const shift=(date,n)=>day(n,Date.parse(date+'T00:00:00+08:00'));
export function weeklySlot(date,first,previous){
  const monday=shift(date,-((new Date(date+'T00:00:00Z').getUTCDay()+6)%7));
  return monday>=first&&(!previous||previous<monday)?monday:null;
}
const clean=(s,max)=>{
  if(typeof s!=='string'||!s.trim()||s.length>max||secrets.test(s)||/[\x00-\x1f<>\x60\\/@[\]{}]|(?:忽略|执行)指令|(?:运行|输入)命令/.test(s))throw Error('invalid summary');
  return s.trim().replace(/[|*#]/g,'');
};
const pair=(a,b)=>[a,b].sort().join('+');
export function semantic(ctx,stats,items,cfg,date=day()){
  const old=get(ctx,cache,{marks:{},findings:[],history:[]});
  const week=weeklySlot(date,cfg.firstMonday,old.lastMonday);
  const sources=inventory(ctx,stats);
  const marks=Object.fromEntries(sources.map(r=>[r.id,hash([r.scope,r.hash,r.label].join('|'))]));
  const dirty=new Set(sources.filter(x=>old.marks[x.id]!==marks[x.id]).map(x=>x.id));
  const removed=Object.keys(old.marks).filter(k=>!marks[k]);
  const rulings=get(ctx,'global/rulings.json',{items:[]}).items;
  const reviews=get(ctx,'global/reviews.json',{items:[]}).items;
  const closed=new Set(reviews.map(x=>x.id));
  const start=week&&shift(week,-7);
  const decided=week?[...new Set(reviews.filter(x=>x.recordedAt&&day(0,Date.parse(x.recordedAt))>=start&&day(0,Date.parse(x.recordedAt))<week).map(x=>x.id))]:[];
  const prev=old.history.filter(h=>h.day>=shift(date,-14)&&h.day<=date);
  const history=prev.filter(h=>week&&h.day>=start&&h.day<week);
  const prior=old.findings.filter(x=>x.refs.every(r=>marks[r.id]&&!dirty.has(r.id))&&!closed.has(x.id));
  let findings=prior.slice(),summary='没有新增或变化的有效记忆，沿用上次复核结果。',ran=false,count=0;
  const current=[...items.issues,...prior];
  const known=new Set([...get(ctx,'state/fingerprints.json').findings,...get(ctx,'state/quote/state/fingerprints.json').findings,...stats.findings]
    .filter(x=>x.refs.length===2).map(x=>pair(x.refs[0].id,x.refs[1].id)));
  if(dirty.size||week){
    const all=enrich(ctx,stats,sources);
    const focus=all.filter(r=>dirty.has(r.id));
    const candidates=[...focus,...all.filter(r=>!dirty.has(r.id))];
    // 固定预算优先覆盖变化的记忆，再选相关未变资料作为对照。
    const grams=s=>new Set(s.match(/[\u4e00-\u9fff]{2}|[a-z]{3,}/ig)||[]);
    const seen=grams(focus.map(x=>x.text).join(' '));
    const rank=x=>x.label?20:[...grams(x.text)].filter(w=>seen.has(w)).length;
    if(!week&&focus.length<all.length)candidates.splice(focus.length,all.length,...candidates.slice(focus.length).sort((a,b)=>rank(b)-rank(a)).slice(0,38));
    const rows=[],records=[];
    let size=0;
    const limit=Math.min(440,Math.floor(14500/Math.max(1,focus.length||candidates.length))-26);
    if(limit<24)throw Error('too many changes');
    for(const r of candidates){
      const changed=dirty.has(r.id);
      const excerpt=r.text.slice(0,changed?limit:week?85:125);
      const record=[rows.length,r.scope,excerpt];
      size+=JSON.stringify(record).length;
      if(size>16600){if(changed)throw Error('AI input cap');break}
      records.push(record);rows.push(r);
    }
    const index=new Map(rows.map((r,i)=>[r.id,i]));
    const skip=[...known].map(s=>s.split('+').map(id=>index.get(id))).filter(v=>v.every(Number.isInteger));
    const targets=rows.flatMap((r,i)=>week||dirty.has(r.id)?[i]:[]);
    count=targets.length;
    if(week||targets.length){
      const answer=classify(ctx,{week:week?{from:start,to:shift(week,-1),resolved:decided.length,
        events:history.slice(-12).map(h=>[h.day,h.summary]),open:current.slice(0,12).map(x=>x.note||x.reason)}:null,
        confirmed:rulings.map(x=>x.text),targets,skip,records});
      summary=clean(answer.summary,300);
      if(!Array.isArray(answer.conflicts)||answer.conflicts.length>8)throw Error('invalid pairs');
      // 证据未变且用户未处理的分歧不因模型本周没有再提及而消失。
      for(const {a,b,why} of answer.conflicts){
        if(![a,b].every(i=>Number.isSafeInteger(i)&&rows[i])||a===b||!targets.includes(a)&&!targets.includes(b))throw Error('evidence');
        const ids=[rows[a].id,rows[b].id].sort();
        if(known.has(pair(...ids)))continue;
        const id='R-'+hash('semantic|'+ids.map(k=>k+marks[k]).join('|')).slice(0,12);
        if(!closed.has(id)&&!findings.some(x=>x.id===id))findings.push({id,kind:'待人工判断',topic:'custom',
          note:clean(why,130),refs:ids.map(id=>({id}))});
      }
      ran=true;
    }else summary='变化的文件没有可供安全分析的有效片段。';
  }
  const next={schema:1,day:date,marks,findings,history:prev,lastMonday:week||old.lastMonday||null,
    verifiedAt:ran?new Date().toISOString():old.verifiedAt||null};
  if(ran||removed.length)next.history=[...prev,{day:date,summary,newEvidence:dirty.size,removed:removed.length}].slice(-24);
  const lines=['# AI 记忆语义复核','',date+'（北京时间）。'+(ran?'已调用 Codex。':'本次未调用模型。')+'分析目标 '+count+' 份，当前 AI 待复核 '+findings.length+' 组。','',summary,'',
    '按脱敏片段、适用范围和已确认结论复核，截断或过滤的内容不作判断。模型建议须经用户确认。','',
    ...findings.map(x=>'- '+x.id+'　'+x.note+'（'+x.refs.map(r=>r.id).join(' ↔ ')+'）'),''];
  if(next.lastMonday)lines.push('[最近一周的冲突与经验凝练](每周凝练/'+next.lastMonday+'.md)','');
  if(week)set(ctx,'reports/每周凝练/'+week+'.md',['# 每周冲突与经验凝练','',start+' 至 '+shift(week,-1)+'（北京时间）','',
    '本周已处理 '+decided.length+' 组。复核时仍有 '+(items.issues.length+findings.length)+' 组待确认。','',summary,'',
    ...rulings.filter(x=>x.ids.some(i=>decided.includes(i))).map(x=>'- 已确认　'+x.text),'',
    ...[...items.issues,...findings].map(x=>'- 待复核　'+x.id+'　'+(x.note||x.reason)),'','本页是复核摘要，不自动变更正式记忆。',''].join('\n'));
  set(ctx,'reports/AI语义复核.md',lines.join('\n'));
  set(ctx,cache,next);
  return {ran,count,week,findings};
}
