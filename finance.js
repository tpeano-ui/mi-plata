export const EXPENSE_CATEGORIES = [
  { id: 'comida', label: 'Comida y Súper', emoji: '🛒', color: '#10B981' },
  { id: 'vivienda', label: 'Vivienda y Servicios', emoji: '🏠', color: '#3B82F6' },
  { id: 'transporte', label: 'Transporte', emoji: '🚌', color: '#F59E0B' },
  { id: 'salidas', label: 'Salidas y Ocio', emoji: '🍻', color: '#EC4899' },
  { id: 'salud', label: 'Salud', emoji: '💊', color: '#EF4444' },
  { id: 'compras', label: 'Compras', emoji: '🛍️', color: '#8B5CF6' },
  { id: 'suscripciones', label: 'Suscripciones', emoji: '📱', color: '#06B6D4' },
  { id: 'deuda_pagada', label: 'Pago de deuda', emoji: '💸', color: '#F97316' },
  { id: 'otros', label: 'Otros', emoji: '📦', color: '#64748B' },
];

export const INCOME_CATEGORIES = [
  { id: 'sueldo', label: 'Sueldo', emoji: '💼', color: '#10B981' },
  { id: 'freelance', label: 'Freelance / Extra', emoji: '💻', color: '#3B82F6' },
  { id: 'rendimientos', label: 'Rendimientos', emoji: '📈', color: '#8B5CF6' },
  { id: 'deuda_cobrada', label: 'Deuda cobrada', emoji: '🤝', color: '#10B981' },
  { id: 'otros', label: 'Otros', emoji: '💵', color: '#64748B' },
];

export const INVESTMENT_CATEGORIES = [
  { id: 'fci_pf', label: 'FCI / Plazo fijo', emoji: '🏦', color: '#6366F1' },
  { id: 'dolares', label: 'Dólares / Divisas', emoji: '💵', color: '#10B981' },
  { id: 'acciones', label: 'Acciones / CEDEARs', emoji: '📊', color: '#3B82F6' },
  { id: 'bonos', label: 'Bonos / ONs', emoji: '📜', color: '#06B6D4' },
  { id: 'cripto', label: 'Cripto', emoji: '🪙', color: '#F59E0B' },
  { id: 'otras_inv', label: 'Otras inversiones', emoji: '💎', color: '#8B5CF6' },
];

const ALL_CATEGORIES_MAP = new Map(
  [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, ...INVESTMENT_CATEGORIES].map((cat) => [cat.id, cat])
);

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const ARS_FMT_INT = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const ARS_FMT_DEC = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MAX_ARS_AMOUNT = 9_999_999_999_999;

/**
 * Rounds an ARS currency value to 2 decimal places avoiding IEEE-754 drift.
 */
export function roundARS(num) {
  const n = Number(num);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Validates a 'YYYY-MM-DD' string against the real calendar.
 */
export function isValidISODate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * Looks up category metadata by type and id.
 */
export function getCategoryMeta(type, categoryId) {
  const list =
    type === 'income'
      ? INCOME_CATEGORIES
      : type === 'investment'
        ? INVESTMENT_CATEGORIES
        : EXPENSE_CATEGORIES;
  return list.find((c) => c.id === categoryId) || ALL_CATEGORIES_MAP.get(categoryId) || {
    id: 'otros',
    label: 'Otros',
    emoji: '📦',
    color: '#64748B',
  };
}

/**
 * Formats an amount in Argentinian Pesos (ARS).
 */
export function formatARS(amount, { hideDecimalsIfWhole = true, privacyMode = false } = {}) {
  if (privacyMode) {
    return '$ •••••';
  }
  const num = roundARS(amount);
  if (!Number.isFinite(Number(amount))) {
    return '$ 0';
  }

  const abs = Math.abs(num);
  const isWhole = Math.abs(abs - Math.round(abs)) < 0.005;
  const formatted = (hideDecimalsIfWhole && isWhole ? ARS_FMT_INT : ARS_FMT_DEC).format(abs);

  return num < 0 ? `-$ ${formatted}` : `$ ${formatted}`;
}

/**
 * Formats a positive ARS number for input fields without currency symbol.
 */
export function formatInputARS(num) {
  const rounded = roundARS(num);
  if (!Number.isFinite(Number(num)) || rounded <= 0) return '';
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  return (isWhole ? ARS_FMT_INT : ARS_FMT_DEC).format(rounded);
}

/**
 * Parses user-entered ARS strings supporting es-AR (1.250,50) and pasted US (1,250.50).
 */
export function parseARSAmount(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 && raw <= MAX_ARS_AMOUNT ? roundARS(raw) : NaN;
  }
  if (typeof raw !== 'string') return NaN;

  const cleaned = raw.replace(/[$\s]/g, '').trim();
  if (!cleaned) return NaN;

  let normalized;
  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    // Disambiguate based on which separator appears last
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3}){2,}$/.test(cleaned)) {
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(',', '.');
    }
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned;
    }
  } else {
    normalized = cleaned;
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_ARS_AMOUNT) return NaN;
  const rounded = roundARS(value);
  return rounded > 0 ? rounded : NaN;
}

/**
 * Returns 'YYYY-MM' for a Date object.
 */
export function getMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Returns 'YYYY-MM-DD' for a Date object in local time.
 */
export function getLocalDateISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Shifts a 'YYYY-MM' key by delta months.
 */
export function shiftMonthKey(monthKey, delta) {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return getMonthKey(d);
}

/**
 * Formats 'YYYY-MM' as e.g. 'Diciembre 2026'.
 */
export function formatMonthLabel(monthKey) {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = Number(mStr) - 1;
  return `${MONTH_NAMES_ES[mIdx] || mStr} ${yStr}`;
}

/**
 * Returns the effective spending cap for a month (per-month override or default).
 */
export function getEffectiveMonthCap(state, monthKey) {
  const monthCaps = state.monthCaps || {};
  if (Object.prototype.hasOwnProperty.call(monthCaps, monthKey)) {
    const override = Number(monthCaps[monthKey]);
    if (Number.isFinite(override) && override >= 0) {
      return override;
    }
  }
  const def = Number(state.settings?.defaultSpendingCap ?? 0);
  return Number.isFinite(def) && def >= 0 ? def : 0;
}

/**
 * Computes complete spending-cap and savings summary for a given month.
 * Current-month investments (!isPrior) reduce available money for the month
 * without counting as expenses (cap) or savings. Prior investments (isPrior)
 * do not affect any month's cash flow.
 */
export function calculateMonthSummary(state, monthKey, today = new Date(), preFilteredTxs = null) {
  const source = preFilteredTxs
    ? preFilteredTxs
    : (state.transactions || []).filter(
        (tx) =>
          typeof tx.date === 'string' &&
          tx.date.startsWith(`${monthKey}-`) &&
          !(tx.type === 'investment' && tx.isPrior)
      );

  let totalIncome = 0;
  let totalExpenses = 0;
  let monthInvestments = 0;
  const catTotals = new Map();

  for (const tx of source) {
    if (tx.type === 'investment' && tx.isPrior) continue;
    if (tx.type === 'income') {
      totalIncome += tx.amount;
    } else if (tx.type === 'investment') {
      monthInvestments += tx.amount;
    } else {
      totalExpenses += tx.amount;
      catTotals.set(tx.category, (catTotals.get(tx.category) || 0) + tx.amount);
    }
  }

  totalIncome = roundARS(totalIncome);
  totalExpenses = roundARS(totalExpenses);
  monthInvestments = roundARS(monthInvestments);

  const spendingCap = roundARS(getEffectiveMonthCap(state, monthKey));
  const hasCustomCap = Boolean(
    state.monthCaps && Object.prototype.hasOwnProperty.call(state.monthCaps, monthKey)
  );

  const netIncomeAfterInvestments = roundARS(totalIncome - monthInvestments);
  const baseSavings = roundARS(Math.max(0, netIncomeAfterInvestments - spendingCap));
  const overspent = roundARS(Math.max(0, totalExpenses - spendingCap));
  const actualSavings = roundARS(
    Math.max(0, netIncomeAfterInvestments - Math.max(spendingCap, totalExpenses))
  );
  const capRemaining = roundARS(spendingCap - totalExpenses);
  const cashDeficit = roundARS(
    Math.max(0, totalIncome > 0 || monthInvestments > 0 ? totalExpenses - netIncomeAfterInvestments : 0)
  );

  const needsCapSetup = spendingCap <= 0;
  const incomeBelowCap = !needsCapSetup && totalIncome > 0 && netIncomeAfterInvestments < spendingCap;
  const noIncomeYet = !needsCapSetup && totalIncome === 0;

  let availableToSpend;
  if (needsCapSetup || incomeBelowCap) {
    availableToSpend = roundARS(netIncomeAfterInvestments - totalExpenses);
  } else if (noIncomeYet) {
    availableToSpend = roundARS(capRemaining - monthInvestments);
  } else {
    availableToSpend = capRemaining;
  }

  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const currentMonthKey = getMonthKey(today);
  const isCurrentMonth = monthKey === currentMonthKey;
  const isPastMonth = monthKey < currentMonthKey;

  const remainingDaysInMonth = isCurrentMonth
    ? Math.max(1, daysInMonth - today.getDate() + 1)
    : isPastMonth
      ? 0
      : daysInMonth;

  const dailyAvailable =
    !isPastMonth && availableToSpend > 0 && remainingDaysInMonth > 0
      ? roundARS(availableToSpend / remainingDaysInMonth)
      : 0;

  const capUsageRatio = spendingCap > 0 ? totalExpenses / spendingCap : 0;

  const expensesByCategory = Array.from(catTotals.entries())
    .map(([categoryId, amount]) => {
      const meta = getCategoryMeta('expense', categoryId);
      const roundedAmount = roundARS(amount);
      return {
        categoryId,
        label: meta.label,
        emoji: meta.emoji,
        color: meta.color,
        amount: roundedAmount,
        shareOfExpenses: totalExpenses > 0 ? roundedAmount / totalExpenses : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return {
    monthKey,
    totalIncome,
    totalExpenses,
    monthInvestments,
    netIncomeAfterInvestments,
    spendingCap,
    hasCustomCap,
    baseSavings,
    overspent,
    actualSavings,
    capRemaining,
    cashDeficit,
    availableToSpend,
    dailyAvailable,
    remainingDaysInMonth,
    daysInMonth,
    isCurrentMonth,
    isPastMonth,
    needsCapSetup,
    incomeBelowCap,
    noIncomeYet,
    capUsageRatio,
    expensesByCategory,
    netBalance: roundARS(Math.max(0, netIncomeAfterInvestments - totalExpenses)),
    transactionCount: source.length,
  };
}

/**
 * Computes global investments portfolio (not filtered by selected month).
 * Any non-prior investment from a past month automatically rolls over into
 * `priorTotal` once a new calendar month begins, while preserving its original
 * month's cash-flow record.
 */
export function calculateInvestmentsSummary(state, today = new Date()) {
  const currentMonthKey = getMonthKey(today);
  const investments = (state.transactions || [])
    .filter((tx) => tx.type === 'investment')
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  let totalInvested = 0;
  let priorTotal = 0;
  let monthlyTotal = 0;
  const catTotals = new Map();

  for (const tx of investments) {
    totalInvested += tx.amount;
    const txMonth = typeof tx.date === 'string' ? tx.date.slice(0, 7) : '';
    const isEffectivelyPrior = Boolean(tx.isPrior) || (txMonth && txMonth < currentMonthKey);
    if (isEffectivelyPrior) priorTotal += tx.amount;
    else monthlyTotal += tx.amount;
    catTotals.set(tx.category, (catTotals.get(tx.category) || 0) + tx.amount);
  }

  totalInvested = roundARS(totalInvested);
  priorTotal = roundARS(priorTotal);
  monthlyTotal = roundARS(monthlyTotal);

  const byCategory = Array.from(catTotals.entries())
    .map(([categoryId, amount]) => {
      const meta = getCategoryMeta('investment', categoryId);
      const roundedAmount = roundARS(amount);
      return {
        categoryId,
        label: meta.label,
        emoji: meta.emoji,
        color: meta.color,
        amount: roundedAmount,
        share: totalInvested > 0 ? roundedAmount / totalInvested : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return {
    totalInvested,
    priorTotal,
    monthlyTotal,
    currentMonthKey,
    count: investments.length,
    investments,
    byCategory,
  };
}

/**
 * Computes monthly and cumulative savings history across all months with activity
 * in a single O(N) pass over transactions.
 */
export function calculateSavingsHistory(state, today = new Date()) {
  const currentKey = getMonthKey(today);
  const monthBuckets = new Map([[currentKey, []]]);

  for (const tx of state.transactions || []) {
    if (tx.type === 'investment' && tx.isPrior) continue;
    if (typeof tx.date === 'string' && tx.date.length >= 7) {
      const key = tx.date.slice(0, 7);
      if (!monthBuckets.has(key)) monthBuckets.set(key, []);
      monthBuckets.get(key).push(tx);
    }
  }
  if (state.monthCaps) {
    for (const k of Object.keys(state.monthCaps)) {
      if (/^\d{4}-\d{2}$/.test(k) && !monthBuckets.has(k)) {
        monthBuckets.set(k, []);
      }
    }
  }

  const sortedKeys = Array.from(monthBuckets.keys()).sort((a, b) => b.localeCompare(a));

  let cumulativeSavings = 0;
  let totalIncomeAllTime = 0;
  let totalExpensesAllTime = 0;

  const months = sortedKeys.map((key) => {
    const bucket = monthBuckets.get(key) || [];
    const summary = calculateMonthSummary(state, key, today, bucket);
    const isPast = key < currentKey;
    const isFuture = key > currentKey;
    const savedThisMonth = isPast ? summary.netBalance : summary.actualSavings;

    if (!isFuture) {
      cumulativeSavings += savedThisMonth;
    }
    totalIncomeAllTime += summary.totalIncome;
    totalExpensesAllTime += summary.totalExpenses;

    return {
      monthKey: key,
      label: formatMonthLabel(key),
      isPast,
      isCurrent: key === currentKey,
      isFuture,
      totalIncome: summary.totalIncome,
      totalExpenses: summary.totalExpenses,
      monthInvestments: summary.monthInvestments,
      spendingCap: summary.spendingCap,
      baseSavings: summary.baseSavings,
      overspent: summary.overspent,
      savedThisMonth,
    };
  });

  return {
    cumulativeSavings: roundARS(cumulativeSavings),
    totalIncomeAllTime: roundARS(totalIncomeAllTime),
    totalExpensesAllTime: roundARS(totalExpensesAllTime),
    months,
  };
}

/**
 * Computes global debts summary (not filtered by month).
 */
export function calculateDebtsSummary(state) {
  const debts = [...(state.debts || [])].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
  );

  const pendingDebts = [];
  const pendingReceivables = [];
  const pendingPayables = [];
  const settledDebts = [];

  let totalReceivablePending = 0;
  let totalPayablePending = 0;

  for (const debt of debts) {
    if (debt.status === 'settled') {
      settledDebts.push(debt);
    } else {
      pendingDebts.push(debt);
      if (debt.direction === 'receivable') {
        pendingReceivables.push(debt);
        totalReceivablePending += debt.amount;
      } else {
        pendingPayables.push(debt);
        totalPayablePending += debt.amount;
      }
    }
  }

  settledDebts.sort(
    (a, b) =>
      (b.settledAt || b.date).localeCompare(a.settledAt || a.date) ||
      b.createdAt.localeCompare(a.createdAt)
  );

  totalReceivablePending = roundARS(totalReceivablePending);
  totalPayablePending = roundARS(totalPayablePending);
  const netPending = roundARS(totalReceivablePending - totalPayablePending);

  return {
    totalReceivablePending,
    totalPayablePending,
    netPending,
    pendingDebts,
    pendingReceivables,
    pendingPayables,
    settledDebts,
    pendingCount: pendingDebts.length,
    settledCount: settledDebts.length,
  };
}
