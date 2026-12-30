import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {codexSessionPin,discoverCodex,normalizeCodexPin,verifyCodexProject} from '../../scripts/sessions/codex-projects.mjs';
import {get,idFor,set} from '../../scripts/engine/core.mjs';
import {syncGroupIndex} from '../../scripts/reports/group-index.mjs';
import {init,hook} from '../../scripts/init-session.mjs';
import {resolveBinding} from '../../scripts/catalog/access.mjs';

const date='2026-12-25';
const toKey=id=>idFor('codex\0'+id);
const uid=n=>'019af0a1-2def-7321-babc-'+String(n).padStart(12,'0');
const extended=s=>process.platform==='win32'?'\\\\?\\'+s:s;
function lab(t){
  const parent=fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)));
  const dir=fs.mkdtempSync(path.join(parent,'.sandbox-projects-'));
  const ctx={project:path.join(dir,'work'),codex:path.join(dir,'host'),self:false};
  fs.mkdirSync(ctx.codex);
  const index=path.join(ctx.codex,'state_5.sqlite');
  let db=new DatabaseSync(index);
  const close=()=>{db?.close();db=null;};
  t.after(()=>{
    close();
    const resolved=fs.realpathSync(dir);
    assert.equal(path.dirname(resolved),parent);
    assert.match(path.basename(resolved),/^\.sandbox-projects-[a-z0-9]+$/i);
    fs.rmSync(resolved,{recursive:true,force:true,maxRetries:2});
  });
  db.exec('CREATE TABLE threads(id TEXT, cwd TEXT, rollout_path TEXT, archived INTEGER, source TEXT, agent_path TEXT, agent_role TEXT, attached_thread_parent_id TEXT, memory_mode TEXT, has_user_event INTEGER DEFAULT 0, title TEXT)');
  const insert=db.prepare('INSERT INTO threads(id,cwd,rollout_path,archived,source,agent_path,agent_role,attached_thread_parent_id,memory_mode,title) VALUES(?,?,?,?,?,?,?,?,?,?)');
  let seq=0;
  function add(project='综合',{row={},meta={},type='session_meta',prefix=false,body,day=date,stamp=day}={}){
    const id=uid(++seq),cwd=path.join(ctx.project,project),dateDir=path.join(ctx.codex,'sessions',...day.split('-'));
    fs.mkdirSync(cwd,{recursive:true});fs.mkdirSync(dateDir,{recursive:true});
    const file=path.join(dateDir,'rollout-'+stamp+'T19-15-38-'+id+'.jsonl');
    const head=JSON.stringify({type,payload:{id,cwd,source:'vscode',...meta}})+'\r\n';
    fs.writeFileSync(file,body??head+'UNRELATED_MESSAGE_SHOULD_NOT_BE_READ\n');
    const data={id,cwd:prefix?extended(cwd):cwd,rollout_path:prefix?extended(file):file,archived:0,source:'vscode',
      agent_path:null,agent_role:null,attached_thread_parent_id:null,memory_mode:'enabled',...row};
    const values=[data.id,data.cwd,data.rollout_path,data.archived,data.source,data.agent_path,data.agent_role,data.attached_thread_parent_id,data.memory_mode,'PRIVATE_TITLE'];
    insert.run(...values);
    return {id,key:toKey(id),cwd,file,head,clone:()=>insert.run(...values)};
  }
  return {ctx,index,db,close,add,run:()=>{close();return discoverCodex(ctx);}};
}
test('主会话按实际日志日期绑定，兼容扩展盘符和无事件标识；只读首行且结果没有正文、标题或绝对路径',t=>{
  const {ctx,index,run,add}=lab(t);
  const a=add('综合',{prefix:true,meta:{instructions:'x'.repeat(28000)}});
  const b=add('报价',{meta:{cwd:extended(path.join(ctx.project,'报价'))},day:'2025-12-30'});
  const c=add('资料管理/会话',{row:{source:'cli'},meta:{source:'cli'}});
  const before=fs.statSync(index,{bigint:true});
  const open=fs.openSync,read=fs.readSync,counts=new Map(),files=new Map();
  let result;
  try{
    fs.openSync=(file,...args)=>{const fd=open(file,...args);if(file.endsWith('.jsonl'))files.set(fd,file);return fd;};
    fs.readSync=(fd,...args)=>{
      const n=read(fd,...args),file=files.get(fd);
      if(file)counts.set(file,(counts.get(file)||0)+n);
      return n;
    };
    result=run();
  }finally{fs.openSync=open;fs.readSync=read;}
  assert.equal(result.skipped,0);assert.equal(result.children,0);
  assert.deepEqual(result.entries,[
    {platform:'codex',key:a.key,label:'综合',scope:'general',day:date},
    {platform:'codex',key:b.key,label:'报价',scope:'quote',day:'2025-12-30'},
    {platform:'codex',key:c.key,label:'其他',scope:'general',day:date,project:'资料管理'}
  ].sort((x,y)=>x.key.localeCompare(y.key)));
  for(const x of [a,b,c]){
    assert.equal(counts.get(x.file),Buffer.byteLength(x.head));
    assert(verifyCodexProject(ctx,extended(x.cwd),result.entries.find(v=>v.key===x.key)));
    assert(!JSON.stringify(result).includes(x.id));
  }
  assert(!JSON.stringify(result).includes(ctx.project));
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_TITLE|UNRELATED_MESSAGE/);
  assert.equal(before.mtimeNs,fs.statSync(index,{bigint:true}).mtimeNs);
  assert.throws(()=>verifyCodexProject(ctx,a.cwd,result.entries.find(v=>v.key===b.key)));
});
test('主会话以外的子代理和分支独立计数；归档、停用和未知来源不得开启其正文',t=>{
  const {add,run}=lab(t);
  for(const row of [{agent_role:'worker'},{agent_path:'/root/a'},{attached_thread_parent_id:uid(88)},
    {source:JSON.stringify({subagent:{thread_spawn:{}}})}])add('综合',{row});
  for(const meta of [{forked_from_id:uid(66)},{source:{subagent:{}}},{parent_thread_id:uid(77)}])add('综合',{meta});
  for(const row of [{archived:1},{memory_mode:'disabled'},{memory_mode:'polluted'},{source:'unknown'}])add('报价',{row});
  const open=fs.openSync,opened=[];let result;
  try{
    fs.openSync=(f,...args)=>{if(f.endsWith('.jsonl'))opened.push(f);return open(f,...args);};
    result=run();
  }finally{fs.openSync=open;}
  assert.deepEqual(result,{entries:[],children:7,skipped:4});
  assert.equal(opened.length,3);
});
test('拒绝目录穿越、跨域、工作区外、同形系统目录、硬链接、日志替换和无效日期',t=>{
  const {ctx,add,run}=lab(t);
  add('_rule-center');
  add('Windows');add('综合/报价');add('其他/报价');add('报价-副本');add('综合/.git');
  add('综合',{meta:{cwd:path.join(ctx.project,'报价')}});
  add('报价',{meta:{id:uid(101)}});
  add('报价',{type:'response_item'});
  add('综合',{row:{cwd:path.join(ctx.project,'综合')+path.sep+'..'+path.sep+'综合'}});
  add('综合',{row:{cwd:path.dirname(ctx.project)}});
  const fake=add('综合');fs.linkSync(fake.file,fake.file+'.extra');
  add('报价',{day:'2026-02-31'});
  add('报价',{stamp:'2024-07-08'});
  const missing=add('综合');fs.unlinkSync(missing.file);
  const duplicate=add('综合');duplicate.clone();
  const result=run();
  assert.deepEqual(result,{entries:[],skipped:17,children:0});
});
test('不接受项目目录链接或被重定向的日志日期目录',t=>{
  const {ctx,add,run}=lab(t);
  const first=add('资料库'),second=add('报价',{day:'2026-12-24'});
  for(const orig of [first.cwd,path.dirname(second.file)]){
    const real=orig+'.moved';
    fs.renameSync(orig,real);
    fs.symlinkSync(real,orig,process.platform==='win32'?'junction':'dir');
  }
  assert.deepEqual(run(),{entries:[],skipped:2,children:0});
  assert.throws(()=>verifyCodexProject(ctx,first.cwd,{platform:'codex',scope:'general',label:'其他',project:'资料库'}));
});
test('登记校验重建安全字段，未知范围、假冒项目、异常键和日历日期拒绝',()=>{
  const pin={platform:'codex',key:toKey(uid(9)),label:'其他',scope:'general',day:date,project:'文档'};
  assert.deepEqual(normalizeCodexPin({...pin,rawId:uid(4),title:'PRIVATE_TITLE',fullPath:'C:\\Untrusted'}),pin);
  for(const x of [{key:uid(1)},{project:uid(3)},{platform:'claude'},{label:'报价'},{label:'综合'},{scope:'quote'},
    {project:'_rule-center'},{project:'quote'},{project:'a/b'},{project:'资料\\..'},{project:'node_modules'},{day:'2026-02-29'}])
    assert.throws(()=>normalizeCodexPin({...pin,...x}));
});
test('数据库缺失、异常或多链接均报可重试错误，禁止创建空库替代现场',t=>{
  const {ctx,index,close}=lab(t);close();
  const bad=e=>e.message.includes('保留已有登记')&&!e.message.includes(ctx.codex);
  fs.linkSync(index,index+'.duplicate');
  assert.throws(()=>discoverCodex(ctx),bad);
  fs.unlinkSync(index);assert.throws(()=>discoverCodex(ctx),bad);assert(!fs.existsSync(index));
  fs.writeFileSync(index,'incorrect index');assert.throws(()=>discoverCodex(ctx),bad);
});
test('仅接受由 Desktop 同日默认目录迁入综合的主会话，旧目录已清理仍可核验，不跨其他项目',t=>{
  const {ctx,add,run}=lab(t);
  const base=path.join(path.dirname(ctx.codex),'Documents','Codex');
  const work=path.join(base,date),first=path.join(work,'new-chat'),second=path.join(work,'new-chat-2');
  const meta={originator:'Codex Desktop',source:'vscode',cwd:extended(second)};
  const a=add('综合',{meta}),b=add('综合',{meta:{...meta,cwd:first}});
  add('综合',{meta:{...meta,source:'cli'}});
  add('综合',{meta:{...meta,originator:'unknown'}});
  add('综合',{meta:{...meta,cwd:path.join(base,'2026-12-24','new-chat-2')}});
  add('综合',{meta:{...meta,cwd:path.join(work,'new-chat-2','nested')}});
  add('综合',{meta:{...meta,cwd:path.join(work,'new-chat-abc')}});
  add('综合',{meta:{...meta,cwd:path.join(ctx.project,'报价')}});
  add('报价',{meta});add('文档',{meta});
  add('综合',{meta:{...meta,parent_thread_id:uid(1)}});
  const result=run();assert.equal(result.skipped,8);assert.equal(result.children,1);assert.equal(result.entries.length,2);
  const pin=result.entries.find(p=>p.key===a.key),pin2=result.entries.find(p=>p.key===b.key);
  assert.equal(pin.birth,'default');assert.match(pin.birthKey,/^[0-9a-f]{20}$/);assert.deepEqual(normalizeCodexPin(pin),pin);
  assert(!JSON.stringify(result).includes('new-chat'));
  assert(verifyCodexProject(ctx,second,pin));assert(verifyCodexProject(ctx,first,pin2));
  assert.throws(()=>verifyCodexProject(ctx,first,pin));
  assert.throws(()=>verifyCodexProject(ctx,second,{...pin,scope:'quote',label:'报价'}));
  assert.throws(()=>normalizeCodexPin({...pin,birth:'external'}));
  assert.throws(()=>normalizeCodexPin({...pin,birthKey:undefined}));
  fs.mkdirSync(work,{recursive:true});fs.symlinkSync(path.join(ctx.project,'报价'),second,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>verifyCodexProject(ctx,second,pin));
  assert.deepEqual(discoverCodex(ctx).entries,[pin2]);
});
test('普通模块导入不加载 SQLite',()=>{
  const code="import './codex-projects.mjs';";
  const result=spawnSync(process.execPath,['--input-type=module','-e',code],{
    cwd:path.dirname(fileURLToPath(new URL('../../scripts/sessions/codex-projects.mjs',import.meta.url))),
    encoding:'utf8',windowsHide:true
  });
  assert.equal(result.status,0);assert(!result.stderr.includes('SQLite'));
});

// 使用临时目录和合成 SQLite 覆盖正式入口的所有核验分支。
function startupLab(t){
  const f=lab(t),ctx=f.ctx;
  ctx.self=true;
  ctx.center=path.join(path.dirname(ctx.codex),'center');
  set(ctx,'global/routes.json',{schema:1,common:['G03'],codex:['G01'],quote:['Q01','Q02'],session:['C01','M02']});
  const event=x=>({source:'startup',session_id:x.id,cwd:x.cwd});
  const tree=()=>fs.readdirSync(ctx.center,{recursive:true}).sort();
  return {...f,event,tree};
}
test('development 两主与两组六专项共用单份原件，补齐旧登记并拒绝历史、错位和子代理',t=>{
  const {ctx,add,close,event}=startupLab(t);
  const table='management/从对话派单表.json',rows=[],people=[];
  function person(project,name,manager,opts){
    const a=add(project,opts),repo='root-'+project;
    const r={...a,project,name,path:a.cwd,projectId:'repo:'+repo,workspace:repo+'::'+a.cwd,
      address:'orca_session_id:'+a.id,verified:true,active:true,manager:'综合/'+project,
      managerId:manager?.id,managerKey:manager?.key,managerWorkspace:manager?.workspace};
    rows.push(r);return r;
  }
  const dev=person('综合','开发'),qa=person('综合','质检');
  for(const m of [dev,qa])for(let i=0;i<6;i++)people.push(person(m.name,'专项'+i,m,{prefix:true}));
  const archived=person('质检','旧项',qa,{row:{archived:1}});
  const sub=person('质检','子项',qa,{row:{agent_role:'worker'}});
  const old=person('质检','旧版',qa);old.retired=true;
  const wrong=person('质检','错组',dev);
  const foreign=person('质检','其他端',qa);foreign.platform='claude';
  const extra={...add('质检'),project:'质检'};
  close();
  const pin=r=>({key:r.key,platform:'codex',label:r.project==='综合'?'综合':'其他',scope:'general',day:date,
    project:r.project==='综合'?undefined:r.project});
  set(ctx,'global/managed-sessions.json',{schema:1,entries:[dev,qa,...people.slice(0,6),archived,sub,old,wrong,foreign,extra].map(pin)});
  set(ctx,'global/session-groups.json',{schema:1,groups:[{id:'development',owner:dev.key,members:[qa.key]}]});
  ctx.domainFile=path.join(ctx.codex,'sample.db');
  const domain=new DatabaseSync(ctx.domainFile);
  domain.exec('CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT);CREATE TABLE agent_session_store_meta(key TEXT,value TEXT)');
  const insert=domain.prepare('INSERT INTO agent_session_records VALUES(?,?)');
  for(const r of rows)insert.run(r.id,JSON.stringify({location:{workspaceId:r.workspace},providerHandleChain:[{handle:{threadId:r.id}}],conversationName:r.name,provider:r.platform||'codex'}));
  domain.close();
  const save=()=>set(ctx,table,{schema:1,rows});
  save();
  const files=new Set();
  for(const r of [dev,qa,...people]){
    const first=init(ctx,{session:r.id,cwd:r.cwd});
    assert.ok(first.created);
    assert.deepEqual(first.sources.slice(-2),['D01','D02']);
    files.add(first.folder);
    const source=first.folder+'/sources.json';
    set(ctx,source,{...get(ctx,source),ids:['G03'],groupDocs:[]});
    assert.match(hook(ctx,{...event(r),source:'resume'}).hookSpecificOutput.additionalContext,/D01、D02/);
    assert.deepEqual(get(ctx,source).groupDocs,['development']);
    assert.deepEqual(get(ctx,source).ids.slice(-2),['D01','D02']);
  }
  assert.equal(files.size,14);
  for(const r of [archived,sub,old,wrong,foreign,extra])assert.doesNotMatch(hook(ctx,event(r)).hookSpecificOutput.additionalContext,/D01/);
  const a=people[6];
  const check=()=>hook(ctx,{...event(a),source:'resume'}).hookSpecificOutput.additionalContext;
  const workspace=a.workspace;
  a.workspace='unrelated::'+a.path;save();assert.doesNotMatch(check(),/D01/);
  a.workspace=workspace;
  a.active=false;save();assert.doesNotMatch(check(),/D01/);
  a.active=true;save();assert.match(check(),/D01/);
  assert.doesNotMatch(hook(ctx,{...event(a),cwd:people[0].cwd}).hookSpecificOutput.additionalContext,/D01/);
  assert.match(check(),/D01/);
  const renamed=new DatabaseSync(ctx.domainFile);
  for(const row of [a,people[0]]){
    row.name='更名专项';
    renamed.prepare("UPDATE agent_session_records SET record_json=json_set(record_json,'$.conversationName',?) WHERE session_id=?").run(row.name,row.id);
  }
  renamed.close();
  assert.doesNotMatch(check(),/D01/);
  save();
  assert.match(check(),/D01/);
  assert.equal(get(ctx,'global/management.json',null),null);
  set(ctx,table,{schema:1,rows:[dev,qa,...people]});
  // 单凭派单表移除不能冲掉此前管理登记。确认排除项退出登记后才可重建。
  assert.throws(()=>syncGroupIndex(ctx),/名册缩减/);
  set(ctx,'global/managed-sessions.json',{schema:1,entries:[dev,qa,...people.slice(0,6)].map(pin)});
  // 两个仍在根工作区的主线程只删登记不能证明已退出。
  assert.throws(()=>syncGroupIndex(ctx),/名册缩减/);
  const removed=new DatabaseSync(ctx.domainFile);
  removed.prepare('INSERT INTO agent_session_store_meta VALUES(?,?)').run('chat.deleted:fixture',JSON.stringify({sessionIds:[old.id,wrong.id]}));
  removed.close();
  syncGroupIndex(ctx);
  const index=fs.readFileSync(path.join(ctx.center,'management/主从对话.md'),'utf8');
  for(const name of ['开发','质检']){
    assert.equal(index.split('综合/'+name+' → '+name+'/').length-1,6);
    assert.ok(index.includes('综合/'+name+' → '+name+'/更名专项'));
  }
  assert.equal(get(ctx,'global/management.json',null),null);
});
test('当日未入册的组员恢复时只认已匹配宿主的当前会话，目录不符时不下发',t=>{
  const {ctx,add,close,event}=startupLab(t);
  const owner=add('综合'),child=add('开发');
  close();
  hook(ctx,event(owner));
  set(ctx,'global/managed-sessions.json',{schema:1,entries:[
    {key:owner.key,platform:'codex',label:'综合',scope:'general',day:date}
  ]});
  set(ctx,'global/session-groups.json',{schema:1,groups:[{id:'development',owner:owner.key,members:[]}]});
  const first=hook(ctx,event(child));
  assert.match(first.hookSpecificOutput.additionalContext,/D01、D02/);
  assert.deepEqual(hook(ctx,{...event(child),source:'resume'}),first);
  assert.doesNotMatch(hook(ctx,{...event(child),source:'resume',cwd:owner.cwd}).hookSpecificOutput.additionalContext,/D01/);
});
test('首次只验证当前主会话，拒绝目录错配，成功后索引离线仍可直接复用',t=>{
  const {ctx,add,close,event,index,tree}=startupLab(t);
  const a=add('综合',{prefix:true}),b=add('报价');
  close();
  const open=fs.openSync,opened=[];
  try{
    fs.openSync=(f,...args)=>{if(String(f).endsWith('.jsonl'))opened.push(f);return open(f,...args);};
    const initial=tree();
    assert.match(hook(ctx,{...event(b),cwd:a.cwd}).hookSpecificOutput.additionalContext,/暂未绑定/);
    assert.deepEqual(tree(),initial);
    const first=hook(ctx,event(a));
    assert.match(first.hookSpecificOutput.additionalContext,/综合.*G03/);
    assert.deepEqual(opened,[a.file]);
    fs.renameSync(index,index+'.offline');
    assert.deepEqual(hook(ctx,{...event(a),source:'resume'}),first);
    assert.deepEqual(opened,[a.file]);
    const before=tree();
    assert(init(ctx,{session:b.id,cwd:b.cwd}).deferred);
    assert.deepEqual(tree(),before);
    assert(!fs.existsSync(index));
  }finally{fs.openSync=open;}
});
test('不存在、临时、分支、停用、归档、登记重复和未写完的会话不创建档案或锁',t=>{
  const {ctx,add,close,event,tree,db}=startupLab(t);
  const rows=[
    add('综合',{row:{attached_thread_parent_id:uid(50)}}),add('综合',{row:{archived:1}}),
    add('综合',{row:{memory_mode:'disabled'}}),add('综合',{row:{source:'unknown'}}),
    add('综合',{meta:{forked_from_id:uid(55)}}),add('综合',{meta:{ephemeral:true}}),
    add('综合',{meta:{id:uid(50)}}),add('综合',{body:'{"type":"session_meta"'}),
    add('综合',{row:{agent_role:'worker'}}),add('综合',{meta:{agent_path:'/root/child'}})
  ];
  const repeated=add('综合');repeated.clone();rows.push(repeated);
  const temporary=add('综合');rows.push(temporary);
  db.exec('ALTER TABLE threads ADD COLUMN ephemeral INTEGER DEFAULT 0');
  db.prepare('UPDATE threads SET ephemeral=1 WHERE id=?').run(temporary.id);
  const legit=add('综合');
  close();
  rows.push({id:uid(999),cwd:legit.cwd},{id:'transient',cwd:legit.cwd});
  const before=tree();
  for(const d of [{ephemeral:true},{is_temporary:true},{agent_path:'/root/browser'},{agent_role:'worker'}])
    assert.deepEqual(hook(ctx,{...event(legit),...d}),{});
  for(const row of rows){
    const result=init(ctx,{session:row.id,cwd:row.cwd});
    assert(!result.created&&result.deferred&&result.durationMs<3000);
    assert(!JSON.stringify(result).includes(row.id));
    assert.match(hook(ctx,event(row)).hookSpecificOutput.additionalContext,/暂未绑定/);
  }
  assert.throws(()=>init(ctx,{session:legit.id,scope:'quote'}),/请求范围/);
  assert.deepEqual(tree(),before);
});
test('启动时尚未就绪的索引可在下次当前会话查询时补登，按数据库归属，不接受参数冒充',t=>{
  const {ctx,add,event,tree,close}=startupLab(t),id=uid(1),before=tree();
  const old=process.env.CODEX_THREAD_ID;
  process.env.CODEX_THREAD_ID=id;
  try{
    assert.match(hook(ctx,{source:'startup',session_id:id}).hookSpecificOutput.additionalContext,/暂未绑定/);
    assert.equal(resolveBinding(ctx),null);
    assert.deepEqual(tree(),before);
    const quote=add('报价'),other=add('综合');
    close();
    assert.throws(()=>resolveBinding(ctx,{session:other.id}),/冒充/);
    const b=resolveBinding(ctx);
    assert.equal(b.key,quote.key);assert.equal(b.scope,'quote');assert.equal(b.label,'报价');
    assert.equal(tree().filter(p=>p.endsWith('scope.json')).length,1);
    assert.deepEqual(resolveBinding(ctx),b);
    assert.match(hook(ctx,event(quote)).hookSpecificOutput.additionalContext,/报价.*Q01/);
  }finally{
    if(old===undefined)delete process.env.CODEX_THREAD_ID;
    else process.env.CODEX_THREAD_ID=old;
  }
});

test('普通项目改名只沿用登记的确定会话，历史首行保留，实际入口要求新目录',t=>{
  const {ctx,add,run}=lab(t);
  ctx.center=path.join(path.dirname(ctx.project),'center');
  fs.mkdirSync(ctx.center);
  const a=add('原项目',{prefix:true}),b=add('原项目');
  const next=path.join(ctx.project,'新项目');
  fs.renameSync(a.cwd,next);
  const pin={platform:'codex',key:a.key,scope:'general',label:'其他',day:date,project:'新项目',previousProject:'原项目'};
  const register=entries=>set(ctx,'global/managed-sessions.json',{schema:1,entries});
  assert.equal(run().entries.length,0);
  register([pin]);
  assert.deepEqual(run().entries,[pin]);
  assert.deepEqual(codexSessionPin(ctx,a.id,next),pin);
  assert.equal(codexSessionPin(ctx,a.id,a.cwd),null);
  assert.equal(codexSessionPin(ctx,b.id,next),null);
  assert.equal(verifyCodexProject(ctx,a.cwd,pin),true);
  assert.throws(()=>verifyCodexProject(ctx,next,pin));
  assert.throws(()=>verifyCodexProject(ctx,a.cwd,{...pin,key:b.key}));
  for(const bad of ['综合','报价','飞书','..','原项目/子目录','新项目']){
    assert.throws(()=>normalizeCodexPin({...pin,previousProject:bad}));
  }
  for(const bad of ['综合','报价','飞书','..','原项目']){
    assert.throws(()=>normalizeCodexPin({...pin,project:bad}));
  }
  register([pin,pin]);
  assert.equal(run().entries.length,0);
  register([pin]);
  fs.mkdirSync(a.cwd);
  assert.throws(()=>verifyCodexProject(ctx,a.cwd,pin));
  fs.rmdirSync(a.cwd);
  fs.renameSync(next,path.join(ctx.project,'其他项目'));
  assert.equal(run().entries.length,0);
  assert.throws(()=>verifyCodexProject(ctx,a.cwd,pin));
})
