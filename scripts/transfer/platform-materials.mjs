// An intake is a user-selected set of files for one principal, not a scan of a live tree.
// Common documents never become portable second originals. The package only records references.
import fs from 'node:fs'
import {load,decode,digest} from '../engine/codex-local.mjs'
import {under,relative} from '../engine/platform-scope.mjs'
import {sha,ensure} from '../engine/roots.mjs'
import {verifyMaterials,relative as portable} from './recovery-input.mjs'
import {pack,unpack} from './offline-zip.mjs'

const areas={'工作区':'workspace',sessions:'memory',history:'history',tasks:'tasks',shared:'shared'}
const refs={'全局规则管理':'global','外置记忆':'advice','外部资料':'external'}
const fields=(row,names)=>row&&Object.keys(row).sort().join()===names.split(' ').sort().join()
const hex=x=>typeof x==='string'&&x.length===64&&/^[a-f0-9]+$/.test(x)
const limit=32*1024*1024
function route(rel){
 relative(rel)
 const [head,...rest]=rel.split('/'),file=rest.join('/')
 ensure(portable(file)&&/\.(?:txt|md|csv|tsv)$/i.test(file)&&
  !/(?:credential|密钥|凭据|令牌|授权|派单|审批|台账|token|password|secret|cookie|login)/i.test(file),'只接受已核准的静态资料')
 if(Object.hasOwn(refs,head)){
  ensure(head!=='全局规则管理'||file==='global/AGENTS.md','全局仅引用通用偏好')
  return {area:refs[head],file:head==='全局规则管理'?'AGENTS.md':file,reference:true}
 }
 ensure(Object.hasOwn(areas,head)&&!(head==='工作区'&&/(?:^|\/)(?:AGENTS|SKILL|RULES|memory)\.md$/i.test(file)),
  '不接收运行入口和授权数据')
 return {area:areas[head],file,reference:false}
}
function validate(rows){
 ensure(Array.isArray(rows)&&rows.length&&rows.length<=1024,'清单应为 1 至 1024 个独立文件')
 const seen=new Set()
 for(const row of rows){
  const key=relative(row?.rel).normalize('NFKC').toUpperCase()
  ensure(!seen.has(key)&&hex(row.sha256),'文件重复或摘要无效')
  seen.add(key)
 }
}
function identity(scope,owner){
 ensure(owner.schema===1&&owner.platform===scope.platform&&owner.owner===scope.owner&&
  owner.sandbox===scope.sandbox,'来源平台、本人或隔离边界不符')
}
function collect(scope,name){
 ensure(typeof name==='string'&&name.length<=60&&/^[a-zA-Z0-9_-]+$/.test(name),'需要当前域的批次号')
 const base=under(scope.personal,'inbox/'+name)
 const index=under(base,'selection.json')
 const selection=JSON.parse(decode(load(index)))
 ensure(fields(selection,'schema platform owner sandbox items'),'来源清单字段不符')
 identity(scope,selection)
 validate(selection.items)
 // Earlier material-only packages have no subject. A local list, outside
 // the ZIP and pinned to the current scope, selects each imported item.
 const legacy=under(base,'materials.zip')
 let previous
 if(fs.lstatSync(legacy,{throwIfNoEntry:false})){
  const old=unpack(load(legacy,128*1024*1024))
  ensure(old.body?.kind==='keeper-files','只接受旧式静态资料包')
  previous=verifyMaterials(old)
 }
 let size=0
 const items=selection.items.map(row=>{
  ensure(fields(row,'rel sha256'),'来源项字段不符')
  const {area,file,reference}=route(row.rel)
  const prior=previous?.find(x=>x.area===area&&x.file===file)
  if(previous)ensure(prior?.sha256===row.sha256,'原包与本端逐项选择不符')
  if(reference)return row
  const b=prior?Buffer.from(prior.data,'base64'):load(under(base,row.rel),2**21)
  size+=b.length
  ensure(size<=limit&&sha(b)===row.sha256,'所选资料已变或超出限定')
  return {...row,data:b.toString('base64')}
 })
 return {kind:'keeper-platform',...selection,items}
}
function decodeBatch(scope,batch){
 ensure(fields(batch,'kind schema platform owner sandbox items')&&batch.kind==='keeper-platform','非分域包')
 identity(scope,batch)
 validate(batch.items)
 const references=[],materials=[]
 for(const row of batch.items){
  const {area,file,reference}=route(row.rel)
  ensure(fields(row,reference?'rel sha256':'rel sha256 data'),'公共引用不得携带正文，私有项须可验证')
  if(reference)references.push({id:area+'/'+file,sha256:row.sha256,access:'待按现行权限核原件'})
  else materials.push({area,file,sha256:row.sha256,data:row.data})
 }
 const missing=['workspace','external','advice','memory','shared','history','tasks','global']
  .filter(area=>!materials.some(m=>m.area===area))
 const body={kind:'keeper-files',version:1,materials,missing,skipped:[]}
 const snapshot={body,sha256:digest(body)}
 verifyMaterials(snapshot)
 return {snapshot,references}
}
export function source(scope,{batch,archive}){
 ensure(Boolean(batch)!==Boolean(archive),'只能指定一个已选批次或分域包摘要')
 let doc,bytes
 if(batch){
  doc=collect(scope,batch)
  bytes=pack(doc)
 }else{
  ensure(hex(archive),'需要分域包完整 SHA256')
  bytes=load(under(scope.backup,archive+'.zip'),48*1024*1024)
  ensure(sha(bytes)===archive,'分域包内容已变')
  doc=unpack(bytes)
 }
 const result=decodeBatch(scope,doc)
 ensure(pack(unpack(bytes)).equals(bytes),'包回读不符')
 const archiveId=sha(bytes)
 return {...result,bytes,archiveId,report:{archive:archiveId,items:doc.items.length,
  materialCount:result.snapshot.body.materials.length,references:result.references,
  platform:scope.platform,format:doc.kind,readable:true,complete:false,permissionsGranted:false,
  tasksActivated:false,historyImported:false,fullBackup:false}}
}
