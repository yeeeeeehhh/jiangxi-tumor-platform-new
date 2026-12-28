// modules.js - 重建文件
let dedupState={subId:'quality-dup-card'};
/* 报卡查重：已判定的登记编号 -> 判定类型（'dup'=重卡 | 'multi'=多原发 | 'indep'=独立卡）。
   标记后卡片从「待处理」列表移除；一组若已无「疑似重复」剩余，则该组整组不再显示。
   必须声明在模块级，否则每次重渲染都会丢失标记结果。 */
let dedupMarkedRegs={};
/* 列表视图：''=待处理 | 'dup'=重卡 | 'multi'=多原发 | 'indep'=独立卡 */
let dedupViewState='';
/* 多原发视图人工合并关系：登记编号 -> 合并组 id（同 id 表示已合并为一组）。
   模块级，重渲染保持。仅改变查重计数口径，原始报告卡与病灶资料保留，可解除。 */
let dedupMultiMerged={};
let dedupMultiMergeSeq=0;
/* 日期筛选：日期类型 + 起止日期（空字符串=不限） */
let dedupDateType='确诊日期';
let dedupDateStart='';
let dedupDateEnd='';
/* 报卡查重「查看」跳转上报数据：按身份证号匹配源数据（sourceDataRecords），
   命中多条时取第一条。找不到则提示，不跳转。 */
function dedupViewSource(registr,pindno){
 if(typeof sourceDataRecords==='undefined'){toast('上报数据模块未加载','error');return}
 const hit=sourceDataRecords.filter(r=>r.idNo&&r.idNo===pindno);
 if(!hit.length){toast('该报告卡暂无关联的上报数据','error');return}
 const target=hit[0];
 if(typeof openSourceDataDetail==='function'){openSourceDataDetail(target.id);toast('已打开上报数据 '+target.id)}
 else{toast('上报数据模块未加载','error')}
}

/* ---------- 人口信息匹配度（供人工判断"是否同一个人"） ----------
   以组内主卡为基准逐字段比对。相同的字段计数，不同的字段列出差异值。
   仅作参考展示，不参与自动判定：是否同一人由人工判定（重卡/多原发/独立卡）。 */
const POP_FIELDS=[
 {key:'pname', label:'姓名'},
 {key:'psex', label:'性别'},
 {key:'pbirth', label:'出生日期'},
 {key:'pindno', label:'身份证号'},
 {key:'pphone', label:'联系电话'},
 {key:'paddress', label:'户籍地址'}
];
/* 返回 {same:[字段], diff:[{label,base,cur}], level, text, color, bg} */
function popMatch(base,cur){
 const same=[],diff=[];
 POP_FIELDS.forEach(f=>{
  const a=(base&&base[f.key])||'-', b=(cur&&cur[f.key])||'-';
  if(a===b){same.push(f.label)}else{diff.push({label:f.label,base:a,cur:b})}
 });
 /* 身份证号一致=确定同一人；姓名+性别+出生日期一致=高度疑似；否则提示复核 */
 const idSame=same.indexOf('身份证号')>=0;
 const core=['姓名','性别','出生日期'].every(l=>same.indexOf(l)>=0);
 let level,text,color,bg;
 if(idSame&&diff.length===0){level='high';text='完全一致';color='#16a34a';bg='#dcfce7'}
 else if(idSame){level='high';text='身份证一致';color='#16a34a';bg='#dcfce7'}
 else if(core&&diff.length===1){level='mid';text='关键项一致';color='#d97706';bg='#fef3c7'}
 else if(core){level='mid';text='关键项一致';color='#d97706';bg='#fef3c7'}
 else{level='low';text='多项不一致';color='#dc2626';bg='#fee2e2'}
 return {same:same,diff:diff,level:level,text:text,color:color,bg:bg};
}
const dedupCardDB=[{registr:'JX20240001',icdo3:'8070/3',name:'张伟',idtype:'身份证',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cprel:'父母',cperson:'张父',cphone:'13800000002',trib:'汉族',mari:'已婚',occu:'工人',workcom:'南昌第一机械厂',address:'江西省南昌市东湖区董家窑街道民巷社区',addressdet:'阳明路88号',conservation:'江西省南昌市东湖区董家窑街道民巷社区',consdet:'永叔路66号',topo:'肺',subtopo:'上叶',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIIa',tnm:'T2N1M0',inciden:'2024-03-15',icd10:'C34.9',treaInfo:'手术+化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'右肺上叶鳞状细胞癌',caseno:'MZ240501',hosp:'江西省肿瘤医院',reportd:'2024-03-18',repDoct:'王医生',dlc:'2024-06-15',state:'存活',surmonth:'3',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240002',icdo3:'8140/3',name:'张伟',idtype:'身份证',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cprel:'父母',cperson:'张父',cphone:'13800000002',trib:'汉族',mari:'已婚',occu:'工人',workcom:'南昌第一机械厂',address:'江西省南昌市东湖区董家窑街道民巷社区',addressdet:'阳明路88号',conservation:'江西省南昌市东湖区青山南路街道',consdet:'阳明路90号',topo:'肺',subtopo:'下叶',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIb',tnm:'T2N0M0',inciden:'2024-04-20',icd10:'C34.9',treaInfo:'化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'左肺下叶腺癌',caseno:'MZ240622',hosp:'南昌大学第一附属医院',reportd:'2024-04-22',repDoct:'李医生',dlc:'2024-06-15',state:'存活',surmonth:'2',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240003',icdo3:'8070/3',name:'张伟',idtype:'身份证',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13900000001',cprel:'父母',cperson:'张母',cphone:'13900000002',trib:'汉族',mari:'已婚',occu:'工人',workcom:'南昌第一机械厂',address:'江西省南昌市东湖区董家窑街道',addressdet:'阳明路28号',conservation:'江西省南昌市东湖区青山南路街道',consdet:'永叔路66号',topo:'肺上叶',subtopo:'上叶',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIIa',tnm:'T2N1M0',inciden:'2024-05-10',icd10:'C34.1',treaInfo:'手术+放疗',diagnosisResult:'肺上叶恶性肿瘤',detailedDiagnosisResult:'右肺上叶鳞状细胞癌',caseno:'MZ240734',hosp:'南昌市第一医院',reportd:'2024-05-12',repDoct:'赵医生',dlc:'2024-06-15',state:'存活',surmonth:'1',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240004',icdo3:'8070/3',name:'李娜',idtype:'身份证',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cprel:'配偶',cperson:'李夫',cphone:'13700000002',trib:'汉族',mari:'已婚',occu:'干部',workcom:'西湖区教育局',address:'江西省南昌市西湖区绳金塔街道',addressdet:'站前西路100号',conservation:'江西省南昌市西湖区绳金塔街道',consdet:'站前西路100号',topo:'乳房',subtopo:'外上象限',morp:'浸润性导管癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-02-20',icd10:'C50.9',treaInfo:'手术+化疗+放疗',diagnosisResult:'乳腺恶性肿瘤',detailedDiagnosisResult:'左乳浸润性导管癌',caseno:'MZ240312',hosp:'江西省妇幼保健院',reportd:'2024-02-25',repDoct:'张医生',dlc:'2024-06-20',state:'存活',surmonth:'4',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240005',icdo3:'8140/3',name:'李娜',idtype:'身份证',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cprel:'配偶',cperson:'李夫',cphone:'13700000002',trib:'汉族',mari:'已婚',occu:'干部',workcom:'西湖区教育局',address:'江西省南昌市西湖区绳金塔街道',addressdet:'站前西路102号',conservation:'江西省南昌市西湖区绳金塔街道',consdet:'站前西路100号',topo:'乳房',subtopo:'外上象限',morp:'浸润性导管癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-03-05',icd10:'C50.9',treaInfo:'手术+化疗',diagnosisResult:'乳腺恶性肿瘤',detailedDiagnosisResult:'左乳浸润性导管癌',caseno:'MZ240389',hosp:'南昌市第三医院',reportd:'2024-03-08',repDoct:'陈医生',dlc:'2024-06-20',state:'存活',surmonth:'3',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240006',icdo3:'8070/3',name:'王强',idtype:'身份证',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cprel:'父母',cperson:'王母',cphone:'13600000002',trib:'汉族',mari:'未婚',occu:'农民',workcom:'赣州市章贡区农户',address:'江西省赣州市章贡区长征大道街道',addressdet:'长征大道50号',conservation:'江西省赣州市章贡区长征大道街道',consdet:'长征大道50号',topo:'胃',subtopo:'贲门',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIIb',tnm:'T3N2M0',inciden:'2024-01-15',icd10:'C16.9',treaInfo:'手术+化疗',diagnosisResult:'胃恶性肿瘤',detailedDiagnosisResult:'胃窦腺癌',caseno:'MZ240201',hosp:'赣州市肿瘤医院',reportd:'2024-01-18',repDoct:'刘医生',dlc:'2024-06-25',state:'存活',surmonth:'5',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240007',icdo3:'8070/3',name:'王强',idtype:'身份证',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cprel:'父母',cperson:'王母',cphone:'13600000002',trib:'汉族',mari:'未婚',occu:'农民',workcom:'赣州市章贡区农户',address:'江西省赣州市章贡区长征大道街道',addressdet:'长征大道52号',conservation:'江西省赣州市章贡区长征大道街道',consdet:'长征大道50号',topo:'结肠',subtopo:'升结肠',morp:'腺癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T3N0M0',inciden:'2024-06-20',icd10:'C18.9',treaInfo:'手术',diagnosisResult:'结肠恶性肿瘤',detailedDiagnosisResult:'升结肠腺癌',caseno:'MZ240901',hosp:'赣南医学院第一附属医院',reportd:'2024-06-23',repDoct:'周医生',dlc:'2024-06-25',state:'存活',surmonth:'0',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240008',icdo3:'8170/3',name:'刘洋',idtype:'身份证',indno:'360104198806074567',sex:'男',birthda:'1988-06-07',phone:'13500000001',cprel:'配偶',cperson:'刘妻',cphone:'13500000002',trib:'回族',mari:'已婚',occu:'退休',workcom:'青云谱区退休',address:'江西省南昌市青云谱区三家店街道',addressdet:'三店西路80号',conservation:'江西省南昌市青云谱区三家店街道',consdet:'三店西路80号',topo:'肝',subtopo:'右叶',morp:'肝细胞癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IV',tnm:'T4N1M1',inciden:'2024-04-01',icd10:'C22.0',treaInfo:'介入治疗',diagnosisResult:'肝恶性肿瘤',detailedDiagnosisResult:'肝右叶肝细胞癌',caseno:'MZ240655',hosp:'江西省人民医院',reportd:'2024-04-03',repDoct:'吴医生',dlc:'2024-06-28',state:'死亡',surmonth:'2',deadplace:'医院',caus:'肿瘤',causicd:'C22.0',deathda:'2024-06-28',deadDoct:'吴医生'},{registr:'JX20240009',icdo3:'8070/3',name:'赵敏',idtype:'身份证',indno:'360102198512125678',sex:'女',birthda:'1985-12-12',phone:'13800000003',cprel:'配偶',cperson:'赵夫',cphone:'13800000004',trib:'汉族',mari:'已婚',occu:'干部',workcom:'东湖区卫健委',address:'江西省南昌市东湖区董家窑街道',addressdet:'阳明路66号',conservation:'江西省南昌市东湖区董家窑街道',consdet:'阳明路66号',topo:'甲状腺',subtopo:'右叶',morp:'乳头状癌',beha:'/3 恶性',grad:'I级',basi:'病理学诊断',stage:'I',tnm:'T1N0M0',inciden:'2024-02-10',icd10:'C73.9',treaInfo:'手术',diagnosisResult:'甲状腺恶性肿瘤',detailedDiagnosisResult:'甲状腺乳头状癌',caseno:'MZ240178',hosp:'南昌市第二医院',reportd:'2024-02-15',repDoct:'张医生',dlc:'2024-06-28',state:'存活',surmonth:'4',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240010',icdo3:'8480/3',name:'赵敏',idtype:'身份证',indno:'360102198512125678',sex:'女',birthda:'1985-12-12',phone:'13800000003',cprel:'配偶',cperson:'赵夫',cphone:'13800000004',trib:'汉族',mari:'已婚',occu:'干部',workcom:'东湖区卫健委',address:'江西省南昌市东湖区董家窑街道',addressdet:'阳明路66号',conservation:'江西省南昌市东湖区董家窑街道',consdet:'阳明路66号',topo:'肺',subtopo:'下叶',morp:'腺癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-05-25',icd10:'C34.9',treaInfo:'手术+化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'右肺下叶腺癌',caseno:'MZ240567',hosp:'江西省中西医结合医院',reportd:'2024-05-28',repDoct:'李医生',dlc:'2024-06-28',state:'存活',surmonth:'1',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240011',icdo3:'8070/3',name:'陈刚',idtype:'身份证',indno:'360112197205206789',sex:'男',birthda:'1972-05-20',phone:'13300000001',cprel:'配偶',cperson:'陈妻',cphone:'13300000002',trib:'汉族',mari:'已婚',occu:'教师',workcom:'新建区第一中学',address:'江西省南昌市新建区长堎街道',addressdet:'长堎大道12号',conservation:'江西省南昌市新建区长堎街道',consdet:'长堎大道12号',topo:'食管',subtopo:'中段',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIb',tnm:'T2N1M0',inciden:'2024-01-10',icd10:'C15.9',treaInfo:'手术+放疗',diagnosisResult:'食管恶性肿瘤',detailedDiagnosisResult:'食管中段鳞状细胞癌',caseno:'MZ240105',hosp:'九江市第一人民医院',reportd:'2024-01-15',repDoct:'孙医生',dlc:'2024-06-30',state:'存活',surmonth:'5',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'},{registr:'JX20240012',icdo3:'8480/3',name:'陈刚',idtype:'身份证',indno:'360112197205206789',sex:'男',birthda:'1972-05-20',phone:'13300000001',cprel:'配偶',cperson:'陈妻',cphone:'13300000002',trib:'汉族',mari:'已婚',occu:'教师',workcom:'新建区第一中学',address:'江西省南昌市新建区长堎街道',addressdet:'长堎大道12号',conservation:'江西省南昌市新建区长堎街道',consdet:'长堎大道12号',topo:'直肠',subtopo:'上段',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIIa',tnm:'T3N1M0',inciden:'2024-04-05',icd10:'C20.9',treaInfo:'手术+化疗',diagnosisResult:'直肠恶性肿瘤',detailedDiagnosisResult:'直肠腺癌',caseno:'MZ240445',hosp:'九江市肿瘤医院',reportd:'2024-04-08',repDoct:'钱医生',dlc:'2024-06-30',state:'存活',surmonth:'2',deadplace:'-',caus:'-',causicd:'-',deathda:'-',deadDoct:'-'}];
function showCardDetail(registr){const c=dedupCardDB.find(x=>x.registr===registr);if(!c){toast('未找到报告卡'+registr);return}const ageCalc=c.birthda?Math.floor((new Date()-new Date(c.birthda))/(365.25*24*3600*1000))+'岁':'-';const sections=[{title:'发病人口信息',fields:[['登记编号',c.registr],['记录类型',c.reco],['姓名',c.name],['其他证件',c.idtype],['身份证号',c.indno],['性别',c.sex],['出生日期',c.birthda],['年龄',ageCalc],['联系电话',c.phone],['联系人关系',c.cprel],['联系人',c.cperson],['联系人电话',c.cphone],['民族',c.trib],['婚姻状况',c.mari],['职业',c.occu],['工作单位',c.workcom],['户籍地址',c.address],['户籍详细地址',c.addressdet],['常住地址',c.conservation],['常住详细地址',c.consdet]]},{title:'肿瘤报告信息',fields:[['发病部位',c.topo],['亚部位',c.subtopo],['病理类型',c.morp],['行为',c.beha],['分级',c.grad],['诊断依据',c.basi],['临床分期',c.stage],['TNM分期',c.tnm],['确诊日期',c.inciden],['ICD10',c.icd10],['治疗信息',c.treaInfo],['诊断结果',c.diagnosisResult],['详细诊断结果',c.detailedDiagnosisResult],['住院号',c.hosp],['门诊号',c.caseno],['报告日期',c.reportd],['报告医师',c.repDoct]]},{title:'随访报告信息',fields:[['最后接触日期',c.dlc],['最后接触状态',c.state],['生存月数',c.surmonth],['死亡地点',c.deadplace],['根本死因',c.caus],['死因ICD10编码',c.causicd],['死亡日期',c.deathda],['死亡报告医师',c.deadDoct]]}];const html=sections.map(s=>'<div style="margin-bottom:20px"><div style="font-weight:600;font-size:14px;color:#334155;margin-bottom:10px;padding-bottom:6px;border-bottom:2px solid #e2e8f0">'+s.title+'</div><div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px 32px">'+s.fields.map(f=>'<div style="display:flex;gap:8px;align-items:baseline"><span style="color:#94a3b8;min-width:110px;font-size:13px;flex-shrink:0">'+f[0]+'</span><span style="color:#1f2937;font-size:13px;font-weight:500">'+(f[1]||'-')+'</span></div>').join('')+'</div></div>').join('');const overlay=document.createElement('div');overlay.className='cd-overlay';overlay.style.zIndex='10000';overlay.innerHTML='<div class="cd-dialog" style="max-width:720px"><div class="cd-header"><span>报告卡详情 - '+c.registr+'</span><span class="cd-close" onclick="this.closest(\'.cd-overlay\').remove()">×</span></div><div class="cd-body" style="padding:20px 24px;max-height:70vh;overflow-y:auto">'+html+'</div><div class="cd-header" style="border-top:1px solid #e2e8f0;border-bottom:none;justify-content:flex-end;gap:8px"><button class="btn btn-ghost btn-sm" onclick="this.closest(\'.cd-overlay\').remove()">关闭</button></div></div>';overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});document.body.appendChild(overlay)}
function renderDedupPage(){const s=dedupState.subId;if(s==='quality-dup-card')return renderDedupCard();if(s==='quality-dup-multi')return renderDedupMulti();if(s==='quality-dup-pop')return renderDedupPop();if(s==='quality-dup-param')return renderDedupParam();if(s==='quality-dup-field')return renderDedupField();return '<div class="panel"><div class="panel-body"><div class="empty-state">页面开发中</div></div></div>'}

function renderDedupCard(){
/* 状态口径（报卡查重）：每张原始卡保留态=主卡；补充/重复上报的卡=疑似重复。仅这两种状态对外显示。 */
const statusMap={'master':{text:'主卡',color:'#0b65c2',bg:'#0b65c220'},'suspect':{text:'疑似重复',color:'#f59e0b',bg:'#f59e0b20'}};
const groups=[
{patient:'张伟',sex:'男',birth:'1965-03-12',idNo:'360102196503121234',address:'江西省南昌市东湖区阳明路88号',cards:[
{registr:'JX20240001',paddress:'江西省南昌市东湖区董家窑街道民巷社区',pname:'张伟',psex:'男',pbirth:'1965-03-12',pindno:'360102196503121234',pphone:'13800000001',status:'merged',mergeType:'manual',mergeTime:'2024-06-15 10:30:00',operator:'张三',icdo3:'8070/3',topo:'肺',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIIa',tnm:'T2N1M0',inciden:'2024-03-15',icd10:'C34.9',treaInfo:'手术+化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'右肺上叶鳞状细胞癌',hosp:'江西省肿瘤医院',caseno:'MZ240501',reportd:'2024-03-18',repDoct:'王医生'},
{registr:'JX20240002',paddress:'江西省南昌市东湖区董家窑街道民巷社区',pname:'张伟',psex:'男',pbirth:'1965-03-12',pindno:'360102196503121234',pphone:'13800000001',status:'merged',mergeType:'manual',mergeTime:'2024-06-15 10:30:00',operator:'张三',icdo3:'8140/3',topo:'肺',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIb',tnm:'T2N0M0',inciden:'2024-04-20',icd10:'C34.9',treaInfo:'化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'左肺下叶腺癌',hosp:'南昌大学第一附属医院',caseno:'MZ240622',reportd:'2024-04-22',repDoct:'李医生'},
{registr:'JX20240003',paddress:'江西省南昌市东湖区青山南路街道',pname:'张伟',psex:'男',pbirth:'1965-03-12',pindno:'360102196503129876',pphone:'13900000001',status:'suspect',icdo3:'8070/3',topo:'肺上叶',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIIa',tnm:'T2N1M0',inciden:'2024-05-10',icd10:'C34.1',treaInfo:'手术+放疗',diagnosisResult:'肺上叶恶性肿瘤',detailedDiagnosisResult:'右肺上叶鳞状细胞癌',hosp:'南昌市第一医院',caseno:'MZ240734',reportd:'2024-05-12',repDoct:'赵医生'}
]},
{patient:'李娜',sex:'女',birth:'1978-08-15',idNo:'360103197808152345',address:'江西省南昌市西湖区站前西路100号',cards:[
{registr:'JX20240004',paddress:'江西省南昌市西湖区站前西路100号',pname:'李娜',psex:'女',pbirth:'1978-08-15',pindno:'360103197808152345',pphone:'13700000001',status:'merged',mergeType:'auto',mergeTime:'2024-06-20 14:25:00',operator:'李四',icdo3:'8070/3',topo:'乳房',morp:'浸润性导管癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-02-20',icd10:'C50.9',treaInfo:'手术+化疗+放疗',diagnosisResult:'乳腺恶性肿瘤',detailedDiagnosisResult:'左乳浸润性导管癌',hosp:'江西省妇幼保健院',caseno:'MZ240312',reportd:'2024-02-25',repDoct:'张医生'},
{registr:'JX20240005',paddress:'江西省南昌市西湖区站前西路100号',pname:'李娜',psex:'女',pbirth:'1978-08-15',pindno:'360103197808152345',pphone:'13700000001',status:'merged',mergeType:'auto',mergeTime:'2024-06-20 14:25:00',operator:'李四',icdo3:'8140/3',topo:'乳房',morp:'浸润性导管癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-03-05',icd10:'C50.9',treaInfo:'手术+化疗',diagnosisResult:'乳腺恶性肿瘤',detailedDiagnosisResult:'左乳浸润性导管癌',hosp:'南昌市第三医院',caseno:'MZ240389',reportd:'2024-03-08',repDoct:'陈医生'}
]},
{patient:'王强',sex:'男',birth:'1990-02-28',idNo:'360702199002283456',address:'江西省赣州市章贡区长征大道50号',cards:[
{registr:'JX20240006',paddress:'江西省赣州市章贡区长征大道50号',pname:'王强',psex:'男',pbirth:'1990-02-28',pindno:'360702199002283456',pphone:'13600000001',status:'suspect',icdo3:'8070/3',topo:'胃',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIIb',tnm:'T3N2M0',inciden:'2024-01-15',icd10:'C16.9',treaInfo:'手术+化疗',diagnosisResult:'胃恶性肿瘤',detailedDiagnosisResult:'胃窦腺癌',hosp:'赣州市肿瘤医院',caseno:'MZ240201',reportd:'2024-01-18',repDoct:'刘医生'},
{registr:'JX20240007',paddress:'江西省赣州市章贡区长征大道50号',pname:'王强',psex:'男',pbirth:'1990-02-28',pindno:'360702199002283456',pphone:'13600000001',status:'multi',markTime:'2024-06-22 09:15:00',operator:'李四',icdo3:'8070/3',topo:'结肠',morp:'腺癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T3N0M0',inciden:'2024-06-20',icd10:'C18.9',treaInfo:'手术',diagnosisResult:'结肠恶性肿瘤',detailedDiagnosisResult:'升结肠腺癌',hosp:'赣南医学院第一附属医院',caseno:'MZ240901',reportd:'2024-06-23',repDoct:'周医生'}
]},
{patient:'刘洋',sex:'男',birth:'1988-06-07',idNo:'360104198806074567',address:'江西省南昌市青云谱区三店西路80号',cards:[
{registr:'JX20240008',paddress:'江西省南昌市青云谱区三店西路80号',pname:'刘洋',psex:'男',pbirth:'1988-06-07',pindno:'360104198806074567',pphone:'13500000001',status:'merged',mergeType:'auto',mergeTime:'2024-06-12 14:00:00',operator:'赵医生',icdo3:'8170/3',topo:'肝',morp:'肝细胞癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IV',tnm:'T4N1M1',inciden:'2024-04-01',icd10:'C22.0',treaInfo:'介入治疗',diagnosisResult:'肝恶性肿瘤',detailedDiagnosisResult:'肝右叶肝细胞癌',hosp:'江西省人民医院',caseno:'MZ240655',reportd:'2024-04-03',repDoct:'吴医生'}
]},
{patient:'赵敏',sex:'女',birth:'1985-12-12',idNo:'360102198512125678',address:'江西省南昌市东湖区阳明路66号',cards:[
{registr:'JX20240009',paddress:'江西省南昌市东湖区阳明路66号',pname:'赵敏',psex:'女',pbirth:'1985-12-12',pindno:'360102198512125678',pphone:'13400000001',status:'suspect',icdo3:'8070/3',topo:'甲状腺',morp:'乳头状癌',beha:'/3 恶性',grad:'I级',basi:'病理学诊断',stage:'I',tnm:'T1N0M0',inciden:'2024-02-10',icd10:'C73.9',treaInfo:'手术',diagnosisResult:'甲状腺恶性肿瘤',detailedDiagnosisResult:'甲状腺乳头状癌',hosp:'南昌市第二医院',caseno:'MZ240178',reportd:'2024-02-15',repDoct:'张医生'},
{registr:'JX20240010',paddress:'江西省南昌市东湖区阳明路66号',pname:'赵敏',psex:'女',pbirth:'1985-12-12',pindno:'360102198512125678',pphone:'13400000002',status:'multi',markTime:'2024-06-18 11:20:00',operator:'张三',icdo3:'8480/3',topo:'肺',morp:'腺癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-05-25',icd10:'C34.9',treaInfo:'手术+化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'右肺下叶腺癌',hosp:'江西省中西医结合医院',caseno:'MZ240567',reportd:'2024-05-28',repDoct:'李医生'}
]},
{patient:'陈刚',sex:'男',birth:'1972-05-20',idNo:'360112197205206789',address:'江西省南昌市新建区长堎街道',cards:[
{registr:'JX20240011',paddress:'江西省南昌市新建区长堎街道',pname:'陈刚',psex:'男',pbirth:'1972-05-20',pindno:'360112197205206789',pphone:'13300000001',status:'multi',markTime:'2024-06-10 08:30:00',operator:'王五',icdo3:'8070/3',topo:'食管',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIb',tnm:'T2N1M0',inciden:'2024-01-10',icd10:'C15.9',treaInfo:'手术+放疗',diagnosisResult:'食管恶性肿瘤',detailedDiagnosisResult:'食管中段鳞状细胞癌',hosp:'九江市第一人民医院',caseno:'MZ240105',reportd:'2024-01-15',repDoct:'孙医生'},
{registr:'JX20240012',paddress:'江西省南昌市新建区长堎街道',pname:'陈刚',psex:'男',pbirth:'1972-05-20',pindno:'360112197205206789',pphone:'13300000001',status:'multi',markTime:'2024-06-10 08:30:00',operator:'王五',icdo3:'8480/3',topo:'直肠',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIIa',tnm:'T3N1M0',inciden:'2024-04-05',icd10:'C20.9',treaInfo:'手术+化疗',diagnosisResult:'直肠恶性肿瘤',detailedDiagnosisResult:'直肠腺癌',hosp:'九江市肿瘤医院',caseno:'MZ240445',reportd:'2024-04-08',repDoct:'钱医生'}
]}
];
/* 显示态按位置派生：组内第 1 张恒为主卡，第 2 张起恒为疑似重复。
   历史数据里的 merged/multi（含 mergeType）一律不再作为显示态，避免旧状态覆盖新规则。 */
/* 已处理（标记重卡/多原发）的登记编号。标记后卡片从列表移除；
   一组若已无「疑似重复」剩余，则该组不再显示。状态存在模块级，重渲染后仍生效。 */


/* ---------- 视图派生 ----------
   待处理视图('')：显示仍有疑似重复的组，行=主卡+未标记的疑似重复。
   已判定视图('dup'/'multi'/'indep')：只显示该判定类型的已标记卡。
     · 重卡/多原发：同一人的不同卡，保留其所属组的主卡，便于识别归属。
     · 独立卡：判定为「不是同一个人」，与组内其它卡无人际关系，故不显示主卡，仅列出该卡自身。 */
const isMarked=(c,type)=>dedupMarkedRegs[c.registr]===type;
/* 待处理：组内首张以外、未被标记的卡 */
const suspectRemain=g=>g.cards.filter((c,idx)=>idx>0&&!dedupMarkedRegs[c.registr]);
/* 已判定：该组内被标记为指定类型的卡 */
const markedIn=(g,type)=>g.cards.filter(c=>isMarked(c,type));
const viewType=dedupViewState;
const isDoneView=viewType==='dup'||viewType==='multi'||viewType==='indep';
const doneLabel=viewType==='dup'?'重卡':(viewType==='multi'?'多原发':'独立卡');
/* 组列表：待处理=有剩余疑似；已判定=该类型下有已判定卡 */
const visibleGroups=isDoneView?groups.filter(g=>markedIn(g,viewType).length>0):groups.filter(g=>suspectRemain(g).length>0);
const groupHtml=visibleGroups.map((g,i)=>{
const headBg=isDoneView?(viewType==='dup'?'#f0fdf4':(viewType==='multi'?'#fef2f2':'#f8fafc')):'#f8fafc';
const borderColor=isDoneView?(viewType==='dup'?'#bbf7d0':(viewType==='multi'?'#fecaca':'#e2e8f0')):'#e2e8f0';
/* 已判定视图：重卡/多原发=主卡+该类型卡；独立卡=仅该类型卡（不含主卡） */
const rowCards=isDoneView
 ?(viewType==='indep'?g.cards.filter(c=>isMarked(c,'indep')):g.cards.filter((c,idx)=>idx===0||isMarked(c,viewType)))
 :g.cards.filter((c,idx)=>idx===0||!dedupMarkedRegs[c.registr]);
/* 组标题栏统计文字：待处理视图不显示卡数统计；已判定视图显示"N张（判定为xx）" */
const summary=isDoneView
 ?rowCards.filter(c=>isMarked(c,viewType)).length+'张（判定为'+doneLabel+'）'
 :'';
/* 人口信息差异提示：组内存在与主卡人口字段不一致的卡时，在标题栏标出，提示需人工核实是否同一人 */
const baseForGroup=g.cards[0];
const diffCardCount=rowCards.filter(c=>c!==baseForGroup&&popMatch(baseForGroup,c).diff.length>0).length; 
const popHint=diffCardCount>0
 ?'<span style="background:#fef3c7;color:#d97706;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600" title="组内有卡片与主卡的人口信息不一致，请核实是否同一人">⚠ 人口信息有差异 '+diffCardCount+' 张</span>'
 :'';
/* 组标题栏不再展示"关联时间/操作人"与"点击收起/展开"提示，仅保留可点击展开的头部 */
/* 主卡作为比对基准：组内第一张卡 */
const baseCard=g.cards[0];
const cardRows = rowCards.map((c,ci)=>{
 const done=isMarked(c,viewType);
 const ds=(ci===0&&!done)?'master':'suspect';
 const st=done?{text:doneLabel,color:'#475569',bg:'#e2e8f0'}:statusMap[ds];
 const mergeTag=(viewType==='multi'&&dedupMultiMerged[c.registr])?' <span style="background:#dcfce7;color:#16a34a;padding:1px 6px;border-radius:4px;font-size:12px;font-weight:600;margin-left:6px;white-space:nowrap" title="人工合并组 #'+dedupMultiMerged[c.registr]+'">已合并</span>':'';
 const statusCell='<span style="background:'+st.bg+';color:'+st.color+';padding:2px 8px;border-radius:4px;font-size:13px;font-weight:600">'+st.text+'</span>'+mergeTag;
 /* 主卡为组内基准卡，不参与勾选，单元格留空（不渲染置灰复选框）；已判定的卡可勾选用于恢复 */
 const checkboxHtml=done?'<input type="checkbox" class="dedup-card-check dedup-done-check" value="'+c.registr+'" onclick="event.stopPropagation();dedupCardCheckActions('+i+')" style="cursor:pointer">':(ds==='master'||isDoneView)?'':'<input type="checkbox" class="dedup-card-check" value="'+c.registr+'" onclick="event.stopPropagation();dedupCardCheckActions('+i+')" style="cursor:pointer">';
 /* 人口字段：与主卡不同的值标红加粗并标 ✗，与主卡相同则正常显示。
    不再输出「人口匹配」总结论列，差异由逐字段标红体现。 */
 const m=popMatch(baseCard,c);
 const popCells=POP_FIELDS.map(f=>{
   const val=c[f.key]||'-';
   const isDiff=m.diff.some(d=>d.label===f.label);
   return isDiff
     ?'<td class="txt" style="background:#fee2e2;color:#dc2626;font-weight:600" title="与主卡不一致（主卡：'+((baseCard&&baseCard[f.key])||'-')+'）">'+val+' <span style="font-weight:700">✗</span></td>'
     :'<td class="txt">'+val+'</td>';
 }).join('');
 /* 操作列：查看该卡对应的上报数据（跳到上报数据管理的源数据详情）。
    主卡同样可查看，故不做禁用。点击不冒泡，避免触发展开/收起。
    加 sticky-col 使该列吸附在表格右侧，横向滚动时「查看」常驻可见。
    sticky 单元格必须自带背景，否则会透出下层内容；已判定行用同色内联背景保持与整行一致。 */
 const opsBg=done?'background:#f8fafc;':'';
 const opsCell='<td class="ops sticky-col" style="'+opsBg+'"><button class="btn btn-ghost btn-xs" onclick="event.stopPropagation();dedupViewSource(\''+c.registr+'\',\''+((c.pindno)||'')+'\')">查看</button></td>';
 const rowBg=done?' style="background:#f8fafc"':'';
 return '<tr'+rowBg+'><td>'+checkboxHtml+'</td><td class="code">'+statusCell+'</td>'+popCells+'<td class="txt">'+c.topo+'</td><td class="code">'+c.morp+'</td><td class="code">'+c.beha+'</td><td class="txt">'+c.basi+'</td><td class="code">'+c.inciden+'</td><td class="txt">'+c.icd10+'</td><td class="txt">'+(c.icdo3||'-')+'</td><td class="txt">'+(c.hosp||'-')+'</td>'+opsCell+'</tr>';
}).join('');
const actionsBar=isDoneView
 ?'<div id="dedupCardActions'+i+'" style="display:none;padding:8px 16px;border-top:1px solid #e2e8f0;gap:8px"><button id="dedupCardBtn_'+i+'_restore" class="btn btn-primary btn-sm" style="display:none" onclick="dedupCardRestore()">恢复为疑似重复</button>'+(viewType==='multi'?'<button id="dedupCardBtn_'+i+'_merge" class="btn btn-outline btn-sm dedup-merge-btn" style="display:none" onclick="dedupMultiMerge()">合并选中卡</button><button id="dedupCardBtn_'+i+'_unmerge" class="btn btn-ghost btn-sm dedup-unmerge-btn" style="display:none" onclick="dedupMultiUnmerge()">解除合并</button>':'')+'</div>'
 :'<div id="dedupCardActions'+i+'" style="display:none;padding:8px 16px;border-top:1px solid #e2e8f0;gap:8px"><button id="dedupCardBtn_'+i+'_markDup" class="btn btn-primary btn-sm" style="display:none" onclick="dedupCardMarkDup()">标记重卡</button><button id="dedupCardBtn_'+i+'_markMulti" class="btn btn-primary btn-sm" style="display:none" onclick="dedupCardMarkMulti()">标记多原发</button><button id="dedupCardBtn_'+i+'_markIndep" class="btn btn-outline btn-sm" style="display:none" onclick="dedupCardMarkIndep()">标记独立卡</button></div>';
return '<div style="border:1px solid '+borderColor+';border-radius:6px;margin-bottom:12px;overflow:hidden"><div style="background:'+headBg+';padding:10px 16px;display:flex;align-items:center;gap:35px;border-bottom:1px solid '+borderColor+';cursor:pointer" onclick="dedupCardToggle('+i+')"><span style="font-weight:600;font-size:14px"><a href="javascript:void(0)" style="color:var(--primary)" onclick="event.stopPropagation();showCardDetail(this.textContent)">'+g.cards[0].registr+'</a> '+g.patient+'</span><span style="color:#667085;font-size:14px">'+g.sex+' / '+g.birth+'</span><span style="color:#667085;font-size:14px">'+g.idNo+'</span>'+(summary?'<span style="color:#667085;font-size:14px">'+summary+'</span>':'')+popHint+'</div><div class="dedup-card-sub" id="dedupCardSub'+i+'" style="padding:0"><div class="table-wrap"><table class="data-table" style="margin:0;min-width:2200px"><thead><tr><th style="width:36px"><input type="checkbox" onclick="toggleAllChecks(this,\'.dedup-card-check\')" style="cursor:pointer"></th><th class="code">状态</th><th class="txt">姓名</th><th class="code">性别</th><th class="code">出生日期</th><th class="txt">身份证号</th><th class="txt">联系电话</th><th class="txt">户籍地址</th><th class="txt">发病部位</th><th class="code">病理类型</th><th class="code">行为</th><th class="txt">诊断依据</th><th class="code">确诊日期</th><th class="txt">ICD10</th><th class="txt">ICD-O-3</th><th class="txt">诊断医院</th><th class="ops sticky-col">操作</th></tr></thead><tbody>'+cardRows+'</tbody></table></div>'+actionsBar+'</div></div>'
}).join('');
/* 卡数统计文字：待处理视图不再显示「共 N 组（主卡 X 张，疑似重复 Y 张）」，
   仅已判定视图保留「共 N 组（<判定类型> N 张）」。待处理视图下 countText 为空串。 */
const doneCount=isDoneView?visibleGroups.reduce((s,g)=>s+markedIn(g,viewType).length,0):0;
const countText=isDoneView
 ?'共 '+visibleGroups.length+' 组（'+doneLabel+' '+doneCount+' 张）'
 :'';
const emptyText=isDoneView
 ?('暂无判定为'+doneLabel+'的记录')
 :'当前没有待处理的重卡，全部已标记处理完成';
const emptyHtml=visibleGroups.length===0?'<div class="panel" style="margin-top:12px"><div class="panel-body"><div class="empty-state">'+emptyText+'</div></div></div>':'';
const sel=(v,l)=>'<option value="'+v+'"'+(dedupViewState===v?' selected':'')+'>'+l+'</option>';
/* 日期筛选项：日期类型 + 日期区间。查重依据为确诊日期/报告日期等，默认确诊日期。
   日期区间选择器(renderDateRangePicker)确认/清除后会回写 dedupDateStart/End，见 dedupDateRangeApply。 */
const dateTypeOptions=['确诊日期','报告日期','登记日期'].map(d=>'<option'+(dedupDateType===d?' selected':'')+'>'+d+'</option>').join('');
const dateRangeHtml=(typeof renderDateRangePicker==='function')?renderDateRangePicker('dr_dedup',dedupDateStart,dedupDateEnd):'<input type="date">';
return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>报卡查重</div><div class="toolbar-actions"><button class="btn btn-outline btn-sm" onclick="dedupShowMultiRule()">📖 多原发判定方法</button></div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>'+renderRegionCascader()+'</div><div class="form-group" style="min-width:160px"><label>状态</label><select onchange="dedupViewState=this.value;renderPage(\'quality-dup-card\')">'+sel('','待处理（疑似重复）')+sel('dup','重卡')+sel('multi','多原发')+sel('indep','独立卡')+'</select></div><div class="form-group" style="min-width:140px"><label>日期类型</label><select onchange="dedupDateType=this.value;renderPage(\'quality-dup-card\')">'+dateTypeOptions+'</select></div><div class="form-group date-group" style="min-width:300px"><label>日期</label>'+dateRangeHtml+'</div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="姓名 / 身份证号 / 登记编号"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')">查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')">重置</button></div></div>'+(countText?'<div style="margin-bottom:8px;color:#667085;font-size:13px">'+countText+'</div>':'')+groupHtml+'</div></div>'+emptyHtml
}
function dedupCardToggle(i){const el=document.getElementById('dedupCardSub'+i);if(el)el.style.display=el.style.display==='none'?'block':'none'}
/* 日期区间确认/清除后写入筛选状态（renderDateRangePicker 自身只更新显示，不回传业务状态）。
   日期只影响筛选条件展示，此处重渲染以保持选择结果可见。 */
function dedupDateRangeApply(){const s=document.getElementById('dr_dedup_start');const e=document.getElementById('dr_dedup_end');dedupDateStart=s?s.value:'';dedupDateEnd=e?e.value:'';toast(dedupDateStart&&dedupDateEnd?('已按'+dedupDateType+'筛选：'+dedupDateStart+' ~ '+dedupDateEnd):'已清除日期筛选')}
function dedupDateRangeClear(){dedupDateStart='';dedupDateEnd='';toast('已清除日期筛选')}
function toggleAllChecks(src,className){const table=src.closest('table');const checks=table.querySelectorAll(className+':not(:disabled)');checks.forEach(ch=>{if(ch.checked!==src.checked){ch.checked=src.checked;if(className==='.dedup-card-check'){const m=ch.getAttribute('onclick')&&ch.getAttribute('onclick').match(/dedupCardCheckActions\((\d+)\)/);if(m)dedupCardCheckActions(parseInt(m[1]))}else if(className==='.dedup-pop-check'){const m=ch.getAttribute('onclick')&&ch.getAttribute('onclick').match(/dedupPopCheckActions\((\d+)\)/);if(m)dedupPopCheckActions(parseInt(m[1]))}}})}
/* 选中记录后显示动作按钮：待处理视图=标记重卡/标记多原发/标记独立卡；已判定视图=恢复为疑似重复 */
/* 选中记录后显示动作按钮：待处理=标记重卡/多原发/独立卡；已判定=恢复为疑似重复。
   多原发视图：全局勾选 >=2 张显示「合并选中卡」，勾选含已合并卡显示「解除合并」。 */
function dedupCardCheckActions(i){
 const sub=document.getElementById('dedupCardSub'+i);if(!sub)return;
 const checks=sub.querySelectorAll('.dedup-card-check:checked');
 const actions=document.getElementById('dedupCardActions'+i);if(!actions)return;
 actions.style.display=checks.length===0?'none':'flex';
 const btnDup=document.getElementById('dedupCardBtn_'+i+'_markDup');
 const btnMulti=document.getElementById('dedupCardBtn_'+i+'_markMulti');
 const btnIndep=document.getElementById('dedupCardBtn_'+i+'_markIndep');
 const btnRestore=document.getElementById('dedupCardBtn_'+i+'_restore');
 if(btnDup)btnDup.style.display='';
 if(btnMulti)btnMulti.style.display='';
 if(btnIndep)btnIndep.style.display='';
 if(btnRestore)btnRestore.style.display='';
 dedupRefreshMergeButtons();
}
/* 所有组的「合并/解除合并」按钮按全局勾选状态统一刷新（允许跨组选择）。 */
function dedupRefreshMergeButtons(){
 const vals=Array.from(document.querySelectorAll('.dedup-card-check:checked')).map(ch=>ch.value);
 const isMulti=dedupViewState==='multi';
 const canMerge=isMulti&&vals.length>=2;
 const canUnmerge=isMulti&&vals.some(v=>!!dedupMultiMerged[v]);
 document.querySelectorAll('.dedup-merge-btn').forEach(b=>{b.style.display=canMerge?'':'none'});
 document.querySelectorAll('.dedup-unmerge-btn').forEach(b=>{b.style.display=canUnmerge?'':'none'});
}
/* 合并：选中 >=2 张判为多原发的卡，归入同一人工合并组（同一原发计数）。 */
function dedupMultiMerge(){
 const c=document.querySelectorAll('.dedup-card-check:checked');
 if(c.length<2){toast('请至少选择 2 张多原发卡进行合并','error');return}
 const regs=Array.from(c).map(ch=>ch.value);
 showConfirm('合并多原发卡','确定将选中的 '+regs.length+' 张多原发卡合并为一组吗？合并仅改变查重计数口径，原始报告卡与病灶资料保留，可随时解除合并。',()=>{
  dedupMultiMergeSeq++;const gid=dedupMultiMergeSeq;
  regs.forEach(r=>{dedupMultiMerged[r]=gid});
  toast('已合并 '+regs.length+' 张多原发卡');
  renderPage('quality-dup-card');
 });
}
/* 解除合并：把选中记录所在合并组整组解散，组内各卡恢复为独立多原发。 */
function dedupMultiUnmerge(){
 const regs=Array.from(document.querySelectorAll('.dedup-card-check:checked')).map(ch=>ch.value).filter(r=>!!dedupMultiMerged[r]);
 if(regs.length===0){toast('请先选择已合并的记录','error');return}
 showConfirm('解除合并','确定解除选中记录所在的合并组吗？解除后组内各卡恢复为独立多原发。',()=>{
  const gids={};regs.forEach(r=>{gids[dedupMultiMerged[r]]=1});
  Object.keys(dedupMultiMerged).forEach(k=>{if(gids[dedupMultiMerged[k]])delete dedupMultiMerged[k]});
  toast('已解除合并');
  renderPage('quality-dup-card');
 });
}
function dedupCardAuto(){showConfirm('快速合并','系统将自动批量处理重卡合并，每5秒自动执行一批。确定要开始吗？',()=>{dedupCardAutoRun(5)})}
function dedupCardAutoRun(sec){const overlay=document.createElement('div');overlay.className='cd-overlay';overlay.style.zIndex='10001';overlay.innerHTML='<div class="cd-dialog" style="max-width:420px;text-align:center"><div class="cd-header"><span>快速合并进行中</span></div><div class="cd-body" style="padding:32px"><div style="font-size:48px;color:var(--primary);margin-bottom:16px">⏳</div><div style="font-size:14px;color:#64748b;margin-bottom:8px">系统正在自动合并重卡，请稍候...</div><div style="font-size:24px;font-weight:700;color:var(--primary)" id="dedupAutoCountdown">'+sec+'</div><div style="font-size:13px;color:#94a3b8;margin-top:8px">秒后自动执行下一批</div><div style="margin-top:24px"><button class="btn btn-ghost btn-sm" onclick="dedupCardAutoStop()">取消</button></div></div></div>';document.body.appendChild(overlay);let count=sec;const timer=setInterval(()=>{count--;const el=document.getElementById('dedupAutoCountdown');if(el)el.textContent=count;if(count<=0){clearInterval(timer);overlay.remove();toast('快速合并完成');renderPage('quality-dup-card')}},1000);window._dedupAutoTimer=timer;window._dedupAutoOverlay=overlay}
function dedupCardAutoStop(){if(window._dedupAutoTimer){clearInterval(window._dedupAutoTimer)}if(window._dedupAutoOverlay){window._dedupAutoOverlay.remove()}toast('已取消快速合并')}
/* 记录已标记的登记编号与处理类型，标记后卡片从「待处理」列表移除 */
function dedupApplyMarked(regs,type){regs.forEach(r=>{dedupMarkedRegs[r]=type})}
/* 恢复为疑似重复：清除标记，卡片回到原组的待处理列表 */
function dedupCardRestore(){const c=document.querySelectorAll('.dedup-card-check:checked');if(c.length===0){toast('请先选择要恢复的记录','error');return}const regs=Array.from(c).map(ch=>ch.value).filter(r=>dedupMarkedRegs[r]);if(regs.length===0){toast('请选择已判定为重卡、多原发或独立卡的记录','error');return}const cnt=regs.length;showConfirm('恢复为疑似重复','确定要将选中的 '+cnt+' 条记录恢复为疑似重复吗？恢复后回到待处理列表，可重新标记。',()=>{regs.forEach(r=>{delete dedupMarkedRegs[r];delete dedupMultiMerged[r]});toast('已恢复 '+cnt+' 条记录为疑似重复');renderPage('quality-dup-card')})}
function dedupCardMarkDup(){const c=document.querySelectorAll('.dedup-card-check:checked');if(c.length===0){toast('请先选择要标记的记录','error');return}const regs=Array.from(c).map(ch=>ch.value);const cnt=regs.length;showConfirm('标记重卡','确定要将选中的 '+cnt+' 条记录标记为重卡吗？标记后可在「重卡」筛选中查看或恢复。',()=>{dedupApplyMarked(regs,'dup');toast('已标记重卡，共 '+cnt+' 条记录');renderPage('quality-dup-card')})}
function dedupCardMarkMulti(){const c=document.querySelectorAll('.dedup-card-check:checked');if(c.length===0){toast('请先选择要标记的记录','error');return}const regs=Array.from(c).map(ch=>ch.value);const cnt=regs.length;showConfirm('标记多原发','确定要将选中的 '+cnt+' 条记录标记为多原发吗？标记后可在「多原发」筛选中查看或恢复。',()=>{dedupApplyMarked(regs,'multi');toast('已标记为多原发，共 '+cnt+' 条记录');renderPage('quality-dup-card')})}
/* 判定为「不是同一个人」：该卡与组内其它卡无重复关系，标记后移出重卡列表 */
function dedupCardMarkIndep(){const c=document.querySelectorAll('.dedup-card-check:checked');if(c.length===0){toast('请先选择要标记的记录','error');return}const regs=Array.from(c).map(ch=>ch.value);const cnt=regs.length;showConfirm('标记独立卡','确定要将选中的 '+cnt+' 条记录判定为独立卡吗？该卡与组内其它卡确非同一人，标记后移出重卡列表，不再计入重卡统计。',()=>{dedupApplyMarked(regs,'indep');toast('已标记为独立卡，共 '+cnt+' 条记录');renderPage('quality-dup-card')})}

function renderDedupRel(){const groups=[{patient:'张伟',sex:'男',birth:'1965-03-12',idNo:'360102196503121234',relTime:'2024-06-15 10:30:00',operator:'张三',cards:[{registr:'JX20240001',icdo3:'8070/3',topo:'肺',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIIa',tnm:'T2N1M0',inciden:'2024-03-15',icd10:'C34.9',treaInfo:'手术+化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'右肺上叶鳞状细胞癌',hosp:'江西省肿瘤医院',caseno:'MZ240501',reportd:'2024-03-18',repDoct:'王医生'},{registr:'JX20240002',reco:'重卡',topo:'肺',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIb',tnm:'T2N0M0',inciden:'2024-04-20',icd10:'C34.9',treaInfo:'化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'左肺下叶腺癌',hosp:'南昌大学第一附属医院',caseno:'MZ240622',reportd:'2024-04-22',repDoct:'李医生'},{registr:'JX20240003',reco:'重卡',topo:'肺上叶',morp:'鳞状细胞癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIIa',tnm:'T2N1M0',inciden:'2024-05-10',icd10:'C34.1',treaInfo:'手术+放疗',diagnosisResult:'肺上叶恶性肿瘤',detailedDiagnosisResult:'右肺上叶鳞状细胞癌',hosp:'南昌市第一医院',caseno:'MZ240734',reportd:'2024-05-12',repDoct:'赵医生'}]},{patient:'李娜',sex:'女',birth:'1978-08-15',idNo:'360103197808152345',relTime:'2024-06-20 14:25:00',operator:'李四',cards:[{registr:'JX20240004',icdo3:'8070/3',topo:'乳房',morp:'浸润性导管癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-02-20',icd10:'C50.9',treaInfo:'手术+化疗+放疗',diagnosisResult:'乳腺恶性肿瘤',detailedDiagnosisResult:'左乳浸润性导管癌',hosp:'江西省妇幼保健院',caseno:'MZ240312',reportd:'2024-02-25',repDoct:'张医生'},{registr:'JX20240005',reco:'重卡',topo:'乳房',morp:'浸润性导管癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-03-05',icd10:'C50.9',treaInfo:'手术+化疗',diagnosisResult:'乳腺恶性肿瘤',detailedDiagnosisResult:'左乳浸润性导管癌',hosp:'南昌市第三医院',caseno:'MZ240389',reportd:'2024-03-08',repDoct:'陈医生'}]}];const groupHtml=groups.map((g,i)=>{const headBg='#f0fdf4';const borderColor='#86efac';const labelText='已合并';const labelColor='#22c55e';const cardRows=g.cards.map(c=>'<tr><td><input type="checkbox" class="dedup-rel-check" value="'+c.registr+'"></td><td class="code">'+c.reco+'</td><td class="txt">'+c.topo+'</td><td class="txt">'+c.morp+'</td><td class="code">'+c.beha+'</td><td class="txt">'+c.grad+'</td><td class="txt">'+c.basi+'</td><td class="code">'+c.stage+'</td><td class="code">'+c.tnm+'</td><td class="code">'+c.inciden+'</td><td class="txt">'+c.icd10+'</td><td class="txt">'+(c.treaInfo||'-')+'</td><td class="txt">'+c.diagnosisResult+'</td><td class="txt">'+(c.detailedDiagnosisResult||'-')+'</td><td class="txt">'+c.hosp+'</td><td class="txt">'+c.caseno+'</td><td class="code">'+c.reportd+'</td><td class="txt">'+c.repDoct+'</td></tr>').join('');return '<div style="border:1px solid '+borderColor+';border-radius:6px;margin-bottom:12px;overflow:hidden"><div style="background:'+headBg+';padding:10px 16px;display:flex;align-items:center;gap:35px;border-bottom:1px solid '+borderColor+';cursor:pointer" onclick="dedupRelToggle('+i+')"><span style="font-weight:600;font-size:14px"><a href="javascript:void(0)" style="color:var(--primary)" onclick="event.stopPropagation();showCardDetail(this.textContent)">'+g.cards[0].registr+'</a> '+g.patient+'</span><span style="color:#667085;font-size:14px">'+g.sex+' / '+g.birth+'</span><span style="color:#667085;font-size:14px">'+g.idNo+'</span><span style="background:'+labelColor+'20;color:'+labelColor+';padding:2px 8px;border-radius:4px;font-size:14px;font-weight:600">'+labelText+'</span><span style="color:#667085;font-size:14px">'+g.cards.length+' 张报告卡</span><span style="color:#667085;font-size:14px;margin-left:auto">关联时间: '+g.relTime+' | 操作人: '+g.operator+'</span><span style="color:#94a3b8;font-size:14px">点击收起/展开 ▾</span></div><div class="dedup-rel-sub" id="dedupRelSub'+i+'" style="padding:0"><div class="table-wrap"><table class="data-table" style="margin:0;min-width:2016px"><thead><tr><th style="width:36px"><input type="checkbox" onclick="toggleAllChecks(this,\'.dedup-rel-check\')" style="cursor:pointer"></th><th class="code">记录类型</th><th class="txt">发病部位</th><th class="code">病理类型</th><th class="code">行为</th><th class="txt">分级</th><th class="txt">诊断依据</th><th class="code">临床分期</th><th class="code">TNM分期</th><th class="code">确诊日期</th><th class="txt">ICD10</th><th class="txt">治疗信息</th><th class="txt">诊断结果</th><th class="txt">诊断详细结果</th><th class="txt">住院号</th><th class="txt">门诊号</th><th class="code">报告日期</th><th class="txt">报告医师</th></tr></thead><tbody>'+cardRows+'</tbody></table></div></div></div>'}).join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>重卡关系查看</div><div class="toolbar-actions"><button class="btn btn-primary btn-sm" onclick="dedupRelRestore()">快速还原</button></div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>'+renderRegionCascader()+'</div><div class="form-group"><label>检索维度</label><select><option value="">全部</option><option>登记编号</option><option>姓名</option><option>身份证号</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 姓名 / 身份证号"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')">查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')">重置</button></div></div><div style="margin-bottom:8px;color:#667085;font-size:13px">共 '+groups.length+' 组重卡关系</div>'+groupHtml+'</div></div>'}
function dedupRelToggle(i){const el=document.getElementById('dedupRelSub'+i);if(el)el.style.display=el.style.display==='none'?'block':'none'}
function dedupRelRestore(){const c=document.querySelectorAll('.dedup-rel-check:checked');if(c.length===0){toast('请先选择要还原的记录','error');return}showConfirm('快速还原','确定要将选中的 '+c.length+' 条记录还原为独立卡吗？还原后重卡关系将解除。',()=>{toast('还原成功，已恢复为独立卡');renderPage('quality-dup-rel')})}

function renderDedupMulti(){const groups=[{patient:'王强',sex:'男',birth:'1990-02-28',idNo:'360702199002283456',markTime:'2024-06-25 09:15:00',operator:'刘医生',cards:[{registr:'JX20240006',icdo3:'8070/3',topo:'胃',morp:'腺癌',beha:'/3 恶性',grad:'III级',basi:'病理学诊断',stage:'IIIb',tnm:'T3N2M0',inciden:'2024-01-15',icd10:'C16.9',treaInfo:'手术+化疗',diagnosisResult:'胃恶性肿瘤',detailedDiagnosisResult:'胃窦腺癌',hosp:'赣州市肿瘤医院',caseno:'MZ240201',reportd:'2024-01-18',repDoct:'刘医生'},{registr:'JX20240007',icdo3:'8480/3',topo:'结肠',morp:'腺癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T3N0M0',inciden:'2024-06-20',icd10:'C18.9',treaInfo:'手术',diagnosisResult:'结肠恶性肿瘤',detailedDiagnosisResult:'升结肠腺癌',hosp:'赣南医学院第一附属医院',caseno:'MZ240901',reportd:'2024-06-23',repDoct:'周医生'}]},{patient:'赵敏',sex:'女',birth:'1985-12-12',idNo:'360102198512125678',markTime:'2024-06-28 11:20:00',operator:'张医生',cards:[{registr:'JX20240009',icdo3:'8070/3',topo:'甲状腺',morp:'乳头状癌',beha:'/3 恶性',grad:'I级',basi:'病理学诊断',stage:'I',tnm:'T1N0M0',inciden:'2024-02-10',icd10:'C73.9',treaInfo:'手术',diagnosisResult:'甲状腺恶性肿瘤',detailedDiagnosisResult:'甲状腺乳头状癌',hosp:'南昌市第二医院',caseno:'MZ240178',reportd:'2024-02-15',repDoct:'张医生'},{registr:'JX20240010',icdo3:'8480/3',topo:'肺',morp:'腺癌',beha:'/3 恶性',grad:'II级',basi:'病理学诊断',stage:'IIa',tnm:'T1N1M0',inciden:'2024-05-25',icd10:'C34.9',treaInfo:'手术+化疗',diagnosisResult:'肺恶性肿瘤',detailedDiagnosisResult:'右肺下叶腺癌',hosp:'江西省中西医结合医院',caseno:'MZ240567',reportd:'2024-05-28',repDoct:'李医生'}]}];const groupHtml=groups.map((g,i)=>{const headBg='#fef2f2';const borderColor='#fca5a5';const labelText='多原发';const labelColor='#ef4444';const cardRows=g.cards.map(c=>'<tr><td><input type="checkbox" class="dedup-multi-check" value="'+c.registr+'"></td><td class="code">'+c.reco+'</td><td class="txt">'+c.topo+'</td><td class="txt">'+c.morp+'</td><td class="code">'+c.beha+'</td><td class="txt">'+c.grad+'</td><td class="txt">'+c.basi+'</td><td class="code">'+c.stage+'</td><td class="code">'+c.tnm+'</td><td class="code">'+c.inciden+'</td><td class="txt">'+c.icd10+'</td><td class="txt">'+(c.treaInfo||'-')+'</td><td class="txt">'+c.diagnosisResult+'</td><td class="txt">'+(c.detailedDiagnosisResult||'-')+'</td><td class="txt">'+c.hosp+'</td><td class="txt">'+c.caseno+'</td><td class="code">'+c.reportd+'</td><td class="txt">'+c.repDoct+'</td></tr>').join('');return '<div style="border:1px solid '+borderColor+';border-radius:6px;margin-bottom:12px;overflow:hidden"><div style="background:'+headBg+';padding:10px 16px;display:flex;align-items:center;gap:35px;border-bottom:1px solid '+borderColor+';cursor:pointer" onclick="dedupMultiToggle('+i+')"><span style="font-weight:600;font-size:14px"><a href="javascript:void(0)" style="color:var(--primary)" onclick="event.stopPropagation();showCardDetail(this.textContent)">'+g.cards[0].registr+'</a> '+g.patient+'</span><span style="color:#667085;font-size:14px">'+g.sex+' / '+g.birth+'</span><span style="color:#667085;font-size:14px">'+g.idNo+'</span><span style="background:'+labelColor+'20;color:'+labelColor+';padding:2px 8px;border-radius:4px;font-size:14px;font-weight:600">'+labelText+'</span><span style="color:#667085;font-size:14px">'+g.cards.length+' 个原发灶</span><span style="color:#667085;font-size:14px;margin-left:auto">标记时间: '+g.markTime+' | 操作人: '+g.operator+'</span><span style="color:#94a3b8;font-size:14px">点击收起/展开 ▾</span></div><div class="dedup-multi-sub" id="dedupMultiSub'+i+'" style="padding:0"><div class="table-wrap"><table class="data-table" style="margin:0;min-width:2016px"><thead><tr><th style="width:36px"><input type="checkbox" onclick="toggleAllChecks(this,\'.dedup-multi-check\')" style="cursor:pointer"></th><th class="code">记录类型</th><th class="txt">发病部位</th><th class="code">病理类型</th><th class="code">行为</th><th class="txt">分级</th><th class="txt">诊断依据</th><th class="code">临床分期</th><th class="code">TNM分期</th><th class="code">确诊日期</th><th class="txt">ICD10</th><th class="txt">治疗信息</th><th class="txt">诊断结果</th><th class="txt">诊断详细结果</th><th class="txt">住院号</th><th class="txt">门诊号</th><th class="code">报告日期</th><th class="txt">报告医师</th></tr></thead><tbody>'+cardRows+'</tbody></table></div></div></div>'}).join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>多原发关系查看</div><div class="toolbar-actions"><button class="btn btn-primary btn-sm" onclick="dedupMultiRestore()">快速还原</button></div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>'+renderRegionCascader()+'</div><div class="form-group"><label>检索维度</label><select><option value="">全部</option><option>登记编号</option><option>姓名</option><option>身份证号</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 姓名 / 身份证号"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')">查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')">重置</button></div></div><div style="margin-bottom:8px;color:#667085;font-size:13px">共 '+groups.length+' 组多原发关系</div>'+groupHtml+'</div></div>'}
function dedupMultiToggle(i){const el=document.getElementById('dedupMultiSub'+i);if(el)el.style.display=el.style.display==='none'?'block':'none'}
function dedupMultiRestore(){const c=document.querySelectorAll('.dedup-multi-check:checked');if(c.length===0){toast('请先选择要还原的记录','error');return}showConfirm('快速还原','确定要将选中的 '+c.length+' 条记录取消多原发标记吗？还原后各卡恢复独立。',()=>{toast('还原成功，已取消多原发标记');renderPage('quality-dup-multi')})}

function renderDedupPop(){
const groups=[
{radio:'1',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cperson:'张父',cphone:'13800000002',cards:[
{registr:'JX20240001',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cperson:'张父',cphone:'13800000002',address:'江西省南昌市东湖区阳明路88号',conservation:'江西省南昌市东湖区永叔路66号'},
{registr:'JX20240002',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cperson:'张父',cphone:'13800000002',address:'江西省南昌市东湖区阳明路88号',conservation:'江西省南昌市东湖区阳明路90号'},
{registr:'JX20240003',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13900000001',cperson:'张母',cphone:'13900000002',address:'江西省南昌市东湖区阳明路28号',conservation:'江西省南昌市东湖区永叔路66号'}
]},
{radio:'2',name:'李娜',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cperson:'李夫',cphone:'13700000002',cards:[
{registr:'JX20240004',name:'李娜',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cperson:'李夫',cphone:'13700000002',address:'江西省南昌市西湖区站前西路100号',conservation:'江西省南昌市西湖区站前西路100号'},
{registr:'JX20240005',name:'李娜',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cperson:'李夫',cphone:'13700000002',address:'江西省南昌市西湖区站前西路102号',conservation:'江西省南昌市西湖区站前西路100号'}
]},
{radio:'3',name:'王强',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cperson:'王母',cphone:'13600000002',cards:[
{registr:'JX20240006',name:'王强',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cperson:'王母',cphone:'13600000002',address:'江西省赣州市章贡区长征大道50号',conservation:'江西省赣州市章贡区长征大道50号'},
{registr:'JX20240007',name:'王强',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cperson:'王母',cphone:'13600000002',address:'江西省赣州市章贡区长征大道52号',conservation:'江西省赣州市章贡区长征大道50号'}
]},
{radio:'4',name:'刘洋',indno:'360104198806074567',sex:'男',birthda:'1988-06-07',phone:'13500000001',cperson:'刘妻',cphone:'13500000002',cards:[
{registr:'JX20240008',name:'刘洋',indno:'360104198806074567',sex:'男',birthda:'1988-06-07',phone:'13500000001',cperson:'刘妻',cphone:'13500000002',address:'江西省南昌市青云谱区三店西路80号',conservation:'江西省南昌市青云谱区三店西路80号'}
]}
];

const groupHtml=groups.map((g,i)=>{
const isDup=g.cards.length>1;
const labelText=isDup?'疑似重复':'独立';
const labelColor=isDup?'#f59e0b':'#94a3b8';
const bgColor=isDup?'#fffbeb':'#f8fafc';
const borderColor=isDup?'#fde68a':'#e2e8f0';
const cardRows=g.cards.map((c,j)=>'<tr><td><input type="checkbox" class="dedup-pop-check" value="'+c.registr+'" onclick="event.stopPropagation();dedupPopCheckActions('+i+')" style="cursor:pointer"></td><td class="txt">'+c.indno+'</td><td class="code">'+c.sex+'</td><td class="code">'+c.birthda+'</td><td class="txt">'+c.phone+'</td><td class="txt">'+c.cperson+'</td><td class="txt">'+c.cphone+'</td><td class="txt">'+c.address+'</td><td class="txt">'+c.conservation+'</td></tr>').join('');
const actionsBar='<div id="dedupPopActions'+i+'" style="display:none;padding:8px 16px;border-top:1px solid #e2e8f0;gap:8px"><button class="btn btn-primary btn-sm" onclick="dedupPopCompare()">对比合并</button></div>';
return '<div style="border:1px solid '+borderColor+';border-radius:6px;margin-bottom:12px;overflow:hidden"><div style="background:'+bgColor+';padding:10px 16px;display:flex;align-items:center;gap:35px;border-bottom:1px solid '+borderColor+';cursor:pointer" onclick="dedupPopToggle('+i+')"><span style="font-weight:600;font-size:14px"><a href="javascript:void(0)" style="color:var(--primary)" onclick="event.stopPropagation();showCardDetail(this.textContent)">'+g.cards[0].registr+'</a> '+g.name+'</span><span style="color:#667085;font-size:14px">'+g.sex+' / '+g.birthda+'</span><span style="color:#667085;font-size:14px">'+g.indno+'</span><span style="color:#667085;font-size:14px">电话: '+g.phone+'</span><span style="background:'+labelColor+'20;color:'+labelColor+';padding:2px 8px;border-radius:4px;font-size:14px;font-weight:600">'+labelText+'</span><span style="color:#667085;font-size:14px">'+g.cards.length+' 张关联卡</span><span style="margin-left:auto;color:#94a3b8;font-size:14px">点击收起/展开 \u25be</span></div><div class="dedup-pop-sub" id="dedupPopSub'+i+'" style="padding:0"><table class="data-table" style="margin:0;min-width:1008px"><thead><tr><th style="width:36px"><input type="checkbox" onclick="toggleAllChecks(this,\'.dedup-pop-check\')" style="cursor:pointer"></th><th class="txt">身份证号</th><th class="code">性别</th><th class="code">出生日期</th><th class="txt">联系电话</th><th class="txt">联系人</th><th class="txt">联系人电话</th><th class="txt">户籍地址</th><th class="txt">常住地址</th></tr></thead><tbody>'+cardRows+'</tbody></table>'+actionsBar+'</div></div>'
}).join('');

return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">\u25cf</span>发病人口信息查重</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>过滤行政区划</label>'+renderRegionCascader()+'</div><div class="form-group date-group" style="min-width:340px"><label>出生年月</label>'+renderDateRangePicker('dr_pop','1956-01-01','1961-12-31')+'</div><div class="form-group" style="min-width:200px"><label>查重依据</label><div style="position:relative" class="multi-check-dropdown"><div style="height:34px;padding:6px 12px;border:1px solid #cbd5e1;border-radius:4px;cursor:pointer;background:#fff;display:flex;align-items:center;justify-content:space-between;min-width:200px" onclick="dedupPopToggleCond(this)"><span class="multi-check-label" style="font-size:13px;color:#94a3b8">请选择查重依据</span><span style="color:#94a3b8;font-size:12px">▾</span></div><div style="display:none;position:absolute;top:36px;left:0;right:0;background:#fff;border:1px solid #e2e8f0;border-radius:4px;box-shadow:0 4px 6px -1px rgba(0,0,0,.1);z-index:100;max-height:200px;overflow-y:auto"><label style="display:flex;align-items:center;padding:8px 12px;cursor:pointer;border-bottom:1px solid #f1f5f9;font-size:13px"><input type="checkbox" value="身份证号码" style="margin-right:8px;width:12px;height:12px" onchange="dedupPopUpdateCond(this)">身份证号码</label><label style="display:flex;align-items:center;padding:8px 12px;cursor:pointer;border-bottom:1px solid #f1f5f9;font-size:13px"><input type="checkbox" value="姓名及联系电话" style="margin-right:8px;width:12px;height:12px" onchange="dedupPopUpdateCond(this)">姓名及联系电话</label><label style="display:flex;align-items:center;padding:8px 12px;cursor:pointer;border-bottom:1px solid #f1f5f9;font-size:13px"><input type="checkbox" value="联系人及联系电话" style="margin-right:8px;width:12px;height:12px" onchange="dedupPopUpdateCond(this)">联系人及联系电话</label><label style="display:flex;align-items:center;padding:8px 12px;cursor:pointer;font-size:13px"><input type="checkbox" value="姓名性别出生年月和地址" style="margin-right:8px;width:12px;height:12px" onchange="dedupPopUpdateCond(this)">姓名性别出生年月和地址</label></div></div></div><div class="form-group" style="min-width:100px"><label>检索类型</label><select><option>登记编号</option><option>姓名</option><option>身份证号</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="请输入检索内容"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')">\uF002 查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')">\u21b6 重置</button></div></div><div style="margin-bottom:8px;color:#667085;font-size:13px">\u5171 '+groups.length+' 组（疑似重复 '+groups.filter(g=>g.cards.length>1).length+' 组，独立 '+groups.filter(g=>g.cards.length===1).length+' 组）</div>'+groupHtml+'<div class="void-pagination"><span class="void-pagination-info">共 '+groups.length+' 组记录，第 1/1 页</span><div class="void-pagination-controls"><button disabled>\u9996\u9875</button><button disabled>\u2039</button><input type="text" value="1" readonly><button disabled>\u203a</button><button disabled>\u5c3e\u9875</button></div></div></div></div>'
}
function dedupPopToggle(i){const el=document.getElementById('dedupPopSub'+i);if(el)el.style.display=el.style.display==='none'?'block':'none'}
function dedupPopCheckActions(i){const sub=document.getElementById('dedupPopSub'+i);if(!sub)return;const checks=sub.querySelectorAll('.dedup-pop-check:checked');const actions=document.getElementById('dedupPopActions'+i);if(!actions)return;actions.style.display=checks.length>=2?'flex':'none'}
function dedupPopBatch(){const r=document.querySelector('input[name=dedupPopRadio]:checked');if(!r){toast('必须选择一条记录');return}showConfirm('对比合并','确定要对比合并选中的记录吗？合并后保留主记录，其他记录标记为已合并。',()=>{toast('合并成功');renderPage('quality-dup-pop')})}


function dedupPopMerge(){const c=document.querySelectorAll('.dedup-pop-check:checked');if(c.length<2){toast('请至少选择2条记录进行合并');return}showConfirm('确认合并','确定要将选中的 '+c.length+' 条记录合并吗？',()=>{toast('合并成功');renderPage('quality-dup-pop')})}
function dedupPopCompare(){const checked=document.querySelectorAll('.dedup-pop-check:checked');if(checked.length===0){toast('请先选择记录');return}if(checked.length===1){toast('请至少选择2条记录进行对比');return}const selectedValues=Array.from(checked).map(c=>c.value);const allGroups=[{name:'张伟',cards:[{registr:'JX20240001',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cperson:'张父',cphone:'13800000002',address:'江西省南昌市东湖区阳明路88号',conservation:'江西省南昌市东湖区永叔路66号'},{registr:'JX20240002',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13800000001',cperson:'张父',cphone:'13800000002',address:'江西省南昌市东湖区阳明路88号',conservation:'江西省南昌市东湖区阳明路90号'},{registr:'JX20240003',name:'张伟',indno:'360102196503121234',sex:'男',birthda:'1965-03-12',phone:'13900000001',cperson:'张母',cphone:'13900000002',address:'江西省南昌市东湖区阳明路28号',conservation:'江西省南昌市东湖区永叔路66号'}]},{name:'李娜',cards:[{registr:'JX20240004',name:'李娜',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cperson:'李夫',cphone:'13700000002',address:'江西省南昌市西湖区站前西路100号',conservation:'江西省南昌市西湖区站前西路100号'},{registr:'JX20240005',name:'李娜',indno:'360103197808152345',sex:'女',birthda:'1978-08-15',phone:'13700000001',cperson:'李夫',cphone:'13700000002',address:'江西省南昌市西湖区站前西路102号',conservation:'江西省南昌市西湖区站前西路100号'}]},{name:'王强',cards:[{registr:'JX20240006',name:'王强',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cperson:'王母',cphone:'13600000002',address:'江西省赣州市章贡区长征大道50号',conservation:'江西省赣州市章贡区长征大道50号'},{registr:'JX20240007',name:'王强',indno:'360702199002283456',sex:'男',birthda:'1990-02-28',phone:'13600000001',cperson:'王母',cphone:'13600000002',address:'江西省赣州市章贡区长征大道52号',conservation:'江西省赣州市章贡区长征大道50号'}]},{name:'刘洋',cards:[{registr:'JX20240008',name:'刘洋',indno:'360104198806074567',sex:'男',birthda:'1988-06-07',phone:'13500000001',cperson:'刘妻',cphone:'13500000002',address:'江西省南昌市青云谱区三店西路80号',conservation:'江西省南昌市青云谱区三店西路80号'}]}];const cards=[];for(const g of allGroups){for(const c of g.cards){if(selectedValues.includes(c.registr)){cards.push(c)}}}if(cards.length<2){toast('请至少选择2条记录进行对比');return}const fields=[{key:'registr',label:'登记编号'},{key:'name',label:'姓名'},{key:'indno',label:'身份证号'},{key:'sex',label:'性别'},{key:'birthda',label:'出生日期'},{key:'phone',label:'联系电话'},{key:'cperson',label:'联系人'},{key:'cphone',label:'联系人电话'},{key:'address',label:'户籍地址'},{key:'conservation',label:'常住地址'}];const overlay=document.createElement('div');overlay.className='cd-overlay';overlay.style.zIndex='10000';const colHeaders=cards.map((c,i)=>'<th style="min-width:120px"><label style="display:flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" class="dedup-cmp-col-check" data-idx="'+i+'" checked onchange="dedupCmpToggleCol(this,'+i+')"> <a href="javascript:void(0)" style="color:var(--primary)" onclick="showCardDetail(this.textContent)">'+c.registr+'</a></label></th>').join('');const rowsHtml=fields.map(f=>{const cells=cards.map((c,i)=>'<td class="dedup-cmp-cell" data-field="'+f.key+'" data-idx="'+i+'" onclick="dedupCmpSelectCell(this)" style="cursor:pointer;position:relative">'+(c[f.key]||'-')+'</td>').join('');return '<tr><td style="font-weight:600;background:#f8fafc;white-space:nowrap">'+f.label+'</td>'+cells+'</tr>'}).join('');overlay.innerHTML='<div class="cd-dialog" style="max-width:90vw;width:auto"><div class="cd-header"><span>发病人口信息对比合并（'+cards.length+'条记录）</span><span class="cd-close" onclick="dedupCmpCancel()">×</span></div><div class="cd-body" style="padding:0"><div style="padding:12px 16px;background:#f0f9ff;border-bottom:1px solid #e2e8f0;font-size:13px;color:#475569">点击各字段的值来选择合并后保留的数据（选中值以绿色 ✓ 标记），取消表头复选框可排除该记录参与合并。</div><div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="data-table tbl-auto" style="margin:0"><thead><tr><th style="position:sticky;left:0;z-index:2;background:#fff">字段</th>'+colHeaders+'</tr></thead><tbody>'+rowsHtml+'</tbody></table></div></div><div class="cd-header" style="border-top:1px solid #e2e8f0;border-bottom:none;justify-content:flex-end;gap:8px"><button class="btn btn-ghost btn-sm" onclick="dedupCmpReset()">重置</button><button class="btn btn-ghost btn-sm" onclick="dedupCmpCancel()">取消</button><button class="btn btn-primary btn-sm" onclick="dedupPopCmpSaveMerge()">信息合并</button></div></div>';overlay.addEventListener('click',e=>{if(e.target===overlay)dedupCmpCancel()});document.body.appendChild(overlay);overlay.querySelectorAll('.dedup-cmp-cell').forEach(cell=>{const field=cell.dataset.field;const idx=parseInt(cell.dataset.idx);const val=cards[idx][field];if(val&&(idx===0||cards.slice(0,idx).every(c=>c[field]!==val))){dedupCmpHighlightCell(cell)}})}
/* 关闭浮层（发病人口信息查重页仍在调用） */
function dedupCmpCancel(){const overlays=document.querySelectorAll('.cd-overlay');overlays.forEach(o=>{if(o.style.zIndex==='10000'||o.style.zIndex==='')o.remove()})}
function dedupPopCmpSaveMerge(){showConfirm('信息合并','确定要执行信息合并吗？合并后保留选中值，其余记录标记为已合并。',()=>{toast('信息合并成功');dedupCmpCancel();renderPage('quality-dup-pop')})}

// ========== 2.3.5 自动查重参数 & 2.3.6 合并字段参数 ==========
let dedupParamState={type:'condition',keyword:'',editingId:null,formType:'condition'};
let dedupFieldParamState={keyword:''};

// 合并字段参数（2.3.6）：覆盖报告卡全部字段（基本信息 + 肿瘤报告信息 + 随访报告信息），共 44 条
const dedupFieldParamData=[
{var:'Indno',name:'身份证号',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者身份证号码，唯一标识人口'},
{var:'OtherName',name:'其它证件',priority:'是否为空',status:'启用',group:'基本信息',desc:'非身份证的证件类型'},
{var:'OtherCid',name:'其它证件号',priority:'是否为空',status:'启用',group:'基本信息',desc:'其它证件号码'},
{var:'Name',name:'姓名',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者姓名'},
{var:'Sex',name:'性别',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者性别'},
{var:'BirthDa',name:'出生日期',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者出生日期'},
{var:'Phone',name:'联系电话',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者联系电话'},
{var:'Cperson',name:'联系人',priority:'是否为空',status:'启用',group:'基本信息',desc:'联系人姓名'},
{var:'Cprel',name:'联系人关系',priority:'是否为空',status:'启用',group:'基本信息',desc:'联系人与患者关系'},
{var:'Cphone',name:'联系人电话',priority:'是否为空',status:'启用',group:'基本信息',desc:'联系人电话'},
{var:'Trib',name:'民族',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者民族'},
{var:'Mari',name:'婚姻状况',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者婚姻状况'},
{var:'Occu',name:'职业',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者职业'},
{var:'Company',name:'工作单位',priority:'是否为空',status:'启用',group:'基本信息',desc:'患者工作单位'},
{var:'Address',name:'户籍地址',priority:'户籍详细等级',status:'启用',group:'基本信息',desc:'户籍行政区划地址'},
{var:'Addressdet',name:'户籍详细地址',priority:'户籍详细等级',status:'启用',group:'基本信息',desc:'户籍详细门牌号'},
{var:'Conservation',name:'常住地址',priority:'户籍详细等级',status:'启用',group:'基本信息',desc:'常住地址'},
{var:'Mar',name:'确诊日期',priority:'确诊日期早',status:'启用',group:'肿瘤报告信息',desc:'肿瘤确诊日期'},
{var:'Topo',name:'发病部位',priority:'发病部位',status:'启用',group:'肿瘤报告信息',desc:'肿瘤发病部位'},
{var:'Subtopo',name:'亚部位',priority:'发病部位',status:'启用',group:'肿瘤报告信息',desc:'发病亚部位'},
{var:'Morp',name:'病理类型',priority:'形态学编码',status:'启用',group:'肿瘤报告信息',desc:'形态学诊断'},
{var:'Beha',name:'行为',priority:'是否为空',status:'启用',group:'肿瘤报告信息',desc:'肿瘤行为编码'},
{var:'Grad',name:'分级',priority:'诊断级别',status:'启用',group:'肿瘤报告信息',desc:'肿瘤分化分级'},
{var:'Basi',name:'诊断依据',priority:'诊断级别',status:'启用',group:'肿瘤报告信息',desc:'诊断依据级别'},
{var:'Tnm',name:'TNM分期',priority:'诊断级别',status:'启用',group:'肿瘤报告信息',desc:'TNM分期'},
{var:'Stage',name:'临床分期',priority:'诊断级别',status:'启用',group:'肿瘤报告信息',desc:'临床分期'},
{var:'Icd10',name:'ICD10编码',priority:'形态学编码',status:'启用',group:'肿瘤报告信息',desc:'ICD-10疾病编码'},
{var:'DiagnosisResult',name:'诊断结果',priority:'诊断级别',status:'启用',group:'肿瘤报告信息',desc:'诊断结果'},
{var:'DetailedDiagnosisResult',name:'详细诊断结果',priority:'诊断级别',status:'启用',group:'肿瘤报告信息',desc:'详细诊断结果'},
{var:'TreatInfo',name:'治疗信息',priority:'治疗信息',status:'启用',group:'肿瘤报告信息',desc:'治疗方式及日期'},
{var:'Caseno',name:'门诊号',priority:'是否为空',status:'启用',group:'肿瘤报告信息',desc:'门诊号'},
{var:'Hosp',name:'住院号',priority:'是否为空',status:'启用',group:'肿瘤报告信息',desc:'住院号'},
{var:'Reportd',name:'报告日期',priority:'确诊日期早',status:'启用',group:'肿瘤报告信息',desc:'报告卡填报日期'},
{var:'RepDoct',name:'报告医师',priority:'是否为空',status:'启用',group:'肿瘤报告信息',desc:'报告医师'},
{var:'ReportUnit',name:'报告单位',priority:'医院等级',status:'启用',group:'肿瘤报告信息',desc:'报告医疗机构'},
{var:'Dlc',name:'最后接触日期',priority:'更新随访',status:'启用',group:'随访报告信息',desc:'最后随访接触日期'},
{var:'State',name:'最后接触状态',priority:'更新随访',status:'启用',group:'随访报告信息',desc:'存活/死亡/失访'},
{var:'Deadplace',name:'死亡地点',priority:'是否为空',status:'启用',group:'随访报告信息',desc:'死亡地点'},
{var:'Caus',name:'根本死因',priority:'是否为空',status:'启用',group:'随访报告信息',desc:'根本死亡原因'},
{var:'Causicd',name:'死因ICD10编码',priority:'是否为空',status:'启用',group:'随访报告信息',desc:'死因ICD编码'},
{var:'Deathda',name:'死亡日期',priority:'确诊日期晚',status:'启用',group:'随访报告信息',desc:'患者死亡日期'},
{var:'DeadDoct',name:'死亡报告医师',priority:'是否为空',status:'启用',group:'随访报告信息',desc:'死亡报告医师'},
{var:'Registr',name:'登记编号',priority:'是否为空',status:'启用',group:'随访报告信息',desc:'报告卡登记编号'},
{var:'Reco',name:'记录类型',priority:'是否为空',status:'启用',group:'随访报告信息',desc:'原始卡/补报卡/合并卡'}
];

// 合并优先级别枚举（10种）及语义说明
const dedupPriorityLevels=[
{name:'是否为空',desc:'优先保留非空值；双方都非空时选主卡（或默认第一条）',scene:'姓名、身份证号、联系电话等基础信息字段'},
{name:'确诊日期早',desc:'优先取更早的确诊日期',scene:'确诊日期、报告日期等时间字段'},
{name:'确诊日期晚',desc:'优先取更晚的确诊日期',scene:'需要最新诊疗信息的场景'},
{name:'更新随访',desc:'优先取随访更新日期更近的记录',scene:'最后接触日期、最后接触状态等随访字段'},
{name:'诊断级别',desc:'优先取诊断级别更高的记录（如"病理原发" > "临床诊断"）',scene:'诊断依据、诊断结果、分级、分期'},
{name:'医院等级',desc:'优先取报告医院等级更高的记录',scene:'报告单位相关字段'},
{name:'形态学编码',desc:'优先取形态学编码更精确/完整的记录',scene:'ICD-O-3、病理类型、ICD10编码'},
{name:'发病部位',desc:'优先取发病部位编码更具体的记录',scene:'发病部位、亚部位'},
{name:'治疗信息',desc:'优先取治疗信息更完整的记录',scene:'治疗方式、手术日期等'},
{name:'户籍详细等级',desc:'优先取地址层级更深的记录（精确到村/社区 > 仅到县/区）',scene:'户籍地址、常住地址'}
];

// 字段组合（2.3.5）：引用 2.3.6 字段，设置字段间 AND/OR 逻辑
const dedupComboData=[
{id:'1014',name:'姓名和(身份证或联系电话或住院号)',fields:['Name','Indno','Phone','Hosp'],logic:'与',innerLogic:'或',status:'启用',desc:'姓名必须匹配，且身份证/联系电话/住院号任一匹配即判定为疑似重卡',created:'2016/4/16 8:11:57',modified:'2018/3/6 11:32:33'},
{id:'1016',name:'姓名联系人和联系人关系',fields:['Name','Cperson','Cprel'],logic:'与',status:'启用',desc:'姓名、联系人、联系人关系同时匹配',created:'2016/4/16 8:11:57',modified:'2018/3/6 11:32:33'},
{id:'2010',name:'姓名和其它证件和其它证件号',fields:['Name','OtherName','OtherCid'],logic:'与',status:'禁用',desc:'姓名、其它证件、其它证件号同时匹配',created:'2016/4/16 8:11:57',modified:'2018/3/6 11:32:33'},
{id:'2011',name:'姓名联系人和联系人电话',fields:['Name','Cperson','Cphone'],logic:'与',status:'禁用',desc:'姓名、联系人、联系人电话同时匹配',created:'2016/4/16 8:11:57',modified:'2018/3/6 11:32:33'}
];

// 查重条件（2.3.5）：引用字段组合，设置组合间 AND/OR 逻辑
const dedupConditionData=[
{id:'3001',combos:['1014','1016'],logic:'或',status:'启用',desc:'用于肿瘤登记报告查重(2.3.1)，任一字段组合命中即触发',created:'2016/4/16 8:11:57',modified:'2018/3/6 11:32:33'},
{id:'3002',combos:['2011','2010'],logic:'或',status:'禁用',desc:'用于发病人口信息查重(2.3.2)，任一字段组合命中即触发',created:'2016/4/16 8:11:57',modified:'2018/3/6 11:32:33'}
];

function dedupComboName(id){const c=dedupComboData.find(x=>x.id===id);return c?c.name:id}
function dedupFieldName(v){const f=dedupFieldParamData.find(x=>x.var===v);return f?f.name:v}

function renderDedupParam(){
const st=dedupParamState;
const isCondition=st.type==='condition';
const typeLabel=isCondition?'查重条件':'字段组合';
const data=isCondition?dedupConditionData:dedupComboData;
const kw=(st.keyword||'').toLowerCase();
const filtered=kw?data.filter(r=>((r.name||'')+(r.id||'')).toLowerCase().includes(kw)):data;
const rows=filtered.map(r=>{
const name=isCondition?r.combos.map(c=>dedupComboName(c)).join(' '+r.logic+' '):r.name;
return '<tr>'+
'<td>'+r.id+'</td>'+
'<td class="txt">'+name+'</td>'+
'<td>'+(r.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td>'+
'<td>'+r.created+'</td>'+
'<td>'+r.modified+'</td>'+
'<td class="ops"><button class="btn btn-primary btn-xs" onclick="dedupParamEdit(\''+r.id+'\')">编辑</button> <button class="btn btn-danger btn-xs" onclick="dedupParamDelete(\''+r.id+'\')">删除</button></td>'+
'</tr>'
}).join('');
const archBox='<div class="entry-alert"><div class="entry-alert-title">使用说明</div><ol>'+
'<li>选择类型可切换"字段组合"与"查重条件"两套参数。</li>'+
'<li>字段组合：从合并字段参数(2.3.6)选择字段，设置字段间"与/或"逻辑。</li>'+
'<li>查重条件：引用已定义的字段组合，设置组合间"与/或"逻辑。</li>'+
'<li>设置查重条件前须先设置字段组合；禁用的参数不参与查重。</li></ol></div>';
return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>自动查重参数</div></div>'+
archBox+
'<div class="panel"><div class="panel-body">'+
'<div class="filter-toolbar">'+
'<div class="form-group" style="min-width:160px"><label>选择类型</label><select onchange="dedupParamState.type=this.value;dedupParamState.keyword=\'\';renderPage(\'quality-dup-param\')"><option value="condition"'+(isCondition?' selected':'')+'>查重条件</option><option value="combo"'+(!isCondition?' selected':'')+'>字段组合</option></select></div>'+
'<div class="form-group search-group" style="max-width:240px"><label>关键字</label><input type="text" value="'+(st.keyword||'')+'" placeholder="参数名称 / 序号" oninput="dedupParamState.keyword=this.value"></div>'+
'<div class="filter-actions" style="margin-left:auto"><button class="btn btn-primary btn-sm" onclick="renderPage(\'quality-dup-param\')">查询</button><button class="btn btn-ghost btn-sm" onclick="dedupParamState.keyword=\'\';renderPage(\'quality-dup-param\')">重置</button><button class="btn btn-primary btn-sm" style="margin-left:8px" onclick="dedupParamAdd(\'condition\')">+ 添加查重条件</button><button class="btn btn-outline btn-sm" onclick="dedupParamAdd(\'combo\')">+ 添加字段组合</button></div>'+
'</div>'+
'<div style="margin-bottom:8px;color:#667085;font-size:13px">当前：<strong style="color:var(--primary)">'+typeLabel+'</strong>，共 '+filtered.length+' 条记录'+(isCondition?'（已启用 '+data.filter(r=>r.status==='启用').length+' 条）':'（已启用 '+data.filter(r=>r.status==='启用').length+' 条）')+'</div>'+
'<div class="table-wrap"><table class="data-table" style="min-width:820px"><thead><tr><th class="num">序号</th><th class="txt">参数名称</th><th class="code">使用状态</th><th class="code">创建时间</th><th class="code">修改时间</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
'</div></div>'
}

function dedupParamAdd(formType){dedupParamState.editingId=null;dedupParamState.formType=formType;dedupParamOpenForm(false,null,formType)}
function dedupParamEdit(id){dedupParamState.editingId=id;dedupParamState.formType=dedupParamState.type;dedupParamOpenForm(true,id,dedupParamState.type)}
function dedupParamDelete(id){
const isCondition=dedupParamState.type==='condition';
const label=isCondition?'查重条件':'字段组合';
showConfirm('确认删除','确定要删除'+label+'「'+id+'」吗？删除后不可恢复。',()=>{toast('删除成功');renderPage('quality-dup-param')})
}

function dedupParamFieldChecklist(selected){
const groups=['基本信息','肿瘤报告信息','随访报告信息'];
return groups.map(g=>{
const fields=dedupFieldParamData.filter(f=>f.group===g);
const items=fields.map(f=>{
const checked=selected.includes(f.var)?'checked':'';
return '<label class="ms-check-item"><input type="checkbox" class="param-sel-check" value="'+f.var+'" '+checked+' onchange="dedupParamUpdateSelCount()"><span class="ms-item-name">'+f.name+'</span><span class="ms-item-var">'+f.var+'</span></label>'
}).join('');
return '<div class="ms-check-group"><div class="ms-check-group-title">'+g+'（'+fields.length+'个字段）</div>'+items+'</div>'
}).join('')
}
function dedupParamComboChecklist(selected){
if(dedupComboData.length===0)return '<div class="ms-check-item" style="color:#94a3b8;justify-content:center">暂无字段组合，请先切换到「字段组合」类型添加</div>';
return dedupComboData.map(c=>{
const checked=selected.includes(c.id)?'checked':'';
const tag=c.status==='启用'?'<span class="badge badge-success ms-item-tag">启用</span>':'<span class="badge badge-muted ms-item-tag">禁用</span>';
return '<label class="ms-check-item"><input type="checkbox" class="param-sel-check" value="'+c.id+'" '+checked+' onchange="dedupParamUpdateSelCount()"><span class="ms-item-name">'+c.name+'</span><span class="ms-item-var">('+c.id+')</span>'+tag+'</label>'
}).join('')
}
function dedupParamUpdateSelCount(){
const modal=document.getElementById('dedupParamModal');if(!modal)return;
const n=modal.querySelectorAll('.param-sel-check:checked').length;
const el=modal.querySelector('#paramSelCount');if(el)el.textContent='已选 '+n+' 项';
}

function dedupParamOpenForm(isEdit,id,formType){
const isCondition=formType==='condition';
const typeLabel=isCondition?'查重条件':'字段组合';
const data=isCondition?dedupConditionData:dedupComboData;
const r=isEdit?data.find(x=>x.id===id):null;
const selected=isCondition?(r?r.combos:[]):(r?r.fields:[]);
const logic=r?r.logic:'与';
const status=r?r.status:'启用';
const desc=r?r.desc:'';
const name=r?r.name:'';
let selBox;
if(isCondition){
selBox='<div class="sel-count-bar"><span>从已定义的字段组合中选择（可多选）</span><span id="paramSelCount">已选 '+selected.length+' 项</span></div><div class="ms-check-box" style="border-top-left-radius:0;border-top-right-radius:0">'+dedupParamComboChecklist(selected)+'</div>';
}else{
selBox='<div class="sel-count-bar"><span>从合并字段参数(2.3.6)中选择字段（可多选）</span><span id="paramSelCount">已选 '+selected.length+' 项</span></div><div class="ms-check-box" style="border-top-left-radius:0;border-top-right-radius:0">'+dedupParamFieldChecklist(selected)+'</div>';
}
const nameField=isCondition?'':'<div class="form-group"><label>组合名称 <span class="required">*</span></label><input type="text" id="paramName" value="'+name+'" placeholder="请输入组合名称" style="width:100%"></div>';
const formHtml=
'<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px 16px">'+
nameField+
'<div class="form-group"><label>逻辑类型 <span class="required">*</span></label><div class="radio-inline" style="padding-top:8px"><label><input type="radio" name="paramLogic" value="与" '+(logic==='与'?'checked':'')+'> 与（AND，全部匹配）</label><label><input type="radio" name="paramLogic" value="或" '+(logic==='或'?'checked':'')+'> 或（OR，任一匹配）</label></div></div>'+
'<div class="form-group"><label>使用状态</label><div class="radio-inline" style="padding-top:8px"><label><input type="radio" name="paramStatus" value="启用" '+(status==='启用'?'checked':'')+'> 启用</label><label><input type="radio" name="paramStatus" value="禁用" '+(status==='禁用'?'checked':'')+'> 禁用</label></div></div>'+
'</div>'+
'<div class="form-group" style="margin-top:14px"><label>选择内容 <span class="required">*</span></label>'+selBox+'</div>'+
'<div class="form-group" style="margin-top:14px"><label>内容说明</label><textarea id="paramDesc" rows="3" placeholder="对该'+typeLabel+'的补充描述" style="width:100%">'+desc+'</textarea></div>';
const m=document.createElement('div');
m.className='news-confirm-modal';
m.innerHTML='<div class="news-confirm-box" style="max-width:680px;width:100%;max-height:90vh;display:flex;flex-direction:column;overflow:hidden">'+
'<div style="padding:14px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center"><span style="font-size:16px;font-weight:700">'+(isEdit?'编辑':'添加')+typeLabel+'</span><span style="cursor:pointer;color:#94a3b8;font-size:20px" onclick="this.closest(\'.news-confirm-modal\').remove()">×</span></div>'+
'<div id="dedupParamModal" style="padding:20px;overflow-y:auto;flex:1">'+formHtml+'</div>'+
'<div style="padding:12px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px;background:#f8fafc"><button class="btn btn-ghost btn-sm" onclick="this.closest(\'.news-confirm-modal\').remove()">取消</button><button class="btn btn-primary btn-sm" onclick="dedupParamSave()">保存</button></div>'+
'</div>';
document.body.appendChild(m);
m.addEventListener('click',e=>{if(e.target===m)m.remove()});
}

function dedupParamSave(){
const modal=document.getElementById('dedupParamModal');if(!modal)return;
const isCondition=dedupParamState.formType==='condition';
const isEdit=dedupParamState.editingId!==null;
const typeLabel=isCondition?'查重条件':'字段组合';
const logicEl=modal.querySelector('input[name="paramLogic"]:checked');
if(!logicEl){toast('请选择逻辑类型','error');return}
const statusEl=modal.querySelector('input[name="paramStatus"]:checked');
const checks=modal.querySelectorAll('.param-sel-check:checked');
if(checks.length===0){toast(isCondition?'请至少选择一个字段组合':'请至少选择一个字段','error');return}
if(!isCondition){
const name=modal.querySelector('#paramName').value.trim();
if(!name){toast('请输入组合名称','error');return}
}
toast((isEdit?'更新':'添加')+typeLabel+'成功');
m_remove(modal);
renderPage('quality-dup-param')
}
function m_remove(el){const m=el.closest('.news-confirm-modal');if(m)m.remove()}

// ---------- 2.3.6 合并字段参数 ----------
function renderDedupField(){
const st=dedupFieldParamState;
const kw=(st.keyword||'').toLowerCase();
const data=kw?dedupFieldParamData.filter(f=>((f.name||'')+(f.var||'')+(f.priority||'')).toLowerCase().includes(kw)):dedupFieldParamData;
const groups=['基本信息','肿瘤报告信息','随访报告信息'];
const groupCount=groups.length;
const rows=data.map((f,i)=>'<tr>'+
'<td class="num">'+(i+1)+'</td>'+
'<td class="num"><span style="font-family:monospace;color:#0b65c2;font-weight:600">'+f.var+'</span></td>'+
'<td class="txt">'+f.name+'</td>'+
'<td class="code"><span class="badge badge-info">'+f.priority+'</span></td>'+
'<td class="code">'+(f.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td>'+
'<td class="ops"><button class="btn btn-primary btn-xs" onclick="dedupFieldEdit(\''+f.var+'\')">编辑</button></td>'+
'</tr>').join('');
 return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>合并字段参数</div></div>'+
'<div class="panel priority-ref"><div class="panel-header">优先级别说明（10种合并策略）</div><div class="panel-body"><div class="priority-ref-grid">'+dedupPriorityLevels.map(p=>'<div class="priority-ref-item"><div class="pr-name">'+p.name+'</div><div class="pr-desc">'+p.desc+'</div><div class="pr-desc" style="color:#94a3b8;margin-top:3px">适用：'+p.scene+'</div></div>').join('')+'</div></div></div>'+
 '<div class="panel"><div class="panel-body">'+
'<div class="filter-toolbar">'+
'<div class="form-group search-group" style="max-width:260px"><label>关键字</label><input type="text" value="'+(st.keyword||'')+'" placeholder="字段变量 / 字段名称 / 优先级别" oninput="dedupFieldParamState.keyword=this.value"></div>'+
'<div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'quality-dup-field\')">查询</button><button class="btn btn-ghost btn-sm" onclick="dedupFieldParamState.keyword=\'\';renderPage(\'quality-dup-field\')">重置</button></div>'+
'</div>'+
'<div style="margin-bottom:8px;color:#667085;font-size:13px">共 '+data.length+' 条字段参数（分 '+groupCount+' 组：基本信息 / 肿瘤报告信息 / 随访报告信息），已启用 '+dedupFieldParamData.filter(f=>f.status==='启用').length+' 条</div>'+
'<div class="table-wrap"><table class="data-table" style="min-width:760px"><thead><tr><th class="num">序号</th><th class="num">字段变量</th><th class="txt">字段名称</th><th class="code">优先级别</th><th class="code">使用状态</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
'</div></div>'
}

function dedupFieldEdit(v){
const f=dedupFieldParamData.find(x=>x.var===v);
if(!f){toast('未找到字段','error');return}
const opts=dedupPriorityLevels.map(p=>'<option value="'+p.name+'"'+(p.name===f.priority?' selected':'')+'>'+p.name+'</option>').join('');
const formHtml='<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px 16px">'+
'<div class="form-group"><label>字段变量</label><input type="text" value="'+f.var+'" readonly style="background:#f1f5f9;color:#64748b;font-family:monospace"></div>'+
'<div class="form-group"><label>字段名称</label><input type="text" value="'+f.name+'" readonly style="background:#f1f5f9;color:#64748b"></div>'+
'<div class="form-group"><label>优先级别 <span class="required">*</span></label><select id="fieldPriority">'+opts+'</select></div>'+
'<div class="form-group"><label>使用状态</label><div class="radio-inline" style="padding-top:8px"><label><input type="radio" name="fieldStatus" value="启用" '+(f.status==='启用'?'checked':'')+'> 启用</label><label><input type="radio" name="fieldStatus" value="禁用" '+(f.status==='禁用'?'checked':'')+'> 禁用</label></div></div>'+
'</div>'+
'<div class="form-group" style="margin-top:14px"><label>描述说明</label><textarea id="fieldDesc" rows="3" style="width:100%">'+(f.desc||'')+'</textarea></div>';
const m=document.createElement('div');
m.className='news-confirm-modal';
m.innerHTML='<div class="news-confirm-box" style="max-width:560px;width:100%;max-height:90vh;display:flex;flex-direction:column;overflow:hidden">'+
'<div style="padding:14px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center"><span style="font-size:16px;font-weight:700">编辑合并字段 - '+f.name+'</span><span style="cursor:pointer;color:#94a3b8;font-size:20px" onclick="this.closest(\'.news-confirm-modal\').remove()">×</span></div>'+
'<div id="dedupFieldModal" style="padding:20px;overflow-y:auto;flex:1">'+formHtml+'</div>'+
'<div style="padding:12px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:8px;background:#f8fafc"><button class="btn btn-ghost btn-sm" onclick="this.closest(\'.news-confirm-modal\').remove()">取消</button><button class="btn btn-primary btn-sm" onclick="dedupFieldSave()">保存</button></div>'+
'</div>';
document.body.appendChild(m);
m.addEventListener('click',e=>{if(e.target===m)m.remove()})
}
function dedupFieldSave(){
const modal=document.getElementById('dedupFieldModal');if(!modal)return;
const priority=modal.querySelector('#fieldPriority').value;
toast('保存成功，优先级别：'+priority);
m_remove(modal);
renderPage('quality-dup-field')
}

// 死因信息管理
function renderDeathCause(){const rows=hisRecords.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt">'+r.name+'</td><td class="txt">'+r.idNo+'</td><td class="code">'+r.sex+'</td><td class="code">'+r.birth+'</td><td class="txt">'+r.site+'</td><td class="txt">'+r.pathology+'</td><td class="txt">'+r.icd10+'</td><td class="code">'+r.diagnosisDate+'</td><td class="txt">'+r.reportUnit+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="deathCauseEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="deathCauseDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>死因信息管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>'+renderRegionCascader()+'</div><div class="form-group"><label>状态</label><select><option value="">全部</option><option>正确</option><option>错误</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="姓名 / 身份证号"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'death-cause\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="renderPage(\'death-cause\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button><button class="btn btn-import btn-sm" onclick="toast(\'批量导入中...\')")>批量导入</button><button class="btn btn-outline btn-sm" onclick="toast(\'模板下载中...\')")>下载模板</button><button class="btn btn-primary btn-sm" onclick="deathCauseAdd()">+ 添加</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:1232px"><thead><tr><th class="num">序号</th><th class="txt">姓名</th><th class="txt">身份证号</th><th class="code">性别</th><th class="code">出生日期</th><th class="txt">发病部位</th><th class="txt">病理诊断</th><th class="txt">ICD10</th><th class="code">诊断日期</th><th class="txt">报告单位</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}

// 死亡信息列表（legacy 兜底；实际渲染由 death-module.js 的 window.renderDeathInfo 覆盖）
function renderDeathInfo(){const rows=deathInfoData.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="deathInfoDetail(\'\'+r.id+\'\')")>'+r.id+'</a></td><td class="txt">'+r.name+'</td><td class="code">'+r.sex+'</td><td class="code">'+r.birth+'</td><td class="code">'+r.diagDate+'</td><td class="txt">'+r.site+'</td><td class="code">'+r.deathDate+'</td><td class="txt">'+r.cause+'</td><td class="txt">'+r.place+'</td><td class="txt">'+r.unit+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="deathInfoEdit(\'\'+r.id+\'\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="deathInfoDelete(\'\'+r.id+\'\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>死亡信息列表</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>'+renderRegionCascader()+'</div><div class="form-group"><label>死亡年份</label><select><option>2024</option><option>2023</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 姓名"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'death-info\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="renderPage(\'death-info\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:1344px"><thead><tr><th class="num">序号</th><th class="txt">登记编号</th><th class="txt">姓名</th><th class="code">性别</th><th class="code">出生日期</th><th class="code">诊断日期</th><th class="txt">原发部位</th><th class="code">死亡日期</th><th class="txt">根本死因</th><th class="txt">死亡地点</th><th class="txt">报告单位</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}

// 随访记录管理
function renderFollowupRecords(){const rows=followupData.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="followupDetail(\'\'+r.id+\'\')")>'+r.id+'</a></td><td class="txt">'+r.name+'</td><td class="code">'+r.sex+'</td><td class="code">'+r.diagDate+'</td><td class="txt">'+r.site+'</td><td class="code">'+r.lastContact+'</td><td class="code">'+(r.status==='存活'?'<span class="badge badge-success">存活</span>':r.status==='死亡'?'<span class="badge badge-danger">死亡</span>':'<span class="badge badge-warning">失访</span>')+'</td><td class="code">'+r.deathDate+'</td><td class="txt">'+r.doctor+'</td><td class="txt">'+r.unit+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="followupDetail(\'\'+r.id+\'\')")>查看</button> <button class="btn btn-ghost btn-xs" onclick="followupEdit(\'\'+r.id+\'\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="followupDelete(\'\'+r.id+\'\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>随访记录管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>行政区划</label>'+renderRegionCascader()+'</div><div class="form-group"><label>随访年份</label><select><option>2024</option><option>2023</option></select></div><div class="form-group"><label>接触状态</label><select><option value="">全部</option><option>存活</option><option>死亡</option><option>失访</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 姓名"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'followup\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="renderPage(\'followup\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:1344px"><thead><tr><th class="num">序号</th><th class="txt">登记编号</th><th class="txt">姓名</th><th class="code">性别</th><th class="code">诊断日期</th><th class="txt">原发部位</th><th class="code">最后接触日期</th><th class="code">接触状态</th><th class="code">死亡日期</th><th class="txt">随访医师</th><th class="txt">报告单位</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}

// 系统审计
let auditState={subId:'audit-card'};
function renderAuditPage(id){if(id!=='audit')auditState.subId=id;const s=auditState.subId;if(s==='audit-card')return renderAuditCardLogs();if(s==='audit-address')return renderAuditAddrLogs();if(s==='audit-followup')return renderAuditFollowupLogs();if(s==='audit-system')return renderAuditSystemLogs();return '<div class="panel"><div class="panel-body"><div class="empty-state">页面开发中</div></div></div>'}
function renderAuditCardLogs(){return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>报卡记录日志</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>区划筛选</label>'+renderRegionCascader()+'</div><div class="form-group"><label>校验状态</label><select><option value="">全部</option><option>正确</option><option>错误</option><option>待校验</option></select></div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 姓名 / 身份证号"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'audit-card\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="renderPage(\'audit-card\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:784px"><thead><tr><th class="txt">登记编号</th><th class="txt">患者姓名</th><th class="txt">行政区划</th><th class="code">报卡类型</th><th class="code">校验状态</th><th class="code">操作时间</th><th class="ops">操作</th></tr></thead><tbody><tr><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="auditCardDetail(\'JX20240001\')")>JX20240001</a></td><td class="txt">张伟</td><td class="txt">南昌市</td><td class="code">发病卡</td><td class="code"><span class="badge badge-success">正确</span></td><td class="code">2024-06-15 09:30:00</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="auditCardDetail(\'JX20240001\')")>查看</button></td></tr></tbody></table></div></div></div>'}
function renderAuditAddrLogs(){return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>空间地址日志</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>区划筛选</label>'+renderRegionCascader()+'</div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 患者姓名 / 地址关键字"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'audit-address\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="renderPage(\'audit-address\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:784px"><thead><tr><th class="txt">登记编号</th><th class="txt">患者姓名</th><th class="txt">当前户籍地址</th><th class="txt">当前常住地址</th><th class="num">变更次数</th><th class="code">最后更新时间</th><th class="ops">操作</th></tr></thead><tbody><tr><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="auditAddrDetail(\'JX20240001\')")>JX20240001</a></td><td class="txt">张伟</td><td class="txt">江西省南昌市东湖区阳明路88号</td><td class="txt">江西省南昌市东湖区永叔路66号</td><td class="num">3</td><td class="code">2024-06-15 09:30:00</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="auditAddrDetail(\'JX20240001\')")>查看</button></td></tr><tr><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="auditAddrDetail(\'JX20240004\')")>JX20240004</a></td><td class="txt">李娜</td><td class="txt">江西省南昌市西湖区站前西路100号</td><td class="txt">江西省南昌市西湖区站前西路100号</td><td class="num">1</td><td class="code">2024-06-10 14:20:00</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="auditAddrDetail(\'JX20240004\')")>查看</button></td></tr></tbody></table></div></div></div>'}
function renderAuditFollowupLogs(){return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>随访记录日志</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group region-filter" style="min-width:200px"><label>区划筛选</label>'+renderRegionCascader()+'</div><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="登记编号 / 患者姓名"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'audit-followup\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="renderPage(\'audit-followup\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:784px"><thead><tr><th class="txt">登记编号</th><th class="txt">患者姓名</th><th class="code">最后接触日期</th><th class="code">接触状态</th><th class="code">校验状态</th><th class="code">更新时间</th><th class="ops">操作</th></tr></thead><tbody><tr><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="auditFollowupDetail(\'JX20240001\')")>JX20240001</a></td><td class="txt">张伟</td><td class="code">2024-06-01</td><td class="code"><span class="badge badge-success">存活</span></td><td class="code"><span class="badge badge-success">正确</span></td><td class="code">2024-06-01 10:00:00</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="auditFollowupDetail(\'JX20240001\')")>查看</button></td></tr><tr><td class="txt"><a href="javascript:void(0)" style="color:var(--primary)" onclick="auditFollowupDetail(\'JX20240004\')")>JX20240004</a></td><td class="txt">李娜</td><td class="code">2024-06-10</td><td class="code"><span class="badge badge-danger">死亡</span></td><td class="code"><span class="badge badge-success">正确</span></td><td class="code">2024-06-10 14:00:00</td><td class="ops"><button class="btn btn-ghost btn-xs" onclick="auditFollowupDetail(\'JX20240004\')")>查看</button></td></tr></tbody></table></div></div></div>'}
function renderAuditSystemLogs(){const data=[{t:'2024-06-15 09:30:00',u:'admin',n:'超级管理员',o:'江西省肿瘤防治办公室',tp:'登录',d:'用户登录系统',ip:'192.168.1.100',r:'成功'},{t:'2024-06-15 10:15:00',u:'zhangsan',n:'张三',o:'南昌市疾控中心',tp:'新增',d:'新增报告卡 JX20240001',ip:'192.168.1.156',r:'成功'},{t:'2024-06-16 08:45:00',u:'admin',n:'超级管理员',o:'江西省肿瘤防治办公室',tp:'删除',d:'删除作废卡 JX20240009',ip:'192.168.1.100',r:'成功'},{t:'2024-06-16 15:20:00',u:'lisi',n:'李四',o:'赣州市疾控中心',tp:'登录',d:'用户登录失败（密码错误）',ip:'192.168.1.200',r:'失败'},{t:'2024-06-17 09:15:00',u:'admin',n:'超级管理员',o:'江西省肿瘤防治办公室',tp:'新增',d:'新增用户账号 wangwu',ip:'192.168.1.100',r:'成功'}];const rows=data.map(r=>'<tr><td class="code">'+r.t+'</td><td class="txt">'+r.u+'</td><td class="txt">'+r.n+'</td><td class="txt">'+r.o+'</td><td class="code"><span class="badge '+(r.tp==='登录'||r.tp==='登出'?'badge-info':r.tp==='新增'||r.tp==='导入'?'badge-primary':r.tp==='删除'?'badge-danger':r.tp==='修改'?'badge-warning':'badge-muted')+'">'+r.tp+'</span></td><td class="txt">'+r.d+'</td><td class="txt">'+r.ip+'</td><td class="code">'+(r.r==='成功'?'<span class="badge badge-success">成功</span>':'<span class="badge badge-danger">失败</span>')+'</td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>系统操作日志</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group search-group"><label>关键字</label><input type="text" placeholder="用户名 / 操作描述 / IP地址"></div><div class="form-group"><label>开始日期</label><input type="date"></div><div class="form-group"><label>结束日期</label><input type="date"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')")>重置</button><button class="btn btn-outline btn-sm" onclick="toast(\'导出Excel中...\')")>导出Excel</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:896px"><thead><tr><th class="code">操作时间</th><th class="txt">用户名</th><th class="txt">真实姓名</th><th class="txt">所属机构</th><th class="code">操作类型</th><th class="txt">操作描述</th><th class="txt">IP地址</th><th class="code">结果</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}

// 菜单栏管理
let menuPermState={mode:'list',editingId:null};
const menuPermData=[{code:'CanReg',name:'患者管理',sort:0,status:'启用',desc:'患者管理'},{code:'Follow',name:'随访管理',sort:1,status:'启用',desc:'随访管理'},{code:'Repeat',name:'查重参数配置',sort:2,status:'启用',desc:'查重参数配置'},{code:'Analysis',name:'数据中心',sort:4,status:'启用',desc:'数据中心'},{code:'Assist',name:'辅助功能',sort:5,status:'启用',desc:'辅助功能'},{code:'DivInst',name:'区划/机构/人口',sort:6,status:'启用',desc:'区划/机构/人口'},{code:'Dict',name:'字典管理',sort:7,status:'启用',desc:'字典管理'},{code:'Data',name:'系统审计',sort:8,status:'启用',desc:'系统审计'},{code:'System',name:'系统管理',sort:9,status:'启用',desc:'系统管理'}];
function renderMenuPermList(){const rows=menuPermData.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+r.code+'</td><td>'+r.name+'</td><td>'+(r.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td><td>'+r.sort+'</td><td>'+(r.desc||'-')+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="menuPermEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="menuPermDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>菜单栏管理</div><div class="toolbar-actions"><button class="btn btn-primary btn-sm" onclick="menuPermAdd()">+ 添加</button></div></div><div class="panel"><div class="panel-body"><div class="table-wrap"><table class="data-table" style="min-width:784px"><thead><tr><th class="num">序号</th><th class="txt">编码</th><th class="txt">名称</th><th class="code">状态</th><th class="num">顺序</th><th class="txt">描述</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}
function renderMenuPermForm(){const isEdit=menuPermState.editingId!==null;const r=isEdit?menuPermData[menuPermState.editingId]:{code:'',name:'',sort:0,status:'启用',desc:''};return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>'+(isEdit?'编辑菜单':'新增菜单')+'</div><div class="toolbar-actions"><button class="btn btn-primary btn-sm" onclick="menuPermSave()">保存</button> <button class="btn btn-ghost btn-sm" onclick="menuPermState.mode=\'list\';renderPage(\'system-menu\')")>取消</button></div></div><div class="panel"><div class="panel-body"><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;max-width:600px"><div class="form-group"><label>编码 *</label><input type="text" value="'+r.code+'"></div><div class="form-group"><label>名称 *</label><input type="text" value="'+r.name+'"></div><div class="form-group"><label>排列顺序 *</label><input type="number" value="'+r.sort+'"></div><div class="form-group"><label>使用状态</label><select><option value="启用"'+(r.status==='启用'?' selected':'')+'>启用</option><option value="禁用"'+(r.status==='禁用'?' selected':'')+'>禁用</option></select></div></div><div class="form-group" style="max-width:600px;margin-top:12px"><label>描述说明</label><textarea rows="3" style="width:100%">'+(r.desc||'')+'</textarea></div></div></div>'}
function menuPermAdd(){menuPermState.mode='form';menuPermState.editingId=null;renderPage('system-menu')}
function menuPermEdit(idx){menuPermState.mode='form';menuPermState.editingId=idx;renderPage('system-menu')}
function menuPermDelete(idx){showConfirm('确认删除','确定要删除「'+menuPermData[idx].name+'」吗？',()=>{menuPermData.splice(idx,1);toast('删除成功');renderPage('system-menu')})}
function menuPermSave(){menuPermState.mode='list';toast('保存成功');renderPage('system-menu')}

// 字典管理
let dictCommonState={currentType:'gender',keyword:''};
const dictCommonTypes=[{type:'gender',name:'性别'},{type:'nation',name:'民族'},{type:'occupation',name:'职业'},{type:'marriage',name:'婚姻状况'},{type:'contact_status',name:'接触状态'},{type:'death_place',name:'死亡地点'},{type:'card_type',name:'报卡类型'},{type:'icd_version',name:'ICD版本'}];
const dictCommonData={gender:[{code:'1',name:'男',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'2',name:'女',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],nation:[{code:'01',name:'汉族',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'02',name:'回族',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'03',name:'满族',sort:3,status:'启用',mergeStatus:'已撤并',mergeCode:'01',remark:'并入汉族'},{code:'04',name:'蒙古族',sort:4,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],occupation:[{code:'01',name:'农民',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'02',name:'工人',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'03',name:'干部',sort:3,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'04',name:'教师',sort:4,status:'禁用',mergeStatus:'已撤并',mergeCode:'03',remark:'并入干部'},{code:'05',name:'医务人员',sort:5,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],marriage:[{code:'10',name:'未婚',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'20',name:'已婚',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'30',name:'离异',sort:3,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'40',name:'丧偶',sort:4,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],contact_status:[{code:'1',name:'存活',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'2',name:'死亡',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'3',name:'失访',sort:3,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'9',name:'不详',sort:4,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],death_place:[{code:'1',name:'医院',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'2',name:'家中',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'3',name:'其它',sort:3,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],card_type:[{code:'I',name:'发病卡',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'D',name:'死亡卡',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}],icd_version:[{code:'ICD10',name:'ICD-10',sort:1,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''},{code:'ICDO3',name:'ICD-O-3',sort:2,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''}]};
let dictAnatomyState={keyword:''};
const dictAnatomyData=[{code:'C00',name:'唇',parent:'',level:1,group:'口腔',sort:1,category:'消化系统',status:'启用',mergeStatus:'未撤并'},{code:'C00.0',name:'上唇外面',parent:'C00',level:2,group:'口腔',sort:1,category:'',status:'启用',mergeStatus:'未撤并'},{code:'C00.1',name:'下唇外面',parent:'C00',level:2,group:'口腔',sort:2,category:'',status:'启用',mergeStatus:'未撤并'},{code:'C34',name:'支气管和肺',parent:'',level:1,group:'呼吸系统',sort:5,category:'呼吸系统',status:'启用',mergeStatus:'未撤并'},{code:'C34.1',name:'肺上叶',parent:'C34',level:2,group:'呼吸系统',sort:2,category:'',status:'启用',mergeStatus:'未撤并'},{code:'C34.9',name:'肺，未特指',parent:'C34',level:2,group:'呼吸系统',sort:5,category:'',status:'启用',mergeStatus:'未撤并'},{code:'C50',name:'乳房',parent:'',level:1,group:'生殖系统',sort:8,category:'生殖系统',status:'启用',mergeStatus:'未撤并'},{code:'C50.9',name:'乳房，未特指',parent:'C50',level:2,group:'生殖系统',sort:1,category:'',status:'启用',mergeStatus:'未撤并'},{code:'C61',name:'前列腺',parent:'',level:1,group:'生殖系统',sort:10,category:'生殖系统',status:'启用',mergeStatus:'未撤并'},{code:'C16',name:'胃',parent:'',level:1,group:'消化系统',sort:3,category:'消化系统',status:'启用',mergeStatus:'未撤并'},{code:'C16.9',name:'胃，未特指',parent:'C16',level:2,group:'消化系统',sort:1,category:'',status:'启用',mergeStatus:'已撤并'}];
let dictPathologyState={keyword:''};
const dictPathologyData=[{code:'8000',name:'肿瘤，未特指',group:'未特指',sort:1,status:'启用',mergeStatus:'未撤并'},{code:'8010',name:'鳞状细胞癌，未特指',group:'鳞状细胞癌',sort:2,status:'启用',mergeStatus:'未撤并'},{code:'8070',name:'鳞状细胞癌',group:'鳞状细胞癌',sort:3,status:'启用',mergeStatus:'未撤并'},{code:'8140',name:'腺癌',group:'腺癌',sort:4,status:'启用',mergeStatus:'未撤并'},{code:'8500',name:'浸润性导管癌',group:'导管癌',sort:5,status:'启用',mergeStatus:'未撤并'},{code:'8041',name:'小细胞癌',group:'神经内分泌',sort:7,status:'启用',mergeStatus:'未撤并'},{code:'8050',name:'乳头状鳞状细胞癌',group:'鳞状细胞癌',sort:8,status:'禁用',mergeStatus:'已撤并'}];
let dictLogicState={keyword:''};
const dictLogicData=[{id:1,anatomy:'C50.9 - 乳房，未特指',pathology:'8500 - 浸润性导管癌',status:'启用',remark:'乳房导管癌常见组合'},{id:2,anatomy:'C34.9 - 肺，未特指',pathology:'8070 - 鳞状细胞癌',status:'启用',remark:'肺鳞癌常见组合'},{id:3,anatomy:'C34.9 - 肺，未特指',pathology:'8041 - 小细胞癌',status:'启用',remark:'肺小细胞癌常见组合'},{id:4,anatomy:'C16.9 - 胃，未特指',pathology:'8140 - 腺癌',status:'启用',remark:'胃腺癌常见组合'}];
let dictConditionState={keyword:''};
const dictConditionData=[{id:1,name:'年龄与诊断日期一致性校验',expression:"YEAR(诊断日期) - YEAR(出生日期) = 年龄",desc:'校验年龄与诊断日期是否一致',status:'正确',createTime:'2026-01-15'},{id:2,name:'部位与性别匹配校验',expression:"(性别 = '1' AND 部位编码 = 'C61.9') OR (性别 = '2' AND 部位编码 = 'C53.9')",desc:'男性前列腺/女性宫颈部位与性别匹配',status:'正确',createTime:'2026-02-20'},{id:3,name:'部位与病理类型匹配校验',expression:"部位编码 IN ('C50.0','C50.1') AND 病理编码 NOT IN ('8000','8001')",desc:'乳房亚部位必须有明确病理类型',status:'错误',createTime:'2026-03-10'},{id:4,name:'报告日期不超确诊日期',expression:"报告日期 > 诊断日期",desc:'报告日期不能早于确诊日期',status:'错误',createTime:'2026-03-25'}];
function renderDictPage(id){if(id==='dict-common')return renderDictCommon();if(id==='dict-anatomy')return renderDictAnatomy();if(id==='dict-pathology')return renderDictPathology();if(id==='dict-logic')return renderDictLogic();if(id==='dict-condition')return renderDictCondition();return '<div class="panel"><div class="panel-body"><div class="empty-state">页面开发中</div></div></div>'}
function renderDictCommon(){const items=dictCommonData[dictCommonState.currentType]||[];const filtered=dictCommonState.keyword?items.filter(r=>r.code.includes(dictCommonState.keyword)||r.name.includes(dictCommonState.keyword)):items;const typeOptions=dictCommonTypes.map(t=>'<option value="'+t.type+'"'+(t.type===dictCommonState.currentType?' selected':'')+'>'+t.name+'</option>').join('');const rows=filtered.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt">'+r.code+'</td><td class="txt">'+r.name+'</td><td class="num">'+r.sort+'</td><td class="code">'+(r.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td><td class="code">'+(r.mergeStatus==='已撤并'?'<span class="badge badge-danger">已撤并</span>':'<span class="badge badge-success">未撤并</span>')+'</td><td class="txt">'+(r.mergeCode||'-')+'</td><td class="txt">'+(r.remark||'-')+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="dictCommonEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="dictCommonDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>常规字典管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group"><label>字典类型</label><select onchange="dictCommonState.currentType=this.value;dictCommonState.keyword=\'\';renderPage(\'dict-common\'")>'+typeOptions+'</select></div><div class="form-group search-group"><label>检索内容</label><input type="text" value="'+dictCommonState.keyword+'" placeholder="代码 / 名称" onchange="dictCommonState.keyword=this.value;renderPage(\'dict-common\'")></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'dict-common\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="dictCommonState.keyword=\'\';renderPage(\'dict-common\')")>重置</button><button class="btn btn-primary btn-sm" onclick="dictCommonAdd()">+ 添加</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:1008px"><thead><tr><th class="num">序号</th><th class="txt">代码</th><th class="txt">名称</th><th class="num">排序</th><th class="code">状态</th><th class="code">撤并状态</th><th class="txt">撤并编码</th><th class="txt">备注</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}
function dictCommonAdd(){dictCommonFormShow('add',null)}
function dictCommonEdit(i){dictCommonFormShow('edit',i)}
function dictCommonDelete(i){const items=dictCommonData[dictCommonState.currentType]||[];if(items[i].mergeStatus!=='已撤并'){toast('请先完成撤并操作后再删除');return}showConfirm('确认删除','确定要删除「'+items[i].name+'」吗？',()=>{items.splice(i,1);toast('删除成功');renderPage('dict-common')})}
function dictCommonFormShow(mode,idx){const items=dictCommonData[dictCommonState.currentType]||[];const r=mode==='edit'?items[idx]:{code:'',name:'',sort:0,status:'启用',mergeStatus:'未撤并',mergeCode:'',remark:''};toast(mode==='edit'?'编辑字典项':'新增字典项')}
function dictCommonFormSave(idx){const code=document.getElementById('dcCode').value.trim();const name=document.getElementById('dcName').value.trim();if(!code||!name){toast('代码和名称为必填项');return}const items=dictCommonData[dictCommonState.currentType]||[];const data={code:code,name:name,sort:parseInt(document.getElementById('dcSort').value)||0,status:document.getElementById('dcStatus').value,mergeStatus:document.getElementById('dcMergeStatus').value,mergeCode:document.getElementById('dcMergeCode').value,remark:document.getElementById('dcRemark').value};if(idx!==null&&idx!=='null'&&items[idx]){Object.assign(items[idx],data)}else{items.push(data)}document.querySelectorAll('.news-confirm-modal').forEach(m=>m.remove());toast('保存成功');renderPage('dict-common')}

function renderDictAnatomy(){const filtered=dictAnatomyState.keyword?dictAnatomyData.filter(r=>r.code.includes(dictAnatomyState.keyword)||r.name.includes(dictAnatomyState.keyword)):dictAnatomyData;const rows=filtered.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt">'+r.code+'</td><td class="txt" style="padding-left:'+(r.level===2?'24px':'0')+'">'+(r.level===2?'├ ':'')+r.name+'</td><td class="code">'+(r.level===1?'部位':'亚部位')+'</td><td class="txt">'+(r.group||'-')+'</td><td class="num">'+r.sort+'</td><td class="txt">'+(r.category||'-')+'</td><td class="code">'+(r.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td><td class="code">'+(r.mergeStatus==='已撤并'?'<span class="badge badge-danger">已撤并</span>':'<span class="badge badge-success">未撤并</span>')+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="dictAnatomyEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="dictAnatomyDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>解剖部位管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group search-group"><label>检索内容</label><input type="text" value="'+dictAnatomyState.keyword+'" placeholder="编码 / 名称" onchange="dictAnatomyState.keyword=this.value;renderPage(\'dict-anatomy\'")></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'dict-anatomy\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="dictAnatomyState.keyword=\'\';renderPage(\'dict-anatomy\')")>重置</button><button class="btn btn-primary btn-sm" onclick="dictAnatomyAdd()">+ 添加</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:1120px"><thead><tr><th class="num">序号</th><th class="txt">编码</th><th class="txt">名称</th><th class="code">层级</th><th class="txt">分组</th><th class="num">排序</th><th class="txt">类目</th><th class="code">状态</th><th class="code">撤并状态</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}
function dictAnatomyAdd(){toast('新增解剖部位')}
function dictAnatomyEdit(i){toast('编辑解剖部位：'+dictAnatomyData[i].name)}
function dictAnatomyDelete(i){const r=dictAnatomyData[i];if(r.mergeStatus!=='已撤并'){toast('请先完成撤并操作后再删除');return}showConfirm('确认删除','确定要删除「'+r.name+'」吗？',()=>{dictAnatomyData.splice(i,1);toast('删除成功');renderPage('dict-anatomy')})}

function renderDictPathology(){const filtered=dictPathologyState.keyword?dictPathologyData.filter(r=>r.code.includes(dictPathologyState.keyword)||r.name.includes(dictPathologyState.keyword)):dictPathologyData;const rows=filtered.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt">'+r.code+'</td><td class="txt">'+r.name+'</td><td class="txt">'+(r.group||'-')+'</td><td class="num">'+r.sort+'</td><td class="code">'+(r.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td><td class="code">'+(r.mergeStatus==='已撤并'?'<span class="badge badge-danger">已撤并</span>':'<span class="badge badge-success">未撤并</span>')+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="dictPathologyEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="dictPathologyDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>病理类型管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group search-group"><label>检索内容</label><input type="text" value="'+dictPathologyState.keyword+'" placeholder="编码 / 名称" onchange="dictPathologyState.keyword=this.value;renderPage(\'dict-pathology\'")></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="renderPage(\'dict-pathology\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="dictPathologyState.keyword=\'\';renderPage(\'dict-pathology\')")>重置</button><button class="btn btn-primary btn-sm" onclick="dictPathologyAdd()">+ 添加</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:896px"><thead><tr><th class="num">序号</th><th class="txt">编码</th><th class="txt">名称</th><th class="txt">分组</th><th class="num">排序</th><th class="code">状态</th><th class="code">撤并状态</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}
function dictPathologyAdd(){toast('新增病理类型')}
function dictPathologyEdit(i){toast('编辑病理类型：'+dictPathologyData[i].name)}
function dictPathologyDelete(i){const r=dictPathologyData[i];if(r.mergeStatus!=='已撤并'){toast('请先完成撤并操作后再删除');return}showConfirm('确认删除','确定要删除「'+r.name+'」吗？',()=>{dictPathologyData.splice(i,1);toast('删除成功');renderPage('dict-pathology')})}

function renderDictLogic(){const rows=dictLogicData.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+r.anatomy+'</td><td>'+r.pathology+'</td><td>'+(r.status==='启用'?'<span class="badge badge-success">启用</span>':'<span class="badge badge-muted">禁用</span>')+'</td><td>'+(r.remark||'-')+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="dictLogicEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="dictLogicDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>逻辑字典管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="部位 / 病理"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')")>重置</button><button class="btn btn-primary btn-sm" onclick="dictLogicAdd()">+ 添加</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:672px"><thead><tr><th class="num">序号</th><th class="txt">部位</th><th class="code">病理类型</th><th class="code">状态</th><th class="txt">备注</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}
function dictLogicAdd(){toast('新增逻辑字典')}
function dictLogicEdit(i){toast('编辑逻辑字典')}
function dictLogicDelete(i){showConfirm('确认删除','确定要删除该逻辑字典记录吗？',()=>{dictLogicData.splice(i,1);toast('删除成功');renderPage('dict-logic')})}

function renderDictCondition(){const rows=dictConditionData.map((r,i)=>'<tr><td class="num">'+(i+1)+'</td><td class="txt">'+r.name+'</td><td class="txt" style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+r.expression+'">'+r.expression+'</td><td class="txt">'+r.desc+'</td><td class="code">'+(r.status==='正确'?'<span class="badge badge-success">正确</span>':'<span class="badge badge-danger">错误</span>')+'</td><td class="code">'+r.createTime+'</td><td class="ops"><button class="btn btn-primary btn-xs" onclick="dictConditionEdit(\'+i+\')")>编辑</button> <button class="btn btn-danger btn-xs" onclick="dictConditionDelete(\'+i+\')")>删除</button></td></tr>').join('');return '<div class="page-toolbar"><div class="page-toolbar-title"><span class="icon">●</span>自定义条件管理</div></div><div class="panel"><div class="panel-body"><div class="filter-toolbar"><div class="form-group search-group"><label>检索内容</label><input type="text" placeholder="条件名称"></div><div class="form-group"><label>创建日期</label><input type="date"></div><div class="filter-actions"><button class="btn btn-primary btn-sm" onclick="toast(\'查询完成\')")>查询</button><button class="btn btn-ghost btn-sm" onclick="toast(\'已重置\')")>重置</button><button class="btn btn-primary btn-sm" onclick="dictConditionAdd()">+ 添加</button></div></div><div class="table-wrap"><table class="data-table" style="min-width:784px"><thead><tr><th class="num">序号</th><th class="txt">条件名称</th><th class="txt">表达式</th><th class="txt">说明</th><th class="code">校验状态</th><th class="code">创建日期</th><th class="ops">操作</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div>'}
function dictConditionAdd(){toast('新增自定义条件')}
function dictConditionEdit(i){toast('编辑自定义条件：'+dictConditionData[i].name)}
function dictConditionDelete(i){showConfirm('确认删除','确定要删除「'+dictConditionData[i].name+'」吗？',()=>{dictConditionData.splice(i,1);toast('删除成功');renderPage('dict-condition')})}

function dedupPopToggleCond(el){var dd=el.parentElement.querySelector('div[style*="position:absolute"]');if(!dd){var dd=el.nextElementSibling}if(dd){dd.style.display=dd.style.display==='none'?'block':'none';setTimeout(function(){document.addEventListener('click',function(e){if(!el.parentElement.contains(e.target)){dd.style.display='none'}},{once:true})},0)}}
function dedupPopUpdateCond(cb){var dd=cb.closest('.multi-check-dropdown');if(!dd)return;var checks=dd.querySelectorAll('input[type=checkbox]:checked');var label=dd.querySelector('.multi-check-label');if(!label)return;if(checks.length===0){label.textContent='请选择查重依据';label.style.color='#94a3b8'}else{label.textContent=Array.from(checks).map(function(c){return c.value}).join('，');label.style.color='#1e293b'}}


/* ===== 报卡查重：多原发判定提示弹窗 ===== */
window.dedupShowMultiRule = function () {
  var steps = [
    ['① 确认身份', '先核对两张卡是否为同一个人（身份证号 / 姓名 + 出生日期）；身份不能确认的，一律不自动判定。'],
    ['② 核对编码有效性', '确认 ICD-O-3 解剖学部位、形态学、行为码有效；部位与病理按登记标准的「分组」比较，而不是逐字比对亚部位。'],
    ['③ 排除非独立原发', '先排除重复报告、复发 / 转移 / 直接蔓延、诊断订正、病理补充、随访或死亡补充等情形，这些都不是新原发。'],
    ['④ 对照分组给结论', '按下面「三类结论」判断：同组同病理计一个，不同部位组或不同特指病理判多原发，信息不足则留人工复核。']
  ];
  var items = [
    ['结论一：一个原发（可合并计数）', '同一部位组 + 同一特指病理组，且双方行为码均为 /3；重复报告、复发/转移/直接蔓延、诊断订正或病理补充、随访/死亡补充；NOS 被特指细化且唯一对应；同特指病理组的淋巴造血肿瘤或卡波西肉瘤多器官按系统性规则计一个。'],
    ['结论二：多原发（分别登记）', '须已有明确临床/病理资料证明独立原发，双方均 /3，并排除复发、转移、蔓延、订正；不同部位组，或同一部位组但不同特指病理组；非黑色素瘤皮肤癌 C44 不同明确亚部位的独立病灶。黑色素瘤 C43 不适用。'],
    ['结论三：人工判断', '身份不能确认、缺病理、双方仅 NOS、部位或行为不明、诊断冲突、不能排除转移/复发、同时可能对应多个既有原发；结直肠不同亚部位同病理「酌情掌握」也归人工。']
  ];
  var notes = '前提：已确认同一个人，诊断及编码有效。合并的只是登记计数，原始报告与病灶资料均保留。边界：双侧成对器官、同器官多病灶、亚部位 .9/.8 不拆分、行为码演变、C77/C80.9/C97 不自动判多原发；诊断/报告日期或医院变化均不是新增原发依据。';
  var tips = '常见误区：把同一肿瘤的多次报告 / 复发 / 转移当成多原发；只看 ICD10 前三位就下结论；忽略行为码 /3；把 .8/.9 重叠部位拆开计数。拿不准时宁可留人工判断，也不要自动合并或拆分。';
  function ruleBlock(title, list, bg) {
    return '<div style="margin-bottom:14px">' +
      '<div style="font-weight:700;color:#1e3a5f;margin:0 0 8px;padding-left:8px;border-left:3px solid #3b82f6">' + title + '</div>' +
      list.map(function (t) {
        return '<div style="margin-bottom:8px;padding:9px 12px;border:1px solid #e2e8f0;border-radius:6px;background:' + bg + '">' +
          '<div style="font-weight:600;color:#1e3a5f;margin-bottom:3px">' + t[0] + '</div>' +
          '<div>' + t[1] + '</div></div>';
      }).join('') + '</div>';
  }
  var html = '<div style="font-size:13px;line-height:1.7;color:#334155">' +
    '<p style="margin:0 0 14px;color:#64748b">本页整理「重卡 / 多原发」的判断方法，供登记与查重人员学习参考。按步骤判断即可，最终结论以人工复核为准。</p>' +
    ruleBlock('一、判断步骤', steps, '#f8fafc') +
    ruleBlock('二、三类结论', items, '#f1f6fc') +
    '<div style="margin-bottom:14px;padding:10px 12px;border-left:3px solid #3b82f6;background:#eff6ff;color:#334155"><b>三、前提与边界</b><br>' + notes + '</div>' +
    '<div style="padding:10px 12px;border-left:3px solid #f59e0b;background:#fffbeb;color:#334155"><b>四、常见误区（学习要点）</b><br>' + tips + '</div>' +
    '</div>';
  var overlay = document.createElement('div');
  overlay.className = 'cd-overlay';
  overlay.style.zIndex = '10002';
  overlay.innerHTML = '<div class="cd-dialog" style="max-width:720px"><div class="cd-header"><span>多原发判定方法（学习参考）</span><span class="cd-close" onclick="this.closest(\'.cd-overlay\').remove()">×</span></div><div class="cd-body" style="padding:20px 24px;max-height:70vh;overflow-y:auto">' + html + '</div><div class="cd-header" style="border-top:1px solid #e2e8f0;border-bottom:none;justify-content:flex-end"><button class="btn btn-ghost btn-sm" onclick="this.closest(\'.cd-overlay\').remove()">关闭</button></div></div>';
  overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
};

/* ===== 执行随访：按患者聚合报告卡全部电话与户籍地址 ===== */
window.followupPatientContact = function (name, idNo, cardId) {
  var phones = [], addrs = [];
  function norm(v) { return (v == null ? '' : String(v)).trim(); }
  function addPhone(v) {
    v = norm(v);
    if (!v || v === '-' || v.indexOf('*') >= 0) return; /* 跳过脱敏 / 占位号码 */
    if (phones.indexOf(v) < 0) phones.push(v);
  }
  function addAddr(v) { v = norm(v); if (v && v !== '-' && addrs.indexOf(v) < 0) addrs.push(v); }
  function keysOf(c) { return [c.id, c.registr, c.reportCardId, c.cardId, c.reportCardNo, c.tid]; }
  function idNoOf(c) { return norm(c.idNo || c.indno || c.idcard || c.identityNo); }
  function nameOf(c) { return norm(c.name || c.patient); }
  function collectPhones(c) {
    [c.phone, c.cphone, c.contactPhone, c.pphone, c.mobile, c.tel, c.phone2,
      c['联系人电话'], c['联系电话'], c['手机号码']].forEach(addPhone);
  }
  function collectAddrs(c) {
    /* 只取户籍地址：主地址 + 门牌/详细地址合并成一条，不混入常住地址 */
    var main = norm(c.household || c.paddress || c['户籍地址']);
    var detail = norm(c.addressdet || c['户籍详细地址']);
    if (!main && detail) main = norm(c.address); /* dedupCardDB 用 address/addressdet 表示户籍 */
    addAddr([main, detail].filter(function (x) { return x && x !== '-'; }).join(' '));
  }
  var pools = [window.reportCardListData, window.followupData, dedupCardDB,
    window.followupTaskData, window.followupPlanData];
  var all = [];
  pools.forEach(function (arr) {
    if (Array.isArray(arr)) arr.forEach(function (c) { if (c && typeof c === 'object') all.push(c); });
  });
  /* 第一遍：按卡片编号 / 身份证号 / 姓名定位锚点记录，收集其身份证号与姓名 */
  var realIdNo = /^[0-9]{17}[0-9Xx]$/.test(norm(idNo));
  var anchorIds = {}, anchorNames = {};
  all.forEach(function (c) {
    var ks = keysOf(c), cno = idNoOf(c), hit = false;
    if (cardId && ks.indexOf(cardId) >= 0) hit = true;
    if (idNo) {
      if (!realIdNo && ks.indexOf(norm(idNo)) >= 0) hit = true;
      if (realIdNo && (cno === norm(idNo) || ks.indexOf(norm(idNo)) >= 0)) hit = true;
    }
    if (name && nameOf(c) === norm(name)) hit = true; /* 姓名兜底始终生效：同一患者多卡 id/idNo 可能不同 */
    if (hit) { if (cno) anchorIds[cno] = 1; var nm = nameOf(c); if (nm) anchorNames[nm] = 1; }
  });
  if (!Object.keys(anchorIds).length && name) anchorNames[norm(name)] = 1;
  var hasIds = Object.keys(anchorIds).length > 0;
  /* 第二遍：按「同一身份证号」聚合该患者全部报告卡（含不同手机号）；
     无身份证号的记录用姓名兜底；有身份证号但不属于锚点的疑似同名他人跳过。 */
  all.forEach(function (c) {
    var cno = idNoOf(c), nm = nameOf(c);
    var byId = !!(cno && anchorIds[cno]);
    var byName = !!(nm && anchorNames[nm] && (!cno || anchorIds[cno] || !hasIds));
    if (byId || byName) { collectPhones(c); collectAddrs(c); }
  });
  return { phones: phones, addresses: addrs };
};
window.followupContactLine = function (name, idNo, cardId) {
  if (typeof window.followupPatientContact !== 'function') return '';
  var info = window.followupPatientContact(name, idNo, cardId);
  var esc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var phoneTxt = info.phones.length ? info.phones.map(esc).join(' / ') : '未登记';
  var addrTxt = info.addresses.length ? info.addresses.map(esc).join('；') : '未登记';
  return '<div style="margin-bottom:10px;padding:8px 10px;background:#f8fafc;border:1px solid #e8eef4;border-radius:6px;font-size:13px;color:#475569;line-height:1.7">' +
    '<div>患者电话：<strong style="color:#1e293b">' + phoneTxt + '</strong>' + (info.phones.length > 1 ? ' <span style="color:#94a3b8">（共 ' + info.phones.length + ' 个号码，含联系人电话）</span>' : '') + '</div>' +
    '<div>户籍地址：<strong style="color:#1e293b">' + addrTxt + '</strong></div></div>';
};
