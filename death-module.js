/**
 * 死亡信息（随访结局管理二级菜单）— 共用随访主表：
 *   死亡信息列表 = 死亡结局列表 + 外部死因匹配（同一页切换）
 *   死因登记 = 外部死因录入/上传通道
 */
(function () {
  'use strict';

  // ---------- 状态 ----------
  window.deathRegFilters = window.deathRegFilters || {
    validation: '全部', exist: '全部', dateType: '死亡日期', keyword: '', view: 'list'
  };
  window.deathInfoState = window.deathInfoState || {
    checkStatus: '', source: '', causeLinked: '', keyword: '', reportCardId: '', view: 'list'
  };
  window.deathCauseState = window.deathCauseState || {
    validation: '', sourceType: '', matchStatus: '', keyword: ''
  };
  window.deathVoidList = window.deathVoidList || []; // 已废弃，保留兼容

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function badge(text, type) {
    return '<span class="badge badge-' + type + '">' + esc(text) + '</span>';
  }
  function valBadge(v) {
    if (v === '通过' || v === '校验通过') return badge('通过', 'success');
    if (v === '错误' || v === '校验错误') return badge('错误', 'danger');
    if (v === '警告') return badge('警告', 'warning');
    if (v === '已处理') return badge('已处理', 'muted');
    return badge(v || '未校验', 'warning');
  }
  function matchBadge(s) {
    return s === '已匹配' ? badge('已匹配', 'success') : badge(s || '未匹配', 'warning');
  }
  function checkBadge(s) {
    if (s === '校验通过') return badge(s, 'success');
    if (s === '校验错误') return badge(s, 'danger');
    return badge(s || '未校验', 'warning');
  }
  function contactBadge(s) {
    if (s === '死亡') return badge(s, 'danger');
    return badge(s || '-', 'muted');
  }
  function surMonths(diag, end) {
    if (!diag || !end || end === '-') return '-';
    var m = Math.round((new Date(end) - new Date(diag)) / (30 * 24 * 3600 * 1000));
    return m < 0 ? '-' : m + '月';
  }
  function opt(list, cur, allLabel) {
    return [''].concat(list).map(function (v) {
      return '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' +
        (v || allLabel) + '</option>';
    }).join('');
  }

  // ==================== 肿瘤相关死亡判定（共用常量/工具；见「肿瘤相关死亡判定-产品方案」T1-T12）====================
  // 判定结果挂在死亡主记录上（沿用 causeCat/auditStatus 同层字段），不新建对象/表。
  var JUDGE_RESULTS = ['是', '否', '待定'];
  var JUDGE_METHODS = ['自动判定', '人工标记'];
  // 生效规则版本：引用编码字典 kind='judgeRule'（T12），列表筛选 T2 取启用版本
  function judgeRuleVersions() {
    var out = [];
    (DB_CT_DICT || []).forEach(function (d) {
      if (d.kind !== 'judgeRule') return;
      var m = window.deathCodeDictMeta && window.deathCodeDictMeta['judgeRule:' + d.code];
      if (m && m.enabled === false) return;
      out.push(d.code);
    });
    return out;
  }
  function judgeDictName(code, kind) {
    var d = (DB_CT_DICT || []).filter(function (x) { return x.kind === kind && x.code === code; })[0];
    return d ? d.name : (code || '—');
  }
  function judgeBadge(v) {
    if (v === '是') return badge('是', 'success');
    if (v === '否') return badge('否', 'muted');
    if (v === '待定') return badge('待定', 'warning');
    return badge(v || '未判定', 'warning');
  }
  function judgeMethodBadge(v) {
    if (v === '人工标记') return '<span style="display:inline-block;padding:2px 9px;border-radius:10px;font-size:12px;font-weight:600;color:#1d4ed8;background:#e0ecff;border:1px solid #b6cdfb">人工标记</span>';
    return '<span style="display:inline-block;padding:2px 9px;border-radius:10px;font-size:12px;font-weight:600;color:#334155;background:#f1f5f9;border:1px solid #dbe3ec">自动判定</span>';
  }
  function linkBadge(v) {
    return v === '待关联' ? badge('待关联', 'warning') : badge('已关联', 'success');
  }
  // 年龄组分桶（T5 维度）：按死亡时年龄，与列表「年龄」口径一致取现算
  function ageGroupOf(row) {
    var a = ageOf(row.birth);
    if (a === '-' || isNaN(a)) return '未知';
    if (a < 45) return '0-44岁';
    if (a < 60) return '45-59岁';
    if (a < 70) return '60-69岁';
    return '70岁以上';
  }
  /* 判定种子：依据根本死因类别产出（方案§7 假设2/3，原型演示口径）
     肿瘤→是；死因不详/待修改→待定；其余→否。方式默认自动，稳定伪随机标记部分为人工。 */
  function dccJudgeSeed(r) {
    if (r.judgement) return;
    var key = r.reportCardId || r.id;
    var rec = window.deathCauseCodeStore && window.deathCauseCodeStore[key];
    var cat = r.causeCat || (rec && rec.rootCat) || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
    var h = 0; String(key || '').split('').forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) % 99991; });
    var judgement = (cat === '肿瘤') ? '是'
      : (cat === '死因不详' || (r.auditStatus || '') === '待修改') ? '待定' : '否';
    var method = (h % 5 === 0) ? '人工标记' : '自动判定';
    var ruleVer = (h % 4 === 0) ? 'JR-2025.2' : 'JR-2026.1';
    var basis = judgement === '是' ? 'JC01' : (judgement === '待定' ? 'JC02' : 'JC03');
    var linkState = (!r.reportCardId || h % 9 === 0) ? '待关联' : '已关联';
    r.judgement = judgement; r.judgeMethod = method; r.judgeRuleVer = ruleVer;
    r.judgeBasis = basis; r.judgeLinkState = linkState;
    if (rec) {
      rec.judgement = judgement; rec.judgeMethod = method; rec.judgeRuleVer = ruleVer;
      rec.judgeBasis = basis; rec.judgeLinkState = linkState;
    }
  }
  // 判定筛选（列表/统计/导出/趋势共用，口径一致）
  function judgePass(r, st) {
    if (st.judgement && (r.judgement || '') !== st.judgement) return false;
    if (st.judgeMethod && (r.judgeMethod || '') !== st.judgeMethod) return false;
    if (st.judgeRuleVer && (r.judgeRuleVer || '') !== st.judgeRuleVer) return false;
    if (st.judgeLink && (r.judgeLinkState || '') !== st.judgeLink) return false;
    return true;
  }
  // 预设视图标签（T4 列出肿瘤相关 + 待办=待定；非独立页，仅快捷筛选，点入即写入筛选并联动列/统计/导出）
  function dccJudgeViewChips(st) {
    var all = deathLiveRows().filter(function (r) { dccJudgeSeed(r); return true; });
    var pos = all.filter(function (r) { return r.judgement === '是'; }).length;
    var pend = all.filter(function (r) { return r.judgement === '待定'; }).length;
    function chip(label, n, on, onclick) {
      return '<button class="btn ' + (on ? 'btn-primary' : 'btn-ghost') + ' btn-sm" style="margin-right:8px" ' +
        'onclick="' + onclick + '">' + label + ' <b>' + n + '</b></button>';
    }
    var onAll = !st.judgement;
    var onPos = st.judgement === '是';
    var onPend = st.judgement === '待定';
    return '<div style="margin-bottom:10px;display:flex;align-items:center;gap:0;flex-wrap:wrap">' +
      '<span style="font-size:13px;color:#64748b;margin-right:10px">判定视图</span>' +
      chip('全部', all.length, onAll, "deathInfoState.judgement='';renderPage('death-info')") +
      chip('肿瘤相关（判定=是）', pos, onPos, "deathInfoState.judgement='是';deathInfoState.judgeLink='';renderPage('death-info')") +
      chip('待办（待定）', pend, onPend, "deathInfoState.judgement='待定';renderPage('death-info')") +
      '</div>';
  }
  function bizHint(html) {
    return '<div class="fu-biz-hint" style="background:#f8fafc;border:1px solid #e8eef4;border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:13px;color:#475569;line-height:1.55">' + html + '</div>';
  }
  function ageOf(birth) {
    if (!birth) return '-';
    return Math.floor((new Date() - new Date(birth)) / (365.25 * 24 * 3600 * 1000));
  }
  function region() {
    return typeof renderRegionCascader === 'function' ? renderRegionCascader() : '<input>';
  }
  function dateRange(id, s, e) {
    return typeof renderDateRangePicker === 'function'
      ? renderDateRangePicker(id, s || '', e || '')
      : '<input type="date">';
  }
  function pager(n) {
    return '<div class="void-pagination"><div class="void-pagination-info">共' + n +
      '条记录，第1/1页</div><div class="void-pagination-controls"><button onclick="toast(\'已是第一页\')">‹</button>' +
      '<input type="text" value="1" readonly><button onclick="toast(\'已是最后一页\')">›</button></div></div>';
  }

  // ---------- 共用：随访死亡子集 ----------
  function followStore() {
    if (typeof window.ensureFollowupStore === 'function') return window.ensureFollowupStore();
    return window.followupData || [];
  }
  function deathLiveRows() {
    return followStore().filter(function (r) {
      return r.status === '死亡' && !r.voided;
    });
  }
  function findDeath(id) {
    return followStore().find(function (r) { return r.id === id || r.reportCardId === id; });
  }
  function syncArchive() {
    if (typeof window.syncFollowupToCardArchive === 'function') window.syncFollowupToCardArchive();
  }

  // ---------- 死因登记临时队列（≈ hisRecords） ----------
  function seedRegQueue() {
    if (window.deathRegRecords && window.deathRegRecords.length) return;
    window.deathRegRecords = [
      {
        id: 9001, checked: false, validation: '错误', exist: '存在', uploadType: '死因上传',
        name: '赵伟', idNo: '360102196509051234', sex: '男', birth: '1965-09-05',
        lastContact: '2026-06-12', deathDate: '2026-06-12', cause: '肿瘤', causeIcd: '', place: '医院',
        region: '南昌市东湖区', unit: '东湖区疾控', doctor: '外部',
        uploadTime: '2026-07-20 09:18', fileName: 'Death_20260720.xlsx', rowNo: 8,
        error: '死因ICD10 为空'
      },
      {
        id: 9002, checked: false, validation: '通过', exist: '存在', uploadType: '死因上传',
        name: '王建国', idNo: '360103195907211234', sex: '男', birth: '1959-07-21',
        lastContact: '2026-06-28', deathDate: '2026-06-28', cause: '肿瘤', causeIcd: 'C34.9', place: '医院',
        region: '南昌市东湖区', unit: '东湖区疾控', doctor: '外部',
        uploadTime: '2026-07-20 09:18', fileName: 'Death_20260720.xlsx', rowNo: 9, error: ''
      },
      {
        id: 9003, checked: false, validation: '通过', exist: '不存在', uploadType: '死因上传',
        name: '无名氏甲', idNo: '410888199001011234', sex: '男', birth: '1990-01-01',
        lastContact: '2026-05-20', deathDate: '2026-05-20', cause: '其他疾病', causeIcd: 'I21.9', place: '医院',
        region: '赣州市章贡区', unit: '章贡区疾控', doctor: '外部',
        uploadTime: '2026-07-20 09:18', fileName: 'Death_20260720.xlsx', rowNo: 10, error: ''
      },
      {
        id: 9004, checked: false, validation: '警告', exist: '存在', uploadType: '死因上传',
        name: '李娜', idNo: '360103197808152345', sex: '女', birth: '1978-08-15',
        lastContact: '2026-07-18', deathDate: '2026-07-18', cause: '肿瘤', causeIcd: 'C50.9', place: '疗养院',
        region: '南昌市西湖区', unit: '西湖区疾控', doctor: '外部',
        uploadTime: '2026-07-21 11:02', fileName: 'Death_20260721.xlsx', rowNo: 3,
        error: '死亡日期晚于上传日超过 7 天'
      }
    ];
  }

  // ---------- 死因管理池（≈ sourceDataRecords） ----------
  function seedCausePool() {
    if (window.deathCausePool && window.deathCausePool.length) return window.deathCausePool;
    window.deathCausePool = [
      {
        mid: 'DC-001', name: '刘洋', idNo: '360111198806074567', sex: '男', birth: '1988-06-07',
        region: '南昌市青云谱区', deathDate: '2026-06-28', cause: '肿瘤', causeIcd: 'C22.0', place: '医院',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '已匹配', validation: '通过',
        linkedCardId: 'JX-2026-000125', importTime: '2026-07-02 09:20', unit: '青云谱区疾控',
        doctor: '吴医生', sourceType: '死因上传', fileName: 'Death_0702.xlsx', rowNo: 12, voided: false
      },
      {
        mid: 'DC-002', name: '王建国', idNo: '360103195907211234', sex: '男', birth: '1959-07-21',
        region: '南昌市东湖区', deathDate: '2026-06-28', cause: '肿瘤', causeIcd: 'C34.9', place: '医院',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配', validation: '通过',
        linkedCardId: '', importTime: '2026-07-10 14:05', unit: '东湖区疾控',
        doctor: '外部', sourceType: '死因上传', fileName: 'Death_0710.xlsx', rowNo: 5, voided: false
      },
      {
        mid: 'DC-003', name: '张伟', idNo: '360102196503121234', sex: '男', birth: '1965-03-12',
        region: '南昌市东湖区', deathDate: '2026-07-08', cause: '肿瘤', causeIcd: 'C34.9', place: '家中',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配', validation: '通过',
        linkedCardId: '', importTime: '2026-07-12 11:30', unit: '东湖区疾控',
        doctor: '外部', sourceType: '死因上传', fileName: 'Death_0712.xlsx', rowNo: 2, voided: false
      },
      {
        mid: 'DC-004', name: '无名氏甲', idNo: '410888199001011234', sex: '男', birth: '1990-01-01',
        region: '赣州市章贡区', deathDate: '2026-05-20', cause: '其他疾病', causeIcd: 'I21.9', place: '医院',
        diseaseType: '其它疾病', existStatus: '不存在', matchStatus: '未匹配', validation: '通过',
        linkedCardId: '', importTime: '2026-07-15 16:40', unit: '章贡区疾控',
        doctor: '外部', sourceType: '接口', fileName: 'CDC_Death.csv', rowNo: 88, voided: false
      },
      {
        mid: 'DC-005', name: '李娜', idNo: '360103197808152345', sex: '女', birth: '1978-08-15',
        region: '南昌市西湖区', deathDate: '2026-07-18', cause: '肿瘤', causeIcd: 'C50.9', place: '疗养院',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配', validation: '警告',
        linkedCardId: '', importTime: '2026-07-20 08:55', unit: '西湖区疾控',
        doctor: '外部', sourceType: '批量导入', fileName: 'Death_0720.xlsx', rowNo: 1, voided: false
      }
    ];
    return window.deathCausePool;
  }

  function liveCausePool() {
    return seedCausePool().filter(function (r) { return !r.voided; });
  }

  // ==================== 1. 死因登记（≈ 报告卡登记） ====================
  function visibleReg() {
    seedRegQueue();
    var f = window.deathRegFilters;
    return window.deathRegRecords.filter(function (r) {
      if (r.validation === '已处理') return false;
      if (f.validation !== '全部' && r.validation !== f.validation) return false;
      if (f.keyword) {
        var kw = f.keyword;
        if ([r.name, r.idNo, r.causeIcd, String(r.id)].join(' ').indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function renderRegTable(rows) {
    var body = rows.map(function (r) {
      return '<tr>' +
        '<td><input type="checkbox" ' + (r.checked ? 'checked' : '') +
        ' onchange="deathRegToggle(' + r.id + ',this.checked)"></td>' +
        '<td class="code">' + valBadge(r.validation) + '</td>' +
        '<td class="code">' + badge(r.exist === '存在' ? '已存在' : '不存在', r.exist === '存在' ? 'success' : 'muted') + '</td>' +
        '<td class="txt">' + esc(r.name) + '</td><td class="txt">' + esc(r.idNo) + '</td><td class="code">' + esc(r.sex) + '</td>' +
        '<td class="code">' + esc(r.birth) + '</td><td class="code">' + esc(r.lastContact || r.deathDate || '-') + '</td><td class="code">' + esc(r.deathDate) + '</td>' +
        '<td class="txt">' + esc(r.cause) + '</td><td class="txt">' + esc(r.causeIcd || '-') + '</td><td class="txt">' + esc(r.place) + '</td>' +
        '<td class="txt">' + esc(r.unit) + '</td><td class="code">' + esc(r.uploadTime) + '</td>' +
        '<td class="txt" style="max-width:180px;color:#b91c1c;font-size:12px">' + esc(r.error || '-') + '</td>' +
        '<td class="sticky-col"><button class="btn btn-ghost btn-xs" onclick="deathRegEditRow(' + r.id + ')">编辑</button> ' +
        '<button class="btn btn-danger btn-xs" onclick="deathRegDeleteOne(' + r.id + ')">删除</button></td></tr>';
    }).join('') || '<tr><td colspan="16" style="text-align:center;padding:36px;color:#98a2b3">暂无临时数据，请从死亡信息列表点击「批量登记」上传　' +
      '<button class="btn btn-primary btn-xs" onclick="deathRegOpenImport()">选择文件</button></td></tr>';

    return '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px">' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1680px"><thead><tr>' +
      '<th style="width:36px"><input type="checkbox" onchange="deathRegToggleAll(this.checked)"></th>' +
      '<th class="code">存在状态</th><th class="txt">姓名</th><th class="txt">身份证号</th><th class="code">性别</th><th class="code">出生日期</th>' +
      '<th class="code">最后接触日期</th><th class="code">死亡日期</th><th class="code" style="min-width:86px">审核状态</th><th class="txt">根本死因</th><th class="txt">死因ICD</th><th class="txt">死亡地点</th><th class="txt">报告单位</th><th class="code">上传时间</th><th class="txt">错误说明</th>' +
      '<th class="sticky-col" style="width:140px">操作</th></tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  /** 死亡信息列表入口：进临时表整页并自动拉起选文件弹窗（两表：临时表 ≠ 死亡列表主表） */
  window.deathOpenBatchRegister = function () {
    window.__deathBiPending = true;
    navigateTo('death-register');
    if (typeof setActiveMenu === 'function') setActiveMenu('death-info');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('death-info', '批量登记');
    setTimeout(function () {
      if (typeof deathRegOpenImport === 'function') deathRegOpenImport();
    }, 60);
  };

  function stayOnDeathRegPage() {
    renderPage('death-register');
    if (typeof setActiveMenu === 'function') setActiveMenu('death-info');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('death-info', '批量登记');
  }

  window.renderDeathRegister = function () {
    seedRegQueue();
    var rows = visibleReg();
    var checked = window.deathRegRecords.filter(function (r) { return r.checked && r.validation !== '已处理'; }).length;
    var f = window.deathRegFilters;
    var batch = checked > 0
      ? '<div class="void-batch-bar"><div class="void-batch-info">已选择 <strong>' + checked +
        '</strong> 条临时数据（仅校验「通过」可入库到死因匹配池；入库≠进入死亡信息列表）</div><div class="void-batch-actions">' +
        '<button class="btn btn-outline btn-sm" onclick="toast(\'导出 Excel 中...\')">导出 Excel</button>' +
        '<button class="btn btn-primary btn-sm" onclick="deathRegBatchUpload()">批量入库</button>' +
        '<button class="btn btn-danger btn-sm" onclick="deathRegBatchDelete()">批量删除</button></div></div>'
      : '';

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="navigateTo(\'death-info\');setActiveMenu(\'death-info\');updateBreadcrumb(\'death-info\')">← 返回死亡信息列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>' + region() + '</div>' +
      '<div class="form-group"><label>校验状态</label><select id="deathValFilter" onchange="deathRegQuery()">' +
       ['全部', '通过', '警告', '错误'].map(function (x) {
         return '<option' + (f.validation === x ? ' selected' : '') + '>' + x + '</option>';
       }).join('') + '</select></div>' +
      '<div class="form-group"><label>日期类型</label><select id="deathDateType"><option>死亡日期</option><option>上传日期</option></select></div>' +
      '<div class="form-group date-group"><label>日期</label>' + dateRange('dr_death_reg', '', '') + '</div>' +
      '<div class="form-group search-group"><label>检索内容</label>' +
      '<input id="deathRegKeyword" placeholder="姓名 / 身份证号" value="' + esc(f.keyword) +
      '" onkeydown="if(event.key===\'Enter\')deathRegQuery()"></div>' +
      '<div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="deathRegReset()">重置</button></div>' +
      '</div>' + batch + renderRegTable(rows) + pager(rows.length) +
      '</div></div>';
  };

  window.deathRegQuery = function () {
    var f = window.deathRegFilters;
    f.validation = (document.getElementById('deathValFilter') || {}).value || '全部';
    f.keyword = ((document.getElementById('deathRegKeyword') || {}).value || '').trim();
    stayOnDeathRegPage();
  };
  window.deathRegReset = function () {
    window.deathRegFilters = { validation: '全部', exist: '全部', dateType: '死亡日期', keyword: '', view: 'list' };
    (window.deathRegRecords || []).forEach(function (r) { r.checked = false; });
    stayOnDeathRegPage();
    toast('筛选条件已重置');
  };
  window.deathRegToggle = function (id, checked) {
    var row = (window.deathRegRecords || []).find(function (r) { return r.id === id; });
    if (row) row.checked = checked;
  };
  window.deathRegToggleAll = function (checked) {
    visibleReg().forEach(function (r) { r.checked = checked; });
    stayOnDeathRegPage();
  };
  window.deathRegDeleteOne = function (id) {
    var row = (window.deathRegRecords || []).find(function (r) { return r.id === id; });
    if (row) { row.validation = '已处理'; row.checked = false; }
    stayOnDeathRegPage();
    toast('临时数据已删除');
  };

  /** 临时表行编辑：进入与随访「添加」相同的随访报告信息整页 */
  window.deathRegEditRow = function (id) {
    var row = (window.deathRegRecords || []).find(function (r) { return r.id === id; });
    if (!row) { toast('未找到该行', 'error'); return; }
    window.followupEntryContext = {
      mode: 'deathRegEdit',
      batchTempId: row.id,
      backPage: 'death-register',
      prefill: {
        name: row.name,
        idNo: row.idNo,
        sex: row.sex,
        birth: row.birth,
        lastContact: row.lastContact,
        status: '死亡',
        place: row.place,
        cause: row.cause,
        causeIcd: row.causeIcd,
        deathDate: row.deathDate,
        doctor: row.doctor
      }
    };
    navigateTo('death-entry');
    if (typeof setActiveMenu === 'function') setActiveMenu('death-info');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('death-info', '编辑死因临时行');
  };

  window.deathRegBatchDelete = function () {
    var sel = (window.deathRegRecords || []).filter(function (r) { return r.checked; });
    if (!sel.length) { toast('请先选择要删除的记录', 'error'); return; }
    showConfirm('批量删除', '确定删除选中的 ' + sel.length + ' 条临时数据？', function () {
      sel.forEach(function (r) { r.validation = '已处理'; r.checked = false; });
      stayOnDeathRegPage();
      toast('已删除 ' + sel.length + ' 条');
    });
  };
  window.deathRegBatchUpload = function () {
    var checked = (window.deathRegRecords || []).filter(function (r) { return r.checked; });
    if (!checked.length) { toast('请先选择要入库的记录', 'error'); return; }
    var passed = checked.filter(function (r) { return r.validation === '通过'; });
    if (!passed.length) { toast('选中的记录均未通过校验，无法入库', 'error'); return; }
    seedCausePool();
    passed.forEach(function (r, i) {
      window.deathCausePool.push({
        mid: 'DC-N' + String(Date.now()).slice(-5) + i,
        name: r.name, idNo: r.idNo, sex: r.sex, birth: r.birth, region: r.region,
        deathDate: r.deathDate, lastContact: r.lastContact || r.deathDate,
        cause: r.cause, causeIcd: r.causeIcd, place: r.place,
        diseaseType: r.cause === '肿瘤' ? '肿瘤' : '其它疾病',
        existStatus: r.exist, matchStatus: '未匹配', validation: r.validation,
        linkedCardId: '', importTime: r.uploadTime, unit: r.unit, doctor: r.doctor,
        sourceType: r.uploadType || '死因上传', fileName: r.fileName, rowNo: r.rowNo, voided: false
      });
      r.validation = '已处理';
      r.checked = false;
    });
    toast('入库成功 ' + passed.length + ' 条，请在死亡信息列表中匹配回写');
    setTimeout(function () { openDeathCauseView(); }, 500);
  };
  /** 单条「添加」已从工具栏移除；若仍调用则进入同款随访报告信息页 */
  window.deathRegAddOne = function () {
    window.followupEntryContext = {
      mode: 'deathReg',
      backPage: 'death-register',
      prefill: { status: '死亡' }
    };
    navigateTo('death-entry');
    if (typeof setActiveMenu === 'function') setActiveMenu('death-info');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('death-info', '死因信息录入');
  };

  window.renderDeathEntryForm = function () {
    var ctx = window.followupEntryContext || { mode: 'deathReg', backPage: 'death-register', prefill: {} };
    var mode = ctx.mode || 'deathReg';
    var pre = ctx.prefill || {};
    var isFu = mode === 'followup' || mode === 'fuBatchEdit';
    var isDeathEdit = mode === 'deathRegEdit';
    var tip = mode === 'fuBatchEdit'
      ? '<li>本页与报告卡登记第三步「随访报告信息」字段一致；保存后写回批量上传临时行并重新校验。</li><li>带红色 <span class="required">*</span> 为必填；状态=死亡时死亡相关字段条件必填。</li>'
      : (isDeathEdit
        ? '<li>本页与报告卡登记第三步「随访报告信息」字段一致；保存后写回死因临时表该行并重新校验。</li><li>带红色 <span class="required">*</span> 为必填。</li>'
        : (isFu
          ? '<li>本页与报告卡登记第三步「随访报告信息」字段一致；保存后追加接触事件并刷新档案当前状态。</li><li>带红色 <span class="required">*</span> 为必填；状态=死亡时死亡相关字段条件必填。</li>'
          : '<li>本页与报告卡登记第三步「随访报告信息」字段一致；提交后进入死因入站临时队列。</li><li>带红色 <span class="required">*</span> 为必填；校验通过后方可批量入库。</li>'));
    var summary = isFu
      ? '<div style="margin-bottom:14px;padding:10px 12px;background:#f8fafc;border:1px solid #e8eef4;border-radius:6px;font-size:13px;color:#475569">' +
        '患者：<strong>' + esc(pre.name || '-') + '</strong>' +
        (ctx.followupId ? ' · ' + esc(ctx.followupId) : '') +
        (pre.idNo ? ' · ' + esc(pre.idNo) : '') +
        (mode === 'fuBatchEdit' ? '　<span style="color:#667085">（批量上传行编辑）</span>' : '') +
        '</div>'
      : '<div class="form-grid" style="margin-bottom:8px">' +
        '<div class="form-group"><label>姓名 <span class="required">*</span></label><input id="deName" placeholder="请输入姓名" value="' + esc(pre.name || '') + '"></div>' +
        '<div class="form-group"><label>身份证号 <span class="required">*</span></label><input id="deIdNo" placeholder="18位身份证号" value="' + esc(pre.idNo || '') + '"></div>' +
        '<div class="form-group"><label>性别</label><select id="deSex"><option value="">请选择</option><option' + (pre.sex === '男' ? ' selected' : '') + '>男</option><option' + (pre.sex === '女' ? ' selected' : '') + '>女</option></select></div>' +
        '<div class="form-group"><label>出生日期</label><input type="date" id="deBirth" value="' + esc((pre.birth && pre.birth !== '-') ? pre.birth : '') + '"></div>' +
        '</div>';
    var formBody = typeof renderFollowupReportSection === 'function'
      ? renderFollowupReportSection({ prefix: 'fuRpt', values: pre, activeSection: true, requireFollowupDate: isFu })
      : '<div class="entry-section-title">随访报告信息</div>';
    var submitLabel = mode === 'fuBatchEdit' || isDeathEdit ? '保存'
      : (mode === 'followup' ? '保存随访记录' : '提交到登记队列');
    var backLabel = mode === 'fuBatchEdit' ? '返回批量上传'
      : (isDeathEdit || mode === 'deathReg' ? '返回死因临时表' : '返回列表');
    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="followupEntryGoBack()">← ' + backLabel + '</button>' +
      '</div></div>' +
      '<div class="entry-alert"><div class="entry-alert-title">⚠ 提示！</div><ol>' + tip + '</ol></div>' +
      '<div class="panel entry-form-panel"><div class="panel-body">' +
      '<div class="entry-step-tabs" id="followupEntryTabs"><div class="step-tabs-inner">' +
      '<button type="button" class="step-btn done" disabled title="请在报告卡登记中填写"><span class="step-index">1</span><span>发病人口信息</span></button>' +
      '<button type="button" class="step-btn done" disabled title="请在报告卡登记中填写"><span class="step-index">2</span><span>肿瘤报告信息</span></button>' +
      '<button type="button" class="step-btn active"><span class="step-index">3</span><span>随访报告信息</span></button>' +
      '</div></div>' +
      summary + (isFu && window.followupContactLine ? window.followupContactLine(pre.name, pre.idNo, ctx.followupId) : '') + formBody +
      '<div class="form-actions">' +
      '<button class="btn btn-primary" onclick="deathEntrySubmit()">' + submitLabel + '</button>' +
      '<button class="btn btn-ghost" onclick="deathEntryReset()">重置</button>' +
      '</div>' +
      '</div></div>' +
      '<script>if(typeof toggleFollowupFormFields==="function")setTimeout(toggleFollowupFormFields,50);<\/script>';
  };

  window.followupEntryGoBack = function () {
    var ctx = window.followupEntryContext || {};
    var back = ctx.backPage || 'followup';
    if (back === 'followup-upload') {
      navigateTo('followup-upload');
      if (typeof setActiveMenu === 'function') setActiveMenu('followup');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
      return;
    }
    if (back === 'death-register') {
      navigateTo('death-register');
      if (typeof setActiveMenu === 'function') setActiveMenu('death-info');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('death-info', '批量登记');
      return;
    }
    navigateTo(back);
    if (typeof setActiveMenu === 'function') setActiveMenu(back === 'death-info' ? 'death-info' : (back === 'followup-tasks' ? 'followup-tasks' : 'followup'));
    if (back === 'followup-tasks' && typeof updateBreadcrumb === 'function') updateBreadcrumb('followup-tasks');
  };

  window.deathEntryReset = function () {
    var ctx = window.followupEntryContext || {};
    if (ctx.mode === 'deathReg' || ctx.mode === 'deathRegEdit') {
      ['deName', 'deIdNo', 'deBirth'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
      });
      var sex = document.getElementById('deSex');
      if (sex) sex.selectedIndex = 0;
    }
    ['fuRptLastContact', 'fuRptCauseIcd', 'fuRptDeathDate', 'fuRptDoctor'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    ['fuRptStatus', 'fuRptPlace', 'fuRptCause'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.selectedIndex = 0;
    });
    toast('表单已重置');
  };

  window.deathEntrySubmit = function () {
    var ctx = window.followupEntryContext || { mode: 'deathReg' };
    var data = typeof validateFollowupReportForm === 'function' ? validateFollowupReportForm('fuRpt') : null;
    if (!data) return;

    if (ctx.mode === 'fuBatchEdit') {
      if (!ctx.batchTempId || typeof followupBatchSaveEdit !== 'function') {
        toast('未找到批量上传行', 'error');
        return;
      }
      followupBatchSaveEdit(ctx.batchTempId, data);
      return;
    }

    if (ctx.mode === 'followup') {
      if (!ctx.followupId || typeof saveFollowupReportToRecord !== 'function') {
        toast('未找到随访档案', 'error');
        return;
      }
      if (!saveFollowupReportToRecord(ctx.followupId, data)) {
        return;
      }
      if (ctx.taskId && typeof completeFollowupTask === 'function') completeFollowupTask(ctx.taskId, data);
      toast(data.status === '死亡' ? '已添加随访记录，死亡结局已同步至死亡信息列表' : '已添加随访记录');
      var back = ctx.backPage || 'followup';
      if (back === 'followup-tasks') {
        navigateTo('followup-tasks');
        if (typeof setActiveMenu === 'function') setActiveMenu('followup-tasks');
        if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup-tasks');
      } else if (back === 'followup' || back === 'death-info') {
        window._fuDetailBack = back;
        if (typeof followupDetail === 'function') followupDetail(ctx.followupId);
        else navigateTo(back);
      } else {
        navigateTo(back);
      }
      return;
    }

    // 死因临时行编辑：写回临时表并重校验
    if (ctx.mode === 'deathRegEdit') {
      seedRegQueue();
      var editRow = (window.deathRegRecords || []).find(function (r) { return r.id === ctx.batchTempId; });
      if (!editRow) { toast('未找到该行', 'error'); return; }
      var nameE = (document.getElementById('deName') || {}).value || editRow.name || '';
      var idNoE = (document.getElementById('deIdNo') || {}).value || editRow.idNo || '';
      if (!nameE.trim() || !idNoE.trim()) {
        toast('请填写姓名和身份证号', 'error');
        return;
      }
      editRow.name = nameE.trim();
      editRow.idNo = idNoE.trim();
      editRow.sex = (document.getElementById('deSex') || {}).value || editRow.sex;
      editRow.birth = (document.getElementById('deBirth') || {}).value || editRow.birth;
      editRow.lastContact = data.lastContact;
      editRow.deathDate = data.deathDate;
      editRow.cause = data.cause;
      editRow.causeIcd = data.causeIcd;
      editRow.place = data.place;
      editRow.doctor = data.doctor || editRow.doctor;
      if (!/^\d{17}[\dXx]$/.test(editRow.idNo)) {
        editRow.validation = '错误';
        editRow.error = '身份证号格式不正确';
      } else if (!data.deathDate || (data.cause !== '死因不详' && !data.causeIcd)) {
        editRow.validation = '错误';
        editRow.error = data.deathDate ? '死亡结局须填写死因 ICD10' : '死亡结局须填写死亡日期与死因 ICD10';
      } else {
        editRow.validation = '通过';
        editRow.error = '';
      }
      var cardsE = window.reportCardListData || [];
      editRow.exist = (cardsE.some(function (c) { return c.idNo === editRow.idNo; }) ||
        (window.followupData || []).some(function (f) { return f.idNo === editRow.idNo; })) ? '存在' : '不存在';
      toast('已保存，校验状态：' + editRow.validation);
      stayOnDeathRegPage();
      return;
    }

    // 死因登记队列（手工录入）
    seedRegQueue();
    var name = (document.getElementById('deName') || {}).value || '';
    var idNo = (document.getElementById('deIdNo') || {}).value || '';
    var sex = (document.getElementById('deSex') || {}).value || '';
    var birth = (document.getElementById('deBirth') || {}).value || '';
    if (!name.trim() || !idNo.trim()) {
      toast('请填写姓名和身份证号', 'error');
      return;
    }
    var cards = window.reportCardListData || [];
    if ((!cards.length) && typeof renderReportCardList === 'function') {
      try { renderReportCardList(); cards = window.reportCardListData || []; } catch (e) { /* ignore */ }
    }
    var existInCard = cards.some(function (c) { return c.idNo === idNo; }) ||
      (window.followupData || []).some(function (f) { return f.idNo === idNo; });
    var validation = '通过';
    var error = '';
    if (!/^\d{17}[\dXx]$/.test(idNo)) {
      validation = '错误';
      error = '身份证号格式不正确';
    } else if (data.cause === '肿瘤' && data.causeIcd && data.causeIcd.charAt(0).toUpperCase() !== 'C' &&
      data.causeIcd.charAt(0).toUpperCase() !== 'D') {
      validation = '警告';
      error = '根本死因为肿瘤，但 ICD 非常见肿瘤编码';
    }
    var matched = (window.followupData || []).find(function (f) { return f.idNo === idNo; });
    window.deathRegRecords.push({
      id: Date.now(),
      checked: false,
      validation: validation,
      exist: existInCard ? '存在' : '不存在',
      uploadType: '手工录入',
      name: name.trim(),
      idNo: idNo.trim(),
      sex: sex || (matched && matched.sex) || '',
      birth: birth || (matched && matched.birth) || '',
      lastContact: data.lastContact,
      deathDate: data.deathDate,
      cause: data.cause,
      causeIcd: data.causeIcd,
      place: data.place,
      region: (matched && matched.region) || '南昌市东湖区',
      unit: (matched && matched.unit) || '手工录入',
      doctor: data.doctor || '手工录入',
      uploadTime: new Date().toISOString().slice(0, 16).replace('T', ' '),
      fileName: '-',
      rowNo: '-',
      error: error
    });
    toast(validation === '通过' ? '已提交到死因登记队列' : '已提交（校验' + validation + '），请在列表中修正');
    stayOnDeathRegPage();
  };

  window.deathRegOpenImport = function () {
    window.__deathBiPending = true;
    if (typeof openBatchImportDialog === 'function') {
      openBatchImportDialog();
      setTimeout(function () {
        var h = document.querySelector('.bi-header span');
        if (h) h.textContent = '死因批量登记';
      }, 50);
      var base = window.biParseFile;
      if (typeof base === 'function' && !window.__deathBiHooked) {
        window.__deathBiHooked = true;
        window.biParseFile = function () {
          if (window.__deathBiPending) {
            window.__deathBiPending = false;
            seedRegQueue();
            var now = new Date().toISOString().slice(0, 16).replace('T', ' ');
            var name = (window.biState && biState.fileName) || 'Death_import.xlsx';
            window.deathRegRecords.push(
              {
                id: Date.now() + 1, checked: false, validation: '通过', exist: '存在', uploadType: '批量登记',
                name: '张伟', idNo: '360102196503121234', sex: '男', birth: '1965-03-12',
                lastContact: '2026-07-08', deathDate: '2026-07-08', cause: '肿瘤', causeIcd: 'C34.9', place: '家中',
                region: '南昌市东湖区', unit: '东湖区疾控', doctor: '外部',
                uploadTime: now, fileName: name, rowNo: 1, error: ''
              },
              {
                id: Date.now() + 2, checked: false, validation: '错误', exist: '存在', uploadType: '批量登记',
                name: '测试缺项', idNo: '360102196503129999', sex: '男', birth: '1965-03-12',
                lastContact: '2026-07-01', deathDate: '2026-07-01', cause: '肿瘤', causeIcd: '', place: '医院',
                region: '南昌市东湖区', unit: '东湖区疾控', doctor: '外部',
                uploadTime: now, fileName: name, rowNo: 2, error: '死因ICD10 为空'
              }
            );
            if (typeof closeBatchImportDialog === 'function') closeBatchImportDialog();
            stayOnDeathRegPage();
            toast('解析完成，已填充到死因临时表');
            return;
          }
          return base.apply(this, arguments);
        };
      }
    } else {
      toast('请选择死因 Excel（统一模板）');
    }
  };

  // ==================== 2. 死亡信息列表（死亡结局 + 外部死因匹配） ====================
  window.openDeathCauseView = function () {
    window.deathInfoState = window.deathInfoState || {};
    window.deathInfoState.view = 'cause';
    setActiveMenu('death-info');
    renderPage('death-info');
    updateBreadcrumb('death-info');
  };
  window.closeDeathCauseView = function () {
    window.deathInfoState.view = 'list';
    renderPage('death-info');
  };

  window.renderDeathInfo = function () {
    var __v = window.deathInfoState.view || 'list';
    if (__v !== 'list') {
      var __vmap = {
        cause: 'renderDeathCause', stats: 'renderDeathCodeStats',
        heatmap: 'renderDeathCodeHeatmap', access: 'renderDeathCodeAccess', dict: 'renderDeathCodeDict'
      };
      var __fn = window[__vmap[__v]];
      if (typeof __fn === 'function') return __fn();
    }
    var st = window.deathInfoState;
    var pool = liveCausePool();
    var rows = deathLiveRows().filter(function (r) {
      dccJudgeSeed(r);
      if (st.reportCardId && r.reportCardId !== st.reportCardId && r.id !== st.reportCardId) return false;
      if (st.checkStatus && r.checkStatus !== st.checkStatus) return false;
      // 按「区域」维度统计时不再叠加区县筛选，否则只会剩一行
      if (st.region && window.__dccSkipRegionFilter !== true && r.region !== st.region) return false;
      if (st.source && (r.source || '') !== st.source) return false;
      if (st.auditStatus && (r.auditStatus || '已归档') !== st.auditStatus) return false;
      if (st.rootCat) {
        var cat = r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
        if (cat !== st.rootCat) return false;
      }
      if (!judgePass(r, st)) return false;
      if (st.directCause) {
        var dc = String(r.directCauseIcd || '');
        var dname = String(r.directCause || '');
        if ((dc + ' ' + dname).indexOf(st.directCause) < 0) return false;
      }
      if (st.coder && String(r.coder || '').indexOf(st.coder) < 0) return false;
      if (st.keyword && [r.id, r.name, r.idNo, r.site, r.cause, r.causeIcd,
          r.directCause, r.directCauseIcd, r.coder]
        .join(' ').indexOf(st.keyword) < 0) return false;
      return true;
    });

    var filterHint = st.reportCardId
      ? '<div style="margin-bottom:10px;font-size:13px;color:#475569">已按报告卡 <strong>' + esc(st.reportCardId) +
        '</strong> 过滤　<button class="btn btn-ghost btn-xs" onclick="deathInfoState.reportCardId=\'\';deathInfoState.keyword=\'\';renderPage(\'death-info\')">清除</button></div>'
      : '';

    var tableRows = rows.map(function (r, i) {
      return '<tr><td class="num">' + (i + 1) + '</td>' +
        
        '<td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="deathInfoDetail(\'' + esc(r.id) + '\')">' + esc(r.id) + '</a></td>' +
        '<td class="txt">' + esc(r.name) + '</td><td class="code">' + esc(r.sex) + '</td><td class="num">' + ageOf(r.birth) + '</td>' +
        '<td class="code">' + esc(r.diagDate) + '</td><td class="txt">' + esc(r.icd10 || '-') + '</td>' +
        '<td class="code">' + esc(r.lastContact) + '</td>' +
        '<td class="code">' + esc(r.deathDate) + '</td>' +
        '<td class="code">' + auditBadge(r.auditStatus || '已归档') + '</td>' +
        '<td class="code">' + judgeBadge(r.judgement) + '</td>' +
        '<td class="code">' + judgeMethodBadge(r.judgeMethod) + '</td>' +
        '<td class="code">' + linkBadge(r.judgeLinkState) + '</td>' +
        '<td class="txt">' + esc(r.cause) + '</td><td class="txt">' + esc(r.causeIcd || '-') + '</td>' +
        '<td class="txt">' + esc(r.directCause || '-') + '</td><td class="txt">' + esc(r.directCauseIcd || '—') + '</td>' +
        '<td class="txt">' + esc(r.place || '-') + '</td><td class="num">' + esc(surMonths(r.diagDate, r.deathDate)) + '</td>' +
        '<td class="txt">' + esc(r.coder || '-') + '</td>' +
        '<td class="code">' + esc(r.updateTime || r.createTime || '-') + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        '<button class="btn btn-primary btn-xs" onclick="deathCauseCodeDetail(\'' + esc(r.id) + '\')">死因编码</button>' +
        '</td></tr>';
    }).join('') || '<tr><td colspan="22" style="text-align:center;padding:36px;color:#98a3b8">暂无死亡结局记录。可在随访中将结局改为「死亡」，或由外部死因匹配回写。</td></tr>';

    return filterHint +
      '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-outline btn-sm" onclick="downloadTemplate()">模板下载</button>' +
      '<button class="btn btn-import btn-sm" onclick="deathOpenBatchRegister()">批量登记</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'stats\';renderPage(\'death-info\')">分布统计</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'dict\';renderPage(\'death-info\')">编码字典</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'access\';renderPage(\'death-info\')">权限与API</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      dccJudgeViewChips(st) +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>' + region() + '</div>' +
      '<div class="form-group"><label>判定结果</label><select onchange="deathInfoState.judgement=this.value;renderPage(\'death-info\')">' +
       opt(JUDGE_RESULTS, st.judgement, '全部') + '</select></div>' +
      '<div class="form-group"><label>判定方式</label><select onchange="deathInfoState.judgeMethod=this.value;renderPage(\'death-info\')">' +
       opt(JUDGE_METHODS, st.judgeMethod, '全部') + '</select></div>' +
      '<div class="form-group"><label>规则版本</label><select onchange="deathInfoState.judgeRuleVer=this.value;renderPage(\'death-info\')">' +
       opt(judgeRuleVersions(), st.judgeRuleVer, '全部') + '</select></div>' +
      '<div class="form-group"><label>关联状态</label><select onchange="deathInfoState.judgeLink=this.value;renderPage(\'death-info\')">' +
       opt(['已关联', '待关联'], st.judgeLink, '全部') + '</select></div>' +
      '<div class="form-group"><label>根本死因</label><select onchange="deathInfoState.rootCat=this.value;renderPage(\'death-info\')">' +
       ['', '肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'].map(function (c) {
         return '<option value="' + c + '"' + (st.rootCat === c ? ' selected' : '') + '>' + (c || '全部') + '</option>';
       }).join('') + '</select></div>' +
      '<div class="form-group"><label>审核状态</label><select onchange="deathInfoState.auditStatus=this.value;renderPage(\'death-info\')">' +
       opt(['已归档', '待修改'], st.auditStatus, '全部') + '</select></div>' +
      '<div class="form-group"><label>日期类型</label><select><option>死亡日期</option><option>最后接触日期</option></select></div>' +
      '<div class="form-group date-group"><label>日期区间</label>' + dateRange('dr_death_info', '2026-06-01', '2026-07-31') + '</div>' +
      '<div class="form-group search-group"><label>检索</label>' +
      '<input type="text" placeholder="报告卡号/姓名/身份证号/肿瘤病例号/根本死因/直接死因/编码员" value="' + esc(st.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\'){deathInfoState.keyword=this.value;renderPage(\'death-info\')}"></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState={checkStatus:\'\',source:\'\',auditStatus:\'\',rootCat:\'\',directCause:\'\',coder:\'\',keyword:\'\',reportCardId:\'\',judgement:\'\',judgeMethod:\'\',judgeRuleVer:\'\',judgeLink:\'\',view:\'list\'};renderPage(\'death-info\')">重置</button>' +
      '<button class="btn btn-outline btn-sm" onclick="deathCodeExport()">导出Excel</button>' +
      '</div>' +
      '</div>' +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">共 ' + rows.length + ' 条（随访结局=死亡 · 主表子集，非死因临时表）</div>' +
      '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px">' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:2300px"><thead><tr>' +
      '<th class="num">序号</th><th class="txt">报告卡编号</th><th class="txt">姓名</th><th class="code">性别</th><th class="num">年龄</th><th class="code">诊断日期</th><th class="txt">ICD10</th>' +
      '<th class="code">最后接触</th><th class="code">死亡日期</th><th class="code" style="min-width:86px">审核状态</th><th class="code" style="min-width:78px">判定结果</th><th class="code" style="min-width:86px">判定方式</th><th class="code" style="min-width:78px">关联状态</th><th class="txt">根本死因</th><th class="txt">死因ICD</th><th class="txt">直接死因</th><th class="txt">直接ICD</th><th class="txt">死亡地点</th><th class="num">生存月数</th>' +
      '<th class="txt">编码员</th><th class="code">修改时间</th>' +
      '<th class="sticky-col" style="width:140px">操作</th></tr></thead><tbody>' + tableRows + '</tbody></table></div></div>' +
      pager(rows.length) +
      '</div></div>';
  };

  window.deathInfoDetail = function (id) {
    if (typeof openReportCardFromBiz === 'function') openReportCardFromBiz(id);
    else if (typeof cardListDetail === 'function') cardListDetail(id);
    else if (typeof followupDetail === 'function') followupDetail(id);
    else toast('未找到报告卡 ' + id, 'error');
  };

  window.deathInfoEdit = function (id) {
    if (typeof followupAddRecord === 'function') followupAddRecord(id);
    else if (typeof followupEdit === 'function') followupEdit(id);
    else toast('请在随访信息上传中添加随访记录', 'warning');
  };

  window.deathInfoVerify = function (id) {
    if (typeof followupVerify === 'function') followupVerify(id);
    else toast('核对完成', 'success');
  };

  // 审核状态徽标
  function auditBadge(st) {
    var text = (st === '待修改') ? '待修改' : '已归档';
    var c = (text === '待修改')
      ? ['#b42335', '#fde7ea', '#f3b4bd']
      : ['#1b5e20', '#c8e6c9', '#81c784'];
    return '<span style="display:inline-block;padding:2px 9px;border-radius:10px;font-size:12px;font-weight:600;' +
      'color:' + c[0] + ';background:' + c[1] + ';border:1px solid ' + c[2] + ';white-space:nowrap">' +
      esc(text) + '</span>';
  }
  window.auditBadge = auditBadge;

  // ==================== 弹窗样式兜底 ====================
  /* .fu-modal-mask 样式定义在 followup-module.js 的 ensureStyles 里（闭包私有）。
     若用户从未进过随访页，这里会自动补一份，避免弹窗插入 DOM 却不可见（表现为“点了没反应”）。 */
  function dccEnsureStyles() {
    if (document.getElementById('dcc-modal-styles')) return;
    // 若随访模块已注入过完整样式，直接复用，不重复注入
    if (document.getElementById('fu-v2-styles')) {
      if (document.querySelector('.fu-modal-mask')) return;
    }
    var st = document.createElement('style');
    st.id = 'dcc-modal-styles';
    st.textContent =
      '.fu-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:260;display:flex;align-items:center;justify-content:center}' +
      '.fu-modal{background:#fff;border-radius:8px;width:520px;max-width:94vw;box-shadow:0 8px 32px rgba(0,0,0,.2)}' +
      '.fu-modal-h{padding:14px 18px;border-bottom:1px solid #e2e8f0;font-weight:600;display:flex;justify-content:space-between;align-items:center;font-size:14px;color:#1e293b}' +
      '.fu-modal-b{padding:16px 18px}' +
      '.fu-modal-f{padding:12px 18px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px}' +
      '.cd-close{cursor:pointer;font-size:20px;line-height:1;color:#94a3b8;padding:0 4px}' +
      '.cd-close:hover{color:#475569}' +
      '.fu-modal select,.fu-modal input,.fu-modal textarea{font-family:inherit}' +
      '.fu-modal details summary::-webkit-details-marker{display:none}';
    document.head.appendChild(st);
  }

  // ==================== 通用工具：CSV 导出（PRD F8） ====================
  function dccCsvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function dccToCsv(rows) {
    return '\uFEFF' + rows.map(function (r) { return r.map(dccCsvCell).join(','); }).join('\r\n');
  }
  function dccDownload(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch (e) {
      toast('导出失败，请重试', 'error');
      return false;
    }
  }
  function dccDateStamp() {
    var d = new Date();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return '' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate());
  }

  // 当前筛选后的行（供导出/汇总/统计复用，口径统一）
  function dccCurrentRows() {
    var st = window.deathInfoState || {};
    var pool = liveCausePool();
    return deathLiveRows().filter(function (r) {
      dccJudgeSeed(r);
      if (st.reportCardId && r.reportCardId !== st.reportCardId && r.id !== st.reportCardId) return false;
      if (st.checkStatus && r.checkStatus !== st.checkStatus) return false;
      // 地区筛选（按区域维度统计时跳过，避免只剩一行）
      if (st.region && window.__dccSkipRegionFilter !== true && r.region !== st.region) return false;
      if (st.source && (r.source || '') !== st.source) return false;
      if (st.auditStatus && (r.auditStatus || '已归档') !== st.auditStatus) return false;
      if (st.rootCat) {
        var cat = r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
        if (cat !== st.rootCat) return false;
      }
      if (!judgePass(r, st)) return false;
      if (st.directCause) {
        var dc = String(r.directCauseIcd || '');
        var dn = String(r.directCause || '');
        if ((dc + ' ' + dn).indexOf(st.directCause) < 0) return false;
      }
      if (st.coder && String(r.coder || '').indexOf(st.coder) < 0) return false;
      if (st.keyword && [r.id, r.name, r.idNo, r.site, r.cause, r.causeIcd,
          r.directCause, r.directCauseIcd, r.coder]
        .join(' ').indexOf(st.keyword) < 0) return false;
      return true;
    });
  }

  // PRD F11：字段级脱敏（无隐私查看权限时隐藏身份证/姓名）
  window.deathCodePrivacy = window.deathCodePrivacy !== false;
  function maskName(n) {
    if (window.deathCodePrivacy) return n;
    var s2 = String(n || '');
    return s2 ? s2.charAt(0) + '*'.repeat(Math.max(0, s2.length - 1)) : '';
  }
  function maskIdNo(v) {
    if (window.deathCodePrivacy) return v;
    var s2 = String(v || '');
    return s2.length >= 8 ? s2.slice(0, 3) + '***********' + s2.slice(-4) : '****';
  }
  window.deathCodeTogglePrivacy = function () {
    window.deathCodePrivacy = !window.deathCodePrivacy;
    toast('隐私字段' + (window.deathCodePrivacy ? '已显示（有权限）' : '已脱敏（无权限角色视图）'));
    renderPage('death-info');
  };

  // ==================== PRD F8：导出死因编码报表 ====================
  window.deathCodeExport = function () {
    var rows = dccCurrentRows();
    if (!rows.length) { toast('当前筛选无数据可导出', 'error'); return; }
    var head = ['死因ID', '死亡ID', '姓名', '身份证号', '性别', '年龄', '根本死因类别',
      '根本死因编码', '根本死因名称', '直接死因编码', '直接死因名称', '中介死因', '其他重要疾病',
      '死因链原文', '编码员', '审核状态', '判定结果', '判定方式', '判定依据', '规则版本', '关联状态',
      '死亡日期', '死亡地点', '修改时间'];
    var data = [head];
    rows.forEach(function (r) {
      dccJudgeSeed(r);
      var rec = window.deathCauseCodeStore[r.reportCardId || r.id] || {};
      data.push([
        rec.causeId || '', r.reportCardId || r.id,
        maskName(r.name), maskIdNo(r.idNo), r.sex, ageOf(r.birth),
        r.causeCat || rootCatOfCode(r.causeIcd) || '',
        r.causeIcd || '', r.cause || '', r.directCauseIcd || '', r.directCause || '',
        dccArrToText(rec.mediate), dccArrToText(rec.other),
        rec.chainText || '', r.coder || '', r.auditStatus || '已归档',
        r.judgement || '', r.judgeMethod || '', judgeDictName(r.judgeBasis, 'judgeBasis'),
        r.judgeRuleVer || '', r.judgeLinkState || '',
        r.deathDate || '', r.place || '', (r.updateTime || r.createTime || '')
      ]);
    });
    var ok = dccDownload('死因编码报表_' + dccDateStamp() + '.csv', dccToCsv(data));
    if (ok) {
      // PRD F8：导出动作记录操作人与时间
      window.deathCodeExportLog = window.deathCodeExportLog || [];
      window.deathCodeExportLog.push({
        time: nowStr(), operator: '当前用户', count: rows.length,
        filter: JSON.stringify({
          rootCat: (window.deathInfoState || {}).rootCat || '',
          direct: (window.deathInfoState || {}).directCause || '',
          coder: (window.deathInfoState || {}).coder || '',
          audit: (window.deathInfoState || {}).auditStatus || '',
          judgement: (window.deathInfoState || {}).judgement || '',
          judgeMethod: (window.deathInfoState || {}).judgeMethod || '',
          judgeRuleVer: (window.deathInfoState || {}).judgeRuleVer || '',
          keyword: (window.deathInfoState || {}).keyword || ''
        })
      });
      toast('已导出 ' + rows.length + ' 条（操作人与时间已留痕）');
    }
  };
  window.deathCodeExportLogs = function () {
    var logs = window.deathCodeExportLog || [];
    var h = '<div style="font-size:12px;color:#64748b;margin-bottom:8px">导出行为可追溯（PRD F8）</div>';
    if (!logs.length) return h + '<div style="color:#98a2b3;font-size:13px">暂无导出记录</div>';
    h += logs.slice().reverse().map(function (l) {
      return '<div style="border-bottom:1px dashed #e2e8f0;padding:6px 0;font-size:12px">' +
        '<span style="color:#94a3b8">' + esc(l.time) + '</span>　' + esc(l.operator) +
        '　导出 <b>' + l.count + '</b> 条</div>';
    }).join('');
    return h;
  };

  // ==================== PRD F7：死因分布统计 + F13：热力图 ====================
  /* T5：各维度同时统计「肿瘤相关（判定=是）」例数 pos；
     率口径 = pos / n（构成比：占该维度全部门数；当前无人口数据，方案§7假设1，页面注明口径） */
  function dccStatDim(dim, officialOnly) {
    window.__dccSkipRegionFilter = (dim === 'region');
    var rows = dccCurrentRows().filter(function (r) {
      if (!officialOnly) return true;
      var s2 = r.auditStatus || '已归档';
      return s2 === '已归档'; // 仅已归档计入正式统计
    });
    var m = {}, pm = {}, total = rows.length;
    rows.forEach(function (r) {
      var k = '';
      if (dim === 'rootCat') k = r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '未分类');
      else if (dim === 'direct') k = r.directCause || r.directCauseIcd || '未填写';
      else if (dim === 'rootCode') k = (r.causeIcd || '未编码') + ' ' + (r.cause || '');
      else if (dim === 'region') k = r.region || '未知区县';
      else if (dim === 'coder') k = r.coder || '未指定';
      else if (dim === 'ageGroup') k = ageGroupOf(r);
      else if (dim === 'cancerSite') k = r.site || '未填写';
      if (!k) k = '未填写';
      m[k] = (m[k] || 0) + 1;
      if (r.judgement === '是') pm[k] = (pm[k] || 0) + 1;
    });
    var arr = Object.keys(m).map(function (k) {
      return {
        key: k, n: m[k], pos: pm[k] || 0,
        pct: total ? (m[k] / total * 100) : 0,
        rate: m[k] ? ((pm[k] || 0) / m[k] * 100) : 0
      };
    });
    arr.sort(function (a, b) { return b.n - a.n; }); // PRD F7：分类按例数排序
    return { list: arr, total: total, rows: rows };
  }

  /* 当前数据中出现的全部区县（供统计页区划下拉） */
  function dccAllRegions() {
    var m = {};
    deathLiveRows().forEach(function (r) {
      if (r.region) m[r.region] = 1;
    });
    return Object.keys(m).sort();
  }

  /* 按某个分类值，下钻统计其下各「根本死因编码」的例数与占比（供折叠展开用） */
  function dccStatChildren(dim, parentKey, officialOnly) {
    window.__dccSkipRegionFilter = (dim === 'region');
    var rows = dccCurrentRows().filter(function (r) {
      if (!officialOnly) return true;
      var s2 = r.auditStatus || '已归档';
      return s2 === '已归档';
    });
    function keyOf(r) {
      if (dim === 'rootCat') return r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '未分类');
      if (dim === 'direct') return r.directCause || r.directCauseIcd || '未填写';
      if (dim === 'region') return r.region || '未知区县';
      if (dim === 'coder') return r.coder || '未指定';
      return '未填写';
    }
    var sub = rows.filter(function (r) { return keyOf(r) === parentKey; });
    var m = {}, pm = {};
    sub.forEach(function (r) {
      var k = (r.causeIcd || '未编码') + ' ' + (r.cause || '');
      if (!(r.causeIcd || r.cause)) k = '未编码';
      m[k] = (m[k] || 0) + 1;
      if (r.judgement === '是') pm[k] = (pm[k] || 0) + 1;
    });
    var total = sub.length;
    var arr = Object.keys(m).map(function (k) {
      return {
        key: k, n: m[k], pos: pm[k] || 0,
        pct: total ? (m[k] / total * 100) : 0,
        rate: m[k] ? ((pm[k] || 0) / m[k] * 100) : 0
      };
    });
    arr.sort(function (a, b) { return b.n - a.n; });
    return { list: arr, total: total };
  }

  /* 折叠/展开某个统计分类 */
  window.deathCodeStatToggle = function (key) {
    window.deathCodeStatExpanded = window.deathCodeStatExpanded || {};
    window.deathCodeStatExpanded[key] = !window.deathCodeStatExpanded[key];
    renderPage('death-info');
  };

  window.deathCodeStatToggleAll = function () {
    window.deathCodeStatExpanded = {};
    renderPage('death-info');
  };

  window.renderDeathCodeStats = function () {
    var dim = (window.deathCodeStatDim || 'rootCat');
    var metric = window.deathCodeStatMetric || 'n'; // T5：n=例数 / rate=肿瘤相关死亡率（构成比口径）
    var officialOnly = false; // 统计口径固定为全量（已移除勾选框）
    var st = dccStatDim(dim, officialOnly);
    var max = st.list.length ? Math.max.apply(null, st.list.map(function (x) { return metric === 'rate' ? x.rate : x.n; })) || 1 : 1;
    var dims = [['rootCat', '根本死因类别'], ['direct', '直接死因'], ['region', '区域（区县）'], ['coder', '编码员'],
      ['ageGroup', '年龄组'], ['cancerSite', '癌种']];
    var dimBar = dims.map(function (d) {
      return '<button class="btn ' + (dim === d[0] ? 'btn-primary' : 'btn-ghost') + ' btn-sm" ' +
        'onclick="deathCodeStatDim=\'' + d[0] + '\';renderPage(\'death-info\')">' + d[1] + '</button>';
    }).join(' ');
    var metricBar = [['n', '例数'], ['rate', '肿瘤相关死亡率']].map(function (d) {
      return '<button class="btn ' + (metric === d[0] ? 'btn-primary' : 'btn-ghost') + ' btn-sm" ' +
        'onclick="deathCodeStatMetric=\'' + d[0] + '\';renderPage(\'death-info\')">' + d[1] + '</button>';
    }).join(' ');

    var expanded = window.deathCodeStatExpanded || {};
    var rows = st.list.map(function (it, idx) {
      var val = metric === 'rate' ? it.rate : it.n;
      var w = max ? Math.round(val / max * 100) : 0;
      // 仅「肿瘤」分类可折叠展开；其他分类不显示箭头、不可点击
      var canFold = (it.key === '肿瘤');
      var isOpen = canFold && !!expanded[it.key];
      var safeKey = String(it.key).replace(/'/g, "\\'");
      var tr = canFold
        ? '<tr style="cursor:pointer" onclick="deathCodeStatToggle(\'' + safeKey + '\')">' +
          '<td class="txt"><span style="display:inline-block;width:14px;color:#3b82f6;font-weight:700">' +
          (isOpen ? '▾' : '▸') + '</span>' + esc(it.key) + '</td>'
        : '<tr><td class="txt" style="padding-left:14px">' + esc(it.key) + '</td>';
      tr +=
        '<td class="num">' + it.n + '</td>' +
        '<td class="num">' + it.pos + '</td>' +
        '<td class="num">' + (Math.round(it.rate * 10) / 10) + '%</td>' +
        '<td><div style="background:#eef4ff;border-radius:4px;height:14px;width:100%;min-width:140px">' +
        '<div style="background:' + (metric === 'rate' ? '#0ea5e9' : '#3b82f6') + ';height:14px;border-radius:4px;width:' + w + '%"></div></div></td></tr>';

      // 子行：展开后显示该类别下各编码
      if (isOpen) {
        var ch = dccStatChildren(dim, it.key, officialOnly);
        var cmax = ch.list.length ? Math.max.apply(null, ch.list.map(function (c) { return metric === 'rate' ? c.rate : c.n; })) || 1 : 1;
        var subs = ch.list.map(function (c) {
          var cw = cmax ? Math.round((metric === 'rate' ? c.rate : c.n) / cmax * 100) : 0;
          return '<tr style="background:#f8fbff">' +
            '<td class="txt" style="padding-left:34px;font-size:12px;color:#475569">' + esc(c.key) + '</td>' +
            '<td class="num" style="font-size:12px;color:#475569">' + c.n + '</td>' +
            '<td class="num" style="font-size:12px;color:#475569">' + c.pos + '</td>' +
            '<td class="num" style="font-size:12px;color:#94a3b8">' + (Math.round(c.rate * 10) / 10) + '%</td>' +
            '<td><div style="background:#eef4ff;border-radius:4px;height:10px;width:100%;min-width:140px">' +
            '<div style="background:#7dd3fc;height:10px;border-radius:4px;width:' + cw + '%"></div></div></td></tr>';
        }).join('') || '<tr style="background:#f8fbff"><td colspan="5" style="padding-left:34px;font-size:12px;color:#98a3b8">该分类下无编码明细</td></tr>';
        tr += subs;
      }
      return tr;
    }).join('') || '<tr><td colspan="5" style="text-align:center;padding:30px;color:#98a3b8">暂无可统计数据</td></tr>';

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div style="margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">' + dimBar +
      '<button class="btn btn-outline btn-sm" style="margin-left:6px" ' +
      'onclick="deathInfoState.view=\'heatmap\';renderPage(\'death-info\')">热力图</button>' +
      '<span style="width:1px;height:20px;background:#e2e8f0"></span>' +
      '<label style="font-size:13px;color:' + (dim === 'region' ? '#cbd5e1' : '#475569') + '">地区</label>' +
      '<select onchange="deathInfoState.region=this.value;renderPage(\'death-info\')" ' +
      (dim === 'region' ? ' disabled title="当前已按区域维度统计"' : '') +
      ' style="height:32px;border:1px solid #dbe3ec;border-radius:6px;padding:0 8px;font-size:13px' +
      (dim === 'region' ? ';background:#f5f7fa;color:#94a3b8' : '') + '">' +
      '<option value="">全部地区</option>' +
      dccAllRegions().map(function (rg) {
        return '<option value="' + esc(rg) + '"' + (st.region === rg ? ' selected' : '') + '>' + esc(rg) + '</option>';
      }).join('') +
      '</select></div>' +
      '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">' +
      '<span style="font-size:13px;color:#64748b">指标</span>' + metricBar + '</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0"><thead><tr>' +
      '<th class="txt">分类</th><th class="num">总例数</th><th class="num">肿瘤相关例数</th>' +
      '<th class="num">肿瘤相关死亡率</th><th style="min-width:160px">分布（按' +
      (metric === 'rate' ? '率' : '例数') + '）</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div style="margin-top:8px;font-size:12px;color:#94a3b8">口径：肿瘤相关死亡率 = 该维度内判定「是」例数 ÷ 该维度全部死亡例数（构成比）。当前无人口基数，不按人口标化率计算。</div>' +
      '</div></div>';
  };

  window.renderDeathCodeHeatmap = function () {
    /* PRD F13：根本死因分布热力图
       行 = 区域（区县），列 = 根本死因类别，格子深浅 = 该区域该死因的例数 */
    var rows = dccCurrentRows();
    var CATS = ['肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'];

    function catOf(r) {
      return r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
    }

    // 矩阵：{ 区县: { 类别: 例数 } }
    var matrix = {}, regionTotal = {}, catTotal = {};
    rows.forEach(function (r) {
      var rg = r.region || '未知区县';
      var ct = catOf(r) || '未分类';
      if (!matrix[rg]) { matrix[rg] = {}; regionTotal[rg] = 0; }
      matrix[rg][ct] = (matrix[rg][ct] || 0) + 1;
      regionTotal[rg]++;
      catTotal[ct] = (catTotal[ct] || 0) + 1;
    });

    var regions = Object.keys(matrix).sort(function (a, b) { return regionTotal[b] - regionTotal[a]; });
    // 列：固定 5 类 + 出现过的未分类
    var cats = CATS.filter(function (c) { return catTotal[c]; });
    if (catTotal['未分类']) cats.push('未分类');

    // 全矩阵最大值（统一色阶标尺）
    var max = 1;
    regions.forEach(function (rg) {
      cats.forEach(function (c) {
        var v = matrix[rg][c] || 0;
        if (v > max) max = v;
      });
    });

    var SCALE = ['#f1f5f9', '#e0f2fe', '#7dd3fc', '#38bdf8', '#0284c7', '#075985'];
    function colorOf(v) {
      if (!v) return SCALE[0];
      var r = v / max;
      if (r <= 0.2) return SCALE[1];
      if (r <= 0.4) return SCALE[2];
      if (r <= 0.6) return SCALE[3];
      if (r <= 0.8) return SCALE[4];
      return SCALE[5];
    }
    function textColor(v) {
      if (!v) return '#cbd5e1';
      return (v / max > 0.6) ? '#ffffff' : '#0f172a';
    }

    // 表头
    var thead = '<tr><th style="text-align:left;min-width:130px">区域 \\ 根本死因</th>' +
      cats.map(function (c) {
        return '<th style="text-align:center;min-width:96px">' + esc(c) + '<br>' +
          '<span style="font-weight:400;font-size:11px;color:#94a3b8">' + (catTotal[c] || 0) + ' 例</span></th>';
      }).join('') +
      '<th style="text-align:center;min-width:70px">合计</th></tr>';

    // 数据行
    var tbody = regions.map(function (rg) {
      var cells = cats.map(function (c) {
        var v = matrix[rg][c] || 0;
        return '<td style="text-align:center;background:' + colorOf(v) + ';color:' + textColor(v) +
          ';font-weight:' + (v ? '600' : '400') + ';font-size:13px;border:1px solid #fff;height:38px">' +
          (v || '') + '</td>';
      }).join('');
      return '<tr><td style="font-size:13px;color:#334155;padding:8px 10px">' + esc(rg) + '</td>' +
        cells +
        '<td style="text-align:center;font-weight:600;color:#475569;background:#f8fafc">' + regionTotal[rg] + '</td></tr>';
    }).join('') ||
      '<tr><td colspan="' + (cats.length + 2) + '" style="text-align:center;padding:36px;color:#98a3b8">当前筛选条件下无数据</td></tr>';

    // 列合计行
    var footCells = cats.map(function (c) {
      return '<td style="text-align:center;font-weight:600;color:#475569;background:#f8fafc">' + (catTotal[c] || 0) + '</td>';
    }).join('');
    var tfoot = '<tr><td style="font-weight:600;color:#475569;background:#f8fafc;padding:8px 10px">合计</td>' +
      footCells + '<td style="text-align:center;font-weight:700;background:#eef4ff;color:#1d4ed8">' + rows.length + '</td></tr>';

    // 图例（统一标尺）
    var legendHtml = SCALE.map(function (c, i) {
      var label;
      if (i === 0) label = '0 例';
      else {
        var from = Math.max(1, Math.ceil(max * (i - 1) / 5) + 1);
        var to = Math.ceil(max * i / 5);
        if (from > to) to = from;
        label = from + '–' + to + ' 例';
      }
      return '<span style="display:inline-flex;align-items:center;gap:6px;margin-right:16px;font-size:12px;color:#475569">' +
        '<i style="display:inline-block;width:18px;height:18px;border-radius:3px;background:' + c +
        ';border:1px solid #e2e8f0"></i>' + label + '</span>';
    }).join('');

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'stats\';renderPage(\'death-info\')">← 返回统计</button>' +
      '<button class="btn btn-outline btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">返回列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div style="margin-bottom:12px;color:#667085;font-size:13px">' +
      '根本死因分布热力图 · 行 = 区县，列 = 根本死因类别 · 共 <b>' + rows.length + '</b> 例' +
      (window.deathInfoState && window.deathInfoState.region
        ? '（已筛选：' + esc(window.deathInfoState.region) + '）' : '') +
      '</div>' +
      '<div style="overflow-x:auto">' +
      '<table style="border-collapse:separate;border-spacing:0;width:100%;background:#fff;border-radius:8px;overflow:hidden">' +
      '<thead style="background:#f8fafc">' + thead + '</thead>' +
      '<tbody>' + tbody + '</tbody>' +
      '<tfoot>' + tfoot + '</tfoot>' +
      '</table></div>' +
      '<div style="padding-top:14px;margin-top:14px;border-top:1px solid #e8eef4">' + legendHtml + '</div>' +
      '</div></div>';
  };

  // ==================== PRD F14：死因编码标准字典维护 ====================
  // 字典项扩展属性（启用状态 / 适用层级 / 肿瘤标记 / 标准版本），与 DB_CT_DICT 用 code+kind 关联
  window.deathCodeDictMeta = window.deathCodeDictMeta || {};
  // 字典「分类」标签：死因编码四级 + 肿瘤相关死亡判定三类元数据（T12）
  var DICT_LEVEL = {
    root: '根本死因', direct: '直接死因', mediate: '中介死因', other: '其他重要疾病',
    judgeRule: '判定规则版本', judgeBasis: '判定依据', judgeMethod: '判定方式'
  };
  var DICT_KINDS = [['', '全部'], ['root', '根本死因'], ['direct', '直接死因'], ['mediate', '中介死因'],
    ['other', '其他重要疾病'], ['judgeRule', '判定规则版本'], ['judgeBasis', '判定依据'], ['judgeMethod', '判定方式']];
  function dictMeta(d) {
    var k = d.kind + ':' + d.code;
    if (!window.deathCodeDictMeta[k]) {
      window.deathCodeDictMeta[k] = {
        enabled: true,
        level: DICT_LEVEL[d.kind] || '其他重要疾病',
        tumor: (d.cat === '肿瘤'),
        version: (d.kind === 'judgeRule') ? d.code : 'ICD-10 2024'
      };
    }
    return window.deathCodeDictMeta[k];
  }
  window.deathCodeDictToggle = function (kind, code) {
    var d = DB_CT_DICT.filter(function (x) { return x.kind === kind && x.code === code; })[0];
    if (!d) return;
    var m = dictMeta(d);
    m.enabled = !m.enabled;
    dccLogDict((m.enabled ? '启用字典项 ' : '停用字典项 ') + code + ' ' + d.name);
    toast(d.name + (m.enabled ? ' 已启用' : ' 已停用（历史记录保留原编码）'));
    renderPage('death-info');
  };
  window.deathCodeDictVersion = function (kind, code) {
    var d = DB_CT_DICT.filter(function (x) { return x.kind === kind && x.code === code; })[0];
    if (!d) return;
    var m = dictMeta(d);
    var v = prompt('修改标准版本（当前：' + m.version + '）', m.version);
    if (v == null) return;
    v = String(v).trim();
    if (!v) return;
    var old = m.version;
    m.version = v;
    dccLogDict('字典版本变更 ' + code + '：' + old + ' → ' + v);
    toast('版本已更新为 ' + v + '（历史数据不自动重算）');
    renderPage('death-info');
  };
  window.deathCodeDictLog = window.deathCodeDictLog || [];
  function dccLogDict(action) {
    window.deathCodeDictLog.push({ time: nowStr(), operator: '当前用户', action: action });
  }

  window.renderDeathCodeDict = function () {
    var filterKind = window.deathCodeDictKind || '';
    var list = DB_CT_DICT.filter(function (d) { return !filterKind || d.kind === filterKind; });
    var kinds = DICT_KINDS;
    var kindBar = kinds.map(function (k) {
      return '<button class="btn ' + (filterKind === k[0] ? 'btn-primary' : 'btn-ghost') + ' btn-sm" ' +
        'onclick="deathCodeDictKind=\'' + k[0] + '\';renderPage(\'death-info\')">' + k[1] + '</button>';
    }).join(' ');

    var total = DB_CT_DICT.length;
    var disabled = DB_CT_DICT.filter(function (d) { return !dictMeta(d).enabled; }).length;

    var rows = list.map(function (d) {
      var m = dictMeta(d);
      return '<tr><td class="code">' + esc(d.code) + '</td>' +
        '<td class="txt">' + esc(d.name) + '</td>' +
        '<td class="txt">' + esc(m.level) + '</td>' +
        '<td class="code">' + (m.tumor ? badge('肿瘤', 'danger') : '<span style="color:#98a2b3">—</span>') + '</td>' +
        '<td class="code">' + (m.enabled ? badge('启用', 'success') : badge('停用', 'muted')) + '</td>' +
        '<td class="code">' + esc(m.version) + '</td>' +
        '<td style="white-space:nowrap">' +
        '<button class="btn ' + (m.enabled ? 'btn-danger' : 'btn-primary') + ' btn-xs" ' +
        'onclick="deathCodeDictToggle(\'' + d.kind + '\',\'' + esc(d.code) + '\')">' + (m.enabled ? '停用' : '启用') + '</button> ' +
        '<button class="btn btn-ghost btn-xs" onclick="deathCodeDictVersion(\'' + d.kind + '\',\'' + esc(d.code) + '\')">改版本</button>' +
        '</td></tr>';
    }).join('') || '<tr><td colspan="7" style="text-align:center;padding:30px;color:#98a3b8">该分类下暂无字典项</td></tr>';

    var logHtml = (window.deathCodeDictLog || []).length
      ? window.deathCodeDictLog.slice().reverse().slice(0, 8).map(function (l) {
        return '<div style="font-size:12px;color:#475569;padding:3px 0"><span style="color:#94a3b8">' +
          esc(l.time) + '</span>　' + esc(l.action) + '</div>';
      }).join('')
      : '<div style="font-size:12px;color:#98a2b3">暂无字典变更记录</div>';

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div style="margin-bottom:10px">' + kindBar + '</div>' +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">死因编码标准字典 · 共 <b>' + total +
      '</b> 项，已停用 <b>' + disabled + '</b> 项（停用项不可被新记录选用，历史记录保留原编码）</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1100px"><thead><tr>' +
      '<th class="code">ICD 编码</th><th class="txt">名称</th><th class="txt">适用层级</th>' +
      '<th class="code">肿瘤标记</th><th class="code">启用状态</th><th class="code">标准版本</th><th style="width:150px">操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div style="margin-top:14px;padding-top:12px;border-top:1px solid #e8eef4">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:6px">字典变更记录</div>' + logHtml + '</div>' +
      '</div></div>';
  };

  // ==================== PRD F11/F12：权限与 API 说明 ====================
  window.renderDeathCodeAccess = function () {
    var permRows = [
      ['编码员', '录入/修改本人编码', '仅本机构', '脱敏'],
      ['质控审核员', '审核通过/驳回', '本辖区', '脱敏'],
      ['管理员', '更正已归档记录', '全省', '可见'],
      ['数据使用方', '查询/导出（只读）', '按授权范围', '脱敏']
    ].map(function (r) {
      return '<tr><td class="txt">' + r[0] + '</td><td class="txt">' + r[1] + '</td><td class="txt">' + r[2] + '</td><td class="code">' + r[3] + '</td></tr>';
    }).join('');
    var apiRows = [
      ['GET /api/death-code/list', '死因编码明细查询（F12 明细查询）'],
      ['GET /api/death-code/{deathId}', '单病例详情（F12）'],
      ['GET /api/death-code/stats', '分布统计（F12）'],
      ['GET /api/death-code/export', '报表导出（F12）'],
      ['GET /api/death-code/dict', '字典查询（F12）'],
      ['GET /api/death-judgment/list', '肿瘤相关死亡判定明细查询（T10，按判定结果/方式/规则版本筛选）'],
      ['GET /api/death-judgment/stats', '判定分布统计（T10，地区·癌种·年龄组肿瘤相关死亡率）'],
      ['GET /api/death-judgment/export', '判定结果导出（T10）'],
      ['GET /api/death-judgment/dict', '判定规则版本/依据/方式元数据查询（T10）']
    ].map(function (r) {
      return '<tr><td class="code">' + r[0] + '</td><td class="txt">' + r[1] + '</td><td class="code">需鉴权 · 脱敏 · 留调用日志</td></tr>';
    }).join('');

    // T9：判定数据访问权限（沿用既有 4 角色，不新增角色/权限体系；三档=查看/改判/配置元数据）
    var judgePermRows = [
      ['编码员', '查看本机构', '可改判（自动→人工）', '不可配置'],
      ['质控审核员', '查看本辖区', '可改判', '不可配置'],
      ['管理员', '查看全省', '可改判', '可配置规则版本/依据/方式'],
      ['数据使用方', '只读（按授权范围）', '不可改判', '不可配置']
    ].map(function (r) {
      return '<tr><td class="txt">' + r[0] + '</td><td class="txt">' + r[1] +
        '</td><td class="txt">' + r[2] + '</td><td class="txt">' + r[3] + '</td></tr>';
    }).join('');

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
      '</div></div>' +
      '<div class="panel" style="margin-bottom:14px"><div class="panel-body">' +
      '<div style="font-weight:600;margin-bottom:10px">编码数据权限（PRD F11）</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0"><thead><tr>' +
      '<th class="txt">角色</th><th class="txt">可操作功能</th><th class="txt">数据范围</th><th class="code">隐私字段</th>' +
      '</tr></thead><tbody>' + permRows + '</tbody></table></div>' +
      '<div style="margin-top:10px"><button class="btn btn-outline btn-sm" onclick="deathCodeTogglePrivacy()">' +
      '当前：' + (window.deathCodePrivacy ? '有权限（可见隐私字段）' : '无权限（已脱敏）') + '　点击切换演示</button></div>' +
      '</div></div>' +
      '<div class="panel" style="margin-bottom:14px"><div class="panel-body">' +
      '<div style="font-weight:600;margin-bottom:10px">肿瘤相关死亡判定数据权限（T9）</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0"><thead><tr>' +
      '<th class="txt">角色</th><th class="txt">查看判定</th><th class="txt">改判（自动→人工）</th><th class="txt">配置判定元数据</th>' +
      '</tr></thead><tbody>' + judgePermRows + '</tbody></table></div>' +
      '<div style="margin-top:8px;font-size:12px;color:#94a3b8">沿用既有 4 角色与隐私脱敏规则，不新增角色体系。</div>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div style="font-weight:600;margin-bottom:10px">编码 / 判定数据 API（PRD F12 · T10）</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0"><thead><tr>' +
      '<th class="code">接口</th><th class="txt">能力</th><th class="code">约束</th>' +
      '</tr></thead><tbody>' + apiRows + '</tbody></table></div>' +
      '<div style="margin-top:10px;font-size:12px;color:#64748b">接口须经鉴权；返回数据按调用方权限脱敏；调用留痕。</div>' +
      '</div></div>';
  };

  // 标准化死因编码：演示 mock 数据（死亡ID -> 编码明细）
  var deathCauseCodeSeed = {
    'JX-2026-000125': { causeId: 'CY-0001', directCause: '呼吸衰竭', directCauseIcd: 'J96.9', mediateCause: '肺恶性肿瘤', otherDisease: '高血压', chainText: '肺恶性肿瘤(C34.9) -> 呼吸衰竭(J96.9)', coder: '编码员·周敏', createTime: '2026-06-30 14:20' },
    'JX-2026-000126': { causeId: 'CY-0002', directCause: '肝衰竭', directCauseIcd: 'K72.9', mediateCause: '肝恶性肿瘤', otherDisease: '糖尿病', chainText: '肝恶性肿瘤(C22.0) -> 肝衰竭(K72.9)', coder: '编码员·李伟', createTime: '2026-06-28 09:10' },
    'JX-2026-000127': { causeId: 'CY-0003', directCause: '颅内出血', directCauseIcd: 'I61.9', mediateCause: '乳腺恶性肿瘤', otherDisease: '-', chainText: '乳腺恶性肿瘤(C50.9) -> 颅内出血(I61.9)', coder: '编码员·周敏', createTime: '2026-07-01 16:45' }
  };

  // ==================== 标准化死因编码（PRD F1：录入 / 字典约束 / 审核流转 / 修改留痕） ====================
  /* 根本死因口径（与随访表单一致）：先选类别 → 肿瘤才出肿瘤部位编码；死因不详 → ICD 免填 */
  var ROOT_CATEGORIES = ['肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'];

  // 标准死因字典（mock ICD-10，演示「编码项必须来自标准字典，不允许自由手填」）
  var DB_CT_DICT = [
    // —— 根本死因 · 肿瘤（C 编码，选了「肿瘤」才出现）——
    { code: 'C34.9', name: '肺恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C50.9', name: '乳腺恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C22.0', name: '肝细胞癌', kind: 'root', cat: '肿瘤' },
    { code: 'C16.9', name: '胃恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C18.9', name: '结肠恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C53.9', name: '宫颈恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C61', name: '前列腺恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C15.9', name: '食管恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C25.9', name: '胰腺恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C56', name: '卵巢恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C67.9', name: '膀胱恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C71.9', name: '脑恶性肿瘤', kind: 'root', cat: '肿瘤' },
    { code: 'C81.9', name: '淋巴瘤', kind: 'root', cat: '肿瘤' },
    // —— 根本死因 · 心脑血管疾病 ——
    { code: 'I21.9', name: '急性心肌梗死', kind: 'root', cat: '心脑血管疾病' },
    { code: 'I61.9', name: '脑出血', kind: 'root', cat: '心脑血管疾病' },
    { code: 'I63.9', name: '脑梗死', kind: 'root', cat: '心脑血管疾病' },
    { code: 'I50.9', name: '心力衰竭', kind: 'root', cat: '心脑血管疾病' },
    { code: 'I10', name: '高血压', kind: 'root', cat: '心脑血管疾病' },
    // —— 根本死因 · 呼吸系统疾病 ——
    { code: 'J18.9', name: '肺炎', kind: 'root', cat: '呼吸系统疾病' },
    { code: 'J44.9', name: '慢性阻塞性肺疾病', kind: 'root', cat: '呼吸系统疾病' },
    { code: 'J96.9', name: '呼吸衰竭', kind: 'root', cat: '呼吸系统疾病' },
    // —— 根本死因 · 其他 ——
    { code: 'E11.9', name: '2型糖尿病', kind: 'root', cat: '其他' },
    { code: 'N18.5', name: '慢性肾衰竭', kind: 'root', cat: '其他' },
    { code: 'K72.9', name: '肝衰竭', kind: 'root', cat: '其他' },
    { code: 'A41.9', name: '脓毒症', kind: 'root', cat: '其他' },
    { code: 'R64', name: '恶病质', kind: 'root', cat: '其他' },
    { code: 'S06.9', name: '颅内损伤', kind: 'root', cat: '其他' },
    // —— 直接死因（致死机制，扁平可选）——
    { code: 'J96.0', name: '急性呼吸衰竭', kind: 'direct' },
    { code: 'K72.0', name: '急性肝衰竭', kind: 'direct' },
    { code: 'I61.9', name: '脑出血', kind: 'direct' },
    { code: 'I63.9', name: '脑梗死', kind: 'direct' },
    { code: 'I21.9', name: '急性心肌梗死', kind: 'direct' },
    { code: 'R64', name: '恶病质', kind: 'direct' },
    { code: 'A41.9', name: '脓毒症', kind: 'direct' },
    { code: 'J18.9', name: '肺炎', kind: 'direct' },
    { code: 'N18.5', name: '慢性肾衰竭', kind: 'direct' },
    { code: 'I50.9', name: '心力衰竭', kind: 'direct' },
    { code: 'C80.9', name: '恶性肿瘤终末期', kind: 'direct' },
    // —— 中介死因（过渡环节）——
    { code: 'C79.3', name: '脑转移瘤', kind: 'mediate' },
    { code: 'C78.7', name: '肝转移瘤', kind: 'mediate' },
    { code: 'C78.0', name: '肺转移瘤', kind: 'mediate' },
    { code: 'C77.0', name: '淋巴结转移', kind: 'mediate' },
    { code: 'C79.5', name: '骨转移瘤', kind: 'mediate' },
    // —— 其他重要疾病（并存病）——
    { code: 'I10', name: '高血压', kind: 'other' },
    { code: 'E11.9', name: '2型糖尿病', kind: 'other' },
    { code: 'J44.9', name: '慢性阻塞性肺疾病', kind: 'other' },
    { code: 'N19', name: '肾功能不全', kind: 'other' },
    { code: 'K76.0', name: '脂肪肝', kind: 'other' },
    // —— 肿瘤相关死亡判定元数据（T12：判定规则版本 / 判定依据 / 判定方式）——
    { code: 'JR-2026.1', name: '判定规则版本 2026.1（现行）', kind: 'judgeRule' },
    { code: 'JR-2025.2', name: '判定规则版本 2025.2', kind: 'judgeRule' },
    { code: 'JC01', name: '根本死因ICD属肿瘤(C/D段)', kind: 'judgeBasis' },
    { code: 'JC02', name: '依据不足/待核实', kind: 'judgeBasis' },
    { code: 'JC03', name: '根本死因非肿瘤', kind: 'judgeBasis' },
    { code: 'JM01', name: '自动判定', kind: 'judgeMethod' },
    { code: 'JM02', name: '人工标记', kind: 'judgeMethod' }
  ];

  function dictList(kind) {
    // PRD F14：停用项不可被新记录选用（下拉不展示），但历史记录保留原编码
    return DB_CT_DICT.filter(function (d) {
      if (d.kind !== kind) return false;
      var meta = window.deathCodeDictMeta && window.deathCodeDictMeta[d.kind + ':' + d.code];
      return !meta || meta.enabled !== false;
    });
  }
  function dictFind(code, kind) {
    if (!code) return null;
    return DB_CT_DICT.filter(function (d) {
      return d.code === code && (!kind || d.kind === kind);
    })[0] || null;
  }
  function rootCatOfCode(code) {
    var d = dictFind(code, 'root');
    return d ? (d.cat || '') : '';
  }
  function rootCatOptions(selected) {
    return '<option value="">请选择根本死因类别</option>' +
      ROOT_CATEGORIES.map(function (c) {
        return '<option value="' + esc(c) + '"' + (selected === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
  }
  function rootCodeOptionsHtml(cat, selected) {
    if (!cat) return '<option value="">请先选择根本死因类别</option>';
    if (cat === '死因不详') return '<option value="">死因不详（无需填写编码）</option>';
    // PRD F14：停用项不出现在可选项中；但若当前记录已选该项，仍保留显示（历史编码可追溯）
    var list = DB_CT_DICT.filter(function (d) {
      if (d.kind !== 'root' || d.cat !== cat) return false;
      var meta = window.deathCodeDictMeta && window.deathCodeDictMeta['root:' + d.code];
      if (meta && meta.enabled === false) return d.code === selected; // 停用项仅在已选中时保留
      return true;
    });
    if (!list.length) return '<option value="">该类别下暂无字典项</option>';
    return '<option value="">请选择' + esc(cat) + '编码</option>' +
      list.map(function (d) {
        return '<option value="' + esc(d.code) + '"' + (selected === d.code ? ' selected' : '') + '>' +
          esc(d.code + ' ' + d.name) + '</option>';
      }).join('');
  }
  function dictOptions(kind, selected, placeholder) {
    return '<option value="">' + esc(placeholder || '请选择（仅可选字典项）') + '</option>' +
      dictList(kind).map(function (d) {
        return '<option value="' + esc(d.code) + '"' + (selected === d.code ? ' selected' : '') + '>' +
          esc(d.code + ' ' + d.name) + '</option>';
      }).join('');
  }
  function nowStr() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // 编码记录库（死亡ID -> 一条编码记录；PRD：一条死亡事件对应一套死因编码）
  window.deathCauseCodeStore = window.deathCauseCodeStore || {};
  window.__dccMediate = [];
  window.__dccOther = [];
  window.__dccEditingCard = '';
  window.__dccDraft = null;

  /* 当前登录用户 = 编码员（自动填充）。取不到则用默认演示账号。 */
  function currentCoder() {
    var cands = [
      window.currentUser && (window.currentUser.name || window.currentUser.realName || window.currentUser.username),
      window.loginUser && (window.loginUser.name || window.loginUser.realName || window.loginUser.username),
      window.userInfo && (window.userInfo.name || window.userInfo.realName || window.userInfo.username),
      window.currentUserName,
      (function () { try { var el = document.querySelector('.topbar-user,.user-name,.header-user'); return el ? String(el.textContent || '').trim() : ''; } catch (e) { return ''; } })()
    ];
    for (var i = 0; i < cands.length; i++) {
      var v = cands[i];
      if (v && String(v).trim() && String(v).trim() !== '-') return String(v).trim();
    }
    return '当前登录用户';
  }
  window.currentCoder = currentCoder;

  function dccGetOrInit(cardId, row) {
    var st = window.deathCauseCodeStore;
    if (!st[cardId]) {
      var seed = deathCauseCodeSeed[cardId] || {};
      var rootCode = (row && row.causeIcd) || seed.rootCode || '';
      var rootCat = (row && row.causeCat) || rootCatOfCode(rootCode) || '';
      var rootName = (row && row.cause) || seed.rootName || '';
      if (rootCat === '死因不详') { rootCode = ''; rootName = '死因不详'; }
      st[cardId] = {
        causeId: seed.causeId || ('CY-' + String(Date.now()).slice(-5)),
        rootCat: rootCat,
        rootCode: rootCode,
        rootName: rootName,
        directCode: seed.directCauseIcd || (row && row.directCauseIcd) || '',
        directName: seed.directCause || (row && row.directCause) || '',
        mediate: seed.mediateCause ? [{ code: seed.mediateCauseIcd || '', name: seed.mediateCause }] : [],
        other: seed.otherDisease && seed.otherDisease !== '-' ? [{ code: seed.otherCode || '', name: seed.otherDisease }] : [],
        chainText: seed.chainText || ((row && row.cause) ? (row.cause + ' → ') : ''),
        coder: seed.coder || (row && row.coder) || currentCoder(),
        auditStatus: (row && row.auditStatus) || '已归档',
        createTime: seed.createTime || (row && row.createTime) || nowStr(),
        updateTime: '',
        rejectReason: '',
        correcting: false,
        editLog: []
      };
    }
    return st[cardId];
  }

  function dccLog(rec, action, before, after) {
    rec.editLog.push({
      time: nowStr(),
      operator: '当前用户（编码员）',
      action: action,
      before: before == null ? '' : String(before),
      after: after == null ? '' : String(after)
    });
  }

  /* 数组转多行文本（中介死因/其他重要疾病：文本填写，一行一条） */
  function dccArrToText(arr) {
    return (arr || []).map(function (it) {
      return (it.code ? it.code + ' ' : '') + it.name;
    }).join('\n');
  }
  /* 多行文本转数组（空行忽略，去重） */
  function dccTextToArr(text) {
    var seen = {};
    return String(text || '').split(/\r?\n/).map(function (l) {
      return String(l).trim();
    }).filter(function (l) {
      if (!l) return false;
      if (seen[l]) return false;
      seen[l] = 1;
      return true;
    }).map(function (l) {
      return { code: '', name: l };
    });
  }

  /* 捕获当前表单草稿，重渲染时回填，避免未保存的选择丢失 */
  function dccCaptureDraft() {
    function g(id) { var el = document.getElementById(id); return el ? String(el.value || '') : ''; }
    return {
      rootCat: g('dccRootCat'), rootCode: g('dccRoot'), direct: g('dccDirect'),
      mediateText: g('dccMediateText'), otherText: g('dccOtherText'),
      chain: g('dccChain'), coder: g('dccCoder'),
      auditStatus: g('dccAuditStatus'), reject: g('dccRejectReason'),
      judgement: g('dccJudgement'), judgeBasis: g('dccJudgeBasis')
    };
  }

  /* 根本死因类别切换：联动刷新编码下拉（肿瘤 → C 编码；死因不详 → 免填） */
  /* 根本死因类别切换：只有「肿瘤」显示根本死因编码，其余类别隐藏（不重渲染，避免输入丢失） */
  window.deathCauseCodeChangeRootCat = function () {
    var catEl = document.getElementById('dccRootCat');
    var wrap = document.getElementById('dccRootWrap');
    if (!catEl || !wrap) return;
    var cat = catEl.value;
    var codeEl = document.getElementById('dccRoot');
    if (cat === '肿瘤') {
      wrap.style.display = '';
      if (codeEl) {
        codeEl.disabled = false;
        codeEl.innerHTML = rootCodeOptionsHtml('肿瘤', codeEl.value || '');
      }
    } else {
      wrap.style.display = 'none';
      if (codeEl) {
        codeEl.value = '';          // 清空非肿瘤类别下的编码
        codeEl.innerHTML = '<option value="">请先选择根本死因类别</option>';
        codeEl.disabled = true;
      }
    }
  };

  function dccReadForm(cardId) {
    function v(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
    var rootCat = v('dccRootCat');
    var rootCode = v('dccRoot');
    var directText = v('dccDirect');
    var rootD = dictFind(rootCode, 'root');
    var rootName = '';
    if (rootCat === '死因不详') rootName = '死因不详';
    else if (rootD) rootName = rootD.name;
    return {
      rootCat: rootCat,
      rootCode: rootCat === '肿瘤' ? rootCode : '',
      rootName: rootName,
      directCode: '',
      directName: directText,
      mediate: dccTextToArr(v('dccMediateText')),
      other: dccTextToArr(v('dccOtherText')),
      chainText: v('dccChain'),
      coder: v('dccCoder'),
      auditStatus: v('dccAuditStatus'),
      rejectReason: v('dccRejectReason'),
      judgement: v('dccJudgement'),
      judgeBasis: v('dccJudgeBasis')
    };
  }

  function dccValidate(form) {
    // 只有「肿瘤」才需要根本死因编码；其他类别不校验、不需填写
    if (form.rootCat === '肿瘤') {
      if (!form.rootCode) return '根本死因类别为「肿瘤」时，须选择根本死因编码';
      var rd = dictFind(form.rootCode, 'root');
      if (!rd) return '根本死因编码不在标准字典中';
      if (rd.cat !== '肿瘤') return '根本死因编码与所选类别不匹配';
    }
    // 直接死因：文本填写（不再要求字典）
    if (!form.directName) return '直接死因必填';
    return '';
  }

  function dccWriteBack(cardId, rec) {
    var row = followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; });
    if (!row) return; // PRD F10：主记录缺失时阻止保存（调用处已校验）
    row.causeCat = rec.rootCat;
    row.cause = rec.rootName;
    row.causeIcd = rec.rootCode;
    row.directCause = rec.directName;
    row.directCauseIcd = rec.directCode || '';
    row.auditStatus = rec.auditStatus;
    row.coder = rec.coder;
    row.createTime = rec.createTime;
    row.updateTime = rec.updateTime || rec.createTime;
    // 判定字段写回主记录（列表/筛选/统计/导出共用同一来源）
    row.judgement = rec.judgement; row.judgeMethod = rec.judgeMethod;
    row.judgeRuleVer = rec.judgeRuleVer; row.judgeBasis = rec.judgeBasis;
    row.judgeLinkState = rec.judgeLinkState;
    if (typeof syncArchive === 'function') syncArchive();
  }

  window.deathCauseCodeDetail = function (cardId) {
    try {
      dccEnsureStyles();
      // 清理可能残留的旧弹窗（避免叠层遮挡导致“点了没反应”的错觉）
      document.querySelectorAll('.fu-modal-mask,.cd-overlay').forEach(function (el) { el.remove(); });
      var row = followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; });
      if (!row) {
        alert('未找到对应的死亡事件主记录（死亡ID：' + cardId + '），无法编码。');
        toast('未找到对应死亡事件主记录，无法编码', 'error');
        return;
      }
      window.__dccEditingCard = cardId;
    var rec = dccGetOrInit(cardId, row);
    dccJudgeSeed(row);
    // 判定字段以行（主记录）为准，弹窗内同步进 rec 以便留痕/写回一致
    rec.judgement = row.judgement; rec.judgeMethod = row.judgeMethod;
    rec.judgeRuleVer = row.judgeRuleVer; rec.judgeBasis = row.judgeBasis;
    rec.judgeLinkState = row.judgeLinkState;
    window.__dccJudgeOrig = { judgement: row.judgement, judgeBasis: row.judgeBasis };
    window.__dccMediate = rec.mediate.slice();
    window.__dccOther = rec.other.slice();
    var draft = window.__dccDraft;
    window.__dccDraft = null;
    var vJudgement = (draft && draft.judgement !== undefined) ? draft.judgement : (row.judgement || '');
    var vJudgeBasis = (draft && draft.judgeBasis !== undefined) ? draft.judgeBasis : (row.judgeBasis || '');
    var vRootCat = (draft && draft.rootCat !== undefined && draft.rootCat !== null) ? draft.rootCat : (rec.rootCat || '');
    var vRootCode = draft ? draft.rootCode : rec.rootCode;
    var vDirect = draft ? draft.direct : rec.directCode;
    var vMediateText = draft ? draft.mediateText : dccArrToText(rec.mediate);
    var vOtherText = draft ? draft.otherText : dccArrToText(rec.other);
    var vChain = draft ? draft.chain : rec.chainText;
    var vCoder = draft ? draft.coder : rec.coder;
    var vReject = draft ? draft.reject : (rec.rejectReason || '');
    var status = rec.auditStatus || '已归档';
    var locked = (status === '已归档') && !rec.correcting;
    var dis = locked ? ' disabled' : '';
    var unknown = vRootCat === '死因不详';
    var codeDis = (locked || unknown) ? ' disabled' : '';

    function fg(label, inner, required) {
      return '<div style="margin-bottom:10px">' +
        '<div style="font-size:12px;color:#64748b;margin-bottom:4px">' + label +
        (required ? ' <span style="color:#b42335">*</span>' : '') + '</div>' + inner + '</div>';
    }
    var inputCss = 'width:100%;box-sizing:border-box;height:32px;border:1px solid #dbe3ec;border-radius:6px;padding:0 8px;font-size:13px;background:' + (locked ? '#f5f7fa' : '#fff') + ';color:#1f2937';
    var taCss = inputCss.replace('height:32px', 'height:64px;padding:6px 8px;resize:vertical');

    var body =
      '<div style="margin-bottom:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
      auditBadge(status) +
      (rec.correcting ? ' <span class="badge badge-warning">管理员更正模式</span>' : '') +
      ' <span style="font-size:12px;color:#64748b">审核状态</span>' +
      '<select id="dccAuditStatus" style="height:28px;border:1px solid #dbe3ec;border-radius:6px;padding:0 6px;font-size:12px"' +
      (locked ? ' disabled' : '') + '>' +
      ['已归档', '待修改'].map(function (x) {
        return '<option value="' + x + '"' + (status === x ? ' selected' : '') + '>' + x + '</option>';
      }).join('') +
      '</select></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' +
      fg('根本死因类别', '<select id="dccRootCat" style="' + inputCss + '"' + dis +
        ' onchange="deathCauseCodeChangeRootCat()">' + rootCatOptions(vRootCat) + '</select>', true) +
      /* 只有根本死因类别 = 肿瘤时，才需要并显示「根本死因编码」 */
      '<div id="dccRootWrap" style="display:' + (vRootCat === '肿瘤' ? '' : 'none') + '">' +
      fg('根本死因编码',
        '<select id="dccRoot" style="' + inputCss + '"' + codeDis + '>' +
        rootCodeOptionsHtml('肿瘤', vRootCode) + '</select>', true) +
      '</div>' +
      fg('直接死因',
        '<input id="dccDirect" style="' + inputCss + '" value="' + esc(vDirect) + '"' + dis +
        ' placeholder="填写直接死因，例：呼吸衰竭">', true) +
      '</div>' +
      fg('中介死因（选填，一行一条）',
        '<textarea id="dccMediateText" style="' + taCss + '"' + dis +
        ' placeholder="每行填写一条中介死因，例：脑转移瘤">' + esc(vMediateText) + '</textarea>') +
      fg('其他重要疾病（选填，一行一条）',
        '<textarea id="dccOtherText" style="' + taCss + '"' + dis +
        ' placeholder="每行填写一条其他重要疾病，例：高血压">' + esc(vOtherText) + '</textarea>') +
      fg('死因链原文（选填）', '<textarea id="dccChain" style="' + taCss + '"' + dis +
        ' placeholder="医生原始死因链文字，例：肺恶性肿瘤 → 呼吸衰竭">' + esc(vChain) + '</textarea>') +
      fg('编码员（自动填充）',
        '<input id="dccCoder" style="' + inputCss + ';background:#f5f7fa;color:#475569" value="' +
        esc(vCoder) + '" readonly title="系统自动填充当前登录用户">', false) +
      (status === '待审核'
        ? fg('驳回原因（点「驳回」时必填）', '<textarea id="dccRejectReason" style="' + taCss + '" placeholder="审核驳回须填写原因">' + esc(vReject) + '</textarea>')
        : '') +
      /* —— 肿瘤相关死亡判定（T1/T2/T7/T8/T12；判定字段挂在死亡主记录上）—— */
      '<div style="margin-top:6px;padding:12px 12px 4px;background:#f8fbff;border:1px solid #d8e6fb;border-radius:8px">' +
      '<div style="font-weight:600;font-size:13px;color:#1d4ed8;margin-bottom:8px">肿瘤相关死亡判定</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' +
      fg('判定结果', '<select id="dccJudgement" style="' + inputCss + '"' + dis + '>' +
        opt(JUDGE_RESULTS, vJudgement, '未判定') + '</select>') +
      fg('判定依据', '<select id="dccJudgeBasis" style="' + inputCss + '"' + dis + '>' +
        dictOptions('judgeBasis', vJudgeBasis, '请选择判定依据') + '</select>') +
      fg('判定方式', '<input style="' + inputCss + ';background:#f5f7fa;color:#475569" value="' +
        esc(row.judgeMethod || '自动判定') + '" readonly title="结果或依据由人工改动时自动置为「人工标记」">', false) +
      fg('规则版本', '<input style="' + inputCss + ';background:#f5f7fa;color:#475569" value="' +
        esc(row.judgeRuleVer || '-') + '" readonly title="产出本判定时生效的规则版本（T2，历史不回刷）">', false) +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 10px;font-size:12px;color:#475569">' +
      '<span>关联死亡事件主记录：</span>' + linkBadge(row.judgeLinkState) +
      '<span style="color:#94a3b8">（按报告卡编号自动关联；待关联记录请在匹配池回写后自动生成判定）</span></div>' +
      '</div>' +
      '<div style="margin-top:4px;padding:10px 12px;background:#f8fafc;border:1px solid #e8eef4;border-radius:6px;font-size:12px;color:#64748b;line-height:1.7">' +
      '死因ID：<b>' + esc(rec.causeId) + '</b>　·　死亡ID（关联键）：<b>' + esc(cardId) + '</b><br>' +
      '修改时间：<b>' + esc(rec.updateTime || rec.createTime || '-') + '</b>' +
      (rec.rejectReason && status === '待修改' ? '<br><span style="color:#b42335">驳回原因：' + esc(rec.rejectReason) + '</span>' : '') +
      '</div>' +
      dccLogHtml(rec);

    var btns = '<button class="btn btn-ghost btn-sm" onclick="this.closest(\'.fu-modal-mask\').remove()">关闭</button>';
    if (status === '待修改') {
      // 待修改：可重新保存并归档
      btns += '<button class="btn btn-primary btn-sm" onclick="deathCauseCodeSave(\'' + esc(cardId) + '\',true)">保存并归档</button>';
    } else {
      // 已归档：可驳回或进入更正
      btns += rec.correcting
        ? '<button class="btn btn-primary btn-sm" onclick="deathCauseCodeSave(\'' + esc(cardId) + '\',false)">保存更正</button>'
        : '<button class="btn btn-danger btn-sm" onclick="deathCauseCodeReject(\'' + esc(cardId) + '\')">标记待修改</button>' +
          '<button class="btn btn-outline btn-sm" onclick="deathCauseCodeCorrect(\'' + esc(cardId) + '\')">更正</button>';
    }

    document.querySelectorAll('.fu-modal-mask,.cd-overlay').forEach(function (el) { el.remove(); });
    document.body.insertAdjacentHTML('beforeend',
      '<div class="fu-modal-mask" onclick="if(event.target===this)this.remove()"><div class="fu-modal" style="width:min(820px,96vw)">' +
      '<div class="fu-modal-h"><span>标准化死因编码 · ' + esc(cardId) + '（' + esc(row.name || '') + '）</span>' +
      '<span class="cd-close" onclick="this.closest(\'.fu-modal-mask\').remove()">×</span></div>' +
      '<div class="fu-modal-b" style="max-height:64vh;overflow:auto">' + body + '</div>' +
      '<div class="fu-modal-f">' + btns + '</div>' +
      '</div></div>');
      var el2 = document.querySelector('.fu-modal-mask');
      if (!el2) { alert('死因编码弹窗渲染失败，请刷新页面后重试。'); }
    } catch (e) {
      alert('死因编码弹窗打开失败：\n' + (e && e.message ? e.message : e));
      if (window.console) console.error('[deathCauseCodeDetail]', e);
    }
  };

  /* 修改留痕（简洁版）：一行一条 = 时间 · 动作 · 操作人；变更详情悬停可见 */
  function dccLogHtml(rec) {
    if (!rec.editLog || !rec.editLog.length) {
      return '<div style="margin-top:10px;font-size:12px;color:#98a2b3">暂无修改记录</div>';
    }
    var items = rec.editLog.slice().reverse().map(function (l) {
      var tip = (l.before || l.after)
        ? '变更：' + (l.before || '空') + ' → ' + (l.after || '空')
        : '';
      var dot = '#3b82f6';
      if (l.action && l.action.indexOf('驳回') >= 0) dot = '#ef4444';
      else if (l.action && (l.action.indexOf('归档') >= 0 || l.action.indexOf('通过') >= 0)) dot = '#22c55e';
      return '<div title="' + esc(tip) + '" style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:12px;color:#475569">' +
        '<span style="width:6px;height:6px;border-radius:50%;background:' + dot + ';flex:0 0 auto"></span>' +
        '<span style="color:#94a3b8;flex:0 0 auto">' + esc(l.time) + '</span>' +
        '<span style="font-weight:600;flex:0 0 auto">' + esc(l.action) + '</span>' +
        '<span style="color:#64748b">' + esc(l.operator) + '</span>' +
        '</div>';
    }).join('');
    return '<details style="margin-top:10px" open><summary style="cursor:pointer;font-size:12px;color:#1d4ed8;font-weight:600">' +
      '修改记录（' + rec.editLog.length + '）</summary>' +
      '<div style="margin-top:4px;max-height:120px;overflow:auto">' + items + '</div></details>';
  }

  window.deathCauseCodeSave = function (cardId, submit) {
    var rec = dccGetOrInit(cardId, followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; }));
    var form = dccReadForm(cardId);
    var err = dccValidate(form);
    if (err) { toast(err, 'error'); return; }
    var before = (rec.rootCat || '') + '/' + rec.rootCode + '/' + rec.directCode + '/' + (rec.chainText || '');
    rec.rootCat = form.rootCat;
    rec.rootCode = form.rootCode; rec.rootName = form.rootName;
    rec.directCode = form.directCode; rec.directName = form.directName;
    rec.mediate = form.mediate; rec.other = form.other;
    rec.chainText = form.chainText;
    rec.coder = form.coder || currentCoder();
    rec.updateTime = nowStr();
    // 判定（T7）：结果/依据相对进入弹窗时发生变化 → 判定方式强制置「人工标记」
    var jOrig = window.__dccJudgeOrig || {};
    var judgeChanged = (form.judgement !== (jOrig.judgement || '')) ||
      (form.judgeBasis !== (jOrig.judgeBasis || ''));
    rec.judgement = form.judgement;
    rec.judgeBasis = form.judgeBasis;
    if (judgeChanged) {
      rec.judgeMethod = '人工标记';
      if (rec.judgeLinkState !== '已关联') rec.judgeLinkState = '已关联';
      dccLog(rec, '人工改判', (jOrig.judgement || '—') + '/' + judgeDictName(jOrig.judgeBasis, 'judgeBasis'),
        rec.judgement + '/' + judgeDictName(rec.judgeBasis, 'judgeBasis'));
    }
    var wasCorrecting = rec.correcting;
    // 优先采用弹窗里选择的审核状态；点「提交审核」时强制为待审核
    if (form.auditStatus) rec.auditStatus = form.auditStatus;
    if (submit) { rec.auditStatus = '已归档'; rec.rejectReason = ''; }
    if (wasCorrecting) { rec.correcting = false; rec.auditStatus = form.auditStatus || '已归档'; }
    var after = rec.rootCat + '/' + rec.rootCode + '/' + rec.directCode + '/' + (rec.chainText || '');
    var action = submit ? '保存并归档' : (wasCorrecting ? '保存更正' : '保存');
    dccLog(rec, action, before, after);
    dccWriteBack(cardId, rec);
    document.querySelectorAll('.fu-modal-mask').forEach(function (el) { el.remove(); });
    toast(submit ? '已保存并归档' : (wasCorrecting ? '已保存更正（保留修改前后内容）' : '已保存编码'));
    renderPage('death-info');
  };

  /* 列表行内：提交审核（待编码 / 待修改 → 待审核） */
  window.deathCauseCodeSubmitRow = function (cardId) {
    var row = followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; });
    if (!row) { toast('未找到记录', 'error'); return; }
    var rec = dccGetOrInit(cardId, row);
    // 校验必填：直接死因必填；肿瘤类别必须选编码
    if (rec.rootCat === '肿瘤' && !rec.rootCode) {
      toast('根本死因为肿瘤，请先在「死因编码」中补全编码', 'error');
      deathCauseCodeDetail(cardId);
      return;
    }
    if (!rec.directName) {
      toast('直接死因必填，请先在「死因编码」中填写', 'error');
      deathCauseCodeDetail(cardId);
      return;
    }
    rec.auditStatus = '已归档';
    rec.rejectReason = '';
    rec.updateTime = nowStr();
    dccLog(rec, '归档', '', '已归档');
    dccWriteBack(cardId, rec);
    toast('已提交审核');
    renderPage('death-info');
  };

  /* 列表行内：驳回（弹框填写原因） */
  window.deathCauseCodeRejectRow = function (cardId) {
    var row = followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; });
    if (!row) { toast('未找到记录', 'error'); return; }
    var rec = dccGetOrInit(cardId, row);
    document.querySelectorAll('.dcc-reject-mask').forEach(function (el) { el.remove(); });
    document.body.insertAdjacentHTML('beforeend',
      '<div class="dcc-reject-mask fu-modal-mask" style="z-index:300" onclick="if(event.target===this)this.remove()">' +
      '<div class="fu-modal" style="width:min(460px,92vw)">' +
      '<div class="fu-modal-h"><span>审核驳回 · ' + esc(cardId) + '</span>' +
      '<span class="cd-close" onclick="this.closest(\'.dcc-reject-mask\').remove()">×</span></div>' +
      '<div class="fu-modal-b">' +
      '<div style="font-size:13px;color:#64748b;margin-bottom:8px">驳回须填写原因，将退回编码员修改</div>' +
      '<textarea id="dccRowRejectReason" style="width:100%;box-sizing:border-box;height:80px;padding:8px;' +
      'border:1px solid #dbe3ec;border-radius:6px;font-size:13px" placeholder="例：死因链顺序与病历依据不符，请补充中介死因"></textarea>' +
      '</div>' +
      '<div class="fu-modal-f">' +
      '<button class="btn btn-ghost btn-sm" onclick="this.closest(\'.dcc-reject-mask\').remove()">取消</button>' +
      '<button class="btn btn-danger btn-sm" onclick="deathCauseCodeRejectDo(\'' + esc(cardId) + '\')">确认驳回</button>' +
      '</div></div></div>');
  };

  window.deathCauseCodeRejectDo = function (cardId) {
    var el = document.getElementById('dccRowRejectReason');
    var reason = el ? String(el.value || '').trim() : '';
    if (!reason) { toast('驳回须填写原因', 'error'); return; }
    var rec = dccGetOrInit(cardId, followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; }));
    rec.rejectReason = reason;
    rec.auditStatus = '待修改';
    rec.updateTime = nowStr();
    dccLog(rec, '标记待修改', '已归档', '待修改：' + reason);
    dccWriteBack(cardId, rec);
    document.querySelectorAll('.dcc-reject-mask,.fu-modal-mask').forEach(function (x) { x.remove(); });
    toast('待修改，退回编码员修改');
    renderPage('death-info');
  };

  window.deathCauseCodeApprove = function (cardId) {
    var rec = dccGetOrInit(cardId, followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; }));
    rec.auditStatus = '已归档';
    rec.updateTime = nowStr();
    dccLog(rec, '归档', '', '已归档');
    dccWriteBack(cardId, rec);
    document.querySelectorAll('.fu-modal-mask').forEach(function (el) { el.remove(); });
    toast('已归档');
    renderPage('death-info');
  };

  window.deathCauseCodeReject = function (cardId) {
    var rec = dccGetOrInit(cardId, followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; }));
    var el = document.getElementById('dccRejectReason');
    var reason = el ? String(el.value || '').trim() : '';
    if (!reason) { toast('驳回须填写原因', 'error'); return; }
    rec.rejectReason = reason;
    rec.auditStatus = '待修改';
    rec.updateTime = nowStr();
    dccLog(rec, '标记待修改', '已归档', '待修改：' + reason);
    dccWriteBack(cardId, rec);
    document.querySelectorAll('.fu-modal-mask').forEach(function (el) { el.remove(); });
    toast('待修改，退回编码员修改');
    renderPage('death-info');
  };

  window.deathCauseCodeArchive = function (cardId) {
    var rec = dccGetOrInit(cardId, followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; }));
    rec.auditStatus = '已归档';
    rec.updateTime = nowStr();
    dccLog(rec, '归档', '待审核', '已归档');
    dccWriteBack(cardId, rec);
    document.querySelectorAll('.fu-modal-mask').forEach(function (el) { el.remove(); });
    toast('已归档，可进入统计与导出');
    renderPage('death-info');
  };

  window.deathCauseCodeCorrect = function (cardId) {
    var rec = dccGetOrInit(cardId, followStore().find(function (f) { return f.id === cardId || f.reportCardId === cardId; }));
    rec.correcting = true;
    dccLog(rec, '管理员更正', '已归档（原记录保留）', '进入更正编辑');
    window.deathCauseCodeDetail(cardId);
    toast('已进入管理员更正模式，保存后保留修改前后内容与修改人时间');
  };

  // ==================== 外部死因匹配（死亡信息列表内视图） ====================
  window.renderDeathCause = function () {
    var st = window.deathCauseState;
    var poolAll = liveCausePool();
    var unmatched = poolAll.filter(function (r) { return r.matchStatus === '未匹配'; }).length;
    var rows = poolAll.filter(function (r) {
      if (st.validation && r.validation !== st.validation) return false;
      if (st.sourceType && r.sourceType !== st.sourceType) return false;
      if (st.matchStatus && r.matchStatus !== st.matchStatus) return false;
      if (st.keyword && [r.mid, r.name, r.idNo, r.linkedCardId].join(' ').indexOf(st.keyword) < 0) return false;
      return true;
    });

    var tableRows = rows.map(function (r, i) {
      return '<tr><td class="num">' + (i + 1) + '</td>' +
        '<td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="deathCauseDetail(\'' + esc(r.mid) + '\')">' + esc(r.mid) + '</a></td>' +
        '<td class="code">' + badge(r.existStatus === '存在' ? '库内存在' : '库内不存在', r.existStatus === '存在' ? 'success' : 'muted') + '</td>' +
        '<td class="code">' + matchBadge(r.matchStatus) + '</td>' +
        '<td class="txt">' + esc(r.name) + '</td><td class="txt">' + esc(r.idNo) + '</td><td class="code">' + esc(r.sex) + '</td>' +
        '<td class="code">' + esc(r.deathDate) + '</td><td class="txt">' + esc(r.cause) + '</td><td class="txt">' + esc(r.causeIcd) + '</td>' +
        '<td class="txt">' + esc(r.place) + '</td><td class="txt">' + esc(r.sourceType) + '</td>' +
        '<td class="txt">' + (r.linkedCardId
          ? '<a href="javascript:void(0)" style="color:var(--primary)" onclick="openReportCardFromBiz(\'' + esc(r.linkedCardId) + '\')">' + esc(r.linkedCardId) + '</a>'
          : '-') + '</td>' +
        '<td class="code">' + esc(r.importTime.slice(0, 10)) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        (r.matchStatus === '未匹配'
          ? '<button class="btn btn-primary btn-xs" onclick="deathCauseMatchOne(\'' + esc(r.mid) + '\')">匹配回写</button> '
          : '<button class="btn btn-ghost btn-xs" onclick="jumpToDeathByCard(\'' + esc(r.linkedCardId || '') + '\')">死亡列表</button> ') +
        '<button class="btn btn-ghost btn-xs" onclick="deathCauseDetail(\'' + esc(r.mid) + '\')">详情</button>' +
        '</td></tr>';
    }).join('') || '<tr><td colspan="15" style="text-align:center;padding:36px;color:#98a3b8">暂无外部死因数据。请先在「死因登记」上传或录入。</td></tr>';

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="closeDeathCauseView()">返回列表</button>' +
      '<button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')">导出Excel</button>' +
      '<button class="btn btn-primary btn-sm" onclick="deathCauseMatchBatch()">匹配更新' +
      (unmatched ? '（' + unmatched + '）' : '') + '</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>' + region() + '</div>' +
      '<div class="form-group"><label>校验状态</label><select onchange="deathCauseState.validation=this.value;renderPage(\'death-info\')">' +
      opt(['通过', '警告', '错误'], st.validation, '全部') + '</select></div>' +
      '<div class="form-group"><label>来源类型</label><select onchange="deathCauseState.sourceType=this.value;renderPage(\'death-info\')">' +
      opt(['死因上传', '批量导入', '接口', '单条登记'], st.sourceType, '全部') + '</select></div>' +
      '<div class="form-group"><label>匹配状态</label><select onchange="deathCauseState.matchStatus=this.value;renderPage(\'death-info\')">' +
      opt(['未匹配', '已匹配'], st.matchStatus, '全部') + '</select></div>' +
      '<div class="form-group"><label>日期类型</label><select><option>导入日期</option><option>死亡日期</option></select></div>' +
      '<div class="form-group date-group"><label>日期区间</label>' + dateRange('dr_death_cause', '', '') + '</div>' +
      '<div class="form-group search-group"><label>检索</label>' +
      '<input type="text" placeholder="死因编号 / 姓名 / 身份证号" value="' + esc(st.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\'){deathCauseState.keyword=this.value;renderPage(\'death-info\')}"></div>' +
      '<div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="deathCauseState={validation:\'\',sourceType:\'\',matchStatus:\'\',keyword:\'\'};renderPage(\'death-info\')">重置</button></div>' +
      '</div>' +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">共 ' + rows.length + ' 条外部死因</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1300px"><thead><tr>' +
      '<th class="num">序号</th><th class="txt">死因编号</th><th class="code">存在状态</th><th class="code">匹配状态</th><th class="txt">姓名</th><th class="txt">身份证号</th><th class="code">性别</th>' +
      '<th class="code">死亡日期</th><th class="txt">根本死因</th><th class="txt">死因ICD</th><th class="txt">死亡地点</th><th class="txt">来源类型</th><th class="txt">关联报告卡</th><th class="code">导入日期</th>' +
      '<th class="sticky-col" style="width:180px">操作</th></tr></thead><tbody>' + tableRows + '</tbody></table></div></div></div>';
  };

  window.deathCauseDetail = function (mid) {
    var r = seedCausePool().find(function (x) { return x.mid === mid; });
    if (!r) return;
    var link = r.linkedCardId
      ? '<button class="btn btn-ghost btn-xs" onclick="openReportCardFromBiz(\'' + esc(r.linkedCardId) + '\')">' + esc(r.linkedCardId) + '</button>'
      : '<span style="color:#98a2b3">尚未匹配报告卡</span>';
    document.querySelectorAll('.fu-modal-mask,.cd-overlay').forEach(function (el) { el.remove(); });
    document.body.insertAdjacentHTML('beforeend',
      '<div class="fu-modal-mask" onclick="if(event.target===this)this.remove()"><div class="fu-modal" style="width:min(720px,96vw)">' +
      '<div class="fu-modal-h"><span>死因详情 · ' + esc(r.mid) + '</span><span class="cd-close" onclick="this.closest(\'.fu-modal-mask\').remove()">×</span></div>' +
      '<div class="fu-modal-b">' +
      '<div style="margin-bottom:12px">' + valBadge(r.validation) + ' ' + matchBadge(r.matchStatus) +
      ' ' + badge(r.existStatus === '存在' ? '库内存在' : '库内不存在', r.existStatus === '存在' ? 'success' : 'muted') + '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
      [['姓名', r.name], ['身份证号', r.idNo], ['死亡日期', r.deathDate], ['根本死因', r.cause],
        ['死因ICD', r.causeIcd], ['死亡地点', r.place], ['来源', r.sourceType], ['导入时间', r.importTime],
        ['关联报告卡', '']].map(function (f, i) {
        if (i === 8) {
          return '<div style="grid-column:1/-1;background:#f8fafc;border:1px solid #eef2f7;border-radius:6px;padding:10px 12px">' +
            '<div style="font-size:12px;color:#64748b;margin-bottom:4px">关联报告卡</div><div>' + link + '</div></div>';
        }
        return '<div style="background:#f8fafc;border:1px solid #eef2f7;border-radius:6px;padding:10px 12px">' +
          '<div style="font-size:12px;color:#64748b;margin-bottom:4px">' + esc(f[0]) + '</div>' +
          '<div style="font-weight:600;font-size:13px">' + esc(f[1]) + '</div></div>';
      }).join('') +
      '</div></div><div class="fu-modal-f">' +
      '<button class="btn btn-ghost btn-sm" onclick="this.closest(\'.fu-modal-mask\').remove()">关闭</button>' +
      (r.matchStatus === '未匹配'
        ? '<button class="btn btn-primary btn-sm" onclick="this.closest(\'.fu-modal-mask\').remove();deathCauseMatchOne(\'' + esc(r.mid) + '\')">匹配更新</button>'
        : '<button class="btn btn-outline btn-sm" onclick="this.closest(\'.fu-modal-mask\').remove();jumpToDeathByCard(\'' + esc(r.linkedCardId || '') + '\')">死亡信息列表</button>') +
      '</div></div></div>');
  };

  window.deathCauseMatchOne = function (mid) {
    var cause = seedCausePool().find(function (x) { return x.mid === mid; });
    if (!cause || cause.matchStatus === '已匹配') { toast('已匹配或不存在'); return; }
    var res = applyCauseToFollowup(cause);
    if (!res.ok) { toast('匹配失败：' + res.reason, 'error'); return; }
    toast('已匹配并回写随访，可在死亡信息列表查看：' + res.cardId);
    renderPage('death-info');
  };

  window.deathCauseMatchBatch = function () {
    var list = liveCausePool().filter(function (r) { return r.matchStatus === '未匹配'; });
    if (!list.length) { toast('没有未匹配记录'); return; }
    showConfirm('匹配更新', '将对 ' + list.length + ' 条未匹配死因按身份证精确匹配并回写随访？', function () {
      var ok = 0, fail = 0;
      list.forEach(function (c) {
        if (applyCauseToFollowup(c).ok) ok++; else fail++;
      });
      toast('匹配完成：成功 ' + ok + '，失败 ' + fail + (ok ? '。回写记录已在死亡信息列表可见' : ''));
      window.deathInfoState.view = 'list';
      renderPage('death-info');
    });
  };

  function applyCauseToFollowup(cause) {
    // 1) 已有随访记录：按身份证回写
    var hit = followStore().find(function (f) { return f.idNo === cause.idNo; });
    if (hit) {
      if (cause.name && hit.name && cause.name !== hit.name) {
        return { ok: false, reason: '姓名与随访记录不一致' };
      }
      hit.status = '死亡';
      hit.voided = false;
      hit.lastContact = cause.lastContact || cause.deathDate;
      hit.deathDate = cause.deathDate;
      hit.cause = cause.cause === '肿瘤' ? ((hit.site || '') + '恶性肿瘤') : cause.cause;
      hit.causeIcd = cause.causeIcd;
      hit.place = cause.place;
      hit.source = '死因回写';
      hit.checkStatus = '未校验';
      cause.matchStatus = '已匹配';
      cause.linkedCardId = hit.reportCardId || hit.id;
      cause.existStatus = '存在';
      syncArchive();
      return { ok: true, cardId: hit.id };
    }
    // 2) 报告卡库精确匹配后新建随访死亡记录
    if ((!window.reportCardListData || !window.reportCardListData.length) && typeof renderReportCardList === 'function') {
      try { renderReportCardList(); } catch (e) { /* ignore */ }
    }
    var cards = window.reportCardListData || [];
    var matched = cards.filter(function (c) { return c.idNo === cause.idNo; });
    if (!matched.length) return { ok: false, reason: '报告卡库无此身份证' };
    if (cause.name && matched[0].name && cause.name !== matched[0].name) {
      return { ok: false, reason: '姓名与报告卡不一致' };
    }
    var card = matched[0];
    var rec = {
      id: card.id, reportCardId: card.id, name: card.name, sex: card.sex, birth: card.birth,
      idNo: card.idNo, diagDate: card.diagnosisDate, site: card.site, icd10: card.icd10,
      region: card.region, unit: card.reportUnit, doctor: card.doctor, reportDate: card.reportDate,
      cardType: (card.cardType || '').replace(/<[^>]+>/g, '').trim() || '原始卡',
      status: '死亡', voided: false, lastContact: cause.lastContact || cause.deathDate, deathDate: cause.deathDate,
      cause: cause.cause === '肿瘤' ? ((card.site || '') + '恶性肿瘤') : cause.cause,
      causeIcd: cause.causeIcd, place: cause.place, source: '死因回写', checkStatus: '未校验',
      event: '无', reporter: '系统'
    };
    followStore().push(rec);
    cause.matchStatus = '已匹配';
    cause.linkedCardId = card.id;
    cause.existStatus = '存在';
    syncArchive();
    return { ok: true, cardId: card.id };
  }

  // ---------- 跳转 ----------
  window.jumpToDeathByCard = function (cardId) {
    window.deathInfoState = window.deathInfoState || {};
    window.deathInfoState.view = 'list';
    window.deathInfoState.reportCardId = cardId || '';
    window.deathInfoState.keyword = cardId || '';
    navigateTo('death-info');
  };
  window.jumpToDeathCause = function () { openDeathCauseView(); };

  var _origNav = window.navigateTo;
  if (typeof _origNav === 'function') {
    window.navigateTo = function (id) {
      if (id === 'death-cause') {
        window.deathInfoState = window.deathInfoState || {};
        window.deathInfoState.view = 'cause';
        return _origNav('death-info');
      }
      if (id === 'death-info') {
        window.deathInfoState = window.deathInfoState || {};
        window.deathInfoState.view = 'list';
      }
      if (id === 'death-register') {
        window.deathRegFilters = window.deathRegFilters || {};
        window.deathRegFilters.view = 'list';
      }
      if (id === 'followup') {
        window.followupRecordState = window.followupRecordState || {};
        window.followupRecordState.view = 'list';
      }
      return _origNav(id);
    };
  }

  // 兼容：直接 renderPage('death-cause') 时并入死亡信息列表匹配视图
  var _origRender = window.renderPage;
  if (typeof _origRender === 'function') {
    window.renderPage = function (id) {
      if (id === 'death-cause') {
        window.deathInfoState = window.deathInfoState || {};
        window.deathInfoState.view = 'cause';
        id = 'death-info';
      }
      return _origRender(id);
    };
  }

  // 初始化
  seedRegQueue();
  seedCausePool();
})();

