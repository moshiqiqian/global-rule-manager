import {get,fail} from '../engine/core.mjs';
import {serverPlugins} from '../server/server-catalog.mjs';

// 展示工具用途与原文位置，不复制业务目录或隐私内容。技能实际权限仍由各自宿主决定。
const purposes={
  'sample-policy':'公司制度与资料查询','sample-timesheet':'研发工时','excel-live-control':'已打开的 Excel 工作簿',
  spreadsheets:'电子表格',documents:'Word 文档',presentations:'演示文稿',pdf:'PDF 文件',
  'global-rule-manager':'规则、冲突、经验与记忆','openai-docs':'OpenAI 产品文档','skill-creator':'创建或更新技能',
  'skill-installer':'安装技能','plugin-management':'检查插件','imagegen':'图片','generate-audio':'音频',
  'video-understanding':'视频内容','visualize':'可视化','write-page':'编写页面','page-comments':'页面评论',
  'organize-space':'整理空间','maintain-space':'维护空间','template-creator':'创建模板','sites':'生成站点',
  'sites-remix':'修改站点','sample-test-plan':'测试方案','sample-test-run':'测试执行','sample-test-report':'测试报告',
  'sample-front-tech-plan':'前端技术方案','sample-java-tech-plan':'Java 技术方案','sample-aicoder-project':'项目文档与结构'
};
const tasks={
  '公司制度':['sample-policy'],'研发工时':['sample-timesheet'],'表格':['spreadsheets','excel-live-control'],
  '早报':['global-rule-manager'],
  '文档':['documents','pdf'],'演示':['presentations'],'规则':['global-rule-manager'],'定时任务':['global-rule-manager'],'报价':['global-rule-manager'],
  '插件':['plugin-management','global-rule-manager'],'测试':['sample-test-plan','sample-test-run','sample-test-report'],
  '开发':['sample-aicoder-project','sample-front-tech-plan','sample-java-tech-plan']
};
export function toolMap(ctx,b,config,view,task){
  if(task!==undefined&&!Object.hasOwn(tasks,task))fail('请使用已登记的任务类别');
  const items=b.platform==='codex'?get(ctx,'global/skills.json',[]).filter(p=>!p.quote||b.scope==='quote')
    :serverPlugins(config).filter(p=>view?.connected&&view.pluginReady&&view.sources?.[p.id]?.status==='ready');
  const skills=items.map(({id,name})=>({id,name,purpose:Object.hasOwn(purposes,name)?purposes[name]:'查阅对应技能说明'}));
  const location=b.platform==='codex'?'G03':'G04';
  return {location,sections:['一、我是谁','二、资料在哪','三、在用的插件、技能、工具','四、通用规矩','五、飞书对话','六、更新记录'],
    catalogSource:b.platform==='codex'?'本机已登记技能':'服务器上次核验的插件技能',
    skills,tasks:Object.keys(tasks).filter(key=>key==='早报'?b.platform==='codex':key==='报价'||key==='定时任务'||skills.some(p=>tasks[key].includes(p.name))),
    ...(task==='早报'&&b.platform==='codex'?{briefing:{
      template:'skill:references/briefing/每日工作早报.md',guide:'skill:references/briefing/核对口径.md',
      collect:'skill:scripts/briefing/collect.mjs',authorizesAction:false
    }}:{}),
    scheduleReference:'用 --task 定时任务 查阅《定时任务清单》。清单只记录安排，不能据此新建、修改或执行任务。',
    quoteReference:'所有对话均可按需查阅《报价规则》和《报价注意事项》，由报价对话维护。用 --task 报价 定位原件。',
    suggested:task?skills.filter(p=>tasks[task].includes(p.name)):[]};
}
