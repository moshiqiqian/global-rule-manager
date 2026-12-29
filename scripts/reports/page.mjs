// 只嵌入来源目录的公开字段。页面无需浏览器权限或后端服务。
export function renderPage(data,expanded=false){
  const payload=JSON.stringify(data).replace(/</g,'\\u003c').replace(/&/g,'\\u0026');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>规则族谱 · 全局规则中心</title>
<style>
:root{--ink:#172d32;--muted:#536d70;--sea:#10665b;--soft:#e3f2ea;--edge:#d7e2de;--paper:#f5f7f3;--warm:#9b5214}
*{box-sizing:border-box}body{margin:0;color:var(--ink);font:15px/1.65 "Microsoft YaHei UI","PingFang SC",sans-serif;background:var(--paper)}
main{max-width:1320px;margin:auto;padding:0 4% 45px}header{display:flex;align-items:center;justify-content:space-between;padding:21px 0 19px;border-bottom:1px solid var(--edge);gap:15px;flex-wrap:wrap}
.brand{font-weight:700;letter-spacing:1px;display:flex;gap:12px;align-items:center}.stamp{background:var(--sea);border-radius:11px;padding:7px;line-height:0}
a{color:var(--sea);text-underline-offset:4px}nav{display:flex;gap:20px;flex-wrap:wrap;font-size:14px}
.hero{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:30px 0;flex-wrap:wrap}h1{font-size:36px;margin:0 0 4px;letter-spacing:2px}p{margin:0;color:var(--muted)}
.stats{display:flex;gap:0;flex-wrap:wrap}.num{padding:0 18px;border-left:1px solid var(--edge);color:var(--muted);font-size:13px}.num b{display:block;font-size:27px;line-height:1.35;color:var(--ink);font-variant-numeric:tabular-nums}
button,input,select{font:inherit;color:inherit}button,select{cursor:pointer}button{background:none;border:0;padding:0}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #42a398;outline-offset:3px}
.panel{background:#fff;border:1px solid var(--edge);border-radius:16px}.controls{display:flex;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap}
select,input{max-width:100%;border:1px solid #c9d9d4;border-radius:9px;background:white;padding:10px 13px}input{flex:1;min-width:180px}
.plain{padding:8px;color:var(--sea);font-weight:600}.grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(280px,1fr);gap:20px;align-items:start}
aside{position:sticky;top:16px;padding:24px;overflow-wrap:anywhere}h2{margin:8px 0 12px;font-size:22px}h3{font-size:14px;margin:18px 0 5px;color:var(--muted)}.head{display:flex;align-items:center;justify-content:space-between;padding:14px 21px;border-bottom:1px solid var(--edge);font-size:14px;color:var(--muted)}
#tree{padding:8px 14px 18px}ul{list-style:none;padding:0;margin:0}li ul{border-left:1px solid #ccded5;margin-left:15px;padding-left:16px}
.row{position:relative;display:flex;gap:2px;align-items:stretch;border-radius:9px;margin:3px 0;padding:4px 9px 4px 0}
li ul .row:before{content:"";position:absolute;left:-16px;top:50%;width:14px;border-top:1px solid #ccded5}
.row:hover{background:#f4f8f5}.row.active{background:var(--soft);box-shadow:inset 3px 0 var(--sea)}.toggle{width:32px;flex-shrink:0;color:#387c73;font-size:18px}.item{display:flex;align-items:center;text-align:left;justify-content:space-between;flex:1;min-width:0;gap:10px;padding:8px 0}
.name{font-weight:600;overflow-wrap:anywhere}.sub{display:block;font-size:12px;color:var(--muted);font-weight:400}.badge{display:inline-block;background:#eef2f4;border-radius:6px;padding:3px 8px;font-size:12px;color:#465861;white-space:nowrap}.ready{background:#e7f6ec;color:#21664e}.offline,.blocked,.missing,.restricted{color:var(--warm);background:#fff2df}
code{display:block;background:#f3f6f5;padding:11px;border-radius:8px;font:13px/1.65 Consolas,"Microsoft YaHei",monospace;white-space:pre-wrap;word-break:break-word}
.crumb{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}.link{color:var(--sea);font-weight:600;text-align:left;text-decoration:underline;text-underline-offset:4px}.notice{padding:14px;background:#f4f7ef;border-radius:8px;margin-top:18px;font-size:13px;color:#3c5b52}
footer{font-size:13px;color:var(--muted);margin-top:20px}#empty{padding:30px}.close{display:none}
@media(max-width:830px){.grid{grid-template-columns:1fr}aside{position:static}.hero{padding:18px 0}.num{padding:0 10px}h1{font-size:30px}.controls{gap:7px}select{font-size:14px;flex:1}input{flex-basis:95%}li ul{margin-left:10px;padding-left:10px}li ul .row:before{left:-10px;width:9px}.item{font-size:14px;gap:3px}#tree{padding:6px}aside.open{position:fixed;bottom:0;top:auto;left:2%;right:2%;max-height:72vh;overflow:auto;z-index:4;box-shadow:0 -8px 45px #152e3238}.close{display:block;float:right;text-decoration:underline}}
@media print{body,main{background:white}nav,.controls,.close,aside{display:none}.grid{display:block}.row{break-inside:avoid}}
#reviews{padding:14px 18px;margin-bottom:18px;background:#fffaf0;border:1px solid #eadbc0;border-radius:12px}summary{cursor:pointer;font-weight:600;color:#804820}.case{margin-top:13px;padding-top:12px;border-top:1px solid #eadbc0}.case p{margin:5px 0}.case button{margin:0 14px 0 0;font-size:14px}.case span{font-size:12px;color:var(--muted)}.case strong{display:block}
</style></head><body><main>
<header><div class="brand"><span class="stamp"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.8"><path d="M12 6v5M5 16v-5h14v5"/><circle cx="12" cy="4" r="2.6"/><circle cx="5" cy="19" r="2.6"/><circle cx="19" cy="19" r="2.6"/></svg></span>全局规则中心</div>
<nav>${expanded?'<a href="reports/主动汇报.md">跨区主动汇报</a><a href="reports/CC共享记忆核验.md">CC 记忆核验</a>':''}<a href="INDEX.md">总索引</a><a href="management/全部对话.md">全部对话</a><a href="management/对话规则清单.md">对话规则清单</a><a href="../通用/定时任务清单.md">定时任务清单</a><a href="reports/conflicts/current.md">冲突报告</a><a href="reports/变更与到期.md">变更与到期</a><a href="reports/pending/current.md">待处理</a><a href="memory/对话经验与外置记忆.md">对话经验与外置记忆</a><a href="memory/candidates/current.md">记忆候选</a></nav></header>
<section class="hero"><div><h1>规则族谱</h1><p>查看每条规则从哪里来、适用于哪些对话。</p></div><div id="stats" class="stats"></div></section>
<p class="notice"><span id="server"></span> <a href="reports/服务器接入.md">核对服务器来源与行号</a></p>
<details id="reviews" hidden><summary id="summary"></summary></details>
<div class="controls"><input id="query" type="search" placeholder="查名称、编号、来源或路径" aria-label="搜索规则"><select id="group" aria-label="筛选范围"><option value="">全部范围</option></select><select id="filter" aria-label="筛选状态"><option value="">全部状态</option></select><button class="plain" id="reset">重置</button></div>
<div class="grid"><section class="panel"><div class="head"><span id="count" aria-live="polite"></span><button id="expand" class="plain">全部展开</button></div><div id="tree"></div></section>
<aside id="detail" class="panel" aria-live="polite"></aside></div>
<footer>此页是本地只读快照。展开分支可查看下级，点选节点可查看依据。上下级仅说明来源或适用关系，不自动授予权限。</footer>
<noscript>请通过总索引查阅静态清单。</noscript></main>
<script id="payload" type="application/json">`+payload+`</script><script>
'use strict';
const el=id=>document.getElementById(id),data=JSON.parse(el('payload').textContent),rows=data.rows,by=new Map(rows.map(r=>[r.id,r]));
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(name,fn,cls)=>{const b=make('button',name,cls);b.onclick=fn;return b};
const badge=r=>make('span',r.badge,'badge '+r.status);
const clicked=new Set(['G03','G01','G02','M01','F01','S02','C01']);
let selected='G03',allOpen=false;
el('server').textContent=data.server.text+data.server.details;
for(const [name,n] of [['登记节点',rows.length],['可查技能',data.enabled+data.server.plugins],['对话',data.sessions],['普通区待复核',data.issues??'—'],['记忆候选',data.memory??'—']]){const item=make('div',undefined,'num');item.append(make('b',n),name);el('stats').append(item)}
for(const [id,text] of data.groups)el('group').add(new Option(text,id));
for(const [id,text] of new Map(rows.map(r=>[r.status,r.badge])))el('filter').add(new Option(text,id));
function choose(id,open=true){selected=id;for(const p of by.get(id).anc)clicked.add(p);paint();if(open)el('detail').classList.add('open')}
if(data.pending.length){
 el('reviews').hidden=false;el('summary').textContent='普通区有 '+data.issues+' 项待复核，展开可追溯来源'+(data.issues>12?'（显示前 12 项）':'');
 for(const item of data.pending){
  const card=make('div',undefined,'case');
  card.append(make('strong',item.topic+' · '+item.kind),make('p',item.why+'。'+item.note));
  for(const r of item.refs)if(by.has(r.id))card.append(btn(r.label,()=>{el('query').value=el('group').value=el('filter').value='';choose(r.id);el('detail').scrollIntoView({block:'nearest'})},'link'));
  card.append(make('span',item.id));el('reviews').append(card)
 }
}
function detail(r){
 const d=el('detail');d.replaceChildren(btn('收起',()=>d.classList.remove('open'),'close'),badge(r),make('h2',r.n),make('p',r.t+' · '+r.why));
 const crumbs=make('div',undefined,'crumb');for(const p of r.anc){crumbs.append(btn(by.get(p).n,()=>{el('query').value=el('group').value=el('filter').value='';choose(p)},'link'),make('span','›'))}crumbs.append(make('b',r.n));
 d.append(make('h3','所属分支'),crumbs,make('h3','适用范围'),make('div',r.scope),make('h3','来源编号'),make('code',r.id));
 if(r.where)d.append(make('h3','来源位置'),make('code',r.where));
 if(r.v)d.append(make('h3','来源和版本'),make('div',r.owner+' · '+r.v));
 const notes={offline:'本次未能核验该服务器来源，仅显示登记路径。',registered:'仅有交接记录，尚未独立核实。',restricted:'按相应的会话或插件范围加载。两份报价原件可由所有对话按需查阅。',cache:'仅发现本机文件，未作为当前启用的规则参与比较。',blocked:'文件类型、大小、链接或插件登记未通过检查，已跳过。',group:'此项用于归类，请展开查看子项。',missing:'原位置不可用，不能据此判断规则已作废。'};
 d.append(make('div',notes[r.status]||'已确认文件位置。实际生效范围仍取决于所处对话和使用的技能。','notice'));
}
function paint(){
 const q=el('query').value.trim().toLowerCase(),g=el('group').value,f=el('filter').value,filtered=!!(q||g||f);
 const match=rows.filter(r=>(!g||r.g===g)&&(!f||r.status===f)&&[r.n,r.id,r.where,r.scope,r.owner,r.v,r.t].join(' ').toLowerCase().includes(q));
 const shown=new Set(match.flatMap(r=>[...r.anc,r.id]));
 if(!shown.has(selected)&&match.length)selected=match[0].id;
 const tree=el('tree');tree.replaceChildren();el('count').textContent='匹配 '+match.length+' / '+rows.length+' 个节点';
 el('expand').textContent=allOpen?'收起分支':'全部展开';el('expand').hidden=filtered;
 function build(parent){
  const ul=make('ul');for(const r of rows.filter(r=>r.p===parent&&shown.has(r.id))){
   const li=make('li'),line=make('div',undefined,'row'+(r.id===selected?' active':'')),has=rows.some(x=>x.p===r.id&&shown.has(x.id)),open=filtered||clicked.has(r.id);
   const t=has?btn(open?'−':'+',()=>{open?clicked.delete(r.id):clicked.add(r.id);allOpen=false;paint()},'toggle'):make('span','','toggle');
   if(has){t.setAttribute('aria-label',(open?'收起':'展开')+r.n);t.setAttribute('aria-expanded',String(open));if(filtered)t.disabled=true}
   const pick=btn('',()=>choose(r.id),'item'),name=make('span',r.n,'name');
   name.append(make('span',r.why+' · '+r.id,'sub'));pick.append(name,badge(r));line.append(t,pick);li.append(line);if(has&&open)li.append(build(r.id));ul.append(li)
  }return ul;
 }
 if(!match.length){tree.append(make('p','没有匹配的来源，请调整筛选。'));el('detail').replaceChildren(make('p','清空筛选后可查看全部分支。'));return}
 tree.append(build(''));detail(by.get(selected));
}
for(const k of ['query','filter','group'])el(k).oninput=()=>{el('detail').classList.remove('open');paint()};
el('expand').onclick=()=>{allOpen=!allOpen;clicked.clear();if(allOpen)rows.forEach(r=>clicked.add(r.id));else clicked.add('G03');paint()};
el('reset').onclick=()=>{el('query').value=el('filter').value=el('group').value='';el('detail').classList.remove('open');choose('G03',false)};
document.addEventListener('keydown',event=>{if(event.key==='Escape')el('detail').classList.remove('open')});
paint();
</script></body></html>`;
}
