// 行号始终与正本一致。null 表示整行不可用，不能拼接其前后文字生成要点。
export function visibleLines(input){
 const rows=input.replace(/^\uFEFF/,'').split(/\r?\n/)
 let comment=false,fence=''
 const unclear=()=>{throw Error('共享原文的注释、围栏或行边界不明确，保留原文待核')}
 for(const [i,line] of rows.entries()){
  if(line.includes('\r'))unclear()
  const marker=/^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line)
  if(fence){
   if(marker&&marker[1].startsWith(fence)&&!marker[2].trim())fence=''
   rows[i]=null
   continue
  }
  if(!comment&&marker){
   if(marker[1][0]==='\x60'&&marker[2].includes('\x60'))unclear()
   fence=marker[1]
   rows[i]=null
   continue
  }
  if(!comment&&!line.includes('<!--')&&!line.includes('-->'))continue
  // 仅允许独占一行或多行的注释。内联、嵌套、同一行多段或多余的结束符都不猜。
  let part=line
  if(!comment){
   if(!line.trimStart().startsWith('<!--'))unclear()
   part=line.slice(line.indexOf('<!--')+4)
   comment=true
  }
  if(part.includes('<!--')||part.includes('--!>'))unclear()
  const end=part.indexOf('-->')
  if(end!==-1){
   if(part.slice(end+3).trim())unclear()
   comment=false
  }
  rows[i]=null
 }
 if(comment||fence)unclear()
 return rows
}
export const heading=s=>s!==null&&/^ {0,3}#{1,6}(?:[ \t]|$)/.test(s)
export const sharedTitle=s=>s!==null&&/^### 共享(?:\s|$)/.test(s)

// 旧节只取一次。保留隐藏块的物理行以供清理核对，绝不穿过注释或围栏清退。
export function legacySection(input){
 const lines=visibleLines(input),rows=[]
 let open=false,sections=0
 for(const [i,line] of lines.entries()){
  if(line===null)continue
  if(heading(line)){
   open=line.trimEnd()==='## 组内共享规则'
   if(open)sections++
  }else if(open&&line.trim())rows.push([i,line])
 }
 return {lines,rows,unique:sections===1}
}

// 清退和可见性分开。这里必须保留不可见行的位置，不把空行、同级项或子标题当作断点。
export const prunePolicy='standalone-clause-v3'
export const listText=s=>typeof s==='string'?/^[-*] (\S.*)$/.exec(s)?.[1]:undefined
// 仅识别主语和用途俱全的整行留档声明，不把带限制的任意旧要求视为边界。
const filing=/^(?:旧|历史|原)(?:版)?(?:要求|条款|规则|文件|资料|记录)(?:仅供|只供)(?:备查|参考|核对|查阅)[。.]?$/
const separate=/^独立条款[：:] *(\S.*)$/
// 只认可以完整解析的独立动作，不用排除词表猜测其余自然语言。
// 对象与动作都必须是明示的，序列中的第二个动作只作用于本句。
const verb='(?:查|检查|核查|核对|核实|复核|验证|记录|保留|保存|备份|归档|整理|更新)'
const object='(?:(?:项目|任务|本地|原始|文件|变更|执行|验收|测试|工作)?(?:范围|内容|副本|文件|版本|目录|原件|记录|清单|权限|结果|日志|依赖|数据|证据|资料))'
const action=new RegExp('^(?:'+verb+object+'|先'+verb+object+'再(?:'+verb+object+'|处理|提交|归档|执行)|(?:按|每)(?:日|周|月|季度|年)(?:归档|备份|复核|汇总|'+verb+object+'))[。.]?$')
// 范围说明只能作为留存项。两种范围还必须有两份不同适用范围的正本依据。
const retained=/^两种范围(?:均|全部)?保留[。.]?$/
// whole 是在正本里另有全组正式规则依据的行号集合，不是待删集合。
// 整节只能含可独立核对的同级条目。任一处不明，连同隔项、前指及多条候选一起保留。
export function clauseContext(lines,whole,dual=new Set()){
 const start=lines.findIndex(s=>s?.trimEnd()==='## 组内共享规则')
 const stop=(i,reason)=>({line:i+1,reason})
 for(let i=start+1;i<lines.length;i++){
  const s=lines[i]
  if(s===null)return stop(i,'注释或围栏边界待核')
  if(!s.trim())continue
  if(/^#{1,2} /.test(s))return /^#{1,2} (?:其他|个人规则|个人要求|个人记忆|工作记录|历史记录|参考资料) *$/.test(s)?null:stop(i,'相邻标题可能限定条款')
  const body=listText(s)
  if(!body)return stop(i,'续行、子项或分隔范围待核')
  if(filing.test(body)&&!whole.has(i))continue
  const declared=separate.exec(body)?.[1]
  if(!whole.has(i)&&!declared)return stop(i,'同级项缺少独立依据')
  if(!action.test(declared??body)&&!(dual.has(i)&&retained.test(body)))return stop(i,'无法证明是独立条款，可能含条件或指代')
 }
 return null
}
export function independent(lines,index,context=clauseContext(lines,new Set([index]))){
 return !!listText(lines[index])&&!context
}
// 旧版投影未区分注释。只对含旧直发规则的缓存要求重新生成，不改变独立签名用的版本。
export const visibility='visible-lines-v1'
export const currentVisibility=page=>!page?.rules?.length||page.visibility===visibility
