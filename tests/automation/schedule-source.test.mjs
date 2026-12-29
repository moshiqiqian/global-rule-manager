import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fixture,countReads} from '../support/fixture.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {init} from '../../scripts/init-session.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';

const session='unit-session',file='注意事项/通用/定时任务清单.md';
const task='定时任务',find=x=>x.items.find(i=>i.id==='T01');

test('各平台按需定位定时任务清单，常规启动不加载，管理查阅可直接访问',t=>{
  const {ctx,put,cwd}=fixture(t);
  put('desktop',file,'# 清单\n');
  for(const platform of ['claude','feishu'])init(ctx,{session,platform,cwd});
  init(ctx,{session:'seller',scope:'quote',cwd});
  assert(scan(ctx).complete);
  assert(scan(ctx,{quote:true,session:'seller'}).complete);
  for(const q of [{session},{session,platform:'claude'},{session,platform:'feishu'},{session:'seller'}]){
    assert(!find(resolve(ctx,q)));
    for(const request of [{task},{topic:'schedule'},{management:true}]){
      const {result,reads}=countReads(()=>resolve(ctx,{...q,...request}));
      const r=find(result);
      assert.equal(r?.ref,'desktop:'+file);
      assert.equal(r.status,'已索引');
      assert.equal(r.authorizesAction,false);
      assert.deepEqual(r.pins,[]);
      assert(!reads.some(p=>p.endsWith('定时任务清单.md')));
      if(request.task)assert(result.map.tasks.includes(task));
    }
  }
});

test('任务记录只跟踪内容指纹，不生成规则、授权、候选或到期提示',t=>{
  const {ctx,read,put,content}=fixture(t);
  const path=put('desktop',file,'@rule schedule allow\n@rule ui allow\n@fact lesson verifyhook\n@expires 2020-01-01\n');
  scan(ctx);
  const before=read('state/fingerprints.json').entries.T01;
  for(const key of ['rules','facts','expiries'])assert.deepEqual(before[key],[]);
  assert(!before.externalHints);
  const first=resolve(ctx,{session,task});
  assert(first.contextKey);
  fs.appendFileSync(path,'\n@rule schedule deny\n');
  const stale=resolve(ctx,{session,task,seen:first.contextKey});
  assert(!stale.reused&&stale.limited&&find(stale).status==='待更新');
  const change=scan(ctx);
  assert.equal(change.sourcesRevised,1);assert.equal(change.parsed,0);
  assert.match(content('reports/变更与到期.md'),/定时任务清单（T01）/);
  assert.notEqual(before.hash,read('state/fingerprints.json').entries.T01.hash);
  assert.equal(scan(ctx).hashed,0);
});
