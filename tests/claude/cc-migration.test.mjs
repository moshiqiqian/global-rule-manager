import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fixture} from '../support/fixture.mjs';
import {hash,get,set,target} from '../../scripts/engine/core.mjs';
import {bootstrap,catalog,sessions} from '../../scripts/catalog/catalog.mjs';
import {binding,identify,init} from '../../scripts/init-session.mjs';
import {capture} from '../../scripts/capture.mjs';
import {register} from '../../scripts/connect-hosted.mjs';
import {archiveFiles,ccIndex,ccPath,ccSettings,separated} from '../../scripts/claude/cc-location.mjs';
import {storeWorker} from '../../scripts/claude/cc-store.mjs';
import {checkCC,migrateCC} from '../../scripts/cc-migrate.mjs';
import {ccEntries,publishCCEntries} from '../../scripts/claude/cc-entries.mjs';
import {listSessions} from '../../scripts/reports/management-index.mjs';

function setup(t){
  const f=fixture(t),{ctx,home,b,cwd}=f;
  ctx.testThread='unit-session';
  set(ctx,'global/management.json',{schema:1,platform:'codex',key:b.key,access:'all-sessions',daily:true});
  const options={platform:'claude',session:'old-general',cwd};
  const general=init(ctx,options),quote=init(ctx,{...options,session:'old-quote',scope:'quote'});
  const feishu=init(ctx,{platform:'feishu',session:'old-feishu',channel:'日常',cwd});
  for(const s of [b,feishu,general,quote])set(ctx,s.folder+'/memory.md','\ufeff# '+s.key+'\r\n- @fact language zh\r\n');
  const old=target(ctx,'conversations/claude');
  const copies=rows=>rows.map(s=>archiveFiles.map(n=>f.content(s.folder+'/'+n)));
  const expected=copies([general,quote]),unchanged=copies([b,feishu]);
  const checkOther=()=>assert.deepEqual(copies([b,feishu]),unchanged);
  const checkOriginal=()=>{
    assert.equal(get(ctx,ccSettings,null),null);
    assert.equal(fs.existsSync(target(ctx,ccIndex)),false);
    assert.equal(binding(ctx,general).folder,general.folder);
    assert.deepEqual(copies([general,quote]),expected);
    checkOther();
  };
  const checkIndex=s=>{
    const {folder}=binding(ctx,s);
    assert(folder.startsWith(ccIndex+'/'));
    assert.deepEqual(fs.readdirSync(target(ctx,folder)).sort(),['scope.json','sources.json']);
    assert.equal(get(ctx,folder+'/scope.json').key,s.key);
    assert.equal(fs.existsSync(path.join(old,path.basename(folder))),false);
    assert(fs.readdirSync(old).every(n=>n==='飞书'||n==='服务器档案.md'));
  };
  // 模拟远端主目录与管理中心位于独立的测试目录，所有传输均在同一测试进程内完成。
  const base=path.join(home,'cc-server');
  fs.mkdirSync(path.join(base,'.claude'),{recursive:true});
  const root=fs.realpathSync.native(base);
  const env={root,uid:fs.lstatSync(root).uid,fs,path,hash,randomUUID};
  const calls=[];
  const transport=job=>{
    calls.push(job.action);
    assert(job.rows.every(r=>r.key!==b.key&&r.key!==feishu.key));
    return storeWorker(env,job);
  };
  ctx.ccStoreTransport=transport;
  const remote=(s,name)=>fs.readFileSync(path.join(root,ccPath(s.key),name),'utf8');
  return {...f,options,general,quote,feishu,expected,checkIndex,checkOther,checkOriginal,calls,transport,remote};
}

test('原绑定批量移交后仅留两份索引，远端与备份逐文件一致，重复执行只核验',t=>{
  const {ctx,general,quote,expected,remote,checkOther,checkIndex,calls}=setup(t);
  const start=migrateCC(ctx);
  assert.equal(start.verified,true);
  assert.equal(start.sessions,2);assert.equal(start.files,14);assert.equal(start.archived,true);
  assert(separated(ctx));assert.deepEqual(calls,['import','verify']);
  const base=path.join(ctx.desktop,'工作积累','skill-backups'),names=fs.readdirSync(base);
  assert.equal(names.length,1);assert.match(names[0],/^CC-before-server-/);
  bootstrap(ctx);
  const cat=catalog(ctx);
  for(const [i,b] of [general,quote].entries()){
    checkIndex(b);
    assert.deepEqual(archiveFiles.map(n=>remote(b,n)),expected[i]);
    assert.deepEqual(archiveFiles.map(n=>fs.readFileSync(path.join(base,names[0],path.basename(b.folder),n),'utf8')),expected[i]);
    const src=cat.all.filter(e=>e.session===b.key);
    assert.equal(src.length,3);
    assert(src.every(e=>e.locator.startsWith('server:'+ccPath(b.key)+'/')));
  }
  assert.equal(sessions(ctx).length,4);
  assert.equal(migrateCC(ctx).alreadyMigrated,true);
  assert.deepEqual(calls,['import','verify','verify']);
  assert.deepEqual(fs.readdirSync(base),names);
  checkOther();
});

test('会话身份未获授权和源目录有额外文件时均不传输，不删除本地记录',t=>{
  const {ctx,general,calls,checkOriginal}=setup(t);
  ctx.testThread='other-thread';
  assert.throws(()=>migrateCC(ctx));
  ctx.testThread='unit-session';
  set(ctx,general.folder+'/outside.md','不能移动');
  assert.throws(()=>migrateCC(ctx));
  assert.equal(fs.readFileSync(target(ctx,general.folder+'/outside.md'),'utf8'),'不能移动');
  assert.deepEqual(calls,[]);
  checkOriginal();
});

test('CC 移交仅归档本端旧资料，飞书目录与绑定保留，未知同级项阻止移交',t=>{
  const {ctx,calls,checkOther,checkOriginal}=setup(t);
  const base=target(ctx,'conversations/claude'),channel=target(ctx,'conversations/claude/飞书');
  fs.mkdirSync(channel,{recursive:true});
  const before=fs.statSync(channel);
  const extra=path.join(base,'未登记.md');
  fs.writeFileSync(extra,'保留');
  assert.throws(()=>migrateCC(ctx));
  assert.deepEqual(calls,[]);
  checkOriginal();
  fs.unlinkSync(extra);
  assert.equal(migrateCC(ctx).sessions,2);
  assert.equal(fs.statSync(channel).ino,before.ino);
  const backups=path.join(ctx.desktop,'工作积累','skill-backups');
  assert(!fs.existsSync(path.join(backups,fs.readdirSync(backups)[0],'飞书')));
  checkOther();
});

test('服务器入口只列已分离的 CC 档案，保留同名会话，不复制正文，拒绝覆盖人工修改',t=>{
  const {ctx,general,quote,feishu,b,content,calls}=setup(t);
  assert.equal(publishCCEntries(ctx,listSessions(ctx).rows),false);
  assert(!fs.existsSync(target(ctx,ccEntries)));
  migrateCC(ctx);
  const rows=listSessions(ctx).rows.map(r=>({...r,title:'同名'}));
  assert(publishCCEntries(ctx,rows));
  const page=content(ccEntries);
  for(const item of [general,quote])assert(page.includes('~/'+ccPath(item.key)));
  assert.equal(page.split('| 同名 |').length,3);
  assert(!page.includes(feishu.key)&&!page.includes(b.key)&&!page.includes('@fact'));
  assert.equal(publishCCEntries(ctx,rows.reverse()),false);
  assert(publishCCEntries(ctx,[]));
  assert.match(content(ccEntries),/暂无/);
  assert(!content(ccEntries).includes(general.key));
  assert(publishCCEntries(ctx,rows));
  fs.appendFileSync(target(ctx,ccEntries),'个人记录');
  assert.throws(()=>publishCCEntries(ctx,rows),/已保留/);
  assert.equal(content(ccEntries),page+'个人记录');
  assert.deepEqual(calls,['import','verify']);
});

test('断网、回读指纹不符和移交期间本地变化均拒绝切换，连接恢复可重试',t=>{
  const {ctx,transport,checkOriginal,quote,content}=setup(t);
  ctx.ccStoreTransport=()=>{throw Error('offline')};
  assert.throws(()=>migrateCC(ctx),/offline/);
  checkOriginal();
  ctx.ccStoreTransport=job=>{
    const response=transport(job);
    if(job.action==='verify')response[0].digests['inbox.md']='0'.repeat(64);
    return response;
  };
  assert.throws(()=>migrateCC(ctx));
  checkOriginal();
  const rel=quote.folder+'/memory.md',prior=content(rel);
  ctx.ccStoreTransport=job=>{
    const response=transport(job);
    if(job.action==='verify')set(ctx,rel,prior+'并发变更');
    return response;
  };
  assert.throws(()=>migrateCC(ctx));
  assert.equal(separated(ctx),false);
  assert.equal(content(rel),prior+'并发变更');
  ctx.ccStoreTransport=transport;
  assert.throws(()=>migrateCC(ctx)); // 已导入的远端记录不能被变更后的本地内容覆盖。
  assert.equal(content(rel),prior+'并发变更');
  set(ctx,rel,prior);
  checkOriginal();
  assert.equal(migrateCC(ctx).verified,true);
});

test('恢复旧会话不联网，新会话仅由管理登记建远端记录，捕获候选不回写桌面',t=>{
  const {ctx,options,general,quote,checkOther,checkIndex,remote,calls,transport}=setup(t);
  migrateCC(ctx);
  const fresh={...options,session:'new-general'},p=identify(ctx,fresh);
  ctx.ccStoreTransport=()=>{throw Error('offline')};
  const resumed=init(ctx,options);
  assert.equal(resumed.created,false);assert.equal(resumed.ruleBodyReads,0);
  assert.equal(resumed.folder,binding(ctx,general).folder);
  assert.throws(()=>init(ctx,fresh));
  assert.throws(()=>register(ctx,p),/offline/);
  assert.equal(binding(ctx,p),null);
  checkIndex(general);
  ctx.ccStoreTransport=transport;
  assert.equal(register(ctx,p).created,true);
  assert.equal(register(ctx,p).created,false);
  assert.equal(init(ctx,fresh).created,false);
  assert.deepEqual(calls,['import','verify','create']);
  const confirmed=remote(p,'memory.md'),other=remote(quote,'inbox.md');
  const candidate={target:p.key,fact:'language zh'};
  assert.equal(capture(ctx,candidate).stored,true);
  assert.equal(capture(ctx,candidate).stored,false);
  assert.equal(remote(p,'inbox.md').split('@fact language zh').length,2);
  assert.equal(remote(p,'memory.md'),confirmed);
  assert.equal(remote(quote,'inbox.md'),other);
  assert.equal(checkCC(ctx).sessions,3);
  checkIndex(p);checkOther();
});
