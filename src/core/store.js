// Base de données : un fichier JSON par serveur (data/guilds/<id>.json), écrit de façon atomique.
// Sur GitHub Actions (machine éphémère), une copie CHIFFRÉE est aussi poussée sur la branche « state ».
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..", "..");
const DATA = process.env.DATA_DIR || path.join(ROOT, "data");
const GUILDS = path.join(DATA, "guilds");
const BACKUPS = path.join(DATA, "backups");
for (const d of [GUILDS, BACKUPS]) fs.mkdirSync(d, { recursive: true });

const MIN = 60e3, HOUR = 36e5, DAY = 864e5;

const guildDefaults = () => ({
  prefix: "+",
  color: 0x5865f2,
  theme: "classique",
  customTheme: null,    // thème créé avec +theme-perso
  banners: { tickets: null, verification: null, roles: null }, // null, "auto", "image" ou un lien
  embeds: {},           // modèles enregistrés avec +embed
  owners: [],
  perms: {},            // roleId ou userId -> niveau 1..3
  cmdLevels: {},        // commande -> niveau
  disabled: [],
  private: false,       // true : seuls les membres avec un accès utilisent le bot
  publicOff: [],        // salons où les commandes publiques sont fermées
  noDm: false,
  logs: { mod: null, message: null, voice: null, member: null, server: null, raid: null, ticket: null },
  security: {
    modules: {
      antibot: { state: "off", n: 1, per: MIN, punish: "derank" },
      antiwebhook: { state: "off", n: 1, per: MIN, punish: "derank" },
      antichannel: { state: "off", n: 1, per: MIN, punish: "derank" },
      antirole: { state: "off", n: 1, per: MIN, punish: "derank" },
      antiupdate: { state: "off", n: 1, per: MIN, punish: "derank" },
      antiban: { state: "off", n: 3, per: MIN, punish: "derank" },
      antiunban: { state: "off", n: 1, per: MIN, punish: "derank" },
      antieveryone: { state: "off", n: 3, per: HOUR, punish: "derank" },
      antijoin: { state: "off", n: 10, per: 10e3, punish: "kick" },
    },
    whitelist: { users: [], roles: [] },
    ping: null,
    minAge: 0,
    blacklist: {},      // userId -> { by, reason, at }
    panic: null,
    incidents: {},      // suppressions en masse, pour le bouton « Tout remettre »
  },
  automod: {
    antispam: { on: false, n: 5, per: 5e3 },
    antilink: { on: false, mode: "invite" },
    antibadword: { on: false, words: [] },
    antimention: { on: false, n: 6 },
    anticaps: { on: false, n: 70 },
    antiemoji: { on: false, n: 12 },
    ignored: [],
    punishments: [
      { n: 3, per: 10 * MIN, action: "mute", dur: 10 * MIN },
      { n: 5, per: HOUR, action: "mute", dur: 2 * HOUR },
      { n: 8, per: DAY, action: "mute", dur: DAY },
    ],
  },
  antihack: { phishing: false, duplicate: false, honeypot: null, action: "mute", dur: HOUR, n: 4, per: MIN },
  strikes: {},
  verify: { role: null, mode: "captcha", minAge: 0, channel: null, message: null },
  cases: 0,
  sanctions: {},        // userId -> [{ id, type, mod, reason, at, dur }]
  notes: {},
  locks: {}, hides: {},
  welcome: { channel: null, message: "Salut {user}, on est contents de te voir ici !\nInstalle-toi, tu es notre **{count}ᵉ** membre.", dm: null, roles: [], botRoles: [], image: null, card: true },
  leave: { channel: null, message: "**{username}** vient de quitter le serveur.\nNous sommes maintenant **{count}** membres.", card: true },
  tickets: {
    title: "Contacter l'équipe", description: "Une question, un souci, une idée ? L'équipe te répond en privé.",
    style: "menu", options: [], channel: null, message: null, category: null, roles: [], max: 1, count: 0, rating: true, open: {}, ratings: [],
    auto: { remind: DAY, close: 2 * DAY }, // relance, puis fermeture si le membre ne répond pas (0 = jamais)
    replies: null,      // réponses toutes prêtes (null = celles d'origine)
  },
  apply: {
    open: true, title: "Rejoins l'équipe", desc: "On cherche des personnes motivées pour faire vivre le serveur.", role: null, review: null, channel: null, message: null, items: {},
    questions: ["Présente-toi en quelques lignes", "Quand es-tu disponible dans la semaine ?", "As-tu déjà été staff ? Où ?", "Pourquoi veux-tu rejoindre l'équipe ?"],
  },
  rolemenus: {},
  giveaways: {},
  suggestions: { channel: null, count: 0, items: {} },
  levels: { on: false, channel: null, message: "🎉 {user} passe au **niveau {level}** !", rewards: {}, ignored: [], mult: 1, card: true },
  badges: {}, badgesOn: true, // userId -> { badge: date } ; annonces actives ou non
  xp: {},               // userId -> { xp, msgs, voice }
  invites: { by: {}, stats: {} },
  tempvoc: { hub: null, category: null, name: "🔊・{username}", active: {} },
  starboard: { channel: null, n: 3, posts: {} },
  counters: {},         // channelId -> { type, name }
  sticky: {}, autoreact: {}, piconly: [], autothread: [],
  custom: {}, alias: {},
  tasks: [],
  events: {},           // messageId -> événement
  boost: { channel: null, message: "Merci {user} de booster **{server}** ! 💜", custom: true, roles: {} }, // roles : userId -> rôle personnel
  appeals: { on: true, channel: null, items: {} }, // sans salon choisi : celui des logs de modération
  afk: {}, birthdays: {}, birthdayChannel: null, birthdayRole: null,
  eco: { on: true, users: {}, shop: [], currency: "🪙" },
  rep: {},
  reportChannel: null,
  autobackup: 0, lastBackup: 0,
});

const isObj = v => v && typeof v === "object" && !Array.isArray(v);
function fill(target, defaults) {
  for (const [k, v] of Object.entries(defaults)) {
    if (target[k] === undefined) target[k] = v;
    else if (isObj(v) && isObj(target[k])) fill(target[k], v);
  }
  return target;
}

const readJson = file => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) {
    if (e.code !== "ENOENT") {
      // Fichier illisible : on le met de côté au lieu de l'écraser.
      try { fs.renameSync(file, `${file}.corrompu-${Date.now()}`); } catch {}
      console.error(`[données] ${path.basename(file)} illisible, mis de côté :`, e.message);
    }
    return null;
  }
};
const writeAtomic = (file, text) => { fs.writeFileSync(file + ".tmp", text); fs.renameSync(file + ".tmp", file); };

// Reprend les avertissements, l'historique et le préfixe de l'ancienne version du bot.
function importLegacy(id, cfg) {
  const read = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8")); } catch { return null; } };
  const oldCfg = read("config.json");
  if (typeof oldCfg?.prefix === "string" && oldCfg.prefix) cfg.prefix = oldCfg.prefix;
  const old = read("moderation.json");
  if (!old) return;
  const types = { timeout: "mute", untimeout: "unmute" };
  const users = new Set([...Object.keys(old.warnings?.[id] || {}), ...Object.keys(old.history?.[id] || {})]);
  for (const u of users) {
    const history = old.history?.[id]?.[u] || [];
    const warns = history.some(e => e.type === "warn") ? [] : (old.warnings?.[id]?.[u] || []).map(w => ({ ...w, type: "warn" }));
    cfg.sanctions[u] = [...history, ...warns].sort((a, b) => a.timestamp - b.timestamp)
      .map(e => ({ id: ++cfg.cases, type: types[e.type] || e.type, mod: e.moderatorId, reason: e.reason, at: e.timestamp, dur: e.durationMs }));
  }
}

const cache = new Map();
const dirty = new Set();
let timer = null;
let remoteDirty = false;

function guild(id) {
  if (!cache.has(id)) {
    const saved = readJson(path.join(GUILDS, id + ".json"));
    const cfg = fill(saved || {}, guildDefaults());
    if (!saved) importLegacy(id, cfg);
    cache.set(id, cfg);
  }
  return cache.get(id);
}

function save(id) {
  dirty.add(id);
  remoteDirty = true;
  if (!timer) timer = setTimeout(flush, 1500);
}

function flush() {
  clearTimeout(timer); timer = null;
  for (const id of dirty) {
    try { writeAtomic(path.join(GUILDS, id + ".json"), JSON.stringify(cache.get(id))); dirty.delete(id); }
    catch (e) { console.error("[données] écriture", id, e.message); }
  }
}

function reset(id) {
  cache.set(id, guildDefaults());
  save(id);
  return cache.get(id);
}

// Réglages communs à tous les serveurs (statut du bot…).
const GLOBAL = path.join(DATA, "global.json");
let globalData = null;
const global = () => (globalData ??= readJson(GLOBAL) || {});
const saveGlobal = () => { remoteDirty = true; writeAtomic(GLOBAL, JSON.stringify(global())); };

// --- Sauvegardes de serveur
const safeId = s => /^[a-z0-9-]{1,40}$/i.test(s);
const backups = {
  dir: g => path.join(BACKUPS, g),
  list(g) {
    try {
      return fs.readdirSync(this.dir(g)).filter(f => f.endsWith(".json")).map(f => this.get(g, f.slice(0, -5))).filter(Boolean).sort((a, b) => b.at - a.at);
    } catch { return []; }
  },
  get(g, id) { return safeId(id) ? readJson(path.join(this.dir(g), id + ".json")) : null; },
  put(g, data) { fs.mkdirSync(this.dir(g), { recursive: true }); writeAtomic(path.join(this.dir(g), data.id + ".json"), JSON.stringify(data)); remoteDirty = true; },
  del(g, id) { if (!safeId(id)) return false; try { fs.unlinkSync(path.join(this.dir(g), id + ".json")); remoteDirty = true; return true; } catch { return false; } },
};

// --- Images gardées par le bot (bannières), en JSON pour suivre la même sauvegarde que le reste
const MEDIA = path.join(DATA, "media");
const media = {
  file: (g, k) => path.join(MEDIA, `${g}-${k}.json`),
  get(g, k) { const d = readJson(this.file(g, k)); return d ? Buffer.from(d.data, "base64") : null; },
  put(g, k, buf) { fs.mkdirSync(MEDIA, { recursive: true }); writeAtomic(this.file(g, k), JSON.stringify({ data: buf.toString("base64") })); remoteDirty = true; },
};

// --- Copie distante chiffrée (AES-256-GCM, clé dérivée du token ou de DATA_KEY)
const remote = {
  enabled: Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY),
  key: () => crypto.scryptSync(process.env.DATA_KEY || process.env.DISCORD_TOKEN || "", "aero-bot-state", 32),
  pack(files) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", this.key(), iv);
    const body = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(files))), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  },
  unpack(buf) {
    const d = crypto.createDecipheriv("aes-256-gcm", this.key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(28)), d.final()])));
  },
  collect(dir = DATA, base = "") {
    const out = {};
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? `${base}/${e.name}` : e.name;
      if (e.isDirectory()) Object.assign(out, this.collect(path.join(dir, e.name), rel));
      else if (e.name.endsWith(".json")) out[rel] = fs.readFileSync(path.join(dir, e.name), "utf8");
    }
    return out;
  },
  async hydrate() {
    if (!this.enabled) return;
    const persist = require("../../persist");
    await persist.hydrate(["config.json", "moderation.json"]); // ancien format, importé une seule fois
    const text = await persist.read("bot-data.enc");
    if (text === null) return;
    // Un échec de déchiffrement doit arrêter le bot : démarrer à vide écraserait la vraie sauvegarde.
    const files = this.unpack(Buffer.from(text, "base64"));
    for (const [rel, content] of Object.entries(files)) {
      const target = path.resolve(DATA, rel);
      if (!target.startsWith(path.resolve(DATA) + path.sep)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    console.log(`[données] ${Object.keys(files).length} fichier(s) restauré(s)`);
  },
  async push() {
    if (!this.enabled || !remoteDirty) return;
    remoteDirty = false;
    try { await require("../../persist").pushRemote("bot-data.enc", this.pack(this.collect()).toString("base64")); }
    catch (e) { remoteDirty = true; console.warn("[données] envoi distant :", e.message); }
  },
};

module.exports = { guild, save, flush, reset, global, saveGlobal, backups, media, remote, guildDefaults, guildIds: () => [...cache.keys()] };
