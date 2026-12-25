// 只在服务器内存运行。仅允许三个固定入口，通过活跃进程确定文件，不遍历项目的旧对话。
export function inspectRoster({fs,path,root,hash,uid,panes,parseChannelMessage,walkRecords,proc='/proc'},deadline){
  const cd=path.join(root,'.claude'),registry=path.join(cd,'sessions');
  const homes=[path.join(root,'orca','projects','zonghe'),path.join(root,'feishu-chat')];
  const labels=['综合','日常','飞书综合'],blocked=new Set(),found=new Map(),panesByPid=new Map();
  const safe=(file,directory=false)=>{
    const s=fs.lstatSync(file);
    if(s.uid!==uid||!(directory?s.isDirectory():s.isFile()&&s.nlink===1)||fs.realpathSync.native(file)!==file)throw Error();
    return s;
  };
  for(const line of panes.split('\n')){
    const a=line.match(/^(日常|飞书综合)\t([1-9]\d{0,8})$/);
    if(a){if(panesByPid.has(+a[2]))throw Error();panesByPid.set(+a[2],a[1]);}
  }
  function processInfo(pid){
    const base=path.join(proc,String(pid));
    if(!Number.isSafeInteger(pid)||pid<2||fs.lstatSync(base).uid!==uid)throw Error();
    const stat=fs.readFileSync(path.join(base,'stat'),'utf8'),pos=stat.lastIndexOf(')');
    const fields=stat.slice(pos+2).split(' ');
    if(!stat.startsWith(pid+' (')||pos<4||fields.length<20||!/^\d+$/.test(fields[19]))throw Error();
    return {parent:Number(fields[1]),start:fields[19],name:stat.slice(stat.indexOf('(')+1,pos)};
  }
  const channelFor=pid=>{
    const seen=new Set();
    for(let p=pid;p>1&&seen.size<16&&!seen.has(p);p=processInfo(p).parent){
      if(panesByPid.has(p))return panesByPid.get(p);
      seen.add(p);
    }
    return null;
  };
  safe(cd,true);safe(registry,true);
  for(const name of fs.readdirSync(registry)){
    if(!/^[1-9]\d{0,8}\.json$/.test(name))continue;
    if(Date.now()>=deadline)throw Error();
    try{
      const p=path.join(registry,name),pid=Number(name.slice(0,-5));
      if(safe(p).size>32768)continue;
      const meta=JSON.parse(fs.readFileSync(p,'utf8')),procInfo=processInfo(pid);
      if(meta.pid!==pid||meta.kind!=='interactive'||String(meta.procStart)!==procInfo.start||
         !/^(?:node|claude(?:[-.\d][\w.-]*)?)$/i.test(procInfo.name)||typeof meta.sessionId!=='string'||
         !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(meta.sessionId)||
         !homes.includes(meta.cwd)||/报价|询价|旅客|客票|机票|quote/i.test(meta.name||''))continue;
      if(fs.readlinkSync(path.join(proc,String(pid),'cwd'))!==meta.cwd)continue;
      safe(meta.cwd,true);
      const feishu=meta.cwd===homes[1],label=feishu?channelFor(pid):'综合';
      if(!label||!feishu&&!/综合/.test(meta.name||''))continue;
      const platform=feishu?'feishu':'claude',id=meta.sessionId,key=hash(platform+'\0'+id).slice(0,20);
      const folder=feishu?'-home-demo-feishu-chat':'-home-demo-orca-projects-zonghe';
      const file=path.join(cd,'projects',folder,id+'.jsonl');
      if(found.has(label)){blocked.add(label);continue;}
      found.set(label,{platform,label,id,key,file,cwd:meta.cwd,procStart:procInfo.start,pid,metaFile:p});
    }catch{}
  }
  let remaining=16*1024*1024;
  const verified=[],groups=[];
  for(const label of labels){
    const current=found.get(label);
    if(!current||blocked.has(label))continue;
    const {platform,id,file,key,cwd,pid,procStart,metaFile}=current;
    try{
      const claude=platform==='claude';
      const before=safe(file),size=before.size;
      if(!Number.isSafeInteger(size)||!size||(!claude&&size>remaining))throw Error();
      const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
      const sameFile=s=>s.ino===before.ino&&s.dev===before.dev&&s.uid===uid&&s.nlink===1&&s.isFile()&&s.size>=size;
      const rooms=new Set(),actors=new Set(),messages=new Set();
      let matched=false,channelKey;
      try{
        if(!sameFile(fs.fstatSync(fd)))throw Error();
        const state={lines:0,offset:0,dropping:false};
        const n=claude?Math.min(size,512*1024):size;
        if(n>remaining)throw Error();
        const block=walkRecords(fs,fd,state,n,n,deadline,(_,raw)=>{
          if(!raw.includes('"user"')&&!raw.includes('"assistant"'))return;
          let e;try{e=JSON.parse(raw.toString('utf8'));}catch{return;}
          if(e?.sessionId!==id||e.cwd!==cwd||e.isSidechain)return;
          if(claude){if(e.type==='user'&&e.message?.role==='user'||e.type==='assistant'&&e.message?.role==='assistant')matched=true;return;}
          const o=parseChannelMessage(e,{id,cwd,key,hash});
          if(!o)return;
          rooms.add(o.room);actors.add(o.actor);messages.add(o.message);channelKey=o.channelKey;
        });
        remaining-=block.bytes;
        if(!block.complete||!sameFile(fs.fstatSync(fd))||!sameFile(safe(file)))throw Error();
      }finally{fs.closeSync(fd);}
      if(processInfo(pid).start!==procStart||safe(metaFile).size>32768||JSON.parse(fs.readFileSync(metaFile,'utf8')).sessionId!==id)continue;
      if(claude){
        if(matched)verified.push({platform,label,key,profile:'zonghe'});
      }else if(rooms.size===1&&actors.size===1&&messages.size>=2){
        groups.push({room:[...rooms][0],actor:[...actors][0],item:{platform,label,key,profile:'channel',channelKey}});
      }
    }catch{}
  }
  // 两群必须各有唯一发言人且是同一个人，否则不推测身份。
  if(groups.length===2&&groups[0].room!==groups[1].room&&groups[0].actor===groups[1].actor)
    verified.push(...groups.map(g=>g.item));
  if(new Set(verified.map(r=>r.key)).size!==verified.length)throw Error();
  return {schema:1,entries:verified};
}
