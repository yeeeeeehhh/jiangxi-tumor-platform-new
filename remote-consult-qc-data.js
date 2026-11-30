/* ============================================================================
 * remote-consult-qc-data.js — 远程会诊质控 · 数据层（window.RCQD）
 *
 * 结构（与产品方案一致，不按「信息表」分页）：
 *   主对象 = 一次会诊 consultId。请求 / 专家反馈 / 归档是这次会诊的三个阶段记录，
 *   质控处置记录统一挂在会诊上并带「阶段」字段（dispositions），形成一条可审计流水，
 *   而不是三张表各存一个 opinion 字段。
 *
 *   请求(1) ── 反馈(0..n) ── 归档(0..1) ── 处置记录(0..n, stage∈申请/反馈/归档)
 *
 * 状态机：
 *   待判定（规则自动算出）→ 通过 / 关注 / 需整改 / 待专家确认 / 低质量 / 高风险
 *   需整改 →（提交意见+指派责任人限期）→ 整改处理中 →（责任人处理完成）→ 已恢复
 *   高风险 →（触发）→ 紧急审查待办 →（审查完成）→ 已审查
 *
 * 纯前端原型：无后端，内置模拟源 + localStorage（jx.rcq.db.v2）。
 *   · 「加载/同步」= 从模拟源重新播种并重算规则，接真实接口时只替换本文件；
 *   · 「基于临床指南校验」= 可替换的演示规则表 GUIDELINE_RULES（疾病→推荐方案关键词），
 *     不做真实指南推理；
 *   · 「指派责任人 / 通知专家 / 紧急审查」= 记录 + 状态流转，不发真实消息；
 *   · 「关联转诊ID」只存字段值，无法反查转诊记录（真实缺口，UI 明示）。
 * 本文件不碰 DOM，可直接在 node 里跑冒烟测试。
 * ========================================================================== */
(function () {
  'use strict';

  /* ==================== 工具 ==================== */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmt(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function now() { return fmt(new Date()); }
  function shift(days, hours) {
    var d = new Date(); d.setDate(d.getDate() + (days || 0)); d.setHours(d.getHours() + (hours || 0));
    return fmt(d);
  }
  function dueIn(n) { var d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function ts(s) { return new Date(String(s).replace(/-/g, '/').replace('T', ' ')).getTime(); }
  function hourDiff(a, b) {
    if (!a || !b) return null;
    var x = ts(a), y = ts(b);
    if (isNaN(x) || isNaN(y)) return null;
    return Math.round((y - x) / 3600000 * 10) / 10;
  }
  function ageDays(s) {
    var t = ts(s);
    if (isNaN(t)) return null;
    return Math.floor((Date.now() - t) / 86400000);
  }
  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
  function pct(n, d) { return d ? Math.round(n / d * 1000) / 10 : 0; }
  function dateOf(s) { var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s || '')); return m ? m[1] : ''; }

  /* —— 发起会诊的格式校验：身份证 18 位校验位（ISO 7064 MOD 11-2）、手机号 11 位 —— */
  var ID_W = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  var ID_C = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
  function idCheckChar(base17) {
    var s = 0;
    for (var i = 0; i < 17; i++) s += Number(base17.charAt(i)) * ID_W[i];
    return ID_C[s % 11];
  }
  function idValid(v) {
    var s = String(v || '').trim().toUpperCase();
    if (!/^\d{17}[\dX]$/.test(s)) return false;
    var y = Number(s.substr(6, 4)), m = Number(s.substr(10, 2)), d = Number(s.substr(12, 2));
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    return idCheckChar(s.substr(0, 17)) === s.charAt(17);
  }
  /* 由行政区划 + 出生日期 + 顺序号生成带正确校验位的 18 位号（种子与示例都用它） */
  /* 生成 18 位身份证：6 位行政区划 + 8 位出生日期 + 3 位顺序号 + 1 位校验位。
     顺序号统一补/截到 3 位——种子里的顺序号写成 4 位会拼出 19 位号码，idValid 必然不通过。 */
  function mkIdCard(area, birth, seq) {
    var base = String(area) + String(birth).replace(/-/g, '') + String(seq).padStart(3, '0').slice(-3);
    return base + idCheckChar(base);
  }
  function phoneValid(v) { return /^1[3-9]\d{9}$/.test(String(v || '').trim()); }

  /* ==================== 规则口径（演示，可整体替换） ==================== */
  var REQUIRED_MATERIALS = ['病历摘要', '影像报告', '病理结果'];
  var ORG_WHITELIST = [
    '南昌县人民医院', '进贤县中医院', '赣州市赣县区人民医院',
    '九江市永修县医院', '上饶市广信区人民医院', '宜春市丰城市中医院'
  ];
  var TIMEOUT_HOURS = 72;
  var REQUIRED_FEEDBACK = [
    { k: 'diagnosis', label: '诊断意见' },
    { k: 'treatment', label: '治疗建议' },
    { k: 'followup', label: '随访计划' }
  ];
  var GUIDANCE_MIN_LEN = 12;
  /* 疾病类型 → 推荐方案关键词（演示口径；接真实指南服务时替换本表） */
  var GUIDELINE_RULES = {
    '晚期胃癌': { kw: ['化疗', '系统治疗'], note: '晚期胃癌应优先考虑化疗/系统治疗' },
    '肺癌': { kw: ['分期', '手术', '放化疗', '靶向', '免疫'], note: '肺癌方案应体现分期与综合治疗决策' },
    '乳腺癌': { kw: ['手术', '化疗', '内分泌', '靶向', '放疗'], note: '乳腺癌方案应体现分型综合治疗' },
    '结直肠癌': { kw: ['手术', '化疗', '放疗', '分期'], note: '结直肠癌方案应体现分期与综合治疗' },
    '肝癌': { kw: ['切除', 'TACE', '消融', '靶向', '分期'], note: '肝癌方案应体现分期与局部/系统治疗选择' },
    '宫颈癌': { kw: ['放疗', '同步放化疗', '手术'], note: '宫颈癌方案应体现放疗或手术依据' },
    '食管癌': { kw: ['手术', '放化疗', '新辅助', '分期'], note: '食管癌方案应体现分期与综合治疗' }
  };
  var REQUIRED_ARCHIVE = [
    { k: 'consultId', label: '关联会诊ID' },
    { k: 'referralId', label: '关联转诊ID' },
    { k: 'treatmentUpdated', label: '治疗流程更新标记' },
    { k: 'archiveAt', label: '归档时间' }
  ];
  var RECTIFY_DUE_DAYS = 3;
  var ARCHIVE_DUE_DAYS = 2;
  /* 计入「待处置」的处置记录类型（其余为过程留痕，不算待办） */
  var PENDING_KINDS = ['质控意见', '系统标记需整改'];

  /* 队列分组：一个会诊只落一个分组（按处置优先级取最高者），分组计数之和 = 会诊总数 */
  var BUCKETS = [
    { k: 'timeout', t: '超时未响应', tone: 'bad', hint: '状态「未响应」且已等待超过 ' + TIMEOUT_HOURS + ' 小时，需立即升级督办' },
    { k: 'highrisk', t: '高风险 · 紧急审查待办', tone: 'bad', hint: '归档严重缺失或流程断裂，已自动触发紧急审查' },
    { k: 'rectify', t: '整改处理中', tone: 'warn', hint: '已提交质控意见 / 系统标记需整改，等责任人在限期内处理' },
    { k: 'confirm', t: '待专家确认', tone: 'warn', hint: '已提交修正意见，等责任专家改回（卡在外部）' },
    { k: 'lowq', t: '低质量反馈待改进', tone: 'warn', hint: '反馈过于笼统或缺依据，已通知专家改进' },
    { k: 'fbprob', t: '反馈要素 / 方案问题', tone: 'warn', hint: '缺诊断意见 / 治疗建议 / 随访计划，或方案不符合演示规则表' },
    { k: 'unclosed', t: '归档未闭环', tone: 'warn', hint: '申请 → 反馈 → 执行 → 归档 四节点未全通' },
    { k: 'passed', t: '已通过', tone: 'ok', hint: '各阶段无阻断项' }
  ];
  var RANGES = [['', '全部时间'], ['today', '今天'], ['7d', '近 7 天'], ['30d', '近 30 天']];

  /* ==================== 模拟源种子（相对时间，任何日期打开都有超时样本） ==================== */
  /* 种子按「每个处置分组都有活样本」布置，保证默认队列每种状态都能被点到；
     真实接口接上后这批数据整体丢弃。 */
  /* 种子每行的字段顺序（与参考台账的列一一对应，便于对照）：
     cid / 申请机构 / 申请人 / 患者ID / 患者姓名 / 性别 / 身份证出生日期 / 行政区划 / 顺序号 /
     联系电话 / 会诊名称 / 上传资料清单 / 状态 / 几天前发起 / 主持人 / 参会专家 / 会诊地点 / 会诊内容 */
  function seedRequests() {
    var raw = [
      ['C001', '南昌县人民医院', '刘敏', 'P36010001', '张桂芳', '女', '1968-03-12', '360121', '0341', '13879012341', '胃癌术后化疗方案会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 3, '会诊中心·陈主任', 'E01·张教授', '远程会诊中心（一室）', '胃癌术后病理分期及辅助化疗方案确认'],
      ['C002', '进贤县中医院', '陈浩', 'P36010002', '李建国', '男', '1957-11-05', '360124', '1273', '13970855627', '肺结节性质与手术指征会诊', ['病历摘要', '病理结果'], '已响应', 2, '会诊中心·陈主任', 'E02·李主任、E03·王教授', '远程会诊中心（一室）', '右肺周围型结节，评估手术指征与术式'],
      ['C003', '未备案康复医院', '王倩', 'P36010003', '王秀英', '女', '1972-07-21', '360102', '2308', '13607911235', '乳腺癌综合治疗方案会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 1, '会诊中心·陈主任', 'E04·赵主任', '远程会诊中心（二室）', '乳腺肿物穿刺后确诊，讨论手术与全身治疗顺序'],
      ['C004', '赣州市赣县区人民医院', '赵磊', 'P36010004', '刘志强', '男', '1963-01-18', '360721', '0517', '15970123488', '晚期胃癌治疗方案会诊', ['病历摘要'], '未响应', 5, '会诊中心·陈主任', 'E05·陈教授', '远程会诊中心（二室）', '胃腺癌伴腹膜转移，讨论一线治疗选择'],
      ['C005', '九江市永修县医院', '孙丽', 'P36010005', '陈玉兰', '女', '1975-09-30', '360425', '1846', '13870356621', '乙状结肠癌术后辅助治疗会诊', ['病历摘要', '影像报告', '病理结果'], '未响应', 4, '会诊中心·陈主任', 'E06·孙主任、E07·周教授', '远程会诊中心（一室）', '乙状结肠癌术后病理 pT3N1M0，讨论辅助化疗'],
      ['C006', '上饶市广信区人民医院', '周军', 'P36010006', '郑国庆', '男', '1959-04-22', '361102', '0932', '13755231984', '肝占位手术可行性会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 1, '会诊中心·陈主任', 'E08·吴主任', '远程会诊中心（二室）', '肝细胞癌，评估肝储备与手术切除范围'],
      ['C007', '宜春市丰城市中医院', '吴芳', 'P36010007', '吴月华', '女', '1980-12-08', '360981', '2165', '13879548213', '宫颈癌治疗方案会诊', ['病历摘要', '影像报告'], '已响应', 2, '会诊中心·陈主任', 'E09·郑教授', '远程会诊中心（一室）', '宫颈鳞癌 IIB 期，讨论同步放化疗方案'],
      ['C008', '未备案肿瘤诊所', '郑伟', 'P36010008', '孙德明', '男', '1952-06-14', '360401', '0408', '13907924467', '食管癌吞咽困难处理会诊', ['病历摘要', '影像报告'], '未响应', 6, '会诊中心·陈主任', 'E10·刘主任', '远程会诊中心（二室）', '食管鳞癌伴吞咽困难，讨论营养支持与治疗时机'],
      ['C009', '南昌县人民医院', '黄强', 'P36010009', '黄丽萍', '女', '1983-02-27', '360121', '1594', '13970913385', '乳腺癌分子分型与手术会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 2, '会诊中心·陈主任', 'E11·何主任', '远程会诊中心（一室）', '浸润性导管癌，已完成分子分型，讨论手术方式'],
      ['C010', '进贤县中医院', '徐婷', 'P36010010', '徐春生', '男', '1966-08-03', '360124', '0771', '13611572093', '结肠癌术后复查方案会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 3, '会诊中心·陈主任', 'E12·范教授', '远程会诊中心（二室）', '乙状结肠癌 pT3N0M0，讨论术后复查频次'],
      ['C011', '九江市永修县医院', '马超', 'P36010011', '马长林', '男', '1958-10-19', '360425', '0236', '13870294815', '肝癌介入治疗会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 2, '会诊中心·陈主任', 'E13·石主任', '远程会诊中心（一室）', '肝细胞癌，讨论 TACE 与手术的选择'],
      ['C012', '上饶市广信区人民医院', '胡静', 'P36010012', '胡文英', '女', '1977-05-16', '361102', '1629', '13755087243', '宫颈癌手术范围会诊', ['病历摘要', '影像报告'], '已响应', 1, '会诊中心·陈主任', 'E14·邓教授、E15·任教授', '远程会诊中心（二室）', '宫颈鳞癌 IB2 期，讨论根治性手术范围'],
      ['C013', '赣州市赣县区人民医院', '何敏', 'P36010013', '何淑珍', '女', '1969-09-24', '360721', '1158', '15970952214', '乳腺癌术后内分泌治疗会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 2, '会诊中心·陈主任', 'E16·秦主任', '远程会诊中心（一室）', 'Luminal B 型，讨论术后内分泌治疗时长'],
      ['C014', '宜春市丰城市中医院', '罗军', 'P36010014', '罗建平', '男', '1961-11-11', '360981', '0487', '13879521146', '食管癌新辅助治疗会诊', ['病历摘要', '影像报告'], '已响应', 1, '会诊中心·陈主任', 'E17·尤教授', '远程会诊中心（二室）', '食管鳞癌 cT3N1M0，讨论新辅助治疗与手术衔接'],
      /* C015：「已响应但专家尚未反馈」——用于暴露关联数据缺口（反馈阶段为空） */
      ['C015', '南昌县人民医院', '程立', 'P36010015', '程海涛', '男', '1974-03-07', '360121', '0763', '13970883127', '直肠癌保肛可行性会诊', ['病历摘要', '影像报告', '病理结果'], '已响应', 3, '会诊中心·陈主任', 'E18·钱主任', '远程会诊中心（一室）', '直肠癌距肛门 6cm，讨论保肛手术可行性']
    ];
    var TIMES = ['09:00:00', '10:30:00', '14:00:00', '15:30:00'];
    return raw.map(function (r, i) {
      var at = shift(-r[13], -2);
      return {
        consultId: r[0], org: r[1], applicant: r[2], patientId: r[3],
        /* 居民信息（身份证号按真实校验位生成，发起校验能过） */
        patientName: r[4], gender: r[5], idCard: mkIdCard(r[7], r[6], r[8]), phone: r[9],
        /* 远程会诊信息 */
        consultName: r[10],
        consultDate: dateOf(at), startTime: TIMES[i % TIMES.length],
        endTime: (Number(TIMES[i % TIMES.length].slice(0, 2)) + 1) + TIMES[i % TIMES.length].slice(2),
        host: r[14], experts: r[15], place: r[16], content: r[17],
        materials: r[11].slice(), status: r[12], requestAt: at,
        /* 附件清单只存文件名（不存内容，避免本地存储爆量） */
        attachments: r[11].map(function (m) { return m + '.jpg'; }),
        source: '基层医疗机构（模拟）', authorized: false
      };
    });
  }
  function fb(id, cid, expert, disease, guidance, diagnosis, treatment, followup, basis, at, version, short) {
    return {
      feedbackId: id, consultId: cid, expertId: expert, diseaseType: disease,
      guidance: guidance, avId: 'AV-' + id.slice(1),
      structured: { diagnosis: diagnosis, treatment: treatment, followup: followup, basis: basis || '' },
      feedbackAt: shift(-at, -1), version: version || 1,
      status: short ? '低质量' : '已确认', revisions: []
    };
  }
  function seedFeedbacks() {
    var list = [
      fb('F001', 'C001', 'E01·张教授', '晚期胃癌', '结合影像及病理，建议以奥沙利铂联合氟尿嘧啶方案化疗', '胃腺癌 IV 期（腹膜转移）', '优先全身化疗，评估腹膜转移负荷', '每 3 周复查 CT 及肿瘤标志物', 'CSCO 胃癌诊疗指南（演示口径）', 2),
      fb('F002', 'C002', 'E02·李主任', '肺癌', '建议进一步完善分期检查后评估手术可行性', '周围型肺腺癌 cT2aN0M0', '根治性手术切除 + 术后病理分期', '', 'NCCN 非小细胞肺癌（演示口径）', 2),
      fb('F003', 'C002', 'E03·王教授', '肺癌', '复核后建议先行新辅助化疗再评估手术，与首次方案不同', '周围型肺腺癌 cT2aN1M0', '新辅助化疗后重新评估手术', '每 2 周期评估疗效', '多学科复核意见', 1, 2, false),
      fb('F004', 'C003', 'E04·赵主任', '乳腺癌', '建议完善分子分型后制定综合治疗方案', '', '保乳手术 + 术后放疗', '术后 3 个月复查', 'CSCO 乳腺癌（演示口径）', 1),
      fb('F005', 'C004', 'E05·陈教授', '晚期胃癌', '患者一般情况尚可，建议随访观察，暂不特殊处理', '胃腺癌 IV 期', '随访观察', '1 个月后复诊', '', 1),
      fb('F006', 'C005', 'E06·孙主任', '结直肠癌', '同意上级意见', '乙状结肠癌', '按既定方案执行', '定期复查', '', 1, 1, true),
      fb('F007', 'C005', 'E07·周教授', '结直肠癌', '复核后建议术后辅助化疗，方案已按分期调整', '乙状结肠癌 pT3N1M0', '术后辅助化疗（XELOX）', '每 3 个月复查 CEA/CT', 'CSCO 结直肠癌（演示口径）', 1, 3),
      fb('F008', 'C006', 'E08·吴主任', '肝癌', '评估肝储备后行肝段切除，术后按期复查', '肝细胞癌 BCLC A 期', '解剖性肝切除', '术后 1 个月复查 AFP/影像', '原发性肝癌诊疗指南（演示口径）', 1),
      fb('F009', 'C007', 'E09·郑教授', '宫颈癌', '建议同步放化疗，保留放疗依据记录', '宫颈鳞癌 IIB 期', '同步放化疗（含盆腔外照射）', '治疗后 6 周评估', 'NCCN 宫颈癌（演示口径）', 1),
      fb('F010', 'C008', 'E10·刘主任', '食管癌', '建议进一步评估', '食管鳞癌', '', '3 个月后复查', '', 1, 1, true),
      /* C009–C012：让「整改处理中 / 待专家确认 / 低质量 / 归档未闭环」四种在途状态都有活样本 */
      fb('F011', 'C009', 'E11·何主任', '乳腺癌', '已完成分子分型，建议按 Luminal B 型行手术联合化疗', '浸润性导管癌 Luminal B 型', '保乳手术 + 术后化疗（EC-T 方案）', '每 3 个月复查', 'CSCO 乳腺癌（演示口径）', 2),
      fb('F012', 'C010', 'E12·范教授', '结直肠癌', '同意手术方案，建议补充术后辅助化疗依据', '乙状结肠癌 pT3N0M0', '根治性切除 + 术后辅助化疗（CAPOX）', '每 3 个月复查 CEA', 'CSCO 结直肠癌（演示口径）', 3, 2),
      fb('F013', 'C011', 'E13·石主任', '肝癌', '同意', '肝细胞癌', '按上级医院方案执行', '复查', '', 2, 1, true),
      fb('F014', 'C012', 'E14·邓教授', '宫颈癌', '评估后行根治性手术，术后按病理决定辅助治疗', '宫颈鳞癌 IB2 期', '根治性子宫切除 + 盆腔淋巴结清扫', '术后 3 个月复查', 'NCCN 宫颈癌（演示口径）', 1),
      /* C012 的第二条反馈：治疗建议与 F014 不同（一致性评估样本），并预置一条待专家确认的修正意见 */
      fb('F015', 'C012', 'E15·任教授', '宫颈癌', '复核后建议先行新辅助化疗再评估手术', '宫颈鳞癌 IB2 期', '新辅助化疗后重新评估手术', '每 2 周期评估', '多学科复核意见', 1, 2),
      /* C013：三要素齐、方案合规、归档完整 → 「已通过」样本 */
      fb('F016', 'C013', 'E16·秦主任', '乳腺癌', '分子分型提示 Luminal B，建议手术联合化疗后内分泌治疗', '浸润性导管癌 Luminal B 型', '保乳手术 + 术后化疗（EC-T）+ 内分泌治疗', '每 3 个月复查，内分泌治疗 5 年', 'CSCO 乳腺癌（演示口径）', 2),
      /* C014：缺随访计划 → 「反馈要素 / 方案问题」样本 */
      fb('F017', 'C014', 'E17·尤教授', '食管癌', '分期后可考虑新辅助放化疗后手术', '食管鳞癌 cT3N1M0', '新辅助放化疗 + 手术', '', 'CSCO 食管癌（演示口径）', 1)
    ];
    /* 反复修改痕迹：支撑一致性评估与修改频率 */
    list[2].revisions = [
      { at: shift(-1, -3), actor: 'E03·王教授', text: '由「直接手术」调整为「新辅助化疗后评估手术」', type: '方案修改' },
      { at: shift(-1, -1), actor: 'E03·王教授', text: '补充淋巴结分期依据', type: '依据补充' }
    ];
    list[6].revisions = [
      { at: shift(-1, -2), actor: 'E07·周教授', text: '明确术后分期 pT3N1M0', type: '方案修改' },
      { at: shift(-1, -1), actor: 'E07·周教授', text: '辅助化疗方案调整为 XELOX', type: '方案修改' },
      { at: shift(0, -2), actor: 'E07·周教授', text: '补充随访频次', type: '依据补充' }
    ];
    /* F015 已收到修正意见、正等责任专家改回 → 「待专家确认」（与 seedDispositions 的处置记录对应） */
    list[14].status = '待专家确认';
    return list;
  }
  function seedArchives() {
    var raw = [
      ['A001', 'C001', 'ZR001', true, 2, '已归档'],
      ['A002', 'C002', 'ZR002', true, 2, '已归档'],
      ['A003', 'C003', 'ZR003', false, null, '未归档'],
      ['A004', 'C004', 'ZR004', false, 1, '已归档'],
      ['A005', 'C005', 'ZR005', true, 1, '流程中断'],
      ['A006', 'C006', 'ZR006', true, 1, '已归档'],
      ['A007', 'C007', null, undefined, 1, '流程中断'],
      ['A008', 'C008', 'ZR008', true, 1, '已归档'],
      /* A009：字段齐、治疗流程更新标记已勾；A010：只差「治疗流程更新标记」，
         不足 2 项缺失故不触高风险，正好落「归档未闭环」 */
      ['A009', 'C009', 'ZR009', true, 1, '已归档'],
      ['A010', 'C010', 'ZR010', undefined, 2, '已归档'],
      ['A011', 'C011', 'ZR011', true, 2, '已归档'],
      ['A012', 'C012', 'ZR012', true, 2, '已归档'],
      ['A013', 'C013', 'ZR013', true, 2, '已归档'],
      ['A014', 'C014', 'ZR014', true, 1, '已归档']
    ];
    return raw.map(function (r) {
      return {
        archiveId: r[0], consultId: r[1], referralId: r[2],
        treatmentUpdated: r[3], archiveAt: r[4] == null ? '' : shift(-r[4], -1),
        status: r[5], risk: '正常', review: null
      };
    });
  }

  /* 预置在途处置：让「整改处理中 / 待专家确认」在默认队列里就有活样本，
     且处置单打开即有一段时间真实审计流水（不是空台账）。 */
  function seedDispositions() {
    return [
      {
        consultId: 'C006', stage: '归档', ref: 'A006', kind: '质控意见',
        text: '归档记录缺治疗流程更新依据，请补充后重新归档',
        owner: '病案室·刘敏', due: dueIn(ARCHIVE_DUE_DAYS),
        at: shift(0, -5), actor: ACTOR(), resolved: false
      },
      {
        consultId: 'C012', stage: '反馈', ref: 'F015', kind: '质控意见',
        text: '治疗建议与同一病例 F014 的方案不一致，请补充选择依据或统一方案',
        owner: 'E15·任教授', due: dueIn(RECTIFY_DUE_DAYS),
        at: shift(0, -6), actor: ACTOR(), resolved: false
      }
    ];
  }

  /* ==================== 存储 ==================== */
  /* schema 3：请求记录加了台账字段（患者姓名/身份证/性别/电话/会诊名称/起止时间/主持人/专家/地点/内容/附件）。
     旧版本存在浏览器里的 v2 数据没有这些字段，validDb 会判为无效并重新播种，避免台账页面一片「—」。 */
  var SCHEMA = 3, KEY = 'jx.rcq.db.v3', MEM = {}, CACHE = null;
  function lsGet(k, d) {
    try { var v = localStorage.getItem(k); if (v) return JSON.parse(v); } catch (e) {}
    return MEM[k] === undefined ? d : MEM[k];
  }
  function lsSet(k, v) { MEM[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function ACTOR() { return '质控管理员（演示账号）'; }
  function validDb(d) {
    return !!(d && d.schema === SCHEMA && Array.isArray(d.requests) && Array.isArray(d.feedbacks)
      && Array.isArray(d.archives) && Array.isArray(d.dispositions) && Array.isArray(d.logs) && Array.isArray(d.notices));
  }
  function find(arr, key, val) { for (var i = 0; i < arr.length; i++) if (arr[i][key] === val) return arr[i]; return null; }

  /* ==================== 处置台账 ==================== */
  /* 待处置项：某阶段最近一条未销号的「质控意见 / 系统标记」 */
  function pendingOf(d, cid, stage) {
    var hit = null;
    for (var i = 0; i < d.dispositions.length; i++) {
      var x = d.dispositions[i];
      if (x.consultId === cid && x.stage === stage && !x.resolved && PENDING_KINDS.indexOf(x.kind) >= 0) hit = x;
    }
    return hit;
  }
  function dispositionsOf(cid) {
    return db().dispositions.filter(function (x) { return x.consultId === cid; });
  }
  function pushDispo(d, o) {
    d.dispSeq = (d.dispSeq || 0) + 1;
    var rec = {
      id: 'D' + String(d.dispSeq).padStart(3, '0'),
      consultId: o.consultId, stage: o.stage, ref: o.ref || null, kind: o.kind,
      text: o.text || '', owner: o.owner || '', due: o.due || '',
      at: o.at || now(), actor: o.actor || ACTOR(), resolved: o.resolved === true
    };
    d.dispositions.push(rec);
    return rec;
  }
  function resolveStage(d, cid, stage, ref) {
    d.dispositions.forEach(function (x) {
      if (x.consultId === cid && x.stage === stage && !x.resolved
        && (ref == null || x.ref == null || x.ref === ref)) x.resolved = true;
    });
  }

  /* ==================== 派生校验（实时计算，不落库） ==================== */
  function _reqCheck(d, r) {
    var missing = REQUIRED_MATERIALS.filter(function (m) { return (r.materials || []).indexOf(m) < 0; });
    var orgOk = ORG_WHITELIST.indexOf(r.org) >= 0 || r.authorized === true;
    var hours = hourDiff(r.requestAt, now());
    var timeout = r.status === '未响应' && hours != null && hours > TIMEOUT_HOURS;
    var major = missing.length >= 2 || !orgOk || timeout;
    var problems = [];
    if (missing.length) problems.push({ type: '资料缺失', detail: '缺 ' + missing.join('、') });
    if (!orgOk) problems.push({ type: '机构资质', detail: r.org + ' 不在白名单' });
    if (timeout) problems.push({ type: '响应超时', detail: '已等待 ' + hours + ' 小时（>' + TIMEOUT_HOURS + 'h）' });
    var pend = pendingOf(d, r.consultId, '申请');
    return {
      missing: missing, orgOk: orgOk, timeout: timeout, hours: hours, major: major,
      problems: problems, pending: pend,
      verdict: pend ? '需整改' : major ? '系统标记需整改' : problems.length ? '关注' : '通过',
      passed: !pend && problems.length === 0
    };
  }
  function reqCheck(r) { return _reqCheck(db(), r); }

  function fbCheck(f) {
    var missing = REQUIRED_FEEDBACK.filter(function (x) { return !String(f.structured ? f.structured[x.k] : '').trim(); });
    var rule = GUIDELINE_RULES[f.diseaseType];
    var text = String(f.structured && f.structured.treatment || '');
    var guidelineOk = true, guidelineNote = '无对应演示规则，按要素完整性判定';
    if (rule) {
      guidelineOk = rule.kw.some(function (k) { return text.indexOf(k) >= 0; });
      guidelineNote = rule.note;
    }
    var lowQuality = String(f.guidance || '').trim().length < GUIDANCE_MIN_LEN
      || !String(f.structured && f.structured.basis || '').trim();
    var problems = [];
    if (missing.length) problems.push({ type: '要素缺失', detail: '缺 ' + missing.map(function (x) { return x.label; }).join('、') });
    if (!guidelineOk) problems.push({ type: '方案不合规', detail: guidelineNote });
    if (lowQuality) problems.push({ type: '反馈笼统/缺依据', detail: '指导意见 < ' + GUIDANCE_MIN_LEN + ' 字或未记录依据' });
    return {
      missing: missing, guidelineOk: guidelineOk, guidelineNote: guidelineNote,
      lowQuality: lowQuality, problems: problems, pending: f.status === '待专家确认',
      verdict: f.status === '待专家确认' ? '待专家确认' : f.status === '低质量' ? '低质量' : problems.length ? '关注' : '通过',
      passed: problems.length === 0 && f.status === '已确认'
    };
  }

  /* 同一会诊多次反馈一致性：治疗建议文本不一致 或 修改记录 ≥2 次 */
  function consistencyOf(cid) {
    var list = db().feedbacks.filter(function (f) { return f.consultId === cid; });
    if (list.length < 2) return { consultId: cid, count: list.length, conflicts: [], revised: 0, level: '单条反馈' };
    var conflicts = [], i, j;
    for (i = 0; i < list.length; i++) {
      for (j = i + 1; j < list.length; j++) {
        var a = String(list[i].structured.treatment || ''), b = String(list[j].structured.treatment || '');
        if (a !== b) conflicts.push({ a: list[i].feedbackId, b: list[j].feedbackId, textA: a, textB: b });
      }
    }
    var revised = list.reduce(function (n, f) { return n + (f.revisions || []).length; }, 0);
    return {
      consultId: cid, count: list.length, conflicts: conflicts, revised: revised,
      level: conflicts.length ? '存在矛盾' : revised >= 2 ? '反复修改' : '基本一致'
    };
  }

  /* 流程闭环：申请 → 反馈 → 执行 → 归档（跨三表 + 处置台账） */
  function _arCheck(d, a) {
    var missing = REQUIRED_ARCHIVE.filter(function (x) {
      var v = a[x.k];
      if (x.k === 'treatmentUpdated') return v !== true;
      return v == null || String(v).trim() === '';
    });
    var score = Math.round((REQUIRED_ARCHIVE.length - missing.length) / REQUIRED_ARCHIVE.length * 100);
    var r = find(d.requests, 'consultId', a.consultId);
    var fbs = d.feedbacks.filter(function (f) { return f.consultId === a.consultId; });
    var pendingFb = fbs.some(function (f) { return f.status !== '已确认'; });
    /* 反馈节点不能只看「有没有反馈 / 是否终版」：要素缺失、方案不合规同样是反馈没过，
       否则归档四节点会显示「反馈通过：方案合规」，与同一会诊在队列里被归入
       「反馈要素/方案问题」自相矛盾。 */
    var fbOk = fbs.length > 0 && !pendingFb && fbs.every(function (f) { return fbCheck(f).passed; });
    var pendAr = pendingOf(d, a.consultId, '归档');
    var steps = {
      '申请': !!(r && !_reqCheck(d, r).major && !pendingOf(d, a.consultId, '申请')),
      '反馈': fbOk,
      '执行': a.treatmentUpdated === true && fbOk,
      '归档': !missing.length && a.status === '已归档' && a.review !== '待审查'
    };
    var broken = Object.keys(steps).filter(function (k) { return !steps[k]; });
    /* 高风险口径（对应需求「严重缺失或流程断裂」，不用「断几个节点」这种粗计数）：
       归档字段缺 ≥2 项 / 归档状态非「已归档」/ 紧急审查未完成。
       注意不能把 a.risk 自己算进来——否则一旦标高风险就永远无法闭环。 */
    var highRisk = missing.length >= 2 || a.status !== '已归档' || a.review === '待审查';
    var problems = [];
    missing.forEach(function (x) { problems.push({ type: '归档字段缺失', detail: '缺 ' + x.label }); });
    if (a.status !== '已归档') problems.push({ type: '流程中断', detail: '归档状态为 ' + a.status });
    if (pendingFb) problems.push({ type: '反馈未终版', detail: '存在待专家确认/低质量反馈，执行依据未锁定' });
    if (broken.indexOf('申请') >= 0) problems.push({ type: '申请未通过', detail: '请求存在重大缺陷或整改未完成' });
    if (a.review === '待审查') problems.push({ type: '紧急审查中', detail: '高风险归档待紧急审查' });
    /* 反馈节点不过但又不是「未终版」时，原因只能是要素缺失 / 方案不合规。
       不单独记一类的话，这类未闭环会诊在「问题分类统计」里一条都不命中，
       出现「未闭环 10 条、问题分类合计对不上」的统计缺口。 */
    if (broken.indexOf('反馈') >= 0 && !pendingFb) {
      var fbBad = fbs.filter(function (f) { return !fbCheck(f).passed; });
      problems.push({ type: '反馈要素/方案问题', detail: fbBad.length ? '反馈未通过要素或方案校验：' + fbBad.map(function (f) { return f.feedbackId; }).join('、') : '反馈未通过要素或方案校验' });
    }
    return {
      missing: missing, score: score, steps: steps, broken: broken,
      closed: broken.length === 0, highRisk: highRisk, problems: problems, pending: pendAr,
      verdict: a.review === '待审查' ? '紧急审查中'
        : pendAr ? '需整改' : highRisk ? '高风险' : broken.length ? '未闭环' : '已闭环'
    };
  }
  function arCheck(a) { return _arCheck(db(), a); }

  /* ==================== 会诊视图（队列 / 处置单共用同一份派生） ==================== */
  function bucketKeyOf(c) {
    if (c.rc && c.rc.timeout) return 'timeout';
    if (c.a && c.a.review === '待审查') return 'highrisk';
    if (c.pendReq || c.pendAr) return 'rectify';
    if (c.fcs.some(function (x) { return x.f.status === '待专家确认'; })) return 'confirm';
    if (c.fcs.some(function (x) { return x.f.status === '低质量' || x.c.lowQuality; })) return 'lowq';
    if (c.fcs.some(function (x) { return x.c.missing.length || !x.c.guidelineOk; })) return 'fbprob';
    /* 没有归档记录（未归档）同样属于流程未闭环，不能落到「已通过」——
       否则「有申请、无反馈、无归档」的会诊会被误判为质控通过。 */
    if (!c.ac || !c.ac.closed) return 'unclosed';
    return 'passed';
  }
  /* 阻断点摘要：给人看的一句话 */
  function blockText(c) {
    var out = [];
    if (c.rc && c.rc.timeout) out.push('超时 ' + c.rc.hours + 'h 未响应');
    /* 申请阶段缺必备资料也是一条真实阻断：只写「无归档记录」会让人以为申请没问题。 */
    if (c.rc && c.rc.missing && c.rc.missing.length) out.push('缺资料 ' + c.rc.missing.join('、'));
    if (c.a && c.a.review === '待审查') out.push('高风险待紧急审查');
    if (c.pendReq) out.push('申请整改中（' + c.pendReq.owner + '）');
    if (c.pendAr) out.push('归档整改中（' + c.pendAr.owner + '）');
    if (c.fcs.some(function (x) { return x.f.status === '待专家确认'; })) out.push('等专家改回');
    if (c.fcs.some(function (x) { return x.f.status === '低质量' || x.c.lowQuality; })) out.push('反馈低质量');
    if (c.fcs.some(function (x) { return x.c.missing.length; })) out.push('反馈缺要素');
    if (c.fcs.some(function (x) { return !x.c.guidelineOk; })) out.push('方案不合规');
    if (!c.ac) out.push('无归档记录');
    else if (!c.ac.closed && !out.length) out.push('归档未闭环');
    if (!out.length) out.push('无阻断');
    return out.join('；');
  }
  function consult(cid) {
    var d = db();
    var r = find(d.requests, 'consultId', cid);
    var fbs = d.feedbacks.filter(function (f) { return f.consultId === cid; });
    var a = find(d.archives, 'consultId', cid);
    var c = {
      cid: cid, r: r, fbs: fbs, a: a,
      rc: r ? _reqCheck(d, r) : null,
      fcs: fbs.map(function (f) { return { f: f, c: fbCheck(f) }; }),
      cons: consistencyOf(cid),
      ac: a ? _arCheck(d, a) : null,
      pendReq: pendingOf(d, cid, '申请'), pendAr: pendingOf(d, cid, '归档'),
      dispo: dispositionsOf(cid),
      ageHours: r ? hourDiff(r.requestAt, now()) : null
    };
    c.bucket = bucketKeyOf(c);
    c.block = blockText(c);
    c.conclusion = c.bucket === 'passed' ? '质控通过'
      : c.a && c.a.review === '待审查' ? '紧急审查中'
        : c.rc && c.rc.timeout ? '需干预（超时）'
          : '待处置';
    return c;
  }
  function allConsults() { return db().requests.map(function (r) { return consult(r.consultId); }); }

  /* ==================== 筛选（一处定义，列表 / 处置单 / 统计 / 导出共用） ==================== */
  function inRange(s, range) {
    if (!range) return true;
    var d = ageDays(s);
    if (d === null) return false;
    if (range === 'today') return d === 0;
    if (range === '7d') return d <= 6;
    if (range === '30d') return d <= 29;
    return true;
  }
  function normFilter(f) {
    f = f || {};
    return {
      org: String(f.org || ''), range: String(f.range || ''), keyword: String(f.keyword || '').trim(),
      /* 台账筛选：会诊名称模糊、患者姓名模糊、会诊日期区间（含端点，空 = 不限） */
      name: String(f.name || '').trim(), patient: String(f.patient || '').trim(),
      from: String(f.from || '').trim(), to: String(f.to || '').trim()
    };
  }
  /* 关键字：会诊ID / 机构 / 患者ID / 姓名 / 会诊名称 / 专家 / 身份证 / 电话；也允许直接输入反馈ID或归档ID */
  function resolveKeyword(kw) {
    if (!kw) return '';
    var d = db(), hit = find(d.feedbacks, 'feedbackId', kw) || find(d.archives, 'archiveId', kw);
    return hit ? hit.consultId : '';
  }
  function filtered(f) {
    f = normFilter(f);
    var kw = f.keyword.toLowerCase(), viaId = resolveKeyword(f.keyword);
    var nm = f.name.toLowerCase(), pt = f.patient.toLowerCase();
    return allConsults().filter(function (c) {
      if (f.org && c.r.org !== f.org) return false;
      if (f.range && !inRange(c.r.requestAt, f.range)) return false;
      if (nm && String(c.r.consultName || '').toLowerCase().indexOf(nm) < 0) return false;
      if (pt && String(c.r.patientName || '').toLowerCase().indexOf(pt) < 0) return false;
      /* 会诊日期区间：按 YYYY-MM-DD 字符串比较（同格式可比，不受时区影响） */
      if (f.from || f.to) {
        var cd = c.r.consultDate || dateOf(c.r.requestAt);
        if (f.from && cd < f.from) return false;
        if (f.to && cd > f.to) return false;
      }
      if (kw) {
        var hay = (c.cid + ' ' + c.r.org + ' ' + c.r.patientId + ' ' + c.r.applicant + ' ' +
          (c.r.patientName || '') + ' ' + (c.r.consultName || '') + ' ' + (c.r.idCard || '') + ' ' +
          (c.r.phone || '') + ' ' + (c.r.experts || '') + ' ' + (c.r.host || '') + ' ' +
          (c.a ? c.a.archiveId : '')).toLowerCase();
        if (hay.indexOf(kw) < 0 && viaId !== c.cid) return false;
      }
      return true;
    });
  }
  function orgOptions() {
    var seen = {}, out = [];
    db().requests.forEach(function (r) { if (!seen[r.org]) { seen[r.org] = 1; out.push(r.org); } });
    return out.sort();
  }
  /* 队列：分组 → 会诊列表（组内按紧迫度排序：超时久 > 高风险 > 等待久） */
  function queue(f) {
    var list = filtered(f);
    var groups = BUCKETS.map(function (b) {
      var items = list.filter(function (c) { return c.bucket === b.k; });
      items.sort(function (x, y) {
        var sx = (x.rc && x.rc.timeout ? 100000 + (x.rc.hours || 0) : 0) + (x.a && x.a.review === '待审查' ? 5000 : 0);
        var sy = (y.rc && y.rc.timeout ? 100000 + (y.rc.hours || 0) : 0) + (y.a && y.a.review === '待审查' ? 5000 : 0);
        return sy - sx;
      });
      return { k: b.k, t: b.t, tone: b.tone, hint: b.hint, items: items };
    });
    return { groups: groups, total: list.length, allTotal: db().requests.length };
  }

  /* ==================== 自动标记（播种 / 单表加载时执行；幂等，不覆盖已处置） ==================== */
  function applyAutoFlags(d, only) {
    if (!only || only === 'request') d.requests.forEach(function (r) {
      var c = _reqCheck(d, r);
      if (c.major && !pendingOf(d, r.consultId, '申请')) {
        var rec = pushDispo(d, {
          consultId: r.consultId, stage: '申请', kind: '系统标记需整改',
          text: c.problems.map(function (p) { return p.type; }).join('、') + '（系统自动标记）',
          owner: r.org + ' 联络员', due: dueIn(RECTIFY_DUE_DAYS), actor: '系统规则', resolved: false
        });
        log(d, '自动标记需整改', r.consultId, '指派 ' + rec.owner + '，限期 ' + rec.due);
      }
    });
    if (!only || only === 'feedback') d.feedbacks.forEach(function (f) {
      if (f.status === '低质量') notice(d, '专家通知', f.feedbackId, '反馈过于笼统/缺依据，已通知 ' + f.expertId + ' 改进');
    });
    if (!only || only === 'archive') d.archives.forEach(function (a) {
      var c = _arCheck(d, a);
      if (c.highRisk) {
        a.risk = '高风险';
        if (a.review !== '已审查') a.review = '待审查';
        notice(d, '紧急审查', a.archiveId, '归档存在严重缺失/流程断裂，已触发紧急审查流程');
        if (a.review === '待审查') log(d, '自动标记高风险', a.archiveId, '触发紧急审查，待人工介入');
      }
    });
  }
  function log(d, action, target, detail) {
    d.logs.push({ at: now(), actor: ACTOR(), action: action, target: target, detail: detail });
  }
  function notice(d, type, target, text) {
    d.notices.push({ at: now(), type: type, target: target, text: text, read: false });
  }
  function logAction(action, target, detail) { var d = db(); log(d, action, target, detail); save(d); }

  /* ==================== 库 ==================== */
  function freshDb() {
    var d = {
      schema: SCHEMA, dispSeq: 0,
      source: {
        request: { name: '基层医疗机构会诊请求（模拟源）', lastLoaded: now(), count: 8 },
        feedback: { name: '上级专家反馈记录（模拟源）', lastLoaded: now(), count: 10 },
        archive: { name: '会诊归档记录（模拟源）', lastLoaded: now(), count: 8 }
      },
      requests: seedRequests(), feedbacks: seedFeedbacks(), archives: seedArchives(),
      dispositions: [], logs: [], notices: []
    };
    /* db() 统一返回同一份 CACHE：applyAutoFlags 里的校验依赖 db()，动作函数也依赖
       「改到的对象就是随后 save() 的对象」；否则 lsGet 每次 JSON.parse 出新对象，提交会丢失。 */
    CACHE = d;
    d.source.request.count = d.requests.length;
    d.source.feedback.count = d.feedbacks.length;
    d.source.archive.count = d.archives.length;
    seedDispositions().forEach(function (x) { pushDispo(d, x); });
    applyAutoFlags(d);
    log(d, '加载远程会诊请求数据', 'ALL', '从模拟源载入 ' + d.requests.length + ' 条请求');
    log(d, '加载专家反馈数据', 'ALL', '从模拟源载入 ' + d.feedbacks.length + ' 条反馈');
    log(d, '加载会诊归档记录', 'ALL', '从模拟源载入 ' + d.archives.length + ' 条归档');
    save(d);
    return d;
  }
  function db() {
    if (validDb(CACHE)) return CACHE;
    var d = lsGet(KEY, null);
    CACHE = validDb(d) ? d : freshDb();
    save(CACHE);
    return CACHE;
  }
  function save(d) { CACHE = d; lsSet(KEY, d); }
  function sourceMeta(kind) { return db().source[kind]; }

  /* 「加载」：从模拟源重新播种某一张表，其余表与处置台账保持（不抹掉已提交的处置） */
  function reload(kind) {
    var d = db();
    if (kind === 'request') {
      d.requests = seedRequests();
      d.source.request.lastLoaded = now(); d.source.request.count = d.requests.length;
      applyAutoFlags(d, 'request');
      log(d, '加载远程会诊请求数据', 'ALL', '重新载入 ' + d.requests.length + ' 条请求并重算校验');
    } else if (kind === 'feedback') {
      d.feedbacks = seedFeedbacks();
      d.source.feedback.lastLoaded = now(); d.source.feedback.count = d.feedbacks.length;
      applyAutoFlags(d, 'feedback');
      d.feedbacks.forEach(function (f) {
        d.dispositions.forEach(function (x) {
          if (x.ref === f.feedbackId && x.stage === '反馈' && !x.resolved && PENDING_KINDS.indexOf(x.kind) >= 0) x.resolved = true;
        });
      });
      log(d, '加载专家反馈数据', 'ALL', '重新载入 ' + d.feedbacks.length + ' 条反馈并重算校验');
    } else if (kind === 'archive') {
      var prev = {};
      d.archives.forEach(function (a) { prev[a.archiveId] = { risk: a.risk, review: a.review }; });
      d.archives = seedArchives();
      d.archives.forEach(function (a) { if (prev[a.archiveId]) { a.risk = prev[a.archiveId].risk; a.review = prev[a.archiveId].review; } });
      d.source.archive.lastLoaded = now(); d.source.archive.count = d.archives.length;
      applyAutoFlags(d, 'archive');
      log(d, '加载会诊归档记录', 'ALL', '重新载入 ' + d.archives.length + ' 条归档并重算校验');
    } else return false;
    save(d);
    return true;
  }
  function resetAll() {
    /* 不抹掉 freshDb() 里 applyAutoFlags 生成的通知与自动标记：那是「低质量反馈已通知专家」
       「高风险已触发紧急审查」的凭据，抹掉后重置完的库看着像从未通知过任何人。 */
    var d = freshDb();
    log(d, '重置演示数据', 'ALL', '三张信息表与处置台账恢复初始种子');
    save(d);
    return true;
  }

  /* ==================== 查询出口 ==================== */
  function requests() { return db().requests; }
  function feedbacks() { return db().feedbacks; }
  function archives() { return db().archives; }
  function logs() { return db().logs.slice().reverse(); }
  function notices() { return db().notices.slice().reverse(); }
  function findRequest(id) { return find(db().requests, 'consultId', id); }
  function findFeedback(id) { return find(db().feedbacks, 'feedbackId', id); }
  function findArchive(id) { return find(db().archives, 'archiveId', id); }
  function findArchiveByConsult(id) { return find(db().archives, 'consultId', id); }

  /* ==================== 动作（写状态 + 追加处置台账 + 留痕） ==================== */
  function defaultOwner(c, stage) {
    if (stage === '申请') return (c.r ? c.r.org : '申请机构') + ' 联络员';
    if (stage === '反馈') return c.fbs[0] ? c.fbs[0].expertId : '责任专家';
    return '病案室联络员';
  }
  /* 提交某阶段的质控处置意见 → 阶段进入「整改处理中 / 待专家确认」 */
  function submitOpinion(cid, stage, o) {
    o = o || {};
    var text = String(o.text || '').trim();
    if (!text) return { ok: false, reason: 'empty', message: '请填写处置意见' };
    var d = db(), c = consult(cid);
    if (!c.r && !c.a) return { ok: false, reason: 'notfound', message: '会诊不存在：' + cid };
    if (stage === '反馈') {
      var f = findFeedback(o.ref);
      if (!f) return { ok: false, reason: 'noref', message: '请选择要修正的反馈记录' };
      f.status = '待专家确认'; f.version += 1;
      (f.revisions || (f.revisions = [])).push({ at: now(), actor: ACTOR(), text: text, type: '质控修正意见' });
    }
    var owner = String(o.owner || '').trim() || defaultOwner(c, stage);
    var due = stage === '反馈' ? '' : String(o.due || '').trim() || dueIn(stage === '申请' ? RECTIFY_DUE_DAYS : ARCHIVE_DUE_DAYS);
    resolveStage(d, cid, stage);
    var rec = pushDispo(d, { consultId: cid, stage: stage, ref: o.ref || null, kind: '质控意见', text: text, owner: owner, due: due });
    log(d, stage === '申请' ? '提交请求质控意见' : stage === '反馈' ? '提交反馈质控修正意见' : '提交归档质控意见',
      stage === '反馈' ? (o.ref || cid) : cid, text + '；责任人 ' + owner + (due ? '，限期 ' + due : '，等专家确认'));
    notice(d, stage === '反馈' ? '专家确认' : '整改指派', stage === '反馈' ? (o.ref || cid) : cid,
      stage === '反馈' ? '请 ' + owner + ' 确认质控修正意见' : '已指派 ' + owner + ' 限期 ' + due + ' 处理');
    save(d);
    return { ok: true, id: rec.id, owner: owner, due: due };
  }
  /* 整改完成：补齐数据 + 销号（申请节点 / 归档节点恢复） */
  function resolveRectify(cid, stage) {
    var d = db(), c = consult(cid), at = now();
    if (!c.r && !c.a) return { ok: false, message: '会诊不存在：' + cid };
    var pend = stage === '申请' ? c.pendReq : c.pendAr;
    if (!pend) return { ok: false, message: '该阶段当前没有待整改事项' };
    if (stage === '申请') {
      REQUIRED_MATERIALS.forEach(function (m) { if (c.r.materials.indexOf(m) < 0) c.r.materials.push(m); });
      if (ORG_WHITELIST.indexOf(c.r.org) < 0) c.r.authorized = true;
      if (c.r.status === '未响应') c.r.status = '已响应';
      c.rc = _reqCheck(d, c.r);
    } else {
      var a = c.a;
      if (!a) return { ok: false, message: '该会诊没有归档记录' };
      if (!a.archiveAt) a.archiveAt = at;
      a.treatmentUpdated = true;
      a.status = '已归档';
    }
    resolveStage(d, cid, stage);
    pushDispo(d, { consultId: cid, stage: stage, ref: pend.ref, kind: '整改完成', text: stage === '申请' ? '资料补齐 / 人工授权 / 超时干预' : '补齐治疗流程更新标记与归档时间', resolved: true });
    log(d, stage === '申请' ? '申请整改完成' : '归档整改完成', cid, stage === '申请' ? '资料补齐 / 人工授权 / 超时干预，申请节点恢复' : '补齐治疗流程更新标记与归档时间，归档节点恢复');
    save(d);
    return { ok: true };
  }
  /* 专家确认 / 低质量改进完成 → 反馈终版 */
  function confirmFb(fid) {
    var d = db(), f = findFeedback(fid);
    if (!f) return { ok: false, message: '反馈不存在：' + fid };
    if (f.status === '已确认') return { ok: false, message: '该反馈已是终版' };
    var was = f.status;
    f.status = '已确认';
    (f.revisions || (f.revisions = [])).push({ at: now(), actor: f.expertId, text: was === '低质量' ? '专家改进反馈并重新提交' : '确认质控修正意见', type: '确认' });
    resolveStage(d, f.consultId, '反馈', fid);
    pushDispo(d, { consultId: f.consultId, stage: '反馈', ref: fid, kind: '专家确认', text: '状态由「' + was + '」→「已确认」', resolved: true });
    log(d, '专家确认反馈', fid, '状态由「' + was + '」→「已确认」，执行依据锁定');
    save(d);
    return { ok: true, was: was };
  }
  function markLowQuality(fid) {
    var d = db(), f = findFeedback(fid);
    if (!f) return { ok: false, message: '反馈不存在：' + fid };
    if (f.status === '低质量') return { ok: false, message: '该反馈已被标记为低质量' };
    var was = f.status;
    f.status = '低质量';
    pushDispo(d, { consultId: f.consultId, stage: '反馈', ref: fid, kind: '标记低质量', text: '反馈过于笼统或缺乏依据（原状态 ' + was + '）', resolved: true });
    log(d, '标记低质量反馈', fid, '反馈过于笼统或缺乏依据');
    notice(d, '专家通知', fid, '已通知 ' + f.expertId + ' 改进反馈质量');
    save(d);
    return { ok: true };
  }
  function markHighRisk(aid) {
    var d = db(), a = findArchive(aid);
    if (!a) return { ok: false, message: '归档不存在：' + aid };
    a.risk = '高风险'; a.review = '待审查';
    pushDispo(d, { consultId: a.consultId, stage: '归档', ref: aid, kind: '标记高风险', text: '人工标记高风险并触发紧急审查', resolved: true });
    log(d, '标记高风险归档', aid, '触发紧急审查流程');
    notice(d, '紧急审查', aid, '归档已标记高风险，请紧急介入');
    save(d);
    return { ok: true };
  }
  function reviewEmergency(aid) {
    var d = db(), a = findArchive(aid);
    if (!a) return { ok: false, message: '归档不存在：' + aid };
    if (a.review !== '待审查') return { ok: false, message: '该归档当前不是「待审查」状态' };
    a.review = '已审查';
    pushDispo(d, { consultId: a.consultId, stage: '归档', ref: aid, kind: '紧急审查完成', text: '高风险归档完成人工审查', resolved: true });
    log(d, '紧急审查完成', aid, '高风险归档完成人工审查');
    save(d);
    return { ok: true };
  }

  /* ==================== 发起远程会诊（台账「+ 新建」→ 生成一条会诊请求并立即跑规则） ==================== */
  /* 必填项：身份证 / 姓名 / 性别 / 联系电话 / 会诊名称 / 开始时间 / 结束时间 / 参会专家 / 会诊地点 / 会诊内容。
     申请机构与申请人取当前登记的会诊中心（真实系统里来自登录态与机构备案）。 */
  var INITIATOR = { org: '江西省肿瘤医院远程会诊中心', applicant: '会诊中心·陈主任', host: '超级管理员' };
  function nextConsultId(d) {
    var max = 0;
    d.requests.forEach(function (r) {
      var m = /^C(\d+)$/.exec(r.consultId);
      if (m && Number(m[1]) > max) max = Number(m[1]);
    });
    return 'C' + String(max + 1).padStart(3, '0');
  }
  /* 发起校验：逐项给出「哪一项不对」，不是一句「表单有误」 */
  function validateNew(o) {
    var errs = [];
    o = o || {};
    var idc = String(o.idCard || '').trim().toUpperCase();
    if (!idc) errs.push({ k: 'idCard', msg: '身份证号必填' });
    else if (!/^\d{17}[\dX]$/.test(idc)) errs.push({ k: 'idCard', msg: '身份证号必须为 18 位（前 17 位数字，末位数字或 X）' });
    else if (!idValid(idc)) errs.push({ k: 'idCard', msg: '身份证号校验位不通过，请核对号码' });
    if (!String(o.patientName || '').trim()) errs.push({ k: 'patientName', msg: '患者姓名必填' });
    if (!String(o.gender || '').trim()) errs.push({ k: 'gender', msg: '性别必选' });
    var ph = String(o.phone || '').trim();
    if (!ph) errs.push({ k: 'phone', msg: '联系电话必填' });
    else if (!phoneValid(ph)) errs.push({ k: 'phone', msg: '联系电话需为 11 位手机号（1 开头，第二位 3–9）' });
    if (!String(o.consultName || '').trim()) errs.push({ k: 'consultName', msg: '会诊名称必填' });
    if (!String(o.startTime || '').trim()) errs.push({ k: 'startTime', msg: '开始时间必填' });
    if (!String(o.endTime || '').trim()) errs.push({ k: 'endTime', msg: '结束时间必填' });
    if (String(o.startTime || '') && String(o.endTime || '') && String(o.endTime) <= String(o.startTime)) {
      errs.push({ k: 'endTime', msg: '结束时间必须晚于开始时间' });
    }
    if (!String(o.experts || '').trim()) errs.push({ k: 'experts', msg: '参会专家必填' });
    if (!String(o.place || '').trim()) errs.push({ k: 'place', msg: '会诊地点必填' });
    if (!String(o.content || '').trim()) errs.push({ k: 'content', msg: '会诊内容必填' });
    return errs;
  }
  /* o: {idCard,patientName,gender,phone,consultName,startTime,endTime,experts,place,content,attachments:[文件名]}
     附件只存文件名清单；materials 由文件名归类得到（病历摘要 / 影像报告 / 病理结果），
     归类不上的文件保留在 attachments 里但不算必备项——缺什么照实在申请阶段报出来。 */
  function classifyMaterials(files) {
    var hit = [];
    (files || []).forEach(function (n) {
      var s = String(n);
      if (/病理/.test(s) && hit.indexOf('病理结果') < 0) hit.push('病理结果');
      else if (/影像|CT|MR|X线|超声/i.test(s) && hit.indexOf('影像报告') < 0) hit.push('影像报告');
      else if (/病历|摘要|出院记录|住院/.test(s) && hit.indexOf('病历摘要') < 0) hit.push('病历摘要');
    });
    return REQUIRED_MATERIALS.filter(function (m) { return hit.indexOf(m) >= 0; });
  }
  /* "YYYY-MM-DDTHH:MM" / "HH:MM" → "HH:MM:SS" */
  function normTime(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    if (s.indexOf('T') >= 0) s = s.split('T')[1] || '';
    var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (!m) return s;
    return ('0' + m[1]).slice(-2) + ':' + m[2] + ':' + (m[3] || '00');
  }
  function createConsult(o) {
    o = o || {};
    var errs = validateNew(o);
    if (errs.length) return { ok: false, reason: 'invalid', errors: errs, message: errs.map(function (e) { return e.msg; }).join('；') };
    var d = db();
    var cid = nextConsultId(d);
    var idc = String(o.idCard).trim().toUpperCase();
    var files = (o.attachments || []).map(function (n) { return String(n).trim(); }).filter(function (n) { return n; });
    /* datetime-local 控件给的是 "YYYY-MM-DDTHH:MM"，入库前归一成 "HH:MM:SS" 纯时间。
       不归一的话 requestAt 会被拼成 "2026-11-16 2026-"（slice 取到日期而不是时间），
       台账的「开始/结束时间」列也会显示成带 T 的原始串。 */
    var st = normTime(o.startTime), et = normTime(o.endTime);
    var at = String(o.consultDate || dateOf(now())) + ' ' + st;
    var rec = {
      consultId: cid, org: String(o.org || INITIATOR.org), applicant: String(o.applicant || INITIATOR.applicant),
      patientId: 'P' + idc.slice(-8), patientName: String(o.patientName).trim(), gender: String(o.gender).trim(),
      idCard: idc, phone: String(o.phone).trim(),
      consultName: String(o.consultName).trim(),
      consultDate: String(o.consultDate || dateOf(now())),
      startTime: st, endTime: et,
      host: String(o.host || INITIATOR.host), experts: String(o.experts).trim(),
      place: String(o.place).trim(), content: String(o.content).trim(),
      materials: classifyMaterials(files), status: '未响应', requestAt: at,
      attachments: files, source: '远程会诊中心发起（本地录入）',
      /* 白名单管的是「基层申请机构是否具备发起资质」。本中心自己发起的会诊，申请方就是已备案的
         会诊中心本身，不适用基层白名单校验，故直接记为已授权；否则新建的每条会诊都会被
         自动标成「机构资质」问题，与业务事实不符。 */
      authorized: true
    };
    d.requests.push(rec);
    d.source.request.count = d.requests.length;
    d.source.request.lastLoaded = now();
    applyAutoFlags(d, 'request');
    log(d, '发起远程会诊', cid, String(o.patientName).trim() + ' · ' + rec.consultName + '（上传 ' + files.length + ' 个附件）');
    save(d);
    var c = consult(cid);
    return { ok: true, id: cid, bucket: c.bucket, block: c.block, rc: c.rc };
  }

  /* ==================== 统计（分母按需求字面先定义；不同分母的比率不相加） ==================== */
  function stats(kind, ids) {
    var d = db();
    var scope = ids ? db().requests.filter(function (r) { return ids.indexOf(r.consultId) >= 0; }).map(function (r) { return r.consultId; }) : d.requests.map(function (r) { return r.consultId; });
    if (kind === 'request') {
      var rs = d.requests.filter(function (r) { return scope.indexOf(r.consultId) >= 0; });
      var checks = rs.map(function (r) { return _reqCheck(d, r); });
      var passed = checks.filter(function (c) { return c.passed; }).length;
      var timeouts = checks.filter(function (c) { return c.timeout; }).length;
      var types = { '资料缺失': 0, '机构资质': 0, '响应超时': 0 };
      checks.forEach(function (c) { c.problems.forEach(function (p) { types[p.type] = (types[p.type] || 0) + 1; }); });
      return {
        kind: 'request', total: rs.length, passed: passed, passRate: pct(passed, rs.length),
        timeout: timeouts, timeoutRate: pct(timeouts, rs.length),
        problemTypes: types,
        rectifyPending: rs.filter(function (r) { return !!pendingOf(d, r.consultId, '申请'); }).length
      };
    }
    if (kind === 'feedback') {
      var fs = d.feedbacks.filter(function (f) { return scope.indexOf(f.consultId) >= 0; });
      var compliant = fs.filter(function (f) { return fbCheck(f).guidelineOk; }).length;
      var withFb = {}, revised = 0;
      fs.forEach(function (f) { withFb[f.consultId] = 1; revised += (f.revisions || []).length; });
      var conflictCount = 0;
      Object.keys(withFb).forEach(function (cid) { if (consistencyOf(cid).conflicts.length) conflictCount++; });
      var lowQ = fs.filter(function (f) { return f.status === '低质量' || fbCheck(f).lowQuality; }).length;
      return {
        kind: 'feedback', total: fs.length, compliant: compliant, complianceRate: pct(compliant, fs.length),
        withFb: Object.keys(withFb).length, consultTotal: scope.length, participationRate: pct(Object.keys(withFb).length, scope.length),
        revisions: revised, revisionFreq: fs.length ? Math.round(revised / fs.length * 100) / 100 : 0,
        lowQuality: lowQ, conflicts: conflictCount,
        missingElem: fs.filter(function (f) { return fbCheck(f).missing.length; }).length
      };
    }
    var ars = d.archives.filter(function (a) { return scope.indexOf(a.consultId) >= 0; });
    var cs = ars.map(function (a) { return _arCheck(d, a); });
    var closed = cs.filter(function (c) { return c.closed; }).length;
    var avg = ars.length ? Math.round(cs.reduce(function (n, c) { return n + c.score; }, 0) / ars.length) : 0;
    var atypes = { '归档字段缺失': 0, '流程中断': 0, '反馈未终版': 0, '反馈要素/方案问题': 0, '申请未通过': 0, '紧急审查中': 0 };
    cs.forEach(function (c) { c.problems.forEach(function (p) { atypes[p.type] = (atypes[p.type] || 0) + 1; }); });
    return {
      kind: 'archive', total: ars.length, completenessScore: avg,
      closed: closed, closeRate: pct(closed, ars.length),
      highRisk: ars.filter(function (a) { return a.risk === '高风险'; }).length,
      problemTypes: atypes
    };
  }

  /* ==================== 导出（范围 = 界面当前筛选，绝不默认全量） ==================== */
  function statLines(pairs) {
    return [csvCell('统计项') + ',' + csvCell('数值')].concat(pairs.map(function (p) {
      return csvCell(p[0]) + ',' + csvCell(p[1]);
    })).concat(['']);
  }
  function buildReport(kind, opts) {
    opts = opts || {};
    var d = db(), ids = opts.ids || null;
    var scope = ids || d.requests.map(function (r) { return r.consultId; });
    var inScope = function (cid) { return scope.indexOf(cid) >= 0; };
    var s = stats(kind, scope), lines = [], filename = '', title = '';
    var scopeLabel = opts.scopeLabel || '全部会诊';
    if (kind === 'request') {
      filename = '远程会诊请求质控结果报表.csv'; title = '一、远程会诊请求记录质控结果';
      lines.push(csvCell(title + '（统计范围：' + scopeLabel + '，' + s.total + ' 条）'));
      lines.push(csvCell('分母定义：通过率/超时率分母 = 请求条数；问题类型为多选计数，同一请求可命中多类'));
      lines = lines.concat(statLines([
        ['请求总数', s.total], ['通过数', s.passed], ['通过率(%)', s.passRate],
        ['超时数(>72h 未响应)', s.timeout], ['超时率(%)', s.timeoutRate], ['待整改数', s.rectifyPending]
      ].concat(Object.keys(s.problemTypes).map(function (k) { return ['问题类型·' + k, s.problemTypes[k]]; }))));
      lines.push(['会诊请求ID', '机构', '申请人', '患者ID', '上传资料清单', '请求时间', '状态',
        '资料缺失', '机构资质', '超时', '质控结果', '存在问题', '整改建议', '责任人', '限期'].map(csvCell).join(','));
      d.requests.filter(function (r) { return inScope(r.consultId); }).forEach(function (r) {
        var c = _reqCheck(d, r);
        lines.push([r.consultId, r.org, r.applicant, r.patientId, r.materials.join('|'), r.requestAt, r.status,
          c.missing.join('|') || '无', c.orgOk ? '白名单内' : '白名单外', c.timeout ? '是 ' + c.hours + 'h' : '否',
          c.verdict, c.problems.map(function (p) { return p.detail; }).join('；') || '无',
          c.pending ? c.pending.text : (c.major ? '建议补充资料/核验机构资质/限时响应' : '无需整改'),
          c.pending ? c.pending.owner : '', c.pending ? c.pending.due : ''
        ].map(csvCell).join(','));
      });
    } else if (kind === 'feedback') {
      filename = '远程会诊反馈质控分析报表.csv'; title = '二、远程会诊专家反馈质控分析';
      lines.push(csvCell(title + '（统计范围：' + scopeLabel + '，涉及 ' + s.total + ' 条反馈 / ' + s.consultTotal + ' 个会诊）'));
      lines.push(csvCell('分母定义：方案合规率分母 = 反馈条数；专家参与度分母 = 会诊数；修改频率 = 修改记录数 / 反馈条数（次/条）'));
      lines = lines.concat(statLines([
        ['反馈总数', s.total], ['方案合规数', s.compliant], ['方案合规率(%)', s.complianceRate],
        ['有反馈会诊数', s.withFb], ['会诊总数', s.consultTotal], ['专家参与度(%)', s.participationRate],
        ['修改记录总数', s.revisions], ['修改频率(次/条)', s.revisionFreq],
        ['要素缺失条数', s.missingElem], ['低质量反馈数', s.lowQuality], ['存在矛盾会诊数', s.conflicts]
      ]));
      lines.push(['反馈ID', '会诊ID', '专家ID', '疾病类型', '指导意见', '音视频记录ID',
        '诊断意见', '治疗建议', '随访计划', '反馈时间', '版本', '缺失要素', '方案合规',
        '一致性', '质控状态', '修改次数'].map(csvCell).join(','));
      d.feedbacks.filter(function (f) { return inScope(f.consultId); }).forEach(function (f) {
        var c = fbCheck(f), cs = consistencyOf(f.consultId);
        lines.push([f.feedbackId, f.consultId, f.expertId, f.diseaseType, f.guidance, f.avId,
          f.structured.diagnosis, f.structured.treatment, f.structured.followup, f.feedbackAt, f.version,
          c.missing.map(function (x) { return x.label; }).join('|') || '无',
          c.guidelineOk ? '合规' : '不合规', cs.count >= 2 ? cs.level : '单条反馈',
          c.verdict, (f.revisions || []).length
        ].map(csvCell).join(','));
      });
    } else {
      filename = '远程会诊归档质控汇总表.csv'; title = '三、会诊归档质控汇总';
      lines.push(csvCell(title + '（统计范围：' + scopeLabel + '，' + s.total + ' 条归档）'));
      lines.push(csvCell('分母定义：完整性评分 = 完整字段数/4×100 后取平均；闭环率分母 = 归档条数'));
      lines = lines.concat(statLines([
        ['归档总数', s.total], ['完整性评分(平均分)', s.completenessScore],
        ['已闭环数', s.closed], ['闭环率(%)', s.closeRate], ['高风险数', s.highRisk]
      ].concat(Object.keys(s.problemTypes).map(function (k) { return ['问题分类·' + k, s.problemTypes[k]]; }))));
      lines.push(['归档ID', '关联会诊ID', '关联转诊ID', '治疗流程更新标记', '归档时间', '归档状态',
        '完整性评分', '申请', '反馈', '执行', '归档', '闭环状态', '风险', '审查状态',
        '问题分类', '质控意见', '责任人'].map(csvCell).join(','));
      d.archives.filter(function (a) { return inScope(a.consultId); }).forEach(function (a) {
        var c = _arCheck(d, a);
        lines.push([a.archiveId, a.consultId, a.referralId || '（缺）', a.treatmentUpdated === true ? '已更新' : '未更新',
          a.archiveAt || '（缺）', a.status, c.score,
          c.steps['申请'] ? '完成' : '中断', c.steps['反馈'] ? '完成' : '中断',
          c.steps['执行'] ? '完成' : '中断', c.steps['归档'] ? '完成' : '中断',
          c.closed ? '已闭环' : '未闭环', a.risk, a.review || '—',
          c.problems.map(function (p) { return p.type; }).join('|') || '无',
          c.pending ? c.pending.text : (c.highRisk ? '建议补全归档字段并紧急审查' : '无'),
          c.pending ? c.pending.owner : ''
        ].map(csvCell).join(','));
      });
    }
    return { filename: filename, lines: lines, stats: s, scopeLabel: scopeLabel, count: s.total };
  }

  /* ==================== 出口 ==================== */
  window.RCQD = {
    RULES: {
      REQUIRED_MATERIALS: REQUIRED_MATERIALS, ORG_WHITELIST: ORG_WHITELIST,
      TIMEOUT_HOURS: TIMEOUT_HOURS, REQUIRED_FEEDBACK: REQUIRED_FEEDBACK,
      GUIDELINE_RULES: GUIDELINE_RULES, REQUIRED_ARCHIVE: REQUIRED_ARCHIVE,
      GUIDANCE_MIN_LEN: GUIDANCE_MIN_LEN, BUCKETS: BUCKETS, RANGES: RANGES,
      RECTIFY_DUE_DAYS: RECTIFY_DUE_DAYS, ARCHIVE_DUE_DAYS: ARCHIVE_DUE_DAYS
    },
    esc: esc, logAction: logAction,
    /* 数据 */
    requests: requests, feedbacks: feedbacks, archives: archives, logs: logs, notices: notices,
    findRequest: findRequest, findFeedback: findFeedback, findArchive: findArchive,
    sourceMeta: sourceMeta, reload: reload, resetAll: resetAll,
    /* 派生 */
    reqCheck: reqCheck, fbCheck: fbCheck, arCheck: arCheck, consistencyOf: consistencyOf,
    consult: consult, allConsults: allConsults, dispositionsOf: dispositionsOf, pendingOf: function (cid, stage) { return pendingOf(db(), cid, stage); },
    queue: queue, filtered: filtered, orgOptions: orgOptions,
    /* 发起会诊 */
    createConsult: createConsult, validateNew: validateNew, classifyMaterials: classifyMaterials,
    nextConsultId: function () { return nextConsultId(db()); },
    idValid: idValid, phoneValid: phoneValid, mkIdCard: mkIdCard, INITIATOR: INITIATOR,
    /* 统计 / 导出 */
    stats: stats, buildReport: buildReport,
    /* 动作 */
    submitOpinion: submitOpinion, resolveRectify: resolveRectify,
    confirmFb: confirmFb, markLowQuality: markLowQuality,
    markHighRisk: markHighRisk, reviewEmergency: reviewEmergency
  };
})();
