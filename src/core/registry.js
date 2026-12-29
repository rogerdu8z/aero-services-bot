// Registre : charge src/commands/*.js et vérifie les définitions.
const fs = require("fs");
const path = require("path");
const { levenshtein, slug } = require("./util");

const CATEGORIES = {
  securite: { emoji: "🛡️", name: "Sécurité", desc: "Antiraid, whitelist, mode panique, audit du serveur" },
  automod: { emoji: "🤖", name: "Automodération", desc: "Spam, liens, mots interdits, comptes piratés" },
  moderation: { emoji: "🔨", name: "Modération", desc: "Sanctions, salons, rôles et pseudos" },
  organisation: { emoji: "🏗️", name: "Organisation", desc: "Construire et ranger ton serveur, sauvegardes, rôles" },
  tickets: { emoji: "🎫", name: "Tickets", desc: "Support privé avec transcripts et notes" },
  communaute: { emoji: "🎉", name: "Communauté", desc: "Giveaways, suggestions, sondages, invitations" },
  niveaux: { emoji: "📈", name: "Niveaux", desc: "XP textuelle et vocale, classement, récompenses" },
  economie: { emoji: "🪙", name: "Économie", desc: "Monnaie du serveur et boutique de rôles" },
  fun: { emoji: "🎲", name: "Fun", desc: "Petits jeux et réactions" },
  utile: { emoji: "🧰", name: "Utilitaires", desc: "Informations, rappels, outils" },
  config: { emoji: "⚙️", name: "Configuration", desc: "Préfixe, permissions, logs, apparence" },
};

const TYPES = ["member", "user", "role", "channel", "string", "text", "int", "duration", "choice", "attachment", "target"];
const commands = [];
const byName = new Map();

function add(cmd) {
  const bad = why => { throw new Error(`Commande « ${cmd.name} » : ${why}`); };
  cmd.aliases ||= []; cmd.options ||= []; cmd.examples ||= []; cmd.level ??= 0;
  if (!/^[a-z0-9-]{1,32}$/.test(cmd.name)) bad("nom invalide");
  if (!cmd.desc || cmd.desc.length > 100) bad("description absente ou > 100 caractères");
  if (!CATEGORIES[cmd.category]) bad("catégorie inconnue");
  if (typeof cmd.run !== "function") bad("run manquant");
  let optional = false;
  cmd.options.forEach((o, i) => {
    if (!TYPES.includes(o.type)) bad(`type d'option inconnu : ${o.type}`);
    if (!/^[a-z0-9_-]{1,32}$/.test(o.name)) bad(`nom d'option invalide : ${o.name}`);
    if (!o.desc || o.desc.length > 100) bad(`description de ${o.name}`);
    if (o.required && optional) bad("option obligatoire après une facultative");
    if (o.type === "text" && i !== cmd.options.length - 1 && cmd.options.slice(i + 1).some(x => x.type !== "attachment")) bad("« text » doit être en dernier");
    if (!o.required) optional = true;
  });
  for (const n of [cmd.name, ...cmd.aliases]) { if (byName.has(n)) bad(`nom en double : ${n}`); byName.set(n, cmd); }
  commands.push(cmd);
}

const dir = path.join(__dirname, "..", "commands");
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".js")).sort()) {
  const { category, commands: list } = require(path.join(dir, f));
  for (const c of list) add({ category, ...c });
}

const usage = (prefix, cmd) => `${prefix}${cmd.name}` + cmd.options.filter(o => o.type !== "attachment").map(o => {
  const label = o.type === "choice" && o.choices.length <= 5 ? o.choices.join("|") : o.name;
  return o.required ? ` <${label}>` : ` [${label}]`;
}).join("");

const sorted = s => [...s].sort().join(""); // lettres inversées : « bna » → « ban »
function suggest(name, limit = 3) {
  const q = slug(name);
  if (q.length < 3) return [];
  const best = [...byName].map(([key, cmd]) => ({ cmd, score: key.startsWith(q) ? 0.5 : sorted(q) === sorted(key) ? 1 : levenshtein(q, key) }))
    .filter(x => x.score <= Math.max(1, Math.floor(q.length / 3))).sort((a, b) => a.score - b.score);
  return [...new Set(best.map(x => x.cmd))].slice(0, limit);
}

module.exports = { CATEGORIES, commands, resolve: n => byName.get(String(n || "").toLowerCase()) || null, suggest, usage };
