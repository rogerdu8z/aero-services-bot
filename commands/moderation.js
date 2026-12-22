// Aero Services — commandes de modération (préfixe +).
const { PermissionFlagsBits: P } = require("discord.js");
const ui = require("../ui");
const mod = require("../moderation");
const { parseDuration, fmtDuration, truncate } = require("../util");

const TYPE_META = {
  warn: { emoji: "⚠️", label: "Avertissement" },
  timeout: { emoji: "⏱️", label: "Timeout" },
  untimeout: { emoji: "🔓", label: "Fin de timeout" },
  kick: { emoji: "👢", label: "Expulsion" },
  ban: { emoji: "🔨", label: "Bannissement" },
  unban: { emoji: "♻️", label: "Débannissement" },
  clearwarns: { emoji: "🧹", label: "Avertissements effacés" },
};

const MAX_TIMEOUT = 28 * 86400000;

function reasonFrom(args, from, fallback = "Aucune raison indiquée.") {
  return args.slice(from).join(" ").trim() || fallback;
}

// Renvoie la raison pour laquelle le staff ne peut pas sanctionner la cible, ou null.
function moderationProblem(ctx, target) {
  if (target.id === ctx.author.id) return "Tu ne peux pas te modérer toi-même.";
  if (target.id === ctx.client.user.id) return "Je ne peux pas me modérer moi-même.";
  if (target.id === ctx.guild.ownerId) return "Le propriétaire du serveur ne peut pas être modéré.";
  if (ctx.author.id !== ctx.guild.ownerId &&
      target.roles.highest.comparePositionTo(ctx.member.roles.highest) >= 0) {
    return "Ce membre a un rôle égal ou supérieur au tien.";
  }
  return null;
}

function sanctionsEmbed(user, list, { history = false } = {}) {
  const lines = list.slice(-10).reverse().map((entry, index) => {
    const meta = TYPE_META[entry.type] || { emoji: "•", label: entry.type || "Sanction" };
    const when = `<t:${Math.floor((entry.timestamp || Date.now()) / 1000)}:d>`;
    const by = entry.moderatorId ? `<@${entry.moderatorId}>` : "auto";
    const badge = history ? meta.emoji + " " + meta.label : "⚠️ Avertissement";
    const extra = entry.durationMs ? ` · ${fmtDuration(entry.durationMs)}` : "";
    return `**${index + 1}.** ${badge}${extra} · ${when} · ${by}\n> ${truncate(entry.reason || "Aucune raison", 180)}`;
  });
  const title = (history ? "📋 Sanctions de " : "⚠️ Avertissements de ") + user.tag;
  const total = `Total : **${list.length}**` + (list.length > 10 ? " · 10 plus récentes" : "");
  return ui.card({
    color: history ? ui.COLORS.moderation : ui.COLORS.warning,
    title,
    description: `${total}\n\n${lines.join("\n\n")}`,
    thumbnail: user.displayAvatarURL({ size: 128 }),
    footer: ui.BRAND + " • historique de modération",
  });
}

async function targetUser(ctx, token) {
  if (!token) return { error: "Indique un membre (mention, pseudo ou ID)." };
  const member = await ctx.resolveMember(token);
  if (member) return { member, user: member.user };
  const user = await ctx.resolveUser(token);
  if (user) return { member: null, user };
  return { error: `Membre introuvable : \`${truncate(token, 40)}\`.` };
}

const log = (ctx, title, description, color = ui.COLORS.moderation) =>
  ctx.host.logTo(ctx.guild, { embeds: [ui.card({ color, title, description })] });

module.exports = [
  {
    name: "avertir",
    aliases: ["warn"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageMessages,
    usage: "<membre> [raison]",
    description: "Avertir un membre, garder une trace et le prévenir en message privé.",
    examples: ["{p}avertir @Jean spam dans le salon", "{p}warn @Jean \"pub pour un autre serveur\""],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre à avertir.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      const problem = moderationProblem(ctx, target);
      if (problem) return ctx.deny(problem);
      const reason = reasonFrom(ctx.args, 1);
      const total = mod.addWarning(ctx.guild.id, target.id, { reason, moderatorId: ctx.author.id, timestamp: Date.now() });
      mod.recordSanction(ctx.guild.id, target.id, { type: "warn", reason, moderatorId: ctx.author.id });
      await target.send(`Tu as reçu un avertissement sur **${ctx.guild.name}**. Motif : ${reason}`).catch(() => {});
      await log(ctx, "⚠️ Avertissement", `<@${target.id}> averti par <@${ctx.author.id}>\nMotif : ${reason}\nTotal : **${total}**`);
      return ctx.ok("Avertissement enregistré", `<@${target.id}> a été averti.\nMotif : ${reason}\nTotal : **${total}**`, null, { allowMentions: true });
    },
  },
  {
    name: "avertissements",
    aliases: ["warns"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageMessages,
    usage: "<membre>",
    description: "Afficher les avertissements d'un membre (10 plus récents).",
    examples: ["{p}avertissements @Jean"],
    async run(ctx) {
      const { user, error } = await targetUser(ctx, ctx.args[0]);
      if (error) return ctx.fail(error);
      const list = mod.warningsFor(ctx.guild.id, user.id);
      if (!list.length) return ctx.reply(ui.info("Avertissements", `<@${user.id}> n'a aucun avertissement enregistré.`), { ttl: 10 });
      return ctx.reply({ embeds: [sanctionsEmbed(user, list.map(w => ({ ...w, type: "warn" })), { history: false })] });
    },
  },
  {
    name: "sanctions",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageMessages,
    usage: "<membre>",
    description: "Afficher l'historique complet des sanctions d'un membre (avertissements, timeouts, kicks, bans).",
    examples: ["{p}sanctions @Jean"],
    async run(ctx) {
      const { user, error } = await targetUser(ctx, ctx.args[0]);
      if (error) return ctx.fail(error);
      let list = mod.historyFor(ctx.guild.id, user.id);
      if (!list.length) list = mod.warningsFor(ctx.guild.id, user.id).map(w => ({ ...w, type: "warn" }));
      if (!list.length) return ctx.reply(ui.info("Sanctions", `<@${user.id}> n'a aucune sanction enregistrée.`), { ttl: 10 });
      return ctx.reply({ embeds: [sanctionsEmbed(user, list, { history: true })] });
    },
  },
  {
    name: "effacer-avertissements",
    aliases: ["clearwarns"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageMessages,
    usage: "<membre>",
    description: "Effacer tous les avertissements d'un membre.",
    examples: ["{p}effacer-avertissements @Jean"],
    async run(ctx) {
      const { member, user, error } = await targetUser(ctx, ctx.args[0]);
      if (error) return ctx.fail(error);
      if (member) {
        const problem = moderationProblem(ctx, member);
        if (problem) return ctx.deny(problem);
      }
      const count = mod.clearWarnings(ctx.guild.id, user.id);
      await log(ctx, "🧹 Avertissements effacés", `${count} avertissement(s) effacé(s) pour <@${user.id}> par <@${ctx.author.id}>.`, ui.COLORS.info);
      return ctx.ok("Avertissements effacés", `${count} avertissement(s) effacé(s) pour <@${user.id}>.`, null, { allowMentions: true });
    },
  },
  {
    name: "timeout",
    aliases: ["tempmute", "mute"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ModerateMembers,
    usage: "<membre> <durée> [raison]",
    description: "Rendre un membre muet temporairement (timeout Discord, 28 jours max). `+mute @membre raison` = 28 jours.",
    examples: ["{p}timeout @Jean 1h spam", "{p}timeout @Jean 2h30m flood", "{p}mute @Jean comportement toxique"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre à rendre muet.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      const problem = moderationProblem(ctx, target);
      if (problem) return ctx.deny(problem);
      if (!target.moderatable) return ctx.deny("Je ne peux pas appliquer un timeout à ce membre (hiérarchie des rôles ou permissions).");
      let durationMs = parseDuration(ctx.args[1], { defaultUnit: "m" });
      let reasonStart = 2;
      if (durationMs == null && (ctx.usedName === "mute" || ctx.usedName === "tempmute")) {
        durationMs = MAX_TIMEOUT;
        reasonStart = 1;
      }
      if (durationMs == null) return ctx.fail("Durée invalide. Exemples : `10m`, `1h`, `2h30m`, `7j`.");
      if (durationMs < 60000) return ctx.fail("La durée minimale est de 1 minute.");
      if (durationMs > MAX_TIMEOUT) return ctx.fail("Discord limite le timeout à 28 jours.");
      const reason = reasonFrom(ctx.args, reasonStart);
      await target.timeout(durationMs, `${reason} (${ctx.author.tag})`);
      mod.recordSanction(ctx.guild.id, target.id, { type: "timeout", reason, moderatorId: ctx.author.id, durationMs });
      const until = Math.floor((Date.now() + durationMs) / 1000);
      await log(ctx, "⏱️ Timeout", `<@${target.id}> muet pour ${fmtDuration(durationMs)} par <@${ctx.author.id}>\nMotif : ${reason}`);
      return ctx.ok("Timeout appliqué", `<@${target.id}> est muet pour **${fmtDuration(durationMs)}** (jusqu'à <t:${until}:f>).\nMotif : ${reason}`, null, { allowMentions: true });
    },
  },
  {
    name: "untimeout",
    aliases: ["unmute"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ModerateMembers,
    usage: "<membre> [raison]",
    description: "Retirer le timeout d'un membre.",
    examples: ["{p}untimeout @Jean", "{p}unmute @Jean excuse acceptée"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      const problem = moderationProblem(ctx, target);
      if (problem) return ctx.deny(problem);
      if (!target.moderatable) return ctx.deny("Je ne peux pas retirer le timeout de ce membre (hiérarchie des rôles ou permissions).");
      const reason = reasonFrom(ctx.args, 1);
      await target.timeout(null, `${reason} (${ctx.author.tag})`);
      mod.recordSanction(ctx.guild.id, target.id, { type: "untimeout", reason, moderatorId: ctx.author.id });
      await log(ctx, "🔓 Fin de timeout", `<@${target.id}> n'est plus muet (par <@${ctx.author.id}>)\nMotif : ${reason}`, ui.COLORS.info);
      return ctx.ok("Timeout retiré", `<@${target.id}> peut de nouveau parler.\nMotif : ${reason}`, null, { allowMentions: true });
    },
  },
  {
    name: "kick",
    category: "moderation",
    level: "staff",
    requirePerm: P.KickMembers,
    usage: "<membre> [raison]",
    description: "Expulser un membre du serveur.",
    examples: ["{p}kick @Jean comportement toxique"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre à expulser.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      const problem = moderationProblem(ctx, target);
      if (problem) return ctx.deny(problem);
      if (!target.kickable) return ctx.deny("Je ne peux pas expulser ce membre (hiérarchie des rôles ou permissions).");
      const reason = reasonFrom(ctx.args, 1);
      await target.kick(`${reason} (${ctx.author.tag})`);
      mod.recordSanction(ctx.guild.id, target.id, { type: "kick", reason, moderatorId: ctx.author.id });
      await log(ctx, "👢 Expulsion", `<@${target.id}> expulsé par <@${ctx.author.id}>\nMotif : ${reason}`);
      return ctx.ok("Membre expulsé", `<@${target.id}> a été expulsé.\nMotif : ${reason}`, null, { allowMentions: true });
    },
  },
  {
    name: "ban",
    category: "moderation",
    level: "staff",
    requirePerm: P.BanMembers,
    usage: "<membre> [raison]",
    description: "Bannir un membre (fonctionne aussi avec son ID s'il n'est plus sur le serveur).",
    examples: ["{p}ban @Jean arnaque", "{p}ban 123456789012345678 contournement de ban"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre à bannir.");
      const target = await targetUser(ctx, ctx.args[0]);
      if (target.error) return ctx.fail(target.error + " Pour un membre absent, donne son ID.");
      if (target.member) {
        const problem = moderationProblem(ctx, target.member);
        if (problem) return ctx.deny(problem);
        if (!target.member.bannable) return ctx.deny("Je ne peux pas bannir ce membre (hiérarchie des rôles ou permissions).");
      } else if (!ctx.guild.members.me.permissions.has(P.BanMembers)) {
        return ctx.deny("Il me manque la permission « Bannir des membres ».");
      }
      const reason = reasonFrom(ctx.args, 1);
      await ctx.guild.bans.create(target.user.id, { reason: `${reason} (${ctx.author.tag})` });
      mod.recordSanction(ctx.guild.id, target.user.id, { type: "ban", reason, moderatorId: ctx.author.id });
      await log(ctx, "🔨 Bannissement", `<@${target.user.id}> banni par <@${ctx.author.id}>\nMotif : ${reason}`);
      return ctx.ok("Membre banni", `<@${target.user.id}> a été banni.\nMotif : ${reason}`, null, { allowMentions: true });
    },
  },
  {
    name: "unban",
    category: "moderation",
    level: "staff",
    requirePerm: P.BanMembers,
    usage: "<id|pseudo> [raison]",
    description: "Débannir un membre avec son ID ou son pseudo (comme affiché dans `+banlist`).",
    examples: ["{p}unban 123456789012345678 erreur de ban"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique l'ID ou le pseudo du membre à débannir.");
      const token = ctx.args[0];
      const bans = await ctx.guild.bans.fetch();
      const q = token.replace(/^@/, "").toLowerCase();
      const ban = bans.get(token) || bans.find(b =>
        [b.user.username, b.user.tag, b.user.globalName].filter(Boolean).some(v => v.toLowerCase() === q));
      if (!ban) return ctx.fail("Aucun bannissement trouvé. Vérifie l'ID ou le pseudo avec `+banlist`.");
      const reason = reasonFrom(ctx.args, 1);
      await ctx.guild.bans.remove(ban.user.id, `${reason} (${ctx.author.tag})`);
      mod.recordSanction(ctx.guild.id, ban.user.id, { type: "unban", reason, moderatorId: ctx.author.id });
      await log(ctx, "♻️ Débannissement", `<@${ban.user.id}> débanni par <@${ctx.author.id}>\nMotif : ${reason}`, ui.COLORS.info);
      return ctx.ok("Membre débanni", `<@${ban.user.id}> n'est plus banni.\nMotif : ${reason}`, null, { allowMentions: true });
    },
  },
  {
    name: "banlist",
    aliases: ["bans"],
    category: "moderation",
    level: "staff",
    requirePerm: P.BanMembers,
    usage: "",
    description: "Lister les membres bannis du serveur.",
    examples: ["{p}banlist"],
    async run(ctx) {
      const bans = await ctx.guild.bans.fetch();
      if (!bans.size) return ctx.reply(ui.info("Bannissements", "Aucun membre banni actuellement."), { ttl: 10 });
      const list = [...bans.values()].slice(0, 20);
      const lines = list.map(b => `• <@${b.user.id}> \`${truncate(b.user.username, 24)}\`${b.reason ? " — " + truncate(b.reason, 80) : ""}`);
      if (bans.size > list.length) lines.push("", `… et **${bans.size - list.length}** autre(s).`);
      return ctx.reply({
        embeds: [ui.card({
          color: ui.COLORS.dark,
          title: `🔨 Bannissements · ${bans.size}`,
          description: lines.join("\n"),
          footer: `${ui.BRAND} • ${ctx.prefix}unban <id>`,
        })],
      });
    },
  },
  {
    name: "purge",
    aliases: ["clear"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageMessages,
    usage: "<nombre>",
    description: "Supprimer plusieurs messages récents du salon (1 à 100).",
    examples: ["{p}purge 50", "{p}clear 10"],
    async run(ctx) {
      const n = Number(ctx.args[0]);
      if (!Number.isInteger(n) || n < 1 || n > 100) return ctx.fail("Indique un nombre entre 1 et 100.");
      if (typeof ctx.channel.bulkDelete !== "function") return ctx.fail("Cette commande fonctionne seulement dans un salon textuel.");
      const deleted = await ctx.channel.bulkDelete(n, true);
      await log(ctx, "🧹 Purge", `${deleted.size} message(s) supprimé(s) dans <#${ctx.channel.id}> par <@${ctx.author.id}>.`, ui.COLORS.info);
      return ctx.ok("Purge", `**${deleted.size}** message(s) supprimé(s). Les messages de plus de 14 jours ne peuvent pas être supprimés en masse.`, null, { ttl: 8 });
    },
  },
  {
    name: "snipe",
    aliases: ["snip"],
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageMessages,
    usage: "",
    description: "Afficher le dernier message supprimé du salon.",
    examples: ["{p}snipe"],
    async run(ctx) {
      const entry = ctx.host.getSnipe(ctx.channel.id);
      if (!entry) return ctx.fail("Aucun message supprimé récemment dans ce salon.");
      const fields = [{ name: "Supprimé", value: `<t:${Math.floor(entry.deletedAt / 1000)}:R>`, inline: true }];
      if (entry.authorId) fields.push({ name: "Auteur", value: `<@${entry.authorId}>`, inline: true });
      if (entry.attachments?.length) fields.push({ name: "Pièces jointes", value: truncate(entry.attachments.join("\n"), 1000) });
      const embed = ui.card({
        color: ui.COLORS.neutral,
        author: { name: entry.authorTag || "Auteur inconnu", iconURL: entry.authorAvatar || undefined },
        title: "🔎 Dernier message supprimé",
        description: entry.content ? truncate(entry.content, 2000) : "*(message vide, embed ou pièce jointe seulement)*",
        fields,
        image: entry.image || undefined,
        footer: ui.BRAND + " • snipe",
      });
      return ctx.reply({ embeds: [embed] });
    },
  },
  {
    name: "lock",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageChannels,
    usage: "[salon]",
    description: "Refuser l'envoi à @everyone dans le salon (mémorise l'état précédent pour `+unlock`).",
    examples: ["{p}lock", "{p}lock #général"],
    async run(ctx) {
      const channel = ctx.args[0] ? await ctx.resolveChannel(ctx.args[0]) : ctx.channel;
      if (!channel) return ctx.fail("Salon introuvable.");
      if (typeof channel.permissionOverwrites?.edit !== "function") return ctx.fail("Ce salon ne supporte pas les permissions.");
      const state = mod.getLock(ctx.guild.id, channel.id);
      if (!state.saved) {
        const overwrite = channel.permissionOverwrites.cache.get(ctx.guild.id);
        const previous = overwrite?.deny.has(P.SendMessages) ? false : overwrite?.allow.has(P.SendMessages) ? true : null;
        mod.setLock(ctx.guild.id, channel.id, previous);
      }
      await channel.permissionOverwrites.edit(ctx.guild.id, { SendMessages: false }, `Verrouillage par ${ctx.author.tag}`);
      await log(ctx, "🔒 Salon verrouillé", `<#${channel.id}> par <@${ctx.author.id}>.`);
      return ctx.ok("Salon verrouillé", `Envoi refusé pour @everyone dans <#${channel.id}>. Les rôles qui autorisent explicitement l'envoi peuvent toujours écrire.\nRestaure avec \`${ctx.prefix}unlock\`.`);
    },
  },
  {
    name: "unlock",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageChannels,
    usage: "[salon]",
    description: "Restaurer l'état d'envoi précédent de @everyone (posé par `+lock`).",
    examples: ["{p}unlock", "{p}unlock #général"],
    async run(ctx) {
      const channel = ctx.args[0] ? await ctx.resolveChannel(ctx.args[0]) : ctx.channel;
      if (!channel) return ctx.fail("Salon introuvable.");
      if (typeof channel.permissionOverwrites?.edit !== "function") return ctx.fail("Ce salon ne supporte pas les permissions.");
      const state = mod.getLock(ctx.guild.id, channel.id);
      if (!state.saved) return ctx.fail("Aucun verrou posé par Aero n'est enregistré ici. Les permissions sont inchangées.");
      await channel.permissionOverwrites.edit(ctx.guild.id, { SendMessages: state.value }, `Déverrouillage par ${ctx.author.tag}`);
      mod.deleteLock(ctx.guild.id, channel.id);
      await log(ctx, "🔓 Salon déverrouillé", `<#${channel.id}> par <@${ctx.author.id}>.`, ui.COLORS.info);
      return ctx.ok("Salon déverrouillé", `Permissions d'envoi de @everyone restaurées dans <#${channel.id}>.`);
    },
  },
  {
    name: "hide",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageChannels,
    usage: "[salon]",
    description: "Masquer le salon pour @everyone (mémorise l'état précédent pour `+unhide`).",
    examples: ["{p}hide", "{p}hide #général"],
    async run(ctx) {
      const channel = ctx.args[0] ? await ctx.resolveChannel(ctx.args[0]) : ctx.channel;
      if (!channel) return ctx.fail("Salon introuvable.");
      if (typeof channel.permissionOverwrites?.edit !== "function") return ctx.fail("Ce salon ne supporte pas les permissions.");
      const state = mod.getHide(ctx.guild.id, channel.id);
      if (!state.saved) {
        const overwrite = channel.permissionOverwrites.cache?.get(ctx.guild.id);
        const previous = overwrite?.deny?.has?.(P.ViewChannel) ? false : overwrite?.allow?.has?.(P.ViewChannel) ? true : null;
        mod.setHide(ctx.guild.id, channel.id, previous);
      }
      await channel.permissionOverwrites.edit(ctx.guild.id, { ViewChannel: false }, `Masqué par ${ctx.author.tag}`);
      await log(ctx, "🙈 Salon masqué", `<#${channel.id}> par <@${ctx.author.id}>.`, ui.COLORS.info);
      return ctx.ok("Salon masqué", `<#${channel.id}> n'est plus visible par @everyone.\nRestaure avec \`${ctx.prefix}unhide\`.`);
    },
  },
  {
    name: "unhide",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageChannels,
    usage: "[salon]",
    description: "Restaurer l'état de visibilité précédent de @everyone (posé par `+hide`).",
    examples: ["{p}unhide", "{p}unhide #général"],
    async run(ctx) {
      const channel = ctx.args[0] ? await ctx.resolveChannel(ctx.args[0]) : ctx.channel;
      if (!channel) return ctx.fail("Salon introuvable.");
      if (typeof channel.permissionOverwrites?.edit !== "function") return ctx.fail("Ce salon ne supporte pas les permissions.");
      const state = mod.getHide(ctx.guild.id, channel.id);
      if (!state.saved) return ctx.fail("Aucun masquage posé par Aero n'est enregistré ici. Les permissions sont inchangées.");
      await channel.permissionOverwrites.edit(ctx.guild.id, { ViewChannel: state.value }, `Visibilité restaurée par ${ctx.author.tag}`);
      mod.deleteHide(ctx.guild.id, channel.id);
      await log(ctx, "👁️ Salon visible", `<#${channel.id}> par <@${ctx.author.id}>.`, ui.COLORS.info);
      return ctx.ok("Salon visible", `Permissions de visibilité de @everyone restaurées dans <#${channel.id}>.`);
    },
  },
  {
    name: "slowmode",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageChannels,
    usage: "<durée|off>",
    description: "Régler le délai entre deux messages dans le salon (max 6 h).",
    examples: ["{p}slowmode 10s", "{p}slowmode 5m", "{p}slowmode off"],
    async run(ctx) {
      const token = (ctx.args[0] || "").toLowerCase();
      if (!token) return ctx.fail("Indique une durée (`10s`, `5m`, `1h`) ou `off`.");
      let seconds;
      if (["off", "0", "stop", "non"].includes(token)) seconds = 0;
      else {
        const ms = parseDuration(token, { defaultUnit: "s" });
        if (ms == null) return ctx.fail("Durée invalide. Exemples : `30s`, `5m`, `1h`, `off`.");
        seconds = Math.round(ms / 1000);
      }
      if (seconds > 21600) return ctx.fail("Le slowmode est limité à 21 600 secondes (6 h).");
      if (typeof ctx.channel.setRateLimitPerUser !== "function") return ctx.fail("Ce salon ne supporte pas le slowmode.");
      await ctx.channel.setRateLimitPerUser(seconds, `Slowmode réglé par ${ctx.author.tag}`);
      await log(ctx, "⏱️ Slowmode modifié", `${seconds} seconde(s) dans <#${ctx.channel.id}> par <@${ctx.author.id}>.`, ui.COLORS.info);
      return ctx.ok("Slowmode modifié", seconds ? `Délai réglé sur **${fmtDuration(seconds * 1000)}** dans <#${ctx.channel.id}>.` : "Slowmode désactivé.");
    },
  },
  {
    name: "addrole",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageRoles,
    usage: "<membre> <role>",
    description: "Ajouter un rôle à un membre.",
    examples: ["{p}addrole @Jean VIP Gold"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      if (ctx.args.length < 2) return ctx.fail("Indique le rôle à ajouter.");
      const role = (await ctx.resolveRole(ctx.args.slice(1).join(" "))) || (await ctx.resolveRole(ctx.args[1]));
      if (!role) return ctx.fail("Rôle introuvable.");
      if (role.managed) return ctx.deny("Ce rôle est géré par une intégration et ne peut pas être attribué manuellement.");
      if (role.position >= ctx.guild.members.me.roles.highest.position) return ctx.deny("Ce rôle est au-dessus de mon rôle le plus haut — je ne peux pas le gérer.");
      const problem = moderationProblem(ctx, target);
      if (problem) return ctx.deny(problem);
      if (ctx.author.id !== ctx.guild.ownerId && role.position >= ctx.member.roles.highest.position) {
        return ctx.deny("Ce rôle est au-dessus ou égal à ton rôle le plus haut.");
      }
      await target.roles.add(role, `Ajout par ${ctx.author.tag}`);
      return ctx.ok("Rôle ajouté", `<@${target.id}> a reçu le rôle ${role}.`, null, { allowMentions: true });
    },
  },
  {
    name: "delrole",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageRoles,
    usage: "<membre> <role>",
    description: "Retirer un rôle à un membre.",
    examples: ["{p}delrole @Jean VIP Gold"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      if (ctx.args.length < 2) return ctx.fail("Indique le rôle à retirer.");
      const role = (await ctx.resolveRole(ctx.args.slice(1).join(" "))) || (await ctx.resolveRole(ctx.args[1]));
      if (!role) return ctx.fail("Rôle introuvable.");
      if (role.managed) return ctx.deny("Ce rôle est géré par une intégration et ne peut pas être retiré manuellement.");
      if (role.position >= ctx.guild.members.me.roles.highest.position) return ctx.deny("Ce rôle est au-dessus de mon rôle le plus haut — je ne peux pas le gérer.");
      const problem = moderationProblem(ctx, target);
      if (problem) return ctx.deny(problem);
      if (ctx.author.id !== ctx.guild.ownerId && role.position >= ctx.member.roles.highest.position) {
        return ctx.deny("Ce rôle est au-dessus ou égal à ton rôle le plus haut.");
      }
      if (!target.roles.cache.has(role.id)) return ctx.fail(`<@${target.id}> n'a pas le rôle ${role}.`);
      await target.roles.remove(role, `Retrait par ${ctx.author.tag}`);
      return ctx.ok("Rôle retiré", `<@${target.id}> n'a plus le rôle ${role}.`, null, { allowMentions: true });
    },
  },
  {
    name: "nick",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageNicknames,
    usage: "<membre> [pseudo]",
    description: "Changer le pseudo d'un membre (sans pseudo = réinitialiser).",
    examples: ["{p}nick @Jean Jean-Claude", "{p}nick @Jean"],
    async run(ctx) {
      if (!ctx.args[0]) return ctx.fail("Indique le membre.");
      const target = await ctx.resolveMember(ctx.args[0]);
      if (!target) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      const pseudo = ctx.args.length > 1 ? ctx.args.slice(1).join(" ") : null;
      if (pseudo && pseudo.length > 32) return ctx.fail("Le pseudo ne doit pas dépasser 32 caractères.");
      if (target.id !== ctx.author.id) {
        const problem = moderationProblem(ctx, target);
        if (problem) return ctx.deny(problem);
      }
      if (!target.manageable) return ctx.deny("Je ne peux pas modifier le pseudo de ce membre (hiérarchie ou permissions).");
      await target.setNickname(pseudo, `Pseudo changé par ${ctx.author.tag}`);
      return ctx.ok("Pseudo modifié", pseudo
        ? `Le pseudo de <@${target.id}> est maintenant **${pseudo}**.`
        : `Le pseudo de <@${target.id}> a été réinitialisé.`, null, { allowMentions: true });
    },
  },
  {
    name: "automod",
    category: "moderation",
    level: "staff",
    requirePerm: P.ManageChannels,
    usage: "<activer|desactiver>",
    description: "Activer ou désactiver les règles AutoMod natives de Discord (anti-spam, invitations, mentions excessives).",
    examples: ["{p}automod activer", "{p}automod desactiver"],
    async run(ctx) {
      const token = (ctx.args[0] || "").toLowerCase();
      const enabled = ["activer", "on", "enable"].includes(token);
      const disabled = ["desactiver", "off", "disable"].includes(token);
      if (!enabled && !disabled) return ctx.fail("Précise `activer` ou `desactiver`.");
      try {
        await mod.applyAutoMod(ctx.guild, ctx.client.user.id, enabled, ctx.ids.logs, [ctx.ids.staff, ctx.ids.owner].filter(Boolean));
      } catch (error) {
        console.error("automod:", error);
        if (error.code === "AUTOMOD_NAME_CONFLICT") {
          return ctx.fail(`${error.message} Renomme-la avant d'activer ou de désactiver les protections Aero.`);
        }
        return ctx.fail(`Impossible de ${enabled ? "configurer" : "désactiver"} l'AutoMod Discord. Vérifie que le bot peut gérer les règles AutoMod et qu'il reste une place pour ces règles.`);
      }
      const content = enabled
        ? "Protections activées : anti-spam, invitations Discord et mentions excessives. Les alertes partent dans le salon de logs."
        : "Les règles AutoMod créées par Aero ont été désactivées.";
      await log(ctx, "🛡️ AutoMod", `${content} (par <@${ctx.author.id}>)`, ui.COLORS.info);
      return ctx.ok("AutoMod", content);
    },
  },
];
