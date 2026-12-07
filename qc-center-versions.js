/* ============================================================================
 * qc-center-versions.js — 数据质控中心 · 专科画像版本快照（P09 / P10）
 *
 * 落地《数据质控与患者画像功能前端信息架构与交互设计方案》第四章：
 *   4.2 画像版本时间线页（P09）：按患者展示全部画像快照，节点带版本号、
 *       生成时间、触发原因、审核状态、变更摘要前 2 条
 *   4.3 版本详情/对比页（P10）：左栏上一版本、右栏当前版本，字段逐行对齐，
 *       差异行整行高亮；支持「显示全部字段 / 仅看变更」切换；底部审核操作
 *   4.4 交互口径：
 *       · 过程透明化——所有版本无论审核是否通过都保留可见，不做物理删除；
 *         审核不通过只在时间线上灰色 + 删除线弱化，不隐藏
 *       · 版本回溯——仅管理员、仅历史版本可操作，二次确认后「新增一条」
 *         回溯恢复快照（restoreOf 指向来源版本），不删除、不覆盖历史节点
 *
 * 共享组件全部走 window.QCC（qc-center-shell.js）：页面外壳、时间线样式类、
 * 双栏对比、弹窗/确认、筛选器、按钮徽标。本文件只负责版本数据与业务交互。
 *
 * 数据：QCC.db.versions[患者idNo] = [ 快照, ... ]
 *   快照 = { id, ver, createdAt, trigger, auditStatus, auditor, auditedAt,
 *            rejectReason, restoreOf, tumorId, fields:{ 字段key: 值 } }
 * 患者唯一标识用 idNo（同一患者多瘤例共用一个 key，快照上记 tumorId 标注来源瘤例）。
 * ========================================================================== */
(function () {
  'use strict';
  if (!window.QCC || !window.QCC.__shell) return;
  var QCC = window.QCC;
  if (QCC.__versions) return;   /* 防止重复加载 */
  QCC.__versions = true;

  var E = QCC.E;

  /* ---------------- 状态（模块内跨渲染保留） ---------------- */
  var state = {
    patientKey: '',      /* 当前选中患者（idNo） */
    auditFilter: '',     /* 审核状态筛选：'' / 待审 / 通过 / 不通过 */
    showAll: false,      /* P10：false=仅看变更，true=显示全部字段 */
    rejectModal: null    /* 驳回意见弹窗实例，供提交后关闭 */
  };

  /* ---------------- 惰性取患者数据 ----------------
     app.html 中 qc-center-*.js 先于 specialty-portrait.js 加载，顶层不能直接读
     window.tumorEvents；这里每次调用时取，取不到就返回空数组。 */
  function tumorEvents() {
    var list = window.tumorEvents;
    return (list && list.length) ? list : [];
  }
  function patientKeyOf(e) {
    return String(e && (e.idNo || ('record:' + e.id)));
  }
  function patients() {
    var seen = {}, out = [];
    tumorEvents().forEach(function (e) {
      var k = patientKeyOf(e);
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push({
        key: k,
        name: e.patient || '（未命名）',
        idNo: e.idNo || '',
        tail: e.idNo ? String(e.idNo).slice(-4) : '—',
        sex: e.sex || '',
        age: e.age,
        hospital: e.hospital || '',
        tumorId: e.id || ''
      });
    });
    return out;
  }
  function findPatient(key) {
    return patients().filter(function (p) { return p.key === key; })[0] || null;
  }
  function findEventOf(key) {
    return tumorEvents().filter(function (e) { return patientKeyOf(e) === key; })[0] || null;
  }

  /* ---------------- 字段字典 ----------------
     按方案四块组织：患者基础 / 肿瘤特征 / 诊疗过程 / 随访与结局。
     字段中文名优先取 SP_PROFILE_FIELDS 的 label（画像同一字段只维护一份名称），
     取不到（模块尚未加载或字段不在画像字典里）用这里的兜底名。 */
  var SECTION_FALLBACK = {
    burden: '患者基础',
    tumor: '肿瘤特征',
    treat: '诊疗过程',
    outcome: '随访与结局'
  };
  var SECTION_ORDER = ['burden', 'tumor', 'treat', 'outcome'];

  var FIELD_DEFS = [
    { sec: 'burden',  k: 'sex',        label: '性别' },
    { sec: 'burden',  k: 'age',        label: '确诊时年龄' },
    { sec: 'burden',  k: 'region',     label: '户籍地' },
    { sec: 'burden',  k: 'city',       label: '所在地市' },
    { sec: 'burden',  k: 'hospital',   label: '就诊机构' },
    { sec: 'burden',  k: 'insurance',  label: '医保类型' },

    { sec: 'tumor',   k: 'site',       label: '瘤种' },
    { sec: 'tumor',   k: 'laterality', label: '原发部位' },
    { sec: 'tumor',   k: 'path',       label: '病理类型' },
    { sec: 'tumor',   k: 'grade',      label: '病理分级',     sp: 'grade' },
    { sec: 'tumor',   k: 'tNm',        label: 'TNM 分期',     sp: 'tnm' },
    { sec: 'tumor',   k: 'stage',      label: '分期期别',     sp: 'stage' },
    { sec: 'tumor',   k: 'diagDate',   label: '确诊日期' },
    { sec: 'tumor',   k: 'diagBasis',  label: '诊断依据' },
    { sec: 'tumor',   k: 'metastasis', label: '转移情况' },
    { sec: 'tumor',   k: 'marker',     label: '分子标志物' },

    { sec: 'treat',   k: 'treatMode',  label: '治疗方式' },
    { sec: 'treat',   k: 'mdt',        label: 'MDT' },
    { sec: 'treat',   k: 'curPhase',   label: '当前治疗阶段' },

    { sec: 'outcome', k: 'vitalStatus',  label: '生存状态',   sp: 'vital' },
    { sec: 'outcome', k: 'followStatus', label: '随访状态',   sp: 'followstate' },
    { sec: 'outcome', k: 'lastFu',       label: '末次随访日期', sp: 'lastfu' },
    { sec: 'outcome', k: 'deathCause',   label: '死亡原因' }
  ];

  function spFieldLabel(spKey) {
    var fields = window.SP_PROFILE_FIELDS;
    if (!fields || !fields.length) return '';
    var hit = fields.filter(function (f) { return f.key === spKey; })[0];
    return hit && hit.label ? hit.label : '';
  }
  function labelOf(def) {
    return (def.sp && spFieldLabel(def.sp)) || def.label;
  }
  function sectionLabel(sec) {
    var secs = window.SP_PROFILE_SECTIONS;
    if (secs && secs.length) {
      var hit = secs.filter(function (s) { return s.key === sec; })[0];
      if (hit && hit.label) return hit.label;
    }
    return SECTION_FALLBACK[sec] || sec;
  }

  /* ---------------- 值格式化 ---------------- */
  function disp(v) {
    if (Array.isArray(v)) v = v.join('、');
    var s = (v == null ? '' : String(v)).trim();
    return s === '' ? '—' : s;
  }
  function same(a, b) { return disp(a) === disp(b); }

  /* ---------------- 快照构造 ---------------- */
  /* 从瘤例取一份完整画像基线，作为种子版本的 V1 起点 */
  function baseFields(e) {
    return {
      sex: e.sex || '',
      age: e.age == null ? '' : String(e.age),
      region: e.region || '',
      city: e.city || '',
      hospital: e.hospital || '',
      insurance: e.insurance || '',
      site: e.site || '',
      laterality: e.laterality || '',
      path: e.path || '',
      grade: e.grade || '',
      tNm: e.tNm || '',
      stage: e.stage || '',
      diagDate: e.diagDate || '',
      diagBasis: e.diagBasis || '',
      metastasis: e.metastasis || '',
      marker: e.marker || '',
      treatMode: (e.treatMode || []).join('、'),
      mdt: e.mdt ? '是' : '否',
      curPhase: e.curPhase || '',
      vitalStatus: e.vitalStatus || '',
      followStatus: e.followStatus || (e.lostFollow ? '失访' : ''),
      lastFu: e.lastFu || '',
      deathCause: e.deathCause || ''
    };
  }
  function merged(base, over) {
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    Object.keys(over || {}).forEach(function (k) { out[k] = over[k]; });
    return out;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function stamp(days, h, mi) {
    var d = new Date();
    d.setDate(d.getDate() + (days || 0));
    if (h != null) d.setHours(h);
    if (mi != null) d.setMinutes(mi, 0, 0);
    return QCC.fmt(d);
  }

  /* ---------------- 种子数据 ----------------
     为 tumorEvents 前 4 个患者各造 2~3 个版本，版本之间是真实字段差异
     （分期、TNM、分级、末次随访、治疗阶段等），其中赵德顺最新版为「不通过」，
     用于验证 4.4「不通过的版本灰色弱化但不隐藏」。 */
  var SEED_PLAN = {
    'TE001': [
      { days: -30, h: 9, mi: 10, trigger: '数据更新触发', status: '通过',
        auditDays: -29, auditH: 10, auditMi: 20, auditor: '审核人 · 黄文斌',
        over: {
          stage: 'II期', tNm: 'cT2aN1M0', grade: '中分化',
          lastFu: '2026-06-20', curPhase: '术后辅助化疗（第1/4周期）',
          marker: 'EGFR 19del 阳性；TTF-1(+)；PD-L1 TPS 35%'
        } },
      { days: -16, h: 14, mi: 30, trigger: '人工修正触发', status: '通过',
        auditDays: -11, auditH: 9, auditMi: 40, auditor: '审核人 · 黄文斌',
        over: {
          stage: 'III期', tNm: 'cT2aN2M0', grade: '低分化',
          lastFu: '2026-07-28', curPhase: '辅助化疗中（第3/6周期）',
          /* 分子标志物与 V3（回落到基线值）保持一致，避免制造第三次「无意义差异」 */
          marker: 'EGFR 19del 阳性；TTF-1(+)；PD-L1 TPS 35%'
        } },
      { days: -2, h: 10, mi: 20, trigger: '数据更新触发', status: '待审',
        over: {
          grade: '低分化', lastFu: '2026-08-25',
          curPhase: '辅助化疗完成，进入随访'
        } }
    ],
    'TE002': [
      { days: -25, h: 11, mi: 0, trigger: '数据更新触发', status: '通过',
        auditDays: -24, auditH: 9, auditMi: 15, auditor: '审核人 · 黄文斌',
        over: {
          stage: 'I期', tNm: 'cT1N0M0', metastasis: '无区域淋巴结转移',
          lastFu: '2026-06-30', curPhase: '化疗中（AC-T 第4周期）'
        } },
      { days: -6, h: 15, mi: 40, trigger: '人工修正触发', status: '待审' }
    ],
    'TE003': [
      { days: -20, h: 8, mi: 30, trigger: '数据更新触发', status: '通过',
        auditDays: -19, auditH: 10, auditMi: 5, auditor: '审核人 · 黄文斌',
        over: {
          stage: 'III期', tNm: 'cT3N1M0', metastasis: '无远处转移',
          vitalStatus: '存活', lastFu: '2026-07-30', curPhase: '新辅助化疗中'
        } },
      { days: -5, h: 9, mi: 50, trigger: '数据更新触发', status: '不通过',
        auditDays: -4, auditH: 16, auditMi: 10, auditor: '审核人 · 黄文斌',
        over: {
          stage: 'IV期', tNm: 'cT4aN2M1', metastasis: '腹膜转移（影像提示）',
          vitalStatus: '存活（带瘤）', lastFu: '2026-08-26', curPhase: '姑息治疗中'
        },
        rejectReason: '腹膜转移依据不足：目前仅有 PET-CT 提示，缺少腹水细胞学或腹腔镜活检证据。请补充病理/细胞学依据后重新提交。' },
      { days: -1, h: 15, mi: 20, trigger: '人工修正触发', status: '待审',
        over: {
          stage: 'IV期', tNm: 'cT4aN2M1', metastasis: '腹膜转移（腹水细胞学阳性）',
          vitalStatus: '存活（带瘤）', lastFu: '2026-08-26', curPhase: '姑息治疗中'
        } }
    ],
    'TE004': [
      { days: -18, h: 16, mi: 0, trigger: '数据更新触发', status: '通过',
        auditDays: -17, auditH: 9, auditMi: 20, auditor: '审核人 · 黄文斌',
        over: {
          stage: 'II期', tNm: 'cT2N0M0', lastFu: '2026-05-18',
          curPhase: '术后辅助治疗中'
        } },
      { days: -8, h: 10, mi: 10, trigger: '人工修正触发', status: '通过',
        auditDays: -7, auditH: 11, auditMi: 0, auditor: '审核人 · 黄文斌' }
    ]
  };

  function seedVersions() {
    var all = QCC.db.versions;
    if (!all) all = QCC.db.versions = {};
    if (Object.keys(all).length) return 0;

    var seen = {}, picked = [];
    tumorEvents().forEach(function (e) {
      var k = patientKeyOf(e);
      if (!k || seen[k]) return;
      seen[k] = 1;
      if (picked.length < 4) picked.push(e);
    });

    var count = 0;
    picked.forEach(function (e) {
      var plan = SEED_PLAN[e.id];
      if (!plan) return;
      var base = baseFields(e);
      var key = patientKeyOf(e);
      plan.forEach(function (p, i) {
        var v = {
          id: QCC.uid('PV'),
          ver: 'V' + (i + 1),
          createdAt: stamp(p.days, p.h, p.mi),
          trigger: p.trigger,
          auditStatus: p.status,
          auditor: p.auditor || '',
          auditedAt: p.status === '待审' ? '' : stamp(p.auditDays, p.auditH, p.auditMi),
          rejectReason: p.rejectReason || '',
          restoreOf: '',
          tumorId: e.id,
          fields: merged(base, p.over)
        };
        (all[key] = all[key] || []).push(v);
        count++;
      });
    });
    if (count) QCC.save();
    return count;
  }

  /* ---------------- 版本读取与排序 ---------------- */
  function rawList(key) {
    var all = QCC.db.versions || {};
    return all[key] || [];
  }
  /* 时间线最新在上：按生成时间倒序，同一时间按版本号倒序 */
  function sortedList(key) {
    return rawList(key).slice().sort(function (a, b) {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return verNum(b.ver) - verNum(a.ver);
    });
  }
  function verNum(v) {
    var m = /^V(\d+)$/.exec(String(v || ''));
    return m ? +m[1] : 0;
  }
  function nextVer(key) {
    var max = 0;
    rawList(key).forEach(function (v) { max = Math.max(max, verNum(v.ver)); });
    return 'V' + (max + 1);
  }
  function latestOf(key) {
    return sortedList(key)[0] || null;
  }
  function findVersion(id) {
    var all = QCC.db.versions || {};
    var keys = Object.keys(all);
    for (var i = 0; i < keys.length; i++) {
      var list = all[keys[i]];
      for (var j = 0; j < list.length; j++) {
        if (list[j].id === id) {
          return { key: keys[i], version: list[j], list: sortedList(keys[i]) };
        }
      }
    }
    return null;
  }
  /* 上一版本 = 时间正序里该版本的前一个（用于 P10 左栏） */
  function previousOf(key, id) {
    var list = sortedList(key);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i + 1] || null;
    }
    return null;
  }

  /* ---------------- 字段对比 ----------------
     rows 形如 [{label, left, right}]，供 QCC.diffColumns 直接使用。
     返回四个分组，detail 页按组渲染表格，时间线取其中的变更项做摘要。 */
  function buildGroups(prev, cur) {
    var groups = [];
    SECTION_ORDER.forEach(function (sec) {
      var rows = [];
      FIELD_DEFS.forEach(function (def) {
        if (def.sec !== sec) return;
        var lv = prev ? prev.fields[def.k] : '';
        var rv = cur.fields[def.k];
        if (!prev && disp(rv) === '—') return;   /* 无上一版本时跳过空字段 */
        rows.push({
          key: def.k,
          label: labelOf(def),
          left: disp(lv),
          right: disp(rv),
          /* 无上一版本时不算「变更」，否则整表都会高亮，失去对比含义 */
          changed: prev ? !same(lv, rv) : false
        });
      });
      if (rows.length) groups.push({ sec: sec, label: sectionLabel(sec), rows: rows });
    });
    return groups;
  }

  function changesOf(key, id) {
    var cur = null;
    rawList(key).forEach(function (v) { if (v.id === id) cur = v; });
    if (!cur) return [];
    var prev = previousOf(key, id);
    var out = [];
    buildGroups(prev, cur).forEach(function (g) {
      g.rows.forEach(function (r) { if (r.changed) out.push(r); });
    });
    return out;
  }

  /* ---------------- 通用小件 ---------------- */
  function go(id) {
    if (typeof window.navigateTo === 'function') { window.navigateTo(id); return; }
    QCC.currentPageId = id;
    QCC.rerender();
  }
  function auditBadge(status) {
    var cls = status === '通过' ? 'badge-success'
      : status === '不通过' ? 'badge-muted'
      : 'badge-neutral';
    return '<span class="badge ' + cls + '">' + E(status || '待审') + '</span>';
  }
  function triggerTag(trigger) {
    return '<span class="qcc-tag">' + E(trigger || '数据更新触发') + '</span>';
  }
  /* 回溯恢复 / 人工修正 / 数据更新 用不同图标区分（4.4） */
  function nodeDot(v, tone) {
    var icon = v.trigger === '回溯恢复' ? '↺'
      : v.trigger === '人工修正触发' ? '✎'
      : '●';
    return '<span class="qcc-tl-dot' + (tone ? ' ' + tone : '') + '">' + icon + '</span>';
  }
  function dotTone(v) {
    if (v.auditStatus === '不通过') return '';       /* 灰色在 CSS 里统一处理 */
    if (v.auditStatus === '通过') return 'success';
    if (v.auditStatus === '待审') return 'info';
    return '';
  }

  /* ---------------- P09 画像版本时间线 ---------------- */
  function renderTimeline() {
    seedVersions();

    var list = patients();
    if (!list.length) {
      return QCC.page({
        id: 'qcc-versions',
        title: '画像版本快照',
        body: QCC.empty('暂无患者数据（专科画像患者队列未加载）')
      });
    }
    if (!state.patientKey || !findPatient(state.patientKey)) {
      state.patientKey = list[0].key;
    }
    var p = findPatient(state.patientKey);
    var ev = findEventOf(state.patientKey);

    /* 患者选择器：姓名 / 身份证后四位 / 就诊医院 */
    var options = list.map(function (x) {
      return '<option value="' + E(x.key) + '"' + (x.key === state.patientKey ? ' selected' : '') + '>' +
        E(x.name) + ' / ' + E(x.tail) + ' / ' + E(x.hospital || '—') + '</option>';
    }).join('');

    var info = p.name + ' · ' + (p.sex || '—') + (p.age != null ? ' · ' + p.age + ' 岁' : '') +
      ' · 身份证后四位 ' + p.tail + ' · ' + (p.hospital || '—') +
      (ev ? ' · 瘤例 ' + ev.id : '');

    var bar = '<div class="qcc-ver-bar">' +
      '<div class="form-group"><label>患者</label>' +
      '<select id="qccVerPatient" onchange="QCC.actions.verPickPatient(this.value)">' + options + '</select>' +
      '<div class="qcc-hint">' + E(info) + '</div></div>' +
      '<div class="qcc-ver-bar-right">' +
      QCC.filterBar([{
        id: 'qccVerAudit',
        label: '审核状态',
        type: 'select',
        options: ['待审', '通过', '不通过'],
        value: state.auditFilter,
        onchange: 'QCC.actions.verFilterAudit(this.value)'
      }]) +
      '</div></div>';

    /* 时间线（最新在上）：自己组 DOM，复用 shell 的 qcc-timeline 视觉类 */
    var all = sortedList(state.patientKey);
    var shown = all.filter(function (v) {
      return !state.auditFilter || v.auditStatus === state.auditFilter;
    });

    /* 最早版本没有可对比的上一个版本，摘要改为「初次建档」，不罗列全部字段 */
    var firstId = all.length ? all[all.length - 1].id : '';
    /* 当前生效版本（最新一条）无论筛选与否都保留最新标记 */
    var latestId = all.length ? all[0].id : '';

    var body;
    if (!all.length) {
      body = QCC.empty('该患者暂无画像快照');
    } else if (!shown.length) {
      body = QCC.empty('当前审核状态下没有版本（共 ' + all.length + ' 个版本，切换筛选可查看）');
    } else {
      body = '<div class="qcc-timeline qcc-ver-tl">' + shown.map(function (v) {
        var chg = changesOf(state.patientKey, v.id);
        var isFirst = (v.id === firstId);
        var head = '<div class="qcc-tl-head">' +
          '<b>' + E(v.ver) + '</b>' +
          auditBadge(v.auditStatus) +
          triggerTag(v.trigger) +
          '<span class="qcc-tl-time">' + E(v.createdAt) + '</span>' +
          '</div>';

        var chgHtml = '';
        if (isFirst) {
          chgHtml = '<div class="qcc-ver-chg qcc-muted">初次建档：生成本患者首份画像快照，<a class="qcc-op-link" href="javascript:;" data-qcc="verOpen" data-arg="' + E(v.id) + '">查看完整内容</a></div>';
        } else if (chg.length) {
          chgHtml = '<div class="qcc-ver-changes">' + chg.slice(0, 2).map(function (c) {
            return '<div class="qcc-ver-chg">' +
              '<span class="k">' + E(c.label) + '</span>' +
              '<span><span class="old">' + E(c.left) + '</span>→<span class="new">' + E(c.right) + '</span></span>' +
              '</div>';
          }).join('') + '</div>';
        } else {
          chgHtml = '<div class="qcc-ver-chg qcc-muted">' +
            (v.restoreOf ? '回溯恢复自 ' + E(verOfId(v.restoreOf) || v.restoreOf) + '，与上一版本无字段差异'
              : '与上一版本无字段差异') + '</div>';
        }

        var meta = '';
        if (isFirst) {
          meta = '<div class="qcc-tl-meta">点击查看版本详情</div>';
        } else if (chg.length > 2) {
          meta = '<div class="qcc-tl-meta">共 ' + chg.length + ' 处变更，点击查看详情</div>';
        } else if (chg.length === 0) {
          meta = '<div class="qcc-tl-meta">点击查看版本详情</div>';
        }

        var latest = (v.id === latestId) ? ' is-latest' : '';
        var rejected = v.auditStatus === '不通过' ? ' is-rejected' : '';

        return '<div class="qcc-tl-item' + latest + rejected + '" data-qcc="verOpen" data-arg="' + E(v.id) + '">' +
          nodeDot(v, dotTone(v)) +
          '<div class="qcc-tl-body">' + head + chgHtml + meta +
          (v.auditStatus === '不通过' && v.rejectReason
            ? '<div class="qcc-tl-meta">驳回意见：' + E(v.rejectReason) + '</div>' : '') +
          '</div></div>';
      }).join('') + '</div>';
    }

    return QCC.page({
      id: 'qcc-versions',
      title: '画像版本快照',
      sub: '所有版本无论审核是否通过都保留可见，不做物理删除；审核不通过的版本仅弱化展示，仍可追溯。',
      body: bar + QCC.panel('版本时间线', body)
    });
  }

  /* 版本号查找（回溯节点文案用） */
  function verOfId(id) {
    var r = findVersion(id);
    return r ? r.version.ver : '';
  }

  /* ---------------- P10 版本详情 / 对比 ---------------- */
  function renderDetail(pageId) {
    seedVersions();

    var id = String(pageId).indexOf('qcc-version|') === 0
      ? String(pageId).slice('qcc-version|'.length) : '';
    var found = findVersion(id);
    if (!found) {
      return QCC.page({
        id: pageId,
        title: '画像版本详情',
        actions: '<button type="button" class="btn btn-ghost" data-qcc="verBack">返回时间线</button>',
        body: QCC.empty('版本不存在或已不可追溯（版本快照不做物理删除，请返回时间线重新选择）')
      });
    }

    var key = found.key;
    var cur = found.version;
    state.patientKey = key;

    var p = findPatient(key) || { name: key, tail: '—', hospital: '' };
    var prev = previousOf(key, id);
    var isLatest = found.list[0] && found.list[0].id === cur.id;
    var groups = buildGroups(prev, cur);
    var totalChg = 0;
    groups.forEach(function (g) { g.rows.forEach(function (r) { if (r.changed) totalChg++; }); });

    /* 头部动作：管理员 + 历史版本才给「回溯恢复」；所有人可返回时间线 */
    var actions = '';
    if (QCC.role() === 'admin' && !isLatest) {
      actions += '<button type="button" class="btn btn-ghost" data-qcc="verRestore" data-arg="' + E(cur.id) + '">回溯恢复</button>';
    }
    actions += '<button type="button" class="btn btn-ghost" data-qcc="verBack">返回时间线</button>';

    /* 版本信息：键值对排成两列，避免长文本把一行撑得过宽 */
    var metaItems = [
      ['版本号', cur.ver],
      ['生成时间', cur.createdAt],
      ['触发原因', cur.trigger],
      ['审核状态', auditBadge(cur.auditStatus), true],
      ['审核人', cur.auditor || '—'],
      ['审核时间', cur.auditedAt || '—']
    ];
    if (cur.restoreOf) metaItems.push(['回溯来源', verOfId(cur.restoreOf) + '（' + cur.restoreOf + '）']);
    if (cur.tumorId) metaItems.push(['来源瘤例', cur.tumorId]);
    var meta = '<div class="qcc-ver-meta-grid">' + metaItems.map(function (it) {
      return '<div class="qcc-ver-meta-item"><span class="k">' + E(it[0]) + '</span>' +
        '<span class="v">' + (it[2] ? it[1] : E(it[1])) + '</span></div>';
    }).join('') + '</div>';

    var body = '';
    if (!prev) {
      body += QCC.alert('这是该患者的首个版本，没有上一版本可对比；下方为完整画像字段。', 'info');
    }
    if (cur.auditStatus === '不通过') {
      body += QCC.alert('该版本审核不通过，已保留在时间线中可追溯。驳回意见：' + (cur.rejectReason || '（未填写）'), 'danger');
    }
    if (cur.restoreOf) {
      body += QCC.alert('本版本由「回溯恢复」生成，内容复制自 ' + verOfId(cur.restoreOf) + '；该操作未删除任何历史版本。', 'info');
    }

    body += '<div class="qcc-ver-meta">' + QCC.panel('版本信息', meta) + '</div>';

    /* 显示全部 / 仅看变更（默认仅看变更）；首个版本无对比基准，直接展开全部 */
    var view = (state.showAll || !prev) ? 'all' : 'changed';
    body += '<div class="qcc-ver-viewbar">' +
      QCC.tabs([
        { key: 'changed', label: '仅看变更', count: totalChg },
        { key: 'all', label: '显示全部字段' }
      ], view, 'verView') +
      '<div class="qcc-muted qcc-ver-viewnote">共 ' + totalChg + ' 处字段变更' +
      (prev ? '，对比基准：' + E(prev.ver) : '，无上一版本') + '</div>' +
      '</div>';

    /* 双栏对比：按四块分组，每组一段 diffColumns */
    var leftTitle = prev ? ('上一版本 ' + prev.ver + ' · ' + prev.createdAt) : '无上一版本';
    var rightTitle = '当前版本 ' + cur.ver + ' · ' + cur.createdAt;
    var showAllNow = state.showAll || !prev;
    var shownGroups = groups.map(function (g) {
      var rows = showAllNow ? g.rows : g.rows.filter(function (r) { return r.changed; });
      if (!rows.length) return '';
      var chgCount = g.rows.filter(function (r) { return r.changed; }).length;
      return '<div class="qcc-ver-sec">' +
        '<div class="qcc-ver-sec-head">' + E(g.label) +
        (chgCount ? '（' + chgCount + ' 处变更）' : '') + '</div>' +
        QCC.diffColumns(leftTitle, rightTitle, rows.map(function (r) {
          return { label: r.label, left: r.left, right: r.right };
        })) +
        '</div>';
    }).filter(Boolean);

    body += QCC.panel('字段级对比',
      shownGroups.length ? shownGroups.join('')
        : QCC.empty('该版本与上一版本无字段差异，切换「显示全部字段」可查看完整内容'));

    /* 审核操作区 */
    body += renderAuditPanel(cur, key);

    return QCC.page({
      id: pageId,
      title: '画像版本详情 · ' + cur.ver,
      sub: p.name + ' / ' + p.tail + ' / ' + (p.hospital || '—') +
        '　左栏为上一版本、右栏为当前版本，变更行整行高亮',
      actions: actions,
      body: body
    });
  }

  function renderAuditPanel(cur, key) {
    var canReview = QCC.can('version.review');
    if (!canReview) {
      return QCC.panel('审核', QCC.empty('当前角色（' + (QCC.ROLES[QCC.role()] || {}).label +
        '）无版本审核权限，仅可查看'));
    }
    var head = '<div class="qcc-ver-audit-note">审核通过后该版本标记为「通过」；审核不通过须填写驳回意见，' +
      '驳回的版本仍保留在时间线上。审核记录：' +
      (cur.auditor ? E(cur.auditor) + ' · ' + E(cur.auditedAt || '') : '暂未审核') + '</div>';
    var btns = '<div class="qcc-form-foot">' +
      '<button type="button" class="btn btn-danger" data-qcc="verReject" data-arg="' + E(cur.id) + '">审核不通过</button>' +
      '<button type="button" class="btn btn-primary" data-qcc="verApprove" data-arg="' + E(cur.id) + '">审核通过</button>' +
      '</div>';
    return QCC.panel('审核操作', head + btns);
  }

  /* ---------------- 动作 ---------------- */
  QCC.actions.verPickPatient = function (v) {
    if (!v) return;
    state.patientKey = String(v);
    QCC.rerender();
  };
  QCC.actions.verFilterAudit = function (v) {
    state.auditFilter = v || '';
    QCC.rerender();
  };
  QCC.actions.verOpen = function (id) {
    if (!id) return;
    state.showAll = false;
    go('qcc-version|' + id);
  };
  QCC.actions.verBack = function () {
    go('qcc-versions');
  };
  QCC.actions.verView = function (key) {
    state.showAll = (key === 'all');
    QCC.rerender();
  };

  /* 审核通过：记审核人 / 时间后重渲染当前详情页 */
  QCC.actions.verApprove = function (id) {
    var found = findVersion(id);
    if (!found) { QCC.toast('版本不存在', 'error'); return; }
    var v = found.version;
    if (v.auditStatus === '通过' && v.auditor) { QCC.toast('该版本已审核通过'); return; }
    QCC.confirm({
      title: '审核通过 · ' + v.ver,
      body: '确认该版本画像快照内容无误、审核通过？<br><span class="qcc-muted">审核通过后该版本标记为「通过」，时间线与历史记录保持不变。</span>',
      okText: '确认通过',
      onOk: function () {
        v.auditStatus = '通过';
        v.auditor = QCC.currentUserLabel();
        v.auditedAt = QCC.nowStr();
        v.rejectReason = '';
        QCC.save();
        QCC.toast('已审核通过：' + v.ver);
        QCC.rerender();
      }
    });
  };

  /* 审核不通过：驳回意见必填，不填不允许提交 */
  QCC.actions.verReject = function (id) {
    var found = findVersion(id);
    if (!found) { QCC.toast('版本不存在', 'error'); return; }
    var v = found.version;
    state.rejectModal = QCC.modal({
      title: '审核不通过 · ' + v.ver,
      body: '<div class="qcc-field" data-field="qccVerReject">' +
        '<label for="qccVerReject"><span class="qcc-req">*</span>驳回意见</label>' +
        '<textarea id="qccVerReject" placeholder="请说明不通过的原因、需补充的材料或需核对的原记录">' +
        E(v.rejectReason || '') + '</textarea>' +
        '<div class="qcc-hint">驳回意见必填；驳回后版本仍保留在时间线上，可追溯、可回溯恢复。</div>' +
        '<div class="field-error" id="qccVerRejectErr"></div>' +
        '</div>',
      foot: '<button type="button" class="btn btn-ghost" data-qcc-close>取消</button>' +
        '<button type="button" class="btn btn-danger" data-qcc="verRejectSubmit" data-arg="' + E(v.id) + '">提交驳回</button>'
    });
  };

  QCC.actions.verRejectSubmit = function (id) {
    var found = findVersion(id);
    if (!found) { QCC.toast('版本不存在', 'error'); return; }
    var ta = document.getElementById('qccVerReject');
    var err = document.getElementById('qccVerRejectErr');
    var reason = ta ? String(ta.value || '').trim() : '';
    if (!reason) {
      if (err) err.textContent = '驳回意见必填，请填写后再提交';
      if (ta) {
        ta.classList.add('qcc-input-error');
        ta.focus();
      }
      return;
    }
    var v = found.version;
    v.auditStatus = '不通过';
    v.rejectReason = reason;
    v.auditor = QCC.currentUserLabel();
    v.auditedAt = QCC.nowStr();
    QCC.save();
    if (state.rejectModal) { state.rejectModal.close(); state.rejectModal = null; }
    QCC.toast('已驳回：' + v.ver);
    QCC.rerender();
  };

  /* 回溯恢复：仅管理员；仅历史版本（当前最新版本不显示按钮）。
     确认后新增一条 trigger='回溯恢复'、restoreOf=来源版本的快照，内容复制被恢复版本，
     不删除、不覆盖任何历史节点（4.4）。 */
  QCC.actions.verRestore = function (id) {
    var found = findVersion(id);
    if (!found) { QCC.toast('版本不存在', 'error'); return; }
    if (QCC.role() !== 'admin') { QCC.toast('仅管理员可执行回溯恢复', 'error'); return; }
    var key = found.key;
    var v = found.version;
    var latest = latestOf(key);
    if (latest && latest.id === v.id) {
      QCC.toast('当前生效版本无需回溯恢复', 'error');
      return;
    }
    QCC.confirm({
      title: '回溯恢复 · ' + v.ver,
      danger: true,
      okText: '确认恢复',
      body: '恢复后将覆盖当前版本，是否继续？<br>' +
        '<span class="qcc-muted">将复制 ' + E(v.ver) + '（' + E(v.createdAt) + '）的画像内容，' +
        '在时间线顶部新增一条「回溯恢复」版本；所有历史版本仍保留可见。</span>',
      onOk: function () {
        var fields = {};
        Object.keys(v.fields || {}).forEach(function (k) { fields[k] = v.fields[k]; });
        var nv = {
          id: QCC.uid('PV'),
          ver: nextVer(key),
          createdAt: QCC.nowStr(),
          trigger: '回溯恢复',
          auditStatus: '待审',       /* 恢复后成为当前生效版本，需重新审核 */
          auditor: '',
          auditedAt: '',
          rejectReason: '',
          restoreOf: v.id,
          tumorId: v.tumorId || '',
          fields: fields
        };
        var all = QCC.db.versions = QCC.db.versions || {};
        (all[key] = all[key] || []).push(nv);
        state.patientKey = key;
        state.auditFilter = '';
        QCC.save();
        QCC.toast('已恢复为 ' + nv.ver + '（回溯恢复，待审核）');
        go('qcc-versions');
      }
    });
  };

  /* ---------------- 样式（只补必要几条，视觉沿用 shell） ---------------- */
  function injectStyle() {
    if (document.getElementById('qcc-ver-style')) return;
    var css = [
      '.qcc-ver-bar{display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap;padding:14px;border:1px solid var(--border);border-radius:6px;background:#f8fafc;margin-bottom:14px}',
      '.qcc-ver-bar>.form-group{width:340px}',
      '.qcc-ver-bar .qcc-hint{margin-top:4px}',
      '.qcc-ver-bar-right{margin-left:auto}',
      '.qcc-ver-bar .qcc-filter{margin:0;padding:0;border:0;background:none}',
      '.qcc-ver-bar .qcc-filter .form-group{width:180px}',
      /* 时间线：整体可点，悬停只提亮版本号，不动布局（竖向连接线依赖 padding） */
      '.qcc-ver-tl .qcc-tl-item{cursor:pointer}',
      '.qcc-ver-tl .qcc-tl-item:hover .qcc-tl-head b{color:var(--primary)}',
      '.qcc-ver-changes{display:flex;flex-direction:column;gap:2px;margin-top:5px}',
      '.qcc-ver-chg{display:flex;gap:10px;font-size:12.5px;line-height:1.7;color:#334155}',
      '.qcc-ver-chg .k{flex:0 0 auto;min-width:88px;color:#64748b}',
      '.qcc-ver-chg .old{color:#b42335;text-decoration:line-through;margin-right:4px}',
      '.qcc-ver-chg .new{color:#2e7d32;margin-left:4px}',
      /* 审核不通过：灰色弱化 + 删除线，但不隐藏（4.4） */
      '.qcc-ver-tl .qcc-tl-item.is-rejected .qcc-tl-dot{background:#f1f5f9;color:#94a3b8}',
      '.qcc-ver-tl .qcc-tl-item.is-rejected .qcc-tl-head b{color:#94a3b8;text-decoration:line-through;text-decoration-color:#cbd5e1}',
      '.qcc-ver-tl .qcc-tl-item.is-rejected .qcc-ver-chg{color:#94a3b8}',
      '.qcc-ver-tl .qcc-tl-item.is-rejected .qcc-ver-chg .old,' +
        '.qcc-ver-tl .qcc-tl-item.is-rejected .qcc-ver-chg .new{color:#94a3b8;text-decoration:line-through}',
      '.qcc-ver-tl .qcc-tl-item.is-rejected .qcc-tl-meta{color:#94a3b8}',
      /* 详情页 */
      '.qcc-ver-viewbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:4px 0 0}',
      '.qcc-ver-viewbar .qcc-tabs{margin-bottom:10px}',
      '.qcc-ver-viewnote{font-size:12px}',
      '.qcc-ver-sec{margin-bottom:18px}',
      '.qcc-ver-sec-head{font-size:13px;font-weight:600;color:var(--color-text-title);margin:0 0 8px;padding-left:8px;border-left:3px solid var(--primary);line-height:1.4}',
      '.qcc-ver-meta-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 24px}',
      '.qcc-ver-meta-item{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px;line-height:1.6;min-width:0}',
      '.qcc-ver-meta-item .k{flex:0 0 76px;color:#64748b}',
      '.qcc-ver-meta-item .v{color:var(--color-text-body);word-break:break-word}',
      '.qcc-ver-audit-note{font-size:12.5px;line-height:1.8;color:#475569;margin-bottom:4px}',
      '.qcc-ver-audit-note+.qcc-form-foot{margin-top:12px}',
      '.qcc-input-error{border-color:var(--danger)!important}',
      '@media(max-width:900px){.qcc-ver-bar>.form-group{width:100%}.qcc-ver-bar-right{margin-left:0}}'
    ].join('\n');
    var el = document.createElement('style');
    el.id = 'qcc-ver-style';
    el.textContent = css;
    document.head.appendChild(el);
  }
  injectStyle();

  /* ---------------- 路由注册 ---------------- */
  QCC.register('qcc-versions', renderTimeline);
  QCC.registerPrefix('qcc-version|', renderDetail);

  if (typeof console !== 'undefined') console.log('[qc-center] versions module loaded');
})();
