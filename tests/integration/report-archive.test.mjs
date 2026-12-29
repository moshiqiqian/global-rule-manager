import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fixture} from '../support/fixture.mjs';
import {report} from '../../scripts/reports/reports.mjs';

function sandbox(t){
  const f=fixture(t);
  const {ctx,pathFor}=f;
  t.mock.method(Date,'now',()=>Date.parse('2026-12-25T01:00:00Z'));
  const publish=(options={})=>report(ctx,{cat:{all:[],bound:[]},entries:{},findings:[],queue:[],memory:{candidates:[]},
    gaps:[],limited:[],quote:false,skipped:0,unmapped:0,...options});
  const files=dir=>fs.readdirSync(pathFor('center',dir)).sort();
  return {...f,publish,files};
}
const conflicts='reports/conflicts',pending='reports/pending',candidates='memory/candidates';
const memory={candidates:[{id:'M-00000000000001',fact:'language zh',scope:'general',sources:[{id:'G03',line:2}]}]};

test('首次发布只保留当前页，内容变化前按页归档，历史编号可追溯',t=>{
  const {publish,files,read,content}=sandbox(t);
  const a=publish(),old=content(conflicts+'/current.md'),oldMemory=content(candidates+'/current.md');
  for(const dir of [conflicts,pending,candidates])assert.deepEqual(files(dir),['current.md']);
  assert.equal(publish().published,false);
  const b=publish({skipped:1});
  assert.notEqual(a.reportId,b.reportId);
  assert.equal(content(conflicts+'/'+a.reportId+'.md'),old);
  assert.notEqual(content(conflicts+'/current.md'),old);
  assert.deepEqual(files(conflicts),[a.reportId+'.md','current.md']);
  for(const dir of [pending,candidates])assert.deepEqual(files(dir),['current.md']);
  assert.equal(read('state/report.json').history[a.reportId].memory,'current.md');
  publish({skipped:1,memory});
  assert.deepEqual(files(conflicts),[a.reportId+'.md','current.md']);
  for(const dir of [pending,candidates])assert.deepEqual(files(dir),[b.reportId+'.md','current.md']);
  const history=read('state/report.json').history;
  for(const id of [a.reportId,b.reportId]){
    assert.equal(history[id].memory,b.reportId+'.md');
    assert.equal(content(candidates+'/'+history[id].memory),oldMemory);
  }
  assert.match(content(candidates+'/current.md'),/M-00000000000001/);
});

test('旧快照按内容复用，保留既有验收链接，普通与报价各自归档',t=>{
  const {publish,files,put,content,read}=sandbox(t);
  const a=publish({memory}),previous=content(candidates+'/current.md');
  const existing='2026-12-15-1111111111.md';
  put('center',candidates+'/'+existing,previous);
  publish();
  assert.equal(read('state/report.json').history[a.reportId].memory,existing);
  assert.deepEqual(files(candidates),[existing,'current.md']);
  publish({memory,skipped:1});
  publish({skipped:1});
  assert.equal(content(candidates+'/'+existing),previous);
  const names=files(candidates);
  assert.equal(names.length,3);
  assert.equal(names.filter(name=>content(candidates+'/'+name)===previous).length,1);
  const quote=publish({quote:true,memory});
  publish({quote:true});
  assert.deepEqual(files('state/quote/'+candidates),[quote.reportId+'.md','current.md']);
  assert.equal(content('state/quote/'+candidates+'/'+quote.reportId+'.md'),previous);
  assert.deepEqual(files(candidates),names);
});

test('同名历史内容异常时保留已有历史和现行页',t=>{
  const {publish,content,put}=sandbox(t);
  const a=publish(),old=content(conflicts+'/current.md');
  const snapshot=conflicts+'/'+a.reportId+'.md';
  put('center',snapshot,'# 留存旧记录\n');
  assert.throws(()=>publish({skipped:1}),/归档/);
  assert.equal(content(snapshot),'# 留存旧记录\n');
  assert.equal(content(conflicts+'/current.md'),old);
});
