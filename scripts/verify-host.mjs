// 显式验收时向本机 Codex 查询发现结果。只请求列表，不拉起对话或修改信任设置。
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {paths,skill,set,withLock} from './engine/core.mjs';
import {catalog,fileOf} from './catalog/catalog.mjs';
import {refresh} from './lineage.mjs';
export function queryHost(exe,ctx=paths()){
  return new Promise((resolve,reject)=>{
    const base=path.join(ctx.project,'综合'),cwds=[base,ctx.project];
    const child=spawn(exe,['app-server','--listen','stdio://'],{cwd:base,windowsHide:true,stdio:['pipe','pipe','ignore']});
    const lines=createInterface({input:child.stdout}),send=object=>child.stdin.write(JSON.stringify(object)+'\n');
    const result={};let done=false;
    function finish(error){
      if(done)return;done=true;clearTimeout(timer);
      child.stdin.end();
      const stop=setTimeout(()=>{if(child.exitCode===null)child.kill();},2000);stop.unref();
      if(error)reject(new Error('主机查询未完成'));else resolve(result);
    }
    const timer=setTimeout(()=>finish(true),15000);
    child.on('error',()=>finish(true));child.stdin.on('error',()=>finish(true));child.on('exit',()=>finish(true));
    lines.on('line',line=>{
      let x;try{x=JSON.parse(line);}catch{return;}
      if(![1,2,3].includes(x.id))return;
      if(x.error)return finish(true);
      if(x.id===1){
        send({method:'initialized'});
        send({id:2,method:'skills/list',params:{cwds,forceReload:true}});
        send({id:3,method:'hooks/list',params:{cwds}});
      }else if(x.id===2)result.skills=x.result?.data||[];
      else result.hooks=x.result?.data||[];
      if(result.hooks&&result.skills)finish(false);
    });
    send({id:1,method:'initialize',params:{clientInfo:{name:'local_rule_registry_check',title:'Skill registry check',version:'1.0.0'},capabilities:{experimentalApi:true}}});
  });
}
export async function checkHost(ctx,exe,record=false){
  const info=await queryHost(exe,ctx);
  const enabled=new Set(),inactive=new Set(),norm=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
  const skills=info.skills.map(item=>{
    for(const s of item.skills||[])if(s.path&&typeof s.enabled==='boolean')(s.enabled?enabled:inactive).add(norm(s.path));
    const found=(item.skills||[]).filter(s=>s.name==='global-rule-manager');
    return {project:path.basename(item.cwd),found:found.length,userEnabled:found.length===1&&found[0].scope==='user'&&found[0].enabled&&norm(found[0].path)===norm(path.join(skill,'SKILL.md')),errors:item.errors?.length||0};
  });
  const startup=info.hooks.map(item=>({project:path.basename(item.cwd),entries:(item.hooks||[]).filter(h=>h.eventName==='sessionStart'&&h.command?.includes('global-rule-manager')).map(h=>({enabled:h.enabled,source:h.source,trust:h.trustStatus}))}));
  const result={skills,startup,discovered:skills.length>0&&skills.every(x=>x.userEnabled)};
  if(record&&result.discovered){
    result.inventory=withLock(ctx,'maintenance',()=>{
      const known=catalog(ctx).plugins.filter(p=>p.kind==='技能'&&p.status!=='blocked');
      const ids=known.filter(p=>enabled.has(norm(fileOf(ctx,p)))).map(p=>p.id).sort();
      const disabled=known.filter(p=>!ids.includes(p.id)&&inactive.has(norm(fileOf(ctx,p)))).map(p=>p.id).sort();
      set(ctx,'plugins/observed.json',{schema:1,provider:'codex-cli',ids,disabled});
      const snapshot=refresh(ctx);
      return {matched:ids.length,disabled:disabled.length,available:snapshot.skills,cacheOnly:snapshot.cacheOnly};
    });
  }
  return result;
}
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
  const exe=process.env.GRM_CODEX_EXE;
  if(!exe||!path.isAbsolute(exe)||!/^codex(?:\.exe)?$/i.test(path.basename(exe))) {
    console.error('请先将 GRM_CODEX_EXE 指向本机已安装的 Codex 可执行文件。');process.exitCode=1;
  }else{
    try{
      const data=await checkHost(paths(),exe,process.argv.includes('--record'));
      console.log(JSON.stringify(data,null,2));if(!data.discovered)process.exitCode=1;
    }catch{console.error('本机 Codex 查询未完成，没有调整任何主机配置。');process.exitCode=1;}
  }
}
