import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'

// 子进程只读合成登记。每个外部命令在内存宿主终止，未知命令绝不透传。
const chat={kind:'chat',orcaSessionId:'other',title:'other'}
const cases=[
 ['rename','截断',{truncated:true}],
 ['rename','续页',{hasMore:true}],
 ['rename','总数',{totalCount:2}],
 ['launch','空对象',{agents:[{}]}],
 ['launch','缺标题',{agents:[{...chat,title:null}]}],
 ['launch','重复',{agents:[chat,chat]}],
 ['brief','截断',{truncated:true}],
 ['brief','错号',{row:{orcaSessionId:'wrong'}}],
 ['rename','混合',{totalCount:1,pagination:{has_more:true}}],
 ['rename','多位置',{extra:true}],
 ['rename','无标题',{row:{title:null}}],
 ['rename','错工作区',{row:{worktreeId:'else'}}],
 ['rename','旧格式唯一',{},true],
 ['rename','无需更名',{row:{title:'new'}},true],
 ['brief','目标错号',{row:{orcaSessionId:'root'},second:true}],
 ['brief','目标错组',{row:{worktreeId:'else'},second:true}],
 ['brief','目标标题冲突',{row:{title:'other'},second:true}],
 ['brief','无位置',{places:[]}],
 ['brief','身份别名矛盾',{row:{orca_session_id:'wrong'}}],
 ['brief','唯一位置',{total_count:1,truncated:false},true],
 ['launch','号别名重复',{agents:[chat,{...chat,orcaSessionId:'orca_session_id:other'}]}],
 ['launch','重名',{agents:[{...chat,title:'new'}]}],
 ['launch','重读变化',{agents:[chat],second:true}],
 ['launch','缺完整性',{truncated:null}],
 ['launch','矛盾合计',{total_count:1}],
 ['launch','末页仍有令牌',{hasMore:false,next_page_token:'more'}],
 ['launch','完整空表',{},true],
 ['launch','其他工作区同名',{agents:[{...chat,title:'new',worktreeId:'else'}]},true],
 ['brief','主管错工作区',{row:{worktreeId:'wrong'}}],
 ['brief','直属缺编号',{second:true,row:{orcaSessionId:null}}],
 ['brief','重复位置',{second:true,extra:true}],
 ['launch','总数证明空表',{truncated:undefined,totalCount:0},true],
 ['launch','无完整标志',{truncated:undefined}],
 ['launch','工作区矛盾',{agents:[{...chat,worktree_id:'bad'}]}],
 ['launch','同号跨组',{agents:[chat,{...chat,worktreeId:'else'}]}],
 ['launch','次读缺标题',{agents:[{...chat,title:''}],second:true}],
 ['rename','缺编号',{row:{orcaSessionId:null}}],
 ['rename','同号错平台',{row:{provider:'claude'}}],
 ['launch','截断别名冲突',{is_truncated:true}],
]
async function fixture([action,label,patch]){
 const home=os.homedir(),dir=path.join(home,'综合'),w='sample::'+dir
 const tree={id:w,projectId:'repo:sample',displayName:'综合',path:dir,hostId:'local'}
 const file=path.join(home,'orca/agent-session-domain.db')
 if(action==='brief'){
  fs.mkdirSync(path.dirname(file))
  const db=new DatabaseSync(file)
  db.exec('CREATE TABLE agent_session_records(session_id,record_json);CREATE TABLE agent_session_store_meta(key,value)')
  for(const [id,name] of [['root','综合'],['child','开发']]){
   db.prepare('INSERT INTO agent_session_records VALUES(?,?)').run(id,JSON.stringify({provider:'codex',location:{workspaceId:w},conversationName:name,providerHandleChain:[{handle:{threadId:id}}]}))
  }
  db.close()
 }
 fs.writeFileSync(path.join(home,'note.md'),'人工历史')
 const digest=()=>fs.readdirSync(home,{recursive:true}).sort().map(x=>[x,fs.statSync(path.join(home,x)).isFile()?fs.readFileSync(path.join(home,x)).toString('base64'):null])
 const before=digest(),stats={reads:0,launch:0,rename:0,send:0}
 let fresh=false,renamed=false
 cp.execFileSync=(exe,args)=>{
  assert.equal(exe,'orca')
  const key=args.slice(0,2).join(' '),wrap=result=>JSON.stringify({ok:true,result})
  if(key==='worktree list')return wrap({worktrees:action==='empty'?[]:[tree]})
  if(key==='agent launch'){stats.launch++;fresh=true;return wrap({orcaSessionId:'fresh'})}
  if(key==='chat rename'){stats.rename++;renamed=true;return wrap({})}
  if(key==='agent send'){stats.send++;throw Error('unexpected send')}
  const {second,row,extra,...data}=patch
  const use=++stats.reads===2||!second
  if(key==='agent list'){
   const state={truncated:false,agents:[],...(use?data:{})}
   state.agents=state.agents.map(x=>({worktreeId:w,...x}))
   if(fresh)state.agents.push({...chat,worktreeId:w,orcaSessionId:'fresh',title:'new'})
   if(fresh&&state.totalCount===0)state.totalCount=state.agents.length
   return wrap(state)
  }
  if(key==='agent show'){
   const id=args[2].split(':')[1]
   const place={worktreeId:w,orcaSessionId:'orca_session_id:'+id,title:action==='brief'?(id==='root'?'综合':'开发'):(renamed?'new':'old'),...(use?row:{})}
   return wrap({places:extra?[place,{...place,worktreeId:'else'}]:[place],...(use?data:{})})
  }
  throw Error('unexpected command')
 }
 syncBuiltinESMExports()
 const {cli}=await import('../../scripts/transfer/snapshot.mjs')
 const {introduce}=await import('../../scripts/transfer/brief.mjs')
 let ok=false
 try{
  if(action==='brief')ok=!!introduce('child',{}).text
  if(action==='rename'){
   const {places:[p]}=cli('agent','show','orca_session_id:child')
   ok=p?.worktreeId===w&&!!p.title
  }
  if(action==='launch'){
   const list=()=>cli('agent','list').agents.filter(a=>a.worktreeId===w)
   const before=list()
   ok=!before.some(x=>x.title==='new')&&JSON.stringify(before)===JSON.stringify(list())
  }
 }catch(e){stats.reason=e.message}
 assert.deepEqual(digest(),before)
 console.log(JSON.stringify({ok,...stats}))
}
if(process.env.AGENT_FIXTURE_HOME&&process.argv[2]==='--synthetic-agent'){
 assert.equal(os.homedir(),process.env.AGENT_FIXTURE_HOME)
 await fixture(cases[Number(process.argv[3])])
}else for(const [i,[action,label,,valid=false]] of cases.entries())test('会话响应 '+action+' '+label,t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'agent-result-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const env={SystemRoot:process.env.SystemRoot,USERPROFILE:home,HOME:home,APPDATA:home,AGENT_FIXTURE_HOME:home,ORCA_AGENT_SESSION_ID:'root'}
 const r=cp.spawnSync(process.execPath,['--no-warnings',fileURLToPath(import.meta.url),'--synthetic-agent',String(i)],{env,encoding:'utf8'})
 assert.equal(r.status,0,r.stderr)
 const info=JSON.parse(r.stdout)
 console.log('agentResult',i,action,label,JSON.stringify(info))
 assert.equal(info.ok,valid)
 assert.equal(info.launch,0)
 assert.equal(info.rename,0)
 assert.equal(info.send,0)
 assert.ok(info.reads>0)
})
