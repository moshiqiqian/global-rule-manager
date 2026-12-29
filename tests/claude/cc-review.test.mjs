import test from 'node:test';
import assert from 'node:assert/strict';
import {posix as path} from 'node:path';
import {hash} from '../../scripts/engine/core.mjs';
import {extract} from '../../scripts/engine/policy.mjs';
import {inspectShared} from '../../scripts/claude/cc-memory-worker.mjs';
import {normalize,reviewShared} from '../../scripts/claude/cc-review.mjs';

// 用内存中的目录和文件描述符模拟 Linux 主机。测试不接触用户资料和网络。
function fixture(input){
  const root='/home/test',uid=1001,dir=root+'/.claude/projects/-home-test/memory';
  const files=new Map(Object.entries(input).map(([name,text],i)=>[name,{
    bytes:Buffer.from(text),ino:BigInt(i+1),stamp:1n,links:1n,owner:BigInt(uid)
  }]));
  const opened=[];
  const stat=f=>({isFile:()=>true,nlink:f.links,uid:f.owner,size:f.size??BigInt(f.bytes.length),
    dev:1n,ino:f.ino,mtimeNs:f.stamp,ctimeNs:f.stamp});
  const fs={
    constants:{O_RDONLY:0},realpathSync:{native:p=>p},
    readdirSync(p){assert.equal(p,dir);return [...files].map(([name,f])=>({name,isFile:()=>!f.link}))},
    lstatSync(p){return path.dirname(p)===dir?stat(files.get(path.basename(p))):{isDirectory:()=>true,uid}},
    openSync(p){opened.push(path.basename(p));return files.get(path.basename(p))},
    fstatSync:stat,closeSync(){},
    readSync(fd,out,pos,n){return fd.bytes.copy(out,pos,pos,pos+n)}
  };
  return {files,opened,scan:(prior,deadline)=>inspectShared({fs,path,root,hash,extract,uid},prior,deadline)};
}

test('CC 共享记忆按主题和缩进的元数据分类，索引只核对指纹，输出不含原文',()=>{
  const f=fixture({'MEMORY.md':'@rule ui allow','feishu-conversation-rules.md':'# 对话',
    'alpha.md':'---\n  type: feedback\n  description: 航班处理\n---\n',
    'beta.md':'---\n  type: "user"\n---\n@rule ui ask\n禁止使用 Computer Use 处理密码 private-marker',
    'gamma.md':'---\n  type: feedback\n---\n','skip.txt':'@rule ui deny'});
  const data=f.scan(),rows=normalize(data),s=reviewShared(rows);
  assert.equal(s.files,5);assert.equal(s.checked,5);
  for(const k of ['index','quote','preference','feedback','feishu'])assert.equal(s.categories[k],1);
  assert.equal(rows.find(x=>x.id==='F01').scope,'feishu');
  assert.equal(rows.find(x=>x.category==='quote').scope,'quote');
  assert.equal(s.skipped,1);assert.equal(s.signals,1);assert.equal(s.findings.length,0);
  assert.doesNotMatch(JSON.stringify(data),/beta\.md|private-marker|航班处理|@rule/);
  assert(!f.opened.includes('skip.txt'));
});

test('CC 跨文件矛盾具有稳定证据编号，行号变动不生成新事项，内容变动触发局部重读',()=>{
  const f=fixture({'a.md':'@rule ui allow','b.md':'@rule ui deny'});
  const rows=normalize(f.scan()),summary=reviewShared(rows);
  assert.equal(summary.findings.length,1);
  const x=summary.findings[0];
  assert.equal(x.kind,'明确矛盾');assert.equal(x.topic,'ui');
  assert.deepEqual(new Set(x.refs.map(y=>y.id)),new Set(rows.map(y=>y.id)));
  f.opened.length=0;
  const cached=f.scan(rows);
  assert(cached.rows.every(r=>r.reused));assert.deepEqual(normalize(cached,rows),rows);assert.deepEqual(f.opened,[]);
  const b=f.files.get('b.md');
  b.bytes=Buffer.from('\n@rule ui deny');b.stamp++;
  const changed=normalize(f.scan(rows),rows),moved=reviewShared(changed).findings[0];
  assert.deepEqual(f.opened,['b.md']);assert.equal(moved.id,x.id);assert(moved.refs.some(r=>r.line===2));
  f.files.delete('b.md');
  assert.equal(reviewShared(normalize(f.scan(changed),changed)).findings.length,0);
});

test('CC 核验拒绝未验证的缓存、重复来源、异常分类、模式和行号',()=>{
  const f=fixture({'a.md':'@rule ui ask'}),data=f.scan(),rows=normalize(data);
  const r=rows[0],rule=r.rules[0],cached=f.scan(rows);
  const reject=(list,prior=[])=>assert.throws(()=>normalize({schema:1,rows:list},prior),/invalid inventory/);
  reject(cached.rows);reject([{...cached.rows[0],hash:'a'.repeat(64)}],rows);
  reject([r,r]);reject([{...r,id:'../outside'}]);reject([{...r,category:'constructor'}]);
  reject([{...r,scope:'quote'}]);reject([{...r,stamp:'1/1/1048577/3'}]);
  for(const invalid of [{topic:'unknown-topic'},{mode:'__proto__'},{line:0},{line:3.5},{anchor:'raw'},{declared:'untrusted'}])
    reject([{...r,rules:[{...rule,...invalid}]}]);
  assert.deepEqual(normalize({schema:1,rows:[{...r,extra:'private'}]}),rows);
});

test('CC 核验拒绝链接、非本人文件、超限及无效编码，避免误报完整覆盖',()=>{
  const f=fixture({'a.md':'','b.md':'','c.md':'','d.md':'','e.md':Buffer.from([255]),'ok.md':'# 资料'});
  f.files.get('a.md').link=true;f.files.get('b.md').links=2n;
  f.files.get('c.md').owner=0n;f.files.get('d.md').size=1048577n;
  const summary=reviewShared(normalize(f.scan()));
  assert.deepEqual(f.opened,['e.md','ok.md']);
  assert.equal(summary.files,6);assert.equal(summary.checked,1);assert.equal(summary.blocked,5);
  assert.throws(()=>f.scan([],0),/timeout/);
});
