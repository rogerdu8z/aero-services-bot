// Boosters : remerciement automatique et rôle personnel, retiré quand le boost s'arrête.
const { Events } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const cards = require("./cards");
const { fail } = require("../core/handler");
const { levelOf, isDangerous } = require("../core/perms");
const { render } = require("./welcome");
const { log } = require("./logs");
const { slug } = require("../core/util");

async function thanksMsg(member) {
  const { guild } = member, b = store.guild(guild.id).boost, png = await cards.boost(member);
  const embed = ui.card(guild, { color: 0xff73fa, title: "💎 Nouveau boost !", desc: render(b.message, member), fields: [b.custom && ["🎨 Ton cadeau", `Crée ton propre rôle : \`${store.guild(guild.id).prefix}mon-role #ff73fa Mon rôle\``, false]], thumb: png ? undefined : member.user.displayAvatarURL({ size: 256 }), image: png ? "attachment://boost.png" : undefined });
  return { content: `${member}`, embeds: [embed], files: png ? [{ attachment: png, name: "boost.png" }] : [], allowedMentions: { users: [member.id] } };
}

async function dropRole(guild, userId, why) {
  const { boost } = store.guild(guild.id), id = boost.roles[userId];
  if (!id) return false;
  const role = guild.roles.cache.get(id);
  if (role) await role.delete(why);
  delete boost.roles[userId]; store.save(guild.id);
  return true;
}

async function setRole(member, color, name) {
  const { guild } = member, { boost } = store.guild(guild.id), mine = guild.roles.cache.get(boost.roles[member.id]);
  // Pas de faux « Admin » : un nom de staff, ou déjà porté par un autre rôle, est refusé.
  const key = slug(name);
  if (/admin|modo|moderat|staff|owner|fondat|proprio/.test(key)) fail("Ce nom fait penser à un rôle du staff : choisis-en un autre.");
  if (guild.roles.cache.some(r => r.id !== mine?.id && (r.name.toLowerCase() === name.toLowerCase() || (key && slug(r.name) === key)))) fail("Un autre rôle porte déjà ce nom.");
  if (mine) { await mine.edit({ name, colors: { primaryColor: color }, reason: "Rôle de booster" }); if (!member.roles.cache.has(mine.id)) await member.roles.add(mine); return mine; }
  if (guild.roles.cache.size >= 240) fail("Le serveur a presque atteint la limite de rôles de Discord.");
  const role = await guild.roles.create({ name, colors: { primaryColor: color }, permissions: 0n, reason: `Rôle de booster de ${member.user.username}` });
  boost.roles[member.id] = role.id; store.save(guild.id);
  // Juste au-dessus du rôle le plus haut du membre pour que la couleur se voie. Pour le staff, juste en dessous :
  // la hiérarchie entre modérateurs ne doit pas changer grâce à un boost.
  const line = [...guild.roles.cache.filter(r => r.id !== role.id).values()].sort((a, b) => a.comparePositionTo(b)), top = line.indexOf(member.roles.highest);
  const place = top + (isDangerous(member.permissions) || levelOf(member) > 0 ? 0 : 1);
  await role.setPosition(Math.max(1, Math.min(place, line.indexOf(guild.members.me.roles.highest)))).catch(() => {});
  await member.roles.add(role);
  await log(guild, "mod", ui.card(guild, { color: 0xff73fa, title: "🎨 Rôle de booster créé", desc: `${member} a créé ${role}.` }));
  return role;
}

// Retire les rôles personnels de ceux qui ne boostent plus (même si le bot était éteint).
async function sweep(client) {
  for (const guild of client.guilds.cache.values()) for (const id of Object.keys(store.guild(guild.id).boost.roles)) {
    const m = await guild.members.fetch({ user: id, force: true }).catch(e => (e.code === 10007 ? null : undefined));
    if (m === undefined || m?.premiumSinceTimestamp) continue; // erreur passagère : on ne supprime rien
    await dropRole(guild, id, "Le boost est terminé").catch(() => {});
  }
}

function init(client) {
  client.on(Events.GuildMemberUpdate, async (a, b) => {
    try {
      if (a.partial) return;
      if (!a.premiumSinceTimestamp && b.premiumSinceTimestamp) {
        const c = b.guild.channels.cache.get(store.guild(b.guild.id).boost.channel);
        if (c) await c.send(await thanksMsg(b));
      } else if (a.premiumSinceTimestamp && !b.premiumSinceTimestamp) await dropRole(b.guild, b.id, "Le boost est terminé");
    } catch (e) { console.warn("[boost]", e.message); }
  });
  setInterval(() => sweep(client).catch(e => console.error("[tâche boost]", e)), 36e5).unref();
}

module.exports = { init, thanksMsg, setRole, dropRole, sweep };
