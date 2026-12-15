// Verschlüsselter Speicher. Die Daten liegen nur als AES-GCM-verschlüsselter
// Block im Gerät. Der Schlüssel wird mit PBKDF2 aus der PIN abgeleitet und
// existiert nur im Arbeitsspeicher, solange die App entsperrt ist.

const KEY = 'rp.vault';
const ITER = 310000;
const enc = new TextEncoder();
const dec = new TextDecoder();

// In Stücken umwandeln: Safari erlaubt nur ca. 65.000 Argumente pro Funktionsaufruf.
const b64 = buf => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(s);
};
const unb64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));

async function deriveKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

export function emptyData() {
  return { objects: [], payments: [] };
}

export function hasVault() {
  return !!localStorage.getItem(KEY);
}

export function readVault() {
  return JSON.parse(localStorage.getItem(KEY));
}

export function wipe() {
  localStorage.removeItem(KEY);
}

// Offene Sitzung: hält den Schlüssel im Speicher, damit nicht jedes Speichern neu ableiten muss.
export class Session {
  constructor(key, salt) { this.key = key; this.salt = salt; }

  static async create(pin) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return new Session(await deriveKey(pin, salt), salt);
  }

  static async unlock(vault, pin) {
    const salt = unb64(vault.salt);
    const key = await deriveKey(pin, salt);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, key, unb64(vault.ct));
    return { session: new Session(key, salt), data: JSON.parse(dec.decode(plain)) };
  }

  async seal(data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(data)));
    return { app: 'ratenplaner', v: 1, salt: b64(this.salt), iv: b64(iv), ct: b64(ct) };
  }

  async save(data) {
    localStorage.setItem(KEY, JSON.stringify(await this.seal(data)));
  }
}
