// 该函数还由受控的 SSH 入口通过标准输入在服务器内存中执行。它没有写文件或调用命令的接口。
export function readServer({fs,path,root,hash,extract},job){
  const stamp=st=>[st.mtimeNs,st.ctimeNs,st.size,st.ino].join('/');
  const stat=file=>fs.lstatSync(file,{bigint:true});
  function location(rel){
    if(typeof rel!=='string'||rel.includes('\\')||rel.includes(':')||rel.includes('\0')||rel.startsWith('/'))throw Error();
    const parts=rel.replace(/\/$/,'').split('/');
    if(!parts.length||parts.some(p=>!p||p==='.'||p==='..'))throw Error();
    let file=root;
    if(!stat(root).isDirectory()||fs.realpathSync.native(root)!==root)throw Error();
    for(const part of parts){
      file=path.join(file,part);
      if(stat(file).isSymbolicLink())throw Error();
    }
    return file;
  }
  function pin(rel,expected){
    try{
      const st=stat(location(rel));
      return st.isFile()&&st.nlink===1n&&stamp(st)===expected;
    }catch{return false;}
  }
  const pinned=()=>!!job.plugin&&pin('.claude/plugins/installed_plugins.json',job.plugin.installStamp)
    &&pin('.claude/settings.json',job.plugin.settingsStamp);
  const pluginReady=pinned(),rows=[];
  const stopAt=Date.now()+job.milliseconds;
  let budget=job.limit;
  for(const item of job.items){
    const {id,rel}=item;
    const row={id,status:'blocked'};
    rows.push(row);
    if(item.plugin&&!pluginReady)continue;
    try{
      const file=location(rel),before=stat(file);
      if(item.cc){
        const {key,label}=item.cc;
        const base='.claude/rule-center/conversations/'+key+'/';
        const expected={'对话规则':['','RULES.md'],'记忆':['-M','memory.md'],'记忆收件箱':['-I','inbox.md']}[item.kind];
        if(!/^[a-f0-9]{20}$/.test(key)||!expected||rel!==base+expected[1]||id!=='C-'+key+expected[0])continue;
        const meta=location(base+'scope.json'),s=stat(meta);
        if(!s.isFile()||s.nlink!==1n||s.size>16384n||s.uid!==before.uid||s.uid!==stat(root).uid)continue;
        const handle=fs.openSync(meta,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
        let spec;
        try{
          const ok=()=>{const seen=fs.fstatSync(handle,{bigint:true});return seen.isFile()&&seen.nlink===1n&&seen.dev===s.dev&&stamp(seen)===stamp(s)};
          if(!ok())continue;
          const buf=Buffer.alloc(Number(s.size));
          let pos=0;
          while(pos<buf.length){
            const n=fs.readSync(handle,buf,pos,buf.length-pos,null);if(!n)break;pos+=n;
          }
          if(pos!==buf.length||!ok())continue;
          spec=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf));
        }finally{fs.closeSync(handle)}
        if(spec.schema!==1||spec.platform!=='claude'||spec.key!==key||spec.label!==label||
           spec.scope!==(item.scope==='quote'?'quote':'general')||stamp(stat(meta))!==stamp(s))continue;
      }
      if(id==='M01'){
        if(before.isDirectory()){
          row.mdCount=fs.readdirSync(file,{withFileTypes:true}).filter(d=>d.isFile()&&/\.md$/i.test(d.name)).length;
          row.status='group';
        }
        continue;
      }
      if(!before.isFile()||before.size>1048576n||before.nlink!==1n)continue;
      const current=stamp(before);
      if(!item.verify&&item.stamp===current&&item.hash){
        Object.assign(row,{status:'ready',action:'reused',stamp:current,hash:item.hash});continue;
      }
      if(budget<=0||Date.now()>=stopAt){row.status='pending';continue;}
      const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
      let bytes;
      try{
        const match=()=>{const st=fs.fstatSync(fd,{bigint:true});return st.isFile()&&st.nlink===1n&&stamp(st)===current;};
        if(!match())continue;
        bytes=Buffer.alloc(Number(before.size));let pos=0;
        while(pos<bytes.length){
          const n=fs.readSync(fd,bytes,pos,bytes.length-pos,null);
          if(!n)break;
          pos+=n;
        }
        if(!match()||pos!==bytes.length||stamp(stat(location(rel)))!==current)continue;
      }finally{fs.closeSync(fd);}
      const digest=hash(bytes);
      budget--;
      const action=item.hash===digest?'unchangedHash':'parsed';
      if(action==='parsed'){
        const changedAt=new Date(Number(before.mtimeMs)).toISOString();
        let result={rules:[],facts:[],skipped:0,unmapped:0,limitHit:false};
        // 镜像与共享目录的总索引只取指纹，绝不递归追踪索引内的链接。
        if(id!=='G04'&&!rel.endsWith('/MEMORY.md')){
          const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
          let excluded=0;
          const text=raw.split(/\r?\n/).map(line=>{
            if(/乘客|乘机|旅客|护照|证件号/.test(line)||!(item.cc&&item.scope==='quote')&&/报价|(?:^|[^a-z])(?:quote|inquiry-quote)(?:$|[^a-z])/i.test(line)){
              excluded++;return '';
            }
            return line;
          }).join('\n');
          result=extract({id,kind:item.kind,scope:item.scope},text);
          result.skipped+=excluded;
          for(const r of result.rules)if(r.replaces&&!/^(?:[A-Z]\d{2}|[PMA]-[0-9a-f]{14,20})$/.test(r.replaces))r.replaces='';
        }
        Object.assign(row,{changedAt,...result});
      }
      Object.assign(row,{action,status:'ready',stamp:current,hash:digest});
    }catch(e){
      row.status=e.code==='ENOENT'?'missing':'blocked';
    }
  }
  if(pluginReady&&!pinned())throw Error();
  return {schema:1,pluginReady,rows};
}
