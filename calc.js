// Rechenlogik: feste Monatsraten ohne Zinsen.
// Ein Monat wird als Schlüssel "YYYY-MM" geführt. Beträge in Cent (Ganzzahlen),
// damit keine Rundungsfehler entstehen.

export function monthKey(date) {
  const d = typeof date === 'string' ? parseDate(date) : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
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

// Fälligkeitsdatum eines Monats; Tag 31 im Februar wird zum letzten Tag.
export function dueDate(key, dueDay) {
  const [y, m] = key.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(dueDay, last));
}

export function toISO(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function paymentsOf(obj, payments) {
  return payments.filter(p => p.objectId === obj.id);
}

export function paidTotal(obj, payments) {
  return paymentsOf(obj, payments).reduce((s, p) => s + p.amount, 0);
}

export function rest(obj, payments) {
  return Math.max(0, obj.total - paidTotal(obj, payments));
}

// Ab diesem Monat führt die App Buch. Frühere Monate sind über
// "bisher bezahlt" abgedeckt.
export function startMonth(obj) {
  const first = monthKey(obj.firstDate);
  return monthDiff(first, obj.trackFrom) > 0 ? obj.trackFrom : first;
}

function rateMonths(obj, payments) {
  return new Set(paymentsOf(obj, payments).filter(p => p.kind === 'rate').map(p => p.month));
}

// Restplan: welche Monate noch eine Rate brauchen, mit Betrag.
export function schedule(obj, payments) {
  let left = rest(obj, payments);
  const paid = rateMonths(obj, payments);
  const out = [];
  let key = startMonth(obj);
  let guard = 0;
  while (left > 0 && guard < 1200) {
    if (!paid.has(key)) {
      const amount = Math.min(obj.rate, left);
      out.push({ month: key, amount });
      left -= amount;
    }
    key = addMonths(key, 1);
    guard++;
  }
  return out;
}

export function endMonth(obj, payments) {
  const s = schedule(obj, payments);
  return s.length ? s[s.length - 1].month : null;
}

export function progress(obj, payments) {
  return obj.total > 0 ? Math.min(1, paidTotal(obj, payments) / obj.total) : 0;
}

// Status eines Objekts in einem bestimmten Monat.
export function monthStatus(obj, payments, key, today = new Date()) {
  const ratePay = paymentsOf(obj, payments).find(p => p.kind === 'rate' && p.month === key);
  if (ratePay) return { status: 'paid', amount: ratePay.amount, payment: ratePay };
  const entry = schedule(obj, payments).find(s => s.month === key);
  if (!entry) return { status: 'none', amount: 0 };
  const due = dueDate(key, obj.dueDay);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return { status: due < todayStart ? 'overdue' : 'open', amount: entry.amount, due };
}

export function overdue(obj, payments, today = new Date()) {
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return schedule(obj, payments).filter(s => dueDate(s.month, obj.dueDay) < todayStart);
}

// Was würde eine Sondertilgung am Enddatum ändern?
export function simulateExtra(obj, payments, amount) {
  const sim = [...payments, { objectId: obj.id, kind: 'extra', amount }];
  const a = schedule(obj, payments), b = schedule(obj, sim);
  return {
    before: a.length ? a[a.length - 1].month : null,
    after: b.length ? b[b.length - 1].month : null,
    ratesSaved: a.length - b.length
  };
}

export function summary(objects, payments, today = new Date()) {
  const thisMonth = monthKey(today);
  let totalRest = 0, totalAll = 0, monthly = 0, lastEnd = null, overdueSum = 0;
  for (const o of objects) {
    const r = rest(o, payments);
    totalRest += r;
    totalAll += o.total;
    const st = monthStatus(o, payments, thisMonth, today);
    if (st.status !== 'none') monthly += st.amount;
    const e = endMonth(o, payments);
    if (e && (!lastEnd || monthDiff(lastEnd, e) > 0)) lastEnd = e;
    overdueSum += overdue(o, payments, today).reduce((s, x) => s + x.amount, 0);
  }
  return { totalRest, totalAll, totalPaid: totalAll - totalRest, monthly, lastEnd, overdueSum };
}

// Kalenderdatei (iCalendar) mit allen offenen Fälligkeiten und Erinnerung 3 Tage vorher.
export function buildICS(objects, payments, fmt) {
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ratenplaner//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Ratenplaner'];
  for (const o of objects) {
    for (const s of schedule(o, payments)) {
      const d = dueDate(s.month, o.dueDay);
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      const title = `Rate ${o.name}: ${fmt(s.amount)}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${o.id}-${s.month}@ratenplaner`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(d)}`,
        `DTEND;VALUE=DATE:${ymd(next)}`,
        `SUMMARY:${esc(title)}`,
        `DESCRIPTION:${esc(o.recipient ? 'Empfänger: ' + o.recipient : 'Kaufpreis-Rate')}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, 'TRIGGER:-P3D', 'END:VALARM',
        'END:VEVENT'
      );
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
