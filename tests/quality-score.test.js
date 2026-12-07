/* 单卡质量评分自测：分数区间硬规定 + 14 条规则
   运行：node tests/quality-score.test.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'quality-score.js'), 'utf8');
const sandbox = {
  window: {},
  document: { createElement: () => ({ set textContent(v) {}, style: {} }), head: { appendChild() {} } },
  Date, Math, String, Number, parseInt, RegExp, console, Object
};
sandbox.window.dictQualitySingle = {};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
Object.assign(sandbox, sandbox.window);

const { scoreCard, scoreHis, qualityGate } = sandbox;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' → ' + extra : '')); }
}

/* 干净卡：全部必填齐全、无任何问题 */
const CLEAN = {
  idNo: '360102196509051239', birth: '1965-09-05', age: 58, sex: '男', site: '肺', pathology: '腺癌',
  icd10: 'C34.9', diagnosisDate: '2024-05-16', reportDate: '2024-05-19', phone: '13800000000',
  household: '江西省/南昌市/东湖区', duplicate: '无重卡'
};

console.log('== 分数区间硬规定 ==');
ok('无问题 = 100 分，状态通过', scoreCard(CLEAN).score === 100 && scoreCard(CLEAN).status === '通过');
ok('1 条警告落在 60–79，状态警告', (function () {
  const q = scoreCard(Object.assign({}, CLEAN, { phone: '' }));
  return q.score >= 60 && q.score <= 79 && q.status === '警告';
})());
ok('2 条警告分数更低（同区间）', scoreCard(Object.assign({}, CLEAN, { phone: '', household: '' })).score
  < scoreCard(Object.assign({}, CLEAN, { phone: '' })).score);
ok('警告分永不低于 60', (function () {
  const many = Object.assign({}, CLEAN, { phone: '', household: '', treatment: '', duplicate: '疑似重卡', reportDate: '2024-12-31' });
  const q = scoreCard(many);
  return q.score >= 60 && q.score <= 79 && q.status === '警告';
})());
ok('1 条阻断落在 0–59，状态阻断', (function () {
  const q = scoreCard(Object.assign({}, CLEAN, { icd10: '' }));
  return q.score >= 0 && q.score <= 59 && q.status === '阻断' && q.fatal;
})());
ok('阻断 + 多个警告 = 更低分，仍 <60', (function () {
  const q = scoreCard(Object.assign({}, CLEAN, { icd10: '', phone: '', household: '', treatment: '' }));
  return q.score <= 59 && q.score >= 0 && q.status === '阻断';
})());
ok('阻断分永不为负', scoreCard({ idNo: '', diagnosisDate: '', icd10: '', sex: '男', site: '乳腺', phone: '', household: '', treatment: '', duplicate: '疑似重卡', reportDate: '2025-12-31' }).score >= 0);

console.log('== 区间边界（通过 >80 / 警告 60-79 / 阻断 <60）==');
for (const c of [
  { n: '无问题', card: CLEAN, want: '通过' },
  { n: '1 警告', card: Object.assign({}, CLEAN, { phone: '' }), want: '警告' },
  { n: '1 阻断', card: Object.assign({}, CLEAN, { idNo: '' }), want: '阻断' }
]) {
  const q = scoreCard(c.card);
  ok(c.n + ' → ' + c.want + '（实际 ' + q.score + ' 分 ' + q.status + '）', q.status === c.want);
}

console.log('== 14 条规则 ==');
const cases = [
  ['C1 身份证缺失', { idNo: '' }, 'fatal'],
  ['C2 确诊日期缺失', { diagnosisDate: '' }, 'fatal'],
  ['C3 ICD10 缺失', { icd10: '' }, 'fatal'],
  ['C4 死亡日期早于确诊', { deathda: '2024-04-01' }, 'fatal'],
  ['C4 存活却有死因', { state: '存活', caus: '肿瘤' }, 'fatal'],
  ['C5 身份证校验位错', { idNo: '360102196509051234' }, 'warn'],
  ['C6 男性乳腺', { sex: '男', site: '乳腺' }, 'warn'],
  ['C7 确诊早于出生', { birth: '2025-01-01' }, 'warn'],
  ['C8 年龄越界', { age: 130 }, 'warn'],
  ['C9 分期缺失', { tnm: '', stage: '' }, 'warn'],
  ['C10 电话缺失', { phone: '' }, 'warn'],
  ['C11 户籍缺失', { household: '' }, 'warn'],
  ['C12 治疗为空', { treatment: '' }, 'warn'],
  ['C13 迟报', { reportDate: '2024-08-01' }, 'warn'],
  ['C14 疑似重卡', { duplicate: '疑似重卡' }, 'warn']
];
cases.forEach(([name, patch, sev]) => {
  const q = scoreCard(Object.assign({}, CLEAN, patch));
  const hit = q.issues.some(i => i.severity === sev);
  ok(name + ' 命中 ' + (sev === 'fatal' ? '阻断' : '警告'), hit, q.issues.map(i => i.rule + '/' + i.severity).join(','));
});

console.log('== 字段缺失不误判 ==');
ok('对象无 phone 字段时不报 C10', !scoreCard({ idNo: CLEAN.idNo, diagnosisDate: '2024-05-16', icd10: 'C34.9' }).issues.some(i => i.rule === 'C10'));
ok('对象无 tnm/stage 字段时不报 C9', !scoreCard({ idNo: CLEAN.idNo, diagnosisDate: '2024-05-16', icd10: 'C34.9' }).issues.some(i => i.rule === 'C9'));

console.log('== 状态与分数一致 ==');
const row = Object.assign({}, CLEAN, { phone: '' });
scoreHis(row);
ok('警告 → validation 警告', row.validation === '警告', row.validation);
const row2 = Object.assign({}, CLEAN, { icd10: '' });
scoreHis(row2);
ok('阻断 → validation 错误', row2.validation === '错误', row2.validation);
const row3 = Object.assign({}, CLEAN);
scoreHis(row3);
ok('通过 → validation 通过', row3.validation === '通过', row3.validation);

console.log('== 上报门禁 ==');
ok('100 分放行', qualityGate({ qcResult: scoreCard(CLEAN) }).allowed);
ok('79 分拦截', !qualityGate({ qcResult: scoreCard(Object.assign({}, CLEAN, { phone: '' })) }).allowed);
ok('59 分拦截', !qualityGate({ qcResult: scoreCard(Object.assign({}, CLEAN, { icd10: '' })) }).allowed);
ok('拦截原因含分数说明', qualityGate({ qcResult: scoreCard(Object.assign({}, CLEAN, { phone: '' })) }).reasons.some(r => /未超过 80 分/.test(r)));

console.log('== 展示文本 ==');
const cell = sandbox.qsScoreCell(Object.assign({}, CLEAN, { phone: '' }));
ok('列表单元格只显示分数', /^<span[^>]*>\d{1,3}<\/span>$/.test(cell), cell);
ok('单元格不含等级/阻断字样', !/优|良|差|阻断/.test(cell));
const banner = sandbox.qsEntryScoreBanner(Object.assign({}, CLEAN, { phone: '' }));
ok('横幅显示分数', /qs-score-num[^>]*>\d{1,3}</.test(banner));
ok('横幅不含等级字样', !/优|良|中|差|阻断/.test(banner));
ok('横幅列出问题', banner.includes('C10'));

console.log(`\n${fail === 0 ? 'ALL_PASS' : 'HAS_FAIL'}  pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);


