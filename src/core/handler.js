// Lit les messages, exécute les commandes (+commande) et répond aux boutons.
const { MessageFlags, DiscordAPIError } = require("discord.js");
const store = require("./store");
const ui = require("./ui");
const perms = require("./perms");
const { tokenize, parseDuration, slug, truncate, fmtDuration } = require("./util");

// Erreur « normale » : son texte est affiché tel quel à l'utilisateur.
class UserError extends Error {}
const fail = text => { throw new UserError(text); };

const idOf = (t, re) => (String(t).match(re) || [])[1] || (/^\d{17,20}$/.test(t) ? t : null);

const find = {
  async member(guild, t) {
    const id = idOf(t, /^<@!?(\d{17,20})>$/);
    if (id) return guild.members.fetch(id).catch(() => null);
    const q = String(t).replace(/^@/, "").toLowerCase();
    if (!q) return null;
    const same = m => [m.user.username, m.user.globalName, m.nickname].some(v => v?.toLowerCase() === q);
    const hits = guild.members.cache.filter(same);
    if (hits.size > 1) fail(`Plusieurs membres s'appellent « ${truncate(q, 40)} ». Utilise une mention ou un ID.`);
    if (hits.size) return hits.first();
    const found = await guild.members.fetch({ query: q, limit: 5 }).catch(() => null);
    return found?.find(same) || null;
  },
  async user(guild, t) {
    const id = idOf(t, /^<@!?(\d{17,20})>$/);
    if (id) return guild.client.users.fetch(id).catch(() => null);
    return (await find.member(guild, t))?.user || null;
  },
  async role(guild, t) {
    const id = idOf(t, /^<@&(\d{17,20})>$/);
    if (id) return guild.roles.cache.get(id) || null;
    const q = String(t).replace(/^@/, "").toLowerCase();
    return guild.roles.cache.find(r => r.name.toLowerCase() === q) || (slug(q) && guild.roles.cache.find(r => slug(r.name) === slug(q))) || null;
  },
  async channel(guild, t) {
    const id = idOf(t, /^<#(\d{17,20})>$/);
    if (id) return guild.channels.cache.get(id) || null;
    const q = String(t).replace(/^#/, "").toLowerCase();
    return guild.channels.cache.find(c => c.name.toLowerCase() === q) || null;
  },
};
const WHAT = { member: "Membre introuvable sur ce serveur", user: "Utilisateur introuvable", role: "Rôle introuvable", channel: "Salon introuvable", target: "Membre ou rôle introuvable" };

// Convertit un texte selon le type de l'option. Renvoie undefined si ça ne correspond pas.
async function convert(guild, o, t) {
  switch (o.type) {
    case "target": return await find.member(guild, t) || await find.role(guild, t) || undefined;
    case "member": case "user": case "role": case "channel": {
      const v = await find[o.type](guild, t);
      if (v && o.kinds && !o.kinds.includes(v.type)) return undefined;
      return v || undefined;
    }
    case "int": {
      if (!/^-?\d{1,12}$/.test(t)) return undefined;
      const n = Number(t);
      if ((o.min !== undefined && n < o.min) || (o.max !== undefined && n > o.max)) fail(`**${o.name}** doit être compris entre **${o.min ?? "−∞"}** et **${o.max ?? "∞"}**.`);
      return n;
    }
    case "duration": return parseDuration(t) ?? undefined;
    case "choice": return o.choices.find(c => slug(c) === slug(t));
    default: return t;
  }
}

function badValue(o, t) {
  if (WHAT[o.type]) return `${WHAT[o.type]} : \`${truncate(t, 60)}\`.`;
  if (o.type === "duration") return `Durée invalide : \`${truncate(t, 30)}\`. Exemples : \`10m\`, \`2h\`, \`7j\`, \`1h30m\`.`;
  if (o.type === "choice") return `\`${truncate(t, 30)}\` n'est pas un choix valide pour **${o.name}**.\nChoix possibles : ${o.choices.map(c => `\`${c}\``).join(" · ")}`;
  if (o.type === "int") return `**${o.name}** doit être un nombre entier.`;
  return `Valeur invalide pour **${o.name}**.`;
}

async function parsePrefix(message, cmd, raw) {
  const out = {};
  let rest = raw.trim();
  // Retire le premier mot (ou groupe entre guillemets) de `rest`.
  const shift = () => {
    const m = rest.match(/^("[^"]*"|'[^']*'|«[^»]*»|\S+)\s*/);
    return m ? { token: /^["'«]/.test(m[1]) && m[1].length > 1 && /["'»]$/.test(m[1]) ? m[1].slice(1, -1).trim() : m[1], next: rest.slice(m[0].length) } : null;
  };
  const opts = cmd.options.filter(o => o.type !== "attachment");
  let skipped = null;
  for (let i = 0; i < opts.length; i++) {
    const o = opts[i];
    if (!rest) { if (o.required) fail(`Il manque un argument : **${o.name}** (${o.desc.toLowerCase()}).`); continue; }
    if (o.type === "text") { out[o.name] = rest.replace(/^"([^"]*)"$/, "$1"); rest = ""; continue; }
    const last = i === opts.length - 1;
    // Le dernier argument peut contenir des espaces sans guillemets (« +addrole @Bob VIP Gold »).
    if (last && /\s/.test(rest) && ["role", "channel", "member", "user", "string", "target"].includes(o.type)) {
      const v = await convert(message.guild, o, rest.replace(/^"([^"]*)"$/, "$1"));
      if (v !== undefined) { out[o.name] = v; rest = ""; continue; }
    }
    const { token, next } = shift();
    const v = await convert(message.guild, o, token);
    if (v === undefined) {
      if (o.required) fail(badValue(o, token));
      skipped ||= { o, token };
      continue; // facultatif : on essaie l'option suivante
    }
    skipped = null;
    out[o.name] = v; rest = next;
  }
  if (rest) fail(skipped ? badValue(skipped.o, skipped.token) : `Argument en trop : \`${truncate(rest, 60)}\`.`);
  const att = cmd.options.find(o => o.type === "attachment");
  if (att) out[att.name] = message.attachments.first() || null;
  return out;
}

const body = p => typeof p === "string" ? { content: p } : typeof p?.toJSON === "function" ? { embeds: [p] } : { ...p };

function makeContext({ source, cmd, cfg, prefix, usedName }) {
  const guild = source.guild;
  const ctx = {
    client: source.client, guild, channel: source.channel, member: source.member, user: source.author,
    cfg, cmd, prefix, source, usedName,
    get level() { return perms.levelOf(source.member); },
    save: () => store.save(guild.id),
    card: o => ui.card(guild, o),
    async reply(p) {
      const payload = { allowedMentions: { parse: [], repliedUser: false }, ...body(p) };
      return source.reply({ ...payload, failIfNotExists: false });
    },
    ok: text => ctx.reply(ui.ok(guild, text)),
    warn: text => ctx.reply(ui.warn(guild, text)),
    fail,
    // Demande une confirmation par bouton. Renvoie true / false.
    async confirm(text, { label = "Confirmer", danger = true } = {}) {
      const msg = await ctx.reply({
        embeds: [ui.card(guild, { color: danger ? ui.C.error : undefined, title: "Confirmation", desc: text, footer: "Expire dans 60 s", time: false })],
        components: [ui.row(ui.button("_yes", label, danger ? "red" : "green"), ui.button("_no", "Annuler"))],
      });
      const click = await msg.awaitMessageComponent({ time: 60e3, filter: c => c.user.id === ctx.user.id || (c.reply({ content: "Seul l'auteur de la commande peut répondre.", flags: MessageFlags.Ephemeral }).catch(() => {}), false) }).catch(() => null);
      const yes = click?.customId === "_yes";
      const done = { embeds: [yes ? ui.card(guild, { desc: "⏳  C'est parti…", time: false }) : ui.card(guild, { color: ui.C.grey, desc: "Action annulée.", time: false })], components: [] };
      await (click ? click.update(done) : msg.edit(done)).catch(() => {});
      return yes;
    },
    // Vérifie le droit d'utiliser une autre commande (panneaux qui en regroupent plusieurs).
    allow(name) { checkAccess({ member: ctx.member, channel: source.channel, cfg, cmd: require("./registry").resolve(name) }, false); },
    // Lance une autre commande au nom du même membre, avec les mêmes contrôles.
    async run(name, args = {}) {
      ctx.allow(name);
      const other = require("./registry").resolve(name), sub = makeContext({ source, cmd: other, cfg, prefix, usedName: name });
      sub.member = ctx.member;
      return other.run(sub, args);
    },
    // Pages navigables. `pages` : tableau d'embeds, ou de { embed, files } pour une page avec image.
    async pages(list) {
      const pages = list.map(p => (p.embed ? p : { embed: p, files: [] }));
      if (pages.length === 1) return ctx.reply({ embeds: [pages[0].embed], files: pages[0].files });
      let n = 0;
      const view = off => ({ embeds: [pages[n].embed], files: pages[n].files, components: [ui.row(ui.button("_prev", "", "grey", "◀️", off || n === 0), ui.button("_page", `${n + 1} / ${pages.length}`, "grey", undefined, true), ui.button("_next", "", "grey", "▶️", off || n === pages.length - 1))] });
      const msg = await ctx.reply(view());
      const col = msg.createMessageComponentCollector({ time: 180e3 });
      col.on("collect", c => {
        if (c.user.id !== ctx.user.id) return c.reply({ content: "Ce menu ne t'appartient pas.", flags: MessageFlags.Ephemeral }).catch(() => {});
        n = Math.min(pages.length - 1, Math.max(0, n + (c.customId === "_next" ? 1 : -1)));
        c.update(view()).catch(() => {});
      });
      col.on("end", () => msg.edit({ components: view(true).components }).catch(() => {}));
      return msg;
    },
    // Panneau interactif : render() renvoie le message, on(interaction) réagit puis le panneau se redessine.
    async panel(render, on, time = 600e3) {
      const msg = await ctx.reply(render());
      const col = msg.createMessageComponentCollector({ time });
      const refresh = () => msg.edit(render()).catch(() => {});
      col.on("collect", async c => {
        if (c.user.id !== ctx.user.id) return c.reply({ content: "Ce panneau ne t'appartient pas.", flags: MessageFlags.Ephemeral }).catch(() => {});
        try {
          const r = await on(c, { refresh, stop: () => col.stop("done") });
          if (!c.replied && !c.deferred) { await c.update(r === "stop" ? { components: [] } : render()); if (r === "stop") col.stop("done"); }
          else if (!col.ended) await refresh();
        } catch (e) { await replyError(c, guild, e); }
      });
      col.on("end", (_, why) => { if (why !== "messageDelete") msg.edit({ components: [] }).catch(() => {}); });
      return msg;
    },
  };
  return ctx;
}

// Ouvre une fenêtre de saisie et attend la réponse. Renvoie { champ: valeur } ou null.
async function askModal(interaction, title, inputs) {
  const id = `_m${interaction.id}`;
  await interaction.showModal(ui.modal(id, title, inputs));
  const sub = await interaction.awaitModalSubmit({ time: 600e3, filter: m => m.customId === id }).catch(() => null);
  if (!sub) return null;
  await sub.deferUpdate().catch(() => {});
  // showModal compte comme une réponse : le panneau sait ainsi qu'il doit se redessiner lui-même.
  return Object.fromEntries(inputs.map(x => [x.id, sub.fields.getTextInputValue(x.id).trim()]));
}

function explain(e) {
  if (e instanceof UserError) return e.message;
  if (e instanceof DiscordAPIError) {
    const known = {
      50013: "Il me manque une permission, ou mon rôle est trop bas pour faire ça.", 50001: "Je n'ai pas accès à ce salon.",
      50035: "Discord a refusé une des valeurs saisies (trop longue ou invalide).", 10003: "Ce salon n'existe plus.", 10008: "Ce message n'existe plus.",
      10011: "Ce rôle n'existe plus.", 10026: "Cette personne n'est pas bannie.", 30013: "Limite de salons atteinte (500).", 30005: "Limite de rôles atteinte (250).", 50007: "Cette personne n'accepte pas les messages privés.",
      30008: "Le serveur n'a plus de place pour un nouvel emoji.",
    };
    if (known[e.code]) return known[e.code];
  }
  console.error("[erreur]", e);
  return "Une erreur inattendue s'est produite. Elle est notée dans la console du bot.";
}

async function replyError(i, guild, e) {
  const p = { embeds: [ui.err(guild, explain(e))], flags: MessageFlags.Ephemeral };
  await (i.replied || i.deferred ? i.followUp(p) : i.reply(p)).catch(() => {});
}

const cooldowns = new Map();
function checkAccess({ member, channel, cfg, cmd }, cooldown = true) {
  const lvl = perms.levelOf(member), need = perms.cmdLevel(cfg, cmd);
  if (cfg.disabled.includes(cmd.name) && lvl < 4) fail("Cette commande est désactivée sur ce serveur.");
  if (lvl < need) fail(`Cette commande demande **${perms.LEVELS[need].emoji} ${perms.LEVELS[need].name}**.`);
  if (lvl === 0 && cfg.private) fail("Ce bot est réservé aux membres autorisés par le staff.");
  if (lvl === 0 && cfg.publicOff.includes(channel.id)) fail("Les commandes publiques sont fermées dans ce salon.");
  if (cmd.bot?.length) {
    const missing = cmd.bot.filter(p => !member.guild.members.me.permissions.has(p));
    if (missing.length) fail(`Il me manque la permission **${perms.permNames(missing).join("**, **")}**.`);
  }
  if (!cooldown) return;
  const key = `${member.id}:${cmd.name}`, wait = (cooldowns.get(key) || 0) - Date.now();
  if (wait > 0 && lvl < 3) fail(`Doucement ! Réessaie dans **${fmtDuration(Math.max(1000, wait))}**.`);
  cooldowns.set(key, Date.now() + (cmd.cooldown || 2) * 1000);
  if (cooldowns.size > 5000) for (const [k, t] of cooldowns) if (t < Date.now()) cooldowns.delete(k);
}

async function onMessage(message) {
  const { guild } = message;
  if (!guild || message.author.bot || message.webhookId) return false;
  const registry = require("./registry");
  const cfg = store.guild(guild.id);
  const mention = message.content.match(new RegExp(`^<@!?${message.client.user.id}>\\s*`));
  const prefix = message.content.startsWith(cfg.prefix) ? cfg.prefix : mention?.[0];
  if (!prefix) return false;
  const text = message.content.slice(prefix.length);
  if (mention && !text.trim()) {
    await message.reply({ embeds: [ui.card(guild, { desc: `👋  Mon préfixe ici est \`${cfg.prefix}\`. Tape \`${cfg.prefix}help\` pour voir ce que je sais faire.`, time: false })] }).catch(() => {});
    return true;
  }
  const m = text.match(/^(\S+)\s*([\s\S]*)$/);
  if (!m) return false;
  const name = m[1].toLowerCase();
  const cmd = registry.resolve(cfg.alias[name] || name);
  const member = message.member || await guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return false;
  if (!cmd) {
    if (Object.hasOwn(cfg.custom, name)) {
      const { render } = require("../features/welcome");
      await message.channel.send({ content: truncate(render(cfg.custom[name], member), 2000), allowedMentions: { users: [member.id] } }).catch(() => {});
      return true;
    }
    const near = /^[a-z]/i.test(name) ? registry.suggest(name) : [];
    if (!near.length) return false; // « +1 », « +++ »… : on ne répond pas
    const sent = await message.reply({ embeds: [ui.err(guild, `Commande inconnue. Tu voulais dire ${near.map(c => `\`${cfg.prefix}${c.name}\``).join(" ou ")} ?`)], allowedMentions: { parse: [] } }).catch(() => null);
    if (sent) setTimeout(() => sent.delete().catch(() => {}), 8000).unref();
    return true;
  }
  const ctx = makeContext({ source: message, cmd, cfg, prefix: cfg.prefix, usedName: name });
  ctx.member = member;
  let parsed = false;
  try {
    checkAccess({ member, channel: message.channel, cfg, cmd });
    const args = await parsePrefix(message, cmd, m[2]);
    parsed = true;
    await cmd.run(ctx, args);
  } catch (e) {
    const embed = ui.err(guild, explain(e));
    if (!parsed && e instanceof UserError && /argument|valide|introuvable|choix|entier|compris/i.test(e.message)) {
      embed.addFields({ name: "Utilisation", value: `\`${registry.usage(cfg.prefix, cmd)}\`` + (cmd.examples[0] ? `\nExemple : \`${cfg.prefix}${cmd.examples[0]}\`` : "") });
    }
    await message.reply({ embeds: [embed], allowedMentions: { parse: [] }, failIfNotExists: false }).catch(() => message.channel.send({ embeds: [embed] }).catch(() => {}));
  }
  return true;
}

// Boutons et menus permanents : chaque module enregistre son préfixe d'identifiant.
const components = new Map();
const onComponent = (key, fn) => components.set(key, fn);

async function onInteraction(i) {
  if (!i.isMessageComponent() && !i.isModalSubmit()) return;
  if (i.customId.startsWith("_")) return; // géré par un collecteur
  const [key, ...args] = i.customId.split(":");
  const fn = components.get(key);
  try {
    if (!fn) {
      const old = /^(verify_accept|ticket_|role_toggle)/.test(i.customId);
      if (old) fail("Ce panneau vient de l'ancienne version du bot. Le staff doit le republier (`+verification`, `+ticket-setup`, `+rolemenu`).");
      return;
    }
    await fn(i, args);
  } catch (e) { await replyError(i, i.guild, e); }
}

module.exports = { UserError, fail, find, onMessage, onInteraction, onComponent, askModal, replyError, explain, makeContext, parsePrefix, tokenize };
