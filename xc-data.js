/* ============================================================================
 * xc-data.js — 筛查中心 · 数据层（window.XC）
 *
 * 落地《肿瘤筛查高危评估与阳性闭环管理_产品方案_001.docx》。
 * 60 个功能点按 4 个任务型页面组织，本条链路的唯一关联键是 MPI_ID：
 *
 *   居民筛查登记(D) → 高危因素评估(A) → 检查结果 / AI 判读(B) → 人工审核(B9)
 *        ├─ 审核不通过 → 仅标记状态（分支待业务方定义，不做自动动作）
 *        └─ 审核通过且阳性 → 转诊 → 确诊追踪 → 闭环状态(C)
 *
 * 约定（与 qc-center-shell.js 一致）：
 *   · 样式前缀 xc-，数据存 localStorage（jx.xc.db.v1），原型阶段无后端；
 *   · QCC 只当组件库用（E/badge/page/modal/confirm/toast/store），不带质控中心的
 *     「处理人」身份与通知铃铛——筛查链路按方案第三章的五类角色各干各的；
 *   · 原文未定义的枚举/口径一律按方案第八章「待澄清假设」标注，界面显示「口径待确认」，
 *     不擅自设计自动化规则。
 * ========================================================================== */
(function () {
  'use strict';
  var LS_DB = 'jx.xc.db.v1';
  var LS_SEQ = 'jx.xc.seq.v1';
  var VERSION = 2;
  var XC = window.XC = {};

  function E(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  XC.E = E;
  function storeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storeSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  XC.store = { get: storeGet, set: storeSet };

  /* ---------------- 日期工具 ---------------- */
  function pad(n) { return String(n).length < 2 ? '0' + n : String(n); }
  function dayStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nowStr(d) { d = d || new Date(); return dayStr(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function shift(days, h) {
    var d = new Date();
    d.setDate(d.getDate() + (days || 0));
    if (h != null) { d.setHours(h); d.setMinutes(0, 0, 0); }
    return d;
  }
  function stamp(days, h) { return nowStr(shift(days, h == null ? 9 : h)); }
  function parseT(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), 0, 0);
  }
  function diffDays(a, b) {
    var ta = parseT(a), tb = parseT(b);
    if (!ta || !tb) return null;
    return Math.round((tb.getTime() - ta.getTime()) / 86400000);
  }
  function ageOf(birth) {
    var b = parseT(birth);
    if (!b) return null;
    var n = new Date();
    var a = n.getFullYear() - b.getFullYear();
    var m = n.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && n.getDate() < b.getDate())) a--;
    return a;
  }
  XC.dayStr = dayStr;
  XC.nowStr = nowStr;
  XC.parseT = parseT;

  /* ---------------- 枚举与字典 ----------------
     带 ASSUME 标记的，是原文未定义、按方案第八章假设处理的口径。 */
  var XC_ASSUME = true;
  var DICT = XC.DICT = {
    projects: ['城乡居民大肠癌筛查', '女性乳腺癌筛查', '肺癌低剂量螺旋CT筛查', '宫颈癌筛查', '上消化道癌筛查'],
    cancers: ['肺癌', '结直肠癌', '乳腺癌', '宫颈癌', '胃癌', '食管癌', '肝癌', '前列腺癌'],
    institutions: [
      { id: 'ORG-NC-01', name: '江西省人民医院', county: '南昌市东湖区' },
      { id: 'ORG-NC-02', name: '南昌市第一医院', county: '南昌市西湖区' },
      { id: 'ORG-NC-03', name: '南昌县疾病预防控制中心', county: '南昌市南昌县' },
      { id: 'ORG-NC-04', name: '新建区人民医院', county: '南昌市新建区' },
      { id: 'ORG-GZ-01', name: '赣州市人民医院', county: '赣州市章贡区' },
      { id: 'ORG-JJ-01', name: '九江市中医医院', county: '九江市浔阳区' },
      { id: 'ORG-JX-01', name: '江西省肿瘤医院', county: '南昌市青山湖区' }
    ],
    /* D6 地区筛选：按设区市 + 县级行政区（原型只列常用值） */
    regions: ['南昌市东湖区', '南昌市西湖区', '南昌市青云谱区', '南昌市青山湖区', '南昌市新建区', '南昌市南昌县',
      '赣州市章贡区', '赣州市南康区', '九江市浔阳区', '上饶市信州区', '宜春市袁州区', '抚州市临川区'],
    /* 参与状态：原文只给出「已退出」「已完成」两个示例，其余为假设值（第八章假设 5） */
    statuses: [
      { v: '待登记', assume: false }, { v: '已登记', assume: false }, { v: '评估中', assume: true },
      { v: '待检查', assume: true }, { v: '检查中', assume: true }, { v: '待审核', assume: true },
      { v: '转诊中', assume: true }, { v: '已退出', assume: false }, { v: '已完成', assume: false }
    ],
    /* 结论三态：评估结论 / 判定结果共用（风险标识三态渲染） */
    outcomes: ['评估中', '非高危', '高危'],
    /* 评估维度 A3 / 评估方式 A4 */
    evalDims: ['吸烟史', '饮酒史', '家族史', '职业暴露', '饮食习惯', '慢性感染', 'BMI', '生育哺乳史'],
    evalMethods: ['问卷自填', '问卷调查', '体检指标', '实验室检测', 'AI辅诊'],
    /* 检查类型 B3 / AI 判读 B6 */
    examTypes: ['低剂量CT', '肠镜', '乳腺钼靶', '乳腺超声', '宫颈TCT+HPV', '胃镜', '肝脏超声', '肿瘤标志物'],
    aiResults: ['阴性', '阳性', '可疑阳性', '无法判读'],
    auditResults: ['待审核', '通过', '不通过'],
    /* 转诊状态 C3：原文只给出「未闭环 / 已闭环」，细分阶段为假设值（第八章假设 10） */
    referralStatuses: [
      { v: '待转诊', assume: true }, { v: '已转诊待就诊', assume: true },
      { v: '已就诊待确诊', assume: true }, { v: '已确诊随访中', assume: true },
      { v: '已排除', assume: true }, { v: '失访', assume: true }
    ],
    referralClose: ['未闭环', '已闭环'],
    /* C1 原文给出的字段 */
    furtherCheck: ['已去', '未去', '不详'],
    diagResults: ['恶性肿瘤', '良性病变', '未见异常', '待定'],
    tumorReg: ['已登记', '未登记', '不适用'],
    dataSources: [
      { v: '居民自主登记', assume: false }, { v: '社区/乡镇卫生院代录', assume: false },
      { v: '筛查项目批次导入', assume: true }, { v: 'HIS/基层卫生系统对接', assume: true }
    ],
    ageGroups: ['<40岁', '40-49岁', '50-59岁', '60-69岁', '≥70岁'],
    genders: ['男', '女']
  };
  function dictOf(key) {
    return (DICT[key] || []).map(function (x) { return typeof x === 'object' ? x.v : x; });
  }
  XC.dictOf = dictOf;

  function instName(id) {
    var i = DICT.institutions.filter(function (x) { return x.id === id; })[0];
    return i ? i.name : (id || '—');
  }
  XC.instName = instName;
  function ageGroupOf(age) {
    if (age == null) return '—';
    if (age < 40) return '<40岁';
    if (age < 50) return '40-49岁';
    if (age < 60) return '50-59岁';
    if (age < 70) return '60-69岁';
    return '≥70岁';
  }
  XC.ageGroupOf = ageGroupOf;

  /* ---------------- 种子数据 ---------------- */
  /* 姓名/身份证为虚构；MPI_ID 是唯一关联键（方案 2.5）。 */
  var SEED = [
    { mpi: 'MPI-NC-20261021', name: '刘桂英', sex: '女', birth: '1961-05-12', project: '城乡居民大肠癌筛查',
      cancer: '结直肠癌', org: 'ORG-NC-03', region: '南昌市青山湖区', source: '社区/乡镇卫生院代录',
      regAt: stamp(-62, 9), status: '已登记', level: '高危', outcome: '高危',
      eval: { dim: '家族史', method: '问卷调查', raw: '一级亲属结直肠癌 2 例', score: 8, by: '社区·李敏', at: stamp(-60, 10) },
      exam: { type: '肠镜', org: 'ORG-NC-01', at: stamp(-40, 9), ai: '阳性', aiAt: stamp(-40, 16), aiNote: 'AI 提示乙状结肠隆起型病变，建议病理活检',
        audit: '通过', auditor: '审核医生·周宁', auditAt: stamp(-38, 10), opinion: '复核影像与报告一致，同意 AI 结论' },
      ref: { organ: 'ORG-NC-01', org: 'ORG-NC-01', status: '已确诊随访中', positive: '是', further: '已去',
        diagDate: stamp(-20, 9), result: '恶性肿瘤', reg: '已登记', close: '已闭环', at: stamp(-30, 10),
        steps: [ { t: stamp(-30, 10), st: '待转诊', by: '随访人员·陈晓', note: '审核通过且阳性，由系统生成待转诊' },
          { t: stamp(-27, 9), st: '已转诊待就诊', by: '随访人员·陈晓', note: '转诊至 ' + '江西省人民医院' },
          { t: stamp(-21, 10), st: '已就诊待确诊', by: '随访人员·陈晓', note: '患者已就诊，等待病理结果' },
          { t: stamp(-19, 9), st: '已确诊随访中', by: '随访人员·张岚', note: '确诊结直肠癌，已推送肿瘤登记' },
          { t: stamp(-18, 16), st: '已确诊随访中', by: '随访人员·张岚', note: '闭环：已完成进一步检查并纳入登记（标记为已闭环）' } ] }
    },
    { mpi: 'MPI-NC-20261105', name: '王德福', sex: '男', birth: '1958-03-02', project: '肺癌低剂量螺旋CT筛查',
      cancer: '肺癌', org: 'ORG-NC-02', region: '南昌市西湖区', source: '居民自主登记',
      regAt: stamp(-48, 10), status: '转诊中', level: '高危', outcome: '高危',
      eval: { dim: '吸烟史', method: '问卷自填', raw: '吸烟 40 年，20 支/日', score: 9, by: '系统自动', at: stamp(-47, 9) },
      exam: { type: '低剂量CT', org: 'ORG-NC-02', at: stamp(-34, 14), ai: '阳性', aiAt: stamp(-34, 15), aiNote: 'AI 提示左上肺结节 12mm，恶性征象',
        audit: '通过', auditor: '审核医生·周宁', auditAt: stamp(-33, 9), opinion: '同意转诊呼吸科进一步检查' },
      ref: { organ: 'ORG-NC-01', org: 'ORG-NC-01', status: '已转诊待就诊', positive: '是', further: '未去',
        diagDate: '', result: '待定', reg: '不适用', close: '未闭环', at: stamp(-31, 9),
        steps: [ { t: stamp(-31, 9), st: '待转诊', by: '随访人员·陈晓', note: '审核通过且阳性' },
          { t: stamp(-28, 10), st: '已转诊待就诊', by: '随访人员·陈晓', note: '转诊至江西省肿瘤医院，已电话通知' } ] }
    },
    { mpi: 'MPI-GZ-20260919', name: '陈玉兰', sex: '女', birth: '1972-08-19', project: '女性乳腺癌筛查',
      cancer: '乳腺癌', org: 'ORG-GZ-01', region: '赣州市章贡区', source: '筛查项目批次导入',
      regAt: stamp(-88, 9), status: '已完成', level: '非高危', outcome: '非高危',
      eval: { dim: '生育哺乳史', method: '问卷调查', raw: '无哺乳史，初产 32 岁', score: 2, by: '社区·李敏', at: stamp(-86, 11) },
      exam: { type: '乳腺超声', org: 'ORG-GZ-01', at: stamp(-80, 9), ai: '阴性', aiAt: stamp(-80, 11), aiNote: 'AI 判读 BI-RADS 2 类',
        audit: '通过', auditor: '审核医生·吴凡', auditAt: stamp(-79, 10), opinion: '建议年度复查' },
      ref: null },
    { mpi: 'MPI-NC-20261002', name: '赵国强', sex: '男', birth: '1966-12-30', project: '上消化道癌筛查',
      cancer: '胃癌', org: 'ORG-NC-04', region: '南昌市新建区', source: 'HIS/基层卫生系统对接',
      regAt: stamp(-55, 8), status: '评估中', level: '评估中', outcome: '评估中',
      eval: null, exam: null, ref: null,
      evalTask: { dim: '饮食习惯', method: '问卷调查', raw: '长期高盐饮食，每周腌制食品 5 次' } },
    { mpi: 'MPI-JJ-20261201', name: '孙丽华', sex: '女', birth: '1980-01-25', project: '宫颈癌筛查',
      cancer: '宫颈癌', org: 'ORG-JJ-01', region: '九江市浔阳区', source: '居民自主登记',
      regAt: stamp(-6, 10), status: '待检查', level: '高危', outcome: '高危',
      eval: { dim: '慢性感染', method: '实验室检测', raw: 'HPV16 阳性持续 2 年', score: 7, by: '系统自动', at: stamp(-5, 15) },
      exam: null, ref: null },
    { mpi: 'MPI-NC-20261203', name: '周建军', sex: '男', birth: '1955-07-07', project: '城乡居民大肠癌筛查',
      cancer: '结直肠癌', org: 'ORG-NC-01', region: '南昌市东湖区', source: '社区/乡镇卫生院代录',
      regAt: stamp(-4, 9), status: '待审核', level: '高危', outcome: '高危',
      eval: { dim: 'BMI', method: '体检指标', raw: 'BMI 29.1，腹型肥胖', score: 6, by: '体检中心·何磊', at: stamp(-3, 10) },
      exam: { type: '肠镜', org: 'ORG-NC-01', at: stamp(-2, 9), ai: '阳性', aiAt: stamp(-2, 15), aiNote: 'AI 提示升结肠 8mm 息肉，建议切除活检',
        audit: '待审核', auditor: '', auditAt: '', opinion: '' },
      ref: null },
    { mpi: 'MPI-NC-20261204', name: '吴婷', sex: '女', birth: '1975-04-16', project: '女性乳腺癌筛查',
      cancer: '乳腺癌', org: 'ORG-NC-02', region: '南昌市青云谱区', source: '居民自主登记',
      regAt: stamp(-3, 14), status: '已完成', level: '非高危', outcome: '非高危',
      eval: { dim: '家族史', method: '问卷自填', raw: '无乳腺癌家族史', score: 1, by: '系统自动', at: stamp(-3, 15) },
      exam: { type: '乳腺钼靶', org: 'ORG-NC-02', at: stamp(-1, 9), ai: '可疑阳性', aiAt: stamp(-1, 14), aiNote: 'AI 提示右乳结构扭曲，BI-RADS 4a',
        audit: '不通过', auditor: '审核医生·吴凡', auditAt: stamp(0, 9), opinion: '影像清晰度不足，AI 结论需重新检查后判定（分支待业务方定义）' },
      ref: null },
    { mpi: 'MPI-NC-20261108', name: '郑海燕', sex: '女', birth: '1959-11-11', project: '女性乳腺癌筛查',
      cancer: '乳腺癌', org: 'ORG-NC-02', region: '南昌市青山湖区', source: '筛查项目批次导入',
      regAt: stamp(-42, 9), status: '转诊中', level: '高危', outcome: '高危',
      eval: { dim: '生育哺乳史', method: '问卷调查', raw: '一级亲属乳腺癌 1 例', score: 7, by: '社区·李敏', at: stamp(-41, 10) },
      exam: { type: '乳腺钼靶', org: 'ORG-NC-02', at: stamp(-25, 9), ai: '阳性', aiAt: stamp(-25, 13), aiNote: 'AI 提示左乳肿块 18mm，BI-RADS 5',
        audit: '通过', auditor: '审核医生·吴凡', auditAt: stamp(-24, 10), opinion: '同意转诊乳腺外科' },
      ref: { organ: 'ORG-NC-02', org: 'ORG-NC-01', status: '已就诊待确诊', positive: '是', further: '已去',
        diagDate: '', result: '待定', reg: '不适用', close: '未闭环', at: stamp(-22, 9),
        steps: [ { t: stamp(-22, 9), st: '待转诊', by: '随访人员·陈晓', note: '审核通过且阳性' },
          { t: stamp(-20, 10), st: '已转诊待就诊', by: '随访人员·陈晓', note: '转诊至江西省肿瘤医院' },
          { t: stamp(-12, 10), st: '已就诊待确诊', by: '随访人员·陈晓', note: '已就诊，等待穿刺病理' } ] }
    },
    { mpi: 'MPI-NC-20261015', name: '马志强', sex: '男', birth: '1963-02-08', project: '肺癌低剂量螺旋CT筛查',
      cancer: '肺癌', org: 'ORG-NC-04', region: '南昌市新建区', source: 'HIS/基层卫生系统对接',
      regAt: stamp(-70, 9), status: '已退出', level: '非高危', outcome: '非高危',
      eval: { dim: '职业暴露', method: '问卷自填', raw: '有粉尘接触史 5 年', score: 3, by: '系统自动', at: stamp(-68, 10) },
      exam: { type: '低剂量CT', org: 'ORG-NC-04', at: stamp(-60, 9), ai: '阴性', aiAt: stamp(-60, 10), aiNote: 'AI 未发现可疑结节',
        audit: '通过', auditor: '审核医生·周宁', auditAt: stamp(-59, 9), opinion: '同意' },
      ref: null },
    { mpi: 'MPI-GZ-20261120', name: '何建平', sex: '男', birth: '1949-09-03', project: '上消化道癌筛查',
      cancer: '食管癌', org: 'ORG-GZ-01', region: '赣州市南康区', source: '社区/乡镇卫生院代录',
      regAt: stamp(-36, 9), status: '转诊中', level: '高危', outcome: '高危',
      eval: { dim: '饮酒史', method: '问卷自填', raw: '饮酒 30 年，300ml/日，合并吸烟', score: 10, by: '系统自动', at: stamp(-35, 9) },
      exam: { type: '胃镜', org: 'ORG-GZ-01', at: stamp(-24, 9), ai: '阳性', aiAt: stamp(-24, 15), aiNote: 'AI 提示食管中段黏膜粗糙、进展期癌可能',
        audit: '通过', auditor: '审核医生·吴凡', auditAt: stamp(-23, 9), opinion: '同意转诊' },
      ref: { organ: 'ORG-GZ-01', org: 'ORG-GZ-01', status: '已转诊待就诊', positive: '是', further: '不详',
        diagDate: '', result: '待定', reg: '不适用', close: '未闭环', at: stamp(-21, 9),
        steps: [ { t: stamp(-21, 9), st: '待转诊', by: '随访人员·张岚', note: '审核通过且阳性' },
          { t: stamp(-15, 9), st: '已转诊待就诊', by: '随访人员·张岚', note: '转诊至赣州市人民医院，联系家属未接通' } ] }
    },
    { mpi: 'MPI-NC-20261205', name: '杨秀珍', sex: '女', birth: '1970-06-21', project: '宫颈癌筛查',
      cancer: '宫颈癌', org: 'ORG-NC-03', region: '南昌市南昌县', source: '居民自主登记',
      regAt: stamp(-2, 10), status: '已登记', level: '评估中', outcome: '评估中',
      eval: null, exam: null, ref: null,
      evalTask: { dim: '慢性感染', method: '实验室检测', raw: 'TCT 提示 ASC-US' } },
    { mpi: 'MPI-NC-20261130', name: '黄立新', sex: '男', birth: '1968-10-10', project: '城乡居民大肠癌筛查',
      cancer: '结直肠癌', org: 'ORG-NC-01', region: '南昌市东湖区', source: '居民自主登记',
      regAt: stamp(-9, 11), status: '待检查', level: '非高危', outcome: '非高危',
      eval: { dim: '家族史', method: '问卷调查', raw: '无家族史', score: 1, by: '社区·李敏', at: stamp(-8, 9) },
      exam: null, ref: null },
    { mpi: 'MPI-JJ-20261110', name: '罗国庆', sex: '男', birth: '1957-01-16', project: '肺癌低剂量螺旋CT筛查',
      cancer: '肺癌', org: 'ORG-JJ-01', region: '九江市浔阳区', source: '筛查项目批次导入',
      regAt: stamp(-28, 9), status: '已完成', level: '非高危', outcome: '非高危',
      eval: { dim: '吸烟史', method: '问卷自填', raw: '吸烟 15 年，已戒烟 10 年', score: 4, by: '系统自动', at: stamp(-27, 10) },
      exam: { type: '低剂量CT', org: 'ORG-JJ-01', at: stamp(-20, 9), ai: '阴性', aiAt: stamp(-20, 11), aiNote: 'AI 判读未见异常',
        audit: '通过', auditor: '审核医生·周宁', auditAt: stamp(-19, 10), opinion: '同意' },
      ref: null },
    { mpi: 'MPI-NC-20261112', name: '曾丽君', sex: '女', birth: '1965-03-27', project: '女性乳腺癌筛查',
      cancer: '乳腺癌', org: 'ORG-NC-01', region: '南昌市西湖区', source: '社区/乡镇卫生院代录',
      regAt: stamp(-35, 9), status: '已完成', level: '非高危', outcome: '非高危',
      eval: { dim: 'BMI', method: '体检指标', raw: 'BMI 22.4', score: 0, by: '体检中心·何磊', at: stamp(-34, 10) },
      exam: { type: '乳腺超声', org: 'ORG-NC-01', at: stamp(-28, 9), ai: '阴性', aiAt: stamp(-28, 10), aiNote: 'BI-RADS 1 类',
        audit: '通过', auditor: '审核医生·吴凡', auditAt: stamp(-27, 10), opinion: '同意' },
      ref: null },
    { mpi: 'MPI-NC-20261206', name: '胡明辉', sex: '男', birth: '1979-05-05', project: '上消化道癌筛查',
      cancer: '胃癌', org: 'ORG-NC-04', region: '南昌市新建区', source: '居民自主登记',
      regAt: stamp(-1, 9), status: '已登记', level: '评估中', outcome: '评估中',
      eval: null, exam: null, ref: null,
      evalTask: { dim: '饮食习惯', method: '问卷调查', raw: '胃病史 5 年，HP 阳性' } }
  ];

  /* ---------------- 载入 / 保存 ---------------- */
  function seqInit() {
    var raw = storeGet(LS_SEQ);
    var s = null;
    try { s = raw ? JSON.parse(raw) : null; } catch (e) { s = null; }
    return s || { MPI: 20261206, EV: 0, EX: 0, RF: 0, COR: 0 };
  }
  function seed() {
    var db = { v: VERSION, residents: [], corrections: [], dicts: null, perms: null, apis: null, seq: seqInit(), ui: {} };
    var evNo = 0, exNo = 0, rfNo = 0;
    SEED.forEach(function (r) {
      var row = {
        mpi: r.mpi, name: r.name, sex: r.sex, birth: r.birth, project: r.project, cancer: r.cancer,
        org: r.org, region: r.region, source: r.source, regAt: r.regAt, status: r.status,
        level: r.level, outcome: r.outcome, updatedAt: r.regAt,
        createdBy: '录入员·王蕾', timeline: [ { t: r.regAt, type: '登记', by: '录入员·王蕾', note: '居民筛查登记（' + r.source + '）' } ],
        eval: null, evalTask: r.evalTask || null, exam: null, ref: null
      };
      if (r.eval) {
        evNo++;
        row.eval = {
          id: 'EV-' + r.regAt.slice(0, 4) + '-X' + String(evNo).padStart(3, '0'),
          dim: r.eval.dim, method: r.eval.method, raw: r.eval.raw, score: r.eval.score,
          trigger: r.eval.score >= 5 ? '是' : '否', by: r.eval.by, at: r.eval.at, corrected: false
        };
      }
      if (r.exam) {
        exNo++;
        row.exam = {
          id: 'EX-' + r.regAt.slice(0, 4) + '-X' + String(exNo).padStart(3, '0'),
          type: r.exam.type, org: r.exam.org, at: r.exam.at,
          ai: r.exam.ai, aiAt: r.exam.aiAt, aiNote: r.exam.aiNote,
          audit: r.exam.audit, auditor: r.exam.auditor, auditAt: r.exam.auditAt, opinion: r.exam.opinion
        };
      }
      if (r.ref) {
        rfNo++;
        var steps = (r.ref.steps || []).map(function (s) { return { t: s.t, st: s.st, by: s.by, note: s.note }; });
        row.ref = {
          id: 'RF-' + r.regAt.slice(0, 4) + '-X' + String(rfNo).padStart(3, '0'),
          organ: r.ref.organ, org: r.ref.org, status: r.ref.status, positive: r.ref.positive,
          further: r.ref.further, diagDate: r.ref.diagDate, result: r.ref.result, reg: r.ref.reg,
          close: r.ref.close, createdAt: r.ref.at, updatedAt: r.ref.at,
          steps: steps, diagAt: r.ref.diagDate || ''
        };
      }
      db.residents.push(row);
    });
    db.seq.EV = evNo; db.seq.EX = exNo; db.seq.RF = rfNo;
    return db;
  }

  XC.db = null;
  XC.load = function () {
    var raw = null;
    try { raw = JSON.parse(storeGet(LS_DB) || 'null'); } catch (e) { raw = null; }
    if (!raw || raw.v !== VERSION || !raw.residents) raw = seed();
    XC.db = raw;
    return XC.db;
  };
  XC.save = function () {
    if (!XC.db) return false;
    var ok = storeSet(LS_DB, JSON.stringify(XC.db));
    if (!ok) XC.toast('本地存储写入失败（可能超出配额），本页刷新后改动会丢失', 'error');
    return ok;
  };
  XC.reset = function () {
    try { localStorage.removeItem(LS_DB); } catch (e) {}
    try { localStorage.removeItem(LS_SEQ); } catch (e) {}
    XC.load(); XC.save();
  };
  XC.toast = function (msg, type) {
    if (typeof window.toast === 'function') { try { window.toast(msg, type || 'success'); return; } catch (e) {} }
  };
  /* 序号：原型数据是「历史数据 + 今天新录入」混在一起，所以序号从「已有记录的最大值」续，
     而不是从 0 起——否则新记录编号会和历史编号撞车（MPI 有唯一键校验，会直接拦下新登记）。 */
  function codeOf(prefix, seqKey, y) {
    var max = 0;
    var pat = new RegExp('^' + prefix + '-\\d{4}-(\\d{1,4})$');
    all().forEach(function (r) {
      var picks = [r.mpi];
      ['eval', 'exam', 'ref'].forEach(function (k) { if (r[k] && r[k].id) picks.push(r[k].id); });
      (r.examHistory || []).forEach(function (h) { if (h.id) picks.push(h.id); });
      picks.forEach(function (id) {
        var m = pat.exec(String(id || ''));
        if (m) max = Math.max(max, Number(m[1]));
      });
    });
    (XC.db.corrections || []).forEach(function (c) {
      var m = pat.exec(String(c.id || ''));
      if (m) max = Math.max(max, Number(m[1]));
    });
    max = Math.max(max, XC.db.seq && XC.db.seq[seqKey] || 0);
    XC.db.seq = XC.db.seq || {};
    XC.db.seq[seqKey] = max + 1;
    return prefix + '-' + (y || new Date().getFullYear()) + '-' + String(XC.db.seq[seqKey]).padStart(4, '0');
  }
  XC.codeOf = codeOf;

  /* ---------------- 查询 ---------------- */
  function all() { return (XC.db && XC.db.residents) || []; }
  XC.all = all;
  XC.byMpi = function (mpi) {
    return all().filter(function (r) { return r.mpi === mpi; })[0] || null;
  };
  XC.EV_STATE = { done: 0, processing: 1, waiting: 2, none: 3 };
  XC.evalStage = function (r) {
    if (r.eval) return 'done';
    /* 风险等级存在「计算中 / 未知」的中间态（第八章假设 9）：这里只有「评估中」一种。 */
    if (r.evalTask) return 'processing';
    return 'waiting';
  };
  XC.examState = function (r) {
    if (!r.exam) return 'none';
    if (r.exam.audit === '待审核' || !r.exam.audit) return 'pending';
    if (r.exam.audit === '通过') return 'passed';
    return 'rejected';
  };
  XC.isPositive = function (r) {
    return !!(r && r.exam && (r.exam.ai === '阳性' || r.exam.ai === '可疑阳性'));
  };
  XC.refClosed = function (r) { return !!(r && r.ref && r.ref.close === '已闭环'); };
  XC.closable = function (r) {
    if (!r || !r.ref) return false;
    return r.ref.further === '已去' && r.ref.result === '恶性肿瘤' && r.ref.reg === '已登记' && r.ref.result !== '待定';
  };
  XC.isHit = function (r) {
    if (!XC.isPositive(r) || XC.examState(r) !== 'passed') return false;
    return !XC.refClosed(r);
  };
  XC.openDays = function (r) {
    if (!r || !r.ref) return null;
    var base = r.ref.diagDate || r.ref.createdAt;
    return diffDays(base, nowStr());
  };

  /* D6 地区：登记记录地区 / 检查机构所在地 / 转诊机构所在地，取第一个有值的 */
  XC.regionOf = function (r) {
    return r.region || '';
  };

  function inRange(t, from, to) {
    var x = parseT(t);
    if (!x) return false;
    if (from && x < parseT(from)) return false;
    if (to && x > new Date(parseT(to).getTime() + 86399000)) return false;
    return true;
  }
  XC.inRange = inRange;

  /* 通用筛选：登记记录维度（D4-D8）+ 评估维度/方式（A3/A4）+ 检查类型/机构/时间（B3/B4/B5）+
     转诊状态/机构/确诊时间（C3/C4/C5）。四个页面共用一把尺子，保证跨页数字一致（方案 5.3）。 */
  XC.match = function (r, f) {
    f = f || {};
    if (f.keyword) {
      var kw = String(f.keyword).trim();
      if (kw && (r.name + ' ' + r.mpi).indexOf(kw) < 0) return false;
    }
    if (f.project && r.project !== f.project) return false;
    if (f.cancer && r.cancer !== f.cancer) return false;
    if (f.region && r.region !== f.region) return false;
    if (f.ageGroup && ageGroupOf(ageOf(r.birth)) !== f.ageGroup) return false;
    if (f.gender && r.sex !== f.gender) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.level && (r.outcome || '评估中') !== f.level) return false;
    if (f.dim && (!r.eval || r.eval.dim !== f.dim)) return false;
    if (f.method && (!r.eval || r.eval.method !== f.method)) return false;
    if (f.examType && (!r.exam || r.exam.type !== f.examType)) return false;
    if (f.examOrg && (!r.exam || r.exam.org !== f.examOrg)) return false;
    if ((f.examFrom || f.examTo) && (!r.exam || !inRange(r.exam.at, f.examFrom, f.examTo))) return false;
    if (f.refStatus && (!r.ref || r.ref.status !== f.refStatus)) return false;
    if (f.refOrg && (!r.ref || r.ref.org !== f.refOrg)) return false;
    if ((f.diagFrom || f.diagTo)) {
      if (!r.ref || !r.ref.diagDate) return false;
      if (!inRange(r.ref.diagDate, f.diagFrom, f.diagTo)) return false;
    }
    if ((f.regFrom || f.regTo) && !inRange(r.regAt, f.regFrom, f.regTo)) return false;
    if (f.inst && r.org !== f.inst) return false;
    return true;
  };
  XC.filter = function (f) {
    return all().filter(function (r) { return XC.match(r, f); });
  };

  /* ---------------- 写操作（每次写入都留痕：操作人 + 时间） ---------------- */
  function log(r, type, note) {
    r.timeline = r.timeline || [];
    r.timeline.push({ t: nowStr(), type: type, by: XC.actor(), note: note || '' });
    r.updatedAt = nowStr();
  }
  XC.log = log;
  var ACTOR = '录入员·王蕾';
  XC.actor = function () { return XC.actorName || ACTOR; };
  XC.setActor = function (n) { XC.actorName = n; };

  function touch(r) {
    r.updatedAt = nowStr();
    if (XC.db.ui && XC.db.ui.dirty) return r;
    return r;
  }
  XC.touch = touch;

  /* 自动关联（A9/B10/C10/D13）是后台规则：记录上有 MPI_ID 就自然串起来，
     这里只做「关联失败」提示（第八章假设 1：登记记录缺失时的处理规则待确认）。 */
  XC.orphans = function () {
    var out = [];
    all().forEach(function (r) {
      if (!r.mpi) out.push({ mpi: r.mpi, name: r.name, what: '登记记录缺少 MPI_ID' });
    });
    return out;
  };

  /* D1 / D12：登记 */
  XC.addResident = function (data) {
    data = data || {};
    var name = String(data.name || '').trim();
    if (!name) return { ok: false, msg: '姓名必填' };
    if (!data.sex) return { ok: false, msg: '性别必填' };
    if (!data.birth) return { ok: false, msg: '出生日期必填' };
    var mpi = String(data.mpi || '').trim();
    if (mpi && XC.byMpi(mpi)) return { ok: false, msg: 'MPI_ID ' + mpi + ' 已存在（唯一键查重），请核实是否重复登记' };
    if (!mpi) {
      do {
        mpi = codeOf('MPI', 'MPI');
      } while (XC.byMpi(mpi));
    }
    var r = {
      mpi: mpi, name: name, sex: data.sex, birth: data.birth,
      project: data.project || DICT.projects[0], cancer: data.cancer || '',
      org: data.org || DICT.institutions[0].id, region: data.region || DICT.regions[0],
      source: data.source || DICT.dataSources[0].v, regAt: nowStr(),
      status: data.status || '已登记', level: '评估中', outcome: '评估中', updatedAt: nowStr(),
      createdBy: XC.actor(), timeline: [], eval: null, evalTask: null, exam: null, ref: null
    };
    log(r, '登记', '录入居民筛查登记（' + r.source + '）');
    all().unshift(r);
    XC.save();
    return { ok: true, resident: r };
  };

  XC.updateStatus = function (mpi, status) {
    var r = XC.byMpi(mpi);
    if (!r) return { ok: false, msg: '居民登记记录不存在' };
    if (!status) return { ok: false, msg: '请选择参与状态' };
    if (r.status === status) return { ok: false, msg: '状态未变化' };
    var old = r.status;
    r.status = status;
    log(r, '状态更新', '参与状态：' + old + ' → ' + status);
    XC.save();
    return { ok: true, resident: r };
  };

  /* A1：评估录入（原始值 + 标准化得分 + 是否触发高危判定） */
  XC.suggestScore = function (dim, method, raw) {
    var base = { '吸烟史': 7, '饮酒史': 6, '家族史': 6, '职业暴露': 4, '饮食习惯': 4,
      '慢性感染': 6, 'BMI': 3, '生育哺乳史': 3 }[dim] || 2;
    var bonus = /阳性|癌|转移|2\s*年|40|30 年/.test(String(raw || '')) ? 2 : 0;
    if (method === '实验室检测' || method === 'AI辅诊') bonus += 1;
    return Math.min(10, base + bonus);
  };
  XC.addEval = function (mpi, data) {
    var r = XC.byMpi(mpi);
    if (!r) return { ok: false, msg: '居民登记记录不存在' };
    if (r.eval) return { ok: false, msg: '该居民已有评估结果，修正请走「修正记录」' };
    if (!data.dim) return { ok: false, msg: '评估维度必填' };
    if (!data.method) return { ok: false, msg: '评估方式必填' };
    var score = Number(data.score);
    if (isNaN(score) || score < 0 || score > 10) return { ok: false, msg: '标准化得分需为 0-10 的数字' };
    var ev = {
      id: codeOf('EV', 'EV'), dim: data.dim, method: data.method, raw: String(data.raw || ''),
      score: score, trigger: score >= 5 ? '是' : '否', by: data.by || XC.actor(), at: nowStr(), corrected: false
    };
    r.eval = ev;
    r.evalTask = null;
    r.outcome = ev.trigger === '是' ? '高危' : '非高危';
    r.level = r.outcome;
    if (r.status === '已登记' || r.status === '评估中') r.status = ev.trigger === '是' ? '待检查' : '已完成';
    log(r, '评估' + (r.correctedOnce ? '（修正）' : ''), ev.dim + ' / ' + ev.method + '，得分 ' + score + '，' + (ev.trigger === '是' ? '触发高危判定' : '未触发高危判定'));
    XC.save();
    return { ok: true, resident: r, evalRec: ev };
  };

  /* A8：修正采用「新增修正记录」模式——原记录保留并标记已修正，不做覆盖式编辑 */
  XC.correctEval = function (mpi, data) {
    var r = XC.byMpi(mpi);
    if (!r || !r.eval) return { ok: false, msg: '该居民暂无评估结果' };
    if (!data.reason || !String(data.reason).trim()) return { ok: false, msg: '修正原因必填' };
    var score = Number(data.score);
    if (isNaN(score) || score < 0 || score > 10) return { ok: false, msg: '标准化得分需为 0-10 的数字' };
    var before = r.eval;
    var after = {
      id: codeOf('EV', 'EV'), dim: data.dim || before.dim, method: data.method || before.method,
      raw: data.raw != null ? String(data.raw) : before.raw, score: score,
      trigger: score >= 5 ? '是' : '否', by: XC.actor(), at: nowStr(), corrected: false
    };
    before.corrected = true;
    before.correctedAt = nowStr();
    before.supersededBy = after.id;
    XC.db.corrections = XC.db.corrections || [];
    XC.db.corrections.unshift({
      id: codeOf('COR', 'COR'), mpi: mpi, evalId: before.id, afterId: after.id,
      before: { dim: before.dim, method: before.method, raw: before.raw, score: before.score, trigger: before.trigger },
      after: { dim: after.dim, method: after.method, raw: after.raw, score: after.score, trigger: after.trigger },
      reason: String(data.reason).trim(), by: XC.actor(), at: nowStr()
    });
    r.eval = after;
    r.correctedOnce = true;
    r.outcome = after.trigger === '是' ? '高危' : '非高危';
    r.level = r.outcome;
    log(r, '评估修正', '原因：' + String(data.reason).trim() + '；得分 ' + before.score + ' → ' + after.score + '（原记录保留并标记已修正）');
    XC.save();
    return { ok: true, resident: r, evalRec: after };
  };

  /* B1：检查结果录入（含 AI 判读） */
  XC.addExam = function (mpi, data) {
    var r = XC.byMpi(mpi);
    if (!r) return { ok: false, msg: '居民登记记录不存在' };
    if (!data.type) return { ok: false, msg: '检查类型必填' };
    if (!data.at) return { ok: false, msg: '检查时间必填' };
    if (!data.ai) return { ok: false, msg: 'AI 判读结果必填' };
    var old = r.exam;
    if (old) {
      /* 复检：原检查记录保留在检查历史里，审核状态从「待审核」重新起算 */
      r.examHistory = r.examHistory || [];
      r.examHistory.unshift(old);
      log(r, '复检', '原检查记录 ' + old.id + '（' + old.type + '，AI ' + old.ai + '，审核 ' + old.audit + '）归档为历史');
    }
    r.exam = {
      id: codeOf('EX', 'EX'), type: data.type, org: data.org || r.org, at: data.at,
      ai: data.ai, aiAt: nowStr(), aiNote: String(data.aiNote || ''),
      audit: '待审核', auditor: '', auditAt: '', opinion: ''
    };
    r.status = '待审核';
    if (r.outcome === '评估中') { r.outcome = '非高危'; r.level = '非高危'; }
    log(r, '检查', r.exam.type + ' @ ' + instName(r.exam.org) + '，AI 判读：' + r.exam.ai);
    XC.save();
    return { ok: true, resident: r };
  };

  /* B9：审核（通过 / 不通过 + 审核意见）。审核通过且阳性 → 自动生成待转诊病例（C1 起点）。
     审核不通过只标记状态，不做自动动作（第八章假设 3）。 */
  XC.auditExam = function (mpi, result, opinion) {
    var r = XC.byMpi(mpi);
    if (!r || !r.exam) return { ok: false, msg: '该居民暂无检查结果' };
    if (result !== '通过' && result !== '不通过') return { ok: false, msg: '请选择审核结论' };
    if (!opinion || !String(opinion).trim()) return { ok: false, msg: '审核意见必填' };
    var oldAudit = r.exam.audit;
    r.exam.audit = result;
    r.exam.auditor = XC.actor();
    r.exam.auditAt = nowStr();
    r.exam.opinion = String(opinion).trim();
    log(r, '审核', '审核结论：' + result + '；意见：' + r.exam.opinion);
    var created = false;
    if (result === '通过' && XC.isPositive(r)) {
      if (!r.ref) {
        r.ref = {
          id: codeOf('RF', 'RF'), organ: r.exam.org, org: r.exam.org, status: '待转诊',
          positive: '是', further: '未去', diagDate: '', result: '待定', reg: '不适用',
          close: '未闭环', createdAt: nowStr(), updatedAt: nowStr(), diagAt: '',
          steps: [ { t: nowStr(), st: '待转诊', by: '系统自动', note: '审核通过且阳性，由系统生成待转诊（自动关联 C10）' } ]
        };
        created = true;
        log(r, '生成转诊', '审核通过且阳性 → 生成转诊病例 ' + r.ref.id);
      } else if (r.ref.close !== '已闭环' && r.ref.status === '已排除') {
        r.ref.status = '待转诊';
        r.ref.steps.push({ t: nowStr(), st: '待转诊', by: '系统自动', note: '复检审核通过且阳性，重新进入待转诊' });
      }
    }
    /* 登记参与状态跟着链路走：有未闭环转诊 → 转诊中；审核通过但阴性 → 已完成；
       审核不通过只标记状态，不触发任何后续自动动作（第八章假设 3）。 */
    if (r.ref) {
      if (r.ref.close === '已闭环') r.status = '已完成';
      else if (result === '通过') r.status = '转诊中';
    } else if (result === '通过') {
      r.status = '已完成';
    } else if (result === '不通过' && oldAudit === '待审核') {
      r.status = '待审核';
    }
    XC.save();
    return { ok: true, resident: r, created: created };
  };

  /* C1：转诊信息登记 + C9：更新闭环状态（每次变更强制记录操作人 + 时间） */
  XC.STATUS_RULE = {
    '待转诊': { need: [], close: false },
    '已转诊待就诊': { need: ['org'], close: false },
    '已就诊待确诊': { need: ['org'], close: false },
    '已确诊随访中': { need: ['org', 'diagDate', 'result'], close: false },
    '已排除': { need: ['org'], close: false },
    '失访': { need: [], close: false }
  };
  XC.updateReferral = function (mpi, data) {
    var r = XC.byMpi(mpi);
    if (!r || !r.ref) return { ok: false, msg: '该居民没有转诊病例' };
    data = data || {};
    var status = data.status || r.ref.status;
    var rule = XC.STATUS_RULE[status];
    if (!rule) return { ok: false, msg: '闭环状态取值不在已确认枚举内' };
    var ref = r.ref;
    var merged = {
      org: data.org != null && data.org !== '' ? data.org : ref.org,
      diagDate: data.diagDate != null && data.diagDate !== '' ? data.diagDate : ref.diagDate,
      result: data.result != null && data.result !== '' ? data.result : ref.result
    };
    if (rule.need.indexOf('org') >= 0 && !merged.org) return { ok: false, msg: '当前阶段必须选择转诊机构（从机构字典下拉选择）' };
    if (rule.need.indexOf('diagDate') >= 0 && !merged.diagDate) return { ok: false, msg: '当前阶段必须填写确诊时间' };
    if (rule.need.indexOf('result') >= 0 && (!merged.result || merged.result === '待定')) return { ok: false, msg: '当前阶段必须选择确诊结果' };
    var closeFlag = data.close === '已闭环' ? true : false;
    if (closeFlag) {
      /* 闭环门槛：进一步检查已去 + 确诊恶性肿瘤 + 已登记，三者缺一不可 */
      var further = data.further != null && data.further !== '' ? data.further : ref.further;
      var reg = data.reg != null && data.reg !== '' ? data.reg : ref.reg;
      if (further !== '已去' || merged.result !== '恶性肿瘤' || reg !== '已登记') {
        return { ok: false, msg: '闭环前置条件未满足：需「是否完成进一步检查=已去」「确诊结果=恶性肿瘤」「是否肿瘤登记=已登记」' };
      }
    }
    var changes = [];
    if (merged.org !== ref.org) { changes.push('转诊机构 ' + (instName(ref.org)) + ' → ' + instName(merged.org)); ref.org = merged.org; }
    if (data.further != null && data.further !== ref.further) { changes.push('进一步检查 ' + ref.further + ' → ' + data.further); ref.further = data.further; }
    if (merged.diagDate !== ref.diagDate) { changes.push('确诊时间 ' + (ref.diagDate || '—') + ' → ' + merged.diagDate); ref.diagDate = merged.diagDate; ref.diagAt = merged.diagDate; }
    if (merged.result !== ref.result) { changes.push('确诊结果 ' + ref.result + ' → ' + merged.result); ref.result = merged.result; }
    if (data.reg != null && data.reg !== ref.reg) { changes.push('肿瘤登记 ' + ref.reg + ' → ' + data.reg); ref.reg = data.reg; }
    var newClose = closeFlag ? '已闭环' : '未闭环';
    if (newClose !== ref.close) changes.push('闭环 ' + ref.close + ' → ' + newClose);
    ref.close = newClose;
    if (data.positive != null && data.positive !== ref.positive) ref.positive = data.positive;
    if (status !== ref.status) {
      changes.push('阶段 ' + ref.status + ' → ' + status);
      ref.status = status;
    }
    ref.updatedAt = nowStr();
    ref.steps.push({ t: nowStr(), st: ref.status, by: XC.actor(), note: (changes.length ? changes.join('；') : '更新转诊信息') + (data.note ? '；' + data.note : '') });
    log(r, '转诊更新', ref.status + ' · ' + (changes.join('；') || '信息更新'));
    if (ref.close === '已闭环') r.status = '已完成';
    else r.status = '转诊中';
    XC.save();
    return { ok: true, resident: r };
  };

  /* ---------------- 统计（口径统一从 XC.STAT 走，导出与图表共用） ---------------- */
  var STAT = XC.STAT = {};
  STAT.rate = function (num, den) {
    if (!den) return { v: null, text: '—' };
    return { v: num / den, text: (Math.round(num / den * 1000) / 10) + '%' };
  };
  /* 检查完成率：假设口径 = 已完成检查（含 AI 判读）/ 应检查人数（评估结论=高危，或已完成检查） */
  STAT.examDone = function (f) {
    var list = XC.filter(f);
    var den = list.filter(function (r) { return r.outcome === '高危' || r.exam; }).length;
    var num = list.filter(function (r) { return !!r.exam; }).length;
    return { num: num, den: den, rate: STAT.rate(num, den) };
  };
  /* 阳性率：假设口径 = AI 判读阳性/可疑阳性 且审核通过 / 已出检查结果 */
  STAT.positive = function (f) {
    var list = XC.filter(f).filter(function (r) { return !!r.exam; });
    var num = list.filter(function (r) { return XC.isPositive(r) && r.exam.audit === '通过'; }).length;
    return { num: num, den: list.length, rate: STAT.rate(num, list.length) };
  };
  /* 转诊完成率：假设口径 = 已就诊及之后阶段（或已闭环）/ 审核通过且阳性的病例 */
  STAT.referralDone = function (f) {
    var list = XC.filter(f).filter(function (r) { return XC.isPositive(r) && r.exam && r.exam.audit === '通过'; });
    var arrived = ['已就诊待确诊', '已确诊随访中', '已排除'];
    var num = list.filter(function (r) { return arrived.indexOf(r.ref && r.ref.status) >= 0 || XC.refClosed(r); }).length;
    return { num: num, den: list.length, rate: STAT.rate(num, list.length) };
  };
  /* 确诊率：假设口径 = 确诊结果=恶性肿瘤 / 完成进一步检查的病例 */
  STAT.diag = function (f) {
    var list = XC.filter(f).filter(function (r) { return r.ref && r.ref.further === '已去'; });
    var num = list.filter(function (r) { return r.ref.result === '恶性肿瘤'; }).length;
    return { num: num, den: list.length, rate: STAT.rate(num, list.length) };
  };
  /* 高危人群占比：高危 / 已出评估结果 */
  STAT.highRisk = function (f) {
    var list = XC.filter(f).filter(function (r) { return !!r.eval; });
    var num = list.filter(function (r) { return r.outcome === '高危'; }).length;
    return { num: num, den: list.length, rate: STAT.rate(num, list.length) };
  };
  STAT.dist = function (f, getter, universe) {
    var map = {};
    universe.forEach(function (k) { map[k] = 0; });
    XC.filter(f).forEach(function (r) {
      var k = getter(r);
      if (k == null || k === '') return;
      map[k] = (map[k] || 0) + 1;
    });
    return Object.keys(map).map(function (k) { return { key: k, n: map[k] }; });
  };
  STAT.monthly = function (f, getter, back) {
    back = back || 6;
    var out = [];
    var now = new Date();
    for (var i = back - 1; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({ key: d.getFullYear() + '-' + pad(d.getMonth() + 1), n: 0, m: 0 });
    }
    var idx = {};
    out.forEach(function (o, i) { idx[o.key] = i; });
    XC.filter(f).forEach(function (r) {
      var t = getter(r);
      if (!t) return;
      var k = String(t).slice(0, 7);
      if (idx[k] != null) out[idx[k]].n++;
    });
    return out;
  };

  /* ---------------- 字典 / 权限 / API 配置（A10-A11 / A15 / B11-B12 / B15 / C11-C12 / C15 / D14-D15） ---------------- */
  function seedDicts() {
    return {
      eval: [
        { code: 'EV-D01', name: '吸烟史', method: '问卷自填', threshold: '≥20 支/日 且 ≥20 年', on: true },
        { code: 'EV-D02', name: '饮酒史', method: '问卷自填', threshold: '≥6 个标准杯/日', on: true },
        { code: 'EV-D03', name: '家族史', method: '问卷调查', threshold: '一级亲属患同种肿瘤', on: true },
        { code: 'EV-D04', name: '职业暴露', method: '问卷自填', threshold: '粉尘/石棉/放射性 接触史', on: true },
        { code: 'EV-D05', name: '饮食习惯', method: '问卷调查', threshold: '每周腌制/烧烤 ≥5 次', on: true },
        { code: 'EV-D06', name: '慢性感染', method: '实验室检测', threshold: 'HPV16/18 持续阳性 ≥2 年', on: true },
        { code: 'EV-D07', name: 'BMI', method: '体检指标', threshold: 'BMI ≥28', on: false },
        { code: 'EV-D08', name: '生育哺乳史', method: '问卷调查', threshold: '未哺乳 / 初产 ≥30 岁', on: true }
      ],
      exam: [
        { code: 'EX-T01', name: '低剂量CT', cancer: '肺癌', cycle: '每年', on: true },
        { code: 'EX-T02', name: '肠镜', cancer: '结直肠癌', cycle: '每 5-10 年', on: true },
        { code: 'EX-T03', name: '乳腺钼靶', cancer: '乳腺癌', cycle: '每 2 年', on: true },
        { code: 'EX-T04', name: '乳腺超声', cancer: '乳腺癌', cycle: '每年', on: true },
        { code: 'EX-T05', name: '宫颈TCT+HPV', cancer: '宫颈癌', cycle: '每 3 年', on: true },
        { code: 'EX-T06', name: '胃镜', cancer: '胃癌', cycle: '每 5 年', on: true },
        { code: 'EX-T07', name: '肝脏超声', cancer: '肝癌', cycle: '每半年', on: false }
      ],
      organ: [
        { code: 'ORG-NC-01', name: '江西省人民医院', level: '三级', region: '南昌市东湖区', on: true },
        { code: 'ORG-NC-02', name: '南昌市第一医院', level: '三级', region: '南昌市西湖区', on: true },
        { code: 'ORG-NC-03', name: '南昌县疾病预防控制中心', level: '二级', region: '南昌市南昌县', on: true },
        { code: 'ORG-NC-04', name: '新建区人民医院', level: '二级', region: '南昌市新建区', on: true },
        { code: 'ORG-GZ-01', name: '赣州市人民医院', level: '三级', region: '赣州市章贡区', on: true },
        { code: 'ORG-JJ-01', name: '九江市中医医院', level: '三级', region: '九江市浔阳区', on: true },
        { code: 'ORG-JX-01', name: '江西省肿瘤医院', level: '三级', region: '南昌市青山湖区', on: true }
      ]
    };
  }
  var ROLES = XC.ROLES = ['系统管理员', '筛查执行人员/录入员', '审核医生', '随访/管理人员', '业务管理者/科研人员'];
  function seedPerms() {
    var rolePerm = {
      '系统管理员': { 登记: '全部', 评估: '全部', 检查: '全部', 转诊: '全部' },
      '筛查执行人员/录入员': { 登记: '本机构', 评估: '本机构', 检查: '本机构', 转诊: '只读' },
      '审核医生': { 登记: '只读', 评估: '本机构', 检查: '本机构', 转诊: '只读' },
      '随访/管理人员': { 登记: '只读', 评估: '只读', 检查: '本机构', 转诊: '本机构' },
      '业务管理者/科研人员': { 登记: '只读', 评估: '只读', 检查: '只读', 转诊: '只读' }
    };
    return [
      { code: 'A10', domain: '登记', feat: '', rolePerm: rolePerm },
      { code: 'B11', domain: '评估', feat: '', rolePerm: rolePerm },
      { code: 'C11', domain: '检查', feat: '', rolePerm: rolePerm },
      { code: 'D14', domain: '转诊', feat: '', rolePerm: rolePerm }
    ];
  }
  function seedApis() {
    return [
      { code: 'D15', name: '居民筛查登记 API', path: '/api/xc/register', on: true, scopes: { 登记: true, 评估: true, 检查: false, 转诊: false } },
      { code: 'A11', name: '高危因素评估 API', path: '/api/xc/evaluation', on: true, scopes: { 登记: false, 评估: true, 检查: false, 转诊: false } },
      { code: 'B12', name: '筛查检查结果 API', path: '/api/xc/exam', on: false, scopes: { 登记: false, 评估: false, 检查: true, 转诊: false } },
      { code: 'C12', name: '阳性转诊追踪 API', path: '/api/xc/referral', on: true, scopes: { 登记: false, 评估: false, 检查: false, 转诊: true } }
    ];
  }
  XC.PERM_LEVELS = ['全部', '本机构', '只读'];
  XC.DOMAINS = ['登记', '评估', '检查', '转诊'];
  function conf() {
    var db = XC.db, changed = false;
    if (!db.dicts) { db.dicts = seedDicts(); changed = true; }
    if (!db.perms) { db.perms = seedPerms(); changed = true; }
    if (!db.apis) { db.apis = seedApis(); changed = true; }
    if (changed) XC.save();
    return db;
  }
  XC.conf = conf;
  XC.dictRows = function (kind) { return conf().dicts[kind] || []; };
  XC.dictOptions = function (kind) {
    return XC.dictRows(kind).filter(function (d) { return d.on; }).map(function (d) { return d.name; });
  };
  XC.saveDictRow = function (kind, row) {
    var list = conf().dicts[kind];
    if (!list) return { ok: false, msg: '字典不存在' };
    if (!row.name || !String(row.name).trim()) return { ok: false, msg: '名称必填' };
    var dup = list.filter(function (d) { return d.code !== row.code && d.name === String(row.name).trim(); })[0];
    if (dup) return { ok: false, msg: '名称已存在：' + dup.name };
    if (row.code) {
      var t = list.filter(function (d) { return d.code === row.code; })[0];
      if (!t) return { ok: false, msg: '字典项不存在' };
      for (var k in row) if (Object.prototype.hasOwnProperty.call(row, k)) t[k] = row[k];
    } else {
      var prefix = { eval: 'EV-D', exam: 'EX-T', organ: 'ORG-N' }[kind] + String(list.length + 1).padStart(2, '0');
      row.code = prefix;
      list.push(row);
    }
    XC.save();
    return { ok: true };
  };
  XC.toggleDict = function (kind, code) {
    var list = conf().dicts[kind] || [];
    var t = list.filter(function (d) { return d.code === code; })[0];
    if (!t) return { ok: false, msg: '字典项不存在' };
    t.on = !t.on;
    XC.save();
    return { ok: true, row: t };
  };

  /* ---------------- 导出（A7 / B8 / C8 / D9）：前端生成带 BOM 的 CSV ---------------- */
  var EXPORT_COLS = XC.EXPORT_COLS = {
    eval: {
      title: '评估数据报表', code: 'A7', scope: '高危因素评估结果',
      cols: [
        { k: 'MPI_ID', g: function (r) { return r.mpi; } }, { k: '姓名', g: function (r) { return r.name; } },
        { k: '性别', g: function (r) { return r.sex; } }, { k: '年龄', g: function (r) { return ageOf(r.birth); } },
        { k: '所属项目', g: function (r) { return r.project; } }, { k: '目标癌种', g: function (r) { return r.cancer; } },
        { k: '评估维度', g: function (r) { return r.eval && r.eval.dim; } }, { k: '评估方式', g: function (r) { return r.eval && r.eval.method; } },
        { k: '原始值', g: function (r) { return r.eval && r.eval.raw; } }, { k: '标准化得分', g: function (r) { return r.eval && r.eval.score; } },
        { k: '是否触发高危判定', g: function (r) { return r.eval && r.eval.trigger; } },
        { k: '评估人', g: function (r) { return r.eval && r.eval.by; } }, { k: '评估时间', g: function (r) { return r.eval && r.eval.at; } },
        { k: '是否已修正', g: function (r) { return r.eval && r.eval.corrected ? '是' : '否'; } }
      ],
      filter: function (r) { return !!r.eval; }
    },
    exam: {
      title: '检查结果清单', code: 'B8', scope: '筛查检查结果与 AI 判读',
      cols: [
        { k: 'MPI_ID', g: function (r) { return r.mpi; } }, { k: '姓名', g: function (r) { return r.name; } },
        { k: '检查类型', g: function (r) { return r.exam && r.exam.type; } },
        { k: '检查机构', g: function (r) { return r.exam && instName(r.exam.org); } },
        { k: '检查时间', g: function (r) { return r.exam && r.exam.at; } },
        { k: 'AI判读结果', g: function (r) { return r.exam && r.exam.ai; } },
        { k: 'AI判读说明', g: function (r) { return r.exam && r.exam.aiNote; } },
        { k: '人工审核', g: function (r) { return r.exam && r.exam.audit; } },
        { k: '审核人', g: function (r) { return r.exam && r.exam.auditor; } },
        { k: '审核时间', g: function (r) { return r.exam && r.exam.auditAt; } },
        { k: '审核意见', g: function (r) { return r.exam && r.exam.opinion; } }
      ],
      filter: function (r) { return !!r.exam; }
    },
    ref: {
      title: '转诊追踪报表', code: 'C8', scope: '阳性转诊与确诊追踪',
      cols: [
        { k: '转诊病例号', g: function (r) { return r.ref && r.ref.id; } },
        { k: 'MPI_ID', g: function (r) { return r.mpi; } }, { k: '姓名', g: function (r) { return r.name; } },
        { k: '来源检查记录', g: function (r) { return r.exam && r.exam.id; } },
        { k: '转诊机构', g: function (r) { return r.ref && instName(r.ref.org); } },
        { k: '当前阶段', g: function (r) { return r.ref && r.ref.status; } },
        { k: '是否完成进一步检查', g: function (r) { return r.ref && r.ref.further; } },
        { k: '确诊时间', g: function (r) { return r.ref && r.ref.diagDate; } },
        { k: '确诊结果', g: function (r) { return r.ref && r.ref.result; } },
        { k: '是否肿瘤登记', g: function (r) { return r.ref && r.ref.reg; } },
        { k: '闭环状态', g: function (r) { return r.ref && r.ref.close; } },
        { k: '未闭环天数', g: function (r) { return XC.refClosed(r) ? '' : XC.openDays(r); } }
      ],
      filter: function (r) { return !!r.ref; }
    },
    reg: {
      title: '登记数据清单', code: 'D9', scope: '居民筛查登记',
      cols: [
        { k: 'MPI_ID', g: function (r) { return r.mpi; } }, { k: '姓名', g: function (r) { return r.name; } },
        { k: '性别', g: function (r) { return r.sex; } }, { k: '出生日期', g: function (r) { return r.birth; } },
        { k: '年龄', g: function (r) { return ageOf(r.birth); } }, { k: '所属项目', g: function (r) { return r.project; } },
        { k: '目标癌种', g: function (r) { return r.cancer; } }, { k: '地区', g: function (r) { return r.region; } },
        { k: '登记机构', g: function (r) { return instName(r.org); } }, { k: '数据来源', g: function (r) { return r.source; } },
        { k: '登记时间', g: function (r) { return r.regAt; } }, { k: '参与状态', g: function (r) { return r.status; } },
        { k: '风险标识', g: function (r) { return r.outcome; } }
      ],
      filter: function () { return true; }
    }
  };
  XC.buildExport = function (kind, f) {
    var def = EXPORT_COLS[kind];
    if (!def) return null;
    var rows = XC.filter(f).filter(def.filter);
    var head = def.cols.map(function (c) { return c.k; });
    var body = rows.map(function (r) {
      return def.cols.map(function (c) {
        var v = c.g(r);
        return v == null ? '' : String(v);
      });
    });
    return { def: def, head: head, rows: body, count: rows.length, at: nowStr() };
  };
  XC.downloadCsv = function (name, head, rows) {
    function cell(v) {
      v = String(v == null ? '' : v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var text = head.map(cell).join(',') + '\n' + rows.map(function (r) { return r.map(cell).join(','); }).join('\n');
    try {
      var blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(a.href);
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 1000);
      return true;
    } catch (e) {
      return false;
    }
  };
  XC.exportCount = function (kind, f) {
    var def = EXPORT_COLS[kind];
    if (!def) return 0;
    return XC.filter(f).filter(def.filter).length;
  };

  /* ---------------- 工具 ---------------- */
  XC.ageOf = ageOf;
  XC.diffDays = diffDays;
  XC.instList = function () { return DICT.institutions; };
  XC.opts = function (arr, cur, placeholder) {
    return (placeholder ? '<option value="">' + E(placeholder) + '</option>' : '') + arr.map(function (o) {
      var v = typeof o === 'object' ? o.v : o;
      var t = typeof o === 'object' ? o.v : o;
      var a = typeof o === 'object' && o.assume ? '（假设值）' : '';
      return '<option value="' + E(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + E(t) + a + '</option>';
    }).join('');
  };
  /* 口径说明：每张图表标题旁一个 ⓘ，当前统一标注「口径待确认」（第八章假设 2） */
  XC.caliber = function (text) {
    return '<span class="xc-caliber" title="' + E(text || '口径待确认') + '">ⓘ 口径待确认</span>';
  };

  window.XC = XC;
  XC.load();
  if (typeof console !== 'undefined') console.log('[screening] xc-data@20261207a loaded, residents=' + XC.all().length);
})();
