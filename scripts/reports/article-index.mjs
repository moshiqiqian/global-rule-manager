import fs from 'node:fs';
import {get,hash,set,target} from '../engine/core.mjs';
import {externalGroups} from '../engine/external-paths.mjs';
import {articleSnapshot,inspectArticles} from '../catalog/article-files.mjs';

const format='grm-articles-v1';
const url=name=>name.split('/').map(s=>encodeURIComponent(s).replaceAll('(','%28').replaceAll(')','%29')).join('/');
const label=s=>s.replace(/[\x00-\x1f<>\[\]|\\\x60*_!#&]/g,' ').trim();
function render(group,{rows,problems,references}){
  const lines=['# '+group+' · 引用文章','',
    '共 '+rows.length+' 篇，引用 '+references+' 处。仅供本组查阅。业务要求以已采纳的规则和注意事项为准。',''];
  if(rows.length){
    lines.push('| 本地全文 | 引用位置 | 来源与版本 | 附件数 | 核对结果 |','|---|---|---|---:|---|');
    for(const r of rows){
      const title=label(r.title||'')||label(r.name.split('/').at(-1))||'查看文章';
      const link='['+title+'](./'+url(r.name)+')';
      const version=[r.id&&'原文编号 '+r.id,r.date,r.version,'SHA-256 '+r.digest.slice(0,12)].filter(Boolean).join(' · ');
      const status=[...r.issues].join('，')||'本地链接正常';
      lines.push('| '+[link,r.used.join('、'),version,r.assets.size,status].join(' | ')+' |');
    }
    lines.push('');
  }
  if(problems.length)lines.push('## 待核对','',...problems.map(s=>'- '+s),'');
  lines.push('自动检查只核对本地文件和常见链接。更新全文时请对照原文、版本和必要附件。','');
  return lines.join('\n');
}
function publishGroup(ctx,{folder,docs}){
  const name=folder.split('/').at(-1),rel=folder+'/引用文章索引.md';
  const file=target(ctx,rel),stat=fs.lstatSync(file,{throwIfNoEntry:false});
  let cached;
  if(stat){
    if(!stat.isFile()||stat.nlink!==1||stat.size>2*1024*1024)throw Error('索引不可写');
    const raw=fs.readFileSync(file,'utf8'),at=raw.indexOf('\n');
    const [mark,tag,digest,articles,references,warnings,checksum,end]=raw.slice(0,at).split(' ');
    const info=[digest,articles,references,warnings].join(' ');
    if(mark!=='<!--'||tag!==format||end!=='-->'||checksum!==hash(info+'\n'+raw.slice(at+1)))
      throw Error('保留人工内容');
    cached={digest,articles:+articles,references:+references,warnings:+warnings};
  }
  const snapshot=articleSnapshot(ctx,folder,docs);
  if(snapshot.digest===cached?.digest){
    const {articles,references,warnings}=cached;
    return {name,rel,articles,references,warnings,changed:false};
  }
  const result=inspectArticles(snapshot,docs);
  const articles=result.rows.length,references=result.references;
  if(!articles&&!result.problems.length&&!cached)return null;
  const warnings=result.problems.length+result.rows.filter(r=>r.issues.size).length;
  const body=render(name,result),info=[snapshot.digest,articles,references,warnings].join(' ');
  const text='<!-- '+format+' '+info+' '+hash(info+'\n'+body)+' -->\n'+body;
  if(!set(ctx,rel,text,!stat))throw Error('索引状态已变化');
  return {name,rel,articles,references,warnings,changed:true};
}

// 由管理清单在原权限检查和维护锁内调用。保留各组边界，跨组只展示总数及入口。
export function publishArticleIndexes(ctx,rows){
  const ids=new Set(rows.filter(r=>r.registered).flatMap(r=>get(ctx,r.folder+'/sources.json').ids));
  const result=[];
  for(const group of externalGroups){
    if(!group.docs.every(doc=>ids.has(doc.id)))continue;
    try{
      const row=publishGroup(ctx,group);
      if(row)result.push(row);
    }catch{
      result.push({name:group.folder.split('/').at(-1),warnings:1,changed:false});
    }
  }
  return result;
}
export function articleNavigation(groups){
  const list=groups.map(g=>!g.rel?'- '+g.name+' · 索引未更新，请核对文件和目录':
    '- ['+g.name+'](../'+g.rel+') · '+g.articles+' 篇 · '+g.references+' 处引用'+(g.warnings?' · '+g.warnings+' 项待核对':''));
  return ['## 引用文章','',...(list.length?list:['暂未登记需长期保存的文章。']),''];
}
