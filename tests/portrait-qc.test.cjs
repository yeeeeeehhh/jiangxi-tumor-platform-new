/* 画像详情「数据质检与补录」引擎测试：
   缺失判定 / 跨字段异常规则 / 补录覆盖层 / 已核对标记 / 操作日志查询。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div></body></html>');
const ActualDate = Date;
class FixedDate extends ActualDate {
  constructor(...args) { super(...(args.length ? args : ['2026-10-30T12:00:00+08:00'])); }
}
const store = new Map();
const localStorageMock = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};
const window = { document, __SP_TEST__: true };
const context = vm.createContext({
  window, document, Date: FixedDate, console, setTimeout, clearTimeout, localStorage: localStorageMock,
  toast() {}, Blob: function () {}, URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} }, navigator: {}
});
const SRC = path.join(__dirname, '..');
for (const f of ['portrait-transfers.js', 'portrait-cost.js', 'specialty-portrait.js']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), context);
}
const T = window.__SP_TEST__;
const events = T.tumorEvents();
const ev = id => events.find(e => e.id === id);
const snaps = e => window._spSnapshots.filter(s => s.pid === T.spPatientKey(e));

let count = 0;
function check(name, fn) { fn(); count++; console.log('PASS ' + name); }

check('缺失判定：画像展示字段（含推算项）都进入清单', () => {
  const miss = T.spQcMissingFields(ev('TE012')).map(x => x.key);
  assert.ok(miss.includes('vital'), 'TE012 生存状态未记录，应列为缺失');
  assert.ok(miss.includes('__modes'), '未记录的治疗方式合并为一条缺失');
  assert.ok(!miss.includes('survival'), '观察时长是纯派生值，不算缺失');
  assert.ok(!miss.includes('diag_to_treat'), '确诊至首治是纯派生值，不算缺失');
  assert.ok(!miss.includes('referral'), '治疗机构变化不在四块展示字段中');
});

check('异常规则：失访记录与生存状态取值（TE012）', () => {
  const hits = T.spQcAbnormal(ev('TE012'));
  assert.ok(hits.some(h => h.ruleId === 'QC-14'), '失访缺少确认日期应命中 QC-14');
  assert.ok(hits.some(h => h.ruleId === 'QC-15'), '生存状态写成「失访」应命中 QC-15');
});

check('异常规则：抗 HER2 用药与 HER2 阴性矛盾（TE008）', () => {
  const hits = T.spQcAbnormal(ev('TE008'));
  assert.ok(hits.some(h => h.ruleId === 'QC-08'), 'HER2 阴性却使用曲妥珠/帕妥珠应命中 QC-08');
});

check('异常规则：根本死因与肿瘤相关性待核对（TE013）', () => {
  const hits = T.spQcAbnormal(ev('TE013'));
  assert.ok(hits.some(h => h.ruleId === 'QC-09'), '根本死因非肿瘤但标记肿瘤相关应命中 QC-09');
});

check('干净病例不产生严重异常', () => {
  const audit = T.spQcAudit(ev('TE001'));
  assert.equal(audit.severe, 0, 'TE001 不应有严重异常');
  assert.ok(audit.missing.length > 0, 'TE001 存在未记录的治疗方式，应有缺失提示');
});

check('补录覆盖层：替代未记录状态并计入画像读取', () => {
  const e = ev('TE012');
  assert.equal(T.spProfileRead(e, 'vital').state, 'missing');
  T.spQcSuppSet(e, 'vital', '存活（带瘤）', { at: '2026-12-01 09:00:00' });
  const r = T.spProfileRead(e, 'vital');
  assert.equal(r.state, 'valid');
  assert.equal(r.text, '存活（带瘤）');
  assert.equal(r.supp, true);
  assert.ok(!T.spQcMissingFields(e).some(x => x.key === 'vital'), '补录后不应再列为缺失');
  assert.equal(T.spQcSuppList(e).length, 1);
  T.spQcSuppClear(e, 'vital');
  assert.equal(T.spProfileRead(e, 'vital').state, 'missing', '撤销补录后恢复原始状态');
});

check('补录范围：只包含画像四块真实展示的字段', () => {
  const portrait = T.spQcPortraitKeys();
  assert.ok(!portrait.includes('referral'), '治疗机构变化不在四块展示字段中');
  for (const id of ['TE001', 'TE008', 'TE012', 'TE014', 'TE016', 'TE017']) {
    for (const m of T.spQcMissingFields(ev(id))) {
      if (m.key === '__modes') continue;
      assert.ok(portrait.includes(m.key), '缺失项 ' + m.key + ' 必须来自画像展示字段');
    }
  }
});

check('缺失类型与推算标记：各类型齐全，推算项带 derived 说明', () => {
  const byKey = id => Object.fromEntries(T.spQcMissingFields(ev(id)).map(x => [x.key, x]));
  assert.equal(byKey('TE014').screendate.type, '日期');
  assert.equal(byKey('TE014').screenresult.type, '文本');
  assert.equal(byKey('TE014').insurance.type, '分类');
  assert.equal(byKey('TE016').hospital.type, '多值');
  assert.equal(byKey('TE017').age.type, '数值');
  assert.equal(byKey('TE017').region.type, '文本');
  assert.ok(byKey('TE016').vital.derived, '生存状态应标注由随访/死亡记录判定');
  assert.ok(byKey('TE016').hospital.derived, '就诊机构应标注由记录汇总');
  assert.ok(byKey('TE016').tfirst.derived, '首次治疗日期应标注由治疗记录提取');
  assert.equal(byKey('TE014').insurance.derived, '', '直接字段不应带推算标记');
  assert.equal(byKey('TE015').death.type, '文本');
  assert.equal(byKey('TE015').deathcausetype.type, '分类');
});

check('缺失项只给建议与取数来源，不再提供补录值', () => {
  const byKey = id => Object.fromEntries(T.spQcMissingFields(ev(id)).map(x => [x.key, x]));
  const m = byKey('TE014');
  assert.ok(m.screendate.hint.includes('筛查管理系统'), '日期缺失应指向筛查系统');
  assert.ok(m.insurance.hint.includes('参保信息'), '医保缺失应指向参保信息');
  assert.ok(m.grade.hint.includes('病理报告'), '分级缺失应指向病理报告');
  assert.ok(!('value' in m.screendate && m.screendate.value), '缺失项不应带预填值');
  assert.equal(byKey('TE016').vital.hint.includes('随访系统'), true, '生存状态应指向随访系统');
  assert.equal(byKey('TE016').hospital.hint.includes('就诊与治疗记录'), true, '就诊机构应指向就诊与治疗记录');
  assert.equal(byKey('TE015').death.hint.includes('死亡登记'), true, '死亡原因应指向死亡登记');
});

check('已核对标记：异常项不再提醒，可撤销', () => {
  const e = ev('TE008');
  assert.ok(T.spQcAbnormal(e).some(h => h.ruleId === 'QC-08'));
  T.spQcIgnoreSet(e, 'QC-08');
  assert.equal(T.spQcIgnored(e, 'QC-08'), true);
  assert.ok(!T.spQcAbnormal(e).some(h => h.ruleId === 'QC-08'), '核对后不应重复提醒');
  T.spQcIgnoreClear(e, 'QC-08');
  assert.ok(T.spQcAbnormal(e).some(h => h.ruleId === 'QC-08'), '撤销核对后恢复提醒');
});

check('操作日志：写入、按类型与关键字查询、倒序', () => {
  T.spQcLogPush({ action: '智能校验', patient: '章含韵', eventId: 'TE012', tumor: 'JX-2026-000634', field: '画像全字段', note: '缺失 6 项 / 异常 2 项' });
  T.spQcLogPush({ action: '人工补录', patient: '章含韵', eventId: 'TE012', tumor: 'JX-2026-000634', field: '生存状态', before: '未记录', after: '存活（带瘤）', note: '采纳补录建议' });
  T.spQcLogPush({ action: '核对确认', patient: '胡爱莲', eventId: 'TE008', tumor: 'JX-2026-000836', field: '抗 HER2 用药与 HER2 阴性记录矛盾', note: '人工确认' });
  const all = T.spQcLogQuery({});
  assert.ok(all.length >= 3);
  assert.equal(all[0].action, '核对确认', '最新日志应排在最前');
  assert.equal(T.spQcLogQuery({ action: '人工补录' }).length, 1);
  assert.ok(T.spQcLogQuery({ q: '章含韵' }).length >= 2, '关键字应匹配患者姓名');
  assert.ok(T.spQcLogQuery({ q: '存活（带瘤）' }).length === 1, '关键字应匹配变更后内容');
});

check('偏差事件修正：自动为画像留档一条旧版本快照并按事件去重', () => {
  const pid = T.spPatientKey(ev('TE001'));
  const before = window._spSnapshots.filter(s => s.pid === pid).length;
  const snap = window._spAutoSnapForRecord('TE001', {
    sourceEventId: 'DX-2026-0001', reason: '分级与病理报告原文不符', before: '中分化', after: '低分化'
  });
  assert.ok(snap, '按画像记录生成自动快照');
  assert.equal(snap.pid, pid, '归属到该患者');
  assert.equal(snap.sourceEventId, 'DX-2026-0001', '回指来源事件');
  assert.equal(snap.trigger, '偏差事件修正', '触发原因标注为偏差事件修正');
  assert.equal(snap.purpose, '数据质控', '用途为数据质控');
  assert.ok(snap.name.includes('偏差修正前快照'), '快照名称标明修正前留档');
  assert.ok(snap.note.includes('DX-2026-0001'), '备注含来源事件号');
  assert.ok(snap.note.includes('分级与病理报告原文不符'), '备注含偏差原因');
  assert.equal(snap.before, '中分化', '留档修正前值');
  assert.equal(snap.after, '低分化', '留档修正后值');
  assert.equal(window._spSnapshots.filter(s => s.pid === pid).length, before + 1, '历史快照新增一条');
  /* 同一来源事件重复提交不重复生成 */
  const again = window._spAutoSnapForRecord('TE001', { sourceEventId: 'DX-2026-0001', reason: '重复' });
  assert.equal(again, null, '同事件去重，不再生成');
  assert.equal(window._spSnapshots.filter(s => s.pid === pid).length, before + 1, '去重后条数不变');
  /* 找不到画像记录返回空，不抛异常 */
  assert.equal(window._spAutoSnapForRecord('NO-SUCH-RECORD', { sourceEventId: 'DX-X' }), null);
});

check('处理过程：未加载数据质控中心时安全返回空表', () => {
  assert.equal(T.spQcProcessRows(ev('TE001')).length, 0, '没有 QCC 模块不报错，返回空');
  const html = T.spQcProcessHtml(ev('TE001'));
  assert.ok(html.includes('暂无处理记录'), '空态有提示');
  assert.ok(!html.includes('<table'), '空态不出表头');
});

check('处理过程：字段与修正日志一致，只列本画像关联的修正记录', () => {
  window.QCC = {
    db: {
      events: [
        { id: 'DX-T-1', recordRef: { recordId: 'TE001', cardNo: 'C1' } },
        { id: 'DX-T-2', recordRef: { recordId: 'TE001', cardNo: 'C1' } },
        { id: 'DX-T-3', recordRef: { recordId: 'TE002', cardNo: 'C2' } }
      ],
      corrections: [
        { id: 'CX-T-1', eventId: 'DX-T-1', before: '分级「中分化」', after: '分级「低分化」', reason: '病理报告原文为低分化腺癌', result: '待验证', by: '吴丽华', at: '2026-12-16 10:00:00' },
        { id: 'CX-T-2', eventId: 'DX-T-2', before: '姓名「张某」', after: '姓名「张某」', reason: '核对身份信息', result: '不通过', by: '孙玉梅', at: '2026-12-15 09:00:00' },
        { id: 'CX-T-3', eventId: 'DX-T-3', before: 'A', after: 'B', reason: '别的画像', result: '通过', by: '孙玉梅', at: '2026-12-14 09:00:00' }
      ]
    }
  };
  try {
    const rows = T.spQcProcessRows(ev('TE001'));
    assert.deepEqual(Array.from(rows).map(c => c.id), ['CX-T-1', 'CX-T-2'], '只取本画像记录并按修正时间倒序');
    const html = T.spQcProcessHtml(ev('TE001'));
    ['事件编号', '偏差原因', '修正前值', '修正后值', '验证结果', '处理人', '修正时间'].forEach(x => assert.ok(html.includes('<th>' + x + '</th>'), '缺列 ' + x));
    assert.ok(html.includes('DX-T-1') && html.includes('病理报告原文为低分化腺癌'), '带事件编号与偏差原因');
    assert.ok(html.includes('<del class="old">分级「中分化」</del>'), '修正前值用删除线');
    assert.ok(html.includes('class="new"') && html.includes('分级「低分化」'), '修正后值高亮');
    assert.ok(html.includes('sp-qc-proc-res wait">待验证') && html.includes('sp-qc-proc-res fail">不通过'), '验证结果按状态着色');
    assert.ok(html.includes('吴丽华') && html.includes('2026-12-16 10:00:00'), '带处理人与修正时间');
    assert.ok(!html.includes('DX-T-3') && !html.includes('别的画像'), '不混入其他画像的修正');
    assert.ok(T.spQcProcessHtml(ev('TE003')).includes('暂无处理记录'), '无关联修正的画像显示空态');
  } finally {
    delete window.QCC;
  }
});

check('画像详情：去掉处理过程按钮与编辑画像；质检弹窗只读：问题描述 + 去处理 + 处理记录', () => {
  const detail = T.spDetailPage(ev('TE001'));
  assert.ok(!detail.includes('_spTraceOpen') && !detail.includes('处理过程'), '不再有独立处理过程按钮/弹窗');
  assert.ok(!detail.includes('_spEditStart') && !detail.includes('编辑画像') && !detail.includes('data-profile-edit'), '不再有编辑画像按钮与编辑态');
  assert.ok(detail.includes('_spQcOpen'), '保留数据质检入口');
  window._spQcOpen('TE001');
  let host = document.getElementById('spQcHost');
  const html = host.innerHTML;
  assert.ok(html.includes('sp-qc-v2'), '极简版弹窗');
  assert.ok(html.includes('数据质检与补录 · 陈建国'), '标题带患者姓名');
  assert.ok(html.includes('肺腺癌 · 报告卡 JX-2026-000318 · 统计截止'), '副标题保留癌种/报告卡/统计截止');
  assert.ok(html.includes('>问题描述</div>'), '第一段：问题描述');
  assert.ok(html.includes('治疗方式（六类）：未记录：放疗、靶向、免疫、内分泌'), '问题描述写当前最优先的缺失项');
  assert.ok(html.includes('>去处理</button>'), '只提供去处理按钮');
  assert.ok(html.includes('该问题统一在「偏差事件」中修正，本弹窗只做校验和查看。'), '说明本弹窗只读');
  assert.ok(!html.includes('id="spQcFixAfter"') && !html.includes('<input') && !html.includes('<textarea') && !html.includes('提交修正</button>'), '弹窗内没有输入框和提交修正按钮');
  assert.ok(!html.includes('_spQcSubmit'), '没有直接提交入口');
  assert.ok(html.includes('处理记录<span class="qc2-n">0 条</span>'), '处理记录计数');
  assert.ok(html.includes('暂无处理记录，去「偏差事件」提交修正后在此留痕。'), '无记录显示空态');
  assert.ok(!html.includes('sp-qc-tabs') && !html.includes('sp-qc-sum') && !html.includes('操作日志') && !html.includes('已核对'), '不再有旧 KPI 卡/页签/操作日志/已核对按钮');
  window._spQcClose();
});

check('去处理：跳转偏差事件并打开关联事件；处理记录只取质控中心修正日志', () => {
  vm.runInContext('__navLog=[];__toastLog=[];navigateTo=function(id){__navLog.push(id)};toast=function(m){__toastLog.push(m)}', context);
  const e = ev('TE001');
  const before = snaps(e).length;
  const opened = [];
  window.QCC = {
    db: {
      events: [
        { id: 'DX-T-FALLBACK', status: '已升级', recordRef: { recordId: 'TE001', cardNo: 'C1' } },
        { id: 'DX-T-EXACT', status: '已修正', sourceLane: 'missing', sourceRule: '__modes', recordRef: { recordId: 'TE001', cardNo: 'C1' } },
        { id: 'DX-T-RULE', status: '处理中', ruleCode: '__modes', recordRef: { recordId: 'TE001', cardNo: 'C1' } },
        { id: 'DX-T-FIELD', status: '处理中', portraitField: 'mode3', recordRef: { recordId: 'TE001', cardNo: 'C1' } },
        { id: 'DX-T-OTHER', status: '处理中', sourceLane: 'missing', sourceRule: '__modes', recordRef: { recordId: 'TE002', cardNo: 'C2' } }
      ],
      corrections: [
        { id: 'CX-T-1', eventId: 'DX-T-EXACT', before: '放疗、靶向、免疫、内分泌 未记录', after: '放疗：有；靶向：明确无；免疫：明确无；内分泌：明确无', reason: '治疗方式（六类）：未记录：放疗、靶向、免疫、内分泌', result: '待验证', by: '陈医生', at: '2026-12-17 11:30:00' },
        { id: 'CX-T-2', eventId: 'DX-T-OTHER', before: 'A', after: 'B', reason: '别的画像', result: '不通过', by: '孙玉梅', at: '2026-12-18 09:00:00' }
      ]
    },
    toast: function (m) { context.__toastLog.push(m); },
    evOpen: function (id) { opened.push(id); }
  };
  /* 旧版直接补录留下的本地记录不再展示、也不参与处理记录计数 */
  localStorageMock.setItem('jx.sp.qc.handle.v1', JSON.stringify([{ id: 'ZJ-LOCAL', portraitId: 'TE001', reason: '本地旧记录', before: 'x', after: 'y', result: '待验证', by: '质控员', at: '2026-12-17 12:00:00' }]));
  try {
    window._spQcOpen('TE001');
    let host = document.getElementById('spQcHost');
    assert.ok(host.innerHTML.includes('>去处理</button>'), '有问题时显示去处理');
    window._spQcGoHandle();
    assert.ok(!document.getElementById('spQcHost'), '点击后关闭画像弹窗');
    assert.deepEqual(opened, ['DX-T-EXACT'], '同记录同问题的关联事件优先，不被同患者其它事件抢走');
    assert.equal(T.spProfileRead(e, 'mode1').state, 'missing', '点击不直接改画像字段');
    assert.equal(snaps(e).length, before, '点击不新增画像快照');
    const saved = JSON.parse(localStorageMock.getItem('jx.sp.qc.handle.v1') || '[]');
    assert.equal(saved.length, 1, '点击不写本地处理记录');

    /* 再次打开：处理记录只取质控中心修正日志（本画像 1 条），字段与修正日志一致，横表八列 */
    window._spQcOpen('TE001');
    host = document.getElementById('spQcHost');
    const html = host.innerHTML;
    assert.ok(html.includes('处理记录<span class="qc2-n">1 条</span>'), '只统计本画像的质控中心修正');
    ['事件编号', '画像编号', '偏差原因', '修正前值', '修正后值', '验证结果', '处理人', '修正时间'].forEach(x => assert.ok(html.includes('<th>' + x + '</th>'), '缺列 ' + x));
    assert.equal((html.match(/<th>/g) || []).length, 8, '表头只出现一次共八列');
    assert.equal((html.match(/data-qc2-record=/g) || []).length, 1, '一条记录一行');
    assert.ok(html.includes('DX-T-EXACT') && html.includes('TE001') && html.includes('陈医生'), '事件编号 / 画像编号 / 处理人');
    assert.ok(html.includes('治疗方式（六类）：未记录：放疗、靶向、免疫、内分泌'), '偏差原因');
    assert.ok(html.includes('<del class="qc2-old">放疗、靶向、免疫、内分泌 未记录</del>'), '修正前值带删除线');
    assert.ok(html.includes('<ins class="qc2-new">放疗：有；靶向：明确无；免疫：明确无；内分泌：明确无</ins>'), '修正后值高亮');
    assert.ok(html.includes('sp-qc-proc-res wait">待验证') && html.includes('2026-12-17 11:30:00'), '验证结果与修正时间');
    assert.ok(!html.includes('DX-T-OTHER') && !html.includes('别的画像') && !html.includes('ZJ-LOCAL') && !html.includes('本地旧记录'), '不混入其它画像或本地旧留痕');
    assert.ok(html.includes('>去处理</button>') && !html.includes('id="spQcFixAfter"'), '修正后画像未回写，仍只提供去处理');

    /* 没有同问题事件时，退回本患者名下可提交修正的偏差事件 */
    window.QCC.db.events = [
      { id: 'DX-T-WAIT', status: '待分配', recordRef: { recordId: 'TE001' } },
      { id: 'DX-T-FALLBACK', status: '已升级', recordRef: { recordId: 'TE001' } }
    ];
    opened.length = 0;
    window._spQcGoHandle();
    assert.deepEqual(opened, ['DX-T-FALLBACK'], '同患者优先打开处理中/已升级的事件');

    /* 按规则扫描来源（ruleCode）与画像字段来源也能精确匹配 */
    window.QCC.db.events = [{ id: 'DX-T-RULE', status: '处理中', ruleCode: '__modes', recordRef: { recordId: 'TE001' } }];
    opened.length = 0;
    window._spQcOpen('TE001');
    window._spQcGoHandle();
    assert.deepEqual(opened, ['DX-T-RULE'], 'ruleCode 与画像字段映射到同一问题');

    /* 没有任何关联事件：只跳到偏差事件列表并提示，不伪造/修改数据 */
    window.QCC.db.events = [];
    opened.length = 0;
    vm.runInContext('__navLog.length=0;__toastLog.length=0', context);
    window._spQcOpen('TE001');
    window._spQcGoHandle();
    assert.deepEqual(opened, [], '无关联事件不打开别的单据');
    assert.deepEqual(Array.from(context.__navLog), ['qcc-events'], '仍跳到偏差事件列表');
    assert.ok(Array.from(context.__toastLog).some(m => m.includes('未找到与该画像关联的偏差事件')), '给出明确提示');
  } finally {
    window._spQcClose();
    delete window.QCC;
  }
});

check('去修改：关抽屉、回画像详情并高亮定位对应字段', () => {
  /* 浏览器里 navigateTo 是全局函数；测试沙箱的全局对象与 window 不是同一个，用 vm 注入并记录调用 */
  vm.runInContext('__navLog=[];navigateTo=function(id){__navLog.push(id)}', context);
  /* 详情容器与重新渲染：沙箱里没有整页框架，用真实详情 HTML 模拟应用刷新出的详情页 */
  const main = document.createElement('div');
  main.setAttribute('id', 'spMainContent');
  document.body.appendChild(main);
  const realOpenDetail = window._spOpenDetail;
  window._spOpenDetail = id => { main.innerHTML = T.spDetailPage(ev(id)); };
  window._spQcOpen('TE001');
  window._spQcEditHere('TE001', 'mode4');
  assert.deepEqual(Array.from(context.__navLog), ['sp-patients'], '跳回患者列表所在模块');
  assert.ok(!document.getElementById('spQcHost'), '抽屉关闭');
  let el = document.querySelector('[data-profile-field="mode4"]');
  assert.ok(el, '定位到字段 mode4');
  assert.ok(el.classList.contains('sp-field-focus'), '字段高亮');
  assert.equal(document.querySelectorAll('.sp-field-focus').length, 1, '只高亮一个字段');
  assert.equal(document.querySelectorAll('[data-sp-qc-edit], [data-profile-edit]').length, 0, '画像保持只读，不再就地编辑');
  window._spQcEditHere('TE001', 'sex');
  assert.ok(document.querySelector('[data-profile-field="sex"]').classList.contains('sp-field-focus'), '新字段高亮');
  el = document.querySelector('[data-profile-field="mode4"]');
  assert.ok(!el.classList.contains('sp-field-focus'), '旧字段高亮被移除');
  /* 合并缺失项 __modes 落到第一个未记录的治疗方式 */
  window._spQcEditHere('TE001', '__modes');
  const modes = [0, 1, 2, 3, 4, 5].map(i => 'mode' + i);
  const firstMissing = modes.find(k => T.spProfileRead(ev('TE001'), k).state === 'missing') || 'mode0';
  assert.ok(document.querySelector('[data-profile-field="' + firstMissing + '"]').classList.contains('sp-field-focus'), '__modes 定位到 ' + firstMissing);
  assert.deepEqual(Array.from(context.__navLog), ['sp-patients', 'sp-patients', 'sp-patients'], '每次去修改都回画像详情');
  window._spOpenDetail = realOpenDetail;
  main.remove();
});
check('核验规则命中生成偏差事件：字段映射与去重', () => {
  T.verifySeed();
  /* 种子两条：逻辑校验（末次随访日期）+ 数值范围（年龄 0–120）。年龄这批数据都在范围内，只有空值那条会命中 */
  const seedDrafts = window.spVerifyMakeEvents({ existing: [] });
  assert.ok(seedDrafts.events.every(e => e.ruleCode === 'VR-001'), '只有空值规则命中，数值范围不硬造事件');
  const rule = { id: 'VR-900', name: '确诊年龄不在成人范围', type: 'range', field: 'age', min: '18', max: '60', level: '严重', block: true, message: '核对出生日期与确诊年龄', on: true };
  const r = window.spVerifyMakeEvents({ existing: [], rules: [rule] });
  assert.ok(r.events.length > 0, '数值范围规则命中应生成事件草稿');
  const ev1 = r.events[0];
  assert.equal(ev1.ruleCode, 'VR-900', '带规则编号');
  assert.equal(ev1.severity, '严重', '严重级规则映射为严重');
  assert.equal(ev1.trigger, 'scan', '触发方式为规则扫描');
  assert.equal(ev1.portraitField, 'age', '挂到规则的校验字段');
  assert.ok(ev1.recordRef.cardNo && ev1.recordRef.recordId, '挂到具体报告卡与画像记录');
  assert.ok(ev1.recordRef.city, '带户籍地用于路由');
  assert.ok(!/[（(]/.test(ev1.summary), '偏差原因不挂患者姓名括号');
  assert.ok(ev1.description.includes('命中：'), '描述带命中值');
  const once = r.events.length;
  const again = window.spVerifyMakeEvents({ existing: r.events.map(d => ({ ruleCode: d.ruleCode, recordRef: d.recordRef })), rules: [rule] });
  assert.equal(again.events.length, 0, '同报告卡同规则不重复建单');
  assert.equal(again.dup, once, '跳过的条数等于已建条数');
});

check('核验规则三种类型：逻辑校验 / 数值范围 / 自定义表达式', () => {
  T.verifySeed();
  const html = T.verifyFormBody({ id: 'VR-X', name: 'x', type: 'empty', field: 'lastfu', level: '警告', message: 'm', on: true });
  const typeOpts = (html.match(/id="spvf_type2"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  assert.ok(typeOpts.includes('逻辑校验') && typeOpts.includes('数值范围'), '规则类型含逻辑校验与数值范围');
  assert.ok(typeOpts.includes('自定义表达式'), '规则类型含自定义表达式');
  assert.ok(!typeOpts.includes('逻辑冲突') && !typeOpts.includes('数值异常'), '老类型不再出现');
  assert.ok(!/spvf_rel|spvf_objA|spvf_objB|spvf_op/.test(html), '表单不再有对象 A/B、关系、比较符');
  assert.ok(!/spvf_summary|条件摘要/.test(html), '表单不再有条件摘要');
  assert.ok(/id="spvf_expr"/.test(html), '逻辑校验给的是可编写的表达式输入框');
  assert.ok(/class="sp-expr-fields"/.test(html), '逻辑校验给的是可点击插入的字段清单');
  assert.ok(/data-key="age"[^>]*><b>确诊时年龄<\/b><code>age<\/code><\/button>/.test(html), '字段按钮同时显示中文名与表达式标识符');
  assert.ok(!/name="spvf_fields"|type="checkbox"/.test(html), '逻辑校验不再用勾选框选字段');
  assert.ok(!/id="spvf_field"/.test(html), '逻辑校验不再用单选下拉');
  assert.ok(!/id="spvf_min"/.test(html), '逻辑校验不出现数值范围输入框');
  const exprHtml = T.verifyFormBody({ id: 'VR-E', name: 'e', type: 'expr', expr: 'age > 120', level: '警告', message: 'm', on: true });
  assert.ok(/id="spvf_expr"/.test(exprHtml), '自定义表达式给一个纯文本框');
  assert.ok(!/id="spvf_field"|id="spvf_min"|id="spvf_max"|class="sp-expr-fields"/.test(exprHtml), '自定义表达式不出现字段与数值范围输入框');
  const rangeHtml = T.verifyFormBody({ id: 'VR-Y', name: 'y', type: 'range', field: 'age', min: '0', max: '120', level: '警告', message: 'm', on: true });
  assert.ok(/id="spvf_min"[\s\S]*id="spvf_max"/.test(rangeHtml), '数值范围类型才出现最小值 / 最大值');
  assert.ok(!/class="sp-expr-fields"|id="spvf_expr"/.test(rangeHtml), '数值范围不出现表达式与字段按钮');
  const rangeOnly = rangeHtml.match(/id="spvf_field"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.ok(!rangeOnly.includes('lastfu'), '数值范围只列数值字段');
});

check('核验规则：逻辑校验手写表达式，点字段插入标识符并回写', () => {
  T.verifySeed();
  assert.equal(T.verifyExprFields("lastFu IS NULL OR vitalStatus LIKE '存活%'").join(','), 'lastfu,vital', '高亮/归属字段能识别别名且不把字符串内容当字段');
  const rule = { id: 'VR-M', name: '随访与结局未填全', type: 'empty', field: 'lastfu',
    fields: ['lastfu', 'vital'], expr: 'lastfu === null || vital === null', level: '警告', message: '补齐随访与生存状态', on: true };
  /* vm 里的数组原型与宿主不同，deepEqual 会误判，统一比字符串 */
  assert.equal(T.verifyFieldsOf(rule).join(','), 'lastfu,vital', '多字段清单读得出来');
  assert.equal(T.verifyFieldsOf({ field: 'age' }).join(','), 'age', '老存档只有单字段也能读');
  assert.equal(T.verifyFieldsOf({ fields: [] }).length, 0, '没字段就是空');
  document.getElementById('pageContainer').innerHTML = '<div class="sp-form-grid">' +
    T.verifyFormBody(Object.assign({}, rule, { expr: '', fields: [], field: '' })) + '</div>';
  const ta = document.getElementById('spvf_expr');
  assert.ok(ta && ta.tagName === 'TEXTAREA', '逻辑校验表单有表达式输入框');
  T.verifyInsertField('lastfu');
  assert.equal(ta.value, 'lastfu', '表达式为空时点字段，插入字段标识符');
  ta.value = 'lastfu === null || ';
  T.verifyInsertField('vital');
  assert.equal(ta.value, 'lastfu === null || vital', '在光标处插入下一个字段，不覆盖已写内容');
  const box = document.getElementById('spvf_fields_box');
  assert.ok(box.querySelector('button[data-key="lastfu"]').classList.contains('is-used'), '已写进表达式的字段高亮');
  assert.ok(box.querySelector('button[data-key="vital"]').classList.contains('is-used'), '后插入的字段也高亮');
  assert.ok(!box.querySelector('button[data-key="age"]').classList.contains('is-used'), '未引用的字段不高亮');
  ta.value = 'lastfu === null || vital === null';
  const read = T.verifyFormRead();
  assert.equal(read.type, 'empty', '逻辑校验仍归为规则类型「逻辑校验」');
  assert.equal(read.expr, 'lastfu === null || vital === null', '用户手写的表达式原样回读');
  assert.equal(read.fields.join(','), 'lastfu,vital', '归属字段从表达式里解析，顺序按引用顺序');
  assert.equal(read.field, 'lastfu', '派单字段取第一个引用字段');
  /* 命中：真实记录里 TE012 生存状态未记录，任一缺失即命中 */
  const hits = T.verifyRun([rule], T.tumorEvents());
  assert.ok(hits.length >= 1, '表达式成立即命中');
  assert.ok(hits.every(h => h.current === '表达式成立'), '命中说明为表达式成立');
  /* 全部字段都有记录时不命中 */
  const filled = T.tumorEvents().find(e => T.verifyRun([rule], [e]).length === 0);
  assert.ok(filled, '随访与生存状态都齐全的记录不命中');
  assert.ok(T.verifyCheckRecord({ lastfu: null, vital: '存活' }).length === 1, '采集提交前校验同样走表达式');
  assert.ok(T.verifyCheckRecord({ lastfu: '2026-06-01', vital: '存活' }).length === 0, '字段齐全时表达式为假不命中');
});

check('核验规则：逻辑校验表达式校验、兼容老规则与派单口径', () => {
  T.verifySeed();
  const multi = { id: 'VR-M2', name: '多字段', type: 'empty', fields: ['lastfu', 'vital'], expr: 'lastfu === null || vital === null', level: '警告', message: 'm', on: true };
  assert.equal(T.verifyValidateDraft(multi), '', '写好的合法表达式能通过校验');
  assert.ok(T.verifyValidateDraft(Object.assign({}, multi, { expr: '' })).includes('请填写表达式'), '表达式为空要拦住');
  assert.ok(T.verifyValidateDraft(Object.assign({}, multi, { expr: 'noSuchField > 1' })).includes('不认识'), '未知标识符要拦住');
  assert.ok(T.verifyExprCompile('age >').err, '语法不完整要拦住');
  assert.ok(T.verifyValidateDraft({ id: 'V', name: 'n', type: 'range', fields: ['age', 'diag_to_treat'], field: 'age', min: '0', max: '120', level: '警告', message: 'm', on: true }).includes('只能选一个'), '数值范围拒绝多选');
  const hit = T.verifyRun([multi], T.tumorEvents())[0];
  assert.ok(hit && hit.current === '表达式成立', '表达式规则命中');
  const drafts = window.spVerifyMakeEvents({ existing: [], rules: [multi] });
  assert.ok(drafts.events.length >= 1);
  assert.equal(drafts.events[0].portraitField, 'lastfu', '派单挂到表达式引用的第一个画像字段');
  assert.ok(T.verifyConditionText(multi).includes('lastfu === null || vital === null'), '条件列直接展示用户写的表达式');
  assert.ok(T.verifyObjectText(multi).includes('、'), '列表字段列仍并列显示引用到的字段');
  /* 老存档只有字段清单、没有表达式：加载时迁成等价判空表达式，仍可命中原有的缺失记录 */
  T.verifySeed();
  const vr1 = T._verifyRules().find(r => r.id === 'VR-001');
  assert.equal(vr1.type, 'empty', '种子里有一条逻辑校验');
  assert.equal(vr1.expr, 'lastfu === null', '老逻辑校验缺表达式时按字段清单自动补判空表达式');
});

check('核验规则：自定义表达式可编译、可命中、能挡非法输入', () => {
  const ok = T.verifyExprCompile('firstTreatDate < diagDate OR firstTreatDate IS NULL');
  assert.ok(!ok.err, '报告里的 SQL 写法能编译：' + (ok.err || ok.js));
  assert.ok(T.verifyExprCompile('vitalStatus LIKE "存活%" AND deathDate IS NOT NULL').js.includes('__like'), 'LIKE 转成 __like');
  assert.ok(T.verifyExprCompile('age > 1; foo = 2').err, '分号挡掉');
  assert.ok(T.verifyExprCompile('window.alert(1)').err, '全局对象挡掉');
  /* 命中判定走真实记录：字段值经 spProfileRead 取，裸对象不算 */
  const ev = T.tumorEvents().find(x => x.diagDate);
  assert.equal(T.verifyExprEval('diagDate !== null', ev).hit, true, '有确诊日期的记录命中');
  assert.equal(T.verifyExprEval('firstTreatDate < diagDate', ev).hit, false, '真实记录首次治疗晚于确诊，不命中');
  assert.ok(!T.verifyExprEval('firstTreatDate < diagDate', {}).err, '字段全空时求值不抛错');
});

check('核验规则列表：来源列区分优化模板与手工新增', () => {
  T.verifySeed();
  window.spVerifyImportFromOptimize({ srcId: 'RULE-01', name: '首次治疗早于确诊日期', expr: 'firstTreatDate < diagDate' });
  const fromReport = T._verifyRules().filter(r => r.srcId);
  assert.equal(fromReport.length, 1, '优化模板进来一条');
  assert.equal(fromReport[0].type, 'expr', '模板带表达式就落成自定义表达式');
  assert.ok(fromReport[0].message, '提示信息有兜底，编辑后能存回去');
  assert.ok(!T.verifyValidateDraft(Object.assign({}, fromReport[0])), '导入的规则能直接保存');
  T.setCfgTab('check');
  const listHtml = T.spCfgPanel();
  assert.ok(listHtml.includes('优化模板'), '来源列徽标叫「优化模板」');
  assert.ok(!listHtml.includes('报告配置'), '旧叫法「报告配置」不再出现');
});

check('质控规则：页签改名并使用场景下拉标记（事前 / 事中 / 事末），不影响执行', () => {
  T.verifySeed();
  T.setCfgTab('check');
  const listHtml = T.spCfgPanel();
  assert.ok(listHtml.includes('质控规则配置') || listHtml.includes('质控规则'), '面板标题用新名称');
  assert.ok(!listHtml.includes('事中核验规则库'), '页面不再出现旧页签名');
  assert.ok(listHtml.includes('<th style="width:66px">使用场景</th>'), '规则列表展示使用场景列');
  assert.ok(listHtml.includes('>事中</span>'), '旧规则默认标记为事中');

  assert.deepEqual(Array.from(T.verifyScenes()).map(x => x.v), ['事前', '事中', '事末'], '使用场景选项依次为事前、事中、事末');
  const defaultHtml = T.verifyFormBody({ id: 'VR-X', name: 'x', type: 'empty', field: 'lastfu', level: '警告', message: 'm', on: true });
  const defaultOpts = defaultHtml.match(/id="spvf_scene"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(defaultOpts, '规则表单有使用场景下拉');
  assert.deepEqual((defaultOpts[1].match(/<option[^>]*>[^<]*<\/option>/g) || []).map(x => x.replace(/<[^>]+>/g, '')), ['事前', '事中', '事末'], '下拉只提供三种场景');
  assert.ok(/id="spvf_scene"[^>]*>[\s\S]*?<option value="事中" selected>事中<\/option>/.test(defaultHtml), '未指定场景默认选中事中');
  const preHtml = T.verifyFormBody({ id: 'VR-X', name: 'x', type: 'empty', field: 'lastfu', level: '警告', message: 'm', on: true, scene: '事前' });
  assert.ok(/<option value="事前" selected>事前<\/option>/.test(preHtml), '编辑已有场景时回显选中项');

  const oldRule = T.verifyNormalizeRules([{ id: 'VR-OLD', name: '旧规则', type: 'empty', field: 'lastfu', expr: 'lastfu === null', level: '警告', message: 'm', on: true }])[0];
  assert.equal(oldRule.scene, '事中', '缺少场景的旧存档归为中');
  assert.equal(T.verifyNormalizeRules([Object.assign({}, oldRule, { scene: '事末' })])[0].scene, '事末', '已保存场景保留');
  assert.equal(T.verifyNormalizeRules([Object.assign({}, oldRule, { scene: '其他' })])[0].scene, '事中', '非法场景回落默认值');

  /* 表单真实回读并保存：把下拉切到事末，场景随规则落盘 */
  const d = T.verifyNormalizeRules([{ id: 'VR-003', name: '场景标记测试', type: 'empty', field: 'lastfu', expr: 'lastfu === null', level: '警告', message: '仅测试', on: true }])[0];
  document.getElementById('pageContainer').innerHTML = '<div class="sp-form-grid">' + T.verifyFormBody(d) + '</div>';
  const sceneSel = document.getElementById('spvf_scene');
  Array.from(sceneSel.options).forEach(o => o.removeAttribute('selected'));
  const lastOpt = Array.from(sceneSel.options).find(o => o.value === '事末');
  lastOpt.selected = true;
  lastOpt.setAttribute('selected', '');
  window._spVerifyFormSave(false);
  const saved = T._verifyRules().find(r => r.id === 'VR-003');
  assert.ok(saved, '新规则保存成功');
  assert.equal(saved.scene, '事末', '保存后使用场景为事末');
  const stored = JSON.parse(store.get('jx.sp.meta.v1'));
  assert.equal(stored.verifyRules.find(r => r.id === 'VR-003').scene, '事末', '使用场景随配置持久化');
  assert.equal(T.verifyFormRead().scene, '事末', '再次回读仍是事末');

  /* 仅作标记：同一规则换成任何场景，命中结果完全相同；校验不要求场景参与 */
  const base = T._verifyRules().find(r => r.id === 'VR-001');
  const hitsByScene = ['事前', '事中', '事末'].map(s => T.verifyRun([Object.assign({}, base, { scene: s })], T.tumorEvents()).map(h => h.eventId + '|' + h.ruleId + '|' + h.current).join(','));
  assert.ok(hitsByScene[0].length > 0, '规则本身可命中');
  assert.equal(hitsByScene[0], hitsByScene[1], '事前与事中命中一致');
  assert.equal(hitsByScene[1], hitsByScene[2], '事中与事末命中一致');
  T.verifySeed();
});

check('核验规则：逻辑校验按表达式判定，数值范围只管有值越界', () => {
  T.verifySeed();
  const rules = T._verifyRules();
  const vr1 = rules.find(r => r.id === 'VR-001');
  assert.equal(vr1.type, 'empty', '种子里有一条逻辑校验');
  assert.equal(vr1.expr, 'lastfu === null', '种子判空迁移为表达式');
  const hits = T.verifyRun([vr1], T.tumorEvents());
  assert.ok(hits.length >= 1, '缺末次随访日期的瘤例应命中');
  assert.ok(hits.every(h => h.current === '表达式成立'), '命中说明写表达式成立');
  const drafts = window.spVerifyMakeEvents({ existing: [], rules: [vr1] });
  assert.ok(drafts.events.length >= 1);
  assert.ok(drafts.events[0].description.includes('lastfu === null'), '事件描述带逻辑校验表达式');
  /* 数值范围：有值越界才命中，空值不在这里报 */
  const wide = { id: 'VN', name: '年龄范围', type: 'range', field: 'age', min: '0', max: '200', level: '警告', on: true };
  assert.equal(T.verifyRun([wide], T.tumorEvents()).length, 0, '都在范围内则不命中');
  const narrow = Object.assign({}, wide, { min: '0', max: '40' });
  const out = T.verifyRun([narrow], T.tumorEvents());
  assert.ok(out.length > 0, '超出范围命中');
  assert.ok(out.every(h => !/未记录/.test(h.current)), '空值不会被数值范围报出来');
});

