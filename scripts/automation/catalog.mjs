import path from 'node:path'
import fs from 'node:fs'
import {taskRoot,linkLedger} from './ledger.mjs'
import {desktop,product,work,check} from '../transfer/snapshot.mjs'
import {skill,hash} from '../engine/core.mjs'
export const nightGuide='零点仅检查本期获准变动和未决项。沿原号查因、处置、复验及次期复查。缺身份或回执先待核，不重复派发。是否执行以当期回执为准。'
export const jobs=[
 ['日结','Windows 每天 21:00','daily','run.mjs daily','日志、任务清单、业绩、报价总览与周报日收尾。依赖工作记录模块、Codex、数据源、连接配置、工作底稿。'],
 ['周报','Windows 每天 18:00 检查大小周最后工作日','weekly','run.mjs weekly','沿用 calendar.mjs 和 calendar-extra.json，依赖同日结。'],
 ['记忆巩固','Windows 每天 00:00','memory','scripts/daily-memory.mjs','依赖原规则中心、已核验的管理身份和授权。'],
 ['毕设提醒','Windows 每天 08:30、12:00、20:00','thesis','reminder.py','依赖 Python、个人邮件配置、提醒表和发送历史，缺项不得发送。'],
 ['每日经验总结','Windows 每天 00:10','summary','scripts/briefing/experience-summary.mjs --write','读取两域有效巩固凭据及获准共享来源，写本地回执供晨报复核。'],
 ['晨报','Codex 每天 08:30','briefing','scripts/briefing/collect.mjs','读取既有 Windows 每天 00:10 scripts/briefing/experience-summary.mjs --write 产物，按 --read 及 references/briefing 模板复核。查 Codex 自动化状态，不重复注册。'],
 ['对话瘦身','服务器 UTC 16:00','slim','slim-transcripts.py','服务器 Python 3。原端部署，禁止在本机重复调度。'],
 ['每日截断','服务器 UTC 16:10','compact','daily-cut.py','依赖 cut-at-compact.py、trim-transcripts.py、conversation-cut/guard.py 和原有 SSH 归档通道。'],
 ['双周截断','服务器 UTC 周六 16:10 检查','biweekly','codex_cut.py --both --scheduled','依赖 guard.py、codex.json，服务器与桌面各一份部署。检查锚点和新机 Python 路径，禁止直接复制旧设备路径。']
]
export function organize({desk=desktop,source=skill,reminder}={}){
 if(taskRoot(desk))return {index:jobs.map(([name,when,id,entry])=>({name,when,id,entry})),issues:['任务根已受管，禁止从旧目录自动挂载执行文件']}
 const base=path.join(desk,'本地资料库',product,'自动任务')
 const assets=path.join(base,'运行端快照')
 const issues=[]
 function link(from,to){
  if(!fs.existsSync(from)){issues.push(to);return}
  if(fs.existsSync(to)){
   const a=fs.statSync(from,{bigint:true}),b=fs.statSync(to,{bigint:true})
   check(a.dev===b.dev&&a.ino===b.ino,'归档入口冲突 '+to)
  }else if(fs.statSync(from).isDirectory())fs.symlinkSync(from,to,'junction')
  else fs.linkSync(from,to)
 }
 fs.mkdirSync(base,{recursive:true})
 if(!linkLedger(desk))issues.push('T01 正本缺失')
 const index=[]
 for(const [name,when,id,entry,description] of jobs){
  const dir=path.join(base,name)
  fs.mkdirSync(dir,{recursive:true})
  const file=entry.split(' ')[0]
  const from=['daily','weekly'].includes(id)?path.join(desk,work):file.startsWith('scripts/')?path.join(source,file):id==='thesis'&&reminder?reminder:path.join(assets,file)
  const target=path.join(dir,['daily','weekly'].includes(id)?'工作记录自动更新':path.basename(file))
  if(id==='thesis'&&reminder&&path.parse(from).root!==path.parse(target).root){
   const local=path.join(assets,file)
   check(fs.readFileSync(from).equals(fs.readFileSync(local)),'跨盘提醒脚本已变化')
   link(local,target)
  }else link(from,target)
  if(id==='compact')for(const f of ['cut-at-compact.py','trim-transcripts.py','guard.py'])link(path.join(assets,f),path.join(dir,f))
  if(id==='biweekly')for(const f of ['guard.py','codex.json'])link(path.join(assets,f),path.join(dir,f))
  const guide=path.join(dir,'入口.md')
  if(!fs.existsSync(guide))fs.writeFileSync(guide,['# '+name,when,'管理命令 node scripts/keeper.mjs tasks','任务标识 '+id,'执行入口 '+entry,'资料定位 ./'+path.basename(target),description,'日结、周报、记忆任务复用 scripts/automation/windows-schedule.mjs 的 scheduledArgs。','服务器正本位于 ~/bin，双周模块位于 ~/bin/conversation-cut。归档只供核验和部署。'].join('\n\n'))
  index.push({id,entry,when,source:from,sha256:fs.existsSync(from)&&fs.statSync(from).isFile()?hash(fs.readFileSync(from)):null})
 }
 const summary=path.join(source,'scripts/briefing/experience-summary.mjs')
 const receipt={entry:summary,when:'Windows 每天 00:10',mode:'--write',registered:null}
 if(fs.existsSync(summary))receipt.sha256=hash(fs.readFileSync(summary))
 else issues.push('每日经验总结入口缺失')
 return {index,issues,receipt}
}
