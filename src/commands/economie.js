const { roleBlock, isDangerous } = require("../core/perms");
const { num, ts, randInt, pick, chunk } = require("../core/util");

const medal = i => ["🥇", "🥈", "🥉"][i] || `\`${i + 1}\``;
const user = (cfg, id) => (cfg.eco.users[id] ||= { money: 0, daily: 0, streak: 0, work: 0 });
const cash = (cfg, n) => `**${num(n)}** ${cfg.eco.currency}`;
const JOBS = ["livré des pizzas", "réparé un serveur", "promené des chiens", "animé un live", "codé un bot", "gagné un tournoi", "vendu des limonades", "monté une vidéo"];

module.exports = {
  category: "economie",
  commands: [
    { name: "solde", aliases: ["balance", "bal", "argent"], desc: "Voir ton argent", options: [{ name: "membre", type: "member", desc: "Membre (toi par défaut)" }], async run(ctx, { membre = ctx.member }) { const u = ctx.cfg.eco.users[membre.id]; return ctx.reply(ctx.card({ author: { name: membre.displayName, iconURL: membre.user.displayAvatarURL({ size: 64 }) }, desc: `# ${num(u?.money)} ${ctx.cfg.eco.currency}`, fields: [["🔥 Série quotidienne", `${u?.streak || 0} jour(s)`]] })); } },
    {
      name: "daily", aliases: ["quotidien"], desc: "Récupérer ta récompense du jour (plus grosse si tu reviens chaque jour)",
      async run(ctx) {
        const u = user(ctx.cfg, ctx.user.id), since = Date.now() - u.daily;
        if (since < 792e5) ctx.fail(`Déjà récupérée. Reviens ${ts(u.daily + 792e5)}.`);
        u.streak = since < 1728e5 ? u.streak + 1 : 1; u.daily = Date.now(); const gain = 200 + Math.min(u.streak, 14) * 25; u.money += gain; ctx.save();
        return ctx.reply(ctx.card({ title: "🎁 Récompense du jour", desc: `Tu gagnes ${cash(ctx.cfg, gain)} !\n🔥 Série : **${u.streak}** jour(s)`, footer: `Solde : ${num(u.money)}` }));
      },
    },
    { name: "travail", aliases: ["work"], desc: "Travailler pour gagner de l'argent (toutes les heures)", async run(ctx) { const u = user(ctx.cfg, ctx.user.id); if (Date.now() - u.work < 36e5) ctx.fail(`Tu es fatigué. Reviens ${ts(u.work + 36e5)}.`); const g = randInt(40, 140); u.work = Date.now(); u.money += g; ctx.save(); return ctx.reply(ctx.card({ desc: `💼  Tu as ${pick(JOBS)} et gagné ${cash(ctx.cfg, g)}.`, time: false })); } },
    {
      name: "payer", aliases: ["pay"], desc: "Donner de l'argent virtuel à un membre", options: [{ name: "membre", type: "member", required: true, desc: "Membre" }, { name: "montant", type: "int", min: 1, max: 100000000, required: true, desc: "Montant" }], examples: ["payer @membre 100"],
      async run(ctx, { membre, montant }) { if (membre.id === ctx.user.id || membre.user.bot) ctx.fail("Choisis un autre membre."); const a = user(ctx.cfg, ctx.user.id); if (a.money < montant) ctx.fail(`Tu n'as que ${cash(ctx.cfg, a.money)}.`); a.money -= montant; user(ctx.cfg, membre.id).money += montant; ctx.save(); return ctx.ok(`${ctx.user} donne ${cash(ctx.cfg, montant)} à ${membre}.`); },
    },
    { name: "top-argent", aliases: ["richesse"], desc: "Classement des plus riches", async run(ctx) { const l = Object.entries(ctx.cfg.eco.users).filter(x => x[1].money > 0).sort((a, b) => b[1].money - a[1].money).slice(0, 100); return ctx.pages((l.length ? chunk(l, 10) : [[]]).map((p, n) => ctx.card({ title: "🪙 Les plus riches", desc: p.map(([id, u], i) => `${medal(n * 10 + i)} <@${id}> · ${cash(ctx.cfg, u.money)}`).join("\n") || "Personne pour l'instant." }))); } },
    { name: "boutique", aliases: ["shop"], desc: "Voir les rôles à acheter avec l'argent du serveur", async run(ctx) { const s = ctx.cfg.eco.shop.filter(x => ctx.guild.roles.cache.has(x.role)); return ctx.reply(ctx.card({ title: "🛍️ Boutique", desc: s.map((x, i) => `\`${i + 1}\` <@&${x.role}> · ${cash(ctx.cfg, x.price)}`).join("\n") || "La boutique est vide.", footer: s.length ? `${ctx.prefix}acheter <numéro>` : undefined })); } },
    {
      name: "acheter", aliases: ["buy"], desc: "Acheter un rôle de la boutique", options: [{ name: "numero", type: "int", min: 1, required: true, desc: "Numéro dans la boutique" }], examples: ["acheter 1"],
      async run(ctx, { numero }) {
        const x = ctx.cfg.eco.shop.filter(y => ctx.guild.roles.cache.has(y.role))[numero - 1] || ctx.fail("Ce numéro n'existe pas."), role = ctx.guild.roles.cache.get(x.role), u = user(ctx.cfg, ctx.user.id);
        if (ctx.member.roles.cache.has(role.id)) ctx.fail("Tu as déjà ce rôle."); if (isDangerous(role.permissions)) ctx.fail("Ce rôle n'est plus en vente."); if (u.money < x.price) ctx.fail(`Il te manque ${cash(ctx.cfg, x.price - u.money)}.`);
        u.money -= x.price; // débité avant l'appel à Discord pour bloquer un double achat
        try { await ctx.member.roles.add(role, "Boutique"); } catch (e) { u.money += x.price; throw e; }
        ctx.save(); return ctx.ok(`Tu as acheté ${role} pour ${cash(ctx.cfg, x.price)}.`);
      },
    },
    {
      name: "boutique-gerer", aliases: ["shop-edit"], level: 3, desc: "Ajouter ou retirer un rôle de la boutique", options: [{ name: "action", type: "choice", choices: ["add", "del"], required: true, desc: "Que faire ?" }, { name: "prix", type: "int", min: 1, max: 100000000, desc: "Prix" }, { name: "role", type: "role", desc: "Rôle" }], examples: ["boutique-gerer add 1000 @VIP", "boutique-gerer del @VIP"],
      async run(ctx, { action, prix, role }) {
        const s = ctx.cfg.eco; if (!role) ctx.fail("Il manque un argument : **role**.");
        if (action === "del") { if (!s.shop.some(x => x.role === role.id)) ctx.fail("Ce rôle n'est pas en vente."); s.shop = s.shop.filter(x => x.role !== role.id); ctx.save(); return ctx.ok(`${role} n'est plus en vente.`); }
        if (!prix) ctx.fail("Il manque un argument : **prix**."); const why = roleBlock(ctx.member, role); if (why) ctx.fail(why); if (isDangerous(role.permissions)) ctx.fail("Ce rôle a des permissions dangereuses.");
        s.shop = [...s.shop.filter(x => x.role !== role.id), { role: role.id, price: prix }]; ctx.save(); return ctx.ok(`${role} est en vente pour ${cash(ctx.cfg, prix)}.`);
      },
    },
    { name: "eco-gerer", level: 3, desc: "Donner ou retirer de l'argent virtuel à un membre", options: [{ name: "membre", type: "member", required: true, desc: "Membre" }, { name: "montant", type: "int", min: -100000000, max: 100000000, required: true, desc: "Montant (négatif pour retirer)" }], examples: ["eco-gerer @membre 500"], async run(ctx, { membre, montant }) { const u = user(ctx.cfg, membre.id); u.money = Math.max(0, u.money + montant); ctx.save(); return ctx.ok(`${membre} a maintenant ${cash(ctx.cfg, u.money)}.`); } },
  ],
};
