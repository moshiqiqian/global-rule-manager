import {crc32} from 'node:zlib'
import {ensure,sha} from '../engine/roots.mjs'
const word=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b}
const long=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const join=Buffer.concat
const max=256*1024*1024
// Canonical stored ZIP with two fixed members. No extraction of user-supplied paths.
export function pack(snapshot){
 const bytes=Buffer.from(JSON.stringify(snapshot))
 ensure(bytes.length<max,'本版上限 256 MiB，未生成部分包')
 const manifest=Buffer.from(JSON.stringify({format:'keeper-offline',version:1,sha256:sha(bytes),size:bytes.length}))
 const files=[],index=[]
 let pos=0
 for(const [name,b] of [['snapshot.json',bytes],['manifest.json',manifest]]){
  const f=Buffer.from(name),common=join([word(20),word(0),word(0),word(0),word(33),long(crc32(b)),long(b.length),long(b.length),word(f.length),word(0)])
  const record=join([long(0x04034b50),common,f,b])
  files.push(record)
  index.push(join([long(0x02014b50),word(20),common,word(0),word(0),word(0),long(0),long(pos),f]))
  pos+=record.length
 }
 const directory=join(index)
 return join([...files,directory,long(0x06054b50),word(0),word(0),word(2),word(2),long(directory.length),long(pos),word(0)])
}
export function unpack(bytes){
 ensure(bytes.length>43&&bytes.length<max+1024&&bytes.readUInt32LE(0)===0x04034b50,'离线 ZIP 格式或大小无效')
 const end=43+bytes.readUInt32LE(18)
 ensure(end<bytes.length,'ZIP 截断')
 const snapshot=JSON.parse(bytes.subarray(43,end).toString())
 ensure(pack(snapshot).equals(bytes),'ZIP 目录或内容校验失败')
 return snapshot
}
