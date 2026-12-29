import test from 'node:test';
import assert from 'node:assert/strict';
import {notifyWindows} from '../../scripts/reports/notify-windows.mjs';
import {hash} from '../../scripts/engine/core.mjs';

const basic={title:'全局规则管理',body:'新增候选 2 项，规则冲突 1 项。',tag:'run-42'};
const simulated=run=>({self:false,notifyWindowsTransport:run});

test('Windows 通知只将内容交给标准输入，使用安全文本节点与稳定短标识',()=>{
  const notice={...basic,title:'<规则> & "记忆" 👨‍💻',body:'</text><actions/>\n$($env:EXAMPLE)；\'&<>',tag:'同一批次'.repeat(20)};
  const seen=[];
  const ctx=simulated((exe,args,opts)=>{
    seen.push({exe,args,opts});
    return {status:0,stdout:'accepted'};
  });
  const ok={ok:true,reason:'accepted'};
  assert.deepEqual(notifyWindows(ctx,notice),ok);
  assert.deepEqual(notifyWindows(ctx,{...notice,body:'已改变的正文'}),ok);
  assert.deepEqual(notifyWindows(ctx,basic),ok);
  const {exe,args,opts}=seen[0];
  assert.match(exe,/System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
  assert.equal(opts.shell,false);
  assert.equal(opts.windowsHide,true);
  assert(opts.timeout>0&&opts.timeout<10000);
  assert(args.includes('-NonInteractive')&&args.includes('-NoProfile')&&args.includes('Hidden'));
  assert.deepEqual(args,seen[2].args);
  for(const v of Object.values(notice))assert(!args.join(' ').includes(v));
  const ps=args.at(-1);
  assert.match(ps,/\.InnerText=\$title/);
  assert.match(ps,/\.InnerText=\$body/);
  assert(ps.indexOf('$notifier.Setting')>0&&ps.indexOf('$notifier.Setting')<ps.indexOf('$notifier.Show'));
  assert.doesNotMatch(ps,/Invoke-Expression|Start-Process|Set-ItemProperty|Add-Type/i);
  const [tag,title,body]=opts.input.split('\n');
  assert.equal(tag,hash(notice.tag).slice(0,16));
  assert.equal(tag,seen[1].opts.input.split('\n')[0]);
  assert.notEqual(tag,seen[2].opts.input.split('\n')[0]);
  assert.equal(Buffer.from(title,'base64').toString('utf8'),notice.title);
  assert.equal(Buffer.from(body,'base64').toString('utf8'),notice.body);
});

test('通知关闭、组策略、超时、异常及不可信输出均不记为已投递',()=>{
  for(const [expected,reply] of [
    ['policy',{status:0,stdout:'policy'}],['disabled',{status:0,stdout:'disabled'}],
    ['unavailable',{status:0,stdout:'unavailable'}],['failed',{status:0,stdout:'failed'}],
    ['timeout',{error:{code:'ETIMEDOUT'}}],['unavailable',{status:1,stdout:'accepted'}],
    ['failed',{status:0,stdout:'accepted\nUNTRUSTED'}],['failed',{status:0,stdout:''}],
    ['unavailable',{error:{code:'ENOENT'}}]
  ])assert.deepEqual(notifyWindows(simulated(()=>reply),basic),{ok:false,reason:expected});
  assert.deepEqual(notifyWindows(simulated(()=>{throw Error('UNTRUSTED');}),basic),{ok:false,reason:'failed'});
});

test('模拟环境不调用真实系统，拒绝空白、非法 XML 字符、超长字段和本地挂载',()=>{
  let calls=0;
  const ctx=simulated(()=>{calls++;});
  for(const input of [null,{},...[
    {tag:''},{tag:' '.repeat(4)},{tag:'t'.repeat(257)},{title:'a'.repeat(129)},
    {body:'a'.repeat(1025)},{title:'x\x00'},{body:'x\uFFFF'},{body:'坏字符\uD800'},
    {body:42}
  ].map(x=>({...basic,...x}))])assert.deepEqual(notifyWindows(ctx,input),{ok:false,reason:'invalid'});
  assert.equal(notifyWindows({self:false},basic).reason,'unsupported');
  assert.equal(notifyWindows({...ctx,server:'mount'},basic).reason,'unsupported');
  assert.equal(calls,0);
});
