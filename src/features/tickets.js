// Tickets : panneau, ouverture avec questionnaire, prise en charge, transcript HTML, note du membre.
const { ChannelType, PermissionFlagsBits: P, MessageFlags, OverwriteType, Events } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail, UserError } = require("../core/handler");
const { log } = require("./logs");
const { levelOf } = require("../core/perms");
const { decorate } = require("./banners");
const { render } = require("./welcome");
const { slug, ts, truncate, fmtDuration } = require("../core/util");

const opening = new Set(), closing = new Set();
const SEE = [P.ViewChannel, P.SendMessages, P.AttachFiles, P.EmbedLinks, P.ReadMessageHistory, P.AddReactions];

const rolesFor = (t, opt) => [...new Set([...t.roles, ...(opt?.roles || [])])];
function isStaff(member, ticket) {
  const t = store.guild(member.guild.id).tickets, opt = t.options.find(o => o.id === ticket?.opt);
  return levelOf(member) >= 1 || rolesFor(t, opt).some(r => member.roles.cache.has(r));
}

function panel(guild) {
  const t = store.guild(guild.id).tickets;
  const list = t.options.map(o => `${o.emoji || "🎫"} **${o.label}**${o.desc ? `\n${o.desc}` : ""}`).join("\n\n");
  const embeds = [ui.card(guild, {
    title: `🎫 ${t.title}`, desc: `${t.description}\n\n${list}`, thumb: guild.iconURL({ size: 256 }), time: false,
    fields: [["📋 Comment ça marche", ui.quote([`**1.** ${t.style === "menu" ? "Choisis un motif dans le menu" : "Clique sur le bouton qui correspond"}`, "**2.** Explique ta demande en quelques mots", "**3.** Un salon privé s'ouvre, l'équipe te répond"]), false], ["🔒 Confidentiel", `Seuls toi et l'équipe voyez le ticket · ${t.max} ouvert${t.max > 1 ? "s" : ""} maximum`, false]],
  })];
  if (t.style === "menu") return { embeds, components: [ui.row(ui.select("ticket:open", "Choisis le motif de ta demande", t.options.map(o => ({ label: o.label, value: o.id, desc: o.desc, emoji: o.emoji || "🎫" }))))] };
  const buttons = t.options.map(o => ui.button(`ticket:open:${o.id}`, o.label, "blue", o.emoji || "🎫"));
  return { embeds, components: Array.from({ length: Math.ceil(buttons.length / 5) }, (_, n) => ui.row(buttons.slice(n * 5, n * 5 + 5))) };
}

async function publish(guild, channel) {
  const t = store.guild(guild.id).tickets;
  if (!t.options.length) fail("Ajoute d'abord au moins un motif de ticket.");
  const old = t.message && await guild.channels.cache.get(t.channel)?.messages.fetch(t.message).catch(() => null);
  if (old && t.channel === channel.id) { await old.edit({ attachments: [], ...await decorate(guild, "tickets", panel(guild)) }); return old; }
  const msg = await channel.send(await decorate(guild, "tickets", panel(guild)));
  if (old) await old.delete().catch(() => {});
  t.channel = channel.id; t.message = msg.id;
  store.save(guild.id);
  return msg;
}

const controls = claimed => [ui.row(ui.button("ticket:claim", claimed ? "Pris en charge" : "Prendre en charge", "green", "🙋", !!claimed), ui.button("ticket:close", "Fermer", "red", "🔒"), ui.button("ticket:prio", "Priorité", "grey", "🚦"), ui.button("ticket:quick", "Réponses", "grey", "💬"))];

// --- Priorité : visible dans le nom du salon
const PRIO = { urgent: { emoji: "🔴", name: "Urgent", rank: 0 }, haute: { emoji: "🟠", name: "Haute", rank: 1 }, normale: { emoji: "🟢", name: "Normale", rank: 2 } };
function setPriority(channel, member, key) {
  const x = current(channel);
  if (!isStaff(member, x)) fail("Réservé à l'équipe.");
  x.prio = key;
  store.save(channel.guild.id);
  const name = channel.name.replace(/^(🔴|🟠)-?/u, ""), next = key === "normale" ? name : `${PRIO[key].emoji}-${name}`;
  // Discord limite les renommages (2 par 10 min) : on n'attend pas la réponse.
  if (next !== channel.name) channel.setName(truncate(next, 100)).catch(() => {});
  return ui.card(channel.guild, { color: { urgent: ui.C.error, haute: ui.C.mod, normale: ui.C.ok }[key], desc: `${PRIO[key].emoji}  Priorité **${PRIO[key].name.toLowerCase()}** (${member}).`, time: false });
}

// --- Réponses toutes prêtes
const REPLIES = {
  bonjour: "Bonjour {user}, merci pour ton message ! Je regarde ça et je reviens vers toi.",
  details: "Peux-tu nous donner plus de détails ? Une capture d'écran, le pseudo concerné et la date aident beaucoup.",
  patiente: "Merci de patienter {user}, on vérifie avec l'équipe et on te répond ici.",
  regle: "Ton problème est réglé ? Si tout est bon, clique sur **Fermer** en haut du ticket. Merci !",
};
const replies = guild => store.guild(guild.id).tickets.replies || REPLIES;
async function sendReply(channel, member, name) {
  const x = current(channel);
  if (!isStaff(member, x)) fail("Réservé à l'équipe.");
  const all = replies(channel.guild), text = Object.hasOwn(all, name) ? all[name] : fail("Cette réponse n'existe pas.");
  const target = await channel.guild.members.fetch(x.user).catch(() => null);
  await channel.send({ content: `<@${x.user}>`, embeds: [ui.card(channel.guild, { author: { name: member.displayName, iconURL: member.user.displayAvatarURL({ size: 64 }) }, desc: target ? render(text, target) : text, time: false })], allowedMentions: { users: [x.user] } });
  touch(channel.guild, x, true);
}

// --- Relance puis fermeture automatique
function touch(guild, x, staff, at = Date.now()) { x.last = at; x.by = staff ? "staff" : "membre"; delete x.reminded; delete x.stuck; store.save(guild.id); }
async function sweep(client, now = Date.now()) {
  for (const guild of client.guilds.cache.values()) {
    const t = store.guild(guild.id).tickets, { remind, close: end } = t.auto;
    if (!remind) continue;
    for (const [id, x] of Object.entries(t.open)) {
      const ch = guild.channels.cache.get(id), last = x.last || x.at;
      if (!ch || x.stuck || closing.has(id)) continue;
      const due = x.reminded ? x.by === "staff" && end && now - x.reminded >= end : now - last >= remind;
      if (!due) continue;
      // Un message a pu arriver pendant que le bot était éteint : on vérifie avant d'agir.
      const recent = await ch.messages.fetch({ limit: 30 }).catch(() => null);
      if (!recent) continue;
      const m = recent.find(m => !m.author.bot && m.createdTimestamp > Math.max(last, x.reminded || 0) + 1000);
      if (m) { const who = m.member || await guild.members.fetch(m.author.id).catch(() => null); touch(guild, x, m.author.id !== x.user && !!who && isStaff(who, x), m.createdTimestamp); continue; }
      if (x.reminded) {
        await close(ch, client.user, "Fermeture automatique : pas de réponse").catch(async e => {
          x.stuck = true; store.save(guild.id);
          await ch.send({ embeds: [ui.warn(guild, `Je n'ai pas pu fermer ce ticket automatiquement. ${e instanceof UserError ? e.message : "Ferme-le à la main."}`)] }).catch(() => {});
        });
        continue;
      }
      x.reminded = now; store.save(guild.id);
      const opt = t.options.find(o => o.id === x.opt), staff = x.claimed ? [] : rolesFor(t, opt).filter(r => guild.roles.cache.has(r));
      await ch.send(x.by === "staff"
        ? { content: `<@${x.user}>`, embeds: [ui.card(guild, { color: ui.C.warn, title: "⏰ Tu es toujours là ?", desc: `L'équipe attend ta réponse.${end ? `\nSans nouvelle de ta part, ce ticket se fermera ${ts(now + end)}.` : ""}`, time: false })], allowedMentions: { users: [x.user] } }
        : { content: x.claimed ? `<@${x.claimed}>` : staff.map(r => `<@&${r}>`).join(" ") || undefined, embeds: [ui.card(guild, { color: ui.C.warn, title: "⏰ Ticket sans réponse", desc: `<@${x.user}> attend une réponse depuis **${fmtDuration(now - last)}**.`, time: false })], allowedMentions: { users: x.claimed ? [x.claimed] : [], roles: staff } }).catch(() => {});
    }
  }
}
function init(client) {
  client.on(Events.MessageCreate, m => {
    if (!m.guild || m.author.bot || m.webhookId) return;
    const x = store.guild(m.guild.id).tickets.open[m.channelId];
    if (x) touch(m.guild, x, m.author.id !== x.user && !!m.member && isStaff(m.member, x));
  });
  setInterval(() => sweep(client).catch(e => console.error("[tâche tickets]", e)), 300e3).unref();
}

async function open(guild, member, optId, subject) {
  const cfg = store.guild(guild.id), t = cfg.tickets, opt = t.options.find(o => o.id === optId) || fail("Ce motif n'existe plus.");
  const key = guild.id + member.id;
  if (opening.has(key)) fail("Ton ticket est déjà en cours de création.");
  opening.add(key);
  try {
    for (const id of Object.keys(t.open)) if (!guild.channels.cache.has(id)) delete t.open[id];
    const mine = Object.entries(t.open).filter(([, x]) => x.user === member.id);
    if (mine.length >= t.max) fail(`Tu as déjà un ticket ouvert : <#${mine[0][0]}>`);
    const staff = rolesFor(t, opt).filter(r => guild.roles.cache.has(r));
    const n = ++t.count;
    const parent = [opt.category, t.category].map(id => guild.channels.cache.get(id)).find(c => c && c.children.cache.size < 50);
    const channel = await guild.channels.create({
      name: `${slug(opt.label).slice(0, 20) || "ticket"}-${String(n).padStart(4, "0")}`, type: ChannelType.GuildText, parent: parent?.id, topic: `Ticket n°${n} · ${opt.label} · ${member.user.username} (${member.id})`,
      permissionOverwrites: [
        { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
        { id: guild.client.user.id, type: OverwriteType.Member, allow: [...SEE, P.ManageChannels, P.ManageMessages] },
        { id: member.id, type: OverwriteType.Member, allow: SEE },
        ...staff.map(id => ({ id, type: OverwriteType.Role, allow: SEE })),
      ],
    });
    t.open[channel.id] = { user: member.id, opt: opt.id, n, at: Date.now(), claimed: null };
    store.save(guild.id);
    await channel.send({
      content: [`${member}`, ...staff.map(r => `<@&${r}>`)].join(" "), allowedMentions: { users: [member.id], roles: staff },
      embeds: [ui.card(guild, {
        title: `${opt.emoji || "🎫"} ${opt.label} · n°${n}`, thumb: member.user.displayAvatarURL({ size: 128 }),
        desc: opt.message || `Bonjour ${member}, merci de nous contacter !\nUn membre de l'équipe va te répondre ici.`,
        fields: [subject && ["📝 Ta demande", ui.quote(truncate(subject, 900).split("\n")), false], ["⏳ En attendant", "Ajoute ici tout ce qui peut aider : captures, pseudos, dates.", false], ["👤 Membre", `${member}`], ["📅 Compte créé", ts(member.user.createdTimestamp)], member.joinedTimestamp && ["📥 Arrivé", ts(member.joinedTimestamp)]],
      })], components: controls(),
    });
    await log(guild, "ticket", ui.card(guild, { color: ui.C.ok, title: "🎫 Ticket ouvert", desc: `${channel} par ${member}`, fields: [["Motif", opt.label], ["Numéro", `n°${n}`]] }));
    return channel;
  } finally { opening.delete(key); }
}

const current = channel => store.guild(channel.guild.id).tickets.open[channel.id] || fail("Cette commande s'utilise dans un ticket.");

async function claim(channel, member) {
  const x = current(channel);
  if (!isStaff(member, x)) fail("Réservé à l'équipe.");
  if (x.claimed) fail(`Ticket déjà pris en charge par <@${x.claimed}>.`);
  x.claimed = member.id;
  store.save(channel.guild.id);
  return ui.card(channel.guild, { color: ui.C.ok, desc: `🙋  ${member} prend ce ticket en charge.`, time: false });
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function transcript(channel, x) {
  const all = [];
  let last;
  while (all.length < 2000) {
    const page = await channel.messages.fetch({ limit: 100, ...(last ? { before: last } : {}) });
    if (!page.size) break;
    all.push(...page.values());
    last = page.last().id;
    if (page.size < 100) break;
  }
  all.reverse();
  const rows = all.map(m => {
    const files = [...m.attachments.values()].map(a => a.contentType?.startsWith("image/") ? `<a href="${esc(a.url)}"><img class="pj" src="${esc(a.url)}" alt="${esc(a.name)}"></a>` : `<a href="${esc(a.url)}">📎 ${esc(a.name)}</a>`).join("");
    const embeds = m.embeds.map(e => `<div class="embed" style="border-color:${esc(e.hexColor || "#5865f2")}">${e.title ? `<b>${esc(e.title)}</b><br>` : ""}${esc(e.description || "")}${e.fields.map(f => `<br><b>${esc(f.name)}</b> ${esc(f.value)}`).join("")}</div>`).join("");
    return `<div class="m"><img class="av" src="${esc(m.author.displayAvatarURL({ extension: "png", size: 64 }))}" alt=""><div><b>${esc(m.author.username)}</b>${m.author.bot ? ' <i>BOT</i>' : ""} <time>${esc(new Date(m.createdTimestamp).toLocaleString("fr-FR"))}</time><p>${esc(m.content)}</p>${embeds}${files}</div></div>`;
  }).join("\n");
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(channel.name)}</title><style>body{background:#313338;color:#dbdee1;font:15px/1.45 "gg sans","Segoe UI",sans-serif;margin:0}header{background:#2b2d31;padding:20px 28px;border-bottom:3px solid #5865f2}h1{margin:0;font-size:20px;color:#fff}main{padding:16px 28px;max-width:960px}.m{display:flex;gap:14px;padding:9px 0}.av{width:40px;height:40px;border-radius:50%}p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}time{color:#949ba4;font-size:12px;margin-left:6px}i{background:#5865f2;color:#fff;font-size:10px;font-style:normal;padding:1px 5px;border-radius:4px}.embed{background:#2b2d31;border-left:4px solid;border-radius:4px;padding:10px 14px;margin:6px 0;max-width:520px;white-space:pre-wrap}.pj{max-width:360px;max-height:260px;border-radius:8px;display:block;margin-top:6px}a{color:#00a8fc}</style><header><h1># ${esc(channel.name)}</h1>${esc(channel.guild.name)} · ${all.length} messages · ouvert le ${esc(new Date(x.at).toLocaleString("fr-FR"))}</header><main>${rows}</main></html>`;
  return { attachment: Buffer.from(html, "utf8"), name: `${channel.name}.html`, count: all.length };
}

async function close(channel, by, reason) {
  const { guild } = channel, cfg = store.guild(guild.id), t = cfg.tickets, x = current(channel);
  if (closing.has(channel.id)) fail("Ce ticket est déjà en cours de fermeture.");
  closing.add(channel.id);
  try {
    const file = await transcript(channel, x), opt = t.options.find(o => o.id === x.opt);
    const summary = extra => ui.card(guild, {
      color: ui.C.error, title: "🔒 Ticket fermé", desc: extra, thumb: guild.iconURL({ size: 128 }),
      fields: [["🎫 Ticket", `n°${x.n} · ${opt?.label || "?"}`], ["👤 Ouvert par", `<@${x.user}>`], ["🔒 Fermé par", `<@${by.id}>`], ["🙋 Pris en charge", x.claimed ? `<@${x.claimed}>` : "Personne"], ["⏱️ Durée", fmtDuration(Date.now() - x.at)], ["💬 Messages", String(file.count)], ["📝 Raison", reason || "Aucune raison donnée", false]],
    });
    const f = () => ({ attachment: file.attachment, name: file.name });
    const logged = await log(guild, "ticket", { embeds: [summary()], files: [f()] });
    const user = await guild.client.users.fetch(x.user).catch(() => null);
    const sent = user && await user.send({
      embeds: [summary(t.rating ? "Merci de nous avoir contactés ! **Comment s'est passé l'échange ?**" : "Merci de nous avoir contactés !")], files: [f()],
      components: t.rating ? [ui.row([1, 2, 3, 4, 5].map(n => ui.button(`ticket:rate:${guild.id}:${x.n}:${n}`, "⭐".repeat(n), "grey")))] : [],
    }).then(() => true, () => false);
    // Le salon n'est supprimé que si la conversation a été gardée quelque part.
    if (!logged && !sent) throw new UserError("Transcript non enregistré : pas de salon de logs « ticket » et les messages privés du membre sont fermés. Configure-le avec `+logs-auto`, ou supprime le salon à la main.");
    delete t.open[channel.id];
    store.save(guild.id);
    await channel.delete(`Ticket fermé par ${by.username || by.user?.username}`);
  } finally { closing.delete(channel.id); }
}

onComponent("ticket", async (i, [action, a, b, c]) => {
  if (action === "rate") {
    const cfg = store.guild(a), stars = Number(c);
    if (cfg.tickets.ratings.some(r => r.n === Number(b))) fail("Tu as déjà donné ton avis, merci !");
    cfg.tickets.ratings.push({ n: Number(b), stars, user: i.user.id, at: Date.now() });
    if (cfg.tickets.ratings.length > 500) cfg.tickets.ratings.shift();
    store.save(a);
    const guild = i.client.guilds.cache.get(a);
    if (guild) await log(guild, "ticket", ui.card(guild, { color: ui.C.warn, title: "⭐ Avis reçu", desc: `<@${i.user.id}> a donné **${stars}/5** au ticket n°${b}.` }));
    return i.update({ components: [ui.row(ui.button("_done", `Merci ! ${"⭐".repeat(stars)}`, "green", undefined, true))] });
  }
  if (action === "open") {
    const optId = a || i.values[0], t = store.guild(i.guild.id).tickets;
    const opt = t.options.find(o => o.id === optId) || fail("Ce motif n'existe plus.");
    const mine = Object.entries(t.open).filter(([id, x]) => x.user === i.user.id && i.guild.channels.cache.has(id));
    if (mine.length >= t.max) fail(`Tu as déjà un ticket ouvert : <#${mine[0][0]}>`);
    return i.showModal(ui.modal(`ticket:create:${optId}`, opt.label, [{ id: "subject", label: "Explique ta demande", long: true, required: true, max: 1000, placeholder: "Plus tu es précis, plus on répond vite." }]));
  }
  if (action === "create") {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const ch = await open(i.guild, i.member, a, i.fields.getTextInputValue("subject"));
    if (i.message && store.guild(i.guild.id).tickets.style === "menu") await i.message.edit({ components: panel(i.guild).components }).catch(() => {}); // remet le menu à zéro
    return i.editReply({ embeds: [ui.ok(i.guild, `Ton ticket est ouvert : ${ch}`)] });
  }
  if (action === "claim") {
    const embed = await claim(i.channel, i.member);
    await i.update({ components: controls(true) });
    return i.followUp({ embeds: [embed] });
  }
  if (action === "prio" || action === "quick") {
    const x = current(i.channel);
    if (!isStaff(i.member, x)) fail("Réservé à l'équipe.");
    if (action === "prio") return i.reply({ components: [ui.row(ui.select("ticket:setprio", "Choisis la priorité", Object.entries(PRIO).map(([k, p]) => ({ label: p.name, value: k, emoji: p.emoji, def: (x.prio || "normale") === k }))))], flags: MessageFlags.Ephemeral });
    const list = Object.entries(replies(i.guild));
    if (!list.length) fail("Aucune réponse toute prête. Ajoutes-en une avec `+reponse-add`.");
    return i.reply({ components: [ui.row(ui.select("ticket:say", "Choisis une réponse à envoyer", list.map(([k, v]) => ({ label: k, value: k, desc: v }))))], flags: MessageFlags.Ephemeral });
  }
  if (action === "setprio") { const embed = setPriority(i.channel, i.member, i.values[0]); await i.update({ content: "Priorité changée.", components: [] }); return i.channel.send({ embeds: [embed] }); }
  if (action === "say") { await sendReply(i.channel, i.member, i.values[0]); return i.update({ content: "Réponse envoyée.", components: [] }); }
  if (action === "close") {
    const x = current(i.channel);
    if (x.user !== i.user.id && !isStaff(i.member, x)) fail("Seuls le membre et l'équipe peuvent fermer ce ticket.");
    return i.showModal(ui.modal("ticket:confirm", "Fermer le ticket", [{ id: "reason", label: "Raison (facultatif)", max: 300 }]));
  }
  if (action === "confirm") {
    await i.reply({ embeds: [ui.card(i.guild, { desc: "🔒  Fermeture en cours, enregistrement de la conversation…", time: false })] });
    return close(i.channel, i.user, truncate(i.fields.getTextInputValue("reason"), 300));
  }
});

module.exports = { init, sweep, PRIO, setPriority, REPLIES, replies, sendReply, panel, publish, open, claim, close, current, isStaff, SEE, controls };
