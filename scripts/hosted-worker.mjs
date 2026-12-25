import {parseChannelMessage} from './feishu-message.mjs';

// 以下函数也会经标准输入在固定主机执行；不接受任意目录或工作路径。
export function claudeProject(profile){
  if(!['home','baojia','lunwen','demo','zonghe'].includes(profile))return null;
  const home=profile==='home',quote=profile==='baojia';
  return {slug:home?'-home-demo':'-home-demo-orca-projects-'+profile,parts:home?[]:['orca','projects',profile],
    scope:quote?'quote':'general',label:quote?'报价':profile==='zonghe'?'综合':'其他'};
}
export function claudeUserText(e,id,cwd){
  if(e?.type!=='user'||e.sessionId!==id||e.cwd!==cwd||e.message?.role!=='user'||
    e.isMeta||e.isSidechain||e.isCompactSummary||e.isSynthetic||e.isSystem||e.isAgent||e.isSubagent||e.isInherited||e.isReplay||
    e.toolUseResult||e.agentId||e.agent_id||e.agentType||e.parentAgentId||e.parentToolUseId||e.parent_tool_use_id||
    e.isNonInteractive||e.isHeadless||e.isScheduled||e.isAutomation||e.isInteractive===false||
    typeof e.timestamp!=='string'||!Number.isFinite(Date.parse(e.timestamp)))return '';
  if(e.origin?.kind&&!['user','human','interactive'].includes(e.origin.kind))return '';
  // Orca 和 Claude VS Code 也会标注 promptSource=sdk，不能与无交互的 sdk-cli 混淆。
  if(e.promptSource==='sdk'&&!['orca','claude-vscode','cli','claude-desktop'].includes(e.entrypoint)&&
     e.origin!=='human'&&e.origin?.kind!=='human')return '';
  for(const v of [e.entrypoint,e.promptSource==='sdk'?null:e.promptSource,e.userType,e.sessionKind,e.kind,e.source?.type,e.source?.kind,
    typeof e.source==='string'?e.source:null,typeof e.origin==='string'?e.origin:null]){
    if(v&&/agent|tool|channel|system|sdk|non[-_ ]?interactive|headless|(?:^|[-_ ])print(?:$|[-_ ])|automation|batch|cron|schedul|hook|task[-_ ]?notification/i.test(v))return '';
  }
  const content=e.message.content;
  const value=typeof content==='string'?content:Array.isArray(content)&&content.every(x=>x?.type==='text'&&typeof x.text==='string')?
    content.map(x=>x.text).join('\n'):'';
  const text=value.trim();
  if(!text||/^(?:<|\[Request interrupted|This session is being continued from a previous conversation|(?:system|assistant|工具|系统|助手)\s*[:：])/i.test(text))return '';
  return text;
}

// 发现会话只需一条匹配的真实主会话发言。按块读至首次命中，绝不递归子代理、附件或飞书目录。
export function inspectClaudeProjects({fs,path,root,uid,hash,walkRecords},deadline,knownPins=[]){
  const seen=new Map(),duplicates=new Set(),stop=Symbol();
  const known=new Map();
  if(!Array.isArray(knownPins)||knownPins.length>4096)throw Error();
  for(const pin of knownPins){
    if(typeof pin?.key!=='string'||!/^[a-f0-9]{20}$/.test(pin.key)||!claudeProject(pin.profile)||
      known.has(pin.key)&&known.get(pin.key)!==pin.profile)throw Error();
    known.set(pin.key,pin.profile);
  }
  const accept=(key,profile,spec)=>{
    if(seen.has(key)||duplicates.has(key)){
      if(seen.delete(key))skipped++;
      duplicates.add(key);skipped++;return;
    }
    seen.set(key,{platform:'claude',key,scope:spec.scope,label:spec.label,profile});
  };
  let skipped=0;
  const safeDir=p=>{
    const s=fs.lstatSync(p,{throwIfNoEntry:false});
    if(!s)return false;
    if(!s.isDirectory()||s.uid!==uid||fs.realpathSync.native(p)!==p)throw Error();
    return true;
  };
  const cd=path.join(root,'.claude'),base=path.join(cd,'projects');
  if(!safeDir(root)||!safeDir(cd)||!safeDir(base))throw Error();
  for(const profile of ['baojia','lunwen','demo','zonghe','home']){
    const spec=claudeProject(profile),slug=path.join(base,spec.slug),cwd=path.join(root,...spec.parts);
    let files;
    try{
      if(!safeDir(slug))continue;
      // 记录目录和会话 cwd 必须独立匹配，不能通过项目链接跳转。
      let dir=root;
      for(const part of spec.parts){dir=path.join(dir,part);if(!safeDir(dir))throw Error();}
      files=fs.readdirSync(slug,{withFileTypes:true});
    }catch{skipped++;continue;}
    for(const file of files){
      if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jsonl$/i.test(file.name))continue;
      if(Date.now()>=deadline)throw Error();
      const id=file.name.slice(0,-6),key=hash('claude\0'+id).slice(0,20),log=path.join(slug,file.name);
      try{
        if(!file.isFile()||fs.realpathSync.native(log)!==log)throw Error();
        const st=fs.lstatSync(log,{bigint:true}),size=Number(st.size);
        const same=s=>s.isFile()&&s.uid===BigInt(uid)&&s.ino===st.ino&&s.dev===st.dev&&s.nlink===1n&&s.size>=st.size;
        if(!same(st)||!Number.isSafeInteger(size)||size<=0)throw Error();
        // 只复用路径、属主与文件类型都通过核验的已登记项目。变化或轮换由后续的增量读取核验。
        if(known.get(key)===profile){
          if(!same(fs.lstatSync(log,{bigint:true})))throw Error();
          accept(key,profile,spec);continue;
        }
        const fd=fs.openSync(log,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
        let matched=false;
        try{
          if(!same(fs.fstatSync(fd,{bigint:true})))throw Error();
          const state={offset:0,lines:0,dropping:false};
          while(state.offset<size&&Date.now()<deadline){
            const before=state.offset;
            try{
              const block=walkRecords(fs,fd,state,size,16*1024*1024,deadline,(_,raw)=>{
                if(!raw.includes('"user"'))return;
                let e;try{e=JSON.parse(raw.toString('utf8'));}catch{return;}
                if(claudeUserText(e,id,cwd))throw stop;
              });
              if(block.complete||state.offset===before)break;
            }catch(e){if(e!==stop)throw e;matched=true;break;}
          }
          if(!matched||!same(fs.fstatSync(fd,{bigint:true}))||!same(fs.lstatSync(log,{bigint:true})))throw Error();
        }finally{fs.closeSync(fd);}
        accept(key,profile,spec);
      }catch{skipped++;}
      if(Date.now()>=deadline||seen.size>4096)throw Error();
    }
  }
  if(Date.now()>=deadline||seen.size>4096)throw Error();
  return {entries:[...seen.values()],skipped};
}

// 在服务器内存中执行。只接受已绑定会话的摘要，拒绝由输入指定路径。
export function readHostedSessions({fs,path,root,hash,learnUserMessage,walkRecords},plans,deadline){
  let remaining=16*1024*1024;
  const rows=[],folders=new Map(),uid=fs.lstatSync(root).uid;
  const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
  function filesFor(plan){
    const {platform,profile}=plan;
    if(!['claude','feishu'].includes(platform))throw Error();
    const spec=claudeProject(profile);
    if(profile!==undefined){
      if(platform==='feishu'){
        if(profile!=='channel'||plan.quote!==false||typeof plan.channelKey!=='string'||!/^[a-f0-9]{64}$/.test(plan.channelKey))throw Error();
      }else if(!spec||plan.quote!==(spec.scope==='quote')||plan.channelKey!==undefined)throw Error();
    }
    const slug=spec?.slug||(platform==='claude'?'-home-demo':'-home-demo-feishu-chat');
    if(folders.has(slug))return folders.get(slug);
    let dir=root;
    for(const part of ['.claude','projects',slug]){
      dir=path.join(dir,part);
      const st=fs.lstatSync(dir);
      if(!st.isDirectory()||st.uid!==uid||fs.realpathSync.native(dir)!==dir)throw Error();
    }
    const list=new Map();
    for(const file of fs.readdirSync(dir,{withFileTypes:true})){
      if(!file.isFile()||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i.test(file.name))continue;
      const id=file.name.slice(0,-6),key=hash(platform+'\0'+id).slice(0,20);
      if(!plans.some(p=>p.key===key&&p.platform===platform))continue;
      if(list.has(key))throw Error();
      list.set(key,{file:path.join(dir,file.name),id});
    }
    folders.set(slug,list);return list;
  }
  for(const p of plans){
    const key=p.key;
    try{
      const {file,id}=filesFor(p).get(key);
      const spec=claudeProject(p.profile);
      const cwd=spec?path.join(root,...spec.parts):path.join(root,'feishu-chat');
      if(spec&&fs.realpathSync.native(cwd)!==cwd)throw Error();
      const messages=new Set();
      const before=fs.lstatSync(file,{bigint:true}),size=Number(before.size);
      if(!before.isFile()||before.uid!==BigInt(uid)||before.nlink!==1n||!Number.isSafeInteger(size)||
        (spec&&!size)||fs.realpathSync.native(file)!==file)throw Error();
      const stamp=signature(before),identity=[before.dev,before.ino].join('/');
      if(stamp===p.stamp&&p.offset===size&&!p.dropping){rows.push({key,status:'same'});continue;}
      if(remaining<262144||Date.now()>=deadline){rows.push({key,status:'pending'});continue;}
      const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
      try{
        const boundary=offset=>{
          const len=Math.min(offset,384),buf=Buffer.alloc(len);
          if(fs.readSync(fd,buf,0,len,offset-len)!==len)throw Error();
          return hash(buf);
        };
        if(signature(fs.fstatSync(fd,{bigint:true}))!==stamp)throw Error();
        const reuse=p.identity===identity&&Number.isSafeInteger(p.offset)&&p.offset>=0&&p.offset<size&&boundary(p.offset)===p.tailKey;
        const state={key,status:'ok',stamp,identity,reset:!reuse,offset:reuse?p.offset:0,lines:reuse?p.lines:0,dropping:reuse&&p.dropping,
          userRecords:0,filtered:0,limited:false,facts:[],reviewLines:[]};
        const block=walkRecords(fs,fd,state,size,remaining,deadline,(line,raw)=>{
          if(!raw.includes('"user"'))return;
          let e;try{e=JSON.parse(raw.toString('utf8'));}catch{return;}
          if(e?.type!=='user'||e.sessionId!==id||e.isSidechain||e.isCompactSummary||e.toolUseResult||
            e.message?.role!=='user'||typeof e.timestamp!=='string'||!Number.isFinite(Date.parse(e.timestamp)))return;
          let text='';
          if(p.profile==='channel'){
            if(e.agentId||e.agent_id||e.isAgent||e.isSubagent||e.isSynthetic||e.isAutomation||e.isScheduled||
               e.userType&&!['external','human','user'].includes(e.userType))return;
            const msg=parseChannelMessage(e,{id,cwd,key,hash});
            if(!msg||msg.channelKey!==p.channelKey||messages.has(msg.message))return;
            messages.add(msg.message);
            text=msg.text;
          }else if(spec){
            text=claudeUserText(e,id,cwd);
          }else{
            if(e.isMeta||e.origin?.kind==='channel')return;
            const c=e.message.content;
            text=typeof c==='string'?c:Array.isArray(c)&&c.every(x=>x?.type==='text'&&typeof x.text==='string')?c.map(x=>x.text).join('\n'):'';
          }
          if(!text||/^\s*<|^\s*\[Request interrupted/i.test(text))return;
          state.userRecords++;
          const result=learnUserMessage(text,{quote:p.quote});
          if(result.reason!=='none')state.filtered++;
          if(result.needsReview&&!result.items.length){
            if(state.reviewLines.length<80)state.reviewLines.push(line);else state.limited=true;
          }
          for(const {fact,type} of result.items){
            if(state.facts.length>=600){state.limited=true;break;}
            state.facts.push({fact,type,line,time:new Date(e.timestamp).toISOString()});
          }
        });
        remaining-=block.bytes;
        const after=fs.fstatSync(fd,{bigint:true});
        if(after.dev!==before.dev||after.ino!==before.ino||after.nlink!==1n||after.size<before.size||
          (after.size===before.size&&signature(after)!==stamp))throw Error();
        rows.push({...state,tailKey:boundary(state.offset),...block});
      }finally{fs.closeSync(fd);}
    }catch{rows.push({key,status:'blocked'});}
  }
  return rows;
}
