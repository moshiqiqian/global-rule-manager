import {execFileSync} from 'node:child_process'
import {gzipSync,gunzipSync} from 'node:zlib'
import {verify,check} from './snapshot.mjs'
const repo='workspace-memory-backup',purpose='Workspace Memory Keeper private snapshots v1'
export function gh(route,body){
 const args=['api','--hostname','github.com',route]
 if(body)args.push('-X',route==='user/repos'?'POST':'PUT','--input','-')
 try{return JSON.parse(execFileSync('gh',args,{input:body?JSON.stringify(body):undefined,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:4e6}))}
 catch(e){if(e.status===1&&/\(HTTP 404\)/.test(e.stderr||''))return null;throw Error('GitHub 未核实，请检查 gh 登录与权限')}
}
export function cloud(owner,api=gh){
 check(/^[a-z0-9-]+$/i.test(owner||''),'指定 GitHub 账户')
 const base='repos/'+owner+'/'+repo
 function gate(write=false){
  const me=api('user')
  check(me?.login===owner&&me.id,'账户不匹配')
  let info=api(base)
  if(!info&&write){
   api('user/repos',{name:repo,description:purpose,private:true,auto_init:true})
   info=api(base)
  }
  check(info?.owner?.id===me.id&&info.full_name===owner+'/'+repo&&info.private===true&&info.visibility==='private'&&!info.fork&&!info.archived&&info.description===purpose&&
   (write?info.permissions?.push:info.permissions?.pull),'仓库用途、可见性或权限不符')
 }
 const root=base+'/contents/snapshots'
 function read(name){
  check(/^[\dTZ-]+-[a-f0-9]{64}\.json\.gz$/.test(name),'版本无效')
  const x=api(root+'/'+name)
  check(x?.type==='file'&&x.encoding==='base64','快照不可用')
  const data=JSON.parse(gunzipSync(Buffer.from(x.content,'base64'),{maxOutputLength:16e6}))
  verify(data);check(name.endsWith(data.sha256+'.json.gz'),'版本校验失败')
  return data
 }
 return {
  put(s){
   verify(s)
   const payload=gzipSync(JSON.stringify(s))
   check(payload.length<950000,'快照超限，保留本地')
   const name=s.body.time.replace(/[.:]/g,'')+'-'+s.sha256+'.json.gz'
   gate(true)
   const result=api(root+'/'+name,{message:'Snapshot '+s.body.time,content:payload.toString('base64')})
   check(result?.commit?.sha,'提交未核实')
   gate();check(read(name).sha256===s.sha256,'远端核验失败')
   return {name,commit:result.commit.sha}
  },
  get(name){
   gate()
   if(!name){
    const rows=api(root)
    check(Array.isArray(rows)&&rows.length<1000,'目录异常，请指定版本')
    name=rows.map(x=>x.name).filter(n=>n.endsWith('.json.gz')).sort().at(-1)
   }
   return read(name)
  }
 }
}
