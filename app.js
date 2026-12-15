import * as C from './calc.js';
import { Session, hasVault, readVault, wipe, emptyData } from './store.js';

const PIN_LEN = 6;
const LOCK_AFTER_MS = 60 * 1000;

const app = document.getElementById('app');
const sheetRoot = document.getElementById('sheet-root');

let session = null;
let data = null;
let tab = 'home';
let cursor = C.monthKey(new Date());
let hiddenAt = 0;

// ---------- Hilfen ----------
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const fmt = c => eur.format(c / 100);
const fmtShort = c => eur.format(Math.round(c / 100)).replace(/,00\s/, ' ');
const monthLong = key => C.parseDate(key + '-01').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const monthShort = key => key ? C.parseDate(key + '-01').toLocaleDateString('de-DE', { month: 'short', year: 'numeric' }) : '–';
const dateDE = iso => C.parseDate(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const todayISO = () => C.toISO(new Date());
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const h = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function parseMoney(s) {
  s = String(s).trim().replace(/[€\s]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const v = Number(s);
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : NaN;
}
const moneyInput = c => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

const I = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5h4v5"/></svg>',
  office: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/></svg>',
  load: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 17v3h16v-3"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
};

// ---------- Speichern ----------
async function persist() {
  try {
    await session.save(data);
  } catch (e) {
    alert('Speichern fehlgeschlagen. Die letzte Änderung ist nicht gesichert.\n\nBitte eine Sicherung speichern und die App neu öffnen.\n\n' + (e?.message || e));
    throw e;
  }
}

// ---------- Sperrbildschirm ----------
const lockState = { mode: 'unlock', pin: '', first: '', msg: '', err: false, busy: false };

function lockoutLeft() {
  const until = Number(localStorage.getItem('rp.until') || 0);
  return Math.max(0, until - Date.now());
}

function registerFail() {
  const fails = Number(localStorage.getItem('rp.fails') || 0) + 1;
  localStorage.setItem('rp.fails', fails);
  if (fails >= 5) {
    const wait = Math.min(15 * 60, 30 * 2 ** (fails - 5)) * 1000;
    localStorage.setItem('rp.until', Date.now() + wait);
  }
  return fails;
}

function lock() {
  session = null;
  data = null;
  closeSheet();
  Object.assign(lockState, { mode: hasVault() ? 'unlock' : 'welcome', pin: '', first: '', msg: '', err: false });
  renderLock();
}

function renderLock() {
  const s = lockState;
  if (s.mode === 'welcome') {
    app.innerHTML = `
      <div class="lock">
        <img class="lock-logo" src="icons/icon-180.png" alt="">
        <h1>Ratenplaner</h1>
        <p style="min-height:0;margin-bottom:8px">Übersicht über alle Kaufpreis-Raten deiner Objekte.</p>
        <div class="card" style="max-width:340px;margin-top:16px">
          <div class="stack small">
            <div>🔒 Deine Daten bleiben nur auf diesem Gerät und werden mit deiner PIN verschlüsselt.</div>
            <div>⚠️ Ohne PIN kommt niemand an die Daten, auch du nicht. Vergisst du die PIN, hilft nur eine Sicherung.</div>
          </div>
        </div>
        <button class="btn" style="max-width:340px" data-act="start-setup">PIN festlegen</button>
      </div>`;
    return;
  }
  const titles = { unlock: 'PIN eingeben', setup1: 'Neue PIN (6 Ziffern)', setup2: 'PIN wiederholen' };
  const wait = lockoutLeft();
  const msg = wait ? `Zu viele Fehlversuche. Warte ${Math.ceil(wait / 1000)} s.` : s.msg;
  app.innerHTML = `
    <div class="lock">
      <img class="lock-logo" src="icons/icon-180.png" alt="">
      <h1>${titles[s.mode]}</h1>
      <p class="${s.err || wait ? 'err' : ''}">${h(msg)}</p>
      <div class="dots" id="dots">${Array.from({ length: PIN_LEN }, (_, i) => `<i class="${i < s.pin.length ? 'on' : ''}"></i>`).join('')}</div>
      <div class="pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-digit="${n}" aria-label="${n}">${n}</button>`).join('')}
        <button class="ghost" data-act="${s.mode === 'unlock' ? '' : 'cancel-setup'}">${s.mode === 'unlock' ? '' : 'Abbrechen'}</button>
        <button data-digit="0" aria-label="0">0</button>
        <button class="ghost" data-act="backspace" aria-label="Löschen">⌫</button>
      </div>
      ${s.mode === 'unlock' ? '<button class="link" data-act="forgot">PIN vergessen?</button>' : ''}
    </div>`;
  if (wait) setTimeout(() => { if (!session && lockoutLeft() <= 0) renderLock(); else if (!session) renderLock(); }, 1000);
}

async function pinComplete() {
  const s = lockState;
  if (s.mode === 'setup1') {
    Object.assign(s, { first: s.pin, pin: '', mode: 'setup2', msg: '', err: false });
    return renderLock();
  }
  if (s.mode === 'setup2') {
    if (s.pin !== s.first) {
      Object.assign(s, { pin: '', first: '', mode: 'setup1', msg: 'Die PINs waren verschieden. Nochmal.', err: true });
      renderLock();
      return shake();
    }
    s.busy = true;
    session = await Session.create(s.pin);
    data = emptyData();
    await persist();
    s.busy = false;
    s.pin = '';
    return renderMain();
  }
  // Entsperren
  if (lockoutLeft()) { s.pin = ''; return renderLock(); }
  s.busy = true;
  s.msg = 'Prüfe …';
  s.err = false;
  renderLock();
  try {
    const vault = readVault();
    if (!vault) { s.busy = false; return lock(); }
    const res = await Session.unlock(vault, s.pin);
    session = res.session;
    data = res.data;
    localStorage.removeItem('rp.fails');
    localStorage.removeItem('rp.until');
    s.busy = false;
    s.pin = '';
    renderMain();
  } catch {
    const fails = registerFail();
    Object.assign(s, { pin: '', busy: false, err: true, msg: fails >= 5 ? '' : `Falsche PIN. Noch ${5 - fails} Versuche bis zur Wartezeit.` });
    renderLock();
    shake();
  }
}

function shake() {
  const d = document.getElementById('dots');
  if (d) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
}

function onLockClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const s = lockState;
  if (s.busy) return;
  if (b.dataset.digit !== undefined) {
    if (lockoutLeft() && s.mode === 'unlock') return;
    if (s.pin.length >= PIN_LEN) return;
    s.pin += b.dataset.digit;
    s.msg = '';
    s.err = false;
    renderLock();
    if (s.pin.length === PIN_LEN) setTimeout(pinComplete, 120);
    return;
  }
  const act = b.dataset.act;
  if (act === 'backspace') { s.pin = s.pin.slice(0, -1); renderLock(); }
  if (act === 'start-setup') { Object.assign(s, { mode: 'setup1', pin: '', msg: 'Merk sie dir gut. Ohne PIN sind die Daten nicht lesbar.' }); renderLock(); }
  if (act === 'cancel-setup') { Object.assign(s, { mode: 'welcome', pin: '', first: '' }); renderLock(); }
  if (act === 'forgot') {
    if (confirm('Die PIN lässt sich nicht wiederherstellen.\n\nDu kannst nur alle Daten löschen und neu anfangen. Danach kannst du eine Sicherung laden, wenn du eine hast (mit deren PIN).\n\nAlle Daten auf diesem Gerät löschen?')) {
      if (confirm('Wirklich alles löschen? Das lässt sich nicht rückgängig machen.')) {
        wipe();
        localStorage.removeItem('rp.fails');
        localStorage.removeItem('rp.until');
        lock();
      }
    }
  }
}

// ---------- Hauptansicht ----------
function objIcon(o) { return o.kind === 'buero' ? I.office : I.home; }

function renderMain() {
  if (!session) return lock();
  const screens = { home: renderHome, month: renderMonth, more: renderMore };
  app.innerHTML = `
    <main class="screen">${screens[tab]()}</main>
    <nav class="tabs">
      <button data-tab="home" class="${tab === 'home' ? 'on' : ''}">${I.chart}Übersicht</button>
      <button data-tab="month" class="${tab === 'month' ? 'on' : ''}">${I.cal}Monat</button>
      <button data-tab="more" class="${tab === 'more' ? 'on' : ''}">${I.more}Mehr</button>
    </nav>`;
}

function renderHome() {
  const { objects, payments } = data;
  if (!objects.length) {
    return `
      <h1 class="title">Übersicht</h1>
      <div class="card empty">
        <div class="obj-icon" style="margin:0 auto;width:56px;height:56px">${I.home}</div>
        <h2>Noch keine Objekte</h2>
        <p class="muted">Leg deine Wohnungen und das Büro an. Pro Objekt brauchst du Gesamtbetrag, Monatsrate und das Datum der ersten Rate.</p>
        <button class="btn" data-act="new-obj">Erstes Objekt anlegen</button>
      </div>`;
  }
  const s = C.summary(objects, payments);
  const pct = s.totalAll ? Math.round((s.totalPaid / s.totalAll) * 100) : 0;
  const backupOld = !data.lastBackup || (Date.now() - new Date(data.lastBackup).getTime()) > 30 * 864e5;
  const cards = objects.map(o => {
    const r = C.rest(o, payments);
    const p = C.progress(o, payments);
    const end = C.endMonth(o, payments);
    const od = C.overdue(o, payments).length;
    const tag = r === 0 ? '<span class="pill good">Abbezahlt</span>' : od ? `<span class="pill warn">${od} offen</span>` : '';
    return `
      <button class="card obj" data-obj="${h(o.id)}">
        <div class="obj-head">
          <div class="obj-icon">${objIcon(o)}</div>
          <div><div class="obj-name">${h(o.name)}</div><div class="obj-sub num">${fmt(o.rate)} / Monat</div></div>
          <div class="obj-rest"><div class="v num">${fmtShort(r)}</div><div class="obj-sub">noch offen</div></div>
        </div>
        <div class="bar ${r === 0 ? 'done' : ''}"><i style="width:${(p * 100).toFixed(1)}%"></i></div>
        <div class="obj-foot"><span class="num">${Math.round(p * 100)} % bezahlt ${tag}</span><span>${r === 0 ? 'fertig' : 'letzte Rate ' + monthShort(end)}</span></div>
      </button>`;
  }).join('');
  return `
    <h1 class="title">Übersicht</h1>
    <div class="card hero">
      <div class="label">Noch abzubezahlen</div>
      <div class="big num">${fmtShort(s.totalRest)}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="row num"><span>${fmtShort(s.totalPaid)} bezahlt</span><span>${pct} %</span></div>
    </div>
    <div class="kpis">
      <div class="card kpi"><div class="label">Diesen Monat fällig</div><div class="val num">${fmt(s.monthly)}</div></div>
      <div class="card kpi"><div class="label">Alles abbezahlt</div><div class="val">${s.totalRest ? monthShort(s.lastEnd) : '✓'}</div></div>
    </div>
    ${s.overdueSum ? `<button class="banner" data-tab="month">${I.warn}<span>Überfällig: <b class="num">${fmt(s.overdueSum)}</b>. Antippen zum Abhaken.</span></button>` : ''}
    ${backupOld ? `<button class="banner" style="background:var(--accent-soft);color:var(--accent)" data-act="backup">${I.save.replace('<svg', '<svg width="22" height="22"')}<span>${data.lastBackup ? 'Letzte Sicherung ist über 30 Tage alt.' : 'Noch keine Sicherung.'} Jetzt sichern?</span></button>` : ''}
    <div class="section-h">Objekte</div>
    <div class="stack">${cards}<button class="add" data-act="new-obj">+ Objekt hinzufügen</button></div>`;
}

function renderMonth() {
  const { objects, payments } = data;
  const now = C.monthKey(new Date());
  let due = 0, paid = 0;
  const rows = objects.map(o => {
    const st = C.monthStatus(o, payments, cursor);
    if (st.status === 'none') return '';
    due += st.amount;
    if (st.status === 'paid') paid += st.amount;
    const sub = st.status === 'paid'
      ? `bezahlt am ${dateDE(st.payment.date)}`
      : `${st.status === 'overdue' ? 'überfällig seit' : 'fällig am'} ${st.due.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}`;
    return `
      <div class="due">
        <div class="obj-icon">${objIcon(o)}</div>
        <div class="info"><div class="name">${h(o.name)}</div><div class="small ${st.status === 'overdue' ? '' : 'muted'}" style="${st.status === 'overdue' ? 'color:var(--warn)' : ''}">${sub}</div></div>
        <div class="num" style="font-weight:600">${fmt(st.amount)}</div>
        <button class="check ${st.status === 'paid' ? 'on' : ''} ${st.status === 'overdue' ? 'late' : ''}" data-toggle="${h(o.id)}" data-month="${cursor}" aria-label="${st.status === 'paid' ? 'Als offen markieren' : 'Als bezahlt markieren'}">${I.check}</button>
      </div>`;
  }).filter(Boolean);

  // Rückstände aus früheren Monaten, nur in der Ansicht des aktuellen Monats
  let back = '';
  if (cursor === now) {
    const items = [];
    for (const o of objects) for (const x of C.overdue(o, payments)) if (C.monthDiff(x.month, now) > 0) items.push({ o, x });
    if (items.length) {
      back = `<div class="section-h" style="color:var(--warn)">Rückstände aus Vormonaten</div><div class="card">` + items.map(({ o, x }) => `
        <div class="due">
          <div class="info"><div class="name">${h(o.name)}</div><div class="small" style="color:var(--warn)">${monthLong(x.month)}</div></div>
          <div class="num" style="font-weight:600">${fmt(x.amount)}</div>
          <button class="check late" data-toggle="${h(o.id)}" data-month="${x.month}" aria-label="Als bezahlt markieren">${I.check}</button>
        </div>`).join('') + '</div>';
    }
  }

  return `
    <h1 class="title">Monat</h1>
    <div class="month-nav">
      <button class="icon-btn" data-act="prev" aria-label="Vormonat">${I.left}</button>
      <h2>${monthLong(cursor)}</h2>
      <button class="icon-btn" data-act="next" aria-label="Nächster Monat">${I.right}</button>
    </div>
    ${back}
    ${back ? '<div class="section-h">Dieser Monat</div>' : ''}
    <div class="card">
      ${rows.length ? rows.join('') : '<div class="muted" style="text-align:center;padding:12px">In diesem Monat ist nichts fällig.</div>'}
      ${rows.length ? `<div class="totals num"><span>Fällig ${fmt(due)}</span><span style="color:var(--good)">Bezahlt ${fmt(paid)}</span></div>` : ''}
    </div>
    ${cursor !== now ? '<button class="btn secondary" data-act="today">Zum aktuellen Monat</button>' : ''}
    <p class="hint">Haken antippen, wenn eine Rate bezahlt ist. Nochmal antippen macht es rückgängig.</p>`;
}

function renderMore() {
  return `
    <h1 class="title">Mehr</h1>
    <div class="section-h">Erinnerungen</div>
    <div class="card list">
      <button data-act="ics">${I.cal}<div><div>Termine in den iPhone-Kalender</div><div class="small muted">Alle offenen Raten, Erinnerung 3 Tage vorher</div></div></button>
    </div>
    <div class="section-h">Sicherung</div>
    <div class="card list">
      <button data-act="backup">${I.save}<div><div>Sicherung speichern</div><div class="small muted">${data.lastBackup ? 'Zuletzt: ' + dateDE(C.toISO(new Date(data.lastBackup))) : 'Noch nie gesichert'}</div></div></button>
      <button data-act="restore">${I.load}<div>Sicherung laden</div></button>
    </div>
    <p class="hint">Die Sicherung ist mit deiner PIN verschlüsselt. Speichere sie z. B. in „Dateien“ oder iCloud Drive. Ohne Sicherung sind die Daten bei Handywechsel weg.</p>
    <div class="section-h">Sicherheit</div>
    <div class="card list">
      <button data-act="change-pin">${I.key}<div>PIN ändern</div></button>
      <button data-act="lock">${I.lock}<div>Jetzt sperren</div></button>
      <button class="danger" data-act="wipe">${I.trash}<div>Alle Daten löschen</div></button>
    </div>
    <p class="hint">Die App sperrt sich automatisch, wenn sie länger als 1 Minute im Hintergrund war. Alle Daten liegen verschlüsselt nur auf diesem Gerät.</p>
    <input type="file" id="restore-file" accept=".json,application/json" hidden>`;
}

// ---------- Sheets ----------
function openSheet(title, body, onMount) {
  sheetRoot.innerHTML = `
    <div class="overlay" data-close>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="${h(title)}">
        <div class="grip"></div>
        <div class="sheet-head"><h2>${h(title)}</h2><button data-close>Fertig</button></div>
        ${body}
      </div>
    </div>`;
  const ov = sheetRoot.firstElementChild;
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('[data-close]') && e.target.closest('.sheet-head')) closeSheet();
  });
  onMount?.(ov.querySelector('.sheet'));
}
function closeSheet() { sheetRoot.innerHTML = ''; }

function objForm(o) {
  const isNew = !o;
  o = o || { name: '', kind: 'wohnung', total: 0, rate: 0, firstDate: todayISO(), dueDay: 1, recipient: '', note: '' };
  const start = isNew ? null : data.payments.find(p => p.objectId === o.id && p.kind === 'start');
  const nowKey = C.monthKey(new Date());
  openSheet(isNew ? 'Neues Objekt' : 'Objekt bearbeiten', `
    <form id="of" autocomplete="off">
      <div class="card" style="padding:0">
        <label class="field"><span>Name</span><input name="name" required maxlength="40" placeholder="z. B. Wohnung 1" value="${h(o.name)}"></label>
        <div class="field"><span>Art</span>
          <div class="seg" id="kind">
            <button type="button" data-k="wohnung" class="${o.kind !== 'buero' ? 'on' : ''}">Wohnung</button>
            <button type="button" data-k="buero" class="${o.kind === 'buero' ? 'on' : ''}">Büro</button>
          </div>
        </div>
      </div>
      <div class="card" style="padding:0;margin-top:12px">
        <label class="field"><span>Gesamtbetrag in Raten (€)</span><input name="total" inputmode="decimal" required placeholder="z. B. 120.000" value="${o.total ? moneyInput(o.total) : ''}"></label>
        <label class="field"><span>Monatsrate (€)</span><input name="rate" inputmode="decimal" required placeholder="z. B. 1.500" value="${o.rate ? moneyInput(o.rate) : ''}"></label>
        <label class="field"><span>Erste Rate am</span><input name="firstDate" type="date" required value="${h(o.firstDate)}"></label>
        <label class="field"><span>Fällig jeden Monat am Tag</span><input name="dueDay" type="number" inputmode="numeric" min="1" max="31" required value="${o.dueDay}"></label>
        <label class="field"><span>${isNew ? 'Bis heute insgesamt bezahlt (€)' : 'Startbetrag beim Anlegen, ohne Raten aus der App (€)'}</span><input name="paid" inputmode="decimal" placeholder="0" value="${start ? moneyInput(start.amount) : ''}"></label>
      </div>
      ${isNew ? `
      <label class="card" style="display:flex;gap:12px;align-items:center;margin-top:12px" id="incl-wrap">
        <input type="checkbox" name="incl" checked style="width:22px;height:22px;accent-color:var(--accent)">
        <span>Die Rate für ${monthLong(nowKey)} ist in dem Betrag schon enthalten</span>
      </label>` : ''}
      <div class="card" style="padding:0;margin-top:12px">
        <label class="field"><span>Empfänger (optional)</span><input name="recipient" maxlength="60" value="${h(o.recipient)}"></label>
        <label class="field"><span>Notiz (optional)</span><input name="note" maxlength="120" value="${h(o.note)}"></label>
      </div>
      <p class="hint" id="form-err" style="color:var(--warn)"></p>
      <button class="btn" type="submit">${isNew ? 'Anlegen' : 'Speichern'}</button>
    </form>`, sheet => {
    const form = sheet.querySelector('#of');
    let kind = o.kind || 'wohnung';
    sheet.querySelector('#kind').addEventListener('click', e => {
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      kind = b.dataset.k;
      sheet.querySelectorAll('#kind button').forEach(x => x.classList.toggle('on', x === b));
    });
    const fd = form.elements.firstDate;
    const inclWrap = sheet.querySelector('#incl-wrap');
    const syncIncl = () => {
      if (!inclWrap) return;
      const ok = fd.value && C.monthDiff(C.monthKey(fd.value), nowKey) >= 0;
      inclWrap.style.display = ok ? 'flex' : 'none';
    };
    fd.addEventListener('change', () => {
      if (isNew && fd.value) form.elements.dueDay.value = C.parseDate(fd.value).getDate();
      syncIncl();
    });
    syncIncl();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = form.elements;
      const err = msg => { sheet.querySelector('#form-err').textContent = msg; };
      const total = parseMoney(f.total.value);
      const rate = parseMoney(f.rate.value);
      const paidAll = f.paid.value.trim() ? parseMoney(f.paid.value) : 0;
      const dueDay = Number(f.dueDay.value);
      if (!f.name.value.trim()) return err('Bitte einen Namen eingeben.');
      if (!(total > 0)) return err('Gesamtbetrag ist ungültig.');
      if (!(rate > 0)) return err('Monatsrate ist ungültig.');
      if (rate > total) return err('Die Monatsrate ist größer als der Gesamtbetrag.');
      if (Number.isNaN(paidAll)) return err('„Bis heute bezahlt“ ist ungültig.');
      if (paidAll > total) return err('Es ist mehr bezahlt als der Gesamtbetrag.');
      if (!f.firstDate.value) return err('Bitte das Datum der ersten Rate angeben.');
      if (!(dueDay >= 1 && dueDay <= 31)) return err('Fälligkeitstag muss zwischen 1 und 31 liegen.');

      const fields = { name: f.name.value.trim(), kind, total, rate, firstDate: f.firstDate.value, dueDay, recipient: f.recipient.value.trim(), note: f.note.value.trim() };
      if (isNew) {
        const obj = { id: uid(), ...fields, trackFrom: nowKey, createdAt: new Date().toISOString() };
        data.objects.push(obj);
        let opening = paidAll;
        const firstOk = C.monthDiff(C.monthKey(obj.firstDate), nowKey) >= 0;
        // Monatsrate nur abhaken, wenn der Betrag sie voll abdeckt; sonst bleibt der Monat offen.
        if (f.incl?.checked && firstOk && paidAll >= rate) {
          opening -= rate;
          data.payments.push({ id: uid(), objectId: obj.id, kind: 'rate', month: nowKey, amount: rate, date: todayISO() });
        }
        if (opening > 0) data.payments.push({ id: uid(), objectId: obj.id, kind: 'start', amount: opening, date: todayISO() });
      } else {
        const others = C.paidTotal(o, data.payments) - (start ? start.amount : 0);
        const opening = paidAll;
        if (opening + others > total) return err('Bezahlt wäre dann mehr als der Gesamtbetrag.');
        Object.assign(o, fields);
        data.payments = data.payments.filter(p => p !== start);
        if (opening > 0) data.payments.push({ id: start?.id || uid(), objectId: o.id, kind: 'start', amount: opening, date: start?.date || todayISO() });
      }
      await persist();
      closeSheet();
      renderMain();
      toast(isNew ? 'Objekt angelegt' : 'Gespeichert');
    });
  });
  // Beim Bearbeiten zeigt "bis heute bezahlt" nur den Startbetrag. Hinweis dazu:
  if (!isNew) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Raten und Sondertilgungen, die du in der App abgehakt hast, zählen automatisch dazu. Hier nicht nochmal mitrechnen.';
    sheetRoot.querySelector('.field input[name=paid]').closest('.card').after(hint);
  }
}

function objDetail(id) {
  const o = data.objects.find(x => x.id === id);
  if (!o) return;
  const ps = data.payments;
  const r = C.rest(o, ps);
  const sch = C.schedule(o, ps);
  const last = sch.at(-1);
  const label = p => p.kind === 'start' ? 'Bezahlt vor Start der App' : p.kind === 'extra' ? 'Sondertilgung' : 'Rate ' + monthLong(p.month);
  const hist = C.paymentsOf(o, ps).slice().sort((a, b) => (b.date + b.kind).localeCompare(a.date + a.kind));
  openSheet(o.name, `
    <div class="card">
      <div class="bar ${r === 0 ? 'done' : ''}" style="margin-bottom:14px"><i style="width:${(C.progress(o, ps) * 100).toFixed(1)}%"></i></div>
      <div class="facts num">
        <div><div class="label">Restschuld</div><div class="val">${fmt(r)}</div></div>
        <div><div class="label">Bezahlt</div><div class="val">${fmt(C.paidTotal(o, ps))}</div></div>
        <div><div class="label">Gesamtbetrag</div><div class="val">${fmt(o.total)}</div></div>
        <div><div class="label">Monatsrate</div><div class="val">${fmt(o.rate)}</div></div>
        <div><div class="label">Noch Raten</div><div class="val">${sch.length}</div></div>
        <div><div class="label">Letzte Rate</div><div class="val">${last ? monthShort(last.month) + (last.amount !== o.rate ? ' · ' + fmt(last.amount) : '') : 'erledigt'}</div></div>
        <div><div class="label">Fällig am</div><div class="val">${o.dueDay}. des Monats</div></div>
        <div><div class="label">Erste Rate</div><div class="val">${dateDE(o.firstDate)}</div></div>
      </div>
      ${o.recipient ? `<p class="small muted" style="margin:14px 0 0">Empfänger: ${h(o.recipient)}</p>` : ''}
      ${o.note ? `<p class="small muted" style="margin:6px 0 0">${h(o.note)}</p>` : ''}
    </div>
    <div class="btn-row">
      <button class="btn" data-act="extra" ${r === 0 ? 'disabled style="opacity:.5"' : ''}>Sondertilgung</button>
      <button class="btn secondary" data-act="edit">Bearbeiten</button>
    </div>
    ${sch.length ? `<div class="section-h">Nächste Raten</div><div class="card">${sch.slice(0, 4).map(s => `<div class="hist num"><span>${monthLong(s.month)}</span><span>${fmt(s.amount)}</span></div>`).join('')}</div>` : ''}
    <div class="section-h">Zahlungen</div>
    <div class="card">${hist.length ? hist.map(p => `
      <div class="hist"><div><div>${label(p)}</div><div class="small muted">${dateDE(p.date)}</div></div>
      <div style="display:flex;align-items:center"><span class="num" style="font-weight:600">${fmt(p.amount)}</span><button class="del" data-del="${h(p.id)}" aria-label="Zahlung löschen">×</button></div></div>`).join('') : '<div class="muted">Noch keine Zahlungen.</div>'}
    </div>
    <button class="btn danger" data-act="del-obj">Objekt löschen</button>`, sheet => {
    sheet.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'edit') objForm(o);
      if (b.dataset.act === 'extra') extraForm(o);
      if (b.dataset.act === 'del-obj' && confirm(`„${o.name}“ mit allen Zahlungen löschen?`)) {
        data.objects = data.objects.filter(x => x !== o);
        data.payments = data.payments.filter(p => p.objectId !== o.id);
        await persist();
        closeSheet();
        renderMain();
        toast('Gelöscht');
      }
      if (b.dataset.del) {
        const p = data.payments.find(x => x.id === b.dataset.del);
        if (p && confirm(`Zahlung „${label(p)}“ über ${fmt(p.amount)} löschen?`)) {
          data.payments = data.payments.filter(x => x !== p);
          await persist();
          renderMain();
          objDetail(o.id);
        }
      }
    });
  });
}

function extraForm(o) {
  const r = C.rest(o, data.payments);
  openSheet('Sondertilgung', `
    <p class="muted" style="margin:0 4px 12px">${h(o.name)} · Restschuld <span class="num">${fmt(r)}</span></p>
    <form id="ef">
      <div class="card" style="padding:0">
        <label class="field"><span>Betrag (€)</span><input name="amount" inputmode="decimal" required placeholder="z. B. 5.000"></label>
        <label class="field"><span>Datum</span><input name="date" type="date" required value="${todayISO()}"></label>
      </div>
      <div class="preview" id="pv">Gib einen Betrag ein, um zu sehen, wie sich das Enddatum verschiebt.</div>
      <p class="hint" id="ef-err" style="color:var(--warn)"></p>
      <button class="btn" type="submit">Sondertilgung speichern</button>
    </form>`, sheet => {
    const form = sheet.querySelector('#ef');
    const pv = sheet.querySelector('#pv');
    form.elements.amount.addEventListener('input', () => {
      const a = parseMoney(form.elements.amount.value);
      if (!(a > 0)) { pv.textContent = 'Gib einen Betrag ein, um zu sehen, wie sich das Enddatum verschiebt.'; return; }
      if (a > r) { pv.innerHTML = `Das ist mehr als die Restschuld von <b class="num">${fmt(r)}</b>.`; return; }
      const sim = C.simulateExtra(o, data.payments, a);
      pv.innerHTML = sim.after
        ? `Letzte Rate: ${monthShort(sim.before)} → <b>${monthShort(sim.after)}</b><br><b class="num">${sim.ratesSaved}</b> ${sim.ratesSaved === 1 ? 'Rate' : 'Raten'} weniger`
        : '<b>Damit ist das Objekt komplett abbezahlt.</b>';
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const a = parseMoney(form.elements.amount.value);
      if (!(a > 0)) return (sheet.querySelector('#ef-err').textContent = 'Betrag ist ungültig.');
      if (a > r) return (sheet.querySelector('#ef-err').textContent = 'Betrag ist höher als die Restschuld.');
      data.payments.push({ id: uid(), objectId: o.id, kind: 'extra', amount: a, date: form.elements.date.value || todayISO() });
      await persist();
      closeSheet();
      renderMain();
      toast('Sondertilgung gespeichert');
    });
  });
}

// ---------- Dateien ----------
// Teilen-Menü öffnen. Muss direkt aus dem Tipp heraus aufgerufen werden, sonst blockt iOS.
// Ergebnis: 'shared', 'downloaded' oder false (abgebrochen).
async function shareFile(name, mime, text) {
  const file = new File([text], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}

function icsSheet() {
  if (!data.objects.length) return toast('Noch keine Objekte angelegt');
  const ics = C.buildICS(data.objects, data.payments, fmt);
  const count = (ics.match(/BEGIN:VEVENT/g) || []).length;
  if (!count) return toast('Keine offenen Raten');
  openSheet('Kalender', `
    <div class="card">
      <p style="margin:0">Es werden <b>${count} Termine</b> erzeugt, jeweils am Fälligkeitstag mit Erinnerung 3 Tage vorher.</p>
      <p class="small muted" style="margin:10px 0 0">Wenn du später Sondertilgungen machst, ändern sich die Termine. Dann die alten Termine im Kalender löschen und neu exportieren, sonst hast du sie doppelt.</p>
    </div>
    <button class="btn" data-act="ics-share">Kalenderdatei teilen</button>
    <button class="btn secondary" data-act="ics-open">Direkt öffnen</button>
    <p class="hint">So geht's: „Kalenderdatei teilen“ → „In Dateien sichern“ → in der Dateien-App die Datei antippen → „Alle hinzufügen“.</p>`, sheet => {
    sheet.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b?.dataset.act === 'ics-share') shareFile('ratenplaner.ics', 'text/calendar', ics);
      if (b?.dataset.act === 'ics-open') {
        const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    });
  });
}

// Erst verschlüsseln, dann Knopf freigeben: so läuft das Teilen direkt im Tipp.
async function backup() {
  openSheet('Sicherung', `
    <div class="card">
      <p style="margin:0">Die Sicherung ist mit deiner aktuellen PIN verschlüsselt.</p>
      <p class="small muted" style="margin:10px 0 0">Speicher sie in „Dateien“ → iCloud Drive. Gib die Datei nicht weiter: Wer sie hat, kann eine 6-stellige PIN mit genug Aufwand durchprobieren.</p>
    </div>
    <button class="btn" data-act="do-backup" disabled style="opacity:.5">Wird vorbereitet …</button>`, async sheet => {
    const btn = sheet.querySelector('[data-act=do-backup]');
    const text = JSON.stringify(await session.seal(data));
    btn.disabled = false;
    btn.style.opacity = '';
    btn.textContent = 'Sicherung speichern';
    btn.addEventListener('click', async () => {
      const res = await shareFile(`ratenplaner-sicherung-${todayISO()}.json`, 'application/json', text);
      if (!res || !session) return;
      data.lastBackup = new Date().toISOString();
      await persist();
      closeSheet();
      renderMain();
      toast('Sicherung erstellt');
    });
  });
}

// Geladene Sicherung prüfen, damit keine kaputten oder manipulierten Daten in die App kommen.
function validData(d) {
  const id = x => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);
  const cents = x => Number.isInteger(x) && x >= 0;
  if (!d || !Array.isArray(d.objects) || !Array.isArray(d.payments)) return false;
  const okObj = d.objects.every(o => id(o.id) && typeof o.name === 'string' && cents(o.total) && cents(o.rate) && o.rate > 0
    && /^\d{4}-\d{2}-\d{2}$/.test(o.firstDate) && Number.isInteger(o.dueDay) && o.dueDay >= 1 && o.dueDay <= 31 && /^\d{4}-\d{2}$/.test(o.trackFrom));
  const okPay = d.payments.every(p => id(p.id) && id(p.objectId) && cents(p.amount) && ['start', 'rate', 'extra'].includes(p.kind)
    && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && (p.kind !== 'rate' || /^\d{4}-\d{2}$/.test(p.month)));
  return okObj && okPay;
}

function restore(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let vault;
    try {
      vault = JSON.parse(reader.result);
      if (vault.app !== 'ratenplaner' || !vault.ct) throw new Error();
    } catch {
      return toast('Das ist keine Ratenplaner-Sicherung');
    }
    openSheet('Sicherung laden', `
      <form id="rf">
        <div class="card" style="padding:0">
          <label class="field"><span>PIN der Sicherung</span><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${PIN_LEN}" required autocomplete="off"></label>
        </div>
        <p class="hint">Das ist die PIN, die beim Erstellen der Sicherung galt. Danach wird alles mit deiner aktuellen PIN gespeichert.</p>
        <p class="hint" id="rf-err" style="color:var(--warn)"></p>
        <button class="btn" type="submit">Laden und ersetzen</button>
      </form>`, sheet => {
      const form = sheet.querySelector('#rf');
      form.elements.pin.focus();
      form.addEventListener('submit', async e => {
        e.preventDefault();
        try {
          const res = await Session.unlock(vault, form.elements.pin.value);
          if (!session) return closeSheet();
          if (!validData(res.data)) { sheet.querySelector('#rf-err').textContent = 'Die Sicherung ist beschädigt.'; return; }
          const n = res.data.objects?.length || 0;
          if (!confirm(`Die Sicherung enthält ${n} ${n === 1 ? 'Objekt' : 'Objekte'}.\n\nAlle aktuellen Daten werden dadurch ersetzt. Fortfahren?`)) return;
          data = res.data;
          await persist();
          closeSheet();
          tab = 'home';
          renderMain();
          toast('Sicherung geladen');
        } catch {
          sheet.querySelector('#rf-err').textContent = 'Falsche PIN oder beschädigte Datei.';
        }
      });
    });
  };
  reader.readAsText(file);
}

function changePin() {
  openSheet('PIN ändern', `
    <form id="pf">
      <div class="card" style="padding:0">
        <label class="field"><span>Aktuelle PIN</span><input name="old" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${PIN_LEN}" required autocomplete="off"></label>
        <label class="field"><span>Neue PIN (6 Ziffern)</span><input name="n1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${PIN_LEN}" required autocomplete="off"></label>
        <label class="field"><span>Neue PIN wiederholen</span><input name="n2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${PIN_LEN}" required autocomplete="off"></label>
      </div>
      <p class="hint">Alte Sicherungen bleiben mit der alten PIN verschlüsselt.</p>
      <p class="hint" id="pf-err" style="color:var(--warn)"></p>
      <button class="btn" type="submit">PIN ändern</button>
    </form>`, sheet => {
    const form = sheet.querySelector('#pf');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = form.elements;
      const err = m => { sheet.querySelector('#pf-err').textContent = m; };
      if (!new RegExp(`^\\d{${PIN_LEN}}$`).test(f.n1.value)) return err(`Die neue PIN muss aus ${PIN_LEN} Ziffern bestehen.`);
      if (f.n1.value !== f.n2.value) return err('Die neuen PINs sind verschieden.');
      try { await Session.unlock(readVault(), f.old.value); } catch { return err('Aktuelle PIN ist falsch.'); }
      session = await Session.create(f.n1.value);
      await persist();
      closeSheet();
      toast('PIN geändert');
    });
  });
}

// ---------- Ereignisse ----------
app.addEventListener('click', async e => {
  if (!session) return onLockClick(e);
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) { tab = b.dataset.tab; if (tab === 'month') cursor = C.monthKey(new Date()); renderMain(); window.scrollTo(0, 0); return; }
  if (b.dataset.obj) return objDetail(b.dataset.obj);
  if (b.dataset.toggle) {
    const o = data.objects.find(x => x.id === b.dataset.toggle);
    const month = b.dataset.month;
    const st = C.monthStatus(o, data.payments, month);
    if (st.status === 'paid') {
      if (!confirm(`Rate ${monthLong(month)} für „${o.name}“ wieder als offen markieren?`)) return;
      data.payments = data.payments.filter(p => p !== st.payment);
    } else if (st.status !== 'none') {
      data.payments.push({ id: uid(), objectId: o.id, kind: 'rate', month, amount: st.amount, date: todayISO() });
      toast(C.rest(o, data.payments) === 0 ? `🎉 ${o.name} ist abbezahlt!` : 'Als bezahlt markiert');
    }
    await persist();
    return renderMain();
  }
  switch (b.dataset.act) {
    case 'new-obj': return objForm();
    case 'prev': cursor = C.addMonths(cursor, -1); return renderMain();
    case 'next': cursor = C.addMonths(cursor, 1); return renderMain();
    case 'today': cursor = C.monthKey(new Date()); return renderMain();
    case 'ics': return icsSheet();
    case 'backup': return backup();
    case 'restore': return document.getElementById('restore-file').click();
    case 'change-pin': return changePin();
    case 'lock': return lock();
    case 'wipe':
      if (confirm('Alle Objekte und Zahlungen auf diesem Gerät löschen?') && confirm('Wirklich? Ohne Sicherung ist alles weg.')) {
        wipe();
        lock();
      }
  }
});

app.addEventListener('change', e => {
  if (e.target.id === 'restore-file' && e.target.files[0]) {
    restore(e.target.files[0]);
    e.target.value = '';
  }
});

// Im Hintergrund Inhalt verdecken, damit der App-Umschalter keine Beträge zeigt.
function cover(on) { document.body.classList.toggle('covered', on); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); cover(true); return; }
  if (session && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) lock();
  cover(false);
});
window.addEventListener('pagehide', () => cover(true));
window.addEventListener('pageshow', () => { if (!document.hidden) cover(false); });

// Tastatur am Rechner für die PIN
document.addEventListener('keydown', e => {
  if (session || lockState.mode === 'welcome') return;
  if (/^\d$/.test(e.key)) app.querySelector(`[data-digit="${e.key}"]`)?.click();
  if (e.key === 'Backspace') app.querySelector('[data-act="backspace"]')?.click();
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}

lock();
