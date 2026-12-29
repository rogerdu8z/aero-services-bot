// Images générées : carte de bienvenue, carte de niveau, bannières de panneaux.
// Toutes les fonctions renvoient null en cas de souci : le bot envoie alors un embed classique.
const fs = require("fs");
const path = require("path");
const store = require("../core/store");
const { themeOf, accentOf } = require("../core/themes");
const { num } = require("../core/util");

let K = null;
try {
  K = require("@napi-rs/canvas");
  const dir = path.join(__dirname, "..", "assets", "fonts");
  // Une famille par graisse : le rendu ne dépend pas des polices de l'hébergeur.
  for (const f of fs.readdirSync(dir)) { const m = f.match(/-(latin|latin-ext)-(\d+)-/); if (m) K.GlobalFonts.registerFromPath(path.join(dir, f), `Carte${m[2]}${m[1] === "latin" ? "" : "x"}`); }
} catch (e) { K = null; console.warn("[images] module indisponible, embeds classiques :", e.message); }

const font = (w, px) => `${px}px Carte${w}, Carte${w}x, "Segoe UI", "Noto Sans", "DejaVu Sans", sans-serif`;
// Les pseudos en « 𝓵𝓮𝓽𝓽𝓻𝓮𝓼 » redeviennent lisibles ; les emojis, absents de la police, sont retirés.
const clean = (s, or = "Membre") => String(s || "").replace(/<a?:\w+:\d+>/g, "").normalize("NFKC").replace(/[\p{Extended_Pictographic}\p{Cf}\ufe0f\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}]/gu, "").replace(/\s+/g, " ").trim() || or;

async function picture(url) {
  if (!url || new URL(url).hostname !== "cdn.discordapp.com") return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    return r.ok ? await K.loadImage(Buffer.from(await r.arrayBuffer())) : null;
  } catch { return null; }
}

function text(g, s, x, y, max, { w = 600, px = 32, min = 18, color = "#fff", align = "left" } = {}) {
  g.textAlign = align; g.fillStyle = color;
  do g.font = font(w, px); while (g.measureText(s).width > max && (px -= 2) >= min);
  while (g.measureText(s).width > max && s.length > 2) s = s.replace(/…$/, "").slice(0, -1) + "…";
  g.fillText(s, x, y);
  return g.measureText(s).width;
}

async function base(gid, w, h, custom) {
  const cfg = store.guild(gid), t = custom || themeOf(cfg), accent = custom ? custom.accent : accentOf(cfg), canvas = K.createCanvas(w, h), g = canvas.getContext("2d");
  g.beginPath(); g.roundRect(0, 0, w, h, 28); g.clip();
  const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, t.bg[0]); grad.addColorStop(1, t.bg[1]);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  const photo = t.image && store.media.get(gid, t.draft ? "theme-draft" : "theme"), img = photo && await K.loadImage(photo).catch(() => null);
  if (img) { // image de fond recadrée, assombrie par le dégradé pour garder le texte lisible
    const k = Math.max(w / img.width, h / img.height); g.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    g.globalAlpha = 0.62; g.fillStyle = grad; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  }
  g.fillStyle = accent;
  if (!img) for (const [x, y, r, a] of [[w * 0.95, h * 0.05, h * 0.62, 0.10], [w * 0.78, h * 1.08, h * 0.5, 0.08], [w * 0.02, h * 1.02, h * 0.4, 0.07]]) { g.globalAlpha = a; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.fillRect(0, h - 8, w, 8);
  return { canvas, g, accent, color: t.text, soft: t.text + "b8", bg: t.bg[0] };
}

function round(g, img, name, x, y, r, accent, bg) {
  g.fillStyle = accent; g.beginPath(); g.arc(x, y, r + 7, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
  if (img) g.drawImage(img, x - r, y - r, r * 2, r * 2);
  else { g.fillStyle = bg; g.fillRect(x - r, y - r, r * 2, r * 2); text(g, clean(name, "?")[0].toUpperCase(), x, y + r * 0.36, r * 2, { w: 800, px: Math.round(r), align: "center", color: accent }); }
  g.restore();
}

// Pas plus de 3 images à la fois : pendant un raid, le bot garde sa puissance pour se défendre.
let busy = 0;
const safe = fn => async (...args) => {
  if (!K || busy >= 3) return null;
  busy++;
  try { return await fn(...args); } catch (e) { console.warn("[images]", e.message); return null; } finally { busy--; }
};
const avatar = m => picture(m.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }));

// Carte « une personne » : arrivée, départ, niveau, anniversaire, boost.
const person = async (member, { top, sub, label, big }, custom) => {
  const { canvas, g, accent, color, soft, bg } = await base(member.guild.id, 1000, 340, custom), right = big ? 952 - text(g, big, 952, 208, 260, { w: 800, px: 130, align: "right", color: accent }) - 30 : 955, max = right - 335;
  round(g, await avatar(member), member.displayName, 180, 166, 104, accent, bg);
  text(g, top, 335, 112, max, { w: 800, px: 30, color: accent });
  text(g, clean(member.displayName, member.user.username), 333, 182, max, { w: 800, px: 64, min: 26, color });
  text(g, sub, 335, 228, max, { w: 400, px: 28, color: soft });
  if (label) {
    g.font = font(600, 22); const w = Math.min(max, g.measureText(label).width + 36);
    g.fillStyle = accent; g.globalAlpha = 0.22; g.beginPath(); g.roundRect(335, 252, w, 42, 21); g.fill(); g.globalAlpha = 1;
    text(g, label, 353, 281, w - 36, { px: 22, color });
  }
  return canvas.encode("png");
};
const home = m => clean(m.guild.name, "le serveur"), count = m => `Membre n° ${num(m.guild.memberCount)}`;
const welcome = safe(m => person(m, { top: "BIENVENUE", sub: `sur ${home(m)}`, label: count(m) }));
const leave = safe(m => person(m, { top: "À BIENTÔT", sub: `a quitté ${home(m)}`, label: `Nous sommes ${num(m.guild.memberCount)} membres` }));
const levelup = safe((m, level) => person(m, { top: "NIVEAU SUPÉRIEUR", sub: `passe au niveau ${level}`, big: String(level) }));
const birthday = safe(m => person(m, { top: "JOYEUX ANNIVERSAIRE", sub: `de la part de ${home(m)}` }));
const boost = safe(m => person(m, { top: "MERCI POUR TON BOOST", sub: `tu soutiens ${home(m)}`, label: `${num(m.guild.premiumSubscriptionCount || 0)} boost${m.guild.premiumSubscriptionCount > 1 ? "s" : ""} sur le serveur` }));
const sample = safe((m, theme) => person(m, { top: "BIENVENUE", sub: `sur ${home(m)}`, label: count(m) }, theme));

const panelBox = (g, x, y, w, h, color, a = 0.1) => { g.globalAlpha = a; g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, 18); g.fill(); g.globalAlpha = 1; };

const profile = safe(async (member, { level, since, stats, badges }) => {
  const { canvas, g, accent, color, soft, bg } = await base(member.guild.id, 1000, 590);
  round(g, await avatar(member), member.displayName, 150, 146, 88, accent, bg);
  let max = 667;
  if (level) { const lw = text(g, String(level.level), 952, 104, 220, { w: 800, px: 72, align: "right", color: accent }); text(g, "NIVEAU", 940 - lw, 104, 200, { px: 22, align: "right", color: soft }); max = 550 - lw; }
  text(g, clean(member.displayName, member.user.username), 285, level ? 98 : 140, max, { w: 800, px: 44, min: 22, color });
  text(g, [level?.pos && `Rang n° ${level.pos}`, since].filter(Boolean).join("   ·   "), 285, level ? 146 : 182, 667, { w: 400, px: 22, color: soft });
  if (level) {
    g.globalAlpha = 0.18; g.fillStyle = color; g.beginPath(); g.roundRect(285, 172, 667, 26, 13); g.fill(); g.globalAlpha = 1;
    g.fillStyle = accent; g.beginPath(); g.roundRect(285, 172, Math.max(26, 667 * Math.min(1, level.rest / level.next)), 26, 13); g.fill();
    text(g, `${num(level.rest)} / ${num(level.next)} XP`, 285, 230, 400, { px: 20, color: soft });
  }
  stats.forEach(([v, n], i) => { const x = 48 + i * 230; panelBox(g, x, 270, 214, 104, color); text(g, v, x + 107, 322, 190, { w: 800, px: 36, min: 16, align: "center", color }); text(g, n, x + 107, 354, 190, { w: 400, px: 20, align: "center", color: soft }); });
  panelBox(g, 48, 394, 904, 160, color);
  if (!badges.length) text(g, "Aucun badge pour l'instant", 500, 484, 800, { w: 400, px: 26, align: "center", color: soft });
  const shown = badges.slice(0, badges.length > 7 ? 6 : 7), step = 904 / 7;
  shown.forEach((b, i) => medal(g, 48 + step * (i + 0.5), 456, b, color, step - 14));
  if (badges.length > 7) text(g, `+${badges.length - 6}`, 48 + step * 6.5, 470, step, { w: 800, px: 40, align: "center", color });
  return canvas.encode("png");
});

function medal(g, x, y, b, color, max) {
  g.fillStyle = b.color; g.beginPath(); g.arc(x, y, 40, 0, 7); g.fill();
  g.strokeStyle = "#ffffff80"; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 32, 0, 7); g.stroke();
  text(g, b.short, x, y + 8, 56, { w: 800, px: 22, min: 12, align: "center", color: "#1d1626" });
  g.font = font(600, 17); // nom trop long : sur deux lignes plutôt qu'en tout petit
  const cutAt = g.measureText(b.name).width > max ? b.name.lastIndexOf(" ") : -1, lines = cutAt > 0 ? [b.name.slice(0, cutAt), b.name.slice(cutAt + 1)] : [b.name];
  lines.forEach((l, i) => text(g, l, x, y + 66 + i * 20, max, { px: 17, min: 12, align: "center", color }));
}

// Classement : podium pour les 3 premiers, puis une ligne par membre. rows : { name, url, value }
const top = safe(async (guild, title, rows) => {
  const rest = rows.slice(3), h = 400 + rest.length * 66 + (rest.length ? 24 : 0), { canvas, g, accent, color, soft, bg } = await base(guild.id, 1000, h), pics = await Promise.all(rows.map(r => picture(r.url)));
  text(g, title, 48, 62, 900, { w: 800, px: 34, color: accent });
  for (const [i, x, y, r, ring] of [[0, 500, 178, 84, "#f2c14e"], [1, 200, 200, 66, "#c3c9d1"], [2, 800, 200, 66, "#cd7f32"]]) {
    if (!rows[i]) continue;
    round(g, pics[i], rows[i].name, x, y, r, ring, bg);
    g.fillStyle = ring; g.beginPath(); g.arc(x + r * 0.72, y + r * 0.72, 24, 0, 7); g.fill(); text(g, String(i + 1), x + r * 0.72, y + r * 0.72 + 10, 40, { w: 800, px: 28, align: "center", color: "#1d1626" });
    text(g, clean(rows[i].name), x, 324, 280, { w: 800, px: i ? 28 : 34, min: 18, align: "center", color }); text(g, rows[i].value, x, 360, 280, { w: 400, px: 22, align: "center", color: soft });
  }
  rest.forEach((r, n) => {
    const y = 400 + n * 66; panelBox(g, 48, y, 904, 58, color, n % 2 ? 0.05 : 0.1);
    text(g, String(n + 4), 88, y + 38, 50, { w: 800, px: 26, align: "center", color: accent });
    round(g, pics[n + 3], r.name, 146, y + 29, 19, accent, bg);
    const vw = text(g, r.value, 930, y + 38, 380, { w: 400, px: 22, align: "right", color: soft });
    text(g, clean(r.name), 186, y + 38, 720 - vw, { px: 26, color });
  });
  return canvas.encode("png");
});

const rank = safe(async (member, { level, rest, next, pos, msgs, voice }) => {
  const { canvas, g, accent, color, soft, bg } = await base(member.guild.id, 1000, 300);
  round(g, await avatar(member), member.displayName, 150, 146, 88, accent, bg);
  const lw = text(g, String(level), 952, 104, 220, { w: 800, px: 72, align: "right", color: accent });
  text(g, "NIVEAU", 940 - lw, 104, 200, { px: 22, align: "right", color: soft });
  text(g, clean(member.displayName, member.user.username), 285, 98, 640 - lw - 90, { w: 800, px: 42, min: 22, color });
  text(g, [pos && `Rang n° ${pos}`, `${num(msgs)} messages`, voice && `${voice} en vocal`].filter(Boolean).join("   ·   "), 285, 146, 667, { w: 400, px: 22, color: soft });
  g.globalAlpha = 0.18; g.fillStyle = color; g.beginPath(); g.roundRect(285, 176, 667, 34, 17); g.fill(); g.globalAlpha = 1;
  const fill = Math.max(34, 667 * Math.min(1, rest / next)); g.fillStyle = accent; g.beginPath(); g.roundRect(285, 176, fill, 34, 17); g.fill();
  text(g, `${num(rest)} / ${num(next)} XP`, 285, 250, 400, { px: 22, color });
  text(g, `encore ${num(next - rest)} XP`, 952, 250, 300, { w: 400, px: 22, align: "right", color: soft });
  return canvas.encode("png");
});

const banner = safe(async (guild, title) => {
  const { canvas, g, accent, color, soft, bg } = await base(guild.id, 1200, 300), icon = guild.iconURL({ extension: "png", forceStatic: true, size: 256 });
  round(g, icon && await picture(icon), guild.name, 165, 146, 82, accent, bg);
  text(g, clean(title, guild.name), 300, 158, 850, { w: 800, px: 68, min: 30, color });
  text(g, clean(guild.name, ""), 303, 206, 850, { w: 400, px: 30, color: soft });
  return canvas.encode("png");
});

// Réduit une image envoyée par le staff avant de la garder.
const shrink = safe(async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(10e3) }), img = await K.loadImage(Buffer.from(await r.arrayBuffer()));
  const k = Math.min(1, 1200 / img.width), c = K.createCanvas(Math.round(img.width * k), Math.round(img.height * k));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.encode("webp", 85);
});

module.exports = { welcome, leave, levelup, birthday, boost, sample, profile, top, rank, banner, shrink, clean, available: () => !!K };
