const { PermissionFlagsBits: P, ChannelType } = require("discord.js");
const ui = require("../core/ui");
const { askModal } = require("../core/handler");
const { MODULES, PUNISH, panic, raid } = require("../features/security");
const { TYPES } = require("../features/logs");
const { publishVerify } = require("../features/welcome");
const { isDangerous, permNames, blockReason, roleBlock, levelOf } = require("../core/perms");
const { record } = require("../features/logs");
const { parseDuration, parseRate, fmtDuration, ts, chunk, bar, plural, truncate } = require("../core/util");

const STATE = { off: "⚫ Désactivé", on: "🟢 Activé", max: "🔴 Maximum" };
const keys = Object.keys(MODULES);
const rate = m => `${m.n} / ${fmtDuration(m.per)}`;

function overview(ctx, selected) {
  const s = ctx.cfg.security, active = keys.filter(k => s.modules[k].state !== "off").length;
  return ctx.card({
    title: "🛡️ Centre de sécurité", thumb: ctx.guild.iconURL({ size: 256 }), color: active === keys.length ? ui.C.ok : active ? ui.C.warn : ui.C.error,
    desc: [`${bar(active / keys.length, 18)}  **${active}/${keys.length}** protections actives`, "", "🟢 **Activé** : bloque tout le monde sauf la whitelist", "🔴 **Maximum** : bloque tout le monde sauf les owners", ""],
    fields: [
      ...keys.map(k => [`${MODULES[k].emoji} ${MODULES[k].name}${k === selected ? "  ◀" : ""}`, `${STATE[s.modules[k].state]}\n\`${rate(s.modules[k])}\` · ${PUNISH[s.modules[k].punish]}`]),
      ["📡 Alertes", `${ctx.cfg.logs.raid ? `<#${ctx.cfg.logs.raid}>` : "⚠️ aucun salon"}${s.ping ? ` · <@&${s.ping}>` : ""}`], ["🐣 Âge minimum", s.minAge ? fmtDuration(s.minAge) : "Aucun"], ["🤝 Whitelist", `${s.whitelist.users.length} membre(s), ${s.whitelist.roles.length} rôle(s)`],
    ],
  });
}
const permWarning = ctx => {
  const me = ctx.guild.members.me, need = [P.ViewAuditLog, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.KickMembers, P.BanMembers, P.ManageGuild, P.ModerateMembers].filter(p => !me.permissions.has(p));
  const out = [];
  if (need.length) out.push(`Il me manque : **${permNames(need).join(", ")}**.`);
  const above = ctx.guild.roles.cache.filter(r => r.comparePositionTo(me.roles.highest) > 0 && isDangerous(r.permissions));
  if (above.size) out.push(`Rôles dangereux au-dessus du mien, que je ne peux pas neutraliser : ${above.first(5).join(" ")}`);
  return out;
};

module.exports = {
  category: "securite",
  commands: [
    {
      name: "antiraid", aliases: ["secur", "security", "antinuke"], level: 4, locked: true, desc: "Panneau de sécurité : règle chaque protection, ou active tout d'un coup",
      options: [{ name: "mode", type: "choice", choices: ["on", "max", "off"], desc: "Appliquer à toutes les protections" }], examples: ["antiraid", "antiraid on"],
      async run(ctx, { mode }) {
        const s = ctx.cfg.security;
        if (mode) {
          if (mode === "off" && !await ctx.confirm("Toutes les protections antiraid vont être **désactivées**. Le serveur ne sera plus protégé.")) return;
          for (const k of keys) s.modules[k].state = mode;
          ctx.save();
          const w = mode === "off" ? [] : permWarning(ctx);
          return ctx.reply({ embeds: [overview(ctx), ...w.map(t => ui.warn(ctx.guild, t))] });
        }
        let sel = keys[0];
        return ctx.panel(() => {
          const m = s.modules[sel];
          return {
            embeds: [overview(ctx, sel), ...permWarning(ctx).map(t => ui.warn(ctx.guild, t))],
            components: [
              ui.row(ui.select("_mod", "Choisis une protection", keys.map(k => ({ label: MODULES[k].name, value: k, desc: MODULES[k].desc, emoji: MODULES[k].emoji, def: k === sel })))),
              ui.row(["off", "on", "max"].map(x => ui.button(`_s:${x}`, { off: "Désactiver", on: "Activer", max: "Maximum" }[x], { off: "grey", on: "green", max: "red" }[x], undefined, m.state === x)), ui.button("_rate", "Sensibilité", "blue", "🎚️")),
              ui.row(ui.select("_p", "Sanction", Object.keys(PUNISH).filter(p => sel !== "antijoin" || p !== "derank").map(p => ({ label: `Sanction : ${PUNISH[p]}`, value: p, def: m.punish === p })))),
              ui.row(ui.button("_all", "Tout activer", "green", "🛡️"), ui.button("_close", "Fermer", "grey", "✖️")),
            ],
          };
        }, async c => {
          const m = s.modules[sel];
          if (c.customId === "_mod") sel = c.values[0];
          else if (c.customId.startsWith("_s:")) m.state = c.customId.slice(3);
          else if (c.customId === "_p") m.punish = c.values[0];
          else if (c.customId === "_all") for (const k of keys) { if (s.modules[k].state === "off") s.modules[k].state = "on"; }
          else if (c.customId === "_close") return "stop";
          else if (c.customId === "_rate") {
            const r = await askModal(c, `Sensibilité · ${MODULES[sel].name}`, [{ id: "v", label: "Nombre / durée", value: `${m.n}/${fmtDuration(m.per).replace("min", "m").replace(/ /g, "")}`, required: true, placeholder: "3/1m = sanction à la 3e action en 1 minute" }]);
            if (r) { const p = parseRate(r.v); if (!p) ctx.fail("Format attendu : `3/1m`, `5/10s`, `2/1h`."); Object.assign(m, p); }
          }
          ctx.save();
        });
      },
    },
    {
      name: "protection", aliases: ["punition"], level: 4, locked: true, desc: "Régler une protection antiraid en une ligne",
      options: [{ name: "module", type: "choice", choices: keys, required: true, desc: "Protection à régler" }, { name: "valeur", type: "string", required: true, desc: "on, off, max, une sensibilité (3/1m) ou une sanction (derank, kick, ban, mute)" }],
      examples: ["protection antiban 3/1m", "protection antibot max", "protection antirole ban"],
      async run(ctx, { module, valeur }) {
        const m = ctx.cfg.security.modules[module], v = valeur.toLowerCase(), r = parseRate(v);
        if (STATE[v]) m.state = v; else if (PUNISH[v]) { if (module === "antijoin" && v === "derank") ctx.fail("L'antiraid d'arrivées accepte `kick`, `ban` ou `mute`."); m.punish = v; } else if (r) Object.assign(m, r);
        else ctx.fail("Valeur invalide. Utilise `on`, `off`, `max`, une sensibilité comme `3/1m`, ou `derank`, `kick`, `ban`, `mute`.");
        ctx.save();
        return ctx.ok(`**${MODULES[module].name}** : ${STATE[m.state]} · seuil \`${rate(m)}\` · sanction : ${PUNISH[m.punish]}`);
      },
    },
    {
      name: "whitelist", aliases: ["wl"], level: 4, locked: true, desc: "Voir la whitelist, ou y ajouter un membre ou un rôle de confiance",
      options: [{ name: "cible", type: "target", desc: "Membre ou rôle à ajouter" }], examples: ["whitelist", "wl @Admin"],
      async run(ctx, { cible }) {
        const wl = ctx.cfg.security.whitelist;
        if (!cible) return ctx.reply(ctx.card({ title: "🤝 Whitelist antiraid", desc: "Ces membres et rôles passent les protections en mode **Activé** (pas en **Maximum**).", fields: [["Membres", wl.users.map(u => `<@${u}>`).join("\n") || "Aucun"], ["Rôles", wl.roles.map(r => `<@&${r}>`).join("\n") || "Aucun"]] }));
        const list = cible.user ? wl.users : wl.roles;
        if (cible.id === ctx.guild.id) ctx.fail("Mettre @everyone en whitelist désactiverait l'antiraid.");
        if (list.includes(cible.id)) ctx.fail(`${cible} est déjà en whitelist.`);
        list.push(cible.id); ctx.save();
        return ctx.ok(`${cible} est maintenant en whitelist antiraid. Cela ne donne accès à aucune commande.`);
      },
    },
    {
      name: "unwhitelist", aliases: ["unwl"], level: 4, locked: true, desc: "Retirer quelqu'un ou un rôle de la whitelist (« tout » pour la vider)",
      options: [{ name: "cible", type: "string", required: true, desc: "Mention, ID, ou « tout »" }], examples: ["unwl @Admin", "unwl tout"],
      async run(ctx, { cible }) {
        const wl = ctx.cfg.security.whitelist;
        if (cible.toLowerCase() === "tout") { wl.users = []; wl.roles = []; ctx.save(); return ctx.ok("La whitelist est vide."); }
        const id = (cible.match(/\d{17,20}/) || [])[0];
        if (!id || !wl.users.includes(id) && !wl.roles.includes(id)) ctx.fail("Cette mention ou cet ID n'est pas dans la whitelist.");
        wl.users = wl.users.filter(x => x !== id); wl.roles = wl.roles.filter(x => x !== id); ctx.save();
        return ctx.ok("Retiré de la whitelist.");
      },
    },
    {
      name: "raidping", level: 4, desc: "Rôle à mentionner à chaque alerte antiraid (vide pour retirer)", options: [{ name: "role", type: "role", desc: "Rôle à prévenir" }], examples: ["raidping @Staff"],
      async run(ctx, { role }) { ctx.cfg.security.ping = role?.id || null; ctx.save(); return ctx.ok(role ? `${role} sera mentionné à chaque alerte.` : "Plus aucun rôle n'est mentionné."); },
    },
    {
      name: "age-minimum", aliases: ["creationlimit", "agemin"], level: 4, desc: "Expulser à l'arrivée les comptes Discord trop récents",
      options: [{ name: "duree", type: "string", required: true, desc: "Âge minimum (ex. 7j) ou off" }], examples: ["age-minimum 7j", "age-minimum off"], bot: [P.KickMembers],
      async run(ctx, { duree }) {
        const ms = duree.toLowerCase() === "off" ? 0 : parseDuration(duree) ?? ctx.fail("Durée invalide. Exemple : `7j`, ou `off`.");
        ctx.cfg.security.minAge = ms; ctx.save();
        return ctx.ok(ms ? `Les comptes créés depuis moins de **${fmtDuration(ms)}** seront expulsés à l'arrivée.` : "Plus de limite d'âge.");
      },
    },
    {
      name: "blacklist", aliases: ["bl"], level: 4, desc: "Bannir définitivement quelqu'un : il est rebanni s'il revient", bot: [P.BanMembers],
      options: [{ name: "membre", type: "user", desc: "Utilisateur (mention ou ID)" }, { name: "raison", type: "text", desc: "Raison" }], examples: ["bl @membre scam", "bl"],
      async run(ctx, { membre, raison }) {
        const bl = ctx.cfg.security.blacklist;
        if (!membre) {
          const list = Object.entries(bl);
          if (!list.length) return ctx.reply(ctx.card({ title: "⛔ Liste noire", desc: "Personne n'est en liste noire." }));
          return ctx.pages(chunk(list, 10).map(p => ctx.card({ title: "⛔ Liste noire", desc: p.map(([id, b]) => `<@${id}> \`${id}\`\n> ${b.reason} · par <@${b.by}> ${ts(b.at)}`).join("\n"), footer: plural(list.length, "personne") })));
        }
        if (bl[membre.id]) ctx.fail("Cette personne est déjà en liste noire.");
        const m = await ctx.guild.members.fetch(membre.id).catch(() => null);
        if (m) { const why = blockReason(ctx.member, m); if (why) ctx.fail(why); } else if (membre.id === ctx.user.id || membre.id === ctx.guild.ownerId) ctx.fail("Action impossible sur cette personne.");
        const reason = raison || "Aucune raison donnée";
        await ctx.guild.bans.create(membre.id, { reason: `Liste noire : ${reason}`.slice(0, 500) });
        bl[membre.id] = { by: ctx.user.id, reason: truncate(reason, 300), at: Date.now() }; ctx.save();
        record(ctx.guild, { type: "blacklist", user: membre, mod: ctx.user, reason });
        return ctx.ok(`**${membre.username}** est banni et en liste noire.`);
      },
    },
    {
      name: "unblacklist", aliases: ["unbl"], level: 4, desc: "Retirer quelqu'un de la liste noire (il reste banni)", options: [{ name: "membre", type: "user", required: true, desc: "Utilisateur (mention ou ID)" }], examples: ["unbl 123456789012345678"],
      async run(ctx, { membre }) { if (!ctx.cfg.security.blacklist[membre.id]) ctx.fail("Cette personne n'est pas en liste noire."); delete ctx.cfg.security.blacklist[membre.id]; ctx.save(); return ctx.ok(`**${membre.username}** n'est plus en liste noire. Utilise \`${ctx.prefix}unban\` pour lever le bannissement.`); },
    },
    {
      name: "panique", aliases: ["panic", "lockdown"], level: 3, desc: "Urgence : ferme tout le serveur d'un coup, puis remet tout comme avant", bot: [P.ManageChannels, P.ManageRoles, P.ManageGuild], cooldown: 10,
      options: [{ name: "etat", type: "choice", choices: ["on", "off"], required: true, desc: "Activer ou arrêter" }], examples: ["panique on", "panique off"],
      async run(ctx, { etat }) {
        const active = ctx.cfg.security.panic;
        if (etat === "on") {
          if (active) ctx.fail(`Le mode panique est déjà actif ${ts(active.at)}.`);
          if (!await ctx.confirm("**Tous les salons vont être fermés** à @everyone, les invitations coupées si possible et la vérification mise au maximum.\nL'état actuel est mémorisé et sera remis avec `panique off`.", { label: "Fermer le serveur" })) return;
          const n = await panic(ctx.guild, true, ctx.user.id);
          return ctx.reply(ctx.card({ color: ui.C.raid, title: "🚨 Mode panique activé", desc: `**${n}** salons fermés. Tape \`${ctx.prefix}panique off\` quand tout est calme.\n\nUn rôle qui autorise explicitement l'écriture dans un salon peut encore y écrire.` }));
        }
        if (!active) ctx.fail("Le mode panique n'est pas actif.");
        const n = await panic(ctx.guild, false); raid.delete(ctx.guild.id);
        return ctx.ok(`Fin du mode panique : **${n}** salons remis comme avant.`);
      },
    },
    {
      name: "audit", aliases: ["scan", "securitescore"], level: 3, desc: "Analyser la sécurité du serveur : note sur 100 et corrections conseillées", cooldown: 10,
      async run(ctx) {
        const g = ctx.guild, me = g.members.me, s = ctx.cfg.security, checks = [];
        const test = (pts, good, yes, no) => checks.push({ pts, good, text: good ? yes : no });
        const admins = g.members.cache.filter(m => !m.user.bot && m.permissions.has(P.Administrator)), adminBots = g.members.cache.filter(m => m.user.bot && m.id !== me.id && m.permissions.has(P.Administrator));
        const active = keys.filter(k => s.modules[k].state !== "off").length;
        test(25, active === keys.length, "Toutes les protections antiraid sont actives", `Antiraid incomplet (${active}/${keys.length}) → \`${ctx.prefix}antiraid on\``);
        test(15, !isDangerous(g.roles.everyone.permissions), "@everyone n'a aucune permission dangereuse", `@everyone a des permissions dangereuses : ${permNames(g.roles.everyone.permissions).filter(n => /Gérer|Bannir|Expulser|Administrateur|everyone|Exclure/.test(n)).join(", ")}`);
        test(10, admins.size <= 5, `${plural(admins.size, "administrateur")}, c'est raisonnable`, `${admins.size} administrateurs : limite ce rôle à 5 personnes maximum`);
        test(10, adminBots.size === 0, "Aucun autre bot n'est administrateur", `${adminBots.size} bot(s) administrateur(s) : ${adminBots.first(5).join(" ")}`);
        test(10, permWarning(ctx).length === 0, "J'ai toutes les permissions et un rôle assez haut", permWarning(ctx).join(" "));
        test(10, g.verificationLevel >= 2, "Le niveau de vérification est correct", "Niveau de vérification trop bas (Paramètres → Configuration de sécurité)");
        test(5, g.mfaLevel === 1, "La double authentification est exigée pour le staff", "Exige la double authentification pour la modération (Paramètres → Configuration de sécurité)");
        test(5, !!ctx.cfg.logs.raid && g.channels.cache.has(ctx.cfg.logs.raid), "Les alertes antiraid ont un salon", `Aucun salon d'alertes → \`${ctx.prefix}logs-auto\``);
        test(5, require("../core/store").backups.list(g.id).length > 0, "Une sauvegarde du serveur existe", `Aucune sauvegarde → \`${ctx.prefix}backup creer\``);
        test(5, ctx.cfg.automod.antispam.on && ctx.cfg.automod.antilink.on, "Antispam et antilien actifs", `Automodération incomplète → \`${ctx.prefix}automod\``);
        const score = checks.reduce((n, c) => n + (c.good ? c.pts : 0), 0), bad = checks.filter(c => !c.good).sort((a, b) => b.pts - a.pts);
        return ctx.reply(ctx.card({
          title: "🔍 Audit de sécurité", color: score >= 80 ? ui.C.ok : score >= 50 ? ui.C.warn : ui.C.error, thumb: g.iconURL({ size: 256 }),
          desc: [`# ${score} / 100`, bar(score / 100, 20)],
          fields: [bad.length && ["À corriger", truncate(bad.map(c => `❌ ${c.text} \`-${c.pts}\``).join("\n"), 1024), false], checks.some(c => c.good) && ["En ordre", checks.filter(c => c.good).map(c => `✅ ${c.text}`).join("\n"), false]],
        }));
      },
    },
    {
      name: "verification", aliases: ["verif"], level: 3, desc: "Publier le panneau de vérification anti-robot et choisir le rôle donné", bot: [P.ManageRoles],
      options: [{ name: "role", type: "role", required: true, desc: "Rôle donné après vérification" }, { name: "salon", type: "channel", kinds: [ChannelType.GuildText], desc: "Salon du panneau (ici par défaut)" }, { name: "mode", type: "choice", choices: ["captcha", "bouton"], desc: "captcha (conseillé) ou simple bouton" }, { name: "age", type: "duration", desc: "Âge minimum du compte (ex. 3j)" }],
      examples: ["verification @Membre #vérification captcha", "verification @Membre"],
      async run(ctx, { role, salon, mode = "captcha", age }) {
        const why = roleBlock(ctx.member, role); if (why) ctx.fail(why);
        if (isDangerous(role.permissions)) ctx.fail("Ce rôle a des permissions dangereuses : il ne doit pas être donné automatiquement.");
        const c = salon || ctx.channel;
        Object.assign(ctx.cfg.verify, { role: role.id, mode, minAge: age || 0 });
        await publishVerify(ctx.guild, c);
        return ctx.ok(`Vérification active dans ${c} : ${role} est donné après ${mode === "captcha" ? "un captcha" : "un clic"}${age ? `, comptes de plus de ${fmtDuration(age)} seulement` : ""}.\nPense à cacher les autres salons à @everyone.`);
      },
    },
    {
      name: "webhooks", aliases: ["clearwebhooks"], level: 4, desc: "Lister les webhooks du serveur et pouvoir tous les supprimer", bot: [P.ManageWebhooks],
      async run(ctx) {
        const list = await ctx.guild.fetchWebhooks();
        if (!list.size) return ctx.ok("Aucun webhook sur ce serveur.");
        const text = list.first(20).map(w => `• **${w.name}** dans <#${w.channelId}> · par ${w.owner ? `<@${w.owner.id}>` : "?"}`).join("\n");
        if (!await ctx.confirm(`**${list.size} webhook(s)** :\n${text}\n\nLes supprimer tous ? Les services qui les utilisent (alertes, flux…) ne pourront plus poster. C'est irréversible.`, { label: "Tout supprimer" })) return;
        let n = 0; for (const w of list.values()) if (await w.delete("Nettoyage").then(() => true, () => false)) n++;
        return ctx.ok(`${n} webhook(s) supprimé(s).`);
      },
    },
  ],
};
