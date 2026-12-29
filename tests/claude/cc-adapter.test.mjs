import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {idFor} from '../../scripts/engine/core.mjs';

const adapter=fileURLToPath(new URL('../../adapters/claude/grm.mjs',import.meta.url));
function lab(t){
  const root=fs.realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));
  const home=fs.mkdtempSync(path.join(root,'.sandbox-grm-cc-'));
  t.after(()=>{
    const real=fs.realpathSync.native(home);
    assert(real===home&&path.dirname(real)===root&&/^\.sandbox-grm-cc-\w+$/.test(path.basename(real)));
    fs.rmSync(real,{recursive:true,force:true,maxRetries:2});
  });
  const env={HOME:home,USERPROFILE:home,...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})};
  const capture=(args)=>spawnSync(process.execPath,args,{env,encoding:'utf8',windowsHide:true,cwd:home,timeout:12000});
  const ensure=capture(['-p',"require('node:os').homedir()"]);
  assert.equal(ensure.status,0);
  assert.equal(ensure.stdout.trim(),home);
  const run=(args=[],status=0)=>{
    const r=capture([adapter,...args]);
    assert.equal(r.status,status,r.stderr);
    assert.equal(r.stderr,'');
    assert(!r.stdout.includes('PRIVATE_TEXT')&&!r.stdout.includes('unsafe-name'));
    return JSON.parse(r.stdout);
  };
  const memory=path.join(home,'.claude','projects',home.replace(/[^A-Za-z0-9]/g,'-'),'memory');
  const dir=path.join(home,'.claude','skills','global-rule-manager');
  const report=path.join(dir,'status.json');
  fs.mkdirSync(memory,{recursive:true});
  fs.mkdirSync(dir,{recursive:true});
  const put=(f,text)=>{const file=path.join(memory,f);fs.writeFileSync(file,text);return file;};
  return {home,memory,report,put,run};
}

test('CC 本机入口可离线列出共享记忆，编号与规则中心相同，清单不泄露文件名',t=>{
  const {home,memory,put,run}=lab(t);
  fs.writeFileSync(path.join(home,'.claude','CLAUDE.md'),'约定：使用界面前先询问。\n');
  put('MEMORY.md','[PRIVATE_TEXT](../outside.md) 界面\n');
  put('feishu-conversation-rules.md','飞书规则：先确认\n');
  put('unsafe-name.md','PRIVATE_TEXT\n使用界面需确认。\n');
  put('sample-approved.md','- @fact context fullmap\n- @fact performance cache\n- @fact PRIVATE_TEXT\n');
  fs.mkdirSync(path.join(memory,'other'));
  put('other/ignored.md','PRIVATE_TEXT\n');
  const before=fs.readdirSync(home,{recursive:true});
  const current=run();
  assert.equal(current.status,'available');
  assert.equal(current.files,4);
  assert.equal(current.report.status,'missing');
  assert.equal(current.entries.find(x=>x.id==='G02').status,'present');
  const list=run(['--list']);
  assert(list.items.some(x=>x.id==='F01'));
  const id='M-'+idFor('claudeunsafe-name.md');
  assert.deepEqual(list.items.find(x=>x.id===id),{id});
  const ui=run(['--search','界面']);
  assert.deepEqual(ui.items,[{id,lines:[2]}]);
  assert.deepEqual(ui.entries.find(x=>x.id==='G02').lines,[1]);
  assert.equal(run(['--search','startup']).items[0].confirmed.length,1);
  assert.equal(run(['--search','memory']).items[0].confirmed.length,2);
  assert.deepEqual(fs.readdirSync(home,{recursive:true}),before);
});

test('CC 报告按固定字段查阅，过期、损坏、无关字段不会被解释成正常回执',t=>{
  const {report,run}=lab(t);
  const summary={schema:1,checkedAt:new Date().toISOString(),files:117,checked:117,conflicts:5,candidates:2,failures:0,
    topics:['startup','rules','ui','PRIVATE_TEXT'],categories:{index:1,reference:116,extra:'PRIVATE_TEXT'},raw:'PRIVATE_TEXT'};
  const check=patch=>{
    fs.writeFileSync(report,JSON.stringify({...summary,...patch}));
    return run(['--report']).report;
  };
  const saved=check({});
  assert.equal(saved.status,'available');
  assert.equal(saved.files,117);
  assert.equal(saved.conflicts,5);
  assert.deepEqual(saved.topics,['startup','rules','ui']);
  assert.deepEqual(saved.categories,{index:1,reference:116});
  assert.equal(check({checkedAt:'2020-01-01T00:00:00.000Z'}).status,'stale');
  assert.equal(check({files:3}).status,'unverified');
  assert.equal(check({conflicts:-3}).status,'unverified');
  assert.equal(check({categories:{rules:'PRIVATE_TEXT'}}).status,'unverified');
  assert.equal(check({topics:null}).status,'unverified');
});

test('CC 适配器拒绝任意路径、额外参数、超大文件和链接',t=>{
  const {put,run,report,home}=lab(t);
  const outside=path.join(home,'outside.md');
  fs.writeFileSync(outside,'启动 PRIVATE_TEXT');
  fs.linkSync(outside,put('sample.txt','a')+'.md');
  fs.linkSync(outside,report);
  put('big.md','启动\n'+'x'.repeat(1048576));
  if(os.platform()!=='win32')fs.symlinkSync(outside,put('more.txt','b')+'.md');
  const reportRow=run(['--status']);
  assert.equal(reportRow.status,'partial');
  assert.equal(reportRow.report.status,'unverified');
  assert.equal(reportRow.readable,0);
  assert.equal(reportRow.skipped,os.platform()==='win32'?2:3);
  assert.equal(run(['--search','startup']).items.length,0);
  for(const args of [['--search','../PRIVATE_TEXT'],['--status','PRIVATE_TEXT'],['--search','constructor'],['--write']]){
    assert(run(args,2).error);
  }
});
