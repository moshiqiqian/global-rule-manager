import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {organize,jobs} from '../../scripts/automation/catalog.mjs'
import {retime} from '../../scripts/automation/tasks.mjs'
import {registration} from '../../scripts/automation/register.mjs'
import {ledger,work,product} from '../../scripts/transfer/snapshot.mjs'
test('清单唯一、八项定位、兼容入口、二次纳管与注册查重',t=>{
 const desk=fs.mkdtempSync(path.join(os.tmpdir(),'tasks-'))
 t.after(()=>fs.rmSync(desk,{recursive:true,force:true}))
 const source=path.join(desk,'skill'),base=path.join(desk,'本地资料库',product,'自动任务')
 const put=f=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'sample')}
 put(path.join(desk,ledger))
 put(path.join(desk,work,'run.mjs'))
 for(const n of ['scripts/daily-memory.mjs','scripts/briefing/collect.mjs','scripts/briefing/experience-summary.mjs'])put(path.join(source,n))
 for(const n of ['reminder.py','daily-cut.py','slim-transcripts.py','codex_cut.py','guard.py','codex.json','cut-at-compact.py','trim-transcripts.py'])put(path.join(base,'运行端快照',n))
 assert.deepEqual(organize({desk,source}).issues,[])
 assert.equal(organize({desk,source}).index.length,jobs.length)
 assert.match(organize({desk,source}).receipt.sha256,/^[0-9a-f]{64}$/)
 fs.appendFileSync(path.join(base,'定时任务清单.md'),' note')
 assert.equal(fs.readFileSync(path.join(desk,ledger),'utf8'),'sample note')
 assert.equal(fs.readFileSync(path.join(base,'周报','工作记录自动更新/run.mjs'),'utf8'),'sample')
 assert.ok(registration('daily',[{id:'daily',state:'Ready'}]).skip)
 assert.ok(registration('daily',[],()=>false).missing.length)
 assert.throws(()=>registration('slim',[]))
 assert.equal(retime('| 示例 | 每天 21:00 | 备注 21:00 |\n历史','示例','21:00','22:00'),'| 示例 | 每天 22:00 | 备注 21:00 |\n历史')
})
