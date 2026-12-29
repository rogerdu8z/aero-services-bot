// Permissions du bot : 0 public, 1 assistant, 2 modérateur, 3 administrateur, 4 owner.
const { PermissionFlagsBits: P, PermissionsBitField } = require("discord.js");
const store = require("./store");

const LEVELS = {
  0: { name: "Public", emoji: "🌍" },
  1: { name: "Perm 1 · Assistant", emoji: "🟢" },
  2: { name: "Perm 2 · Modérateur", emoji: "🟡" },
  3: { name: "Perm 3 · Administrateur", emoji: "🟠" },
  4: { name: "Owner", emoji: "👑" },
};

// Permissions qui permettent de détruire ou de prendre le contrôle d'un serveur.
const DANGER = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.BanMembers, P.KickMembers, P.ManageWebhooks, P.MentionEveryone, P.ModerateMembers];
const DANGER_BITS = DANGER.reduce((a, b) => a | b, 0n);
const isDangerous = perms => (BigInt(perms?.bitfield ?? perms ?? 0) & DANGER_BITS) !== 0n;

const FR = {
  Administrator: "Administrateur", ManageGuild: "Gérer le serveur", ManageRoles: "Gérer les rôles", ManageChannels: "Gérer les salons",
  BanMembers: "Bannir des membres", KickMembers: "Expulser des membres", ManageWebhooks: "Gérer les webhooks", MentionEveryone: "Mentionner @everyone",
  ModerateMembers: "Exclure temporairement", ManageMessages: "Gérer les messages", ManageNicknames: "Gérer les pseudos", MoveMembers: "Déplacer des membres",
  ViewAuditLog: "Voir les logs du serveur", ManageGuildExpressions: "Gérer les emojis", CreateGuildExpressions: "Créer des emojis",
};
const permNames = perms => new PermissionsBitField(perms).toArray().map(p => FR[p] || p);

const botOwners = new Set((process.env.BOT_OWNERS || "").split(/[\s,]+/).filter(Boolean));

function isOwner(guild, userId) {
  return userId === guild.ownerId || botOwners.has(userId) || store.guild(guild.id).owners.includes(userId);
}

function levelOf(member) {
  if (!member) return 0;
  if (isOwner(member.guild, member.id)) return 4;
  const { perms } = store.guild(member.guild.id);
  let level = Math.max(member.permissions.has(P.Administrator) ? 3 : 0, perms[member.id] || 0);
  for (const id of member.roles.cache.keys()) level = Math.max(level, perms[id] || 0);
  return level;
}

const cmdLevel = (cfg, cmd) => cmd.locked ? cmd.level : cfg.cmdLevels[cmd.name] ?? cmd.level;

// Renvoie la raison pour laquelle `actor` ne peut pas agir sur `target`, sinon null.
function blockReason(actor, target, { botNeeds = true } = {}) {
  const g = target.guild;
  if (target.id === actor.id) return "Tu ne peux pas faire ça sur toi-même.";
  if (target.id === g.client.user.id) return "Je ne peux pas faire ça sur moi-même.";
  if (target.id === g.ownerId) return "Impossible : c'est le propriétaire du serveur.";
  if (actor.id !== g.ownerId) {
    const a = levelOf(actor), t = levelOf(target);
    if (t >= a && t > 0) return "Ce membre a un niveau de permission égal ou supérieur au tien.";
    // Un accès donné à un membre précis marche même s'il n'a pas de rôle ; on protège quand même le staff non déclaré au bot.
    if (a < 4 && isDangerous(target.permissions) && target.roles.highest.comparePositionTo(actor.roles.highest) >= 0) return "Ce membre fait partie du staff et son rôle est au même niveau que le tien, ou au-dessus.";
  }
  if (botNeeds && target.roles.highest.comparePositionTo(g.members.me.roles.highest) >= 0) return "Mon rôle est trop bas : place-le au-dessus de celui de ce membre (Paramètres du serveur → Rôles).";
  return null;
}

function roleBlock(actor, role) {
  const g = role.guild;
  if (role.id === g.id || role.managed) return `Le rôle ${role} ne peut pas être attribué (il est géré par Discord ou par une intégration).`;
  if (role.comparePositionTo(g.members.me.roles.highest) >= 0) return `Mon rôle est trop bas pour gérer ${role}. Place-le au-dessus dans les paramètres du serveur.`;
  if (actor && !isOwner(g, actor.id) && role.comparePositionTo(actor.roles.highest) >= 0) return `Le rôle ${role} est au même niveau que le tien, ou au-dessus.`;
  return null;
}

module.exports = { LEVELS, DANGER, DANGER_BITS, isDangerous, permNames, isOwner, levelOf, cmdLevel, blockReason, roleBlock, botOwners };
