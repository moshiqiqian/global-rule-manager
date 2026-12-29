import {isHostedCC,ccPath} from '../claude/cc-location.mjs';
import {get,idFor,fail,hash,json} from '../engine/core.mjs';

// 仅登记审核过的名称。扩充本地清单不能使任意路径成为远程读请求。
export const memoryNames=['MEMORY.md','sample-rule-index.md','sample-scan.md',
  'sample-edit.md','sample-policy-only.md','sample-temp.md','sample-mirror.md',
  'sample-approved.md'];
export const pluginNames=['sample-ai-feedback','sample-aicoder-global','sample-aicoder-project','sample-baseline-tools',
  'sample-duty-onboard','sample-front-codemap','sample-front-tech-plan','sample-java-codemap','sample-java-tech-plan',
  'sample-proposal-loop','sample-test-codemap','sample-test-plan','sample-test-report','sample-test-run','sample-release'];
export const memDir='.claude/projects/-home-demo/memory/';
export const fixedSources={G02:'.claude/CLAUDE.md',G04:'工作积累镜像/通用规则与资料索引.md',M01:memDir,F01:memDir+'feishu-conversation-rules.md'};
export const remoteSource=s=>s.locator?.startsWith('server:')===true;
export const serverKey=(ctx,config)=>hash(json([config,get(ctx,'global/memory-allowlist.json').claude]));
export function recentServerView(ctx,config,prefix=''){
  if(!config)return null;
  const view=get(ctx,prefix+'state/server.json',null);
  return view?.schema===1&&view.key===serverKey(ctx,config)?view:null;
}
export function serverConfig(ctx){
  if(ctx.server)return null;
  const c=get(ctx,'global/server.json',null);
  if(!c||c.enabled===false)return null;
  if(c.schema!==1||c.enabled!==true||c.alias!=='demo-server'||c.transport!=='ssh')fail('服务器登记不符合受控范围');
  if(c.plugin){
    const p=c.plugin;
    if(p.name!=='sample-aicoder'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(p.version)||typeof p.version!=='string'||
      ![p.installStamp,p.settingsStamp].every(v=>typeof v==='string'&&/^\d{1,20}(?:\/\d{1,20}){3}$/.test(v)))fail('插件登记格式不符合要求');
  }
  return c;
}
export function serverPlugins(config){
  if(!config?.plugin)return [];
  const owner='example-open/sample-aicoder',version=config.plugin.version;
  return pluginNames.map(name=>({id:'P-'+idFor([owner,version,name].join('/')).slice(0,14),name,owner,version,
    kind:'技能',scope:'claude',group:'plugins',parent:'S05',relation:'服务器 Claude 插件技能',
    locator:'server:.claude/plugins/cache/'+owner+'/'+version+'/skills/'+name+'/SKILL.md'}));
}
export function projectStatus(s,view){
  if(s.id==='S05'&&view?.pluginReady)return {...s,status:'group',relation:'已核验安装版本，按任务查阅'};
  if(!remoteSource(s))return s;
  const row=view?.sources?.[s.id];
  let status='offline';
  if(view?.connected&&row&&['ready','group','missing','blocked'].includes(row.status))
    status=row.status;
  // 普通区仅展示报价档案归属。是否确实完成核验由报价区自己的回执判断。
  if(s.session&&s.platform==='claude'&&s.scope==='quote'&&(!row||status==='ready'))status='restricted';
  return {...s,status};
}
export function serverTargets(config,bound=[]){
  const allow=new Map(Object.entries(fixedSources));
  for(const file of memoryNames)allow.set('M-'+idFor('claude'+file),memDir+file);
  for(const s of serverPlugins(config))allow.set(s.id,s.locator.slice(7));
  for(const b of bound.filter(isHostedCC)){
    const root=ccPath(b.key)+'/';
    for(const [suffix,file] of [['','RULES.md'],['-M','memory.md'],['-I','inbox.md']])allow.set('C-'+b.key+suffix,root+file);
  }
  return allow;
}
