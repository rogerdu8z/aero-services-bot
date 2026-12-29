// Badges : gagnés automatiquement selon l'activité, gardés pour toujours.
const store = require("../core/store");
const ui = require("../core/ui");
const { inviteCount } = require("./welcome");
const { num, plural } = require("../core/util");

const levelOf = xp => require("./community").progress(xp).level;
const TIERS = ["#cd7f32", "#c3c9d1", "#f2c14e", "#7fe3ff"]; // bronze, argent, or, diamant

// Paliers : [valeur à atteindre, nom, texte court affiché dans la médaille]
const FAMILIES = [
  { key: "msg", emoji: "💬", steps: [[100, "Bavard", "100"], [1000, "Pipelette", "1K"], [10000, "Légende du chat", "10K"]], value: (c, m) => c.xp[m.id]?.msgs || 0, show: n => plural(n, "message") },
  { key: "voc", emoji: "🔊", steps: [[600, "À l'écoute", "10H"], [6000, "Voix du serveur", "100H"]], value: (c, m) => c.xp[m.id]?.voice || 0, show: n => `${num(Math.floor(n / 60))} h en vocal`, goal: n => `${num(n / 60)} h` },
  { key: "lvl", emoji: "📈", steps: [[10, "Motivé", "N10"], [25, "Acharné", "N25"], [50, "Intouchable", "N50"]], value: (c, m) => levelOf(c.xp[m.id]?.xp || 0), show: n => `niveau ${n}` },
  { key: "inv", emoji: "✉️", steps: [[10, "Recruteur", "10"], [50, "Ambassadeur", "50"]], value: (c, m) => (c.invites.stats[m.id] ? inviteCount(c.invites.stats[m.id]) : 0), show: n => plural(n, "invitation") },
  { key: "age", emoji: "📅", steps: [[30, "Habitué", "1 M"], [180, "Fidèle", "6 M"], [365, "Pilier", "1 AN"], [1095, "Vétéran", "3 ANS"]], value: (c, m) => (m.joinedTimestamp ? Math.floor((Date.now() - m.joinedTimestamp) / 864e5) : 0), show: n => `${plural(n, "jour")} sur le serveur` },
  { key: "rep", emoji: "💖", steps: [[10, "Apprécié", "10"], [50, "Adoré", "50"]], value: (c, m) => c.rep[m.id]?.n || 0, show: n => plural(n, "remerciement") },
  { key: "day", emoji: "🔥", steps: [[7, "Régulier", "7 J"], [30, "Inarrêtable", "30 J"]], value: (c, m) => c.eco.users[m.id]?.streak || 0, show: n => `${plural(n, "jour")} de suite` },
  { key: "win", emoji: "🍀", steps: [[1, "Chanceux", "1"], [5, "Béni", "5"]], value: (c, m) => Object.values(c.giveaways).filter(g => g.winners?.includes(m.id)).length, show: n => `${plural(n, "giveaway")} gagné${n > 1 ? "s" : ""}` },
  { key: "boost", emoji: "💎", steps: [[1, "Booster", "VIP"]], color: "#ff73fa", value: (c, m) => (m.premiumSinceTimestamp ? 1 : 0), show: () => "pas de boost en cours" },
];
const ALL = FAMILIES.flatMap(f => f.steps.map(([n, name, short], i) => ({ id: f.key + n, family: f, n, name, short, emoji: f.emoji, tier: f.color ? 4 : i, color: f.color || TIERS[i] })));

// Donne les badges mérités. Au tout premier passage d'un membre, le rattrapage est silencieux.
function check(member) {
  if (member.user.bot) return [];
  const cfg = store.guild(member.guild.id), first = !cfg.badges[member.id], own = (cfg.badges[member.id] ||= {});
  const values = new Map(FAMILIES.map(f => [f, f.value(cfg, member)]));
  const won = ALL.filter(b => !own[b.id] && values.get(b.family) >= b.n);
  for (const b of won) own[b.id] = Date.now();
  if (first || won.length) store.save(member.guild.id);
  return first ? [] : won;
}

// Le meilleur badge de chaque famille, pour le profil.
const best = member => owned(member).filter((b, i, l) => l.findIndex(x => x.family === b.family) === i);
const owned = member => { const own = store.guild(member.guild.id).badges[member.id] || {}; return ALL.filter(b => own[b.id]).sort((a, b) => b.tier - a.tier); };

async function announce(member, won, channel) {
  const cfg = store.guild(member.guild.id), c = member.guild.channels.cache.get(cfg.levels.channel) || channel;
  if (!won.length || !cfg.badgesOn || !c) return;
  await c.send({ content: `${member}`, embeds: [ui.card(member.guild, { title: won.length > 1 ? "🏅 Nouveaux badges" : "🏅 Nouveau badge", desc: `${member} débloque ${won.map(b => `${b.emoji} **${b.name}**`).join(", ")} !`, thumb: member.user.displayAvatarURL({ size: 128 }), footer: `${cfg.prefix}badges`, time: false })], allowedMentions: { users: [member.id] } }).catch(() => {});
}

const seen = new Map();
async function visit(member, channel) {
  const key = member.guild.id + member.id;
  if (Date.now() - (seen.get(key) || 0) < 60e3) return;
  seen.set(key, Date.now());
  if (seen.size > 5000) seen.clear();
  await announce(member, check(member), channel);
}

module.exports = { FAMILIES, ALL, check, owned, best, announce, visit, seen };
