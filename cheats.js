// Aero Services — fiches des cheats : salons dédiés, fonctionnalités, tarifs et changelog.
// Les données version / tagline / features / changelog viennent de `cheats.data.json`, généré par
// `scripts/sync-cheats.js` à partir des manifestes `aero-cheat.json` des projets (mincraft, SDSExternal, TOFExternal).
// Le bot réédite la fiche du salon à chaque démarrage et publie automatiquement les nouvelles versions
// du changelog dans #mises-à-jour (état `published` dans config.json).
const fs = require("fs");
const path = require("path");
const { COLORS, BRAND, card } = require("./ui");

const PRICE_UNITS = ["1 jour", "1 semaine", "1 mois", "À vie"];

const DATA = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "cheats.data.json"), "utf8")); }
  catch { return {}; }
})();

// Infos fixes (marque, salon, tarifs) — modifiables ici. Le reste vient des manifestes des projets.
const BASE = [
  {
    key: "minecraft",
    short: "AeroMinecraft",
    emoji: "🧱",
    channel: "aero-client-minecraft",
    title: "Aero Client — Minecraft 1.8.9",
    label: "Aero Client — Minecraft",
    game: "Minecraft 1.8.9 · Lunar Client",
    topic: "🧱 Aero Client — Minecraft : fonctionnalités, tarifs et commande",
    aliases: ["minecraft", "mc", "aerominecraft", "aeroclientminecraft", "aero mc"],
    prices: { "1 jour": "2 €", "1 semaine": "5 €", "1 mois": "10 €", "À vie": "25 €" },
  },
  {
    key: "sds",
    short: "AeroSDS",
    emoji: "⚔️",
    channel: "aeroclient-sds-origin",
    title: "AeroClient — The Seven Deadly Sins: Origin",
    label: "AeroClient — The Seven Deadly Sins: Origin",
    game: "The Seven Deadly Sins: Origin",
    topic: "⚔️ AeroClient — The Seven Deadly Sins: Origin : fonctionnalités, tarifs et commande",
    aliases: ["sds", "sdsorigin", "aerosds", "aeroclient", "aeroclientsds", "origin", "seven", "thesevendeadlyssinsorigin"],
    prices: { "1 jour": "3 €", "1 semaine": "6 €", "1 mois": "12 €", "À vie": "30 €" },
  },
  {
    key: "tof",
    short: "AeroToF",
    emoji: "🗼",
    channel: "aeroclient-tof",
    title: "AeroClient — Tower of Fantasy",
    label: "AeroClient — Tower of Fantasy",
    game: "Tower of Fantasy (Steam)",
    topic: "🗼 AeroClient — Tower of Fantasy : fonctionnalités, tarifs et commande",
    aliases: ["tof", "toweroffantasy", "tofsteam", "aerotof", "aeroclienttof", "towerfantasy"],
    prices: { "1 jour": "3 €", "1 semaine": "6 €", "1 mois": "12 €", "À vie": "30 €" },
  },
  {
    key: "fortnite",
    short: "AeroFortnite",
    emoji: "🪂",
    channel: "aeroclient-fortnite",
    title: "AeroClient — Fortnite",
    label: "AeroClient — Fortnite",
    game: "Fortnite",
    topic: "🪂 AeroClient — Fortnite : fonctionnalités, tarifs et commande",
    aliases: ["fortnite", "fn", "aerofortnite", "aeroclientfortnite", "aero fn", "fort"],
    prices: { "1 jour": "3 €", "1 semaine": "6 €", "1 mois": "12 €", "À vie": "30 €" },
  },
];

const CHEATS = BASE.map(c => {
  const d = DATA[c.key] || {};
  return {
    ...c,
    tagline: d.tagline || "",
    features: Array.isArray(d.features) ? d.features : [],
    version: d.version || "1.0.0",
    changelog: Array.isArray(d.changelog) ? d.changelog : [],
  };
});

const priceField = cheat => ({
  name: "💎 Tarifs",
  value: PRICE_UNITS.map(unit => `**${unit}** — ${cheat.prices[unit]}`).join("\n"),
  inline: false,
});

const priceSummary = cheat => PRICE_UNITS.map(unit => `${cheat.prices[unit]} / ${unit.toLowerCase()}`).join(" · ");

// Embed affiché dans le salon dédié au cheat.
function cheatEmbed(cheat, { ticketPanelId, iconURL } = {}) {
  const order = ticketPanelId
    ? `Ouvre un ticket dans <#${ticketPanelId}> → bouton **🛒 Commander**, puis indique la formule souhaitée.\nPaiement : **PayPal** · **Crypto (BTC · ETH · USDT · LTC)**.`
    : "Ouvre un ticket dans le salon **ouvrir-un-ticket** → bouton **🛒 Commander**, puis indique la formule souhaitée.\nPaiement : **PayPal** · **Crypto (BTC · ETH · USDT · LTC)**.";
  return card({
    color: COLORS.accent,
    author: iconURL ? { name: `${BRAND} • ${cheat.game}`, iconURL } : { name: `${BRAND} • ${cheat.game}` },
    title: `${cheat.emoji} ${cheat.title}`,
    description: cheat.tagline,
    fields: [
      ...cheat.features,
      priceField(cheat),
      { name: "🛒 Commander", value: order, inline: false },
    ],
    footer: `${BRAND} • ${cheat.short}`,
  });
}

// Découpe les lignes de changelog en blocs <= 1024 caractères (limite Discord des fields).
const PATCH_LIMIT = 1000;
const PATCH_MAX_FIELDS = 4;

function patchFields(changes) {
  const lines = (changes || []).map(c => "• " + String(c).trim()).filter(l => l.length > 2);
  const fields = [];
  let current = "";
  for (let line of lines) {
    if (line.length > PATCH_LIMIT) line = line.slice(0, PATCH_LIMIT - 1) + "…";
    if (current && current.length + 1 + line.length > PATCH_LIMIT) { fields.push(current); current = line; }
    else current = current ? current + "\n" + line : line;
  }
  if (current) fields.push(current);
  if (!fields.length) fields.push("Mise à jour interne.");
  let kept = fields;
  if (kept.length > PATCH_MAX_FIELDS) {
    kept = kept.slice(0, PATCH_MAX_FIELDS);
    kept[kept.length - 1] = kept[kept.length - 1].slice(0, PATCH_LIMIT - 45) + "\n… (suite dans le changelog du projet)";
  }
  const total = kept.length;
  return kept.map((value, i) => ({
    name: total > 1 ? `📝 Patch (${i + 1}/${total})` : "📝 Patch",
    value,
    inline: false,
  }));
}

// Embed de mise à jour publié automatiquement dans #mises-à-jour (ou manuellement via +maj).
function updateEmbed(cheat, entry, { cheatChannelId, ticketPanelId, iconURL } = {}) {
  const fields = [
    ...patchFields(entry.changes),
    { name: "📦 Client", value: `${cheat.emoji} ${cheat.label} · **v${entry.version}**`, inline: true },
    { name: "📅 Date", value: entry.date || "—", inline: true },
  ];
  if (cheatChannelId) fields.push({ name: "🧾 Fiche complète", value: `<#${cheatChannelId}>`, inline: true });
  if (ticketPanelId) fields.push({ name: "🛒 Commander", value: `Ouvre un ticket dans <#${ticketPanelId}> → bouton **🛒 Commander**.`, inline: false });
  const description =
    `${cheat.emoji} **${cheat.label}** vient d'être mis à jour — **v${entry.version}**.` +
    (entry.title ? `\n**${entry.title}**` : "");
  return card({
    color: COLORS.accent,
    author: iconURL ? { name: `${BRAND} • Mise à jour client`, iconURL } : { name: `${BRAND} • Mise à jour client` },
    title: `${cheat.emoji} ${cheat.short} — mise à jour v${entry.version}`,
    description,
    fields,
    footer: `${BRAND} • ${cheat.short} • v${entry.version}`,
  });
}

// Entrées de changelog plus récentes que la version publiée, de la plus ancienne à la plus récente.
// - jamais publié → uniquement la dernière entrée (pas de spam de l'historique)
// - version publiée introuvable → uniquement la dernière entrée
function pendingChangelog(cheat, publishedVersion) {
  const log = Array.isArray(cheat.changelog) ? cheat.changelog : [];
  if (!log.length) return [];
  if (!publishedVersion) return [log[0]];
  const idx = log.findIndex(e => e.version === publishedVersion);
  if (idx === 0) return [];
  if (idx === -1) return [log[0]];
  return log.slice(0, idx).reverse();
}

// Publie les entrées de changelog non encore publiées (cfg.published[cheat.key] = dernière version annoncée).
// `send(payload)` envoie dans #mises-à-jour, `cheatChannelId(key)` donne l'id du salon fiche, `log(cheat, entry)` journalise.
// Retourne le nombre d'annonces envoyées. cfg.updates et cfg.published sont mis à jour (à sauvegarder par l'appelant).
async function publishPendingUpdates({ cheats = CHEATS, cfg, send, log, cheatChannelId = () => null, ticketPanelId, iconURL, now = () => Date.now() }) {
  if (!cfg.published || typeof cfg.published !== "object") cfg.published = {};
  let count = 0;
  for (const cheat of cheats) {
    const pending = pendingChangelog(cheat, cfg.published[cheat.key]);
    if (!pending.length) continue;
    for (const entry of pending) {
      await send({
        embeds: [updateEmbed(cheat, entry, { cheatChannelId: cheatChannelId(cheat.key), ticketPanelId, iconURL })],
        allowedMentions: { parse: [] },
      });
      if (!cfg.updates || typeof cfg.updates !== "object") cfg.updates = {};
      cfg.updates[cheat.key] = { at: now(), by: null, note: entry.title || "", version: entry.version };
      cfg.published[cheat.key] = entry.version;
      count++;
      if (log) await log(cheat, entry);
    }
  }
  return count;
}

module.exports = { CHEATS, PRICE_UNITS, priceField, priceSummary, cheatEmbed, updateEmbed, pendingChangelog, patchFields, publishPendingUpdates };
