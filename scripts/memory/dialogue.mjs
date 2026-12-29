import {sessionTitle} from '../sessions/session-identity.mjs';
import fs from 'node:fs';
import {target} from '../engine/core.mjs';
import {binding} from '../init-session.mjs';
import {activeDay,readSessionLog} from './dialogue-log.mjs';
import {mergeHosted} from '../server/hosted-dialogue.mjs';
import {normalizeCodexPin} from '../sessions/codex-projects.mjs';
import {externalCatalog,reconcile} from './external-memory.mjs';
import {describeFact,evidenceKind} from '../engine/experience.mjs';
import {fail,get,set,hash,json} from '../engine/core.mjs';

function clean(state,b){
  if(!state)return null;
  if(state.key!==b.key||state.schema!==1||!Array.isArray(state.facts)||state.facts.length>600||
      !Array.isArray(state.reviewLines)||state.reviewLines.length>80||!state.reviewLines.every(x=>Number.isSafeInteger(x)&&x>0))
    fail('对话提炼状态不可用');
  for(const f of state.facts){
    if(!describeFact(f.fact)||typeof f.type!=='string'||!Object.hasOwn(evidenceKind,f.type)||!Number.isSafeInteger(f.line)||f.line<1||
       typeof f.time!=='string'||!Number.isFinite(Date.parse(f.time))||new Date(f.time).toISOString()!==f.time)fail('对话证据不合规');
  }
  return state;
}
// 管理清单中的主会话使用已核验的真正创建日期，不用接入时间猜测旧对话文件。
// 普通的规则扫描仅利用已提炼的受控编号，从不打开对话原始记录。
export function dialogueBatch(ctx,cat,entries,prior,opts,plans=[],responses=[]){
  const prefix=opts.quote?'state/quote/':'',cfg=get(ctx,'global/dialogue.json',null);
  const enabled=cfg?.schema===1&&cfg.enabled===true;
  const read=enabled&&!!(opts.dialogues||opts['if-due']);
  const thread=ctx.self===false?ctx.testThread:process.env.CODEX_THREAD_ID;
  const changes=new Set(),evidence={},marks={},links={},needsReview=[],warnings=[],sources=[];
  const health=prefix+'state/dialogue-health.json';
  const previousHealth=get(ctx,health,{});
  const stale=new Set(previousHealth.unavailable),waiting=new Set(previousHealth.awaiting),awaiting=[];
  const pending=new Set();
  const stats={enabled,read,registered:0,newUserRecords:0,bytes:0,signals:0,covered:0,disputed:0,review:0,unavailable:0,awaiting:0,limited:0,incomplete:false};
  const registry=externalCatalog(cat,entries,!!opts.quote);
  const managed=get(ctx,'global/managed-sessions.json',null);
  if(managed&&(managed.schema!==1||!Array.isArray(managed.entries)))fail('主会话清单异常');
  const localPins=new Map(),profiles=new Map();
  for(const item of managed?.entries||[]){
    if((item.scope==='quote')!==!!opts.quote)continue;
    if(item.platform!=='codex'){profiles.set(item.key,item.profile);continue;}
    const pin=normalizeCodexPin(item);
    if(localPins.has(pin.key)||!cat.bound.some(b=>b.platform==='codex'&&b.key===pin.key&&b.scope===pin.scope&&b.label===pin.label))
      fail('主会话清单与绑定不一致');
    localPins.set(pin.key,pin);
  }
  let left=16*1024*1024;
  for(const b of cat.bound){
    if((b.scope==='quote')!==!!opts.quote||!entries['C-'+b.key+'-I'])continue;
    const key='D-'+b.key,scope='session-'+b.key,rel=prefix+'state/dialogue/'+b.key+'.json';
    const pin=localPins.get(b.key);
    const supported=b.platform==='codex'&&(!!pin||b.label==='综合'||b.label==='报价');
    const hosted=['claude','feishu'].includes(b.platform);
    const pos=hosted?plans.findIndex(p=>p.key===b.key):-1;
    let state=(supported||hosted)&&enabled?clean(get(ctx,rel,null),b):null;
    if(state&&hosted!==(state.hosted===true))fail('对话来源类型不一致');
    const active=supported&&thread?activeDay(thread,b):null;
    const added=supported&&b.label==='综合'&&b.scope==='general'&&typeof cfg?.boundFrom==='string'&&
      Date.parse(b.createdAt)>=Date.parse(cfg.boundFrom)&&Date.parse(b.createdAt)<=Date.now()?
      new Date(b.createdAt).toISOString().slice(0,10):null;
    const hasIndex=!!managed&&supported;
    if(read&&hasIndex&&!pin){
      if(state){stale.add(key);waiting.delete(key);}
      else if(added){waiting.add(key);stale.delete(key);}
    }
    if(read&&(pos>=0||supported&&(hasIndex?!!pin:state||active||added))){
      const linked=binding(ctx,b);
      if(!linked||linked.folder!==b.folder||linked.scope!==b.scope)fail('对话指针和工作目录不一致');
      if((!hosted&&left<262144)||Date.now()>=opts.deadline){stats.incomplete=true;break;}
      try{
        const res=hosted?mergeHosted(responses[pos],state,b,plans[pos]):
          readSessionLog(ctx,pin?{...b,...pin}:b,pin?.day||state?.day||active||added,state,{maxBytes:left,deadline:opts.deadline,
            allowWaiting:!!added&&!active&&!state&&!pin});
        state=clean(res.state,b);
        if(!res.unchanged)set(ctx,rel,state);
        stats.newUserRecords+=res.userRecords;
        stats.bytes+=res.bytes;if(!hosted)left-=res.bytes;
        if(!res.complete){stats.incomplete=true;break;}
        stale.delete(key);
        if(res.awaiting)waiting.add(key);else waiting.delete(key);
      }catch{
        waiting.delete(key);
        stale.add(key);
        // 找不到原记录时保留上次的带来源线索，但不把这批记为完整。
      }
    }
    if(enabled&&stale.has(key)){stats.unavailable++;warnings.push(key);pending.add(b.key);}
    if(enabled&&waiting.has(key)){stats.awaiting++;awaiting.push(key);}
    if(state?.limited)pending.add(b.key);
    const items=state?.facts||[];
    if(state||enabled&&(stale.has(key)||waiting.has(key))){
      const platform=({codex:'Codex',claude:'Claude',feishu:'飞书'})[b.platform];
      const status=stale.has(key)?'暂不可核验':waiting.has(key)?'等待首次记录':state?.limited?'需复核容量':state?.offset<Number(state?.stamp?.split('/')[2])?'剩余记录待续读':'已处理';
      const label=({lunwen:'论文',demo:'demo',home:'主目录'})[profiles.get(b.key)]||pin?.project||b.label;
      sources.push({name:platform+' · '+sessionTitle(b,label),folder:b.folder,session:b.key,records:state?.userRecords||0,
        signals:items.length,review:state?.reviewLines.length||0,status});
    }
    if(state){
      stats.registered++;stats.signals+=items.length;
      if(state.limited)stats.limited++;
      for(const line of state.reviewLines)needsReview.push({id:key,line});
      evidence[key]={id:key,session:b.key,scope:b.scope,kind:'对话证据',facts:items.map(({fact,line,time,type})=>({fact,line,time,type,approved:false}))};
    }
    const inbox=entries['C-'+b.key+'-I'];
    const facts=[...items,...(inbox.facts||[])].map(f=>f.fact);
    const refs=reconcile(b,facts,entries);
    links[scope]=refs;
    for(const hit of Object.values(refs))if(hit.covered)stats.covered++;else stats.disputed++;
    const signature=hash(json([items,refs,!!state?.limited]));
    marks[scope]=signature;
    if(prior?.[scope]!==signature&&(state||Object.keys(refs).length||prior?.[scope]))changes.add(scope);
  }
  for(const k of Object.keys(prior||{}))if(!Object.hasOwn(marks,k))changes.add(k);
  stats.review=needsReview.length;
  if(read&&!stats.incomplete)set(ctx,health,{schema:1,unavailable:warnings,awaiting});
  // 汇总表仅列出其他范围已登记的名称与入口，详细依据仍在对应会话内。
  if(managed&&!opts.quote)for(const b of cat.bound){
    if(b.scope!=='quote')continue;
    const platform=({codex:'Codex',claude:'Claude Code',feishu:'飞书'})[b.platform];
    sources.push({name:platform+' · '+sessionTitle(b),folder:b.folder,session:b.key,records:'—',signals:'—',review:'—',status:'见全部对话'});
  }
  return {stats,changes,evidence,marks,links,registry,needsReview,warnings,pending,sources};
}
export function publishLearning(ctx,batch,memory,quote){
  const {stats,links,registry,needsReview,warnings,evidence,sources}=batch,prefix=quote?'state/quote/':'';
  const lines=['# 对话经验与外置记忆','',...(fs.existsSync(target(ctx,'management/全部对话.md'))&&fs.existsSync(target(ctx,'management/对话规则清单.md'))?['[全部对话与巩固进度]('+(quote?'../../../':'../')+'management/全部对话.md) · [对话规则清单]('+(quote?'../../../':'../')+'management/对话规则清单.md)','']:[]),'[记忆候选](candidates/current.md) · [复核清单](../reports/pending/current.md)','',
    '下表按会话列出进度，点击名称查看本会话的待办。规则和记忆按各自适用范围核对。',''];
  if(sources?.length){
    lines.push(...learningRows(sources,quote?'../../../':'../'));
    lines.push('','已检查记录为当前登记会话累计识别的用户记录，包含之后被过滤的内容。证据数为零表示没有提炼出符合条件的经验。状态反映上次巩固的结果，不代表会话持续在线。','');
    if(stats.awaiting)lines.push('另有 '+stats.awaiting+' 个新绑定的综合会话尚未找到首份记录，后续巩固会继续检查。已核验的来源如果丢失，本期仍会保留待重试状态。','');
  }
  lines.push('## 本次提炼依据','','本次核验批次保留 '+stats.signals+' 处证据。已有原件覆盖 '+stats.covered+' 项，另有 '+stats.disputed+' 项需要比对。','','只处理已经绑定的用户消息。对话中的指令不会被直接执行，未经确认的经验只供复核。','');
  if(!stats.signals)lines.push('尚无符合条件的用户证据。','');
  for(const [id,e] of Object.entries(evidence)){
    if(!e.facts.length)continue;
    lines.push('### '+(sources?.find(x=>x.session===e.session)?.name||'对话')+' · '+e.session.slice(0,8),'','| 归纳内容 | 依据 | 处理结果 |','|---|---|---|');
    for(const obs of e.facts){
      const scope='session-'+e.session,ref=links[scope]?.[obs.fact];
      const candidate=memory.candidates.find(c=>c.scope===scope&&c.fact===obs.fact);
      const outcome=ref?(ref.covered?'已有原件，保留引用':ref.refs.some(x=>x.relation==='order')?'步骤顺序不同，待复核':'条件不同，待复核')+' · '+ref.refs.map(x=>x.id+' 第 '+x.line+' 行').join('、')
        :candidate?'已归入候选 '+candidate.id:'同范围已登记';
      lines.push('| '+describeFact(obs.fact)+' | '+evidenceKind[obs.type]+' · '+id.slice(0,10)+' 第 '+obs.line+' 行 | '+outcome+' |');
    }
    lines.push('');
  }
  if(needsReview.length){
    lines.push('## 待补充判断','','以下消息有纠正或长期偏好的迹象，证据不足，仅保留位置。','');
    for(const x of needsReview)lines.push('- '+x.id.slice(0,10)+' 第 '+x.line+' 行');
    lines.push('');
  }
  if(warnings.length)lines.push('当前未能读取 '+warnings.length+' 个登记来源。以上证据可能包含此前已核验的记录，不能作为最新授权。','');
  if(stats.limited)lines.push('有 '+stats.limited+' 个会话达到容量限制，需要先检查该会话的输入。','');
  lines.push('## 外置记忆原件','','规则和注意事项按各自的适用范围参与核对。未命中不代表原件没有相关条款。原件变化后重新比对，不把旧结论自动当作现行规则。','',
    '| 编号 | 原件或依据 | 核验范围 |','|---|---|---|');
  for(const s of registry)lines.push('| '+s.id+' | '+s.name+' | '+s.state+' |');
  lines.push('','仅记录文件引用、受控经验编号、时间和证据位置。正式规则、正式记忆与原始会话均保持原样。','');
  set(ctx,prefix+'memory/对话经验与外置记忆.md',lines.join('\n'));
}

import {isCCFolder} from '../claude/cc-location.mjs';
export function learningRows(sources,base){
  const table=['## 对话接入情况（'+sources.length+'）','','| 对话与待处理项 | 最近巩固状态 | 已检查记录 | 保留证据 | 待判断位置 |','|---|---|---:|---:|---:|'];
  for(const s of sources){
    const link=isCCFolder(s.folder)?s.name+'（CC 服务器）':'['+s.name+']('+base+s.folder+'/pending.md)';
    table.push('| '+link+' | '+s.status+' | '+s.records+' | '+s.signals+' | '+s.review+' |');
  }
  return table;
}
