import {analyze} from '../engine/compare.mjs';
import {topics,modes} from '../engine/policy.mjs';
import {categories} from './cc-memory-worker.mjs';

const check=x=>{if(!x)throw Error('invalid inventory')};
const num=(v,max=1048577)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
const scopes=new Set(['','common','codex','claude','feishu','quote','session','plugin','management','general-project','skill-admin','desktop-skill']);
export function normalize(data,prior=[]){
  check(data?.schema===1&&Array.isArray(data.rows)&&data.rows.length>0&&data.rows.length<=3000);
  const seen=new Set(),cache=new Map(prior.map(r=>[r.id,r]));
  let count=0;
  return data.rows.map(input=>{
    const {id}=input;
    check(typeof id==='string'&&/^(F01|M-[0-9a-f]{20})$/.test(id)&&!seen.has(id));seen.add(id);
    if(input.blocked===true)return {id,blocked:true};
    const r=input.reused===true?cache.get(id):input;
    check(r&&r.stamp===input.stamp&&r.hash===input.hash&&hex(r.hash,64)&&typeof r.stamp==='string'&&
      /^\d{1,20}(?:\/\d{1,20}){3}$/.test(r.stamp)&&Number(r.stamp.split('/')[2])<=1048576);
    const {category,skipped,limited}=r;
    check(typeof category==='string'&&Object.hasOwn(categories,category)&&num(skipped)&&typeof limited==='boolean');
    const scope=category==='quote'?'quote':category==='feishu'?'feishu':'claude';
    check((id!=='F01'||category==='feishu')&&r.scope===scope&&Array.isArray(r.rules)&&num(r.rules.length,320));
    check(category!=='index'||!r.rules.length);
    const rules=r.rules.map(({topic,mode,anchor,line,declared='',restrictedUse=false})=>{
      check(typeof topic==='string'&&Object.hasOwn(topics,topic)&&typeof mode==='string'&&Object.hasOwn(modes,mode)&&
        hex(anchor,20)&&num(line)&&line>0&&scopes.has(declared)&&typeof restrictedUse==='boolean'&&++count<=3000);
      return {topic,mode,anchor,line,scope,declared,restrictedUse};
    });
    return {id,stamp:r.stamp,hash:r.hash,category,scope,rules,skipped,limited};
  });
}

// 同一条证据沿用已有编号。仅比对服务器共享记忆与适用的外置来源，不改变任何会话的自动加载权限。
export function reviewShared(rows,known={}){
  const counts=Object.fromEntries(Object.keys(categories).map(k=>[k,0]));
  const entries={},changed=new Set();
  for(const id of ['G02','G03','Q01','Q02'])if(known[id]&&!known[id].session)entries[id]=known[id];
  let skipped=0,limited=0,blocked=0,signals=0,matched=0;
  for(const r of rows){
    if(r.blocked){blocked++;continue;}
    counts[r.category]++;skipped+=r.skipped;
    if(r.limited)limited++;
    signals+=r.rules.length;if(r.rules.length)matched++;
    entries[r.id]={...r,kind:r.id==='F01'?'规则':'记忆',remote:true};
    changed.add(r.id);
  }
  const {findings,queue}=analyze(entries,changed,{},[],5000);
  return {files:rows.length,checked:rows.length-blocked-limited,blocked,limited,skipped,signals,matched,
    categories:counts,findings:[...findings,...queue]};
}
