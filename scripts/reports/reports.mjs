import {isHostedCC} from '../claude/cc-location.mjs';
import {identity,operate} from '../claude/cc-store.mjs';
import {day,dirEntries,fail,get,hash,json,set,target} from '../engine/core.mjs';
import {displayRef,displayTopic} from '../engine/compare.mjs';
import {describeFact,evidenceKind} from '../engine/experience.mjs';
import fs from 'node:fs';

function conflictText(group,date,title='规则冲突与复核'){
  const out=['# '+title,'','最近一次有效变化发生于 '+date+'。以下项目均保留原文，未自动应用任何处理建议。',''];
  if(!group.length)out.push('本次覆盖范围内没有新增或未处理的匹配项。','');
  for(const item of group){
    out.push('## '+item.id+' · '+item.kind+' · '+displayTopic(item),'',item.reason+'。','');
    for(const r of item.refs)out.push('- '+displayRef(r));
    if(item.note)out.push('','复核提示　'+item.note);
    out.push('');
  }
  return out;
}
function pendingText(group,candidates,date,queue,omitted,expiries=[]){
  const out=['# 待人工处理清单','','建议复核日 '+date+'。清单按内容更新。综合维护按通知设置汇总新增事项。',''];
  const startup=group.filter(item=>item.kind==='待人工判断'&&item.topic==='startup'&&item.refs.every(r=>!r.session));
  if(startup.length>1)out.push('- [ ] 启动加载方式（'+startup.length+' 组证据）。保留 Claude 完整资料索引，规则管理入口仅补充当前会话信息。核对是否发生重复加载。',
    '  - '+startup.map(f=>f.id).join('、'));
  for(const item of group)if(startup.length<2||!startup.includes(item))out.push('- [ ] '+item.id+'　'+item.kind+' · '+displayTopic(item)+'。'+item.reason+'。');
  for(const item of expiries)out.push('- [ ] '+item.id+' 第 '+item.line+' 行，'+item.through+' '+item.condition+'，请核实是否延续。');
  for(const c of candidates)out.push('- [ ] '+c.id+'　'+(c.review==='待确认'?'':c.review+' · ')+'是否采纳记忆候选「'+describeFact(c.fact)+'」？');
  if(queue)out.push('- 还有 '+queue+' 组疑似条件差异等待下一批本地复核。');
  if(omitted)out.push('- 有 '+omitted+' 个来源不可用或未核验，详细范围见冲突报告。');
  if(!group.length&&!candidates.length&&!queue&&!omitted&&!expiries.length)out.push('没有待处理项。');
  return out.join('\n')+'\n';
}
function memoryText(items){
  const out=['# 记忆候选','','[对话证据与外置记忆](../对话经验与外置记忆.md) · 候选仍须复核，未写入正式记忆。',''];
  if(!items.length)out.push('暂无新候选。','');
  for(const c of items){
    out.push('## '+c.id+' · '+describeFact(c.fact),'','- 复核　'+(c.kind||'偏好')+' · '+(c.review||'待确认'),
      '- 来源　'+(c.sourceCount||1)+' 份，'+c.sources.length+' 处依据。重复提及不会自动采纳。',
      '- 适用范围　'+c.scope,'- 首次记录　'+c.firstSeen,'- 最新来源　'+c.lastSeen);
    for(const r of c.sources)out.push('- '+(r.type?'对话 · '+evidenceKind[r.type]+' · ':'')+r.id+' · 第 '+r.line+' 行');
    for(const r of c.external||[])out.push('- 原件核查　'+r.id+' · 第 '+r.line+' 行');
    out.push('');
  }
  return out.join('\n');
}
const archiveName=/^\d{4}-\d{2}-\d{2}-[a-f0-9]{10}\.md$/;
function keepSnapshot(ctx,dir,bytes,reportId){
  // 仅在同一分区、同一种报告内复用历史。旧验收记录可能链接到任一快照，不改名、不覆盖。
  for(const file of dirEntries(target(ctx,dir))){
    if(!file.isFile()||!archiveName.test(file.name))continue;
    const path=target(ctx,dir+'/'+file.name),info=fs.lstatSync(path);
    if(info.nlink===1&&info.size===bytes.length&&fs.readFileSync(path).equals(bytes))return file.name;
  }
  const name=reportId+'.md',text=bytes.toString('utf8');
  if(!archiveName.test(name)||!Buffer.from(text).equals(bytes)||!set(ctx,dir+'/'+name,text,true))
    fail('旧报告无法安全归档，已保留原文件');
  return name;
}
function archiveChanges(ctx,folders,texts,old){
  const history=old.history||{};
  // 初始化占位页没有发布编号，不生成历史。先保留所有将被替换的版本，再更新当前页。
  if(!old.reportId)return history;
  if(!archiveName.test(old.reportId+'.md'))fail('上次报告编号无效');
  const previous={};
  for(const [key,dir] of Object.entries(folders)){
    const file=target(ctx,dir+'/current.md'),info=fs.lstatSync(file,{throwIfNoEntry:false});
    if(!info)continue;
    if(!info.isFile()||info.nlink!==1)fail('当前报告文件异常');
    const bytes=fs.readFileSync(file);
    if(bytes.equals(Buffer.from(texts[key]))){previous[key]='current.md';continue;}
    const name=keepSnapshot(ctx,dir,bytes,old.reportId);
    // 这一页可能曾连续多次保持不变，所有引用该页的旧编号都跟随同一份快照。
    for(const revision of Object.values(history))if(revision[key]==='current.md')revision[key]=name;
    previous[key]=name;
  }
  history[old.reportId]=previous;
  return history;
}
export function report(ctx,{localOnly=false,cat,entries,findings,queue,memory,gaps,limited,quote,skipped,unmapped,expiries=[]}){
  const prefix=quote?'state/quote/':'';
  const folders={report:prefix+'reports/conflicts',pending:prefix+'reports/pending',memory:prefix+'memory/candidates'};
  const state=prefix+'state/report.json';
  const review=get(ctx,'global/reviews.json',{items:[]});
  const done=new Set(review.items.filter(i=>(i.domain||'general')===(quote?'quote':'general')&&['resolved','accepted-exception','dismissed'].includes(i.decision)&&typeof i.id==='string').map(i=>i.id));
  const items=findings.filter(x=>!done.has(x.id)),candidates=memory.candidates.filter(x=>!done.has(x.id));
  set(ctx,prefix+'state/overview.json',items.slice(0,12).map(x=>({
    id:x.id,kind:x.kind,topic:displayTopic(x),why:x.reason,note:x.note||'',
    refs:x.refs.map(r=>({id:r.id,label:(entries[r.id]?.name||r.id)+' · 第 '+r.line+' 行'}))
  })));
  const visibleSessions=cat.bound.filter(b=>quote?b.scope==='quote':b.scope!=='quote');
  const aliases=Object.fromEntries(Object.values(entries).filter(e=>items.some(x=>x.refs.some(r=>r.id===e.id))).map(e=>[e.id,e.name]));
  const hasQuote=cat.all.some(s=>s.scope==='quote');
  const coverage={scanned:Object.keys(entries).length,excluded:cat.all.filter(s=>s.status==='cache').length,skipped,unmapped,gaps,limited,hasQuote};
  const digest=hash(json({version:6,items,candidates,waiting:queue.map(x=>x.id),aliases,coverage,expiries,sessions:visibleSessions.map(b=>isHostedCC(b)?'cc/'+b.key:b.key)}));
  const old=get(ctx,state,{});
  const needed=Object.values(folders).every(dir=>fs.existsSync(target(ctx,dir+'/current.md')))&&visibleSessions.every(b=>isHostedCC(b)||['conflicts.md','pending.md'].every(file=>fs.existsSync(target(ctx,b.folder+'/'+file))));
  if(digest===old.digest&&needed)return {published:false,open:items.length,candidates:candidates.length,reportId:old.reportId};
  const now=Date.now(),date=day(0,now),tomorrow=day(1,now);
  const reportId=date+'-'+digest.slice(0,10);
  const lines=conflictText(items,date);
  lines.push('## 有效期与技能版本','','[检查规则有效期、插件版本和最近的内容变化](../变更与到期.md)。本次有 '+expiries.length+' 条有效期提示。','');
  if(Object.keys(aliases).length){lines.push('## 证据定位','');for(const [id,name] of Object.entries(aliases))lines.push('- '+id+'　'+name);lines.push('');}
  lines.push('## 覆盖边界','',
    '- 实际建立内容指纹的来源共 '+coverage.scanned+' 个。仅缓存项 '+coverage.excluded+' 个，不计入已检查。',
    '- 《报价规则》和《报价注意事项》由报价对话维护，所有对话可按需查阅。'+(quote?'本次按报价业务核对。':'本次普通扫描不重复核对。'),
    '- 过滤 '+skipped+' 行不适合处理的内容，另有 '+unmapped+' 条候选输入未命中允许的格式。以上均未留存文本。',
    '- 等待下一批复核的疑点共 '+queue.length+' 组。');
  if(gaps.length)lines.push('- 未连接、不可用或仅登记的来源为 '+gaps.join('、')+'。');
  if(limited.length)lines.push('- 超出本批容量的来源为 '+limited.join('、')+'，请拆分输入后复核。');
  lines.push('','编号可在总索引或来源登记中定位。未核验不代表没有冲突。','');
  const texts={report:lines.join('\n'),pending:pendingText(items,candidates,tomorrow,queue.length,gaps.length,expiries),memory:memoryText(candidates)};
  const history=archiveChanges(ctx,folders,texts,old);
  for(const [key,text] of Object.entries(texts))set(ctx,folders[key]+'/current.md',text);
  const hosted=[];
  for(const b of visibleSessions){
    const own=x=>x.refs.some(r=>r.session===b.key);
    const relevant=items.filter(own);
    const ownCandidates=candidates.filter(x=>x.scope==='session-'+b.key);
    const files={'conflicts.md':conflictText(relevant,date,'本对话冲突').join('\n'),
      'pending.md':pendingText(relevant,ownCandidates,tomorrow,queue.filter(own).length,0,expiries.filter(x=>entries[x.id]?.session===b.key))};
    if(isHostedCC(b))hosted.push({...identity(b),files});
    else for(const [name,text] of Object.entries(files))set(ctx,b.folder+'/'+name,text);
  }
  if(!localOnly&&hosted.length)operate(ctx,'report',hosted);
  set(ctx,prefix+'memory/index.json',{schema:1,items:candidates});
  set(ctx,state,{digest,reportId,history});
  return {published:true,open:items.length,candidates:candidates.length,reportId};
}
