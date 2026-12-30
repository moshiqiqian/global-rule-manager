import {extraScopes,groupDocs,grouped,groupRoster,roles} from '../sessions/groups.mjs';
import {externalDoc,externalFolders} from '../engine/external-paths.mjs';
import {devDocs,devMember,devScope} from '../engine/dev-quality.mjs';
import fs from 'node:fs';
import {baseFolder,sessionLocator,codexFeishu,claudeFeishu} from '../claude/cc-location.mjs';
import {sessionTitle,platformName} from '../sessions/session-identity.mjs';
import {folderFor} from '../sessions/session-folders.mjs';
import path from 'node:path';
import {projectStatus,serverConfig,serverPlugins,recentServerView} from '../server/server-catalog.mjs';
import {day,dirEntries,get,idFor,readJSON,noLinks,skill,safeID,set,sortID,target,fail} from '../engine/core.mjs';

import {localLineage} from './local-lineage.mjs';
const standard=()=>readJSON(path.join(skill,'references','lineage.json'));
// 业务归属决定默认路由。两个原件另有面向所有对话的按需查阅入口。
export const isQuoteDocument=id=>id==='Q01'||id==='Q02';
export function quoteDocumentSources(){
  const rows=standard().nodes.filter(s=>isQuoteDocument(s.id));
  if(rows.length!==2||new Set(rows.map(s=>s.id)).size!==2||rows.some(s=>
      s.scope!=='quote'||s.kind!=='规则'||s.locator!==externalDoc(s.id).locator||s.name!==externalDoc(s.id).name))
    fail('请核对报价原件登记');
  return rows;
}
const safeName=s=>safeID(s)&&!/^(?:auth|credential|token|password|private|secret|debug)(?:[-_.]|$)/i.test(s);
const list=(ctx,base,rel='')=>dirEntries(noLinks(path.join(base,rel),base)).filter(d=>d.isDirectory()&&!d.isSymbolicLink()&&safeName(d.name)).map(d=>d.name);
export function bootstrap(ctx){
  const catalog=standard();
  const {nodes,scopes,groups,devices,channels,sharedForwardPort,skillInventoryDate,skillInventory}=catalog;
  if(ctx.self===false)for(const entry of devices)entry.user='fixture-user';
  set(ctx,'global/sources.json',{schema:1,nodes,skillInventoryDate,skillInventory},true);
  set(ctx,'global/scopes.json',{schema:1,scopes,groups,devices,channels,sharedForwardPort},true);
  set(ctx,'global/overrides.json',{schema:1,confirmed:[]},true);
  set(ctx,'global/routes.json',{schema:1,common:['G03'],codex:['G01'],claude:['G02','G04','M01'],feishu:['G02','G04','M01','F01'],quote:['Q01','Q02','S04'],management:['S02','H01','T01'],session:['C01','M02']},true);
  set(ctx,'global/reviews.json',{schema:1,items:[]},true);
  set(ctx,'global/dialogue.json',{schema:1,enabled:false},true);
  set(ctx,'global/consolidation.json',{schema:1,timezone:'Asia/Shanghai',periodDays:1,localTime:'00:00',anchorDate:day(1)},true);
  set(ctx,'global/memory-allowlist.json',{schema:1,claude:['MEMORY.md'],codex:[]},true);
  for(const rel of [...externalFolders,'conversations/codex',baseFolder(ctx,'claude'),claudeFeishu,'state/locks','state/bindings','reports/conflicts','reports/pending','plugins','memory/candidates'])
    fs.mkdirSync(target(ctx,rel),{recursive:true});
}
import {isLedger,ledgerInfo,ledgerPath} from '../automation/ledger.mjs';
export function fileOf(ctx,source){
  if(isLedger(source))return ledgerPath(ctx.desktop);
  const loc=source.locator||'';
  const colon=loc.indexOf(':'),root=loc.slice(0,colon),rest=loc.slice(colon+1);
  if(!['desktop','codex','native','server','center','project','skill'].includes(root)||!rest||rest.includes(':')||rest.includes('..')||path.isAbsolute(rest))fail('非法来源位置');
  const base=root==='skill'?skill:ctx[root];
  if(!base)return null;
  return noLinks(path.join(base,rest),base);
}
export function probe(ctx,s){
  if(!s.locator)return {...s,status:['外部插件','频道','技能链接'].includes(s.kind)?'registered':'group'};
  if(s.locator.startsWith('server:')&&!ctx.server)return {...s,status:'offline'};
  try{
    if(isLedger(s))return {...s,status:ledgerInfo(ctx.desktop,true)?'ready':'missing'};
    const file=fileOf(ctx,s),info=file?fs.statSync(file,{throwIfNoEntry:false}):null;
    if(!info) return {...s,status:'missing'};
    if(s.kind==='记忆目录')return {...s,status:info.isDirectory()?'group':'blocked'};
    if(!info.isFile()||info.nlink>1||info.size>1024*1024)return {...s,status:'blocked'};
    const status=s.cacheOnly?'cache':s.scope==='quote'?'restricted':'ready';
    return {...s,status};
  }catch{return {...s,status:'blocked'};}
}
function plugins(ctx,inventory){
  const result=[];
  const host=get(ctx,'plugins/observed.json',{ids:[]});
  const observed=new Set(host.ids),disabled=new Set(host.disabled||[]);
  function add(parent,base,folder,owner,label,version,available=true,desktop=false){
    const id='P-'+idFor([owner,version,label].join('/')).slice(0,14);
    if(observed.has(id))available=true;
    if(disabled.has(id))available=false;
    const prefix=base+':'+(folder?folder+'/':'');
    const isQuote=/(?:^|[./_-])(?:inquiry-quote|quote|sample-flight-quote)(?:$|[./_-])/i.test(owner+'/'+label);
    const desc={id,name:label,owner,version,kind:'技能',parent,scope:isQuote?'quote':desktop?'desktop-skill':'plugin',group:isQuote?'quote':'plugins',relation:desktop?'桌面唯一源':available?'已登记技能':'仅发现缓存',cacheOnly:!available,locator:prefix+'SKILL.md'};
    const item=probe(ctx,desc);
    if(item.status==='missing')return;
    result.push(item);
    for(const suffix of ['AGENTS.md','CLAUDE.md','RULES.md','memory.md','references/rules.md']){
      const child=probe(ctx,{...desc,name:label+' / '+suffix,id:id+'-'+idFor(suffix).slice(0,6),kind:suffix==='memory.md'?'记忆':'技能规则',parent:id,plugin:id,locator:prefix+suffix});
      if(child.status!=='missing')result.push(child);
    }
  }
  const cache='plugins/cache';
  for(const vendor of list(ctx,ctx.codex,cache)){
    for(const pack of list(ctx,ctx.codex,cache+'/'+vendor)){
      for(const v of list(ctx,ctx.codex,cache+'/'+vendor+'/'+pack)){
        const folder=[cache,vendor,pack,v,'skills'].join('/');
        for(const n of list(ctx,ctx.codex,folder))
          add('S01','codex',folder+'/'+n,vendor+'/'+pack,n,v,inventory[vendor]?.[pack]===v);
      }
    }
  }
  for(const n of list(ctx,ctx.codex,'skills/.system'))add('S01','codex','skills/.system/'+n,'system',n,'system',inventory.system.includes(n));
  for(const n of list(ctx,ctx.codex,'skills'))if(n!=='global-rule-manager')add('S01','codex','skills/'+n,'user',n,'local',false);
  for(const n of list(ctx,ctx.native))add('S01','native',n,'orca',n,'native',n==='orca-chat-visuals');
  for(const n of ['sample-policy','sample-timesheet'])add('S02','desktop','工作积累/skill/'+n,'desktop',n,'local',true,true);
  if(ctx.self!==false)add('S01','skill','','current','global-rule-manager','local');
  // 当主机明确指出同一技能的实际版本时，旧的登记基线只保留文件信息。
  // 主机没有列出的其他工具继续保留自身的登记依据。
  const observedOwners=new Set(result.filter(s=>s.kind==='技能'&&observed.has(s.id)&&!disabled.has(s.id)).map(s=>s.owner+'/'+s.name));
  const replaced=new Set(result.filter(s=>s.kind==='技能'&&!observed.has(s.id)&&observedOwners.has(s.owner+'/'+s.name)).map(s=>s.id));
  for(const item of result)if(replaced.has(item.plugin||item.id)){
    item.cacheOnly=true;item.relation='仅发现缓存';
    if(['ready','restricted'].includes(item.status))item.status='cache';
  }
  return result.sort(sortID);
}
export function sessions(ctx){
  const found=[];
  const roots=['codex','claude','feishu'].map(platform=>[platform,baseFolder(ctx,platform)]);
  roots.push(['codex',codexFeishu]);
  const seen=new Set();
  for(const [platform,base] of roots){
    for(const dir of dirEntries(target(ctx,base))){
      if(!dir.isDirectory()||dir.isSymbolicLink()||!/-(?:[0-9a-f]{8}|[0-9a-f]{12}|[0-9a-f]{20})$/.test(dir.name))continue;
      const folder=base+'/'+dir.name;
      const o=get(ctx,folder+'/scope.json',null);
      if(!o)continue;
      if(o.platform!==platform||!['general','quote'].includes(o.scope)||folderFor(o,dir.name,ctx)!==folder||
         (o.label==='报价')!==(o.scope==='quote'))fail('对话范围记录不合法');
      if(seen.has(o.key))fail('同一稳定编号出现多个档案，保留原件等待核对');
      seen.add(o.key);
      found.push({...o,folder});
    }
  }
  const roster=groupRoster(ctx);
  return found.map(b=>grouped(b,roster)).sort((a,b)=>a.key.localeCompare(b.key));
}
function originalOrReference(ctx,s){
  const source=probe(ctx,s);
  if(s.id!=='G03'||source.status!=='missing')return source;
  const pin=get(ctx,'global/verified-reference.json',null);
  if(pin?.schema!==1||pin.source!==s.id||!/^[0-9a-f]{64}$/.test(pin.digest))return source;
  const historical=probe(ctx,{...s,locator:'center:通用规则与资料索引（上次核验）.md',name:'通用规则与资料索引（上次核验）',relation:'桌面原件缺失，仅供历史比对',referenceHash:pin.digest});
  return historical.status==='ready'?historical:source;
}
export function catalog(ctx){
  const saved=get(ctx,'global/sources.json');
  const standardDoc=standard();
  const {nodes:base,adaptation}=localLineage(ctx.center,standardDoc,saved);
  if(JSON.stringify(saved.nodes)!==JSON.stringify(base))fail('登记的来源与安全范围不符');
  const sources=base.map(s=>originalOrReference(ctx,s));
  const config=serverConfig(ctx);
  if(config)sources.push(...serverPlugins(config));
  const rows=plugins(ctx,saved.skillInventory);
  const bound=sessions(ctx);
  if(bound.some(devMember))for(const d of devDocs){
    sources.push(probe(ctx,{...d,scope:devScope,platform:'codex',kind:'规则',group:'codex',parent:'G01',relation:'开发、质检共同维护'}));
  }
  for(const team of extraScopes)if(bound.some(b=>b.groupRoles?.[team]))for(const d of groupDocs(team)){
    sources.push(probe(ctx,{...d,scope:team,platform:'codex',kind:'规则',group:'codex',parent:'G01',relation:'主从对话共用'}));
  }
  const mem=get(ctx,'global/memory-allowlist.json');
  for(const platform of ['claude','codex']){
    for(const name of mem[platform]||[]){
      if(!safeName(name)||!/^[-_.a-zA-Z0-9]+\.md$/.test(name)||name==='feishu-conversation-rules.md')continue;
      const isClaude=platform==='claude';
      sources.push(probe(ctx,{id:'M-'+idFor(platform+name),name,kind:'记忆',scope:platform,parent:isClaude?'M01':'G01',group:platform,relation:'明确登记的记忆文件',locator:(isClaude?base.find(s=>s.id==='M01').locator:'codex:memories/')+name}));
    }
  }
  for(const [loc,scope,label] of [['codex:AGENTS.override.md','codex','Codex 用户覆盖文件'],['project:AGENTS.md','codex','工作区规则'],['project:综合/AGENTS.md','general-project','综合项目规则'],['project:报价/AGENTS.md','quote','报价项目规则']]){
    const row=probe(ctx,{id:'A-'+idFor(loc),locator:loc,scope,name:label,parent:'G01',kind:'规则',group:'codex',relation:'按项目范围查阅'});
    if(row.status!=='missing')sources.push(row);
  }
  for(const b of bound){
    const id='C-'+b.key;
    const desc={platform:b.platform,session:b.key,...(roles(b).length?{teams:roles(b)}:{}),...(devMember(b)?{sharedMemory:devScope}:{}),scope:b.scope==='quote'?'quote':'session',label:b.label,group:'sessions',relation:'对话独有',name:(b.platform==='feishu'?'Claude Code · 飞书':b.section==='飞书'?'Codex · 飞书':platformName[b.platform])+' · '+sessionTitle(b)};
    for(const [suffix,file,kind] of [['','RULES.md','对话规则'],['-M','memory.md','记忆'],['-I','inbox.md','记忆收件箱']]){
      sources.push(probe(ctx,{...desc,id:id+suffix,parent:suffix?id:'C01',kind,locator:sessionLocator(b,file),name:desc.name+(suffix?' / '+kind:'')}));
    }
  }
  // 旧端缓存按来源编号登记。定位变化后不能把旧目录的已连接状态挂到新定位上。
  const view=recentServerView(ctx,config);
  const moved=adaptation?.request.changes.some(c=>c.id==='M01');
  const affected=s=>moved&&(s.id==='M01'||s.parent==='M01');
  const all=[...sources.map(s=>!config?s:projectStatus(s,affected(s)?null:view)),...rows];
  if(new Set(all.map(s=>s.id)).size!==all.length)fail('发现重复来源标识');
  if(adaptation&&localLineage(ctx.center,standard(),saved).adaptation?.proof!==adaptation.proof)fail('本机适配读取期间已变化');
  return {all,bound,plugins:rows};
}
export function recordInventory(ctx,cat){
  set(ctx,'plugins/index.json',{schema:1,items:cat.plugins});
  const compact=cat.plugins.filter(p=>p.kind==='技能'&&['ready','restricted'].includes(p.status)).map(p=>({id:p.id,name:p.name,owner:p.owner,quote:p.scope==='quote'}));
  set(ctx,'global/skills.json',compact);
  set(ctx,'state/inventory.json',{schema:1,items:cat.all});
}
