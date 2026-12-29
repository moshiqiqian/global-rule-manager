import {ask} from './cc-audit.mjs';
import {archiveFiles,ccPath,isHostedCC} from './cc-location.mjs';
import {get,hash,fail} from '../engine/core.mjs';
import {factLabels} from '../engine/policy.mjs';

// 仅处理绑定的 Claude 档案。服务端只允许创建、校验、追加受控候选、更新派生报告和移除已确认的会话。
export function storeWorker({fs,path,root,uid,hash,randomUUID},job){
  const files=['RULES.md','memory.md','inbox.md','conflicts.md','pending.md','scope.json','sources.json'];
  const must=ok=>{if(!ok)throw Error('CC storage check')};
  const dir=p=>{const st=fs.lstatSync(p);must(st.isDirectory()&&st.uid===uid&&fs.realpathSync.native(p)===p)};
  const exists=p=>!!fs.lstatSync(p,{throwIfNoEntry:false});
  const read=p=>{
    const st=fs.lstatSync(p);
    must(st.isFile()&&st.nlink===1&&st.uid===uid&&st.size<=1048576&&fs.realpathSync.native(p)===p);
    const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
    try{
      const check=fs.fstatSync(fd);must(check.ino===st.ino&&check.dev===st.dev&&check.size===st.size&&check.nlink===1);
      const value=fs.readFileSync(fd);must(value.length===st.size);
      return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(value);
    }finally{fs.closeSync(fd)}
  };
  const create=(p,s)=>{must(typeof s==='string'&&Buffer.byteLength(s)<=1048576);fs.writeFileSync(p,s,{flag:'wx',mode:0o600})};
  const write=(p,prior,s)=>{
    if(s===prior)return;
    const tmp=path.join(path.dirname(p),'.cc-'+randomUUID());
    create(tmp,s);
    try{must(read(p)===prior);fs.renameSync(tmp,p);must(read(p)===s)}finally{if(exists(tmp))fs.unlinkSync(tmp)}
  };
  const {action,rows}=job;
  must(['import','create','verify','report','capture','remove','rename'].includes(action)&&Array.isArray(rows)&&rows.length<=1024);
  let base=path.join(root,'.claude');dir(root);dir(base);
  for(const name of ['rule-center','conversations']){
    base=path.join(base,name);
    if(!exists(base)&&['import','create'].includes(action))fs.mkdirSync(base,{mode:0o700});
    dir(base);
  }
  const result=[],keys=new Set();
  const validate=(scope,r)=>must(scope?.schema===1&&scope.key===r.key&&scope.platform==='claude'&&scope.scope===r.scope&&scope.label===r.label);
  const lock=path.join(path.dirname(base),'.cc-store.lock');
  create(lock,randomUUID());
  try{
    for(const r of rows){
      must(typeof r.key==='string'&&/^[0-9a-f]{20}$/.test(r.key)&&!keys.has(r.key)&&['综合','报价','其他'].includes(r.label)&&r.scope===(r.label==='报价'?'quote':'general'));
      keys.add(r.key);
      const folder=path.join(base,r.key),item={key:r.key},file=f=>path.join(folder,f);
      if(!exists(folder)){
        if(action==='remove'){result.push(item);continue}
        must(action==='import'||action==='create');
        validate(JSON.parse(r.files['scope.json']),r);
        must(Object.keys(r.files).length===files.length);
        const stage=fs.mkdtempSync(path.join(base,'.stage-'));
        try{
          for(const n of files)create(path.join(stage,n),r.files[n]);
          must(!exists(folder));fs.renameSync(stage,folder);
        }finally{
          if(exists(stage)){
            dir(stage);
            for(const name of files){const p=path.join(stage,name);if(exists(p))fs.unlinkSync(p)}
            fs.rmdirSync(stage);
          }
        }
      }
      dir(folder);
      const names=fs.readdirSync(folder);
      must(names.length===files.length&&names.every(n=>files.includes(n)));
      const data=Object.fromEntries(files.map(n=>[n,read(file(n))]));
      validate(JSON.parse(data['scope.json']),r);
      if(action==='verify'||action==='import'||action==='create'){
        item.digests=Object.fromEntries(files.map(n=>[n,hash(data[n])]));
        if(action==='import')must(files.every(n=>data[n]===r.files[n]));
      }else if(action==='capture'){
        const n='inbox.md',body=data[n];must(/^@fact [a-z]+ [a-z0-9]+$/.test(r.fact));
        item.stored=!body.split(/\r?\n/).some(line=>line.trim().replace(/^-\s+/,'')===r.fact);
        if(item.stored)write(file(n),body,body+(body.endsWith('\n')?'':'\n')+'- '+r.fact+'\n');
      }else if(action==='report'){
        for(const n of ['pending.md','conflicts.md'])write(file(n),data[n],r.files[n]);
      }else if(action==='rename'){
        const n='scope.json',scope=JSON.parse(data[n]);
        must(typeof r.title==='string'&&r.title.length<=48);
        write(file(n),data[n],JSON.stringify({...scope,title:r.title},null,2)+'\n');
      }else{
        // 校验所有权与完整文件集合后先撤出活动路径，禁止递归删除。
        const out=path.join(base,'.retired-'+randomUUID());
        dir(folder);fs.renameSync(folder,out);dir(out);
        for(const n of files)fs.unlinkSync(path.join(out,n));
        fs.rmdirSync(out);
      }
      result.push(item);
    }
  }finally{fs.unlinkSync(lock)}
  return result;
}
function check(ok){if(!ok)fail('CC 档案操作未通过校验')}
export const identity=b=>({key:b.key,scope:b.scope,label:b.label});
export function operate(ctx,action,rows){
  if(!rows.length)return [];
  for(const r of rows)ccPath(r.key);
  const job={action,rows};
  const ans=ctx.self===false?ctx.ccStoreTransport(job):ask(ctx,storeWorker.toString()+
    '\nconsole.log(JSON.stringify(storeWorker({fs,path,root,uid,hash,randomUUID},'+JSON.stringify(job)+')));');
  check(Array.isArray(ans)&&ans.length===rows.length);
  return ans.map((r,i)=>{
    const input=rows[i];
    check(r.key===input.key);
    if(['import','create','verify'].includes(action)){
      for(const n of archiveFiles){
        const digest=r.digests?.[n];check(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest));
        if(action==='import')check(digest===hash(input.files[n]));
      }
    }
    if(action==='capture')check(typeof r.stored==='boolean');
    return {key:r.key,stored:r.stored,digests:r.digests};
  });
}
export function storeCandidate(ctx,b,fact){
  check(isHostedCC(b)&&Object.hasOwn(factLabels,fact));
  return operate(ctx,'capture',[{...identity(b),fact:'@fact '+fact}])[0].stored;
}
export function removeCC(ctx,b){
  const record=get(ctx,'global/retired-sessions.json',{items:[]}).items.find(x=>x.key===b.key);
  check(isHostedCC(b)&&record?.platform==='claude'&&record.pending?.scope===b.scope&&record.pending.label===b.label);
  operate(ctx,'remove',[identity(b)]);
}
