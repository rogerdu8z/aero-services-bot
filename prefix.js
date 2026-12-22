// Aero Services — routeur des commandes à préfixe (+) style CrowBot.
const { Events, PermissionFlagsBits: P } = require("discord.js");
const ui = require("./ui");
const help = require("./help");
const registry = require("./commands");
const { tokenize, truncate } = require("./util");

let lastPrefix = "+";

// --- Snipe : dernier message supprimé par salon (les messages des bots sont ignorés).
const snipes = new Map();

async function rememberDeleted(message) {
  if (!message || message.author?.bot) return;
  const channelId = message.channelId || message.channel?.id;
  if (!channelId) return;
  let msg = message;
  if (msg.partial) msg = await msg.fetch().catch(() => null);
  if (!msg) return;
  const attachments = [...(msg.attachments?.values?.() || [])];
  const image = attachments.find(a => String(a.contentType || "").startsWith("image/"))?.url || null;
  snipes.set(channelId, {
    content: msg.content || "",
    authorId: msg.author?.id || null,
    authorTag: msg.author?.tag || msg.author?.username || "Inconnu",
    authorAvatar: msg.author?.displayAvatarURL?.({ size: 64 }) || null,
    attachments: attachments.map(a => a.url),
    image,
    deletedAt: Date.now(),
  });
}

function installSnipe(client) {
  client.on(Events.MessageDelete, message => { rememberDeleted(message).catch(() => {}); });
  client.on(Events.MessageBulkDelete, messages => {
    if (!messages || !messages.size) return;
    const latest = [...messages.values()].sort((a, b) => (a.createdTimestamp || 0) - (b.createdTimestamp || 0)).pop();
    rememberDeleted(latest).catch(() => {});
  });
}

const getSnipe = channelId => snipes.get(channelId) || null;

// --- Résolution des arguments (mention, ID, pseudo, nom de salon/rôle).
const mentionId = (token, marker) => {
  const text = String(token || "");
  const m = text.match(new RegExp("^<" + marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "!?(\\d{17,20})>$"));
  if (m) return m[1];
  return /^\d{17,20}$/.test(text) ? text : null;
};

async function resolveMember(guild, token) {
  if (!token) return null;
  const id = mentionId(token, "@");
  if (id) return guild.members.fetch(id).catch(() => null);
  const q = String(token).replace(/^@/, "").toLowerCase();
  if (!q) return null;
  const matches = m => [m.user.username, m.user.globalName, m.displayName, m.nickname]
    .filter(Boolean).some(v => v.toLowerCase() === q);
  const cached = guild.members.cache.find(matches);
  if (cached) return cached;
  try {
    const found = await guild.members.fetch({ query: q, limit: 10 });
    return found.find(matches) || (found.size === 1 ? found.first() : null);
  } catch {
    return null;
  }
}

async function resolveUser(client, guild, token) {
  if (!token) return null;
  const id = mentionId(token, "@");
  if (id) return client.users.fetch(id).catch(() => null);
  const member = await resolveMember(guild, token);
  return member ? member.user : null;
}

// Normalise un nom de rôle : minuscules, sans emoji ni ponctuation (« 🛠️ Staff » → « staff »).
const roleSlug = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

async function resolveRole(guild, token) {
  if (!token) return null;
  const id = mentionId(token, "@&");
  if (id) return guild.roles.cache.get(id) || await guild.roles.fetch(id).catch(() => null);
  const raw = String(token).trim().replace(/^@&?/, "").toLowerCase();
  const exact = guild.roles.cache.find(r => r.id === String(token).trim() || r.name.toLowerCase() === raw);
  if (exact) return exact;
  const q = roleSlug(raw);
  if (!q) return null;
  return guild.roles.cache.find(r => roleSlug(r.name) === q) || null;
}

async function resolveChannel(guild, token) {
  if (!token) return null;
  const id = mentionId(token, "#");
  if (id) return guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
  const q = String(token).replace(/^#/, "").toLowerCase();
  return guild.channels.cache.find(c => c.name.toLowerCase() === q || c.id === token) || null;
}

function isOwnerMember(member, guild, ids) {
  if (!member || !guild) return false;
  if (member.id === guild.ownerId) return true;
  if (ids?.owner && member.roles?.cache?.has(ids.owner)) return true;
  return member.permissions?.has?.(P.Administrator) === true;
}

function normalizePayload(payload) {
  if (payload && typeof payload.toJSON === "function") return { embeds: [payload] };
  return { ...(payload || {}) };
}

function describeError(error) {
  if (error?.code === 50013 || error?.status === 403) return "Permissions insuffisantes : le bot n'a pas accès à cette action.";
  if (error?.code === 50035) return "Requête refusée par Discord (valeur invalide).";
  if (error?.code === 10003 || error?.code === 10013) return "Salon, membre ou rôle introuvable (il a peut-être été supprimé).";
  if (error?.code === 50001) return "Accès refusé : le bot ne voit pas ce salon.";
  return "Erreur interne, réessaie ou prévient le staff technique.";
}

function createContext({ message, host, cfg, prefix, cmd, usedName, raw, args, ids, owner }) {
  const ctx = {
    client: message.client,
    message,
    guild: message.guild,
    channel: message.channel,
    member: message.member,
    author: message.author,
    prefix, cfg, host, ids, owner, registry,
    command: cmd, usedName, raw, args,

    async reply(payload, opts = {}) {
      const body = normalizePayload(payload);
      if (opts.allowMentions) body.allowedMentions = { parse: ["users"] };
      else if (!("allowedMentions" in body)) body.allowedMentions = { parse: [] };
      const sent = await ctx.channel.send(body);
      if (opts.ttl > 0) setTimeout(() => sent.delete().catch(() => {}), opts.ttl * 1000);
      return sent;
    },
    async ok(title, description, fields, opts = {}) {
      return ctx.reply(ui.success(title, description, fields), { ttl: 10, ...opts });
    },
    async fail(text, opts = {}) {
      const fields = [];
      if (cmd.usage !== undefined) fields.push({ name: "Utilisation", value: "`" + help.usageLine(prefix, cmd) + "`" });
      if (cmd.examples?.length) fields.push({ name: "Exemple", value: "`" + cmd.examples[0].replace(/\{p\}/g, prefix) + "`" });
      return ctx.reply(ui.error("Commande incorrecte", text, fields), { ttl: 8, ...opts });
    },
    async deny(text) {
      return ctx.reply(ui.error("Accès refusé", text), { ttl: 8 });
    },
    async error(title, text) {
      return ctx.reply(ui.error(title, text), { ttl: 10 });
    },
    resolveMember: token => resolveMember(ctx.guild, token),
    resolveUser: token => resolveUser(ctx.client, ctx.guild, token),
    resolveRole: token => resolveRole(ctx.guild, token),
    resolveChannel: token => resolveChannel(ctx.guild, token),
    openHelp: keyword => openHelp(ctx, keyword),
    openHelpAll: () => openHelpAll(ctx),
  };
  return ctx;
}

async function openHelp(ctx, keyword) {
  const ownerId = ctx.author.id;
  if (!keyword) {
    return ctx.reply(help.homePayload(registry, ctx.prefix, ctx.client.user, ownerId));
  }
  const clean = String(keyword).toLowerCase().replace(/^[^a-z0-9]+/, "").trim();
  const found = registry.resolve(clean);
  if (found) return ctx.reply(help.commandPayload(registry, ctx.prefix, ctx.client.user, ownerId, found));
  const suggestions = registry.suggest(clean, 3);
  if (suggestions.length) {
    return ctx.fail("Commande inconnue : `" + truncate(clean, 40) + "`.\nTu voulais dire : " +
      suggestions.map(s => "**" + ctx.prefix + s.name + "**").join(" · ") + ".");
  }
  return ctx.fail("Commande inconnue : `" + truncate(clean, 40) + "`. Tape `" + ctx.prefix + "help` pour ouvrir le centre d'aide.");
}

async function openHelpAll(ctx) {
  const isStaffViewer = ctx.owner || ctx.host.isStaff(ctx.member);
  return ctx.reply(help.helpAllPayload(registry, ctx.prefix, ctx.client.user, ctx.author.id, isStaffViewer));
}

async function handlePrefixMessage(message, host) {
  if (!message || !message.guild || !message.author || message.author.bot || message.webhookId) return;
  const cfg = host.getCfg() || {};
  const prefix = typeof cfg.prefix === "string" && cfg.prefix ? cfg.prefix : "+";
  lastPrefix = prefix;
  const content = message.content || "";
  if (!content.startsWith(prefix)) return;
  const body = content.slice(prefix.length);
  if (!body || /^\s/.test(body)) return; // le préfixe doit être collé au nom de la commande
  const m = body.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!m) return;
  const rawName = m[1].toLowerCase();
  const rawArgs = (m[2] || "").trim();

  const cmd = registry.resolve(rawName);
  if (!cmd) {
    const suggestions = registry.suggest(rawName, 2);
    if (!suggestions.length) return; // "+1", "+lol"… : on ignore sans bruit
    message.delete().catch(() => {});
    const sent = await message.channel.send({
      embeds: [ui.error("Commande inconnue",
        `\`${prefix}${truncate(rawName, 40)}\` n'existe pas.\nTu voulais dire : ${suggestions.map(s => "**" + prefix + s.name + "**").join(" · ")}.\nTape \`${prefix}help\` pour l'aide.`)],
      allowedMentions: { parse: [] },
    }).catch(() => null);
    if (sent) setTimeout(() => sent.delete().catch(() => {}), 8000);
    return;
  }

  message.delete().catch(() => {});

  const ids = host.getIds() || {};
  const owner = isOwnerMember(message.member, message.guild, ids);
  const args = tokenize(rawArgs);
  const ctx = createContext({ message, host, cfg, prefix, cmd, usedName: rawName, raw: rawArgs, args, ids, owner });

  try {
    if (cmd.level === "owner" && !owner) return await ctx.deny("Commande réservée à l'Owner du serveur.");
    if (cmd.level === "staff" && !host.isStaff(message.member)) return await ctx.deny("Commande réservée au staff.");
    if (cmd.requirePerm && !owner && !message.member.permissions.has(cmd.requirePerm)) {
      return await ctx.deny(`Il te faut la permission **${cmd.permLabel || "requise"}** pour cette commande.`);
    }
    await cmd.run(ctx);
  } catch (error) {
    console.error(`commande ${prefix}${cmd.name}:`, error);
    const sent = await ctx.reply(ui.error("Erreur", describeError(error)), { ttl: 8 }).catch(() => null);
    if (!sent) await message.channel.send({ embeds: [ui.error("Erreur", describeError(error))] }).catch(() => {});
  }
}

// Interactions du centre d'aide (menu déroulant, boutons). Renvoie true si l'interaction est traitée.
async function handleHelpComponent(i, host) {
  if (!i.customId || !i.customId.startsWith("help:")) return false;
  const parts = i.customId.split(":");
  const action = parts[1];
  const ownerId = parts[2];
  if (!ownerId || i.user.id !== ownerId) {
    await i.reply({ content: `Ce menu d'aide ne t'appartient pas — tape \`${lastPrefix}help\` pour ouvrir le tien.`, ephemeral: true }).catch(() => {});
    return true;
  }
  try {
    if (action === "close") {
      await i.deferUpdate().catch(() => {});
      await i.message.delete().catch(() => {});
      return true;
    }
    const botUser = i.client.user;
    let payload;
    if (action === "home") {
      payload = help.homePayload(registry, lastPrefix, botUser, ownerId);
    } else if (action === "select") {
      payload = help.categoryPayload(registry, lastPrefix, botUser, ownerId, i.values?.[0] || help.CATEGORIES[0].key, 0);
    } else if (action === "nav") {
      payload = help.categoryPayload(registry, lastPrefix, botUser, ownerId, parts[3] || help.CATEGORIES[0].key, Number(parts[4]) || 0);
    } else if (action === "cmd") {
      const cmd = registry.resolve(parts[3]);
      payload = cmd
        ? help.commandPayload(registry, lastPrefix, botUser, ownerId, cmd)
        : help.homePayload(registry, lastPrefix, botUser, ownerId);
    } else if (action === "all") {
      const isStaffViewer = !!host?.isStaff?.(i.member);
      payload = help.helpAllPayload(registry, lastPrefix, botUser, ownerId, isStaffViewer);
    } else {
      return false;
    }
    await i.update(payload);
    return true;
  } catch (error) {
    console.error("interaction aide:", error);
    if (!i.replied && !i.deferred) {
      await i.reply({ content: "Erreur interne, réessaie.", ephemeral: true }).catch(() => {});
    }
    return true;
  }
}

module.exports = {
  installSnipe,
  getSnipe,
  handlePrefixMessage,
  handleHelpComponent,
  registry,
};
