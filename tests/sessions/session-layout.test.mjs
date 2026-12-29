import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {fixture} from '../support/fixture.mjs';
import {get,set,idFor,day,target} from '../../scripts/engine/core.mjs';
import {init,binding} from '../../scripts/init-session.mjs';
import {manage} from '../../scripts/manage-sessions.mjs';
import {sessions} from '../../scripts/catalog/catalog.mjs';
import {migrateChannels} from '../../scripts/sessions/session-layout.mjs';
import {register} from '../../scripts/connect-hosted.mjs';
import {archiveFiles,claudeFeishu,codexFeishu} from '../../scripts/claude/cc-location.mjs';

function manager(t){
  const f=fixture(t),{ctx,b}=f;
  ctx.testThread='unit-session';
  set(ctx,'global/dialogue.json',{schema:1,enabled:true});
  set(ctx,'global/management.json',{schema:1,platform:'codex',key:b.key,access:'all-sessions',daily:true});
  set(ctx,'global/server.json',{schema:1,enabled:true,transport:'ssh',alias:'demo-server'});
  const entries=[{platform:'codex',key:b.key,label:'综合',scope:'general',day:day()}];
  const names=new Map([[b.key,'综合']]);
  ctx.rosterProvider=()=>({names,current:entries.map(p=>p.key),verified:['codex']});
  ctx.codexDiscovery=()=>({entries,children:0,skipped:0});
  ctx.claudeTransport=()=>({entries:[],skipped:0});
  return {...f,names,entries};
}
test('同项目不同标题、同标题不同编号和飞书工作区按稳定身份建档，刷新及改名保留历史',t=>{
  const {ctx,b,cwd,entries,names,content}=manager(t);
  const ids=['dev','qa','app','air','another'];
  const titles=['开发','质检','飞书日常','国际机票质检测试','开发'];
  const add=ids.map((session,i)=>{
    const pin={platform:'codex',key:idFor('codex\0'+session),scope:'general',label:i===2||i===3?'其他':'综合',day:day(),
       ...(i===2?{project:'飞书'}:i===3?{project:'测试'}:{})};
    entries.push(pin);names.set(pin.key,titles[i]);
    return pin;
  });
  const first=init(ctx,{session:'dev',cwd});
  set(ctx,first.folder+'/memory.md','独立历史');
  for(let i=0;i<2;i++){
    const r=manage(ctx,{refresh:true});
    assert.equal(r.discovery.created,i?0:4);
    assert.equal(sessions(ctx).length,6);
    for(const [j,pin] of add.entries()){
      const current=binding(ctx,pin);
      assert.equal(current.folder,(j===2?codexFeishu:'conversations/codex')+'/'+titles[j]+'-'+pin.key.slice(0,8));
      assert.equal(init(ctx,{session:ids[j],cwd}).folder,current.folder);
    }
    assert.equal(content(binding(ctx,first).folder+'/memory.md'),'独立历史');
    assert(!fs.existsSync(target(ctx,first.folder)));
    assert.equal(binding(ctx,b).folder,'conversations/codex/综合主对话-'+b.key.slice(0,8));
  }
  names.set(first.key,'飞书日常');manage(ctx,{refresh:true});
  const after=binding(ctx,first);
  assert(after.folder.startsWith('conversations/codex/飞书日常-'));
  assert.equal(content(after.folder+'/memory.md'),'独立历史');
  names.set(first.key,'../../越界');manage(ctx,{refresh:true});
  assert.equal(binding(ctx,first).folder,after.folder);
  assert.equal(manage(ctx,{remove:add[2].key}).removed,1);
  assert.equal(binding(ctx,add[2]),null);
  assert.equal(manage(ctx,{refresh:true}).discovery.created,0);
});
function oldChannel(t){
  const f=fixture(t),{ctx}=f;
  const pin={platform:'feishu',label:'日常',profile:'channel',key:'a'.repeat(20),channelKey:'b'.repeat(64)};
  const name='日常-aaaaaaaa',legacy='conversations/feishu/'+name;
  set(ctx,'global/hosted.json',{schema:1,entries:[pin]});
  set(ctx,'state/bindings/feishu/'+pin.key+'.json',{label:pin.label,name});
  for(const file of archiveFiles)set(ctx,legacy+'/'+file,file==='scope.json'?{platform:'feishu',key:pin.key,label:pin.label,scope:'general'}:file==='sources.json'?{ids:['F01']}:'历史');
  set(ctx,legacy+'/RULES.md','[记忆](./memory.md) [清单](../../../management/全部对话.md)');
  return {...f,pin,name,legacy};
}
test('有频道指纹的旧档进入 Claude 飞书，保持身份与断点，重复迁移幂等',t=>{
  const {ctx,pin,name,content}=oldChannel(t);
  const cursor='state/dialogue/'+pin.key+'.json';
  set(ctx,cursor,{offset:123});
  assert.equal(migrateChannels(ctx),1);
  assert.equal(migrateChannels(ctx),0);
  const b=binding(ctx,pin);
  assert.equal(b.folder,claudeFeishu+'/'+name);
  assert.equal(content(b.folder+'/RULES.md'),'[记忆](./memory.md) [清单](../../../../management/全部对话.md)');
  assert.equal(content(b.folder+'/memory.md'),'历史');
  assert.equal(get(ctx,cursor).offset,123);
  assert(!fs.existsSync(target(ctx,'conversations/feishu')));
  assert(!register(ctx,pin).created);
  assert.equal(sessions(ctx).filter(s=>s.platform==='feishu').length,1);
});
test('未核实的旧频道和同编号冲突绝不合并或覆盖',t=>{
  const {ctx,pin,name,legacy,content}=oldChannel(t);
  set(ctx,'global/hosted.json',{schema:1,entries:[]});
  assert.throws(()=>migrateChannels(ctx));
  set(ctx,'global/hosted.json',{schema:1,entries:[pin]});
  set(ctx,claudeFeishu+'/'+name+'/memory.md','保留');
  assert.throws(()=>migrateChannels(ctx));
  assert.equal(content(legacy+'/memory.md'),'历史');
  assert.equal(content(claudeFeishu+'/'+name+'/memory.md'),'保留');
});
