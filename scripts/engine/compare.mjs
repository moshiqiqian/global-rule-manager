import {devScope} from './dev-quality.mjs';
import {idFor,sortID} from './core.mjs';
import {modes,topics} from './policy.mjs';

const platforms=(s,r)=>{
  if(s.platform)return [s.platform];
  switch(r.scope){
    case 'general-project':case 'codex':case 'plugin':return ['codex'];
    case 'claude':return ['claude','feishu'];
    case 'feishu':return ['feishu'];
    default:return ['codex','claude','feishu'];
  }
};
export function overlaps(a,ar,b,br){
  if(a.session&&b.session&&a.session!==b.session)return false;
  // desktop-groups-start
  for(const [source,other] of [[a,b],[b,a]]){
    if(!['coordination','testing'].includes(source.scope))continue;
    if(other.scope==='quote'||other.session&&!other.teams?.includes(source.scope))return false;
    if(other.scope===devScope&&source.scope==='testing')return false;
  }
  // desktop-groups-end
  if(a.scope===devScope&&(b.scope==='quote'||b.session&&b.sharedMemory!==devScope))return false;
  if(b.scope===devScope&&(a.scope==='quote'||a.session&&a.sharedMemory!==devScope))return false;
  if(a.kind==='镜像'||b.kind==='镜像')return false;
  if(a.scope==='quote'&&b.session&&b.scope!=='quote'||b.scope==='quote'&&a.session&&a.scope!=='quote')return false;
  if(ar.scope==='general-project'&&(b.scope==='quote'||b.session&&b.label!=='综合'))return false;
  if(br.scope==='general-project'&&(a.scope==='quote'||a.session&&a.label!=='综合'))return false;
  if(ar.declared==='quote'&&br.scope!=='quote'&&b.session||br.declared==='quote'&&ar.scope!=='quote'&&a.session)return false;
  if(ar.scope==='skill-admin'&&b.scope==='plugin'||br.scope==='skill-admin'&&a.scope==='plugin')return false;
  const p=platforms(a,ar).filter(x=>platforms(b,br).includes(x));
  if(!p.length)return false;
  return [ar.declared,br.declared].every(x=>!['codex','claude','feishu'].includes(x)||p.includes(x)||(x==='claude'&&p.includes('feishu')));
}
function ref(s,r){return {id:s.id,line:r.line,mode:r.mode,scope:r.scope,session:s.session||null,anchor:r.anchor,...(r.restrictedUse?{restrictedUse:true}:{})};}
function make(kind,topic,reason,refs){
  const links=refs.slice().sort(sortID);
  const id='R-'+idFor(JSON.stringify([kind,topic,reason,links.map(x=>[x.id,x.anchor])])).slice(0,12);
  return {id,kind,topic,reason,refs:links};
}
const opposite=[
  ['deny','allow'],['deny','require'],['ask','allow'],['full','index'],['all','restricted'],['zh','en'],['brief','detail']
];
export function analyze(entries,changed,prev={},overrides=[],budget=10){
  const ids=new Set(Object.keys(entries));
  const keep=x=>x.refs.every(r=>ids.has(r.id)&&!changed.has(r.id));
  const findings=new Map((prev.findings||[]).filter(keep).map(x=>[x.id,x]));
  const queue=new Map((prev.queue||[]).filter(keep).map(x=>[x.id,x]));
  const add=(x,review=false)=>(review?queue:findings).set(x.id,x);
  const index=new Map();let compared=0,reviews=0;
  for(const f of Object.values(entries).sort(sortID)){
    if(f.kind==='镜像'){
      const original=entries[f.parent];
      if(original&&(changed.has(f.id)||changed.has(f.parent))&&original.hash!==f.hash){
        const fileRef=x=>ref(x,{scope:x.scope,mode:'unknown',line:1,anchor:x.hash.slice(0,20)});
        add(make('重复/漂移','sync','原件与镜像指纹不同，核实镜像时间及换行格式',[fileRef(original),fileRef(f)]));
      }
      continue;
    }
    for(const r of f.rules){
      if(changed.has(f.id)){
        if((r.declared==='common'&&['session','quote','plugin','feishu'].includes(f.scope))||r.topic==='quote'&&r.mode==='all'||r.declared==='quote'&&f.session&&f.scope!=='quote')
          add(make('适用范围冲突',r.topic,'声明超出来源适用范围，保持隔离并核实范围',[ref(f,r)]));
      }
      if(!index.has(r.topic))index.set(r.topic,[]);
      index.get(r.topic).push({f,r});
    }
  }
  const examined=new Set();
  for(const [topic,group] of index){
    for(const {f:a,r:ar} of group){
      if(!changed.has(a.id))continue;
      for(const {f:b,r:br} of group){
        if(ar===br||!overlaps(a,ar,b,br))continue;
        const refs=[ref(a,ar),ref(b,br)];
        const pair=refs.map(r=>r.id+'@'+r.line).sort().join('|');
        if(examined.has(pair))continue;
        examined.add(pair);compared++;
        const superseded=ar.replaces===b.id||br.replaces===a.id||overrides.some(x=>x.topic===topic&&((x.higher===a.id&&x.lower===b.id)||(x.higher===b.id&&x.lower===a.id)));
        if(superseded){
          add(make('旧规则未废止',topic,'存在明确替代关系，旧来源仍保留可匹配条目',refs));
          continue;
        }
        if(ar.mode===br.mode){
          if(ar.anchor===br.anchor&&a.id!==b.id)
            add(make('重复/漂移',topic,'不同来源出现相同规则，核实是否有意保留',refs));
          continue;
        }
        if(topic==='startup'&&[ar.mode,br.mode].includes('source')&&[ar.mode,br.mode].includes('index')){
          add(make('待人工判断',topic,'通用索引提及启动时读取原件，新方案按需加载，需核实是否重复读取',refs),true);
          continue;
        }
        if(opposite.some(x=>x.includes(ar.mode)&&x.includes(br.mode))){
          if(topic==='startup'&&(a.kind==='设计依据'||b.kind==='设计依据'||a.remote||b.remote))
            add(make('待人工判断',topic,'原有启动要求与新设计不同，须区分旧机制和新增初始化的责任',refs),true);
          else add(make('明确矛盾',topic,'适用范围重叠，执行要求相反，核实实际前提',refs));
          continue;
        }
        if([ar.mode,br.mode].includes('unknown')||[ar.mode,br.mode].includes('ask'))
          add(make('待人工判断',topic,'条件限定或确认边界可能不同，请对照原文',refs),true);
      }
    }
  }
  // 第二遍只处理额度内的疑点。保留不确定性，不把语义近似当成确定矛盾。
  for(const x of [...queue.values()].sort(sortID).slice(0,budget)){
    const [l,r]=x.refs;
    let note='比较适用前提，未得出自动裁决。';
    if(x.topic==='startup'&&[l.mode,r.mode].includes('full'))note='核实 Claude 原有的全文注入是否仍有必要。综合项目新入口仅传索引，未改动原有启动机制。';
    else if(x.topic==='startup')note='原文未指定读取量。现有平台保留自身行为，新入口只传索引，避免重复注入。';
    else if(x.topic==='ui'&&(l.restrictedUse||r.restrictedUse))note='插件限制操作用途，用户限制授权时机。两项可以同时遵守，先用非界面工具，确需界面操作时仍须事先征得同意。';
    else if(x.topic==='rules'&&l.id===r.id&&[l.mode,r.mode].includes('ask')&&[l.mode,r.mode].includes('deny'))note='自动扫描只报告问题。用户明确同意后才能修改规则。两项可并行遵守，扫描本身不授予修改权限。';
    else if([l.mode,r.mode].includes('ask'))note='需要区分完全禁止与获得同意后允许，以及确认是否限于一次操作。';
    else if(l.scope!==r.scope)note='不同范围下的条件可能构成有意例外。';
    findings.set(x.id,{...x,note});queue.delete(x.id);reviews++;
  }
  return {findings:[...findings.values()].sort(sortID),queue:[...queue.values()].sort(sortID),compared,reviews};
}
export function displayRef(r){return r.id+' · 第 '+r.line+' 行 · '+(modes[r.mode]||'需核对');}
export const displayTopic=r=>topics[r.topic]||'规则';
