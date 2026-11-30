/* 随访配置（表单页）
   点「术后随访」行内「配置」进入：一个表单，填开始时间、选方案模板、填下次随访时间、
   选随访方式、选负责人、写个性化说明，最后点「保存」。
   数据写入 localStorage（jx.postop.config.v1），随访计划查询按此推算。 */
(function () {
  'use strict';

  var CFG_KEY = 'jx.postop.config.v1';
  var CFG_VER = 3;
  var ROUTE_ID = 'postop-config';
  var CFG = null;
  var SAVED_AT = '';

  var METHODS = ['电话随访', '门诊随访', '入户调查（上门）', '被动比对'];

  window.postopConfigState = { patient: '' };

  /* ---------------- 基础工具 ---------------- */

  function cEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStr() { return fmtDate(new Date()); }
  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }
  function addDays(s, n) {
    var d = parseDate(s);
    if (!d) return '';
    d.setDate(d.getDate() + (parseInt(n, 10) || 0));
    return fmtDate(d);
  }
  function addMonths(s, n) {
    var d = parseDate(s);
    if (!d) return '';
    var y = d.getFullYear(), mo = d.getMonth() + (parseInt(n, 10) || 0), day = d.getDate();
    var first = new Date(y, mo, 1);
    var lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    first.setDate(Math.min(day, lastDay));
    return fmtDate(first);
  }
  function selOpt(pairs, cur) {
    var v = String(cur == null ? '' : cur);
    return pairs.map(function (p) {
      return '<option value="' + cEsc(p[0]) + '"' + (String(p[0]) === v ? ' selected' : '') + '>' + cEsc(p[1]) + '</option>';
    }).join('');
  }
  function unique(arr) {
    var out = [], seen = {};
    arr.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }

  /* ---------------- 配置存取 ---------------- */

  function seedTemplates() {
    return [
      { id: 'TPL-01', name: '常规随访（3 个月一次）', cancer: '全部', intervalMonths: 3, secondIntervalMonths: 6, switchAtMonths: 24, durationMonths: 60, method: '电话随访', status: '启用' },
      { id: 'TPL-02', name: '加强随访（1 个月一次）', cancer: '全部', intervalMonths: 1, secondIntervalMonths: 3, switchAtMonths: 6, durationMonths: 24, method: '门诊随访', status: '启用' },
      { id: 'TPL-03', name: '年度随访（12 个月一次）', cancer: '全部', intervalMonths: 12, secondIntervalMonths: 0, switchAtMonths: 0, durationMonths: 60, method: '电话随访', status: '启用' },
      { id: 'TPL-04', name: '肝癌重点（2 个月一次）', cancer: '肝', intervalMonths: 2, secondIntervalMonths: 6, switchAtMonths: 12, durationMonths: 60, method: '门诊随访', status: '启用' }
    ];
  }

  function seedOwners() {
    var out = [], seen = {};
    rawPatients().forEach(function (p) {
      var name = String(p.reporter || '').trim();
      if (!name || name === '系统' || seen[name + '|' + (p.unit || '')]) return;
      seen[name + '|' + (p.unit || '')] = 1;
      out.push({ id: 'OWN-' + pad2(out.length + 1), name: name, unit: p.unit || '', status: '启用' });
    });
    if (!out.length) {
      out = [{ id: 'OWN-01', name: '张上报员', unit: '南昌市东湖区疾控', status: '启用' }];
    }
    return out;
  }

  function seedConfig() {
    var owners = seedOwners();
    var defOwner = owners.filter(function (o) { return o.status === '启用'; })[0];
    return {
      version: CFG_VER,
      defaults: { startMode: 'diagDate', startOffsetDays: 0, templateId: 'TPL-01', method: '电话随访', ownerId: defOwner ? defOwner.id : '' },
      templates: seedTemplates(),
      owners: owners,
      patients: {}
    };
  }

  function rawPatients() {
    var list = null;
    try {
      if (typeof window.ensurePostopStore === 'function') list = window.ensurePostopStore();
    } catch (e) { list = null; }
    if (!Array.isArray(list)) list = window.postopFollowupData;
    if (!Array.isArray(list)) list = [];
    return list;
  }

  function cfg() {
    if (CFG) return CFG;
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || raw.version !== CFG_VER) {
      var kept = (raw && raw.patients) ? raw.patients : null;
      raw = seedConfig();
      if (kept) raw.patients = kept;
    }
    raw.defaults = raw.defaults || seedConfig().defaults;
    if (!Array.isArray(raw.templates) || !raw.templates.length) raw.templates = seedTemplates();
    if (!Array.isArray(raw.owners) || !raw.owners.length) raw.owners = seedOwners();
    if (!raw.patients || typeof raw.patients !== 'object') raw.patients = {};
    CFG = raw;
    return CFG;
  }

  function saveConfig() {
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(cfg()));
      SAVED_AT = new Date().toTimeString().slice(0, 8);
      return true;
    } catch (e) {
      return false;
    }
  }

  function tplById(id) {
    var hit = (cfg().templates || []).filter(function (t) { return t.id === id; });
    return hit.length ? hit[0] : null;
  }
  function ownerById(id) {
    var hit = (cfg().owners || []).filter(function (o) { return o.id === id; });
    return hit.length ? hit[0] : null;
  }
  function enabledTemplates() {
    return (cfg().templates || []).filter(function (t) { return t.status === '启用'; });
  }
  function activeOwners() {
    return (cfg().owners || []).filter(function (o) { return o.status === '启用'; });
  }
  function orgOptions() {
    var out = unique(activeOwners().map(function (o) { return o.unit; }));
    if (!out.length) out = unique(patients().map(function (p) { return p.unit; }));
    return out;
  }
  function ownerPairs(org) {
    var list = (cfg().owners || []).filter(function (o) { return !org || o.unit === org; });
    return [['', '跟随默认']].concat(list.map(function (o) {
      return [o.id, o.name + (o.status === '启用' ? '' : '（停用）')];
    }));
  }
  function firstOwnerOfOrg(org) {
    return (cfg().owners || []).filter(function (o) {
      return o.unit === org && o.status === '启用';
    })[0] || null;
  }

  /* ---------------- 计划推算 ---------------- */

  function planEff(tpl) {
    tpl = tpl || {};
    return {
      intervalMonths: Math.max(1, parseInt(tpl.intervalMonths, 10) || 3),
      secondIntervalMonths: Math.max(0, parseInt(tpl.secondIntervalMonths, 10) || 0),
      switchAtMonths: Math.max(0, parseInt(tpl.switchAtMonths, 10) || 0),
      durationMonths: Math.max(1, parseInt(tpl.durationMonths, 10) || 120)
    };
  }

  function planSeries(startDate, eff, count) {
    var out = [], today = parseDate(todayStr());
    if (!parseDate(startDate)) return out;
    var elapsed = 0;
    for (var i = 0; i < 240 && out.length < count; i++) {
      var step = (eff.secondIntervalMonths && eff.switchAtMonths && elapsed >= eff.switchAtMonths)
        ? eff.secondIntervalMonths : eff.intervalMonths;
      elapsed += step;
      if (elapsed > eff.durationMonths) break;
      var nd = addMonths(startDate, elapsed);
      var d = parseDate(nd);
      if (!d) break;
      if (!today || d > today) out.push(nd);
    }
    return out;
  }

  function effectiveTpl(p, st) {
    var c = cfg();
    if (st && st.templateId) {
      var picked = tplById(st.templateId);
      if (picked) return picked;
    }
    var def = tplById(c.defaults.templateId);
    if (def && def.status === '启用' && (def.cancer === '全部' || def.cancer === p.site)) return def;
    var bySite = enabledTemplates().filter(function (t) { return t.cancer === p.site; })[0];
    if (bySite) return bySite;
    var all = enabledTemplates().filter(function (t) { return t.cancer === '全部'; })[0];
    return all || (c.templates || [])[0] || { id: '', name: '未配置模板', intervalMonths: 3 };
  }

  function defaultStart(p) {
    var c = cfg();
    return c.defaults.startMode === 'offset'
      ? addDays(p.diagDate, c.defaults.startOffsetDays || 0)
      : (p.diagDate || '');
  }

  function planOf(p) {
    var c = cfg();
    var st = c.patients[p.id] || {};
    var tpl = effectiveTpl(p, st);
    var start = st.startDate || defaultStart(p);
    var eff = planEff(tpl);

    /* 计划次数：手填优先；未填则按模板时长 ÷ 间隔推算 */
    var planTimesManual = parseInt(st.planTimes, 10) > 0;
    var planTimes = planTimesManual ? parseInt(st.planTimes, 10) : Math.max(1, Math.floor(eff.durationMonths / eff.intervalMonths));

    /* 计划状态：进行中 / 已完成 / 已终止；死亡自动视为已终止 */
    var planStatus = st.planStatus || '进行中';
    var statusNote = st.statusNote || '';
    var statusDate = st.statusDate || '';
    var deadStopped = p.status === '死亡';
    if (deadStopped && planStatus === '进行中') {
      planStatus = '已终止';
      if (!statusNote) statusNote = '患者状态为死亡，计划自动终止';
    }
    var stopped = (planStatus === '已完成' || planStatus === '已终止');

    var series = stopped ? [] : planSeries(start, eff, 1);
    var auto = series.length ? series[0] : '';
    var orgOwner = st.org ? firstOwnerOfOrg(st.org) : null;
    var ownerKey = st.ownerId || (orgOwner ? orgOwner.id : '') || c.defaults.ownerId || '';
    var owner = ownerById(ownerKey);
    var method = st.method || tpl.method || c.defaults.method || '电话随访';
    return {
      rec: p, startDate: start, startManual: !!st.startDate,
      tpl: tpl, eff: eff,
      planTimes: planTimes, planTimesManual: planTimesManual,
      planStatus: planStatus, statusNote: statusNote, statusDate: statusDate,
      nextAuto: auto,
      nextDate: stopped ? '' : (st.nextDate || auto),
      nextManual: !stopped && !!st.nextDate,
      method: method, ownerId: ownerKey, ownerName: owner ? owner.name : '',
      org: st.org || (owner ? owner.unit : ''),
      note: st.note || '',
      personalized: !!(st.startDate || st.templateId || st.nextDate || st.method || st.ownerId || st.org || st.note ||
        st.planTimes || st.planStatus || st.statusNote),
      stopped: stopped
    };
  }

  /* ---------------- 患者 ---------------- */

  function patients() {
    return rawPatients().filter(function (p) { return p && p.id; });
  }
  function patientById(id) {
    var hit = patients().filter(function (p) { return p.id === id; });
    return hit.length ? hit[0] : null;
  }
  function currentPatient() {
    var st = window.postopConfigState;
    var p = st.patient ? patientById(st.patient) : null;
    if (!p) {
      p = patients()[0] || null;
      if (p) st.patient = p.id;
    }
    return p;
  }

  /* ---------------- 样式 ---------------- */

  function ensureStyles() {
    if (document.getElementById('po-cfg-styles')) return;
    var s = document.createElement('style');
    s.id = 'po-cfg-styles';
    s.textContent =
      '.po-cfg-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:14px 16px;background:#f8fafc;border:1px solid var(--border);border-radius:6px;margin-bottom:16px}' +
      '.po-cfg-head .who{font-size:15px;font-weight:700;color:#1f2937}' +
      '.po-cfg-head .meta{font-size:13px;color:#64748b}' +
      '.po-cfg-head .switch{margin-left:auto;display:flex;align-items:center;gap:8px;font-size:13px;color:#475569}' +
      '.po-cfg-form .form-group{display:flex;flex-direction:column}' +
      '.po-cfg-form .form-group>label{font-size:13px;font-weight:600;color:#475569;margin-bottom:6px}' +
      '.po-cfg-form .form-group .hint{font-size:12px;color:#94a3b8;margin-top:5px;line-height:1.6}' +
      '.po-cfg-form .required{color:#dc2626;margin-left:2px}' +
      '.po-cfg-form .po-cfg-opt{color:#94a3b8;font-weight:400;font-size:12px;margin-left:2px}' +
      '.po-cfg-form .po-cfg-field-err{border-color:#dc2626!important;background:#fef2f2!important}' +
      '.po-cfg-form input[type=date],.po-cfg-form select,.po-cfg-form textarea{width:100%;height:36px;padding:0 10px;border:1px solid #d1d8e0;border-radius:6px;font-size:13px;color:#1f2937;background:#fff}' +
      '.po-cfg-form textarea{height:auto;min-height:76px;padding:8px 10px;line-height:1.7;resize:vertical;font-family:inherit}' +
      '.po-cfg-form .full{grid-column:1/-1}' +
      '.po-cfg-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:18px;padding-top:16px;border-top:1px solid var(--border)}' +
      '.po-cfg-actions .right{margin-left:auto;display:flex;gap:8px}' +
      '.po-cfg-saved{font-size:12px;color:#15803d}' +
      '.po-cfg-warn{margin-bottom:14px;padding:10px 14px;border:1px solid #fde68a;border-left:4px solid #f59e0b;border-radius:6px;background:#fffbeb;color:#92400e;font-size:13px;line-height:1.7}' +
      '.po-cfg-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:4100;display:flex;align-items:center;justify-content:center;padding:20px}' +
      '.po-cfg-modal{background:#fff;border-radius:10px;width:min(720px,96vw);max-height:88vh;overflow:auto;box-shadow:0 20px 50px rgba(15,23,42,.2)}' +
      '.po-cfg-modal-h{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--border);font-size:15px;font-weight:700}' +
      '.po-cfg-modal-h button{border:0;background:transparent;font-size:20px;line-height:1;color:#94a3b8;cursor:pointer}' +
      '.po-cfg-modal-b{padding:16px 18px}' +
      '.po-cfg-modal-f{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--border);background:#f8fafc}' +
      '.po-cfg-kv{width:100%;border-collapse:collapse;font-size:13px}' +
      '.po-cfg-kv th,.po-cfg-kv td{padding:8px 10px;border-bottom:1px solid #eef2f7;text-align:left;vertical-align:top}' +
      '.po-cfg-kv th{width:132px;color:#64748b;font-weight:600;white-space:nowrap}' +
      '.po-cfg-seq{margin:0;padding:0;list-style:none;font-size:13px}' +
      '.po-cfg-seq li{display:flex;gap:14px;padding:4px 0;border-bottom:1px dashed #eef2f7}' +
      '.po-cfg-seq .d{width:104px;font-weight:600;color:#1f2937}' +
      '.po-cfg-seq .t{color:#64748b}' +
      '.po-cfg-sub{font-size:13px;font-weight:700;color:#334155;margin:16px 0 8px}' +
      '.po-cfg-empty{padding:36px 16px;text-align:center;color:#94a3b8;font-size:13px}';
    document.head.appendChild(s);
  }

  /* ---------------- 弹窗 ---------------- */

  function closeCfgModal() {
    var list = document.querySelectorAll('.po-cfg-mask');
    for (var i = 0; i < list.length; i++) list[i].parentNode.removeChild(list[i]);
  }
  window.closePoCfgModal = closeCfgModal;

  function openCfgModal(title, bodyHtml, footerHtml) {
    closeCfgModal();
    var mask = document.createElement('div');
    mask.className = 'po-cfg-mask';
    mask.innerHTML = '<div class="po-cfg-modal"><div class="po-cfg-modal-h"><span>' + cEsc(title) + '</span>' +
      '<button type="button" onclick="closePoCfgModal()">&times;</button></div>' +
      '<div class="po-cfg-modal-b">' + bodyHtml + '</div>' +
      '<div class="po-cfg-modal-f">' + (footerHtml || '<button class="btn btn-outline btn-sm" type="button" onclick="closePoCfgModal()">关闭</button>') + '</div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeCfgModal(); });
  }

  /* ---------------- 页面渲染 ---------------- */

  function gotoConfig(patientId) {
    if (patientId !== undefined) window.postopConfigState.patient = patientId || '';
    if (typeof setActiveMenu === 'function') { try { setActiveMenu('postop-followup'); } catch (e) { } }
    if (typeof updateBreadcrumb === 'function') { try { updateBreadcrumb('postop-followup', '随访配置'); } catch (e) { } }
    if (typeof window.renderPage === 'function') window.renderPage(ROUTE_ID);
  }

  function formHtml(p) {
    var c = cfg();
    var st = c.patients[p.id] || {};
    var pl = planOf(p);
    var tplOpts = [['', '跟随默认（' + (tplById(c.defaults.templateId) || {}).name + '）']]
      .concat((c.templates || []).map(function (t) {
        return [t.id, t.name + (t.status === '启用' ? '' : '（停用）')];
      }));
    var methodOpts = [['', '跟随模板（' + (pl.tpl.method || c.defaults.method) + '）']]
      .concat(METHODS.map(function (m) { return [m, m]; }));

    /* 负责机构：优先取该患者配置里记录的机构，其次取当前生效负责人的单位，最后取患者报告单位 */
    var ownerNow = ownerById(pl.ownerId);
    var orgCur = st.org || (ownerNow ? ownerNow.unit : '') || p.unit || '';
    var orgs = orgOptions();
    if (orgCur && orgs.indexOf(orgCur) < 0) orgs = [orgCur].concat(orgs);
    var orgPairs = [['', '跟随默认']].concat(orgs.map(function (o) { return [o, o]; }));
    var ownerOpts = [['', '跟随默认']].concat(
      (orgCur ? ownerPairs(orgCur) : ownerPairs('')).slice(1)
    );
    var ownerCur = st.ownerId || (orgCur ? '' : pl.ownerId);

    return '<div class="po-cfg-form"><div class="form-grid">' +
      '<div class="form-group"><label>随访开始时间<span class="required">*</span></label>' +
      '<input type="date" id="poCfgStart" value="' + cEsc(st.startDate || '') + '"></div>' +

      '<div class="form-group"><label>方案模板<span class="required">*</span></label>' +
      '<select id="poCfgTpl">' + selOpt(tplOpts, st.templateId || '') + '</select></div>' +

      '<div class="form-group"><label>下次随访时间<span class="required">*</span></label>' +
      '<input type="date" id="poCfgNext" value="' + cEsc(st.nextDate || '') + '"></div>' +

      '<div class="form-group"><label>随访方式<span class="required">*</span></label>' +
      '<select id="poCfgMethod">' + selOpt(methodOpts, st.method || '') + '</select></div>' +

      '<div class="form-group"><label>负责机构<span class="required">*</span></label>' +
      '<select id="poCfgOrg" onchange="poCfgOrgChange(this.value)">' + selOpt(orgPairs, orgCur) + '</select></div>' +

      '<div class="form-group"><label>负责人<span class="required">*</span></label>' +
      '<select id="poCfgOwner">' + selOpt(ownerOpts, ownerCur) + '</select></div>' +

      '<div class="form-group"><label>计划随访次数<span class="po-cfg-opt">（留空按模板推算）</span></label>' +
      '<input type="number" id="poCfgTimes" min="1" max="120" placeholder="按模板推算 " value="' +
      (pl.planTimesManual ? pl.planTimes : '') + '"></div>' +

      '<div class="form-group"><label>计划状态</label>' +
      '<select id="poCfgStatus" onchange="poCfgStatusChange(this.value)">' +
      selOpt([['进行中', '进行中'], ['已完成', '已完成'], ['已终止', '已终止']], pl.planStatus) + '</select></div>' +

      '<div class="form-group full" id="poCfgStatusWrap" style="' + (pl.planStatus === '进行中' ? 'display:none' : '') + '">' +
      '<label>状态变更说明<span class="po-cfg-opt">（完成 / 终止时填写）</span></label>' +
      '<input id="poCfgStatusNote" placeholder="如：已完成全部计划随访 / 患者转院终止随访" value="' + cEsc(pl.statusNote || '') + '">' +
      '<div class="hint">状态变更时间：' + cEsc(pl.statusDate || '保存时自动记录') + '</div></div>' +

      '<div class="form-group full"><label>个性化随访说明<span class="po-cfg-opt">（选填）</span></label>' +
      '<textarea id="poCfgNote" placeholder="按患者情况填写个性化安排">' + cEsc(st.note || '') + '</textarea></div>' +
      '</div>' +
      '<div class="po-cfg-actions">' +
      '<button class="btn btn-primary btn-sm" onclick="poCfgSave()">保存</button>' +
      '<button class="btn btn-outline btn-sm" onclick="poCfgOpenPlan(\'' + cEsc(p.id) + '\')">查看随访计划</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="poCfgResetRow(\'' + cEsc(p.id) + '\')">恢复默认</button>' +
      '<div class="right">' +
      '<button class="btn btn-outline btn-sm" onclick="navigateTo(\'postop-followup\')">返回列表</button>' +
      '</div></div></div>';
  }

  window.renderPostopConfig = function () {
    ensureStyles();
    var p = currentPatient();
    var body;

    if (!p) {
      body = '<div class="panel"><div class="panel-body"><div class="po-cfg-empty">' +
        '还没有可配置的患者，请先在「术后随访」录入或导入报告卡。' +
        '<div style="margin-top:14px"><button class="btn btn-primary btn-sm" onclick="navigateTo(\'postop-followup\')">去术后随访</button></div>' +
        '</div></div></div>';
    } else {
      var pl = planOf(p);
      body = '<div class="po-cfg-head">' +
        '<span class="who">' + cEsc(p.name) + '</span>' +
        '<span class="meta">' + cEsc(p.id) + ' · ' + cEsc(p.site || '-') + ' ' + cEsc(p.icd10 || '') +
        ' · 确诊 ' + cEsc(p.diagDate || '-') + ' · ' + cEsc(p.region || '-') + '</span>' +
        '</div>' +
        (pl.stopped ? '<div class="po-cfg-warn">该患者结局为「死亡」，随访计划已终止。</div>' : '') +
        '<div class="panel"><div class="panel-body">' + formHtml(p) + '</div></div>';
    }

    return body;
  };

  /* ---------------- 表单动作 ---------------- */

  window.poCfgPickPatient = function (pid) {
    window.postopConfigState.patient = pid || '';
    SAVED_AT = '';
    if (typeof window.renderPage === 'function') window.renderPage(ROUTE_ID);
  };

  function val(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  window.poCfgOrgChange = function (org) {
    var sel = document.getElementById('poCfgOwner');
    if (!sel) return;
    var pairs = ownerPairs(org || '');
    var keep = sel.value;
    var html = pairs.map(function (pr) {
      return '<option value="' + cEsc(pr[0]) + '">' + cEsc(pr[1]) + '</option>';
    }).join('');
    sel.innerHTML = html;
    /* 换了机构后，原负责人若不属于该机构则回到「跟随默认」 */
    var stillOk = pairs.some(function (pr) { return pr[0] === keep; });
    sel.value = stillOk ? keep : '';
  };

  function markField(id, bad) {
    var el = document.getElementById(id);
    if (!el) return;
    if (bad) el.classList.add('po-cfg-field-err');
    else el.classList.remove('po-cfg-field-err');
  }

  window.poCfgSave = function () {
    var p = currentPatient();
    if (!p) { toast('没有可保存的患者', 'error'); return; }
    var startDate = val('poCfgStart');
    var nextDate = val('poCfgNext');
    if (startDate && !parseDate(startDate)) { toast('随访开始时间格式不正确', 'error'); return; }
    if (nextDate && !parseDate(nextDate)) { toast('下次随访时间格式不正确', 'error'); return; }

    var c = cfg();
    var stOld = c.patients[p.id] || {};
    var planTimesRaw = val('poCfgTimes');
    if (planTimesRaw && !(parseInt(planTimesRaw, 10) >= 1 && parseInt(planTimesRaw, 10) <= 120)) {
      toast('计划随访次数须为 1–120 的整数', 'error');
      markField('poCfgTimes', true);
      return;
    }
    markField('poCfgTimes', false);

    var planStatus = val('poCfgStatus') || '进行中';
    var statusNote = val('poCfgStatusNote');
    /* 状态从「进行中」变更为其他时记录变更时间 */
    var statusDate = stOld.statusDate || '';
    if (planStatus !== (stOld.planStatus || '进行中')) {
      statusDate = fmtDate(new Date());
    }
    if (planStatus === '进行中') { statusNote = ''; statusDate = ''; }

    var form = {
      startDate: startDate,
      templateId: val('poCfgTpl'),
      nextDate: nextDate,
      method: val('poCfgMethod'),
      org: val('poCfgOrg'),
      ownerId: val('poCfgOwner'),
      note: val('poCfgNote'),
      planTimes: planTimesRaw,
      planStatus: planStatus === '进行中' ? '' : planStatus,
      statusNote: statusNote,
      statusDate: statusDate
    };

    /* 必填校验：按「本人填写 > 跟随默认」解析出的有效值判断 */
    var tplPick = form.templateId || c.defaults.templateId;
    var tplObj = tplById(tplPick);
    var startEff = form.startDate || defaultStart(p);
    var ownerPick = form.ownerId || c.defaults.ownerId;
    var ownerObj = ownerById(ownerPick);
    var orgEff = form.org || (ownerObj ? ownerObj.unit : '') || p.unit || '';
    var methodEff = form.method || (tplObj && tplObj.method) || c.defaults.method || '';

    var miss = [];
    if (!startEff) miss.push({ id: 'poCfgStart', label: '随访开始时间' });
    if (!tplObj) miss.push({ id: 'poCfgTpl', label: '方案模板' });
    if (!orgEff) miss.push({ id: 'poCfgOrg', label: '负责机构' });
    if (!ownerObj) miss.push({ id: 'poCfgOwner', label: '负责人' });
    if (!methodEff) miss.push({ id: 'poCfgMethod', label: '随访方式' });

    ['poCfgStart', 'poCfgTpl', 'poCfgOrg', 'poCfgOwner', 'poCfgMethod'].forEach(function (id) {
      markField(id, miss.some(function (m) { return m.id === id; }));
    });
    if (miss.length) {
      toast('请填写必填项：' + miss.map(function (m) { return m.label; }).join('、'), 'error');
      return;
    }

    /* 空值即删除该字段，表示跟随默认 */
    var rec = form;
    Object.keys(rec).forEach(function (k) { if (!rec[k]) delete rec[k]; });

    if (Object.keys(rec).length) c.patients[p.id] = rec;
    else delete c.patients[p.id];

    if (!saveConfig()) {
      toast('保存失败：浏览器存储不可用，表单内容已保留', 'error');
      return;
    }
    toast('已保存 ' + p.name + ' 的随访配置');
    if (typeof window.renderPage === 'function') window.renderPage(ROUTE_ID);
  };

  /** 计划状态切换：非「进行中」时展开说明输入框 */
  window.poCfgStatusChange = function (v) {
    var wrap = document.getElementById('poCfgStatusWrap');
    if (wrap) wrap.style.display = (v && v !== '进行中') ? '' : 'none';
  };

  window.poCfgResetRow = function (pid) {
    var p = patientById(pid);
    if (!p) return;
    var c = cfg();
    if (!c.patients[pid]) { toast('该患者当前就是默认配置'); return; }
    delete c.patients[pid];
    saveConfig();
    toast('已恢复默认配置：' + p.name);
    if (typeof window.renderPage === 'function') window.renderPage(ROUTE_ID);
  };

  window.poCfgOpenPlan = function (pid) {
    var p = patientById(pid) || currentPatient();
    if (!p) return;
    var pl = planOf(p);
    var seq = [];
    if (!pl.stopped && pl.nextDate) {
      var nd = parseDate(pl.nextDate), t0 = parseDate(todayStr());
      if (nd && t0 && nd > t0) seq = [pl.nextDate];
      seq = seq.concat(planSeries(pl.nextDate, pl.eff, 12 - seq.length));
    }

    var rows =
      '<tr><th>随访开始时间</th><td>' + cEsc(pl.startDate || '-') + '</td></tr>' +
      '<tr><th>方案模板</th><td>' + cEsc(pl.tpl.name) + '</td></tr>' +
      '<tr><th>随访间隔</th><td>每 ' + pl.eff.intervalMonths + ' 个月' +
      (pl.eff.secondIntervalMonths ? '，' + pl.eff.switchAtMonths + ' 个月后改为每 ' + pl.eff.secondIntervalMonths + ' 个月' : '') +
      '，计划时长 ' + pl.eff.durationMonths + ' 个月</td></tr>' +
      '<tr><th>计划随访次数</th><td>' + pl.planTimes + ' 次' + (pl.planTimesManual ? '（手动指定）' : '（按模板时长推算）') + '</td></tr>' +
      '<tr><th>计划状态</th><td>' + cEsc(pl.planStatus) +
      (pl.statusDate ? '　<span style="color:#64748b">变更于 ' + cEsc(pl.statusDate) + '</span>' : '') +
      (pl.statusNote ? '<div style="color:#b45309;font-size:12px;margin-top:4px">' + cEsc(pl.statusNote) + '</div>' : '') + '</td></tr>' +
      '<tr><th>下次随访时间</th><td>' + (pl.stopped ? '计划已' + cEsc(pl.planStatus) : cEsc(pl.nextDate || '-')) + '</td></tr>' +
      '<tr><th>随访方式</th><td>' + cEsc(pl.method) + '</td></tr>' +
      '<tr><th>负责机构</th><td>' + cEsc(pl.org || '未指派') + '</td></tr>' +
      '<tr><th>负责人</th><td>' + cEsc(pl.ownerName || '未指派') + '</td></tr>' +
      '<tr><th>个性化说明</th><td>' + (pl.note ? cEsc(pl.note) : '<span style="color:#94a3b8">无</span>') + '</td></tr>';

    var seqHtml = pl.stopped
      ? '<div class="po-cfg-sub">后续随访计划</div><div style="color:#b45309;font-size:13px">计划状态为「' +
        cEsc(pl.planStatus) + '」，不再生成后续随访' + (pl.statusNote ? '：' + cEsc(pl.statusNote) : '。') + '</div>'
      : '<div class="po-cfg-sub">后续随访计划（按当前配置推算，共 ' + pl.planTimes + ' 次）</div>' +
      (seq.length
        ? '<ul class="po-cfg-seq">' + seq.map(function (d, i) {
          return '<li><span class="d">' + cEsc(d) + '</span><span class="t">第 ' + (i + 1) + ' 次随访 · ' + cEsc(pl.method) + ' · ' + cEsc(pl.ownerName || '未指派') + '</span></li>';
        }).join('') + '</ul>'
        : '<div style="color:#94a3b8;font-size:13px">计划时长内已无可执行的随访日期。</div>');

    openCfgModal('随访计划查询 — ' + p.name + '（' + p.id + '）',
      '<table class="po-cfg-kv">' + rows + '</table>' + seqHtml,
      '<button class="btn btn-primary btn-sm" type="button" onclick="closePoCfgModal()">关闭</button>');
  };

  window.poCfgResetAll = function () {
    CFG = null;
    try { localStorage.removeItem(CFG_KEY); } catch (e) { }
    SAVED_AT = '';
    if (typeof window.renderPage === 'function') window.renderPage(ROUTE_ID);
    toast('已恢复默认配置');
  };

  window.postopPlanOf = function (pid) {
    var p = patientById(pid);
    return p ? planOf(p) : null;
  };

  /* ---------------- 路由 ---------------- */

  var prevRender = window.renderPage;
  if (typeof prevRender === 'function') {
    window.renderPage = function (id) {
      if (id === ROUTE_ID) {
        var pc = document.getElementById('pageContainer');
        if (pc) pc.innerHTML = window.renderPostopConfig();
        if (typeof autoSizeSelects === 'function') { try { autoSizeSelects(); } catch (e) { } }
        var mc = document.getElementById('mainContent');
        if (mc) mc.scrollTop = 0;
        return;
      }
      return prevRender.apply(this, arguments);
    };
  }

  window.postopOpenConfig = function (patientId) { gotoConfig(patientId); };
  window.poCfgGoto = function (patientId) { gotoConfig(patientId); };
})();
