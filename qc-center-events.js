/* ============================================================================
 * qc-center-events.js — 数据质控中心 · 偏差事件（发现 → 分发 → 修正 → 验证 → 关闭）
 *
 * 13 条功能点在本模块的落点：
 *    1 记录偏差事件        → 手工登记弹窗（evNew）+ 原始数据规则扫描（scan）
 *    2 归属登记处          → 按患者户籍地自动路由到对应登记处；责任人留空待登记处接单
 *    3 设置处理时限        → 「时限与升级设置」弹窗按严重程度配默认值
 *    4 配置升级机制        → 同一弹窗：超时是否升级 / 是否通知督办 / 两倍超时是否上报
 *    5 接单为任务          → QCC.transition('assign') 写通知，责任人待办里出现
 *    6 问题快速响应        → 顶部状态概览条，点一下即筛
 *    7 闭环                → 状态机在壳层；本页只编排「当前该做的那一个动作」
 *    8 修正前后值          → QCC.submitCorrection({before, after})
 *    9 修正原因说明        → 同上 reason
 *   10 修正后验证结论      → QCC.transition('verify', {pass})
 *   11 AI 模型反馈优化     → 本版本已下线（原「按修正数据聚合优化建议」区块已删除，不再自动生成建议）
 *   12 沉淀为知识库        → 修正日志行内「沉淀为知识条目」，弹窗写入知识库并回指来源事件
 *   13 处理与修正日志查询  → qc-center-knowledge.js 的 qcc-logs（页内含知识库页签）
 *
 * 页面形态：列表 + 右侧详情抽屉。
 *   旧版把修正记录、时间线、当前动作全塞在展开的表格行里，列宽被撑到没法看，
 *   动作表单（治疗方式六项、附件上传）挤在表格中间也没法操作。
 *   现在行内只留一行摘要，点「处理」开抽屉：左边是事件全貌，右边按状态给动作。
 *
 * 业务口径：
 *   · 状态机、时限、权限、Diff、时间线一律走 qc-center-shell.js，本文件不重复实现。
 *   · 数据范围：处理人负责整条闭环，全部事件可见（不做按角色收敛）。
 *   · 时限倒计时走 QCC.countdown()：剩余 ≤2 小时黄色、已超时红色。
 *   · 修正记录只增不改；验证通过与不通过都会回写最后一条修正日志。
 *   · 抽屉是「当前该做的动作 + 留痕」的唯一场所，列表上不再有任何写操作。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-events] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }

  var QCC = window.QCC;
  var E = QCC.E;

  /* 第一版五条简单规则：都能在字段级直接判定，不需要医学判断 */
  var RULES = [
    { code: 'R-MISS', name: '关键信息缺失', type: '完整性', field: '必填要素' },
    { code: 'R-DATE', name: '日期时序倒挂', type: '逻辑一致', field: '诊断/治疗/随访/死亡日期' },
    { code: 'R-ENUM', name: '取值不在字典内', type: '合规性', field: '性别/状态/分期等枚举' },
    { code: 'R-AGE',  name: '年龄越界', type: '合规性', field: '确诊时年龄' },
    { code: 'R-CODE', name: '编码格式不合规', type: '合规性', field: 'ICD-10 / ICD-O-3' }
  ];
  /* 关联要素：与画像采集要素对齐，登记时可选挂到哪个要素上；留空表示不针对单一要素 */
  var ELEMENT_GROUPS = [
    { dim: '患者基础', items: ['性别', '确诊年龄', '户籍地', '就诊机构', '医保类型', '筛查信息'] },
    { dim: '肿瘤特征', items: ['原发部位', '病理类型', 'ICD-10', 'ICD-O-3', '分级', 'TNM', '分期', '确诊日期', '诊断依据'] },
    { dim: '诊疗过程', items: ['首次治疗日期', '治疗方式', 'MDT'] },
    { dim: '随访与结局', items: ['生存状态', '随访状态', '末次随访日期', '死亡日期', '死因', '死因分类', '肿瘤相关性'] }
  ];

  /* ---------------- 模块内状态 ---------------- */
  var PAGE_SIZE = 10;

  var LIST_F = {};                            /* 列表筛选，key 即控件 id */
  var LIST_PAGE = 1;
  var LIST_SORT = { key: 'createdAt', dir: 'desc' };

  /* 详情抽屉：一次只开一条，drawer 是壳层返回的句柄（{el, close}） */
  var OPEN_ID = '';
  var drawer = null;

  /* 抽屉内的临时表单状态。选中态必须记在这里而不是只靠 DOM：
     切地区 / 机构会重绘抽屉，只认 DOM 的话刚选的人会被重置回「系统推荐」。 */
  /* esc：本条升级取向的临时态。'' 跟随全局；'1' 本条强制升级；'0' 本条强制不升级。 */
  var assignState = { eventId: '', orgName: '', selId: '', hours: '', esc: '' };

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }

  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function downloadCsv(name, rows) {
    var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  function opBtn(label, action, arg, cls) {
    return '<button type="button" class="btn btn-sm ' + (cls || 'btn-ghost') +
      '" data-qcc="' + E(action) + '" data-arg="' + E(arg) + '">' + E(label) + '</button>';
  }

  function staffById(id) {
    return QCC.STAFF.filter(function (s) { return s.id === id; })[0] || null;
  }

  /* 下拉框读写统一走 value。
     注意：只设目标项 selected=true（浏览器会自动取消同级其他项），
     不要对同级显式写 selected=false——部分 DOM 实现会因此清空整个选择。 */
  function setSelect(sel, value) {
    if (!sel) return;
    value = value == null ? '' : String(value);
    var opts = Array.prototype.slice.call(sel.options || []);
    var hit = null;
    opts.forEach(function (o) { if (!hit && o.value === value) hit = o; });
    if (!hit && opts.length) hit = opts[0];
    if (hit) {
      hit.selected = true;
      hit.setAttribute('selected', 'selected');
    }
    try { sel.value = hit ? hit.value : ''; } catch (e) {}
  }
  function selectValue(sel) {
    if (!sel) return '';
    var opts = Array.prototype.slice.call(sel.options || []);
    var i;
    for (i = 0; i < opts.length; i++) {
      if (opts[i].selected || opts[i].hasAttribute('selected')) return opts[i].value;
    }
    if (typeof sel.value === 'string') return sel.value;
    return '';
  }

  /* ---------------- 表单校验 ----------------
     早先这里直接调 clearErrors / formError / focusFirstError，但它们只定义在
     旧模块的闭包作用域里，本文件取不到——点「提交修正」走到校验
     分支就抛 ReferenceError，提交静默失败。现在在本文件内自带一份。 */
  function formError(root, fieldId, msg) {
    if (!root) return;
    var grp = root.querySelector('.form-group[data-field="' + fieldId + '"]');
    if (!grp) return;
    grp.classList.add('invalid');
    var err = grp.querySelector('.field-error');
    if (err) err.textContent = msg;
  }
  function clearErrors(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('.form-group.invalid'), function (g) {
      g.classList.remove('invalid');
      var err = g.querySelector('.field-error');
      if (err) err.textContent = '';
    });
  }
  function focusFirstError(root) {
    if (!root) return;
    var bad = root.querySelector('.form-group.invalid');
    if (!bad) return;
    if (typeof bad.scrollIntoView === 'function') bad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var ctl = bad.querySelector('input,select,textarea');
    if (ctl && typeof ctl.focus === 'function') ctl.focus();
  }
  /* 校验失败时的统一出口：贴错误 + 聚焦第一个，返回 false */
  function fail(root, fieldId, msg) {
    formError(root, fieldId, msg);
    focusFirstError(root);
    return false;
  }

  /* ---------------- 修正后数据 · 字段格式校验 ----------------
     处理弹窗只有一个输入框，但要校验的是「这个偏差对应的画像字段」的格式。
     字段 key 优先取事件自带的 portraitField / sourceRule，取不到再从画像问题清单
     (SP_QC_API.issueOf) 里取首个命中字段。拿到 key 后用 SP_QC_API.fieldMeta 读
     类型 / 可选值，决定校验规则与提示文案，错误直接贴在输入框上并带上字段名。 */
  /* 描述关键词 → 画像字段：种子事件没带 portraitField，按问题描述判断这条偏差
     实际指向哪个字段，比取 issueOf 的第一个缺失字段更贴合语义。
     顺序即优先级：越具体的词放越前，避免「病理分级」被「病理」先命中成病理类型。 */
  var FIX_FIELD_HINTS = [
    { re: /形态码|ICD-O|8041|小细胞癌|形态学/, key: 'icdo3morph', label: 'ICD-O-3 形态码', type: '文本' },
    { re: /部位码|ICD-10|原发部位/, key: 'icd10', label: 'ICD-10', type: '文本' },
    { re: /病理分级|中分化|低分化|高分化|分级/, key: 'grade', label: '病理分级', type: '文本' },
    { re: /病理报告|病理依据|病理类型|分子病理/, key: 'path', label: '病理类型', type: '文本' },
    { re: /远处转移|分期|TNM|IV\s*期|Ⅲ|Ⅳ/, key: 'stage', label: '分期期别', type: '分类' },
    { re: /死亡日期|死亡登记|死亡时间/, key: 'deathDate', label: '死亡日期', type: '日期' },
    { re: /末次随访|末次联系|失访/, key: 'lastfu', label: '末次随访日期', type: '日期' },
    { re: /随访状态/, key: 'followstate', label: '随访状态', type: '分类' },
    { re: /手术日期|确诊日期|首次治疗|操作日期/, key: 'tfirst', label: '首次治疗日期', type: '日期' },
    { re: /靶向治疗|治疗方式|放疗|免疫治疗|内分泌治疗/, key: '__modes', label: '治疗方式', type: '多值' },
    { re: /报告卡编号|串号|身份证号/, key: '', label: '报告卡信息', type: '文本' }
  ];

  function fixFieldMeta(e) {
    if (!e) return null;
    var api = window.SP_QC_API;
    var rid = (e.recordRef || {}).recordId || '';
    var it = (api && typeof api.issueOf === 'function' && rid) ? api.issueOf(rid) : null;
    var desc = String(e.description || e.summary || '');
    /* 修正值取自画像要素关联的编码体系字典项（无字典项时回退画像分类选值） */
    function withFixOptions(meta) {
      if (meta) meta.fixOptions = (api && typeof api.fieldFixOptions === 'function') ? api.fieldFixOptions(meta.key) : [];
      return meta;
    }
    /* 1) 事件自带的字段 key 最可靠 */
    var key = e.portraitField || e.sourceRule || '';
    var meta = (key && api && typeof api.fieldMeta === 'function') ? api.fieldMeta(key) : null;
    if (meta) return withFixOptions(meta);
    /* 2) 按描述关键词判断偏差字段 */
    for (var i = 0; i < FIX_FIELD_HINTS.length; i++) {
      var h = FIX_FIELD_HINTS[i];
      if (!h.re.test(desc)) continue;
      if (!h.key) return { key: '', label: h.label, type: h.type, options: null, fixOptions: [] };
      var m = (api && typeof api.fieldMeta === 'function') ? api.fieldMeta(h.key) : null;
      if (m) return withFixOptions(m);
      return withFixOptions({ key: h.key, label: h.label, type: h.type, options: null });
    }
    /* 3) 兜底：从画像问题清单取首个命中字段 */
    if (it && it.missing && it.missing.length) return withFixOptions({ key: it.missing[0].key, label: it.missing[0].label, type: '文本', options: null });
    return null;
  }

  /* 按字段类型给出格式要求文案，写在输入框下方，提交前就知道该填什么格式 */
  function fixFormatHint(meta) {
    if (!meta) return '请按画像字段的原始格式填写修正后的准确值。';
    var opts = meta.options;
    if (meta.type === '日期') return '格式：YYYY-MM-DD，如 2026-03-18。';
    if (meta.type === '数值') return '请填写有效数字' + (meta.key === 'age' ? '（0–120）' : '') + '。';
    if (meta.type === '分类' && opts && opts.length) return '请从以下取值中选一个：' + opts.join('、') + '。';
    if (meta.type === '多值') return '多个值请用「、」分隔。';
    return '请按「' + E(meta.label) + '」的原始格式填写修正后的准确值。';
  }

  /* 校验修正后数据的格式；返回错误文案或 null（通过）。
     只校验格式，不校验业务真伪——业务判断由后面的验证环节做。 */
  function validateFixValue(meta, value) {
    value = String(value == null ? '' : value).trim();
    if (!value) return '请填写修正后数据';
    if (!meta) return null;
    if (meta.type === '日期') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '日期格式应为 YYYY-MM-DD';
      var d = new Date(value);
      if (isNaN(d.getTime())) return '日期格式应为 YYYY-MM-DD';
    }
    if (meta.type === '数值') {
      var n = Number(value);
      if (!isFinite(n)) return '请输入有效数字';
      if (meta.key === 'age' && (n < 0 || n > 120)) return '年龄应在 0–120 岁之间';
    }
    /* 有画像要素关联编码体系给出的下拉选项时，只按这套选项校验，
       不再叠加旧的 meta.options 枚举——两套取值打架会让下拉里的合法值被误判为错误 */
    if (meta.fixOptions && meta.fixOptions.length) {
      if (meta.fixOptions.indexOf(value) < 0) return '请从下拉框选择一个规范值';
      return null;
    }
    if (meta.type === '分类' && meta.options && meta.options.length) {
      if (meta.options.indexOf(value) < 0) return '取值应为：' + meta.options.join('、') + ' 之一';
    }
    return null;
  }

  /* ---------------- 上游原始患者记录（specialty-portrait.js 暴露 tumorEvents），惰性取 ---------------- */
  function records() {
    var list = window.tumorEvents;
    return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
  }
  function findRecord(recordId) {
    if (!recordId) return null;
    return records().filter(function (r) { return r.id === recordId; })[0] || null;
  }

  /* 数据范围：处理人看全部事件。
     早先按角色收敛（责任人只看自己的、发现人只看自己报的），
     结果同一批问题要换身份才看得全；现在一个人负责整条闭环，全部可见。 */
  function scopedEvents() {
    return QCC.db.events.slice();
  }

  /* 无责任人事件不再走人工指派：归属已按户籍自动落到登记处，打开即可直接填修正。 */
  function isAssignable(e) {
    return false;
  }
  function isClosed(e) { return !!e && e.status === '关闭'; }

  /* 同一患者的问题按人聚在一起：画像接入后，一位患者往往一次命中 5–10 条
     （缺年龄、缺分期、缺随访…），若只按创建时间排，首页会被同一个人占满，
     看不到「全队列有哪些人待处理」。排序时把患者作为第一关键字。 */
  function patientKeyOf(e) {
    var ref = e.recordRef || {};
    return String(ref.cardNo || ref.patient || ref.recordId || '') || '~';
  }

  /* 列表状态只分「未处理 / 已处理」两级（2026-12-11 按需求收窄）：
     提交过修正，或已经验证 / 关闭，就是已处理；待分配、处理中、已升级都算未处理。
     六态状态机本身不变，仍驱动抽屉里的环节条与动作，也仍在详情抬头显示。 */
  var DONE_STATUSES = ['已修正', '已验证', '关闭'];
  function isDone(e) { return DONE_STATUSES.indexOf(e && e.status) >= 0; }
  function statusBinText(e) { return isDone(e) ? '已处理' : '未处理'; }
  function statusBinBadge(e) {
    return QCC.badge(statusBinText(e), isDone(e) ? 'badge-success' : 'badge-neutral');
  }

  /* 告警级别：内部存的是「一般 / 重要 / 严重」（时限、状态机、登记弹窗都用这套），
     列表口径对齐画像侧等级「提示 / 警告 / 严重」，只在本页做展示与筛选的映射，不动底层取值。
     映射关系与 qc-center-sources.js 的 LEVEL_MAP 保持一致：一般→提示，重要→警告，严重→严重。 */
  var LEVEL_LABEL = { '一般': '提示', '重要': '警告', '严重': '严重' };
  var LEVEL_BACK = { '提示': '一般', '警告': '重要', '严重': '严重' };
  function levelLabel(sev) { return LEVEL_LABEL[sev] || LEVEL_LABEL['一般']; }
  function levelBadge(e) {
    var sev = e.severity || '一般';
    var m = QCC.SEVERITY_META[sev] || { cls: 'badge-neutral' };
    return '<span class="badge ' + m.cls + '">' + E(levelLabel(sev)) + '</span>';
  }

  /* 处理人：实际提交过修正的人（取该事件最新一条修正记录的提交人）；尚未提交修正则显示 —。 */
  function handlerOf(e) {
    var corrs = (QCC.db.corrections || []).filter(function (c) { return c.eventId === e.id; });
    if (corrs.length) return E(corrs[0].by || '—');
    /* 没人工作修正、但已经闭环的（口径调整关闭 / 画像侧补录后自动消失）：
       有责任人写责任人，纯系统动作写「系统同步」——不能留一个空白让「已处理」看起来没人管。 */
    if (isDone(e)) return e.ownerName ? E(e.ownerName) : '<span class="qcc-muted">系统同步</span>';
    return '<span class="qcc-muted">—</span>';
  }

  function filteredEvents() {
    var list = scopedEvents();
    /* 搜索：事件编号 / 偏差原因 / 责任人姓名 / 患者，任一命中即可 */
    var kw = String(LIST_F.evSearch || '').trim().toLowerCase();
    if (kw) {
      list = list.filter(function (e) {
        var ref = e.recordRef || {};
        return [e.id, e.summary, e.ownerName, e.dept, ref.patient, ref.cardNo].join(' ').toLowerCase().indexOf(kw) >= 0;
      });
    }
    if (LIST_F.evfStatus) {
      var wantDone = LIST_F.evfStatus === 'done';
      list = list.filter(function (e) { return isDone(e) === wantDone; });
    }
    /* 告警级别：下拉值是「提示 / 警告 / 严重」，映射回内部「一般 / 重要 / 严重」再比 */
    if (LIST_F.evfLevel) {
      var wantSev = LEVEL_BACK[LIST_F.evfLevel] || LIST_F.evfLevel;
      list = list.filter(function (e) { return (e.severity || '一般') === wantSev; });
    }
    /* 精确状态：只由外部跳转预设（绩效页监控磁贴）写入，不进下拉、不在界面上露出 */
    if (LIST_F.evExact) list = list.filter(function (e) { return e.status === LIST_F.evExact; });
    if (LIST_F.evfOverdue) list = list.filter(function (e) { return e.status === '已升级'; });
    /* 来源筛选：只认显式标记为 true 的终末画像质控记录，其它来源均归为非终末画像 */
    if (LIST_F.evfTerminal) {
      var wantTerminal = LIST_F.evfTerminal === '1';
      list = list.filter(function (e) { return (e.terminalPortrait === true) === wantTerminal; });
    }

    var key = LIST_SORT.key, dir = LIST_SORT.dir === 'asc' ? 1 : -1;
    list.sort(function (a, b) {
      var va, vb;
      if (key === 'id') {
        va = String(a.id || ''); vb = String(b.id || '');
      } else if (key === 'severity') {
        va = (QCC.SEVERITY_META[a.severity] || {}).order || 0;
        vb = (QCC.SEVERITY_META[b.severity] || {}).order || 0;
      } else if (key === 'dueAt') {
        va = String(a.dueAt || ''); vb = String(b.dueAt || '');
      } else {
        va = String(a.createdAt || ''); vb = String(b.createdAt || '');
      }
      if (va === vb) return 0;
      return va > vb ? dir : -dir;
    });
    /* 第一关键字是患者：同一患者的多条问题挨在一起 */
    list.sort(function (a, b) {
      var pa = patientKeyOf(a), pb = patientKeyOf(b);
      if (pa === pb) return 0;
      return pa > pb ? 1 : -1;
    });
    return list;
  }

  /* ============================================================================
   * 列表
   *
   * 原先列表顶部有一条「全部 / 待指派 / 待修正 / …」的状态概览条，2026-12-09 按需求整条去掉：
   * 按状态筛选的能力仍在下面的筛选条里（状态下拉），列表数据不受影响。
   * ========================================================================== */

  /* 筛选条：一个搜索框 + 状态 / 告警级别 / 超时。责任人不再作为筛选下拉。 */
  function listFilters() {
    return '<div class="filter-bar qcc-filter">' +
        '<div class="form-group wide"><label>搜索</label>' +
          '<input id="evSearch" type="search" value="' + E(LIST_F.evSearch || '') + '"' +
          ' placeholder="事件编号 / 偏差原因 / 患者" oninput="QCC.evSearch(this)"></div>' +
        '<div class="form-group"><label>状态</label>' + statusSelect() + '</div>' +
        '<div class="form-group"><label>告警级别</label>' + levelSelect() + '</div>' +
        '<div class="form-group"><label>是否终末画像</label>' + terminalSelect() + '</div>' +
        '<div class="form-group"><label>超时</label>' + overdueSelect() + '</div>' +
        '<div class="sp-filter-actions">' +
          '<button type="button" class="btn btn-outline btn-sm" data-qcc="evWarningReport">导出</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-qcc="evFilterReset">重置筛选</button>' +
        '</div>' +
      '</div>';
  }

  /* 下拉都按「全部 + 选项」生成，选中态从 LIST_F 读，不另存一份 */
  function selectHtml(id, opts, value) {
    return '<select id="' + E(id) + '" onchange="QCC.evFilter(this)">' +
      '<option value="">全部</option>' +
      opts.map(function (o) {
        return '<option value="' + E(o.value) + '"' + (String(o.value) === String(value || '') ? ' selected' : '') + '>' +
          E(o.label) + '</option>';
      }).join('') + '</select>';
  }
  /* 状态下拉只有「未处理 / 已处理」两级，与列表里的状态列同一口径 */
  function statusSelect() {
    return selectHtml('evfStatus', [
      { value: 'undone', label: '未处理' },
      { value: 'done', label: '已处理' }
    ], LIST_F.evfStatus);
  }
  function overdueSelect() {
    return selectHtml('evfOverdue', [{ value: '1', label: '仅已超时' }], LIST_F.evfOverdue);
  }
  /* 告警级别下拉：提示 / 警告 / 严重，按从轻到重排 */
  function levelSelect() {
    return selectHtml('evfLevel', [
      { value: '提示', label: '提示' },
      { value: '警告', label: '警告' },
      { value: '严重', label: '严重' }
    ], LIST_F.evfLevel);
  }
  /* 来源区分：终末画像质控退回的事件为「是」，人工 / 规则扫描等其它来源为「否」 */
  function terminalSelect() {
    return selectHtml('evfTerminal', [
      { value: '1', label: '仅终末画像' },
      { value: '0', label: '非终末画像' }
    ], LIST_F.evfTerminal);
  }

  function sortTh(label, key) {
    var mark = LIST_SORT.key === key ? (LIST_SORT.dir === 'asc' ? ' ▲' : ' ▼') : '';
    return '<th class="qce-th-sort" data-qcc="evSort" data-arg="' + E(key) + '">' + E(label) + mark + '</th>';
  }


  /* 时限列：未处理看倒计时，已处理看实际用时（从建单到该步完成）。
     「已验证 + 已超时 199 小时」这种红字会让人以为还要处理，实际早已结束。
     2026-12-11：已修正也算已处理，同样改显示用时——否则会出现「已处理 + 已超时 96 小时」的自相矛盾。 */
  function dueCell(e) {
    if (isDone(e)) {
      var start = QCC.parseTime(e.createdAt);
      var doneAt = '';
      if (e.status === '关闭') {
        var closeLog = (e.timeline || []).filter(function (t) { return t.type === '关闭'; })[0];
        doneAt = closeLog ? closeLog.t : '';
      } else if (e.status === '已验证') {
        var verLog = (e.timeline || []).filter(function (t) { return t.type === '验证通过'; }).slice(-1)[0];
        doneAt = verLog ? verLog.t : '';
      } else {
        /* 已修正：取这条事件首次提交修正的时间；取不到就用最新一条修正记录的时间 */
        var subLog = (e.timeline || []).filter(function (t) { return t.type === '提交修正'; })[0];
        if (subLog) doneAt = subLog.t;
        else {
          var cs = (QCC.db.corrections || []).filter(function (c) { return c.eventId === e.id; });
          doneAt = cs.length ? cs[cs.length - 1].at : '';
        }
      }
      var end = doneAt ? (QCC.parseTime(doneAt) || new Date()) : new Date();
      var hours = Math.max(0, Math.round((end - start) / 3600000));
      return '<span class="qcc-cd-done">用时 ' + hours + ' 小时</span>';
    }
    var cd = QCC.countdown(e.dueAt);
    /* 已升级的事件在时限旁补一个红色升级标记，便于在列表里直接看到哪些单已被升级催办 */
    var upgradeTag = e.status === '已升级'
      ? ' <span class="badge badge-danger qce-upgrade-tag">⚠ 升级</span>'
      : '';
    return '<span class="' + cd.cls + '">' + E(cd.text) + '</span>' + upgradeTag;
  }

  /* 列表行：只放一行摘要，不含任何写操作。
     操作列按事件是否闭环区分：未关闭 → 处理，已关闭 → 查看。
     两者都是开同一个抽屉，区别只在措辞——闭环后是只读的。 */
  function listRow(e) {
    var ref = e.recordRef || {};
    var cardCell = ref.recordId
      ? '<td class="qce-td-card qcc-mono"><a class="qce-link" title="查看画像详情" data-qcc="evOpenPortrait" data-arg="' + E(ref.recordId) + '">' + E(ref.cardNo || '—') + '</a></td>'
      : '<td class="qce-td-card qcc-mono">' + E(ref.cardNo || '—') + '</td>';
    /* 事件编号打头：处理人手里拿到的就是这个号，先看到它再对上画像 */
    var idCell = '<td class="qcc-nowrap"><span class="qcc-mono qce-id">' + E(e.id) + '</span></td>';
    var patientCell = '<td class="qce-td-patient">' + E(ref.patient || '—') + '</td>';
    /* 来源字段与筛选同口径：只有终末画像质控退回生成的记录显示「是」 */
    var isTerminal = e.terminalPortrait === true;
    var terminalCell = '<td class="qce-nowrap qce-td-terminal">' +
      QCC.badge(isTerminal ? '是' : '否', isTerminal ? 'badge-info' : 'badge-neutral') + '</td>';
    var closed = isClosed(e);
    var act = opBtn(closed ? '查看' : '处理', 'evOpenDrawer', e.id, closed ? 'btn-ghost' : 'btn-primary');
    return '<tr class="qce-row' + (e.status === '已升级' ? ' qcc-row-high' : '') + (OPEN_ID === e.id ? ' is-open' : '') + '">' +
      idCell +
      cardCell +
      '<td class="qce-td-sum" title="' + E(e.summary) + '">' + E(e.summary) + '</td>' +
      patientCell +
      terminalCell +
      '<td class="qce-td-dept">' + E(e.hospital || e.dept || '—') + '</td>' +
      '<td class="qce-td-handler">' + handlerOf(e) + '</td>' +
      '<td class="qce-nowrap">' + levelBadge(e) + '</td>' +
      '<td>' + statusBinBadge(e) + '</td>' +
      '<td class="qce-nowrap">' + dueCell(e) + '</td>' +
      '<td class="qcc-nowrap qcc-mono qce-sub">' + E(e.createdAt) + '</td>' +
      '<td class="qcc-nowrap">' + act + '</td>' +
      '</tr>';
  }

  function pagination(total) {
    var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (LIST_PAGE > pages) LIST_PAGE = pages;
    var nums = '';
    for (var i = 1; i <= pages; i++) {
      nums += '<button type="button" class="' + (i === LIST_PAGE ? 'is-active' : '') +
        '" data-qcc="evPage" data-arg="' + i + '">' + i + '</button>';
    }
    return '<div class="void-pagination qce-pagination">' +
      '<span class="void-pagination-info">共 ' + total + ' 条记录，第 ' + LIST_PAGE + '/' + pages + ' 页</span>' +
      '<div class="void-pagination-controls">' +
        '<button type="button" data-qcc="evPage" data-arg="1"' + (LIST_PAGE === 1 ? ' disabled' : '') + '>首页</button>' +
        '<button type="button" data-qcc="evPage" data-arg="' + (LIST_PAGE - 1) + '"' + (LIST_PAGE === 1 ? ' disabled' : '') + '>‹</button>' +
        nums +
        '<button type="button" data-qcc="evPage" data-arg="' + (LIST_PAGE + 1) + '"' + (LIST_PAGE >= pages ? ' disabled' : '') + '>›</button>' +
        '<button type="button" data-qcc="evPage" data-arg="' + pages + '"' + (LIST_PAGE >= pages ? ' disabled' : '') + '>尾页</button>' +
      '</div></div>';
  }

  function renderEvents() {
    QCC.reload();

    var list = filteredEvents();
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (LIST_PAGE > pages) LIST_PAGE = pages;
    var start = (LIST_PAGE - 1) * PAGE_SIZE;
    var rows = list.slice(start, start + PAGE_SIZE).map(listRow).join('');

    var body = listFilters() +
      (rows
        ? '<div class="table-wrap"><table class="data-table qce-table"><thead><tr>' +
            sortTh('事件编号', 'id') +
            '<th>画像编号</th>' +
            '<th>偏差原因</th>' +
            '<th>患者</th>' +
            '<th>是否终末画像</th>' +
            '<th>责任人/单位</th>' +
            '<th>处理人</th>' +
            '<th>告警级别</th>' +
            '<th>状态</th>' + sortTh('处理时限', 'dueAt') +
            sortTh('创建时间', 'createdAt') + '<th>操作</th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
          pagination(list.length)
        : QCC.empty('当前筛选条件下没有偏差事件'));

    return QCC.page({
      id: 'qcc-events',
      title: '偏差事件',
      body: body
    });
  }

  /* ============================================================================
   * 详情抽屉：事件全貌 + 当前动作 + 修正记录 + 时间线
   *
   * 版式分两层，不再把十几个字段平铺成两列小字：
   *   ① 抬头（hero）：严重程度 / 当前状态两个徽标 + 偏差原因当标题
   *   ② 分节：事件信息（来源单据 / 关联要素 / 触发方式 / 时限）→ 问题描述 → 当前动作
   *   ③ 有修正记录才出现修正记录；状态变更时间线收进可展开的一行
   * 长文本（偏差原因、问题描述）都走整宽，不再挤在半列里换行。
   * ========================================================================== */

  /* 字段卡：标签在上、值在下。两列铺开，行距给足 */
  function kv(label, valueHtml) {
    return '<div class="qce-fact"><span class="qce-kv-l">' + E(label) + '</span>' +
      '<span class="qce-kv-v">' + valueHtml + '</span></div>';
  }

  /* 修正前数据的取值口径：以关联记录当前的字段快照作为「修正前」，取不到记录时退回患者/报告卡 */
  function recordSnapshot(e) {
    var rec = findRecord(e.recordRef && e.recordRef.recordId);
    if (rec) {
      return '患者：' + (rec.patient || '—') +
        '；病理：' + (rec.path || '—') +
        '；分级：' + (rec.grade || '—') +
        '；分期：' + (rec.stage || '—');
    }
    var ref = e.recordRef || {};
    return '患者：' + (ref.patient || '—') + '；报告卡：' + (ref.cardNo || '—');
  }

  /* ---------------- 处理记录 ----------------
     偏差事件弹窗在动作区下面放一块「处理记录」：横向表格，一条质控处理一行，
     字段与知识库「修正记录」表一致：事件编号、画像编号、偏差原因、修正前值、
     修正后值、验证结果、处理人、修正时间。表头只出现一次，行内不再重复字段名。
     知识库表的「操作 ▸ 沉淀为知识条目」是知识库页的动作，不搬进处理弹窗。 */
  var HANDLE_COLS = [
    { label: '事件编号', width: '118px' },
    { label: '画像编号', width: '102px' },
    { label: '偏差原因', width: '' },
    { label: '修正前值', width: '186px' },
    { label: '修正后值', width: '206px' },
    { label: '验证结果', width: '92px' },
    { label: '处理人', width: '84px' },
    { label: '修正时间', width: '136px' }
  ];

  /* 修正前 / 修正后两格：同值不画删除线；有变化的旧值红删、新值绿粗；
     空值给 —，不编造。 */
  function diffPair(beforeRaw, afterRaw) {
    var before = beforeRaw == null ? '' : String(beforeRaw);
    var after = afterRaw == null ? '' : String(afterRaw);
    if (before === after) {
      return {
        before: '<span class="qcc-diff-same">' + E(before || after || '—') + '</span>',
        after: '<span class="qcc-diff-same">' + E(after || before || '—') + '</span>'
      };
    }
    return {
      before: before ? '<del class="qcc-diff-old">' + E(before) + '</del>' : '<span class="qcc-muted">—</span>',
      after: after ? '<ins class="qcc-diff-new">' + E(after) + '</ins>' : '<span class="qcc-muted">—</span>'
    };
  }

  /* 一条人工修正记录 → 表格一行（8 列） */
  function handleLogRow(e, c) {
    var pid = (e.recordRef || {}).recordId || '';
    var result = c.result || '待验证';
    var flag = result === '通过' ? 'badge-success' : (result === '不通过' ? 'badge-danger' : 'badge-neutral');
    var d = diffPair(c.before, c.after);
    return '<tr>' +
      '<td class="qce-hlog-eid qcc-mono">' + E(c.eventId || e.id) + '</td>' +
      '<td class="qce-hlog-pid qcc-mono">' + (pid ? E(pid) : '—') + '</td>' +
      '<td>' + E(c.reason || e.summary || '—') +
        (c.rejectReason ? '<div class="qce-hlog-reject">驳回原因：' + E(c.rejectReason) + '</div>' : '') + '</td>' +
      '<td>' + d.before + '</td>' +
      '<td>' + d.after + '</td>' +
      '<td>' + QCC.badge(result, flag) + '</td>' +
      '<td class="qce-hlog-nowrap">' + E(c.by || '—') + '</td>' +
      '<td class="qce-hlog-nowrap">' + E(c.at || '—') + '</td>' +
      '</tr>';
  }

  /* 没有人工修正、但已由系统自动闭环的事件：同样铺一行，处理人写「系统同步」，
     修正前 / 修正后由 sysClosePair 如实取值，不摆空表。 */
  function sysLogRow(e) {
    var pid = (e.recordRef || {}).recordId || '';
    var p = sysClosePair(e);
    var d = diffPair(p.before, p.after);
    var tl = e.timeline || [];
    var lastAt = '';
    for (var i = tl.length - 1; i >= 0; i--) { if (tl[i] && tl[i].t) { lastAt = tl[i].t; break; } }
    return '<tr>' +
      '<td class="qce-hlog-eid qcc-mono">' + E(e.id) + '</td>' +
      '<td class="qce-hlog-pid qcc-mono">' + (pid ? E(pid) : '—') + '</td>' +
      '<td>' + E(e.summary || '—') + '<div class="qce-hlog-note">无人工修正，由系统按口径自动闭环</div></td>' +
      '<td>' + E(p.before) + '</td>' +
      '<td>' + E(p.after) + '</td>' +
      '<td><span class="qcc-muted">—</span></td>' +
      '<td class="qce-hlog-nowrap">系统同步</td>' +
      '<td class="qce-hlog-nowrap">' + E(lastAt || e.createdAt || '—') + '</td>' +
      '</tr>';
  }

  /* 处理记录整节：表头固定 8 列；默认按提交时间倒序（与修正日志同一排序）。
     新提交的修正立即出现，验证结论由流程回写到对应记录上。 */
  function handleLogSection(e) {
    var list = QCC.eventCorrections(e.id);
    var closedRow = (!list.length && isDone(e)) ? sysLogRow(e) : '';
    var n = list.length ? list.length + ' 条' : (closedRow ? '系统同步' : '0 条');
    var cols = HANDLE_COLS.map(function (c) { return '<col' + (c.width ? ' style="width:' + c.width + '"' : '') + '>'; }).join('');
    var head = HANDLE_COLS.map(function (c) { return '<th>' + E(c.label) + '</th>'; }).join('');
    var rows = list.length
      ? list.map(function (c) { return handleLogRow(e, c); }).join('')
      : closedRow;
    var body = rows
      ? '<div class="table-wrap"><table class="data-table qce-hlog-table"><colgroup>' + cols + '</colgroup>' +
        '<thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<div class="qce-hlog-empty">暂无处理记录，提交修正后在此留痕。</div>';
    return '<section class="qce-sec qce-hlog">' +
      '<div class="qce-sec-hd">处理记录<span class="qce-sec-n">' + E(n) + '</span></div>' +
      body + '</section>';
  }

  /* 没有人工修正记录、但确实已经处理完的事件（口径收紧自动关闭 / 画像侧补录后自动闭环），
     也要给出「修正前 → 修正后」。值只从两处取：事件自带的描述、画像当前的字段值（SP_QC_API.fieldText）；
     取不到就如实写状态变化，不编造字段值。 */
  function sysClosePair(e) {
    var desc = String(e.description || '');
    var scopeOff = (e.timeline || []).some(function (n) { return n && n.type === '口径调整'; });
    var before = e.sourceLane === 'missing' ? '未记录（空）' : '';
    if (!before) {
      var hit = /命中：([^。\n]+)/.exec(desc);
      before = hit ? hit[1] : (e.summary || '问题存在');
    }
    var after = '';
    try {
      var api = window.SP_QC_API;
      var rid = (e.recordRef || {}).recordId;
      if (!scopeOff && api && typeof api.fieldText === 'function' && rid && e.sourceRule) {
        var f = api.fieldText(rid, e.sourceRule);
        if (f && f.state === 'valid' && f.text) after = f.text;
      }
    } catch (err) { after = ''; }
    if (!after) after = scopeOff ? '已排除（口径收紧，不再计入偏差事件）' : '画像侧不再命中该问题';
    return { before: before, after: after, scopeOff: scopeOff };
  }

  function sysCloseCard(e) {
    var p = sysClosePair(e);
    return '<div class="qce-correction">' +
      '<div class="qce-cx-diff">' +
        '<div class="qce-cx-line"><span class="qce-cx-k">修正前值</span>' +
          '<span class="qce-cx-v">' + E(p.before) + '</span></div>' +
        '<div class="qce-cx-line"><span class="qce-cx-k">修正后值</span>' +
          '<span class="qce-cx-v is-new">' + E(p.after) + '</span></div>' +
      '</div>' +
      '</div>';
  }

  /* 抽屉正文：保持简洁——出了什么问题（问题描述）、该填什么（动作区），
     下面固定跟「处理记录」：质控处理的留痕，字段与修正日志一致。
     动作区仍按状态只给一个动作组，处理完由流程回写处理记录，不另加说明块。
     没有徽标抬头、没有环节节点条、没有事件信息四格、没有时间线：
     那些在列表行和修正日志里都查得到。 */
  function drawerBody(e) {
    var desc = (e.description && e.description !== e.summary) ? e.description : (e.description || e.summary || '');
    var advice = eventAdvice(e);
    var act = rowActionHtml(e);
    var origin = '';
    if (e.terminalPortrait === true) {
      var archId = e.archiveId || (e.recordRef || {}).archiveId || '';
      var round = e.archiveRound != null ? e.archiveRound : (e.recordRef || {}).archiveRound;
      origin = '<div class="qce-origin">' + QCC.badge('终末画像', 'badge-info') +
        '<span class="qce-origin-txt">质控退回' +
          (round != null && round !== '' ? ' · 第 ' + E(round) + ' 轮' : '') +
          (archId ? ' · 归档记录 ' + E(archId) : '') + '</span>' +
        (archId ? '<button type="button" class="btn btn-sm btn-ghost" data-qcc="arcOpen" data-arg="' +
          E(archId) + '">查看归档记录</button>' : '') +
        '</div>';
    }
    return '<div class="qce-drawer">' +
      '<section class="qce-sec"><div class="qce-sec-hd">问题描述</div>' + origin +
        '<p class="qce-desc">' + E(desc) + '</p></section>' +
      (advice ? '<section class="qce-sec"><div class="qce-sec-hd">处理建议</div>' +
        '<p class="qce-desc qce-advice">' + E(advice) + '</p></section>' : '') +
      (act ? '<div class="qce-act">' + act + '</div>' : '') +
      handleLogSection(e) +
      '</div>';
  }

  /* 抽屉里的动作区：按状态永远只有一个动作组，不会出现空态
       待分配 / 处理中 / 已升级 → 直接提交修正（不再要求先人工指派责任人；
       无责任人事件已按户籍自动归属到登记处，打开即可填修正）
       已修正                 → 验证通过 / 验证不通过
       已验证                 → 关闭事件
       关闭                   → 只读 */
  function rowActionHtml(e) {
    if (e.status === '待分配' || e.status === '处理中' || e.status === '已升级') return fixForm(e);
    if (e.status === '已修正') {
      return '<div class="qcc-hint">对照上面的修正前后值与原始单据核实：通过则进入「已验证」，不通过则退回「处理中」重新修正。</div>' +
        '<div class="qce-act-btns">' +
        opBtn('验证通过', 'evVerifyPass', e.id, 'btn-primary') + ' ' +
        opBtn('验证不通过', 'evVerifyFail', e.id, 'btn-danger') + '</div>';
    }
    if (e.status === '已验证') {
      return '<div class="qcc-hint">验证已通过。关闭后事件转为只读，整条时间线作为闭环记录长期留存。</div>' +
        '<div class="qce-act-btns">' + opBtn('关闭事件', 'evClose', e.id, 'btn-primary') + '</div>';
    }
    return '';
  }

  /* 自动归属面板：按患者户籍路由到登记处，只读展示归属 / 时限 / 升级取向，不人工指派 */

  function assignPanelBody(e) {
    var r = QCC.routeRegistry(e);
    var sev = e.severity || '一般';
    var hours = e.slaHours || QCC.slaOf(sev);
    var escCfg = QCC.escalationCfg();
    var globalOn = escCfg.onOverdue;
    var escOn = (e.escOn === undefined || e.escOn === null) ? globalOn : !!e.escOn;
    var sevCls = (QCC.SEVERITY_META[sev] || {}).cls || 'badge-neutral';
    return '<div class="qce-reg">' +
      kv('户籍地', E(r.city || '不详')) +
      kv('责任人/单位', E(r.org) + (r.matched ? '' : ' <span class="qcc-muted">（兜底）</span>')) +
    '</div>' +
    (r.matched ? '' : '<div class="qcc-hint">未匹配到户籍地登记处，已兜底至省级登记中心，可在归档前人工复核归属。</div>') +
    '<div class="qce-esc-mark">' +
      '<span class="badge ' + sevCls + '">' + E(sev) + '</span>' +
      '<span class="qce-esc-state ' + (escOn ? 'is-on' : 'is-off') + '">' +
        (escOn ? '超时自动升级' : '超时不升级') + '</span>' +
    '</div>' +
    '<div class="qcc-form-grid">' +
      '<div class="form-group qcc-field"><label>处理时限</label>' +
        '<div class="qcc-mono">' + E(hours) + ' 小时 · ' + E(e.dueAt) + '</div></div>' +
      '<div class="form-group qcc-field"><label>升级机制</label>' +
        '<div class="qcc-hint">' + (escOn ? '超时后自动升级本条' : '超时不升级，只留痕') + '</div></div>' +
    '</div>';
  }

  /* 处理建议：优先取画像侧规则的「修改建议」（verify.message / abnormal.suggest / missing.hint），
     每条只展示当前事件命中的那一条；取不到再退回事件描述里的「建议：…」兜底。 */
  function eventAdvice(e) {
    var api = window.SP_QC_API;
    if (api && typeof api.issueOf === 'function' && e) {
      try {
        if (e.trigger === 'scan' && (e.ruleMessage || e.message)) return String(e.ruleMessage || e.message);
        var recordId = (e.recordRef && e.recordRef.recordId) || e.id || '';
        var it = api.issueOf(recordId) || {};
        var ruleId = e.ruleCode || e.sourceRule || (e.recordRef || {}).ruleCode || '';
        var field = e.portraitField || '';
        var hitRule = null;
        (it.verify || []).some(function (v) {
          if (ruleId && String(v.ruleId) === String(ruleId)) { hitRule = v; return true; }
          if (field && String(v.field) === String(field)) { hitRule = v; return true; }
          return false;
        });
        if (hitRule && hitRule.message) return String(hitRule.message);
        var hitAb = null;
        (it.abnormal || []).some(function (a) {
          if (ruleId && String(a.ruleId) === String(ruleId)) { hitAb = a; return true; }
          return false;
        });
        if (hitAb && hitAb.suggest) return String(hitAb.suggest);
        var hitMiss = null;
        (it.missing || []).some(function (m) {
          if (field && String(m.key) === String(field)) { hitMiss = m; return true; }
          return false;
        });
        if (hitMiss && hitMiss.hint) return String(hitMiss.hint);
      } catch (err) { /* 画像模块未加载时忽略，按事件描述兜底 */ }
    }
    var desc = String((e && e.description) || '');
    var m = /建议[：:]([^\n。]+)/.exec(desc);
    return m ? m[1].trim() : '';
  }

  /* ---------------- 提交修正表单 ---------------- */
  /* 处理弹窗只让填一样东西：修正后数据。
     修正原因不再让人手填——问题描述本身就是依据，提交时自动带过去，
     修正日志 / 知识库的「原因」列因此不会空。 */
  function fixForm(e) {
    var meta = fixFieldMeta(e);
    var label = meta && meta.label ? ('修正后数据（' + meta.label + '）') : '修正后数据';
    var hint = fixFormatHint(meta);
    var opts = meta && meta.fixOptions ? meta.fixOptions : [];
    var fld = { id: 'evFixAfter', label: label, required: true };
    if (opts.length) {
      /* 画像要素关联了编码体系：直接下拉选字典维护的规范值，不手填 */
      fld.type = 'select';
      fld.options = opts;
      fld.value = '';
      fld.placeholder = '请选择修正后的规范值';
      hint = '从下拉框选择该字段关联编码体系中的规范值。';
    } else {
      fld.placeholder = meta && meta.options && meta.options.length
        ? ('如「' + meta.options[0] + '」')
        : '填写修正后的准确值，如「形态码 8041/3（小细胞癌）」';
    }
    fld.hint = hint;
    return '<div class="qce-fix-panel">' + QCC.field(fld) +
      '<div class="qcc-form-foot">' +
        '<button type="button" class="btn btn-primary" data-qcc="evFixSubmit" data-arg="' + E(e.id) + '">提交修正</button>' +
      '</div></div>';
  }

  /* ============================================================================
   * 功能点 1：登记偏差事件
   * 规则扫描只覆盖「字段级可自动判定」的问题；登记、随访、病案环节人工发现的问题
   * （报告卡串号、纸质原件与系统不符…）规则判不出来，必须能手工登记，
   * 否则这些偏差在这套系统里连记都记不下来。
   * ========================================================================== */
  var SOURCE_OPTIONS = ['登记报告卡', '随访记录', '病理报告', '影像报告', '病案首页', '死亡登记', '其他'];

  /* 户籍地（市）选项：归属按户籍自动路由到对应登记处；不详则兜底省级登记中心 */
  function cityOptions() {
    return ['<option value="">不详（兜底省级登记中心）</option>'].concat(
      Object.keys(QCC.CITY_REGISTRY).map(function (c) {
        return '<option value="' + E(c) + '">' + E(c) + '</option>';
      })
    ).join('');
  }

  QCC.evNew = function () {
    var srcOpts = SOURCE_OPTIONS.map(function (s) {
      return '<option value="' + E(s) + '">' + E(s) + '</option>';
    }).join('');
    var ruleOpts = '<option value="">人工判断，未对应规则</option>' + RULES.map(function (r) {
      return '<option value="' + E(r.code) + '">' + E(r.code) + ' · ' + E(r.name) + '</option>';
    }).join('');
    var fieldOpts = '<option value="">不针对单一要素</option>' + ELEMENT_GROUPS.map(function (g) {
      return '<optgroup label="' + E(g.dim) + '">' + g.items.map(function (f) {
        return '<option value="' + E(f) + '">' + E(f) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    var m = QCC.modal({
      wide: true,
      title: '登记偏差事件',
      body:
        '<div class="qcc-hint qce-new-hint">在原始单据上发现问题后登记，事件进入「处理中」。' +
          '归属按患者户籍地自动分派到对应登记处，无需人工指派，登记后即可直接填写修正；规则扫描命中的问题会自动进入本列表。</div>' +
        '<div class="qcc-form-grid">' +
          QCC.field({
            id: 'evNewSummary', label: '偏差原因', required: true, wide: true,
            placeholder: '一句话说清哪里不对，例如「病理分级与病理报告原文不一致」'
          }) +
          QCC.field({
            id: 'evNewDesc', label: '问题描述', type: 'textarea', wide: true,
            placeholder: '具体是哪个字段、当前值与应为的值、依据是什么'
          }) +
          '<div class="form-group qcc-field" data-field="evNewSeverity">' +
            '<label><span class="qcc-req">*</span>严重程度</label>' +
            '<div class="qcc-radio-group">' +
              QCC.SEVERITIES.map(function (s, i) {
                return '<label class="qcc-radio"><input type="radio" name="evNewSeverity" value="' + E(s) + '"' +
                  (i === 0 ? ' checked' : '') + ' onchange="QCC.evNewSev(this.value)">' + E(s) + '</label>';
              }).join('') +
            '</div>' +
            '<div class="qcc-hint">处理时限 <b id="evNewSla">' + E(QCC.slaOf('一般')) + '</b> 小时（可在「画像配置 ▸ 时限与升级设置」调整）</div>' +
          '</div>' +
          '<div class="form-group qcc-field" data-field="evNewSource">' +
            '<label for="evNewSource">来源单据</label>' +
            '<select id="evNewSource">' + srcOpts + '</select>' +
          '</div>' +
          '<div class="form-group qcc-field" data-field="evNewCity">' +
            '<label for="evNewCity">户籍地（市）</label>' +
            '<select id="evNewCity">' + cityOptions() + '</select>' +
            '<div class="qcc-hint">归属按此城市自动分派到对应登记处；不详则兜底省级登记中心</div>' +
          '</div>' +
          '<div class="form-group qcc-field" data-field="evNewField">' +
            '<label for="evNewField">关联要素</label>' +
            '<select id="evNewField">' + fieldOpts + '</select>' +
          '</div>' +
          '<div class="form-group qcc-field" data-field="evNewRule">' +
            '<label for="evNewRule">命中规则</label>' +
            '<select id="evNewRule">' + ruleOpts + '</select>' +
          '</div>' +
          QCC.field({ id: 'evNewPatient', label: '患者姓名', placeholder: '如 陈建国' }) +
          QCC.field({ id: 'evNewCard', label: '画像编号', placeholder: '如 JX-2026-000318' }) +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evNewOk">登记并提交</button>',
      onClose: function () { newModal = null; }
    });
    newModal = m;
  };
  var newModal = null;

  /* 切严重程度时同步下面的时限小时数：登记人要知道这一条多久要办完 */
  QCC.evNewSev = function (sev) {
    var b = el('evNewSla');
    if (b) b.textContent = String(QCC.slaOf(sev));
  };

  QCC.evNewOk = function () {
    if (!newModal) return;
    var root = newModal.el;
    clearErrors(root);
    var summary = (el('evNewSummary').value || '').trim();
    if (!summary) { fail(root, 'evNewSummary', '请填写偏差原因'); return; }
    var sevEl = root.querySelector('input[name="evNewSeverity"]:checked');
    var severity = sevEl ? sevEl.value : '一般';
    var patient = (el('evNewPatient').value || '').trim();
    var cardNo = (el('evNewCard').value || '').trim();
    /* 患者与报告卡至少给一个：都不填的事件没法回查，等于只记了一句话 */
    if (!patient && !cardNo) { fail(root, 'evNewPatient', '患者姓名与画像编号至少填写一项'); return; }

    var fieldLabel = el('evNewField').value || '';
    var ruleCode = el('evNewRule').value || '';
    var city = el('evNewCity').value || '';
    var e = QCC.createEvent({
      summary: summary,
      description: (el('evNewDesc').value || '').trim() || summary,
      severity: severity,
      city: city,
      source: el('evNewSource').value || '登记报告卡',
      portraitField: fieldLabel,
      portraitFieldLabel: fieldLabel,
      ruleCode: ruleCode,
      trigger: 'manual',
      recordRef: { patient: patient, cardNo: cardNo, recordId: '', city: city }
    });
    newModal.close();
    QCC.toast('已登记 ' + e.id + '，按户籍自动分派至 ' + e.hospital + '，处理时限至 ' + e.dueAt);
    /* 登记完直接打开这条的抽屉：归属与时限一目了然，省一次翻列表 */
    LIST_F = {};
    LIST_PAGE = 1;
    QCC.rerender();
    QCC.evOpenDrawer(e.id);
  };

  /* ============================================================================
   * 功能点 3 / 4：时限与升级设置
   * 壳层早就提供了 QCC.saveSlaCfg / saveEscalationCfg，但一直没有任何页面入口，
   * 这两项配置事实上是写死的。现在补上弹窗，改完立即对后续建单与指派生效。
   * ========================================================================== */
  var slaModal = null;

  QCC.evSlaCfg = function () {
    var sla = QCC.slaCfg();
    var esc = QCC.escalationCfg();
    var hoursFields = QCC.SEVERITIES.map(function (s) {
      return '<div class="form-group qcc-field" data-field="sla_' + E(s) + '">' +
        '<label for="sla_' + E(s) + '"><span class="qcc-req">*</span>' + E(s) + '</label>' +
        '<input id="sla_' + E(s) + '" type="number" min="1" max="720" step="1" value="' + E(sla[s]) + '">' +
        '<div class="qcc-hint">小时</div>' +
        '<div class="field-error"></div></div>';
    }).join('');
    var checks = [
      ['escOverdue', 'onOverdue', '超过处理时限自动升级', '超时事件状态转「已升级」，并通知责任人']
    ].map(function (c) {
      return '<label class="qcc-check"><input type="checkbox" id="' + c[0] + '"' + (esc[c[1]] ? ' checked' : '') + '>' +
        '<span><b>' + E(c[2]) + '</b><i>' + E(c[3]) + '</i></span></label>';
    }).join('');

    slaModal = QCC.modal({
      wide: true,
      title: '时限与升级设置',
      body:
        '<div class="qce-cfg-sec"><div class="qce-cfg-hd">处理时限（按严重程度）</div>' +
          '<div class="qcc-hint">建单与指派时按这里的小时数定时限；指派时可对单条事件单独调整。范围 1–720 小时。</div>' +
          '<div class="qce-sla-grid">' + hoursFields + '</div></div>' +
        '<div class="qce-cfg-sec"><div class="qce-cfg-hd">升级机制</div>' +
          '<div class="qcc-hint">决定超过处理时限后系统怎么处置。关闭自动升级后，超时事件只留在时间线上，不再改状态。</div>' +
          '<div class="qce-check-list">' + checks + '</div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-ghost" data-qcc="evSlaReset">恢复默认</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evSlaSave">保存设置</button>',
      onClose: function () { slaModal = null; }
    });
  };

  /* 写复选框：与 isChecked 对称，浏览器与模拟 DOM 都能正确落值 */
  function setChecked(node, on) {
    if (!node) return;
    node.checked = !!on;
    if (on) node.setAttribute('checked', 'checked');
    else node.removeAttribute('checked');
  }

  function readSlaForm(root) {
    var obj = {};
    QCC.SEVERITIES.forEach(function (s) {
      obj[s] = Number((root.querySelector('#sla_' + s) || {}).value);
    });
    return obj;
  }

  /* 读复选框：浏览器里 .checked 是布尔值；linkedom 等模拟 DOM 只认 checked 属性，
     读出来是 undefined。两种都兼容，测试与真实页面走同一套口径。 */
  function isChecked(node) {
    if (!node) return false;
    if (typeof node.checked === 'boolean') return node.checked;
    return node.hasAttribute('checked');
  }

  QCC.evSlaSave = function () {
    if (!slaModal) return;
    var root = slaModal.el;
    clearErrors(root);
    var vals = readSlaForm(root);
    var bad = QCC.SEVERITIES.filter(function (s) {
      return !(isFinite(vals[s]) && vals[s] >= 1 && vals[s] <= 720);
    });
    if (bad.length) {
      fail(root, 'sla_' + bad[0], '请填写 1–720 之间的小时数');
      return;
    }
    QCC.saveSlaCfg(vals);
    QCC.saveEscalationCfg({ onOverdue: isChecked(el('escOverdue')) });
    slaModal.close();
    QCC.toast('时限与升级设置已保存，后续建单与指派按新配置执行');
    QCC.rerender();
  };

  QCC.evSlaReset = function () {
    if (!slaModal) return;
    var root = slaModal.el;
    QCC.SEVERITIES.forEach(function (s) {
      var box = root.querySelector('#sla_' + s);
      if (box) box.value = String(QCC.SLA_DEFAULT[s]);
    });
    setChecked(root.querySelector('#escOverdue'), !!QCC.ESCALATE_DEFAULT.onOverdue);
    QCC.toast('已填入默认值，点「保存设置」生效');
  };

  /* ============================================================================
   * 抽屉开关
   * ========================================================================== */
  function closeDrawer() {
    if (drawer) { var d = drawer; drawer = null; d.close(); }
    OPEN_ID = '';
  }

  /* 句柄是否还挂在文档里。切页（navigateTo 重绘 #pageContainer）会把抽屉节点一起清掉，
     但模块里的句柄还在——这时不能只往脱树的节点里写内容，否则「点了没反应」。 */
  function drawerAlive() {
    return !!(drawer && drawer.el && document.body.contains(drawer.el));
  }

  function paintDrawer() {
    if (!OPEN_ID) return;
    var e = QCC.findEvent(OPEN_ID);
    if (!e) { closeDrawer(); return; }
    if (!drawerAlive()) {
      drawer = QCC.drawer({
        title: '偏差事件 · ' + OPEN_ID,
        body: '',
        /* 处理记录是与修正日志同构的 8 列表格，弹窗放宽到能横铺整表，不折成卡片 */
        wide: true,
        onClose: function () { drawer = null; OPEN_ID = ''; rerenderList(); }
      });
    }
    drawer.el.querySelector('.qcc-drawer-body').innerHTML = drawerBody(e);
  }

  /* 重绘列表但不重开抽屉：抽屉是独立挂载的节点，挂在 #pageContainer 里，
     直接整页重绘会把浮层一起抹掉。所以重绘前把浮层摘出来，重绘后再挂回去。
     （早先先建抽屉再重绘，抽屉当场就被 innerHTML 覆盖掉了，表现为「点了没反应」。） */
  function rerenderList() {
    var host = document.getElementById('pageContainer');
    if (!host || !QCC.currentPageId) return;
    var floats = Array.prototype.slice.call(host.querySelectorAll(':scope > .qcc-mask'));
    floats.forEach(function (m) { host.removeChild(m); });
    host.innerHTML = QCC.renderPage(QCC.currentPageId);
    floats.forEach(function (m) { host.appendChild(m); });
    QCC.syncBell();
  }

  /* 打开 / 刷新抽屉。事件不在当前筛选结果里时清掉筛选，否则跳过来看不到它 */
  QCC.evOpenDrawer = function (id) {
    var e = QCC.findEvent(id);
    if (!e) { QCC.toast('事件不存在', 'error'); return; }
    QCC.markEventRead(id, QCC.inboxOwner ? QCC.inboxOwner() : '');
    if (OPEN_ID !== id) assignState = { eventId: '', orgName: '', selId: '', hours: '', esc: '' };
    OPEN_ID = id;
    paintDrawer();
    rerenderList();
  };
  QCC.evCloseDrawer = function () { closeDrawer(); rerenderList(); };

  /* 外部各处（通知、知识库、绩效、终末、待办）跳「qcc-event|<id>」统一落到列表并打开抽屉 */
  QCC.evOpen = function (id) {
    if (!id) return;
    LIST_F = {};
    LIST_PAGE = 1;
    var e = QCC.findEvent(id);
    if (e) {
      var idx = scopedEvents().indexOf(e);
      LIST_PAGE = Math.max(1, Math.floor(idx / PAGE_SIZE) + 1);
    }
    go('qcc-events');
    setTimeout(function () { QCC.evOpenDrawer(id); }, 60);
  };
  QCC.evBack = function () { closeDrawer(); go('qcc-events'); };

  /* 跳到画像患者列表并打开该事件对应的画像详情；按 recordId（画像记录 id）定位 */
  QCC.evOpenPortrait = function (recordId) {
    if (!recordId) return;
    if (typeof window.navigateTo === 'function') window.navigateTo('sp-patients');
    if (typeof window._spOpenDetail === 'function') window._spOpenDetail(recordId);
  };

  /* ============================================================================
   * 列表交互
   * ========================================================================== */

  /* 筛选状态：下拉直接读 value */
  QCC.evFilter = function (node) {
    if (!node || !node.id) return;
    LIST_F[node.id] = node.value;
    /* 人手动动了状态下拉，就丢掉外部预设的精确状态（那是磁贴带来的临时条件） */
    if (node.id === 'evfStatus') LIST_F.evExact = '';
    LIST_PAGE = 1;
    QCC.rerender();
  };

  /* 搜索：边打边筛。整页重绘会丢焦点，所以重绘后把焦点与光标位置放回搜索框。 */
  var searchTimer = null, searchFocusPos = 0;
  QCC.evSearch = function (node) {
    if (!node) return;
    LIST_F.evSearch = node.value;
    searchFocusPos = node.selectionStart || 0;
    LIST_PAGE = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      QCC.rerender();
      var box = document.getElementById('evSearch');
      if (!box) return;
      box.focus();
      try { box.setSelectionRange(searchFocusPos, searchFocusPos); } catch (e) {}
    }, 200);
  };
  QCC.evFilterReset = function () {
    LIST_F = {};
    LIST_PAGE = 1;
    QCC.rerender();
  };
  /* 供其他页面跳转时预设状态筛选（如绩效页的实时监控磁贴）。
     LIST_F 是模块私有状态，外部只能通过这个入口写，避免直接改内部变量。 */
  QCC.evPresetStatus = function (status) {
    /* 预设的含义是「只看这个信号」，不能叠加上一页留下的筛选：
       否则从绩效页点「待验证」进来，会带着上次的科室 / 状态条件，出现空列表。
       列表只露两级状态，所以下拉落到对应那一级，精确状态放在 evExact 里做隐式条件——
       磁贴「待验证 1 条」点进来仍是 1 条，而不是把整个「已处理」都倒出来。 */
    LIST_F = {};
    LIST_F.evfStatus = status ? (DONE_STATUSES.indexOf(status) >= 0 ? 'done' : 'undone') : '';
    LIST_F.evExact = status || '';
    LIST_PAGE = 1;
  };

  /* 兼容旧调用：快捷范围已并进筛选条，「已超时」现在是一个筛选项 */
  QCC.evQuick = function (key) {
    LIST_F.evfOverdue = key === 'overdue' ? '1' : '';
    LIST_PAGE = 1;
    QCC.rerender();
  };
  QCC.evPage = function (n) {
    var p = parseInt(n, 10);
    if (!p || p < 1) return;
    LIST_PAGE = p;
    QCC.rerender();
  };
  QCC.evSort = function (key) {
    if (LIST_SORT.key === key) LIST_SORT.dir = LIST_SORT.dir === 'asc' ? 'desc' : 'asc';
    else LIST_SORT = { key: key, dir: 'desc' };
    LIST_PAGE = 1;
    QCC.rerender();
  };

  QCC.evExport = function () {
    var list = filteredEvents();
    var rows = [['事件编号', '偏差原因', '来源', '是否终末画像', '患者', '画像编号', '责任人/单位', '处理人', '告警级别', '状态', '处理时限', '创建时间']];
    list.forEach(function (e) {
      var ref = e.recordRef || {};
      var corrs = (QCC.db.corrections || []).filter(function (c) { return c.eventId === e.id; });
      var handler = corrs.length ? (corrs[0].by || '') : '—';
      rows.push([
        e.id, e.summary, e.source || '', e.terminalPortrait === true ? '是' : '否', ref.patient || '', ref.cardNo || '',
        e.hospital || e.dept || '', handler, levelLabel(e.severity || '一般'), statusBinText(e),
        QCC.countdown(e.dueAt).text, e.createdAt
      ]);
    });
    downloadCsv('偏差事件_' + QCC.today() + '.csv', rows);
    QCC.toast('已导出 ' + list.length + ' 条事件');
  };

  /* ============================================================================
   * 质控预警报告：按当前筛选的事件队列生成，预览后可导出 CSV 表格或打印为 PDF。
   * ========================================================================== */
  function warningStats(list) {
    var sev = { '提示': 0, '警告': 0, '严重': 0 }, done = 0, over = 0, terminal = 0;
    list.forEach(function (e) {
      sev[levelLabel(e.severity || '一般')]++;
      if (isDone(e)) done++;
      var cd = QCC.countdown(e.dueAt);
      if (!isDone(e) && cd && /超时/.test(cd.text || '')) over++;
      if (e.terminalPortrait === true) terminal++;
    });
    return { total: list.length, sev: sev, done: done, pending: list.length - done, over: over, terminal: terminal };
  }
  function warningRows(list) {
    var rows = [['序号', '事件编号', '画像编号', '患者', '偏差原因', '是否终末画像', '责任人/单位', '处理人', '告警级别', '状态', '处理时限', '创建时间']];
    list.forEach(function (e, i) {
      var ref = e.recordRef || {};
      var corrs = (QCC.db.corrections || []).filter(function (c) { return c.eventId === e.id; });
      var handler = corrs.length ? (corrs[0].by || '') : (e.ownerName || '—');
      rows.push([i + 1, e.id, ref.cardNo || '', ref.patient || '', e.summary || '',
        e.terminalPortrait === true ? '是' : '否', e.hospital || e.dept || '', handler,
        levelLabel(e.severity || '一般'), statusBinText(e), QCC.countdown(e.dueAt).text, e.createdAt]);
    });
    return rows;
  }
  var REP_MODAL = null;
  QCC.evWarningReport = function () {
    QCC.reload();
    var list = filteredEvents();
    if (!list.length) { QCC.toast('当前筛选条件下没有事件，无法生成报告', 'error'); return; }
    var s = warningStats(list);
    var head = '<div class="qewr-doc" id="qewrDoc">' +
      '<div class="qewr-title">质控预警报告</div>' +
      '<div class="qewr-sub">数据质控中心 · 偏差事件预警 · 生成时间 ' + E(QCC.now ? QCC.now() : (new Date()).toLocaleString('zh-CN', { hour12: false })) + '</div>' +
      '<div class="qewr-sum">' +
      '<span>事件总数 <b>' + s.total + '</b></span>' +
      '<span>严重 <b class="lv-sev">' + s.sev['严重'] + '</b></span>' +
      '<span>警告 <b class="lv-warn">' + s.sev['警告'] + '</b></span>' +
      '<span>提示 <b class="lv-info">' + s.sev['提示'] + '</b></span>' +
      '<span>已处理 <b>' + s.done + '</b></span>' +
      '<span>未处理 <b class="lv-warn">' + s.pending + '</b></span>' +
      '<span>已超时 <b class="lv-sev">' + s.over + '</b></span>' +
      '<span>终末画像 <b>' + s.terminal + '</b></span>' +
      '</div>';
    var bodyRows = warningRows(list).slice(1).map(function (r) {
      var lvcls = r[8] === '严重' ? 'lv-sev' : r[8] === '警告' ? 'lv-warn' : 'lv-info';
      var cells = r.map(function (v, i) {
        return i === 8 ? '<td><span class="' + lvcls + '">' + E(v) + '</span></td>' : '<td>' + E(v) + '</td>';
      });
      return '<tr>' + cells.join('') + '</tr>';
    }).join('');
    var table = '<table class="qewr-table"><thead><tr>' +
      ['序号', '事件编号', '画像编号', '患者', '偏差原因', '终末画像', '责任人/单位', '处理人', '级别', '状态', '处理时限', '创建时间']
        .map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + bodyRows + '</tbody></table>';
    var foot = '<div class="qewr-foot">本报告按当前筛选条件生成，反映生成时点的偏差事件预警状态；处理结论以偏差事件中心记录为准。</div></div>';
    REP_MODAL = QCC.modal({
      title: '质控预警报告',
      wide: true,
      body: head + table + foot,
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>关闭</button>' +
        '<button type="button" class="btn btn-outline" data-qcc="evWarnCsv">导出表格（CSV）</button>' +
        '<button type="button" class="btn btn-primary" data-qcc="evWarnPdf">导出 PDF</button>',
      onClose: function () { REP_MODAL = null; }
    });
  };
  QCC.evWarnCsv = function () {
    var list = filteredEvents();
    if (!list.length) { QCC.toast('没有可导出的事件', 'error'); return; }
    downloadCsv('质控预警报告_' + QCC.today() + '.csv', warningRows(list));
    QCC.toast('已导出质控预警报告表格（CSV · UTF-8 BOM）');
  };
  QCC.evWarnPdf = function () {
    QCC.toast('已打开打印对话框，请在「目标打印机」中选择「另存为 PDF」');
    setTimeout(function () { try { window.print(); } catch (e) { QCC.toast('当前环境不支持打印导出', 'error'); } }, 120);
  };

  /* ============================================================================
   * 修正 / 验证 / 关闭
   * ========================================================================== */

  QCC.evFixSubmit = function (eventId) {
    var after = (el('evFixAfter') && el('evFixAfter').value || '').trim();

    /* 只校验修正后数据：原因不用填，取事件自己的问题描述 */
    var root = drawer ? drawer.el : document;
    clearErrors(root);
    var e = QCC.findEvent(eventId);
    var meta = fixFieldMeta(e);
    var fmtErr = validateFixValue(meta, after);
    if (fmtErr) {
      var fieldName = meta && meta.label ? meta.label : '修正后数据';
      fail(root, 'evFixAfter', '「' + fieldName + '」格式错误：' + fmtErr);
      return;
    }

    var reason = (e ? (e.description || e.summary || '') : '').trim();
    var res = QCC.submitCorrection(eventId, {
      before: e ? recordSnapshot(e) : '',
      after: after,
      reason: reason
    });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    QCC.toast('修正已提交，事件状态流转为「已修正」，等待审核');
    paintDrawer();
    rerenderList();
  };

  QCC.evVerifyPass = function (eventId) {
    var e0 = QCC.findEvent(eventId);
    if (!e0) return;
    /* 单一身份下「提交人 = 验证人」是常态，不再按角色判断是否提醒；
       改为按事件实际的责任人是否就是当前处理人来提示。 */
    var selfReview = !!(e0.ownerId && e0.ownerId === QCC.currentOwnerId());
    QCC.confirm({
      title: '验证通过',
      body: '<div>确认本次修正已核实无误？通过后事件状态变为「已验证」，由管理员关闭归档。</div>' +
        (selfReview ? QCC.alert('注意：这条修正由你本人（' + E(e0.ownerName) +
          '）提交。按职责分离原则应由他人验证；继续操作将在时间线上记为「本人复核」。', 'danger') : ''),
      okText: '验证通过',
      onOk: function () {
        var res = QCC.transition(eventId, 'verify', {
          pass: true, note: selfReview ? '本人复核：提交人与验证人相同' : '修正内容核实无误'
        });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('验证通过');
        paintDrawer();
        rerenderList();
        return true;
      }
    });
  };

  var verifyModal = null;
  QCC.evVerifyFail = function (eventId) {
    verifyModal = QCC.modal({
      title: '验证不通过',
      body: '<div class="form-group" data-field="evReject"><label><span class="qcc-req">*</span>驳回原因</label>' +
        '<textarea id="evRejectReason" placeholder="说明不通过的原因，退回责任人重新修正"></textarea>' +
        '<div class="field-error"></div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-danger" data-qcc="evVerifyFailOk" data-arg="' + E(eventId) + '">确认驳回</button>',
      onClose: function () { verifyModal = null; }
    });
  };
  QCC.evVerifyFailOk = function (id) {
    if (!verifyModal) return;
    var root = verifyModal.el;
    var box = el('evRejectReason');
    var reason = (box && box.value || '').trim();
    if (!reason) { fail(root, 'evReject', '请填写驳回原因'); return; }
    var res = QCC.transition(id, 'verify', { pass: false, rejectReason: reason });
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }
    verifyModal.close();
    QCC.toast('已驳回，事件退回「处理中」');
    paintDrawer();
    rerenderList();
  };

  QCC.evClose = function (eventId) {
    QCC.confirm({
      title: '关闭事件',
      body: '<div>关闭后该事件转为只读，整条时间线作为闭环记录长期留存。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">事件：' + E(eventId) + '</div>',
      okText: '关闭事件',
      onOk: function () {
        var res = QCC.transition(eventId, 'close', { note: '闭环归档' });
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('事件已关闭');
        paintDrawer();
        rerenderList();
        return true;
      }
    });
  };

  /* ============================================================================
   * 来源联动
   * ========================================================================== */

  /* 全局委托只认 QCC.actions；把本页的 data-qcc 动作名登记进去 */
  ['evOpen', 'evBack', 'evQuick', 'evNew', 'evNewOk', 'evNewSev',
    'evSlaCfg', 'evSlaSave', 'evSlaReset',
    'evFilterReset', 'evPage', 'evSort', 'evExport',
    'evWarningReport', 'evWarnCsv', 'evWarnPdf',
    'evOpenDrawer', 'evCloseDrawer', 'evOpenPortrait',
    'evFixSubmit', 'evVerifyPass', 'evVerifyFail', 'evVerifyFailOk', 'evClose'
  ].forEach(function (name) {
    QCC.actions[name] = function (arg) { QCC[name](arg); };
  });
  /* 这两个是内联 onchange 调的，参数是 DOM 节点不是 id */
  QCC.actions.evFilter = function () {};
  QCC.actions.evSearch = function () {};

  /* ============================================================================
   * 五条简单规则扫描：只做字段级可判定的校验，不做临床合理性判断。
   * 扫描对象是上游原始记录（tumorEvents）；命中问题由人工核对后修正。
   * 偏差事件只覆盖画像四块字段（患者基础 / 肿瘤特征 / 诊疗过程 / 随访与结局）；
   * 身份标识（身份证号、MPI 主索引）、费用、治疗明细等四块以外的问题不进本列表。
   * 第一版临床匹配性、依据充分性、死因相关性等不自动判，走人工登记。
   * ========================================================================== */
  var REQUIRED_FIELDS = [
    { k: 'sex', label: '性别' },
    { k: 'age', label: '确诊年龄' },
    { k: 'diagDate', label: '确诊日期' },
    { k: 'site', label: '原发部位' },
    { k: 'path', label: '病理类型' },
    { k: 'stage', label: '分期' }
  ];
  var ENUM = {
    sex: ['男', '女'],
    vitalStatus: ['存活', '失访', '死亡'],
    followStatus: ['随访中', '失访', '死亡结案']
  };

  function normStatus(v) {
    if (v == null) return '';
    var s = String(v);
    if (s.indexOf('存活') >= 0) return '存活';
    if (s.indexOf('失访') >= 0) return '失访';
    if (s.indexOf('死亡') >= 0) return '死亡';
    return s;
  }
  function parseD(v) {
    if (!v) return null;
    var t = Date.parse(String(v));
    return isNaN(t) ? null : new Date(t);
  }

  /* 单条记录扫描，返回问题列表 {ruleCode, field, fieldLabel, actual, message} */
  QCC.scanRecord = function (rec) {
    var issues = [];
    if (!rec) return issues;

    /* R-MISS 关键信息缺失 */
    REQUIRED_FIELDS.forEach(function (f) {
      var v = rec[f.k];
      if (v === null || v === undefined || String(v).trim() === '') {
        issues.push({ ruleCode: 'R-MISS', field: f.k, fieldLabel: f.label, actual: '', message: f.label + '未记录' });
      }
    });
    var dead = normStatus(rec.vitalStatus) === '死亡';
    if (dead && (!rec.deathDate || !String(rec.deathDate).trim())) {
      issues.push({ ruleCode: 'R-MISS', field: 'deathDate', fieldLabel: '死亡日期', actual: '', message: '死亡状态缺少死亡日期' });
    }
    if (!dead && (!rec.lastFu || !String(rec.lastFu).trim())) {
      issues.push({ ruleCode: 'R-MISS', field: 'lastFu', fieldLabel: '末次随访日期', actual: '', message: '缺少末次随访日期' });
    }

    /* R-DATE 日期时序倒挂 */
    var diag = parseD(rec.diagDate), tTreat = parseD(rec.tTreat);
    if (diag && tTreat && tTreat.getTime() < diag.getTime()) {
      issues.push({ ruleCode: 'R-DATE', field: 'tTreat', fieldLabel: '首次治疗日期', actual: rec.tTreat, message: '首次治疗日期早于确诊日期' });
    }
    var death = parseD(rec.deathDate), lastFu = parseD(rec.lastFu);
    if (death && lastFu && death.getTime() < lastFu.getTime()) {
      issues.push({ ruleCode: 'R-DATE', field: 'deathDate', fieldLabel: '死亡日期', actual: rec.deathDate, message: '死亡日期早于末次随访日期' });
    }
    var screen = parseD(rec.screenDate);
    if (screen && diag && screen.getTime() > diag.getTime()) {
      issues.push({ ruleCode: 'R-DATE', field: 'screenDate', fieldLabel: '筛查日期', actual: rec.screenDate, message: '筛查日期晚于确诊日期' });
    }

    /* R-ENUM 取值不在字典内 */
    Object.keys(ENUM).forEach(function (k) {
      var raw = rec[k];
      if (raw === null || raw === undefined || String(raw).trim() === '') return;
      var v = (k === 'vitalStatus' || k === 'followStatus') ? normStatus(raw) : String(raw).trim();
      if (ENUM[k].indexOf(v) < 0) {
        var label = k === 'sex' ? '性别' : (k === 'vitalStatus' ? '生存状态' : '随访状态');
        issues.push({ ruleCode: 'R-ENUM', field: k, fieldLabel: label, actual: raw, message: '取值「' + raw + '」不在字典内' });
      }
    });

    /* R-AGE 年龄越界（0–110） */
    var age = Number(rec.age);
    if (rec.age !== null && rec.age !== undefined && rec.age !== '' && (isNaN(age) || age < 0 || age > 110)) {
      issues.push({ ruleCode: 'R-AGE', field: 'age', fieldLabel: '确诊年龄', actual: rec.age, message: '年龄越界（应为 0–110）' });
    }

    /* R-CODE 编码格式：仅校肿瘤特征块内的 ICD-10 / ICD-O-3 编码；身份标识（身份证号等）不进偏差事件 */
    ['icd10', 'icdo3', 'icdO3'].forEach(function (k) {
      var v = rec[k];
      if (v && !/^[A-Z]\d{2}(\.\d+)?$/.test(String(v).trim())) {
        issues.push({ ruleCode: 'R-CODE', field: k, fieldLabel: 'ICD 编码', actual: v, message: 'ICD 编码格式不合规' });
      }
    });

    return issues;
  };

  /* 扫描全部原始记录，只返回有命中的记录 { record, issues } */
  QCC.scanAllRecords = function () {
    return records().map(function (rec) {
      return { record: rec, issues: QCC.scanRecord(rec) };
    }).filter(function (r) { return r.issues.length; });
  };

  /* ============================================================================
   * 路由注册与样式
   * ========================================================================== */
  QCC.register('qcc-events', renderEvents);
  /* 旧链接兼容：qcc-event|<id> 一律回到列表并打开该条的抽屉 */
  QCC.registerPrefix('qcc-event|', function (pageId) {
    var id = String(pageId).slice(String(pageId).indexOf('|') + 1);
    QCC.currentPageId = 'qcc-events';
    var html = QCC.renderPage('qcc-events');
    setTimeout(function () { QCC.evOpenDrawer(id); }, 0);
    return html;
  });

  var CSS = [
    /* 已闭环事件的时限列显示实际用时，不再挂红色超时 */
    '.qcc-cd-done{color:#5b6b7f;font-size:12.5px}',

    /* ---- 列表 ---- */
    '.qce-table{width:100%;table-layout:auto}',
    '.qce-table th,.qce-table td{padding-left:10px;padding-right:10px}',
    '.qce-table th.qce-th-sort{cursor:pointer;user-select:none}',
    '.qce-table th.qce-th-sort:hover{color:var(--primary)}',
    '.qce-td-sum{max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.qce-id{font-size:12.5px;color:var(--color-text-body)}',
    '.qce-link{color:var(--primary);font-weight:600;text-decoration:none;white-space:nowrap}',
    '.qce-link:hover{text-decoration:underline}',
    '.qce-td-patient{font-size:13px;max-width:120px;line-height:1.35;white-space:nowrap}',
    '.qce-td-terminal{font-size:12.5px}',
    '.qce-origin{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 10px;padding:8px 10px;' +
      'border:1px solid #d7e3f5;border-radius:6px;background:#f7faff;font-size:12.5px;color:#475569}',
    '.qce-origin-txt{line-height:1.6;min-width:0;word-break:break-word}',
    '.qce-td-card{font-size:12.5px;max-width:150px;line-height:1.35;color:#64748b;white-space:nowrap}',
    '.qce-td-dept{font-size:13px;color:var(--color-text-body);white-space:nowrap}',
    '.qce-td-handler{font-size:13px;color:var(--color-text-body);white-space:nowrap}',
    '.qce-upgrade-tag{margin-left:6px;font-size:11px;white-space:nowrap}',
    '.qce-row:hover>td{background:#f8fafc}',
    '.qce-row.is-open>td{background:var(--primary-soft)}',
    '.qce-sub-inline{display:block;margin-top:1px;font-size:11px;color:#94a3b8;font-family:var(--font-num,monospace)}',
    '.qce-pagination .void-pagination-controls button.is-active{background:var(--primary-soft);' +
      'border-color:var(--primary);color:var(--primary);font-weight:600}',

    /* ---- 抽屉 ---- */
    /* 版式：问题描述 → 动作区（修正记录有才出现）；节与节之间只靠留白分隔 */
    '.qce-drawer{display:flex;flex-direction:column;gap:26px;padding:2px 0 8px}',
    '.qce-sec{margin:0}',
    '.qce-sec-hd{display:flex;align-items:center;gap:8px;margin-bottom:14px;' +
      'font-size:13px;font-weight:600;color:var(--color-text-title)}',
    '.qce-sec-hd:before{content:"";flex:0 0 3px;width:3px;height:13px;border-radius:2px;background:var(--primary)}',
    '.qce-sec-n{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;' +
      'padding:0 6px;border-radius:9px;background:#eef2f7;color:#64748b;font-size:11.5px;font-weight:600}',
    '.qce-kv-l{display:block;margin-bottom:3px;font-size:12px;color:#8a94a3}',
    '.qce-kv-v{display:block;font-size:13.5px;line-height:1.65;color:var(--color-text-title);word-break:break-word}',
    '.qce-src{grid-column:1/-1;display:flex;align-items:center;gap:10px;flex-wrap:wrap;' +
      'padding:10px 12px;border-radius:8px;background:#f8fafc}',
    '.qce-src-l{font-size:12px;color:#8a94a3}',
    /* 长文本整宽铺开，行高放宽到 1.95 */
    '.qce-desc{margin:0;padding:14px 16px;border-radius:8px;background:#f8fafc;' +
      'font-size:13.5px;line-height:1.95;color:var(--color-text-body)}',
    '.qce-advice{background:#eff6ff;border:1px solid #dbeafe;color:#1e3a5f}',
    '.qce-act{padding:0}',
    '.qce-act-title{font-size:13px;font-weight:600;color:var(--color-text-title);margin-bottom:10px}',
    '.qce-act-btns{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}',
    '.qce-act .qcc-hint{margin-bottom:4px}',
    '.qce-correction{padding:14px 16px;margin-bottom:10px;border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.qce-correction:last-child{margin-bottom:0}',
    '.qce-cx-head{display:flex;align-items:center;gap:10px;margin-bottom:6px;font-size:12px}',
    '.qce-cx-diff{font-size:13px;line-height:1.85;margin:2px 0 2px}',
    /* 修正前 / 修正后各一行，标签定宽对齐，值换行不截断 */
    '.qce-cx-line{display:flex;gap:10px;align-items:flex-start}',
    '.qce-cx-k{flex:0 0 46px;color:#64748b;font-size:12.5px;line-height:1.9}',
    '.qce-cx-v{flex:1;min-width:0;word-break:break-word;line-height:1.9}',
    '.qce-cx-v.is-same{color:#64748b}',
    '.qce-cx-v.is-new{color:#1f7a45;font-weight:600;' +
      'text-decoration:underline;text-decoration-color:#bfe0cb;text-underline-offset:3px}',
    '.qce-cx-meta{font-size:12px;color:var(--color-text-muted);margin-top:6px}',

    /* ---- 处理记录（偏差事件弹窗下方，字段同修正日志） ---- */
    '.qce-hlog .table-wrap{border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.qce-hlog-table{width:100%;min-width:1000px;table-layout:fixed;margin:0;font-size:13px}',
    '.qce-hlog-table th{height:38px;background:#f8fafc;color:#5b6673;font-weight:600;font-size:12.5px;padding:0 12px;text-align:left}',
    '.qce-hlog-table td{height:auto;padding:10px 12px;vertical-align:top;line-height:1.6;white-space:normal;word-break:break-word;color:var(--color-text-body);border-bottom:1px solid var(--border)}',
    '.qce-hlog-table tbody tr:last-child td{border-bottom:0}',
    '.qce-hlog-eid{font-weight:600;color:#1e3a5f;white-space:nowrap}',
    '.qce-hlog-pid,.qce-hlog-nowrap{white-space:nowrap}',
    '.qce-hlog-table del.qcc-diff-old{color:#b42335;text-decoration:line-through;text-decoration-color:#e08e99}',
    '.qce-hlog-table ins.qcc-diff-new{color:#2e7d32;font-weight:600;text-decoration:none}',
    '.qce-hlog-reject{font-size:12px;line-height:1.6;color:#842029;background:#fde7ea;border-radius:4px;padding:3px 7px;margin-top:6px}',
    '.qce-hlog-note{font-size:12px;line-height:1.6;color:#94a3b8;margin-top:2px}',
    '.qce-hlog-empty{padding:14px 16px;border-radius:8px;background:#f8fafc;color:var(--color-text-muted);font-size:12.5px;line-height:1.7}',

    /* ---- 指派面板 ---- */
    '.qce-esc-mark{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}',
    '.qce-esc-state{font-size:12px;font-weight:600;padding:1px 8px;border-radius:9px}',
    '.qce-esc-state.is-on{background:#fff4e5;color:#8a6100}',
    '.qce-esc-state.is-off{background:#f1f5f9;color:#64748b}',
    '.qce-esc-grid{margin-bottom:12px}',
    '.qce-esc-check{padding:0;border:0;background:transparent;border-radius:0}',
    '.qce-esc-check i{line-height:1.6}',
    '.qce-pick-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;margin-top:12px}',
    '@media(max-width:640px){.qce-pick-grid{grid-template-columns:1fr}}',
    '.qce-pick-region{grid-column:1/-1}',
    '.qce-pick-grid .form-group label{font-size:12px;color:#667085;font-weight:600}',
    '.qce-pick-grid select{width:100%;min-width:0;height:36px;padding:0 10px;border:1px solid #d1d8e0;' +
      'border-radius:5px;background:#fff;color:#1f2937;font-size:13px}',
    '.qce-pick-cross{margin-top:8px;color:#8a6100}',

    /* ---- 修正表单 ---- */
    '.qce-fix-panel{padding:0}',
    /* 修正表单改成单列：只剩「修正后数据 / 原因」两项，两列会留出半边空白 */
    '.qce-fix-panel .qcc-form-grid{grid-template-columns:1fr}',
    '.qce-mode-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 14px;padding-top:6px}',
    '@media(max-width:900px){.qce-mode-grid{grid-template-columns:1fr}}',
    '.qce-mode-row{display:flex;align-items:center;gap:8px}',
    '.qce-mode-name{flex:0 0 44px;font-size:13px;color:#334155}',
    '.qce-mode-row select{flex:1;height:32px;border:1px solid #d1d8e0;border-radius:4px;background:#fff;font-size:13px;padding:0 8px}',

    /* ---- 登记弹窗 / 设置弹窗 ---- */
    '.qce-new-hint{margin-bottom:14px}',
    /* 设置弹窗：三个时限横排一行，别各占一整行把弹窗撑得老高 */
    '.qce-sla-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 14px;margin-top:10px}',
    '@media(max-width:640px){.qce-sla-grid{grid-template-columns:1fr}}',
    '.qce-sla-grid .qcc-hint{margin-top:2px}',
    '.qce-cfg-sec{padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid var(--border)}',
    '.qce-cfg-sec:last-child{border-bottom:0;margin-bottom:0;padding-bottom:0}',
    '.qce-cfg-hd{font-size:13px;font-weight:600;color:#1f2937;margin-bottom:6px}',
    '.qce-check-list{display:flex;flex-direction:column;gap:10px;margin-top:10px}',
    '.qcc-check{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--border);' +
      'border-radius:6px;background:#fff;cursor:pointer}',
    '.qcc-check input{margin-top:3px;flex:0 0 auto}',
    '.qcc-check span{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '.qcc-check b{font-size:13px;font-weight:600;color:var(--color-text-title)}',
    '.qcc-check i{font-style:normal;font-size:12px;color:#64748b}',

    /* ---- 质控预警报告 ---- */
    '.qewr-doc{color:#1f2937;font-size:13px;line-height:1.6}',
    '.qewr-title{font-size:20px;font-weight:700;text-align:center;color:#1e293b;margin:4px 0 6px}',
    '.qewr-sub{text-align:center;color:#64748b;font-size:12px;margin-bottom:14px}',
    '.qewr-sum{display:flex;flex-wrap:wrap;gap:8px 18px;padding:12px 14px;margin-bottom:14px;' +
      'background:#f7faff;border:1px solid #dbe6f5;border-radius:6px;font-size:13px;color:#475569}',
    '.qewr-sum b{color:#1e293b;font-size:15px;margin-left:3px}',
    '.lv-sev{color:#dc2626!important;font-weight:600}',
    '.lv-warn{color:#d97706!important;font-weight:600}',
    '.lv-info{color:#2563eb!important;font-weight:600}',
    '.qewr-table{width:100%;border-collapse:collapse;font-size:12.5px;table-layout:auto}',
    '.qewr-table th,.qewr-table td{border:1px solid #d7dee8;padding:6px 8px;text-align:left;' +
      'vertical-align:top;word-break:break-word}',
    '.qewr-table th{background:#f1f5f9;font-weight:600;color:#334155;white-space:nowrap}',
    '.qewr-foot{margin-top:12px;color:#94a3b8;font-size:12px;line-height:1.6}',
    /* 打印：只留报告体，隐藏导航/页头/弹窗按钮 */
    '@media print{@page{size:A4;margin:14mm}' +
      '.topbar,.sidebar,.breadcrumb,.qcc-head,.qcc-filter,.qcc-tabs,.qcc-head-actions,' +
      '.qcc-modal-head,.qcc-modal-foot,.qewr-print-css{display:none!important}' +
      '.qcc-page{display:none!important}' +
      '.qcc-mask{position:static!important;display:block!important;background:#fff!important;padding:0!important}' +
      '.qcc-modal{width:100%!important;max-width:none!important;max-height:none!important;' +
      'box-shadow:none!important;border-radius:0!important}' +
      '.qcc-modal-body{overflow:visible!important;padding:0!important}' +
      '.qewr-table thead{display:table-header-group}' +
      '.qewr-table tr{break-inside:avoid}' +
      '.main-content{position:static;padding:0;overflow:visible}' +
      'body{background:#fff}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qce-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  if (typeof console !== 'undefined') console.log('[qc-center-events] loaded');
})();

