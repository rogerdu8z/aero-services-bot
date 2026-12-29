// Automodération (spam, liens, mots interdits…), strikes et détection des comptes piratés.
const { Events } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { log, record, notify } = require("./logs");
const { levelOf, isOwner } = require("../core/perms");
const { Windows, fmtDuration } = require("../core/util");

const RULES = {
  antispam: { emoji: "⚡", name: "Antispam", desc: "Messages envoyés trop vite" },
  antilink: { emoji: "🔗", name: "Antilien", desc: "Invitations Discord ou tous les liens" },
  antibadword: { emoji: "🤬", name: "Mots interdits", desc: "Liste de mots à bloquer" },
  antimention: { emoji: "📢", name: "Antimention", desc: "Trop de membres mentionnés" },
  anticaps: { emoji: "🔠", name: "Antimajuscules", desc: "Messages presque tout en majuscules" },
  antiemoji: { emoji: "😵", name: "Antiemoji", desc: "Trop d'emojis dans un message" },
};
const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/([\w-]+)/gi;
const LINK = /https?:\/\/[^\s<>]+/i;
const EMOJI = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;

const spam = new Windows(), dup = new Windows();
const notices = new Map();

// Normalise les astuces courantes (accents, chiffres à la place des lettres, caractères invisibles).
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };
const normalize = s => s.normalize("NFKD").replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g, "").toLowerCase().replace(/[013457@$]/g, c => LEET[c]);
function badword(text, words) {
  const t = ` ${normalize(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return words.find(w => t.includes(` ${normalize(w).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `)) || null;
}

// Domaines qui imitent Discord ou Steam.
const REAL = new Set(["discord.com", "discord.gg", "discordapp.com", "discord.new", "discord.gift", "discord.gifts", "discordapp.net", "discordstatus.com", "discord.dev", "discord.media", "steamcommunity.com", "steampowered.com", "steamstatic.com", "steamdb.info"]);
function phishing(text) {
  for (const [, host] of text.matchAll(/https?:\/\/([^\s/<>:?#]+)/gi)) {
    const h = host.toLowerCase().replace(/^www\./, ""), root = h.split(".").slice(-2).join(".");
    if (REAL.has(root)) continue;
    const flat = normalize(h).replace(/[^a-z.]/g, "");
    if (/d[il]+s+c+o+r+[dcl]|disc[o]?rd|dlscord|steamcom+un|stearn|ste[a]?mcomm/.test(flat) && /gift|nitro|free|promo|app|com|airdrop|claim|event|steam/.test(flat)) return `domaine imitant Discord ou Steam (\`${h}\`)`;
  }
  if (LINK.test(text) && /(free|gratuit|offert|gift).{0,40}nitro|nitro.{0,40}(free|gratuit|offert|gift)/i.test(text) && !/https?:\/\/(www\.)?discord\.(com|gift)\//i.test(text)) return "faux cadeau Nitro";
  if (/@everyone|@here/.test(text) && LINK.test(text) && /(steam|crypto|airdrop|casino|onlyfans|18\+|nudes)/i.test(text)) return "arnaque de masse";
  return null;
}

async function applyPunishment(member, action, dur, reason) {
  const { guild } = member, me = guild.client.user;
  await notify(guild, member.user, action, reason, action === "mute" ? dur : undefined);
  try {
    if (action === "mute") await member.timeout(Math.min(dur || 6e5, 24192e5), reason);
    else if (action === "kick") await member.kick(reason);
    else await member.ban({ reason, deleteMessageSeconds: 3600 });
    record(guild, { type: action, user: member.user, mod: me, reason, dur: action === "mute" ? dur : undefined });
    return true;
  } catch (e) {
    log(guild, "mod", ui.warn(guild, `Je n'ai pas pu sanctionner ${member} (${action}) : ${e.message}`));
    return false;
  }
}

// Ajoute un strike et applique la punition la plus sévère atteinte.
async function strike(member, reason) {
  const cfg = store.guild(member.guild.id), now = Date.now();
  const list = (cfg.strikes[member.id] || []).filter(t => now - t < 864e5);
  list.push(now);
  cfg.strikes[member.id] = list;
  store.save(member.guild.id);
  const hit = [...cfg.automod.punishments].sort((a, b) => b.n - a.n).find(p => list.filter(t => now - t <= p.per).length === p.n);
  if (hit) await applyPunishment(member, hit.action, hit.dur, `Automodération : ${hit.n} infractions (${reason})`);
  return list.length;
}

async function warnInChannel(message, text) {
  const key = `${message.channelId}:${message.author.id}`;
  if (notices.get(key) > Date.now()) return;
  notices.set(key, Date.now() + 5000);
  if (notices.size > 2000) notices.clear();
  const m = await message.channel.send({ content: `${message.author}`, embeds: [ui.warn(message.guild, text)], allowedMentions: { users: [message.author.id] } }).catch(() => null);
  if (m) setTimeout(() => m.delete().catch(() => {}), 6000).unref();
}

function check(message, cfg) {
  const a = cfg.automod, text = message.content;
  if (a.antibadword.on && a.antibadword.words.length && badword(text, a.antibadword.words)) return ["antibadword", "Ce mot n'est pas autorisé ici."];
  if (a.antilink.on) {
    if (a.antilink.mode === "all" && LINK.test(text)) return ["antilink", "Les liens ne sont pas autorisés ici."];
    const mine = new Set([...store.inviteCodes?.get(message.guild.id)?.keys() || [], message.guild.vanityURLCode]);
    if ([...text.matchAll(INVITE)].some(m => !mine.has(m[1]))) return ["antilink", "Les invitations vers d'autres serveurs ne sont pas autorisées."];
  }
  if (a.antimention.on && message.mentions.users.size + message.mentions.roles.size >= a.antimention.n) return ["antimention", "Trop de mentions dans un seul message."];
  if (a.antiemoji.on && (text.match(EMOJI) || []).length >= a.antiemoji.n) return ["antiemoji", "Trop d'emojis dans un seul message."];
  if (a.anticaps.on) {
    const letters = text.replace(/<[^>]+>/g, "").replace(/[^\p{L}]/gu, "");
    if (letters.length >= 12 && letters.replace(/[^\p{Lu}]/gu, "").length / letters.length * 100 >= a.anticaps.n) return ["anticaps", "Évite d'écrire en majuscules."];
  }
  return null;
}

// Supprime les messages d'une rafale, salon par salon.
async function purge(messages) {
  const by = new Map();
  for (const m of messages) { m.automodded = true; by.set(m.channel, [...(by.get(m.channel) || []), m]); }
  await Promise.all([...by].map(([c, l]) => (l.length > 1 ? c.bulkDelete(l, true) : l[0].delete()).catch(() => {})));
}

async function hacked(message, reason, messages) {
  const cfg = store.guild(message.guild.id), h = cfg.antihack;
  await log(message.guild, "raid", ui.card(message.guild, {
    color: ui.C.raid, title: "🧬 Compte probablement piraté", desc: `${message.author} : ${reason}`, thumb: message.author.displayAvatarURL(),
    fields: [["Preuve", message.content || "*(image ou pièce jointe)*", false], ["Salon", `${message.channel}`], ["Sanction", h.action === "mute" ? `exclusion ${fmtDuration(h.dur)}` : h.action]],
  }));
  await purge(messages);
  await applyPunishment(message.member, h.action, h.dur, `Compte piraté : ${reason}`);
  return true;
}

// Renvoie true si le message a été supprimé.
async function onMessage(message, edited = false) {
  const { guild, member } = message;
  if (!member) return false;
  const cfg = store.guild(guild.id), h = cfg.antihack;
  // Les comptes piratés sont souvent ceux du staff : seuls les owners sont exemptés.
  if (!isOwner(guild, member.id)) {
    if (h.honeypot === message.channelId) return hacked(message, "message dans le salon piège", [message, ...recent(message.author.id, guild.id)]);
    if (h.phishing) { const why = phishing(message.content); if (why) return hacked(message, why, [message]); }
    if (h.duplicate && !edited && (message.content.length >= 8 || message.attachments.size)) {
      const sig = message.content.toLowerCase().replace(/\s+/g, " ").slice(0, 300) + "|" + message.attachments.map(a => a.size).join(",");
      const list = dup.hit(`${guild.id}:${member.id}:${sig}`, h.per, message);
      if (new Set(list.map(e => e.value.channelId)).size >= h.n) { dup.clear(`${guild.id}:${member.id}:${sig}`); return hacked(message, `même message dans ${h.n} salons`, list.map(e => e.value)); }
    }
  }
  if (levelOf(member) >= 1 || cfg.automod.ignored.includes(message.channelId) || cfg.automod.ignored.includes(message.channel.parentId) || cfg.automod.ignored.some(id => member.roles.cache.has(id))) return false;
  const s = cfg.automod.antispam;
  let found = check(message, cfg), messages = [message];
  if (!found && s.on && !edited) {
    const list = spam.hit(`${guild.id}:${member.id}`, s.per, message);
    if (list.length >= s.n) { found = ["antispam", "Tu envoies des messages trop vite."]; messages = list.map(e => e.value); spam.clear(`${guild.id}:${member.id}`); }
  }
  if (!found) return false;
  const [key, text] = found;
  await purge(messages);
  const n = await strike(member, RULES[key].name);
  await warnInChannel(message, text);
  await log(guild, "mod", ui.card(guild, { color: ui.C.warn, title: `${RULES[key].emoji} ${RULES[key].name}`, desc: `${member} dans ${message.channel}`, fields: [["Message", message.content || "*(sans texte)*", false], ["Infractions (24 h)", String(n)]] }));
  return true;
}

// Derniers messages connus d'un membre (pour nettoyer après le salon piège).
let client = null;
function recent(userId, guildId) {
  const out = [];
  for (const c of client.guilds.cache.get(guildId).channels.cache.values()) if (c.messages) for (const m of c.messages.cache.values()) if (m.author?.id === userId && Date.now() - m.createdTimestamp < 180e3) out.push(m);
  return out;
}

function init(c) {
  client = c;
  c.on(Events.MessageUpdate, (a, b) => { if (b.guild && !b.partial && !b.author?.bot && a.content !== b.content) onMessage(b, true).catch(e => console.error("[automod]", e)); });
}

module.exports = { init, onMessage, RULES, strike, phishing, badword };
