import { getCategoryMeta, getLocalDateISO, isValidISODate, roundARS } from './finance.js';

export const STORAGE_KEY = 'mi_plata_state_v1';

/**
 * Generates a unique identifier for transactions.
 */
export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Creates a fresh default state object.
 */
export function createDefaultState() {
  return {
    version: 1,
    settings: {
      defaultSpendingCap: 0,
      theme: 'auto',
      privacyMode: false,
      weeklyBackupReminder: true,
      lastBackupAt: null,
      backupSnoozedUntil: null,
    },
    monthCaps: {},
    transactions: [],
    debts: [],
  };
}

function normalizeDebt(debt) {
  if (!debt || typeof debt !== 'object') return null;
  const direction =
    debt.direction === 'receivable'
      ? 'receivable'
      : debt.direction === 'payable'
        ? 'payable'
        : null;
  const amount = Number(debt.amount);
  const person = typeof debt.person === 'string' ? debt.person.trim().slice(0, 80) : '';
  if (!direction || !person || !Number.isFinite(amount) || amount <= 0) return null;

  const date = isValidISODate(debt.date) ? debt.date : getLocalDateISO();
  const status = debt.status === 'settled' ? 'settled' : 'pending';
  const settledAt =
    status === 'settled' && isValidISODate(debt.settledAt)
      ? debt.settledAt
      : status === 'settled'
        ? date
        : null;
  const settledTxId =
    status === 'settled' && typeof debt.settledTxId === 'string' && debt.settledTxId.trim()
      ? debt.settledTxId
      : null;

  return {
    id: typeof debt.id === 'string' && debt.id.trim() ? debt.id : generateId(),
    direction,
    person,
    amount: roundARS(amount),
    note: typeof debt.note === 'string' ? debt.note.slice(0, 140) : '',
    date,
    status,
    settledAt,
    settledTxId,
    createdAt: typeof debt.createdAt === 'string' ? debt.createdAt : new Date().toISOString(),
  };
}

function normalizeTransaction(tx) {
  if (!tx || typeof tx !== 'object') return null;
  const type =
    tx.type === 'income'
      ? 'income'
      : tx.type === 'expense'
        ? 'expense'
        : tx.type === 'investment'
          ? 'investment'
          : null;
  const amount = Number(tx.amount);
  if (!type || !Number.isFinite(amount) || amount <= 0) return null;

  const date = isValidISODate(tx.date) ? tx.date : getLocalDateISO();

  return {
    id: typeof tx.id === 'string' && tx.id.trim() ? tx.id : generateId(),
    type,
    amount: roundARS(amount),
    category: typeof tx.category === 'string' && tx.category.trim() ? tx.category : 'otros',
    note: typeof tx.note === 'string' ? tx.note.slice(0, 140) : '',
    date,
    recurring: type === 'investment' && tx.isPrior ? false : Boolean(tx.recurring),
    isPrior: type === 'investment' ? Boolean(tx.isPrior) : false,
    createdAt: typeof tx.createdAt === 'string' ? tx.createdAt : new Date().toISOString(),
  };
}

function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;

  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const cap = Number(rawSettings.defaultSpendingCap);
  const theme = ['auto', 'light', 'dark'].includes(rawSettings.theme) ? rawSettings.theme : 'auto';

  const lastBackupAt =
    typeof rawSettings.lastBackupAt === 'string' && !Number.isNaN(Date.parse(rawSettings.lastBackupAt))
      ? rawSettings.lastBackupAt
      : null;
  const backupSnoozedUntil =
    typeof rawSettings.backupSnoozedUntil === 'string' && !Number.isNaN(Date.parse(rawSettings.backupSnoozedUntil))
      ? rawSettings.backupSnoozedUntil
      : null;

  base.settings = {
    defaultSpendingCap: Number.isFinite(cap) && cap >= 0 ? roundARS(cap) : 0,
    theme,
    privacyMode: Boolean(rawSettings.privacyMode),
    weeklyBackupReminder:
      rawSettings.weeklyBackupReminder === undefined
        ? true
        : Boolean(rawSettings.weeklyBackupReminder),
    lastBackupAt,
    backupSnoozedUntil,
  };

  if (raw.monthCaps && typeof raw.monthCaps === 'object' && !Array.isArray(raw.monthCaps)) {
    for (const [k, v] of Object.entries(raw.monthCaps)) {
      const val = Number(v);
      if (/^\d{4}-\d{2}$/.test(k) && Number.isFinite(val) && val >= 0) {
        base.monthCaps[k] = roundARS(val);
      }
    }
  }

  if (Array.isArray(raw.transactions)) {
    base.transactions = raw.transactions
      .map(normalizeTransaction)
      .filter(Boolean);
  }

  if (Array.isArray(raw.debts)) {
    base.debts = raw.debts
      .map(normalizeDebt)
      .filter(Boolean);
  }

  return base;
}

/**
 * Loads application state from localStorage safely.
 */
export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createDefaultState();
  }
}

/**
 * Persists application state to localStorage.
 */
export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export const BACKUP_FILENAME = 'mi-plata-respaldo.json';
const BACKUP_INTERVAL_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Evaluates whether the weekly local backup reminder should be shown.
 */
export function getBackupReminderStatus(settings, txCount, now = new Date()) {
  const enabled = settings?.weeklyBackupReminder !== false;
  const lastBackupAt = settings?.lastBackupAt || null;
  const snoozedUntil = settings?.backupSnoozedUntil || null;

  const lastMs = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
  const hasValidLast = Number.isFinite(lastMs);
  const daysSince = hasValidLast
    ? Math.max(0, Math.floor((now.getTime() - lastMs) / MS_PER_DAY))
    : null;

  const snoozeMs = snoozedUntil ? Date.parse(snoozedUntil) : NaN;
  const isSnoozed = Number.isFinite(snoozeMs) && snoozeMs > now.getTime();

  const neverBackedUp = !hasValidLast;
  const isDue =
    enabled &&
    txCount > 0 &&
    !isSnoozed &&
    (neverBackedUp || daysSince >= BACKUP_INTERVAL_DAYS);

  return {
    enabled,
    isDue,
    neverBackedUp,
    daysSince,
    lastBackupAt: hasValidLast ? lastBackupAt : null,
  };
}

/**
 * Serializes the state as formatted JSON for backup downloads.
 */
export function exportBackupJSON(state) {
  const payload = {
    app: 'Mi Plata',
    exportedAt: new Date().toISOString(),
    data: state,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates an imported JSON backup string.
 * Accepts either `{ data: state }` wrapper or raw state object.
 */
export function parseAndValidateBackup(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('El archivo no contiene JSON válido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato de respaldo inválido.');
  }

  const candidate = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  if (!Array.isArray(candidate.transactions) && !candidate.settings && !Array.isArray(candidate.debts)) {
    throw new Error('El archivo no corresponde a un respaldo de Mi Plata.');
  }

  return normalizeState(candidate);
}

function escapeCSV(value, { sanitizeFormula = false } = {}) {
  let str = String(value ?? '');
  if (sanitizeFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",;\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports all transactions as UTF-8 BOM CSV for Excel compatibility.
 */
export function exportTransactionsCSV(state) {
  const headers = ['Fecha', 'Tipo', 'Categoría', 'Monto (ARS)', 'Fijo mensual', 'Nota'];
  const sorted = [...(state.transactions || [])].sort((a, b) => b.date.localeCompare(a.date));

  const rows = sorted.map((tx) => {
    const typeLabel =
      tx.type === 'income'
        ? 'Ingreso'
        : tx.type === 'investment'
          ? tx.isPrior
            ? 'Inversión (Previa)'
            : 'Inversión (Con ingresos)'
          : 'Gasto';
    const categoryLabel = getCategoryMeta(tx.type, tx.category).label;
    return [
      escapeCSV(tx.date),
      escapeCSV(typeLabel, { sanitizeFormula: true }),
      escapeCSV(categoryLabel, { sanitizeFormula: true }),
      escapeCSV(tx.amount.toFixed(2).replace('.', ',')),
      escapeCSV(tx.recurring ? 'Sí' : 'No'),
      escapeCSV(tx.note || '', { sanitizeFormula: true }),
    ].join(';');
  });

  return '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
}
