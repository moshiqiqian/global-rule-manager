import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {checked,ensure,ordinary,sha} from '../engine/roots.mjs'
import {sessionAdapter} from './session-adapter.mjs'
import {nativeSession} from './native-session.mjs'

// 仅供已安装的宿主在恢复资料核对后调用。服务和本机状态目录不得取自迁移件或用户计划。
// 一项职责一个操作。持久意图优先于调用，进程被中断后不得自动释放旧锁或重发。
const hash=x=>sha(JSON.stringify(x))
const encode=x=>Buffer.from(JSON.stringify(x))
function exclusive(file,bytes){
 const fd=fs.openSync(checked(file),'wx',0o600)
 try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 ensure(ordinary(file).equals(bytes),'本机操作回读不一致')
}
function operationJournal(dir,operation,check){
 const stages=['intent','receipt','verified']
 const rows=()=>fs.readdirSync(checked(dir)).filter(x=>x!=='guard').sort()
 let snapshot=null
 function read(key){
  check()
  ensure(operation===key,'操作范围已变')
  let prior=null,value=null
  const names=rows()
  for(const [i,name] of names.entries()){
   ensure(i<3&&name===String(i+1)+'.json','操作记录不连续')
   const file=path.join(dir,name),bytes=ordinary(file)
   const data=JSON.parse(bytes)
   ensure(data.schema==='native-session-v1'&&data.previous===prior&&data.digest===hash([prior,data.body])&&
    data.body.operation===key&&stages.includes(data.body.state)&&
    (value?value.seal===data.body.seal&&(!value.id||value.id===data.body.id)&&stages.indexOf(value.state)<stages.indexOf(data.body.state):
    data.body.state!=='receipt')&&bytes.equals(encode(data)),'本机操作见证不符')
   prior=data.digest;value=data.body
  }
  const stamp=hash([prior,names])
  if(snapshot!==null)ensure(stamp===snapshot,'原操作被外部改变')
  snapshot=stamp
  return {value,prior,count:names.length}
 }
 return {load:key=>read(key).value,save(key,body){
  const {prior,count}=read(key)
  const data={schema:'native-session-v1',previous:prior,body,digest:hash([prior,body])}
  exclusive(path.join(dir,String(count+1)+'.json'),encode(data))
  snapshot=null
  ensure(read(key).prior===data.digest,'本机操作保存待核')
 }}
}

export async function restoreSession(stateRoot,request,service){
 const input=structuredClone(request)
 const adapter=sessionAdapter(input.platform,service)
 const {platform,project,workspace,role}=input
 const scope={platform,project,workspace,role}
 const auth=await adapter.authorize(scope)
 ensure(auth.read,'缺少复核资格')
 const operation=hash(['native-session-v1',platform,project,workspace,role])
 const dir=checked(path.join(checked(stateRoot),'native-recovery',operation))
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const lock=path.join(dir,'guard'),stamp=encode({operation,nonce:randomUUID()})
 exclusive(lock,stamp)
 const held=()=>ensure(ordinary(lock).equals(stamp),'排他状态已变化，请保全并人工复核')
 try{
  const result=await nativeSession(input,adapter,operationJournal(dir,operation,held))
  held()
  return {...result,platform,roleReviewed:!!result.id,authorityInherited:false,systemPlan:'unverified',taskAction:false}
 }finally{
  held()
  fs.unlinkSync(lock)
 }
}
