import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {idFor} from '../../scripts/engine/core.mjs';

const script=fileURLToPath(new URL('../../adapters/claude/session-memory.mjs',import.meta.url));
const session_id='00112233-4455-6677-8899-aabbccddeeff';
const event={hook_event_name:'SessionStart',source:'resume',session_id};
function fixture(t){
  const root=fs.realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));
  const home=fs.mkdtempSync(path.join(root,'.sandbox-cc-hook-'));
  t.after(()=>{
    const real=fs.realpathSync.native(home);
    assert.equal(real,home);assert.equal(path.dirname(real),root);
    assert(/^\.sandbox-cc-hook-\w+$/.test(path.basename(real)));
    fs.rmSync(real,{recursive:true,force:true,maxRetries:2});
  });
  const key=idFor('claude\0'+session_id);
  const dir=path.join(home,'.claude','rule-center','conversations',key);
  fs.mkdirSync(dir,{recursive:true});
  const env={HOME:home,USERPROFILE:home,...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})};
  const write=(file,text)=>{const f=path.join(dir,file);fs.writeFileSync(f,text);return f};
  const scope=patch=>write('scope.json',JSON.stringify({schema:1,platform:'claude',key,scope:'quote',label:'报价',...patch}));
  scope();
  write('inbox.md','- PRIVATE_TEXT');
  write('memory.md','# 已确认的对话记忆\n');
  write('RULES.md','# 会话专属规则\n');
  const run=(obj=event,args=[],exit=0)=>{
    const input=typeof obj==='string'?obj:JSON.stringify(obj);
    const ret=spawnSync(process.execPath,[script,...args],{cwd:home,encoding:'utf8',windowsHide:true,env,input,timeout:10000});
    assert.equal(ret.status,exit,ret.stderr);assert.equal(ret.stderr,'');
    assert(!ret.stdout.includes('PRIVATE_TEXT'));assert(!ret.stdout.includes(session_id));
    return ret.stdout.trim()?JSON.parse(ret.stdout):null;
  };
  return {home,dir,scope,write,run,key};
}
test('CC 精确读取当前会话的已确认条目，启动和手动调用均离线且不更改档案',t=>{
  const {home,write,run}=fixture(t);
  write('memory.md','# 已确认的对话记忆\n## 2026-12-26 用户确认的报价流程\n- 提交后先记台账。\n- 截图缺项先补图。\n- 截图缺项先补图\n');
  write('RULES.md','# 本会话\n## 本会话明确要求\n- 提交后先记台账。\n- 最后发评论。\n## 遇到同类任务时\n- PRIVATE_TEXT');
  const before=fs.readdirSync(home,{recursive:true});
  const result=run(event,['--hook']);
  assert.equal(result.hookSpecificOutput.hookEventName,'SessionStart');
  const text=result.hookSpecificOutput.additionalContext;
  for(const s of ['提交后先记台账','截图缺项先补图','最后发评论'])assert.equal(text.split(s).length,2);
  assert(!text.includes('用户确认的报价流程'));
  for(const source of ['compact','clear','startup'])assert.deepEqual(run({...event,source}),result);
  assert.deepEqual(run({session_id},['--current']),{status:'available',memory:['提交后先记台账。','截图缺项先补图。'],rules:['最后发评论。']});
  assert.deepEqual(fs.readdirSync(home,{recursive:true}),before);
});
test('CC 无已确认内容时静默，拒绝秘密、代码、来源、候选与跨会话猜测',t=>{
  const {write,run}=fixture(t);
  assert.equal(run(),null);
  write('memory.md','# 记忆\n- 密码 PRIVATE_TEXT\n- [ ] PRIVATE_TEXT\n- 可参考 https://PRIVATE_TEXT\n~~~\n- PRIVATE_TEXT\n~~~\n## 待确认\n- PRIVATE_TEXT\n');
  write('RULES.md','# 条款\n## 核对依据\n- PRIVATE_TEXT\n');
  assert.equal(run(),null);
  assert.deepEqual(run({session_id},['--current']),{status:'empty',memory:[],rules:[]});
  write('memory.md','- PRIVATE_TEXT');
  for(const patch of [{source:'fork'},{agent_id:'child'},{session_id:'../memory.md'},{agent_type:'other'},
    {session_id:'ff'+session_id.slice(2)},{hook_event_name:'Stop'},{transcript_path:'/tmp/another.jsonl'}])assert.equal(run({...event,...patch}),null);
  assert.equal(run('not json'),null);
  assert.deepEqual(run({session_id,dir:'../'},['--current']),{status:'unavailable'});
  assert.equal(run(event,['--current',session_id],2),null);
});
test('CC 对平台、范围、编号、超限、硬链接和目录跳转校验失败时不注入',t=>{
  const {home,dir,scope,write,run}=fixture(t);
  write('memory.md','- PRIVATE_TEXT');
  for(const patch of [{platform:'codex'},{platform:'feishu'},{scope:'general'},{key:'1'.repeat(20)},{schema:2}]){
    scope(patch);assert.equal(run(),null);
  }
  scope();
  write('memory.md','- PRIVATE_TEXT\n'+'x'.repeat(131072));assert.equal(run(),null);
  const f=write('memory.md','- PRIVATE_TEXT');
  fs.linkSync(f,path.join(home,'hardlinked.md'));assert.equal(run(),null);
  if(process.platform!=='win32'){
    fs.unlinkSync(f);fs.symlinkSync(path.join(home,'hardlinked.md'),f);assert.equal(run(),null);
    const linkTarget=path.join(home,'redirection');
    fs.renameSync(dir,linkTarget);fs.symlinkSync(linkTarget,dir,'dir');assert.equal(run(),null);
  }
});
