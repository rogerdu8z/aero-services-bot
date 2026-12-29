// Contestation : bouton dans le message privé de sanction, puis décision du staff.
const { MessageFlags } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail } = require("../core/handler");
const { levelOf, cmdLevel, LEVELS } = require("../core/perms");
const { log, TITLES } = require("./logs");
const { unschedule } = require("./community");
const { ts, fmtDuration, truncate } = require("../core/util");

const LIMIT = 30 * 864e5;
const STATUS = { open: ["⏳ En attente", null], yes: ["✅ Sanction levée", ui.C.ok], no: ["❌ Sanction maintenue", ui.C.error] };
const target = guild => { const c = store.guild(guild.id); return c.appeals.on ? guild.channels.cache.get(c.appeals.channel || c.logs.mod) : null; };

function appealMsg(guild, x) {
  const [label, color] = STATUS[x.status], [emoji, name] = TITLES[x.type];
  return {
    embeds: [ui.card(guild, {
      color: color ?? undefined, title: `⚖️ Contestation de ${x.name}`, thumb: x.avatar, desc: x.text,
      fields: [["Membre", `<@${x.user}>`], ["Sanction", `${emoji} ${name} · n°${x.sanction}\n${ts(x.since)}`], ["Par", `<@${x.mod}>`], x.dur && ["Durée", fmtDuration(x.dur)], ["Raison", x.why, false], ["Statut", label], x.by && ["Décision de", `<@${x.by}>`], x.reason && ["Réponse", x.reason, false]],
    })],
    components: x.status === "open" ? [ui.row(ui.button("appeal:yes", "Lever la sanction", "green", "🕊️"), ui.button("appeal:no", "Maintenir", "red", "⚖️"))] : [],
  };
}

const FAMILY = { mute: ["mute"], ban: ["ban", "tempban", "blacklist"], tempban: ["ban", "tempban", "blacklist"] };
const UNDO = { mute: "unmute", ban: "unban", tempban: "unban", derank: "derank" }; // commande équivalente, pour vérifier le niveau

async function lift(guild, x, by) {
  const why = `Contestation acceptée par ${by.user.username}`, cfg = store.guild(guild.id), list = cfg.sanctions[x.user] || [];
  // Une sanction plus récente du même genre est en cours : on n'y touche pas.
  const newer = list.some(s => s.id > x.sanction && FAMILY[x.type]?.includes(s.type)) && (x.type !== "mute" || list.some(s => s.id > x.sanction && s.type === "mute" && s.at + (s.dur || 0) > Date.now()));
  cfg.sanctions[x.user] = list.filter(s => s.id !== x.sanction);
  if (newer) return "Une sanction plus récente reste active : elle n'a pas été levée.";
  if (x.type === "derank") return "Ses rôles ne sont pas rendus automatiquement : redonne-les avec `+addrole`.";
  if (x.type === "mute") { const m = await guild.members.fetch(x.user).catch(() => null); if (m?.isCommunicationDisabled()) await m.timeout(null, why); }
  if (["ban", "tempban"].includes(x.type)) {
    await guild.bans.remove(x.user, why).catch(e => { if (e.code !== 10026) throw e; }); // 10026 : déjà débanni
    unschedule(guild.id, t => t.type === "unban" && t.user === x.user);
  }
  return null;
}

const sending = new Set();
onComponent("appeal", async (i, [act, a, type, at]) => {
  if (act === "new") {
    const guild = i.client.guilds.cache.get(a) || fail("Je ne suis plus sur ce serveur."), channel = target(guild) || fail("Les contestations sont fermées sur ce serveur.");
    const { sanctions, appeals } = store.guild(a), sentAt = Number(at);
    // La sanction qui correspond à ce message : même type, enregistrée au même moment.
    const s = (sanctions[i.user.id] || []).filter(x => x.type === type && Math.abs(x.at - sentAt) < 60e3).sort((x, y) => Math.abs(x.at - sentAt) - Math.abs(y.at - sentAt))[0] || fail("Cette sanction n'existe plus.");
    if (Date.now() - s.at > LIMIT) fail("Le délai de 30 jours est dépassé.");
    if (Object.values(appeals.items).some(x => x.user === i.user.id && x.sanction === s.id)) fail("Tu as déjà contesté cette sanction.");
    if (!i.isModalSubmit()) return i.showModal(ui.modal(i.customId, "Contester la sanction", [{ id: "text", label: "Explique-toi", long: true, required: true, max: 1500, placeholder: "Une seule contestation par sanction : sois précis et poli." }]));
    const key = `${a}:${s.id}`;
    if (sending.has(key)) fail("Ta contestation est déjà en cours d'envoi.");
    sending.add(key);
    try {
      await i.deferUpdate();
      const x = { user: i.user.id, name: i.user.globalName || i.user.username, avatar: i.user.displayAvatarURL({ size: 256 }), sanction: s.id, type, mod: s.mod, why: truncate(s.reason, 1000), since: s.at, dur: s.dur, text: truncate(i.fields.getTextInputValue("text"), 1500), status: "open", at: Date.now() };
      const msg = await channel.send(appealMsg(guild, x));
      appeals.items[msg.id] = x;
      for (const old of Object.keys(appeals.items).filter(k => appeals.items[k].status !== "open").slice(0, -200)) delete appeals.items[old];
      store.save(a);
      return i.editReply({ components: [ui.row(ui.button("_sent", "Contestation envoyée", "grey", "📨", true))] });
    } finally { sending.delete(key); }
  }
  const { guild, member } = i, x = store.guild(guild.id).appeals.items[a || i.message.id] || fail("Contestation introuvable.");
  if (levelOf(member) < 2) fail("Seul le staff (Perm 2) peut décider.");
  if (x.user === member.id) fail("Tu ne peux pas juger ta propre sanction.");
  if (x.status !== "open") fail("Cette contestation est déjà traitée.");
  const cfg = store.guild(guild.id), undo = act === "yes" && UNDO[x.type] && require("../core/registry").resolve(UNDO[x.type]), need = undo ? cmdLevel(cfg, undo) : 2;
  if (levelOf(member) < need) fail(`Lever cette sanction demande **${LEVELS[need].name}**.`);
  if (act === "yes" && /ban/.test(x.type) && cfg.security.blacklist[x.user]) fail(`Cette personne est en liste noire. Un owner doit d'abord faire \`${cfg.prefix}unbl\`.`);
  if (!i.isModalSubmit()) return i.showModal(ui.modal(`appeal:${act}:${i.message.id}`, act === "yes" ? "Lever la sanction" : "Maintenir la sanction", [{ id: "reason", label: "Réponse au membre (facultatif)", long: true, max: 500 }]));
  Object.assign(x, { status: act, by: member.id, reason: i.fields.getTextInputValue("reason").trim() });
  let note = null;
  const before = cfg.sanctions[x.user];
  try { await i.deferUpdate(); if (act === "yes") note = await lift(guild, x, member); }
  catch (e) { Object.assign(x, { status: "open", by: null, reason: null }); if (before) cfg.sanctions[x.user] = before; throw e; }
  store.save(guild.id);
  await i.editReply(appealMsg(guild, x));
  if (note) await i.followUp({ embeds: [ui.warn(guild, note.replace("`+", "`" + cfg.prefix))], flags: MessageFlags.Ephemeral });
  const user = await i.client.users.fetch(x.user).catch(() => null);
  const told = await user?.send({ embeds: [ui.card(guild, { color: STATUS[act][1], title: act === "yes" ? "🕊️ Contestation acceptée" : "⚖️ Contestation refusée", desc: act === "yes" ? `Ta sanction sur **${guild.name}** est levée.${["kick", "ban", "tempban"].includes(x.type) ? "\nTu peux revenir avec une invitation." : ""}` : `Ta sanction sur **${guild.name}** est maintenue.`, fields: [x.reason && ["Réponse de l'équipe", x.reason, false]] })] }).then(() => true, () => false);
  if (!told) await i.followUp({ embeds: [ui.warn(guild, `Je n'ai pas pu prévenir <@${x.user}> : ses messages privés sont fermés, ou nous n'avons plus de serveur en commun.`)], flags: MessageFlags.Ephemeral });
  await log(guild, "mod", ui.card(guild, { color: STATUS[act][1], title: "⚖️ Contestation traitée", desc: `<@${x.user}> : ${STATUS[act][0]} par ${member} (n°${x.sanction})` }));
});

module.exports = { appealMsg, target };
