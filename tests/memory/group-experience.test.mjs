import test from 'node:test';
import assert from 'node:assert/strict';
import {groupExperience} from '../../scripts/memory/group-experience.mjs';
import {consolidate} from '../../scripts/memory/memory.mjs';
import {describeFact} from '../../scripts/engine/experience.mjs';

const a='a'.repeat(20),b='b'.repeat(20),c='c'.repeat(20);
const lesson='lesson sourcecheck',flow='flow table check-header compare-total',reverse='flow table compare-total check-header';
const empty={shared:[],pending:[]};
function fixture(keys=[a,b],scope='general'){
  const entries={};
  for(const key of [a,b,c]){
    const id='C-'+key+'-M';
    entries[id]={id,session:key,platform:'codex',kind:'记忆',scope:scope==='quote'?'quote':'session',facts:[]};
  }
  return {keys,entries,scope,candidates:[],pending:new Set(),reviews:[]};
}
function approve(input,key,fact){
  input.entries['C-'+key+'-M'].facts.push({fact,approved:true,line:1});
}
function candidate(input,key,fact,type='verified'){
  const evidence={id:'D-'+key,session:key,scope:input.scope,facts:[{fact,type,line:1,time:'2026-01-01T00:00:00.000Z'}]};
  const [candidate]=consolidate({[evidence.id]:evidence}).candidates;
  input.candidates.push(candidate);
  return candidate;
}

test('同组正式经验去重，只有有据可查的验证方法作为提示共享，普通经验仅汇总',()=>{
  const input=fixture([b,a,a]);
  approve(input,b,lesson);
  approve(input,a,lesson);
  approve(input,b,'project modules');
  candidate(input,a,flow);
  candidate(input,b,flow,'request');
  candidate(input,a,'lesson rulechanges','correction');
  const before=structuredClone(input),result=groupExperience(input);
  assert.deepEqual(result.shared,[
    {fact:flow,text:describeFact(flow),from:[a],status:'verified'},
    {fact:lesson,text:describeFact(lesson),from:[a,b],status:'approved'},
    {fact:'project modules',text:describeFact('project modules'),from:[b],status:'approved'}
  ]);
  assert.deepEqual(result.pending,[
    {fact:flow,text:describeFact(flow),from:[a,b],review:'用户验证有效，待复核'},
    {fact:'lesson rulechanges',text:describeFact('lesson rulechanges'),from:[a],review:'待确认'}
  ]);
  assert.deepEqual(input,before);
  assert.deepEqual(groupExperience({...input,candidates:input.candidates.toReversed()}),result);
  assert.deepEqual(groupExperience({...input,keys:[]}),empty);
});

test('拒绝未登记成员、非当前范围、缺少或不可核验的会话资料',()=>{
  const input=fixture();
  approve(input,c,lesson);
  candidate(input,c,flow);
  candidate(input,a,flow);
  approve(input,b,lesson);
  input.pending.add(b);
  const id='C-'+a+'-M';
  assert.deepEqual(groupExperience({...input,scope:'quote'}),empty);
  assert.deepEqual(groupExperience({...input,scope:'unknown'}),empty);
  for(const patch of [{session:c},{platform:'claude'},{kind:'记忆收件箱'},{limitHit:true},{scope:'quote'}]){
    const entries={...input.entries,[id]:{...input.entries[id],...patch}};
    assert.deepEqual(groupExperience({...input,entries}),empty);
  }
  delete input.entries[id];
  assert.deepEqual(groupExperience(input),empty);
  assert.deepEqual(groupExperience({...input,keys:[c.slice(0,8)]}),empty);
});

test('跨会话步骤次序冲突、外置规则冲突都不能自动共享',()=>{
  const input=fixture();
  approve(input,a,flow);
  candidate(input,b,reverse);
  const other=candidate(input,b,lesson);
  other.review='不可信原文';
  approve(input,a,lesson);
  const result=groupExperience(input);
  assert.deepEqual(result.shared,[]);
  assert.equal(result.pending.length,3);
  assert.ok(result.pending.filter(x=>x.fact!==lesson).every(x=>x.review==='组内步骤顺序不同'));
  assert.doesNotMatch(JSON.stringify(result),/不可信原文/);
  assert.deepEqual(groupExperience({...input,excluded:new Set([flow,reverse,lesson])}),empty);
});

test('排除跨组凭据、错配编号、私有偏好、授权和未知事实，不将收件箱视为验证证据',()=>{
  const input=fixture();
  for(const fact of ['ui ask','send ask','style brief','reports morning','language en','lesson arbitrary','flow table bad-header','flow table check-header\n隐私']){
    approve(input,a,fact);
  }
  candidate(input,a,flow).sources[0].id='D-'+c;
  candidate(input,b,lesson).scope='session-'+a;
  const item=candidate(input,b,'lesson verifyhook');
  item.sources[0].id='C-'+b+'-I';
  item.sources[0].text='私密内容';
  const result=groupExperience(input);
  assert.deepEqual(result,{shared:[],pending:[{fact:item.fact,text:describeFact(item.fact),from:[b],review:'待确认'}]});
});

test('已复核的候选按所属范围过滤，不影响另一范围，禁用项目即时失效',()=>{
  for(const scope of ['general','quote']){
    const input=fixture([a,b],scope);
    const {id}=candidate(input,a,lesson);
    input.reviews=[{id,domain:scope==='general'?'quote':'general',decision:'dismissed'}];
    assert.equal(groupExperience(input).shared.length,1);
    for(const decision of ['resolved','dismissed','accepted-exception']){
      input.reviews=[{id,decision,...(scope==='quote'?{domain:scope}:{})}];
      assert.deepEqual(groupExperience(input),empty);
    }
    input.reviews=[];
    input.excluded=new Set([lesson]);
    assert.deepEqual(groupExperience(input),empty);
  }
});
