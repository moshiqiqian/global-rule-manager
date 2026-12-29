import fs from 'node:fs';
import path from 'node:path';
import {get,target,noLinks,hash} from '../engine/core.mjs';
import {secrets,topics,modes} from '../engine/policy.mjs';
import {describeFact} from '../engine/experience.mjs';
import {inspectShared,categories} from '../claude/cc-memory-worker.mjs';
import {ask} from '../claude/cc-audit.mjs';

// 先在来源主机筛选。只保留有限的自然语言要求和描述供本次推理，不写入快照。
export function brief(text,secrets){
  const keep=[],descriptions=[];
  let code=false;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim().replace(/^[-*# >]+/,'');
    if(/^(\x60{3}|~~~)/.test(line)){code=!code;continue}
    if(code||line.length<5||line.length>460||secrets.test(line)||/[\x60<>{}|@\\]|(?:\w+\/){2}|姓名|姓名拼音|联系人|地址|客户|邮箱|电话|身份证|出生|手机号|银行卡|订单号|订单编号|凭证|证件|微信号|收款|账户|pnr|(?:\d[ -]*){5,}|(?:\d{1,3}\.){3}\d/i.test(line))continue;
    const description=/^description\s*:/i.test(line);
    if(!description&&/^(?:type|name|date|source|time|updated|tags|id)\s*:/i.test(line))continue;
    const value=line.replace(/^description\s*:\s*/i,'').replace(/\[[^\]]*\]\(.*?\)/g,'').replace(/\b[A-Za-z0-9_-]{16,}\b/g,'…').replace(/\s+/g,' ').trim();
    if(!/[\u4e00-\u9fff]|always|must|never|prefer|avoid/i.test(value))continue;
    if(description)descriptions.push(value);
    else if(/要求|偏好|默认|先|必须|确认|不要|允许|禁|只|改为|记住|如果|除非|原则|遇到|建议|避免|用|需要|可以|不可|不再|绝不|规定|应当|always|must|never|prefer|avoid/i.test(value))keep.push(value);
    else if(!keep.length&&!descriptions.length)descriptions.push(value);
    if(keep.length>=6)break;
  }
  return [...new Set([...descriptions,...keep])].join('。').slice(0,480);
}
import {ccPath,isHostedCC} from '../claude/cc-location.mjs';
import {sessions} from '../catalog/catalog.mjs';
// 与共享目录分开核对已绑定会话。原件只在服务器读取，按会话编号和本轮指纹验证。
export function sessionBriefs({root,fs,path,uid,hash,brief,secrets},sessions){
  const dir=p=>{const s=fs.lstatSync(p);if(!s.isDirectory()||s.uid!==uid||fs.realpathSync.native(p)!==p)throw Error()};
  const read=(p,max)=>{
    const s=fs.lstatSync(p);
    if(!s.isFile()||s.nlink!==1||s.uid!==uid||s.size>max||fs.realpathSync.native(p)!==p)throw Error();
    const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
    try{
      const st=fs.fstatSync(fd);
      if(st.ino!==s.ino||st.dev!==s.dev||st.size!==s.size||st.nlink!==1)throw Error();
      return fs.readFileSync(fd);
    }finally{fs.closeSync(fd)}
  };
  return sessions.map(key=>{
    if(!/^[a-f0-9]{20}$/.test(key))throw Error();
    const folder=path.join(root,'.claude','rule-center','conversations',key);dir(folder);
    const meta=JSON.parse(read(path.join(folder,'scope.json'),16384));
    if(meta.platform!=='claude'||meta.key!==key||meta.schema!==1)throw Error();
    const bytes=read(path.join(folder,'memory.md'),1048576);
    return ['C-'+key+'-M',hash(bytes),brief(bytes.toString('utf8'),secrets)];
  });
}
function serverBriefs(ctx,stats,records){
  const homes=records.filter(e=>e.home);
  const eligible=new Set(sessions(ctx).filter(isHostedCC).map(b=>b.key));
  for(const r of homes)if(!eligible.has(r.home)||r.id!=='C-'+r.home+'-M')throw Error('unbound CC memory');
  const source=['const secrets='+secrets.toString()+';',brief.toString(),inspectShared.toString(),sessionBriefs.toString(),
    "const texts=new Map();const extract=(s,v)=>{texts.set(s.id,brief(v,secrets));return {rules:[],skipped:0,limitHit:false}};",
    "const all=inspectShared({fs,path,root,uid,hash,extract});const own=sessionBriefs({root,fs,path,uid,hash,brief,secrets},"+JSON.stringify(homes.map(e=>e.home))+");console.log(JSON.stringify([...all.rows.map(r=>[r.id,r.hash,texts.get(r.id)||'']),...own]));"].join('\n');
  const rows=ask(ctx,source),expected=new Map([...stats.rows,...homes].map(r=>[r.id,r.hash]));
  if(!Array.isArray(rows)||rows.length!==expected.size)throw Error('AI inventory');
  const result=new Map();
  for(const [id,digest,text] of rows){
    if(!expected.has(id)||expected.get(id)!==digest||typeof text!=='string'||text.length>480||result.has(id))throw Error('AI source');
    result.set(id,secrets.test(text)?'':text);
  }
  return result;
}
const tags=e=>[...new Set([...(e.rules||[]).map(r=>topics[r.topic]+modes[r.mode]),...(e.facts||[]).map(x=>describeFact(x.fact))])].filter(Boolean).join('，');
export function inventory(ctx,stats){
  const src=new Map();
  for(const r of stats.rows)if(!r.blocked&&r.category!=='index')
    src.set(r.id,{id:r.id,hash:r.hash,scope:categories[r.category],label:tags(r),remote:true});
  const reviews=get(ctx,'global/reviews.json',{items:[]}).items;
  for(const prefix of ['','state/quote/']){
    const d=get(ctx,prefix+'state/fingerprints.json');
    for(const e of Object.values(d.entries)){
      if(src.has(e.id)||e.kind==='镜像'||e.kind==='记忆收件箱'||e.name==='MEMORY.md')continue;
      const label=tags(e);
      const local=e.kind==='记忆'&&e.locator?.startsWith('center:conversations/')&&e.locator.endsWith('/memory.md');
      const home=e.platform==='claude'&&e.session&&e.kind==='记忆'&&e.locator==='server:'+ccPath(e.session)+'/memory.md'?e.session:null;
      if(!local&&!home&&!label)continue;
      src.set(e.id,{id:e.id,hash:e.hash,scope:e.referenceHash?'历史参考':e.scope,label,...(home?{home,remote:true}:{}),local:local?e.locator.slice(7):null});
    }
    for(const c of d.memory){
      const label=describeFact(c.fact);
      if(!label||reviews.some(x=>x.id===c.id&&(x.domain||'general')===(prefix?'quote':'general')))continue;
      src.set(c.id,{id:c.id,hash:hash([label,c.review].join('/')),scope:'候选'+(prefix?'报价':'普通')+' '+c.scope.slice(-6),label:label+' '+c.review});
    }
  }
  return [...src.values()];
}
export function enrich(ctx,stats,rows){
  const remote=rows.some(x=>x.remote)?serverBriefs(ctx,stats,rows):new Map();
  return rows.map(r=>{
    let text=remote.get(r.id)||'';
    if(r.local){
      const f=target(ctx,r.local),s=fs.lstatSync(f);
      if(!s.isFile()||s.nlink!==1||s.size>1048576||noLinks(f,ctx.center)!==f)throw Error('AI local');
      const buf=fs.readFileSync(f);
      if(hash(buf)!==r.hash)throw Error('AI changed');
      text=brief(buf.toString('utf8'),secrets);
    }
    return {...r,text:[r.label,text].filter(Boolean).join('。')};
  }).filter(r=>r.text);
}
