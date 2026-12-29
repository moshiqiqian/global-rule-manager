import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fixture,countReads} from '../support/fixture.mjs';
import {init} from '../../scripts/init-session.mjs';
import {hash,json,set} from '../../scripts/engine/core.mjs';
import {profiles} from '../../scripts/server/hosted-pins.mjs';
import {scan} from '../../scripts/scan-conflicts.mjs';
import {validateManaged} from '../../scripts/validate.mjs';

function managed(t){
  const f=fixture(t),{ctx,b,cwd,put}=f;
  const quote=init(ctx,{session:'quote-one',cwd:path.join(ctx.project,'报价')});
  init(ctx,{session:'another-general',cwd});
  const other=init(ctx,{session:'quote-two',scope:'quote',platform:'claude'});
  const extra=init(ctx,{session:'channel-two',platform:'feishu',channel:'日常'});
  const fixed=profiles.map((p,i)=>{
    const {key}=init(ctx,{session:'fixed-'+i,platform:p.platform,cwd,channel:p.platform==='feishu'?p.label:undefined});
    return {...p,key,...(p.platform==='feishu'?{channelKey:hash('channel-'+i)}:{})};
  });
  const entries=[
    {platform:'codex',key:b.key,scope:'general',label:'综合',day:'2026-12-23'},
    {platform:'codex',key:quote.key,scope:'quote',label:'报价',day:'2026-12-24'},
    {platform:'claude',key:other.key,scope:'quote',label:'报价',profile:'baojia'},
    {platform:'feishu',key:extra.key,scope:'general',label:'日常',profile:'channel',channelKey:hash('extra')}
  ];
  set(ctx,'global/hosted.json',{schema:1,entries:fixed});
  set(ctx,'global/management.json',{schema:1,platform:'codex',key:b.key,access:'all-sessions',daily:true});
  set(ctx,'global/managed-sessions.json',{schema:1,entries});
  put('center',quote.folder+'/inbox.md','@fact lesson verifyhook\n');
  ctx.testThread='unit-session';
  assert(scan(ctx).complete);
  assert(scan(ctx,{quote:true}).complete);
  set(ctx,'state/dialogue-health.json',{schema:1,unavailable:[],awaiting:['D-'+b.key]});
  return {...f,quote,other,entries,fixed};
}
test('综合凭绑定管理两区，固定三路和新增飞书保留普通范围，等待首份记录不冒充处理完成',t=>{
  const {ctx,entries}=managed(t);
  const result=validateManaged(ctx);
  assert(result.enabled&&result.daily);
  assert(result.authorized);
  assert.equal(result.general.awaiting,1);
  assert.equal(result.additional,4);
  assert.equal(result.quote.sessions,2);
  assert(result.quote.tracked>2);
  assert.equal(result.quote.processed,0);
  for(const p of entries)assert(!JSON.stringify(result).includes(p.key));
});
test('同名综合、报价和无会话验收只检查普通区，不读取管理页、全部登记或报价分区',t=>{
  const {ctx,quote}=managed(t);
  set(ctx,'management/全部对话.md','[损坏](missing.md)');
  set(ctx,'state/quote/state/fingerprints.json','invalid');
  assert.throws(()=>validateManaged(ctx));
  for(const thread of ['another-general','quote-one',undefined]){
    ctx.testThread=thread;
    const {result,reads}=countReads(()=>validateManaged(ctx));
    assert(!result.authorized&&!result.quote&&result.general.tracked>0);
    assert.equal(result.additional,null);
    for(const file of reads){
      const rel=path.relative(ctx.center,file).split(path.sep).join('/');
      assert(!rel.startsWith('state/quote/')&&!rel.startsWith('management/')&&rel!=='global/managed-sessions.json');
      assert(!rel.startsWith(quote.folder+'/')||rel.endsWith('/scope.json'));
    }
  }
});
test('报价增量记录必须匹配登记项目并且不得包含原始会话字段',t=>{
  const {ctx,other}=managed(t);
  const rel='state/quote/state/dialogue/'+other.key+'.json';
  const record={schema:1,key:other.key,hosted:true,profile:'baojia',stamp:'1/2/3/4/5',offset:3,lines:1,userRecords:1,facts:[],reviewLines:[]};
  set(ctx,rel,record);
  assert.equal(validateManaged(ctx).quote.processed,1);
  set(ctx,rel,{...record,profile:'zonghe'});
  assert.throws(()=>validateManaged(ctx));
  set(ctx,rel,{...record,raw:'USER_MESSAGE'});
  assert.throws(()=>validateManaged(ctx));
});
test('普通单区仍可验收，未配置时不会创建管理授权和报价分区',t=>{
  const {ctx}=fixture(t);
  scan(ctx);
  const result=validateManaged(ctx);
  assert(!result.enabled&&!result.daily&&!result.quote);
});
test('冒充管理者、重复登记、重新登记固定来源、范围错配均拒绝',t=>{
  const {ctx,read,quote,entries,fixed}=managed(t);
  const cfg=read('global/management.json');
  set(ctx,'global/management.json',{...cfg,key:quote.key});
  assert.throws(()=>validateManaged(ctx));
  set(ctx,'global/management.json',cfg);
  for(const pins of [[...entries,entries[1]],[...entries,{...fixed[0],scope:'general'}],
    [...entries.slice(0,1),{...entries[1],scope:'general',label:'综合'}]]){
    set(ctx,'global/managed-sessions.json',{schema:1,entries:pins});
    assert.throws(()=>validateManaged(ctx));
  }
});
test('即使摘要重新计算，隐藏在普通查阅组内的报价原件和报价组内的普通会话也无法通过',t=>{
  const {ctx,b,quote,read}=managed(t);
  for(const [prefix,key,leak] of [['',b.key,'state/quote/state/lookup/Q01.json'],['state/quote/',quote.key,'state/lookup/C-'+b.key+'.json']]){
    const root=prefix+'state/lookup/',group='C-'+key,rel=root+group+'.json';
    const rows=read(rel),manifest=read(root+'manifest.json');
    function publish(items){
      set(ctx,rel,items);
      manifest.hashes[group]=hash(json(items));
      set(ctx,root+'manifest.json',manifest);
    }
    publish([...rows,...read(leak)]);
    assert.throws(()=>validateManaged(ctx));
    publish(rows);
  }
});
test('报价原件缺项、普通对话进入报价候选、游标落入错误分区均阻止验收',t=>{
  const {ctx,read,b,quote}=managed(t);
  const fp='state/quote/state/fingerprints.json',snapshot=read(fp);
  const partial=structuredClone(snapshot);
  delete partial.entries.Q02;
  const summary=read('state/quote/state/summary.json');
  set(ctx,fp,partial);set(ctx,'state/quote/state/summary.json',{...summary,tracked:summary.tracked-1});
  assert.throws(()=>validateManaged(ctx));
  set(ctx,fp,snapshot);set(ctx,'state/quote/state/summary.json',summary);
  const file='state/quote/memory/index.json',memory=read(file);
  assert.equal(memory.items[0].scope,'session-'+quote.key);
  set(ctx,file,{schema:1,items:[{...memory.items[0],scope:'session-'+b.key}]});
  assert.throws(()=>validateManaged(ctx));
  set(ctx,file,memory);
  set(ctx,'state/dialogue/'+quote.key+'.json',{schema:1,key:quote.key,facts:[],reviewLines:[]});
  assert.throws(()=>validateManaged(ctx));
});
