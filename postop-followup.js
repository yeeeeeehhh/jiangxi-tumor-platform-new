/**
 * 术后随访数据层（独立副本）
 * 术后随访主表 / 随访事件 / 与「随访信息管理」完全隔离，
 * 不读写 followupData、不读写 reportCardFollowup。
 */
(function () {
  'use strict';
  /* 根本死因切换时同步「死因 ICD10」必填状态（死因不详 → 免填，其余必填）；
     「是否发生复发/转移」切换时同步复发字段组的显隐。
     注意：只处理术后随访自己的 poRpt* 字段，避免误伤随访信息管理的 fuRpt* 表单。 */
  document.addEventListener('change', function (e) {
    var id = (e.target && e.target.id) || '';
    if (id.indexOf('poRpt') !== 0) return;
    if (/Cause$/.test(id) && typeof window.postopToggleFields === 'function') {
      window.postopToggleFields(String(id).replace(/Cause$/, ''));
    }
    /* 根本死因此处也要联动死因ICD10（肿瘤 → C/D 编码下拉） */
    if (/Cause$/.test(id) && typeof window.applyCauseIcdLinkage === 'function') {
      window.applyCauseIcdLinkage(String(id).replace(/Cause$/, ''));
    }
    if (id === 'poRptRecur' && typeof window.postopToggleRecur === 'function') {
      window.postopToggleRecur('poRpt');
    }
  });

  var CONTACT = ['存活', '死亡', '移居', '失访', '不详'];
  var CHECK = ['未校验', '校验通过', '校验错误'];
  var SOURCES = ['报卡录入', '批量导入', '死因回写', '电话随访', '门诊随访', '入户调查', '被动比对'];

  /* ===== 随访内容明细 / 复发转移 选项表 ===== */
  var SYMPTOM_OPTS = ['疼痛', '乏力', '发热', '咳嗽', '食欲减退', '恶心呕吐', '腹泻', '便秘', '失眠', '其他'];
  var SIDE_OPTS = ['骨髓抑制', '恶心呕吐', '肝功能异常', '肾功能异常', '皮疹', '脱发', '神经毒性', '免疫相关不良反应', '无', '其他'];
  var EFFICACY_OPTS = ['请选择', '完全缓解(CR)', '部分缓解(PR)', '疾病稳定(SD)', '疾病进展(PD)', '未评估'];
  var RECUR_SITE_OPTS = ['请选择', '肺', '肝', '骨', '脑', '淋巴结', '局部复发', '胸膜', '腹膜', '其他'];
  var RECUR_METHOD_OPTS = ['请选择', '影像学', '病理', '实验室检查', '临床诊断'];

  window.postopRecordState = window.postopRecordState || {
    checkStatus: '', status: '', cardType: '', keyword: '', reportCardId: '', view: 'list', task: '', org: ''
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function badge(text, type) {
    return '<span class="badge badge-' + type + '">' + esc(text) + '</span>';
  }
  function contactBadge(s) {
    if (s === '存活') return badge(s, 'success');
    if (s === '死亡') return badge(s, 'danger');
    if (s === '移居') return badge(s, 'info');
    if (s === '失访') return badge(s, 'warning');
    return badge(s || '不详', 'muted');
  }
  function checkBadge(s) {
    if (s === '校验通过') return badge(s, 'success');
    if (s === '校验错误') return badge(s, 'danger');
    return badge(s || '未校验', 'warning');
  }
  function matchBadge(s) {
    return s === '已匹配' ? badge(s, 'success') : badge(s || '未匹配', 'warning');
  }
  function ageOf(birth) {
    if (!birth) return '-';
    return Math.floor((new Date() - new Date(birth)) / (365.25 * 24 * 3600 * 1000));
  }
  function surMonths(diag, end) {
    if (!diag || !end || end === '-') return '-';
    var m = Math.round((new Date(end) - new Date(diag)) / (30 * 24 * 3600 * 1000));
    return m < 0 ? '-' : m + '月';
  }
  /** 术后随访用独立的行政区划级联槽位 postop，避免与随访信息管理列表的默认槽位撞 id。 */
  function postopRegionCascader() {
    return typeof renderRegionCascader === 'function' ? renderRegionCascader('postop') : '<input>';
  }
  function opt(list, cur, allLabel) {
    return [''].concat(list).map(function (v) {
      return '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' +
        (v || allLabel) + '</option>';
    }).join('');
  }

  function postopFallbackCards() {
    return [
      { id: 'JX-2026-000091', name: '张伟', sex: '男', birth: '1965-03-12', idNo: '360102196503121234', phone: '13800000001', diagnosisDate: '2026-03-15', site: '肺', icd10: 'C34.9', region: '南昌市东湖区', reportDate: '2026-06-15', doctor: '王医生', reportUnit: '江西省肿瘤医院', cardType: '原始卡', checkStatus: '警告' },
      { id: 'JX-2026-000092', name: '张伟', sex: '男', birth: '1965-03-12', idNo: '360102196503121234', phone: '13800000001', diagnosisDate: '2026-04-20', site: '肺', icd10: 'C34.9', region: '南昌市东湖区', reportDate: '2026-06-13', doctor: '李医生', reportUnit: '南昌大学第一附属医院', cardType: '补报卡', checkStatus: '通过' },
      { id: 'JX-2026-000102', name: '李娜', sex: '女', birth: '1978-08-15', idNo: '360103197808152345', phone: '13700000001', diagnosisDate: '2026-02-20', site: '乳房', icd10: 'C50.9', region: '南昌市西湖区', reportDate: '2026-06-14', doctor: '张医生', reportUnit: '南昌大学第一附属医院', cardType: '原始卡', checkStatus: '通过' },
      { id: 'JX-2026-000118', name: '王强', sex: '男', birth: '1990-02-28', idNo: '360702199002283456', phone: '13600000001', diagnosisDate: '2026-01-15', site: '胃', icd10: 'C16.9', region: '赣州市章贡区', reportDate: '2026-06-12', doctor: '刘医生', reportUnit: '赣州市中心医院', cardType: '补报卡', checkStatus: '错误' },
      { id: 'JX-2026-000125', name: '刘洋', sex: '男', birth: '1988-06-07', idNo: '360104198806074567', phone: '13500000001', diagnosisDate: '2026-04-01', site: '肝', icd10: 'C22.0', region: '南昌市青云谱区', reportDate: '2026-06-10', doctor: '吴医生', reportUnit: '南昌市中心医院', cardType: '补报卡', checkStatus: '通过' },
      { id: 'JX-2026-000133', name: '陈静', sex: '女', birth: '1985-03-25', idNo: '360102198503255678', phone: '13900000005', diagnosisDate: '2026-03-20', site: '结直肠', icd10: 'C18.9', region: '南昌市东湖区', reportDate: '2026-06-08', doctor: '孙医生', reportUnit: '江西省肿瘤医院', cardType: '合并卡', checkStatus: '警告' }
    ];
  }

  function seedPostopRows() {
    var cards = (window.reportCardListData && window.reportCardListData.length)
      ? window.reportCardListData
      : postopFallbackCards();
    /* 术后随访使用独立的随访回写表 postopCardFollowup：
       首次初始化时从报告卡共享回写表复制一份初值，此后只读写自己的表，
       不再触碰 window.reportCardFollowup，改动互不影响。 */
    var followMap = window.postopCardFollowup;
    if (!followMap) {
      var shared = window.reportCardFollowup || {};
      followMap = {};
      Object.keys(shared).forEach(function (k) {
        var v = shared[k] || {};
        followMap[k] = {
          dlc: v.dlc, state: v.state, deadplace: v.deadplace, caus: v.caus,
          causicd: v.causicd, deathda: v.deathda, deadDoct: v.deadDoct, surmonth: v.surmonth
        };
      });
      window.postopCardFollowup = followMap;
    }
    // 保证死亡演示卡有完整死因
    if (!followMap['JX-2026-000125'] || followMap['JX-2026-000125'].state !== '死亡') {
      followMap['JX-2026-000125'] = {
        dlc: '2026-06-10', state: '死亡', deadplace: '医院', caus: '肝恶性肿瘤',
        causicd: 'C22.0', deathda: '2026-06-28', deadDoct: '吴医生'
      };
      window.postopCardFollowup = followMap;
    }
    var list = cards.map(function (c) {
      var f = followMap[c.id] || {};
      var status = f.state || '存活';
      var isDead = status === '死亡';
      return {
        id: c.id,
        reportCardId: c.id,
        name: c.name,
        sex: c.sex,
        birth: c.birth,
        idNo: c.idNo,
        phone: c.phone || '-',
        contactName: (c.contactName || (c.name + '的家属')),
        contactPhone: c.contactPhone || '13900000000',
        diagDate: c.diagnosisDate,
        site: c.site,
        icd10: c.icd10,
        region: c.region,
        lastContact: f.dlc || c.reportDate || '-',
        status: status,
        deathDate: isDead ? (f.deathda || '-') : '-',
        cause: isDead ? (f.caus || '-') : '-',
        causeIcd: isDead ? (f.causicd || '-') : '-',
        place: isDead ? (f.deadplace || '-') : '-',
        doctor: f.deadDoct && f.deadDoct !== '-' ? f.deadDoct : (c.doctor || '-'),
        unit: c.reportUnit,
        reportDate: c.reportDate,
        cardType: (c.cardType || '').replace(/<[^>]+>/g, '').trim() || '原始卡',
        checkStatus: isDead && f.caus !== '死因不详' && (!f.causicd || f.causicd === '-') ? '校验错误' :
          (String(c.checkStatus || '').indexOf('错误') >= 0 ? '校验错误' :
            String(c.checkStatus || '').indexOf('警告') >= 0 ? '未校验' : '校验通过'),
        source: isDead && f.caus ? '报卡录入' : '报卡录入',
        event: '无',
        reporter: '上报员'
      };
    });

    // 补充演示：失访 / 移居 / 死因回写待核对
    var extras = [
      {
        id: 'JX-2026-000148', reportCardId: 'JX-2026-000148', name: '陈国强', sex: '男', birth: '1968-11-02',
        idNo: '360403196811021122', phone: '13611112222', contactName: '陈国强家属', contactPhone: '13611113333',
        diagDate: '2025-01-25', site: '胃', icd10: 'C16.9', region: '九江市浔阳区',
        lastContact: '2026-05-14', status: '失访', deathDate: '-', cause: '-', causeIcd: '-', place: '-',
        doctor: '王医生', unit: '九江市肿瘤登记中心', reportDate: '2025-02-01', cardType: '原始卡',
        checkStatus: '未校验', source: '电话随访', event: '无', reporter: '王上报员'
      },
      {
        id: 'JX-2026-000156', reportCardId: 'JX-2026-000156', name: '赵敏', sex: '女', birth: '1972-04-18',
        idNo: '360102197204183321', phone: '13722223333', contactName: '赵敏家属', contactPhone: '13722224444',
        diagDate: '2024-09-10', site: '乳腺', icd10: 'C50.9', region: '南昌市东湖区',
        lastContact: '2026-03-01', status: '移居', deathDate: '-', cause: '-', causeIcd: '-', place: '-',
        doctor: '周医生', unit: '南昌市东湖区疾控', reportDate: '2024-09-20', cardType: '原始卡',
        checkStatus: '校验通过', source: '门诊随访', event: '无', reporter: '周上报员'
      },
      {
        id: 'JX-2026-000179', reportCardId: 'JX-2026-000179', name: '王建国', sex: '男', birth: '1959-07-21',
        idNo: '360103195907211234', phone: '13833334444', contactName: '王建国家属', contactPhone: '13833335555',
        diagDate: '2024-11-06', site: '肺', icd10: 'C34.9', region: '南昌市东湖区',
        lastContact: '2026-06-10', status: '死亡', deathDate: '2026-06-28', cause: '肺恶性肿瘤',
        causeIcd: 'C34.9', place: '医院', doctor: '李医生', unit: '南昌市东湖区疾控',
        reportDate: '2024-11-20', cardType: '原始卡', checkStatus: '未校验', source: '死因回写',
        event: '转移', reporter: '系统'
      }
    ];
    extras.forEach(function (e) {
      if (!list.some(function (x) { return x.id === e.id; })) list.push(e);
    });
    /* 演示用随访事件：带症状 / 体征 / 治疗反应 / 复发转移，供明细查询、异常识别使用。
       仅术后随访自己的数据，events 里的日期均不晚于主表 lastContact。 */
    var demoEvents = {
      'JX-2026-000091': [
        { d: '2026-06-15', status: '存活', symptom: ['乏力', '食欲减退'], bpSys: '128', bpDia: '82', weight: '60.5', efficacy: '疾病稳定(SD)', sideEffect: '骨髓抑制', doctor: '王医生' },
        { d: '2026-04-20', status: '存活', symptom: ['乏力'], bpSys: '132', bpDia: '84', weight: '68.0', efficacy: '部分缓解(PR)', sideEffect: '恶心呕吐', doctor: '王医生' }
      ],
      'JX-2026-000102': [
        { d: '2026-06-14', status: '存活', symptom: ['疼痛'], bpSys: '118', bpDia: '76', weight: '54.0', efficacy: '疾病进展(PD)', sideEffect: '脱发', doctor: '张医生', recurDate: '2026-06-10', recurSite: '肺', recurMethod: '影像学', recurNew: '否' },
        { d: '2026-03-18', status: '存活', symptom: [], bpSys: '120', bpDia: '78', weight: '55.5', efficacy: '部分缓解(PR)', sideEffect: '骨髓抑制', doctor: '张医生' }
      ],
      'JX-2026-000118': [
        { d: '2026-06-12', status: '存活', symptom: ['发热', '咳嗽'], bpSys: '86', bpDia: '92', weight: '70.0', efficacy: '未评估', sideEffect: '肝功能异常', doctor: '刘医生' }
      ],
      'JX-2026-000125': [
        { d: '2026-06-10', status: '死亡', symptom: ['乏力', '食欲减退'], bpSys: '96', bpDia: '60', weight: '52.0', efficacy: '疾病进展(PD)', sideEffect: '肝功能异常', doctor: '吴医生', place: '医院', cause: '肝恶性肿瘤', causeIcd: 'C22.0', deathDate: '2026-06-28' },
        { d: '2026-04-15', status: '存活', symptom: [], bpSys: '110', bpDia: '70', weight: '60.0', efficacy: '疾病稳定(SD)', sideEffect: '骨髓抑制', doctor: '吴医生' }
      ],
      'JX-2026-000148': [
        { d: '2026-05-14', status: '失访', symptom: [], bpSys: '', bpDia: '', weight: '58.0', efficacy: '未评估', sideEffect: '', doctor: '王医生', lostReason: '电话无法接通' },
        { d: '2026-02-10', status: '存活', symptom: ['乏力'], bpSys: '124', bpDia: '80', weight: '62.0', efficacy: '疾病稳定(SD)', sideEffect: '无', doctor: '王医生' }
      ],
      'JX-2026-000156': [
        { d: '2026-03-01', status: '移居', symptom: [], bpSys: '122', bpDia: '78', weight: '56.0', efficacy: '部分缓解(PR)', sideEffect: '皮疹', doctor: '周医生' }
      ],
      'JX-2026-000179': [
        { d: '2026-06-10', status: '死亡', symptom: ['疼痛', '乏力'], bpSys: '100', bpDia: '64', weight: '48.5', efficacy: '疾病进展(PD)', sideEffect: '恶病质', doctor: '李医生', place: '医院', cause: '肺恶性肿瘤', causeIcd: 'C34.9', deathDate: '2026-06-28' },
        { d: '2026-03-05', status: '存活', symptom: ['咳嗽'], bpSys: '118', bpDia: '74', weight: '57.0', efficacy: '疾病稳定(SD)', sideEffect: '骨髓抑制', doctor: '李医生', recurDate: '2026-02-20', recurSite: '骨', recurMethod: '影像学', recurNew: '是' }
      ]
    };
    list.forEach(function (r) {
      var demo = demoEvents[r.id];
      if (!demo) return;
      r.events = demo.map(function (e, i) {
        var ev = {
          id: 'EV-' + r.id + '-' + (demo.length - i),
          followupDate: e.d,
          lastContact: e.d,
          status: e.status,
          symptom: e.symptom || [],
          bpSys: e.bpSys || '',
          bpDia: e.bpDia || '',
          weight: e.weight || '',
          efficacy: e.efficacy || '',
          sideEffect: e.sideEffect || '',
          recur: e.recurDate ? '是' : '',
          recurDate: e.recurDate || '-',
          recurSite: e.recurSite || '-',
          recurMethod: e.recurMethod || '-',
          recurNew: e.recurNew || '-',
          place: e.place || '-',
          cause: e.cause || '-',
          causeIcd: e.causeIcd || '-',
          deathDate: e.deathDate || '-',
          doctor: e.doctor || r.doctor || '-'
        };
        if (e.lostReason) ev.lostReason = e.lostReason;
        return ev;
      });
      var latest = r.events[0];
      if (latest) {
        r.symptom = latest.symptom;
        r.bpSys = latest.bpSys;
        r.bpDia = latest.bpDia;
        r.weight = latest.weight;
        r.efficacy = latest.efficacy;
        r.sideEffect = latest.sideEffect;
        r.recur = latest.recur;
        r.recurDate = latest.recurDate;
        r.recurSite = latest.recurSite;
        r.recurMethod = latest.recurMethod;
        r.recurNew = latest.recurNew;
      }
    });
    return list;
  }

  function ensurePostopStore() {
    if (window.__postopSeeded) {
      return window.postopFollowupData;
    }
    var seeded = seedPostopRows();
    if (!Array.isArray(window.postopFollowupData)) window.postopFollowupData = [];
    // 就地替换，保留 followup-module.js 对同一数组的引用
    window.postopFollowupData.length = 0;
    seeded.forEach(function (r) { window.postopFollowupData.push(r); });
    window.__postopSeeded = true;
    syncPostopCardMap();
    return window.postopFollowupData;
  }

  /** 把术后随访主表回写到术后自己的回写表（不碰 window.reportCardFollowup） */
  function syncPostopCardMap() {
    window.postopCardFollowup = window.postopCardFollowup || {};
    (window.postopFollowupData || []).forEach(function (r) {
      var cid = r.reportCardId || r.id;
      window.postopCardFollowup[cid] = {
        dlc: r.lastContact,
        state: r.status,
        deadplace: r.place || '-',
        caus: r.cause || '-',
        causicd: r.causeIcd || '-',
        deathda: r.deathDate || '-',
        deadDoct: r.doctor || '-',
        surmonth: surMonths(r.diagDate, r.status === '死亡' ? r.deathDate : r.lastContact)
      };
    });
  }
  window.syncPostopCardMap = syncPostopCardMap;
  window.ensurePostopStore = ensurePostopStore;

  function store() { return ensurePostopStore(); }
  function postopDeathRows() { return store().filter(function (r) { return r.status === '死亡'; }); }

  function ensureStyles() {
    if (document.getElementById('postop-styles')) return;
    var s = document.createElement('style');
    s.id = 'postop-styles';
    s.textContent =
      '.po-biz-hint{background:#f8fafc;border:1px solid #e8eef4;border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:13px;color:#475569;line-height:1.55}' +
      '.po-biz-hint strong{color:#1e293b}' +
      '.card-detail-page{background:#f4f7f9;min-height:calc(100vh - 130px)}.card-detail-topbar{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:18px}' +
      '.card-detail-kicker{font-size:13px;color:#66809b;margin-top:5px}.card-detail-title{font-size:24px;line-height:1.2;color:#102a43;font-weight:700}' +
      '.card-detail-actions{display:flex;gap:8px;align-items:center}.card-detail-section-title{font-size:15px;font-weight:700;color:#17324d}' +
      '.card-detail-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px}' +
      '.card-detail-field{display:flex;flex-direction:column;gap:4px;padding:10px 12px;background:#f8fafc;border:1px solid #eef2f7;border-radius:6px}' +
      '.card-detail-field-label{font-size:12px;color:#64748b}.card-detail-field-value{font-size:13px;font-weight:600;color:#1f2937}' +
      '.step-btn:disabled{cursor:default;opacity:1}' +
      '.po-chip-group{display:flex;flex-wrap:wrap;gap:8px}' +
      '.po-chip{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border:1px solid #d1d8e0;border-radius:14px;background:#fff;font-size:13px;color:#475569;cursor:pointer;user-select:none}' +
      '.po-chip input{margin:0;cursor:pointer}' +
      '.po-chip:has(input:checked){border-color:#2f6feb;background:#eef4ff;color:#1d4ed8;font-weight:600}' +
      '.po-anomaly{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:9px;background:#fef2f2;color:#dc2626;font-size:11px;font-weight:600;border:1px solid #fecaca}';
    document.head.appendChild(s);
  }

  function postopCloseModal() {
    document.querySelectorAll('.po-modal-mask').forEach(function (el) { el.remove(); });
  }

  /** 打开报告卡档案 */
  window.postopOpenCardFromBiz = function (cardId) {
    postopCloseModal();
    if ((!window.reportCardListData || !window.reportCardListData.length) && typeof renderReportCardList === 'function') {
      try { renderReportCardList(); } catch (e) { /* ignore */ }
    }
    var cards = window.reportCardListData || [];
    if (!cards.some(function (c) { return c.id === cardId; })) {
      toast('原型中暂无该报告卡档案，已打开报告卡列表', 'warning');
      navigateTo('datamgmt-card');
      return;
    }
    if (typeof cardListDetail === 'function') cardListDetail(cardId);
    else navigateTo('datamgmt-card');
  };

  /** 从报告卡跳到术后随访列表并带编号过滤 */
  window.postopJumpByCard = function (cardId) {
    window.postopRecordState = window.postopRecordState || {};
    window.postopRecordState.view = 'list';
    window.postopRecordState.reportCardId = cardId || '';
    window.postopRecordState.keyword = cardId || '';
    navigateTo('postop-followup');
  };

  function findRec(id) {
    return store().find(function (x) { return x.id === id || x.reportCardId === id; });
  }

  /** 报告卡第三步「随访报告信息」共享字段（随访添加 / 死因登记添加 / 报卡第三步共用） */
  window.postopRenderFormFields = function (opts) {
    opts = opts || {};
    var p = opts.prefix || 'poRpt';
    var v = opts.values || {};
    window.postopReportFormMode = opts.requireFollowupDate ? 'postop-followup' : 'other';
    var req = typeof requiredMark === 'function' ? requiredMark() : '<span class="required">*</span>';
    var statusOpts = ['请选择', '存活', '死亡', '移居', '失访', '不详'];
    var placeOpts = ['请选择', '医院', '家中', '其他', '不详'];
    var causeOpts = ['请选择', '肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'];
    var lostReasonOpts = ['请选择', '电话无法接通', '地址变更无法联系', '拒访', '迁居外地', '其他'];
    var followupMethodOpts = ['请选择', '门诊随访', '住院随访', '电话随访', '家庭访视', '远程视频随访', '其他'];
    function sel(id, label, list, cur) {
      return '<select id="' + p + id + '" data-required="' + label + '">' +
        list.map(function (o) {
          var isPh = o === '请选择';
          var selected = isPh ? (!cur || cur === '-' || cur === '') : (cur === o);
          return '<option' + (selected ? ' selected' : '') + (isPh ? ' value=""' : '') + '>' + o + '</option>';
        }).join('') + '</select>';
    }
    function dateVal(x) {
      return (x && x !== '-') ? esc(x) : '';
    }
    return '<div class="form-grid">' +
      '<div class="form-group"><label>最后接触日期 ' + req + '</label>' +
      '<input type="date" id="' + p + 'LastContact" data-required="最后接触日期" value="' + dateVal(v.lastContact) + '"></div>' +
      '<div class="form-group"><label>最后接触状态 ' + req + '</label>' + sel('Status', '最后接触状态', statusOpts, v.status).replace('<select ', '<select onchange="if(typeof postopToggleFields===\'function\')postopToggleFields(\'' + p + '\')" ') + '</div>' +
      '<div class="form-group" data-field="lostReason"><label>失访原因</label>' + sel('LostReason', '失访原因', lostReasonOpts, v.lostReason) + '</div>' +
      '<div class="form-group" data-field="deathPlace"><label>死亡地点 ' + req + '</label>' + sel('Place', '死亡地点', placeOpts, v.place) + '</div>' +
      '<div class="form-group" data-field="deathCause"><label>根本死因 ' + req + '</label>' + sel('Cause', '根本死因', causeOpts, v.cause) + '</div>' +
      '<div class="form-group" data-field="deathIcd"><label>死因ICD10编码 <span id="' + p + 'CauseIcdReq">' + req + '</span></label>' +
      '<input id="' + p + 'CauseIcd" placeholder="死因ICD10编码" data-required="死因ICD10编码" value="' +
      esc((v.causeIcd && v.causeIcd !== '-') ? v.causeIcd : '') + '"></div>' +
      '<div class="form-group" data-field="deathDate"><label>死亡日期 ' + req + '</label>' +
      '<input type="date" id="' + p + 'DeathDate" data-required="死亡日期" value="' + dateVal(v.deathDate) + '"></div>' +
      '<div class="form-group" data-field="deathDoctor"><label>死亡报告医师</label>' +
      '<input id="' + p + 'Doctor" placeholder="死亡报告医师" value="' + esc(v.doctor || '') + '"></div>' +

      /* ===== 随访内容明细（症状 / 体征 / 治疗反应） ===== */
      '<div class="form-group"><label>随访方式</label>' +
      sel('FollowupMethod', '随访方式', followupMethodOpts, v.followupMethod) + '</div>' +

      '<div class="form-group" data-field="symptom" style="grid-column:1/-1"><label>随访症状（可多选，可自定义补充）</label>' +
      '<div class="po-chip-group">' +
      SYMPTOM_OPTS.map(function (o) {
        var on = (v.symptom || []).indexOf(o) >= 0;
        return '<label class="po-chip"><input type="checkbox" data-symptom="' + esc(o) + '"' + (on ? ' checked' : '') + '><span>' + esc(o) + '</span></label>';
      }).join('') +
      '</div>' +
      '<input id="' + p + 'SymptomCustom" placeholder="其他症状（多个用逗号分隔）" style="margin-top:8px" value="' +
      esc((v.symptomCustom && v.symptomCustom !== '-') ? v.symptomCustom : '') + '"></div>' +

      '<div class="form-group" data-field="vitals"><label>血压（mmHg）</label>' +
      '<div style="display:flex;gap:6px;align-items:center">' +
      '<input type="number" id="' + p + 'BpSys" placeholder="收缩压" min="40" max="300" style="flex:1" value="' + esc(v.bpSys || '') + '">' +
      '<span style="color:#94a3b8">/</span>' +
      '<input type="number" id="' + p + 'BpDia" placeholder="舒张压" min="20" max="200" style="flex:1" value="' + esc(v.bpDia || '') + '">' +
      '</div></div>' +

      '<div class="form-group" data-field="weight"><label>体重（kg）</label>' +
      '<input type="number" id="' + p + 'Weight" placeholder="体重" min="1" max="400" step="0.1" value="' + esc(v.weight || '') + '"></div>' +

      '<div class="form-group" data-field="efficacy"><label>疗效评估</label>' +
      sel('Efficacy', '疗效评估', EFFICACY_OPTS, v.efficacy) + '</div>' +

      '<div class="form-group" data-field="sideEffect"><label>治疗副作用（可选其他后补充）</label>' +
      sel('SideEffect', '治疗副作用', ['请选择'].concat(SIDE_OPTS), v.sideEffect) +
      '<input id="' + p + 'SideCustom" placeholder="其他副作用（选填）" style="margin-top:6px" value="' +
      esc((v.sideCustom && v.sideCustom !== '-') ? v.sideCustom : '') + '"></div>' +

      /* ===== 复发 / 转移事件（首次发现） ===== */
      '<div class="form-group" data-field="recur"><label>是否发生复发/转移</label>' +
      sel('Recur', '是否发生复发/转移', ['请选择', '是', '否'], v.recur) + '</div>' +

      '<div class="form-group" data-field="recurDate"><label>复发/转移首次发现时间 ' + req + '</label>' +
      '<input type="date" id="' + p + 'RecurDate" value="' + dateVal(v.recurDate) + '"></div>' +

      '<div class="form-group" data-field="recurSite"><label>复发/转移部位 ' + req + '</label>' +
      sel('RecurSite', '复发/转移部位', RECUR_SITE_OPTS, v.recurSite) + '</div>' +

      '<div class="form-group" data-field="recurMethod"><label>确认方式 ' + req + '</label>' +
      sel('RecurMethod', '确认方式', RECUR_METHOD_OPTS, v.recurMethod) + '</div>' +

      '<div class="form-group" data-field="recurNew"><label>是否为新发原灶</label>' +
      sel('RecurNew', '是否为新发原灶', ['请选择', '是', '否'], v.recurNew) + '</div>' +

      '<div class="form-group" style="grid-column:1/-1"><label>备注</label>' +
      '<textarea id="' + p + 'Remark" placeholder="随访备注（选填）" style="width:100%;min-height:72px;padding:8px 10px;border:1px solid #d1d8e0;border-radius:6px;font-size:13px;line-height:1.7;resize:vertical;font-family:inherit">' + esc(v.remark || '') + '</textarea></div>' +

      '</div>';
  };

  window.postopRenderFormSection = function (opts) {
    opts = opts || {};
    var active = opts.activeSection !== false;
    var sid = opts.sectionId || 'entry-postop';
    return '<section class="entry-section' + (active ? ' active' : '') + '" id="' + sid + '" data-step="2">' +
      '<div class="entry-section-title">随访报告信息</div>' +
      window.postopRenderFormFields(opts) +
      '</section>';
  };

  /** 根据"最后接触状态"动态显隐死亡字段组和失访原因字段（需求§7.2/F-03.02.04）
   *  prefix 可省略；省略时先按 poRpt 找，再按当前表单里任意 *Status 自动识别前缀
   *  （报告卡录入第三步用的是 cardFu 前缀，报卡页面没有 poRptStatus）。 */
  window.postopToggleFields = function (prefix) {
    var p = prefix || 'poRpt';
    var statusEl = document.getElementById(p + 'Status');
    if (!statusEl) {
      statusEl = document.querySelector('.entry-form-panel select[id$="Status"], #entry-postop select[id$="Status"]');
      if (statusEl) p = String(statusEl.id).replace(/Status$/, '');
    }
    if (!statusEl) return;
    var scope = statusEl.closest('section') || document;
    var status = statusEl.value || '';
    var deathFields = ['deathPlace', 'deathCause', 'deathIcd', 'deathDate', 'deathDoctor'];
    deathFields.forEach(function (key) {
      var el = scope.querySelector('[data-field="' + key + '"]');
      if (el) el.style.display = (status === '死亡') ? '' : 'none';
    });
    var lostEl = scope.querySelector('[data-field="lostReason"]');
    if (lostEl) lostEl.style.display = (status === '失访') ? '' : 'none';
    /* 非死亡时自动清空死亡相关值 */
    if (status !== '死亡') {
      ['Place', 'Cause', 'CauseIcd', 'DeathDate'].forEach(function (suffix) {
        var el = document.getElementById(p + suffix);
        if (el) { if (el.tagName === 'SELECT') el.selectedIndex = 0; else el.value = ''; }
      });
    }
    if (status !== '失访') {
      var lr = document.getElementById(p + 'LostReason');
      if (lr) lr.selectedIndex = 0;
    }

    /* 需求：根本死因 = 死因不详 → 死因 ICD10 不必填；其余死亡结局必填。
       并把死亡字段 data-required 按「是否死亡」动态挂载，避免隐藏字段被通用必填扫描误判。 */
    var causeEl = document.getElementById(p + 'Cause');
    var icdEl = document.getElementById(p + 'CauseIcd');
    var reqEl = document.getElementById(p + 'CauseIcdReq');
    var unknown = status === '死亡' && causeEl && causeEl.value === '死因不详';
    var deathReq = [['Place', '死亡地点'], ['Cause', '根本死因'], ['CauseIcd', '死因ICD10编码'], ['DeathDate', '死亡日期']];
    deathReq.forEach(function (pair) {
      var el = document.getElementById(p + pair[0]);
      if (!el) return;
      if (status === '死亡' && !(pair[0] === 'CauseIcd' && unknown)) el.setAttribute('data-required', pair[1]);
      else el.removeAttribute('data-required');
    });
    if (icdEl) {
      if (unknown) { icdEl.value = ''; icdEl.disabled = true; icdEl.placeholder = '死因不详无需填写'; }
      else { icdEl.disabled = false; icdEl.placeholder = '死因ICD10编码'; }
    }
    if (reqEl) reqEl.style.display = unknown ? 'none' : '';
    /* 复发/转移字段组：跟随「是否发生复发/转移」独立显隐 */
    if (typeof window.postopToggleRecur === 'function') window.postopToggleRecur(p);
  };

  /** 复发/转移字段组显隐：仅「是」时显示并必填 */
  window.postopToggleRecur = function (prefix) {
    var p = prefix || 'poRpt';
    var recurEl = document.getElementById(p + 'Recur');
    if (!recurEl) return;
    var scope = recurEl.closest('section') || document;
    var yes = recurEl.value === '是';
    ['recurDate', 'recurSite', 'recurMethod', 'recurNew'].forEach(function (key) {
      var el = scope.querySelector('[data-field="' + key + '"]');
      if (el) el.style.display = yes ? '' : 'none';
    });
    var reqPairs = [['RecurDate', '复发/转移首次发现时间'], ['RecurSite', '复发/转移部位'], ['RecurMethod', '确认方式']];
    reqPairs.forEach(function (pair) {
      var el = document.getElementById(p + pair[0]);
      if (!el) return;
      if (yes) el.setAttribute('data-required', pair[1]);
      else el.removeAttribute('data-required');
    });
    if (!yes) {
      ['RecurDate'].forEach(function (suffix) {
        var el = document.getElementById(p + suffix);
        if (el) el.value = '';
      });
      ['RecurSite', 'RecurMethod', 'RecurNew'].forEach(function (suffix) {
        var el = document.getElementById(p + suffix);
        if (el) el.selectedIndex = 0;
      });
    }
  };

  window.postopReadForm = function (prefix) {
    var p = prefix || 'poRpt';
    function val(id) {
      var el = document.getElementById(p + id);
      return el ? (el.value || '').trim() : '';
    }
    var symptoms = [];
    var statusEl0 = document.getElementById(p + 'Status');
    var scope0 = statusEl0 ? (statusEl0.closest('section') || document) : document;
    scope0.querySelectorAll('input[data-symptom]').forEach(function (cb) {
      if (cb.checked) symptoms.push(cb.getAttribute('data-symptom'));
    });
    /* 自定义症状：逗号（中英文）/顿号分隔，去重后并入 symptom 数组 */
    var symptomCustom = val('SymptomCustom');
    symptomCustom.split(/[,，、;；]/).forEach(function (s) {
      var t = (s || '').trim();
      if (t && symptoms.indexOf(t) < 0) symptoms.push(t);
    });
    var sideEffect = val('SideEffect');
    var sideCustom = val('SideCustom');
    if (sideEffect === '其他' && sideCustom) sideEffect = sideCustom;
    else if (!sideEffect && sideCustom) sideEffect = sideCustom;
    return {
      followupDate: '',
      lastContact: val('LastContact'),
      status: val('Status'),
      lostReason: val('LostReason'),
      followupMethod: val('FollowupMethod'),
      place: val('Place'),
      cause: val('Cause'),
      causeIcd: val('CauseIcd'),
      deathDate: val('DeathDate'),
      doctor: val('Doctor'),
      /* 随访内容明细 */
      symptom: symptoms,
      symptomCustom: symptomCustom,
      bpSys: val('BpSys'),
      bpDia: val('BpDia'),
      weight: val('Weight'),
      efficacy: val('Efficacy'),
      sideEffect: sideEffect,
      sideCustom: sideCustom,
      remark: val('Remark'),
      /* 复发 / 转移 */
      recur: val('Recur'),
      recurDate: val('RecurDate'),
      recurSite: val('RecurSite'),
      recurMethod: val('RecurMethod'),
      recurNew: val('RecurNew')
    };
  };

  window.postopValidateForm = function (prefix) {
    var data = window.postopReadForm(prefix);
    var missing = [];
    if (!data.lastContact) missing.push('最后接触日期');
    if (!data.status) missing.push('最后接触状态');
    if (data.status === '失访' && !data.lostReason) missing.push('失访原因');
    if (data.status === '死亡') {
      if (!data.place) missing.push('死亡地点');
      if (!data.cause) missing.push('根本死因');
      if (data.cause !== '死因不详' && !data.causeIcd) missing.push('死因ICD10编码');
      if (!data.deathDate) missing.push('死亡日期');
      if (data.deathDate && data.lastContact && data.lastContact > data.deathDate) {
        toast('最后接触日期不得晚于死亡日期', 'error');
        return null;
      }
      if (data.deathDate && data.lastContact && data.lastContact !== data.deathDate) toast('死亡日期与最后接触日期不一致，请核对', 'warning');
    } else {
      /* 非死亡：自动清空死亡相关字段（与报告卡 §8.2 / 本模块 §5.3.1 一致） */
      data.place = '';
      data.cause = '';
      data.causeIcd = '';
      data.deathDate = '';
    }
    /* 复发/转移：仅「是」时三个字段必填，否则全部清空 */
    if (data.recur === '是') {
      if (!data.recurDate) missing.push('复发/转移首次发现时间');
      if (!data.recurSite) missing.push('复发/转移部位');
      if (!data.recurMethod) missing.push('确认方式');
      if (data.recurDate && data.lastContact && data.recurDate > data.lastContact) {
        toast('复发/转移首次发现时间不得晚于最后接触日期', 'error');
        return null;
      }
    } else {
      data.recurDate = '';
      data.recurSite = '';
      data.recurMethod = '';
      data.recurNew = '';
    }
    /* 体征数值合法性 */
    if (data.bpSys && (Number(data.bpSys) < 40 || Number(data.bpSys) > 300)) missing.push('收缩压（40-300）');
    if (data.bpDia && (Number(data.bpDia) < 20 || Number(data.bpDia) > 200)) missing.push('舒张压（20-200）');
    if (data.bpSys && data.bpDia && Number(data.bpSys) <= Number(data.bpDia)) {
      toast('收缩压必须大于舒张压', 'error');
      return null;
    }
    if (data.weight && (Number(data.weight) < 1 || Number(data.weight) > 400)) missing.push('体重（1-400）');
    if (missing.length) {
      toast('请完善必填项：' + missing.join('、'), 'error');
      return null;
    }
    return data;
  };

  /* ================= 日期工具（本文件私有，不与随访信息管理共用） ================= */
  function poPad2(n) { return String(n).length < 2 ? '0' + n : String(n); }
  function poTodayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + poPad2(d.getMonth() + 1) + '-' + poPad2(d.getDate());
  }
  function poNowStr() {
    var d = new Date();
    return poTodayStr() + ' ' + poPad2(d.getHours()) + ':' + poPad2(d.getMinutes());
  }
  function poParse(s) {
    if (!s || s === '-' || !/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return null;
    var d = new Date(String(s) + 'T00:00:00');
    return isNaN(d.getTime()) ? null : d;
  }
  function poFmt(d) {
    return d.getFullYear() + '-' + poPad2(d.getMonth() + 1) + '-' + poPad2(d.getDate());
  }
  function poAddDays(s, n) {
    var d = poParse(s);
    if (!d) return '';
    d.setDate(d.getDate() + (parseInt(n, 10) || 0));
    return poFmt(d);
  }
  function poDayDiff(a, b) {
    var da = poParse(a), db = poParse(b);
    if (!da || !db) return 0;
    return Math.round((da.getTime() - db.getTime()) / 86400000);
  }

  /* ================= 异常数据自动识别 ================= */
  /** 体重变化（相对上一条有体重的随访）：下降 ≥10% 为骤降，≥5% 为下降 */
  function postopWeightDropText(prevW, curW) {
    var p = parseFloat(prevW), c = parseFloat(curW);
    if (!isFinite(p) || !isFinite(c) || p <= 0 || c <= 0) return '';
    var drop = (p - c) / p * 100;
    if (drop >= 10) return '体重骤降 ' + drop.toFixed(1) + '%';
    if (drop >= 5) return '体重下降 ' + drop.toFixed(1) + '%';
    return '';
  }
  /** events 为按日期倒序的事件数组；e 为其中一条，向前找最近一次有体重的记录作比较 */
  function postopWeightDrop(events, e) {
    if (!e || !e.weight) return '';
    var idx = events.indexOf(e);
    var prev = null;
    for (var k = (idx < 0 ? 0 : idx) + 1; k < events.length; k++) {
      if (events[k].weight) { prev = events[k].weight; break; }
    }
    return postopWeightDropText(prev, e.weight);
  }
  /** 血压字段级异常 */
  function postopFieldIssue(e) {
    if (!e) return '';
    var s = parseFloat(e.bpSys), d = parseFloat(e.bpDia);
    if (!isFinite(s) && !isFinite(d)) return '';
    if (isFinite(s) && isFinite(d) && s <= d) return '血压数值异常（收缩压≤舒张压）';
    if (isFinite(s) && s < 90) return '收缩压偏低 ' + s;
    if (isFinite(s) && s > 180) return '收缩压偏高 ' + s;
    if (isFinite(d) && d < 60) return '舒张压偏低 ' + d;
    if (isFinite(d) && d > 110) return '舒张压偏高 ' + d;
    return '';
  }
  function postopSortedEvents(r) {
    return (r.events || []).slice().sort(function (a, b) {
      var da = a.lastContact || a.date || '';
      var db = b.lastContact || b.date || '';
      return String(db).localeCompare(String(da));
    });
  }
  /** 单条档案的异常清单（基于最新一条随访） */
  function postopRecordAnomalies(r) {
    var out = [];
    var evs = postopSortedEvents(r);
    var latest = evs[0];
    if (!latest) return out;
    var w = postopWeightDrop(evs, latest);
    if (w) {
      var idx = evs.indexOf(latest), prevW = '';
      for (var k = idx + 1; k < evs.length; k++) { if (evs[k].weight) { prevW = evs[k].weight; break; } }
      out.push({ field: '体重', message: w + '（' + prevW + ' → ' + latest.weight + ' kg）' });
    }
    var b = postopFieldIssue(latest);
    if (b) out.push({ field: '血压', message: b + '（' + (latest.bpSys || '-') + '/' + (latest.bpDia || '-') + ' mmHg）' });
    if (latest.efficacy === '疾病进展(PD)') out.push({ field: '疗效评估', message: '疗效评估为疾病进展(PD)，建议核实是否复发或转移' });
    var od = postopOverdueDays(r);
    if (od > 0) out.push({ field: '随访时间', message: '随访已超期 ' + od + ' 天（应随访日期 ' + postopDueDate(r) + '）' });
    if (latest.recur === '是' && (!latest.recurDate || latest.recurDate === '-')) {
      out.push({ field: '复发/转移', message: '已标记复发/转移，但缺少首次发现时间' });
    }
    return out;
  }

  /** 应随访日期 = 最后接触日期 + 随访间隔（默认 90 天） */
  function postopDueDate(r) {
    return poAddDays(r.lastContact, 90);
  }
  /** 超期天数（>0 表示已超期；最后接触日期非法时返回 0） */
  function postopOverdueDays(r) {
    var due = postopDueDate(r);
    if (!due) return 0;
    return poDayDiff(poTodayStr(), due);
  }

  window.renderPostopRecurEvents = function () {
    ensureStyles();
    ensurePostopStore();
    var rows = [];
    store().forEach(function (r) {
      postopSortedEvents(r).forEach(function (e) {
        if (e.recur !== '是') return;
        rows.push({ r: r, e: e });
      });
    });
    rows.sort(function (a, b) {
      return String(b.e.recurDate || '').localeCompare(String(a.e.recurDate || ''));
    });
    var trs = rows.map(function (x, i) {
      var r = x.r, e = x.e;
      return '<tr><td class="num">' + (i + 1) + '</td>' +
        '<td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="postopDetail(\'' + esc(r.id) + '\')">' + esc(r.id) + '</a></td>' +
        '<td class="txt">' + esc(r.name) + '</td>' +
        '<td class="code">' + esc(e.recurDate || '-') + '</td>' +
        '<td class="txt">' + esc(e.recurSite || '-') + '</td>' +
        '<td class="txt">' + esc(e.recurMethod || '-') + '</td>' +
        '<td class="code">' + (e.recurNew === '是' ? '<span class="badge badge-danger">新发原灶</span>' :
          e.recurNew === '否' ? '<span class="badge badge-info">非新发</span>' : '<span style="color:#94a3b8">—</span>') + '</td>' +
        '<td class="txt">' + esc(r.site || '-') + ' / ' + esc(r.icd10 || '-') + '</td>' +
        '<td class="code">' + esc(e.lastContact || '-') + '</td>' +
        '<td class="txt">' + esc(e.doctor || '-') + '</td></tr>';
    }).join('') || '<tr><td colspan="10" style="text-align:center;color:#94a3b8;padding:28px">暂无复发/转移事件</td></tr>';
    var siteCount = {};
    rows.forEach(function (x) { var s = x.e.recurSite || '未填'; siteCount[s] = (siteCount[s] || 0) + 1; });
    var siteChips = Object.keys(siteCount).map(function (k) {
      return '<span class="badge badge-warning" style="margin-right:6px">' + esc(k) + ' ' + siteCount[k] + '</span>';
    }).join('') || '<span style="color:#94a3b8">—</span>';
    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="navigateTo(\'postop-followup\')">← 返回列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="card-detail-section-title" style="margin-bottom:12px">复发 / 转移事件（共 ' + rows.length + ' 条）</div>' +
      '<div style="margin-bottom:12px;font-size:13px;color:#475569">部位分布：' + siteChips + '</div>' +
      '<div class="table-wrap" style="border:1px solid #e2e8f0;border-radius:6px;overflow:auto">' +
      '<table class="data-table" style="margin:0;min-width:1500px"><thead><tr>' +
      '<th class="num">序号</th><th class="txt">报告卡编号</th><th class="txt">姓名</th><th class="code">首次发现时间</th>' +
      '<th class="txt">复发/转移部位</th><th class="txt">确认方式</th><th class="code">是否新发原灶</th>' +
      '<th class="txt">原发部位 / ICD10</th><th class="code">最后接触日期</th><th class="txt">报告医师</th>' +
      '</tr></thead><tbody>' + trs + '</tbody></table></div>' +
      '</div></div>';
  };

  window.postopEntryContext = window.postopEntryContext || {
    mode: 'postop-followup', followupId: '', backPage: 'postop-followup'
  };

  window.closePostopDetail = function () {
    var back = window._postopDetailBack || 'postop-followup';
    window._postopDetailBack = null;
    navigateTo(back);
  };

  /** 查看随访记录：整页仅展示随访记录列表（字段与登记「随访报告信息」一致） */
  window.postopDetail = function (id) {
    ensureStyles();
    var r = findRec(id);
    if (!r) { toast('未找到随访记录', 'error'); return; }
    postopCloseModal();
    window._postopDetailBack = postopCurrentPageId() || 'postop-followup';
    if (!Array.isArray(r.events)) {
      r.events = [{
        id: 'EV-' + (r.id || 'X') + '-1',
        lastContact: r.lastContact || r.reportDate || '-',
        status: r.status || '存活',
        place: r.place || '-',
        cause: r.cause || '-',
        causeIcd: r.causeIcd || '-',
        deathDate: r.deathDate || '-',
        doctor: r.doctor || '-'
      }];
    }
    var events = r.events.slice().sort(function (a, b) {
      var da = a.lastContact || a.date || '';
      var db = b.lastContact || b.date || '';
      return String(db).localeCompare(String(da));
    });
    function cell(v) { return esc(v == null || v === '' || v === '-' ? '-' : v); }
    function symptomCell(e) {
      if (!Array.isArray(e.symptom) || !e.symptom.length) return '<span style="color:#94a3b8">—</span>';
      return e.symptom.map(function (s) { return '<span class="badge badge-warning" style="margin-right:4px">' + esc(s) + '</span>'; }).join('');
    }
    function bpCell(e) {
      if (!e.bpSys && !e.bpDia) return '<span style="color:#94a3b8">—</span>';
      var txt = (e.bpSys || '-') + '/' + (e.bpDia || '-') + ' mmHg';
      var abn = postopFieldIssue({ bpSys: e.bpSys, bpDia: e.bpDia });
      return esc(txt) + (abn ? '<span class="po-anomaly">' + esc(abn) + '</span>' : '');
    }
    function weightCell(e) {
      if (!e.weight) return '<span style="color:#94a3b8">—</span>';
      var abn = postopWeightDrop(events, e);
      return esc(e.weight + ' kg') + (abn ? '<span class="po-anomaly">' + esc(abn) + '</span>' : '');
    }
    function recurCell(e) {
      if (e.recur !== '是') return '<span style="color:#94a3b8">—</span>';
      return '<span class="badge badge-danger">复发/转移</span>' +
        '<div style="font-size:12px;color:#64748b;margin-top:3px">' +
        esc([e.recurDate, e.recurSite, e.recurMethod, e.recurNew === '是' ? '新发原灶' : (e.recurNew === '否' ? '非新发' : '')].filter(function (x) { return x && x !== '-'; }).join(' · ')) +
        '</div>';
    }
    var eventRows = events.map(function (e, i) {
      if (!e.id) e.id = 'EV-' + r.id + '-' + Date.now() + '-' + i;
      var delBtn = (i === 0 && events.length > 1)
        ? '<button class="btn btn-danger btn-xs" onclick="postopDeleteLatestEvent(\'' + esc(r.id) + '\',\'' + esc(e.id) + '\')">删除</button>'
        : '<span style="color:#94a3b8">—</span>';
      return '<tr><td class="num">' + (i + 1) + '</td>' +
        '<td class="code">' + cell(e.lastContact || e.date) + '</td>' +
        '<td class="code">' + contactBadge(e.status) + '</td>' +
        '<td class="txt">' + symptomCell(e) + '</td>' +
        '<td class="code">' + bpCell(e) + '</td>' +
        '<td class="code">' + weightCell(e) + '</td>' +
        '<td class="txt">' + cell(e.efficacy) + '</td>' +
        '<td class="txt">' + cell(e.sideEffect) + '</td>' +
        '<td class="txt">' + recurCell(e) + '</td>' +
        '<td class="txt">' + cell(e.place) + '</td>' +
        '<td class="txt">' + cell(e.cause) + '</td>' +
        '<td class="txt">' + cell(e.causeIcd) + '</td>' +
        '<td class="code">' + cell(e.deathDate) + '</td>' +
        '<td class="txt">' + cell(e.doctor) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' + delBtn + '</td></tr>';
    }).join('') || '<tr><td colspan="15" style="text-align:center;color:#94a3b8;padding:16px">暂无随访记录</td></tr>';
    var actions =
      '<button class="btn btn-ghost btn-sm" onclick="closePostopDetail()">返回列表</button>' +
      '<button class="btn btn-primary btn-sm" onclick="postopAddRecord(\'' + esc(r.id) + '\')">添加随访记录</button>';
    var anomalies = postopRecordAnomalies(r);
    var anomalyTips = anomalies.length
      ? '<div style="margin-bottom:12px;padding:10px 12px;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;font-size:13px;color:#b91c1c;line-height:1.7">' +
        '<strong>⚠ 自动识别到 ' + anomalies.length + ' 项异常数据：</strong>' +
        anomalies.map(function (a) { return '<div>' + esc(a.message) + '（' + esc(a.field) + '）</div>'; }).join('') + '</div>'
      : '<div style="margin-bottom:12px;padding:10px 12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;font-size:13px;color:#15803d">✓ 未识别到异常数据（体重、血压、随访状态均在合理范围）</div>';
    var html =
      '<div class="card-detail-page">' +
      '<div class="card-detail-topbar"><div><div class="card-detail-title">查看随访记录</div>' +
      '<div class="card-detail-kicker">' + esc(r.name) + ' · ' + esc(r.id) + ' · ' + contactBadge(r.status) + '</div></div>' +
      '<div class="card-detail-actions">' + actions + '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      anomalyTips +
      '<div class="card-detail-section-title" style="margin-bottom:12px">随访记录（共 ' + events.length + ' 条）' +
      (events.length > 1 ? ' · 仅最新一条可删除' : '') + '</div>' +
      '<div class="table-wrap" style="border:1px solid #e2e8f0;border-radius:6px;overflow:auto">' +
      '<table class="data-table" style="margin:0;min-width:1900px"><thead><tr>' +
      '<th class="num">序号</th><th class="code">最后接触日期</th><th class="code">最后接触状态</th>' +
      '<th class="txt">症状信息</th><th class="code">血压</th><th class="code">体重</th>' +
      '<th class="txt">疗效评估</th><th class="txt">治疗副作用</th><th class="txt">复发/转移</th>' +
      '<th class="txt">死亡地点</th><th class="txt">根本死因</th><th class="txt">死因ICD10编码</th><th class="code">死亡日期</th><th class="txt">死亡报告医师</th>' +
      '<th class="sticky-col">操作</th>' +
      '</tr></thead><tbody>' + eventRows + '</tbody></table></div>' +
      '</div></div></div>';
    var box = document.getElementById('pageContainer');
    if (box) box.innerHTML = html;
    setActiveMenu(window._postopDetailBack);
    updateBreadcrumb(window._postopDetailBack, '查看随访记录');
    window.scrollTo(0, 0);
  };

  /** 删除最新一条随访记录，并回滚档案当前状态为次新记录 */
  window.postopDeleteLatestEvent = function (recId, eventId) {
    var r = findRec(recId);
    if (!r || !Array.isArray(r.events) || r.events.length <= 1) {
      toast('仅剩一条随访记录时不可删除', 'warning');
      return;
    }
    var sorted = r.events.slice().sort(function (a, b) {
      var da = a.lastContact || a.date || '';
      var db = b.lastContact || b.date || '';
      return String(db).localeCompare(String(da));
    });
    var latest = sorted[0];
    if (!latest || (eventId && latest.id !== eventId)) {
      toast('只能删除最新一条随访记录', 'error');
      return;
    }
    var tipDate = latest.lastContact || latest.date || '-';
    var tipStatus = latest.status || '-';
    showConfirm(
      '删除确认',
      '确定删除最新一条随访记录？\n最后接触日期：' + tipDate + '　状态：' + tipStatus + '\n删除后将回退为上一条随访的当前状态。',
      function () {
        var idx = r.events.indexOf(latest);
        if (idx < 0) idx = r.events.findIndex(function (e) { return e.id === latest.id; });
        if (idx >= 0) r.events.splice(idx, 1);
        var next = r.events.slice().sort(function (a, b) {
          var da = a.lastContact || a.date || '';
          var db = b.lastContact || b.date || '';
          return String(db).localeCompare(String(da));
        })[0];
        if (next) {
          r.lastContact = next.lastContact || next.date || r.lastContact;
          r.status = next.status || r.status;
          r.place = next.place || '-';
          r.cause = next.cause || '-';
          r.causeIcd = next.causeIcd || '-';
          r.deathDate = next.deathDate || '-';
          r.doctor = next.doctor || r.doctor;
        } else {
          r.lastContact = '-';
          r.status = '不详';
          r.place = '-';
          r.cause = '-';
          r.causeIcd = '-';
          r.deathDate = '-';
        }
        syncPostopCardMap();
        toast('已删除最新随访记录');
        postopDetail(recId);
      }
    );
  };

  /** 添加随访记录：跳转报告卡第三步同款「随访报告信息」整页 */
  window.postopAddRecord = function (id) {
    var r = findRec(id);
    if (!r) { toast('未找到随访档案', 'error'); return; }
    postopCloseModal();
    window.postopEntryContext = {
      mode: 'postop-followup',
      followupId: r.id,
      backPage: window._postopDetailBack || postopCurrentPageId() || 'postop-followup',
      prefill: {
        lastContact: r.lastContact,
        status: r.status,
        place: r.place,
        cause: r.cause,
        causeIcd: r.causeIcd || r.icd10,
        deathDate: r.deathDate,
        doctor: r.doctor,
        name: r.name,
        idNo: r.idNo,
        sex: r.sex,
        birth: r.birth,
        unit: r.unit,
        region: r.region
      }
    };
    navigateTo('postop-entry');
    if (typeof updateBreadcrumb === 'function') {
      updateBreadcrumb('postop-followup', '添加随访记录');
    }
    if (typeof setActiveMenu === 'function') {
      setActiveMenu('postop-followup');
    }
  };

  window.postopEdit = function (id) { return postopAddRecord(id); };

  /** 保存随访报告信息到主表 + events */
  window.postopSaveRecord = function (id, data) {
    var r = findRec(id);
    if (!r) return false;
    if (!Array.isArray(r.events)) r.events = [];

    var histDates = r.events.map(function (e) {
      return e.lastContact || e.date || '';
    }).filter(function (d) { return d && d !== '-'; });
    if (r.lastContact && r.lastContact !== '-') histDates.push(r.lastContact);
    var histMax = histDates.length
      ? histDates.slice().sort(function (a, b) { return String(b).localeCompare(String(a)); })[0]
      : '';
    if (histMax && data.lastContact && data.lastContact < histMax) {
      toast('当前提交的接触日期早于历史最后接触日期（' + histMax + '）', 'error');
      return false;
    }

    r.events.push({
      id: 'EV-' + r.id + '-' + (r.events.length + 1),
      followupDate: data.followupDate || '-',
      lastContact: data.lastContact || '-',
      status: data.status || '-',
      lostReason: data.status === '失访' ? (data.lostReason || '-') : '-',
      followupMethod: data.followupMethod || '-',
      place: data.status === '死亡' ? (data.place || '-') : '-',
      cause: data.status === '死亡' ? (data.cause || '-') : '-',
      causeIcd: data.status === '死亡' ? (data.causeIcd || '-') : '-',
      deathDate: data.status === '死亡' ? (data.deathDate || '-') : '-',
      doctor: data.doctor || '-',
      /* 随访内容明细 */
      symptom: Array.isArray(data.symptom) ? data.symptom.slice() : [],
      symptomCustom: data.symptomCustom || '',
      bpSys: data.bpSys || '',
      bpDia: data.bpDia || '',
      weight: data.weight || '',
      efficacy: data.efficacy || '',
      sideEffect: data.sideEffect || '',
      sideCustom: data.sideCustom || '',
      remark: data.remark || '',
      /* 复发 / 转移 */
      recur: data.recur || '',
      recurDate: data.recur === '是' ? (data.recurDate || '-') : '-',
      recurSite: data.recur === '是' ? (data.recurSite || '-') : '-',
      recurMethod: data.recur === '是' ? (data.recurMethod || '-') : '-',
      recurNew: data.recur === '是' ? (data.recurNew || '-') : '-'
    });
    var newEvent = r.events[r.events.length - 1];
    r.followupDate = data.followupDate || r.followupDate || data.lastContact;
    r.lastContact = data.lastContact;
    r.status = data.status;
    r.doctor = data.doctor || r.doctor;
    r.source = '电话随访';
    /* 主表保留最近一次随访内容明细，便于列表与异常识别直接取用 */
    r.symptom = newEvent.symptom;
    r.bpSys = newEvent.bpSys;
    r.bpDia = newEvent.bpDia;
    r.weight = newEvent.weight;
    r.efficacy = newEvent.efficacy;
    r.sideEffect = newEvent.sideEffect;
    if (data.status === '死亡') {
      r.deathDate = data.deathDate || '-';
      r.place = data.place || '-';
      r.cause = data.cause || '-';
      r.causeIcd = data.causeIcd || '-';
      r.checkStatus = (data.cause !== '死因不详' && !data.causeIcd) ? '校验错误' : '未校验';
      store().forEach(function (x) {
        if (x.idNo && r.idNo && x.idNo === r.idNo && x.id !== r.id) {
          x.status = '死亡';
          x.lastContact = data.lastContact;
          x.deathDate = data.deathDate;
          x.place = data.place;
          x.cause = data.cause;
          x.causeIcd = data.causeIcd;
          x.doctor = data.doctor || x.doctor;
          x.source = '电话随访';
        }
      });
    } else {
      r.deathDate = '-';
      r.place = '-';
      r.cause = '-';
      r.causeIcd = '-';
    }
    syncPostopCardMap();
    return true;
  };

  window.postopSaveEdit = function () {
    toast('请使用「添加随访记录」整页表单', 'warning');
  };

  window.postopDelete = function (id) {
    showConfirm('删除确认', '确定删除随访档案 ' + id + '？', function () {
      var i = store().findIndex(function (x) { return x.id === id; });
      if (i >= 0) store().splice(i, 1);
      syncPostopCardMap();
      toast('已删除');
      renderPage('postop-followup');
    });
  };

  window.postopVerify = function (id) {
    var r = findRec(id);
    if (!r) return;
    if (r.status === '死亡' && r.cause !== '死因不详' && (!r.causeIcd || r.causeIcd === '-')) {
      r.checkStatus = '校验错误';
      toast('死因ICD缺失，校验错误', 'error');
    } else {
      r.checkStatus = '校验通过';
      toast('核对通过');
    }
    syncPostopCardMap();
    renderPage(postopCurrentPageId() || 'postop-followup');
  };

  function postopCurrentPageId() {
    var a = document.querySelector('.menu-item.active');
    return a && a.dataset ? a.dataset.id : '';
  }

  window.postopBatchFilters = window.postopBatchFilters || {
    validation: '全部', exist: '全部', dateType: '上传日期', keyword: ''
  };
  window.postopBatchTempRecords = window.postopBatchTempRecords || [];

  /** 入口：进整页并自动拉起选文件弹窗（下载模板仍在随访列表工具栏） */
  window.postopOpenBatchUpload = function () {
    navigateTo('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
    setTimeout(function () {
      if (typeof postopBatchOpenImport === 'function') postopBatchOpenImport();
    }, 60);
  };

  /** 随访专用批量模板（与死因模板独立）：Name/Indno/Dlc/State/Deathda/Caus/CausICD10/DeadPlace/DeRepDoct */
  window.postopDownloadTemplate = function () {
    toast('随访批量模板下载中…（姓名/身份证号/最后接触日期/最后接触状态/死亡日期/根本死因/死因ICD10/死亡地点/报告医生）');
  };

  function visiblePostopBatchRows() {
    var f = window.postopBatchFilters || {};
    return (window.postopBatchTempRecords || []).filter(function (r) {
      if (r.validation === '已处理') return false;
      if (f.validation && f.validation !== '全部' && r.validation !== f.validation) return false;
      if (f.exist && f.exist !== '全部' && r.exist !== f.exist) return false;
      if (f.keyword) {
        var kw = f.keyword;
        if ([r.name, r.idNo, r.status, r.cause, r.causeIcd, r.doctor, r.fileName].join(' ').indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function postopBatchValidationBadge(v) {
    if (typeof validationBadge === 'function' && v !== '不存在') return validationBadge(v);
    if (v === '通过') return badge('通过', 'success');
    if (v === '警告') return badge('警告', 'warning');
    if (v === '不存在') return badge('不存在', 'warning');
    if (v === '错误') return badge('错误', 'danger');
    return badge(v || '-', 'muted');
  }

  function postopBatchExistBadge(v) {
    if (v === '存在') return badge('存在', 'success');
    if (v === '不存在') return badge('不存在', 'warning');
    return badge(v || '-', 'muted');
  }

  function renderPostopBatchTable(rows) {
    /* 列与随访批量模板一致：不携带肿瘤学字段（发病部位/ICD10/确诊日期等） */
    var headers = [
      '校验状态', '存在状态',
      '姓名', '身份证号', '最后接触日期', '最后接触状态', '死亡日期',
      '根本死因', '死因ICD10', '死亡地点', '报告医生',
      '上传日期'
    ];
    var colCount = headers.length + 2;
    var body = rows.length
      ? rows.map(function (r) {
        return '<tr>' +
          '<td><input type="checkbox" ' + (r.checked ? 'checked' : '') +
          ' onchange="postopBatchToggle(' + r.id + ',this.checked)"></td>' +
          '<td>' + postopBatchValidationBadge(r.validation) + '</td>' +
          '<td>' + postopBatchExistBadge(r.exist) + '</td>' +
          '<td>' + esc(r.name) + '</td>' +
          '<td>' + esc(r.idNo) + '</td>' +
          '<td>' + esc(r.lastContact || '-') + '</td>' +
          '<td>' + esc(r.status || '-') + '</td>' +
          '<td>' + esc(r.deathDate || '-') + '</td>' +
          '<td>' + esc(r.cause || '-') + '</td>' +
          '<td>' + esc(r.causeIcd || '-') + '</td>' +
          '<td>' + esc(r.place || '-') + '</td>' +
          '<td>' + esc(r.doctor || '-') + '</td>' +
          '<td>' + esc((r.uploadTime || '').slice(0, 10) || '-') + '</td>' +
          '<td class="sticky-col" style="white-space:nowrap">' +
          '<button class="btn btn-ghost btn-xs" onclick="postopBatchEditRow(' + r.id + ')">编辑</button> ' +
          '<button class="btn btn-danger btn-xs" onclick="postopBatchDeleteOne(' + r.id + ')">删除</button>' +
          '</td></tr>';
      }).join('')
      : '<tr><td colspan="' + colCount + '" style="text-align:center;color:#94a3b8;padding:36px">' +
        '暂无待处理数据，请先选择随访批量模板文件上传　' +
        '<button class="btn btn-primary btn-xs" onclick="postopBatchOpenImport()">选择文件</button>' +
        '</td></tr>';

    return '' +
      '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px">' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1400px"><thead><tr>' +
      '<th style="width:36px"><input type="checkbox" onchange="postopBatchToggleAll(this.checked)"></th>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '<th class="sticky-col">操作</th></tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  window.renderPostopUploadPage = function () {
    ensureStyles();
    ensurePostopStore();
    var f = window.postopBatchFilters;
    var rows = visiblePostopBatchRows();
    var checkedCount = (window.postopBatchTempRecords || []).filter(function (r) {
      return r.checked && r.validation !== '已处理';
    }).length;
    var region = postopRegionCascader();

    function sel(id, opts, cur, onchange) {
      return '<select id="' + id + '" onchange="' + onchange + '">' +
        opts.map(function (x) {
          return '<option' + (cur === x ? ' selected' : '') + '>' + x + '</option>';
        }).join('') + '</select>';
    }

    var batch = checkedCount > 0
      ? '<div class="void-batch-bar"><div class="void-batch-info">已选择 <strong>' + checkedCount +
        '</strong> 条记录（仅校验「通过 / 警告」且存在匹配的可入库随访主表）</div>' +
        '<div class="void-batch-actions">' +
        '<button class="btn btn-outline btn-sm" onclick="postopBatchExportExcel()">导出 Excel</button>' +
        '<button class="btn btn-primary btn-sm" onclick="postopBatchApplyValidated()">批量上传</button>' +
        '<button class="btn btn-danger btn-sm" onclick="postopBatchDeleteSelected()">批量删除</button>' +
        '</div></div>'
      : '';

    /* 进入本页后不再展示「批量登记 / 模板下载」；模板下载在随访列表工具栏 */
    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="navigateTo(\'postop-followup\');setActiveMenu(\'postop-followup\');updateBreadcrumb(\'postop-followup\')">← 返回列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter"><label>过滤行政区划</label>' + region + '</div>' +
      '<div class="form-group"><label>存在状态</label>' +
      sel('poBatchExistFilter', ['全部', '存在', '不存在'], f.exist, 'postopBatchQuery()') + '</div>' +
      '<div class="form-group"><label>校验状态</label>' +
      sel('poBatchValFilter', ['全部', '通过', '警告', '错误', '不存在'], f.validation, 'postopBatchQuery()') + '</div>' +
      '<div class="form-group search-group"><label>检索内容</label>' +
      '<input id="poBatchKeyword" placeholder="姓名 / 身份证号" value="' + esc(f.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\')postopBatchQuery()"></div>' +
      '<div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="postopBatchReset()">重置</button></div>' +
      '</div>' + batch + renderPostopBatchTable(rows) +
      '</div></div>';
  };

  window.postopBatchQuery = function () {
    var f = window.postopBatchFilters;
    f.validation = (document.getElementById('poBatchValFilter') || {}).value || '全部';
    f.exist = (document.getElementById('poBatchExistFilter') || {}).value || '全部';
    f.keyword = ((document.getElementById('poBatchKeyword') || {}).value || '').trim();
    renderPage('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
  };

  window.postopBatchReset = function () {
    window.postopBatchFilters = { validation: '全部', exist: '全部', dateType: '上传日期', keyword: '' };
    (window.postopBatchTempRecords || []).forEach(function (r) { r.checked = false; });
    renderPage('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
    toast('筛选条件已重置');
  };

  window.postopBatchToggle = function (id, checked) {
    var row = (window.postopBatchTempRecords || []).find(function (r) { return r.id === id; });
    if (row) row.checked = checked;
  };

  window.postopBatchToggleAll = function (checked) {
    visiblePostopBatchRows().forEach(function (r) { r.checked = checked; });
    renderPage('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
  };

  window.postopBatchDeleteOne = function (id) {
    var row = (window.postopBatchTempRecords || []).find(function (r) { return r.id === id; });
    if (row) { row.validation = '已处理'; row.checked = false; }
    renderPage('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
    toast('临时数据已删除');
  };

  /** 编辑批量行：与「添加随访记录」同一整页（报告卡第三步表单） */
  window.postopBatchEditRow = function (id) {
    var row = (window.postopBatchTempRecords || []).find(function (r) { return r.id === id; });
    if (!row || row.validation === '已处理') {
      toast('未找到该行', 'error');
      return;
    }
    window.postopEntryContext = {
      mode: 'postopBatchEdit',
      batchTempId: row.id,
      followupId: row.matchedId || '',
      backPage: 'postop-upload',
      prefill: {
        lastContact: row.lastContact !== '-' ? row.lastContact : '',
        status: row.status !== '-' ? row.status : '',
        place: row.place !== '-' ? row.place : '',
        cause: row.cause !== '-' ? row.cause : '',
        causeIcd: row.causeIcd !== '-' ? row.causeIcd : '',
        deathDate: row.deathDate !== '-' ? row.deathDate : '',
        doctor: row.doctor || '',
        name: row.name,
        idNo: row.idNo,
        sex: row.sex !== '-' ? row.sex : '',
        birth: row.birth !== '-' ? row.birth : '',
        unit: row.unit !== '-' ? row.unit : ''
      }
    };
    navigateTo('postop-entry');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '编辑批量上传行');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
  };

  /** 保存编辑：写回临时行并重新校验，返回批量上传整页 */
  window.postopBatchSaveEdit = function (batchTempId, data) {
    var row = (window.postopBatchTempRecords || []).find(function (r) { return r.id === batchTempId; });
    if (!row) {
      toast('未找到该行', 'error');
      return false;
    }
    var draft = {
      rowNo: row.rowNo,
      name: data.name || row.name,
      idNo: data.idNo || row.idNo,
      lastContact: data.lastContact,
      status: data.status,
      deathDate: data.deathDate || '',
      cause: data.cause || '',
      causeIcd: data.causeIcd || '',
      place: data.place || ''
    };
    var v = validatePostopUploadRow(draft);
    row.name = v.name;
    row.idNo = v.idNo;
    row.lastContact = v.lastContact;
    row.status = v.status;
    row.deathDate = v.deathDate;
    row.cause = v.cause;
    row.causeIcd = v.causeIcd;
    row.place = v.place;
    row.doctor = data.doctor || row.doctor || '';
    row.validation = v.level;
    row.exist = v.exist;
    row.level = v.level;
    row.checkStatus = v.checkStatus;
    row.error = (v.messages || []).join('；');
    row.matchedId = v.matchedId;
    row.matchedIds = v.matchedIds || [];
    toast('已保存，校验状态：' + v.level);
    navigateTo('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
    return true;
  };

  window.postopBatchDeleteSelected = function () {
    var sel = (window.postopBatchTempRecords || []).filter(function (r) { return r.checked && r.validation !== '已处理'; });
    if (!sel.length) { toast('请先选择要删除的记录', 'error'); return; }
    showConfirm('批量删除', '确定删除选中的 ' + sel.length + ' 条临时数据？', function () {
      sel.forEach(function (r) { r.validation = '已处理'; r.checked = false; });
      renderPage('postop-upload');
      if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
      toast('已删除 ' + sel.length + ' 条');
    });
  };

  window.postopBatchExportExcel = function () {
    var rows = (window.postopBatchTempRecords || []).filter(function (r) { return r.checked && r.validation !== '已处理'; });
    if (!rows.length) { toast('请先选择要导出的记录', 'error'); return; }
    toast('已导出 ' + rows.length + ' 条记录');
  };

  /** 与报告卡一致：小弹窗仅选文件，确认后落入整页列表 */
  window.postopBatchOpenImport = function () {
    window.postopPickState = { fileName: '' };
    renderPostopBatchPickDialog();
  };

  function renderPostopBatchPickDialog() {
    document.querySelectorAll('.bi-overlay').forEach(function (o) { o.remove(); });
    var st = window.postopPickState || { fileName: '' };
    var overlay = document.createElement('div');
    overlay.className = 'bi-overlay';
    overlay.innerHTML =
      '<div class="bi-dialog">' +
      '<div class="bi-header"><span>术后随访批量上传</span><span class="bi-close" onclick="postopBatchClosePick()">×</span></div>' +
      '<div class="bi-body">' +
      '<div class="bi-upload-zone ' + (st.fileName ? 'has-file' : '') + '" id="poUploadZone" onclick="document.getElementById(\'poBatchFileInput\').click()">' +
      '<div class="bi-upload-icon">📄</div>' +
      '<div class="bi-upload-text">' + (st.fileName ? '已选择文件' : '点击或拖拽文件到此处上传') + '</div>' +
      (st.fileName
        ? '<div class="bi-upload-filename">' + esc(st.fileName) + '</div>'
        : '<div class="bi-upload-hint">支持 .xlsx / .xls / .csv；请按模板填写：姓名、身份证号、最后接触日期、最后接触状态、死亡日期、根本死因、死因ICD10、死亡地点、报告医生</div>') +
      '</div>' +
      '<input type="file" id="poBatchFileInput" style="display:none" accept=".xlsx,.xls,.csv" onchange="postopBatchOnFileSelected(this)">' +
      '</div>' +
      '<div class="bi-footer">' +
      '<button class="btn btn-ghost btn-sm" onclick="postopBatchClosePick()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="postopBatchConfirmParse()" ' +
      (st.fileName ? '' : 'disabled') + '>确定添加</button>' +
      '</div></div>';
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) postopBatchClosePick();
    });
    document.body.appendChild(overlay);
  }

  window.postopBatchClosePick = function () {
    document.querySelectorAll('.bi-overlay').forEach(function (o) { o.remove(); });
  };

  window.postopBatchOnFileSelected = function (input) {
    if (!input || !input.files || !input.files[0]) return;
    window.postopPickState = { fileName: input.files[0].name };
    renderPostopBatchPickDialog();
  };

  window.postopBatchConfirmParse = function () {
    var name = (window.postopPickState && window.postopPickState.fileName) || '';
    if (!name) { toast('请先选择文件', 'error'); return; }
    postopBatchSimulateParse(name);
  };

  /** 匹配键：姓名 + 身份证号；返回全部命中灶（多原发全灶） */
  function findMatchedPostopByNameId(name, idNo) {
    var n = String(name || '').trim();
    var id = String(idNo || '').trim();
    if (!n || !id) return [];
    return store().filter(function (x) {
      return String(x.idNo || '').trim() === id && String(x.name || '').trim() === n;
    });
  }

  function postopBatchSimulateParse(fileName) {
    ensurePostopStore();
    var today = new Date().toISOString().slice(0, 10);
    var uploadTime = new Date().toISOString().slice(0, 16).replace('T', ' ');
    var demos = [
      {
        rowNo: 2, name: '张伟', idNo: '360102196503121234', lastContact: today,
        status: '存活', deathDate: '', cause: '', causeIcd: '', place: '', doctor: '王医生'
      },
      {
        rowNo: 3, name: '李娜', idNo: '360103197808152345', lastContact: '2025-01-01',
        status: '存活', deathDate: '', cause: '', causeIcd: '', place: '', doctor: '李医生'
      },
      {
        rowNo: 4, name: '王强', idNo: '360702199002283456', lastContact: '2026-06-01',
        status: '失访', deathDate: '', cause: '', causeIcd: '', place: '', doctor: '张医生'
      },
      {
        rowNo: 5, name: '刘洋', idNo: '360104198806074567', lastContact: '2026-06-28',
        status: '死亡', deathDate: '2026-06-28', cause: '肝恶性肿瘤', causeIcd: 'C22.0', place: '医院', doctor: '赵医生'
      },
      {
        rowNo: 6, name: '测试缺项', idNo: '360102196503129999', lastContact: '2026-07-01',
        status: '死亡', deathDate: '2026-07-01', cause: '肿瘤', causeIcd: '', place: '医院', doctor: ''
      },
      {
        rowNo: 7, name: '未知患者', idNo: '410199199001011234', lastContact: today,
        status: '存活', deathDate: '', cause: '', causeIcd: '', place: '', doctor: ''
      }
    ];
    var base = Date.now();
    demos.forEach(function (d, i) {
      var v = validatePostopUploadRow(d);
      window.postopBatchTempRecords.push({
        id: base + i + 1,
        checked: false,
        validation: v.level,
        exist: v.exist,
        name: v.name,
        idNo: v.idNo,
        status: v.status,
        lastContact: v.lastContact,
        deathDate: v.deathDate,
        cause: v.cause,
        causeIcd: v.causeIcd,
        place: v.place,
        doctor: d.doctor || '-',
        uploadType: '批量上传',
        uploadTime: uploadTime,
        fileName: fileName || '随访上传.xlsx',
        rowNo: v.rowNo,
        error: (v.messages || []).join('；'),
        matchedId: v.matchedId,
        matchedIds: v.matchedIds || [],
        level: v.level,
        checkStatus: v.checkStatus,
        raw: v.raw
      });
    });
    postopBatchClosePick();
    renderPage('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
    toast('解析完成，' + demos.length + ' 条数据已填充到列表，请检查校验状态');
  }

  function validatePostopUploadRow(row) {
    var errors = [];
    var warns = [];
    var name = String(row.name || '').trim();
    var idNo = String(row.idNo || '').trim();
    var status = String(row.status || '').trim();
    var lastContact = String(row.lastContact || '').trim();
    var deathDate = String(row.deathDate || '').trim();
    var cause = String(row.cause || '').trim();
    var causeIcd = String(row.causeIcd || '').trim();
    var place = String(row.place || '').trim();

    if (!name) errors.push('姓名为空');
    if (!idNo) errors.push('身份证号为空');
    else if (!/^\d{17}[\dXx]$/.test(idNo)) errors.push('身份证号格式不正确');

    if (!lastContact) errors.push('最后接触日期为空');
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(lastContact)) errors.push('最后接触日期格式应为 YYYY-MM-DD');

    if (!status) errors.push('最后接触状态为空');
    else if (CONTACT.indexOf(status) < 0) errors.push('最后接触状态不在允许取值内');

    /* 匹配键：姓名 + 身份证号（多原发返回全部灶） */
    var matchedList = (name && idNo && /^\d{17}[\dXx]$/.test(idNo))
      ? findMatchedPostopByNameId(name, idNo)
      : [];
    var matched = matchedList[0] || null;
    var matchedIds = matchedList.map(function (x) { return x.id; });
    var notExist = !!(name && idNo && /^\d{17}[\dXx]$/.test(idNo) && !matchedList.length);

    if (status === '死亡') {
      if (!deathDate) errors.push('死亡结局须填写死亡日期');
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(deathDate)) errors.push('死亡日期格式不正确');
      if (!cause) errors.push('死亡结局须填写根本死因');
      if (cause !== '死因不详' && !causeIcd) errors.push('死亡结局须填写死因 ICD10');
      if (!place) errors.push('死亡结局须填写死亡地点');
      if (deathDate && lastContact && deathDate !== lastContact) {
        warns.push('死亡日期与最后接触日期不一致');
      }
      if (deathDate && lastContact && /^\d{4}-\d{2}-\d{2}$/.test(deathDate) &&
          /^\d{4}-\d{2}-\d{2}$/.test(lastContact) && lastContact > deathDate) {
        errors.push('最后接触日期不得晚于死亡日期');
      }
      if (cause && /肿瘤|癌|肉瘤|白血病|淋巴瘤/.test(cause) && causeIcd &&
          !/^[CDcd]/.test(causeIcd)) {
        errors.push('根本死因为肿瘤时，死因 ICD10 须以 C 或 D 开头');
      }
    }

    /* 全灶校验：历史接触取最晚；确诊/死亡日期对每一灶检查 */
    if (matchedList.length && lastContact && /^\d{4}-\d{2}-\d{2}$/.test(lastContact)) {
      var maxHist = '';
      matchedList.forEach(function (m) {
        var lc = m.lastContact && m.lastContact !== '-' ? m.lastContact : '';
        if (lc && (!maxHist || lc > maxHist)) maxHist = lc;
        if (m.diagDate && lastContact < m.diagDate) {
          warns.push('最后接触日期早于确诊日期（' + m.diagDate + (matchedList.length > 1 ? '，灶 ' + m.id : '') + '）');
        }
        if (status === '死亡' && deathDate && m.diagDate && deathDate < m.diagDate) {
          errors.push('死亡日期不得早于确诊日期' + (matchedList.length > 1 ? '（灶 ' + m.id + '）' : ''));
        }
      });
      if (maxHist && lastContact < maxHist) {
        errors.push('当前提交的接触日期早于历史最后接触日期（' + maxHist + '）');
      }
    }

    var level;
    if (errors.length) level = '错误';
    else if (notExist) level = '不存在';
    else if (warns.length) level = '警告';
    else level = '通过';

    var messages = errors.concat(warns);
    if (notExist && messages.indexOf('系统中无匹配随访记录（姓名+身份证号）') < 0) {
      messages = ['系统中无匹配随访记录（姓名+身份证号）'].concat(messages);
    }
    return {
      rowNo: row.rowNo,
      name: name || '-',
      idNo: idNo || '-',
      lastContact: lastContact || '-',
      status: status || '-',
      deathDate: deathDate || '-',
      cause: cause || '-',
      causeIcd: causeIcd || '-',
      place: place || '-',
      matchedId: matched ? matched.id : '',
      matchedIds: matchedIds,
      exist: matchedList.length ? '存在' : '不存在',
      level: level,
      messages: messages,
      checkStatus: level === '错误' || level === '不存在' ? '校验错误' : (level === '警告' ? '未校验' : '校验通过'),
      raw: row
    };
  }

  window.postopBatchApplyValidated = function () {
    ensurePostopStore();
    var checked = (window.postopBatchTempRecords || []).filter(function (r) {
      return r.checked && r.validation !== '已处理';
    });
    if (!checked.length) { toast('请先选择要上传的记录', 'error'); return; }
    var okRows = checked.filter(function (r) {
      return (r.validation === '通过' || r.validation === '警告') && r.exist === '存在';
    });
    if (!okRows.length) {
      toast('选中的记录均不可入库（须通过/警告且系统中存在匹配档案）', 'error');
      return;
    }
    var updatedRows = 0;
    var updatedFoci = 0;
    var uploadDate = new Date().toISOString().slice(0, 10);
    okRows.forEach(function (r) {
      var foci = (r.matchedIds && r.matchedIds.length)
        ? store().filter(function (x) { return r.matchedIds.indexOf(x.id) >= 0; })
        : findMatchedPostopByNameId(r.name, r.idNo);
      if (!foci.length) return;
      foci.forEach(function (rec) {
        rec.lastContact = r.lastContact;
        rec.status = r.status;
        rec.source = '批量导入';
        rec.checkStatus = r.checkStatus;
        rec.uploadDate = uploadDate;
        if (r.doctor && r.doctor !== '-') rec.doctor = r.doctor;
        if (r.status === '死亡') {
          rec.deathDate = r.deathDate || '-';
          rec.cause = r.cause || '-';
          rec.causeIcd = r.causeIcd || '-';
          rec.place = r.place || '-';
        } else {
          rec.deathDate = '-';
          rec.cause = '-';
          rec.causeIcd = '-';
          rec.place = '-';
        }
        updatedFoci++;
      });
      r.validation = '已处理';
      r.checked = false;
      updatedRows++;
    });
    syncPostopCardMap();
    renderPage('postop-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
    toast('已入库 ' + updatedRows + ' 条上传行，全灶更新 ' + updatedFoci + ' 灶（其余选中项已跳过）');
  };

  // 手术名称：按发病部位映射（列表「手术名称」列展示用；同一部位确定性取一种，
  // 乳房/乳腺为同义部位均收录；未映射部位显示「—」）
  var SURGERY_BY_SITE = {
    '肺': ['胸腔镜下肺叶切除术', '胸腔镜下肺楔形切除术', '全肺切除术'],
    '乳腺': ['乳腺癌改良根治术', '保乳乳房切除术'],
    '乳房': ['乳腺癌改良根治术', '保乳乳房切除术'],
    '胃': ['远端胃大部切除术', '全胃切除术'],
    '肝': ['肝部分切除术', '解剖性肝段切除术'],
    '结直肠': ['结肠癌根治术', '直肠前切除术'],
    '食管': ['食管癌切除+胃代食管术'],
    '宫颈': ['广泛全子宫切除术'],
    '甲状腺': ['甲状腺癌根治术']
  };
  function postopSurgeryOf(r) {
    var site = r.site || '';
    var arr = SURGERY_BY_SITE[site];
    if (!arr || !arr.length) return '—';
    var idx = 0;
    var key = r.id || r.pid || site;
    for (var i = 0; i < key.length; i++) idx = (idx * 31 + key.charCodeAt(i)) >>> 0;
    return arr[idx % arr.length];
  }

  /** 身份证脱敏：保留前 6 后 4，中间用 * 掩码（导出与列表共用，避免脱敏被绕过） */
  function postopMaskIdNo(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s || s === '-') return '-';
    if (s.length <= 10) return s.charAt(0) + new Array(s.length).join('*');
    return s.slice(0, 6) + new Array(s.length - 9).join('*') + s.slice(-4);
  }

  /**
   * 随访任务状态：待随访 / 失访待召回 / 无需随访 / 暂不需随访
   * - 死亡、移居 → 无需随访（结局已定，不再随访）
   * - 失访       → 失访待召回（需要召回动作）
   * - 其余       → 按应随访日期（最后接触 + 90 天）判定：已超期或无最后接触 → 待随访，未到期 → 暂不需随访
   */
  function postopFollowStatusOf(r) {
    if (!r) return '无需随访';
    if (r.status === '死亡' || r.status === '移居') return '无需随访';
    /* 配置里人工设定的计划状态优先：已完成 / 已终止 → 不再计入随访任务 */
    var planStatus = postopPlanStatusOf(r);
    if (planStatus === '已完成') return '计划已完成';
    if (planStatus === '已终止') return '计划已终止';
    if (r.status === '失访') return '失访待召回';
    if (!r.lastContact || r.lastContact === '-') return '待随访';
    return postopOverdueDays(r) > 0 ? '待随访' : '暂不需随访';
  }
  /** 从术后随访配置（localStorage）读取该患者的计划状态 */
  function postopPlanStatusOf(r) {
    try {
      var raw = JSON.parse(localStorage.getItem('jx.postop.config.v1') || 'null');
      if (!raw || !raw.patients) return '';
      var rec = raw.patients[r.id] || raw.patients[r.reportCardId] || null;
      return rec && rec.planStatus ? String(rec.planStatus) : '';
    } catch (e) { return ''; }
  }
  /** 随访状态 badge 配色 */
  function postopFollowStatusBadge(s) {
    if (s === '待随访') return badge(s, 'warning');
    if (s === '失访待召回') return badge(s, 'danger');
    if (s === '无需随访') return badge(s, 'muted');
    if (s === '计划已完成') return badge(s, 'success');
    if (s === '计划已终止') return badge(s, 'muted');
    return badge(s || '-', 'info');
  }
  /** 「随访任务」筛选：need=需随访（待随访+失访待召回） / none=无需随访（其余，含计划已完成/已终止） */
  function postopTaskMatch(r, task) {
    if (!task) return true;
    var s = postopFollowStatusOf(r);
    var need = (s === '待随访' || s === '失访待召回');
    return task === 'need' ? need : !need;
  }

  /** 机构筛选下拉：取当前术后随访数据里出现过的报告单位（去重） */
  function postopOrgOptions(cur) {
    var seen = {}, list = [];
    (window.postopFollowupData || []).forEach(function (r) {
      var u = (r.unit || '').trim();
      if (u && u !== '-' && !seen[u]) { seen[u] = 1; list.push(u); }
    });
    list.sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); });
    return list.map(function (u) {
      return '<option value="' + esc(u) + '"' + (cur === u ? ' selected' : '') + '>' + esc(u) + '</option>';
    }).join('');
  }

  window.renderPostopRecords = function () {
    ensureStyles();
    ensurePostopStore();
    var st = window.postopRecordState;
    var rowsData = store().filter(function (r) {
      if (st.status && r.status !== st.status) return false;
      if (st.org && (r.unit || '') !== st.org) return false;
      if (!postopTaskMatch(r, st.task)) return false;
      if (st.reportCardId && r.reportCardId !== st.reportCardId && r.id !== st.reportCardId) return false;
      if (st.keyword) {
        var kw = st.keyword;
        if ([r.id, r.reportCardId, r.name, r.idNo, r.site, r.unit].join(' ').indexOf(kw) < 0) return false;
      }
      return true;
    });
    var filterHint = st.reportCardId
      ? '<div style="margin-bottom:10px;font-size:13px;color:#475569">已按报告卡 <strong>' + esc(st.reportCardId) +
        '</strong> 过滤　<button class="btn btn-ghost btn-xs" onclick="postopRecordState.reportCardId=\'\';postopRecordState.keyword=\'\';renderPage(\'postop-followup\')">清除</button></div>'
      : '';

    var rows = rowsData.map(function (r) {
      var followStatus = postopFollowStatusOf(r);
      return '<tr>' +
        '<td class="code">' + postopFollowStatusBadge(followStatus) + '</td>' +
        '<td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="postopDetail(\'' + esc(r.id) + '\')">' + esc(r.id) + '</a></td>' +
        '<td class="txt">' + esc(r.name) + '</td>' +
        '<td class="txt">' + esc(postopMaskIdNo(r.idNo)) + '</td>' +
        '<td class="code">' + esc(r.sex) + '</td>' +
        '<td class="num">' + ageOf(r.birth) + '</td>' +
        '<td class="code">' + esc(r.birth || '-') + '</td>' +
        '<td class="txt">' + esc(r.site || '-') + '</td>' +
        '<td class="txt">' + esc(r.icd10 || '-') + '</td>' +
        '<td class="code">' + esc(r.diagDate || '-') + '</td>' +
        '<td class="txt">' + esc(postopSurgeryOf(r)) + '</td>' +
        '<td class="code">' + esc(r.lastContact || '-') + '</td>' +
        '<td class="txt">' + esc(r.unit || '-') + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        '<button class="btn btn-ghost btn-xs" onclick="postopDetail(\'' + esc(r.id) + '\')">查看</button> ' +
        '<button class="btn btn-primary btn-xs" onclick="postopAddRecord(\'' + esc(r.id) + '\')">添加</button> ' +
        '<button class="btn btn-outline btn-xs" onclick="postopOpenConfig(\'' + esc(r.id) + '\')">配置</button>' +
        '</td></tr>';
    }).join('') || '<tr><td colspan="14" style="text-align:center;color:#94a3b8;padding:28px">无匹配记录</td></tr>';

    return filterHint +
      '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-import btn-sm" onclick="postopOpenBatchUpload()">批量上传</button>' +
      '<button class="btn btn-outline btn-sm" onclick="postopDownloadTemplate()">模板下载</button>' +
      '<button class="btn btn-outline btn-sm" onclick="navigateTo(\'postop-recur\');setActiveMenu(\'postop-followup\');updateBreadcrumb(\'postop-followup\',\'复发转移事件\')">复发/转移事件</button>' +
      '<button class="btn btn-outline btn-sm" onclick="navigateTo(\'followup-analysis\')">随访分析</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>' + postopRegionCascader() + '</div>' +
      '<div class="form-group"><label>机构</label><select onchange="postopRecordState.org=this.value;renderPage(\'postop-followup\')">' +
      '<option value="">全部机构</option>' + postopOrgOptions(st.org) + '</select></div>' +
      '<div class="form-group"><label>随访任务</label><select onchange="postopRecordState.task=this.value;renderPage(\'postop-followup\')">' +
      '<option value="">全部</option>' +
      '<option value="need"' + (st.task === 'need' ? ' selected' : '') + '>需随访</option>' +
      '<option value="none"' + (st.task === 'none' ? ' selected' : '') + '>无需随访</option>' +
      '</select></div>' +
      '<div class="form-group search-group"><label>检索</label><input placeholder="登记编号 / 姓名 / 身份证号" value="' + esc(st.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\'){postopRecordState.keyword=this.value;renderPage(\'postop-followup\')}"></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="postopRecordState={status:\'\',org:\'\',task:\'\',keyword:\'\',reportCardId:\'\',view:\'list\'};renderPage(\'postop-followup\')">重置</button>' +
      '</div>' +
      '</div>' +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">共 ' + rowsData.length + ' 条 · 死亡 ' +
      rowsData.filter(function (x) { return x.status === '死亡'; }).length + ' 条</div>' +
      '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px"><div class="table-wrap"><table class="data-table" style="margin:0;min-width:2000px"><thead><tr>' +
      '<th class="code">随访状态</th><th class="txt">报告卡编号</th><th class="txt">姓名</th><th class="txt">身份证号码</th><th class="code">性别</th><th class="num">年龄</th><th class="code">出生日期</th><th class="txt">发病部位</th><th class="txt">ICD10</th>' +
      '<th class="code">确诊日期</th><th class="txt">手术名称</th><th class="code">最后接触时间</th><th class="txt">手术单位</th>' +
      '<th class="sticky-col" style="width:200px">操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
      '<div class="void-pagination"><div class="void-pagination-info">共' + rowsData.length + '条记录，第1/1页</div>' +
      '<div class="void-pagination-controls"><button onclick="toast(\'已是第一页\')">‹</button><input type="text" value="1" readonly><button onclick="toast(\'已是最后一页\')">›</button></div></div>' +
      '</div></div>';
  };

  // 死亡信息列表 / 死因管理 UI 见 death-module.js（数据层仍在本文件 ensurePostopStore 等）

  window.postopCloseModal = postopCloseModal;

  /* ===== 术后随访「添加随访记录 / 批量行编辑」整页表单（本文件独立实现，不复用 death-module.js） ===== */
  window.postopRenderEntryForm = function () {
    ensureStyles();
    var ctx = window.postopEntryContext || { mode: 'postop-followup', backPage: 'postop-followup', prefill: {} };
    var mode = ctx.mode || 'postop-followup';
    var pre = ctx.prefill || {};
    var isBatchEdit = mode === 'postopBatchEdit';
    var tip = isBatchEdit
      ? '<li>本页字段与随访报告信息一致；保存后写回批量上传临时行并重新校验。</li><li>带红色 <span class="required">*</span> 为必填；状态=死亡时死亡相关字段条件必填。</li>'
      : '<li>本页字段与随访报告信息一致；保存后追加一条随访事件并刷新档案当前状态。</li><li>带红色 <span class="required">*</span> 为必填；状态=死亡时死亡相关字段条件必填。</li>';
    var summary =
      '<div style="margin-bottom:14px;padding:10px 12px;background:#f8fafc;border:1px solid #e8eef4;border-radius:6px;font-size:13px;color:#475569">' +
      '患者：<strong>' + esc(pre.name || '-') + '</strong>' +
      (ctx.followupId ? ' · ' + esc(ctx.followupId) : '') +
      (pre.idNo ? ' · ' + esc(pre.idNo) : '') +
      (isBatchEdit ? '　<span style="color:#667085">（批量上传行编辑）</span>' : '') +
      '</div>';
    var contactLine = (!isBatchEdit && typeof window.followupContactLine === 'function')
      ? window.followupContactLine(pre.name, pre.idNo, ctx.followupId)
      : '';
    var formBody = typeof window.postopRenderFormSection === 'function'
      ? window.postopRenderFormSection({ prefix: 'poRpt', values: pre, activeSection: true, requireFollowupDate: true })
      : '<div class="entry-section-title">随访报告信息</div>';
    var submitLabel = isBatchEdit ? '保存' : '保存随访记录';
    var backLabel = isBatchEdit ? '返回批量上传' : '返回列表';
    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="postopEntryGoBack()">← ' + backLabel + '</button>' +
      '</div></div>' +
      '<div class="entry-alert"><div class="entry-alert-title">⚠ 提示！</div><ol>' + tip + '</ol></div>' +
      '<div class="panel entry-form-panel"><div class="panel-body">' +
      '<div class="entry-step-tabs" id="postopEntryTabs"><div class="step-tabs-inner">' +
      '<button type="button" class="step-btn done" disabled title="请在报告卡登记中填写"><span class="step-index">1</span><span>发病人口信息</span></button>' +
      '<button type="button" class="step-btn done" disabled title="请在报告卡登记中填写"><span class="step-index">2</span><span>肿瘤报告信息</span></button>' +
      '<button type="button" class="step-btn active"><span class="step-index">3</span><span>随访报告信息</span></button>' +
      '</div></div>' +
      summary + contactLine + formBody +
      '<div class="form-actions">' +
      '<button class="btn btn-primary" onclick="postopEntrySubmit()">' + submitLabel + '</button>' +
      '<button class="btn btn-ghost" onclick="postopEntryReset()">重置</button>' +
      '</div>' +
      '</div></div>';
  };

  window.postopEntryGoBack = function () {
    var ctx = window.postopEntryContext || {};
    var back = ctx.backPage || 'postop-followup';
    if (back === 'postop-upload') {
      navigateTo('postop-upload');
      if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
      return;
    }
    navigateTo(back);
    if (typeof setActiveMenu === 'function') setActiveMenu(back);
  };

  window.postopEntryReset = function () {
    ['poRptLastContact', 'poRptCauseIcd', 'poRptDeathDate', 'poRptDoctor',
      'poRptBpSys', 'poRptBpDia', 'poRptWeight', 'poRptRecurDate',
      'poRptSymptomCustom', 'poRptSideCustom', 'poRptRemark', 'poRptFollowupMethod'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    ['poRptStatus', 'poRptPlace', 'poRptCause', 'poRptLostReason',
      'poRptEfficacy', 'poRptSideEffect', 'poRptRecur', 'poRptRecurSite', 'poRptRecurMethod', 'poRptRecurNew'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.selectedIndex = 0;
    });
    var scope = document.getElementById('poRptStatus');
    scope = scope ? (scope.closest('section') || document) : document;
    scope.querySelectorAll('input[data-symptom]').forEach(function (cb) { cb.checked = false; });
    if (typeof window.postopToggleFields === 'function') window.postopToggleFields('poRpt');
    toast('表单已重置');
  };

  window.postopEntrySubmit = function () {
    var ctx = window.postopEntryContext || { mode: 'postop-followup' };
    var data = typeof window.postopValidateForm === 'function' ? window.postopValidateForm('poRpt') : null;
    if (!data) return;

    if (ctx.mode === 'postopBatchEdit') {
      if (!ctx.batchTempId || typeof window.postopBatchSaveEdit !== 'function') {
        toast('未找到批量上传行', 'error');
        return;
      }
      window.postopBatchSaveEdit(ctx.batchTempId, data);
      return;
    }

    if (!ctx.followupId || typeof window.postopSaveRecord !== 'function') {
      toast('未找到随访档案', 'error');
      return;
    }
    if (!window.postopSaveRecord(ctx.followupId, data)) return;
    toast(data.status === '死亡' ? '已添加随访记录，死亡结局已记录' : '已添加随访记录');
    var back = ctx.backPage || 'postop-followup';
    if (back === 'postop-upload') {
      navigateTo('postop-upload');
      if (typeof setActiveMenu === 'function') setActiveMenu('postop-followup');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('postop-followup', '批量上传');
      return;
    }
    if (back === 'postop-followup') {
      window._postopDetailBack = back;
      if (typeof window.postopDetail === 'function') window.postopDetail(ctx.followupId);
      else navigateTo(back);
      return;
    }
    navigateTo(back);
  };

  // 路由：术后随访三张整页（列表 / 批量上传 / 添加随访记录）全部由本文件接管，
  // 不复用 app.html 与 death-module.js 的分支，因此不影响随访信息管理。
  (function patchPostopRoutes() {
    // 这些子页面不在 app.html 的 menuData 里，findPath 找不到路径：
    // renderPage 里补的面包屑会被 navigateTo 结尾的 updateBreadcrumb(id) 覆盖成「首页」，
    // 所以在 navigateTo 之后统一再补一次（父级都挂到「术后随访」）。
    var SUB_LABEL = {
      'postop-upload': '批量上传',
      'postop-recur': '复发/转移事件'
    };
    function fixSubCrumb(id) {
      var label = SUB_LABEL[id];
      if (!label) return;
      if (typeof setActiveMenu === 'function') { try { setActiveMenu('postop-followup'); } catch (e) {} }
      if (typeof updateBreadcrumb === 'function') { try { updateBreadcrumb('postop-followup', label); } catch (e) {} }
    }
    function install() {
      var prev = window.renderPage;
      if (typeof prev === 'function' && !prev.__postopRoutesPatched) {
        var wrapped = function (id) {
          var box = document.getElementById('pageContainer');
          var html = null;
          if (id === 'postop-followup' && typeof window.renderPostopRecords === 'function') {
            html = window.renderPostopRecords();
          } else if (id === 'postop-upload' && typeof window.renderPostopUploadPage === 'function') {
            html = window.renderPostopUploadPage();
          } else if (id === 'postop-entry' && typeof window.postopRenderEntryForm === 'function') {
            html = window.postopRenderEntryForm();
          } else if (id === 'postop-recur' && typeof window.renderPostopRecurEvents === 'function') {
            html = window.renderPostopRecurEvents();
          }
          if (html !== null) {
            if (box) box.innerHTML = html;
            if (typeof autoSizeSelects === 'function') { try { autoSizeSelects(); } catch (e) {} }
            var mc = document.getElementById('mainContent');
            if (mc) mc.scrollTop = 0;
            fixSubCrumb(id);
            // innerHTML 注入的内联 <script> 不会执行，表单初始显隐在这里显式初始化
            if (id === 'postop-entry' && typeof window.postopToggleFields === 'function') {
              try { window.postopToggleFields('poRpt'); } catch (e) {}
            }
            return;
          }
          return prev.apply(this, arguments);
        };
        wrapped.__postopRoutesPatched = true;
        window.renderPage = wrapped;
      }
      var prevNav = window.navigateTo;
      if (typeof prevNav === 'function' && !prevNav.__postopNavPatched) {
        var navWrapped = function (id) {
          var ret = prevNav.apply(this, arguments);
          fixSubCrumb(id);
          return ret;
        };
        navWrapped.__postopNavPatched = true;
        window.navigateTo = navWrapped;
      }
    }
    install();
    setTimeout(install, 0);
    setTimeout(install, 200);
  })();

  // 初始化：建立术后随访自己的数据表
  ensurePostopStore();
})();
