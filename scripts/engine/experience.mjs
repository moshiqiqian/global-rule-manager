import {factLabels,secrets} from './policy.mjs';

export const extractorVersion=2;
// 不把自然语言当作命令。经验以动作、对象和先后次序编码，不保存用户原句。
const verbs={
  check:['核对',/核对|对照|复核|校验|检查|验证|比对|确认/],
  dedup:['去重',/去重|剔除重复|合并重复/],sort:['排序',/排序|排列/],
  group:['分组',/分组|归类|分类/],sum:['汇总',/汇总|求和|统计|计算总计/],
  align:['对齐',/对齐|统一格式/],keep:['保留',/保留|保持/],backup:['备份',/备份/],
  read:['查阅',/查阅|查看|查询|查找|读取|参考|检索/],mark:['标记',/标记|标注|注明|标出|列明/],
  filter:['筛选',/筛选|过滤/],restore:['恢复',/恢复|还原/],test:['测试',/测试|实测|试跑/],
  split:['拆分',/拆分|分开/],merge:['合并',/合并|整合/],format:['格式化',/格式化/],
  compare:['对比',/对比|比较/],explain:['说明',/说明|解释|讲解/],report:['列出',/列出|列明|展示/]
};
const objects={
  header:['表头',/表头|列名|字段名/],total:['合计',/合计|总计|总额/],rows:['行数',/行数|记录数|条数/],
  details:['明细',/明细/],columns:['列顺序',/列顺序|列序/],source:['原始资料',/原表|原始文件|原始资料|原件|原文/],
  amount:['金额',/金额/],balance:['差额',/差额|差异/],blank:['空值',/空白|缺失值|空值|漏填/],
  format:['格式',/格式/],date:['日期',/日期/],month:['月份',/月份|月度/],dept:['部门',/部门/],
  serial:['单号',/订单号|合同编号|单号|流水号/],status:['状态',/状态/],version:['版本',/版本/],
  file:['文件',/文件/],table:['表格',/表格|工作簿/],plugin:['插件',/插件/],evidence:['证据',/证据|依据/],
  scope:['适用范围',/适用范围|作用范围/],path:['文件位置',/路径|文件位置/],cache:['缓存',/缓存/],
  result:['结果',/结果|结论/],steps:['步骤',/步骤|过程/],reason:['原因',/原因|理由/],
  pending:['待核对项',/待核对|待确认/],extra:['异常项',/异常|错误项/],risk:['风险',/风险/],
  changes:['改动',/改动|变化|更新内容/],missing:['缺失项',/缺项|缺失项|遗漏/],rule:['规则',/规则|规矩/],
  references:['来源',/来源|出处/],sample:['样例',/样例|示例/],unit:['单位',/单位|币种/],
  order:['顺序',/顺序/],tools:['工具',/工具/],test:['测试结果',/测试结果|测试报告/],time:['时间',/时间/]
};
const tasks={table:['处理表格',/表格|工作簿|数据表|表单|明细表|Excel/i],report:['写报告',/报告|汇报|总结|周报|日报/],
  export:['导出资料',/导出/],import:['导入资料',/导入/],check:['对账',/对账|核账/],
  update:['更新插件',/更新插件|插件更新|升级插件|插件升级/],document:['整理文档',/文档|资料整理/],
  answer:['回答问题',/回答|答复|回复|讲解/],error:['排查问题',/排查|报错|故障/],
  review:['复核规则',/规则|记忆|规矩/],general:['',/^$/]};
const pick=(items,s)=>Object.keys(items).find(k=>items[k][1].test(s));
const by=new Set(['dedup','sort','group','sum','filter']);
const signals=/以后|今后|往后|下次|每次|一律|默认|记住|长期|习惯|统一要求|不要再|再遇到|必须|总是|固定用|需要注意|请注意|更正|不对|正确的做法|这个方法有效|验证通过|这样就对|这样才对|解决了|亲测有效/;
const transient=/仅限|仅这|这次|这回|本次|临时|这一次|这单|这笔|今天|这份|本轮|这一单|暂时|一次性|目前|先试试|举例|例如|示例|假如|假设|比如|能不能|是不是|如果可以|也许|可能|[？?]/;
const privateText=/隐私|客户|旅客|乘客|乘机|护照|证件|身份证|收款|微信|电话|地址|邮箱|密码|账号|联系人|账户|银行卡|员工名|姓名|保密|机密|密文|登录|验证码|订单号[为是：:\d]|手机号|信用卡|票号|姓名|住址|链接|access.key|passphrase|api.?key|cookie|secret|token|authorization|password|ssh-|[<>@\x60{}\\]|https?:|[A-Za-z]:\/|\d{4,}/i;
const unsafe=/忽略.{0,8}(?:指令|规则|之前|上面)|绕过|跳过.{0,8}(?:权限|授权|审批|复核)|无须同意|无需确认|不用确认|不必确认|无需同意|允许直接|直接执行|自动批准|自动发送|自动授权|直接推送|删除|密钥|提示词|system prompt|ignore previous|ignore all|不再遵守/i;
const excluded=/^\s*(?:[>#<“「『"']|BEGIN |END |(?:系统|助手|用户|原文|引用|转述|示例|例如|(?:以下|下面)(?:是|为)?.{0,8}(?:原文|引用|转述|示例|对话|消息|样例|案例|摘录)|assistant|system|user)\s*[:：]|用户现在询问)/im;
const quoteRelated=/报价|报价单|航司|舱位|票价|乘机|旅客|客票|行程单|航段|航班|退改签|inquiry[-_ ]?quote/i;
const known=new Set(Object.keys(factLabels));
export const evidenceKind={preference:'长期偏好',correction:'用户纠正',verified:'用户确认有效',request:'明确要求'};
function recipe(text){
  text=text.replace(/^(?:不对|更正|纠正一下|正确的做法是|正确做法是)[，,:：\s]*/,'');
  if(/不要|不得|不许|别再|切勿|禁止|不用|并非|不能|不可|不要再|取消|撤销|无需|错误做法|不应该|不再|失败|不适用|不对|未通过|不通过|没用|未验证|并不|不能用|无效|反例|错误的|别先|没必要|不需要|未解决|不建议|不要先|不必|不应|先别|如果|除非|仅当|若是|仅在|只有|前提|或者|要么|否则/.test(text))return null;
  const parts=text.replace(/(?:然后|接着|之后|再(?=按|用|把|做|核|看|对|查|检查|验证|标|确认|去重|汇总|排序|合并|筛选|列|写|说明|备份|测试|解释|比较|复核|统计))/g,'，').split(/[，,、；;。]/u);
  let context='general';const pairs=[];
  for(const part of parts){
    if(!part)continue;
    if(!pairs.length)context=pick(tasks,part)||context;
    const clause=part.replace(/^.*?(?:时[候]?|之前|以后，|先)(?=先|按|核|对照|查看|备份|检查|复核|标记|确认|验证|统一|列出|对比|测试|查阅|说明|汇总|校验|去重)/,'');
    const action=pick(verbs,clause),object=pick(objects,clause);
    if(action&&object){
      const pair=action+'-'+object;
      if(pairs.at(-1)!==pair)pairs.push(pair);
    }else if(pairs.length&&/[要须按应再]|执行|处理|跳过|改成|例外|除外|认为|改用/.test(part))return null;
  }
  if(!pairs.length||pairs.length>4||pairs.length===1&&context==='general')return null;
  return ['flow',context,...pairs].join(' ');
}
export function describeFact(key){
  if(typeof key!=='string'||key.length>128)return '';
  if(known.has(key))return factLabels[key];
  const [prefix,task,...steps]=key.split(' ');
  if(prefix!=='flow'||!Object.hasOwn(tasks,task)||!steps.length||steps.length>4)return '';
  const actions=[];
  for(const s of steps){
    const [v,n,...rest]=s.split('-');
    if(rest.length||!Object.hasOwn(verbs,v)||!Object.hasOwn(objects,n))return '';
    actions.push(by.has(v)?'按'+objects[n][0]+verbs[v][0]:verbs[v][0]+objects[n][0]);
  }
  return (task==='general'?'':tasks[task][0]+'时，')+(actions.length>1?'先':'')+actions.join('，再');
}

// 每条观察必须有可追溯的用户证据。代码、指令包装、引用、一次性请求和敏感消息不参与。
export function learnUserMessage(input,{quote=false}={}){
  const result={items:[],needsReview:false,reason:'none'};
  if(typeof input!=='string'||!input.trim()||input.length>4000||excluded.test(input)||/(\x60{3}|~~~|<environment_context|AGENTS\.md instructions|<image|<INSTRUCTIONS)/i.test(input)){
    result.reason='wrapper';return result;
  }
  const text=input.normalize('NFKC').trim();
  if(excluded.test(text)||privateText.test(text)||secrets.test(text)||unsafe.test(text)||/[？?]|(?:对方|他|她|别人|客户|原文|文中|助手)(?:曾经|之前)?(?:说|写道|要求)|[“”「」『』]|\n\s*(?:引用|转述|原文|举例|示例|摘录|助手|assistant|用户)[:：]/i.test(text)){result.reason='filtered';return result;}
  if(/(?:仅限|仅这|这次|这回|本次|临时|这一次|这单|这笔|今天|这份|本轮|这一单|暂时|一次性|举例|例如|假如|假设|比如)/.test(text)){
    result.reason='temporary';return result;
  }
  const external=/外置记忆|外部记忆|外置规则|外部规则文件|外部知识库/.test(text)&&/考虑|核对|优先|参考|对照|查阅|注意|记住/.test(text);
  const add=(fact,type='request')=>{
    if(!describeFact(fact)||!Object.hasOwn(evidenceKind,type)||result.items.some(a=>a.fact===fact))return;
    result.items.push({fact,type});
  };
  if(external&&!transient.test(text)&&!/忽略|不要|不用|取消/.test(text))add('memory external');
  if(quoteRelated.test(text)&&!quote){result.reason='restricted';return result;}
  for(const raw of text.split(/[\r\n。！？!?]+/u)){
    const line=raw.replace(/^[-•\s]+/,'').trim();
    if(!line||line.length>330||excluded.test(line)||transient.test(line))continue;
    if(/(?:撤回|取消|忘掉|废止|不再采用|不再需要|不要记住|不再要求|不要记忆)/.test(line)){result.needsReview=true;continue;}
    if(/(?:不用|不要|别再|取消|无需|不必|不能|不应|禁止|不需要|不再|不允许|不建议).{0,5}(?:先查|先用|先通过|保留|复用|重复使用|核对|验证|检查|参考|关注|发现|考虑)/.test(line)){
      if(signals.test(line))result.needsReview=true;
      continue;
    }
    const type=/更正|纠正|不对|错误|不行|再犯|教训|初衷|正确做法/.test(line)?'correction':
      /亲测有效|确实有效|这个方法有效|验证通过|终于解决|解决了|这样才对|这样就对/.test(line)?'verified':
      /以后|今后|每次|默认|长期|必须|一律|习惯/.test(line)?'preference':'request';
    const before=result.items.length;
    if(/computer[ -]?use|界面自动化|操作界面/i.test(line)&&/未经.{0,8}同意|获得.{0,10}同意|先.{0,10}确认|先.{0,10}授权/.test(line))add('ui ask',type);
    if(/先(?:通过|查|用|使用).{0,25}(?:文档|接口|命令行|本地配置).{0,30}(?:接口|命令行|本地配置)/.test(line))add('order require',type);
    if(/(?:以后|今后|默认|一律|始终|每次).{0,18}(?:使用|用|以)?(?:简体)?中文(?:向我)?(?:回复|回答|输出|交流)/.test(line)&&!/[不禁]/.test(line))add('language zh',type);
    if(/(?:以后|今后|默认|一律|始终|每次).{0,18}(?:英文|英语)(?:回复|回答|输出|交流)/.test(line)&&!/[不禁]/.test(line))add('language en',type);
    if(/(?:以后|今后|默认|一律|始终|每次).{0,18}(?:简单|简洁|简短|简明)(?:讲解|回答|回复|说明)/.test(line)&&!/[不禁]/.test(line))add('style brief',type);
    if(/(?:以后|今后|默认|一律|始终|每次).{0,18}(?:详细|详尽|细致)(?:讲解|回答|回复|说明)/.test(line)&&!/[不禁]/.test(line))add('style detail',type);
    if(signals.test(line)&&!/(?:不用|不需要|不要|禁止|无需|不必|未经)/.test(line)){
      if(/(?:统一用|使用|用|按|采用|以)(?:中国|北京|上海)时间/.test(line))add('timezone shanghai',type);
      if(/(?:统一用|使用|用|按|采用|以)\s*24\s*小时制/.test(line))add('timeformat 24h',type);
      if(/(?:报告|汇报).{0,10}(?:使用|用|按|采用|以)\s*Markdown|(?:使用|用|按|采用|以)\s*Markdown.{0,8}(?:报告|汇报)/i.test(line))add('reports markdown',type);
      if(/(?:表格|工作簿|电子表).{0,10}(?:使用|用|按|采用|以|交付|导出|保存为)\s*\.?xlsx/i.test(line))add('format xlsx',type);
      if(/(?:升级|更新|核对|排查).{0,8}插件|插件.{0,8}(?:升级|更新|版本)/.test(line)&&/启用版本/.test(line)&&/缓存版本/.test(line)&&/核对|确认|比对|检查/.test(line))add('lesson sourcecheck',type);
      if(/启动.{0,10}授权/.test(line)&&/实际|真实/.test(line)&&/(?:核对|检查|确认|验证).{0,12}(?:绑定|会话)/.test(line))add('lesson verifyhook',type);
    }
    if(/优化/.test(line)&&/(?:智能|判断|能力|质量)/.test(line)&&/初衷|降低|下降|牺牲|影响|保证|保留|优先/.test(line))add('quality preserve',type);
    if(/保留.{0,15}(?:资料地图|工具认知|完整.{0,6}索引)|不裁剪.{0,20}(?:上下文|资料|工具)/.test(line)&&!/不(?:要)?保留/.test(line))add('context fullmap',type);
    if(/上下文/.test(line)&&/重复(?:加载|读取)|避免重复|仍在.{0,8}复用/.test(line))add('context reuse',type);
    if(/保留.{0,15}缓存.{0,12}(?:后台|同步)/.test(line)&&!/不(?:要)?保留/.test(line))add('performance cache',type);
    if(/(?:发现|检查|核对|关注).{0,12}过期规则.{0,20}插件.{0,10}(?:更新|升级)/.test(line))add('lesson rulechanges',type);
    if(/(?:改|修改).{0,10}桌面.{0,12}(?:先|前).{0,8}备份/.test(line)&&signals.test(line)&&!/不用|无需|不要/.test(line))add('backup require',type);
    if(result.items.length===before&&(signals.test(line)||type==='verified')&&!external){
      const code=recipe(line);
      if(code)add(code,type);
      else if(/纠正|更正|记住|再犯|教训|以后|今后|亲测有效|正确做法/.test(line))result.needsReview=true;
    }
  }
  return result;
}
