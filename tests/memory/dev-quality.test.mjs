import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,countReads} from '../support/fixture.mjs';
import {init,hook} from '../../scripts/init-session.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {get,set} from '../../scripts/engine/core.mjs';
import {devDocs,devIds,devScope} from '../../scripts/engine/dev-quality.mjs';
import {reconcile} from '../../scripts/memory/external-memory.mjs';
import {overlaps} from '../../scripts/engine/compare.mjs';

test('开发和质检按已绑定会话共用一套外置记忆，改名不漂移，项目其他对话隔离',t=>{
  const {ctx,cwd,put}=fixture(t);
  const file=d=>d.locator.slice('desktop:'.length);
  for(const doc of devDocs)put('desktop',file(doc),'# '+doc.name+'\n- @rule language zh\n');
  const members=['developer','tester'];
  for(const session of members){
    const s=init(ctx,{session,cwd});
    const loc=s.folder+'/scope.json';
    set(ctx,loc,{...get(ctx,loc),sharedMemory:devScope,title:'改过名'});
    const {result,reads}=countReads(()=>hook(ctx,{source:'resume',session_id:session,cwd}));
    assert.match(result.hookSpecificOutput.additionalContext,/D01、D02.*开发与质检/);
    assert(!reads.some(f=>f.endsWith('.md')));
    assert.deepEqual(get(ctx,s.folder+'/sources.json').ids.slice(-2),devIds);
  }
  const outsider=init(ctx,{session:'same-title',cwd});
  set(ctx,outsider.folder+'/scope.json',{...get(ctx,outsider.folder+'/scope.json'),title:'开发'});
  init(ctx,{session:'seller',scope:'quote',cwd});
  init(ctx,{session:'developer',platform:'claude',cwd});
  assert(scan(ctx).complete);
  assert(scan(ctx,{quote:true,session:'seller'}).complete);
  for(const session of members){
    const r=resolve(ctx,{session,lessons:true});
    assert.deepEqual(r.scopeIds.slice(-2),devIds);
    assert.equal(r.lessons.external.filter(e=>devIds.includes(e.id)&&e.status==='已索引').length,2);
    assert(!r.scopeIds.includes('Q01'));
  }
  for(const options of [{session:'unit-session'},{session:'same-title'},{session:'seller'},{session:'developer',platform:'claude'}]){
    const r=resolve(ctx,{...options,lessons:true});
    assert(!r.items.some(s=>devIds.includes(s.id)));
    assert(!r.scopeIds.some(s=>devIds.includes(s)));
  }
  const entries=get(ctx,'state/fingerprints.json').entries;
  assert(!('D01' in get(ctx,'state/quote/state/fingerprints.json').entries));
  for(const session of [...members,'same-title']){
    const b=init(ctx,{session,cwd}),spec=get(ctx,b.folder+'/scope.json');
    const e=entries['C-'+b.key],external=entries.D01;
    assert.equal(overlaps(external,{scope:devScope},e,{scope:'session'}),members.includes(session));
    const matches=reconcile(spec,['language zh'],{D01:external});
    assert.equal(!!matches['language zh']?.covered,members.includes(session));
  }
  put('desktop',file(devDocs[1]),'# 变化后须检查\n- @rule language en\n');
  assert(resolve(ctx,{session:'tester',lessons:true}).lessons.pendingRefresh);
  assert(scan(ctx).complete);
  assert.match(resolve(ctx,{session:'developer'}).items.find(r=>r.id==='D02').pins[0].summary,/英文/);
  const loc=init(ctx,{session:'tester',cwd}).folder+'/scope.json';
  const spec=get(ctx,loc);delete spec.sharedMemory;set(ctx,loc,spec);
  assert(!init(ctx,{session:'tester',cwd}).sources.includes('D01'));
  assert(!resolve(ctx,{session:'tester'}).items.some(r=>r.id==='D02'));
});
