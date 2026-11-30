// clinical-archive-module.js
// 临床数据存档：从健康云平台获取的原始数据做存档。
// 单页 ca-archive 承载 7 个功能点：①原始数据存储 ②JSON格式存储 ③字段映射配置
// ④脱敏处理 ⑤版本控制 ⑥查询快照 ⑦导出快照。配置走页面内抽屉，不另开路由。
// 入口：报告卡管理（collection）下二级菜单「临床数据存档」。
(function(){

/* ===================== 数据模型 ===================== */
/* ①原始数据存储：rawJson 为健康云回传原文，不可变；
   ②JSON格式存储：rawJson / current / 各版本 snapshot 均为 JSON 对象；
   ⑤版本控制：versions 记录每次修订，current 指向最新版本 snapshot。 */
var clinicalArchiveRecords=[
  {archiveId:'CA-20260301-0001',source:'省卫健委健康云平台',archiveTime:'2026-03-01 09:18',
   patientId:'PI-360102-0001',caseId:'MZ240501',name:'张伟',idNo:'360102196503121234',
   rawJson:{patient_id:'PI-360102-0001','病历号':'MZ240501','身份证号':'360102196503121234','姓名':'张伟','性别':'男','出生日期':'1965-03-12','确诊日期':'2024-03-15','发病部位':'肺','ICD10':'C34.9','病理类型':'鳞状细胞癌','联系电话':'13800000001',follow_state:'在管',survival_months:3},
   current:{patient_id:'PI-360102-0001','病历号':'MZ240501','身份证号':'360102196503121234','姓名':'张伟','性别':'男','出生日期':'1965-03-12','确诊日期':'2024-03-15','发病部位':'肺','ICD10':'C34.9','病理类型':'鳞状细胞癌','联系电话':'13800000001',follow_state:'在管',survival_months:3},
   versions:[{v:1,time:'2026-03-01 09:18',operator:'系统',reason:'健康云存档',snapshot:{patient_id:'PI-360102-0001','病历号':'MZ240501','身份证号':'360102196503121234','姓名':'张伟','性别':'男','出生日期':'1965-03-12','确诊日期':'2024-03-15','发病部位':'肺','ICD10':'C34.9','病理类型':'鳞状细胞癌','联系电话':'13800000001',follow_state:'在管',survival_months:3}}]},
  {archiveId:'CA-20260303-0007',source:'省卫健委健康云平台',archiveTime:'2026-03-03 14:22',
   patientId:'PI-360103-0002',caseId:'MZ240622',name:'李娜',idNo:'360103197808152345',
   rawJson:{patient_id:'PI-360103-0002','病历号':'MZ240622','身份证号':'360103197808152345','姓名':'李娜','性别':'女','出生日期':'1978-08-15','确诊日期':'2024-02-20','发病部位':'乳房','ICD10':'C50.9','病理类型':'浸润性导管癌','联系电话':'13700000001',follow_state:'在管',survival_months:5},
   current:{patient_id:'PI-360103-0002','病历号':'MZ240622','身份证号':'360103197808152345','姓名':'李娜','性别':'女','出生日期':'1978-08-15','确诊日期':'2024-03-05','发病部位':'乳房','ICD10':'C50.9','病理类型':'浸润性导管癌','联系电话':'13700000001',follow_state:'在管',survival_months:5},
   versions:[
     {v:1,time:'2026-03-03 14:22',operator:'系统',reason:'健康云存档',snapshot:{patient_id:'PI-360103-0002','病历号':'MZ240622','身份证号':'360103197808152345','姓名':'李娜','性别':'女','出生日期':'1978-08-15','确诊日期':'2024-02-20','发病部位':'乳房','ICD10':'C50.9','病理类型':'浸润性导管癌','联系电话':'13700000001',follow_state:'在管',survival_months:5}},
     {v:2,time:'2026-03-05 10:40',operator:'当前用户',reason:'按病理报告修正确诊日期',snapshot:{patient_id:'PI-360103-0002','病历号':'MZ240622','身份证号':'360103197808152345','姓名':'李娜','性别':'女','出生日期':'1978-08-15','确诊日期':'2024-03-05','发病部位':'乳房','ICD10':'C50.9','病理类型':'浸润性导管癌','联系电话':'13700000001',follow_state:'在管',survival_months:5}}
   ]},
  {archiveId:'CA-20260306-0012',source:'省卫健委健康云平台',archiveTime:'2026-03-06 08:55',
   patientId:'PI-360702-0003',caseId:'MZ240901',name:'王强',idNo:'360702199002283456',
   rawJson:{patient_id:'PI-360702-0003','病历号':'MZ240901','身份证号':'360702199002283456','姓名':'王强','性别':'男','出生日期':'1990-02-28','确诊日期':'2024-06-20','发病部位':'结肠','ICD10':'C18.9','病理类型':'腺癌','联系电话':'13600000001',follow_state:'在管',survival_months:4},
   current:{patient_id:'PI-360702-0003','病历号':'MZ240901','身份证号':'360702199002283456','姓名':'王强','性别':'男','出生日期':'1990-02-28','确诊日期':'2024-06-20','发病部位':'结肠','ICD10':'C18.9','病理类型':'腺癌','联系电话':'13600000001',follow_state:'在管',survival_months:4},
   versions:[{v:1,time:'2026-03-06 08:55',operator:'系统',reason:'健康云存档',snapshot:{patient_id:'PI-360702-0003','病历号':'MZ240901','身份证号':'360702199002283456','姓名':'王强','性别':'男','出生日期':'1990-02-28','确诊日期':'2024-06-20','发病部位':'结肠','ICD10':'C18.9','病理类型':'腺癌','联系电话':'13600000001',follow_state:'在管',survival_months:4}}]}
];

/* ③字段映射配置：原始字段（健康云中文键）→ 存档字段（英文键） */
var fieldMappingRules=[
  {source:'病历号',target:'case_id'},
  {source:'身份证号',target:'id_no'},
  {source:'姓名',target:'name'},
  {source:'性别',target:'gender'},
  {source:'出生日期',target:'birth_date'},
  {source:'确诊日期',target:'diagnosis_date'},
  {source:'发病部位',target:'site'},
  {source:'ICD10',target:'icd10'},
  {source:'病理类型',target:'pathology'},
  {source:'联系电话',target:'phone'},
  {source:'patient_id',target:'patient_id'},
  {source:'follow_state',target:'follow_state'},
  {source:'survival_months',target:'survival_months'}
];

/* ④脱敏处理：字段 + 策略。mask_tail=隐藏末n位；mask_middle=中间n位掩码；mask_name=姓名首字保留 */
var desensitizeRules=[
  {field:'id_no',strategy:'mask_tail',n:4,label:'身份证号'},
  {field:'phone',strategy:'mask_middle',n:4,label:'联系电话'},
  {field:'name',strategy:'mask_name',n:0,label:'姓名'}
];

/* 页面状态 */
var caState={keyword:'',dateStart:'',dateEnd:'',selectedId:'CA-20260301-0001',preview:'',drawer:''};

/* ===================== 工具函数 ===================== */
function caEsc(s){return (s==null?'':String(s)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function caNow(){return new Date().toLocaleString('zh-CN',{hour12:false})}
function caFind(id){return clinicalArchiveRecords.find(function(r){return r.archiveId===id})}

/* ③字段映射：按规则把原始 JSON 键转为存档键 */
function applyCaMapping(raw){
  var out={};
  for(var k in raw){if(!raw.hasOwnProperty(k))continue;
    var rule=fieldMappingRules.find(function(r){return r.source===k});
    out[rule?rule.target:k]=raw[k];}
  return out;
}
/* ④脱敏：对映射后对象的指定字段套用脱敏策略，返回副本 */
function applyCaDesens(obj){
  var out={};
  for(var k in obj){if(!obj.hasOwnProperty(k))continue;
    var rule=desensitizeRules.find(function(r){return r.field===k});
    out[k]=rule?caDesensValue(obj[k],rule.strategy,rule.n):obj[k];}
  return out;
}
function caDesensValue(v,strategy,n){
  v=(v==null?'':String(v));if(!v)return v;n=n||4;
  if(strategy==='mask_tail'){if(v.length<=n)return v.replace(/./g,'*');return v.slice(0,v.length-n)+new Array(n+1).join('*');}
  if(strategy==='mask_middle'){if(v.length<=n)return v.replace(/./g,'*');var keep=Math.floor((v.length-n)/2);return v.slice(0,keep)+new Array(n+1).join('*')+v.slice(keep+n);}
  if(strategy==='mask_name'){if(v.length<=1)return v;return v.charAt(0)+new Array(v.length).join('*');}
  return v;
}
function caDownload(filename,content,mime){
  var blob=new Blob([content],{type:mime||'text/plain;charset=utf-8'});
  var url=URL.createObjectURL(blob);var a=document.createElement('a');
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();
  document.body.removeChild(a);setTimeout(function(){URL.revokeObjectURL(url)},1000);
}
/* 扁平化为 [键,值] 行，用于表格导出/预览 */
function caFlatten(obj){var rows=[];for(var k in obj){if(obj.hasOwnProperty(k))rows.push([k,obj[k]])}return rows}

/* ===================== 查询（⑥查询快照） ===================== */
function caVisibleList(){
  var kw=(caState.keyword||'').toLowerCase();
  return clinicalArchiveRecords.filter(function(r){
    if(caState.dateStart&&r.archiveTime.slice(0,10)<caState.dateStart)return false;
    if(caState.dateEnd&&r.archiveTime.slice(0,10)>caState.dateEnd)return false;
    if(kw&&![r.archiveId,r.name,r.idNo,r.caseId,r.patientId].some(function(v){return String(v).toLowerCase().includes(kw)}))return false;
    return true;
  });
}

/* ===================== 渲染：主页面 ===================== */
function renderClinicalArchive(){
  var list=caVisibleList();
  var sel=caState.selectedId?caFind(caState.selectedId):null;
  var html=
    '<div class="page-toolbar"><div class="toolbar-actions">'+
      '<button class="btn btn-primary btn-sm" onclick="caOpenImport()">导入JSON</button>'+
      '<button class="btn btn-outline btn-sm" onclick="caOpenDrawer(\'mapping\')">字段映射</button>'+
      '<button class="btn btn-outline btn-sm" onclick="caOpenDrawer(\'desensitize\')">脱敏规则</button>'+
    '</div></div>'+
    '<div class="ca-layout">'+
      '<div class="ca-side">'+
        '<div class="ca-query">'+
          '<input class="ca-input" placeholder="患者 / 身份证 / 病历号 / 主索引" value="'+caEsc(caState.keyword)+'" oninput="caState.keyword=this.value;caRefreshSide()">'+
          '<div class="ca-daterange"><input type="date" value="'+caEsc(caState.dateStart)+'" oninput="caState.dateStart=this.value;caRefreshSide()"><span>~</span><input type="date" value="'+caEsc(caState.dateEnd)+'" oninput="caState.dateEnd=this.value;caRefreshSide()"></div>'+
        '</div>'+
        '<div class="ca-list">'+
          (list.length?list.map(function(r){
            var active=r.archiveId===caState.selectedId;
            return '<div class="ca-list-item'+(active?' active':'')+'" onclick="caSelect(\''+r.archiveId+'\')">'+
              '<div class="ca-list-id">'+caEsc(r.archiveId)+'<span class="ca-list-v">V'+r.versions.length+'</span></div>'+
              '<div class="ca-list-name">'+caEsc(r.name)+' · '+caEsc(r.caseId)+'</div>'+
              '<div class="ca-list-time">'+caEsc(r.archiveTime)+'</div>'+
            '</div>';
          }).join(''):'<div class="ca-empty">无匹配存档</div>')+
        '</div>'+
      '</div>'+
      '<div class="ca-main">'+(sel?renderCaDetail(sel):'<div class="ca-empty ca-empty-big">选择左侧存档查看详情</div>')+'</div>'+
    '</div>';
  if(caState.drawer)html+=renderCaDrawer();
  return html;
}

/* 详情：患者概要 + 原始存档 + 当前版本(可编辑) + 预览 + 版本历史 + 导出 */
function renderCaDetail(r){
  var curJson=JSON.stringify(r.current,null,2);
  var rawJson=JSON.stringify(r.rawJson,null,2);
  /* 预览区：③标准化 / ④脱敏 */
  var previewHtml='';
  if(caState.preview==='standard'){var m=applyCaMapping(r.current);previewHtml=caPreviewTable('标准化预览（字段映射后）',caFlatten(m),false)}
  else if(caState.preview==='desensitize'){var d=applyCaDesens(applyCaMapping(r.current));previewHtml=caPreviewTable('脱敏预览（映射 + 脱敏后）',caFlatten(d),true)}
  return ''+
    '<div class="ca-card">'+
      '<div class="ca-card-head"><span>患者概要</span></div>'+
      '<div class="ca-card-body ca-summary">'+
        caSummaryItem('姓名',r.name)+caSummaryItem('性别',r.current['性别'])+caSummaryItem('病历号',r.caseId)+
        caSummaryItem('患者主索引',r.patientId)+caSummaryItem('身份证号',r.idNo)+caSummaryItem('存档时间',r.archiveTime)+
      '</div>'+
    '</div>'+
    /* ①②原始存档：JSON 原文，只读 */
    '<div class="ca-card">'+
      '<div class="ca-card-head"><span>原始存档（JSON）</span><span class="ca-card-note">健康云回传原文 · 不可变</span></div>'+
      '<div class="ca-card-body"><pre class="ca-json ca-json-raw">'+caEsc(rawJson)+'</pre></div>'+
    '</div>'+
    /* ⑤当前版本：可编辑，保存为新版本 */
    '<div class="ca-card">'+
      '<div class="ca-card-head"><span>当前版本（V'+r.versions.length+' · 可编辑）</span><span class="ca-card-note">编辑后保存即生成新版本</span></div>'+
      '<div class="ca-card-body">'+
        '<textarea class="ca-json-edit" id="caJsonEdit">'+caEsc(curJson)+'</textarea>'+
        '<div class="ca-reason-row"><label>修订原因</label><input class="ca-input ca-reason" id="caReason" placeholder="必填，记录本次修改原因"></div>'+
        '<div class="ca-actions"><button class="btn btn-primary btn-sm" onclick="caSaveVersion(\''+r.archiveId+'\')">保存为新版本</button></div>'+
      '</div>'+
    '</div>'+
    /* ③④预览 */
    '<div class="ca-card">'+
      '<div class="ca-card-head"><span>数据预览</span><div class="ca-card-actions">'+
        '<button class="btn btn-ghost btn-xs'+(caState.preview==='standard'?' active':'')+'" onclick="caPreview(\'standard\')">标准化预览</button>'+
        '<button class="btn btn-ghost btn-xs'+(caState.preview==='desensitize'?' active':'')+'" onclick="caPreview(\'desensitize\')">脱敏预览</button>'+
        (caState.preview?'<button class="btn btn-ghost btn-xs" onclick="caPreview(\'\')">关闭</button>':'')+
      '</div></div>'+
      '<div class="ca-card-body">'+(previewHtml||'<div class="ca-empty">点击上方按钮查看映射 / 脱敏后的数据</div>')+'</div>'+
    '</div>'+
    /* ⑤版本历史 */
    '<div class="ca-card">'+
      '<div class="ca-card-head"><span>版本历史</span><span class="ca-card-note">共 '+r.versions.length+' 个版本</span></div>'+
      '<div class="ca-card-body"><table class="data-table ca-ver-table" style="min-width:0"><thead><tr><th>版本</th><th>时间</th><th>操作人</th><th>修订原因</th><th></th></tr></thead><tbody>'+
        r.versions.slice().reverse().map(function(v){return '<tr><td>V'+v.v+'</td><td>'+caEsc(v.time)+'</td><td>'+caEsc(v.operator)+'</td><td>'+caEsc(v.reason)+'</td><td><button class="btn btn-ghost btn-xs" onclick="caViewVersion(\''+r.archiveId+'\','+v.v+')">查看快照</button></td></tr>'}).join('')+
      '</tbody></table></div>'+
    '</div>'+
    /* ⑦导出 */
    '<div class="ca-card">'+
      '<div class="ca-card-head"><span>导出快照</span></div>'+
      '<div class="ca-card-body ca-export-row">'+
        '<button class="btn btn-primary btn-sm" onclick="caExport(\''+r.archiveId+'\',\'json\')">导出 JSON</button>'+
        '<button class="btn btn-outline btn-sm" onclick="caExport(\''+r.archiveId+'\',\'csv\')">导出表格</button>'+
        '<label class="ca-check"><input type="checkbox" id="caExportMask"> 导出时套用脱敏</label>'+
      '</div>'+
    '</div>';
}
function caSummaryItem(label,value){return '<div class="ca-summary-item"><span class="ca-summary-label">'+caEsc(label)+'</span><span class="ca-summary-value">'+caEsc(value||'-')+'</span></div>'}
function caPreviewTable(title,rows,masked){
  return '<div class="ca-preview">'+
    '<div class="ca-preview-title">'+caEsc(title)+(masked?'<span class="ca-tag">已脱敏</span>':'')+'</div>'+
    '<table class="data-table ca-preview-table" style="min-width:0"><tbody>'+
      rows.map(function(r){return '<tr><td class="ca-k">'+caEsc(r[0])+'</td><td class="ca-v">'+caEsc(r[1])+'</td></tr>'}).join('')+
    '</tbody></table></div>';
}

/* ===================== 配置抽屉（③字段映射 / ④脱敏规则） ===================== */
function renderCaDrawer(){
  var title=caState.drawer==='mapping'?'字段映射配置':'脱敏规则配置';
  var body=caState.drawer==='mapping'?renderCaMappingBody():renderCaDesensBody();
  return '<div class="ca-drawer-mask" onclick="caCloseDrawer()"></div>'+
    '<div class="ca-drawer">'+
      '<div class="ca-drawer-head"><span>'+title+'</span><button class="btn btn-ghost btn-xs" onclick="caCloseDrawer()">关闭</button></div>'+
      '<div class="ca-drawer-body">'+body+'</div>'+
    '</div>';
}
function renderCaMappingBody(){
  return '<div class="ca-drawer-desc">将健康云原始字段映射为存档字段（如「病历号」→ case_id）</div>'+
    '<table class="data-table ca-rule-table" style="min-width:0"><thead><tr><th>原始字段</th><th>存档字段</th><th></th></tr></thead><tbody id="caMapBody">'+
      fieldMappingRules.map(function(r,i){return '<tr><td><input class="ca-input ca-rule-input" value="'+caEsc(r.source)+'" oninput="fieldMappingRules['+i+'].source=this.value"></td><td><input class="ca-input ca-rule-input" value="'+caEsc(r.target)+'" oninput="fieldMappingRules['+i+'].target=this.value"></td><td><button class="btn btn-ghost btn-xs" onclick="caDelMapping('+i+')">删除</button></td></tr>'}).join('')+
    '</tbody></table>'+
    '<button class="btn btn-outline btn-sm ca-add-btn" onclick="caAddMapping()">+ 添加映射</button>'+
    '<div class="ca-drawer-foot"><button class="btn btn-primary btn-sm" onclick="caSaveRules(\'mapping\')">保存并生效</button></div>';
}
function renderCaDesensBody(){
  var stratOptions=['mask_tail:隐藏末n位','mask_middle:中间n位掩码','mask_name:姓名首字保留'];
  return '<div class="ca-drawer-desc">对存档字段配置脱敏策略（如身份证号隐藏后四位）</div>'+
    '<table class="data-table ca-rule-table" style="min-width:0"><thead><tr><th>字段</th><th>策略</th><th>n</th><th></th></tr></thead><tbody id="caDesBody">'+
      desensitizeRules.map(function(r,i){
        var opts=stratOptions.map(function(s){var val=s.split(':')[0];return '<option value="'+val+'"'+(r.strategy===val?' selected':'')+'>'+s.split(':')[1]+'</option>'}).join('');
        return '<tr><td><input class="ca-input ca-rule-input" value="'+caEsc(r.field)+'" oninput="desensitizeRules['+i+'].field=this.value"></td>'+
          '<td><select class="ca-input ca-rule-input" onchange="desensitizeRules['+i+'].strategy=this.value">'+opts+'</select></td>'+
          '<td><input class="ca-input ca-n-input" type="number" value="'+r.n+'" oninput="desensitizeRules['+i+'].n=parseInt(this.value)||0"></td>'+
          '<td><button class="btn btn-ghost btn-xs" onclick="caDelDesens('+i+')">删除</button></td></tr>';
      }).join('')+
    '</tbody></table>'+
    '<button class="btn btn-outline btn-sm ca-add-btn" onclick="caAddDesens()">+ 添加规则</button>'+
    '<div class="ca-drawer-foot"><button class="btn btn-primary btn-sm" onclick="caSaveRules(\'desensitize\')">保存并生效</button></div>';
}

/* ===================== 交互：列表/查询 ===================== */
window.caSelect=function(id){caState.selectedId=id;caRerender()}
window.caPreview=function(mode){caState.preview=mode;caRerender()}
window.caOpenDrawer=function(name){caState.drawer=name;caRerender()}
window.caCloseDrawer=function(){caState.drawer='';caRerender()}

/* 列表查询输入只刷列表区，不重渲染详情（避免输入框失焦） */
window.caRefreshSide=function(){
  var list=caVisibleList();
  var box=document.querySelector('.ca-list');if(!box)return;
  box.innerHTML=list.length?list.map(function(r){
    var active=r.archiveId===caState.selectedId;
    return '<div class="ca-list-item'+(active?' active':'')+'" onclick="caSelect(\''+r.archiveId+'\')">'+
      '<div class="ca-list-id">'+caEsc(r.archiveId)+'<span class="ca-list-v">V'+r.versions.length+'</span></div>'+
      '<div class="ca-list-name">'+caEsc(r.name)+' · '+caEsc(r.caseId)+'</div>'+
      '<div class="ca-list-time">'+caEsc(r.archiveTime)+'</div></div>';
  }).join(''):'<div class="ca-empty">无匹配存档</div>';
}
function caRerender(){var c=document.getElementById('pageContainer');if(c)c.innerHTML=renderClinicalArchive()}

/* ===================== 交互：版本控制（⑤） ===================== */
window.caSaveVersion=function(id){
  var r=caFind(id);if(!r)return;
  var ta=document.getElementById('caJsonEdit');var reasonInput=document.getElementById('caReason');
  if(!ta||!reasonInput){toast('表单未就绪','error');return}
  var reason=reasonInput.value.trim();
  if(!reason){toast('请填写修订原因','error');reasonInput.focus();return}
  var parsed;
  try{parsed=JSON.parse(ta.value)}catch(e){toast('JSON 格式错误：'+e.message,'error');return}
  var nextV=r.versions.length+1;
  r.versions.push({v:nextV,time:caNow(),operator:'当前用户',reason:reason,snapshot:parsed});
  r.current=parsed;
  /* 同步派生字段 */
  r.caseId=parsed['病历号']||r.caseId;r.name=parsed['姓名']||r.name;r.idNo=parsed['身份证号']||r.idNo;r.patientId=parsed.patient_id||r.patientId;
  caRerender();
  toast('已保存为 V'+nextV+'，原始存档保持不变');
}
window.caViewVersion=function(id,v){
  var r=caFind(id);if(!r)return;var ver=r.versions.find(function(x){return x.v===v});if(!ver)return;
  showConfirm('版本快照 · '+r.archiveId+' V'+v,
    '<pre class="ca-json ca-json-modal">'+caEsc(JSON.stringify(ver.snapshot,null,2))+'</pre>'+
    '<div style="color:#667085;font-size:12px;margin-top:8px">'+caEsc(ver.time)+' · '+caEsc(ver.operator)+' · '+caEsc(ver.reason)+'</div>',
    function(){});
}

/* ===================== 交互：导入（①录入原始数据） ===================== */
window.caOpenImport=function(){
  var sample=JSON.stringify({patient_id:'PI-xxx','病历号':'MZxxx','身份证号':'36xxx','姓名':'姓名','性别':'男','出生日期':'19xx-xx-xx','确诊日期':'20xx-xx-xx','发病部位':'肺','ICD10':'C34.9','病理类型':'鳞状细胞癌','联系电话':'138xxx',follow_state:'在管',survival_months:0},null,2);
  showConfirm('导入临床数据（JSON）',
    '<div style="color:#667085;font-size:12px;margin-bottom:8px">粘贴健康云回传的 JSON，系统按字段映射抽取病历号/姓名/身份证号入库为 V1。</div>'+
    '<textarea class="ca-json-edit" id="caImportJson" style="height:220px" placeholder="'+caEsc(sample)+'"></textarea>',
    function(modal){
      var ta=modal.querySelector('#caImportJson');if(!ta)return false;
      var txt=ta.value.trim();if(!txt){toast('请粘贴 JSON 内容','error');return false}
      var obj;try{obj=JSON.parse(txt)}catch(e){toast('JSON 格式错误：'+e.message,'error');return false}
      var mapped=applyCaMapping(obj);
      var aid='CA-'+caNow().slice(0,10).replace(/-/g,'')+'-'+String(clinicalArchiveRecords.length+1).padStart(4,'0');
      var rec={archiveId:aid,source:'省卫健委健康云平台',archiveTime:caNow(),
        patientId:mapped.patient_id||'-',caseId:mapped.case_id||'-',name:mapped.name||'-',idNo:mapped.id_no||'-',
        rawJson:obj,current:obj,versions:[{v:1,time:caNow(),operator:'当前用户',reason:'导入存档',snapshot:obj}]};
      clinicalArchiveRecords.push(rec);
      caState.selectedId=aid;caState.keyword='';
      caRerender();
      toast('已导入存档 '+aid);
    });
}

/* ===================== 交互：规则增删（③④） ===================== */
window.caAddMapping=function(){fieldMappingRules.push({source:'',target:''});caRerender()}
window.caDelMapping=function(i){fieldMappingRules.splice(i,1);caRerender()}
window.caAddDesens=function(){desensitizeRules.push({field:'',strategy:'mask_tail',n:4,label:''});caRerender()}
window.caDelDesens=function(i){desensitizeRules.splice(i,1);caRerender()}
window.caSaveRules=function(which){caState.drawer='';caRerender();toast((which==='mapping'?'字段映射':'脱敏规则')+'已保存并生效')}

/* ===================== 交互：导出（⑦） ===================== */
window.caExport=function(id,format){
  var r=caFind(id);if(!r)return;
  var snap=r.current;
  var mask=document.getElementById('caExportMask')&&document.getElementById('caExportMask').checked;
  var data=applyCaMapping(snap);
  if(mask)data=applyCaDesens(data);
  if(format==='json'){
    caDownload(r.archiveId+'_V'+r.versions.length+'.json',JSON.stringify(data,null,2),'application/json;charset=utf-8');
    toast('已导出 JSON');
  }else{
    var rows=caFlatten(data);
    var csv='\ufeff存档字段,值\r\n'+rows.map(function(x){return caCsvCell(x[0])+','+caCsvCell(x[1])}).join('\r\n');
    caDownload(r.archiveId+'_V'+r.versions.length+'.csv',csv,'text/csv;charset=utf-8');
    toast('已导出表格');
  }
}
function caCsvCell(v){v=(v==null?'':String(v));if(/[",\r\n]/.test(v))return '"'+v.replace(/"/g,'""')+'"';return v}

/* ===================== 样式 ===================== */
var caStyle=document.createElement('style');
caStyle.textContent=
'.ca-layout{display:grid;grid-template-columns:340px 1fr;gap:16px;align-items:start}'+
'.ca-side{display:flex;flex-direction:column;gap:12px}'+
'.ca-query{display:flex;flex-direction:column;gap:8px;padding:12px;background:#fff;border:1px solid var(--border);border-radius:6px}'+
'.ca-input{height:32px;padding:0 8px;border:1px solid #d1d8e0;border-radius:4px;font-size:13px;width:100%}'+
'.ca-daterange{display:flex;align-items:center;gap:6px}.ca-daterange input{flex:1;height:32px;padding:0 6px;border:1px solid #d1d8e0;border-radius:4px;font-size:12px}'+
'.ca-list{display:flex;flex-direction:column;gap:6px;max-height:calc(100vh - 220px);overflow:auto}'+
'.ca-list-item{padding:10px 12px;background:#fff;border:1px solid var(--border);border-radius:6px;cursor:pointer;transition:border-color .15s,background .15s}'+
'.ca-list-item:hover{background:#f1f7ff}.ca-list-item.active{border-color:var(--primary);background:var(--primary-soft)}'+
'.ca-list-id{font-size:13px;font-weight:600;color:var(--text);display:flex;justify-content:space-between;align-items:center}'+
'.ca-list-v{font-size:11px;color:var(--primary);background:#fff;border:1px solid var(--primary);border-radius:9px;padding:0 6px}'+
'.ca-list-name{font-size:12px;color:#667085;margin-top:3px}.ca-list-time{font-size:11px;color:#94a3b8;margin-top:2px}'+
'.ca-main{display:flex;flex-direction:column;gap:14px;min-width:0}'+
'.ca-card{background:#fff;border:1px solid var(--border);border-radius:6px;overflow:hidden}'+
'.ca-card-head{padding:10px 14px;border-bottom:1px solid var(--border);font-weight:600;font-size:14px;display:flex;justify-content:space-between;align-items:center}'+
'.ca-card-note{font-size:12px;font-weight:400;color:#94a3b8}.ca-card-actions{display:flex;gap:6px}'+
'.ca-card-actions .btn.active{background:var(--primary);color:#fff;border-color:var(--primary)}'+
'.ca-card-body{padding:14px}'+
'.ca-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 20px}'+
'.ca-summary-item{display:flex;flex-direction:column;gap:2px}.ca-summary-label{font-size:11px;color:#94a3b8}.ca-summary-value{font-size:13px;font-weight:600;color:var(--text)}'+
'.ca-json{margin:0;background:#f8fafc;border:1px solid var(--border);border-radius:4px;padding:12px;font-family:"SF Mono",Consolas,Menlo,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-all;max-height:260px;overflow:auto}'+
'.ca-json-raw{background:#fff7db;border-color:#f2cf73}'+
'.ca-json-edit{width:100%;min-height:200px;box-sizing:border-box;background:#f8fafc;border:1px solid var(--border);border-radius:4px;padding:12px;font-family:"SF Mono",Consolas,Menlo,monospace;font-size:12px;line-height:1.5;resize:vertical;white-space:pre;word-break:break-all}'+
'.ca-reason-row{display:flex;align-items:center;gap:8px;margin-top:10px}.ca-reason-row label{font-size:12px;color:#667085;flex:0 0 auto}.ca-reason{flex:1}.ca-actions{margin-top:10px}'+
'.ca-ver-table th,.ca-ver-table td{font-size:12px;height:36px}'+
'.ca-export-row{display:flex;align-items:center;gap:10px}.ca-check{display:flex;align-items:center;gap:4px;font-size:12px;color:#667085;margin-left:8px}'+
'.ca-preview-title{font-size:13px;font-weight:600;color:var(--text);margin-bottom:8px;display:flex;align-items:center;gap:8px}.ca-tag{font-size:11px;background:#fde7ea;color:#b42335;border-radius:3px;padding:1px 6px}.ca-preview-table th,.ca-preview-table td{font-size:12px;height:34px}.ca-k{color:#94a3b8;width:200px}.ca-v{color:var(--text);font-weight:500}'+
'.ca-empty{color:#94a3b8;font-size:13px;padding:20px;text-align:center}.ca-empty-big{padding:60px 20px}'+
/* 抽屉 */
'.ca-drawer-mask{position:fixed;inset:0;background:rgba(15,23,42,.32);z-index:199}'+
'.ca-drawer{position:fixed;top:0;right:0;bottom:0;width:460px;max-width:92vw;background:#fff;box-shadow:-8px 0 24px rgba(15,23,42,.16);z-index:200;display:flex;flex-direction:column}'+
'.ca-drawer-head{padding:14px 16px;border-bottom:1px solid var(--border);font-weight:600;font-size:15px;display:flex;justify-content:space-between;align-items:center}'+
'.ca-drawer-body{padding:16px;overflow:auto;flex:1}.ca-drawer-desc{font-size:12px;color:#667085;margin-bottom:12px}'+
'.ca-rule-table th,.ca-rule-table td{font-size:12px;height:38px}.ca-rule-input{width:100%}.ca-n-input{width:64px}'+
'.ca-add-btn{margin-top:12px}.ca-drawer-foot{margin-top:16px;padding-top:12px;border-top:1px solid var(--border);text-align:right}'+
'.ca-json-modal{max-height:50vh;overflow:auto;text-align:left}'+
'@media(max-width:900px){.ca-layout{grid-template-columns:1fr}.ca-summary{grid-template-columns:repeat(2,1fr)}}';
document.head.appendChild(caStyle);

/* ===================== 集成：菜单 + renderPage 包裹 ===================== */
/* 入口：报告卡管理（collection）下二级菜单 */
function caInjectMenu(){
  if(typeof menuData==='undefined')return;
  var col=menuData.find(function(m){return m.id==='collection'});
  if(col){
    if(!col.children)col.children=[];
    if(!col.children.find(function(c){return c.id==='ca-archive'})){
      col.children.push({id:'ca-archive',label:'临床数据存档'});
    }
  }
}
caInjectMenu();

/* 包裹 renderPage：处理 ca-archive 路由 */
var caBaseRender=window.renderPage;
window.renderPage=function(id){
  if(id==='ca-archive'){
    var c=document.getElementById('pageContainer');
    if(c)c.innerHTML=renderClinicalArchive();
    return;
  }
  return caBaseRender?caBaseRender.apply(this,arguments):undefined;
};

})();
