import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=process.env.KEEPER_PACKAGE||fileURLToPath(new URL('../../',import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const put=(file,s)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,s)}
function files(dir){
 return fs.existsSync(dir)?fs.readdirSync(dir,{recursive:true}).sort().map(n=>{
  const p=path.join(dir,n)
  return [n,fs.statSync(p).isFile()?hash(fs.readFileSync(p)):null]
 }):[]
}
function sample(t){
 const h=fs.mkdtempSync(path.join(os.tmpdir(),'recover-'))
 t.after(()=>fs.rmSync(h,{recursive:true,force:true}))
 const dir=path.join(h,'已复制 甲'),dst=path.join(h,'重建 乙'),user=path.join(h,'隔离用户')
 fs.mkdirSync(user)
 const env={SystemRoot:process.env.SystemRoot,HOME:user,USERPROFILE:user,CODEX_HOME:path.join(user,'.codex'),
  LOCALAPPDATA:path.join(user,'local'),APPDATA:path.join(user,'app'),TEMP:h,TMP:h,PATH:user}
 const deny=path.join(h,'isolated.cjs')
 put(deny,[
  "const proc=require('node:child_process'),fs=require('node:fs')",
  "for(const k of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])proc[k]=()=>{fs.appendFileSync('denied','called');throw Error('外部调用')}",
  "if(process.env.INJECT){const fn=fs.linkSync;let n=0;fs.linkSync=(...a)=>{const v=fn(...a);if(++n===2){fs.writeFileSync('hit','EIO');if(process.env.INJECT==='retain')fs.writeFileSync(a[1],'外改');throw Error('EIO')}return v}}",
  "require('node:module').syncBuiltinESMExports()"
 ].join('\n'))
 const cli=(args,ok=true,extra={})=>{
  const r=spawnSync(process.execPath,['--no-warnings','--require',deny,path.join(root,'scripts/keeper.mjs'),...args],
   {env:{...env,...extra},cwd:h,encoding:'utf8'})
  assert.equal(fs.existsSync(path.join(h,'denied')),false)
  assert.equal(r.status,ok?0:1,r.stderr||r.stdout.slice(0,120))
  return ok?JSON.parse(r.stdout):r.stderr
 }
 const apply=(args,extra={})=>{
  const p=cli(args,true,extra)
  return cli([...args,'--apply','--expect',p.token],true,extra)
 }
 const args=['recover','--offline-codex','--file',dir,'--parent',dst]
 return {h,user,dir,dst,cli,apply,args}
}
const material={
 'codex/甲项目/工作区甲/示例.md':'[另页](另页.md)\n',
 'codex/甲项目/工作区甲/另页.md':'概况甲。',
 'codex/甲项目/保留.txt':'同文',
 'codex/甲项目/分歧.txt':'旧副本',
 'codex/甲项目/AGENTS.md':'仅供核对',
 'codex/甲项目/疑点.md':'请参见[例外](../../../另组/私料.md)',
 'AI管家/外部资料/新材料.md':'正文',
 'AI管家/全局规则管理/外置记忆/甲/规则.md':'使用前先核。见[说明](说明.md)',
 'AI管家/全局规则管理/外置记忆/甲/说明.md':'此例外仍需保留。',
 'shared/甲/独有条目.md':'交接记录',
 'sessions/甲/memory.md':'个人合成甲',
 'AI管家/对话完整记录/甲/历史.md':'只供接续',
 'AI管家/自动任务/定时任务清单.md':'仅作清单',
 'AI管家/自动任务/脚本/任务.mjs':'throw Error("不得执行")',
 'AI管家/自动任务/脚本/依赖.json':'{"period":"daily"}',
 'AI管家/全局规则管理/global/adopted.md':'管理待核',
 '旧工作区/乙项目/目录/另文.txt':'只按显式批准的路径读取'
}
function analysis(source,verb){
 return {schema:1,intent:'recover',source,facts:['旧目录含同名项目和不同内容'],requirements:[verb],
  inferences:['改名前的资料可能归同一项目'],evidence:['已核项目改名记录'],unknowns:['例外是否仍适用'],conflicts:['版本不一致']}
}
test('复制目录直读、改名分设、同文复用与异文双保。手工计划不能越权，重启不重写',t=>{
 const {h,dir,user,cli,apply,dst,args}=sample(t)
 for(const [n,s] of Object.entries(material))put(path.join(dir,n),s)
 for(const n of ['codex/甲项目/auth.json','codex/甲项目/聊天.txt','codex/甲项目/原库.sqlite','codex/甲项目/伪装.md',
  'sessions/甲/credential.md','AI管家/自动任务/private.json','orca/数据.md'])put(path.join(dir,n),'password=excluded')
 const project=path.join(dst,'codex/新项目'),before=files(dir)
 put(path.join(project,'保留.txt'),'同文')
 put(path.join(project,'分歧.txt'),'当前版本')
 const old=fs.statSync(path.join(project,'保留.txt')).ino
 const include=['--include','workspace=旧工作区']
 const scan=cli(['verify','--file',dir,...include])
 assert.equal(scan.items,Object.keys(material).length)
 assert.ok(scan.skipped.length>=7)
 assert.equal(scan.complete,false)
 const file=path.join(h,'分析.json')
 const cmd=[...args,...include,'--plan',file]
 const spec={analysis:analysis(scan.version,'沿原位置接续，只有甲改名'),rename:[{from:'甲项目',to:'新项目',basis:0}],hold:['workspace/甲项目/分歧.txt']}
 const set=o=>put(file,JSON.stringify(o))
 for(const bad of [{approved:true},{rename:[{from:'甲项目',to:'乙项目',basis:0}]},{hold:[]},{rename:[{from:'甲项目',to:'../跨组',basis:0}]},
  {rename:[{from:'甲项目',to:'新项目',basis:2}]},{analysis:{...spec.analysis,source:'0'.repeat(64)}}]){
  set({...spec,...bad});cli(cmd,false)
 }
 set(spec)
 const fresh=files(user),d=files(dst),preview=cli(cmd)
 assert.equal(preview.recovery.analysis.authorization,false)
 assert.deepEqual(files(user),fresh)
 assert.deepEqual(files(dst),d)
 set({...spec,analysis:analysis(scan.version,'沿用原资料，项目甲按决定另用新名称')})
 cli([...cmd,'--apply','--expect',preview.token],false)
 const same=cli(cmd)
 assert.notEqual(preview.token,same.token)
 assert.deepEqual(same.write,preview.write)
 const done=apply(cmd)
 assert.equal(done.result.scheduled,false)
 assert.equal(done.recovery.mapping.length,scan.items)
 assert.ok(done.recovery.awaiting.includes('workspace/甲项目/疑点.md'))
 assert.ok(!fs.existsSync(path.join(project,'AGENTS.md')))
 assert.equal(fs.statSync(path.join(project,'保留.txt')).ino,old)
 assert.equal(fs.readFileSync(path.join(project,'分歧.txt'),'utf8'),'当前版本')
 assert.equal(fs.readFileSync(path.join(project,'工作区甲/另页.md'),'utf8'),'概况甲。')
 for(const item of done.recovery.mapping){
  const [prefix,...rest]=item.target.split('/')
  assert.equal(hash(fs.readFileSync(path.join(done.roots[prefix.slice(2,-2)],...rest))),item.sha256)
  assert.equal(item.visible,false)
 }
 assert.equal(done.retained.length,1)
 const post=files(dst)
 assert.equal(apply(cmd).applied.length,0)
 assert.deepEqual(files(dst),post)
 assert.deepEqual(files(dir),before)
 const undo=[...cmd,'--undo',done.undo]
 const p=cli(undo)
 put(path.join(project,'工作区甲/另页.md'),'停止回退')
 cli([...undo,'--apply','--expect',p.token],false)
 assert.equal(fs.readFileSync(path.join(project,'工作区甲/另页.md'),'utf8'),'停止回退')
 t.diagnostic(JSON.stringify({items:scan.items,skipped:scan.skipped.length,preserved:done.retained.length,pending:done.recovery.awaiting.length,restart:0,authority:false}))
})

test('无旧机设置，空白与就位资料分开，独立发起者标记不继承身份，受控回退保全原件',t=>{
 const {dir,cli,apply,dst,args}=sample(t)
 const rel='codex/开发/子工作区/材料.md'
 put(path.join(dir,rel),'示例')
 const oc={OPENCODE_SESSION_ID:'ses_untrusted'}
 assert.match(cli(args,false,oc),/来源待核/)
 const result=apply(args)
 assert.equal(result.openCode.checked,false)
 assert.equal(result.result.permissionsGranted,false)
 const undo=apply([...args,'--undo',result.undo])
 assert.equal(undo.applied,true)
 assert.equal(undo.retained.length,1)
 assert.equal(fs.readFileSync(undo.retained[0],'utf8'),'示例')
 assert.equal(fs.existsSync(path.join(dst,rel)),false)
 const again=apply(args)
 assert.equal(again.result.scheduled,false)
 const now=files(dst)
 assert.equal(apply(['recover','--offline-codex','--file',dst,'--parent',dst]).result.written,0)
 assert.deepEqual(files(dst),now)
 assert.equal(fs.readFileSync(path.join(dir,rel),'utf8'),'示例')
})
for(const mode of ['fail','retain'])test('原生链接已落地后故障，区分撤回和保全 '+mode,t=>{
 const {h,dir,dst,args,cli,apply}=sample(t)
 for(const k of ['a','b','c'])put(path.join(dir,'codex/甲/'+k+'.txt'),k)
 const p=cli(args)
 const message=cli([...args,'--apply','--expect',p.token],false,{INJECT:mode})
 assert.match(message,/EIO/)
 assert.ok(fs.existsSync(path.join(h,'hit')))
 const post=files(dst).filter(([,hash])=>hash)
 assert.equal(post.length,mode==='fail'?0:1)
 if(mode==='retain')assert.equal(fs.readFileSync(path.join(dst,post[0][0]),'utf8'),'外改')
 const retry=apply(args)
 assert.equal(retry.retained.length,post.length)
 assert.equal(cli(args).write.length,0)
})

test('同根分批补入项目只扩展已核的空位置，读回无重复，无助手台账和角色继承',t=>{
 const {dir,dst,cli,apply,args}=sample(t)
 put(path.join(dir,'codex/开发/第一件.md'),'首件')
 put(path.join(dir,'codex/开发/附件.md'),JSON.stringify({kind:'keeper-private-helpers-v1',decision:'private'}))
 const first=apply(args)
 assert.equal(first.coordination.helpers.enabled,false)
 assert.equal(first.coordination.helpers.retentionLimit,4)
 assert.equal(fs.existsSync(path.join(dst,'codex/开发/附件.md')),false)
 const before=files(path.join(dst,'codex/开发'))
 put(path.join(dir,'codex/测试/第二件.md'),'次件')
 const p=cli(args)
 assert.equal(p.result?.scheduled??false,false)
 assert.equal(fs.existsSync(path.join(dst,'codex/测试/第二件.md')),false)
 const add=apply(args)
 assert.equal(add.result.permissionsGranted,false)
 assert.equal(fs.readFileSync(path.join(dst,'codex/测试/第二件.md'),'utf8'),'次件')
 assert.equal(cli(args).write.length,0)
 assert.deepEqual(files(path.join(dst,'codex/开发')),before)
})
