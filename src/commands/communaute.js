const { ChannelType: T } = require("discord.js");
const ui = require("../core/ui");
const F = require("../features/community");
const { inviteStats, inviteCount } = require("../features/welcome");
const { log } = require("../features/logs");
const { ts, num, chunk, truncate, plural } = require("../core/util");

const TEXT = [T.GuildText, T.GuildAnnouncement];
const medal = i => ["🥇", "🥈", "🥉"][i] || `\`${i + 1}\``;
const msgId = s => (String(s || "").match(/(\d{17,20})$/) || [])[1];
const lastGiveaway = (ctx, id, ended) => {
  const list = Object.entries(ctx.cfg.giveaways).filter(([k, g]) => (id ? k === msgId(id) : g.channel === ctx.channel.id) && !!g.winners === ended);
  return list.at(-1)?.[0] || ctx.fail(id ? "Giveaway introuvable (ou pas dans le bon état)." : "Aucun giveaway trouvé dans ce salon. Donne l'ID ou le lien du message.");
};
const setChannel = (name, aliases, desc, apply) => ({
  name, aliases, level: 3, desc, options: [{ name: "salon", type: "channel", kinds: TEXT, desc: "Salon (vide pour désactiver)" }], examples: [`${name} #salon`],
  async run(ctx, { salon }) { apply(ctx.cfg, salon?.id || null); ctx.save(); return ctx.ok(salon ? `Salon réglé : ${salon}` : "Désactivé."); },
});

module.exports = {
  category: "communaute",
  commands: [
    {
      name: "giveaway", aliases: ["gstart", "gw"], level: 2, desc: "Lancer un giveaway avec bouton de participation",
      options: [{ name: "duree", type: "duration", required: true, desc: "Durée (ex. 1j)" }, { name: "gagnants", type: "int", min: 1, max: 20, required: true, desc: "Nombre de gagnants" }, { name: "role", type: "role", desc: "Rôle obligatoire pour participer" }, { name: "lot", type: "text", desc: "Le lot à gagner" }], examples: ["giveaway 1j 1 Nitro 1 mois", "giveaway 2h 3 @VIP Skin au choix"],
      async run(ctx, { duree, gagnants, role, lot }) {
        if (!lot) ctx.fail("Il manque un argument : **lot** (ce que l'on gagne).");
        if (duree < 1e4 || duree > 60 * 864e5) ctx.fail("La durée doit être entre 10 secondes et 60 jours.");
        await F.startGiveaway(ctx.channel, { prize: lot, dur: duree, n: gagnants, host: ctx.user.id, role: role?.id });
        await ctx.source.delete().catch(() => {});
      },
    },
    { name: "gend", aliases: ["end-giveaway"], level: 2, desc: "Terminer un giveaway tout de suite", options: [{ name: "message", type: "string", desc: "ID ou lien du giveaway (le dernier du salon par défaut)" }], async run(ctx, { message }) { const g = await F.endGiveaway(ctx.guild, lastGiveaway(ctx, message, false)); return ctx.ok(`Giveaway **${g.prize}** terminé.`); } },
    {
      name: "reroll", level: 2, desc: "Tirer un nouveau gagnant", options: [{ name: "message", type: "string", desc: "ID ou lien du giveaway (le dernier du salon par défaut)" }],
      async run(ctx, { message }) {
        const id = lastGiveaway(ctx, message, true), g = ctx.cfg.giveaways[id], [w] = await F.draw(ctx.guild, g, 1, g.winners);
        if (!w) ctx.fail("Il n'y a plus d'autre participant."); g.winners.push(w); ctx.save();
        return ctx.reply({ content: `🎉 Nouveau gagnant : <@${w}> remporte **${g.prize}** !`, allowedMentions: { users: [w] } });
      },
    },
    {
      name: "suggestion", aliases: ["suggest"], desc: "Proposer une idée, soumise au vote", options: [{ name: "idee", type: "text", required: true, desc: "Ton idée" }], examples: ["suggestion Ajouter un salon musique"], cooldown: 30,
      async run(ctx, { idee }) { const m = await F.suggest(ctx.member, idee); return ctx.ok(`Ta suggestion est publiée : ${m.url}`); },
    },
    setChannel("suggestion-salon", [], "Choisir le salon des suggestions", (c, id) => { c.suggestions.channel = id; }),
    {
      name: "sondage", aliases: ["poll"], level: 1, desc: "Créer un sondage : question | choix 1 | choix 2…", options: [{ name: "duree", type: "duration", desc: "Durée (24 h par défaut, de 1 h à 32 jours)" }, { name: "texte", type: "text", desc: "Question | choix 1 | choix 2 (10 maximum)" }], examples: ["sondage 1j Quel jeu ce soir ? | Minecraft | Valorant"],
      async run(ctx, { duree = 864e5, texte }) {
        const [q, ...a] = (texte || "").split("|").map(s => s.trim()).filter(Boolean);
        if (!q) ctx.fail("Il manque un argument : **texte** (question | choix 1 | choix 2).");
        if (a.length > 10) ctx.fail("10 choix maximum.");
        if (duree < 36e5 || duree > 32 * 864e5) ctx.fail("La durée doit être entre 1 heure et 32 jours.");
        const answers = (a.length ? a : ["Oui", "Non"]).map((t, i) => ({ text: truncate(t, 55), emoji: a.length ? ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"][i] : ["👍", "👎"][i] }));
        if (answers.length < 2) ctx.fail("Il faut au moins 2 choix.");
        await ctx.channel.send({ poll: { question: { text: truncate(q, 300) }, answers, duration: Math.round(duree / 36e5), allowMultiselect: false } });
        await ctx.source.delete().catch(() => {});
      },
    },
    {
      name: "invites", aliases: ["invitations"], desc: "Voir combien de personnes un membre a invitées", options: [{ name: "membre", type: "user", desc: "Membre (toi par défaut)" }], examples: ["invites @membre"],
      async run(ctx, { membre = ctx.user }) { const s = ctx.cfg.invites.stats[membre.id] || { total: 0, left: 0, fake: 0, bonus: 0 }, by = ctx.cfg.invites.by[membre.id]; return ctx.reply(ctx.card({ author: { name: membre.username, iconURL: membre.displayAvatarURL({ size: 64 }) }, title: `✉️ ${plural(inviteCount(s), "invitation")}`, fields: [["✅ Arrivées", num(s.total)], ["📤 Parties", num(s.left)], ["🐣 Comptes récents", num(s.fake)], ["🎁 Bonus", num(s.bonus)], by && ["Invité par", `<@${by.by}>`]] })); },
    },
    {
      name: "top-invites", aliases: ["topinvites"], desc: "Classement des meilleurs recruteurs",
      async run(ctx) { const l = Object.entries(ctx.cfg.invites.stats).map(([id, s]) => [id, inviteCount(s)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]); return ctx.pages((l.length ? chunk(l.slice(0, 100), 10) : [[]]).map((p, n) => ctx.card({ title: "🏆 Meilleurs recruteurs", desc: p.map(([id, c], i) => `${medal(n * 10 + i)} <@${id}> · **${num(c)}**`).join("\n") || "Personne pour l'instant." }))); },
    },
    { name: "invites-bonus", level: 3, desc: "Ajouter ou retirer des invitations à un membre", options: [{ name: "membre", type: "member", required: true, desc: "Membre" }, { name: "nombre", type: "int", min: -10000, max: 10000, required: true, desc: "Nombre (négatif pour retirer)" }], examples: ["invites-bonus @membre 5"], async run(ctx, { membre, nombre }) { const s = inviteStats(ctx.cfg, membre.id); s.bonus += nombre; ctx.save(); return ctx.ok(`${membre} a maintenant **${plural(inviteCount(s), "invitation")}**.`); } },
    {
      name: "starboard", level: 3, desc: "Mettre en avant les messages qui reçoivent des ⭐", options: [{ name: "salon", type: "channel", kinds: TEXT, desc: "Salon (vide pour désactiver)" }, { name: "minimum", type: "int", min: 1, max: 100, desc: "Nombre d'étoiles (3 par défaut)" }], examples: ["starboard #meilleurs-messages 3"],
      async run(ctx, { salon, minimum }) { const s = ctx.cfg.starboard; s.channel = salon?.id || null; if (minimum) s.n = minimum; ctx.save(); return ctx.ok(salon ? `Les messages avec **${s.n} ⭐** iront dans ${salon}.` : "Starboard désactivé."); },
    },
    { name: "afk", desc: "Signaler ton absence : le bot prévient ceux qui te mentionnent", options: [{ name: "raison", type: "text", desc: "Raison" }], examples: ["afk Je mange"], async run(ctx, { raison }) { ctx.cfg.afk[ctx.user.id] = { reason: truncate(raison || "Absent", 200), at: Date.now() }; ctx.save(); return ctx.reply(ctx.card({ desc: `💤  ${ctx.user} est absent : **${truncate(raison || "Absent", 200)}**`, time: false })); } },
    {
      name: "anniversaire", aliases: ["bday"], desc: "Enregistrer ton anniversaire, ou voir les prochains", options: [{ name: "date", type: "string", desc: "Jour/mois (ex. 24/07) ou off" }], examples: ["anniversaire 24/07"],
      async run(ctx, { date }) {
        const b = ctx.cfg.birthdays;
        if (!date) {
          const now = new Date(), next = v => { const [d, m] = v.split("/").map(Number), t = new Date(now.getFullYear(), m - 1, d); if (t < new Date(now.getFullYear(), now.getMonth(), now.getDate())) t.setFullYear(t.getFullYear() + 1); return +t; };
          const l = Object.entries(b).filter(([id]) => ctx.guild.members.cache.has(id)).map(([id, v]) => [id, v, next(v)]).sort((x, y) => x[2] - y[2]).slice(0, 10);
          return ctx.reply(ctx.card({ title: "🎂 Prochains anniversaires", desc: l.map(([id, v]) => `**${v}** · <@${id}>`).join("\n") || `Aucun. Ajoute le tien : \`${ctx.prefix}anniversaire 24/07\`` }));
        }
        if (/^off$/i.test(date)) { delete b[ctx.user.id]; ctx.save(); return ctx.ok("Ton anniversaire est oublié."); }
        const m = date.match(/^(\d{1,2})[/.-](\d{1,2})$/), d = m && new Date(2024, m[2] - 1, m[1]);
        if (!m || d.getMonth() !== m[2] - 1 || d.getDate() !== Number(m[1])) ctx.fail("Date invalide. Exemple : `24/07`.");
        b[ctx.user.id] = `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}`; ctx.save(); return ctx.ok(`C'est noté : le **${b[ctx.user.id]}** 🎂`);
      },
    },
    { name: "anniversaire-config", level: 3, desc: "Salon et rôle des anniversaires", options: [{ name: "salon", type: "channel", kinds: TEXT, required: true, desc: "Salon des souhaits" }, { name: "role", type: "role", desc: "Rôle donné pour la journée" }], examples: ["anniversaire-config #général"], async run(ctx, { salon, role }) { if (role) { const r = require("../core/perms").roleBlock(ctx.member, role); if (r) ctx.fail(r); } ctx.cfg.birthdayChannel = salon.id; ctx.cfg.birthdayRole = role?.id || null; ctx.save(); return ctx.ok(`Les anniversaires seront souhaités à 9 h dans ${salon}.`); } },
    {
      name: "report", aliases: ["signaler"], desc: "Signaler discrètement un membre à l'équipe", cooldown: 60, options: [{ name: "membre", type: "member", required: true, desc: "Membre" }, { name: "raison", type: "text", required: true, desc: "Ce qui s'est passé" }], examples: ["report @membre insultes en vocal"],
      async run(ctx, { membre, raison }) {
        await ctx.source.delete().catch(() => {});
        if (membre.id === ctx.user.id) ctx.fail("Tu ne peux pas te signaler toi-même.");
        const embed = ctx.card({ color: ui.C.error, title: "🚨 Signalement", thumb: membre.user.displayAvatarURL(), desc: raison, fields: [["Membre", `${membre}\n\`${membre.id}\``], ["Signalé par", `${ctx.user}`], ["Salon", `${ctx.channel}`]] });
        const c = ctx.guild.channels.cache.get(ctx.cfg.reportChannel), sent = c ? await c.send({ embeds: [embed] }).catch(() => null) : await log(ctx.guild, "mod", embed);
        if (!sent) ctx.fail("Les signalements ne sont pas configurés. Le staff doit choisir un salon avec `+report-salon`.");
        const p = { embeds: [ui.ok(ctx.guild, "Merci, l'équipe a reçu ton signalement.")] };
        const m = await ctx.channel.send(p); setTimeout(() => m.delete().catch(() => {}), 5000).unref();
      },
    },
    setChannel("report-salon", [], "Choisir le salon des signalements", (c, id) => { c.reportChannel = id; }),
    {
      name: "rep", desc: "Remercier un membre avec un point de réputation (1 par 12 h)", options: [{ name: "membre", type: "member", desc: "Membre à remercier (vide pour le classement)" }], examples: ["rep @membre"],
      async run(ctx, { membre }) {
        const r = ctx.cfg.rep;
        if (!membre) return ctx.reply(ctx.card({ title: "💖 Réputation", desc: Object.entries(r).filter(x => x[1].n).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([id, x], i) => `${medal(i)} <@${id}> · **${x.n}**`).join("\n") || "Personne n'a encore de réputation." }));
        if (membre.id === ctx.user.id || membre.user.bot) ctx.fail("Choisis quelqu'un d'autre 😉");
        const me = (r[ctx.user.id] ||= { n: 0, last: 0 }); if (Date.now() - me.last < 432e5) ctx.fail(`Tu pourras de nouveau remercier quelqu'un ${ts(me.last + 432e5)}.`);
        me.last = Date.now(); (r[membre.id] ||= { n: 0, last: 0 }).n++; ctx.save();
        return ctx.reply(ctx.card({ desc: `💖  ${ctx.user} remercie ${membre} ! Réputation : **${r[membre.id].n}**`, time: false }));
      },
    },
  ],
};

