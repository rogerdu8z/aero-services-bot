// Antiraid / antinuke : lit le journal d'audit en temps réel, punit l'auteur puis annule les dégâts.
const { Events, AuditLogEvent: A, ChannelType, PermissionFlagsBits: P, OverwriteType } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail } = require("../core/handler");
const { log, record } = require("./logs");
const { isDangerous, isOwner, DANGER_BITS } = require("../core/perms");
const { Windows, fmtDuration, sleep, ts } = require("../core/util");

const MODULES = {
  antibot: { emoji: "🤖", name: "Antibot", desc: "Bots ajoutés sans autorisation" },
  antiwebhook: { emoji: "🪝", name: "Antiwebhook", desc: "Création de webhooks" },
  antichannel: { emoji: "📁", name: "Antisalon", desc: "Salons créés, supprimés ou modifiés" },
  antirole: { emoji: "🎭", name: "Antirôle", desc: "Rôles supprimés, rôles dangereux créés ou donnés" },
  antiupdate: { emoji: "🏠", name: "Antiupdate", desc: "Nom, icône et réglages du serveur" },
  antiban: { emoji: "🔨", name: "Antiban", desc: "Bannissements et expulsions en masse" },
  antiunban: { emoji: "🕊️", name: "Antiunban", desc: "Débannissements" },
  antieveryone: { emoji: "📣", name: "Antieveryone", desc: "Abus de @everyone et @here" },
  antijoin: { emoji: "🌊", name: "Antiraid d'arrivées", desc: "Arrivées massives de comptes" },
};
const PUNISH = { derank: "retrait des rôles", kick: "expulsion", ban: "bannissement", mute: "exclusion 24 h" };

const hits = new Windows();
const punishing = new Map();        // évite de punir 10 fois la même personne pendant une rafale
const deleted = new Map();          // id -> instantané d'un salon ou d'un rôle supprimé
const before = new Map();           // salonId -> état avant modification
const remap = new Map();            // ancien id -> nouvel id après restauration
const orphan = new Map();           // salonId -> ancienne catégorie

const keep = (map, id, v, ms = 60e3) => { map.set(id, v); setTimeout(() => { if (map.get(id) === v) map.delete(id); }, ms).unref(); };
const current = id => { let x = id; while (remap.has(x)) x = remap.get(x); return x; };

function trusted(guild, userId, state, member) {
  if (userId === guild.client.user.id || isOwner(guild, userId)) return true;
  if (state === "max") return false;
  const wl = store.guild(guild.id).security.whitelist;
  const m = member || guild.members.cache.get(userId);
  return wl.users.includes(userId) || !!m && wl.roles.some(r => m.roles.cache.has(r));
}

async function punish(guild, userId, how, reason) {
  const key = `${guild.id}:${userId}`;
  if (punishing.get(key) > Date.now()) return "déjà appliquée";
  punishing.set(key, Date.now() + 20e3);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member && how !== "ban") return "le membre a déjà quitté le serveur";
  // Le rôle d'intégration d'un bot ne se retire pas : on l'expulse.
  if (member?.user.bot && ["derank", "mute"].includes(how)) how = "kick";
  try {
    if (how === "ban") await guild.bans.create(userId, { reason });
    else if (how === "kick") await member.kick(reason);
    else if (how === "mute") await member.timeout(864e5, reason);
    else {
      const me = guild.members.me.roles.highest;
      const stay = member.roles.cache.filter(r => r.id !== guild.id && (r.managed || r.comparePositionTo(me) >= 0));
      await member.roles.set([...stay.keys()], reason);
      if (stay.some(r => isDangerous(r.permissions))) return "partielle : certains rôles sont au-dessus du mien";
    }
    if (member) record(guild, { type: how, user: member.user, mod: guild.client.user, reason });
    return PUNISH[how];
  } catch (e) {
    punishing.delete(key);
    return `**échec** (${e.code === 50013 ? "mon rôle est trop bas ou il me manque une permission" : e.message})`;
  }
}

async function alert(guild, key, userId, what, result, undone) {
  const { security } = store.guild(guild.id);
  const m = MODULES[key];
  await log(guild, "raid", {
    content: security.ping ? `<@&${security.ping}>` : undefined,
    allowedMentions: { roles: security.ping ? [security.ping] : [] },
    embeds: [ui.card(guild, {
      color: ui.C.raid, title: `🚨 ${m.name} déclenché`, desc: what,
      fields: [userId && ["Auteur", `<@${userId}>\n\`${userId}\``], ["Sanction", result], undone && ["Dégâts", undone]],
    })],
  });
}

// Compte une action. Renvoie true si le seuil est atteint.
function reached(guild, key, userId, value) {
  const mod = store.guild(guild.id).security.modules[key];
  const list = hits.hit(`${guild.id}:${key}:${userId}`, mod.per, value);
  return list.length >= mod.n ? list : null;
}

// Actions faites à travers le bot (+ban, +kick) : un modérateur piraté ne doit pas contourner l'antiban.
async function botAction(member, targetId) {
  const { guild } = member, mod = store.guild(guild.id).security.modules.antiban;
  if (mod.state === "off" || trusted(guild, member.id, mod.state, member) || !reached(guild, "antiban", member.id, targetId)) return false;
  const res = await punish(guild, member.id, mod.punish, "Antiban : trop de bannissements ou d'expulsions");
  await alert(guild, "antiban", member.id, `${member} a dépassé la limite de bannissements / expulsions avec les commandes du bot.`, res);
  return true;
}

// --- Restauration
const overwrites = c => [...c.permissionOverwrites.cache.values()].map(o => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));
const liveOverwrites = (guild, list) => list.map(o => ({ ...o, id: current(o.id) })).filter(o => o.type === OverwriteType.Member || guild.roles.cache.has(o.id));

function replaceId(node, from, to) {
  for (const k of Object.keys(node)) {
    if (node[k] === from) node[k] = to;
    else if (node[k] && typeof node[k] === "object") replaceId(node[k], from, to);
    if (k === from) { node[to] = node[k]; delete node[k]; }
  }
}
function adopt(guild, from, to) { remap.set(from, to); replaceId(store.guild(guild.id), from, to); store.save(guild.id); }

async function waitFor(map, id) {
  for (let i = 0; i < 20 && !map.has(id); i++) await sleep(100);
  return map.get(id);
}

async function restoreChannel(guild, id, saved) {
  const s = saved || await waitFor(deleted, id);
  if (!s) return "salon non restauré (il n'était pas en mémoire)";
  const parent = s.parent && guild.channels.cache.get(current(s.parent));
  const c = await guild.channels.create({
    name: s.name, type: s.type, topic: s.topic || undefined, nsfw: s.nsfw, rateLimitPerUser: s.slow || undefined, bitrate: s.bitrate ? Math.min(s.bitrate, guild.maximumBitrate) : undefined,
    userLimit: s.userLimit || undefined, parent: parent?.id, position: s.position, permissionOverwrites: liveOverwrites(guild, s.overwrites), reason: "Antiraid : restauration",
  });
  adopt(guild, id, c.id);
  if (s.type === ChannelType.GuildCategory) {
    for (const child of guild.channels.cache.filter(x => x.id !== c.id && (s.children.includes(x.id) || orphan.get(x.id) === id)).values()) await child.setParent(c.id, { lockPermissions: false }).catch(() => {});
  }
  return `${c} recréé (les anciens messages sont perdus)`;
}

async function restoreRole(guild, id, saved) {
  const s = saved || await waitFor(deleted, id);
  if (!s) return "rôle non restauré (il n'était pas en mémoire)";
  const r = await guild.roles.create({ name: s.name, colors: s.colors, hoist: s.hoist, mentionable: s.mentionable, permissions: BigInt(s.permissions) & guild.members.me.permissions.bitfield, reason: "Antiraid : restauration" });
  adopt(guild, id, r.id);
  await r.setPosition(Math.max(1, Math.min(s.position, guild.members.me.roles.highest.position - 1))).catch(() => {});
  for (const o of s.overwrites) await guild.channels.cache.get(current(o.channel))?.permissionOverwrites.set([...overwrites(guild.channels.cache.get(current(o.channel))), { id: r.id, type: OverwriteType.Role, allow: o.allow, deny: o.deny }]).catch(() => {});
  // Rendre le rôle à beaucoup de monde prend du temps : on le fait en arrière-plan.
  (async () => { for (const m of s.members) await guild.members.cache.get(m)?.roles.add(r.id, "Antiraid : restauration").catch(() => {}); })();
  return `${r} recréé et rendu à ${s.members.length} membre(s)`;
}

// --- Suppressions en masse : on garde tout de côté et un owner peut tout remettre d'un clic,
// même si l'antiraid est coupé ou si l'auteur est quelqu'un de confiance dont le compte a été volé.
const LOSS = { n: 3, per: 60e3, wait: 5000 };
const open = new Map(), timers = new Map(), posted = new Map();
const alive = (guild, id, s) => { const x = current(id); return (s.kind === "role" ? guild.roles : guild.channels).cache.has(x); };
const missing = (guild, inc) => Object.entries(inc.items).filter(([id, s]) => !alive(guild, id, s));

async function track(entry, guild) {
  const id = entry.targetId, cfg = store.guild(guild.id);
  if (cfg.tempvoc.active[id]) return;
  const s = await waitFor(deleted, id);
  if (!s) return;
  const list = hits.hit(`${guild.id}:loss`, LOSS.per, { id, s, by: entry.executorId }), all = cfg.security.incidents;
  let key = open.get(guild.id);
  if (!all[key] || all[key].done || Date.now() - all[key].last > 600e3) {
    if (list.length < LOSS.n) return;
    key = Date.now().toString(36);
    open.set(guild.id, key);
    all[key] = { at: Date.now(), last: 0, by: [], items: {}, done: false };
    for (const old of Object.keys(all).slice(0, -3)) delete all[old];
  }
  const inc = all[key];
  for (const { value: v } of list) {
    inc.items[v.id] ??= JSON.parse(JSON.stringify(v.s, (_, x) => (typeof x === "bigint" ? String(x) : x)));
    if (!inc.by.includes(v.by)) inc.by.push(v.by);
  }
  inc.last = Date.now();
  store.save(guild.id);
  // Une seule alerte, mise à jour toutes les 5 s au plus.
  if (!timers.has(key)) timers.set(key, setTimeout(() => { timers.delete(key); announce(guild, key).catch(e => console.error("[antiraid]", e)); }, LOSS.wait).unref());
}

function lossMsg(guild, key, inc) {
  const lost = missing(guild, inc), n = k => lost.filter(([, s]) => s.kind === k).length;
  return {
    embeds: [ui.card(guild, {
      color: inc.done ? ui.C.ok : ui.C.raid, title: inc.done ? "✅ Serveur remis en place" : "🆘 Suppressions en masse",
      desc: inc.done ? inc.result : `**${n("channel")}** salon(s) et **${n("role")}** rôle(s) ont disparu de **${guild.name}**.\nSi c'est un pirate, retire-lui d'abord ses droits, puis clique sur **Tout remettre**.\nSi c'était voulu, ignore ce message.`,
      fields: [["Supprimés par", inc.by.map(u => `<@${u}>`).join(" ") || "Inconnu"], !inc.done && ["Manquants", lost.slice(0, 20).map(([, s]) => `${s.kind === "role" ? "🎭" : "📁"} ${s.name}`).join("\n") + (lost.length > 20 ? `\n… et ${lost.length - 20} autres` : ""), false]],
    })],
    components: inc.done ? [] : [ui.row(ui.button(`raidfix:${guild.id}:${key}`, "Tout remettre", "green", "♻️"))],
  };
}

async function announce(guild, key) {
  const { security } = store.guild(guild.id), inc = security.incidents[key];
  if (!inc || inc.done) return;
  const sent = posted.get(key);
  if (!missing(guild, inc).length && !sent) return; // l'antiraid a déjà tout remis
  const p = lossMsg(guild, key, inc);
  if (sent) { await Promise.all(sent.map(m => m.edit(p).catch(() => {}))); return; }
  // Le salon de logs a pu être supprimé lui aussi : le propriétaire est toujours prévenu en privé.
  const owner = await guild.client.users.fetch(guild.ownerId).catch(() => null);
  posted.set(key, (await Promise.all([log(guild, "raid", { ...p, content: security.ping ? `<@&${security.ping}>` : undefined, allowedMentions: { roles: security.ping ? [security.ping] : [] } }), owner?.send(p).catch(() => null)])).filter(Boolean));
}

async function rebuild(guild, inc) {
  const list = missing(guild, inc), cat = ChannelType.GuildCategory, made = { ok: 0, bad: [] };
  // Rôles d'abord, puis catégories, puis salons : chacun retrouve ses permissions et sa place.
  const order = ([, s]) => (s.kind === "role" ? 0 : s.type === cat ? 1 : 2);
  for (const [id, s] of structuredClone(list).sort((a, b) => order(a) - order(b) || a[1].position - b[1].position)) {
    await (s.kind === "role" ? restoreRole : restoreChannel)(guild, id, s).then(() => made.ok++, () => made.bad.push(s.name));
  }
  return made;
}

const fixing = new Set();
onComponent("raidfix", async (i, [gid, key]) => {
  const guild = i.client.guilds.cache.get(gid) || fail("Je ne suis plus sur ce serveur.");
  if (!isOwner(guild, i.user.id)) fail("Seul un owner du serveur peut tout remettre.");
  const inc = store.guild(gid).security.incidents[key] || fail("Cette alerte est trop ancienne. Utilise `+backup restaurer`.");
  if (inc.done || fixing.has(key)) fail("C'est déjà fait, ou en cours.");
  fixing.add(key);
  try {
    await i.update({ components: [ui.row(ui.button("_wait", "Remise en place…", "grey", "⏳", true))] });
    const { ok, bad } = await rebuild(guild, inc);
    if (!ok && bad.length) { await i.editReply(lossMsg(guild, key, inc)); fail("Discord a refusé : vérifie que mon rôle est tout en haut et que j'ai la permission Administrateur."); }
    inc.done = true;
    inc.result = `**${ok}** élément(s) recréé(s) avec leurs permissions. Les anciens messages des salons sont perdus.${bad.length ? `\n⚠️ Refusés par Discord : ${bad.slice(0, 15).map(n => `\`${n}\``).join(", ")}` : ""}`;
    store.save(gid);
    const p = lossMsg(guild, key, inc);
    await i.editReply(p);
    await Promise.all((posted.get(key) || []).filter(m => m.id !== i.message.id).map(m => m.edit(p).catch(() => {})));
  } finally { fixing.delete(key); }
});

const change = (entry, key) => entry.changes?.find(c => c.key === key);
const newDanger = (from, to) => (BigInt(to || 0) & ~BigInt(from || 0) & DANGER_BITS) !== 0n;

// Pour chaque événement : module concerné, description, et fonction d'annulation. null = action sans danger.
function classify(entry, guild) {
  const id = entry.targetId, cfg = store.guild(guild.id);
  switch (entry.action) {
    case A.BotAdd: return ["antibot", `Bot ajouté : <@${id}>`, async () => { await guild.members.kick(id, "Antibot"); return "bot expulsé"; }];
    case A.WebhookCreate: return ["antiwebhook", `Webhook créé : \`${change(entry, "name")?.new ?? id}\``, async () => { await guild.client.deleteWebhook(id, { reason: "Antiwebhook" }); return "webhook supprimé"; }];
    case A.ChannelCreate: return ["antichannel", `Salon créé : \`${change(entry, "name")?.new ?? id}\``, async () => { await guild.channels.delete(id, "Antiraid"); return "salon supprimé"; }];
    case A.ChannelDelete:
      if (cfg.tempvoc.active[id]) return null;
      return ["antichannel", `Salon supprimé : \`${change(entry, "name")?.old ?? id}\``, () => restoreChannel(guild, id)];
    case A.ChannelUpdate: case A.ChannelOverwriteCreate: case A.ChannelOverwriteUpdate: case A.ChannelOverwriteDelete: {
      if (cfg.tempvoc.active[id]) return null;
      return ["antichannel", `Salon modifié : <#${id}>`, async () => {
        const s = await waitFor(before, id), c = guild.channels.cache.get(id);
        if (!s || !c) return "modification non annulée";
        await c.edit({ name: s.name, topic: s.topic ?? undefined, nsfw: s.nsfw, rateLimitPerUser: s.slow, parent: s.parent, permissionOverwrites: liveOverwrites(guild, s.overwrites), reason: "Antiraid : restauration" });
        return "modification annulée";
      }];
    }
    case A.RoleDelete: return ["antirole", `Rôle supprimé : \`${change(entry, "name")?.old ?? id}\``, () => restoreRole(guild, id)];
    case A.RoleCreate:
      if (!isDangerous(change(entry, "permissions")?.new || 0)) return null;
      return ["antirole", `Rôle dangereux créé : \`${change(entry, "name")?.new ?? id}\``, async () => { await guild.roles.delete(id, "Antiraid"); return "rôle supprimé"; }];
    case A.RoleUpdate: {
      const p = change(entry, "permissions");
      if (!p || !newDanger(p.old, p.new)) return null;
      return ["antirole", `Permissions dangereuses ajoutées au rôle <@&${id}>`, async () => { await guild.roles.edit(id, { permissions: BigInt(p.old || 0), reason: "Antiraid" }); return "permissions remises comme avant"; }];
    }
    case A.MemberRoleUpdate: {
      const bad = (change(entry, "$add")?.new || []).map(r => guild.roles.cache.get(r.id)).filter(r => r && isDangerous(r.permissions));
      if (!bad.length) return null;
      return ["antirole", `Rôle dangereux donné à <@${id}> : ${bad.join(" ")}`, async () => { const m = await guild.members.fetch(id); await m.roles.remove(bad, "Antiraid"); return "rôle retiré"; }];
    }
    case A.GuildUpdate: return ["antiupdate", "Réglages du serveur modifiés" + (entry.changes?.length ? ` : ${entry.changes.map(c => `\`${c.key}\``).join(", ")}` : ""), async () => {
      const edit = {}, n = change(entry, "name"), v = change(entry, "verification_level"), i = change(entry, "icon_hash");
      if (n) edit.name = n.old;
      if (v) edit.verificationLevel = v.old;
      if (i) edit.icon = i.old ? guild.client.rest.cdn.icon(guild.id, i.old, { extension: "png", size: 1024 }) : null;
      if (!Object.keys(edit).length) return "changement signalé, à vérifier à la main";
      await guild.edit({ ...edit, reason: "Antiraid" });
      return "réglages remis comme avant";
    }];
    case A.MemberBanAdd: return ["antiban", "Bannissements en masse", null, id];
    case A.MemberKick: return ["antiban", "Expulsions en masse", null, null];
    case A.MemberPrune: return ["antiban", "Purge de membres (prune)", null, null];
    case A.MemberBanRemove: return ["antiunban", `Débannissement de <@${id}>`, async () => { await guild.bans.create(id, { reason: "Antiunban" }); return "de nouveau banni"; }];
    default: return null;
  }
}

async function onAudit(entry, guild) {
  const by = entry.executorId;
  if (!by || by === guild.client.user.id) return;
  if ([A.ChannelDelete, A.RoleDelete].includes(entry.action)) track(entry, guild).catch(e => console.error("[antiraid]", e));
  const found = classify(entry, guild);
  if (!found) return;
  const [key, what, undo, value] = found;
  const mod = store.guild(guild.id).security.modules[key];
  if (mod.state === "off") return;
  const member = guild.members.cache.get(by) || await guild.members.fetch(by).catch(() => null);
  if (trusted(guild, by, mod.state, member)) return;
  const over = reached(guild, key, by, value);
  // On neutralise d'abord l'auteur, puis on répare.
  const result = over ? await punish(guild, by, mod.punish, `${MODULES[key].name} : ${what.replace(/<[@#]&?\d+>/g, "").slice(0, 200)}`) : "aucune (seuil non atteint)";
  let undone = null;
  if (undo) undone = await undo().catch(e => `annulation impossible (${e.message})`);
  else if (over && key === "antiban") {
    const victims = [...new Set(over.map(e => e.value).filter(Boolean))].filter(v => v !== true && v !== 1);
    let n = 0;
    for (const v of victims) if (await guild.bans.remove(v, "Antiban : annulation").then(() => true, () => false)) n++;
    if (n) undone = `${n} personne(s) débannie(s)`;
  }
  if (over || undo) await alert(guild, key, by, what, result, undone);
}

// --- Arrivées
const raid = new Map(); // guildId -> fin du mode raid
async function onJoin(member) {
  const { guild } = member, { security } = store.guild(guild.id);
  const bl = security.blacklist[member.id];
  if (bl) { await member.ban({ reason: `Liste noire : ${bl.reason}` }).catch(() => {}); return true; }
  if (member.user.bot) return false;
  const age = Date.now() - member.user.createdTimestamp;
  if (security.minAge && age < security.minAge && !security.whitelist.users.includes(member.id)) {
    await member.send({ embeds: [ui.card(guild, { color: ui.C.warn, title: "Compte trop récent", desc: `**${guild.name}** n'accepte que les comptes créés depuis plus de **${fmtDuration(security.minAge)}**.\nTu pourras revenir ${ts(member.user.createdTimestamp + security.minAge)}.` })] }).catch(() => {});
    await member.kick("Compte trop récent").catch(() => {});
    await log(guild, "raid", ui.card(guild, { color: ui.C.raid, title: "🐣 Compte trop récent expulsé", desc: `${member} \`${member.user.username}\`\nCréé ${ts(member.user.createdTimestamp)}` }));
    return true;
  }
  const mod = security.modules.antijoin;
  if (mod.state === "off") return false;
  const act = m => (mod.punish === "ban" ? m.ban({ reason: "Raid" }) : mod.punish === "mute" ? m.timeout(864e5, "Raid") : m.kick("Raid")).then(() => true, () => false);
  if (raid.get(guild.id) > Date.now()) { raid.set(guild.id, Date.now() + 120e3); await act(member); return true; }
  const list = hits.hit(`${guild.id}:join`, mod.per, member);
  if (list.length < mod.n) return false;
  raid.set(guild.id, Date.now() + 120e3);
  hits.clear(`${guild.id}:join`);
  const done = (await Promise.all(list.map(e => act(e.value)))).filter(Boolean).length;
  await alert(guild, "antijoin", null, `**${list.length} arrivées** en moins de ${fmtDuration(mod.per)}. Les nouveaux arrivants sont bloqués jusqu'à 2 minutes de calme.`, `${done} compte(s) traité(s)`);
  return true;
}

// --- @everyone
async function onEveryone(message) {
  const { guild, member } = message;
  if (!message.mentions.everyone || !member) return false;
  const mod = store.guild(guild.id).security.modules.antieveryone;
  if (mod.state === "off" || trusted(guild, member.id, mod.state, member)) return false;
  if (!reached(guild, "antieveryone", member.id)) return false;
  await message.delete().catch(() => {});
  await alert(guild, "antieveryone", member.id, `Trop de mentions @everyone / @here dans ${message.channel}.`, await punish(guild, member.id, mod.punish, "Abus de @everyone"), "message supprimé");
  return true;
}

// --- Mode panique : ferme tout le serveur, mémorise l'état exact pour le remettre ensuite.
async function panic(guild, on, by) {
  const cfg = store.guild(guild.id), me = guild.members.me;
  if (on) {
    const saved = { at: Date.now(), by, level: guild.verificationLevel, channels: {} };
    cfg.security.panic = saved;
    store.save(guild.id);
    await guild.setVerificationLevel(4, "Mode panique").catch(() => {});
    await guild.disableInvites(true).catch(() => {}); // seulement sur les serveurs « communauté »
    for (const c of guild.channels.cache.filter(c => !c.isThread() && c.type !== ChannelType.GuildCategory && c.permissionsFor(me).has(P.ManageRoles)).values()) {
      const o = c.permissionOverwrites.cache.get(guild.id);
      const state = bit => o?.allow.has(bit) ? true : o?.deny.has(bit) ? false : null;
      const prev = { SendMessages: state(P.SendMessages), Connect: state(P.Connect), AddReactions: state(P.AddReactions) };
      await c.permissionOverwrites.edit(guild.id, { SendMessages: false, Connect: false, AddReactions: false }, { reason: "Mode panique" }).then(() => { saved.channels[c.id] = prev; }, () => {});
    }
    store.save(guild.id);
    return Object.keys(saved.channels).length;
  }
  const saved = cfg.security.panic;
  let n = 0;
  await guild.setVerificationLevel(saved.level, "Fin du mode panique").catch(() => {});
  await guild.disableInvites(false).catch(() => {});
  for (const [id, prev] of Object.entries(saved.channels)) {
    const c = guild.channels.cache.get(id);
    if (c && await c.permissionOverwrites.edit(guild.id, prev, { reason: "Fin du mode panique" }).then(() => true, () => false)) n++;
  }
  cfg.security.panic = null;
  store.save(guild.id);
  return n;
}

// Catégorie supprimée juste avant le salon : Discord a déjà vidé son parent, on retrouve l'ancien.
const lostParent = c => { const id = orphan.get(c.id); return id && !c.guild.channels.cache.has(id) ? id : null; };

function init(client) {
  client.on(Events.GuildAuditLogEntryCreate, (e, g) => onAudit(e, g).catch(x => console.error("[antiraid]", x)));
  client.on(Events.ChannelDelete, c => {
    if (!c.guild) return;
    keep(deleted, c.id, { kind: "channel", name: c.name, type: c.type, topic: c.topic, nsfw: c.nsfw, slow: c.rateLimitPerUser, bitrate: c.bitrate, userLimit: c.userLimit, parent: c.parentId ?? lostParent(c), position: c.rawPosition, overwrites: overwrites(c), children: c.type === ChannelType.GuildCategory ? [...c.guild.channels.cache.filter(x => x.parentId === c.id).keys()] : [] }, 300e3);
  });
  client.on(Events.ChannelUpdate, (a, b) => {
    if (!b.guild) return;
    if (a.parentId && !b.parentId) keep(orphan, b.id, a.parentId, 300e3);
    // Pendant une rafale, on garde l'état d'origine et pas les états intermédiaires.
    if (!before.has(b.id)) keep(before, b.id, { name: a.name, topic: a.topic, nsfw: a.nsfw, slow: a.rateLimitPerUser, parent: a.parentId, overwrites: overwrites(a) }, 10e3);
  });
  client.on(Events.GuildRoleDelete, r => keep(deleted, r.id, {
    kind: "role", name: r.name, colors: { primaryColor: r.colors.primaryColor }, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield, position: r.position,
    members: [...r.guild.members.cache.filter(m => m._roles.includes(r.id)).keys()],
    overwrites: r.guild.channels.cache.filter(c => c.permissionOverwrites?.cache.has(r.id)).map(c => { const o = c.permissionOverwrites.cache.get(r.id); return { channel: c.id, allow: o.allow.bitfield, deny: o.deny.bitfield }; }),
  }, 300e3));
}

module.exports = { init, LOSS, MODULES, PUNISH, trusted, onJoin, onEveryone, botAction, panic, raid };
