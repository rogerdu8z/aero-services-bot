// Aero Services — helpers purs (sans discord.js) : tokenisation, durées, calculatrice, similarité.

// Découpe une chaîne en arguments. Les guillemets ne sont reconnus qu'en début de token
// (pour que les apostrophes françaises au milieu d'un mot restent littérales).
function tokenize(input) {
  const out = [];
  let cur = "";
  let quote = null;
  let started = false; // un token a été commencé (quote ou caractère)
  for (const ch of String(input || "")) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (!started && (ch === '"' || ch === "'")) {
      quote = ch;
      started = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (started) {
        out.push(cur);
        cur = "";
        started = false;
      }
      continue;
    }
    cur += ch;
    started = true;
  }
  if (started) out.push(cur);
  return out;
}

const UNIT_MS = { s: 1000, m: 60000, h: 3600000, j: 86400000, d: 86400000, w: 604800000 };

// "10m", "1h30m", "7j", "2d" → millisecondes. Un nombre seul utilise defaultUnit (minutes par défaut).
function parseDuration(input, { defaultUnit = "m" } = {}) {
  if (input == null) return null;
  const text = String(input).trim().toLowerCase();
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    const unit = UNIT_MS[defaultUnit];
    return Number(text) * unit;
  }
  const re = /(\d+(?:[.,]\d+)?)\s*(s|m|h|j|d|w)/g;
  let total = 0;
  let last = 0;
  let matched = false;
  let m;
  while ((m = re.exec(text))) {
    if (m.index !== last) return null; // trou entre deux unités → invalide
    matched = true;
    last = re.lastIndex;
    total += parseFloat(m[1].replace(",", ".")) * UNIT_MS[m[2]];
  }
  if (!matched || last !== text.length) return null;
  return Math.round(total);
}

function fmtDuration(ms) {
  ms = Math.max(0, Math.round(Number(ms) || 0));
  if (ms < 1000) return "0s";
  const parts = [];
  const units = [["j", 86400000], ["h", 3600000], ["m", 60000], ["s", 1000]];
  let rest = Math.floor(ms / 1000) * 1000;
  for (const [label, size] of units) {
    if (rest >= size) {
      const n = Math.floor(rest / size);
      rest -= n * size;
      parts.push(n + label);
    }
  }
  return parts.join(" ");
}

function truncate(text, max) {
  const s = String(text ?? "");
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)) + "…";
}

// Calculatrice arithmétique sans eval : + - * / % ^ ( ) et nombres décimaux.
function calc(input) {
  const s = String(input || "")
    .replace(/\s+/g, "")
    .replace(/,/g, ".")
    .replace(/[×x]/gi, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-");
  if (!s || s.length > 160) throw new Error("Expression vide ou trop longue.");
  if (!/^[0-9+\-*/%^().]+$/.test(s)) throw new Error("Caractères non autorisés (chiffres et + - * / % ^ ( ) seulement).");
  let i = 0;
  const peek = () => s[i];
  const parseExpr = () => {
    let v = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const r = parseTerm();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const parseTerm = () => {
    let v = parseUnary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = s[i++];
      const r = parseUnary();
      if ((op === "/" || op === "%") && r === 0) throw new Error("Division par zéro.");
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };
  const parseUnary = () => {
    if (peek() === "+") { i++; return parseUnary(); }
    if (peek() === "-") { i++; return -parseUnary(); }
    return parsePower();
  };
  const parsePower = () => {
    const base = parseAtom();
    if (peek() === "^") { i++; const exp = parseUnary(); return Math.pow(base, exp); }
    return base;
  };
  const parseAtom = () => {
    if (peek() === "(") {
      i++;
      const v = parseExpr();
      if (s[i++] !== ")") throw new Error("Parenthèse fermante manquante.");
      return v;
    }
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error("Nombre attendu.");
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const value = parseExpr();
  if (i !== s.length) throw new Error("Expression incomplète.");
  if (!Number.isFinite(value)) throw new Error("Résultat invalide.");
  return value;
}

function levenshtein(a, b) {
  a = String(a); b = String(b);
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

module.exports = { tokenize, parseDuration, fmtDuration, truncate, calc, levenshtein };
