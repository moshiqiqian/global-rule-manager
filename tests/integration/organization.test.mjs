import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {skill} from '../../scripts/engine/core.mjs';
import {ccBundle} from '../../scripts/claude/cc-bundle.mjs';
import {sharedPolicy} from '../../scripts/engine/portable-source.mjs';
import {fixture,countReads} from '../support/fixture.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {resolve} from '../../scripts/resolve-rules.mjs';

const read=name=>fs.readFileSync(path.join(skill,name),'utf8');
test('根目录保留技能入口，新代码与测试进模块，目录导航包含所有功能目录',()=>{
  const guide=read('references/模块导航.md');
  for(const file of fs.readdirSync(skill,{withFileTypes:true})){
    if(file.name.startsWith('.'))continue;
    if(file.isFile())assert(!/\.(?:mjs|jsonl|log|bak|tmp|zip|csv)$/i.test(file.name),file.name);
  }
  for(const entry of fs.readdirSync(path.join(skill,'scripts'),{withFileTypes:true})){
    if(entry.isDirectory())assert(guide.includes('`'+entry.name+'/`'),entry.name);
    else {
      assert.match(read('scripts/'+entry.name),/main\(import\.meta\.url|fs\.realpathSync\(process\.argv\[1\]\)/,entry.name);
      assert(guide.includes('`'+entry.name+'`'),entry.name);
    }
  }
  for(const name of fs.readdirSync(path.join(skill,'tests')))assert(!name.endsWith('.mjs'),name);
});
test('综合正式记忆按编号去重，早报按需路由，查询不读取正文或触发执行',t=>{
  const {ctx,alter}=fixture(t);
  alter('memory.md','# 已确认\n- @fact reports morning\n- @fact project modules\n- @fact reports morning\n');
  assert(scan(ctx).complete);
  const args={session:'unit-session',lessons:true};
  assert(!resolve(ctx,args).map?.briefing);
  for(const task of ['早报','晨报','每日工作早报']){
    const {result:r,reads}=countReads(()=>resolve(ctx,{...args,task}));
    assert.equal(r.lessons.confirmed.length,2);
    assert(r.lessons.confirmed.some(x=>x.includes('早报')));
    assert(r.lessons.confirmed.some(x=>x.includes('功能模块')));
    assert.equal(r.map.briefing.authorizesAction,false);
    assert(r.items.some(i=>i.id==='T01'&&i.authorizesAction===false));
    assert(!reads.some(f=>f.endsWith('.md')||f.endsWith('inquiries.json')));
    for(const ref of ['guide','template','collect'])assert(fs.existsSync(path.join(skill,r.map.briefing[ref].slice(6))));
  }
});
test('早报八节与两个子表固定，模板不存真实业绩和日期',()=>{
  const template=read('references/briefing/每日工作早报.md');
  const titles=['昨日业绩','昨日工作成果','日志及工作记录','AI 记忆与规则管理','自动任务执行情况','异常及修复记录','今日重点任务','昨日经验与复盘'];
  const headings=template.split(/^## /m).slice(1);
  assert.equal(headings.length,titles.length);
  headings.forEach((h,i)=>{assert(h.split('\n')[0].endsWith(titles[i]));assert.match(h,/^\|.+\|$/m)});
  assert.match(headings[0],/### 昨日成交明细/);
  assert.match(headings[1],/### 累计技术贡献/);
  for(const f of ['工作日志','任务清单','业绩记录','报价明细','报价总览','工作周报'])assert(headings[2].includes(f));
  assert.doesNotMatch(template,/20\d\d-\d\d-\d\d|\d{18}|\d,\d{3} 元/);
});
test('本机偏好不打包到 CC，也不进入远程核验程序',()=>{
  const files=ccBundle();
  assert.equal(sharedPolicy(),files['lib/policy.mjs']);
  assert.doesNotMatch(JSON.stringify(files),/codexFacts|codex-facts|reports morning|project modules|references\/briefing/);
  for(const [name,body] of Object.entries(files)){
    for(const [,dep] of body.matchAll(/from ['"](\.[^'"]+)['"]/g))
      assert(Object.hasOwn(files,path.posix.join(path.posix.dirname(name),dep)),name+' '+dep);
  }
});
