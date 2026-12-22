// Aero Services — registre des commandes à préfixe.
const help = require("../help");
const { PERM_LABELS } = require("../moderation");
const { levenshtein } = require("../util");

const groups = [
  require("./moderation"),
  require("./tickets"),
  require("./boutique"),
  require("./infos"),
  require("./config"),
];

function buildRegistry() {
  const commands = [];
  const byName = new Map();
  for (const raw of groups.flat()) {
    const cmd = {
      ...raw,
      aliases: raw.aliases || [],
      examples: raw.examples || [],
      usage: raw.usage || "",
    };
    if (!cmd.name || typeof cmd.run !== "function") throw new Error("Commande invalide : " + JSON.stringify(raw.name));
    if (!cmd.description) throw new Error("Description manquante : " + cmd.name);
    if (!help.CATEGORIES.some(c => c.key === cmd.category)) throw new Error("Catégorie inconnue pour " + cmd.name + " : " + cmd.category);
    if (!help.LEVELS[cmd.level]) throw new Error("Niveau inconnu pour " + cmd.name + " : " + cmd.level);
    if (cmd.requirePerm && !cmd.permLabel) cmd.permLabel = PERM_LABELS[cmd.requirePerm] || null;
    if (cmd.usage.length > 120) throw new Error("Usage trop long pour " + cmd.name);
    commands.push(cmd);
    for (const name of [cmd.name, ...cmd.aliases]) {
      const key = String(name).toLowerCase();
      if (byName.has(key)) throw new Error("Nom ou alias en double : " + key);
      byName.set(key, cmd);
    }
  }
  const byCategory = new Map(help.CATEGORIES.map(c => [c.key, commands.filter(cmd => cmd.category === c.key)]));
  const resolve = name => byName.get(String(name || "").toLowerCase().replace(/^\+/, "")) || null;
  const suggest = (name, limit = 3) => {
    const q = String(name || "").toLowerCase();
    const scored = [...byName.entries()]
      .map(([key, cmd]) => ({ cmd, score: levenshtein(q, key) }))
      .filter(({ score }) => score <= Math.max(1, Math.floor(q.length / 3)))
      .sort((a, b) => a.score - b.score);
    const seen = new Set();
    const out = [];
    for (const { cmd } of scored) {
      if (seen.has(cmd)) continue;
      seen.add(cmd);
      out.push(cmd);
      if (out.length >= limit) break;
    }
    return out;
  };
  for (const [key, list] of byCategory) {
    if (!list.length) throw new Error("Catégorie vide : " + key);
  }
  return { commands, byName, byCategory, resolve, suggest };
}

module.exports = buildRegistry();
