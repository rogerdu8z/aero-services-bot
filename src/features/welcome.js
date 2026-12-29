// Arrivées, départs, suivi des invitations, vérification à l'entrée.
const { Events, MessageFlags } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail } = require("../core/handler");
const { log, who } = require("./logs");
const security = require("./security");
const cards = require("./cards");
const { decorate } = require("./banners");
const { ts, num, shuffle, fmtDuration, truncate } = require("../core/util");

// Codes d'invitation en mémoire : guildId -> Map(code -> { uses, inviter })
const codes = (store.inviteCodes = new Map());

async function cacheInvites(guild) {
  const list = await guild.invites.fetch().catch(() => null);
  const map = new Map();
  if (list) for (const i of list.values()) map.set(i.code, { uses: i.uses || 0, inviter: i.inviterId || i.inviter?.id || null });
  if (list) codes.set(guild.id, map);
  return list ? map : null;
}

async function whoInvited(guild) {
  const old = codes.get(guild.id), now = await cacheInvites(guild);
  if (!old || !now) return null;
  for (const [code, v] of now) if (v.uses > (old.get(code)?.uses || 0)) return v.inviter;
  // Invitation à usage unique : elle disparaît dès qu'elle est utilisée.
  const gone = [...old].filter(([code]) => !now.has(code));
  return gone.length === 1 ? gone[0][1].inviter : null;
}

const inviteStats = (cfg, id) => (cfg.invites.stats[id] ||= { total: 0, left: 0, fake: 0, bonus: 0 });
const inviteCount = s => Math.max(0, s.total - s.left - s.fake + s.bonus);

function render(text, member, extra = {}) {
  const vars = {
    user: `<@${member.id}>`, username: member.user.username, name: member.displayName, id: member.id, server: member.guild.name,
    count: num(member.guild.memberCount), created: ts(member.user.createdTimestamp), inviter: extra.inviter ? `<@${extra.inviter}>` : "inconnu",
    invites: extra.invites ?? 0, level: extra.level ?? "", date: ts(Date.now(), "D"),
  };
  return String(text).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? vars[k] : all));
}

function welcomeCard(member, extra) {
  const cfg = store.guild(member.guild.id);
  // Uniquement les salons vraiment réglés sur ce serveur.
  const salon = (id, text) => id && member.guild.channels.cache.has(id) && `${text} <#${id}>`;
  const start = [
    salon(cfg.verify.role && cfg.verify.channel, "🔐 Vérifie-toi dans"),
    salon(cfg.tickets.message && cfg.tickets.channel, "🎫 Besoin d'aide ?"),
    salon(cfg.suggestions.channel, "💡 Une idée ?"),
  ].filter(Boolean);
  return ui.card(member.guild, {
    author: { name: `${member.displayName} vient d'arriver`, iconURL: member.user.displayAvatarURL({ size: 64 }) },
    title: `👋 Bienvenue sur ${member.guild.name}`,
    desc: render(cfg.welcome.message, member, extra), thumb: member.user.displayAvatarURL({ size: 256 }), image: cfg.welcome.image,
    fields: [
      start.length && ["🧭 Pour bien commencer", ui.quote(start), false],
      ["👥 Membres", `**${num(member.guild.memberCount)}**`], ["📅 Compte créé", ts(member.user.createdTimestamp)],
      extra?.inviter && ["✉️ Invité par", `<@${extra.inviter}> · **${num(extra.invites)}** invit.`],
    ],
  });
}

// L'embed de bienvenue, avec la carte en image si elle est active (une bannière choisie passe devant).
async function welcomeMessage(member, extra) {
  const w = store.guild(member.guild.id).welcome, embed = welcomeCard(member, extra), png = w.card && !w.image ? await cards.welcome(member) : null;
  if (!png) return { embeds: [embed] };
  return { embeds: [embed.setThumbnail(null).setImage("attachment://bienvenue.png")], files: [{ attachment: png, name: "bienvenue.png" }] };
}

function leaveCard(member, extra) {
  const cfg = store.guild(member.guild.id);
  return ui.card(member.guild, {
    color: ui.C.grey, title: "🚪 À bientôt", desc: render(cfg.leave.message, member, extra), thumb: member.user.displayAvatarURL({ size: 256 }),
    fields: [member.joinedTimestamp && ["📥 Arrivé", ts(member.joinedTimestamp)], extra?.inviter && ["✉️ Invité par", `<@${extra.inviter}>`]],
  });
}

async function leaveMessage(member, extra) {
  const embed = leaveCard(member, extra), png = store.guild(member.guild.id).leave.card ? await cards.leave(member) : null;
  if (!png) return { embeds: [embed] };
  return { embeds: [embed.setThumbnail(null).setImage("attachment://depart.png")], files: [{ attachment: png, name: "depart.png" }] };
}

// Déjà connu du bot : vérification déjà réussie, ou données de membre existantes (XP, réputation, économie).
const knownMember = (cfg, id) => !!(cfg.verify?.known?.[id] || cfg.xp?.[id] || cfg.rep?.[id] || cfg.eco?.users?.[id]);

async function onAdd(member) {
  const { guild } = member, cfg = store.guild(guild.id);
  if (await security.onJoin(member)) return;
  const inviter = member.user.bot ? null : await whoInvited(guild);
  let invites = 0;
  if (inviter && inviter !== member.id) {
    const s = inviteStats(cfg, inviter), back = cfg.invites.by[member.id];
    if (!back) s.total++;                                           // un retour ne compte pas deux fois
    else if (back.left && store.guild(guild.id).invites.stats[back.by]) cfg.invites.stats[back.by].left = Math.max(0, cfg.invites.stats[back.by].left - 1);
    const fake = !back && Date.now() - member.user.createdTimestamp < 7 * 864e5;
    if (fake) s.fake++;
    cfg.invites.by[member.id] = { by: back?.by || inviter, fake: back?.fake || fake, left: false };
    invites = inviteCount(s);
    store.save(guild.id);
  }
  const roles = (member.user.bot ? cfg.welcome.botRoles : cfg.welcome.roles).filter(r => guild.roles.cache.has(r));
  if (roles.length) await member.roles.add(roles, "Rôle automatique").catch(e => log(guild, "mod", ui.warn(guild, `Rôle automatique impossible pour ${member} : ${e.message}`)));
  // Membre déjà connu du bot (déjà vérifié ou présent dans ses données) : on lui rend le rôle de vérification sans captcha.
  if (!member.user.bot && cfg.verify.role && !member.roles.cache.has(cfg.verify.role) && knownMember(cfg, member.id)) {
    const vr = guild.roles.cache.get(cfg.verify.role);
    if (vr) await member.roles.add(vr, "Membre déjà vérifié (connu du bot)")
      .then(() => log(guild, "member", ui.card(guild, { color: ui.C.ok, author: who(member.user), title: "♻️ Membre déjà vérifié", desc: `${member} \`${member.id}\` est déjà connu du bot : ${vr} lui est redonné automatiquement.`, time: false })))
      .catch(e => log(guild, "mod", ui.warn(guild, `Rôle de vérification impossible pour ${member} : ${e.message}`)));
  }
  const w = cfg.welcome.channel && guild.channels.cache.get(cfg.welcome.channel);
  if (w && !member.user.bot) await w.send({ content: `${member}`, ...await welcomeMessage(member, { inviter, invites }), allowedMentions: { users: [member.id] } }).catch(() => {});
  if (cfg.welcome.dm && !member.user.bot) await member.send({ embeds: [ui.card(guild, { title: `👋 Bienvenue sur ${guild.name}`, thumb: guild.iconURL({ size: 256 }), desc: render(cfg.welcome.dm, member, { inviter, invites }) })] }).catch(() => {});
  await log(guild, "member", ui.card(guild, { color: ui.C.ok, author: who(member.user), title: "📥 Arrivée", desc: `${member} \`${member.id}\``, fields: [["Compte créé", ts(member.user.createdTimestamp)], ["Invité par", inviter ? `<@${inviter}>` : "Inconnu"], ["Membres", num(guild.memberCount)]] }));
}

async function onRemove(member) {
  const { guild } = member, cfg = store.guild(guild.id);
  const by = cfg.invites.by[member.id];
  if (by && !by.left) { by.left = true; if (!by.fake) inviteStats(cfg, by.by).left++; store.save(guild.id); }
  const c = cfg.leave.channel && guild.channels.cache.get(cfg.leave.channel);
  if (c && !member.user.bot) await c.send(await leaveMessage(member, { inviter: by?.by })).catch(() => {});
  await log(guild, "member", ui.card(guild, { color: ui.C.error, author: who(member.user), title: "📤 Départ", desc: `${member} \`${member.id}\``, fields: [member.joinedTimestamp && ["Présent depuis", ts(member.joinedTimestamp)], ["Rôles", member.roles?.cache.filter(r => r.id !== guild.id).map(r => `${r}`).join(" ") || "Aucun", false]] }));
}

// --- Vérification
const EMOJIS = [["🍎", "la pomme"], ["🚗", "la voiture"], ["🐶", "le chien"], ["⚽", "le ballon"], ["🎸", "la guitare"], ["🌵", "le cactus"], ["🔑", "la clé"], ["🚀", "la fusée"], ["🎁", "le cadeau"], ["🐟", "le poisson"]];
const challenges = new Map(); // userId -> { answer, tries, until }

function verifyPanel(guild) {
  const cfg = store.guild(guild.id);
  return {
    embeds: [ui.card(guild, {
      title: "🔐 Vérification", thumb: guild.iconURL({ size: 256 }), time: false,
      desc: `Une dernière étape avant d'entrer sur **${guild.name}** : montre-nous que tu n'es pas un robot.`,
      fields: [
        ["📋 Comment faire", ui.quote(["**1.** Lis le règlement du serveur", "**2.** Clique sur **Me vérifier**", cfg.verify.mode === "captcha" ? "**3.** Appuie sur l'emoji demandé" : "**3.** C'est tout !"]), false],
        ["🔓 Ce que tu débloques", "Tous les salons réservés aux membres", false],
      ],
    })],
    components: [ui.row(ui.button("verify", "Me vérifier", "green", "✅"))],
  };
}

async function publishVerify(guild, channel) {
  const v = store.guild(guild.id).verify, old = v.message && await guild.channels.cache.get(v.channel)?.messages.fetch(v.message).catch(() => null);
  const msg = await channel.send(await decorate(guild, "verification", verifyPanel(guild)));
  if (old) await old.delete().catch(() => {});
  v.channel = channel.id; v.message = msg.id;
  store.save(guild.id);
  return msg;
}

function askCaptcha(guild, userId, tries) {
  const five = shuffle(EMOJIS).slice(0, 5), answer = five[Math.floor(Math.random() * 5)];
  const slot = five.indexOf(answer);
  challenges.set(userId + guild.id, { slot, tries, until: Date.now() + 120e3 });
  // L'identifiant du bouton ne contient que sa position : un robot n'y lit pas la réponse.
  return { embeds: [ui.card(guild, { title: "🧩 Petite vérification", desc: `Clique sur **${answer[1]}** pour entrer.`, footer: `${3 - tries} essai(s) restant(s)`, time: false })], components: [ui.row(five.map((e, n) => ui.button(`verify:${n}`, "", "grey", e[0])))] };
}

async function pass(i, cfg) {
  const role = i.guild.roles.cache.get(cfg.verify.role) || fail("Le rôle de vérification n'existe plus. Préviens le staff.");
  await i.member.roles.add(role, "Vérification réussie");
  (cfg.verify.known ||= {})[i.user.id] = Date.now();
  store.save(i.guild.id);
  challenges.delete(i.user.id + i.guild.id);
  await log(i.guild, "member", ui.card(i.guild, { color: ui.C.ok, author: who(i.user), title: "✅ Membre vérifié", desc: `${i.member}` }));
  return { embeds: [ui.ok(i.guild, `Tu es vérifié. Bienvenue sur **${i.guild.name}** !`)], components: [] };
}

onComponent("verify", async (i, [slot]) => {
  const cfg = store.guild(i.guild.id), key = i.user.id + i.guild.id;
  if (!cfg.verify.role) fail("La vérification n'est plus configurée.");
  if (i.member.roles.cache.has(cfg.verify.role)) fail("Tu es déjà vérifié.");
  const age = Date.now() - i.user.createdTimestamp;
  if (cfg.verify.minAge && age < cfg.verify.minAge) fail(`Ton compte Discord est trop récent. Reviens ${ts(i.user.createdTimestamp + cfg.verify.minAge)}.`);
  const ch = challenges.get(key);
  if (ch?.locked > Date.now()) fail(`Trop d'erreurs. Réessaie dans ${fmtDuration(ch.locked - Date.now())}.`);
  if (slot === undefined) {
    if (cfg.verify.mode === "bouton") return i.reply({ ...await pass(i, cfg), flags: MessageFlags.Ephemeral });
    return i.reply({ ...askCaptcha(i.guild, i.user.id, 0), flags: MessageFlags.Ephemeral });
  }
  if (!ch || ch.until < Date.now()) return i.update(askCaptcha(i.guild, i.user.id, ch?.tries || 0));
  if (Number(slot) === ch.slot) return i.update(await pass(i, cfg));
  if (ch.tries + 1 >= 3) {
    challenges.set(key, { locked: Date.now() + 300e3 });
    return i.update({ embeds: [ui.err(i.guild, "Trois erreurs : réessaie dans 5 minutes.")], components: [] });
  }
  return i.update(askCaptcha(i.guild, i.user.id, ch.tries + 1));
});

function init(client) {
  client.on(Events.GuildMemberAdd, m => onAdd(m).catch(e => console.error("[arrivée]", e)));
  client.on(Events.GuildMemberRemove, m => onRemove(m).catch(e => console.error("[départ]", e)));
  client.on(Events.InviteCreate, i => codes.get(i.guild?.id)?.set(i.code, { uses: i.uses || 0, inviter: i.inviterId }));
  // À la suppression, on attend un peu : une invitation à usage unique est supprimée juste avant l'arrivée.
  client.on(Events.InviteDelete, i => setTimeout(() => codes.get(i.guild?.id)?.delete(i.code), 5000).unref());
}

module.exports = { init, render, welcomeMessage, leaveMessage, publishVerify, verifyPanel, cacheInvites, inviteStats, inviteCount, truncate, challenges, knownMember };
