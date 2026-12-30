import fs from 'node:fs'
import path from 'node:path'
import {createPublicKey,verify} from 'node:crypto'
import {checked,ordinary,sha,ensure,keys} from '../engine/roots.mjs'
import {relative} from './recovery-input.mjs'

// 无名册材料不能由文件名断定归属。只接受新机独立信任根按件核准的静态资料。
// 授权不随资料迁移，程序不生成密钥、签名或角色。每次查阅都重核当前原件和收件主体。
const hash=x=>sha(JSON.stringify(x))
const key=x=>typeof x==='string'&&/^[a-f0-9]{20}$/.test(x)
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
export function materialPath(roots,batch,area,file){
 ensure(digest(batch)&&relative(file)&&(
  area==='memory'&&/\.md$/i.test(file)||
  area==='history'&&/\.(?:md|txt)$/i.test(file)),'只可接续逐件核准的记忆或静态历史')
 const place=area==='memory'?path.join(roots.center,'state','offline',batch,'materials','memory'):
  path.join(roots.history,'independent',batch,'materials')
 return checked(path.join(place,file))
}
function grant(home,scope){
 const dir=path.join(home,'.codex','keeper-trust')
 const pub=checked(path.join(dir,'recovery.pem'))
 const file=checked(path.join(dir,'recovery',scope.source,scope.target+'.json'))
 if(![pub,file].every(p=>fs.lstatSync(p,{throwIfNoEntry:false})))return null
 const proof=ordinary(file),{approval,signature}=JSON.parse(proof)
 ensure(approval&&Object.keys(approval).join(',')==='scope,issued,expires'&&hash(approval.scope)===hash(scope)&&
   [approval.issued,approval.expires].every(Number.isSafeInteger)&&
   approval.issued<=Date.now()&&Date.now()<approval.expires,'本机逐件核准范围或有效期不符')
 const publicBytes=ordinary(pub)
 ensure(/^-----BEGIN PUBLIC KEY-----/.test(publicBytes.toString()),'需要独立登记的公钥')
 const k=createPublicKey(publicBytes)
 ensure(k.asymmetricKeyType==='ed25519'&&typeof signature==='string'&&
  verify(null,Buffer.from(JSON.stringify(approval)),k,Buffer.from(signature,'base64')),'逐件核准签名不符')
 return hash([sha(publicBytes),sha(proof)])
}
const pin=(roots,rows)=>hash([keys.map(k=>roots[k]),rows])
// The only additional reading is static, individually countersigned source
// review. No group membership, projection, index or automatic link follows.
export function reviewItem(item,group){
 const [area,...parts]=item.id.split('/')
 ensure(['advice','shared'].includes(area)&&parts.length>1&&group&&
  !item.conflict&&/\.(?:md|txt|tsv)$/i.test(item.id),'只可独立核准无异文冲突的静态组资料')
 return {group,sourceGroup:parts[0],location:item.target,
  edges:item.referenceChecks.map(x=>({source:x.source,location:x.location}))}
}
function reviewPath(roots,source,item,target){
 const {area,file,review}=item
 ensure(['advice','shared'].includes(area)&&relative(file)&&/\.(?:md|txt|tsv)$/i.test(file)&&
  target.group&&review?.group===target.group&&review.sourceGroup===file.split('/')[0]&&
  file.includes('/')&&Array.isArray(review.edges),'静态复核范围与当前组不符')
 const local='外置记忆/'+file,kept='state/offline/'+source+'/materials/'+area+'/'+file
 const name=area==='advice'&&review.location==='{{center}}/'+local?local:kept
 ensure(review.location==='{{center}}/'+name,'复核原件落点不符')
 return checked(path.join(roots.center,name))
}
export function association(home,roots,source,target,chain,items){
 ensure(key(target.key)&&!target.nonBusiness&&digest(source)&&chain.length&&chain.every(digest)&&
   items.length&&new Set(items.map(x=>x.area+'/'+x.file)).size===items.length,'目标身份、范围或材料不唯一')
 for(const x of items){
  ensure(digest(x.sha256),'材料版本无效')
  if(x.review)reviewPath(roots,source,x,target)
  else materialPath(roots,source,x.area,x.file)
 }
 const scope={schema:'local-reference-v1',platform:'codex',source,target:target.key,owner:target.source,
  chain,environment:pin(roots,chain),items}
 return {scope,approval:grant(home,scope)}
}
export function approvedRead(home,roots,record,target,chain){
 const items=record.reference.scope.items
 const result=association(home,roots,record.source,target,chain,items)
 ensure(result.approval&&hash(result)===hash(record.reference),'接续核准已失效')
 const files=[],history=[],review=[]
 const allowed=new Set(items.filter(x=>x.review).map(x=>x.area+'/'+x.file))
 for(const row of items){
  const p=row.review?reviewPath(roots,record.source,row,target):materialPath(roots,record.source,row.area,row.file)
  ensure(sha(ordinary(p))===row.sha256,'逐件接续原文已变化')
  if(row.review){
   const edges=row.review.edges.map(x=>({location:x.location,
    access:x.location==='matched'&&allowed.has(x.source)?'review-only':'pending'}))
   review.push({file:p,sha256:row.sha256,edges,active:false})
  }else (row.area==='memory'?files:history).push(p)
 }
 return {files,history,...(review.length?{review}:{}),rights:false,manager:target.manager,groups:[],common:[],independent:true}
}
