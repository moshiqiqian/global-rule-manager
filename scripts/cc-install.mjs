import {get,main,parse,paths,set,withLock,fail} from './engine/core.mjs';
import {requireManager,dailyPermit,hostThread,managerPolicy} from './catalog/access.mjs';
import {serverConfig} from './server/server-catalog.mjs';
import {ask} from './claude/cc-audit.mjs';
import {ccBundle} from './claude/cc-bundle.mjs';

// 在用户级安装中仅补充自己的入口。保留既有钩子与设置格式，配置原文不会经 SSH 返回。
export function installCCWorker({root,fs,path,uid,hash,randomUUID},files,plugin,verifyOnly=false){
  const check=x=>{if(!x)throw Error('CC deployment')};
  const st=p=>fs.lstatSync(p,{throwIfNoEntry:false});
  const safeDir=p=>{const s=st(p);check(s?.isDirectory()&&s.uid===uid&&fs.realpathSync.native(p)===p)};
  const dir=p=>{if(!verifyOnly&&!st(p))fs.mkdirSync(p,{mode:0o700});safeDir(p);return p};
  const read=p=>{
    const s=st(p);
    check(s?.isFile()&&s.uid===uid&&s.nlink===1&&s.size<1048576&&fs.realpathSync.native(p)===p);
    return fs.readFileSync(p,'utf8');
  };
  const stamp=p=>{const s=fs.lstatSync(p,{bigint:true});return [s.mtimeNs,s.ctimeNs,s.size,s.ino].join('/')};
  safeDir(root);
  const cfg=path.join(root,'.claude');safeDir(cfg);
  const settings=path.join(cfg,'settings.json'),before=st(settings)?stamp(settings):null,initial=before?read(settings):'{}';
  const parsed=JSON.parse(initial);
  check(!parsed.disableAllHooks);
  if(plugin){
    safeDir(path.join(cfg,'plugins'));
    check(st(settings)&&plugin.installStamp===stamp(path.join(cfg,'plugins/installed_plugins.json')));
  }
  const home=dir(path.join(dir(path.join(cfg,'skills')),'global-rule-manager'));
  dir(path.join(home,'lib'));
  const record=path.join(home,'installed.json');
  const old=st(record)?JSON.parse(read(record)):{};
  const digests={};
  for(const [file,text] of Object.entries(files)){
    check(/^(?:SKILL\.md|(?:lib\/)?[a-z-]+\.mjs)$/.test(file));
    const dst=path.join(home,file);
    digests[file]=hash(text);
    if(!st(dst)){check(!verifyOnly);continue;}
    const existing=hash(read(dst));
    check(existing===digests[file]||!verifyOnly&&old[file]===existing);
  }
  const hook={matcher:'startup|resume|clear|compact',hooks:[{type:'command',command:'/usr/bin/node "$HOME/.claude/skills/global-rule-manager/session-memory.mjs" --hook',timeout:4}]};
  const rows=parsed.hooks?.SessionStart??[];
  check(Array.isArray(rows));
  const current=rows.filter(x=>x.hooks?.some(h=>h.command?.includes('/global-rule-manager/session-memory.mjs')));
  check(current.length===0||current.length===1&&JSON.stringify(current[0])===JSON.stringify(hook));
  const configKey='settingsDigest';
  // 只忽略 JSON 字符串外的排版空白，保留键顺序、重复键、转义与字符串内空白。
  const layout=text=>{
    JSON.parse(text);
    return hash(text.replace(/"(?:[^"\\]|\\.)*"|[ \t\r\n]+/g,s=>s[0]==='"'?s:''));
  };
  if(plugin&&plugin.settingsStamp!==before){
    check(current.length===1);
    if(old[configKey]!==hash(initial)&&old.settingsLayoutDigest!==layout(initial)){
      // 旧版仅记录原文摘要。人工安装时只接受与旧摘要一致的备份作对照。
      check(!verifyOnly&&!old.settingsLayoutDigest);
      const backup=read(settings+'.bak');
      check(hash(backup)===old[configKey]&&layout(backup)===layout(initial));
    }
  }
  if(verifyOnly){
    check(plugin&&current.length===1&&before===stamp(settings)&&read(settings)===initial);
    check(plugin.installStamp===stamp(path.join(cfg,'plugins/installed_plugins.json')));
    return {settingsStamp:before};
  }
  let next=initial;
  if(!current.length){
    if(parsed.hooks?.SessionStart){
      const re=/"SessionStart"\s*:\s*\[/g;
      check((initial.match(re)||[]).length===1);
      next=initial.replace(re,match=>match+'\n      '+JSON.stringify(hook)+(rows.length?',':''));
    }
    (parsed.hooks??={}).SessionStart=[hook,...rows];
    if(next===initial)next=JSON.stringify(parsed,null,2)+'\n';
    check(JSON.stringify(JSON.parse(next))===JSON.stringify(parsed));
  }
  const backups=dir(path.join(cfg,'rule-center-backups'));
  let saved;
  function write(p,data,prior=st(p)?read(p):null){
    if(prior===data)return;
    if(!saved)saved=fs.mkdtempSync(path.join(backups,'install-'));
    if(prior!==null)fs.writeFileSync(path.join(saved,path.basename(p)),prior,{mode:0o600,flag:'wx'});
    const tmp=p+'.'+randomUUID()+'.tmp';
    fs.writeFileSync(tmp,data,{mode:0o600,flag:'wx'});
    try{
      check(prior===null?!st(p):read(p)===prior);
      fs.renameSync(tmp,p);check(read(p)===data);
    }finally{if(st(tmp))fs.unlinkSync(tmp)}
  }
  check(before===null?!st(settings):before===stamp(settings)&&read(settings)===initial);
  for(const [name,text] of Object.entries(files))write(path.join(home,name),text);
  write(record,JSON.stringify({...digests,[configKey]:hash(next),settingsLayoutDigest:layout(next)})+'\n');
  if(next!==initial)write(settings,next,st(settings)?initial:null);
  check(read(settings)===next&&Object.keys(files).every(k=>hash(read(path.join(home,k)))===digests[k]));
  return {count:Object.keys(files).length,added:!current.length,previous:rows.length,settingsStamp:stamp(settings)};
}
// 上轮插件核验受阻才检查排版变更。远端只返回文件戳，日常任务没有安装权限。
export function recheckLayout(ctx,permit){
  if(permit!==dailyPermit||hostThread(ctx))requireManager(ctx);
  if(!managerPolicy(ctx)?.daily)return;
  const prev=get(ctx,'state/server.json',null);
  if(!prev?.connected||prev.pluginReady!==false)return;
  return withLock(ctx,'maintenance',()=>{
    const cfg=serverConfig(ctx);
    if(!cfg?.plugin)return;
    const result=ask(ctx,installCCWorker.toString()+'\nconsole.log(JSON.stringify(installCCWorker({root,fs,path,uid,hash,randomUUID},'+JSON.stringify(ccBundle())+','+JSON.stringify(cfg.plugin)+',true)));');
    if(!/^\d{1,20}(?:\/\d{1,20}){3}$/.test(result?.settingsStamp))fail('配置核验回执异常');
    if(cfg.plugin.settingsStamp!==result.settingsStamp){
      cfg.plugin.settingsStamp=result.settingsStamp;
      set(ctx,'global/server.json',cfg);
    }
  });
}
export function install(ctx){
  requireManager(ctx);
  return withLock(ctx,'maintenance',()=>{
    const cfg=serverConfig(ctx),files=ccBundle();
    if(!cfg)fail('未登记 CC 服务器');
    const result=ask(ctx,installCCWorker.toString()+'\nconsole.log(JSON.stringify(installCCWorker({root,fs,path,uid,hash,randomUUID},'+JSON.stringify(files)+','+JSON.stringify(cfg.plugin||null)+')));');
    if(result?.count!==Object.keys(files).length||typeof result.added!=='boolean'||!Number.isSafeInteger(result.previous)||
      !/^\d{1,20}(?:\/\d{1,20}){3}$/.test(result.settingsStamp))fail('CC 安装回执异常');
    if(cfg.plugin&&cfg.plugin.settingsStamp!==result.settingsStamp){
      cfg.plugin.settingsStamp=result.settingsStamp;
      set(ctx,'global/server.json',cfg);
    }
    return {files:result.count,existingHooks:result.previous,added:result.added};
  });
}
main(import.meta.url,()=>{
  if(!parse(undefined,['install']).install)fail('请用 --install 安装已获授权的 CC 入口');
  return install(paths());
});
