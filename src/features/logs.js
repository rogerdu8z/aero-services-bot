// Journaux : chaque type d'événement a son salon.
const { Events, AuditLogEvent } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { truncate, ts, fmtDuration } = require("../core/util");

const TYPES = {
  mod: { emoji: "🔨", name: "Modération", channel: "logs-modération" },
  message: { emoji: "💬", name: "Messages", channel: "logs-messages" },
  voice: { emoji: "🔊", name: "Vocal", channel: "logs-vocal" },
  member: { emoji: "👥", name: "Membres et rôles", channel: "logs-membres" },
  server: { emoji: "🏠", name: "Serveur", channel: "logs-serveur" },
  raid: { emoji: "🛡️", name: "Antiraid", channel: "logs-raid" },
  ticket: { emoji: "🎫", name: "Tickets", channel: "logs-tickets" },
};

async function log(guild, type, payload) {
  const id = store.guild(guild.id).logs[type];
  const channel = id && guild.channels.cache.get(id);
  if (!channel?.isTextBased()) return null;
  const p = typeof payload.toJSON === "function" ? { embeds: [payload] } : payload;
  return channel.send({ allowedMentions: { parse: [] }, ...p }).catch(e => (console.warn(`[logs] ${type}:`, e.message), null));
}

const who = u => ({ name: u.tag || u.username, iconURL: u.displayAvatarURL?.({ size: 64 }) });

// Qui est l'auteur d'une action ? (lecture du journal d'audit, best-effort)
async function executor(guild, type, targetId) {
  const logs = await guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
  const e = logs?.entries.find(x => x.targetId === targetId && Date.now() - x.createdTimestamp < 10e3);
  return e?.executorId || null;
}

const snipes = new Map(); // channelId -> derniers messages supprimés

function init(client) {
  client.on(Events.MessageDelete, m => {
    if (m.silent) return; // commande effacée par le bot lui-même
    if (!m.guild || m.partial || !m.author || m.author.bot) return;
    const cfg = store.guild(m.guild.id);
    const image = m.attachments.find(a => a.contentType?.startsWith("image/"))?.proxyURL || null;
    // Un message retiré par l'automodération ne doit pas être ressorti par +snipe.
    if (!m.automodded) snipes.set(m.channelId, [{ author: m.author, content: m.content, image, at: Date.now() }, ...(snipes.get(m.channelId) || [])].slice(0, 5));
    if (Object.values(cfg.logs).includes(m.channelId)) return;
    log(m.guild, "message", ui.card(m.guild, {
      color: ui.C.error, author: who(m.author), title: "🗑️ Message supprimé",
      desc: truncate(m.content, 3500) || "*(sans texte)*",
      fields: [["Auteur", `${m.author}`], ["Salon", `${m.channel}`], ["Envoyé", ts(m.createdTimestamp)], m.attachments.size && ["Pièces jointes", m.attachments.map(a => a.name).join("\n"), false]], image,
    }));
  });
  client.on(Events.MessageBulkDelete, (list, channel) => log(channel.guild, "message", ui.card(channel.guild, { color: ui.C.error, title: "🧹 Suppression groupée", desc: `**${list.size}** messages supprimés dans ${channel}.` })));
  client.on(Events.MessageUpdate, (a, b) => {
    if (!b.guild || a.partial || b.author?.bot || a.content === b.content) return;
    log(b.guild, "message", ui.card(b.guild, {
      color: ui.C.warn, author: who(b.author), title: "✏️ Message modifié", url: b.url,
      fields: [["Avant", a.content || "*(vide)*", false], ["Après", b.content || "*(vide)*", false], ["Auteur", `${b.author}`], ["Salon", `${b.channel}`]],
    }));
  });
  client.on(Events.VoiceStateUpdate, (a, b) => {
    const m = b.member || a.member;
    if (!m || a.channelId === b.channelId) return;
    const [title, desc, color] = !a.channelId ? ["🔊 Connexion vocale", `${m} a rejoint ${b.channel}.`, ui.C.ok]
      : !b.channelId ? ["🔇 Déconnexion vocale", `${m} a quitté ${a.channel ?? "un salon supprimé"}.`, ui.C.error]
        : ["🔀 Changement de vocal", `${m} : ${a.channel ?? "?"} → ${b.channel}`, ui.C.info];
    log(b.guild, "voice", ui.card(b.guild, { color, author: who(m.user), title, desc }));
  });
  client.on(Events.GuildMemberUpdate, async (a, b) => {
    if (a.partial) return;
    if (a.nickname !== b.nickname) log(b.guild, "member", ui.card(b.guild, { color: ui.C.info, author: who(b.user), title: "🏷️ Pseudo modifié", desc: `${b}`, fields: [["Avant", a.nickname || a.user.username], ["Après", b.nickname || b.user.username]] }));
    const plus = b.roles.cache.filter(r => !a.roles.cache.has(r.id)), minus = a.roles.cache.filter(r => !b.roles.cache.has(r.id));
    if ((plus.size || minus.size) && store.guild(b.guild.id).logs.member) {
      const by = await executor(b.guild, AuditLogEvent.MemberRoleUpdate, b.id);
      log(b.guild, "member", ui.card(b.guild, { color: ui.C.info, author: who(b.user), title: "🎭 Rôles modifiés", desc: `${b}`, fields: [plus.size && ["Ajoutés", plus.map(r => `${r}`).join(" ")], minus.size && ["Retirés", minus.map(r => `${r}`).join(" ")], by && ["Par", `<@${by}>`]] }));
    }
  });
  const server = (guild, title, desc, color) => log(guild, "server", ui.card(guild, { title, desc, color }));
  client.on(Events.ChannelCreate, c => c.guild && server(c.guild, "➕ Salon créé", `${c} \`${c.name}\``, ui.C.ok));
  client.on(Events.ChannelDelete, c => c.guild && server(c.guild, "➖ Salon supprimé", `\`${c.name}\``, ui.C.error));
  client.on(Events.GuildRoleCreate, r => server(r.guild, "➕ Rôle créé", `${r} \`${r.name}\``, ui.C.ok));
  client.on(Events.GuildRoleDelete, r => server(r.guild, "➖ Rôle supprimé", `\`${r.name}\``, ui.C.error));
  client.on(Events.ChannelUpdate, (a, b) => { if (b.guild && a.name !== b.name && !store.guild(b.guild.id).counters[b.id]) server(b.guild, "✏️ Salon renommé", `\`${a.name}\` → ${b}`, ui.C.info); });
}

const TITLES = {
  warn: ["⚠️", "Avertissement", ui.C.warn], mute: ["🔇", "Exclusion temporaire", ui.C.mod], unmute: ["🔊", "Fin d'exclusion", ui.C.ok],
  kick: ["👢", "Expulsion", ui.C.mod], ban: ["🔨", "Bannissement", ui.C.error], tempban: ["⏳", "Bannissement temporaire", ui.C.error],
  unban: ["🕊️", "Débannissement", ui.C.ok], derank: ["📉", "Retrait des rôles", ui.C.mod], blacklist: ["⛔", "Liste noire", ui.C.error],
};

// Enregistre une sanction, prévient le membre et écrit dans les logs. Renvoie la fiche.
function record(guild, { type, user, mod, reason, dur }) {
  const cfg = store.guild(guild.id);
  const s = { id: ++cfg.cases, type, mod: mod.id, reason: reason || "Aucune raison donnée", at: Date.now(), ...(dur ? { dur } : {}) };
  const list = (cfg.sanctions[user.id] ||= []);
  list.push(s);
  if (list.length > 200) list.shift();
  store.save(guild.id);
  const [emoji, name, color] = TITLES[type] || ["📌", type, ui.C.grey];
  log(guild, "mod", ui.card(guild, {
    color, title: `${emoji} ${name}`, thumb: user.displayAvatarURL?.({ size: 128 }), footer: `Dossier n°${s.id}`,
    fields: [["Membre", `<@${user.id}>\n\`${user.id}\``], ["Par", `<@${mod.id}>`], dur && ["Durée", fmtDuration(dur)], ["Raison", s.reason, false]],
  }));
  return s;
}

// Message privé au membre. À appeler AVANT un kick ou un ban, sinon il n'arrive pas.
async function notify(guild, user, type, reason, dur) {
  const cfg = store.guild(guild.id);
  if (cfg.noDm || user.bot) return;
  const [emoji, name, color] = TITLES[type], { appeals } = cfg;
  const open = appeals.on && guild.channels.cache.has(appeals.channel || cfg.logs.mod);
  await user.send({ components: open ? [ui.row(ui.button(`appeal:new:${guild.id}:${type}:${Date.now()}`, "Contester", "grey", "⚖️"))] : [], embeds: [ui.card(guild, { color, title: `${emoji} ${name}`, desc: `Une sanction t'a été appliquée sur **${guild.name}**.`, fields: [["Raison", reason || "Aucune raison donnée", false], dur && ["Durée", fmtDuration(dur)]] })] }).catch(() => {});
}

module.exports = { init, log, record, notify, TYPES, TITLES, snipes, who };
