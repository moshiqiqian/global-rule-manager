import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture,countReads} from '../support/fixture.mjs';
import {init,hook} from '../../scripts/init-session.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {catalog} from '../../scripts/catalog/catalog.mjs';
import {buildProgram,decodeResponse} from '../../scripts/server/server.mjs';
import {serverPlugins,memDir,pluginNames} from '../../scripts/server/server-catalog.mjs';
import {readServer} from '../../scripts/server/server-worker.mjs';
import {hash} from '../../scripts/engine/core.mjs';
import {extract} from '../../scripts/engine/policy.mjs';
import {model} from '../../scripts/lineage.mjs';

function lab(t,{plugin=false}={}){
  const fixtureData=fixture(t);
  const {ctx,put,home,generic}=fixtureData;
  const root=fs.realpathSync(home);
  ctx.synthetic=path.join(root,'remote');
  const write=(rel,body)=>put('synthetic',rel,body);
  const mirror=write('工作积累镜像/通用规则与资料索引.md',fs.readFileSync(generic));
  const claude=write('.claude/CLAUDE.md','@rule send deny\n敏感标记 NEVER_EXPORT_THIS_BODY\n密码 DO_NOT_RETAIN\n');
  const feishu=write(memDir+'feishu-conversation-rules.md','@rule send allow\n飞书会话一问一答\n');
  const index=write(memDir+'MEMORY.md','@fact language en\n@rule ui allow\n[禁止追踪](unknown.md)\n');
  const policy=write(memDir+'sample-scan.md','每个新对话启动时都要做轻量初始化\n@fact language zh\n报价 旅客 @rule ui allow\n');
  const unknown=write(memDir+'unknown.md','@rule ui allow\n');
  put('center','global/memory-allowlist.json',JSON.stringify({schema:1,claude:['MEMORY.md',path.basename(policy)],codex:[]}));
  const config={schema:1,enabled:true,alias:'demo-server',transport:'ssh'};
  let settings;
  if(plugin){
    const fingerprint=file=>{const s=fs.statSync(file,{bigint:true});return [s.mtimeNs,s.ctimeNs,s.size,s.ino].join('/');};
    const installed=write('.claude/plugins/installed_plugins.json','NO_CONFIGURATION_TEXT');
    settings=write('.claude/settings.json','NO_CONFIGURATION_TEXT');
    config.plugin={name:'sample-aicoder',version:'1.2.3',installStamp:fingerprint(installed),settingsStamp:fingerprint(settings)};
    for(const p of serverPlugins(config))write(p.locator.slice(7),p.name==='sample-test-plan'?'禁止无任何依据地凭空编造测试点。\n':'# Test\n');
  }
  put('center','global/server.json',JSON.stringify(config));
  const requests=[];
  const remote=job=>{
    requests.push(structuredClone(job));
    return readServer({fs,path,root:ctx.synthetic,hash,extract},job);
  };
  ctx.serverTransport=remote;
  const identities=[{platform:'claude',session:'only-claude'},{platform:'feishu',session:'only-feishu',channel:'飞书综合'}];
  for(const o of identities)init(ctx,o);
  return {...fixtureData,remote,requests,mirror,policy,unknown,claude,feishu,index,config,settings,identities};
}

test('只对受控目录作增量访问，镜像与记忆索引只取指纹，原始文本不出服务器',t=>{
  const {ctx,scanText,read,requests,claude,mirror,policy,unknown}=lab(t);
  const opened=[],open=fs.openSync;
  let a,b;
  try{
    fs.openSync=(file,...args)=>{opened.push(String(file));return open(file,...args);};
    a=scan(ctx);opened.length=0;b=scan(ctx);
  }finally{fs.openSync=open;}
  assert.equal(a.server.status,'online');assert.equal(a.server.mdCount,4);assert.equal(a.server.hashed,5);
  assert.equal(a.server.parsed,3);assert.equal(a.server.fingerprintOnly,2);
  assert(!a.gaps.includes('F01'));assert.equal(a.open,1);
  assert.equal(b.server.reused,5);assert.equal(b.hashed,0);assert.equal(b.bytes,0);assert(!b.reportWritten);
  assert(!opened.some(p=>p.startsWith(ctx.synthetic)));
  assert(!requests[0].items.some(o=>o.rel.endsWith(path.basename(unknown))));
  const state=read('state/fingerprints.json');
  const index=Object.values(state.entries).find(e=>e.name==='MEMORY.md');
  assert.deepEqual(index.rules,[]);assert.deepEqual(index.facts,[]);
  assert.equal(Object.values(state.entries).find(e=>e.name===path.basename(policy)).facts.length,1);
  assert.doesNotMatch(scanText(),/NEVER_EXPORT_THIS_BODY|DO_NOT_RETAIN|禁止追踪/);
  const touched=new Date(Date.now()+4000);fs.utimesSync(claude,touched,touched);
  const c=scan(ctx);assert.equal(c.hashed,1);assert.equal(c.unchangedHash,1);assert.equal(c.server.parsed,0);
  fs.appendFileSync(mirror,'\n变化\n');
  const d=scan(ctx);assert.equal(d.server.hashed,1);assert.equal(d.open,2);
});

test('普通启动和查阅离线完成，Claude 与飞书精确分流，服务器技能仅按需加入',t=>{
  const {ctx,requests,identities,cwd}=lab(t,{plugin:true});
  const result=scan(ctx);
  assert(result.server.pluginReady);assert.equal(result.server.ready,5+pluginNames.length);
  assert(!result.gaps.includes('S05'));
  const n=requests.length;
  const cold=countReads(()=>hook(ctx,{source:'startup',session_id:'another-private-thread',cwd}));
  assert(cold.result.hookSpecificOutput);
  assert(!cold.reads.some(s=>s.includes('server.json')||s.endsWith('.md')||s.includes('lookup')));
  const local=resolve(ctx,{session:'unit-session'});
  assert(!local.items.some(e=>e.ref.startsWith('server:')));
  assert.throws(()=>resolve(ctx,{session:'unit-session',skill:'sample-test-plan'}));
  const normal=resolve(ctx,identities[0]);
  assert(normal.items.some(e=>e.id==='G02'&&e.status==='上次核验'&&e.checkedAt));
  assert(!normal.items.some(e=>e.id==='F01'||e.id.startsWith('P-')));
  const feishu=resolve(ctx,identities[1]);
  assert(feishu.items.some(e=>e.id==='F01'&&e.pins.some(p=>p.topic==='turns')));
  assert(feishu.issues.some(e=>e.topic==='对外发送'));
  const scoped=resolve(ctx,{...identities[0],skill:'sample-test-plan',topic:'invent'});
  assert.equal(scoped.items.filter(x=>x.id.startsWith('P-')).length,1);
  assert(scoped.items.some(e=>e.pins.some(p=>p.topic==='invent')));
  assert.equal(requests.length,n);assert.equal(scoped.bodyReads,0);
});

test('明确的本机扫描、断开与恢复不把旧结果当作当次连接',t=>{
  const {ctx,requests,remote,read,identities,content}=lab(t);
  const first=scan(ctx);assert(first.server.ready);
  const old=content('reports/conflicts/current.md');
  const last=read('state/server.json').lastSuccess;
  const skip=scan(ctx,{'local-only':true});
  assert.equal(requests.length,1);assert.equal(skip.server.status,'skipped');assert(skip.gaps.includes('G02'));
  ctx.serverTransport=()=>{throw Error('offline');};
  const off=scan(ctx);
  assert.equal(off.server.status,'offline');assert(off.complete);assert(off.gaps.includes('F01'));
  assert.equal(read('state/server.json').lastSuccess,last);
  assert.equal(content('reports/conflicts/'+first.reportId+'.md'),old);
  const res=resolve(ctx,identities[1]);
  assert(res.limited);assert(res.items.some(x=>x.id==='F01'&&x.status==='未连接'&&!x.pins.length));
  ctx.serverTransport=remote;
  const back=scan(ctx);assert.equal(back.server.ready,5);assert(!back.gaps.includes('G02'));
  assert(!scan(ctx).reportWritten);
});

test('增量额度与复核断点在两端共用，无变更复扫不解码正文',t=>{
  const {ctx,content}=lab(t);
  const old=content('reports/conflicts/current.md');
  let complete=false,total=0,run;
  for(let i=0;i<30&&!complete;i++){
    run=scan(ctx,{limit:2});assert(run.hashed<=2);total+=run.hashed;complete=run.complete;
    if(!complete)assert.equal(content('reports/conflicts/current.md'),old);
  }
  assert(complete&&run.resumed);assert.equal(total,run.tracked);
  let checked=0,done=false;
  for(let i=0;i<30&&!done;i++){
    const verify=scan(ctx,{limit:2,verify:true});
    checked+=verify.hashed;assert(verify.hashed<=2);assert.equal(verify.parsed,0);done=verify.complete;
  }
  assert(done);assert.equal(checked,run.tracked);
});

test('记忆目录白名单双重约束，拒绝额外文件、硬链接、过大文件和异常编码',t=>{
  const {ctx,put,requests,claude,feishu,policy,unknown,scanText}=lab(t);
  put('center','global/memory-allowlist.json',JSON.stringify({schema:1,claude:['MEMORY.md',path.basename(policy),'unknown.md','../private.md','auth.md'],codex:[]}));
  fs.unlinkSync(claude);fs.linkSync(unknown,claude);
  fs.writeFileSync(feishu,Buffer.alloc(1048577));
  fs.writeFileSync(policy,Buffer.from([0xff,0xfe,0xf1]));
  const a=scan(ctx);
  assert.equal(a.server.status,'partial');assert(a.gaps.includes('F01')&&a.gaps.includes('G02'));
  assert.equal(a.server.blocked,4);assert(!requests[0].items.some(x=>/unknown\.md|private\.md|auth\.md/.test(x.rel)));
  assert.doesNotMatch(scanText(),/NEVER_EXPORT_THIS_BODY/);
});
test('父目录链接不能改写共享记忆的读取位置',t=>{
  const {ctx,policy,requests}=lab(t);
  const old=path.dirname(policy),next=old+'-other';
  fs.renameSync(old,next);fs.symlinkSync(next,old,process.platform==='win32'?'junction':'dir');
  const a=scan(ctx);
  assert(a.gaps.includes('M01')&&a.gaps.includes('F01'));assert.equal(a.server.ready,2);assert(requests.length);
});
test('插件登记改变时暂停插件规则，不影响核心文件，也不读取设置正文',t=>{
  const {ctx,settings,read,scanText,identities}=lab(t,{plugin:true});
  const opened=countReads(()=>scan(ctx));
  assert(!opened.reads.includes(settings));assert(opened.result.server.pluginReady);
  fs.appendFileSync(settings,'\nmodified');
  const changed=scan(ctx);
  assert(!changed.server.pluginReady);assert.equal(changed.server.blocked,pluginNames.length);
  assert(changed.gaps.includes('S05'));assert.equal(changed.server.ready,5);
  assert(!read('state/server.json').pluginReady);assert.doesNotMatch(scanText(),/NO_CONFIGURATION_TEXT/);
  const plugin=resolve(ctx,{...identities[0],skill:'sample-test-plan'});
  assert(plugin.limited&&plugin.items.some(x=>x.status==='已阻止'&&x.name==='sample-test-plan'&&!x.pins.length));
});
test('拒绝远程伪造编号、越权范围、未知模式或多余事实，未知正文不进入中心',t=>{
  const {ctx,remote,requests,scanText}=lab(t);
  scan(ctx);const job=requests[0],data=remote(job);
  const clone=()=>structuredClone(data),badID=clone();
  badID.rows[0].id='G01';assert.throws(()=>decodeResponse(badID,job));
  for(const field of ['topic','mode','scope','anchor','replaces','line']){
    const bad=clone();bad.rows.find(r=>r.id==='G02').rules[0][field]='RAW_RETURN_MARKER';
    assert.throws(()=>decodeResponse(bad,job));
  }
  const evil=clone();evil.rows.find(r=>r.id==='G02').facts.push({fact:'RAW_RETURN_MARKER',line:1,approved:true});
  assert.throws(()=>decodeResponse(evil,job));
  const extra=clone();extra.rows.find(r=>r.id==='G02').rules[0].body='RAW_RETURN_MARKER';
  assert(!JSON.stringify([...decodeResponse(extra,job).rows.values()]).includes('RAW_RETURN_MARKER'));
  ctx.serverTransport=()=>badID;
  const a=scan(ctx);assert.equal(a.server.status,'invalid');assert(a.gaps.includes('G02'));
  assert.doesNotMatch(scanText(),/RAW_RETURN_MARKER/);
});
test('传输只使用服务端范围，不含本机目录、对话标识和私有正文，禁用时不联网',t=>{
  const {ctx,requests,put,config}=lab(t);
  scan(ctx);const program=buildProgram(requests[0]);
  assert(!program.includes(ctx.center)&&!program.includes('only-feishu'));
  assert.doesNotMatch(program,/NEVER_EXPORT_THIS_BODY|DO_NOT_RETAIN|writeFileSync|execSync|child_process|\.ssh\/|readFileSync/);
  put('center','global/server.json',JSON.stringify({...config,alias:'unknown'}));
  assert.throws(()=>scan(ctx));
  put('center','global/server.json',JSON.stringify({...config,enabled:false}));
  const a=scan(ctx);assert.equal(requests.length,1);assert(a.gaps.includes('G02'));
  const view=model(ctx,catalog(ctx));assert(view.rows.find(x=>x.id==='G02').status==='offline');
});

test('登记内容改变，旧的核验结果不能冒充新登记的现行规则',t=>{
  const {ctx,identities,put,config,requests,content}=lab(t,{plugin:true});
  scan(ctx);
  assert.match(content('reports/服务器接入.md'),/飞书会话一问一答/);
  assert.match(content('reports/服务器接入.md'),/只比对指纹/);
  put('center','global/server.json',JSON.stringify({...config,plugin:{...config.plugin,version:'7.244.0'}}));
  const view=resolve(ctx,identities[1]);
  assert(view.limited);assert(view.items.some(i=>i.id==='F01'&&i.status==='待更新'&&!i.pins.length));
  assert.equal(requests.length,1);
  assert(catalog(ctx).all.find(s=>s.id==='G02').status==='offline');
});

test('连接时间额度用尽时保留前一次报告，增加额度后可继续',t=>{
  const {ctx,remote,content,read}=lab(t);
  scan(ctx);
  const old=content('reports/conflicts/current.md'),checked=read('state/server.json').checkedAt;
  ctx.serverTransport=()=>{throw Error('timeout');};
  const partial=scan(ctx,{seconds:2});
  assert(!partial.complete&&partial.server.status==='timeout');
  assert.equal(content('reports/conflicts/current.md'),old);
  assert.equal(read('state/server.json').checkedAt,checked);
  ctx.serverTransport=remote;
  const back=scan(ctx);assert(back.complete&&back.resumed);
  assert.equal(back.hashed,0);assert(!back.reportWritten);
});

test('服务器旧启动行为与索引方案并列报告，普通会话不继承远程规则',t=>{
  const {ctx,put,read,content}=lab(t);
  put('synthetic',memDir+'sample-rule-index.md','SessionStart 同步后把全文注入每个对话。\n');
  put('center','global/memory-allowlist.json',JSON.stringify({schema:1,claude:['MEMORY.md','sample-rule-index.md','sample-scan.md'],codex:[]}));
  scan(ctx);
  const hit=read('state/fingerprints.json').findings.find(x=>x.topic==='startup');
  assert.equal(hit.kind,'待人工判断');assert.match(hit.note,/Claude/);
  assert.match(content('reports/服务器接入.md'),/第 1 行 启动加载方式/);
  const res=resolve(ctx,{session:'unit-session',topic:'startup'});
  assert.equal(res.issues.length,0);assert.equal(res.items.length,0);
});
