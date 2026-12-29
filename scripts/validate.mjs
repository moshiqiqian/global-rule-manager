import {protectDevelopment} from './sessions/development.mjs';
import {developmentCheck} from './reports/development-check.mjs';
import {extraScopes,definitions} from './sessions/groups.mjs';
import {devScope,devIds,devMember} from './engine/dev-quality.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {main,paths,get,hash,target,skill,readJSON,safeID,dirEntries} from './engine/core.mjs';
import {isHostedCC,archiveFiles} from './claude/cc-location.mjs';
import {catalog} from './catalog/catalog.mjs';
import {model} from './lineage.mjs';
import {normalize} from './claude/cc-review.mjs';
import {collect} from './reports/alerts.mjs';
import {factLabels} from './engine/policy.mjs';
import {describeFact,evidenceKind} from './engine/experience.mjs';
import {periodStatus} from './automation/cadence.mjs';
import {withSchedule} from './automation/windows-schedule.mjs';
import {pinnedSessions} from './server/hosted-pins.mjs';
import {managerPolicy,isManager} from './catalog/access.mjs';
import {managedEntries} from './sessions/managed-registry.mjs';
import {binding} from './init-session.mjs';
import {serverConfig,serverTargets,recentServerView,remoteSource} from './server/server-catalog.mjs';

export function checkPage(html,expected){
  const payload=html.match(/<script id="payload" type="application\/json">([\s\S]*?)<\/script>/);
  assert(payload);
  const data=JSON.parse(payload[1]);
  assert.deepEqual(data,expected);
  const ids=data.rows.map(x=>x.id);assert.equal(ids.length,new Set(ids).size);
  assert(!/<script[^>]*\ssrc=|<iframe|<object|<link.+href=|http[s]?:\/\//i.test(html));
  assert(html.includes("default-src 'none'"));
  const code=html.match(/<script>([\s\S]*?)<\/script>/);
  assert(code);
  new vm.Script(code[1],{filename:'offline-lineage-script.js'}); // 只做语法检查，不执行界面脚本
  const domIDs=new Set([...html.matchAll(/ id="([a-zA-Z]+)"/g)].map(x=>x[1]));
  for(const m of code[1].matchAll(/el\('([a-zA-Z]+)'\)/g))assert(domIDs.has(m[1]));
  return data.rows.length;
}
function checkLinks(file){
  const body=fs.readFileSync(file,'utf8');
  const regex=file.endsWith('.html')?/href="([^"]+)"/g:/\]\(([^)]+)\)/g;
  for(const m of body.matchAll(regex)){
    if(/^https:\/\//.test(m[1]))continue;
    assert(fs.existsSync(path.resolve(path.dirname(file),m[1].split('#')[0])),'缺少本地文档');
  }
}
function checkCursor(cursor,b,pin){
  assert(cursor.key===b.key&&cursor.schema===1&&cursor.facts.length<=600&&cursor.reviewLines.length<=80);
  assert((b.platform!=='codex')===(cursor.hosted===true));
  if(pin)assert(cursor.profile===pin.profile&&(!pin.day||cursor.day===pin.day),'增量记录和登记不一致');
  assert(Number.isSafeInteger(cursor.userRecords)&&cursor.userRecords>=0&&cursor.userRecords<=cursor.lines);
  assert(Object.keys(cursor).every(k=>['schema','key','extractor','day','identity','stamp','tailKey','headerKey','offset',
    'lines','userRecords','filtered','facts','reviewLines','dropping','limited','hosted','profile'].includes(k)));
  for(const fact of cursor.facts){
    assert.deepEqual(Object.keys(fact).sort(),['fact','line','time','type']);
    assert(describeFact(fact.fact)&&Object.hasOwn(evidenceKind,fact.type)&&fact.line>0&&fact.line<=cursor.lines);
    assert.equal(new Date(fact.time).toISOString(),fact.time);
  }
}
// 以实际绑定和来源目录为准。只校验摘要无法发现被复制到另一分区后重新生成的索引。
function checkPartition(ctx,cat,quote,pins,cache,summary){
  const prefix=quote?'state/quote/':'',state=prefix+'state/',base=state+'lookup/';
  const bound=new Map(cat.bound.filter(b=>(b.scope==='quote')===quote).map(b=>[b.key,b]));
  const allowed=new Map(cat.all.filter(s=>s.scope==='quote'?quote:!quote||!s.session&&s.scope!=='general-project'&&s.scope!==devScope&&!extraScopes.includes(s.scope)).map(s=>[s.id,s]));
  assert(summary.complete&&summary.quote===quote&&Object.keys(cache.entries).length===summary.tracked);
  const checkpoint=get(ctx,state+'checkpoints.json');
  assert(checkpoint.complete&&checkpoint.completedGeneration===cache.generation);
  for(const key of Object.keys(cache.entries)){
    const entry=cache.entries[key],s=allowed.get(key);
    assert(safeID(key)&&s&&entry.id===key&&entry.scope===s.scope&&entry.session===s.session&&entry.locator===s.locator,'缓存来源跨范围或已失效');
    assert(entry.status===(s.scope==='quote'?'restricted':'ready')&&!entry.cacheOnly);
    assert(/^[a-f0-9]{64}$/.test(entry.hash));
    for(const r of entry.rules)assert(!('text' in r)&&!('body' in r));
    for(const r of entry.facts)assert(Object.hasOwn(factLabels,r.fact));
  }
  const manifest=get(ctx,base+'manifest.json');
  assert(manifest.schema===1);
  for(const file of dirEntries(target(ctx,base.slice(0,-1)))){
    if(file.name.endsWith('.json')&&file.name!=='manifest.json')
      assert(Object.hasOwn(manifest.hashes,file.name.slice(0,-5)),'存在未登记的查阅组');
  }
  const candidates=new Map(cache.memory.map(c=>[c.id,c]));
  for(const [scope,ids] of Object.entries(manifest.relations)){
    assert(ids.every(id=>allowed.get(id)?.scope===scope&&!allowed.get(id).session&&Object.hasOwn(manifest.hashes,id)),'查阅关系跨范围');
  }
  for(const [id,digest] of Object.entries(manifest.hashes)){
    assert(safeID(id)&&allowed.has(id),'查阅组跨范围或已失效');
    const bytes=fs.readFileSync(target(ctx,base+id+'.json'));
    assert(hash(bytes)===digest,'查阅索引摘要不符');
    const rows=JSON.parse(bytes);
    assert(Array.isArray(rows)&&rows.length);
    for(const row of rows){
      const s=allowed.get(row.id);
      assert(s&&s.scope===row.scope&&s.locator===row.locator&&s.name===row.name&&s.kind!=='记忆收件箱'&&
        id===(s.session?'C-'+s.session:s.plugin||s.id),'查阅条目不属于当前范围或分组');
      if(row.memory){
        assert(s.session&&s.kind==='记忆');
        for(const hint of row.memory.hints){
          const c=candidates.get(hint.id);
          assert(c&&c.scope==='session-'+s.session&&c.fact===hint.fact,'查阅提示不属于当前对话');
        }
      }
      for(const finding of row.findings)assert(finding.refs.every(r=>allowed.has(r.id)),'查阅依据跨范围');
    }
  }
  for(const key of bound.keys()){
    const id='C-'+key;
    assert(Object.hasOwn(manifest.hashes,id)&&['','-M','-I'].every(s=>cache.entries[id+s]?.session===key),'缺少对话独立索引');
  }
  if(quote)for(const id of ['Q01','Q02']){
    assert(cache.entries[id]?.scope==='quote'&&Object.hasOwn(manifest.hashes,id),'报价外置规则未核验');
  }
  const memory=get(ctx,prefix+'memory/index.json');
  assert(memory.schema===1&&memory.items.length===summary.candidates);
  for(const c of [...cache.memory,...memory.items]){
    assert(describeFact(c.fact));
    const session=c.scope.startsWith('session-')?c.scope.slice(8):null;
    if(session!==null)assert(bound.has(session),'记忆候选跨对话范围');
    for(const ref of c.sources){
      const s=allowed.get(ref.id);
      assert(session&&ref.id==='D-'+session||s&&(s.session?'session-'+s.session:s.plugin||s.scope)===c.scope,'记忆证据跨范围');
    }
    for(const ref of c.external||[])assert(allowed.has(ref.id),'外置记忆依据跨范围');
  }
  const health=get(ctx,state+'dialogue-health.json',{unavailable:[],awaiting:[]});
  const pending=new Set([...health.unavailable,...health.awaiting]);
  for(const id of pending)assert(id.startsWith('D-')&&bound.has(id.slice(2)),'对话状态跨范围');
  let processed=0;
  for(const file of dirEntries(target(ctx,state+'dialogue'))){
    if(!file.name.endsWith('.json'))continue;
    const key=file.name.slice(0,-5),b=bound.get(key);
    assert(b,'增量记录跨范围或未绑定');
    const cursor=get(ctx,state+'dialogue/'+file.name);
    checkCursor(cursor,b,pins.get(key));
    if(!cursor.limited&&!pending.has('D-'+key)&&cursor.offset===Number(cursor.stamp.split('/')[2]))processed++;
  }
  for(const name of ['memory/对话经验与外置记忆.md','memory/candidates/current.md','reports/conflicts/current.md','reports/pending/current.md'])checkLinks(target(ctx,prefix+name));
  return {sessions:bound.size,processed,awaiting:health.awaiting.length,unavailable:health.unavailable.length,tracked:summary.tracked};
}
export function validateManaged(ctx,cat=catalog(ctx),cache=get(ctx,'state/fingerprints.json'),summary=get(ctx,'state/summary.json')){
  // 普通验收与完整管理验收共享普通分区的校验，不加载报价缓存或全部对话清单。
  const policy=managerPolicy(ctx),authorized=isManager(ctx),fixed=pinnedSessions(ctx);
  let development;
  if(authorized&&(get(ctx,'global/session-groups.json',null)?.groups?.some(g=>g.id==='development')||
     get(ctx,'management/从对话派单表.json',null)?.rows?.some(r=>r.active&&!r.retired&&['开发','质检'].includes(r.project)))){
    const result=developmentCheck(ctx);
    assert(result.ok,'开发质检覆盖异常 '+result.passed+'/'+result.expected+' '+result.rows.filter(r=>r.errors.length).map(r=>r.key+' '+r.errors.join('、')).join(' ')+' 请运行专项核验');
    development={expected:result.expected,passed:result.passed};
  }
  const entries=authorized?managedEntries(ctx):[];
  const data=authorized?get(ctx,'global/managed-sessions.json',null):null;
  if(data)assert(policy&&entries.some(p=>p.key===policy.key)&&isDeepStrictEqual(data.entries,entries),'管理清单缺少管理者或包含未登记字段');
  const byKey=new Map(cat.bound.map(b=>[b.key,b]));
  assert(byKey.size===cat.bound.length,'对话编号重复');
  const pins=new Map([...fixed,...entries].map(p=>[p.key,p]));
  for(const p of pins.values()){
    const b=byKey.get(p.key);
    if(p.platform==='codex')assert((p.project==='飞书')===(b?.section==='飞书'),'飞书目录与 Codex 工作区不一致');
    assert(b&&b.platform===p.platform&&b.label===p.label&&b.scope===(p.scope||'general'),'登记与对话绑定不一致');
  }
  for(const dir of cat.bound){
    if(!authorized&&dir.scope==='quote')continue;
    assert(binding(ctx,dir)?.folder===dir.folder,'会话目录与绑定不一致');
    for(const file of archiveFiles){
      const stored=fs.existsSync(target(ctx,dir.folder+'/'+file));
      assert(stored===(!isHostedCC(dir)||file.endsWith('.json')),'会话文件位置与登记不符');
    }
    if(isHostedCC(dir)){
      assert(!fs.existsSync(target(ctx,'conversations/claude/'+dir.folder.split('/').at(-1))),'存在重复的桌面 CC 档案');
      const prefix=dir.scope==='quote'?'state/quote/':'';
      const view=recentServerView(ctx,serverConfig(ctx),prefix);
      for(const suffix of ['','-M','-I'])assert(view?.sources?.['C-'+dir.key+suffix]?.status==='ready','CC 会话资料未核验');
    }
    const ids=get(ctx,dir.folder+'/sources.json').ids;
    for(const team of extraScopes)assert(definitions[team].ids.every(id=>ids.includes(id)===!!dir.groupRoles?.[team]),'组内原件绑定不符');
    assert(devIds.every(id=>ids.includes(id)===devMember(dir)),'开发与质检共享来源绑定不符');
    if(dir.scope==='quote')assert(['Q01','Q02'].every(id=>ids.includes(id)),'报价路由不完整');
    else assert(ids.every(id=>!['Q01','Q02','S04'].includes(id)),'普通路由混入报价来源');
  }
  const general=checkPartition(ctx,cat,false,pins,cache,summary);
  const quote=authorized&&fs.existsSync(target(ctx,'state/quote/state'))?
    checkPartition(ctx,cat,true,pins,get(ctx,'state/quote/state/fingerprints.json'),get(ctx,'state/quote/state/summary.json')):null;
  if(authorized){
    assert(!fs.existsSync(target(ctx,'conversations/feishu')),'旧版飞书目录尚未核验');
    const entry=target(ctx,'conversations/claude/服务器档案.md');
    if(fs.existsSync(entry))checkLinks(entry);
    const page=target(ctx,'management/全部对话.md');
    if(fs.existsSync(page))checkLinks(page);
    const rules=target(ctx,'management/对话规则清单.md');
    if(fs.existsSync(rules))checkLinks(rules);
  }
  return {development,enabled:!!policy,daily:!!policy?.daily,authorized,additional:authorized?entries.length:null,general,quote};
}
export function validate(ctx){
  if(isManager(ctx))protectDevelopment(ctx);
  const def=fs.readFileSync(path.join(skill,'SKILL.md'),'utf8');
  assert(def.startsWith('---'));assert.match(def,/name: global-rule-manager/);assert(!def.includes('[TODO'));
  const catalogNow=catalog(ctx),shape=model(ctx,catalogNow);
  const summary=get(ctx,'state/summary.json'),cache=get(ctx,'state/fingerprints.json');
  const inventory=get(ctx,'state/inventory.json').items;
  assert.deepEqual(inventory,catalogNow.all);
  const configLearning=get(ctx,'global/dialogue.json',null);
  assert(configLearning?.schema===1&&typeof configLearning.enabled==='boolean');
  if(configLearning.boundFrom)assert.equal(new Date(configLearning.boundFrom).toISOString(),configLearning.boundFrom);
  const cadence=withSchedule(ctx,periodStatus(ctx)),management=validateManaged(ctx,catalogNow,cache,summary);
  const html=fs.readFileSync(target(ctx,'规则族谱.html'),'utf8');
  const nodes=checkPage(html,shape);
  for(const filename of ['INDEX.md','规则族谱.html','reports/服务器接入.md'])checkLinks(target(ctx,filename));
  const config=serverConfig(ctx),view=recentServerView(ctx,config);
  const pins=pinnedSessions(ctx),unavailable=get(ctx,'state/dialogue-health.json',{unavailable:[]}).unavailable;
  let checkedSessions=0;
  for(const pin of pins){
    const bound=catalogNow.bound.find(b=>b.key===pin.key&&b.platform===pin.platform&&b.label===pin.label);
    assert(bound&&bound.scope==='general');
    const sources=get(ctx,bound.folder+'/sources.json').ids;
    assert(sources.includes('G02')&&sources.includes('F01')===(pin.platform==='feishu'));
    const record=get(ctx,'state/dialogue/'+pin.key+'.json',null);
    if(record){
      assert(record.hosted===true&&record.profile===pin.profile&&record.key===pin.key);
      assert(Number.isSafeInteger(record.userRecords)&&record.userRecords>=0&&record.userRecords<=record.lines);
      assert(!Object.hasOwn(record,'channelKey'));
      if(!record.limited&&!unavailable.includes('D-'+pin.key)&&record.offset===Number(record.stamp.split('/')[2]))checkedSessions++;
    }
  }
  if(config){
    assert(view,'服务器登记已变更，请重新核验');
    const allowed=serverTargets(config,catalogNow.bound);
    for(const s of inventory.filter(remoteSource)){
      if(s.session&&s.scope==='quote')continue;
      const row=view.sources[s.id],entry=cache.entries[s.id];
      assert.equal(row.status,s.status);
      if(s.status!=='ready'){assert(!entry);continue;}
      assert(view.connected&&entry?.remote&&entry.stamp===row.stamp);
      assert.equal(allowed.get(s.id),s.locator.slice(7));
      if(s.parent==='S05')assert(view.pluginReady&&s.version===config.plugin.version);
      if(s.id==='G04'||s.name==='MEMORY.md')assert(!entry.rules.length&&!entry.facts.length);
    }
    assert.equal(shape.server.ready,Object.values(cache.entries).filter(s=>s.remote&&!s.session).length);
  }
  const alertsConfig=get(ctx,'global/notifications.json',null);
  let alerts;
  if(alertsConfig?.enabled===true&&isManager(ctx)){
    assert(alertsConfig.channel==='windows'&&alertsConfig.ccAudit===true);
    const last=get(ctx,'state/notifications.json'),cc=get(ctx,'state/cc-audit.json');
    const valid=normalize(cc);
    assert.equal(cc.files,valid.length);
    assert.equal(cc.checked,valid.filter(r=>!r.blocked&&!r.limited).length);
    assert.equal(Object.values(cc.categories).reduce((a,b)=>a+b,0),valid.length-cc.blocked);
    assert(last.active.every(x=>/^(?:rule|memory|failure)-[0-9a-f]{64}$/.test(x)));
    assert.equal(last.active.length,new Set(last.active).size);
    const items=collect(ctx,cc.findings);
    const ai=get(ctx,'state/semantic.json',null),reviews=get(ctx,'global/reviews.json',{items:[]}).items;
    const pendingAI=ai?.findings.filter(x=>!reviews.some(r=>r.id===x.id))||[];
    if(ai)checkLinks(target(ctx,'reports/AI语义复核.md'));
    alerts={checked:cc.checked,files:cc.files,open:items.issues.length+pendingAI.length,semantic:pendingAI.length,important:items.candidates.length,
      lastAccepted:last.lastAccepted,delivery:last.delivery,retry:last.retry};
    for(const f of ['reports/主动汇报.md','reports/CC共享记忆核验.md','management/全部对话.md','management/对话规则清单.md'])checkLinks(target(ctx,f));
  }
  checkLinks(path.join(skill,'SKILL.md'));
  function checkDocs(folder){
    for(const file of fs.readdirSync(folder,{withFileTypes:true})){
      assert(!file.isSymbolicLink(),'参考资料不应包含外部链接目录');
      const resolved=path.join(folder,file.name);
      if(file.isDirectory())checkDocs(resolved);
      else if(file.isFile()&&file.name.endsWith('.md'))checkLinks(resolved);
    }
  }
  checkDocs(path.join(skill,'references'));
  const hookFile=path.join(ctx.project,'综合','.codex','hooks.json');
  const hooks=readJSON(hookFile).hooks.SessionStart.flatMap(i=>i.hooks).filter(i=>i.command.includes('global-rule-manager'));
  assert(hooks.length===1&&hooks[0].command.endsWith('--hook')&&hooks[0].timeout<=3);
  if(process.platform==='win32'){
    const launcher=hooks[0].command.match(/^([^\s"]+\.exe) "([^"]+)" --hook$/i);
    assert(launcher,'Windows 启动程序需使用已核验的绝对路径');
    assert(path.isAbsolute(launcher[1])&&path.isAbsolute(launcher[2]));
    assert.equal(fs.realpathSync.native(launcher[1]).toLowerCase(),fs.realpathSync.native(process.execPath).toLowerCase());
    assert.equal(fs.realpathSync.native(launcher[2]),fs.realpathSync.native(path.join(skill,'scripts','init-session.mjs')));
    assert.equal(hooks[0].additionalContextLimit,350);
  }
  assert(!Object.hasOwn(readJSON(hookFile).hooks,'UserPromptSubmit'));
  const installed=path.join(ctx.codex,'skills','global-rule-manager','SKILL.md');
  assert.equal(fs.realpathSync(installed),fs.realpathSync(path.join(skill,'SKILL.md')));
  return {ok:true,scope:'本地文件、服务器快照、路由、记忆证据、引用、隔离和离线页面静态检查',nodes,sessions:shape.sessions,tracked:summary.tracked,cacheOnly:shape.cache,open:summary.open,standaloneSkill:true,projectStartupHandlers:hooks.length,server:shape.server,pageFingerprint:hash(html).slice(0,16),
    learning:configLearning.enabled,periodDays:cadence.periodDays,trigger:cadence.trigger,task:cadence.task,
    hosted:{bound:pins.length,processed:checkedSessions},management,...(alerts?{alerts}:{})};
}
main(import.meta.url,()=>validate(paths()));
