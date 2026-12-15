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
  // 判定结果挂在死亡主记录上（沿用 causeCat 同层字段），不新建对象/表。
  /* 判定结果唯一取值（对外术语）。肿瘤相关性由「已判定 + 根本死因类别为肿瘤」共同确定，
     不再用「是/否」表达，见 isTumorRelated。 */
  var JUDGE_RESULTS = ['已判定', '待判定', '未判定'];
  var JUDGE_STATE_OPTIONS = ['已判定', '待判定', '未判定'];
  /* 归一化：兼容历史数据里残留的「是/否/待定」旧值 */
  function judgeStateOf(r) {
    var j = r && r.judgement;
    if (!j) return '未判定';
    if (j === '待判定' || j === '待定') return '待判定';
    return '已判定';
  }
  /* 取根本死因类别：主表字段优先，其次编码字典，最后死因文本兜底 */
  function rootCatOf(r) {
    if (!r) return '';
    if (r.causeCat) return r.causeCat;
    var rec = window.deathCauseCodeStore && window.deathCauseCodeStore[r.reportCardId || r.id];
    if (rec && rec.rootCat) return rec.rootCat;
    var byCode = rootCatOfCode(r.causeIcd);
    if (byCode) return byCode;
    return (r.cause === '死因不详') ? '死因不详' : '';
  }
  /* 肿瘤相关死亡：判定结果已判定，且根本死因类别为肿瘤 */
  function isTumorRelated(r) {
    if (judgeStateOf(r) !== '已判定') return false;
    return rootCatOf(r) === '肿瘤';
  }
  /* 判定时间：判定动作实际发生的时间。趋势按此分桶（统计「每月判定次数」），
     不再按死亡日期。历史记录没有独立判定时间时退化为修改时间 / 创建时间，
     保证老数据仍能落到某个时段，不会整批丢出趋势。 */
  function judgeTimeOf(r) {
    if (!r) return '';
    var t = r.judgeTime;
    if (!t) {
      var rec = window.deathCauseCodeStore && window.deathCauseCodeStore[r.reportCardId || r.id];
      t = rec && rec.judgeTime;
    }
    return String(t || r.updateTime || r.createTime || '');
  }
  function judgeBadge(v) {
    if (v === '已判定') return badge('已判定', 'success');
    if (v === '待判定') return badge('待判定', 'warning');
    return badge('未判定', 'danger');
  }
  // 列表「判定结果」列按三态显示（与筛选口径一致）：已判定 / 未判定 / 待判定
  function judgeStateBadge(r) {
    var s = judgeStateOf(r);
    if (s === '已判定') return badge('已判定', 'success');
    if (s === '待判定') return badge('待判定', 'warning');
    return badge('未判定', 'danger');
  }
  function judgeMethodBadge(v) {
    if (v === '人工标记') return '<span style="display:inline-block;padding:2px 9px;border-radius:10px;font-size:12px;font-weight:600;color:#1d4ed8;background:#e0ecff;border:1px solid #b6cdfb">人工标记</span>';
    if (!v || v === '自动判定') return '<span style="display:inline-block;padding:2px 9px;border-radius:10px;font-size:12px;font-weight:600;color:#334155;background:#f1f5f9;border:1px solid #dbe3ec">自动判定</span>';
    /* 字典新增的判定方式：原样展示，不归并到内置两项 */
    return '<span style="display:inline-block;padding:2px 9px;border-radius:10px;font-size:12px;font-weight:600;color:#6b21a8;background:#f5edff;border:1px solid #dcc7f7">' + esc(v) + '</span>';
  }
  /* 列表「规则版本」列：产出该判定时生效的版本（历史不回刷，故逐条展示原值）。
     与当前启用版本一致的用绿底，历史版本用灰底，便于一眼区分。 */
  function currentJudgeRuleVer() {
    var vs = (typeof judgeRuleVersions === 'function') ? judgeRuleVersions() : [];
    return vs.length ? vs[0] : '';
  }
  function judgeRuleBadge(v) {
    if (!v) return '<span style="color:#98a3b8">—</span>';
    var isCur = (String(v) === String(currentJudgeRuleVer()));
    return '<span style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;font-family:ui-monospace,monospace;' +
      (isCur
        ? 'color:#0f5132;background:#e7f6ec;border:1px solid #b9e2c8'
        : 'color:#64748b;background:#f4f6f9;border:1px solid #dde4ec') +
      '" title="产出本判定时生效的规则版本（版本切换不回刷历史判定）">' + esc(v) + '</span>';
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
    var judgement = (cat === '死因不详') ? '待判定'
      : (!cat) ? '未判定' : '已判定';
    var method = (h % 5 === 0) ? '人工标记' : '自动判定';
    var ruleVer = (h % 4 === 0) ? 'JR-2025.2' : 'JR-2026.1';
    var linkState = (!r.reportCardId || h % 9 === 0) ? '待关联' : '已关联';
    r.judgement = judgement; r.judgeMethod = method; r.judgeRuleVer = ruleVer;
    r.judgeLinkState = linkState;
    /* 判定时间取修改时间（没有则创建时间），即这批种子判定「产出」的时刻；
       趋势按判定时间分桶，因此每个时段=当月发生的判定次数 */
    r.judgeTime = r.judgeTime || r.updateTime || r.createTime || '';
    if (rec) {
      rec.judgement = judgement; rec.judgeMethod = method; rec.judgeRuleVer = ruleVer;
      rec.judgeLinkState = linkState;
      rec.judgeTime = r.judgeTime;
    }
  }
  var JUDGE_METHODS = ['自动判定', '人工标记'];
  /* 判定方式可选项：内置两项恒在（业务基准口径），再并入字典 kind='judgeMethod' 的启用项名称 */
  function judgeMethodOptions() {
    var out = JUDGE_METHODS.slice();
    (typeof DB_CT_DICT !== 'undefined' ? DB_CT_DICT : []).forEach(function (d) {
      if (d.kind !== 'judgeMethod' || !d.name) return;
      var m = window.deathCodeDictMeta && window.deathCodeDictMeta['judgeMethod:' + d.code];
      if (m && m.enabled === false) return;
      if (out.indexOf(d.name) >= 0) return;
      out.push(d.name);
    });
    return out;
  }
  // 生效规则版本：引用编码字典 kind='judgeRule'，列表筛选 T2 取启用版本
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
  // 判定筛选（列表/统计/导出/趋势共用，口径一致）
  function judgePass(r, st) {
    if (st.judgement && judgeStateOf(r) !== st.judgement) return false;
    if (st.judgeMethod && (r.judgeMethod || '') !== st.judgeMethod) return false;
    if (st.judgeRuleVer && (r.judgeRuleVer || '') !== st.judgeRuleVer) return false;
    if (st.judgeLink && (r.judgeLinkState || '') !== st.judgeLink) return false;
    return true;
  }
  /* 日期区间筛选：按「日期类型」取字段（死亡日期 / 最后接触日期），闭区间；未选日期区间时不过滤 */
  function dccDatePass(r, st) {
    if (!st.dateStart && !st.dateEnd) return true;
    var field = (st.dateType === '最后接触日期') ? 'lastContact' : 'deathDate';
    var v = String(r[field] || '');
    if (!v) return false;
    if (st.dateStart && v < st.dateStart) return false;
    if (st.dateEnd && v > st.dateEnd) return false;
    return true;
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
  // 地区下拉（列表/统计共用同一 st.region；替代不回写状态的共享级联控件，避免死控件/重复入口）
  function dccRegionOptions(cur) {
    var m = {};
    deathLiveRows().forEach(function (r) { if (r.region) m[r.region] = 1; });
    return '<option value="">全部地区</option>' +
      Object.keys(m).sort().map(function (rg) {
        return '<option value="' + esc(rg) + '"' + (cur === rg ? ' selected' : '') + '>' + esc(rg) + '</option>';
      }).join('');
  }
  function dateRange(id, s, e) {
    return typeof renderDateRangePicker === 'function'
      ? renderDateRangePicker(id, s || '', e || '')
      : '<input type="date">';
  }
  /* 日期区间筛选：日期控件由 app.html 提供，选完回调把起止写进 deathInfoState 再重渲染
     （slim 版筛选条不含日期控件，本 hook 保留给其它页面的 dr_death_info 复用） */
  function dccRegisterDateHook() {
    if (typeof window.dateRangeChangeHooks !== 'object' || !window.dateRangeChangeHooks) window.dateRangeChangeHooks = {};
    window.dateRangeChangeHooks['dr_death_info'] = function () {
      var v = (typeof getDateRangeValue === 'function') ? getDateRangeValue('dr_death_info') : { start: '', end: '' };
      window.deathInfoState.dateStart = v.start || '';
      window.deathInfoState.dateEnd = v.end || '';
      renderPage('death-info');
    };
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
    }).join('') || '<tr><td colspan="15" style="text-align:center;padding:36px;color:#98a2b3">暂无临时数据，请从死亡信息列表点击「批量登记」上传　' +
      '<button class="btn btn-primary btn-xs" onclick="deathRegOpenImport()">选择文件</button></td></tr>';

    return '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px">' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1680px"><thead><tr>' +
      '<th style="width:36px"><input type="checkbox" onchange="deathRegToggleAll(this.checked)"></th>' +
      '<th class="code">校验状态</th><th class="code">存在状态</th><th class="txt">姓名</th><th class="txt">身份证号</th><th class="code">性别</th><th class="code">出生日期</th>' +
      '<th class="code">最后接触日期</th><th class="code">死亡日期</th><th class="txt">根本死因</th><th class="txt">死因ICD</th><th class="txt">死亡地点</th><th class="txt">报告单位</th><th class="code">上传时间</th><th class="txt">错误说明</th>' +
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
        cause: 'renderDeathCause', stats: 'renderDeathCodeStats', trend: 'renderDeathCodeTrend',
        heatmap: 'renderDeathCodeHeatmap', access: 'renderDeathCodeAccess', dict: 'renderDeathCodeDict',
        /* 死亡统计报表与分析报告（death-stats.js）：单页三页签，与本列表共用 dccCurrentRows 口径 */
        report: 'renderDeathStatsReport'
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
      // 根本死因类别
      if (st.rootCat) {
        var cat = r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
        if (cat !== st.rootCat) return false;
      }
      if (!judgePass(r, st)) return false;
      if (!dccDatePass(r, st)) return false;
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
        '<td class="code">' + judgeStateBadge(r) + '</td>' +
        '<td class="code">' + judgeMethodBadge(r.judgeMethod) + '</td>' +
        '<td class="txt">' + esc(r.cause) + '</td><td class="txt">' + esc(r.causeIcd || '-') + '</td>' +
        '<td class="txt">' + esc(r.directCause || '-') + '</td>' +
        '<td class="txt">' + esc(r.place || '-') + '</td><td class="num">' + esc(surMonths(r.diagDate, r.deathDate)) + '</td>' +
        '<td class="txt">' + esc(r.coder || '-') + '</td>' +
        '<td class="code">' + esc(r.updateTime || r.createTime || '-') + '</td>' +
        '<td class="code">' + judgeRuleBadge(r.judgeRuleVer) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        '<button class="btn btn-primary btn-xs" onclick="deathCauseCodeDetail(\'' + esc(r.id) + '\')">死因编码</button>' +
        '</td></tr>';
    }).join('') || '<tr><td colspan="20" style="text-align:center;padding:36px;color:#98a3b8">暂无死亡结局记录。可在随访中将结局改为「死亡」，或由外部死因匹配回写。</td></tr>';

    return filterHint +
      '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-outline btn-sm" onclick="downloadTemplate()">模板下载</button>' +
      '<button class="btn btn-import btn-sm" onclick="deathOpenBatchRegister()">批量登记</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'stats\';renderPage(\'death-info\')">分布统计</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'trend\';renderPage(\'death-info\')">判定趋势</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'report\';renderPage(\'death-info\')">统计报表</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'dict\';renderPage(\'death-info\')">编码字典</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'access\';renderPage(\'death-info\')">API</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      /* 与分布统计页共用同一套筛选条 */
      dccFilterBarHtml() +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">共 ' + rows.length + ' 条（随访结局=死亡 · 主表子集，非死因临时表）</div>' +
      '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px">' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:2300px"><thead><tr>' +
      '<th class="num">序号</th><th class="txt">报告卡编号</th><th class="txt">姓名</th><th class="code">性别</th><th class="num">年龄</th><th class="code">诊断日期</th><th class="txt">ICD10</th>' +
      '<th class="code">最后接触</th><th class="code">死亡日期</th><th class="code" style="min-width:78px">判定结果</th><th class="code" style="min-width:86px">判定方式</th><th class="txt">根本死因</th><th class="txt">死因ICD</th><th class="txt">直接死因</th><th class="txt">死亡地点</th><th class="num">生存月数</th>' +
      '<th class="txt">编码员</th><th class="code">修改时间</th><th class="code" style="min-width:96px">规则版本</th>' +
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
      // 根本死因类别
      if (st.rootCat) {
        var cat = r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
        if (cat !== st.rootCat) return false;
      }
      if (!judgePass(r, st)) return false;
      if (!dccDatePass(r, st)) return false;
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
      '死因链原文', '编码员', '判定结果', '判定方式', '规则版本', '关联状态',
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
        rec.chainText || '', r.coder || '',
        r.judgement || '', r.judgeMethod || '',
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
  /* 统计口径固定为「根本死因类别」汇总（原先的可切换统计维度已移除）。
     筛选条件仍由共用筛选条提供，与列表页保持同一套。 */
  /* 单条记录在某维度上的取值（与 dccStatDim 原口径完全一致） */
  function dccDimValue(r, dim) {
    var k = '';
    if (dim === 'rootCat') k = r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '未分类');
    else if (dim === 'direct') k = r.directCause || r.directCauseIcd || '未填写';
    else if (dim === 'rootCode') k = (r.causeIcd || '未编码') + ' ' + (r.cause || '');
    else if (dim === 'region') k = r.region || '未知区县';
    else if (dim === 'coder') k = r.coder || '未指定';
    return k || '未填写';
  }
  /* 取统计用的记录集：筛选统一由 dccCurrentRows 处理 */
  function dccStatRows() {
    return dccCurrentRows();
  }
  function dccStatDim(dim, officialOnly) {
    window.__dccSkipRegionFilter = (dim === 'region');
    /* 审核状态已移除（2026-11-26），统计口径不再按审核状态过滤，固定为「当前筛选条件下的全部记录」 */
    var rows = dccStatRows();
    var m = {}, pm = {}, total = rows.length;
    rows.forEach(function (r) {
      var k = dccDimValue(r, dim);
      m[k] = (m[k] || 0) + 1;
      if (isTumorRelated(r)) pm[k] = (pm[k] || 0) + 1;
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
    var rows = dccCurrentRows();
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
      if (isTumorRelated(r)) pm[k] = (pm[k] || 0) + 1;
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

  /* 共用筛选条：列表页与分布统计页使用同一套筛选条件，保证「筛出来的范围」与「统计的范围」完全一致。
     8 项：行政区划 / 判定结果 / 判定方式 / 规则版本 / 根本死因 / 日期类型 / 日期区间 / 检索
     （关联状态已按需求移除；字段 judgeLinkState 仍在数据层与详情页展示） */
  function dccFilterBarHtml(opts) {
    opts = opts || {};
    var st = window.deathInfoState || {};
    var withPager = opts.withPager !== false;
    dccRegisterDateHook();
    var html = '<div class="filter-toolbar">' +
      '<div class="form-group region-filter" style="min-width:170px"><label>行政区划</label>' +
      '<select onchange="deathInfoState.region=this.value;renderPage(\'death-info\')">' + dccRegionOptions(st.region) + '</select></div>' +
      '<div class="form-group"><label>判定结果</label><select onchange="deathInfoState.judgement=this.value;renderPage(\'death-info\')">' +
      opt(JUDGE_STATE_OPTIONS, st.judgement, '全部') + '</select></div>' +
      '<div class="form-group"><label>判定方式</label><select onchange="deathInfoState.judgeMethod=this.value;renderPage(\'death-info\')">' +
      opt(judgeMethodOptions(), st.judgeMethod, '全部') + '</select></div>' +
      '<div class="form-group"><label>规则版本</label><select onchange="deathInfoState.judgeRuleVer=this.value;renderPage(\'death-info\')">' +
      opt(judgeRuleVersions(), st.judgeRuleVer, '全部') + '</select></div>' +
      '<div class="form-group"><label>根本死因</label><select onchange="deathInfoState.rootCat=this.value;renderPage(\'death-info\')">' +
      ['', '肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'].map(function (c) {
        return '<option value="' + c + '"' + (st.rootCat === c ? ' selected' : '') + '>' + (c || '全部') + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-group"><label>日期类型</label><select onchange="deathInfoState.dateType=this.value;renderPage(\'death-info\')">' +
      ['死亡日期', '最后接触日期'].map(function (c) {
        return '<option value="' + c + '"' + (st.dateType === c ? ' selected' : '') + '>' + c + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-group date-group"><label>日期区间</label>' + dateRange('dr_death_info', st.dateStart, st.dateEnd) + '</div>' +
      '<div class="form-group search-group"><label>检索</label>' +
      '<input type="text" placeholder="报告卡号/姓名/身份证号/肿瘤病例号/根本死因/直接死因/编码员" value="' + esc(st.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\'){deathInfoState.keyword=this.value;renderPage(\'death-info\')}"></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoResetFilters()">重置</button>';
    if (opts.extraActions) html += opts.extraActions;
    if (withPager) html += '<button class="btn btn-outline btn-sm" onclick="deathCodeExport()">导出Excel</button>';
    html += '</div></div>';
    return html;
  }
  /* 重置所有筛选条件 */
  window.deathInfoResetFilters = function () {
    window.deathInfoState = {
      checkStatus: '', source: '', region: '', rootCat: '', coder: '',
      directCause: '', keyword: '', reportCardId: '',
      judgement: '', judgeMethod: '', judgeRuleVer: '', judgeLink: '',
      dateType: '死亡日期', dateStart: '', dateEnd: '',
      view: (window.deathInfoState || {}).view || 'list'
    };
    renderPage('death-info');
  };
  /* 编码员下拉已移除：编码员作为关键字在「检索」中搜索（filter 里仍保留 st.coder 兜底判断） */
  /* 分布统计页：分类统计表 + 表下直接嵌入根本死因分布热力图（不再单独成页/跳转）。 */
  function dccRenderStatsPage() {
    var dim = 'rootCat'; // 固定按根本死因类别汇总（统计维度选择器已移除）
    var officialOnly = false; // 统计口径固定为全量（已移除勾选框）
    var st = dccStatDim(dim, officialOnly);

    var expanded = window.deathCodeStatExpanded || {};
    /* 占比条：底色 = 该分类全部死亡例数，实色 = 其中判定肿瘤相关；0% 与 100% 一眼可分 */
    function pctBar(rate, pos, n, small) {
      var h = small ? 10 : 14;
      return '<div style="display:flex;align-items:center;gap:8px">' +
        '<div style="flex:1;background:#e8edf5;border-radius:4px;height:' + h + 'px;min-width:120px;overflow:hidden">' +
        '<div style="background:#0ea5e9;height:' + h + 'px;border-radius:4px;width:' + Math.max(0, Math.min(100, rate)) + '%"></div></div>' +
        '<span style="font-size:11.5px;color:#64748b;white-space:nowrap;min-width:52px;text-align:right">' +
        pos + ' / ' + n + '</span></div>';
    }
    var rows = st.list.map(function (it) {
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
        '<td>' + pctBar(it.rate, it.pos, it.n, false) + '</td></tr>';

      // 子行：展开后显示该类别下各编码
      if (isOpen) {
        var ch = dccStatChildren(dim, it.key, officialOnly);
        var subs = ch.list.map(function (c) {
          return '<tr style="background:#f8fbff">' +
            '<td class="txt" style="padding-left:34px;font-size:12px;color:#475569">' + esc(c.key) + '</td>' +
            '<td class="num" style="font-size:12px;color:#475569">' + c.n + '</td>' +
            '<td class="num" style="font-size:12px;color:#475569">' + c.pos + '</td>' +
            '<td class="num" style="font-size:12px;color:#94a3b8">' + (Math.round(c.rate * 10) / 10) + '%</td>' +
            '<td>' + pctBar(c.rate, c.pos, c.n, true) + '</td></tr>';
        }).join('') || '<tr style="background:#f8fbff"><td colspan="5" style="padding-left:34px;font-size:12px;color:#98a3b8">该分类下无编码明细</td></tr>';
        tr += subs;
      }
      return tr;
    }).join('') || '<tr><td colspan="5" style="text-align:center;padding:30px;color:#98a3b8">暂无可统计数据</td></tr>';

    var summaryPos = st.list.reduce(function (a, b) { return a + b.pos; }, 0);
    var bodyHtml = '<div class="table-wrap"><table class="data-table" style="margin:0"><thead><tr>' +
      '<th class="txt">分类</th><th class="num">总例数</th><th class="num">肿瘤相关例数</th>' +
      '<th class="num">肿瘤相关死亡率</th><th style="min-width:200px">肿瘤相关占比</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
      '</div></div>' +
      /* 只有一行：筛选条件（与列表页同一套） */
      '<div class="panel"><div class="panel-body">' +
      dccFilterBarHtml() +
      '<div style="margin:10px 0;font-size:13px;color:#64748b">当前范围：共 <b style="color:#1f2937">' + st.total +
      '</b> 例死亡 · 判定肿瘤相关 <b style="color:#1f2937">' + summaryPos + '</b> 例</div>' +
      bodyHtml +
      '<div style="margin-top:8px;font-size:12px;color:#94a3b8">口径：肿瘤相关死亡率 = 该类别内肿瘤相关死亡例数（已判定且根本死因类别为肿瘤）÷ 该类别全部死亡例数（构成比）。当前无人口基数，不按人口标化率计算。</div>' +
      '</div></div>' +
      /* 热力图直接跟在统计表下面，不再跳转独立页面 */
      dccHeatmapPanel();
  }
  window.renderDeathCodeStats = function () { return dccRenderStatsPage(); };

  /* ==================== 判定趋势（T11）：判定次数的月度趋势 ====================
     时间轴取「判定时间」（judgeTimeOf），不是死亡日期。每个时段统计的是
     该时段内发生的判定动作次数，按判定结果分层（已判定 / 待判定 / 未判定），
     并给出该时段肿瘤相关判定数占比。
     支持按地区、癌种限定范围；支持导出趋势数据 CSV。 */
  function dccTrendState() {
    window.deathCodeTrend = window.deathCodeTrend || { granularity: 'month', region: '', site: '', metric: 'count' };
    return window.deathCodeTrend;
  }
  function dccTrendBucket(dateStr, gran) {
    var s = String(dateStr || '');
    if (!/^\d{4}-\d{2}/.test(s)) return '';
    return gran === 'year' ? s.slice(0, 4) : s.slice(0, 7);
  }
  /* 趋势取数：忽略列表的判定结果筛选（趋势本身即按判定结果分层），
     仅按趋势自身的地区、癌种限定范围，保证分层数据完整。
     未判定记录尚未发生判定动作，不进判定次数统计。 */
  function dccTrendRows(ts) {
    return deathLiveRows().filter(function (r) {
      dccJudgeSeed(r);
      if (ts.region && r.region !== ts.region) return false;
      if (ts.site && String(r.site || '') !== ts.site) return false;
      if (judgeStateOf(r) === '未判定') return false;
      return !!dccTrendBucket(judgeTimeOf(r), ts.granularity);
    });
  }
  function dccTrendSeries(ts) {
    var rows = dccTrendRows(ts);
    var map = {};
    rows.forEach(function (r) {
      var k = dccTrendBucket(judgeTimeOf(r), ts.granularity);
      if (!map[k]) map[k] = { key: k, total: 0, yes: 0, no: 0, pending: 0, unjudged: 0, related: 0 };
      map[k].total++;
      var js = judgeStateOf(r);
      if (js === '已判定') map[k].yes++;
      else if (js === '待判定') map[k].pending++;
      else map[k].unjudged++;
      if (isTumorRelated(r)) map[k].related++;
    });
    var list = Object.keys(map).sort().map(function (k) {
      var it = map[k];
      /* 判定完成率：该时段判定动作中结果为「已判定」的占比 */
      it.rate = it.total ? (it.yes / it.total * 100) : 0;
      /* 肿瘤相关占比：该时段判定中判为肿瘤相关死亡的占比 */
      it.relatedRate = it.total ? (it.related / it.total * 100) : 0;
      return it;
    });
    return { list: list, rows: rows };
  }
  window.deathCodeTrendExport = function () {
    var ts = dccTrendState();
    var s = dccTrendSeries(ts);
    if (!s.list.length) { toast('当前范围无可导出的趋势数据', 'error'); return; }
    var head = ['时间', '判定次数', '已判定', '待判定', '未判定', '肿瘤相关判定数', '肿瘤相关占比(%)'];
    var data = [head].concat(s.list.map(function (it) {
      return [it.key, it.total, it.yes, it.pending, it.unjudged, it.related,
        (Math.round(it.relatedRate * 10) / 10)];
    }));
    var ok = dccDownload('判定次数趋势_' + dccDateStamp() + '.csv', dccToCsv(data));
    if (ok) {
      window.deathCodeExportLog = window.deathCodeExportLog || [];
      window.deathCodeExportLog.push({
        time: nowStr(), operator: '当前用户', count: s.list.length,
        filter: JSON.stringify({ trend: '判定趋势', granularity: ts.granularity, region: ts.region, site: ts.site })
      });
      toast('趋势数据已导出（' + s.list.length + ' 个时段）');
    }
  };
  /* ==================== 判定趋势分析报告（T11 延伸） ====================
     基于判定趋势视图当前的数据范围（时间粒度 / 地区 / 癌种）生成一份分析报告：
     总体情况 → 分时段明细 → 趋势特征与建议，可导出 Word 或打印存为 PDF。
     报告口径与趋势页完全一致，不另起一套筛选，避免「看到的图和拿到的报告对不上」。 */
  function dccTrendReportModel(ts, s) {
    var list = (s && s.list) || [];
    function sum(k) { return list.reduce(function (a, b) { return a + b[k]; }, 0); }
    var total = sum('total'), yes = sum('yes'), no = sum('no'), pending = sum('pending'), unjudged = sum('unjudged');
    var related = sum('related');
    var rate = total ? yes / total * 100 : 0;
    var relatedRate = total ? related / total * 100 : 0;
    var rated = list.filter(function (it) { return it.total > 0; });
    /* 判定量趋势看「判定次数」峰谷，完成率趋势看「已判定占比」峰谷 */
    var peak = rated.slice().sort(function (a, b) { return b.total - a.total; })[0] || null;
    var trough = rated.slice().sort(function (a, b) { return a.total - b.total; })[0] || null;
    var ratePeak = rated.slice().sort(function (a, b) { return b.rate - a.rate || b.total - a.total; })[0] || null;
    var rateTrough = rated.slice().sort(function (a, b) { return a.rate - b.rate || b.total - a.total; })[0] || null;
    var first = rated[0] || null, last = rated[rated.length - 1] || null;
    var change = (first && last && rated.length >= 2) ? (last.total - first.total) : null;
    var direction = change == null ? '' : (change > 0 ? '上升' : (change < 0 ? '下降' : '持平'));
    var avg = rated.length ? (total / rated.length) : 0;
    return {
      ts: ts, list: list, periods: list.length,
      total: total, yes: yes, no: no, pending: pending, unjudged: unjudged, related: related,
      rate: rate, relatedRate: relatedRate, avg: avg,
      granLabel: ts.granularity === 'year' ? '按年' : '按月',
      scopeLabel: (ts.region || '全部地区') + ' · ' + (ts.site || '全部癌种'),
      peak: peak, trough: trough, ratePeak: ratePeak, rateTrough: rateTrough,
      first: first, last: last, change: change, direction: direction
    };
  }

  function dccTrendReportConclusion(m) {
    var out = [];
    if (!m.periods) {
      out.push('当前筛选范围内没有判定记录，无法生成趋势结论。请放宽地区或癌种范围后重试。');
      return out;
    }
    out.push('本次分析覆盖 ' + m.periods + ' 个时段（' + m.granLabel + '，' + m.scopeLabel +
      '），累计判定 ' + m.total + ' 次，其中结果为「已判定」' + m.yes + ' 次、' +
      '「待判定」' + m.pending + ' 次、「未判定」' + m.unjudged + ' 次；' +
      '判定为肿瘤相关死亡 ' + m.related + ' 次，占全部判定 ' + m.relatedRate.toFixed(1) + '%；' +
      '时段平均判定量 ' + (Math.round(m.avg * 10) / 10) + ' 次/时段。');
    if (m.peak && m.trough && m.peak.key !== m.trough.key) {
      out.push('判定量峰谷：' + m.peak.key + ' 判定次数最多（' + m.peak.total + ' 次），' +
        m.trough.key + ' 最少（' + m.trough.total + ' 次），相差 ' + (m.peak.total - m.trough.total) + ' 次。');
    }
    if (m.ratePeak && m.rateTrough && m.ratePeak.key !== m.rateTrough.key) {
      out.push('判定完成率：' + m.ratePeak.key + ' 最高（' + m.ratePeak.rate.toFixed(1) + '%，' +
        m.ratePeak.total + ' 次判定中 ' + m.ratePeak.yes + ' 次已判定），' + m.rateTrough.key +
        ' 最低（' + m.rateTrough.rate.toFixed(1) + '%，' + m.rateTrough.total + ' 次判定中 ' +
        m.rateTrough.yes + ' 次已判定）。');
    }
    if (m.change != null) {
      out.push('判定量变化：' + m.first.key + ' 至 ' + m.last.key + '，判定次数由 ' + m.first.total +
        ' 次变为 ' + m.last.total + ' 次，' + (m.change >= 0 ? '增加 ' : '减少 ') +
        Math.abs(m.change) + ' 次，整体呈「' + m.direction + '」态势。' +
        (m.direction === '上升'
          ? '判定量上升多为集中复核或批量补录所致，建议核对当月判定记录与实际业务量是否匹配，避免为赶进度降低判定质量。'
          : (m.direction === '下降'
            ? '判定量下降需排查是否存在死亡记录积压未判定，建议核查当月新增死亡记录与判定完成情况。'
            : '判定量基本持平，判定工作节奏稳定。')));
    } else {
      out.push('趋势判断说明：当前范围内仅 ' + m.periods + ' 个时段（' + m.granLabel + '），不足以刻画时间趋势，' +
        '本报告只陈述当期构成。如需观察变化方向，请将时间粒度切为' +
        (m.ts.granularity === 'year' ? '「按月」' : '更细的粒度') + '，或放宽地区 / 癌种限定范围后重新生成。');
    }
    if (m.pending > 0) {
      out.push('待判定提示：仍有 ' + m.pending + ' 次判定结果为「待判定」（占 ' +
        (m.pending / m.total * 100).toFixed(1) + '%），未计入肿瘤相关判定。建议尽快完成人工复核，复核后重新生成本报告。');
    }
    var thin = m.list.filter(function (it) { return it.total > 0 && it.total < 5; });
    if (thin.length) {
      out.push('样本量提示：' + thin.slice(0, 3).map(function (it) { return it.key; }).join('、') +
        ' 等 ' + thin.length + ' 个时段判定次数不足 5 次，占比类指标受单次判定影响较大，解读时请结合次数判断，不宜直接比较高低。');
    }
    out.push('口径说明：时间轴取判定时间（判定动作发生时刻），每个时段统计该时段内发生的判定次数并按判定结果分层；' +
      '未判定记录尚未发生判定动作，不计入判定次数。肿瘤相关判定数 = 判定结果「已判定」且根本死因类别为肿瘤；' +
      '肿瘤相关占比 = 肿瘤相关判定数 ÷ 该时段判定次数（构成比），非人口标化率。');
    return out;
  }

  function dccTrendReportHtml(m) {
    var cell = 'style="border:1px solid #e5e7eb;padding:6px 10px"';
    var th = 'style="border:1px solid #e5e7eb;padding:6px 10px;background:#f8fafc;text-align:left"';
    var detail = m.list.map(function (it) {
      return '<tr><td ' + cell + '>' + esc(it.key) + '</td>' +
        '<td ' + cell + '>' + it.total + '</td>' +
        '<td ' + cell + '>' + it.yes + '</td>' +
        '<td ' + cell + '>' + it.pending + '</td>' +
        '<td ' + cell + '>' + it.unjudged + '</td>' +
        '<td ' + cell + '>' + it.related + '</td>' +
        '<td ' + cell + '>' + it.relatedRate.toFixed(1) + '%</td></tr>';
    }).join('') || '<tr><td colspan="7" ' + cell + ' style="text-align:center;color:#98a3b8">当前范围暂无数据</td></tr>';

    return '<div class="dcc-trend-doc" style="max-width:900px;margin:0 auto;background:#fff;padding:28px 34px">' +
      '<h1 style="text-align:center;font-size:20px;margin:0 0 16px">肿瘤相关死亡判定次数趋势分析报告</h1>' +
      '<div style="text-align:center;font-size:12.5px;color:#667085;margin-bottom:20px;line-height:1.9">' +
      '时间粒度：' + esc(m.granLabel) + '　｜　统计范围：' + esc(m.scopeLabel) + '<br>' +
      '生成时间：' + esc(nowStr()) + '　｜　时间轴：判定时间' +
      '</div>' +

      '<h2 style="font-size:15px;margin:18px 0 8px;border-left:3px solid #3b82f6;padding-left:8px">一、总体情况</h2>' +
      '<table style="width:100%;border-collapse:collapse;font-size:13px">' +
      '<tr><th ' + th + '>指标</th><th ' + th + '>数值</th><th ' + th + '>口径说明</th></tr>' +
      '<tr><td ' + cell + '>覆盖时段数</td><td ' + cell + '><b>' + m.periods + '</b></td><td ' + cell + '>' + esc(m.granLabel) + '分桶</td></tr>' +
      '<tr><td ' + cell + '>判定次数</td><td ' + cell + '><b>' + m.total + '</b></td><td ' + cell + '>范围内发生的判定动作次数</td></tr>' +
      '<tr><td ' + cell + '>已判定</td><td ' + cell + '><b>' + m.yes + '</b></td><td ' + cell + '>判定结果=已判定</td></tr>' +
      '<tr><td ' + cell + '>待判定</td><td ' + cell + '><b>' + m.pending + '</b></td><td ' + cell + '>待人工复核</td></tr>' +
      '<tr><td ' + cell + '>未判定</td><td ' + cell + '><b>' + (m.unjudged || 0) + '</b></td><td ' + cell + '>判定结果=未判定</td></tr>' +
      '<tr><td ' + cell + '>肿瘤相关判定数</td><td ' + cell + '><b>' + m.related + '</b></td><td ' + cell + '>已判定且根本死因类别为肿瘤</td></tr>' +
      '<tr><td ' + cell + '>区间肿瘤相关占比</td><td ' + cell + '><b>' + m.relatedRate.toFixed(1) + '%</b></td><td ' + cell + '>肿瘤相关判定数 ÷ 判定次数（构成比）</td></tr>' +
      '</table>' +

      '<h2 style="font-size:15px;margin:20px 0 8px;border-left:3px solid #3b82f6;padding-left:8px">二、分时段明细</h2>' +
      '<table style="width:100%;border-collapse:collapse;font-size:12.5px">' +
      '<thead><tr><th ' + th + '>时间</th><th ' + th + '>判定次数</th><th ' + th + '>已判定</th>' +
      '<th ' + th + '>待判定</th><th ' + th + '>未判定</th><th ' + th + '>肿瘤相关判定数</th>' +
      '<th ' + th + '>肿瘤相关占比</th></tr></thead>' +
      '<tbody>' + detail + '</tbody></table>' +

      '<h2 style="font-size:15px;margin:20px 0 8px;border-left:3px solid #3b82f6;padding-left:8px">三、趋势特征与建议</h2>' +
      '<ol style="font-size:13px;line-height:1.9;padding-left:20px">' +
      dccTrendReportConclusion(m).map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') +
      '</ol>' +

      '<div style="margin-top:22px;padding-top:12px;border-top:1px dashed #e5e7eb;font-size:11.5px;color:#94a3b8">' +
      '本报告由「死亡信息管理 ▸ 死亡信息列表 ▸ 判定趋势 ▸ 生成分析报告」基于判定动作记录自动生成，' +
      '口径与趋势页当前筛选范围一致。' +
      '</div></div>';
  }

  window.deathCodeTrendReport = function () {
    var ts = dccTrendState();
    var s = dccTrendSeries(ts);
    var m = dccTrendReportModel(ts, s);
    var body = dccTrendReportHtml(m);
    dccEnsureStyles();
    document.querySelectorAll('.dcc-trend-report-mask').forEach(function (el) { el.remove(); });
    var wrap = document.createElement('div');
    wrap.className = 'fu-modal-mask dcc-trend-report-mask';
    wrap.style.zIndex = '300';
    wrap.setAttribute('onclick', 'if(event.target===this)this.remove()');
    wrap.innerHTML = '<div class="fu-modal" style="width:min(980px,96vw)">' +
      '<div class="fu-modal-h"><span>判定趋势分析报告</span>' +
      '<span class="cd-close" onclick="this.closest(\'.dcc-trend-report-mask\').remove()">×</span></div>' +
      '<div class="fu-modal-b" style="max-height:72vh;overflow:auto;background:#f1f5f9;padding:12px">' + body + '</div>' +
      '<div class="fu-modal-f">' +
      '<button class="btn btn-ghost btn-sm" onclick="this.closest(\'.dcc-trend-report-mask\').remove()">关闭</button>' +
      '<button class="btn btn-outline btn-sm" onclick="deathCodeTrendReportExport(\'print\')">导出 PDF</button>' +
      '<button class="btn btn-primary btn-sm" onclick="deathCodeTrendReportExport(\'word\')">导出 Word</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    toast('判定趋势分析报告已生成');
  };

  window.deathCodeTrendReportExport = function (fmt) {
    var ts = dccTrendState();
    var m = dccTrendReportModel(ts, dccTrendSeries(ts));
    var html = dccTrendReportHtml(m);
    var base = '判定趋势分析报告_' + (ts.region || '全省') + '_' + dccDateStamp();
    var css = 'body{font-family:"Microsoft YaHei",sans-serif;margin:28px;color:#1f2937}' +
      'h1{font-size:20px}h2{font-size:15px}' +
      'table{width:100%;border-collapse:collapse;font-size:12.5px}td,th{border:1px solid #ccc;padding:6px 8px}' +
      'th{background:#f2f4f7}';
    if (fmt === 'word') {
      var docHtmlFull = '<html><head><meta charset="utf-8"><title>' + esc(base) + '</title>' +
        '<style>' + css + '</style></head><body>' + html + '</body></html>';
      if (dccDownload(base + '.doc', docHtmlFull, 'application/msword')) toast('已导出 Word：' + base + '.doc');
      return;
    }
    var w = window.open('', '_blank');
    if (!w) { toast('浏览器拦截了弹窗，请允许后重试', 'error'); return; }
    w.document.write('<html><head><meta charset="utf-8"><title>' + esc(base) + '</title><style>' + css +
      '@media print{@page{size:A4;margin:14mm}}</style></head><body>' + html +
      '<div style="margin-top:16px;font-size:12px;color:#b45309">打印提示：按 Ctrl+P → 目标选择「另存为 PDF」即可保存（本提示不会打印）</div>' +
      '</body></html>');
    w.document.close();
    setTimeout(function () { try { w.print(); } catch (e) {} }, 400);
  };

  window.renderDeathCodeTrend = function () {
    var ts = dccTrendState();
    var s = dccTrendSeries(ts);
    var list = s.list;
    var regions = {}, sites = {};
    deathLiveRows().forEach(function (r) {
      if (r.region) regions[r.region] = 1;
      if (r.site) sites[r.site] = 1;
    });
    function optSel(map, cur, allText) {
      return '<option value="">' + allText + '</option>' +
        Object.keys(map).sort().map(function (v) {
          return '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(v) + '</option>';
        }).join('');
    }
    var granSelect = '<div class="form-group"><label>时间粒度</label>' +
      '<select onchange="deathCodeTrend.granularity=this.value;renderPage(\'death-info\')">' +
      '<option value="month"' + (ts.granularity === 'month' ? ' selected' : '') + '>按月</option>' +
      '<option value="year"' + (ts.granularity === 'year' ? ' selected' : '') + '>按年</option></select></div>';
    /* 「图表」控制柱图形态（判定次数堆叠 / 肿瘤相关占比），不改变数据范围 */
    var metricSelect = '<div class="form-group"><label>图表</label>' +
      '<select onchange="deathCodeTrend.metric=this.value;renderPage(\'death-info\')">' +
      '<option value="count"' + (ts.metric === 'count' ? ' selected' : '') + '>判定次数（堆叠）</option>' +
      '<option value="rate"' + (ts.metric === 'rate' ? ' selected' : '') + '>肿瘤相关占比</option></select></div>';

    // 图表：横向时间轴上的柱状（判定次数=按判定结果堆叠；占比=单色柱）
    var maxCount = 1, maxRate = 1;
    list.forEach(function (it) {
      if (it.total > maxCount) maxCount = it.total;
      if (it.relatedRate > maxRate) maxRate = it.relatedRate;
    });
    var CHART_H = 180;
    var chart = list.length ? list.map(function (it) {
      var label = esc(it.key);
      var bar;
      if (ts.metric === 'rate') {
        var h = Math.round(it.relatedRate / 100 * CHART_H);
        bar = '<div style="width:100%;display:flex;flex-direction:column;justify-content:flex-end;height:' + CHART_H + 'px">' +
          '<div style="font-size:11px;color:#0ea5e9;text-align:center;margin-bottom:2px">' + (Math.round(it.relatedRate * 10) / 10) + '%</div>' +
          '<div style="background:#0ea5e9;border-radius:4px 4px 0 0;width:100%;height:' + h + 'px" title="肿瘤相关占比 ' + (Math.round(it.relatedRate * 10) / 10) + '%"></div>' +
          '</div>';
      } else {
        var hy = Math.round(it.yes / maxCount * CHART_H);
        var hn = Math.round(it.unjudged / maxCount * CHART_H);
        var hp = Math.round(it.pending / maxCount * CHART_H);
        bar = '<div style="width:100%;display:flex;flex-direction:column;justify-content:flex-end;height:' + CHART_H + 'px" title="' + label + '：已判定 ' + it.yes + ' / 未判定 ' + it.unjudged + ' / 待判定 ' + it.pending + '">' +
          '<div style="font-size:11px;color:#475569;text-align:center;margin-bottom:2px">' + it.total + '</div>' +
          (it.pending ? '<div style="background:#d97706;height:' + hp + 'px" title="待判定 ' + it.pending + '"></div>' : '') +
          (it.unjudged ? '<div style="background:#94a3b8;height:' + hn + 'px" title="未判定 ' + it.unjudged + '"></div>' : '') +
          (it.yes ? '<div style="background:#16a34a;height:' + hy + 'px;border-radius:4px 4px 0 0" title="已判定 ' + it.yes + '"></div>' : '') +
          '</div>';
      }
      return '<div style="flex:1;min-width:44px;max-width:90px;display:flex;flex-direction:column;align-items:center">' +
        bar +
        '<div style="font-size:11px;color:#64748b;margin-top:6px;white-space:nowrap;writing-mode:vertical-rl;text-orientation:mixed;height:52px">' + label + '</div>' +
        '</div>';
    }).join('') : '<div style="padding:50px;text-align:center;color:#98a3b8;width:100%">当前范围暂无趋势数据</div>';

    function legendItem(color, text) {
      return '<span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#475569">' +
        '<i style="display:inline-block;width:14px;height:14px;border-radius:3px;background:' + color + '"></i>' + text + '</span>';
    }
    var legend = ts.metric === 'rate'
      ? legendItem('#0ea5e9', '肿瘤相关占比（肿瘤相关判定数 ÷ 当期判定次数）')
      : legendItem('#16a34a', '已判定') + legendItem('#94a3b8', '未判定') + legendItem('#d97706', '待判定');

    var tableRows = list.map(function (it) {
      return '<tr><td class="code">' + esc(it.key) + '</td>' +
        '<td class="num">' + it.total + '</td>' +
        '<td class="num">' + it.yes + '</td>' +
        '<td class="num">' + it.pending + '</td>' +
        '<td class="num">' + it.unjudged + '</td>' +
        '<td class="num">' + it.related + '</td>' +
        '<td class="num">' + (Math.round(it.relatedRate * 10) / 10) + '%</td></tr>';
    }).join('') || '<tr><td colspan="7" style="text-align:center;padding:30px;color:#98a3b8">当前范围暂无趋势数据</td></tr>';

    var totalRelated = list.reduce(function (a, b) { return a + (b.related || 0); }, 0);
    var totalAll = list.reduce(function (a, b) { return a + b.total; }, 0);

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
      '<button class="btn btn-primary btn-sm" onclick="deathCodeTrendReport()">生成分析报告</button>' +
      '<button class="btn btn-outline btn-sm" onclick="deathCodeTrendExport()">导出趋势数据</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' + granSelect + metricSelect +
      '<div class="form-group"><label>地区</label>' +
      '<select onchange="deathCodeTrend.region=this.value;renderPage(\'death-info\')">' +
      optSel(regions, ts.region, '全部地区') + '</select></div>' +
      '<div class="form-group"><label>癌种</label>' +
      '<select onchange="deathCodeTrend.site=this.value;renderPage(\'death-info\')">' +
      optSel(sites, ts.site, '全部癌种') + '</select></div>' +
      '</div>' +
      '<div style="font-size:13px;color:#667085;margin-bottom:10px">判定次数月度趋势 · 共 <b>' + totalAll +
      '</b> 次判定，其中判定为肿瘤相关 <b>' + totalRelated + '</b> 次 · 时间轴按判定时间</div>' +
      '<div style="display:flex;align-items:flex-end;gap:8px;padding:10px 4px;border-bottom:1px solid #e2e8f0;overflow-x:auto">' +
      chart + '</div>' +
      '<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:10px 0 14px">' + legend + '</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0"><thead><tr>' +
      '<th class="code">时间</th><th class="num">判定次数</th><th class="num">已判定</th>' +
      '<th class="num">待判定</th><th class="num">未判定</th><th class="num">肿瘤相关判定数</th>' +
      '<th class="num">肿瘤相关占比</th>' +
      '</tr></thead><tbody>' + tableRows + '</tbody></table></div>' +
      '<div style="margin-top:8px;font-size:12px;color:#94a3b8">口径：时间轴取判定时间（判定动作发生时刻），每个时段统计该时段内发生的判定次数并按判定结果分层；未判定记录尚未发生判定动作，不计入判定次数。肿瘤相关判定数 = 已判定且根本死因类别为肿瘤；肿瘤相关占比 = 肿瘤相关判定数 ÷ 该时段判定次数（构成比）。</div>' +
      '</div></div>';
  };

  /* PRD F13：根本死因分布热力图面板。
     直接嵌在「分布统计」页的统计表下方，不再单独成页；取数与统计表同源（dccCurrentRows）。
     版式：肿瘤占大块——按具体部位（ICD-10 + 名称）细分成多列；心脑血管/呼吸/其他/死因不详各占窄列。
     行：只展示「当前选中的行政区划」一行；未选区划时合并成一行「全部地区」，
     不再平铺全区县（对照明细请回列表按区划筛选）。 */
  function dccHeatmapPanel() {
    var rows = dccCurrentRows();
    var OTHER_CATS = ['心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'];
    var stRegion = (window.deathInfoState || {}).region || '';
    var rowLabel = stRegion || '全部地区（全区县合计）';

    function catOf(r) {
      return r.causeCat || rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
    }
    /* 肿瘤细分列的键：ICD-10 + 死因名称（缺编码时标「未编码」） */
    function tumorKeyOf(r) {
      var icd = (r.causeIcd && r.causeIcd !== '-') ? String(r.causeIcd) : '未编码';
      var nm = (r.cause && r.cause !== '-') ? String(r.cause) : '';
      return nm ? icd + ' ' + nm : icd;
    }

    var regionTotal = {}, tTotal = {}, oTotal = {}, cellT = {}, cellO = {};
    var tumorTotalAll = 0;
    var rg = rowLabel; // 单行：所有入选记录都归到这一行
    regionTotal[rg] = 0; cellT[rg] = {}; cellO[rg] = {};
    rows.forEach(function (r) {
      var ct = catOf(r) || '未分类';
      regionTotal[rg]++;
      if (ct === '肿瘤') {
        var k = tumorKeyOf(r);
        cellT[rg][k] = (cellT[rg][k] || 0) + 1;
        tTotal[k] = (tTotal[k] || 0) + 1;
        tumorTotalAll++;
      } else {
        cellO[rg][ct] = (cellO[rg][ct] || 0) + 1;
        oTotal[ct] = (oTotal[ct] || 0) + 1;
      }
    });

    var regions = rows.length ? [rg] : [];
    // 肿瘤细分列：例数降序（并列按编码升序，保证顺序稳定）
    var tumorCols = Object.keys(tTotal).sort(function (a, b) {
      return (tTotal[b] - tTotal[a]) || (a < b ? -1 : a > b ? 1 : 0);
    });
    // 非肿瘤列：固定顺序 + 出现过的「未分类」
    var otherCols = OTHER_CATS.filter(function (c) { return oTotal[c]; });
    if (oTotal['未分类']) otherCols.push('未分类');

    // 全矩阵最大值（统一色阶标尺，颜色编码绝对例数）
    var max = 1;
    regions.forEach(function (rg) {
      tumorCols.forEach(function (k) { if ((cellT[rg][k] || 0) > max) max = cellT[rg][k]; });
      otherCols.forEach(function (c) { if ((cellO[rg][c] || 0) > max) max = cellO[rg][c]; });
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
    function cellTd(v, title, extraCss) {
      return '<td title="' + esc(title) + '" style="text-align:center;background:' + colorOf(v) +
        ';color:' + textColor(v) + ';font-weight:' + (v ? '600' : '400') +
        ';font-size:13px;border:1px solid #fff;height:40px' + (extraCss || '') + '">' + (v || '') + '</td>';
    }
    var groupHd = 'padding:8px 6px;text-align:center;font-size:13px;color:#1f2937;border-bottom:1px solid #e8eef4';
    var subHd = 'padding:6px 4px;text-align:center;font-size:12px;font-weight:600;color:#334155;line-height:1.35';

    /* 列宽：肿瘤整块吃掉剩余宽度（明细列平分），其余类别各占窄列 —— 版式上肿瘤明显更大 */
    var W_REGION = 13, W_TOTAL = 7, W_OTHER = 8;
    var wTumorTotal = Math.max(24, 100 - W_REGION - W_TOTAL - W_OTHER * (otherCols.length || 1));
    var nTumorCol = tumorCols.length || 1;
    var colgroup = '<colgroup><col style="width:' + W_REGION + '%">' +
      new Array(nTumorCol + 1).join('<col style="width:' + (wTumorTotal / nTumorCol).toFixed(2) + '%">') +
      new Array(otherCols.length + 1).join('<col style="width:' + W_OTHER + '%">') +
      '<col style="width:' + W_TOTAL + '%"></colgroup>';
    /* 肿瘤部位列多时给整表兜底最小宽度，超宽由外层 overflow-x 横向滚动，避免文字挤爆 */
    var tableMinW = 175 + nTumorCol * 165 + (otherCols.length || 1) * 105 + 95;

    // 表头：第一行 肿瘤大块（跨所有细分列） + 其余类别各一列；第二行 肿瘤各细分列
    var head1 = '<th rowspan="2" style="text-align:left;min-width:132px;padding:8px 10px;font-size:12.5px;color:#475569;border-bottom:1px solid #e8eef4">地区 \\ 根本死因</th>';
    if (tumorCols.length) {
      head1 += '<th colspan="' + tumorCols.length + '" style="' + groupHd +
        ';background:#eef6ff">肿瘤' +
        '<span style="font-weight:400;font-size:11px;color:#64748b;margin-left:4px">' + tumorTotalAll + ' 例</span></th>';
    } else {
      head1 += '<th rowspan="2" style="' + groupHd + ';background:#f8fafc">肿瘤' +
        '<br><span style="font-weight:400;font-size:11px;color:#94a3b8">0 例</span></th>';
    }
    head1 += otherCols.map(function (c) {
      return '<th rowspan="2" style="' + groupHd + ';min-width:82px;background:#f8fafc">' + esc(c) +
        '<br><span style="font-weight:400;font-size:11px;color:#94a3b8">' + (oTotal[c] || 0) + ' 例</span></th>';
    }).join('');
    head1 += '<th rowspan="2" style="' + groupHd + ';min-width:62px;background:#f8fafc">合计</th>';
    var head2 = tumorCols.map(function (k) {
      return '<th style="' + subHd + ';min-width:150px;background:#f6faff;border-left:1px solid #e2e8f0">' +
        esc(k) + '<br><span style="font-weight:400;font-size:11px;color:#94a3b8">' + (tTotal[k] || 0) + ' 例</span></th>';
    }).join('');
    var thead = '<tr>' + head1 + '</tr>' + (tumorCols.length ? '<tr>' + head2 + '</tr>' : '');

    // 数据行
    var tbody = regions.map(function (rg) {
      var cells = tumorCols.map(function (k) {
        return cellTd(cellT[rg][k] || 0, rg + ' · ' + k, ';border-left:1px solid #eef2f7');
      }).join('');
      if (!tumorCols.length) cells = cellTd(0, rg + ' · 肿瘤', ';border-left:1px solid #eef2f7');
      cells += otherCols.map(function (c) {
        return cellTd(cellO[rg][c] || 0, rg + ' · ' + c, ';border-left:1px solid #eef2f7');
      }).join('');
      return '<tr><td style="font-size:13px;color:#334155;padding:8px 10px;border-bottom:1px solid #f1f5f9">' + esc(rg) + '</td>' +
        cells +
        '<td style="text-align:center;font-weight:600;color:#475569;background:#f8fafc;border-left:1px solid #eef2f7">' +
        regionTotal[rg] + '</td></tr>';
    }).join('') ||
      '<tr><td colspan="' + (tumorCols.length + otherCols.length + 2) + '" style="text-align:center;padding:36px;color:#98a3b8">当前筛选条件下无数据</td></tr>';

    // 合计行（肿瘤各细分列各自合计）
    var footCells = tumorCols.map(function (k) {
      return '<td style="text-align:center;font-weight:600;color:#475569;background:#f1f7ff">' + (tTotal[k] || 0) + '</td>';
    }).join('');
    if (!tumorCols.length) footCells = '<td style="text-align:center;font-weight:600;color:#475569;background:#f8fafc">0</td>';
    footCells += otherCols.map(function (c) {
      return '<td style="text-align:center;font-weight:600;color:#475569;background:#f8fafc">' + (oTotal[c] || 0) + '</td>';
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

    return '<div class="panel" style="margin-top:12px"><div class="panel-body">' +
      '<div style="margin-bottom:12px;color:#667085;font-size:13px">' +
      '根本死因分布热力图 · 列 = 根本死因（肿瘤按具体部位细分） · 当前范围：<b>' + esc(rowLabel) + '</b> · 共 <b>' + rows.length + '</b> 例' +
      '</div>' +
      '<div style="overflow-x:auto">' +
      '<table style="border-collapse:separate;border-spacing:0;width:100%;min-width:' + tableMinW + 'px;table-layout:fixed;background:#fff;border-radius:8px;overflow:hidden">' +
      colgroup +
      '<thead style="background:#f8fafc">' + thead + '</thead>' +
      '<tbody>' + tbody + '</tbody>' +
      '<tfoot>' + tfoot + '</tfoot>' +
      '</table></div>' +
      '<div style="padding-top:14px;margin-top:14px;border-top:1px solid #e8eef4">' + legendHtml + '</div>' +
      '</div></div>';
  }
  /* 兼容旧入口：view='heatmap' 不再单独成页，直接落到「分布统计」页（热力图在其表下） */
  window.renderDeathCodeHeatmap = function () { return dccRenderStatsPage(); };

  // ==================== PRD F14：死因编码标准字典维护 ====================
  // 字典项扩展属性（启用状态 / 适用层级 / 肿瘤标记 / 标准版本），与 DB_CT_DICT 用 code+kind 关联
  window.deathCodeDictMeta = window.deathCodeDictMeta || {};
  // 字典「分类」标签：死因编码四级 + 判定规则版本 + 判定方式
  var DICT_LEVEL = {
    root: '根本死因', direct: '直接死因', mediate: '中介死因', other: '其他重要疾病',
    judgeRule: '判定规则版本', judgeMethod: '判定方式'
  };
  var DICT_KINDS = [['root', '根本死因'], ['direct', '直接死因'], ['mediate', '中介死因'],
    ['other', '其他重要疾病'], ['judgeRule', '判定规则版本'], ['judgeMethod', '判定方式']];
  /* 判定方式内置项：字典里不可删除（业务口径的基准两项），自定义项可增删启停 */
  var JUDGE_METHOD_BUILTIN = ['JM-AUTO', 'JM-MANUAL'];
  function dictMeta(d) {
    var k = d.kind + ':' + d.code;
    if (!window.deathCodeDictMeta[k]) {
      /* 与「系统管理 ▸ 字典管理 ▸ 常规字典」同构的字段：排序 / 启用状态 / 备注（撤并相关已移除） */
      window.deathCodeDictMeta[k] = {
        enabled: true,
        level: DICT_LEVEL[d.kind] || '其他重要疾病',
        tumor: (d.cat === '肿瘤'),
        version: (d.kind === 'judgeRule') ? d.code : 'ICD-10 2024',
        sort: 0,
        remark: ''
      };
    }
    var m = window.deathCodeDictMeta[k];
    if (m.sort == null) m.sort = 0;
    if (m.remark == null) m.remark = '';
    return m;
  }
  /* 字典项的显示排序：先按「排序」号，再按编码（与常规字典一致） */
  function dccDictSorted(list) {
    return list.slice().sort(function (a, b) {
      var ma = dictMeta(a), mb = dictMeta(b);
      var sa = ma.sort || 0, sb = mb.sort || 0;
      if (sa !== sb) return sa - sb;
      return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
    });
  }
  /* ==================== 字典项新增 / 编辑表单（对齐「系统管理 ▸ 字典管理 ▸ 常规字典」） ==================== */
  var DCC_DICT_CATS = ['肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他'];
  window.dccDictClose = function () {
    document.querySelectorAll('.dcc-dict-modal').forEach(function (el2) { el2.remove(); });
  };
  /* 表单值读取 */
  function dccDictVal(id) {
    var el2 = document.getElementById(id);
    return el2 ? String(el2.value == null ? '' : el2.value).trim() : '';
  }
  function dccDictField(label, id, value, opts) {
    opts = opts || {};
    return '<div class="form-group' + (opts.full ? ' full' : '') + '"><label>' + esc(label) +
      (opts.required ? ' <span class="required">*</span>' : '') + '</label>' +
      '<input id="' + id + '" type="' + (opts.type || 'text') + '" value="' + esc(value == null ? '' : value) + '"' +
      (opts.readonly ? ' readonly style="background:#f8fafc;color:#475569"' : '') +
      (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') + '></div>';
  }
  function dccDictSelect(label, id, list, value, opts) {
    opts = opts || {};
    return '<div class="form-group' + (opts.full ? ' full' : '') + '"><label>' + esc(label) + '</label>' +
      '<select id="' + id + '"' + (opts.onchange ? ' onchange="' + opts.onchange + '"' : '') + '>' +
      list.map(function (o) {
        var v = typeof o === 'string' ? o : o.v, t = typeof o === 'string' ? o : o.t;
        return '<option value="' + esc(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(t) + '</option>';
      }).join('') + '</select></div>';
  }
  function dccDictTextarea(label, id, value) {
    return '<div class="form-group full"><label>' + esc(label) + '</label><textarea id="' + id + '" rows="2">' +
      esc(value == null ? '' : value) + '</textarea></div>';
  }
  /* 新增 / 编辑弹窗。code 为 null 表示新增 */
  function dccDictOpenForm(kind, code) {
    var isNew = (code == null);
    var list = DB_CT_DICT.filter(function (d) { return d.kind === kind; });
    var d = isNew ? null : list.filter(function (x) { return x.code === code; })[0];
    if (!isNew && !d) { toast('字典项不存在，可能已被删除', 'error'); return; }
    var m = isNew
      ? { enabled: true, sort: list.length + 1, remark: '' }
      : dictMeta(d);
    var isBuiltinMethod = (kind === 'judgeMethod' && d && (d.builtin || JUDGE_METHOD_BUILTIN.indexOf(d.code) >= 0));
    var body = '<div class="form-grid">' +
      (isNew
        ? dccDictField('编码', 'dccDictCode', '', { required: true, placeholder: '如 JM-REVIEW' })
        : dccDictField('编码', 'dccDictCode', d.code, { readonly: true })) +
      (isBuiltinMethod
        ? dccDictField('名称', 'dccDictName', d.name, { readonly: true, placeholder: '名称' })
        : dccDictField('名称', 'dccDictName', isNew ? '' : d.name, { required: true, placeholder: '名称' })) +
      dccDictField('排序', 'dccDictSort', m.sort, { type: 'number' }) +
      dccDictSelect('状态', 'dccDictStatus', ['启用', '停用'], m.enabled === false ? '停用' : '启用') +
      (kind === 'root'
        ? dccDictSelect('根本死因类别', 'dccDictCat', DCC_DICT_CATS, (d && d.cat) || DCC_DICT_CATS[0])
        : '') +
      dccDictTextarea('备注', 'dccDictRemark', m.remark || '') +
      '</div>' +
      '<div style="margin-top:10px;padding:9px 12px;border-left:3px solid #f59e0b;background:#fffbeb;color:#7c5700;font-size:12px;line-height:1.6">' +
      '编码被停用后，历史记录保留原编码不变，只影响新增录入的可选项。' +
      (kind === 'root' ? '根本死因类别决定编码表单归类与「是否肿瘤相关死亡」自动判定口径，必填。' : '') +
      (kind === 'judgeMethod'
        ? '「自动判定」「人工标记」是判定方式的基准项，名称不可改、不可删除，只能停用；新增项用于补充自定义产出途径。'
        : '') +
      (kind === 'judgeRule' ? '同时至多一个判定规则版本处于启用状态。' : '') +
      '</div>';
    window.dccDictClose();
    var overlay = document.createElement('div');
    overlay.className = 'cd-overlay dict-modal dcc-dict-modal';
    overlay.style.zIndex = '10001';
    overlay.innerHTML = '<div class="cd-dialog" style="max-width:760px">' +
      '<div class="cd-header"><span>' + esc((isNew ? '新增' : '编辑') + '字典项 · ' + (DICT_LEVEL[kind] || kind)) +
      '</span><span class="cd-close" onclick="dccDictClose()">×</span></div>' +
      '<div class="cd-body">' + body + '</div>' +
      '<div class="cd-header" style="border-top:1px solid #e2e8f0;border-bottom:0;justify-content:flex-end;gap:8px">' +
      '<button class="btn btn-ghost btn-sm" onclick="dccDictClose()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="dccDictSave(' + (isNew ? 'null' : '\'' + esc(code) + '\'') + ')">保存</button>' +
      '</div></div>';
    overlay.onclick = function (ev) { if (ev.target === overlay) window.dccDictClose(); };
    document.body.appendChild(overlay);
  }
  window.dccDictOpenForm = dccDictOpenForm;

  /* 表单保存：编码唯一、根本死因类别必填 */
  window.dccDictSave = function (origCode) {
    var kind = window.deathCodeDictKind || DICT_KINDS[0][0];
    /* 编辑场景以「被编辑项自身的类型」为准：字典页切过类型后再编辑其它类型条目时，
       不能拿当前筛选类型去查（否则查不到 → item 为 undefined 直接报错）。 */
    if (origCode != null) {
      var hit = DB_CT_DICT.filter(function (d) { return d.kind === kind && d.code === String(origCode); })[0];
      if (!hit) hit = DB_CT_DICT.filter(function (d) { return d.code === String(origCode); })[0];
      if (hit) kind = hit.kind;
    }
    var list = DB_CT_DICT.filter(function (d) { return d.kind === kind; });
    var isNew = (origCode == null);
    var code = isNew ? dccDictVal('dccDictCode') : String(origCode);
    /* 判定方式基准项：名称锁定为原值，不允许改名 */
    var existItem = isNew ? null : list.filter(function (d) { return d.code === code; })[0];
    var isBuiltinMethod = (kind === 'judgeMethod' && existItem && (existItem.builtin || JUDGE_METHOD_BUILTIN.indexOf(existItem.code) >= 0));
    var name = isBuiltinMethod ? existItem.name : dccDictVal('dccDictName');
    if (!code) { toast('请填写编码', 'error'); return; }
    if (!name) { toast('请填写名称', 'error'); return; }
    if (isNew && list.some(function (d) { return d.code === code; })) {
      toast('同一分类下编码不能重复：' + code, 'error'); return;
    }
    var status = dccDictVal('dccDictStatus');
    var cat = kind === 'root' ? dccDictVal('dccDictCat') : '';
    if (kind === 'root' && DCC_DICT_CATS.indexOf(cat) < 0) { toast('请选择根本死因类别', 'error'); return; }

    var item = isNew ? { code: code, name: name, kind: kind } : list.filter(function (x) { return x.code === code; })[0];
    item.name = name;
    if (kind === 'root') item.cat = cat;
    if (isNew) DB_CT_DICT.push(item);

    var m = dictMeta(item);
    m.sort = Number(dccDictVal('dccDictSort')) || 0;
    m.enabled = status === '启用';
    m.remark = dccDictVal('dccDictRemark');

    var fields = '编码=' + code + '；名称=' + name + '；排序=' + m.sort + '；状态=' + status +
      (kind === 'root' ? '；类别=' + cat : '') + (m.remark ? '；备注=' + m.remark : '');
    dccLogDict((isNew ? '新增字典项：' : '修改字典项：') + fields + '（' + (DICT_LEVEL[kind] || kind) + '）');
    window.dccDictClose();
    toast(isNew ? '已新增 ' + code + ' ' + name : '已保存 ' + code + ' ' + name);
    renderPage('death-info');
  };

  /* 行内快捷：启用 / 停用（保留原按钮入口，兼容既有调用） */
  window.deathCodeDictToggle = function (kind, code) {
    var d = DB_CT_DICT.filter(function (x) { return x.kind === kind && x.code === code; })[0];
    if (!d) return;
    var m = dictMeta(d);
    m.enabled = !m.enabled;
    dccLogDict((m.enabled ? '启用字典项 ' : '停用字典项 ') + code + ' ' + d.name);
    toast(d.name + (m.enabled ? ' 已启用' : ' 已停用（历史记录保留原编码）'));
    renderPage('death-info');
  };
  /* 兼容：旧的页内行内新增表单入口 → 改为打开表单弹窗 */
  window.deathCodeDictAdd = function () {
    dccDictOpenForm(window.deathCodeDictKind || DICT_KINDS[0][0], null);
  };
  window.deathCodeDictEdit = function (kind, code) { dccDictOpenForm(kind, code); };

  window.deathCodeDictRemove = function (kind, code) {
    var idx = -1;
    DB_CT_DICT.forEach(function (d, i) { if (d.kind === kind && d.code === code) idx = i; });
    if (idx < 0) return;
    var d = DB_CT_DICT[idx];
    /* 判定方式的内置两项是业务基准口径：只能停用，不可删除（删掉会让历史判定值失去字典归属） */
    if (kind === 'judgeMethod' && (d.builtin || JUDGE_METHOD_BUILTIN.indexOf(d.code) >= 0)) {
      toast('「' + d.name + '」为判定方式基准项，不能删除；如需停用请点「编辑」改状态', 'error');
      return;
    }
    /* 被引用的字典项不允许硬删（标准字典口径）：历史追溯与统计需要，只能停用 */
    function valHasCode(val) {
      if (!val) return false;
      var s = Array.isArray(val) ? val.join(',') : String(val);
      return s.split(/[,，、;；|]/).map(function (x) { return x.trim(); }).indexOf(code) >= 0;
    }
    var used = 0;
    followStore().forEach(function (r) {
      if (kind === 'root' && valHasCode(r.causeIcd)) used++;
      if (kind === 'direct' && valHasCode(r.directCauseIcd)) used++;
      if (kind === 'judgeRule' && valHasCode(r.judgeRuleVer)) used++;
      if (kind === 'judgeMethod' && String(r.judgeMethod || '') === d.name) used++;
    });
    Object.keys(window.deathCauseCodeStore || {}).forEach(function (k) {
      var rec = window.deathCauseCodeStore[k];
      if (!rec) return;
      if (kind === 'root' && valHasCode(rec.rootCode)) used++;
      if (kind === 'direct' && valHasCode(rec.directCode)) used++;
      if (kind === 'mediate' && valHasCode(rec.mediate)) used++;
      if (kind === 'other' && valHasCode(rec.other)) used++;
      if (kind === 'judgeRule' && valHasCode(rec.judgeRuleVer)) used++;
      if (kind === 'judgeMethod' && String(rec.judgeMethod || '') === d.name) used++;
    });
    if (used > 0) {
      toast('「' + code + ' ' + d.name + '」已被 ' + used + ' 条死亡记录引用，不能删除；请改用「停用」（历史记录保留原编码）', 'error');
      return;
    }
    if (!confirm('删除字典项 ' + code + ' ' + d.name + '？删除后不可被新记录选用。')) return;
    DB_CT_DICT.splice(idx, 1);
    delete window.deathCodeDictMeta[kind + ':' + code];
    dccLogDict('删除字典项 ' + code + ' ' + d.name);
    toast('已删除 ' + code + ' ' + d.name);
    renderPage('death-info');
  };
  window.deathCodeDictLog = window.deathCodeDictLog || [];
  function dccLogDict(action) {
    window.deathCodeDictLog.push({ time: nowStr(), operator: '当前用户', action: action });
  }

  /* 字典页不再提供筛选查询条：分类切换靠上方按钮行，列表直接展示当前分类全部字典项 */

  window.renderDeathCodeDict = function () {
    var filterKind = window.deathCodeDictKind || DICT_KINDS[0][0];
    var all = DB_CT_DICT.filter(function (d) { return d.kind === filterKind; });
    var list = dccDictSorted(all);

    var kinds = DICT_KINDS;
    var kindBar = '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
      kinds.map(function (k) {
        return '<button class="btn ' + (filterKind === k[0] ? 'btn-primary' : 'btn-ghost') + ' btn-sm" ' +
          'onclick="deathCodeDictKind=\'' + k[0] + '\';renderPage(\'death-info\')">' + k[1] + '</button>';
      }).join(' ') + '</div>' +
      '<span style="flex:1"></span>' +
      '<button class="btn btn-primary btn-sm" onclick="deathCodeDictAdd()">+ 添加</button>' +
      '</div>';

    /* 表列：序号 / 编码 / 名称 / 排序 / 状态 / 备注 / 操作（撤并相关列已移除） */
    var rows = list.map(function (d, n) {
      var m = dictMeta(d);
      /* 判定方式基准项（自动判定/人工标记）不可删除，操作列只给「编辑」，避免误点报错 */
      var isBuiltinMethod = (d.kind === 'judgeMethod' && (d.builtin || JUDGE_METHOD_BUILTIN.indexOf(d.code) >= 0));
      return '<tr>' +
        '<td class="num">' + (n + 1) + '</td>' +
        '<td class="code">' + esc(d.code) + '</td>' +
        '<td class="txt">' + esc(d.name) +
        (isBuiltinMethod ? ' <span style="font-size:11px;color:#94a3b8">（基准项）</span>' : '') + '</td>' +
        '<td class="num">' + (m.sort || 0) + '</td>' +
        '<td>' + (m.enabled ? badge('启用', 'success') : badge('停用', 'muted')) + '</td>' +
        '<td class="txt" title="' + esc(m.remark || '') + '">' +
        (m.remark ? esc(m.remark.length > 24 ? m.remark.slice(0, 24) + '…' : m.remark) : '-') + '</td>' +
        '<td style="white-space:nowrap">' +
        '<button class="btn btn-primary btn-xs" onclick="deathCodeDictEdit(\'' + d.kind + '\',\'' + esc(d.code) + '\')">编辑</button>' +
        (isBuiltinMethod ? '' :
          ' <button class="btn btn-danger btn-xs" onclick="deathCodeDictRemove(\'' + d.kind + '\',\'' + esc(d.code) + '\')">删除</button>') +
        '</td></tr>';
    }).join('') || '<tr><td colspan="7" style="text-align:center;padding:30px;color:#98a3b8">' +
      (all.length ? '当前筛选条件下无字典项' : '该分类下暂无字典项，可点「+ 添加」新增') + '</td></tr>';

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
      '<div style="font-weight:600;font-size:14px;color:#1f2937;margin-bottom:10px">死因编码标准字典维护</div>' +
      '<div style="margin-bottom:12px">' + kindBar + '</div>' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:760px"><thead><tr>' +
      '<th class="num" style="width:60px">序号</th><th class="code">编码</th><th class="txt">名称</th>' +
      '<th class="num" style="width:70px">排序</th><th class="code" style="width:80px">状态</th>' +
      '<th class="txt" style="min-width:200px">备注</th><th style="width:150px">操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div style="margin-top:14px;padding-top:12px;border-top:1px solid #e8eef4">' +
      '<div style="font-weight:600;font-size:13px;margin-bottom:6px">字典变更记录</div>' + logHtml + '</div>' +
      '</div></div>';
  };

  // ==================== PRD F12/T10：数据 API 说明（仅保留接口规格，不再展示权限矩阵） ====================
  window.renderDeathCodeAccess = function () {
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

    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="deathInfoState.view=\'list\';renderPage(\'death-info\')">← 返回列表</button>' +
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
    // —— 判定规则版本（产出判定时生效的版本号） ——
    { code: 'JR-2026.1', name: '判定规则版本 2026.1（现行）', kind: 'judgeRule' },
    { code: 'JR-2025.2', name: '判定规则版本 2025.2', kind: 'judgeRule' },
    // —— 判定方式（判定结果的产出途径；内置两项为基准口径，可停用不可删除，允许新增自定义项） ——
    { code: 'JM-AUTO', name: '自动判定', kind: 'judgeMethod', builtin: true },
    { code: 'JM-MANUAL', name: '人工标记', kind: 'judgeMethod', builtin: true }
  ];
  /* 只读出口：测试与外部核对用（勿直接改写返回数组元素以外的东西） */
  window.deathCodeDictAll = function () { return DB_CT_DICT; };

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
  /* 直接死因快捷选项（字典 kind='direct'，仅启用项）：用于输入框右侧的快捷下拉。
     选完只把名称写进输入框，不锁定；输入框仍可自由改写，保存以输入框文本为准。 */
  function directCauseOptions() {
    var list = DB_CT_DICT.filter(function (d) {
      if (d.kind !== 'direct') return false;
      var meta = window.deathCodeDictMeta && window.deathCodeDictMeta['direct:' + d.code];
      if (meta && meta.enabled === false) return false;
      return true;
    });
    var sorted = dccDictSorted(list);
    if (!sorted.length) return '<option value="">无快捷项</option>';
    return '<option value="">快捷选择…</option>' +
      sorted.map(function (d) {
        return '<option value="' + esc(d.name) + '">' + esc(d.name) + '</option>';
      }).join('');
  }
  window.deathCauseCodePickDirect = function (sel) {
    var input = document.getElementById('dccDirect');
    if (!input || !sel) return;
    var v = String(sel.value || '');
    if (!v) return;
    input.value = v;
    sel.value = '';           // 选完回位，避免误以为被锁定
    try { input.focus(); } catch (e) {}
  };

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
        createTime: seed.createTime || (row && row.createTime) || nowStr(),
        updateTime: '',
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
      judgement: g('dccJudgement')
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
      judgement: v('dccJudgement')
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
    row.coder = rec.coder;
    row.createTime = rec.createTime;
    row.updateTime = rec.updateTime || rec.createTime;
    // 判定字段写回主记录（列表/筛选/统计/导出/趋势共用同一来源）
    row.judgement = rec.judgement; row.judgeMethod = rec.judgeMethod;
    row.judgeRuleVer = rec.judgeRuleVer;
    row.judgeLinkState = rec.judgeLinkState;
    row.judgeTime = rec.judgeTime || row.judgeTime || row.updateTime || row.createTime || '';
    if (row.status === '死亡' && !row.voided) window.syncDeathSourceToCard(row);
    if (typeof syncArchive === 'function') syncArchive();
  }

  window.qctSyncDeathCode = function (r) {
    var rec = (window.deathCauseCodeStore || {})[r.reportCardId || r.id];
    if (!rec || (rec.rootName === r.cause && rec.rootCode === r.causeIcd)) return;
    rec.rootName = r.cause;
    rec.rootCode = r.causeIcd;
    rec.rootCat = r.causeCat = rootCatOfCode(r.causeIcd) || (r.cause === '死因不详' ? '死因不详' : '');
  };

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
    rec.judgeRuleVer = row.judgeRuleVer;
    rec.judgeLinkState = row.judgeLinkState;
    window.__dccJudgeOrig = { judgement: row.judgement };
    window.__dccMediate = rec.mediate.slice();
    window.__dccOther = rec.other.slice();
    var draft = window.__dccDraft;
    window.__dccDraft = null;
    var vJudgement = (draft && draft.judgement !== undefined) ? draft.judgement : (row.judgement || '');
    var vRootCat = (draft && draft.rootCat !== undefined && draft.rootCat !== null) ? draft.rootCat : (rec.rootCat || '');
    var vRootCode = draft ? draft.rootCode : rec.rootCode;
    /* 直接死因输入框绑定「名称」而非 ICD 编码：编码通常为空，绑错会表现为打开即空白、保存被必填拦截 */
    var vDirect = draft ? draft.direct : (rec.directName || rec.directCode || '');
    var vMediateText = draft ? draft.mediateText : dccArrToText(rec.mediate);
    var vOtherText = draft ? draft.otherText : dccArrToText(rec.other);
    var vChain = draft ? draft.chain : rec.chainText;
    var vCoder = draft ? draft.coder : rec.coder;
    /* 2026-11-26：审核状态字段已整体移除，弹窗内不再有状态徽标、状态下拉与待修改原因 */
    var unknown = vRootCat === '死因不详';
    var codeDis = unknown ? ' disabled' : '';

    function fg(label, inner, required, span) {
      return '<div style="margin-bottom:10px' + (span ? ';grid-column:1 / -1' : '') + '">' +
        '<div style="font-size:12px;color:#64748b;margin-bottom:4px">' + label +
        (required ? ' <span style="color:#b42335">*</span>' : '') + '</div>' + inner + '</div>';
    }
    var inputCss = 'width:100%;box-sizing:border-box;height:32px;border:1px solid #dbe3ec;border-radius:6px;padding:0 8px;font-size:13px;background:#fff;color:#1f2937';
    var taCss = inputCss.replace('height:32px', 'height:64px;padding:6px 8px;resize:vertical');

    var body =
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' +
      fg('根本死因类别', '<select id="dccRootCat" style="' + inputCss + '"' +
        ' onchange="deathCauseCodeChangeRootCat()">' + rootCatOptions(vRootCat) + '</select>', true) +
      /* 只有根本死因类别 = 肿瘤时，才需要并显示「根本死因编码」 */
      '<div id="dccRootWrap" style="display:' + (vRootCat === '肿瘤' ? '' : 'none') + '">' +
      fg('根本死因编码',
        '<select id="dccRoot" style="' + inputCss + '"' + codeDis + '>' +
        rootCodeOptionsHtml('肿瘤', vRootCode) + '</select>', true) +
      '</div>' +
      fg('直接死因',
        '<div style="display:flex;gap:6px;align-items:center">' +
        '<input id="dccDirect" style="' + inputCss + ';flex:1 1 auto" value="' + esc(vDirect) + '"' +
        ' placeholder="填写直接死因，例：呼吸衰竭">' +
        '<select id="dccDirectPick" style="flex:0 0 132px;height:32px;border:1px solid #dbe3ec;border-radius:6px;padding:0 6px;font-size:12px;background:#fff;color:#475569"' +
        ' title="从直接死因字典快速取值；选完仍可在左侧输入框自由改写"' +
        ' onchange="deathCauseCodePickDirect(this)">' + directCauseOptions() + '</select>' +
        '</div>', true, true) +
      '</div>' +
      fg('中介死因（选填，一行一条）',
        '<textarea id="dccMediateText" style="' + taCss + '"' +
        ' placeholder="每行填写一条中介死因，例：脑转移瘤">' + esc(vMediateText) + '</textarea>') +
      fg('其他重要疾病（选填，一行一条）',
        '<textarea id="dccOtherText" style="' + taCss + '"' +
        ' placeholder="每行填写一条其他重要疾病，例：高血压">' + esc(vOtherText) + '</textarea>') +
      fg('死因链原文（选填）', '<textarea id="dccChain" style="' + taCss + '"' +
        ' placeholder="医生原始死因链文字，例：肺恶性肿瘤 → 呼吸衰竭">' + esc(vChain) + '</textarea>') +
      fg('编码员（自动填充）',
        '<input id="dccCoder" style="' + inputCss + ';background:#f5f7fa;color:#475569" value="' +
        esc(vCoder) + '" readonly title="系统自动填充当前登录用户">', false) +
      /* —— 肿瘤相关死亡判定（T1/T2/T7/T8/T12；判定字段挂在死亡主记录上）—— */
      '<div style="margin-top:6px;padding:12px 12px 4px;background:#f8fbff;border:1px solid #d8e6fb;border-radius:8px">' +
      '<div style="font-weight:600;font-size:13px;color:#1d4ed8;margin-bottom:8px">肿瘤相关死亡判定</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">' +
      fg('判定结果', '<select id="dccJudgement" style="' + inputCss + '">' +
        JUDGE_RESULTS.map(function (v) {
          return '<option value="' + v + '"' + (judgeStateOf({ judgement: vJudgement }) === v ? ' selected' : '') + '>' + v + '</option>';
        }).join('') + '</select>') +
      fg('判定方式', '<input style="' + inputCss + ';background:#f5f7fa;color:#475569" value="' +
        esc(row.judgeMethod || '自动判定') + '" readonly title="结果或依据由人工改动时自动置为「人工标记」">', false) +
      '</div>' +
      /* 2026-11-30：弹窗内「规则版本」「关联死亡事件主记录」两行按需求移除（数据层字段保留，列表/筛选/导出不变） */
      '</div>' +
      '<div style="margin-top:4px;padding:10px 12px;background:#f8fafc;border:1px solid #e8eef4;border-radius:6px;font-size:12px;color:#64748b;line-height:1.7">' +
      '死因ID：<b>' + esc(rec.causeId) + '</b>　·　死亡ID（关联键）：<b>' + esc(cardId) + '</b><br>' +
      '修改时间：<b>' + esc(rec.updateTime || rec.createTime || '-') + '</b>' +
      '</div>' +
      dccLogHtml(rec);

    /* 2026-11-26：底部只保留「关闭 / 保存」；审核状态字段已移除，打开即可改。 */
    var btns = '<button class="btn btn-ghost btn-sm" onclick="this.closest(\'.fu-modal-mask\').remove()">关闭</button>' +
      '<button class="btn btn-primary btn-sm" onclick="deathCauseCodeSave(\'' + esc(cardId) + '\',false)">保存</button>';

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
    // 判定（T7）：结果相对进入弹窗时发生变化 → 判定方式强制置「人工标记」
    var jOrig = window.__dccJudgeOrig || {};
    var judgeChanged = (form.judgement !== (jOrig.judgement || ''));
    rec.judgement = form.judgement;
    /* 判定时间：仅当判定结果实际变化时刷新，作为趋势「判定次数」的计数时点。
       重复保存未改判定不刷新，避免同一例被重复计入不同月份。 */
    if (judgeChanged) rec.judgeTime = nowStr();
    if (judgeChanged) {
      rec.judgeMethod = '人工标记';
      if (rec.judgeLinkState !== '已关联') rec.judgeLinkState = '已关联';
      dccLog(rec, '人工改判', (jOrig.judgement || '—'), (rec.judgement || '—'));
    }
    var after = rec.rootCat + '/' + rec.rootCode + '/' + rec.directCode + '/' + (rec.chainText || '');
    dccLog(rec, '保存', before, after);
    dccWriteBack(cardId, rec);
    document.querySelectorAll('.fu-modal-mask').forEach(function (el) { el.remove(); });
    toast('已保存');
    renderPage('death-info');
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
      window.syncDeathSourceToCard(hit);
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
    window.syncDeathSourceToCard(rec);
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

  /* 统计报表 / 分析报告的数据源出口（death-stats.js 消费）。
     口径必须与列表完全一致：直接给出 dccCurrentRows（当前筛选后的死亡记录）
     与年龄组桶函数，避免报表自己再实现一套筛选。 */
  window.deathStatsSource = {
    rows: function () { return dccCurrentRows(); },
    ageGroupOf: function (r) { return ageGroupOf(r); },
    isRelated: function (r) { return isTumorRelated(r); },
    /* 根本死因类别（肿瘤 / 心脑血管疾病 / 呼吸系统疾病 / 其他 / 死因不详） */
    rootCatOf: function (r) { return rootCatOf(r); },
    rootCategories: function () { return ROOT_CATEGORIES.slice(); }
  };

  // 初始化
  seedRegQueue();
  seedCausePool();
})();

