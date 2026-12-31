import path from 'node:path'
const projects=new Set(['综合','开发','质检','测试','杂活','调度'])
// Decide once, before looking up any saved layout. A directory can propose
// the two roots but only the current host binding can validate them.
export function localRequest(args,program,cwd=process.cwd()){
 const explicit=args.some(k=>/^--(?:workspace|manager|document|local|expect)(?:=|$)/.test(k))
 const location=path.dirname(path.dirname(path.dirname(program)))
 const installed=path.basename(location)==='Skill'&&path.basename(path.dirname(location))==='AI管家'
 const folder=path.dirname(cwd)
 const candidate=path.basename(folder)==='codex'&&projects.has(path.basename(cwd))&&process.env.ORCA_AGENT_SESSION_ID
 if(!explicit&&(!args.includes('--lessons')||!installed&&!candidate))return null
 const manager=installed?path.dirname(location):candidate?path.join(path.dirname(folder),'AI管家'):null
 return {manager,workspace:manager&&path.join(path.dirname(manager),'codex')}
}
