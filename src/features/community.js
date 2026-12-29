// Giveaways, suggestions, rolemenus, niveaux, starboard, sticky, AFK, vocaux temporaires, compteurs, tâches programmées.
const { Events, ChannelType, PermissionFlagsBits: P, MessageFlags, OverwriteType } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail } = require("../core/handler");
const { levelOf, roleBlock, isDangerous } = require("../core/perms");
const { log, record } = require("./logs");
const { render } = require("./welcome");
const cards = require("./cards");
const badges = require("./badges");
const { ts, num, bar, shuffle, randInt, fmtDuration, truncate, plural } = require("../core/util");

// ---------------------------------------------------------------- Tâches programmées
function schedule(guildId, type, at, data) {
  const cfg = store.guild(guildId), task = { id: Date.now().toString(36) + randInt(100, 999), type, at, ...data };
  cfg.tasks.push(task);
  store.save(guildId);
  return task;
}
function unschedule(guildId, test) {
  const cfg = store.guild(guildId), n = cfg.tasks.length;
  cfg.tasks = cfg.tasks.filter(t => !test(t));
  if (cfg.tasks.length !== n) store.save(guildId);
  return n - cfg.tasks.length;
}

const RUN = {
  async unban(guild, t) {
    await guild.bans.remove(t.user, "Fin du bannissement temporaire");
    const user = await guild.client.users.fetch(t.user);
    record(guild, { type: "unban", user, mod: guild.client.user, reason: "Fin du bannissement temporaire" });
  },
  async unrole(guild, t) { const m = await guild.members.fetch(t.user); await m.roles.remove(t.role, "Fin du rôle temporaire"); },
  async giveaway(guild, t) { await endGiveaway(guild, t.message); },
  async remind(guild, t) {
    const embed = ui.card(guild, { title: "⏰ Rappel", desc: t.text, footer: "Créé" }).setTimestamp(t.created);
    const c = guild.channels.cache.get(t.channel);
    const sent = await c?.send({ content: `<@${t.user}>`, embeds: [embed], allowedMentions: { users: [t.user] } }).catch(() => null);
    if (!sent) await (await guild.client.users.fetch(t.user)).send({ embeds: [embed] });
  },
};

let ticking = false;
async function tick(client) {
  if (ticking) return;
  ticking = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      if (!guild.available) continue;
      const cfg = store.guild(guild.id), due = cfg.tasks.filter(t => t.at <= Date.now());
      if (!due.length) continue;
      cfg.tasks = cfg.tasks.filter(t => t.at > Date.now());
      store.save(guild.id);
      for (const t of due) await RUN[t.type]?.(guild, t).catch(e => {
        // Erreur Discord définitive (membre parti, déjà débanni…) : inutile de réessayer. Sinon, nouvel essai dans 1 min.
        if (!e.code && (t.tries = (t.tries || 0) + 1) < 5) { cfg.tasks.push({ ...t, at: Date.now() + 60e3 }); store.save(guild.id); }
        else console.warn(`[tâche ${t.type}]`, e.message);
      });
    }
  } finally { ticking = false; }
}

// ---------------------------------------------------------------- Giveaways
function giveawayMsg(guild, g) {
  const ended = !!g.winners, n = g.users.length;
  return {
    embeds: [ui.card(guild, {
      color: ended ? ui.C.grey : 0xff73fa, title: `🎁 ${g.prize}`, time: false,
      desc: ended
        ? [g.winners.length ? `**Gagnant${g.winners.length > 1 ? "s" : ""}** : ${g.winners.map(w => `<@${w}>`).join(", ")}` : "**Personne n'a participé.**", "", ui.quote([`Terminé ${ts(g.end)}`, `Organisé par <@${g.host}>`])]
        : ["Clique sur **Participer** pour tenter ta chance !", "", ui.quote([`⏳ Fin ${ts(g.end)} (${ts(g.end, "f")})`, `🏆 ${plural(g.n, "gagnant")}`, `👤 Organisé par <@${g.host}>`, g.role && `🔒 Réservé à <@&${g.role}>`])],
      footer: plural(n, "participant"),
    })],
    components: [ui.row(ui.button("gw", ended ? "Terminé" : `Participer · ${num(n)}`, ended ? "grey" : "blue", "🎉", ended))],
  };
}
async function draw(guild, g, count, exclude = []) {
  const out = [];
  for (const id of shuffle(g.users.filter(u => !exclude.includes(u)))) {
    if (out.length >= count) break;
    if (await guild.members.fetch(id).catch(() => null)) out.push(id);
  }
  return out;
}
async function endGiveaway(guild, messageId) {
  const cfg = store.guild(guild.id), g = cfg.giveaways[messageId] || fail("Giveaway introuvable.");
  if (g.winners) fail("Ce giveaway est déjà terminé.");
  g.winners = await draw(guild, g, g.n);
  g.end = Math.min(g.end, Date.now());
  unschedule(guild.id, t => t.type === "giveaway" && t.message === messageId);
  store.save(guild.id);
  const c = guild.channels.cache.get(g.channel), msg = await c?.messages.fetch(messageId).catch(() => null);
  if (msg) {
    await msg.edit(giveawayMsg(guild, g));
    await msg.reply(g.winners.length ? { content: `🎉 Bravo ${g.winners.map(w => `<@${w}>`).join(", ")} ! Tu gagnes **${g.prize}**.`, allowedMentions: { users: g.winners } } : { embeds: [ui.warn(guild, "Aucun participant : pas de gagnant.")] });
  }
  return g;
}
async function startGiveaway(channel, { prize, dur, n, host, role }) {
  const g = { prize: truncate(prize, 200), n, host, role: role || null, channel: channel.id, end: Date.now() + dur, users: [] };
  const msg = await channel.send(giveawayMsg(channel.guild, g));
  store.guild(channel.guild.id).giveaways[msg.id] = g;
  schedule(channel.guild.id, "giveaway", g.end, { message: msg.id });
  return msg;
}
const refreshers = new Map();
onComponent("gw", async i => {
  const g = store.guild(i.guild.id).giveaways[i.message.id] || fail("Ce giveaway n'existe plus.");
  if (g.winners) fail("Ce giveaway est terminé.");
  if (g.role && !i.member.roles.cache.has(g.role)) fail(`Il faut le rôle <@&${g.role}> pour participer.`);
  const at = g.users.indexOf(i.user.id);
  at < 0 ? g.users.push(i.user.id) : g.users.splice(at, 1);
  store.save(i.guild.id);
  await i.reply({ embeds: [at < 0 ? ui.ok(i.guild, "Tu participes ! Bonne chance 🍀") : ui.warn(i.guild, "Tu ne participes plus.")], flags: MessageFlags.Ephemeral });
  // Le compteur est rafraîchi au plus toutes les 3 s pour ne pas saturer Discord.
  if (!refreshers.has(i.message.id)) refreshers.set(i.message.id, setTimeout(() => { refreshers.delete(i.message.id); if (!g.winners) i.message.edit(giveawayMsg(i.guild, g)).catch(() => {}); }, 3000));
});

// ---------------------------------------------------------------- Suggestions
const STATUS = { open: ["En attente", null], yes: ["✅ Acceptée", ui.C.ok], no: ["❌ Refusée", ui.C.error] };
function suggestionMsg(guild, s) {
  const up = s.up.length, down = s.down.length, total = up + down, [label, color] = STATUS[s.status];
  return {
    embeds: [ui.card(guild, {
      color: color ?? undefined, author: { name: s.name, iconURL: s.avatar }, title: `💡 Suggestion n°${s.n}`, desc: s.text,
      fields: [["Votes", `👍 **${up}**  ${bar(total ? up / total : 0, 14)}  **${down}** 👎`, false], ["Statut", label], s.by && ["Décision de", `<@${s.by}>`], s.reason && ["Réponse", s.reason, false]],
    })],
    components: s.status === "open" ? [ui.row(ui.button("sug:up", String(up), "green", "👍"), ui.button("sug:down", String(down), "red", "👎"), ui.button("sug:yes", "Accepter", "grey", "✅"), ui.button("sug:no", "Refuser", "grey", "❌"))] : [],
  };
}
async function suggest(member, text) {
  const { guild } = member, cfg = store.guild(guild.id), c = guild.channels.cache.get(cfg.suggestions.channel) || fail("Aucun salon de suggestions. Le staff peut le choisir avec `+suggestion-salon`.");
  const s = { n: ++cfg.suggestions.count, user: member.id, name: member.displayName, avatar: member.user.displayAvatarURL({ size: 64 }), text: truncate(text, 2000), up: [], down: [], status: "open" };
  const msg = await c.send(suggestionMsg(guild, s));
  cfg.suggestions.items[msg.id] = s;
  store.save(guild.id);
  await msg.startThread({ name: `Suggestion n°${s.n}` }).catch(() => {});
  return msg;
}
onComponent("sug", async (i, [act, id]) => {
  const items = store.guild(i.guild.id).suggestions.items, s = items[id || i.message.id] || fail("Suggestion introuvable.");
  if (s.status !== "open") fail("Cette suggestion est déjà traitée.");
  if (act === "up" || act === "down") {
    const mine = s[act], other = s[act === "up" ? "down" : "up"], at = mine.indexOf(i.user.id);
    if (at >= 0) mine.splice(at, 1); else { mine.push(i.user.id); const o = other.indexOf(i.user.id); if (o >= 0) other.splice(o, 1); }
    store.save(i.guild.id);
    return i.update(suggestionMsg(i.guild, s));
  }
  if (levelOf(i.member) < 2) fail("Seul le staff (Perm 2) peut décider.");
  if (!i.isModalSubmit()) return i.showModal(ui.modal(`sug:${act}:${i.message.id}`, act === "yes" ? "Accepter la suggestion" : "Refuser la suggestion", [{ id: "reason", label: "Réponse (facultatif)", long: true, max: 500 }]));
  Object.assign(s, { status: act, by: i.user.id, reason: i.fields.getTextInputValue("reason") });
  store.save(i.guild.id);
  return i.update(suggestionMsg(i.guild, s));
});

// ---------------------------------------------------------------- Menus de rôles
function rolemenuMsg(guild, m) {
  const roles = m.roles.map(id => guild.roles.cache.get(id)).filter(Boolean);
  const embeds = [ui.card(guild, { title: `🎭 ${m.title}`, desc: [m.desc || "Choisis tes rôles ci-dessous. Clique à nouveau pour en retirer un.", "", roles.map(r => `> ${r}`).join("\n")], time: false })];
  if (m.style === "menu") return { embeds, components: [ui.row(ui.select("rm:menu", m.unique ? "Choisis un rôle" : "Choisis tes rôles", roles.map(r => ({ label: r.name, value: r.id })), { min: 0, max: m.unique ? 1 : roles.length }))] };
  const b = roles.map(r => ui.button(`rm:${r.id}`, r.name, "grey"));
  return { embeds, components: Array.from({ length: Math.ceil(b.length / 5) }, (_, n) => ui.row(b.slice(n * 5, n * 5 + 5))) };
}
onComponent("rm", async (i, [id]) => {
  const m = store.guild(i.guild.id).rolemenus[i.message.id] || fail("Ce menu n'est plus actif.");
  const has = r => i.member.roles.cache.has(r), wanted = id === "menu" ? i.values : null;
  // Vérifié au clic : un rôle anodin à la création a pu devenir dangereux depuis.
  const usable = m.roles.filter(r => { const x = i.guild.roles.cache.get(r); return x && !roleBlock(null, x) && !isDangerous(x.permissions); });
  let add, del;
  if (wanted) { add = wanted.filter(r => usable.includes(r) && !has(r)); del = usable.filter(r => has(r) && !wanted.includes(r)); }
  else {
    if (!usable.includes(id)) fail("Ce rôle n'est plus disponible.");
    add = has(id) ? [] : [id]; del = has(id) ? [id] : m.unique ? usable.filter(has) : [];
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (del.length) await i.member.roles.remove(del, "Menu de rôles");
  if (add.length) await i.member.roles.add(add, "Menu de rôles");
  return i.editReply({ embeds: [ui.card(i.guild, { color: ui.C.ok, time: false, desc: [add.length && `➕  ${add.map(r => `<@&${r}>`).join(" ")}`, del.length && `➖  ${del.map(r => `<@&${r}>`).join(" ")}`, !add.length && !del.length && "Aucun changement."].filter(Boolean) })] });
});

// ---------------------------------------------------------------- Niveaux
const need = lvl => 5 * lvl * lvl + 50 * lvl + 100;
function progress(xp) {
  let level = 0, rest = xp;
  while (rest >= need(level)) rest -= need(level++);
  return { level, rest, next: need(level) };
}
const xpOf = (cfg, id) => (cfg.xp[id] ||= { xp: 0, msgs: 0, voice: 0 });
async function addXp(member, amount, channel) {
  const { guild } = member, cfg = store.guild(guild.id), u = xpOf(cfg, member.id), old = progress(u.xp).level;
  u.xp = Math.max(0, u.xp + Math.round(amount));
  store.save(guild.id);
  const { level } = progress(u.xp);
  if (level <= old) return;
  const won = Object.entries(cfg.levels.rewards).filter(([l, r]) => Number(l) <= level && !member.roles.cache.has(r)).map(([, r]) => guild.roles.cache.get(r)).filter(r => r && !roleBlock(null, r));
  if (won.length) await member.roles.add(won, `Niveau ${level}`).catch(() => {});
  const c = guild.channels.cache.get(cfg.levels.channel) || channel;
  if (!c || !cfg.levels.message) return;
  const png = cfg.levels.card ? await cards.levelup(member, level) : null;
  await c.send({ content: `${member}`, files: png ? [{ attachment: png, name: "niveau-sup.png" }] : [], embeds: [ui.card(guild, { image: png ? "attachment://niveau-sup.png" : undefined, desc: render(cfg.levels.message, member, { level }) + (won.length ? `\n🎁 Récompense : ${won.join(" ")}` : ""), thumb: png ? undefined : member.user.displayAvatarURL({ size: 128 }) })], allowedMentions: { users: [member.id] } }).catch(() => {});
}
const lastXp = new Map();
async function xpMessage(message) {
  const cfg = store.guild(message.guild.id);
  if (cfg.levels.ignored.includes(message.channelId)) return;
  xpOf(cfg, message.author.id).msgs++;
  store.save(message.guild.id);
  if (!cfg.levels.on) return; // les messages comptent quand même pour les badges et les statistiques
  const key = message.guild.id + message.author.id;
  if (Date.now() - (lastXp.get(key) || 0) < 60e3) return;
  lastXp.set(key, Date.now());
  await addXp(message.member, randInt(15, 25) * cfg.levels.mult, message.channel);
}
async function xpVoice(client) {
  for (const guild of client.guilds.cache.values()) {
    const cfg = store.guild(guild.id);
    for (const c of guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice && c.id !== guild.afkChannelId && !cfg.levels.ignored.includes(c.id)).values()) {
      // Seul ou en sourdine complète : pas d'XP, pour éviter le farm.
      const active = c.members.filter(m => !m.user.bot && !m.voice.deaf);
      if (active.size < 2) continue;
      for (const m of active.values()) {
        xpOf(cfg, m.id).voice++; store.save(guild.id);
        if (cfg.levels.on) await addXp(m, 8 * cfg.levels.mult);
        if (cfg.levels.channel) await badges.visit(m); // sans salon d'annonce, le badge attend le prochain message
      }
    }
  }
}

// ---------------------------------------------------------------- Vocaux temporaires
function voicePanel(guild, owner) {
  return {
    embeds: [ui.card(guild, { title: "🔊 Ton salon vocal", desc: [`${owner}, ce salon est à toi. Il disparaît quand il est vide.`, "", ui.quote(["🔒 Verrouiller · 👻 Cacher", "✏️ Renommer · 👥 Limiter les places", "👢 Expulser quelqu'un · 👑 Récupérer le salon"])], time: false })],
    components: [ui.row(ui.button("tv:lock", "Verrouiller", "grey", "🔒"), ui.button("tv:hide", "Cacher", "grey", "👻"), ui.button("tv:name", "Renommer", "grey", "✏️")), ui.row(ui.button("tv:limit", "Places", "grey", "👥"), ui.button("tv:kick", "Expulser", "red", "👢"), ui.button("tv:claim", "Récupérer", "blue", "👑"))],
  };
}
async function onVoice(a, b) {
  const { guild } = b, cfg = store.guild(guild.id), tv = cfg.tempvoc;
  if (a.channelId === b.channelId) return;
  if (b.channelId && b.channelId === tv.hub && b.member) {
    const c = await guild.channels.create({
      name: truncate(render(tv.name, b.member), 90), type: ChannelType.GuildVoice, parent: tv.category || b.channel.parentId, reason: "Vocal temporaire",
      permissionOverwrites: [...b.channel.permissionOverwrites.cache.filter(o => o.id !== b.member.id).values()].map(o => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })).concat({ id: b.member.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.Speak] }),
    });
    tv.active[c.id] = b.member.id;
    store.save(guild.id);
    const moved = await b.setChannel(c).then(() => true, () => false);
    if (!moved) { delete tv.active[c.id]; await c.delete().catch(() => {}); return; }
    await c.send(voicePanel(guild, b.member)).catch(() => {});
  }
  if (a.channelId && tv.active[a.channelId]) {
    const c = guild.channels.cache.get(a.channelId);
    if (!c) { delete tv.active[a.channelId]; store.save(guild.id); }
    else if (!c.members.size) { await c.delete("Vocal temporaire vide").catch(() => {}); delete tv.active[a.channelId]; store.save(guild.id); }
  }
}
onComponent("tv", async (i, [act]) => {
  const active = store.guild(i.guild.id).tempvoc.active, c = i.channel, owner = active[c.id] || fail("Ce salon n'est pas un vocal temporaire.");
  const say = t => i.reply({ embeds: [ui.ok(i.guild, t)], flags: MessageFlags.Ephemeral });
  if (act === "claim") {
    if (c.members.has(owner)) fail("Le propriétaire est encore dans le salon.");
    if (!c.members.has(i.user.id)) fail("Rejoins d'abord le salon.");
    active[c.id] = i.user.id; store.save(i.guild.id);
    return say("Ce salon est maintenant à toi.");
  }
  if (owner !== i.user.id && levelOf(i.member) < 2) fail("Seul le propriétaire du salon peut faire ça.");
  if (act === "lock" || act === "hide") {
    const perm = act === "lock" ? "Connect" : "ViewChannel", off = c.permissionOverwrites.cache.get(i.guild.id)?.deny.has(P[perm]);
    await c.permissionOverwrites.edit(i.guild.id, { [perm]: off ? null : false });
    return say(act === "lock" ? (off ? "Salon ouvert à tous." : "Salon verrouillé.") : (off ? "Salon visible." : "Salon caché."));
  }
  if (act === "name" || act === "limit") {
    if (!i.isModalSubmit()) return i.showModal(ui.modal(`tv:${act}`, act === "name" ? "Renommer le salon" : "Nombre de places", [{ id: "v", label: act === "name" ? "Nouveau nom" : "Places (0 = illimité, 99 max)", required: true, max: act === "name" ? 90 : 2 }]));
    const v = i.fields.getTextInputValue("v").trim();
    if (act === "limit" && !/^\d{1,2}$/.test(v)) fail("Donne un nombre entre 0 et 99.");
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await (act === "name" ? c.setName(v) : c.setUserLimit(Number(v)));
    return i.editReply({ embeds: [ui.ok(i.guild, act === "name" ? `Salon renommé en **${v}**.` : v === "0" ? "Places illimitées." : `Limite : **${v}** places.`)] });
  }
  if (act === "kick") {
    const list = c.members.filter(m => m.id !== i.user.id);
    if (!list.size) fail("Il n'y a personne d'autre dans le salon.");
    return i.reply({ components: [ui.row(ui.select("tv:out", "Qui expulser ?", list.map(m => ({ label: m.displayName, value: m.id }))))], flags: MessageFlags.Ephemeral });
  }
  if (act === "out") {
    const m = c.members.get(i.values[0]) || fail("Ce membre est déjà parti.");
    if (levelOf(m) > levelOf(i.member)) fail("Tu ne peux pas expulser un membre du staff.");
    await c.permissionOverwrites.edit(m.id, { Connect: false });
    await m.voice.disconnect();
    return i.update({ embeds: [ui.ok(i.guild, `${m} a été expulsé du salon.`)], components: [] });
  }
});

// ---------------------------------------------------------------- Starboard
async function onStar(reaction) {
  if (reaction.partial && !await reaction.fetch().catch(() => null)) return;
  if (reaction.emoji.name !== "⭐") return;
  const m = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  if (!m?.guild) return;
  const cfg = store.guild(m.guild.id), sb = cfg.starboard, c = m.guild.channels.cache.get(sb.channel);
  if (!c || m.channelId === c.id || m.channel.nsfw && !c.nsfw) return;
  const n = reaction.count || 0, known = sb.posts[m.id];
  if (!known && n < sb.n) return;
  const image = m.attachments.find(a => a.contentType?.startsWith("image/"))?.url;
  const payload = { content: `⭐ **${n}** · ${m.channel}`, embeds: [ui.card(m.guild, { color: 0xffac33, author: { name: m.author.username, iconURL: m.author.displayAvatarURL({ size: 64 }) }, desc: m.content || null, image }).setTimestamp(m.createdTimestamp)], components: [ui.row(ui.link(m.url, "Voir le message"))] };
  if (known) { await c.messages.edit(known, payload).catch(() => {}); return; }
  sb.posts[m.id] = "…"; // réservé tout de suite pour éviter un doublon
  const sent = await c.send(payload).catch(() => null);
  if (sent) sb.posts[m.id] = sent.id; else delete sb.posts[m.id];
  store.save(m.guild.id);
}

// ---------------------------------------------------------------- Messages : AFK, sticky, réactions, salons photos
const sticking = new Set();
async function onMessage(message) {
  const { guild, author, channel } = message, cfg = store.guild(guild.id);
  if (cfg.piconly.includes(channel.id) && !message.attachments.size && levelOf(message.member) < 1) {
    message.automodded = true;
    await message.delete().catch(() => {});
    const m = await channel.send({ content: `${author}`, embeds: [ui.warn(guild, "Ce salon est réservé aux images. Utilise les fils pour discuter.")], allowedMentions: { users: [author.id] } }).catch(() => null);
    if (m) setTimeout(() => m.delete().catch(() => {}), 5000).unref();
    return true;
  }
  if (cfg.autothread.includes(channel.id)) message.startThread({ name: truncate(message.content || `Fil de ${author.username}`, 90) }).catch(() => {});
  for (const e of cfg.autoreact[channel.id] || []) await message.react(e).catch(() => {});
  if (cfg.afk[author.id]) {
    const away = Date.now() - cfg.afk[author.id].at;
    if (away > 5000) {
      delete cfg.afk[author.id]; store.save(guild.id);
      const m = await message.reply({ embeds: [ui.card(guild, { desc: `👋  Content de te revoir ! Tu étais absent depuis ${fmtDuration(away)}.`, time: false })], allowedMentions: { parse: [] } }).catch(() => null);
      if (m) setTimeout(() => m.delete().catch(() => {}), 6000).unref();
    }
  }
  const away = [...message.mentions.users.values()].filter(u => u.id !== author.id && cfg.afk[u.id]);
  if (away.length) await message.reply({ embeds: [ui.card(guild, { time: false, desc: away.slice(0, 5).map(u => `💤  **${u.username}** est absent ${ts(cfg.afk[u.id].at)} : ${cfg.afk[u.id].reason}`) })], allowedMentions: { parse: [] } }).catch(() => {});
  const st = cfg.sticky[channel.id];
  if (st && !sticking.has(channel.id)) {
    sticking.add(channel.id);
    setTimeout(async () => {
      sticking.delete(channel.id);
      if (cfg.sticky[channel.id] !== st) return;
      if (st.last) await channel.messages.delete(st.last).catch(() => {});
      const m = await channel.send({ embeds: [ui.card(guild, { title: "📌 À lire", desc: st.text, time: false })] }).catch(() => null);
      st.last = m?.id || null; store.save(guild.id);
    }, 4000).unref();
  }
  await xpMessage(message);
  await badges.visit(message.member, channel);
  return false;
}

// ---------------------------------------------------------------- Compteurs et anniversaires
const COUNTERS = {
  membres: g => g.memberCount, humains: g => g.members.cache.filter(m => !m.user.bot).size, bots: g => g.members.cache.filter(m => m.user.bot).size,
  boosts: g => g.premiumSubscriptionCount || 0, salons: g => g.channels.cache.size, vocal: g => g.voiceStates.cache.filter(v => v.channelId).size,
};
async function counters(client) {
  for (const guild of client.guilds.cache.values()) for (const [id, c] of Object.entries(store.guild(guild.id).counters)) {
    const ch = guild.channels.cache.get(id), name = c.name.replace("{n}", num(COUNTERS[c.type](guild)));
    if (ch && ch.name !== name) await ch.setName(name).catch(() => {});
  }
}
const parisDay = () => new Intl.DateTimeFormat("fr-FR", { timeZone: process.env.TZ_BOT || "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", hourCycle: "h23", year: "numeric" }).formatToParts(new Date()).reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
async function birthdays(client) {
  const d = parisDay(), today = `${d.day}/${d.month}`, stamp = `${today}/${d.year}`;
  if (Number(d.hour) < 9) return;
  for (const guild of client.guilds.cache.values()) {
    const cfg = store.guild(guild.id);
    if (cfg.lastBirthday === stamp) continue;
    cfg.lastBirthday = stamp; store.save(guild.id);
    const role = guild.roles.cache.get(cfg.birthdayRole);
    if (role) for (const m of guild.members.cache.filter(m => m.roles.cache.has(role.id) && cfg.birthdays[m.id] !== today).values()) await m.roles.remove(role).catch(() => {});
    const list = Object.entries(cfg.birthdays).filter(([id, v]) => v === today && guild.members.cache.has(id)).map(([id]) => id);
    if (!list.length) continue;
    if (role) for (const id of list) await guild.members.cache.get(id).roles.add(role).catch(() => {});
    const c = guild.channels.cache.get(cfg.birthdayChannel);
    // Une carte par personne, puis un message groupé s'il y en a beaucoup le même jour.
    for (const id of list.splice(0, 5)) {
      const m = guild.members.cache.get(id), png = c && await cards.birthday(m);
      await c?.send({ content: `${m}`, embeds: [ui.card(guild, { color: 0xff73fa, title: "🎂 Joyeux anniversaire !", desc: `Toute l'équipe souhaite un très bon anniversaire à ${m} 🎉`, image: png ? "attachment://anniversaire.png" : undefined, thumb: png ? undefined : m.user.displayAvatarURL({ size: 256 }) })], files: png ? [{ attachment: png, name: "anniversaire.png" }] : [], allowedMentions: { users: [id] } }).catch(() => {});
    }
    if (list.length) await c?.send({ content: list.map(id => `<@${id}>`).join(" "), embeds: [ui.card(guild, { color: 0xff73fa, title: "🎂 Joyeux anniversaire !", desc: `Toute l'équipe souhaite un très bon anniversaire à ${list.map(id => `<@${id}>`).join(", ")} 🎉` })], allowedMentions: { users: list.slice(0, 100) } }).catch(() => {});
  }
}

function init(client) {
  client.on(Events.VoiceStateUpdate, (a, b) => onVoice(a, b).catch(e => console.error("[vocal]", e)));
  for (const e of [Events.MessageReactionAdd, Events.MessageReactionRemove]) client.on(e, r => onStar(r).catch(x => console.error("[starboard]", x)));
}
function start(client) {
  // Vocaux temporaires restés vides pendant un arrêt du bot.
  for (const guild of client.guilds.cache.values()) for (const id of Object.keys(store.guild(guild.id).tempvoc.active)) {
    const c = guild.channels.cache.get(id);
    if (!c || !c.members.size) { c?.delete().catch(() => {}); delete store.guild(guild.id).tempvoc.active[id]; store.save(guild.id); }
  }
  const every = (ms, fn) => setInterval(() => Promise.resolve(fn(client)).catch(e => console.error("[tâche]", e)), ms).unref();
  every(10e3, tick); every(60e3, xpVoice); every(600e3, counters); every(300e3, birthdays);
  tick(client); counters(client).catch(() => {});
}

module.exports = { RUN, init, start, tick, xpVoice, onMessage, schedule, unschedule, startGiveaway, endGiveaway, giveawayMsg, draw, suggest, suggestionMsg, rolemenuMsg, progress, xpOf, addXp, COUNTERS, counters, birthdays, voicePanel };
