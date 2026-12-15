/**
 * 随访信息上传数据层 + 与死亡信息互跳
 * 随访主表 / 死亡=死亡子集视图 / 死因匹配回写
 */
(function () {
  'use strict';
  /* ==================== 根本死因 → 死因ICD10 联动 ==================== */
  /* 需求：根本死因选「肿瘤」时，死因ICD10 只能从肿瘤编码（C/D 开头）中选；
     其他类别给出对应范围的常用编码；死因不详 → 免填。 */
  window.tumorCauseIcdDict = window.tumorCauseIcdDict || [
    { code: 'C34.9', name: '肺恶性肿瘤' },
    { code: 'C34.0', name: '主支气管恶性肿瘤' },
    { code: 'C50.9', name: '乳腺恶性肿瘤' },
    { code: 'C50.3', name: '乳腺内下象限恶性肿瘤' },
    { code: 'C16.9', name: '胃恶性肿瘤' },
    { code: 'C18.9', name: '结肠恶性肿瘤' },
    { code: 'C19', name: '直肠乙状结肠交界处恶性肿瘤' },
    { code: 'C20', name: '直肠恶性肿瘤' },
    { code: 'C22.0', name: '肝细胞癌' },
    { code: 'C22.1', name: '肝内胆管癌' },
    { code: 'C25.9', name: '胰腺恶性肿瘤' },
    { code: 'C15.9', name: '食管恶性肿瘤' },
    { code: 'C53.9', name: '宫颈恶性肿瘤' },
    { code: 'C54.1', name: '子宫内膜恶性肿瘤' },
    { code: 'C56', name: '卵巢恶性肿瘤' },
    { code: 'C61', name: '前列腺恶性肿瘤' },
    { code: 'C67.9', name: '膀胱恶性肿瘤' },
    { code: 'C64', name: '肾恶性肿瘤' },
    { code: 'C71.9', name: '脑恶性肿瘤' },
    { code: 'C73', name: '甲状腺恶性肿瘤' },
    { code: 'C81.9', name: '淋巴瘤' },
    { code: 'C90.0', name: '多发性骨髓瘤' },
    { code: 'C91.0', name: '急性淋巴细胞白血病' },
    { code: 'C92.0', name: '急性髓系白血病' },
    { code: 'C77.0', name: '淋巴结继发恶性肿瘤' },
    { code: 'C78.0', name: '肺继发恶性肿瘤' },
    { code: 'C78.7', name: '肝继发恶性肿瘤' },
    { code: 'C79.3', name: '脑继发恶性肿瘤' },
    { code: 'C79.5', name: '骨继发恶性肿瘤' },
    { code: 'C80.0', name: '恶性肿瘤全身转移' },
    { code: 'C80.9', name: '恶性肿瘤未特指' },
    { code: 'D37.9', name: '消化器官动态未定肿瘤' },
    { code: 'D48.9', name: '动态未定肿瘤' }
  ];
  window.nonTumorCauseIcdDict = window.nonTumorCauseIcdDict || [
    { code: 'I21.9', name: '急性心肌梗死' },
    { code: 'I25.9', name: '慢性缺血性心脏病' },
    { code: 'I50.9', name: '心力衰竭' },
    { code: 'I61.9', name: '脑出血' },
    { code: 'I63.9', name: '脑梗死' },
    { code: 'I64', name: '脑卒中未特指' },
    { code: 'I10', name: '高血压' },
    { code: 'J18.9', name: '肺炎' },
    { code: 'J44.9', name: '慢性阻塞性肺疾病' },
    { code: 'J96.9', name: '呼吸衰竭' },
    { code: 'K72.9', name: '肝衰竭' },
    { code: 'K74.6', name: '肝硬化' },
    { code: 'N18.5', name: '慢性肾衰竭' },
    { code: 'E11.9', name: '2型糖尿病' },
    { code: 'A41.9', name: '脓毒症' },
    { code: 'R64', name: '恶病质' },
    { code: 'W19', name: '跌倒未特指' },
    { code: 'X70', name: '故意自害' }
  ];

  /* 按根本死因类别取 ICD10 候选 */
  window.causeIcdOptionsFor = function (cause) {
    if (cause === '肿瘤') return window.tumorCauseIcdDict;
    if (cause === '心脑血管疾病' || cause === '呼吸系统疾病' || cause === '其他') return window.nonTumorCauseIcdDict;
    return [];
  };

  /* 把死因ICD10 控件在「文本框 ↔ 字典下拉」之间切换 */
  window.applyCauseIcdLinkage = function (prefix) {
    prefix = prefix || '';
    var causeEl = document.getElementById(prefix + 'Cause');
    var icdEl = document.getElementById(prefix + 'CauseIcd');
    if (!causeEl || !icdEl) return;
    var cause = causeEl.value || '';
    var cur = String(icdEl.value || '').replace(/^-$/, '');
    var opts = window.causeIcdOptionsFor(cause);

    // 死因不详：清空 + 禁用
    if (cause === '死因不详') {
      icdEl.value = '';
      icdEl.disabled = true;
      icdEl.placeholder = '死因不详无需填写';
      nearNote(icdEl, '该类别无需填写死因ICD10编码');
      return;
    }
    // 未选择或没有候选：恢复为普通文本框
    if (!opts.length) {
      if (icdEl.tagName !== 'INPUT') {
        var repl0 = document.createElement('input');
        repl0.id = prefix + 'CauseIcd';
        repl0.placeholder = '死因ICD10编码';
        repl0.setAttribute('data-required', '死因ICD10编码');
        repl0.className = icdEl.className || '';
        repl0.style.cssText = icdEl.style.cssText || '';
        repl0.value = cur;
        icdEl.parentNode.replaceChild(repl0, icdEl);
      } else {
        icdEl.disabled = false;
        icdEl.placeholder = '死因ICD10编码';
      }
      nearNote(document.getElementById(prefix + 'CauseIcd'), '');
      return;
    }

    // 有候选：渲染为下拉（保留原值；原值不在候选中则置于首位并标注）
    var inList = opts.some(function (o) { return o.code === cur; });
    var html = '<option value="">请选择死因ICD10编码</option>';
    if (cur && !inList) {
      html += '<option value="' + esc(cur) + '" selected>' + esc(cur) + '（原值，不在该类别常用表中）</option>';
    }
    html += opts.map(function (o) {
      return '<option value="' + o.code + '"' + (o.code === cur ? ' selected' : '') + '>' +
        o.code + ' ' + o.name + '</option>';
    }).join('');

    if (icdEl.tagName === 'SELECT') {
      icdEl.innerHTML = html;
      icdEl.disabled = false;
    } else {
      var selEl = document.createElement('select');
      selEl.id = prefix + 'CauseIcd';
      selEl.setAttribute('data-required', '死因ICD10编码');
      selEl.className = icdEl.className || '';
      selEl.style.cssText = icdEl.style.cssText || '';
      selEl.innerHTML = html;
      icdEl.parentNode.replaceChild(selEl, icdEl);
    }
    nearNote(document.getElementById(prefix + 'CauseIcd'),
      cause === '肿瘤' ? '已按「肿瘤」列出 ICD-10 C/D 开头编码' : '已按「' + cause + '」列出常用编码');
  };

  /* 在控件下方显示联动说明 */
  function nearNote(el, text) {
    if (!el) return;
    var box = el.parentNode;
    if (!box) return;
    var note = box.querySelector('.cicd-note');
    if (!text) { if (note) note.remove(); return; }
    if (!note) {
      note = document.createElement('div');
      note.className = 'cicd-note';
      note.style.cssText = 'font-size:12px;color:#64748b;margin-top:4px';
      box.appendChild(note);
    }
    note.textContent = text;
  }

  /* 根本死因切换时：同步必填状态 + 联动 ICD10 字典 */
  document.addEventListener('change', function (e) {
    var id = (e.target && e.target.id) || '';
    if (/Cause$/.test(id) && typeof window.toggleFollowupFormFields === 'function') {
      window.toggleFollowupFormFields(String(id).replace(/Cause$/, ''));
    }
    if (/Cause$/.test(id) && typeof window.applyCauseIcdLinkage === 'function') {
      window.applyCauseIcdLinkage(String(id).replace(/Cause$/, ''));
    }
  });

  /* 表单渲染后自动套用一次联动（编辑已有记录时也能正确显示） */
  function autoApplyCauseIcd() {
    var sels = document.querySelectorAll('select[id$="Cause"]');
    for (var i = 0; i < sels.length; i++) {
      var pid = String(sels[i].id).replace(/Cause$/, '');
      if (document.getElementById(pid + 'CauseIcd')) {
        try { window.applyCauseIcdLinkage(pid); } catch (err) { /* ignore */ }
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.autoApplyCauseIcd = autoApplyCauseIcd;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { setTimeout(autoApplyCauseIcd, 60); });
    }
  }

  var CONTACT = ['存活', '死亡', '移居', '失访', '不详'];
  var CHECK = ['未校验', '校验通过', '校验错误'];
  var SOURCES = ['报卡录入', '批量导入', '死因回写', '电话随访', '门诊随访', '入户调查', '被动比对'];

  window.followupRecordState = window.followupRecordState || {
    checkStatus: '', status: '', cardType: '', keyword: '', reportCardId: '', view: 'list'
  };
  window.deathRegFilters = window.deathRegFilters || {
    validation: '全部', exist: '全部', dateType: '死亡日期', keyword: '', view: 'list'
  };
  window.deathInfoState = window.deathInfoState || {
    checkStatus: '', source: '', causeLinked: '', keyword: '', reportCardId: ''
  };
  window.deathCauseState = window.deathCauseState || {
    matchStatus: '', diseaseType: '', keyword: ''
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
  function regionCascader() {
    return typeof renderRegionCascader === 'function' ? renderRegionCascader() : '<input>';
  }
  function opt(list, cur, allLabel) {
    return [''].concat(list).map(function (v) {
      return '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' +
        (v || allLabel) + '</option>';
    }).join('');
  }

  function fallbackCards() {
    return [
      { id: 'JX-2026-000091', name: '张伟', sex: '男', birth: '1965-03-12', idNo: '360102196503121234', phone: '13800000001', diagnosisDate: '2026-03-15', site: '肺', icd10: 'C34.9', region: '南昌市东湖区', reportDate: '2026-06-15', doctor: '王医生', reportUnit: '江西省肿瘤医院', cardType: '原始卡', checkStatus: '警告' },
      { id: 'JX-2026-000092', name: '张伟', sex: '男', birth: '1965-03-12', idNo: '360102196503121234', phone: '13800000001', diagnosisDate: '2026-04-20', site: '肺', icd10: 'C34.9', region: '南昌市东湖区', reportDate: '2026-06-13', doctor: '李医生', reportUnit: '南昌大学第一附属医院', cardType: '补报卡', checkStatus: '通过' },
      { id: 'JX-2026-000102', name: '李娜', sex: '女', birth: '1978-08-15', idNo: '360103197808152345', phone: '13700000001', diagnosisDate: '2026-02-20', site: '乳房', icd10: 'C50.9', region: '南昌市西湖区', reportDate: '2026-06-14', doctor: '张医生', reportUnit: '南昌大学第一附属医院', cardType: '原始卡', checkStatus: '通过' },
      { id: 'JX-2026-000118', name: '王强', sex: '男', birth: '1990-02-28', idNo: '360702199002283456', phone: '13600000001', diagnosisDate: '2026-01-15', site: '胃', icd10: 'C16.9', region: '赣州市章贡区', reportDate: '2026-06-12', doctor: '刘医生', reportUnit: '赣州市中心医院', cardType: '补报卡', checkStatus: '错误' },
      { id: 'JX-2026-000125', name: '刘洋', sex: '男', birth: '1988-06-07', idNo: '360104198806074567', phone: '13500000001', diagnosisDate: '2026-04-01', site: '肝', icd10: 'C22.0', region: '南昌市青云谱区', reportDate: '2026-06-10', doctor: '吴医生', reportUnit: '南昌市中心医院', cardType: '补报卡', checkStatus: '通过' },
      { id: 'JX-2026-000133', name: '陈静', sex: '女', birth: '1985-03-25', idNo: '360102198503255678', phone: '13900000005', diagnosisDate: '2026-03-20', site: '结直肠', icd10: 'C18.9', region: '南昌市东湖区', reportDate: '2026-06-08', doctor: '孙医生', reportUnit: '江西省肿瘤医院', cardType: '合并卡', checkStatus: '警告' }
    ];
  }

  function seedFollowupFromCards() {
    var cards = (window.reportCardListData && window.reportCardListData.length)
      ? window.reportCardListData
      : fallbackCards();
    var followMap = window.reportCardFollowup || {};
    // 保证死亡演示卡有完整死因
    if (!followMap['JX-2026-000125'] || followMap['JX-2026-000125'].state !== '死亡') {
      followMap['JX-2026-000125'] = {
        dlc: '2026-06-10', state: '死亡', deadplace: '医院', caus: '肝恶性肿瘤',
        causicd: 'C22.0', deathda: '2026-06-28', deadDoct: '吴医生'
      };
      window.reportCardFollowup = followMap;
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

    /* ===== 演示数据：追加 50 条死亡记录（直接进入死亡信息列表）===== */
    appendDemoDeathRows(list);

    /* ===== 演示数据：为「死亡」行补齐标准化死因编码字段（PRD F1/F6/F7/F13 需要）=====
       按报告卡 ID 稳定分配，保证每次进入页面数据一致、可复现。 */
    seedDeathCodeDemo(list);
    return list;
  }

  /* 演示用死因编码数据（死亡ID → 编码明细）*/
  var DEATH_CODE_DEMO = {
    'JX-2026-000125': {
      causeCat: '肿瘤', rootCode: 'C22.0', rootName: '肝细胞癌',
      directCause: '肝衰竭', mediate: ['肝恶性肿瘤'],
      other: ['高血压'], chain: '肝细胞癌(C22.0) → 肝衰竭',
      coder: '周敏', tumorNo: 'Z-2026-0125', createTime: '2026-06-30 14:20'
    },
    'JX-2026-000091': {
      causeCat: '肿瘤', rootCode: 'C34.9', rootName: '肺恶性肿瘤',
      directCause: '呼吸衰竭', mediate: ['肺恶性肿瘤'],
      other: ['慢性阻塞性肺疾病'], chain: '肺恶性肿瘤(C34.9) → 呼吸衰竭',
      coder: '李伟', tumorNo: 'Z-2026-0091', createTime: '2026-06-16 09:35'
    },
    'JX-2026-000102': {
      causeCat: '肿瘤', rootCode: 'C50.9', rootName: '乳腺恶性肿瘤',
      directCause: '颅内转移', mediate: ['乳腺恶性肿瘤', '脑转移瘤'],
      other: ['2型糖尿病'], chain: '乳腺恶性肿瘤(C50.9) → 脑转移瘤 → 颅内转移',
      coder: '周敏', tumorNo: 'Z-2026-0102', createTime: '2026-06-20 16:05'
    },
    'JX-2026-000092': {
      causeCat: '肿瘤', rootCode: 'C34.9', rootName: '肺恶性肿瘤',
      directCause: '恶病质', mediate: ['肺恶性肿瘤'],
      other: ['高血压'], chain: '肺恶性肿瘤(C34.9) → 恶病质',
      coder: '李伟', tumorNo: 'Z-2026-0092', createTime: '2026-06-18 11:40'
    },
    'JX-2026-000118': {
      causeCat: '肿瘤', rootCode: 'C16.9', rootName: '胃恶性肿瘤',
      directCause: '消化道出血', mediate: ['胃恶性肿瘤'],
      other: [], chain: '胃恶性肿瘤(C16.9) → 消化道出血',
      coder: '张伟', tumorNo: 'Z-2026-0118', createTime: '2026-06-25 10:15'
    },
    'JX-2026-000148': {
      causeCat: '心脑血管疾病', rootCode: 'I61.9', rootName: '脑出血',
      directCause: '脑疝', mediate: ['脑出血'],
      other: ['高血压'], chain: '高血压 → 脑出血(I61.9) → 脑疝',
      coder: '周敏', tumorNo: 'Z-2026-0148', createTime: '2026-06-22 08:50'
    },
    'JX-2026-000156': {
      causeCat: '呼吸系统疾病', rootCode: 'J18.9', rootName: '肺炎',
      directCause: '呼吸衰竭', mediate: ['肺炎'],
      other: ['2型糖尿病'], chain: '肺炎(J18.9) → 呼吸衰竭',
      coder: '李伟', tumorNo: 'Z-2026-0156', createTime: '2026-06-28 13:30'
    },
    'JX-2026-000179': {
      causeCat: '死因不详', rootCode: '', rootName: '死因不详',
      directCause: '心源性猝死', mediate: [],
      other: [], chain: '死亡原因不详',
      coder: '张伟', tumorNo: 'Z-2026-0179', createTime: '2026-06-29 17:10'
    },
    'JX-2026-000201': {
      causeCat: '肿瘤', rootCode: 'C34.9', rootName: '肺恶性肿瘤',
      directCause: '呼吸衰竭', mediate: ['肺恶性肿瘤'],
      other: ['慢性阻塞性肺疾病'], chain: '肺恶性肿瘤(C34.9) → 呼吸衰竭',
      coder: '周敏', tumorNo: 'Z-2026-0201', createTime: '2026-07-01 09:20'
    },
    'JX-2026-000202': {
      causeCat: '肿瘤', rootCode: 'C16.9', rootName: '胃恶性肿瘤',
      directCause: '恶病质', mediate: ['胃恶性肿瘤'],
      other: [], chain: '胃恶性肿瘤(C16.9) → 恶病质',
      coder: '李伟', tumorNo: 'Z-2026-0202', createTime: '2026-07-01 11:05'
    },
    'JX-2026-000203': {
      causeCat: '心脑血管疾病', rootCode: 'I21.9', rootName: '急性心肌梗死',
      directCause: '心力衰竭', mediate: ['急性心肌梗死'],
      other: ['2型糖尿病'], chain: '急性心肌梗死(I21.9) → 心力衰竭',
      coder: '周敏', tumorNo: 'Z-2026-0203', createTime: '2026-07-02 08:40'
    },
    'JX-2026-000204': {
      causeCat: '肿瘤', rootCode: 'C18.9', rootName: '结肠恶性肿瘤',
      directCause: '肠梗阻', mediate: ['结肠恶性肿瘤'],
      other: ['高血压'], chain: '结肠恶性肿瘤(C18.9) → 肠梗阻',
      coder: '张伟', tumorNo: 'Z-2026-0204', createTime: '2026-07-02 14:15'
    },
    'JX-2026-000205': {
      causeCat: '呼吸系统疾病', rootCode: 'J44.9', rootName: '慢性阻塞性肺疾病',
      directCause: '呼吸衰竭', mediate: ['慢性阻塞性肺疾病'],
      other: [], chain: '慢性阻塞性肺疾病(J44.9) → 呼吸衰竭',
      coder: '李伟', tumorNo: 'Z-2026-0205', createTime: '2026-07-03 10:30'
    },
    'JX-2026-000206': {
      causeCat: '肿瘤', rootCode: 'C50.9', rootName: '乳腺恶性肿瘤',
      directCause: '多器官衰竭', mediate: ['乳腺恶性肿瘤'],
      other: ['2型糖尿病'], chain: '乳腺恶性肿瘤(C50.9) → 多器官衰竭',
      coder: '周敏', tumorNo: 'Z-2026-0206', createTime: '2026-07-03 16:50'
    },
    'JX-2026-000207': {
      causeCat: '肿瘤', rootCode: 'C22.0', rootName: '肝细胞癌',
      directCause: '肝衰竭', mediate: ['肝恶性肿瘤'],
      other: [], chain: '肝细胞癌(C22.0) → 肝衰竭',
      coder: '张伟', tumorNo: 'Z-2026-0207', createTime: '2026-07-04 09:10'
    },
    'JX-2026-000208': {
      causeCat: '其他', rootCode: 'N18.5', rootName: '慢性肾衰竭',
      directCause: '尿毒症', mediate: ['慢性肾衰竭'],
      other: ['高血压'], chain: '慢性肾衰竭(N18.5) → 尿毒症',
      coder: '李伟', tumorNo: 'Z-2026-0208', createTime: '2026-07-04 13:25'
    },
    'JX-2026-000209': { causeCat: '肿瘤', rootCode: 'C15.9', rootName: '食管恶性肿瘤', directCause: '吸入性肺炎', mediate: ['食管恶性肿瘤', '纵隔侵犯'], other: ['长期饮酒史'], chain: '食管恶性肿瘤(C15.9) → 纵隔侵犯 → 食管气管瘘 → 吸入性肺炎', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0209', createTime: '2026-07-05 08:55' },
    'JX-2026-000210': { causeCat: '肿瘤', rootCode: 'C25.9', rootName: '胰腺恶性肿瘤', directCause: '肝功能衰竭', mediate: ['胰头癌', '胆道梗阻'], other: ['2型糖尿病'], chain: '胰头癌(C25.9) → 胆道梗阻 → 梗阻性黄疸 → 肝功能衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0210', createTime: '2026-07-05 15:40' },
    'JX-2026-000211': { causeCat: '肿瘤', rootCode: 'C53.9', rootName: '宫颈恶性肿瘤', directCause: '尿毒症', mediate: ['宫颈恶性肿瘤', '输尿管梗阻'], other: [], chain: '宫颈恶性肿瘤(C53.9) → 双侧输尿管梗阻 → 肾后性肾衰竭 → 尿毒症', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0211', createTime: '2026-07-06 10:20' },
    'JX-2026-000212': { causeCat: '肿瘤', rootCode: 'C61', rootName: '前列腺恶性肿瘤', directCause: '病理性骨折', mediate: ['前列腺恶性肿瘤', '多发骨转移'], other: ['高血压', '冠心病'], chain: '前列腺恶性肿瘤(C61) → 多发骨转移(C79.5) → 病理性骨折 → 卧床并发症', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0212', createTime: '2026-07-06 16:10' },
    'JX-2026-000213': { causeCat: '心脑血管疾病', rootCode: 'I63.9', rootName: '脑梗死', directCause: '坠积性肺炎', mediate: ['大面积脑梗死', '意识障碍'], other: ['心房颤动', '高血压'], chain: '心房颤动 → 脑栓塞 → 大面积脑梗死(I63.9) → 长期卧床 → 坠积性肺炎', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0213', createTime: '2026-07-07 09:05' },
    'JX-2026-000214': { causeCat: '肿瘤', rootCode: 'C56', rootName: '卵巢恶性肿瘤', directCause: '肠梗阻', mediate: ['卵巢恶性肿瘤', '腹膜广泛转移'], other: ['恶性腹水'], chain: '卵巢恶性肿瘤(C56) → 腹膜广泛转移 → 恶性腹水 → 肠梗阻', auditStatus: '待修改', coder: '张伟', tumorNo: 'Z-2026-0214', createTime: '2026-07-07 14:30' },
    'JX-2026-000215': { causeCat: '肿瘤', rootCode: 'C71.9', rootName: '脑恶性肿瘤', directCause: '脑疝', mediate: ['胶质母细胞瘤', '颅内压增高'], other: [], chain: '胶质母细胞瘤(C71.9) → 瘤周水肿 → 颅内压增高 → 脑疝', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0215', createTime: '2026-07-08 08:15' },
    'JX-2026-000216': { causeCat: '其他', rootCode: 'K72.9', rootName: '肝衰竭', directCause: '肝性脑病', mediate: ['慢加急性肝衰竭'], other: ['乙型病毒性肝炎', '肝硬化'], chain: '乙型病毒性肝炎 → 肝硬化 → 慢加急性肝衰竭(K72.9) → 肝性脑病', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0216', createTime: '2026-07-08 11:50' },
    'JX-2026-000217': { causeCat: '肿瘤', rootCode: 'C67.9', rootName: '膀胱恶性肿瘤', directCause: '尿毒症', mediate: ['膀胱恶性肿瘤', '双侧肾积水'], other: ['慢性膀胱炎'], chain: '膀胱恶性肿瘤(C67.9) → 双侧输尿管口浸润 → 肾积水 → 尿毒症', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0217', createTime: '2026-07-09 09:40' },
    'JX-2026-000218': { causeCat: '肿瘤', rootCode: 'C81.9', rootName: '淋巴瘤', directCause: '感染性休克', mediate: ['弥漫大B细胞淋巴瘤', '粒细胞缺乏'], other: [], chain: '弥漫大B细胞淋巴瘤(C81.9) → 化疗后粒细胞缺乏 → 肺部感染 → 感染性休克', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0218', createTime: '2026-07-09 15:20' },
    'JX-2026-000219': { causeCat: '呼吸系统疾病', rootCode: 'J96.9', rootName: '呼吸衰竭', directCause: '多器官功能衰竭', mediate: ['急性呼吸窘迫综合征'], other: ['重症胰腺炎'], chain: '重症胰腺炎 → 全身炎症反应 → 急性呼吸窘迫综合征 → 呼吸衰竭(J96.9)', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0219', createTime: '2026-07-10 08:30' },
    'JX-2026-000220': { causeCat: '肿瘤', rootCode: 'C73', rootName: '甲状腺恶性肿瘤', directCause: '窒息', mediate: ['甲状腺未分化癌', '气管侵犯'], other: [], chain: '甲状腺未分化癌(C73) → 气管侵犯 → 气道梗阻 → 窒息', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0220', createTime: '2026-07-10 13:45' },
    'JX-2026-000221': { causeCat: '肿瘤', rootCode: 'C64', rootName: '肾恶性肿瘤', directCause: '呼吸功能衰竭', mediate: ['肾透明细胞癌', '肺转移'], other: ['高血压'], chain: '肾透明细胞癌(C64) → 肺转移(C78.0) → 呼吸功能衰竭', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0221', createTime: '2026-07-11 09:00' },
    'JX-2026-000222': { causeCat: '心脑血管疾病', rootCode: 'I10', rootName: '高血压', directCause: '失血性休克', mediate: ['高血压3级', '主动脉夹层'], other: ['动脉粥样硬化'], chain: '高血压3级(I10) → 主动脉夹层 → 破裂 → 失血性休克', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0222', createTime: '2026-07-11 16:25' },
    'JX-2026-000223': { causeCat: '肿瘤', rootCode: 'C19', rootName: '直肠乙状结肠交界处恶性肿瘤', directCause: '肝功能衰竭', mediate: ['结直肠癌', '肝转移'], other: ['2型糖尿病'], chain: '结直肠癌(C19) → 肝转移(C78.7) → 肝功能衰竭', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0223', createTime: '2026-07-12 10:10' },
    'JX-2026-000224': { causeCat: '其他', rootCode: 'A41.9', rootName: '脓毒症', directCause: '感染性休克', mediate: ['脓毒症', '多器官功能障碍'], other: ['2型糖尿病', '长期卧床'], chain: '长期卧床 → 压疮感染 → 脓毒症(A41.9) → 感染性休克', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0224', createTime: '2026-07-12 15:35' },
    'JX-2026-000225': { causeCat: '肿瘤', rootCode: 'C90.0', rootName: '多发性骨髓瘤', directCause: '肾衰竭', mediate: ['多发性骨髓瘤', '轻链肾病'], other: ['肾性贫血'], chain: '多发性骨髓瘤(C90.0) → 轻链沉积 → 肾小管损伤 → 肾衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0225', createTime: '2026-07-13 08:50' },
    'JX-2026-000226': { causeCat: '肿瘤', rootCode: 'C92.0', rootName: '急性髓系白血病', directCause: '颅内出血', mediate: ['急性髓系白血病', '血小板重度减少'], other: [], chain: '急性髓系白血病(C92.0) → 血小板重度减少 → 颅内出血', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0226', createTime: '2026-07-13 14:00' },
    'JX-2026-000227': { causeCat: '呼吸系统疾病', rootCode: 'J18.9', rootName: '肺炎', directCause: '感染性休克', mediate: ['重症社区获得性肺炎'], other: ['阿尔茨海默病'], chain: '阿尔茨海默病 → 吞咽功能障碍 → 误吸 → 重症肺炎(J18.9) → 感染性休克', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0227', createTime: '2026-07-14 09:30' },
    'JX-2026-000228': { causeCat: '肿瘤', rootCode: 'C54.1', rootName: '子宫内膜恶性肿瘤', directCause: '呼吸衰竭', mediate: ['子宫内膜癌', '肺转移'], other: ['肥胖', '2型糖尿病'], chain: '子宫内膜癌(C54.1) → 肺转移(C78.0) → 呼吸衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0228', createTime: '2026-07-14 16:15' },
    'JX-2026-000229': { causeCat: '其他', rootCode: 'R64', rootName: '恶病质', directCause: '多器官功能衰竭', mediate: ['重度营养不良'], other: ['食管狭窄'], chain: '食管狭窄 → 长期摄食不足 → 重度营养不良 → 恶病质(R64)', auditStatus: '待修改', coder: '张伟', tumorNo: 'Z-2026-0229', createTime: '2026-07-15 10:45' },
    'JX-2026-000230': { causeCat: '肿瘤', rootCode: 'C34.0', rootName: '主支气管恶性肿瘤', directCause: '失血性休克', mediate: ['中央型肺癌', '支气管动脉侵蚀'], other: ['吸烟史30年'], chain: '中央型肺癌(C34.0) → 支气管动脉侵蚀 → 大咯血 → 失血性休克', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0230', createTime: '2026-07-15 15:20' },
    'JX-2026-000231': { causeCat: '肿瘤', rootCode: 'C18.9', rootName: '结肠恶性肿瘤', directCause: '肠穿孔', mediate: ['结肠恶性肿瘤', '完全性肠梗阻'], other: ['高血压'], chain: '结肠恶性肿瘤(C18.9) → 完全性肠梗阻 → 肠穿孔 → 弥漫性腹膜炎', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-0231', createTime: '2026-07-16 09:15' },
    'JX-2026-000232': { causeCat: '心脑血管疾病', rootCode: 'I50.9', rootName: '心力衰竭', directCause: '心源性休克', mediate: ['扩张型心肌病', '慢性心力衰竭'], other: ['心房颤动'], chain: '扩张型心肌病 → 慢性心力衰竭(I50.9) → 急性加重 → 心源性休克', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0232', createTime: '2026-07-16 14:40' },
    'JX-2026-000233': { causeCat: '肿瘤', rootCode: 'C77.0', rootName: '淋巴结继发恶性肿瘤', directCause: '上腔静脉综合征', mediate: ['肺癌', '纵隔淋巴结转移'], other: [], chain: '肺癌 → 纵隔淋巴结转移(C77.0) → 上腔静脉压迫 → 上腔静脉综合征', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0233', createTime: '2026-07-17 08:20' },
    'JX-2026-000234': { causeCat: '其他', rootCode: 'E11.9', rootName: '2型糖尿病', directCause: '糖尿病酮症酸中毒', mediate: ['2型糖尿病', '血糖控制不良'], other: ['高血压', '高脂血症'], chain: '2型糖尿病(E11.9) → 血糖控制不良 → 糖尿病酮症酸中毒 → 昏迷', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0234', createTime: '2026-07-17 13:55' },
    'JX-2026-000235': { causeCat: '肿瘤', rootCode: 'C78.7', rootName: '肝继发恶性肿瘤', directCause: '肝功能衰竭', mediate: ['结直肠癌', '肝多发转移'], other: ['乙型病毒性肝炎'], chain: '结直肠癌 → 肝多发转移(C78.7) → 肝功能衰竭 → 肝性脑病', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-0235', createTime: '2026-07-18 10:05' },
    'JX-2026-000236': { causeCat: '呼吸系统疾病', rootCode: 'J44.9', rootName: '慢性阻塞性肺疾病', directCause: '肺源性心脏病', mediate: ['慢性阻塞性肺疾病', '肺动脉高压'], other: ['吸烟史40年'], chain: '慢性阻塞性肺疾病(J44.9) → 肺动脉高压 → 肺源性心脏病 → 右心衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0236', createTime: '2026-07-18 15:30' },
    'JX-2026-000237': { causeCat: '肿瘤', rootCode: 'C16.9', rootName: '胃恶性肿瘤', directCause: '腹膜转移', mediate: ['胃恶性肿瘤', '腹膜种植'], other: [], chain: '胃恶性肿瘤(C16.9) → 腹膜种植转移 → 恶性腹水 → 腹腔感染', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-0237', createTime: '2026-07-19 09:45' },
    'JX-2026-000238': { causeCat: '心脑血管疾病', rootCode: 'I61.9', rootName: '脑出血', directCause: '呼吸衰竭', mediate: ['基底节区脑出血', '昏迷'], other: ['高血压3级'], chain: '高血压3级 → 基底节区脑出血(I61.9) → 昏迷 → 中枢性呼吸衰竭', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-0238', createTime: '2026-07-19 14:20' },
    'JX-2026-000239': { causeCat: '肿瘤', rootCode: 'C50.9', rootName: '乳腺恶性肿瘤', directCause: '骨转移', mediate: ['乳腺恶性肿瘤', '多发骨转移'], other: ['2型糖尿病'], chain: '乳腺恶性肿瘤(C50.9) → 多发骨转移(C79.5) → 高钙血症 → 肾功能衰竭', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-0239', createTime: '2026-07-20 08:35' },
    'JX-2026-000240': { causeCat: '其他', rootCode: 'N18.5', rootName: '慢性肾衰竭', directCause: '心力衰竭', mediate: ['慢性肾衰竭', '水钠潴留'], other: ['高血压', '肾性贫血'], chain: '慢性肾衰竭(N18.5) → 水钠潴留 → 容量负荷过重 → 心力衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-0240', createTime: '2026-07-20 13:10' },
    'JX-2026-000241': { causeCat: '肿瘤', rootCode: 'C34.9', rootName: '肺恶性肿瘤', directCause: '呼吸衰竭', mediate: ['肺恶性肿瘤', '胸膜转移'], other: ['慢性阻塞性肺疾病'], chain: '肺恶性肿瘤(C34.9) → 胸膜转移 → 恶性胸腔积液 → 呼吸衰竭', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-241', createTime: '2026-07-17 09:45' },
    'JX-2026-000242': { causeCat: '肿瘤', rootCode: 'C16.9', rootName: '胃恶性肿瘤', directCause: '上消化道出血', mediate: ['胃恶性肿瘤', '肿瘤溃破'], other: ['幽门螺杆菌感染史'], chain: '胃恶性肿瘤(C16.9) → 肿瘤溃破 → 急性上消化道出血 → 失血性休克', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-242', createTime: '2026-07-18 10:20' },
    'JX-2026-000243': { causeCat: '肿瘤', rootCode: 'C50.9', rootName: '乳腺恶性肿瘤', directCause: '多器官功能衰竭', mediate: ['乳腺恶性肿瘤', '肺转移', '骨转移'], other: ['2型糖尿病'], chain: '乳腺恶性肿瘤(C50.9) → 肺转移(C78.0)、骨转移(C79.5) → 多器官功能衰竭', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-243', createTime: '2026-07-19 11:15' },
    'JX-2026-000244': { causeCat: '心脑血管疾病', rootCode: 'I61.9', rootName: '脑出血', directCause: '脑疝', mediate: ['右侧基底节区脑出血', '颅内压增高'], other: ['高血压3级'], chain: '高血压3级 → 右侧基底节区脑出血(I61.9) → 颅内压增高 → 脑疝', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-244', createTime: '2026-07-20 13:40' },
    'JX-2026-000245': { causeCat: '肿瘤', rootCode: 'C22.0', rootName: '肝细胞癌', directCause: '肝性脑病', mediate: ['肝细胞癌', '肝功能失代偿'], other: ['乙型病毒性肝炎', '酒精性肝病史'], chain: '乙型病毒性肝炎 → 肝硬化 → 肝细胞癌(C22.0) → 肝功能失代偿 → 肝性脑病', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-245', createTime: '2026-07-21 14:25' },
    'JX-2026-000246': { causeCat: '呼吸系统疾病', rootCode: 'J18.9', rootName: '肺炎', directCause: '呼吸衰竭', mediate: ['重症肺炎', '急性呼吸窘迫'], other: ['阿尔茨海默病'], chain: '阿尔茨海默病 → 吞咽障碍 → 误吸 → 重症肺炎(J18.9) → 急性呼吸窘迫 → 呼吸衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-246', createTime: '2026-07-22 15:50' },
    'JX-2026-000247': { causeCat: '肿瘤', rootCode: 'C25.9', rootName: '胰腺恶性肿瘤', directCause: '恶病质', mediate: ['胰体尾癌', '腹腔神经丛侵犯'], other: ['2型糖尿病'], chain: '胰体尾癌(C25.9) → 腹腔神经丛侵犯 → 顽固性疼痛 → 进食障碍 → 恶病质', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-247', createTime: '2026-07-23 16:35' },
    'JX-2026-000248': { causeCat: '肿瘤', rootCode: 'C18.9', rootName: '结肠恶性肿瘤', directCause: '肠梗阻', mediate: ['乙状结肠癌', '肠腔狭窄'], other: ['高血压'], chain: '乙状结肠癌(C18.9) → 肠腔狭窄 → 完全性肠梗阻 → 肠壁缺血坏死', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-248', createTime: '2026-07-24 08:30' },
    'JX-2026-000249': { causeCat: '其他', rootCode: 'N18.5', rootName: '慢性肾衰竭', directCause: '尿毒症性脑病', mediate: ['慢性肾小球肾炎', '慢性肾衰竭5期'], other: ['肾性贫血', '继发性甲状旁腺功能亢进'], chain: '慢性肾小球肾炎 → 慢性肾衰竭5期(N18.5) → 尿毒症性脑病 → 昏迷', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-249', createTime: '2026-07-25 09:45' },
    'JX-2026-000250': { causeCat: '肿瘤', rootCode: 'C15.9', rootName: '食管恶性肿瘤', directCause: '食管气管瘘', mediate: ['食管中段癌', '纵隔侵犯'], other: ['长期饮酒史', '吸烟史'], chain: '食管中段癌(C15.9) → 纵隔侵犯 → 食管气管瘘 → 反复吸入性肺炎', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-250', createTime: '2026-07-26 10:20' },
    'JX-2026-000251': { causeCat: '肿瘤', rootCode: 'C53.9', rootName: '宫颈恶性肿瘤', directCause: '尿毒症', mediate: ['宫颈鳞癌', '双侧输尿管浸润'], other: [], chain: '宫颈鳞癌(C53.9) → 双侧输尿管浸润 → 肾后性肾衰竭 → 尿毒症', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-251', createTime: '2026-07-27 11:15' },
    'JX-2026-000252': { causeCat: '心脑血管疾病', rootCode: 'I21.9', rootName: '急性心肌梗死', directCause: '心室颤动', mediate: ['急性下壁心肌梗死', '心律失常'], other: ['2型糖尿病', '高脂血症'], chain: '冠状动脉粥样硬化 → 急性下壁心肌梗死(I21.9) → 室性心律失常 → 心室颤动', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-252', createTime: '2026-07-10 13:40' },
    'JX-2026-000253': { causeCat: '肿瘤', rootCode: 'C61', rootName: '前列腺恶性肿瘤', directCause: '尿毒症', mediate: ['前列腺腺癌', '双侧输尿管口梗阻'], other: ['高血压', '冠心病'], chain: '前列腺腺癌(C61) → 双侧输尿管口梗阻 → 双侧肾积水 → 尿毒症', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-253', createTime: '2026-07-11 14:25' },
    'JX-2026-000254': { causeCat: '肿瘤', rootCode: 'C71.9', rootName: '脑恶性肿瘤', directCause: '脑疝', mediate: ['胶质母细胞瘤', '瘤内出血'], other: [], chain: '胶质母细胞瘤(C71.9) → 瘤内出血 → 颅内压急剧升高 → 小脑幕切迹疝', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-254', createTime: '2026-07-12 15:50' },
    'JX-2026-000255': { causeCat: '呼吸系统疾病', rootCode: 'J44.9', rootName: '慢性阻塞性肺疾病', directCause: 'II型呼吸衰竭', mediate: ['慢性阻塞性肺疾病急性加重', '二氧化碳潴留'], other: ['肺源性心脏病', '吸烟史50年'], chain: '吸烟 → 慢性阻塞性肺疾病(J44.9) → 急性加重 → 二氧化碳潴留 → II型呼吸衰竭', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-255', createTime: '2026-07-13 16:35' },
    'JX-2026-000256': { causeCat: '肿瘤', rootCode: 'C56', rootName: '卵巢恶性肿瘤', directCause: '肠梗阻', mediate: ['卵巢高级别浆液性癌', '腹膜广泛转移'], other: ['恶性腹水'], chain: '卵巢高级别浆液性癌(C56) → 腹膜广泛转移 → 恶性腹水 → 粘连性肠梗阻', auditStatus: '待修改', coder: '刘芳', tumorNo: 'Z-2026-256', createTime: '2026-07-14 08:30' },
    'JX-2026-000257': { causeCat: '肿瘤', rootCode: 'C67.9', rootName: '膀胱恶性肿瘤', directCause: '尿毒症', mediate: ['膀胱尿路上皮癌', '双侧输尿管口浸润'], other: ['慢性膀胱炎'], chain: '膀胱尿路上皮癌(C67.9) → 双侧输尿管口浸润 → 梗阻性肾病 → 尿毒症', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-257', createTime: '2026-07-15 09:45' },
    'JX-2026-000258': { causeCat: '其他', rootCode: 'K72.9', rootName: '肝衰竭', directCause: '肝性脑病', mediate: ['慢加急性肝衰竭', '凝血功能障碍'], other: ['乙型病毒性肝炎'], chain: '乙型病毒性肝炎 → 慢加急性肝衰竭(K72.9) → 凝血功能障碍 → 肝性脑病 → 脑水肿', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-258', createTime: '2026-07-16 10:20' },
    'JX-2026-000259': { causeCat: '肿瘤', rootCode: 'C81.9', rootName: '淋巴瘤', directCause: '感染性休克', mediate: ['弥漫大B细胞淋巴瘤', '化疗后骨髓抑制'], other: [], chain: '弥漫大B细胞淋巴瘤(C81.9) → 化疗后Ⅳ度骨髓抑制 → 中性粒细胞缺乏伴发热 → 感染性休克', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-259', createTime: '2026-07-17 11:15' },
    'JX-2026-000260': { causeCat: '肿瘤', rootCode: 'C73', rootName: '甲状腺恶性肿瘤', directCause: '窒息', mediate: ['甲状腺未分化癌', '气管腔内侵犯'], other: [], chain: '甲状腺未分化癌(C73) → 气管腔内侵犯 → 气道完全梗阻 → 窒息', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-260', createTime: '2026-07-18 13:40' },
    'JX-2026-000261': { causeCat: '心脑血管疾病', rootCode: 'I63.9', rootName: '脑梗死', directCause: '脑水肿', mediate: ['左侧大脑中动脉供血区梗死', '大面积脑水肿'], other: ['心房颤动'], chain: '心房颤动 → 左心耳血栓脱落 → 左侧大脑中动脉栓塞 → 大面积脑梗死(I63.9) → 脑水肿 → 脑疝', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-261', createTime: '2026-07-19 14:25' },
    'JX-2026-000262': { causeCat: '肿瘤', rootCode: 'C64', rootName: '肾恶性肿瘤', directCause: '肺转移', mediate: ['肾透明细胞癌', '双肺多发转移'], other: ['高血压'], chain: '肾透明细胞癌(C64) → 双肺多发转移(C78.0) → 呼吸功能衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-262', createTime: '2026-07-20 15:50' },
    'JX-2026-000263': { causeCat: '肿瘤', rootCode: 'C90.0', rootName: '多发性骨髓瘤', directCause: '急性肾损伤', mediate: ['IgG型多发性骨髓瘤', '轻链管型肾病'], other: ['贫血', '高钙血症'], chain: 'IgG型多发性骨髓瘤(C90.0) → 轻链管型肾病 → 急性肾损伤 → 尿毒症', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-263', createTime: '2026-07-21 16:35' },
    'JX-2026-000264': { causeCat: '其他', rootCode: 'A41.9', rootName: '脓毒症', directCause: '多器官功能障碍综合征', mediate: ['脓毒症休克', '急性肾损伤', '急性呼吸窘迫'], other: ['2型糖尿病', '长期卧床'], chain: '骶尾部压疮感染 → 脓毒症(A41.9) → 脓毒症休克 → 多器官功能障碍综合征', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-264', createTime: '2026-07-22 08:30' },
    'JX-2026-000265': { causeCat: '肿瘤', rootCode: 'C92.0', rootName: '急性髓系白血病', directCause: '颅内出血', mediate: ['急性髓系白血病M2', '重度血小板减少'], other: [], chain: '急性髓系白血病M2(C92.0) → 化疗后血小板<10×10⁹/L → 自发性颅内出血 → 脑疝', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-265', createTime: '2026-07-23 09:45' },
    'JX-2026-000266': { causeCat: '肿瘤', rootCode: 'C19', rootName: '直肠乙状结肠交界处恶性肿瘤', directCause: '肝功能衰竭', mediate: ['直肠乙状结肠交界处腺癌', '肝多发转移'], other: ['2型糖尿病'], chain: '直肠乙状结肠交界处腺癌(C19) → 肝多发转移(C78.7) → 肝功能衰竭 → 肝性脑病', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-266', createTime: '2026-07-24 10:20' },
    'JX-2026-000267': { causeCat: '心脑血管疾病', rootCode: 'I10', rootName: '高血压', directCause: '脑出血', mediate: ['高血压3级极高危', '左侧丘脑出血'], other: ['慢性肾脏病3期'], chain: '高血压3级(I10) → 左侧丘脑出血 → 破入脑室 → 中枢性衰竭', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-267', createTime: '2026-07-25 11:15' },
    'JX-2026-000268': { causeCat: '肿瘤', rootCode: 'C34.0', rootName: '主支气管恶性肿瘤', directCause: '大咯血', mediate: ['右主支气管鳞癌', '支气管动脉侵蚀'], other: ['吸烟史40年'], chain: '右主支气管鳞癌(C34.0) → 支气管动脉侵蚀 → 大咯血 → 失血性休克 → 窒息', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-268', createTime: '2026-07-26 13:40' },
    'JX-2026-000269': { causeCat: '肿瘤', rootCode: 'C54.1', rootName: '子宫内膜恶性肿瘤', directCause: '肺转移', mediate: ['子宫内膜样腺癌', '双肺转移'], other: ['肥胖', '2型糖尿病'], chain: '子宫内膜样腺癌(C54.1) → 双肺转移(C78.0) → 呼吸衰竭', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-269', createTime: '2026-07-27 14:25' },
    'JX-2026-000270': { causeCat: '其他', rootCode: 'R64', rootName: '恶病质', directCause: '多器官功能衰竭', mediate: ['重度营养不良', '全身衰竭'], other: ['食管狭窄', '脑血管病后遗症'], chain: '脑血管病后遗症 → 吞咽障碍 → 食管狭窄 → 长期摄食不足 → 恶病质(R64)', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-270', createTime: '2026-07-10 15:50' },
    'JX-2026-000271': { causeCat: '肿瘤', rootCode: 'C78.7', rootName: '肝继发恶性肿瘤', directCause: '肝功能衰竭', mediate: ['结肠癌肝转移', '肝转移灶破裂'], other: ['高血压'], chain: '结肠癌 → 肝多发转移(C78.7) → 转移灶自发性破裂 → 腹腔内出血 → 肝功能衰竭', auditStatus: '待修改', coder: '张伟', tumorNo: 'Z-2026-271', createTime: '2026-07-11 16:35' },
    'JX-2026-000272': { causeCat: '呼吸系统疾病', rootCode: 'J96.9', rootName: '呼吸衰竭', directCause: '多器官功能衰竭', mediate: ['急性呼吸窘迫综合征', '机械通气依赖'], other: ['重症急性胰腺炎'], chain: '重症急性胰腺炎 → 全身炎症反应综合征 → 急性呼吸窘迫综合征 → 呼吸衰竭(J96.9) → 多器官功能衰竭', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-272', createTime: '2026-07-12 08:30' },
    'JX-2026-000273': { causeCat: '肿瘤', rootCode: 'C83.3', rootName: '弥漫大B细胞淋巴瘤', directCause: '肿瘤溶解综合征', mediate: ['弥漫大B细胞淋巴瘤Ⅳ期', '化疗后肿瘤溶解'], other: ['慢性肾脏病'], chain: '弥漫大B细胞淋巴瘤Ⅳ期(C83.3) → 化疗后肿瘤溶解综合征 → 高钾血症 → 心搏骤停', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-273', createTime: '2026-07-13 09:45' },
    'JX-2026-000274': { causeCat: '肿瘤', rootCode: 'C16.0', rootName: '贲门恶性肿瘤', directCause: '食管气管瘘', mediate: ['贲门腺癌', '纵隔淋巴结转移'], other: ['吸烟史'], chain: '贲门腺癌(C16.0) → 纵隔淋巴结转移 → 食管气管瘘 → 吸入性肺炎 → 呼吸衰竭', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-274', createTime: '2026-07-14 10:20' },
    'JX-2026-000275': { causeCat: '心脑血管疾病', rootCode: 'I50.9', rootName: '心力衰竭', directCause: '心源性休克', mediate: ['扩张型心肌病', '慢性心力衰竭急性失代偿'], other: ['心房颤动', '高血压'], chain: '扩张型心肌病 → 慢性心力衰竭急性失代偿(I50.9) → 心源性休克 → 多器官低灌注', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-275', createTime: '2026-07-15 11:15' },
    'JX-2026-000276': { causeCat: '肿瘤', rootCode: 'C22.1', rootName: '肝内胆管癌', directCause: '胆道感染', mediate: ['肝内胆管细胞癌', '胆道梗阻'], other: ['肝内胆管结石病史'], chain: '肝内胆管结石 → 反复胆道感染 → 肝内胆管细胞癌(C22.1) → 胆道梗阻 → 化脓性胆管炎', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-276', createTime: '2026-07-16 13:40' },
    'JX-2026-000277': { causeCat: '肿瘤', rootCode: 'C77.0', rootName: '淋巴结继发恶性肿瘤', directCause: '上腔静脉综合征', mediate: ['右肺癌', '纵隔淋巴结广泛转移'], other: ['吸烟史30年'], chain: '右肺癌 → 纵隔淋巴结广泛转移(C77.0) → 上腔静脉受压 → 上腔静脉综合征 → 颅内高压', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-277', createTime: '2026-07-17 14:25' },
    'JX-2026-000278': { causeCat: '其他', rootCode: 'E11.9', rootName: '2型糖尿病', directCause: '糖尿病酮症酸中毒', mediate: ['2型糖尿病', '血糖长期控制不佳'], other: ['高血压', '高脂血症', '糖尿病肾病'], chain: '2型糖尿病(E11.9) → 血糖长期控制不佳 → 糖尿病酮症酸中毒 → 高渗性昏迷', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-278', createTime: '2026-07-18 15:50' },
    'JX-2026-000279': { causeCat: '肿瘤', rootCode: 'C18.7', rootName: '乙状结肠恶性肿瘤', directCause: '肠穿孔', mediate: ['乙状结肠腺癌', '肿瘤性肠穿孔'], other: ['高血压', '冠心病'], chain: '乙状结肠腺癌(C18.7) → 肿瘤性肠穿孔 → 弥漫性粪性腹膜炎 → 感染性休克', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-279', createTime: '2026-07-19 16:35' },
    'JX-2026-000280': { causeCat: '呼吸系统疾病', rootCode: 'J44.0', rootName: '慢性阻塞性肺疾病伴急性下呼吸道感染', directCause: '呼吸衰竭', mediate: ['慢性阻塞性肺疾病急性加重', '铜绿假单胞菌肺炎'], other: ['肺源性心脏病', '吸烟史45年'], chain: '慢性阻塞性肺疾病(J44.0) → 急性加重伴铜绿假单胞菌肺炎 → II型呼吸衰竭 → 肺性脑病', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-280', createTime: '2026-07-20 08:30' },
    'JX-2026-000281': { causeCat: '肿瘤', rootCode: 'C61', rootName: '前列腺恶性肿瘤', directCause: '骨转移', mediate: ['前列腺腺癌', '多发成骨性骨转移'], other: ['高血压'], chain: '前列腺腺癌(C61) → 多发成骨性骨转移(C79.5) → 脊髓压迫 → 截瘫 → 坠积性肺炎', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-281', createTime: '2026-07-21 09:45' },
    'JX-2026-000282': { causeCat: '肿瘤', rootCode: 'C50.9', rootName: '乳腺恶性肿瘤', directCause: '脑转移', mediate: ['乳腺浸润性导管癌', '脑多发转移'], other: ['2型糖尿病'], chain: '乳腺浸润性导管癌(C50.9) → 脑多发转移(C79.3) → 颅内压增高 → 脑疝', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-282', createTime: '2026-07-22 10:20' },
    'JX-2026-000283': { causeCat: '心脑血管疾病', rootCode: 'I60.9', rootName: '蛛网膜下腔出血', directCause: '脑血管痉挛', mediate: ['前交通动脉瘤破裂', '迟发性脑血管痉挛'], other: ['高血压'], chain: '前交通动脉瘤破裂 → 蛛网膜下腔出血(I60.9) → 迟发性脑血管痉挛 → 脑梗死', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-283', createTime: '2026-07-23 11:15' },
    'JX-2026-000284': { causeCat: '其他', rootCode: 'N17.9', rootName: '急性肾衰竭', directCause: '高钾血症', mediate: ['急性肾小管坏死', '无尿期'], other: ['脓毒症', '多器官功能障碍'], chain: '脓毒症 → 急性肾小管坏死 → 急性肾衰竭(N17.9) → 无尿期 → 高钾血症 → 心搏骤停', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-284', createTime: '2026-07-24 13:40' },
    'JX-2026-000285': { causeCat: '肿瘤', rootCode: 'C34.9', rootName: '肺恶性肿瘤', directCause: '肺栓塞', mediate: ['肺腺癌', '高凝状态'], other: ['深静脉血栓形成', '长期卧床'], chain: '肺腺癌(C34.9) → 高凝状态 → 下肢深静脉血栓 → 肺动脉栓塞 → 猝死', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-285', createTime: '2026-07-25 14:25' },
    'JX-2026-000286': { causeCat: '肿瘤', rootCode: 'C13.9', rootName: '下咽恶性肿瘤', directCause: '气道梗阻', mediate: ['下咽鳞癌', '喉部侵犯'], other: ['长期饮酒史', '吸烟史'], chain: '下咽鳞癌(C13.9) → 喉部侵犯 → 上气道梗阻 → 窒息', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-286', createTime: '2026-07-26 15:50' },
    'JX-2026-000287': { causeCat: '肿瘤', rootCode: 'C91.0', rootName: '急性淋巴细胞白血病', directCause: '中枢神经系统浸润', mediate: ['急性B淋巴细胞白血病', '中枢神经系统浸润'], other: [], chain: '急性B淋巴细胞白血病(C91.0) → 中枢神经系统浸润 → 颅内压增高 → 脑疝', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-287', createTime: '2026-07-27 16:35' },
    'JX-2026-000288': { causeCat: '心脑血管疾病', rootCode: 'I64', rootName: '脑卒中', directCause: '肺部感染', mediate: ['脑出血后遗症', '长期卧床'], other: ['高血压', '2型糖尿病'], chain: '脑出血后遗症(I64) → 长期卧床 → 坠积性肺炎 → 呼吸衰竭', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-288', createTime: '2026-07-10 08:30' },
    'JX-2026-000289': { causeCat: '肿瘤', rootCode: 'C25.0', rootName: '胰头恶性肿瘤', directCause: '胆道梗阻', mediate: ['胰头腺癌', '胆总管下端侵犯'], other: ['2型糖尿病'], chain: '胰头腺癌(C25.0) → 胆总管下端侵犯 → 梗阻性黄疸 → 化脓性胆管炎 → 感染性休克', auditStatus: '已归档', coder: '周敏', tumorNo: 'Z-2026-289', createTime: '2026-07-11 09:45' },
    'JX-2026-000290': { causeCat: '其他', rootCode: 'K74.6', rootName: '肝硬化和纤维化', directCause: '食管胃底静脉破裂出血', mediate: ['乙肝肝硬化失代偿期', '门静脉高压'], other: ['乙型病毒性肝炎', '脾功能亢进'], chain: '乙型病毒性肝炎 → 肝硬化失代偿期(K74.6) → 门静脉高压 → 食管胃底静脉破裂出血 → 失血性休克', auditStatus: '已归档', coder: '李伟', tumorNo: 'Z-2026-290', createTime: '2026-07-12 10:20' },
    'JX-2026-000291': { causeCat: '肿瘤', rootCode: 'C79.3', rootName: '脑继发恶性肿瘤', directCause: '脑疝', mediate: ['肺癌脑转移', '多发转移灶伴水肿'], other: ['吸烟史'], chain: '肺癌 → 脑多发转移(C79.3) → 瘤周水肿 → 颅内压增高 → 脑疝', auditStatus: '已归档', coder: '张伟', tumorNo: 'Z-2026-291', createTime: '2026-07-13 11:15' },
    'JX-2026-000292': { causeCat: '呼吸系统疾病', rootCode: 'J18.9', rootName: '肺炎', directCause: '脓毒性休克', mediate: ['医院获得性肺炎', '多重耐药菌感染'], other: ['慢性肾脏病4期', '2型糖尿病'], chain: '慢性肾脏病4期 → 免疫功能低下 → 医院获得性肺炎(J18.9) → 脓毒性休克 → 多器官功能衰竭', auditStatus: '已归档', coder: '刘芳', tumorNo: 'Z-2026-292', createTime: '2026-07-14 13:40' }
  };

  /* 兜底分配：未在表中出现的死亡行，按 ID 哈希稳定生成一套演示编码 */
  function fallbackDemoFor(r) {
    var cats = ['肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他'];
    var pick = {
      '肿瘤': { code: 'C34.9', name: '肺恶性肿瘤', direct: '呼吸衰竭' },
      '心脑血管疾病': { code: 'I21.9', name: '急性心肌梗死', direct: '心力衰竭' },
      '呼吸系统疾病': { code: 'J18.9', name: '肺炎', direct: '呼吸衰竭' },
      '其他': { code: 'N18.5', name: '慢性肾衰竭', direct: '尿毒症' }
    };
    var coders = ['编码员·周敏', '编码员·李伟', '编码员·张伟'];
    var h = 0;
    String(r.id || '').split('').forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) % 99991; });
    var cat = cats[h % cats.length];
    var d = pick[cat];
    return {
      causeCat: cat, rootCode: d.code, rootName: d.name,
      directCause: d.direct, mediate: [d.name], other: [],
      chain: d.name + '(' + d.code + ') → ' + d.direct,
      coder: coders[h % coders.length],
      tumorNo: 'Z-2026-' + String(r.id || '').replace(/\D/g, '').slice(-4),
      createTime: (r.deathDate && r.deathDate !== '-' ? r.deathDate : '2026-06-20') + ' 10:00'
    };
  }

  /* 把演示编码字段写入死亡行 + 登记到 deathCauseCodeStore（供弹窗读多条中介/其他） */
  /* ===== 追加 50 条演示死亡记录（真实进入死亡信息列表）===== */
  function appendDemoDeathRows(list) {
    if (window.__demoDeathAppended) return;
    window.__demoDeathAppended = true;

    var REGIONS = ['南昌市东湖区', '南昌市西湖区', '南昌市青云谱区', '南昌市青山湖区',
      '九江市浔阳区', '赣州市章贡区', '上饶市信州区', '宜春市袁州区',
      '抚州市临川区', '吉安市吉州区', '景德镇市珠山区', '萍乡市安源区'];
    var HOSPITALS = ['江西省肿瘤医院', '南昌大学第一附属医院', '南昌大学第二附属医院',
      '九江市第一人民医院', '赣南医学院第一附属医院', '上饶市人民医院',
      '宜春市人民医院', '抚州市第一人民医院'];
    var SITES = [['肺', 'C34.9'], ['胃', 'C16.9'], ['肝', 'C22.0'], ['乳腺', 'C50.9'],
      ['结直肠', 'C18.9'], ['食管', 'C15.9'], ['宫颈', 'C53.9'], ['前列腺', 'C61'],
      ['胰腺', 'C25.9'], ['卵巢', 'C56'], ['膀胱', 'C67.9'], ['脑', 'C71.9']];
    var SURNAME = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾萧田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤';
    var GIVEN = ['建国', '秀英', '伟', '芳', '娜', '敏', '静', '丽', '强', '磊', '军', '洋',
      '勇', '艳', '杰', '娟', '涛', '明', '超', '秀兰', '桂英', '玉兰', '国强', '志强',
      '海燕', '晓东', '文博', '雅琴', '建华', '淑珍'];

    // 50 条：仅两种状态 —— 已归档 40 / 待修改 10
    var STATUS_PLAN = [];
    for (var i = 0; i < 40; i++) STATUS_PLAN.push('已归档');
    for (i = 0; i < 10; i++) STATUS_PLAN.push('待修改');

    var CODERS = ['周敏', '李伟', '张伟', '刘芳', '陈静'];

    for (var n = 0; n < 50; n++) {
      var seq = 301 + n;
      var id = 'JX-2026-000' + seq;
      if (list.some(function (x) { return x.id === id; })) continue;

      var site = SITES[n % SITES.length];
      var region = REGIONS[n % REGIONS.length];
      var status = STATUS_PLAN[n];
      var coder = CODERS[n % CODERS.length];

      // 稳定伪随机
      var h = 0;
      String(id).split('').forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) % 99991; });
      var surname = SURNAME.charAt(n % SURNAME.length);
      var given = GIVEN[Math.floor(n / 3) % GIVEN.length];
      var sex = ((n + h) % 2) ? '女' : '男';
      var birthYear = 1945 + ((h * 7 + n * 13) % 45);
      var birthMonth = ((h + n * 5) % 12) + 1;
      var birthDay = ((h * 3 + n * 11) % 28) + 1;
      function p2(x) { return (x < 10 ? '0' : '') + x; }
      var birth = birthYear + '-' + p2(birthMonth) + '-' + p2(birthDay);
      var diagYear = 2024 + (h % 3);
      var diagDate = diagYear + '-' + p2((h % 12) + 1) + '-' + p2((h % 27) + 1);
      var deathMonth = (h % 7) + 1;
      var deathDate = '2026-' + p2(deathMonth) + '-' + p2((h % 27) + 1);
      var lastContact = deathDate;
      var reportDate = diagDate;

      list.push({
        id: id,
        reportCardId: id,
        name: surname + given,
        sex: sex,
        birth: birth,
        idNo: '3601' + p2((h % 90) + 10) + birthYear + p2(birthMonth) + p2(birthDay) + String(1000 + n).slice(-4),
        phone: '1' + (3 + (h % 6)) + String(100000000 + (h * 7919) % 900000000).slice(0, 9),
        contactName: surname + given + '家属',
        contactPhone: '1' + (3 + (h % 6)) + String(200000000 + (h * 6151) % 800000000).slice(0, 9),
        diagDate: diagDate,
        site: site[0],
        icd10: site[1],
        region: region,
        lastContact: lastContact,
        status: '死亡',
        deathDate: deathDate,
        cause: '-',
        causeIcd: '-',
        place: ['医院', '家中', '医院', '疗养院'][h % 4],
        doctor: ['王医生', '李医生', '刘医生', '陈医生', '周医生'][h % 5],
        unit: region + '疾控中心',
        reportDate: reportDate,
        cardType: h % 5 === 0 ? '补报卡' : '原始卡',
        checkStatus: h % 7 === 0 ? '校验错误' : (h % 3 === 0 ? '未校验' : '校验通过'),
        source: ['死因比对', '电话随访', '门诊随访', '被动比对'][h % 4],
        event: h % 4 === 0 ? '转移' : '无',
        reporter: surname + '上报员',
        // 死因编码相关（由 seedDeathCodeDemo 补全，这里先占位确保字段存在）
        coder: coder,
        tumorNo: 'Z-2026-' + String(seq).padStart(4, '0'),
        createTime: deathDate + ' ' + p2((h % 9) + 8) + ':' + p2((h % 6) * 10),
        directCause: '',
        directCauseIcd: ''
      });
    }
    return list;
  }

  /* 操作留痕（PRD F9）：审核状态已移除，只生成一条「保存」记录 */
  function buildDemoLog(r, d) {
    var t = d.createTime || '2026-06-20 10:00';
    var coder = r.coder || '编码员';
    return [{ time: t, operator: coder, action: '保存', before: '', after: '已保存' }];
  }

  function seedDeathCodeDemo(list) {
    var store = window.deathCauseCodeStore = window.deathCauseCodeStore || {};
    (list || []).forEach(function (r) {
      if (r.status !== '死亡') return;
      var d = DEATH_CODE_DEMO[r.id] || fallbackDemoFor(r);
      r.causeCat = r.causeCat || d.causeCat;
      r.cause = (r.cause && r.cause !== '-') ? r.cause : d.rootName;
      r.causeIcd = (r.causeIcd && r.causeIcd !== '-') ? r.causeIcd : d.rootCode;
      r.directCause = r.directCause || d.directCause;
      r.coder = r.coder || d.coder;
      r.tumorNo = r.tumorNo || d.tumorNo;
      r.createTime = r.createTime || d.createTime;
      // 修改时间：统一取创建时间后 2 小时
      if (!r.updateTime) {
        var ct = d.createTime || '2026-06-20 10:00';
        var base = ct.slice(0, 10);
        var hh = parseInt(ct.slice(11, 13), 10) || 10;
        r.updateTime = base + ' ' + String(Math.min(hh + 2, 23)).padStart(2, '0') + ':30';
      }
      /* 判定时间：判定趋势按此分桶统计「每月判定次数」。
         种子数据没有独立判定动作时间，取修改时间（即判定产出时刻）兜底。 */
      if (!r.judgeTime) r.judgeTime = r.updateTime || r.createTime || '';
      r.region = r.region || '南昌市东湖区';

      var key = r.reportCardId || r.id;
      if (!store[key]) {
        store[key] = {
          causeId: 'CY-' + String(key).replace(/\D/g, '').slice(-5),
          rootCat: r.causeCat,
          rootCode: r.causeIcd === '-' ? '' : (r.causeIcd || ''),
          rootName: r.cause === '-' ? '' : (r.cause || ''),
          directCode: '',
          directName: r.directCause || '',
          mediate: (d.mediate || []).map(function (x) { return { code: '', name: x }; }),
          other: (d.other || []).map(function (x) { return { code: '', name: x }; }),
          chainText: d.chain || '',
          coder: r.coder,
          createTime: r.createTime,
          updateTime: r.updateTime || '',
          judgeTime: r.judgeTime || r.updateTime || r.createTime || '',
          editLog: buildDemoLog(r, d)
        };
      }
    });
  }
  window.seedDeathCodeDemo = seedDeathCodeDemo;

  function ensureFollowupStore() {
    if (window.__fuDeathBizSeeded) {
      return window.followupData;
    }
    var seeded = seedFollowupFromCards();
    if (!Array.isArray(window.followupData)) window.followupData = [];
    // 就地替换，保留 followup-module.js 对同一数组的引用
    window.followupData.length = 0;
    seeded.forEach(function (r) { window.followupData.push(r); });
    window.__fuDeathBizSeeded = true;
    syncCardFollowupMap();
    return window.followupData;
  }

  function syncCardFollowupMap() {
    window.reportCardFollowup = window.reportCardFollowup || {};
    (window.followupData || []).forEach(function (r) {
      var cid = r.reportCardId || r.id;
      window.reportCardFollowup[cid] = {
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
  window.syncFollowupToCardArchive = syncCardFollowupMap;
  window.ensureFollowupStore = ensureFollowupStore;
  window.writeDeathSourceToCard = function (r, values) {
    if (!r || !values || r.voided || r.status !== '死亡' || ensureFollowupStore().indexOf(r) < 0) return false;
    var latest = null;
    (r.events || []).forEach(function (e) {
      if (e.status === '死亡' && !e.voided && (!latest || (e.lastContact || e.date || '') >= (latest.lastContact || latest.date || ''))) latest = e;
    });
    ['deathDate', 'cause', 'causeIcd', 'place'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(values, key)) r[key] = values[key];
      if (latest) latest[key] = r[key];
    });
    if (typeof window.qctSyncDeathCode === 'function') window.qctSyncDeathCode(r);
    syncCardFollowupMap();
    return true;
  };
  window.syncDeathSourceToCard = function (r) {
    try {
      if (window.writeDeathSourceToCard(r, r)) return true;
    } catch (err) { console.error('死亡信息同步失败', err); }
    setTimeout(function () { toast('死亡信息已保存，但关联记录同步失败，请重试', 'error'); }, 0);
    return false;
  };

  function alignPlanTasks() {
    var list = window.followupPlanData;
    if (!Array.isArray(list)) return;
    // 若计划仍是旧编号样例，重建为与报告卡/随访主表一致
    if (!list.length || String(list[0].id || '').indexOf('JX-2026') < 0) {
      var data = window.followupData || [];
      var alive = data.filter(function (r) { return r.status === '存活' || r.status === '失访'; });
      var deadPending = data.filter(function (r) { return r.status === '死亡' && r.checkStatus !== '校验通过'; });
      var seeded = [];
      if (deadPending[0]) {
        seeded.push({
          tid: 'FU-D1', id: deadPending[0].id, patient: deadPending[0].name, diag: deadPending[0].site,
          diagDate: deadPending[0].diagDate, region: deadPending[0].region, nextDate: '2026-07-20',
          type: '死亡核实', channel: '被动', method: '被动比对', assignee: '李上报员',
          unit: deadPending[0].unit, status: '待执行', priority: 1
        });
      }
      if (alive[0]) {
        seeded.push({
          tid: 'FU-L1', id: alive[0].id, patient: alive[0].name, diag: alive[0].site,
          diagDate: alive[0].diagDate, region: alive[0].region, nextDate: '2026-06-01',
          type: '失访追踪', channel: '主动', method: '入户调查', assignee: '刘上报员',
          unit: alive[0].unit, status: '逾期', priority: 2
        });
      }
      alive.slice(0, 3).forEach(function (r, i) {
        seeded.push({
          tid: 'FU-A' + (i + 1), id: r.id, patient: r.name, diag: r.site,
          diagDate: r.diagDate, region: r.region, nextDate: '2026-07-' + String(15 + i).padStart(2, '0'),
          type: i === 0 ? '首次随访' : '年度随访', channel: i ? '被动' : '主动',
          method: i ? '被动比对' : '电话随访', assignee: r.reporter || '上报员',
          unit: r.unit, status: '待执行', priority: 3 + i
        });
      });
      list.length = 0;
      seeded.forEach(function (t) { list.push(t); });
    }
  }

  function seedDeathCausePool() {
    if (window.deathCausePool && window.deathCausePool.length) return window.deathCausePool;
    var cards = window.reportCardListData || [];
    var byId = {};
    cards.forEach(function (c) { byId[c.idNo] = c; });
    window.deathCausePool = [
      {
        mid: 'DC-001', name: '刘洋', idNo: '360104198806074567', sex: '男', birth: '1988-06-07',
        region: '南昌市青云谱区', deathDate: '2026-06-28', cause: '肿瘤', causeIcd: 'C22.0', place: '医院',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '已匹配',
        linkedCardId: 'JX-2026-000125', importTime: '2026-07-02 09:20', unit: '青云谱区疾控', doctor: '吴医生'
      },
      {
        mid: 'DC-002', name: '王建国', idNo: '360103195907211234', sex: '男', birth: '1959-07-21',
        region: '南昌市东湖区', deathDate: '2026-06-28', cause: '肿瘤', causeIcd: 'C34.9', place: '医院',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配',
        linkedCardId: '', importTime: '2026-07-10 14:05', unit: '东湖区疾控', doctor: '外部'
      },
      {
        mid: 'DC-003', name: '张伟', idNo: '360102196503121234', sex: '男', birth: '1965-03-12',
        region: '南昌市东湖区', deathDate: '2026-07-08', cause: '肿瘤', causeIcd: 'C34.9', place: '家中',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配',
        linkedCardId: '', importTime: '2026-07-12 11:30', unit: '东湖区疾控', doctor: '外部'
      },
      {
        mid: 'DC-004', name: '无名氏甲', idNo: '410888199001011234', sex: '男', birth: '1990-01-01',
        region: '赣州市章贡区', deathDate: '2026-05-20', cause: '其他疾病', causeIcd: 'I21.9', place: '医院',
        diseaseType: '其它疾病', existStatus: '不存在', matchStatus: '未匹配',
        linkedCardId: '', importTime: '2026-07-15 16:40', unit: '章贡区疾控', doctor: '外部'
      },
      {
        mid: 'DC-005', name: '李娜', idNo: '360103197808152345', sex: '女', birth: '1978-08-15',
        region: '南昌市西湖区', deathDate: '2026-07-18', cause: '肿瘤', causeIcd: 'C50.9', place: '疗养院',
        diseaseType: '肿瘤', existStatus: '存在', matchStatus: '未匹配',
        linkedCardId: '', importTime: '2026-07-20 08:55', unit: '西湖区疾控', doctor: '外部'
      }
    ];
    return window.deathCausePool;
  }

  function store() { return ensureFollowupStore(); }
  function deathRows() { return store().filter(function (r) { return r.status === '死亡'; }); }

  function ensureStyles() {
    if (document.getElementById('fu-death-styles')) return;
    var s = document.createElement('style');
    s.id = 'fu-death-styles';
    s.textContent =
      '.fu-biz-hint{background:#f8fafc;border:1px solid #e8eef4;border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:13px;color:#475569;line-height:1.55}' +
      '.fu-biz-hint strong{color:#1e293b}' +
      '.fu-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:4000;display:flex;align-items:center;justify-content:center;padding:20px}' +
      '.fu-modal{background:#fff;border-radius:10px;width:min(720px,96vw);max-height:90vh;overflow:auto;box-shadow:0 20px 50px rgba(15,23,42,.2)}' +
      '.fu-modal-h{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid #eef2f7;font-weight:700}' +
      '.fu-modal-b{padding:16px 18px}.fu-modal-f{padding:12px 18px;border-top:1px solid #eef2f7;display:flex;justify-content:flex-end;gap:8px}' +
      '.card-detail-page{background:#f4f7f9;min-height:calc(100vh - 130px)}.card-detail-topbar{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:18px}' +
      '.card-detail-kicker{font-size:13px;color:#66809b;margin-top:5px}.card-detail-title{font-size:24px;line-height:1.2;color:#102a43;font-weight:700}' +
      '.card-detail-actions{display:flex;gap:8px;align-items:center}.card-detail-section-title{font-size:15px;font-weight:700;color:#17324d}' +
      '.card-detail-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px}' +
      '.card-detail-field{display:flex;flex-direction:column;gap:4px;padding:10px 12px;background:#f8fafc;border:1px solid #eef2f7;border-radius:6px}' +
      '.card-detail-field-label{font-size:12px;color:#64748b}.card-detail-field-value{font-size:13px;font-weight:600;color:#1f2937}' +
      '.step-btn:disabled{cursor:default;opacity:1}';
    document.head.appendChild(s);
  }

  function closeBizModal() {
    document.querySelectorAll('.fu-modal-mask').forEach(function (el) { el.remove(); });
  }

  /** 打开报告卡档案 */
  window.openReportCardFromBiz = function (cardId) {
    closeBizModal();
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

  /** 从报告卡跳到随访 / 死亡模块并带编号过滤 */
  window.jumpToFollowupByCard = function (cardId) {
    window.followupRecordState = window.followupRecordState || {};
    window.followupRecordState.view = 'list';
    window.followupRecordState.reportCardId = cardId || '';
    window.followupRecordState.keyword = cardId || '';
    navigateTo('followup');
  };
  window.jumpToDeathByCard = function (cardId) {
    window.deathInfoState = window.deathInfoState || {};
    window.deathInfoState.reportCardId = cardId || '';
    window.deathInfoState.keyword = cardId || '';
    navigateTo('death-info');
  };
  window.jumpToDeathCause = function () {
    if (typeof openDeathCauseView === 'function') openDeathCauseView();
    else navigateTo('death-info');
  };

  function findRec(id) {
    return store().find(function (x) { return x.id === id || x.reportCardId === id; });
  }

  /** 报告卡第三步「随访报告信息」共享字段（随访添加 / 死因登记添加 / 报卡第三步共用） */
  window.renderFollowupReportFormFields = function (opts) {
    opts = opts || {};
    var p = opts.prefix || 'fuRpt';
    var v = opts.values || {};
    window.followupReportFormMode = opts.requireFollowupDate ? 'followup' : 'other';
    var req = typeof requiredMark === 'function' ? requiredMark() : '<span class="required">*</span>';
    var statusOpts = ['请选择', '存活', '死亡', '移居', '失访', '不详'];
    var placeOpts = ['请选择', '医院', '家中', '其他', '不详'];
    var causeOpts = ['请选择', '肿瘤', '心脑血管疾病', '呼吸系统疾病', '其他', '死因不详'];
    var lostReasonOpts = ['请选择', '电话无法接通', '地址变更无法联系', '拒访', '迁居外地', '其他'];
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
      '<div class="form-group"><label>最后接触状态 ' + req + '</label>' + sel('Status', '最后接触状态', statusOpts, v.status).replace('<select ', '<select onchange="if(typeof toggleFollowupFormFields===\'function\')toggleFollowupFormFields(\'' + p + '\')" ') + '</div>' +
      '<div class="form-group" data-field="lostReason"><label>失访原因</label>' + sel('LostReason', '失访原因', lostReasonOpts, v.lostReason) + '</div>' +
      '<div class="form-group" data-field="deathPlace"><label>死亡地点 ' + req + '</label>' + sel('Place', '死亡地点', placeOpts, v.place) + '</div>' +
      '<div class="form-group" data-field="deathCause"><label>根本死因 ' + req + '</label>' + sel('Cause', '根本死因', causeOpts, v.cause) + '</div>' +
      '<div class="form-group" data-field="deathIcd"><label>死因ICD10编码 <span id="' + p + 'CauseIcdReq">' + req + '</span></label>' +
      '<input id="' + p + 'CauseIcd" placeholder="死因ICD10编码" data-required="死因ICD10编码" value="' +
      esc((v.causeIcd && v.causeIcd !== '-') ? v.causeIcd : '') + '"></div>' +
      '<div class="form-group" data-field="deathDate"><label>死亡日期 ' + req + '</label>' +
      '<input type="date" id="' + p + 'DeathDate" data-required="死亡日期" value="' + dateVal(v.deathDate) + '"></div>' +
      '<div class="form-group"><label>死亡报告医师</label>' +
      '<input id="' + p + 'Doctor" placeholder="死亡报告医师" value="' + esc(v.doctor || '') + '"></div>' +
      '</div>';
  };

  window.renderFollowupReportSection = function (opts) {
    opts = opts || {};
    var active = opts.activeSection !== false;
    var sid = opts.sectionId || 'entry-followup';
    return '<section class="entry-section' + (active ? ' active' : '') + '" id="' + sid + '" data-step="2">' +
      '<div class="entry-section-title">随访报告信息</div>' +
      window.renderFollowupReportFormFields(opts) +
      '</section>';
  };

  /** 根据"最后接触状态"动态显隐死亡字段组和失访原因字段（需求§7.2/F-03.02.04）
   *  prefix 可省略；省略时先按 fuRpt 找，再按当前表单里任意 *Status 自动识别前缀
   *  （报告卡录入第三步用的是 cardFu 前缀，报卡页面没有 fuRptStatus）。 */
  window.toggleFollowupFormFields = function (prefix) {
    var p = prefix || 'fuRpt';
    var statusEl = document.getElementById(p + 'Status');
    if (!statusEl) {
      statusEl = document.querySelector('.entry-form-panel select[id$="Status"], #entry-followup select[id$="Status"]');
      if (statusEl) p = String(statusEl.id).replace(/Status$/, '');
    }
    if (!statusEl) return;
    var scope = statusEl.closest('section') || document;
    var status = statusEl.value || '';
    var deathFields = ['deathPlace', 'deathCause', 'deathIcd', 'deathDate'];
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
  };

  window.readFollowupReportForm = function (prefix) {
    var p = prefix || 'fuRpt';
    function val(id) {
      var el = document.getElementById(p + id);
      return el ? (el.value || '').trim() : '';
    }
    return {
      followupDate: '',
      lastContact: val('LastContact'),
      status: val('Status'),
      lostReason: val('LostReason'),
      place: val('Place'),
      cause: val('Cause'),
      causeIcd: val('CauseIcd'),
      deathDate: val('DeathDate'),
      doctor: val('Doctor')
    };
  };

  window.validateFollowupReportForm = function (prefix) {
    var data = window.readFollowupReportForm(prefix);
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
    if (missing.length) {
      toast('请完善必填项：' + missing.join('、'), 'error');
      return null;
    }
    return data;
  };

  window.followupEntryContext = window.followupEntryContext || {
    mode: 'deathReg', followupId: '', backPage: 'death-register'
  };

  window.closeFollowupDetail = function () {
    var back = window._fuDetailBack || 'followup';
    window._fuDetailBack = null;
    navigateTo(back);
  };

  /** 查看随访记录：整页仅展示随访记录列表（字段与登记「随访报告信息」一致） */
  window.followupDetail = function (id) {
    ensureStyles();
    var r = findRec(id);
    if (!r) { toast('未找到随访记录', 'error'); return; }
    closeBizModal();
    window._fuDetailBack = currentPageId() || 'followup';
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
    function cell(v) { return esc(v == null || v === '' ? '-' : v); }
    var eventRows = events.map(function (e, i) {
      if (!e.id) e.id = 'EV-' + r.id + '-' + Date.now() + '-' + i;
      var delBtn = (i === 0 && events.length > 1)
        ? '<button class="btn btn-danger btn-xs" onclick="followupDeleteLatestEvent(\'' + esc(r.id) + '\',\'' + esc(e.id) + '\')">删除</button>'
        : '<span style="color:#94a3b8">—</span>';
      return '<tr><td class="num">' + (i + 1) + '</td>' +
        '<td class="code">' + cell(e.lastContact || e.date) + '</td>' +
        '<td class="code">' + contactBadge(e.status) + '</td>' +
        '<td class="txt">' + cell(e.place) + '</td>' +
        '<td class="txt">' + cell(e.cause) + '</td>' +
        '<td class="txt">' + cell(e.causeIcd) + '</td>' +
        '<td class="code">' + cell(e.deathDate) + '</td>' +
        '<td class="txt">' + cell(e.doctor) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' + delBtn + '</td></tr>';
    }).join('') || '<tr><td colspan="9" style="text-align:center;color:#94a3b8;padding:16px">暂无随访记录</td></tr>';
    var actions =
      '<button class="btn btn-ghost btn-sm" onclick="closeFollowupDetail()">返回列表</button>' +
      '<button class="btn btn-primary btn-sm" onclick="followupAddRecord(\'' + esc(r.id) + '\')">添加随访记录</button>';
    var html =
      '<div class="card-detail-page">' +
      '<div class="card-detail-topbar"><div><div class="card-detail-title">查看随访记录</div>' +
      '<div class="card-detail-kicker">' + esc(r.name) + ' · ' + esc(r.id) + ' · ' + contactBadge(r.status) + '</div></div>' +
      '<div class="card-detail-actions">' + actions + '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="card-detail-section-title" style="margin-bottom:12px">随访记录（共 ' + events.length + ' 条）' +
      (events.length > 1 ? '· 仅最新一条可删除' : '') + '</div>' +
      '<div class="table-wrap" style="border:1px solid #e2e8f0;border-radius:6px;overflow:auto">' +
      '<table class="data-table" style="margin:0;min-width:1080px"><thead><tr>' +
      '<th class="num">序号</th><th class="code">最后接触日期</th><th class="code">最后接触状态</th><th class="txt">死亡地点</th><th class="txt">根本死因</th><th class="txt">死因ICD10编码</th><th class="code">死亡日期</th><th class="txt">死亡报告医师</th><th class="sticky-col">操作</th>' +
      '</tr></thead><tbody>' + eventRows + '</tbody></table></div>' +
      '</div></div></div>';
    var box = document.getElementById('pageContainer');
    if (box) box.innerHTML = html;
    setActiveMenu(window._fuDetailBack);
    updateBreadcrumb(window._fuDetailBack, '查看随访记录');
    window.scrollTo(0, 0);
  };

  /** 删除最新一条随访记录，并回滚档案当前状态为次新记录 */
  window.followupDeleteLatestEvent = function (recId, eventId) {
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
        syncCardFollowupMap();
        toast('已删除最新随访记录');
        followupDetail(recId);
      }
    );
  };

  /** 添加随访记录：跳转报告卡第三步同款「随访报告信息」整页 */
  window.followupAddRecord = function (id) {
    var r = findRec(id);
    if (!r) { toast('未找到随访档案', 'error'); return; }
    closeBizModal();
    window.followupEntryContext = {
      mode: 'followup',
      followupId: r.id,
      backPage: window._fuDetailBack || currentPageId() || 'followup',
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
    navigateTo('death-entry');
    if (typeof updateBreadcrumb === 'function') {
      updateBreadcrumb(window.followupEntryContext.backPage === 'death-info' ? 'death-info' : 'followup', '添加随访记录');
    }
    if (typeof setActiveMenu === 'function') {
      setActiveMenu(window.followupEntryContext.backPage === 'death-info' ? 'death-info' : 'followup');
    }
  };

  window.followupEdit = function (id) { return followupAddRecord(id); };

  /** 保存随访报告信息到主表 + events */
  window.saveFollowupReportToRecord = function (id, data) {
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
      place: data.status === '死亡' ? (data.place || '-') : '-',
      cause: data.status === '死亡' ? (data.cause || '-') : '-',
      causeIcd: data.status === '死亡' ? (data.causeIcd || '-') : '-',
      deathDate: data.status === '死亡' ? (data.deathDate || '-') : '-',
      doctor: data.doctor || '-'
    });
    r.followupDate = data.followupDate || r.followupDate || data.lastContact;
    r.lastContact = data.lastContact;
    r.status = data.status;
    r.doctor = data.doctor || r.doctor;
    r.source = '电话随访';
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
    if (data.status === '死亡') window.syncDeathSourceToCard(r);
    syncCardFollowupMap();
    return true;
  };

  window.fuSaveEdit = function () {
    toast('请使用「添加随访记录」整页表单', 'warning');
  };

  window.followupDelete = function (id) {
    showConfirm('删除确认', '确定删除随访档案 ' + id + '？', function () {
      var i = store().findIndex(function (x) { return x.id === id; });
      if (i >= 0) store().splice(i, 1);
      syncCardFollowupMap();
      toast('已删除');
      renderPage('followup');
    });
  };

  window.followupVerify = function (id) {
    var r = findRec(id);
    if (!r) return;
    if (r.status === '死亡' && r.cause !== '死因不详' && (!r.causeIcd || r.causeIcd === '-')) {
      r.checkStatus = '校验错误';
      toast('死因ICD缺失，校验错误', 'error');
    } else {
      r.checkStatus = '校验通过';
      toast('核对通过');
    }
    syncCardFollowupMap();
    renderPage(currentPageId() || 'followup');
  };

  function currentPageId() {
    var a = document.querySelector('.menu-item.active');
    return a && a.dataset ? a.dataset.id : '';
  }

  window.fuBatchFilters = window.fuBatchFilters || {
    validation: '全部', exist: '全部', dateType: '上传日期', keyword: ''
  };
  window.fuBatchTempRecords = window.fuBatchTempRecords || [];

  /** 入口：进整页并自动拉起选文件弹窗（下载模板仍在随访列表工具栏） */
  window.followupOpenBatchUpload = function () {
    navigateTo('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
    setTimeout(function () {
      if (typeof followupBatchOpenImport === 'function') followupBatchOpenImport();
    }, 60);
  };

  /** 随访专用批量模板（与死因模板独立）：Name/Indno/Dlc/State/Deathda/Caus/CausICD10/DeadPlace/DeRepDoct */
  window.downloadFollowupBatchTemplate = function () {
    toast('随访批量模板下载中…（姓名/身份证号/最后接触日期/最后接触状态/死亡日期/根本死因/死因ICD10/死亡地点/报告医生）');
  };

  function visibleFuBatchRows() {
    var f = window.fuBatchFilters || {};
    return (window.fuBatchTempRecords || []).filter(function (r) {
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

  function fuBatchValidationBadge(v) {
    if (typeof validationBadge === 'function' && v !== '不存在') return validationBadge(v);
    if (v === '通过') return badge('通过', 'success');
    if (v === '警告') return badge('警告', 'warning');
    if (v === '不存在') return badge('不存在', 'warning');
    if (v === '错误') return badge('错误', 'danger');
    return badge(v || '-', 'muted');
  }

  function fuBatchExistBadge(v) {
    if (v === '存在') return badge('存在', 'success');
    if (v === '不存在') return badge('不存在', 'warning');
    return badge(v || '-', 'muted');
  }

  function renderFuBatchTable(rows) {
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
          ' onchange="followupBatchToggle(' + r.id + ',this.checked)"></td>' +
          '<td>' + fuBatchValidationBadge(r.validation) + '</td>' +
          '<td>' + fuBatchExistBadge(r.exist) + '</td>' +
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
          '<button class="btn btn-ghost btn-xs" onclick="followupBatchEditRow(' + r.id + ')">编辑</button> ' +
          '<button class="btn btn-danger btn-xs" onclick="followupBatchDeleteOne(' + r.id + ')">删除</button>' +
          '</td></tr>';
      }).join('')
      : '<tr><td colspan="' + colCount + '" style="text-align:center;color:#94a3b8;padding:36px">' +
        '暂无待处理数据，请先选择随访批量模板文件上传　' +
        '<button class="btn btn-primary btn-xs" onclick="followupBatchOpenImport()">选择文件</button>' +
        '</td></tr>';

    return '' +
      '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px">' +
      '<div class="table-wrap"><table class="data-table" style="margin:0;min-width:1400px"><thead><tr>' +
      '<th style="width:36px"><input type="checkbox" onchange="followupBatchToggleAll(this.checked)"></th>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '<th class="sticky-col">操作</th></tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  window.renderFollowupUploadPage = function () {
    ensureStyles();
    ensureFollowupStore();
    var f = window.fuBatchFilters;
    var rows = visibleFuBatchRows();
    var checkedCount = (window.fuBatchTempRecords || []).filter(function (r) {
      return r.checked && r.validation !== '已处理';
    }).length;
    var region = typeof renderRegionCascader === 'function' ? renderRegionCascader() : regionCascader();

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
        '<button class="btn btn-outline btn-sm" onclick="followupBatchExportExcel()">导出 Excel</button>' +
        '<button class="btn btn-primary btn-sm" onclick="followupBatchApplyValidated()">批量上传</button>' +
        '<button class="btn btn-danger btn-sm" onclick="followupBatchDeleteSelected()">批量删除</button>' +
        '</div></div>'
      : '';

    /* 进入本页后不再展示「批量登记 / 模板下载」；模板下载在随访列表工具栏 */
    return '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="navigateTo(\'followup\');setActiveMenu(\'followup\');updateBreadcrumb(\'followup\')">← 返回列表</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter"><label>过滤行政区划</label>' + region + '</div>' +
      '<div class="form-group"><label>存在状态</label>' +
      sel('fuBatchExistFilter', ['全部', '存在', '不存在'], f.exist, 'followupBatchQuery()') + '</div>' +
      '<div class="form-group"><label>校验状态</label>' +
      sel('fuBatchValFilter', ['全部', '通过', '警告', '错误', '不存在'], f.validation, 'followupBatchQuery()') + '</div>' +
      '<div class="form-group search-group"><label>检索内容</label>' +
      '<input id="fuBatchKeyword" placeholder="姓名 / 身份证号" value="' + esc(f.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\')followupBatchQuery()"></div>' +
      '<div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="followupBatchReset()">重置</button></div>' +
      '</div>' + batch + renderFuBatchTable(rows) +
      '</div></div>';
  };

  window.followupBatchQuery = function () {
    var f = window.fuBatchFilters;
    f.validation = (document.getElementById('fuBatchValFilter') || {}).value || '全部';
    f.exist = (document.getElementById('fuBatchExistFilter') || {}).value || '全部';
    f.keyword = ((document.getElementById('fuBatchKeyword') || {}).value || '').trim();
    renderPage('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
  };

  window.followupBatchReset = function () {
    window.fuBatchFilters = { validation: '全部', exist: '全部', dateType: '上传日期', keyword: '' };
    (window.fuBatchTempRecords || []).forEach(function (r) { r.checked = false; });
    renderPage('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
    toast('筛选条件已重置');
  };

  window.followupBatchToggle = function (id, checked) {
    var row = (window.fuBatchTempRecords || []).find(function (r) { return r.id === id; });
    if (row) row.checked = checked;
  };

  window.followupBatchToggleAll = function (checked) {
    visibleFuBatchRows().forEach(function (r) { r.checked = checked; });
    renderPage('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
  };

  window.followupBatchDeleteOne = function (id) {
    var row = (window.fuBatchTempRecords || []).find(function (r) { return r.id === id; });
    if (row) { row.validation = '已处理'; row.checked = false; }
    renderPage('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
    toast('临时数据已删除');
  };

  /** 编辑批量行：与「添加随访记录」同一整页（报告卡第三步表单） */
  window.followupBatchEditRow = function (id) {
    var row = (window.fuBatchTempRecords || []).find(function (r) { return r.id === id; });
    if (!row || row.validation === '已处理') {
      toast('未找到该行', 'error');
      return;
    }
    window.followupEntryContext = {
      mode: 'fuBatchEdit',
      batchTempId: row.id,
      followupId: row.matchedId || '',
      backPage: 'followup-upload',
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
    navigateTo('death-entry');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '编辑批量上传行');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
  };

  /** 保存编辑：写回临时行并重新校验，返回批量上传整页 */
  window.followupBatchSaveEdit = function (batchTempId, data) {
    var row = (window.fuBatchTempRecords || []).find(function (r) { return r.id === batchTempId; });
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
    var v = validateFollowupUploadRow(draft);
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
    navigateTo('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
    return true;
  };

  window.followupBatchDeleteSelected = function () {
    var sel = (window.fuBatchTempRecords || []).filter(function (r) { return r.checked && r.validation !== '已处理'; });
    if (!sel.length) { toast('请先选择要删除的记录', 'error'); return; }
    showConfirm('批量删除', '确定删除选中的 ' + sel.length + ' 条临时数据？', function () {
      sel.forEach(function (r) { r.validation = '已处理'; r.checked = false; });
      renderPage('followup-upload');
      if (typeof setActiveMenu === 'function') setActiveMenu('followup');
      if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
      toast('已删除 ' + sel.length + ' 条');
    });
  };

  window.followupBatchExportExcel = function () {
    var rows = (window.fuBatchTempRecords || []).filter(function (r) { return r.checked && r.validation !== '已处理'; });
    if (!rows.length) { toast('请先选择要导出的记录', 'error'); return; }
    toast('已导出 ' + rows.length + ' 条记录');
  };

  /** 与报告卡一致：小弹窗仅选文件，确认后落入整页列表 */
  window.followupBatchOpenImport = function () {
    window.fuBatchPickState = { fileName: '' };
    renderFollowupBatchPickDialog();
  };

  function renderFollowupBatchPickDialog() {
    document.querySelectorAll('.bi-overlay').forEach(function (o) { o.remove(); });
    var st = window.fuBatchPickState || { fileName: '' };
    var overlay = document.createElement('div');
    overlay.className = 'bi-overlay';
    overlay.innerHTML =
      '<div class="bi-dialog">' +
      '<div class="bi-header"><span>随访批量上传</span><span class="bi-close" onclick="followupBatchClosePick()">×</span></div>' +
      '<div class="bi-body">' +
      '<div class="bi-upload-zone ' + (st.fileName ? 'has-file' : '') + '" id="fuUploadZone" onclick="document.getElementById(\'fuBatchFileInput\').click()">' +
      '<div class="bi-upload-icon">📄</div>' +
      '<div class="bi-upload-text">' + (st.fileName ? '已选择文件' : '点击或拖拽文件到此处上传') + '</div>' +
      (st.fileName
        ? '<div class="bi-upload-filename">' + esc(st.fileName) + '</div>'
        : '<div class="bi-upload-hint">支持 .xlsx / .xls / .csv；请按模板填写：姓名、身份证号、最后接触日期、最后接触状态、死亡日期、根本死因、死因ICD10、死亡地点、报告医生</div>') +
      '</div>' +
      '<input type="file" id="fuBatchFileInput" style="display:none" accept=".xlsx,.xls,.csv" onchange="followupBatchOnFileSelected(this)">' +
      '</div>' +
      '<div class="bi-footer">' +
      '<button class="btn btn-ghost btn-sm" onclick="followupBatchClosePick()">取消</button>' +
      '<button class="btn btn-primary btn-sm" onclick="followupBatchConfirmParse()" ' +
      (st.fileName ? '' : 'disabled') + '>确定添加</button>' +
      '</div></div>';
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) followupBatchClosePick();
    });
    document.body.appendChild(overlay);
  }

  window.followupBatchClosePick = function () {
    document.querySelectorAll('.bi-overlay').forEach(function (o) { o.remove(); });
  };

  window.followupBatchOnFileSelected = function (input) {
    if (!input || !input.files || !input.files[0]) return;
    window.fuBatchPickState = { fileName: input.files[0].name };
    renderFollowupBatchPickDialog();
  };

  window.followupBatchConfirmParse = function () {
    var name = (window.fuBatchPickState && window.fuBatchPickState.fileName) || '';
    if (!name) { toast('请先选择文件', 'error'); return; }
    followupBatchSimulateParse(name);
  };

  /** 匹配键：姓名 + 身份证号；返回全部命中灶（多原发全灶） */
  function findMatchedFollowupsByNameId(name, idNo) {
    var n = String(name || '').trim();
    var id = String(idNo || '').trim();
    if (!n || !id) return [];
    return store().filter(function (x) {
      return String(x.idNo || '').trim() === id && String(x.name || '').trim() === n;
    });
  }

  function followupBatchSimulateParse(fileName) {
    ensureFollowupStore();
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
      var v = validateFollowupUploadRow(d);
      window.fuBatchTempRecords.push({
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
    followupBatchClosePick();
    renderPage('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
    toast('解析完成，' + demos.length + ' 条数据已填充到列表，请检查校验状态');
  }

  function validateFollowupUploadRow(row) {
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
      ? findMatchedFollowupsByNameId(name, idNo)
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

  window.followupBatchApplyValidated = function () {
    ensureFollowupStore();
    var checked = (window.fuBatchTempRecords || []).filter(function (r) {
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
        : findMatchedFollowupsByNameId(r.name, r.idNo);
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
    syncCardFollowupMap();
    renderPage('followup-upload');
    if (typeof setActiveMenu === 'function') setActiveMenu('followup');
    if (typeof updateBreadcrumb === 'function') updateBreadcrumb('followup', '批量上传');
    toast('已入库 ' + updatedRows + ' 条上传行，全灶更新 ' + updatedFoci + ' 灶（其余选中项已跳过）');
  };

  window.renderFollowupRecords = function () {
    ensureStyles();
    ensureFollowupStore();
    var st = window.followupRecordState;
    var rowsData = store().filter(function (r) {
      if (st.status && r.status !== st.status) return false;
      if (st.cardType && r.cardType !== st.cardType) return false;
      if (st.reportCardId && r.reportCardId !== st.reportCardId && r.id !== st.reportCardId) return false;
      if (st.keyword) {
        var kw = st.keyword;
        if ([r.id, r.reportCardId, r.name, r.idNo, r.site, r.unit].join(' ').indexOf(kw) < 0) return false;
      }
      return true;
    });
    var filterHint = st.reportCardId
      ? '<div style="margin-bottom:10px;font-size:13px;color:#475569">已按报告卡 <strong>' + esc(st.reportCardId) +
        '</strong> 过滤　<button class="btn btn-ghost btn-xs" onclick="followupRecordState.reportCardId=\'\';followupRecordState.keyword=\'\';renderPage(\'followup\')">清除</button></div>'
      : '';

    var rows = rowsData.map(function (r) {
      var uploadDate = r.uploadDate || r.reportDate || '-';
      return '<tr>' +
        '<td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="followupDetail(\'' + esc(r.id) + '\')">' + esc(r.id) + '</a></td>' +
        '<td class="txt">' + esc(r.name) + '</td>' +
        '<td class="txt">' + esc(r.idNo || '-') + '</td>' +
        '<td class="code">' + esc(r.sex) + '</td>' +
        '<td class="num">' + ageOf(r.birth) + '</td>' +
        '<td class="code">' + esc(r.birth || '-') + '</td>' +
        '<td class="txt">' + esc(r.site || '-') + '</td>' +
        '<td class="txt">' + esc(r.icd10 || '-') + '</td>' +
        '<td class="code">' + esc(r.diagDate || '-') + '</td>' +
        '<td class="code">' + contactBadge(r.status) + '</td>' +
        '<td class="code">' + esc(r.lastContact || '-') + '</td>' +
        '<td class="txt">' + esc(r.unit || '-') + '</td>' +
        '<td class="code">' + esc(r.cardType || '-') + '</td>' +
        '<td class="txt">' + esc(r.source || '报卡录入') + '</td>' +
        '<td class="code">' + esc(uploadDate) + '</td>' +
        '<td class="sticky-col" style="white-space:nowrap">' +
        '<button class="btn btn-ghost btn-xs" onclick="followupDetail(\'' + esc(r.id) + '\')">查看</button> ' +
        '<button class="btn btn-primary btn-xs" onclick="followupAddRecord(\'' + esc(r.id) + '\')">添加</button>' +
        '</td></tr>';
    }).join('') || '<tr><td colspan="16" style="text-align:center;color:#94a3b8;padding:28px">无匹配记录</td></tr>';

    return filterHint +
      '<div class="page-toolbar"><div class="toolbar-actions">' +
      '<button class="btn btn-import btn-sm" onclick="followupOpenBatchUpload()">批量上传</button>' +
      '<button class="btn btn-outline btn-sm" onclick="downloadFollowupBatchTemplate()">模板下载</button>' +
      '</div></div>' +
      '<div class="panel"><div class="panel-body">' +
      '<div class="filter-toolbar">' +
      '<div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>' + regionCascader() + '</div>' +
      '<div class="form-group"><label>最后接触状态</label><select onchange="followupRecordState.status=this.value;renderPage(\'followup\')">' +
      opt(CONTACT, st.status, '全部') + '</select></div>' +
      '<div class="form-group"><label>报卡类型</label><select onchange="followupRecordState.cardType=this.value;renderPage(\'followup\')">' +
      opt(['原始卡', '补报卡', '合并卡'], st.cardType, '全部') + '</select></div>' +
      '<div class="form-group search-group"><label>检索</label><input placeholder="登记编号 / 姓名 / 身份证号" value="' + esc(st.keyword || '') +
      '" onkeydown="if(event.key===\'Enter\'){followupRecordState.keyword=this.value;renderPage(\'followup\')}"></div>' +
      '<div class="filter-actions">' +
      '<button class="btn btn-ghost btn-sm" onclick="followupRecordState={status:\'\',cardType:\'\',keyword:\'\',reportCardId:\'\',view:\'list\'};renderPage(\'followup\')">重置</button>' +
      '</div>' +
      '</div>' +
      '<div style="margin-bottom:8px;color:#667085;font-size:13px">共 ' + rowsData.length + ' 条 · 死亡 ' +
      rowsData.filter(function (x) { return x.status === '死亡'; }).length + ' 条</div>' +
      '<div style="border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;margin-bottom:12px"><div class="table-wrap"><table class="data-table" style="margin:0;min-width:2000px"><thead><tr>' +
      '<th class="txt">报告卡编号</th><th class="txt">姓名</th><th class="txt">身份证号码</th><th class="code">性别</th><th class="num">年龄</th><th class="code">出生日期</th><th class="txt">发病部位</th><th class="txt">ICD10</th>' +
      '<th class="code">确诊日期</th><th class="code">最后接触状态</th><th class="code">最后接触时间</th><th class="txt">报告单位</th><th class="code">报卡类型</th><th class="txt">来源类型</th><th class="code">上传日期</th>' +
      '<th class="sticky-col" style="width:200px">操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
      '<div class="void-pagination"><div class="void-pagination-info">共' + rowsData.length + '条记录，第1/1页</div>' +
      '<div class="void-pagination-controls"><button onclick="toast(\'已是第一页\')">‹</button><input type="text" value="1" readonly><button onclick="toast(\'已是最后一页\')">›</button></div></div>' +
      '</div></div>';
  };

  // 死亡信息列表 / 死因管理 UI 见 death-module.js（数据层仍在本文件 ensureFollowupStore 等）

  window.closeBizModal = closeBizModal;

  // 路由：followup-upload 整页（若 app.html renderPage 未声明分支，仍可渲染）
  (function patchFollowupUploadRoute() {
    function install() {
      var prev = window.renderPage;
      if (typeof prev !== 'function' || prev.__fuUploadPatched) return;
      var wrapped = function (id) {
        if (id === 'followup-upload' && typeof window.renderFollowupUploadPage === 'function') {
          var box = document.getElementById('pageContainer');
          if (box) box.innerHTML = window.renderFollowupUploadPage();
          return;
        }
        return prev.apply(this, arguments);
      };
      wrapped.__fuUploadPatched = true;
      window.renderPage = wrapped;
    }
    install();
    setTimeout(install, 0);
    setTimeout(install, 200);
  })();

  // 初始化：覆盖早期简陋样例
  ensureFollowupStore();
  alignPlanTasks();
  seedDeathCausePool();
})();
