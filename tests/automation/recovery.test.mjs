import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {ccBundle} from '../../scripts/claude/cc-bundle.mjs';
import {hash} from '../../scripts/engine/core.mjs';
import {installCCWorker} from '../../scripts/cc-install.mjs';
import {scheduledArgs,taskSpec} from '../../scripts/automation/windows-schedule.mjs';

function scratch(t){
  const base=fs.realpathSync.native(os.tmpdir());
  const dir=fs.mkdtempSync(path.join(base,'grm-test-'));
  t.after(()=>{
    assert.equal(fs.realpathSync.native(dir),dir);
    assert.equal(path.dirname(dir),base);
    assert.match(path.basename(dir),/^grm-test-\w+$/);
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:2});
  });
  return dir;
}
test('CC 独立加载，排版变化可核验，内容改动和篡改均拒绝',async t=>{
  const root=scratch(t),cfg=path.join(root,'.claude'),user=fs.statSync(root).uid;
  const env={root,fs,path,uid:user,hash,randomUUID};
  const settings=path.join(cfg,'settings.json'),list=path.join(cfg,'plugins/installed_plugins.json');
  fs.mkdirSync(path.dirname(list),{recursive:true});
  fs.writeFileSync(list,'{}');
  fs.writeFileSync(settings,JSON.stringify({sample:'A B',a:1}));
  const stamp=p=>{const s=fs.lstatSync(p,{bigint:true});return [s.mtimeNs,s.ctimeNs,s.size,s.ino].join('/')};
  const plugin={settingsStamp:stamp(settings),installStamp:stamp(list)};
  const files=ccBundle(),run=(only=false)=>installCCWorker(env,files,plugin,only);
  plugin.settingsStamp=run().settingsStamp;
  const dir=path.join(cfg,'skills/global-rule-manager');
  await import(pathToFileURL(path.join(dir,'lib/cc-review.mjs')).href);
  await import(pathToFileURL(path.join(dir,'lib/compare.mjs')).href);
  assert.doesNotMatch(files['lib/dev-quality.mjs'],/desktop|注意事项/);
  const record=path.join(dir,'installed.json'),prior=fs.readFileSync(settings,'utf8');
  const info=JSON.parse(fs.readFileSync(record,'utf8'));
  delete info.settingsLayoutDigest;
  fs.writeFileSync(record,JSON.stringify(info));
  fs.writeFileSync(settings,JSON.stringify(JSON.parse(prior))+'\n');
  assert.throws(()=>run(true));
  fs.writeFileSync(settings+'.bak','{}');assert.throws(()=>run());
  fs.writeFileSync(settings+'.bak',prior);
  const same=run();assert.equal(same.added,false);
  plugin.settingsStamp=same.settingsStamp;
  fs.writeFileSync(settings,prior+'\n');
  assert.equal(run(true).settingsStamp,stamp(settings));
  for(const edit of [prior.replace('A B','AB'),prior.replace('A B','A  B'),prior.replace('{','{"a":9,'),prior.replace('startup','change')]){
    fs.writeFileSync(settings,edit);assert.throws(()=>run(true));
  }
  fs.writeFileSync(settings,prior);
  fs.appendFileSync(path.join(dir,'lib/compare.mjs'),' ');
  assert.throws(()=>run(true));
});

test('在 Windows PowerShell 测试成功即停、失败恢复和重试次数上限',{skip:process.platform!=='win32'},t=>{
  const tmp=scratch(t),stub=path.join(tmp,'测试 retry.mjs');
  fs.writeFileSync(stub,"import fs from 'node:fs';const f=process.env.MOCK_COUNTER;const n=fs.existsSync(f)?Number(fs.readFileSync(f,'utf8')):0;fs.writeFileSync(f,String(n+1));process.exitCode=n<Number(process.env.FAIL_UNTIL)?1:0;");
  for(const [mode,fail,n,code] of [['memory',0,1,0],['daily',2,3,0],['weekly',8,4,1]]){
    const cmd=scheduledArgs(stub,mode);
    assert.match(cmd,/Start-Sleep -Seconds 900/);
    const args=cmd.slice(cmd.indexOf('"')+1,-1).replace('Start-Sleep -Seconds 900','Start-Sleep -Milliseconds 1');
    const home=path.join(tmp,mode),count=path.join(tmp,mode+'.txt');
    const r=spawnSync(taskSpec().executable,['-NoProfile','-NonInteractive','-Command',args],{windowsHide:true,encoding:'utf8',timeout:25000,
      env:{...process.env,LOCALAPPDATA:home,MOCK_COUNTER:count,FAIL_UNTIL:String(fail)}});
    assert.equal(r.status,code,r.stderr);
    assert.equal(Number(fs.readFileSync(count,'utf8')),n);
    const logs=fs.readFileSync(path.join(home,'WorkRecords/attempts.jsonl'),'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s));
    assert.equal(logs.length,n);assert.equal(logs.at(-1).exit,code);
    assert.equal(logs.at(-1).attempt,n);assert.equal(logs.at(-1).task,mode);
  }
});
