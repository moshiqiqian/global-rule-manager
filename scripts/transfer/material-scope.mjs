import path from 'node:path'

// Lexical only. This module must run before layout resolution or probing a source.
// Never classify a routed subtree using just the suffix below the selected root.
export function protectedSource(name){
 const parts=name.normalize('NFKC').split(/[\\/]/).map(n=>n.replace(/[ .]+$/,''))
 return parts.some((n,i)=>/^(?:\.codex|\.ssh|orca|\.git|\.?opencode|\.?antigravity|platforms)$/i.test(n)||
  parts[i-1]==='自动任务'&&/^common$/i.test(n)||
  /^(?:对话完整记录|迁移备份)$/.test(parts[i-1])&&/^codex$/i.test(n))
}
export function materialSource(raw){
 if(typeof raw!=='string'||!raw||raw!==raw.trim()||raw.startsWith('-')||/^[/\\]{2}/.test(raw)||
   /^[a-z]:[^\\/]/i.test(raw)||raw.split(/[\\/]/).includes('..')||protectedSource(raw)||protectedSource(path.resolve(raw)))
  throw Error('拒绝宿主、凭据或私有运行目录。分域资料请在已核本端用 platform 命令')
 // Keep the original spelling for the existing absolute-path and link checks.
 return raw
}
export function sourceOptions(command,args){
 const paths='parent root center history output backup-output skill tasks external offline-codex'
 const spec={
  prepare:'output from include','local-backup':'',verify:'file include',paths:paths+' rollback apply expect',
  init:paths+' blank file map apply expect include plan associate',recover:paths+' file map apply expect include plan associate undo',
  'offline-revoke':'source target confirmed',handover:'file parent'
 }
 if(!Object.hasOwn(spec,command))return
 const options=Object.create(null),allowed=spec[command].split(' ').filter(Boolean)
 if(command==='verify'&&args.length===1&&!args[0].startsWith('-'))options.file=args[0]
 else for(let i=0;i<args.length;i++){
  const k=args[i].slice(2)
  if(!args[i].startsWith('--')||!allowed.includes(k)||Object.hasOwn(options,k))throw Error('未知或重复参数')
  if(['blank','rollback','apply','confirmed','offline-codex'].includes(k))options[k]=true
  else{
   if(!args[++i]||args[i].startsWith('--'))throw Error('参数缺少值')
   options[k]=args[i]
  }
 }
 if(options.rollback&&paths.split(' ').some(k=>options[k]))throw Error('回退不接受路径覆盖')
 if(!!options.apply!==!!options.expect)throw Error('应用须同时指定预演摘要')
 if(['verify','handover','recover'].includes(command)&&!options.file||
   options.blank&&options.file||options.include&&!options.file&&!options.from)throw Error('请指定唯一资料来源')
 for(const k of ['file','from','map','plan','associate'])if(options[k])materialSource(options[k])
 if(options.include)for(const pair of options.include.split('|')){
  const [area,root,...extra]=pair.split('=')
  if(!area||!root||extra.length||root.includes('\\')||root.split('/').some(x=>!x||x==='.'||x==='..'))
   throw Error('额外根应明确类别及相对目录')
  materialSource(path.join(options.from||options.file,root))
 }
 return options.file
}
