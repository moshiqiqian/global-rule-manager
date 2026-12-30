import fs from 'node:fs';
import path from 'node:path';
import {strict as assert} from 'node:assert';
import {paths,skill,inside,readJSON} from '../../scripts/engine/core.mjs';
import {setup} from '../../scripts/setup.mjs';
import {init} from '../../scripts/init-session.mjs';

export function fixture(t,layout=false){
  const parent=fs.realpathSync(path.join(skill,'tests'));
  const home=fs.mkdtempSync(path.join(parent,'.sandbox-'));
  t.after(async()=>{
    const resolved=fs.realpathSync(home);
    assert(inside(parent,resolved)&&path.dirname(resolved)===parent&&/^\.sandbox-[\w-]+$/.test(path.basename(resolved)));
    await fs.promises.rm(resolved,{recursive:true,force:true,maxRetries:4});
  });
  const ctx=paths({center:layout?path.join(home,'desktop/注意事项/全局规则管理'):path.join(home,'center'),desktop:path.join(home,'desktop'),codex:path.join(home,'host'),project:path.join(home,'work'),native:path.join(home,'builtins'),self:false});
  const pathFor=(base,file)=>path.join(ctx[base],file);
  const put=(base,file,body)=>{
    const where=pathFor(base,file);assert(inside(home,where));
    fs.mkdirSync(path.dirname(where),{recursive:true});
    fs.writeFileSync(where,body,'utf8');return where;
  };
  const content=file=>fs.readFileSync(pathFor('center',file),'utf8');
  const read=file=>readJSON(pathFor('center',file));
  const file=put('codex','AGENTS.md','# 公共规则\n- 先说明具体事项\n');
  put('desktop','注意事项/通用/定时任务清单.md','# 定时任务清单\n');
  const generic=put('desktop','注意事项/通用/通用规则与资料索引.md','# 综合\n\n## 四、通用规则\n');
  const q=put('center','外置记忆/报价/报价规则.md','# 隔离规则\n- @rule language en\n');
  put('center','外置记忆/报价/报价注意事项.md','# 隔离来源\n');
  put('desktop','工作积累/skill/_管理/README.md','# 维护说明\n');
  const plugin=put('codex','plugins/cache/openai-primary-runtime/spreadsheets/26.1130.10127/skills/excel-live-control/SKILL.md','# 技能\n');
  put('codex','plugins/cache/openai-primary-runtime/spreadsheets/20.0.0/skills/excel-live-control/SKILL.md','- @rule ui allow\n');
  const cwd=path.join(ctx.project,'综合');
  fs.mkdirSync(cwd,{recursive:true});
  setup(ctx,null);
  const b=init(ctx,{session:'unit-session',cwd});
  const alter=(rel,text)=>put('center',b.folder+'/'+rel,text);
  const scanText=()=>fs.readdirSync(ctx.center,{recursive:true}).filter(file=>file.split(path.sep)[0]!=='外置记忆'&&/\.(md|json|html)$/.test(file)&&!/(?:RULES|memory|inbox)\.md$/.test(file)).map(content).join('\n');
  return {ctx,home,put,read,content,alter,file,q,plugin,generic,cwd,b,scanText,pathFor};
}
export function countReads(fn){
  const before=fs.readFileSync,reads=[];
  let result;
  try{fs.readFileSync=(file,...args)=>{reads.push(String(file));return before(file,...args);};result=fn();}
  finally{fs.readFileSync=before;}
  return {reads,result};
}
