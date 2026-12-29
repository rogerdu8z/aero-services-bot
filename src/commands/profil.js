const cards = require("../features/cards");
const B = require("../features/badges");
const { progress } = require("../features/community");
const { inviteCount } = require("../features/welcome");
const { num, bar, plural } = require("../core/util");

const member = { name: "membre", type: "member", desc: "Membre (toi par défaut)" };

module.exports = {
  category: "niveaux",
  commands: [
    {
      name: "profil", aliases: ["profile", "carte"], desc: "Ta carte de profil : niveau, argent, réputation, invitations et badges", options: [member], examples: ["profil", "profil @membre"], cooldown: 5,
      async run(ctx, { membre = ctx.member }) {
        if (membre.user.bot) ctx.fail("Les bots n'ont pas de profil.");
        await B.announce(membre, B.check(membre), ctx.channel);
        const c = ctx.cfg, x = c.xp[membre.id] || { xp: 0, msgs: 0, voice: 0 }, p = progress(x.xp), inv = c.invites.stats[membre.id], badges = B.best(membre);
        const pos = Object.entries(c.xp).filter(e => e[1].xp > 0).sort((a, b) => b[1].xp - a[1].xp).findIndex(e => e[0] === membre.id) + 1;
        const stats = [[num(c.eco.users[membre.id]?.money), "Argent"], [num(c.rep[membre.id]?.n), "Réputation"], [num(inv ? inviteCount(inv) : 0), "Invitations"], [num(x.msgs), "Messages"]];
        const since = membre.joinedTimestamp ? `Membre depuis ${plural(Math.max(1, Math.floor((Date.now() - membre.joinedTimestamp) / 864e5)), "jour")}` : "";
        const png = await cards.profile(membre, { level: c.levels.on ? { ...p, pos } : null, since, stats, badges });
        const list = badges.length ? badges.map(b => `${b.emoji} ${b.name}`).join(" · ") : `Aucun badge pour l'instant. Voir \`${ctx.prefix}badges\`.`;
        if (png) return ctx.reply({ embeds: [ctx.card({ desc: `${membre}\n${list}`, image: "attachment://profil.png", time: false })], files: [{ attachment: png, name: "profil.png" }] });
        return ctx.reply(ctx.card({ title: `👤 Profil de ${membre.displayName}`, thumb: membre.user.displayAvatarURL({ size: 256 }), desc: c.levels.on ? `**Niveau ${p.level}** ${bar(p.rest / p.next, 14)}` : since || null, fields: [...stats.map(([v, n]) => [n, v]), ["🏅 Badges", list, false]] }));
      },
    },
    {
      name: "badges", aliases: ["badge", "succes"], desc: "Voir les badges gagnés et ceux qu'il reste à débloquer", options: [member], examples: ["badges", "badges @membre"],
      async run(ctx, { membre = ctx.member }) {
        if (membre.user.bot) ctx.fail("Les bots n'ont pas de badges.");
        await B.announce(membre, B.check(membre), ctx.channel);
        const own = new Set(B.owned(membre).map(b => b.id));
        const lines = B.FAMILIES.map(f => {
          const v = f.value(ctx.cfg, membre), all = B.ALL.filter(b => b.family === f), next = all.find(b => !own.has(b.id));
          return `${f.emoji} ${all.map(b => (own.has(b.id) ? `**${b.name}** ✅` : `${b.name} 🔒`)).join(" · ")}\n> ${next ? f.key === "boost" ? "Booste le serveur pour le débloquer" : `${bar(v / next.n, 10)} ${f.show(v)}, prochain à ${f.goal ? f.goal(next.n) : num(next.n)}` : "Tout débloqué 🎉"}`;
        });
        return ctx.reply(ctx.card({ title: `🏅 Badges de ${membre.displayName}`, thumb: membre.user.displayAvatarURL({ size: 256 }), desc: lines, footer: `${own.size} / ${B.ALL.length} badges` }));
      },
    },
  ],
};
