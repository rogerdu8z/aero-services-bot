// Sauvegardes du serveur et modèles d'organisation. Tout est ADDITIF : rien n'est jamais supprimé.
const { ChannelType: T, OverwriteType, PermissionFlagsBits: P } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { log } = require("./logs");
const { slug } = require("../core/util");

const KEPT = [T.GuildText, T.GuildAnnouncement, T.GuildVoice, T.GuildCategory, T.GuildForum, T.GuildStageVoice];

function snapshot(guild, by, auto = false) {
  const bits = o => ({ id: o.id, type: o.type, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) });
  const data = {
    id: Date.now().toString(36), at: Date.now(), by, auto, name: guild.name, icon: guild.iconURL({ size: 1024, extension: "png" }), everyone: String(guild.roles.everyone.permissions.bitfield),
    roles: [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position)
      .map(r => ({ id: r.id, name: r.name, color: r.colors.primaryColor, hoist: r.hoist, mentionable: r.mentionable, permissions: String(r.permissions.bitfield), members: [...r.members.keys()] })),
    channels: [...guild.channels.cache.values()].filter(c => KEPT.includes(c.type)).sort((a, b) => (a.type === T.GuildCategory ? 0 : 1) - (b.type === T.GuildCategory ? 0 : 1) || a.rawPosition - b.rawPosition)
      .map(c => ({ id: c.id, name: c.name, type: c.type, parent: c.parentId, topic: c.topic || null, nsfw: !!c.nsfw, slow: c.rateLimitPerUser || 0, limit: c.userLimit || 0, bitrate: c.bitrate || null, overwrites: c.permissionOverwrites.cache.map(bits) })),
  };
  store.backups.put(guild.id, data);
  // On garde 10 sauvegardes manuelles et 5 automatiques.
  const list = store.backups.list(guild.id);
  for (const [flag, max] of [[true, 5], [false, 10]]) for (const old of list.filter(b => !!b.auto === flag).slice(max)) store.backups.del(guild.id, old.id);
  return data;
}

// Recrée ce qui manque (comparaison par ID puis par nom).
async function restore(guild, data, reason) {
  const map = new Map([[guild.id, guild.id]]), made = { roles: 0, channels: 0, given: 0, failed: 0 }, me = guild.members.me;
  for (const r of data.roles) {
    let role = guild.roles.cache.get(r.id) || guild.roles.cache.find(x => x.name === r.name && !x.managed);
    if (!role) {
      role = await guild.roles.create({ name: r.name, colors: { primaryColor: r.color }, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions) & me.permissions.bitfield, reason }).catch(() => null);
      if (!role) { made.failed++; continue; }
      made.roles++;
      for (const id of r.members || []) if (await guild.members.cache.get(id)?.roles.add(role, reason).then(() => true, () => false)) made.given++;
    }
    map.set(r.id, role.id);
  }
  for (const c of data.channels) {
    const parent = c.parent ? map.get(c.parent) : null;
    let ch = guild.channels.cache.get(c.id) || guild.channels.cache.find(x => x.name === c.name && x.type === c.type && (c.type === T.GuildCategory || x.parentId === (parent || null)));
    if (!ch) {
      const community = guild.features.includes("COMMUNITY");
      const type = !community && c.type === T.GuildAnnouncement ? T.GuildText : c.type;
      if (!community && [T.GuildForum, T.GuildStageVoice].includes(type)) { made.failed++; continue; }
      ch = await guild.channels.create({
        name: c.name, type, parent: parent || undefined, topic: c.topic || undefined, nsfw: c.nsfw, rateLimitPerUser: c.slow || undefined, userLimit: c.limit || undefined, bitrate: c.bitrate ? Math.min(c.bitrate, guild.maximumBitrate) : undefined, reason,
        permissionOverwrites: c.overwrites.map(o => ({ id: map.get(o.id) || o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) })).filter(o => o.type === OverwriteType.Member ? guild.members.cache.has(o.id) : guild.roles.cache.has(o.id)),
      }).catch(() => null);
      if (!ch) { made.failed++; continue; }
      made.channels++;
    }
    map.set(c.id, ch.id);
  }
  return made;
}

async function autoBackup(client) {
  for (const guild of client.guilds.cache.values()) {
    const cfg = store.guild(guild.id);
    if (!cfg.autobackup || Date.now() - cfg.lastBackup < cfg.autobackup) continue;
    cfg.lastBackup = Date.now(); store.save(guild.id);
    const b = snapshot(guild, guild.client.user.id, true);
    await log(guild, "server", ui.card(guild, { color: ui.C.ok, title: "💾 Sauvegarde automatique", desc: `${b.roles.length} rôles et ${b.channels.length} salons enregistrés.`, footer: b.id }));
  }
}

// ---------------------------------------------------------------- Modèles
// Accès : "public" (tous, avant vérification), "lecture" (membres, lecture seule), "membres", "staff".
const STAFF = [["👑 Fondateur", 0xf1c40f, 3, [P.Administrator]], ["🛡️ Administrateur", 0xed4245, 3, [P.ManageGuild, P.ManageRoles, P.ManageChannels, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageMessages, P.ViewAuditLog]], ["🔨 Modérateur", 0x3498db, 2, [P.KickMembers, P.ModerateMembers, P.ManageMessages, P.ManageNicknames]], ["🌱 Assistant", 0x2ecc71, 1, [P.ManageMessages, P.ModerateMembers]]];
const INFO = ["📌・INFORMATIONS", [["📜・règlement", "public"], ["🔐・vérification", "public", { use: "verify" }], ["📢・annonces", "lecture"], ["👋・bienvenue", "lecture", { use: "welcome" }], ["🎭・rôles", "lecture"]]];
const SUPPORT = ["🎫・SUPPORT", [["🎫・ouvrir-un-ticket", "lecture", { use: "tickets" }], ["💡・suggestions", "lecture", { use: "suggestions" }]]];
const STAFFCAT = ["🛠️・STAFF", [["💬・staff-discussion", "staff"], ["📝・staff-notes", "staff"], ["🔊・Vocal staff", "staff", { voice: true }]]];
const VOC = ["🔊・VOCAUX", [["➕・Créer ton salon", "membres", { voice: true, use: "tempvoc" }], ["🔊・Général 1", "membres", { voice: true }], ["🔊・Général 2", "membres", { voice: true }], ["💤・AFK", "membres", { voice: true }]]];

const TEMPLATES = {
  communaute: {
    emoji: "💬", name: "Communauté", desc: "Serveur de discussion classique",
    roles: [["💎 VIP", 0xe91e63], ["✅ Membre", 0x99aab5]],
    cats: [INFO, ["💬・DISCUSSION", [["💬・général", "membres", { use: "general" }], ["📸・médias", "membres"], ["😂・memes", "membres"], ["🤖・commandes", "membres"]]], ["🎉・ÉVÉNEMENTS", [["🎁・giveaways", "lecture"], ["📊・sondages", "lecture"], ["⭐・meilleurs-messages", "lecture", { use: "starboard" }]]], SUPPORT, VOC, STAFFCAT],
  },
  gaming: {
    emoji: "🎮", name: "Gaming", desc: "Recherche de joueurs, clips et tournois",
    roles: [["🏆 Champion", 0xf1c40f], ["🎥 Créateur", 0x9b59b6], ["💎 VIP", 0xe91e63], ["✅ Joueur", 0x99aab5]],
    cats: [INFO, ["🎮・JEUX", [["💬・général", "membres", { use: "general" }], ["🔎・recherche-joueurs", "membres"], ["🎬・clips", "membres"], ["💡・astuces", "membres"], ["🤖・commandes", "membres"]]], ["🏆・COMPÉTITION", [["🏆・tournois", "lecture"], ["📊・résultats", "lecture"], ["🎁・giveaways", "lecture"]]], SUPPORT, ["🔊・VOCAUX", [["➕・Créer ton salon", "membres", { voice: true, use: "tempvoc" }], ["🎮・Duo", "membres", { voice: true, limit: 2 }], ["🎮・Trio", "membres", { voice: true, limit: 3 }], ["🎮・Escouade", "membres", { voice: true, limit: 5 }], ["💤・AFK", "membres", { voice: true }]]], STAFFCAT],
  },
  createur: {
    emoji: "🎥", name: "Créateur de contenu", desc: "Pour une chaîne YouTube, Twitch ou TikTok",
    roles: [["🎬 Équipe", 0x9b59b6], ["💜 Abonné", 0xe91e63], ["✅ Viewer", 0x99aab5]],
    cats: [INFO, ["🎥・CONTENU", [["🔴・lives", "lecture"], ["🎬・vidéos", "lecture"], ["🎁・giveaways", "lecture"]]], ["💬・COMMUNAUTÉ", [["💬・général", "membres", { use: "general" }], ["🎨・fanarts", "membres"], ["💡・idées-de-vidéos", "membres"], ["🤖・commandes", "membres"]]], SUPPORT, VOC, STAFFCAT],
  },
  projet: {
    emoji: "💼", name: "Projet / Équipe", desc: "Travail en équipe, association ou entreprise",
    roles: [["📌 Chef de projet", 0xe67e22], ["🤝 Partenaire", 0x1abc9c], ["✅ Membre", 0x99aab5]],
    cats: [["📌・INFORMATIONS", [["📜・règlement", "public"], ["🔐・vérification", "public", { use: "verify" }], ["📢・annonces", "lecture"], ["👋・bienvenue", "lecture", { use: "welcome" }], ["📚・ressources", "lecture"]]], ["💼・TRAVAIL", [["💬・général", "membres", { use: "general" }], ["✅・tâches", "membres"], ["💡・idées", "membres"], ["📎・fichiers", "membres"], ["🐛・problèmes", "membres"]]], SUPPORT, ["🔊・RÉUNIONS", [["🗓️・Réunion 1", "membres", { voice: true }], ["🗓️・Réunion 2", "membres", { voice: true }], ["➕・Créer ton salon", "membres", { voice: true, use: "tempvoc" }]]], STAFFCAT],
  },
};

function preview(key) {
  const t = TEMPLATES[key];
  return t.cats.map(([name, list]) => [name, list.map(([n, a, o]) => `${o?.voice ? "" : "#"}${n}${a === "staff" ? " 🔒" : ""}`).join("\n"), true]);
}

// Construit le modèle puis branche les modules sur les nouveaux salons (sans écraser une config existante).
async function build(guild, key) {
  const t = TEMPLATES[key], cfg = store.guild(guild.id), made = { roles: 0, channels: 0 }, reason = `Modèle ${t.name}`;
  const role = async (name, color, permissions = [], hoist = true) => {
    const old = guild.roles.cache.find(r => r.name === name);
    if (old) return old;
    made.roles++;
    const mine = guild.members.me.permissions;
    return guild.roles.create({ name, colors: { primaryColor: color }, hoist, permissions: mine.has(P.Administrator) ? permissions : permissions.filter(p => mine.has(p)), reason });
  };
  const staff = [];
  for (const [name, color, level, perms] of STAFF) { const r = await role(name, color, perms); staff.push(r); cfg.perms[r.id] ??= level; }
  const others = [];
  for (const [name, color] of t.roles) others.push(await role(name, color, [], name !== t.roles.at(-1)[0]));
  const member = others.at(-1);

  const everyone = guild.id, me = guild.client.user.id;
  const allowStaff = extra => staff.map(r => ({ id: r.id, type: OverwriteType.Role, allow: [P.ViewChannel, P.SendMessages, P.Connect, ...extra] }));
  const bot = { id: me, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.Connect, P.ManageMessages] };
  const access = a => ({
    public: [{ id: everyone, type: 0, allow: [P.ViewChannel], deny: [P.SendMessages, P.AddReactions] }, ...allowStaff([]), bot],
    lecture: [{ id: everyone, type: 0, deny: [P.ViewChannel] }, { id: member.id, type: 0, allow: [P.ViewChannel, P.AddReactions], deny: [P.SendMessages] }, ...allowStaff([]), bot],
    membres: [{ id: everyone, type: 0, deny: [P.ViewChannel] }, { id: member.id, type: 0, allow: [P.ViewChannel, P.SendMessages, P.Connect] }, ...allowStaff([]), bot],
    staff: [{ id: everyone, type: 0, deny: [P.ViewChannel] }, ...allowStaff([]), bot],
  }[a]);

  const used = {};
  for (const [name, list] of t.cats) {
    let cat = guild.channels.cache.find(c => c.type === T.GuildCategory && slug(c.name) === slug(name));
    if (!cat) { made.channels++; cat = await guild.channels.create({ name, type: T.GuildCategory, permissionOverwrites: access(list.every(x => x[1] === "staff") ? "staff" : list.some(x => x[1] === "public") ? "public" : "membres"), reason }); }
    for (const [n, a, o = {}] of list) {
      const type = o.voice ? T.GuildVoice : T.GuildText;
      let ch = guild.channels.cache.find(c => c.parentId === cat.id && c.type === type && slug(c.name) === slug(n));
      if (!ch) { made.channels++; ch = await guild.channels.create({ name: n, type, parent: cat.id, userLimit: o.limit, permissionOverwrites: access(a), reason }); }
      if (o.use) used[o.use] = ch;
    }
  }
  if (used.verify) { cfg.verify.role ??= member.id; cfg.verify.channel ??= used.verify.id; }
  if (used.welcome) { cfg.welcome.channel ??= used.welcome.id; cfg.leave.channel ??= used.welcome.id; }
  if (used.suggestions) cfg.suggestions.channel ??= used.suggestions.id;
  if (used.starboard) cfg.starboard.channel ??= used.starboard.id;
  if (used.tempvoc && !guild.channels.cache.has(cfg.tempvoc.hub)) { cfg.tempvoc.hub = used.tempvoc.id; cfg.tempvoc.category = used.tempvoc.parentId; }
  if (used.tickets && !cfg.tickets.options.length) {
    cfg.tickets.category ??= used.tickets.parentId;
    cfg.tickets.roles = staff.slice(1).map(r => r.id);
    cfg.tickets.options = defaultOptions();
  }
  store.save(guild.id);
  return { made, used, member, staff };
}
const defaultOptions = () => [
  { id: "aide", label: "Aide", emoji: "🆘", desc: "Une question ou un problème", roles: [] },
  { id: "signalement", label: "Signalement", emoji: "🚨", desc: "Signaler un membre ou un abus", roles: [] },
  { id: "partenariat", label: "Partenariat", emoji: "🤝", desc: "Proposer une collaboration", roles: [] },
];

// Crée la catégorie de logs avec un salon par type.
async function createLogs(guild) {
  const { TYPES } = require("./logs"), cfg = store.guild(guild.id);
  const staff = Object.keys(cfg.perms).filter(id => guild.roles.cache.has(id));
  const permissionOverwrites = [{ id: guild.id, type: 0, deny: [P.ViewChannel] }, { id: guild.client.user.id, type: 1, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles] }, ...staff.map(id => ({ id, type: 0, allow: [P.ViewChannel], deny: [P.SendMessages] }))];
  const missing = Object.entries(TYPES).filter(([k]) => !guild.channels.cache.has(cfg.logs[k]));
  if (!missing.length) return 0;
  const cat = guild.channels.cache.find(c => c.type === T.GuildCategory && slug(c.name) === "logs") || await guild.channels.create({ name: "📁・LOGS", type: T.GuildCategory, permissionOverwrites, reason: "Salons de logs" });
  for (const [k, t] of missing) cfg.logs[k] = (await guild.channels.create({ name: `${t.emoji}・${t.channel}`, type: T.GuildText, parent: cat.id, permissionOverwrites, reason: "Salons de logs" })).id;
  store.save(guild.id);
  return missing.length;
}

module.exports = { snapshot, restore, autoBackup, TEMPLATES, preview, build, createLogs, defaultOptions };
