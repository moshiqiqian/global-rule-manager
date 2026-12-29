import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {hash,inside,set,skill} from '../../scripts/engine/core.mjs';
import {archiveFiles,baseFolder,ccIndex,ccPath,ccSettings,sessionLocator} from '../../scripts/claude/cc-location.mjs';
import {identity,operate,removeCC,storeCandidate,storeWorker} from '../../scripts/claude/cc-store.mjs';

function session(digit,label='综合'){
  const key=digit.repeat(20),scope=label==='报价'?'quote':'general';
  const binding={schema:1,platform:'claude',key,scope,label};
  return {...binding,folder:ccIndex+'/'+label+'-'+key.slice(0,8),files:{
    'scope.json':JSON.stringify(binding),'sources.json':JSON.stringify({schema:1,ids:['C01']}),
    'memory.md':'\ufeff# 已确认\r\n'+key+'\r\n','RULES.md':'# 规则\n','inbox.md':'# 收件箱',
    'conflicts.md':'旧复核','pending.md':'旧待办'
  }};
}

// 所有文件和模拟 SSH 调用都限制在本次测试的独立临时目录内。
function sandbox(t){
  const parent=fs.realpathSync.native(path.join(skill,'tests'));
  const home=fs.realpathSync.native(fs.mkdtempSync(path.join(parent,'.sandbox-cc-')));
  t.after(()=>{
    const resolved=fs.realpathSync.native(home);
    assert(inside(parent,resolved)&&path.dirname(resolved)===parent&&/^\.sandbox-cc-[\w-]+$/.test(path.basename(resolved)));
    fs.rmSync(resolved,{recursive:true,force:true,maxRetries:2});
  });
  const root=path.join(home,'server'),center=path.join(home,'center');
  fs.mkdirSync(path.join(root,'.claude'),{recursive:true});
  fs.mkdirSync(center);
  const env={fs,path,hash,randomUUID,root:fs.realpathSync.native(root),uid:fs.lstatSync(root).uid};
  const ctx={center,self:false,ccStoreTransport:job=>storeWorker(env,job)};
  const run=(action,...rows)=>operate(ctx,action,rows);
  const file=(b,name='')=>path.join(root,ccPath(b.key),name);
  const read=(b,name)=>fs.readFileSync(file(b,name),'utf8');
  return {ctx,env,run,file,read};
}
test('批量迁移七份文件并逐件验指纹，重试和创建均不能覆盖已有记忆',t=>{
  const {ctx,run,file,read}=sandbox(t),a=session('a'),b=session('b','报价');
  const imported=run('import',a,b);
  assert.deepEqual(run('verify',identity(a),identity(b)),imported);
  assert.deepEqual(run('import',a,b),imported);
  for(const [i,s] of [a,b].entries()){
    assert.deepEqual(fs.readdirSync(file(s)).sort(),archiveFiles.slice().sort());
    for(const n of archiveFiles){
      assert.equal(read(s,n),s.files[n]);
      assert.equal(imported[i].digests[n],hash(s.files[n]));
    }
  }
  const other={...b,files:{...b.files,'memory.md':'不能覆盖'}};
  assert.throws(()=>run('import',a,other));
  run('create',other);
  assert.equal(read(b,'memory.md'),b.files['memory.md']);
  const transport=ctx.ccStoreTransport;
  ctx.ccStoreTransport=job=>{
    const result=transport(job);
    result[0].digests['memory.md']='0'.repeat(64);
    return result;
  };
  assert.throws(()=>run('import',a));
});
test('候选只追加一次，发布报告只改变两个派生文件，改名不影响稳定标识',t=>{
  const {ctx,run,read}=sandbox(t),a=session('a'),b=session('b','报价');
  run('create',a,b);
  assert.equal(storeCandidate(ctx,a,'language zh'),true);
  assert.equal(storeCandidate(ctx,a,'language zh'),false);
  assert.throws(()=>storeCandidate(ctx,a,'arbitrary text'));
  assert.throws(()=>run('capture',{...identity(a),fact:'@fact language zh\nextra'}));
  assert.equal(read(a,'inbox.md'),'# 收件箱\n- @fact language zh\n');
  const reports={'pending.md':'新待办','conflicts.md':'新复核'};
  run('report',{...identity(a),files:reports});
  run('rename',{...identity(a),title:'新的会话名称'});
  for(const n of archiveFiles){
    assert.equal(read(b,n),b.files[n]);
    if(n==='scope.json')assert.deepEqual(JSON.parse(read(a,n)),{...JSON.parse(a.files[n]),title:'新的会话名称'});
    else if(n!=='inbox.md')assert.equal(read(a,n),reports[n]??a.files[n]);
  }
});
test('拒绝跨平台、跨范围、跨所有者和非法路径，不接受重复编号或多余文件',t=>{
  const {ctx,env,run,file,read}=sandbox(t),a=session('a');
  run('import',a);
  assert.throws(()=>run('verify',a,a));
  assert.throws(()=>run('remove',{...identity(a),scope:'quote',label:'报价'}));
  assert.throws(()=>run('verify',{...identity(a),key:'../outside'}));
  assert.throws(()=>storeWorker({...env,uid:env.uid+1},{action:'remove',rows:[identity(a)]}));
  for(const platform of ['codex','feishu']){
    const b=session('b');
    b.files['scope.json']=JSON.stringify({...JSON.parse(b.files['scope.json']),platform});
    assert.throws(()=>run('import',b));
    assert.equal(fs.existsSync(file(b)),false);
    assert.throws(()=>storeCandidate(ctx,{...a,platform},'language zh'));
  }
  fs.writeFileSync(file(a,'outside.txt'),'保留',{flag:'wx'});
  assert.throws(()=>run('remove',a));
  assert.equal(read(a,'outside.txt'),'保留');
  assert.equal(read(a,'memory.md'),a.files['memory.md']);
});
test('移除要求匹配待清理登记，断点重试只影响目标会话',t=>{
  const {ctx,run,file,read}=sandbox(t),a=session('1'),b=session('2','报价');
  run('create',a,b);
  assert.throws(()=>removeCC(ctx,a));
  const mark=platform=>set(ctx,'global/retired-sessions.json',{schema:1,items:[
    {platform,key:a.key,pending:{label:a.label,scope:a.scope}}
  ]});
  mark('codex');assert.throws(()=>removeCC(ctx,a));
  mark('claude');assert.throws(()=>removeCC(ctx,b));
  assert.equal(read(a,'memory.md'),a.files['memory.md']);
  removeCC(ctx,a);removeCC(ctx,a);
  assert.equal(fs.existsSync(file(a)),false);
  assert.deepEqual(fs.readdirSync(path.dirname(file(a))),[b.key]);
  for(const n of archiveFiles)assert.equal(read(b,n),b.files[n]);
});
test('仅 Claude 在启用后切换服务器，丢失配置不会退回桌面创建记忆',t=>{
  const {ctx}=sandbox(t),a=session('a');
  assert.equal(baseFolder(ctx,'claude'),'conversations/claude');
  set(ctx,ccSettings,{schema:1,platform:'claude',location:'server'});
  assert.equal(baseFolder(ctx,'claude'),ccIndex);
  assert.equal(sessionLocator(a,'memory.md'),'server:'+ccPath(a.key)+'/memory.md');
  assert.throws(()=>sessionLocator(a,'../memory.md'));
  for(const platform of ['codex','feishu']){
    const base=baseFolder(ctx,platform),folder=base+'/demo-12345678';
    assert.equal(base,platform==='feishu'?'conversations/claude/飞书':'conversations/codex');
    assert.equal(sessionLocator({platform,folder},'memory.md'),'center:'+folder+'/memory.md');
  }
  fs.mkdirSync(path.join(ctx.center,ccIndex),{recursive:true});
  fs.unlinkSync(path.join(ctx.center,ccSettings));
  assert.throws(()=>baseFolder(ctx,'claude'));
  assert.equal(baseFolder(ctx,'codex'),'conversations/codex');
  assert.equal(baseFolder(ctx,'feishu'),'conversations/claude/飞书');
});
