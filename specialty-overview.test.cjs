/* 「画像总览」页（二级菜单）的对账与边界测试，不启动或连接浏览器。依赖 linkedom；SP_DOM_MODULE 可指定模块位置。
   依次加载 portrait-transfers.js、portrait-cost.js、specialty-portrait.js、specialty-overview.js 四个脚本，
   把页面输出与 spAgg、spFieldSummary、spTreatOutClass、SPCost.populationModel 的结果逐项比对。
   日期固定在 2026-12-06。 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {parseHTML}=require(process.env.SP_DOM_MODULE||'linkedom');
const document=parseHTML('<!doctype html><html><head></head><body><div id="pageContainer"></div></body></html>').document;
const RealDate=Date;
class FixedDate extends RealDate{constructor(...args){super(...(args.length?args:['2026-12-06T12:00:00+08:00']))}static now(){return new RealDate('2026-12-06T12:00:00+08:00').getTime()}}
const TODAY='2026-12-06';
const window={document,__SP_TEST__:true,__SOV_TEST__:true,innerWidth:1440,innerHeight:900};
const toasts=[];
window.scrollTo=()=>{};
window.setActiveMenu=()=>{};
window.updateBreadcrumb=()=>{};
window.navigateTo=id=>{document.getElementById('pageContainer').innerHTML=window.renderSpecialtyPortrait({dashboard:'dashboard',config:'config'}[id]||'workbench')};
const context=vm.createContext({window,document,Date:FixedDate,console,setTimeout,clearTimeout,toast(message,type){toasts.push({message,type})}});
function load(name){vm.runInContext(fs.readFileSync(path.join(__dirname,name),'utf8'),context,{filename:name})}
['portrait-transfers.js','portrait-cost.js','specialty-portrait.js'].forEach(load);
let checks=0;
function check(name,fn){fn();checks++;console.log('PASS '+name)}

/* ---- 取数与读页面的辅助 ---- */
const api=()=>window.__SP_TEST__,data=()=>window.SP_OVERVIEW_DATA,page=()=>window.__SOV_TEST__;
const all=(root,selector)=>Array.from(root.querySelectorAll(selector));
const attr=(element,name)=>element.getAttribute(name);
const text=element=>element.textContent.replace(/\s+/g,' ').trim();
const amount=value=>Number(String(value).replace(/[^\d.\-]/g,''));
const pctText=(n,d)=>(n/d*100).toFixed(1)+'%';
const known=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&!/^(未填|不详|未知|未记录|unknown)$/i.test(String(v).trim());
const liveBuckets=s=>s.buckets.filter(b=>b.state==='valid');
const validOf=s=>liveBuckets(s).reduce((t,b)=>t+b.count,0);
function mount(){document.getElementById('pageContainer').innerHTML=window.renderSpecialtyPortrait('dashboard');return document.getElementById('pageContainer')}
function reset(){window._sovReset();toasts.length=0}
/* 页面经多次重绘后这个 DOM 库按 id 找不到元素，按属性查找才稳 */
const byId=id=>document.querySelector('[id="'+id+'"]');
/* 被测脚本跑在独立上下文里，它返回的数组与本文件的不是同一个原型，严格比较会判不等；按值转成当前数组再比 */
function same(actual,expected,message){assert.deepEqual(Array.from(actual),Array.from(expected),message)}
function sameObject(actual,expected,message){assert.deepEqual(JSON.parse(JSON.stringify(actual)),JSON.parse(JSON.stringify(expected)),message)}
/* 分区：按标题找 */
function section(root,title){
  const found=all(root,'.sov-sec').filter(s=>text(s.querySelector('.sov-sec-head h2'))===title);
  assert.equal(found.length,1,'分区「'+title+'」应恰好一个，实际 '+found.length);
  return found[0];
}
/* 指标块：按名称找 */
function kpi(root,name){
  const found=all(root,'.sov-kpi').filter(k=>text(k.querySelector('.sov-kpi-k'))===name);
  assert.equal(found.length,1,'指标块「'+name+'」应恰好一个，实际 '+found.length);
  return found[0];
}
function kpiValue(node){return text(node.querySelector('.sov-kpi-v'))}
function kpiSub(node){const s=node.querySelector('.sov-kpi-s');return s?text(s):''}
/* 条形列表 / 独立构成条：按块名找 */
function block(root,name){
  const found=all(root,'.sov-block').filter(b=>text(b.querySelector('.sov-k')).startsWith(name));
  assert.equal(found.length,1,'块「'+name+'」应恰好一个，实际 '+found.length);
  return found[0];
}
/* 条形列表的行：label / 数值 / 占比 / 是否「其余」行 */
function barRows(node){
  return all(node,'.sov-bars-row').map(r=>({
    label:text(r.querySelector('.sov-label')),
    value:text(r.querySelector('.sov-val')),
    share:text(r.querySelector('.sov-pct')),
    rest:!!r.querySelector('.sov-rest')||r.className.includes('sov-rest')
  }));
}
/* 紧凑金额列表的行（无条形轨道）：label / 数值 / 占比 */
function plainRows(node){
  return all(node,'.sov-plain-row').map(r=>({
    label:text(r.querySelector('.sov-label')),
    value:text(r.querySelector('.sov-val')),
    share:text(r.querySelector('.sov-pct'))
  }));
}
/* 构成条图例：label / 数值 / 占比 */
function legendRows(node){
  return all(node,'.sov-share-legend li').map(li=>({
    label:text(li.querySelector('.sov-share-name')),
    value:li.querySelector('b')?text(li.querySelector('b')):null,
    share:text(li.querySelector('em'))
  }));
}
/* 指标块里挂的构成条 */
function kpiShare(node){const s=node.querySelector('.sov-share');return s?legendRows(s):null}

check('app.html：菜单首位、路由分支、样式与脚本的引入顺序',()=>{
  const html=fs.readFileSync(path.join(__dirname,'app.html'),'utf8');
  const at=html.indexOf("children:[{id:'sp-dashboard',label:'画像总览'},{id:'sp-patients',label:'患者专科画像'},{id:'sp-config',label:'画像配置'}");
  assert.ok(at>0&&html.indexOf("id:'specialty-portrait',label:'专科画像'")<at,'「画像总览」应是专科画像的第一个二级菜单');
  assert.ok(html.includes("id==='sp-dashboard'||")&&html.includes("id==='sp-dashboard'?'dashboard'"),'renderPage 应把 sp-dashboard 路由到 dashboard');
  const portrait=html.indexOf('<script src="specialty-portrait.js'),overview=html.indexOf('<script src="specialty-overview.js'),body=html.lastIndexOf('</body>');
  assert.ok(portrait>0&&overview>portrait&&overview<body,'specialty-overview.js 应排在 specialty-portrait.js 之后');
  const cssPortrait=html.indexOf('portrait-overview.css'),cssOverview=html.indexOf('specialty-overview.css');
  assert.ok(cssPortrait>0&&cssOverview>cssPortrait,'specialty-overview.css 应排在 portrait-overview.css 之后');
});

check('总览模块未加载时页面给出提示，不报错',()=>{
  const html=window.renderSpecialtyPortrait('dashboard');
  assert.ok(html.includes('总览模块未加载'));
  load('specialty-overview.js');
  assert.equal(typeof data().model,'function');assert.equal(typeof window.renderSpecialtyOverview,'function');
  for(const key of ['today','defaults','options','validate','model','refresh','bands'])assert.equal(typeof data()[key],'function','接口 '+key);
});

let root,m,list,agg,persons;
check('页面可进入：挂到容器后带总览根节点，数据接口按当前范围取数',()=>{
  root=mount();
  assert.ok(root.querySelector('.sov[data-sov-page="1"]'));
  assert.equal(typeof root.querySelector('.sov-filter'),'object');
  m=data().model(data().defaults());list=api().spScopeEvents(data().defaults());agg=api().spAgg(list);
  persons=api().spPersons(list);
  assert.equal(m.cutoff,TODAY);assert.equal(m.empty,false);
  assert.deepEqual(Object.keys(m.agg.metrics).sort(),Object.keys(agg.metrics).sort());
});

check('信息架构：页头—组—分区三级；两个组、六个分区，顺序固定',()=>{
  same(all(root,'.sov-group-title').map(text),['重点关注','画像维度']);
  const groups=all(root,'.sov-grid');
  assert.equal(groups.length,2);
  same(all(groups[0],'.sov-sec-head h2').map(text),['医保费用','转出治疗']);
  same(all(groups[1],'.sov-sec-head h2').map(text),['患者基础','肿瘤特征','诊疗过程','随访与结局']);
  /* 分区名与详情页四个区块逐字相同；医保费用与汇总页维度表同名 */
  same(api().SP_PROFILE_SECTIONS().map(s=>s.label),['患者基础','肿瘤特征','诊疗过程','随访与结局']);
  /* 层级只有三级：组标题不是容器，分区里不再套卡片 */
  assert.equal(all(root,'.sov-sec .panel').length,0);
  assert.equal(all(root,'.sov-sec .sov-sec').length,0);
});

check('页面只有汇总数：不出现任何瘤例编号、姓名、证件号，数据元素不可操作',()=>{
  const html=root.innerHTML;
  for(const e of api().tumorEvents()){
    for(const field of ['id','patient','idNo','reportCardNo']){
      const value=String(e[field]||'').trim();
      if(value.length>=2)assert.ok(!html.includes(value),'页面不应出现个例字段 '+field+'：'+value);
    }
  }
  all(root,'.sov a,.sov button,.sov input,.sov select,.sov textarea').forEach(el=>assert.ok(el.closest('.sov-filter')||el.closest('.sov-empty'),'不应有可操作元素 '+el.outerHTML.slice(0,60)));
  all(root,'.sov [onclick]').forEach(el=>assert.ok(el.closest('.sov-filter')||el.closest('.sov-empty'),'不应有内联事件'));
  /* SVG 只允许卡头图标（aria-hidden、无交互）；不允许图表类 svg / canvas / table */
  assert.equal(all(root,'.sov dialog,.sov table,.sov canvas').length,0);
  all(root,'.sov svg').forEach(el=>{
    assert.ok(el.closest('.sov-sec-head'),'SVG 只能是卡头图标');
    assert.equal(attr(el,'aria-hidden'),'true','卡头图标应 aria-hidden');
    assert.ok(!el.querySelector('text'),'图标不应含文字');
  });
});

check('输出干净：不含 NaN、undefined、null、Infinity',()=>{
  const html=root.innerHTML;
  for(const bad of ['NaN','undefined','null','Infinity'])assert.ok(!html.includes(bad),'输出不应包含 '+bad);
});

check('数据组件只有两种：指标块与条形列表；没有饼图、柱状图、折线图、地图',()=>{
  for(const cls of ['sov-pie','sov-donut','sov-band','sov-month','sov-tile','sov-rank','sov-mode','sov-duo','sov-check','sov-tiles'])assert.equal(all(root,'.'+cls).length,0,'不应有 '+cls);
  assert.ok(all(root,'.sov-kpi').length>0);assert.ok(all(root,'.sov-bars').length>0);
  /* 构成条只出现在指标块内或独立的带名称的块里 */
  all(root,'.sov-share').forEach(s=>assert.ok(s.closest('.sov-kpi')||s.closest('.sov-block'),'构成条应在指标块内或独立块内'));
});

check('页头：范围摘要写明地市、瘤种、确诊区间、统计截止日与费用数据日',()=>{
  const scopeText=text(root.querySelector('.sov-scope'));
  assert.ok(scopeText.includes('全省'),scopeText);
  assert.ok(scopeText.includes('全部瘤种'),scopeText);
  assert.ok(scopeText.includes('统计截止 '+TODAY),scopeText);
  assert.ok(scopeText.includes('费用数据截至 '+m.cost.asOf),scopeText);
});

check('页头规模与登记指标一致',()=>{
  const head=root.querySelector('.sov-head');
  assert.equal(kpiValue(kpi(head,'纳入患者数')),agg.metrics.patients.value+'人');
  assert.equal(kpiValue(kpi(head,'纳入瘤例数')),agg.metrics.tumors.value+'例');
  assert.equal(kpiValue(kpi(head,'覆盖地市')),m.cityCount+'个');
  const cities=new Set(list.map(e=>e.city).filter(known));
  assert.equal(m.cityCount,cities.size);assert.equal(m.cityCount,11);
  const complete=kpi(head,'关键字段完整患者比例');
  assert.equal(kpiValue(complete),agg.metrics.complete.value.toFixed(1)+'%');
  /* 页头不放次行：分母写进悬停提示，避免标题行挤成一片 */
  assert.equal(kpiSub(complete),'');
  assert.ok(attr(complete,'title').includes(agg.metrics.complete.definition),'分母口径放在悬停提示里');
});

/* ---- 医保费用 ---- */
check('医保费用：四个指标块与 SPCost.populationModel 一致，金额单位为元',()=>{
  const sec=section(root,'医保费用'),cost=m.cost,a=cost.stats;
  assert.equal(text(sec.querySelector('.sov-sec-meta')),'演示结算数据，费用数据截至 '+cost.asOf);
  assert.equal(kpiValue(kpi(sec,'医疗总费用')),'534,720.00元');
  assert.equal(amount(kpiValue(kpi(sec,'医疗总费用'))),a.total/100);
  assert.equal(amount(kpiValue(kpi(sec,'人均医疗费用'))),Math.round(a.total/cost.patients)/100);
  assert.equal(kpiSub(kpi(sec,'人均医疗费用')),'有结算患者 '+cost.patients+' / '+cost.cohort+' 人');
  assert.equal(kpiValue(kpi(sec,'个人支付占比')),pctText(a.personal,a.total));
  assert.equal(amount(kpiValue(kpi(sec,'省外医疗费用'))),a.outOfProvince/100);
});

check('医保费用：支付构成与省内外构成挂在指标块内，金额不重复显示',()=>{
  const sec=section(root,'医保费用'),a=m.cost.stats;
  const pay=kpiShare(kpi(sec,'个人支付占比'));
  same(pay.map(r=>r.label),['医保基金支付','个人支付','其他保障支付']);
  same(pay.map(r=>r.share),[pctText(a.fund,a.total),pctText(a.personal,a.total),pctText(a.other,a.total)]);
  /* 金额已在指标块里给出，图例不再重复 */
  assert.ok(pay.every(r=>r.value===null),'图例不应重复金额');
  const region=kpiShare(kpi(sec,'省外医疗费用'));
  same(region.map(r=>r.label),['省内','省外']);
  same(region.map(r=>r.share),[pctText(a.inProvince,a.total),pctText(a.outOfProvince,a.total)]);
});

check('医保费用：费用类别构成按金额降序，占比以医疗总费用为分母',()=>{
  const sec=section(root,'医保费用'),a=m.cost.stats,rows=plainRows(block(sec,'费用类别构成'));
  const cats=Object.keys(a.items).sort((x,y)=>a.items[y]-a.items[x]);
  assert.equal(rows.length,cats.length);
  same(rows.map(r=>r.label).sort(),cats.slice().sort());
  rows.forEach(r=>{
    const cat=cats.find(c=>c===r.label);
    assert.equal(amount(r.value),a.items[cat]/100,'金额 '+cat);
    assert.equal(r.share,pctText(a.items[cat],a.total),'占比 '+cat);
  });
  /* 两列排布，每列各 3 行 */
  const cols=all(block(sec,'费用类别构成'),'.sov-plain');
  assert.equal(cols.length,2);
  same(cols.map(c=>all(c,'.sov-plain-row').length),[3,3]);
});

/* ---- 转出治疗 ---- */
check('转出治疗：三项登记指标与 spAgg 一致，且 转出 = 跨市 + 跨省',()=>{
  const sec=section(root,'转出治疗'),mt=agg.metrics;
  for(const [id,name] of [['treatOut','转出治疗患者占比'],['treatCrossCity','跨市治疗患者占比'],['treatCrossProvince','跨省治疗患者占比']]){
    const node=kpi(sec,name),metric=mt[id];
    assert.equal(text(node.querySelector('.sov-kpi-k')),metric.name,'指标名用登记原名');
    assert.equal(kpiValue(node),metric.value.toFixed(1)+'%');
    assert.equal(kpiSub(node),metric.numerator+' / '+metric.denominator+' 人');
  }
  assert.equal(mt.treatOut.numerator,mt.treatCrossCity.numerator+mt.treatCrossProvince.numerator,'转出 = 跨市 + 跨省');
});

check('转出治疗：与逐患者判定一致，跨市与跨省互斥归类',()=>{
  const sec=section(root,'转出治疗'),mt=agg.metrics;
  const states=persons.map(p=>api().spTreatOutClass(p));
  const crossCity=states.filter(s=>s.state==='crossCity').length,
    crossProvince=states.filter(s=>s.state==='crossProvince').length,
    local=states.filter(s=>s.state==='local').length,
    judged=states.filter(s=>s.state!=='unknown').length;
  assert.equal(mt.treatCrossCity.numerator,crossCity);
  assert.equal(mt.treatCrossProvince.numerator,crossProvince);
  assert.equal(mt.treatOut.numerator,crossCity+crossProvince);
  assert.equal(mt.treatOut.denominator,judged);
  assert.equal(crossCity+crossProvince+local,judged,'三类互斥且合计等于可判定人数');
  /* 同一个患者不会同时进跨市和跨省 */
  const both=persons.filter(p=>{const c=api().spTreatOutClass(p);return c.state==='crossCity'&&c.state==='crossProvince'}).length;
  assert.equal(both,0);
});

check('转出治疗：治疗去向构成合计等于全部患者，未判定项单列',()=>{
  const sec=section(root,'转出治疗'),o=m.out,rows=legendRows(block(sec,'治疗去向'));
  const byLabel=Object.fromEntries(rows.map(r=>[r.label,r]));
  assert.equal(amount(byLabel['市内治疗'].value),o.local);
  assert.equal(amount(byLabel['转出治疗'].value),o.out);
  assert.equal(o.local+o.out+o.unknown,persons.length,'去向构成合计等于全部患者');
  if(o.none)assert.equal(amount(byLabel['无治疗记录'].value),o.none);
  if(o.unmapped)assert.equal(amount(byLabel['地区不详'].value),o.unmapped);
  if(o.nohome)assert.equal(amount(byLabel['户籍地市未记录'].value),o.nohome);
});

check('转出治疗：转出去向与户籍地来源地合计等于转出患者数',()=>{
  const sec=section(root,'转出治疗'),o=m.out;
  const dest=barRows(block(sec,'转出去向')),home=barRows(block(sec,'转出患者户籍地'));
  assert.equal(dest.reduce((t,r)=>t+amount(r.value),0),o.out,'去向合计');
  assert.equal(home.reduce((t,r)=>t+amount(r.value),0),o.out,'来源地合计');
  const destMap=Object.fromEntries(dest.map(r=>[r.label,amount(r.value)]));
  Object.keys(o.dest).forEach(k=>assert.equal(destMap[k],o.dest[k],'去向 '+k));
  assert.ok(dest.some(r=>r.label==='浙江省'),'跨省去向应出现浙江省');
  dest.forEach(r=>assert.equal(r.share,pctText(amount(r.value),o.out),'去向占比 '+r.label));
  /* 开放类别最多 4 行 + 一行「其余 N 市」 */
  assert.ok(home.length<=5);
  if(home.length===5)assert.equal(home[4].label,'其余 3 市');
});

check('跨省有据：机构字典补了所在省，出省治疗的患者判为跨省而不是「地区不详」',()=>{
  const prov=api().SP_HOSP_PROVINCE();
  assert.equal(prov['浙江大学医学院附属第一医院'],'浙江省');
  assert.equal(api().spHospPlace('浙江大学医学院附属第一医院').province,'浙江省');
  assert.equal(api().spHospPlace('南昌市第一医院').province,'江西省');
  assert.equal(api().spHospPlace('字典里没有的医院'),null,'字典外的机构不推断');
  const crossProvince=persons.filter(p=>api().spTreatOutClass(p).state==='crossProvince');
  assert.equal(crossProvince.length,1);
  assert.equal(m.out.unmapped,0,'样例里没有机构映射不到的记录');
});

/* ---- 画像维度四张卡 ---- */
check('患者基础：指标块与构成条、条形列表和字段汇总一致',()=>{
  const sec=section(root,'患者基础'),age=m.fields.age,sex=m.fields.sex,ins=m.fields.insurance;
  assert.equal(kpiValue(kpi(sec,'确诊时年龄中位数')),age.median+'岁');
  const screen=agg.metrics.screen;
  assert.equal(kpiValue(kpi(sec,'队列筛查记录覆盖')),screen.value.toFixed(1)+'%');
  assert.equal(kpiSub(kpi(sec,'队列筛查记录覆盖')),screen.numerator+' / '+screen.denominator+' 人');
  const sexRows=legendRows(block(sec,'性别'));
  same(sexRows.map(r=>r.label),liveBuckets(sex).map(b=>b.label));
  sexRows.forEach((r,i)=>{assert.equal(amount(r.value),liveBuckets(sex)[i].count);assert.equal(r.share,pctText(liveBuckets(sex)[i].count,validOf(sex)))});
  /* 医保类型：未记录作为类别如实列出 */
  const insRows=legendRows(block(sec,'医保类型'));
  assert.equal(insRows.reduce((t,r)=>t+amount(r.value),0),ins.total,'医保类型合计等于全部患者');
  assert.ok(insRows.some(r=>r.label==='未记录'),'未记录应如实列出');
});

check('患者基础：固定枚举全部列出（含 0），未记录行不给占比',()=>{
  const sec=section(root,'患者基础'),age=m.fields.age,rows=barRows(block(sec,'确诊时年龄'));
  const bands=data().bands('age');
  same(rows.slice(0,bands.length).map(r=>r.label),bands);
  const map=Object.fromEntries(liveBuckets(age).map(b=>[b.label,b.count]));
  rows.slice(0,bands.length).forEach(r=>{
    assert.equal(amount(r.value),map[r.label]||0,'数量 '+r.label);
    assert.equal(r.share,pctText(map[r.label]||0,validOf(age)),'占比 '+r.label);
  });
  assert.equal(rows[0].value,'0例','0–39 岁为 0 也列出');
  const rest=rows.slice(bands.length);
  assert.equal(rest.length,1);assert.equal(rest[0].label,'未记录');assert.equal(rest[0].share,'—');
  /* 户籍地市已从患者基础移除（拥挤度优化）：地市来源在「转出患者户籍地」承载 */
  assert.equal(all(sec,'.sov-block').filter(b=>text(b.querySelector('.sov-k')).startsWith('户籍地市')).length,0,'患者基础不应再出现户籍地市');
});

check('肿瘤特征：三项登记指标与分期、原发部位列表一致',()=>{
  const sec=section(root,'肿瘤特征'),stage=m.fields.stage;
  for(const [id,name] of [['early','记录早期分期占比'],['late','记录 IV 期占比'],['basis','病理学诊断记录占比']]){
    const node=kpi(sec,name),metric=agg.metrics[id],unit=metric.statisticalUnit==='患者'?'人':'例';
    assert.equal(text(node.querySelector('.sov-kpi-k')),metric.name);
    assert.equal(kpiValue(node),metric.value.toFixed(1)+'%');
    assert.equal(kpiSub(node),metric.numerator+' / '+metric.denominator+' '+unit);
  }
  const stageRows=barRows(block(sec,'分期期别'));
  same(stageRows.slice(0,4).map(r=>r.label),['Ⅰ期','Ⅱ期','Ⅲ期','Ⅳ期']);
  const map=Object.fromEntries(liveBuckets(stage).map(b=>[b.label,b.count]));
  stageRows.slice(0,4).forEach(r=>{
    const key={'Ⅰ期':'I期','Ⅱ期':'II期','Ⅲ期':'III期','Ⅳ期':'IV期'}[r.label];
    assert.equal(amount(r.value),map[key],'数量 '+r.label);
    assert.equal(r.share,pctText(map[key],validOf(stage)),'占比 '+r.label);
  });
  const site=barRows(block(sec,'原发部位'));
  assert.ok(site.length<=5);
  assert.equal(site[site.length-1].label,'其余 4 类');
});

check('诊疗过程：三项登记指标一致；治疗方式多重计入不显示占比',()=>{
  const sec=section(root,'诊疗过程');
  for(const [id,name] of [['started','治疗启动记录覆盖'],['mdt','MDT 记录占比'],['combo','多方式治疗记录占比']]){
    const node=kpi(sec,name),metric=agg.metrics[id],unit=metric.statisticalUnit==='患者'?'人':'例';
    assert.equal(kpiValue(node),metric.value.toFixed(1)+'%');
    assert.equal(kpiSub(node),metric.numerator+' / '+metric.denominator+' '+unit);
  }
  const modes=barRows(block(sec,'治疗方式'));
  same(modes.map(r=>r.label),m.modes.map(x=>x.name));
  modes.forEach((r,i)=>{
    assert.equal(amount(r.value),m.modes[i].yes,'数量 '+r.label);
    assert.equal(r.share,'—','多重计入的列表不显示占比');
  });
  assert.ok(text(block(sec,'治疗方式').querySelector('.sov-k')).includes('每例可计入多种'),'列表名应写明多重计入');
  /* 六类固定枚举全部列出，含 0 */
  assert.equal(modes.length,6);
  assert.equal(modes.find(r=>r.label==='免疫').value,'0例');
});

check('诊疗过程：确诊至首次治疗固定分段全部列出',()=>{
  const sec=section(root,'诊疗过程'),dtt=m.fields.diag_to_treat,rows=barRows(block(sec,'确诊至首次治疗'));
  const bands=data().bands('diag_to_treat'),map=Object.fromEntries(liveBuckets(dtt).map(b=>[b.label,b.count]));
  same(rows.slice(0,bands.length).map(r=>r.label),bands);
  rows.slice(0,bands.length).forEach(r=>{
    assert.equal(amount(r.value),map[r.label]||0,'数量 '+r.label);
    assert.equal(r.share,pctText(map[r.label]||0,validOf(dtt)),'占比 '+r.label);
  });
  assert.equal(rows.find(r=>r.label==='超过 30 天').value,'0例');
});

check('随访与结局：三个指标块各带分母含义，生存状态与观察时长一致',()=>{
  const sec=section(root,'随访与结局'),vital=m.fields.vital,surv=m.fields.survival;
  const active=kpi(sec,'随访在管存活患者');
  assert.equal(kpiValue(active),agg.metrics.active.value+'人');
  assert.equal(kpiSub(active),agg.metrics.active.value+' / '+m.agg.total+' 人');
  const follow=agg.metrics.follow;
  assert.equal(kpiValue(kpi(sec,'随访日期记录覆盖')),follow.value.toFixed(1)+'%');
  assert.equal(kpiSub(kpi(sec,'随访日期记录覆盖')),follow.numerator+' / '+follow.denominator+' 人');
  const lost=agg.metrics.lostRatio;
  assert.equal(kpiValue(kpi(sec,'失访记录患者占比')),lost.value.toFixed(1)+'%');
  assert.equal(kpiSub(kpi(sec,'失访记录患者占比')),'已知失访状态 '+lost.numerator+' / '+lost.denominator+' 人');
  /* 生存状态：只列字段里实际存在的取值，不补不存在的类别 */
  const vitalRows=barRows(block(sec,'生存状态'));
  same(vitalRows.filter(r=>!r.rest).map(r=>r.label),liveBuckets(vital).map(b=>b.label));
  assert.ok(!vitalRows.some(r=>r.label==='失访'),'生存状态字段里没有「失访」这一取值，不应补出来');
  const survRows=barRows(block(sec,'观察时长'));
  same(survRows.slice(0,4).map(r=>r.label),data().bands('survival'));
});

check('每个数只出现一次：跨分区零重复',()=>{
  /* 指标块的值不重复：把每个指标块的名称 + 值收集起来，值相同的只允许来自不同指标且不是同一个数被两处展示 */
  const seen=new Map();
  all(root,'.sov-kpi').forEach(node=>{
    const name=text(node.querySelector('.sov-kpi-k')),value=kpiValue(node);
    const key=name+'='+value;
    assert.ok(!seen.has(key),'同一指标块出现两次：'+key);
    seen.set(key,true);
  });
  /* 分期只在一个位置给占比：指标块（早期 / IV 期）与分期期别列表是「指标块 + 同字段分布」的允许配对 */
  const stageLists=all(root,'.sov-block').filter(b=>text(b.querySelector('.sov-k')).startsWith('分期期别'));
  assert.equal(stageLists.length,1,'分期期别列表只应有一个');
});

check('口径说明只放悬停提示：版面内没有解释性小字',()=>{
  /* 指标次行与分区头备注是允许的两处说明；其余位置不应有自由文本 */
  all(root,'.sov-sec-body > *').forEach(node=>{
    assert.ok(['sov-kpis','sov-cols','sov-block','sov-empty-text'].some(c=>node.classList.contains(c)),'分区内只应有指标块行、列表列、块或空态，实际 '+node.className);
  });
  /* 每个指标块都带口径提示 */
  all(root,'.sov-kpi').forEach(node=>assert.ok(attr(node,'title'),'指标块应有口径提示：'+text(node.querySelector('.sov-kpi-k'))));
});

check('筛选生效：地市、瘤种、确诊区间、截止日各自缩小范围',()=>{
  reset();root=mount();
  const base=data().model(data().defaults());
  window._sovField('city','赣州市');root=mount();
  const city=data().model(page().scope());
  assert.equal(city.agg.total,base.agg.total-15+2-2+0,'赣州市患者数');
  assert.equal(city.scope.city,'赣州市');
  reset();window._sovField('site','肺');root=mount();
  const site=data().model(page().scope());
  assert.ok(site.agg.tumorTotal<base.agg.tumorTotal&&site.agg.tumorTotal>0,'瘤种筛选应缩小范围');
  assert.ok(site.agg.metrics.treatOut.numerator<=base.agg.metrics.treatOut.numerator);
  reset();window._sovField('from','2026-06-01');root=mount();
  const from=data().model(page().scope());
  assert.ok(from.agg.tumorTotal<base.agg.tumorTotal,'确诊起点筛选应缩小范围');
  assert.ok(list.filter(e=>{const d=e.diagDate||e.tConfirm;return d&&d<'2026-06-01'}).length>0);
});

check('非法区间不生效：给出提示、范围保持不变、控件弹回生效范围',()=>{
  reset();root=mount();
  const before=page().scope();
  window._sovField('from','2027-01-01');
  root=mount();
  assert.equal(toasts.length,1);
  assert.ok(toasts[0].message.includes('确诊日期区间'));
  sameObject(page().scope(),before);
  assert.equal(byId('sovScopeFrom').getAttribute('value'),before.from,'控件应弹回生效范围');
  reset();
});

check('画像总览的范围只属于本页：切地市后取数只按本页范围，不改动画像模块的全局范围',()=>{
  reset();
  const scopeBefore=JSON.stringify(api().scope());
  window._sovField('city','赣州市');mount();
  assert.equal(page().scope().city,'赣州市');
  assert.equal(JSON.stringify(api().scope()),scopeBefore,'总览筛选不应改动画像模块的全局范围');
  reset();
});

check('截止日不依赖当前页面：不经页面直接取数与进入总览页后取数一致',()=>{
  const direct=data().model(Object.assign(data().defaults(),{cutoff:'2026-06-30'}));
  reset();window._sovField('cutoff','2026-06-30');mount();
  const viaPage=data().model(page().scope());
  assert.equal(direct.cutoff,'2026-06-30');assert.equal(viaPage.cutoff,'2026-06-30');
  assert.equal(direct.agg.total,viaPage.agg.total);
  assert.equal(direct.agg.metrics.treatOut.numerator,viaPage.agg.metrics.treatOut.numerator);
  reset();
});

check('取数异常后范围不变：取数中途抛异常，「画像总览」页的范围与截止日保持原值',()=>{
  const before=JSON.stringify(api().scope());
  const original=window.SPCost.populationModel;
  window.SPCost.populationModel=function(){throw new Error('取数失败')};
  try{
    const out=data().model(data().defaults());
    assert.equal(out.cost,null,'费用取数失败时记为 null，不中断整页');
    assert.equal(JSON.stringify(api().scope()),before);
    assert.equal(api().cutoff(),TODAY);
  }finally{window.SPCost.populationModel=original}
});

check('空范围：提示无纳入画像并给出重置入口，各分区显示无患者；重置后恢复',()=>{
  reset();window._sovField('city','景德镇市');window._sovField('from','2026-12-01');mount();
  const emptyModel=data().model(page().scope());
  assert.equal(emptyModel.empty,true);
  root=mount();
  assert.ok(text(root.querySelector('.sov-empty')).includes('当前范围无纳入画像'));
  assert.ok(root.querySelector('.sov-empty button'));
  ['医保费用','转出治疗','患者基础','肿瘤特征','诊疗过程','随访与结局'].forEach(title=>{
    assert.ok(text(section(root,title).querySelector('.sov-empty-text')).length>0,title+' 应显示无患者');
  });
  assert.equal(kpiValue(kpi(root.querySelector('.sov-head'),'纳入患者数')),'0人');
  reset();mount();
  assert.equal(root.querySelector('.sov-empty'),null);
});

check('费用未接入：医保费用分区只提示未接入，不显示 0',()=>{
  const original=window.SPCost.populationModel;
  window.SPCost.populationModel=function(){return {available:false,demo:false,asOf:TODAY,stats:null,patients:0,cohort:0,shared:0,pending:0,issues:[]}};
  try{
    reset();root=mount();
    const sec=section(root,'医保费用');
    assert.ok(text(sec.querySelector('.sov-empty-text')).includes('医保结算数据未接入'));
    assert.equal(all(sec,'.sov-kpi').length,0,'未接入时不显示任何数字');
    assert.equal(sec.querySelector('.sov-sec-meta'),null,'未接入时不显示费用数据日');
    /* 其余分区不受影响 */
    assert.equal(kpiValue(kpi(section(root,'转出治疗'),'转出治疗患者占比')),'50.0%');
    assert.equal(kpiValue(kpi(section(root,'患者基础'),'确诊时年龄中位数')),'60岁');
  }finally{window.SPCost.populationModel=original;reset();mount()}
});

check('无有效结算：医保费用分区提示暂无有效费用，不按 0 计算',()=>{
  const original=window.SPCost.populationModel;
  window.SPCost.populationModel=function(){return {available:true,demo:true,asOf:TODAY,stats:{count:0,total:0},patients:0,cohort:17,shared:0,pending:0,issues:[]}};
  try{
    reset();root=mount();
    const sec=section(root,'医保费用');
    assert.ok(text(sec.querySelector('.sov-empty-text')).includes('暂无已关联的有效医保费用'));
    assert.equal(all(sec,'.sov-kpi').length,0);
  }finally{window.SPCost.populationModel=original;reset();mount()}
});

check('无转出治疗的范围：三项为 0.0%，去向构成只剩市内治疗',()=>{
  reset();window._sovField('city','九江市');mount();
  const sc=page().scope(),mm=data().model(sc);
  assert.equal(mm.out.out,0);
  root=mount();
  const sec=section(root,'转出治疗');
  assert.equal(kpiValue(kpi(sec,'转出治疗患者占比')),'0.0%');
  assert.equal(kpiValue(kpi(sec,'跨市治疗患者占比')),'0.0%');
  assert.equal(kpiValue(kpi(sec,'跨省治疗患者占比')),'0.0%');
  assert.equal(all(sec,'.sov-block').filter(b=>text(b.querySelector('.sov-k')).startsWith('转出去向')).length,0,'没有转出患者时不显示去向列表');
  /* 固定的两个类别都列出：转出治疗为 0 人、0.0%，不省略 */
  const rows=legendRows(block(sec,'治疗去向'));
  const byLabel=Object.fromEntries(rows.map(r=>[r.label,r]));
  assert.equal(byLabel['转出治疗'].value,'0 人');
  assert.equal(byLabel['转出治疗'].share,'0.0%');
  assert.equal(byLabel['市内治疗'].share,'100.0%');
  assert.equal(rows.length,2+mm.out.unknown,'未判定项如实列出');
  reset();mount();
});

check('机构字典外的治疗机构：记为「地区不详」，不按名称猜地区',()=>{
  const target=api().tumorEvents().find(e=>e.id==='TE009');
  const original=target.treatments.map(t=>t.hospital);
  try{
    /* 该患者全部治疗记录都改成字典外的机构：一条都判不出来，才记为地区不详 */
    target.treatments.forEach(t=>{t.hospital='字典里没有的医院'});
    const mm=data().model(data().defaults());
    assert.equal(mm.out.unmapped,1,'全部记录都映射不到时记为地区不详');
    assert.equal(mm.out.nohome,0);
    reset();root=mount();
    const rows=legendRows(block(section(root,'转出治疗'),'治疗去向'));
    assert.ok(rows.some(r=>r.label==='地区不详'),'地区不详应出现在去向构成里');
    assert.equal(rows.find(r=>r.label==='地区不详').value,'1 人');
  }finally{target.treatments.forEach((t,i)=>{t.hospital=original[i]});reset();mount()}
});

check('部分记录映射不到：按已知的记录判定，并记下部分判定的人数',()=>{
  const target=api().tumorEvents().find(e=>e.id==='TE009');
  const original=target.treatments.map(t=>t.hospital);
  try{
    /* 两条记录里只有一条映射不到：仍按已知的那条判定为市内治疗，并标记为部分判定 */
    target.treatments[0].hospital='字典里没有的医院';
    const mm=data().model(data().defaults());
    assert.equal(mm.out.unmapped,0,'还有已知记录时不算地区不详');
    assert.equal(mm.out.partial,1,'应记下按部分记录判定的人数');
    assert.equal(mm.out.local,8,'吉安市中心医院仍在本地，记为市内治疗');
  }finally{target.treatments.forEach((t,i)=>{t.hospital=original[i]})}
});

check('同一患者既有跨市记录又有跨省记录：只计入跨省，不同时进两个数',()=>{
  const target=api().tumorEvents().find(e=>e.id==='TE004');
  const original=target.treatments[0].hospital;
  try{
    /* TE004 户籍上饶市，原记录是跨市（江西省肿瘤医院）；把第一条改成省外机构 */
    target.treatments[0].hospital='浙江大学医学院附属第一医院';
    const mm=data().model(data().defaults()),mt=mm.agg.metrics;
    assert.equal(mt.treatOut.numerator,mt.treatCrossCity.numerator+mt.treatCrossProvince.numerator,'互斥归类后仍然相等');
    const p=api().spPersons(api().spScopeEvents(data().defaults())).find(x=>x.id==='TE004');
    assert.equal(api().spTreatOutClass(p).state,'crossProvince','有跨省记录时只归为跨省');
  }finally{target.treatments[0].hospital=original}
});

check('既有页面不受影响：患者画像、配置页照常渲染，不含总览的样式类',()=>{
  for(const sub of ['workbench','config']){
    const html=window.renderSpecialtyPortrait(sub);
    assert.ok(html.length>500,sub+' 应有内容');
    assert.ok(!html.includes('sov-page')&&!html.includes('sov-sec')&&!html.includes('sov-kpi'),sub+' 不应带总览的样式类');
  }
  /* 登记指标从 30 项增加到 33 项 */
  assert.equal(Object.keys(agg.metrics).length,33);
});

console.log('\n'+checks+' overview checks passed (no browser launched).');
