const { ChannelType: T, PermissionFlagsBits: P, version } = require("discord.js");
const ui = require("../core/ui");
const { schedule, unschedule, progress } = require("../features/community");
const { LEVELS, levelOf, cmdLevel, permNames, DANGER } = require("../core/perms");
const { fmtDuration, ts, num, chunk, truncate, calc, plural, bar } = require("../core/util");

const reg = () => require("../core/registry");
const IMG = { size: 1024 };

function helpHome(ctx) {
  const { CATEGORIES, commands } = reg();
  return ctx.card({
    title: "📖 Centre d'aide", thumb: ctx.client.user.displayAvatarURL({ size: 256 }),
    desc: [`Bonjour ${ctx.user} ! J'ai **${commands.length} commandes**, à utiliser avec le préfixe \`${ctx.prefix}\`.`, "", ui.quote([`\`${ctx.prefix}help <commande>\` pour le détail d'une commande`, "`<obligatoire>`  `[facultatif]`", `Ton niveau : ${LEVELS[ctx.level].emoji} **${LEVELS[ctx.level].name}**`]), ""],
    fields: Object.entries(CATEGORIES).map(([k, c]) => [`${c.emoji} ${c.name}`, `${c.desc}\n\`${commands.filter(x => x.category === k).length} commandes\``]),
  });
}
function helpCat(ctx, key, page) {
  const { CATEGORIES, commands, usage } = reg(), c = CATEGORIES[key], pages = chunk(commands.filter(x => x.category === key), 8);
  return { max: pages.length, embed: ctx.card({ title: `${c.emoji} ${c.name}`, desc: `${c.desc}\n\n` + pages[page].map(x => `${LEVELS[cmdLevel(ctx.cfg, x)].emoji} **\`${usage(ctx.prefix, x)}\`**\n${x.desc}`).join("\n\n"), footer: `Page ${page + 1}/${pages.length}`, time: false }) };
}
function helpCmd(ctx, c) {
  const { CATEGORIES, usage } = reg(), l = LEVELS[cmdLevel(ctx.cfg, c)];
  return ctx.card({ title: `${CATEGORIES[c.category].emoji} ${ctx.prefix}${c.name}`, desc: c.desc, time: false, fields: [["Utilisation", `\`${usage(ctx.prefix, c)}\``, false], c.options.length && ["Arguments", c.options.map(o => `**${o.name}** · ${o.desc}${o.type === "choice" ? `\n> ${o.choices.map(x => `\`${x}\``).join(" ")}` : ""}`).join("\n"), false], c.examples.length && ["Exemples", c.examples.map(e => `\`${ctx.prefix}${e}\``).join("\n"), false], ["Niveau", `${l.emoji} ${l.name}`], c.aliases.length && ["Autres noms", c.aliases.map(a => `\`${a}\``).join(" ")]] });
}

module.exports = {
  category: "utile",
  commands: [
    {
      name: "help", aliases: ["aide", "h"], desc: "Centre d'aide interactif", options: [{ name: "commande", type: "string", desc: "Nom d'une commande" }], examples: ["help", "help ban"],
      async run(ctx, { commande }) {
        const { CATEGORIES, resolve, suggest } = reg();
        if (commande) { const n = commande.toLowerCase().replace(/^\W+/, ""), c = resolve(ctx.cfg.alias[n] || n); if (c) return ctx.reply(helpCmd(ctx, c)); const s = suggest(n); ctx.fail(`Commande inconnue.${s.length ? ` Tu voulais dire ${s.map(x => `\`${x.name}\``).join(" ou ")} ?` : ""}`); }
        let cat = null, page = 0;
        return ctx.panel(() => {
          const v = cat && helpCat(ctx, cat, page);
          return { embeds: [v ? v.embed : helpHome(ctx)], components: [ui.row(ui.select("_cat", "Choisis une catégorie", Object.entries(CATEGORIES).map(([k, c]) => ({ label: c.name, value: k, desc: c.desc, emoji: c.emoji, def: k === cat })))), ui.row(ui.button("_home", "Accueil", "grey", "🏠", !cat), ui.button("_prev", "", "grey", "◀️", !cat || page === 0), ui.button("_next", "", "grey", "▶️", !cat || page >= v.max - 1), ui.button("_close", "Fermer", "red"))] };
        }, async c => { if (c.customId === "_cat") { cat = c.values[0]; page = 0; } else if (c.customId === "_home") { cat = null; page = 0; } else if (c.customId === "_prev") page--; else if (c.customId === "_next") page++; else return "stop"; }, 300e3);
      },
    },
    {
      name: "helpall", desc: "Toutes les commandes, rangées par niveau de permission",
      async run(ctx) { const { commands } = reg(); return ctx.pages([0, 1, 2, 3, 4].map(l => [l, commands.filter(c => cmdLevel(ctx.cfg, c) === l)]).filter(x => x[1].length).map(([l, list]) => ctx.card({ title: `${LEVELS[l].emoji} ${LEVELS[l].name}`, desc: list.map(c => `\`${c.name}\``).join("  "), footer: plural(list.length, "commande") }))); },
    },
    { name: "ping", desc: "Vérifier la rapidité du bot", async run(ctx) { const t = Date.now(), m = await ctx.reply(ctx.card({ desc: "🏓  Mesure…", time: false })), api = Date.now() - t; const ws = ctx.client.ws.ping; await m.edit({ embeds: [pong()] }); function pong() { return ctx.card({ color: api < 400 ? ui.C.ok : ui.C.warn, title: "🏓 Pong !", fields: [["Réponse", `${api} ms`], ["Connexion", ws >= 0 ? `${Math.round(ws)} ms` : "—"], ["En ligne depuis", fmtDuration(process.uptime() * 1000)]] }); } } },
    {
      name: "serveur", aliases: ["serverinfo", "si"], desc: "Informations sur le serveur",
      async run(ctx) {
        const g = ctx.guild, count = t => g.channels.cache.filter(c => t.includes(c.type)).size, bots = g.members.cache.filter(m => m.user.bot).size;
        return ctx.reply(ctx.card({ title: g.name, thumb: g.iconURL(IMG), image: g.bannerURL(IMG), desc: g.description, fields: [["👑 Propriétaire", `<@${g.ownerId}>`], ["📅 Créé", ts(g.createdTimestamp, "D")], ["🆔 ID", `\`${g.id}\``], ["👥 Membres", `**${num(g.memberCount)}**\n${num(g.memberCount - bots)} humains · ${bots} bots`], ["💬 Salons", `${count([T.GuildText, T.GuildAnnouncement, T.GuildForum])} textuels\n${count([T.GuildVoice, T.GuildStageVoice])} vocaux`], ["🎭 Rôles", num(g.roles.cache.size - 1)], ["💎 Boosts", `${g.premiumSubscriptionCount || 0} (palier ${g.premiumTier})`], ["😀 Emojis", num(g.emojis.cache.size)], ["🔒 Vérification", ["Aucune", "Faible", "Moyenne", "Élevée", "Maximale"][g.verificationLevel]]] }));
      },
    },
    {
      name: "user", aliases: ["membre", "userinfo", "ui", "member"], desc: "Informations sur un membre", options: [{ name: "membre", type: "user", desc: "Membre ou ID (toi par défaut)" }], examples: ["user @membre"],
      async run(ctx, { membre = ctx.user }) {
        const m = await ctx.guild.members.fetch(membre.id).catch(() => null), roles = m?.roles.cache.filter(r => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position);
        const s = ctx.cfg.sanctions[membre.id]?.length || 0, xp = ctx.cfg.xp[membre.id], danger = m && permNames(m.permissions.toArray().filter(p => DANGER.includes(P[p])));
        return ctx.reply(ctx.card({ author: { name: membre.username, iconURL: membre.displayAvatarURL({ size: 64 }) }, title: m?.displayName || membre.globalName || membre.username, color: m?.displayColor || undefined, thumb: membre.displayAvatarURL(IMG), desc: `${membre}${membre.bot ? " · 🤖 bot" : ""}${m ? "" : "\n*N'est pas sur ce serveur*"}`, fields: [["🆔 ID", `\`${membre.id}\``], ["📅 Compte créé", ts(membre.createdTimestamp)], m && ["📥 Arrivé", ts(m.joinedTimestamp)], m && ["🔐 Niveau bot", `${LEVELS[levelOf(m)].emoji} ${LEVELS[levelOf(m)].name}`], ctx.level >= 1 && ["📋 Sanctions", String(s)], xp && ["📈 Niveau", String(progress(xp.xp).level)], roles?.size && [`🎭 Rôles (${roles.size})`, roles.first(20).join(" "), false], danger?.length && ["⚠️ Permissions sensibles", danger.join(", "), false]] }));
      },
    },
    { name: "avatar", aliases: ["pic", "pp"], desc: "Voir la photo de profil d'un membre en grand", options: [{ name: "membre", type: "user", desc: "Membre (toi par défaut)" }], async run(ctx, { membre = ctx.user }) { const u = membre.displayAvatarURL({ size: 4096 }); return ctx.reply({ embeds: [ctx.card({ title: `Avatar de ${membre.username}`, image: u, time: false })], components: [ui.row(ui.link(u, "Ouvrir"))] }); } },
    { name: "banner", aliases: ["banniere"], desc: "Voir la bannière d'un membre", options: [{ name: "membre", type: "user", desc: "Membre (toi par défaut)" }], async run(ctx, { membre = ctx.user }) { const u = (await membre.fetch(true)).bannerURL({ size: 4096 }); if (!u) ctx.fail("Ce membre n'a pas de bannière."); return ctx.reply(ctx.card({ title: `Bannière de ${membre.username}`, image: u, time: false })); } },
    { name: "roleinfo", aliases: ["role"], desc: "Informations sur un rôle", options: [{ name: "role", type: "role", required: true, desc: "Rôle" }], examples: ["roleinfo VIP"], async run(ctx, { role }) { return ctx.reply(ctx.card({ color: role.colors.primaryColor || undefined, title: `🎭 ${role.name}`, fields: [["Membres", num(role.members.size)], ["Position", `${role.position}/${ctx.guild.roles.cache.size - 1}`], ["Couleur", role.hexColor], ["Créé", ts(role.createdTimestamp)], ["Mentionnable", role.mentionable ? "Oui" : "Non"], ["Affiché à part", role.hoist ? "Oui" : "Non"], ["Permissions", truncate(permNames(role.permissions).join(", ") || "Aucune", 1000), false]] })); } },
    {
      name: "membres", aliases: ["rolemembers", "alladmins", "botadmins", "allbots", "boosters"], level: 1, desc: "Lister les admins, bots, boosters ou membres d'un rôle", options: [{ name: "type", type: "choice", choices: ["admins", "bots", "boosters"], desc: "Type de liste" }, { name: "role", type: "role", desc: "Ou un rôle" }], examples: ["membres admins", "membres @VIP"],
      async run(ctx, { type, role }) {
        type ||= { alladmins: "admins", botadmins: "bots", allbots: "bots", boosters: "boosters" }[ctx.usedName]; if (!type && !role) ctx.fail("Choisis `admins`, `bots`, `boosters`, ou un rôle.");
        const test = role ? m => m.roles.cache.has(role.id) : { admins: m => m.permissions.has(P.Administrator), bots: m => m.user.bot, boosters: m => !!m.premiumSince }[type], l = [...ctx.guild.members.cache.filter(test).values()];
        return ctx.pages((l.length ? chunk(l, 20) : [[]]).map(p => ctx.card({ title: `👥 ${role ? role.name : type[0].toUpperCase() + type.slice(1)}`, desc: p.map(m => `${m} \`${m.user.username}\`${m.user.bot && m.permissions.has(P.Administrator) ? " ⚠️ admin" : ""}`).join("\n") || "Personne.", footer: plural(l.length, "membre") })));
      },
    },
    { name: "calc", aliases: ["calcul"], desc: "Calculatrice", options: [{ name: "calcul", type: "text", required: true, desc: "Opération" }], examples: ["calc (12 + 8) * 3"], async run(ctx, { calcul }) { let r; try { r = calc(calcul); } catch (e) { ctx.fail(e.message); } return ctx.reply(ctx.card({ desc: `🧮  \`${truncate(calcul, 160)}\` = **${Number(r.toPrecision(12)).toLocaleString("fr-FR", { maximumFractionDigits: 10 })}**`, time: false })); } },
    { name: "rappel", aliases: ["remind", "reminder"], desc: "Te rappeler quelque chose plus tard", options: [{ name: "duree", type: "duration", required: true, desc: "Dans combien de temps (ex. 2h)" }, { name: "texte", type: "text", required: true, desc: "Quoi ?" }], examples: ["rappel 2h Sortir la pizza"], async run(ctx, { duree, texte }) { if (duree > 365 * 864e5) ctx.fail("Un an maximum."); if (ctx.cfg.tasks.filter(t => t.type === "remind" && t.user === ctx.user.id).length >= 20) ctx.fail("Tu as déjà 20 rappels."); const at = Date.now() + duree; schedule(ctx.guild.id, "remind", at, { user: ctx.user.id, channel: ctx.channel.id, text: truncate(texte, 1000), created: Date.now() }); return ctx.ok(`Je te le rappelle ${ts(at)} : **${truncate(texte, 200)}**`); } },
    { name: "rappels", desc: "Voir ou annuler tes rappels", options: [{ name: "annuler", type: "int", min: 1, desc: "Numéro du rappel à annuler" }], async run(ctx, { annuler }) { const l = ctx.cfg.tasks.filter(t => t.type === "remind" && t.user === ctx.user.id).sort((a, b) => a.at - b.at); if (annuler) { const t = l[annuler - 1] || ctx.fail("Ce rappel n'existe pas."); unschedule(ctx.guild.id, x => x.id === t.id); return ctx.ok("Rappel annulé."); } return ctx.reply(ctx.card({ title: "⏰ Tes rappels", desc: l.map((t, i) => `\`${i + 1}\` ${ts(t.at)} · ${truncate(t.text, 100)}`).join("\n") || "Aucun rappel." })); } },
    { name: "stats", desc: "Activité du serveur : messages, vocal, membres les plus actifs", async run(ctx) { const x = Object.entries(ctx.cfg.xp), sum = k => x.reduce((a, [, u]) => a + u[k], 0), top = k => x.filter(a => a[1][k]).sort((a, b) => b[1][k] - a[1][k]).slice(0, 5), best = top("msgs"), voc = top("voice"); return ctx.reply(ctx.card({ title: "📊 Activité du serveur", desc: ctx.cfg.levels.on ? null : `⚠️ L'activité est mesurée quand les niveaux sont actifs (\`${ctx.prefix}niveaux\`).`, fields: [["💬 Messages", num(sum("msgs"))], ["🔊 Vocal", fmtDuration(sum("voice") * 6e4)], ["🙋 Membres actifs", num(x.length)], ["Top messages", best.map(([id, u]) => `${bar(u.msgs / best[0][1].msgs, 8)} <@${id}> · ${num(u.msgs)}`).join("\n") || "—", false], ["Top vocal", voc.map(([id, u]) => `${bar(u.voice / voc[0][1].voice, 8)} <@${id}> · ${fmtDuration(u.voice * 6e4)}`).join("\n") || "—", false]] })); } },
    { name: "botinfo", aliases: ["bot"], desc: "Informations sur le bot et lien d'invitation", async run(ctx) { const url = ctx.client.generateInvite({ scopes: ["bot"], permissions: [P.Administrator] }); return ctx.reply({ embeds: [ctx.card({ title: ctx.client.user.username, thumb: ctx.client.user.displayAvatarURL(IMG), fields: [["Commandes", String(reg().commands.length)], ["Serveurs", num(ctx.client.guilds.cache.size)], ["En ligne depuis", fmtDuration(process.uptime() * 1000)], ["Mémoire", `${Math.round(process.memoryUsage().rss / 1048576)} Mo`], ["discord.js", version], ["Node.js", process.version]] })], components: [ui.row(ui.link(url, "Inviter le bot", "➕"))] }); } },
  ],
};

