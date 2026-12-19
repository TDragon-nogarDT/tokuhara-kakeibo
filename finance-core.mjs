/**
 * 徳原家 家計管理アプリ — 財務計算コア（v0011互換抽出版）
 *
 * 目的:
 * - v2026.09.27.0011 のビルド済みバンドルに埋め込まれている財務計算を、
 *   UI/Firebaseから独立した純粋関数として読める形にする。
 * - 現行仕様を「改善」せず、まず互換動作を固定する。
 *
 * 注意:
 * - このファイルはまだ本番 index.html から呼ばれていない。
 * - 変更はテストで既存仕様との差分を確認してから行うこと。
 */

export function getActualAmount(row = {}) {
  const amount = Number(row.amt) || 0;
  if (row.tax === "10") return Math.round(amount * 1.1);
  if (row.tax === "8") return Math.round(amount * 1.08);
  return amount; // inc（内税）その他はそのまま
}

/**
 * 品目の分担額を計算する。
 * v0011の getSp と同じ挙動を維持する。
 */
export function splitAmount(row = {}) {
  const total = getActualAmount(row);
  const half = Math.round(total / 2);

  if (row.sp === "half") return { tocchan: half, sae: total - half };
  if (row.sp === "tocchan") return { tocchan: total, sae: 0 };
  if (row.sp === "sae") return { tocchan: 0, sae: total };

  // v0011互換: custom入力が0の場合は || により半々へフォールバックする。
  // 将来ここを変える場合は、既存データ/UIとの互換性を別途検討すること。
  return {
    tocchan: Number(row.tc) || half,
    sae: Number(row.sa) || (total - half),
  };
}

export function inferSplitMode({ tocchan, sae } = {}) {
  if (Number(sae) === 0) return "tocchan";
  if (Number(tocchan) === 0) return "sae";
  if (tocchan === sae) return "half";
  return "custom";
}

/**
 * 既存の共同費1件を編集フォーム用の品目配列へ戻す。
 * rawAmtのない旧形式は、二重課税防止のため tax="inc" に固定する。
 */
export function normalizeSharedExpenseForEdit(item) {
  if (!item) {
    return [{
      id: Date.now(),
      name: "",
      amt: "",
      cat: "other",
      sp: "half",
      tc: "",
      sa: "",
      tax: "inc",
    }];
  }

  if (Array.isArray(item.items) && item.items.length > 0) {
    return item.items.map((subItem, index) => ({
      id: index + 1,
      name: subItem.name || "",
      amt: subItem.rawAmt != null ? String(subItem.rawAmt) : String(subItem.total || ""),
      cat: subItem.category || "other",
      sp: subItem.sp || inferSplitMode(subItem),
      tc: String(subItem.tocchan || ""),
      sa: String(subItem.sae || ""),
      tax: subItem.rawAmt != null ? (subItem.tax || "inc") : "inc",
    }));
  }

  return [{
    id: 1,
    name: item.memo || "",
    amt: item.rawAmt != null ? String(item.rawAmt) : String(item.total || ""),
    cat: item.category || "other",
    sp: inferSplitMode(item),
    tc: String(item.tocchan || ""),
    sa: String(item.sae || ""),
    tax: item.rawAmt != null ? (item.tax || "inc") : "inc",
  }];
}

/**
 * 共同費フォームの入力をFirebase保存用payloadへ変換する。
 * v0011 Ede.doSave の金額ロジックを純粋関数化したもの。
 */
export function buildSharedExpensePayload({
  storeName = "",
  rows = [],
  method = "",
  date = "",
  special = false,
  isIncome = false,
  settled = false,
  existingId,
} = {}) {
  const validRows = rows.filter(
    (row) => row.amt !== "" && row.amt != null && Number(row.amt) !== 0,
  );
  if (!validRows.length) return null;

  const idPart = existingId != null ? { id: existingId } : {};

  if (isIncome) {
    const row = validRows[0];
    const total = Math.abs(getActualAmount(row));
    const { tocchan, sae } = splitAmount(row);

    return {
      name: storeName || row.name || "収入",
      category: row.cat || "gift",
      total: -total,
      rawAmt: String(Math.abs(Number(row.amt) || 0)),
      tocchan: -Math.abs(tocchan),
      sae: -Math.abs(sae),
      method,
      date,
      memo: row.name || "",
      special: false,
      tax: "inc",
      isIncome: true,
      ...idPart,
    };
  }

  if (validRows.length === 1) {
    const row = validRows[0];
    const total = getActualAmount(row);
    const { tocchan, sae } = splitAmount(row);

    return {
      name: storeName || row.name || "支出",
      category: row.cat || "other",
      total,
      rawAmt: row.amt,
      tocchan,
      sae,
      method,
      date,
      memo: row.name || "",
      special,
      tax: row.tax || "inc",
      isIncome: false,
      settled,
      ...idPart,
    };
  }

  const items = validRows.map((row) => {
    const total = getActualAmount(row);
    const { tocchan, sae } = splitAmount(row);
    return {
      name: row.name || "",
      category: row.cat || "other",
      total,
      rawAmt: row.amt,
      tocchan,
      sae,
      tax: row.tax || "inc",
      sp: row.sp,
      tocchanInput: row.tc,
      saeInput: row.sa,
    };
  });

  return {
    name: storeName || "支出",
    category: validRows[0].cat || "other",
    total: items.reduce((sum, item) => sum + item.total, 0),
    tocchan: items.reduce((sum, item) => sum + item.tocchan, 0),
    sae: items.reduce((sum, item) => sum + item.sae, 0),
    method,
    date,
    memo: "",
    special,
    tax: "inc",
    items,
    isIncome: false,
    settled,
    ...idPart,
  };
}

export function sumAmounts(entries = [], mapper = (entry) => entry) {
  return entries.reduce((sum, entry) => {
    const value = mapper(entry) || {};
    return {
      total: sum.total + (value.total || 0),
      tocchan: sum.tocchan + (value.tocchan || 0),
      sae: sum.sae + (value.sae || 0),
    };
  }, { total: 0, tocchan: 0, sae: 0 });
}

export function isPersonalPayment(expense = {}) {
  const method = expense.method;
  const tocchanPersonal = method?.includes("とっくん") && !method?.includes("家族");
  const saePersonal = method?.includes("さえさん") && !method?.includes("家族");
  return Boolean(tocchanPersonal || saePersonal);
}

export function makeSavingsPaymentPredicate(savings = []) {
  const savingsMethods = new Set(
    savings.filter((item) => item.total > 0).map((item) => `${item.name}（貯蓄口座）`),
  );
  return (expense = {}) => savingsMethods.has(expense.method);
}

// Separate payment routes once, using the existing settlement rules.
function settlementRows(variableExpenses, savings, detail=false) {
  const isSavingsPayment=makeSavingsPaymentPredicate(savings);
  const nonSavings=variableExpenses.filter(item=>!isSavingsPayment(item));
  const paidByTocchan=item=>item.method?.includes("とっくん")&&!item.method?.includes("家族");
  const paidBySae=item=>item.method?.includes("さえさん")&&!item.method?.includes("家族");
  return {
    shared:nonSavings.filter(item=>!isPersonalPayment(item)),
    tocchanClaims:nonSavings.filter(item=>!item.settled&&paidByTocchan(item)),
    saeClaims:nonSavings.filter(item=>!item.settled&&paidBySae(item)),
    ...(detail?{settledPersonal:nonSavings.filter(item=>item.settled&&isPersonalPayment(item)),
    savingsPaid:variableExpenses.filter(isSavingsPayment),
    ambiguous:nonSavings.filter(item=>paidByTocchan(item)&&paidBySae(item)),
    unknownShared:nonSavings.filter(item=>!isPersonalPayment(item)&&!/^(共同|家族)(クレカ|口座)/.test(item.method||"")),
    sharedWithSettled:nonSavings.filter(item=>!isPersonalPayment(item)&&item.settled)}:{})
  };
}

/**
 * 共同口座精算・個人間立替精算を含む月次集計。
 * v0011 の Dl(master, monthData, forceLive) と同じ計算順序を維持する。
 */
export function calculateHouseholdTotals(master, monthData, forceLive = false) {
  if (!master || !monthData) return null;

  const snapshot = forceLive ? null : monthData._masterSnapshot;
  const fixedExpenses = snapshot?.fixedExpenses || master.fixedExpenses || [];
  const subscriptions = snapshot?.subscriptions || master.subscriptions || [];
  const savings = snapshot?.savings || master.savings || [];
  const advanceTransfer = snapshot?.advanceTransfer ?? master.advanceTransfer;

  const savingsTotal = sumAmounts(savings);
  const fixed = sumAmounts(
    fixedExpenses,
    (item) => monthData.fixedOverrides?.[item.id] || item,
  );
  const subs = sumAmounts(
    subscriptions,
    (item) => monthData.fixedOverrides?.[item.id] || item,
  );

  const variableExpenses = monthData.variableExpenses || [];
  // 貯蓄口座払いと個人払いは共同口座精算から除外（従来と同じ分類）。
  const routes = settlementRows(variableExpenses, savings);
  const sharedSettlementVariable = routes.shared;

  const variable = sumAmounts(variableExpenses);
  const sharedVariable = sumAmounts(sharedSettlementVariable);
  const regularVar = sumAmounts(variableExpenses.filter((item) => !item.special));
  const specialVar = sumAmounts(variableExpenses.filter((item) => item.special));

  const expense = {
    total: fixed.total + subs.total + variable.total,
    tocchan: fixed.tocchan + subs.tocchan + variable.tocchan,
    sae: fixed.sae + subs.sae + variable.sae,
  };

  const grand = {
    total: savingsTotal.total + expense.total,
    tocchan: savingsTotal.tocchan + expense.tocchan,
    sae: savingsTotal.sae + expense.sae,
  };

  const tocchanSharedBurden = fixed.tocchan + subs.tocchan + sharedVariable.tocchan;
  const saeSharedBurden = fixed.sae + subs.sae + sharedVariable.sae;

  const tocchanRequired = savingsTotal.tocchan + tocchanSharedBurden;
  const saeRequired = savingsTotal.sae + saeSharedBurden;

  const catTotals = {};
  variableExpenses.forEach((item) => {
    const category = item.category || "other";
    catTotals[category] ||= { total: 0, tocchan: 0, sae: 0 };
    catTotals[category].total += item.total || 0;
    catTotals[category].tocchan += item.tocchan || 0;
    catTotals[category].sae += item.sae || 0;
  });

  const tocchanPaidForSae = routes.tocchanClaims.reduce((sum, item) => sum + (item.sae || 0), 0);
  const saePaidForTocchan = routes.saeClaims.reduce((sum, item) => sum + (item.tocchan || 0), 0);

  const interPerson = tocchanPaidForSae - saePaidForTocchan;

  return {
    savings: savingsTotal,
    fixed,
    subs,
    variable,
    regularVar,
    specialVar,
    expense,
    grand,
    advance: advanceTransfer,
    tocchanBalance: tocchanRequired - advanceTransfer,
    saeBalance: saeRequired - advanceTransfer,
    interPerson,
    tocchanPaidForSae,
    saePaidForTocchan,
    catTotals,
  };
}

/**
 * 個人費の毎月費用選択。
 * 今月は最新master、過去・未来は保存済みsnapshotを優先する。
 */
export function selectPersonalRecurring({
  month,
  currentMonth,
  person,
  personalData = {},
  master = {},
} = {}) {
  const live = master?.personalRecurring?.[person];
  return (month === currentMonth ? live : (personalData._recurringSnapshot || live)) || [];
}

/**
 * 個人費画面の主要な収支計算を純粋関数化。
 * v0011 Mde の O/H/L/Y/ce/spTotal/regularExp に対応する。
 */
export function calculatePersonalSummary({
  month,
  currentMonth,
  person,
  personalData = {},
  master = {},
  sharedAmount = 230000,
} = {}) {
  const income = Number(personalData.income) || 0;
  const bonus = Number(personalData.bonus) || 0;
  const totalIncome = income + bonus;
  const expenses = personalData.expenses || [];
  const recurring = selectPersonalRecurring({
    month,
    currentMonth,
    person,
    personalData,
    master,
  });

  const recurringTotal = recurring.reduce((sum, item) => sum + Number(item.total || 0), 0);
  const variableTotal = expenses.reduce((sum, item) => sum + Number(item.total || 0), 0);
  const totalExpenses = variableTotal + recurringTotal;
  const netCash = totalIncome - (Number(sharedAmount) || 0) - totalExpenses;
  const specialTotal = expenses
    .filter((item) => item.special)
    .reduce((sum, item) => sum + Number(item.total || 0), 0);
  const regularExpenses = totalExpenses - specialTotal;

  return {
    income,
    bonus,
    totalIncome,
    recurring,
    recurringTotal,
    variableTotal,
    totalExpenses,
    sharedAmount: Number(sharedAmount) || 0,
    netCash,
    specialTotal,
    regularExpenses,
  };
}

// Read-only reporting helpers. No change to settlement, ledger or persisted values.
const reportMonthKey = m => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const reportRows = data => Array.isArray(data?.variableExpenses) && data.variableExpenses.every(r=>r && typeof r.total==='number' && Number.isFinite(r.total)) ? data.variableExpenses : null;
const reportSum = rows => rows.reduce((n,r)=>n+r.total,0);
const reportOrdinary = rows => reportSum(rows.filter(r=>!r.special&&!r.isIncome));
function reportPreviousMonth(month) {
  const [y,m]=month.split('-').map(Number);
  return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,'0')}`;
}
function reportDays(month) {
  const [y,m]=month.split('-').map(Number);
  return new Date(Date.UTC(y,m,0)).getUTCDate();
}
function reportDate(date,month) {
  return typeof date==='string' && date.startsWith(month+'-') && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number(date.slice(8))>=1 && Number(date.slice(8))<=reportDays(month);
}
/** Compare completed months, or like-for-like elapsed days for the current month.
 * Forecast is a simple linear estimate of ordinary variable spending, not advice.
 * Missing records are not zeros; income and flagged special expenses are excluded.
 */
export function buildSharedSpendingInsight({month,today,data,previousData}) {
  if(!reportMonthKey(month)||typeof today!=='string'||!reportMonthKey(today.slice(0,7))||!reportDate(today,today.slice(0,7)))return null;
  const currentMonth=today.slice(0,7),rows=reportRows(data);
  if(!rows||month>currentMonth)return null;
  const ordinary=reportOrdinary(rows),previousMonth=reportPreviousMonth(month),prior=reportRows(previousData);
  const current=month===currentMonth,day=Number(today.slice(8)),days=reportDays(month);
  const comparableDay=current?Math.min(day,reportDays(previousMonth)):null;
  const validCurrent=rows.every(r=>reportDate(r.date,month)),validPrior=prior?.every(r=>reportDate(r.date,previousMonth));
  const elapsedRows=current&&validCurrent?rows.filter(r=>Number(r.date.slice(8))<=day):null;
  const actualToDate=elapsedRows?reportOrdinary(elapsedRows):null;
  const canCompare=prior!==null&&validCurrent&&validPrior;
  const comparedCurrent=current&&canCompare?reportOrdinary(rows.filter(r=>Number(r.date.slice(8))<=comparableDay)):ordinary;
  const comparedPrevious=canCompare?reportOrdinary(current?prior.filter(r=>Number(r.date.slice(8))<=comparableDay):prior):null;
  return {ordinary,current,day,days,actualToDate,forecast:current&&validCurrent&&actualToDate>=0&&elapsedRows.some(r=>!r.special&&!r.isIncome)?Math.round(actualToDate/day*days):null,
    comparison:comparedPrevious===null?null:{previousMonth,throughDay:comparableDay,current:comparedCurrent,previous:comparedPrevious,difference:comparedCurrent-comparedPrevious}};
}
/** Annual recorded variable expenses and savings settings. Historic savings are
 * only known when a monthly snapshot exists; live settings are not historical facts.
 */
export function buildSharedYearReport({year,currentMonth,records,master}) {
  const result={months:[],missing:[],variableSum:0,specialSum:0,regularSum:0,savingsSum:0,savingsKnown:0,catTotals:Object.create(null)};
  if(!/^\d{4}$/.test(year)||!reportMonthKey(currentMonth))return result;
  for(let i=1;i<=12;i++){
    const month=year+'-'+String(i).padStart(2,'0');
    if(month>currentMonth)break;
    const data=records?.[month],rows=reportRows(data);
    if(!rows){result.missing.push(month);continue;}
    const variable=reportSum(rows),special=reportSum(rows.filter(r=>r.special));
    const savingRows=month===currentMonth?master?.savings:data?._masterSnapshot?.savings;
    const settingsKnown=Array.isArray(savingRows)&&savingRows.every(r=>r&&typeof r.total==='number'&&Number.isFinite(r.total));
    const savings=settingsKnown?calculateHouseholdTotals(master||{},data,month===currentMonth)?.savings.total:null;
    result.months.push({month,variable,special,regular:variable-special,savings});
    result.variableSum+=variable;result.specialSum+=special;result.regularSum+=variable-special;
    if(savings!==null&&Number.isFinite(savings)){result.savingsSum+=savings;result.savingsKnown++;}
    for(const row of rows){const cat=typeof row.category==='string'&&row.category?row.category:'other';result.catTotals[cat]=(result.catTotals[cat]||0)+row.total;}
  }
  return result;
}

// Read-only settlement explanation. Derive from the same routes and existing totals,
// then verify the displayed equations rather than independently rounding amounts.
export function buildSettlementBasis(master, monthData, totals, forceLive=false) {
  if(!master||!monthData||!totals||!Array.isArray(monthData.variableExpenses))return null;
  const snapshot=forceLive?null:monthData._masterSnapshot;
  const savings=snapshot?.savings||master.savings||[];
  const rows=monthData.variableExpenses;
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const hasShares=r=>r&&finite(r.tocchan)&&finite(r.sae);
  if(!Array.isArray(savings)||!savings.every(r=>r&&typeof r==="object")||!rows.every(r=>hasShares(r)&&(r.method==null||typeof r.method==='string'))||
     ![totals.fixed,totals.subs,totals.savings,totals.grand].every(hasShares)||
     ![totals.advance,totals.tocchanBalance,totals.saeBalance,totals.tocchanPaidForSae,totals.saePaidForTocchan,totals.interPerson].every(finite))return {valid:false};
  const routes=settlementRows(rows,savings,true);
  const shared=sumAmounts(routes.shared);
  const close=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<1e-7;
  const people=['tocchan','sae'].map(person=>{
    const fixed=totals.fixed[person],subs=totals.subs[person],variable=shared[person],saving=totals.savings[person];
    const required=saving+(fixed+subs+variable),balance=required-totals.advance;
    return {person,fixed,subs,variable,saving,required,advance:totals.advance,balance,totalBurden:totals.grand[person]};
  });
  const claim=(r,side)=>({id:r.id??null,date:typeof r.date==='string'?r.date:'',name:typeof r.name==='string'&&r.name?r.name:'名称なし',amount:r[side]});
  const tocchanClaims=routes.tocchanClaims.map(r=>claim(r,'sae'));
  const saeClaims=routes.saeClaims.map(r=>claim(r,'tocchan'));
  const paidT=tocchanClaims.reduce((n,r)=>n+r.amount,0),paidS=saeClaims.reduce((n,r)=>n+r.amount,0);
  const valid=people.every(p=>close(p.balance,totals[p.person+'Balance']))&&close(paidT,totals.tocchanPaidForSae)&&
    close(paidS,totals.saePaidForTocchan)&&close(paidT-paidS,totals.interPerson);
  if(!valid)return {valid:false};
  return {valid:true,people,source:forceLive?'live':snapshot?'snapshot':'fallback',
    snapshotIncomplete:!!snapshot&&(!Array.isArray(snapshot.fixedExpenses)||!Array.isArray(snapshot.subscriptions)||!Array.isArray(snapshot.savings)||snapshot.advanceTransfer==null),
    sharedCount:routes.shared.length,savingsPaidCount:routes.savingsPaid.length,settledPersonalCount:routes.settledPersonal.length,
    ambiguousCount:routes.ambiguous.length,unknownSharedCount:routes.unknownShared.length,sharedWithSettledCount:routes.sharedWithSettled.length,
    paidT,paidS,interPerson:totals.interPerson,tocchanClaims,saeClaims};
}

// Shared recurring cost report: setting amounts (and month-specific overrides),
// never bank transactions. Historic settings must come from the recorded month.
export function buildFixedCostReport({master,records,month,currentMonth,selectedMonthKnown=false}) {
  if(!selectedMonthKnown||!reportMonthKey(month)||!reportMonthKey(currentMonth)||month>currentMonth)return null;
  const read=m=>{
    const data=records?.[m],live=m===currentMonth;
    if(live&&!selectedMonthKnown)return null;
    const settings=live?master:data?._masterSnapshot;
    if(!Array.isArray(settings?.fixedExpenses)||!Array.isArray(settings?.subscriptions))return null;
    const rows=[],ids=new Set();
    for(const [key,group] of [['fixedExpenses','fixed'],['subscriptions','subscription']]){
      for(const row of settings[key]){
        if(!row||!['string','number'].includes(typeof row.id)||!String(row.id).trim()||
          (typeof row.id==='number'&&!Number.isFinite(row.id)))return null;
        const id=String(row.id);
        if(ids.has(id))return null;
        ids.add(id);
        const effective=data?.fixedOverrides?.[id]||row;
        if(!effective||typeof effective.total!=='number'||!Number.isFinite(effective.total))return null;
        rows.push({id,group,name:typeof row.name==='string'&&row.name?row.name:'名称なし',total:effective.total});
      }
    }
    const fixed=reportSum(rows.filter(r=>r.group==='fixed')),subscriptions=reportSum(rows.filter(r=>r.group==='subscription'));
    const total=fixed+subscriptions;
    if(![fixed,subscriptions,total,total*12].every(Number.isFinite))return null;
    return {month:m,source:live?(data?'live':'live_unsaved'):'snapshot',fixed,subscriptions,total,annualized:total*12,rows};
  };
  const current=read(month);
  if(!current)return null;
  const previous=read(reportPreviousMonth(month));
  let changes=null;
  if(previous){
    const prior=new Map(previous.rows.map(r=>[r.id,r])),now=new Map(current.rows.map(r=>[r.id,r]));
    changes=[...new Set([...now.keys(),...prior.keys()])].flatMap(id=>{
      const a=now.get(id),b=prior.get(id);
      const delta=(a?.total??0)-(b?.total??0);
      return !a||!b||delta!==0||a.name!==b.name||a.group!==b.group?
        [{id,name:(a||b).name,group:(a||b).group,status:!b?'added':!a?'removed':'changed',current:a?.total??null,previous:b?.total??null,delta}]:[];
    }).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  }
  return {current,previous,delta:previous?current.total-previous.total:null,changes};
}
