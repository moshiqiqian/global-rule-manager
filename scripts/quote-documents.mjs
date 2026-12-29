import fs from 'node:fs';
import {fileOf,quoteDocumentSources,isQuoteDocument} from './catalog/catalog.mjs';
import {hash,fail,main,parse,paths} from './engine/core.mjs';

// 查阅原件与对话管理分开。只接受两个固定编号，不调用跨区扫描，不打开任何会话记录。
const stamp=s=>hash([s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')).slice(0,32);
const safe=s=>s?.isFile()&&s.nlink===1n&&s.size<=1048576n;
function locate(ctx,s){
  const base={id:s.id,name:s.name,ref:s.locator,readableBy:'所有对话',maintainedBy:'报价对话'};
  try{
    const file=fileOf(ctx,s),st=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    if(!st)return {...base,status:'未找到'};
    if(safe(st))return {...base,status:'可查阅',path:file,version:stamp(st)};
  }catch{}
  return {...base,status:'已阻止'};
}
export function quoteDocuments(ctx){
  return quoteDocumentSources().map(s=>locate(ctx,s));
}
// 仅显式按编号查阅时打开原件。按行返回当前请求的内容，原文不另存到索引或记录。
export function readQuoteDocument(ctx,{id,from=1,to}={}){
  if(!isQuoteDocument(id))fail('请指定 Q01 或 Q02');
  const valid=x=>/^[1-9][0-9]{0,6}$/.test(String(x));
  if(!valid(from)||to!==undefined&&(!valid(to)||Number(to)<Number(from)))fail('查阅行号无效');
  const s=quoteDocumentSources().find(row=>row.id===id),ref=locate(ctx,s);
  if(!ref.version)fail('报价原件未找到或无法安全读取');
  const fd=fs.openSync(ref.path,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    const verify=()=>{
      const st=fs.fstatSync(fd,{bigint:true});
      if(!safe(st)||stamp(st)!==ref.version)fail('原件已变化，请重新查阅');
    };
    verify();
    const raw=fs.readFileSync(fd);
    verify();
    if(locate(ctx,s).version!==ref.version)fail('原件已变化，请重新查阅');
    const lines=new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/);
    if(lines.at(-1)==='')lines.pop();
    const end=Math.min(lines.length,Number(to??lines.length));
    if(Number(from)>end)fail('所选行超出原件范围');
    return {id,name:s.name,maintainedBy:ref.maintainedBy,from:Number(from),to:end,content:lines.slice(Number(from)-1,end).join('\n')};
  }finally{fs.closeSync(fd);}
}
main(import.meta.url,()=>{
  const args=parse(undefined,[],['id','from','to']);
  return Object.keys(args).length?readQuoteDocument(paths(),args):quoteDocuments(paths());
});
