import * as C from './calc.js';
import * as FX from './fx.js';
import { Session, hasVault, readVault, wipe, emptyData } from './store.js';

const PIN_LEN = 6;
const LOCK_AFTER_MS = 60 * 1000;
const CURRENCIES = ['EGP', 'EUR', 'USD', 'GBP', 'CHF', 'TRY', 'AED', 'SAR'];

const app = document.getElementById('app');
const sheetRoot = document.getElementById('sheet-root');

let session = null;
let data = null;
let tab = 'home';
let cursor = C.monthKey(new Date());
let hiddenAt = 0;
let fx = FX.cached();

// ---------- Hilfen ----------
const nf = new Map();
function money(cents, cur) {
  const whole = cents % 100 === 0;
  const key = cur + whole;
  if (!nf.has(key)) nf.set(key, new Intl.NumberFormat('de-DE', { style: 'currency', currency: cur, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }));
  return nf.get(key).format(cents / 100);
}
const eurWhole = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const override = () => data?.fxOverride || {};
const inEUR = (cents, cur) => FX.toEUR(cents, cur, fx, override());
function eurHint(cents, cur) {
  if (cur === 'EUR') return '';
  const e = inEUR(cents, cur);
  return e === null ? '' : `≈ ${eurWhole.format(e / 100)}`;
}
const rateText = cur => {
  const r = FX.rateFor(cur, fx, override());
  return r ? r.toLocaleString('de-DE', { maximumFractionDigits: 4 }) : '–';
};
const monthLong = key => C.parseDate(key + '-01').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const monthShort = iso => iso ? C.parseDate(iso).toLocaleDateString('de-DE', { month: 'short', year: 'numeric' }) : '–';
const dateDE = iso => C.parseDate(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const todayISO = () => C.toISO(new Date());
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const h = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function parseMoney(s) {
  s = String(s).trim().replace(/[€\s]|EGP|USD/gi, '');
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
  calc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M8.5 6.5h7M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h3.5"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>',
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
  return Math.max(0, Number(localStorage.getItem('rp.until') || 0) - Date.now());
}

function registerFail() {
  const fails = Number(localStorage.getItem('rp.fails') || 0) + 1;
  localStorage.setItem('rp.fails', fails);
  if (fails >= 5) localStorage.setItem('rp.until', Date.now() + Math.min(15 * 60, 30 * 2 ** (fails - 5)) * 1000);
  return fails;
}

function lock() {
  session = null;
  data = null;
  closeSheet();
  Object.assign(lockState, { mode: hasVault() ? 'unlock' : 'welcome', pin: '', first: '', msg: '', err: false, busy: false });
  renderLock();
}

function renderLock() {
  const s = lockState;
  if (s.mode === 'welcome') {
    app.innerHTML = `
      <div class="lock">
        <img class="lock-logo" src="icons/icon-180.png" alt="">
        <h1>Ratenplaner</h1>
        <p style="min-height:0;margin-bottom:8px">Übersicht über alle Raten deiner Objekte.</p>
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
  const wait = s.mode === 'unlock' ? lockoutLeft() : 0;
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
  if (wait) setTimeout(() => { if (!session) renderLock(); }, 1000);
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
    Object.assign(s, { busy: false, pin: '' });
    return afterUnlock();
  }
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
    Object.assign(s, { busy: false, pin: '' });
    afterUnlock();
  } catch {
    const fails = registerFail();
    Object.assign(s, { pin: '', busy: false, err: true, msg: fails >= 5 ? '' : `Falsche PIN. Noch ${5 - fails} Versuche bis zur Wartezeit.` });
    renderLock();
    shake();
  }
}

function afterUnlock() {
  renderMain();
  FX.refresh().then(next => {
    if (!next || !session) return;
    const changed = next.date !== fx?.date;
    fx = next;
    if (changed && tab !== 'calc' && !sheetRoot.firstChild) renderMain();
    if (tab === 'calc') updateCalc();
  });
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
    if (confirm('Die PIN lässt sich nicht wiederherstellen.\n\nDu kannst nur alle Daten löschen und neu anfangen. Danach kannst du eine Sicherung laden, wenn du eine hast (mit deren PIN).\n\nAlle Daten auf diesem Gerät löschen?')
      && confirm('Wirklich alles löschen? Das lässt sich nicht rückgängig machen.')) {
      wipe();
      localStorage.removeItem('rp.fails');
      localStorage.removeItem('rp.until');
      lock();
    }
  }
}

// ---------- Hauptansicht ----------
const objIcon = o => o.kind === 'buero' ? I.office : I.home;
const maintTag = it => it.type === 'maint' ? ' <span class="pill">Wartung</span>' : '';

function renderMain() {
  if (!session) return lock();
  const screens = { home: renderHome, month: renderMonth, calc: renderCalc, more: renderMore };
  app.innerHTML = `
    <main class="screen">${screens[tab]()}</main>
    <nav class="tabs">
      <button data-tab="home" class="${tab === 'home' ? 'on' : ''}">${I.chart}Übersicht</button>
      <button data-tab="month" class="${tab === 'month' ? 'on' : ''}">${I.cal}Monat</button>
      <button data-tab="calc" class="${tab === 'calc' ? 'on' : ''}">${I.calc}Rechner</button>
      <button data-tab="more" class="${tab === 'more' ? 'on' : ''}">${I.more}Mehr</button>
    </nav>`;
  if (tab === 'calc') updateCalc();
}

function fxLine(curs) {
  const foreign = curs.filter(c => c !== 'EUR');
  if (!foreign.length) return '';
  const own = foreign.some(c => override()[c]);
  const parts = foreign.map(c => `1 € = ${rateText(c)} ${c}`).join(' · ');
  const src = own ? 'eigener Kurs' : fx ? `Tageskurs vom ${dateDE(fx.date)}` : 'noch kein Kurs geladen';
  return `<p class="hint" style="text-align:center">${parts} · ${src}</p>`;
}

function renderHome() {
  const { objects, payments } = data;
  if (!objects.length) {
    return `
      <h1 class="title">Übersicht</h1>
      <div class="card empty">
        <div class="obj-icon" style="margin:0 auto;width:56px;height:56px">${I.home}</div>
        <h2>Noch keine Objekte</h2>
        <p class="muted">Leg deine Wohnungen und Büros mit ihrem Zahlungsplan an oder lade eine Sicherung unter „Mehr“.</p>
        <button class="btn" data-act="new-obj">Erstes Objekt anlegen</button>
      </div>`;
  }
  const s = C.summary(objects, payments);
  const curs = Object.keys(s.byCur);
  const main = curs.sort((a, b) => objects.filter(o => o.currency === b).length - objects.filter(o => o.currency === a).length)[0];
  const m = s.byCur[main];
  const pct = m.total ? Math.round((m.paid / m.total) * 100) : 0;
  const eurTotal = curs.reduce((sum, c) => { const e = inEUR(s.byCur[c].rest, c); return sum === null || e === null ? null : sum + e; }, 0);
  const others = curs.filter(c => c !== main).map(c => `<div class="row num"><span>+ ${money(s.byCur[c].rest, c)}</span><span>${eurHint(s.byCur[c].rest, c)}</span></div>`).join('');
  const overdueParts = curs.filter(c => s.byCur[c].overdue).map(c => money(s.byCur[c].overdue, c));
  const backupOld = !data.lastBackup || (Date.now() - new Date(data.lastBackup).getTime()) > 30 * 864e5;
  const next12 = curs.map(c => `${money(s.byCur[c].next12, c)}`).join(' + ');

  const cards = objects.map(o => {
    const r = C.rest(o, payments);
    const p = C.progress(o, payments);
    const nx = C.nextItem(o, payments);
    const last = C.lastItem(o, payments);
    const od = C.overdue(o, payments).length;
    const tag = r === 0 ? '<span class="pill good">Abbezahlt</span>' : od ? `<span class="pill warn">${od} überfällig</span>` : '';
    return `
      <button class="card obj" data-obj="${h(o.id)}">
        <div class="obj-head">
          <div class="obj-icon">${objIcon(o)}</div>
          <div style="min-width:0"><div class="obj-name">${h(o.name)}</div><div class="obj-sub">${h(o.recipient || '')}</div></div>
          <div class="obj-rest"><div class="v num">${money(r, o.currency)}</div><div class="obj-sub num">${eurHint(r, o.currency) || 'noch offen'}</div></div>
        </div>
        <div class="bar ${r === 0 ? 'done' : ''}"><i style="width:${(p * 100).toFixed(1)}%"></i></div>
        <div class="obj-foot"><span class="num">${Math.round(p * 100)} % bezahlt ${tag}</span><span>${last ? 'bis ' + monthShort(last.date) : 'fertig'}</span></div>
        ${nx ? `<div class="obj-next num">Nächste: ${dateDE(nx.date)} · <b>${money(nx.open, o.currency)}</b> <span class="muted">${eurHint(nx.open, o.currency)}</span></div>` : ''}
      </button>`;
  }).join('');

  return `
    <h1 class="title">Übersicht</h1>
    <div class="card hero">
      <div class="label">Noch abzubezahlen</div>
      <div class="big num">${money(m.rest, main)}</div>
      ${eurTotal !== null && main !== 'EUR' ? `<div class="sub num">≈ ${eurWhole.format(eurTotal / 100)}${curs.length > 1 ? ' gesamt' : ''}</div>` : ''}
      ${others}
      <div class="bar" style="margin-top:14px"><i style="width:${pct}%"></i></div>
      <div class="row num"><span>${money(m.paid, main)} bezahlt</span><span>${pct} %</span></div>
    </div>
    <div class="kpis">
      <div class="card kpi"><div class="label">Nächste Zahlung</div>${s.next
        ? `<div class="val num">${money(s.next.it.open, s.next.o.currency)}</div><div class="small muted num">${dateDE(s.next.it.date)} · ${h(s.next.o.name)}</div><div class="small muted num">${eurHint(s.next.it.open, s.next.o.currency)}</div>`
        : '<div class="val">–</div>'}</div>
      <div class="card kpi"><div class="label">Alles abbezahlt</div><div class="val">${s.lastEnd ? monthShort(s.lastEnd) : '✓'}</div><div class="small muted">letzte Zahlung</div></div>
    </div>
    <div class="card kpi" style="margin-top:10px"><div class="label">In den nächsten 12 Monaten fällig</div><div class="val num">${next12}</div><div class="small muted num">${curs.map(c => eurHint(s.byCur[c].next12, c)).filter(Boolean).join(' + ')}</div></div>
    ${overdueParts.length ? `<button class="banner" data-tab="month">${I.warn}<span>Überfällig: <b class="num">${overdueParts.join(' + ')}</b>. Antippen zum Abhaken.</span></button>` : ''}
    ${backupOld ? `<button class="banner" style="background:var(--accent-soft);color:var(--accent)" data-act="backup">${I.save.replace('<svg', '<svg width="22" height="22"')}<span>${data.lastBackup ? 'Letzte Sicherung ist über 30 Tage alt.' : 'Noch keine Sicherung.'} Jetzt sichern?</span></button>` : ''}
    <div class="section-h">Objekte</div>
    <div class="stack">${cards}<button class="add" data-act="new-obj">+ Objekt hinzufügen</button></div>
    ${fxLine(curs)}`;
}

function dueRow(o, it, st) {
  const sub = st.status === 'paid'
    ? `bezahlt · fällig war ${dateDE(it.date)}`
    : `${st.status === 'overdue' ? 'überfällig seit' : 'fällig am'} ${dateDE(it.date)}`;
  return `
    <div class="due">
      <div class="obj-icon">${objIcon(o)}</div>
      <div class="info"><div class="name">${h(o.name)}</div><div class="small muted">${h(it.label)}${maintTag(it)}</div><div class="small" style="${st.status === 'overdue' ? 'color:var(--warn)' : 'color:var(--muted)'}">${sub}</div></div>
      <div class="amt num"><div>${money(st.amount, o.currency)}</div><div class="small muted">${eurHint(st.amount, o.currency)}</div></div>
      <button class="check ${st.status === 'paid' ? 'on' : ''} ${st.status === 'overdue' ? 'late' : ''}" data-item="${h(o.id)}|${h(it.id)}" aria-label="${st.status === 'paid' ? 'Als offen markieren' : 'Als bezahlt markieren'}">${I.check}</button>
    </div>`;
}

function renderMonth() {
  const { objects, payments } = data;
  const now = C.monthKey(new Date());
  const rows = C.itemsInMonth(objects, payments, cursor);
  const sums = {};
  for (const r of rows) {
    const s = (sums[r.o.currency] ||= { due: 0, paid: 0 });
    s.due += r.amount;
    if (r.status === 'paid') s.paid += r.amount;
  }
  let back = '';
  if (cursor === now) {
    const items = [];
    for (const o of objects) for (const it of C.overdue(o, payments)) if (C.monthKey(it.date) < now) items.push({ o, it });
    if (items.length) {
      back = `<div class="section-h" style="color:var(--warn)">Rückstände aus Vormonaten</div><div class="card">` +
        items.map(({ o, it }) => dueRow(o, it, C.itemStatus(o, payments, it))).join('') + '</div>';
    }
  }
  // Nächster Monat mit Fälligkeiten, damit leere Monate nicht verwirren
  let hintNext = '';
  if (!rows.length) {
    for (let i = 1; i <= 24; i++) {
      const k = C.addMonths(cursor, i);
      if (C.itemsInMonth(objects, payments, k).some(r => r.status !== 'paid')) { hintNext = `<button class="btn secondary" data-goto="${k}">Nächste Fälligkeit: ${monthLong(k)}</button>`; break; }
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
      ${rows.length ? rows.map(r => dueRow(r.o, r.it, r)).join('') : '<div class="muted" style="text-align:center;padding:12px">In diesem Monat ist nichts fällig.</div>'}
      ${rows.length ? Object.entries(sums).map(([c, s]) => `<div class="totals num"><span>Fällig ${money(s.due, c)}</span><span style="color:var(--good)">Bezahlt ${money(s.paid, c)}</span></div>`).join('') : ''}
    </div>
    ${hintNext}
    ${cursor !== now ? '<button class="btn secondary" data-act="today">Zum aktuellen Monat</button>' : ''}
    <p class="hint">Haken antippen, wenn eine Zahlung erledigt ist. Nochmal antippen macht es rückgängig.</p>`;
}

// ---------- Rechner ----------
const calcState = { cur: 'EGP', dir: 'toEUR', amount: '' };

function renderCalc() {
  const used = [...new Set(data.objects.map(o => o.currency).filter(c => c !== 'EUR'))];
  const list = [...new Set([...used, 'EGP', 'USD'])];
  if (!list.includes(calcState.cur)) calcState.cur = list[0];
  const ov = override()[calcState.cur];
  const quick = data.objects.filter(o => o.currency !== 'EUR').map(o => {
    const nx = C.nextItem(o, data.payments);
    return nx ? `<button class="hist quick" data-quick="${nx.open}" data-cur="${o.currency}"><span>${h(o.name)} · nächste Zahlung</span><span class="num">${money(nx.open, o.currency)}</span></button>` : '';
  }).join('');
  return `
    <h1 class="title">Rechner</h1>
    <div class="card">
      <div class="calc-row">
        <label class="calc-in">
          <span>${calcState.dir === 'toEUR' ? calcState.cur : 'EUR'}</span>
          <input id="c-amt" inputmode="decimal" placeholder="0" value="${h(calcState.amount)}" autocomplete="off">
        </label>
        <button class="icon-btn" data-act="c-swap" aria-label="Richtung tauschen">${I.swap}</button>
      </div>
      <div class="calc-out">
        <span class="muted">${calcState.dir === 'toEUR' ? 'EUR' : calcState.cur}</span>
        <div class="big-out num" id="c-res">–</div>
      </div>
      <div class="seg" id="c-cur" style="margin-top:12px">${list.map(c => `<button type="button" data-cur="${c}" class="${c === calcState.cur ? 'on' : ''}">${c}</button>`).join('')}</div>
    </div>
    <div class="card" style="margin-top:10px">
      <div class="small"><b>Kurs:</b> <span class="num" id="c-rate"></span></div>
      <div class="small muted" id="c-src" style="margin-top:4px"></div>
      <button class="btn secondary" data-act="fx-refresh">Kurs aktualisieren</button>
    </div>
    <div class="section-h">Eigener Kurs</div>
    <div class="card" style="padding:0">
      <label class="field"><span>1 € = … ${calcState.cur} (leer = Tageskurs)</span><input id="c-own" inputmode="decimal" placeholder="z. B. ${rateText(calcState.cur)}" value="${ov ? String(ov).replace('.', ',') : ''}"></label>
    </div>
    <div class="btn-row"><button class="btn" data-act="own-save">Übernehmen</button><button class="btn secondary" data-act="own-reset">Tageskurs</button></div>
    <p class="hint">Der Tageskurs ist der Mittelkurs. Bank oder Überweisungsdienst geben meist 1–5 % weniger. Trag hier den Kurs deiner letzten Überweisung ein, dann rechnet die ganze App damit.</p>
    ${quick ? `<div class="section-h">Schnell umrechnen</div><div class="card">${quick}</div>` : ''}`;
}

function updateCalc() {
  const res = document.getElementById('c-res');
  if (!res) return;
  const cur = calcState.cur;
  const v = parseMoney(calcState.amount);
  let out = '–';
  if (v > 0) {
    const r = calcState.dir === 'toEUR' ? FX.toEUR(v, cur, fx, override()) : FX.fromEUR(v, cur, fx, override());
    if (r !== null) out = money(r, calcState.dir === 'toEUR' ? 'EUR' : cur);
  }
  res.textContent = out;
  const r = FX.rateFor(cur, fx, override());
  document.getElementById('c-rate').textContent = r ? `1 € = ${rateText(cur)} ${cur} · 1 ${cur} = ${(1 / r).toLocaleString('de-DE', { maximumFractionDigits: 4 })} €` : 'kein Kurs';
  document.getElementById('c-src').textContent = override()[cur] ? 'Eigener Kurs aktiv' : fx ? `Tageskurs vom ${dateDE(fx.date)}, zuletzt geladen ${dateDE(fx.fetched)}` : 'Noch kein Kurs geladen. Internet nötig.';
}

function renderMore() {
  return `
    <h1 class="title">Mehr</h1>
    <div class="section-h">Erinnerungen</div>
    <div class="card list">
      <button data-act="ics">${I.cal}<div><div>Termine in den iPhone-Kalender</div><div class="small muted">Alle offenen Zahlungen, Erinnerung 3 Tage vorher</div></div></button>
    </div>
    <div class="section-h">Sicherung</div>
    <div class="card list">
      <button data-act="backup">${I.save}<div><div>Sicherung speichern</div><div class="small muted">${data.lastBackup ? 'Zuletzt: ' + dateDE(C.toISO(new Date(data.lastBackup))) : 'Noch nie gesichert'}</div></div></button>
      <button data-act="restore">${I.load}<div>Sicherung laden</div></button>
    </div>
    <p class="hint">Die Sicherung ist mit deiner PIN verschlüsselt. Speichere sie in „Dateien“ → iCloud Drive. Ohne Sicherung sind die Daten bei Handywechsel weg.</p>
    <div class="section-h">Sicherheit</div>
    <div class="card list">
      <button data-act="change-pin">${I.key}<div>PIN ändern</div></button>
      <button data-act="lock">${I.lock}<div>Jetzt sperren</div></button>
      <button class="danger" data-act="wipe">${I.trash}<div>Alle Daten löschen</div></button>
    </div>
    <p class="hint">Die App sperrt sich, wenn sie länger als 1 Minute im Hintergrund war. Alle Daten liegen verschlüsselt nur auf diesem Gerät. Für den Euro-Kurs wird nur die Kursliste geladen, keine Beträge.</p>
    <input type="file" id="restore-file" accept=".json,application/json" hidden>`;
}

// ---------- Sheets ----------
function openSheet(title, body, onMount) {
  sheetRoot.innerHTML = `
    <div class="overlay">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="${h(title)}">
        <div class="grip"></div>
        <div class="sheet-head"><h2>${h(title)}</h2><button data-close>Fertig</button></div>
        ${body}
      </div>
    </div>`;
  const ov = sheetRoot.firstElementChild;
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.closest('.sheet-head [data-close]')) closeSheet();
  });
  onMount?.(ov.querySelector('.sheet'));
}
function closeSheet() { sheetRoot.innerHTML = ''; }

function objForm(o) {
  const isNew = !o;
  o = o || { name: '', kind: 'wohnung', currency: 'EGP', recipient: '', note: '' };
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
        <label class="field"><span>Währung</span><select name="currency">${CURRENCIES.map(c => `<option ${c === o.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label class="field"><span>Empfänger / Bauträger (optional)</span><input name="recipient" maxlength="60" value="${h(o.recipient)}"></label>
        <label class="field"><span>Notiz (optional)</span><input name="note" maxlength="120" value="${h(o.note)}"></label>
      </div>
      ${isNew ? '<p class="hint">Im nächsten Schritt trägst du den Zahlungsplan ein.</p>' : ''}
      <p class="hint" id="form-err" style="color:var(--warn)"></p>
      <button class="btn" type="submit">${isNew ? 'Weiter zum Zahlungsplan' : 'Speichern'}</button>
    </form>`, sheet => {
    const form = sheet.querySelector('#of');
    let kind = o.kind || 'wohnung';
    sheet.querySelector('#kind').addEventListener('click', e => {
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      kind = b.dataset.k;
      sheet.querySelectorAll('#kind button').forEach(x => x.classList.toggle('on', x === b));
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = form.elements;
      if (!f.name.value.trim()) { sheet.querySelector('#form-err').textContent = 'Bitte einen Namen eingeben.'; return; }
      const fields = { name: f.name.value.trim(), kind, currency: f.currency.value, recipient: f.recipient.value.trim(), note: f.note.value.trim() };
      if (isNew) {
        const obj = { id: uid(), ...fields, plan: [], createdAt: new Date().toISOString() };
        data.objects.push(obj);
        await persist();
        renderMain();
        planSheet(obj.id);
      } else {
        Object.assign(o, fields);
        await persist();
        closeSheet();
        renderMain();
        toast('Gespeichert');
      }
    });
  });
}

function planSheet(id) {
  const o = data.objects.find(x => x.id === id);
  if (!o) return;
  const ps = data.payments;
  const paid = C.paidItemIds(o, ps);
  const items = C.sortedPlan(o);
  const rateCount = o.plan.filter(it => /^Rate \d+$/.test(it.label)).length;
  openSheet(`Zahlungsplan · ${o.name}`, `
    <div class="card">
      <div class="hist num"><b>Summe</b><b>${money(C.total(o), o.currency)}</b></div>
      <div class="hist num"><span>Noch offen</span><span>${money(C.rest(o, ps), o.currency)}</span></div>
    </div>
    <div class="section-h">Fälligkeiten (${items.length})</div>
    <div class="card">${items.length ? items.map(it => {
      const eff = C.effective(it);
      const isPaid = paid.has(it.id);
      const cut = eff !== it.amount && !isPaid;
      return `<div class="hist plan-row ${isPaid ? 'is-paid' : ''}">
        <div><div>${h(it.label)}${maintTag(it)}</div><div class="small muted">${dateDE(it.date)}${isPaid ? ' · bezahlt' : ''}${cut ? ' · durch Sondertilgung gekürzt' : ''}</div></div>
        <div style="display:flex;align-items:center"><span class="num" style="font-weight:600">${cut ? `<s class="muted small">${money(it.amount, o.currency)}</s> ` : ''}${money(isPaid ? it.amount : eff, o.currency)}</span>
        ${isPaid ? '<span class="del" aria-hidden="true">✓</span>' : `<button class="del" data-del-item="${h(it.id)}" aria-label="Fälligkeit löschen">×</button>`}</div>
      </div>`;
    }).join('') : '<div class="muted">Noch leer. Unten Raten hinzufügen.</div>'}</div>

    <div class="section-h">Regelmäßige Raten hinzufügen</div>
    <form id="gen" class="card" style="padding:0" autocomplete="off">
      <label class="field"><span>Erste Fälligkeit</span><input name="first" type="date" required></label>
      <label class="field"><span>Betrag je Rate (${o.currency})</span><input name="amount" inputmode="decimal" required placeholder="z. B. 45.000"></label>
      <label class="field"><span>Anzahl Raten</span><input name="count" type="number" inputmode="numeric" min="1" max="600" required></label>
      <label class="field"><span>Abstand</span><select name="every"><option value="1">monatlich</option><option value="3" selected>alle 3 Monate</option><option value="6">alle 6 Monate</option><option value="12">jährlich</option></select></label>
      <label class="field"><span>Nummerierung ab</span><input name="startNo" type="number" inputmode="numeric" min="1" value="${rateCount + 1}"></label>
      <div style="padding:0 16px 16px"><button class="btn" type="submit">Raten hinzufügen</button></div>
    </form>

    <div class="section-h">Einzelne Zahlung hinzufügen</div>
    <form id="one" class="card" style="padding:0" autocomplete="off">
      <label class="field"><span>Bezeichnung</span><input name="label" required maxlength="40" placeholder="z. B. Anzahlung, Sonderrate"></label>
      <label class="field"><span>Fällig am</span><input name="date" type="date" required></label>
      <label class="field"><span>Betrag (${o.currency})</span><input name="amount" inputmode="decimal" required></label>
      <label class="field"><span>Art</span><select name="type"><option value="price">Kaufpreis</option><option value="maint">Wartung</option></select></label>
      <div style="padding:0 16px 16px"><button class="btn" type="submit">Hinzufügen</button></div>
    </form>

    <div class="section-h">Schon bezahlt</div>
    <form id="upto" class="card" style="padding:0">
      <label class="field"><span>Alles fällig bis einschließlich … ist bezahlt</span><input name="date" type="date" required value="${todayISO()}"></label>
      <div style="padding:0 16px 16px"><button class="btn secondary" type="submit">Als bezahlt markieren</button></div>
    </form>
    <p class="hint" id="plan-err" style="color:var(--warn)"></p>`, sheet => {
    const err = m => { const el = sheet.querySelector('#plan-err'); el.textContent = m; el.scrollIntoView({ block: 'nearest' }); };
    const reopen = async msg => { await persist(); renderMain(); const top = sheet.scrollTop; planSheet(o.id); sheetRoot.querySelector('.sheet').scrollTop = top; if (msg) toast(msg); };
    sheet.querySelector('#gen').addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target.elements;
      const amount = parseMoney(f.amount.value);
      const count = Number(f.count.value);
      if (!(amount > 0)) return err('Betrag ist ungültig.');
      if (!(count >= 1 && count <= 600)) return err('Anzahl ist ungültig.');
      o.plan.push(...C.generatePlan({ firstDate: f.first.value, amount, count, every: Number(f.every.value), startNo: Number(f.startNo.value) || 1 }, uid));
      reopen(`${count} Raten hinzugefügt`);
    });
    sheet.querySelector('#one').addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target.elements;
      const amount = parseMoney(f.amount.value);
      if (!(amount > 0)) return err('Betrag ist ungültig.');
      o.plan.push({ id: uid(), date: f.date.value, amount, label: f.label.value.trim(), type: f.type.value });
      reopen('Hinzugefügt');
    });
    sheet.querySelector('#upto').addEventListener('submit', e => {
      e.preventDefault();
      const until = e.target.elements.date.value;
      const open = C.openItems(o, data.payments).filter(it => it.date <= until);
      if (!open.length) return err('Bis zu diesem Datum ist nichts offen.');
      if (!confirm(`${open.length} Fälligkeiten bis ${dateDE(until)} als bezahlt markieren?`)) return;
      for (const it of open) data.payments.push({ id: uid(), objectId: o.id, kind: 'rate', itemId: it.id, amount: it.open, date: it.date });
      reopen(`${open.length} als bezahlt markiert`);
    });
    sheet.addEventListener('click', e => {
      const b = e.target.closest('[data-del-item]');
      if (!b) return;
      const it = o.plan.find(x => x.id === b.dataset.delItem);
      if (!it) return;
      if (Object.keys(it.cuts || {}).length) return err('Diese Fälligkeit ist durch eine Sondertilgung gekürzt. Erst die Sondertilgung löschen.');
      if (!confirm(`„${it.label}“ vom ${dateDE(it.date)} aus dem Plan löschen?`)) return;
      o.plan = o.plan.filter(x => x !== it);
      reopen('Gelöscht');
    });
  });
}

function objDetail(id) {
  const o = data.objects.find(x => x.id === id);
  if (!o) return;
  const ps = data.payments;
  const r = C.rest(o, ps);
  const open = C.openItems(o, ps);
  const nx = open[0];
  const last = open.at(-1);
  const itemOf = itemId => o.plan.find(x => x.id === itemId);
  const label = p => p.kind === 'extra' ? 'Sondertilgung' : (itemOf(p.itemId)?.label || 'Zahlung');
  const hist = C.paymentsOf(o, ps).slice().sort((a, b) => b.date.localeCompare(a.date));
  openSheet(o.name, `
    <div class="card">
      <div class="bar ${r === 0 ? 'done' : ''}" style="margin-bottom:14px"><i style="width:${(C.progress(o, ps) * 100).toFixed(1)}%"></i></div>
      <div class="facts num">
        <div><div class="label">Restschuld</div><div class="val">${money(r, o.currency)}</div><div class="small muted">${eurHint(r, o.currency)}</div></div>
        <div><div class="label">Bezahlt</div><div class="val">${money(C.paidTotal(o, ps), o.currency)}</div></div>
        <div><div class="label">Gesamt laut Plan</div><div class="val">${money(C.total(o), o.currency)}</div></div>
        <div><div class="label">Offene Zahlungen</div><div class="val">${open.length}</div></div>
        <div><div class="label">Nächste</div><div class="val">${nx ? dateDE(nx.date) : '–'}</div><div class="small muted">${nx ? money(nx.open, o.currency) : ''}</div></div>
        <div><div class="label">Letzte</div><div class="val">${last ? dateDE(last.date) : 'erledigt'}</div></div>
      </div>
      ${o.recipient ? `<p class="small muted" style="margin:14px 0 0">Empfänger: ${h(o.recipient)}</p>` : ''}
      ${o.note ? `<p class="small muted" style="margin:6px 0 0">${h(o.note)}</p>` : ''}
    </div>
    <button class="btn" data-act="plan">Zahlungsplan ansehen / ändern</button>
    <div class="btn-row">
      <button class="btn secondary" data-act="extra" ${r === 0 ? 'disabled style="opacity:.5"' : ''}>Sondertilgung</button>
      <button class="btn secondary" data-act="edit">Bearbeiten</button>
    </div>
    ${open.length ? `<div class="section-h">Nächste Zahlungen</div><div class="card">${open.slice(0, 5).map(it => `<div class="hist num"><span>${dateDE(it.date)} · ${h(it.label)}${maintTag(it)}</span><span>${money(it.open, o.currency)}</span></div>`).join('')}</div>` : ''}
    <div class="section-h">Erledigte Zahlungen</div>
    <div class="card">${hist.length ? hist.map(p => `
      <div class="hist"><div><div>${h(label(p))}</div><div class="small muted">${dateDE(p.date)}</div></div>
      <div style="display:flex;align-items:center"><span class="num" style="font-weight:600">${money(p.amount, o.currency)}</span><button class="del" data-del="${h(p.id)}" aria-label="Zahlung löschen">×</button></div></div>`).join('') : '<div class="muted">Noch keine Zahlungen.</div>'}
    </div>
    <button class="btn danger" data-act="del-obj">Objekt löschen</button>`, sheet => {
    sheet.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'edit') objForm(o);
      if (b.dataset.act === 'plan') planSheet(o.id);
      if (b.dataset.act === 'extra') extraForm(o);
      if (b.dataset.act === 'del-obj' && confirm(`„${o.name}“ mit Plan und allen Zahlungen löschen?`)) {
        data.objects = data.objects.filter(x => x !== o);
        data.payments = data.payments.filter(p => p.objectId !== o.id);
        await persist();
        closeSheet();
        renderMain();
        toast('Gelöscht');
      }
      if (b.dataset.del) {
        const p = data.payments.find(x => x.id === b.dataset.del);
        if (!p) return;
        if (p.kind === 'extra' && !C.extraRemovable(o, data.payments, p.id)) {
          alert('Diese Sondertilgung hat Raten gekürzt, die inzwischen bezahlt sind. Erst diese Zahlungen löschen.');
          return;
        }
        if (!confirm(`„${label(p)}“ über ${money(p.amount, o.currency)} löschen?`)) return;
        if (p.kind === 'extra') C.removeExtra(o, p.id);
        data.payments = data.payments.filter(x => x !== p);
        await persist();
        renderMain();
        objDetail(o.id);
      }
    });
  });
}

function extraForm(o) {
  const r = C.rest(o, data.payments);
  openSheet('Sondertilgung', `
    <p class="muted" style="margin:0 4px 12px">${h(o.name)} · Restschuld <span class="num">${money(r, o.currency)}</span></p>
    <form id="ef">
      <div class="card" style="padding:0">
        <label class="field"><span>Betrag (${o.currency})</span><input name="amount" inputmode="decimal" required placeholder="z. B. 100.000"></label>
        <label class="field"><span>Datum</span><input name="date" type="date" required value="${todayISO()}"></label>
      </div>
      <div class="preview" id="pv">Gib einen Betrag ein, um zu sehen, wie sich das Enddatum verschiebt.</div>
      <p class="hint">Die Sondertilgung wird von den letzten Raten abgezogen. Ob dein Bauträger das genauso verrechnet, kläre am besten mit ihm.</p>
      <p class="hint" id="ef-err" style="color:var(--warn)"></p>
      <button class="btn" type="submit">Sondertilgung speichern</button>
    </form>`, sheet => {
    const form = sheet.querySelector('#ef');
    const pv = sheet.querySelector('#pv');
    form.elements.amount.addEventListener('input', () => {
      const a = parseMoney(form.elements.amount.value);
      if (!(a > 0)) { pv.textContent = 'Gib einen Betrag ein, um zu sehen, wie sich das Enddatum verschiebt.'; return; }
      if (a > r) { pv.innerHTML = `Das ist mehr als die Restschuld von <b class="num">${money(r, o.currency)}</b>.`; return; }
      const sim = C.simulateExtra(o, data.payments, a);
      pv.innerHTML = sim.after
        ? `Letzte Zahlung: ${dateDE(sim.before)} → <b>${dateDE(sim.after)}</b><br>${sim.itemsSaved ? `<b class="num">${sim.itemsSaved}</b> ${sim.itemsSaved === 1 ? 'Zahlung' : 'Zahlungen'} weniger` : 'Die letzte Zahlung wird kleiner.'}<br><span class="small">${eurHint(a, o.currency)}</span>`
        : '<b>Damit ist das Objekt komplett abbezahlt.</b>';
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const a = parseMoney(form.elements.amount.value);
      if (!(a > 0)) return (sheet.querySelector('#ef-err').textContent = 'Betrag ist ungültig.');
      if (a > r) return (sheet.querySelector('#ef-err').textContent = 'Betrag ist höher als die Restschuld.');
      const pid = uid();
      C.applyExtra(o, data.payments, a, pid);
      data.payments.push({ id: pid, objectId: o.id, kind: 'extra', amount: a, date: form.elements.date.value || todayISO() });
      await persist();
      closeSheet();
      renderMain();
      toast('Sondertilgung gespeichert');
    });
  });
}

// ---------- Dateien ----------
// Teilen-Menü öffnen. Muss direkt aus dem Tipp heraus aufgerufen werden, sonst blockt iOS.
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
  const ics = C.buildICS(data.objects, data.payments, money);
  const count = (ics.match(/BEGIN:VEVENT/g) || []).length;
  if (!count) return toast('Keine offenen Zahlungen');
  openSheet('Kalender', `
    <div class="card">
      <p style="margin:0">Es werden <b>${count} Termine</b> erzeugt, jeweils am Fälligkeitstag mit Erinnerung 3 Tage vorher.</p>
      <p class="small muted" style="margin:10px 0 0">Nach einer Sondertilgung ändern sich die Termine. Dann die alten Termine im Kalender löschen und neu exportieren, sonst hast du sie doppelt.</p>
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
  const iso = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  if (!d || !Array.isArray(d.objects) || !Array.isArray(d.payments)) return false;
  const okObj = d.objects.every(o => id(o.id) && typeof o.name === 'string' && /^[A-Z]{3}$/.test(o.currency) && Array.isArray(o.plan)
    && o.plan.every(it => id(it.id) && iso(it.date) && cents(it.amount) && typeof it.label === 'string' && ['price', 'maint'].includes(it.type)
      && (!it.cuts || Object.entries(it.cuts).every(([k, v]) => id(k) && cents(v)))));
  const okPay = d.payments.every(p => id(p.id) && id(p.objectId) && cents(p.amount) && ['rate', 'extra'].includes(p.kind)
    && iso(p.date) && (p.kind !== 'rate' || id(p.itemId)));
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
          if (!validData(res.data)) { sheet.querySelector('#rf-err').textContent = 'Die Sicherung ist beschädigt oder stammt aus einer älteren App-Version.'; return; }
          const n = res.data.objects.length;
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
  if (b.dataset.goto) { cursor = b.dataset.goto; return renderMain(); }
  if (b.dataset.item) {
    const [oid, iid] = b.dataset.item.split('|');
    const o = data.objects.find(x => x.id === oid);
    const it = o?.plan.find(x => x.id === iid);
    if (!it) return;
    const st = C.itemStatus(o, data.payments, it);
    if (st.status === 'paid') {
      if (!confirm(`„${it.label}“ für „${o.name}“ wieder als offen markieren?`)) return;
      data.payments = data.payments.filter(p => p !== st.payment);
    } else if (st.status !== 'covered') {
      data.payments.push({ id: uid(), objectId: o.id, kind: 'rate', itemId: it.id, amount: st.amount, date: todayISO() });
      toast(C.rest(o, data.payments) === 0 ? `🎉 ${o.name} ist abbezahlt!` : 'Als bezahlt markiert');
    }
    await persist();
    return renderMain();
  }
  if (b.dataset.cur && tab === 'calc') {
    calcState.cur = b.dataset.cur;
    if (b.dataset.quick) { calcState.amount = moneyInput(Number(b.dataset.quick)); calcState.dir = 'toEUR'; }
    return renderMain();
  }
  switch (b.dataset.act) {
    case 'new-obj': return objForm();
    case 'prev': cursor = C.addMonths(cursor, -1); return renderMain();
    case 'next': cursor = C.addMonths(cursor, 1); return renderMain();
    case 'today': cursor = C.monthKey(new Date()); return renderMain();
    case 'c-swap': calcState.dir = calcState.dir === 'toEUR' ? 'fromEUR' : 'toEUR'; return renderMain();
    case 'fx-refresh': {
      b.textContent = 'Lädt …';
      const next = await FX.refresh(true);
      if (next) { fx = next; toast(`Kurs vom ${dateDE(fx.date)}`); } else toast('Kein Internet – Kurs nicht geladen');
      return renderMain();
    }
    case 'own-save': {
      const v = Number(String(document.getElementById('c-own').value).replace(/\./g, '').replace(',', '.'));
      if (!(v > 0)) return toast('Bitte einen gültigen Kurs eingeben');
      data.fxOverride = { ...override(), [calcState.cur]: v };
      await persist();
      toast('Eigener Kurs gilt jetzt überall');
      return renderMain();
    }
    case 'own-reset': {
      const { [calcState.cur]: _, ...restOv } = override();
      data.fxOverride = restOv;
      await persist();
      toast('Tageskurs gilt wieder');
      return renderMain();
    }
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

app.addEventListener('input', e => {
  if (e.target.id === 'c-amt') { calcState.amount = e.target.value; updateCalc(); }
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
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

lock();

// iOS ignoriert user-scalable=no teilweise. Pinch-Gesten hier selbst abfangen. Doppeltipp-Zoom verhindert touch-action im CSS.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
