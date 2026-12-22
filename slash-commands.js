const { PermissionFlagsBits: P, SlashCommandBuilder } = require("discord.js");

const withPermission = (builder, permission = P.ManageChannels) =>
  builder.setDefaultMemberPermissions(permission);

const buildSlashCommands = () => [
  withPermission(new SlashCommandBuilder().setName("annonce").setDescription("Publier une annonce dans #annonces")
    .addStringOption(o => o.setName("titre").setDescription("Titre de l'annonce").setRequired(true).setMaxLength(256))
    .addStringOption(o => o.setName("message").setDescription("Contenu de l'annonce").setRequired(true).setMaxLength(4000))),
  withPermission(new SlashCommandBuilder().setName("ajouter").setDescription("Ajouter un membre au ticket courant")
    .addUserOption(o => o.setName("membre").setDescription("Membre à ajouter").setRequired(true))),
  withPermission(new SlashCommandBuilder().setName("fermer").setDescription("Fermer le ticket courant")),
  withPermission(new SlashCommandBuilder().setName("stock").setDescription("Changer le statut du stock")
    .addStringOption(o => o.setName("etat").setDescription("Nouvel état du stock").setRequired(true)
      .addChoices(
        { name: "🟢 Disponible", value: "disponible" },
        { name: "🔴 Rupture", value: "rupture" },
        { name: "🟡 Maintenance", value: "maintenance" },
      ))),
  withPermission(new SlashCommandBuilder().setName("stats").setDescription("Statistiques de la boutique")),

  withPermission(new SlashCommandBuilder().setName("avertir").setDescription("Avertir un membre et garder une trace")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true))
    .addStringOption(o => o.setName("raison").setDescription("Motif de l'avertissement").setRequired(true).setMaxLength(500)), P.ManageMessages),
  withPermission(new SlashCommandBuilder().setName("avertissements").setDescription("Voir les avertissements d'un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true)), P.ManageMessages),
  withPermission(new SlashCommandBuilder().setName("effacer-avertissements").setDescription("Effacer les avertissements d'un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true)), P.ManageMessages),
  withPermission(new SlashCommandBuilder().setName("timeout").setDescription("Rendre un membre temporairement muet")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true))
    .addIntegerOption(o => o.setName("minutes").setDescription("Durée en minutes (1 à 40 320)").setRequired(true).setMinValue(1).setMaxValue(40320))
    .addStringOption(o => o.setName("raison").setDescription("Motif").setMaxLength(500)), P.ModerateMembers),
  withPermission(new SlashCommandBuilder().setName("untimeout").setDescription("Retirer le timeout d'un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true))
    .addStringOption(o => o.setName("raison").setDescription("Motif").setMaxLength(500)), P.ModerateMembers),
  withPermission(new SlashCommandBuilder().setName("kick").setDescription("Expulser un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true))
    .addStringOption(o => o.setName("raison").setDescription("Motif").setMaxLength(500)), P.KickMembers),
  withPermission(new SlashCommandBuilder().setName("ban").setDescription("Bannir un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre concerné").setRequired(true))
    .addStringOption(o => o.setName("raison").setDescription("Motif").setMaxLength(500))
    .addIntegerOption(o => o.setName("suppression_jours").setDescription("Supprimer ses messages des 0 à 7 derniers jours").setMinValue(0).setMaxValue(7)), P.BanMembers),
  withPermission(new SlashCommandBuilder().setName("purge").setDescription("Supprimer plusieurs messages récents")
    .addIntegerOption(o => o.setName("nombre").setDescription("Nombre de messages (1 à 100)").setRequired(true).setMinValue(1).setMaxValue(100)), P.ManageMessages),
  withPermission(new SlashCommandBuilder().setName("lock").setDescription("Refuser l’envoi à @everyone dans le salon actuel")),
  withPermission(new SlashCommandBuilder().setName("unlock").setDescription("Restaurer l’état d’envoi précédent pour @everyone")),
  withPermission(new SlashCommandBuilder().setName("slowmode").setDescription("Régler le délai entre les messages")
    .addIntegerOption(o => o.setName("secondes").setDescription("0 à 21 600 secondes").setRequired(true).setMinValue(0).setMaxValue(21600))),
  withPermission(new SlashCommandBuilder().setName("automod").setDescription("Gérer les protections anti-spam Discord")
    .addSubcommand(s => s.setName("activer").setDescription("Activer anti-spam, invitations et mentions excessives"))
    .addSubcommand(s => s.setName("desactiver").setDescription("Désactiver les protections Aero"))),

  new SlashCommandBuilder().setName("aide").setDescription("Afficher les commandes du bot"),
  new SlashCommandBuilder().setName("serveur").setDescription("Afficher les informations du serveur"),
  new SlashCommandBuilder().setName("userinfo").setDescription("Afficher les informations d'un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre à consulter")),
  new SlashCommandBuilder().setName("avatar").setDescription("Afficher l'avatar d'un membre")
    .addUserOption(o => o.setName("membre").setDescription("Membre à consulter")),
].map(command => command.toJSON());

module.exports = { buildSlashCommands };
