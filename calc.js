// Rechenlogik für Zahlungspläne.
// Jedes Objekt hat einen Plan: Liste aus Fälligkeiten { id, date "YYYY-MM-DD", amount (Cent), label, type }.
// type: 'price' (Kaufpreis) oder 'maint' (Wartung).
// Zahlungen: { id, objectId, kind: 'rate' | 'extra', amount, date, itemId? }.
//   'rate'  = eine Fälligkeit bezahlt (itemId zeigt auf den Plan-Eintrag)
//   'extra' = Sondertilgung; sie kürzt die letzten offenen Fälligkeiten (item.cuts[paymentId]).
// Beträge in Cent (Ganzzahlen), damit keine Rundungsfehler entstehen.

export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
}

export function toISO(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function monthKey(date) {
  const d = typeof date === 'string' ? parseDate(date) : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function monthDiff(a, b) {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb * 12 + mb) - (ya * 12 + ma);
}

// Datum plus n Monate; der 31. wird im kürzeren Monat zum letzten Tag.
export function addMonthsISO(iso, n, day) {
  const d = parseDate(iso);
  const want = day || d.getDate();
  const key = addMonths(monthKey(d), n);
  const [y, m] = key.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return toISO(new Date(y, m - 1, Math.min(want, last)));
}

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function effective(item) {
  const cut = Object.values(item.cuts || {}).reduce((s, x) => s + x, 0);
  return Math.max(0, item.amount - cut);
}

export function sortedPlan(obj) {
  return obj.plan.map((it, i) => ({ it, i }))
    .sort((a, b) => a.it.date.localeCompare(b.it.date) || a.i - b.i)
    .map(x => x.it);
}

export function paymentsOf(obj, payments) {
  return payments.filter(p => p.objectId === obj.id);
}

export function paidItemIds(obj, payments) {
  return new Set(paymentsOf(obj, payments).filter(p => p.kind === 'rate').map(p => p.itemId));
}

export function total(obj) {
  return obj.plan.reduce((s, it) => s + it.amount, 0);
}

export function paidTotal(obj, payments) {
  return paymentsOf(obj, payments).reduce((s, p) => s + p.amount, 0);
}

// Offene Fälligkeiten in Datumsreihenfolge, mit dem noch offenen Betrag.
export function openItems(obj, payments) {
  const paid = paidItemIds(obj, payments);
  return sortedPlan(obj).filter(it => !paid.has(it.id)).map(it => ({ ...it, open: effective(it) })).filter(it => it.open > 0);
}

export function rest(obj, payments) {
  return openItems(obj, payments).reduce((s, it) => s + it.open, 0);
}

export function progress(obj, payments) {
  const t = total(obj);
  return t > 0 ? Math.min(1, Math.max(0, 1 - rest(obj, payments) / t)) : 0;
}

export function nextItem(obj, payments) {
  return openItems(obj, payments)[0] || null;
}

export function lastItem(obj, payments) {
  return openItems(obj, payments).at(-1) || null;
}

export function itemStatus(obj, payments, item, today = new Date()) {
  const pay = paymentsOf(obj, payments).find(p => p.kind === 'rate' && p.itemId === item.id);
  if (pay) return { status: 'paid', amount: pay.amount, payment: pay };
  const open = effective(item);
  if (open <= 0) return { status: 'covered', amount: 0 };
  return { status: parseDate(item.date) < startOfDay(today) ? 'overdue' : 'open', amount: open };
}

export function overdue(obj, payments, today = new Date()) {
  const t = startOfDay(today);
  return openItems(obj, payments).filter(it => parseDate(it.date) < t);
}

// Alle Fälligkeiten eines Monats über alle Objekte.
export function itemsInMonth(objects, payments, key, today = new Date()) {
  const out = [];
  for (const o of objects) {
    for (const it of sortedPlan(o)) {
      if (monthKey(it.date) !== key) continue;
      const st = itemStatus(o, payments, it, today);
      if (st.status !== 'covered') out.push({ o, it, ...st });
    }
  }
  return out.sort((a, b) => a.it.date.localeCompare(b.it.date));
}

// Sondertilgung: von der letzten offenen Fälligkeit rückwärts kürzen. Ändert obj.plan.
export function applyExtra(obj, payments, amount, paymentId) {
  let left = amount;
  const open = openItems(obj, payments).reverse();
  for (const o of open) {
    if (left <= 0) break;
    const item = obj.plan.find(x => x.id === o.id);
    const take = Math.min(left, o.open);
    item.cuts = { ...(item.cuts || {}), [paymentId]: take };
    left -= take;
  }
  return amount - left;
}

export function removeExtra(obj, paymentId) {
  for (const it of obj.plan) {
    if (it.cuts && paymentId in it.cuts) {
      const { [paymentId]: _, ...restCuts } = it.cuts;
      it.cuts = restCuts;
    }
  }
}

// Darf die Sondertilgung gelöscht werden? Nicht, wenn eine gekürzte Fälligkeit inzwischen bezahlt ist.
export function extraRemovable(obj, payments, paymentId) {
  const paid = paidItemIds(obj, payments);
  return !obj.plan.some(it => it.cuts && paymentId in it.cuts && paid.has(it.id));
}

export function simulateExtra(obj, payments, amount) {
  const clone = { ...obj, plan: obj.plan.map(it => ({ ...it, cuts: { ...(it.cuts || {}) } })) };
  const before = openItems(obj, payments);
  applyExtra(clone, payments, amount, '__sim');
  const after = openItems(clone, payments);
  return {
    before: before.at(-1)?.date || null,
    after: after.at(-1)?.date || null,
    itemsSaved: before.length - after.length
  };
}

// Plan erzeugen: Anzahl Raten mit festem Abstand in Monaten.
export function generatePlan({ firstDate, amount, count, every = 1, label = 'Rate', startNo = 1, type = 'price' }, makeId) {
  const day = parseDate(firstDate).getDate();
  return Array.from({ length: count }, (_, i) => ({
    id: makeId(),
    date: addMonthsISO(firstDate, i * every, day),
    amount,
    label: `${label} ${startNo + i}`,
    type
  }));
}

export function summary(objects, payments, today = new Date()) {
  const byCur = {};
  let next = null, lastEnd = null;
  const t = startOfDay(today);
  const in12 = toISO(new Date(t.getFullYear() + 1, t.getMonth(), t.getDate()));
  for (const o of objects) {
    const c = (byCur[o.currency] ||= { total: 0, rest: 0, overdue: 0, next12: 0 });
    c.total += total(o);
    const open = openItems(o, payments);
    for (const it of open) {
      c.rest += it.open;
      if (parseDate(it.date) < t) c.overdue += it.open;
      if (it.date <= in12) c.next12 += it.open;
    }
    const n = open.find(it => parseDate(it.date) >= t);
    if (n && (!next || n.date < next.it.date)) next = { o, it: n };
    const l = open.at(-1);
    if (l && (!lastEnd || l.date > lastEnd)) lastEnd = l.date;
  }
  for (const c of Object.values(byCur)) c.paid = c.total - c.rest;
  return { byCur, next, lastEnd };
}

// Kalenderdatei (iCalendar) mit allen offenen Fälligkeiten und Erinnerung 3 Tage vorher.
export function buildICS(objects, payments, fmtMoney) {
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ratenplaner//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Ratenplaner'];
  for (const o of objects) {
    for (const it of openItems(o, payments)) {
      const d = parseDate(it.date);
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      const title = `${o.name} – ${it.label}: ${fmtMoney(it.open, o.currency)}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${o.id}-${it.id}@ratenplaner`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(d)}`,
        `DTEND;VALUE=DATE:${ymd(next)}`,
        `SUMMARY:${esc(title)}`,
        `DESCRIPTION:${esc(o.recipient ? 'Empfänger: ' + o.recipient : 'Ratenzahlung')}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, 'TRIGGER:-P3D', 'END:VALARM',
        'END:VEVENT'
      );
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
