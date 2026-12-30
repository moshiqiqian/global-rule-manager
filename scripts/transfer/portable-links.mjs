import fs from 'node:fs'
import path from 'node:path'
import {checked,ensure,insideRoot} from '../engine/roots.mjs'

// 只定位，不读取正文。访问者、批次和可见范围由调用方另核。
const permitted=new Set(['center','workspace','external','skill','tasks','history'])
const segment=s=>s&&!s.startsWith('.')&&!/[. ]$/.test(s)&&!/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s)
function parse(ref){
 const m=/^\{\{([a-z]+)\}\}\/(.+)$/.exec(ref)
 ensure(m&&permitted.has(m[1]),'未知逻辑根')
 const [,root,relative]=m
 const name=relative.replace(/^state\/offline\/\{\{source\}\}\//,'state/offline/version/')
 ensure(/^[\p{L}\p{N}_. ·/+-]+$/u.test(name)&&name.split('/').every(segment)&&
  !/(?:^|\/)(?:orca|node_modules|credentials?|auth|secret|cache|登录态|凭据|飞书|报价)(?:\/|\.|$)/i.test(name)&&
  (root!=='workspace'||/^(综合|开发|质检|测试|杂活|调度)(?:\/|$)/.test(relative)),'引用越界或范围待核')
 return {root,relative}
}
export function resolveReference(roots,ref,source){
 ensure(typeof ref==='string','逻辑引用缺失')
 const p=parse(decode(ref.split('#')[0]))
 if(p.relative.includes('{{source}}')){
  ensure(p.root==='center'&&typeof source==='string'&&/^[a-f0-9]{64}$/.test(source),'离线批次不明')
  p.relative=p.relative.replace('{{source}}',source)
 }
 const base=checked(roots[p.root]),file=checked(path.join(base,p.relative))
 ensure(insideRoot(base,file),'逻辑路径越界')
 const st=fs.lstatSync(file,{throwIfNoEntry:false})
 ensure(!st||st.isDirectory()||st.isFile()&&st.nlink===1,'引用非独立文件')
 return {...p,path:file,exists:!!st}
}
const label=(root,file)=>'{{'+root+'}}/'+file
const target=n=>n.startsWith('projects/')?label('workspace',n.slice(9)):label('center','state/offline/{{source}}/'+n)
const key=p=>p.replaceAll('\\','/').toLowerCase()
function decode(s){
 const plain=decodeURIComponent(s)
 ensure(!/%[0-9a-f]{2}|[\x00-\x1f<>]|[?#]/i.test(plain),'引用编码异常')
 return plain
}
function links(text,map){
 ensure(!/<\s*(?:a|img|iframe|object|script|link)\b|<\w+:\/\/|!\[\[/i.test(text),'嵌入引用未核准')
 const convert=raw=>{
  const [dest,...fragment]=raw.split('#')
  if(!dest)return raw
  return map(decode(dest)).replaceAll(' ','%20')+(fragment.length?'#'+fragment.join('#'):'')
 }
 return text.replace(/(\]\(\s*<?)([^>\r\n)]+)(>?\s*\))/g,(_,start,v,end)=>start+convert(v.trim())+end)
  .replace(/^([ ]{0,3}\[[^\r\n\]]+\]:\s*<?)([^>\s]+)(>?)/gm,(_,start,v,end)=>start+convert(v)+end)
}
function scope(ref){
 const {root,relative}=parse(ref)
 if(root==='workspace')return root+'/'+relative.split('/')[0]
 if(root==='center'&&relative.startsWith('state/offline/')){
  const [,,,area,id]=relative.split('/')
  return root+'/'+area+'/'+(area==='global'?'':id)
 }
 return root
}
const logical=/\{\{[a-z]+\}\}(?:\/state\/offline\/\{\{source\}\})?\/[^\s<>\x22'\x60,;，。；：、()（）\[\]#]*/gi
export function inspectLinks(files,extra){
 const allowed=new Set([...files.keys()].filter(n=>!n.startsWith('tasks/')).map(target))
 for(const d of extra)allowed.add(label(d.root,d.file))
 for(const f of allowed){
  const {root,relative}=parse(f)
  if(root==='workspace')allowed.add(label(root,relative.split('/')[0]))
 }
 function inspect(from,text){
  const check=ref=>{
   const to=scope(ref)
   ensure(!to.startsWith('center/sessions/')||to===scope(from),'不得跨会话引用独立资料')
   ensure(allowed.has(ref),'引用未列入本批核准资料')
   return ref
  }
  ensure(!/\\\\|\{\{home\}\}|(?:^|[\s\x22'\x60])\/\/|(?:^|[\s\x22'\x60])\/(?:opt|var|mnt|tmp|root|etc|Users|home)\//i.test(text),'旧路径不可用')
  links(text,raw=>{
   ensure(!/^[a-z]+:|^[/\\]|\\/.test(raw),'外部引用未核准')
   if(raw.startsWith('{{'))return check(raw)
   const dest=path.posix.join(path.posix.dirname(from),raw)
   ensure(scope(dest)===scope(from),'跨根须用逻辑引用')
   return check(dest)
  })
  for(const m of text.matchAll(logical))check(decode(m[0]))
 }
 for(const [name,data] of files)if(name.endsWith('.md'))inspect(target(name),data.toString())
 for(const x of extra)inspect(label(x.root,x.file),x.text)
}
// 同项目按文档相对路径导航，跨根只能定位当前清单中的文件。绝不沿正文链接采集。
export function mappings(roots,inputs,extra){
 const all=new Map()
 function add(file,ref){
  const k=key(file)
  if(all.has(k))ensure(all.get(k)===ref,'同一文件存在多个来源')
  all.set(k,ref)
 }
 for(const [n,file] of inputs){
  add(file,target(n))
  if(n.startsWith('projects/'))add(path.dirname(file),label('workspace',n.split('/')[1]))
 }
 for(const x of extra)add(path.join(roots[x.root],x.file),label(x.root,x.file))
 const escapes=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')
 const replace=[...all].sort((a,b)=>b[0].length-a[0].length).map(([src,to])=>[
  new RegExp('(?<![\\\\/\\w])'+escapes(src).replaceAll('/','[\\\\/]')+'(?=$|[\\s\\x22\\x60\\x27,;，。；：、()（）\\[\\]#])','gi'),to])
 return (file,text)=>{
  const from=all.get(key(file))
  const output=links(text,raw=>{
   if(raw.startsWith('{{'))return raw
   ensure(!/^\w+:\/\/|^[/\\]{2}/.test(raw),'外部引用未核准')
   const dest=path.resolve(path.dirname(file),raw)
   const to=all.get(key(dest))
   ensure(to,'未核准的外部引用')
   const rel=path.posix.relative(path.posix.dirname(from),to)
   return rel&&scope(from)===scope(to)?rel:to
  })
  return replace.reduce((s,[matcher,value])=>s.replace(matcher,()=>value),output)
 }
}
