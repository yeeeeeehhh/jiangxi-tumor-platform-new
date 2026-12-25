/* 肿瘤专科画像 V16.0
   患者详情、画像指标总览、字段核对和导出共用 SP_PROFILE_FIELDS / spProfileRead。
   38 个画像要素按患者基础、肿瘤特征、诊疗过程、随访与结局组织。
   患者字段按患者标识去重且冲突单列；瘤例字段逐份统计，缺失不补零。
   当前使用内置样例记录；医保费用通过 SPCost 独立接入，单瘤例净额与画像相加对账。
   列表筛选不含分期：分期是肿瘤特征的分析维度，不是列表查询条件。
   列表关键字检索报告卡编号 / 姓名 / 身份证号，瘤种、地市、医院各有独立下拉。
   患者基础块「筛查信息」展示筛查机构、项目、时间、结果四项。
   肿瘤特征块不含分期确认日期：stageDate 仅用于截止日过滤、时间线与瘤例排序。
   多原发瘤例切换键在顶部患者条，切换后四块画像同步变化。
   V16 就地补强（不加新页面）：MPL_ID 主索引 + 跨系统身份匹配规则 + 字段可信度标记；
   死因分类（直接/根本）与肿瘤相关性判断；时间轴升级为结构化事件（类型/来源/可信度），
   支持时间范围筛选、从结局逆向回溯、导出 CSV；全周期画像快照（关键指标提取/完整度/用途/版本/对比/导出）。
   V16.3 画像详情「数据质检与补录」抽屉：缺失值/异常值校验、自动提醒、人工补录覆盖层、
   已核对标记，以及智能校验与补录操作日志的检索与导出。
   画像详情页只做个体呈现；群体汇总不另设页面，统计口径统一由本文件的既有函数给出。
   V16.3.1 事中核验规则库：规则类型加「自定义表达式」（纯文本框，SQL 写法也能直接跑），
   规则列表加「来源」列区分报告弹窗配置与手工新增。
   V16.35 检查检验质量评分改为必填字段齐全度：每项必填字段等权，只看有没有填，不再做四维加权；可信度仍独立判定。
*/
(function(){ 'use strict';
var SP_BUILD='V16.35-exam-field-score@20261218';
if(typeof console!=='undefined')console.log('[specialty-portrait] '+SP_BUILD+' loaded');

/* ===================== 样式 ===================== */
var spStyle=document.createElement('style');
spStyle.textContent=`
.sp-filter-bar{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;padding:14px;background:var(--color-bg-subtle);border:1px solid var(--color-border);border-radius:var(--radius-md);margin-bottom:14px}
.sp-filter-bar .form-group{width:170px}
.sp-filter-bar .form-group.wide{width:240px}
.sp-filter-actions{margin-left:auto;display:flex;gap:8px;align-items:center}
/* 检查检验记录就地筛选条：复用通用筛选条布局，补齐控件尺寸与计数、评分条 */
.sp-exam-bar .form-group{display:flex;flex-direction:column;gap:5px}
.sp-exam-bar .form-group label{font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-exam-bar .form-group input,.sp-exam-bar .form-group select{height:34px;padding:0 10px;border:1px solid var(--color-border-strong);border-radius:6px;font-size:var(--fs-body);background:var(--surface);color:var(--color-text-body);font-family:inherit;width:100%;box-sizing:border-box}
.sp-exam-bar .form-group input[type=date]{min-width:0}
.sp-exam-bar .sp-exam-count{font-family:var(--font-num);font-size:var(--fs-xs);color:var(--color-text-muted);white-space:nowrap;padding-left:4px}
.sp-exam-sum{display:flex;gap:18px;flex-wrap:wrap;align-items:center;margin:0 0 10px;font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-exam-sum b{color:var(--color-text-title);font-family:var(--font-num);font-size:var(--fs-sm)}
.sp-qscore{display:inline-flex;align-items:center;gap:6px;font-family:var(--font-num)}
.sp-qscore-bar{display:inline-block;width:42px;height:5px;border-radius:3px;background:#e5e7eb;overflow:hidden}
.sp-qscore-bar i{display:block;height:100%;border-radius:3px}
.sp-qscore.high .sp-qscore-bar i{background:#16a34a}
.sp-qscore.mid .sp-qscore-bar i{background:#f59e0b}
.sp-qscore.low .sp-qscore-bar i{background:#ef4444}
.sp-qscore b{font-size:var(--fs-xs);font-weight:700;color:var(--color-text-title)}
.sp-qscore.high b{color:#15803d}
.sp-qscore.mid b{color:#b45309}
.sp-qscore.low b{color:#b91c1c}
.sp-table-wrap{overflow-x:auto}
/* 要素与映射合并表：列多且行多，限制为一个视口内的滚动区，横向滚动条始终可达，表头吸顶 */
.sp-elem-merge-wrap{max-height:calc(100vh - 380px);overflow:auto}
.sp-elem-merge-wrap thead th{position:sticky;top:0;z-index:2;background:#f8fafc;box-shadow:0 1px 0 var(--color-border)}
/* 列表首列「画像编号」：等宽数字 + 主题色下划线，明确是可点的跳转入口 */
.sp-card-no{color:var(--color-primary);font-family:var(--font-num);font-weight:600;text-decoration:none;white-space:nowrap}
.sp-card-no:hover{text-decoration:underline}
/* 就诊机构：多家时「主机构 + 等 N 家」，虚线下划线暗示可悬浮；浮层用 fixed 定位避免被表格滚动容器裁切 */
.sp-hosp{cursor:help;border-bottom:1px dashed rgba(15,23,42,.28);white-space:nowrap}
.sp-hosp-more{font-style:normal;margin-left:4px;color:var(--color-primary);font-size:11px;font-weight:600}
.sp-hosp-tip{position:fixed;z-index:1500;display:none;max-width:360px;background:var(--surface);border:1px solid var(--color-border);border-radius:8px;box-shadow:0 10px 28px rgba(15,23,42,.18);padding:9px 12px 9px 10px;pointer-events:none}
.sp-hosp-tip-t{font-size:11px;color:var(--color-text-muted);margin-bottom:4px}
.sp-hosp-tip ol{margin:0;padding-left:18px;font-size:12px;line-height:1.75;color:var(--color-text-title)}
.sp-stat-row{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:14px;margin-bottom:18px}
.sp-stat-card{background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:14px 16px;box-shadow:var(--shadow-xs)}
.sp-stat-label{font-size:var(--fs-sm);color:var(--color-text-muted)}
.sp-stat-value{font-size:var(--fs-stat);font-weight:700;color:var(--color-primary);margin-top:4px;font-family:var(--font-num)}
.sp-stat-sub{font-size:var(--fs-xs);color:var(--color-text-muted);margin-top:4px}
.sp-mini-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.sp-mini{background:var(--color-bg-subtle);border-radius:var(--radius-sm);padding:10px 12px}
.sp-mini .k{font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-mini .v{font-size:18px;font-weight:700;font-family:var(--font-num);color:var(--color-text-title);margin-top:3px}
.sp-mini .v em{font-style:normal;font-size:11px;color:var(--color-text-muted)}
.sp-ov-grid{display:grid;grid-template-columns:minmax(340px,1.05fr) minmax(300px,1fr);gap:16px;margin-bottom:16px}
.sp-map-tip{display:flex;gap:6px;align-items:center;margin-bottom:10px;flex-wrap:wrap}
.sp-map-tip .btn-sm{height:26px;padding:0 10px;font-size:12px}
.sp-mapsvg{display:block;width:100%;height:360px}
.sp-map-legend{display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:8px 4px 0;font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-map-legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.sp-ov-side{display:flex;flex-direction:column;gap:12px;min-width:0}
.sp-ov-side .panel{margin:0}
.sp-map-rank{display:flex;flex-direction:column;gap:9px}
.sp-map-rank-item{display:flex;align-items:center;gap:10px;cursor:pointer;border:1px solid var(--color-border);border-radius:var(--radius-sm);padding:7px 10px;background:var(--surface);transition:border-color var(--dur-fast),background var(--dur-fast)}
.sp-map-rank-item:hover{border-color:var(--color-primary)}
.sp-map-rank-item.sel{border-color:var(--color-primary);background:var(--color-primary-soft)}
.sp-map-rank-idx{width:20px;height:20px;border-radius:6px;background:var(--color-bg-subtle);color:var(--color-text-muted);font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;font-family:var(--font-num);flex:0 0 20px}
.sp-map-rank-name{flex:1;min-width:0;font-size:var(--fs-sm);font-weight:600;color:var(--color-text-title);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-map-rank-val{font-size:var(--fs-sm);font-weight:700;color:var(--color-primary);font-family:var(--font-num)}
.sp-map-rank-sub{font-size:var(--fs-xs);color:var(--color-text-muted);font-family:var(--font-num)}
.sp-site-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}
.sp-site-card{background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:14px 16px;box-shadow:var(--shadow-xs);cursor:pointer;transition:border-color var(--dur-fast)}
.sp-site-card:hover{border-color:var(--color-primary)}
.sp-site-card.sel{border-color:var(--color-primary);box-shadow:0 0 0 1px var(--color-primary)}
.sp-site-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.sp-site-dot{width:10px;height:10px;border-radius:3px;flex:0 0 10px}
.sp-site-name{font-size:var(--fs-body);font-weight:700;color:var(--color-text-title)}
.sp-site-head .spr-count{margin-left:auto}
.sp-site-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}
.sp-site-kpi{background:var(--color-bg-subtle);border-radius:var(--radius-xs);padding:8px 10px}
.sp-site-kpi .k{font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-site-kpi .v{font-size:16px;font-weight:700;font-family:var(--font-num);color:var(--color-text-title);margin-top:2px}
.sp-site-kpi .v em{font-style:normal;font-size:11px;color:var(--color-text-muted);margin-left:2px}
.sp-domain-tabs{display:flex;gap:2px;border-bottom:2px solid var(--color-border);margin-bottom:16px;overflow-x:auto}
.sp-domain-tab{flex:0 0 auto;padding:10px 18px;border:0;background:transparent;color:var(--color-text-muted);cursor:pointer;font-weight:600;font-size:var(--fs-body);border-bottom:2px solid transparent;margin-bottom:-2px}
.sp-domain-tab:hover{color:var(--color-primary)}
.sp-domain-tab.active{color:var(--color-primary);border-bottom-color:var(--color-primary)}
/* 页签条末尾的设置入口：视觉上跟页签同一行，但不参与选中态 */
.sp-domain-tabs .sp-tabs-right{flex:0 0 auto;align-self:center;margin:0 0 0 10px;white-space:nowrap}
.sp-2col{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.sp-3col{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
/* 配置页纵向区块：权重阈值 / 评分风险 / NLP / 版本归档统一为「区块标题 → 全宽表格 → 说明 → 操作」自上而下，不做左右分栏 */
.sp-cfg-stack{display:flex;flex-direction:column;gap:16px}
.sp-cfg-stack>.panel{margin-bottom:0}
.sp-cfg-hint{margin-top:10px;font-size:13px;line-height:1.65;color:var(--color-text-muted)}
.sp-cfg-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px;padding-top:12px;border-top:1px dashed var(--color-border)}
.sp-cfg-summary{display:flex;flex-wrap:wrap;align-items:center;gap:10px 22px;padding:10px 14px;margin-bottom:12px;background:var(--color-bg-subtle);border:1px solid var(--color-border);border-radius:var(--radius-sm);font-size:13px;color:var(--color-text-muted)}
.sp-cfg-summary b{font-family:var(--font-num);font-weight:700;color:var(--color-text-title);margin-left:4px}
.sp-cfg-summary .is-wait b{color:var(--color-caution-fg)}
.sp-cfg-summary .is-ok b{color:var(--color-success-fg)}
/* 风险分级模型区块：上下排列，只在已有卡片上保存/启停 */
.sp-risk-msg{margin-top:8px;font-size:12px;line-height:1.55;color:#b91c1c}
.sp-risk-msg.ok{color:var(--color-text-muted)}
select.rm-max.sp-risk-err,input.rm-min.sp-risk-err,input.rm-max.sp-risk-err{border-color:#dc2626 !important;background:#fef2f2}
/* 长表（版本 / 快照）限高滚动，表头吸附：铺满整宽后行数多，不限高会把页面拉成数千像素 */
.sp-cfg-scroll{max-height:460px;overflow:auto}
.sp-cfg-scroll thead th{position:sticky;top:0;z-index:2;background:#f8fafc}
.sp-score-band{display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:14px 16px;margin-bottom:14px;background:var(--color-bg-subtle);border-radius:var(--radius-md)}
.sp-score-band-v{font-family:var(--font-num);font-size:34px;font-weight:800;line-height:1}
.sp-score-band-v em{font-style:normal;font-size:13px;font-weight:600;color:var(--color-text-muted);margin-left:3px}
.sp-score-band-t{font-size:var(--fs-body);font-weight:700;color:var(--color-text-title)}
.sp-score-band-d{font-size:var(--fs-xs);color:var(--color-text-muted);margin-top:4px;line-height:1.6}
.spr-count{font-size:var(--fs-xs);color:var(--color-text-muted);font-weight:400;margin-left:8px}
/* ---- 配置质控补充组件 ---- */
.sp-progress{height:8px;border-radius:999px;background:var(--color-bg-subtle);overflow:hidden}
.sp-progress i{display:block;height:100%;border-radius:999px;transition:width .3s}
.sp-chart-empty{height:220px;display:flex;align-items:center;justify-content:center;color:var(--color-text-muted);font-size:var(--fs-sm)}
.sp-btn-red{background:#dc2626!important;color:#fff!important;border-color:#dc2626!important}
.sp-btn-red:hover{background:#b91c1c!important;border-color:#b91c1c!important}
.sp-form-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px 16px}
.sp-form-sep{grid-column:1 / -1;margin-top:2px;padding-top:12px;border-top:1px solid var(--color-border);font-size:var(--fs-sm);font-weight:700;color:var(--color-text-title)}
/* 维度弹窗内的权重分配表：不能沿用全局 .data-table 的 min-width:1100px，否则会撑破弹窗 */
.sp-dimw-table{width:100%;min-width:0;border-collapse:collapse;table-layout:auto}
.sp-dimw-table th{height:36px;text-align:left;background:var(--color-bg-subtle);color:var(--color-text-muted);border-bottom:1px solid var(--color-border);padding:0 12px;white-space:nowrap;font-size:var(--fs-xs);font-weight:600}
.sp-dimw-table td{height:42px;border-bottom:1px solid var(--color-border);padding:4px 12px;white-space:normal;vertical-align:middle;font-size:var(--fs-body)}
.sp-dimw-table th:last-child,.sp-dimw-table td:last-child{width:170px}
.sp-form-row{display:flex;flex-direction:column;gap:5px}
.sp-form-row label{font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-form-row input:not([type=checkbox]):not([type=radio]),.sp-form-row select{height:34px;padding:0 10px;border:1px solid var(--color-border-strong);border-radius:6px;font-size:var(--fs-body);background:var(--surface);color:var(--color-text-body)}
.sp-form-row input[readonly]{background:var(--color-bg-subtle);cursor:default}
.sp-form-ro{height:34px;display:flex;align-items:center;padding:0 10px;border:1px dashed var(--color-border);border-radius:6px;font-size:var(--fs-sm);background:var(--color-bg-subtle);color:var(--color-text-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-form-ro.empty{color:var(--color-text-muted)}
.sp-form-hint{font-size:var(--fs-2xs);color:var(--color-text-muted);line-height:1.5}
/* 校验字段多选：可勾选的字段清单，超过一屏内部滚动，不撑高弹窗 */
.sp-multisel{border:1px solid var(--color-border-strong);border-radius:6px;background:var(--surface);padding:6px 8px;max-height:158px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(158px,1fr));gap:0 10px}
.sp-form-row .sp-multisel-item{display:flex;align-items:center;gap:6px;padding:3px 2px;border-radius:4px;cursor:pointer;font-size:var(--fs-xs);color:var(--color-text-body);line-height:1.4}
.sp-form-row .sp-multisel-item:hover{background:var(--color-bg-subtle)}
.sp-form-row .sp-multisel-item input{width:14px;height:14px;margin:0;accent-color:var(--color-primary);cursor:pointer;flex:0 0 auto}
.sp-multisel-item span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sp-multisel-bar{display:flex;align-items:center;gap:10px;font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-multisel-bar a{cursor:pointer;color:var(--color-primary)}
.sp-multisel-bar a:hover{text-decoration:underline}
/* 逻辑校验表达式：字段按钮点一下把字段 key 插到光标处，已出现在表达式里的字段高亮 */
.sp-expr-fields{border:1px solid var(--color-border-strong);border-radius:6px;background:var(--surface);padding:6px 8px;max-height:132px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(154px,1fr));gap:4px 8px}
.sp-expr-fields button{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;height:28px;padding:0 7px;border:1px solid transparent;border-radius:4px;background:transparent;color:var(--color-text-body);font-size:var(--fs-xs);cursor:pointer;text-align:left;font-family:inherit}
.sp-expr-fields button:hover{background:var(--color-bg-subtle);border-color:var(--color-border)}
.sp-expr-fields button.is-used{background:var(--color-primary-soft);border-color:var(--color-primary);color:var(--color-primary)}
.sp-expr-fields button b{font-weight:500;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sp-expr-fields button code{flex:0 0 auto;font-family:var(--font-num);font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-expr-fields button.is-used code{color:var(--color-primary)}
.sp-expr-bar{display:flex;align-items:center;gap:10px;font-size:var(--fs-2xs);color:var(--color-text-muted)}
/* ---- 01 患者详情：摘要条 + 四块画像 + 时间线 ---- */
.sp-detail-shell{min-width:0}
.sp-detail-back{display:flex;align-items:center;margin-bottom:10px}
.sp-patient-strip{display:flex;align-items:center;flex-wrap:wrap;gap:12px 14px;padding:12px 16px;margin-bottom:14px;background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs)}
.sp-patient-id{flex:1 1 240px;min-width:0}
.sp-patient-avatar{width:42px;height:42px;border-radius:50%;background:var(--color-primary-soft);color:var(--color-primary);display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700}
.sp-patient-name{display:flex;align-items:baseline;gap:10px;min-width:0;font-size:var(--fs-h2);font-weight:700;color:var(--color-text-title);flex-wrap:wrap}
.sp-patient-meta{font-size:var(--fs-xs);font-weight:500;color:var(--color-text-muted);white-space:nowrap}
/* 摘要条信息 chips：版本 / 评分 / 更新时间 / 审核状态 */
.sp-patient-chips{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.sp-chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 9px;border-radius:12px;font-size:var(--fs-xs);font-weight:600;background:var(--color-bg-subtle);color:var(--color-text-body);border:1px solid var(--color-border);white-space:nowrap}
.sp-chip .sp-chip-k{color:var(--color-text-muted);font-weight:500}
.sp-chip-num{font-family:var(--font-num)}
.sp-chip-link{cursor:pointer}
.sp-chip-link:hover{border-color:var(--color-primary);color:var(--color-primary)}
.sp-chip-audit{border-color:transparent}
.sp-chip-audit.adopted{background:#dcfce7;color:#15803d}
.sp-chip-audit.pending{background:#fef3c7;color:#b45309}
.sp-chip-audit.draft{background:#f1f5f9;color:#64748b}
.sp-chip-audit.passed{background:#dcfce7;color:#15803d}
.sp-chip-audit.failed{background:#fee2e2;color:#b91c1c}
.sp-chip-audit.unknown{background:#f1f5f9;color:#64748b}
.sp-profile-blocks{display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin-bottom:16px}
.sp-profile-block{background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);min-width:0}
.sp-block-head{display:flex;align-items:center;gap:8px;padding:11px 14px;border-bottom:1px solid var(--color-border);flex-wrap:wrap}
.sp-block-idx{width:22px;height:22px;border-radius:6px;background:var(--color-primary);color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex:0 0 22px}
.sp-block-title{font-size:var(--fs-body);font-weight:700;color:var(--color-text-title)}
.sp-block-action{margin-left:auto}
.sp-fu-list-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.sp-fu-list-count{font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-fu-list-table{width:100%;min-width:900px;border-collapse:collapse;font-size:var(--fs-sm)}
.sp-fu-list-table th,.sp-fu-list-table td{padding:9px 10px;border-bottom:1px solid var(--color-border);text-align:left;vertical-align:top}
.sp-fu-list-table th{font-weight:700;color:var(--color-text-title);background:var(--color-bg-subtle);white-space:nowrap}
.sp-fu-list-table td{white-space:nowrap}
.sp-fu-list-table td{color:var(--color-text-body)}
.sp-fu-list-table td:nth-child(6){white-space:normal;min-width:180px}
.sp-fu-list-empty{padding:24px;text-align:center;color:var(--color-text-muted)}
.sp-block-body{padding:12px 14px}
/* 字段可信度标记：高=绿、中=琥珀、低=灰，跟在字段值后面 */
.sp-conf{display:inline-block;margin-left:6px;padding:0 5px;border-radius:3px;font-size:10px;font-weight:600;line-height:15px;vertical-align:1px}
.sp-conf-high{background:#dcfce7;color:#15803d}
.sp-conf-mid{background:#fef3c7;color:#b45309}
.sp-conf-low{background:#f1f5f9;color:#64748b}
/* 时间轴工具栏与交互：时间范围筛选 / 逆向回溯高亮 */
.sp-tl-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;font-size:var(--fs-xs)}
.sp-tl-toolbar label{color:var(--color-text-muted)}
.sp-tl-date{height:28px;padding:0 6px;border:1px solid var(--color-border-strong);border-radius:6px;font-size:var(--fs-xs);background:var(--surface)}
.sp-tl-trace{background:var(--color-primary-soft);box-shadow:inset 3px 0 0 var(--color-primary)}
.sp-tl-more{margin-top:8px;text-align:center}
/* 生存结局与疗效评价：表格 + 一行说明，风格与其他面板一致 */
.sp-export-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.sp-export-row .sp-cfg-hint{flex:1 1 320px;min-width:0}
/* 个性化诊疗方案：画像详情末尾的自由文本，按患者留存、可反复编辑 */
.sp-plan-box{display:flex;flex-direction:column;gap:8px}
.sp-plan-input{width:100%;min-height:132px;padding:10px 12px;border:1px solid var(--color-border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--color-text-body);font-family:inherit;font-size:var(--fs-body);line-height:1.7;resize:vertical;box-sizing:border-box}
.sp-plan-input:focus{outline:0;border-color:var(--color-primary);box-shadow:0 0 0 3px rgba(37,99,235,.12)}
.sp-plan-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-plan-state{display:inline-flex;align-items:center;gap:5px;flex:1 1 auto;min-width:0;flex-wrap:wrap}
.sp-plan-status{font-weight:600;color:var(--color-text-body);white-space:nowrap}
.sp-plan-status.dirty{color:#b45309}
.sp-plan-count{margin-left:auto;font-family:var(--font-num);white-space:nowrap;color:var(--color-text-muted)}
/* 画像快照：生成弹窗表单与导出菜单 */
.sp-snap-form{display:flex;flex-direction:column;gap:14px}
.sp-snap-summary{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 12px;background:var(--color-bg-subtle);border-radius:var(--radius-sm);font-size:var(--fs-xs)}
.sp-snap-summary b{font-size:var(--fs-body);color:var(--color-text-title)}
.sp-snap-summary .sp-snap-chip{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:11px;background:var(--surface);border:1px solid var(--color-border);font-family:var(--font-num);color:var(--color-text-body)}
.sp-snap-row{display:flex;flex-direction:column;gap:6px}
.sp-snap-row>label{font-size:var(--fs-xs);color:var(--color-text-muted);font-weight:600}
.sp-snap-row .req{color:var(--color-danger-fg);margin-left:2px}
.sp-snap-row input[type=text],.sp-snap-row select,.sp-snap-row textarea{width:100%;box-sizing:border-box;border:1px solid var(--color-border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--color-text-body);font-family:inherit;font-size:var(--fs-body)}
.sp-snap-row input[type=text]{height:36px;padding:0 10px}
.sp-snap-row select{height:36px;padding:0 10px}
.sp-snap-row textarea{min-height:76px;padding:8px 10px;resize:vertical;line-height:1.6}
.sp-snap-row input:focus,.sp-snap-row select:focus,.sp-snap-row textarea:focus{outline:0;border-color:var(--color-primary);box-shadow:0 0 0 3px rgba(37,99,235,.12)}
.sp-snap-row .sp-snap-err{display:none;color:var(--color-danger-fg);font-size:var(--fs-xs)}
.sp-snap-row.invalid input{border-color:var(--color-danger-fg)}
.sp-snap-row.invalid .sp-snap-err{display:block}
.sp-snap-hint{font-size:var(--fs-2xs);color:var(--color-text-muted);line-height:1.6}
/* 生成快照弹窗：勾选即生成最终快照 */
.sp-snap-final{flex-direction:row;align-items:flex-start;gap:10px;padding:10px 12px;border:1px dashed var(--color-border-strong);border-radius:var(--radius-sm);background:var(--surface);transition:border-color .15s,background .15s}
.sp-snap-final.on{border-color:var(--color-primary);background:var(--color-primary-soft)}
.sp-snap-final>label{display:inline-flex;align-items:center;gap:8px;font-size:var(--fs-body);font-weight:700;color:var(--color-text-title);cursor:pointer;white-space:nowrap}
.sp-snap-final input[type=checkbox]{width:16px;height:16px;margin:0;cursor:pointer;accent-color:var(--color-primary)}
.sp-snap-final .sp-snap-hint{flex:1;min-width:0}
/* 快照阶段标签：顶层 stage 表示生成时机（事中 / 终末最终），与字段「分期」不同义 */
.sp-snap-stage{display:inline-block;margin-left:6px;padding:0 6px;border-radius:3px;border:1px solid var(--color-border);background:var(--color-bg-subtle);color:var(--color-text-muted);font-size:10px;font-weight:600;line-height:16px}
.sp-snap-stage.final{border-color:#f59e0b;background:#fffbeb;color:#b45309}
.sp-snap-count{font-family:var(--font-num);color:var(--color-text-muted);font-size:var(--fs-2xs);align-self:flex-end}
.sp-snap-menu{position:relative;display:inline-flex}
.sp-snap-menu-list{position:absolute;right:0;top:calc(100% + 4px);min-width:132px;background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-sm);box-shadow:var(--shadow-md,0 8px 24px rgba(15,23,42,.15));padding:4px;z-index:30;display:none}
.sp-snap-menu.open .sp-snap-menu-list{display:block}
.sp-snap-menu.drop-up .sp-snap-menu-list{top:auto;bottom:calc(100% + 4px)}
.sp-snap-menu-list button{display:block;width:100%;text-align:left;border:0;background:transparent;padding:6px 10px;border-radius:var(--radius-xs);font-size:var(--fs-xs);color:var(--color-text-body);cursor:pointer;font-family:inherit;white-space:nowrap}
.sp-snap-menu-list button:hover{background:var(--color-primary-soft);color:var(--color-primary)}
/* 历史快照弹窗：对比勾选工具条 */
.sp-snap-cmpbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-bottom:10px;background:var(--color-primary-soft);border:1px dashed var(--color-primary-300);border-radius:var(--radius-sm)}
.sp-snap-cmp-hint{font-size:var(--fs-xs);color:var(--color-text-body)}
.sp-snap-cmpbar .btn[disabled]{opacity:.45;cursor:not-allowed}
.sp-snap-pick{width:15px;height:15px;cursor:pointer;accent-color:var(--color-primary)}
/* 快照只读详情页：沿用画像详情的四块布局，仅去掉可写操作 */
.sp-snap-ro{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 10px;border-radius:12px;background:#f1f5f9;color:#475569;border:1px solid var(--color-border);font-size:var(--fs-xs);font-weight:600;white-space:nowrap}
.sp-snap-ro::before{content:'🔒';font-size:11px}
.sp-snap-title{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-top:2px;font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-snap-title b{font-size:var(--fs-sm);font-weight:700;color:var(--color-text-body)}
.sp-snap-id{font-family:var(--font-num)}
.sp-snap-banner{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 14px;margin-bottom:14px;background:var(--color-bg-subtle);border:1px dashed var(--color-border);border-radius:var(--radius-sm);font-size:var(--fs-xs);color:var(--color-text-muted);line-height:1.6}
.sp-snap-banner b{color:var(--color-text-body)}
/* 快照关键指标表：六列短值，按面板宽度自适应，不沿用全局 1100px 最小宽产生横向滚动 */
.sp-snap-km-table{min-width:0!important}
.sp-snap-km-table td{white-space:normal}
/* 历史快照列表：回溯按钮单独着色，操作列放得下「查看 / 回溯 / 导出」 */
.sp-snap-list-table{table-layout:fixed;min-width:0!important;width:100%}
.sp-snap-list-table td,.sp-snap-list-table th{white-space:normal;word-break:break-word;line-height:1.5;padding:8px 10px}
.sp-snap-list-table td{vertical-align:middle}
.sp-snap-list-table td:last-child{white-space:nowrap}
.sp-snap-list-table td:nth-child(6),.sp-snap-list-table td:nth-child(7),.sp-snap-list-table td:nth-child(8),.sp-snap-list-table td:nth-child(9),.sp-snap-list-table td:nth-child(10){white-space:nowrap}
.sp-snap-list-wrap{overflow:visible}
.sp-snap-list-table th{white-space:normal;word-break:break-word}
.sp-snap-ops{white-space:nowrap}
.sp-snap-opcell{overflow:visible}
.sp-snap-audit{display:inline-block;padding:1px 8px;border-radius:10px;font-size:var(--fs-xs);font-weight:600;line-height:20px;white-space:nowrap;cursor:default}
.sp-snap-audit.passed{background:#dcfce7;color:#15803d}
.sp-snap-audit.failed{background:#fee2e2;color:#b91c1c}
.sp-snap-audit.unknown{background:#f1f5f9;color:#64748b}
.sp-snap-origin{display:inline-block;padding:1px 8px;border-radius:10px;font-size:var(--fs-xs);font-weight:600;line-height:20px;white-space:nowrap;cursor:default}
.sp-snap-origin.manual{background:#e0f2fe;color:#0369a1}
.sp-snap-origin.system{background:#ede9fe;color:#6d28d9}
.sp-snap-origin.unknown{background:#f1f5f9;color:#64748b}
.sp-chip-origin{border-color:transparent}
.sp-chip-origin.manual{background:#e0f2fe;color:#0369a1}
.sp-chip-origin.system{background:#ede9fe;color:#6d28d9}
.sp-chip-origin.unknown{background:#f1f5f9;color:#64748b}
.sp-snap-idcell{font-family:var(--font-num);font-weight:700;font-size:var(--fs-xs);line-height:1.6}
.sp-snap-id-link{display:inline;margin:0;padding:0;border:0;background:none;font:inherit;color:var(--color-primary);cursor:pointer;text-align:left;word-break:break-all;line-height:1.55}
.sp-snap-id-link:hover{text-decoration:underline;color:var(--color-primary)}
.sp-snap-ver{display:inline-block;padding:0 5px;border-radius:3px;background:var(--color-bg-subtle);border:1px solid var(--color-border);font-size:10px;font-weight:600;color:var(--color-text-muted);line-height:15px}
.sp-snap-stage.final{margin-left:0}
.sp-snap-restore{color:#b45309!important;font-weight:600}
.sp-snap-restore:hover{background:#fef3c7!important}
/* 快照回溯确认：一句话确认 + 一行快照信息 */
.sp-snap-restore-confirm{display:flex;flex-direction:column;gap:8px}
.sp-snap-restore-q{font-size:var(--fs-body);font-weight:600;color:var(--color-text-title);line-height:1.6}
.sp-snap-restore-q b{color:var(--color-primary)}
.sp-snap-restore-sub{font-size:var(--fs-xs);color:var(--color-text-muted);font-family:var(--font-num);line-height:1.6;word-break:break-all}
.sp-snap-restore-hint{padding:8px 12px;background:var(--color-bg-subtle);border-left:3px solid var(--color-primary);border-radius:var(--radius-sm);font-size:var(--fs-xs);line-height:1.7;color:var(--color-text-muted)}
/* 快照版本对比：宽幅弹窗内按分区铺开全部字段，差异高亮 */
.sp-snap-diff-meta{display:flex;flex-direction:column;gap:6px;padding:10px 12px;margin-bottom:10px;background:var(--color-bg-subtle);border:1px solid var(--color-border);border-radius:var(--radius-sm);font-size:var(--fs-xs);color:var(--color-text-body)}
.sp-snap-diff-meta>div{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sp-snap-diff-meta .k{flex:0 0 34px;font-weight:700;color:var(--color-text-muted)}
.sp-snap-diff-meta b{font-size:var(--fs-sm);color:var(--color-text-title)}
.sp-snap-diff-meta .m{color:var(--color-text-muted);font-family:var(--font-num);word-break:break-all}
.sp-snap-diff-sum{margin-top:2px;padding-top:6px;border-top:1px dashed var(--color-border)}
.sp-snap-diff-sum b.chg{color:#b45309}
.sp-snap-diff-bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px;font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-snap-diff-bar .btn{margin-left:auto}
.sp-snap-diff-scroll{max-height:62vh;overflow:auto}
.sp-snap-diff-table{min-width:0!important;width:100%}
.sp-snap-diff-table th{position:sticky;top:0;z-index:2}
.sp-snap-diff-table td.txt{white-space:normal;word-break:break-word;line-height:1.55;padding:8px 12px}
.sp-snap-diff-table tr.sp-snap-diff-sec td{padding:6px 12px;background:var(--color-primary-soft,#eff6ff);color:var(--color-primary);font-weight:700;font-size:var(--fs-xs);border-bottom:1px solid var(--color-border)}
.sp-snap-diff-table tr.sp-snap-diff-chg td{background:#fffbeb}
.sp-snap-diff-table tr.sp-snap-diff-chg td:last-child{background:#fef3c7}
.sp-snap-diff-table tr.sp-snap-diff-same td{color:var(--color-text-muted)}
.sp-snap-same-tag,.sp-snap-chg-tag{display:inline-block;padding:0 6px;border-radius:3px;font-size:10px;font-weight:600;line-height:16px}
.sp-snap-same-tag{background:#f1f5f9;color:#64748b}
.sp-snap-chg-tag{background:#fef3c7;color:#b45309}
/* 快照内的诊疗方案文本：只读留档，无输入框 */
.sp-snap-plan{padding:10px 12px;border:1px dashed var(--color-border);border-radius:var(--radius-sm);background:var(--color-bg-subtle);font-size:var(--fs-body);line-height:1.75;color:var(--color-text-body);white-space:normal;word-break:break-word}
/* 快照页底部质控报告栏：来源路径 + 结论徽标 + 完整性评分 + 问题清单，全部只读 */
.sp-qc-report{margin-top:16px;border-left:3px solid var(--color-primary)}
.sp-qc-report .panel-header{display:flex;align-items:center;justify-content:space-between;gap:10px}
.sp-qc-rep-badge{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 9px;border-radius:10px;font-size:11px;font-weight:700;white-space:nowrap}
.sp-qc-rep-badge.ok{background:#dcfce7;color:#15803d}
.sp-qc-rep-badge.warn{background:#fef3c7;color:#b45309}
.sp-qc-rep-badge.bad{background:var(--color-danger-bg);color:var(--color-danger-fg)}
.sp-qc-path{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:8px 12px;background:var(--color-bg-subtle);border:1px dashed var(--color-border);border-radius:var(--radius-sm);font-size:var(--fs-xs);color:var(--color-text-muted);line-height:1.7}
.sp-qc-path .home{font-size:13px;color:var(--color-text-body);margin-right:3px}
.sp-qc-path .sep{color:#cbd5e1}
.sp-qc-path .cur{color:var(--color-text-title);font-weight:700}
.sp-qc-rep-sum{display:flex;gap:26px;flex-wrap:wrap;margin:12px 0 10px;padding:10px 14px;border:1px solid var(--color-border);border-radius:var(--radius-sm)}
.sp-qc-rep-sum .item{display:flex;flex-direction:column;gap:2px;min-width:64px}
.sp-qc-rep-sum .k{font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-qc-rep-sum .v{font-family:var(--font-num);font-size:15px;font-weight:700;color:var(--color-text-title)}
.sp-qc-rep-sum .v i{font-style:normal;font-size:var(--fs-xs);font-weight:400;color:var(--color-text-muted)}
.sp-qc-rep-sum .v.bad{color:var(--color-danger-fg)}
.sp-qc-rep-sum .v.warn{color:#b45309}
.sp-qc-rep-table{min-width:0!important;width:100%}
.sp-qc-rep-table th,.sp-qc-rep-table td{padding:8px 10px;white-space:normal;word-break:break-word;line-height:1.55}
.sp-qc-rep-table td.num{font-family:var(--font-num);text-align:center;width:64px}
.sp-qc-rep-concl{margin-top:10px;padding:9px 12px;background:var(--color-bg-subtle);border-left:3px solid var(--color-primary);border-radius:var(--radius-sm);font-size:var(--fs-xs);line-height:1.75;color:var(--color-text-body)}
.sp-qc-rep-concl b{color:var(--color-text-title)}
.sp-qc-rep-foot{margin-top:8px;font-size:11px;line-height:1.7;color:var(--color-text-muted);word-break:break-all}
/* 快照页底部变更摘要栏：与上一版快照逐字段比，只讲改了什么，不做编辑 */
.sp-chg-sum{margin-top:16px;border-left:3px solid #8b5cf6}
.sp-chg-sum .panel-header{display:flex;align-items:center;justify-content:space-between;gap:10px}
.sp-chg-base{display:flex;flex-direction:column;gap:3px;padding:8px 12px;background:var(--color-bg-subtle);border:1px dashed var(--color-border);border-radius:var(--radius-sm);font-size:var(--fs-xs);color:var(--color-text-muted);line-height:1.7}
.sp-chg-base .sp-chg-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sp-chg-base .ver b{color:var(--color-text-title);font-family:var(--font-num)}
.sp-chg-base .ver em{font-style:normal;font-family:var(--font-num)}
.sp-chg-base .sp-chg-arrow{color:#8b5cf6;font-weight:700;margin:0}
.sp-chg-old{color:var(--color-text-muted)}
.sp-chg-trigger{margin-top:8px;padding:7px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:var(--radius-sm);font-size:var(--fs-xs);line-height:1.7;color:#b45309;word-break:break-word}
.sp-chg-table{min-width:0!important;width:100%;table-layout:fixed}
.sp-chg-table th,.sp-chg-table td{padding:8px 10px;white-space:normal;word-break:break-word;line-height:1.55}
.sp-id-ok{background:#dcfce7;color:#15803d}
.sp-id-warn{background:#fef3c7;color:#b45309}
/* 时间轴回溯链 */
.sp-tl-chain{display:flex;flex-direction:column;gap:3px;padding:9px 12px;margin-top:10px;background:var(--color-primary-soft);border-left:3px solid var(--color-primary);border-radius:var(--radius-sm);font-size:var(--fs-xs)}
.sp-tl-chain b{color:var(--color-primary)}
.sp-tl-chain .ln{font-family:var(--font-num);color:var(--color-text-body)}
/* 多原发瘤例切换键：位于顶部患者条右侧，分段按钮形态，选中项当前瘤例高亮 */
.sp-tumor-switch{display:flex;align-items:center;gap:2px;margin-left:auto;flex-wrap:wrap;padding:2px;background:var(--color-bg-subtle);border:1px solid var(--color-border);border-radius:var(--radius-sm)}
.sp-tumor-switch-label{display:inline-flex;align-items:baseline;gap:4px;padding:0 7px 0 5px;font-size:var(--fs-2xs);color:var(--color-text-muted);white-space:nowrap;border-right:1px solid var(--color-border);margin-right:2px;height:22px;line-height:22px}
.sp-tumor-switch-label em{font-style:normal;font-family:var(--font-num);font-weight:700;color:var(--color-text-body)}
.sp-tumor-tab{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border:0;border-radius:var(--radius-xs);background:transparent;color:var(--color-text-body);font-family:inherit;font-size:var(--fs-2xs);line-height:1;cursor:pointer;transition:all var(--dur-fast);max-width:220px}
.sp-tumor-tab:hover{background:var(--color-primary-50);color:var(--color-primary)}
.sp-tumor-tab.active{background:var(--surface);color:var(--color-primary);font-weight:700;box-shadow:var(--shadow-xs),inset 0 0 0 1px var(--color-primary-300)}
.sp-tumor-tab-no{flex:0 0 auto;font-family:var(--font-num);font-weight:700;font-size:10px;padding:1px 4px;border-radius:3px;background:var(--color-gray-200);color:var(--color-text-muted)}
.sp-tumor-tab.active .sp-tumor-tab-no{background:var(--color-primary);color:#fff}
.sp-tumor-tab-txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-tumor-tab-tag{flex:0 0 auto;font-size:10px;font-weight:500;padding:1px 4px;border-radius:3px;background:var(--color-primary-50);color:var(--color-primary);border:1px solid var(--color-primary-300)}
.sp-tumor-tab:focus-visible{outline:2px solid var(--color-primary);outline-offset:1px}
@media(max-width:900px){.sp-tumor-switch{margin-left:0;width:100%}.sp-tumor-tab{max-width:none;flex:1 1 auto;justify-content:center}}
/* 画像块内键值网格：两列定宽，避免 3 列时长值折行；长文本用 .sp-span 通栏 */
.sp-kv-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 18px}
.sp-kv-grid.sp-cols-1{grid-template-columns:1fr}
.sp-kv-grid.sp-cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.sp-sub-head{font-size:var(--fs-xs);font-weight:700;color:var(--color-primary);letter-spacing:.4px;margin:12px 0 6px;padding-left:8px;border-left:3px solid var(--color-primary)}
.sp-note-inline{margin-top:8px;font-size:var(--fs-xs);color:var(--color-text-muted);line-height:1.6}
.sp-kv-grid + .sp-sub-head{margin-top:14px}
.sp-block-body .sp-sub-head:first-child{margin-top:0}
.sp-kv-item{display:flex;flex-direction:column;gap:2px;padding:7px 0;border-bottom:1px dashed var(--color-border);min-width:0}
.sp-kv-item .k{font-size:var(--fs-xs);color:var(--color-text-muted)}
/* 值不拆词：中文可断行，英文/编码整体不断开（修正 C34.9 被拆成 C34. / 9） */
.sp-kv-item .v{font-size:var(--fs-body);color:var(--color-text-title);font-weight:500;overflow-wrap:break-word;word-break:normal;line-height:1.45}
/* 通栏项：长文本占满整行，不参与分栏 */
.sp-kv-item.sp-span{grid-column:1/-1;border-bottom:none;padding-bottom:0}
.sp-kv-item.sp-span + .sp-kv-item:not(.sp-span){border-top:1px dashed var(--color-border);margin-top:6px;padding-top:9px}
/* 键值同上行：键与值同行显示，用于短值（日期、编码），压缩高度 */
.sp-kv-item.sp-inline{flex-direction:row;align-items:baseline;gap:8px}
.sp-kv-item.sp-inline .k{flex:0 0 auto}
.sp-kv-item.sp-inline .v{flex:1 1 auto}
/* 质检抽屉「去修改」跳转回来后，高亮对应的画像字段（画像本身只读，补录回源系统） */
.sp-kv-item.sp-field-focus{background:var(--color-primary-soft);box-shadow:inset 0 0 0 1px var(--color-primary);border-radius:var(--radius-xs);animation:spFocusPulse 1.4s ease-out 1}
@keyframes spFocusPulse{0%{box-shadow:inset 0 0 0 1px var(--color-primary),0 0 0 0 rgba(37,99,235,.35)}100%{box-shadow:inset 0 0 0 1px var(--color-primary),0 0 0 8px rgba(37,99,235,0)}}
.sp-timeline{position:relative;padding-left:24px;margin:12px 0}
.sp-timeline::before{content:'';position:absolute;left:7px;top:4px;bottom:4px;width:2px;background:var(--color-border)}
.sp-tl-item{position:relative;padding-bottom:14px}
.sp-tl-item::before{content:'';position:absolute;left:-20px;top:6px;width:10px;height:10px;border-radius:50%;background:var(--color-primary);border:2px solid var(--surface)}
.sp-tl-date{font-size:var(--fs-xs);color:var(--color-text-muted);margin-bottom:2px}
.sp-tl-content{font-size:var(--fs-body);color:var(--color-text-body)}
.sp-rpt-info{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:var(--fs-sm);color:var(--color-text-muted);margin-bottom:12px}
.sp-rpt-sec{margin-bottom:12px}
.sp-rpt-t{font-size:var(--fs-xs);font-weight:700;color:var(--color-text-title);margin-bottom:5px;display:flex;align-items:center;gap:6px}
.sp-rpt-t::before{content:'';width:3px;height:12px;background:var(--color-primary);border-radius:2px}
.sp-rpt-c{font-size:var(--fs-body);color:var(--color-text-body);line-height:1.75}
tr.sp-lab-abn>td{color:var(--color-danger-fg)}
.sp-abn-mark{color:var(--color-danger-fg);font-weight:700}
.sp-tl-legend{display:flex;gap:16px;font-size:var(--fs-xs);color:var(--color-text-muted);margin:2px 0 8px}
.sp-tl-legend i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px;vertical-align:1px}
.sp-ref-flow{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;padding:12px 0 2px}
.sp-ref-node{background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:10px 12px}
.sp-ref-role{font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-ref-name{font-size:var(--fs-body);font-weight:700;color:var(--color-text-title);margin-top:2px}
.sp-ref-line{font-size:var(--fs-xs);color:var(--color-primary);white-space:nowrap}
/* ---- 02 群体专科画像：总览KPI带 + 一句话摘要（页面焦点，非四维卡重复） ---- */
.sp-gp-empty{padding:40px 16px;text-align:center;font-size:var(--fs-body);color:var(--color-text-muted);line-height:2.1;background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);margin-bottom:18px}
/* 总览 KPI 带：一行 8 项，值 + 与全省基准的差值 */
.sp-kpi-strip{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:0;background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);overflow:hidden;margin-bottom:14px}
.sp-kpi{position:relative;padding:12px 12px 11px;border-right:1px solid var(--color-border);min-width:0}
.sp-kpi:last-child{border-right:0}
.sp-kpi-k{font-size:var(--fs-2xs);color:var(--color-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:4px}
.sp-kpi-k i{width:7px;height:7px;border-radius:2px;flex:0 0 7px}
.sp-kpi-v{font-size:22px;font-weight:800;font-family:var(--font-num);color:var(--color-text-title);line-height:1.15;margin-top:4px;white-space:nowrap}
.sp-kpi-v em{font-style:normal;font-size:12px;font-weight:600;color:var(--color-text-muted);margin-left:1px}
.sp-kpi-sub{font-size:var(--fs-2xs);color:var(--color-text-muted);margin-top:3px;font-family:var(--font-num);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-kpi-sub b{font-weight:700}
.sp-kpi-sub .up{color:var(--color-danger-fg)}
.sp-kpi-sub .down{color:var(--color-success-fg)}
.sp-kpi-sub .flat{color:var(--color-text-muted)}
/* 指标达标状态标签：达标绿 / 预警琥珀 / 未达标红 */
.sp-kpi-tag{margin-left:auto;flex:0 0 auto;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:700;letter-spacing:.02em;white-space:nowrap}
.sp-kpi-success{background:rgba(16,185,129,.12);color:#047857}
.sp-kpi-caution{background:rgba(245,158,11,.14);color:#b45309}
.sp-kpi-danger{background:rgba(239,68,68,.12);color:#b91c1c}
/* 一句话摘要条 */
.sp-gp-summary{display:flex;align-items:flex-start;gap:12px;padding:13px 16px;background:var(--color-primary-soft);border:1px solid var(--color-border);border-left:3px solid var(--color-primary);border-radius:var(--radius-md);margin-bottom:16px}
.sp-gp-summary-ico{width:26px;height:26px;border-radius:7px;background:var(--color-primary);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;flex:0 0 26px}
.sp-gp-summary-txt{font-size:var(--fs-body);color:var(--color-text-body);line-height:1.7;min-width:0}
.sp-gp-summary-txt b{color:var(--color-text-title);font-weight:700}
.sp-gp-summary-txt em{font-style:normal;font-family:var(--font-num);font-weight:700;color:var(--color-primary)}
@media(max-width:1280px){.sp-kpi-strip{grid-template-columns:repeat(4,1fr)}.sp-kpi:nth-child(4n){border-right:0}.sp-kpi:nth-child(-n+4){border-bottom:1px solid var(--color-border)}}
@media(max-width:768px){.sp-kpi-strip{grid-template-columns:repeat(2,1fr)}.sp-kpi:nth-child(2n){border-right:0}}
/* ---- 防治链条级联漏斗：人群从「在管」到「随访在管」逐环转化，环间标流失（群体视角核心） ---- */
.sp-funnel{background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-md);box-shadow:var(--shadow-xs);padding:16px 18px 14px;margin-bottom:16px}
.sp-funnel-head{display:flex;align-items:baseline;gap:10px;margin-bottom:14px;flex-wrap:wrap}
.sp-funnel-title{font-size:var(--fs-body);font-weight:700;color:var(--color-text-title)}
.sp-funnel-hint{font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-funnel-flow{display:flex;align-items:stretch;gap:0;overflow-x:auto;padding-bottom:4px}
.sp-fn-node{flex:1 1 0;min-width:118px;display:flex;flex-direction:column}
.sp-fn-bar{position:relative;height:74px;border-radius:10px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;padding:6px 8px;text-align:center;transition:transform var(--dur-fast)}
.sp-fn-bar:hover{transform:translateY(-2px)}
.sp-fn-n{font-size:26px;font-weight:800;font-family:var(--font-num);line-height:1.05}
.sp-fn-n em{font-style:normal;font-size:12px;font-weight:600;opacity:.85;margin-left:1px}
.sp-fn-k{font-size:var(--fs-xs);font-weight:600;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.sp-fn-rate{font-size:var(--fs-2xs);color:var(--color-text-muted);font-family:var(--font-num);text-align:center;margin-top:6px}
.sp-fn-rate b{font-weight:700;color:var(--color-text-title)}
.sp-fn-gap{flex:0 0 46px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-top:12px}
.sp-fn-gap-arrow{font-size:16px;color:var(--color-text-muted);line-height:1}
.sp-fn-gap-loss{font-size:var(--fs-2xs);font-family:var(--font-num);margin-top:3px;white-space:nowrap;font-weight:700}
.sp-fn-gap-loss.warn{color:var(--color-danger-fg)}
.sp-fn-gap-loss.ok{color:var(--color-text-muted)}
@media(max-width:900px){.sp-fn-node{min-width:104px}.sp-fn-gap{flex-basis:34px}}
@media(max-width:1280px){.sp-stat-row{grid-template-columns:repeat(3,1fr)}.sp-ov-grid{grid-template-columns:1fr}}
@media(max-width:900px){.sp-2col{grid-template-columns:1fr}.sp-3col{grid-template-columns:1fr}.sp-profile-blocks{grid-template-columns:1fr}}
@media(max-width:768px){.sp-stat-row{grid-template-columns:repeat(2,1fr)}.sp-filter-bar{flex-direction:column}.sp-filter-bar .form-group,.sp-filter-bar .form-group.wide{width:100%}.sp-filter-actions{margin-left:0;width:100%}.sp-mini-grid{grid-template-columns:repeat(2,1fr)}}
/* ---- 数据质检与补录（画像详情右侧抽屉） ---- */
.sp-qc-btn{position:relative}
.sp-qc-badge{display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;margin-left:6px;padding:0 5px;border-radius:9px;background:var(--color-danger-solid);color:#fff;font-size:var(--fs-2xs);font-weight:700;font-family:var(--font-num);vertical-align:1px}
/* 处理过程（并入数据质检抽屉）：只列修正日志里的字段，表宽超出时横向滚动 */
.sp-qc-proc{min-width:820px}
.sp-qc-proc td.at{white-space:nowrap;font-family:var(--font-num);color:var(--color-text-muted)}
.sp-qc-proc td.rsn{line-height:1.55}
.sp-qc-proc .old{color:#b42335;text-decoration:line-through;text-decoration-color:#e08e99}
.sp-qc-proc .new{color:#2e7d32;font-weight:600}
.sp-qc-proc .same{color:var(--color-text-body)}
.sp-qc-proc-res{display:inline-block;padding:1px 7px;border-radius:9px;font-size:11px;font-weight:600;white-space:nowrap}
.sp-qc-proc-res.pass{background:#e8f7ee;color:#1a7f37}
.sp-qc-proc-res.fail{background:#fdecec;color:#b42335}
.sp-qc-proc-res.wait{background:#fff5e6;color:#b26a00}
.sp-qc-proc-note{margin-top:10px;font-size:var(--fs-2xs);color:var(--color-text-muted);line-height:1.6}
.sp-qc-alert{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;background:var(--color-caution-bg);border:1px solid var(--color-caution-border);border-left:4px solid var(--color-caution-solid);border-radius:var(--radius-sm);font-size:var(--fs-sm);color:var(--color-caution-fg)}
.sp-qc-alert .m{flex:1 1 320px;min-width:0;line-height:1.55}
.sp-qc-alert .m b{font-family:var(--font-num)}
.sp-qc-mask{position:fixed;inset:0;background:rgba(15,23,42,.34);z-index:1398;animation:spQcFade .18s ease-out}
.sp-qc-drawer{position:fixed;top:0;right:0;bottom:0;width:680px;max-width:96vw;background:var(--surface);z-index:1399;box-shadow:-12px 0 34px rgba(15,23,42,.22);display:flex;flex-direction:column;animation:spQcIn .2s ease-out}
@keyframes spQcIn{from{transform:translateX(28px);opacity:.4}to{transform:none;opacity:1}}
@keyframes spQcFade{from{opacity:0}to{opacity:1}}
.sp-qc-mask.noanim,.sp-qc-drawer.noanim{animation:none}
.sp-qc-head{display:flex;align-items:flex-start;gap:10px;padding:15px 18px 13px;border-bottom:1px solid var(--color-border)}
.sp-qc-head .t{flex:1 1 auto;min-width:0}
.sp-qc-head .t h3{margin:0;font-size:16px;font-weight:700;color:var(--color-text-title);display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sp-qc-head .t p{margin:4px 0 0;font-size:var(--fs-xs);color:var(--color-text-muted);line-height:1.5}
.sp-qc-close{width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:var(--color-text-muted);cursor:pointer;font-size:20px;line-height:1;flex:0 0 30px}
.sp-qc-close:hover{background:var(--color-bg-subtle);color:var(--color-text-title)}
.sp-qc-sum{display:flex;gap:8px;flex-wrap:wrap;padding:12px 18px;background:var(--color-bg-subtle);border-bottom:1px solid var(--color-border)}
.sp-qc-sum-item{flex:1 1 120px;min-width:0;background:var(--surface);border:1px solid var(--color-border);border-radius:var(--radius-sm);padding:8px 10px}
.sp-qc-sum-item .k{font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-qc-sum-item .v{font-size:19px;font-weight:800;font-family:var(--font-num);color:var(--color-text-title);margin-top:2px}
.sp-qc-sum-item.bad .v{color:var(--color-danger-fg)}
.sp-qc-sum-item.warn .v{color:var(--color-caution-fg)}
.sp-qc-tabs{display:flex;gap:2px;padding:0 18px;border-bottom:1px solid var(--color-border);background:var(--surface)}
.sp-qc-tab{border:0;background:transparent;padding:10px 4px 9px;margin-right:16px;font-family:inherit;font-size:var(--fs-sm);font-weight:600;color:var(--color-text-muted);cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}
.sp-qc-tab:hover{color:var(--color-primary)}
.sp-qc-tab.on{color:var(--color-primary);border-bottom-color:var(--color-primary)}
.sp-qc-tab .n{font-family:var(--font-num);margin-left:4px;font-size:var(--fs-xs);padding:1px 6px;border-radius:8px;background:var(--color-bg-subtle);color:var(--color-text-muted)}
.sp-qc-tab.on .n{background:var(--color-primary-soft);color:var(--color-primary)}
.sp-qc-body{flex:1 1 auto;overflow:auto;padding:14px 18px 20px}
.sp-qc-group{margin-bottom:14px}
.sp-qc-group-h{display:flex;align-items:center;gap:6px;margin:0 0 6px;font-size:var(--fs-xs);font-weight:700;color:var(--color-primary)}
.sp-qc-item{display:flex;align-items:flex-start;gap:10px;padding:9px 10px;border:1px solid var(--color-border);border-radius:var(--radius-sm);background:var(--surface);margin-bottom:6px}
.sp-qc-item .dot{width:7px;height:7px;border-radius:50%;margin-top:6px;flex:0 0 7px;background:var(--color-caution-solid)}
.sp-qc-item.sev .dot{background:var(--color-danger-solid)}
.sp-qc-item.info .dot{background:var(--color-primary)}
.sp-qc-item .b{flex:1 1 auto;min-width:0}
.sp-qc-item .n{font-size:var(--fs-sm);font-weight:600;color:var(--color-text-title);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.sp-qc-item .s{font-size:var(--fs-xs);color:var(--color-text-muted);margin-top:3px;line-height:1.55}
.sp-qc-item .s b{color:var(--color-text-body);font-weight:600}
.sp-qc-item .s .sug{color:var(--color-primary)}
.sp-qc-item .ops{display:flex;flex-direction:column;gap:4px;flex:0 0 auto;align-items:flex-end}
.sp-qc-item .btn-xs{height:24px;padding:0 8px;font-size:var(--fs-2xs)}
.sp-qc-tag{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:4px;font-size:10px;font-weight:700}
.sp-qc-tag.sev{background:var(--color-danger-bg);color:var(--color-danger-fg)}
.sp-qc-tag.warn{background:var(--color-caution-bg);color:var(--color-caution-fg)}
.sp-qc-tag.info{background:var(--color-primary-soft);color:var(--color-primary)}
.sp-qc-tag.supp{background:var(--color-success-bg);color:var(--color-success-fg)}
.sp-qc-legend{font-size:var(--fs-2xs);color:var(--color-text-muted);line-height:1.6;margin-bottom:10px;padding:7px 10px;background:var(--color-bg-subtle);border-radius:var(--radius-xs)}
.sp-qc-empty{padding:34px 12px;text-align:center;color:var(--color-text-muted);font-size:var(--fs-sm);line-height:1.9}
.sp-qc-form{margin:8px 0 4px;padding:12px;border:1px solid var(--color-primary-300);border-radius:var(--radius-sm);background:var(--color-primary-soft)}
.sp-qc-form .row{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.sp-qc-form label{font-size:var(--fs-xs);font-weight:600;color:var(--color-text-body)}
.sp-qc-form input,.sp-qc-form select,.sp-qc-form textarea{width:100%;box-sizing:border-box;height:34px;padding:0 10px;border:1px solid var(--color-border-strong);border-radius:var(--radius-xs);background:var(--surface);font-family:inherit;font-size:var(--fs-sm);color:var(--color-text-body)}
.sp-qc-form textarea{height:auto;min-height:64px;padding:8px 10px;resize:vertical}
.sp-qc-cur{font-size:var(--fs-xs);color:var(--color-text-muted);line-height:1.5;margin:2px 0 4px}
.sp-qc-cur b{color:var(--color-text-title);font-weight:600}
.sp-qc-form .sp-qc-check{display:flex;align-items:flex-start;gap:8px;font-size:var(--fs-xs);color:var(--color-text-body);font-weight:600;line-height:1.5}
.sp-qc-form .sp-qc-check input{width:16px;height:16px;margin-top:1px;flex:0 0 16px;accent-color:var(--color-primary)}
.sp-qc-form .hint{font-size:var(--fs-2xs);color:var(--color-text-muted);line-height:1.5}
.sp-qc-form .err{display:none;font-size:var(--fs-2xs);color:var(--color-danger-fg)}
.sp-qc-form.invalid .err{display:block}
.sp-qc-form .acts{display:flex;justify-content:flex-end;gap:8px}
.sp-qc-filter{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px}
.sp-qc-filter .fg{display:flex;flex-direction:column;gap:4px;flex:1 1 120px;min-width:0}
.sp-qc-filter label{font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-qc-filter input,.sp-qc-filter select{height:30px;padding:0 8px;border:1px solid var(--color-border-strong);border-radius:var(--radius-xs);background:var(--surface);font-family:inherit;font-size:var(--fs-xs);color:var(--color-text-body);width:100%;box-sizing:border-box}
.sp-qc-filter .acts{display:flex;gap:6px;flex:0 0 auto}
.sp-qc-log{width:100%;border-collapse:collapse;font-size:var(--fs-xs)}
.sp-qc-log th{position:sticky;top:0;background:#f8fafc;text-align:left;font-weight:600;color:var(--color-text-muted);padding:7px 8px;border-bottom:1px solid var(--color-border);white-space:nowrap}
.sp-qc-log td{padding:7px 8px;border-bottom:1px dashed var(--color-border);vertical-align:top;color:var(--color-text-body);line-height:1.5}
.sp-qc-log td.t{white-space:nowrap;font-family:var(--font-num);color:var(--color-text-muted)}
.sp-qc-log .chg{font-family:var(--font-num)}
.sp-qc-log .chg i{font-style:normal;color:var(--color-text-muted);margin:0 3px}
.sp-qc-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 18px;border-top:1px solid var(--color-border);background:var(--color-bg-subtle);font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-qc-foot .spacer{flex:1 1 auto}
@media(max-width:760px){.sp-qc-drawer{width:100%}}
/* ---- 数据质检与补录：极简只读弹窗（问题描述 + 处理建议 + 去处理 + 处理记录），样式对齐质控中心偏差事件弹窗 ---- */
.sp-qc-drawer.sp-qc-v2{width:min(1200px,96vw);max-width:none;background:#fff;box-shadow:-16px 0 40px rgba(15,23,42,.2)}
.sp-qc-v2 .qc2-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 20px;border-bottom:1px solid #e5e9f0;flex:0 0 auto}
.sp-qc-v2 .qc2-head-l{min-width:0;flex:1 1 auto}
.sp-qc-v2 .qc2-title{font-size:15px;font-weight:700;color:#1f2937;line-height:1.4}
.sp-qc-v2 .qc2-sub{margin-top:3px;font-size:12px;color:#64748b;line-height:1.5}
.sp-qc-v2 .sp-qc-close{width:28px;height:28px;flex:0 0 28px;border-radius:5px;background:#f2f4f7;color:#667085;font-size:16px;line-height:1}
.sp-qc-v2 .sp-qc-close:hover{background:#e7ebf1;color:#1f2937}
.sp-qc-v2 .qc2-body{flex:1 1 auto;overflow:auto;padding:20px 22px 28px;display:flex;flex-direction:column;gap:24px;background:#fff}
.sp-qc-v2 .qc2-sec{margin:0}
.sp-qc-v2 .qc2-hd{display:flex;align-items:center;gap:8px;margin-bottom:12px;font-size:13px;font-weight:600;color:#1f2937}
.sp-qc-v2 .qc2-hd:before{content:"";flex:0 0 3px;width:3px;height:13px;border-radius:2px;background:#2563eb}
.sp-qc-v2 .qc2-n{font-size:12.5px;font-weight:400;color:#64748b}
.sp-qc-v2 .qc2-desc{margin:0;padding:14px 16px;border-radius:8px;background:#f8fafc;font-size:13.5px;line-height:1.95;color:#334155;word-break:break-word}
.sp-qc-v2 .qc2-advice{background:#eff6ff;border:1px solid #dbeafe;color:#1e3a5f}
.sp-qc-v2 .qc2-act{display:flex;flex-direction:column}
.sp-qc-v2 .qc2-tip{font-size:12.5px;line-height:1.6;color:#64748b}
.sp-qc-v2 .qc2-foot{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid #e5e9f0}
.sp-qc-v2 .qc2-go{min-width:96px;height:36px;padding:0 20px;font-size:13.5px}
.sp-qc-v2 .qc2-tw{overflow-x:auto;border:1px solid #e5e9f0;border-radius:8px;background:#fff}
.sp-qc-v2 .qc2-table{width:100%;min-width:980px;border-collapse:collapse;table-layout:fixed;margin:0;font-size:13px;font-family:inherit}
.sp-qc-v2 .qc2-table th{height:38px;padding:0 12px;background:#f8fafc;color:#5b6673;font-weight:600;font-size:12.5px;text-align:left;white-space:nowrap;border-bottom:1px solid #e5e9f0}
.sp-qc-v2 .qc2-table td{padding:11px 12px;vertical-align:top;text-align:left;color:#334155;line-height:1.6;border-bottom:1px solid #eef2f7;white-space:normal;word-break:break-word;overflow-wrap:anywhere;background:transparent}
.sp-qc-v2 .qc2-table tbody tr:last-child td{border-bottom:0}
.sp-qc-v2 .qc2-eid{font-weight:600;color:#1e3a5f;white-space:nowrap}
.sp-qc-v2 .qc2-dash{color:#94a3b8}
.sp-qc-v2 .qc2-c-pid,.sp-qc-v2 .qc2-c-by{white-space:nowrap}
.sp-qc-v2 .qc2-c-at{font-variant-numeric:tabular-nums;white-space:nowrap}
.sp-qc-v2 .qc2-old{color:#b42335;text-decoration:line-through;text-decoration-thickness:1px}
.sp-qc-v2 .qc2-new{color:#2e7d32;font-weight:600;text-decoration:none}
.sp-qc-v2 .qc2-same{color:#475569}
.sp-qc-v2 .qc2-table .sp-qc-proc-res{white-space:nowrap}
.sp-qc-v2 .qc2-empty{padding:14px 16px;border-radius:8px;background:#f8fafc;color:#64748b;font-size:12.5px;line-height:1.7}
@media(max-width:760px){.sp-qc-v2 .qc2-body{padding:16px 14px 22px}.sp-qc-v2 .qc2-head{padding:12px 14px}}
`;
document.head.appendChild(spStyle);


/* ===================== 一、数据层：患者画像 Schema（四维） ===================== */
var SP_CITIES=['南昌市','景德镇市','萍乡市','九江市','新余市','鹰潭市','赣州市','吉安市','宜春市','抚州市','上饶市'];
var SP_SITES=['肺','乳腺','肝','胃','结直肠','宫颈','食管'];
var SP_STAGE_GROUPS=['I期','II期','III期','IV期'];
var SP_STAGE_COLORS={'I期':'#10b981','II期':'#2563eb','III期':'#f59e0b','IV期':'#ef4444'};
var SP_HOSP_CITY={'江西省肿瘤医院':'南昌市','南昌市第一医院':'南昌市','赣州市人民医院':'赣州市','九江市第一人民医院':'九江市','上饶市肿瘤医院':'上饶市','宜春市人民医院':'宜春市','吉安市中心医院':'吉安市','抚州市第一医院':'抚州市','景德镇市第一医院':'景德镇市','萍乡市人民医院':'萍乡市','新余市人民医院':'新余市','鹰潭市人民医院':'鹰潭市'};
/* 机构所在省：只登记字典里已有的机构，字典外的机构不按名称推断地区，记为「地区不详」。
   省内机构由 SP_HOSP_CITY 推出江西省；省外机构在这里逐家登记。 */
var SP_HOSP_PROVINCE={'浙江大学医学院附属第一医院':'浙江省'};
var SP_HOME_PROVINCE='江西省';
/* 机构名 → 所在省 / 地市；字典里没有这家机构时返回 null */
function spHospPlace(name){
  var n=spNormHospital(name),city=SP_HOSP_CITY[n]||'',province=SP_HOSP_PROVINCE[n]||(city?SP_HOME_PROVINCE:'');
  return province?{name:n,province:province,city:city}:null
}
/* 就诊医院下拉选项：直接由机构-地市映射派生，按地市顺序排列，不另行硬编码一份名单 */
var SP_HOSPITALS=(function(){
  var arr=[];
  SP_CITIES.forEach(function(c){Object.keys(SP_HOSP_CITY).forEach(function(h){if(SP_HOSP_CITY[h]===c&&arr.indexOf(h)<0)arr.push(h)})});
  Object.keys(SP_HOSP_CITY).forEach(function(h){if(arr.indexOf(h)<0)arr.push(h)});
  return arr;
})();

var tumorEvents=[
{id:'TE001',reportCardNo:'JX-2026-000318',patient:'陈建国',sex:'男',age:63,idNo:'360102196305121234',region:'南昌市东湖区',city:'南昌市',insurance:'职工医保',firstHosp:'东湖区董家窑街道社区卫生服务中心',firstDate:'2026-01-18',hospital:'南昌市第一医院',
 site:'肺',laterality:'右肺上叶',path:'腺癌',grade:'中分化',tNm:'cT2aN2M0',stage:'III期',stageDate:'2026-01-28',multiPrimary:true,tumorSeq:1,
 treatMode:['手术','化疗'],mdt:true,
 symptom:'偶有干咳',pain:'轻度疼痛',nutrition:'中度营养风险',physical:'ECOG 1',complication:'无严重并发症',ae:'I度骨髓抑制',rehab:'康复中',supportive:'营养支持',
 lastFu:'2026-08-25',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'高血压 8 年、2 型糖尿病 5 年',smoke:'吸烟 30 年，20 支/日（未戒）',drink:'偶饮酒',family:'父亲患肺癌',diagBasis:'胸部 CT 增强 + 经皮肺穿刺病理 + 免疫组化',diagDate:'2026-02-02',tConfirm:'2026-02-02',metastasis:'区域淋巴结转移',treatMode:['手术','化疗'],referral:true,curPhase:'辅助化疗中',phaseTimeline:'手术(2026-02-05)→辅助化疗中(第3/6周期)',tFirst:'2026-01-18',tTreat:'2026-02-05',admCount:5,admDays:26,marker:'EGFR 19del 阳性；TTF-1(+)；PD-L1 TPS 35%',recurrence:false,recist:'SD',screenType:"低剂量螺旋 CT 肺癌筛查",screenDate:"2025-11-20",screenResult:"右肺上叶结节 8mm",screenOrg:'东湖区董家窑街道社区卫生服务中心',screenAdvice:"建议年度复查 CT，必要时穿刺活检",treatments:[{"mode":"手术","date":"2026-02-05","end":"2026-02-12","plan":"右肺上叶切除术 + 系统性淋巴结清扫","note":"术后病理 pT2aN2M0"},{"mode":"化疗","start":"2026-03-01","end":"2026-06-20","plan":"培美曲塞 + 顺铂（辅助化疗 4 周期）","note":"末次给药 2026-06-20，第 3/6 周期随访中"}],markerDate:'2026-02-02',recistDate:'2026-08-20',ecogDate:'2026-08-20',metaProgress:'无',diseaseProgress:false},
/* 同一患者（陈建国）第二原发：异时性多原发，由「肿瘤特征」块内切换键切换查看 */
{id:'TE001B',reportCardNo:'JX-2026-000902',patient:'陈建国',sex:'男',age:64,idNo:'360102196305121234',region:'南昌市东湖区',city:'南昌市',insurance:'职工医保',firstHosp:'东湖区董家窑街道社区卫生服务中心',firstDate:'2026-09-10',hospital:'江西省肿瘤医院',
 site:'结直肠',laterality:'升结肠',path:'腺癌',grade:'中分化',tNm:'pT2N0M0',stage:'I期',stageDate:'2026-09-18',multiPrimary:true,tumorSeq:2,tumorPattern:'异时性',
 treatMode:['手术'],mdt:true,
 symptom:'便潜血阳性，偶有腹胀',pain:'无痛',nutrition:'轻度营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-10-20',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'高血压 8 年、2 型糖尿病 5 年、原发性肺癌（2026 年）',smoke:'吸烟 30 年，20 支/日（未戒）',drink:'偶饮酒',family:'父亲患肺癌、哥哥患结肠癌',diagBasis:'结肠镜 + 活检病理 + 术后病理',diagDate:'2026-09-15',tConfirm:'2026-09-15',metastasis:'无远处转移',referral:false,curPhase:'术后随访中',phaseTimeline:'肠镜发现(2026-09-10)→手术(2026-09-22)→术后随访中',tFirst:'2026-09-10',tTreat:'2026-09-22',admCount:2,admDays:11,marker:'MSI-H（dMMR）；RAS/BRAF 野生型；MLH1/PMS2 缺失',recurrence:false,recist:'CR',screenType:"结肠镜（肺癌随访期间机会性筛查）",screenDate:"2026-09-10",screenResult:"升结肠 3.0cm 隆起型占位",screenOrg:'江西省肿瘤医院',screenAdvice:"建议活检明确病理并手术切除",treatments:[{"mode":"手术","date":"2026-09-22","end":"2026-09-29","plan":"腹腔镜右半结肠切除术 + D3 淋巴结清扫","note":"术后病理 pT2N0M0，MSI-H"}],markerDate:'2026-09-15',recistDate:'2026-10-20',ecogDate:'2026-10-20',metaProgress:'无',diseaseProgress:false},
{id:'TE002',reportCardNo:'JX-2026-000356',patient:'刘雅琴',sex:'女',age:47,idNo:'360702197808152345',region:'赣州市章贡区',city:'赣州市',insurance:'职工医保',firstHosp:'章贡区南外街道社区卫生服务中心',firstDate:'2026-03-20',hospital:'江西省肿瘤医院',
 site:'乳腺',laterality:'左乳',path:'浸润性导管癌',grade:'II级',tNm:'cT2N1M0',stage:'II期',stageDate:'2026-03-27',multiPrimary:false,
 treatMode:['手术','化疗','内分泌'],mdt:true,
 symptom:'无',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-08-24',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'甲状腺功能减退 3 年',smoke:'不吸烟',drink:'不饮酒',family:'母亲患乳腺癌',diagBasis:'乳腺钼靶 + 彩超 + 空芯针穿刺病理 + 免疫组化',diagDate:'2026-03-27',tConfirm:'2026-03-27',metastasis:'同侧腋窝淋巴结转移',treatMode:['手术','化疗','内分泌'],referral:true,curPhase:'内分泌维持中',phaseTimeline:'手术(2026-04-08)→化疗完成(2026-08-24)→内分泌维持中',tFirst:'2026-03-20',tTreat:'2026-04-08',admCount:8,admDays:23,marker:'ER 80%(+)；PR 60%(+)；HER2 2+ FISH 阴性；Ki-67 15%；Luminal B 型',recurrence:false,recist:'CR',screenType:"两癌筛查（乳腺钼靶 + 超声）",screenDate:"2026-03-18",screenResult:"左乳结节伴簇状钙化，BI-RADS 5",screenOrg:'章贡区南外街道社区卫生服务中心',screenAdvice:"建议空芯针穿刺活检",treatments:[{"mode":"手术","date":"2026-04-08","end":"2026-04-15","plan":"左乳癌改良根治术 + 前哨淋巴结活检","note":"术后病理浸润性导管癌 II 级"},{"mode":"化疗","start":"2026-04-28","end":"2026-08-24","plan":"AC-T 方案（表柔比星+环磷酰胺序贯多西他赛）","note":"化疗已结束"},{"mode":"内分泌","start":"2026-08-24","end":"","plan":"他莫昔芬（内分泌维持）","note":"Luminal B 型，维持治疗中"}],markerDate:'2026-03-27',recistDate:'2026-08-24',ecogDate:'2026-08-24',metaProgress:'无',diseaseProgress:false},
{id:'TE003',reportCardNo:'JX-2026-000781',patient:'赵德顺',sex:'男',age:74,idNo:'360402195502283456',region:'九江市浔阳区',city:'九江市',insurance:'城乡居民',firstHosp:'浔阳区甘棠街道卫生院',firstDate:'2026-07-08',hospital:'九江市第一人民医院',
 site:'胃',laterality:'胃窦',path:'低分化腺癌',grade:'低分化',tNm:'cT4aN2M1',stage:'IV期',stageDate:'2026-07-10',multiPrimary:false,
 treatMode:['化疗'],mdt:true,
 symptom:'上腹隐痛',pain:'中度疼痛',nutrition:'高度营养风险',physical:'ECOG 2',complication:'不全肠梗阻',ae:'II度骨髓抑制',rehab:'支持治疗为主',supportive:'肠外营养+安宁疗护',
 lastFu:'2026-08-26',followStatus:'随访中',vitalStatus:'存活（带瘤）',deathCause:'',lostFollow:false,pastHistory:'慢性萎缩性胃炎 10 年、幽门螺杆菌感染史',smoke:'吸烟 45 年，15 支/日（未戒）',drink:'饮白酒 30 年',family:'无肿瘤家族史',diagBasis:'胃镜 + 活检病理 + 全腹 CT 增强分期',diagDate:'2026-07-10',tConfirm:'2026-07-10',metastasis:'腹膜转移',treatMode:['化疗'],referral:true,curPhase:'姑息治疗中',phaseTimeline:'MDT评估(2026-07-12)→姑息一线化疗中(第3/6周期)',tFirst:'2026-07-08',tTreat:'2026-07-12',admCount:4,admDays:31,marker:'HER2 阴性；MSI-H（dMMR）；PD-L1 CPS 10',recurrence:false,recist:'PD',screenType:"上消化道癌机会性筛查（胃镜）",screenDate:"2026-06-30",screenResult:"胃窦黏膜萎缩伴肠化",screenOrg:'浔阳区甘棠街道卫生院',screenAdvice:"建议胃镜下多点活检",treatments:[{"mode":"化疗","start":"2026-07-12","end":"","plan":"XELOX + 纳武利尤单抗（姑息一线）","note":"MSI-H/dMMR，第 3/6 周期中"}],markerDate:'2026-07-10',recistDate:'2026-08-26',ecogDate:'2026-08-26',metaProgress:'腹膜转移',diseaseProgress:true},
{id:'TE004',reportCardNo:'JX-2026-000342',patient:'王秀兰',sex:'女',age:54,idNo:'361100198006125871',region:'上饶市信州区',city:'上饶市',insurance:'职工医保',firstHosp:'信州区西市街道社区卫生服务中心',firstDate:'2026-02-15',hospital:'上饶市肿瘤医院',
 site:'肝',laterality:'右肝后叶',path:'肝细胞癌',grade:'中分化',tNm:'cT3N0M0',stage:'III期',stageDate:'2026-02-20',multiPrimary:false,
 treatMode:['手术','介入'],mdt:true,
 symptom:'无',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-07-20',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'乙型肝炎 20 年、肝硬化 5 年',smoke:'不吸烟',drink:'已戒酒 5 年',family:'哥哥患肝癌',diagBasis:'上腹部 MRI 增强（LI-RADS 5）+ 术后病理',diagDate:'2026-02-20',tConfirm:'2026-02-20',metastasis:'无远处转移',treatMode:['手术','介入'],referral:true,curPhase:'术后随访中',phaseTimeline:'手术(2026-03-02)→TACE介入(2026-06-15)→术后随访中',tFirst:'2026-02-15',tTreat:'2026-03-02',admCount:4,admDays:19,marker:'AFP 412.5；DCP 156；HBsAg 阳性；HBV-DNA 2.3×10⁴',recurrence:false,recist:'CR',screenType:"肝癌高危人群筛查（超声 + AFP）",screenDate:"2026-01-10",screenResult:"右肝后叶低回声结节，AFP 升高",screenOrg:'信州区西市街道社区卫生服务中心',screenAdvice:"建议增强 MRI 明确诊断",treatments:[{"mode":"手术","date":"2026-03-02","end":"2026-03-12","plan":"右肝后叶切除术","note":"术后病理肝细胞癌，MVI M1"},{"mode":"介入","start":"2026-06-15","end":"2026-06-18","plan":"TACE 经导管肝动脉化疗栓塞","note":"术后 CT 复查疗效 CR"}],markerDate:'2026-02-20',recistDate:'2026-07-18',ecogDate:'2026-07-18',metaProgress:'无',diseaseProgress:false},
{id:'TE005',reportCardNo:'JX-2026-000488',patient:'李志强',sex:'男',age:66,idNo:'361000196011152330',region:'宜春市袁州区',city:'宜春市',insurance:'职工医保',firstHosp:'袁州区化成街道社区卫生服务中心',firstDate:'2026-04-12',hospital:'宜春市人民医院',
 site:'肺',laterality:'左肺下叶',path:'鳞状细胞癌',grade:'中分化',tNm:'cT2bN2M0',stage:'III期',stageDate:'2026-04-18',multiPrimary:false,
 treatMode:['手术','放疗','化疗'],mdt:true,
 symptom:'偶有胸闷',pain:'轻度疼痛',nutrition:'无营养风险',physical:'ECOG 1',complication:'无严重并发症',ae:'II度放射性食管炎',rehab:'康复中',supportive:'营养支持',
 lastFu:'2026-08-30',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'慢性阻塞性肺疾病 6 年、肺结核史',smoke:'吸烟 40 年，20 支/日（已戒 2 年）',drink:'偶饮酒',family:'无肿瘤家族史',diagBasis:'胸部 CT 增强 + 支气管镜活检病理',diagDate:'2026-04-18',tConfirm:'2026-04-18',metastasis:'区域淋巴结转移',treatMode:['手术','放疗','化疗'],referral:true,curPhase:'同步放化疗中',phaseTimeline:'手术(2026-05-10)→同步放化疗中(第4/6周期)',tFirst:'2026-04-12',tTreat:'2026-05-10',admCount:6,admDays:28,marker:'PD-L1 TPS 60%；p40(+)；未见 EGFR/ALK 突变',recurrence:false,recist:'PR',screenType:"低剂量螺旋 CT 肺癌筛查",screenDate:"2026-03-25",screenResult:"左肺下叶占位 3.1cm",screenOrg:'袁州区化成街道社区卫生服务中心',screenAdvice:"建议支气管镜检查及病理确诊",treatments:[{"mode":"手术","date":"2026-05-10","end":"2026-05-18","plan":"左肺下叶切除术 + 淋巴结清扫","note":"术后病理鳞状细胞癌"},{"mode":"放疗","start":"2026-06-15","end":"","plan":"胸部调强放疗（IMRT）","note":"同步放化疗，第 4/6 周期"},{"mode":"化疗","start":"2026-06-15","end":"","plan":"依托泊苷 + 顺铂（同步）","note":"同步放化疗，第 4/6 周期"}],markerDate:'2026-04-18',recistDate:'2026-08-30',ecogDate:'2026-08-30',metaProgress:'无',diseaseProgress:false},
{id:'TE006',reportCardNo:'JX-2026-000563',patient:'周桂香',sex:'女',age:69,idNo:'360300196509120826',region:'景德镇市珠山区',city:'景德镇市',insurance:'城镇居民',firstHosp:'珠山区里村街道社区卫生服务中心',firstDate:'2026-05-06',hospital:'景德镇市第一医院',
 site:'宫颈',laterality:'宫颈',path:'鳞状细胞癌',grade:'中分化',tNm:'cT2bN1M0',stage:'II期',stageDate:'2026-05-11',multiPrimary:false,
 treatMode:['手术','放疗'],mdt:false,
 symptom:'偶有接触性出血',pain:'轻度疼痛',nutrition:'无营养风险',physical:'ECOG 1',complication:'无严重并发症',ae:'I度骨髓抑制',rehab:'康复中',supportive:'无',
 lastFu:'2026-08-25',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'子宫肌瘤手术史、高血压 5 年',smoke:'不吸烟',drink:'不饮酒',family:'无肿瘤家族史',diagBasis:'宫颈活检病理 + 盆腔 MRI 分期',diagDate:'2026-05-11',tConfirm:'2026-05-11',metastasis:'区域淋巴结转移',treatMode:['手术','放疗'],referral:true,curPhase:'根治性放疗中',phaseTimeline:'手术(2026-05-20)→根治性放疗中(第3/6周期)',tFirst:'2026-05-06',tTreat:'2026-05-20',admCount:5,admDays:24,marker:'p16 阳性；HPV 16 型阳性；PD-L1 CPS 5',recurrence:false,recist:'CR',screenType:"两癌筛查（TCT + HPV）",screenDate:"2026-05-06",screenResult:"TCT 示 HSIL",screenOrg:'珠山区里村街道社区卫生服务中心',screenAdvice:"HPV16 阳性，建议阴道镜活检",treatments:[{"mode":"手术","date":"2026-05-20","end":"2026-05-27","plan":"广泛性子宫切除术 + 盆腔淋巴结清扫","note":"术后病理宫颈鳞癌"},{"mode":"放疗","start":"2026-06-20","end":"","plan":"盆腔外照射 + 后装腔内放疗","note":"根治性放疗，第 3/6 周期"}],markerDate:'2026-05-11',recistDate:'2026-08-25',ecogDate:'2026-08-25',metaProgress:'无',diseaseProgress:false},
{id:'TE007',reportCardNo:'JX-2026-000712',patient:'吴建国',sex:'男',age:58,idNo:'360500198108203456',region:'萍乡市安源区',city:'萍乡市',insurance:'职工医保',firstHosp:'安源区后埠街道社区卫生服务中心',firstDate:'2026-06-20',hospital:'南昌市第一医院',
 site:'结直肠',laterality:'直肠',path:'腺癌',grade:'中分化',tNm:'cT3N1M0',stage:'III期',stageDate:'2026-06-25',multiPrimary:false,
 treatMode:['手术','化疗'],mdt:true,
 symptom:'无',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-09-05',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'胆囊结石 6 年',smoke:'吸烟 25 年，10 支/日（未戒）',drink:'饮啤酒 20 年',family:'无肿瘤家族史',diagBasis:'结肠镜 + 活检病理 + 全腹 CT 分期',diagDate:'2026-06-25',tConfirm:'2026-06-25',metastasis:'区域淋巴结转移',treatMode:['手术','化疗'],referral:true,curPhase:'辅助化疗中',phaseTimeline:'手术(2026-07-02)→辅助化疗中(第2/6周期)',tFirst:'2026-06-20',tTreat:'2026-07-02',admCount:3,admDays:16,marker:'RAS 野生型；MSI-L（pMMR）；CEA 8.6',recurrence:false,recist:'SD',screenType:"结直肠癌筛查（便潜血 + 结肠镜）",screenDate:"2026-06-10",screenResult:"便潜血阳性，结肠镜见距肛门 7cm 占位",screenOrg:'安源区后埠街道社区卫生服务中心',screenAdvice:"建议活检明确病理",treatments:[{"mode":"手术","date":"2026-07-02","end":"2026-07-11","plan":"腹腔镜直肠癌根治术（Dixon）","note":"术后病理直肠腺癌 T3"},{"mode":"化疗","start":"2026-08-01","end":"","plan":"XELOX 方案（辅助化疗）","note":"第 2/6 周期中"}],markerDate:'2026-06-25',recistDate:'2026-09-05',ecogDate:'2026-09-05',metaProgress:'无',diseaseProgress:false},
{id:'TE008',reportCardNo:'JX-2026-000836',patient:'胡爱莲',sex:'女',age:61,idNo:'360800198209165234',region:'抚州市临川区',city:'抚州市',insurance:'城镇居民',firstHosp:'临川区青云街道社区卫生服务中心',firstDate:'2026-07-25',hospital:'江西省肿瘤医院',
 site:'乳腺',laterality:'右乳',path:'浸润性导管癌',grade:'III级',tNm:'cT2N2M1',stage:'IV期',stageDate:'2026-07-28',multiPrimary:false,
 treatMode:['化疗','靶向'],mdt:true,
 symptom:'骨转移灶疼痛',pain:'重度疼痛',nutrition:'中度营养风险',physical:'ECOG 2',complication:'病理性骨折(肋骨)',ae:'II度骨髓抑制',rehab:'支持治疗为主',supportive:'镇痛治疗',
 lastFu:'2026-09-02',followStatus:'随访中',vitalStatus:'存活（带瘤）',deathCause:'',lostFollow:false,pastHistory:'2 型糖尿病 10 年、骨质疏松',smoke:'不吸烟',drink:'不饮酒',family:'姐姐患乳腺癌',diagBasis:'钼靶/彩超 + 穿刺病理 + PET-CT 分期',diagDate:'2026-07-28',tConfirm:'2026-07-28',metastasis:'骨转移/肝转移',treatMode:['化疗','靶向'],referral:true,curPhase:'一线治疗中',phaseTimeline:'MDT评估(2026-07-30)→化疗+靶向治疗中(第2/6周期)',tFirst:'2026-07-25',tTreat:'2026-07-30',admCount:4,admDays:22,marker:'HER2 阴性；ER 40%(+)；BRCA1 未突变；PD-L1 CPS 20',recurrence:false,recist:'PR',screenType:"两癌筛查（乳腺钼靶 + 超声）",screenDate:"2026-07-18",screenResult:"右乳肿块伴多发钙化，BI-RADS 5",screenOrg:'临川区青云街道社区卫生服务中心',screenAdvice:"建议空芯针穿刺活检及免疫组化",treatments:[{"mode":"化疗","start":"2026-07-30","end":"","plan":"多西他赛 + 卡铂（一线）","note":"第 2/6 周期，疗效评价 PR"},{"mode":"靶向","start":"2026-08-10","end":"","plan":"曲妥珠单抗 + 帕妥珠单抗（抗 HER2）","note":"LVEF 58%，基线正常"}],markerDate:'2026-07-28',recistDate:'2026-09-01',ecogDate:'2026-09-01',metaProgress:'骨转移/肝转移',diseaseProgress:true},
{id:'TE009',reportCardNo:'JX-2026-000874',patient:'欧阳明轩',sex:'男',age:52,idNo:'362400197403121243',region:'吉安市吉州区',city:'吉安市',insurance:'城镇居民',firstHosp:'吉州区古南镇卫生院',firstDate:'2026-08-01',hospital:'吉安市中心医院',
 site:'食管',laterality:'胸中段食管',path:'鳞状细胞癌',grade:'中分化',tNm:'cT3N1M0',stage:'III期',stageDate:'2026-08-05',multiPrimary:false,
 treatMode:['放疗','化疗'],mdt:true,
 symptom:'进食梗阻感',pain:'轻度疼痛',nutrition:'中度营养风险',physical:'ECOG 1',complication:'无严重并发症',ae:'II度放射性食管炎',rehab:'康复中',supportive:'营养支持',
 lastFu:'2026-09-08',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'长期饮酒史、反流性食管炎',smoke:'吸烟 30 年，20 支/日（未戒）',drink:'饮白酒 25 年',family:'父亲患食管癌',diagBasis:'胃镜 + 活检病理 + 胸腹 CT 分期',diagDate:'2026-08-05',tConfirm:'2026-08-05',metastasis:'区域淋巴结转移',treatMode:['放疗','化疗'],referral:true,curPhase:'根治性同步放化疗中',phaseTimeline:'确诊(2026-08-05)→根治性同步放化疗中(第3/6周期)',tFirst:'2026-08-01',tTreat:'2026-08-08',admCount:3,admDays:18,marker:'PD-L1 CPS 15；p53 过表达；HER2 阴性',recurrence:false,recist:'PR',screenType:"上消化道癌机会性筛查（钡餐 + 胃镜）",screenDate:"2026-07-25",screenResult:"食管中段充盈缺损 6cm",screenOrg:'吉州区古南镇卫生院',screenAdvice:"建议胃镜活检明确病理",treatments:[{"mode":"放疗","start":"2026-08-08","end":"","plan":"食管癌根治性放疗（IMRT）","note":"同步放化疗，第 3/6 周期"},{"mode":"化疗","start":"2026-08-08","end":"","plan":"紫杉醇 + 顺铂（同步）","note":"同步放化疗，第 3/6 周期"}],markerDate:'2026-08-05',recistDate:'2026-09-08',ecogDate:'2026-09-08',metaProgress:'无',diseaseProgress:false},
{id:'TE010',reportCardNo:'JX-2026-000621',patient:'邓三妹',sex:'女',age:63,idNo:'360800196306128475',region:'抚州市临川区',city:'抚州市',insurance:'城镇居民',firstHosp:'临川区青云街道社区卫生服务中心',firstDate:'2026-06-01',hospital:'抚州市第一医院',
 site:'宫颈',laterality:'宫颈',path:'鳞状细胞癌',grade:'中分化',tNm:'cT2bN1M0',stage:'II期',stageDate:'2026-06-05',multiPrimary:false,
 treatMode:['手术','化疗'],mdt:true,
 symptom:'无',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 1',complication:'无严重并发症',ae:'I度骨髓抑制',rehab:'康复良好',supportive:'无',
 lastFu:'2026-08-20',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'高血压 12 年',smoke:'不吸烟',drink:'不饮酒',family:'无肿瘤家族史',diagBasis:'宫颈活检病理 + 盆腔 MRI 分期',diagDate:'2026-06-05',tConfirm:'2026-06-05',metastasis:'区域淋巴结转移',treatMode:['手术','化疗'],referral:true,curPhase:'辅助化疗中',phaseTimeline:'手术(2026-06-12)→辅助化疗中(第2/6周期)',tFirst:'2026-06-01',tTreat:'2026-06-12',admCount:4,admDays:17,marker:'HPV 18 型阳性；p16 阳性；PD-L1 CPS 8',recurrence:false,recist:'CR',screenType:"两癌筛查（TCT + HPV）",screenDate:"2026-05-22",screenResult:"TCT 示 ASC-H",screenOrg:'临川区青云街道社区卫生服务中心',screenAdvice:"HPV18 阳性，建议阴道镜活检",treatments:[{"mode":"手术","date":"2026-06-12","end":"2026-06-20","plan":"广泛性子宫切除术 + 盆腔淋巴结清扫","note":"术后病理宫颈鳞癌"},{"mode":"化疗","start":"2026-07-10","end":"","plan":"顺铂 + 紫杉醇（辅助化疗）","note":"第 2/6 周期中"}],markerDate:'2026-06-05',recistDate:'2026-08-20',ecogDate:'2026-08-20',metaProgress:'无',diseaseProgress:false},
{id:'TE011',reportCardNo:'JX-2026-000589',patient:'赵梅英',sex:'女',age:59,idNo:'360200196602056578',region:'鹰潭市月湖区',city:'鹰潭市',insurance:'职工医保',firstHosp:'月湖区交通街道社区卫生服务中心',firstDate:'2026-05-18',hospital:'鹰潭市人民医院',
 site:'结直肠',laterality:'乙状结肠',path:'腺癌',grade:'中分化',tNm:'cT3N1M0',stage:'III期',stageDate:'2026-05-22',multiPrimary:false,
 treatMode:['手术','化疗'],mdt:false,
 symptom:'无',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-09-01',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'缺铁性贫血、结肠息肉切除史',smoke:'不吸烟',drink:'不饮酒',family:'母亲患结直肠癌',diagBasis:'结肠镜 + 活检病理 + 腹盆腔 CT 分期',diagDate:'2026-05-22',tConfirm:'2026-05-22',metastasis:'区域淋巴结转移',treatMode:['手术','化疗'],referral:true,curPhase:'术后随访中',phaseTimeline:'手术(2026-06-01)→辅助化疗完成(2026-08-28)→术后随访中',tFirst:'2026-05-18',tTreat:'2026-06-01',admCount:3,admDays:15,marker:'MSI-H（dMMR）；RAS/BRAF 野生型；CEA 6.2',recurrence:false,recist:'CR',screenType:"结直肠癌筛查（结肠镜）",screenDate:"2026-05-10",screenResult:"乙状结肠环周占位",screenOrg:'月湖区交通街道社区卫生服务中心',screenAdvice:"建议活检明确病理",treatments:[{"mode":"手术","date":"2026-06-01","end":"2026-06-10","plan":"腹腔镜乙状结肠癌根治术","note":"术后病理腺癌 T3"},{"mode":"化疗","start":"2026-06-28","end":"2026-08-28","plan":"XELOX 方案（辅助化疗 4 周期）","note":"辅助化疗已完成"}],markerDate:'2026-05-22',recistDate:'2026-09-01',ecogDate:'2026-09-01',metaProgress:'无',diseaseProgress:false},
{id:'TE012',reportCardNo:'JX-2026-000634',patient:'章含韵',sex:'女',age:45,idNo:'360502198301125628',region:'新余市渝水区',city:'新余市',insurance:'职工医保',firstHosp:'渝水区城北街道社区卫生服务中心',firstDate:'2026-06-08',hospital:'新余市人民医院',
 site:'乳腺',laterality:'左乳',path:'浸润性导管癌',grade:'II级',tNm:'cT1N0M0',stage:'I期',stageDate:'2026-06-12',multiPrimary:false,
 treatMode:['手术','放疗'],mdt:false,
 symptom:'无',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-06-21',followStatus:'失访',vitalStatus:'失访',deathCause:'',lostFollow:true,pastHistory:'无特殊既往史',smoke:'不吸烟',drink:'不饮酒',family:'无肿瘤家族史',diagBasis:'钼靶/彩超 + 穿刺病理 + 免疫组化',diagDate:'2026-06-12',tConfirm:'2026-06-12',metastasis:'无',treatMode:['手术'],referral:false,curPhase:'术后随访中',phaseTimeline:'手术(2026-06-20)→术后随访中',tFirst:'2026-06-08',tTreat:'2026-06-20',admCount:2,admDays:9,marker:'ER 90%(+)；PR 85%(+)；HER2 阴性；Ki-67 10%；Luminal A 型',recurrence:false,recist:'SD',screenType:"两癌筛查（乳腺超声）",screenDate:"2026-06-05",screenResult:"左乳结节 1.4cm，BI-RADS 5",screenOrg:'渝水区城北街道社区卫生服务中心',screenAdvice:"建议空芯针穿刺活检",treatments:[{"mode":"手术","date":"2026-06-20","end":"2026-06-26","plan":"左乳保乳手术 + 前哨淋巴结活检","note":"术后放疗计划因失访未执行"}],markerDate:'2026-06-12',recistDate:'2026-06-21',ecogDate:'2026-06-08',metaProgress:'无',diseaseProgress:false},
{id:'TE013',reportCardNo:'JX-2024-001127',patient:'陈爱国',sex:'男',age:78,idNo:'360103194805121237',region:'南昌市西湖区',city:'南昌市',insurance:'职工医保',firstHosp:'浙江大学医学院附属第一医院',provOut:true,firstDate:'2024-12-15',hospital:'南昌市第一医院',
 site:'肝',laterality:'右肝后叶',path:'肝细胞癌',grade:'中分化',tNm:'pT3N0M0',stage:'III期',stageDate:'2024-12-20',multiPrimary:false,
 treatMode:['手术'],mdt:false,
 symptom:'无',pain:'无痛',nutrition:'未填',physical:'ECOG 1',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-06-10',deathDate:'2026-06-10',followStatus:'死亡结案',vitalStatus:'死亡',deathCause:'肝功能衰竭',deathCauseType:'根本死因',deathTumorRel:'肿瘤相关',lostFollow:false,pastHistory:'乙型肝炎 30 年、肝硬化 10 年',smoke:'已戒烟 15 年',drink:'已戒酒 15 年',family:'弟弟患肝癌',diagBasis:'外院 MRI + 术后病理（外省手术）',diagDate:'2024-12-20',tConfirm:'2024-12-20',metastasis:'无远处转移',treatMode:['手术'],referral:true,curPhase:'术后随访中',phaseTimeline:'外省手术(2024-12-28)→回赣随访',tFirst:'2024-12-15',tTreat:'2024-12-28',admCount:6,admDays:38,marker:'AFP 268；HBsAg 阳性；术后病理 MVI M1',recurrence:false,recist:'PD',screenType:"肝癌高危人群筛查（超声 + AFP）",screenDate:"2024-11-28",screenResult:"右肝后叶占位 6.1cm",screenOrg:'西湖区桃源街道社区卫生服务中心',screenAdvice:"建议增强 MRI 明确诊断并评估手术",treatments:[{"mode":"手术","date":"2024-12-28","end":"2025-01-08","plan":"右肝后叶切除术（外省）","note":"术后病理肝细胞癌，MVI M0"}],markerDate:'2024-12-20',recistDate:'2026-05-20',ecogDate:'2026-06-10',metaProgress:'无',diseaseProgress:false},
/* ---- 补录示例：覆盖直接字段缺失（日期/文本/分类/多值）、派生字段缺失（不可补）---- */
/* TE014：筛查四项、医保、分级、TNM 均未记录；治疗仅手术 → 治疗方式为有限补录 */
{id:'TE014',reportCardNo:'JX-2026-001024',patient:'何志远',sex:'男',age:56,idNo:'360111197003181256',region:'南昌市青山湖区',city:'南昌市',insurance:'',firstHosp:'青山湖区塘山镇卫生院',firstDate:'2026-10-08',hospital:'南昌市第一医院',
 site:'肺',laterality:'右肺中叶',path:'腺癌',grade:'',tNm:'',stage:'III期',stageDate:'2026-10-15',multiPrimary:false,
 treatMode:['手术'],mdt:true,
 symptom:'偶有咳嗽',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 1',complication:'无严重并发症',ae:'无',rehab:'康复中',supportive:'无',
 lastFu:'2026-11-20',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'吸烟 20 年',smoke:'吸烟 20 年，10 支/日（未戒）',drink:'偶饮酒',family:'无肿瘤家族史',diagBasis:'胸部 CT + 穿刺病理',diagDate:'2026-10-12',tConfirm:'2026-10-12',metastasis:'区域淋巴结转移',curPhase:'术后辅助治疗评估中',phaseTimeline:'手术(2026-10-20)→术后随访中',tFirst:'2026-10-08',tTreat:'2026-10-20',admCount:2,admDays:12,
 screenType:"",screenDate:"",screenResult:"",screenOrg:'',screenAdvice:"",
 treatments:[{"mode":"手术","date":"2026-10-20","end":"2026-10-27","plan":"右肺中叶切除术 + 淋巴结清扫","note":"术后病理待补分子检测"}],markerDate:'2026-10-12',recistDate:'2026-11-20',ecogDate:'2026-11-20',metaProgress:'无',diseaseProgress:false},
/* TE015：死亡患者缺死亡原因、死因分类、肿瘤相关性；末次随访缺失（日期字段可补）*/
{id:'TE015',reportCardNo:'JX-2026-000947',patient:'孙丽华',sex:'女',age:67,idNo:'360702195903224568',region:'赣州市章贡区',city:'赣州市',insurance:'城乡居民',firstHosp:'章贡区沙石镇卫生院',firstDate:'2026-05-12',hospital:'赣州市人民医院',
 site:'胃',laterality:'胃体',path:'腺癌',grade:'中分化',tNm:'cT3N1M1',stage:'IV期',stageDate:'2026-05-18',multiPrimary:false,
 treatMode:['化疗'],mdt:true,
 symptom:'上腹隐痛、消瘦',pain:'中度疼痛',nutrition:'高度营养风险',physical:'ECOG 2',complication:'无严重并发症',ae:'II度骨髓抑制',rehab:'支持治疗',supportive:'营养支持',
 lastFu:'',deathDate:'2026-10-18',followStatus:'死亡结案',vitalStatus:'死亡',deathCause:'',deathCauseType:'',deathTumorRel:'',lostFollow:false,pastHistory:'慢性胃炎 15 年',smoke:'不吸烟',drink:'不饮酒',family:'无肿瘤家族史',diagBasis:'胃镜 + 活检病理 + 全腹 CT',diagDate:'2026-05-18',tConfirm:'2026-05-18',metastasis:'肝转移',curPhase:'末线治疗',phaseTimeline:'化疗(2026-05-25)→死亡(2026-10-18)',tFirst:'2026-05-12',tTreat:'2026-05-25',admCount:6,admDays:33,
 screenType:"上消化道癌机会性筛查（胃镜）",screenDate:"2026-05-06",screenResult:"胃体溃疡型占位",screenOrg:'章贡区沙石镇卫生院',screenAdvice:"建议活检明确病理",
 treatments:[{"mode":"化疗","start":"2026-05-25","end":"2026-09-20","plan":"SOX 方案（一线）","note":"末次化疗 2026-09-20"}],markerDate:'2026-05-18',recistDate:'2026-09-25',ecogDate:'2026-09-25',metaProgress:'肝转移',diseaseProgress:true},
/* TE016：无治疗记录、无随访、医院信息缺失 → 首次治疗/生存状态/随访状态/治疗机构等派生字段不可补；治疗方式需先补明细 */
{id:'TE016',reportCardNo:'JX-2026-001106',patient:'郭建平',sex:'男',age:61,idNo:'361002196502093214',region:'抚州市临川区',city:'抚州市',insurance:'职工医保',firstHosp:'',firstDate:'2026-09-22',hospital:'',
 site:'胰腺',laterality:'胰体尾',path:'腺癌',grade:'低分化',tNm:'',stage:'',stageDate:'',multiPrimary:false,
 treatMode:[],mdt:false,
 symptom:'上腹不适、体重下降',pain:'轻度疼痛',nutrition:'中度营养风险',physical:'ECOG 1',complication:'无',ae:'无',rehab:'待评估',supportive:'无',
 pastHistory:'糖尿病 8 年',smoke:'吸烟 30 年',drink:'偶饮酒',family:'父亲患胃癌',diagBasis:'',diagDate:'2026-10-06',tConfirm:'2026-10-06',metastasis:'',curPhase:'待多学科评估',phaseTimeline:'',admCount:1,admDays:4,
 screenType:"",screenDate:"",screenResult:"",screenOrg:'',screenAdvice:"",
 markerDate:'2026-10-06',recistDate:'',ecogDate:'',metaProgress:'',diseaseProgress:false},
/* TE017：15 位老身份证无法推算年龄 → 年龄缺失（数值，不可补）；户籍与分级缺失（文本，可补）*/
{id:'TE017',reportCardNo:'JX-2026-000988',patient:'罗春梅',sex:'女',age:null,idNo:'360102580312246',region:'',city:'南昌市',insurance:'职工医保',firstHosp:'东湖区百花洲街道社区卫生服务中心',firstDate:'2026-08-18',hospital:'江西省肿瘤医院',
 site:'乳腺',laterality:'右乳',path:'浸润性导管癌',grade:'',tNm:'cT2N0M0',stage:'II期',stageDate:'2026-08-25',multiPrimary:false,
 treatMode:['手术'],mdt:true,
 symptom:'右乳无痛性肿块',pain:'无痛',nutrition:'无营养风险',physical:'ECOG 0',complication:'无严重并发症',ae:'无',rehab:'康复良好',supportive:'无',
 lastFu:'2026-11-12',followStatus:'随访中',vitalStatus:'存活',deathCause:'',lostFollow:false,pastHistory:'无特殊',smoke:'不吸烟',drink:'不饮酒',family:'母亲患乳腺癌',diagBasis:'钼靶 + 穿刺病理',diagDate:'2026-08-25',tConfirm:'2026-08-25',metastasis:'无',curPhase:'内分泌治疗中',phaseTimeline:'手术(2026-09-03)→内分泌治疗中',tFirst:'2026-08-18',tTreat:'2026-09-03',admCount:3,admDays:14,
 screenType:"两癌筛查（乳腺超声）",screenDate:"2026-08-10",screenResult:"右乳结节 BI-RADS 5",screenOrg:'东湖区百花洲街道社区卫生服务中心',screenAdvice:"建议穿刺活检",
 treatments:[{"mode":"手术","date":"2026-09-03","end":"2026-09-10","plan":"右乳保乳手术 + 前哨淋巴结活检","note":"术后病理待免疫组化"}],markerDate:'2026-08-25',recistDate:'2026-11-12',ecogDate:'2026-11-12',metaProgress:'无',diseaseProgress:false}
];

/* 检查检验记录（按患者ID）。检查=所见+结论；检验=明细指标（↑↓+ 异常标红） */
var SP_EXAMS={
TE001:[
 {d:'2026-01-19',k:'检查',n:'胸部DR',org:'东湖区董家窑街道社区卫生服务中心',r:'右上肺结节样影，建议CT进一步明确',rid:'EX-CX20260119',dept:'全科医学科',dr:'社区全科医生',recog:'1',tech:'张海燕',review:'王军',purpose:'筛查发现右上肺结节，明确病变性质',body:'右肺上野',method:'数字X线摄影（正侧位）',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,
  j:'两肺纹理增粗，右上肺野近锁骨下区见约3.2cm×2.7cm结节样密度增高影，边界欠清；心影大致正常，肋膈角锐利。',
  y:'右上肺结节影，性质待定，建议胸部增强CT检查。'},
 {d:'2026-01-28',k:'检查',n:'胸部CT增强',org:'南昌市第一医院',r:'右上肺占位考虑恶性；右肺门及纵隔淋巴结转移',rid:'EX-20260128',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',review:'王军',purpose:'明确结节性质及纵隔淋巴结分期',body:'右肺',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'右上叶后段见约3.4cm×2.8cm不规则软组织密度影，分叶伴毛刺，不均匀强化；右肺门及4R、7组淋巴结增大，短径最大1.6cm；胸膜未见种植结节，双侧肾上腺及骨质未见异常。',
  y:'右上肺占位，考虑周围型肺癌；右肺门及纵隔淋巴结转移（cN2）；未见明确远处转移。'},
 {d:'2026-02-02',k:'检验',n:'CT引导经皮肺穿刺·病理',org:'南昌市第一医院',r:'浸润性腺癌（中分化），EGFR 19del阳性',rid:'IN-20260202',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',sno:'JY20260202',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'大体：穿刺组织4条，长0.8~1.5cm。镜下：腺癌组织，中分化。',
  y:'（右上肺穿刺）浸润性腺癌，中分化。免疫组化：TTF-1(+)，NapsinA(+)，CK7(+)，Ki-67(约20%+)。基因检测：EGFR 19外显子缺失突变阳性。'},
 {d:'2026-02-03',k:'检验',n:'肿瘤标志物（肺癌组合）',org:'南昌市第一医院',r:'CEA 18.6↑，CYFRA21-1 9.3↑',rid:'IN-20260203',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',sno:'JY20260203',review:'王军',remark:'结果无危急值',abn:true,
  items:[['CEA','18.6','ng/mL','0~5.0','↑'],['CYFRA21-1','9.3','ng/mL','0~3.3','↑'],['NSE','14.1','ng/mL','0~16.3',''],['SCC','1.0','ng/mL','0~1.5',''],['ProGRP','48','pg/mL','0~65','']],
  y:'CEA、CYFRA21-1显著升高，与肺占位性质相符，已留作疗效监测基线。'},
 {d:'2026-06-18',k:'检查',n:'头颅MRI增强+全身骨显像',org:'南昌市第一医院',r:'未见脑转移及骨转移征象（M0）',rid:'EX-20260618',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',review:'王军',purpose:'分期检查，排除脑及骨转移',body:'颅脑,全身骨骼',method:'MRI增强+99mTc-MDP全身骨显像',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:false,hot:true,
  j:'双侧大脑、小脑及脑干未见异常强化灶；静注99mTc-MDP 3小时后全身骨显像未见异常放射性浓聚或稀疏区。',
  y:'未见脑及骨转移征象，完善分期：cT2aN2M0（III期）。'},
 {d:'2026-08-20',k:'检验',n:'血常规+生化（化疗第3周期前）',org:'南昌市第一医院',r:'WBC 3.2↓，PLT 98↓，ALT 56↑，Ⅰ度骨髓抑制',rid:'IN-20260820',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',sno:'JY20260820',review:'王军',remark:'结果无危急值',abn:true,
  items:[['白细胞','3.2','×10⁹/L','3.5~9.5','↓'],['中性粒细胞绝对值','1.6','×10⁹/L','1.8~6.3','↓'],['血红蛋白','118','g/L','130~175','↓'],['血小板','98','×10⁹/L','125~350','↓'],['丙氨酸氨基转移酶','56','U/L','9~50','↑'],['肌酐','68','μmol/L','57~97','']],
  y:'Ⅰ度骨髓抑制伴轻度肝功能损害，予保肝升白治疗后按期进入第3周期辅助化疗。'}],
 TE001B:[
  {d:'2026-09-10',k:'检查',n:'肠镜+活检',org:'东湖区董家窑街道社区卫生服务中心',r:'升结肠隆起型占位 3.0cm；病理：中分化腺癌',rid:'EX-CX20260910',dept:'全科医学科',dr:'社区全科医生',recog:'1',tech:'张海燕',review:'王军',purpose:'肺癌随访期间便潜血阳性，明确病变性质',body:'升结肠',method:'结肠镜检查并活检',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
   j:'进镜至回盲部，升结肠见约3.0cm×2.6cm隆起型占位，表面不平、质脆易出血，肠腔无明显狭窄；活检6块；余结肠未见第二病灶。',
   y:'升结肠占位，活检：中分化腺癌。'},
  {d:'2026-09-15',k:'检验',n:'病理会诊+免疫组化',org:'江西省肿瘤医院',r:'腺癌（中分化）；MLH1/PMS2 缺失，MSI-H',rid:'IN-20260915',dept:'胃肠外科',dr:'黄丽萍',recog:'1',tech:'张海燕',sno:'JY20260915',review:'王军',remark:'结果无危急值',abn:true,hot:true,
   j:'镜下：腺癌组织，中分化，腺体排列紊乱。免疫组化：MLH1(-)，PMS2(-)，MSH2(+)，MSH6(+)，CDX-2(+)。',
   y:'（升结肠）中分化腺癌，MSI-H（dMMR）。结合既往原发性肺癌，符合多原发肿瘤（异时性）。'},
  {d:'2026-09-18',k:'检查',n:'胸腹盆CT增强（分期）',org:'江西省肿瘤医院',r:'升结肠壁增厚，未见远处转移；右肺术后改变',rid:'EX-20260918',dept:'胃肠外科',dr:'黄丽萍',recog:'1',tech:'张海燕',review:'王军',purpose:'结肠癌术前分期，排除远处转移',body:'升结肠,肝,肺',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:false,hot:true,
   j:'升结肠壁局限性增厚约2.8cm，浆膜面光整；系膜区未见明确肿大淋巴结；肝、双肺未见转移灶，右肺术区未见复发征象。',
   y:'升结肠癌 cT2N0M0（I期），未见远处转移；右肺术后改变，无复发证据。'},
  {d:'2026-10-20',k:'检验',n:'血常规+肿瘤标志物（术后复查）',org:'江西省肿瘤医院',r:'血象正常，CEA 3.1、CA19-9 15.2 均在参考范围',rid:'IN-20261020',dept:'胃肠外科',dr:'黄丽萍',recog:'1',tech:'张海燕',sno:'JY20261020',review:'王军',remark:'结果无危急值',abn:false,
   items:[['白细胞','5.2','×10⁹/L','3.5~9.5',''],['血红蛋白','132','g/L','130~175',''],['CEA','3.1','ng/mL','0~5.0',''],['CA19-9','15.2','U/mL','0~27.0','']],
   y:'术后恢复良好，血象与肿瘤标志物正常，按 I 期结肠癌随访计划管理。'}],
TE002:[
 {d:'2026-03-20',k:'检查',n:'乳腺钼靶（双侧）',org:'章贡区南外街道社区卫生服务中心',r:'左乳结节伴簇状钙化，BI-RADS 5',rid:'EX-CX20260320',dept:'全科医学科',dr:'社区全科医生',recog:'1',tech:'张海燕',review:'王军',purpose:'两癌筛查发现左乳结节，明确性质',body:'双侧乳腺',method:'全数字化乳腺X线摄影',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,
  j:'左乳外上象限见约2.5cm×2.0cm高密度结节影，边缘毛刺，伴簇状细小钙化；双乳背景腺体c型。',
  y:'左乳外上象限占位伴簇状钙化，BI-RADS 5，建议穿刺活检。'},
 {d:'2026-03-25',k:'检查',n:'乳腺及腋窝淋巴结彩超',org:'江西省肿瘤医院',r:'左乳实性占位；左腋窝异常淋巴结，考虑转移',rid:'EX-20260325',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',review:'王军',purpose:'评估占位性质及腋窝淋巴结状态',body:'左乳,左腋窝',method:'彩色多普勒超声',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'左乳外上象限低回声结节2.6cm×1.9cm，形态不规则、边界毛刺、纵横比>1，CDFI血流2级；左腋窝见4枚皮质增厚淋巴结，最大短径1.4cm。',
  y:'左乳占位 BI-RADS 5；左腋窝淋巴结异常，考虑转移（cN1）。'},
 {d:'2026-03-27',k:'检验',n:'左乳肿块空芯针穿刺·病理',org:'江西省肿瘤医院',r:'浸润性导管癌（II级），Luminal B型（HER2阴性）',rid:'IN-20260327',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',sno:'JY20260327',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'大体：穿刺组织6条。镜下：浸润性导管癌，II级。',
  y:'（左乳）浸润性导管癌，II级。ER(约80%+)，PR(约60%+)，HER2(2+，FISH阴性)，Ki-67(约15%+)。分子分型：Luminal B型（HER2阴性）。'},
 {d:'2026-08-22',k:'检验',n:'血常规+肿瘤标志物（化疗结束后）',org:'江西省肿瘤医院',r:'血象恢复，CA15-3、CEA均在参考范围内',rid:'IN-20260822',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',sno:'JY20260822',review:'王军',remark:'结果无危急值',abn:false,
  items:[['白细胞','4.3','×10⁹/L','3.5~9.5',''],['中性粒细胞绝对值','2.4','×10⁹/L','1.8~6.3',''],['CA15-3','18.6','U/mL','0~25.0',''],['CEA','3.2','ng/mL','0~5.0','']],
  y:'化疗结束后血象恢复，肿瘤标志物正常，进入内分泌维持治疗阶段。'}],
TE003:[
 {d:'2026-07-09',k:'检查',n:'胃镜+活检',org:'九江市第一人民医院',r:'胃窦溃疡浸润型占位；病理：低分化腺癌',rid:'EX-20260709',dept:'消化内科',dr:'郑海涛',recog:'1',tech:'张海燕',review:'王军',purpose:'上腹隐痛伴纳差，明确胃部病变病理',body:'胃窦',method:'内镜下活检',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'胃窦见约4.5cm×3.8cm不规则溃疡型病变，覆白苔，边缘堤样隆起，质脆易出血，幽门变形、腔隙狭窄，活检6块。',
  y:'胃窦占位（溃疡浸润型），活检：低分化腺癌。'},
 {d:'2026-07-10',k:'检查',n:'全腹CT增强（分期）',org:'九江市第一人民医院',r:'胃窦壁增厚；腹膜多发结节伴少量腹水，考虑腹膜转移',rid:'EX-20260710',dept:'消化内科',dr:'郑海涛',recog:'1',tech:'张海燕',review:'王军',purpose:'胃癌术前分期评估',body:'上腹部,盆腔',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'胃窦壁不均匀增厚最厚约2.1cm，浆膜面模糊；大网膜及腹膜见多发结节样增厚，最大1.2cm；盆腔少量积液；肝脾未见占位，腹膜后未见明显肿大淋巴结。',
  y:'胃窦癌伴腹膜多发转移、少量腹水，分期cT4aN2M1（IV期）。'},
 {d:'2026-07-11',k:'检验',n:'肿瘤标志物组合',org:'九江市第一人民医院',r:'CEA 46.2↑，CA19-9 385.6↑',rid:'IN-20260711',dept:'消化内科',dr:'郑海涛',recog:'1',tech:'张海燕',sno:'JY20260711',review:'王军',remark:'结果无危急值',abn:true,
  items:[['CEA','46.2','ng/mL','0~5.0','↑'],['CA19-9','385.6','U/mL','0~27.0','↑'],['CA72-4','41.2','U/mL','0~6.9','↑'],['AFP','3.8','ng/mL','0~7.0','']],
  y:'CEA、CA19-9显著升高，作为姑息化疗疗效监测基线。'},
 {d:'2026-08-24',k:'检验',n:'血常规+生化（姑息化疗第3周期前）',org:'九江市第一人民医院',r:'Hb 92↓，Alb 31.2↓，中度贫血伴低蛋白血症',rid:'IN-20260824',dept:'消化内科',dr:'郑海涛',recog:'1',tech:'张海燕',sno:'JY20260824',review:'王军',remark:'结果无危急值',abn:true,
  items:[['血红蛋白','92','g/L','130~175','↓'],['白蛋白','31.2','g/L','40.0~55.0','↓'],['前白蛋白','128','mg/L','200~430','↓'],['钾','3.6','mmol/L','3.5~5.3',''],['肌酐','64','μmol/L','57~97','']],
  y:'肿瘤消耗合并不全肠梗阻摄入不足，中度贫血、低蛋白血症，NRS2002评分4分，加强肠外营养支持。'}],
TE004:[
 {d:'2026-02-18',k:'检查',n:'上腹部MRI增强（肝胆特异对比剂）',org:'上饶市肿瘤医院',r:'右肝后叶占位5.2cm，快进快出，考虑肝细胞癌',rid:'EX-20260218',dept:'肝胆外科',dr:'方国安',recog:'1',tech:'张海燕',review:'王军',purpose:'肝占位定性及可切除性评估',body:'肝右叶',method:'MRI动态增强',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'肝右叶后段(S6/7)见约5.2cm×4.6cm类圆形异常信号，T1WI稍低、T2WI稍高，动脉期明显不均匀强化，门脉期廓清，DWI受限；余肝信号不均提示肝纤维化；未见子灶及门脉癌栓。',
  y:'右肝后叶占位符合肝细胞癌（LI-RADS 5）；肝硬化背景；未见肝内子灶及血管侵犯。'},
 {d:'2026-02-19',k:'检验',n:'肿瘤标志物+乙肝病毒学+肝功能',org:'上饶市肿瘤医院',r:'AFP 412.5↑↑，HBV-DNA 2.3×10⁴↑，Alb 34.0↓',rid:'IN-20260219',dept:'肝胆外科',dr:'方国安',recog:'1',tech:'张海燕',sno:'JY20260219',review:'王军',remark:'结果无危急值',abn:true,
  items:[['甲胎蛋白(AFP)','412.5','ng/mL','0~7.0','↑'],['异常凝血酶原(DCP)','156','ng/mL','0~40','↑'],['乙肝表面抗原(HBsAg)','阳性','','阴性','+'],['HBV-DNA','2.3×10⁴','IU/mL','低于检测下限','↑'],['白蛋白','34.0','g/L','40.0~55.0','↓'],['总胆红素','18.6','μmol/L','3.4~17.1','↑']],
  y:'AFP、DCP显著升高支持肝癌诊断；HBV复制活跃，已加用恩替卡韦抗病毒；肝功能Child-Pugh A级(6分)。'},
 {d:'2026-03-06',k:'检验',n:'肝部分切除术后·病理',org:'上饶市肿瘤医院',r:'肝细胞癌（中分化），MVI M1，切缘阴性',rid:'IN-20260306',dept:'肝胆外科',dr:'方国安',recog:'1',tech:'张海燕',sno:'JY20260306',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'大体：距肝切缘1.0cm见6.0cm×5.2cm灰红色肿物，质脆。镜下：中分化肝细胞癌，梁索状结构。',
  y:'（右肝）肝细胞癌，中分化，伴微血管侵犯（MVI M1，低危组），切缘阴性，背景肝硬化。术后分期pT3N0M0（III期）。'},
 {d:'2026-07-18',k:'检查',n:'TACE术后CT增强复查',org:'上饶市肿瘤医院',r:'碘油沉积密实，未见活性强化灶，疗效CR',rid:'EX-20260718',dept:'肝胆外科',dr:'方国安',recog:'1',tech:'张海燕',review:'王军',purpose:'TACE术后疗效评估',body:'肝右叶',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:false,hot:true,
  j:'原S6/7瘤灶区碘油沉积密实，动脉期及门脉期未见异常强化残留灶；余肝脏未见新发占位；无新增腹水。',
  y:'TACE后改变，瘤灶坏死完全（mRECIST CR），继续定期随访。'},
 {d:'2026-07-20',k:'检验',n:'AFP复查',org:'上饶市肿瘤医院',r:'AFP 6.8，降至正常',rid:'IN-20260720',dept:'肝胆外科',dr:'方国安',recog:'1',tech:'张海燕',sno:'JY20260720',review:'王军',remark:'结果无危急值',abn:false,
  items:[['甲胎蛋白(AFP)','6.8','ng/mL','0~7.0',''],['异常凝血酶原(DCP)','38','ng/mL','0~40','']],
  y:'术后联合TACE治疗后AFP降至参考范围内，生化指标有效。'}],
TE005:[
 {d:'2026-04-14',k:'检查',n:'胸部CT增强',org:'宜春市人民医院',r:'左肺下叶占位3.1cm；左肺门淋巴结增大',rid:'EX-20260414',dept:'胸外科',dr:'甘伟民',recog:'1',tech:'张海燕',review:'王军',purpose:'明确结节性质及纵隔淋巴结分期',body:'右肺',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'左肺下叶背段见约3.1cm×2.6cm类圆形实性占位，边界模糊，中度不均匀强化；左肺门见1.5cm肿大淋巴结，4R组淋巴结增大。',
  y:'左肺下叶占位考虑恶性，伴肺门及纵隔淋巴结转移（cT2bN2M0）。'},
 {d:'2026-04-17',k:'检查',n:'支气管镜+活检',org:'宜春市人民医院',r:'左下叶支气管新生物；病理：鳞状细胞癌',rid:'EX-20260417',dept:'胸外科',dr:'甘伟民',recog:'1',tech:'张海燕',review:'王军',purpose:'获取病理确诊',body:'左肺下叶支气管',method:'支气管镜下活检',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'镜下：左下叶支气管开口见息肉样新生物，表面坏死渗出，管腔狭窄，活检6块。',
  y:'左下叶支气管恶性肿瘤，活检：中分化鳞状细胞癌（p40+，CK5/6+）。'},
 {d:'2026-05-08',k:'检验',n:'术前组合（血象+凝血+标志物）',org:'宜春市人民医院',r:'SCC 6.8↑，CYFRA21-1 8.2↑；血象凝血正常',rid:'IN-20260508',dept:'胸外科',dr:'甘伟民',recog:'1',tech:'张海燕',sno:'JY20260508',review:'王军',remark:'结果无危急值',abn:true,
  items:[['SCC','6.8','ng/mL','0~1.5','↑'],['CYFRA21-1','8.2','ng/mL','0~3.3','↑'],['白细胞','5.8','×10⁹/L','3.5~9.5',''],['血小板','210','×10⁹/L','125~350',''],['凝血四项','未见异常','','','']],
  y:'鳞癌相关标志物升高；术前血象、凝血正常，符合手术条件，2026-05-10行左下叶袖式切除。'},
 {d:'2026-08-28',k:'检验',n:'血常规（同步放化疗第4周期前）',org:'宜春市人民医院',r:'WBC 2.9↓，Hb 108↓，Ⅱ度骨髓抑制',rid:'IN-20260828',dept:'胸外科',dr:'甘伟民',recog:'1',tech:'张海燕',sno:'JY20260828',review:'王军',remark:'结果无危急值',abn:true,
  items:[['白细胞','2.9','×10⁹/L','3.5~9.5','↓'],['中性粒细胞绝对值','1.4','×10⁹/L','1.8~6.3','↓'],['血红蛋白','108','g/L','130~175','↓'],['血小板','112','×10⁹/L','125~350','↓'],['前白蛋白','186','mg/L','200~430','↓']],
  y:'放化疗相关Ⅱ度骨髓抑制，合并Ⅱ度放射性食管炎进食减少，暂停本周期，G-CSF及营养支持后复评。'}],
TE006:[
 {d:'2026-05-06',k:'检验',n:'宫颈癌筛查（TCT+HPV）',org:'珠山区里村街道社区卫生服务中心',r:'TCT示HSIL；HPV16阳性；SCC 9.6↑',rid:'IN-CX20260506',dept:'全科医学科',dr:'社区全科医生',recog:'1',tech:'张海燕',sno:'JY20260506',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  items:[['液基细胞学(TCT)','HSIL（高度鳞状上皮内病变）','','NILM','+'],['高危型HPV','HPV16阳性','','阴性','+'],['SCC','9.6','ng/mL','0~1.5','↑']],
  y:'细胞学HSIL伴HPV16感染、SCC升高，转诊阴道镜下定位活检。'},
 {d:'2026-05-09',k:'检验',n:'阴道镜下宫颈活检·病理',org:'景德镇市第一医院',r:'宫颈鳞状细胞癌（中-低分化）',rid:'IN-20260509',dept:'妇科',dr:'饶慧敏',recog:'1',tech:'张海燕',sno:'JY20260509',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'阴道镜下3、6、9、12点转化区醋酸白试验阳性、碘试验不着色，4点取组织。镜下：鳞状细胞癌，中-低分化。',
  y:'（宫颈）鳞状细胞癌，中-低分化；浸润深度约8mm，未见脉管侵犯。'},
 {d:'2026-05-11',k:'检查',n:'盆腔MRI增强',org:'景德镇市第一医院',r:'宫颈肿物3.6cm累及阴道上1/3；盆腔淋巴结可疑转移',rid:'EX-20260511',dept:'妇科',dr:'饶慧敏',recog:'1',tech:'张海燕',review:'王军',purpose:'宫颈癌分期评估',body:'宫颈,盆腔',method:'MRI动态增强',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'宫颈管内见约3.6cm×3.0cm T2WI稍高信号肿物，向下累及阴道上1/3，未达下1/3，宫旁脂肪间隙清晰；盆腔见2枚短径1.1cm淋巴结。',
  y:'宫颈癌，分期cT2bN1M0（II期）。'},
 {d:'2026-08-25',k:'检验',n:'血常规（放疗中期）',org:'景德镇市第一医院',r:'WBC 3.4↓，Ⅰ度骨髓抑制',rid:'IN-20260825',dept:'妇科',dr:'饶慧敏',recog:'1',tech:'张海燕',sno:'JY20260825',review:'王军',remark:'结果无危急值',abn:true,
  items:[['白细胞','3.4','×10⁹/L','3.5~9.5','↓'],['中性粒细胞绝对值','1.8','×10⁹/L','1.8~6.3',''],['血小板','132','×10⁹/L','125~350',''],['血红蛋白','112','g/L','115~150','↓']],
  y:'放疗期间Ⅰ度骨髓抑制，予升白对症治疗，按计划完成根治性外照射。'}],
TE007:[
 {d:'2026-06-22',k:'检查',n:'结肠镜+活检',org:'南昌市第一医院',r:'距肛门7cm溃疡型占位；病理：直肠腺癌（中分化）',rid:'EX-20260622',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',review:'王军',purpose:'便血伴排便习惯改变，明确病理',body:'直肠',method:'内镜下活检',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'进镜8~10cm于直肠中上段见环腔生长溃疡型占位，表面污秽苔，质脆易出血，肠腔狭窄；活检8块；余结肠未见第二病灶。',
  y:'直肠中上段占位，活检：中分化腺癌。'},
 {d:'2026-06-24',k:'检查',n:'直肠高分辨MRI',org:'南昌市第一医院',r:'肿瘤突破固有肌层（T3），MRF阴性；可疑系膜淋巴结2枚',rid:'EX-20260624',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',review:'王军',purpose:'直肠癌局部分期及环周切缘评估',body:'直肠',method:'高分辨MRI',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'直肠中上段壁不规则增厚并强化，最厚1.6cm，侵及浆膜下脂肪层（T3b）；直肠系膜筋膜(MRF)及脏层腹膜未受累；系膜内2枚形态不规则淋巴结（最大0.9cm）。',
  y:'直肠中分化腺癌 cT3N1M0（III期）；MRF(-)，经MDT讨论直接手术+术后辅助化疗。'},
 {d:'2026-06-25',k:'检验',n:'肿瘤标志物组合',org:'南昌市第一医院',r:'CEA 12.3↑，CA19-9 28.6↑',rid:'IN-20260625',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',sno:'JY20260625',review:'王军',remark:'结果无危急值',abn:true,
  items:[['CEA','12.3','ng/mL','0~5.0','↑'],['CA19-9','28.6','U/mL','0~27.0','↑'],['白细胞','5.4','×10⁹/L','3.5~9.5','']],
  y:'CEA明显升高，留作术后辅助化疗疗效监测基线。'},
 {d:'2026-09-03',k:'检验',n:'血常规+肝肾功能（辅助化疗第2周期前）',org:'南昌市第一医院',r:'血象及肝肾功能正常，按期化疗',rid:'IN-20260903',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',sno:'JY20260903',review:'王军',remark:'结果无危急值',abn:false,
  items:[['白细胞','4.1','×10⁹/L','3.5~9.5',''],['中性粒细胞绝对值','2.6','×10⁹/L','1.8~6.3',''],['血小板','186','×10⁹/L','125~350',''],['丙氨酸氨基转移酶','22','U/L','9~50','']],
  y:'第2周期XELOX方案辅助化疗前评估合格，按期治疗中。'}],
TE008:[
 {d:'2026-07-25',k:'检查',n:'乳腺钼靶（双侧）',org:'临川区青云街道社区卫生服务中心',r:'右乳肿块伴多发钙化，BI-RADS 5',rid:'EX-CX20260725',dept:'全科医学科',dr:'社区全科医生',recog:'1',tech:'张海燕',review:'王军',purpose:'两癌筛查发现左乳结节，明确性质',body:'双侧乳腺',method:'全数字化乳腺X线摄影',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,
  j:'右乳外上象限致密结节约3.0cm×2.4cm，边缘毛刺，伴多发簇状钙化；左乳未见明确病变。',
  y:'右乳占位 BI-RADS 5，建议穿刺活检。'},
 {d:'2026-07-28',k:'检验',n:'右乳肿块空芯针穿刺·病理',org:'江西省肿瘤医院',r:'浸润性导管癌（III级），HER2 3+（HER2过表达型）',rid:'IN-20260728',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',sno:'JY20260728',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'大体：穿刺组织5条，部分灰白质硬。镜下：浸润性导管癌，III级，核分裂活跃。',
  y:'（右乳）浸润性导管癌，III级。ER(约10%+)，PR(-)，HER2(3+)，Ki-67(约45%+)。分子分型：HER2过表达型。'},
 {d:'2026-07-28',k:'检查',n:'全身骨显像（ECT）',org:'江西省肿瘤医院',r:'右4-6肋、T12、L3骨转移；肝S7转移灶2.1cm',rid:'EX-20260728',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',review:'王军',purpose:'骨转移评估',body:'全身骨骼,上腹部',method:'99mTc-MDP全身骨显像',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'ECT：右侧第4~6肋骨、T12及L3椎体见异常放射性浓聚。CT：肝S7见约2.1cm×1.8cm低密度灶，动脉期边缘轻度强化，延迟期近等密度，考虑转移；双肺未见明确结节。',
  y:'乳腺癌伴多发骨转移、肝转移，分期cT2N2M1（IV期）。'},
 {d:'2026-08-10',k:'检查',n:'心脏彩超（曲妥珠单抗基线）',org:'江西省肿瘤医院',r:'LVEF 58%，心功能正常',rid:'EX-20260810',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',review:'王军',purpose:'抗HER2治疗前心功能基线评估',body:'心脏',method:'经胸超声心动图',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:false,hot:true,
  j:'各房室腔不大，二尖瓣轻度反流，LVEF 58%。',
  y:'基线心功能正常（LVEF≥50%），可启动抗HER2靶向治疗，每3个月复查心功能。'},
 {d:'2026-09-01',k:'检查',n:'胸腹盆CT（疗效再评价）',org:'江西省肿瘤医院',r:'原发灶及肝转移灶缩小，疗效评价PR',rid:'EX-20260901',dept:'乳腺外科',dr:'黄丽萍',recog:'1',tech:'张海燕',review:'王军',purpose:'靶向治疗疗效评价',body:'右乳,肝,盆腔',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:false,hot:true,
  j:'右乳原发灶2.2cm×1.6cm（缩小约30%），肝S7病灶1.3cm（缩小约40%）；未见新发转移；骨转移灶范围无扩大。',
  y:'一线化疗+抗HER2靶向2周期，疗效评价部分缓解（PR），维持原方案。'}],
TE009:[
 {d:'2026-08-02',k:'检查',n:'上消化道钡餐',org:'吉安市中心医院',r:'食管中段狭窄伴6cm充盈缺损，考虑恶性',rid:'EX-20260802',dept:'胸外科',dr:'欧阳锋',recog:'1',tech:'张海燕',review:'王军',purpose:'吞咽梗阻病因评估',body:'食管胸中段',method:'气钡双重造影',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,
  j:'胸中段食管局限性狭窄，管壁僵硬，见约6cm不规则充盈缺损，黏膜破坏中断，近端食管轻度扩张。',
  y:'胸中段食管占位性病变伴狭窄，考虑食管癌。'},
 {d:'2026-08-05',k:'检查',n:'胃镜+活检',org:'吉安市中心医院',r:'胸中段食管缩窄型新生物；病理：鳞状细胞癌',rid:'EX-20260805',dept:'胸外科',dr:'欧阳锋',recog:'1',tech:'张海燕',review:'王军',purpose:'上腹隐痛伴纳差，明确胃部病变病理',body:'胃窦',method:'内镜下活检',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'距门齿26~32cm见环周生长缩窄型新生物，表面溃烂覆白苔，管腔狭窄，镜身勉强通过；活检8块。',
  y:'胸中段食管鳞状细胞癌，中分化。'},
 {d:'2026-08-07',k:'检查',n:'胸部CT增强（分期）',org:'吉安市中心医院',r:'食管中段壁增厚1.8cm；隆突下淋巴结转移；无远处转移',rid:'EX-20260807',dept:'胸外科',dr:'欧阳锋',recog:'1',tech:'张海燕',review:'王军',purpose:'食管癌分期评估',body:'食管,纵隔',method:'平扫+增强扫描',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'食管胸中段壁不均匀增厚最厚约1.8cm，与气管膜部脂肪间隙变窄但未见明确侵犯；隆突下及下段食管旁2枚短径1.3cm淋巴结；肝、肺、骨未见转移征象。',
  y:'食管中段癌 cT3N1M0（III期），无手术指征，MDT建议根治性同步放化疗。'},
 {d:'2026-09-06',k:'检验',n:'血常规+生化（同步放化疗第3周期）',org:'吉安市中心医院',r:'WBC 3.5↓，前白蛋白118↓，Ⅰ度骨髓抑制伴中度营养风险',rid:'IN-20260906',dept:'胸外科',dr:'欧阳锋',recog:'1',tech:'张海燕',sno:'JY20260906',review:'王军',remark:'结果无危急值',abn:true,
  items:[['白细胞','3.5','×10⁹/L','3.5~9.5',''],['中性粒细胞绝对值','1.8','×10⁹/L','1.8~6.3',''],['前白蛋白','118','mg/L','200~430','↓'],['白蛋白','34.8','g/L','40.0~55.0','↓']],
  y:'Ⅱ度放射性食管炎伴经口摄入下降，中度营养风险，留置鼻饲管行肠内营养，同步放化疗继续。'}],
TE010:[
 {d:'2026-06-01',k:'检验',n:'宫颈癌筛查（TCT+HPV）',org:'临川区青云街道社区卫生服务中心',r:'TCT示ASC-H；HPV18阳性；SCC 7.4↑',rid:'IN-CX20260601',dept:'全科医学科',dr:'社区全科医生',recog:'1',tech:'张海燕',sno:'JY20260601',review:'王军',remark:'结果无危急值',abn:true,
  items:[['液基细胞学(TCT)','ASC-H（不除外高度病变）','','NILM','+'],['高危型HPV','HPV18阳性','','阴性','+'],['SCC','7.4','ng/mL','0~1.5','↑']],
  y:'细胞学异常伴HPV18感染、SCC升高，转诊阴道镜下活检。'},
 {d:'2026-06-04',k:'检验',n:'阴道镜下宫颈活检·病理',org:'抚州市第一医院',r:'宫颈鳞状细胞癌（中分化）',rid:'IN-20260604',dept:'妇科',dr:'雷秀英',recog:'1',tech:'张海燕',sno:'JY20260604',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'醋酸白及碘试验不着色区取3点组织。镜下：中分化鳞状细胞癌。',
  y:'（宫颈）中分化鳞状细胞癌，浸润深度约9mm。'},
 {d:'2026-06-05',k:'检查',n:'盆腔MRI增强',org:'抚州市第一医院',r:'宫颈肿物3.8cm累及阴道上1/3；闭孔淋巴结增大',rid:'EX-20260605',dept:'妇科',dr:'雷秀英',recog:'1',tech:'张海燕',review:'王军',purpose:'宫颈癌分期评估',body:'宫颈,盆腔',method:'MRI动态增强',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'宫颈见约3.8cm×3.2cm混杂信号肿物，累及阴道上1/3，右侧闭孔见短径1.2cm淋巴结，宫旁脂肪间隙清楚。',
  y:'宫颈癌 cT2bN1M0（II期）。'},
 {d:'2026-08-15',k:'检验',n:'血常规（辅助化疗第2周期前）',org:'抚州市第一医院',r:'WBC 3.5↓，Ⅰ度骨髓抑制',rid:'IN-20260815',dept:'妇科',dr:'雷秀英',recog:'1',tech:'张海燕',sno:'JY20260815',review:'王军',remark:'结果无危急值',abn:true,
  items:[['白细胞','3.5','×10⁹/L','3.5~9.5',''],['中性粒细胞绝对值','1.8','×10⁹/L','1.8~6.3',''],['血小板','128','×10⁹/L','125~350','']],
  y:'轻度骨髓抑制，利可君口服对症处理后按期完成第2周期辅助化疗。'}],
TE011:[
 {d:'2026-05-19',k:'检查',n:'结肠镜+活检',org:'鹰潭市人民医院',r:'乙状结肠环周占位；病理：腺癌（中分化）',rid:'EX-20260519',dept:'胃肠外科',dr:'桂建平',recog:'1',tech:'张海燕',review:'王军',purpose:'便血伴排便习惯改变，明确病理',body:'直肠',method:'内镜下活检',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'距肛门25~32cm乙状结肠见环腔生长隆缩型病变，表面溃疡，肠腔狭窄；活检7块；余结直肠未见异常。',
  y:'乙状结肠癌（中分化腺癌）。'},
 {d:'2026-05-21',k:'检查',n:'胸腹盆CT增强（分期）',org:'鹰潭市人民医院',r:'乙状结肠壁增厚（T3）伴肠旁淋巴结；肝肺骨无转移',rid:'EX-20260521',dept:'胃肠外科',dr:'桂建平',recog:'1',tech:'张海燕',review:'王军',purpose:'明确病变性质及范围',body:'检查部位',method:'平扫',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'乙状结肠壁不规则增厚最厚约1.5cm，浆膜面模糊，肠旁脂肪内3枚小淋巴结；肝、双肺、骨骼未见转移征象。',
  y:'乙状结肠癌 cT3N1M0（III期）。'},
 {d:'2026-08-28',k:'检验',n:'辅助化疗结束复查组合',org:'鹰潭市人民医院',r:'CEA 3.2正常，血象肝肾功能正常',rid:'IN-20260828',dept:'胃肠外科',dr:'桂建平',recog:'1',tech:'张海燕',sno:'JY20260828',review:'王军',remark:'结果无危急值',abn:false,
  items:[['CEA','3.2','ng/mL','0~5.0',''],['CA19-9','12.4','U/mL','0~27.0',''],['白细胞','5.2','×10⁹/L','3.5~9.5',''],['血小板','204','×10⁹/L','125~350','']],
  y:'完成全部周期辅助化疗，标志物及血象正常，转入术后随访阶段。'}],
TE012:[
 {d:'2026-06-08',k:'检查',n:'乳腺彩超',org:'渝水区城北街道社区卫生服务中心',r:'左乳结节1.4cm，BI-RADS 5',rid:'EX-CX20260608',dept:'门诊',dr:'社区全科医生',recog:'1',tech:'张海燕',review:'王军',purpose:'明确病变性质及范围',body:'检查部位',method:'平扫',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,
  j:'左乳外上象限低回声结节1.4cm×1.0cm，形态不规则、边界毛刺，后方回声轻度衰减，血流2级。',
  y:'左乳结节 BI-RADS 5，建议穿刺活检。'},
 {d:'2026-06-12',k:'检验',n:'左乳结节穿刺·病理',org:'新余市人民医院',r:'浸润性导管癌（II级），Luminal A样',rid:'IN-20260612',dept:'乳腺外科',dr:'章明华',recog:'1',tech:'张海燕',sno:'JY20260612',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'大体：穿刺组织4条。镜下：浸润性导管癌，II级。',
  y:'（左乳）浸润性导管癌，II级。ER(约90%+)，PR(约70%+)，HER2(1-)，Ki-67(约10%+)。'},
 {d:'2026-06-18',k:'检验',n:'术前血常规+凝血',org:'新余市人民医院',r:'术前评估未见异常',rid:'IN-20260618',dept:'乳腺外科',dr:'章明华',recog:'1',tech:'张海燕',sno:'JY20260618',review:'王军',remark:'结果无危急值',abn:false,
  items:[['白细胞','5.6','×10⁹/L','3.5~9.5',''],['血红蛋白','124','g/L','115~150',''],['血小板','226','×10⁹/L','125~350',''],['凝血四项','未见异常','','','']],
  y:'术前评估合格，2026-06-20行保乳手术+前哨淋巴结活检。术后计划复查未见记录。'}],
TE013:[
 {d:'2024-12-18',k:'检查',n:'肝脏MRI增强',org:'浙江大学医学院附属第一医院',r:'右肝后叶占位6.1cm，快进快出，考虑肝细胞癌',rid:'EX-20241218',dept:'肝胆胰外科',dr:'徐正宇',recog:'1',tech:'张海燕',review:'王军',purpose:'肝占位定性及分期',body:'肝右叶',method:'MRI动态增强',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,hot:true,
  j:'肝右叶后段(S7)见约6.1cm×5.6cm肿物，动脉期明显强化、门脉期廓清伴假包膜强化；肝硬化背景、脾大；未见肝内播散及血管侵犯征象。',
  y:'右肝占位符合肝细胞癌（BCLC A期）；肝硬化、脾大。'},
 {d:'2025-01-06',k:'检验',n:'外省术后病理（转档）',org:'浙江大学医学院附属第一医院',r:'肝细胞癌（中分化），MVI M0，切缘阴性',rid:'IN-20250106',dept:'肝胆胰外科',dr:'徐正宇',recog:'1',tech:'张海燕',sno:'JY20250106',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  j:'大体：右肝叶切除标本，肿物6.3cm。镜下：中分化肝细胞癌。',
  y:'（右肝）肝细胞癌，中分化，MVI M0，切缘1.2cm阴性；背景小结节型肝硬化。'},
 {d:'2026-05-28',k:'检验',n:'肝功能+肿瘤标志物（回赣随访）',org:'南昌市第一医院',r:'TBil 86.4↑，Alb 26.0↓，INR 1.6↑，肝功能失代偿',rid:'IN-20260528',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',sno:'JY20260528',review:'王军',remark:'结果无危急值',abn:true,hot:true,
  items:[['总胆红素','86.4','μmol/L','3.4~17.1','↑'],['直接胆红素','42.1','μmol/L','0~6.8','↑'],['白蛋白','26.0','g/L','40.0~55.0','↓'],['INR','1.6','','0.8~1.2','↑'],['甲胎蛋白(AFP)','58.2','ng/mL','0~7.0','↑'],['血红蛋白','98','g/L','130~175','↓']],
  y:'未见肿瘤复发证据，但肝硬化基础致肝功能进行性恶化，Child-Pugh C级，反复腹水及消化道出血，对症保肝治疗。'},
 {d:'2026-06-05',k:'检查',n:'腹部彩超',org:'南昌市第一医院',r:'肝硬化失代偿：中量腹水、脾大、门脉高压',rid:'EX-20260605',dept:'肿瘤科',dr:'刘志远',recog:'1',tech:'张海燕',review:'王军',purpose:'肝硬化及腹水评估',body:'肝,脾,腹腔',method:'彩色多普勒超声',rmk:'影像资料按省影像云规范上传，报告经审核签发',abn:true,
  j:'肝脏表面不光滑，回声增粗不均，未见明确占位；腹腔中量液性暗区；脾厚5.8cm，门静脉主干内径1.7cm。',
  y:'肝硬化失代偿期、脾大、门静脉高压、中量腹水。（2026-06-10 患者死于肝功能衰竭）'}]
};
/* 演示数据的治疗执行机构。明确补在每条治疗记录上，不从转诊记录或报告机构推断。 */
var SP_DEMO_TREATMENT_ORGS={
 TE001:['南昌市第一医院','南昌市第一医院'],TE001B:['江西省肿瘤医院'],
 TE002:['江西省肿瘤医院','赣州市人民医院','赣州市人民医院'],TE003:['九江市第一人民医院'],
 TE004:['上饶市肿瘤医院','江西省肿瘤医院'],TE005:['宜春市人民医院','江西省肿瘤医院','江西省肿瘤医院'],
 TE006:['景德镇市第一医院','江西省肿瘤医院'],TE007:['南昌市第一医院','萍乡市人民医院'],
 TE008:['江西省肿瘤医院','江西省肿瘤医院'],TE009:['吉安市中心医院','吉安市中心医院'],
 TE010:['抚州市第一医院','江西省肿瘤医院'],TE011:['鹰潭市人民医院','鹰潭市人民医院'],
 TE012:['新余市人民医院'],TE013:['浙江大学医学院附属第一医院'],
 TE014:['南昌市第一医院'],TE015:['赣州市人民医院'],TE016:[],TE017:['江西省肿瘤医院']
};
tumorEvents.forEach(function(e){
 (e.treatments||[]).forEach(function(t,i){
  var orgs=SP_DEMO_TREATMENT_ORGS[e.id]||[];
  t.hospital=orgs[i]||e.hospital||e.firstHosp||'';
  t.recordId=e.id+'-TX-'+(i+1);t.source='治疗执行记录（示例）';
  /* 示例数据补疗程/方案实例 ID：非手术汇总记录即一个疗程实例，供时间线按疗程分组；手术仍按执行事件分组。 */
  if(t.mode&&t.mode!=='手术'&&!t.courseInstanceId)t.courseInstanceId=t.recordId;
 });
});
/* 分次执行记录展示 A→B→A；与疗程起止记录分别保留，按实际执行日排序。 */
tumorEvents[0].treatmentVisits=[
 {recordId:'TE001-EXEC-2',courseInstanceId:'TE001-TX-2',date:'2026-04-01',hospital:'江西省肿瘤医院',mode:'化疗',plan:'辅助化疗第2次执行',source:'治疗执行记录（示例）'},
 {recordId:'TE001-EXEC-3',courseInstanceId:'TE001-TX-2',date:'2026-05-04',hospital:'南昌市第一医院',mode:'化疗',plan:'辅助化疗第3次执行',source:'治疗执行记录（示例）'},
 {recordId:'TE001-EXEC-4',courseInstanceId:'TE001-TX-2',date:'2026-06-20',hospital:'南昌市第一医院',mode:'化疗',plan:'辅助化疗第4次执行',source:'治疗执行记录（示例）'}
];
/* 费用分析由 SPCost 提供，演示与真实接入状态明确区分。 */

/* ===================== 二、工具与聚合引擎 ===================== */
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function badge(text,cls){return '<span class="badge '+(cls||'badge-neutral')+'">'+esc(text)+'</span>'}
function spToday(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function spDate(v){
  var s=String(v||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
  var n=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?s:null;
}
function spKnown(v){return v!==null&&v!==undefined&&String(v).trim()!==''&&!/^(未填|不详|未知|未记录|unknown)$/i.test(String(v).trim())}
function spBool(v){
  if(v===true||v===1||v==='1'||v==='是'||v==='有'||v==='true')return true;
  if(v===false||v===0||v==='0'||v==='否'||v==='无'||v==='false')return false;
  return null;
}
function spCutoff(){
  return spToday();
}
function spDiagnosisDate(e){return spDate(e.diagDate)||spDate(e.tConfirm)}
var _spAnonymousKeys=new WeakMap(),_spAnonymousIndex=0;
function spAnonymousKey(e){
  if(!_spAnonymousKeys.has(e))_spAnonymousKeys.set(e,'anonymous:'+ ++_spAnonymousIndex);
  return _spAnonymousKeys.get(e);
}
function spPatientKey(e){
  return String([e.empi,e.patientId,e.idNo].find(spKnown)||('record:'+(spKnown(e.id)?e.id:spAnonymousKey(e))));
}
function spTumorKey(e){return spPatientKey(e)+'|'+String([e.tumorId,e.id].find(spKnown)||spAnonymousKey(e))}
/* 报告卡编号：一个瘤例对应一张登记报告卡（同一患者多原发按瘤例分别编号），
   列表首列用它做跳转详情的主键；数据侧未登记时显示「—」，不臆造编号 */
function spReportCardNo(e){return e&&spKnown(e.reportCardNo)?String(e.reportCardNo).trim():'—'}

/* ==================== 就诊机构（患者层面合并 + 悬浮展开全部） ====================
   一个患者可能在多家医院登记/就诊（多原发在不同医院确诊、外省术后转回、转诊链），
   列表只显示「主机构 + 等 N 家」，鼠标悬浮时用浮层列出全部机构。
   口径：只统计医院（名称含「医院」），社区卫生服务中心/卫生院等基层首诊机构不混进来，
   避免几乎每个患者都变成「等 2 家」而失去信息量。 */
function spIsHospitalOrg(name){
  var s=String(name==null?'':name).trim();
  return !!s&&/医院/.test(s)&&!/卫生院|社区卫生服务中心|社区卫生服务站|疾病预防控制|疾控/.test(s);
}
/* 机构名归一：去掉结尾的省份括注（「浙江大学医学院附属第一医院（浙江省）」→「…第一医院」），
   否则同一家医院在首诊机构与转诊记录里写法不同，会被当成两家 */
function spNormHospital(name){
  return String(name==null?'':name).trim().replace(/[（(](?:[^（）()]*省|北京市|天津市|上海市|重庆市)[）)]\s*$/,'');
}
/* 患者全部就诊医院：当前瘤例的报告机构排第一，再按瘤例/转诊顺序补齐 */
function spPatientHospitals(e){
  var out=[],add=function(h){
    var s=spNormHospital(h);
    if(!spIsHospitalOrg(s)||out.indexOf(s)>=0)return;
    out.push(s);
  };
  add(e&&spRecordValue(e,'hospital',['hospitalDate']));
  spPatientTumors(e).forEach(function(t){
    add(spRecordValue(t,'hospital',['hospitalDate']));add(spRecordValue(t,'firstHosp',['firstDate']));
    spTreatmentEntries(t).forEach(function(r){add(r.hospital)});
  });
  return out;
}
/* 单元格/键值共用：单家直接显示；多家显示「主机构 + 等 N 家」并挂悬浮浮层 */
function spHospSpan(e){
  var list=spPatientHospitals(e);
  if(!list.length)return '—';
  if(list.length===1)return esc(list[0]);
  return '<span class="sp-hosp" data-sp-hosp="'+esc(list.join('|'))+'" onmouseenter="window._spHospTipShow(this)" onmouseleave="window._spHospTipHide()">'+
    esc(list[0])+'<em class="sp-hosp-more">等'+list.length+'家</em></span>';
}
var _spHospTipEl=null;
function spHospTipEl(){
  if(!_spHospTipEl){
    _spHospTipEl=document.createElement('div');
    _spHospTipEl.className='sp-hosp-tip';
    document.body.appendChild(_spHospTipEl);
  }
  return _spHospTipEl;
}
window._spHospTipShow=function(el){
  var list=String(el.getAttribute('data-sp-hosp')||'').split('|').filter(Boolean);
  if(!list.length)return;
  var tip=spHospTipEl();
  tip.innerHTML='<div class="sp-hosp-tip-t">就诊机构 · 共 '+list.length+' 家</div>'+
    '<ol>'+list.map(function(h){return '<li>'+esc(h)+'</li>'}).join('')+'</ol>';
  tip.style.display='block';
  var r=el.getBoundingClientRect(),tw=tip.offsetWidth,th=tip.offsetHeight;
  var left=Math.max(8,Math.min(r.left,window.innerWidth-tw-12));
  /* 默认挂在元素下方（不遮挡表头），下方放不下再翻到上方 */
  var top=r.bottom+8;
  if(top+th>window.innerHeight-8)top=Math.max(8,r.top-th-8);
  tip.style.left=left+'px';tip.style.top=top+'px';
};
window._spHospTipHide=function(){if(_spHospTipEl)_spHospTipEl.style.display='none'};
function spUpdatedDate(e){return spDate(String(e.updatedAt||'').slice(0,10))}
function spRecordValue(e,key,dateFields){
  var fields=(dateFields||[]).concat(['updatedAt']),dated=fields.find(function(f){return spKnown(e[f])});
  var d=dated?(dated==='updatedAt'?spUpdatedDate(e):spDate(e[dated])):null;
  if(dated&&(!d||d>spCutoff()))return null;
  if(!dated&&spCutoff()<spToday())return null;
  return e[key];
}
function spUnique(list,key){
  var by=new Map();
  (list||[]).forEach(function(e){
    var k=key(e),prev=by.get(k);
    var date=Date.parse(spUpdatedDate(e)?e.updatedAt:spDate(e.lastFu)||spDiagnosisDate(e)||'')||0;
    var old=prev&&(Date.parse(spUpdatedDate(prev)?prev.updatedAt:spDate(prev.lastFu)||spDiagnosisDate(prev)||'')||0);
    if(!prev||date>=old)by.set(k,e);
  });
  return Array.from(by.values());
}
function spPersons(list){return spUnique(list,spPatientKey)}
function spStage(e){
  var v=spRecordValue(e,'stage',['stageDate']);
  if(v===null)return '不详';
  if(spBool(e.stageApplicable)===false||v==='不适用')return '不适用';
  var s=String(v||'').trim().replace(/Ⅳ/g,'IV').replace(/Ⅲ/g,'III').replace(/Ⅱ/g,'II').replace(/Ⅰ/g,'I');
  var m=/^(IV|III|II|I)(?:[ABCabc123]*)期?$/.exec(s);
  return m?m[1]+'期':'不详';
}
function spEarly(e){return spStage(e)==='I期'||spStage(e)==='II期'}
function spLate(e){return spStage(e)==='IV期'}
function spGeoClass(e){
  var hc=SP_HOSP_CITY[spRecordValue(e,'hospital',['hospitalDate'])];
  if(!spKnown(e.city)||!hc)return '不详';
  return hc===e.city?'市域内':'跨市';
}
function spOutCity(e){return spGeoClass(e)==='跨市'}
function spVital(e){
  var cut=spCutoff(),fu=spDate(e.lastFu),death=spDate(e.deathDate),diag=spDiagnosisDate(e);
  if((death&&diag&&death<diag)||(fu&&diag&&fu<diag))return '不详';
  if(death&&death<=cut)return '死亡';
  if((death&&death>cut)||(fu&&fu>cut)||!fu)return '不详';
  var v=String(e.vitalStatus||'').trim();
  if(v==='死亡')return '不详';
  if(v==='存活'||v==='存活（带瘤）')return v;
  return '不详';
}
function spLost(e){
  var d=spDate(e.lostConfirmedDate);
  if(d&&d>spCutoff())return null;
  if(spDate(e.lastFu)&&e.lastFu>spCutoff())return null;
  var b=spBool(spRecordValue(e,'lostFollow',['lostConfirmedDate','lostStatusDate']));
  if(b!==null)return b;
  var status=spRecordValue(e,'followStatus',['lostConfirmedDate','followStatusDate']);
  if(status==='失访')return true;
  if(status==='随访中'||status==='死亡结案')return false;
  return null;
}
function spBirthDate(e){
  var d=spDate(e.birthDate);
  if(d)return d;
  var s=String(e.idNo||'');
  return s.length===18?spDate(s.slice(6,10)+'-'+s.slice(10,12)+'-'+s.slice(12,14)):null;
}
function spAge(e){
  var birth=spBirthDate(e),at=spDiagnosisDate(e);
  if(birth&&at){
    if(birth>at)return null;
    var n=Number(at.slice(0,4))-Number(birth.slice(0,4))-(at.slice(5)<birth.slice(5)?1:0);
    return n>=0&&n<=120?n:null;
  }
  return null;
}
/* ECOG 体能评分：取当前瘤例最近一次评估（physical，如「ECOG 1」，评估日期 ecogDate）；未记录不推断 */
function spEcog(e){
  var v=spRecordValue(e,'physical',['ecogDate']);
  if(!spKnown(v))return null;
  var m=/^\s*ECOG\s*([0-5])\s*分?\s*$/i.exec(String(v));
  return m?m[1]+' 分':null;
}
function spMedian(values){
  var a=values.filter(function(v){return typeof v==='number'&&Number.isFinite(v)}).sort(function(x,y){return x-y}),n=a.length;
  return n?(n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2):null;
}
function spPercentile(values,p){
  var a=values.slice().sort(function(x,y){return x-y});
  if(!a.length)return null;
  var i=(a.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);
  return a[lo]+(a[hi]-a[lo])*(i-lo);
}
function spTreatmentEntries(e){
  var diagnosis=spDiagnosisDate(e),death=spDate(e.deathDate),cut=spCutoff();
  return (Array.isArray(e.treatments)?e.treatments:[]).concat(Array.isArray(e.treatmentVisits)?e.treatmentVisits:[]).filter(function(t){
    var d=spDate(String(t.executedAt||t.date||t.start||'').slice(0,10));
    return !/^(planned|cancelled|canceled|pending|not_performed|计划|已撤销|未执行)$/.test(t.status||'')&&d&&d<=cut&&(!diagnosis||d>=diagnosis)&&(!death||d<=death);
  });
}
function spTreatmentModes(e){
  var entries=spTreatmentEntries(e);
  var modes=entries.map(function(t){return t.mode});
  if(!Array.isArray(e.treatments)){
    var d=spDate(e.tTreat),diagnosis=spDiagnosisDate(e),death=spDate(e.deathDate);
    if(d&&d<=spCutoff()&&(!diagnosis||d>=diagnosis)&&(!death||d<=death))modes=Array.isArray(e.treatMode)?e.treatMode:[];
  }
  return Array.from(new Set(modes.filter(spKnown))).sort();
}
function spHasMode(e,m){return spTreatmentModes(e).indexOf(m)>=0}
function spInterval(e,from,to){
  var a=from==='diagDate'?spDiagnosisDate(e):spDate(e[from]);
  var b=to==='tTreat'?spFirstTreat(e):(to==='diagDate'?spDiagnosisDate(e):spDate(e[to]));
  if(!a||!b||a>spCutoff()||b>spCutoff())return {value:null,status:'缺失或未到时点'};
  if(b<a)return {value:null,status:'日期冲突'};
  var diag=spDiagnosisDate(e),death=spDate(e.deathDate);
  if(to==='tTreat'&&((diag&&(b<diag||(from==='firstDate'&&a>diag)))||(death&&b>death)))return {value:null,status:'日期冲突'};
  return {value:(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000,status:'可计算'};
}
function spIntervalStats(list,from,to){
  var rows=list.map(function(e){return spInterval(e,from,to)}),values=rows.map(function(r){return r.value}).filter(function(v){return v!==null});
  return {n:values.length,unknown:list.length-values.length,conflicts:rows.filter(function(r){return r.status==='日期冲突'}).length,
    median:spMedian(values),p75:spPercentile(values,.75),p90:spPercentile(values,.9)};
}
function spMaskIdNo(v){var s=String(v||'').trim();if(!s)return '';return s.length>=10?s.slice(0,6)+'********'+s.slice(-4):s.replace(/./g,'*')}
/* MPL_ID 患者主索引：为每位肿瘤患者生成的唯一主索引，由身份证号后 8 位推导（与登记报告卡口径一致，不额外采集）。
   跨系统身份整合的关联主键：HIS / EMR / 筛查系统均以此索引归并同一患者。spEmpi 为兼容旧调用保留的别名。 */
function spMplId(e){return 'MPI-'+String(e.idNo||'').slice(-8)}
function spEmpi(e){return spMplId(e)}
/* ICD-O-3 部位码 / 形态学码：复用登记报告卡既有推导口径（report-card-detail.js），不额外采集 */
var SP_TOPO_CODE={'肺':'C34.9','支气管':'C34.9','胃':'C16.9','肝':'C22.0','乳腺':'C50.9','乳房':'C50.9','宫颈':'C53.9','结直肠':'C18.9','结肠':'C18.9','直肠':'C20.9','食管':'C15.9','前列腺':'C61','甲状腺':'C73.9'};
var SP_MORPH_CODE={'鳞状细胞癌':'8070/3','腺癌':'8140/3','小细胞癌':'8041/3','浸润性导管癌':'8500/3','导管癌':'8500/3','肝细胞癌':'8170/3'};
/* 「结直肠」是分组癌种，编码要按具体原发部位分流：直肠/肛管 C20，结肠各段 C18。
   原来只按 site 取码，直肠道病例一律给 C18 - 列表把 ICD-10 摆在原发部位旁边后就会露馅。 */
function spTopoCode(e){
  var s=e.site||'',lat=e.laterality||'';
  if(s==='结直肠'||s==='结肠'||s==='直肠'||/直肠|肛管/.test(lat))return /直肠|肛管/.test(lat)||s==='直肠'?'C20.9':'C18.9';
  return SP_TOPO_CODE[s]||'';
}
function spMorphCode(e){
  if(SP_MORPH_CODE[e.path])return SP_MORPH_CODE[e.path];
  if(/腺癌/.test(e.path||''))return '8140/3';
  if(/鳞/.test(e.path||''))return '8070/3';
  if(/癌/.test(e.path||''))return '8000/3';
  return '';
}

/* 瘤种全称：部位 + 病理，仅在病理已含该部位词时去重（肝 + 肝细胞癌 → 肝细胞癌） */function spTumorName(e){
  var s=e.site||'',p=e.path||'';
  if(!s)return p;
  if(!p)return s;
  if(p.indexOf(s)===0)return p;          /* 病理已以部位词开头，直接用病理 */
  if(s.indexOf(p)===0)return s;
  if(/^(原发|继发|转移)/.test(p))return s+p;
  return s+p;
}
/* 治疗方式分项：按画像口径分六类（手术/放疗/化疗/靶向/免疫/内分泌）分别标注
   有 / 明确无 / 未记录——六类独立判定，存在一种不代表其他已开展或未开展；
   「明确无」必须有明确未开展记录（e.modesNotDone），仅有实施记录缺失时只能标「未记录」 */
var SP_MODES=['手术','放疗','化疗','靶向','免疫','内分泌'];
function spModeFlags(e){
  return SP_MODES.map(function(m){
    var state=spModeState(e,m),has=state==='有',no=state==='明确无';
    return '<div class="sp-kv-item sp-inline"><span class="k">'+esc(m)+'</span><span class="v">'+
      (has?badge('有','badge-success'):no?badge('明确无','badge-neutral'):badge(state||'未记录','badge-caution'))+'</span></div>';
  }).join('');
}
function spModeState(e,mode){
  var has=spHasMode(e,mode),no=spRecordValue(e,'modesNotDone',['modesNotDoneDate']);
  no=Array.isArray(no)&&no.indexOf(mode)>=0;
  return has&&no?'记录冲突':has?'有':no?'明确无':null;
}
/* 六类以外的治疗记录（如介入、消融）：按实际记录展示，不并入六类统计 */
function spOtherModes(e){
  return spTreatmentModes(e).filter(function(m){return SP_MODES.indexOf(m)<0});
}
/* 首次治疗日期：取全部治疗明细中最早的起始日 */
function spFirstTreat(e){
  var ds=spTreatmentEntries(e).map(function(t){return spDate(String(t.executedAt||t.date||t.start||'').slice(0,10))}).sort();
  if(Array.isArray(e.treatments)||Array.isArray(e.treatmentVisits))return ds[0]||'';
  var d=spDate(e.tTreat),diag=spDiagnosisDate(e),death=spDate(e.deathDate);
  return d&&d<=spCutoff()&&(!diag||d>=diag)&&(!death||d<=death)?d:'';
}
/* ICD-10：由 ICD-O-3 部位码截取主码（C34.9 → C34），与病案/影像口径一致 */
function spIcd10(e){var c=spTopoCode(e);return c?c.split('.')[0]:''}
/* 筛查参与状态：由筛查时间/方式推导；「未参与」与「不详」严格区分 */
function spScreenStatus(e){
  var participated=spRecordValue(e,'screenParticipated',['screenDate']);
  var type=spRecordValue(e,'screenType',['screenDate']);
  if(spBool(participated)===false)return '未参与';
  if(spBool(participated)===true||(spDate(e.screenDate)&&e.screenDate<=spCutoff())||spKnown(type))return '有筛查记录';
  return '不详';
}
/* 病理类型：去掉与病理名重复的分化描述（如「低分化腺癌（低分化）」→「低分化腺癌」） */
function spPathText(e){
  var p=e.path||'',g=e.grade||'';
  if(!spKnown(p))return '';
  if(!g)return p;
  if(p.indexOf(g)>=0)return p;          /* 病理名已含分化程度，不再追加 */
  if(/^[中低高]分化$/.test(g))return p+(/分化/.test(p)?'':'（'+g+'）');
  return p+'（'+g+'）';
}
/* 诊断依据使用明确记录，不从肿瘤名称或推导编码反推病理证实。 */
function spDiagBasisType(e){
  var type=String(e.diagBasisType||'').trim(),text=String(e.diagBasis||'').trim();
  if(/^(病理学诊断|组织学|细胞学)$/.test(type))return '病理学诊断';
  if(type==='临床诊断')return '临床诊断';
  if(!spKnown(text))return '不详';
  if(/临床诊断/.test(text))return '临床诊断';
  if(/未.*病理|无.*病理|待.*病理/.test(text))return '不详';
  return /病理|活检/.test(text)?'病理学诊断':'临床诊断';
}
/* 分级：取 e.grade（如「中分化」「II级」），作为「临床分期」位置的展示项 */
function spGradeText(e){
  return (e&&e.grade)||'—';
}
/* 生存时间：确诊日期 → 死亡日期（已死亡）或末次随访日期（存活/失访），自动推算，不手工录入 */
function spSurvival(e){
  var start=spDiagnosisDate(e),dead=spVital(e)==='死亡';
  var end=dead?spDate(e.deathDate):spDate(e.lastFu);
  if(!start||!end||start>end||end>spCutoff()||(e.vitalStatus==='死亡'&&!dead))return {text:'—',n:null,alive:null};
  var months=+((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/(86400000*30.44)).toFixed(1);
  return {text:months+' 个月（截至'+(dead?'死亡':'末次随访')+'）',n:months,alive:dead?false:/^存活/.test(spVital(e))?true:null};
}
function spScopeEvents(sc){
  sc=sc||{};
  var cut=spDate(sc.cutoff)||spCutoff();
  var snapshots=tumorEvents.filter(function(e){var updated=spDate(String(e.updatedAt||'').slice(0,10));return !updated||updated<=cut});
  return spUnique(snapshots,spTumorKey).filter(function(e){
    var d=spDiagnosisDate(e);
    if(d&&d>cut)return false;
    if(sc.from&&(!d||d<sc.from))return false;
    if(sc.to&&(!d||d>sc.to))return false;
    if(sc.city&&e.city!==sc.city)return false;
    if(sc.site&&e.site!==sc.site)return false;
    if(sc.hospital&&spPatientHospitals(e).indexOf(spNormHospital(sc.hospital))<0)return false;
    return true;
  });
}
/* V14：详情、总览、证据明细和 CSV 共用字段读取器，不以管理指标名替代记录事实。 */
function spProfileDate(e,key){
  var d=key==='diagDate'?spDiagnosisDate(e):spDate(e[key]);
  return d&&d<=spCutoff()?d:null;
}
function spFollowState(e){
  if(spVital(e)==='死亡')return '死亡结案';
  if(spRecordValue(e,'followStatus',['followStatusDate','lastFu'])==='死亡结案')return null;
  var lost=spLost(e);
  return lost===true?'失访':lost===false?'随访中':null;
}
var SP_PROFILE_FIELDS=[];
function spDefineField(key,label,dim,read,source,rule,unit,kind,confidence){
  SP_PROFILE_FIELDS.push({key:key,label:label,dim:dim,read:read,source:source,rule:rule||'按画像同名字段逐条统计；未记录单列',unit:unit||'瘤例',kind:kind||'category',confidence:confidence||spSourceConfidence(source)});
}
/* 可信度按来源系统评定：登记报告卡/病案首页/病理报告为高；筛查/随访/医保/治疗执行为中；推算/NLP/推导为低 */
function spSourceConfidence(source){
  if(!source)return '中';
  if(/登记报告卡|病案首页|病理报告|TNM分期/.test(source))return '高';
  if(/筛查|随访|医保|治疗执行|MDT/.test(source))return '中';
  if(/推算|NLP|推导/.test(source))return '低';
  return '中';
}
spDefineField('sex','性别','患者基础',function(e){return /^(男|女)$/.test(e.sex)?e.sex:null},'sex','按患者去重；同一患者多瘤例记录不一致时单列待核对','患者');
spDefineField('age','确诊时年龄','患者基础',spAge,'birthDate / idNo + diagDate','出生日期至当前瘤例确诊日期的周岁；一个患者多个原发可有不同确诊年龄','瘤例','number');
spDefineField('region','户籍地','患者基础',function(e){return e.region},'region','按画像户籍地统计；同一患者多条不同地址不合并为确定值','患者');
spDefineField('hospital','就诊机构','患者基础',function(e){return spPatientHospitals(e)},'hospital / firstHosp + treatments.hospital + treatmentVisits.hospital','与画像列出的全部就诊机构一致；一人可计入多家机构，人数不可相加','患者','multiple');
spDefineField('insurance','医保类型','患者基础',function(e){return e.insurance},'insurance','按患者去重；同一患者不同险种记录单列待核对','患者');
/* ECOG 体能评分：0~5 分，与病案/病程里的体能状态评估同源；未记录单列，不由年龄或分期推断 */
spDefineField('ecog','ECOG 评分','患者基础',spEcog,'physical + ecogDate','按当前瘤例最近一次体能状态评估记录（ECOG 0~5 分）；未记录不推断','瘤例');
/* 筛查机构取筛查记录本身的实施机构；未记录时不回退到就诊机构，避免把「在哪治病」当成「在哪筛查」 */
spDefineField('screenorg','筛查机构','患者基础',function(e){return spRecordValue(e,'screenOrg',['screenDate'])},'筛查管理数据-筛查记录的医疗机构','与画像筛查记录的实施机构一致；缺失单列未记录，不用就诊机构替代','瘤例');
[['screentype','筛查项目','screenType'],['screendate','筛查时间','screenDate'],['screenresult','筛查结果','screenResult']].forEach(function(f){
  spDefineField(f[0],f[1],'患者基础',function(e){return f[2]==='screenDate'?spProfileDate(e,f[2]):spRecordValue(e,f[2],['screenDate'])},f[2],'与画像筛查记录一致；统计截止日以后的记录不纳入','瘤例',f[2]==='screenDate'?'date':f[0]==='screentype'?'category':'text');
});
spDefineField('site','原发部位','肿瘤特征',function(e){return e.laterality},'laterality','采用画像的具体原发部位；不以癌种分组 site 替代');
spDefineField('path','病理类型','肿瘤特征',spPathText,'path + grade','与画像病理类型展示文本一致；分级另列');
spDefineField('icd10','ICD-10','肿瘤特征',spIcd10,'spIcd10(site, laterality)','沿用画像编码映射结果，不从 TNM 或分级推断');
spDefineField('icdo3topo','ICD-O-3 部位码','肿瘤特征',spTopoCode,'spTopoCode(site, laterality)');
spDefineField('icdo3morph','ICD-O-3 形态码','肿瘤特征',spMorphCode,'spMorphCode(path)');
spDefineField('grade','分级','肿瘤特征',spGradeText,'grade','直接读取分级，与分期期别分别统计');
spDefineField('tnm','TNM','肿瘤特征',function(e){return spBool(e.stageApplicable)===false?'不适用':spRecordValue(e,'tNm',['stageDate'])},'tNm + stageDate','检查 TNM 字段本身是否有记录；不使用分期期别代替 TNM');
spDefineField('stage','分期期别','肿瘤特征',spStage,'stage + stageDate','I / II / III / IV 期为记录构成；不能直接当作早诊率或远处转移率');
spDefineField('diagdate','确诊日期','肿瘤特征',function(e){return spProfileDate(e,'diagDate')},'diagDate / tConfirm',null,'瘤例','date');
spDefineField('diag_basis','诊断依据','肿瘤特征',function(e){return spKnown(spRecordValue(e,'diagBasisType',['diagDate']))||spKnown(spRecordValue(e,'diagBasis',['diagDate']))?spDiagBasisType(e):null},'diagBasisType / diagBasis','明确病理或临床诊断依据的记录构成；不使用推导编码反推病理证实');
spDefineField('tfirst','首次治疗日期','诊疗过程',spFirstTreat,'treatments / treatmentVisits / tTreat','取截止日前实际执行且时序有效的最早治疗日期；排除计划、撤销和未执行记录','瘤例','date');
spDefineField('diag_to_treat','确诊至首次治疗','诊疗过程',function(e){return spInterval(e,'diagDate','tTreat').value},'diagDate + 首次治疗日期','按同一瘤例有效日期相减，单位天；日期缺失或冲突不计入中位数','瘤例','number','低');
spDefineField('referral','治疗机构变化','诊疗过程',function(e){var r=spInstitutionChanges(e,spCutoff());return r.state===null?null:r.state?'有变化':'未观察到变化'},'患者全部 treatments / treatmentVisits','按患者全部有效治疗的时间序列判断；一人多瘤例仅计一次','患者');
spDefineField('mdt','MDT','诊疗过程',function(e){var b=spBool(spRecordValue(e,'mdt',['mdtRecordedDate','mdtDate']));return b===null?null:b?'已开展':'明确未开展'},'mdt + mdtRecordedDate / mdtDate','区分已开展、明确未开展、未记录；记录构成不替代符合适应证的覆盖率');
SP_MODES.forEach(function(mode,i){spDefineField('mode'+i,mode,'诊疗过程',function(e){return spModeState(e,mode)},'治疗执行记录 + modesNotDone','只依据本项治疗记录：有、明确无、未记录；其他治疗存在不能证明本项未开展')});
spDefineField('vital','生存状态','随访与结局',spVital,'vitalStatus + lastFu + deathDate','按当前瘤例的随访记录统计；失访属于随访状态，不等于死亡');
spDefineField('followstate','随访状态','随访与结局',spFollowState,'followStatus / lostFollow + lastFu + deathDate','将随访状态与生存状态分开；未记录不推断为随访中');
spDefineField('lastfu','末次随访日期','随访与结局',function(e){var d=spProfileDate(e,'lastFu'),diag=spDiagnosisDate(e);return d&&(!diag||d>=diag)?d:null},'lastFu','有效日期不早于当前瘤例确诊日期、不晚于截止日','瘤例','date');
spDefineField('survival','观察时长（推算）','随访与结局',function(e){return spSurvival(e).n},'diagDate + deathDate / lastFu','确诊至死亡或末次随访的月数；不代表 1 / 3 / 5 年生存率','瘤例','number','低');
function spDeathFieldApplies(e){return spVital(e)==='死亡'||spRecordValue(e,'vitalStatus',['lastFu'])==='死亡'}
spDefineField('deathdate','死亡日期','随访与结局',function(e){return spDeathFieldApplies(e)?spProfileDate(e,'deathDate'):'不适用'},'deathDate','仅对有死亡记录的瘤例适用，日期缺失或冲突单列','瘤例','date');
spDefineField('death','死亡原因','随访与结局',function(e){return spDeathFieldApplies(e)?e.deathCause:'不适用'},'deathCause','仅对有死亡记录的瘤例适用；不详死因保留为缺失','瘤例','text');
spDefineField('deathcausetype','死因分类','随访与结局',function(e){return spDeathFieldApplies(e)?(e.deathCauseType||null):'不适用'},'deathCauseType','区分直接死因与根本死因；仅对有死亡记录的瘤例适用，缺失单列','瘤例');
spDefineField('deathtumorrel','肿瘤相关性','随访与结局',function(e){return spDeathFieldApplies(e)?(e.deathTumorRel||null):'不适用'},'deathTumorRel','判断死亡是否与肿瘤相关：肿瘤相关 / 非肿瘤相关 / 不确定；仅对有死亡记录的瘤例适用','瘤例');
/* 分区、详情字段和总览选项集中定义，避免两端各自维护不同字段。 */
var SP_PROFILE_SECTIONS=[
  {key:'burden',label:'患者基础',groups:[
    {keys:['sex','age','region','hospital','insurance','ecog']},
    {title:'筛查信息',keys:['screenorg','screentype','screendate','screenresult']}
  ],charts:[
    {keys:['sex','insurance','screentype'],layout:'sp-compact-rounds'},
    {keys:['age','region']},
    {keys:['hospital','screenorg']}
  ],tables:[
    {title:'人口特征',keys:['sex','age','insurance']},
    {title:'地域与就诊',keys:['region','hospital']},
    {title:'筛查分布',keys:['screenorg','screentype']}
  ],records:{title:'筛查记录',keys:['screenorg','screentype','screendate','screenresult']}},
  {key:'tumor',label:'肿瘤特征',groups:[
    {title:'瘤种、分级与分期',keys:['site','path','icd10','icdo3topo','icdo3morph','grade','tnm','diagdate','diag_basis']}
  ],charts:[
    {keys:['stage','grade','diag_basis'],layout:'sp-compact-rounds'},
    {keys:['site','path']}
  ],tables:[
    {title:'分期与诊断',keys:['stage','grade','diag_basis']},
    {title:'肿瘤分布',keys:['site','path']}
  ],records:{title:'分期与编码明细',keys:['tnm','stage','diagdate','icd10','icdo3topo','icdo3morph']}},
  {key:'treat',label:'诊疗过程',groups:[
    {title:'治疗方式',keys:['mode0','mode1','mode2','mode3','mode4','mode5']}
  ],charts:[
    {keys:['mdt','referral'],layout:'sp-process-rounds'},
    {kind:'treatment'},
    {keys:['diag_to_treat','tfirst']}
  ],tables:[
    {title:'诊疗协同',keys:['mdt','referral']},
    {title:'治疗方式',kind:'treatment'},
    {title:'治疗时序',keys:['diag_to_treat','tfirst']}
  ]},
  {key:'outcome',label:'随访与结局',groups:[
    {keys:['vital','followstate','lastfu','survival','deathdate','death','deathcausetype','deathtumorrel']}
  ],charts:[
    {keys:['vital','followstate'],layout:'sp-process-rounds'},
    {keys:['lastfu','survival']}
  ],tables:[
    {title:'随访结局',keys:['vital','followstate']},
    {title:'随访时间',keys:['lastfu','survival']}
  ],records:{title:'死亡记录',keys:['deathdate','death','deathcausetype','deathtumorrel'],deathsOnly:true}}
];
function spProfileSection(key){return SP_PROFILE_SECTIONS.find(function(s){return s.key===key})}
function spProfileSectionBody(e,key){
  return spProfileSection(key).groups.map(function(group){return (group.title?spSub(group.title):'')+'<div class="sp-kv-grid'+(group.columns||'')+'">'+group.keys.map(function(k){return spProfileKv(e,k)}).join('')+'</div>'}).join('');
}
function spProfileField(key){return SP_PROFILE_FIELDS.find(function(f){return f.key===key})}
function spProfileRead(e,key){
  var f=spProfileField(key),v=f.read(e),supp=spQcSuppOf(e,key);
  if(supp&&supp.value!==''&&supp.value!==undefined){
    /* 人工补录值优先于原始记录；数值回转数字，多值按顿号/逗号拆分，统计口径不变 */
    v=(f.kind==='number'&&Number.isFinite(Number(supp.value)))?Number(supp.value):supp.value;
    if(f.kind==='multiple'&&!Array.isArray(v))v=String(v).split(/[、,，]/).map(function(s){return s.trim()}).filter(Boolean);
  }else{
    var dateKey={screendate:'screenDate',diagdate:'diagDate',lastfu:'lastFu',deathdate:'deathDate'}[key];
    if(dateKey&&spKnown(e[dateKey])&&v!=='不适用'){
      var date=spDate(e[dateKey]),diagnosis=spDiagnosisDate(e);
      if(!date||((key==='lastfu'||key==='deathdate')&&diagnosis&&date<diagnosis))return {value:null,text:'日期冲突',state:'conflict'};
    }
  }
  var missing=v===null||v===undefined||v===''||v==='—'||v==='不详'||v==='未记录'||(Array.isArray(v)&&!v.length)||(!Array.isArray(v)&&!spKnown(v));
  var state=missing?'missing':v==='记录冲突'?'conflict':v==='不适用'?'na':'valid';
  var text=state==='missing'?'未记录':Array.isArray(v)?v.join('、'):String(v);
  if(state==='valid'&&f.kind==='number')text+=key==='age'?' 岁':key==='diag_to_treat'?' 天':' 个月';
  return {value:missing?null:v,text:text,state:state,confidence:f.confidence||'中',supp:!!supp};
}
/* 可信度标记只在「低」时亮出：数据层每字段照常记录高/中/低（快照与导出保留），
   界面默认安静——可信度高/中是常态不值得占版面，低才是需要小心的信号 */
function spProfileKv(e,key){var f=spProfileField(key),r=spProfileRead(e,key);var conf=r.state==='valid'&&r.confidence==='低'?'<span class="sp-conf sp-conf-low" title="可信度低：'+esc(f.source||'')+'（推算/推导/NLP来源），使用前请核对原始记录">低</span>':'';return '<div class="sp-kv-item sp-inline" data-profile-field="'+key+'"><span class="k">'+f.label+'</span><span class="v">'+esc(r.text)+conf+'</span></div>'}

/* ===================== 数据质检与补录（画像详情） =====================
   缺失值按 SP_PROFILE_FIELDS 逐项判定（派生字段与不适用的死亡字段不计）；
   异常值用内置规则做跨字段逻辑校验；补录值写入浏览器覆盖层，
   spProfileRead 优先读取覆盖值，画像四块 / 统计 / 导出随之一致更新。
   校验与补录动作全部写入操作日志，可在抽屉「操作日志」页签检索。 */
var SP_QC_LOG_KEY='jx.sp.qc.log.v1',SP_QC_SUPP_KEY='jx.sp.qc.supp.v1';
/* 极简弹窗「处理记录」里由本弹窗提交的质控处理留痕（与 QCC 修正日志的验证记录合并展示） */
var SP_QC_SKIP_MISSING={'survival':1,'diag_to_treat':1};
var SP_QC_LEVEL_ORDER={'严重':3,'警告':2,'提示':1};
/* 只有画像四块里真实展示的字段才允许补录；检查检验、分子标志物、治疗明细等不在画像里的数据回源系统核对 */
var _spQcPortraitKeys=null;
function spQcPortraitKeys(){
  if(_spQcPortraitKeys)return _spQcPortraitKeys;
  var keys=[];
  SP_PROFILE_SECTIONS.forEach(function(s){(s.groups||[]).forEach(function(g){(g.keys||[]).forEach(function(k){if(keys.indexOf(k)<0)keys.push(k)})})});
  _spQcPortraitKeys=keys;return keys;
}
/* 字段类型决定补录控件：日期=日期选择、数值=数字框、分类=受控下拉、文本=文本框 */
function spQcFieldType(key,f){
  if(/^mode\d$/.test(key))return '治疗方式';
  if(f.kind==='date')return '日期';
  if(f.kind==='number')return '数值';
  if(f.kind==='multiple')return '多值';
  return SP_QC_SELECTS[key]?'分类':'文本';
}
var SP_QC_SELECTS={
  sex:['男','女'],
  insurance:['职工医保','城乡居民','城镇居民','自费','其他'],
  stage:['I期','II期','III期','IV期','不适用'],
  vital:['存活','存活（带瘤）','死亡'],
  followstate:['随访中','失访','死亡结案'],
  mdt:['已开展','明确未开展'],
  diag_basis:['病理学诊断','临床诊断'],
  deathcausetype:['直接死因','根本死因'],
  deathtumorrel:['肿瘤相关','非肿瘤相关','不确定']
};
/* 补录口径：画像四块里展示的字段全部可补录（补录只覆盖画像显示值，不改写源系统记录）；
   画像上没有的字段（检查检验、分子标志物、治疗明细等）不进入缺失清单，只在异常建议里提示回源核对。
   derived 仅用于标注该字段由其他记录推算/汇总而来，提醒用户补录前先核对源记录。 */
var SP_QC_DERIVED={
  age:'由出生日期/身份证推算',
  hospital:'由就诊与治疗记录汇总',
  icd10:'由原发部位编码映射',
  icdo3topo:'由原发部位映射',
  icdo3morph:'由病理类型映射',
  diag_basis:'由诊断依据原文判定',
  tfirst:'由治疗执行记录提取',
  vital:'由随访与死亡记录判定',
  followstate:'由随访状态判定',
  diag_to_treat:'由确诊与首治日期相减派生',
  survival:'由确诊/死亡/末次随访日期推算',
  referral:'由治疗机构时序判断'
};
function spQcPolicy(key){
  return {ok:true,derived:SP_QC_DERIVED[key]||''};
}
var _spQcSuppCache=null;
function spQcStore(){try{return typeof localStorage!=='undefined'?localStorage:null}catch(e){return null}}
function spQcNow(){var d=new Date();function p(n){return String(n).padStart(2,'0')}return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds())}
function spQcToday(){return spQcNow().slice(0,10)}
function spQcSuppAll(){
  if(_spQcSuppCache)return _spQcSuppCache;
  var st=spQcStore();
  if(!st){_spQcSuppCache={};return _spQcSuppCache}
  try{var raw=JSON.parse(st.getItem(SP_QC_SUPP_KEY)||'{}');_spQcSuppCache=raw&&typeof raw==='object'?raw:{}}catch(e){_spQcSuppCache={}}
  return _spQcSuppCache;
}
function spQcSuppKey(e,key){return String(e&&e.id||'')+'::'+key}
function spQcSuppOf(e,key){var all=spQcSuppAll(),it=all[spQcSuppKey(e,key)];return it&&typeof it==='object'?it:null}
function spQcSuppSave(){var st=spQcStore();if(!st)return false;try{st.setItem(SP_QC_SUPP_KEY,JSON.stringify(_spQcSuppCache||{}));return true}catch(e){return false}}
function spQcSuppSet(e,key,value,meta){
  var all=spQcSuppAll();
  all[spQcSuppKey(e,key)]={value:String(value),at:(meta&&meta.at)||spQcNow(),by:(meta&&meta.by)||'质控员'};
  return spQcSuppSave();
}
function spQcSuppClear(e,key){
  var all=spQcSuppAll(),k=spQcSuppKey(e,key);
  if(!all[k])return false;
  delete all[k];return spQcSuppSave();
}
function spQcSuppList(e){
  var all=spQcSuppAll(),prefix=String(e&&e.id||'')+'::',out=[];
  Object.keys(all).forEach(function(k){if(k.indexOf(prefix)===0)out.push({key:k.slice(prefix.length),value:all[k].value,at:all[k].at,by:all[k].by})});
  return out;
}
function spQcLogAll(){
  var st=spQcStore();if(!st)return [];
  try{var raw=JSON.parse(st.getItem(SP_QC_LOG_KEY)||'[]');return Array.isArray(raw)?raw:[]}catch(e){return []}
}
function spQcLogSave(list){
  var st=spQcStore();if(!st)return false;
  try{st.setItem(SP_QC_LOG_KEY,JSON.stringify(list.slice(0,500)));return true}catch(e){return false}
}
function spQcLogPush(entry){
  var list=spQcLogAll();
  var item={at:entry.at||spQcNow(),action:entry.action||'系统操作',by:entry.by||'系统',
    patient:entry.patient||'',eventId:entry.eventId||'',tumor:entry.tumor||'',field:entry.field||'',
    before:entry.before==null?'':String(entry.before),after:entry.after==null?'':String(entry.after),note:entry.note||''};
  list.unshift(item);spQcLogSave(list);return item;
}
function spQcLogQuery(filter){
  filter=filter||{};
  var q=String(filter.q||'').trim().toLowerCase(),action=filter.action||'',from=spDate(filter.from),to=spDate(filter.to);
  return spQcLogAll().filter(function(it){
    if(action&&it.action!==action)return false;
    if(from&&spDate(String(it.at).slice(0,10))<from)return false;
    if(to&&spDate(String(it.at).slice(0,10))>to)return false;
    if(!q)return true;
    var hay=[it.action,it.patient,it.tumor,it.field,it.before,it.after,it.note,it.by].join(' ').toLowerCase();
    return hay.indexOf(q)>=0;
  });
}
function spQcDays(a,b){
  var x=spDate(a),y=spDate(b);
  if(!x||!y)return null;
  return Math.round((Date.parse(y+'T00:00:00Z')-Date.parse(x+'T00:00:00Z'))/86400000);
}
/* 缺失字段：按画像四维顺序输出；派生字段（观察时长/确诊至首治）不当作数据缺口 */
/* 每个画像字段的业务取数来源：抽屉只给出去哪里补，不在这里写入 */
var SP_QC_SOURCE_LABEL={
  sex:'登记报告卡 / 病案首页',region:'登记报告卡',insurance:'参保信息 / 登记报告卡',
  screenorg:'筛查管理系统「筛查记录」',screentype:'筛查管理系统「筛查记录」',screendate:'筛查管理系统「筛查记录」',screenresult:'筛查管理系统「筛查记录」',
  site:'病理报告 / 影像报告',path:'病理报告',grade:'病理报告',tnm:'分期质控记录 / 病案首页',stage:'分期质控记录',
  diagdate:'病理报告（病理确诊日期）',diag_basis:'病理报告 / 病程记录',mdt:'MDT 记录',
  lastfu:'随访系统「末次随访记录」',vital:'随访系统 / 死亡登记',followstate:'随访系统',
  deathdate:'死亡登记 / 死亡医学证明',death:'死亡登记',deathcausetype:'死亡登记',deathtumorrel:'死亡登记',
  age:'出生日期 / 身份证',hospital:'就诊与治疗记录',icd10:'原发部位/病理编码映射',icdo3topo:'原发部位映射',icdo3morph:'病理类型映射',
  tfirst:'治疗执行记录',diag_to_treat:'确诊与首治日期',survival:'确诊/死亡/末次随访日期',referral:'治疗机构时序'
};
function spQcSourceLabel(key){
  if(key==='__modes'||/^mode\d$/.test(key))return '治疗执行记录';
  return SP_QC_SOURCE_LABEL[key]||'原始记录';
}
/* 异常规则对应的画像字段：有对应字段的才提供「去修改」，没有字段的只给建议 */
var SP_QC_RULE_FIELD={'QC-01':'tfirst','QC-02':'lastfu','QC-03':'deathdate','QC-04':'deathdate','QC-06':'stage','QC-09':'death','QC-10':'lastfu','QC-12':'diagdate','QC-13':'screendate'};
function spQcMissingFields(e){
  if(!e)return [];
  var out=[],portrait=spQcPortraitKeys();
  SP_PROFILE_FIELDS.forEach(function(f){
    if(SP_QC_SKIP_MISSING[f.key])return;
    if(portrait.indexOf(f.key)<0)return;
    if(/^mode\d$/.test(f.key))return; /* 六类治疗方式合并为一条建议 */
    var r=spProfileRead(e,f.key);
    if(r.state!=='missing')return;
    var type=spQcFieldType(f.key,f),derived=SP_QC_DERIVED[f.key]||'';
    var srcLabel=spQcSourceLabel(f.key);
    var hint=derived
      ?'该字段'+derived+'；先在「'+srcLabel+'」修正源字段，再重新校验。'
      :'到「'+srcLabel+'」补录后重新校验。';
    out.push({key:f.key,label:f.label,dim:f.dim,source:f.source,sourceLabel:srcLabel,rule:f.rule,kind:f.kind,type:type,text:r.text,hint:hint,policy:spQcPolicy(f.key),derived:derived,supp:false});
  });
  var missModes=SP_MODES.map(function(m,i){return {label:m,state:spProfileRead(e,'mode'+i).state}})
    .filter(function(x){return x.state==='missing'}).map(function(x){return x.label});
  if(missModes.length){
    var names=missModes.join('、');
    out.push({key:'__modes',label:'治疗方式（六类）',dim:'诊疗过程',source:'治疗执行记录 + modesNotDone',
      sourceLabel:'治疗执行记录',type:'治疗方式',text:names+' 未记录',derived:'',supp:false,policy:spQcPolicy('__modes'),
      hint:'未记录：'+names+'。到「治疗执行记录」核对：已开展请补治疗明细；确认未开展要显式记录「明确未开展」。'});
  }
  return out;
}
/* 就地编辑的输入校验：日期格式 / 数值范围 / 治疗方式取值 */
function spQcValidate(key,value){
  value=String(value==null?'':value).trim();
  if(!value)return '请填写值';
  var f=spProfileField(key);
  if(f&&f.kind==='date'&&!spDate(value))return '日期格式应为 YYYY-MM-DD';
  if(f&&f.kind==='number'){
    var n=Number(value);
    if(!Number.isFinite(n))return '请输入有效数字';
    if(key==='age'&&(n<0||n>120))return '年龄应在 0–120 岁之间';
  }
  if(/^mode\d$/.test(key)&&['有','明确无'].indexOf(value)<0)return '治疗方式请选择「有」或「明确无」';
  return null;
}
/* 内置异常规则：返回 null 或 {current,suggest} */
var SP_QC_RULES=[
  {id:'QC-01',name:'首次治疗早于确诊日期',level:'严重',dim:'诊疗过程',test:function(e){
    var d=spDiagnosisDate(e),t=spFirstTreat(e);
    if(!d||!t||t>=d)return null;
    return {current:'确诊 '+d+'，首次治疗 '+t,suggest:'首次治疗日期由治疗明细提取、不在画像直接补录：请核对确诊日期与治疗执行记录'};
  }},
  {id:'QC-02',name:'末次随访早于确诊日期',level:'严重',dim:'随访与结局',test:function(e){
    var d=spDiagnosisDate(e),f=spDate(e.lastFu);
    if(!d||!f||f>=d)return null;
    return {current:'确诊 '+d+'，末次随访 '+f,suggest:'核对末次随访日期，随访不应早于确诊'};
  }},
  {id:'QC-03',name:'死亡日期早于确诊日期',level:'严重',dim:'随访与结局',test:function(e){
    var d=spDiagnosisDate(e),t=spDate(e.deathDate);
    if(!d||!t||t>=d)return null;
    return {current:'确诊 '+d+'，死亡 '+t,suggest:'核对死亡日期与确诊日期'};
  }},
  {id:'QC-04',name:'生存状态为存活但记录死亡日期',level:'严重',dim:'随访与结局',test:function(e){
    if(!/^存活/.test(String(e.vitalStatus||'')))return null;
    var t=spDate(e.deathDate);
    if(!t)return null;
    return {current:'生存状态「'+e.vitalStatus+'」，死亡日期 '+t,suggest:'核对生存状态与死亡日期，二者只能保留一项'};
  }},
  {id:'QC-05',name:'生存状态与随访状态矛盾',level:'警告',dim:'随访与结局',test:function(e){
    var v=String(e.vitalStatus||'').trim(),f=String(e.followStatus||'').trim();
    if(v==='死亡'&&f==='随访中')return {current:'生存状态死亡，随访状态随访中',suggest:'生存/随访状态由随访记录判定、画像不直接改写：请到随访记录核对并补录'};
    if(/^(存活|存活（带瘤）)$/.test(v)&&f==='死亡结案')return {current:'生存状态存活，随访状态死亡结案',suggest:'请到随访记录核对生存状态与随访状态'};
    return null;
  }},
  {id:'QC-06',name:'IV 期但远处转移记录为无',level:'警告',dim:'肿瘤特征',test:function(e){
    if(spStage(e)!=='IV期')return null;
    var m=String(e.metastasis||'').trim();
    if(!/^(无|未见|无远处转移)/.test(m))return null;
    return {current:'分期 IV 期，转移记录「'+m+'」',suggest:'IV 期应有远处转移记录，核对分期或转移字段'};
  }},
  {id:'QC-07',name:'治疗方式与执行记录不一致',level:'警告',dim:'诊疗过程',test:function(e){
    if(!Array.isArray(e.treatments)||!Array.isArray(e.treatMode))return null;
    var executed=spTreatmentModes(e),declared=e.treatMode.filter(spKnown);
    var diff=declared.filter(function(m){return executed.indexOf(m)<0});
    if(!diff.length)return null;
    return {current:'治疗方式含「'+diff.join('、')+'」，但无对应执行记录（已执行：'+(executed.join('、')||'无')+'）',suggest:'治疗明细不在画像字段内：请到「诊疗过程」或源系统核对执行记录，再修正治疗方式'};
  }},
  {id:'QC-08',name:'抗 HER2 用药与 HER2 阴性记录矛盾',level:'警告',dim:'诊疗过程',test:function(e){
    var marker=String(e.marker||'');
    if(!/HER2\s*阴性/.test(marker))return null;
    var plans=(e.treatments||[]).map(function(t){return String(t.plan||'')}).join(' ');
    if(!/曲妥珠|帕妥珠|抗\s*HER2|T-DM1|德曲妥珠/.test(plans))return null;
    return {current:'分子标志物 HER2 阴性，治疗方案含抗 HER2 药物',suggest:'HER2 检测结果不在画像字段内：请回免疫组化/FISH 报告核对，再修正靶向用药记录'};
  }},
  {id:'QC-09',name:'根本死因与肿瘤相关性待核对',level:'提示',dim:'随访与结局',test:function(e){
    if(String(e.deathCauseType||'')!=='根本死因'||String(e.deathTumorRel||'')!=='肿瘤相关')return null;
    var cause=String(e.deathCause||'').trim();
    if(!cause||/癌|肿瘤|瘤|转移/.test(cause))return null;
    return {current:'根本死因「'+cause+'」，肿瘤相关性「肿瘤相关」',suggest:'核对根本死因；若为肿瘤相关死亡，根本死因宜记录肿瘤本身或直接并发症'};
  }},
  {id:'QC-10',name:'随访超期未更新',level:'提示',dim:'随访与结局',test:function(e){
    if(String(e.followStatus||'')!=='随访中')return null;
    var fu=spDate(e.lastFu),n=spQcDays(fu,spCutoff());
    if(fu===null||n===null||n<=180)return null;
    return {current:'末次随访 '+fu+'，距统计截止 '+n+' 天',suggest:'按随访规范更新末次随访记录，或标注失访/死亡结案'};
  }},
  {id:'QC-11',name:'确诊时年龄超出生理范围',level:'严重',dim:'患者基础',test:function(e){
    var a=spAge(e);
    if(a===null||(a>=0&&a<=120))return null;
    return {current:'确诊时年龄 '+a+' 岁',suggest:'核对出生日期与确诊日期'};
  }},
  {id:'QC-12',name:'确诊日期晚于统计截止日',level:'警告',dim:'肿瘤特征',test:function(e){
    var d=spDiagnosisDate(e);
    if(!d||d<=spCutoff())return null;
    return {current:'确诊日期 '+d+'，截止 '+spCutoff(),suggest:'核对确诊日期，未来日期不应纳入当前统计'};
  }},
  {id:'QC-13',name:'筛查日期晚于确诊日期',level:'提示',dim:'患者基础',test:function(e){
    var s=spDate(e.screenDate),d=spDiagnosisDate(e);
    if(!s||!d||s<=d)return null;
    return {current:'筛查 '+s+'，确诊 '+d,suggest:'筛查一般应早于确诊；若为确诊后机会性筛查请在备注中说明'};
  }},
  {id:'QC-14',name:'失访记录缺少确认日期',level:'提示',dim:'随访与结局',test:function(e){
    if(String(e.followStatus||'')!=='失访'&&e.lostFollow!==true)return null;
    if(spDate(e.lostConfirmedDate))return null;
    return {current:'随访状态「失访」，未记录失访确认日期',suggest:'失访确认日期不在画像字段内：请到随访记录核对确认日期，或在随访状态字段注明失访时点'};
  }},
  {id:'QC-15',name:'生存状态取值不合规',level:'警告',dim:'随访与结局',test:function(e){
    var r=spProfileRead(e,'vital');
    var v=r.state==='valid'?String(r.value):String(e.vitalStatus||'').trim();
    if(!v||/^(存活|存活（带瘤）|死亡)$/.test(v))return null;
    return {current:'生存状态「'+v+'」',suggest:'生存状态由随访/死亡记录判定、不在画像直接补录：请到随访记录修正（失访属于随访状态）'};
  }}
];
function spQcAbnormal(e){
  if(!e)return [];
  var out=[];
  SP_QC_RULES.forEach(function(r){
    var hit=null;
    try{hit=r.test(e)}catch(err){hit=null}
    if(hit)out.push({ruleId:r.id,name:r.name,level:r.level,dim:r.dim,current:hit.current,suggest:hit.suggest});
  });
  out.sort(function(a,b){return (SP_QC_LEVEL_ORDER[b.level]||0)-(SP_QC_LEVEL_ORDER[a.level]||0)});
  out=out.filter(function(a){return !spQcIgnored(e,a.ruleId)});
  return out;
}
function spQcAudit(e){
  var missing=spQcMissingFields(e),abnormal=spQcAbnormal(e);
  return {missing:missing,abnormal:abnormal,supp:spQcSuppList(e).length,
    severe:abnormal.filter(function(a){return a.level==='严重'}).length,
    total:missing.length+abnormal.length};
}

/* ---- 已核对标记：异常项人工确认后不再重复提醒，可撤销 ---- */
var SP_QC_IGNORE_KEY='jx.sp.qc.ignore.v1',_spQcIgnoreCache=null;
function spQcIgnoreAll(){
  if(_spQcIgnoreCache)return _spQcIgnoreCache;
  var st=spQcStore();
  if(!st){_spQcIgnoreCache={};return _spQcIgnoreCache}
  try{var raw=JSON.parse(st.getItem(SP_QC_IGNORE_KEY)||'{}');_spQcIgnoreCache=raw&&typeof raw==='object'?raw:{}}catch(e){_spQcIgnoreCache={}}
  return _spQcIgnoreCache;
}
function spQcIgnored(e,ruleId){return !!spQcIgnoreAll()[String(e&&e.id||'')+'::'+ruleId]}
function spQcIgnoreSave(){var st=spQcStore();if(!st)return false;try{st.setItem(SP_QC_IGNORE_KEY,JSON.stringify(_spQcIgnoreCache||{}));return true}catch(e){return false}}
function spQcIgnoreSet(e,ruleId){
  var all=spQcIgnoreAll();all[String(e.id)+'::'+ruleId]={at:spQcNow(),by:'质控员'};return spQcIgnoreSave();
}
function spQcIgnoreClear(e,ruleId){var all=spQcIgnoreAll(),k=String(e.id)+'::'+ruleId;if(!all[k])return false;delete all[k];return spQcIgnoreSave()}
function spQcIgnoredRules(e){
  var prefix=String(e&&e.id||'')+'::',all=spQcIgnoreAll();
  return SP_QC_RULES.filter(function(r){return !!all[prefix+r.id]});
}

/* ---- 抽屉状态与渲染 ---- */
var _spQcDrawer={open:false,eventId:'',tab:'missing',form:null,log:{q:'',action:'',from:'',to:''}};
var SP_QC_ACTIONS=['智能校验','人工补录','人工修正','撤销补录','核对确认','撤销核对'];
function spQcEventById(id){return tumorEvents.filter(function(x){return x.id===id})[0]||null}

window._spQcOpen=function(id){
  var e=spQcEventById(id);
  if(!e)return;
  _spQcDrawer={open:true,eventId:id,tab:'missing',form:null,log:{q:'',action:'',from:'',to:''}};
  var qa=spQcAudit(e);
  spQcLogPush({action:'智能校验',patient:e.patient,eventId:e.id,tumor:spReportCardNo(e),field:'画像全字段',
    note:'缺失 '+qa.missing.length+' 项 / 异常 '+qa.abnormal.length+' 项（严重 '+qa.severe+' 项）'});
  spQcRender(true);
};
window._spQcClose=function(){
  _spQcDrawer.open=false;
  var host=document.getElementById('spQcHost');
  if(host&&host.parentNode)host.parentNode.removeChild(host);
};
function spQcUnmount(){window._spQcClose()}
function spQcRender(animate){
  var e=spQcEventById(_spQcDrawer.eventId);
  if(!e){spQcUnmount();return}
  var host=document.getElementById('spQcHost');
  if(!host){host=document.createElement('div');host.id='spQcHost';document.body.appendChild(host)}
  host.innerHTML=spQcMaskHtml(!animate)+spQcDrawerHtml(e,!animate);
  var mask=host.querySelector('.sp-qc-mask');
  if(mask)mask.onclick=function(){window._spQcClose()};
  var close=host.querySelector('.sp-qc-close');
  if(animate&&close&&close.focus)close.focus({preventScroll:true});
}
/* 抽屉里的「去修改」只做跳转：关抽屉、回到画像详情、定位并高亮对应字段（画像只读，补录回业务系统） */
window._spQcEditHere=function(id,key){
  window._spQcClose();
  if(typeof navigateTo==='function')navigateTo('sp-patients');
  if(typeof window._spOpenDetail==='function')window._spOpenDetail(id);
  if(!key)return;
  var focusKey=key;
  if(key==='__modes'){
    /* 治疗方式六类合并项：落到第一个未记录的治疗方式字段，都记了就看第一类 */
    focusKey='mode0';
    var ev=spQcEventById(id);
    if(ev)for(var i=0;i<6;i++){if(spProfileRead(ev,'mode'+i).state==='missing'){focusKey='mode'+i;break}}
  }
  var prev=document.querySelectorAll('.sp-field-focus');
  Array.prototype.forEach.call(prev,function(x){x.classList.remove('sp-field-focus')});
  var el=document.querySelector('[data-profile-field="'+focusKey+'"]');
  if(!el)return;
  el.classList.add('sp-field-focus');
  if(el.scrollIntoView){try{el.scrollIntoView({block:'center',behavior:'smooth'})}catch(e){el.scrollIntoView()}}
};
function spQcMaskHtml(noanim){return '<div class="sp-qc-mask'+(noanim?' noanim':'')+'"></div>'}
/* ---- 极简质控弹窗（只读）：问题描述 → 处理建议 → 去处理 → 处理记录 ----
   本弹窗不直接改画像，也不写本地处理记录；点「去处理」跳到数据质控中心「偏差事件」，
   定位并打开该画像关联的偏差事件，在事件弹窗里提交修正。处理记录只取 QCC.db.corrections
   （提交修正后产生的修正日志，字段：事件编号 / 画像编号 / 偏差原因 / 修正前后值 / 验证结果 / 处理人 / 修正时间）。 */
function spQcV2Meta(e){
  return esc(spTumorName(e))+' · 报告卡 '+esc(spReportCardNo(e))+' · 统计截止 '+esc(spCutoff());
}
function spQcV2IssueOfMissing(r){
  var desc=r.key==='__modes'?r.label+'：'+r.hint:r.label+'未记录。'+r.hint;
  return {kind:'missing',key:r.key,label:r.label,type:r.type,derived:r.derived||'',desc:desc,advice:r.hint||'',item:r};
}
/* 当前最优先处理的问题：先看可直接补录的缺失字段，其次派生缺失项（只提示回源），最后是异常规则命中项。 */
function spQcV2Issue(e){
  var miss=spQcMissingFields(e);
  var editable=miss.filter(function(r){return !r.derived})[0];
  if(editable)return spQcV2IssueOfMissing(editable);
  if(miss.length)return spQcV2IssueOfMissing(miss[0]);
  var ab=spQcAbnormal(e)[0];
  if(ab)return {kind:'abnormal',key:ab.ruleId,label:ab.name,derived:'',
    desc:ab.name+'：'+ab.current+'。',advice:ab.suggest||'',item:ab};
  var vh=(window.SP_QC_API&&typeof window.SP_QC_API.issueOf==='function')?((window.SP_QC_API.issueOf(e.id)||{}).verify||[])[0]:null;
  if(vh)return {kind:'verify',key:vh.ruleId,label:vh.ruleName,derived:'',
    desc:vh.ruleName+'：'+(vh.current||'表达式成立')+'。',advice:vh.message||'',item:vh};
  return null;
}
/* ---- 处理记录：只取数据质控中心修正日志（同一画像） ---- */
function spQcV2HandleRows(e){
  var out=[],qcc=window.QCC,evs={};
  if(qcc&&qcc.db&&Array.isArray(qcc.db.events))qcc.db.events.forEach(function(x){if(x&&x.id)evs[x.id]=x});
  spQcProcessRows(e).forEach(function(c){
    var ev=evs[c.eventId]||{},ref=ev.recordRef||{};
    out.push({kind:'qcc',id:String(c.id||''),eventId:c.eventId||'',portraitId:ref.recordId||e.id,reason:c.reason||'',before:c.before,after:c.after,result:c.result||'待验证',by:c.by||'',at:c.at||''});
  });
  out.sort(function(a,b){return String(b.at||'').localeCompare(String(a.at||''))});
  return out;
}
function spQcV2Pair(before,after){
  before=before==null?'':String(before);after=after==null?'':String(after);
  if(before===after)return {old:'<span class="qc2-same">'+esc(before||'—')+'</span>',fresh:'<span class="qc2-same">'+esc(after||'—')+'</span>'};
  return {old:before?'<del class="qc2-old">'+esc(before)+'</del>':'—',fresh:after?'<ins class="qc2-new">'+esc(after)+'</ins>':'—'};
}
function spQcV2LogHtml(e){
  var rows=spQcV2HandleRows(e);
  if(!rows.length)return '<div class="qc2-empty">暂无处理记录，去「偏差事件」提交修正后在此留痕。</div>';
  var body=rows.map(function(r){
    var p=spQcV2Pair(r.before,r.after),res=String(r.result||'待验证'),cls=res==='通过'?'pass':res==='不通过'?'fail':'wait';
    return '<tr data-qc2-record="'+esc(r.id||'')+'">'+
      '<td class="qc2-c-eid">'+(r.eventId?'<span class="qc2-eid">'+esc(r.eventId)+'</span>':'<span class="qc2-dash">—</span>')+'</td>'+
      '<td class="qc2-c-pid">'+esc(r.portraitId||'—')+'</td>'+
      '<td class="qc2-c-rsn">'+esc(r.reason||'—')+'</td>'+
      '<td>'+p.old+'</td><td>'+p.fresh+'</td>'+
      '<td><span class="sp-qc-proc-res '+cls+'">'+esc(res)+'</span></td>'+
      '<td class="qc2-c-by">'+esc(r.by||'—')+'</td>'+
      '<td class="qc2-c-at">'+esc(r.at||'—')+'</td></tr>';
  }).join('');
  return '<div class="qc2-tw"><table class="qc2-table">'+
    '<colgroup><col style="width:126px"><col style="width:84px"><col><col style="width:148px"><col style="width:148px"><col style="width:86px"><col style="width:76px"><col style="width:146px"></colgroup>'+
    '<thead><tr><th>事件编号</th><th>画像编号</th><th>偏差原因</th><th>修正前值</th><th>修正后值</th><th>验证结果</th><th>处理人</th><th>修正时间</th></tr></thead>'+
    '<tbody>'+body+'</tbody></table></div>';
}
function spQcDrawerHtml(e,noanim){
  var it=spQcV2Issue(e),rows=spQcV2HandleRows(e);
  var desc=it?it.desc:'✓ 当前画像未发现需要补录的缺失字段、待处理的异常或未通过的采集核验规则。';
  var advice=it?(it.advice||'到原始记录核对后，在「偏差事件」中提交修正并重新校验。'):'';
  var adviceHtml=advice?'<section class="qc2-sec"><div class="qc2-hd">处理建议</div><p class="qc2-desc qc2-advice">'+esc(advice)+'</p></section>':'';
  var go='<div class="qc2-act"><div class="qc2-tip">'+(it?'该问题统一在「偏差事件」中修正，本弹窗只做校验和查看。':'当前画像未发现问题，可生成预警报告留档。')+'</div>'+
      '<div class="qc2-foot"><button type="button" class="btn btn-outline qc2-report" onclick="window._spQcGenReport()">生成预警报告</button>'+
      (it?'<button type="button" class="btn btn-primary qc2-go" onclick="window._spQcGoHandle()">去处理</button>':'')+'</div></div>';
  return '<div class="sp-qc-drawer sp-qc-v2'+(noanim?' noanim':'')+'" role="dialog" aria-modal="true" aria-label="数据质检与补录">'+
    '<div class="qc2-head"><div class="qc2-head-l"><div class="qc2-title">数据质检与补录 · '+esc(e.patient)+'</div>'+
      '<div class="qc2-sub">'+spQcV2Meta(e)+'</div></div>'+
      '<button type="button" class="sp-qc-close" onclick="window._spQcClose()" aria-label="关闭">×</button></div>'+
    '<div class="qc2-body">'+
      '<section class="qc2-sec"><div class="qc2-hd">问题描述</div><p class="qc2-desc">'+esc(desc)+'</p></section>'+
      adviceHtml+
      go+
      '<section class="qc2-sec"><div class="qc2-hd">处理记录<span class="qc2-n">'+rows.length+' 条</span></div>'+spQcV2LogHtml(e)+'</section>'+
    '</div></div>';
}
/* 找当前画像关联的偏差事件：先按「同记录 + 同问题」精确匹配（旧同步桥来源/规则扫描来源/画像字段），
   找不到再退回同一患者名下的偏差事件，优先可提交修正的「处理中 / 已升级」单据。 */
function spQcV2FindEvent(e,it){
  var qcc=window.QCC;
  if(!qcc||!qcc.db||!Array.isArray(qcc.db.events))return null;
  var pid=String(e.id||''),card=String(spReportCardNo(e)||'');
  var mine=qcc.db.events.filter(function(x){
    var ref=(x&&x.recordRef)||{};
    if(ref.recordId)return String(ref.recordId)===pid;
    return !!(card&&ref.cardNo&&String(ref.cardNo)===card);
  });
  if(!mine.length)return null;
  function actionable(x){return x&&(x.status==='处理中'||x.status==='已升级')}
  if(it){
    var key=String(it.key||''),kind=String(it.kind||'');
    /* 精确度分三档：旧同步桥「同问题键 + 同问题类型」最准；其次是采集核验规则按 ruleCode 命中；再次是画像字段映射 */
    var best=-1,exact=[];
    mine.forEach(function(x){
      var score=-1;
      if(x.sourceLane&&x.sourceRule&&String(x.sourceRule)===key&&(!kind||String(x.sourceLane)===kind))score=3;
      else if(x.ruleCode&&String(x.ruleCode)===key)score=2;
      else if(x.portraitField&&(String(x.portraitField)===key||(key==='__modes'&&/^mode\d$/.test(String(x.portraitField)))))score=1;
      if(score<0)return;
      if(score>best){best=score;exact=[x]}else if(score===best)exact.push(x);
    });
    if(exact.length)return exact.filter(actionable)[0]||exact[0];
  }
  return mine.filter(actionable)[0]||mine[0];
}
/* 只做跳转：关掉画像弹窗 → 数据质控中心「偏差事件」→ 定位并打开对应事件的处理弹窗 */
window._spQcGoHandle=function(){
  var e=spQcEventById(_spQcDrawer.eventId);
  if(!e||!_spQcDrawer.open)return;
  var qcc=window.QCC;
  if(!qcc||!qcc.db||typeof qcc.evOpen!=='function'){
    if(typeof toast==='function')toast('数据质控中心未加载，无法去处理');
    return;
  }
  var target=spQcV2FindEvent(e,spQcV2Issue(e));
  window._spQcClose();
  if(target){qcc.evOpen(target.id);return}
  if(typeof navigateTo==='function')navigateTo('qcc-events');
  if(typeof qcc.toast==='function')qcc.toast('未找到与该画像关联的偏差事件');
  else if(typeof toast==='function')toast('未找到与该画像关联的偏差事件');
};
/* ---- 生成预警报告：汇总当前画像的质控评分、问题明细与处理记录，导出可打印 HTML ---- */
window._spQcGenReport=function(){
  var e=spQcEventById(_spQcDrawer.eventId);
  if(!e)return;
  var qa=spQcAudit(e),score=spQcScoreOf(e),it=spQcV2Issue(e),rows=spQcV2HandleRows(e);
  var escFn=function(v){return esc(v==null?'':String(v))};
  function tr(cells){return '<tr>'+cells.map(function(c){return '<td>'+c+'</td>'}).join('')+'</tr>'}
  /* 问题明细：缺失 + 异常 + 采集核验规则命中 */
  var issues=[];
  qa.missing.forEach(function(m){issues.push({type:'缺失',level:'缺失',name:m.label,desc:m.hint,source:m.sourceLabel||''})});
  qa.abnormal.forEach(function(a){issues.push({type:'异常',level:a.level,name:a.name,desc:a.suggest||'',source:a.dim||''})});
  try{
    var itv=window.SP_QC_API&&window.SP_QC_API.issueOf?((window.SP_QC_API.issueOf(e.id)||{}).verify||[]):[];
    itv.forEach(function(v){issues.push({type:'采集核验',level:v.level||'警告',name:v.ruleName||v.ruleId,desc:v.message||'',source:v.field||''})});
  }catch(err){}
  var rank={'严重':3,'警告':2,'提示':1,'缺失':0};
  issues.sort(function(a,b){return (rank[b.level]||0)-(rank[a.level]||0)});
  var issueRows=issues.length?issues.map(function(x){
    var lvcls=x.level==='严重'?'bad':(x.level==='警告'?'warn':'info');
    return tr([escFn(x.type),'<span class="lv '+lvcls+'">'+escFn(x.level)+'</span>',escFn(x.name),escFn(x.desc),escFn(x.source)]);
  }).join(''):'<tr><td colspan="5" style="text-align:center;color:#64748b;padding:16px">未发现质控问题</td></tr>';
  var logRows=rows.length?rows.map(function(r){
    return tr([escFn(r.eventId),escFn(r.portraitId),escFn(r.reason),escFn(r.before)+' → '+escFn(r.after),escFn(r.result),escFn(r.by),escFn(r.at)]);
  }).join(''):'<tr><td colspan="7" style="text-align:center;color:#64748b;padding:16px">暂无处理记录</td></tr>';
  var advice=it?(it.advice||''):'';
  var now=spQcNow(),reportNo='QCR-'+String(e.id||'').replace(/[^0-9A-Za-z]/g,'')+'-'+now.replace(/[-: ]/g,'').slice(0,12);
  var html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>质控预警报告 · '+escFn(e.patient)+'</title>'+
    '<style>'+
    'body{font-family:"Microsoft YaHei",Arial,sans-serif;color:#1e293b;margin:32px;line-height:1.6}'+
    'h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 10px;padding-left:8px;border-left:4px solid #2563eb}'+
    '.sub{color:#64748b;font-size:12px;margin-bottom:18px}.meta{display:flex;gap:24px;flex-wrap:wrap;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;font-size:13px}'+
    '.meta b{color:#0f172a}.score{font-size:26px;font-weight:700}.score.good{color:#15803d}.score.mid{color:#b45309}.score.bad{color:#b91c1c}'+
    '.advice{background:#eff6ff;border:1px solid #dbeafe;color:#1e3a5f;border-radius:8px;padding:12px 16px;font-size:13px}'+
    'table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}th,td{border:1px solid #e2e8f0;padding:8px 10px;text-align:left;vertical-align:top}th{background:#f1f5f9;font-weight:600}'+
    '.lv{display:inline-block;padding:2px 8px;border-radius:10px;font-weight:600}.lv.bad{background:#fee2e2;color:#b91c1c}.lv.warn{background:#fef3c7;color:#b45309}.lv.info{background:#e0f2fe;color:#0369a1}'+
    '.foot{margin-top:28px;color:#94a3b8;font-size:11px;border-top:1px solid #e2e8f0;padding-top:10px}'+
    '@media print{body{margin:12mm}.noprint{display:none}}'+
    '</style></head><body>'+
    '<h1>质控预警报告</h1><div class="sub">报告编号 '+escFn(reportNo)+' · 生成时间 '+escFn(now)+'</div>'+
    '<div class="meta"><span>患者 <b>'+escFn(e.patient)+'</b></span><span>报告卡 <b>'+escFn(spReportCardNo(e))+'</b></span>'+
    '<span>MPL_ID <b>'+escFn(spMplId(e))+'</b></span><span>瘤种 <b>'+escFn(spTumorName(e))+'</b></span>'+
    '<span>统计截止 <b>'+escFn(spCutoff())+'</b></span><span>质控评分 <b class="score '+(score.cls==='adopted'?'good':score.cls==='pending'?'mid':'bad')+'">'+score.score+'</b></span></div>'+
    '<h2>一、质控概况</h2><div class="meta">'+
    '<span>发现问题 <b>'+qa.total+'</b> 项</span><span>严重 <b>'+qa.severe+'</b></span>'+
    '<span>缺失 <b>'+qa.missing.length+'</b></span><span>异常 <b>'+qa.abnormal.length+'</b></span>'+
    '<span>已补录/核对 <b>'+qa.supp+'</b></span></div>'+
    (advice?'<h2>二、处理建议</h2><div class="advice">'+escFn(advice)+'</div>':'')+
    '<h2>'+(advice?'三':'二')+'、问题明细</h2><table><thead><tr><th>类别</th><th>级别</th><th>问题</th><th>说明 / 建议</th><th>所属</th></tr></thead><tbody>'+issueRows+'</tbody></table>'+
    '<h2>'+(advice?'四':'三')+'、处理记录</h2><table><thead><tr><th>事件编号</th><th>画像编号</th><th>偏差原因</th><th>修正前 → 后</th><th>验证结果</th><th>处理人</th><th>时间</th></tr></thead><tbody>'+logRows+'</tbody></table>'+
    '<div class="foot">本报告由专科画像数据质检模块自动生成，仅反映统计截止日时点的画像数据质量，处理结论以偏差事件中心记录为准。'+
    '<span class="noprint"> · <a href="javascript:window.print()">打印 / 另存为 PDF</a></span></div></body></html>';
  var stamp=now.replace(/[-: ]/g,'').slice(0,14);
  spDownload('质控预警报告_'+e.patient+'_'+stamp+'.html',html);
  if(typeof toast==='function')toast('已生成质控预警报告：质控评分 '+score.score+'，问题 '+qa.total+' 项','success');
};
/* ===== 处理过程：只取数据质控中心「修正日志」里与本画像关联的记录 =====
   数据源是 QCC.db.corrections（按事件 recordRef.recordId 归到本瘤例），字段与修正日志一致：
   事件编号 / 偏差原因 / 修正前值 / 修正后值 / 验证结果 / 处理人 / 修正时间。
   QCC 模块未加载或无记录时返回空数组，由页面显示空态。 */
function spQcProcessRows(e){
  var qcc=window.QCC,out=[];
  if(!e||!qcc||!qcc.db||!Array.isArray(qcc.db.corrections))return out;
  var evs={},events=Array.isArray(qcc.db.events)?qcc.db.events:[];
  events.forEach(function(x){if(x&&x.id)evs[x.id]=x});
  var pid=String(e.id),card=String(spReportCardNo(e)||'');
  out=qcc.db.corrections.filter(function(c){
    var ev=c&&c.eventId?evs[c.eventId]:null,ref=(ev&&ev.recordRef)||{};
    if(ref.recordId)return String(ref.recordId)===pid;
    return !!(card&&ref.cardNo&&String(ref.cardNo)===card);
  });
  out.sort(function(a,b){return String(b&&b.at||'').localeCompare(String(a&&a.at||''))});
  return out;
}
function spQcProcessResultTag(r){
  var s=String(r||'待验证'),cls=s==='通过'?'pass':s==='不通过'?'fail':'wait';
  return '<span class="sp-qc-proc-res '+cls+'">'+esc(s)+'</span>';
}
function spQcProcessHtml(e){
  var rows=spQcProcessRows(e);
  var note='<div class="sp-qc-proc-note">处理过程取自数据质控中心的修正记录，仅列与本画像关联的偏差事件；「去修改」只定位到画像字段，实际修正请回到对应业务系统完成。</div>';
  if(!rows.length)return '<div class="sp-qc-empty">暂无处理记录。<br>本画像关联的偏差事件还没有提交过修正。</div>'+note;
  var body=rows.map(function(c){
    var before=c.before==null?'':String(c.before),after=c.after==null?'':String(c.after);
    var oldCell,newCell;
    if(before===after){
      oldCell='<span class="same">'+esc(before||'—')+'</span>';
      newCell='<span class="same">'+esc(after||'—')+'</span>';
    }else{
      oldCell=before?'<del class="old">'+esc(before)+'</del>':'—';
      newCell=after?'<ins class="new" style="text-decoration:none">'+esc(after)+'</ins>':'—';
    }
    return '<tr data-correction="'+esc(c.id||'')+'">'+
      '<td class="t">'+esc(c.eventId||'—')+'</td>'+
      '<td class="rsn">'+esc(c.reason||'—')+'</td>'+
      '<td>'+oldCell+'</td>'+
      '<td>'+newCell+'</td>'+
      '<td>'+spQcProcessResultTag(c.result)+'</td>'+
      '<td>'+esc(c.by||'—')+'</td>'+
      '<td class="at">'+esc(c.at||'—')+'</td>'+
      '</tr>';
  }).join('');
  return '<div class="sp-table-wrap"><table class="sp-qc-log sp-qc-proc"><thead><tr>'+
      '<th>事件编号</th><th>偏差原因</th><th>修正前值</th><th>修正后值</th><th>验证结果</th><th>处理人</th><th>修正时间</th>'+
    '</tr></thead><tbody>'+body+'</tbody></table></div>'+note;
}
function spQcBodyHtml(e,qa){
  if(_spQcDrawer.tab==='abnormal')return spQcAbnormalHtml(e);
  if(_spQcDrawer.tab==='log')return spQcLogHtml(e);
  if(_spQcDrawer.tab==='process')return spQcProcessHtml(e);
  return spQcMissingHtml(e);
}
function spQcMissingHtml(e){
  var list=spQcMissingFields(e);
  var html='<div class="sp-qc-legend">本抽屉只做校验和建议，不直接改画像。缺失项请到对应业务系统补录后重新校验；标注「推算/汇总」的字段需先修正源字段。</div>';
  if(!list.length){
    html+='<div class="sp-qc-empty">✓ 当前画像四块未发现缺失字段（观察时长、确诊至首治等派生项不计）。</div>';
  }else{
    var dims=['患者基础','肿瘤特征','诊疗过程','随访与结局'];
    dims.forEach(function(dim){
      var rows=list.filter(function(x){return x.dim===dim});
      if(!rows.length)return;
      html+='<div class="sp-qc-group"><div class="sp-qc-group-h">'+esc(dim)+'<span>（'+rows.length+'）</span></div>'+
        rows.map(function(r){
          var derived=r.derived?'<span class="sp-qc-tag info" title="'+esc(r.derived)+'">推算/汇总</span>':'';
          var op='<div class="ops"><button type="button" class="btn btn-primary btn-xs" onclick="window._spQcEditHere(\''+esc(e.id)+'\',\''+esc(r.key)+'\')">去修改</button></div>';
          return '<div class="sp-qc-item">'+
            '<span class="dot"></span><div class="b">'+
              '<div class="n">'+esc(r.label)+'<span class="sp-qc-tag info">'+esc(r.type)+'</span>'+derived+'</div>'+
              '<div class="s">建议：<span class="sug">'+esc(r.hint)+'</span><br>取数来源：<b>'+esc(r.sourceLabel)+'</b></div>'+
            '</div>'+op+
          '</div>';
        }).join('')+'</div>';
    });
  }
  var supp=spQcSuppList(e);
  if(supp.length){
    html+='<details class="sp-qc-supp-box"><summary style="cursor:pointer;font-size:var(--fs-xs);font-weight:700;color:var(--color-success-fg);margin:12px 0 6px">历史补录记录 '+supp.length+' 项（点击展开）</summary>'+
      supp.map(function(s){
        var f=spProfileField(s.key);
        return '<div class="sp-qc-item info" style="opacity:.9"><span class="dot"></span><div class="b"><div class="n">'+esc(f?f.label:s.key)+'<span class="sp-qc-tag supp">历史补录</span></div>'+
          '<div class="s">补录值：<b>'+esc(s.value)+'</b> · '+esc(s.at)+' · '+esc(s.by)+'</div></div>'+
          '<div class="ops"><button type="button" class="btn btn-ghost btn-xs" onclick="window._spQcRevert(\''+esc(s.key)+'\')">撤销</button></div></div>';
      }).join('')+'</details>';
  }
  return html;
}
function spQcAbnormalHtml(e){
  var list=spQcAbnormal(e);
  var html='';
  if(!list.length)html='<div class="sp-qc-empty">✓ 当前画像未发现异常值。<br>规则覆盖日期逻辑、分期与转移、治疗执行、分子标志物与死因一致性。</div>';
  else html=list.map(function(a){
    var lv=a.level==='严重'?'sev':a.level==='警告'?'warn':'info';
    var field=SP_QC_RULE_FIELD[a.ruleId];
    return '<div class="sp-qc-item '+lv+'">'+
      '<span class="dot"></span><div class="b">'+
        '<div class="n">'+esc(a.name)+'<span class="sp-qc-tag '+lv+'">'+esc(a.level)+'</span><span class="sp-qc-tag info">'+esc(a.ruleId)+'</span></div>'+
        '<div class="s">当前：<b>'+esc(a.current)+'</b><br>建议：<span class="sug">'+esc(a.suggest)+'</span></div>'+
      '</div>'+
      '<div class="ops">'+(field?'<button type="button" class="btn btn-primary btn-xs" onclick="window._spQcEditHere(\''+esc(e.id)+'\',\''+esc(field)+'\')">去修改</button>':'')+
        '<button type="button" class="btn btn-ghost btn-xs" onclick="window._spQcIgnore(\''+esc(a.ruleId)+'\')">已核对</button></div>'+
    '</div>';
  }).join('');
  var ignored=spQcIgnoredRules(e);
  if(ignored.length){
    html+='<details style="margin-top:10px"><summary style="cursor:pointer;font-size:var(--fs-xs);color:var(--color-text-muted)">已核对 '+ignored.length+' 项（不再提醒，可撤销）</summary>'+
      ignored.map(function(r){
        return '<div class="sp-qc-item" style="opacity:.7"><span class="dot" style="background:var(--color-success-solid)"></span><div class="b"><div class="n">'+esc(r.name)+'<span class="sp-qc-tag supp">已核对</span></div><div class="s">'+esc(r.id)+' · 人工确认无需处理</div></div>'+
          '<div class="ops"><button type="button" class="btn btn-ghost btn-xs" onclick="window._spQcUnignore(\''+esc(r.id)+'\')">撤销核对</button></div></div>';
      }).join('')+'</details>';
  }
  return html;
}
function spQcLogHtml(e){
  var lg=_spQcDrawer.log,rows=spQcLogQuery(lg);
  var actionOpts='<option value="">全部操作</option>'+SP_QC_ACTIONS.map(function(a){return '<option value="'+esc(a)+'"'+(lg.action===a?' selected':'')+'>'+esc(a)+'</option>'}).join('');
  var body=rows.map(function(it){
    var before=it.before||'—',after=it.after||'—';
    var chg=it.before||it.after?'<span class="chg">'+esc(before)+'<i>→</i>'+esc(after)+'</span>':'—';
    return '<tr><td class="t">'+esc(it.at)+'</td><td>'+esc(it.action)+'</td>'+
      '<td>'+esc(it.patient||'—')+'<br><span style="color:var(--color-text-muted);font-size:11px">'+esc(it.tumor||'')+' · '+esc(it.field||'')+'</span></td>'+
      '<td>'+chg+'</td><td>'+esc(it.note||'')+'<br><span style="color:var(--color-text-muted);font-size:11px">'+esc(it.by||'')+'</span></td></tr>';
  }).join('');
  return '<div class="sp-qc-filter">'+
      '<div class="fg"><label>关键字</label><input id="spQcLogQ" value="'+esc(lg.q)+'" placeholder="患者 / 字段 / 变更内容"></div>'+
      '<div class="fg"><label>操作类型</label><select id="spQcLogAction">'+actionOpts+'</select></div>'+
      '<div class="fg"><label>开始日期</label><input type="date" id="spQcLogFrom" value="'+esc(lg.from)+'"></div>'+
      '<div class="fg"><label>结束日期</label><input type="date" id="spQcLogTo" value="'+esc(lg.to)+'"></div>'+
      '<div class="acts"><button type="button" class="btn btn-ghost btn-sm" onclick="window._spQcLogReset()">重置</button>'+
        '<button type="button" class="btn btn-primary btn-sm" onclick="window._spQcLogSearch()">查询</button></div>'+
    '</div>'+
    '<div class="sp-table-wrap"><table class="sp-qc-log"><thead><tr><th>时间</th><th>操作</th><th>患者 / 字段</th><th>变更</th><th>说明</th></tr></thead><tbody>'+
      (body||'<tr><td colspan="5" style="text-align:center;color:var(--color-text-muted);padding:26px 0">暂无符合条件的操作日志</td></tr>')+
    '</tbody></table></div>'+
    '<div style="display:flex;justify-content:flex-end;margin-top:10px"><button type="button" class="btn btn-outline btn-sm" onclick="window._spQcLogExport()">导出当前查询结果 CSV</button></div>';
}

window._spQcTab=function(t){
  if(['missing','abnormal','log','process'].indexOf(t)<0)return;
  _spQcDrawer.tab=t;spQcRender(false);
};
window._spQcRevert=function(key){
  var e=spQcEventById(_spQcDrawer.eventId);if(!e)return;
  var f=spProfileField(key),supp=spQcSuppOf(e,key);
  if(!supp)return;
  if(!spQcSuppClear(e,key)){/* 存储不可用时仍清内存覆盖层 */}
  var log=spQcLogPush({action:'撤销补录',patient:e.patient,eventId:e.id,tumor:spReportCardNo(e),field:f?f.label:key,
    before:supp.value,after:'（恢复原始记录）',note:'撤销人工补录'});
  spAutoSnapshotForChange(e,log);
  _spQcDrawer.form=null;
  spQcRender(false);spRefresh();
  if(typeof toast==='function')toast('已撤销补录，字段恢复原始记录');
};
window._spQcIgnore=function(ruleId){
  var e=spQcEventById(_spQcDrawer.eventId);if(!e)return;
  var rule=SP_QC_RULES.filter(function(x){return x.id===ruleId})[0];
  spQcIgnoreSet(e,ruleId);
  var log=spQcLogPush({action:'核对确认',patient:e.patient,eventId:e.id,tumor:spReportCardNo(e),field:rule?rule.name:ruleId,
    before:'待处理',after:'已核对',note:'人工确认异常项无需处理，不再提醒'});
  spAutoSnapshotForChange(e,log);
  spQcRender(false);spRefresh();
  if(typeof toast==='function')toast('已标记核对，该项不再提醒');
};
window._spQcUnignore=function(ruleId){
  var e=spQcEventById(_spQcDrawer.eventId);if(!e)return;
  var rule=SP_QC_RULES.filter(function(x){return x.id===ruleId})[0];
  spQcIgnoreClear(e,ruleId);
  var log=spQcLogPush({action:'撤销核对',patient:e.patient,eventId:e.id,tumor:spReportCardNo(e),field:rule?rule.name:ruleId,
    before:'已核对',after:'恢复提醒',note:'撤销人工核对标记'});
  spAutoSnapshotForChange(e,log);
  spQcRender(false);spRefresh();
};
window._spQcLogSearch=function(){
  function v(id){var el=document.getElementById(id);return el?String(el.value||'').trim():''}
  _spQcDrawer.log={q:v('spQcLogQ'),action:v('spQcLogAction'),from:v('spQcLogFrom'),to:v('spQcLogTo')};
  _spQcDrawer.tab='log';spQcRender(false);
};
window._spQcLogReset=function(){
  _spQcDrawer.log={q:'',action:'',from:'',to:''};spQcRender(false);
};
window._spQcLogExport=function(){
  var rows=spQcLogQuery(_spQcDrawer.log);
  if(!rows.length){if(typeof toast==='function')toast('当前查询结果为空，无需导出','error');return}
  var head=['时间','操作','操作人','患者','报告卡','字段','变更前','变更后','说明'];
  var csv=[head].concat(rows.map(function(it){return [it.at,it.action,it.by,it.patient,it.tumor,it.field,it.before,it.after,it.note]}))
    .map(function(r){return r.map(function(v){return '"'+String(v==null?'':v).replace(/"/g,'""')+'"'}).join(',')}).join('\r\n');
  var blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8;'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='画像质检操作日志_'+spQcToday()+'.csv';a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href)},4000);
  if(typeof toast==='function')toast('已导出 '+rows.length+' 条操作日志');
};
function spFieldBands(key){
  return key==='age'?['0–39 岁','40–49 岁','50–59 岁','60–69 岁','70 岁及以上']:key==='diag_to_treat'?['0–7 天','8–14 天','15–30 天','超过 30 天']:['不足 6 个月','6–11.9 个月','12–23.9 个月','24 个月及以上'];
}
function spFieldSummary(list,key){
  var f=spProfileField(key),rows=spUnique(list,spTumorKey).map(function(e){return {event:e,events:[e],result:spProfileRead(e,key)}});
  if(f.unit==='患者'){
    var by=new Map();rows.forEach(function(r){var k=spPatientKey(r.event);if(!by.has(k))by.set(k,[]);by.get(k).push(r)});
    rows=Array.from(by.values()).map(function(group){
      var values=Array.from(new Set(group.map(function(r){return JSON.stringify(Array.isArray(r.result.value)?r.result.value.slice().sort():r.result.value)})));
      return {event:group[0].event,events:group.map(function(r){return r.event}),result:values.length>1?{value:null,text:'多瘤例记录不一致',state:'conflict'}:group[0].result};
    });
  }
  var buckets=new Map(),valid=0,missing=0,na=0,conflict=0,numbers=[];
  rows.forEach(function(row){
    var r=row.result;
    if(r.state==='valid')valid++;else if(r.state==='na')na++;else if(r.state==='conflict')conflict++;else missing++;
    if(r.state==='valid'&&f.kind==='number')numbers.push(r.value);
    var labels=r.state!=='valid'?[r.text]:f.kind==='multiple'?r.value:[f.kind==='date'?r.value.slice(0,7):f.kind==='number'?(key==='age'?r.value<40?'0–39 岁':r.value<50?'40–49 岁':r.value<60?'50–59 岁':r.value<70?'60–69 岁':'70 岁及以上':key==='diag_to_treat'?r.value<=7?'0–7 天':r.value<=14?'8–14 天':r.value<=30?'15–30 天':'超过 30 天':r.value<6?'不足 6 个月':r.value<12?'6–11.9 个月':r.value<24?'12–23.9 个月':'24 个月及以上'):r.text];
    row.buckets=labels;
    labels.forEach(function(label){if(!buckets.has(label))buckets.set(label,{label:label,count:0,state:r.state});buckets.get(label).count++});
  });
  var bands=spFieldBands(key);
  return {field:f,rows:rows,total:rows.length,valid:valid,missing:missing,na:na,conflict:conflict,median:spMedian(numbers),buckets:Array.from(buckets.values()).sort(function(a,b){return (a.state==='valid'?0:1)-(b.state==='valid'?0:1)||(f.kind==='date'?a.label.localeCompare(b.label):f.kind==='number'?bands.indexOf(a.label)-bands.indexOf(b.label):b.count-a.count)})};
}
/* ---- 兼容既有指标消费者的字段字典 ----
   label/dim 用于明细表「画像字段」列，src 为该字段在业务系统中的取数来源 ---- */
var SP_PORTRAIT_FIELDS={
 empi:{label:'患者主索引/脱敏身份证',dim:'患者基础',src:'患者主索引'},
 sex:{label:'性别',dim:'患者基础',src:'患者主索引/报告卡'},
 birth:{label:'出生日期（推导确诊时年龄）',dim:'患者基础',src:'患者主索引'},
 region:{label:'户籍地（区县/地市）',dim:'患者基础',src:'报告卡'},
 hospital:{label:'实际就诊医院',dim:'患者基础',src:'门急诊/住院/治疗执行记录'},
 insurance:{label:'医保类型',dim:'患者基础',src:'医保结算数据'},
 screen:{label:'筛查记录（项目/机构/时间/结果）',dim:'患者基础',src:'筛查管理数据'},
 site:{label:'原发部位/病理类型',dim:'肿瘤特征',src:'报告卡/病理报告'},
 tumor:{label:'患者主索引 + 原发肿瘤/瘤例标识',dim:'肿瘤特征',src:'报告卡主卡/瘤例标识'},
 code:{label:'ICD-10/ICD-O-3 编码与分级',dim:'肿瘤特征',src:'报告卡/病理报告'},
 stage:{label:'分期期别',dim:'肿瘤特征',src:'分期记录'},
 diagDate:{label:'确诊日期',dim:'肿瘤特征',src:'报告卡'},
 diagBasis:{label:'诊断依据',dim:'肿瘤特征',src:'报告卡/病理报告'},
 treat:{label:'治疗执行记录（六类方式/执行日期/执行机构）',dim:'诊疗过程',src:'手术/放疗/药物治疗执行记录'},
 mdt:{label:'MDT 会诊记录',dim:'诊疗过程',src:'MDT 与转诊管理'},
 referral:{label:'治疗机构变化',dim:'诊疗过程',src:'治疗执行记录（患者级时间序列自动生成）'},
 vital:{label:'生存状态',dim:'随访与结局',src:'随访与死亡登记'},
 lastfu:{label:'末次随访日期 / 随访状态',dim:'随访与结局',src:'随访管理数据'},
 death:{label:'死亡日期与死因',dim:'随访与结局',src:'随访与死亡登记'}
};
/* 指标 → 画像字段：未在此登记的指标不得出现在汇总页与导出文件中 */
var SP_METRIC_FIELD={
 patients:'empi',tumors:'tumor',periodDiagnosed:'diagDate',active:'lastfu',alive:'vital',dead:'death',
 lost:'lastfu',vitalUnknown:'vital',early:'stage',late:'stage',stageMissing:'stage',screen:'screen',basis:'diagBasis',
 mdt:'mdt',referral:'referral',started:'treat',combo:'treat',
 mode0:'treat',mode1:'treat',mode2:'treat',mode3:'treat',mode4:'treat',mode5:'treat',
 follow:'lastfu',lostRatio:'lastfu',local:'hospital',cross:'hospital',knownAlive:'vital',
 treatOut:'referral',treatCrossCity:'referral',treatCrossProvince:'referral',
 complete:'empi',dateConflicts:'treat'
};
/* 画像未采集字段：只列缺口与受影响指标，一律不生成数值 */
var SP_GAP_FIELDS=[
 {field:'历史首次确诊日期',src:'需历史恶性肿瘤确诊记录（画像未采集）',affect:'首次新确诊患者数'},
 {field:'随访任务与完成证据',src:'随访管理数据-随访任务表（未接入）',affect:'按期随访完成率'},
 {field:'在管状态',src:'随访管理数据-管理状态字段（未采集）',affect:'随访在管患者数'},
 {field:'既往史',src:'报告卡（画像未采集）',affect:'既往史构成'},
 {field:'症状',src:'门急诊/入院记录（画像未采集）',affect:'症状记录状态'},
 {field:'ECOG 体能评分',src:'病程记录（画像未采集）',affect:'体能状态分层'},
 {field:'营养风险筛查',src:'营养评估记录（画像未采集）',affect:'营养风险分层'},
 {field:'RECIST 疗效评价',src:'影像/病程记录（画像未采集）',affect:'疾病评价构成'},
 {field:'复发/进展/转移评价',src:'随访与病程记录（画像未采集）',affect:'复发、进展、转移记录占比'},
 {field:'姑息/安宁疗护阶段',src:'病程与支持治疗记录（画像未采集）',affect:'姑息与安宁疗护记录占比'},
 {field:'初诊远处转移标志',src:'分期记录（可由 M1 判定，未单列字段）',affect:'初诊远处转移占比'},
 {field:'既往外省诊疗标志',src:'转院记录（可判跨省转诊，未单列字段）',affect:'既往外省诊疗占比'},
 {field:'发现途径',src:'筛查/门诊记录（画像未采集）',affect:'发现途径构成'},
  {field:'随访时间到事件序列',src:'随访与死亡登记（未接入）',affect:'1/3/5 年生存率'},
 {field:'治疗周期与不良反应分级',src:'病程/医嘱（未接入）',affect:'治疗完成率、不良反应发生率'}
];
function spFieldOf(id){var k=SP_METRIC_FIELD[id],f=k?SP_PORTRAIT_FIELDS[k]:null;return f||{label:'—',dim:'—',src:'—'}}
/* ---- 指标口径与达标线：对齐《卫健领导关注指标总表》中标注「画像已有」的指标 ----
   dir:'up' 越高越好 / 'down' 越低越好；target 为参考基准（取自指标总表）；
   判定：达标 / 预警（偏离基准但未越过警戒线）/ 未达标 / 无基准；无基准指标只报值不判达标 ---- */
var SP_METRIC_KPI={};
/* 达标判定：返回 {state,label,tone}；无基准返回 neutral */
function spKpiJudge(id,m){
  var cfg=SP_METRIC_KPI[id];
  if(!cfg||m.value===null||cfg.target===null)return {state:'',label:'',tone:''};
  var v=m.value,ok=cfg.dir==='up'?v>=cfg.target:v<=cfg.target;
  if(ok)return {state:'pass',label:'达标',tone:'success'};
  /* 警戒线：向上指标低于基准 20% 及以上、向下指标高于基准 50% 及以上判未达标，其间为预警 */
  var gap=cfg.dir==='up'?(cfg.target-v)/cfg.target:(v-cfg.target)/cfg.target;
  return gap>=0.2?{state:'fail',label:'未达标',tone:'danger'}:{state:'warn',label:'预警',tone:'caution'};
}
/* 指标卡：值 + 达标状态 + 基准 + 有效分母，带 hover 口径与画像字段 */
function spKpiCard(agg,id){
  var m=agg.metrics[id],j=spKpiJudge(id,m),cfg=SP_METRIC_KPI[id]||{};
  var action=m.value!==null&&m.ids.length?' onclick="window._spMetricPatients(\''+id+'\')" tabindex="0" role="button" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();window._spMetricPatients(\''+id+'\')}"':'';
  return '<div class="sp-kpi'+(action?' sp-kpi-action':'')+'"'+action+' title="'+esc((cfg.kpi||m.name)+'｜口径：'+m.definition+'；画像字段：'+m.field+'（'+m.fieldSrc+'）'+(cfg.ref?'；来源：'+cfg.ref:''))+'">'+
    '<div class="sp-kpi-k"><span class="sp-kpi-k-t">'+esc(cfg.kpi||m.name)+'</span>'+(j.label?'<span class="sp-kpi-tag sp-kpi-'+j.tone+'">'+j.label+'</span>':'')+'</div>'+
    '<div class="sp-kpi-v">'+(m.value===null?'—':spNumber(m.value))+(m.value===null?'':'<em>'+m.unit+'</em>')+'</div>'+
    '<div class="sp-kpi-sub">'+esc(spMetricEvidence(m))+'</div>'+
    '<div class="sp-kpi-sub">基准 '+(cfg.targetText?esc(cfg.targetText):'—')+'</div></div>';
}
/* 治疗机构变化为患者级事实；群体统计沿用截止日，详情显示截至今天的患者全部治疗。 */
function spInstitutionChanges(e,cutoff){
 var rows=[],tumors=spPatientTumors(e);
 if(!tumors.length&&e)tumors=[e];
 tumors.forEach(function(t){rows=rows.concat(spTreatmentRows(t))});
 return window.SPTransfers?window.SPTransfers.derive(rows,cutoff||spCutoff()):{records:[],changes:[],pending:[],state:null};
}
/* 单个瘤例的治疗执行记录行：确诊前、死亡后的记录不计；患者专科画像按瘤例判治疗去向时与机构变化共用同一套记录范围 */
function spTreatmentRows(t){
 var rows=[];
 (t.treatments||[]).concat(t.treatmentVisits||[]).forEach(function(r){
  var executed=spDate(String(r.executedAt||r.date||r.start||'').slice(0,10)),diagnosis=spDiagnosisDate(t),death=spDate(t.deathDate);
  if(executed&&((diagnosis&&executed<diagnosis)||(death&&executed>death)))return;
  rows.push({id:r.recordId||r.id,source:r.source||'治疗执行记录',date:r.executedAt||r.date||r.start,
   hospital:r.hospital,hospitalCode:r.hospitalCode,mode:r.mode,plan:r.plan,status:r.status,tumorId:t.id,tumorName:spTumorName(t)});
 });
 return rows;
}
function spReferralState(e){return spInstitutionChanges(e,spCutoff()).state}
/* ===================== 转出治疗（患者级，按治疗执行机构所在地判定） =====================
   一个患者本人全部瘤例的治疗执行记录合并判断：只要有一条记录的机构所在地市与户籍地市不同，即计入转出治疗。
   跨市与跨省互斥归类——有跨省记录的患者只计入跨省，不同时进两个数，所以 转出治疗 = 跨市 + 跨省。
   记录范围与「治疗机构变化」共用同一套（确诊前、死亡后、截止日之后的记录不计）。
   判定不出来的三种情况分开记：户籍地市未记录（nohome）、没有治疗记录（none）、机构不在字典里（unmapped）。
   曾在市外治疗的患者，末次市外治疗机构所在地记入 dest（去向）；跨省的去向是省份，跨市的去向是地市。 */
function spTreatOutClass(e){
  var home=e.city,rows=[],tumors=spPatientTumors(e),known=[],unknown=0,out,province,last;
  if(!spKnown(home))return {state:'unknown',reason:'nohome'};
  tumors.forEach(function(t){rows=rows.concat(spTreatmentRows(t))});
  if(!rows.length)return {state:'unknown',reason:'none'};
  rows.forEach(function(r){var p=spHospPlace(r.hospital);if(p)known.push(p);else unknown++});
  if(!known.length)return {state:'unknown',reason:'unmapped'};
  out=known.filter(function(p){return p.city!==home||p.province!==SP_HOME_PROVINCE});
  if(!out.length)return {state:'local',partial:unknown>0};
  province=out.some(function(p){return p.province!==SP_HOME_PROVINCE});
  last=out[out.length-1];
  return {state:province?'crossProvince':'crossCity',dest:last.province!==SP_HOME_PROVINCE?last.province:last.city,partial:unknown>0};
}
function spAgg(list){
  list=spUnique(list||[],spTumorKey);
  var persons=spPersons(list),n=list.length,pn=persons.length,metrics={};
  function count(id,name,value,unit,definition,predicate,rows){
    var m={id:id,name:name,value:value,numerator:value,denominator:null,unknown:0,notApplicable:0,unit:unit,
      statisticalUnit:unit==='人'?'患者':'瘤例',definition:definition,status:value===null?'未接入':'可计算',
      ids:predicate?(rows||persons).filter(predicate).map(function(e){return e.id}).filter(spKnown):[]};
    metrics[id]=m;return m;
  }
  function ratio(id,name,rows,judge,definition,unit){
    var yes=[],unknown=0,na=0,known=0;
    rows.forEach(function(e){
      var v=judge(e);
      if(v==='不适用'){na++;return}
      if(v===null||v===undefined){unknown++;return}
      known++;if(v===true)yes.push(e);
    });
    var m={id:id,name:name,value:known?+(yes.length/known*100).toFixed(1):null,numerator:yes.length,denominator:known,
      unknown:unknown,notApplicable:na,unit:'%',statisticalUnit:unit||'瘤例',definition:definition,
      status:known?'可计算':'有效数据不足',ids:yes.map(function(e){return e.id}).filter(spKnown)};
    metrics[id]=m;return m;
  }
  function recordedBool(key,dates){return function(e){return spBool(spRecordValue(e,key,dates))}}
  var alive=persons.filter(function(e){return /^存活/.test(spVital(e))}).length;
  var dead=persons.filter(function(e){return spVital(e)==='死亡'}).length;
  var lost=persons.filter(function(e){return spLost(e)===true&&spVital(e)!=='死亡'}).length;
  /* 在管 = 画像「随访工作状态」为随访中，且生存状态已知存活、未失访；不引入画像外字段 */
  var active=function(e){return /^存活/.test(spVital(e))&&spLost(e)===false&&e.followStatus==='随访中'};
  count('patients','纳入患者数',pn,'人','统一患者标识去重',function(){return true});
  count('tumors','纳入瘤例数',n,'例','患者标识 + 原发肿瘤/记录标识去重',function(){return true},list);
  var from=(_spScope&&_spScope.from)||spCutoff().slice(0,4)+'-01-01',to=(_spScope&&_spScope.to)||spCutoff();
  var period=function(e){return list.some(function(t){var d=spDiagnosisDate(t);return spPatientKey(t)===spPatientKey(e)&&!!d&&d>=from&&d<=to})};
  count('periodDiagnosed','期内确诊记录患者数',persons.filter(period).length,'人','当前记录确诊日期在 '+from+' 至 '+to,period);
  count('active','随访在管存活患者',persons.filter(active).length,'人','已知存活、未失访且随访工作状态为随访中',active);
  count('alive','已知存活患者',alive,'人','截止日前有效末次随访明确存活',function(e){return /^存活/.test(spVital(e))});
  count('dead','已登记死亡患者',dead,'人','有效死亡日期不晚于截止日',function(e){return spVital(e)==='死亡'});
  count('lost','失访记录患者',lost,'人','明确失访记录且未死亡结案',function(e){return spLost(e)===true&&spVital(e)!=='死亡'});
  count('vitalUnknown','生存状态不详患者',pn-alive-dead,'人','无可用时点或生存状态不详',function(e){return spVital(e)==='不详'});
  ratio('early','记录早期分期占比',list,function(e){var s=spStage(e);return s==='不适用'?s:s==='不详'?null:spEarly(e)},'I/II期 / 已知且适用的分期瘤例');
  ratio('late','记录 IV 期占比',list,function(e){var s=spStage(e);return s==='不适用'?s:s==='不详'?null:spLate(e)},'IV期 / 已知且适用的分期瘤例');
  /* 兼容历史调用的期别缺失统计；实际 TNM 字段统计由 spFieldSummary 提供。 */
  ratio('stageMissing','分期期别未记录占比',list,function(e){var s=spStage(e);return s==='不适用'?'不适用':(s==='不详'?true:false)},'无有效分期瘤例 / 全部纳入瘤例');
  ratio('screen','队列筛查记录覆盖',persons,function(e){return spScreenStatus(e)==='有筛查记录'},'有筛查记录患者 / 纳入患者','患者');
  ratio('basis','病理学诊断记录占比',list,function(e){var v=spDiagBasisType(e);return v==='不详'?null:v==='病理学诊断'},'有明确病理/活检依据 / 诊断依据已知瘤例');
  ratio('mdt','MDT 记录占比',list,recordedBool('mdt',['mdtRecordedDate','mdtDate']),'截止日前MDT明确为是 / MDT字段已知瘤例');
  ratio('referral','治疗机构变化患者占比',persons,function(e){return spReferralState(e)},'截至统计日有治疗机构变化的患者 / 治疗机构变化状态可判定患者（按患者去重）','患者');
  ratio('started','治疗启动记录覆盖',list,function(e){return spTreatmentEntries(e).length>0||(!Array.isArray(e.treatments)&&spTreatmentModes(e).length>0)},'有有效且截止日前的治疗开始记录 / 纳入瘤例');
  ratio('combo','多方式治疗记录占比',list,function(e){var a=spTreatmentModes(e);return a.length?a.length>=2:null},'至少两种不同治疗类别 / 有有效治疗方式的瘤例');
  /* 治疗方式按画像六类口径：手术/放疗/化疗/靶向/免疫/内分泌；介入等不属六类，不参与占比 */
  SP_MODES.forEach(function(mode,i){
    ratio('mode'+i,mode+'记录占比',list,function(e){var state=spModeState(e,mode);return state==='有'?true:state==='明确无'?false:null},'有该方式记录 / 该方式明确为有或无的瘤例');
  });
  ratio('follow','随访日期记录覆盖',persons,function(e){var d=spDate(e.lastFu),diag=spDiagnosisDate(e);return !!d&&d<=spCutoff()&&(!diag||d>=diag)},'有有效末次随访日期 / 纳入患者','患者');
  ratio('lostRatio','失访记录患者占比',persons,function(e){return spVital(e)==='死亡'?'不适用':spLost(e)},'明确失访 / 非死亡且失访状态已知患者','患者');
  ratio('local','市域内就诊记录占比',list,function(e){var s=spGeoClass(e);return s==='不详'?null:s==='市域内'},'现就诊医院与户籍地市相同 / 两地市均可判定瘤例');
  ratio('cross','跨市就诊记录占比',list,function(e){var s=spGeoClass(e);return s==='不详'?null:s==='跨市'},'现就诊医院与户籍地市不同 / 两地市均可判定瘤例');
  /* 转出治疗三项（患者级）：按治疗执行机构所在地与户籍地市比较；跨市与跨省互斥归类，合计即转出治疗。
     每个患者只判一次，三项共用同一份判定结果，避免同一个人算出两种归类。 */
  var outClass=new Map();persons.forEach(function(e){outClass.set(e,spTreatOutClass(e))});
  var outJudge=function(e){var c=outClass.get(e);return c.state==='unknown'?null:c.state!=='local'};
  var outCity=function(e){var c=outClass.get(e);return c.state==='unknown'?null:c.state==='crossCity'};
  var outProvince=function(e){var c=outClass.get(e);return c.state==='unknown'?null:c.state==='crossProvince'};
  ratio('treatOut','转出治疗患者占比',persons,outJudge,
    '治疗执行机构所在地市与户籍地市不同的患者 / 治疗去向可判定患者（跨市 + 跨省）','患者');
  ratio('treatCrossCity','跨市治疗患者占比',persons,outCity,
    '治疗执行机构在江西省内、且所在地市与户籍地市不同的患者 / 治疗去向可判定患者','患者');
  ratio('treatCrossProvince','跨省治疗患者占比',persons,outProvince,
    '治疗执行机构所在省不是江西省的患者 / 治疗去向可判定患者','患者');
  ratio('knownAlive','已知状态中存活占比',persons,function(e){var v=spVital(e);return v==='不详'?null:v!=='死亡'},'已知存活 / 生存状态已知患者；非生存率','患者');
  ratio('complete','关键字段完整患者比例',persons,function(e){
    return list.filter(function(t){return spPatientKey(t)===spPatientKey(e)}).every(function(t){return spCoreChecks(t).every(function(c){return c.ok})});
  },'本人全部瘤例的适用关键字段均有效 / 纳入患者','患者');
  /* 随访任务表不在画像字段内：按期随访完成率不做估算，仅在缺口清单中列明 */
  var ages=persons.map(spAge).filter(function(v){return v!==null});
  var conflicts=list.filter(function(e){
    var a=spInterval(e,'firstDate','diagDate'),b=spInterval(e,'diagDate','tTreat'),first=spFirstTreat(e),death=spDate(e.deathDate);
    var diag=spDiagnosisDate(e);
    var invalid=(Array.isArray(e.treatments)?e.treatments:[]).some(function(t){
      var d=spDate(t.start)||spDate(t.date);
      return d&&d<=spCutoff()&&((diag&&d<diag)||(death&&d>death));
    });
    return a.status==='日期冲突'||b.status==='日期冲突'||invalid||!!(death&&first&&first<=spCutoff()&&first>death);
  });
  count('dateConflicts','诊疗日期冲突瘤例',conflicts.length,'例','首诊、确诊、首治顺序倒挂或截止日前治疗发生于确诊前/死亡后',function(e){return conflicts.indexOf(e)>=0},list);
  /* 每个指标挂上对应画像字段与取数来源，明细表/CSV 与页面共用同一份溯源信息 */
  Object.keys(SP_METRIC_FIELD).forEach(function(id){
    var m=metrics[id];if(!m)return;
    var f=SP_PORTRAIT_FIELDS[SP_METRIC_FIELD[id]];
    m.field=f.label;m.fieldDim=f.dim;m.fieldSrc=f.src;
  });
  return {total:pn,tumorTotal:n,persons:persons,list:list,metrics:metrics,alive:alive,dead:dead,lost:lost,active:metrics.active.value,
    male:persons.filter(function(e){return e.sex==='男'}).length,female:persons.filter(function(e){return e.sex==='女'}).length,
    medianAge:spMedian(ages),ageUnknown:pn-ages.length,newYear:metrics.periodDiagnosed.value,
    earlyRate:metrics.early.value,lateRate:metrics.late.value,mdtRate:metrics.mdt.value,comboRate:metrics.combo.value,
    crossCityRate:metrics.cross.value,localTreatRate:metrics.local.value,
    surgeryRate:metrics.mode0.value,radioRate:metrics.mode1.value,chemoRate:metrics.mode2.value,targetRate:metrics.mode3.value,
    immunoRate:metrics.mode4.value,endocrineRate:metrics.mode5.value,
    referralRate:metrics.referral.value,fuRate:metrics.follow.value,lostRate:metrics.lostRatio.value,
    deathRate:pn?+(dead/pn*100).toFixed(1):null,effSurvival:metrics.knownAlive.value};
}
function spCoreChecks(e){
  var vital=spProfileRead(e,'vital'),first=spFirstTreat(e);
  return [
    {name:'患者标识',ok:spKnown(e.empi||e.patientId||e.idNo)},
    {name:'性别',ok:spProfileRead(e,'sex').state==='valid'},
    {name:'出生日期',ok:spAge(e)!==null},
    {name:'户籍地市',ok:spKnown(e.city)},
    {name:'就诊医院',ok:spKnown(e.hospital)},
    /* 与画像字段同口径：补录值经 spProfileRead 生效，完整度评分随补录更新 */
    {name:'确诊日期',ok:spProfileRead(e,'diagdate').state==='valid'},
    {name:'瘤种',ok:spKnown(e.site)},
    {name:'诊断依据',ok:['valid','na'].indexOf(spProfileRead(e,'diag_basis').state)>=0},
    {name:'分期记录',ok:['valid','na'].indexOf(spProfileRead(e,'stage').state)>=0},
    {name:'治疗状态',ok:!!(spTreatmentModes(e).length||spKnown(e.treatmentStatus))&&(!first||spInterval(e,'diagDate','tTreat').value!==null)},
    {name:'随访日期',ok:spProfileRead(e,'lastfu').state==='valid'},
    {name:'生存状态',ok:vital.state==='valid'},
    {name:'死亡日期与死因',ok:vital.text!=='死亡'||(spProfileRead(e,'deathdate').state==='valid'&&spProfileRead(e,'death').state==='valid')}
  ];
}
function spAgeDist(list){
  list=spPersons(list);
  var groups=[['0-39',0,39],['40-49',40,49],['50-59',50,59],['60-69',60,69],['70及以上',70,120],['不详',null,null]];
  return groups.map(function(g){
    var sub=list.filter(function(e){var a=spAge(e);return g[1]===null?a===null:a!==null&&a>=g[1]&&a<=g[2]});
    return {k:g[0],m:sub.filter(function(e){return e.sex==='男'}).length,f:sub.filter(function(e){return e.sex==='女'}).length,u:sub.filter(function(e){return e.sex!=='男'&&e.sex!=='女'}).length,n:sub.length};
  });
}
function spSiteRows(list){
  var sites=Array.from(new Set(list.map(function(e){return spKnown(e.site)?e.site:'不详'})));
  return sites.map(function(s){
    var sub=list.filter(function(e){return (spKnown(e.site)?e.site:'不详')===s});
    return {site:s,n:sub.length,agg:spAgg(sub),list:sub};
  }).filter(function(r){return r.n>0});
}
function spCityRows(list){
  var cities=Array.from(new Set(SP_CITIES.concat(list.map(function(e){return spKnown(e.city)?e.city:'不详'}))));
  return cities.map(function(c){
    var sub=list.filter(function(e){return (spKnown(e.city)?e.city:'不详')===c});
    return {city:c,n:sub.length,agg:spAgg(sub),list:sub};
  });
}
function spStageItems(list){
  return SP_STAGE_GROUPS.concat(['不详','不适用']).map(function(s){
    return {k:s,v:list.filter(function(e){return spStage(e)===s}).length,color:SP_STAGE_COLORS[s]||'#94a3b8'};
  });
}
function spMini(label,value){
  return '<div class="sp-mini"><div class="k">'+esc(label)+'</div><div class="v">'+value+'</div></div>';
}
function spPanel(title,body){
  return '<div class="panel"><div class="panel-header"><span>'+esc(title)+'</span></div><div class="panel-body">'+body+'</div></div>';
}
/* 段内分块标题（带序号 + 副说明） */
function spGpHead(no,title,sub){
  return '<div class="sp-gp-head"><span class="sp-gp-no">'+esc(no)+'</span><span>'+esc(title)+
    (sub?'<span class="sp-gp-sub">'+esc(sub)+'</span>':'')+'</span></div>';
}


/* ===================== 三、图表构件（纯 CSS/SVG，无依赖） ===================== */
var SP_CHART_COLORS=['#2563eb','#0ea5e9','#10b981','#f59e0b','#8b5cf6','#ef4444','#14b8a6','#f97316'];
function spChartEmpty(){return '<div style="height:170px;display:flex;align-items:center;justify-content:center;color:var(--color-text-muted);font-size:var(--fs-sm)">暂无数据</div>'}
/* 环形饼图 items:[{k,v}] */
function spPie(items,unit){
  items=(items||[]).filter(function(x){return x.v>0});
  var total=items.reduce(function(s,x){return s+x.v},0);
  if(!total)return spChartEmpty();
  var acc=0,stops=[];
  items.forEach(function(x,i){
    var c=x.color||SP_CHART_COLORS[i%SP_CHART_COLORS.length];
    var from=acc/total*360;acc+=x.v;var to=acc/total*360;
    stops.push(c+' '+from.toFixed(2)+'deg '+to.toFixed(2)+'deg');
  });
  var legend=items.map(function(x,i){
    var c=x.color||SP_CHART_COLORS[i%SP_CHART_COLORS.length];
    return '<div class="sp-legend-item"><span class="sp-legend-dot" style="background:'+c+'"></span><span>'+esc(x.k)+'</span><span class="sp-legend-val">'+x.v+'</span><span class="sp-legend-pct">'+(x.v/total*100).toFixed(0)+'%</span></div>';
  }).join('');
  return '<div class="sp-chart-body"><div class="sp-pie" style="background:conic-gradient('+stops.join(',')+')"><div class="sp-pie-center">'+total+'<small>'+esc(unit||'例')+'</small></div></div><div class="sp-legend">'+legend+'</div></div>';
}
/* 横向柱 items:[{k,v,suffix}] suffix 默认 ' 例'；pct=true 时值为百分比；labWide=true 时标签列加宽（放区县等长文本） */
function spHBar(items,pct,labWide){
  items=(items||[]).filter(function(x){return x.v===null||(Number.isFinite(x.v)&&x.v>=0)});
  if(!items.length)return spChartEmpty();
  var max=pct?100:(Math.max.apply(null,items.map(function(x){return x.v||0}))||1);
  return '<div class="sp-hbars'+(labWide?' wide-lab':'')+'">'+items.map(function(x){
    var val=x.v===null?'不可计算':(pct?x.v+'%':x.v);
    return '<div class="sp-hbar-row"><div class="sp-hbar-lab" title="'+esc(x.k)+'">'+esc(x.k)+'</div><div class="sp-hbar-track"><div class="sp-hbar-fill" style="width:'+(x.v===null?0:Math.round(x.v/max*100))+'%"></div></div><div class="sp-hbar-num">'+val+'</div></div>';
  }).join('')+'</div>';
}
/* 纵向柱 items:[{k,v}] */
function spVBar(items){
  items=(items||[]).filter(function(x){return x.v>0});
  if(!items.length)return spChartEmpty();
  var max=Math.max.apply(null,items.map(function(x){return x.v}));
  return '<div class="sp-vbars">'+items.map(function(x){
    return '<div class="sp-vbar"><div class="sp-vbar-num">'+x.v+'</div><div class="sp-vbar-fill" style="height:'+Math.max(6,Math.round(x.v/max*100))+'%"></div><div class="sp-vbar-lab" title="'+esc(x.k)+'">'+esc(x.k)+'</div></div>';
  }).join('')+'</div>';
}
/* 100% 堆叠条 items:[{k,v,color}]，withLegend 控制图例 */
function spStack(items,withLegend){
  items=(items||[]).filter(function(x){return x.v>0});
  var total=items.reduce(function(s,x){return s+x.v},0);
  if(!total)return spChartEmpty();
  var segs=items.map(function(x){
    var pct=x.v/total*100;
    return '<div class="sp-stack-seg" style="width:'+pct.toFixed(2)+'%;background:'+x.color+'" title="'+esc(x.k)+'：'+x.v+' 例">'+(pct>=9?x.v:'')+'</div>';
  }).join('');
  var h='<div class="sp-stack-bar">'+segs+'</div>';
  if(withLegend!==false){
    h+='<div class="sp-legend" style="margin-top:10px">'+items.map(function(x){
      return '<div class="sp-legend-item"><span class="sp-legend-dot" style="background:'+x.color+'"></span><span>'+esc(x.k)+'</span><span class="sp-legend-val">'+x.v+'</span><span class="sp-legend-pct">'+(x.v/total*100).toFixed(0)+'%</span></div>';
    }).join('')+'</div>';
  }
  return h;
}
/* hex → rgba */
function spRgba(hex,a){
  var n=parseInt(String(hex).replace('#',''),16);
  return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
}
/* 路径节点条：环节例数+占首环节比例，分档着色（≥90 绿 / 60-89 琥珀 / <60 红） */
function spSteps(steps){
  var total=steps.length?steps[0].n:0;
  return '<div class="sp-steps">'+steps.map(function(s){
    var pct=total?Math.round(s.n/total*100):0;
    var c=pct>=90?'#10b981':pct>=60?'#f59e0b':'#ef4444';
    return '<div class="sp-step" style="border-left:4px solid '+c+'" title="'+esc(s.label)+'：'+s.n+' 例（占在管 '+pct+'%）">'+
      '<div class="sp-step-n" style="color:'+c+'">'+s.n+'</div>'+
      '<div class="sp-step-k">'+esc(s.label)+'</div>'+
      '<div class="sp-step-p">'+pct+'%</div></div>';
  }).join('')+'</div>';
}
/* 诊疗时效（群体口径）：首诊→确诊、确诊→首治 两段中位天数对比条。
   V11.4 改版：原逐例患者双段条（带姓名、点击直达个体画像）属个体视角，移出群体总览页 */
function spJourney(list){
  var rows=[['首诊 → 确诊',spIntervalStats(list,'firstDate','diagDate')],
    ['确诊 → 首治',spIntervalStats(list,'diagDate','tTreat')],
    ['首诊 → 首治',spIntervalStats(list,'firstDate','tTreat')]];
  return spSimpleTable(['时间段','有效瘤例','中位天数','P75','P90','不可用 / 冲突'],rows.map(function(r){
    var s=r[1];
    return [r[0],s.n,spNumber(s.median),spNumber(s.p75),spNumber(s.p90),s.unknown+' / '+s.conflicts];
  }));
}
/* 中位天数（字段名对字段名） */
function spMedDays(list,from,to){
  var s=spIntervalStats(list,from,to);
  return s.median===null?'不可计算':spNumber(s.median)+'<em> 天</em>';
}
/* 热力矩阵：colLabels 列名，rows[{label,cells:[n]}]，baseColors 每列基色，色深=数值 */
function spHeat(colLabels,rows,baseColors){
  var max=0;
  rows.forEach(function(r){r.cells.forEach(function(c){if(c>max)max=c})});
  max=max||1;
  var head='<tr><th class="rlab"></th>'+colLabels.map(function(c){return '<th>'+esc(c)+'</th>'}).join('')+'</tr>';
  var body=rows.map(function(r){
    var tds=r.cells.map(function(c,i){
      if(!c)return '<td class="cell zero" title="'+esc(r.label)+' · '+esc(colLabels[i])+'：0 例">–</td>';
      var alpha=0.15+Math.min(1,c/max)*0.75;
      return '<td class="cell" style="background:'+spRgba(baseColors[i],alpha)+';'+(alpha>0.6?'color:#fff':'')+'" title="'+esc(r.label)+' · '+esc(colLabels[i])+'：'+c+' 例">'+c+'</td>';
    }).join('');
    return '<tr><td class="rlab">'+esc(r.label)+'</td>'+tds+'</tr>';
  }).join('');
  return '<div class="sp-heat-wrap"><table class="sp-heat"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div>';
}
/* 各瘤种分期构成 100% 堆叠条：每行一个瘤种，段=各分期占比，色=分期色。
   小样本（N≈13）下比热力色深可读，直接指向「哪个瘤种发现得晚」。
   rows:[{label,n,cells:[各分期例数]}]，stages 列名，colors 分期色 */
function spSiteStageStack(rows,stages,colors){
  if(!rows.length)return spChartEmpty();
  var maxN=Math.max.apply(null,rows.map(function(r){return r.n}))||1;
  /* 顶部图例 */
  var legend='<div class="sp-ss-legend">'+stages.map(function(s,i){
    return '<span class="sp-ss-leg"><i style="background:'+colors[i]+'"></i>'+esc(s)+'</span>';
  }).join('')+'</div>';
  var body=rows.map(function(r){
    var segs=r.cells.map(function(c,i){
      if(!c)return '';
      var pct=c/r.n*100;
      return '<div class="sp-ss-seg" style="width:'+pct.toFixed(2)+'%;background:'+colors[i]+'" title="'+esc(r.label)+' · '+esc(stages[i])+'：'+c+' 例（'+Math.round(pct)+'%）">'+(pct>=16?c:'')+'</div>';
    }).join('');
    /* 条宽按例数占最大瘤种比例，保留「谁人多」的量级感，最低 30% 以保证短瘤种可读 */
    var barW=Math.max(30,Math.round(r.n/maxN*100));
    return '<div class="sp-ss-row"><div class="sp-ss-lab" title="'+esc(r.label)+'">'+esc(r.label)+'</div>'+
      '<div class="sp-ss-track" style="width:'+barW+'%">'+segs+'</div>'+
      '<div class="sp-ss-num">'+r.n+' 例</div></div>';
  }).join('');
  return '<div class="sp-ss-wrap">'+legend+'<div class="sp-ss-body">'+body+'</div></div>';
}
/* 地市综合对照：患者数 + 可选指标内嵌条形，城市名可下钻
   keys 指定要显示的列（early/late/cross/fu），缺省=全部；用于按链条段裁剪，避免早诊指标与段②重复 */
function spCityCompare(cityRows,keys){
  var rows=cityRows.filter(function(r){return r.n>0}).sort(function(a,b){return b.n-a.n});
  if(!rows.length)return spChartEmpty();
  var maxN=Math.max.apply(null,rows.map(function(r){return r.n}));
  var allCols={
    early:{k:'记录早期占比',color:'#10b981',get:function(r){return {txt:spMetricValue(r.agg.metrics.early)+' ('+r.agg.metrics.early.numerator+'/'+r.agg.metrics.early.denominator+')',pct:r.agg.earlyRate}}},
    late:{k:'记录 IV 期占比',color:'#64748b',get:function(r){return {txt:spMetricValue(r.agg.metrics.late),pct:r.agg.lateRate}}},
    cross:{k:'跨市就诊记录占比',color:'#f59e0b',get:function(r){return {txt:spMetricValue(r.agg.metrics.cross)+' ('+r.agg.metrics.cross.numerator+'/'+r.agg.metrics.cross.denominator+')',pct:r.agg.crossCityRate}}},
    fu:{k:'随访日期记录覆盖',color:'#0ea5e9',get:function(r){return {txt:spMetricValue(r.agg.metrics.follow)+' ('+r.agg.metrics.follow.numerator+'/'+r.agg.metrics.follow.denominator+')',pct:r.agg.fuRate}}}
  };
  var order=keys&&keys.length?keys:['early','late','cross','fu'];
  var cols=[{k:'患者 / 瘤例',color:'#2563eb',get:function(r){return {txt:r.agg.total+' 人 / '+r.n+' 例',pct:r.n/maxN*100}}}]
    .concat(order.map(function(k){return allCols[k]}).filter(Boolean));
  var head='<tr><th>地市</th>'+cols.map(function(c){return '<th>'+esc(c.k)+'</th>'}).join('')+'</tr>';
  var body=rows.map(function(r){
    var tds=cols.map(function(c){
      var m=c.get(r);
      return '<td><div class="sp-cmp-metric"><div class="sp-cmp-bar"><i style="width:'+Math.min(100,Math.round(m.pct))+'%;background:'+c.color+'"></i></div><span class="sp-cmp-val">'+m.txt+'</span></div></td>';
    }).join('');
    return '<tr><td class="sp-cmp-city" onclick="window._spDrillCity(\''+esc(r.city)+'\')" title="下钻 '+esc(r.city)+'">'+esc(r.city)+'</td>'+tds+'</tr>';
  }).join('');
  return '<div class="sp-cmp-wrap"><table class="sp-cmp"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div>';
}
/* 图表 CSS（饼/柱/堆叠等） */
var spChartStyle=document.createElement('style');spChartStyle.textContent=`
.sp-chart-body{display:flex;align-items:center;gap:20px;min-height:200px;padding:6px 2px}
.sp-pie{position:relative;width:160px;height:160px;flex:0 0 160px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(15,23,42,.06)}
.sp-pie-center{position:absolute;inset:34%;background:var(--surface);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:var(--font-num);font-weight:700;font-size:var(--fs-body);color:var(--color-text-title);box-shadow:inset 0 0 0 1px rgba(15,23,42,.05)}
.sp-pie-center small{font-size:var(--fs-xs);font-weight:500;color:var(--color-text-muted)}
.sp-legend{display:flex;flex-direction:column;gap:9px;font-size:var(--fs-sm);flex:1;min-width:0}
.sp-legend-item{display:flex;align-items:center;gap:8px;color:var(--color-text-body)}
.sp-legend-dot{width:10px;height:10px;border-radius:3px;flex:0 0 10px}
.sp-legend-val{margin-left:auto;font-family:var(--font-num);font-weight:700;color:var(--color-text-title)}
.sp-legend-pct{font-size:var(--fs-xs);color:var(--color-text-muted);width:42px;text-align:right;font-family:var(--font-num)}
.sp-hbars{display:flex;flex-direction:column;gap:13px;padding:6px 2px}
.sp-hbar-row{display:flex;align-items:center;gap:10px}
.sp-hbar-lab{width:72px;flex:0 0 72px;text-align:right;font-size:var(--fs-sm);color:var(--color-text-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-hbars.wide-lab .sp-hbar-lab{width:110px;flex:0 0 110px}
/* 段内分块标题：比 sp-sec 更醒目，用于段①两块划分 */
.sp-gp-head{display:flex;align-items:center;gap:10px;margin:22px 0 12px;font-size:14px;font-weight:700;color:var(--color-text-title)}
.sp-gp-head:first-child{margin-top:4px}
.sp-gp-head .sp-gp-no{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:var(--color-primary);color:#fff;font-size:12px;font-weight:700}
.sp-gp-head .sp-gp-sub{font-size:12px;font-weight:400;color:var(--color-text-muted);margin-left:10px}
.sp-gp-head:after{content:'';flex:1;height:1px;background:var(--color-border)}
.sp-hbar-track{flex:1;height:16px;background:var(--color-bg-subtle);border-radius:8px;overflow:hidden}
.sp-hbar-fill{height:100%;border-radius:8px;background:linear-gradient(90deg,#2563eb,#60a5fa)}
.sp-hbar-num{width:52px;flex:0 0 52px;font-size:var(--fs-sm);font-weight:700;color:var(--color-text-title);font-family:var(--font-num)}
/* 复合构成面板小节标题 */
.sp-sec{display:flex;align-items:center;gap:8px;margin:14px 0 8px;font-size:var(--fs-xs);font-weight:700;color:var(--color-text-title);letter-spacing:.04em}
.sp-sec:first-child{margin-top:2px}
.sp-sec:before{content:'';width:3px;height:12px;border-radius:2px;background:var(--color-primary)}
.sp-sec:after{content:'';flex:1;height:1px;background:var(--color-border)}
/* 年龄金字塔：中轴年龄段，男左女右条形向外伸展，任意面板宽度不换行 */
.sp-age-row{display:grid;grid-template-columns:1fr 64px 1fr;gap:8px;align-items:center}
.sp-age-side{display:flex;align-items:center;gap:6px;min-width:0}
.sp-age-track{flex:1;height:10px;border-radius:5px;background:var(--color-bg-subtle);display:flex;min-width:0;overflow:hidden}
.sp-age-track.m{justify-content:flex-end}
.sp-age-fill{height:100%;border-radius:5px}
.sp-age-fill.m{background:linear-gradient(270deg,#60a5fa,#2563eb)}
.sp-age-fill.f{background:linear-gradient(90deg,#f9a8d4,#ec4899)}
.sp-age-num{flex:0 0 auto;font-size:var(--fs-xs);color:var(--color-text-muted);font-family:var(--font-num);white-space:nowrap}
.sp-age-lab{text-align:center;min-width:0}
.sp-age-lab .k{font-size:var(--fs-sm);font-weight:600;color:var(--color-text-body);white-space:nowrap}
.sp-age-lab .n{font-size:var(--fs-2xs);color:var(--color-text-muted);font-family:var(--font-num);margin-top:1px}
.sp-age-cap{align-items:center}
.sp-age-cap .sp-age-side:first-child{justify-content:flex-end}
.sp-age-legend{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);font-weight:600;color:var(--color-text-body);white-space:nowrap}
.sp-age-legend i{width:8px;height:8px;border-radius:2px;display:inline-block}
.sp-age-legend i.m{background:#2563eb}
.sp-age-legend i.f{background:#ec4899}
/* ---- V11.2 信息密度构件：路径节点条 / 诊疗旅程 / 热力矩阵 / 地市对照表 ---- */
.sp-steps{display:flex;align-items:stretch;padding:8px 2px 4px;overflow-x:auto}
.sp-step{flex:1;min-width:104px;background:var(--color-primary-soft);border:1px solid var(--color-border);border-radius:10px;padding:10px 12px;margin-right:30px;position:relative;white-space:nowrap}
.sp-step:last-child{margin-right:0}
.sp-step:after{content:'▸';position:absolute;right:-24px;top:50%;transform:translateY(-50%);color:var(--color-text-muted);font-size:14px}
.sp-step:last-child:after{content:''}
.sp-step-n{font-size:24px;font-weight:800;font-family:var(--font-num);line-height:1.15}
.sp-step-k{font-size:var(--fs-sm);font-weight:600;color:var(--color-text-body);margin-top:2px}
.sp-step-p{font-size:var(--fs-2xs);color:var(--color-text-muted);font-family:var(--font-num)}
.sp-jour{display:flex;flex-direction:column;gap:7px;padding:4px 2px}
.sp-jour-row{display:grid;grid-template-columns:92px 1fr 118px;gap:10px;align-items:center}
.sp-jour-name{font-size:var(--fs-xs);color:var(--color-text-body);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-jour-track{height:18px;background:var(--color-bg-subtle);border-radius:9px;overflow:hidden;display:flex}
.sp-jour-a{background:linear-gradient(90deg,#60a5fa,#2563eb)}
.sp-jour-b{background:linear-gradient(90deg,#fbbf24,#f59e0b)}
.sp-jour-num{font-family:var(--font-num);font-size:var(--fs-xs);color:var(--color-text-muted);white-space:nowrap}
.sp-jour-cap{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px}
.sp-jour-cap .sp-legend{flex-direction:row;gap:16px;flex:0 0 auto}
.sp-heat-wrap{overflow-x:auto}
.sp-heat{border-collapse:separate;border-spacing:4px;width:100%;min-width:460px}
.sp-heat th{font-size:var(--fs-xs);font-weight:600;color:var(--color-text-muted);text-align:center;padding:2px 4px;white-space:nowrap}
.sp-heat th.rlab{text-align:right;padding-right:8px}
.sp-heat td.rlab{font-size:var(--fs-sm);font-weight:600;color:var(--color-text-body);text-align:right;padding-right:8px;white-space:nowrap}
.sp-heat td.cell{height:42px;min-width:58px;text-align:center;vertical-align:middle;border-radius:7px;font-family:var(--font-num);font-weight:700;font-size:var(--fs-sm);color:var(--color-text-title)}
.sp-heat td.cell.zero{background:var(--color-bg-subtle);color:var(--color-text-muted);font-weight:400}
.sp-cmp-wrap{overflow-x:auto}
.sp-cmp{width:100%;border-collapse:collapse;min-width:660px}
.sp-cmp th{font-size:var(--fs-xs);font-weight:600;color:var(--color-text-muted);text-align:left;padding:6px 10px;white-space:nowrap;border-bottom:1px solid var(--color-border)}
.sp-cmp td{padding:8px 10px;border-bottom:1px solid var(--color-border);white-space:nowrap}
.sp-cmp tr:last-child td{border-bottom:0}
.sp-cmp-city{font-weight:600;color:var(--color-text-title);cursor:pointer}
.sp-cmp-city:hover{color:var(--color-primary);text-decoration:underline}
.sp-cmp-metric{display:flex;align-items:center;gap:8px}
.sp-cmp-bar{flex:0 0 72px;height:8px;border-radius:4px;background:var(--color-bg-subtle);overflow:hidden}
.sp-cmp-bar i{display:block;height:100%;border-radius:4px}
.sp-cmp-val{font-family:var(--font-num);font-size:var(--fs-xs);font-weight:600;color:var(--color-text-body);min-width:46px}
.sp-vbars{display:flex;align-items:flex-end;gap:20px;height:200px;padding:10px 8px 0;flex:1}
.sp-vbar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0}
.sp-vbar-num{font-size:var(--fs-xs);font-weight:700;color:var(--color-text-title);margin-bottom:5px;font-family:var(--font-num)}
.sp-vbar-fill{width:100%;max-width:48px;border-radius:6px 6px 0 0;background:linear-gradient(180deg,#60a5fa,#2563eb)}
.sp-vbar-lab{font-size:var(--fs-xs);color:var(--color-text-muted);margin-top:8px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-stack-bar{display:flex;height:30px;border-radius:8px;overflow:hidden;background:var(--color-bg-subtle)}
.sp-stack-seg{display:flex;align-items:center;justify-content:center;color:#fff;font-size:var(--fs-xs);font-weight:700;font-family:var(--font-num);min-width:0}
/* 各瘤种分期构成堆叠条 */
.sp-ss-wrap{padding:6px 2px 2px}
.sp-ss-legend{display:flex;flex-wrap:wrap;gap:14px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px dashed var(--color-border)}
.sp-ss-leg{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-xs);color:var(--color-text-body)}
.sp-ss-leg i{width:10px;height:10px;border-radius:3px;flex:0 0 10px}
.sp-ss-body{display:flex;flex-direction:column;gap:11px}
.sp-ss-row{display:flex;align-items:center;gap:10px}
.sp-ss-lab{width:84px;flex:0 0 84px;text-align:right;font-size:var(--fs-sm);color:var(--color-text-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-ss-track{display:flex;height:22px;border-radius:6px;overflow:hidden;background:var(--color-bg-subtle);min-width:0}
.sp-ss-seg{display:flex;align-items:center;justify-content:center;color:#fff;font-size:var(--fs-2xs);font-weight:700;font-family:var(--font-num);min-width:0}
.sp-ss-num{width:52px;flex:0 0 52px;font-size:var(--fs-xs);font-weight:700;color:var(--color-text-title);font-family:var(--font-num);white-space:nowrap}
/* 需关注提示（画像速览短板，轻量导航 chip；非正式告警） */
.sp-notes-wrap{margin-top:16px;padding:14px 16px;background:var(--color-bg-subtle);border:1px solid var(--color-border);border-radius:10px}
.sp-notes-head{display:flex;align-items:baseline;gap:10px;margin-bottom:11px}
.sp-notes-head>span:first-child{font-size:var(--fs-sm);font-weight:700;color:var(--color-text-title)}
.sp-notes-sub{font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-notes{display:flex;flex-wrap:wrap;gap:9px}
.sp-note{display:inline-flex;align-items:center;gap:9px;padding:7px 11px;border-radius:8px;border:1px solid var(--color-border);background:var(--surface);cursor:pointer;font-size:var(--fs-xs);line-height:1.4;transition:border-color .15s,box-shadow .15s,transform .15s}
.sp-note:hover{box-shadow:0 2px 8px rgba(15,23,42,.1);transform:translateY(-1px)}
.sp-note-seg{flex:0 0 auto;font-weight:700;padding:1px 7px;border-radius:5px;font-size:var(--fs-2xs)}
.sp-note-msg{color:var(--color-text-body)}
.sp-note-go{flex:0 0 auto;color:var(--color-primary);font-weight:600}
.sp-note-danger{border-color:rgba(239,68,68,.4)}
.sp-note-danger .sp-note-seg{background:rgba(239,68,68,.12);color:#dc2626}
.sp-note-caution{border-color:rgba(245,158,11,.4)}
.sp-note-caution .sp-note-seg{background:rgba(245,158,11,.14);color:#b45309}
.sp-notes-clean{margin-top:16px;display:flex;align-items:center;gap:9px;padding:13px 16px;background:rgba(16,185,129,.08);border:1px solid rgba(16,185,129,.3);border-radius:10px;font-size:var(--fs-sm);color:#047857}
.sp-notes-clean .sp-notes-ico{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#10b981;color:#fff;font-size:12px;font-weight:700}
/* 指标明细表（可读 + 可复制 + 可导出） */
.sp-mt-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:14px}
.sp-mt-title{font-size:var(--fs-body);font-weight:700;color:var(--color-text-title)}
.sp-mt-sub{margin-top:4px;font-size:var(--fs-xs);color:var(--color-text-muted)}
.sp-mt-actions{display:flex;gap:8px;flex:0 0 auto}
.sp-mt-table td.sp-mt-note{color:var(--color-text-muted);font-size:var(--fs-xs)}
.sp-mt-table td.sp-mt-src{font-size:var(--fs-xs);color:var(--color-text-body);white-space:normal;min-width:110px}
.sp-mt-table td.sp-mt-name{min-width:150px;white-space:normal}
.sp-mt-table td.sp-mt-kpi{font-weight:700;white-space:nowrap}
.sp-mt-table tr.sp-mt-grouprow td{background:var(--color-bg-subtle);font-weight:700;color:var(--color-text-title);font-size:var(--fs-sm);letter-spacing:.02em}
.sp-overview-title{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.sp-overview-title h2{margin:0;font-size:18px}
.sp-overview-title>span{font-size:12px;color:var(--color-text-muted)}
.sp-kpi-k{white-space:normal;overflow:visible;min-height:34px;line-height:1.4;font-size:12px;align-items:flex-start}
.sp-kpi-k .sp-kpi-tag{margin-left:0}
.sp-kpi-k-t{flex:1 1 auto;min-width:0}
.sp-kpi-v{min-height:28px}
.sp-kpi-sub{white-space:normal;overflow:visible;line-height:1.5;min-height:18px}
.sp-kpi-action{cursor:pointer}
.sp-kpi-action:hover{background:var(--color-bg-subtle)}
.sp-kpi-action:focus-visible{outline:2px solid var(--color-primary);outline-offset:-3px}
.sp-overview-grid{margin:16px 0}
.sp-overview-mini{margin:16px 0}
.sp-metric-evidence{font-size:11px;color:var(--color-text-muted);margin-top:5px;line-height:1.5}
.sp-overview-table{min-width:580px;width:100%}
.sp-overview-table th,.sp-overview-table td{white-space:normal;word-break:normal;overflow-wrap:anywhere}
.sp-table-empty{text-align:center;color:var(--color-text-muted);padding:22px}
.sp-mt-table td.sp-mt-note{white-space:normal;min-width:240px;max-width:340px}
.sp-filter-bar input[type=date]{width:100%;min-width:0;box-sizing:border-box}
.sp-filter-bar .sp-filter-actions{flex-wrap:wrap}
.sp-overview-context{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;font-size:12px;color:var(--color-text-muted)}
@media(max-width:1100px){.sp-overview-mini{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:600px){.sp-overview-mini{grid-template-columns:1fr}.sp-kpi-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.sp-kpi{padding:10px}.sp-gp-summary{padding:10px}}
`;
document.head.appendChild(spChartStyle);


/* ===================== 四、江西地图（复用 jx-geo.js 边界数据） ===================== */
var _spMapProjCache=null;
function spProject(){
  if(_spMapProjCache)return _spMapProjCache;
  var G=window.JX_GEO;
  if(!G)return null;
  var b=G.bbox,midLat=(b[1]+b[3])/2,c=Math.cos(midLat*Math.PI/180),k=118,pad=30;
  var lon=(b[2]-b[0])*c,lat=b[3]-b[1];
  _spMapProjCache={w:Math.round(lon*k+pad*2),h:Math.round(lat*k+pad*2),
    x:function(lng){return (lng-b[0])*c*k+pad},
    y:function(la){return (b[3]-la)*k+pad}};
  return _spMapProjCache;
}
var _spMapPathCache=null;
function spCityPath(city){
  var p=spProject();if(!p)return '';
  var d=[];
  city.rings.forEach(function(poly){poly.forEach(function(ring){
    for(var i=0;i<ring.length;i++)d.push((i?'L':'M')+p.x(ring[i][0]).toFixed(1)+' '+p.y(ring[i][1]).toFixed(1));
    d.push('Z');
  })});
  return d.join('');
}
var _spMapPathCache=null;
function spMapPaths(){
  if(_spMapPathCache||!window.JX_GEO)return _spMapPathCache;
  _spMapPathCache={};
  window.JX_GEO.cities.forEach(function(c){_spMapPathCache[c.full]=spCityPath(c)});
  return _spMapPathCache;
}
var SP_MAP_NUDGE={'萍乡市':[-16,4],'新余市':[16,-2],'鹰潭市':[14,-4],'景德镇市':[10,-12],'南昌市':[-10,0]};
var SP_MAP_RAMP=['#eff6ff','#dbeafe','#bfdbfe','#93c5fd','#60a5fa','#3b82f6','#1d4ed8'];
function spMapRamp(vals,v){
  vals=vals.filter(function(x){return x!==null&&Number.isFinite(x)});
  if(v===null||!vals.length)return '#e2e8f0';
  var lo=Math.min.apply(null,vals),hi=Math.max.apply(null,vals);
  if(hi===lo)return SP_MAP_RAMP[3];
  var t=(v-lo)/(hi-lo);
  return SP_MAP_RAMP[Math.max(0,Math.min(6,Math.round(t*6)))];
}
/* 地图面板：scope 事件列表 + 指标(metric) + 回调 */
var SP_MAP_METRICS={'患者规模':{get:function(r){return r.agg.total},fmt:function(v){return v+' 人'},w:0},
 '记录 IV 期占比':{get:function(r){return r.agg.lateRate},fmt:function(v){return v===null?'不可计算':v+'%'},w:1},
 '随访日期记录覆盖':{get:function(r){return r.agg.fuRate},fmt:function(v){return v===null?'不可计算':v+'%'},w:1},
 '跨市就诊记录占比':{get:function(r){return r.agg.crossCityRate},fmt:function(v){return v===null?'不可计算':v+'%'},w:1}};
function spMapPanel(list,metric,scopeCity){
  var paths=spMapPaths(),p=spProject();
  if(!paths||!p)return '<div class="sp-chart-empty">地图组件未加载</div>';
  var rows=spCityRows(list);
  var vals=rows.map(function(r){return SP_MAP_METRICS[metric].get(r)});
  var g='',labels='';
  rows.forEach(function(r,i){
    var geo=window.JX_GEO.cities.find(function(c){return c.full===r.city});
    if(!paths[r.city]||!geo)return;
    var v=vals[i],col=spMapRamp(vals,v),on=r.city===scopeCity;
    g+='<path d="'+paths[r.city]+'" data-sp-city="'+esc(r.city)+'" fill="'+col+'" stroke="'+(on?'#1d4ed8':'#ffffff')+'" stroke-width="'+(on?2.2:1.2)+'" style="cursor:pointer"/>';
    var nud=SP_MAP_NUDGE[r.city]||[0,0];
    var cx=p.x(geo.centroid[0])+nud[0],cy=p.y(geo.centroid[1])+nud[1];
    labels+='<g style="pointer-events:none"><text x="'+cx.toFixed(1)+'" y="'+(cy-5).toFixed(1)+'" text-anchor="middle" font-size="11" fill="#334155" font-weight="600">'+r.city.replace('市','')+'</text>'+
      '<text x="'+cx.toFixed(1)+'" y="'+(cy+9).toFixed(1)+'" text-anchor="middle" font-size="10" fill="#1d4ed8" font-family="var(--font-num)">'+SP_MAP_METRICS[metric].fmt(v)+'</text></g>';
  });
  var tip='<div class="sp-map-tip">'+
    Object.keys(SP_MAP_METRICS).map(function(m){
      return '<button class="btn '+(m===metric?'btn-primary':'btn-ghost')+' btn-sm" onclick="window._spMapMetric(\''+m+'\')">'+m+'</button>';
    }).join('')+'</div>';
  var legend='<div class="sp-map-legend"><span>低</span>'+SP_MAP_RAMP.map(function(c){return '<i style="background:'+c+'"></i>'}).join('')+'<span>高</span><span><i style="background:#e2e8f0"></i>不可计算</span></div>';
  return tip+'<svg class="sp-mapsvg" viewBox="0 0 '+p.w+' '+p.h+'" preserveAspectRatio="xMidYMid meet">'+g+labels+'</svg>'+legend;
}
/* 绑定地图点击（渲染后调用一次，全局委托） */
(function(){
  var bound=false;
  window._spBindMap=function(){
    if(bound)return;bound=true;
    document.addEventListener('click',function(e){
      var t=e.target.closest?e.target.closest('[data-sp-city]'):null;
      if(t)window._spDrillCity(t.getAttribute('data-sp-city'));
    });
  };
})();


/* ===================== 五、画像全局范围（患者画像、画像配置共用的范围状态） ===================== */
var _spScope={city:'',site:'',hospital:'',from:'',to:'',cutoff:spToday()};
var _spMapMetricKey='患者规模';
function spScopeLabel(){
  var a=[];
  a.push(_spScope.city||'全省');
  if(_spScope.site)a.push(_spScope.site);
  if(_spScope.hospital)a.push(_spScope.hospital);
  a.push((_spScope.from||'全部历史')+' 至 '+(_spScope.to||'截止日'));
  a.push('截止 '+spCutoff());
  return a.join(' · ');
}

function spCostContext(list){var people=spPersons(list);return {patientKeys:people.map(spPatientKey),tumorIds:list.map(function(e){return e.id}),patientEventKeys:list.reduce(function(map,e){map[e.id]=spPatientKey(e);return map},{}),cohortSize:people.length,cutoff:spCutoff()}}

function spNumber(v){return v===null||v===undefined?'不可计算':String(Math.round(v*10)/10)}
function spMetricValue(m){return m.value===null?m.status:spNumber(m.value)+' '+m.unit}
function spMetricEvidence(m){
  if(m.value===null)return m.status+(m.unknown?' · 不详 '+m.unknown:'');
  return (m.denominator!==null?m.numerator+' / '+m.denominator+' '+(m.statisticalUnit||'瘤例'):'')+
    (m.unknown?' · 不详 '+m.unknown:'')+(m.notApplicable?' · 不适用 '+m.notApplicable:'');
}
function spSimpleTable(headers,rows){
  return '<div class="sp-table-wrap"><table class="data-table sp-overview-table"><thead><tr>'+
    headers.map(function(h){return '<th>'+esc(h)+'</th>'}).join('')+'</tr></thead><tbody>'+
    (rows.length?rows.map(function(row){return '<tr>'+row.map(function(v){return '<td>'+esc(v)+'</td>'}).join('')+'</tr>'}).join(''):
      '<tr><td colspan="'+headers.length+'" class="sp-table-empty">无纳入记录</td></tr>')+'</tbody></table></div>';
}


/* ===================== 六、01 患者专科画像 ===================== */
var _wbFilters={q:'',site:'',city:'',fu:'',mp:''};
var _wbDetail=null;
/* 快照只读详情：记住正在查看哪个历史快照（与 _wbDetail 互斥，优先展示快照） */
var _spSnapDetailId=null;

function spWbFiltered(){
  var source=spUnique(tumorEvents,spTumorKey);
  return source.filter(function(e){
    var q=_wbFilters.q;
    if(q){
      /* 关键字按报告卡编号 / 姓名 / 身份证号匹配；瘤种、地市各有独立下拉，不再挤在关键字里重复一遍 */
      var hit=[spReportCardNo(e),e.patient,e.idNo,spMplId(e)].some(function(x){return String(x||'').toUpperCase().indexOf(q.toUpperCase())>=0});
      if(!hit)return false;
    }
    if(_wbFilters.site&&e.site!==_wbFilters.site)return false;
    if(_wbFilters.city&&e.city!==_wbFilters.city)return false;
    if(_wbFilters.fu&&spFollowState(e)!==_wbFilters.fu)return false;
    var mp=spIsMultiPrimary(e);
    if(_wbFilters.mp==='是'&&!mp)return false;
    if(_wbFilters.mp==='否'&&mp)return false;
    return true;
  });
}
function spFuCls(e){
  if(e.followStatus==='失访')return 'badge-danger';
  if(e.followStatus==='死亡结案')return 'badge-neutral';
  return 'badge-success';
}
/* 列表页「随访状态」列：单标签，取生存状态值（存活 / 存活（带瘤）/ 失访 / 死亡） */
function spFuVitalCell(e){
  var v=spLost(e)===true&&spVital(e)!=='死亡'?'失访':spVital(e);
  var cls=v==='死亡'?'badge-neutral':(v==='失访'?'badge-danger':(v.indexOf('带瘤')>=0?'badge-caution':'badge-success'));
  return badge(v,cls);
}
/* 列表页「是否多原发」列：该患者在本队列内≥2 个独立瘤例，或瘤例本身标记为多原发 → 是 */
function spIsMultiPrimary(e){
  if(!e)return false;
  return e.multiPrimary===true||spPatientTumors(e).length>1;
}
function spMultiCell(e){
  var yes=spIsMultiPrimary(e);
  return '<span class="badge '+(yes?'badge-caution':'badge-neutral')+'">'+(yes?'是':'否')+'</span>';
}
/* 患者专科画像列表一行的基础字段口径（11 列，与 renderWorkbench 展示一一对应；path 已不在专科画像列表展示，保留给终末画像归档列表使用）。
   终末画像归档列表按同一位患者的瘤例调用它，保证两张列表的编号、年龄、医院、ICD-10、
   多原发、随访状态等取值同源；html 结尾的三项已是可直接插入的安全 HTML，其余为纯文本。 */
window.spPortraitListRowFields=function(e){
  if(!e)return null;
  return {
    cardNo:spReportCardNo(e),
    patient:e.patient,
    sex:e.sex,
    diagnosisDate:spDiagnosisDate(e)||'—',
    ageText:spNumber(spAge(e)),
    city:e.city,
    hospitalHtml:spHospSpan(e),
    site:e.laterality||e.site||'—',
    icd10:spIcd10(e),
    path:e.path,
    multiHtml:spMultiCell(e),
    vitalHtml:spFuVitalCell(e)
  };
}
function renderWorkbench(){
  /* 快照只读详情优先：从历史快照「查看」进入，展示生成当时的字段值 */
  if(_spSnapDetailId){
    var snap=spFindSnap(_spSnapDetailId);
    if(snap)return spSnapshotDetailPage(snap);
    _spSnapDetailId=null;
  }
  if(_wbDetail){
    var source=spUnique(tumorEvents,spTumorKey);
    var ev=source.filter(function(e){return e.id===_wbDetail})[0];
    if(ev)return spDetailPage(ev);
  }
  var list=spWbFiltered();
  var sites=Array.from(new Set(SP_SITES.concat(tumorEvents.map(function(e){return e.site}).filter(spKnown))));
  var bar='<div class="sp-filter-bar">'+
    '<div class="form-group wide"><label>关键字</label><input id="spWbQ" placeholder="画像编号 / 姓名 / 身份证号 / MPL_ID" value="'+esc(_wbFilters.q)+'"></div>'+
    '<div class="form-group"><label>瘤种</label><select id="spWbSite"><option value="">全部</option>'+sites.map(function(s){return '<option'+(s===_wbFilters.site?' selected':'')+'>'+esc(s)+'</option>'}).join('')+'</select></div>'+
    '<div class="form-group"><label>地市</label><select id="spWbCity"><option value="">全部</option>'+SP_CITIES.map(function(c){return '<option'+(c===_wbFilters.city?' selected':'')+'>'+c+'</option>'}).join('')+'</select></div>'+
    '<div class="form-group"><label>随访状态</label><select id="spWbFu"><option value="">全部</option>'+['随访中','失访','死亡结案'].map(function(s){return '<option'+(s===_wbFilters.fu?' selected':'')+'>'+s+'</option>'}).join('')+'</select></div>'+
    '<div class="form-group"><label>是否多原发</label><select id="spWbMp"><option value="">全部</option>'+['是','否'].map(function(s){return '<option'+(s===_wbFilters.mp?' selected':'')+'>'+s+'</option>'}).join('')+'</select></div>'+
    '<div class="sp-filter-actions"><button class="btn btn-ghost btn-sm" onclick="window._spWbReset()">重置</button><button class="btn btn-primary btn-sm" onclick="window._spWbQuery()">查询</button></div>'+
  '</div>';
  var rows=list.map(function(e){
    /* 首列画像编号是本行的跳转入口：点编号进该瘤例的画像详情（stopPropagation 避免与整行点击叠加） */
    return '<tr style="cursor:pointer" onclick="window._spOpenDetail(\''+e.id+'\')">'+
      '<td class="code"><a href="javascript:void(0)" class="sp-card-no" title="查看该患者的画像详情" onclick="event.stopPropagation();window._spOpenDetail(\''+e.id+'\')">'+esc(spReportCardNo(e))+'</a></td>'+
      '<td style="font-weight:600">'+esc(e.patient)+'</td><td>'+esc(e.sex)+'</td>'+
      /* 确诊日期紧挨「确诊时年龄」放在其左侧：日期是原始事实，年龄由它推算，先因后果 */
      '<td class="code">'+esc(spDiagnosisDate(e)||'—')+'</td><td>'+spNumber(spAge(e))+'</td>'+
      '<td>'+esc(e.city)+'</td><td>'+spHospSpan(e)+'</td>'+
      /* 原发部位取画像详情里同一个字段（laterality：右肺上叶/左乳/胃窦…），
         ICD10 沿用 spIcd10 的既有口径（由部位码截主码，C34.9→C34），与详情页「ICD-10」一致 */
      '<td>'+esc(e.laterality||e.site||'—')+'</td>'+
      '<td class="code" title="'+esc('癌种 '+e.site+' · ICD-O-3 部位码 '+(spTopoCode(e)||'—'))+'">'+esc(spIcd10(e)||'—')+'</td>'+
      '<td>'+spMultiCell(e)+'</td>'+
      '<td>'+spFuVitalCell(e)+'</td>'+    '</tr>';
  }).join('');
  var table='<div class="panel"><div class="panel-header"><span>患者列表<span class="spr-count">共 '+list.length+' 例 · 全部 '+tumorEvents.length+' 例</span></span></div>'+
    '<div class="sp-table-wrap"><table class="data-table" style="min-width:1120px"><thead><tr><th class="code">画像编号</th><th class="txt">患者</th><th class="code">性别</th><th class="code">确诊日期</th><th class="num">确诊时年龄</th><th class="txt">户籍地市</th><th class="txt">就诊医院</th><th class="txt">原发部位</th><th class="code">ICD-10</th><th class="code">是否多原发</th><th class="code">随访状态</th></tr></thead><tbody>'+
    (rows||'<tr><td colspan="11" style="text-align:center;color:var(--color-text-muted);padding:30px 0">无符合条件的患者</td></tr>')+
    '</tbody></table></div></div>';
  return bar+table;
}

/* ---- 详情：摘要条 + 四块画像 + 时间线 ---- */
function spProfileCompleteness(e){
  var checks=spCoreChecks(e),ok=checks.filter(function(c){return c.ok}).length;
  return {ok:ok,n:checks.length,rate:Math.round(ok/checks.length*100)};
}
/* 详情摘要条评分：已填字段数 ÷ 详情四块全部字段数；不适用、缺失、冲突均不算已填 */
function spProfileFieldFillRate(e){
  var keys=spQcPortraitKeys(),ok=0;
  keys.forEach(function(k){if(spProfileRead(e,k).state==='valid')ok++});
  return {ok:ok,n:keys.length,rate:Math.round(ok/keys.length*100)};
}

function spKv(label,value,raw){
  return '<div class="sp-kv-item"><span class="k">'+esc(label)+'</span><span class="v">'+(raw?value:(esc(value)||'—'))+'</span></div>';
}
/* 键值同行（短值：日期/编码/类别），压缩纵向高度 */
function spKvI(label,value,raw){
  return '<div class="sp-kv-item sp-inline"><span class="k">'+esc(label)+'</span><span class="v">'+(raw?value:(esc(value)||'—'))+'</span></div>';
}
/* 块内分组小标题 + 通栏长文项（用于诊断依据/时间线等长文本） */
function spSub(title){
  return '<div class="sp-sub-head">'+esc(title)+'</div>';
}
/* 画像时间线（FR-14 / A.8）：仅取当前瘤例结构化事实，七类节点统一为诊疗节点。
   治疗执行记录缺疗程/方案实例 ID 时按单次事实展示并标注“未分组”，不按名称或日期猜测分组。 */
var SP_TL_ORDER={'确诊':0,'手术':1,'放疗':2,'系统治疗':3,'其他抗肿瘤治疗':4,'治疗机构变化':5,'末次随访':6};
function spTlText(v){return v==null?'':String(v).trim()}
function spTlFirst(r,keys){for(var i=0;i<keys.length;i++){var v=spTlText(r[keys[i]]);if(v)return v}return ''}
function spTlActualStatus(s){
  s=spTlText(s); if(!s)return true;
  if(/^(planned|cancelled|canceled|pending|not[_ -]?performed|not[_ -]?done|not[_ -]?treated|unexecuted|revoked|void|voided|invalid|draft|scheduled|appointment|no[_ -]?show)$/i.test(s))return false;
  return !/计划|预约|未到诊|取消|作废|撤销|未执行|未实施|未开始|待执行|草稿/.test(s);
}
function spTlKind(r){
  var m=spTlText(spTlFirst(r,['mode','treatmentMode','treatmentType','category','type'])).toLowerCase();
  if(!m)return '';
  if(/介入|消融|tace|栓塞|射频|冷冻|粒子|热疗|光动力|intervention|ablation/.test(m))return '其他抗肿瘤治疗';
  if(/放疗|放射治疗|照射|radiotherapy|radiation/.test(m))return '放疗';
  if(/手术|surgery|operation/.test(m))return '手术';
  if(/化疗|靶向|免疫|内分泌|全身治疗|药物治疗|chemotherapy|targeted|immunotherapy|endocrine/.test(m))return '系统治疗';
  if(/^(其他|其他治疗|其他抗肿瘤治疗)$/.test(m))return '其他抗肿瘤治疗';
  return '';
}
/* 仅排除“单纯诊断性操作”；术式同时含切除/根治等治疗性操作（如保乳+前哨淋巴结活检）仍保留。 */
function spTlSurgeryIsDiagnosticOnly(name){
  var s=spTlText(name); if(!s)return false;
  if(!/活检|穿刺|探查|评估|麻醉|定位|细胞学|涂片/.test(s))return false;
  return !/切除|根治|清扫|保乳|重建|造瘘|移植|减瘤|减压|引流|姑息|消融|固定/.test(s);
}
function spTlWhen(raw){
  var s=spTlText(raw),d=spDate(s.slice(0,10)); if(!d)return null;
  var m=s.match(/[T ](\d{2}:\d{2})(?::(\d{2}))?/),tm='';
  if(m&&Number(m[1].slice(0,2))<24&&Number(m[1].slice(3))<60)tm=m[1]+(m[2]?':'+m[2]:'');
  return {date:d,time:tm};
}
function spTlHospitalKey(r){
  var n=window.SPTransfers&&window.SPTransfers.normalizeHospital?window.SPTransfers.normalizeHospital(r.hospital):r.hospital;
  return r.hospitalCode?'code:'+r.hospitalCode:'name:'+(n||r.hospital||'');
}
function spTlRecords(e){
  var cutoff=spCutoff(),death=spDate(e.deathDate),out=[],idx=0;
  function addList(list){
    (Array.isArray(list)?list:[]).forEach(function(r){
      if(!r||typeof r!=='object')return;
      var tid=spTlFirst(r,['tumorId','caseId','tumorCaseId']);
      if(tid&&e.id&&tid!==e.id)return;
      if(!spTlActualStatus(r.status||r.executionStatus||r.execStatus))return;
      var rawAt=spTlFirst(r,['executedAt','executedDate','actualAt','actualDate','treatmentDate','date','start','startDate']),when=spTlWhen(rawAt);
      if(!when||when.date>cutoff||(death&&when.date>death))return;
      var kind=spTlKind(r); if(!kind)return;
      var planName=spTlFirst(r,['plan','planName','regimen','regimenName','projectName','procedureName','treatmentName','operationName','surgeryName','drugName','name']);
      if(kind==='手术'&&spTlSurgeryIsDiagnosticOnly(planName))return;
      var instId=spTlFirst(r,['courseInstanceId','courseId','instanceId','treatmentInstanceId','regimenInstanceId','planInstanceId','projectInstanceId','procedureInstanceId','radiotherapyCourseId','seriesId']);
      var execId=spTlFirst(r,['executionId','executionEventId','eventId','surgeryExecutionId','recordId','id']);
      out.push({kind:kind,raw:r,idx:idx++,when:when,rawAt:rawAt,planName:planName,instId:instId,execId:execId,
        hospital:spTlFirst(r,['hospital','hospitalName','orgName','org','institution','institutionName']),
        hospitalCode:spTlFirst(r,['hospitalCode','orgId','orgCode','institutionCode','hospitalId']),
        source:spTlFirst(r,['source','sourceSystem'])||'治疗执行记录',
        modeRaw:spTlFirst(r,['mode','treatmentMode','treatmentType','category','type'])});
    });
  }
  addList(e.treatments); addList(e.treatmentVisits);
  return out;
}
function spTlRowOrder(a,b){
  if(a.when.date!==b.when.date)return a.when.date<b.when.date?-1:1;
  if(a.when.time!==b.when.time)return a.when.time<b.when.time?-1:1;
  return a.idx-b.idx;
}
function spTlLastFollowup(e,cutoff){
  var best=null;
  [e.followups,e.followUps,e.followupRecords,e.fuRecords].forEach(function(arr){
    if(!Array.isArray(arr))return;
    arr.forEach(function(r,i){
      if(!r||typeof r!=='object'||r.valid===false||r.isValid===false||r.deleted===true)return;
      var st=spTlFirst(r,['status','followStatus','fuStatus','state']);
      if(st&&/计划|预约|未到诊|取消|作废|草稿/.test(st))return;
      var w=spTlWhen(spTlFirst(r,['date','followupDate','followUpDate','fuDate','visitDate','actualDate','executedAt']));
      if(!w||w.date>cutoff)return;
      var cand={d:w.date,status:st||spTlFirst(r,['result','outcome']),time:w.time||'',idx:i};
      if(!best||cand.d>best.d||(cand.d===best.d&&(cand.time||'')>=(best.time||'')))best=cand;
    });
  });
  if(best)return best;
  var d=spDate(e.lastFu); if(!d||d>cutoff)return null;
  var status=spTlText(e.followStatus||e.followupStatus||e.fuStatus);
  if(status&&/计划|预约|未到诊|取消|作废|草稿/.test(status))return null;
  return {d:d,status:status,time:''};
}
function spTimelineNodes(e){
  var rows=spTlRecords(e),nodes=[],cutoff=spCutoff();
  function add(n){if(n&&n.d&&n.c)nodes.push(n)}
  var diagDate=spDate(spDiagnosisDate(e));
  if(diagDate&&diagDate<=cutoff){
    var tumor=spTumorName(e),stage=spStage(e),diag='确诊';
    if(tumor)diag+=' · '+tumor;
    if(stage&&stage!=='不详'&&stage!=='不适用')diag+=' '+stage;
    add({d:diagDate,c:diag,type:'确诊',time:''});
  }
  var groups={},groupKeys=[],instPlan={};
  rows.forEach(function(r,i){
    /* 系统治疗按方案/疗程实例＋机构分组，不把治疗方式拆进分组键：同一实例下化疗、免疫等可合并为一个节点。 */
    var family=r.kind==='系统治疗'?'系统治疗':r.kind;
    if(r.instId&&r.planName){var pk=family+'|'+r.instId;if(!instPlan[pk])instPlan[pk]=r.planName}
    var key,ungrouped=false;
    if(r.kind==='手术'){key=r.execId?'exec:'+r.execId:'row:'+i;ungrouped=!r.execId}
    else if(r.instId)key='inst:'+r.instId+'|'+spTlHospitalKey(r);
    else {key='exec:'+(r.execId||('row:'+i));ungrouped=true}
    key=family+'|'+key;
    if(!groups[key]){groups[key]={kind:r.kind,rows:[],ungrouped:ungrouped,instId:r.instId};groupKeys.push(key)}
    groups[key].rows.push(r);
  });
  groupKeys.forEach(function(key){
    var g=groups[key],list=g.rows.slice().sort(spTlRowOrder),first=list[0],name=first.planName;
    var family=g.kind==='系统治疗'?'系统治疗':g.kind;
    if(g.kind!=='手术'&&g.instId&&instPlan[family+'|'+g.instId])name=instPlan[family+'|'+g.instId];
    if(!name)for(var i=0;i<list.length;i++){if(list[i].planName){name=list[i].planName;break}}
    var hosp=first.hospital; if(!hosp)for(var j=0;j<list.length;j++){if(list[j].hospital){hosp=list[j].hospital;break}}
    var text=g.kind; if(name)text+=' · '+name; if(hosp)text+='（'+hosp+'）'; if(g.ungrouped)text+=' · 未分组';
    add({d:first.when.date,c:text,type:g.kind,time:first.when.time||'',ungrouped:g.ungrouped});
  });
  var derived=window.SPTransfers?window.SPTransfers.derive(rows.map(function(r){
    return {id:r.execId||r.instId||('tl-'+r.idx),source:r.source,date:r.rawAt,hospital:r.hospital,hospitalCode:r.hospitalCode,mode:r.modeRaw,plan:r.planName,status:r.raw.status};
  }),cutoff):null;
  ((derived&&derived.changes)||[]).forEach(function(x){
    var tm='',m=String(x.current&&x.current.stamp||'').match(/T(\d{2}:\d{2}(?::\d{2})?)/); if(m)tm=m[1];
    add({d:x.d,c:'治疗机构变化 · '+x.from+' → '+x.to,type:'治疗机构变化',time:tm});
  });
  var fu=spTlLastFollowup(e,cutoff);
  if(fu)add({d:fu.d,c:'末次随访'+(fu.status?' · '+fu.status:''),type:'末次随访',time:fu.time||''});
  nodes.forEach(function(n,i){n._i=i});
  nodes.sort(function(a,b){
    if(a.d!==b.d)return a.d<b.d?-1:1;
    var at=a.time||'',bt=b.time||'';
    if(at&&bt&&at!==bt)return at<bt?-1:1;
    if(!at&&bt)return 1;
    if(at&&!bt)return -1;
    var ao=SP_TL_ORDER[a.type],bo=SP_TL_ORDER[b.type];
    if(ao!==bo)return (ao==null?99:ao)-(bo==null?99:bo);
    return a._i-b._i;
  });
  nodes.forEach(function(n){delete n._i});
  return nodes;
}
function spTlItemHtml(nd,i){
  return '<div class="sp-tl-item" data-i="'+i+'" data-date="'+esc(nd.d)+'" data-type="'+esc(nd.type||'')+'"><div class="sp-tl-date">'+esc(nd.d)+'</div><div class="sp-tl-content">'+esc(nd.c)+'</div></div>';
}
function spTimeline(e){
  var uniq=spTimelineNodes(e),pid=spPatientKey(e);
  window._spTlNodes=window._spTlNodes||{}; window._spTlNodes[pid]=uniq;
  var toolbar='<div class="sp-tl-toolbar">'+
    '<label>时间范围</label><input type="date" id="spTlFrom_'+pid+'" class="sp-tl-date" onchange="window._spTlFilter(\''+pid+'\')">'+
    '<span>至</span><input type="date" id="spTlTo_'+pid+'" class="sp-tl-date" onchange="window._spTlFilter(\''+pid+'\')">'+
    '<button class="btn btn-ghost btn-xs" onclick="window._spTlTrace(\''+pid+'\')">从结局逆向回溯</button>'+
    '<button class="btn btn-ghost btn-xs" onclick="window._spTlExport(\''+pid+'\')">导出CSV</button>'+
    '<button class="btn btn-ghost btn-xs" onclick="window._spTlExportPdf(\''+pid+'\')">导出PDF</button>'+
    '</div>';
  var legend='<div class="sp-tl-legend"><span><i style="background:var(--color-primary)"></i>诊疗节点</span></div>';
  if(!uniq.length)return toolbar+legend+'<div class="sp-tl-empty sp-chart-empty" style="height:auto;padding:18px">暂无有效诊疗节点</div>';
  /* 增量分页：首批 100 条，逐批追加，全部节点可达且不重复、不遗漏。 */
  var shown=Math.min(uniq.length,100);
  var more=uniq.length>shown?'<div class="sp-tl-more" id="spTlMore_'+pid+'"><button class="btn btn-ghost btn-xs" onclick="window._spTlMore(\''+pid+'\')">加载更多（已显示 '+shown+' / 共 '+uniq.length+' 条）</button></div>':'';
  return toolbar+legend+'<div class="sp-timeline sp-tl-list" id="spTlList_'+pid+'">'+uniq.slice(0,shown).map(spTlItemHtml).join('')+'</div>'+more;
}
window._spTlMore=function(pid){
  var nodes=(window._spTlNodes||{})[pid]||[],list=document.getElementById('spTlList_'+pid); if(!list)return;
  var current=list.querySelectorAll('.sp-tl-item').length,next=Math.min(nodes.length,current+100),html='';
  for(var i=current;i<next;i++)html+=spTlItemHtml(nodes[i],i);
  list.insertAdjacentHTML('beforeend',html);
  var more=document.getElementById('spTlMore_'+pid);
  if(next>=nodes.length){if(more)more.remove()}
  else if(more){var btn=more.querySelector('button');if(btn)btn.textContent='加载更多（已显示 '+next+' / 共 '+nodes.length+' 条）'}
  window._spTlFilter(pid);
};
/* 时间轴交互：时间范围筛选、从结局逆向回溯（回溯链）、导出 CSV/PDF */
window._spTlFilter=function(pid){
  var g=function(id){var el=document.getElementById(id+'_'+pid);return el?el.value:''};
  var f=g('spTlFrom'),t=g('spTlTo');
  var list=document.getElementById('spTlList_'+pid); if(!list)return;
  Array.prototype.forEach.call(list.querySelectorAll('.sp-tl-item'),function(el){
    var d=el.getAttribute('data-date');
    var ok=(!f||d>=f)&&(!t||d<=t);
    el.style.display=ok?'':'none';
  });
};
window._spTlTrace=function(pid){
  var nodes=(window._spTlNodes||{})[pid]||[];
  var list=document.getElementById('spTlList_'+pid); if(!list)return;
  var items=list.querySelectorAll('.sp-tl-item');
  /* 新时间线只有诊疗节点：以最后节点为结局，逆序回溯到最早节点。 */
  Array.prototype.forEach.call(items,function(el){
    el.classList.remove('sp-tl-trace');
    var idx=Number(el.getAttribute('data-i'));
    if(Number.isFinite(idx)&&idx>=0&&idx<nodes.length)el.classList.add('sp-tl-trace');
  });
  var chain=[];
  for(var k=nodes.length-1;k>=0;k--)chain.push(nodes[k].d+' '+nodes[k].c);
  var old=list.parentNode.querySelector('.sp-tl-chain'); if(old)old.remove();
  if(chain.length>1){
    var bar=document.createElement('div'); bar.className='sp-tl-chain';
    bar.innerHTML='<b>回溯链（结局 → 起点逆序）</b>'+chain.map(function(c,i){return '<span class="ln">'+(i+1)+'. '+esc(c)+'</span>'}).join('');
    list.after(bar);
  }
};
window._spTlExportPdf=function(pid){
  var nodes=(window._spTlNodes||{})[pid]||[]; if(!nodes.length)return;
  var w=window.open('','_blank');
  if(!w){toast('浏览器拦截了新窗口，请允许弹窗后重试','error');return}
  var rows=nodes.map(function(nd){return '<tr><td>'+esc(nd.d)+'</td><td>'+esc(nd.type||'')+'</td><td>'+esc(nd.c)+'</td></tr>'}).join('');
  w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>患者诊疗时间线</title><style>body{font-family:"Microsoft YaHei",sans-serif;padding:24px}h2{margin:0 0 4px}p{color:#64748b;font-size:12px;margin:0 0 14px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:6px 10px;font-size:12px;text-align:left}th{background:#f1f5f9}</style></head><body>'+
    '<h2>患者诊疗时间线</h2><p>患者标识 '+esc(pid)+' · 导出时间 '+new Date().toISOString().slice(0,19).replace('T',' ')+' · 共 '+nodes.length+' 个诊疗节点 · 江西省肿瘤登记直报信息管理系统</p>'+
    '<table><thead><tr><th>时间</th><th>节点类型</th><th>节点描述</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    '</body></html>');
  w.document.close();
  w.focus(); w.print();
};
window._spTlExport=function(pid){
  var nodes=(window._spTlNodes||{})[pid]||[]; if(!nodes.length)return;
  var header='时间\t节点类型\t节点描述\n';
  var body=nodes.map(function(nd){return [nd.d,nd.type||'',nd.c].join('\t')}).join('\n');
  var blob=new Blob(['\ufeff'+header+body],{type:'text/csv;charset=utf-8'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='时间轴_'+pid+'_'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.appendChild(a);a.click();a.remove();
};
/* 检查检验记录：可信度判定（记录来源决定档位）+ 质量评分（只看必填字段是否齐全） */
/* 可信度：低=记录名带「外省/转档」；中=缺审核或技师签名，或签名齐但无结构化明细/省影像云依据；高=签名齐且有结构化明细或省影像云依据。可信度独立判断，不参与质量评分。 */
function spExamConf(x){
  if(/外省|转档/.test(x.n||''))return '低';
  if(!x.review||!x.tech)return '中';
  if(x.items||/省影像云/.test(x.rmk||''))return '高';
  return '中';
}
function spExamConfCls(c){return c==='高'?'sp-conf-high':c==='中'?'sp-conf-mid':'sp-conf-low'}
function spExamConfTip(c,x){
  if(c==='低')return '可信度低：外院/转档记录，本系统未参与采集与审核，使用前请核对原始报告';
  var ev=[];
  if(x&&x.review&&x.tech)ev.push('技师/审核医师签名齐全');
  if(x&&x.rmk&&/省影像云/.test(x.rmk))ev.push('影像资料经省影像云规范上传');
  if(x&&x.items)ev.push('检验结果为结构化逐项明细');
  return '可信度高：'+(ev.join('，')||'报告要素齐全')+'，来源可追溯';
}
/* 质量评分：只看必填字段有没有填，每项等权。
   得分 = 已填必填字段数 ÷ 应填必填字段总数 × 100，四舍五入取整；
   A 档=100 分（字段齐全），B 档=80~99 分（有缺项），C 档=<80 分（缺项较多）。
   所有报告共用的必填字段，加上按报告类型追加的必填字段。可信度另算，不影响本分。 */
var SP_EXAM_COMMON_FIELDS=[
  ['d','报告日期'],['k','报告类型'],['n','项目名称'],['org','报告机构'],
  ['r','结果摘要'],['y','结果结论'],['rid','报告单号'],['abn','异常标志'],
  ['review','审核医师'],['tech','技师签名']
];
var SP_EXAM_TYPE_FIELDS={
  '检查':[['j','检查所见'],['body','检查部位'],['method','检查方法']],
  '检验':[['sno','样本号'],['items','检验逐项明细']]
};
function spExamFieldFilled(x,key){
  var v=x[key];
  if(key==='abn')return typeof v==='boolean';
  if(Array.isArray(v))return v.length>0;
  if(typeof v==='string')return v.trim()!=='';
  return v!==null&&v!==undefined;
}
function spExamFieldCheck(x){
  x=x||{};
  var fields=SP_EXAM_COMMON_FIELDS.concat(SP_EXAM_TYPE_FIELDS[x.k]||[]).map(function(f){
    return {key:f[0],label:f[1],ok:spExamFieldFilled(x,f[0])};
  });
  var filled=fields.filter(function(f){return f.ok}).length;
  var total=fields.length;
  return {score:total?Math.round(filled/total*100):0,filled:filled,total:total,fields:fields,missing:fields.filter(function(f){return !f.ok}).map(function(f){return f.label})};
}
function spExamScore(x){return spExamFieldCheck(x).score}
function spExamGrade(s){return s===100?'A':s>=80?'B':'C'}
function spExamGradeCls(g){return g==='A'?'high':g==='B'?'mid':'low'}
function spExamScoreTip(x){
  var c=spExamFieldCheck(x);
  return '质量评分 '+c.score+' 分（'+spExamGrade(c.score)+' 档：必填字段已填 '+c.filled+' / '+c.total+' 项'+(c.missing.length?'，缺：'+c.missing.join('、'):'，字段齐全')+'）';
}
function spExamSum(list){
  var avg=Math.round(list.reduce(function(a,x){return a+spExamScore(x)},0)/(list.length||1));
  var cnt={高:0,中:0,低:0};
  list.forEach(function(x){cnt[spExamConf(x)]++});
  return '<div class="sp-exam-sum"><span>共 <b>'+list.length+'</b> 条</span><span>平均质量评分 <b>'+avg+'</b> 分</span><span>可信度：<b>高 '+cnt['高']+'</b> / 中 '+cnt['中']+' / 低 '+cnt['低']+'</span></div>';
}
function spExamBar(pid,n){
  return '<div class="sp-filter-bar sp-exam-bar">'+
    '<div class="form-group"><label>类型</label><select id="spExam_K_'+pid+'" onchange="window._spExamFilter(\''+pid+'\')"><option value="">全部</option><option>检查</option><option>检验</option></select></div>'+
    '<div class="form-group"><label>质量评分</label><select id="spExam_Q_'+pid+'" onchange="window._spExamFilter(\''+pid+'\')"><option value="">全部</option><option value="A">A（齐全）</option><option value="B">B（有缺项）</option><option value="C">C（缺项较多）</option></select></div>'+
    '<div class="form-group"><label>开始日期</label><input type="date" id="spExam_From_'+pid+'" onchange="window._spExamFilter(\''+pid+'\')"></div>'+
    '<div class="form-group"><label>结束日期</label><input type="date" id="spExam_To_'+pid+'" onchange="window._spExamFilter(\''+pid+'\')"></div>'+
    '<div class="form-group wide"><label>关键字</label><input id="spExam_Q2_'+pid+'" placeholder="项目 / 来源 / 结果" oninput="window._spExamFilter(\''+pid+'\')"></div>'+
    '<div class="sp-filter-actions"><button class="btn btn-ghost btn-sm" onclick="window._spExamReset(\''+pid+'\')">重置</button>'+
      '<span class="sp-exam-count" id="spExamCount_'+pid+'">'+n+' / '+n+' 条</span></div>'+
  '</div>';
}
window._spExamFilter=function(pid){
  var g=function(id){var el=document.getElementById(id+'_'+pid);return el?el.value:''};
  var k=g('spExam_K'),q=g('spExam_Q'),f=g('spExam_From'),t=g('spExam_To'),kw=g('spExam_Q2').trim();
  var list=SP_EXAMS[pid]||[];
  var shown=0;
  Array.prototype.forEach.call(document.querySelectorAll('#spExamBody_'+pid+' tr'),function(tr){
    var x=list[Number(tr.getAttribute('data-i'))]; if(!x)return;
    var ok=(!k||x.k===k)&&(!f||x.d>=f)&&(!t||x.d<=t)&&(!q||spExamGrade(spExamScore(x))===q)&&(!kw||(x.n+' '+x.r+' '+(x.org||'')).indexOf(kw)>=0);
    tr.style.display=ok?'':'none';
    if(ok)shown++;
  });
  var cnt=document.getElementById('spExamCount_'+pid);
  if(cnt)cnt.textContent=shown+' / '+list.length+' 条';
};
window._spExamReset=function(pid){
  ['spExam_K','spExam_Q','spExam_From','spExam_To','spExam_Q2'].forEach(function(id){
    var el=document.getElementById(id+'_'+pid); if(el)el.value='';
  });
  window._spExamFilter(pid);
};
function spExamTable(pid){
  var list=SP_EXAMS[pid]||[];
  if(!list.length)return '<div class="sp-chart-empty">暂无检查检验记录</div>';
  var rows=list.map(function(x,i){
    var conf=spExamConf(x),score=spExamScore(x),grade=spExamGrade(score);
    return '<tr data-i="'+i+'" data-d="'+esc(x.d)+'" data-conf="'+esc(conf)+'" data-score="'+score+'">'+
      '<td>'+esc(x.d)+'</td>'+
      '<td>'+badge(x.k,x.k==='检查'?'badge-info':'badge-accent')+'</td>'+
      '<td>'+esc(x.n)+'</td>'+
      '<td>'+esc(x.org)+'</td>'+
      '<td class="txt"'+(x.abn?' style="color:var(--color-danger-fg)"':'')+'>'+esc(x.r)+'</td>'+
      '<td style="text-align:center"><span class="sp-conf '+spExamConfCls(conf)+'" title="'+esc(spExamConfTip(conf,x))+'">'+esc(conf)+'</span></td>'+
      '<td style="text-align:center"><span class="sp-qscore '+spExamGradeCls(grade)+'" title="'+esc(spExamScoreTip(x))+'"><span class="sp-qscore-bar"><i style="width:'+score+'%"></i></span><b>'+score+'</b></span></td>'+
      '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="window._spExamView(\''+pid+'\','+i+')">查看结果</button></td></tr>';
  }).join('');
  return spExamBar(pid,list.length)+spExamSum(list)+
    '<div class="sp-table-wrap"><table class="data-table" style="min-width:760px"><thead><tr><th style="width:96px">时间</th><th style="width:60px">类型</th><th style="width:200px">项目</th><th style="width:200px">来源</th><th class="txt">结果（结论）</th><th style="width:72px">可信度</th><th style="width:92px">质量评分</th><th style="width:88px">操作</th></tr></thead><tbody id="spExamBody_'+pid+'">'+rows+'</tbody></table></div>';
}
function spRefTable(pid){
 var e=tumorEvents.find(function(t){return t.id===pid}),derived=spInstitutionChanges(e),list=derived.changes;
 var note='<p class="sp-transfer-note">按患者全部治疗执行记录的时间顺序生成，治疗机构变化即记一条；同院连续治疗合并，跨院后返回保留记录。仅表示观察到的机构变化。</p>';
 if(derived.pending.length)note+='<details class="sp-transfer-note"><summary>'+derived.pending.length+' 条治疗记录待补全或确认时序</summary><ul>'+derived.pending.map(function(x){return '<li>'+esc(x.record.date||'日期未记录')+' · '+esc(x.record.hospital||'机构未记录')+' · '+esc(x.reason)+'</li>'}).join('')+'</ul></details>';
 if(!list.length)return note+'<div class="sp-chart-empty">'+(derived.state===null?'治疗记录不足，暂无法判定机构变化':'已有治疗记录未观察到机构变化')+'</div>';
 return note+'<div class="sp-table-wrap"><table class="data-table" style="min-width:760px"><thead><tr><th>变化日期</th><th>前次治疗机构</th><th>本次治疗机构</th><th>治疗依据</th><th>来源</th></tr></thead><tbody>'+list.map(function(x){
  return '<tr><td>'+esc(x.d)+'</td><td>'+esc(x.from)+'<div class="sp-transfer-evidence">前次治疗 '+esc(x.previous.date)+'</div></td><td>'+esc(x.to)+'<div class="sp-transfer-evidence">本次治疗 '+esc(x.current.date)+'</div></td><td>'+esc(x.previous.mode||'治疗')+' → '+esc(x.current.mode||'治疗')+'<div class="sp-transfer-evidence">'+esc(x.current.tumorName)+' · '+esc(x.current.plan||'—')+'</div></td><td>自动生成<div class="sp-transfer-evidence">治疗执行记录</div></td></tr>';
 }).join('')+'</tbody></table></div>';
}
function spRptSec(title,bodyHtml){return '<div class="sp-rpt-sec"><div class="sp-rpt-t">'+esc(title)+'</div><div class="sp-rpt-c">'+bodyHtml+'</div></div>'}
/* ================= 检查检验结果弹窗：字段严格对齐《江西省全民健康信息平台数据接口规范 V3.1》 =================
   对照口径（只展示接口文档存在的字段，不新增任何自定义字段）：
   · 检查 → 检查记录 examination_record（CDR_5411）  + 检查项目 examination_exam
   · 检验 → 检验记录 inspection_record（CDR_5401）   + 检验结果(常规) inspection_test_res
   影像 → 检查记录.image_link / innet_image_link / doc_format（附件类型 14DICOM）与 8.3 DICOM 影像采集接口
   注意：SP_EXAMS / tumorEvents / esc / badge 均为本 IIFE 私有，故必须内联，不可拆成外部脚本。 */
/* ---- 影像材料登记表：key = 检查日期|检查项目名（对应 检查记录.image_link / innet_image_link 所指的 DICOM 影像） ----
   src: 影像地址（data URI / 相对路径 / PACS 预览图 URL）  roi: 病灶标注（相对主图百分比）  size: 报告中的测量值  series: 序列 */
var EXAM_IMAGES = {
  '2026-01-19|胸部DR': {
    src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="760" height="760" viewBox="0 0 400 400">' +
      '<rect width="400" height="400" fill="#0d0d0d"/>' +
      '<ellipse cx="200" cy="212" rx="150" ry="176" fill="#1b1b1b"/>' +
      '<ellipse cx="140" cy="196" rx="62" ry="120" fill="#2c2c2c"/>' +
      '<ellipse cx="262" cy="196" rx="62" ry="120" fill="#2c2c2c"/>' +
      '<path d="M140 92 Q140 220 150 300" stroke="#3a3a3a" stroke-width="7" fill="none"/>' +
      '<path d="M262 92 Q262 220 252 300" stroke="#3a3a3a" stroke-width="7" fill="none"/>' +
      '<path d="M155 132 L185 146 M155 162 L188 174 M155 192 L186 202" stroke="#4a4a4a" stroke-width="4" fill="none"/>' +
      '<path d="M247 132 L217 146 M247 162 L214 174 M247 192 L216 202" stroke="#4a4a4a" stroke-width="4" fill="none"/>' +
      '<ellipse cx="200" cy="206" rx="46" ry="68" fill="#242424"/>' +
      '<ellipse cx="232" cy="150" rx="31" ry="27" fill="#737373" opacity="0.94"/>' +
      '<ellipse cx="232" cy="150" rx="31" ry="27" fill="none" stroke="#d0d0d0" stroke-width="1.3" stroke-dasharray="5 4"/>' +
      '<text x="20" y="32" fill="#8a8a8a" font-size="14" font-family="sans-serif">L</text>' +
      '<text x="368" y="32" fill="#8a8a8a" font-size="14" font-family="sans-serif">R</text>' +
      '<text x="20" y="386" fill="#6a6a6a" font-size="10" font-family="sans-serif">120kVp 4mAs STAND</text>' +
      '</svg>'),
    roi: { x: 58, y: 37, r: 11 },
    size: '3.2 × 2.7 cm'
  },
  '2026-01-28|胸部CT增强': {
    src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="760" height="760" viewBox="0 0 400 400">' +
      '<rect width="400" height="400" fill="#0b0b0b"/>' +
      '<ellipse cx="200" cy="200" rx="168" ry="158" fill="#202020"/>' +
      '<ellipse cx="200" cy="210" rx="150" ry="128" fill="#141414"/>' +
      '<ellipse cx="128" cy="205" rx="52" ry="86" fill="#2a2a2a" opacity="0.85"/>' +
      '<ellipse cx="272" cy="205" rx="52" ry="86" fill="#2a2a2a" opacity="0.85"/>' +
      '<path d="M150 240 Q200 268 250 240" stroke="#3d3d3d" stroke-width="8" fill="none"/>' +
      '<ellipse cx="200" cy="200" rx="30" ry="40" fill="#1c1c1c"/>' +
      '<ellipse cx="258" cy="152" rx="34" ry="30" fill="#8a8a8a" opacity="0.95"/>' +
      '<ellipse cx="258" cy="152" rx="34" ry="30" fill="none" stroke="#e0e0e0" stroke-width="1.3" stroke-dasharray="5 4"/>' +
      '<ellipse cx="176" cy="118" rx="17" ry="15" fill="#6f6f6f" opacity="0.9"/>' +
      '<ellipse cx="176" cy="118" rx="17" ry="15" fill="none" stroke="#cfcfcf" stroke-width="1.2" stroke-dasharray="4 3"/>' +
      '<text x="20" y="32" fill="#8a8a8a" font-size="14" font-family="sans-serif">L</text>' +
      '<text x="368" y="32" fill="#8a8a8a" font-size="14" font-family="sans-serif">R</text>' +
      '<text x="20" y="386" fill="#6a6a6a" font-size="10" font-family="sans-serif">WL 40 WW 400 CE</text>' +
      '</svg>'),
    roi: { x: 64, y: 38, r: 12 },
    size: '3.4 × 2.8 cm'
  }
};

var SP_PACS_STORE_CODE = '123502004266007916';   /* 影像云索引「存储单位代码」示例值（接口文档 8.x 影像云索引规则） */

/* 由结果提示（↑↓+）判定检查结果代码 CC04_30_017：1正常 2异常 3不确定 */
function spResCode(s) { return (s === '↑' || s === '↓' || s === '+') ? '2' : '1'; }

/* 按检查项目名称取影像材料（影像链接） */
function spExamImage(x) {
  var hit = null;
  Object.keys(EXAM_IMAGES).forEach(function (key) {
    if (hit) return;
    var parts = key.split('|');
    if (parts[0] === x.d && parts[1] === x.n) hit = EXAM_IMAGES[key];
  });
  return hit;
}
/* 影像云索引：身份证类型(6)-证件号码(34)-检查日期时间(14)-成像设备代码(13)-检查部位代码(9)-存储单位代码(18)，共 94 位 */
function spCloudIndex(e, x) {
  return spF('111') + '-' + spF(e && e.idNo || '', 34) + '-' + spF(x.d.replace(/\D/g, '') + '000000', 14) +
    '-' + spF('0', 13) + '-' + spF('0', 9) + '-' + spF(SP_PACS_STORE_CODE, 18);
}
function spF(v, n) { v = String(v == null ? '' : v); while (v.length < n) v += ' '; return v.slice(0, n); }

/* ---- 检验结果(常规)检出的定性/定量结果，统一展示为字符 ---- */
function spLabResultText(it) { return String(it[1] == null ? '' : it[1]); }

/* 通用「字段」表：rows = [[中文名称, 节点标识(仅代码留档，不展示), 值], ...]；界面只显示中文名称 */
function spFldTable(rows) {
  var body = rows.map(function (r) {
    var v = (r[2] === undefined || r[2] === null || r[2] === '') ? '—' : r[2];
    return '<tr><th class="spfx-k">' + esc(r[0]) + '</th><td class="spfx-v txt">' + (/^—$/.test(v) ? '—' : esc(String(v))) + '</td></tr>';
  }).join('');
  return '<div class="sp-table-wrap"><table class="data-table spfx-table"><tbody>' + body + '</tbody></table></div>';
}
function spFxRow(label, code, val) { return [label, code, val]; }

/* ---- 患者与就诊：检查/检验记录公共字段（只留认人认机构必需的字段） ---- */
function spVisitRows(e, x) {
  return [
    spFxRow('患者姓名', 'name', e && e.patient),
    spFxRow('性别名称', 'sex_name', e && e.sex),
    spFxRow('年龄（岁）', 'age', e ? e.age : ''),
    spFxRow('就诊机构名称', 'visit_org_name', x.org),
    spFxRow('检查/检验报告机构名称', 'report_organization_name', x.org)
  ];
}
function spJoinRows(list) { return list.map(function (r) { return r[2]; }).join(' / '); }

/* ---- 检查记录 examination_record + 检查项目 examination_exam ---- */
function spReportExam(e, x) {
  var html = '';
  html += '<div class="sp-rpt-sec"><div class="sp-rpt-t">患者与就诊信息</div><div class="sp-rpt-c">' +
    spFldTable(spVisitRows(e, x)) + '</div></div>';

  /* 签名（检查医师/技师/报告医师/审核医师）、编码类、链接类、备注类字段不进弹窗，接口直连时由对接层统一映射 */
  html += '<div class="sp-rpt-sec"><div class="sp-rpt-t">检查报告信息</div><div class="sp-rpt-c">' +
    spFldTable([
      spFxRow('记录名称', 'record_title', x.n),
      spFxRow('检查日期时间', 'execute_date', x.d),
      spFxRow('报告单编号', 'report_id', x.rid),
      spFxRow('检查申请科室名称', 'request_dept_name', x.dept),
      spFxRow('检查报告科室名称', 'report_dept_name', x.dept),
      spFxRow('检查目的', 'examination_purpose', x.purpose),
      spFxRow('检查报告结果（客观）', 'examination_display', x.j),
      spFxRow('检查报告结果（主观）', 'examination_result', x.y),
      spFxRow('参考意见或建议', 'suggestion', x.sug)
    ]) + '</div></div>';

  /* 检查项目（examination_exam）：表头即接口字段中文名称 */
  html += '<div class="sp-rpt-sec"><div class="sp-rpt-t">检查项目</div><div class="sp-rpt-c">' +
    '<div class="sp-table-wrap"><table class="data-table" style="min-width:420px"><thead><tr>' +
    '<th class="txt" style="width:34%">检查项目名称</th><th>检查部位名称</th><th>检查方法名称</th><th style="width:96px">检查结果名称</th>' +
    '</tr></thead><tbody><tr>' +
    '<td class="txt">' + esc(x.n) + '</td><td>' + esc(x.body || '—') + '</td><td>' + esc(x.method || '—') + '</td>' +
    '<td' + (x.abn ? ' style="color:var(--color-danger-fg);font-weight:700"' : '') + '>' + esc(x.abn ? '异常' : '正常') + '</td>' +
    '</tr></tbody></table></div></div></div>';

  return html;
}

/* ---- 检验记录 inspection_record + 检验结果(常规) inspection_test_res ---- */
function spReportLab(e, x) {
  var html = '';
  html += '<div class="sp-rpt-sec"><div class="sp-rpt-t">患者与就诊信息</div><div class="sp-rpt-c">' +
    spFldTable(spVisitRows(e, x)) + '</div></div>';

  /* 签名（检验医师/技师/报告/审核）、标本过程类、打印/自动审核标志、链接类字段不进弹窗 */
  html += '<div class="sp-rpt-sec"><div class="sp-rpt-t">检验报告信息</div><div class="sp-rpt-c">' +
    spFldTable([
      spFxRow('项目名', 'project_name', x.n),
      spFxRow('检验日期', 'inspection_date', x.d),
      spFxRow('检验报告单编号', 'report_id', x.rid),
      spFxRow('检验申请科室', 'request_dept_name', x.dept),
      spFxRow('检验报告科室', 'report_dept_name', x.dept),
      spFxRow('检验异常标志', 'exception_flag', x.abn ? '异常' : '正常'),
      spFxRow('检验报告结果-客观所见', 'report_result', x.j),
      spFxRow('检验报告结果-主观提示', 'report_subjectivity_result', x.y)
    ]) + '</div></div>';

  /* 检验结果(常规)（inspection_test_res）：无明细指标时，以记录级结果作为单条结果呈现 */
  var rows = x.items || [[x.n, x.r, '', '', x.abn ? '↑' : '']];
  var hasItems = !!x.items;
  var trs = rows.map(function (it) {
    var flag = it[4] || '', ab = spResCode(flag) === '2';
    var res = spLabResultText(it);
    return '<tr' + (ab ? ' class="sp-lab-abn"' : '') + '>' +
      '<td class="txt">' + esc(it[0]) + '</td>' +
      '<td style="font-weight:700">' + esc(res) + '</td>' +
      '<td>' + esc(it[2] || '—') + '</td>' +
      '<td>' + esc(it[3] || '—') + '</td>' +
      '<td>' + esc(ab ? '异常' : '正常') + '</td>' +
      '<td style="font-weight:700">' + (flag === '↑' || flag === '+' ? '<span style="color:var(--color-danger-fg)">' + esc(flag) + '</span>' : flag === '↓' ? '<span style="color:var(--color-primary)">↓</span>' : '') + '</td>' +
      '</tr>';
  }).join('');
  html += '<div class="sp-rpt-sec"><div class="sp-rpt-t">检验结果（常规）</div><div class="sp-rpt-c">' +
    '<div class="sp-table-wrap"><table class="data-table" style="min-width:560px"><thead><tr>' +
    '<th class="txt" style="width:32%">检验项目名称</th><th style="width:130px">检验定量结果</th><th style="width:90px">计量单位</th>' +
    '<th style="width:112px">参考值范围</th><th style="width:82px">检验结果名称</th><th style="width:48px">结果标识</th>' +
    '</tr></thead><tbody>' + trs + '</tbody></table></div>' +
    (hasItems ? '' : '<div class="spfx-note-line">该报告未回传逐项检验结果，以上为报告级结果。</div>') +
    '</div></div>';
  return html;
}

/* ---- 结论小结：只拼接口字段值（检验报告结果-主观提示 / 检查报告结果（主观）） ---- */
function spReportSummary(x) {
  if (x.k === '检查') return x.abn ? '<span class="sp-abn-mark">' + esc(x.y) + '</span>' : esc(x.y);
  return x.items ? esc(x.y) : (x.abn ? '<span class="sp-abn-mark">' + esc(x.r) + '</span>' : esc(x.r));
}

function spQualitySec(x) {
  var c = spExamFieldCheck(x), total = c.score, grade = spExamGrade(total), conf = spExamConf(x);
  var rows = c.fields.map(function (f) {
    return '<tr><td>' + esc(f.label) + '</td><td' + (f.ok ? '' : ' style="color:var(--color-danger-fg)"') + '>' + (f.ok ? '已填' : '缺失') + '</td></tr>';
  }).join('');
  return '<div class="sp-rpt-sec"><div class="sp-rpt-t">数据质量与可信度</div><div class="sp-rpt-c">' +
    '<div style="display:flex;align-items:center;gap:16px;margin-bottom:10px">' +
    '<span class="sp-qscore ' + spExamGradeCls(grade) + '" style="font-size:var(--fs-body)"><b style="font-size:20px">' + total + '</b> 分 · ' + grade + ' 档</span>' +
    '<span class="sp-conf ' + spExamConfCls(conf) + '" style="font-size:12px;line-height:18px">可信度：' + esc(conf) + '</span>' +
    '</div>' +
    '<p class="sp-cfg-hint">质量评分只按必填字段是否已填计算：已填 ' + c.filled + ' / ' + c.total + ' 项' + (c.missing.length ? '，缺：' + esc(c.missing.join('、')) : '，字段齐全') + '。可信度独立判定，不参与评分。</p>' +
    '<div class="sp-table-wrap"><table class="data-table" style="min-width:360px"><thead><tr><th style="width:180px">必填字段</th><th class="txt">填写情况</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<p class="sp-cfg-hint">可信度判定依据：' + esc(spExamConfTip(conf, x)) + '</p>' +
    '</div></div>';
}

/* ---- 主入口：检查检验结果查看器（表格内 onclick="window._spExamView(...)" 调用）---- */
function _spExamView(pid, i) {
  var x = (SP_EXAMS[pid] || [])[i]; if (!x) return;
  var e = tumorEvents.filter(function (t) { return t.id === pid; })[0];
  var img = x.k === '检查' ? spExamImage(x) : null;
  var hasImg = x.k === '检查';

  var info = [
    ['患者', e ? e.patient + '（' + e.sex + '，' + e.age + '岁）' : pid],
    ['日期', x.d],
    ['类别', x.k],
    ['机构', x.org]
  ].map(function (r) { return '<span><b>' + esc(r[0]) + '</b>' + esc(r[1]) + '</span>'; }).join('');

  var body = (x.k === '检查' ? spReportExam(e, x) : spReportLab(e, x));
  body += '<div class="sp-rpt-sec"><div class="sp-rpt-t">结论小结</div><div class="sp-rpt-c">' + spReportSummary(x) + '</div></div>';

  /* 安全调阅水印：患者姓名 · 调阅人 · 日期，斜向平铺，覆盖影像区与报告区，截图可溯源 */
  var wmUserEl = document.getElementById('currentUserName');
  var wmUser = (wmUserEl && String(wmUserEl.textContent || '').replace(/（[^）]*）|\([^)]*\)/g, '').trim()) || '当前用户';
  var wmNow = new Date();
  var wmDate = wmNow.getFullYear() + '-' + String(wmNow.getMonth() + 1).padStart(2, '0') + '-' + String(wmNow.getDate()).padStart(2, '0');
  var wmText = (e ? e.patient : pid) + ' · ' + wmUser + ' · ' + wmDate;
  var wmSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="170">' +
    '<text x="20" y="72" fill="rgba(100,116,139,0.20)" font-size="13" font-family="sans-serif" transform="rotate(-22 140 85)">' + esc(wmText) + '</text></svg>';
  var wmUri = encodeURIComponent(wmSvg).replace(/'/g, '%27');
  var wmLayer = '<div class="spvw-wm" aria-hidden="true" style="background-image:url(\'' + wmUri + '\')"></div>';

  spModalWide(
    '检查检验结果 · ' + x.n,
    '<div class="spvw' + (hasImg ? '' : ' spvw-narrow') + '">' +
    (hasImg ? spImagingPane(x, img, e) : '') +
    '<section class="spvw-pane spvw-pane-rpt">' +
    '<div class="spvw-rpt-body"><div class="spvw-info">' + info + '</div>' + body + '</div>' +
    '</section>' + wmLayer + '</div>',
    '<button class="btn btn-ghost btn-sm" data-sp-close>关闭</button>'
  );
}
window._spExamView = _spExamView;

/* ---- 影像阅片：只保留 放大 / 缩小 / 全屏 三个操作（全屏后再点一次退出，Esc 退出） ---- */
function spImagingPane(x, img, e) {
  var head = '<div class="spvw-pane-head"><span class="spvw-pane-title">影像资料</span>' +
    '<span class="spvw-pane-sub">' + esc(x.n) + ' · ' + esc(x.d) + '</span></div>';
  var zoomTools = [
    ['−', '缩小', 'data-sp-zoom="-1"'],
    ['+', '放大', 'data-sp-zoom="1"'],
    ['⛶', '全屏', 'data-sp-full="1"']
  ].map(function (t) {
    return '<button class="spvw-tool" type="button" ' + t[2] + ' title="' + t[1] + '">' +
      '<i>' + t[0] + '</i><span>' + t[1] + '</span></button>';
  }).join('');

  /* 影像云索引（接口文档 8.x 影像云索引规则）：按检查记录可定位 DICOM 原始序列 */
  var idx = spCloudIndex(e, x);
  /* 影像存储路径：按患者主索引归集到省影像云归档目录（对应检查记录.image_link） */
  var dir = String((e && e.idNo) || '').replace(/[^0-9Xx]/g, '') || 'anon';
  var imgPath = 'cloud://jiangxi-pacs/' + dir + '/' + x.d + '/' + String(x.n || 'exam').replace(/[\/\\s]+/g, '-') + '.dcm';

  if (!img) {
    return '<section class="spvw-pane spvw-pane-img">' + head +
      '<div class="spvw-viewer"><div class="spvw-noimg">' +
      '<div class="spvw-noimg-ico">🗂</div>' +
      '<div class="spvw-noimg-t">暂无影像</div>' +
      '<div class="spvw-noimg-h">该检查未回传影像，可查看右侧报告</div>' +
      '</div>' +
      '<div class="spvw-index"><span>影像云索引</span><code>' + esc(idx) + '</code></div>' +
      '</div></section>';
  }

  var roiStyle = img.roi
    ? 'left:' + img.roi.x + '%;top:' + img.roi.y + '%;width:' + (img.roi.r * 2) + '%;padding-bottom:' + (img.roi.r * 2) + '%'
    : '';

  return '<section class="spvw-pane spvw-pane-img">' + head +
    '<div class="spvw-viewer">' +
    '<div class="spvw-stage">' +
    '<div class="spvw-zoomwrap">' +
    '<img class="spvw-img" src="' + img.src + '" alt="' + esc(x.n) + '">' +
    (roiStyle ? '<div class="spvw-roi" style="' + roiStyle + '"></div>' : '') +
    '</div>' +
    '<div class="spvw-ovl">' +
    '<div>检查项目：' + esc(x.n) + '</div>' +
    '<div>检查日期：' + esc(x.d) + '</div>' +
    '<div>检查机构：' + esc(x.org) + '</div>' +
    '</div>' +
    (img.size ? '<div class="spvw-measure">◉ ' + esc(img.size) + '</div>' : '') +
    '</div>' +
    '<div class="spvw-tools">' + zoomTools + '</div>' +
    '<div class="spvw-index"><span>影像云索引</span><code>' + esc(idx) + '</code></div>' +
    '<div class="spvw-index"><span>格式</span><code>DICOM</code></div>' +
    '<div class="spvw-index"><span>路径</span><code>' + esc(imgPath) + '</code></div>' +
    '</div></section>';
}

/* ---- 宽幅模态：与 spModal 同交互（点遮罩/×/关闭按钮关闭），仅尺寸与结构升级 ---- */
function spModalWide(title, bodyHtml, foot) {
  var mask = document.createElement('div');
  mask.className = 'spvw-mask';
  var box = document.createElement('div');
  box.className = 'spvw-box';
  box.innerHTML =
    '<div class="spvw-head">' +
    '<div class="spvw-head-t">' + esc(title) + '</div>' +
    '<button class="spvw-x" type="button" aria-label="关闭">×</button>' +
    '</div>' +
    '<div class="spvw-body">' + bodyHtml + '</div>' +
    (foot ? '<div class="spvw-foot">' + foot + '</div>' : '');
  mask.appendChild(box);
  mask.addEventListener('click', function (ev) { if (ev.target === mask) mask.remove(); });
  box.querySelector('.spvw-x').addEventListener('click', function () { mask.remove(); });
  box.querySelectorAll('[data-sp-close]').forEach(function (b) { b.addEventListener('click', function () { mask.remove(); }); });

  /* 放大 / 缩小 / 全屏 */
  var wrap = box.querySelector('.spvw-zoomwrap');
  var img = wrap && wrap.querySelector('.spvw-img');
  var zoom = 1, baseW = 100, baseH = 100;
  function applyZoom() {
    if (!img) return;
    img.style.width = (baseW * zoom) + '%';
    img.style.height = (baseH * zoom) + '%';
    wrap.classList.toggle('zoomed', zoom > 1);
  }
  box.querySelectorAll('[data-sp-zoom]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!img) return;
      var full = box.classList.contains('spvw-full');
      zoom = Math.min(4, Math.max(0.5, zoom + (Number(b.getAttribute('data-sp-zoom')) > 0 ? 0.25 : -0.25)));
      if (full) { baseW = 100; baseH = 100; }   /* 全屏下按舞台铺满再缩放 */
      applyZoom();
    });
  });
  var fullBtn = box.querySelector('[data-sp-full]');
  function toggleFull() {
    var on = box.classList.toggle('spvw-full');
    if (fullBtn) { fullBtn.querySelector('span').textContent = on ? '退出全屏' : '全屏'; fullBtn.classList.toggle('active', on); }
    zoom = 1; baseW = 100; baseH = 100; applyZoom();
  }
  if (fullBtn) fullBtn.addEventListener('click', toggleFull);
  mask.__spEsc = function (ev) {
    if (ev.key !== 'Escape') return;
    if (box.classList.contains('spvw-full')) { toggleFull(); ev.preventDefault(); }
    else { mask.remove(); }
  };
  document.addEventListener('keydown', mask.__spEsc);

  var mo = new MutationObserver(function () {
    if (!document.body.contains(mask)) { document.removeEventListener('keydown', mask.__spEsc); mo.disconnect(); }
  });
  mo.observe(document.body, { childList: true });

  (document.getElementById('pageContainer') || document.body).appendChild(mask);
  return mask;
}

/* ---- 样式注入（复用站点设计令牌） ---- */
(function () {
  var old = document.getElementById('spvw-style'); if (old) old.remove();
  var st = document.createElement('style');
  st.id = 'spvw-style';
  st.textContent = `
.spvw-mask{position:fixed;inset:0;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;z-index:1200;padding:24px}
.spvw-box{display:flex;flex-direction:column;width:min(1240px,100%);height:min(92vh,900px);background:var(--surface);border-radius:var(--radius-lg);box-shadow:0 24px 60px rgba(15,23,42,.34);overflow:hidden;transition:width .18s ease,height .18s ease,border-radius .18s ease}
.spvw-box.spvw-full{width:100vw;height:100vh;border-radius:0}
.spvw-mask:has(.spvw-full){padding:0}
.spvw-head{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;border-bottom:1px solid var(--color-border);flex:0 0 auto;background:var(--surface)}
.spvw-head-t{font-size:var(--fs-h2);font-weight:var(--fw-bold);color:var(--color-text-title)}
.spvw-x{width:30px;height:30px;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--color-text-muted);cursor:pointer;font-size:20px;line-height:1;transition:background var(--dur-fast)}
.spvw-x:hover{background:var(--color-gray-100);color:var(--color-text-title)}
.spvw-body{flex:1 1 auto;min-height:0;overflow:hidden;padding:0}
.spvw-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid var(--color-border);flex:0 0 auto;background:var(--surface)}

.spvw{display:grid;grid-template-columns:minmax(380px,460px) 1fr;height:100%;min-height:0;position:relative}
.spvw-wm{position:absolute;inset:0;z-index:40;pointer-events:none;background-repeat:repeat;background-position:0 0}
.spvw.spvw-narrow{grid-template-columns:1fr}
.spvw-pane{min-width:0;min-height:0;display:flex;flex-direction:column}
.spvw-pane-img{border-right:1px solid var(--color-border);background:var(--color-gray-25)}
.spvw-pane-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 16px;border-bottom:1px solid var(--color-border);flex:0 0 auto}
.spvw-pane-title{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);font-weight:var(--fw-bold);color:var(--color-text-title)}
.spvw-pane-title::before{content:'';width:3px;height:12px;background:var(--color-primary);border-radius:2px}
.spvw-pane-sub{font-size:var(--fs-xs);color:var(--color-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spvw-viewer{padding:14px;display:flex;flex-direction:column;gap:10px;overflow:auto;min-height:0}

.spvw-stage{position:relative;width:100%;aspect-ratio:1/1;background:#0a0a0a;border-radius:var(--radius-md);overflow:hidden;border:1px solid var(--color-gray-300)}
.spvw-zoomwrap{position:absolute;inset:0;overflow:auto;display:flex;align-items:flex-start;justify-content:center}
.spvw-zoomwrap.zoomed{align-items:flex-start}
.spvw-img{width:100%;height:100%;object-fit:contain;display:block;flex:0 0 auto}
.spvw-ovl{position:absolute;left:10px;top:10px;background:rgba(0,0,0,.62);color:#fff;font-size:10px;line-height:1.65;padding:7px 9px;border-radius:var(--radius-xs);max-width:78%;pointer-events:none;backdrop-filter:blur(3px)}
.spvw-ovl div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spvw-roi{position:absolute;border:2px dashed #ef4444;border-radius:50%;box-sizing:border-box;animation:spvwPulse 2s infinite;pointer-events:none}
@keyframes spvwPulse{0%,100%{opacity:1}50%{opacity:.5}}
.spvw-measure{position:absolute;right:10px;bottom:10px;background:rgba(220,38,38,.92);color:#fff;font-size:var(--fs-xs);font-weight:var(--fw-bold);padding:6px 10px;border-radius:var(--radius-sm);display:flex;align-items:center;gap:5px;pointer-events:none}

.spvw-tools{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.spvw-tool{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 2px;border:1px solid var(--color-border);background:var(--surface);border-radius:var(--radius-sm);font-size:var(--fs-2xs);color:var(--color-text-body);cursor:pointer;font-family:inherit;transition:all var(--dur-fast)}
.spvw-tool i{font-style:normal;font-size:14px;line-height:1;font-weight:var(--fw-bold)}
.spvw-tool:hover{border-color:var(--color-primary-300);color:var(--color-primary);background:var(--color-primary-50)}
.spvw-tool.active{background:var(--color-primary);border-color:var(--color-primary);color:var(--color-text-invert)}

.spvw-index{display:flex;flex-direction:column;gap:3px;font-size:var(--fs-2xs);color:var(--color-text-muted)}
.spvw-index code{display:block;font-family:ui-monospace,Consolas,monospace;font-size:10px;line-height:1.5;color:var(--color-text-body);background:var(--color-gray-100);border-radius:var(--radius-xs);padding:6px 8px;word-break:break-all}

.spvw-noimg{width:100%;aspect-ratio:1/1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:var(--color-gray-100);border:1px dashed var(--color-gray-300);border-radius:var(--radius-md);color:var(--color-text-muted);text-align:center;padding:20px}
.spvw-noimg-ico{font-size:30px;opacity:.5}
.spvw-noimg-t{font-size:var(--fs-body);font-weight:var(--fw-semibold);color:var(--color-text-body)}
.spvw-noimg-h{font-size:var(--fs-xs)}

.spvw-pane-rpt{background:var(--surface)}
.spvw-rpt-body{padding:16px 20px 22px;overflow:auto;min-height:0;flex:1 1 auto}
.spvw-info{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:var(--fs-sm);color:var(--color-text-body);margin-bottom:14px;padding-bottom:12px;border-bottom:1px dashed var(--color-border)}
.spvw-info b{color:var(--color-text-muted);font-weight:var(--fw-medium);margin-right:4px}

.sp-rpt-sec{margin-bottom:14px}
.sp-rpt-t{display:flex;align-items:baseline;gap:8px;font-size:var(--fs-sm);font-weight:var(--fw-bold);color:var(--color-text-title);margin-bottom:8px;padding-left:8px;border-left:3px solid var(--color-primary)}
.sp-rpt-c{font-size:var(--fs-sm);color:var(--color-text-body);line-height:1.7}
.spfx-note-line{margin-top:6px;font-size:var(--fs-2xs);color:var(--color-text-muted)}
.sp-table-wrap .spfx-table{width:100%;max-width:100%;table-layout:fixed;min-width:0}
.sp-table-wrap .spfx-table td.spfx-v,.sp-table-wrap .spfx-table th.spfx-k{white-space:normal;word-break:break-word;line-height:1.6;height:auto;padding-top:8px;padding-bottom:8px;vertical-align:top}
.spfx-table th.spfx-k{width:236px;font-weight:var(--fw-medium);color:var(--color-text-muted);font-size:var(--fs-xs);vertical-align:middle;background:var(--color-gray-25);white-space:nowrap}
.spfx-table th.spfx-k i{display:inline;font-style:normal;font-size:10px;font-family:ui-monospace,Consolas,monospace;color:var(--color-gray-400);font-weight:var(--fw-regular);margin-left:8px}
.spfx-table td.spfx-v{font-size:var(--fs-xs);line-height:1.65}

@media(max-width:1080px){
  .spvw{grid-template-columns:1fr;overflow:auto}
  .spvw-pane-img{border-right:0;border-bottom:1px solid var(--color-border)}
  .spvw-stage{aspect-ratio:16/10}
  .spvw-noimg{aspect-ratio:16/10}
}
`;
  document.head.appendChild(st);
})();

window._spRefView=function(pid,i){
 var e=tumorEvents.find(function(t){return t.id===pid});if(!e)return;
 var x=spInstitutionChanges(e).changes[i];if(!x)return;
 var body='<div class="sp-kv-grid">'+spKv('变化日期',x.d)+spKv('前次治疗机构',x.from)+spKv('本次治疗机构',x.to)+spKv('前次治疗',x.previous.date+' · '+(x.previous.mode||'治疗'))+spKv('本次治疗',x.current.date+' · '+(x.current.mode||'治疗'))+spKv('生成依据','按治疗执行时间识别机构变化')+'</div>';
 spModal('治疗机构变化',body,'<button class="btn btn-ghost btn-sm" data-sp-close>关闭</button>');
};
function spBlock(idx,title,bodyHtml,actionHtml){
  return '<div class="sp-profile-block"><div class="sp-block-head"><span class="sp-block-idx">'+idx+'</span><span class="sp-block-title">'+esc(title)+'</span>'+(actionHtml||'')+'</div><div class="sp-block-body">'+bodyHtml+'</div></div>';
}
/* 同一患者的全部瘤例（多原发）：按确诊日期升序、同日期按原发序号，首例为「原发」，其余为「第 N 原发」 */
function spPatientTumors(e){
  if(!e)return [];
  var pk=spPatientKey(e);
  var list=spUnique(tumorEvents.filter(function(x){var d=spDiagnosisDate(x),u=spUpdatedDate(x);return spPatientKey(x)===pk&&(!d||d<=spCutoff())&&(!u||u<=spCutoff())}),spTumorKey);
  list.forEach(function(x){x.__ord=spDate(spDiagnosisDate(x))||spDate(x.stageDate)||spDate(x.firstDate)||''});
  list.sort(function(a,b){
    if(a.__ord!==b.__ord)return a.__ord<b.__ord?-1:1;
    return (Number(a.tumorSeq)||0)-(Number(b.tumorSeq)||0);
  });
  return list;
}
function spTumorLabel(e,i){
  var seq=Number(e.tumorSeq);
  var n=seq>0?seq:(i+1);
  return n<=1?'原发':'第 '+n+' 原发';
}
/* 瘤例编号（与报告卡瘤序一致）：首例 T，其余 T2、T3… */
function spTumorNo(i){return i<=0?'T':'T'+(i+1)}
function spTumorSwitch(e){
  var list=spPatientTumors(e);
  if(list.length<2)return '';
  var multi=list.some(function(x){return x.multiPrimary===true});
  return '<div class="sp-tumor-switch" role="tablist" aria-label="多原发瘤例切换">'+
    '<span class="sp-tumor-switch-label">'+(multi?'多原发':'瘤例')+'<em>'+list.length+' 个瘤例</em></span>'+
    list.map(function(x,i){
      var on=x.id===e.id;
      return '<button type="button" role="tab" class="sp-tumor-tab'+(on?' active':'')+'" aria-selected="'+(on?'true':'false')+'" '+
        'title="'+esc('切换至 '+spTumorLabel(x,i)+'：'+spTumorName(x)+'（'+spStage(x)+'）')+'" '+
        'onclick="window._spSwitchTumor(\''+esc(x.id)+'\')">'+
        '<span class="sp-tumor-tab-no">'+esc(spTumorNo(i))+'</span>'+
        '<span class="sp-tumor-tab-txt">'+esc(x.laterality||x.site||'未填部位')+
        (on?'<span class="sp-tumor-tab-tag">'+esc(spTumorLabel(x,i))+'</span>':'')+'</span>'+
        '</button>';
    }).join('')+
    '</div>';
}
/* 质控评分：按数据质检结果扣分（严重20 / 警告10 / 提示5 / 缺失5），下限0；与「评分」（字段完整度）区分 */
function spQcScoreOf(e){
  var qa=spQcAudit(e);
  var severe=qa.abnormal.filter(function(a){return a.level==='严重'}).length;
  var warn=qa.abnormal.filter(function(a){return a.level==='警告'}).length;
  var tip=qa.abnormal.filter(function(a){return a.level==='提示'}).length;
  var score=Math.max(0,100-severe*20-warn*10-tip*5-qa.missing.length*5);
  var cls=score>=90?'adopted':(score>=70?'pending':'failed');
  return {score:score,cls:cls,total:qa.total,severe:qa.severe,missing:qa.missing.length};
}
/* 摘要条信息 chips：版本（画像快照链）/ 完整性评分 / 质控评分 / 数据更新时间 / 审核状态 */
function spAuditState(e){
  var comp=spProfileCompleteness(e);
  if(comp.rate>=100)return {label:'已审核',cls:'adopted'};
  if(comp.rate>=60)return {label:'待复核',cls:'pending'};
  return {label:'待完善',cls:'draft'};
}
function spPatientChips(e){
  var pid=spPatientKey(e);
  var snaps=(window._spSnapshots||[]).filter(function(s){return s.pid===pid});
  var ver=snaps.length?String(Math.max.apply(null,snaps.map(function(s){return s.ver}))):'—';
  var fill=spProfileFieldFillRate(e);
  var upd=spUpdatedDate(e)||spDate(e.lastFu)||'';
  var audit=spAuditState(e);
  var qcs=spQcScoreOf(e);
  return '<div class="sp-patient-chips">'+
    '<span class="sp-chip sp-chip-link" title="画像快照版本，点击查看历史快照" onclick="window._spSnapList(\''+esc(pid)+'\')"><span class="sp-chip-k">版本</span><span class="sp-chip-num">V'+esc(ver)+'</span></span>'+
    '<span class="sp-chip" title="完整度：已填字段数 ÷ 详情总字段数（已填 '+fill.ok+' / '+fill.n+' 个字段）"><span class="sp-chip-k">完整度</span><span class="sp-chip-num">'+fill.rate+'%</span></span>'+
    '<span class="sp-chip sp-chip-audit '+qcs.cls+'" title="质控评分：100 分起，严重问题 -20 / 警告 -10 / 提示 -5 / 缺失 -5（下限 0）；发现 '+qcs.total+' 项（严重 '+qcs.severe+' / 缺失 '+qcs.missing+'），点「数据质检」查看明细"><span class="sp-chip-k">质控评分</span><span class="sp-chip-num">'+qcs.score+'</span></span>'+
    '<span class="sp-chip" title="数据更新时间"><span class="sp-chip-k">更新</span><span class="sp-chip-num">'+esc(upd||'—')+'</span></span>'+
    '<span class="sp-chip sp-chip-audit '+audit.cls+'" title="审核状态：按核心字段完整度判定（100% 已审核 / ≥60% 待复核 / 其余待完善）"><span class="sp-chip-k">审核</span>'+esc(audit.label)+'</span>'+
    '</div>';
}
function spDetailPage(e){
  var tumors=spPatientTumors(e);
  var qa=spQcAudit(e);
  var qcBtn='<button class="btn btn-outline btn-sm sp-qc-btn" title="校验当前画像的缺失值与异常值" onclick="window._spQcOpen(\''+esc(e.id)+'\')">🔎 数据质检'+(qa.total?'<span class="sp-qc-badge">'+qa.total+'</span>':'')+'</button>';
  var head='<div class="sp-detail-back"><button class="btn btn-ghost btn-sm" onclick="window._spBackList()">← 返回患者列表</button></div>'+
    '<div class="sp-patient-strip">'+
    '<div class="sp-patient-avatar">'+esc(e.patient.charAt(0))+'</div>'+
    '<div class="sp-patient-id"><div class="sp-patient-name">'+esc(e.patient)+'<span class="sp-patient-meta">'+esc(spMaskIdNo(e.idNo))+' · 画像编号 '+esc(spMplId(e))+'</span></div>'+
    spPatientChips(e)+'</div>'+
    spTumorSwitch(e)+
    qcBtn+
    '<button class="btn btn-primary btn-sm" onclick="window._spSnapGen(\''+esc(e.id)+'\')">📷 生成画像快照</button>'+
    '<button class="btn btn-outline btn-sm" onclick="window._spSnapList(\''+esc(spPatientKey(e))+'\')">历史快照</button>'+
    '</div>';
  var b1=spProfileSectionBody(e,'burden');
  var b2=spProfileSectionBody(e,'tumor');
  var others=spOtherModes(e);
  var b3=spProfileSectionBody(e,'treat')+
    (others.length?'<div class="sp-note-inline">六类以外记录：'+esc(others.join('、'))+'（按实际记录展示）</div>':'');
  var b5=spProfileSectionBody(e,'outcome');
  var fuBtn='<button type="button" class="btn btn-outline btn-xs sp-block-action" title="查看该患者的随访记录列表" onclick="window._spViewFollowup(\''+esc(e.id)+'\')">查看随访</button>';
  var blocks='<div class="sp-profile-blocks">'+
    spBlock(1,'患者基础',b1)+
    spBlock(2,'肿瘤特征',b2)+
    spBlock(3,'诊疗过程',b3)+
    spBlock(4,'随访与结局',b5,fuBtn)+
    '</div>';
  var rfList=spInstitutionChanges(e).changes;
  var exP=spPanel('检查检验记录',spExamTable(e.id));
  var rfP=spPanel('治疗机构变化（'+rfList.length+'条）',spRefTable(e.id));
  var tl=spPanel('画像时间线',spTimeline(e));
  var survP=spSurvivalPanel(e);
  var planP=spPlanPanel(e);
  var cost=window.SPCost?window.SPCost.render(e,{patientKey:spPatientKey(e),patientTumorIds:spPatientTumors(e).map(function(t){return t.id}),today:spCutoff()}):'';
  return '<div class="sp-detail-shell">'+head+blocks+cost+exP+rfP+tl+survP+planP+'</div>';
}

/* ===================== 查看随访（画像详情「随访与结局」的跳转入口） =====================
   以患者主索引聚合其全部瘤例的随访记录；优先读取系统随访档案中的真实随访事件，
   对尚未接入随访档案的演示数据，回落到画像自身的末次随访 / 死亡结局节点。 */
function spFollowupEventsOf(e){
  var r=spFollowupRecord(e);
  if(r&&Array.isArray(r.events)&&r.events.length){
    return r.events.map(function(x,i){return {
      date:spDate(x.lastContact||x.date||x.followupDate)||'—',
      status:spKnown(x.status)?String(x.status):'—',
      summary:spFollowupEventSummary(x),
      source:spKnown(x.followupMethod)?String(x.followupMethod):(spKnown(r.source)?String(r.source):'随访档案'),
      card:spReportCardNo(e),
      seq:i+1
    }});
  }
  var rows=[];
  if(spVital(e)==='死亡'&&spDate(e.deathDate))rows.push({
    date:spDate(e.deathDate),status:'死亡',
    summary:'死亡结案'+(spKnown(e.deathCause)?' · '+String(e.deathCause):''),
    source:'随访与死亡登记',card:spReportCardNo(e),seq:1
  });
  if(spDate(e.lastFu)&&!(rows.length&&spDate(e.deathDate)===spDate(e.lastFu)))rows.push({
    date:spDate(e.lastFu),status:spFollowState(e)||e.followStatus||'随访记录',
    summary:'末次随访'+(spKnown(e.curPhase)?' · '+String(e.curPhase):''),
    source:'随访管理数据',card:spReportCardNo(e),seq:rows.length+1
  });
  return rows;
}
function spFollowupEventSummary(x){
  var parts=[];
  if(spKnown(x.efficacy))parts.push('疗效 '+String(x.efficacy));
  if(spKnown(x.recur)&&String(x.recur)!=='否')parts.push('复发/转移 '+String(x.recur));
  if(spKnown(x.cause)&&String(x.cause)!=='-')parts.push('根本死因 '+String(x.cause));
  if(spKnown(x.remark))parts.push(String(x.remark));
  return parts.length?parts.join(' · '):(spKnown(x.lostReason)?'失访原因 '+String(x.lostReason):'随访结局记录');
}
function spFollowupRecord(e){
  var card=spReportCardNo(e),list=window.followupData||[],postop=window.postopFollowupData||[];
  var byCard=function(r){return r&&(r.id===card||r.reportCardId===card)};
  return list.find(byCard)||postop.find(byCard)||null;
}
function spFollowupListPage(e){
  var tumors=spPatientTumors(e),rows=[];
  tumors.forEach(function(t){
    spFollowupEventsOf(t).forEach(function(x){
      rows.push({date:x.date,status:x.status,summary:x.summary,source:x.source,card:x.card,tumor:spTumorName(t)});
    });
  });
  rows.sort(function(a,b){return a.date==='—'?1:b.date==='—'?-1:String(b.date).localeCompare(String(a.date))});
  var rec=spFollowupRecord(e),link=rec
    ?'<button type="button" class="btn btn-outline btn-sm" onclick="window._spOpenFollowupArchive(\''+esc(e.id)+'\')">查看系统随访档案</button>'
    :'';
  var body=rows.length
    ?'<div class="sp-table-wrap"><table class="sp-fu-list-table"><thead><tr><th>序号</th><th>随访日期</th><th>随访状态</th><th>关联瘤例</th><th>报告卡编号</th><th>随访记录摘要</th><th>来源</th></tr></thead><tbody>'+
      rows.map(function(x,i){return '<tr><td>'+(i+1)+'</td><td>'+esc(x.date)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.tumor)+'</td><td>'+esc(x.card)+'</td><td>'+esc(x.summary)+'</td><td>'+esc(x.source)+'</td></tr>'}).join('')+
      '</tbody></table></div>'
    :'<div class="sp-fu-list-empty">该患者暂无可展示的随访记录；可在随访信息管理或术后随访中补录。</div>';
  return '<div class="sp-detail-shell">'+
    '<div class="sp-detail-back"><button class="btn btn-ghost btn-sm" onclick="window._spBackDetail()">← 返回患者画像</button></div>'+
    spPanel('查看随访 · '+e.patient,
      '<div class="sp-fu-list-toolbar"><span class="sp-fu-list-count">'+esc(spMaskIdNo(e.idNo))+' · MPL_ID '+esc(spMplId(e))+' · 共 '+rows.length+' 条随访记录 / '+tumors.length+' 个瘤例</span>'+
      link+'<button type="button" class="btn btn-outline btn-sm" onclick="window._spFollowupExport(\''+esc(e.id)+'\')">导出 CSV</button></div>'+
      body+
      '<div class="sp-cfg-hint">列表按患者主索引汇总全部瘤例；已接入随访档案的患者优先展示档案内的逐次随访事件，未接入时展示画像中已记录的末次随访与死亡结局，不推断缺失记录。</div>')+
    '</div>';
}
window._spViewFollowup=function(id){
  var e=tumorEvents.find(function(x){return x.id===id});
  if(!e)return;
  window._spFollowupBack={id:id,detail:_wbDetail};
  if(typeof window.setActiveMenu==='function')window.setActiveMenu('sp-patients');
  var box=document.getElementById('pageContainer');
  if(box)box.innerHTML=spFollowupListPage(e);
  if(typeof window.updateBreadcrumb==='function')window.updateBreadcrumb('sp-patients','查看随访');
  window.scrollTo(0,0);
};
window._spBackDetail=function(){
  var back=window._spFollowupBack||{};
  if(back.detail)_wbDetail=back.detail;
  window._spFollowupBack=null;
  if(typeof window.navigateTo==='function')window.navigateTo('sp-patients');
};
window._spOpenFollowupArchive=function(id){
  var e=tumorEvents.find(function(x){return x.id===id}),r=e&&spFollowupRecord(e);
  if(!r)return;
  window._spFollowupBack=window._spFollowupBack||{id:id,detail:_wbDetail};
  if(window.followupData&&window.followupData.indexOf(r)>=0&&typeof window.followupDetail==='function'){
    window.followupDetail(r.id);window._fuDetailBack='sp-patients';return;
  }
  if(typeof window.postopDetail==='function'){window.postopDetail(r.id);window._postopDetailBack='sp-patients'}
};
window._spFollowupExport=function(id){
  var e=tumorEvents.find(function(x){return x.id===id});if(!e)return;
  var head=['患者','MPL_ID','瘤例','报告卡编号','随访日期','随访状态','随访记录摘要','来源'];
  var rows=[];
  spPatientTumors(e).forEach(function(t){
    spFollowupEventsOf(t).forEach(function(x){rows.push([e.patient,spMplId(e),spTumorName(t),x.card,x.date,x.status,x.summary,x.source])});
  });
  var q=function(v){return '"'+String(v==null?'':v).replace(/"/g,'""')+'"'};
  spDownload(e.patient+'_随访记录.csv',[head].concat(rows).map(function(r){return r.map(q).join(',')}).join('\n'));
};

/* ===================== 个性化诊疗方案（画像详情末尾，按患者留存的自由文本） =====================
   人工录入的计划文本，不参与画像字段统计与完整度评分，也不回写病历数据。
   输入即记草稿（sessionStorage）：切换瘤例/返回列表/刷新后内容不丢；「保存」后写入 patient 级存档。 */
var SP_PLAN_KEY='jx.sp.plan.v1';
function spPlanStore(){try{return typeof localStorage!=='undefined'?localStorage:null}catch(e){return null}}
function spPlanAll(){
  var st=spPlanStore();if(!st)return {};
  try{var raw=JSON.parse(st.getItem(SP_PLAN_KEY)||'{}');return raw&&typeof raw==='object'?raw:{}}catch(e){return {}}
}
function spPlanSaved(pid){var all=spPlanAll();return (all[pid]&&typeof all[pid].text==='string')?all[pid]:{text:'',at:''}}
function spPlanDraft(pid){
  try{return typeof sessionStorage!=='undefined'?(sessionStorage.getItem(SP_PLAN_KEY+':'+pid)||''):''}catch(e){return ''}
}
function spPlanValue(pid){var d=spPlanDraft(pid);return d!==''?d:spPlanSaved(pid).text}
function spPlanPanel(e){
  var pid=spPatientKey(e),saved=spPlanSaved(pid),draft=spPlanDraft(pid),val=spPlanValue(pid);
  var dirty=draft!==''&&draft!==saved.text;
  var state='<span class="sp-plan-status'+(dirty?' dirty':'')+'" id="spPlanStatus_'+esc(pid)+'">'+(dirty?'未保存的修改':(saved.at?'已保存 · '+esc(saved.at):'尚未填写'))+'</span>'+
    '<span class="sp-plan-count" id="spPlanCount_'+esc(pid)+'">'+val.length+' 字</span>';
  var box='<div class="sp-plan-box">'+
    '<textarea class="sp-plan-input" id="spPlanInput_'+esc(pid)+'" maxlength="4000" placeholder="填写该患者的下一步诊疗计划、MDT 意见或随访安排；此处为人工记录，不回写病历、不参与画像统计。" oninput="window._spPlanInput(\''+esc(pid)+'\')">'+esc(val)+'</textarea>'+
    '<div class="sp-plan-actions"><span class="sp-plan-state">'+state+'</span>'+
      '<button class="btn btn-primary btn-sm" onclick="window._spPlanSave(\''+esc(pid)+'\')">保存方案</button>'+
      '<button class="btn btn-ghost btn-sm" onclick="window._spPlanUndo(\''+esc(pid)+'\')">撤销修改</button>'+
    '</div></div>';
  return spPanel('个性化诊疗方案',box+'<div class="sp-cfg-hint">按患者留存、可反复编辑；输入即记草稿，刷新不丢。此文本不参与画像字段统计与完整度评分，也不回写病历数据。</div>');
}
window._spPlanInput=function(pid){
  var el=document.getElementById('spPlanInput_'+pid);if(!el)return;
  try{if(typeof sessionStorage!=='undefined')sessionStorage.setItem(SP_PLAN_KEY+':'+pid,el.value)}catch(e){}
  var saved=spPlanSaved(pid),dirty=el.value!==saved.text;
  var st=document.getElementById('spPlanStatus_'+pid);if(st){st.textContent=dirty?'未保存的修改':(saved.at?'已保存 · '+saved.at:'尚未填写');st.className='sp-plan-status'+(dirty?' dirty':'')}
  var cnt=document.getElementById('spPlanCount_'+pid);if(cnt)cnt.textContent=el.value.length+' 字';
};
window._spPlanSave=function(pid){
  var el=document.getElementById('spPlanInput_'+pid);if(!el)return;
  var text=el.value,st=spPlanStore();if(!st){toast('浏览器存储不可用，无法保存','error');return}
  var all=spPlanAll();all[pid]={text:text,at:new Date().toISOString().slice(0,19).replace('T',' ')};
  try{st.setItem(SP_PLAN_KEY,JSON.stringify(all));
    if(typeof sessionStorage!=='undefined')sessionStorage.removeItem(SP_PLAN_KEY+':'+pid);
  }catch(e){toast('保存失败：存储空间不足','error');return}
  var s=document.getElementById('spPlanStatus_'+pid);if(s){s.textContent='已保存 · '+all[pid].at;s.className='sp-plan-status'}
  toast('诊疗方案已保存','success');
};
window._spPlanUndo=function(pid){
  var saved=spPlanSaved(pid),el=document.getElementById('spPlanInput_'+pid);
  if(el)el.value=saved.text;
  try{if(typeof sessionStorage!=='undefined')sessionStorage.removeItem(SP_PLAN_KEY+':'+pid)}catch(e){}
  var s=document.getElementById('spPlanStatus_'+pid);if(s){s.textContent=saved.at?'已保存 · '+saved.at:'尚未填写';s.className='sp-plan-status'}
  var cnt=document.getElementById('spPlanCount_'+pid);if(cnt)cnt.textContent=saved.text.length+' 字';
  if(typeof toast==='function')toast('已撤销未保存的修改，内容回到上次保存的版本');
};

/* ===================== 生存结局数据与疗效评价 =====================
   两段：疗效评估分析（按生存结局数据推算观察时长）→ 流行病学研究数据提取。 */
var SP_EPI_HEADER=['MPL_ID','姓名','性别','确诊年龄(岁)','户籍地','瘤种','原发部位','ICD-10','分期','确诊日期','首次治疗日期','末次随访','生存状态','随访状态','死亡日期','死因','死因分类','肿瘤相关性','生存月数','最近疗效评价'];
function spSurvivalPanel(e){
  var peers=e.site?tumorEvents.filter(function(x){return x.site===e.site}):[];
  return spPanel('生存结局与疗效评价',spEfficacyCompare(e,peers)+spEpiExportBlock());
}
/* 疗效评估分析：按首选治疗方式分组，给出例数、RECIST 分布、观察时长中位数 */
function spEfficacyCompare(e,peers){
  var head='<div class="sp-sub-head">疗效评估分析'+(e.site?' · '+esc(e.site)+' '+peers.length+' 例':'')+'</div>';
  if(!e.site)return head+'<div class="sp-chart-empty" style="height:auto;padding:18px">当前瘤例未记录原发部位，无法开展同癌种疗效对比</div>';
  if(peers.length<2)return head+'<div class="sp-chart-empty" style="height:auto;padding:18px">当前癌种仅 '+peers.length+' 例，样本不足不做疗效对比</div>';
  var selfMode=(Array.isArray(e.treatMode)&&e.treatMode[0])||'未记录';
  var by={};
  peers.forEach(function(x){
    var mode=(Array.isArray(x.treatMode)&&x.treatMode[0])||'未记录';
    if(!by[mode])by[mode]=[];
    by[mode].push(x);
  });
  var dist=function(list){
    var c={CR:0,PR:0,SD:0,PD:0},unk=0;
    list.forEach(function(x){if(c[x.recist]!==undefined)c[x.recist]++;else unk++});
    var s='CR '+c.CR+' / PR '+c.PR+' / SD '+c.SD+' / PD '+c.PD;
    return unk?s+' / 未评价 '+unk:s;
  };
  var dur=function(list){
    var ns=list.map(function(x){return spSurvival(x).n}).filter(function(n){return n!==null});
    return ns.length?(Math.round(spMedian(ns)*10)/10)+' 个月':'—';
  };
  var modes=Object.keys(by).sort(function(a,b){return by[b].length-by[a].length});
  var rows=modes.map(function(mode){
    return '<tr><td>'+esc(mode)+(mode===selfMode?' <span style="font-size:11px;color:var(--color-text-muted)">本例</span>':'')+'</td><td>'+by[mode].length+' 例</td><td>'+esc(dist(by[mode]))+'</td><td>'+esc(dur(by[mode]))+'</td></tr>';
  }).join('');
  return head+'<div class="sp-table-wrap"><table class="data-table" style="min-width:560px"><thead><tr><th style="width:140px">治疗方式</th><th style="width:70px">例数</th><th>RECIST 疗效分布</th><th style="width:120px">观察时长中位数</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<div class="sp-cfg-hint">按原发部位分组、组内按首选治疗方式对比；疗效取各瘤例最近一次 RECIST 记录；观察时长由确诊至死亡/末次随访的生存结局数据推算，为低可信度派生值，不等于总生存率。'+(peers.length<5?'同癌种样本量不足 5 例，仅作数据示意，不做统计推断。':'')+'</div>';
}
/* 流行病学研究数据提取：一行说明 + 导出按钮 */
function spEpiExportBlock(){
  var n=spUnique(tumorEvents,spTumorKey).length;
  return '<div class="sp-sub-head" style="margin-top:16px">流行病学研究数据提取</div>'+
    '<div class="sp-export-row"><button class="btn btn-outline btn-sm" onclick="window._spEpiExport()">⤓ 导出全队列流行病学数据集（CSV）</button>'+
      '<span class="sp-cfg-hint" style="margin:0">按患者×瘤例去重，共 '+n+' 例 × '+SP_EPI_HEADER.length+' 个字段：MPL_ID、人群特征、瘤种与分期、诊疗日期、死亡与生存结局、最近疗效评价；UTF-8 编码，Excel / R / SPSS 可直接打开。</span></div>';
}
window._spEpiExport=function(){
  var rows=spUnique(tumorEvents,spTumorKey);
  var header=SP_EPI_HEADER;
  var lines=rows.map(function(e){
    var sv=spSurvival(e);
    return [spMplId(e),e.patient,spProfileRead(e,'sex').text,spProfileRead(e,'age').text,spProfileRead(e,'region').text,
      spTumorName(e),e.laterality||'',spIcd10(e),spStage(e),spProfileRead(e,'diagdate').text,
      spProfileRead(e,'tfirst').text,spProfileRead(e,'lastfu').text,spVital(e),spFollowState(e),
      spProfileRead(e,'deathdate').text,e.deathCause||'',spProfileRead(e,'deathcausetype').text,spProfileRead(e,'deathtumorrel').text,
      sv.n===null?'':sv.n,e.recist||''].map(function(v){v=String(v==null?'':v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(',');
  });
  var blob=new Blob(['\ufeff'+header.join(',')+'\n'+lines.join('\n')],{type:'text/csv;charset=utf-8'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='流行病学数据集_'+spCutoff()+'_'+rows.length+'例.csv';
  document.body.appendChild(a);a.click();a.remove();
  toast('已导出 '+rows.length+' 条瘤例级数据（含 MPL_ID、结局与可信度口径字段）','success');
};

/* ===================== 全周期患者画像快照 =====================
   在详情页摘要条触发生成：提取关键指标、评估完整度、记录用途、自增版本；
   历史快照列表 / 版本对比 / 导出在详情页「历史快照」弹窗内查看，不另开页面。 */
window._spSnapshots=window._spSnapshots||[];
/* 终末画像归档「查看」用的临时快照（不写入历史快照列表，不改版本序列） */
window._spTempSnaps=window._spTempSnaps||{};
function spFindSnap(id){
  if(!id)return null;
  var list=window._spSnapshots||[];
  for(var i=0;i<list.length;i++)if(list[i].id===id)return list[i];
  return (window._spTempSnaps||{})[id]||null;
}
var SP_SNAP_NAME_LIMIT=60,SP_SNAP_NOTE_LIMIT=200;
/* 把详情页各面板的 HTML 转成只读快照：去掉按钮/输入/下拉等可写控件，
   下拉框保留当前选中值文本（如文档访问权限），保证留档信息不丢 */
function spSnapSanitize(html){
  if(!html)return '';
  if(typeof document==='undefined'||!document.createElement)return html;
  var box=document.createElement('div');
  box.innerHTML=html;
  Array.prototype.forEach.call(box.querySelectorAll('select'),function(sel){
    var opt=sel.options&&sel.selectedIndex>=0?sel.options[sel.selectedIndex]:null;
    var span=document.createElement('span');
    span.textContent=opt?opt.textContent:'';
    if(sel.parentNode)sel.parentNode.replaceChild(span,sel);
  });
  Array.prototype.forEach.call(box.querySelectorAll('button,input,textarea'),function(el){
    if(el.parentNode)el.parentNode.removeChild(el);
  });
  Array.prototype.forEach.call(box.querySelectorAll('.sp-tl-toolbar,.sp-exam-bar,.sp-filter-bar'),function(el){
    if(el.parentNode)el.parentNode.removeChild(el);
  });
  Array.prototype.forEach.call(box.querySelectorAll('table'),function(table){
    var opsIndex=-1;
    Array.prototype.forEach.call(table.querySelectorAll('thead th'),function(th,i){
      if(opsIndex<0&&/操作/.test(th.textContent))opsIndex=i;
    });
    if(opsIndex<0)return;
    Array.prototype.forEach.call(table.querySelectorAll('tr'),function(tr){
      var cells=tr.children;
      if(cells&&cells[opsIndex]&&cells[opsIndex].parentNode===tr)tr.removeChild(cells[opsIndex]);
    });
  });
  Array.prototype.forEach.call(box.querySelectorAll('*'),function(el){
    Array.prototype.slice.call(el.attributes||[]).forEach(function(a){
      if(/^on/i.test(a.name))el.removeAttribute(a.name);
    });
  });
  return box.innerHTML;
}
/* 快照捕获：详情页展示的全部患者相关数据——四个画像块（每个瘤例一套）、
   医疗费用、检查检验、治疗机构变化、画像时间线、生存结局与疗效评价、
   随访记录、个性化诊疗方案；均为生成当时的只读副本 */
function spCaptureDetail(e){
  var tumors=spPatientTumors(e),active=0;
  var views=tumors.map(function(t,i){
    if(t.id===e.id)active=i;
    var others=spOtherModes(t);
    var blocks={
      burden:spProfileSectionBody(t,'burden'),
      tumor:spProfileSectionBody(t,'tumor'),
      treat:spProfileSectionBody(t,'treat')+(others.length?'<div class="sp-note-inline">六类以外记录：'+esc(others.join('、'))+'（按实际记录展示）</div>':''),
      outcome:spProfileSectionBody(t,'outcome')
    };
    return {
      id:t.id,no:spTumorNo(i),label:spTumorLabel(t,i),name:spTumorName(t),
      site:t.laterality||t.site||'未填部位',blocks:blocks,
      followups:spFollowupEventsOf(t).map(function(x){return {date:x.date,status:x.status,summary:x.summary,source:x.source,card:x.card}})
    };
  });
  var pid=spPatientKey(e);
  return {
    activeTumor:active,tumors:views,
    cost:spSnapSanitize(window.SPCost?window.SPCost.render(e,{patientKey:pid,patientTumorIds:tumors.map(function(t){return t.id}),today:spCutoff()}):''),
    exams:spSnapSanitize(spPanel('检查检验记录',spExamTable(e.id))),
    ref:spSnapSanitize(spPanel('治疗机构变化（'+spInstitutionChanges(e).changes.length+'条）',spRefTable(e.id))),
    timeline:spSnapSanitize(spPanel('画像时间线',spTimeline(e))),
    survival:spSnapSanitize(spSurvivalPanel(e)),
    plan:spPlanValue(pid)
  };
}
/* 审核状态在生成快照时按当时的数据质检结果一次性判定并留档：
   缺失项与未核对的异常项均为 0 才通过；补录、忽略异常等后续操作不反写旧快照。 */
function spSnapshotAuditOf(e){
  var qa=spQcAudit(e);
  return {status:qa.total===0?'通过':'不通过',missing:qa.missing.length,abnormal:qa.abnormal.length};
}
function spSnapAuditOf(snap){
  return snap&&(snap.auditStatus==='通过'||snap.auditStatus==='不通过')?snap.auditStatus:'未判定';
}
function spSnapAuditBadge(snap){
  var st=spSnapAuditOf(snap),cls=st==='通过'?'passed':st==='不通过'?'failed':'unknown';
  var title;
  if(st==='未判定')title='历史快照未留存生成时的质检结果，无法补判';
  else if(st==='通过')title='生成快照时系统判定通过：数据质检无缺失项、无未核对异常项';
  else{
    title='生成快照时系统判定不通过';
    if(typeof snap.auditMissing==='number'&&typeof snap.auditAbnormal==='number')title+='（质检缺失 '+snap.auditMissing+' 项，异常 '+snap.auditAbnormal+' 项）';
  }
  if(st!=='未判定')title+='；结果已固化，不随当前质检变化';
  return '<span class="sp-snap-audit '+cls+'" title="'+esc(title)+'">'+esc(st)+'</span>';
}
/* 创建方式：人工创建 = 点击生成按钮；系统生成 = 产生画像修改记录时自动留档。
   每个创建入口显式写入 origin；历史快照按已有的 trigger/sourceEventId 识别自动留档，其余正常快照视为人工创建。 */
function spSnapOriginOf(snap){
  if(!snap)return '未记录';
  if(snap.origin==='人工创建'||snap.origin==='系统生成')return snap.origin;
  if(snap.trigger||snap.sourceEventId)return '系统生成';
  if(snap.eventId&&snap.ver!=null)return '人工创建';
  return '未记录';
}
function spSnapOriginTip(origin){
  if(origin==='人工创建')return '由操作人点击「生成画像快照」按钮创建';
  if(origin==='系统生成')return '画像产生修改记录时由系统自动创建';
  return '未留存创建方式';
}
function spSnapOriginBadge(snap){
  var origin=spSnapOriginOf(snap),cls=origin==='人工创建'?'manual':origin==='系统生成'?'system':'unknown';
  return '<span class="sp-snap-origin '+cls+'" title="'+esc(spSnapOriginTip(origin))+'">'+esc(origin)+'</span>';
}
function spBuildSnap(e,purpose,name,note,isFinal,origin){
  var tumors=spPatientTumors(e);
  var qc=null;
  try{qc=spSnapshotAuditOf(e)}
  catch(err){
    if(typeof console!=='undefined')console.warn('[specialty-portrait] 快照生成时质检判定失败，按不通过留档：'+(err&&err.message));
  }
  var keyMetrics=tumors.map(function(t){
    return {tumor:spTumorName(t),stage:spProfileRead(t,'stage').text,treatMode:(t.treatMode||[]).join('、'),vital:spVital(t),survival:spSurvival(t).text,diagDate:spProfileRead(t,'diagdate').text};
  });
  var comp=spProfileCompleteness(e),pid=spPatientKey(e);
  var prev=window._spSnapshots.filter(function(s){return s.pid===pid});
  var ver=prev.length+1;
  var final=!!isFinal;
  return {id:'SNAP-'+pid+'-V'+ver,pid:pid,mplId:spMplId(e),patient:e.patient,ver:ver,
    eventId:e.id,tumor:spTumorName(e),maskedId:spMaskIdNo(e.idNo),
    name:(name||'').trim()||(e.patient+(final?' 最终画像快照 V':' 画像快照 V')+ver),note:(note||'').trim(),
    at:new Date().toISOString().slice(0,19).replace('T',' '),purpose:purpose||'临床决策',cutoff:spCutoff(),
    stage:final?'终末最终':'事中',isFinal:final,
    origin:origin==='系统生成'?'系统生成':'人工创建',
    auditStatus:qc?qc.status:'不通过',
    auditMissing:qc?qc.missing:null,auditAbnormal:qc?qc.abnormal:null,
    keyMetrics:keyMetrics,completeness:comp.rate,completenessDetail:comp.ok+'/'+comp.n,tumorCount:tumors.length,
    detail:spCaptureDetail(e),
    fields:SP_PROFILE_FIELDS.map(function(f){return {key:f.key,label:f.label,value:spProfileRead(e,f.key).text,confidence:f.confidence,source:f.source}})};
}
function spSnapshot(e,purpose,name,note,isFinal,origin){
  var snap=spBuildSnap(e,purpose,name,note,isFinal,origin);
  window._spSnapshots.push(snap);
  /* 勾选「生成最终快照」：同步登记到 数据质控中心 ▸ 终末画像归档（待归档），
     失败只告警，不阻断画像侧生成 */
  if(snap.isFinal){
    try{
      var rec=spSyncFinalToArchive(snap,e);
      if(rec)snap.archiveId=rec.id;
    }catch(err){
      if(typeof console!=='undefined')console.warn('[specialty-portrait] 同步终末画像归档失败：'+(err&&err.message));
    }
  }
  return snap;
}
/* 最终快照 → 终末画像归档登记：
   优先补齐同瘤例/同身份证号下尚未归档的既有记录（该记录可能来自质控中心种子或上一轮流程），
   没有则新建一条「待归档」记录；不改已归档记录，避免覆盖归档留痕。
   QCC 未加载或未初始化时静默跳过（画像侧单独可用）。 */
function spSyncFinalToArchive(snap,e){
  var Q=window.QCC;
  if(!Q||!Q.db||!Array.isArray(Q.db.archives)||typeof Q.save!=='function')return null;
  var idNo=String((e&&e.idNo)||'').trim(),tumorId=String((e&&e.id)||'');
  var by=(typeof Q.currentUserLabel==='function')?Q.currentUserLabel():'系统';
  var note='画像侧最终快照 '+snap.id+' · V'+snap.ver+' · 完整性评分 '+snap.completeness;
  var hit=(Q.db.archives.filter(function(a){
    if(!a||a.status==='已归档')return false;
    return (tumorId&&a.tumorId===tumorId)||(idNo&&a.patientIdNo===idNo);
  }))[0]||null;
  if(hit){
    hit.snapshotAt=snap.at;
    hit.portraitSnapId=snap.id;
    hit.snapshotStage='终末最终';
    hit.logs=hit.logs||[];
    hit.logs.push({t:snap.at,type:'生成最终快照',by:by,note:note+'（补齐既有归档记录）'});
    Q.save();
  }else{
    var maxNo=0;
    Q.db.archives.forEach(function(a){
      var m=/^AR-\d{4}-(\d+)$/.exec(String((a&&a.id)||''));
      if(m)maxNo=Math.max(maxNo,Number(m[1]));
    });
    var year=String(snap.at||'').slice(0,4)||String(new Date().getFullYear());
    var vals={
      stage:spProfileRead(e,'stage').text||'',
      path:(e&&e.path)||spProfileRead(e,'path').text||'',
      diagDate:(e&&e.diagDate)||spProfileRead(e,'diagdate').text||'',
      vitalStatus:spVital(e)||'',
      deathDate:(e&&e.deathDate)||''
    };
    hit={id:'AR-'+year+'-'+String(maxNo+1).padStart(4,'0'),
      patient:snap.patient,patientIdNo:idNo,dept:(e&&(e.dept||e.department))||'—',tumorId:tumorId,
      status:'待归档',snapshotAt:snap.at,
      sources:[{source:'患者专科画像（最终快照）',values:vals}],
      archivedAt:'',archivedBy:'',access:'',
      portraitSnapId:snap.id,snapshotStage:'终末最终',
      logs:[{t:snap.at,type:'生成最终快照',by:by,note:note+'（来自患者专科画像）'}]};
    Q.db.archives.push(hit);
    Q.save();
  }
  return hit;
}
/* 偏差事件修正后自动留档旧版本快照：
   按画像记录 id（recordId）定位瘤例，复用手动快照的完整捕获口径，免弹窗直接入库；
   同一来源事件只留一条，重复提交不重复生成。meta = { sourceEventId, reason, before, after } */
window._spAutoSnapForRecord=function(recordId,meta){
  meta=meta||{};
  var e=tumorEvents.find(function(t){return t.id===recordId});
  if(!e)return null;
  var pid=spPatientKey(e);
  if(meta.sourceEventId&&window._spSnapshots.some(function(s){return s.pid===pid&&s.sourceEventId===meta.sourceEventId}))return null;
  var prev=window._spSnapshots.filter(function(s){return s.pid===pid});
  var ver=prev.length+1;
  var name=e.patient+' 偏差修正前快照 V'+ver;
  var note='来源事件 '+(meta.sourceEventId||'—')+(meta.reason?'；偏差原因：'+meta.reason:'');
  var snap=spSnapshot(e,'数据质控',name,note,false,'系统生成');
  snap.sourceEventId=meta.sourceEventId||'';
  snap.trigger='偏差事件修正';
  snap.before=meta.before||'';
  snap.after=meta.after||'';
  return snap;
};
/* 画像实际发生修改并写入操作日志后，系统自动留档当前版本。
   一次操作可产生多条字段级修改日志（如批量编辑、回溯），由调用方在整次操作完成后只调用一次。 */
function spAutoSnapshotForChange(e,entry){
  if(!e||!entry)return null;
  try{
    var pid=spPatientKey(e),ver=window._spSnapshots.filter(function(s){return s.pid===pid}).length+1;
    var action=entry.action||'画像修改';
    var fieldName=entry.field||'',meta=fieldName?spProfileField(fieldName):null;
    if(meta&&meta.label)fieldName=meta.label;
    var delta=(fieldName?' · '+fieldName:'')+((entry.before!==''||entry.after!=='')?'（'+entry.before+' → '+entry.after+'）':'');
    var snap=spSnapshot(e,'数据质控',e.patient+' 画像修改快照 V'+ver,'修改记录：'+action+delta,false,'系统生成');
    snap.trigger='画像修改';
    snap.changeAction=action;
    snap.sourceLogAt=entry.at||'';
    return snap;
  }catch(err){
    if(typeof console!=='undefined')console.warn('[specialty-portrait] 画像修改后自动留档失败：'+(err&&err.message));
    return null;
  }
}
/* 生成画像快照：弹窗表单填写名称/用途/备注，替代原先的 prompt 一行输入 */
window._spSnapGen=function(eid){
  var e=tumorEvents.find(function(t){return t.id===eid});if(!e)return;
  var pid=spPatientKey(e),prev=window._spSnapshots.filter(function(s){return s.pid===pid});
  var ver=prev.length+1,comp=spProfileCompleteness(e);
  var defaultName=e.patient+' 画像快照 V'+ver+'（'+spToday()+'）';
  var finalName=e.patient+' 最终画像快照 V'+ver+'（'+spToday()+'）';
  var purposeOpts=['临床决策','科研','疗效评价','流行病学分析','数据质控','其他'];
  var summary='<div class="sp-snap-summary"><b>'+esc(e.patient)+'</b><span class="sp-snap-chip">V'+ver+'</span>'+
    '<span class="sp-snap-chip">完整性评分 '+comp.rate+'</span><span>MPL_ID '+esc(spMplId(e))+'</span></div>';
  var form='<div class="sp-snap-form">'+summary+
    '<div class="sp-snap-row" id="spSnapNameRow"><label>快照名称<span class="req">*</span></label>'+
      '<input type="text" id="spSnapName" maxlength="'+SP_SNAP_NAME_LIMIT+'" value="'+esc(defaultName)+'" placeholder="如：陈建国 治疗前基线快照">'+
      '<span class="sp-snap-hint sp-snap-err">请填写快照名称</span></div>'+
    '<div class="sp-snap-row"><label>快照用途<span class="req">*</span></label>'+
      '<select id="spSnapPurpose">'+purposeOpts.map(function(p){return '<option>'+p+'</option>'}).join('')+'</select>'+
      '<div class="sp-snap-hint">用途将随快照留档，在历史快照列表与导出文件中展示。</div></div>'+
    '<div class="sp-snap-row"><label>快照备注（选填）</label>'+
      '<textarea id="spSnapNote" maxlength="'+SP_SNAP_NOTE_LIMIT+'" placeholder="补充快照背景，如纳入的治疗阶段、供哪个科室/课题使用…"></textarea>'+
      '<span class="sp-snap-count" id="spSnapNoteCount">0 / '+SP_SNAP_NOTE_LIMIT+'</span></div>'+
    '<div class="sp-snap-row sp-snap-final" id="spSnapFinalRow">'+
      '<label for="spSnapFinal"><input type="checkbox" id="spSnapFinal"> 生成最终快照</label>'+
      '<div class="sp-snap-hint" id="spSnapFinalHint">勾选后本条快照记为<b>终末最终</b>阶段（未勾选为事中），同步进入「终末画像归档」待归档列表，并在历史快照、详情与导出中标注；仍沿用患者版本序列，不覆盖既有快照。</div></div>'+
    '</div>';
  var mask=document.createElement('div');
  mask.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.5);z-index:2100;display:flex;align-items:center;justify-content:center;padding:24px';
  mask.innerHTML='<div style="background:#fff;border-radius:10px;max-width:560px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.3)">'+
    '<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--color-border)"><div style="font-size:16px;font-weight:700;color:var(--color-text-title)">生成画像快照</div><button type="button" data-snap-x style="width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:var(--color-text-muted);cursor:pointer;font-size:20px">×</button></div>'+
    '<div style="padding:18px">'+form+'</div>'+
    '<div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--color-border)"><button type="button" class="btn btn-ghost btn-sm" data-snap-x>取消</button><button type="button" class="btn btn-primary btn-sm" data-snap-ok>生成快照</button></div>'+
    '</div>';
  document.body.appendChild(mask);
  mask.querySelectorAll('[data-snap-x]').forEach(function(b){b.addEventListener('click',function(){mask.remove()})});
  mask.addEventListener('click',function(ev){if(ev.target===mask)mask.remove()});
  var note=mask.querySelector('#spSnapNote'),noteCount=mask.querySelector('#spSnapNoteCount');
  note.addEventListener('input',function(){noteCount.textContent=note.value.length+' / '+SP_SNAP_NOTE_LIMIT});
  /* 勾选「生成最终快照」：标记阶段 + 名称未被手动改写时同步默认名 */
  var finalBox=mask.querySelector('#spSnapFinal'),finalRow=mask.querySelector('#spSnapFinalRow'),nameEl0=mask.querySelector('#spSnapName');
  finalBox.addEventListener('change',function(){
    var on=finalBox.checked;
    finalRow.classList.toggle('on',on);
    var v=nameEl0.value.trim();
    if(on&&v===defaultName)nameEl0.value=finalName;
    else if(!on&&v===finalName)nameEl0.value=defaultName;
  });
  mask.querySelector('[data-snap-ok]').addEventListener('click',function(){
    var nameEl=mask.querySelector('#spSnapName'),name=nameEl.value.trim();
    if(!name){nameEl.parentNode.classList.add('invalid');nameEl.focus();return}
    nameEl.parentNode.classList.remove('invalid');
    var isFinal=!!finalBox.checked;
    var snap=spSnapshot(e,mask.querySelector('#spSnapPurpose').value,name,note.value,isFinal,'人工创建');
    mask.remove();
    toast('已生成'+(isFinal?'最终':'')+'画像快照 '+snap.name+'（'+snap.id+'，完整性评分 '+snap.completeness+(snap.archiveId?'，已同步至终末画像归档 '+snap.archiveId:'')+'）','success');
  });
};
/* 患者历史快照列表：宽幅弹窗；勾选任意两版对比，不再只能比最近两版；导出可选 CSV / PDF */
window._spSnapPicked={};
window._spSnapPick=function(pid,el){
  var id=el.getAttribute('data-snap');var arr=window._spSnapPicked[pid]||(window._spSnapPicked[pid]=[]);
  if(el.checked){if(arr.length>=2){el.checked=false;toast('最多勾选两版快照','error');return}arr.push(id)}
  else{var i=arr.indexOf(id);if(i>=0)arr.splice(i,1)}
  var btn=document.getElementById('spSnapCmpBtn_'+pid),hint=document.getElementById('spSnapCmpHint_'+pid);
  if(btn)btn.disabled=arr.length!==2;
  if(hint)hint.textContent=arr.length===2?'已选 2 版，点「对比所选」查看字段差异':(arr.length===1?'已选 1 版，再勾选一版即可对比':'勾选两版快照进行字段级对比');
};
function spSnapCloseMenus(){if(typeof document==='undefined')return;document.querySelectorAll('.sp-snap-menu.open').forEach(function(x){x.classList.remove('open');var b=x.querySelector('.sp-snap-ops');if(b)b.setAttribute('aria-expanded','false')});}
window._spSnapExportMenu=function(id,btn){
  var m=document.getElementById('spSnapMenu_'+id);if(!m)return;
  var wasOpen=m.classList.contains('open');
  spSnapCloseMenus();
  if(wasOpen)return;
  var btnEl=btn||m.querySelector('.sp-snap-ops'),listEl=m.querySelector('.sp-snap-menu-list');
  if(listEl&&listEl.offsetHeight&&btnEl&&typeof btnEl.getBoundingClientRect==='function'){
    var r=btnEl.getBoundingClientRect();
    m.classList.toggle('drop-up',r.bottom+listEl.offsetHeight+12>window.innerHeight);
  }
  m.classList.add('open');
  if(btnEl)btnEl.setAttribute('aria-expanded','true');
};
if(typeof document!=='undefined'&&!window._spSnapMenuBound){
  window._spSnapMenuBound=true;
  document.addEventListener('click',function(ev){var t=ev.target;if(t&&typeof t.closest==='function'&&t.closest('.sp-snap-menu'))return;spSnapCloseMenus();});
  document.addEventListener('keydown',function(ev){if(ev.key==='Escape')spSnapCloseMenus();});
}
window._spSnapList=function(pid){
  var list=(window._spSnapshots||[]).filter(function(s){return s.pid===pid}).sort(function(a,b){return a.ver-b.ver});
  if(!list.length){spModal('历史快照','<div class="sp-chart-empty">该患者尚未生成画像快照。点「📷 生成画像快照」生成第一份。</div>','<button class="btn btn-ghost" data-sp-close>关闭</button>');return;}
  window._spSnapPicked[pid]=[];
  var ordered=list.slice().reverse();
  function actMenu(s,isLast){
    return '<span class="sp-snap-menu'+(isLast?' drop-up':'')+'" id="spSnapMenu_'+esc(s.id)+'">'+
      '<button type="button" class="btn btn-outline btn-xs sp-snap-ops" aria-haspopup="menu" aria-expanded="false" onclick="window._spSnapExportMenu(\''+esc(s.id)+'\',this)">操作 ▾</button>'+
      '<span class="sp-snap-menu-list" role="menu">'+
      '<button type="button" role="menuitem" onclick="window._spSnapView(\''+esc(s.id)+'\')">查看详情</button>'+
      '<button type="button" role="menuitem" class="sp-snap-restore" title="把该快照的画像字段值恢复到当前画像（写回人工补录层并记操作日志）" onclick="window._spSnapRestore(\''+esc(s.id)+'\')">↺ 回溯</button>'+
      '<button type="button" role="menuitem" onclick="window._spSnapExport(\''+esc(s.id)+'\')">导出 CSV 表格</button>'+
      '<button type="button" role="menuitem" onclick="window._spSnapExportPdf(\''+esc(s.id)+'\')">导出 PDF 文档</button></span></span>';
  }
  var rows=ordered.map(function(s,idx){
    return '<tr data-snap-id="'+esc(s.id)+'"><td style="text-align:center"><input type="checkbox" class="sp-snap-pick" data-snap="'+esc(s.id)+'" aria-label="选择 '+esc(s.name||s.id)+' 参与对比" onchange="window._spSnapPick(\''+esc(pid)+'\',this)"></td>'+
      '<td class="sp-snap-idcell"><button type="button" class="sp-snap-id-link" title="点击快照编号查看详情" onclick="window._spSnapView(\''+esc(s.id)+'\')">'+esc(s.id)+'</button></td>'+
      '<td><span class="sp-snap-ver">V'+esc(String(s.ver))+'</span></td>'+
      '<td class="txt">'+esc(s.name||'—')+'</td>'+
      '<td class="txt sp-snap-notecell">'+esc(s.note||'—')+'</td>'+
      '<td>'+spSnapAuditBadge(s)+'</td>'+
      '<td>'+esc(s.at)+'</td><td>'+spSnapOriginBadge(s)+'</td><td>'+esc(s.purpose||'—')+'</td>'+
      '<td style="font-family:var(--font-num);font-weight:600">'+esc(String(s.completeness))+'</td>'+
      '<td class="sp-snap-opcell">'+actMenu(s,idx===ordered.length-1)+'</td></tr>';
  }).join('');
  var cmpbar='<div class="sp-snap-cmpbar"><span class="sp-snap-cmp-hint" id="spSnapCmpHint_'+esc(pid)+'">勾选两版快照进行字段级对比</span>'+
    '<button class="btn btn-outline btn-sm" id="spSnapCmpBtn_'+esc(pid)+'" onclick="window._spSnapComparePicked(\''+esc(pid)+'\')" disabled>对比所选</button></div>';
  var body=cmpbar+'<div class="sp-table-wrap sp-snap-list-wrap"><table class="data-table sp-snap-list-table"><thead><tr>'+
    '<th style="width:34px" title="勾选两版用于对比">选</th><th style="width:196px">快照编号</th><th style="width:48px">版本</th><th>名称</th><th>备注</th>'+
    '<th style="width:76px" title="生成快照时由系统按当时的数据质检结果判定，之后不再变更">审核状态</th>'+
    '<th style="width:140px">生成时间</th><th style="width:88px" title="人工创建：点击生成按钮留档；系统生成：画像产生修改记录时自动留档">创建方式</th><th style="width:76px">用途</th><th style="width:84px">完整性评分</th><th style="width:84px">操作</th>'+
    '</tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<div style="margin-top:10px;font-size:12px;color:var(--color-text-muted)">快照为生成当时的画像字段值快照，后续数据变化不影响历史快照；点击快照编号或「操作 ▾ → 查看详情」查看该版留档；「人工创建」为点击生成按钮留档，「系统生成」为画像修改产生修改记录时自动留档；「↺ 回溯」把该版字段值恢复到当前画像并记操作日志；导出可选 CSV 表格或 PDF 文档。</div>';
  window._spSnapListMask=spModal('历史快照（'+list.length+' 份）',body,'<button class="btn btn-ghost" data-sp-close>关闭</button>',1280);
};
window._spSnapExport=function(snapId){
  var s=spFindSnap(snapId);if(!s)return;
  /* CSV 表格格式（Excel/WPS 可直接打开）：概要区 + 关键指标区 + 36 字段明细区 */
  function csv(v){v=String(v==null?'':v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}
  var lines=[];
  lines.push(['画像快照',s.id]);
  lines.push(['快照名称',s.name||s.id]);
  lines.push(['患者',s.patient,'MPL_ID',s.mplId]);
  lines.push(['生成时间',s.at,'用途',s.purpose,'阶段',spSnapStageOf(s),'审核状态',spSnapAuditOf(s),'创建方式',spSnapOriginOf(s),'统计截止日',s.cutoff]);
  if(s.note)lines.push(['备注',s.note]);
  lines.push(['完整性评分',s.completeness]);
  lines.push([]);
  lines.push(['关键指标']);
  lines.push(['瘤例','分期','治疗方案','生存状态','观察时长','确诊日期']);
  s.keyMetrics.forEach(function(m){lines.push([m.tumor,m.stage,m.treatMode,m.vital,m.survival,m.diagDate].map(csv).join(','))});
  lines.push([]);
  lines.push(['字段明细']);
  lines.push(['字段','值','可信度','来源']);
  s.fields.forEach(function(f){if(!SP_RETIRED_FIELDS[f.key])lines.push([f.label,f.value,f.confidence,f.source].map(csv).join(','))});
  var blob=new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=s.id+'.csv';
  document.body.appendChild(a);a.click();a.remove();
};
/* ===================== 快照只读详情页 =====================
   「查看」不再弹字段表：直接进患者画像详情页的同一套四块布局（患者基础 / 肿瘤特征 /
   诊疗过程 / 随访与结局），字段值全部取自快照生成当时留档的 fields，
   顶部患者条只保留只读信息与「导出」，不出现编辑、质检、生成快照等写操作。 */
function spSnapField(snap,key){
  var list=snap.fields||[];
  for(var i=0;i<list.length;i++)if(list[i].key===key)return list[i];
  return null;
}
function spSnapKv(snap,key){
  var f=spSnapField(snap,key);
  if(!f)return '';
  var meta=spProfileField(key),label=meta?meta.label:(f.label||key),text=f.value||'未记录';
  var conf=(text!=='未记录'&&f.confidence==='低')?'<span class="sp-conf sp-conf-low" title="可信度低：'+esc(f.source||'')+'（推算/推导/NLP来源），使用前请核对原始记录">低</span>':'';
  return '<div class="sp-kv-item sp-inline" data-profile-field="'+esc(key)+'"><span class="k">'+esc(label)+'</span><span class="v">'+esc(text)+conf+'</span></div>';
}
function spSnapSectionBody(snap,key){
  return spProfileSection(key).groups.map(function(group){
    return (group.title?spSub(group.title):'')+'<div class="sp-kv-grid'+(group.columns||'')+'">'+group.keys.map(function(k){return spSnapKv(snap,k)}).join('')+'</div>';
  }).join('');
}
/* 快照阶段标签：事中 / 终末最终（旧快照无 stage 字段时按 isFinal 推断，缺省视为事中） */
function spSnapStageOf(snap){
  if(snap&&snap.stage)return snap.stage;
  return snap&&snap.isFinal?'终末最终':'事中';
}
function spSnapStageTag(snap){
  /* 仅「终末最终」显示阶段标签；事中为普通留档，界面不打标 */
  if(spSnapStageOf(snap)!=='终末最终')return '';
  return '<span class="sp-snap-stage final" title="快照阶段：终末最终 = 终末固化快照">终末最终</span>';
}
/* 快照摘要条 chips：只读，与患者画像摘要条同构，版本固定为快照版本 */
function spSnapChips(snap){
  var auditStatus=spSnapAuditOf(snap);
  var audit={label:auditStatus,cls:auditStatus==='通过'?'passed':auditStatus==='不通过'?'failed':'unknown'};
  var origin=spSnapOriginOf(snap),originCls=origin==='人工创建'?'manual':origin==='系统生成'?'system':'unknown',originTip=spSnapOriginTip(origin);
  return '<div class="sp-patient-chips">'+
    '<span class="sp-chip" title="快照版本"><span class="sp-chip-k">版本</span><span class="sp-chip-num">V'+esc(String(snap.ver))+'</span></span>'+
    (spSnapStageOf(snap)==='终末最终'?'<span class="sp-chip" title="快照阶段：终末最终 = 终末固化快照"><span class="sp-chip-k">阶段</span>'+spSnapStageTag(snap)+'</span>':'')+
    '<span class="sp-chip" title="生成快照时的画像字段完整度"><span class="sp-chip-k">完整度</span><span class="sp-chip-num">'+snap.completeness+'</span></span>'+
    '<span class="sp-chip" title="快照生成时间"><span class="sp-chip-k">生成</span><span class="sp-chip-num">'+esc(String(snap.at||'').slice(0,10)||'—')+'</span></span>'+
    '<span class="sp-chip sp-chip-origin '+originCls+'" title="'+esc(originTip)+'"><span class="sp-chip-k">创建</span>'+esc(origin)+'</span>'+
    '<span class="sp-chip sp-chip-audit '+audit.cls+'" title="生成快照时由系统按当时的数据质检结果判定；结果为通过或未通过，之后不再变更"><span class="sp-chip-k">审核</span>'+esc(audit.label)+'</span>'+
    '</div>';
}
/* 快照内的瘤例切换：只切换展示哪一套留档字段，不改数据 */
window._spSnapTumor=function(snapId,i){
  var s=spFindSnap(snapId);
  if(!s||!s.detail)return;
  s.detail.activeTumor=Number(i)||0;
  var box=document.getElementById('pageContainer');
  if(box)box.innerHTML=render();
};
function spSnapTumorSwitch(snap){
  var d=snap.detail,list=d.tumors||[];
  if(list.length<2)return '';
  var multi=list.length>1;
  return '<div class="sp-tumor-switch" role="tablist" aria-label="快照多原发瘤例切换">'+
    '<span class="sp-tumor-switch-label">'+(multi?'多原发':'瘤例')+'<em>'+list.length+' 个瘤例</em></span>'+
    list.map(function(t,i){
      var on=i===d.activeTumor;
      return '<button type="button" role="tab" class="sp-tumor-tab'+(on?' active':'')+'" aria-selected="'+(on?'true':'false')+'" '+
        'title="'+esc('切换至 '+t.label+'：'+t.name)+'" onclick="window._spSnapTumor(\''+esc(snap.id)+'\','+i+')">'+
        '<span class="sp-tumor-tab-no">'+esc(t.no)+'</span>'+
        '<span class="sp-tumor-tab-txt">'+esc(t.site)+'</span>'+
        (on?'<span class="sp-tumor-tab-tag">'+esc(t.label)+'</span>':'')+
        '</button>';
    }).join('')+'</div>';
}
/* 旧版快照只有 fields（单一瘤例的 36 个字段），没有 detail：按四块兜底渲染 */
function spSnapshotLegacyBody(snap){
  var b1=spSnapSectionBody(snap,'burden'); /* 分组已不含筛查建议，旧快照里的该字段不再渲染 */
  var b2=spSnapSectionBody(snap,'tumor');
  var b3=spSnapSectionBody(snap,'treat');
  var b5=spSnapSectionBody(snap,'outcome');
  return '<div class="sp-profile-blocks">'+spBlock(1,'患者基础',b1)+spBlock(2,'肿瘤特征',b2)+spBlock(3,'诊疗过程',b3)+spBlock(4,'随访与结局',b5)+'</div>';
}
/* ===================== 快照页底部：质控报告栏 =====================
   放在只读详情最下面一块，回答「这份快照的数据干不干净、能不能直接拿去用」：
   顶部先标出它在系统里的位置（⌂ 首页▸专科画像▸患者专科画像▸历史快照 · 快照名），
   下面用快照留档的字段统计完整性评分、缺失值与低可信字段，并列出问题清单。
   报告只读、只吃快照里的 fields，不回读当前画像，所以数据变化不会让旧报告的结论变形。 */
function spSnapQcDim(key){
  var f=spProfileField(key);
  return f&&f.dim?f.dim:'其他';
}
function spSnapQcCollect(snap){
  var total=0,missing=[],low=[],na=0;
  (snap.fields||[]).forEach(function(f){
    if(SP_RETIRED_FIELDS[f.key])return; /* 已下线字段不计入快照质控口径 */
    /* 观察时长、确诊至首治是日期相减的派生项，缺失不记问题 */
    if(SP_QC_SKIP_MISSING[f.key])return;
    total++;
    var val=String(f.value==null?'':f.value).trim();
    if(!val||val==='未记录'||val==='—'){missing.push(f);return}
    /* 「不适用」是字段状态（如男性无宫颈相关项、未死亡无死因），不算缺失也不算低可信 */
    if(val==='不适用'){na++;return}
    if(f.confidence==='低')low.push(f);
  });
  return {total:total,missing:missing,low:low,na:na,ok:total-missing.length-low.length};
}
function spSnapQcReport(snap){
  var q=spSnapQcCollect(snap);
  var bad=q.missing.length,warn=q.low.length;
  /* 判定分三层：核心字段不齐才判「待补录」，核心齐但有扩展项没填 / 低可信判「待核对」 */
  var badge=snap.completeness<100?'<span class="sp-qc-rep-badge bad">待补录</span>'
    :(bad?'<span class="sp-qc-rep-badge warn">待补 '+bad+' 项</span>'
    :(warn?'<span class="sp-qc-rep-badge warn">待核对 '+warn+' 项</span>'
    :'<span class="sp-qc-rep-badge ok">质控合格</span>'));
  var path='<div class="sp-qc-path"><span class="home">⌂</span>'+
    ['首页','专科画像','患者专科画像'].map(function(p){return '<span class="sep">▸</span><span>'+esc(p)+'</span>'}).join('')+
    '<span class="sep">▸</span><span class="cur">历史快照 ·&nbsp;'+esc(snap.name||snap.id)+'</span></div>';
  function item(k,v,cls,sub){
    return '<div class="item"><div class="k">'+esc(k)+'</div><div class="v'+(cls?' '+cls:'')+'">'+v+(sub?'<i> '+esc(sub)+'</i>':'')+'</div></div>';
  }
  var sum='<div class="sp-qc-rep-sum">'+
    item('完整性评分',snap.completeness,snap.completeness<100?'warn':'')+
    item('画像字段',String(q.total),'','项')+
    item('已填写',String(q.ok))+
    item('未记录',String(bad),bad?'warn':'')+
    item('低可信',String(warn),warn?'warn':'')+
    item('明确不适用',String(q.na))+
    '</div>';
  var order=['患者基础','肿瘤特征','诊疗过程','随访与结局','其他'];
  var rows=q.missing.map(function(f){return {f:f,type:'未记录',cls:'info',val:'—',hint:'快照生成时该字段无值；如用于科研统计或对外报送，回当前画像补录后重新生成快照'}})
    .concat(q.low.map(function(f){return {f:f,type:'低可信',cls:'warn',val:String(f.value||''),hint:'来源为'+esc(f.source||'推算/NLP')+'，使用前请核对原始记录'}}));
  rows.sort(function(a,b){return order.indexOf(spSnapQcDim(a.f.key))-order.indexOf(spSnapQcDim(b.f.key))});
  var table;
  if(!rows.length){
    table='<div class="sp-chart-empty" style="height:auto;padding:16px">✓ 快照留档的 '+q.total+' 项画像字段均已填写，未发现缺失值与低可信项。</div>';
  }else{
    table='<div class="sp-table-wrap"><table class="data-table sp-qc-rep-table"><thead><tr>'+
      '<th style="width:96px">画像分区</th><th style="width:150px">字段</th><th style="width:86px">问题类型</th><th style="width:22%">快照留档值</th><th>处理建议</th>'+
      '</tr></thead><tbody>'+rows.map(function(r){
        return '<tr><td>'+esc(spSnapQcDim(r.f.key))+'</td>'+
          '<td>'+esc(r.f.label||r.f.key)+'</td>'+
          '<td><span class="sp-qc-tag '+r.cls+'">'+esc(r.type)+'</span></td>'+
          '<td>'+esc(r.val)+'</td>'+
          '<td style="color:var(--color-text-muted)">'+r.hint+'</td></tr>';
      }).join('')+'</tbody></table></div>';
  }
  var missDims=[];
  q.missing.forEach(function(f){var dm=spSnapQcDim(f.key);if(missDims.indexOf(dm)<0)missDims.push(dm)});
  var scope=missDims.length?'（集中在'+missDims.join('、')+'分区的非核心项）':'';
  var concl=snap.completeness<100
    ? '质控结论：<b>待补录</b>。核心字段未齐，完整性评分 '+snap.completeness+'，该快照只适合做过程留档；回当前画像补齐核心字段后重新生成快照。'
    : (bad
    ? '质控结论：<b>可用，有 '+bad+' 项待补</b>。核心字段齐全，'+q.total+' 项画像字段中 '+bad+' 项快照生成时未记录'+scope+'；作为留档基线没有问题，用于科研统计或对外报送前建议先补这几项。'
    : (warn?'质控结论：<b>待核对</b>。核心字段齐全，另有 '+warn+' 项为推算 / NLP 来源的低可信值，涉及科研或对外报送时请逐项核对原始记录。'
    : '质控结论：<b>合格</b>。核心字段与画像要素齐全，无缺失值与低可信项，可作为临床决策、科研与导出留档的基线版本。'));
  var foot='报告依据：快照 <b>'+esc(snap.id)+'</b>（V'+esc(String(snap.ver))+' · '+esc(snap.at)+' 生成）· 统计截止 '+esc(snap.cutoff||'—')+
    ' · 口径为 '+q.total+' 项画像字段（观察时长、确诊至首治等派生项不计缺失）· 报告只读，不随当前画像变化。';
  return '<div class="panel sp-qc-report"><div class="panel-header"><span>质控报告</span>'+badge+'</div><div class="panel-body">'+
    path+sum+table+'<div class="sp-qc-rep-concl">'+concl+'</div><div class="sp-qc-rep-foot">'+foot+'</div>'+
    '</div></div>';
}
/* ===================== 快照页底部：变更摘要栏 =====================
   回答「这版快照和上一版比改了什么」：拿同一患者上一版快照逐字段比（口径与版本对比弹窗一致，
   都用快照里的展示值），只列有变化的字段，区分补录 / 改值 / 清空三种。首版没有基准时如实说明。
   与「版本对比」弹窗的分工：这里是一屏能看完的摘要，要逐项核对或挑两版比，走历史快照里的对比。 */
function spSnapPrevOf(snap){
  var list=(window._spSnapshots||[]).filter(function(s){
    return s.pid===snap.pid&&s.id!==snap.id&&Number(s.ver)<Number(snap.ver);
  });
  list.sort(function(a,b){return Number(b.ver)-Number(a.ver)});
  return list[0]||null;
}
function spSnapBlank(v){v=String(v==null?'':v).trim();return v===''||v==='未记录'||v==='—'}
function spSnapChangeSummary(snap){
  var prev=spSnapPrevOf(snap);
  var cur=spSnapValueMap(snap);
  var groups=spSnapFieldGroups(snap);
  var total=0,rows=[],add=0,mod=0,clr=0;
  if(prev){
    var old=spSnapValueMap(prev);
    groups.forEach(function(g){
      g.keys.forEach(function(k){
        total++;
        var fa=old[k],fb=cur[k];
        var va=fa?String(fa.value==null?'':fa.value):'',vb=fb?String(fb.value==null?'':fb.value):'';
        if(va===vb)return;
        var type,vbEmpty=spSnapBlank(vb),vaEmpty=spSnapBlank(va);
        if(vaEmpty&&!vbEmpty){type='补录';add++}
        else if(!vaEmpty&&vbEmpty){type='清空';clr++}
        else{type='改值';mod++}
        var label=(fb&&fb.label)||(fa&&fa.label)||(spProfileField(k)?spProfileField(k).label:k);
        rows.push({dim:g.section,label:label,va:va,vb:vb,type:type});
      });
    });
  }
  var n=rows.length,isFirst=Number(snap.ver)<=1;
  var badge=!prev?'<span class="sp-qc-rep-badge warn">'+(isFirst?'首版 · 无基准':'无历史版本')+'</span>'
    :(n?'<span class="sp-qc-rep-badge warn">变更 '+n+' 项</span>'
    :'<span class="sp-qc-rep-badge ok">与上一版一致</span>');
  var base='<div class="sp-chg-base">'+
    '<div class="sp-chg-line"><span class="ver">对比基准 '+(prev?'<b>V'+esc(String(prev.ver))+'</b> <em>'+esc(prev.id)+' · '+esc(prev.at)+'</em>':'<b>无</b>（'+(isFirst?'该患者首版快照':'没有更早的历史版本')+'）')+'</span>'+
    '<span class="sp-chg-arrow">→</span>'+
    '<span class="ver">本版 <b>V'+esc(String(snap.ver))+'</b> <em>'+esc(snap.id)+' · '+esc(snap.at)+'</em></span></div>'+
    (prev?'<div class="sp-chg-line">完整性评分 '+prev.completeness+' → <b style="color:var(--color-text-title)">'+snap.completeness+'</b></div>':'')+
    '</div>';
  function item(k,v,cls,sub){
    return '<div class="item"><div class="k">'+esc(k)+'</div><div class="v'+(cls?' '+cls:'')+'">'+v+(sub?'<i> '+esc(sub)+'</i>':'')+'</div></div>';
  }
  var sum=prev?('<div class="sp-qc-rep-sum">'+
    item('对比字段',String(total),'','项')+
    item('有变更',String(n),n?'warn':'')+
    item('补录',String(add))+
    item('改值',String(mod))+
    item('清空',String(clr))+
    '</div>'):'';
  var table='';
  if(!prev){
    table='<div class="sp-chart-empty" style="height:auto;padding:16px">'+(isFirst?'这是该患者的第一版快照，暂无上一版可比。':'没有更早的历史版本可比（较早版本可能已被清理）。')+'之后每次生成快照，这里会自动列出与上一版相比补录、改值、清空的字段。</div>';
  }else if(!n){
    table='<div class="sp-chart-empty" style="height:auto;padding:16px">✓ 与上一版 V'+esc(String(prev.ver))+' 相比，'+total+' 项画像字段全部一致，没有字段被改动。</div>';
  }else{
    table='<div class="sp-table-wrap"><table class="data-table sp-chg-table"><thead><tr>'+
      '<th style="width:110px">画像分区</th><th style="width:150px">字段</th><th>变更前（V'+esc(String(prev.ver))+'）</th><th>变更后（V'+esc(String(snap.ver))+'）</th><th style="width:76px">类型</th>'+
      '</tr></thead><tbody>'+rows.map(function(r){
        return '<tr><td>'+esc(r.dim)+'</td><td>'+esc(r.label)+'</td>'+
          '<td class="sp-chg-old">'+esc(spSnapBlank(r.va)?'—':r.va)+'</td>'+
          '<td>'+esc(spSnapBlank(r.vb)?'—':r.vb)+'</td>'+
          '<td><span class="sp-qc-tag '+(r.type==='清空'?'warn':r.type==='补录'?'supp':'info')+'">'+esc(r.type)+'</span></td></tr>';
      }).join('')+'</tbody></table></div>'+
      '<div class="sp-qc-rep-foot">字段按画像分区排列，只列有变化的字段；口径与「历史快照 ▸ 对比所选」一致，取快照里的展示值逐项比较。</div>';
  }
  var trigger=snap.trigger
    ? '<div class="sp-chg-trigger">本版由「'+esc(snap.trigger)+'」自动生成'+(snap.sourceEventId?' · 来源事件 '+esc(snap.sourceEventId):'')+
      (snap.note?' · '+esc(snap.note):'')+'</div>'
    : '';
  return '<div class="panel sp-chg-sum"><div class="panel-header"><span>变更摘要</span>'+badge+'</div><div class="panel-body">'+
    base+trigger+sum+table+'</div></div>';
}
function spSnapshotDetailPage(snap){
  var name=snap.name||snap.id;
  var d=snap.detail;
  var fromArc=!!((window._spSnapReturn||{}).fromArchive);
  var back='<div class="sp-detail-back"><button class="btn btn-ghost btn-sm" onclick="window._spSnapBackList()">'+(fromArc?'← 返回终末画像归档':'← 返回历史快照')+'</button></div>';
  var head='<div class="sp-patient-strip">'+
    '<div class="sp-patient-avatar">'+esc(String(snap.patient||'?').charAt(0))+'</div>'+
    '<div class="sp-patient-id"><div class="sp-patient-name">'+esc(snap.patient)+
      '<span class="sp-patient-meta">'+esc(snap.maskedId||'')+' · MPL_ID '+esc(snap.mplId)+'</span></div>'+
      '<div class="sp-snap-title"><span class="sp-snap-ro">快照只读</span><b>'+esc(name)+'</b>'+
      '<span class="sp-snap-id">'+esc(snap.id)+'</span><span>用途 '+esc(snap.purpose||'—')+'</span></div>'+
      spSnapChips(snap)+'</div>'+
    (d?spSnapTumorSwitch(snap):'')+
    '<button class="btn btn-outline btn-sm" onclick="window._spSnapExport(\''+esc(snap.id)+'\')">导出 CSV</button>'+
    '<button class="btn btn-outline btn-sm" onclick="window._spSnapExportPdf(\''+esc(snap.id)+'\')">导出 PDF</button>'+
    '</div>';
  var banner='<div class="sp-snap-banner"><span>快照生成于 <b>'+esc(snap.at)+'</b></span>'+
    '<span>统计截止日 <b>'+esc(snap.cutoff||'—')+'</b></span>'+
    (snap.note?'<span>备注：'+esc(snap.note)+'</span>':'')+
    '<span style="margin-left:auto">快照为生成当时的全部画像数据副本，后续数据变化不影响本页；如需修改请回到当前画像。</span></div>';
  var blocks='',tail='';
  if(d&&d.tumors&&d.tumors.length){
    var t=d.tumors[d.activeTumor]||d.tumors[0];
    /* 旧快照可能留存已下线字段的 HTML 片段：展示时剔除「筛查建议」这一项 */
    var retiredKv=/<div class="sp-kv-item[^"]*" data-profile-field="screenadvice">.*?<\/div>/g;
    var burden=(t.blocks.burden||'').replace(retiredKv,'');
    blocks='<div class="sp-profile-blocks">'+
      spBlock(1,'患者基础',burden)+
      spBlock(2,'肿瘤特征',t.blocks.tumor)+
      spBlock(3,'诊疗过程',t.blocks.treat)+
      spBlock(4,'随访与结局',t.blocks.outcome)+
      '</div>';
    var fuRows=(t.followups||[]).length?t.followups.map(function(x){
      return '<tr><td>'+esc(x.date)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.summary)+'</td><td>'+esc(x.card)+'</td><td>'+esc(x.source)+'</td></tr>';
    }).join(''):'<tr><td colspan="5" class="sp-table-empty">该瘤例无随访记录</td></tr>';
    var fuPanel=spPanel('随访记录 · '+t.label+' '+t.name,
      '<div class="sp-table-wrap"><table class="data-table sp-snap-km-table"><thead><tr><th>随访日期</th><th>随访状态</th><th>随访记录摘要</th><th>报告卡编号</th><th>来源</th></tr></thead><tbody>'+fuRows+'</tbody></table></div>');
    tail=d.cost+d.exams+d.ref+d.timeline+d.survival+fuPanel+
      spPanel('个性化诊疗方案',d.plan?'<div class="sp-snap-plan">'+esc(d.plan).replace(/\n/g,'<br>')+'</div>':'<div class="sp-chart-empty" style="height:auto;padding:14px">快照生成时未填写诊疗方案</div>');
  }else{
    blocks=spSnapshotLegacyBody(snap);
    /* 关键指标：快照生成时各瘤例的分期 / 治疗 / 结局摘要，作为旧版快照的补充留档 */
    var km=snap.keyMetrics||[];
    var kmRows=km.length?km.map(function(m){
      return '<tr><td>'+esc(m.tumor)+'</td><td>'+esc(m.stage||'—')+'</td><td>'+esc(m.treatMode||'—')+'</td><td>'+esc(m.vital||'—')+'</td><td>'+esc(m.survival||'—')+'</td><td>'+esc(m.diagDate||'—')+'</td></tr>';
    }).join(''):'<tr><td colspan="6" class="sp-table-empty">快照未记录关键指标</td></tr>';
    tail=spPanel('快照关键指标（'+km.length+' 个瘤例）',
      '<div class="sp-table-wrap"><table class="data-table sp-snap-km-table"><thead><tr><th>瘤例</th><th>分期</th><th>治疗方案</th><th>生存状态</th><th>观察时长</th><th>确诊日期</th></tr></thead><tbody>'+kmRows+'</tbody></table></div>'+
      '<div class="sp-cfg-hint">该快照由旧版本生成，仅留档了画像字段与关键指标；新生成的快照会包含费用、检查检验、时间线、文档、疗效评价与随访等全部详情。</div>');
  }
  return '<div class="sp-detail-shell">'+back+head+banner+blocks+tail+spSnapChangeSummary(snap)+spSnapQcReport(snap)+'</div>';
}
/* ===================== 快照回溯：把快照字段恢复到当前画像 =====================
   快照是只读留档，源记录不可改写；回溯的做法是把快照里的字段值写回「人工补录」覆盖层
   （与画像详情就地编辑同一套 spQcSuppSet），spProfileRead 优先读取覆盖值，
   画像四块、统计与导出随之一致更新；每次回溯逐字段写操作日志，可追溯。
   只回溯画像字段：纯派生值（观察时长、确诊至首治）不回写，避免把推算结果当成录入值。 */
window._spSnapRestore=function(snapId){
  var s=(window._spSnapshots||[]).filter(function(x){return x.id===snapId})[0];
  if(!s){toast('快照不存在或已被清理','error');return}
  var ev=tumorEvents.filter(function(t){return t.id===s.eventId})[0];
  if(!ev){toast('该快照对应的瘤例已不在当前队列，无法回溯','error');return}
  var fields=(s.fields||[]).filter(function(f){return f.key&&!SP_QC_SKIP_MISSING[f.key]&&!SP_RETIRED_FIELDS[f.key]});
  var changed=[],skipped=[];
  fields.forEach(function(f){
    var target=String(f.value==null?'':f.value).trim();
    var cur=spProfileRead(ev,f.key);
    /* 用展示文本比较：快照存的是带单位/顿号拼接的展示值，直接比原始值会产生假差异 */
    var curText=cur.state==='valid'?cur.text:'';
    /* 「不适用」是字段状态而不是值，不写回覆盖层，否则会把本不适用字段变成人工填写的值 */
    if(target===''||target==='未记录'||target==='不适用'){skipped.push(f.label);return}
    if(target===curText)return;
    changed.push({key:f.key,label:f.label,from:curText,to:target});
  });
  if(!changed.length){
    toast('当前画像已与快照 '+s.id+' 一致，无需回溯');
    return;
  }
  /* 只问一句是否确定，不铺开字段对比表 */
  var body='<div class="sp-snap-restore-confirm">'+
    '<div class="sp-snap-restore-q">确定要回溯到快照 <b>'+esc(s.name||s.id)+'</b> 吗？</div>'+
    '<div class="sp-snap-restore-sub">'+esc(s.patient)+' · '+esc(s.id)+' · V'+esc(String(s.ver))+' · 生成于 '+esc(s.at)+'</div>'+
    '<div class="sp-snap-restore-hint">回溯会把当前画像的字段值恢复为快照生成时的数据（写入人工补录层，不改原始报告卡与病历），并记入操作日志。</div>'+
    '</div>';
  var mask=spModal('回溯快照',body,
    '<button class="btn btn-ghost btn-sm" data-sp-close>取消</button>'+
    '<button class="btn btn-primary btn-sm" id="spSnapRestoreOk">确定</button>',520);
  var ok=mask.querySelector('#spSnapRestoreOk');
  if(ok)ok.addEventListener('click',function(){
    var done=0,autoLog=null;
    changed.forEach(function(c){
      spQcSuppSet(ev,c.key,c.to);
      autoLog=spQcLogPush({action:'快照回溯',patient:ev.patient,eventId:ev.id,tumor:spReportCardNo(ev),field:c.label,
        before:c.from,after:c.to,note:'回溯至快照 '+s.id+'（'+(s.name||'')+'，生成于 '+s.at+'）'});
      done++;
    });
    /* 诊疗方案属于患者级人工文本，快照里有值时才一并恢复 */
    var planRestored=false;
    if(s.detail&&typeof s.detail.plan==='string'&&s.detail.plan.trim()&&spPatientKey(ev)===s.pid){
      var st=spPlanStore();
      if(st){var all=spPlanAll();all[s.pid]={text:s.detail.plan,at:spQcNow()};
        try{st.setItem(SP_PLAN_KEY,JSON.stringify(all));planRestored=true}catch(e){}}
    }
    if(autoLog)spAutoSnapshotForChange(ev,autoLog);
    mask.remove();
    if(window._spSnapListMask&&window._spSnapListMask.remove)window._spSnapListMask.remove();
    window._spSnapListMask=null;
    _wbDetail=ev.id;_spSnapDetailId=null;
    var box=document.getElementById('pageContainer');
    if(box)box.innerHTML=render('workbench');
    if(typeof window.updateBreadcrumb==='function')window.updateBreadcrumb('sp-patients','患者专科画像');
    toast('已回溯 '+done+' 项字段至快照 '+s.id+(planRestored?'，并恢复个性化诊疗方案':'')+'；改动已记入操作日志','success');
  });
};
window._spSnapView=function(snapId){
  var s=(window._spSnapshots||[]).filter(function(x){return x.id===snapId})[0];
  if(!s){toast('快照不存在或已被清理','error');return}
  _spSnapDetailId=snapId;
  /* 记住入口：患者画像「历史快照」弹窗返回时回到弹窗 */
  window._spSnapReturn={pid:s.pid,fromList:!!(window._spSnapListMask&&window._spSnapListMask.parentNode)};
  /* 历史快照弹窗以 spModal 叠在页面上，进入只读详情前先收起，避免两层遮罩 */
  if(window._spSnapListMask&&window._spSnapListMask.remove)window._spSnapListMask.remove();
  window._spSnapListMask=null;
  if(typeof window.setActiveMenu==='function')window.setActiveMenu('sp-patients');
  if(typeof window.updateBreadcrumb==='function')window.updateBreadcrumb('sp-patients','历史快照 · '+(s.name||s.id));
  _spSub='workbench';
  var box=document.getElementById('pageContainer');
  if(box)box.innerHTML=render();
  var sc=document.getElementById('spMainContent');
  if(sc&&sc.scrollIntoView)sc.scrollIntoView({block:'start'});
  window.scrollTo(0,0);
};
/* 从左侧菜单重新进入专科画像时退出快照只读详情，避免停留在上一次的快照页 */
window._spSnapExit=function(){_spSnapDetailId=null;window._spSnapReturn=null;};
window._spSnapBackList=function(){
  var ret=window._spSnapReturn||{};
  var s=spFindSnap(_spSnapDetailId);
  var pid=s?s.pid:ret.pid||null;
  _spSnapDetailId=null;window._spSnapReturn=null;
  /* 从终末画像归档「查看」进入的：返回归档列表，回到质控中心菜单 */
  if(ret.fromArchive&&typeof window.navigateTo==='function'){window.navigateTo('qcc-archives');return}
  if(typeof window.updateBreadcrumb==='function')window.updateBreadcrumb('sp-patients');
  var box=document.getElementById('pageContainer');
  if(box)box.innerHTML=render('workbench');
  if(pid&&ret.fromList)window._spSnapList(pid);
};
/* 归档记录对应的画像快照：优先归档关联的画像侧快照，其次该患者已有快照；
   都没有时按归档时点从当前画像生成一份只读临时快照（不写入历史快照列表、不改版本序列）。 */
function spArchiveSnap(a){
  if(!a)return null;
  var snaps=window._spSnapshots||[],snap=null,i;
  if(a.portraitSnapId){for(i=0;i<snaps.length;i++)if(snaps[i].id===a.portraitSnapId){snap=snaps[i];break}}
  var e=null;
  if(a.tumorId)e=tumorEvents.filter(function(t){return t.id===a.tumorId})[0]||null;
  if(!e&&a.patientIdNo)e=tumorEvents.filter(function(t){return String(t.idNo||'')===String(a.patientIdNo)})[0]||null;
  if(!e&&a.patient)e=tumorEvents.filter(function(t){return t.patient===a.patient})[0]||null;
  if(!snap&&e){
    var pid=spPatientKey(e);
    var own=snaps.filter(function(s){return s.pid===pid&&s.eventId===e.id});
    if(!own.length)own=snaps.filter(function(s){return s.pid===pid});
    own.sort(function(x,y){return ((y.isFinal?1:0)-(x.isFinal?1:0))||(Number(y.ver)-Number(x.ver))});
    snap=own[0]||null;
  }
  if(!snap&&e){
    snap=spBuildSnap(e,'数据质控',a.patient+' 最终画像快照','终末画像归档 '+a.id,true,'人工创建');
    if(a.snapshotAt)snap.at=a.snapshotAt;
    snap.archiveId=a.id;
    (window._spTempSnaps=window._spTempSnaps||{})[snap.id]=snap;
  }
  return snap;
}
/* 供「终末画像归档」列表按历史快照表头取数（只读，不打开详情） */
window._spArchiveSnapInfo=function(arcId){
  var Q=window.QCC;
  var a=(Q&&typeof Q.findArchive==='function')?Q.findArchive(arcId):null;
  var snap=spArchiveSnap(a);
  if(!snap)return null;
  return {id:snap.id,ver:snap.ver,name:snap.name||'—',note:snap.note||'',
    patient:snap.patient||'',maskedId:snap.maskedId||spMaskIdNo(a&&a.patientIdNo)||'',
    auditHtml:spSnapAuditBadge(snap),auditStatus:spSnapAuditOf(snap),at:snap.at||'—',originHtml:spSnapOriginBadge(snap),
    purpose:snap.purpose||'—',completeness:snap.completeness};
};
/* 终末画像归档「查看」：打开与历史快照查看完全一致的只读快照详情页。
   返回 false 时调用方回落到原归档质控详情页。 */
window._spSnapViewArchive=function(arcId){
  var Q=window.QCC;
  var a=(Q&&typeof Q.findArchive==='function')?Q.findArchive(arcId):null;
  if(!a)return false;
  var snap=spArchiveSnap(a);
  if(!snap)return false;
  _spSnapDetailId=snap.id;
  window._spSnapReturn={pid:snap.pid,fromArchive:a.id};
  if(window._spSnapListMask&&window._spSnapListMask.remove)window._spSnapListMask.remove();
  window._spSnapListMask=null;
  if(typeof window.setActiveMenu==='function')window.setActiveMenu('sp-patients');
  if(typeof window.updateBreadcrumb==='function')window.updateBreadcrumb('sp-patients','历史快照 · '+(snap.name||snap.id));
  _spSub='workbench';
  var box=document.getElementById('pageContainer');
  if(box)box.innerHTML=render();
  var sc=document.getElementById('spMainContent');
  if(sc&&sc.scrollIntoView)sc.scrollIntoView({block:'start'});
  window.scrollTo(0,0);
  return true;
};
/* 快照导出 PDF：新窗口打印视图，复用浏览器「另存为 PDF」 */
window._spSnapExportPdf=function(snapId){
  var s=spFindSnap(snapId);if(!s)return;
  var w=window.open('','_blank');if(!w){toast('浏览器拦截了新窗口，请允许弹窗后重试','error');return}
  function rowsHtml(rows){return rows.map(function(r){return '<tr>'+r.map(function(c){return '<td>'+esc(c)+'</td>'}).join('')+'</tr>'}).join('')}
  w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>'+esc(s.name||s.id)+'</title><style>'+
    'body{font-family:"Microsoft YaHei",sans-serif;padding:24px;color:#1e293b}h1{font-size:20px;margin:0 0 6px}p{color:#64748b;font-size:12px;margin:0 0 16px}'+
    'h2{font-size:14px;margin:18px 0 8px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:6px 9px;font-size:12px;text-align:left}th{background:#f1f5f9}</style></head><body>'+
    '<h1>'+esc(s.name||s.id)+'</h1>'+
    '<p>'+esc(s.patient)+' · MPL_ID '+esc(s.mplId)+' · '+esc(s.id)+' · V'+s.ver+' · 阶段 '+esc(spSnapStageOf(s))+' · 审核状态 '+esc(spSnapAuditOf(s))+' · 创建方式 '+esc(spSnapOriginOf(s))+' · 生成 '+esc(s.at)+' · 用途 '+esc(s.purpose)+' · 截止日 '+esc(s.cutoff)+' · 完整性评分 '+s.completeness+'</p>'+
    (s.note?'<p>备注：'+esc(s.note)+'</p>':'')+
    '<h2>关键指标</h2><table><thead><tr><th>瘤例</th><th>分期</th><th>治疗方案</th><th>生存状态</th><th>观察时长</th><th>确诊日期</th></tr></thead><tbody>'+
    rowsHtml(s.keyMetrics.map(function(m){return [m.tumor,m.stage,m.treatMode,m.vital,m.survival,m.diagDate]}))+'</tbody></table>'+
    '<h2>字段明细（'+s.fields.filter(function(f){return !SP_RETIRED_FIELDS[f.key]}).length+' 项）</h2><table><thead><tr><th>字段</th><th>值</th><th>可信度</th><th>来源</th></tr></thead><tbody>'+
    rowsHtml(s.fields.filter(function(f){return !SP_RETIRED_FIELDS[f.key]}).map(function(f){return [f.label,f.value,f.confidence,f.source]}))+'</tbody></table>'+
    '</body></html>');
  w.document.close();w.focus();w.print();
};
/* 版本对比：按画像分区列出两版快照的全部字段（不只是差异），
   差异行高亮；可切换「只看差异」。打开时先收起历史快照弹窗，避免两层遮罩叠在一起。 */
function spSnapValueMap(s){
  var m={};
  (s.fields||[]).forEach(function(f){m[f.key]=f});
  return m;
}
function spSnapFieldGroups(s){
  var groups=[],seen={};
  SP_PROFILE_SECTIONS.forEach(function(sec){
    sec.groups.forEach(function(g){
      var keys=g.keys.filter(function(k){return !seen[k]});
      keys.forEach(function(k){seen[k]=1});
      if(keys.length)groups.push({section:sec.label,title:g.title||'',keys:keys});
    });
  });
  var rest=(s.fields||[]).filter(function(f){return !seen[f.key]&&!SP_RETIRED_FIELDS[f.key]});
  if(rest.length)groups.push({section:'其他字段',title:'',keys:rest.map(function(f){return f.key})});
  return groups;
}
window._spSnapDiffOnly=function(on){
  var body=document.getElementById('spSnapDiffBody');
  if(!body)return;
  var secs=body.querySelectorAll('tr[data-sec]');
  Array.prototype.forEach.call(secs,function(tr){
    tr.style.display='';
    var vis=false,next=tr.nextElementSibling;
    while(next&&!next.hasAttribute('data-sec')){
      if(on&&next.getAttribute('data-same')==='1')next.style.display='none';
      else{next.style.display='';vis=true}
      next=next.nextElementSibling;
    }
    if(!vis)tr.style.display='none';
  });
  var btn=document.getElementById('spSnapDiffOnlyBtn');
  if(btn)btn.textContent=on?'显示全部字段':'只看差异';
};
function spSnapDiffModal(a,b,pid){
  /* 对比是独立弹窗：先关掉历史快照弹窗，避免两层弹窗同时压在页面上；
     对比关闭后若原来是从快照列表进来的，再把列表弹回来 */
  var fromList=!!(window._spSnapListMask&&window._spSnapListMask.parentNode);
  if(fromList&&window._spSnapListMask.remove)window._spSnapListMask.remove();
  window._spSnapListMask=null;
  var am=spSnapValueMap(a),bm=spSnapValueMap(b);
  var groups=spSnapFieldGroups(a);
  var total=0,changed=0;
  var rows=[];
  groups.forEach(function(g){
    rows.push('<tr data-sec="1" class="sp-snap-diff-sec"><td colspan="4">'+esc(g.section)+(g.title?' · '+esc(g.title):'')+'</td></tr>');
    g.keys.forEach(function(k){
      var fa=am[k],fb=bm[k];
      var va=fa?fa.value:'',vb=fb?fb.value:'';
      var label=(fa&&fa.label)||(fb&&fb.label)||(spProfileField(k)?spProfileField(k).label:k);
      var same=String(va)===String(vb);
      total++;if(!same)changed++;
      rows.push('<tr data-same="'+(same?1:0)+'" class="'+(same?'sp-snap-diff-same':'sp-snap-diff-chg')+'">'+
        '<td>'+esc(label)+'</td>'+
        '<td class="txt">'+esc(va===''?'—':va)+'</td>'+
        '<td class="txt">'+esc(vb===''?'—':vb)+'</td>'+
        '<td style="white-space:nowrap">'+(same?'<span class="sp-snap-same-tag">一致</span>':'<span class="sp-snap-chg-tag">已变更</span>')+'</td></tr>');
    });
  });
  var meta='<div class="sp-snap-diff-meta">'+
    '<div><span class="k">患者</span><b>'+esc(b.patient||a.patient||'')+'</b><span class="m">MPL_ID '+esc(b.mplId||a.mplId||'')+'</span></div>'+
    '<div><span class="k">A</span><b>'+esc(a.name||a.id)+'</b><span class="m">'+esc(a.id)+' · V'+esc(String(a.ver))+' · '+esc(a.at)+' · 用途 '+esc(a.purpose||'—')+' · 完整性评分 '+a.completeness+'</span></div>'+
    '<div><span class="k">B</span><b>'+esc(b.name||b.id)+'</b><span class="m">'+esc(b.id)+' · V'+esc(String(b.ver))+' · '+esc(b.at)+' · 用途 '+esc(b.purpose||'—')+' · 完整性评分 '+b.completeness+'</span></div>'+
    '<div class="sp-snap-diff-sum">共 <b>'+total+'</b> 项字段，其中 <b class="'+(changed?'chg':'')+'">'+changed+'</b> 项有差异</div>'+
    '</div>';
  var bar='<div class="sp-snap-diff-bar"><span>字段按画像分区排列，差异行高亮；B 列为较新版本的值。</span>'+
    '<button type="button" class="btn btn-outline btn-sm" id="spSnapDiffOnlyBtn" onclick="window._spSnapDiffOnly(this.textContent===\'只看差异\')">只看差异</button></div>';
  var table='<div class="sp-snap-diff-scroll"><table class="data-table sp-snap-diff-table"><thead><tr>'+
    '<th style="width:190px">字段</th><th>'+esc(a.id)+'（A）</th><th>'+esc(b.id)+'（B）</th><th style="width:80px">结果</th>'+
    '</tr></thead><tbody id="spSnapDiffBody">'+rows.join('')+'</tbody></table></div>';
  var mask=spModal('快照版本对比',meta+bar+table,'<button class="btn btn-ghost btn-sm" data-sp-close>关闭</button>',1440);
  var origRemove=mask.remove.bind(mask);
  mask.remove=function(){
    origRemove();
    if(fromList&&pid)window._spSnapList(pid);
  };
}
window._spSnapComparePicked=function(pid){
  var picked=window._spSnapPicked[pid]||[],all=window._spSnapshots||[];
  if(picked.length!==2){toast('请先勾选两版快照','error');return}
  var a=all.filter(function(s){return s.id===picked[0]})[0],b=all.filter(function(s){return s.id===picked[1]})[0];
  if(!a||!b){toast('快照不存在或已被清理','error');return}
  spSnapDiffModal(a.ver<=b.ver?a:b,a.ver<=b.ver?b:a,pid);
};
window._spSnapCompare=function(pid){
  var list=(window._spSnapshots||[]).filter(function(x){return x.pid===pid}).sort(function(a,b){return a.ver-b.ver});
  if(list.length<2){toast('该患者只有 '+list.length+' 个快照，无法对比','error');return}
  spSnapDiffModal(list[list.length-2],list[list.length-1],pid);
};


/* ===================== 七、03 画像配置 ===================== */
var _spCfgTab='dim';
var SP_CFG_TABS=[{key:'dim',label:'维度定义'},{key:'elem',label:'画像要素与映射规则'},{key:'qc',label:'阈值·评分·风险配置'},{key:'ds',label:'数据源配置'},{key:'check',label:'质控规则配置'},{key:'nlp',label:'NLP记录'}];

/* 数据源配置（最小可用）：接口参数 + 字段映射 + 频率控制 + 异常处理策略 + 同步历史记录。
   只存配置不执行真实对接；接口参数表格支持新增/删除系统，字段映射支持增删；同步历史展示读取/写入条数与结果。 */
var SP_DS_SYSTEMS=['HIS','EMR','PACS'];   /* 首次启动的默认系统；保存后以 _spDsCfg.systems 的实际键为准 */
var SP_DS_NAME_RE=/^[A-Z][A-Z0-9_]{1,23}$/;
var _spDsNewOpen=false;                   /* 接口参数表格是否正在新增一行（未保存的草稿） */
var _spDsCfg={
  systems:{
    HIS:{url:'',method:'GET',timeout:30,token:'',on:false},
    EMR:{url:'',method:'GET',timeout:30,token:'',on:false},
    PACS:{url:'',method:'GET',timeout:30,token:'',on:false}
  },
  mappings:[],            /* {source,srcField,dstField} */
  freq:{mode:'每日',interval:24},   /* 频率控制：模式 + 间隔（小时） */
  err:{strategy:'重试',retry:3},    /* 异常处理策略：重试次数 / 跳过 */
  realtime:false,reliable:true,      /* 旧版保障开关，保留存档兼容，不再在界面展示 */
  syncHistory:null                   /* 同步历史：新→旧，下面按种子初始化并随画像配置一起持久化 */
};
/* 采集频率最低为每日一次：不提供实时 / 每小时，最小间隔不得低于 24 小时 */
var SP_DS_FREQ_MODES=['每日','每周'];
var SP_DS_FREQ_MIN_HOURS=24,SP_DS_FREQ_MAX_HOURS=168;
var SP_DS_ERR_MODES=['重试','跳过'];
var SP_DS_SYNC_STATUS=['成功','部分成功','失败'];
var SP_DS_SYNC_MAX=200;
_spDsCfg.syncHistory=spDsSyncNormalize(spDsSyncSeed());   /* 种子按时间倒序进入默认配置 */
/* 原型内置的同步批次，按上游更新时间、同步时间及状态展示；用户保存的真实批次与演示数据同构。 */
function spDsSyncSeed(){
  return [
    {id:'SY-20261217-001',at:'2026-12-17 08:02:14',sourceAt:'2026-12-17 08:00:03',system:'HIS',scope:'患者主索引与基本信息',trigger:'定时采集',read:18,written:18,status:'成功',duration:'1.2 秒',note:'—'},
    {id:'SY-20261217-002',at:'2026-12-17 08:02:16',sourceAt:'2026-12-17 08:00:12',system:'EMR',scope:'入院记录与出院小结',trigger:'定时采集',read:18,written:17,status:'部分成功',duration:'3.8 秒',note:'1 条出院小结缺少主诊断，已跳过'},
    {id:'SY-20261217-003',at:'2026-12-17 08:02:19',sourceAt:'2026-12-17 08:01:05',system:'PACS',scope:'影像检查报告',trigger:'定时采集',read:12,written:12,status:'成功',duration:'2.4 秒',note:'—'},
    {id:'SY-20261217-004',at:'2026-12-17 08:02:22',sourceAt:'2026-12-17 08:00:30',system:'EMR',scope:'病理诊断报告',trigger:'定时采集',read:18,written:18,status:'成功',duration:'1.9 秒',note:'—'},
    {id:'SY-20261217-005',at:'2026-12-17 08:02:25',sourceAt:'2026-12-17 08:02:01',system:'HIS',scope:'住院病案首页与费用明细',trigger:'定时采集',read:32,written:30,status:'部分成功',duration:'5.6 秒',note:'2 条结算记录未匹配到住院号'},
    {id:'SY-20261216-006',at:'2026-12-16 20:00:05',sourceAt:'2026-12-16 19:58:22',system:'EMR',scope:'放化疗医嘱执行记录',trigger:'定时采集',read:46,written:46,status:'成功',duration:'4.3 秒',note:'—'},
    {id:'SY-20261216-005',at:'2026-12-16 20:00:10',sourceAt:'2026-12-16 19:57:40',system:'PACS',scope:'影像检查报告',trigger:'定时采集',read:12,written:12,status:'成功',duration:'2.3 秒',note:'—'},
    {id:'SY-20261216-004',at:'2026-12-16 20:00:13',sourceAt:'2026-12-16 19:58:03',system:'HIS',scope:'患者主索引与基本信息',trigger:'定时采集',read:18,written:18,status:'成功',duration:'1.1 秒',note:'—'},
    {id:'SY-20261216-003',at:'2026-12-16 14:36:08',sourceAt:'2026-12-16 14:30:15',system:'PACS',scope:'增强 CT 影像归档',trigger:'手动补采',read:3,written:3,status:'成功',duration:'2.7 秒',note:'前次超时批次补采完成'},
    {id:'SY-20261216-002',at:'2026-12-16 14:35:42',sourceAt:'2026-12-16 14:30:16',system:'PACS',scope:'增强 CT 影像归档',trigger:'手动补采',read:3,written:0,status:'失败',duration:'30.0 秒',note:'接口响应超时（30 秒），重试 3 次后仍失败'},
    {id:'SY-20261216-001',at:'2026-12-16 08:00:03',sourceAt:'2026-12-16 07:55:20',system:'EMR',scope:'入院记录与出院小结',trigger:'定时采集',read:18,written:18,status:'成功',duration:'3.5 秒',note:'—'},
    {id:'SY-20261215-004',at:'2026-12-15 20:00:07',sourceAt:'2026-12-15 19:56:31',system:'HIS',scope:'患者主索引与基本信息',trigger:'定时采集',read:18,written:18,status:'成功',duration:'1.3 秒',note:'—'},
    {id:'SY-20261215-003',at:'2026-12-15 20:00:11',sourceAt:'2026-12-15 19:58:45',system:'PACS',scope:'影像检查报告',trigger:'定时采集',read:12,written:12,status:'成功',duration:'2.2 秒',note:'—'},
    {id:'SY-20261215-002',at:'2026-12-15 20:00:14',sourceAt:'2026-12-15 19:59:02',system:'EMR',scope:'病理诊断报告',trigger:'定时采集',read:18,written:18,status:'成功',duration:'2.0 秒',note:'—'},
    {id:'SY-20261215-001',at:'2026-12-15 08:00:05',sourceAt:'2026-12-15 07:56:18',system:'HIS',scope:'患者主索引与基本信息',trigger:'定时采集',read:18,written:18,status:'成功',duration:'1.2 秒',note:'—'}
  ];
}

/* ===================== 采集核验（原型） =====================
   功能清单 F1–F6 共用一个业务对象「核验规则」；规则库存 localStorage，
   试运行基于当前画像数据与 spProfileRead，规则执行/拦截均为浏览器内原型。 */
/* 三种规则，够用就行：
   empty —— 逻辑校验：在表达式框里自行组合字段、运算符和值，表达式为真即命中；字段清单点击即插入
   range —— 自己设一个数值范围，有值又落在范围外就命中；空值不管，交给逻辑校验去报
   expr  —— 自定义表达式：兼容报告导入的 SQL 写法，同样按表达式求值 */
var SP_VERIFY_TYPES=[{v:'empty',label:'逻辑校验'},{v:'range',label:'数值范围'},{v:'expr',label:'自定义表达式'}];
var SP_VERIFY_LEVELS=[{v:'提示',label:'提示'},{v:'警告',label:'警告'},{v:'严重',label:'严重'}];
/* 使用场景只是规则标记，不参与规则筛选、启用、求值或派单。旧存档缺省归到「事中」。 */
var SP_VERIFY_SCENES=[{v:'事前',label:'事前'},{v:'事中',label:'事中'},{v:'事末',label:'事末'}];
var SP_VERIFY_LEVEL_ORDER={'提示':1,'警告':2,'严重':3};
/* 采集核验规则默认是空的——规则由用户在「画像配置 ▸ 事中核验规则库」里自行配置。
   空规则集会让用户看不到这类问题怎么用，所以内置两条演示规则（首次启动时写入，可停用或删除），
   两种类型各一条：逻辑校验、数值范围。只在没有任何已保存规则时才灌入，不覆盖用户配置。 */
var _spVerifyRules=[];
var SP_VERIFY_SEED=[
  {id:'VR-001',name:'末次随访日期未记录',type:'empty',field:'lastfu',min:'',max:'',
   level:'警告',block:false,message:'随访与结局块缺末次随访日期，回随访管理数据补采',on:true,tested:false,scene:'事中'},
  {id:'VR-002',name:'年龄超出合理范围',type:'range',field:'age',min:'0',max:'120',
   level:'警告',block:false,message:'年龄不在 0–120 之间，核对出生日期与确诊年龄',on:true,tested:false,scene:'事中'}
];
var _spVerifyFilter={type:'',level:'',status:'',q:''};
var _spVerifyDraft=null;
var _spVerifyRun={ran:false,set:'enabled',hits:[],at:''};
var _spVerifyReturn=null;

/* ===================== NLP 记录（最小可用原型） =====================
   留存 NLP 从非结构化文本提取的原始素材与结构化结果；支持关键字查询，可导出 CSV。
   结果存 localStorage，解析 / 匹配 / 导出均为浏览器内演示，不接真实 NLP 引擎。 */
var SP_NLP_STATUS=[{v:'parsed',label:'已解析'},{v:'failed',label:'解析失败'}];
var SP_NLP_FIELD_LABEL_FALLBACK={marker:'分子标志物',recist:'疗效评价',metastasis:'转移情况',mode0:'治疗方式',mode1:'治疗方式',mode2:'治疗方式',mode3:'治疗方式',mode4:'治疗方式',mode5:'治疗方式'};
var _spNlpRecords=[];
var _spNlpFilter={q:''};
function spNlpPatientOf(pid){return tumorEvents.filter(function(e){return e.id===pid})[0]}
function spNlpFieldLabel(key){
  var f=spProfileField(key);
  if(f&&f.label)return f.label;
  return SP_NLP_FIELD_LABEL_FALLBACK[key]||key;
}
function spNlpFilteredRecords(){
  var q=String(_spNlpFilter.q||'').toLowerCase();
  return _spNlpRecords.filter(function(r){
    if(!q)return true;
    var p=spNlpPatientOf(r.pid);
    var hay=(r.id+' '+(p?p.patient:'')+' '+r.raw+' '+(r.fields||[]).map(function(f){return spNlpFieldLabel(f.key)+' '+f.value}).join(' ')).toLowerCase();
    return hay.indexOf(q)>=0;
  });
}
/* 演示记录：raw 为抽取前的非结构化原文，fields 为转换出的结构化要素。 */
var SP_NLP_SEED=[
  {id:'NLP-001',pid:'TE001',status:'parsed',
   raw:'患者陈建国，男，63岁。反复干咳1月余，胸部CT增强示右肺上叶占位；经皮肺穿刺病理：腺癌，中分化，EGFR 19del 阳性。分期 cT2aN2M0，III期。行右肺上叶切除术 + 淋巴结清扫，术后培美曲塞+顺铂辅助化疗。',
   fields:[{key:'site',value:'右肺上叶'},{key:'path',value:'腺癌'},{key:'grade',value:'中分化'},{key:'stage',value:'III期'},{key:'diagdate',value:'2026-02-02'},{key:'mode0',value:'手术'},{key:'mode1',value:'化疗'}]},
  {id:'NLP-002',pid:'TE002',status:'parsed',
   raw:'刘雅琴，女，47岁。钼靶+超声提示左乳结节伴簇状钙化，BI-RADS 5；空芯针穿刺病理：浸润性导管癌，II级，ER 80%(+)、PR 60%(+)、HER2 2+。分期 cT2N1M0，II期。行左乳癌改良根治术，术后 AC-T 化疗，现内分泌维持。',
   fields:[{key:'site',value:'左乳'},{key:'path',value:'浸润性导管癌'},{key:'grade',value:'II级'},{key:'stage',value:'II期'},{key:'diagdate',value:'2026-03-27'},{key:'mode0',value:'手术'},{key:'mode1',value:'化疗'},{key:'mode2',value:'内分泌'}]},
  {id:'NLP-003',pid:'TE007',status:'failed',
   raw:'患者吴建国，男，58岁。结肠镜见距肛门 7cm 占位，活检病理……（记录残缺，分期与确诊日期缺失，未能形成完整结构化结果）。',
   fields:[{key:'path',value:'腺癌'}]}
];

function spVerifyNextId(){
  var n=1;
  _spVerifyRules.forEach(function(r){var m=/(\d+)$/.exec(r.id||'');if(m)n=Math.max(n,parseInt(m[1],10)+1)});
  return 'VR-'+String(n).padStart(3,'0');
}
function spVerifyNewDraft(){
  /* 逻辑校验的表达式由用户自己写，不预填内容 */
  return {id:spVerifyNextId(),name:'',type:'empty',field:'',fields:[],min:'',max:'',expr:'',
    level:'警告',block:false,message:'',on:false,tested:false,scene:'事中'};
}
/* 老存档兼容：判空口径的旧规则迁成「逻辑校验」；两个字段比早晚的旧规则新模型装不下，丢掉 */
function spVerifyNormalizeRules(list){
  if(!Array.isArray(list))return [];
  var out=[];
  list.forEach(function(r){
    if(!r||!r.id)return;
    var type=(r.type==='range'||r.type==='expr'||r.type==='empty')?r.type:'';
    var field=String(r.field||'');
    var expr=String(r.expr||'');
    if(!type){
      var oldEmpty=r.rel==='为空'||r.op==='为空';
      if(!oldEmpty)return;
      type='empty';field=String(r.objA||r.numField||'');
    }
    /* 多字段清单：老存档只有 field，读的时候补成单元素数组 */
    var fields=Array.isArray(r.fields)?r.fields.filter(function(k){return !!k}).map(String):[];
    if(!fields.length&&field)fields=[field];
    if(!field&&fields.length)field=fields[0];
    /* 老存档的逻辑校验只记了字段（缺哪些即命中）：迁成等价判空表达式。
       只有图画像字段能进表达式，历史字段不生成非法标识符。 */
    if(type==='empty'&&!expr&&fields.length){
      expr=fields.filter(function(k){return !!spProfileField(k)})
        .map(function(k){return k+' === null'}).join(' || ');
    }
    if(type==='expr'&&!expr)return;
    /* 表达式类规则的归属字段从表达式里取，供列表展示和命中派单使用 */
    if((type==='expr'||type==='empty')&&expr){
      var used=spVerifyExprFields(expr);
      if(used.length){fields=used;field=fields[0];}
    }
    var row={id:String(r.id),name:String(r.name||''),type:type,field:field,fields:fields,
      min:r.min===undefined?'':String(r.min),max:r.max===undefined?'':String(r.max),
      level:SP_VERIFY_LEVELS.some(function(x){return x.v===r.level})?r.level:'警告',
      scene:SP_VERIFY_SCENES.some(function(x){return x.v===r.scene})?r.scene:'事中',
      block:!!r.block&&r.level==='严重',message:String(r.message||''),on:!!r.on,tested:!!r.tested,
      srcId:String(r.srcId||''),expr:expr};
    out.push(row);
  });
  return out;
}
function spVerifyFieldLabel(key){var f=spProfileField(key);return f?f.label:String(key||'')}
/* 一条规则可以盯多个字段：fields 是完整清单，field 只留第一个给下游（派单要单一字段）用 */
function spVerifyFieldsOf(r){
  if(!r)return [];
  var arr=Array.isArray(r.fields)?r.fields.filter(function(k){return !!k}):[];
  if(!arr.length&&r.field)arr=[String(r.field)];
  return arr;
}
function spVerifyFieldLabels(r){return spVerifyFieldsOf(r).map(spVerifyFieldLabel)}
function spVerifyIsNumeric(key){var f=spProfileField(key);return !!(f&&(f.kind==='number'||spElemTypeOf(key)==='数值'))}
function spVerifyNumericDefault(){
  for(var i=0;i<SP_PROFILE_FIELDS.length;i++){
    var f=SP_PROFILE_FIELDS[i];
    if(f&&(f.kind==='number'||spElemTypeOf(f.key)==='数值'))return f.key;
  }
  return 'age';
}
/* ---- 自定义表达式（第三种规则）：纯文本框，写一段条件，成立即命中 ----
   不做真正的 JS 解释器，也不让用户随手 new Function 全权限执行：
   先过字符白名单，再把标识符限制为「画像字段 key + true/false/null/undefined」，
   最后才用这些字段名做形参编译。这样表达式里摸不到 window/document/alert 之类的全局。 */
var SP_VERIFY_EXPR_CHARS=/^[\s\d()+\-*/%.,<>=!&|?:'"A-Za-z_$]*$/;
var SP_VERIFY_EXPR_WORDS={'true':1,'false':1,'null':1,'undefined':1,'NaN':1,'__like':1};
/* 报告里带过来的表达式是 SQL 写法、字段用驼峰（firstTreatDate / diagDate / vitalStatus），
   画像字段是 firstTreat 那种短 key，这里做一层别名，别让导入的规则一编辑就报错 */
var SP_VERIFY_EXPR_ALIAS={
  firstTreatDate:'tfirst',firsttreatdate:'tfirst',firstTreat:'tfirst',treatDate:'tfirst',
  diagDate:'diagdate',diagdate:'diagdate',
  deathDate:'deathdate',deathdate:'deathdate',
  lastFu:'lastfu',lastFudate:'lastfu',lastFollowDate:'lastfu',
  vitalStatus:'vital',vitalstatus:'vital',
  followState:'followstate',followstate:'followstate',
  diagBasis:'diag_basis',diagbasis:'diag_basis',
  icd10Code:'icd10',icdo3Topo:'icdo3topo',icdo3Morph:'icdo3morph'
};
function spVerifyLike(v,pattern){
  if(v===null||v===undefined)return false;
  var s=String(v),p=String(pattern||'');
  var pct=p.indexOf('%');
  if(pct<0)return s===p;
  var pre=p.slice(0,pct),post=p.slice(pct+1);
  return s.length>=pre.length+post.length&&s.slice(0,pre.length)===pre&&
    (post?s.slice(s.length-post.length)===post:true);
}
/* SQL 风格 → JS：LIKE / IS [NOT] NULL / AND / OR / NOT / <>，再换字段别名。
   报告里的表达式原样贴进来就能跑，不必让用户先翻译一遍。 */
function spVerifyExprNormalize(expr){
  var s=String(expr==null?'':expr);
  /* 单引号是 SQL 字符串，统一成双引号，后面只处理一种引号 */
  s=s.replace(/'([^']*)'/g,function(_,t){return '"'+t.replace(/"/g,'\\"')+'"'});
  s=s.replace(/([A-Za-z_$][\w$]*)\s+LIKE\s+"([^"]*)"/gi,function(_,f,p){return '__like('+f+',"'+p+'")'});
  s=s.replace(/\bIS\s+NOT\s+NULL\b/gi,'!== null').replace(/\bIS\s+NULL\b/gi,'=== null');
  s=s.replace(/<>/g,'!==');
  s=s.replace(/\bAND\b/gi,'&&').replace(/\bOR\b/gi,'||').replace(/\bNOT\b/gi,'!');
  /* 别名按词边界替换，长的先换，避免 firstTreatDate 被 firstTreat 截断 */
  var keys=Object.keys(SP_VERIFY_EXPR_ALIAS).sort(function(a,b){return b.length-a.length});
  keys.forEach(function(k){
    var re=new RegExp('\\b'+k+'\\b','g');
    s=s.replace(re,SP_VERIFY_EXPR_ALIAS[k]);
  });
  return s;
}
var _spVerifyExprCache={};
/* 从表达式里找出真正引用了哪些画像字段（先归一别名，再去掉字符串字面量）；
   即使表达式还没写完/有语法错误也尽量返回，用于回显归属字段与高亮字段按钮。 */
function spVerifyExprFields(expr){
  var js=spVerifyExprNormalize(expr);
  var codeOnly=js.replace(/"(?:[^"\\]|\\.)*"/g,'""');
  var ids=codeOnly.match(/[A-Za-z_$][\w$]*/g)||[];
  var used=[];
  ids.forEach(function(k){
    if(used.indexOf(k)<0&&SP_PROFILE_FIELDS.some(function(f){return f.key===k}))used.push(k);
  });
  return used;
}
function spVerifyExprCompile(expr){
  var s=String(expr==null?'':expr).trim();
  if(!s)return {err:'请填写表达式'};
  var js=spVerifyExprNormalize(s);
  /* 字符串字面量里可以有中文和任意字符（LIKE '存活%'），先摘掉再查白名单，
     剩下的才是真正参与运算的代码 */
  var codeOnly=js.replace(/"(?:[^"\\]|\\.)*"/g,'""');
  if(!SP_VERIFY_EXPR_CHARS.test(codeOnly))return {err:'表达式含不支持的字符（只能用字段名、数字、引号与运算符）'};
  var fieldKeys={};
  SP_PROFILE_FIELDS.forEach(function(f){fieldKeys[f.key]=1});
  var allow=Object.assign({},SP_VERIFY_EXPR_WORDS);
  SP_PROFILE_FIELDS.forEach(function(f){allow[f.key]=1});
  var ids=codeOnly.match(/[A-Za-z_$][\w$]*/g)||[];
  var bad=[],used=[];
  ids.forEach(function(k){
    if(!allow[k]&&bad.indexOf(k)<0)bad.push(k);
    if(fieldKeys[k]&&used.indexOf(k)<0)used.push(k);
  });
  if(bad.length)return {err:'不认识的字段或标识符：'+bad.slice(0,3).join('、')};
  if(_spVerifyExprCache[js])return _spVerifyExprCache[js];
  var out;
  try{
    var names=SP_PROFILE_FIELDS.map(function(f){return f.key});
    /* eslint-disable no-new-func */
    var fn=new Function('__like',names.join(','),'return ('+js+');');
    out={fn:fn,names:names,raw:s,js:js,fields:used};
  }catch(e){
    out={err:'表达式语法有误：'+String((e&&e.message)||e)};
  }
  _spVerifyExprCache[js]=out;
  return out;
}
/* 按字段取值给表达式备参数：缺失一律给 null，数值字段给数字，其余给原值 */
function spVerifyExprArgs(e){
  return SP_PROFILE_FIELDS.map(function(f){
    var x=spProfileRead(e,f.key);
    if(!x||x.state==='missing')return null;
    if(f.kind==='number'){
      var n=Number(x.value);
      return Number.isFinite(n)?n:null;
    }
    return x.value===undefined?null:x.value;
  });
}
function spVerifyExprEval(expr,e){
  var c=spVerifyExprCompile(expr);
  if(c.err)return {err:c.err};
  try{
    return {hit:!!c.fn.apply(null,[spVerifyLike].concat(spVerifyExprArgs(e)))};
  }catch(err){
    return {err:'表达式执行出错：'+String((err&&err.message)||err)};
  }
}
function spVerifyExprText(r){return r&&r.expr?String(r.expr):''}
function spVerifyConditionText(r){
  if(!r)return '';
  if(r.type==='expr')return r.expr?String(r.expr):'未填写表达式';
  /* 逻辑校验：条件就是用户自己写的表达式 */
  if(r.type==='empty'&&r.expr)return String(r.expr);
  if(!r.field&&r.expr)return String(r.expr);
  var labels=spVerifyFieldLabels(r);
  var label=labels.length?labels.join('、'):spVerifyFieldLabel(r.field);
  if(r.type==='range'){
    if(r.min!==''&&r.max!==''&&r.min!=null&&r.max!=null)return label+' 不在 '+r.min+'–'+r.max+' 之内';
    return label+' 设置数值范围';
  }
  return label+' 未记录';
}
function spVerifyObjectText(r){
  if(r&&r.type==='expr')return '按表达式';
  if(r&&r.type==='empty'&&r.expr){
    var refKeys=spVerifyFieldsOf(r);
    if(!refKeys.length)refKeys=spVerifyExprFields(r.expr);
    if(refKeys.length)return refKeys.map(spVerifyFieldLabel).join('、');
    return '按表达式';
  }
  var labels=spVerifyFieldLabels(r);
  if(labels.length>1)return labels.join('、');
  return r&&r.field?spVerifyFieldLabel(r.field):'—';
}
function spVerifyObjectOptions(selected,numericOnly){
  var picked=Array.isArray(selected)?selected:[selected];
  var out='';
  SP_PROFILE_FIELDS.forEach(function(f){
    if(numericOnly&&f.kind!=='number'&&spElemTypeOf(f.key)!=='数值')return;
    out+='<option value="'+esc(f.key)+'"'+(picked.indexOf(f.key)>=0?' selected':'')+'>'+esc(f.label)+' · '+esc(f.key)+'</option>';
  });
  return out;
}
/* 逻辑校验的可点选字段清单：每个字段是一个按钮，点击把字段 key 插入表达式光标处。
   expr 参数是当前表达式，用来高亮已经出现在表达式里的字段。 */
function spVerifyFieldsPicker(expr){
  var used=spVerifyExprFields(String(expr||''));
  var items='';
  SP_PROFILE_FIELDS.forEach(function(f){
    items+='<button type="button" class="'+(used.indexOf(f.key)>=0?'is-used':'')+'" data-key="'+esc(f.key)+'" title="点击插入 '+esc(f.label)+' · '+esc(f.key)+'" onclick="window._spVerifyInsertField(this.getAttribute(\'data-key\'))"><b>'+esc(f.label)+'</b><code>'+esc(f.key)+'</code></button>';
  });
  return '<div class="sp-expr-fields" id="spvf_fields_box">'+items+'</div>'+
    '<div class="sp-expr-bar"><span>点击字段插入到表达式，运算符和值请自行填写</span></div>';
}
window._spVerifyExprMark=function(){
  var ta=document.getElementById('spvf_expr'),box=document.getElementById('spvf_fields_box');
  if(!ta||!box)return;
  var used=spVerifyExprFields(ta.value);
  Array.prototype.slice.call(box.querySelectorAll('button[data-key]')).forEach(function(btn){
    if(used.indexOf(btn.getAttribute('data-key'))>=0)btn.classList.add('is-used');else btn.classList.remove('is-used');
  });
};
window._spVerifyInsertField=function(key){
  if(!key)return;
  var ta=document.getElementById('spvf_expr');if(!ta)return;
  var val=String(ta.value==null?'':ta.value);
  var start=typeof ta.selectionStart==='number'?ta.selectionStart:val.length;
  var end=typeof ta.selectionEnd==='number'?ta.selectionEnd:start;
  var before=val.slice(0,start),after=val.slice(end);
  /* 光标前是字段/值等连续内容时补空格，避免拼成另一个标识符；紧挨运算符/括号则不补 */
  var pre=before&&!/[\s(,+\-*/%<>=!&|?:]$/.test(before)?' ':'';
  var post=after&&!/^[\s),+\-*/%<>=!&|?:]/.test(after)?' ':'';
  var ins=pre+key+post;
  ta.value=before+ins+after;
  var pos=before.length+ins.length;
  try{ta.focus();ta.setSelectionRange(pos,pos)}catch(e){}
  window._spVerifyExprMark();
};
/* 单条事件执行一条核验规则：返回 null 或命中对象 */
function spVerifyHitOf(r,e){
  if(!r||!e)return null;
  /* 表达式规则（含逻辑校验自行编写的表达式）：按整条记录求值，为真即命中 */
  if((r.type==='expr'||(r.type==='empty'&&r.expr))){
    var res=spVerifyExprEval(r.expr,e);
    if(res.err||!res.hit)return null;
    return {event:e,current:'表达式成立',rule:r};
  }
  if(r.type==='range'){
    if(!r.field)return null;
    var x=spProfileRead(e,r.field),missing=!x||x.state==='missing';
    /* 空值不在这里报：空交给逻辑校验规则 */
    if(missing)return null;
    var v=Number(x.value),min=Number(r.min),max=Number(r.max);
    if(!Number.isFinite(v)||!Number.isFinite(min)||!Number.isFinite(max)||!(max>min))return null;
    var out=v<min||v>max;
    return out?{event:e,current:x.text||String(x.value),rule:r}:null;
  }
  /* 逻辑校验：盯多个字段时，任一字段未记录即命中，命中说明里列出缺的那几个 */
  var keys=spVerifyFieldsOf(r);
  if(!keys.length)return null;
  var lack=[];
  keys.forEach(function(k){
    var y=spProfileRead(e,k);
    if(!y||y.state==='missing')lack.push(k);
  });
  if(!lack.length)return null;
  return {event:e,current:lack.map(spVerifyFieldLabel).join('、')+' 未记录',rule:r,lack:lack};
}
function spVerifyRun(list,events){
  var rules=(list||[]).filter(function(r){return r&&r.on});
  var hits=[];
  (events||[]).forEach(function(e){
    rules.forEach(function(r){
      var hit=spVerifyHitOf(r,e);
      if(hit)hits.push({patient:e.patient,eventId:e.id,current:hit.current,ruleId:r.id,ruleName:r.name,level:r.level,message:r.message,block:!!r.block,rule:r,event:e,lack:hit.lack||null});
    });
  });
  hits.sort(function(a,b){return (SP_VERIFY_LEVEL_ORDER[b.level]||0)-(SP_VERIFY_LEVEL_ORDER[a.level]||0)});
  return hits;
}
/* 采集提交前原型入口：传入记录对象（字段 key → 值），返回启用规则的命中清单 */
window.spVerifyCheckRecord=function(record){
  var list=_spVerifyRules.filter(function(r){return r&&r.on});
  var hits=[];
  list.forEach(function(r){
    var hit=false,current='';
    if(r.type==='expr'||(r.type==='empty'&&r.expr)){
      /* 表达式规则：把提交的字段值按画像字段顺序拼成参数求值 */
      var c=spVerifyExprCompile(r.expr);
      if(c.err)return;
      var args=c.names.map(function(k){
        var raw=record?record[k]:undefined;
        if(raw===undefined||raw===null||raw==='')return null;
        return raw;
      });
      try{hit=!!c.fn.apply(null,[spVerifyLike].concat(args))}catch(e){hit=false}
      current='表达式成立';
    }else{
      var keys2=spVerifyFieldsOf(r);
      if(!keys2.length)return;
      if(r.type==='range'){
        var raw=record?record[r.field]:undefined;
        var has=raw!==undefined&&raw!==null&&raw!=='';
        var v=Number(raw),min=Number(r.min),max=Number(r.max);
        hit=has&&Number.isFinite(v)&&Number.isFinite(min)&&Number.isFinite(max)&&max>min&&(v<min||v>max);
        current=String(raw==null?'':raw);
      }else{
        /* 逻辑校验多字段：任一未记录即命中 */
        var lack=keys2.filter(function(k){
          var v2=record?record[k]:undefined;
          return v2===undefined||v2===null||v2==='';
        });
        hit=lack.length>0;
        current=hit?(lack.map(spVerifyFieldLabel).join('、')+' 未记录'):'';
      }
    }
    if(hit)hits.push({ruleId:r.id,ruleName:r.name,level:r.level,message:r.message,block:!!r.block,current:current});
  });
  hits.sort(function(a,b){return (SP_VERIFY_LEVEL_ORDER[b.level]||0)-(SP_VERIFY_LEVEL_ORDER[a.level]||0)});
  return hits;
};
window.spVerifyBlockingHits=function(record){return window.spVerifyCheckRecord(record).filter(function(h){return h.level==='严重'&&h.block})};

/* ---- 命中 → 偏差事件（最简闭环）：一条命中建一条单，同报告卡 + 同规则只建一次 ----
   级别映射：严重→严重、警告→重要、提示→一般；事件挂原始报告卡号与户籍地，按现有路由分派登记处。 */
var SP_VERIFY_SEVERITY={提示:'一般',警告:'重要',严重:'严重'};
function spVerifyEventDraft(hit){
  var e=hit.event,r=hit.rule;
  /* 派单时只能挂一个字段：优先取本次缺的字段，其次取表达式引用的第一个画像字段 */
  var key=(hit.lack&&hit.lack[0])||r.field||spVerifyExprFields(r.expr||'')[0]||'';
  var isEmptyRule=r.type!=='range';
  var cond=spVerifyConditionText(r);
  return {
    summary:r.name||cond,
    description:cond+(isEmptyRule?'':'（命中：'+hit.current+'）')+(r.message?'。'+r.message:'')+'。',
    severity:SP_VERIFY_SEVERITY[r.level]||'一般',
    trigger:'scan',ruleCode:r.id,
    ruleMessage:r.message||'',portraitField:key,portraitFieldLabel:spVerifyFieldLabel(key),
    source:'登记报告卡',
    city:e.city||'',region:e.region||'',
    recordRef:{patient:e.patient||'',cardNo:e.reportCardNo||'',recordId:e.id||'',city:e.city||'',region:e.region||''}
  };
}
window.spVerifyMakeEvents=function(opts){
  opts=opts||{};
  var existing=opts.existing||((window.QCC&&window.QCC.db&&window.QCC.db.events)||[]);
  var rules=opts.rules||_spVerifyRules;
  var events=opts.events||tumorEvents;
  var seen={};
  existing.forEach(function(x){seen[String(x.ruleCode||'')+'|'+String((x.recordRef||{}).recordId||'')]=true});
  var made=[],dup=0;
  spVerifyRun(rules,events).forEach(function(h){
    var d=spVerifyEventDraft(h),k=d.ruleCode+'|'+d.recordRef.recordId;
    if(seen[k]){dup++;return}
    seen[k]=true;made.push(d);
  });
  return {events:made,dup:dup,rules:(rules||[]).filter(function(r){return r&&r.on}).length,records:(events||[]).length};
};
window._spVerifyGenEvents=function(){
  if(typeof window.QCC==='undefined'||typeof QCC.createEvent!=='function'){toast('偏差事件模块未加载','error');return}
  var r=window.spVerifyMakeEvents();
  if(!r.events.length){
    toast(r.dup?('没有新的规则命中（已生成过 '+r.dup+' 条）'):('当前 '+r.rules+' 条启用规则在 '+r.records+' 条瘤例上均未命中，未生成偏差事件'));
    return;
  }
  r.events.forEach(function(d){QCC.createEvent(d)});
  toast('已生成 '+r.events.length+' 条偏差事件'+(r.dup?('，跳过已存在 '+r.dup+' 条'):''));
};

function spDsSystemNames(){return Object.keys(_spDsCfg.systems||{})}
function spDsNormSystem(v){
  v=v&&typeof v==='object'?v:{};
  return {url:String(v.url||''),method:v.method==='POST'?'POST':'GET',
    timeout:Number(v.timeout)||30,token:String(v.token||''),on:!!v.on};
}
function spDsNormalize(c){
  if(!c||typeof c!=='object')return;
  var src=c.systems&&typeof c.systems==='object'&&!Array.isArray(c.systems)?c.systems:null;
  var systems={};
  if(src){
    /* 已存 systems 的实际键就是当前系统清单：删掉的不再回填，用户新增的保留 */
    Object.keys(src).forEach(function(s){
      var name=String(s).trim();
      if(!SP_DS_NAME_RE.test(name)||Object.prototype.hasOwnProperty.call(systems,name))return;
      systems[name]=spDsNormSystem(src[s]);
    });
  }else{
    /* 首次启动或旧存档没有 systems：按默认 HIS / EMR / PACS 初始化 */
    SP_DS_SYSTEMS.forEach(function(s){systems[s]=spDsNormSystem({})});
  }
  c.systems=systems;
  var names=Object.keys(systems);
  if(!Array.isArray(c.mappings))c.mappings=[];
  c.mappings=c.mappings.filter(function(m){return m&&m.srcField&&m.dstField}).map(function(m){
    return {source:names.indexOf(m.source)>=0?m.source:(names[0]||''),srcField:String(m.srcField),dstField:String(m.dstField)};
  }).filter(function(m){return !!m.source});
  if(!c.freq||typeof c.freq!=='object')c.freq={};
  /* 旧存档的实时 / 每小时一律归并为每日；间隔不足一天或越界时回到默认 24 小时 */
  c.freq.mode=SP_DS_FREQ_MODES.indexOf(c.freq.mode)>=0?c.freq.mode:'每日';
  var freqIv=Number(c.freq.interval);
  c.freq.interval=Number.isInteger(freqIv)&&freqIv>=SP_DS_FREQ_MIN_HOURS&&freqIv<=SP_DS_FREQ_MAX_HOURS?freqIv:24;
  if(!c.err||typeof c.err!=='object')c.err={};
  c.err.strategy=SP_DS_ERR_MODES.indexOf(c.err.strategy)>=0?c.err.strategy:'重试';
  c.err.retry=Number(c.err.retry)||3;
  c.realtime=!!c.realtime;c.reliable=c.reliable!==false;
  c.syncHistory=spDsSyncNormalize(c.syncHistory);
}
/* 同步历史归一化：旧存档没有该字段时灌入演示批次；已有数组则只保留结构完整的批次，新的在前。 */
function spDsSyncNormalize(rows){
  /* 缺失或损坏的历史统一回落到演示批次，同样走归一化，保证新的在前。 */
  if(!Array.isArray(rows))rows=spDsSyncSeed();
  var seedSource={};
  spDsSyncSeed().forEach(function(s){seedSource[s.id]=s.sourceAt});
  var out=[];
  rows.forEach(function(v,i){
    if(!v||typeof v!=='object'||!String(v.at||'').trim())return;
    var id=String(v.id||('SY-'+(i+1))).trim()||('SY-'+(i+1));
    out.push({
      id:id,at:String(v.at||'').trim(),
      /* 上一版已保存的演示批次没有上游时间：按批次号补齐；真实旧数据缺失时显示占位符。 */
      sourceAt:String(v.sourceAt||v.upstreamAt||seedSource[id]||'—').trim()||'—',
      system:String(v.system||'—').trim()||'—',scope:String(v.scope||'—').trim()||'—',
      trigger:String(v.trigger||'定时采集').trim()||'定时采集',
      read:Math.max(0,Math.floor(Number(v.read)||0)),written:Math.max(0,Math.floor(Number(v.written)||0)),
      status:SP_DS_SYNC_STATUS.indexOf(v.status)>=0?v.status:'失败',duration:String(v.duration||'—'),
      note:String(v.note||'—')
    });
  });
  out.sort(function(a,b){return a.at<b.at?1:a.at>b.at?-1:0});
  return out.slice(0,SP_DS_SYNC_MAX);
}
function spDsSyncHistoryHtml(){
  var rows=Array.isArray(_spDsCfg.syncHistory)?_spDsCfg.syncHistory:[];
  var ok=0,part=0,fail=0,written=0;
  rows.forEach(function(r){if(r.status==='成功')ok++;else if(r.status==='部分成功')part++;else fail++;written+=Number(r.written)||0});
  var latest=rows.length?rows[0].at:'—';
  var statusCls={'成功':'badge-success','部分成功':'badge-warning','失败':'badge-danger'};
  var body=rows.map(function(r){
    return '<tr><td style="font-family:var(--font-num);white-space:nowrap">'+esc(r.id)+'</td>'+
      '<td style="font-family:var(--font-num);white-space:nowrap">'+esc(r.sourceAt)+'</td>'+
      '<td style="font-family:var(--font-num);white-space:nowrap">'+esc(r.at)+'</td>'+
      '<td style="font-weight:700">'+esc(r.system)+'</td>'+
      '<td style="white-space:normal;overflow-wrap:anywhere">'+esc(r.scope)+'</td>'+
      '<td>'+badge(r.status,statusCls[r.status]||'badge-gray')+'</td></tr>';
  }).join('');
  if(!body)body='<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:22px 0">暂无同步记录</td></tr>';
  return '<div class="sp-cfg-summary"><span>同步批次<b>'+rows.length+'</b> 次</span>'+
    '<span class="is-ok">成功<b>'+ok+'</b> 次</span><span class="is-wait">部分成功<b>'+part+'</b> 次</span>'+
    '<span>失败<b>'+fail+'</b> 次</span><span>累计写入<b>'+written+'</b> 条</span>'+
    '<span>最近同步<b>'+esc(latest)+'</b></span></div>'+
    '<div class="sp-table-wrap"><table class="data-table" style="width:100%;min-width:760px;table-layout:fixed"><colgroup>'+
    '<col style="width:128px"><col style="width:150px"><col style="width:150px"><col style="width:64px"><col><col style="width:84px"></colgroup><thead><tr>'+
    '<th>批次号</th><th>上游更新时间</th><th>同步时间</th><th>数据源</th><th>同步内容</th><th>状态</th></tr></thead><tbody>'+body+'</tbody></table></div>';
}
function spDsInputVal(id){
  var el=document.getElementById(id);if(!el)return '';
  /* select：优先读取浏览器当前选中项，不能把已失效的 selected 属性当成选中状态 */
  if(el.tagName==='SELECT'&&el.options&&el.options.length){
    var opts=Array.prototype.slice.call(el.options);
    var sel=(typeof el.selectedIndex==='number'&&el.selectedIndex>=0&&el.options[el.selectedIndex])||opts.filter(function(o){return o.selected})[0]||opts.filter(function(o){return o.hasAttribute&&o.hasAttribute('selected')})[0]||opts[0];
    if(sel){var v=sel.getAttribute?sel.getAttribute('value'):null;return String((v!==null&&v!=='')?v:(sel.textContent||'')).trim()}
    return '';
  }
  return String(el.value||'').trim();
}
function spDsNumVal(id,def){var v=Number(spDsInputVal(id));return Number.isFinite(v)&&v>0?v:def}

/* 覆盖判定字段库：供映射后的要素覆盖率计算使用，不作为要素自身的配置项。 */
var SP_ELEM_FIELD_MAP=[]; // 下方与当前画像字段统一生成。
function spFieldFn(fkey){
  var aliases={site_path:'site',modes:'tfirst'},key=aliases[fkey]||fkey;
  if(spProfileField(key))return function(e){var r=spProfileRead(e,key);return r.state==='valid'||r.state==='na'};
  return function(){return false};
}
/* SP_DIMS 为画像详情页固定展示的四块（与 SP_PROFILE_SECTIONS 同口径），不再充当配置页数据源；
   配置页第一步「维度定义」维护 _spDims 工作副本，画像要素再按名称绑定到维度。 */
var SP_DIMS=['患者基础','肿瘤特征','诊疗过程','随访与结局'];
/* 维度定义（工作副本）：code 是维度英文编码，name 参与字段归属、权重与评分口径。
   停用的维度不再出现在新建字段的维度下拉里，已引用它的字段照常保留并提示。 */
var _spDims=[
  {code:'PATIENT',name:'患者基础',desc:'身份、人口学、医保与筛查参与信息',on:true,order:1},
  {code:'TUMOR',name:'肿瘤特征',desc:'瘤种、编码、分级与分期',on:true,order:2},
  {code:'TREAT',name:'诊疗过程',desc:'治疗执行、MDT 与确诊至首治时效',on:true,order:3},
  {code:'OUTCOME',name:'随访与结局',desc:'生存、随访状态与死亡结局',on:true,order:4}
];
function spDimSorted(){return _spDims.slice().sort(function(a,b){return (a.order||0)-(b.order||0)})}
function spDimList(onOnly){return spDimSorted().filter(function(d){return !onOnly||d.on})}
function spDimNames(onOnly){return spDimList(onOnly).map(function(d){return d.name})}
function spDimOf(name){return _spDims.filter(function(d){return d.name===name})[0]||null}
function spDimByCode(code){return _spDims.filter(function(d){return d.code===String(code||'').toUpperCase()})[0]||null}
function spDimFieldCount(name){return _spElements.filter(function(el){return el.dim===name}).length}
function spDimWeight(name){var w=_spWeights.filter(function(x){return x.dim===name})[0];return w?w.w:0}
/* 映射规则通过要素 ID 关联，不直接引用维度；维度改名只需同步要素和权重。 */
function spDimRename(oldName,newName){
  if(!oldName||!newName||oldName===newName)return;
  _spElements.forEach(function(el){if(el.dim===oldName)el.dim=newName});
  _spWeights.forEach(function(w){if(w.dim===oldName)w.dim=newName});
  if(typeof _spScoreRules!=='undefined')_spScoreRules.forEach(function(r){if(r.dim===oldName)r.dim=newName});
}
/* 维度与权重表对齐：新增维度补 0 权重、删除维度移除权重、改名跟随。
   旧逻辑按数组长度判断是否恢复权重，维度一增减就整组丢弃，这里改为按名称对齐。 */
function spDimSyncWeights(){
  var names=spDimNames(false);
  _spWeights=_spWeights.filter(function(w){return names.indexOf(w.dim)>=0});
  names.forEach(function(n){if(!_spWeights.some(function(w){return w.dim===n}))_spWeights.push({dim:n,w:0})});
  _spWeights.sort(function(a,b){return names.indexOf(a.dim)-names.indexOf(b.dim)});
}
/* 字段注册表的元数据默认值：只用于初始化和映射后的缺省补齐，不写入要素的来源配置。 */
/* 关联编码体系定义：编码体系 → 平台字典（字典管理 A1/A8/B1/B2/B4/B5/B6/B7–B10/C1/D1/D3/F1）+ 映射方式 */
var SP_CODE_SYSTEMS=[
  {id:'CS-ICD10',name:'ICD-10 疾病编码',dictIds:['B5'],map:'部位码主码映射'},
  {id:'CS-ICDO3',name:'ICD-O-3 部位码',dictIds:['B1'],map:'部位 → 部位码'},
  {id:'CS-ICDO3M',name:'ICD-O-3 形态码',dictIds:['B2'],map:'病理类型 → 形态码'},
  {id:'CS-TNM',name:'AJCC TNM 分期',dictIds:['B8','B9','B10'],map:'T/N/M 分量组合'},
  {id:'CS-STAGE',name:'分期期别',dictIds:['B7'],map:'分期方法 → 期别'},
  {id:'CS-GRADE',name:'肿瘤分级',dictIds:['B4'],map:'文本分级归一'},
  {id:'CS-DIAGBASIS',name:'诊断依据',dictIds:['B6'],map:'诊断依据取值'},
  {id:'CS-MODE',name:'治疗方式',dictIds:['C1'],map:'记录 → 治疗方式值'},
  {id:'CS-SEX',name:'性别',dictIds:['A1'],map:'国标取值'},
  {id:'CS-REGION',name:'行政区划',dictIds:['A8'],map:'区划代码 → 地市/区县'},
  {id:'CS-ORG',name:'医疗机构',dictIds:['F1'],map:'机构代码 → 名称'},
  {id:'CS-FOLLOW',name:'随访状态',dictIds:['D1'],map:'随访状态取值'},
  {id:'CS-DEATHCAUSE',name:'死亡原因',dictIds:['D3'],map:'死因 → ICD-10 码'},
  {id:'CS-INSURANCE',name:'医保类型',dictIds:[],map:'医保类别编码'}
];
/* 编码体系对应的平台字典（dictionary-management.js 的 window.dictCatalogs）；未加载时只显示体系自身 */
function spDictCatalog(id){
  var list=(typeof window!=='undefined')&&window.dictCatalogs;
  if(!id||!list)return null;
  for(var i=0;i<list.length;i++)if(list[i].id===id)return list[i];
  return null;
}
/* 字典配置版本：取「字典管理 → 码表变更记录」里该码表的最新版本号；无记录时按初始化版本 V1.0 */
function spDictLatestVersion(dictId){
  var logs=(typeof window!=='undefined'&&window.dictLogData)||[],best='';
  logs.forEach(function(x){
    if(!x||String(x.tableId||'')!==String(dictId||''))return;
    var v=String(x.version||'');
    if(!/^V\d+(\.\d+)*$/.test(v))return;
    if(!best||v.localeCompare(best,'zh',{numeric:true})>0)best=v;
  });
  return best||'V1.0';
}
function spCodeSystemInfo(id){
  var cs=SP_CODE_SYSTEMS.filter(function(x){return x.id===id})[0];if(!cs)return null;
  var dicts=(cs.dictIds||[]).map(spDictCatalog).filter(Boolean);
  var names=dicts.map(function(d){return d.name});
  var vers=[];dicts.forEach(function(d){var v=spDictLatestVersion(d.id);if(vers.indexOf(v)<0)vers.push(v)});
  return {id:cs.id,name:cs.name,map:cs.map,
    dictId:dicts.map(function(d){return d.id}).join(' / '),
    dictName:names.join(' / '),
    ver:vers.join(' / '),
    std:dicts.length?dicts[0].source||dicts[0].encoding||'':'',
    range:dicts.length?dicts[0].valueRange:'',
    status:dicts.length?dicts[0].status:'',
    resolved:dicts.length===(cs.dictIds||[]).length};
}

/* 画像要素元数据（工作副本：可新增/编辑/启停） */
var _spElements=[
 {id:'PE01',dim:'患者基础',name:'性别',src:'登记报告卡',fkey:'sex',on:true},
 {id:'PE02',dim:'患者基础',name:'年龄（分层变量）',src:'登记报告卡',fkey:'age',on:true},
 {id:'PE03',dim:'患者基础',name:'户籍地（聚合维度）',src:'登记报告卡',fkey:'region',on:true},
 {id:'PE04',dim:'患者基础',name:'就诊机构（聚合维度）',src:'登记报告卡',fkey:'hospital',on:true},
 {id:'PE05',dim:'患者基础',name:'医保类型',src:'医保结算数据',fkey:'insurance',on:true},
 {id:'PE06',dim:'患者基础',name:'筛查机构',src:'筛查管理数据',fkey:'screenorg',on:true},
 {id:'PE07',dim:'患者基础',name:'筛查方式',src:'筛查管理数据',fkey:'screentype',on:true},
 {id:'PE08',dim:'患者基础',name:'筛查时间',src:'筛查管理数据',fkey:'screendate',on:true},
 {id:'PE09',dim:'患者基础',name:'筛查结果',src:'筛查管理数据',fkey:'screenresult',on:true},
 {id:'DE01',dim:'肿瘤特征',name:'原发部位、病理类型（瘤种分层）',src:'病理报告数据',fkey:'site_path',on:true},
 {id:'DE01a',dim:'肿瘤特征',name:'ICD-10',src:'登记报告卡',fkey:'icd10',on:true},
 {id:'DE01b',dim:'肿瘤特征',name:'ICD-O-3 部位码',src:'登记报告卡',fkey:'icdo3topo',on:true},
 {id:'DE01c',dim:'肿瘤特征',name:'ICD-O-3 形态码',src:'病理报告数据',fkey:'icdo3morph',on:true},
 {id:'DE02',dim:'肿瘤特征',name:'分期期别',src:'TNM分期质控',fkey:'stage',on:true},
 {id:'DE03',dim:'肿瘤特征',name:'确诊日期（时间类指标起点）',src:'登记报告卡',fkey:'diagdate',on:true},
 {id:'DE04',dim:'肿瘤特征',name:'分级',src:'登记报告卡',fkey:'grade',on:true},
 {id:'DE05',dim:'肿瘤特征',name:'诊断依据',src:'登记报告卡',fkey:'diag_basis',on:true},
 {id:'TR02',dim:'诊疗过程',name:'治疗方式分项（六类）',src:'病案首页数据',fkey:'modes',on:true},
 {id:'TR03',dim:'诊疗过程',name:'MDT',src:'MDT与转诊管理',fkey:'mdt',on:true},
 {id:'TR04',dim:'诊疗过程',name:'首次治疗日期（治疗及时性）',src:'病案首页数据',fkey:'tfirst',on:true},
 {id:'TR04a',dim:'诊疗过程',name:'确诊至首次治疗间隔（推算）',src:'报告卡 + 治疗执行记录',fkey:'diag_to_treat',on:true},
 {id:'TR05',dim:'诊疗过程',name:'治疗机构是否变化',src:'治疗执行记录',fkey:'referral',on:true},
 {id:'FU01',dim:'随访与结局',name:'生存状态',src:'随访与死亡登记',fkey:'vital',on:true},
 {id:'FU02',dim:'随访与结局',name:'末次随访日期',src:'随访管理数据',fkey:'lastfu',on:true},
 {id:'FU06',dim:'随访与结局',name:'观察时长（推算）',src:'随访与死亡登记',fkey:'survival',on:true},
 {id:'FU07',dim:'随访与结局',name:'死亡原因',src:'随访与死亡登记',fkey:'death',on:true}
];
/* 默认要素只声明业务定义；与系统字段的关系在映射规则模块维护，不能成为要素镜像。 */
var SP_ELEMENT_BINDINGS=[];
(function(){
  var previous=_spElements;
  _spElements=SP_PROFILE_FIELDS.map(function(f,i){
    var old=previous.filter(function(e){return e.fkey===f.key||(f.key==='site'&&e.fkey==='site_path')})[0];
    var id=old?old.id:'PF'+String(i+1).padStart(2,'0');
    SP_ELEMENT_BINDINGS.push({elementId:id,fkey:f.key});
    return {id:id,dim:f.dim,name:old?old.name:f.label,on:old?old.on:true};
  });
  SP_ELEM_FIELD_MAP=SP_PROFILE_FIELDS.map(function(f){return {key:f.key,name:f.label,fn:function(e){var r=spProfileRead(e,f.key);return r.state==='valid'||r.state==='na'}}});
})();
/* 字段绑定元数据：字段类型 / 必填 / 取值范围 / 编码体系都随所选数据字段派生。
   新增或编辑要素时这些项只做展示，不接受手工填写，避免声明与数据口径不一致。 */
var SP_ELEM_TYPE_MAP={sex:'枚举',age:'数值',region:'编码',hospital:'编码',insurance:'编码',screenorg:'字符串',screentype:'字符串',screendate:'日期',screenresult:'字符串',site:'字符串',site_path:'字符串',path:'字符串',icd10:'编码',icdo3topo:'编码',icdo3morph:'编码',tnm:'字符串',stage:'枚举',diagdate:'日期',diag_basis:'枚举',tfirst:'日期',diag_to_treat:'数值',referral:'枚举',mdt:'枚举',vital:'枚举',followstate:'枚举',lastfu:'日期',survival:'数值',deathdate:'日期',death:'字符串',deathcausetype:'枚举',deathtumorrel:'枚举'};
['mode0','mode1','mode2','mode3','mode4','mode5'].forEach(function(k){SP_ELEM_TYPE_MAP[k]='枚举'});
var SP_ELEM_REQ_MAP={sex:true,age:true,region:false,icd10:true,stage:true,diagdate:true,vital:true,lastfu:true};
var SP_ELEM_DOMAIN_MAP={sex:'男/女',stage:'I期/II期/III期/IV期',diag_basis:'病理学诊断/临床诊断',mdt:'已开展/明确未开展',referral:'有变化/未观察到变化',vital:'存活/存活（带瘤）/失访/死亡',followstate:'随访中/失访/死亡结案',deathcausetype:'直接死因/根本死因',deathtumorrel:'肿瘤相关/非肿瘤相关/不确定',insurance:'职工医保/城乡居民/城镇居民'};
['mode0','mode1','mode2','mode3','mode4','mode5'].forEach(function(k){SP_ELEM_DOMAIN_MAP[k]='有/明确无'});
var SP_ELEM_CODE_MAP={sex:'CS-SEX',region:'CS-REGION',hospital:'CS-ORG',icd10:'CS-ICD10',icdo3topo:'CS-ICDO3',icdo3morph:'CS-ICDO3M',grade:'CS-GRADE',tnm:'CS-TNM',stage:'CS-STAGE',diag_basis:'CS-DIAGBASIS',followstate:'CS-FOLLOW',death:'CS-DEATHCAUSE'};
['mode0','mode1','mode2','mode3','mode4','mode5'].forEach(function(k){SP_ELEM_CODE_MAP[k]='CS-MODE'});
/* 约束条件下拉选项：只保留 必填 / 非必填，对应 req 布尔位（unique 约束已取消） */
var SP_ELEM_CONSTRAINTS=[{v:'none',label:'非必填'},{v:'req',label:'必填'}];
/* 字段类型可选项（功能点 603「字段类型定义」）：新建要素时可手工选择 */
var SP_FIELD_TYPES=['字符串','数值','日期','枚举','布尔','编码'];
function spElemTypeOf(fkey){
  if(!fkey)return '';
  if(SP_ELEM_TYPE_MAP[fkey])return SP_ELEM_TYPE_MAP[fkey];
  var f=spProfileField(fkey);if(!f)return '';
  return f.kind==='number'?'数值':f.kind==='date'?'日期':f.kind==='text'?'字符串':'枚举';
}
function spElemDomainOf(fkey){return fkey?(SP_ELEM_DOMAIN_MAP[fkey]||''):''}
function spElemCodesOf(fkey){return fkey?(SP_ELEM_CODE_MAP[fkey]||''):''}
/* 要素业务元数据不依赖来源字段；编码体系按要素自身定义解析。
   约束条件只有 必填 / 非必填 两种：req 表示是否必填，uniq 仅为兼容旧存档保留且恒为 false。 */
function spElemConsValue(el){
  return el&&el.req?'req':'none';
}
function spElemConsText(el){
  return el&&el.req?'必填':'非必填';
}
/* 默认元数据来自初始字段定义；已保存配置加载后按有效映射补缺，不覆盖用户定义。 */
(function(){
  _spElements.forEach(function(e){
    var b=SP_ELEMENT_BINDINGS.filter(function(x){return x.elementId===e.id})[0],key=b?b.fkey:'';
    /* 字段类型不再存到要素上，统一由映射字段派生 */
    if('type' in e)delete e.type;
    if(typeof e.req!=='boolean')e.req=!!SP_ELEM_REQ_MAP[key];
    /* 旧的「唯一 / 必填且唯一」约束不再支持，加载时统一归位为非唯一 */
    e.uniq=false;
    e.domain=spElemDomainOf(key);
    e.codes=spElemCodesOf(key);
  });
})();
/* 元数据驱动校验：字段类型 / 约束条件（必填）/ 取值范围直接作用于当前数据 */
function spDomainList(domain){return String(domain||'').split('/').map(function(s){return s.trim()}).filter(Boolean)}
function spValueItems(v){return Array.isArray(v)?v.map(String):[String(v)]}
function spElemIssues(el){
  var issues=[],fkey=spElemFieldKey(el);if(!el||!el.on||!fkey)return issues;
  var et=spElemTypeOf(fkey);
  var rows=tumorEvents.map(function(e){return {e:e,r:spProfileRead(e,fkey)}});
  function put(kind,label,list){if(list.length)issues.push({kind:kind,label:label,events:list.map(function(x){return x.e}),count:list.length})}
  if(el.req)put('req','必填缺失',rows.filter(function(x){return x.r.state==='missing'}));
  var dom=spDomainList(el.domain);
  if(dom.length&&(et==='枚举'||et==='编码')){
    put('domain','取值越界',rows.filter(function(x){
      if(x.r.state!=='valid')return false;
      return spValueItems(x.r.value).some(function(v){return dom.indexOf(v)<0});
    }));
  }
  if(et==='数值')put('type','类型不符',rows.filter(function(x){return x.r.state==='valid'&&!Number.isFinite(Number(x.r.value))}));
  else if(et==='日期')put('type','日期格式',rows.filter(function(x){return x.r.state==='valid'&&!spDate(x.r.value)}));
  else if(et==='布尔')put('type','布尔取值',rows.filter(function(x){return x.r.state==='valid'&&spBool(x.r.value)===null}));
  return issues;
}
function spElemIssueTotal(el){return spElemIssues(el).reduce(function(s,x){return s+x.count},0)}
/* 单值元数据校验：与 spElemIssues 同口径（必填 / 取值范围 / 类型），
   只是从「扫全部数据」改为「判断一个值」，供补采与导入类入口复用。 */
function spElemValidateValue(el,value){
  var fkey=spElemFieldKey(el);
  if(!el||!fkey)return {ok:false,msg:'该要素尚未配置有效的映射规则'};
  var et=spElemTypeOf(fkey);
  var raw=value===null||value===undefined?'':String(value).trim();
  if(!raw)return el.req?{ok:false,msg:'「'+el.name+'」为必填项，不能为空'}:{ok:true,msg:''};
  var vals=raw.split(/[、,，\/]/).map(function(s){return s.trim()}).filter(Boolean);
  var dom=spDomainList(el.domain);
  if(dom.length&&(et==='枚举'||et==='编码')){
    var bad=vals.filter(function(v){return dom.indexOf(v)<0});
    if(bad.length)return {ok:false,msg:'「'+el.name+'」取值不在允许范围：'+bad.join('、')+'（允许 '+dom.join('/')+'）'};
  }
  if(et==='数值'&&!Number.isFinite(Number(raw)))return {ok:false,msg:'「'+el.name+'」须为数值'};
  if(et==='日期'&&!spDate(raw))return {ok:false,msg:'「'+el.name+'」须为 YYYY-MM-DD 格式日期'};
  if(et==='布尔'&&spBool(raw)===null)return {ok:false,msg:'「'+el.name+'」须为是 / 否'};
  return {ok:true,msg:''};
}
/* 要素校验单元格与「校验」列已移除：数据校验结果属 DB-AZSC-0063
   （智能校验与补录建议日志），不放在要素元数据表上。
   校验命中仍可在「画像指标汇总」页查看。 */
window._spElemIssuesView=function(id){
  var el=_spElements.filter(function(x){return x.id===id})[0];if(!el)return;
  var fkey=spElemFieldKey(el);
  var issues=spElemIssues(el);
  var body='<div class="sp-kv-grid" style="grid-template-columns:repeat(2,1fr)">'+
    spKv('要素',el.id+' · '+el.name)+spKv('元数据',(spElemTypeOf(spElemFieldKey(el))||'未派生')+(el.req?' · 必填':' · 非必填'))+
    '</div>'+
    issues.map(function(it){
      return '<div style="margin-top:14px"><div style="font-weight:700;margin-bottom:8px">'+esc(it.label)+'（'+it.count+' 例）</div>'+
        '<div class="sp-table-wrap"><table class="data-table" style="min-width:620px"><thead><tr><th class="txt">姓名</th><th class="txt">医院</th><th class="txt">地区</th><th class="txt">当前值</th><th class="ops">操作</th></tr></thead><tbody>'+
        it.events.map(function(e){return '<tr><td class="txt">'+esc(e.patient)+'</td><td class="txt">'+esc(e.hospital)+'</td><td class="txt">'+esc(e.city)+'</td><td class="txt">'+esc(spProfileRead(e,fkey).text)+'</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="window._spGoPatient(\''+e.id+'\')">打开画像</button></td></tr>'}).join('')+
        '</tbody></table></div></div>';
    }).join('');
  spModal('要素校验 · '+id,body,'<button class="btn btn-ghost" data-sp-close>关闭</button>');
};
/* 映射规则（工作副本）：规则绑定画像要素，回答「这个要素从哪里、按什么口径取数」。
   要素本身只描述业务定义，不保存来源系统 / 系统字段；维度也不直接持有规则。 */
var _spMapRules=[];
var _spLegacyDimRules=[];
var _spLegacyElementRules=[];
function spElemById(id){return _spElements.filter(function(x){return x.id===id})[0]||null;}
function spElemRuleOf(elOrId){
  var id=typeof elOrId==='string'?elOrId:(elOrId&&elOrId.id);
  return id?_spMapRules.filter(function(r){return r.elementId===id})[0]||null:null;
}
/* 当前生效映射：规则启用且来源字段仍存在于字段注册表；停用、悬空均视为未取数 */
function spElemActiveRule(elOrId){
  var id=typeof elOrId==='string'?elOrId:(elOrId&&elOrId.id);
  var active=_spMapRules.filter(function(r){return r.elementId===id&&r.on&&r.fieldKey&&spProfileField(r.fieldKey)});
  return active.length===1?active[0]:null;
}
function spElemFieldKey(elOrId){
  var r=spElemActiveRule(elOrId);
  return r?r.fieldKey:null;
}
function spElemField(elOrId){var k=spElemFieldKey(elOrId);return k?spProfileField(k):null;}
function spElemRead(e,elOrId){
  var k=spElemFieldKey(elOrId);
  return k?spProfileRead(e,k):{value:null,text:'未配置映射',state:'missing',confidence:'低'};
}
function spElemByFieldKey(fkey){return _spElements.filter(function(el){return spElemFieldKey(el)===fkey})[0]||null;}
/* 规则的「来源」是给人看的字段名称（如「性别」），不是注册表里的英文取数键（如 sex） */
function spElemRuleSource(fkey){var f=fkey?spProfileField(fkey):null;return f?f.label||'':'';}
function spElemRuleNextId(){
  var n=1;
  _spMapRules.forEach(function(r){var m=/(\d+)$/.exec(r.id||'');if(m)n=Math.max(n,parseInt(m[1],10)+1)});
  return 'MR'+String(n).padStart(3,'0');
}
/* 默认映射按初始字段绑定生成；旧存档中的要素规则随后在 spMetaLoad 中覆盖。 */
(function(){
  var derived={
    diag_to_treat:'datediff($diagdate$, $tfirst$)'
  };
  SP_ELEMENT_BINDINGS.forEach(function(b){
    var f=spProfileField(b.fkey);if(!f)return;
    _spMapRules.push({id:'MR-'+b.elementId,elementId:b.elementId,kind:derived[f.key]?'derived':'registry',fieldKey:f.key,source:f.label||'',expr:derived[f.key]||'',legacyExpr:'',on:true});
  });
})();
var SP_RULE_TEMPLATES=['按行政区划聚合','拼接生成结论行','区间映射为分层','关键字匹配打标','计数聚合为占比','任一阳性即标记'];
/* NLP 结构化提取结果已迁至「画像解析复核」（sp-nlp，portrait-ingest.js），
   本文件不再维护第二份假数据。 */
/* 智能校验：实时按数据执行 */
function spCheckFields(keys){return tumorEvents.filter(function(e){return keys.some(function(k){var r=spProfileRead(e,k);return r.state==='missing'||r.state==='conflict'})})}
function spCheckResult(rows,ok){return {bad:rows,detail:rows.length?rows.map(function(e){return e.patient}).join('、'):ok}}
var SP_CHECKS=[
 {id:'R001',name:'分期期别缺失',run:function(){return spCheckResult(spCheckFields(['stage']),'分期期别完整')}},
 {id:'R002',name:'形态学 ICD-O-3 无法编码',run:function(){return spCheckResult(spCheckFields(['icdo3morph']),'形态学编码完整')}},
 {id:'R003',name:'原发部位 ICD-10 无法编码',run:function(){return spCheckResult(spCheckFields(['icd10']),'原发部位编码完整')}},
 {id:'R004',name:'诊断依据缺失',run:function(){return spCheckResult(spCheckFields(['diag_basis']),'诊断依据齐全')}},
 {id:'R006',name:'未见有效治疗执行记录',run:function(){return spCheckResult(spCheckFields(['tfirst']),'全部瘤例有有效治疗执行记录')}},
 {id:'R007',name:'首次治疗日期缺失',run:function(){return spCheckResult(spCheckFields(['tfirst']),'首次治疗日期可推算')}},
 {id:'R008',name:'确诊至首次治疗不可计算',run:function(){return spCheckResult(spCheckFields(['diag_to_treat']),'有效诊疗日期可计算间隔')}},
 {id:'R011',name:'末次随访超 90 天未更新',run:function(){var bad=tumorEvents.filter(function(e){var r=spProfileRead(e,'lastfu');return spFollowState(e)==='随访中'&&(r.state!=='valid'||(Date.parse(spCutoff())-Date.parse(r.value))/86400000>90)});return spCheckResult(bad,'当前随访中记录均在 90 天内更新')}},
 {id:'R012',name:'死亡日期 / 原因未填写',run:function(){return spCheckResult(spCheckFields(['deathdate','death']),'已确认死亡记录的日期与原因完整')}},
 {id:'R013',name:'观察时长无法推算',run:function(){return spCheckResult(spCheckFields(['survival']),'观察时长可推算')}}
];
var _spCheckTime='2026-09-11 08:30';
var SP_ELEM_CHECK={stage:'R001',icdo3morph:'R002',icd10:'R003',diag_basis:'R004',tfirst:'R007',diag_to_treat:'R008',lastfu:'R011',deathdate:'R012',death:'R012',survival:'R013'};
function spCheck(id){return SP_CHECKS.filter(function(c){return c.id===id})[0];}
/* 维度权重分配配置：各画像维度的权重值（合计 100） */
var _spWeights=[
  {dim:'患者基础',w:20},{dim:'肿瘤特征',w:30},{dim:'诊疗过程',w:30},{dim:'随访与结局',w:20}
];
/* 权重合计只统计启用维度：停用维度保留记录但不占额度，保证参与评分的权重始终凑满 100%。 */
function spWeightTotal(){return _spWeights.reduce(function(s,x){var d=spDimOf(x.dim);return s+((d&&d.on)?(Number(x.w)||0):0)},0);}
/* 评分警戒线：综合评分低于该分数即告警（只需一个分数，不再逐条规则配缺失率阈值） */
var SP_SCORE_ALERT_DEFAULT=80;
var _spScoreAlert={score:SP_SCORE_ALERT_DEFAULT};
/* 智能评分规则（可配置）：权重决定维度在综合分中的满分，评分项分值只在所属维度内归一。 */
var _spScoreRules=spScoreDefaultRules();
/* 画像更新频率：整体一个频率 + 执行时点（只存配置，不在此处执行定时任务） */
/* 画像刷新最低每日一次，不提供实时 */
var SP_UPDATE_FREQS=['每日','每周','每月'];
var SP_UPDATE_WEEKS=['周一','周二','周三','周四','周五','周六','周日'];
var _spUpdateFreq={freq:'每日',time:'02:00',weekday:'周一',day:1};
/* 频率说明：让人一眼看懂这个配置意味着多久刷新一次 */
function spUpdateFreqText(cfg){
  var c=cfg||_spUpdateFreq;
  if(c.freq==='每日')return '每日 '+c.time+' 刷新';
  if(c.freq==='每周')return '每周'+(c.weekday||'周一')+' '+c.time+' 刷新';
  if(c.freq==='每月')return '每月 '+(Number(c.day)||1)+' 日 '+c.time+' 刷新';
  return '未配置';
}
/* ---- 智能评分：默认评分项 + 判定 + 加权计算 ----
   维度权重 = 该维度折算到综合分（100 分制）的满分；评分项分值 = 维度内部的相对分值。
   单项判定：所选画像要素在该瘤例上全部为有效值或“不适用”才达标；任一缺失/冲突等不达标。 */
function spScoreDefaultRules(){
  var defs=[
    {id:'SR01',dim:'患者基础',name:'基础身份信息完整',keys:['sex','age','region','insurance'],base:10},
    {id:'SR02',dim:'患者基础',name:'就诊机构有有效记录',keys:['hospital'],base:5},
    {id:'SR03',dim:'患者基础',name:'筛查参与记录完整',keys:['screenorg','screentype','screendate'],base:10},
    {id:'SR04',dim:'患者基础',name:'筛查结果完整',keys:['screenresult'],base:5},
    {id:'SR05',dim:'肿瘤特征',name:'肿瘤部位与病理类型明确',keys:['site','path','icd10'],base:10},
    {id:'SR06',dim:'肿瘤特征',name:'形态学编码与分级完整',keys:['icdo3topo','icdo3morph','grade'],base:10},
    {id:'SR07',dim:'肿瘤特征',name:'分期信息完整',keys:['stage','tnm'],base:10},
    {id:'SR08',dim:'肿瘤特征',name:'确诊日期与诊断依据完整',keys:['diagdate','diag_basis'],base:10},
    {id:'SR09',dim:'诊疗过程',name:'六类治疗方式均有记录',keys:['mode0','mode1','mode2','mode3','mode4','mode5'],base:10},
    {id:'SR10',dim:'诊疗过程',name:'首次治疗日期有效',keys:['tfirst'],base:10},
    {id:'SR11',dim:'诊疗过程',name:'确诊至首治间隔可推算',keys:['diag_to_treat'],base:5},
    {id:'SR12',dim:'诊疗过程',name:'治疗机构去向有记录',keys:['referral'],base:5},
    {id:'SR13',dim:'诊疗过程',name:'MDT 开展情况有记录',keys:['mdt'],base:5},
    {id:'SR14',dim:'随访与结局',name:'生存状态有效',keys:['vital'],base:10},
    {id:'SR15',dim:'随访与结局',name:'随访状态与末次随访完整',keys:['followstate','lastfu'],base:10},
    {id:'SR16',dim:'随访与结局',name:'观察时长可推算',keys:['survival'],base:5},
    {id:'SR17',dim:'随访与结局',name:'死亡信息完整',keys:['deathdate','death','deathcausetype','deathtumorrel'],base:10}
  ];
  return defs.map(function(d){
    var els=[];
    d.keys.forEach(function(k){
      var el=_spElements.filter(function(e){return e.dim===d.dim&&spElemFieldKey(e)===k})[0];
      if(el&&els.indexOf(el.id)<0)els.push(el.id);
    });
    return {id:d.id,dim:d.dim,name:d.name,elements:els,base:d.base,on:true};
  });
}
/* 评分项始终参与计分：所属维度启用、分值>0，且引用的每个要素均启用、仍属该维度并有唯一有效映射。
   引用失效的评分项不计入分值合计（页面显示配置失效）；评分项不提供停用入口。 */
function spScoreRuleReady(r){
  if(!r)return false;
  var d=spDimOf(r.dim);if(!d||!d.on)return false;
  if(!(Number(r.base)>0))return false;
  var ids=Array.isArray(r.elements)?r.elements:[];
  if(!ids.length)return false;
  return ids.every(function(id){var el=spElemById(id);return !!(el&&el.on&&el.dim===r.dim&&spElemFieldKey(el));});
}
/* 单例判定：引用的评分要素全部为有效值或按口径不适用，才记达标。 */
function spScoreRuleMet(e,r){
  return (r.elements||[]).every(function(id){
    var rd=spElemRead(e,spElemById(id));return rd.state==='valid'||rd.state==='na';
  });
}
/* 实时计分：单项达标率 = 达标瘤例数 ÷ 瘤例数；维度得分率 = Σ(单项分值×单项达标率) ÷ 启用项分值合计；
   维度折算分 = 维度权重 ÷ 启用维度权重合计 × 维度得分率 × 100；综合评分 = Σ各维度折算分（先各自保留1位小数）。 */
function spPortraitScore(){
  var events=tumorEvents,sample=events.length,dims=spDimNames(true);
  var rawTotal=spWeightTotal(),total=rawTotal||100,score=0;
  var rows=dims.map(function(d){
    var rec=_spWeights.filter(function(x){return x.dim===d})[0];
    var w=rec?(Number(rec.w)||0):0;
    var all=_spScoreRules.filter(function(r){return r.dim===d});
    var ready=all.filter(spScoreRuleReady);
    var pointsTotal=0,pointsEarned=0;
    var rules=ready.map(function(r){
      var base=Number(r.base)||0,met=sample?events.filter(function(e){return spScoreRuleMet(e,r)}).length:0;
      var ratio=sample?met/sample:0;
      pointsTotal+=base;pointsEarned+=base*ratio;
      return {id:r.id,name:r.name,base:base,met:met,sample:sample,rate:ratio*100};
    });
    var rate=pointsTotal?pointsEarned/pointsTotal*100:0;
    var contribution=Math.round(w/total*rate*10)/10;
    score+=contribution;
    return {dim:d,weight:w,ruleCount:all.length,readyCount:ready.length,pointsTotal:pointsTotal,
      pointsEarned:Math.round(pointsEarned*10)/10,rate:rate,contribution:contribution,sample:sample,rules:rules};
  });
  score=Math.round(score*10)/10;
  var onModel=_spRiskModels.filter(function(m){return m.on})[0]||null;
  var risk=onModel?spRiskLevelOfScore(score,onModel):{level:'',model:null};
  return {score:score,rows:rows,totalWeight:rawTotal,
    readyCount:_spScoreRules.filter(spScoreRuleReady).length,
    pointsTotal:rows.reduce(function(s,r){return s+r.pointsTotal},0),
    alert:Number(_spScoreAlert.score)||0,belowAlert:score<(Number(_spScoreAlert.score)||0),
    riskLevel:risk.level||'',riskModel:risk.model||null};
}
/* 风险评估模型：与综合评分关联，按得分区间划分风险等级（不再按字段条件逐条判定） */
/* 风险等级固定为高危、中危、低危三档，不再支持改名、新增或删除。 */
var SP_RISK_LEVELS=['高危','中危','低危'];
/* 旧存档兼容：把历史自定义等级归一到固定三档，避免区间引用失效；无法识别的按高危处理。 */
function spRiskLevelCanon(v){
  if(SP_RISK_LEVELS.indexOf(v)>=0)return v;
  var s=String(v==null?'':v);
  if(/低|一般/.test(s))return '低危';
  if(/中/.test(s))return '中危';
  return '高危';
}
/* 旧版「字段规则 ⇒ 等级」模型留档：加载旧存档时转存，不再参与当前分级 */
var _spLegacyRiskModels=[];
var _spRiskModels=[
  {id:'RM-BASE',name:'画像完整度风险',desc:'按画像综合评分分级：分数越低风险越高',on:true,
    bands:[{min:0,max:59.9,level:'高危'},{min:60,max:79.9,level:'中危'},{min:80,max:100,level:'低危'}]}
];
/* 风险模型卡片同一时刻只允许一张处于编辑态：未点「编辑」时只看已保存值，保存或取消后清空并回到只读展示 */
var _spRiskEditingId=null;
/* 风险等级由综合评分区间决定：区间按 min≤分数≤max 判定，未命中返回最低风险（bands 末项） */
function spRiskLevelOfScore(score,model){
  var m=model||_spRiskModels.filter(function(x){return x.on})[0]||_spRiskModels[0];
  if(!m||!Array.isArray(m.bands)||!m.bands.length)return {level:'',model:null};
  var hit=m.bands.filter(function(b){return score>=b.min&&score<=b.max})[0];
  return {level:hit?hit.level:(m.bands[m.bands.length-1].level),model:m};
}
/* 风险分级按“分数区间”配置（综合评分保留 1 位小数）：每行直接填写 [起始分, 结束分]，同一分数只能属于一个等级。
   校验覆盖：数值/范围/0.1 分粒度 → 单行起止不倒挂 → 任意两行不得重复或重叠 → 0 起、100 止、相邻区间严格首尾相接（后段起始 = 前段结束 + 0.1）。 */
function spRiskRound1(v){return Math.round(v*10)/10;}
function spRiskFmt(v){return String(Math.round(Number(v)*10)/10);}
function spRiskOnGrid(v){return typeof v==='number'&&isFinite(v)&&Math.abs(v*10-Math.round(v*10))<1e-6;}
/* 读下拉当前选中项（仅风险等级下拉使用） */
function spRiskSelectedVal(sel){
  if(!sel)return '';
  var opts=Array.prototype.slice.call(sel.options||[]);
  /* 浏览器交互后 option.selected 才是当前选中项；selected 属性可能仍留在旧默认项上，仅在轻量 DOM 无属性态时回退 */
  var opt=opts.filter(function(o){return o.selected})[0]||opts.filter(function(o){return o.hasAttribute('selected')})[0]||opts[0];
  if(!opt)return '';
  var v=opt.getAttribute('value');
  return String((v!==null&&v!=='')?v:(opt.textContent||'')).trim();
}
/* 按行顺序推算每段最低分：首段从 0 起，后续段从上一段最高分 +0.1 起 */
function spRiskBandsDerive(bands){
  var prev=NaN,out=[];
  (bands||[]).forEach(function(b,i){
    var max=(b&&b.max!==null&&b.max!==undefined&&b.max!=='')?Number(b.max):NaN;
    var min=i===0?0:(spRiskOnGrid(prev)?spRiskRound1(prev+0.1):NaN);
    out.push({min:min,max:max,level:b?b.level:''});
    prev=max;
  });
  return out;
}
/* 分级区间校验：至少一段；最高分 0–100、最多 1 位小数、逐行严格递增；首段从 0 起、末段到 100；
   相邻两段必须首尾相接（后段最低分 = 前段最高分 + 0.1），不允许交叉、重叠或缺失。 */
function spRiskRangeText(b){return spRiskFmt(b.min)+'–'+spRiskFmt(b.max);}
function spRiskBandsCheck(bands){
  if(!Array.isArray(bands)||!bands.length)return {ok:false,msg:'至少配置一个分数区间',index:-1,other:-1};
  var i,j,n=bands.length;
  /* ① 数值校验：每个起止分必须是非空数字、在 0–100、最多 1 位小数，单行区间不得倒挂 */
  for(i=0;i<n;i++){
    var b=bands[i]||{},row=i+1;
    if(typeof b.min!=='number'||!isFinite(b.min))return {ok:false,msg:'数值校验不通过：第 '+row+' 行分数区间的起始分不能为空，须填写数字',index:i,other:-1};
    if(typeof b.max!=='number'||!isFinite(b.max))return {ok:false,msg:'数值校验不通过：第 '+row+' 行分数区间的结束分不能为空，须填写数字',index:i,other:-1};
    if(!spRiskOnGrid(b.min))return {ok:false,msg:'数值校验不通过：第 '+row+' 行分数区间的起始分最多保留 1 位小数',index:i,other:-1};
    if(!spRiskOnGrid(b.max))return {ok:false,msg:'数值校验不通过：第 '+row+' 行分数区间的结束分最多保留 1 位小数',index:i,other:-1};
    if(b.min<0||b.min>100)return {ok:false,msg:'数值校验不通过：第 '+row+' 行分数区间的起始分须在 0–100 之间',index:i,other:-1};
    if(b.max<0||b.max>100)return {ok:false,msg:'数值校验不通过：第 '+row+' 行分数区间的结束分须在 0–100 之间',index:i,other:-1};
    if(b.min>b.max)return {ok:false,msg:'数值校验不通过：第 '+row+' 行起始分 '+spRiskFmt(b.min)+' 高于结束分 '+spRiskFmt(b.max)+'，区间不成立',index:i,other:-1};
    if(SP_RISK_LEVELS.indexOf(b.level)<0)return {ok:false,msg:'第 '+row+' 行等级「'+b.level+'」不在可选等级内',index:i,other:-1};
  }
  /* ② 交叉值校验：任意两行都不允许包含相同分数（重复区间、包含、部分重叠都拦截） */
  for(i=0;i<n;i++){
    for(j=i+1;j<n;j++){
      var a=bands[i],c=bands[j];
      if(c.min<=a.max+1e-9&&a.min<=c.max+1e-9){
        var lo=Math.max(a.min,c.min),hi=Math.min(a.max,c.max);
        var where=lo===hi?spRiskFmt(lo)+' 分':spRiskFmt(lo)+'–'+spRiskFmt(hi)+' 分';
        if(a.min===c.min&&a.max===c.max){
          return {ok:false,msg:'交叉值校验不通过：第 '+(i+1)+' 行区间 '+spRiskRangeText(a)+' 与第 '+(j+1)+' 行区间 '+spRiskRangeText(c)+' 完全相同，该区间已被占用，不能重复选择',index:j,other:i};
        }
        if(c.min>=a.min&&c.max<=a.max){
          return {ok:false,msg:'交叉值校验不通过：第 '+(j+1)+' 行区间 '+spRiskRangeText(c)+' 已被第 '+(i+1)+' 行区间 '+spRiskRangeText(a)+' 占用（重复分数 '+where+'），同一分数不能属于两个风险等级',index:j,other:i};
        }
        return {ok:false,msg:'交叉值校验不通过：第 '+(i+1)+' 行区间 '+spRiskRangeText(a)+' 与第 '+(j+1)+' 行区间 '+spRiskRangeText(c)+' 重叠（重复分数 '+where+'），已选分数其他区间不能再选',index:j,other:i};
      }
    }
  }
  /* ③ 连续性校验：从 0 开始、到 100 结束，中间不允许缺任何一个 0.1 分档 */
  if(bands[0].min!==0)return {ok:false,msg:'连续性校验不通过：第 1 行分数区间从 '+spRiskFmt(bands[0].min)+' 分开始，0 分以下缺风险等级，起始分必须为 0',index:0,other:-1};
  var last=bands[n-1];
  if(last.max!==100)return {ok:false,msg:'连续性校验不通过：最后一行分数区间到 '+spRiskFmt(last.max)+' 分结束，'+spRiskFmt(last.max+0.1)+' 分以上缺少风险等级，结束分必须为 100',index:n-1,other:-1};
  for(i=1;i<n;i++){
    var prev=bands[i-1],curr=bands[i],expect=spRiskRound1(prev.max+0.1);
    if(curr.min!==expect){
      if(curr.min>expect){
        var missH=spRiskRound1(curr.min-0.1),missText=expect===missH?spRiskFmt(expect)+' 分':spRiskFmt(expect)+'–'+spRiskFmt(missH)+' 分';
        return {ok:false,msg:'连续性校验不通过：第 '+i+' 行区间 '+spRiskRangeText(prev)+'，第 '+(i+1)+' 行区间 '+spRiskRangeText(curr)+'，中间缺少 '+missText+'，分数区间必须首尾相接',index:i,other:i-1};
      }
      return {ok:false,msg:'连续性校验不通过：第 '+(i+1)+' 行起始分 '+spRiskFmt(curr.min)+' 未接续第 '+i+' 行结束分 '+spRiskFmt(prev.max)+'（应从前一行结束分 +0.1 分开始）',index:i,other:i-1};
    }
  }
  return {ok:true,msg:'',index:-1,other:-1};
}
function spRiskDefaultBands(){
  return [{min:0,max:59.9,level:'高危'},{min:60,max:79.9,level:'中危'},{min:80,max:100,level:'低危'}];
}
/* 风险等级徽章配色：高危/极高危红、中危橙、低危绿 */
function spRiskLevelBadge(level){
  if(/极高危/.test(level))return badge(level,'badge-danger');
  if(/高危/.test(level))return badge(level,'badge-danger');
  if(/中危/.test(level))return badge(level,'badge-warning');
  return badge(level,'badge-success');
}

/* 映射完整性检查：启用要素必须有唯一、有效且字段已注册的映射。
   原属「标准化建模」页签，页签移除后保留为通用校验，供配置页提示缺失映射。 */
function spMapIssues(){
  var missing=_spElements.filter(function(el){return el.on&&!spElemActiveRule(el)});
  var orphan=_spMapRules.filter(function(r){return !spElemById(r.elementId)});
  var dup=_spMapRules.filter(function(r,i){return _spMapRules.some(function(x,j){return j!==i&&x.elementId===r.elementId})});
  return {missing:missing,orphan:orphan,dup:dup,ok:!missing.length&&!orphan.length&&!dup.length};
}
function spMapBlocked(){
  var r=spMapIssues();
  return r.ok?[]:[{key:'linked',name:'启用要素均有唯一、有效的映射规则',level:'block',ok:false,
    detail:r.missing.length?'未配置有效映射：'+r.missing.map(function(el){return el.id+' '+el.name}).join('、')
      :r.orphan.length?'规则引用了不存在的要素':'同一要素存在多条规则，请保留一条'}];
}


function renderConfig(){
  /* 页签条只放页签切换；「时限与升级设置」是动作入口，挂在「事中核验规则库」面板头部按钮组里，
     不再混在页签条末尾。偏差事件的处理时限与超时升级同样从这里配。 */
  var h='<div class="sp-domain-tabs">'+SP_CFG_TABS.map(function(t){
    return '<button class="sp-domain-tab'+(_spCfgTab===t.key?' active':'')+'" onclick="window._spCfgTabSwitch(\''+t.key+'\')">'+t.label+'</button>';
  }).join('')+'</div><div id="spCfgBody">'+spCfgPanel()+'</div>';
  return h;
}
function spCfgPanel(){
  function spSel(id,cur,opts,placeholder,fn){
    return '<select id="'+id+'" onchange="'+fn+'"><option value="">'+esc(placeholder)+'</option>'+opts.map(function(o){return '<option'+(cur===o?' selected':'')+'>'+esc(o)+'</option>'}).join('')+'</select>';
  }
  /* ---- 页签一：维度定义（最高层级，要素按名称归属维度） ---- */
  if(_spCfgTab==='dim'){
    var sortedDims=spDimSorted();
    var dimRows=sortedDims.map(function(d){
      var n=spDimFieldCount(d.name),w=spDimWeight(d.name);
      return '<tr><td style="font-family:var(--font-num);font-weight:700">'+esc(d.code)+'</td>'+
        '<td style="font-weight:600">'+esc(d.name)+'</td>'+
        '<td class="txt" style="white-space:normal;color:var(--color-text-muted)">'+esc(d.desc||'—')+'</td>'+
        '<td style="font-family:var(--font-num)">'+n+' 个</td>'+
        '<td style="font-family:var(--font-num)">'+w+'%</td>'+
        '<td>'+(d.on?badge('已启用','badge-success'):badge('已停用','badge-gray'))+'</td>'+
        '<td style="white-space:nowrap">'+
          '<button class="btn btn-ghost btn-xs" onclick="window._spDimEdit(\''+esc(d.code)+'\')">编辑</button> '+
          '<button class="btn btn-ghost btn-xs" onclick="window._spDimToggle(\''+esc(d.code)+'\')">'+(d.on?'停用':'启用')+'</button> '+
          '<button class="btn btn-ghost btn-xs" onclick="window._spDimDel(\''+esc(d.code)+'\')">删除</button>'+
        '</td></tr>';
    }).join('');
    if(!dimRows)dimRows='<tr><td colspan="7" style="text-align:center;color:var(--color-text-muted);padding:24px 0">尚未定义维度</td></tr>';
    var dimTotal=sortedDims.length;
    return '<div class="panel">'+
        '<div class="panel-header"><span>画像维度定义<span class="spr-count">'+dimTotal+' 个维度</span></span><button class="btn btn-primary btn-sm" style="margin-left:auto" onclick="window._spDimAdd()">新增维度</button></div>'+
        '<div class="panel-body">'+
          '<div class="sp-table-wrap"><table class="data-table" style="min-width:910px"><thead><tr><th style="width:130px">维度编码</th><th style="width:150px">维度名称</th><th class="txt">维度说明</th><th style="width:100px">画像要素数</th><th style="width:80px">权重</th><th style="width:80px">状态</th><th style="width:160px">操作</th></tr></thead><tbody>'+dimRows+'</tbody></table></div>'+
        '</div></div>';
  }
  /* ---- 页签二：画像要素与映射规则（同一条目维护业务元数据与取数口径） ---- */
  if(_spCfgTab==='elem'){
    var ruleCount=0;
    var els=_spElements.slice();
    var elRows=els.map(function(el){
      var dim=spDimOf(el.dim);
      var r=spElemRuleOf(el);
      if(r)ruleCount++;
      var rowOn=!!(el.on&&(!r||r.on));
      var dimCell=dim?(esc(dim.name)+(dim.on?'':' <small style="color:var(--color-caution-fg)">已停用</small>')):'<span style="color:var(--color-danger-fg)">'+esc(el.dim||'未绑定')+' · 维度不存在</span>';
      var rawKey=r&&spProfileField(r.fieldKey)?r.fieldKey:'';
      var typeText=spElemTypeOf(rawKey)||'—';
      var fieldCell;
      if(!r)fieldCell='<span style="color:var(--color-text-muted)">未配置映射</span>';
      else if(!rawKey)fieldCell='<span style="color:var(--color-danger-fg)">字段未注册：'+esc(r.fieldKey||'未配置')+'</span>';
      else{var pf=spProfileField(rawKey);fieldCell='<span style="font-weight:600">'+esc(pf.label)+'</span><small style="display:block;font-family:var(--font-num);color:var(--color-text-muted)">'+esc(pf.key)+'</small>';}
      var stateCell=rowOn?badge('启用','badge-success'):badge('停用','badge-gray');
      return '<tr><td><span style="font-family:var(--font-num);font-weight:600">'+esc(el.id)+'</span>'+(r?'<small style="display:block;font-family:var(--font-num);color:var(--color-text-muted)">'+esc(r.id)+'</small>':'')+'</td><td>'+dimCell+'</td><td style="font-weight:600">'+esc(el.name)+'</td>'+
        '<td>'+esc(typeText)+'</td>'+
        '<td>'+fieldCell+'</td>'+
        '<td>'+stateCell+'</td>'+
        '<td style="white-space:nowrap">'+
          '<button class="btn btn-ghost btn-xs" onclick="window._spElemEdit(\''+esc(el.id)+'\')">编辑</button> '+
          '<button class="btn btn-ghost btn-xs" onclick="window._spElemToggle(\''+esc(el.id)+'\')">'+(rowOn?'停用':'启用')+'</button>'+
        '</td></tr>';
    }).join('');
    if(!elRows)elRows='<tr><td colspan="7" style="text-align:center;color:var(--color-text-muted);padding:24px 0">暂无画像要素</td></tr>';
    return '<div class="panel">'+
        '<div class="panel-header"><span>画像要素与映射规则<span class="spr-count">'+els.length+' 个要素 · '+ruleCount+' 条映射</span></span><button class="btn btn-primary btn-sm" style="margin-left:auto" onclick="window._spElemAdd()">新增要素</button></div>'+
        '<div class="panel-body">'+
          '<div class="sp-table-wrap sp-elem-merge-wrap"><table class="data-table" style="min-width:880px"><thead><tr><th style="width:112px">要素 / 规则编号</th><th style="width:104px">所属维度</th><th style="width:180px">要素名称</th><th style="width:78px">字段类型</th><th style="width:150px">系统字段</th><th style="width:80px">状态</th><th style="width:150px">操作</th></tr></thead><tbody>'+elRows+'</tbody></table></div>'+
        '</div>'+
      '</div>';
  }

  /* ---- 页签四：阈值·评分·风险配置（智能评分规则、评分警戒与风险分级、画像更新频率） ---- */
  if(_spCfgTab==='qc'){
    /* 一、智能评分规则：配置评分项（维度内分值） + 按加权达标率实时计算综合分 */
    /* 评分项配置直接编辑；不在配置页展示试算摘要与维度得分明细 */
    var scoreView=spPortraitScore();
    var ruleRows=_spScoreRules.map(function(r){
      var ready=spScoreRuleReady(r);
      var targetIds=r.elements||[];
      var targetCount=targetIds.length;
      var eachScore=targetCount?(Number(r.base)||0)/targetCount:null;
      var status=ready?badge('已启用','badge-success'):badge('配置失效','badge-danger');
      return '<tr><td style="font-family:var(--font-num)">'+esc(r.id)+'</td>'+
        '<td style="font-weight:600">'+esc(r.name||'—')+'</td>'+
        '<td>'+esc(r.dim||'—')+'</td>'+
        '<td style="font-family:var(--font-num);font-weight:700">'+(Number(r.base)>0?Number(r.base):'—')+' 分</td>'+
        '<td class="sp-score-each" style="font-family:var(--font-num);font-weight:700" title="分值 ÷ 达标判定项数">'+(eachScore===null?'—':eachScore.toFixed(2)+' 分')+'</td>'+
        '<td>'+status+'</td>'+
        '</tr>';
    }).join('');
    if(!ruleRows)ruleRows='<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:24px 0">尚未配置评分项</td></tr>';
    var riskOn=_spRiskModels.filter(function(m){return m.on}).length;
    /* 风险模型以卡片形式展示：默认只读，点卡片上的「编辑」才进入编辑态，不提供新增、删除或启停入口 */
    var riskCards=_spRiskModels.map(function(m,i){return spRiskCardHtml(m,i)}).join('');
    if(!riskCards)riskCards='<div style="text-align:center;color:var(--color-text-muted);padding:16px 0">暂无风险评估模型</div>';
    return '<div class="sp-cfg-stack">'+
      '<div class="panel"><div class="panel-header"><span>① 智能评分规则<span class="spr-count">可计分 '+scoreView.readyCount+' 项 · 启用项分值合计 '+scoreView.pointsTotal+' 分 · 维度权重合计 '+scoreView.totalWeight+'%</span></span></div>'+
        '<div class="panel-body">'+
          '<div class="sp-table-wrap"><table class="data-table" style="min-width:760px"><thead><tr><th style="width:64px">编号</th><th style="width:170px">评分项</th><th style="width:88px">所属维度</th><th style="width:64px">分值</th><th style="width:96px" title="分值 ÷ 达标判定项数，保留两位小数">每项分值</th><th style="width:80px">状态</th></tr></thead><tbody>'+ruleRows+'</tbody></table></div>'+
        '</div></div>'+
      '<div class="panel"><div class="panel-header"><span>② 风险分级<span class="spr-count">风险模型 '+_spRiskModels.length+' 个（启用 '+riskOn+' 个）</span></span></div>'+
        '<div class="panel-body">'+
          riskCards+
        '</div></div>'+
      '<div class="panel"><div class="panel-header"><span>③ 画像更新频率<span class="spr-count">'+esc(spUpdateFreqText())+'</span></span></div>'+
        '<div class="panel-body">'+
          '<div class="sp-cfg-summary"><span>刷新方式<b>'+esc(_spUpdateFreq.freq)+'</b></span><span>执行时点<b>'+esc(_spUpdateFreq.freq==='每周'?( _spUpdateFreq.weekday||'周一')+' '+_spUpdateFreq.time:(_spUpdateFreq.freq==='每月'?(Number(_spUpdateFreq.day)||1)+' 日 '+_spUpdateFreq.time:_spUpdateFreq.time))+'</b></span><span>当前口径<b>'+esc(spUpdateFreqText())+'</b></span></div>'+
          '<div class="sp-form-grid">'+
            '<div class="sp-form-row"><label>刷新频率</label><select id="spf_upfreq" onchange="window._spUpdateFreqChange(this.value)">'+
              SP_UPDATE_FREQS.map(function(f){return '<option value="'+esc(f)+'"'+(f===_spUpdateFreq.freq?' selected':'')+'>'+esc(f)+'</option>'}).join('')+'</select></div>'+
            '<div class="sp-form-row" id="spf_upweek_row"'+( _spUpdateFreq.freq==='每周'?'':' style="display:none"')+'><label>执行日（每周）</label><select id="spf_upweek">'+
              SP_UPDATE_WEEKS.map(function(w){return '<option value="'+esc(w)+'"'+(w===_spUpdateFreq.weekday?' selected':'')+'>'+esc(w)+'</option>'}).join('')+'</select></div>'+
            '<div class="sp-form-row" id="spf_upday_row"'+(_spUpdateFreq.freq==='每月'?'':' style="display:none"')+'><label>执行日（每月）</label><input id="spf_upday" type="number" min="1" max="28" step="1" value="'+(Number(_spUpdateFreq.day)||1)+'"></div>'+
            '<div class="sp-form-row" id="spf_uptime_row"><label>执行时点</label><input id="spf_uptime" type="time" value="'+esc(_spUpdateFreq.time||'02:00')+'"></div>'+
          '</div>'+
          '<div class="sp-cfg-actions"><button class="btn btn-primary" onclick="window._spUpdateFreqSave()">保存更新频率</button></div>'+
        '</div></div>'+
      '</div>';
  }

  /* ---- 页签五：数据源配置（接口参数 / 字段映射 / 频率控制 / 异常处理 / 保障支持） ---- */
  if(_spCfgTab==='ds'){
    var sysNames=spDsSystemNames();
    var sysRows=sysNames.map(function(s){
      var v=_spDsCfg.systems[s];
      return '<tr><td style="font-weight:700">'+esc(s)+'</td>'+
        '<td><input id="spds_url_'+s+'" placeholder="如：http://host:port/api/'+s.toLowerCase()+'/patient" value="'+esc(v.url)+'" style="width:260px"></td>'+
        '<td><select id="spds_method_'+s+'">'+['GET','POST'].map(function(m){return '<option value="'+m+'"'+(v.method===m?' selected':'')+'>'+m+'</option>'}).join('')+'</select></td>'+
        '<td><input id="spds_to_'+s+'" type="number" min="1" max="600" step="1" value="'+v.timeout+'" style="width:70px"></td>'+
        '<td><input id="spds_token_'+s+'" placeholder="访问令牌 / 密钥" value="'+esc(v.token)+'" style="width:150px"></td>'+
        '<td>'+(v.on?badge('已启用','badge-success'):badge('未启用','badge-gray'))+'</td>'+
        '<td><button class="btn btn-ghost btn-xs" onclick="window._spDsSystemDel(\''+s+'\')">删除</button></td></tr>';
    }).join('');
    if(_spDsNewOpen){
      sysRows+='<tr id="spds_new_row"><td><input id="spds_name_new" placeholder="如 LIS" aria-label="系统名称" maxlength="24" style="width:80px"></td>'+
        '<td><input id="spds_url_new" placeholder="如：http://host:port/api/lis/patient" style="width:260px"></td>'+
        '<td><select id="spds_method_new"><option value="GET" selected>GET</option><option value="POST">POST</option></select></td>'+
        '<td><input id="spds_to_new" type="number" min="1" max="600" step="1" value="30" style="width:70px"></td>'+
        '<td><input id="spds_token_new" placeholder="访问令牌 / 密钥" style="width:150px"></td>'+
        '<td>'+badge('未启用','badge-gray')+'</td>'+
        '<td><button class="btn btn-ghost btn-xs" onclick="window._spDsSystemCancelNew()">取消</button></td></tr>';
    }
    if(!sysRows)sysRows='<tr><td colspan="7" style="text-align:center;color:var(--color-text-muted);padding:18px 0">尚未配置数据源接口</td></tr>';
    var mapRows=_spDsCfg.mappings.map(function(m,i){
      var sysOpts=sysNames.map(function(s){return '<option value="'+s+'"'+(m.source===s?' selected':'')+'>'+esc(s)+'</option>'}).join('');
      return '<tr><td><select id="spdm_src_'+i+'">'+sysOpts+'</select></td>'+
        '<td><input id="spdm_sf_'+i+'" value="'+esc(m.srcField)+'" placeholder="外部字段名"></td>'+
        '<td><input id="spdm_df_'+i+'" value="'+esc(m.dstField)+'" placeholder="画像字段名"></td>'+
        '<td><button class="btn btn-ghost btn-xs" onclick="window._spDsMapDel('+i+')">删除</button></td></tr>';
    }).join('');
    if(!mapRows)mapRows='<tr><td colspan="4" style="text-align:center;color:var(--color-text-muted);padding:18px 0">尚未配置字段映射</td></tr>';
    var sysOn=sysNames.filter(function(s){return _spDsCfg.systems[s].on}).length;
    var sysSummary=(sysNames.length?esc(sysNames.join(' / ')):'无')+' · 启用 '+sysOn+' 个';
    return '<div class="sp-cfg-stack">'+
      '<div class="panel"><div class="panel-header"><span>① 接口参数配置<span class="spr-count">'+sysSummary+'</span></span>'+
        '<span style="margin-left:auto;display:flex;gap:8px"><button class="btn btn-ghost btn-sm" onclick="window._spDsSystemAdd()">'+(_spDsNewOpen?'收起新增':'新增系统')+'</button>'+
        '<button class="btn btn-primary btn-sm" onclick="window._spDsSystemsSave()">保存接口参数</button></span></div>'+
        '<div class="panel-body">'+
          '<div class="sp-table-wrap"><table class="data-table" style="min-width:900px"><thead><tr><th style="width:90px">系统</th><th>接口地址</th><th style="width:80px">方法</th><th style="width:80px">超时(秒)</th><th style="width:170px">访问凭证</th><th style="width:80px">状态</th><th style="width:80px">操作</th></tr></thead><tbody>'+sysRows+'</tbody></table></div>'+
        '</div></div>'+
      '<div class="panel"><div class="panel-header"><span>② 动态数据源字段映射<span class="spr-count">'+_spDsCfg.mappings.length+' 条</span></span>'+
        '<span style="margin-left:auto;display:flex;gap:8px"><button class="btn btn-primary btn-sm" onclick="window._spDsMapSave()">保存映射</button>'+
        '<button class="btn btn-ghost btn-sm" onclick="window._spDsMapAdd()">新增映射</button></span></div>'+
        '<div class="panel-body">'+
          '<div class="sp-table-wrap"><table class="data-table" style="min-width:640px"><thead><tr><th style="width:90px">来源系统</th><th>外部字段</th><th>画像字段</th><th style="width:70px">操作</th></tr></thead><tbody>'+mapRows+'</tbody></table></div>'+
        '</div></div>'+
      '<div class="panel"><div class="panel-header"><span>③ 频率控制<span class="spr-count">'+esc(_spDsCfg.freq.mode)+'</span></span>'+
        '<button class="btn btn-primary btn-sm" style="margin-left:auto" onclick="window._spDsFreqSave()">保存频率</button></div>'+
        '<div class="panel-body"><div class="sp-form-grid">'+
          '<div class="sp-form-row"><label>采集频率模式</label><select id="spds_freq_mode">'+SP_DS_FREQ_MODES.map(function(f){return '<option'+(_spDsCfg.freq.mode===f?' selected':'')+'>'+esc(f)+'</option>'}).join('')+'</select></div>'+
          '<div class="sp-form-row"><label>最小间隔（小时，不少于 24）</label><input id="spds_freq_iv" type="number" min="'+SP_DS_FREQ_MIN_HOURS+'" max="'+SP_DS_FREQ_MAX_HOURS+'" step="1" value="'+_spDsCfg.freq.interval+'"></div>'+
        '</div>'+
        '</div></div>'+
      '<div class="panel"><div class="panel-header"><span>④ 异常处理策略<span class="spr-count">'+esc(_spDsCfg.err.strategy)+'</span></span>'+
        '<button class="btn btn-primary btn-sm" style="margin-left:auto" onclick="window._spDsErrSave()">保存策略</button></div>'+
        '<div class="panel-body"><div class="sp-form-grid">'+
          '<div class="sp-form-row"><label>处理策略</label><select id="spds_err_mode">'+SP_DS_ERR_MODES.map(function(e){return '<option'+(_spDsCfg.err.strategy===e?' selected':'')+'>'+esc(e)+'</option>'}).join('')+'</select></div>'+
          '<div class="sp-form-row"><label>重试次数</label><input id="spds_err_retry" type="number" min="0" max="10" step="1" value="'+_spDsCfg.err.retry+'"></div>'+
        '</div>'+
        '</div></div>'+
      '<div class="panel"><div class="panel-header"><span>⑤ 同步历史记录<span class="spr-count">共 '+_spDsCfg.syncHistory.length+' 条</span></span></div>'+
        '<div class="panel-body">'+spDsSyncHistoryHtml()+'</div></div>'+
      '</div>';
  }
  /* ---- 页签：事中核验规则库（工具栏 + 规则表 + 行操作弹窗） ---- */
  if(_spCfgTab==='check'){
    var vf=_spVerifyFilter;
    var filtered=_spVerifyRules.filter(function(r){
      if(vf.type&&r.type!==vf.type)return false;
      if(vf.level&&r.level!==vf.level)return false;
      if(vf.status&&(vf.status==='启用')!==!!r.on)return false;
      var q=String(vf.q||'').toLowerCase();
      if(q&&(r.id+' '+r.name+' '+r.scene+' '+r.message+' '+r.srcId+' '+spVerifyConditionText(r)+' '+spVerifyObjectText(r)).toLowerCase().indexOf(q)<0)return false;
      return true;
    });
    var enabledN=_spVerifyRules.filter(function(r){return r.on}).length;
    var blockN=_spVerifyRules.filter(function(r){return r.on&&r.block&&r.level==='严重'}).length;
    /* 命中记录数：用启用规则在当前瘤例集上扫一轮，统计触发每条规则的记录条数 */
    var verifyHitN={};
    spVerifyRun(_spVerifyRules,tumorEvents).forEach(function(h){verifyHitN[h.ruleId]=(verifyHitN[h.ruleId]||0)+1});
    var ruleRows=filtered.map(function(r){
      var lv=r.level==='严重'?'badge-danger':r.level==='警告'?'badge-warning':'badge-info';
      var isRange=r.type==='range',isExpr=r.type==='expr';
      var typeLabel=isRange?'数值范围':(isExpr?'自定义表达式':'逻辑校验');
      var typeCls=isRange?'badge-info':(isExpr?'badge-warning':'badge-accent');
      /* 来源标记：srcId 是「质控规则与模板优化配置」里的规则编号（RULE-01…），
         有它说明这条是从优化模板弹窗一键配置进来的，没有就是手工新增 */
      var hit=verifyHitN[r.id]||0;
      var hitHtml=r.on
        ? '<b title="当前瘤例扫描：'+hit+' 条记录触发该规则" style="font-family:var(--font-num);color:'+(hit?'var(--color-text)':'var(--color-text-muted)')+'">'+hit+'</b><small style="display:block;color:var(--color-text-muted);font-size:11px">条记录</small>'
        : '<span class="sp-field-missing" title="规则已停用，不参与命中扫描">—</span>';
      var srcHtml=r.srcId
        ? '<span title="来自「质控规则与模板优化配置」：'+esc(r.srcId)+'">'+badge('优化模板','badge-info')+
          '<small style="display:block;color:var(--color-text-muted);font-size:11px;margin-top:2px">'+esc(r.srcId)+'</small></span>'
        : '<span style="color:var(--color-text-muted)">手工新增</span>';
      return '<tr><td class="code">'+esc(r.id)+'</td>'+
        '<td class="txt" style="white-space:normal;word-break:break-word">'+esc(r.name)+'</td>'+
        '<td>'+badge(r.scene||'事中','badge-gray')+'</td>'+
        '<td class="txt" style="white-space:normal;word-break:break-word">'+esc(spVerifyObjectText(r))+'</td>'+
        '<td>'+badge(typeLabel,typeCls)+'</td>'+
        '<td class="txt"><code style="font-family:var(--font-num);font-size:12px;white-space:normal;word-break:break-word">'+esc(spVerifyConditionText(r))+'</code></td>'+
        '<td>'+hitHtml+'</td>'+
        '<td>'+srcHtml+'</td>'+
        '<td>'+badge(r.level,lv)+'</td>'+
        '<td>'+(r.block&&r.level==='严重'?badge('拦截','badge-danger'):'<span class="sp-field-missing">—</span>')+'</td>'+
        '<td>'+(r.on?badge('启用','badge-success'):badge('停用','badge-gray'))+'</td>'+
        '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="window._spVerifyEdit(\''+esc(r.id)+'\')">编辑</button>'+
          '<button class="btn btn-ghost btn-xs" onclick="window._spVerifyToggle(\''+esc(r.id)+'\')">'+(r.on?'停用':'启用')+'</button></td></tr>';
    }).join('');
    if(!ruleRows)ruleRows='<tr><td colspan="12"><div class="sp-chart-empty">'+(vf.type||vf.level||vf.status||vf.q?'无匹配规则，请调整筛选条件':'尚未配置质控规则')+'</div></td></tr>';
    var bar='<div class="sp-filter-bar">'+
      '<div class="form-group"><label>类型</label><select id="spvf_type" onchange="window._spVerifyFilterSet()"><option value="">全部</option>'+SP_VERIFY_TYPES.map(function(x){return '<option value="'+esc(x.v)+'"'+(vf.type===x.v?' selected':'')+'>'+esc(x.label)+'</option>'}).join('')+'</select></div>'+
      '<div class="form-group"><label>告警级别</label><select id="spvf_level" onchange="window._spVerifyFilterSet()"><option value="">全部</option>'+SP_VERIFY_LEVELS.map(function(x){return '<option value="'+esc(x.v)+'"'+(vf.level===x.v?' selected':'')+'>'+esc(x.v)+'</option>'}).join('')+'</select></div>'+
      '<div class="form-group"><label>状态</label><select id="spvf_status" onchange="window._spVerifyFilterSet()"><option value="">全部</option>'+['启用','停用'].map(function(x){return '<option value="'+x+'"'+(vf.status===x?' selected':'')+'>'+x+'</option>'}).join('')+'</select></div>'+
      '<div class="form-group wide"><label>关键字</label><input id="spvf_q" value="'+esc(vf.q)+'" placeholder="规则编号 / 名称 / 场景 / 条件 / 修改建议" onchange="window._spVerifyFilterSet()"></div>'+
      '<div class="sp-filter-actions"><button class="btn btn-ghost" onclick="window._spVerifyFilterReset()">重置</button></div>'+
    '</div>';
    /* 报告入口：规则与模板的优化配置要和规则清单同屏，故挂在规则库面板头部；
       报告本体在 qc-center-archive.js（读 QCC.db.rules 的版本链），动作名不变。 */
    var optBtn=(window.QCC&&QCC.actions&&typeof QCC.actions.arcReportOptimize==='function')
      ?'<button class="btn btn-ghost btn-sm" data-qcc="arcReportOptimize">质控规则与模板优化配置</button>':'';
    var table='<div class="panel"><div class="panel-header"><span>质控规则<span class="spr-count">共 '+filtered.length+' 条 · 启用 '+enabledN+' 条 · 自动拦截 '+blockN+' 条</span></span>'+
        '<div style="margin-left:auto;display:flex;gap:8px">'+
          '<button class="btn btn-ghost btn-sm" data-qcc="evSlaCfg">时限与升级设置</button>'+
          optBtn+
          '<button class="btn btn-outline btn-sm" onclick="window._spVerifyTrial()">试运行</button>'+
          '<button class="btn btn-primary btn-sm" onclick="window._spVerifyAdd()">新增规则</button>'+
        '</div></div>'+
      '<div class="panel-body">'+bar+
        '<div class="sp-table-wrap"><table class="data-table" style="min-width:1040px;table-layout:fixed"><thead><tr>'+
          '<th style="width:76px">规则编号</th><th style="width:162px">规则名称</th><th style="width:66px">使用场景</th><th style="width:104px">校验字段</th>'+
          '<th style="width:100px">类型</th><th class="txt">条件</th>'+
          '<th style="width:78px">命中记录</th>'+
          '<th style="width:84px">来源</th>'+
          '<th style="width:54px">级别</th><th style="width:62px">自动拦截</th><th style="width:52px">状态</th><th style="width:96px">操作</th>'+
        '</tr></thead><tbody>'+ruleRows+'</tbody></table></div>'+
      '</div></div>';
    return table;
  }
  /* ---- 页签：NLP 记录（原始素材 + 结构化结果查询 / 导出 CSV） ---- */
  if(_spCfgTab==='nlp'){
    var nf=_spNlpFilter;
    var nlpFiltered=spNlpFilteredRecords();
    var nlpRows=nlpFiltered.map(function(r){
      var rawBrief=esc(r.raw.length>42?r.raw.slice(0,42)+'…':r.raw);
      var fields=(r.fields||[]);
      var fieldTags=fields.map(function(f){return '<span class="sp-nlp-tag">'+esc(spNlpFieldLabel(f.key))+'：'+esc(f.value||'—')+'</span>'}).join('');
      return '<tr><td class="code">'+esc(r.id)+'</td>'+
        '<td class="txt" style="white-space:normal;max-width:320px">'+rawBrief+'</td>'+
        '<td class="txt" style="white-space:normal;max-width:340px">'+(fieldTags||'<span style="color:var(--color-text-muted)">—</span>')+'</td>'+
        '<td class="ops"><button class="btn btn-ghost btn-xs" onclick="window._spNlpView(\''+esc(r.id)+'\')">明细</button></td></tr>';
    }).join('');
    if(!nlpRows)nlpRows='<tr><td colspan="4"><div class="sp-chart-empty">'+(nf.q?'无匹配记录，请调整关键字':'尚无 NLP 解析记录')+'</div></td></tr>';
    var nlpBar='<div class="sp-filter-bar">'+
      '<div class="form-group wide"><label>关键字</label><input id="spnlp_q" value="'+esc(nf.q)+'" placeholder="编号 / 原始素材 / 提取要素" onchange="window._spNlpFilterSet()"></div>'+
      '<div class="sp-filter-actions"><button class="btn btn-ghost" onclick="window._spNlpFilterReset()">重置</button></div>'+
    '</div>';
    return '<div class="sp-cfg-stack">'+
      '<div class="panel"><div class="panel-header"><span>NLP 解析记录<span class="spr-count">共 '+nlpFiltered.length+' 条</span></span>'+
        '<button class="btn btn-primary btn-sm" style="margin-left:auto" onclick="window._spNlpExportCsv()">导出 CSV</button></div>'+
      '<div class="panel-body">'+nlpBar+
        '<div class="sp-table-wrap"><table class="data-table" style="min-width:820px"><thead><tr>'+
          '<th style="width:96px">记录编号</th>'+
          '<th class="txt">原始素材（非结构化文本）</th><th class="txt">结构化提取结果</th>'+
          '<th style="width:90px">操作</th>'+
        '</tr></thead><tbody>'+nlpRows+'</tbody></table></div>'+
      '</div></div>'+
    '</div>';
  }
}

/* ===================== 八、交互与主入口 ===================== */
/* 配置持久化：要素元数据 / 映射规则 / 权重 / 阈值 / 风险模型写入 localStorage，刷新不丢 */
var SP_CFG_KEY='jx.sp.meta.v1';
function spCfgStore(){try{return typeof localStorage!=='undefined'?localStorage:null}catch(e){return null}}
function spMetaSave(){
  var st=spCfgStore();if(!st)return;
  try{
    st.setItem(SP_CFG_KEY,JSON.stringify({
      schemaVersion:3,dims:_spDims,elements:_spElements,mapRules:_spMapRules,
      legacyDimensionRules:_spLegacyDimRules,legacyElementRules:_spLegacyElementRules,
      weights:_spWeights,scoreRules:_spScoreRules,scoreAlert:_spScoreAlert,updateFreq:_spUpdateFreq,riskModels:_spRiskModels,
      legacyRiskModels:_spLegacyRiskModels,dsCfg:_spDsCfg,verifyRules:_spVerifyRules
    }));
  }catch(e){}
}
/* 已存配置补齐：取值范围 / 编码体系按字段默认值补缺；字段类型不落库，随映射实时派生。 */
function spElemNormalize(){
  _spElements.forEach(function(e){
    var fkey=spElemFieldKey(e);
    if('type' in e)delete e.type;
    if(e.domain===undefined||e.domain===null)e.domain=spElemDomainOf(fkey);
    if(e.codes===undefined||e.codes===null)e.codes=spElemCodesOf(fkey);
    if(typeof e.req!=='boolean')e.req=!!SP_ELEM_REQ_MAP[fkey];
    /* 约束条件已简化为必填 / 非必填：旧存档中的唯一约束一并废弃 */
    e.uniq=false;
  });
}
/* 已下线的画像字段：旧存档中的要素、映射与评分引用在加载时一并清理，避免残留失效配置 */
var SP_RETIRED_FIELDS={screenadvice:1};
/* 配置 V2：旧要素的 fkey 迁为要素级规则；来源不再残留在要素对象上。 */
function spMetaMigrate(raw){
  var oldRules=Array.isArray(raw.mapRules)?raw.mapRules:[];
  var retired={};
  _spElements.forEach(function(el){if(el&&el.id&&SP_RETIRED_FIELDS[el.fkey])retired[el.id]=true});
  oldRules.forEach(function(r){if(r&&r.elementId&&SP_RETIRED_FIELDS[r.fieldKey||r.fkey])retired[r.elementId]=true});
  if(Object.keys(retired).length){
    _spElements=_spElements.filter(function(el){return el&&el.id&&!retired[el.id]});
    oldRules=oldRules.filter(function(r){return !(r&&(SP_RETIRED_FIELDS[r.fieldKey||r.fkey]||(r.elementId&&retired[r.elementId])))});
    raw.mapRules=oldRules;
    if(Array.isArray(raw.scoreRules))raw.scoreRules=raw.scoreRules.filter(function(r){
      if(!r||!Array.isArray(r.elements))return true;
      var kept=r.elements.filter(function(id){return !retired[id]});
      if(kept.length===r.elements.length)return true;
      if(r.id==='SR04')r.name='筛查结果完整';
      if(!kept.length)return false;
      r.elements=kept;
      return true;
    });
  }
  if(Array.isArray(raw.legacyDimensionRules))_spLegacyDimRules=raw.legacyDimensionRules.filter(function(r){return r&&r.dim}).map(function(r){return {dim:r.dim,expr:r.expr||'',on:r.on!==false}});
  var legacy=oldRules.filter(function(r){return r&&r.dim&&!r.elementId});
  legacy.forEach(function(r){
    if(!_spLegacyDimRules.some(function(x){return x.dim===r.dim&&x.expr===(r.expr||'')}))_spLegacyDimRules.push({dim:r.dim,expr:r.expr||'',on:r.on!==false});
  });
  if(Array.isArray(raw.legacyElementRules))_spLegacyElementRules=raw.legacyElementRules.filter(function(r){return r&&r.elementId&&!retired[r.elementId]&&!SP_RETIRED_FIELDS[r.fieldKey||r.fkey]}).map(function(r){return Object.assign({},r)});
  var saved=oldRules.filter(function(r){return r&&r.elementId});
  var seen={};
  _spMapRules=saved.filter(function(r){
    if(seen[r.elementId]){_spLegacyElementRules.push(Object.assign({},r));return false;}
    seen[r.elementId]=true;return true;
  }).map(function(r,i){
    return {id:r.id||'MR'+String(i+1).padStart(3,'0'),elementId:r.elementId,
      kind:r.kind==='derived'?'derived':'registry',fieldKey:r.fieldKey||r.fkey||'',
      source:r.source||r.src||'',expr:r.expr||'',legacyExpr:r.legacyExpr||'',on:r.on!==false};
  });
  _spElements.forEach(function(el,i){
    if(!el||!el.id)return;
    var key=el.fkey||'';
    if(key&&!_spMapRules.some(function(r){return r.elementId===el.id&&r.fieldKey===key})){
      _spMapRules.push({id:'MR-'+el.id,elementId:el.id,kind:'registry',fieldKey:key,
        source:el.src||spElemRuleSource(key),expr:el.expr||'',legacyExpr:'',on:el.on!==false});
    }
    var r=spElemRuleOf(el),oldDim=legacy.filter(function(x){return x.dim===el.dim})[0];
    if(r&&oldDim&&!r.legacyExpr)r.legacyExpr=oldDim.expr||'';
    delete el.fkey;delete el.src;delete el.source;delete el.field;delete el.expr;
  });
  _spMapRules.forEach(function(r,i){
    if(!r.id)r.id='MR'+String(i+1).padStart(3,'0');
    /* 旧存档把英文 key 写进了 source，按当前字段名纠正，避免展示成「来源系统 sex」 */
    var label=spElemRuleSource(r.fieldKey);
    if(!r.source||r.source===r.fieldKey)r.source=label;
  });
  var ruleIds={};
  _spMapRules.forEach(function(r){if(ruleIds[r.id])r.id=spElemRuleNextId();ruleIds[r.id]=true});
}
function spMetaLoad(){
  var st=spCfgStore();if(!st)return;
  var raw=null;try{raw=JSON.parse(st.getItem(SP_CFG_KEY)||'null')}catch(e){raw=null}
  if(!raw||typeof raw!=='object'){
    /* 首次启动（无配置存档）：采集核验规则默认为空，会让上游质控中心看不到这一类
       问题。这里灌入演示规则，用户后续在「采集核验」页签可停用或删除。
       有存档时按存档走——空数组代表用户主动清空过，不覆盖。 */
    _spVerifyRules=spVerifyNormalizeRules(SP_VERIFY_SEED);
    return;
  }
  if(Array.isArray(raw.dims)&&raw.dims.length)_spDims=raw.dims.map(function(d,i){
    return {code:d.code,name:d.name,desc:d.desc||'',on:d.on!==false,order:typeof d.order==='number'?d.order:i+1};
  });
  if(Array.isArray(raw.elements)&&raw.elements.length)_spElements=raw.elements.filter(function(el){return el&&el.id}).map(function(el){return Object.assign({},el)});
  spMetaMigrate(raw);
  /* 权重按维度名称对齐，不再按数组长度整组丢弃：维度增减后仍有意义的权重应保留 */
  if(Array.isArray(raw.weights)&&raw.weights.length)_spWeights=raw.weights.filter(function(w){return w&&w.dim}).map(function(w){return {dim:w.dim,w:Number(w.w)||0}});
  if(raw.scoreAlert&&Number.isFinite(Number(raw.scoreAlert.score)))_spScoreAlert={score:Number(raw.scoreAlert.score)};
  /* 评分规则随配置保存；旧版只有名称/分值/文字标准、无法计算的存档，按维度改用默认可计算判定要素。 */
  if(Array.isArray(raw.scoreRules)){
    var legacyScoreTargets={};
    spScoreDefaultRules().forEach(function(r){
      if(!legacyScoreTargets[r.dim])legacyScoreTargets[r.dim]=[];
      r.elements.forEach(function(id){if(legacyScoreTargets[r.dim].indexOf(id)<0)legacyScoreTargets[r.dim].push(id)});
    });
    _spScoreRules=raw.scoreRules.filter(function(r){return r&&r.id}).map(function(r,i){
      var els=Array.isArray(r.elements)?r.elements.filter(function(id){return typeof id==='string'&&id}):(legacyScoreTargets[r.dim]||[]).slice();
      return {id:String(r.id),dim:r.dim||'',name:r.name||r.item||('评分项 '+(i+1)),elements:els,base:Number(r.base)||0,on:true};
    });
  }
  /* 画像刷新最低每日一次：旧存档的实时 / 每小时归并为每日，保留合法时点 */
  if(raw.updateFreq&&typeof raw.updateFreq==='object'){
    var _uf=raw.updateFreq,_ufFreq=_uf.freq;
    if(_ufFreq==='实时'||_ufFreq==='每小时')_ufFreq='每日';
    if(SP_UPDATE_FREQS.indexOf(_ufFreq)>=0)_spUpdateFreq={freq:_ufFreq,time:/^([01]\d|2[0-3]):[0-5]\d$/.test(_uf.time||'')?_uf.time:'02:00',weekday:SP_UPDATE_WEEKS.indexOf(_uf.weekday)>=0?_uf.weekday:'周一',day:Number.isInteger(Number(_uf.day))&&Number(_uf.day)>=1&&Number(_uf.day)<=28?Number(_uf.day):1};
  }
  if(Array.isArray(raw.legacyRiskModels))_spLegacyRiskModels=raw.legacyRiskModels.filter(function(m){return m&&m.id}).map(function(m){return Object.assign({},m)});
  /* 风险模型已改为「按综合评分区间分级」：旧存档里的字段规则模型不再适用，
     统一迁移为默认的分数分级模型，避免页面出现无区间的空模型。 */
  if(Array.isArray(raw.riskModels)&&raw.riskModels.some(function(m){return m&&Array.isArray(m.bands)&&m.bands.length})){
    _spRiskModels=raw.riskModels.filter(function(m){return m&&Array.isArray(m.bands)&&m.bands.length}).map(function(m){
      return {id:m.id,name:m.name,desc:m.desc||'',on:m.on!==false,
        /* 旧存档只保证不重叠，可能有缺口；按行顺序重推最低分，使其成为从 0 起首尾相接的连续区间；历史自定义等级归一到固定三档 */
        bands:spRiskBandsDerive(m.bands.map(function(b){return {max:Number(b.max),level:spRiskLevelCanon(b.level)}}))};
    });
  }else if(Array.isArray(raw.riskModels)&&raw.riskModels.length){
    _spLegacyRiskModels=raw.riskModels.map(function(m){return {id:m.id,name:m.name,desc:m.desc||'',on:m.on!==false,rules:m.rules||'',levels:m.levels||[]}});
  }
  if(raw.dsCfg){_spDsCfg=raw.dsCfg;spDsNormalize(_spDsCfg);}
  if(Array.isArray(raw.verifyRules))_spVerifyRules=spVerifyNormalizeRules(raw.verifyRules);
  /* 首次启动（存档里没有 verifyRules 键）时灌入演示规则；
     有该键但为空数组表示用户主动清空过，不再回填。 */
  if(!Array.isArray(raw.verifyRules))_spVerifyRules=spVerifyNormalizeRules(SP_VERIFY_SEED);
  spVerifySeedMigrate();
  spDimSyncWeights();
  spElemNormalize();
}
/* 老存档缺判空示例规则：一次性补进 VR-004，让「空值 → 偏差事件」在已有配置上也看得见。
   只补一次；用户之后自己停用或删掉都不再回填。 */
/* 规则只剩两种类型：老存档里两个字段比早晚的规则新模型装不下（已在 normalize 里丢掉），
   若迁完一条规则都不剩，补回两条演示规则，让逻辑校验 / 数值范围各有一条可点。只补一次。 */
function spVerifySeedMigrate(){
  var st=spCfgStore();if(!st)return;
  var KEY='jx.sp.verify.migr.v2';
  try{
    if(st.getItem(KEY))return;
    st.setItem(KEY,'1');
    var need=SP_VERIFY_SEED.filter(function(s){
      return !_spVerifyRules.some(function(r){return r.type===s.type});
    });
    if(!need.length)return;
    need.forEach(function(s){
      var c=spVerifyNormalizeRules([s])[0];if(!c)return;
      c.id=spVerifyNextId();
      _spVerifyRules.push(c);
    });
    spMetaSave();
  }catch(e){}
}
spMetaLoad();

/* ---- NLP 记录持久化（独立 key，与历史 jx.sp.nlpres.v1 命名对齐） ---- */
var SP_NLP_KEY='jx.sp.nlpres.v1';
function spNlpStore(){try{return typeof localStorage!=='undefined'?localStorage:null}catch(e){return null}}
function spNlpNormalize(list){
  if(!Array.isArray(list))return [];
  return list.filter(function(r){return r&&r.id}).map(function(r){
    return {
      id:String(r.id),pid:r.pid||'',
      status:SP_NLP_STATUS.some(function(x){return x.v===r.status})?r.status:'parsed',
      raw:r.raw||'',
      fields:Array.isArray(r.fields)?r.fields.filter(function(f){return f&&f.key}).map(function(f){return {key:f.key,value:f.value||''}}):[]
    };
  });
}
function spNlpSave(){
  var st=spNlpStore();if(!st)return;
  try{st.setItem(SP_NLP_KEY,JSON.stringify({schemaVersion:1,records:_spNlpRecords}))}catch(e){}
}
function spNlpLoad(){
  var st=spNlpStore();if(!st)return;
  var raw=null;try{raw=JSON.parse(st.getItem(SP_NLP_KEY)||'null')}catch(e){raw=null}
  if(raw&&typeof raw==='object'&&Array.isArray(raw.records)){
    _spNlpRecords=spNlpNormalize(raw.records);   /* 空数组表示用户清空过，不再回填种子 */
  }else{
    _spNlpRecords=spNlpNormalize(SP_NLP_SEED);
  }
}
spNlpLoad();
function spRefresh(){
  var main=document.getElementById('spMainContent');
  if(main)main.innerHTML=render();
}
window._spSetScope=function(city,site){
  if(city!==null&&city!==undefined)_spScope.city=city;
  if(site!==null&&site!==undefined)_spScope.site=site;
  spRefresh();
};
window._spDrillCity=function(city){
  _spScope.city=(_spScope.city===city?'':city);
  spRefresh();
};
window._spMapMetric=function(m){
  _spMapMetricKey=m;spRefresh();
  window._spBindMap();
};
window._spMetricPatients=function(id){
  var list=spScopeEvents(_spScope),agg=spAgg(list),m=agg.metrics[id];
  if(!m||m.value===null)return;
  var matches=list.filter(function(e){return m.ids.indexOf(e.id)>=0});
  var rows=spPersons(matches);
  var body='<div class="sp-overview-context"><span>'+esc(m.name)+' · '+esc(spMetricEvidence(m))+'</span><span>对应 '+rows.length+' 人</span></div>'+
    '<div class="sp-table-wrap"><table class="data-table sp-overview-table"><thead><tr><th>患者</th><th>瘤种</th><th>确诊日期</th><th>生存状态</th><th>画像</th></tr></thead><tbody>'+
    (rows.length?rows.map(function(e){return '<tr><td>'+esc(e.patient)+'</td><td>'+esc(e.site)+'</td><td>'+esc(spDiagnosisDate(e)||'不详')+'</td><td>'+esc(spVital(e))+
      '</td><td><button class="btn btn-ghost btn-xs" onclick="window._spGoPatient(\''+esc(e.id)+'\')">查看</button></td></tr>'}).join(''):
      '<tr><td colspan="5" class="sp-table-empty">无对应患者</td></tr>')+'</tbody></table></div>';
  spModal(m.name,body,'<button class="btn btn-ghost" data-sp-close>关闭</button>');
};
window._spWbQuery=function(){
  var g=function(id){var el=document.getElementById(id);return el?String(el.value||'').trim():''};
  _wbFilters={q:g('spWbQ'),site:g('spWbSite'),city:g('spWbCity'),fu:g('spWbFu'),mp:g('spWbMp')};
  spRefresh();
};
window._spWbReset=function(){
  _wbFilters={q:'',site:'',city:'',fu:'',mp:''};spRefresh();
};
window._spOpenDetail=function(id){
  _spSnapDetailId=null;_wbDetail=id;spRefresh();
  var sc=document.getElementById('spMainContent');
  if(sc&&sc.scrollIntoView)sc.scrollIntoView({block:'start'});
};
window._spBackList=function(){
  _spSnapDetailId=null;_wbDetail=null;spRefresh();
};
/* 多原发瘤例切换：只换当前查看的瘤例 id，页内上下文（总览队列/筛选）保持不变 */
window._spSwitchTumor=function(id){
  if(!id||id===_wbDetail)return;
  var src=spUnique(tumorEvents,spTumorKey);
  var cur=src.filter(function(x){return x.id===_wbDetail})[0];
  var next=tumorEvents.filter(function(x){return x.id===id})[0];
  if(!cur||!next||spPatientKey(cur)!==spPatientKey(next))return;
  _wbDetail=id;spRefresh();
  var sc=document.getElementById('spMainContent');
  if(sc&&sc.scrollIntoView)sc.scrollIntoView({block:'start'});
};
function spModal(title,bodyHtml,foot,width){
  var mask=document.createElement('div');
  mask.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:1200;padding:24px';
  var box=document.createElement('div');
  var maxW=width?Math.round(width)+'px':'720px';
  box.style.cssText='background:var(--surface);border-radius:12px;width:min('+maxW+',100%);max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(15,23,42,.3)';
  box.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--color-border)"><div style="font-size:16px;font-weight:700;color:var(--color-text-title)">'+esc(title)+'</div><button style="width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:var(--color-text-muted);cursor:pointer;font-size:20px">×</button></div>'+
    '<div style="padding:16px 18px;overflow:auto">'+bodyHtml+'</div>'+
    (foot?'<div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--color-border)">'+foot+'</div>':'');
  mask.appendChild(box);
  mask.addEventListener('click',function(e){if(e.target===mask)mask.remove()});
  box.querySelector('button').addEventListener('click',function(){mask.remove()});
  box.querySelectorAll('[data-sp-close]').forEach(function(btn){btn.addEventListener('click',function(){mask.remove()})});
  (document.getElementById('pageContainer')||document.body).appendChild(mask);
  return mask;
}
window._spCfgTabSwitch=function(t){
  /* 映射规则已并入画像要素页签：旧书签或外部链接传 rule 时落到合并页 */
  if(t==='rule')t='elem';
  /* 采集 / 建模两个页签已移除：旧书签或外部链接传进来时回落到第一步，避免空白面板 */
  if(!SP_CFG_TABS.some(function(x){return x.key===t}))t='dim';
  /* 从画像要素跨页返回采集核验时恢复上下文 */
  if(_spCfgTab==='check'&&t==='elem'&&_spVerifyDraft){
    _spVerifyReturn={filter:Object.assign({},_spVerifyFilter),draft:Object.assign({},_spVerifyDraft),run:Object.assign({},_spVerifyRun)};
  }
  if(t==='check'&&_spVerifyReturn){
    _spVerifyFilter=Object.assign(_spVerifyFilter,_spVerifyReturn.filter);
    _spVerifyDraft=Object.assign({},_spVerifyReturn.draft||spVerifyNewDraft());
    _spVerifyRun=Object.assign(_spVerifyRun,_spVerifyReturn.run||{});
    _spVerifyReturn=null;
  }
  _spCfgTab=t;
  _spRiskEditingId=null;
  spRefresh();
};
window._spOpenVerifyRules=function(){
  _spSub='config';_spCfgTab='check';
  if(typeof window.setActiveMenu==='function')window.setActiveMenu('sp-config');
  var box=document.getElementById('pageContainer');
  if(box)box.innerHTML=render('config');
  if(typeof window.updateBreadcrumb==='function')window.updateBreadcrumb('sp-config','质控规则配置');
  if(typeof window.scrollTo==='function')window.scrollTo(0,0);
};
/* ---- 采集核验交互 ---- */
function spVerifyReadDraft(){
  var g=spFormValue;
  var d=_spVerifyDraft||spVerifyNewDraft();
  d.name=g('spvf_name')||d.name;
  d.scene=g('spvf_scene')||d.scene||'事中';
  d.type=g('spvf_type2')||d.type;
  d.level=g('spvf_level2')||d.level;
  d.block=d.level==='严重'&&g('spvf_block')==='1';
  d.message=g('spvf_message')||d.message;
  d.field=g('spvf_field')||d.field;
  if(d.type==='range'){d.min=g('spvf_min');d.max=g('spvf_max')}
  _spVerifyDraft=d;return d;
}
function spVerifyValidateDraft(d){
  if(!d.name)return '请填写规则名称';
  if(!d.message)return '请填写修改建议';
  if(d.type==='expr'||d.type==='empty'){
    if(!d.expr||!String(d.expr).trim())return '请填写表达式';
    var c=spVerifyExprCompile(d.expr);
    if(c.err)return c.err;
    return '';
  }
  var keys=spVerifyFieldsOf(d);
  if(!keys.length)return '请选择校验字段';
  if(d.type==='range'){
    if(keys.length>1)return '数值范围只能选一个字段';
    if(!spVerifyIsNumeric(keys[0]))return '该字段不是数值，选不了数值范围';
    if(d.min===''||d.max===''||d.min==null||d.max==null)return '请填写最小值和最大值';
    var min=Number(d.min),max=Number(d.max);
    if(!Number.isFinite(min)||!Number.isFinite(max)||!(max>min))return '范围要填数字，且最大值大于最小值';
  }
  return '';
}
/* 规则表单：弹窗承载（与质控规则配置同构），只返回栅格内的行，外面由 spVerifyFormWrap 包一层。
   三种类型：逻辑校验（自写表达式，点字段把 key 插入表达式）、数值范围（有值且在范围外命中）、
   自定义表达式（兼容报告导入的 SQL 写法，纯文本框写条件，成立即命中）。 */
function spVerifyFormBody(d){
  d = d || spVerifyNewDraft();
  var isRange=d.type==='range';
  var isExpr=d.type==='expr';
  var isLogic=!isRange&&!isExpr;
  var picked=spVerifyFieldsOf(d);
  var field=d.field;
  if(isRange&&(!field||!spVerifyIsNumeric(field)))field=spVerifyNumericDefault();
  /* 数值范围必须有一个选中项，否则下拉看着有选项、读出来却是空 */
  if(isRange&&!picked.length)picked=[field];
  if(isRange&&!field)field=picked[0];
  var curType=isRange?'range':(isExpr?'expr':'empty');
  var typeOpts=SP_VERIFY_TYPES.map(function(x){return '<option value="'+x.v+'"'+(curType===x.v?' selected':'')+'>'+x.label+'</option>'}).join('');
  var curScene=SP_VERIFY_SCENES.some(function(x){return x.v===d.scene})?d.scene:'事中';
  var sceneOpts=SP_VERIFY_SCENES.map(function(x){return '<option value="'+esc(x.v)+'"'+(curScene===x.v?' selected':'')+'>'+esc(x.label)+'</option>'}).join('');
  var levelOpts=SP_VERIFY_LEVELS.map(function(x){return '<option'+(d.level===x.v?' selected':'')+'>'+x.v+'</option>'}).join('');
  var exprText=esc(d.expr||'');
  var logicFields='<div class="sp-form-row" style="grid-column:1 / -1"><label>校验字段（点击插入表达式）</label>'+spVerifyFieldsPicker(d.expr||'')+'</div>';
  var exprRow=isExpr
    ? '<div class="sp-form-row" style="grid-column:1 / -1"><label>表达式</label><textarea id="spvf_expr" rows="4" spellcheck="false" placeholder="例如：deathDate && !lastFu 或 age > 120 或 sex === \'男\' && site === \'宫颈\'">'+exprText+'</textarea></div>'
    : '<div class="sp-form-row" style="grid-column:1 / -1"><label>校验表达式</label><textarea id="spvf_expr" rows="3" spellcheck="false" oninput="window._spVerifyExprMark()" placeholder="点击下方字段插入，再自行补充运算符和值，例如：lastfu === null 或 age > 120">'+exprText+'</textarea></div>'+logicFields;
  var rangeRows='<div class="sp-form-row"><label>校验字段</label><select id="spvf_field">'+spVerifyObjectOptions(field,true)+'</select></div>'+
    '<div class="sp-form-row"><label>数值范围</label><div style="display:flex;align-items:center;gap:8px"><input id="spvf_min" type="number" step="any" value="'+esc(d.min==null?'':d.min)+'" placeholder="最小值" style="flex:1"><span style="color:var(--color-text-muted)">–</span><input id="spvf_max" type="number" step="any" value="'+esc(d.max==null?'':d.max)+'" placeholder="最大值" style="flex:1"></div></div>';
  return '<div class="sp-form-row"><label>规则编号</label><input value="'+esc(d.id)+'" disabled></div>'+
    '<div class="sp-form-row"><label>规则名称</label><input id="spvf_name" maxlength="30" value="'+esc(d.name)+'" placeholder="如：末次随访日期未记录"></div>'+
    '<div class="sp-form-row"><label>使用场景</label><select id="spvf_scene" title="仅作场景标记，不影响规则执行">'+sceneOpts+'</select></div>'+
    '<div class="sp-form-row"><label>规则类型</label><select id="spvf_type2" onchange="window._spVerifyFormType(this.value)">'+typeOpts+'</select></div>'+
    '<div class="sp-form-row"><label>告警级别</label><select id="spvf_level2" onchange="window._spVerifyFormLevel(this.value)">'+levelOpts+'</select></div>'+
    (isRange?rangeRows:exprRow)+
    '<div class="sp-form-row"><label>自动拦截</label><select id="spvf_block"'+(d.level==='严重'?'':' disabled')+'><option value="0"'+(d.block?'':' selected')+'>关闭</option><option value="1"'+(d.block?' selected':'')+'>开启</option></select></div>'+
    '<div class="sp-form-row"><label>状态</label><select id="spvf_status2"><option value="0"'+(!d.on?' selected':'')+'>停用</option><option value="1"'+(d.on?' selected':'')+'>启用</option></select></div>'+
    '<div class="sp-form-row" style="grid-column:1 / -1"><label>修改建议</label><textarea id="spvf_message" rows="3" placeholder="命中时展示给采集人员的修改建议">'+esc(d.message)+'</textarea></div>';
}
function spVerifyFormWrap(d){return '<div class="sp-form-grid">'+spVerifyFormBody(d)+'</div>'}
function spVerifyFormRead(){
  var g=spFormValue;
  var d=Object.assign({},window._spVerifyFormState||spVerifyNewDraft());
  if(!document.getElementById('spvf_name'))return d;
  d.name=g('spvf_name');
  d.scene=g('spvf_scene')||d.scene||'事中';
  d.type=g('spvf_type2')==='range'?'range':(g('spvf_type2')==='expr'?'expr':'empty');
  d.level=g('spvf_level2')||d.level;
  d.block=d.level==='严重'&&g('spvf_block')==='1';
  if(d.type==='range'){
    d.expr='';
    d.field=g('spvf_field');
    d.fields=d.field?[d.field]:[];
    d.min=g('spvf_min');
    d.max=g('spvf_max');
  }else{
    /* 逻辑校验与自定义表达式：保存用户写的表达式，归属字段从表达式里的字段名解析 */
    d.expr=g('spvf_expr');
    d.fields=spVerifyExprFields(d.expr);
    d.field=d.fields[0]||'';
    d.min='';d.max='';
  }
  d.message=g('spvf_message');
  d.on=g('spvf_status2')==='1';
  window._spVerifyFormState=d;
  return d;
}
function spVerifyOpenForm(d,isEdit){
  window._spVerifyFormState=Object.assign({},d);
  spModal(isEdit?'编辑质控规则 · '+d.id:'新增质控规则',spVerifyFormWrap(d),
    '<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spVerifyFormSave('+(isEdit?1:0)+')">保存</button>');
}
window._spVerifyAdd=function(){ spVerifyOpenForm(spVerifyNewDraft(),false); };
/* ---- 从「质控规则与模板优化配置」报告把规则配置进事中核验规则库 ---- */
window.spVerifyImportStateOf=function(srcId){
  var hit=_spVerifyRules.filter(function(r){return r&&r.srcId===srcId})[0];
  return hit?{id:hit.id,on:!!hit.on}:null;
};
window.spVerifyImportFromOptimize=function(opt){
  opt=opt||{};
  var src=String(opt.srcId||'');
  if(!src)return {ok:false,msg:'缺少来源规则编号，无法配置'};
  var exist=window.spVerifyImportStateOf(src);
  if(exist)return {ok:false,dup:true,id:exist.id,msg:'该规则已在规则列表（'+exist.id+'），无需重复配置'};
  var rec={
    id:spVerifyNextId(),name:String(opt.name||src),expr:String(opt.expr||''),
    /* 报告带过来的就是一段表达式文本：直接落成「自定义表达式」规则，能执行也能再编辑 */
    type:String(opt.expr||'')?'expr':'empty',field:'',min:'',max:'',scene:'事中',
    level:'警告',block:false,on:opt.enabled!==false,tested:false,
    /* 修改建议是保存时的必填项，报告里没带就补一句兜底，否则导入的规则一编辑就存不回去 */
    message:String(opt.note||('来自「质控规则与模板优化配置」'+src+'：'+String(opt.name||src)+' 条件成立，请核对原始记录')),
    srcId:src
  };
  _spVerifyRules.push(rec);
  spMetaSave();
  if(typeof spRefresh==='function')spRefresh();
  return {ok:true,id:rec.id};
};
window._spVerifyEdit=function(id){
  var r=_spVerifyRules.filter(function(x){return x.id===id})[0];if(!r)return;
  spVerifyOpenForm(Object.assign({},r),true);
};
window._spVerifyFormRefresh=function(){
  var d=spVerifyFormRead();
  var box=document.getElementById('spvf_type2');
  if(!box)return;
  var grid=box.closest('.sp-form-grid');
  if(!grid)return;
  grid.innerHTML=spVerifyFormBody(d);
  window._spVerifyFormState=d;
};
window._spVerifyFormType=function(type){
  var d=spVerifyFormRead();
  d.type=type==='range'?'range':(type==='expr'?'expr':'empty');
  if(d.type==='range'&&(!d.field||!spVerifyIsNumeric(d.field)))d.field=spVerifyNumericDefault();
  var box=document.getElementById('spvf_type2');
  if(!box)return;
  var grid=box.closest('.sp-form-grid');
  if(!grid)return;
  grid.innerHTML=spVerifyFormBody(d);
  window._spVerifyFormState=d;
};
window._spVerifyFormLevel=function(level){
  var block=document.getElementById('spvf_block');
  if(!block)return;
  if(level!=='严重'){
    /* 非严重级别强制回落为「关闭」，并禁用开关 */
    Array.prototype.slice.call(block.options||[]).forEach(function(o){
      var hit=o.getAttribute('value')==='0';
      if(hit)o.setAttribute('selected','');else o.removeAttribute('selected');
      o.selected=hit;
    });
    block.disabled=true;
  }else block.disabled=false;
};
window._spVerifyFormSave=function(isEdit){
  var d=spVerifyFormRead();
  var err=spVerifyValidateDraft(d);if(err){toast(err,'error');return;}
  var hit=_spVerifyRules.filter(function(r){return r.id===d.id})[0];
  if(hit)Object.keys(d).forEach(function(k){hit[k]=d[k]});
  else _spVerifyRules.push(Object.assign({},d));
  spMetaSave();
  document.querySelectorAll('[data-sp-close]').forEach(function(b){b.click()});
  spRefresh();
  toast(isEdit?('规则 '+d.id+' 已更新'):('新增规则 '+d.id+' 成功'));
};
/* 试运行：弹窗承载命中清单，不在列表页常驻 */
window._spVerifyTrial=function(){
  var total=_spVerifyRules.filter(function(r){return r.on}).length;
  var body='<div class="sp-cfg-summary"><span>运行范围<b>'+esc(spScopeLabel())+'</b></span><span>参与规则<b>'+total+' 条启用规则</b></span></div>'+
    '<div id="spvf_trial_out"><div class="sp-chart-empty">点下方「开始核验」查看结果</div></div>';
  spModal('试运行核验规则',body,
    '<button class="btn btn-ghost" data-sp-close>关闭</button><button class="btn btn-primary" onclick="window._spVerifyTrialRun()">开始核验</button>',960);
};
window._spVerifyTrialRun=function(){
  var hits=spVerifyDoRun(_spVerifyRules.filter(function(r){return r.on}),'enabled');
  var out=document.getElementById('spvf_trial_out');if(!out)return;
  if(!hits.length){
    out.innerHTML='<div class="sp-chart-empty">当前范围内未命中任何核验规则（'+esc(spScopeLabel())+'）</div>';
    return;
  }
  var rows=hits.slice(0,200).map(function(h){
    var lv=h.level==='严重'?'badge-danger':h.level==='警告'?'badge-warning':'badge-info';
    return '<tr><td>'+esc(h.patient||h.eventId)+'</td><td class="txt">'+esc(h.current)+'</td>'+
      '<td>'+esc(h.ruleId)+'</td><td class="txt">'+esc(h.ruleName)+'</td><td>'+badge(h.level,lv)+'</td>'+
      '<td class="txt">'+esc(h.message)+'</td></tr>';
  }).join('');
  out.innerHTML='<div class="sp-cfg-summary"><span>命中<b>'+hits.length+' 条</b></span><span>其中严重<b>'+hits.filter(function(h){return h.level==='严重'}).length+' 条</b></span></div>'+
    '<div class="sp-table-wrap"><table class="data-table" style="width:100%;min-width:0"><thead><tr><th style="width:90px">对象</th><th class="txt">当前值</th><th style="width:70px">规则</th><th style="width:120px">规则名称</th><th style="width:60px">级别</th><th class="txt">处理建议</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
};
window._spVerifyFilterSet=function(){
  var g=function(id){var el=document.getElementById(id);return el?String(el.value||'').trim():''};
  _spVerifyFilter={type:g('spvf_type'),level:g('spvf_level'),status:g('spvf_status'),q:g('spvf_q')};
  spRefresh();
};
window._spVerifyFilterReset=function(){_spVerifyFilter={type:'',level:'',status:'',q:''};spRefresh()};

/* ---- NLP 记录：关键字查询 / 明细 / 导出 CSV ---- */
function spNlpCsv(v){v=String(v==null?'':v);return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}
function spNlpFieldSummary(fields){
  return (fields||[]).map(function(f){return spNlpFieldLabel(f.key)+'：'+(f.value||'—')}).join('；');
}
function spNlpRowValues(r){
  return [r.id,spNlpFieldSummary(r.fields),r.raw];
}
var SP_NLP_EXPORT_HEAD=['记录编号','结构化提取结果','原始素材（非结构化文本）'];
window._spNlpFilterSet=function(){
  var el=document.getElementById('spnlp_q');
  _spNlpFilter={q:el?String(el.value||'').trim():''};
  spRefresh();
};
window._spNlpFilterReset=function(){_spNlpFilter={q:''};spRefresh()};
window._spNlpView=function(id){
  var r=_spNlpRecords.filter(function(x){return x.id===id})[0];if(!r){toast('记录不存在或已被清理','error');return}
  var fieldRows=(r.fields||[]).map(function(f){
    return '<tr><td style="font-weight:600">'+esc(spNlpFieldLabel(f.key))+'</td><td class="txt">'+esc(f.value||'—')+'</td></tr>';
  }).join('');
  if(!fieldRows)fieldRows='<tr><td colspan="2" style="text-align:center;color:var(--color-text-muted);padding:18px 0">未提取到结构化要素</td></tr>';
  var body='<div><div style="font-weight:700;margin-bottom:8px">原始素材（非结构化文本）</div>'+
    '<div style="padding:12px;border:1px solid var(--color-border);border-radius:8px;background:#f8fafc;white-space:pre-wrap;line-height:1.7;color:var(--color-text-body)">'+esc(r.raw)+'</div></div>'+
    '<div style="margin-top:14px"><div style="font-weight:700;margin-bottom:8px">结构化提取结果（'+(r.fields||[]).length+' 项）</div>'+
    '<div class="sp-table-wrap"><table class="data-table" style="min-width:480px"><thead><tr><th style="width:160px">画像要素</th><th>提取取值</th></tr></thead><tbody>'+fieldRows+'</tbody></table></div></div>';
  spModal('NLP 记录明细 · '+r.id,body,'<button class="btn btn-ghost" data-sp-close>关闭</button>');
};
function spNlpStamp(){var d=new Date();function n(x){return String(x).padStart(2,'0')}return d.getFullYear()+n(d.getMonth()+1)+n(d.getDate())+'_'+n(d.getHours())+n(d.getMinutes())}
window._spNlpExportCsv=function(){
  var rows=spNlpFilteredRecords();
  if(!rows.length){toast('当前筛选结果为空，无可导出记录','error');return}
  var lines=[SP_NLP_EXPORT_HEAD.map(spNlpCsv).join(',')].concat(rows.map(function(r){return spNlpRowValues(r).map(spNlpCsv).join(',')}));
  spDownload('NLP解析记录_'+spNlpStamp()+'.csv',lines.join('\r\n'));
  toast('已导出 '+rows.length+' 条 NLP 记录（CSV）');
};
window._spVerifyView=function(id){
  var r=_spVerifyRules.filter(function(x){return x.id===id})[0];if(!r)return;
  var viewCount=0;
  spScopeEvents(_spScope).forEach(function(e){if(spVerifyHitOf(r,e))viewCount++});
  var body='<div class="sp-kv-grid" style="grid-template-columns:repeat(2,1fr)">'+
    spKv('规则编号',r.id)+spKv('规则名称',r.name)+spKv('类型',r.type==='range'?'数值范围':'逻辑校验')+
    spKv('核验对象',spVerifyObjectText(r))+spKv('条件',spVerifyConditionText(r))+spKv('告警级别',r.level)+
    spKv('触发次数',viewCount+' 例')+spKv('自动拦截',r.block&&r.level==='严重'?'开':'关')+spKv('状态',r.on?'启用':'停用')+
    '</div><div style="margin-top:12px"><b>修改建议</b><div>'+esc(r.message||'—')+'</div></div>';
  spModal('核验规则 · '+r.id,body,'<button class="btn btn-ghost" data-sp-close>关闭</button>');
};
window._spVerifyGoElement=function(id){
  var r=_spVerifyRules.filter(function(x){return x.id===id})[0];if(!r)return;
  var key=r.field;
  var el=spElemByFieldKey(key);
  window._spVerifyReturn={filter:Object.assign({},_spVerifyFilter)};
  _spCfgTabSwitch('elem');
  if(el&&typeof window._spElemView==='function')window._spElemView(el.id);
};
window._spVerifyToggle=function(id){
  var r=_spVerifyRules.filter(function(x){return x.id===id})[0];if(!r)return;
  r.on=!r.on;
  _spVerifyRun={ran:false,set:'enabled',hits:[],at:''};
  spMetaSave();spRefresh();
  toast('规则 '+r.id+' 已'+(r.on?'启用':'停用')+(r.on&&!r.tested?'（建议先试运行）':''));
};
function spVerifyDoRun(rules,set){
  var events=spScopeEvents(_spScope);
  var hits=spVerifyRun(rules,events);
  _spVerifyRun={ran:true,set:set,hits:hits,at:new Date().toISOString().slice(0,16).replace('T',' ')};
  return hits;
}
window._spVerifyRun=function(){ window._spVerifyTrial(); };
/* ---- 数据源配置：接口参数 / 字段映射 / 频率 / 异常策略 / 保障开关 ---- */
window._spDsSystemAdd=function(){_spDsNewOpen=!_spDsNewOpen;spRefresh();};
window._spDsSystemCancelNew=function(){_spDsNewOpen=false;spRefresh();};
window._spDsSystemDel=function(s){
  if(!Object.prototype.hasOwnProperty.call(_spDsCfg.systems,s))return;
  var used=_spDsCfg.mappings.filter(function(m){return m.source===s}).length;
  if(used){toast('系统「'+s+'」已被 '+used+' 条字段映射引用，不能删除；请先调整或删除相关映射','error');return;}
  delete _spDsCfg.systems[s];
  spRefresh();spMetaSave();toast('系统 '+s+' 已删除');
};
window._spDsSystemsSave=function(){
  var names=spDsSystemNames(),updates={};
  names.forEach(function(s){
    var url=spDsInputVal('spds_url_'+s);
    var to=Number(spDsInputVal('spds_to_'+s));
    updates[s]={url:url,method:spDsInputVal('spds_method_'+s)==='POST'?'POST':'GET',
      timeout:Number.isFinite(to)&&to>=1&&to<=600?to:30,token:spDsInputVal('spds_token_'+s),on:!!url};
  });
  var newName='';
  if(_spDsNewOpen){
    newName=spDsInputVal('spds_name_new').toUpperCase();
    if(!newName){toast('请填写系统名称','error');return;}
    if(!SP_DS_NAME_RE.test(newName)){toast('系统名称须以大写英文字母开头，2–24 位，仅含大写字母、数字、下划线','error');return;}
    if(Object.prototype.hasOwnProperty.call(_spDsCfg.systems,newName)){toast('系统「'+newName+'」已存在','error');return;}
    var nurl=spDsInputVal('spds_url_new');
    var nto=Number(spDsInputVal('spds_to_new'));
    updates[newName]={url:nurl,method:spDsInputVal('spds_method_new')==='POST'?'POST':'GET',
      timeout:Number.isFinite(nto)&&nto>=1&&nto<=600?nto:30,token:spDsInputVal('spds_token_new'),on:!!nurl};
  }
  names.forEach(function(s){_spDsCfg.systems[s]=updates[s]});
  if(_spDsNewOpen)_spDsCfg.systems[newName]=updates[newName];
  _spDsNewOpen=false;
  var on=spDsSystemNames().filter(function(s){return _spDsCfg.systems[s].on}).join('、')||'无';
  spRefresh();toast('接口参数已保存，启用：'+on);spMetaSave();
};
window._spDsMapSave=function(){
  var rows=[],ok=true,systems=spDsSystemNames();
  _spDsCfg.mappings.forEach(function(m,i){
    var src=spDsInputVal('spdm_src_'+i),sf=spDsInputVal('spdm_sf_'+i),df=spDsInputVal('spdm_df_'+i);
    if(!sf||!df||systems.indexOf(src)<0){ok=false;return;}
    if(rows.some(function(r){return r.srcField===sf&&r.dstField===df})){ok=false;return;}
    rows.push({source:src,srcField:sf,dstField:df});
  });
  if(!ok){toast('每条映射的来源字段与画像字段均不能为空，且不能重复','error');return;}
  _spDsCfg.mappings=rows;
  spRefresh();toast('字段映射已保存（'+rows.length+' 条）');spMetaSave();
};
window._spDsMapAdd=function(){
  var names=spDsSystemNames();
  if(!names.length){toast('请先新增数据源系统','error');return;}
  if(_spDsCfg.mappings.length>=50){toast('字段映射最多 50 条','error');return;}
  _spDsCfg.mappings.push({source:names[0],srcField:'',dstField:''});
  spRefresh();
};
window._spDsMapDel=function(i){
  _spDsCfg.mappings.splice(i,1);spRefresh();spMetaSave();toast('映射已删除');
};
window._spDsFreqSave=function(){
  var mode=spDsInputVal('spds_freq_mode');
  if(SP_DS_FREQ_MODES.indexOf(mode)<0){toast('采集频率最低为每日一次，不支持实时或每小时','error');return;}
  var ivRaw=spDsInputVal('spds_freq_iv'),iv=Number(ivRaw);
  if(!ivRaw||!Number.isInteger(iv)||iv<SP_DS_FREQ_MIN_HOURS||iv>SP_DS_FREQ_MAX_HOURS){toast('最小间隔须为 24–168 之间的整数（最低每日一次）','error');return;}
  _spDsCfg.freq.mode=mode;
  _spDsCfg.freq.interval=iv;
  spRefresh();toast('采集频率已保存：'+mode);spMetaSave();
};
window._spDsErrSave=function(){
  var mode=spDsInputVal('spds_err_mode');
  if(SP_DS_ERR_MODES.indexOf(mode)<0){toast('请选择异常处理策略','error');return;}
  _spDsCfg.err.strategy=mode;
  var r=Number(spDsInputVal('spds_err_retry'));
  _spDsCfg.err.retry=Number.isFinite(r)&&r>=0&&r<=10?r:3;
  spRefresh();toast('异常处理策略已保存：'+mode);spMetaSave();
};
window._spDsGuaranteeSave=function(){
  _spDsCfg.realtime=spDsInputVal('spds_rt')==='开启';
  _spDsCfg.reliable=spDsInputVal('spds_rb')==='开启';
  spRefresh();toast('保障开关已保存');spMetaSave();
};
/* 权重不再单独保存：随维度定义的新增 / 编辑 / 停用 / 启用一并配置并校验（见 spDimWeightDraft）。 */
function spScoreRuleNextId(){
  var n=1;
  _spScoreRules.forEach(function(r){var m=/(\d+)$/.exec(r.id||'');if(m)n=Math.max(n,parseInt(m[1],10)+1)});
  return 'SR'+String(n).padStart(2,'0');
}
/* ---- 智能评分规则 CRUD：评分项只决定所属维度内的达标得分，维度权重在「维度定义」中配置 ---- */
function spScoreRuleFormBody(r){
  var dims=spDimNames(true);r=r||{};
  if(!dims.length)return '<div style="padding:8px 0;color:var(--color-text-muted)">暂无启用维度</div>';
  var dim=r.dim&&dims.indexOf(r.dim)>=0?r.dim:dims[0],selected=r.elements||[];
  var opts=dims.map(function(d){return '<option value="'+esc(d)+'"'+(d===dim?' selected':'')+'>'+esc(d)+'</option>'}).join('');
  var groups=dims.map(function(d){
    var els=_spElements.filter(function(el){return el.dim===d&&el.on&&spElemFieldKey(el)});
    var checks=els.length?els.map(function(el){
      return '<label style="display:inline-flex;align-items:center;gap:6px;margin:0 18px 8px 0;font-weight:500;cursor:pointer"><input type="checkbox" class="spf-srel" data-dim="'+esc(d)+'" value="'+esc(el.id)+'"'+(selected.indexOf(el.id)>=0?' checked':'')+'> '+esc(el.name)+'</label>';
    }).join(''):'<span style="color:var(--color-text-muted)">该维度暂无启用且已配置有效映射的画像要素</span>';
    return '<div class="spf-srgroup" data-dim="'+esc(d)+'" style="'+(d===dim?'':'display:none')+'">'+checks+'</div>';
  }).join('');
  return '<div class="sp-form-grid">'+
    '<div class="sp-form-row"><label>评分项编号</label><input id="spf_srid" placeholder="如：SR18（留空自动生成）" value="'+(r.id?esc(r.id):'')+'"'+(r.id?' disabled':'')+'></div>'+
    '<div class="sp-form-row"><label>评分项名称</label><input id="spf_srname" placeholder="如：首次治疗日期有效" value="'+(r.name?esc(r.name):'')+'"></div>'+
    '<div class="sp-form-row"><label>所属维度</label><select id="spf_srdim" onchange="window._spScoreRuleDimChange()">'+opts+'</select></div>'+
    '<div class="sp-form-row"><label>评分项分值</label><input id="spf_srbase" type="number" min="1" max="100" step="1" placeholder="维度内相对分值" value="'+(Number(r.base)>0?Number(r.base):'')+'"></div>'+
    '<div class="sp-form-row" style="grid-column:1 / -1"><label>判定要素</label>'+groups+'</div>'+
    '</div>';
}
window._spScoreRuleAdd=function(){
  spModal('新增评分项',spScoreRuleFormBody(null),'<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spScoreRuleSubmit()">保存</button>');
};
window._spScoreRuleDimChange=function(){
  var sel=document.getElementById('spf_srdim'),dim=sel?spSelectText('spf_srdim'):'';
  if(!dim&&sel)dim=String(sel.value||'');
  document.querySelectorAll('.spf-srgroup').forEach(function(g){g.style.display=g.getAttribute('data-dim')===dim?'':'none'});
};
window._spScoreRuleSubmit=function(){
  var g=function(x){var el=document.getElementById(x);return el?String(el.value||'').trim():''};
  var rid=g('spf_srid')||spScoreRuleNextId();
  if(!/^[A-Za-z0-9_-]{2,24}$/.test(rid)){toast('评分项编号须为 2–24 位字母、数字、下划线或短横线','error');return;}
  if(_spScoreRules.some(function(r){return r.id===rid})){toast('评分项编号已存在','error');return;}
  var name=g('spf_srname');if(!name){toast('请填写评分项名称','error');return;}
  var dim=g('spf_srdim');var d=spDimOf(dim);if(!d||!d.on){toast('请选择已启用的所属维度','error');return;}
  var base=Number(g('spf_srbase'));
  if(!Number.isInteger(base)||base<1||base>100){toast('评分项分值须为 1–100 的整数','error');return;}
  var targets=Array.from(document.querySelectorAll('.spf-srel')).filter(function(b){return b.checked&&b.getAttribute('data-dim')===dim}).map(function(b){return b.value});
  if(!targets.length){toast('请至少选择一个判定要素','error');return;}
  var bad=targets.filter(function(eid){var el=spElemById(eid);return !(el&&el.on&&el.dim===dim&&spElemFieldKey(el))});
  if(bad.length){toast('所选判定要素已停用或缺少有效映射，请重新选择','error');return;}
  _spScoreRules.push({id:rid,dim:dim,name:name,base:base,elements:targets,on:true});
  toast('新增评分项 '+rid+' 成功');
  document.querySelectorAll('[data-sp-close]').forEach(function(b){b.click()});
  spRefresh();spMetaSave();
};
/* 切换频率时只显示相关的执行日控件（全部频率均执行时点；不改配置，保存才生效） */
window._spUpdateFreqChange=function(v){
  var week=document.getElementById('spf_upweek_row'),day=document.getElementById('spf_upday_row');
  if(week)week.style.display=v==='每周'?'':'none';
  if(day)day.style.display=v==='每月'?'':'none';
};
/* 读下拉：优先读取浏览器当前选中项，不能把已失效的 selected 属性当成选中状态 */
function spSelectText(id){
  var el=document.getElementById(id);if(!el)return '';
  if(el.tagName==='SELECT'){
    var opts=Array.prototype.slice.call(el.options||[]);
    var opt=(typeof el.selectedIndex==='number'&&el.selectedIndex>=0&&el.options[el.selectedIndex])||opts.filter(function(o){return o.selected})[0]||opts.filter(function(o){return o.hasAttribute&&o.hasAttribute('selected')})[0];
    if(opt)return String(opt.textContent||'').trim();
    return String(el.value||'').trim();
  }
  return String(el.value||'').trim();
}
window._spUpdateFreqSave=function(){
  var g=spSelectText;
  var freq=g('spf_upfreq');
  if(SP_UPDATE_FREQS.indexOf(freq)<0){toast('刷新频率最低为每日一次，不支持实时','error');return;}
  var time=g('spf_uptime')||'02:00';
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)){toast('执行时点格式须为 HH:MM','error');return;}
  var day=Number(g('spf_upday'))||1;
  if(freq==='每月'&&(day<1||day>28)){toast('每月执行日须在 1–28 之间','error');return;}
  _spUpdateFreq={freq:freq,time:time,weekday:g('spf_upweek')||'周一',day:day};
  spRefresh();toast('画像更新频率已保存：'+spUpdateFreqText());spMetaSave();
};
/* ---- 风险评估模型：已有卡片默认只读，点「编辑」后解锁区间与等级，用「保存 / 取消」返回只读；不提供新增、删除区间或启停入口 ---- */
/* 一行一个完整的分数区间 [起始分 ～ 结束分]：只读态展示文本与等级徽标，编辑态才渲染输入框和等级下拉 */
function spRiskBandRow(b,tid,editing){
  var t=esc(tid||'new');
  var mnText=(typeof b.min==='number'&&isFinite(b.min))?esc(spRiskFmt(b.min)):'—';
  var mxText=(typeof b.max==='number'&&isFinite(b.max))?esc(spRiskFmt(b.max)):'—';
  if(!editing){
    return '<tr><td><span class="rm-view-range" style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-family:var(--font-num);font-weight:600">'+mnText+' ～ '+mxText+' 分</span></td>'+
      '<td>'+spRiskLevelBadge(b.level)+'</td></tr>';
  }
  var inputStyle='width:86px;height:34px;padding:0 8px;border:1px solid var(--color-border);border-radius:6px;font-size:13px;font-family:var(--font-num);text-align:center';
  var handler=' oninput="window._spRiskBandsSync(\''+t+'\')"';
  return '<tr>'+
    '<td><span class="rm-range" style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap">'+
      '<input type="number" class="rm-min" aria-label="分数区间起始分" min="0" max="100" step="0.1" inputmode="decimal" autocomplete="off" title="本风险等级分数区间的起始分（含本分），须与上一行结束分 +0.1 分首尾相接" value="'+mnText+'"'+handler+' style="'+inputStyle+'">'+
      '<span style="color:var(--color-text-muted)">～</span>'+
      '<input type="number" class="rm-max" aria-label="分数区间结束分" min="0" max="100" step="0.1" inputmode="decimal" autocomplete="off" title="本风险等级分数区间的结束分（含本分），须与下一行起始分 −0.1 分首尾相接" value="'+mxText+'"'+handler+' style="'+inputStyle+'">'+
      '<span style="font-size:12px;color:var(--color-text-muted)">分</span>'+
    '</span></td>'+
    '<td><select class="rm-level" aria-label="风险等级" style="height:34px;padding:0 8px;border:1px solid var(--color-border);border-radius:6px;font-size:13px">'+SP_RISK_LEVELS.map(function(l){return '<option'+(b.level===l?' selected':'')+'>'+esc(l)+'</option>'}).join('')+'</select></td></tr>';
}
function spRiskStatusHtml(tid,bands){
  var chk=spRiskBandsCheck(bands);
  return '<div class="sp-risk-msg'+(chk.ok?' ok':'')+'" id="spf_rmmsg_'+esc(tid)+'">'+(chk.ok?'✓ 分数区间从 0 到 100 首尾相接，无缺分、无重叠':esc(chk.msg))+'</div>';
}
/* 已有模型内联卡片：默认只读；点「编辑」进入编辑态后才出现区间输入、等级下拉和保存/取消；tid 为模型索引 */
function spRiskCardHtml(m,i){
  var tid=String(i);
  var editing=_spRiskEditingId===String(m.id);
  var head='<span style="font-family:var(--font-num);font-weight:700">'+esc(m.id)+'</span>'+(m.on?badge('已启用','badge-success'):badge('未启用','badge-gray'));
  var headBtns=editing
    ?'<button type="button" class="btn btn-ghost btn-sm" onclick="window._spRiskCancel(\''+esc(m.id)+'\')">取消</button><button type="button" class="btn btn-primary btn-sm" onclick="window._spRiskSave(\''+esc(m.id)+'\')">保存</button>'
    :'<button type="button" class="btn btn-primary btn-sm" onclick="window._spRiskEdit(\''+esc(m.id)+'\')">编辑</button>';
  var viewBands=spRiskBandsDerive((m&&m.bands&&m.bands.length)?m.bands:spRiskDefaultBands());
  var hint=editing?'<div style="margin-top:6px;font-size:12px;color:var(--color-text-muted)">每行选择一个分数区间（含起止分）。同一分数只能属于一个风险等级：已选区间不能重复，也不能被其他行包含或部分重叠；全部区间必须从 0 到 100 首尾相接，不缺分。输入时实时校验，有错误会标红并禁止保存。</div>':'';
  return '<div data-risk-model="'+esc(m.id)+'" data-risk-editing="'+(editing?'1':'0')+'" style="border:1px solid var(--color-border);border-radius:10px;padding:14px 16px;margin-bottom:12px;min-width:0">'+
    '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">'+head+
      '<span style="margin-left:auto;display:flex;gap:8px">'+headBtns+'</span></div>'+
    '<div class="sp-form-grid">'+
      '<div class="sp-form-row" style="grid-column:1 / -1"><label>分数区间 ⇒ 风险等级</label>'+
        '<div class="sp-table-wrap"><table class="data-table" style="min-width:520px"><thead><tr><th style="width:300px">分数区间</th><th style="width:130px">风险等级</th></tr></thead>'+
        '<tbody id="spf_rmbands_'+tid+'">'+viewBands.map(function(b){return spRiskBandRow(b,tid,editing)}).join('')+'</tbody></table></div>'+
        spRiskStatusHtml(tid,viewBands)+hint+'</div>'+
    '</div></div>';
}
/* 读取每行当前输入的两个边界（起始分与结束分都是独立可编辑字段），返回纯 Array（兼容 linkedom） */
function spRiskReadBound(tr,cls){
  var inp=tr?tr.querySelector(cls):null;
  var raw=inp?String(inp.value==null?'':inp.value).trim():'';
  return raw===''?NaN:Number(raw);
}
function spRiskBandRows(tid){
  var trs=document.querySelectorAll('#spf_rmbands_'+tid+' tr'),out=[];
  Array.prototype.forEach.call(trs,function(tr){
    var sel=tr.querySelector('.rm-level'),level='';
    /* 等级 option 不带 value 属性：按当前选中项文本读 */
    if(sel)level=spRiskSelectedVal(sel);
    out.push({min:spRiskReadBound(tr,'.rm-min'),max:spRiskReadBound(tr,'.rm-max'),level:level});
  });
  return out;
}
/* 输入即时校验：数值 → 交叉/重复占用 → 连续性，错误行两个边界标红并在下方显示第一条具体原因 */
window._spRiskBandsSync=function(tid){
  tid=tid||'new';
  var box=document.getElementById('spf_rmbands_'+tid);
  if(!box)return;
  var trs=Array.prototype.slice.call(box.querySelectorAll('tr'));
  trs.forEach(function(tr){
    Array.prototype.forEach.call(tr.querySelectorAll('.rm-min,.rm-max'),function(inp){inp.classList.remove('sp-risk-err');});
  });
  var bands=spRiskBandRows(tid);
  var chk=spRiskBandsCheck(bands);
  if(!chk.ok){
    [chk.index,chk.other].forEach(function(i){
      if(typeof i==='number'&&i>=0&&trs[i]){
        Array.prototype.forEach.call(trs[i].querySelectorAll('.rm-min,.rm-max'),function(inp){inp.classList.add('sp-risk-err');});
      }
    });
  }
  var msg=document.getElementById('spf_rmmsg_'+tid);
  if(msg){
    msg.textContent=chk.ok?'✓ 分数区间从 0 到 100 首尾相接，无缺分、无重叠':chk.msg;
    msg.className='sp-risk-msg'+(chk.ok?' ok':'');
  }
};
/* 只有点「编辑」才进入编辑态；未保存的输入只存在于 DOM，取消或离开页签即丢弃 */
window._spRiskEdit=function(id){
  var m=_spRiskModels.filter(function(x){return x.id===id})[0];if(!m)return;
  _spRiskEditingId=String(id);
  spRefresh();
};
window._spRiskCancel=function(id){
  var m=_spRiskModels.filter(function(x){return x.id===id})[0];if(!m||_spRiskEditingId!==String(id))return;
  _spRiskEditingId=null;
  spRefresh();
};
window._spRiskSave=function(id){
  var m=_spRiskModels.filter(function(x){return x.id===id})[0];
  if(!m||_spRiskEditingId!==String(id))return;
  var tid=String(_spRiskModels.indexOf(m));
  /* 严格校验落库：数值/单行倒挂/任意两行交叉重复/缺分/首尾边界任何一项不过都禁止保存，绝不静默改写用户输入 */
  var bands=spRiskBandRows(tid);
  var chk=spRiskBandsCheck(bands);
  if(!chk.ok){
    window._spRiskBandsSync(tid);
    toast('分数区间校验未通过，本次不保存：'+chk.msg,'error');
    var msg=document.getElementById('spf_rmmsg_'+tid);
    if(msg){msg.textContent='校验未通过，禁止保存：'+chk.msg;msg.className='sp-risk-msg';}
    return;
  }
  bands=bands.slice().sort(function(a,b){return a.min-b.min});
  /* 名称、说明与启用状态不在页面维护：保存区间时保留存档原值 */
  m.bands=bands;
  _spRiskEditingId=null;
  spMetaSave();spRefresh();
  toast('模型 '+id+' 已更新');
};
/* ---- 维度定义 CRUD（配置第一步）：新增 / 编辑 / 停用 / 启用都在弹窗内一并配置并校验权重 ---- */
function spDimWeightOfName(name){var r=_spWeights.filter(function(x){return x.dim===name})[0];return r?(Number(r.w)||0):0;}
/* 权重分配区：列出「本次变更生效后」参与评分的全部启用维度；新增时多一行新维度权重。 */
function spDimWeightHtml(rows){
  var sum=rows.reduce(function(s,r){return s+(Number(r.w)||0)},0);
  var trs=rows.map(function(r){
    var inpId=r.isNew?'spf_wnew':(r.target?'spf_wtarget':('spf_w_'+r.i));
    var attrs=r.isNew?' data-new="1"':' data-code="'+esc(r.code)+'"';
    var label=r.isNew?'<span id="spf_wnew_label">'+esc(r.label)+'</span> <small style="color:var(--color-caution-fg)">本次新增</small>'
      :'<span'+(r.target?' id="spf_wlabel_target"':'')+'>'+esc(r.label)+'</span>'+(r.tag?' <small style="color:var(--color-caution-fg)">'+esc(r.tag)+'</small>':'');
    return '<tr><td>'+label+'</td>'+
      '<td><input class="sp-dimw-in" id="'+inpId+'"'+attrs+' data-label="'+esc(r.isNew?'新维度':r.label)+'" type="number" min="0" max="100" step="1" value="'+(Number(r.w)||0)+'" onkeydown="return window._spDimWeightKey(event)" oninput="window._spDimWeightInput(this)" style="width:96px;padding:6px 8px;border:1px solid var(--color-border);border-radius:6px;font-family:var(--font-num)"> %</td></tr>';
  }).join('');
  return '<div id="spf_wbox" style="margin-top:14px;border-top:1px dashed var(--color-border);padding-top:12px;min-width:0">'+
    '<div style="font-weight:700;margin-bottom:6px">权重分配</div>'+
    '<table class="sp-dimw-table"><thead><tr><th>维度</th><th>权重</th></tr></thead><tbody>'+trs+'</tbody></table>'+
    '<div style="margin-top:8px;font-family:var(--font-num);font-weight:700">当前合计：<span id="spf_wtotal" style="color:'+(sum===100?'var(--color-success-fg)':'var(--color-danger-fg)')+'">'+sum+'%</span></div>'+
    '<div id="spf_werr" style="display:none;margin-top:6px;color:var(--color-danger-fg);font-weight:600"></div>'+
    '</div>';
}
function spDimWeightRows(d,mode){
  var rows=[],i=0;
  /* 停用一个启用维度时，它不再出现在分配区；启用一个已停用维度时，它要回到分配区并预填停用前保留的权重。 */
  var toggling=!!(mode==='toggle'&&d);
  var onDims=spDimSorted().filter(function(x){return x.on&&!(toggling&&x.code===d.code)});
  if(toggling&&!d.on)onDims=onDims.concat([d]);
  onDims.forEach(function(x){
    var isTarget=!!d&&x.code===d.code;
    rows.push({i:i++,code:x.code,label:x.name,w:spDimWeightOfName(x.name),target:isTarget,
      tag:(mode==='toggle'&&isTarget)?'本次启用':''});
  });
  if(mode==='add')rows.push({i:i++,isNew:true,label:'新维度',w:0});
  return rows;
}
window._spDimNameInput=function(v){
  var name=String(v||'').trim();
  var a=document.getElementById('spf_wnew_label');if(a)a.textContent=name||'新维度';
  var b=document.getElementById('spf_wlabel_target');if(b)b.textContent=name||'—';
  var n=document.getElementById('spf_wnew');if(n)n.setAttribute('data-label',name||'新维度');
  var t=document.getElementById('spf_wtarget');if(t)t.setAttribute('data-label',name||'维度');
};
/* 权重只接受非负整数：键入时拦截负号、正号、小数点、科学计数法等非数字字符；
   粘贴等绕过按键的输入在 input 事件里去掉开头的正负号，再走实时合计校验。 */
window._spDimWeightKey=function(e){
  e=e||window.event||{};
  if(e.ctrlKey||e.metaKey||e.altKey)return true;
  var k=e.key;
  if(typeof k==='string'&&k.length===1&&!/^\d$/.test(k)){
    if(typeof e.preventDefault==='function')e.preventDefault();
    return false;
  }
  return true;
};
window._spDimWeightInput=function(el){
  if(!el)return;
  var raw=String(el.value==null?'':el.value).trim();
  var clean=raw.replace(/^[+-]+/,'');
  if(clean!==raw)el.value=clean;
  window._spDimWeightChanged();
};
window._spDimWeightChanged=function(){
  var sum=0,bad=false;
  Array.prototype.forEach.call(document.querySelectorAll('#spf_wbox .sp-dimw-in'),function(el){
    var v=String(el.value==null?'':el.value).trim();
    if(/^\d+$/.test(v))sum+=Number(v);else bad=true;
  });
  var t=document.getElementById('spf_wtotal');
  if(t){t.textContent=bad?'—':(sum+'%');t.style.color=(!bad&&sum===100)?'var(--color-success-fg)':'var(--color-danger-fg)';}
  var e=document.getElementById('spf_werr');if(e)e.style.display='none';
};
/* 提交前统一校验：每项为 0–100 的整数，启用维度合计必须恰好 100。只读不改状态。 */
function spDimWeightDraft(){
  var fail=function(msg){
    var e=document.getElementById('spf_werr');if(e){e.textContent=msg;e.style.display='block';}
    toast(msg,'error');return null;
  };
  var ins=Array.prototype.slice.call(document.querySelectorAll('#spf_wbox .sp-dimw-in'));
  if(!ins.length)return fail('至少保留一个启用维度并为其分配权重');
  var out=[],sum=0;
  for(var i=0;i<ins.length;i++){
    var el=ins[i],raw=String(el.value==null?'':el.value).trim(),label=el.getAttribute('data-label')||'维度';
    if(!/^\d{1,3}$/.test(raw)||Number(raw)>100)return fail('「'+label+'」权重须为 0–100 的整数');
    var w=Number(raw);sum+=w;
    out.push({key:el.getAttribute('data-new')==='1'?'NEW':el.getAttribute('data-code'),w:w});
  }
  if(sum!==100)return fail('启用维度权重合计须为 100%，当前为 '+sum+'%'+(sum<100?'，还差 '+(100-sum)+'%':'，超出 '+(sum-100)+'%'));
  return out;
}
/* 校验通过后写入权重：按维度编码定位记录（改名不丢），新维度按名称写入。 */
function spDimApplyWeights(ws,newName,newW){
  ws.forEach(function(it){
    if(it.key==='NEW')return;
    var dm=spDimByCode(it.key);if(!dm)return;
    var rec=_spWeights.filter(function(x){return x.dim===dm.name})[0];
    if(!rec){rec={dim:dm.name,w:0};_spWeights.push(rec);}
    rec.w=it.w;
  });
  if(newName!=null){
    var rec2=_spWeights.filter(function(x){return x.dim===newName})[0];
    if(!rec2){rec2={dim:newName,w:0};_spWeights.push(rec2);}
    rec2.w=newW;
  }
}
function spDimFormBody(d,mode){
  return '<div class="sp-form-grid">'+
    '<div class="sp-form-row"><label>维度编码</label><input id="spf_dcode" placeholder="如：PATIENT" value="'+(d?esc(d.code):'')+'"'+(d?' disabled':'')+' style="font-family:var(--font-num);text-transform:uppercase"></div>'+
    '<div class="sp-form-row"><label>维度名称</label><input id="spf_dname" placeholder="如：病理诊断" value="'+(d?esc(d.name):'')+'" oninput="window._spDimNameInput(this.value)"></div>'+
    '<div class="sp-form-row" style="grid-column:1 / -1"><label>维度说明</label><input id="spf_ddesc" placeholder="该维度收纳哪一类画像信息" value="'+(d?esc(d.desc||''):'')+'"></div>'+
    '<div style="grid-column:1 / -1;min-width:0">'+spDimWeightHtml(spDimWeightRows(d,mode))+'</div>'+
  '</div>';
}
window._spDimAdd=function(){
  spModal('新增维度',spDimFormBody(null,'add'),
    '<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spDimSave()">保存</button>');
};
window._spDimEdit=function(code){
  var d=spDimByCode(code);if(!d)return;
  spModal('编辑维度 · '+d.code,spDimFormBody(d,'edit'),
    '<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spDimSave(\''+esc(d.code)+'\')">保存</button>');
};
window._spDimSave=function(code){
  var g=function(x){var el=document.getElementById(x);return el?String(el.value||'').trim():''};
  var name=g('spf_dname'),desc=g('spf_ddesc');
  if(!name){toast('请填写维度名称','error');return;}
  var dup=_spDims.filter(function(x){return x.name===name&&x.code!==code})[0];
  if(dup){toast('维度名称「'+name+'」已被 '+dup.code+' 使用','error');return;}
  var dc='';
  if(code){
    if(!spDimByCode(code)){toast('维度不存在','error');return;}
  }else{
    dc=g('spf_dcode').toUpperCase();
    if(!/^[A-Z][A-Z0-9_]{1,23}$/.test(dc)){toast('维度编码须为大写英文开头、2–24 位字母数字下划线','error');return;}
    if(spDimByCode(dc)){toast('维度编码 '+dc+' 已存在','error');return;}
  }
  /* 先校验权重，不通过则弹窗保留、维度与权重均不改动。 */
  var ws=spDimWeightDraft();if(!ws)return;
  if(code){
    var d=spDimByCode(code);
    var oldName=d.name;
    d.name=name;d.desc=desc;
    spDimRename(oldName,name);
    spDimApplyWeights(ws);
    spDimSyncWeights();
    toast('维度 '+code+' 已更新，权重合计 100%'+(oldName!==name?'（要素 / 权重已同步改名）':''));
  }else{
    var maxOrder=_spDims.reduce(function(s,x){return Math.max(s,x.order||0)},0);
    _spDims.push({code:dc,name:name,desc:desc,on:true,order:maxOrder+1});
    var nw=ws.filter(function(it){return it.key==='NEW'})[0];
    spDimApplyWeights(ws,name,nw?nw.w:0);
    spDimSyncWeights();
    /* 新维度只建立分类；其要素及映射分别在后续两个模块维护。 */
    toast('新增维度 '+dc+' · '+name+' 成功，权重合计 100%');
  }
  document.querySelectorAll('[data-sp-close]').forEach(function(b){b.click()});
  spRefresh();spMetaSave();
};
window._spDimToggle=function(code){
  var d=spDimByCode(code);if(!d)return;
  var next=!d.on;
  var body='<div class="sp-form-grid"><div class="sp-form-row" style="grid-column:1 / -1;min-width:0">'+spDimWeightHtml(spDimWeightRows(d,'toggle'))+'</div></div>';
  spModal((next?'启用':'停用')+'维度 · '+d.name,body,
    '<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spDimToggleSave(\''+esc(d.code)+'\')">'+(next?'启用':'停用')+'并保存</button>');
};
window._spDimToggleSave=function(code){
  var d=spDimByCode(code);if(!d)return;
  var ws=spDimWeightDraft();if(!ws)return;
  var next=!d.on;
  d.on=next;
  spDimApplyWeights(ws);
  spDimSyncWeights();
  document.querySelectorAll('[data-sp-close]').forEach(function(b){b.click()});
  spRefresh();spMetaSave();
  toast('维度 '+d.name+' 已'+(next?'启用':'停用')+(next?'':'，其下画像要素不再参与评分')+'，权重合计 100%');
};
window._spDimDel=function(code){
  var d=spDimByCode(code);if(!d)return;
  if(d.on){toast('维度「'+d.name+'」处于启用状态，不能删除；先停用再删除','error');return;}
  var used=spDimFieldCount(d.name);
  if(used){toast('维度「'+d.name+'」下还有 '+used+' 个画像要素，不能删除；先改绑到其它维度','error');return;}
  if(_spDims.length<=1){toast('至少保留一个维度','error');return;}
  _spDims=_spDims.filter(function(x){return x.code!==code});
  spDimSyncWeights();
  spRefresh();spMetaSave();
  toast('维度 '+code+' 已删除，权重记录已同步移除');
};
/* ---- 要素 CRUD ---- */
/* 合并列表以“启用/停用”统一展示和控制要素及其映射：有规则时两者同步切换。 */
window._spElemToggle=function(id){
  var el=_spElements.filter(function(x){return x.id===id})[0];if(!el)return;
  var r=spElemRuleOf(el),on=!(el.on&&(!r||r.on));
  el.on=on;if(r)r.on=on;
  spRefresh();toast((r?'要素与映射规则 ':'画像要素 ')+id+' 已'+(on?'启用':'停用'));spMetaSave();
};
/* 系统字段下拉只属于映射规则；未知历史键保留并明确标为未注册。 */
function spRuleFieldOptions(rule){
  var cur=(rule&&rule.fieldKey)||'',groups={};
  SP_PROFILE_FIELDS.forEach(function(f){(groups[f.dim]=groups[f.dim]||[]).push(f)});
  var order=spDimNames(false);
  Object.keys(groups).forEach(function(d){if(order.indexOf(d)<0)order.push(d)});
  var out='';
  order.forEach(function(d){
    var list=groups[d];if(!list||!list.length)return;
    out+='<optgroup label="'+esc(d)+'">'+list.map(function(f){
      return '<option value="'+esc(f.key)+'"'+(cur===f.key?' selected':'')+'>'+esc(f.label)+' · '+esc(f.key)+'</option>';
    }).join('')+'</optgroup>';
  });
  if(cur&&!spProfileField(cur))out+='<option value="'+esc(cur)+'" selected>'+esc(cur)+'（历史字段未注册）</option>';
  return out;
}
/* 画像要素与取数映射统一表单：业务元数据 + 绑定的映射规则一次保存；
   字段类型由所选系统字段派生只读展示，取值范围随编码体系与映射字段在数据层生效。 */
function spElemFormBody(el){
  var curDim=el?el.dim:'';
  var liveDims=spDimList(true);
  var defDim=curDim||(liveDims[0]?liveDims[0].name:'');
  var dimOpts=liveDims.map(function(d){return '<option value="'+esc(d.name)+'"'+(defDim===d.name?' selected':'')+'>'+esc(d.name)+'</option>'}).join('');
  if(curDim&&!liveDims.some(function(d){return d.name===curDim}))dimOpts+='<option value="'+esc(curDim)+'" selected>'+esc(curDim)+'（已停用）</option>';
  var cons=spElemConsValue(el);
  var consOpts=SP_ELEM_CONSTRAINTS.map(function(c){return '<option value="'+c.v+'"'+(cons===c.v?' selected':'')+'>'+esc(c.label)+'</option>'}).join('');
  var r=el?spElemRuleOf(el):null;
  var ruleField=r&&r.fieldKey?r.fieldKey:'';
  var kind=r&&r.kind==='derived'?'derived':'registry';
  var typeKey=(r&&spProfileField(ruleField))?ruleField:(el?spElemFieldKey(el):'');
  var derivedType=typeKey?spElemTypeOf(typeKey):'';
  var curCodes=(el&&el.codes)||'';
  var codeOpts='<option value="" selected>— 不关联 —</option>'+SP_CODE_SYSTEMS.map(function(c){return '<option value="'+esc(c.id)+'"'+(curCodes===c.id?' selected':'')+'>'+esc(c.name)+'</option>'}).join('');
  var fOpts='<option value="">— 请选择系统字段 —</option>'+spRuleFieldOptions(r);
  return '<div class="sp-form-grid">'+
    '<div class="sp-form-row"><label>所属维度</label><select id="spf_dim">'+dimOpts+'</select></div>'+
    '<div class="sp-form-row"><label>要素名称</label><input id="spf_name" placeholder="如：治疗不良反应" value="'+(el?esc(el.name):'')+'"></div>'+
    '<div class="sp-form-row"><label>约束条件</label><select id="spf_cons">'+consOpts+'</select></div>'+
    '<div class="sp-form-row" style="grid-column:1 / -1"><label>关联编码体系</label><select id="spf_codes">'+codeOpts+'</select></div>'+
    '<div class="sp-form-sep">映射规则</div>'+
    '<div class="sp-form-row"><label>系统字段</label><select id="spf_rfield" onchange="window._spElemFieldChange(this.value)">'+fOpts+'</select></div>'+
    '<div class="sp-form-row"><label>取数方式</label><select id="spf_rkind"><option value="registry"'+(kind==='registry'?' selected':'')+'>字段读取</option><option value="derived"'+(kind==='derived'?' selected':'')+'>转换 / 派生</option></select></div>'+
    '<div class="sp-form-row"><label>字段类型</label><div class="sp-form-ro'+(derivedType?'':' empty')+'" id="spf_type">'+esc(derivedType||'未派生')+'</div></div>'+
    '<div class="sp-form-row" style="grid-column:1 / -1"><label>转换口径</label>'+
      '<textarea id="spf_rexpr" rows="4" style="width:100%;font-family:var(--font-num);font-size:13px;padding:8px 10px;border:1px solid var(--color-border);border-radius:8px;resize:vertical" placeholder="例：datediff($DE03$, $TR04$)">'+esc(r?r.expr||'':'')+'</textarea></div>'+
  '</div>';
}
/* 选系统字段后立即反显派生的字段类型；未选或历史未注册字段显示未派生 */
window._spElemFieldChange=function(fieldKey){
  var box=document.getElementById('spf_type');if(!box)return;
  var t=fieldKey&&spProfileField(fieldKey)?spElemTypeOf(fieldKey):'';
  box.textContent=t||'未派生';
  box.className='sp-form-ro'+(t?'':' empty');
};
window._spElemAdd=function(){
  spModal('新增画像要素',spElemFormBody(null),
    '<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spElemSave()">保存</button>',760);
};
window._spElemEdit=function(id){
  var el=spElemById(id);if(!el)return;
  spModal('编辑画像要素 · '+id,spElemFormBody(el),
    '<button class="btn btn-ghost" data-sp-close>取消</button><button class="btn btn-primary" onclick="window._spElemSave(\''+id+'\')">保存</button>',760);
};
/* 读取控件值：select 优先取选中 option 的 value，没有 value 属性时取文本。
   原生 DOM 两种都正确；linkedom 里无 value 属性的 option 其 select.value 恒为空，
   因此显式读选中项，保证浏览器与测试环境一致。 */
function spFormValue(id){
  var el=document.getElementById(id);if(!el)return '';
  if(el.tagName==='SELECT'){
    var opts=Array.prototype.slice.call(el.options||[]);
    /* 先看运行时选中项，再退回渲染时的 selected 属性：
       用户切换下拉后属性不会更新，只认属性会把值读回旧选项 */
    var sel=opts.filter(function(o){return o.selected})[0]||opts.filter(function(o){return o.hasAttribute('selected')})[0];
    if(!sel)return '';
    var v=sel.getAttribute('value');
    return String(v!==null?v:(sel.textContent||'')).trim();
  }
  return String(el.value||'').trim();
}
window._spElemSave=function(id){
  var g=spFormValue;
  var name=g('spf_name'),dim=g('spf_dim');
  if(!name){toast('请填写要素名称','error');return;}
  if(!dim||!spDimOf(dim)){toast('请选择已定义的所属维度','error');return;}
  var dup=_spElements.filter(function(x){return x.id!==id&&x.dim===dim&&x.name===name})[0];
  if(dup){toast('维度「'+dim+'」下已有同名要素 '+dup.id,'error');return;}
  var cons=g('spf_cons')||'none';
  var codes=g('spf_codes');
  /* 字段类型不落库：始终按映射的系统字段实时派生；取值范围继续跟随编码体系与映射字段生效 */
  var rec={dim:dim,name:name,
    /* 约束条件只有 必填 / 非必填：req 由下拉决定，uniq 恒为 false */
    req:cons==='req',uniq:false,
    codes:codes};
  var el=id?spElemById(id):null;
  if(id&&!el)return;
  var target=el?spElemRuleOf(el.id):null;
  var fieldKey=g('spf_rfield'),kind=g('spf_rkind')==='derived'?'derived':'registry',expr=g('spf_rexpr');
  /* 可以暂不配置映射；但只要选/填了任一映射内容，或该要素已有规则，就一次性校验并同步 */
  var hasRule=!!target||!!fieldKey||kind==='derived'||!!expr;
  if(hasRule){
    if(!fieldKey||!spProfileField(fieldKey)){toast(target?'映射规则必须关联已注册的系统字段':'配置映射时请选择已注册的系统字段','error');return;}
    if(kind==='derived'&&!expr){toast('转换 / 派生规则须填写转换口径','error');return;}
    var chk=spExprCheck(expr);
    if(!chk.ok){toast('转换表达式不合法：'+chk.msg,'error');return;}
  }
  /* 全部校验通过后再同时写要素与绑定规则，避免只保存一半 */
  var rid=target?target.id:'';
  if(el){
    Object.keys(rec).forEach(function(k){el[k]=rec[k]});
    if('type' in el)delete el.type;
  }else{
    var n=1;_spElements.forEach(function(x){var m=/\d+$/.exec(x.id);if(m)n=Math.max(n,parseInt(m[0],10)+1)});
    var nid='PE'+String(n).padStart(2,'0');
    el=Object.assign({id:nid,on:true},rec);
    _spElements.push(el);
  }
  if(hasRule){
    /* 来源由字段注册表派生，字段未登记来源时保留空串而不是编造 */
    var source=spElemRuleSource(fieldKey);
    if(target){
      target.source=source;target.fieldKey=fieldKey;target.kind=kind;target.expr=expr;
    }else{
      rid=spElemRuleNextId();
      _spMapRules.push({id:rid,elementId:el.id,source:source,fieldKey:fieldKey,kind:kind,expr:expr,legacyExpr:'',on:true});
    }
  }
  if(id)toast('要素 '+el.id+' 已更新'+(rid?'，映射规则 '+rid+' 已同步':'，暂未配置映射'));
  else toast('新增要素 '+el.id+' 成功'+(rid?'，映射规则 '+rid+' 已配置':'，暂未配置映射'));
  document.querySelectorAll('[data-sp-close]').forEach(function(b){b.click()});
  spRefresh();spMetaSave();
};
window._spElemView=function(id){
  var el=spElemById(id);if(!el)return;
  var fkey=spElemFieldKey(el);
  var fn=fkey?spFieldFn(fkey):function(){return false};
  var ok=tumorEvents.filter(fn),miss=tumorEvents.filter(function(e){return !fn(e)});
  var cov=Math.round(ok.length/tumorEvents.length*100);
  var cs=el.codes?spCodeSystemInfo(el.codes):null;
  var dim=spDimOf(el.dim);
  var body='<div class="sp-kv-grid" style="grid-template-columns:repeat(2,1fr)">'+
    spKv('要素编号',el.id)+spKv('所属维度',dim?dim.name+'（'+dim.code+'）':(el.dim||'未绑定')+' · 维度不存在')+
    spKv('要素名称',el.name)+spKv('字段类型定义',spElemTypeOf(fkey)||'未派生（待配置映射）')+
    spKv('约束条件',spElemConsText(el))+spKv('取值范围定义',el.domain||'未限制')+
    spKv('关联编码体系',cs?(cs.dictId?cs.dictId+' · '+cs.dictName:cs.name):'未关联')+
    spKv('映射配置状态',fkey?'已配置':'未配置有效映射')+spKv('状态',el.on?'已启用':'已停用')+
    '</div>'+
    (fkey?'<div style="margin-top:14px"><div style="font-weight:700;margin-bottom:8px">该要素缺失记录（'+miss.length+' 例 · 覆盖率 '+cov+'%）</div>'+
    (miss.length?'<div class="sp-table-wrap"><table class="data-table" style="min-width:620px"><thead><tr><th class="txt">姓名</th><th class="txt">医院</th><th class="txt">地区</th><th class="ops">操作</th></tr></thead><tbody>'+
      miss.map(function(e){return '<tr><td class="txt">'+esc(e.patient)+'</td><td class="txt">'+esc(e.hospital)+'</td><td class="txt">'+esc(e.city)+'</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="window._spGoPatient(\''+e.id+'\')">打开画像</button></td></tr>'}).join('')+
      '</tbody></table></div>':'<div style="color:var(--color-success-fg);font-size:13px">全部患者均已覆盖</div>')+'</div>':'');
  spModal('画像要素明细 · '+el.id,body,'<button class="btn btn-ghost" data-sp-close>关闭</button>');
};
/* 映射规则按稳定规则编号定位，不受当前筛选影响。 */
window._spToggleRule=function(id){
  var r=_spMapRules.filter(function(x){return x.id===id})[0];if(!r)return;
  r.on=!r.on;spRefresh();toast('规则 '+id+' 已'+(r.on?'启用':'停用'));spMetaSave();
};
/* 逻辑表达式语法校验：$字段$ 成对、括号配对、函数名在白名单内、引用字段存在 */
var SP_EXPR_FUNCS=['age','datediff','count','ratio','if','sum','max','min','year','month'];
function spExprCheck(expr){
  var s=String(expr||'').trim();
  if(!s)return {ok:true,msg:''};
  if((s.split('$').length-1)%2)return {ok:false,msg:'$字段$ 未成对'};
  var depth=0;
  for(var i=0;i<s.length;i++){
    if(s[i]==='(')depth++;else if(s[i]===')'){depth--;if(depth<0)return {ok:false,msg:'括号不配对'}}
  }
  if(depth)return {ok:false,msg:'括号不配对'};
  var fnRe=/([A-Za-z_][A-Za-z0-9_]*)\s*\(/g,m;
  while((m=fnRe.exec(s))){if(SP_EXPR_FUNCS.indexOf(m[1].toLowerCase())<0)return {ok:false,msg:'未支持的函数 '+m[1]+'()'}}
  var refs=s.match(/\$([^$]+)\$/g)||[];
  for(var j=0;j<refs.length;j++){
    var name=refs[j].slice(1,-1).trim();
    /* 表达式可引用要素 ID / 名称或注册字段 key；不再从要素对象读取来源绑定。 */
    var hit=spProfileField(name)
      ||_spElements.some(function(e){return e.id===name||e.name===name})
      ||SP_PROFILE_FIELDS.some(function(f){return f.label===name||f.key===name});
    if(!hit)return {ok:false,msg:'引用了未定义要素 '+name};
  }
  return {ok:true,msg:''};
}
/* ---- NLP 提取：已迁至 sp-nlp（portrait-ingest.js），此处不再保留处理入口 ---- */
/* ---- 校验与报告 ---- */
window._spCheckView=function(id){
  var c=SP_CHECKS.filter(function(x){return x.id===id})[0];if(!c)return;
  var res=c.run();
  var body='<div class="sp-kv-grid" style="grid-template-columns:repeat(2,1fr)">'+
    spKv('校验项',c.name)+spKv('执行时间',_spCheckTime)+spKv('异常数',res.bad.length+' 例')+spKv('结论',res.detail)+
    '</div>'+
    (res.bad.length?'<div style="margin-top:14px"><div style="font-weight:700;margin-bottom:8px">异常患者</div>'+
      '<div class="sp-table-wrap"><table class="data-table" style="min-width:620px"><thead><tr><th class="txt">姓名</th><th class="txt">医院</th><th class="txt">地区</th><th class="ops">操作</th></tr></thead><tbody>'+
      res.bad.map(function(e){return '<tr><td class="txt">'+esc(e.patient)+'</td><td class="txt">'+esc(e.hospital)+'</td><td class="txt">'+esc(e.city)+'</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="window._spGoPatient(\''+e.id+'\')">打开画像</button></td></tr>'}).join('')+
      '</tbody></table></div>':'');
  spModal('校验明细 · '+id+' '+c.name,body,'<button class="btn btn-ghost" data-sp-close>关闭</button>');
};
window._spGoPatient=function(pid){
  document.querySelectorAll('[data-sp-close]').forEach(function(b){b.click()});
  _wbDetail=pid;
  if(typeof navigateTo==='function')navigateTo('sp-patients');
  else{_spSub='workbench';spRefresh();}
};
window.SpecialtyRiskSource={
  list:function(){return tumorEvents.map(function(e){return {
    id:e.id,patient:e.patient,site:e.site,hospital:e.hospital,region:e.region||e.city,
    screenResult:e.screenResult,followStatus:e.followStatus,lastFu:e.lastFu,dead:e.vitalStatus==='死亡'
  }})},
  open:function(id){if(!tumorEvents.some(function(e){return e.id===id}))return false;window._spGoPatient(id);return true}
};
/* ---- 指标明细表导出 ---- */
function spDownload(name,text){
  var blob=new Blob(['\ufeff'+text],{type:'text/plain;charset=utf-8'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href)},4000);
}
function spCsvCell(v){
  v=String(v==null?'':v);
  return /[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;
}
/* ---- 主入口 ---- */
var _spSub='workbench';
function render(sub){
  /* 带子页参数 = 从左侧菜单/面包屑重新进入：退出快照只读详情，回到该子页本身；重新进入配置页时退出风险卡片编辑态 */
  if(sub&&_spSnapDetailId)window._spSnapExit();
  if(sub)_spSub=sub;
  if(sub==='config')_spRiskEditingId=null;
  /* 只有两个子页；旧链接（如已删除的 overview / dashboard）回落到患者画像，避免空白页 */
  if(['workbench','config'].indexOf(_spSub)<0)_spSub='workbench';
  window._spBindMap();
  var content='';
  if(_spSub==='workbench')content=renderWorkbench();
  else if(_spSub==='config')content=renderConfig();
  return '<div style="padding:0"><div id="spMainContent">'+content+'</div></div>';
}
window.renderSpecialtyPortrait=render;
/* 画像字段字典与患者数据对外暴露：数据接入 / 解析复核模块（portrait-ingest.js）的
   字段映射目标与提取结果都取自同一份字典，不另维护第二份对照表。 */
window.SP_PROFILE_FIELDS=SP_PROFILE_FIELDS;
/* 画像分区（患者基础 / 肿瘤特征 / 诊疗过程 / 随访与结局）：数据质控中心的
   「画像版本快照」对比页按同一套分区组织字段，避免各写一份分组口径。 */
window.SP_PROFILE_SECTIONS=SP_PROFILE_SECTIONS;
window.SP_EXAMS=SP_EXAMS;
window.spProfileRead=spProfileRead;
window.spProfileField=spProfileField;
/* 患者队列也要暴露：数据接入 / 解析复核模块要按同一批患者生成抓取与提取结果 */
window.tumorEvents=tumorEvents;

/* ---------------------------------------------------------------------------
 * 画像 QC 对外接口（数据质控中心专用）
 *
 * 数据质控中心（qc-center-sources.js）的「偏差事件」全部由专科画像的质控结果生成，
 * 不另造一份数据。这里把画像侧「哪条瘤例有哪个问题、问题现在还在不在」的判定
 * 收敛成一组只读接口 + 一组回写接口，避免接入层去碰 spQc* 的内部缓存。
 *
 *   只读：listIssues()          全队列问题清单（缺字段 + 内置异常 / 采集核验规则）
 *         issueOf(事件ID)       单条瘤例的问题清单
 *         hasIssue(...)         某问题是否仍存在（复核 / 归档前重算用）
 *   回写：confirmReviewed()     把某问题标为「已核对」，画像抽屉不再重复提醒
 *         reopen()               撤回核对标记（驳回改派时用）
 *         openDrawer()           从质控中心跳回该瘤例的「数据质检与补录」抽屉
 *
 * 口径说明：画像只提供「问题是否存在」的事实，不写判断结论。
 * 质控中心的偏差事件是否关闭由责任人修正 + 审核人验证决定；
 * 「源数据已修复」是指这里重算后问题不再命中。
 * ------------------------------------------------------------------------- */
window.SP_QC_API = {
  /* 问题来源枚举：与 SP_QC_RULES / 采集核验规则的语义对齐 */
  LEVELS: { '严重': 3, '警告': 2, '提示': 1 },

  /* 单条瘤例的问题清单：缺失字段（missing）+ 异常规则（abnormal）+ 采集核验规则（verify） */
  issueOf: function (eventId) {
    var e = spQcEventById(eventId);
    if (!e) return null;
    var audit = spQcAudit(e);
    var verify = [];
    try {
      _spVerifyRules.filter(function (r) { return r && r.on; }).forEach(function (r) {
        var hit = spVerifyHitOf(r, e);
        /* field 带出去：接入层据此判断该派给哪个科室 */
        if (hit) verify.push({ ruleId: r.id, ruleName: r.name, level: r.level, message: r.message, block: !!r.block, current: hit.current, field: r.field, objA: r.field, numField: r.field });
      });
      verify.sort(function (a, b) {
        return (window.SP_QC_API.LEVELS[b.level] || 0) - (window.SP_QC_API.LEVELS[a.level] || 0);
      });
    } catch (err) { verify = []; }
    return {
      eventId: e.id, reportCardNo: spReportCardNo(e), patient: e.patient,
      hospital: e.hospital, city: e.city, dept: '', doctor: '',
      missing: audit.missing.map(function (m) {
        return {
          key: m.key, label: m.label, dim: m.dim, text: m.text, hint: m.hint,
          sourceLabel: m.sourceLabel, derived: !!(m.derived || (SP_QC_DERIVED[m.key] || '')),
          /* 派生字段（推算/推导）不能直接人工补录，必须回源字段修；
             质控中心据此决定这条事件该派给谁、能不能直接改。 */
          rule: 'missing'
        };
      }),
      abnormal: audit.abnormal.map(function (a) {
        return {
          ruleId: a.ruleId, name: a.name, level: a.level, dim: a.dim,
          current: a.current, suggest: a.suggest, rule: 'abnormal'
        };
      }),
      verify: verify
    };
  },

  /* 全队列问题清单：质控中心接入层用这个生成/更新偏差事件 */
  listIssues: function (opts) {
    opts = opts || {};
    var ids = opts.eventIds;
    var list = (tumorEvents || []).filter(function (e) {
      return !ids || ids.indexOf(e.id) >= 0;
    });
    return list.map(function (e) {
      var it = window.SP_QC_API.issueOf(e.id);
      var count = it.missing.length + it.abnormal.length + it.verify.length;
      return it ? Object.assign(it, { count: count }) : null;
    }).filter(Boolean);
  },

  /* 某问题是否仍存在：key 为缺失字段 key / 规则 id（QC-xx 或采集核验规则 id） */
  hasIssue: function (eventId, kind, key) {
    var it = window.SP_QC_API.issueOf(eventId);
    if (!it) return false;
    if (kind === 'missing') return it.missing.some(function (m) { return m.key === key; });
    if (kind === 'abnormal') return it.abnormal.some(function (a) { return a.ruleId === key; });
    if (kind === 'verify') return it.verify.some(function (v) { return v.ruleId === key; });
    return false;
  },

  /* 已核对的规则（画像抽屉里人工确认过、不再提醒的），供质控中心判断是否已有结论 */
  ignoredRules: function (eventId) {
    var e = spQcEventById(eventId);
    if (!e) return [];
    return spQcIgnoredRules(e).map(function (r) { return r.id; });
  },

  /* 已补录记录：人工在画像里补过的值，可作为「源数据已修复」的佐证 */
  supplements: function (eventId) {
    var e = spQcEventById(eventId);
    return e ? spQcSuppList(e) : [];
  },

  /* 某个字段此刻在画像里的取值：质控中心拿它填「修正后」，
     key 取缺失字段 key（如 tfirst）或规则里比较的字段；__modes 是六类治疗方式的合并值。
     查不到返回 null，由调用方自己写状态说明，不在这里编值。 */
  fieldText: function (eventId, key) {
    var e = spQcEventById(eventId);
    if (!e) return null;
    if (key === '__modes') {
      var names = SP_MODES.map(function (m, i) {
        var r = spProfileRead(e, 'mode' + i);
        return r.state === 'valid' && /^有/.test(String(r.text)) ? m : '';
      }).filter(Boolean);
      return { text: names.join('、'), state: names.length ? 'valid' : 'missing' };
    }
    var f = null;
    try { f = spProfileField(key); } catch (err) { f = null; }
    if (!f) return null;
    var r = spProfileRead(e, key);
    return { text: r.text, state: r.state };
  },

  /* ---- 回写 ---- */
  /* 标为已核对：problem 形如 {kind:'abnormal'|'verify', key:'QC-05'}；
     缺失字段的「已核对」由补录动作本身完成，不走这里。 */
  confirmReviewed: function (eventId, kind, key, opts) {
    var e = spQcEventById(eventId);
    if (!e) return { ok: false, msg: '瘤例不存在' };
    if (kind === 'missing') return { ok: false, msg: '缺失字段请通过补录确认，不用核对标记' };
    var ruleId = key;
    if (kind === 'verify') {
      var rule = _spVerifyRules.filter(function (r) { return r.id === key; })[0];
      if (!rule) return { ok: false, msg: '核验规则不存在' };
      ruleId = rule.id;
    } else {
      var known = SP_QC_RULES.some(function (r) { return r.id === key; });
      if (!known) return { ok: false, msg: '异常规则不存在' };
    }
    spQcIgnoreSet(e, ruleId);
    var log = spQcLogPush({
      action: '核对确认', patient: e.patient, eventId: e.id, tumor: spReportCardNo(e),
      field: ruleId, note: '来源：数据质控中心 · 偏差事件处理'
    });
    /* 提交修正时画像已由 _spAutoSnapForRecord 留档一次，来源层可跳过这次重复留档 */
    if (!(opts && opts.skipAutoSnapshot)) spAutoSnapshotForChange(e, log);
    return { ok: true };
  },

  /* 撤回核对标记：审核驳回、或源数据变化后重新进入待办 */
  reopen: function (eventId, kind, key) {
    var e = spQcEventById(eventId);
    if (!e) return { ok: false, msg: '瘤例不存在' };
    spQcIgnoreClear(e, key);
    var log = spQcLogPush({
      action: '撤销核对', patient: e.patient, eventId: e.id, tumor: spReportCardNo(e),
      field: key, note: '来源：数据质控中心 · 审核不通过退回'
    });
    spAutoSnapshotForChange(e, log);
    return { ok: true };
  },

  /* 跳回该瘤例的画像质检抽屉（质控中心「查看原始数据」入口） */
  openDrawer: function (eventId, tab) {
    var e = spQcEventById(eventId);
    if (!e) return false;
    var owner = spPatientKey(e);
    var first = (tumorEvents || []).filter(function (x) { return spPatientKey(x) === owner; })[0];
    if (first && first.id !== eventId) {
      /* 多原发患者：先切到对应瘤例再开抽屉，否则打开的会是另一个瘤例 */
      if (typeof window._spSwitchTumor === 'function') window._spSwitchTumor(eventId);
    }
    window._spQcOpen(eventId);
    if (tab && window._spQcDrawer) window._spQcDrawer.tab = tab;
    return true;
  },

  /* 字段中文名 / 分区，供质控中心展示时与画像同口径 */
  fieldLabel: function (key) {
    var f = spProfileField(key);
    return f ? f.label : key;
  },

  /* 已启用核验规则条数：统一待办在「画像核验 0 条」时用来区分
     「规则没配」与「队列全部合规」两种完全不同的原因 */
  verifyRuleCount: function () {
    return (_spVerifyRules || []).filter(function (r) { return r && r.on; }).length;
  },

  /* ---- 缺失字段补录（数据质控中心「提交修正」用） ----
     画像抽屉里的补录走同一套 spQcSuppSet / spQcSuppClear：
     补录值写入后 spProfileRead 会优先取它，因此缺失判定随之消失，
     质控中心回查 hasIssue 即为 false，验证才能通过。
     这里只开放「缺失字段」的补录；派生字段不允许直接补录（要回源字段修）。 */
  supplement: function (eventId, fieldKey, value, meta) {
    var e = spQcEventById(eventId);
    if (!e) return { ok: false, msg: '瘤例不存在' };
    if (!fieldKey) return { ok: false, msg: '缺少字段' };

    /* 「治疗方式（六类）」是 mode0…mode5 六个模式位的合并项。
       它不接受单值，但可接受对象 {mode0:'有', mode1:'明确无', …}：
       逐项写入后 spModeState 逐个变有效，合并缺失项自然消失。
       传字符串则明确拒绝——写入一个无意义的覆盖值只会让数据更脏。 */
    if (fieldKey === '__modes') {
      if (!value || typeof value !== 'object') {
        return { ok: false, msg: '治疗方式需逐项填写（有 / 明确无），共六类' };
      }
      var filled = 0, errors = [];
      SP_MODES.forEach(function (mode, i) {
        var k = 'mode' + i;
        if (!(k in value)) return;
        var v = String(value[k] || '').trim();
        if (['有', '明确无'].indexOf(v) < 0) { errors.push(mode + ' 取值须为「有」或「明确无」'); return; }
        spQcSuppSet(e, k, v, meta);
        filled++;
      });
      if (errors.length) return { ok: false, msg: errors.join('；') };
      if (!filled) return { ok: false, msg: '请至少填写一项治疗方式' };
      var modeLog = spQcLogPush({
        action: '人工补录', patient: e.patient, eventId: e.id, tumor: spReportCardNo(e),
        field: '治疗方式（六类）', note: '来源：数据质控中心 · 偏差事件修正（逐项登记）'
      });
      spAutoSnapshotForChange(e, modeLog);
      var left = SP_MODES.filter(function (m, i) { return spProfileRead(e, 'mode' + i).state === 'missing'; });
      return {
        ok: true,
        state: left.length ? 'missing' : 'valid',
        text: left.length ? ('仍缺：' + left.join('、')) : '六类均已登记'
      };
    }

    var err = spQcValidate(fieldKey, value);
    if (err) return { ok: false, msg: err };
    if (SP_QC_DERIVED[fieldKey]) {
      return { ok: false, msg: '该字段为派生值（' + SP_QC_DERIVED[fieldKey] + '），请到对应源字段修正后重新校验' };
    }
    spQcSuppSet(e, fieldKey, value, meta);
    var log = spQcLogPush({
      action: '人工补录', patient: e.patient, eventId: e.id, tumor: spReportCardNo(e),
      field: fieldKey, note: '来源：数据质控中心 · 偏差事件修正'
    });
    spAutoSnapshotForChange(e, log);
    var after = spProfileRead(e, fieldKey);
    return { ok: true, state: after.state, text: after.text };
  },

  /* 撤销补录：审核驳回时把补录值撤掉，问题重新回到清单 */
  unsupplement: function (eventId, fieldKey) {
    var e = spQcEventById(eventId);
    if (!e) return { ok: false, msg: '瘤例不存在' };
    /* 合并项的补录落在六个模式位上，撤销也要逐个清，
       否则驳回后「治疗方式」看起来仍已登记，问题不会回到清单。 */
    if (fieldKey === '__modes') {
      for (var i = 0; i < SP_MODES.length; i++) spQcSuppClear(e, 'mode' + i);
    } else {
      spQcSuppClear(e, fieldKey);
    }
    var log = spQcLogPush({
      action: '撤销补录', patient: e.patient, eventId: e.id, tumor: spReportCardNo(e),
      field: fieldKey, note: '来源：数据质控中心 · 审核不通过退回'
    });
    spAutoSnapshotForChange(e, log);
    return { ok: true };
  },

  /* 字段补录所需的元信息：类型 / 可选值 / 校验规则 / 是否派生 */
  fieldMeta: function (fieldKey) {
    var f = spProfileField(fieldKey);
    if (!f) return null;
    return {
      key: f.key, label: f.label, dim: f.dim, kind: f.kind,
      source: f.source, rule: f.rule,
      derived: SP_QC_DERIVED[fieldKey] || '',
      type: spQcFieldType(fieldKey, f),
      options: SP_QC_SELECTS[fieldKey] || null
    };
  },
  /* 偏差修正的下拉选项：字段 → 画像要素的映射/编码体系 → 字典项。
     要素配了关联编码体系时按字典维护的启用项给值；体系暂无字典项（如 B1/B2 专页维护）
     时回退到画像分类选项，避免给出空下拉。返回 [] 表示该字段没有可枚举的修正值。 */
  fieldFixOptions: function (fieldKey) {
    if (!fieldKey) return [];
    var el = spElemByFieldKey(fieldKey);
    var codeId = (el && el.codes) || spElemCodesOf(fieldKey) || '';
    if (codeId) {
      var cs = SP_CODE_SYSTEMS.filter(function (x) { return x.id === codeId; })[0];
      var dicts = cs ? (cs.dictIds || []).map(spDictCatalog).filter(Boolean) : [];
      var seen = {}, out = [];
      dicts.forEach(function (d) {
        (d.items || []).forEach(function (it) {
          if (!it || it.status === '禁用' || it.mergeStatus === '已撤并') return;
          var label = String(it.name || it.code || '').trim();
          if (!label || seen[label]) return;
          seen[label] = 1; out.push(label);
        });
      });
      if (out.length) return out;
    }
    return (SP_QC_SELECTS[fieldKey] || []).slice();
  }
};
/* 调试导出：仅供本地回归测试读取内部状态，不影响业务逻辑 */
if(window.__SP_TEST__){window.__SP_TEST__={spCoreChecks:spCoreChecks,scope:function(){return Object.assign({},_spScope)},cutoff:spCutoff,spGeoClass:spGeoClass,spPersons:spPersons,spTreatmentRows:spTreatmentRows,spTreatOutClass:spTreatOutClass,spHospPlace:spHospPlace,SP_HOSP_CITY:function(){return SP_HOSP_CITY},SP_HOSP_PROVINCE:function(){return SP_HOSP_PROVINCE},SP_PROFILE_SECTIONS:function(){return SP_PROFILE_SECTIONS},tumorEvents:function(){return tumorEvents},spDetailPage:function(e){return spDetailPage(e)},spSnapshot:spSnapshot,spSnapshotDetailPage:spSnapshotDetailPage,spProfileCompleteness:function(e){return spProfileCompleteness(e)},spDiagBasisType:function(e){return spDiagBasisType(e)},spGradeText:function(e){return spGradeText(e)},_spDims:function(){return _spDims},spDimNames:function(o){return spDimNames(o)},spDimSyncWeights:spDimSyncWeights,spDimRename:spDimRename,spWeightTotal:spWeightTotal,spWeightOfName:spDimWeightOfName,_spElements:function(){return _spElements},spElemRuleOf:spElemRuleOf,spElemFieldKey:spElemFieldKey,spElemTypeOf:spElemTypeOf,spElemRead:spElemRead,spElemById:spElemById,spElemIssues:spElemIssues,spElemIssueTotal:spElemIssueTotal,spCodeSystemInfo:spCodeSystemInfo,spDomainList:spDomainList,spScoreRuleReady:spScoreRuleReady,spScoreRuleMet:spScoreRuleMet,spScoreRuleNextId:spScoreRuleNextId,_spScoreRules:function(){return _spScoreRules},spPortraitScore:spPortraitScore,spExprCheck:spExprCheck,_spMapRules:function(){return _spMapRules},_spLegacyDimRules:function(){return _spLegacyDimRules},_spLegacyElementRules:function(){return _spLegacyElementRules},spMapIssues:spMapIssues,spMapBlocked:spMapBlocked,spElemValidateValue:spElemValidateValue,_spWeights:function(){return _spWeights},_spThresholds:function(){return _spThresholds},spMetaSave:spMetaSave,SP_CODE_SYSTEMS:function(){return SP_CODE_SYSTEMS},SP_ELEM_CHECK:function(){return SP_ELEM_CHECK},SP_ELEM_FIELD_MAP:function(){return SP_ELEM_FIELD_MAP},spFieldFn:function(k){return spFieldFn(k)},spCheck:function(id){return spCheck(id)},spKpiJudge:function(id,m){return spKpiJudge(id,m)},SP_METRIC_KPI:function(){return SP_METRIC_KPI},spStage:function(e){return spStage(e)},spAgg:function(l){return spAgg(l)},spScopeEvents:function(sc){return spScopeEvents(sc||{})},SP_PORTRAIT_FIELDS:function(){return SP_PORTRAIT_FIELDS},SP_METRIC_FIELD:function(){return SP_METRIC_FIELD},SP_GAP_FIELDS:function(){return SP_GAP_FIELDS},spModeFlags:function(e){return spModeFlags(e)},spOtherModes:function(e){return spOtherModes(e)},spInstitutionChanges:spInstitutionChanges,spReferralState:spReferralState,spRefTable:spRefTable,spTimeline:spTimeline,spPatientKey:spPatientKey,spProfileFields:function(){return SP_PROFILE_FIELDS},spProfileRead:spProfileRead,spFieldSummary:spFieldSummary,spFirstTreat:spFirstTreat,spModeState:spModeState,spCostContext:spCostContext,_spRiskModels:function(){return _spRiskModels},spRiskLevelOfScore:spRiskLevelOfScore,spRiskBandsCheck:spRiskBandsCheck,spRiskBandsDerive:spRiskBandsDerive,spRiskBandRow:spRiskBandRow,spRiskCardHtml:spRiskCardHtml,spRiskBandRows:spRiskBandRows,_spScoreAlert:function(){return _spScoreAlert},_spUpdateFreq:function(){return _spUpdateFreq},spUpdateFreqText:spUpdateFreqText,_spLegacyRiskModels:function(){return _spLegacyRiskModels},SP_RISK_LEVELS:function(){return SP_RISK_LEVELS},spRiskLevelCanon:spRiskLevelCanon,_spDsCfg:function(){return _spDsCfg},spDsSystemNames:spDsSystemNames,_spDsNewOpen:function(){return _spDsNewOpen},SP_DS_SYSTEMS:function(){return SP_DS_SYSTEMS.slice()},spDsNormalize:spDsNormalize,spDsSyncNormalize:spDsSyncNormalize,spDsSyncHistoryHtml:spDsSyncHistoryHtml,spDsSyncSeed:spDsSyncSeed,
spSnapOriginOf:spSnapOriginOf,spSnapOriginTip:spSnapOriginTip,spSnapOriginBadge:spSnapOriginBadge,spAutoSnapshotForChange:spAutoSnapshotForChange,
_verifyRules:function(){return _spVerifyRules},verifyRun:spVerifyRun,verifyFieldLabel:spVerifyFieldLabel,
verifySeed:function(){_spVerifyRules=spVerifyNormalizeRules(SP_VERIFY_SEED)},
verifyNormalizeRules:spVerifyNormalizeRules,verifyScenes:function(){return SP_VERIFY_SCENES},
spNlpRecords:function(){return _spNlpRecords},spNlpFilteredRecords:spNlpFilteredRecords,spNlpSave:spNlpSave,
spCfgPanel:spCfgPanel,setCfgTab:function(k){_spCfgTab=k},nlpFilterObj:function(){return _spNlpFilter},nlpView:window._spNlpView,nlpExportCsv:window._spNlpExportCsv,
nlpFilterSet:window._spNlpFilterSet,nlpFilterReset:window._spNlpFilterReset,
verifyFormBody:spVerifyFormBody,verifyFormRead:spVerifyFormRead,verifyFormType:window._spVerifyFormType,
verifyIsNumeric:spVerifyIsNumeric,verifyConditionText:spVerifyConditionText,
verifyExprCompile:spVerifyExprCompile,verifyExprEval:spVerifyExprEval,verifyHitOf:spVerifyHitOf,
verifyObjectText:spVerifyObjectText,verifyValidateDraft:spVerifyValidateDraft,
verifyFieldsOf:spVerifyFieldsOf,verifyFieldsPicker:spVerifyFieldsPicker,verifyExprFields:spVerifyExprFields,verifyInsertField:window._spVerifyInsertField,
verifyCheckRecord:function(r){return window.spVerifyCheckRecord(r)},
spQcAudit:spQcAudit,spSnapshotAuditOf:spSnapshotAuditOf,spSnapAuditOf:spSnapAuditOf,spSnapAuditBadge:spSnapAuditBadge,spSnapChips:spSnapChips,spQcMissingFields:spQcMissingFields,spQcAbnormal:spQcAbnormal,spQcValidate:spQcValidate,
spQcPortraitKeys:spQcPortraitKeys,spQcFieldType:spQcFieldType,
spQcSuppSet:spQcSuppSet,spQcSuppClear:spQcSuppClear,spQcSuppList:spQcSuppList,
spQcLogPush:spQcLogPush,spQcLogQuery:spQcLogQuery,spQcIgnored:spQcIgnored,spQcIgnoreSet:spQcIgnoreSet,
spQcIgnoreClear:spQcIgnoreClear,SP_QC_RULES:function(){return SP_QC_RULES},
spQcProcessRows:spQcProcessRows,spQcProcessHtml:spQcProcessHtml,spQcProcessResultTag:spQcProcessResultTag}};
})();
