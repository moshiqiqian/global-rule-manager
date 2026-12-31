import {isLedger,ledgerInfo} from './automation/ledger.mjs';
import {readGroups} from './memory/group-sync.mjs';
import {extraIds} from './sessions/groups.mjs';
import {devMember,devIds} from './engine/dev-quality.mjs';
import {get,main,parse,paths,fail,hash,json} from './engine/core.mjs';
import {sessionLocator,isHostedCC,ccPath} from './claude/cc-location.mjs';
import {sessionTitle} from './sessions/session-identity.mjs';
import {route} from './init-session.mjs';
import {resolveBinding,isManager} from './catalog/access.mjs';
import {fileOf} from './catalog/catalog.mjs';
import {remoteSource,serverConfig,serverPlugins,recentServerView} from './server/server-catalog.mjs';
import {topics,modes,factLabels} from './engine/policy.mjs';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url'
import {localRequest} from './engine/local-request.mjs'
import {localLessons} from './memory/local-lessons.mjs'

import {loadLookups} from './catalog/lookups.mjs';
import {toolMap} from './catalog/tool-map.mjs';
import {expiryState} from './catalog/changes.mjs';
import {describeFact} from './engine/experience.mjs';
import {quoteDocuments} from './quote-documents.mjs';
function validLocal(ctx,src){
  try{
    const t01=isLedger(src),st=t01?ledgerInfo(ctx.desktop):fs.statSync(fileOf(ctx,src),{bigint:true});
    return st.isFile()&&(t01||st.nlink===1n)&&st.size<=1048576n&&src.stamp===[st.mtimeNs,st.ctimeNs,st.size,st.ino].join('/');
  }catch{return false;}
}
function applicable(r,b){
  if(r.scope==='feishu'&&b.platform!=='feishu')return false;
  if([r.scope,r.declared].includes('quote')&&b.scope!=='quote')return false;
  if(r.declared==='codex'&&b.platform!=='codex'||r.declared==='claude'&&b.platform==='codex'||r.declared==='feishu'&&b.platform!=='feishu')return false;
  return true;
}
export function resolve(ctx,o={}){
  const b=resolveBinding(ctx,o);
  if(!b)fail('当前对话未绑定，请先运行 init-session.mjs');
  if(o.topic&&!Object.hasOwn(topics,o.topic))fail('未知主题');
  const config=b.platform!=='codex'?serverConfig(ctx):null;
  const view=recentServerView(ctx,config,b.scope==='quote'?'state/quote/':'');
  if(o.seen!==undefined&&(typeof o.seen!=='string'||!/^[0-9a-f]{32}$/.test(o.seen)))fail('当前上下文的索引标识无效');
  const task=['晨报','每日工作早报'].includes(o.task)?'早报':o.task;
  const map=o.map||task?toolMap(ctx,b,config,view,task):undefined;
  // 供任务查阅，不把两个原件并入普通会话的生效规则、经验或权限。
  const references=o.task==='报价'||o.topic==='quote'?quoteDocuments(ctx):undefined;
  const remoteSkills=serverPlugins(config),local=[],remote=[];
  for(const name of o.skill?o.skill.split(','):[]){
    const hit=remoteSkills.find(p=>p.id===name||p.name===name);
    if(hit)remote.push(hit.id);
    else if(b.platform==='codex')local.push(name);
    else fail('当前平台未登记该技能');
  }
  const schedule=task==='定时任务'||task==='早报'||o.topic==='schedule';
  const ids=[...new Set([...route(ctx,b,local,!!o.management),...remote,...(schedule?['T01']:[])])];
  const groups=readGroups(ctx,b,!!o.lessons);
  const lookup=loadLookups(ctx,b,ids);
  const inventory=lookup.items;
  if(ids.includes('T01')&&!inventory.some(s=>s.id==='T01')){
    inventory.push({id:'T01',name:'定时任务清单',locator:'desktop:注意事项/通用/定时任务清单.md',status:'pending'});
  }
  // 新原件在下次扫描前也能按登记路径直接查阅，旧索引不能充当正文。
  for(const group of groups)for(const d of group.documents){
    if(ids.includes(d.id)&&!inventory.some(item=>item.id===d.id))
      inventory.push({...d,status:d.version?'pending':'missing'});
  }
  for(const [suffix,file,name] of [['','RULES.md','对话规则'],['-M','memory.md','对话记忆']]){
    const id='C-'+b.key+suffix;
    if(!inventory.some(s=>s.id===id))inventory.push({id,name,locator:sessionLocator(b,file),status:'ready'});
  }
  const done=new Set(get(ctx,'global/reviews.json',{items:[]}).items.filter(r=>(r.domain||'general')===b.scope&&['resolved','dismissed','accepted-exception'].includes(r.decision)).map(r=>r.id));
  const rows=[],seen=new Set(),versions=[];
  const lessons=o.lessons?{confirmed:[],candidates:[],external:[],pendingRefresh:true}:undefined;
  for(const src of inventory){
    if(!src.locator||src.kind==='记忆收件箱'||src.status==='cache')continue;
    const e=src.stamp?src:null;
    let current=false;
    const fromServer=remoteSource(src)&&!ctx.server;
    if(fromServer){
      const record=view?.sources?.[src.id];
      current=!!(e&&view?.connected&&record?.status==='ready'&&record.stamp===e.stamp);
    }else if(e)current=validLocal(ctx,src);
    if(lessons&&current&&src.id==='C-'+b.key+'-M'&&e.memory){
      lessons.confirmed=e.memory.approved.filter(k=>Object.hasOwn(factLabels,k)).map(k=>factLabels[k]);
      const inbox=view?.sources?.['C-'+b.key+'-I'];
      const ok=!e.memory.needsVerification&&(isHostedCC(b)
        ?inbox?.status==='ready'&&inbox.stamp===e.memory.inboxStamp
        :validLocal(ctx,{locator:sessionLocator(b,'inbox.md'),stamp:e.memory.inboxStamp}));
      lessons.pendingRefresh=!ok;
      if(ok)lessons.candidates=e.memory.hints.filter(x=>!done.has(x.id)&&describeFact(x.fact)).map(x=>({
        id:x.id,summary:describeFact(x.fact),review:x.review,authorizesAction:false
      }));
    }
    if(current)seen.add(src.id);
    versions.push([src.id,current?e.stamp:null]);
    const historical=src.id==='G03'&&src.locator==='center:通用规则与资料索引（上次核验）.md';
    const pins=(current&&!historical?e.pins:[]).filter(r=>applicable(r,b)&&(!o.topic||r.topic===o.topic)).map(r=>({line:r.line,topic:r.topic,summary:topics[r.topic]+' · '+modes[r.mode]}));
    const status=current?(historical?'上次核验':fromServer?'上次核验':'已索引'):src.status==='offline'?'未连接':src.status==='blocked'?'已阻止':src.status==='missing'?'未找到':'待更新';
    if(lessons&&([...devIds,...extraIds,'G01','G02','G03','F01','Q01','Q02','C-'+b.key].includes(src.id)||/^(?:A|M)-/.test(src.id)))
      lessons.external.push({id:src.id,name:src.name,status});
    if(!o.topic||pins.length||!current||src.id==='T01'&&schedule)rows.push({id:src.id,name:src.name,ref:src.locator,status,
      ...(fromServer&&current?{checkedAt:view.checkedAt}:{}),...(src.id==='T01'||src.id==='H01'||historical?{authorizesAction:false}:{}),...(historical?{historical:true,originalMissing:true}:{}),pins});
  }
  if(lessons&&groups.some(g=>g.pendingRefresh))lessons.pendingRefresh=true;
  if(lessons&&devMember(b)&&!devIds.every(id=>seen.has(id)))lessons.pendingRefresh=true;
  if(lessons&&b.scope==='quote'&&!['Q01','Q02'].every(id=>seen.has(id)))lessons.pendingRefresh=true;
  if(lessons&&(lessons.pendingRefresh||lessons.external.some(x=>!['已索引','上次核验'].includes(x.status)))){
    lessons.candidates=[];lessons.pendingRefresh=true;
  }
  const issues=inventory.flatMap(e=>e.findings||[]).filter(x=>!done.has(x.id)&&(!o.topic||o.topic===x.topic)&&x.refs.every(r=>seen.has(r.id)&&applicable(r,b))).map(x=>({id:x.id,kind:x.kind,topic:topics[x.topic]}));
  const overrides=get(ctx,'global/overrides.json',{confirmed:[]}).confirmed.filter(x=>seen.has(x.higher)&&seen.has(x.lower)&&Object.hasOwn(topics,x.topic)).map(x=>({higher:x.higher,lower:x.lower,topic:x.topic}));
  const limited=groups.some(g=>g.pendingRefresh)||!lookup.available||!!lessons?.pendingRefresh||!!references?.some(r=>!r.version)||rows.some(x=>!['已索引','上次核验'].includes(x.status))||[...remote,...ids.filter(k=>k.startsWith('P-'))].some(id=>!seen.has(id));
  const expiries=expiryState(inventory.filter(x=>seen.has(x.id))).filter(x=>applicable(x,b));
  const managed=!!o.target;
  const rulings=get(ctx,'global/rulings.json',{items:[]}).items.map(r=>r.text);
  const contextKey=limited?null:hash(json([b.platform,b.key,b.scope,managed,ids,o.topic||'',versions,rows,overrides,issues,rulings,map,lessons,expiries,references,groups])).slice(0,32);
  // 只有调用方确知前一份结果仍在当前上下文且显式回传标识，才省略本次重复的条目。
  // 不从历史、会话目录或其他线程恢复该标识。
  const reused=!!contextKey&&o.seen===contextKey;
  return {session:sessionTitle(b)+'-'+b.key.slice(0,8),title:sessionTitle(b),scope:b.scope,folder:isHostedCC(b)?'server:'+ccPath(b.key):b.folder,scopeIds:ids,items:reused?[]:rows,
    ...(!reused&&rulings.length?{rulings}:{}),
    ...(references&&!reused?{quoteDocuments:references}:{}),
    ...(groups.length&&!reused?{groups}:{}),...(managed?{managed:true}:{}),...(o.management&&isManager(ctx)?{management:{access:'all-sessions',index:'management/全部对话.md',scopes:['general','quote']}}:{}),
    ...(map&&!reused?{map}:{}),...(lessons&&!reused?{lessons}:{}),overrides,issues,expiries,limited,bodyReads:0,contextKey,reused,omitted:reused?rows.length:0};
}
main(import.meta.url,()=>{
  const localRead=localRequest(process.argv.slice(2),fileURLToPath(import.meta.url))
  if(localRead)return localLessons(parse(undefined,['local','lessons'],['workspace','manager','document','expect']),localRead)
  return resolve(paths(),parse(undefined,['management','map','lessons'],['platform','session','target','topic','skill','task','seen']))
})
