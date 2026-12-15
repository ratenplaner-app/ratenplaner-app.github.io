// Tageskurse gegenüber Euro. Quelle: fawazahmed0/currency-api (kostenlos, ohne Konto, frei nutzbar).
// Es wird nur die Kursliste abgerufen; Beträge verlassen das Gerät nie.
// Kurse sind nicht geheim und liegen deshalb unverschlüsselt im Gerät, damit sie offline da sind.

const KEY = 'rp.fx';
const URLS = [
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/eur.min.json',
  'https://latest.currency-api.pages.dev/v1/currencies/eur.min.json'
];
const KEEP = ['EGP', 'USD', 'GBP', 'CHF', 'TRY', 'AED', 'SAR'];

export function cached() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Einmal pro Tag neu laden. Bei Fehler bleibt der letzte bekannte Kurs.
export async function refresh(force = false) {
  const c = cached();
  if (!force && c && c.fetched === todayISO()) return c;
  for (const url of URLS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      const rates = {};
      for (const k of KEEP) {
        const v = j.eur?.[k.toLowerCase()];
        if (typeof v === 'number' && v > 0) rates[k] = v;
      }
      if (!Object.keys(rates).length) continue;
      const out = { date: j.date, fetched: todayISO(), rates };
      localStorage.setItem(KEY, JSON.stringify(out));
      return out;
    } catch { /* nächste Quelle */ }
  }
  return c;
}

// Kurs: wie viele Einheiten der Währung 1 Euro kostet. Eigener Kurs hat Vorrang.
export function rateFor(cur, fx, override) {
  if (cur === 'EUR') return 1;
  return override?.[cur] || fx?.rates?.[cur] || null;
}

export function toEUR(cents, cur, fx, override) {
  const r = rateFor(cur, fx, override);
  return r ? Math.round(cents / r) : null;
}

export function fromEUR(cents, cur, fx, override) {
  const r = rateFor(cur, fx, override);
  return r ? Math.round(cents * r) : null;
}
