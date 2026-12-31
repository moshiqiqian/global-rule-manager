import test from 'node:test'
import assert from 'node:assert/strict'
import {crc32,deflateRawSync} from 'node:zlib'
import {readOrdinaryZip} from '../../scripts/transfer/ordinary-zip.mjs'

function put(n,b=2){
 const d=Buffer.alloc(b);d.writeUIntLE(n,0,b);return d
}
const d=n=>put(n,4),pair=(tag,content)=>Buffer.concat([put(tag),put(content.length),content])
function zip(rows,comment=''){
 const local=[],central=[]
 let start=0
 for(const entry of rows){
  const name=Buffer.from(entry.name),original=Buffer.from(entry.original??entry.name)
  const extra=entry.extra??Buffer.alloc(0),x=entry.localExtra??extra
  const body=Buffer.from(entry.data??'正文'),crc=crc32(body),length=entry.length??body.length
  const method=entry.method??0,flags=entry.flags??(0x800|(entry.desc?8:0))
  const bytes=entry.compressed??(method===8?deflateRawSync(body):body)
  const common=[d(entry.crc??crc),d(entry.size??bytes.length),d(length)]
  const desc=entry.desc?Buffer.concat([...(entry.desc===16?[d(0x08074b50)]:[]),d(entry.dcrc??crc),d(bytes.length),d(body.length)]):Buffer.alloc(0)
  const block=Buffer.concat([d(0x04034b50),put(20),put(entry.localFlags??flags),put(entry.localMethod??method),d(0),
   ...(entry.desc?[d(0),d(0),d(0)]:[d(entry.localCRC??crc),d(entry.localSize??bytes.length),d(entry.localLength??body.length)]),
   put(original.length),put(x.length),original,x,bytes,desc])
  central.push(Buffer.concat([d(0x02014b50),put(0x314),put(20),put(flags),put(method),d(0),...common,put(name.length),put(extra.length),
   put(0),put(0),put(0),d(entry.attr??0),d(entry.offset??start),name,extra]))
  if(!entry.alias){local.push(block);start+=block.length}
 }
 const end=Buffer.concat(central),tail=Buffer.from(comment)
 return Buffer.concat([...local,end,d(0x06054b50),d(0),put(rows.length),put(rows.length),d(end.length),d(start),put(tail.length),tail])
}
const safe={name:'保留/甲.md',method:8,data:'独立资料'}
test('普通 ZIP 在解压和去前缀前核完整名，不能用选根隐去分域前缀',()=>{
 const ordinary={name:'codex/演示/说明.md',data:'允许'}
 const {files,skipped}=readOrdinaryZip(zip([ordinary,
  {name:'存量/AI管家/对话完整记录/codex/空.txt',method:8,compressed:Buffer.alloc(0),data:''},
  {name:'其他/自动任务/common/占位.txt',data:''}]))
 assert.deepEqual(files.map(x=>x.name),[ordinary.name])
 assert.deepEqual(skipped.map(x=>x.reason),Array(2).fill('分域资料不作普通来源'))
})
function blocked(...rows){
 const input=zip([safe,...rows])
 const expected=Buffer.from(input)
 const {files,skipped}=readOrdinaryZip(input)
 assert.deepEqual(files,[{name:safe.name,data:Buffer.from(safe.data)}])
 assert.deepEqual(skipped.map(r=>r.index),rows.map((_,i)=>i+1))
 assert.ok(skipped.every(r=>r.reason.length>0&&!r.reason.includes('.md')))
 assert.deepEqual(input,expected)
}

test('纯内存读取，ASCII 无标、带标中文、目录与描述符均核对',()=>{
 const rows=[
  {name:'first.txt',data:'x',flags:0},
  {name:'对照/',attr:16,data:''},
  {name:'对照/名字.md',data:'混合',method:8,desc:16},
  {name:'plain.log',method:8,flags:8,desc:12,data:''},
  {name:'deeper/z.txt',desc:12,data:'保留空格  '}]
 const bytes=zip(rows,'comment')
 const {files,skipped}=readOrdinaryZip(bytes)
 assert.deepEqual(files,rows.filter(r=>r.attr!==16).map(r=>({name:r.name,data:Buffer.from(r.data)})))
 assert.deepEqual(skipped,[])
 bytes.fill(0);assert.equal(files[0].data.toString(),'x')
})
test('缺编码中文与非法 UTF-8 不猜，原始名称或标志矛盾保留独立成员',()=>{
 blocked({name:'无标记.md',flags:0},{name:Buffer.from([0xc0,0x80])},{name:'A.md',original:'B.md'},
  {name:'C.md',localFlags:0},{name:'D.md',flags:1},{name:'E.md',method:93},{name:'F.md',method:8,localMethod:0})
})
test('大小写、Unicode NFC/NFD、Windows 尾点尾空及路径别名两侧皆停',()=>{
 for(const [a,b] of [['a.md','A.MD'],['é.txt','e\u0301.txt'],['d/x','d/X. '],['file','file:ads'],['path/x','path\\X'],['A.txt','Ａ.txt'],['a','a']])
  blocked({name:a},{name:b})
 blocked({name:'中央.md',original:'实际.md'},{name:'实际.md'},{name:'中央.md'})
})
test('目录和文件冲突、联接、符号链接、保留名及外部路径拒绝',()=>{
 blocked({name:'a'},{name:'a/b.md'},{name:'a/c/z'},{name:'b/',data:'',attr:16},{name:'b'},
  {name:'c',attr:0xa1ff0000},{name:'d',attr:0x400},{name:'../e.md'},{name:'C:/x'},
  {name:'COM1.txt'},{name:'NUL .log'},{name:'/unc'},{name:'n/../o'},{name:'conin$'},{name:'m//n'})
})
test('校验值、长度、Deflate 尾随数据与描述符冲突逐项拒绝',()=>{
 blocked({name:'a.md',crc:0},{name:'b.md',crc:0,localCRC:0},{name:'c.md',localLength:8},{name:'d.md',size:5},
  {name:'h.md',method:8,compressed:Buffer.concat([deflateRawSync(Buffer.from('正文')),Buffer.from('x')])},
  {name:'e.md',method:8,desc:16,dcrc:0},{name:'g.md',method:8,desc:12,dcrc:0},
  {name:'f.md',method:8,data:'a',compressed:deflateRawSync(Buffer.alloc(1024*1024))})
})
test('受限成员和错误备用名称不能挤掉独立项',()=>{
 const alt=pair(0x7075,Buffer.concat([Buffer.from([1]),d(crc32('a')),Buffer.from('b')]))
 blocked({name:'a',extra:alt},{name:'b'},{name:'c',extra:pair(0x756e,Buffer.alloc(8))},
  {name:'z',length:17*1024*1024,localLength:17*1024*1024})
})
test('部分专用包、原名冲突与备用名均不可降级成普通目录',()=>{
 for(const row of [{name:'snapshot.json'},{name:'manifest.json',crc:1},{name:'..\\MANIFEST.JSON.'},
  {name:'other.txt',original:'Snapshot.json'},{name:'personal/SNAPSHOT.JSON'},
  {name:'ok',extra:pair(0x7075,Buffer.concat([Buffer.from([1]),d(crc32('ok')),Buffer.from('manifest.json')]))}])
  assert.throws(()=>readOrdinaryZip(zip([safe,row])),/专用/)
})
test('原始偏移重复时停用同一成员，目录越界、重叠、截断和多卷整拒',()=>{
 const same={name:'first.md',data:'A'}
 const {files,skipped}=readOrdinaryZip(zip([same,{...same,offset:0,alias:true},safe]))
 assert.equal(files.length,1);assert.equal(files[0].name,safe.name)
 assert.deepEqual(skipped.map(x=>x.index),[0,1])
 const ok=zip([safe]),multi=Buffer.from(ok),bad=Buffer.from(ok)
 multi.writeUInt16LE(1,ok.length-18)
 bad.writeUInt32LE(0xffffffff,ok.length-6)
 for(const input of [Buffer.alloc(1),multi,bad,ok.subarray(0,-1),Buffer.concat([ok,Buffer.from('x')]),
  zip([safe,{name:'bad.md',offset:2}]),zip([{name:'z',size:1,localSize:2},safe])])
  assert.throws(()=>readOrdinaryZip(input))
})
