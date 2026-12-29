// Fonctions pures : durées, texte, calculatrice, découpage d'arguments.
const { tokenize, calc, levenshtein } = require("../../util");

const UNITS = { s: 1e3, sec: 1e3, m: 6e4, min: 6e4, mn: 6e4, h: 36e5, j: 864e5, d: 864e5, sem: 6048e5, w: 6048e5, mo: 2592e6 };

// "10m", "1h30m", "7j" -> millisecondes ; null si invalide. L'unité est obligatoire.
function parseDuration(input) {
  const text = String(input ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!/^(\d+(sec|sem|min|mn|mo|s|m|h|j|d|w))+$/.test(text)) return null;
  let total = 0;
  for (const [, n, u] of text.matchAll(/(\d+)(sec|sem|min|mn|mo|s|m|h|j|d|w)/g)) total += Number(n) * UNITS[u];
  return total > 0 && Number.isSafeInteger(total) ? total : null;
}

function fmtDuration(ms) {
  let rest = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (!rest) return "0s";
  const parts = [];
  for (const [label, size] of [["j", 86400], ["h", 3600], ["min", 60], ["s", 1]]) {
    const n = Math.floor(rest / size);
    if (n) { parts.push(n + label); rest -= n * size; }
  }
  return parts.slice(0, 3).join(" ");
}

// "3/1m" -> { n: 3, per: 60000 }
function parseRate(input) {
  const m = String(input ?? "").trim().match(/^(\d{1,3})\s*\/\s*(\S+)$/);
  const per = m && parseDuration(m[2]);
  return m && per && Number(m[1]) > 0 ? { n: Number(m[1]), per } : null;
}

const truncate = (text, max) => { const s = String(text ?? ""); return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)) + "…"; };
const ts = (ms, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;
const num = n => Number(n || 0).toLocaleString("fr-FR").replace(/\u202f/g, " ");
const slug = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
const bar = (ratio, size = 12) => { const n = Math.round(Math.min(1, Math.max(0, ratio || 0)) * size); return "▰".repeat(n) + "▱".repeat(size - n); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const pick = list => list[Math.floor(Math.random() * list.length)];
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = randInt(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plural = (n, word) => `${num(n)} ${word}${Math.abs(n) > 1 ? "s" : ""}`;
const isUrl = s => { try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } };

const EMOJI = /^(<a?:\w+:\d+>|\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]*|[\u{1f1e6}-\u{1f1ff}]{2})$/u; // un seul emoji, normal ou du serveur

// Compteur sur fenêtre glissante : hit() renvoie les entrées encore dans la fenêtre.
class Windows {
  constructor() { this.map = new Map(); }
  hit(key, per, value = 1) {
    const now = Date.now();
    const list = (this.map.get(key) || []).filter(e => now - e.at < per);
    list.push({ at: now, value });
    this.map.set(key, list);
    if (this.map.size > 5000) for (const [k, v] of this.map) if (now - v[v.length - 1].at > 36e5) this.map.delete(k);
    return list;
  }
  clear(key) { this.map.delete(key); }
}

module.exports = { tokenize, calc, levenshtein, parseDuration, fmtDuration, parseRate, truncate, ts, num, slug, bar, sleep, chunk, pick, randInt, shuffle, plural, isUrl, EMOJI, Windows };
