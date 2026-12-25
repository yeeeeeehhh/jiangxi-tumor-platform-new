/* ============================================================================
 * xc2-referral.js — 筛查中心2 · 阳性转诊与确诊追踪记录
 *
 * 业务 15 字段仍为平台对接口径；本页以「问卷评估编号」自动关联检查结果，
 * 另存本地转诊追踪视图（追踪ID、转诊机构/时间、进一步检查、确诊信息、
 * 肿瘤登记、闭环状态、角色权限与元数据），用于阳性病例闭环管理。
 * 本地视图独立于 xc2-db-v2，不污染对接清单 15 字段。
 * ========================================================================== */
(function () {
  'use strict';
  var XR2 = window.XR2, XC2 = window.XC2;
  if (!XR2 || !XC2) return;
  var E = XC2.E, FIELDS = XC2.FIELDS;
  var STORE = 'xc2-referral-v2';
  var STATUSES = ['待转诊', '已转诊', '已进一步检查', '已确诊', '已排除', '已关闭'];
  var REFERRAL_TYPES = ['上转', '下转', '平转'];
  var APPROVAL_STATUSES = ['待审批', '已通过', '已驳回'];
  var COMPLIANCE_OPTIONS = ['待核查', '合规', '不合规'];
  var ROLES = ['系统管理员', '登记处 · 县级', '登记处 · 市级', '筛查机构', '随访人员'];
  var ROLE_PERMS = {
    '系统管理员': { view: true, edit: true, export: true, api: true },
    '登记处 · 县级': { view: true, edit: true, export: true, api: false },
    '登记处 · 市级': { view: true, edit: true, export: true, api: true },
    '筛查机构': { view: true, edit: false, export: false, api: false },
    '随访人员': { view: true, edit: true, export: true, api: false }
  };
  var F = { keyword: '', status: '', org: '', diagFrom: '', diagTo: '', cancerType: '' };
  if (XC2.db.ui && XC2.db.ui.rfF2) F = Object.assign(F, XC2.db.ui.rfF2);
  function saveUi() { XC2.db.ui = XC2.db.ui || {}; XC2.db.ui.rfF2 = F; XC2.save(); }
  function changeF(k, v) { F[k] = v; saveUi(); XR2.rerender(); }
  function clearF() { XR2.clearFilter(F); saveUi(); XR2.rerender(); }
  window.xc2RfFilter = changeF;
  window.xc2RfFilterClear = clearF;

  function nowDate() { return new Date().toISOString().slice(0, 10); }
  function newTrackId() { return 'R' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 7).toUpperCase(); }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE) || '{}');
      return { tracks: Array.isArray(d.tracks) ? d.tracks : [], meta: Array.isArray(d.meta) && d.meta.length ? d.meta : defaultMeta(),
        rolePerms: d.rolePerms && typeof d.rolePerms === 'object' ? d.rolePerms : ROLE_PERMS };
    } catch (e) { return { tracks: [], meta: defaultMeta(), rolePerms: ROLE_PERMS }; }
  }
  var AUX = load();
  function save() { try { localStorage.setItem(STORE, JSON.stringify(AUX)); } catch (e) { console.warn('[xc2-referral] 保存失败', e); } }
  function defaultMeta() {
    return [
      { type: '转诊机构', code: 'ORG-01', name: '江西省肿瘤医院', dept: '肿瘤内科', enabled: '是' },
      { type: '转诊机构', code: 'ORG-02', name: '南昌市第一医院', dept: '胸外科', enabled: '是' },
      { type: '转诊机构', code: 'ORG-03', name: '南昌市第二医院', dept: '消化内科', enabled: '是' },
      { type: '科室', code: 'DEP-01', name: '肿瘤内科', dept: '—', enabled: '是' },
      { type: '科室', code: 'DEP-02', name: '胸外科', dept: '—', enabled: '是' },
      { type: '科室', code: 'DEP-03', name: '消化内科', dept: '—', enabled: '是' }
    ];
  }
  function perm() {
    var role = XC2.role(), p = AUX.rolePerms[role] || ROLE_PERMS[role] || ROLE_PERMS['系统管理员'];
    return { role: role, view: !!p.view, edit: !!p.edit, export: !!p.export, api: !!p.api, perms: p };
  }
  function checkEdit() {
    if (!perm().edit) { toast('当前角色无编辑权限', 'error'); return false; }
    return true;
  }
  function positiveResult(r) {
    var keys = r.cancerType === '结直肠癌' ? ['colonoscopyResult', 'colorectalPathology'] : ['lungResult'];
    return keys.map(function (k) { return r[k]; }).filter(function (v) {
      return v && !/正常|镜下无异常|非阳性/.test(v) && /阳性|疑似|癌|病变|息肉|异常/.test(v);
    });
  }
  function positiveRecords() { return XC2.db.records.filter(function (r) { return positiveResult(r).length > 0; }); }
  function recOf(t) { return XC2.db.records.filter(function (r) { return r.assessmentNo === t.assessmentNo; })[0] || {}; }
  var JX_CITIES = ['南昌市', '景德镇市', '萍乡市', '九江市', '新余市', '鹰潭市', '赣州市', '吉安市', '宜春市', '抚州市', '上饶市'];
  var PROJECT_TYPES = ['肺癌', '结直肠癌', '食管癌', '胃癌', '肝癌', '乳腺癌', '宫颈癌'];
  /* 机构 → 所在设区市：先匹配 11 个设区市，其次取机构名中的「某某市」，以「江西省」开头的归「省直」，其余归「其他」 */
  function regionOf(org) {
    var s = String(org || '').trim();
    if (!s) return '未填';
    for (var i = 0; i < JX_CITIES.length; i++) {
      if (s.indexOf(JX_CITIES[i]) >= 0) return JX_CITIES[i];
    }
    var m = /([\u4e00-\u9fa5]{2,4}市)/.exec(s);
    if (m) return m[1];
    return /^江西省/.test(s) ? '省直' : '其他';
  }
  function monthOf(s) { return String(s || '').slice(0, 7); }
  function ensureTracks() {
    var changed = false;
    positiveRecords().forEach(function (r) {
      if (!AUX.tracks.some(function (t) { return t.assessmentNo === r.assessmentNo; })) {
        AUX.tracks.push({ id: newTrackId(), assessmentNo: r.assessmentNo, isPositive: '是', referralType: '上转',
          fromOrg: r.screeningOrg || '', toOrg: '', referralOrg: '', referralTime: '',
          referralReason: positiveResult(r).join('；') || '筛查结果阳性', approvalStatus: '待审批',
          approvalTime: '', compliance: '待核查', approvalOpinion: '', logs: [],
          furtherExam: '否', furtherExamTime: '', diagnosisTime: '', diagnosisResult: '', tumorRegistry: '否', registryId: '',
          status: '待转诊', updatedBy: '', updatedAt: '' });
        changed = true;
      }
    });
    var beforeCount = AUX.tracks.length;
    AUX.tracks = AUX.tracks.filter(function (t) {
      var rec = XC2.db.records.filter(function (r) { return r.assessmentNo === t.assessmentNo; })[0];
      return !!rec && positiveResult(rec).length > 0;
    });
    if (AUX.tracks.length !== beforeCount) changed = true;
    /* 兼容旧数据：转诊类型、转出/转入机构、转诊原因、审批状态缺省时按检查结果补齐 */
    AUX.tracks.forEach(function (t) {
      var r = recOf(t);
      if (!t.referralType) { t.referralType = '上转'; changed = true; }
      if (t.fromOrg == null) { t.fromOrg = r.screeningOrg || ''; changed = true; }
      if (t.toOrg == null) { t.toOrg = t.referralOrg || ''; changed = true; }
      if (!t.toOrg && t.referralOrg) { t.toOrg = t.referralOrg; changed = true; }
      if (t.referralReason == null) { t.referralReason = positiveResult(r).join('；') || '筛查结果阳性'; changed = true; }
      if (!t.approvalStatus) { t.approvalStatus = (t.status && t.status !== '待转诊') ? '已通过' : '待审批'; changed = true; }
      if (t.approvalTime == null) { t.approvalTime = (t.approvalStatus === '已通过' && t.updatedAt) ? t.updatedAt : ''; changed = true; }
      if (!t.compliance) { t.compliance = t.approvalStatus === '已通过' ? '合规' : '待核查'; changed = true; }
      if (t.approvalOpinion == null) { t.approvalOpinion = t.approvalStatus === '已通过' ? '审批通过，转诊资料完整' : ''; changed = true; }
      /* 清理旧版默认生成的「系统迁移 / 历史数据导入」占位轨迹 */
      if (!Array.isArray(t.logs)) { t.logs = []; changed = true; }
      if (t.logs.some(function (l) { return l && (l.title === '系统迁移' || l.tag === '历史数据导入'); })) {
        t.logs = t.logs.filter(function (l) { return !(l && (l.title === '系统迁移' || l.tag === '历史数据导入')); });
        changed = true;
      }
    });
    if (changed) save();
  }
  function viewRows() {
    ensureTracks();
    return AUX.tracks.map(function (t) { return { t: t, r: recOf(t) }; }).filter(function (x) { return positiveResult(x.r).length > 0; });
  }
  function isClosed(t) { return t.status === '已确诊' || t.status === '已排除' || t.status === '已关闭'; }
  function needIntervention(t) { return !isClosed(t) || (t.tumorRegistry === '是' && !t.registryId); }
  function statusBadge(s) {
    var cls = s === '已确诊' ? 'badge-danger' : (s === '已转诊' || s === '已进一步检查' ? 'badge-info' : (s === '已关闭' || s === '已排除' ? 'badge-success' : 'badge-orange'));
    return XR2.badge(s || '待转诊', cls);
  }
  function approvalBadge(s) {
    var cls = s === '已通过' ? 'badge-success' : (s === '已驳回' ? 'badge-danger' : 'badge-orange');
    return XR2.badge(s || '待审批', cls);
  }
  var REVIEW_RESULTS = ['已闭环', '未闭环'];
  function reviewBadge(t) {
    if (!t || !t.reviewResult) return '';
    return XR2.badge('已审核 · ' + t.reviewResult, t.reviewResult === '已闭环' ? 'badge-success' : 'badge-danger');
  }
  function txt(v) { return v == null || v === '' ? '—' : E(v); }
  function matched(x) {
    var t = x.t, r = x.r;
    if (F.keyword) {
      var kw = F.keyword.trim().toLowerCase();
      var hay = [t.id, r.name, r.idCard, r.phone, r.assessmentNo, r.screeningOrg, t.referralOrg, t.registryId].join(' ').toLowerCase();
      if (hay.indexOf(kw) < 0) return false;
    }
    if (F.status && t.status !== F.status) return false;
    if (F.org && t.referralOrg !== F.org) return false;
    if (F.cancerType && r.cancerType !== F.cancerType) return false;
    var month = monthOf(t.diagnosisTime);
    if (F.diagFrom && (!month || month < F.diagFrom)) return false;
    if (F.diagTo && (!month || month > F.diagTo)) return false;
    return true;
  }
  function orgs() { return Array.from(new Set(AUX.tracks.map(function (t) { return t.referralOrg; }).concat(AUX.meta.filter(function (m) { return m.type === '转诊机构'; }).map(function (m) { return m.name; })).filter(Boolean))).sort(); }
  function cancerTypes() { return Array.from(new Set(XC2.db.records.map(function (r) { return r.cancerType; }).filter(Boolean))).sort(); }
  function filterBar(p) {
    var fields = [
      { id: 'keyword', label: '追踪ID/姓名/身份证', ph: '模糊搜索', wide: true },
      { id: 'status', label: '转诊状态', type: 'select', options: STATUSES },
      { id: 'org', label: '转诊机构', type: 'select', options: orgs() },
      { id: 'diagFrom', label: '确诊时间（起）', type: 'month' },
      { id: 'diagTo', label: '确诊时间（止）', type: 'month' },
      { id: 'cancerType', label: '参与评估癌种', type: 'select', options: cancerTypes() }
    ];
    var actions = (p.export ? '<button class="btn btn-outline btn-sm" data-xc2="rfExport">导出表格</button>' : '') +
      '<button class="btn btn-outline btn-sm" data-xc2="rfStats">统计分析</button>' +
      '<button class="btn btn-outline btn-sm" data-xc2="rfTrend">转诊趋势分析</button>' +
      (p.api ? '<button class="btn btn-outline btn-sm" data-xc2="rfApiView">查询接口</button>' : '') +
      (p.edit ? '<button class="btn btn-primary btn-sm" data-xc2="rfCreate">+ 新建追踪</button>' : '');
    return XR2.filterBar(fields, F, 'xc2RfFilter', actions);
  }
  function tableOf(rows, p) {
    var body = rows.map(function (x) {
      var t = x.t, r = x.r, warn = needIntervention(t);
      var ops = '<div class="xc2-actions-cell">' +
        (p.edit ? '<button class="btn btn-ghost btn-xs" data-xc2="rfReview" data-arg="' + E(t.id) + '">审核</button>' : '') +
        '<button class="btn btn-ghost btn-xs" data-xc2="rfDetail" data-arg="' + E(t.id) + '">详情</button>' +
        '</div>';
      var fromOrg = t.fromOrg || r.screeningOrg || '';
      var toOrg = t.toOrg || t.referralOrg || '';
      return '<tr' + (warn ? ' class="xc2-warn-row"' : '') + '>' +
        '<td><b>' + E(r.name) + '</b>' + (t.reviewResult ? ' ' + reviewBadge(t) : '') + '</td>' +
        '<td class="code">' + txt(t.referralTime ? XC2.fmtDateTime(t.referralTime) : '') + '</td>' +
        '<td>' + txt(t.referralType) + '</td>' +
        '<td>' + txt(fromOrg) + '</td>' +
        '<td>' + txt(toOrg) + '</td>' +
        '<td>' + txt(t.referralReason) + '</td>' +
        '<td>' + approvalBadge(t.approvalStatus) + '</td>' +
        '<td>' + ops + '</td></tr>';
    }).join('');
    var headers = ['患者姓名', '转诊时间', '转诊类型', '转出机构', '转入机构', '转诊原因', '转诊状态', '操作'];
    return rows.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + body + '</tbody></table></div>' :
      XR2.empty('暂无符合条件的转诊追踪记录');
  }

  function renderMain() {
    var p = perm(), all = viewRows(), rows = all.filter(matched);
    var body = filterBar(p) + XR2.panel('阳性转诊与确诊追踪明细（' + rows.length + '/' + all.length + '）', tableOf(rows, p));
    return XR2.page({ id: 'xc2-referral', title: '转诊记录', body: body });
  }

  /* ---------- 表单与弹窗 ---------- */
  function openForm(id) {
    var isNew = !id;
    var candidates = isNew ? positiveRecords().filter(function (r) {
      return !AUX.tracks.some(function (x) { return x.assessmentNo === r.assessmentNo; });
    }) : positiveRecords();
    var firstRec = (isNew ? candidates[0] : positiveRecords()[0]) || {};
    var t = isNew ? { id: newTrackId(), assessmentNo: firstRec.assessmentNo || '', isPositive: '是',
      referralType: '上转', fromOrg: firstRec.screeningOrg || '', toOrg: '', referralOrg: '', referralTime: '',
      referralReason: positiveResult(firstRec).join('；') || '筛查结果阳性', approvalStatus: '待审批',
      approvalTime: '', compliance: '待核查', approvalOpinion: '', logs: [],
      furtherExam: '否', furtherExamTime: '', diagnosisTime: '', diagnosisResult: '',
      tumorRegistry: '否', registryId: '', status: '待转诊' } : AUX.tracks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var opts = (isNew ? candidates : positiveRecords()).map(function (r) {
      return '<option value="' + E(r.assessmentNo) + '"' + (r.assessmentNo === t.assessmentNo ? ' selected' : '') + '>' +
        E(r.assessmentNo + ' · ' + r.name + ' · ' + r.idCard + ' · ' + r.cancerType) + '</option>';
    }).join('') || '<option value="">当前阳性记录均已生成追踪，请在清单中直接编辑</option>';
    var fromOrgList = Array.from(new Set(XC2.db.records.map(function (r) { return r.screeningOrg; }).filter(Boolean)));
    function selVal(field, cur, list) {
      return list.map(function (o) { return '<option value="' + E(o) + '"' + (String(o) === String(cur) ? ' selected' : '') + '>' + E(o) + '</option>'; }).join('');
    }
    function dateVal(v) { return v ? String(v).slice(0, 10) : ''; }
    function toLocalVal(v) {
      if (!v) return '';
      var s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s.slice(0, 16);
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) return s.slice(0, 16).replace(' ', 'T');
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + 'T00:00';
      return '';
    }
    var body = '<div class="xc2-form-grid">' +
      '<div><label>追踪ID</label><input id="xc2rf-id" value="' + E(t.id) + '" readonly></div>' +
      (isNew ? '<div class="full"><label class="req">自动关联检查结果（筛查记录ID）</label><select id="xc2rf-no">' + opts + '</select></div>' :
        '<div><label>筛查记录ID</label><input value="' + E(t.assessmentNo) + '" readonly></div>') +
      '<div><label>是否阳性</label><select id="xc2rf-pos">' + selVal('', t.isPositive, ['是', '否']) + '</select></div>' +
      '<div><label>转诊状态</label><select id="xc2rf-status">' + selVal('', t.status, STATUSES) + '</select></div>' +
      '<div><label>转诊类型</label><select id="xc2rf-type">' + selVal('', t.referralType || '上转', REFERRAL_TYPES) + '</select></div>' +
      '<div><label>转诊时间</label><input id="xc2rf-time" type="datetime-local" value="' + E(toLocalVal(t.referralTime)) + '"></div>' +
      '<div><label>转出机构</label><input id="xc2rf-from" list="xc2rf-froms" value="' + E(t.fromOrg || '') + '"><datalist id="xc2rf-froms">' +
        fromOrgList.map(function (o) { return '<option value="' + E(o) + '"></option>'; }).join('') + '</datalist></div>' +
      '<div><label>转入机构</label><input id="xc2rf-org" list="xc2rf-orgs" value="' + E(t.toOrg || t.referralOrg || '') + '"><datalist id="xc2rf-orgs">' +
        AUX.meta.filter(function (m) { return m.type === '转诊机构'; }).map(function (m) { return '<option value="' + E(m.name) + '">' + E(m.dept) + '</option>'; }).join('') + '</datalist></div>' +
      '<div class="full"><label>转诊原因</label><input id="xc2rf-reason" value="' + E(t.referralReason || '') + '" placeholder="如：肺癌筛查疑似阳性，需进一步确诊"></div>' +
      '<div><label>审批状态</label><select id="xc2rf-approval">' + selVal('', t.approvalStatus || '待审批', APPROVAL_STATUSES) + '</select></div>' +
      '<div><label>审批时间</label><input id="xc2rf-apptime" type="datetime-local" value="' + E(toLocalVal(t.approvalTime)) + '"></div>' +
      '<div><label>是否合规</label><select id="xc2rf-comp">' + selVal('', t.compliance || '待核查', COMPLIANCE_OPTIONS) + '</select></div>' +
      '<div class="full"><label>审批意见</label><input id="xc2rf-opinion" value="' + E(t.approvalOpinion || '') + '" placeholder="如：审批通过，转诊资料完整"></div>' +
      '<div><label>是否完成进一步检查</label><select id="xc2rf-further">' + selVal('', t.furtherExam, ['否', '是']) + '</select></div>' +
      '<div><label>进一步检查时间</label><input id="xc2rf-ftime" type="date" value="' + E(dateVal(t.furtherExamTime)) + '"></div>' +
      '<div><label>确诊时间</label><input id="xc2rf-dtime" type="date" value="' + E(dateVal(t.diagnosisTime)) + '"></div>' +
      '<div><label>确诊结果</label><input id="xc2rf-dres" value="' + E(t.diagnosisResult) + '" placeholder="如：原发性肺癌 / 腺瘤 / 排除恶性"></div>' +
      '<div><label>是否肿瘤登记</label><select id="xc2rf-reg">' + selVal('', t.tumorRegistry, ['否', '是']) + '</select></div>' +
      '<div><label>肿瘤登记ID</label><input id="xc2rf-regid" value="' + E(t.registryId) + '"></div>' +
      '</div>';
    var m = QCC.modal({ title: isNew ? '新建阳性追踪记录' : '编辑追踪记录 · ' + t.id, wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2rf-save">保存</button>' });
    m.el.querySelector('#xc2rf-save').addEventListener('click', function () {
      var oldApproval = isNew ? '' : t.approvalStatus;
      if (isNew) {
        var no = m.el.querySelector('#xc2rf-no').value;
        if (!no) { toast('当前阳性记录均已生成追踪，请在清单中直接编辑', 'error'); return; }
        if (AUX.tracks.some(function (x) { return x.assessmentNo === no; })) { toast('该筛查记录已有追踪，请直接编辑', 'error'); return; }
        var linked = XC2.db.records.filter(function (r) { return r.assessmentNo === no; })[0];
        if (!linked || positiveResult(linked).length === 0) { toast('所选评估记录不满足阳性口径，无法保存', 'error'); return; }
        t.assessmentNo = no;
        AUX.tracks.push(t);
      }
      t.isPositive = m.el.querySelector('#xc2rf-pos').value;
      t.status = m.el.querySelector('#xc2rf-status').value;
      t.referralType = m.el.querySelector('#xc2rf-type').value;
      t.fromOrg = m.el.querySelector('#xc2rf-from').value.trim();
      var toOrg = m.el.querySelector('#xc2rf-org').value.trim();
      t.toOrg = toOrg; t.referralOrg = toOrg;
      t.referralReason = m.el.querySelector('#xc2rf-reason').value.trim();
      t.approvalStatus = m.el.querySelector('#xc2rf-approval').value;
      t.approvalTime = m.el.querySelector('#xc2rf-apptime').value.replace('T', ' ');
      t.compliance = m.el.querySelector('#xc2rf-comp').value;
      t.approvalOpinion = m.el.querySelector('#xc2rf-opinion').value.trim();
      t.referralTime = m.el.querySelector('#xc2rf-time').value.replace('T', ' ');
      t.furtherExam = m.el.querySelector('#xc2rf-further').value;
      t.furtherExamTime = m.el.querySelector('#xc2rf-ftime').value;
      t.diagnosisTime = m.el.querySelector('#xc2rf-dtime').value;
      t.diagnosisResult = m.el.querySelector('#xc2rf-dres').value.trim();
      t.tumorRegistry = m.el.querySelector('#xc2rf-reg').value;
      t.registryId = m.el.querySelector('#xc2rf-regid').value.trim();
      t.updatedBy = XC2.role(); t.updatedAt = XC2.nowIso();
      t.logs = Array.isArray(t.logs) ? t.logs : [];
      if (isNew) {
        t.logs.unshift({ title: '新建转诊登记', tag: '手工录入', desc: '创建转诊追踪记录', time: t.updatedAt });
      } else if (oldApproval !== t.approvalStatus) {
        t.logs.unshift({ title: '审批状态变更为' + t.approvalStatus, tag: '审批',
          desc: t.approvalOpinion || ('审批状态：' + t.approvalStatus), time: t.approvalTime || t.updatedAt });
      } else {
        t.logs.unshift({ title: '更新转诊信息', tag: XC2.role(), desc: '修改转诊登记信息', time: t.updatedAt });
      }
      save(); toast('已保存追踪记录'); m.close(); XR2.rerender();
    });
  }
  function openStatus(id) {
    var t = AUX.tracks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var body = '<div class="xc2-form-grid"><div class="full"><label>转诊状态</label><select id="xc2rf-st">' +
      STATUSES.map(function (s) { return '<option value="' + s + '"' + (t.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
      '</select></div><div><label>确诊时间</label><input id="xc2rf-st-dtime" type="date" value="' + E(String(t.diagnosisTime || '').slice(0, 10)) + '"></div>' +
      '<div><label>确诊结果</label><input id="xc2rf-st-dres" value="' + E(t.diagnosisResult) + '"></div>' +
      '<div><label>是否肿瘤登记</label><select id="xc2rf-st-reg">' +
      ['否', '是'].map(function (s) { return '<option' + (t.tumorRegistry === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
      '<div><label>登记ID</label><input id="xc2rf-st-regid" value="' + E(t.registryId) + '"></div></div>';
    var m = QCC.modal({ title: '手动更新转诊状态 · ' + t.id, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2rf-st-save">确认更新</button>' });
    m.el.querySelector('#xc2rf-st-save').addEventListener('click', function () {
      t.status = m.el.querySelector('#xc2rf-st').value;
      t.diagnosisTime = m.el.querySelector('#xc2rf-st-dtime').value;
      t.diagnosisResult = m.el.querySelector('#xc2rf-st-dres').value.trim();
      t.tumorRegistry = m.el.querySelector('#xc2rf-st-reg').value;
      t.registryId = m.el.querySelector('#xc2rf-st-regid').value.trim();
      t.updatedBy = XC2.role(); t.updatedAt = XC2.nowIso();
      save(); toast('转诊状态已更新为「' + t.status + '」'); m.close(); XR2.rerender();
    });
  }
/* ---------- 维度统计公共口径 ---------- */
  function statOrgOf(x) { return x.r.screeningOrg || x.t.toOrg || x.t.referralOrg || '未填'; }
  function statRegionOf(x) { return regionOf(x.r.screeningOrg || x.r.assessmentOrg || x.t.toOrg || x.t.referralOrg); }
  function statTimeOf(x) { return String(x.t.referralTime || x.r.screeningTime || x.t.diagnosisTime || ''); }
  function statMonthOf(x) { var m = /^(\d{4})-(\d{2})/.exec(statTimeOf(x)); return m ? m[1] + '-' + m[2] : ''; }
  function trendMonthOf(x) { var m = /^(\d{4})-(\d{2})/.exec(String(x.t.referralTime || x.r.screeningTime || '')); return m ? m[1] + '-' + m[2] : ''; }
  function statPeriodOf(x, gran) {
    var m = /^(\d{4})-(\d{2})/.exec(statTimeOf(x));
    if (!m) return '未填';
    if (gran === 'year') return m[1] + '年';
    if (gran === 'quarter') return m[1] + '年第' + (Math.floor((Number(m[2]) - 1) / 3) + 1) + '季度';
    return m[1] + '-' + m[2];
  }
  function statProjects(all) {
    var list = PROJECT_TYPES.slice();
    all.forEach(function (x) { var c = x.r.cancerType; if (c && list.indexOf(c) < 0) list.push(c); });
    return list;
  }
  function statSelHtml(id, cur, opts, allLabel) {
    return '<select id="' + id + '">' + (allLabel != null ? '<option value="">' + E(allLabel) + '</option>' : '') +
      opts.map(function (o) { return '<option value="' + E(o) + '"' + (o === cur ? ' selected' : '') + '>' + E(o) + '</option>'; }).join('') + '</select>';
  }
  /* 维度统计弹窗：转诊完成率 / 确诊率可切换；按机构 / 地区 / 时间 / 项目维度统计，并可再选具体机构、地区、项目或时间粒度与区间 */
  function statSheet(host, all, mode) {
    function dimsOf(m) {
      return m === 'diag'
        ? [['project', '按项目'], ['org', '按机构'], ['time', '按时间'], ['region', '按地区']]
        : [['org', '按机构'], ['region', '按地区'], ['time', '按时间'], ['project', '按项目']];
    }
    var state = { mode: mode, dim: dimsOf(mode)[0][0], val: '', gran: 'month', from: '', to: '' };
    var projects = statProjects(all);
    var orgsList = Array.from(new Set(all.map(statOrgOf).concat(AUX.meta.filter(function (m) { return m.type === '转诊机构'; }).map(function (m) { return m.name; })).filter(function (v) { return v && v !== '未填'; }))).sort();
    var regions = JX_CITIES.slice();
    all.forEach(function (x) { var rg = statRegionOf(x); if (rg && rg !== '未填' && regions.indexOf(rg) < 0) regions.push(rg); });
    function keyOf(x) {
      if (state.dim === 'org') return statOrgOf(x);
      if (state.dim === 'region') return statRegionOf(x);
      if (state.dim === 'project') return x.r.cancerType || '未填';
      return statPeriodOf(x, state.gran);
    }
    function listOf() {
      return all.filter(function (x) {
        if (state.dim === 'org' && state.val && statOrgOf(x) !== state.val) return false;
        if (state.dim === 'region' && state.val && statRegionOf(x) !== state.val) return false;
        if (state.dim === 'project' && state.val && (x.r.cancerType || '未填') !== state.val) return false;
        if (state.dim === 'time') {
          var mth = statMonthOf(x);
          if (state.from && (!mth || mth < state.from)) return false;
          if (state.to && (!mth || mth > state.to)) return false;
        }
        return true;
      });
    }
    function calc(list) {
      var map = {};
      list.forEach(function (x) {
        var k = keyOf(x);
        var g = map[k] || (map[k] = { key: k, total: 0, referred: 0, diagnosed: 0, closed: 0 });
        g.total++;
        if (x.t.status !== '待转诊') g.referred++;
        if (x.t.status === '已确诊') g.diagnosed++;
        if (isClosed(x.t)) g.closed++;
      });
      if (state.dim === 'project') {
        var keys = state.val ? [state.val] : projects;
        keys.forEach(function (k) { if (!map[k]) map[k] = { key: k, total: 0, referred: 0, diagnosed: 0, closed: 0 }; });
        return keys.map(function (k) { return map[k]; });
      }
      return Object.keys(map).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); }).map(function (k) { return map[k]; });
    }
    function draw() {
      var list = listOf(), groups = calc(list);
      var controls = '';
      if (state.dim === 'org') {
        controls = '<div class="form-group"><label>机构</label>' + statSelHtml('rf-stat-val', state.val, orgsList, '全部机构') + '</div>';
      } else if (state.dim === 'region') {
        controls = '<div class="form-group"><label>地区</label>' + statSelHtml('rf-stat-val', state.val, regions, '全部地区') + '</div>';
      } else if (state.dim === 'project') {
        controls = '<div class="form-group"><label>项目</label>' + statSelHtml('rf-stat-val', state.val, projects, '全部项目') + '</div>';
      } else {
        controls = '<div class="form-group"><label>统计粒度</label><select id="rf-stat-gran">' +
          [['month', '按月'], ['quarter', '按季度'], ['year', '按年']].map(function (o) {
            return '<option value="' + o[0] + '"' + (state.gran === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select></div>' +
          '<div class="form-group"><label>开始月份</label><input id="rf-stat-from" type="month" value="' + E(state.from) + '"></div>' +
          '<div class="form-group"><label>结束月份</label><input id="rf-stat-to" type="month" value="' + E(state.to) + '"></div>';
      }
      var modeTabs = '<div style="display:flex;gap:8px;margin-bottom:14px;border-bottom:1px solid #e8eef5;padding-bottom:10px">' +
        [['referral', '转诊完成率统计'], ['diag', '确诊率统计']].map(function (t) {
          return '<button type="button" class="btn btn-' + (state.mode === t[0] ? 'primary' : 'outline') + ' btn-sm" data-rf-stat-mode="' + t[0] + '">' + E(t[1]) + '</button>';
        }).join('') + '</div>';
      var dimBtns = '<div style="margin-bottom:12px">' + dimsOf(state.mode).map(function (d) {
        return '<button type="button" class="btn btn-' + (state.dim === d[0] ? 'primary' : 'outline') + ' btn-sm" data-rf-stat-dim="' + d[0] + '">' + E(d[1]) + '</button>';
      }).join(' ') + '</div>';
      var filterBar = '<div class="filter-bar xc2-filter" style="margin-bottom:12px">' + controls + '</div>';
      var head, rowsHtml;
      if (state.mode === 'diag') {
        head = ['维度', '阳性病例', '已转诊', '已确诊', '确诊率', '未确诊'];
        rowsHtml = groups.map(function (g) {
          var dr = g.diagnosed / (g.total || 1);
          return '<tr><td><b>' + E(g.key) + '</b></td><td>' + g.total + '</td><td>' + g.referred + '</td>' +
            '<td>' + g.diagnosed + '</td><td>' + XC2.fmtPercent(dr) + ' <span class="xc2-mini-track"><i style="width:' + Math.round(dr * 100) + '%"></i></span></td>' +
            '<td>' + (g.total - g.diagnosed) + '</td></tr>';
        }).join('');
      } else {
        head = ['维度', '阳性病例', '已转诊', '转诊完成率', '已确诊', '确诊率', '已闭环'];
        rowsHtml = groups.map(function (g) {
          var rr = g.referred / (g.total || 1), dr = g.diagnosed / (g.total || 1);
          return '<tr><td><b>' + E(g.key) + '</b></td><td>' + g.total + '</td><td>' + g.referred + '</td>' +
            '<td>' + XC2.fmtPercent(rr) + ' <span class="xc2-mini-track"><i style="width:' + Math.round(rr * 100) + '%"></i></span></td>' +
            '<td>' + g.diagnosed + '</td><td>' + XC2.fmtPercent(dr) + '</td><td>' + g.closed + '</td></tr>';
        }).join('');
      }
      var table = groups.length ? '<div class="table-wrap"><table class="data-table"><thead><tr>' +
        head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' :
        XR2.empty('暂无符合条件的阳性病例');
      host.innerHTML = modeTabs + dimBtns + filterBar +
        (state.mode === 'diag' ? '<div class="xc2-callout">确诊率＝已确诊病例 / 阳性病例；转诊状态为「已确诊」计入已确诊；时间取转诊时间，缺省取筛查时间。</div>' : '') + table;
      Array.prototype.forEach.call(host.querySelectorAll('[data-rf-stat-mode]'), function (b) {
        b.addEventListener('click', function () {
          state.mode = b.getAttribute('data-rf-stat-mode'); state.dim = dimsOf(state.mode)[0][0]; state.val = ''; draw();
        });
      });
      Array.prototype.forEach.call(host.querySelectorAll('[data-rf-stat-dim]'), function (b) {
        b.addEventListener('click', function () { state.dim = b.getAttribute('data-rf-stat-dim'); state.val = ''; draw(); });
      });
      var sel = host.querySelector('#rf-stat-val');
      if (sel) sel.addEventListener('change', function () { state.val = sel.value; draw(); });
      var granSel = host.querySelector('#rf-stat-gran');
      if (granSel) granSel.addEventListener('change', function () { state.gran = granSel.value; draw(); });
      var fromEl = host.querySelector('#rf-stat-from'), toEl = host.querySelector('#rf-stat-to');
      if (fromEl) fromEl.addEventListener('change', function () { state.from = fromEl.value; draw(); });
      if (toEl) toEl.addEventListener('change', function () { state.to = toEl.value; draw(); });
    }
    draw();
  }
  /* 统计分析：同一弹窗内切换「转诊完成率统计 / 确诊率统计」 */
  function openStats() {
    var m = QCC.modal({ title: '阳性病例统计分析', wide: true, body: '<div id="xc2rf-stats-body"></div>',
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>' });
    statSheet(m.el.querySelector('#xc2rf-stats-body'), viewRows(), 'referral');
  }
  /* 转诊趋势分析：按月份展示转诊完成率、确诊率随时间的变化趋势 */
  function openTrend() {
    var all = viewRows();
    var map = {};
    all.forEach(function (x) {
      var t = x.t;
      var k = trendMonthOf(x) || '未填';
      var g = map[k] || (map[k] = { key: k, total: 0, referred: 0, diagnosed: 0 });
      g.total++;
      if (t.status !== '待转诊') g.referred++;
      if (t.status === '已确诊') g.diagnosed++;
    });
    var groups = Object.keys(map).sort().map(function (k) { return map[k]; });
    var rateSeries = groups.map(function (g) { return { key: g.key, n: Math.round(g.referred / (g.total || 1) * 100) }; });
    var diagSeries = groups.map(function (g) { return { key: g.key, n: Math.round(g.diagnosed / (g.total || 1) * 100) }; });
    var body = '';
    if (!groups.length) {
      body = XR2.empty('暂无转诊趋势数据');
    } else {
      body = '<div class="xc2-callout">按转诊时间（缺省取筛查时间）所属月份统计；转诊完成率＝已转诊病例 / 阳性病例，确诊率＝已确诊病例 / 阳性病例。</div>' +
        '<div class="xc2-chart-cell" style="margin-bottom:14px"><div class="xc2-chart-cell-title">转诊完成率随时间变化（%）</div>' +
        XR2.trendChart(rateSeries, { title: '转诊完成率随时间变化' }) + '</div>' +
        '<div class="xc2-chart-cell" style="margin-bottom:14px"><div class="xc2-chart-cell-title">确诊率随时间变化（%）</div>' +
        XR2.trendChart(diagSeries, { title: '确诊率随时间变化' }) + '</div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr>' +
        ['月份', '阳性病例', '已转诊', '转诊完成率', '已确诊', '确诊率'].map(function (h) { return '<th>' + h + '</th>'; }).join('') +
        '</tr></thead><tbody>' + groups.map(function (g) {
          var rr = g.referred / (g.total || 1), dr = g.diagnosed / (g.total || 1);
          return '<tr><td><b>' + E(g.key) + '</b></td><td>' + g.total + '</td><td>' + g.referred + '</td>' +
            '<td>' + XC2.fmtPercent(rr) + ' <span class="xc2-mini-track"><i style="width:' + Math.round(rr * 100) + '%"></i></span></td>' +
            '<td>' + g.diagnosed + '</td><td>' + XC2.fmtPercent(dr) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    QCC.modal({ title: '转诊完成率时间趋势分析', wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>' });
  }
  /* 转诊审核：判断病例是否闭环并做标记（已审核 · 已闭环 / 未闭环） */
  function openReview(id) {
    var t = AUX.tracks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var r = recOf(t);
    var cur = t.reviewResult && REVIEW_RESULTS.indexOf(t.reviewResult) >= 0 ? t.reviewResult : '已闭环';
    var row = function (label, html) {
      return '<div style="display:flex;align-items:flex-start;gap:10px;margin-bottom:16px">' +
        '<div style="width:84px;flex:0 0 auto;font-size:13px;color:#64748b;padding-top:2px">' + E(label) + '</div>' +
        '<div style="flex:1;min-width:0">' + html + '</div></div>';
    };
    var radios = REVIEW_RESULTS.map(function (o, i) {
      return '<label style="display:inline-flex;align-items:center;gap:6px;margin-right:28px;font-size:13px;color:#1e293b;cursor:pointer">' +
        '<input type="radio" name="xc2rf-review-result" value="' + o + '"' + (cur === o ? ' checked' : '') + ' style="accent-color:#2563eb;width:15px;height:15px">' +
        '<span' + (i === 0 ? ' style="color:#2563eb;font-weight:600"' : '') + '>' + o + '</span></label>';
    }).join('');
    var body =
      '<div style="padding:6px 2px 0">' +
      row('患者', '<div style="font-size:15px;font-weight:600;color:#1e293b;padding-top:1px">' + E((r.name || '—') + ' · ' + (t.referralType || '上转')) + '</div>') +
      row('审核结果', radios) +
      row('审核意见', '<textarea id="xc2rf-review-opinion" rows="4" placeholder="填写审核意见" style="width:100%;box-sizing:border-box;border:1px solid #d6dee8;border-radius:8px;padding:10px 12px;font-size:13px;color:#1e293b;resize:vertical;font-family:inherit">' + E(t.reviewOpinion || '') + '</textarea>') +
      '</div>';
    var m = QCC.modal({ title: '转诊审核', body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2rf-review-submit">提交审核</button>' });
    m.el.querySelector('#xc2rf-review-submit').addEventListener('click', function () {
      var picked = m.el.querySelector('input[name="xc2rf-review-result"]:checked');
      if (!picked) { toast('请选择审核结果', 'error'); return; }
      t.reviewResult = picked.value;
      t.reviewOpinion = m.el.querySelector('#xc2rf-review-opinion').value.trim();
      t.reviewBy = XC2.role();
      t.reviewAt = XC2.nowIso();
      t.logs = Array.isArray(t.logs) ? t.logs : [];
      t.logs.unshift({ title: '转诊审核：' + t.reviewResult, tag: '审核',
        desc: t.reviewOpinion || ('审核结果：' + t.reviewResult), time: t.reviewAt });
      t.updatedBy = XC2.role(); t.updatedAt = t.reviewAt;
      save(); toast('已提交审核：' + t.reviewResult); m.close(); XR2.rerender();
    });
  }
  /* 转诊详情：按业务详情版式展示身份、转诊/审批字段与操作轨迹 */
  function openFlow(id) {
    var t = AUX.tracks.filter(function (x) { return x.id === id; })[0], r = t ? recOf(t) : null;
    if (!t || !r) return;
    var age = r.age || (XC2.ageFromIdCard ? XC2.ageFromIdCard(r.idCard) : '');
    var info = [r.gender || '—', age !== '' && age != null ? age + '岁' : '—'].join(' · ');
    var fromOrg = t.fromOrg || r.screeningOrg || '';
    var toOrg = t.toOrg || t.referralOrg || '';
    var timeText = function (v) { return v ? XC2.fmtDateTime(v) : '—'; };
    var field = function (label, value, full) {
      return '<div' + (full ? ' style="grid-column:1/-1"' : '') + '>' +
        '<div style="font-size:12px;color:#8a96a6;margin-bottom:5px">' + E(label) + '</div>' +
        '<div style="font-size:13px;color:#1e293b;line-height:1.6;word-break:break-word">' + (value === '' || value == null ? '—' : E(value)) + '</div></div>';
    };
    var logs = (Array.isArray(t.logs) ? t.logs : []).filter(function (l) { return !(l && (l.title === '系统迁移' || l.tag === '历史数据导入')); });
    var timeline = logs.length ? logs.map(function (log) {
      return '<div style="display:flex;gap:10px;margin-top:12px">' +
        '<span style="width:8px;height:8px;border-radius:50%;background:#2563eb;margin-top:6px;flex:0 0 auto"></span>' +
        '<div style="flex:1;min-width:0">' +
        '<div style="display:flex;justify-content:space-between;gap:12px;align-items:baseline">' +
        '<div><span style="font-size:13px;font-weight:600;color:#1e293b">' + E(log.title || '更新记录') + '</span>' +
        (log.tag ? ' <span style="font-size:12.5px;color:#2563eb">' + E(log.tag) + '</span>' : '') + '</div>' +
        '<span style="font-size:12px;color:#8a96a6;white-space:nowrap">' + E(log.time ? XC2.fmtDateTime(log.time) : '—') + '</span></div>' +
        (log.desc ? '<div style="font-size:12.5px;color:#64748b;margin-top:4px">' + E(log.desc) + '</div>' : '') +
        '</div></div>';
    }).join('') : '';
    var body = '<div style="display:flex;align-items:center;gap:12px;padding-bottom:14px;border-bottom:1px solid #eef2f7">' +
      '<div style="width:38px;height:38px;border-radius:50%;background:#e6f0ff;color:#2563eb;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:0 0 auto">' + E(String(r.name || '—').slice(0, 1)) + '</div>' +
      '<div style="min-width:0"><div style="font-size:15px;font-weight:600;color:#1e293b">' + E(r.name || '—') + ' <span style="font-size:12.5px;font-weight:400;color:#64748b">' + E(info) + '</span></div>' +
      '<div style="font-size:12.5px;color:#64748b;margin-top:3px" class="code">' + E(r.idCard || '—') + '</div></div>' +
      '<div style="margin-left:auto;display:flex;align-items:center;gap:6px">' + (t.reviewResult ? reviewBadge(t) : '') + approvalBadge(t.approvalStatus) + '</div></div>' +
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 24px;padding:16px 0 4px">' +
      field('转诊时间', timeText(t.referralTime)) +
      field('转诊类型', t.referralType || '') +
      field('转出机构', fromOrg) +
      field('转入机构', toOrg) +
      field('检查结果', [r.cancerType, positiveResult(r).join('；')].filter(Boolean).join('：'), true) +
      field('审批时间', timeText(t.approvalTime)) +
      field('是否合规', t.compliance || '') +
      field('转诊原因', t.referralReason || '', true) +
      field('审批意见', t.approvalOpinion || '', true) +
      '</div>' +
      '<div style="border-top:1px dashed #e2e8f0;margin:16px 0 14px"></div>' +
      '<div style="display:flex;align-items:baseline;gap:8px"><span style="font-size:13px;font-weight:600;color:#1e293b">操作轨迹</span>' +
      '<span style="font-size:12px;color:#94a3b8">全程留痕</span></div>' + (timeline || '<div style="font-size:12.5px;color:#94a3b8;margin-top:12px">暂无操作记录</div>');
    var m = QCC.modal({ title: '转诊详情', wide: true, body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>' });
    return m;
  }
  function openMetaForm(idx) {
    var isNew = idx == null, m0 = isNew ? { type: '转诊机构', code: '', name: '', dept: '', enabled: '是' } : AUX.meta[idx];
    var body = '<div class="xc2-form-grid">' +
      '<div><label>类型</label><select id="xc2rfm-type">' + ['转诊机构', '科室'].map(function (t) {
        return '<option' + (m0.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '<div><label>编码</label><input id="xc2rfm-code" value="' + E(m0.code) + '"></div>' +
      '<div><label>名称</label><input id="xc2rfm-name" value="' + E(m0.name) + '"></div>' +
      '<div><label>所属科室</label><input id="xc2rfm-dept" value="' + E(m0.dept) + '"></div>' +
      '<div><label>启用</label><select id="xc2rfm-enabled">' + ['是', '否'].map(function (s) {
        return '<option' + (m0.enabled === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div></div>';
    var m = QCC.modal({ title: isNew ? '新增元数据' : '编辑元数据', body: body,
      foot: '<button class="btn btn-ghost" data-qcc-close>取消</button><button class="btn btn-primary" id="xc2rfm-save">保存</button>' });
    m.el.querySelector('#xc2rfm-save').addEventListener('click', function () {
      var item = { type: m.el.querySelector('#xc2rfm-type').value, code: m.el.querySelector('#xc2rfm-code').value.trim(),
        name: m.el.querySelector('#xc2rfm-name').value.trim(), dept: m.el.querySelector('#xc2rfm-dept').value.trim(),
        enabled: m.el.querySelector('#xc2rfm-enabled').value };
      if (!item.code || !item.name) { toast('请填写编码与名称', 'error'); return; }
      if (isNew) AUX.meta.push(item); else AUX.meta[idx] = item;
      save(); toast('已保存元数据'); m.close(); XR2.rerender();
    });
  }
  function openApiView() {
    if (!perm().api) { toast('当前角色无接口访问权限', 'error'); return; }
    var txt = JSON.stringify(XC2.referralApi.query(), null, 2);
    QCC.modal({ title: '对外查询接口返回预览（本地 JSON 视图）', wide: true,
      body: '<pre class="xc2-api-pre">' + E(txt.slice(0, 12000)) + (txt.length > 12000 ? '\n…（完整数据请使用 queryJson()）' : '') + '</pre>',
      foot: '<button class="btn btn-ghost" data-qcc-close>关闭</button>' });
  }

  /* ---------- 对外查询接口 ---------- */
  function queryApi(params) {
    if (!perm().api) return { code: 403, message: '当前角色无接口访问权限', total: 0, data: [] };
    params = params || {};
    var data = viewRows().map(function (x) {
      var o = Object.assign({}, x.t);
      FIELDS.forEach(function (f) { o[f.key] = x.r[f.key] || ''; });
      o.positiveResults = positiveResult(x.r);
      return o;
    }).filter(function (o) {
      if (params.trackId && o.id !== params.trackId) return false;
      if (params.assessmentNo && o.assessmentNo !== params.assessmentNo) return false;
      if (params.idCard && o.idCard !== params.idCard) return false;
      if (params.status && o.status !== params.status) return false;
      if (params.referralOrg && o.referralOrg !== params.referralOrg) return false;
      if (params.diagFrom && (!monthOf(o.diagnosisTime) || monthOf(o.diagnosisTime) < params.diagFrom)) return false;
      if (params.diagTo && (!monthOf(o.diagnosisTime) || monthOf(o.diagnosisTime) > params.diagTo)) return false;
      return true;
    });
    return { code: 0, message: 'ok', total: data.length, data: data };
  }
  XC2.referralApi = {
    query: queryApi,
    queryJson: function (params) { return JSON.stringify(queryApi(params), null, 2); }
  };

  var A = XR2.actions;
  A.rfCreate = function () { if (checkEdit()) openForm(null); };
  A.rfEdit = function (id) { if (checkEdit()) openForm(id); };
  A.rfStatus = function (id) { if (checkEdit()) openStatus(id); };
  A.rfFlow = function (id) { openFlow(id); };
  A.rfDetail = function (id) { openFlow(id); };
  A.rfReview = function (id) { if (checkEdit()) openReview(id); };
  A.rfStats = openStats;
  A.rfTrend = openTrend;
  A.rfDelete = function (id) {
    if (!checkEdit()) return;
    showConfirm('删除追踪记录', '确定删除追踪ID ' + id + ' 吗？', function () {
      AUX.tracks = AUX.tracks.filter(function (x) { return x.id !== id; }); save(); toast('已删除'); XR2.rerender();
    });
  };
  A.rfMetaCreate = function () { if (checkEdit()) openMetaForm(null); };
  A.rfMetaEdit = function (i) { if (checkEdit()) openMetaForm(Number(i)); };
  A.rfMetaDelete = function (i) {
    if (!checkEdit()) return;
    showConfirm('删除元数据', '确定删除该元数据项吗？', function () { AUX.meta.splice(Number(i), 1); save(); toast('已删除'); XR2.rerender(); });
  };
  A.rfRoleSwitch = function () { if (XR2.actions.roleSwitch) XR2.actions.roleSwitch(); };
  A.rfRolePerm = function (arg) {
    if (!checkEdit()) return;
    var parts = String(arg || '').split('|'), role = parts[0], key = parts[1];
    if (!AUX.rolePerms[role]) AUX.rolePerms[role] = Object.assign({}, ROLE_PERMS[role] || ROLE_PERMS['系统管理员']);
    AUX.rolePerms[role][key] = !AUX.rolePerms[role][key];
    save(); toast(role + ' · ' + key + ' 已改为' + (AUX.rolePerms[role][key] ? '允许' : '禁止')); XR2.rerender();
  };
  A.rfApiView = openApiView;
  A.rfExport = function () {
    if (!perm().export) { toast('当前角色无导出权限', 'error'); return; }
    var rows = viewRows().filter(matched);
    var heads = ['追踪ID', '筛查记录ID'].concat(FIELDS.map(function (f) { return f.label; })).concat(
      ['是否阳性', '转诊类型', '转出机构', '转入机构', '转诊时间', '转诊原因', '审批状态', '审批时间', '是否合规', '审批意见',
        '是否完成进一步检查', '进一步检查时间', '确诊时间', '确诊结果', '是否肿瘤登记', '登记ID', '转诊状态', '更新人', '更新时间']);
    var data = rows.map(function (x) {
      var t = x.t, r = x.r;
      return [t.id, t.assessmentNo].concat(FIELDS.map(function (f) { return r[f.key] || ''; })).concat(
        [t.isPositive || '是', t.referralType || '上转', t.fromOrg || r.screeningOrg || '', t.toOrg || t.referralOrg || '', t.referralTime,
          t.referralReason || '', t.approvalStatus || '待审批', t.approvalTime || '', t.compliance || '', t.approvalOpinion || '',
          t.furtherExam, t.furtherExamTime, t.diagnosisTime,
          t.diagnosisResult, t.tumorRegistry, t.registryId, t.status, t.updatedBy, t.updatedAt ? XC2.fmtDateTime(t.updatedAt) : '']);
    });
    XC2.toCsv('阳性转诊与确诊追踪记录.csv', heads, data);
    toast('已导出 ' + rows.length + ' 条');
  };

  XR2.register('xc2-referral', renderMain);
})();
