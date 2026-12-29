import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture,countReads} from '../support/fixture.mjs';
import {quoteDocuments,readQuoteDocument} from '../../scripts/quote-documents.mjs';
import {init} from '../../scripts/init-session.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {model} from '../../scripts/lineage.mjs';
import {catalog} from '../../scripts/catalog/catalog.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {set} from '../../scripts/engine/core.mjs';

test('综合、其他项目、Claude、飞书能定位两份原件，查阅不会给这些对话追加生效规则和管理权',t=>{
  const {ctx,cwd,q}=fixture(t);
  const ids=['Q01','Q02'];
  const callers=['codex','claude','feishu'].map(platform=>({platform,session:'reader-'+platform,cwd:ctx.project}));
  for(const o of callers)init(ctx,o);
  init(ctx,{session:'seller',scope:'quote',cwd});
  scan(ctx);
  for(const o of [...callers,{session:'unit-session'}]){
    const before=resolve(ctx,o);
    assert(!before.quoteDocuments);
    const {result:r,reads}=countReads(()=>resolve(ctx,{...o,task:'报价',lessons:true}));
    assert.deepEqual(r.quoteDocuments.map(d=>d.id),ids);
    assert(r.quoteDocuments.every(d=>d.status==='可查阅'&&d.maintainedBy==='报价对话'));
    assert.equal(r.scope,'general');
    assert.deepEqual(r.scopeIds,before.scopeIds);
    assert(!r.items.some(s=>ids.includes(s.id)));
    assert(!reads.includes(q)&&!reads.some(f=>f.replaceAll('\\','/').includes('/quote/')));
    assert(!r.management);
  }
  const tree=model(ctx,catalog(ctx));
  for(const id of ids){
    const row=tree.rows.find(r=>r.id===id);
    assert.equal(row.why,'报价对话维护');assert.equal(row.scope,'所有对话按需查阅');assert.equal(row.status,'ready');
  }
  assert(!tree.rows.find(r=>r.id==='S04').scope.includes('所有对话'));
});
test('原件按需单独读取，可按行查阅，不需要管理绑定，不写入普通记忆或将查阅当作授权',t=>{
  const {ctx,q,b,content,scanText}=fixture(t);
  set(ctx,'global/management.json',{schema:1,platform:'codex',key:b.key,access:'all-sessions',daily:true});
  fs.appendFileSync(q,'NEW_SAMPLE_MARKER\n');
  const orig=content(b.folder+'/inbox.md');
  const {reads,result}=countReads(()=>readQuoteDocument(ctx,{id:'Q01',from:3,to:3}));
  assert.equal(result.content,'NEW_SAMPLE_MARKER');
  assert(!reads.some(f=>f.includes('报价注意事项.md')||f.startsWith(ctx.center+path.sep)&&f!==q));
  assert(readQuoteDocument(ctx,{id:'Q02'}).content.includes('隔离来源'));
  assert.equal(content(b.folder+'/inbox.md'),orig);
  assert(!scanText().includes('NEW_SAMPLE_MARKER'));
  for(const id of ['S04','G01','../Q01','Q03',undefined])assert.throws(()=>readQuoteDocument(ctx,{id}));
  for(const params of [{from:2,to:1},{from:0},{to:'x'},{from:999}])assert.throws(()=>readQuoteDocument(ctx,{id:'Q01',...params}));
});
test('原件有变化时不能沿用上次索引，硬链接和失效来源不开放',t=>{
  const {ctx,q,home}=fixture(t);scan(ctx);
  const o={session:'unit-session',topic:'quote'};
  const r=resolve(ctx,o);
  assert(r.contextKey&&r.quoteDocuments.length===2);
  assert(resolve(ctx,{...o,seen:r.contextKey}).reused);
  fs.appendFileSync(q,'\n# changed\n');
  const current=resolve(ctx,{...o,seen:r.contextKey});
  assert(!current.reused);assert.notEqual(current.contextKey,r.contextKey);
  const link=path.join(home,'second.md');fs.linkSync(q,link);
  assert.throws(()=>readQuoteDocument(ctx,{id:'Q01'}));
  assert.equal(quoteDocuments(ctx)[0].status,'已阻止');
  assert(resolve(ctx,o).limited);
  fs.unlinkSync(q);
  assert.equal(quoteDocuments(ctx)[0].status,'未找到');
  assert.throws(()=>readQuoteDocument(ctx,{id:'Q01'}));
});
