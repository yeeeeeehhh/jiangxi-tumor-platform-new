/* 「关联报告」侧拉抽屉：按钮注入、编号格式校验、缺失预警、一致性核对、住院号查询、清除与提交拦截。
   不依赖浏览器：linkedom 提供 DOM，toast / showConfirm 用桩。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');

const SRC = path.join(__dirname, '..');
const { document } = parseHTML('<html><head></head><body><div id="pageContainer"></div><div id="toastContainer"></div></body></html>');

const toastLog = [];
const confirmLog = [];
let confirmAuto = true;

const sandbox = {
  document,
  console,
  setTimeout,
  reportCardListData: [
    { id: 'JX-2026-000091', name: '张伟', inpatientNo: 'ZY240088', reportUnit: '江西省肿瘤医院' },
    { id: 'JX-2026-000092', name: '李娜', inpatientNo: 'ZY240103', reportUnit: '南昌大学第一附属医院' }
  ],
  editCardId: 'JX-2026-000091',
  editCardData: { name: '张伟', inpatientNo: 'ZY240088', reportUnit: '江西省肿瘤医院' },
  cardListEdit() {},
  entryControlOf: () => null,
  toast: (msg, type) => toastLog.push([msg, type]),
  showConfirm: (title, message, onConfirm) => {
    confirmLog.push({ title, message });
    if (confirmAuto) onConfirm();
  }
};
const context = vm.createContext(sandbox);
sandbox.window = sandbox;

vm.runInContext(fs.readFileSync(path.join(SRC, 'report-linkage.js'), 'utf8'), context);

const drawer = () => document.getElementById('rlxMask');
const notice = () => {
  const el = document.querySelector('.rlx-notice');
  return el ? el.textContent : '';
};
const rowCount = () => document.querySelectorAll('.rlx-body .rlx-tbl tbody tr').length;
const chipText = i => document.querySelectorAll('.rlx-chip')[i].textContent;
/* linkedom 里改 select.value 不联动 selected，这里显式选中，贴近真实浏览器行为 */
const pickType = value => {
  const sel = document.getElementById('rlxType');
  sel.value = value;
  Array.from(sel.options).forEach(o => { o.selected = o.value === value; });
};
/* 直接按参数关联（linkedom 的 select 不联动，走显式参数更贴近真实调用） */
const submitLink = (type, no, source) => sandbox.rlxAdd(type, no, source);

/* ---------- 1. 按钮注入 ---------- */
const btnEdit = sandbox.rlxButtonHtml(true);
assert.match(btnEdit, /rlx-open-btn/, '应输出悬浮按钮');
assert.match(btnEdit, /关联报告/, '按钮文案应为「关联报告」');
assert.match(btnEdit, /rlxOpen\('list'\)/, '点击应打开抽屉');
assert.ok(!/is-top/.test(btnEdit), '编辑态要避开 OCR 按钮，不应使用 is-top');
assert.match(sandbox.rlxButtonHtml(false), /rlx-open-btn is-top/, '新建态无 OCR 按钮，应居中');

/* ---------- 2. 打开抽屉：当前病案信息 + 种子关联 ---------- */
sandbox.rlxOpen('list');
assert.ok(drawer(), '抽屉应挂载到 body');
assert.equal(chipText(0), 'JX-2026-000091');
assert.equal(chipText(1), '张伟');
assert.match(chipText(2), /ZY240088/);
const seedRows = rowCount();
assert.ok(seedRows >= 3, '第一张卡种子应含病理 + 检验 + 影像，实际 ' + seedRows);
assert.match(document.body.innerHTML, /rlx-drawer/, '应渲染侧拉面板');

/* ---------- 3. 格式校验：种子里留了缺流水号的检验编号 ---------- */
sandbox.rlxValidateAll();
assert.match(notice(), /格式异常/, '应报出格式异常');
assert.match(notice(), /JY20240510/, '应点名异常编号');
assert.ok(document.body.innerHTML.includes('格式异常'), '单元格应有格式异常标记');
assert.ok(document.body.innerHTML.includes('应为 JY+12 位数字'), '应给出可读的规范说明');

/* ---------- 4. 关联合法编号 ---------- */
submitLink('影像', 'YX202406120007', 'PACS');
assert.match(notice(), /已关联影像报告 YX202406120007，编号符合院内命名规范/);
assert.equal(rowCount(), seedRows + 1);

/* ---------- 5. 重复关联被拦 ---------- */
submitLink('影像', 'YX202406120007');
assert.match(notice(), /已关联到当前病案，无需重复绑定/);
assert.equal(rowCount(), seedRows + 1, '重复关联不应新增行');

/* ---------- 6. 空编号被拦 ---------- */
submitLink('检验', '   ');
assert.match(notice(), /请填写报告编号/);
assert.equal(rowCount(), seedRows + 1);

/* ---------- 7. 补录一条格式异常的编号：仍写入但给出提示 ---------- */
submitLink('检验', 'JY20240611');
assert.match(notice(), /格式异常/, '格式异常应提示但不阻断补录');
assert.equal(rowCount(), seedRows + 2);

/* ---------- 8. 清除关联：走确认弹窗，撤销后行数减少 ---------- */
const removeId = sandbox.RLX_LINKS['JX-2026-000091'][0].id;
sandbox.rlxRemove(removeId);
assert.equal(confirmLog.length, 1, '清除应弹确认框');
assert.match(confirmLog[0].message, /解除本卡的关联索引/, '确认文案应说明影响面');
assert.equal(rowCount(), seedRows + 1, '确认后应少一行');
assert.match(notice(), /已清除/);
assert.equal(sandbox.RLX_LINKS['JX-2026-000091'][0].voided, true, '应标记为作废而非物理删除');

/* ---------- 9. 取消清除则不生效 ---------- */
confirmAuto = false;
const keep = rowCount();
sandbox.rlxRemove(sandbox.RLX_LINKS['JX-2026-000091'][1].id);
confirmAuto = true;
assert.equal(rowCount(), keep, '取消确认不应改变行数');
assert.ok(!sandbox.RLX_LINKS['JX-2026-000091'][1].voided, '取消后不应标记作废');

/* ---------- 10. 缺失预警：只针对当前这张卡，且就地显示预警条 ---------- */
sandbox.rlxCheckMissing();
assert.match(notice(), /本卡（JX-2026-000091）存在报告缺失/, '预警只针对当前卡');
assert.doesNotMatch(notice(), /个病案存在报告缺失/, '不再统计整个列表的病案数');
assert.match(notice(), /病理/, '第七步清掉病理后应列入关键缺失');
assert.ok(!document.body.innerHTML.includes('缺病理报告（关键）'), '不再渲染跨病案的预警清单表');
assert.ok(document.body.innerHTML.includes('rlx-notice warn'), '预警条应就地渲染在本卡视图');

/* ---------- 10b. 右上「校验格式 / 核对一致性」按钮已按需求移除 ---------- */
assert.ok(!document.body.innerHTML.includes('校验格式'), '工具栏不应再有「校验格式」按钮');
assert.ok(!document.body.innerHTML.includes('核对一致性'), '工具栏不应再有「核对一致性」按钮');
const toolBar = () => document.querySelector('.rlx-tools').textContent;
assert.ok(!/校验格式|核对一致性/.test(toolBar()), '工具栏只保留视图切换与住院号查询');

/* ---------- 10c. 补录按钮：默认收起，点开出现编号输入；标题行文案已移除 ---------- */
assert.equal(document.getElementById('rlxNo'), null, '补录区默认收起');
assert.ok(!document.body.innerHTML.includes('关联病理 / 检验 / 影像报告编号'), '常驻的标题行文字应移除');
assert.ok(document.body.innerHTML.includes('+ 补录'), '仍应保留「+ 补录」按钮');
sandbox.rlxToggleForm(true);
assert.ok(document.getElementById('rlxNo'), '点补录后应出现报告编号输入框');
assert.ok(document.body.innerHTML.includes('收起补录'), '展开后按钮文案应变');
sandbox.rlxToggleForm(false);
assert.equal(document.getElementById('rlxNo'), null, '收起后补录区消失');

/* ---------- 10d. 补上影像后预警只剩病理，预警条随缺失变化 ---------- */
submitLink('影像', 'YX202406120088', 'PACS');
sandbox.rlxCheckMissing();
assert.match(notice(), /存在报告缺失：病理/, '影像补齐后只应剩病理缺失');
assert.doesNotMatch(notice(), /影像/, '已补齐的影像不应再出现在预警里');
assert.ok(document.body.innerHTML.includes('缺失 1 类报告'), '预警条应按本卡缺失数量渲染');

/* ---------- 11. 一致性核对 ---------- */
sandbox.rlxCrossCheck();
assert.match(notice(), /条编号与系统记录不一致/);
assert.ok(rowCount() >= 1, '应列出不匹配记录');
assert.ok(document.body.innerHTML.includes('病案首页编号'), '应给出两列编号对比');
assert.ok(document.body.innerHTML.includes('系统记录编号'));

/* ---------- 12. 按住院号查询 ---------- */
sandbox.rlxSetView('list');
document.getElementById('rlxInpatient').value = 'ZY240088';
sandbox.rlxQueryByInpatient();
assert.match(notice(), /住院号 ZY240088 对应 JX-2026-000091/);
document.getElementById('rlxInpatient').value = 'ZZZ999';
sandbox.rlxQueryByInpatient();
assert.match(notice(), /未找到住院号/);
document.getElementById('rlxInpatient').value = '';
sandbox.rlxQueryByInpatient();
assert.match(notice(), /请输入住院号/);

/* ---------- 13. 完成关联：关键报告缺失时拦截 ---------- */
sandbox.rlxSetView('list');
toastLog.length = 0;
sandbox.rlxConfirm();
assert.match(notice(), /关键报告未关联：病理报告/, '病理缺失应拦截提交');
assert.match(notice(), /请先补录对应编号后再完成关联/, '应给出明确下一步');
assert.equal(toastLog.length, 0, '被拦截时不应提示保存成功');
assert.ok(drawer(), '被拦截时抽屉不应关闭');

/* 补齐病理后放行 */
submitLink('病理', 'BL202406120009');
sandbox.rlxConfirm();
assert.equal(toastLog.length, 1, '补齐后应允许保存');
assert.match(toastLog[0][0], /已保存 \d+ 条报告关联（JX-2026-000091）/);
assert.equal(drawer(), null, '保存成功后抽屉应关闭');

/* ---------- 14. 关闭 / 遮罩点击 ---------- */
sandbox.rlxOpen('list');
assert.ok(drawer());
sandbox.rlxClose();
assert.equal(drawer(), null);

/* ---------- 15. 未保存草稿态也能打开 ---------- */
sandbox.editCardId = null;
sandbox.rlxOpen('list');
assert.equal(chipText(0), '未保存草稿', '新建态应使用草稿标识');
assert.ok(drawer());
sandbox.rlxClose();

console.log('ALL PASS');
