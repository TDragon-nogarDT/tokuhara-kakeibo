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

// Category-only projection. Never modify a receipt or the settlement ledger.
const categoryIds=new Set(["food","dining","daily","transport","clothing","entertainment","travel","health","education","gift","furniture","other","invest","insurance","business","unclassified","beauty","housing","utilities","communication","tax"]);
export const expenseCategoryId=id=>categoryIds.has(id)?id:"unclassified";
export function expenseCategoryParts(row,{shared=true}={}){
  if(!row||typeof row.total!=="number"||!Number.isFinite(row.total))return [];
  const finite=n=>typeof n==="number"&&Number.isFinite(n);
  const same=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<1e-7;
  const shareKeys=shared?["tocchan","sae"].filter(k=>row[k]!=null):[];
  const keys=["total",...shareKeys];
  const part=(source,category)=>({category,total:source.total,tocchan:shared&&finite(source.tocchan)?source.tocchan:0,sae:shared&&finite(source.sae)?source.sae:0,...(category!=="unclassified"&&typeof source.subcategory==="string"&&source.subcategory?{subcategory:source.subcategory}:{})});
  const hasItems=Array.isArray(row.items)&&row.items.length>0;
  if(!hasItems||row.isIncome)return [part(row,expenseCategoryId(row.category))];
  const valid=row.items.every(item=>item&&keys.every(k=>finite(item[k])))&&keys.every(k=>same(row.items.reduce((n,item)=>n+item[k],0),row[k]));
  // Do not guess which category owns a difference or missing historical amounts.
  // Keep the full recorded receipt amount (and shares) in unclassified instead.
  if(!valid)return [part(row,"unclassified")];
  return row.items.map(item=>part(item,expenseCategoryId(item.category)));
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

  const catTotals = Object.create(null);
  for (const item of variableExpenses) for (const part of expenseCategoryParts(item)) {
    const category = part.category;
    catTotals[category] ||= { total: 0, tocchan: 0, sae: 0 };
    catTotals[category].total += part.total;
    catTotals[category].tocchan += part.tocchan;
    catTotals[category].sae += part.sae;
  }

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

// Read-only monthly budget comparison. Keep legacy food/dining budget IDs
// distinct even when category reports group them under food.
export function buildSharedBudgetReport({month,currentMonth,data,master,loaded=true}){
  if(!reportMonthKey(month)||!reportMonthKey(currentMonth))return {status:"unavailable"};
  if(month>currentMonth)return {status:"future"};
  if(!loaded)return {status:"loading"};
  const source=reportRows(data);
  if(!source)return {status:"unavailable"};
  const rows=source.filter(r=>!r.isIncome),ordinary=rows.filter(r=>!r.special);
  const actuals=new Map();
  for(const row of ordinary)for(const part of expenseCategoryParts(row)){
    actuals.set(part.category,(actuals.get(part.category)||0)+part.total);
  }
  const budget=month===currentMonth?master?.budgets:data?._masterSnapshot?.budgets;
  const known=budget!=null&&typeof budget==="object"&&!Array.isArray(budget)
    &&Object.entries(budget).every(([k,v])=>categoryIds.has(k)&&k!=="unclassified"&&Number.isSafeInteger(v)&&v>=0);
  const status=known?"ready":budget==null?"missing-budget":"invalid-budget";
  const ids=new Set([...actuals.keys(),...(known?Object.keys(budget).filter(k=>budget[k]>0):[])]);
  const categories=[...ids].map(category=>{
    const actual=actuals.get(category)||0;
    const limit=known&&Object.hasOwn(budget,category)&&budget[category]>0?budget[category]:null;
    return {category,actual,budget:limit,remaining:limit===null?null:limit-actual,rate:limit===null?null:actual/limit};
  }).sort((a,b)=>Math.max(0,-(b.remaining??0))-Math.max(0,-(a.remaining??0))||b.actual-a.actual||a.category.localeCompare(b.category));
  const limited=categories.filter(r=>r.budget!==null),totalBudget=known?limited.reduce((n,r)=>n+r.budget,0):null,
    budgetedActual=known?limited.reduce((n,r)=>n+r.actual,0):null;
  return {status,current:month===currentMonth,ordinary:reportSum(ordinary),special:reportSum(rows.filter(r=>r.special)),
    totalBudget,budgetedActual,remaining:totalBudget>0?totalBudget-budgetedActual:null,
    unbudgetedActual:known?categories.filter(r=>r.budget===null).reduce((n,r)=>n+r.actual,0):null,
    exceeded:limited.filter(r=>r.remaining<0).length,categories};
}

/** Reviewed comparison window: exactly the three preceding calendar months. */
export function previousReportMonths(month,count=3){
  if(!reportMonthKey(month)||Number(month.slice(0,4))<2||!Number.isInteger(count)||count<1||count>12)return [];
  const months=[];for(let i=0;i<count;i++){month=reportPreviousMonth(month);months.unshift(month);}return months;
}

/** Shared expense review. A candidate is a recorded increase, not a savings
 * commitment. Current month uses the same elapsed day for all four months.
 * For cross-version classification, legacy dining is grouped with food. */
export function buildSharedExpenseReview({month,today,records={},master,selectedMonthKnown=false}){
  const out={fixed:null,variable:null,status:'unavailable',missing:[]};
  const currentMonth=typeof today==='string'?today.slice(0,7):'';
  if(!selectedMonthKnown||!reportMonthKey(month)||!reportMonthKey(currentMonth)||!reportDate(today,currentMonth)||month>currentMonth)return out;
  const fixed=buildFixedCostReport({master,records,month,currentMonth,selectedMonthKnown});
  if(fixed?.previous)out.fixed={previousMonth:fixed.previous.month,totalDelta:fixed.delta,
    increases:fixed.changes.filter(r=>r.delta>0).map(r=>({...r,annualizedIncrease:r.delta*12})),
    decreases:fixed.changes.filter(r=>r.delta<0)};
  const baseline=previousReportMonths(month),months=[...baseline,month];
  if(baseline.length!==3)return out;
  const rows=months.map(m=>reportRows(records[m]));
  out.missing=months.filter((m,i)=>!rows[i]||!rows[i].every(r=>reportDate(r.date,m)));
  if(out.missing.length){out.status='missing';return out;}
  const throughDay=month===currentMonth?Math.min(Number(today.slice(8)),...months.map(reportDays)):null;
  const grouped=rows.map(monthRows=>{
    const map=new Map();
    for(const row of monthRows){if(row.special||row.isIncome||throughDay!==null&&Number(row.date.slice(8))>throughDay)continue;
      for(const part of expenseCategoryParts(row)){const id=part.category==='dining'?'food':part.category;map.set(id,(map.get(id)||0)+part.total);}}
    return map;
  });
  const ids=new Set(grouped.flatMap(map=>[...map.keys()]));
  const categories=[...ids].map(category=>{const baselineTotal=grouped.slice(0,3).reduce((n,map)=>n+(map.get(category)||0),0),actual=grouped[3].get(category)||0,average=baselineTotal/3;
    return {category,actual,baselineTotal,average,delta:actual-average};}).sort((a,b)=>b.delta-a.delta||a.category.localeCompare(b.category));
  if(!categories.every(r=>[r.actual,r.baselineTotal,r.average,r.delta].every(Number.isFinite)))return out;
  const actual=categories.reduce((n,r)=>n+r.actual,0),average=categories.reduce((n,r)=>n+r.average,0);
  out.variable={baseline,throughDay,actual,average,delta:actual-average,categories};out.status='ready';return out;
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
    for(const row of rows)for(const part of expenseCategoryParts(row)){const cat=part.category;result.catTotals[cat]=(result.catTotals[cat]||0)+part.total;}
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

// Cash-flow scenarios: explicit assumptions only. No ledger, bank, tax, market
// data, persistence, credit decision, investment return, or home valuation.
function planMonthIndex(month){
  if(!reportMonthKey(month))throw Error('年月を指定してください');
  const [y,m]=month.split('-').map(Number);return y*12+m-1;
}
function planMonthAt(i){return String(Math.floor(i/12)).padStart(4,'0')+'-'+String(i%12+1).padStart(2,'0')}
function planAmount(value,label,max=1e9){
  if(typeof value==='string'&&!/^\d+$/.test(value.trim()))throw Error(label+'を入力してください（0円も明示入力）');
  if(typeof value!=='number'&&typeof value!=='string')throw Error(label+'を入力してください');
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<0||n>max)throw Error(label+'の範囲を確認してください');
  return n;
}
function planRate(value){
  if(typeof value==='string'&&!/^\d+(?:\.\d{1,4})?$/.test(value.trim()))throw Error('年利を入力してください（0%も明示入力）');
  if(typeof value!=='number'&&typeof value!=='string')throw Error('年利を入力してください');
  const n=Number(value);
  if(!Number.isFinite(n)||n<0||n>20)throw Error('年利は0～20%の範囲で入力してください');
  return n;
}
/** Fixed-rate level-payment schedule, no bonus payments. Fractional yen retained
 * internally; rounded display only. Final period repays the exact balance. */
export function buildFixedMortgage(principal,annualRate,termMonths){
  if(!Number.isSafeInteger(principal)||principal<0||principal>1e9||
    !Number.isFinite(annualRate)||annualRate<0||annualRate>21||
    !Number.isInteger(termMonths)||termMonths<1||termMonths>600)throw Error('ローン条件が不正です');
  const rate=annualRate/1200,monthly=principal===0?0:rate===0?principal/termMonths:principal*rate/(-Math.expm1(-termMonths*Math.log1p(rate)));
  let balance=principal;
  const rows=[];
  for(let i=0;i<termMonths;i++){
    const interest=balance*rate;
    const paidPrincipal=i===termMonths-1?balance:Math.min(balance,Math.max(0,monthly-interest));
    balance=Math.max(0,balance-paidPrincipal);
    rows.push({payment:paidPrincipal+interest,principal:paidPrincipal,interest,balance});
  }
  return {monthly,rows,totalInterest:rows.reduce((n,r)=>n+r.interest,0)};
}
export function buildLifePlan(input){
  const start=planMonthIndex(input.startMonth);
  const years=planAmount(input.years,'試算年数',50);
  if(years<1)throw Error('試算年数は1～50年です');
  const count=years*12,limit=start+count;
  if(limit>=10000*12)throw Error('試算終了年月が範囲外です');
  const purchase=planMonthIndex(input.purchaseMonth);
  if(purchase<start||purchase>=limit)throw Error('購入月は試算期間内にしてください');
  const cash=planAmount(input.cash,'現在の利用可能現金');
  const income=planAmount(input.income,'月の世帯手取り収入');
  const ownerIncome=input.ownerIncomeEnabled?planAmount(input.ownerIncome,'購入後の月の世帯手取り収入'):income;
  const living=planAmount(input.living,'住宅費以外の月間支出');
  const rent=planAmount(input.rent,'賃貸の月額住居費');
  const price=planAmount(input.price,'物件価格');
  if(price===0)throw Error('物件価格を入力してください');
  const down=planAmount(input.down,'頭金');
  if(down>price)throw Error('頭金は物件価格以下にしてください');
  const fees=planAmount(input.fees,'購入時の諸費用');
  const ownerCosts=planAmount(input.ownerCosts,'購入後の月間維持費');
  const principal=price-down;
  const rate=principal===0?0:planRate(input.rate);
  const loanYears=principal===0?1:planAmount(input.loanYears,'借入年数',50);
  if(loanYears<1)throw Error('借入年数は1～50年です');
  const loan=buildFixedMortgage(principal,rate,loanYears*12);
  const stress=principal?buildFixedMortgage(principal,rate+1,loanYears*12):null;
  // Independent timing for recurring expenses and temporary income reductions.
  const timed=(p,label)=>{
    if(!p?.enabled)return null;
    const amount=planAmount(p.amount,label),from=planMonthIndex(p.startMonth),months=planAmount(p.months,label+'の期間',600);
    if(months<1||from<start||from>=limit)throw Error(label+'の開始月・期間を確認してください');
    return {amount,from,to:from+months};
  };
  const extra=timed(input.extra,'生活費増加額'),reduction=timed(input.reduction,'手取り収入減少額');
  if(reduction&&reduction.amount>Math.min(income,ownerIncome))throw Error('手取り収入減少額は月の手取り以下にしてください');
  const events=new Map(),ids=new Set();
  if(!Array.isArray(input.events)||input.events.length>100)throw Error('一時支出は100件以内にしてください');
  for(const event of input.events){
    if(typeof event?.id!=='string'||!event.id||ids.has(event.id))throw Error('一時支出が重複しています');
    ids.add(event.id);
    const date=event.date,month=typeof date==='string'?date.slice(0,7):'';
    if(!reportMonthKey(month)||!reportDate(date,month))throw Error('一時支出の日付が不正です');
    const at=planMonthIndex(month);
    if(at<start||at>=limit)throw Error('試算期間外の一時支出を選択しています');
    const value=planAmount(event.amount,'一時支出額');
    events.set(at,(events.get(at)||0)+value);
  }
  const simulate=(buy,schedule)=>{
    let balance=cash,minCash=cash,firstDeficit=null,housing=0,interest=0,paidPrincipal=0,remainingDebt=0,eventTotal=0;
    let purchaseCashBefore=null,purchaseCashAfter=null;
    const annual=[];
    const observe=(v,at)=>{minCash=Math.min(minCash,v);if(v<-.000001&&firstDeficit===null)firstDeficit=planMonthAt(at)};
    for(let i=0;i<count;i++){
      const at=start+i,owned=buy&&at>=purchase,loanRow=owned?schedule.rows[at-purchase]:null;
      if(buy&&at===purchase){
        purchaseCashBefore=balance;balance-=down+fees;housing+=down+fees;
        purchaseCashAfter=balance;remainingDebt=principal;observe(balance,at);
      }
      const additional=extra&&at>=extra.from&&at<extra.to?extra.amount:0;
      const lost=reduction&&at>=reduction.from&&at<reduction.to?reduction.amount:0;
      const eventCost=events.get(at)||0;
      const housingMonth=owned?ownerCosts+(loanRow?.payment||0):rent;
      housing+=housingMonth;interest+=loanRow?.interest||0;paidPrincipal+=loanRow?.principal||0;
      if(loanRow)remainingDebt=loanRow.balance;
      eventTotal+=eventCost;
      balance+=(owned?ownerIncome:income)-lost-living-additional-eventCost-housingMonth;
      observe(balance,at);
      if((i+1)%12===0)annual.push({month:planMonthAt(at),cash:balance,debt:remainingDebt,housing});
    }
    return {endCash:balance,minCash,firstDeficit,housing,interest,paidPrincipal,remainingDebt,purchaseCashBefore,purchaseCashAfter,eventTotal,annual};
  };
  return {months:count,startMonth:input.startMonth,endMonth:planMonthAt(limit-1),purchaseMonth:input.purchaseMonth,principal,
    monthlyPayment:loan.monthly,monthlyOwnerHousing:loan.monthly+ownerCosts,fullLoanInterest:loan.totalInterest,
    stressMonthlyPayment:stress?.monthly??null,stressRate:stress?rate+1:null,
    rent:simulate(false,loan),buy:simulate(true,loan),stress:stress?simulate(true,stress):null};
}

// Income reconciliation: paired gross/net values only. Legacy zero is both a
// default and a possible actual amount, so never assume zero is a confirmed payment.
export function describeIncomePair(grossValue,netValue){
  const value=v=>{
    if(v===null||v===undefined||v==='')return null;
    if(typeof v!=='number'&&(typeof v!=='string'||!/^\d+$/.test(v.trim())))return NaN;
    const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=1e9?n:NaN;
  };
  const gross=value(grossValue),net=value(netValue);
  const status=Number.isNaN(gross)||Number.isNaN(net)?'inconsistent':
    !(gross>0)&&!(net>0)?'zero_or_unknown':
    !(gross>0)?'gross_missing':!(net>0)?'net_missing':
    net>gross?'inconsistent':'paired';
  return {status,gross:Number.isFinite(gross)?gross:null,net:Number.isFinite(net)?net:null,
    difference:status==='paired'?gross-net:null};
}
function summarizeIncomePairs(rows){
  const paired=rows.filter(r=>r.status==='paired');
  const gross=paired.reduce((n,r)=>n+r.gross,0),net=paired.reduce((n,r)=>n+r.net,0);
  const counts={paired:0,gross_missing:0,net_missing:0,inconsistent:0,zero_or_unknown:0,missing_record:0,future:0};
  for(const row of rows)counts[row.status]++;
  return {counts,eligible:rows.length-counts.future,gross:paired.length?gross:null,net:paired.length?net:null,
    difference:paired.length?gross-net:null,rate:paired.length?(gross-net)/gross*100:null};
}
/** Input array: [person0, person1] for January through following January.
 * Salaries belong to the previous payment month; bonuses to the same month.
 * Future payment months are excluded from the new comparison, not from legacy
 * totals. No inferred tax rates, taxable income, or withholding obligations. */
export function buildIncomeDeductionReport({year,currentMonth,records}){
  if(!Number.isInteger(year)||year<1900||year>9998||!reportMonthKey(currentMonth)||!Array.isArray(records)||records.length!==26)throw Error('給与・賞与の集計条件が不正です');
  const people=['tocchan','sae'].map((person,p)=>{
    const rows=[];
    for(let m=1;m<=12;m++){
      const payMonth=String(year)+'-'+String(m).padStart(2,'0');
      for(const [kind,i,g,n] of [['salary',m,'grossIncome','income'],['bonus',m-1,'grossBonus','bonus']]){
        const record=records[i*2+p];
        const sourceMonth=kind==='salary'?(m===12?String(year+1)+'-01':String(year)+'-'+String(m+1).padStart(2,'0')):payMonth;
        const pair=payMonth>currentMonth?{status:'future',gross:null,net:null,difference:null}:record==null?{status:'missing_record',gross:null,net:null,difference:null}:describeIncomePair(record[g],record[n]);
        rows.push({kind,payMonth,sourceMonth,...pair});
      }
    }
    return {person,rows,salary:summarizeIncomePairs(rows.filter(r=>r.kind==='salary')),bonus:summarizeIncomePairs(rows.filter(r=>r.kind==='bonus')),total:summarizeIncomePairs(rows)};
  });
  return {year,currentMonth,people,household:summarizeIncomePairs(people.flatMap(p=>p.rows))};
}
/** Compare user-entered actual payroll-line amounts for exactly the paired
 * payment records. The residual is a reconciliation difference, not tax. */
export function reconcileIncomeDeductions(summary,input){
  if(!summary||summary.difference===null||!Number.isSafeInteger(summary.difference)||summary.difference<0||!summary.counts?.paired)throw Error('額面・手取りの比較対象がありません');
  const amounts={};
  for(const [key,label] of [['incomeTax','所得税'],['residentTax','住民税'],['social','社会保険料等'],['other','その他控除'],['adjustments','控除以外の手取り増加']]){
    amounts[key]=planAmount(input?.[key],label,1e9);
  }
  const listed=amounts.incomeTax+amounts.residentTax+amounts.social+amounts.other-amounts.adjustments;
  return {difference:summary.difference,listed,residual:summary.difference-listed,amounts};
}

// Local, read-only Japanese query grammar. Unrecognized questions fail closed.
export function queryHouseholdReport({question,currentMonth,records,categories=[],master,selectedMonth,selectedMonthKnown=false}) {
  const fail=error=>({error});
  if(!reportMonthKey(currentMonth)||Number(currentMonth.slice(0,4))<1000)return fail('現在年月を確認できません。');
  if(typeof question!=='string'||question.length>160)return fail('160文字以内で入力してください。');
  const q=question.normalize('NFKC').trim().replace(/[?。！!]+$/u,'').trim();
  const date=q.match(/^(今月|先月|今年|昨年|選択月|\d{4}年(?:\d{1,2}月)?|\d{4}-\d{2})(?:の)?\s*(.+)$/u);
  if(!date)return fail('今月・先月・今年・昨年・選択月・年月のいずれかを先頭に指定してください。');
  const [,period,body]=date;
  let month=null,year=null;
  if(period==='今月')month=currentMonth;
  else if(period==='先月')month=reportPreviousMonth(currentMonth);
  else if(period==='選択月')month=selectedMonth;
  else if(period==='今年')year=currentMonth.slice(0,4);
  else if(period==='昨年')year=String(Number(currentMonth.slice(0,4))-1);
  else if(/^\d{4}年$/.test(period))year=period.slice(0,4);
  else if(period.includes('年')){const m=period.match(/^(\d{4})年(\d{1,2})月$/);month=m&&m[1]+'-'+m[2].padStart(2,'0');}
  else month=period;
  if(year?(!/^\d{4}$/.test(year)||Number(year)<1000||year>currentMonth.slice(0,4)):(!reportMonthKey(month)||Number(month.slice(0,4))<1000||month>currentMonth))return fail('未来または無効な年月は照会できません。');
  const months=year?Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')).filter(m=>m<=currentMonth):[month];
  const cats=new Map(categories.filter(c=>typeof c?.id==='string'&&typeof c?.label==='string').map(c=>[c.label.normalize('NFKC'),c.id]));
  const labels=new Map(categories.map(c=>[c.id,c.label]));
  let subject=body.trim(),kind='sum',scope='all',category=null,merchant=null;
  if(/^(?:共同変動費の)?カテゴリ別合計$/.test(subject))kind='categories';
  else if(/^(?:共同変動費の)?高額支出$/.test(subject))kind='top';
  else {
    const metric=subject.match(/^(.+?)(?:の)?(はいくら(?:ですか)?|いくら(?:ですか)?|の合計|合計|の件数|件数)$/u);
    if(!metric)return fail('対応する質問例から選んでください。');
    subject=metric[1];kind=metric[2].includes('件数')?'count':'sum';
    if(['共同変動費','変動費','支出','共同支出'].includes(subject)){
      // "共同支出" is broader than variable spending, so do not assume.
      if(subject==='共同支出')return fail('共同変動費・固定費・サブスクのいずれかを指定してください。');
    }else if(subject==='特別支出')scope='special';
    else if(subject==='通常支出')scope='regular';
    else if(['固定費','サブスク','固定費・サブスク'].includes(subject)){scope=subject;if(kind==='count')return fail('固定費・サブスクは設定額の合計のみ対応しています。');}
    else if(cats.has(subject)){scope='category';category=cats.get(subject);}
    else {const match=subject.match(/^「([^「」]{1,80})」の支出$/u);if(!match)return fail('対応していない支出区分です。');scope='merchant';merchant=match[1];}
  }
  const fixed=['固定費','サブスク','固定費・サブスク'].includes(scope);
  const label=fixed?scope+'（共同・月次設定額）':scope==='special'?'共同変動費・特別支出':scope==='regular'?'共同変動費・通常支出':scope==='category'?'共同変動費・'+labels.get(category):scope==='merchant'?'共同変動費・名称に「'+merchant+'」を含む':'共同変動費';
  const missing=[],observed=[],rows=[],fixedAmounts=[];
  for(const m of months){
    const present=Object.prototype.hasOwnProperty.call(records||{},m);
    const data=present?records[m]:null;
    if(fixed){
      const known=present||(m===selectedMonth&&selectedMonthKnown);
      const r=buildFixedCostReport({master,records,month:m,currentMonth,selectedMonthKnown:known})?.current;
      if(!r){missing.push(m);continue;}
      fixedAmounts.push(scope==='固定費'?r.fixed:scope==='サブスク'?r.subscriptions:r.total);observed.push(m);continue;
    }
    const values=reportRows(data);
    if(!values||!values.every(r=>reportDate(r.date,m))){missing.push(m);continue;}
    observed.push(m);
    for(const r of values){
      if(r.isIncome||scope==='special'&&!r.special||scope==='regular'&&r.special||scope==='merchant'&&!(typeof r.name==='string'&&r.name.normalize('NFKC').includes(merchant)))continue;
      const parts=expenseCategoryParts(r);
      const selected=scope==='category'?parts.filter(p=>p.category===category):parts;
      if(scope==='category'&&!selected.length)continue;
      // Count receipts, not individual items. Only category sum uses allocated item amounts.
      rows.push({name:typeof r.name==='string'&&r.name?r.name:'名称なし',date:r.date,total:scope==='category'?reportSum(selected):r.total,category:labels.has(r.category)?r.category:null,parts});
    }
  }
  const total=observed.length?(fixed?fixedAmounts.reduce((a,b)=>a+b,0):reportSum(rows)):null;
  if(total!==null&&!Number.isFinite(total))return fail('金額が集計可能な範囲を超えています。');
  const breakdown=new Map();
  if(kind==='categories')for(const row of rows)for(const part of row.parts){const key=labels.has(part.category)?part.category:null;breakdown.set(key,(breakdown.get(key)||0)+part.total);}
  if([...breakdown.values()].some(v=>!Number.isFinite(v)))return fail('金額が集計可能な範囲を超えています。');
  return {kind,label,months,observed,missing,total,count:observed.length&&!fixed?rows.length:null,
    breakdown:[...breakdown].map(([key,total])=>({label:labels.get(key)||'未分類',total})).sort((a,b)=>b.total-a.total),
    top:kind==='top'?rows.filter(r=>r.total>0).sort((a,b)=>b.total-a.total||a.date.localeCompare(b.date)).slice(0,5).map(({parts,...row})=>row):[]};
}

// Display-only whole-yen transfer instructions. Keep recorded shares and raw balances unchanged.
// Largest remainder preserves the aggregate; ties alternate by the target month's parity.
export function buildJointTransferAmounts(totals, month) {
  const t=totals?.tocchanBalance, s=totals?.saeBalance;
  if (!reportMonthKey(month)||![t,s,t+s].every(n=>Number.isFinite(n)&&Math.abs(n)<Number.MAX_SAFE_INTEGER)) return null;
  // Remove only arithmetic noise near an integer, not meaningful fractional yen.
  const clean=n=>Math.abs(n-Math.round(n))<1e-7?Math.round(n):n;
  const raw=[clean(t),clean(s)], values=raw.map(Math.floor);
  let remaining=Math.round(raw[0]+raw[1])-values[0]-values[1];
  const fractions=raw.map((n,i)=>n-values[i]);
  const first=Math.abs(fractions[0]-fractions[1])<1e-7
    ? (Number(month.slice(5))%2===0?0:1)
    : (fractions[0]>fractions[1]?0:1);
  for(const i of [first,1-first]) if(remaining>0){values[i]++;remaining--;}
  if(remaining!==0)return null;
  return {tocchan:values[0]||0,sae:values[1]||0,total:values[0]+values[1]};
}

// Shared reporting basis; the caller supplies precisely the recurring rows used in personal entry.
// Income is net salary + net bonus; signed personal income rows reduce recorded net spending.
// Savings/advance transfers are not added to household spending and no ledger is changed.
export function buildHouseholdReportSummary({totals,personalData={},recurringByPerson={},jointKnown=false,personalLoaded=false}={}) {
  const people={};
  for(const person of ['tocchan','sae']){
    const data=personalData?.[person]||{};
    const recurring=recurringByPerson[person]||[];
    const expenseRows=[...(Array.isArray(data.expenses)?data.expenses:[]),...recurring];
    const salary=Number(data.income)||0,bonus=Number(data.bonus)||0;
    const totalIncome=salary+bonus,spending=expenseRows.reduce((n,r)=>n+Number(r.total||0),0);
    people[person]={salary,bonus,totalIncome,spending,expenseRows,
      incomeEntered:personalLoaded&&salary!==0};
  }
  const income=people.tocchan.totalIncome+people.sae.totalIncome;
  const personalSpending=people.tocchan.spending+people.sae.spending;
  const jointSpending=Number(totals?.expense?.total)||0;
  const netSpending=personalSpending+jointSpending;
  const complete=jointKnown&&personalLoaded&&people.tocchan.incomeEntered&&people.sae.incomeEntered;
  return {people,income,personalSpending,jointSpending,netSpending,
    net:income-netSpending,complete,jointKnown,personalLoaded,
    spendingRate:complete&&income>0?netSpending/income:null,
    savingsSetting:Number(totals?.savings?.total)||0};
}

// Comparable calendar-use-month annual totals. Exclude incomplete months rather
// than filling with zero or applying today's fixed/recurring settings retroactively.
// All new amounts are projections of the existing monthly report; never persist them.
export function buildHouseholdYearOverview({year,currentMonth,records={},personalRecords={},master,recurringByMonth={}}={}) {
  const keys=['jointFixed','subscriptions','jointVariable','tocchanRecurring','tocchanVariable','saeRecurring','saeVariable','otherIncome','ordinaryVariable','specialVariable'];
  const zero=()=>Object.fromEntries(keys.map(k=>[k,0]));
  const out={months:[],covered:0,income:0,netSpending:0,net:0,breakdown:zero(),variableParts:[],balanceRate:null};
  if(!/^\d{4}$/.test(year)||!reportMonthKey(currentMonth)||!master)return out;
  const validRows=rows=>Array.isArray(rows)&&rows.every(r=>r&&typeof r.total==='number'&&Number.isFinite(r.total));
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const people=['tocchan','sae'],categories=new Map();
  const addCategory=(row,shared,monthly)=>{
    for(const part of expenseCategoryParts(row,{shared})){
      const key=JSON.stringify([part.category,part.subcategory||null]);
      const existing=categories.get(key)||{category:part.category,...(part.subcategory?{subcategory:part.subcategory}:{}),total:0};
      existing.total+=part.total;categories.set(key,existing);
      const m=monthly.get(key)||{category:part.category,...(part.subcategory?{subcategory:part.subcategory}:{}),total:0};
      m.total+=part.total;monthly.set(key,m);
    }
  };
  for(let i=1;i<=12;i++){
    const month=year+'-'+String(i).padStart(2,'0');
    if(month>currentMonth)break;
    const joint=records[month],personal=personalRecords[month]||{},live=month===currentMonth;
    const exclude=reason=>out.months.push({month,reason});
    const settings=live?master:joint?._masterSnapshot;
    const jointKnown=!!reportRows(joint)&&validRows(settings?.fixedExpenses)&&validRows(settings?.subscriptions)&&
      [...settings.fixedExpenses,...settings.subscriptions].every(r=>validRows([joint.fixedOverrides?.[r.id]||r]))&&
      joint.variableExpenses.every(r=>r.method==null||typeof r.method==='string');
    if(!jointKnown){exclude('共同費記録・固定費設定不足');continue;}
    const personalLoaded=people.every(p=>personal[p]&&validRows(personal[p].expenses)&&(live||validRows(personal[p]._recurringSnapshot)));
    if(!personalLoaded){exclude('個人費記録・定期費設定不足');continue;}
    // The caller supplies the same effective recurring rows as the monthly UI.
    // A genuinely empty historic snapshot is also known if the caller omitted its projection.
    const recurring=Object.fromEntries(people.map(p=>[p,recurringByMonth[month]?.[p]??(!live&&personal[p]._recurringSnapshot.length===0?[]:null)]));
    if(!people.every(p=>validRows(recurring[p]))){exclude('個人費の定期費設定不足');continue;}
    if(!people.every(p=>finite(personal[p].income)&&(personal[p].bonus==null||finite(personal[p].bonus)))){exclude('給与・賞与入力確認');continue;}
    const totals=calculateHouseholdTotals(master,joint,live);
    const summary=buildHouseholdReportSummary({totals,personalData:personal,recurringByPerson:recurring,jointKnown,personalLoaded});
    if(!summary.complete){exclude('給与入力確認');continue;}
    const b=zero();
    b.jointFixed=totals.fixed.total;b.subscriptions=totals.subs.total;
    const consume=(rows,key,shared,variable)=>{
      for(const r of rows){
        if(r.isIncome){b.otherIncome-=r.total;continue;}
        b[key]+=r.total;
        if(variable){b[r.special?'specialVariable':'ordinaryVariable']+=r.total;}
      }
    };
    consume(joint.variableExpenses,'jointVariable',true,true);
    for(const p of people){
      consume(personal[p].expenses,p+'Variable',false,true);
      consume(recurring[p],p+'Recurring',false,false);
    }
    const reconstructed=b.jointFixed+b.subscriptions+b.jointVariable+b.tocchanRecurring+b.tocchanVariable+b.saeRecurring+b.saeVariable-b.otherIncome;
    if(![summary.income,summary.netSpending,summary.net,...Object.values(b)].every(finite)||Math.abs(reconstructed-summary.netSpending)>1e-7){exclude('金額の照合が必要');continue;}
    // Income receipts are excluded from category spending, signed refunds retained.
    const monthly=new Map();
    for(const r of joint.variableExpenses)if(!r.isIncome)addCategory(r,true,monthly);
    for(const p of people)for(const r of personal[p].expenses)if(!r.isIncome)addCategory(r,false,monthly);
    // Additional read-only components for the forecast; existing totals remain identical.
    const salary=people.reduce((n,p)=>n+summary.people[p].salary,0),bonus=people.reduce((n,p)=>n+summary.people[p].bonus,0);
    out.months.push({month,income:summary.income,netSpending:summary.netSpending,net:summary.net,salary,bonus,breakdown:b,variableParts:[...monthly.values()]});
    out.covered++;out.income+=summary.income;out.netSpending+=summary.netSpending;out.net+=summary.net;
    for(const k of keys)out.breakdown[k]+=b[k];
  }
  out.variableParts=[...categories.values()];
  out.balanceRate=out.covered&&out.income>0?out.net/out.income:null;
  return out;
}

/** Year-end reference forecast. All past calendar months in the year must have
 * valid records. Three preceding months form the ordinary-month baseline;
 * current month is counted exactly once, as recorded when closed or projected
 * when open; no unrecorded bonus/special costs/other receipts are invented. */
export function buildHouseholdYearForecast({year,currentMonth,overview,previousOverview,closedMonths=[]}={}){
  const out={status:'unavailable',missing:[]};
  if(!/^\d{4}$/.test(year)||!reportMonthKey(currentMonth)||year!==currentMonth.slice(0,4))return out;
  const rows=new Map([...(previousOverview?.months||[]),...(overview?.months||[])].map(m=>[m.month,m]));
  const fixedKeys=['jointFixed','subscriptions','tocchanRecurring','saeRecurring'];
  const valid=m=>!!m&&!m.reason&&[m.income,m.netSpending,m.net,m.salary,m.bonus,m.breakdown?.ordinaryVariable,m.breakdown?.specialVariable,m.breakdown?.otherIncome,...fixedKeys.map(k=>m.breakdown?.[k])].every(Number.isFinite)&&Math.abs(m.income-m.salary-m.bonus)<1e-7&&Math.abs(m.income-m.netSpending-m.net)<1e-7;
  const period=Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
  const currentClosed=new Set(closedMonths).has(currentMonth),past=period.filter(m=>m<currentMonth||m===currentMonth&&currentClosed),future=period.filter(m=>!past.includes(m));
  const baseline=previousReportMonths(currentMonth);
  out.missing=[...new Set([...past,...(future.length?baseline:[])].filter(m=>!valid(rows.get(m))))];
  if(out.missing.length||future.length&&baseline.length!==3){out.status='missing';return out;}
  const totals=past.reduce((s,m)=>{const row=rows.get(m);return {income:s.income+row.income,spending:s.spending+row.netSpending,net:s.net+row.net};},{income:0,spending:0,net:0});
  if(!future.length)return {status:'complete',actual:totals,actualMonths:past,yearEnd:totals.net,projected:0,baseline:[]};
  const average=read=>Math.round(baseline.reduce((n,m)=>n+read(rows.get(m)),0)/3);
  const fixed=b=>fixedKeys.reduce((n,k)=>n+b[k],0);
  const ordinary={salary:average(r=>r.salary),fixed:average(r=>fixed(r.breakdown)),variable:average(r=>r.breakdown.ordinaryVariable)};
  // Negative ordinary expenses may be genuine net refunds; retain historical
  // actuals but do not predict further net refund months from them.
  ordinary.variable=Math.max(0,ordinary.variable);
  if(ordinary.salary<0||ordinary.fixed<0||!Object.values(ordinary).every(Number.isSafeInteger))return out;
  const current=rows.get(currentMonth),currentIncluded=!currentClosed&&valid(current);
  const projections=future.map(month=>{
    if(month===currentMonth&&currentIncluded){const b=current.breakdown;
      const spending=fixed(b)+Math.max(ordinary.variable,b.ordinaryVariable)+b.specialVariable-b.otherIncome;
      return {month,income:current.income,spending,net:current.income-spending,source:'current-record'};}
    const spending=ordinary.fixed+ordinary.variable;
    return {month,income:ordinary.salary,spending,net:ordinary.salary-spending,source:'baseline'};
  });
  const projected=projections.reduce((n,r)=>n+r.net,0),yearEnd=totals.net+projected;
  if(![...Object.values(totals),projected,yearEnd,...projections.flatMap(r=>[r.income,r.spending,r.net])].every(Number.isFinite))return out;
  return {status:'ready',actual:totals,actualMonths:past,baseline,ordinary,projections,projected,yearEnd,currentIncluded,currentClosed};
}

/** Side-by-side values only, not an investment return or reconciliation.
 * Asset deltas require a complete and unchanged set of accounts. */
export function buildHouseholdAssetFlow({month,currentMonth,householdMonth,assetAnalysis,closed=false}={}){
  if(!reportMonthKey(month)||!reportMonthKey(currentMonth)||month>currentMonth)return {status:'future',cash:null,asset:null};
  const cash=householdMonth?.month===month&&!householdMonth.reason&&Number.isFinite(householdMonth.net)?householdMonth.net:null;
  const a=assetAnalysis,scopeChanged=a?.scope?.changed===true;
  const asset=a?.month===month&&a?.prevMonth===reportPreviousMonth(month)&&a.current?.complete&&a.previous?.complete&&a.scope?.changed===false&&Number.isFinite(a.netChange)?a.netChange:null;
  return {status:cash!==null&&asset!==null?'ready':'incomplete',cash,asset,scopeChanged,closed:!!closed,current:month===currentMonth};
}

// Compare only the intersection of fully comparable, elapsed calendar-use months.
// Never infer missing months or treat a missing year as zero.
export function buildHouseholdYearComparison({year,currentMonth,currentOverview,previousOverview}={}){
  const keys=['income','netSpending','net'];
  const blank=()=>({income:0,netSpending:0,net:0,breakdown:{}});
  const out={pairs:[],excluded:[],eligible:0,current:blank(),previous:blank(),metrics:null,categories:[]};
  if(!/^\d{4}$/.test(year)||!reportMonthKey(currentMonth)||Number(year)<2)return out;
  const priorYear=String(Number(year)-1).padStart(4,'0');
  const byMonth=q=>new Map((q?.months||[]).map(m=>[m.month,m]));
  const curr=byMonth(currentOverview),prev=byMonth(previousOverview),groups=new Map();
  const valid=m=>m&&!m.reason&&keys.every(k=>typeof m[k]==='number'&&Number.isFinite(m[k]))&&m.breakdown&&Array.isArray(m.variableParts);
  const compare=(current,previous)=>({current,previous,delta:current-previous,rate:previous>0?(current-previous)/previous:null});
  const sum=(target,m,side)=>{
    for(const k of keys)target[k]+=m[k];
    for(const [k,v] of Object.entries(m.breakdown))target.breakdown[k]=(target.breakdown[k]||0)+v;
    for(const p of m.variableParts){
      const id=p.category==='dining'?'food':p.category;
      const g=groups.get(id)||{category:id,current:0,previous:0,parts:new Map()};
      const key=JSON.stringify([p.category,p.subcategory||null]);
      const d=g.parts.get(key)||{category:p.category,subcategory:p.subcategory||null,current:0,previous:0};
      g[side]+=p.total;d[side]+=p.total;g.parts.set(key,d);groups.set(id,g);
    }
  };
  for(let i=1;i<=12;i++){
    const suffix='-'+String(i).padStart(2,'0'),month=year+suffix,prior=priorYear+suffix;
    if(month>currentMonth)break;
    if(month===currentMonth){out.excluded.push({month,reason:'当月は途中経過のため対象外'});break;}
    out.eligible++;
    const a=curr.get(month),b=prev.get(prior);
    if(!valid(a)){out.excluded.push({month,reason:'対象年：'+(a?.reason||'記録不足')});continue;}
    if(!valid(b)){out.excluded.push({month,reason:'前年：'+(b?.reason||'記録不足')});continue;}
    out.pairs.push({month,priorMonth:prior,...Object.fromEntries(keys.map(k=>[k,compare(a[k],b[k])]))});
    sum(out.current,a,'current');sum(out.previous,b,'previous');
  }
  if(out.pairs.length){
    out.metrics=Object.fromEntries(keys.map(k=>[k,compare(out.current[k],out.previous[k])]));
    out.categories=[...groups.values()].map(g=>({category:g.category,...compare(g.current,g.previous),parts:[...g.parts.values()].map(d=>({...d,...compare(d.current,d.previous)})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  }
  return out;
}
