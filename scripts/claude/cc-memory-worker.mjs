// 仅扫描主目录对应的 Claude 共享记忆。目录、文件选择及输出字段都固定，原文和文件名留在服务器。
export const categories={index:'索引',rules:'规则与操作约定',project:'项目',preference:'个人偏好',feedback:'纠正与经验',
  reference:'资料与参考',quote:'报价业务',feishu:'飞书',tools:'工具与环境',other:'其他'};
export function inspectShared({fs,path,root,hash,extract,uid},prior=[],deadline=Date.now()+10000){
  const directory=p=>{
    const st=fs.lstatSync(p);
    if(!st.isDirectory()||st.uid!==uid||fs.realpathSync.native(p)!==p)throw Error('memory directory');
  };
  let dir=root;
  directory(root);
  for(const piece of ['.claude','projects',root.replaceAll('/','-'),'memory']){
    dir=path.join(dir,piece);directory(dir);
  }
  const key=s=>'M-'+hash('claude'+s).slice(0,20);
  const cache=new Map(prior.map(r=>[r.id,r]));
  const names=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>/\.md$/i.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if(names.length>3000)throw Error('inventory limit');
  const stamp=s=>[s.mtimeNs,s.ctimeNs,s.size,s.ino].join('/');
  const byType={user:'preference',project:'project',feedback:'feedback',reference:'reference'};
  function category(name,text){
    if(name==='MEMORY.md')return 'index';
    if(name==='feishu-conversation-rules.md')return 'feishu';
    const head=text.slice(0,1800),primary=name+' '+(head.match(/^# +(.+)$/m)?.[1]||'')+' '+(head.match(/^[ \t]*name:[ \t]*(.+)$/m)?.[1]||'')+' '+(head.match(/^[ \t]*description:[ \t]*(.+)$/m)?.[1]?.slice(0,180)||head.slice(0,180));
    if(/报价|询价|行程单|票价|机票|航班|航司|客票|行李额|baojia|(?:^|[-_ ])quotes?(?:[._ -]|$)/i.test(primary))return 'quote';
    if(/飞书|feishu|lark[-_]/i.test(primary))return 'feishu';
    if(/(?:^|[-_ ])(?:rules?|policy|permissions?|safety|security|approval|workflow|guidelines?)(?:[._ -]|$)|规则|授权|审批|权限|约定/i.test(primary))return 'rules';
    const kind=head.match(/^[ \t]*type:[ \t]*["']?(feedback|project|reference|user)\b/im)?.[1]?.toLowerCase();
    if(/(?:plugin|skill|hook|setup|windows|tool|cli[-_]|ssh[-_]|install|vscode|browser|公用工具|插件|环境配置)/i.test(primary))return 'tools';
    if(kind)return byType[kind];
    if(/prefer|profile|偏好|习惯/i.test(primary))return 'preference';
    if(/feedback|lesson|经验|纠正/i.test(primary))return 'feedback';
    if(/project|项目/i.test(primary))return 'project';
    if(/index|reference|guide|资料|手册|文档/i.test(primary))return 'reference';
    return 'other';
  }
  const rows=[];
  let bytes=0;
  for(const file of names){
    const name=file.name,id=name==='feishu-conversation-rules.md'?'F01':key(name);
    const f=path.join(dir,name);
    if(Date.now()>deadline)throw Error('memory timeout');
    try{
      if(!file.isFile()||/[\0\r\n\\/]/.test(name))throw Error();
      const stat=()=>fs.lstatSync(f,{bigint:true}),before=stat(),mark=stamp(before);
      const safe=s=>s.isFile()&&s.nlink===1n&&s.uid===BigInt(uid)&&s.dev===before.dev&&stamp(s)===mark;
      if(!safe(before)||before.size>1048576n||fs.realpathSync.native(f)!==f)throw Error();
      const old=cache.get(id);
      if(old?.stamp===mark&&old.hash&&safe(stat())){rows.push({id,stamp:mark,hash:old.hash,reused:true});continue;}
      bytes+=Number(before.size);if(bytes>33554432)throw Error();
      const fd=fs.openSync(f,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
      let raw;
      try{
        if(!safe(fs.fstatSync(fd,{bigint:true})))throw Error();
        raw=Buffer.alloc(Number(before.size));
        for(let pos=0;pos<raw.length;){
          const n=fs.readSync(fd,raw,pos,raw.length-pos,null);if(!n)throw Error();pos+=n;
        }
        if(!safe(fs.fstatSync(fd,{bigint:true}))||!safe(stat())||fs.realpathSync.native(f)!==f)throw Error();
      }finally{fs.closeSync(fd)}
      const digest=hash(raw);
      // 索引只验证指纹。只将可识别的规则作为复核证据，不将自动记忆提升为指令或正式记忆。
      const text=name==='MEMORY.md'?'':new TextDecoder('utf-8',{fatal:true}).decode(raw);
      const cls=category(name,text),scope=cls==='quote'?'quote':cls==='feishu'?'feishu':'claude';
      const extracted=extract({id,kind:id==='F01'?'规则':'记忆',scope},text);
      const rules=extracted.rules.map(({line,topic,mode,anchor,restrictedUse,declared})=>({line,topic,mode,anchor,scope,restrictedUse,declared}));
      rows.push({id,stamp:mark,hash:digest,category:cls,scope,rules,skipped:extracted.skipped,limited:extracted.limitHit});
    }catch{rows.push({id,blocked:true})}
  }
  const again=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>/\.md$/i.test(e.name));
  const now=new Set(again.map(e=>e.name));
  if(again.length!==names.length||!names.every(e=>now.has(e.name)))throw Error('inventory changed');
  return {schema:1,rows};
}
