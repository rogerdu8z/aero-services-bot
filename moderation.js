const fs = require("fs");
const path = require("path");
const {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  EmbedBuilder,
  PermissionFlagsBits: P,
} = require("discord.js");
const persist = require("./persist");

const DB_PATH = path.join(__dirname, "moderation.json");
const RULE_PREFIX = "Aero | ";

function loadModerationStore() {
  try {
    const value = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { warnings: {}, locks: {} };
    // Migrate the original format, which stored guild warning maps at the root.
    if (value.warnings && typeof value.warnings === "object" && !Array.isArray(value.warnings)) {
      return {
        warnings: value.warnings,
        locks: value.locks && typeof value.locks === "object" && !Array.isArray(value.locks) ? value.locks : {},
      };
    }
    return { warnings: value, locks: {} };
  } catch (error) {
    if (error.code !== "ENOENT") console.error("moderation.json:", error.message);
    return { warnings: {}, locks: {} };
  }
}

let moderationStore = loadModerationStore();

function reloadModerationStore() {
  moderationStore = loadModerationStore();
}

function saveModerationStore() {
  persist.save("moderation.json", JSON.stringify(moderationStore, null, 2));
}

function warningsFor(guildId, userId) {
  const byGuild = moderationStore.warnings[guildId];
  return Array.isArray(byGuild?.[userId]) ? byGuild[userId] : [];
}

function canModerateTarget(interaction, member) {
  if (member.id === interaction.user.id) return "Tu ne peux pas te modérer toi-même.";
  if (member.id === interaction.client.user.id) return "Je ne peux pas me modérer moi-même.";
  if (member.id === interaction.guild.ownerId) return "Le propriétaire du serveur ne peut pas être modéré.";

  const actor = interaction.member;
  if (interaction.user.id !== interaction.guild.ownerId &&
      member.roles.highest.comparePositionTo(actor.roles.highest) >= 0) {
    return "Ce membre a un rôle égal ou supérieur au tien.";
  }
  return null;
}

async function logModeration(log, title, description, color = 0xe67e22) {
  try { await log?.({ title, description, color }); }
  catch (error) { console.warn("log de modération:", error.message); }
}

async function respond(interaction, content) {
  return interaction.reply({ content, ephemeral: true, allowedMentions: { parse: [] } });
}

async function handlePublicCommand(interaction) {
  if (interaction.commandName === "aide") {
    const e = new EmbedBuilder().setColor(0x3498db).setTitle("📚 Commandes Aero Services")
      .setDescription("Les commandes de modération sont réservées au staff.")
      .addFields(
        { name: "Boutique", value: "`/stock` · `/stats` · `/annonce`", inline: true },
        { name: "Tickets", value: "`/ajouter` · `/fermer`", inline: true },
        { name: "Modération", value: "`/avertir` · `/avertissements` · `/effacer-avertissements` · `/timeout` · `/untimeout` · `/kick` · `/ban` · `/purge` · `/lock` · `/unlock` · `/slowmode` · `/automod`" },
        { name: "Infos", value: "`/serveur` · `/userinfo` · `/avatar`", inline: true },
      );
    await interaction.reply({ embeds: [e], ephemeral: true });
    return true;
  }

  if (!interaction.inGuild()) return false;
  if (interaction.commandName === "serveur") {
    const guild = interaction.guild;
    const e = new EmbedBuilder().setColor(0x3498db).setTitle(`ℹ️ ${guild.name}`)
      .setThumbnail(guild.iconURL({ size: 256 }) || null)
      .addFields(
        { name: "Membres", value: String(guild.memberCount), inline: true },
        { name: "Salons", value: String(guild.channels.cache.size), inline: true },
        { name: "Créé le", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
        { name: "Propriétaire", value: `<@${guild.ownerId}>`, inline: true },
      );
    await interaction.reply({ embeds: [e], ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }

  if (interaction.commandName === "userinfo" || interaction.commandName === "avatar") {
    const user = interaction.options.getUser("membre") || interaction.user;
    if (interaction.commandName === "avatar") {
      const image = user.displayAvatarURL({ size: 1024 });
      const e = new EmbedBuilder().setColor(0x3498db).setTitle(`Avatar de ${user.username}`).setImage(image);
      await interaction.reply({ embeds: [e], ephemeral: true });
      return true;
    }

    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const roles = member
      ? member.roles.cache.filter(role => role.id !== interaction.guild.id).map(role => role.toString()).slice(0, 12).join(" ") || "Aucun"
      : "Pas membre du serveur";
    const e = new EmbedBuilder().setColor(0x3498db).setTitle(`👤 ${user.tag}`)
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: "Compte créé", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
        { name: "A rejoint", value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : "—", inline: true },
        { name: "Rôles", value: roles },
        { name: "ID", value: user.id, inline: true },
      );
    await interaction.reply({ embeds: [e], ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }
  return false;
}

async function applyAutoMod(interaction, enabled, logChannelId, exemptRoleIds) {
  const manager = interaction.guild.autoModerationRules;
  const actions = customMessage => {
    const list = [{ type: AutoModerationActionType.BlockMessage, metadata: { customMessage } }];
    if (logChannelId) {
      list.push({ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: logChannelId } });
    }
    return list;
  };
  const definitions = [
    {
      name: RULE_PREFIX + "Anti-spam",
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Spam,
      actions: actions("Ton message a été bloqué par la protection anti-spam."),
      exemptRoles: exemptRoleIds,
    },
    {
      name: RULE_PREFIX + "Invitations Discord",
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: { keywordFilter: ["discord.gg/", "discord.com/invite/"] },
      actions: actions("Les invitations Discord ne sont pas autorisées ici."),
      exemptRoles: exemptRoleIds,
    },
    {
      name: RULE_PREFIX + "Mentions excessives",
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.MentionSpam,
      triggerMetadata: { mentionTotalLimit: 5, mentionRaidProtectionEnabled: true },
      actions: actions("Ton message a été bloqué car il contient trop de mentions."),
      exemptRoles: exemptRoleIds,
    },
  ];

  const existing = await manager.fetch();
  const botUserId = interaction.client.user.id;
  const conflict = definitions.find(definition => {
    const rule = existing.find(item => item.name === definition.name);
    return rule && rule.creatorId !== botUserId;
  });
  if (conflict) {
    const error = new Error(`Une règle AutoMod nommée « ${conflict.name} » appartient à un autre modérateur.`);
    error.code = "AUTOMOD_NAME_CONFLICT";
    throw error;
  }

  for (const definition of definitions) {
    const nameMatch = existing.find(item => item.name === definition.name);
    const rule = nameMatch || null;
    if (!enabled) {
      if (rule?.enabled) await rule.edit({ enabled: false, reason: "Protections Aero désactivées par le staff" });
      continue;
    }

    if (rule && rule.triggerType === definition.triggerType) {
      const { triggerType, ...editable } = definition;
      await rule.edit({ ...editable, enabled: true, reason: "Configuration des protections Aero" });
    } else {
      if (rule) await rule.delete("Remplacement de la règle Aero");
      await manager.create({ ...definition, enabled: true, reason: "Activation des protections Aero" });
    }
  }
}

async function handleModerationCommand(interaction, context) {
  const name = interaction.commandName;
  const { log, ids = {} } = context;
  const guildId = interaction.guild.id;

  if (name === "avertir") {
    const user = interaction.options.getUser("membre", true);
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!member) return respond(interaction, "Ce membre n'est plus présent sur le serveur.");
    const problem = canModerateTarget(interaction, member);
    if (problem) return respond(interaction, problem);
    const reason = interaction.options.getString("raison", true).trim();
    let byGuild = moderationStore.warnings[guildId];
    if (!byGuild) byGuild = moderationStore.warnings[guildId] = {};
    const list = Array.isArray(byGuild[user.id]) ? byGuild[user.id] : (byGuild[user.id] = []);
    list.push({ reason, moderatorId: interaction.user.id, timestamp: Date.now() });
    if (list.length > 500) list.splice(0, list.length - 500);
    saveModerationStore();
    await user.send(`Tu as reçu un avertissement sur **${interaction.guild.name}**. Motif : ${reason}`).catch(() => {});
    await logModeration(log, "⚠️ Avertissement", `<@${user.id}> averti par <@${interaction.user.id}>\nMotif : ${reason}`);
    return respond(interaction, `Avertissement enregistré pour <@${user.id}>. Total : **${list.length}**.`);
  }

  if (name === "avertissements") {
    const user = interaction.options.getUser("membre", true);
    const list = warningsFor(guildId, user.id);
    if (!list.length) return respond(interaction, `<@${user.id}> n'a aucun avertissement enregistré.`);
    const lines = list.slice(-5).reverse().map((warning, index) =>
      `**${index + 1}.** <t:${Math.floor(warning.timestamp / 1000)}:d> — <@${warning.moderatorId}>\n${String(warning.reason).slice(0, 180)}`
    );
    const e = new EmbedBuilder().setColor(0xe67e22).setTitle(`⚠️ Avertissements de ${user.tag}`)
      .setDescription(`Total : **${list.length}**\n\n${lines.join("\n\n")}`);
    await interaction.reply({ embeds: [e], ephemeral: true, allowedMentions: { parse: [] } });
    return true;
  }

  if (name === "effacer-avertissements") {
    const user = interaction.options.getUser("membre", true);
    const count = warningsFor(guildId, user.id).length;
    let target = null;
    try {
      target = await interaction.guild.members.fetch(user.id);
    } catch (error) {
      // Permit records for departed members to be cleared, but fail closed on API/network errors.
      if (Number(error.code) !== 10007) {
        console.warn("vérification du membre avant effacement des avertissements:", error.message);
        return respond(interaction, "Impossible de vérifier la hiérarchie du membre. Aucun avertissement n'a été effacé; réessaie.");
      }
    }
    if (target) {
      const problem = canModerateTarget(interaction, target);
      if (problem) return respond(interaction, problem);
    }
    if (moderationStore.warnings[guildId]) delete moderationStore.warnings[guildId][user.id];
    saveModerationStore();
    await logModeration(log, "🧹 Avertissements effacés", `${count} avertissement(s) effacé(s) pour <@${user.id}> par <@${interaction.user.id}>.`);
    return respond(interaction, `${count} avertissement(s) effacé(s) pour <@${user.id}>.`);
  }

  if (name === "timeout" || name === "untimeout" || name === "kick" || name === "ban") {
    const user = interaction.options.getUser("membre", true);
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!member) return respond(interaction, "Ce membre n'est plus présent sur le serveur.");
    const problem = canModerateTarget(interaction, member);
    if (problem) return respond(interaction, problem);

    const reason = (interaction.options.getString("raison") || "Aucune raison indiquée.").trim();
    let result;
    if (name === "timeout") {
      if (!member.moderatable) return respond(interaction, "Je ne peux pas appliquer un timeout à ce membre. Vérifie la hiérarchie des rôles et mes permissions.");
      const minutes = interaction.options.getInteger("minutes", true);
      await member.timeout(minutes * 60_000, reason);
      result = `Timeout de **${minutes} minute(s)** appliqué à <@${user.id}>. Motif : ${reason}`;
    } else if (name === "untimeout") {
      if (!member.moderatable) return respond(interaction, "Je ne peux pas retirer le timeout à ce membre. Vérifie la hiérarchie des rôles et mes permissions.");
      await member.timeout(null, reason);
      result = `Timeout retiré pour <@${user.id}>. Motif : ${reason}`;
    } else if (name === "kick") {
      if (!member.kickable) return respond(interaction, "Je ne peux pas expulser ce membre. Vérifie la hiérarchie des rôles et mes permissions.");
      await member.kick(reason);
      result = `<@${user.id}> a été expulsé. Motif : ${reason}`;
    } else {
      if (!member.bannable) return respond(interaction, "Je ne peux pas bannir ce membre. Vérifie la hiérarchie des rôles et mes permissions.");
      const days = interaction.options.getInteger("suppression_jours") ?? 0;
      await member.ban({ reason, deleteMessageSeconds: days * 86400 });
      result = `<@${user.id}> a été banni. Motif : ${reason}`;
    }
    await logModeration(log, `🛡️ Action : ${name}`, `${result}\nStaff : <@${interaction.user.id}>`);
    return respond(interaction, result);
  }

  if (name === "purge") {
    if (typeof interaction.channel?.bulkDelete !== "function") {
      return respond(interaction, "Cette commande fonctionne uniquement dans un salon textuel compatible.");
    }
    const count = interaction.options.getInteger("nombre", true);
    const deleted = await interaction.channel.bulkDelete(count, true);
    await logModeration(log, "🧹 Purge", `${deleted.size} message(s) supprimé(s) dans <#${interaction.channel.id}> par <@${interaction.user.id}>.`);
    return respond(interaction, `${deleted.size} message(s) supprimé(s). Les messages de plus de 14 jours ne peuvent pas être supprimés en masse.`);
  }

  if (name === "lock" || name === "unlock") {
    const channel = interaction.channel;
    if (typeof channel?.permissionOverwrites?.edit !== "function") {
      return respond(interaction, "Cette commande fonctionne uniquement dans un salon compatible avec les permissions.");
    }
    let byGuild = moderationStore.locks[guildId];
    if (!byGuild) byGuild = moderationStore.locks[guildId] = {};
    const hasSavedState = Object.prototype.hasOwnProperty.call(byGuild, channel.id);
    if (name === "lock") {
      if (!hasSavedState) {
        const overwrite = channel.permissionOverwrites.cache.get(guildId);
        const previousSendMessages = overwrite?.deny.has(P.SendMessages)
          ? false
          : overwrite?.allow.has(P.SendMessages) ? true : null;
        byGuild[channel.id] = previousSendMessages;
        saveModerationStore();
      }
      await channel.permissionOverwrites.edit(guildId, { SendMessages: false }, `Verrouillage par ${interaction.user.tag}`);
    } else {
      if (!hasSavedState) return respond(interaction, "Aucun verrou posé par Aero n'est enregistré ici; les permissions sont restées inchangées.");
      const previousSendMessages = byGuild[channel.id];
      await channel.permissionOverwrites.edit(guildId, { SendMessages: previousSendMessages }, `Déverrouillage par ${interaction.user.tag}`);
      delete byGuild[channel.id];
      if (!Object.keys(byGuild).length) delete moderationStore.locks[guildId];
      saveModerationStore();
    }
    await logModeration(log, name === "lock" ? "🔒 Salon verrouillé" : "🔓 Salon déverrouillé",
      `<#${channel.id}> par <@${interaction.user.id}>.`);
    return respond(interaction, name === "lock" ? "Envoi refusé pour @everyone. Les permissions de rôles existantes peuvent toujours autoriser certains membres; l'état précédent sera restauré avec /unlock." : "Permissions d'envoi de @everyone restaurées à leur état précédent.");
  }

  if (name === "slowmode") {
    if (typeof interaction.channel?.setRateLimitPerUser !== "function") {
      return respond(interaction, "Cette commande fonctionne uniquement dans un salon textuel compatible.");
    }
    const seconds = interaction.options.getInteger("secondes", true);
    await interaction.channel.setRateLimitPerUser(seconds, `Slowmode réglé par ${interaction.user.tag}`);
    await logModeration(log, "⏱️ Slowmode modifié", `${seconds} seconde(s) dans <#${interaction.channel.id}> par <@${interaction.user.id}>.`);
    return respond(interaction, seconds ? `Slowmode réglé sur **${seconds} seconde(s)**.` : "Slowmode désactivé.");
  }

  if (name === "automod") {
    const action = interaction.options.getSubcommand();
    try {
      await applyAutoMod(interaction, action === "activer", ids.logs, [ids.staff, ids.owner].filter(Boolean));
    } catch (error) {
      console.error("automod:", error);
      if (error.code === "AUTOMOD_NAME_CONFLICT") {
        return respond(interaction, `${error.message} Renomme-la avant d'activer ou de désactiver les protections Aero.`);
      }
      return respond(interaction, `Impossible de ${action === "activer" ? "configurer" : "désactiver"} l'AutoMod Discord. Vérifie que le bot peut gérer les règles d'AutoMod et qu'il reste une place pour ces règles.`);
    }
    const content = action === "activer"
      ? "Protections activées : anti-spam, invitations Discord et mentions excessives. Les alertes sont envoyées dans le salon de logs."
      : "Les règles AutoMod créées par Aero ont été désactivées.";
    await logModeration(log, "🛡️ AutoMod", `${content} (par <@${interaction.user.id}>)`, 0x3498db);
    return respond(interaction, content);
  }

  return false;
}

module.exports = { handleModerationCommand, handlePublicCommand, reloadModerationStore };
