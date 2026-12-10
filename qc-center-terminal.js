/* ============================================================================
 * qc-center-terminal.js — 数据质控中心 · 模块五（终末期数据与多轮质控）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案_001.docx》第六章：
 *   P13 终末数据采集（6.2）
 *   P14 多轮质控任务列表 + 任务详情（6.3）
 *   P15 预警中心（6.4）
 *
 * 业务口径：
 *   · 终末数据按患者身份证号存一份（QCC.db.terminal），字段与校验在
 *     qc-center-shell.js 的 QCC.saveTerminal 内——「死亡」必须有死亡日期与死因，
 *     「存活」时死亡字段一律清空，避免出现「存活 + 有死亡日期」的自相矛盾。
 *   · 死因只能从 QCC.DEATH_CAUSES 字典选，编码由字典带出且只读（方案 6.2）。
 *   · 多轮质控：同一患者每轮一条任务（QCC.db.rounds），已关闭 / 已验证的任务可发起
 *     round_no + 1（QCC.startNextRound）；列表默认按风险等级降序，高风险行带红条。
 *   · 预警中心：未处理项浅红背景，标记已处理就地更新不跳页（方案 6.4）。
 *
 * 依赖：qc-center-shell.js（window.QCC）必须先加载。本文件不改壳，只注册路由与动作。
 * ========================================================================== */
(function () {
  'use strict';

  if (!window.QCC || !window.QCC.__shell) {
    console.warn('[qcc-terminal] 未找到 QCC 共享壳，qc-center-shell.js 必须先加载');
    return;
  }

  var QCC = window.QCC;
  var E = QCC.E;

  /* ---------------- 模块内状态 ---------------- */
  var TERM = { cur: '' };      /* 当前选中的患者身份证号 */
  var RND_F = {};              /* 多轮质控列表筛选，key 即控件 id */
  var ALR_F = {};              /* 预警中心筛选，key 即控件 id */
  var rndVerifyModal = null;   /* 验证不通过弹窗句柄 */

  /* ---------------- 小工具 ---------------- */
  function el(id) { return document.getElementById(id); }

  function go(id) {
    if (typeof window.navigateTo === 'function') window.navigateTo(id);
    else QCC.rerender();
  }

  function opBtn(label, action, arg, cls) {
    return '<button type="button" class="btn btn-sm ' + (cls || 'btn-ghost') +
      '" data-qcc="' + E(action) + '" data-arg="' + E(arg) + '">' + E(label) + '</button>';
  }

  /* 读单选组：以 .checked 属性为准（浏览器与轻量 DOM 一致），
     都没有时再看初始 checked 属性——先看属性会把用户改选后的值读成旧值。 */
  function radioValue(root, name) {
    if (!root) return '';
    var all = root.querySelectorAll('input[name="' + name + '"]');
    var i;
    for (i = 0; i < all.length; i++) if (all[i].checked) return all[i].value;
    for (i = 0; i < all.length; i++) if (all[i].hasAttribute('checked')) return all[i].value;
    return '';
  }

  function v(id) {
    var n = el(id);
    return n ? String(n.value == null ? '' : n.value) : '';
  }
  function val(id) { return v(id).trim(); }

  function formError(root, fieldId, msg) {
    if (!root) return;
    var grp = root.querySelector('.form-group[data-field="' + fieldId + '"]');
    if (!grp) return;
    grp.classList.add('invalid');
    var err = grp.querySelector('.field-error');
    if (err) err.textContent = msg;
  }
  function clearFieldError(root, fieldId) {
    if (!root) return;
    var grp = root.querySelector('.form-group[data-field="' + fieldId + '"]');
    if (!grp) return;
    grp.classList.remove('invalid');
    var err = grp.querySelector('.field-error');
    if (err) err.textContent = '';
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

  /* 专科画像提供的患者主索引（specialty-portrait.js）。本模块加载时可能尚未定义，惰性取。 */
  function tumorEvents() {
    var list = window.tumorEvents;
    return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
  }

  /* 患者选择器数据源：按身份证号去重，保留首次出现的记录（同名第二原发不重复列出）。
     兜底：已有终末数据但主索引里取不到的患者，仍列出来，避免数据「看不见」。 */
  function patientList() {
    var seen = {}, out = [];
    tumorEvents().forEach(function (r) {
      var idNo = String(r && r.idNo || '');
      if (!idNo || seen[idNo]) return;
      seen[idNo] = true;
      out.push({ idNo: idNo, patient: r.patient || '—', hospital: r.hospital || '', tumorId: r.id || '' });
    });
    Object.keys(QCC.db.terminal || {}).forEach(function (idNo) {
      if (seen[idNo]) return;
      seen[idNo] = true;
      out.push({ idNo: idNo, patient: '—', hospital: '', tumorId: '' });
    });
    return out;
  }

  /* ============================================================================
   * P13 终末数据采集（方案 6.2）
   * ========================================================================== */

  /* 记录 → 表单值。日期统一裁成 YYYY-MM-DD，和 <input type=date> 的取值格式一致。 */
  function valuesOf(rec) {
    var r = rec || {};
    var fx = r.treatmentEffect || {};
    return {
      vitalStatus: r.vitalStatus || '存活',
      ecog: r.ecog == null ? '' : String(r.ecog),
      deathDate: r.deathDate ? String(r.deathDate).slice(0, 10) : '',
      deathPlace: r.deathPlace || '',
      deathTumorRel: r.deathTumorRel || '',
      deathCause: r.deathCause || '',
      deathCauseCode: r.deathCauseCode || '',
      followUps: (r.followUps || []).map(function (f) {
        return { date: f.date ? String(f.date).slice(0, 10) : '', text: f.text || '' };
      }),
      treatmentEffect: { best: fx.best || '', last: fx.last || '', evalDate: fx.evalDate ? String(fx.evalDate).slice(0, 10) : '' }
    };
  }

  /* 完整度口径：已填字段 / 应填字段。
     应填集合随生存状态变化——存活时不计死亡相关字段（方案 6.2 的展开逻辑）。 */
  function completeOf(values) {
    var req = 0, filled = 0;
    function add(done) { req++; if (done) filled++; }
    var vl = values.vitalStatus || '存活';
    add(!!values.vitalStatus);
    add(values.ecog !== '' && values.ecog != null);
    if (vl === '死亡') {
      add(!!values.deathDate);
      add(!!values.deathCause);
      add(!!values.deathCauseCode || values.deathCause === '死因不详');
      add(!!values.deathPlace);
      add(!!values.deathTumorRel);
    }
    var fx = values.treatmentEffect || {};
    add(!!fx.best);
    add(!!fx.last);
    add(!!fx.evalDate);
    add((values.followUps || []).length > 0);
    return filled + '/' + req;
  }

  function readFollowUps(root) {
    if (!root) return [];
    var out = [];
    Array.prototype.forEach.call(root.querySelectorAll('.qct-follow-row'), function (row) {
      var d = row.querySelector('.qct-follow-date');
      var t = row.querySelector('.qct-follow-text');
      var date = d ? String(d.value || '').trim() : '';
      var text = t ? String(t.value || '').trim() : '';
      if (!date && !text) return;
      out.push({ date: date, text: text });
    });
    return out;
  }

  function readValues(root) {
    var vital = radioValue(root, 'termVital') || '存活';
    var ecog = radioValue(root, 'termEcog');
    var causeName = val('termDeathCause');
    var dc = QCC.deathCauseOf(causeName);
    return {
      vitalStatus: vital,
      ecog: ecog === '' ? '' : Number(ecog),
      deathDate: val('termDeathDate'),
      deathPlace: val('termDeathPlace'),
      deathTumorRel: val('termDeathTumorRel'),
      deathCause: causeName,
      /* 编码永远由字典带出，不从界面读，避免编码被手改 */
      deathCauseCode: dc ? dc.code : '',
      followUps: readFollowUps(root),
      treatmentEffect: {
        best: val('termFxBest'),
        last: val('termFxLast'),
        evalDate: val('termFxEvalDate')
      }
    };
  }

  /* 右上角完整度就地刷新：只改文本，不重渲染，避免丢掉正在填的内容 */
  function updateComplete() {
    var root = document.querySelector('.qcc-page');
    var box = el('qctCompleteText');
    if (!root || !box) return;
    box.textContent = completeOf(readValues(root));
  }
  QCC.termCompleteRefresh = updateComplete;

  function patientSelect(patients, cur) {
    if (!patients.length) return '<select class="qcc-rolebar qct-patselect" disabled><option>暂无患者</option></select>';
    return '<select class="qcc-rolebar qct-patselect" id="qctPatientSel" onchange="QCC.termPickPatient(this.value)" ' +
      'title="选择患者后载入其终末数据">' +
      patients.map(function (p) {
        return '<option value="' + E(p.idNo) + '"' + (p.idNo === cur ? ' selected' : '') + '>' +
          E(p.patient + ' / ' + String(p.idNo).slice(-4) + ' / ' + (p.hospital || '—')) + '</option>';
      }).join('') + '</select>';
  }

  function ecogHtml(val0) {
    var opts = QCC.ECOG_LEVELS.map(function (l) {
      var on = String(l.v) === String(val0);
      return '<label class="qct-ecog-item' + (on ? ' is-on' : '') + '">' +
        '<input type="radio" name="termEcog" value="' + l.v + '"' + (on ? ' checked' : '') +
        ' onchange="QCC.termEcogChange(this)">' +
        '<span class="qct-ecog-v">' + l.v + ' 分</span>' +
        '<span class="qct-ecog-text">' + E(l.text) + '</span></label>';
    }).join('');
    return '<label><span class="qcc-req">*</span>ECOG 评分</label>' +
      '<div class="qct-ecog">' + opts + '</div>' +
      '<div class="qcc-hint">0 = 活动能力完全正常，5 = 死亡。每个分值右侧为释义，录入时对照选择。</div>' +
      '<div class="field-error"></div>';
  }

  function causeItems(q) {
    q = String(q || '').trim().toLowerCase();
    var hits = QCC.DEATH_CAUSES.filter(function (c) {
      if (!q) return true;
      return (c.name + ' ' + c.code + ' ' + c.cat).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 30);
    if (!hits.length) return '<div class="qcc-empty">没有匹配的死因（可按名称或编码搜索）</div>';
    return hits.map(function (c) {
      return '<button type="button" class="qct-cause-item" data-qcc="termCausePick" data-arg="' + E(c.name) + '">' +
        '<span class="qct-cause-code">' + E(c.code || '—') + '</span>' +
        '<span>' + E(c.name) + '</span>' +
        '<span class="qct-cause-cat">' + E(c.cat) + '</span></button>';
    }).join('');
  }

  function followRowHtml(f) {
    return '<div class="qct-follow-row">' +
      '<input type="date" class="qct-follow-date" value="' + E(f.date || '') + '" onchange="QCC.termCompleteRefresh()">' +
      '<input type="text" class="qct-follow-text" value="' + E(f.text || '') +
        '" placeholder="本次随访内容（症状、治疗、复查结果等）" oninput="QCC.termCompleteRefresh()">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="termDelFollow">删除</button>' +
      '</div>';
  }

  function deathPanel(values) {
    var isDeath = values.vitalStatus === '死亡';
    var name = values.deathCause;
    var dc = QCC.deathCauseOf(name);
    var code = dc ? (dc.code || '—') : (values.deathCauseCode || '');
    return '<div class="panel" id="termDeathPanel" style="display:' + (isDeath ? '' : 'none') + '">' +
      '<div class="panel-header"><span>死亡相关信息</span>' +
        '<span class="qct-panel-hint">生存状态为「死亡」时填写</span></div>' +
      '<div class="panel-body"><div class="qcc-form-grid">' +
        QCC.field({
          id: 'termDeathDate', label: '死亡日期', type: 'date', required: true,
          value: values.deathDate, hint: '以死亡医学证明书的签发日期为准'
        }) +
        QCC.field({
          id: 'termDeathPlace', label: '死亡地点', type: 'select',
          options: ['医院', '居家', '养老机构', '其他', '不详'],
          placeholder: '请选择', value: values.deathPlace
        }) +
        QCC.field({
          id: 'termDeathTumorRel', label: '是否肿瘤相关', type: 'select',
          options: ['肿瘤相关', '非肿瘤相关', '待判定'],
          placeholder: '请选择', value: values.deathTumorRel
        }) +
        /* 搜索下拉：输入即筛选字典，选中后写隐藏域并带出编码 */
        '<div class="form-group qcc-field" data-field="termDeathCause">' +
          '<label for="termCauseSearch"><span class="qcc-req">*</span>死亡原因</label>' +
          '<input id="termCauseSearch" type="text" autocomplete="off" value="' + E(name) +
            '" placeholder="输入名称或编码搜索，如「肺」或「C34」"' +
            ' oninput="QCC.termCauseSearch(this.value)" onfocus="QCC.termCauseOpen()">' +
          '<div id="termCauseResults" class="qct-cause-results"></div>' +
          '<input id="termDeathCause" type="hidden" value="' + E(name) + '">' +
          '<div class="qcc-hint">从死因字典中选择，编码由字典自动带出。</div>' +
          '<div class="field-error"></div>' +
        '</div>' +
        '<div class="form-group qcc-field" data-field="termDeathCauseCode">' +
          '<label for="termDeathCauseCode">死亡原因编码</label>' +
          '<input id="termDeathCauseCode" class="qct-readonly" type="text" readonly value="' + E(code) + '">' +
          '<div class="qcc-hint">随死亡原因自动带出，不可手动编辑，避免编码录入错误。</div>' +
          '<div class="field-error"></div>' +
        '</div>' +
      '</div></div></div>';
  }

  function renderTerminal(pageId) {
    var patients = patientList();
    /* 无参调用（菜单进入，壳的 routes 不带参）时按定长 id 兜底；
       带竖线的深链 qcc-terminal|<身份证号> 原样保留，既做面包屑也取患者 */
    var id = String(pageId || 'qcc-terminal');
    var idNo = id.indexOf('|') >= 0 ? id.slice(id.indexOf('|') + 1) : '';
    /* 未带身份证号时优先回到上次查看的患者：保存后 QCC.rerender() 的页面 id 是裸的
       qcc-terminal，若这里直接落到第一位患者，保存完就会「跳走」 */
    if (!idNo) idNo = TERM.cur || (patients.length ? patients[0].idNo : '');
    TERM.cur = idNo;

    var pat = null;
    patients.forEach(function (p) { if (!pat && p.idNo === idNo) pat = p; });
    if (!pat && idNo) pat = { idNo: idNo, patient: '—', hospital: '', tumorId: '' };

    var rec = idNo ? QCC.terminalOf(idNo) : null;
    var values = valuesOf(rec);

    var headMeta = '<span class="qct-meta" id="qctMeta">数据完整度 <b id="qctCompleteText">' +
        E(completeOf(values)) + '</b>' +
        '</span>' +
        '<span class="qct-meta">' +
        (rec && rec.updatedAt
          ? '最后更新：' + E(rec.updatedBy || '—') + ' · ' + E(rec.updatedAt)
          : '尚未录入') + '</span>';

    if (!idNo) {
      return QCC.page({
        id: pageId, title: '终末数据采集',
        sub: '按患者录入生存状态、ECOG、死因、随访与终末疗效评价。',
        body: QCC.alert('患者主索引尚未加载，暂时无法录入终末数据。', 'info') + QCC.empty('暂无可选患者')
      });
    }

    var body =
      QCC.alert('数据完整度按「已填 / 应填」计算；生存状态为「死亡」时，死亡日期与死亡原因为必填。完整度随录入实时更新，保存后写入患者档案。', 'info') +
      '<div class="qct-patbar">' +
        '<span class="qct-patbar-label">当前患者</span>' +
        '<b>' + E(pat.patient || '—') + '</b>' +
        '<span class="qcc-muted qcc-mono">' + E(idNo) + '</span>' +
        (pat.hospital ? '<span class="qcc-muted">' + E(pat.hospital) + '</span>' : '') +
      '</div>' +
      '<div class="panel"><div class="panel-header"><span>基本信息</span></div><div class="panel-body">' +
        '<div class="qcc-form-grid">' +
          QCC.field({
            id: 'termVital', label: '生存状态', type: 'radio', required: true, wide: true,
            options: [{ value: '存活', label: '存活' }, { value: '死亡', label: '死亡' }],
            value: values.vitalStatus, onchange: 'QCC.termVitalChange(this)'
          }) +
          '<div class="form-group qcc-field qcc-field-wide" data-field="termEcog">' +
            ecogHtml(values.ecog) +
          '</div>' +
        '</div>' +
      '</div></div>' +
      deathPanel(values) +
      '<div class="panel"><div class="panel-header"><span>长期随访记录</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-qcc="termAddFollow">添加一次随访</button></div>' +
        '<div class="panel-body"><div id="termFollowList">' +
          (values.followUps.length ? values.followUps.map(followRowHtml).join('') : '') +
        '</div>' +
        '<div class="qcc-hint">可重复添加，每行记录「日期 + 内容」；点击「删除」移除该条。</div></div></div>' +
      '<div class="panel"><div class="panel-header"><span>终末疗效评价</span></div><div class="panel-body">' +
        '<div class="qcc-form-grid">' +
          QCC.field({
            id: 'termFxBest', label: '最佳疗效', type: 'select',
            options: ['CR', 'PR', 'SD', 'PD'], placeholder: '请选择', value: values.treatmentEffect.best,
            hint: '治疗全程达到的最好疗效'
          }) +
          QCC.field({
            id: 'termFxLast', label: '最近疗效', type: 'select',
            options: ['CR', 'PR', 'SD', 'PD'], placeholder: '请选择', value: values.treatmentEffect.last,
            hint: '最近一次评价结果'
          }) +
          QCC.field({
            id: 'termFxEvalDate', label: '评价日期', type: 'date', value: values.treatmentEffect.evalDate
          }) +
        '</div>' +
      '</div></div>' +
      '<div class="qcc-form-foot">' +
        '<button type="button" class="btn btn-primary" data-qcc="termSave">保存终末数据</button>' +
      '</div>';

    return QCC.page({
      id: id,
      title: '终末数据采集',
      sub: '患者生存状态、ECOG 评分、死亡原因与长期随访的终末记录；保存后用于生存分析与终末质控。',
      actions: headMeta + patientSelect(patients, idNo),
      body: body
    });
  }

  /* ---- P13 交互 ---- */
  QCC.termPickPatient = function (idNo) {
    if (!idNo) { TERM.cur = ''; go('qcc-terminal'); return; }
    TERM.cur = idNo;
    go('qcc-terminal|' + idNo);
  };

  /* 生存状态即时切换：只切死亡区块的显示，不整页重渲染（避免丢输入） */
  QCC.termVitalChange = function (node) {
    var isDeath = node && node.value === '死亡';
    var panel = el('termDeathPanel');
    if (panel) panel.style.display = isDeath ? '' : 'none';
    var root = document.querySelector('.qcc-page');
    if (!isDeath) {
      clearFieldError(root, 'termDeathDate');
      clearFieldError(root, 'termDeathCause');
    }
    updateComplete();
  };

  QCC.termEcogChange = function (node) {
    if (node && node.closest) {
      var group = node.closest('.qct-ecog');
      if (group) {
        Array.prototype.forEach.call(group.querySelectorAll('.qct-ecog-item'), function (it) {
          it.classList.remove('is-on');
        });
      }
      var label = node.closest('.qct-ecog-item');
      if (label) label.classList.add('is-on');
    }
    updateComplete();
  };

  /* 展开候选列表：只铺选项，不动已选值（聚焦不该把编码清掉） */
  QCC.termCauseOpen = function () {
    var box = el('termCauseResults');
    if (box) box.innerHTML = causeItems(val('termCauseSearch'));
  };

  /* 死因搜索：边输入边筛选。输入内容与已选值不一致时清掉已选值与编码，
     避免「选过肺恶性肿瘤、又改成胃」时还留着旧编码。 */
  QCC.termCauseSearch = function (q) {
    var box = el('termCauseResults');
    var hid = el('termDeathCause');
    var codeEl = el('termDeathCauseCode');
    var hit = String(q || '').trim();
    if (hid && hid.value !== hit) {
      hid.value = '';
      if (codeEl) codeEl.value = '';
    }
    if (box) box.innerHTML = causeItems(hit);
    updateComplete();
  };

  QCC.termCausePick = function (name) {
    var c = QCC.deathCauseOf(name);
    if (!c) return;
    var search = el('termCauseSearch');
    var hid = el('termDeathCause');
    var code = el('termDeathCauseCode');
    var box = el('termCauseResults');
    if (search) search.value = c.name;
    if (hid) hid.value = c.name;
    if (code) code.value = c.code || '—';
    if (box) box.innerHTML = '';
    clearFieldError(document.querySelector('.qcc-page'), 'termDeathCause');
    updateComplete();
  };

  QCC.termAddFollow = function () {
    var host = el('termFollowList');
    if (!host) return;
    var div = document.createElement('div');
    div.className = 'qct-follow-row';
    div.innerHTML = '<input type="date" class="qct-follow-date" onchange="QCC.termCompleteRefresh()">' +
      '<input type="text" class="qct-follow-text" placeholder="本次随访内容（症状、治疗、复查结果等）" ' +
        'oninput="QCC.termCompleteRefresh()">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-qcc="termDelFollow">删除</button>';
    host.appendChild(div);
    var t = div.querySelector('.qct-follow-text');
    if (t) t.focus();
    updateComplete();
  };

  QCC.termDelFollow = function (arg, node) {
    var row = node && node.closest ? node.closest('.qct-follow-row') : null;
    if (!row) return;
    if (row.parentNode) row.parentNode.removeChild(row);
    updateComplete();
  };

  QCC.termSave = function () {
    var pid = TERM.cur;
    var root = document.querySelector('.qcc-page');
    if (!root) return;
    /* 页面 id 带竖线时会直接定位到该患者；取不到时退回选择器当前值 */
    var sel = el('qctPatientSel');
    if (sel && sel.value) pid = sel.value;
    if (!pid) { QCC.toast('请先选择患者', 'error'); return; }

    clearErrors(root);
    var data = readValues(root);

    /* 方案 6.2 口径：死亡必填日期与死因；ECOG 为必填。错误贴在对应字段下，
       saveTerminal 仍会再校验一次（视图层与数据层双保险）。 */
    var ok = true;
    if (data.vitalStatus === '死亡') {
      if (!data.deathDate) { formError(root, 'termDeathDate', '请填写死亡日期'); ok = false; }
      if (!data.deathCause) { formError(root, 'termDeathCause', '请从死因字典中选择死亡原因'); ok = false; }
    }
    if (data.ecog === '') { formError(root, 'termEcog', '请选择 ECOG 评分'); ok = false; }
    if (!ok) { focusFirstError(root); return; }

    var res = QCC.saveTerminal(pid, data);
    if (!res.ok) {
      if (String(res.msg).indexOf('死亡日期') >= 0) formError(root, 'termDeathDate', res.msg);
      else if (String(res.msg).indexOf('死亡原因') >= 0) formError(root, 'termDeathCause', res.msg);
      QCC.toast(res.msg, 'error');
      focusFirstError(root);
      return;
    }
    QCC.toast('终末数据已保存');
    /* 保存后留在当前患者，重渲染以刷新「完整度 / 最后更新」 */
    QCC.rerender();
  };

  /* ============================================================================
   * P14 多轮质控任务列表（方案 6.3）
   * ========================================================================== */

  var RISK_ORDER = { '高': 3, '中': 2, '低': 1 };

  function riskBadge(risk) {
    var cls = risk === '高' ? 'badge-danger' : (risk === '中' ? 'badge-orange' : 'badge-neutral');
    return QCC.badge(risk || '—', cls);
  }

  function roundTag(n) {
    return '<span class="qct-round-tag">第 ' + E(n) + ' 轮</span>';
  }

  function roundOptions() {
    var seen = {}, out = [];
    QCC.db.rounds.forEach(function (r) {
      if (seen[r.round]) return;
      seen[r.round] = true;
      out.push(r.round);
    });
    out.sort(function (a, b) { return a - b; });
    return out.map(function (n) { return { value: n, label: '第 ' + n + ' 轮' }; });
  }

  function filteredRounds() {
    var list = QCC.db.rounds.slice();
    if (RND_F.rndfRound) list = list.filter(function (r) { return String(r.round) === String(RND_F.rndfRound); });
    if (RND_F.rndfRisk) list = list.filter(function (r) { return r.risk === RND_F.rndfRisk; });
    if (RND_F.rndfStatus) list = list.filter(function (r) { return r.status === RND_F.rndfStatus; });
    if (RND_F.rndfDept) list = list.filter(function (r) { return r.dept === RND_F.rndfDept; });
    if (RND_F.rndfKw) {
      var kw = String(RND_F.rndfKw).toLowerCase();
      list = list.filter(function (r) {
        return [r.id, r.patient, r.patientIdNo, r.tumorId, r.note].join(' ').toLowerCase().indexOf(kw) >= 0;
      });
    }
    if (RND_F.rndfFrom) list = list.filter(function (r) { return String(r.createdAt || '').slice(0, 10) >= RND_F.rndfFrom; });
    if (RND_F.rndfTo) list = list.filter(function (r) { return String(r.createdAt || '').slice(0, 10) <= RND_F.rndfTo; });
    if (RND_F.rndfAlert) list = list.filter(function (r) {
      return (QCC.db.alerts || []).some(function (a) {
        return (a.taskId === r.id || (r.eventId && a.eventId === r.eventId)) && a.status === RND_F.rndfAlert;
      });
    });

    /* 默认风险降序（高 → 中 → 低），同级按创建时间倒序 */
    list.sort(function (a, b) {
      var ra = RISK_ORDER[a.risk] || 0, rb = RISK_ORDER[b.risk] || 0;
      if (ra !== rb) return rb - ra;
      return String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1;
    });
    return list;
  }

  function roundsFilters() {
    return QCC.filterBar([
      { id: 'rndfKw', label: '患者 / 编号', value: RND_F.rndfKw, onchange: 'QCC.rndFilter(this)' },
      { id: 'rndfRound', label: '轮次', type: 'select', options: roundOptions(), value: RND_F.rndfRound, onchange: 'QCC.rndFilter(this)' },
      { id: 'rndfRisk', label: '风险等级', type: 'select', options: ['高', '中', '低'], value: RND_F.rndfRisk, onchange: 'QCC.rndFilter(this)' },
      { id: 'rndfStatus', label: '状态', type: 'select', options: QCC.STATUSES, value: RND_F.rndfStatus, onchange: 'QCC.rndFilter(this)' },
      { id: 'rndfFrom', label: '创建起始日', type: 'date', value: RND_F.rndfFrom, onchange: 'QCC.rndFilter(this)', hidden: true },
      { id: 'rndfTo', label: '创建截止日', type: 'date', value: RND_F.rndfTo, onchange: 'QCC.rndFilter(this)', hidden: true },
      { id: 'rndfDept', label: '科室', type: 'select', options: QCC.DEPTS, value: RND_F.rndfDept, onchange: 'QCC.rndFilter(this)', hidden: true },
      { id: 'rndfAlert', label: '关联预警', type: 'select', options: ['待处理', '已处理'], value: RND_F.rndfAlert, onchange: 'QCC.rndFilter(this)', hidden: true }
    ], {
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="rndFilterReset">重置筛选</button>'
    });
  }

  function roundRow(t) {
    var canNext = t.status === '已验证' || t.status === '关闭';
    return '<tr class="' + (t.risk === '高' ? 'qcc-row-high' : '') + '">' +
      '<td><a href="javascript:void(0)" class="qcc-op-link qcc-mono" data-qcc="rndOpen" data-arg="' + E(t.id) + '">' +
        E(t.id) + '</a></td>' +
      '<td><div>' + E(t.patient || '—') + '</div>' +
        '<div class="qcc-muted qct-sub">' + E((t.tumorId || '—') + (t.patientIdNo ? ' · ' + String(t.patientIdNo).slice(-4) : '')) + '</div></td>' +
      '<td>' + roundTag(t.round) + '</td>' +
      '<td>' + riskBadge(t.risk) + '</td>' +
      '<td>' + QCC.statusBadge(t.status) + '</td>' +
      '<td class="qcc-nowrap qcc-mono qct-sub">' + E(t.createdAt || '—') + '</td>' +
      '<td class="qcc-nowrap">' + opBtn('查看', 'rndOpen', t.id) + ' ' +
        opBtn('处理', 'rndHandle', t.id) +
        (canNext ? ' ' + opBtn('发起新一轮', 'rndNext', t.id, 'btn-primary') : '') + '</td>' +
      '</tr>';
  }

  /* 最终准确性证据：沿用 QCC 指标卡与页面外壳，不新增视觉体系 */
  function evidenceBar() {
    var openTasks = (QCC.db.rounds || []).filter(function (r) {
      return r.status !== '已验证' && r.status !== '关闭';
    }).length;
    var openAlerts = QCC.openAlertCount ? QCC.openAlertCount() :
      (QCC.db.alerts || []).filter(function (a) { return a.status === '待处理'; }).length;
    return '<div class="qcc-kpis">' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">未闭环任务</div><div class="qcc-kpi-value">' + openTasks + '</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">待处理预警</div><div class="qcc-kpi-value">' + openAlerts + '</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">最终准确性</div><div class="qcc-kpi-value">' +
        (openTasks || openAlerts ? '仍有待处理' : '证据齐备') + '</div></div>' +
      '<div class="qcc-kpi"><div class="qcc-kpi-label">数据范围</div><div class="qcc-kpi-value">样例数据</div></div>' +
      '</div>';
  }

  function renderRounds() {
    var list = filteredRounds();
    var high = QCC.db.rounds.filter(function (r) { return r.risk === '高'; }).length;
    var pending = QCC.db.rounds.filter(function (r) { return r.status === '待分配'; }).length;

    var body = roundsFilters() +
      '<div class="qct-sumline">共 <b>' + QCC.db.rounds.length + '</b> 条质控任务（当前筛选 ' + list.length +
        ' 条），高风险 ' + high + ' 条，待分配 ' + pending + ' 条。列表按风险等级降序，高风险行左侧带红色竖条。</div>' +
      (list.length
        ? '<div class="table-wrap"><table class="data-table qct-table"><thead><tr>' +
            '<th>任务编号</th><th>关联患者</th><th>轮次</th><th>风险等级</th><th>状态</th><th>创建时间</th><th>操作</th>' +
          '</tr></thead><tbody>' + list.map(roundRow).join('') + '</tbody></table></div>'
        : QCC.empty('当前筛选条件下没有质控任务'));

    return QCC.page({
      id: 'qcc-rounds',
      title: '多轮质控任务',
      sub: '同一患者可按轮次反复质控；已关闭 / 已验证的任务可发起下一轮，自动创建 round_no + 1 的新任务并关联同一患者。',
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="rndGoRetro">回溯验证</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-qcc="rndGoArchive">归档交付</button>',
      body: evidenceBar() + body
    });
  }

  /* ============================================================================
   * P14 任务详情（复用 P02 事件详情页的结构与状态流转逻辑，头部加轮次标识）
   * ========================================================================== */

  function kv(label, valueHtml) {
    return '<div class="qct-kv"><span class="qct-kv-l">' + E(label) + '</span>' +
      '<span class="qct-kv-v">' + valueHtml + '</span></div>';
  }

  /* 与 P02 一致：按状态给出可执行动作。差异说明：任务本身已带科室 / 医生，
     故「待分配」的动作叫「开始处理」，其余（提交修正 / 升级 / 验证 / 关闭）口径不变。 */
  function roundActionBar(t) {
    if (t.status === '关闭') return '<span class="qcc-muted">任务已关闭，只读</span>';
    var btns = [];
    if (t.status === '待分配' && (QCC.role() === 'owner' || QCC.can('event.assign'))) {
      btns.push(opBtn('开始处理', 'rndBegin', t.id, 'btn-primary'));
    }
    if (t.status === '处理中') {
      if (QCC.can('event.submitFix')) btns.push(opBtn('提交修正', 'rndFix', t.id, 'btn-primary'));
      if (QCC.can('event.escalate')) btns.push(opBtn('手动升级', 'rndEscalate', t.id));
    }
    if (t.status === '已升级' && QCC.can('event.submitFix')) {
      btns.push(opBtn('提交修正', 'rndFix', t.id, 'btn-primary'));
    }
    if (t.status === '已修正' && QCC.can('event.verify')) {
      btns.push(opBtn('验证通过', 'rndVerifyPass', t.id, 'btn-primary'));
      btns.push(opBtn('验证不通过', 'rndVerifyFail', t.id, 'btn-danger'));
    }
    if (t.status === '已验证' && QCC.can('event.close')) {
      btns.push(opBtn('关闭任务', 'rndClose', t.id, 'btn-primary'));
    }
    if (!btns.length) {
      return '<span class="qcc-muted">当前状态无可执行操作</span>';
    }
    return btns.join(' ');
  }

  function renderRoundDetail(pageId) {
    var id = String(pageId).slice(String(pageId).indexOf('|') + 1);
    var t = QCC.findRound(id);
    var back = '<button type="button" class="btn btn-ghost btn-sm" data-qcc="rndBack">返回列表</button>';
    if (!t) {
      return QCC.page({ id: pageId, title: '质控任务详情', actions: back, body: QCC.empty('任务不存在或已被删除') });
    }

    var ev = t.eventId ? QCC.findEvent(t.eventId) : null;
    var evPanel = ev
      ? QCC.panel('关联偏差事件',
          '<div class="qct-ev-row">' +
            '<a href="javascript:void(0)" class="qcc-op-link qcc-mono" data-qcc="rndEventGo" data-arg="' + E(ev.id) + '">' +
              E(ev.id) + '</a>' +
            '<span>' + E(ev.summary) + '</span>' +
            QCC.sevBadge(ev.severity) + QCC.statusBadge(ev.status) +
          '</div>' +
          '<div class="qcc-hint">本轮任务由该偏差事件派生；点击事件编号查看完整的事件详情、修正记录与流转时间线。</div>',
          '<button type="button" class="btn btn-ghost btn-sm" data-qcc="rndEventGo" data-arg="' + E(ev.id) + '">查看关联偏差事件</button>')
      : QCC.panel('关联偏差事件', QCC.empty('本轮任务未关联偏差事件'));

    var body =
      '<div class="qct-head-info">' +
        roundTag(t.round) +
        '<span class="qct-hi-id qcc-mono">' + E(t.id) + '</span>' +
        QCC.statusBadge(t.status) +
        riskBadge(t.risk) +
        '<span class="qcc-muted">患者：' + E(t.patient || '—') + '</span>' +
      '</div>' +
      QCC.panel('任务信息',
        '<div class="qct-kvgrid">' +
          kv('任务编号', '<span class="qcc-mono">' + E(t.id) + '</span>') +
          kv('关联患者', E(t.patient || '—') +
            (t.patientIdNo ? ' <span class="qcc-muted qcc-mono">' + E(t.patientIdNo) + '</span>' : '')) +
          kv('轮次', roundTag(t.round)) +
          kv('风险等级', riskBadge(t.risk)) +
          kv('科室 / 医生', E((t.dept || '—') + ' / ' + (t.doctor || '—'))) +
          kv('创建时间', E(t.createdAt || '—')) +
          kv('关联肿瘤记录', E(t.tumorId || '—')) +
          kv('备注', E(t.note || '—')) +
        '</div>') +
      evPanel +
      QCC.panel('状态变更时间线', QCC.timeline(t.timeline));

    return QCC.page({
      id: pageId,
      title: '质控任务详情 · 第 ' + t.round + ' 轮',
      sub: (t.patient || '—') + ' ｜ ' + (t.dept || '—') + ' / ' + (t.doctor || '—') +
        ' ｜ 任务编号 ' + t.id,
      actions: back + ' ' + roundActionBar(t),
      body: body
    });
  }

  /* ---- P14 交互 ---- */
  QCC.rndFilter = function (node) {
    if (!node || !node.id) return;
    RND_F[node.id] = node.value;
    QCC.rerender();
  };
  QCC.rndGoRetro = function () {
    QCC.store.set('jx.qcc.retro.preset.v1', JSON.stringify({
      from: QCC.fmtDate(new Date(Date.now() - 30 * 86400000)), to: QCC.today(),
      sourcePage: 'qcc-rounds', taskId: '', returnPage: 'qcc-rounds'
    }));
    go('qcc-retro');
  };
  QCC.rndGoArchive = function () {
    QCC.store.set('jx.qcc.archive.preset.v1', JSON.stringify({
      sourcePage: 'qcc-rounds', returnPage: 'qcc-rounds'
    }));
    go('qcc-archives');
  };

  QCC.rndFilterReset = function () {
    RND_F = {};
    QCC.rerender();
  };
  QCC.rndOpen = function (id) { if (id) go('qcc-round|' + id); };
  QCC.rndBack = function () { go('qcc-rounds'); };
  QCC.rndEventGo = function (eventId) { if (eventId) go('qcc-event|' + eventId); };
  QCC.rndHandle = function (id) {
    var t = QCC.findRound(id);
    if (!t) return;
    /* 有关联偏差事件时，「处理」直接进事件详情；否则回任务详情自己走状态流转 */
    if (t.eventId && QCC.findEvent(t.eventId)) go('qcc-event|' + t.eventId);
    else go('qcc-round|' + id);
  };

  QCC.rndNext = function (id) {
    var t = QCC.findRound(id);
    if (!t) return;
    var same = QCC.roundsOf(t.patientIdNo);
    var maxRound = same.reduce(function (m, r) { return Math.max(m, r.round || 0); }, 0);
    if (t.status !== '关闭' && t.status !== '已验证') {
      QCC.toast('仅「已验证 / 关闭」的任务可发起新一轮', 'error');
      return;
    }
    QCC.confirm({
      title: '发起新一轮质控',
      body: '<div>将为患者「<b>' + E(t.patient) + '</b>」创建<b>第 ' + (maxRound + 1) + ' 轮</b>质控任务，' +
        '关联同一患者 / 记录（' + E(t.tumorId || '—') + '），风险等级沿用「' + E(t.risk) + '」。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">来源任务：' + E(t.id) + '（第 ' + t.round + ' 轮，' + E(t.status) + '）</div>',
      okText: '创建第 ' + (maxRound + 1) + ' 轮',
      onOk: function () {
        var res = QCC.startNextRound(id);
        if (!res.ok) { QCC.toast(res.msg, 'error'); return false; }
        QCC.toast('已创建第 ' + res.task.round + ' 轮质控任务：' + res.task.id);
        QCC.rerender();
        return true;
      }
    });
  };

  /* 轮次状态流转：壳未提供 round 状态机（QCC.transition 只作用于偏差事件），
     这里按 P02 同一套状态与时间线口径在本模块内落地，字段仍只有 status / timeline。 */
  function roundMove(t, status, type, note) {
    t.status = status;
    t.timeline = t.timeline || [];
    t.timeline.push({ t: QCC.nowStr(), type: type, by: QCC.currentUserLabel(), note: note || '' });
    QCC.save();
  }

  QCC.rndBegin = function (id) {
    var t = QCC.findRound(id);
    if (!t || t.status !== '待分配') return;
    roundMove(t, '处理中', '分配', '开始处理本轮质控任务');
    QCC.toast('已开始处理');
    QCC.rerender();
  };

  QCC.rndFix = function (id) {
    var t = QCC.findRound(id);
    if (!t || (t.status !== '处理中' && t.status !== '已升级')) return;
    QCC.confirm({
      title: '提交本轮修正',
      body: '<div>确认本轮质控发现的问题已修正？提交后状态变为「已修正」，等待质控员验证。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">任务：' + E(t.id) + '（第 ' + t.round + ' 轮）</div>',
      okText: '确认提交',
      onOk: function () {
        roundMove(t, '已修正', '提交修正', '本轮修正已完成，等待验证');
        QCC.toast('已提交修正');
        QCC.rerender();
        return true;
      }
    });
  };

  QCC.rndEscalate = function (id) {
    var t = QCC.findRound(id);
    if (!t || t.status !== '处理中') return;
    QCC.confirm({
      title: '手动升级任务',
      danger: true,
      body: '<div>升级后该轮任务标记为高优先级并触发上级通知。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">任务：' + E(t.id) + '</div>',
      okText: '确认升级',
      onOk: function () {
        roundMove(t, '已升级', '升级', '人工升级，触发上级通知');
        QCC.toast('任务已升级');
        QCC.rerender();
        return true;
      }
    });
  };

  QCC.rndVerifyPass = function (id) {
    var t = QCC.findRound(id);
    if (!t || t.status !== '已修正') return;
    QCC.confirm({
      title: '验证通过',
      body: '<div>确认本轮修正已核实无误？通过后状态变为「已验证」，由管理员关闭归档。</div>',
      okText: '验证通过',
      onOk: function () {
        roundMove(t, '已验证', '验证通过', '本轮修正核实无误');
        QCC.toast('验证通过');
        QCC.rerender();
        return true;
      }
    });
  };

  QCC.rndVerifyFail = function (id) {
    var t = QCC.findRound(id);
    if (!t) return;
    rndVerifyModal = QCC.modal({
      title: '验证不通过',
      body: '<div class="form-group" data-field="rndReject"><label><span class="qcc-req">*</span>驳回原因</label>' +
        '<textarea id="rndRejectReason" placeholder="说明不通过的原因，退回责任人重新修正"></textarea>' +
        '<div class="field-error"></div></div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-danger" data-qcc="rndVerifyFailOk" data-arg="' + E(id) + '">确认驳回</button>',
      onClose: function () { rndVerifyModal = null; }
    });
  };

  QCC.rndVerifyFailOk = function (id) {
    if (!rndVerifyModal) return;
    var root = rndVerifyModal.el;
    var reason = val('rndRejectReason');
    if (!reason) {
      var grp = root.querySelector('.form-group[data-field="rndReject"]');
      if (grp) {
        grp.classList.add('invalid');
        var err = grp.querySelector('.field-error');
        if (err) err.textContent = '请填写驳回原因';
      }
      var box = el('rndRejectReason');
      if (box) box.focus();
      return;
    }
    var t = QCC.findRound(id);
    if (!t || t.status !== '已修正') { rndVerifyModal.close(); return; }
    roundMove(t, '处理中', '验证不通过', reason);
    rndVerifyModal.close();
    QCC.toast('已驳回，任务退回「处理中」');
    QCC.rerender();
  };

  QCC.rndClose = function (id) {
    var t = QCC.findRound(id);
    if (!t || t.status !== '已验证') return;
    QCC.confirm({
      title: '关闭任务',
      body: '<div>关闭后该轮任务转为只读，时间线作为闭环记录留存。</div>' +
        '<div class="qcc-muted" style="margin-top:6px">任务：' + E(t.id) + '</div>',
      okText: '关闭任务',
      onOk: function () {
        roundMove(t, '关闭', '关闭', '闭环归档');
        QCC.toast('任务已关闭');
        QCC.rerender();
        return true;
      }
    });
  };

  /* ============================================================================
   * P15 预警中心（方案 6.4）
   * ========================================================================== */

  function alertRuleOptions() {
    var seen = {}, out = [];
    QCC.db.alerts.forEach(function (a) {
      var r = a.rule || '未分类';
      if (seen[r]) return;
      seen[r] = true;
      out.push(r);
    });
    return out;
  }

  function filteredAlerts() {
    var list = QCC.db.alerts.slice();
    if (ALR_F.alrfRule) list = list.filter(function (a) { return (a.rule || '未分类') === ALR_F.alrfRule; });
    if (ALR_F.alrfStatus) list = list.filter(function (a) { return a.status === ALR_F.alrfStatus; });
    if (ALR_F.alrfFrom) list = list.filter(function (a) { return String(a.createdAt || '').slice(0, 10) >= ALR_F.alrfFrom; });
    if (ALR_F.alrfTo) list = list.filter(function (a) { return String(a.createdAt || '').slice(0, 10) <= ALR_F.alrfTo; });
    if (ALR_F.alrfKw) {
      var kw = String(ALR_F.alrfKw).toLowerCase();
      list = list.filter(function (a) {
        return [a.patient, a.taskId, a.eventId, a.content, a.rule].join(' ').toLowerCase().indexOf(kw) >= 0;
      });
    }
    /* 待处理优先，其次按触发时间倒序 */
    list.sort(function (a, b) {
      var oa = a.status === '待处理' ? 0 : 1, ob = b.status === '待处理' ? 0 : 1;
      if (oa !== ob) return oa - ob;
      return String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1;
    });
    return list;
  }

  function alertFilters() {
    return QCC.filterBar([
      { id: 'alrfKw', label: '患者 / 任务', value: ALR_F.alrfKw, onchange: 'QCC.alrFilter(this)' },
      { id: 'alrfRule', label: '预警规则类型', type: 'select', options: alertRuleOptions(), value: ALR_F.alrfRule, onchange: 'QCC.alrFilter(this)' },
      { id: 'alrfStatus', label: '处理状态', type: 'select', options: ['待处理', '已处理'], value: ALR_F.alrfStatus, onchange: 'QCC.alrFilter(this)' },
      { id: 'alrfFrom', label: '触发起始日', type: 'date', value: ALR_F.alrfFrom, onchange: 'QCC.alrFilter(this)' },
      { id: 'alrfTo', label: '触发截止日', type: 'date', value: ALR_F.alrfTo, onchange: 'QCC.alrFilter(this)' }
    ], {
      actions: '<button type="button" class="btn btn-ghost btn-sm" data-qcc="alrFilterReset">重置筛选</button>'
    });
  }

  function alertLink(a) {
    if (!a.patient) return '<span class="qcc-muted">—</span>';
    if (a.taskId) {
      return '<a href="javascript:void(0)" class="qcc-op-link" data-qcc="alrGo" data-arg="' + E('qcc-round|' + a.taskId) + '">' +
        E(a.patient) + '</a>';
    }
    if (a.eventId) {
      return '<a href="javascript:void(0)" class="qcc-op-link" data-qcc="alrGo" data-arg="' + E('qcc-event|' + a.eventId) + '">' +
        E(a.patient) + '</a>';
    }
    return E(a.patient);
  }

  function alertRow(a) {
    var open = a.status === '待处理';
    var lvCls = a.level === '高' ? 'badge-danger' : (a.level === '中' ? 'badge-orange' : 'badge-neutral');
    return '<div class="qct-alert-row' + (open ? ' qct-alert-open' : '') + '" data-alert-row="' + E(a.id) + '">' +
      '<div class="qct-alert-main">' +
        '<div class="qct-alert-head">' +
          /* 预警状态只有待处理 / 已处理两种，不在事件六态里，直接用 badge 而非 statusBadge */
          '<span class="qct-alert-status">' + QCC.badge(a.status || '待处理', open ? 'badge-danger' : 'badge-success') + '</span>' +
          QCC.badge(a.level + '风险', lvCls) +
          '<span class="qcc-muted qcc-mono">' + E(a.id) + '</span>' +
        '</div>' +
        '<div class="qct-alert-content">' + E(a.content) + '</div>' +
        '<div class="qct-alert-meta">' +
          '<span>触发规则：<b>' + E(a.rule || '未分类') + '</b></span>' +
          '<span>关联患者：' + alertLink(a) + (a.tumorId ? ' <span class="qcc-muted">（' + E(a.tumorId) + '）</span>' : '') + '</span>' +
          '<span>触发时间：<span class="qcc-mono">' + E(a.createdAt || '—') + '</span></span>' +
          (a.eventId ? '<span>关联事件：<span class="qcc-mono">' + E(a.eventId) + '</span></span>' : '') +
          (a.taskId ? '<span>关联任务：<span class="qcc-mono">' + E(a.taskId) + '</span></span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="qct-alert-side">' +
        '<button type="button" class="btn btn-sm ' + (open ? 'btn-primary' : 'btn-ghost') + '" data-qcc="alrMark" data-arg="' + E(a.id) + '"' +
          (open ? '' : ' disabled') + '>' + (open ? '标记已处理' : '已处理') + '</button>' +
        '<span class="qcc-muted qct-alert-handled">' +
          (a.status === '已处理' ? E('处理人：' + (a.handledBy || '—') + ' · ' + (a.handledAt || '—')) : '') +
        '</span>' +
      '</div>' +
    '</div>';
  }

  function renderAlerts() {
    var list = filteredAlerts();
    var open = QCC.openAlertCount();

    var body = alertFilters() +
      QCC.alert('未处理预警整项为浅红色背景；「标记已处理」就地生效，不跳转详情页。点击关联患者 / 记录可进入对应质控任务或偏差事件。', 'info') +
      (list.length
        ? '<div class="qct-alert-list">' + list.map(alertRow).join('') + '</div>'
        : QCC.empty('当前筛选条件下没有预警记录'));

    return QCC.page({
      id: 'qcc-alerts',
      title: '预警中心',
      sub: '集中展示质控过程中由规则触发的预警；按规则类型、处理状态与触发时间筛选。',
      actions: '<span class="qct-count" id="qctOpenCount">待处理 ' + open + ' 项</span>',
      body: body
    });
  }

  /* ---- P15 交互 ---- */
  QCC.alrFilter = function (node) {
    if (!node || !node.id) return;
    ALR_F[node.id] = node.value;
    QCC.rerender();
  };
  QCC.alrFilterReset = function () {
    ALR_F = {};
    QCC.rerender();
  };
  QCC.alrGo = function (target) { if (target) go(target); };

  /* 标记已处理：只更新这一行（状态标签 / 背景 / 按钮）与页头计数，不整页重渲染 */
  QCC.alrMark = function (id, node) {
    var res = QCC.markAlertHandled(id);
    if (!res.ok) { QCC.toast(res.msg, 'error'); return; }

    var row = document.querySelector('[data-alert-row="' + id + '"]');
    if (row) {
      row.classList.remove('qct-alert-open');
      var st = row.querySelector('.qct-alert-status');
      if (st) st.innerHTML = QCC.badge('已处理', 'badge-success');
      var meta = row.querySelector('.qct-alert-handled');
      if (meta) meta.textContent = '处理人：' + (res.alert.handledBy || '—') + ' · ' + (res.alert.handledAt || '—');
      var btn = node || row.querySelector('[data-qcc="alrMark"]');
      if (btn) {
        btn.disabled = true;
        btn.className = 'btn btn-sm btn-ghost';
        btn.textContent = '已处理';
      }
    }

    var cnt = el('qctOpenCount');
    if (cnt) cnt.textContent = '待处理 ' + QCC.openAlertCount() + ' 项';
    QCC.toast('预警 ' + id + ' 已标记为已处理');
  };

  /* ============================================================================
   * 动作注册（全局委托只认 QCC.actions）
   * ========================================================================== */
  var ACTIONS = [
    'termPickPatient', 'termVitalChange', 'termEcogChange', 'termCauseSearch', 'termCausePick',
    'termAddFollow', 'termDelFollow', 'termSave',
    'rndFilter', 'rndFilterReset', 'rndOpen', 'rndBack', 'rndHandle', 'rndNext', 'rndEventGo',
    'rndGoRetro', 'rndGoArchive',
    'rndBegin', 'rndFix', 'rndEscalate', 'rndVerifyPass', 'rndVerifyFail', 'rndVerifyFailOk', 'rndClose',
    'alrFilter', 'alrFilterReset', 'alrGo', 'alrMark'
  ];
  ACTIONS.forEach(function (name) {
    QCC.actions[name] = function (arg, node, ev) { return QCC[name](arg, node, ev); };
  });

  /* ============================================================================
   * 路由注册与样式
   * ========================================================================== */

  /* 隐藏详情页的面包屑 / 菜单高亮：加进壳的映射表（壳在调用时动态查询，后加也生效） */
  QCC.CRUMB['qcc-terminal|'] = { menuId: 'qcc-terminal', label: '终末数据采集' };
  QCC.CRUMB['qcc-round|'] = { menuId: 'qcc-rounds', label: '质控任务详情' };

  QCC.register('qcc-terminal', renderTerminal);
  QCC.registerPrefix('qcc-terminal|', renderTerminal);   /* 深链：qcc-terminal|<身份证号> */
  QCC.register('qcc-rounds', renderRounds);
  QCC.registerPrefix('qcc-round|', renderRoundDetail);   /* 详情：qcc-round|<任务ID> */
  QCC.register('qcc-alerts', renderAlerts);

  var CSS = [
    /* P13 头部与患者条 */
    '.qct-patselect{max-width:330px}',
    '.qct-meta{font-size:12px;color:#64748b;white-space:nowrap}',
    '.qct-meta b{color:#1f2937;font-weight:600}',
    '.qct-patbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;' +
      'border:1px solid var(--border);border-radius:6px;background:#f8fafc;font-size:13px}',
    '.qct-patbar-label{color:#64748b}',
    '.qct-panel-hint{margin-left:auto;font-size:12px;color:var(--color-text-muted);font-weight:400}',
    /* P13 表单：只读编码、ECOG 清单、死因搜索、随访行 */
    '.qct-readonly{background:#f1f5f9 !important;color:#475569;cursor:not-allowed}',
    '.qct-ecog{display:grid;gap:6px;padding-top:6px}',
    '.qct-ecog-item{display:flex;align-items:flex-start;gap:10px;padding:7px 10px;border:1px solid #e2e8f0;' +
      'border-radius:6px;background:#fff;cursor:pointer;font-size:13px;line-height:1.5}',
    '.qct-ecog-item:hover{border-color:#cbd5e1;background:#f8fafc}',
    '.qct-ecog-item.is-on{border-color:var(--primary);background:var(--primary-soft)}',
    '.qct-ecog-item input{margin-top:3px;flex:0 0 auto}',
    '.qct-ecog-v{flex:0 0 44px;font-weight:700;color:#334155}',
    '.qct-ecog-item.is-on .qct-ecog-v{color:var(--primary-strong)}',
    '.qct-ecog-text{color:#64748b}',
    '.qct-cause-results{margin-top:6px;border:1px solid #e2e8f0;border-radius:6px;max-height:220px;overflow:auto;background:#fff}',
    '.qct-cause-results:empty{display:none}',
    '.qct-cause-item{display:flex;gap:10px;align-items:center;width:100%;padding:8px 10px;border:0;' +
      'border-bottom:1px solid #eef2f7;background:#fff;text-align:left;font-size:13px;cursor:pointer}',
    '.qct-cause-item:last-child{border-bottom:0}',
    '.qct-cause-item:hover{background:var(--primary-soft)}',
    '.qct-cause-code{flex:0 0 58px;font-family:var(--font-num,monospace);color:#64748b}',
    '.qct-cause-cat{margin-left:auto;font-size:11.5px;color:#94a3b8}',
    '.qct-follow-row{display:flex;gap:8px;align-items:center;margin-bottom:8px}',
    '.qct-follow-row input[type=date]{flex:0 0 160px}',
    '.qct-follow-row input[type=text]{flex:1 1 auto;min-width:0}',
    '.qct-follow-row .btn{flex:0 0 auto}',
    /* P14 列表 */
    '.qct-table{min-width:1080px}',
    '.qct-sub{font-size:12px}',
    '.qct-sumline{font-size:12.5px;color:#64748b;margin:2px 0 12px;line-height:1.7}',
    '.qct-sumline b{color:#1f2937}',
    '.qct-round-tag{display:inline-block;padding:1px 8px;border-radius:10px;background:var(--primary-soft);' +
      'color:var(--primary-strong);font-size:12px;font-weight:600;white-space:nowrap}',
    /* P14 详情：头部信息条 / 字段表 / 关联偏差事件行（结构与 P02 对齐，类名本模块自持） */
    '.qct-head-info{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:14px;' +
      'border:1px solid var(--border);border-radius:6px;background:#f8fafc}',
    '.qct-hi-id{font-size:14px;font-weight:700;color:var(--color-text-title)}',
    '.qct-kvgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px}',
    '.qct-kv{display:flex;gap:10px;min-width:0;font-size:13px;line-height:1.7}',
    '.qct-kv-l{flex:0 0 96px;color:#64748b}',
    '.qct-kv-v{flex:1;min-width:0;color:var(--color-text-body);word-break:break-word}',
    '.qct-ev-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;line-height:1.7}',
    /* P15 预警 */
    '.qct-count{display:inline-flex;align-items:center;height:30px;padding:0 10px;border-radius:15px;' +
      'background:#fde7ea;color:#842029;font-size:12.5px;font-weight:600}',
    '.qct-alert-list{display:flex;flex-direction:column;gap:10px}',
    '.qct-alert-row{display:flex;gap:16px;justify-content:space-between;padding:12px 14px;' +
      'border:1px solid var(--border);border-radius:8px;background:#fff}',
    '.qct-alert-row.qct-alert-open{background:#fdf2f4;border-color:#f2c4cc}',
    '.qct-alert-main{min-width:0;flex:1 1 auto}',
    '.qct-alert-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.qct-alert-content{font-size:13.5px;color:var(--color-text-body);margin-top:6px;line-height:1.6}',
    '.qct-alert-open .qct-alert-content{color:#842029}',
    '.qct-alert-meta{display:flex;gap:4px 16px;flex-wrap:wrap;font-size:12px;color:#64748b;margin-top:6px}',
    '.qct-alert-meta b{color:#475569;font-weight:600}',
    '.qct-alert-side{flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:6px}',
    '.qct-alert-handled{font-size:11.5px;text-align:right}',
    '.qct-alert-side .btn[disabled]{opacity:.55;cursor:default}',
    '@media(max-width:900px){.qct-alert-row{flex-direction:column}.qct-alert-side{align-items:flex-start}' +
      '.qct-follow-row{flex-wrap:wrap}.qct-follow-row input[type=date]{flex:0 0 140px}' +
      '.qct-kvgrid{grid-template-columns:1fr}}'
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = 'qct-style';
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  if (typeof console !== 'undefined') console.log('[qc-center-terminal] loaded');
})();
