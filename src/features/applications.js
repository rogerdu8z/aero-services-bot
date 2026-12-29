// Candidatures staff : panneau public, formulaire, puis décision du staff en un clic.
const { MessageFlags } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail } = require("../core/handler");
const { levelOf, roleBlock } = require("../core/perms");
const { log } = require("./logs");
const { ts, truncate } = require("../core/util");

const WAIT = 7 * 864e5; // délai avant de repostuler après un refus

function applyPanel(guild) {
  const a = store.guild(guild.id).apply;
  return {
    embeds: [ui.card(guild, {
      title: `📝 ${a.title}`, desc: a.desc, thumb: guild.iconURL({ size: 256 }), time: false,
      fields: [["📋 Comment ça marche", ui.quote(["**1.** Clique sur **Postuler**", `**2.** Réponds aux ${a.questions.length} question(s)`, "**3.** L'équipe te répond en message privé"]), false]],
    })],
    components: [ui.row(ui.button("apply:start", a.open ? "Postuler" : "Recrutement fermé", a.open ? "green" : "grey", a.open ? "📨" : "🔒", !a.open))],
  };
}

async function publishApply(guild, channel) {
  const a = store.guild(guild.id).apply;
  const old = a.message && await guild.channels.cache.get(a.channel)?.messages.fetch(a.message).catch(() => null);
  if (old && (!channel || a.channel === channel.id)) return old.edit(applyPanel(guild));
  if (!channel) return null;
  const msg = await channel.send(applyPanel(guild));
  if (old) await old.delete().catch(() => {});
  a.channel = channel.id; a.message = msg.id;
  store.save(guild.id);
  return msg;
}

const STATUS = { open: ["⏳ En attente", null], yes: ["✅ Acceptée", ui.C.ok], no: ["❌ Refusée", ui.C.error] };
function reviewMsg(guild, x) {
  const [label, color] = STATUS[x.status], role = store.guild(guild.id).apply.role;
  return {
    embeds: [ui.card(guild, {
      color: color ?? undefined, title: `📨 Candidature de ${x.name}`, thumb: x.avatar,
      desc: `<@${x.user}> · compte créé ${ts(x.created)}${x.joined ? ` · arrivé ${ts(x.joined)}` : ""}`,
      fields: [...x.answers.map(([q, r]) => [q, r, false]), ["Statut", label], role && ["Rôle prévu", `<@&${role}>`], x.by && ["Décision de", `<@${x.by}>`], x.reason && ["Message", x.reason, false]],
    })],
    components: x.status === "open" ? [ui.row(ui.button("apply:yes", "Accepter", "green", "✅"), ui.button("apply:no", "Refuser", "red", "✖️"))] : [],
  };
}

function check(guild, member) {
  const a = store.guild(guild.id).apply;
  if (!a.open) fail("Le recrutement est fermé pour le moment.");
  const review = guild.channels.cache.get(a.review) || fail("Le recrutement n'est pas encore configuré. Préviens le staff.");
  const mine = Object.values(a.items).filter(x => x.user === member.id);
  if (mine.some(x => x.status === "open")) fail("Tu as déjà une candidature en attente.");
  if (a.role && member.roles.cache.has(a.role)) fail("Tu as déjà ce rôle.");
  const no = mine.filter(x => x.status === "no").sort((x, y) => y.at - x.at)[0];
  if (no && no.at + WAIT > Date.now()) fail(`Tu pourras postuler de nouveau ${ts(no.at + WAIT)}.`);
  return { a, review };
}

const sending = new Set();
onComponent("apply", async (i, [act, id]) => {
  const { guild, member } = i;
  if (act === "start") {
    const { a } = check(guild, member);
    return i.showModal(ui.modal("apply:send", "Ta candidature", a.questions.map((q, n) => ({ id: `q${n}`, label: q, long: true, required: true, max: 900 }))));
  }
  if (act === "send") {
    const { a, review } = check(guild, member), key = guild.id + member.id;
    if (sending.has(key)) fail("Ta candidature est déjà en cours d'envoi.");
    sending.add(key);
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      // Le staff a pu changer les questions pendant que le formulaire était ouvert.
      const answers = a.questions.filter((_, n) => i.fields.fields.has(`q${n}`)).map((q, n) => [q, truncate(i.fields.getTextInputValue(`q${n}`), 900)]);
      const x = { user: member.id, name: member.displayName, avatar: member.user.displayAvatarURL({ size: 256 }), created: member.user.createdTimestamp, joined: member.joinedTimestamp, answers, status: "open", at: Date.now() };
      const msg = await review.send(reviewMsg(guild, x));
      a.items[msg.id] = x;
      const done = Object.entries(a.items).filter(([, v]) => v.status !== "open").sort((p, q) => q[1].at - p[1].at);
      for (const [old] of done.slice(200)) delete a.items[old];
      store.save(guild.id);
      return i.editReply({ embeds: [ui.ok(guild, "Ta candidature est envoyée. Garde tes messages privés ouverts : la réponse arrivera là.")] });
    } finally { sending.delete(key); }
  }
  // Décision du staff
  const a = store.guild(guild.id).apply, x = a.items[id || i.message.id] || fail("Candidature introuvable.");
  if (levelOf(member) < 3) fail("Seuls les administrateurs du bot (Perm 3) peuvent décider.");
  if (x.status !== "open") fail("Cette candidature est déjà traitée.");
  const role = act === "yes" && a.role ? guild.roles.cache.get(a.role) || fail("Le rôle prévu n'existe plus. Choisis-en un autre avec `+candidature-setup`.") : null;
  if (role) { const why = roleBlock(member, role); if (why) fail(why); }
  if (!i.isModalSubmit()) return i.showModal(ui.modal(`apply:${act}:${i.message.id}`, act === "yes" ? "Accepter la candidature" : "Refuser la candidature", [{ id: "reason", label: "Message au candidat (facultatif)", long: true, max: 500 }]));
  const reason = i.fields.getTextInputValue("reason").trim();
  Object.assign(x, { status: act, by: i.user.id, reason, at: Date.now() }); // réservé tout de suite : deux clics ne comptent qu'une fois
  try {
    await i.deferUpdate();
    if (act === "yes") {
      const target = await guild.members.fetch(x.user).catch(() => null) || fail("Ce membre a quitté le serveur.");
      if (role) await target.roles.add(role, `Candidature acceptée par ${i.user.username}`);
    }
  } catch (e) { Object.assign(x, { status: "open", by: null, reason: null }); throw e; }
  store.save(guild.id);
  await i.editReply(reviewMsg(guild, x));
  const user = await i.client.users.fetch(x.user).catch(() => null);
  const told = user && await user.send({ embeds: [ui.card(guild, { color: STATUS[act][1], title: act === "yes" ? "🎉 Candidature acceptée" : "📝 Candidature refusée", desc: act === "yes" ? `Bienvenue dans l'équipe de **${guild.name}** !${role ? `\nTu as reçu le rôle **${role.name}**.` : ""}` : `Merci d'avoir postulé sur **${guild.name}**. Ta candidature n'est pas retenue cette fois.\nTu pourras réessayer ${ts(Date.now() + WAIT)}.`, fields: [reason && ["Message de l'équipe", reason, false]] })] }).then(() => true, () => false);
  if (!told) await i.followUp({ embeds: [ui.warn(guild, `Les messages privés de <@${x.user}> sont fermés : préviens cette personne toi-même.`)], flags: MessageFlags.Ephemeral });
  await log(guild, "mod", ui.card(guild, { color: STATUS[act][1], title: "📝 Candidature traitée", desc: `<@${x.user}> : ${STATUS[act][0]} par ${member}`, fields: [role && ["Rôle donné", `${role}`]] }));
});

module.exports = { applyPanel, publishApply, reviewMsg };
