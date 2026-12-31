import fs from 'node:fs'
import path from 'node:path'
import {ordinary,checked,sha,ensure,insideRoot} from '../engine/roots.mjs'
import {portableText,inspect} from './portable.mjs'
import {safeText} from '../automation/bundle.mjs'
import {unpack} from './offline-zip.mjs'
import {readOrdinaryZip} from './ordinary-zip.mjs'
import {materialSource,protectedSource} from './material-scope.mjs'

const hash=v=>sha(JSON.stringify(v))
const max=128*1024*1024
const segment=x=>typeof x==='string'&&/^[\p{L}\p{N}_ +.·()（）-]{1,110}$/u.test(x)&&
 !/^[ .]|[ .]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(x)
const restricted=/(?:^|\/)(?:auth|credentials?|\.?env|login|secret|token|cookies?|password|keyring|keychain|config-store|node_modules|cache|orca|\.git|\.codex|\.ssh|state|management|managed-sessions|bindings|identity|approval|grant|授权|凭据|密钥|个人台账|派单|审批|逐项确认|历史原文|回执原件|聊天|登录态|候选|经验回传|飞书|独立报价|claude)(?:[./ _-]|$)/i
export const relative=s=>typeof s==='string'&&s.length<=450&&s.split('/').every(segment)&&!restricted.test(s)
const areas=['workspace','external','advice','memory','shared','history','tasks','global']
const conventional={
 'AI管家/全局规则管理/外置记忆':'advice','AI管家/全局规则管理/conversations':'memory',
 'AI管家/全局规则管理/global':'global','AI管家/全局规则管理/memory':'memory',
 '全局规则管理/外置记忆':'advice','全局规则管理/conversations':'memory','全局规则管理/global':'global',
 '全局规则管理/memory':'memory','AI管家/自动任务':'tasks','AI管家/对话完整记录':'history',
 'AI管家/外部资料':'external','外置记忆':'advice','外部资料':'external','对话完整记录':'history',
 '定时任务':'tasks','自动任务':'tasks','codex':'workspace','工作区':'workspace','projects':'workspace',
 'sessions':'memory','advice':'advice','global':'global','history':'history','external':'external','tasks':'tasks','shared':'shared'
}
const sensitive=/(?:密钥|密码|凭据|令牌|私钥|授权|迁移范围|签署|核准清单|调度台账|派单表|token|password|secret|cookie|api[_-]?key|login|credential|private[_-]?key|\.pem\b)/i
function checkFile(area,file,b){
 ensure(areas.includes(area)&&relative(file)&&!sensitive.test(file)&&b.length>0&&b.length<=2**21,'目录项范围、文件类型或大小待核')
 const task=area==='tasks'
 ensure((task?/\.(?:txt|md|json|toml|js|mjs|cjs|py|ps1|sh|ini|csv|tsv|yaml|yml)$/i:/\.(?:txt|md|json|csv|tsv|rst|toml|js|ts|mjs|py|yaml|yml)$/i).test(file),'非受支持的文本件')
 if(area==='memory')ensure(/\.md$/i.test(file),'非独立记忆')
 if(area==='global')ensure(/^(?:AGENTS|adopted|rules)\.md$/i.test(file),'运行登记不迁移')
 if(area==='history')ensure(/\.(md|txt)$/i.test(file),'只收明确的静态接续记录')
 const text=portableText(b)
 ensure(!/[\x00-\x08\x0b\x0c\x0e-\x1f]|https?:\/\/[^\s]+:[^\s]+@|(?:^|\s)\\\\|(?:^|[\s"'(])\/(?:root|var|tmp|etc|opt|mnt)\/|(?:["']?(?:approved|access_token|private_key|allowlist|grants?|permission|permissions|credential|passphrase|授权|会话编号)["']?\s*[:=])|(?:^|\s)msg_[a-z0-9]+/i.test(text),'配置或正文需要分离')
 if(task)safeText(b)
 if(/\.json$/i.test(file)){
  const parsed=JSON.parse(text)
  const normalized=JSON.stringify(parsed)
  portableText(Buffer.from(normalized))
  ensure(!/"(?:signature|authorization|access_token|approval|grants?|permissions?|receipt|role|principal|agent_session_id|thread_id)"\s*:/i.test(normalized),'接续材料含运行权限或原始回执')
 }
}
function shape(item){
 ensure(relative(item.file)&&areas.includes(item.area)&&/^[a-f0-9]{64}$/.test(item.sha256)&&
  Object.keys(item).join(',')==='area,file,sha256,data','材料路径或字段异常')
 const b=Buffer.from(item.data,'base64')
 ensure(b.toString('base64')===item.data&&sha(b)===item.sha256,'材料摘要不符')
 checkFile(item.area,item.file,b)
 return b
}
function routing(text,dir){
 const rows=Object.entries(conventional)
 if(text)for(const pair of text.split('|')){
  const [area,root,...rest]=pair.split('=')
  ensure(!rest.length&&areas.includes(area)&&relative(root)&&!sensitive.test(root)&&!protectedSource(root)&&
   !protectedSource(path.join(dir,root))&&
   !/(?:^|\/)(?:platforms|opencode|antigravity|迁移备份|common)(?:\/|$)/i.test(root),'额外根应明确类别及相对目录')
  for(const [prior] of rows)ensure(!insideRoot(prior,root)&&!insideRoot(root,prior),'所选资料根嵌套或重复')
  rows.push([root,area,true])
 }
 return rows
}
export function verifyMaterials(s){
 const b=s.body
 ensure(Object.keys(s).join(',')==='body,sha256'&&Object.keys(b).join(',')==='kind,version,materials,missing,skipped'&&
  b.kind==='keeper-files'&&b.version===1&&hash(b)===s.sha256&&Array.isArray(b.materials)&&
  b.materials.length>0&&b.materials.length<=4096,'材料批次异常')
 const names=new Set()
 let size=0
 for(const item of b.materials){
  const k=(item.area+'/'+item.file).normalize('NFKC').toUpperCase()
  ensure(!names.has(k),'路径或大小写重复')
  names.add(k);size+=shape(item).length
  ensure(size<=max,'材料过大')
 }
 ensure(Array.isArray(b.missing)&&Array.isArray(b.skipped)&&b.missing.every(a=>areas.includes(a))&&
  b.skipped.every(x=>/^[a-f0-9]{16} (?:越界或非独立|类型或内容未核|目录未获准|归档成员待核|映射重复)$/.test(x)),'缺项或排除记录异常')
 ensure(hash(b.missing)===hash(areas.filter(a=>!b.materials.some(i=>i.area===a))),'资料缺项不符')
 return b.materials
}
const identity=st=>[String(st.dev),String(st.ino),String(st.birthtimeNs)]
function stat(file){return fs.lstatSync(checked(file),{bigint:true})}
function bytes(file,limit,stamps){
 const s=stat(file)
 ensure(s.isFile()&&s.nlink===1n&&s.size<=limit,'来源不是独立文件或超过上限')
 const b=ordinary(file),after=stat(file)
 ensure(hash(identity(s))===hash(identity(after))&&s.mtimeNs===after.mtimeNs&&s.size===BigInt(b.length),'读取时来源已变化')
 stamps.push([file,identity(s),String(s.mtimeNs),sha(b)])
 return b
}
// Generic directory recovery must not discover a platform vault, dispatch
// state, task claim or conversation archive by walking a common parent.
const excluded=file=>/^((?:platforms|common|codex|opencode|antigravity|independent|pending|recovery-hold|迁移备份|Skill|reports|plugins|state|links|private|logs|original|archive|backup)\/|.*\/(?:node_modules|\.git)\/)/i.test(file+'/')
function discover(dir,routes,stamps,archive=null){
 const materials=[],skipped=[],seen=new Map()
 let total=0,count=0
 const skip=(path,why)=>{
  const note=sha(path).slice(0,16)+' '+why
  if(!skipped.includes(note))skipped.push(note)
 }
 // 未授权的子树只记最外层边界。目录和 ZIP 使用同一口径，不展开受限目录。
 function outside(name){
  const parts=name.split('/')
  for(let i=1;i<=parts.length;i++){
   const p=parts.slice(0,i).join('/')
   if(!routes.some(([r])=>r===p||r.startsWith(p+'/'))){
    if(!/^AI管家\/全局规则管理\/state$/.test(p))skip(p,'目录未获准')
    return
   }
  }
 }
 function collect(area,file,b){
  total+=b.length;ensure(total<=max,'来源过大，请缩小授权范围')
  const key=(area+'/'+file).normalize('NFKC').toUpperCase()
  if(seen.has(key)){
   const prior=seen.get(key)
   if(prior)skip(prior.file,'映射重复')
   skip(file,'映射重复');seen.set(key,null);return
  }
  try{checkFile(area,file,b)}catch{skip(file,'类型或内容未核');seen.set(key,null);return}
  seen.set(key,{area,file,sha256:sha(b),data:b.toString('base64')})
 }
 function walk(folder,area,explicit,prefix=''){
  // Read names only. A Dirent fallback may stat children before we screen them.
  const fsEntries=fs.readdirSync(checked(folder)).sort()
  for(const name of fsEntries){
   ensure(++count<=8192,'超出可核目录规模，请分清来源')
   const p=path.join(folder,name),file=prefix+name
   if(protectedSource(p)){skip(file,'目录未获准');continue}
   if(!relative(file)||sensitive.test(file)){
    skip(file,'越界或非独立');continue
   }
   const item=fs.lstatSync(path.join(checked(folder),name))
   if(item.isSymbolicLink()){skip(file,'越界或非独立');continue}
   if(item.isDirectory()){
    if(!prefix&&(area==='tasks'&&name==='recovery-hold'||area==='history'&&name==='independent'))continue
    if(excluded(file)){
     skip(file,'目录未获准');continue
    }
    walk(p,area,explicit,file+'/');continue
   }
   const s=stat(p)
   if(!item.isFile()||s.nlink!==1n||s.size>2097152n||!/\.(?:txt|md|json|csv|tsv|rst|toml|js|ts|cjs|mjs|py|ps1|sh|ini|yaml|yml)$/i.test(file)){
    skip(file,'越界或非独立');continue
   }
   if(area==='memory'&&!explicit&&!/(?:^|\/)(?:RULES|memory)\.md$/i.test(file)||area==='global'&&!/^(?:AGENTS|adopted|rules)\.md$/i.test(file)){
    skip(file,'类型或内容未核');continue
   }
   collect(area,file,bytes(p,2**21,stamps))
  }
 }
 if(archive){
  for(const row of archive.skipped)skip('zip/'+row.index,'归档成员待核')
  for(const {name,data} of archive.files){
   if(protectedSource(name)){skip(name,'目录未获准');continue}
   const matched=routes.filter(([sub])=>name.startsWith(sub+'/'))
   if(matched.length!==1){outside(name);continue}
   const [[base,area,explicit]]=matched,file=name.slice(base.length+1)
   if(area==='memory'&&!explicit&&!/(?:^|\/)(?:RULES|memory)\.md$/i.test(file)){skip(file,'类型或内容未核');continue}
   if(excluded(file)){skip(name,'目录未获准');continue}
   collect(area,file,data)
  }
 }else{
  const parents=new Set([''])
  for(const [sub,area,explicit] of routes){
   if(protectedSource(path.join(dir,sub))){skip(sub,'目录未获准');continue}
   for(let i=sub.indexOf('/');i>0;i=sub.indexOf('/',i+1))parents.add(sub.slice(0,i))
   const folder=checked(path.join(dir,sub))
   if(!fs.lstatSync(folder,{throwIfNoEntry:false}))continue
   ensure(stat(folder).isDirectory(),'资料目录不符')
   walk(folder,area,explicit)
  }
  for(const p of parents){
   const base=path.join(dir,p)
   if(protectedSource(base))continue
   checked(base)
   if(fs.lstatSync(base,{throwIfNoEntry:false}))for(const n of fs.readdirSync(base))outside(p?p+'/'+n:n)
  }
 }
 materials.push(...[...seen.values()].filter(Boolean))
 ensure(materials.length,'没有可核资料，保留来源。核对编码、路径和完整性，或 --include 指定明确的相对位置')
 materials.sort((a,b)=>(a.area+'/'+a.file)<(b.area+'/'+b.file)?-1:1)
 const body={kind:'keeper-files',version:1,materials,missing:areas.filter(a=>!materials.some(i=>i.area===a)),skipped:skipped.sort()}
 const snapshot={body,sha256:hash(body)}
 verifyMaterials(snapshot)
 return snapshot
}

// 三种来源只做一次分类。发现包标记后禁止按普通目录绕过损坏或不完整的包。
export function recoveryInput(file,include){
 file=materialSource(file)
 const routes=routing(include,file)
 const s=stat(file),stamps=[[file,identity(s)]]
 let input,snapshot,archiveIssues=[]
 if(s.isDirectory()){
  const names=fs.readdirSync(file)
  if(names.some(n=>/^(?:snapshot|manifest)\.json$/i.test(n))){
   ensure(!include&&names.length===2&&names.includes('manifest.json')&&names.includes('snapshot.json'),'解压件不全或混入其他文件')
   const b=bytes(path.join(file,'snapshot.json'),256*1024*1024,stamps)
   const manifest=bytes(path.join(file,'manifest.json'),4096,stamps)
   ensure(manifest.equals(Buffer.from(JSON.stringify({format:'keeper-offline',version:1,sha256:sha(b),size:b.length}))),'解压清单不符')
   snapshot=JSON.parse(b)
   ensure(Buffer.from(JSON.stringify(snapshot)).equals(b),'解压正文不规范')
   input='extracted'
  }else{snapshot=discover(file,routes,stamps);input='directory'}
 }else{
  ensure(/\.zip$/i.test(file),'请选择备份 ZIP 或获准的资料目录')
  const b=bytes(file,256*1024*1024+1024,stamps)
  if(b.subarray(30,43).toString()==='snapshot.json'){
   ensure(!include,'完整包不能更改封存范围')
   snapshot=unpack(b);input='zip'
  }else{
   const archive=readOrdinaryZip(b)
   snapshot=discover(null,routes,stamps,archive)
   input='ordinary-zip';archiveIssues=archive.skipped
  }
 }
 if(snapshot?.body?.kind==='keeper-files')verifyMaterials(snapshot)
 else inspect(snapshot)
 return {snapshot,input,archiveIssues,stamp:hash([stamps,snapshot.sha256])}
}
