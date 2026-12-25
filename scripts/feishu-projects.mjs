// 由本机将函数源码与已核验的两个频道指纹送往服务器。原始身份仅在服务器上比对。
export function discoverFeishuWorker({fs,path,root,hash,walkRecords,parseChannelMessage},pins,deadline,knownKeys=[]){
  const reject=()=>{throw Error('飞书会话来源未通过核验');};
  const isKey=s=>typeof s==='string'&&/^[0-9a-f]{20}$/.test(s);
  if(!Array.isArray(pins)||pins.length!==2||!Array.isArray(knownKeys)||!knownKeys.every(isKey)||
     typeof deadline!=='number'||!(deadline>Date.now()))reject();
  const labels=new Set(),keys=new Set(),channels=new Set();
  for(const p of pins){
    if(p?.platform!=='feishu'||p.profile!=='channel'||(p.scope!==undefined&&p.scope!=='general')||
       !['日常','飞书综合'].includes(p.label)||!isKey(p.key)||typeof p.channelKey!=='string'||!/^[a-f0-9]{64}$/.test(p.channelKey))reject();
    labels.add(p.label);keys.add(p.key);channels.add(p.channelKey);
  }
  if(labels.size!==2||keys.size!==2||channels.size!==2)reject();
  for(const key of knownKeys)keys.add(key);
  try{
    const cwd=path.join(root,'feishu-chat'),uid=fs.lstatSync(root).uid;
    const directory=file=>{
      const st=fs.lstatSync(file);
      if(st.uid!==uid||!st.isDirectory()||fs.realpathSync.native(file)!==file)reject();
    };
    directory(root);directory(cwd);
    let dir=root;
    for(const part of ['.claude','projects','-home-demo-feishu-chat']){
      dir=path.join(dir,part);directory(dir);
    }
    const indexed=new Map(),entries=[];
    let skipped=0;
    for(const f of fs.readdirSync(dir,{withFileTypes:true})){
      if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jsonl$/i.test(f.name))continue;
      const id=f.name.slice(0,-6),key=hash('feishu\0'+id).slice(0,20);
      if(keys.has(key))continue;
      if(indexed.has(key)){
        if(indexed.get(key))skipped++;
        indexed.set(key,null);skipped++;continue;
      }
      if(!f.isFile()){skipped++;continue;}
      indexed.set(key,{id,file:path.join(dir,f.name)});
    }
    for(const [key,item] of indexed){
      if(!item)continue;
      if(Date.now()>=deadline)reject();
      const {file,id}=item;
      try{
        const before=fs.lstatSync(file,{bigint:true}),size=Number(before.size);
        const same=s=>s.isFile()&&s.nlink===1n&&s.uid===BigInt(uid)&&s.dev===before.dev&&s.ino===before.ino&&
          s.size===before.size&&s.mtimeNs===before.mtimeNs&&s.ctimeNs===before.ctimeNs;
        if(!same(before)||!Number.isSafeInteger(size)||!size||fs.realpathSync.native(file)!==file)reject();
        const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
        let match=null;
        try{
          if(!same(fs.fstatSync(fd,{bigint:true})))reject();
          const state={offset:0,lines:0,dropping:false};
          // 整个文件只允许一个已核验的群和发送者。不能凭第一条消息决定归属。
          while(state.offset<size){
            const start=state.offset;
            const block=walkRecords(fs,fd,state,size,16*1024*1024,deadline,(_,raw)=>{
              if(!raw.includes('"user"'))return;
              const e=JSON.parse(raw.toString('utf8'));
              if(e?.type!=='user'||e.origin?.kind!=='channel'&&e.origin?.server!=='feishu')return;
              if(e.agentId||e.agent_id||e.isAgent||e.isSubagent||e.isSynthetic||e.isAutomation||e.isScheduled||
                 e.userType&&!['external','human','user'].includes(e.userType))reject();
              const msg=parseChannelMessage(e,{id,cwd,key,hash});
              if(!msg)reject();
              const hits=pins.filter(p=>hash(['feishu-v1',p.key,msg.room,msg.actor].join('\0'))===p.channelKey);
              if(hits.length!==1||match&&(match.label!==hits[0].label||match.channelKey!==msg.channelKey))reject();
              match={platform:'feishu',label:hits[0].label,scope:'general',profile:'channel',key,channelKey:msg.channelKey};
            });
            if(block.partialLine||state.offset===start||Date.now()>=deadline)reject();
          }
          if(state.dropping||!match||!same(fs.fstatSync(fd,{bigint:true}))||!same(fs.lstatSync(file,{bigint:true}))||
             fs.realpathSync.native(file)!==file)reject();
        }finally{fs.closeSync(fd);}
        entries.push(match);
      }catch{skipped++;}
    }
    if(Date.now()>=deadline)reject();
    return {entries:entries.sort((a,b)=>a.key.localeCompare(b.key)),skipped};
  }catch{reject();}
}

export function normalizeFeishuPin(p){
  if(p?.platform!=='feishu'||p.profile!=='channel'||p.scope!=='general'||!['日常','飞书综合'].includes(p.label)||
     typeof p.key!=='string'||!/^[a-f0-9]{20}$/.test(p.key)||
     typeof p.channelKey!=='string'||!/^[a-f0-9]{64}$/.test(p.channelKey))throw Error('飞书项目会话登记不合规');
  return {platform:'feishu',label:p.label,scope:'general',profile:'channel',key:p.key,channelKey:p.channelKey};
}
