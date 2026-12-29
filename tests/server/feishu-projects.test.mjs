import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fixture} from '../support/fixture.mjs';
import {hash,idFor} from '../../scripts/engine/core.mjs';
import {walkRecords} from '../../scripts/memory/record-stream.mjs';
import {parseChannelMessage} from '../../scripts/server/feishu-message.mjs';
import {discoverFeishuWorker,normalizeFeishuPin} from '../../scripts/server/feishu-projects.mjs';

const actor='ou_'+'b'.repeat(32),other='ou_'+'f'.repeat(32),room=i=>'oc_'+String(i).repeat(32);
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const key=n=>idFor('feishu\0'+uuid(n));
const fingerprint=(n,r)=>hash(['feishu-v1',key(n),room(r),actor].join('\0'));
const pins=['日常','飞书综合'].map((label,i)=>({platform:'feishu',profile:'channel',label,key:key(i+1),channelKey:fingerprint(i+1,i+1)}));
const record=e=>JSON.stringify(e)+'\n';
function sandbox(t){
  const {home,ctx,put}=fixture(t);
  const root=ctx.synthetic=path.join(fs.realpathSync(home),'server');
  const cwd=path.join(root,'feishu-chat'),folder='.claude/projects/-home-demo-feishu-chat/';
  fs.mkdirSync(cwd,{recursive:true});
  const msg=(n,r=1,who=actor,kind='group')=>({
    type:'user',sessionId:uuid(n),cwd,timestamp:'2026-12-25T10:00:00.000Z',isMeta:true,
    origin:{kind:'channel',server:'feishu'},userType:'external',
    message:{role:'user',content:'<channel source="feishu" chat_id="'+room(r)+'" message_id="om_abcdefgh" user="'+who+
      '" chat_type="'+kind+'" ts="2026-12-25 18:00:00" parent_id="">\nPRIVATE_TEXT\n</channel>'}
  });
  const save=(n,data,dir=folder)=>put('synthetic',dir+uuid(n)+'.jsonl',data);
  for(const i of [1,2])save(i,record(msg(i,i)));
  const opened=[];
  const deps={fs:{...fs,openSync:(file,...args)=>{opened.push(file);return fs.openSync(file,...args);}},path,root,hash,walkRecords,parseChannelMessage};
  const run=(known=[])=>discoverFeishuWorker(deps,pins,Date.now()+5000,known);
  return {root,folder,msg,save,opened,deps,run};
}

test('按既有群和发送者绑定其他飞书主会话，只读顶层未登记文件，输出限定字段',t=>{
  const {root,folder,msg,save,opened,deps,run}=sandbox(t);
  const file=save(3,record({type:'assistant',message:{content:'response'}})+record(msg(3)));
  const second=save(4,record(msg(4,2)));
  save(5,record(msg(5)),folder+'nested/');
  save(6,record(msg(6)),'.claude/projects/-home-demo/');
  const a=run();
  assert.equal(a.skipped,0);assert.deepEqual(opened.sort(),[file,second].sort());
  assert.deepEqual(a.entries.map(x=>x.label).sort(),['日常','飞书综合'].sort());
  for(const [i,n] of [3,4].entries()){
    const p=a.entries.find(e=>e.key===key(n));
    assert.equal(p.channelKey,fingerprint(n,i+1));assert.notEqual(p.channelKey,pins[i].channelKey);
    assert.deepEqual(normalizeFeishuPin({...p,id:uuid(n),room:room(i+1),actor,text:'PRIVATE_TEXT'}),p);
  }
  const text=JSON.stringify(a);
  for(const privateData of [uuid(3),uuid(4),actor,room(1),room(2),'om_abcdefgh','PRIVATE_TEXT',root])assert(!text.includes(privateData));
  assert.deepEqual(run(a.entries.map(x=>x.key)),{entries:[],skipped:0});assert.equal(opened.length,2);
  const inline=vm.runInNewContext('('+discoverFeishuWorker.toString()+')');
  assert.equal(JSON.stringify(inline(deps,pins,Date.now()+5000)),text);
});

test('混合发言者、混群、私聊、机器人、代理、伪造身份和多余尾行都不接入',t=>{
  const {msg,save,run}=sandbox(t);
  save(3,record(msg(3))+record(msg(3,2)));
  save(4,record(msg(4))+record(msg(4,1,other)));
  save(5,record(msg(5,1,actor,'p2p')));
  save(6,record({...msg(6),userType:'bot'}));
  save(7,record({...msg(7),isSidechain:true}));
  save(8,record({...msg(8),isMeta:false}));
  save(9,record(msg(9,3)));
  save(10,record(msg(11)));
  save(11,record({...msg(11),cwd:'../foreign'}));
  save(12,record(msg(12))+'incomplete');
  save(13,record({...msg(13),origin:{kind:'channel',server:'other'}}));
  save(14,record({...msg(14),isSynthetic:true}));
  save(15,record(msg(15))+'x'.repeat(160*1024));
  const result=run();assert.equal(result.skipped,13);assert.deepEqual(result.entries,[]);
});

test('拒绝硬链接、文件替换、超时和未知登记；校验失败不输出身份原文',t=>{
  const {msg,save,opened,run,deps}=sandbox(t);
  const log=save(3,record(msg(3)));fs.linkSync(log,log+'.link');
  const changed=save(4,record(msg(4)));
  deps.walkRecords=(...args)=>{
    const result=walkRecords(...args);fs.appendFileSync(changed,record(msg(4,2)));return result;
  };
  assert.deepEqual(run(),{entries:[],skipped:2});assert(!opened.includes(log));
  assert.throws(()=>discoverFeishuWorker(deps,pins,Date.now()-1),/未通过核验/);
  assert.throws(()=>discoverFeishuWorker(deps,[pins[0],pins[0]],Infinity),/未通过核验/);
  assert.throws(()=>run([uuid(6)]),/未通过核验/);
  for(const change of [{scope:'quote'},{label:'综合'},{channelKey:actor},{key:uuid(3)},{platform:'codex'},{profile:'zonghe'}])
    assert.throws(()=>normalizeFeishuPin({...pins[0],scope:'general',...change}),/不合规/);
});

test('按块核验完整文件，超出首批额度的异群记录不会漏判',t=>{
  const {msg,save,run}=sandbox(t);
  const chunk=record({type:'tool',text:'x'.repeat(256*1024)}).repeat(65);
  const log=save(3,record(msg(3))+chunk+record(msg(3,2)));
  assert.deepEqual(run(),{entries:[],skipped:1});
  fs.writeFileSync(log,chunk+record(msg(3)));
  assert.equal(run().entries[0].label,'日常');
});
