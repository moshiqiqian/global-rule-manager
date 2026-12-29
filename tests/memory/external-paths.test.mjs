import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fixture} from '../support/fixture.mjs';
import {externalDoc,externalFolders,externalLink} from '../../scripts/engine/external-paths.mjs';
import {fileOf,catalog,quoteDocumentSources,bootstrap} from '../../scripts/catalog/catalog.mjs';
import {devDocs,devLinks} from '../../scripts/engine/dev-quality.mjs';
import {quoteDocuments} from '../../scripts/quote-documents.mjs';

test('外置记忆按组建目录，原件、登记和管理入口指向同一文件，重复初始化保留原件',t=>{
  const {ctx,put,q,read}=fixture(t);
  const docs=[...quoteDocumentSources(),...devDocs];
  assert.deepEqual(externalFolders,['外置记忆/报价','外置记忆/开发与质检','外置记忆/综合','外置记忆/测试']);
  for(const d of docs){
    const group=d.id.startsWith('Q')?'报价':'开发与质检';
    const rel='外置记忆/'+group+'/'+d.name+'.md';
    const file=path.join(ctx.center,rel);
    assert.equal(fileOf(ctx,d),file);
    assert(fs.statSync(path.dirname(file)).isDirectory());
    assert.equal(externalLink(d.id),'['+d.name+'](../'+rel+')');
    if(d.id.startsWith('D'))assert(devLinks.includes(externalLink(d.id)));
    else assert.equal(read('global/sources.json').nodes.find(x=>x.id===d.id).locator,d.locator);
  }
  const content=fs.readFileSync(q);
  bootstrap(ctx);
  assert.deepEqual(fs.readFileSync(q),content);
  assert.throws(()=>externalDoc('../Q01'));
  put('center','外置记忆/报价/未登记.md','无效来源');
  assert(!catalog(ctx).all.some(r=>r.locator?.includes('未登记.md')));
});
test('新位置缺失时不读取遗留副本，不按名称替换来源',t=>{
  const {ctx,q,put}=fixture(t);
  put('desktop','注意事项/报价/报价规则.md','旧位置');
  assert.equal(quoteDocuments(ctx)[0].path,q);
  fs.unlinkSync(q);
  assert.equal(quoteDocuments(ctx)[0].status,'未找到');
});
