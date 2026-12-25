// 本函数同时用于服务器上的身份核对和消息筛选。标签必须由真实通道元数据佐证。
export function parseChannelMessage(e,{id,cwd,key,hash}){
  if(e?.sessionId!==id||e.cwd!==cwd||e.type!=='user'||e.message?.role!=='user'||e.isMeta!==true||
    e.isSidechain||e.isCompactSummary||e.toolUseResult||e.origin?.kind!=='channel'||e.origin?.server!=='feishu'||
    typeof e.timestamp!=='string'||!Number.isFinite(Date.parse(e.timestamp))||typeof e.message.content!=='string')return null;
  const envelope=e.message.content.trim();
  if(envelope.length>65536)return null;
  const m=envelope.match(/^<channel\s+([^>\r\n]{1,1024})>([\s\S]*)<\/channel>$/i);
  if(!m||/<\/?channel(?:\s|>)/i.test(m[2]))return null;
  const attributes=Object.create(null);
  let fields=m[1].trim();
  while(fields){
    const kv=fields.match(/^(source|chat_id|message_id|user|chat_type|ts|parent_id)="([^"<>\r\n]{0,140})"(?:\s+|$)/);
    if(!kv||Object.hasOwn(attributes,kv[1]))return null;
    attributes[kv[1]]=kv[2];
    fields=fields.slice(kv[0].length);
  }
  const {source,chat_id:room,user:actor,chat_type:kind,message_id:message}=attributes;
  if(attributes.parent_id&&!/^om_[a-zA-Z0-9_-]{8,80}$/.test(attributes.parent_id))return null;
  if(source!=='feishu'||kind!=='group'||!/^oc_[a-f0-9]{32}$/.test(room)||!/^ou_[a-f0-9]{32}$/.test(actor)||
     !/^om_[a-zA-Z0-9_-]{8,80}$/.test(message))return null;
  // 房间和发件人只在服务器内存中参与比对。返回本机的联合指纹只对这一个会话有效。
  return {room,actor,message,channelKey:hash(['feishu-v1',key,room,actor].join('\0')),text:m[2].trim()};
}
