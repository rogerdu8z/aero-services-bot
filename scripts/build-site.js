// Aero Services — génère le site vitrine statique dans docs/ (GitHub Pages / Cloudflare Pages).
// Sources : cheats.js + cheats.data.json (fiches, tarifs, versions), site/ (template, css, js), assets/.
// Usage : node scripts/build-site.js
const fs = require("fs");
const path = require("path");
const { CHEATS } = require("../cheats");

const ROOT = path.resolve(__dirname, "..");
const SITE = path.join(ROOT, "site");
const OUT = path.join(ROOT, "docs");
const ASSETS = path.join(ROOT, "assets");

const readJson = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
const config = readJson("site.config.json");

const UNITS = ["1 jour", "1 semaine", "1 mois", "À vie"];

const showShots = {
  sds: ["sds-esp.png", "sds-killaura.png", "sds-launcher.png"],
  tof: ["tof-esp.jpg", "tof-menu.jpg", "tof-monde.png"],
};

const cheats = CHEATS.map(c => ({
  key: c.key,
  short: c.short,
  emoji: c.emoji,
  title: c.title,
  label: c.label,
  game: c.game,
  tagline: c.tagline,
  version: c.version,
  prices: UNITS.map(unit => ({ unit, price: c.prices[unit], best: unit === "À vie" })).filter(p => p.price),
  features: c.features || [],
  latest: c.changelog?.[0] ? { version: c.changelog[0].version, title: c.changelog[0].title || "", date: c.changelog[0].date || "" } : null,
  shots: (showShots[c.key] || []).map(f => "assets/shots/" + f),
}));

function rmrf(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}
function copy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

rmrf(OUT);
fs.mkdirSync(path.join(OUT, "assets", "shots"), { recursive: true });

// Données embarquées (lues par app.js) — aucune donnée sensible.
const data = {
  config: {
    name: config.name || "Aero Services",
    tagline: config.tagline || "",
    siteUrl: config.siteUrl || "",
    discordInvite: config.discordInvite || "",
    stock: config.stock || "disponible",
    paypal: {
      label: config.paypal?.label || "PayPal — entre amis & proches",
      url: config.paypal?.url || "",
      note: config.paypal?.note || "",
    },
  },
  units: UNITS,
  cheats,
};
fs.writeFileSync(path.join(OUT, "data.js"), "window.AERO_SITE = " + JSON.stringify(data, null, 2) + ";\n", "utf8");

// Fichiers statiques
copy(path.join(SITE, "style.css"), path.join(OUT, "style.css"));
copy(path.join(SITE, "app.js"), path.join(OUT, "app.js"));
copy(path.join(ASSETS, "icon.png"), path.join(OUT, "assets", "icon.png"));
copy(path.join(ASSETS, "banner.png"), path.join(OUT, "assets", "banner.png"));
for (const file of fs.readdirSync(path.join(SITE, "shots"))) {
  if (file.endsWith(".png") || file.endsWith(".jpg")) copy(path.join(SITE, "shots", file), path.join(OUT, "assets", "shots", file));
}

// Page HTML avec remplacement des placeholders
const invite = data.config.discordInvite;
const paypal = data.config.paypal;
const paypalBlock = paypal.url
  ? `<a class="btn btn-paypal" href="${paypal.url}" target="_blank" rel="noopener">Ouvrir PayPal ↗</a>`
  : `<span class="paypal-hint">💬 Compte PayPal communiqué dans ton ticket</span>`;
let html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
html = html
  .replace(/\{\{DISCORD_INVITE\}\}/g, invite)
  .replace(/\{\{SITE_URL\}\}/g, data.config.siteUrl || "")
  .replace(/\{\{PAYPAL_BUTTON\}\}/g, paypalBlock)
  .replace(/\{\{YEAR\}\}/g, String(new Date().getFullYear()));
fs.writeFileSync(path.join(OUT, "index.html"), html, "utf8");

// .nojekyll : sert les fichiers tels quels sur GitHub Pages (pas de build Jekyll)
fs.writeFileSync(path.join(OUT, ".nojekyll"), "", "utf8");

console.log(`Site généré dans docs/ : ${cheats.length} cheats (${cheats.map(c => c.short + " v" + c.version).join(", ")}), invite Discord ${invite || "—"}`);
