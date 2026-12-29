// Événements : inscription par boutons, rappel 30 minutes avant, annonce du début.
const { MessageFlags } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { onComponent, fail } = require("../core/handler");
const { levelOf } = require("../core/perms");
const { RUN, schedule, unschedule } = require("./community");
const { ts, truncate, chunk } = require("../core/util");

const TZ = process.env.TZ_BOT || "Europe/Paris", REMIND = 30 * 60e3;
const parts = t => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t).map(x => [x.type, Number(x.value)]));
const shown = t => { const p = parts(t); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); };
// Heure locale (France par défaut) -> instant réel, changement d'heure compris.
const local = (...ymdhm) => { const want = Date.UTC(...ymdhm), t = want - (shown(want) - want); return t - (shown(t) - want); };

function parseWhen(date, heure, now = Date.now()) {
  const h = String(heure).toLowerCase().match(/^(\d{1,2})(?:h|:)(\d{2})?$/), today = parts(now);
  if (!h || h[1] > 23 || (h[2] || 0) > 59) fail("Heure invalide. Exemples : `21h`, `20h30`.");
  const word = String(date).toLowerCase().replace(/[^a-z]/g, ""), m = String(date).match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  let y = today.year, mo = today.month, d = today.day;
  if (word === "demain") { const n = new Date(Date.UTC(y, mo - 1, d + 1)); [y, mo, d] = [n.getUTCFullYear(), n.getUTCMonth() + 1, n.getUTCDate()]; }
  else if (m) {
    [d, mo] = [Number(m[1]), Number(m[2])];
    y = m[3] ? Number(m[3]) : mo < today.month || (mo === today.month && d < today.day) ? y + 1 : y;
    const v = new Date(Date.UTC(y, mo - 1, d)); if (v.getUTCMonth() !== mo - 1 || v.getUTCDate() !== d) fail("Cette date n'existe pas.");
  } else if (!["aujourdhui", "soir", "cesoir"].includes(word)) fail("Date invalide. Exemples : `24/07`, `demain`, `aujourd'hui`.");
  const at = local(y, mo - 1, d, Number(h[1]), Number(h[2] || 0));
  if (at < now + 60e3) fail("Cette date est déjà passée.");
  if (at > now + 366 * 864e5) fail("Un an maximum à l'avance.");
  return at;
}

const LISTS = { yes: ["✅", "Je viens"], maybe: ["🤔", "Peut-être"], no: ["❌", "Non"] };
function eventMsg(guild, e) {
  const names = l => (l.length ? l.slice(0, 25).map(u => `<@${u}>`).join("\n") + (l.length > 25 ? `\n… et ${l.length - 25} autres` : "") : "Personne");
  const color = e.status === "off" ? ui.C.error : e.status === "done" ? ui.C.grey : undefined;
  return {
    embeds: [ui.card(guild, {
      color, title: `📅 ${e.title}`, time: false,
      desc: [e.desc || null, e.desc ? "" : null, ui.quote([e.status === "off" ? "🚫 **Annulé**" : e.status === "done" ? "🏁 **Commencé**" : `⏳ ${ts(e.at)}`, `🗓️ ${ts(e.at, "F")}`, `👤 Organisé par <@${e.host}>`])],
      fields: Object.entries(LISTS).map(([k, [icon, label]]) => [`${icon} ${label} (${e[k].length})`, names(e[k])]),
    })],
    components: e.status ? [] : [ui.row(ui.button("ev:yes", "Je viens", "green", "✅"), ui.button("ev:maybe", "Peut-être", "grey", "🤔"), ui.button("ev:no", "Non", "grey", "❌"), ui.button("ev:cancel", "Annuler", "red", "🗑️"))],
  };
}

async function createEvent(channel, host, { title, desc, at }) {
  const { guild } = channel, all = store.guild(guild.id).events;
  if (Object.values(all).filter(e => !e.status).length >= 25) fail("25 événements à venir maximum.");
  const e = { title: truncate(title, 200), desc: truncate(desc, 1500), at, host, channel: channel.id, yes: [], maybe: [], no: [], status: null };
  const msg = await channel.send(eventMsg(guild, e));
  all[msg.id] = e;
  for (const old of Object.keys(all).filter(k => all[k].status).slice(0, -50)) delete all[old];
  if (at - REMIND > Date.now()) schedule(guild.id, "event", at - REMIND, { message: msg.id, soon: true });
  schedule(guild.id, "event", at, { message: msg.id });
  return msg;
}

const redraw = async (guild, id, e) => (await guild.channels.cache.get(e.channel)?.messages.fetch(id).catch(() => null))?.edit(eventMsg(guild, e)).catch(() => null);
async function call(guild, id, e, users, embed) {
  const c = guild.channels.cache.get(e.channel);
  for (const [n, ids] of (users.length ? chunk(users, 80) : [[]]).entries()) await c?.send({ content: ids.map(u => `<@${u}>`).join(" ") || undefined, ...(n ? {} : { embeds: [embed] }), allowedMentions: { users: ids }, ...(n ? {} : { reply: { messageReference: id, failIfNotExists: false } }) }).catch(() => {});
}

RUN.event = async (guild, t) => {
  const e = store.guild(guild.id).events[t.message];
  if (!e || e.status) return;
  if (t.soon && e.at <= Date.now()) return; // le bot était éteint au moment du rappel
  if (t.soon) return call(guild, t.message, e, [...e.yes, ...e.maybe], ui.card(guild, { title: `⏰ ${e.title}`, desc: `Ça commence ${ts(e.at)} !`, time: false }));
  e.status = "done"; store.save(guild.id);
  await redraw(guild, t.message, e);
  if (Date.now() - e.at > 36e5) return; // plus d'une heure de retard (bot éteint) : on n'annonce rien
  await call(guild, t.message, e, e.yes, ui.card(guild, { color: ui.C.ok, title: `🎉 ${e.title}`, desc: "C'est parti !", time: false }));
};

onComponent("ev", async (i, [act, id]) => {
  const { guild } = i, key = id || i.message.id, e = store.guild(guild.id).events[key] || fail("Cet événement n'existe plus.");
  if (e.status) fail("Cet événement est terminé.");
  if (act === "cancel" || act === "kill") {
    if (e.host !== i.user.id && levelOf(i.member) < 2) fail("Seuls l'organisateur et le staff peuvent annuler.");
    if (act === "cancel") return i.reply({ embeds: [ui.warn(guild, `Annuler **${e.title}** ? Les inscrits seront prévenus.`)], components: [ui.row(ui.button(`ev:kill:${key}`, "Oui, annuler", "red"))], flags: MessageFlags.Ephemeral });
    e.status = "off"; unschedule(guild.id, t => t.type === "event" && t.message === key); store.save(guild.id);
    await i.update({ embeds: [ui.ok(guild, "Événement annulé.")], components: [] });
    await redraw(guild, key, e);
    return call(guild, key, e, [...e.yes, ...e.maybe], ui.card(guild, { color: ui.C.error, title: `🚫 ${e.title}`, desc: "Cet événement est annulé.", time: false }));
  }
  if (!LISTS[act]) return;
  const had = e[act].includes(i.user.id);
  for (const k of Object.keys(LISTS)) e[k] = e[k].filter(u => u !== i.user.id);
  if (!had) e[act].push(i.user.id); // recliquer sur le même bouton retire la réponse
  store.save(guild.id);
  return i.update(eventMsg(guild, e));
});

module.exports = { parseWhen, createEvent, eventMsg };
