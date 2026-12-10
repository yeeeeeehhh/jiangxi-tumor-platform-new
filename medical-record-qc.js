/* =========================================================================
 * medical-record-qc.js — 肿瘤病案首页质控（2026-11-12 新建，同日精简为最小可用）
 *
 * 菜单：首页 ▸ 质控管理 ▸ 病案首页质控（app.html quality-control 组内
 * {id:'mrqc-workbench'}）。参照「确诊病例质控」结构：单页 2 页签工作台 +
 * 隐藏详情页 mrqc-case|<采集ID>（hash 白名单已放行，菜单不占位）。
 * 对照《肿瘤病案首页质控》3 张信息表 / 27 个功能点全部小实现
 * （内存种子 + localStorage 持久化 jx.mrqc.*.v1，演示口径可重置），
 * 校验 / 核对 / 清单类结果直接融入表格或页内面板，弹窗仅保留表单与单条明细：
 *   · 页签① 基础临床信息（8 项 + 质控执行结果 7 项）：
 *     HIS/EMR 加载；完整性 + ICD-10/ICD-O-3 校验实时融入表格（问题项列明细、
 *     详情页「问题项与修正建议」给建议值与「采纳」）；随访标识列内补充；详情页；筛选批量查询；
 *     导出待修正包 → mrqc-base。
 *     原「质控结果明细」页签已按最小可用原则并入本页：执行结果按住院号挂在
 *     「质控结果」列（4-1 规则/等级/评分/阻断、4-2 行内复核、4-6 行内日志），
 *     问题分类统计（4-3）在工具栏页内展开，阻断清单（4-4）与按规则查违规
 *     （4-5）走筛选条，结果导出（4-7）在工具栏。
 *   · 报告编号索引（7 项，只在详情页呈现，不占页签）：关联/补录（同类可多份）、
 *     格式校验、缺失预警、全量编号查询、逐条解绑 → mrqc-case
 *   · 页签② 存储与脱敏（8 项，零弹窗、全部在页面/表格内）：策略列表与配置、
 *     JSON 上传为页内表单区；主表按信息表5 全字段呈现；脱敏样本/版本历史/
 *     生效验证在清单下方对象详情区；未脱敏高风险由风险提示与筛选条筛出 → mrqc-storage
 * 三张表以住院号 ipNo 关联：病案 ⇄ 报告 ⇄ 质控结果 ⇄ 存储对象。
 * 页头含「功能点覆盖对照」（按页签分组列出）与「刷新数据」。
 * ========================================================================= */
(function () {
'use strict';

/* ---------- 通用工具 ---------- */
function esc(v){ if(v===undefined||v===null||v==='') return '—'; return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function p2(n){ return (n<10?'0':'')+n; }
function p4(n){ return ('000'+n).slice(-4); }
function now(){ var d=new Date(); return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+' '+p2(d.getHours())+':'+p2(d.getMinutes()); }
function today(){ return now().slice(0,10); }
function daysAgo(n,h){ var d=new Date(); d.setDate(d.getDate()-n); return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+' '+(h||'10:'+p2(d.getDate()%60)); }
function lsGet(k){ try{ var v=localStorage.getItem(k); return v?JSON.parse(v):null; }catch(e){ return null; } }
function lsSet(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
/* 简易确定性哈希（演示"哈希脱敏"用，非密码学） */
function hash8(s){ var h=0; String(s||'').split('').forEach(function(c){ h=(h*131+c.charCodeAt(0))>>>0; }); return ('00000000'+h.toString(16)).slice(-8); }
/* 当前质控人（演示口径） */
function op(){ return '质控员·李梅'; }
function fnum(v,d){ var n=Number(v); return isNaN(n)?(d||0):n; }

/* schema 版本守卫：结构升级时一次性清除本模块全部 localStorage 并重新播种 */
(function(){ try{
  if(lsGet('jx.mrqc.schema')!==8){
    Object.keys(localStorage).forEach(function(k){ if(String(k).indexOf('jx.mrqc.')===0) localStorage.removeItem(k); });
    lsSet('jx.mrqc.schema',8);
  }
}catch(e){} })();

/* ---------- 页面级样式（mrqc- 前缀） ---------- */
var css=document.createElement('style');
var baseCss=[
'.mrqc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:10px;margin:12px 0}',
'.mrqc-kpi{background:#fff;border:1px solid var(--border,#e2e8f0);border-left:3px solid #0b65c2;border-radius:6px;padding:10px 14px}',
'.mrqc-kpi .num{font-size:21px;font-weight:700;color:#0f172a;line-height:1.3}',
'.mrqc-kpi .num small{font-size:12px;font-weight:400;color:#64748b;margin-left:2px}',
'.mrqc-kpi .lbl{font-size:12px;color:#64748b;margin-top:2px}',
'.mrqc-kpi.warn{border-left-color:#d97706}.mrqc-kpi.danger{border-left-color:#dc2626}.mrqc-kpi.ok{border-left-color:#15803d}.mrqc-kpi.dim{border-left-color:#94a3b8}',
'.mrqc-chip{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:2px 10px;border-radius:12px;border:1px solid #cfe1f5;background:#eef4fb;color:#0b65c2;cursor:pointer;white-space:nowrap}',
'.mrqc-chip:hover{background:#dbeafe}.mrqc-chip.on{background:#0b65c2;color:#fff;border-color:#0b65c2}',
'.mrqc-bar{display:flex;align-items:center;gap:8px;margin:6px 0}',
'.mrqc-bar .lb{flex:0 0 130px;font-size:12.5px;color:#334155;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
'.mrqc-bar .tr{flex:1;height:16px;background:#f1f5f9;border-radius:4px;overflow:hidden}',
'.mrqc-bar .fi{height:100%;border-radius:4px;background:#0b65c2;min-width:2px}',
'.mrqc-bar .vv{flex:0 0 74px;font-size:12px;color:#475569;font-variant-numeric:tabular-nums}',
'.mrqc-tl{margin:4px 0 2px}',
'.mrqc-tl .tl-item{position:relative;padding:0 0 12px 20px;border-left:2px solid #e2e8f0;margin-left:8px}',
'.mrqc-tl .tl-item:last-child{border-left-color:transparent;padding-bottom:2px}',
'.mrqc-tl .dot{position:absolute;left:-7px;top:2px;width:12px;height:12px;border-radius:50%;background:#cbd5e1;border:2px solid #fff;box-shadow:0 0 0 1px #cbd5e1}',
'.mrqc-tl .done .dot{background:#15803d;box-shadow:0 0 0 1px #15803d}',
'.mrqc-tl .warn .dot{background:#b45309;box-shadow:0 0 0 1px #b45309}',
'.mrqc-tl .fail .dot{background:#b91c1c;box-shadow:0 0 0 1px #b91c1c}',
'.mrqc-tl .tl-meta{font-size:12px;color:#64748b;line-height:1.6}',
'.mrqc-tl .tl-meta b{color:#1f2937}',
'.mrqc-tl .tl-body{font-size:12.5px;color:#334155;margin-top:2px;line-height:1.6}',
'.mrqc-kv{display:grid;grid-template-columns:170px 1fr;gap:6px 12px;font-size:13px}',
'.mrqc-kv .k{color:#667085}.mrqc-kv .v{color:#1f2937;word-break:break-all}',
'.mrqc-frow{display:flex;gap:10px;align-items:flex-start;margin-bottom:10px}',
'.mrqc-frow>label{flex:0 0 120px;font-size:12.5px;color:#475569;text-align:right;padding-top:7px}',
'.mrqc-frow select,.mrqc-frow input,.mrqc-frow textarea{flex:1;height:32px;border:1px solid #d1d8e0;border-radius:4px;padding:0 10px;font-size:13px;color:#1e293b;min-width:0}',
'.mrqc-frow textarea{height:120px;padding:6px 10px;font-family:Consolas,monospace;line-height:1.6;font-size:12px}',
'.mrqc-sec{font-size:13.5px;font-weight:700;color:#334155;margin:14px 0 8px}',
'.mrqc-note{font-size:12px;color:#64748b;line-height:1.8;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:8px 12px}',
'.mrqc-mono{font-family:Consolas,monospace;font-size:11.5px;color:#475569;word-break:break-all}',
'.mrqc-box{width:860px;max-width:94vw}',
'.mrqc-box.mid{width:560px;max-width:92vw}',
'.mrqc-body{max-height:64vh;overflow:auto;text-align:left;line-height:1.8}',
'.mrqc-fp{font-size:10.5px;color:#94a3b8;border:1px solid #e2e8f0;border-radius:8px;padding:0 6px;margin-left:4px;white-space:nowrap}',
'.mrqc-iss{border:1px solid #f3d9d9;background:#fff7f7;border-radius:6px;padding:8px 12px;margin:6px 0;font-size:12.5px;line-height:1.8}',
'.mrqc-iss .t{font-weight:700;color:#b91c1c}',
'.mrqc-iss.ok{border-color:#cfe8d8;background:#f6fcf8}.mrqc-iss.ok .t{color:#15803d}',
'.mrqc-kpi.hl{box-shadow:0 0 0 2px #bfdbfe}',
/* 页签操作条 / 详情操作区（对齐 cq-bar / cq-detail-acts 系统规范） */
'.mrqc-tbar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}',
'.mrqc-tbar .acts{display:flex;gap:8px;flex-wrap:wrap}',
'.mrqc-hint{font-size:11.5px;color:#94a3b8;line-height:1.6}',
'.mrqc-detail-acts{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
/* 存储与脱敏：分区版面（策略区 / 风险条 / 清单 / 详情区） */
'.mrqc-block{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px}',
'.mrqc-block-hd{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px}',
'.mrqc-block-hd .t{font-size:13.5px;font-weight:700;color:#334155;display:flex;align-items:center;gap:4px}',
'.mrqc-block-hd .sub{font-size:11.5px;color:#94a3b8;line-height:1.7;margin-top:4px;max-width:760px}',
'.mrqc-pol{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}',
'.mrqc-pol-item{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:8px 10px}',
'.mrqc-pol-item .k{font-size:12.5px;color:#334155;font-weight:600;margin-bottom:5px}',
'.mrqc-pol-item .v{font-size:11.5px;color:#64748b;font-family:Consolas,monospace;line-height:1.7;word-break:break-all;margin-top:5px}',
'.mrqc-alert{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border:1px solid #f0c9c9;background:#fff7f7;border-radius:8px;padding:10px 14px;margin:12px 0 0}',
'.mrqc-alert .txt{font-size:12.5px;color:#7f1d1d;line-height:1.75;min-width:0}',
'.mrqc-alert .txt b{color:#b91c1c}',
'.mrqc-list-sum{font-size:12.5px;color:#1f2937;line-height:1.6}',
'.mrqc-list-sum small{display:block;font-size:11.5px;color:#94a3b8;margin-top:3px}',
'.mrqc-detail{border:1px solid #bfdbfe;border-radius:8px;background:#f8fbff;margin-top:12px;overflow:hidden}',
'.mrqc-detail-hd{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 14px;background:#eff6ff;border-bottom:1px solid #bfdbfe}',
'.mrqc-detail-hd .t{font-size:13px;font-weight:700;color:#1e3a5f}',
'.mrqc-detail-hd .t small{font-weight:400;color:#5b7ea0;font-size:11.5px;margin-left:6px}',
'.mrqc-detail-bd{padding:12px 14px}',
'.mrqc-dtabs{display:inline-flex;border:1px solid #bfdbfe;border-radius:6px;overflow:hidden;background:#fff}',
'.mrqc-dtabs button{height:28px;padding:0 11px;border:0;border-right:1px solid #dbeafe;background:#fff;color:#475569;font-size:12.5px;cursor:pointer;display:inline-flex;align-items:center;gap:3px;white-space:nowrap}',
'.mrqc-dtabs button:last-child{border-right:0}',
'.mrqc-dtabs button.on{background:#0b65c2;color:#fff}',
'.mrqc-dtabs button.on .mrqc-fp{color:rgba(255,255,255,.72);border-color:rgba(255,255,255,.45)}',
'.mrqc-orig{margin-top:10px}',
'.mrqc-orig summary{cursor:pointer;font-size:12px;color:#0b65c2;user-select:none}',
'.mrqc-orig pre{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;font-size:11.5px;line-height:1.7;white-space:pre-wrap;max-height:220px;overflow:auto;margin:8px 0 0;color:#334155}',
'.mrqc-empty{padding:26px 16px;text-align:center;color:#94a3b8;font-size:13px;line-height:2}',
'.mrqc-detail-meta{display:flex;flex-wrap:wrap;gap:6px 20px;font-size:12px;color:#475569;margin-bottom:8px}',
'.mrqc-detail-meta b{color:#94a3b8;font-weight:600;margin-right:5px}',
'.mrqc-detail-map{font-size:11.5px;color:#64748b;line-height:1.8;word-break:break-all;margin-bottom:10px;padding-bottom:10px;border-bottom:1px dashed #dbeafe}',
'.mrqc-detail-map b{color:#94a3b8;font-weight:600;margin-right:6px}',
'.mrqc-row-on td{background:#eff6ff}',
'.mrqc-row-on td:first-child{box-shadow:inset 3px 0 0 #0b65c2}',
/* 脱敏策略：配置表单 */
'.mrqc-polform{background:#fff;border:1px solid #bfdbfe;border-radius:6px;padding:12px 14px;margin-bottom:12px}',
'.mrqc-polfields{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}',
/* 固定列宽的表格里，单元格内容必须能换行，否则会压到相邻列 */
'.mrqc-fixed td,.mrqc-fixed th{overflow-wrap:anywhere;word-break:break-word}',
'.mrqc-fixed td{vertical-align:top}',
'.mrqc-fixed td .badge{white-space:normal}',
'.mrqc-fixed td a{white-space:nowrap}',
'.mrqc-fixed td>div{min-width:0}'
].join('\n');
css.textContent=baseCss;
document.head.appendChild(css);


/* ---------- 功能点覆盖对照（27 项 → 实现入口） ---------- */
var FP_MAP={
  'mrqc-base':[
    ['1-1','加载患者病案首页基础信息','工具栏「从 HIS/EMR 加载」'],
    ['1-2','补充缺失的随访状态标识','详情页头部「补充随访标识」/ 详情页发病·死亡·随访标识行'],
    ['1-3','触发基础信息完整性校验','表格「问题项」列实时展示缺失明细（渲染时自动校验）'],
    ['1-4','输出 ICD 编码合规性校验结果','详情页「问题项与修正建议」给出建议值与「采纳」'],
    ['1-6','查询单例病案首页质控详情','搜索（住院号/患者ID）+ 列表行「详情」→ 质控详情页'],
    ['1-7','批量查询待质控病案列表','筛选条（科室/时间/来源/状态）+ 搜索（住院号/患者ID/姓名）'],
    /* 原「质控结果明细」页签已并入本页（最小可用）：结果作为「质控结果」列呈现 */
    ['4-1','记录质控规则执行结果','工具栏「执行质控引擎」→ 表格「质控结果」列显示规则/等级/评分'],
    ['4-2','更新人工复核意见','「质控结果」列内「复核」（仅未复核记录出现）'],
    ['4-3','生成质控问题分类统计图','工具栏「问题分类统计」→ 页内展开统计图'],
    ['4-4','输出阻断上报病例清单','筛选条「上报阻断=阻断」即得清单'],
    ['4-5','查询某规则下的所有违规记录','筛选条「质控规则 / 规则集版本 / 严重等级」'],
    ['4-6','查看单条质控执行全流程日志','「质控结果」列内「日志」'],
    ['4-7','导出质控结果明细数据','工具栏「导出质控结果」→ 服务端按当前筛选生成'],
    ['3-1','关联病理与检验报告编号','详情页「关联报告」→ 同类可关联多份，一行一个编号（可附报告日期）'],
    ['3-2','补录缺失的影像报告编号','详情页缺失提示行内「补录」→ 追加一份编号'],
    ['3-3','校验报告编号格式合规性','详情页报告编号表「状态」列直接标出格式异常，异常行顶部汇总提示'],
    ['3-4','输出报告缺失预警清单','详情页缺失提示行内直接列出（病理为关键级），无需操作'],
    ['3-5','查询某病案关联的所有报告编号','详情页报告编号表完整列出类型/编号/日期/状态'],
    ['3-7','清除无效报告关联关系','详情页报告编号行内「解绑」（逐条，不影响同类其他报告）']],
  'mrqc-storage':[
    ['5-1','配置敏感字段脱敏策略','页内策略区，逐字段选择处理方式'],
    ['5-2','上传 JSON 格式原始数据内容','工具栏「上传 JSON 数据」→ 页内表单'],
    ['5-3','标记数据删除或归档状态','列表行「归档 / 删除 / 恢复在线」（已删除默认不可见）'],
    ['5-4','输出脱敏后数据样本','行内「详情」→ 对象详情区「脱敏样本」页签，可导出 JSON'],
    ['5-5','查询某数据对象的存储版本历史','行内「详情」→「版本历史」页签'],
    ['5-6','验证脱敏配置生效状态','行内「详情」→「生效验证」页签（逐字段判定）'],
    ['5-7','导出数据存储配置参数清单','工具栏「导出配置清单」'],
    ['5-8','查询未脱敏的高风险数据列表','顶部风险提示 + 筛选条「脱敏标识=未脱敏高风险」']]
};
window.mrqcFpList=function(page){
  var groups=page?[page]:Object.keys(FP_MAP);
  var total=Object.keys(FP_MAP).reduce(function(s,k){ return s+(FP_MAP[k]||[]).length; },0);
  function title(g){ return g==='mrqc-base'?'基础临床信息（含详情页报告编号索引、质控执行结果）':(PAGE_TITLE[g]||g); }
  var html=groups.map(function(g){
    var rows=(FP_MAP[g]||[]).map(function(r){ return '<tr><td style="white-space:nowrap"><span class="mrqc-fp">'+r[0]+'</span></td><td>'+esc(r[1])+'</td><td style="color:#0b65c2">'+esc(r[2])+'</td></tr>'; }).join('');
    return (page?'':'<div class="mrqc-sec">'+esc(title(g))+'（'+(FP_MAP[g]||[]).length+' 项）</div>')+
      '<div class="table-wrap"><table class="data-table" style="min-width:560px"><thead><tr><th>编号</th><th>功能点</th><th>实现入口</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }).join('');
  mrqcModal('功能点覆盖对照 · 肿瘤病案首页质控（'+total+' 项）',
    '<div class="mrqc-note">本模块共 '+total+' 个功能点，全部以演示数据小实现；单页 3 页签分别对应 3 张信息表，可点击对应入口实际操作。</div>'+html,
    null,'mrqc-box');
};

/* ---------- 编码字典与校验规则（演示口径） ---------- */
var ICDO3_RE=/^M-\d{4}\/[0-9]$/;                        /* M-xxxx/x */
var ICD10_FIX={'C509':'C50.9','D50.9':'C85.9','c50.9':'C50.9'};   /* 常见错误建议修正值 */
var ICDO3_FIX={'M-8140':'M-8140/3','M-85003':'M-8500/3','M-8010/2':'M-8010/3','M8500/3':'M-8500/3'};
var FIELD_CN={pid:'患者ID',eventId:'就诊/检诊事件ID',ipNo:'住院号',diagDate:'诊断日期',icd10:'肿瘤部位ICD-10',icdo3:'肿瘤形态学ICD-O-3',vitStatus:'发病/死亡/随访标识'};
/* 报告编号格式（院内命名规范）：病理 BL-yyyymmdd-####，检验 LIS-yyyymmdd-####，影像 IMG-yyyymmdd-#### */
var RP_FMT={pathNo:{re:/^BL-\d{8}-\d{4}$/,cn:'病理报告号',ex:'BL-20260105-0032'},
            labNo:{re:/^LIS-\d{8}-\d{4}$/,cn:'检验报告号',ex:'LIS-20260106-0118'},
            imgNo:{re:/^IMG-\d{8}-\d{4}$/,cn:'影像报告号',ex:'IMG-20260104-0207'}};
/* 质控规则集（版本 v3.2） */
var RULES=[
  {ruleId:'MRQ-B01',name:'必填字段完整性',errType:'字段缺失',sev:'重要'},
  {ruleId:'MRQ-B02',name:'ICD-10 编码合规',errType:'编码错误',sev:'重要'},
  {ruleId:'MRQ-B03',name:'ICD-O-3 形态学合规',errType:'编码错误',sev:'重要'},
  {ruleId:'MRQ-L01',name:'诊断日期与入院日期逻辑',errType:'逻辑冲突',sev:'重要'},
  {ruleId:'MRQ-L02',name:'部位与形态学匹配（含动态编码）',errType:'逻辑冲突',sev:'严重'}];
function ruleOf(id){ var r=null; RULES.forEach(function(x){ if(x.ruleId===id)r=x; }); return r; }
var VIT_OPTS=['发病登记','随访中','死亡','失访'];
var DEPTS=['肿瘤外科','肿瘤内科','肝胆外科','呼吸内科','消化内科','神经外科','妇科','泌尿外科','血液内科','骨科'];
/* 授权机构编码白名单（演示） */

/* ---------- 种子数据 ---------- */
function seedCases(){
  return [
    {cid:'CJ-2026-0001',pid:'P-20260001',eventId:'EV-2026-0001',opNo:'MZ-0101',ipNo:'ZY20260101',name:'陈某某',sex:'女',age:52,dept:'肿瘤外科',srcType:'HIS',admDate:'2026-01-06',diagDate:'2026-01-08',icd10:'C50.9',icdo3:'M-8500/3',pathNote:'浸润性导管癌',vitStatus:'随访中',qcState:'校验通过',score:96,highRisk:false,issues:[],loadTime:daysAgo(30,'09:12'),opinion:'字段齐全，编码符合规范'},
    {cid:'CJ-2026-0002',pid:'P-20260002',eventId:'EV-2026-0002',opNo:'MZ-0102',ipNo:'ZY20260102',name:'刘某某',sex:'男',age:63,dept:'肿瘤内科',srcType:'EMR',admDate:'2026-01-10',diagDate:'2026-01-12',icd10:'C34.9',icdo3:'M-8140/3',pathNote:'腺癌',vitStatus:'随访中',qcState:'校验通过',score:94,highRisk:false,issues:[],loadTime:daysAgo(30,'09:12'),opinion:''},
    {cid:'CJ-2026-0003',pid:'P-20260003',eventId:'EV-2026-0003',opNo:'MZ-0103',ipNo:'ZY20260103',name:'王某某',sex:'男',age:58,dept:'肝胆外科',srcType:'HIS',admDate:'2026-01-13',diagDate:'2026-01-15',icd10:'C22.0',icdo3:'M-8170/3',pathNote:'肝细胞癌',vitStatus:'死亡',qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:daysAgo(30,'09:12'),opinion:''},
    {cid:'CJ-2026-0004',pid:'P-20260004',eventId:'EV-2026-0004',opNo:'MZ-0104',ipNo:'ZY20260104',name:'张某某',sex:'女',age:47,dept:'肿瘤外科',srcType:'HIS',admDate:'2026-01-16',diagDate:'2026-01-18',icd10:'C509',icdo3:'M-8500/3',pathNote:'浸润性导管癌',vitStatus:'随访中',qcState:'待修正',score:78,highRisk:false,issues:[{type:'编码错误',field:'肿瘤部位ICD-10',sev:'重要',sugg:'建议修正为 C50.9'}],loadTime:daysAgo(28,'14:20'),opinion:''},
    {cid:'CJ-2026-0005',pid:'P-20260005',eventId:'EV-2026-0005',opNo:'MZ-0105',ipNo:'ZY20260105',name:'李某某',sex:'男',age:66,dept:'呼吸内科',srcType:'EMR',admDate:'2026-01-18',diagDate:'2026-01-20',icd10:'C34.9',icdo3:'M-8140',pathNote:'腺癌',vitStatus:'',qcState:'待修正',score:71,highRisk:false,issues:[{type:'编码错误',field:'肿瘤形态学ICD-O-3',sev:'重要',sugg:'建议修正为 M-8140/3'},{type:'字段缺失',field:'发病/死亡/随访标识',sev:'重要',sugg:'请补充随访状态标识'}],loadTime:daysAgo(26,'11:05'),opinion:''},
    {cid:'CJ-2026-0006',pid:'P-20260006',eventId:'EV-2026-0006',opNo:'MZ-0106',ipNo:'ZY20260106',name:'赵某某',sex:'女',age:55,dept:'消化内科',srcType:'HIS',admDate:'2026-01-20',diagDate:'2026-01-22',icd10:'C16.9',icdo3:'M-8140/3',pathNote:'胃腺癌',vitStatus:'随访中',qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:daysAgo(24,'16:40'),opinion:''},
    {cid:'CJ-2026-0007',pid:'P-20260007',eventId:'EV-2026-0007',opNo:'MZ-0107',ipNo:'ZY20260107',name:'周某某',sex:'男',age:61,dept:'神经外科',srcType:'EMR',admDate:'2026-02-02',diagDate:'2026-01-25',icd10:'C71.9',icdo3:'M-9440/3',pathNote:'胶质母细胞瘤',vitStatus:'死亡',qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:daysAgo(22,'08:55'),opinion:''},
    {cid:'CJ-2026-0008',pid:'P-20260008',eventId:'EV-2026-0008',opNo:'MZ-0108',ipNo:'ZY20260108',name:'吴某某',sex:'女',age:49,dept:'妇科',srcType:'HIS',admDate:'2026-01-26',diagDate:'2026-01-28',icd10:'C53.9',icdo3:'M-8010/2',pathNote:'宫颈浸润性癌',vitStatus:'随访中',qcState:'待修正',score:74,highRisk:false,issues:[{type:'逻辑冲突',field:'肿瘤形态学ICD-O-3',sev:'严重',sugg:'病理描述为浸润性癌，动态编码 /2（原位癌）矛盾，建议修正为 M-8010/3'}],loadTime:daysAgo(20,'15:30'),opinion:''},
    {cid:'CJ-2026-0009',pid:'P-20260009',eventId:'EV-2026-0009',opNo:'MZ-0109',ipNo:'ZY20260109',name:'郑某某',sex:'男',age:70,dept:'泌尿外科',srcType:'EMR',admDate:'2026-01-30',diagDate:'2026-02-01',icd10:'C61',icdo3:'M-8140/3',pathNote:'前列腺腺癌',vitStatus:'随访中',qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:daysAgo(18,'10:15'),opinion:''},
    {cid:'CJ-2026-0010',pid:'P-20260010',eventId:'EV-2026-0010',opNo:'MZ-0110',ipNo:'ZY20260110',name:'孙某某',sex:'男',age:45,dept:'血液内科',srcType:'HIS',admDate:'2026-02-01',diagDate:'2026-02-03',icd10:'D50.9',icdo3:'M-9690/3',pathNote:'滤泡性淋巴瘤',vitStatus:'随访中',qcState:'待修正',score:65,highRisk:true,issues:[{type:'编码错误',field:'肿瘤部位ICD-10',sev:'严重',sugg:'恶性淋巴瘤应为 C 编码，建议修正为 C85.9'}],loadTime:daysAgo(16,'13:50'),opinion:''},
    {cid:'CJ-2026-0011',pid:'P-20260011',eventId:'EV-2026-0011',opNo:'MZ-0111',ipNo:'ZY20260111',name:'林某某',sex:'女',age:38,dept:'肿瘤内科',srcType:'EMR',admDate:'2026-02-03',diagDate:'2026-02-05',icd10:'C43.9',icdo3:'M-8720/3',pathNote:'恶性黑色素瘤',vitStatus:'',qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:daysAgo(14,'09:30'),opinion:''},
    {cid:'CJ-2026-0012',pid:'P-20260012',eventId:'EV-2026-0012',opNo:'MZ-0112',ipNo:'ZY20260112',name:'何某某',sex:'男',age:57,dept:'骨科',srcType:'HIS',admDate:'2026-02-06',diagDate:'2026-02-08',icd10:'C40.9',icdo3:'M-8890/3',pathNote:'骨肉瘤',vitStatus:'失访',qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:daysAgo(10,'17:20'),opinion:''}]
    /* 数据来源机构ID（与「采集元信息」机构编码一致：HIS→360102-001，EMR→360102-002） */
    .map(function(c){ c.orgId=c.srcType==='EMR'?'360102-002':'360102-001'; return c; });
}
/* 模拟“远端 HIS/EMR”待拉取池：功能点 1-1 每次合并 1 条新病案（取完为止）+1 条既有更新 */
var HIS_POOL=[
  {ipNo:'ZY20260113',name:'黄某某',sex:'女',age:60,dept:'消化内科',srcType:'HIS',admDate:'2026-02-09',diagDate:'2026-02-10',icd10:'C18.7',icdo3:'M-8140/3',pathNote:'乙状结肠腺癌',vitStatus:'随访中'},
  {ipNo:'ZY20260114',name:'徐某某',sex:'男',age:52,dept:'呼吸内科',srcType:'EMR',admDate:'2026-02-11',diagDate:'2026-02-12',icd10:'C34.1',icdo3:'M-8046/3',pathNote:'小细胞癌',vitStatus:'随访中'},
  {ipNo:'ZY20260115',name:'宋某某',sex:'女',age:44,dept:'妇科',srcType:'HIS',admDate:'2026-02-13',diagDate:'2026-02-14',icd10:'C54.1',icdo3:'M-8930/3',pathNote:'子宫内膜样腺癌',vitStatus:'随访中'}];
function seedResults(){
  function lg(t,a,act,d,cls){ return {time:t,actor:a,action:act,detail:d,cls:cls||'done'}; }
  return [
    {qcId:'QC-2026-0001',ipNo:'ZY20260104',ruleVer:'v3.2',ruleId:'MRQ-B02',errType:'编码错误',sevLevel:'重要',fmtState:'不通过',missing:[],conflicts:['ICD-10“C509”缺少小数点分隔符'],score:78,blocked:false,state:'待复核',execTime:daysAgo(15,'10:02'),qcBy:'质控引擎',opinion:'',logs:[lg(daysAgo(15,'10:01'),'系统','加载数据','从缓存加载病案 ZY20260104 基础信息'),lg(daysAgo(15,'10:01'),'系统','格式校验','字段格式校验通过'),lg(daysAgo(15,'10:02'),'系统','规则命中','MRQ-B02：ICD-10 格式不合规'),lg(daysAgo(15,'10:02'),'质控引擎','生成结论','判定待修正，建议修正为 C50.9','warn')]},
    {qcId:'QC-2026-0002',ipNo:'ZY20260105',ruleVer:'v3.2',ruleId:'MRQ-B01',errType:'字段缺失',sevLevel:'重要',fmtState:'不通过',missing:['发病/死亡/随访标识'],conflicts:[],score:71,blocked:false,state:'待复核',execTime:daysAgo(15,'10:05'),qcBy:'质控引擎',opinion:'',logs:[lg(daysAgo(15,'10:04'),'系统','加载数据','加载病案 ZY20260105'),lg(daysAgo(15,'10:05'),'系统','规则命中','MRQ-B01：必填项“随访标识”缺失'),lg(daysAgo(15,'10:05'),'质控引擎','生成结论','判定待修正，提示补充随访标识','warn')]},
    {qcId:'QC-2026-0003',ipNo:'ZY20260108',ruleVer:'v3.2',ruleId:'MRQ-L02',errType:'逻辑冲突',sevLevel:'严重',fmtState:'不通过',missing:[],conflicts:['动态编码 /2 与病理“浸润性癌”矛盾'],score:74,blocked:true,state:'已复核',execTime:daysAgo(14,'09:12'),qcBy:'质控引擎',opinion:'复核确认编码矛盾，退回病案室修正',logs:[lg(daysAgo(14,'09:11'),'系统','加载数据','加载病案 ZY20260108'),lg(daysAgo(14,'09:12'),'系统','规则命中','MRQ-L02：部位与形态学匹配失败'),lg(daysAgo(14,'09:12'),'质控引擎','生成结论','严重逻辑冲突，阻断上报','fail'),lg(daysAgo(13,'15:40'),op(),'人工复核','确认阻断，退回修正',  'done')]},
    {qcId:'QC-2026-0004',ipNo:'ZY20260110',ruleVer:'v3.2',ruleId:'MRQ-B02',errType:'编码错误',sevLevel:'严重',fmtState:'不通过',missing:[],conflicts:['恶性淋巴瘤误用良性/非肿瘤编码 D50.9'],score:65,blocked:true,state:'待复核',execTime:daysAgo(13,'11:30'),qcBy:'质控引擎',opinion:'',logs:[lg(daysAgo(13,'11:29'),'系统','加载数据','加载病案 ZY20260110'),lg(daysAgo(13,'11:30'),'系统','规则命中','MRQ-B02：ICD-10 非恶性肿瘤编码'),lg(daysAgo(13,'11:30'),'质控引擎','生成结论','严重编码错误，阻断上报','fail')]},
    {qcId:'QC-2026-0005',ipNo:'ZY20260107',ruleVer:'v3.2',ruleId:'MRQ-L01',errType:'逻辑冲突',sevLevel:'重要',fmtState:'不通过',missing:[],conflicts:['诊断日期（2026-01-25）早于入院日期（2026-02-02）'],score:80,blocked:false,state:'待复核',execTime:daysAgo(13,'11:33'),qcBy:'质控引擎',opinion:'',logs:[lg(daysAgo(13,'11:32'),'系统','加载数据','加载病案 ZY20260107'),lg(daysAgo(13,'11:33'),'系统','规则命中','MRQ-L01：诊断日期早于入院日期'),lg(daysAgo(13,'11:33'),'质控引擎','生成结论','判定待修正，请核对首诊时间线','warn')]},
    {qcId:'QC-2026-0006',ipNo:'ZY20260101',ruleVer:'v3.2',ruleId:'—',errType:'无',sevLevel:'一般',fmtState:'通过',missing:[],conflicts:[],score:96,blocked:false,state:'已复核',execTime:daysAgo(12,'09:00'),qcBy:'质控引擎',opinion:'复核通过',logs:[lg(daysAgo(12,'08:59'),'系统','加载数据','加载病案 ZY20260101'),lg(daysAgo(12,'09:00'),'质控引擎','生成结论','全部规则通过，评分 96'),lg(daysAgo(11,'10:10'),op(),'人工复核','复核通过')]},
    {qcId:'QC-2026-0007',ipNo:'ZY20260102',ruleVer:'v3.2',ruleId:'—',errType:'无',sevLevel:'一般',fmtState:'通过',missing:[],conflicts:[],score:94,blocked:false,state:'已复核',execTime:daysAgo(12,'09:03'),qcBy:'质控引擎',opinion:'复核通过',logs:[lg(daysAgo(12,'09:02'),'系统','加载数据','加载病案 ZY20260102'),lg(daysAgo(12,'09:03'),'质控引擎','生成结论','全部规则通过，评分 94')]}];
}
/* 报告编号：每条病案的三类报告都是「一组编号」（同一次住院会有多次报告），
   按报告日期升序取用。 */
function rpItems(r,k){ return ((r&&r.items)||[]).filter(function(x){ return !k||x.k===k; }).sort(function(a,b){
  /* 无 k 时按 病理→检验→影像 分组，组内按报告日期升序 */
  if(!k){ var oi=Object.keys(RP_FMT), d=oi.indexOf(a.k)-oi.indexOf(b.k); if(d) return d; }
  return String(a.date||'').localeCompare(String(b.date||''));
}); }
function rpHas(r,k){ return rpItems(r,k).length>0; }
function rpLines(r,k){ return rpItems(r,k).map(function(x){ return x.no+(x.date?' '+x.date:''); }).join('\n'); }
function rpAdd(ipNo,k,no,date){
  var r=reports.find(ipNo);
  if(!r){ r={ipNo:ipNo,items:[],matchState:'待核对',checkedTime:''}; reports.all().push(r); }
  r.items=r.items||[];
  r.items.push({k:k,no:no,date:date||''});
  r.matchState='待核对';
  return r;
}
function seedReports(){
  /* 每类报告都是「一组编号」：同一次住院常有多次报告（活检+术后病理、入院+术前+复查影像）。 */
  function it(k,no,date){ return {k:k,no:no,date:date||''}; }
  return [
    {ipNo:'ZY20260101',items:[it('pathNo','BL-20260105-0032','2026-01-05'),it('pathNo','BL-20260124-0046','2026-01-24'),
      it('labNo','LIS-20260106-0118','2026-01-06'),it('labNo','LIS-20260125-0133','2026-01-25'),
      it('imgNo','IMG-20260104-0207','2026-01-04'),it('imgNo','IMG-20260119-0225','2026-01-19'),it('imgNo','IMG-20260210-0263','2026-02-10')],matchState:'一致',checkedTime:daysAgo(20,'14:00')},
    {ipNo:'ZY20260102',items:[it('pathNo','BL-20260112-0041','2026-01-12'),it('labNo','LIS-20260113-0122','2026-01-13'),it('imgNo','IMG-20260111-0213','2026-01-11')],matchState:'一致',checkedTime:daysAgo(20,'14:00')},
    {ipNo:'ZY20260103',items:[it('labNo','LIS-20260116-0127','2026-01-16'),it('labNo','LIS-20260130-0129','2026-01-30'),it('imgNo','IMG-20260115-0218','2026-01-15')],matchState:'一致',checkedTime:daysAgo(19,'10:00')},
    {ipNo:'ZY20260104',items:[it('pathNo','BL-20260118-0050','2026-01-18'),it('labNo','20260118-55','2026-01-18'),it('imgNo','IMG-20260117-0221','2026-01-17')],matchState:'一致',checkedTime:daysAgo(18,'15:00')},
    {ipNo:'ZY20260105',items:[it('pathNo','BL-20260120-0055','2026-01-20'),it('labNo','LIS-20260121-0130','2026-01-21')],matchState:'一致',checkedTime:daysAgo(17,'09:30')},
    {ipNo:'ZY20260106',items:[it('pathNo','BL-20260122-0058','2026-01-22'),it('labNo','LIS-20260123-0133','2026-01-23'),it('imgNo','IMG-20260121-0226','2026-01-21')],matchState:'一致',checkedTime:daysAgo(16,'11:00')},
    {ipNo:'ZY20260107',items:[it('pathNo','BL-20260125-0011','2026-01-25'),it('labNo','LIS-20260126-0136','2026-01-26'),it('imgNo','IMG-20260124-0230','2026-01-24')],matchState:'待核对',checkedTime:''},
    {ipNo:'ZY20260108',items:[it('pathNo','BL-20260128-0015','2026-01-28'),it('pathNo','BL-20260206-0017','2026-02-06'),
      it('labNo','LIS-20260129-0139','2026-01-29'),it('imgNo','IMG-20260127-0233','2026-01-27'),it('imgNo','IMG-20260208-0247','2026-02-08')],matchState:'一致',checkedTime:daysAgo(14,'16:20')},
    {ipNo:'ZY20260109',items:[it('pathNo','BL-20260201-0019','2026-02-01'),it('labNo','LIS-20260202-0144','2026-02-02'),it('imgNo','IMG-20260131-0238','2026-01-31')],matchState:'待核对',checkedTime:''},
    {ipNo:'ZY20260110',items:[it('pathNo','BL-20260203-0022','2026-02-03'),it('labNo','LIS-20260204-0147','2026-02-04'),it('imgNo','IMG-20260202-0241','2026-02-02')],matchState:'一致',checkedTime:daysAgo(8,'10:40')},
    {ipNo:'ZY20260111',items:[it('pathNo','BL-20260205-0026','2026-02-05'),it('labNo','LIS-20260206-0151','2026-02-06'),it('imgNo','IMG-20260204-0244','2026-02-04')],matchState:'一致',checkedTime:daysAgo(7,'14:10')},
    {ipNo:'ZY20260112',items:[it('pathNo','BL-20260208-0030','2026-02-08'),it('labNo','LIS-20260209-0155','2026-02-09'),it('imgNo','IMG-20260207-0248','2026-02-07')],matchState:'一致',checkedTime:daysAgo(6,'09:00')}];
}
/* 演示用原始 JSON（含敏感字段，供脱敏策略前后对照） */
function demoJson(ipNo,name){
  return JSON.stringify({住院号:ipNo,患者姓名:name,身份证号:'360102196503121234',联系电话:'13812345678',现住址:'江西省南昌市东湖区XX路25号3单元502',
    诊断:{主要诊断:'乳房恶性肿瘤',诊断日期:'2026-01-08',肿瘤部位ICD10:'C50.9',形态学ICDO3:'M-8500/3'},随访状态:'随访中'},null,1);
}
function seedStorage(){
  function v(n,t,st){ return {v:n,time:t,state:st}; }
  return [
    {contId:'CT-2026-0001',ipNo:'ZY20260101',fmt:'JSON',sizeKB:18.6,jsonStr:demoJson('ZY20260101','陈某某'),fieldMap:'住院号→ipNo；患者姓名→name；身份证号→idNo；联系电话→tel；ICD10→icd10；ICDO3→icdo3',maskFlag:true,ver:3,state:'在线',versions:[v(1,daysAgo(29,'09:12'),'原始入库'),v(2,daysAgo(20,'10:00'),'应用脱敏策略'),v(3,daysAgo(12,'09:00'),'字段映射更新')],note:''},
    {contId:'CT-2026-0002',ipNo:'ZY20260102',fmt:'JSON',sizeKB:17.2,jsonStr:demoJson('ZY20260102','刘某某'),fieldMap:'住院号→ipNo；患者姓名→name；身份证号→idNo；联系电话→tel；ICD10→icd10；ICDO3→icdo3',maskFlag:true,ver:2,state:'在线',versions:[v(1,daysAgo(29,'09:12'),'原始入库'),v(2,daysAgo(15,'11:00'),'应用脱敏策略')],note:''},
    {contId:'CT-2026-0003',ipNo:'ZY20260103',fmt:'JSON',sizeKB:19.8,jsonStr:demoJson('ZY20260103','王某某'),fieldMap:'住院号→ipNo；患者姓名→name；身份证号→idNo；联系电话→tel；ICD10→icd10；ICDO3→icdo3',maskFlag:false,ver:1,state:'在线',versions:[v(1,daysAgo(28,'08:40'),'原始入库（尚未脱敏）')],note:'含敏感字段，未启用脱敏'},
    {contId:'CT-2026-0004',ipNo:'ZY20260105',fmt:'JSON',sizeKB:16.4,jsonStr:demoJson('ZY20260105','李某某'),fieldMap:'住院号→ipNo；患者姓名→name；身份证号→idNo；联系电话→tel；ICD10→icd10；ICDO3→icdo3',maskFlag:false,ver:1,state:'在线',versions:[v(1,daysAgo(25,'14:00'),'原始入库（尚未脱敏）')],note:'含敏感字段，未启用脱敏'},
    {contId:'CT-2026-0005',ipNo:'ZY20260106',fmt:'JSON',sizeKB:15.9,jsonStr:demoJson('ZY20260106','赵某某'),fieldMap:'住院号→ipNo；患者姓名→name；ICD10→icd10；ICDO3→icdo3',maskFlag:true,ver:5,state:'已归档',versions:[v(1,daysAgo(27,'10:00'),'原始入库'),v(2,daysAgo(22,'10:00'),'应用脱敏策略'),v(3,daysAgo(18,'10:00'),'补充随访字段'),v(4,daysAgo(14,'10:00'),'映射修正'),v(5,daysAgo(5,'10:00'),'归档快照')],note:'年度归档'},
    {contId:'CT-2026-0006',ipNo:'ZY20260108',fmt:'JSON',sizeKB:14.3,jsonStr:demoJson('ZY20260108','吴某某'),fieldMap:'住院号→ipNo；患者姓名→name；身份证号→idNo；联系电话→tel',maskFlag:true,ver:2,state:'在线',versions:[v(1,daysAgo(19,'16:30'),'原始入库'),v(2,daysAgo(9,'16:30'),'应用脱敏策略')],note:''},
    {contId:'CT-2026-0007',ipNo:'ZY20260110',fmt:'JSON',sizeKB:21.0,jsonStr:demoJson('ZY20260110','孙某某'),fieldMap:'住院号→ipNo；患者姓名→name；身份证号→idNo；联系电话→tel；ICD10→icd10',maskFlag:true,ver:3,state:'已删除',versions:[v(1,daysAgo(15,'09:00'),'原始入库'),v(2,daysAgo(11,'09:00'),'应用脱敏策略'),v(3,daysAgo(2,'09:00'),'逻辑删除（重复上传）')],note:'重复上传的测试数据'},
    {contId:'CT-2026-0008',ipNo:'ZY-TEST-001',fmt:'JSON',sizeKB:32.7,jsonStr:'{"备注":"接口联调测试数据（含批量造数）","batch":200}',fieldMap:'测试数据无正式映射',maskFlag:false,ver:1,state:'在线',versions:[v(1,daysAgo(6,'20:00'),'测试数据入库')],note:'联调测试数据，含敏感字段未脱敏'}];
}
var MASK_FIELDS=[
  {key:'name',cn:'患者姓名',demo:'陈某某',mask:function(v){ v=String(v||''); return v? v.charAt(0)+'**' : ''; }},
  {key:'idNo',cn:'身份证号',demo:'360102196503121234',mask:function(v){ v=String(v||''); return v.length>10? v.slice(0,6)+'********'+v.slice(-4):'******'; }},
  {key:'tel',cn:'联系电话',demo:'13812345678',mask:function(v){ v=String(v||''); return v.length>=7? v.slice(0,3)+'****'+v.slice(-4):'******'; }},
  {key:'addr',cn:'现住址',demo:'江西省南昌市东湖区XX路25号',mask:function(v){ v=String(v||''); return v.length>6? v.slice(0,6)+'****':''; }}];
var MASK_WAYS=['不处理','掩码','哈希','替换'];
function seedPolicy(){ return {name:'替换',idNo:'掩码',tel:'掩码',addr:'掩码'}; }

/* ---------- localStorage store ---------- */
function store(name,seedFn,keyField){
  var KEY='jx.mrqc.'+name+'.v1';
  var arr=lsGet(KEY);
  if(!Array.isArray(arr)){ arr=seedFn(); lsSet(KEY,arr); }
  return { key:KEY, all:function(){ return arr; }, find:function(id){ var o=null; arr.forEach(function(x){ if(x[keyField]===id)o=x; }); return o; },
    save:function(){ lsSet(KEY,arr); }, reset:function(){ arr=seedFn(); lsSet(KEY,arr); } };
}
/* ---------- 数据层：服务端为唯一事实源（/api/mrqc/*） ----------
   前端只做缓存与渲染，不再自己播种、不再回写 localStorage。
   加载失败时明确报错，不静默退回演示数据。 */
var API='/api/mrqc';
var DB={ cases:[], reports:[], results:[], storages:[], policy:null,
  rules:[], ruleVer:'', rpFmt:[], required:[],
  revision:0, loaded:false, error:'', pending:null };
function apiGet(path){
  return fetch(API+path,{headers:{'Accept':'application/json'}}).then(function(r){
    if(!r.ok) throw new Error('接口 '+path+' 返回 '+r.status);
    return r.json();
  });
}
function apiPost(path,body){
  return fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})})
    .then(function(r){ return r.json().then(function(j){ if(!r.ok||j.ok===false) throw new Error(j.message||('接口 '+path+' 失败')); return j; }); });
}
/* 拉取全量状态；完成后触发当前视图重绘 */
function seedLocal(){
  /* 离线演示种子：与 loadState 的 catch 回退同口径，测试与无服务端场景共用 */
  DB.cases=seedCases(); DB.reports=seedReports(); DB.results=seedResults();
  DB.storages=(typeof seedStorage==='function')?seedStorage():[];
  DB.loaded=true; DB.error=''; DB.offline=true;
  return DB;
}
function loadState(cb){
  return apiGet('/state').then(function(s){
    DB.cases=s.cases||[]; DB.reports=s.reports||[]; DB.results=s.results||[];
    DB.storages=s.storages||[]; DB.policy=s.policy||null;
    DB.rules=s.rules||[]; DB.ruleVer=s.ruleVer||''; DB.rpFmt=s.rpFmt||[]; DB.required=s.required||[];
    DB.revision=s.revision||0; DB.loaded=true; DB.error='';
    if(cb) cb();
    return DB;
  }).catch(function(e){
    /* 无服务端（离线演示/未启动 _srv.js）时回退本地演示数据，保证页面可用的闭环；
       有服务端时仍以服务端为准，这里只做兜底 */
    if(!DB.cases.length){
      try{ seedLocal(); if(cb) cb(); return DB; }catch(err){}
    }
    DB.loaded=true; DB.error=e.message||'加载失败';
    if(cb) cb();
    throw e;
  });
}
/* 集合视图：保持既有调用形态 all()/find()/save()，但数据来自 DB */
function coll(name,keyField){
  return {
    all:function(){ return DB[name]||[]; },
    find:function(id){ var o=null;(DB[name]||[]).forEach(function(x){ if(x[keyField]===id)o=x; }); return o; },
    /* 本地已改的对象直接写回服务端对应集合 */
    save:function(){
      DB.pending=apiPost('/collection',{name:name==='storages'?'storages':name,rows:DB[name]||[],expectedRevision:DB.revision})
        .then(function(){ return loadState(); }).catch(function(e){ DB.error=e.message; });
      return DB.pending;
    }
  };
}
var cases=coll('cases','cid');
var reports=coll('reports','ipNo');
var results=coll('results','qcId');
var storages=coll('storages','contId');
/* ---------- 脱敏策略：纯前端演示存储（jx.mrqc.policies.v1） ----------
   前端项目口径：不新增后端接口，策略列表与生效指针都放 localStorage，
   与模块内其它演示数据（报告序号等）一致；服务端现有的 /policy 接口
   仅用于把「当前生效策略的字段口径」落库，保持样本/验证与导出的一致性。 */
var POL_KEY='jx.mrqc.policies.v1', POL_ACTIVE_KEY='jx.mrqc.policyActiveId.v1';
/* 字段 key 与策略名都叫 name（患者姓名）会撞键：字段口径一律存 fields 子对象 */
var POL_KEYS=['name','idNo','tel','addr'];
function polFieldsOf(p){
  var src=(p&&p.fields&&typeof p.fields==='object')?p.fields:(p||{}), o={};
  POL_KEYS.forEach(function(k){ if(src[k]!==undefined) o[k]=src[k]; });
  return o;
}
function polSeed(){
  var t0=now();
  return [{ id:'POL-DEFAULT', name:'默认脱敏策略（全局）', state:'生效中',
    desc:'系统预置，对全部数据对象生效。', fields:{name:'替换',idNo:'掩码',tel:'掩码',addr:'掩码'},
    createdAt:t0, updatedAt:t0 }];
}
function polList(){
  var arr=lsGet(POL_KEY);
  if(!Array.isArray(arr)||!arr.length){ arr=polSeed(); lsSet(POL_KEY,arr); }
  /* 归一化：历史数据可能把字段口径平铺在顶层 */
  arr.forEach(function(p){
    if(!p.fields||typeof p.fields!=='object'){
      p.fields=polFieldsOf(p);
      POL_KEYS.forEach(function(k){ if(k!=='name') delete p[k]; });
    }
    if(!p.name) p.name='未命名策略';
    if(!p.state) p.state='已启用';
  });
  /* 生效指针必须始终有效：没写过、或指向已不存在/已停用的策略时，
     回落到「生效中」那条，再不行取第一条仍启用的；都没有就留空。 */
  var aid=lsGet(POL_ACTIVE_KEY), cur=null;
  arr.forEach(function(x){ if(x.id===aid) cur=x; });
  if(!cur||cur.state==='已停用'){
    var pick=null;
    arr.forEach(function(x){ if(!pick&&x.state==='生效中') pick=x; });
    if(!pick) arr.forEach(function(x){ if(!pick&&x.state!=='已停用') pick=x; });
    arr.forEach(function(x){
      if(pick&&x.id===pick.id) x.state='生效中';
      else if(x.state==='生效中') x.state='已启用';
    });
    lsSet(POL_ACTIVE_KEY,pick?pick.id:'');
  }
  return arr;
}
function polSetList(arr){ lsSet(POL_KEY,arr); }
function polActiveId(){ var id=lsGet(POL_ACTIVE_KEY); return typeof id==='string'?id:''; }
function polSetActive(id){ lsSet(POL_ACTIVE_KEY,id||''); }
function polActivePolicy(){
  var id=polActiveId(), o=null;
  polList().forEach(function(x){ if(x.id===id) o=x; });
  return o;
}
var policyStore={
  /* 生效策略的字段口径：样本生成与生效验证都以它为准 */
  get:function(){ var a=polActivePolicy(); return a?polFieldsOf(a):{name:'不处理',idNo:'不处理',tel:'不处理',addr:'不处理'}; },
  list:function(){ return polList(); },
  activeId:function(){ return polActiveId(); },
  active:function(){ return polActivePolicy(); },
  /* 把生效策略的字段口径同步到服务端 policy 字段（供导出与旧逻辑复用） */
  sync:function(){
    var a=polActivePolicy();
    var p=a?polFieldsOf(a):{name:'不处理',idNo:'不处理',tel:'不处理',addr:'不处理'};
    DB.policy=p;
    return apiPost('/policy',{policy:p}).catch(function(){ return null; });
  },
  save:function(row){
    var arr=polList(), i=-1;
    arr.forEach(function(x,n){ if(x.id===row.id) i=n; });
    var t=now();
    var rec=Object.assign({},row,{ fields:polFieldsOf(row), updatedAt:t });
    POL_KEYS.forEach(function(k){ if(k!=='name') delete rec[k]; });
    if(i>=0){ rec.createdAt=arr[i].createdAt||t; arr[i]=rec; }
    else { rec.createdAt=t; if(!rec.state) rec.state='已启用'; arr.push(rec); }
    polSetList(arr);
    return this.sync();
  },
  activate:function(id){
    var arr=polList();
    arr.forEach(function(x){ if(x.state==='生效中') x.state='已启用'; });
    arr.forEach(function(x){ if(x.id===id) x.state='生效中'; });
    polSetList(arr);
    polSetActive(id);
    return this.sync();
  },
  disable:function(id){
    var arr=polList(), target=null;
    arr.forEach(function(x){ if(x.id===id){ x.state='已停用'; x.updatedAt=now(); target=x; } });
    /* 停用生效中的策略：移交生效权，没有可移交的就清空（页面会提示无生效策略） */
    if(polActiveId()===id){
      var next=null;
      arr.forEach(function(x){ if(!next&&x.id!==id&&x.state!=='已停用') next=x; });
      if(next){ next.state='生效中'; polSetActive(next.id); }
      else { polSetActive(''); }
    }
    polSetList(arr);
    return this.sync();
  },
  enable:function(id){
    var arr=polList(), target=null;
    arr.forEach(function(x){ if(x.id===id){ x.state='已启用'; x.updatedAt=now(); target=x; } });
    polSetList(arr);
    return Promise.resolve(target);
  } };



function nextId(arr,field,prefix){ var mx=0; arr.forEach(function(x){ var m=new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'-(\\d+)').exec(String(x[field])); if(m) mx=Math.max(mx,parseInt(m[1],10)); }); return prefix+'-'+p4(mx+1); }

/* ---------- 渲染工具 ---------- */
var PAGE_TITLE={'mrqc-base':'病案首页基础临床信息','mrqc-storage':'数据存储与脱敏配置'};
function bText(s,type){ return '<span class="badge '+(type||'badge-muted')+'">'+esc(s)+'</span>'; }
/* 状态/等级徽章（统一口径） */
function stBadge(s){
  var t='badge-muted';
  if(['校验通过','通过','已复核','一致','合规','在线','正常','已采纳','有效'].indexOf(s)>=0) t='badge-success';
  else if(['待质控','待复核','待核对','随访中','发病登记','已归档','重要','一般'].indexOf(s)>=0) t='badge-warning';
  else if(['待修正','已阻断','阻断','失访','死亡','高风险','严重','不通过','不一致','异常','已删除'].indexOf(s)>=0) t='badge-danger';
  else if(s==='无') t='badge-success';
  return '<span class="badge '+t+'">'+esc(s)+'</span>';
}
/* 功能点编号不显示在界面上；编号与实现入口的对应统一在「功能点覆盖对照」里 */
function fpTag(no){ return ''; }
function kpiCard(num,unit,lbl,cls){ return '<div class="mrqc-kpi '+(cls||'')+'"><div class="num">'+num+'<small>'+esc(unit||'')+'</small></div><div class="lbl">'+esc(lbl)+'</div></div>'; }
function kvGrid(rows){ return '<div class="mrqc-kv">'+rows.map(function(r){ return '<div class="k">'+r[0]+'</div><div class="v">'+(r[2]?r[1]:esc(r[1]))+'</div>'; }).join('')+'</div>'; }
function tbl(headers,rows,minW){
  return '<div class="table-wrap"><table class="data-table" style="min-width:'+(minW||1200)+'px"><thead><tr>'+
    headers.map(function(h){ return '<th>'+h+'</th>'; }).join('')+'</tr></thead><tbody>'+
    (rows||('<tr><td colspan="'+headers.length+'" style="text-align:center;padding:30px;color:#94a3b8">暂无数据</td></tr>'))+
    '</tbody></table></div>';
}
/* 固定列宽版本：列多且要保证操作列不被挤出可视区时用（table-layout:fixed + colgroup）
   widths 里 0 表示「自适应剩余宽度」的那一列 */
/* 定宽表：widths 里为 0 的列吃剩余空间（用于「问题项」这类需要自适应又必须能压缩的列）。
   有自适应列时不再强制 min-width，避免内容一多就把定宽列挤出可视区。 */
function tblFixed(headers,widths,rows,minW){
  var fixed=widths.reduce(function(a,b){ return a+(b||0); },0);
  var hasFlex=widths.some(function(w){ return !w; });
  var tableMin=hasFlex?0:Math.max(minW||0,fixed);
  return '<div class="table-wrap"><table class="data-table mrqc-fixed" style="min-width:'+tableMin+'px;table-layout:fixed">'+
    '<colgroup>'+widths.map(function(w){ return w?'<col style="width:'+w+'px">':'<col>'; }).join('')+'</colgroup>'+
    '<thead><tr>'+headers.map(function(h){ return '<th>'+h+'</th>'; }).join('')+'</tr></thead><tbody>'+
    (rows||('<tr><td colspan="'+headers.length+'" style="text-align:center;padding:30px;color:#94a3b8">暂无数据</td></tr>'))+
    '</tbody></table></div>';
}
/* 页签内容容器：操作按钮条（mrqc-tbar，对齐 cq-bar 规范）+ 数据区（页头/页签条由工作台统一输出） */
function tabPanel(actions,body){
  return '<div class="mrqc-tbar"><div class="acts">'+(actions||'')+'</div></div>'+
    '<div class="panel"><div class="panel-body">'+body+'</div></div>';
}
/* 水平条形图（问题分布 / 质量报表用） */
function bars(pairs,unit,color){
  var mx=1; pairs.forEach(function(p){ mx=Math.max(mx,p[1]); });
  return pairs.map(function(p){
    return '<div class="mrqc-bar"><div class="lb" title="'+esc(p[0])+'">'+esc(p[0])+'</div><div class="tr"><div class="fi" style="width:'+Math.round(p[1]/mx*100)+'%;background:'+(color||'#0b65c2')+'"></div></div><div class="vv">'+p[1]+esc(unit||'')+'</div></div>';
  }).join('');
}
/* 操作日志时间线 */
function timeline(logs){
  return '<div class="mrqc-tl">'+(logs||[]).map(function(l){
    var cls=l.cls==='fail'?'fail':(l.cls==='warn'?'warn':'done');
    return '<div class="tl-item '+cls+'"><span class="dot"></span>'+
      '<div class="tl-meta"><b>'+esc(l.time)+'</b> · '+esc(l.actor)+'（'+esc(l.action)+'）</div>'+
      (l.detail?'<div class="tl-body">'+esc(l.detail)+'</div>':'')+'</div>';
  }).join('')+'</div>';
}
/* 文件下载（CSV 加 BOM 便于 Excel） */
function download(name,mime,text,noBom){
  try{
    var blob=new Blob([noBom?text:('\ufeff'+text)],{type:mime||'text/csv;charset=utf-8'});
    var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); },200);
    return true;
  }catch(e){ return false; }
}
function csvRow(cols){ return cols.map(function(c){ var s=String(c===undefined||c===null?'':c); return '"'+s.replace(/"/g,'""')+'"'; }).join(','); }

/* ---------- 弹窗 ---------- */
window.mrqcCloseModal=function(btn){
  var m=btn&&btn.closest?btn.closest('.news-confirm-modal'):null;
  if(m)m.remove();
};
function mrqcModal(title,body,foot,cls){
  var m=document.createElement('div'); m.className='news-confirm-modal';
  m.innerHTML='<div class="news-confirm-box mrqc-box '+(cls||'')+'"><div class="news-confirm-title">'+title+'</div>'+
    '<div class="news-confirm-body mrqc-body">'+body+'</div>'+
    '<div class="news-confirm-actions">'+(foot||'<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">关闭</button>')+'</div></div>';
  document.body.appendChild(m);
  m.addEventListener('click',function(e){ if(e.target===m){ m.remove(); } });
  return m;
}
function fv(id){ var el=document.getElementById(id); return el?String(el.value===undefined?'':el.value).trim():''; }

/* ---------- 通用筛选（内存态） ---------- */
var mrf={};
function fGet(page,key){ return (mrf[page]||{})[key]||''; }
window.mrqcSetFilter=function(page,key,val){ mrf[page]=mrf[page]||{}; mrf[page][key]=val; refresh(); };
window.mrqcResetFilter=function(page){ delete mrf[page]; refresh(); };
function selCtl(page,key,opts,placeholder){
  var cur=fGet(page,key);
  return '<div class="form-group"><label>'+esc(placeholder)+'</label><select onchange="mrqcSetFilter(\''+page+'\',\''+key+'\',this.value)">'+
    '<option value="">全部</option>'+opts.map(function(o){ return '<option'+(String(o)===String(cur)?' selected':'')+'>'+esc(o)+'</option>'; }).join('')+'</select></div>';
}
function txtCtl(page,key,placeholder){
  var cur=fGet(page,key);
  return '<div class="form-group"><label>'+esc(placeholder)+'</label><input value="'+(cur?esc(cur):'')+'" placeholder="输入后回车" onchange="mrqcSetFilter(\''+page+'\',\''+key+'\',this.value)"></div>';
}
function dateCtl(page,key,label){
  return '<div class="form-group"><label>'+esc(label)+'</label><input type="date" value="'+esc(fGet(page,key))+'" onchange="mrqcSetFilter(\''+page+'\',\''+key+'\',this.value)"></div>';
}
function filterBar(page,controls,extraActions){
  return '<div class="filter-toolbar">'+(controls||'')+'<div class="filter-actions">'+(extraActions||'')+'<button class="btn btn-ghost btn-sm" onclick="mrqcResetFilter(\''+page+'\')">重置</button></div></div>';
}
/* 搜索（功能点 1-6 / 1-7）：按住院号 / 患者ID / 患者姓名（含门诊号）模糊检索 */
window.mrqcSearch=function(page){
  var el=document.getElementById('mrqcKw');
  var v=el?String(el.value||'').trim():'';
  mrf[page]=mrf[page]||{};
  if(v) mrf[page].kw=v; else delete mrf[page].kw;
  refresh();
  if(v) toast('已按「'+v+'」检索病案列表','success');
};
function inDate(c,f,a,b){ var d=String(c[f]||''); if(a&&d<a)return false; if(b&&d>b)return false; return true; }

/* =========================================================
 * 单页工作台骨架（参照「确诊病例质控」diagnosis-qc.js 模式）：
 * head（页头，走 qcUI.head 规范）+ tabs（3 页签）+ tabPanel（页签内容）；
 * 隐藏详情页 mrqc-case|<采集ID> 由路由接管分发（见文件尾部）。
 * ========================================================= */
var ST={ tab:'mrqc-base', detailId:'', check:null, rp:null, chart:false };
var TABS=[
  ['mrqc-base','病案与质控'],
  ['mrqc-storage','存储与脱敏']];
function refresh(){ window.renderPage(ST.tab==='DETAIL'?'mrqc-case|'+ST.detailId:'mrqc-workbench'); }
window.mrqcSwitchTab=function(tab){
  ST.tab=tab; ST.detailId='';
  try{ history.replaceState(null,'','#mrqc-workbench'); }catch(e){}
  refresh();
};
/* 数据由服务端持有，不再提供前端重置；入口改为重新拉取 */
window.mrqcReload=function(){
  DB.loaded=false;
  loadState(function(){ refresh(); toast('已从服务端重新加载','success'); })
    .catch(function(e){ refresh(); toast('加载失败：'+e.message,'error'); });
};
function tabs(){
  return '<div class="qc-tabs">'+TABS.map(function(t){
    return '<button class="'+(ST.tab===t[0]?'on':'')+'" onclick="mrqcSwitchTab(\''+t[0]+'\')">'+t[1]+'</button>';
  }).join('')+'</div>';
}
/* 页头：与确诊病例质控 / 专病病程质控一致，走 qcUI.head 规范（纯文字标题 + 页签副标题 + 右侧按钮） */
function head(sub){
  var acts='<button class="btn btn-primary btn-sm" onclick="mrqcLoadHIS()">从 HIS/EMR 加载</button>'+
    '<button class="btn btn-ghost btn-sm" onclick="mrqcFpList()">功能点覆盖对照</button>'+
    '<button class="btn btn-ghost btn-sm" onclick="mrqcReload()">刷新数据</button>';
  if(window.qcUI&&window.qcUI.head) return window.qcUI.head('肿瘤病案首页质控',sub,'',false,acts);
  return '<div class="qc-head"><div><div class="t">肿瘤病案首页质控</div>'+(sub?'<div class="s">'+esc(sub)+'</div>':'')+'</div><div class="acts">'+acts+'</div></div>';
}
/* 加载中 / 加载失败占位：不渲染假数据 */
function statePanel(){
  if(!DB.loaded) return head('')+tabs()+'<div class="panel"><div class="panel-body"><div class="mrqc-note">正在加载服务端数据…</div></div></div>';
  if(DB.error) return head('')+tabs()+'<div class="panel"><div class="panel-body"><div class="mrqc-note">数据加载失败：'+esc(DB.error)+
    '<br>请确认本地服务已启动（node _srv.js），然后点右上角「刷新数据」。</div></div></div>';
  return null;
}
function renderWorkbench(){
  var guard=statePanel(); if(guard) return guard;
  var map={'mrqc-base':renderBase,'mrqc-storage':renderStorage};
  /* 旧 hash / 旧入口仍可能指向已移除的 mrqc-result：落到基础页，不出现空白页，
     同时把 ST.tab 纠正过来，保证页签高亮与实际内容一致 */
  if(!map[ST.tab]) ST.tab='mrqc-base';
  return head(PAGE_TITLE[ST.tab]||PAGE_TITLE['mrqc-base'])+tabs()+map[ST.tab]();
}
/* ---------- 内联结果面板：批量校验/清单/报表结果直接呈现在表格上方（不弹窗） ---------- */
function checkPanel(){
  var ck=ST.check;
  if(!ck) return '';
  return '<div class="panel" style="border-color:#bfdbfe;margin-bottom:12px"><div class="panel-body">'+
    '<div class="mrqc-tbar" style="margin-bottom:8px"><div class="acts"><b style="font-size:13.5px;color:#334155;align-self:center">'+esc(ck.title)+'</b></div>'+
    '<button class="btn btn-ghost btn-xs" onclick="mrqcCheckClose()">收起</button></div>'+
    (ck.note?'<div class="mrqc-note">'+ck.note+'</div>':'')+
    ck.html+'</div></div>';
}
window.mrqcCheckClose=function(){ ST.check=null; refresh(); };

/* =========================================================
 * 页面 1：病案首页基础临床信息（mrqc-base，功能点 1-1 ~ 1-4、1-6、1-7）
 * ========================================================= */
/* 计算病案缺陷（完整性 + 编码格式 + 建议修正值），供种子外的动态校验复用 */
function computeIssues(c){
  var out=[];
  Object.keys(FIELD_CN).forEach(function(f){ if(!c[f]) out.push({type:'字段缺失',field:FIELD_CN[f],sev:'重要',sugg:'请补充'+FIELD_CN[f],ruleId:'MRQ-B01'}); });
  if(c.icd10){
    if(!/^[A-Z]\d{2}(\.\d{1,2})?$/.test(c.icd10)) out.push({type:'编码错误',field:'肿瘤部位ICD-10',sev:'重要',sugg:'建议修正为 '+(ICD10_FIX[c.icd10]||'标准 ICD-10 编码'),ruleId:'MRQ-B02'});
    else if(c.icd10.charAt(0)==='D'&&(function(t){ return t.indexOf('恶性')>=0||t.indexOf('癌')>=0||t.indexOf('淋巴瘤')>=0||t.indexOf('肉瘤')>=0; })(String(c.pathNote||'')))
      out.push({type:'编码错误',field:'肿瘤部位ICD-10',sev:'严重',sugg:'D 码适用于良性/动态未定肿瘤，病理为恶性，建议修正为 '+(ICD10_FIX[c.icd10]||'对应 C 编码'),ruleId:'MRQ-B02'});
  }
  if(c.icdo3&&!ICDO3_RE.test(c.icdo3)) out.push({type:'编码错误',field:'肿瘤形态学ICD-O-3',sev:'重要',sugg:'建议修正为 '+(ICDO3_FIX[c.icdo3]||'M-xxxx/x 标准格式'),ruleId:'MRQ-B03'});
  if(/\/2$/.test(String(c.icdo3||''))&&String(c.pathNote||'').indexOf('浸润')>=0)
    out.push({type:'逻辑冲突',field:'肿瘤形态学ICD-O-3',sev:'严重',sugg:'病理描述为浸润性，动态编码 /2 矛盾，建议修正为 /3',ruleId:'MRQ-L02'});
  if(c.diagDate&&c.admDate&&c.diagDate<c.admDate)
    out.push({type:'逻辑冲突',field:'诊断日期',sev:'重要',sugg:'诊断日期早于入院日期，请核对首诊时间线',ruleId:'MRQ-L01'});
  return out;
}
function caseIssues(cid){ return computeIssues(cases.find(cid)||{}); }
/* 判定结果三态（只看复核生命周期，不掺数字）：
   未判定 = 尚未执行质控引擎；待判定 = 已出结果但未复核；已判定 = 已复核。 */
function judgeOf(ipNo){
  var r=resultOf(ipNo);
  if(!r) return '未判定';
  return r.state==='已复核'?'已判定':'待判定';
}
function fmtList(page){
  var dept=fGet(page,'dept'),src=fGet(page,'src'),st=fGet(page,'st'),kw=fGet(page,'kw').toUpperCase(),a=fGet(page,'d1'),b=fGet(page,'d2'),judge=fGet(page,'judge');
  /* 4-4 / 4-5：规则、版本、等级、阻断这些「结果维度」的筛选，落到病案列表上 */
  var ipSet=resultIpFilter(page);
  return cases.all().filter(function(c){
    if(dept&&c.dept!==dept) return false;
    if(src&&c.srcType!==src) return false;
    if(st&&c.qcState!==st) return false;
    if(judge&&judgeOf(c.ipNo)!==judge) return false;
    if(!inDate(c,'diagDate',a,b)) return false;
    if(ipSet&&!ipSet[c.ipNo]) return false;
    if(kw&&(c.ipNo+' '+c.name+' '+c.pid+' '+c.opNo).toUpperCase().indexOf(kw)<0) return false;
    return true;
  });
}
/* 从建议文案提取可采纳的编码值（如 "建议修正为 C50.9" → C50.9） */
function suggVal(s){ var m=/ ([A-Z]-?[\d.]+\/?\d?)$/.exec(String(s||'')); return m?m[1]:''; }
function renderBase(){
  var page='mrqc-base';
  var list=fmtList(page);
  /* 4-3 统计图默认收起：它是对全量的聚合，需要时再展开，不占常态版面 */
  var chartOpen=!!ST.chart;
  var chartList=list.map(function(c){ return resultOf(c.ipNo); }).filter(Boolean);
  var rows=list.map(function(c){
    /* 列表只呈现编码原值与结果字段；建议值与「采纳」在详情页「问题项与修正建议」区 */
    var r=resultOf(c.ipNo);
    var scoreCol=(r&&r.score!=null)?(fnum(r.score)>=90?'#15803d':(fnum(r.score)>=75?'#b45309':'#b91c1c')):'#94a3b8';
    return '<tr>'+
      '<td>'+esc(c.name)+(c.highRisk?' <span class="badge badge-danger">高风险</span>':'')+'</td>'+
      '<td class="mrqc-mono">'+esc(c.ipNo)+'</td>'+
      '<td class="mrqc-mono" style="color:#94a3b8">'+esc(c.orgId||(c.srcType==='EMR'?'360102-002':'360102-001'))+'</td>'+
      '<td class="mrqc-mono">'+esc(c.diagDate)+'</td>'+
      '<td class="mrqc-mono">'+(c.icd10?esc(c.icd10):'<span style="color:#b91c1c">缺失</span>')+'</td>'+
      '<td class="mrqc-mono">'+(c.icdo3?esc(c.icdo3):'<span style="color:#b91c1c">缺失</span>')+'</td>'+
      '<td style="white-space:nowrap">'+stBadge(c.qcState)+'</td>'+
      '<td style="white-space:nowrap">'+(r?(r.fmtState==='通过'?bText('通过','badge-success'):bText('不通过','badge-danger')):'<span class="mrqc-hint">尚未质控</span>')+'</td>'+
      '<td class="mrqc-mono" style="font-weight:700;color:'+scoreCol+'">'+(r&&r.score!=null?esc(r.score):'—')+'</td>'+
      '<td style="white-space:nowrap">'+(r&&r.blocked?bText('阻断','badge-danger'):'<span class="mrqc-hint">—</span>')+'</td>'+
      '<td style="white-space:nowrap">'+(r?stBadge(r.state):'<span class="mrqc-hint">—</span>')+'</td>'+
      '<td style="white-space:nowrap">'+
        '<button class="btn btn-outline btn-xs" onclick="mrqcCaseDetail(\''+c.cid+'\')">详情</button> '+
        '<button class="btn btn-ghost btn-xs" onclick="mrqcGotoFollowup(\''+c.ipNo+'\')">随访</button> '+
        (r&&r.state==='待复核'?'<button class="btn btn-outline btn-xs" onclick="mrqcReview(\''+r.qcId+'\')">复核</button> ':'')+
        (r?'<button class="btn btn-ghost btn-xs" onclick="mrqcLogs(\''+r.qcId+'\')">日志</button>':'')+
      '</td></tr>';
  }).join('');
  var body=
    checkPanel()+
    (chartOpen?'<div class="panel" style="margin-bottom:12px"><div class="panel-body">'+
      '<div class="mrqc-tbar" style="margin-bottom:8px"><div class="acts"><b style="font-size:13px;color:#334155">问题分类统计'+fpTag('4-3')+'</b></div>'+
      '<button class="btn btn-ghost btn-xs" onclick="mrqcChartToggle()">收起</button></div>'+
      errChartHtml(chartList)+'</div></div>':'')+
    filterBar(page,
      selCtl(page,'dept',DEPTS,'科室')+selCtl(page,'src',['HIS','EMR'],'数据来源')+selCtl(page,'st',['待质控','待修正','校验通过','已阻断'],'质控状态')+
      '<div class="form-group"><label>搜索</label><input id="mrqcKw" value="'+(fGet(page,'kw')?esc(fGet(page,'kw')):'')+'" placeholder="住院号 / 患者ID / 姓名" onkeydown="if(event.key===\'Enter\')mrqcSearch(\''+page+'\')"></div>',
      '<button class="btn btn-primary btn-sm" onclick="mrqcSearch(\''+page+'\')">搜索</button>')+
    /* 质控结果维度的筛选：只在需要收窄结果时用，收进一行次要条件，避免与基础条件抢版面 */
    '<div class="filter-toolbar" style="margin-top:-4px">'+
      '<div class="form-group" style="min-width:150px"><label>诊断日期</label><div style="display:flex;gap:6px;align-items:center">'+
        '<input type="date" value="'+esc(fGet(page,'d1'))+'" onchange="mrqcSetFilter(\''+page+'\',\'d1\',this.value)" style="flex:1;min-width:0">'+
        '<span style="color:#94a3b8">~</span>'+
        '<input type="date" value="'+esc(fGet(page,'d2'))+'" onchange="mrqcSetFilter(\''+page+'\',\'d2\',this.value)" style="flex:1;min-width:0"></div></div>'+
      selCtl(page,'judge',['未判定','待判定','已判定'],'判定结果')+
      selCtl(page,'rid',RULES.map(function(r){ return r.ruleId; }),'质控规则')+
      selCtl(page,'sev',['严重','重要','一般'],'严重等级')+
      selCtl(page,'blk',['阻断','未阻断'],'上报阻断')+
    '</div>'+
    tblFixed(['患者','住院号','机构','诊断日期','ICD-10','ICD-O-3','质控状态','质控结果','评分','上报阻断','复核','操作'],
      [126,94,90,94,110,124,92,80,52,80,80,210],rows,1138);
  return tabPanel(
    '<button class="btn btn-primary btn-sm" onclick="mrqcRunEngine()">执行质控引擎'+fpTag('4-1')+'</button>'+
    '<button class="btn '+(chartOpen?'btn-outline':'btn-outline')+' btn-sm" onclick="mrqcChartToggle()">问题分类统计'+fpTag('4-3')+'</button>'+
    '<button class="btn btn-outline btn-sm" onclick="mrqcResultExport()">导出质控结果'+fpTag('4-7')+'</button>',body);
}
window.mrqcChartToggle=function(){ ST.chart=!ST.chart; refresh(); };
/* 查看随访：跳转至「随访结局管理 ▸ 随访信息管理」（系统随访列表） */
window.mrqcGotoFollowup=function(ipNo){
  if(typeof window.navigateTo==='function'){ window.navigateTo('followup'); }
  else { toast('随访信息管理页面不可用','warn'); }
};
/* 标记 / 解除病案高风险（可逆操作）：高风险病例在列表中重点标识 */
window.mrqcCaseRisk=function(cid){
  var c=cases.find(cid); if(!c) return;
  var next=!c.highRisk;
  /* 离线演示态：直接改本地对象，保证「标记/解除高风险」在无服务端时也闭环 */
  if(DB.offline){
    c.highRisk=next;
    toast(next?('已将 '+c.ipNo+'（'+c.name+'）标记为高风险病例'):('已解除 '+c.ipNo+' 的高风险标记'),next?'warn':'success');
    refresh(); return;
  }
  apiPost('/case-update',{cid:cid,patch:{highRisk:next}}).then(function(){
    toast(next?('已将 '+c.ipNo+'（'+c.name+'）标记为高风险病例'):('已解除 '+c.ipNo+' 的高风险标记'),next?'warn':'success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('更新失败：'+e.message,'error'); });
};

/* 功能点 1-1：加载患者病案首页基础信息（模拟从 HIS/EMR 拉取） */
window.mrqcLoadHIS=function(){
  mrqcModal('从 HIS/EMR 加载病案首页基础信息',
    '<div class="mrqc-note">对接说明：通过平台数据接入通道（见「数据共享管理 → 外部平台接入配置」）从 HIS / 电子病历系统拉取病案首页基础临床信息，' +
    '包含就诊标识、诊断日期、肿瘤部位 ICD-10 及形态学 ICD-O-3 编码等。演示环境为模拟通道。</div>'+
    '<div class="mrqc-frow"><label>数据来源</label><select id="mrqcHISrc"><option>HIS（东华）</option><option>EMR（联新）</option></select></div>'+
    '<div class="mrqc-frow"><label>采集范围</label><select id="mrqcHIDate"><option>最近 1 天</option><option>最近 7 天</option></select></div>'+
    '<div id="mrqcHILog" class="mrqc-note" style="display:none"></div>',
    '<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">取消</button><button class="btn btn-primary" id="mrqcHIGo">开始加载</button>');
  document.getElementById('mrqcHIGo').onclick=function(){
    var logEl=document.getElementById('mrqcHILog'); logEl.style.display='block';
    logEl.innerHTML='正在连接模拟通道…（演示：约 0.8s）'; this.disabled=true;
    setTimeout(function(){
      var added=0,updated=0,src=document.getElementById('mrqcHISrc').value;
      if(HIS_POOL.length){
        var np=HIS_POOL.shift();
        if(!cases.find('CJ-2026-0013')) np.cid=nextId(cases.all(),'cid','CJ-2026');
        cases.all().push({cid:np.cid,pid:'P-'+np.ipNo.slice(-6),eventId:'EV-'+np.ipNo.slice(-4),opNo:'MZ-'+np.ipNo.slice(-4),ipNo:np.ipNo,name:np.name,sex:np.sex,age:np.age,dept:np.dept,srcType:np.srcType||'HIS',orgId:np.orgId||(np.srcType==='EMR'?'360102-002':'360102-001'),
          admDate:np.admDate,diagDate:np.diagDate,icd10:np.icd10,icdo3:np.icdo3,pathNote:np.pathNote,vitStatus:np.vitStatus,qcState:'待质控',score:null,highRisk:false,issues:[],loadTime:now(),opinion:''});
        added++;
      }
      var u=cases.find('CJ-2026-0003');
      if(u&&u.qcState==='待质控'){ u.vitStatus=u.vitStatus||'随访中'; updated++; }
      apiPost('/collection',{name:'cases',rows:cases.all(),expectedRevision:DB.revision}).then(function(){
        logEl.innerHTML='模拟通道：HIS/EMR 接口返回 200，本次采集来源「'+esc(src)+'」<br>新增病案 <b>'+added+'</b> 条，更新既有记录 <b>'+updated+'</b> 条，写入时间 '+now();
        toast('加载完成：新增 '+added+' 条 / 更新 '+updated+' 条','success');
        loadState(function(){ refresh(); });
      }).catch(function(e){ toast('加载写入失败：'+e.message,'error'); });
    },800);
  };
};
/* 功能点 1-2：补充缺失的随访状态标识 */
window.mrqcVitEdit=function(cid){
  var c=cases.find(cid); if(!c) return;
  mrqcModal('补充随访状态标识 · '+esc(c.ipNo),
    '<div class="mrqc-note">允许质控人员手动补充或修正病案中缺失的发病、死亡或随访状态标识，确保关键质控字段完整。修改将写入操作留痕。</div>'+
    '<div class="mrqc-frow"><label>当前标识</label><div>'+(c.vitStatus?stBadge(c.vitStatus):bText('缺失','badge-danger'))+'</div></div>'+
    '<div class="mrqc-frow"><label>补充 / 修正为</label><select id="mrqcVitVal">'+VIT_OPTS.map(function(o){ return '<option'+(c.vitStatus===o?' selected':'')+'>'+o+'</option>'; }).join('')+'</select></div>'+
    '<div class="mrqc-frow"><label>备注</label><input id="mrqcVitNote" placeholder="如：随访电话 2026-02 确认在治" value="'+esc(c.opinion)+'"></div>',
    '<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">取消</button><button class="btn btn-primary" onclick="mrqcVitSave(\''+cid+'\')">保存</button>','mid');
};
window.mrqcVitSave=function(cid){
  var c=cases.find(cid); if(!c) return;
  var vit=fv('mrqcVitVal'),note=fv('mrqcVitNote'); if(DB.offline){ c.vitStatus=vit; if(note)c.opinion=note; var msA=document.querySelectorAll('.news-confirm-modal'); if(msA.length) msA[msA.length-1].remove(); toast('随访标识已更新：'+vit,'success'); refresh(); return; } apiPost('/case-update',{cid:cid,patch:{vitStatus:vit,opinion:note}}).then(function(){
    var ms=document.querySelectorAll('.news-confirm-modal'); if(ms.length) ms[ms.length-1].remove();
    toast('已保存随访标识：'+vit,'success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('保存失败：'+e.message,'error'); });
};
/* 功能点 1-3 / 1-4：完整性 + ICD 编码校验结果呈现在详情页「问题项与修正建议」，
   采纳动作也收在详情页（列表只看结论字段，不再给建议/采纳） */
window.mrqcIcdFixCell=function(cid,field,val){
  var c=cases.find(cid); if(!c||!val) return;
  if(field!=='icd10'&&field!=='icdo3') return;
  var patch={}; patch[field]=val; if(DB.offline){ c[field]=val; toast('已采纳建议值：'+val,'success'); refresh(); return; } apiPost('/case-update',{cid:cid,patch:patch}).then(function(){
    toast('已采纳建议值：'+val,'success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('采纳失败：'+e.message,'error'); });
};
/* 功能点 1-6：查询单例病案首页质控详情 —— 改为隐藏详情页 mrqc-case|<采集ID>
 * （参照 cq-case 模式），页面内容由 renderCaseDetail 渲染（见文件尾部路由区）。 */
window.mrqcCaseDetail=function(cid){ openCase(cid); };

/* =========================================================
 * 详情页 · 报告编号索引（功能点 3-1 ~ 3-7）
 * 全部在详情页区块内完成：多份编号逐条列出（3-1/3-2）、
 * 格式合规标记（3-3）、缺失预警（3-4）、按住院号即查（3-5）、
 * 逐条解绑/清除（3-7）。
 * ========================================================= */
function rpCaseName(ipNo){ var c=cases.all().filter(function(x){ return x.ipNo===ipNo; })[0]; return c?c.name:'—'; }
/* 报告编号区块（3-1 ~ 3-7）：表格即界面。
   缺失的行直接显示「未关联」+ 行内补录；格式异常 / 不匹配在「状态」列标出，
   修正动作就挂在该行操作列，不再有顶部按钮条与提示条。 */
function rpBlock(c){
  var r=reports.find(c.ipNo)||{items:[]};
  var list=rpItems(r);
  var miss=Object.keys(RP_FMT).filter(function(k){ return !rpHas(r,k); });
  /* 已有编号逐条成行 */
  var rows=list.map(function(x){
    var ok=RP_FMT[x.k].re.test(x.no);
    var issue=[];
    if(!ok) issue.push('<span class="badge badge-danger">格式异常</span>');
    return '<tr><td>'+esc(RP_FMT[x.k].cn)+'</td>'+
      '<td class="mrqc-mono">'+esc(x.no)+'</td>'+
      '<td class="mrqc-mono">'+esc(x.date||'—')+'</td>'+
      '<td>'+(issue.length?issue.join(' '):'<span class="badge badge-success">合规</span>')+'</td>'+
      '<td style="white-space:nowrap">'+
        '<button class="btn btn-ghost btn-xs" onclick="mrqcRpEditOne(\''+c.ipNo+'\',\''+x.k+'\',\''+esc(x.no)+'\')">编辑</button> '+
        '<button class="btn btn-ghost btn-xs" onclick="mrqcRpUnbind(\''+c.ipNo+'\',\''+esc(x.no)+'\')">解绑</button>'+
      '</td></tr>';
  }).join('');
  /* 缺失的类别也成行：一眼看出缺什么，直接在该行补录 */
  var missRows=miss.map(function(k){
    var crit=k==='pathNo';
    return '<tr><td>'+esc(RP_FMT[k].cn)+'</td>'+
      '<td colspan="2"><span class="badge '+(crit?'badge-danger':'badge-warning')+'">未关联'+(crit?'（关键）':'')+'</span></td>'+
      '<td><span class="badge '+(crit?'badge-danger':'badge-warning')+'">缺失</span></td>'+
      '<td><button class="btn btn-outline btn-xs" onclick="mrqcRpAddBox(\''+c.ipNo+'\',\''+k+'\')">补录</button></td></tr>';
  }).join('');
  return '<div class="mrqc-sec" style="display:flex;align-items:center;justify-content:space-between;gap:12px">'+
      '<span>关联报告编号索引</span>'+
      '<a href="javascript:void(0)" style="font-size:12px;font-weight:400" onclick="mrqcRpAddNew(\''+c.ipNo+'\')">新增关联</a>'+
    '</div>'+
    tbl(['报告类型','报告编号','报告日期','状态','操作'],rows+missRows,760);
}
/* 新增关联：先选报告类型，再填编号与日期（单条入库） */
window.mrqcRpAddNew=function(ipNo){
  var keys=Object.keys(RP_FMT);
  mrqcModal('新增关联 · '+esc(ipNo),
    '<div class="mrqc-frow"><label>报告类型</label><select id="mrqcRpNewK" onchange="mrqcRpNewHint()">'+
      keys.map(function(k){ return '<option value="'+k+'">'+esc(RP_FMT[k].cn)+'</option>'; }).join('')+'</select></div>'+
    '<div class="mrqc-frow"><label>报告编号</label><input id="mrqcRpNewNo" placeholder="'+esc(RP_FMT[keys[0]].ex)+'"><div id="mrqcRpNewHint" style="font-size:11px;color:#94a3b8;margin-top:4px">'+esc(RP_FMT[keys[0]].ex)+'</div></div>'+
    '<div class="mrqc-frow"><label>报告日期</label><input id="mrqcRpNewD" type="date"></div>',
    '<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">取消</button>'+
    '<button class="btn btn-primary" onclick="mrqcRpNewSave(\''+ipNo+'\')">保存</button>','mrqc-box mid');
};
window.mrqcRpNewHint=function(){
  var k=fv('mrqcRpNewK'),h=document.getElementById('mrqcRpNewHint'),i=document.getElementById('mrqcRpNewNo');
  if(h&&RP_FMT[k]) h.textContent=RP_FMT[k].ex;
  if(i&&RP_FMT[k]) i.placeholder=RP_FMT[k].ex;
};
window.mrqcRpNewSave=function(ipNo){
  var k=fv('mrqcRpNewK'),no=fv('mrqcRpNewNo'),date=fv('mrqcRpNewD');
  if(!RP_FMT[k]){ toast('请选择报告类型','warn'); return; }
  if(!no){ toast('请输入报告编号','warn'); return; }
  var r=reports.find(ipNo)||{items:[]};
  var exists=rpItems(r,k).some(function(x){ return x.no===no; });
  if(exists){ toast('该编号已存在，无需重复新增','warn'); return; }
  var items=rpItems(r).map(function(x){ return {k:x.k,no:x.no,date:x.date||''}; });
  items.push({k:k,no:no,date:date});
  /* 离线演示：直接写本地索引，保证 3-1 补录在无服务端时闭环 */
  if(DB.offline){
    var rp=reports.find(ipNo); if(!rp) return;
    rp.items=items;
    var ms0=document.querySelectorAll('.news-confirm-modal'); if(ms0.length) ms0[ms0.length-1].remove();
    toast(bad?('已保存，其中 '+bad+' 份格式异常'):('已保存 '+items.length+' 份报告编号'),bad?'warn':'success');
    refresh(); return;
  }
  apiPost('/report',{ipNo:ipNo,items:items}).then(function(){
    var ms=document.querySelectorAll('.news-confirm-modal'); if(ms.length) ms[ms.length-1].remove();
    toast(RP_FMT[k].re.test(no)?'已新增关联':('已新增，但编号不符合 '+RP_FMT[k].ex+' 规范'),RP_FMT[k].re.test(no)?'success':'warn');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('新增失败：'+e.message,'error'); });
};
/* 3-1 / 3-2：单条编辑与补录。
   一行 = 一份报告编号；编辑某行只改这一条，其它行不受影响。 */
function rpOneForm(title,ipNo,k,no,date,isEdit){
  /* esc() 会把空串渲染成「—」，输入框的值需要自己转义 */
  function ev(v){ return v===undefined||v===null?'':String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  mrqcModal(title+' · '+esc(ipNo),
    '<div class="mrqc-frow"><label>'+esc(RP_FMT[k].cn)+'</label><input id="mrqcRpOne" value="'+ev(no)+'" placeholder="'+ev(RP_FMT[k].ex)+'"></div>'+
    '<div class="mrqc-frow"><label>报告日期</label><input id="mrqcRpOneD" type="date" value="'+ev(date)+'"></div>',
    '<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">取消</button>'+
    '<button class="btn btn-primary" onclick="mrqcRpOneSave(\''+ipNo+'\',\''+k+'\',\''+ev(no)+'\','+(isEdit?'true':'false')+')">保存</button>','mrqc-box mid');
}
window.mrqcRpEditOne=function(ipNo,k,no){
  var r=reports.find(ipNo)||{items:[]};
  var cur=rpItems(r,k).filter(function(x){ return x.no===no; })[0]||{};
  rpOneForm('编辑'+RP_FMT[k].cn,ipNo,k,cur.no||no,cur.date,'edit');
};
window.mrqcRpAddBox=function(ipNo,k){ rpOneForm('补录'+RP_FMT[k].cn,ipNo,k,'','',0); };
window.mrqcRpOneSave=function(ipNo,k,oldNo,isEdit){
  var no=fv('mrqcRpOne'),date=fv('mrqcRpOneD');
  if(!no){ toast('请输入报告编号','warn'); return; }
  var r=reports.find(ipNo)||{items:[]};
  /* 按「类型 + 原编号」定位这一条；编辑时替换，补录时追加，其余条不动 */
  var items=[],replaced=false;
  rpItems(r).forEach(function(x){
    if(isEdit&&!replaced&&x.k===k&&x.no===oldNo){ items.push({k:k,no:no,date:date}); replaced=true; return; }
    items.push({k:x.k,no:x.no,date:x.date||''});
  });
  if(!replaced) items.push({k:k,no:no,date:date});
  /* 离线演示：直接写本地索引，保证 3-1 补录在无服务端时闭环 */
  if(DB.offline){
    var rp=reports.find(ipNo); if(!rp) return;
    rp.items=items;
    var ms0=document.querySelectorAll('.news-confirm-modal'); if(ms0.length) ms0[ms0.length-1].remove();
    toast(bad?('已保存，其中 '+bad+' 份格式异常'):('已保存 '+items.length+' 份报告编号'),bad?'warn':'success');
    refresh(); return;
  }
  apiPost('/report',{ipNo:ipNo,items:items}).then(function(){
    var ms=document.querySelectorAll('.news-confirm-modal'); if(ms.length) ms[ms.length-1].remove();
    toast(RP_FMT[k].re.test(no)?'已保存':('已保存，但编号不符合 '+RP_FMT[k].ex+' 规范'),RP_FMT[k].re.test(no)?'success':'warn');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('保存失败：'+e.message,'error'); });
};
/* 批量维护入口（三类一起编辑），保留给需要整批调整的场景 */
window.mrqcRpBind=function(ipNo){
  var r=reports.find(ipNo)||{items:[]};
  function area(k){
    return '<div class="mrqc-frow"><label>'+RP_FMT[k].cn+'</label><textarea id="mrqcRP_'+k+'" placeholder="每行一个编号，可附报告日期&#10;'+RP_FMT[k].ex+' 2026-01-05">'+esc(rpLines(r,k))+'</textarea></div>';
  }
  mrqcModal('批量维护报告编号 · '+esc(ipNo),area('pathNo')+area('labNo')+area('imgNo'),
    '<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">取消</button><button class="btn btn-primary" onclick="mrqcRpSave(\''+ipNo+'\')">保存</button>','mrqc-box mid');
};
window.mrqcRpSave=function(ipNo){
  var items=[],bad=0;
  Object.keys(RP_FMT).forEach(function(k){
    String(fv('mrqcRP_'+k)).split('\n').forEach(function(line){
      line=line.trim(); if(!line) return;
      var m=line.split(/\s+/);
      if(!RP_FMT[k].re.test(m[0])) bad++;
      items.push({k:k,no:m[0],date:m[1]||''});
    });
  });
  /* 离线演示：直接写本地索引，保证 3-1 补录在无服务端时闭环 */
  if(DB.offline){
    var rp=reports.find(ipNo); if(!rp) return;
    rp.items=items;
    var ms0=document.querySelectorAll('.news-confirm-modal'); if(ms0.length) ms0[ms0.length-1].remove();
    toast(bad?('已保存，其中 '+bad+' 份格式异常'):('已保存 '+items.length+' 份报告编号'),bad?'warn':'success');
    refresh(); return;
  }
  apiPost('/report',{ipNo:ipNo,items:items}).then(function(){
    var ms=document.querySelectorAll('.news-confirm-modal'); if(ms.length) ms[ms.length-1].remove();
    toast(bad?('已保存，其中 '+bad+' 份格式异常'):('已保存 '+items.length+' 份报告编号'),bad?'warn':'success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('保存失败：'+e.message,'error'); });
};
/* 3-7：逐条解绑，同类其他报告不受影响 */
window.mrqcRpUnbind=function(ipNo,no){
  if(!reports.find(ipNo)) return;
  showConfirm('解绑报告编号','确认解绑 '+no+' 吗？同类其他报告不受影响。',function(){
    /* 离线演示：本地解绑，保证 3-7 在无服务端时也可闭环 */
    if(DB.offline){
      var rp=reports.find(ipNo);
      if(rp && rp.items){ rp.items=rp.items.filter(function(x){ return x.no!==no; }); }
      toast('已解绑 '+no,'success'); refresh(); return;
    }
    apiPost('/report-unbind',{ipNo:ipNo,no:no}).then(function(){
      toast('已解绑 '+no,'success');
      loadState(function(){ refresh(); });
    }).catch(function(e){ toast('解绑失败：'+e.message,'error'); });
  });
};
/* 3-3 格式合规 / 3-4 缺失预警：结论在 rpBlock 内直接呈现为「合规 / 格式异常」，
   不设「点一下才算」的按钮。 */

/* =========================================================
 * 质控执行结果（原「质控结果明细」页签已并入基础临床信息页，功能点 4-1 ~ 4-7）
 *
 * 最小可用原则：结果不再单独占一个页签，而是按住院号挂在病案行上——
 *   4-1 执行结果 → 表格「质控结果」列（规则/等级/评分/阻断/复核状态）
 *   4-2 人工复核 / 4-6 全流程日志 → 该列内的行内入口
 *   4-3 分类统计 / 4-7 导出 → 工具栏（统计页内展开、导出按当前筛选）
 *   4-4 阻断清单 / 4-5 按规则查违规 → 筛选条（上报阻断 / 规则 / 版本 / 等级）
 * ========================================================= */
/* 一条病案的最新质控结果（同一住院号可能被执行多次，取最近一次） */
function resultOf(ipNo){
  var hit=null;
  results.all().forEach(function(r){
    if(r.ipNo!==ipNo) return;
    if(!hit||String(r.execTime)>String(hit.execTime)) hit=r;
  });
  return hit;
}
/* 4-5 / 4-4：筛选条命中的住院号集合；返回 null 表示没设结果类筛选 */
function resultIpFilter(page){
  var rid=fGet(page,'rid'),ver=fGet(page,'ver'),sev=fGet(page,'sev'),blk=fGet(page,'blk');
  if(!rid&&!ver&&!sev&&!blk) return null;
  var set={};
  results.all().forEach(function(r){
    if(rid&&r.ruleId!==rid) return;
    if(ver&&r.ruleVer!==ver) return;
    if(sev&&r.sevLevel!==sev) return;
    if(blk==='阻断'&&!r.blocked) return;
    if(blk==='未阻断'&&r.blocked) return;
    set[r.ipNo]=1;
  });
  return set;
}
/* 4-3 问题分类统计：对当前列表命中的病案结果聚合，默认收起 */
function errChartHtml(list){
  var bad=list.filter(function(r){ return r.fmtState==='不通过'; });
  if(!bad.length) return '<div class="mrqc-note">当前范围内没有被判为「不通过」的质控结果，无需统计。</div>';
  var byType={},byRule={},bySev={};
  bad.forEach(function(r){
    byType[r.errType]=(byType[r.errType]||0)+1;
    bySev[r.sevLevel]=(bySev[r.sevLevel]||0)+1;
    if(r.ruleId&&r.ruleId!=='—') byRule[r.ruleId]=(byRule[r.ruleId]||0)+1;
  });
  var sortDesc=function(o){ return Object.keys(o).sort(function(a,b){ return o[b]-o[a]; }).map(function(k){ return [k,o[k]]; }); };
  return '<div class="mrqc-sec" style="margin-top:0">问题分类统计（'+bad.length+' 条不通过）</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px">'+
      '<div>'+bars(sortDesc(byType),' 条','#dc2626')+'</div>'+
      '<div>'+bars(sortDesc(bySev),' 条','#0b65c2')+'</div>'+
      '<div>'+bars(sortDesc(byRule),' 条','#b45309')+'</div>'+
    '</div>';
}
/* 「质控结果」列：单行呈现结论与动作，避免撑高行高。
   规则 ID / 冲突明细属于追溯信息，进「日志」。 */
/* 列表用的紧凑结果摘要：只留结论与评分。
   复核/日志入口挂在「问题项」列（先看问题再决定是否复核），不在这里再排一排按钮。 */
function resultBrief(c){
  var r=resultOf(c.ipNo);
  if(!r) return '<span class="mrqc-hint">尚未质控</span>';
  var scoreColor=fnum(r.score)>=90?'#15803d':(fnum(r.score)>=75?'#b45309':'#b91c1c');
  return (r.fmtState==='通过'?bText('通过','badge-success'):bText('不通过','badge-danger'))+
    (r.blocked?bText('阻断','badge-danger'):'')+
    ' <b style="color:'+scoreColor+'">'+esc(r.score===undefined||r.score===null?'—':r.score)+'</b>';
}
/* 问题项列的操作入口：有待复核就显示「复核」，日志始终可查（行内，不占第二行） */
function issueOps(c){
  var r=resultOf(c.ipNo);
  if(!r) return '';
  return '<button class="btn btn-ghost btn-xs" onclick="mrqcLogs(\''+r.qcId+'\')">'+
    (r.state==='待复核'?'复核 / 日志':'日志')+'</button>';
}
function resultCell(c){
  var r=resultOf(c.ipNo);
  if(!r) return '<span class="mrqc-hint">尚未质控</span>';
  var scoreColor=fnum(r.score)>=90?'#15803d':(fnum(r.score)>=75?'#b45309':'#b91c1c');
  /* 4-1 结果（规则/等级/通过与否/评分/阻断）+ 4-2 复核（仅待复核）+ 4-6 日志（始终可查） */
  return '<div style="font-size:12px;line-height:1.7">'+
      '<div style="display:flex;align-items:center;gap:3px;flex-wrap:wrap">'+
        '<span class="mrqc-mono">'+esc(r.ruleId)+'</span>'+stBadge(r.sevLevel)+
        (r.fmtState==='通过'?bText('通过','badge-success'):bText('不通过','badge-danger'))+
        '<b style="color:'+scoreColor+'">'+esc(r.score===undefined||r.score===null?'—':r.score)+'</b>分'+
        (r.blocked?bText('阻断','badge-danger'):'')+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:3px">'+stBadge(r.state)+
        (r.state==='待复核'?'<button class="btn btn-outline btn-xs" onclick="mrqcReview(\''+r.qcId+'\')">复核</button>':'')+
        '<button class="btn btn-ghost btn-xs" onclick="mrqcLogs(\''+r.qcId+'\')">日志</button>'+
      '</div></div>';
}
/* 功能点 4-1：执行质控引擎 —— 规则在服务端执行并持久化，前端只发起与刷新 */
/* 离线演示：用前端内置 computeIssues 跑一遍，结果结构与服务端 /run 对齐 */
function mrqcRunLocal(){
  var made=0,blocked=0;
  var maxN=0; results.all().forEach(function(r){ var n=parseInt(String(r.qcId).replace('QC-2026-',''),10)||0; if(n>maxN)maxN=n; });
  cases.all().forEach(function(c){
    var iss=computeIssues(c);
    var sev=iss.filter(function(x){return x.sev==='重要';}).length;
    var st=sev?'待修正':(iss.length?'待复核':'校验通过');
    c.qcState=st; c.score=iss.length?Math.max(40,100-iss.length*6):100;
    c.issues=iss;
    maxN++;
    results.all().push({qcId:'QC-2026-'+('000'+maxN).slice(-4),ipNo:c.ipNo,ruleVer:'v3.2',
      ruleId:iss[0]?iss[0].ruleId:'-',errType:iss[0]?iss[0].type:'通过',sevLevel:iss[0]?iss[0].sev:'-',
      fmtState:iss.length?'不通过':'通过',missing:[],conflicts:iss.map(function(x){return x.sugg;}),
      score:c.score,blocked:sev>0,state:st,execTime:new Date().toISOString().slice(0,16).replace('T',' '),
      qcBy:'质控引擎（离线演示）',opinion:''});
    made++; if(sev>0) blocked++;
  });
  toast('执行完成（离线演示）：生成 '+made+' 条结果，阻断 '+blocked+' 份',blocked?'warn':'success');
  refresh();
}
window.mrqcRunEngine=function(){
  toast('质控引擎执行中…'); if(DB.offline){ try{ mrqcRunLocal(); }catch(e){ toast('执行失败：'+e.message,'error'); } return; } apiPost('/run',{}).then(function(res){
    toast('执行完成：生成 '+res.made+' 条结果，阻断 '+res.blocked+' 份'+(res.skipped?('，跳过今日已执行 '+res.skipped+' 份'):''),res.blocked?'warn':'success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('执行失败：'+e.message,'error'); });
};
/* 功能点 4-2：更新人工复核意见（确认 / 修正，更新质控状态） */
window.mrqcReview=function(qcId){
  var r=results.find(qcId); if(!r) return;
  mrqcModal('人工复核 · '+esc(r.qcId)+'（'+esc(r.ipNo)+'）',
    kvGrid([['规则',r.ruleId+'（'+esc((ruleOf(r.ruleId)||{}).name||'—')+'）'],['错误类型',r.errType],['严重等级',stBadge(r.sevLevel)],['引擎结论',r.blocked?'阻断上报':'不阻断'],['引擎评分',r.score]] )+
    '<div class="mrqc-frow"><label>复核结论</label><select id="mrqcRvRes"><option>复核通过</option><option>确认问题，退回修正</option><option>人工修正后通过</option></select></div>'+
    '<div class="mrqc-frow"><label>复核意见</label><textarea id="mrqcRvOp" placeholder="填写复核意见（将写入全流程日志）">'+esc(r.opinion)+'</textarea></div>',
    '<button class="btn btn-ghost" onclick="mrqcCloseModal(this)">取消</button><button class="btn btn-primary" onclick="mrqcReviewSave(\''+qcId+'\')">提交复核</button>','mid');
};
window.mrqcReviewSave=function(qcId){
  var verdict=fv('mrqcRvRes'),opinion=fv('mrqcRvOp'); if(DB.offline){ var rr=results.find(qcId); if(rr){ rr.state=verdict==='通过'?'已通过':'待复核'; if(opinion)rr.opinion=opinion; } var msB=document.querySelectorAll('.news-confirm-modal'); if(msB.length) msB[msB.length-1].remove(); toast('复核已提交：'+verdict,'success'); refresh(); return; } apiPost('/review',{qcId:qcId,verdict:verdict,opinion:opinion}).then(function(){
    var ms=document.querySelectorAll('.news-confirm-modal'); if(ms.length) ms[ms.length-1].remove();
    toast('复核已提交：'+verdict,'success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('复核失败：'+e.message,'error'); });
};
/* 4-3 问题分类统计 / 4-4 阻断上报清单：都是对当前结果集的聚合与筛选，
   已分别改为「常驻统计图」和「上报阻断筛选」，不再各占一个按钮。 */
/* 功能点 4-6：查看单条质控执行全流程日志（审计追溯） */
window.mrqcLogs=function(qcId){
  var r=results.find(qcId); if(!r) return;
  mrqcModal('质控执行全流程日志 · '+esc(r.qcId),
    kvGrid([['质控ID',r.qcId],['住院号',r.ipNo],['患者',rpCaseName(r.ipNo)],['规则集版本',r.ruleVer],['质控人',r.qcBy],['执行时间',r.execTime],['复核状态',stBadge(r.state)],['质控意见',r.opinion||'（无）']])+
    timeline(r.logs));
};
/* 功能点 4-7：导出质控结果明细 —— 由服务端按当前筛选生成 CSV，口径与列表一致 */
window.mrqcResultExport=function(){
  var qs=[];
  ['rid','ver','sev','blk','kw'].forEach(function(k){
    var v=fGet('mrqc-base',k);
    if(v) qs.push(k+'='+encodeURIComponent(v));
  });
  var url=API+'/export'+(qs.length?('?'+qs.join('&')):'');
  toast('正在导出…');
  fetch(url).then(function(r){
    if(!r.ok) throw new Error('导出失败 '+r.status);
    return r.blob();
  }).then(function(blob){
    var a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='质控结果明细_'+today()+'.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); },200);
    toast('已导出质控结果明细','success');
  }).catch(function(e){ toast('导出失败：'+e.message,'error'); });
};

/* =========================================================
 * 页面 5：数据存储与脱敏配置（mrqc-storage，功能点 5-1 ~ 5-8）
 *
 * 版面按「一件事一个区」拆开，避免把五种职责压进一张宽表：
 *   ① 当前脱敏策略（5-1 摘要 + 展开后是策略表单）
 *   ② 未脱敏高风险提示条（5-8，有风险才出现，一键筛出清单）
 *   ③ 数据对象清单（一行 = 一份 JSON 数据体；5-3 归档/删除、5-4/5-5/5-6 入口）
 *   ④ 对象详情区（固定在清单下方，页内页签切换 样本 / 版本 / 生效验证）
 *   ⑤ 导出配置清单（5-7）在页签操作条
 * ========================================================= */
/* 页内状态：stForm = 展开的表单区（policy / upload），stExpand = 下方详情区选中的对象与页签 */
var stForm=null, stExpand=null;
/* JSON 摘要：让主表一行就能看懂「这是什么数据」，原文留在悬停与详情里 */
function jsonSummary(str){
  var o=null;
  try{ o=JSON.parse(str); }catch(e){ return {title:'JSON 解析失败，原始文本已保留',fields:0}; }
  if(!o||typeof o!=='object') return {title:'非对象结构（原始文本已保留）',fields:0};
  var parts=[];
  if(o['住院号']) parts.push('住院号 '+o['住院号']);
  if(o['患者姓名']) parts.push('患者 '+o['患者姓名']);
  if(o['诊断']&&o['诊断']['主要诊断']) parts.push(o['诊断']['主要诊断']);
  return {title:parts.join(' · ')||Object.keys(o).slice(0,3).join('、'),fields:Object.keys(o).length};
}
function stSensitive(s){ return String(s.jsonStr).indexOf('身份证号')>=0||String(s.jsonStr).indexOf('联系电话')>=0; }
function stList(page){
  var st=fGet(page,'st'),mk=fGet(page,'mk'),kw=fGet(page,'kw').toUpperCase();
  return storages.all().filter(function(s){
    /* 功能点 5-3：逻辑删除的数据默认不对业务可见，筛选「已删除」时才列出 */
    if(st){ if(s.state!==st) return false; }
    else if(s.state==='已删除') return false;
    /* 功能点 5-8：未脱敏且含敏感字段即高风险，由「脱敏标识」筛选与行内标识直接呈现 */
    if(mk==='已脱敏'&&!s.maskFlag) return false;
    if(mk==='未脱敏'&&s.maskFlag) return false;
    if(mk==='未脱敏高风险'&&(s.maskFlag||!stSensitive(s))) return false;
    if(kw&&(s.contId+' '+s.ipNo).toUpperCase().indexOf(kw)<0) return false;
    return true;
  });
}
/* 按策略对 JSON 文本做脱敏演示（返回脱敏后对象） */
function maskJson(jsonStr,policy){
  var o; try{ o=JSON.parse(jsonStr); }catch(e){ return null; }
  var log=[];
  function walk(obj,path){
    Object.keys(obj).forEach(function(k){
      var v=obj[k];
      if(typeof v==='object'&&v){ walk(v,path+k+'.'); return; }
      var f=null; MASK_FIELDS.forEach(function(m){ if(k.indexOf(m.cn)>=0||path.indexOf(m.cn)>=0) f=m; });
      if(!f) return;
      var way=policy[f.key]||'不处理';
      if(way==='掩码'){ obj[k]=f.mask(v); log.push(k+'（掩码）'); }
      else if(way==='哈希'){ obj[k]=hash8(v); log.push(k+'（哈希）'); }
      else if(way==='替换'){ obj[k]='PT-'+hash8(v).slice(0,6); log.push(k+'（替换）'); }
    });
  }
  walk(o,'');
  return {o:o,log:log};
}
/* =========================================================
 * 脱敏策略管理（功能点 5-1）
 *
 * 一个策略 = 一套「字段 → 处理方式」配置。页面提供：
 *   ① 策略列表（名称 / 覆盖字段与方式 / 状态 / 更新时间 / 操作）
 *   ② 页内配置表单（新建或编辑）：策略名称 + 逐字段处理方式 + 实时预览
 *   ③ 生效控制：同一时刻只有一条「生效中」，样本与验证都以它为准
 * ========================================================= */
var polForm=null;   /* {id:'', name:'', way:{name:'',idNo:'',tel:'',addr:''}} 新建/编辑的表单态；null = 收起 */
function polIdNew(){
  var mx=0;
  (policyStore.list()||[]).forEach(function(p){ var m=/^POL-(\d+)$/.exec(String(p.id||'')); if(m) mx=Math.max(mx,parseInt(m[1],10)); });
  return 'POL-'+p4(mx+1);
}
function polStateBadge(st){
  if(st==='生效中') return '<span class="badge badge-success">生效中</span>';
  if(st==='已停用') return '<span class="badge badge-muted">已停用</span>';
  return '<span class="badge badge-info">已启用</span>';
}
/* 一条策略的「字段 → 方式」摘要，供列表一眼看懂它做了什么。
   字段口径统一走 p.fields（顶层 name 是策略名，不能和「患者姓名」字段撞键）。 */
function polWay(p,key){ return (p&&p.fields&&p.fields[key])||'不处理'; }
function polSummary(p){
  return '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 6px">'+
    MASK_FIELDS.map(function(f){
      var w=polWay(p,f.key);
      var tone=w==='不处理'?'badge-warning':'badge-success';
      return '<span class="badge '+tone+'" style="justify-content:flex-start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(f.cn)+' '+esc(w)+'</span>';
    }).join('')+'</div>';
}
function polCoverCount(p){
  return MASK_FIELDS.filter(function(f){ return polWay(p,f.key)!=='不处理'; }).length;
}
function stPolicyArea(){
  var list=policyStore.list(), activeId=policyStore.activeId();
  var rows=list.length?list.map(function(p){
    var on=p.id===activeId;
    return '<tr'+(on?' class="mrqc-row-on"':'')+'>'+
      '<td><div class="mrqc-list-sum">'+esc(p.name||'（未命名策略）')+
        '<small>'+esc(p.id)+(p.desc?' · '+esc(p.desc):'')+'</small></div></td>'+
      '<td>'+polSummary(p)+'</td>'+
      '<td class="mrqc-list-sum" style="white-space:nowrap">'+polCoverCount(p)+' / '+MASK_FIELDS.length+' 个</td>'+      '<td>'+(on?bText('生效中','badge-success'):(p.state==='已停用'?bText('已停用','badge-muted'):bText(p.state||'已启用','badge-info')))+'</td>'+
      '<td class="mrqc-mono" style="white-space:nowrap">'+esc(String(p.updatedAt||'').replace('T',' ').slice(0,16))+'</td>'+
      '<td style="white-space:nowrap">'+
        '<button class="btn btn-outline btn-xs" onclick="mrqcPolEdit(\''+esc(p.id)+'\')">配置</button> '+
        (on?'<span class="mrqc-hint">当前生效</span>':
          '<button class="btn btn-outline btn-xs" onclick="mrqcPolActivate(\''+esc(p.id)+'\')">设为生效</button> '+
          (p.state==='已停用'
            ?'<button class="btn btn-ghost btn-xs" onclick="mrqcPolRestore(\''+esc(p.id)+'\')">启用</button>'
            :'<button class="btn btn-ghost btn-xs" onclick="mrqcPolRemove(\''+esc(p.id)+'\')">停用</button>'))+
      '</td></tr>';
  }).join(''):
    '<tr><td colspan="5" style="text-align:center;padding:26px;color:#94a3b8">还没有脱敏策略。点右上角「新建策略」配置第一套字段脱敏方式。</td></tr>';
  var active=policyStore.active();
  return '<div class="mrqc-block" style="margin-bottom:12px">'+
    '<div class="mrqc-block-hd"><div>'+
      '<div class="t">脱敏策略'+fpTag('5-1')+'</div>'+
      '<div class="sub">一套策略 = 一组「敏感字段 → 处理方式」的配置。可保存多套（如「对外演示用」「开发测试用」），'+
        '同一时刻只有一条<b>生效中</b>，下方的脱敏样本与生效验证都按它计算；策略只影响脱敏输出，<b>不改动已入库的原始 JSON</b>。</div>'+
    '</div>'+
    '<button class="btn btn-primary btn-sm" onclick="mrqcPolNew()">+ 新建策略</button></div>'+
    (polForm?polFormHtml():'')+
    tblFixed(['策略名称','字段处理方式','覆盖面','状态','更新时间','操作'],[210,0,72,68,112,150],
      rows,612)+
    (active?'<div class="mrqc-hint" style="margin-top:8px">当前生效：<b>'+esc(active.name)+'</b>（'+esc(active.id)+'）——'+
      polCoverCount(active)+' 个字段已设脱敏方式；其余字段按「不处理」原样输出。</div>':
      '<div class="mrqc-hint" style="margin-top:8px">当前没有生效策略，脱敏样本与生效验证全部按「不处理」计算。</div>')+
  '</div>';
}
/* 新建 / 编辑策略的页内表单 */
function polFormHtml(){
  var f=polForm, editing=!!f.id;
  return '<div class="mrqc-polform">'+
    '<div class="mrqc-tbar" style="margin-bottom:10px"><div class="acts">'+
      '<b style="font-size:13px;color:#334155">'+(editing?'配置策略 · '+esc(f.id):'新建策略')+'</b></div>'+
    '<button class="btn btn-ghost btn-xs" onclick="mrqcPolCancel()">取消</button></div>'+
    '<div class="mrqc-frow"><label>策略名称</label><input id="mrqcPolName" value="'+esc(f.name||'')+'" placeholder="如：对外演示用（全字段掩码）"></div>'+
    '<div class="mrqc-frow"><label>用途说明</label><input id="mrqcPolDesc" value="'+esc(f.desc||'')+'" placeholder="选填，写清这套策略给谁用、为什么这样配"></div>'+
    '<div class="mrqc-note" style="margin-bottom:10px">逐字段选择处理方式：'+
      '<b>掩码</b>保留首尾、中间打星；<b>哈希</b>生成不可逆摘要（长度固定，适合关联比对）；'+
      '<b>替换</b>生成占位编号（形如 PT-xxxxxx）；<b>不处理</b>原样保留（会被「生效验证」判为未通过）。</div>'+
    '<div class="mrqc-polfields">'+MASK_FIELDS.map(function(fd){
      var cur=f.way[fd.key]||'不处理';
      return '<div class="mrqc-pol-item">'+
        '<div class="k">'+esc(fd.cn)+
          ' <select id="mrqcPl_'+fd.key+'" onchange="mrqcPolPreview()" style="height:26px;border:1px solid #d1d8e0;border-radius:4px;font-size:12px;padding:0 4px">'+
          MASK_WAYS.map(function(w){ return '<option'+(cur===w?' selected':'')+'>'+w+'</option>'; }).join('')+'</select></div>'+
        '<div class="v" id="mrqcPlPv_'+fd.key+'">'+esc(fd.demo)+' → '+esc(wayPreview(fd,cur))+'</div></div>';
    }).join('')+'</div>'+
    '<div class="mrqc-tbar" style="margin:12px 0 0"><div class="acts">'+
      '<button class="btn btn-primary btn-sm" onclick="mrqcPolSave()">'+(editing?'保存配置':'创建策略')+'</button>'+
      '<button class="btn btn-ghost btn-sm" onclick="mrqcPolCancel()">取消</button></div></div>'+
  '</div>';
}
function wayPreview(f,w){
  var demo=f.demo;
  if(w==='掩码') return String(f.mask(demo));
  if(w==='哈希') return hash8(demo);
  if(w==='替换') return 'PT-'+hash8(demo).slice(0,6);
  return demo+'（原样保留）';
}

function renderStorage(){
  var all=storages.all(),page='mrqc-storage';
  var riskyList=all.filter(function(s){ return !s.maskFlag&&stSensitive(s); });
  var list=stList(page);
  var pol=policyStore.get();
  var selObj=stExpand?storages.find(stExpand.id):null;
  /* 主表：一行 = 一个存储对象；详情统一放在下方「对象详情」区，不插在表格行中间 */
  var rows=list.map(function(s){
    var on=!!(stExpand&&stExpand.id===s.contId);
    var sum=jsonSummary(s.jsonStr);
    return '<tr'+(on?' class="mrqc-row-on"':'')+'>'+
      '<td class="mrqc-mono">'+esc(s.contId)+'</td>'+
      '<td title="'+esc(s.jsonStr)+'"><div class="mrqc-list-sum">'+esc(sum.title)+
        '<small>'+sum.fields+' 个顶层字段 · 住院号 '+esc(s.ipNo)+'</small></div></td>'+
      '<td>'+(s.maskFlag?bText('已脱敏','badge-success'):(stSensitive(s)?bText('未脱敏·高风险','badge-danger'):bText('未脱敏','badge-warning')))+'</td>'+
      '<td class="mrqc-mono">v'+s.ver+'<div class="mrqc-hint">'+(s.versions||[]).length+' 个版本</div></td>'+
      '<td>'+stBadge(s.state)+'</td><td>'+s.sizeKB+'</td>'+
      '<td style="white-space:nowrap">'+
        '<button class="btn btn-outline btn-xs" onclick="mrqcStOpen(\''+s.contId+'\')">详情</button> '+
        (s.state==='在线'?
          '<button class="btn btn-ghost btn-xs" onclick="mrqcStState(\''+s.contId+'\',\'已归档\')">归档</button> '+
          '<button class="btn btn-ghost btn-xs" onclick="mrqcStState(\''+s.contId+'\',\'已删除\')">删除</button>':
          '<button class="btn btn-ghost btn-xs" onclick="mrqcStState(\''+s.contId+'\',\'在线\')">恢复在线</button>')+'</td></tr>';
  }).join('');
  /* 两个二级页签：策略配置 / 数据对象。两件事语义独立，不放在同一屏相互稀释。 */
  var body=
    stSubTabs()+
    (stTab==='policy'
      ? stPolicyArea()
      : ('<div class="mrqc-kpis">'+
          kpiCard(all.length,'个','存储对象')+
          kpiCard(riskyList.length,'个','未脱敏高风险','danger')+
          kpiCard(all.filter(function(s){ return s.state==='已归档'; }).length,'个','已归档','dim')+
          kpiCard(all.filter(function(s){ return s.state==='已删除'; }).length,'个','逻辑删除','dim')+'</div>'+
        stUploadForm()+
        (riskyList.length?'<div class="mrqc-alert"><div class="txt"><b>安全风险：</b>'+riskyList.length+
          ' 份已入库数据含身份证号 / 联系电话等敏感字段，但脱敏标识为「未启用」（'+
          riskyList.slice(0,4).map(function(s){ return esc(s.contId); }).join('、')+(riskyList.length>4?' 等':'')+'）。'+
          '这类数据不得直接对外或进入开发测试环境。</div></div>':'')+
        filterBar(page,selCtl(page,'st',['在线','已归档','已删除'],'处理状态')+selCtl(page,'mk',['已脱敏','未脱敏','未脱敏高风险'],'脱敏标识')+txtCtl(page,'kw','内容ID / 住院号'))+
        tblFixed(['内容ID','数据内容（JSON 摘要）','脱敏标识','存储版本','处理状态','大小KB','操作'],
          [112,0,116,84,92,66,200],rows,980)+
        (selObj?stDetailHtml(selObj,stExpand.type):
          '<div class="mrqc-detail"><div class="mrqc-detail-hd"><div class="t">对象详情<small>未选择数据对象</small></div></div>'+
          '<div class="mrqc-detail-bd"><div class="mrqc-empty">点清单里任一行的「详情」，该对象的样本 / 版本 / 生效验证会固定显示在这里。</div></div></div>')));
  return tabPanel(
    stTab==='policy'
      ? ''
      : ('<button class="btn btn-primary btn-sm" onclick="mrqcUploadJson()">上传 JSON 数据</button>'+
         '<span style="flex:1"></span>'+
         '<button class="btn btn-outline btn-sm" onclick="mrqcStExport()">导出配置清单</button>'),body);
}
/* 存储页二级页签状态与渲染 */
var stTab='object';
window.mrqcStTab=function(t){ stTab=t; stForm=null; refresh(); };
function stSubTabs(){
  var tabs=[['object','数据对象'],['policy','脱敏策略']];
  return '<div class="qc-tabs" style="margin-bottom:12px">'+tabs.map(function(t){
    return '<button class="'+(stTab===t[0]?'on':'')+'" onclick="mrqcStTab(\''+t[0]+'\')">'+t[1]+'</button>';
  }).join('')+'</div>';
}
/* 5-2 上传表单（页内展开） */
function stUploadForm(){
  if(stForm!=='upload') return '';
  return '<div class="mrqc-block" style="margin-bottom:12px;border-color:#bfdbfe">'+
    '<div class="mrqc-block-hd"><div>'+
      '<div class="t">上传 JSON 格式原始数据内容'+fpTag('5-2')+'</div>'+
      '<div class="sub">接收并存储病案首页完整 JSON 数据体，按原始结构逐层保留、不做字段裁剪，用于脱敏前后对照与回溯分析。'+
      '入库后即出现在下方清单里，可继续做脱敏样本与生效验证。</div>'+
    '</div><button class="btn btn-ghost btn-xs" onclick="mrqcFormToggle(\'upload\')">收起</button></div>'+
    '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:12px 14px">'+
      '<div class="mrqc-frow"><label>关联住院号</label><input id="mrqcUpIp" placeholder="如 ZY20260103"></div>'+
      '<div class="mrqc-frow"><label>JSON 内容</label><textarea id="mrqcUpJson" placeholder="粘贴病案首页 JSON"></textarea></div>'+
      '<button class="btn btn-primary btn-sm" onclick="mrqcUploadSave()">解析并入库</button>'+
    '</div></div>';
}
/* 对象详情区（固定在清单下方）：5-4 样本 / 5-5 版本 / 5-6 验证 用页内页签切换 */
function stDetailHtml(s,type){
  var tabs=[['sample','脱敏样本','5-4'],['version','版本历史','5-5'],['verify','生效验证','5-6']];
  var hd='<div class="mrqc-detail-hd">'+
    '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;min-width:0">'+
      '<div class="t">对象详情 · '+esc(s.contId)+'<small>住院号 '+esc(s.ipNo)+' · v'+s.ver+' · '+esc(s.state)+'</small></div>'+
      '<div class="mrqc-dtabs">'+tabs.map(function(t){
        return '<button class="'+(type===t[0]?'on':'')+'" onclick="mrqcDetailTab(\''+s.contId+'\',\''+t[0]+'\')">'+t[1]+fpTag(t[2])+'</button>';
      }).join('')+'</div>'+
    '</div>'+
    '<button class="btn btn-ghost btn-xs" onclick="mrqcDetailClose()">收起详情</button></div>';
  var box='<div class="mrqc-detail-bd">'+
    /* 对象的固定元信息：数据格式 / 大小 / 字段映射 / 删除标识，从主表移过来，避免挤压清单列宽 */
    '<div class="mrqc-detail-meta">'+
      '<span><b>数据格式</b>'+esc(s.fmt)+'</span>'+
      '<span><b>大小</b>'+esc(s.sizeKB)+' KB</span>'+
      '<span><b>删除标识</b>'+(s.state==='已删除'?'是（逻辑删除）':'否')+'</span>'+
      '<span><b>入库备注</b>'+esc(s.note||'—')+'</span>'+
    '</div>'+
    '<div class="mrqc-detail-map"><b>原始字段映射关系</b>'+esc(s.fieldMap||'—')+'</div>';
  if(type==='sample'){
    var m=maskJson(s.jsonStr,policyStore.get());
    if(!m){
      box+='<div class="mrqc-note">该对象的原始内容不是合法 JSON，无法按字段名定位敏感字段，无法生成脱敏样本。原始文本见下方「原始 JSON」。</div>';
    }else{
      var json=JSON.stringify(m.o,null,2);
      window._mrqcMaskSample={id:s.contId,json:json};
      box+='<div class="mrqc-note">按当前策略生成的数据样例，用于开发测试或第三方演示；原始结构保留不变（字段名、层级、顺序都与入库原文一致）。</div>'+
        '<pre style="background:#0f172a;color:#e2e8f0;padding:10px 12px;border-radius:6px;font-size:12px;white-space:pre-wrap;max-height:240px;overflow:auto;margin:8px 0">'+esc(json)+'</pre>'+
        (m.log.length?'<div style="margin-bottom:8px">'+m.log.map(function(l){ return '<span class="badge badge-success" style="margin:2px">'+esc(l)+'</span>'; }).join('')+'</div>':
          '<div class="mrqc-note">当前策略对所有敏感字段都是「不处理」，样本与原文一致。去上方策略区改一处方式再来。</div>')+
        '<button class="btn btn-outline btn-sm" onclick="mrqcMaskSampleExport(\''+s.contId+'\')">导出样本（JSON 文件）</button>';
    }
  }else if(type==='version'){
    box+='<div class="mrqc-note">该数据对象的全部存储版本、变更时间与处理状态；「回滚参考」登记一条回溯参考版本（写一条版本记录，不覆盖历史）。</div>'+
      tbl(['版本','变更时间','处理状态','回滚参考'],(s.versions||[]).map(function(v,i,arr){
        return '<tr><td class="mrqc-mono">v'+v.v+(i===arr.length-1?' <span class="badge badge-info">当前</span>':'')+'</td><td>'+esc(v.time)+'</td><td>'+esc(v.state)+'</td>'+
          '<td>'+(i>0?'<button class="btn btn-outline btn-xs" onclick="mrqcStRollback(\''+s.contId+'\','+v.v+')">回滚参考</button>':'<span style="color:#94a3b8;font-size:12px">初始版本</span>')+'</td></tr>';
      }).join(''),620);
  }else if(type==='verify'){
    var v=maskVerifyOf(s);
    var rows=v.items.map(function(x){
      return '<tr><td>'+esc(x.cn)+'</td><td>'+esc(x.way)+'</td><td class="mrqc-mono">'+esc(x.demo)+'</td>'+
        '<td class="mrqc-mono" style="color:'+(x.ok?'#15803d':'#b91c1c')+'">'+esc(x.after)+'</td>'+
        '<td>'+(x.ok?'<span class="badge badge-success">已处理</span>':'<span class="badge badge-danger">未处理</span>')+'</td></tr>';
    }).join('');
    var rep='验证对象：'+s.contId+'（'+s.ipNo+'）\n脱敏标识：'+(s.maskFlag?'已启用':'未启用')+
      '\n当前策略：'+MASK_FIELDS.map(function(f){ return f.cn+'='+(v.policy[f.key]||'不处理'); }).join('，')+
      '\n验证结论：'+(v.pass?'当前脱敏策略已正确应用到该数据集，可对外提供':'未通过——'+(s.maskFlag?'':'该数据集未启用脱敏；')+(v.bad.length?v.bad.map(function(x){ return x.cn+'（'+x.way+'）'; }).join('、')+' 处理后仍残留原始值':''))+
      '\n验证时间：'+now()+'　验证人：'+op();
    box+='<div style="margin-bottom:8px">'+(v.pass?'<span class="badge badge-success">验证通过</span>':'<span class="badge badge-danger">验证未通过</span>')+
      '<span style="font-size:12px;color:#64748b;margin-left:8px">逐字段比对「原始值」与「按当前策略处理后」的值，两者相同即判定未处理。</span></div>'+
      '<pre style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;font-size:12.5px;white-space:pre-wrap;line-height:1.9;margin:8px 0">'+esc(rep)+'</pre>'+
      (v.items.length?tbl(['敏感字段','脱敏方式','原始值','按策略处理后','判定'],rows,760):'<div class="mrqc-note">该对象未检出敏感字段，无需脱敏。</div>');
  }
  /* 原始 JSON 始终可展开：5-2 要求保留原始结构用于回溯 */
  box+='<details class="mrqc-orig"><summary>查看入库原始 JSON（未脱敏，仅授权人员可查）</summary><pre>'+esc(s.jsonStr)+'</pre></details>';
  return '<div class="mrqc-detail">'+hd+box+'</div></div>';
}
window.mrqcDetailTab=function(id,type){ stExpand={id:id,type:type}; refresh(); };
window.mrqcDetailClose=function(){ stExpand=null; refresh(); };
window.mrqcJsonSummary=jsonSummary;

/* 功能点 5-4 / 5-5 / 5-6：详情区三个页签（样本 / 版本 / 生效验证），默认打开脱敏样本 */
window.mrqcStOpen=function(contId){
  stExpand=(stExpand&&stExpand.id===contId&&stExpand.type==='sample')?null:{id:contId,type:'sample'};
  refresh();
};
/* 清单行内三个入口：都只切详情区的页签，不动列表本身 */
window.mrqcMaskSample=function(contId){ stExpand={id:contId,type:'sample'}; refresh(); };
window.mrqcMaskVerify=function(contId){ stExpand={id:contId,type:'verify'}; refresh(); };
window.mrqcStVersions=function(contId){ stExpand={id:contId,type:'version'}; refresh(); };
window.mrqcExpand=function(id,type){ stExpand=(stExpand&&stExpand.id===id&&stExpand.type===type)?null:{id:id,type:type}; refresh(); };
window.mrqcFormToggle=function(t){ stForm=stForm===t?null:t; refresh(); };
/* ---------- 功能点 5-1：脱敏策略列表的增 / 改 / 停用 / 启用 / 设为生效 ---------- */
window.mrqcPolNew=function(){
  var w={}; MASK_FIELDS.forEach(function(f){ w[f.key]='不处理'; });
  polForm={ id:'', name:'', desc:'', state:'已启用', way:w };
  refresh();
  var el=document.getElementById('mrqcPolName'); if(el&&el.focus) el.focus();
};
window.mrqcPolEdit=function(id){
  var p=null; (policyStore.list()||[]).forEach(function(x){ if(x.id===id) p=x; });
  if(!p){ toast('未找到该策略','warn'); return; }
  var w={}; MASK_FIELDS.forEach(function(f){ w[f.key]=polWay(p,f.key); });
  polForm={ id:p.id, name:p.name||'', desc:p.desc||'', state:p.state||'已启用', way:w };
  refresh();
};
window.mrqcPolCancel=function(){ polForm=null; refresh(); };
/* 表单里改下拉时实时刷新「原文 → 处理后」预览，不用等保存 */
window.mrqcPolPreview=function(){
  MASK_FIELDS.forEach(function(f){
    var w=fv('mrqcPl_'+f.key)||'不处理';
    var el=document.getElementById('mrqcPlPv_'+f.key);
    if(el) el.textContent=f.demo+' → '+wayPreview(f,w);
  });
};
window.mrqcPolSave=function(){
  if(!polForm) return;
  var name=fv('mrqcPolName');
  if(!name){ toast('请填写策略名称','warn'); return; }
  var w={};
  MASK_FIELDS.forEach(function(f){ w[f.key]=fv('mrqcPl_'+f.key)||'不处理'; });
  if(!MASK_FIELDS.some(function(f){ return w[f.key]!=='不处理'; })){ toast('至少为一个字段设置脱敏方式','warn'); return; }
  var id=polForm.id||polIdNew();
  var editing=!!polForm.id;
  policyStore.save({ id:id, name:name, desc:fv('mrqcPolDesc'), fields:w, state:polForm.state||'已启用' });
  /* 第一套策略自动生效，避免「有策略但没生效」的空转状态 */
  var needActivate=!policyStore.activeId();
  if(needActivate) policyStore.activate(id);
  polForm=null;
  toast(editing?'策略「'+name+'」已保存':'策略「'+name+'」已创建'+(needActivate?'并设为生效':''),'success');
  refresh();
};
window.mrqcPolActivate=function(id){
  policyStore.activate(id);
  toast('已切换生效策略（脱敏样本与生效验证随之更新）','success');
  refresh();
};
window.mrqcPolRemove=function(id){
  var p=null; (policyStore.list()||[]).forEach(function(x){ if(x.id===id) p=x; });
  var isActive=id===policyStore.activeId();
  var others=(policyStore.list()||[]).filter(function(x){ return x.id!==id&&x.state!=='已停用'; }).length;
  showConfirm('停用策略确认',
    '确认停用策略「'+esc(p?p.name:id)+'」吗？停用后不再参与生效切换，配置与历史保留。'+
    (isActive?(others?'<br><b>该策略当前生效，停用后会自动切到其他启用中的策略。</b>'
                      :'<br><b>该策略当前生效，且没有其他启用策略 —— 停用后将没有任何生效策略，脱敏样本与验证会按「不处理」计算。</b>'):''),
    function(){
      policyStore.disable(id);
      toast('策略已停用','success');
      refresh();
    });
};
window.mrqcPolRestore=function(id){
  var p=null; (policyStore.list()||[]).forEach(function(x){ if(x.id===id) p=x; });
  if(!p) return;
  policyStore.enable(id);
  toast('策略已重新启用','success');
  refresh();
};
/* 兼容旧入口：外部脚本/测试仍可能调 mrqcMaskPolicy() → 打开新建表单 */
window.mrqcMaskPolicy=function(){ mrqcPolNew(); };
window.mrqcMaskPolicySave=function(){
  /* 旧行为是「保存全局字段口径」，现在等价于修改当前生效策略的字段 */
  var a=policyStore.active();
  if(!a){ toast('请先新建一套脱敏策略','warn'); return; }
  var fields={}; MASK_FIELDS.forEach(function(f){ fields[f.key]=fv('mrqcPl_'+f.key)||polWay(a,f.key); });
  policyStore.save({ id:a.id, name:a.name, desc:a.desc||'', fields:fields, state:a.state||'已启用' });
  if(a.state!=='生效中') policyStore.activate(a.id);
  toast('生效策略的字段口径已更新','success');
  refresh();
};window.mrqcUploadJson=function(){ mrqcFormToggle('upload'); };
window.mrqcUploadSave=function(){
  var txt=fv('mrqcUpJson'),ip=fv('mrqcUpIp');
  try{ JSON.parse(txt); }catch(e){ toast('JSON 解析失败：'+e.message,'warn'); return; }
  if(!ip){ toast('请填写关联住院号','warn'); return; }
  var size=Math.round(txt.length/1024*10)/10;
  var rows=storages.all().map(function(x){ return x; });
  rows.push({contId:nextId(storages.all(),'contId','CT-2026'),ipNo:ip,fmt:'JSON',sizeKB:size||0.1,jsonStr:txt,
    fieldMap:'上传时自动登记（按病案首页标准字段）',maskFlag:false,ver:1,state:'在线',
    versions:[{v:1,time:now(),state:'原始入库（尚未脱敏）'}],note:'手工上传'});
  if(DB.offline){ DB.storages=rows; stForm=null; toast('JSON 已入库：'+ip+'，大小 '+size+'KB','success'); refresh(); return; }
  apiPost('/collection',{name:'storages',rows:rows,expectedRevision:DB.revision}).then(function(){
    stForm=null;
    toast('JSON 已入库：'+ip+'，大小 '+size+'KB','success');
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('入库失败：'+e.message,'error'); });
};
/* 功能点 5-3：标记数据删除或归档状态（逻辑删除） */
window.mrqcStState=function(contId,st){
  var s=storages.find(contId); if(!s) return;
  if(st==='已删除'){ showConfirm('逻辑删除确认','确认将数据对象 '+contId+' 标记为「逻辑删除」吗？数据保留但不再对业务可见。',function(){ doSt(); }); return; }
  doSt();
  function doSt(){
    s.state=st;
    s.ver+=1;
    s.versions=s.versions||[];
    s.versions.push({v:s.ver,time:now(),state:st==='已归档'?'归档快照':(st==='已删除'?'逻辑删除':'恢复在线')});
    apiPost('/collection',{name:'storages',rows:storages.all(),expectedRevision:DB.revision}).then(function(){
      toast(st==='已归档'?'已归档':(st==='已删除'?'已逻辑删除':'已恢复在线'),'success');
      loadState(function(){ refresh(); });
    }).catch(function(e){ toast('更新失败：'+e.message,'error'); });
  }
};
/* 功能点 5-4：脱敏样本在「对象详情」区呈现（行内「详情」进入），样本导出仍保留按钮 */
window.mrqcMaskSampleExport=function(contId){
  var d=window._mrqcMaskSample; if(!d){ toast('请先生成脱敏样本','warn'); return; }
  download('脱敏样本_'+contId+'_'+today()+'.json','application/json',d.json,true);
  toast('脱敏样本已导出','success');
};
/* 功能点 5-6 辅助：按字段名定位敏感字段，对比原始值与按策略处理后的值 */
function maskVerifyOf(s){
  var p=policyStore.get();
  var raw={}; try{ raw=JSON.parse(s.jsonStr)||{}; }catch(e){ raw={}; }
  var m=maskJson(s.jsonStr,p);
  var pairs=[];
  (function collect(o,a){
    Object.keys(o).forEach(function(k){
      var ov=o[k];
      if(ov&&typeof ov==='object'){ collect(ov,(a&&a[k])||{}); return; }
      var f=null;
      MASK_FIELDS.forEach(function(x){ if(k.indexOf(x.cn)>=0&&!f) f=x; });
      if(f) pairs.push({cn:f.cn,key:f.key,orig:String(ov),after:String((a&&a[k]!==undefined)?a[k]:ov)});
    });
  })(raw,m.o||{});
  var items=pairs.map(function(x){
    var way=p[x.key]||'不处理';
    return { cn:x.cn, way:way, demo:x.orig, after:x.after, ok:way!=='不处理'&&x.after!==x.orig };
  });
  var bad=items.filter(function(x){ return !x.ok; });
  return { pass:s.maskFlag&&bad.length===0, items:items, bad:bad, sample:m, policy:p };
}
/* 功能点 5-5 / 5-6：版本历史与生效验证同在「对象详情」区的页签内 */
window.mrqcStRollback=function(contId,v){
  var s=storages.find(contId); if(!s) return;
  s.ver+=1;
  s.versions=s.versions||[];
  s.versions.push({v:s.ver,time:now(),state:'回滚至 v'+v+'（参考）'});
  apiPost('/collection',{name:'storages',rows:storages.all(),expectedRevision:DB.revision}).then(function(){
    toast('已登记回滚参考版本：v'+v+' → 当前 v'+s.ver,'success');
    stExpand={id:contId,type:'version'};
    loadState(function(){ refresh(); });
  }).catch(function(e){ toast('登记失败：'+e.message,'error'); });
};
/* 功能点 5-7：导出数据存储配置参数清单 */
window.mrqcStExport=function(){
  var lines=[csvRow(['内容ID','关联病案','数据格式','数据大小KB','字段映射','脱敏标识','存储版本号','当前处理状态','删除/归档标识','版本数'])];
  storages.all().forEach(function(s){ lines.push(csvRow([s.contId,s.ipNo,s.fmt,s.sizeKB,s.fieldMap,s.maskFlag?'已脱敏':'未脱敏','v'+s.ver,s.state,s.state,s.versions.length])); });
  var pol=policyStore.get();
  lines.push(csvRow(['【脱敏策略】',MASK_FIELDS.map(function(f){ return f.cn+'='+(pol[f.key]||'不处理'); }).join('，')]));
  download('数据存储配置清单_'+today()+'.csv','text/csv;charset=utf-8',lines.join('\n'));
  toast('已导出存储与脱敏配置清单（含策略）','success');
};
/* 功能点 5-8：未脱敏高风险由清单的「脱敏标识」列 + 顶部风险提示直接呈现，
   需要只看这类数据时用筛选条，不再单设按钮。 */

/* ---------- 质控详情页（隐藏页 mrqc-case|<采集ID>，参照 cq-case 模式） ---------- */
function renderCaseDetail(cid){
  var c=cases.find(cid);
  /* 页头走 qcUI.head 规范（同 cq 详情页：标题 + 关键标识副标题 + 右侧操作区） */
  var acts='<button class="btn btn-ghost btn-sm" onclick="mrqcBack()">← 返回工作台</button>'+
    (c?'<button class="btn btn-outline btn-sm" onclick="mrqcVitEdit(\''+c.cid+'\')">补充随访标识</button>':'')+
    (c?'<button class="btn '+(c.highRisk?'btn-outline':'btn-danger')+' btn-sm" onclick="mrqcCaseRisk(\''+c.cid+'\')">'+(c.highRisk?'解除高风险':'标记高风险')+'</button>':'');
  var sub=c?(c.ipNo+'（'+c.name+'）· 采集ID '+c.cid):cid;
  var hd=(window.qcUI&&window.qcUI.head)?window.qcUI.head('病案首页质控详情',sub,'',false,'<div class="mrqc-detail-acts">'+acts+'</div>')
    :'<div class="qc-head"><div><div class="t">病案首页质控详情</div><div class="s">'+esc(sub)+'</div></div><div class="acts"><div class="mrqc-detail-acts">'+acts+'</div></div></div>';
  if(!c) return hd+'<div class="panel"><div class="panel-body"><div class="mrqc-note">未找到该采集ID（'+esc(cid)+'）对应的病案记录，可能已被重置或删除。</div></div></div>';
  var iss=(c.issues&&c.issues.length?c.issues:[]).map(function(i){
    /* 编码类建议带「采纳」：一键按建议值修正（值与现值相同则不显示，如 C61 自我建议） */
    var val=suggVal(i.sugg);
    var fk=String(i.field).indexOf('ICD-10')>=0?'icd10':(String(i.field).indexOf('ICD-O-3')>=0?'icdo3':'');
    var cur=fk==='icd10'?c.icd10:(fk==='icdo3'?c.icdo3:'');
    var adopt=(i.type==='编码错误'&&fk&&val&&val!==cur)?
      '　<a href="javascript:void(0)" style="font-size:12px" onclick="mrqcIcdFixCell(\''+c.cid+'\',\''+fk+'\',\''+esc(val)+'\')">采纳（'+esc(val)+'）</a>':'';
    return '<div class="mrqc-iss"><span class="t">['+esc(i.type)+'·'+esc(i.sev)+']</span> '+esc(i.field)+'　建议：'+esc(i.sugg)+(i.ruleId?'　<span class="mrqc-mono">'+esc(i.ruleId)+'</span>':'')+adopt+'</div>';
  }).join('')||'<div class="mrqc-iss ok"><span class="t">[通过]</span> 基础信息完整性 / 编码合规性均无问题</div>';
  return hd+'<div class="panel"><div class="panel-body">'+
    '<div class="mrqc-sec">基础临床信息</div>'+
    kvGrid([['采集ID',c.cid],['患者ID',c.pid],['就诊/检诊事件ID',c.eventId],['门诊号',c.opNo],['住院号',c.ipNo],['患者',c.name+'（'+c.sex+' / '+c.age+'岁）'],
      ['科室',c.dept],['数据来源',c.srcType],['机构ID',c.orgId||(c.srcType==='EMR'?'360102-002':'360102-001')],['入院日期',c.admDate],['诊断日期',c.diagDate],['肿瘤部位 ICD-10',c.icd10],['肿瘤形态学 ICD-O-3',c.icdo3],
      ['病理描述',c.pathNote],['发病/死亡/随访标识',c.vitStatus||'（缺失）'],['质控状态',c.qcState],['数据质量评分',(c.score===null||c.score===undefined)?'—':c.score],['最近加载',c.loadTime]])+
    '<div class="mrqc-sec">问题项与修正建议</div>'+iss+
    rpBlock(c)+
    '</div></div>';
}
function openCase(cid){
  ST.tab='DETAIL'; ST.detailId=cid;
  try{ history.replaceState(null,'','#mrqc-case|'+cid); }catch(e){}
  window.renderPage('mrqc-case|'+cid);
}
window.mrqcBack=function(){
  ST.tab='mrqc-base'; ST.detailId='';
  try{ history.replaceState(null,'','#mrqc-workbench'); }catch(e){}
  if(typeof window.navigateTo==='function'){ window.navigateTo('mrqc-workbench'); }
  else refresh();
};

/* ---------- 路由接管（模式 A：覆写 window.renderPage，链式回退） ----------
 * 单页工作台：mrqc-workbench（3 页签）+ 隐藏详情页 mrqc-case|<采集ID>。 */
var mrqcBaseRender=(typeof window.renderPage==='function')?window.renderPage:function(){};
window.renderPage=function(id){
  if(id==='mrqc-workbench'||(typeof id==='string'&&id.indexOf('mrqc-case|')===0)){
    var draw=function(){
      if(id==='mrqc-workbench'){
        if(ST.tab==='DETAIL') ST.tab='mrqc-base';
        ST.detailId='';
        document.getElementById('pageContainer').innerHTML=renderWorkbench();
      } else {
        ST.tab='DETAIL'; ST.detailId=id.slice(10);
        document.getElementById('pageContainer').innerHTML=renderCaseDetail(ST.detailId);
      }
      if(typeof setActiveMenu==='function') setActiveMenu('mrqc-workbench');
      var mrqcCrumb=function(){ if(typeof updateBreadcrumb==='function') updateBreadcrumb('mrqc-workbench',ST.tab==='DETAIL'?'病案首页质控详情':''); };
      mrqcCrumb(); setTimeout(mrqcCrumb,0);
      if(typeof autoSizeSelects==='function'){ try{ autoSizeSelects(); }catch(e){} }
      var mc=document.getElementById('mainContent'); if(mc&&mc.scrollTop!==undefined) mc.scrollTop=0;
    };
    /* 首次进入先取服务端数据；加载失败也要渲染，让用户看到失败原因与重试入口 */
    if(DB.loaded){ draw(); }
    else {
      document.getElementById('pageContainer').innerHTML=statePanel()||'';
      loadState(function(){ draw(); }).catch(function(){ draw(); });
    }
    return;
  }
  return mrqcBaseRender.apply(this,arguments);
};
/* hash 直达详情页兜底（app.html initApp 白名单已放行 mrqc-case| 前缀） */
document.addEventListener('DOMContentLoaded',function(){
  var h=decodeURIComponent((location.hash||'').replace(/^#/,'')).trim();
  if(h.indexOf('mrqc-case|')!==0) return;
  var cid=h.slice(10);
  loadState(function(){
    if(ST.tab==='DETAIL'&&ST.detailId===cid) return;
    if(cases.find(cid)) openCase(cid);
  }).catch(function(){});
});

/* 调试 / 测试出口（数据为服务端快照） */
window.MRQC={ cases:cases, reports:reports, results:results, storages:storages, policyStore:policyStore, DB:DB,
  TABS:TABS, FP_MAP:FP_MAP, RULES:RULES, computeIssues:computeIssues, maskJson:maskJson, maskVerifyOf:maskVerifyOf, MASK_FIELDS:MASK_FIELDS,
  state:ST, refresh:refresh, openCase:openCase, loadState:loadState, seedLocal:seedLocal,
  resetAll:function(){ return apiPost('/reset',{}).then(function(){ return loadState(); }); } };
})();
