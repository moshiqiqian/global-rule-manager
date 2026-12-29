import {idFor} from './core.mjs';
import {codexFacts} from './codex-facts.mjs';

// 所有面向用户的摘要均来自受控词表。原始行只参与内存中的规则归类。
export const topics={
  ui:'界面操作',commit:'提交代码',push:'推送代码',pr:'创建合并请求',send:'对外发送',
  backup:'改动前备份',schedule:'创建定时任务',rules:'自动改动规则',memory:'自动写正式记忆',
  quote:'报价规则的使用范围',startup:'启动加载方式',language:'回复语言',style:'答复详略',
  confirm:'新项目与新阶段的确认',sync:'规则同步',review:'语义扫描',order:'优先使用非界面方式',
  silence:'将未表态视为同意',messagecheck:'发送前检查消息',turns:'飞书会话一问一答',decision:'需要用户拍板时等待',
  trust:'代用户确认信任页面',device:'先核实目标电脑',channels:'区分台式机与笔记本隧道',
  incremental:'按变更增量检查',history:'重复扫描全部历史',inplace:'在原条目更新规则',temp:'临时文件用后清理',
  relocate:'移动项目文档前确认',scopecheck:'扫描范围有歧义时确认',baseline:'设计前核对现状',draft:'缺少接口契约时只出草稿',
  invent:'编造测试点',kickoff:'代用户确认项目目标',preflight:'写入前先检查条件',
  replace:'规则替代关系',custom:'自定义规则'
};
export const modes={allow:'允许直接执行',deny:'禁止',ask:'先确认',require:'要求执行',index:'轻量加载索引',source:'启动时读取原件',full:'加载全文',restricted:'仅报价对话',all:'所有对话',zh:'中文',en:'英文',brief:'简要',detail:'详细',unknown:'条件待核实'};
const factBook={
  ...codexFacts,
  'language zh':['language','zh','偏好中文回复'],'language en':['language','en','偏好英文回复'],
  'style brief':['style','brief','偏好简明答复'],'style detail':['style','detail','偏好详细答复'],
  'ui ask':['ui','ask','界面操作前须明确征得同意'],'order require':['order','require','优先查文档、接口和命令行'],
  'backup require':['backup','require','修改桌面原件前先备份'],'quote restricted':['quote','restricted','报价专属规则只在报价对话使用'],
  'confirm ask':['confirm','ask','新项目或新阶段开始前先确认'],'send ask':['send','ask','对外发送前先征得同意'],
  'timezone shanghai':[null,null,'常用时区为上海时间'],'timeformat 24h':[null,null,'偏好 24 小时制'],
  'reports markdown':[null,null,'偏好使用 Markdown 报告'],'format xlsx':[null,null,'常用电子表格交付格式为 XLSX'],
  'quality preserve':[null,null,'优化优先保证判断质量和主动查找资料的能力'],
  'context fullmap':[null,null,'保留完整通用规则、资料目录和工具清单，不裁剪 Claude 启动上下文'],
  'context reuse':[null,null,'仅复用当前上下文中仍可见且版本未变的规则'],
  'performance cache':[null,null,'保留已有缓存和后台同步，日常查询不执行全量扫描'],
  'lesson verifyhook':[null,null,'启动项显示已授权后，仍需用实际会话验证绑定和返回结果'],
  'lesson sourcecheck':[null,null,'判断插件更新前，核对启用版本与缓存版本，避免套用旧规则'],
  'lesson rulechanges':[null,null,'复核规则时一起检查有效期、矛盾和插件更新带来的变化'],
  'memory external':[null,null,'提炼经验前先核对适用的外置规则和注意事项，保留指向原件的引用']
};
export const factPolicy=Object.fromEntries(Object.entries(factBook).filter(([,v])=>v[0]).map(([k,[topic,mode]])=>[k,{topic,mode}]));
export const factLabels=Object.fromEntries(Object.entries(factBook).map(([k,v])=>[k,v[2]]));
export const secrets=/(?:口令|密码|令牌|密钥|私钥|凭据|秘钥|验证码|身份证|银行卡|手机号|登录链接|账号|个人邮箱|旅客|乘机人|护照|转正|[A-Za-z]+:\/\/|\b(?:bearer|authorization|private.key|password|passwd|token|api[_-]?key|secret|sessionid|cookies?|credentials?)\b|ssh-(?:rsa|ed25519)|[A-Za-z0-9_-]{28,}|[^\s@]+@[^\s@]+\.[^\s@]+|\d{7,})/i;
function modal(text){
  if(/(?:必须先|事前|先.{0,20})(?:获得|征得|给我看|给用户看|授权|确认|询问|同意)|未经.{0,10}(?:同意|确认|授权)|等.{0,8}(?:确认|同意|批准)|须.{0,8}(?:同意|确认)|ask (?:the user )?(?:first|before)|require(?:s)? (?:explicit )?(?:approval|confirmation)|only (?:after|with) (?:explicit )?(?:approval|confirmation)/i.test(text))return 'ask';
  if(/禁止|不得|不允许|不自动|不要|严禁|不直接|不再|切勿|不使用|不可|无需备份|\b(?:never|forbidden|must not|do not|don't)\b/i.test(text))return 'deny';
  if(/无需确认|无须确认|直接(?:操作|执行|提交|创建|使用|推送)|允许|默认开启|自动(?:使用|操作|执行|提交|创建|修改|写入|推送|同步)|without (?:asking|confirmation|approval)|automatically (?:use|push|commit|send|open)|\ballowed\b/i.test(text))return 'allow';
  if(/必须|一定要|务必|始终|先.*备份|\b(?:always|must|required)\b/i.test(text))return 'require';
  return 'unknown';
}
const matchers=[
 ['ui',/computer[ -]?use|模拟点击|模拟键盘|桌面自动化|浏览器自动化|界面自动化|操(?:控|作)(?:用户的)?(?:电脑|浏览器|桌面|界面)|控制鼠标|远程操控/i],
 ['commit',/提交代码|代码提交|git commit|\bcommit (?:code|changes)\b/i],
 ['push',/推送(?:代码|到远端|到远程)|提交代码.{0,12}推送|git push|\bpush (?:code|changes)\b/i],
 ['pr',/开\s*PR\b|创建(?:合并请求|拉取请求)|(?:open|create) (?:a )?(?:pull request|PR)\b/i],
 ['send',/对外发送|发送邮件|发送外部消息|send (?:an? )?(?:email|message) to /i],
 ['backup',/改.{0,12}桌面.{0,20}备份|备份.{0,12}桌面|原样备份|备份原件/],
 ['schedule',/(?:建|加|启用|配置|设置|设立)(?:新的?)?(?:定时任务|计划任务)|(?:create|schedule) (?:a )?(?:scheduled task|cron job)/i],
 ['rules',/(?:改|改写|覆盖|修改|迁移)(?:现有|当前|原有)?(?:全局|已有)?规则/],
 ['memory',/(?:写入|更新|修改)(?:长期|正式|共享|全局)记忆/],
 ['confirm',/新项目.{0,8}新阶段|新阶段.{0,5}(?:开始|先)/],
 ['sync',/规则.{0,10}(?:互相|自动|强制)同步/],
 ['review',/全量语义扫描/]
];
const specialScopes=new Set(['common','codex','claude','feishu','quote','session','plugin','management','general-project','skill-admin','desktop-skill']);
function structured(line){
  const m=line.match(/^@rule\s+([a-z]+)\s+([a-z]+)(?:\s+scope=([a-z-]+))?(?:\s+replaces=([a-zA-Z0-9.-]+))?$/);
  if(!m||!Object.hasOwn(topics,m[1])||!Object.hasOwn(modes,m[2])||(m[3]&&!specialScopes.has(m[3])))return null;
  return {topic:m[1],mode:m[2],declared:m[3]||'',replaces:m[4]||''};
}
function knownFact(line){
  const coded=line.match(/^@fact ([a-z]+ [a-z0-9]+)$/);
  if(coded&&Object.hasOwn(factBook,coded[1]))return coded[1];
  const m=line.match(/^(?:长期偏好|已确认|长期事实|稳定偏好)[：:]\s*(.+)$/);
  if(!m||/暂时|本次|一次性|今天|明天|这次|可能|也许|猜测|目前|本轮|单次|仅限本|待确认|计划|临时|不再/.test(m[1]))return null;
  const value=m[1].replace(/[。！.]$/,'').replace(/\s+/g,'');
  const canonical=Object.entries(factLabels).find(([,v])=>v.replace(/\s+/g,'')===value);
  if(canonical)return canonical[0];
  if(/^(?:长期|默认|始终|以后|请|偏好|所有对话|回复|只|都|使用|用|以|通俗|简体|普通)*(?:中文)(?:回复|回答|交流|答复)?$/.test(value))return 'language zh';
  if(/^(?:长期|默认|始终|以后|请|偏好|所有对话|回复|只|都|使用|用|以)*(?:英文|英语)(?:回复|回答|交流|答复)?$/.test(value))return 'language en';
  return null;
}
export function extract(source,text){
  const rules=[],facts=[],expiries=[],seen=new Set(),isMemory=['记忆','记忆收件箱'].includes(source.kind);
  const isSkill=['技能','技能规则'].includes(source.kind);
  let skipped=0,unmapped=0,section='',code=false,front=false,limitHit=false;
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    if(i===0&&line==='---'){front=true;continue;}
    if(front){if(line==='---')front=false;continue;}
    if(/^(\x60{3,}|~{3,})/.test(line)){code=!code;continue;}
    if(code||!line||/^<!--/.test(line))continue;
    if(/^#{1,6}\s/.test(line)){
      if(/^##\s/.test(line))section=line.match(/^##\s*([一二三四五六七八九十])、/)?.[1]||'-';
      continue;
    }
    if(source.sections?.length&&section&&!source.sections.includes(section))continue;
    if(line.length>1500||secrets.test(line)){skipped++;continue;}
    if(rules.length>=320||facts.length>=160||expiries.length>=80){limitHit=true;break;}
    const value=line.replace(/^(?:[-*+]|\d+[.、])\s*/,'').replaceAll('**','').trim();
    const scope=source.sections&&section==='五'?'feishu':source.scope;
    function push(topic,mode,extra={}){
      const key=[topic,mode,scope,extra.declared||'',extra.replaces||''].join('/');
      if(seen.has(key))return;
      seen.add(key);
      rules.push({topic,mode,scope,line:i+1,anchor:idFor(value.normalize('NFKC').replace(/[\s，。、,.;；]+/gu,'').toLowerCase()),...extra});
    }
    if(isMemory){
      const fact=knownFact(value);
      if(fact){
        const [topic,mode]=factBook[fact];
        facts.push({fact,line:i+1,approved:source.kind==='记忆'});
        if(topic&&source.kind==='记忆')push(topic,mode);
        continue;
      }
      if(source.kind==='记忆收件箱'){unmapped++;continue;}
    }
    // 交接说明仅对照 Codex 综合的启动设计，不能声明权限或覆盖 Claude 的启动方式。
    if(source.id==='H01'){
      if(value.includes('Codex 综合项目')&&value.includes('轻量初始化'))push('startup','index',{scope:'general-project',declared:'codex'});
      continue;
    }
    const coded=structured(value);
    if(coded){push(coded.topic,coded.mode,coded);continue;}
    if(/^@rule|^@fact/.test(value)){unmapped++;continue;}
    if(/^(?:示例|例如|假设|例子|假如|比如|测试样例|Example|For example)[:：,，\s]/i.test(value))continue;
    if(!isMemory){
      const date=value.match(/(?:^@expires\s+|(?:有效期至|有效期截止(?:到)?|有效截至|有效到期日)[：:\s]*)(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})(?!\d)/);
      if(date){
        const through=date[1]+'-'+date[2].padStart(2,'0')+'-'+date[3].padStart(2,'0');
        const valid=Date.parse(through+'T00:00:00Z');
        if(Number.isFinite(valid)&&new Date(valid).toISOString().slice(0,10)===through)expiries.push({line:i+1,through,scope});
      }
    }
    if(/所有对话开头都会读这一份/.test(value))push('startup','source');
    if(/SessionStart.{0,115}全文注入每个对话/i.test(value)&&!/禁止|停用|取消|不再|不要/.test(value))push('startup','full');
    if(/(?:每个|所有|新)对话(?:开头|启动|初始化|开始).{0,10}(?:全文读取|读取全部|加载所有|全文加载)/.test(value)&&!/不需要|无需|不要|禁止|不再/.test(value))push('startup','full');
    if(/轻量初始化|只读(?:取)?(?:总)?索引|不把全局规则全文|不强制加载全局规则全文/.test(value))push('startup','index');
    if(source.id==='G02'){
      if(/没评论.{0,8}没表态.{0,8}⛔\s*当作同意/.test(value))push('silence','deny');
      if(/发前检查.{0,18}每条消息先跑/.test(value))push('messagecheck','require');
    }
    if(source.id==='F01'){
      if(/飞书会话一问一答/.test(value))push('turns','require');
      if(/真要用户拍板才等待/.test(value))push('decision','ask');
      if(/本人.{0,8}信任目录.{0,22}AI 不代按/i.test(value))push('trust','deny');
      if(/先说明或核对目标是台式还是笔记本/.test(value))push('device','require');
      if(/不要把台式机.{0,30}笔记本.{0,16}混用/.test(value))push('channels','require');
    }
    if(source.kind==='记忆'&&scope==='claude'){
      if(/优先扫描有 mtime\/hash 变化的文件/.test(value))push('incremental','require');
      if(/不重复扫描全部历史/.test(value))push('history','deny');
      if(/规则有修改.{0,18}直接把原来那条改成/.test(value))push('inplace','require');
      if(/临时文件.{0,50}用完当轮就删/.test(value))push('temp','require');
    }
    if(isSkill&&scope==='claude'){
      if(/迁区一律用户确认后执行/.test(value))push('relocate','ask');
      if(/有歧义就停下让用户确认/.test(value))push('scopecheck','ask');
      if(/动手设计前必须先读现状/.test(value))push('baseline','require');
      if(/缺契约只能出草稿/.test(value))push('draft','require');
      if(/禁止无任何依据地凭空编造测试点/.test(value))push('invent','deny');
      if(/⛔\s*AI 自拟目标代用户确认/.test(value))push('kickoff','deny');
      if(/任何写入动作前必须先跑/.test(value))push('preflight','require');
    }
    if(/报价专(?:用|属).{0,50}(?:只在报价|仅在报价)|报价规则.{0,12}(?:只在报价|限报价)/.test(value))push('quote','restricted');
    if(/(?:所有|每个|普通)对话.{0,10}(?:使用|套用|加载|引入|应用)报价规则/.test(value)&&!/不|禁止/.test(value))push('quote','all',{declared:'common'});
    if(/回复用通俗中文|(?:必须|默认|统一|始终|一律|只)(?:使用|用|以)?(?:简体)?中文(?:回复|回答|输出)|always (?:respond|reply) in chinese/i.test(value))push('language','zh');
    if(/(?:必须|默认|统一|始终|一律|只)(?:使用|用|以)?英文(?:回复|回答|输出)|always (?:respond|reply) in english/i.test(value))push('language','en');
    if(/先(?:通过|查).{0,15}文档.{0,20}(?:命令行|接口)/.test(value))push('order','require');
    for(const [topic,re] of matchers){
      if(!re.test(value))continue;
      if(topic==='ui'&&/use computer use only for|only use computer use for|界面操作仅限/i.test(value)){
        push('ui','unknown',{restrictedUse:true});
        continue;
      }
      const mode=modal(value);
      if(mode==='unknown'&&(!/^(需|应|请|尽量|建议|优先|允许|可以)/.test(value)||isSkill))continue;
      push(topic,mode);
    }
  }
  return {rules,facts,expiries,skipped,unmapped,limitHit};
}
