// Claude Code 本机只读入口。只依赖 Node 内置模块，不从当前项目导入程序。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const home=path.resolve(os.homedir());
const slug=home.replace(/[^A-Za-z0-9]/g,'-');
const memory=['.claude','projects',slug,'memory'];
const reportPath=['.claude','skills','global-rule-manager','status.json'];
const topics={
  startup:/启动|初始化|全文加载|SessionStart/i,ui:/界面|鼠标|模拟点击|模拟键盘|computer[ -]?use/i,
  rules:/规则|规范|约定|rule\b/i,memory:/记忆|巩固|memory\b/i,quote:/报价|询价|quote\b/i,
  feishu:/飞书|feishu|lark\b/i,tools:/工具|插件|技能|skill\b|plugin\b/i,
  sync:/同步|镜像|跨设备|sync\b/i,backup:/备份|恢复|backup\b/i,
  review:/冲突|复核|审核|扫描|校验|检查|review\b/i,send:/对外发送|发送消息|发邮件|外发/,
  schedule:/定时|计划任务|零点|cron\b/i,project:/项目|工作区|project\b/i,preference:/偏好|回复|习惯|preference\b/i
};
const aliases=new Map(Object.entries({
  启动:'startup',界面:'ui',规则:'rules',记忆:'memory',报价:'quote',飞书:'feishu',工具:'tools',
  同步:'sync',备份:'backup',冲突:'review',复核:'review',发送:'send',定时:'schedule',项目:'project',偏好:'preference'
}));
const reportTopics=new Set([...Object.keys(topics),'commit','push','pr','language','style','confirm','order',
  'silence','messagecheck','turns','decision','trust','device','channels','incremental','history','inplace',
  'temp','relocate','scopecheck','baseline','draft','invent','kickoff','preflight','replace','custom']);
const groups=['index','rules','project','preference','feedback','reference','quote','feishu','tools','other'];
const known=new Map([
  ['MEMORY.md','共享记忆索引'],['sample-rule-index.md','通用索引读取'],
  ['sample-scan.md','性能与冲突检查'],['sample-edit.md','原处维护规则'],
  ['sample-policy-only.md','规则整理'],['sample-temp.md','临时文件'],
  ['sample-mirror.md','镜像同步'],['feishu-conversation-rules.md','飞书会话规则'],
  ['sample-approved.md','已确认的共享经验']
]);
const adopted={
  'quality preserve':'优化优先保留判断质量和主动查找资料的能力',
  'context fullmap':'保留完整通用规则、资料目录和工具清单，不裁剪 Claude 启动上下文',
  'context reuse':'只复用当前上下文仍可见且版本未变的规则',
  'performance cache':'保留已有缓存和后台同步，日常查阅不执行全量扫描',
  'lesson verifyhook':'启动项授权后，再核对实际会话绑定和结果',
  'lesson sourcecheck':'判断插件更新前核实启用版本和缓存版本',
  'lesson rulechanges':'复核规则时一起检查有效期、冲突和插件变化',
  'memory external':'提炼经验前先核对适用的外置规则和注意事项，保留原件引用'
};
const idFor=name=>name==='feishu-conversation-rules.md'?'F01':'M-'+createHash('sha256').update('claude'+name).digest('hex').slice(0,20);
const reject=()=>{throw Error('unverified')};
const uid=process.getuid?.();
const stat=(file,dir=false)=>{
  const s=fs.lstatSync(file,{bigint:true});
  if((uid!==undefined&&s.uid!==BigInt(uid))||s.isSymbolicLink()||fs.realpathSync.native(file)!==file||
     !(dir?s.isDirectory():s.isFile()&&s.nlink===1n&&s.size<=1048576n))reject();
  return s;
};
function locate(parts,dir=false){
  let file=home;
  if(home===path.parse(home).root)reject();
  stat(home,true);
  for(const [i,part] of parts.entries()){
    if(!part||/[/\\:\0]/.test(part)||part==='.'||part==='..')reject();
    file=path.join(file,part);
    stat(file,dir||i<parts.length-1);
  }
  return file;
}
function read(parts,budget){
  const file=locate(parts),before=stat(file),size=Number(before.size);
  if(size>budget.left)reject();
  budget.left-=size;
  const same=s=>s.dev===before.dev&&s.ino===before.ino&&s.size===before.size&&s.nlink===1n&&
    s.uid===before.uid&&s.mtimeNs===before.mtimeNs&&s.ctimeNs===before.ctimeNs&&s.isFile();
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    if(!same(fs.fstatSync(fd,{bigint:true})))reject();
    const buf=Buffer.alloc(size);
    for(let n=0;n<size;){
      const count=fs.readSync(fd,buf,n,size-n,null);
      if(!count)reject();
      n+=count;
    }
    if(!same(fs.fstatSync(fd,{bigint:true}))||!same(stat(locate(parts))))reject();
    return new TextDecoder('utf-8',{fatal:true}).decode(buf);
  }finally{fs.closeSync(fd);}
}
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000000;
// 来自中心的快照只作提示，即使有人添加自由文本字段也不会传入对话。
function snapshot(){
  try{
    const data=JSON.parse(read(reportPath,{left:32768}));
    const stamp=Date.parse(data?.checkedAt);
    if(data?.schema!==1||!Number.isFinite(stamp)||new Date(stamp).toISOString()!==data.checkedAt||
       stamp>Date.now()+300000||!['files','checked','conflicts','candidates','failures'].every(key=>count(data[key]))||
       data.checked>data.files||!Array.isArray(data.topics)||!data.categories||
       typeof data.categories!=='object'||Array.isArray(data.categories))reject();
    const categories={};
    for(const key of groups)if(Object.hasOwn(data.categories,key)){
      if(!count(data.categories[key]))reject();
      categories[key]=data.categories[key];
    }
    const picked=[...new Set(data.topics.filter(t=>reportTopics.has(t)))];
    const {checkedAt,files,checked,conflicts,candidates,failures}=data;
    return {status:Date.now()-stamp>36*3600000?'stale':'available',checkedAt,files,checked,conflicts,candidates,failures,topics:picked,categories};
  }catch(e){return {status:e.code==='ENOENT'?'missing':'unverified'};}
}
const entry=(name,extra={})=>({id:idFor(name),...(known.has(name)?{label:known.get(name),source:name}:{}),...extra});
const rules=[
  {id:'G02',label:'Claude 用户规则',parts:['.claude','CLAUDE.md']},
  {id:'G04',label:'通用规则镜像',parts:['工作积累镜像','通用规则与资料索引.md']}
];
function sources(){
  return rules.map(({id,label,parts})=>{
    try{locate(parts);return {id,label,status:'present',source:'~/'+parts.join('/')};}
    catch(e){return {id,label,status:e.code==='ENOENT'?'missing':'unverified'};}
  });
}
function matches(parts,topic,budget,confirmed=false){
  const text=read(parts,budget),lines=[],facts=new Set();
  let code=false,i=0;
  for(const raw of text.split(/\r?\n/)){
    i++;
    const line=raw.trim();
    if(/^(?:\x60{3}|~{3})/.test(line)){code=!code;continue;}
    if(code||!line||line.length>1500||/密码|凭据|令牌|密钥|手机号|护照|身份证|旅客|订单号|验证码|https?:\/\/|token|secret|password|[0-9]{7,}/i.test(line))continue;
    const fact=confirmed&&line.match(/^(?:[-*]\s+)?@fact ([a-z]+ [a-z]+)$/)?.[1];
    const label=fact&&Object.hasOwn(adopted,fact)?adopted[fact]:'';
    if(topics[topic].test(line)||label&&(topics[topic].test(label)||topic==='memory')){
      if(lines.length<5)lines.push(i);
      if(label)facts.add(label);
    }
  }
  return {lines,...(facts.size?{confirmed:[...facts]}:{})};
}
function inventory(mode,topic){
  const entries=sources(),result={mode,entries,files:0,readable:0,skipped:0};
  const list=mode==='list',search=mode==='search',budget={left:64*1024*1024};
  if(search){
    result.topic=topic;
    if(entries[0].status==='present'){
      try{Object.assign(entries[0],matches(rules[0].parts,topic,budget));}catch{entries[0].status='unverified';}
    }
  }
  if(search||list)result.items=[];
  let names;
  try{
    const dir=locate(memory,true);
    names=fs.readdirSync(dir).filter(n=>/\.md$/i.test(n)).sort();
    if(names.length>4096)reject();
  }catch(e){return {...result,status:e.code==='ENOENT'?'missing':'unverified'};}
  result.files=names.length;
  for(const name of names){
    try{
      const parts=[...memory,name];
      locate(parts);
      if(search){
        // 总索引只提供入口，不从其中的链接继续读取。
        if(name==='MEMORY.md')result.index=entry(name);
        else{
          const hit=matches(parts,topic,budget,name==='sample-approved.md');
          if(hit.lines.length)result.items.push(entry(name,hit));
        }
      }else if(list)result.items.push(entry(name));
      result.readable++;
    }catch{result.skipped++;if(list)result.items.push(entry(name,{status:'unverified'}));}
  }
  result.status=result.skipped?'partial':'available';
  return result;
}
export function run(argv){
  if(!argv.length||argv.length===1&&argv[0]==='--status')return {...inventory('status'),report:snapshot()};
  if(argv.length===1&&argv[0]==='--list')return inventory('list');
  if(argv.length===1&&argv[0]==='--report')return {mode:'report',report:snapshot()};
  if(argv.length===2&&argv[0]==='--search'){
    const topic=aliases.get(argv[1])||argv[1];
    if(Object.hasOwn(topics,topic))return inventory('search',topic);
  }
  return {error:'请使用 --status、--list、--report 或 --search 主题',topics:Object.keys(topics)};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=run(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if(result.error)process.exitCode=2;
}
