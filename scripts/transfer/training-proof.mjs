// Pure checks shared by the existing roster and the local platform lookup.
const json=value=>JSON.stringify(value,null,2)+'\n'
export const scope=r=>JSON.stringify([r.generation,r.managerId,r.managerKey,r.managerWorkspace,r.projectId,r.workspace,r.id,r.key,r.name,r.pair])
const valid=n=>Number.isSafeInteger(n)&&n>0
const text=x=>typeof x==='string'&&x.trim()!==''&&!/[|\r\n]/.test(x)
const ids=e=>[e.proof,e.review?.reply,e.review?.approval,e.review?.delivery].filter(Boolean)

export function transitionIssue(previous,versions,version,status){
 if(!previous)return null
 if(previous.status==='已送达待复述'&&!['已通过','待补训','停用'].includes(status))return '已送达，须核对原复述，不得重发'
 if(previous.version!==version){
  if(['已送达待复述','待处理'].includes(previous.status)&&status!=='停用')return '先核实原回执，不得跨版重发'
  if(versions.has(version))return '旧版不能覆盖新版'
 }else if(previous.status==='已通过'&&!['停用','待补训'].includes(status))return '同版已经验收'
 return null
}

// 按原顺序核验，事件范围内的代次与身份必须一起成立。没有事件的全新未训行不产生资格。
export function inspectTrail(r,all=[r],w={}){
 if(!Array.isArray(r.history))return '缺少原始历史'
 let last=null,generation=0,time=-Infinity
 const used=new Set(),other=new Set(),versions=new Set()
 for(const x of all)if(x!==r)for(const e of x.history??[])for(const id of ids(e))other.add(id)
 for(const e of r.history){
  let a
  try{a=JSON.parse(e.scope)}catch{return '历史范围缺证'}
  if(!Array.isArray(a)||a.length!==10||!valid(a[0])||!a.slice(1,9).every(text)||
    e.actor!==a[1]||e.id!==a[6]||e.id!==r.id||e.workspace!==a[5]||!text(e.proof)||!text(e.version))return '历史身份范围不符'
  const gen=a[0],at=Date.parse(e.at)
  if(!text(e.at)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(e.at))return '事件时间缺证'
  if(gen<generation)return '历史事件退代'
  if(generation&&gen>generation+1)return '历史代次不连续'
  if(!Number.isFinite(at)||new Date(Date.parse(e.at.slice(0,10))).toJSON()?.slice(0,10)!==e.at.slice(0,10)||at<time)return '历史顺序待核'
  if(gen!==generation)versions.clear()
  const conflict=transitionIssue(gen===generation?last:null,versions,e.version,e.status)
  if(conflict)return conflict
  versions.add(e.version)
  if(gen===generation&&e.scope!==last.scope)return '同代身份或配对变化'
  if(last?.scope===e.scope&&last.status==='停用'&&e.status!=='恢复')return '停用后缺恢复'
  if(e.status==='恢复'&&!(last?.scope===e.scope&&last.status==='停用'))return '恢复来源待核'
  if(!['待核','已送达待复述','已通过','待处理','明确未送达','待补训','停用','恢复'].includes(e.status))return '未知历史状态'
  const review=e.review
  if(e.status==='已通过'||review){
   if(!review||!['已通过','待补训'].includes(e.status)||review.verdict!==(e.status==='已通过'?'通过':'未通过')||
     last?.status!=='已送达待复述'||last.scope!==e.scope||last.version!==e.version||
     last.proof!==review.delivery||e.proof!==review.approval||
     ![review.delivery,review.reply,e.proof].every(x=>text(x)&&/^[\w.-]{1,160}$/.test(x))||
     new Set([review.delivery,review.reply,e.proof]).size!==3)return '直属送达、复述或验收缺证'
   if(used.has(review.reply)||other.has(review.reply))return '复述凭据重复'
   used.add(review.reply)
  }
  const transition=last?.status==='待处理'&&last.scope===e.scope&&last.version===e.version&&last.proof===e.proof&&e.status==='已送达待复述'
  if(other.has(e.proof)||used.has(e.proof)&&!transition)return '历史凭据重复'
  used.add(e.proof)
  last=e;generation=gen;time=at
 }
 const current=r.generation
 if(!valid(current)||generation>current)return '当前代次缺证或退代'
 if(!r.retired&&last&&generation===current&&last.scope!==scope({...r,generation:current}))return '当前身份与历史不符'
 if(last&&!r.retired&&generation===current&&r.status!==(last.status==='恢复'?'待补训':last.status))return '当前状态与末次事件矛盾'
 if(r.status==='已通过'&&(last?.status!=='已通过'||last.version!==r.version||last.proof!==r.proof||current!==generation))return '当前验收与末次事件不符'
 const match=p=>p.id===r.id||p.key===r.key
 const previous=(w.original??[]).filter(match)
 if(previous.length){
  const old=previous[0]
  if(previous.length!==1||!Array.isArray(old.history)||json(old.history)!==json(r.history.slice(0,old.history.length)))return '历史与原表备份冲突'
 }
 const known=(w.members??[]).filter(match),removed=(w.stopped??[]).filter(match)
 if(known.length+removed.length>1)return '独立见证冲突'
 const p=known[0]??removed[0]
 if(p){
  if(!valid(p.generation))return '独立见证缺代次'
  if(current<p.generation)return '对照独立见证退代'
  if(removed.length&&r.active&&current<=p.generation)return '移出后缺少新代授权'
  if(current===p.generation&&['id','key','project','workspace','managerKey'].some(k=>!p[k]||p[k]!==r[k]))return '独立见证身份冲突'
  if(current>p.generation){
   const before=r.history.find(e=>JSON.parse(e.scope)[0]===p.generation)
   if(!before)return '独立见证至当前代缺连续依据'
   const fields=JSON.parse(before.scope)
   if(fields[6]!==p.id||fields[7]!==p.key||fields[5]!==p.workspace||fields[2]!==p.managerKey)return '原始身份与独立见证不符'
  }
 }
 return null
}

export const ready=r=>r.active&&r.verified&&r.status==='已通过'&&r.required===r.version&&!inspectTrail(r)&&r.history.some(e=>e.scope===scope(r)&&e.version===r.version&&e.status==='已通过'&&e.review?.approval===r.proof)
