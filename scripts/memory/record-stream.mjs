// 可同时用于本机和 SSH 内存进程。每次只缓冲一条记录，超长行直接丢弃。
export function walkRecords(fs,fd,state,size,maxBytes,deadline,observe){
  const from=state.offset,end=Math.min(size,from+maxBytes);
  let pos=from,part=Buffer.alloc(0);
  while(pos<end&&Date.now()<deadline){
    const buf=Buffer.alloc(Math.min(128*1024,end-pos));
    const used=fs.readSync(fd,buf,0,buf.length,pos);
    if(used!==buf.length)throw Error('incomplete input');
    let i=0;
    while(i<buf.length){
      const nl=buf.indexOf(10,i),last=nl<0?buf.length:nl,len=last-i;
      if(!state.dropping&&len+part.length>131072){part=Buffer.alloc(0);state.dropping=true;}
      if(!state.dropping)part=part.length?Buffer.concat([part,buf.subarray(i,last)]):buf.subarray(i,last);
      if(nl<0){if(state.dropping)state.offset=pos+last;break;}
      state.lines++;
      if(!state.dropping)observe(state.lines,part);
      part=Buffer.alloc(0);state.dropping=false;
      state.offset=pos+nl+1;i=nl+1;
    }
    pos+=buf.length;
  }
  return {bytes:pos-from,complete:pos===size,partialLine:state.offset<size&&pos===size};
}
