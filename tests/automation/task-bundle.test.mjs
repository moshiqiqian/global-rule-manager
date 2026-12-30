import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {blankLedger,captureJobs,verifyJobs,taskReport,planTasks,definitions} from '../../scripts/automation/bundle.mjs'
import {publish} from '../../scripts/transfer/offline-io.mjs'
import {sha} from '../../scripts/engine/roots.mjs'
import {audit} from '../../scripts/automation/tasks.mjs'

function lab(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-local-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const source=path.join(base,'任务'),dest=path.join(base,'目标')
 const put=(name,text)=>{
  const file=path.join(source,name)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,text)
  return sha(text)
 }
 const ledger=blankLedger().toString()+'| 演练 | 每天 01:00 | demo | cron |\n人工工单\n'
 const ledgerSha256=put('定时任务清单.md',ledger)
 const data=[
  ['script','main.mjs',"import './sub/tool.mjs'"],
  ['dependency','sub/tool.mjs','export const x=1'],
  ['config','plan.json','{"enabled":false}'],
  ['receipt','last.json','{"at":"2026-01-01T00:10:00Z","status":"failed","exit":1}'],
  ['dedupe','counts.json','{"period":"2026-01-01","count":0}'],
  ['script','private.py','token="synthetic"'],
  ['dependency','weak.js','const d="C:\\\\legacy"'],
  ['receipt','failed.json','{"body":"private"}'],
  ['dedupe','extra.json','{"period":"2026-01-01","count":0,"id":"private"}'],
  ['config','other.json','{"access_token":"synthetic"}']
 ]
 const files=data.map(([kind,name,s])=>({name,kind,sha256:put('jobs/windows/summary/'+name,s)}))
 const index={schema:1,ledgerSha256,items:[{id:'summary',endpoint:'windows',approved:true,enabled:false,version:'v1',time:'00:10',timezone:'Asia/Shanghai',exceptions:[],requires:['需重新认证'],entry:'main.mjs',args:['--write'],files}]}
 const save=()=>put('迁移范围.json',JSON.stringify(index))
 save()
 return {source,dest,index,save,put,ledger}
}
test('核准子目录、重配与隐私，第三端孤行和两端缺证均不推断成功',t=>{
 const {source,index,save}=lab(t)
 const b=captureJobs(source,null)
 assert.equal(b.rows.length,1,b.issues.join())
 assert.equal(b.rows[0].files.length,5)
 assert.equal(b.issues.filter(i=>i.includes('排除')).length,5)
 const report=taskReport(source,audit([],blankLedger().toString()))
 assert.equal(report.list.length,definitions().length+1)
 const x=report.list.find(r=>r.id==='summary')
 assert.equal(x.time,'00:10')
 assert.equal(x.target,'未登记')
 assert.equal(x.originReceipt.status,'failed')
 assert.equal(report.list.find(r=>r.id==='demo').target,'不可查')
 assert.ok(x.issues.includes('清单有，目标未登记'))
 index.items[0].args=['--token','synthetic']
 save()
 assert.equal(captureJobs(source,null).rows.length,0)
 index.items[0].args=[];index.items[0].files[0].name='../other.mjs'
 save()
 assert.throws(()=>captureJobs(source,null),/范围/)
})
test('任务随包内容校验、人工修改和同名文件均不覆盖，中断回退后可重试',t=>{
 const {source,dest,ledger}=lab(t)
 const b=captureJobs(source,null),out=[]
 planTasks(b,dest,(root,n,v)=>out.push([path.join(root,n),v]),'1'.repeat(64),null)
 const snapshot=structuredClone(b)
 snapshot.rows[0].files[0].data='AA=='
 assert.throws(()=>verifyJobs(snapshot))
 let hit=0
 assert.throws(()=>publish(out,()=>{},(stage,f)=>{
  if(stage==='after'&&f.endsWith('tool.mjs')){hit++;throw Error('EIO')}
 }),/EIO/)
 assert.equal(hit,1)
 assert.equal(fs.existsSync(dest),false)
 publish(out)
 assert.equal(fs.readFileSync(out[0][0],'utf8'),ledger)
 fs.appendFileSync(out[1][0],'manual')
 assert.throws(()=>taskReport(dest,null))
 assert.throws(()=>publish(out))
 assert.ok(fs.readFileSync(out[1][0],'utf8').endsWith('manual'))
 fs.appendFileSync(path.join(source,'jobs/windows/summary/main.mjs'),'manual')
 assert.throws(()=>captureJobs(source,null),/改变/)
})
test('未核 T01 保留原件，独立任务根拒绝附加硬链接与目录别名',t=>{
 const {source,put}=lab(t)
 put('定时任务清单.md','人工更新')
 assert.equal(captureJobs(source,null).t01,null)
 fs.linkSync(path.join(source,'定时任务清单.md'),path.join(source,'alias'))
 assert.throws(()=>captureJobs(source,null))
})

test('独立 Windows 证据与清单双向核查，冲突、不可查、多端及未经核准的同名项',t=>{
 const {source,put,ledger}=lab(t)
 const r={id:'demo',name:'部署样例',managed:true,state:'Running',endpoint:'windows'}
 const query=rows=>taskReport(source,rows===null?null:audit(rows,ledger)).list.filter(d=>d.id==='demo')
 const match=rows=>query(rows).find(d=>d.endpoint==='windows')
 assert.equal(query([{...r,managed:false}]).length,1)
 assert.equal(query([r]).length,2)
 assert.equal(match([r]).target,'运行中')
 assert.equal(match([r,r]).target,'同名冲突')
 assert.equal(match([r,{...r,id:'extra'}]).target,'同名冲突')
 assert.ok(match([r]).issues.some(i=>i.includes('仅运行端')))
 put('定时任务清单.md',ledger+'| 新增 | 11:00 | demo | windows |\n')
 assert.equal(match(null).target,'不可查')
 assert.equal(match([]).target,'未登记')
 assert.equal(match([r]).target,'运行中')
 assert.ok(!match([r]).issues.some(i=>i.includes('仅运行端')))
 assert.equal(match([{...r,state:null}]).target,'待核')
 assert.throws(()=>query([{...r,id:'../demo'}]),/标识/)
})

import {spawnSync} from 'node:child_process'

test('实际 PowerShell 投影只取完整标记，不将同名非根任务认作根计划',{skip:process.platform!=='win32'},t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'keeper-powershell-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const root=process.env.KEEPER_PACKAGE||path.resolve(import.meta.dirname,'../..')
 const script=path.join(home,'projection.mjs')
 fs.writeFileSync(script,"// 在隔离用户运行，只允许替换后的两个合成函数，绝不查询现役任务\nimport {syncBuiltinESMExports} from 'node:module'\nimport path from 'node:path'\nimport {pathToFileURL} from 'node:url'\nimport cp from 'node:child_process'\nimport assert from 'node:assert/strict'\nconst run=cp.execFileSync\nlet hits=0\ncp.execFileSync=(exe,args)=>{\n assert.equal(exe,'powershell.exe')\n const code=Buffer.from(args.at(-1),'base64').toString('utf16le')\n assert.equal((code.match(/Get-ScheduledTask/g)||[]).length,2)\n const synthetic=code.replaceAll('Get-ScheduledTaskInfo','Read-SyntheticInfo').replaceAll('Get-ScheduledTask','Read-SyntheticTasks')\n assert.doesNotMatch(synthetic,/ScheduledTask|Invoke-|Register-|Start-Process/i)\n const funcs=String.raw`\nfunction Read-SyntheticTasks {\n foreach($d in @('keeper:windows:extra','unknown','keeper:windows:bad id',('keeper:windows:tail'+[char]10))){\n  [pscustomobject]@{TaskName='工作记录-每日21点更新'; TaskPath='\\实验\\';Description=$d;State='Running';Actions=@([pscustomobject]@{Execute='test'});Triggers=@()}\n }\n}\nfunction Read-SyntheticInfo {process{[pscustomobject]@{LastRunTime=$null;NextRunTime=$null}}}\n`\n hits++\n return run(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(funcs+synthetic,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true})\n}\nsyncBuiltinESMExports()\nconst {status}=await import(pathToFileURL(path.join(process.argv[2],'scripts/automation/tasks.mjs')))\nconst all=status(),rows=all.filter(x=>x.observed)\nassert.equal(all.find(r=>r.id==='daily').matches,0)\nassert.equal(rows[0].taskPath,'\\\\实验\\\\')\nassert.equal(hits,1)\nassert.deepEqual(rows.map(r=>[r.id,r.state,r.verified]),[['extra','Running',false]])\nconsole.log('PowerShell projection synthetic',JSON.stringify(rows))\n")
 const result=spawnSync(process.execPath,['--no-warnings',script,root],{cwd:home,encoding:'utf8',
  env:{USERPROFILE:home,HOME:home,SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,LOCALAPPDATA:home}})
 assert.equal(result.status,0,result.stderr)
 t.diagnostic(result.stdout.trim())
})

test('真实 PowerShell 序列化无标记根计划并复核最终目标，调度命令均为合成函数',{skip:process.platform!=='win32'},t=>{
 const root=process.env.KEEPER_PACKAGE||path.resolve(import.meta.dirname,'../..')
 const result=spawnSync(process.execPath,['--no-warnings',path.join(import.meta.dirname,'../support/managed-projection.mjs'),root],{
  encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:os.tmpdir(),TMP:os.tmpdir()}})
 assert.equal(result.status,0,result.stderr)
 t.diagnostic(result.stdout.trim())
})

test('00:10 严格包装与直接入口，只核字段不运行',()=>{
 const root=path.resolve(import.meta.dirname,'../..')
 const entry=path.join(root,'scripts/briefing/experience-summary.mjs')
 const exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
 const args="-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command \"$ErrorActionPreference='Stop'; & '"+process.execPath+"' --no-warnings '"+entry+"' --write; exit $LASTEXITCODE\""
 const r={name:'全局规则管理-每日经验总结',endpoint:'windows',taskPath:'\\',managed:false,count:1,state:'Ready',
  time:'00:10',daily:true,timezone:'Asia/Shanghai',cwd:root,exe,args}
 const probe=patch=>audit([{...r,...patch}],blankLedger().toString()).find(x=>x.id==='summary')
 assert.deepEqual(probe({}).issues,[])
 assert.ok(probe({exe:process.execPath,args:'--no-warnings "'+entry+'" --write'}).verified)
 assert.ok(probe({exe:process.execPath,cwd:path.dirname(entry),args:'"'+entry+'" --write'}).verified)
 assert.ok(probe({cwd:root.toUpperCase(),exe:exe.toUpperCase(),args:args.replaceAll('\\','/')}).verified)
 for(const bad of [{exe:process.execPath},{exe:entry},{cwd:path.dirname(entry)},{count:2},{count:undefined},{cwd:null},
  {args:args.replace(entry,path.join(root,'other','experience-summary.mjs'))},{args:args.replace(process.execPath,exe)},
  {args:args.replaceAll("'",'"')},{args:args.replace('--write','--read')},{args:args.replace(' --write','  --write')},
  {args:args.replace('exit $LASTEXITCODE','exit 0')},{args:args+' '},{args:args+'\n'},{args:args+';echo bad'},
  {exe:process.execPath,args:'"'+entry+'" --write\n'}])assert.equal(probe(bad).verified,false,JSON.stringify(bad))
})

test('打包与恢复只带受管子目录引用，旧行缺 cwd 待核，外部入口拒收',t=>{
 const {source,dest,index,save,put}=lab(t)
 const locate=out=>out.find(r=>r.id==='summary')
 const read=()=>taskReport(source,null)
 assert.equal(locate(read().list).cwd,null)
 assert.match(locate(read().list).issues.join(),/工作目录/)
 const item=index.items[0]
 item.cwd='sub';save()
 const before=read()
 assert.equal(before.ledgerRef,'{{tasks}}/定时任务清单.md')
 assert.equal(locate(before.list).entryRef,'{{tasks}}/jobs/windows/summary/main.mjs')
 assert.equal(locate(before.list).cwdRef,'{{tasks}}/jobs/windows/summary/sub')
 const snapshot=captureJobs(source,null),out=[]
 const preview=planTasks(snapshot,dest,(root,n,v)=>out.push([path.join(root,n),v]),'2'.repeat(64),null)
 publish(out)
 for(const rows of [preview,taskReport(dest,null).list]){
  assert.equal(locate(rows).entryRef,'{{tasks}}/待重接/windows/summary/main.mjs')
  assert.equal(locate(rows).cwdRef,'{{tasks}}/待重接/windows/summary/sub')
 }
 item.cwd='.';save()
 assert.equal(locate(read().list).cwdRef,'{{tasks}}/jobs/windows/summary')
 item.cwd='absent';save()
 assert.equal(locate(read().list).cwd,null)
 for(const cwd of ['../other','/srv/external','Z:/else','sub\\..\\other','{{tasks}}/external']){
  item.cwd=cwd;save()
  assert.equal(captureJobs(source,null).rows.length,0)
 }
 item.cwd='.'
 for(const arg of ['--config=/opt/out','--config=../out','--base=~/out']){
  item.args=[arg];save()
  assert.equal(captureJobs(source,null).rows.length,0)
 }
 item.args=[]
 const f=item.files.find(x=>x.name==='main.mjs')
 f.sha256=put('jobs/windows/summary/main.mjs',"import '/mnt/out/tool.mjs'")
 save()
 assert.equal(captureJobs(source,null).rows[0].files.some(x=>x.kind==='script'),false)
})
