// Aero Services — commandes d'information et utilitaires (publiques).
const { PermissionFlagsBits: P } = require("discord.js");
const ui = require("../ui");
const { calc, truncate } = require("../util");

const KEY_PERMS = [
  [P.Administrator, "Administrateur"],
  [P.ManageChannels, "Gérer les salons"],
  [P.ManageMessages, "Gérer les messages"],
  [P.KickMembers, "Expulser"],
  [P.BanMembers, "Bannir"],
  [P.ModerateMembers, "Timeout"],
  [P.ManageRoles, "Gérer les rôles"],
];

async function resolvePerson(ctx, token) {
  if (!token) {
    return { member: ctx.member, user: ctx.author };
  }
  const member = await ctx.resolveMember(token);
  if (member) return { member, user: member.user };
  const user = await ctx.resolveUser(token);
  if (user) return { member: await ctx.guild.members.fetch(user.id).catch(() => null), user };
  return null;
}

const ts = ms => `<t:${Math.floor(ms / 1000)}:R>`;
const tsFull = ms => `<t:${Math.floor(ms / 1000)}:f>`;

module.exports = [
  {
    name: "help",
    aliases: ["aide"],
    category: "infos",
    level: "public",
    usage: "[commande]",
    description: "Afficher le centre d'aide, ou la fiche d'une commande précise.",
    examples: ["{p}help", "{p}help avertir", "{p}help tickets"],
    async run(ctx) {
      return ctx.openHelp(ctx.args[0]);
    },
  },
  {
    name: "helpall",
    category: "infos",
    level: "public",
    usage: "",
    description: "Lister toutes les commandes accessibles avec ton niveau.",
    examples: ["{p}helpall"],
    async run(ctx) {
      return ctx.openHelpAll();
    },
  },
  {
    name: "ping",
    category: "infos",
    level: "public",
    usage: "",
    description: "Vérifier que le bot répond et afficher sa latence.",
    examples: ["{p}ping"],
    async run(ctx) {
      const start = Date.now();
      const sent = await ctx.reply(ui.info("🏓 Pong", "Calcul de la latence…"));
      const roundtrip = Date.now() - start;
      const edited = ui.card({
        color: ui.COLORS.accent,
        title: "🏓 Pong",
        fields: [
          { name: "Latence API", value: `${Math.max(0, Math.round(ctx.client.ws.ping))} ms`, inline: true },
          { name: "Aller-retour", value: `${roundtrip} ms`, inline: true },
        ],
        footer: ui.BRAND + " • ping",
      });
      await sent.edit({ embeds: [edited] }).catch(() => {});
    },
  },
  {
    name: "serveur",
    aliases: ["serverinfo"],
    category: "infos",
    level: "public",
    usage: "",
    description: "Afficher les informations du serveur.",
    examples: ["{p}serveur"],
    async run(ctx) {
      const g = ctx.guild;
      const owner = await g.fetchOwner().catch(() => null);
      const channels = g.channels.cache;
      const text = channels.filter(c => c.type === 0 || c.type === 5).size;
      const voice = channels.filter(c => c.type === 2).size;
      const embed = ui.card({
        color: ui.COLORS.accent,
        title: "ℹ️ " + g.name,
        thumbnail: g.iconURL({ size: 256 }) || undefined,
        fields: [
          { name: "Propriétaire", value: owner ? `<@${owner.id}>` : `<@${g.ownerId}>`, inline: true },
          { name: "Créé le", value: tsFull(g.createdTimestamp), inline: true },
          { name: "Membres", value: `${g.memberCount}`, inline: true },
          { name: "Salons", value: `💬 ${text} · 🔊 ${voice}`, inline: true },
          { name: "Rôles", value: String(g.roles.cache.size), inline: true },
          { name: "Boosts", value: `${g.premiumSubscriptionCount || 0} (niveau ${g.premiumTier})`, inline: true },
          { name: "Émojis", value: String(g.emojis.cache.size), inline: true },
          { name: "Vérification", value: String(g.verificationLevel), inline: true },
        ],
        footer: ui.BRAND + " • " + g.id,
      });
      return ctx.reply({ embeds: [embed] });
    },
  },
  {
    name: "user",
    aliases: ["userinfo"],
    category: "infos",
    level: "public",
    usage: "[membre]",
    description: "Afficher le compte Discord d'un membre (création, arrivée, rôles).",
    examples: ["{p}user @Jean", "{p}user 123456789012345678"],
    async run(ctx) {
      const person = await resolvePerson(ctx, ctx.args[0]);
      if (!person) return ctx.fail("Membre introuvable.");
      const { member, user } = person;
      const roles = member
        ? member.roles.cache.filter(r => r.id !== ctx.guild.id).map(r => r.toString()).slice(0, 12).join(" ") || "Aucun"
        : "Pas membre du serveur";
      const embed = ui.card({
        color: ui.COLORS.accent,
        title: "👤 " + user.tag,
        thumbnail: user.displayAvatarURL({ size: 256 }),
        fields: [
          { name: "ID", value: `\`${user.id}\``, inline: true },
          { name: "Bot", value: user.bot ? "Oui" : "Non", inline: true },
          { name: "Compte créé", value: `${ts(user.createdTimestamp)} (${tsFull(user.createdTimestamp)})`, inline: true },
          { name: "A rejoint", value: member?.joinedTimestamp ? ts(member.joinedTimestamp) : "—", inline: true },
          { name: "Rôles", value: truncate(roles, 1000) },
        ],
        footer: ui.BRAND + " • user",
      });
      return ctx.reply({ embeds: [embed] });
    },
  },
  {
    name: "member",
    aliases: ["membre"],
    category: "infos",
    level: "public",
    usage: "[membre]",
    description: "Afficher la fiche d'un membre sur le serveur (pseudo, rôles, permissions, vocal).",
    examples: ["{p}member @Jean"],
    async run(ctx) {
      const person = await resolvePerson(ctx, ctx.args[0]);
      if (!person) return ctx.fail("Membre introuvable.");
      const { member, user } = person;
      if (!member) return ctx.fail("Ce membre n'est pas sur le serveur (utilise `+user`).");
      const roles = member.roles.cache.filter(r => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position);
      const keyPerms = KEY_PERMS.filter(([bit]) => member.permissions.has(bit)).map(([, label]) => label);
      const fields = [
        { name: "Pseudo serveur", value: member.nickname || member.displayName || user.username, inline: true },
        { name: "A rejoint", value: member.joinedTimestamp ? ts(member.joinedTimestamp) : "—", inline: true },
        { name: "Rôle le plus haut", value: member.roles.highest?.id === ctx.guild.id ? "@everyone" : (member.roles.highest?.toString() || "—"), inline: true },
        { name: `Rôles (${roles.size})`, value: roles.size ? truncate(roles.map(r => r.toString()).slice(0, 20).join(" "), 1000) : "Aucun" },
        { name: "Permissions clés", value: keyPerms.length ? truncate(keyPerms.join(" · "), 1000) : "Aucune" },
      ];
      if (member.premiumSinceTimestamp) fields.push({ name: "Boost depuis", value: ts(member.premiumSinceTimestamp), inline: true });
      if (member.voice?.channel) fields.push({ name: "Vocal", value: `<#${member.voice.channel.id}>`, inline: true });
      const embed = ui.card({
        color: ui.COLORS.accent,
        title: "🪪 " + user.tag,
        thumbnail: user.displayAvatarURL({ size: 256 }),
        fields,
        footer: ui.BRAND + " • member",
      });
      return ctx.reply({ embeds: [embed] });
    },
  },
  {
    name: "avatar",
    aliases: ["pic"],
    category: "infos",
    level: "public",
    usage: "[membre]",
    description: "Afficher l'avatar d'un membre en grand.",
    examples: ["{p}avatar @Jean", "{p}pic"],
    async run(ctx) {
      const person = await resolvePerson(ctx, ctx.args[0]);
      if (!person) return ctx.fail("Membre introuvable.");
      const { user } = person;
      const url = user.displayAvatarURL({ size: 1024 });
      const embed = ui.card({
        color: ui.COLORS.accent,
        title: `🖼️ Avatar de ${user.username}`,
        description: `[Ouvrir en grand](${url})`,
        image: url,
        footer: ui.BRAND + " • avatar",
      });
      return ctx.reply({ embeds: [embed] });
    },
  },
  {
    name: "banner",
    aliases: ["banniere"],
    category: "infos",
    level: "public",
    usage: "[membre]",
    description: "Afficher la bannière de profil d'un membre.",
    examples: ["{p}banner @Jean"],
    async run(ctx) {
      const person = await resolvePerson(ctx, ctx.args[0]);
      if (!person) return ctx.fail("Membre introuvable.");
      const user = await ctx.client.users.fetch(person.user.id, { force: true }).catch(() => person.user);
      const url = user.bannerURL({ size: 1024 });
      if (!url) return ctx.reply(ui.info("Bannière", `**${user.username}** n'a pas de bannière de profil.`), { ttl: 12 });
      const embed = ui.card({
        color: ui.COLORS.accent,
        title: `🏞️ Bannière de ${user.username}`,
        description: `[Ouvrir en grand](${url})`,
        image: url,
        footer: ui.BRAND + " • banner",
      });
      return ctx.reply({ embeds: [embed] });
    },
  },
  {
    name: "calc",
    category: "infos",
    level: "public",
    usage: "<expression>",
    description: "Calculer une expression : + - * / % ^ et parenthèses.",
    examples: ["{p}calc 2*(3+4)", "{p}calc (1200*0.2)+50"],
    async run(ctx) {
      const expr = ctx.args.join(" ");
      if (!expr) return ctx.fail("Indique une expression, par exemple `2*(3+4)`.");
      let value;
      try {
        value = calc(expr);
      } catch (error) {
        return ctx.fail(error.message);
      }
      const pretty = Number.isInteger(value) ? String(value) : String(Math.round(value * 1e10) / 1e10);
      return ctx.reply({
        embeds: [ui.card({
          color: ui.COLORS.accent,
          title: "🧮 Calcul",
          description: `\`${truncate(expr, 200)}\` = **${pretty}**`,
          footer: ui.BRAND + " • calc",
        })],
      });
    },
  },
];
