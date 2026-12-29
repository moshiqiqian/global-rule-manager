import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture} from '../support/fixture.mjs';
import {register} from '../../scripts/connect-hosted.mjs';
import {binding} from '../../scripts/init-session.mjs';
import {folderFor,newFolder} from '../../scripts/sessions/session-folders.mjs';
import {sessions} from '../../scripts/catalog/catalog.mjs';
import {paths,get,set} from '../../scripts/engine/core.mjs';

test('桌面的规则中心跟随桌面位置，工作区和启动脚本分别定位',t=>{
  const {ctx}=fixture(t);
  const next=paths({desktop:ctx.desktop});
  assert.equal(next.center,path.join(ctx.desktop,'注意事项','全局规则管理'));
  assert(!next.center.startsWith(next.project+path.sep));
});
test('短号相同时延长后一个档案编号，权限与目录仍匹配完整标识',t=>{
  const {ctx}=fixture(t);
  const pins=['a','b','c'].map(n=>({platform:'claude',scope:'general',label:'其他',profile:'lunwen',key:'0123456789ab'+n.repeat(8)}));
  for(const pin of pins)assert(register(ctx,pin).created);
  for(const [i,pin] of pins.entries()){
    const b=binding(ctx,pin);
    assert.equal(b.folder,'conversations/claude/论文-'+pin.key.slice(0,[8,12,20][i]));
    assert.equal(b.key,pin.key);
    assert(!register(ctx,pin).created);
  }
  assert.equal(sessions(ctx).length,4);
  const p=pins[0];
  for(const bad of ['../../其他-'+p.key,'综合-01234567','论文-deadbeef',null])assert.throws(()=>folderFor(p,bad));
  set(ctx,'state/bindings/claude/'+p.key+'.json',{label:p.label,name:'论文-0123456789ab'});
  assert.throws(()=>binding(ctx,p));
});
test('旧档案绑定保持可读，目录名称无法授予综合管理权',t=>{
  const {ctx,b}=fixture(t);
  const file='state/bindings/codex/'+b.key+'.json';
  const old=folderFor(b);
  fs.renameSync(path.join(ctx.center,b.folder),path.join(ctx.center,old));
  set(ctx,file,{label:b.label});
  assert.equal(binding(ctx,b).folder,old);
  assert.equal(sessions(ctx).length,1);
  assert.equal(newFolder(ctx,b,true),'conversations/codex/综合主对话-'+b.key.slice(0,8));
  assert.equal(get(ctx,'global/management.json',null),null);
});
