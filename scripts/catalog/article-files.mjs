import fs from 'node:fs';
import path from 'node:path';
import {hash,target} from '../engine/core.mjs';

const articleDir='引用文章/';
const fileTypes=/\.(md|markdown|txt|html?|pdf)$/i;
const safePart=s=>!!s&&!/^[.]{1,2}$|[\\:*?"<>|\x00-\x1f]|[. ]$/.test(s);
const stamp=st=>[st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join('/');
const plain=st=>st?.isFile()&&st.nlink===1n&&st.size>0n;

// 仅核对登记原件及本组引用目录。指纹不含正文，未变时不用重读全文。
export function articleSnapshot(ctx,folder,docs){
  const files=new Map(),meta=[],problems=new Set();
  function visit(rel,depth=0){
    if(depth>8||meta.length>=3000)throw Error('引用目录超出核对范围');
    const file=target(ctx,folder+'/'+rel);
    const st=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    meta.push([rel,st?stamp(st):'-']);
    if(st?.isDirectory()&&(rel==='引用文章'||rel.startsWith(articleDir))){
      for(const name of fs.readdirSync(file).sort()){
        if(!safePart(name))throw Error('引用文件名需核对');
        visit(rel+'/'+name,depth+1);
      }
    }else if(plain(st))files.set(rel,{file,stamp:stamp(st),size:Number(st.size)});
    else if(st)problems.add('存在空文件、多重链接或非常规文件');
  }
  for(const d of docs)visit(d.name+'.md');
  visit('引用文章');
  return {files,problems,digest:hash(JSON.stringify(meta))};
}
function load(file){
  const now=()=>stamp(fs.lstatSync(file.file,{bigint:true}));
  if(file.size>8*1024*1024||now()!==file.stamp)throw Error('来源需复核');
  const bytes=fs.readFileSync(file.file);
  if(now()!==file.stamp)throw Error('核对时文件已变化');
  return bytes;
}
function links(text){
  const refs=[];
  let fence='';
  for(const [i,line] of text.split(/\r?\n/).entries()){
    const code=line.match(/^\s*(\x60{3,}|~{3,})/);
    if(code){if(!fence)fence=code[1][0];else if(fence===code[1][0])fence='';continue;}
    if(fence)continue;
    const body=line.replace(/\x60[^\x60]*\x60/g,'');
    const push=(name,url,image)=>refs.push({line:i+1,name,url,image});
    for(const m of body.matchAll(/(!?)\[([^\]\n]*)\]\(\s*(?:<([^>]+)>|((?:[^()\s]|\([^()\n]*\))+))(?:\s+["'][^"']*["'])?\s*\)/g))
      push(m[2],m[3]||m[4],!!m[1]);
    const def=body.match(/^\s*\[([^\]]+)\]:\s*<?([^>\s]+)/);
    if(def)push(def[1],def[2],true);
    for(const m of body.matchAll(/<(img|audio|video|source|iframe|embed|script|link|a)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi))
      push('',m[2],m[1].toLowerCase()!=='a');
  }
  return refs;
}
function decoded(url){
  try{return decodeURIComponent(url.split(/[?#]/)[0]);}catch{return null;}
}
function canonical(name){
  return name?.split('/').every(safePart)&&name.startsWith(articleDir);
}
function header(text){
  const m=text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  const fields=m?.[1]||'';
  const id=fields.match(/^abbrlink:[ \t]*['"]?([a-zA-Z0-9_-]{1,40})['"]?\s*$/m)?.[1];
  const date=fields.match(/^updated:[ \t]*['"]?(\d{4}-\d\d-\d\d)/m)?.[1]||fields.match(/^date:[ \t]*['"]?(\d{4}-\d\d-\d\d)/m)?.[1];
  const version=fields.match(/^version:[ \t]*['"]?([a-zA-Z0-9._-]{1,24})/m)?.[1];
  const title=fields.match(/^title:[ \t]*([^\r\n]{1,150})/m)?.[1];
  return {id,date,version,title,body:text.slice(m?.[0].length||0)};
}
function inspect(file,rel,files){
  const bytes=load(file),digest=hash(bytes),issues=new Set(),assets=new Set();
  if(/\.pdf$/i.test(rel)){
    if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-'))||!bytes.subarray(-1024).includes('%%EOF'))issues.add('PDF 需核对');
    return {digest,issues,assets};
  }
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const {id,date,version,title,body}=header(text);
  const content=body.replace(/^\s*#.*$/gm,'').replace(/!?\[[^\]]*\]\([^)\n]*\)|https?:\/\/\S+|<[^>]*>/gi,'').trim();
  if(!content||/^(?:摘要|内容摘要|概要|仅供参考|请见原文)[：: ]/.test(content)&&!content.includes('\n'))issues.add('需核对全文');
  for(const ref of links(body)){
    if(/^(?:#|data:)/i.test(ref.url))continue;
    if(/^(?:https?:|\/\/|mailto:)/i.test(ref.url)){
      if(ref.image)issues.add('含外部依赖');
      continue;
    }
    const name=decoded(ref.url);
    if(!name||/^[\\/]|[:\\]/.test(name)){issues.add('附件路径无效');continue;}
    const dst=path.posix.join(path.posix.dirname(rel),name);
    if(!canonical(dst)||!files.has(dst)){issues.add('附件缺失或越界');continue;}
    assets.add(dst);
  }
  return {id,date,version,title,digest,issues,assets};
}

// 重复来源或相同内容只提醒本组核对，不动原件。
export function inspectArticles(snapshot,docs){
  const {files,problems}=snapshot,refs=new Map(),rows=[],byContent=new Map(),bySource=new Map();
  let references=0;
  for(const doc of docs){
    const source=files.get(doc.name+'.md');
    if(!source){problems.add(doc.id+' 原件缺失或不可读');continue;}
    const text=new TextDecoder('utf-8',{fatal:true}).decode(load(source));
    for(const ref of links(text)){
      const name=decoded(ref.url)?.replace(/^\.\//,'');
      const at=doc.id+' 第 '+ref.line+' 行';
      if(!canonical(name)){
        if(/引用文章[\\/]|(?:^|[\\/])_posts[\\/]/i.test(name||ref.url)||
          (/《|参考文章|引用文章/.test(ref.name)&&/^(?:[a-z]+:|[\\/])/i.test(ref.url)))
          problems.add(at+' 需改用本组相对路径');
        continue;
      }
      if(!fileTypes.test(name))continue;
      references++;
      if(!files.has(name)){problems.add(at+' 本地全文缺失或不可读');continue;}
      if(!refs.has(name))refs.set(name,[]);
      refs.get(name).push(at);
    }
  }
  for(const [name,used] of refs){
    const article=inspect(files.get(name),name,files);
    const existing=byContent.get(article.digest)||(article.id&&bySource.get(article.id));
    if(existing){
      existing.issues.add('同源或同文多份，需核对版本');
      existing.used.push(...used);
      continue;
    }
    const item={...article,name,used};
    byContent.set(item.digest,item);
    if(item.id)bySource.set(item.id,item);
    rows.push(item);
  }
  const usedFiles=new Set([...refs.keys(),...rows.flatMap(r=>[...r.assets])]);
  for(const key of files.keys())if(key.startsWith(articleDir)&&fileTypes.test(key)&&!usedFiles.has(key))
    problems.add('存在未引用的文章，请核对本组链接和重复版本');
  return {rows,references,problems:[...problems]};
}
