/* 画像总览：二级菜单「画像总览」，只做汇总呈现。
   页面只有汇总后的总数、占比和构成，不做下钻、不列个案；唯一的交互是范围筛选。
   统计口径全部经 window.SP_OVERVIEW_DATA.model 取自 specialty-portrait.js 的既有函数，本文件不做任何统计。
   信息架构：页头（范围与规模）→ 组「重点关注」（医保费用、转出治疗）→ 组「画像维度」（患者基础、肿瘤特征、诊疗过程、随访与结局）。
   数据组件只有两种：指标块 .sov-kpi 与条形列表 .sov-bars；构成条 .sov-share 只作为指标块的一部分或独立的带名称的条出现。
   规范见 docs/画像总览_信息架构与设计规范_v1.md。 */
(function(){ 'use strict';
var scope=null,model=null;
function data(){return window.SP_OVERVIEW_DATA||null}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function nil(v){return v===null||v===undefined}
function int(v){return Math.round(v).toLocaleString('zh-CN')}
/* 费用模块内部金额单位是分，这里换算成元并保留 2 位小数，与详情页一致 */
function yuan(cents){return nil(cents)?'—':(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}
function pct(n,d){return nil(n)||!d?'—':(n/d*100).toFixed(1)+'%'}
/* 指标值统一一位小数：50.0%、100.0%；整数也不省小数位，避免同一行里 100% 与 94.4% 两种写法 */
function oneDec(v){return nil(v)?'—':(Math.round(v*10)/10).toFixed(1)}
/* 一个数最多一位小数：60 岁、8 天 */
function one(v){return nil(v)?'—':String(Math.round(v*10)/10)}

/* ---- 颜色：跟着取值走，不跟着图走；只用宿主令牌 ----
   橙色在本页只有一个含义：流出去（转出治疗、省外费用）。支付构成、性别、医保类型等未登记的类别按蓝色明度阶排。 */
var C={p600:'var(--color-primary-600)',p400:'var(--color-primary-400)',p300:'var(--color-primary-300)',
  out:'var(--color-warning-solid)',early:'var(--color-success-solid)',lost:'var(--color-danger-solid)',
  dead:'var(--color-gray-500)',none:'var(--color-gray-400)'};
var SEQ=[C.p600,C.p400,C.p300];
var STAGE_ORDER=['I期','II期','III期','IV期'],STAGE_TEXT={'I期':'Ⅰ期','II期':'Ⅱ期','III期':'Ⅲ期','IV期':'Ⅳ期'};
var STAGE_COLOR={'I期':C.early,'II期':C.early,'III期':C.out,'IV期':C.out};
var VITAL_COLOR={'存活':C.early,'存活（带瘤）':C.out,'死亡':C.dead,'失访':C.lost};

/* ---- 两种数据组件 ---- */
/* 指标块：名称 → 数值 + 单位 → 次行（可选）→ 构成条（可选）。次行只写分母或占比 */
function kpi(name,value,unit,sub,title,share){
  var v=String(value);
  return '<div class="sov-kpi" title="'+esc(title||'')+'"><div class="sov-kpi-k">'+esc(name)+'</div>'+
    '<div class="sov-kpi-v">'+esc(v)+(v==='—'||!unit?'':'<small>'+esc(unit)+'</small>')+'</div>'+
    (sub?'<div class="sov-kpi-s">'+esc(sub)+'</div>':'')+(share||'')+'</div>'
}
/* 构成条：类别合计等于全体时用；items = [{label,value,color}]，分母是 items 的合计。
   fmt 缺省按整数计数；金额传 yuan（value 的单位是分）。
   showCount 为假时图例只给占比：金额已在指标块里给出，图例再写一遍既重复又会把图例撑成两行。
   图例每项固定宽度（--item），各项对齐成列：类别名 5 个字以内、计数 5 位数、占比 6 字符 */
function shareBar(items,unit,fmt,showCount){
  var total=items.reduce(function(s,x){return s+x.value},0),show=fmt||int,itemW=0;
  if(!total)return '';
  items.forEach(function(x){
    var w=String(x.label).length*14+(showCount===false?0:(String(show(x.value)).length+2)*9+8)+62;
    if(w>itemW)itemW=w
  });
  var h='<div class="sov-share"><div class="sov-share-bar">';
  items.forEach(function(x){if(x.value)h+='<span style="width:'+(x.value/total*100)+'%;background:'+x.color+'"></span>'});
  h+='</div><ul class="sov-share-legend" style="--item:'+Math.ceil(itemW)+'px">';
  items.forEach(function(x){
    h+='<li><i style="background:'+x.color+'"></i><span class="sov-share-name" title="'+esc(x.label)+'">'+esc(x.label)+'</span>'+
      (showCount===false?'':'<b>'+show(x.value)+' '+esc(unit)+'</b>')+'<em>'+pct(x.value,total)+'</em></li>'
  });
  return h+'</ul></div>'
}
/* 独立成块的构成条：说明的是全体而不是某个指标时用，自带名称 */
function shareBlock(name,items,unit,fmt,showCount){
  var body=shareBar(items,unit,fmt,showCount);
  return body?'<div class="sov-block"><div class="sov-k">'+esc(name)+'</div>'+body+'</div>':''
}
/* 类别列宽度按本列表最长类别名估算：中文与全角符号按 14px，其余按 8px，另留 4px；下限 60px。
   宽度写在 .sov-bars 上（CSS 变量），行内样式只允许这一处 */
function labelWidth(rows){
  var max=0;
  rows.forEach(function(r){
    var w=0;String(r.label).split('').forEach(function(ch){w+=/[\u2e80-\u9fff\uff00-\uffef]/.test(ch)?14:8});
    if(w>max)max=w
  });
  return Math.max(60,Math.ceil(max)+4)
}
/* 轨道至少 80px：两列排布时列宽有限，类别名一长条就只剩 30 多像素，看不出长短差别 */
var TRACK_MIN=80;
/* 条形列表：行 = 类别 + 条 + 数值 + 占比。条长按列表合计的比例；rows = [{label,value,color,rest,noPct}]。
   fmt 缺省按整数计数；金额传 yuan（value 的单位是分）。
   compact 为真时把六类固定枚举折成两列（每列 3 行），行高不变、标题只出现一次 */
function bars(name,rows,unit,den,note,fmt,compact){
  if(!rows.length)return '';
  var show=fmt||int;
  /* 数值列定宽：按本列表最宽的一行定，条形轨道才能对齐；单位不计入宽度（按数值列宽估算） */
  var valW=0;
  rows.forEach(function(r){var w=String(show(r.value)).length*9+16;if(w>valW)valW=w});
  function body(list){
    var h='<div class="sov-bars" style="--label:'+labelWidth(list)+'px;--val:'+valW+'px">';
    list.forEach(function(r){
      h+='<div class="sov-bars-row'+(r.rest?' sov-rest':'')+'"><span class="sov-label" title="'+esc(r.label)+'">'+esc(r.label)+'</span>'+
        '<span class="sov-track"><span style="width:'+(den?r.value/den*100:0)+'%;background:'+(r.rest?C.none:(r.color||C.p600))+'"></span></span>'+
        '<span class="sov-num"><span class="sov-val">'+show(r.value)+'<small>'+esc(unit)+'</small></span>'+
        (r.noPct?'<span class="sov-pct">—</span>':'<span class="sov-pct">'+pct(r.value,den)+'</span>')+'</span></div>'
    });
    return h+'</div>'
  }
  var h='<div class="sov-block"><div class="sov-k">'+esc(name)+(note?'<span class="sov-k-note">'+esc(note)+'</span>':'')+'</div>';
  if(compact&&rows.length>3){
    var half=Math.ceil(rows.length/2);
    h+='<div class="sov-cols">'+body(rows.slice(0,half))+body(rows.slice(half))+'</div>'
  }else h+=body(rows);
  return h+'</div>'
}
/* 开放类别：按数量降序最多列 4 类，其余合并为一行；unitName 是类别的量词（地市用「市」，瘤种用「类」） */
function openRows(pairs,unitName){
  var sorted=pairs.slice().sort(function(a,b){return b[1]-a[1]||String(a[0]).localeCompare(String(b[0]),'zh-CN')}),
    head=sorted.slice(0,4),rest=sorted.slice(4),rows=head.map(function(p){return {label:p[0],value:p[1]}});
  if(rest.length)rows.push({label:'其余 '+rest.length+' '+unitName,value:rest.reduce(function(s,p){return s+p[1]},0),rest:true});
  return rows
}
/* 固定枚举：全部列出，数量为 0 也列出；非有效记录（未记录等）单列一行，不给占比。
   labels 缺省时按字段汇总里出现过的有效取值列出（生存状态这类没有固定枚举表的字段用） */
function fixedRows(summary,labels,colorOf){
  var rows=[],by={};
  summary.buckets.forEach(function(b){by[b.state==='valid'?b.label:'_'+b.state]=b});
  (labels||summary.buckets.filter(function(b){return b.state==='valid'}).map(function(b){return b.label})).forEach(function(l){
    var b=by[l];rows.push({label:l,value:b?b.count:0,color:colorOf?colorOf(l):null})
  });
  ['missing','conflict','na'].forEach(function(state){
    var b=by['_'+state];if(b&&b.count)rows.push({label:b.label,value:b.count,rest:true,noPct:true})
  });
  return rows
}
function fieldUnit(summary){return summary.field.unit==='患者'?'人':'例'}
/* 字段的有效记录合计：条形列表的占比分母 */
function validOf(summary){return summary.buckets.filter(function(b){return b.state==='valid'}).reduce(function(s,b){return s+b.count},0)}
function empty(text){return '<div class="sov-empty-text">'+esc(text)+'</div>'}

/* ---- 页头：范围与规模 ---- */
function head(){
  var d=data(),m=model.agg.metrics,scopeText=[scope.city||'全省',scope.site?'瘤种 '+scope.site:'全部瘤种',
    '确诊 '+(scope.from||'不限')+' 至 '+(scope.to||scope.cutoff),'统计截止 '+scope.cutoff];
  if(model.cost&&model.cost.available&&model.cost.asOf&&model.cost.asOf<scope.cutoff)scopeText.push('费用数据截至 '+model.cost.asOf);
  function item(name,value,unit,sub,title){
    return '<div class="sov-kpi" title="'+esc(title||'')+'"><div class="sov-kpi-k">'+esc(name)+'</div>'+
      '<div class="sov-kpi-v">'+esc(value)+(value==='—'?'':'<small>'+esc(unit)+'</small>')+'</div>'+
      (sub?'<div class="sov-kpi-s">'+esc(sub)+'</div>':'')+'</div>'
  }
  var complete=m.complete;
  return '<header class="sov-head"><div class="sov-title-row"><h1 class="sov-title">画像总览</h1>'+
    '<span class="sov-tag">示例数据</span>'+
    '<div class="sov-scale"><span class="sov-scale-k">规模与数据质量</span>'+
    item('纳入患者数',int(model.agg.total),'人','',m.patients.definition)+
    item('纳入瘤例数',int(model.agg.tumorTotal),'例','',m.tumors.definition)+
    item('覆盖地市',int(model.cityCount),'个','','瘤例户籍地市去重计数，未记录不计')+
    item('关键字段完整患者比例',complete.value===null?'—':oneDec(complete.value),complete.value===null?'':'%',
      complete.value===null?complete.status:complete.numerator+' / '+complete.denominator+' 人',complete.definition)+
    '</div></div>'+
    '<div class="sov-scope">'+esc(scopeText.join('　'))+'</div>'+filter()+'</header>'
}

/* ---- 筛选：全页唯一的交互 ---- */
function options(list,all,current){
  return '<option value="">'+esc(all)+'</option>'+list.map(function(v){return '<option value="'+esc(v)+'"'+(v===current?' selected':'')+'>'+esc(v)+'</option>'}).join('')
}
function filter(){
  var d=data(),o=d.options();
  function item(id,label,control){return '<label class="sov-filter-item"><span>'+esc(label)+'</span>'+control+'</label>'}
  function date(id,field){return '<input type="date" id="'+id+'" value="'+esc(scope[field])+'" max="'+d.today()+'" onchange="window._sovField(\''+field+'\',this.value)">'}
  return '<div class="sov-filter" role="search" aria-label="总览范围">'+
    item('sovScopeCity','户籍地市','<select id="sovScopeCity" onchange="window._sovField(\'city\',this.value)">'+options(o.cities,'全省',scope.city)+'</select>')+
    item('sovScopeSite','瘤种','<select id="sovScopeSite" onchange="window._sovField(\'site\',this.value)">'+options(o.sites,'全部病种',scope.site)+'</select>')+
    item('sovScopeFrom','确诊开始日期',date('sovScopeFrom','from'))+
    item('sovScopeTo','确诊结束日期',date('sovScopeTo','to'))+
    item('sovScopeCutoff','统计截止日',date('sovScopeCutoff','cutoff'))+
    '<button type="button" class="btn btn-ghost btn-sm" onclick="window._sovReset()">重置</button></div>'
}

/* ---- 分区骨架 ---- */
function section(id,title,body,meta){
  return '<section class="panel sov-sec" aria-labelledby="'+id+'"><div class="sov-sec-head"><h2 id="'+id+'">'+esc(title)+'</h2>'+
    (meta?'<span class="sov-sec-meta">'+esc(meta)+'</span>':'')+'</div><div class="sov-sec-body">'+body+'</div></section>'
}
function group(title,body,cls){return '<h2 class="sov-group-title">'+esc(title)+'</h2><div class="sov-grid'+(cls?' '+cls:'')+'">'+body+'</div>'}

/* ---- 医保费用 ---- */
function costSection(){
  var m=model.cost,body,meta='';
  if(!m||!m.available)body=empty('医保结算数据未接入');
  else if(!m.stats||!m.stats.count)body=empty('当前范围暂无已关联的有效医保费用');
  else{
    var a=m.stats,pay=a.paymentComplete&&!nil(a.personal)&&!nil(a.total),hasItems=a.itemsComplete&&Object.keys(a.items).length>0;
    meta=(m.demo?'演示结算数据，':'')+'费用数据截至 '+m.asOf;
    body='<div class="sov-kpis sov-kpis-2">'+
      kpi('医疗总费用',yuan(a.total),'元','',  '当前范围内已关联到单一瘤例的结算净额，退款已冲减')+
      kpi('人均医疗费用',m.patients?yuan(Math.round(a.total/m.patients)):'—',m.patients?'元':'','有结算患者 '+m.patients+' / '+m.cohort+' 人','医疗总费用 ÷ 有结算患者数')+
      kpi('个人支付占比',pay?oneDec(a.personal/a.total*100):'—',pay?'%':'',pay?'':'支付拆分待补全或核对',
        '个人支付 ÷ 医疗总费用；构成条为支付构成',
        pay?shareBar([{label:'医保基金支付',value:a.fund,color:C.p600},{label:'个人支付',value:a.personal,color:C.p400},{label:'其他保障支付',value:a.other,color:C.p300}],'元',yuan,false):'')+
      kpi('省外医疗费用',nil(a.outOfProvince)?'—':yuan(a.outOfProvince),nil(a.outOfProvince)?'':'元',
        nil(a.outOfProvince)?'结算记录的医疗机构所在地缺失':'',
        '医疗机构所在地在江西省外的结算金额；构成条为省内 / 省外',
        nil(a.outOfProvince)?'':shareBar([{label:'省内',value:a.inProvince,color:C.p600},{label:'省外',value:a.outOfProvince,color:C.out}],'元',yuan,false))+
      '</div>'+
      /* 费用类别内部单位是分，列表统一按元显示；六类分两列排（每列 3 行），避免首屏被这一块撑高 */
      (hasItems?bars('费用类别构成',Object.keys(a.items).map(function(k){return {label:k,value:a.items[k]}}).sort(function(x,y){return y.value-x.value}),'元',a.total,'',yuan,true):'')
  }
  return section('sovCostTitle','医保费用',body,meta)
}

/* ---- 转出治疗 ---- */
function outSection(){
  if(model.empty)return section('sovOutTitle','转出治疗',empty('当前范围无患者'));
  var o=model.out,mt=model.agg.metrics,judged=o.judged;
  /* 转出去向里跨省的去向是省份：模型把每个去向按省 / 市分别记在 out.destProvince / out.destCity，不靠名称判断 */
  var notes=[];
  if(o.none)notes.push('无治疗记录 '+o.none+' 人');
  if(o.unmapped)notes.push('地区不详 '+o.unmapped+' 人');
  if(o.nohome)notes.push('户籍地市未记录 '+o.nohome+' 人');
  var sub=function(id){var m=mt[id];return m.value===null?m.status:pct(m.numerator,m.denominator)+'（'+m.numerator+' / '+m.denominator+' 人）'};
  var body='<div class="sov-kpis sov-kpis-3">'+
    kpi('转出治疗患者占比',mt.treatOut.value===null?'—':oneDec(mt.treatOut.value),mt.treatOut.value===null?'':'%',sub('treatOut'),mt.treatOut.definition)+
    kpi('跨市治疗患者占比',mt.treatCrossCity.value===null?'—':oneDec(mt.treatCrossCity.value),mt.treatCrossCity.value===null?'':'%',sub('treatCrossCity'),mt.treatCrossCity.definition)+
    kpi('跨省治疗患者占比',mt.treatCrossProvince.value===null?'—':oneDec(mt.treatCrossProvince.value),mt.treatCrossProvince.value===null?'':'%',sub('treatCrossProvince'),mt.treatCrossProvince.definition)+
    '</div>'+
    shareBlock('治疗去向',[
      {label:'市内治疗',value:o.local,color:C.p600},
      {label:'转出治疗',value:o.out,color:C.out}
    ].concat(notes.map(function(t){return {label:t.replace(/ \d+ 人$/,''),value:Number(/(\d+) 人/.exec(t)[1]),color:C.none}})),'人')+
    '<div class="sov-cols">'+
    bars('转出去向',Object.keys(o.dest).map(function(k){return {label:k,value:o.dest[k],color:o.destProvince[k]?C.out:null}}),'人',o.out)+
    bars('转出患者户籍地',openRows(Object.keys(o.home).map(function(k){return [k,o.home[k]]}),'市'),'人',o.out)+
    '</div>'
  return section('sovOutTitle','转出治疗',body,notes.length?'去向可判定 '+judged+' 人，另有 '+notes.join('、'):'去向可判定 '+judged+' 人')
}

/* ---- 画像维度四张卡 ---- */
function burdenSection(){
  if(model.empty)return section('sovBurdenTitle','患者基础',empty('当前范围无患者'));
  var age=model.fields.age,sex=model.fields.sex,ins=model.fields.insurance,mt=model.agg.metrics;
  var sexItems=sex.buckets.filter(function(b){return b.state==='valid'}).map(function(b,i){return {label:b.label,value:b.count,color:SEQ[i%SEQ.length]}});
  var insItems=ins.buckets.filter(function(b){return b.state==='valid'}).map(function(b,i){return {label:b.label,value:b.count,color:SEQ[i%SEQ.length]}})
    .concat(ins.buckets.filter(function(b){return b.state!=='valid'&&b.count}).map(function(b){return {label:b.label,value:b.count,color:C.none}}));
  var body='<div class="sov-kpis sov-kpis-2">'+
    kpi('确诊时年龄中位数',age.median===null?'—':one(age.median),age.median===null?'':'岁','',age.field.rule)+
    kpi('队列筛查记录覆盖',mt.screen.value===null?'—':oneDec(mt.screen.value),mt.screen.value===null?'':'%',
      mt.screen.value===null?mt.screen.status:mt.screen.numerator+' / '+mt.screen.denominator+' 人',mt.screen.definition)+
    '</div>'+
    '<div class="sov-cols">'+shareBlock('性别',sexItems,'人')+shareBlock('医保类型',insItems,'人')+'</div>'+
    '<div class="sov-cols">'+
    bars('确诊时年龄',fixedRows(age,data().bands('age')),'例',validOf(age))+
    bars('户籍地市',openRows(model.cityRows.map(function(r){return [r.city,r.n]}),'市'),'人',model.agg.total)+
    '</div>'
  return section('sovBurdenTitle','患者基础',body)
}
function tumorSection(){
  if(model.empty)return section('sovTumorTitle','肿瘤特征',empty('当前范围无患者'));
  var stage=model.fields.stage,mt=model.agg.metrics;
  function rate(id){
    var m=mt[id],unit=m.statisticalUnit==='患者'?'人':'例';
    return kpi(m.name,m.value===null?'—':oneDec(m.value),m.value===null?'':'%',
      m.value===null?m.status:m.numerator+' / '+m.denominator+' '+unit,m.definition)
  }
  var siteRows=openRows(model.bySite.filter(function(r){return r.label!=='未记录'}).map(function(r){return [r.label,r.n]}),'类');
  var siteTotal=model.bySite.filter(function(r){return r.label!=='未记录'}).reduce(function(s,r){return s+r.n},0);
  var body='<div class="sov-kpis sov-kpis-3">'+rate('early')+rate('late')+rate('basis')+'</div>'+
    '<div class="sov-cols">'+
    bars('原发部位',siteRows,'例',siteTotal)+
    bars('分期期别',fixedRows(stage,STAGE_ORDER,function(l){return STAGE_COLOR[l]}).map(function(r){r.label=STAGE_TEXT[r.label]||r.label;return r}),'例',validOf(stage))+
    '</div>'
  return section('sovTumorTitle','肿瘤特征',body)
}
function treatSection(){
  if(model.empty)return section('sovTreatTitle','诊疗过程',empty('当前范围无患者'));
  var dtt=model.fields.diag_to_treat,mt=model.agg.metrics;
  function rate(id){
    var m=mt[id],unit=m.statisticalUnit==='患者'?'人':'例';
    return kpi(m.name,m.value===null?'—':oneDec(m.value),m.value===null?'':'%',
      m.value===null?m.status:m.numerator+' / '+m.denominator+' '+unit,m.definition)
  }
  /* 每例可计入多种治疗方式：合计超过 100%，所以不显示占比，只显示例数 */
  var modeRows=model.modes.map(function(x){return {label:x.name,value:x.yes}});
  var body='<div class="sov-kpis sov-kpis-3">'+rate('started')+rate('mdt')+rate('combo')+'</div>'+
    '<div class="sov-cols">'+
    bars('治疗方式',modeRows,'例',0,'每例可计入多种，共 '+model.modes[0].total+' 例')+
    bars('确诊至首次治疗',fixedRows(dtt,data().bands('diag_to_treat')),'例',validOf(dtt))+
    '</div>'
  return section('sovTreatTitle','诊疗过程',body)
}
function outcomeSection(){
  if(model.empty)return section('sovOutcomeTitle','随访与结局',empty('当前范围无患者'));
  var vital=model.fields.vital,surv=model.fields.survival,mt=model.agg.metrics;
  function rate(id,denText){
    var m=mt[id],unit=m.statisticalUnit==='患者'?'人':'例';
    return kpi(m.name,m.value===null?'—':oneDec(m.value),m.value===null?'':'%',
      m.value===null?m.status:(denText||m.numerator+' / '+m.denominator+' '+unit),m.definition)
  }
  var body='<div class="sov-kpis sov-kpis-3">'+
    kpi('随访在管存活患者',mt.active.value===null?'—':int(mt.active.value),mt.active.value===null?'':'人',
      mt.active.value===null?mt.active.status:int(mt.active.value)+' / '+model.agg.total+' 人',mt.active.definition)+
    rate('follow')+
    rate('lostRatio','已知失访状态 '+mt.lostRatio.numerator+' / '+mt.lostRatio.denominator+' 人')+
    '</div>'+
    '<div class="sov-cols">'+
    bars('生存状态',fixedRows(vital,null,function(l){return VITAL_COLOR[l]}),'例',validOf(vital))+
    bars('观察时长（推算）',fixedRows(surv,data().bands('survival')),'例',validOf(surv))+
    '</div>'
  return section('sovOutcomeTitle','随访与结局',body)
}

/* ---- 页面骨架 ---- */
function emptyNotice(){
  return '<div class="panel sov-empty"><span>当前范围无纳入画像</span><button type="button" class="btn btn-outline btn-sm" onclick="window._sovReset()">重置筛选条件</button></div>'
}
function render(){
  var d=data();
  if(!d)return '<div class="panel"><div class="panel-body" style="padding:18px;color:var(--color-text-muted)">总览模块未加载</div></div>';
  if(!scope)scope=d.defaults();
  model=d.model(scope);
  return '<div class="sov" data-sov-page="1">'+head()+(model.empty?emptyNotice():'')+
    group('重点关注',costSection()+outSection())+
    group('画像维度',burdenSection()+tumorSection()+treatSection()+outcomeSection(),'sov-dims')+'</div>'
}

/* ---- 筛选交互：变更即时生效；非法区间不生效，保留上一次生效的范围 ---- */
var CONTROL={city:'sovScopeCity',site:'sovScopeSite',from:'sovScopeFrom',to:'sovScopeTo',cutoff:'sovScopeCutoff'};
function redraw(field){
  data().refresh();
  var el=field&&document.getElementById(CONTROL[field]);
  if(el&&typeof el.focus==='function')el.focus()
}
window._sovField=function(field,value){
  var d=data();
  if(!d||!CONTROL[field])return;
  var next=Object.assign({},scope);
  next[field]=field==='cutoff'?(value||d.today()):value;
  var err=d.validate(next);
  if(err){if(typeof toast==='function')toast(err,'error')}else scope=next;
  /* 校验不通过也重绘：把控件里的非法值弹回生效范围 */
  redraw(field)
};
window._sovReset=function(){scope=data().defaults();redraw('')};
window.renderSpecialtyOverview=render;
/* 调试导出：仅供本地回归测试使用 */
if(window.__SOV_TEST__)window.__SOV_TEST__={render:render,setScope:function(s){scope=Object.assign({},scope||{},s)},scope:function(){return Object.assign({},scope)},model:function(s){return data().model(s)}};
})();
