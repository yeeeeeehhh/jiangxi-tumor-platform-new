/* FR-14 / A.8 画像时间线回归测试（linkedom，不启动浏览器）。 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {parseHTML}=require('linkedom');
const parsed=parseHTML('<!doctype html><html><head></head><body><div id="pageContainer"></div></body></html>');
const document=parsed.document;
class FixedDate extends Date{constructor(...a){super(...(a.length?a:['2026-10-30T12:00:00+08:00']))}static now(){return new FixedDate().getTime()}}
const window={document,__SP_TEST__:true,innerWidth:1440,innerHeight:960};
window.scrollTo=()=>{};
const context=vm.createContext({window,document,Date:FixedDate,console,setTimeout,clearTimeout,toast(){}});
for(const name of ['portrait-transfers.js','portrait-cost.js','specialty-portrait.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,name),'utf8'),context,{filename:name});
const api=window.__SP_TEST__;
let checks=0;
function check(name,fn){fn();checks++;console.log('PASS '+name)}
function cloneEvent(id){return JSON.parse(JSON.stringify(api.tumorEvents().find(e=>e.id===id)))}
function nodesOf(e){api.spTimeline(e);return window._spTlNodes[api.spPatientKey(e)]||[]}
function plain(v){return JSON.parse(JSON.stringify(v))}

check('TE001 只展示七类诊疗节点、单一图例与主色，不含检查检验/死亡/首诊/来源可信度',()=>{
 const e=cloneEvent('TE001'),html=api.spTimeline(e),nodes=window._spTlNodes[api.spPatientKey(e)];
 assert.deepEqual(plain(nodes.map(n=>n.d+'|'+n.type+'|'+n.c)),[
  '2026-02-02|确诊|确诊 · 肺腺癌 III期',
  '2026-02-05|手术|手术 · 右肺上叶切除术 + 系统性淋巴结清扫（南昌市第一医院）',
  '2026-03-01|系统治疗|系统治疗 · 培美曲塞 + 顺铂（辅助化疗 4 周期）（南昌市第一医院）',
  '2026-04-01|系统治疗|系统治疗 · 培美曲塞 + 顺铂（辅助化疗 4 周期）（江西省肿瘤医院）',
  '2026-04-01|治疗机构变化|治疗机构变化 · 南昌市第一医院 → 江西省肿瘤医院',
  '2026-05-04|治疗机构变化|治疗机构变化 · 江西省肿瘤医院 → 南昌市第一医院',
  '2026-08-25|末次随访|末次随访 · 随访中'
 ]);
 assert.equal((html.match(/sp-tl-legend/g)||[]).length,1);
 assert.ok(html.includes('>诊疗节点</span>'));
 for(const banned of ['检查检验（影像/检验）','>死亡<','首诊','最近随访','来源系统','可信度','sp-conf','sp-tl-src','sp-tl-exam','sp-tl-ref','sp-tl-death','sp-flow-strip'])assert.ok(!html.includes(banned),banned);
 assert.equal((html.match(/class="sp-tl-item"/g)||[]).length,7);
 assert.ok(!html.includes('NaN'));
});

check('按实例 ID＋机构合并疗程，缺实例 ID 时逐执行事实保留并标注未分组，不按名称或日期猜测',()=>{
 const e=cloneEvent('TE001');
 e.diagDate='2026-01-25';e.stageDate='2026-01-08';e.lastFu='';e.followStatus='';e.treatmentVisits=[];e.followups=[];
 e.treatments=[
  {recordId:'S0',mode:'手术',plan:'CT引导下穿刺活检',executedAt:'2026-01-05',hospital:'甲医院',status:'已完成'},
  {recordId:'S1',mode:'手术',plan:'肿瘤切除术',executionId:'OP-1',executedAt:'2026-01-20',hospital:'甲医院',status:'已完成'},
  {recordId:'S2',mode:'手术',plan:'肿瘤切除术＋淋巴结清扫',executionId:'OP-1',executedAt:'2026-01-20',hospital:'甲医院',status:'已完成'},
  {recordId:'R0',mode:'放疗',plan:'计划放疗',executedAt:'2026-02-01',hospital:'甲医院',status:'计划'},
  {recordId:'R1',mode:'放疗',plan:'IMRT',courseInstanceId:'RT-1',executedAt:'2026-02-10',hospital:'甲医院',status:'已执行'},
  {recordId:'R2',mode:'放疗',plan:'IMRT',courseInstanceId:'RT-1',executedAt:'2026-02-11',hospital:'甲医院',status:'已执行'},
  {recordId:'R3',mode:'放疗',plan:'IMRT',courseInstanceId:'RT-1',executedAt:'2026-02-12',hospital:'乙医院',status:'已执行'},
  {recordId:'C0',mode:'化疗',plan:'方案A',executedAt:'2026-03-01',hospital:'甲医院',status:'已取消'},
  {recordId:'C1',mode:'化疗',plan:'方案A',courseInstanceId:'TX-1',executedAt:'2026-03-02',hospital:'甲医院',status:'已执行'},
  {recordId:'C2',mode:'化疗',plan:'方案A',courseInstanceId:'TX-1',executedAt:'2026-03-03',hospital:'甲医院',status:'已执行'},
  {recordId:'C3',mode:'化疗',plan:'方案A',courseInstanceId:'TX-2',executedAt:'2026-03-02',hospital:'甲医院',status:'已执行'},
  {recordId:'C4',mode:'靶向',plan:'方案A',executedAt:'2026-03-02',hospital:'甲医院',status:'已执行'},
  {recordId:'C5',mode:'免疫',plan:'方案A',courseInstanceId:'TX-1',executedAt:'2026-03-04',hospital:'甲医院',status:'已执行'},
  {recordId:'C6',mode:'免疫',plan:'方案A',courseInstanceId:'TX-1',executedAt:'2026-03-05',hospital:'乙医院',status:'已执行'},
  {recordId:'T1',mode:'介入',plan:'TACE',executedAt:'2026-04-01',hospital:'乙医院',status:'已执行'},
  {recordId:'X1',mode:'化疗',plan:'方案B',executedAt:'2026-12-01',hospital:'甲医院',status:'已执行'}
 ];
 const nodes=nodesOf(e),list=nodes.map(n=>n.d+'|'+n.type+'|'+n.c+(n.ungrouped?'|未分组':''));
 assert.ok(list.includes('2026-01-25|确诊|确诊 · 肺腺癌 III期'));
 assert.ok(list.includes('2026-01-20|手术|手术 · 肿瘤切除术（甲医院）'));
 assert.ok(list.includes('2026-02-10|放疗|放疗 · IMRT（甲医院）'));
 assert.ok(list.includes('2026-02-12|放疗|放疗 · IMRT（乙医院）'));
 assert.ok(list.includes('2026-03-02|系统治疗|系统治疗 · 方案A（甲医院） · 未分组|未分组'));
 assert.ok(list.includes('2026-04-01|其他抗肿瘤治疗|其他抗肿瘤治疗 · TACE（乙医院） · 未分组|未分组'));
 assert.ok(!list.some(x=>x.includes('穿刺活检')),'单纯诊断性活检不得作为手术节点');
 assert.ok(!list.some(x=>x.includes('计划放疗')||x.includes('已取消')||x.includes('2026-12-01')),'非实际、已取消、超截止日不得生成节点');
 assert.equal(nodes.filter(n=>n.type==='手术').length,1);
 assert.equal(nodes.filter(n=>n.type==='放疗').length,2);
 assert.equal(nodes.filter(n=>n.type==='系统治疗').length,4);
 assert.equal(nodes.filter(n=>n.type==='系统治疗'&&n.ungrouped).length,1,'同实例下化疗与免疫合并；缺实例ID的单次执行才标注未分组');
 assert.equal(nodes.filter(n=>n.type==='系统治疗'&&!n.ungrouped&&n.c.includes('甲医院')).length,2,'同方案同机构多周期及联合化疗免疫合并为1条');
 assert.equal(nodes.filter(n=>n.type==='其他抗肿瘤治疗').length,1);
 assert.ok(nodes.findIndex(n=>n.type==='手术')<nodes.findIndex(n=>n.type==='确诊'),'先治疗后登记确诊按真实日期，治疗在前');
});

check('末次随访只取最后一条有效记录，死亡后保留；无有效随访不补节点，空数据不报错',()=>{
 const e=cloneEvent('TE001');
 e.lastFu='2026-07-01';e.followStatus='随访中';
 e.followups=[{date:'2026-05-01',status:'随访中'},{date:'2026-09-01',status:'失访'},{date:'2026-10-01',status:'计划随访'},{date:'2026-11-01',status:'随访中'},{date:'bad',status:'随访中'}];
 e.treatments=[];e.treatmentVisits=[];
 let nodes=nodesOf(e);
 assert.deepEqual(plain(nodes.map(n=>n.type)),['确诊','末次随访']);
 assert.equal(nodes[1].d,'2026-09-01');assert.ok(nodes[1].c.includes('失访'));
 e.followups=[];e.lastFu='';e.followStatus='';nodes=nodesOf(e);
 assert.deepEqual(plain(nodes.map(n=>n.type)),['确诊']);
 e.treatments=[];e.diagDate='';e.tConfirm='';e.stageDate='';e.diag='';
 const html=api.spTimeline(e);
 assert.ok(html.includes('暂无有效诊疗节点'));assert.equal((html.match(/class="sp-tl-item"/g)||[]).length,0);
});

check('超过首批 100 条可逐批加载至全部节点，序号稳定无重复遗漏',()=>{
 const e=cloneEvent('TE001');
 e.treatments=Array.from({length:501},(_,i)=>({recordId:'OP-'+i,mode:'手术',plan:'肿瘤切除术',executedAt:'2026-06-01',hospital:'甲医院',status:'已完成'}));
 e.treatmentVisits=[];e.followups=[];e.lastFu='';e.followStatus='';
 const pid=api.spPatientKey(e),html=api.spTimeline(e);
 document.getElementById('pageContainer').innerHTML=html;
 const nodes=window._spTlNodes[pid];assert.equal(nodes.length,502);
 const list=document.getElementById('spTlList_'+pid);
 assert.equal(list.querySelectorAll('.sp-tl-item').length,100);
 assert.ok(document.getElementById('spTlMore_'+pid).textContent.includes('已显示 100 / 共 502 条'));
 window._spTlMore(pid);assert.equal(list.querySelectorAll('.sp-tl-item').length,200);
 window._spTlMore(pid);assert.equal(list.querySelectorAll('.sp-tl-item').length,300);
 window._spTlMore(pid);assert.equal(list.querySelectorAll('.sp-tl-item').length,400);
 window._spTlMore(pid);assert.equal(list.querySelectorAll('.sp-tl-item').length,500);
 window._spTlMore(pid);assert.equal(list.querySelectorAll('.sp-tl-item').length,502);
 assert.equal(document.getElementById('spTlMore_'+pid),null);
 const seq=Array.from(list.querySelectorAll('.sp-tl-item')).map(el=>Number(el.getAttribute('data-i')));
 assert.deepEqual(seq,Array.from({length:502},(_,i)=>i));
});

check('回溯与导出沿用诊疗节点口径，不再引用来源系统、可信度、死亡或首诊',()=>{
 const e=cloneEvent('TE001');const pid=api.spPatientKey(e);
 document.getElementById('pageContainer').innerHTML=api.spTimeline(e);
 window._spTlTrace(pid);
 const chain=document.querySelector('.sp-tl-chain');
 assert.ok(chain&&chain.textContent.includes('回溯链'));
 assert.ok(!/死亡|首诊|最近随访/.test(chain.textContent));
 assert.equal(document.querySelectorAll('#spTlList_'+pid+' .sp-tl-item.sp-tl-trace').length,7);
 const src=fs.readFileSync(path.join(__dirname,'specialty-portrait.js'),'utf8');
 assert.ok(!/_spTlExportPdf[\s\S]{0,1800}nd\.src|_spTlExportPdf[\s\S]{0,1800}nd\.conf/.test(src));
 assert.ok(!/_spTlExport=function[\s\S]{0,600}nd\.src|_spTlExport=function[\s\S]{0,600}nd\.conf/.test(src));
});

console.log(checks+' timeline DOM checks passed.');
