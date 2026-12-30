import path from 'node:path'
import fs from 'node:fs'
import {centerOf} from '../engine/roots.mjs'
import {boundFiles} from './provenance.mjs'
import {desktopCodex,inventory,check,home,groups} from './snapshot.mjs'
const bare=id=>id?.replace(/^orca_session_id:/,'')
export function context(user=home,id=bare(process.env.ORCA_AGENT_SESSION_ID),cwd=process.cwd(),probe){
 const center=centerOf(user),state=path.join(center,'state/transfer')
 const map=JSON.parse(fs.readFileSync(path.join(state,'bindings.json')))
 const matched=Object.values(map).filter(x=>x.ready&&x.id===id)
 const a=matched.length===1&&matched[0]
 check(a&&a.workspaceId.endsWith('::'+path.resolve(cwd)),'未绑定当前项目')
 if((user===home||probe)&&a.key)check((user===home?inventory():probe()).filter(x=>desktopCodex(x)&&x.key===a.key&&x.id===id&&x.workspace===a.workspaceId&&x.project===a.project&&x.name===a.name).length===1,'当前身份与档案不符')
 const names=Object.values(boundFiles(center,a))
 const allowed=[a.group]
 if(a.project==='综合'&&['开发','质检','测试'].includes(a.name))allowed.push(a.name==='测试'?'测试':'开发与质检')
 return {common:[path.join(user,'.codex/AGENTS.md'),path.join(user,'.codex/memories/rule-center-adopted-memory.md'),path.join(state,'rulings.json')].filter(f=>fs.existsSync(f)),files:names.filter(f=>fs.existsSync(f)),groups:allowed.filter(g=>groups.includes(g)).map(g=>path.join(center,'外置记忆',g)),manager:a.manager}
}
