import {
  BACKUP_FILENAME,
  loadState,
  saveState,
  createDefaultState,
  getBackupReminderStatus,
  exportBackupJSON,
  exportTransactionsCSV,
  parseAndValidateBackup,
  generateId,
} from './storage.js';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  INVESTMENT_CATEGORIES,
  getCategoryMeta,
  formatARS,
  formatInputARS,
  parseARSAmount,
  roundARS,
  isValidISODate,
  getMonthKey,
  getLocalDateISO,
  shiftMonthKey,
  formatMonthLabel,
  getEffectiveMonthCap,
  calculateMonthSummary,
  calculateInvestmentsSummary,
  calculateDebtsSummary,
  calculateSavingsHistory,
} from './finance.js';

let state = loadState();
let lastKnownTodayMonth = getMonthKey(new Date());
let selectedMonth = lastKnownTodayMonth;
let activeTab = 'home';
let movementFilter = 'all';
let movementSearch = '';
let debtFilter = 'pending';
let pendingClearConfirm = false;
let clearConfirmTimer = null;

// Transaction modal state
let editingTxId = null;
let modalTxType = 'expense';
let modalTxCategory = EXPENSE_CATEGORIES[0].id;
let modalInvIsPrior = false;

// Cap modal state
let modalCapScope = 'default';

// Debt modal state
let editingDebtId = null;
let modalDebtDir = 'receivable';

const mainEl = document.getElementById('main-content');
const themeColorMeta = document.getElementById('theme-color-meta');
const colorSchemeMql = window.matchMedia('(prefers-color-scheme: dark)');
const monthNavEl = document.querySelector('.month-nav');
const currentMonthBtn = document.getElementById('current-month-btn');
const prevMonthBtn = document.getElementById('prev-month-btn');
const nextMonthBtn = document.getElementById('next-month-btn');
const privacyToggleBtn = document.getElementById('privacy-toggle-btn');
const privacyIconOpen = document.getElementById('privacy-icon-open');
const privacyIconClosed = document.getElementById('privacy-icon-closed');
const tabBtns = Array.from(document.querySelectorAll('[data-tab]'));

// Transaction modal elements
const txModal = document.getElementById('tx-modal');
const txModalTitle = document.getElementById('tx-modal-title');
const txModalClose = document.getElementById('tx-modal-close');
const txForm = document.getElementById('tx-form');
const txTypeBtns = Array.from(document.querySelectorAll('[data-tx-type]'));
const txInvOriginGroup = document.getElementById('tx-investment-origin-group');
const txInvOriginBtns = Array.from(document.querySelectorAll('[data-inv-origin]'));
const txInvOriginHint = document.getElementById('tx-investment-origin-hint');
const txRecurringWrap = document.getElementById('tx-recurring-wrap');
const txAmountInput = document.getElementById('tx-amount');
const txCategoryGrid = document.getElementById('tx-category-grid');
const txDateInput = document.getElementById('tx-date');
const txNoteInput = document.getElementById('tx-note');
const txRecurringInput = document.getElementById('tx-recurring');
const txFormError = document.getElementById('tx-form-error');
const txSubmitBtn = document.getElementById('tx-submit-btn');
const txDeleteBtn = document.getElementById('tx-delete-btn');

// Cap modal elements
const capModal = document.getElementById('cap-modal');
const capModalClose = document.getElementById('cap-modal-close');
const capForm = document.getElementById('cap-form');
const capAmountInput = document.getElementById('cap-amount');
const capScopeBtns = Array.from(document.querySelectorAll('[data-cap-scope]'));
const capFormError = document.getElementById('cap-form-error');
const capResetMonthBtn = document.getElementById('cap-reset-month-btn');

// Debt modal elements
const debtModal = document.getElementById('debt-modal');
const debtModalTitle = document.getElementById('debt-modal-title');
const debtModalClose = document.getElementById('debt-modal-close');
const debtForm = document.getElementById('debt-form');
const debtDirBtns = Array.from(document.querySelectorAll('[data-debt-dir]'));
const debtDirHint = document.getElementById('debt-dir-hint');
const debtPersonInput = document.getElementById('debt-person');
const debtAmountInput = document.getElementById('debt-amount');
const debtDateInput = document.getElementById('debt-date');
const debtNoteInput = document.getElementById('debt-note');
const debtFormError = document.getElementById('debt-form-error');
const debtSubmitBtn = document.getElementById('debt-submit-btn');
const debtDeleteBtn = document.getElementById('debt-delete-btn');

const toastEl = document.getElementById('toast');
let toastTimer = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2600);
}

const DATE_GROUP_FMT = new Intl.DateTimeFormat('es-AR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function applyThemeAndPrivacy() {
  const theme = state.settings?.theme || 'auto';
  document.documentElement.setAttribute('data-theme', theme);
  if (themeColorMeta) {
    const isDark = theme === 'dark' || (theme === 'auto' && colorSchemeMql.matches);
    themeColorMeta.setAttribute('content', isDark ? '#070B14' : '#F2F4F8');
  }

  const privacy = Boolean(state.settings?.privacyMode);
  privacyToggleBtn.classList.toggle('active', privacy);
  privacyIconOpen.classList.toggle('hidden', privacy);
  privacyIconClosed.classList.toggle('hidden', !privacy);
}

function formatDateGroupHeader(dateStr) {
  const todayStr = getLocalDateISO(new Date());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = getLocalDateISO(yesterday);

  if (dateStr === todayStr) return 'Hoy';
  if (dateStr === yesterdayStr) return 'Ayer';

  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return DATE_GROUP_FMT.format(dt);
}

function persistAndRender(successToast = '') {
  const ok = saveState(state);
  render();
  if (!ok) {
    showToast('⚠️ No se pudo guardar en la memoria local del dispositivo');
    return false;
  }
  if (successToast) {
    showToast(successToast);
  }
  return true;
}

function fmt(amount) {
  return formatARS(amount, { privacyMode: Boolean(state.settings?.privacyMode) });
}

function renderTransactionRow(tx, { showFullDate = false, rolloverPrior = false } = {}) {
  const meta = getCategoryMeta(tx.type, tx.category);
  const title = tx.note ? esc(tx.note) : esc(meta.label);
  const subParts = [meta.label];
  if (tx.type === 'investment') {
    const currentKey = getMonthKey(new Date());
    const txMonth = typeof tx.date === 'string' ? tx.date.slice(0, 7) : '';
    const isEffectivelyPrior = tx.isPrior || (rolloverPrior && txMonth && txMonth < currentKey);
    subParts.push(isEffectivelyPrior ? 'Previa' : 'Con ingresos del mes');
  } else if (tx.recurring) {
    subParts.push('Fijo');
  }
  const datePart = showFullDate
    ? `${tx.date.slice(8, 10)}/${tx.date.slice(5, 7)}/${tx.date.slice(0, 4)}`
    : `${tx.date.slice(8, 10)}/${tx.date.slice(5, 7)}`;

  const sign =
    tx.type === 'income'
      ? '+ '
      : tx.type === 'investment'
        ? rolloverPrior || tx.isPrior
          ? ''
          : '− '
        : '− ';

  return `
    <button type="button" class="tx-item" data-edit-tx="${esc(tx.id)}">
      <div class="tx-left">
        <div class="tx-icon" aria-hidden="true">${meta.emoji}</div>
        <div class="tx-info">
          <div class="tx-title">${title}</div>
          <div class="tx-meta">${esc(subParts.join(' · '))} · ${esc(datePart)}</div>
        </div>
      </div>
      <div class="tx-right">
        <div class="tx-amount tabular ${tx.type}">${sign}${fmt(tx.amount)}</div>
      </div>
    </button>
  `;
}

function renderHome() {
  const summary = calculateMonthSummary(state, selectedMonth);

  let statusClass = 'ok';
  let statusText = 'En presupuesto';
  let heroHint = '';

  if (summary.needsCapSetup) {
    statusClass = 'neutral';
    statusText = 'Sin techo definido';
    heroHint = 'Definí tu techo de gasto mensual para separar tu ahorro automáticamente.';
  } else if (summary.overspent > 0) {
    statusClass = 'danger';
    statusText = 'Te pasaste del techo';
    heroHint = `Excediste el techo por ${fmt(summary.overspent)}${summary.baseSavings > 0 ? ' (se descuenta de tu ahorro)' : ''}.`;
  } else if (summary.availableToSpend < 0) {
    statusClass = 'danger';
    statusText = 'Saldo del mes agotado';
    heroHint = `Superaste el dinero disponible del mes por ${fmt(Math.abs(summary.availableToSpend))}.`;
  } else if (summary.incomeBelowCap) {
    statusClass = 'warn';
    statusText = 'Ingresos menores al techo';
    heroHint = `Margen hasta tu techo: ${fmt(summary.capRemaining)}.`;
  } else if (summary.noIncomeYet) {
    statusClass = 'neutral';
    statusText = 'Sin ingresos cargados';
    heroHint = 'Cargá tus ingresos del mes para calcular cuánto tenés que guardar.';
  } else if (summary.capUsageRatio >= 0.8) {
    statusClass = 'warn';
    statusText = 'Cerca del techo';
    heroHint = `Llevás usado el ${Math.round(summary.capUsageRatio * 100)}% de tu techo mensual.`;
  } else {
    heroHint = `Llevás usado el ${Math.round(summary.capUsageRatio * 100)}% de tu techo mensual.`;
  }

  const pctUsed = summary.spendingCap > 0
    ? Math.min(100, Math.round((summary.totalExpenses / summary.spendingCap) * 100))
    : 0;
  const barTone = summary.capUsageRatio > 1 ? 'danger' : summary.capUsageRatio >= 0.8 ? 'warn' : '';

  const savingsSub = summary.needsCapSetup
    ? 'Definí un techo para calcularlo'
    : summary.overspent > 0 && summary.baseSavings > 0
      ? `Base ${fmt(summary.baseSavings)} − exceso ${fmt(summary.overspent)}`
      : summary.baseSavings > 0
        ? 'Ingresos por encima del techo'
        : 'Se guarda lo que supere el techo';

  const debtsSummary = calculateDebtsSummary(state);

  const recentTxs = (state.transactions || [])
    .filter((tx) => tx.date.startsWith(`${selectedMonth}-`) && !(tx.type === 'investment' && tx.isPrior))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const onboardingHtml = summary.needsCapSetup
    ? `
      <section class="card onboarding-card">
        <h2>Definí tu techo de gasto mensual</h2>
        <p>Poné el límite máximo que querés gastar por mes. Todo ingreso por encima de ese techo se marca automáticamente como ahorro para guardar.</p>
        <button id="onboarding-cap-btn" class="btn btn-primary btn-block" type="button">Definir techo mensual</button>
      </section>
    `
    : '';

  const backupStatus = getBackupReminderStatus(state.settings, state.transactions.length);
  const backupReminderHtml = backupStatus.isDue
    ? `
      <section class="card backup-reminder-card">
        <div class="backup-reminder-head">
          <strong>☁️ ${backupStatus.neverBackedUp ? 'Hacé tu primer respaldo' : 'Respaldo semanal pendiente'}</strong>
          <p class="card-subtitle">
            ${backupStatus.neverBackedUp
              ? `Guardá <code>${BACKUP_FILENAME}</code> en Archivos o Google Drive para cuidar tus datos.`
              : `Pasaron ${backupStatus.daysSince} días desde tu último respaldo. Guardá <code>${BACKUP_FILENAME}</code> y elegí <strong>Reemplazar</strong>.`}
          </p>
        </div>
        <div class="quick-actions">
          <button id="backup-now-btn" class="btn btn-primary" type="button">Respaldar ahora</button>
          <button id="backup-snooze-btn" class="btn btn-secondary" type="button">Más tarde</button>
        </div>
      </section>
    `
    : '';

  const dailyPillHtml = !summary.isPastMonth && summary.dailyAvailable > 0
    ? `<span class="hero-pill tabular">~${fmt(summary.dailyAvailable)} / día (${summary.remainingDaysInMonth} d)</span>`
    : '';

  const categoriesHtml = summary.expensesByCategory.length
    ? summary.expensesByCategory
        .map((cat) => {
          const pct = Math.round(cat.shareOfExpenses * 100);
          return `
            <div class="cat-row">
              <div class="cat-row-top">
                <span class="cat-name"><span>${cat.emoji}</span><span>${esc(cat.label)}</span></span>
                <span class="cat-amount tabular">${fmt(cat.amount)}<span class="cat-pct">${pct}%</span></span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width: ${pct}%; background-color: ${cat.color};"></div>
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="empty-state">Todavía no cargaste gastos en este mes.</div>';

  const recentHtml = recentTxs.length
    ? `<div class="tx-list">${recentTxs.map((tx) => renderTransactionRow(tx)).join('')}</div>`
    : '<div class="empty-state">Sin movimientos cargados este mes.</div>';

  mainEl.innerHTML = `
    ${onboardingHtml}
    ${backupReminderHtml}

    <section class="hero-card">
      <div class="hero-top">
        <span class="hero-label">Disponible para gastar</span>
        <span class="status-badge ${statusClass}">${statusText}</span>
      </div>
      <div class="hero-amount tabular ${summary.availableToSpend < 0 ? 'negative' : ''}">
        ${fmt(summary.availableToSpend)}
      </div>
      <div class="hero-meta-row">
        ${dailyPillHtml}
        <span class="hero-pill tabular">${summary.transactionCount} movimientos</span>
      </div>
      <div class="hero-hint">${heroHint}</div>
    </section>

    <section class="metric-grid">
      <div class="metric-card">
        <div class="metric-label"><span>Para guardar (Ahorro)</span></div>
        <div class="metric-value income tabular">${fmt(summary.actualSavings)}</div>
        <div class="metric-sub">${savingsSub}</div>
      </div>

      <button id="edit-cap-card-btn" class="metric-card tappable" type="button">
        <div class="metric-label">
          <span>Techo mensual</span>
          <span class="text-link-btn">${summary.hasCustomCap ? 'Mes' : 'Editar'}</span>
        </div>
        <div class="metric-value tabular">${summary.spendingCap > 0 ? fmt(summary.spendingCap) : 'Sin definir'}</div>
        <div class="metric-sub tabular">${fmt(summary.totalExpenses)} gastado</div>
        <div class="progress-track">
          <div class="progress-fill ${barTone}" style="width: ${pctUsed}%;"></div>
        </div>
      </button>
    </section>

    <section class="summary-strip">
      <div class="strip-item">
        <span class="metric-label">Ingresos del mes</span>
        <span class="metric-value income tabular">${fmt(summary.totalIncome)}</span>
      </div>
      <div class="strip-item">
        <span class="metric-label">Gastos del mes</span>
        <span class="metric-value expense tabular">${fmt(summary.totalExpenses)}</span>
      </div>
    </section>

    ${summary.monthInvestments > 0 ? `
      <button id="go-investments-btn" class="metric-card tappable" type="button">
        <div class="metric-label">
          <span>Invertido con plata de este mes</span>
          <span class="text-link-btn">Ver portafolio</span>
        </div>
        <div class="metric-value invest tabular">${fmt(summary.monthInvestments)}</div>
        <div class="metric-sub">Separado aparte: no cuenta como gasto ni como ahorro.</div>
      </button>
    ` : ''}

    ${debtsSummary.pendingCount > 0 ? `
      <button id="go-debts-btn" class="metric-card tappable" type="button">
        <div class="metric-label">
          <span>Deudas pendientes (${debtsSummary.pendingCount})</span>
          <span class="text-link-btn">Ver deudas</span>
        </div>
        <div class="metric-sub tabular">
          Me deben: <strong style="color: var(--income);">${fmt(debtsSummary.totalReceivablePending)}</strong>
          · Debo: <strong style="color: var(--expense);">${fmt(debtsSummary.totalPayablePending)}</strong>
        </div>
      </button>
    ` : ''}

    <section class="quick-actions">
      <button id="quick-expense-btn" class="btn btn-expense" type="button">+ Cargar gasto</button>
      <button id="quick-income-btn" class="btn btn-income" type="button">+ Cargar ingreso</button>
    </section>
    <button id="quick-invest-btn" class="btn btn-invest btn-block" type="button">+ Agregar inversión</button>

    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Gastos por categoría</h3>
      </div>
      <div class="cat-list">${categoriesHtml}</div>
    </section>

    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Últimos movimientos</h3>
        <button id="view-all-tx-btn" class="text-link-btn" type="button">Ver todos</button>
      </div>
      ${recentHtml}
    </section>
  `;
}

function getPreviousMonthRecurringToCopy() {
  const prevKey = shiftMonthKey(selectedMonth, -1);
  const prevRecurring = (state.transactions || []).filter(
    (tx) => tx.date.startsWith(`${prevKey}-`) && tx.recurring
  );
  if (!prevRecurring.length) return [];

  const currentTxs = (state.transactions || []).filter((tx) =>
    tx.date.startsWith(`${selectedMonth}-`)
  );

  return prevRecurring.filter((src) => {
    const alreadyExists = currentTxs.some(
      (cur) =>
        cur.type === src.type &&
        cur.category === src.category &&
        Math.abs(cur.amount - src.amount) < 0.01 &&
        (cur.note || '') === (src.note || '')
    );
    return !alreadyExists;
  });
}

function buildMovementsListHtml() {
  const copyCandidates = getPreviousMonthRecurringToCopy();
  const monthTxs = (state.transactions || [])
    .filter((tx) => tx.date.startsWith(`${selectedMonth}-`) && !(tx.type === 'investment' && tx.isPrior))
    .filter((tx) => (movementFilter === 'all' ? true : tx.type === movementFilter))
    .filter((tx) => {
      if (!movementSearch.trim()) return true;
      const q = movementSearch.trim().toLowerCase();
      const meta = getCategoryMeta(tx.type, tx.category);
      return (
        (tx.note || '').toLowerCase().includes(q) ||
        meta.label.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const groupsMap = new Map();
  for (const tx of monthTxs) {
    if (!groupsMap.has(tx.date)) groupsMap.set(tx.date, []);
    groupsMap.get(tx.date).push(tx);
  }

  const groupedHtml = monthTxs.length
    ? Array.from(groupsMap.entries())
        .map(
          ([dateStr, list]) => `
            <div class="tx-group">
              <div class="tx-date-header">${esc(formatDateGroupHeader(dateStr))}</div>
              <div class="tx-list">${list.map((tx) => renderTransactionRow(tx)).join('')}</div>
            </div>
          `
        )
        .join('')
    : `<div class="card empty-state">No hay movimientos que coincidan en ${esc(formatMonthLabel(selectedMonth))}.</div>`;

  const copyBtnHtml = copyCandidates.length
    ? `
      <button id="copy-recurring-btn" class="btn btn-secondary btn-block" type="button">
        Copiar ${copyCandidates.length} fijo${copyCandidates.length > 1 ? 's' : ''} del mes anterior
      </button>
    `
    : '';

  return `${copyBtnHtml}${groupedHtml}`;
}

function renderMovements() {
  mainEl.innerHTML = `
    <section class="quick-actions">
      <button id="quick-expense-btn" class="btn btn-expense" type="button">+ Cargar gasto</button>
      <button id="quick-income-btn" class="btn btn-income" type="button">+ Cargar ingreso</button>
    </section>
    <button id="quick-invest-btn" class="btn btn-invest btn-block" type="button">+ Agregar inversión</button>

    <section class="filter-bar">
      <div class="chip-row">
        <button type="button" class="chip ${movementFilter === 'all' ? 'active' : ''}" data-filter="all">Todos</button>
        <button type="button" class="chip ${movementFilter === 'expense' ? 'active' : ''}" data-filter="expense">Gastos</button>
        <button type="button" class="chip ${movementFilter === 'income' ? 'active' : ''}" data-filter="income">Ingresos</button>
        <button type="button" class="chip ${movementFilter === 'investment' ? 'active' : ''}" data-filter="investment">Inversiones</button>
      </div>
      <input
        id="movement-search-input"
        class="search-input"
        type="search"
        placeholder="Buscar por nota o categoría..."
        value="${esc(movementSearch)}"
      />
    </section>

    <div id="movements-results" class="form-stack">${buildMovementsListHtml()}</div>
  `;
}

function formatDateDMY(dateStr) {
  if (!isValidISODate(dateStr)) return '';
  return `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}/${dateStr.slice(0, 4)}`;
}

function renderDebtCard(debt) {
  const isReceivable = debt.direction === 'receivable';
  const dirLabel = isReceivable ? 'Me debe' : 'Le debo';
  const dateLabel = formatDateDMY(debt.date);
  const noteLine = debt.note ? `${esc(debt.note)} · ${esc(dateLabel)}` : esc(dateLabel);

  if (debt.status === 'settled') {
    const settledDate = formatDateDMY(debt.settledAt || debt.date);
    const settledText = isReceivable
      ? `Cobrada el ${settledDate}`
      : `Pagada el ${settledDate}`;
    return `
      <article class="debt-card settled">
        <div class="debt-card-top">
          <div class="debt-card-info">
            <div class="debt-person-row">
              <span class="debt-person">${esc(debt.person)}</span>
              <span class="debt-badge ${debt.direction}">${dirLabel}</span>
            </div>
            <div class="tx-meta">${esc(settledText)}${debt.note ? ` · ${esc(debt.note)}` : ''}</div>
          </div>
          <div class="debt-amount tabular ${debt.direction}">${fmt(debt.amount)}</div>
        </div>
        <div class="debt-card-actions">
          <button type="button" class="btn btn-secondary" data-unsettle-debt="${esc(debt.id)}">Deshacer</button>
          <button type="button" class="btn btn-danger-soft" data-remove-settled-debt="${esc(debt.id)}">Eliminar</button>
        </div>
      </article>
    `;
  }

  return `
    <article class="debt-card">
      <button type="button" class="debt-card-top" data-edit-debt="${esc(debt.id)}">
        <div class="debt-card-info">
          <div class="debt-person-row">
            <span class="debt-person">${esc(debt.person)}</span>
            <span class="debt-badge ${debt.direction}">${dirLabel}</span>
          </div>
          <div class="tx-meta">${noteLine}</div>
        </div>
        <div class="debt-amount tabular ${debt.direction}">${fmt(debt.amount)}</div>
      </button>
      <div class="debt-card-actions">
        <button
          type="button"
          class="btn ${isReceivable ? 'btn-income' : 'btn-expense'}"
          data-settle-debt="${esc(debt.id)}"
        >
          ${isReceivable ? '✓ Cobrada' : '✓ Pagada'}
        </button>
      </div>
    </article>
  `;
}

function renderDebts() {
  const debts = calculateDebtsSummary(state);

  let visibleDebts;
  if (debtFilter === 'receivable') visibleDebts = debts.pendingReceivables;
  else if (debtFilter === 'payable') visibleDebts = debts.pendingPayables;
  else if (debtFilter === 'settled') visibleDebts = debts.settledDebts;
  else visibleDebts = debts.pendingDebts;

  const netPrefix = debts.netPending > 0 ? '+ ' : '';
  const statusBadgeText =
    debts.pendingCount === 0
      ? 'Al día'
      : `${debts.pendingCount} pendiente${debts.pendingCount === 1 ? '' : 's'}`;
  const statusBadgeClass =
    debts.pendingCount === 0
      ? 'ok'
      : debts.netPending < 0
        ? 'danger'
        : 'neutral';

  const emptyMessage =
    debtFilter === 'settled'
      ? 'Todavía no marcaste ninguna deuda como cobrada o pagada.'
      : debtFilter === 'receivable'
        ? 'Nadie te debe plata en este momento.'
        : debtFilter === 'payable'
          ? 'No tenés deudas pendientes por pagar.'
          : 'No tenés deudas pendientes.';

  const listHtml = visibleDebts.length
    ? `<div class="debt-list">${visibleDebts.map(renderDebtCard).join('')}</div>`
    : `<div class="card empty-state">${emptyMessage}</div>`;

  mainEl.innerHTML = `
    <section class="hero-card debt-hero">
      <div class="hero-top">
        <span class="hero-label">Balance de deudas</span>
        <span class="status-badge ${statusBadgeClass}">${statusBadgeText}</span>
      </div>
      <div class="hero-amount tabular ${debts.netPending < 0 ? 'negative' : ''}">
        ${netPrefix}${fmt(debts.netPending)}
      </div>
      <div class="hero-meta-row">
        <span class="hero-pill tabular">Me deben: ${fmt(debts.totalReceivablePending)}</span>
        <span class="hero-pill tabular">Debo: ${fmt(debts.totalPayablePending)}</span>
      </div>
      <div class="hero-hint">
        Al marcar <strong>Cobrada</strong> se suma a tu plata del mes; al marcar <strong>Pagada</strong> se debita de tu disponible para gastar.
      </div>
    </section>

    <button id="quick-debt-btn" class="btn btn-primary btn-block" type="button">+ Agregar deuda</button>

    <section class="filter-bar">
      <div class="chip-row">
        <button type="button" class="chip ${debtFilter === 'pending' ? 'active' : ''}" data-debt-filter="pending">Pendientes (${debts.pendingCount})</button>
        <button type="button" class="chip ${debtFilter === 'receivable' ? 'active' : ''}" data-debt-filter="receivable">Me deben (${debts.pendingReceivables.length})</button>
        <button type="button" class="chip ${debtFilter === 'payable' ? 'active' : ''}" data-debt-filter="payable">Debo (${debts.pendingPayables.length})</button>
        <button type="button" class="chip ${debtFilter === 'settled' ? 'active' : ''}" data-debt-filter="settled">Saldadas (${debts.settledCount})</button>
      </div>
    </section>

    ${listHtml}
  `;
}

function renderInvestments() {
  const inv = calculateInvestmentsSummary(state);

  const byCatHtml = inv.byCategory.length
    ? inv.byCategory
        .map((cat) => {
          const pct = Math.round(cat.share * 100);
          return `
            <div class="cat-row">
              <div class="cat-row-top">
                <span class="cat-name"><span>${cat.emoji}</span><span>${esc(cat.label)}</span></span>
                <span class="cat-amount tabular">${fmt(cat.amount)}<span class="cat-pct">${pct}%</span></span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width: ${pct}%; background-color: ${cat.color};"></div>
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="empty-state">Todavía no cargaste inversiones.</div>';

  const listHtml = inv.investments.length
    ? `<div class="tx-list">${inv.investments.map((tx) => renderTransactionRow(tx, { showFullDate: true, rolloverPrior: true })).join('')}</div>`
    : '<div class="empty-state">Agregá tus inversiones previas o las que hagas con tus ingresos del mes.</div>';

  mainEl.innerHTML = `
    <section class="hero-card invest-hero">
      <div class="hero-top">
        <span class="hero-label">Total invertido</span>
        <span class="status-badge neutral">No se reinicia por mes</span>
      </div>
      <div class="hero-amount tabular">${fmt(inv.totalInvested)}</div>
      <div class="hero-meta-row">
        <span class="hero-pill tabular">Previas: ${fmt(inv.priorTotal)}</span>
        <span class="hero-pill tabular">Con ingresos (este mes): ${fmt(inv.monthlyTotal)}</span>
      </div>
      <div class="hero-hint">
        Portafolio acumulado total (${inv.count} ${inv.count === 1 ? 'inversión' : 'inversiones'}). Independiente del mes seleccionado.
      </div>
    </section>

    <button id="quick-invest-btn" class="btn btn-invest btn-block" type="button">+ Agregar inversión</button>

    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Distribución por tipo</h3>
      </div>
      <div class="cat-list">${byCatHtml}</div>
    </section>

    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Todas tus inversiones</h3>
      </div>
      ${listHtml}
    </section>
  `;
}

function renderSavings() {
  const summary = calculateMonthSummary(state, selectedMonth);
  const history = calculateSavingsHistory(state);

  const maxSaved = Math.max(1, ...history.months.map((m) => m.savedThisMonth));

  const historyHtml = history.months.length
    ? history.months
        .map((m) => {
          const barW = Math.round((m.savedThisMonth / maxSaved) * 100);
          return `
            <div class="history-row">
              <div class="history-top">
                <span class="history-month">${esc(m.label)}${m.isCurrent ? ' (Actual)' : m.isFuture ? ' (Proyectado)' : ''}</span>
                <span class="history-saved tabular">${fmt(m.savedThisMonth)}</span>
              </div>
              <div class="history-details tabular">
                <span>Ingresos: ${fmt(m.totalIncome)}</span>
                <span>·</span>
                <span>Gastos: ${fmt(m.totalExpenses)}</span>
                ${m.monthInvestments > 0 ? `<span>·</span><span>Invertido: ${fmt(m.monthInvestments)}</span>` : ''}
                <span>·</span>
                <span>Techo: ${m.spendingCap > 0 ? fmt(m.spendingCap) : '—'}</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width: ${barW}%;"></div>
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="empty-state">Todavía no hay historial para mostrar.</div>';

  const closedMonthBonus = summary.isPastMonth
    ? roundARS(Math.max(0, summary.netBalance - summary.actualSavings))
    : 0;

  mainEl.innerHTML = `
    <section class="hero-card">
      <div class="hero-top">
        <span class="hero-label">Ahorro acumulado total</span>
        <span class="status-badge ok">100% local</span>
      </div>
      <div class="hero-amount tabular">${fmt(history.cumulativeSavings)}</div>
      <div class="hero-hint">
        Suma de tu ahorro mes a mes (ingresos que superan tu techo menos cualquier exceso de gasto).
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Cálculo de ${esc(formatMonthLabel(selectedMonth))}</h3>
      </div>
      <div class="formula-box tabular">
        <div class="formula-line">
          <span>Ingresos del mes</span>
          <span>${fmt(summary.totalIncome)}</span>
        </div>
        ${summary.monthInvestments > 0 ? `
          <div class="formula-line" style="color: var(--invest);">
            <span>Invertido con plata del mes</span>
            <span>− ${fmt(summary.monthInvestments)}</span>
          </div>
        ` : ''}
        <div class="formula-line">
          <span>Techo de gasto</span>
          <span>− ${fmt(summary.spendingCap)}</span>
        </div>
        <div class="formula-line">
          <span>Ahorro base (sobre el techo)</span>
          <span>${fmt(summary.baseSavings)}</span>
        </div>
        ${summary.overspent > 0 ? `
          <div class="formula-line" style="color: var(--danger);">
            <span>Exceso sobre el techo</span>
            <span>− ${fmt(summary.overspent)}</span>
          </div>
        ` : ''}
        ${closedMonthBonus > 0 ? `
          <div class="formula-line" style="color: var(--income);">
            <span>Sobrante del techo (mes cerrado)</span>
            <span>+ ${fmt(closedMonthBonus)}</span>
          </div>
        ` : ''}
        <div class="formula-line total">
          <span>${summary.isPastMonth ? 'Total guardado en el mes' : 'Para guardar este mes'}</span>
          <span style="color: var(--income);">${fmt(summary.isPastMonth ? summary.netBalance : summary.actualSavings)}</span>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h3 class="card-title">Historial mensual</h3>
      </div>
      ${historyHtml}
    </section>
  `;
}

function renderSettings() {
  const defaultCap = Number(state.settings?.defaultSpendingCap || 0);
  const hasMonthOverride = Boolean(
    state.monthCaps && Object.prototype.hasOwnProperty.call(state.monthCaps, selectedMonth)
  );
  const currentMonthCap = getEffectiveMonthCap(state, selectedMonth);
  const theme = state.settings?.theme || 'auto';
  const backupStatus = getBackupReminderStatus(state.settings, state.transactions.length);
  let lastBackupLabel = 'Nunca';
  if (backupStatus.lastBackupAt) {
    const dt = new Date(backupStatus.lastBackupAt);
    const dateFmt = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
    const rel =
      backupStatus.daysSince === 0
        ? 'Hoy'
        : backupStatus.daysSince === 1
          ? 'Hace 1 día'
          : `Hace ${backupStatus.daysSince} días`;
    lastBackupLabel = `${rel} (${dateFmt})`;
  }

  mainEl.innerHTML = `
    <section class="privacy-banner">
      <strong>🔒 Privacidad total en tu dispositivo</strong><br />
      Tus ingresos, gastos y techos se guardan únicamente en la memoria local de este teléfono (<code>localStorage</code>). No hay servidores ni cuentas externas.
    </section>

    <section class="card settings-group">
      <div class="card-header" style="margin-bottom: 2px;">
        <h3 class="card-title">Techo de gasto mensual</h3>
      </div>
      <div>
        <label class="field-label" for="settings-default-cap">Techo predeterminado (todos los meses)</label>
        <div style="display: flex; gap: 8px;">
          <input
            id="settings-default-cap"
            class="text-input tabular"
            type="text"
            inputmode="decimal"
            placeholder="Ej: 600.000"
            value="${esc(formatInputARS(defaultCap))}"
          />
          <button id="save-default-cap-btn" class="btn btn-primary" type="button">Guardar</button>
        </div>
      </div>

      <div>
        <label class="field-label" for="settings-month-cap">
          Techo para ${esc(formatMonthLabel(selectedMonth))} ${hasMonthOverride ? '(personalizado)' : '(usa predeterminado)'}
        </label>
        <div style="display: flex; gap: 8px;">
          <input
            id="settings-month-cap"
            class="text-input tabular"
            type="text"
            inputmode="decimal"
            placeholder="Ej: 650.000"
            value="${esc(formatInputARS(currentMonthCap))}"
          />
          <button id="save-month-cap-btn" class="btn btn-secondary" type="button">Aplicar</button>
        </div>
        ${hasMonthOverride ? `
          <button id="clear-month-cap-btn" class="text-link-btn" style="margin-top: 8px;" type="button">
            Quitar ajuste de este mes y volver al predeterminado
          </button>
        ` : ''}
      </div>
    </section>

    <section class="card settings-group">
      <h3 class="card-title">Apariencia</h3>
      <div class="segmented" role="group" aria-label="Tema">
        <button type="button" class="segmented-btn ${theme === 'auto' ? 'active' : ''}" data-theme-choice="auto">Auto</button>
        <button type="button" class="segmented-btn ${theme === 'light' ? 'active' : ''}" data-theme-choice="light">Claro</button>
        <button type="button" class="segmented-btn ${theme === 'dark' ? 'active' : ''}" data-theme-choice="dark">Oscuro</button>
      </div>
    </section>

    <section class="card settings-group">
      <h3 class="card-title">Respaldo y datos locales</h3>
      <p class="card-subtitle">
        Último respaldo: <strong>${esc(lastBackupLabel)}</strong>.<br />
        Al guardar <code>${BACKUP_FILENAME}</code> en Archivos o Google Drive, elegí <strong>Reemplazar</strong> para mantener siempre una sola copia actualizada.
      </p>
      <label class="checkbox-row">
        <input id="weekly-backup-toggle" type="checkbox" ${backupStatus.enabled ? 'checked' : ''} />
        <span>Recordarme hacer respaldo cada 7 días</span>
      </label>
      <button id="export-json-btn" class="btn btn-primary btn-block" type="button">Guardar / Compartir respaldo (JSON)</button>
      <button id="import-json-btn" class="btn btn-secondary btn-block" type="button">Importar respaldo (JSON)</button>
      <input id="import-json-file" class="hidden" type="file" accept=".json,application/json" />
      <button id="export-csv-btn" class="btn btn-secondary btn-block" type="button">Exportar movimientos (Excel CSV)</button>
    </section>

    <section class="card settings-group">
      <h3 class="card-title">Zona de peligro</h3>
      <button id="clear-all-btn" class="btn btn-danger-soft btn-block" type="button">
        ${pendingClearConfirm ? 'Tocá de nuevo para confirmar borrado total' : 'Borrar todos los datos'}
      </button>
    </section>
  `;
}

function render() {
  applyThemeAndPrivacy();
  currentMonthBtn.textContent = formatMonthLabel(selectedMonth);
  if (monthNavEl) {
    monthNavEl.classList.toggle('dimmed', activeTab === 'investments' || activeTab === 'debts');
  }

  tabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === activeTab);
  });

  if (activeTab === 'home') renderHome();
  else if (activeTab === 'movements') renderMovements();
  else if (activeTab === 'debts') renderDebts();
  else if (activeTab === 'investments') renderInvestments();
  else if (activeTab === 'savings') renderSavings();
  else renderSettings();
}

// ---------- Modal Helpers ----------

function renderTxCategories() {
  const list =
    modalTxType === 'income'
      ? INCOME_CATEGORIES
      : modalTxType === 'investment'
        ? INVESTMENT_CATEGORIES
        : EXPENSE_CATEGORIES;
  if (!list.some((c) => c.id === modalTxCategory)) {
    modalTxCategory = list[0].id;
  }

  txCategoryGrid.innerHTML = list
    .map(
      (cat) => `
        <button
          type="button"
          class="cat-option ${cat.id === modalTxCategory ? 'active' : ''}"
          data-cat-id="${esc(cat.id)}"
        >
          <span>${cat.emoji}</span>
          <span>${esc(cat.label)}</span>
        </button>
      `
    )
    .join('');
}

function updateInvOriginUI() {
  const isInv = modalTxType === 'investment';
  txInvOriginGroup.classList.toggle('hidden', !isInv);
  txInvOriginBtns.forEach((btn) => {
    const isPriorBtn = btn.dataset.invOrigin === 'prior';
    btn.classList.toggle('active', isPriorBtn === modalInvIsPrior);
  });
  txInvOriginHint.textContent = modalInvIsPrior
    ? 'Ya existía antes: se suma a tu portafolio sin descontar plata del disponible de este mes.'
    : 'Descuenta del dinero disponible de este mes (no cuenta como gasto ni como ahorro).';
  txRecurringWrap.classList.toggle('hidden', isInv && modalInvIsPrior);
}

function updateTxTypeButtons() {
  txTypeBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.txType === modalTxType);
  });
  const btnTone =
    modalTxType === 'income'
      ? 'btn-income'
      : modalTxType === 'investment'
        ? 'btn-invest'
        : 'btn-expense';
  txSubmitBtn.className = `btn btn-block ${btnTone}`;
  txSubmitBtn.textContent =
    modalTxType === 'investment'
      ? editingTxId
        ? 'Guardar inversión'
        : 'Agregar inversión'
      : 'Guardar movimiento';
  updateInvOriginUI();
}

function syncModalLock() {
  const txOpen = txModal.classList.contains('open');
  const capOpen = capModal.classList.contains('open');
  const debtOpen = debtModal.classList.contains('open');

  txModal.inert = !txOpen;
  txModal.setAttribute('aria-hidden', String(!txOpen));
  capModal.inert = !capOpen;
  capModal.setAttribute('aria-hidden', String(!capOpen));
  debtModal.inert = !debtOpen;
  debtModal.setAttribute('aria-hidden', String(!debtOpen));

  document.body.style.overflow = txOpen || capOpen || debtOpen ? 'hidden' : '';
}

function openTxModal({ mode = 'create', type = 'expense', tx = null } = {}) {
  txFormError.textContent = '';

  if (mode === 'edit' && tx) {
    editingTxId = tx.id;
    modalTxType = tx.type;
    modalTxCategory = tx.category;
    modalInvIsPrior = tx.type === 'investment' ? Boolean(tx.isPrior) : false;
    txModalTitle.textContent = tx.type === 'investment' ? 'Editar inversión' : 'Editar movimiento';
    txAmountInput.value = formatInputARS(tx.amount);
    txDateInput.value = tx.date;
    txNoteInput.value = tx.note || '';
    txRecurringInput.checked = Boolean(tx.recurring);
    txDeleteBtn.classList.remove('hidden');
  } else {
    editingTxId = null;
    modalTxType = type;
    modalInvIsPrior = false;
    const defaultCats =
      type === 'income'
        ? INCOME_CATEGORIES
        : type === 'investment'
          ? INVESTMENT_CATEGORIES
          : EXPENSE_CATEGORIES;
    modalTxCategory = defaultCats[0].id;
    txModalTitle.textContent =
      type === 'income'
        ? 'Nuevo ingreso'
        : type === 'investment'
          ? 'Nueva inversión'
          : 'Nuevo gasto';

    const today = new Date();
    const todayKey = getMonthKey(today);
    txDateInput.value =
      type === 'investment' || selectedMonth === todayKey
        ? getLocalDateISO(today)
        : `${selectedMonth}-01`;

    txAmountInput.value = '';
    txNoteInput.value = '';
    txRecurringInput.checked = false;
    txDeleteBtn.classList.add('hidden');
  }

  updateTxTypeButtons();
  renderTxCategories();
  txModal.classList.add('open');
  syncModalLock();
  setTimeout(() => txAmountInput.focus(), 120);
}

function closeTxModal() {
  if (!txModal.classList.contains('open')) return;
  txModal.classList.remove('open');
  syncModalLock();
}

function openCapModal() {
  capFormError.textContent = '';
  const hasOverride = Boolean(
    state.monthCaps && Object.prototype.hasOwnProperty.call(state.monthCaps, selectedMonth)
  );
  modalCapScope = hasOverride ? 'month' : 'default';

  capScopeBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.capScope === modalCapScope);
  });

  const currentVal = getEffectiveMonthCap(state, selectedMonth);
  capAmountInput.value = formatInputARS(currentVal);
  capResetMonthBtn.classList.toggle('hidden', !hasOverride);

  capModal.classList.add('open');
  syncModalLock();
  setTimeout(() => capAmountInput.focus(), 120);
}

function closeCapModal() {
  if (!capModal.classList.contains('open')) return;
  capModal.classList.remove('open');
  syncModalLock();
}

function updateDebtDirUI() {
  const isReceivable = modalDebtDir === 'receivable';
  debtDirBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.debtDir === modalDebtDir);
  });
  debtDirHint.innerHTML = isReceivable
    ? 'Cuando la marques como <strong>Cobrada</strong>, se sumará a tu dinero del mes.'
    : 'Cuando la marques como <strong>Pagada</strong>, se debitará de tu disponible para gastar.';
  debtSubmitBtn.className = `btn btn-block ${isReceivable ? 'btn-income' : 'btn-expense'}`;
  debtSubmitBtn.textContent = editingDebtId ? 'Guardar cambios' : 'Guardar deuda';
}

function openDebtModal({ mode = 'create', debt = null } = {}) {
  debtFormError.textContent = '';

  if (mode === 'edit' && debt) {
    editingDebtId = debt.id;
    modalDebtDir = debt.direction;
    debtModalTitle.textContent = 'Editar deuda';
    debtPersonInput.value = debt.person;
    debtAmountInput.value = formatInputARS(debt.amount);
    debtDateInput.value = debt.date;
    debtNoteInput.value = debt.note || '';
    debtDeleteBtn.classList.remove('hidden');
  } else {
    editingDebtId = null;
    modalDebtDir = debtFilter === 'payable' ? 'payable' : 'receivable';
    debtModalTitle.textContent = 'Nueva deuda';
    debtPersonInput.value = '';
    debtAmountInput.value = '';
    debtDateInput.value = getLocalDateISO(new Date());
    debtNoteInput.value = '';
    debtDeleteBtn.classList.add('hidden');
  }

  updateDebtDirUI();
  debtModal.classList.add('open');
  syncModalLock();
  setTimeout(() => debtPersonInput.focus(), 120);
}

function closeDebtModal() {
  if (!debtModal.classList.contains('open')) return;
  debtModal.classList.remove('open');
  syncModalLock();
}

function settleDebt(debtId) {
  const debt = (state.debts || []).find((d) => d.id === debtId);
  if (!debt || debt.status === 'settled') return;

  const isReceivable = debt.direction === 'receivable';
  const todayISO = getLocalDateISO(new Date());
  const txId = generateId();
  const notePrefix = isReceivable ? 'Cobro deuda' : 'Pago deuda';
  const txNote = `${notePrefix}: ${debt.person}${debt.note ? ` — ${debt.note}` : ''}`.slice(0, 140);

  state.transactions.push({
    id: txId,
    type: isReceivable ? 'income' : 'expense',
    amount: debt.amount,
    category: isReceivable ? 'deuda_cobrada' : 'deuda_pagada',
    note: txNote,
    date: todayISO,
    recurring: false,
    isPrior: false,
    createdAt: new Date().toISOString(),
  });

  debt.status = 'settled';
  debt.settledAt = todayISO;
  debt.settledTxId = txId;

  persistAndRender(
    isReceivable
      ? `Cobrada: +${fmt(debt.amount)} sumado a tu plata`
      : `Pagada: −${fmt(debt.amount)} debitado de tu disponible`
  );
}

function unsettleDebt(debtId) {
  const debt = (state.debts || []).find((d) => d.id === debtId);
  if (!debt || debt.status !== 'settled') return;

  if (debt.settledTxId) {
    state.transactions = state.transactions.filter((t) => t.id !== debt.settledTxId);
  }
  debt.status = 'pending';
  debt.settledAt = null;
  debt.settledTxId = null;

  persistAndRender('Deuda reabierta y movimiento revertido');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareOrDownloadBackup() {
  const json = exportBackupJSON(state);
  const isMobile =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

  if (
    isMobile &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const file = new File([json], BACKUP_FILENAME, { type: 'application/json' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Respaldo Mi Plata',
          text: 'Guardalo en Archivos o Google Drive y elegí Reemplazar para actualizar tu copia.',
        });
        state.settings.lastBackupAt = new Date().toISOString();
        state.settings.backupSnoozedUntil = null;
        persistAndRender('Respaldo semanal registrado');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return;
      }
    }
  }

  downloadFile(BACKUP_FILENAME, json, 'application/json');
  state.settings.lastBackupAt = new Date().toISOString();
  state.settings.backupSnoozedUntil = null;
  persistAndRender(`Respaldo ${BACKUP_FILENAME} descargado`);
}

// ---------- Global Event Wiring ----------

prevMonthBtn.addEventListener('click', () => {
  selectedMonth = shiftMonthKey(selectedMonth, -1);
  render();
});

nextMonthBtn.addEventListener('click', () => {
  selectedMonth = shiftMonthKey(selectedMonth, 1);
  render();
});

currentMonthBtn.addEventListener('click', () => {
  const nowKey = getMonthKey(new Date());
  if (selectedMonth !== nowKey) {
    selectedMonth = nowKey;
    render();
    showToast(`Volviste a ${formatMonthLabel(nowKey)}`);
  }
});

privacyToggleBtn.addEventListener('click', () => {
  state.settings.privacyMode = !state.settings.privacyMode;
  persistAndRender();
});

tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    pendingClearConfirm = false;
    render();
  });
});

// Delegated clicks inside main-content
mainEl.addEventListener('click', (e) => {
  const target = e.target.closest('button, [data-edit-tx]');
  if (!target) return;

  if (target.id === 'quick-expense-btn') {
    openTxModal({ mode: 'create', type: 'expense' });
    return;
  }
  if (target.id === 'quick-income-btn') {
    openTxModal({ mode: 'create', type: 'income' });
    return;
  }
  if (target.id === 'quick-invest-btn') {
    openTxModal({ mode: 'create', type: 'investment' });
    return;
  }
  if (target.id === 'go-investments-btn') {
    activeTab = 'investments';
    render();
    return;
  }
  if (target.id === 'go-debts-btn') {
    activeTab = 'debts';
    render();
    return;
  }
  if (target.id === 'quick-debt-btn') {
    openDebtModal({ mode: 'create' });
    return;
  }
  if (target.dataset.debtFilter) {
    debtFilter = target.dataset.debtFilter;
    render();
    return;
  }
  if (target.dataset.editDebt) {
    const debt = (state.debts || []).find((d) => d.id === target.dataset.editDebt);
    if (debt && debt.status !== 'settled') openDebtModal({ mode: 'edit', debt });
    return;
  }
  if (target.dataset.settleDebt) {
    settleDebt(target.dataset.settleDebt);
    return;
  }
  if (target.dataset.unsettleDebt) {
    unsettleDebt(target.dataset.unsettleDebt);
    return;
  }
  if (target.dataset.removeSettledDebt) {
    state.debts = (state.debts || []).filter((d) => d.id !== target.dataset.removeSettledDebt);
    persistAndRender('Deuda eliminada del historial');
    return;
  }
  if (target.id === 'onboarding-cap-btn' || target.id === 'edit-cap-card-btn') {
    openCapModal();
    return;
  }
  if (target.id === 'view-all-tx-btn') {
    activeTab = 'movements';
    render();
    return;
  }
  if (target.dataset.editTx) {
    const tx = state.transactions.find((t) => t.id === target.dataset.editTx);
    if (tx) openTxModal({ mode: 'edit', tx });
    return;
  }
  if (target.dataset.filter) {
    movementFilter = target.dataset.filter;
    render();
    return;
  }
  if (target.id === 'copy-recurring-btn') {
    const candidates = getPreviousMonthRecurringToCopy();
    if (!candidates.length) return;
    const [y, m] = selectedMonth.split('-').map(Number);
    const maxDay = new Date(y, m, 0).getDate();
    for (const src of candidates) {
      const srcDay = Math.min(maxDay, Number(src.date.slice(8, 10)) || 1);
      const newDate = `${selectedMonth}-${String(srcDay).padStart(2, '0')}`;
      state.transactions.push({
        ...src,
        id: generateId(),
        date: newDate,
        createdAt: new Date().toISOString(),
      });
    }
    persistAndRender(`Se copiaron ${candidates.length} movimientos fijos`);
    return;
  }
  if (target.id === 'save-default-cap-btn') {
    const input = document.getElementById('settings-default-cap');
    const val = parseARSAmount(input.value);
    if (!Number.isFinite(val)) {
      showToast('Ingresá un monto válido mayor a 0');
      return;
    }
    state.settings.defaultSpendingCap = val;
    persistAndRender('Techo predeterminado guardado');
    return;
  }
  if (target.id === 'save-month-cap-btn') {
    const input = document.getElementById('settings-month-cap');
    const val = parseARSAmount(input.value);
    if (!Number.isFinite(val)) {
      showToast('Ingresá un monto válido mayor a 0');
      return;
    }
    state.monthCaps[selectedMonth] = val;
    persistAndRender(`Techo guardado para ${formatMonthLabel(selectedMonth)}`);
    return;
  }
  if (target.id === 'clear-month-cap-btn') {
    delete state.monthCaps[selectedMonth];
    persistAndRender('Se volvió al techo predeterminado');
    return;
  }
  if (target.dataset.themeChoice) {
    state.settings.theme = target.dataset.themeChoice;
    persistAndRender();
    return;
  }
  if (target.id === 'export-json-btn' || target.id === 'backup-now-btn') {
    shareOrDownloadBackup();
    return;
  }
  if (target.id === 'backup-snooze-btn') {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    state.settings.backupSnoozedUntil = tomorrow.toISOString();
    persistAndRender('Te lo recordamos mañana');
    return;
  }
  if (target.id === 'import-json-btn') {
    const fileInput = document.getElementById('import-json-file');
    if (fileInput) fileInput.click();
    return;
  }
  if (target.id === 'export-csv-btn') {
    const csv = exportTransactionsCSV(state);
    downloadFile(`mi-plata-movimientos-${getLocalDateISO()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Archivo CSV exportado');
    return;
  }
  if (target.id === 'clear-all-btn') {
    if (!pendingClearConfirm) {
      pendingClearConfirm = true;
      render();
      if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
      clearConfirmTimer = setTimeout(() => {
        pendingClearConfirm = false;
        if (activeTab === 'settings') render();
      }, 4000);
    } else {
      pendingClearConfirm = false;
      state = createDefaultState();
      selectedMonth = getMonthKey(new Date());
      persistAndRender('Todos los datos locales fueron borrados');
    }
  }
});

mainEl.addEventListener('input', (e) => {
  if (e.target.id === 'movement-search-input') {
    movementSearch = e.target.value;
    const resultsEl = document.getElementById('movements-results');
    if (resultsEl) {
      resultsEl.innerHTML = buildMovementsListHtml();
    }
  }
});

mainEl.addEventListener('change', async (e) => {
  if (e.target.id === 'weekly-backup-toggle') {
    state.settings.weeklyBackupReminder = e.target.checked;
    if (e.target.checked) {
      state.settings.backupSnoozedUntil = null;
    }
    persistAndRender(
      e.target.checked ? 'Recordatorio semanal activado' : 'Recordatorio semanal desactivado'
    );
    return;
  }
  if (e.target.id === 'import-json-file') {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      state = parseAndValidateBackup(text);
      persistAndRender('Respaldo importado con éxito');
    } catch (err) {
      showToast(err.message || 'No se pudo importar el respaldo');
    } finally {
      e.target.value = '';
    }
  }
});

// Transaction Modal Events
txModalClose.addEventListener('click', closeTxModal);
txModal.addEventListener('click', (e) => {
  if (e.target === txModal) closeTxModal();
});

txTypeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modalTxType = btn.dataset.txType;
    if (!editingTxId) {
      txModalTitle.textContent =
        modalTxType === 'income'
          ? 'Nuevo ingreso'
          : modalTxType === 'investment'
            ? 'Nueva inversión'
            : 'Nuevo gasto';
    }
    updateTxTypeButtons();
    renderTxCategories();
  });
});

txInvOriginBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modalInvIsPrior = btn.dataset.invOrigin === 'prior';
    updateInvOriginUI();
  });
});

txCategoryGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cat-id]');
  if (!btn) return;
  modalTxCategory = btn.dataset.catId;
  renderTxCategories();
});

txModal.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-add-amount]');
  if (!chip) return;
  const delta = Number(chip.dataset.addAmount);
  const current = parseARSAmount(txAmountInput.value);
  const next = (Number.isFinite(current) ? current : 0) + delta;
  txAmountInput.value = formatInputARS(next);
});

txForm.addEventListener('submit', (e) => {
  e.preventDefault();
  txFormError.textContent = '';

  const amount = parseARSAmount(txAmountInput.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    txFormError.textContent = 'Ingresá un monto válido mayor a 0.';
    txAmountInput.focus();
    return;
  }

  const date = txDateInput.value;
  if (!isValidISODate(date)) {
    txFormError.textContent = 'Elegí una fecha calendario válida.';
    return;
  }

  const note = txNoteInput.value.trim();
  const isPrior = modalTxType === 'investment' ? modalInvIsPrior : false;
  const recurring = modalTxType === 'investment' && isPrior ? false : txRecurringInput.checked;

  let toastMsg;
  if (editingTxId) {
    const idx = state.transactions.findIndex((t) => t.id === editingTxId);
    if (idx !== -1) {
      state.transactions[idx] = {
        ...state.transactions[idx],
        type: modalTxType,
        amount,
        category: modalTxCategory,
        date,
        note,
        recurring,
        isPrior,
      };
    }
    toastMsg = modalTxType === 'investment' ? 'Inversión actualizada' : 'Movimiento actualizado';
  } else {
    state.transactions.push({
      id: generateId(),
      type: modalTxType,
      amount,
      category: modalTxCategory,
      date,
      note,
      recurring,
      isPrior,
      createdAt: new Date().toISOString(),
    });
    toastMsg =
      modalTxType === 'income'
        ? 'Ingreso guardado'
        : modalTxType === 'investment'
          ? isPrior
            ? 'Inversión previa agregada'
            : 'Inversión del mes agregada'
          : 'Gasto guardado';
  }

  if (activeTab !== 'investments' && !(modalTxType === 'investment' && isPrior)) {
    selectedMonth = date.slice(0, 7);
  }
  closeTxModal();
  persistAndRender(toastMsg);
});

txDeleteBtn.addEventListener('click', () => {
  if (!editingTxId) return;
  state.transactions = state.transactions.filter((t) => t.id !== editingTxId);
  closeTxModal();
  persistAndRender('Movimiento eliminado');
});

// Cap Modal Events
capModalClose.addEventListener('click', closeCapModal);
capModal.addEventListener('click', (e) => {
  if (e.target === capModal) closeCapModal();
});

capScopeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modalCapScope = btn.dataset.capScope;
    capScopeBtns.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

capModal.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-cap-add]');
  if (!chip) return;
  const delta = Number(chip.dataset.capAdd);
  const current = parseARSAmount(capAmountInput.value);
  const next = (Number.isFinite(current) ? current : 0) + delta;
  capAmountInput.value = formatInputARS(next);
});

capForm.addEventListener('submit', (e) => {
  e.preventDefault();
  capFormError.textContent = '';

  const amount = parseARSAmount(capAmountInput.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    capFormError.textContent = 'Ingresá un techo mensual válido mayor a 0.';
    capAmountInput.focus();
    return;
  }

  let toastMsg;
  if (modalCapScope === 'month') {
    state.monthCaps[selectedMonth] = amount;
    toastMsg = `Techo guardado para ${formatMonthLabel(selectedMonth)}`;
  } else {
    state.settings.defaultSpendingCap = amount;
    if (state.monthCaps && Object.prototype.hasOwnProperty.call(state.monthCaps, selectedMonth)) {
      delete state.monthCaps[selectedMonth];
    }
    toastMsg = 'Techo predeterminado guardado';
  }

  closeCapModal();
  persistAndRender(toastMsg);
});

capResetMonthBtn.addEventListener('click', () => {
  if (state.monthCaps) {
    delete state.monthCaps[selectedMonth];
  }
  closeCapModal();
  persistAndRender('Se restauró el techo predeterminado para este mes');
});

// Debt Modal Events
debtModalClose.addEventListener('click', closeDebtModal);
debtModal.addEventListener('click', (e) => {
  if (e.target === debtModal) closeDebtModal();
});

debtDirBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modalDebtDir = btn.dataset.debtDir;
    updateDebtDirUI();
  });
});

debtModal.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-debt-add]');
  if (!chip) return;
  const delta = Number(chip.dataset.debtAdd);
  const current = parseARSAmount(debtAmountInput.value);
  const next = (Number.isFinite(current) ? current : 0) + delta;
  debtAmountInput.value = formatInputARS(next);
});

debtForm.addEventListener('submit', (e) => {
  e.preventDefault();
  debtFormError.textContent = '';

  const person = debtPersonInput.value.trim();
  if (!person) {
    debtFormError.textContent = 'Ingresá el nombre de la persona.';
    debtPersonInput.focus();
    return;
  }

  const amount = parseARSAmount(debtAmountInput.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    debtFormError.textContent = 'Ingresá un monto válido mayor a 0.';
    debtAmountInput.focus();
    return;
  }

  const date = debtDateInput.value;
  if (!isValidISODate(date)) {
    debtFormError.textContent = 'Elegí una fecha calendario válida.';
    return;
  }

  const note = debtNoteInput.value.trim();
  if (!Array.isArray(state.debts)) state.debts = [];

  let toastMsg;
  if (editingDebtId) {
    const idx = state.debts.findIndex((d) => d.id === editingDebtId);
    if (idx !== -1) {
      state.debts[idx] = {
        ...state.debts[idx],
        direction: modalDebtDir,
        person,
        amount,
        date,
        note,
      };
    }
    toastMsg = 'Deuda actualizada';
  } else {
    state.debts.push({
      id: generateId(),
      direction: modalDebtDir,
      person,
      amount,
      date,
      note,
      status: 'pending',
      settledAt: null,
      settledTxId: null,
      createdAt: new Date().toISOString(),
    });
    toastMsg = modalDebtDir === 'receivable' ? 'Deuda a tu favor guardada' : 'Deuda por pagar guardada';
  }

  if (debtFilter === 'settled') {
    debtFilter = 'pending';
  }
  closeDebtModal();
  persistAndRender(toastMsg);
});

debtDeleteBtn.addEventListener('click', () => {
  if (!editingDebtId) return;
  state.debts = (state.debts || []).filter((d) => d.id !== editingDebtId);
  closeDebtModal();
  persistAndRender('Deuda eliminada');
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeTxModal();
    closeCapModal();
    closeDebtModal();
  }
});

colorSchemeMql.addEventListener('change', () => {
  if ((state.settings?.theme || 'auto') === 'auto') {
    applyThemeAndPrivacy();
  }
});

// Service Worker registration
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignored cleanly when opened via file:// or non-HTTPS origin
    });
  });
}

// Refresh daily calculations and handle month rollover when returning to the app
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const nowMonth = getMonthKey(new Date());
    if (nowMonth !== lastKnownTodayMonth) {
      if (selectedMonth === lastKnownTodayMonth) {
        selectedMonth = nowMonth;
      }
      lastKnownTodayMonth = nowMonth;
    }
    render();
  }
});

syncModalLock();
render();
