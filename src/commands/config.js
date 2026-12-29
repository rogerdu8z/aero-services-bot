const { ChannelType: T, ActivityType } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { TYPES } = require("../features/logs");
const { MODULES } = require("../features/security");
const { RULES } = require("../features/automod");
const { LEVELS, cmdLevel, isOwner, botOwners } = require("../core/perms");
const { truncate, isUrl } = require("../core/util");
const { THEMES, themeOf } = require("../core/themes");
const { KINDS, refreshPanels } = require("../features/banners");
const cards = require("../features/cards");

const reg = () => require("../core/registry");
const isBotOwner = (ctx) => botOwners.has(ctx.user.id) || ctx.client.application?.owner?.id === ctx.user.id || ctx.client.application?.owner?.members?.has(ctx.user.id);
const show = (ctx, id) => (ctx.guild.roles.cache.has(id) ? `<@&${id}>` : `<@${id}>`);
const needCmd = (ctx, name) => reg().resolve(name.replace(/^\W+/, "")) || ctx.fail("Commande introuvable.");

function applyPresence(client) {
  const p = store.global().presence;
  client.user.setPresence({ status: p?.status || "online", activities: [p?.text ? { name: p.text, type: p.type, ...(p.type === ActivityType.Custom ? { state: p.text } : {}) } : { name: "custom", type: ActivityType.Custom, state: "🛡️ Protège ton serveur · +help" }] });
}

module.exports = {
  category: "config", applyPresence,
  commands: [
    {
      name: "config", aliases: ["settings", "parametres"], level: 3, desc: "Vue d'ensemble de tous les réglages du serveur",
      async run(ctx) {
        const c = ctx.cfg, s = c.security, on = Object.values(s.modules).filter(m => m.state !== "off").length, am = Object.keys(RULES).filter(k => c.automod[k].on).length, dot = x => (x ? "🟢" : "⚫"), salon = id => (id && ctx.guild.channels.cache.has(id) ? `<#${id}>` : "non réglé"), p = ctx.prefix;
        return ctx.reply(ctx.card({ title: "⚙️ Configuration", thumb: ctx.guild.iconURL({ size: 256 }), desc: `Préfixe \`${p}\` · accès **${c.private ? "réservé aux autorisés" : "ouvert aux commandes publiques"}**\n🎛️ Tout régler avec des boutons : \`${p}panel\``, fields: [
          [`${dot(on)} Antiraid`, `${on}/${Object.keys(MODULES).length} actives\n\`${p}antiraid\``], [`${dot(am)} Automod`, `${am}/${Object.keys(RULES).length} filtres\n\`${p}automod\``], [`${dot(c.antihack.phishing || c.antihack.duplicate || c.antihack.honeypot)} Antihack`, `\`${p}antihack\``],
          [`${dot(c.verify.role)} Vérification`, `${salon(c.verify.channel)}\n\`${p}verification\``], [`${dot(c.welcome.channel)} Bienvenue`, `${salon(c.welcome.channel)}\n\`${p}bienvenue\``], [`${dot(c.tickets.message)} Tickets`, `${salon(c.tickets.channel)}\n\`${p}ticket-setup\``],
          [`${dot(c.levels.on)} Niveaux`, `\`${p}niveaux\``], [`${dot(c.suggestions.channel)} Suggestions`, `${salon(c.suggestions.channel)}\n\`${p}suggestion-salon\``], [`${dot(c.tempvoc.hub)} Vocaux temporaires`, `${salon(c.tempvoc.hub)}\n\`${p}tempvoc on\``],
          [`${dot(c.starboard.channel)} Starboard`, `${salon(c.starboard.channel)}\n\`${p}starboard\``], [`${dot(c.autobackup)} Sauvegarde auto`, `\`${p}backup auto 1j\``], ["🔐 Accès", `${Object.keys(c.perms).length} règle(s)\n\`${p}perms\``],
          ["📁 Logs", Object.entries(TYPES).map(([k, t]) => `${t.emoji} ${t.name} : ${salon(c.logs[k])}`).join("\n"), false],
        ] }));
      },
    },
    { name: "prefix", aliases: ["setprefix"], level: 3, desc: "Voir ou changer le préfixe", options: [{ name: "nouveau", type: "string", desc: "Nouveau préfixe (1 à 3 caractères)" }], examples: ["prefix !"], async run(ctx, { nouveau }) { if (!nouveau) return ctx.reply(ctx.card({ desc: `Le préfixe est \`${ctx.prefix}\`.`, time: false })); if (nouveau.length > 3 || /[\s<@#`\p{L}\p{N}]/u.test(nouveau)) ctx.fail("Le préfixe fait 1 à 3 symboles (ex. `!`, `?`, `++`)."); ctx.cfg.prefix = nouveau; ctx.save(); return ctx.ok(`Nouveau préfixe : \`${nouveau}\`. Exemple : \`${nouveau}help\``); } },
    {
      name: "perm-add", aliases: ["setperm", "acces", "access"], level: 4, desc: "Donner l'accès au bot à un membre ou à un rôle, avec un niveau de 1 à 3",
      options: [{ name: "cible", type: "target", required: true, desc: "Membre ou rôle" }, { name: "niveau", type: "int", min: 1, max: 3, required: true, desc: "1 assistant, 2 modérateur, 3 administrateur" }], examples: ["perm-add @membre 1", "perm-add @Modérateur 2"],
      async run(ctx, { cible, niveau }) {
        if (cible.id === ctx.guild.id) ctx.fail("Donner un accès à @everyone ouvrirait les commandes du staff à tout le monde.");
        if (cible.managed) ctx.fail("Ce rôle appartient à une intégration.");
        ctx.cfg.perms[cible.id] = niveau; ctx.save();
        const what = { 1: "avertir, exclure temporairement, supprimer des messages, gérer les tickets", 2: "tout le niveau 1, plus expulser, bannir, fermer des salons, lancer des giveaways", 3: "tout le niveau 2, plus configurer le serveur" }[niveau];
        return ctx.reply(ctx.card({ color: ui.C.ok, title: "🔐 Accès accordé", desc: `${cible} a maintenant **${LEVELS[niveau].emoji} ${LEVELS[niveau].name}**.\n> Peut ${what}.`, footer: `Liste : ${ctx.prefix}perms` }));
      },
    },
    { name: "perm-del", aliases: ["delperm", "unacces"], level: 4, desc: "Retirer l'accès d'un membre ou d'un rôle", options: [{ name: "cible", type: "string", required: true, desc: "Mention ou ID" }], examples: ["perm-del @membre"], async run(ctx, { cible }) { const id = (cible.match(/\d{17,20}/) || [])[0] || ctx.guild.roles.cache.find(r => r.name.toLowerCase() === cible.toLowerCase().replace(/^@/, ""))?.id; if (!id || !ctx.cfg.perms[id]) ctx.fail(`Aucun accès enregistré pour cette cible. Voir \`${ctx.prefix}perms\`.`); delete ctx.cfg.perms[id]; ctx.save(); return ctx.ok(`${show(ctx, id)} n'a plus d'accès enregistré.`); } },
    {
      name: "perms", aliases: ["permissions"], level: 1, desc: "Voir qui a accès au bot, et à quel niveau",
      async run(ctx) {
        const by = l => Object.entries(ctx.cfg.perms).filter(x => x[1] === l).map(([id]) => show(ctx, id)).join("\n") || "Personne", moved = Object.entries(ctx.cfg.cmdLevels);
        return ctx.reply(ctx.card({ title: "🔐 Accès au bot", desc: `Mode : **${ctx.cfg.private ? "🔒 privé, réservé aux autorisés" : "🌍 commandes publiques ouvertes à tous"}**\nLes administrateurs Discord ont automatiquement le niveau 3.`, fields: [["👑 Owners", [ctx.guild.ownerId, ...ctx.cfg.owners].map(id => `<@${id}>`).join("\n"), false], ...[3, 2, 1].map(l => [`${LEVELS[l].emoji} ${LEVELS[l].name}`, by(l)]), moved.length && ["Commandes déplacées", moved.map(([c, l]) => `\`${c}\` → ${LEVELS[l].name}`).join("\n"), false], ctx.cfg.disabled.length && ["Désactivées", ctx.cfg.disabled.map(c => `\`${c}\``).join(" "), false]] }));
      },
    },
    { name: "prive", aliases: ["private"], level: 4, desc: "Réserver TOUTES les commandes aux membres autorisés", options: [{ name: "etat", type: "choice", choices: ["on", "off"], required: true, desc: "Activer ou non" }], examples: ["prive on"], async run(ctx, { etat }) { ctx.cfg.private = etat === "on"; ctx.save(); return ctx.ok(ctx.cfg.private ? `Seuls les membres ayant un accès (\`${ctx.prefix}perm-add\`) peuvent utiliser le bot. Les boutons (tickets, vérification, rôles) restent ouverts à tous.` : "Les commandes publiques sont ouvertes à tous."); } },
    { name: "public", level: 3, desc: "Fermer ou rouvrir les commandes publiques dans un salon", options: [{ name: "salon", type: "channel", desc: "Salon (ici par défaut)" }], examples: ["public #général"], async run(ctx, { salon }) { const id = (salon || ctx.channel).id, had = ctx.cfg.publicOff.includes(id); ctx.cfg.publicOff = had ? ctx.cfg.publicOff.filter(x => x !== id) : [...ctx.cfg.publicOff, id]; ctx.save(); return ctx.ok(`Commandes publiques ${had ? "ouvertes" : "fermées"} dans <#${id}>.`); } },
    {
      name: "owner", level: 4, locked: true, desc: "Voir les owners, en ajouter ou en retirer (propriétaire du serveur seulement)", options: [{ name: "membre", type: "member", desc: "Membre à ajouter ou à retirer" }], examples: ["owner @membre"],
      async run(ctx, { membre }) {
        if (!membre) return ctx.reply(ctx.card({ title: "👑 Owners du bot", desc: [ctx.guild.ownerId, ...ctx.cfg.owners].map(id => `<@${id}>${id === ctx.guild.ownerId ? " · propriétaire" : ""}`).join("\n") }));
        if (ctx.user.id !== ctx.guild.ownerId && !botOwners.has(ctx.user.id)) ctx.fail("Seul le propriétaire du serveur peut nommer ou retirer un owner.");
        if (membre.user.bot || membre.id === ctx.guild.ownerId) ctx.fail("Impossible avec ce membre.");
        const had = ctx.cfg.owners.includes(membre.id);
        if (!had && !await ctx.confirm(`Nommer ${membre} **owner** ?\nCette personne pourra tout régler, y compris **désactiver l'antiraid**, et n'est jamais bloquée par lui.`, { label: "Nommer owner" })) return;
        ctx.cfg.owners = had ? ctx.cfg.owners.filter(x => x !== membre.id) : [...ctx.cfg.owners, membre.id]; ctx.save();
        return ctx.ok(had ? `${membre} n'est plus owner.` : `${membre} est maintenant owner.`);
      },
    },
    { name: "cmd-niveau", aliases: ["change"], level: 4, locked: true, desc: "Changer le niveau demandé par une commande (0 = public, 4 = owner)", options: [{ name: "commande", type: "string", required: true, desc: "Commande" }, { name: "niveau", type: "int", min: 0, max: 4, desc: "Niveau (vide : valeur d'origine)" }], examples: ["cmd-niveau snipe 0"], async run(ctx, { commande, niveau }) { const c = needCmd(ctx, commande); if (c.locked) ctx.fail("Cette commande sensible reste réservée aux owners."); if (niveau === undefined) delete ctx.cfg.cmdLevels[c.name]; else ctx.cfg.cmdLevels[c.name] = niveau; ctx.save(); const l = LEVELS[cmdLevel(ctx.cfg, c)]; return ctx.ok(`\`${c.name}\` demande maintenant ${l.emoji} **${l.name}**.`); } },
    { name: "cmd-toggle", aliases: ["desactiver"], level: 4, desc: "Désactiver ou réactiver une commande", options: [{ name: "commande", type: "string", required: true, desc: "Commande" }], examples: ["cmd-toggle love"], async run(ctx, { commande }) { const c = needCmd(ctx, commande); if (["cmd-toggle", "help", "antiraid"].includes(c.name)) ctx.fail("Cette commande ne peut pas être désactivée."); const had = ctx.cfg.disabled.includes(c.name); ctx.cfg.disabled = had ? ctx.cfg.disabled.filter(x => x !== c.name) : [...ctx.cfg.disabled, c.name]; ctx.save(); return ctx.ok(`\`${c.name}\` est ${had ? "réactivée" : "désactivée"}.`); } },
    { name: "alias", level: 3, desc: "Créer un raccourci vers une commande (sans commande : le retire)", options: [{ name: "raccourci", type: "string", required: true, desc: "Raccourci" }, { name: "commande", type: "string", desc: "Commande visée" }], examples: ["alias b ban"], async run(ctx, { raccourci, commande }) { const a = raccourci.toLowerCase(); if (!commande) { if (!Object.hasOwn(ctx.cfg.alias, a)) ctx.fail("Ce raccourci n'existe pas."); delete ctx.cfg.alias[a]; ctx.save(); return ctx.ok("Raccourci retiré."); } if (reg().resolve(a) || Object.hasOwn(ctx.cfg.custom, a)) ctx.fail("Ce nom est déjà pris."); if (!/^[\p{L}\p{N}_-]{1,20}$/u.test(a)) ctx.fail("Raccourci invalide."); const c = needCmd(ctx, commande); ctx.cfg.alias[a] = c.name; ctx.save(); return ctx.ok(`\`${ctx.prefix}${a}\` lance maintenant \`${ctx.prefix}${c.name}\`.`); } },
    { name: "logs", aliases: ["set-log"], level: 3, desc: "Choisir le salon d'un type de logs", options: [{ name: "type", type: "choice", choices: Object.keys(TYPES), desc: "Type de logs" }, { name: "salon", type: "channel", kinds: [T.GuildText], desc: "Salon (vide pour désactiver)" }], examples: ["logs mod #logs-modération", "logs"], async run(ctx, { type, salon }) { if (!type) return ctx.reply(ctx.card({ title: "📁 Salons de logs", desc: Object.entries(TYPES).map(([k, t]) => `${t.emoji} **${t.name}** \`${k}\` : ${ctx.cfg.logs[k] ? `<#${ctx.cfg.logs[k]}>` : "désactivé"}`).join("\n") + `\n\nTout créer d'un coup : \`${ctx.prefix}logs-auto\`` })); ctx.cfg.logs[type] = salon?.id || null; ctx.save(); return ctx.ok(salon ? `Logs **${TYPES[type].name}** dans ${salon}.` : `Logs **${TYPES[type].name}** désactivés.`); } },
    { name: "couleur", aliases: ["color"], level: 3, desc: "Changer la couleur des messages du bot", options: [{ name: "couleur", type: "string", required: true, desc: "Couleur (#5865F2) ou reset" }], examples: ["couleur #ff73fa"], async run(ctx, { couleur }) { const m = couleur.match(/^#?([0-9a-f]{6})$/i); if (!m && couleur !== "reset") ctx.fail("Couleur invalide. Exemple : `#ff73fa`."); ctx.cfg.color = m ? parseInt(m[1], 16) : store.guildDefaults().color; ctx.save(); return ctx.reply(ctx.card({ title: "🎨 Nouvelle couleur", desc: "Voici à quoi ressembleront mes messages." })); } },
    {
      name: "theme", aliases: ["themes"], level: 3, desc: "Changer tout le style du bot : couleurs, emojis et images", options: [{ name: "nom", type: "choice", choices: [...Object.keys(THEMES), "perso"], desc: "Thème (vide : menu)" }], examples: ["theme", "theme neon"],
      async run(ctx, { nom }) {
        const all = () => ({ ...THEMES, ...(ctx.cfg.customTheme ? { perso: ctx.cfg.customTheme } : {}) });
        if (nom === "perso" && !ctx.cfg.customTheme) ctx.fail(`Tu n'as pas encore de thème à toi. Crée-le avec \`${ctx.prefix}theme-perso\`.`);
        const apply = k => { ctx.cfg.theme = k; ctx.cfg.color = all()[k].color; ctx.save(); return refreshPanels(ctx.guild); };
        if (nom) { const n = await apply(nom); return ctx.reply(ctx.card({ title: `${all()[nom].emoji} Thème ${all()[nom].name}`, desc: `${all()[nom].desc}.${n ? `\n${n} panneau(x) mis à jour.` : ""}` })); }
        return ctx.panel(() => ({
          embeds: [ctx.card({ title: "🎨 Thèmes", desc: ["Choisis un style : il s'applique aux embeds, aux images et aux panneaux déjà publiés.", "", ...Object.entries(all()).map(([k, t]) => `${t.emoji} **${t.name}** · ${t.desc}${k === ctx.cfg.theme ? "  ◀" : ""}`)] }), ctx.card({ title: "👋 Bienvenue sur le serveur", desc: "Voici à quoi ressemblent tes messages avec ce thème.", fields: [["🎫", "Tickets"], ["🎁", "Giveaways"], ["💡", "Suggestions"]].map(([i, n]) => [`${themeOf(ctx.cfg).icons[i] || i} ${n}`, "Exemple"]) })],
          components: [ui.row(ui.select("_theme", "Choisis un thème", Object.entries(all()).map(([k, t]) => ({ label: t.name, value: k, desc: t.desc, emoji: t.emoji, def: k === ctx.cfg.theme })))), ui.row(ui.button("_mine", "Créer mon thème", "blue", "🖌️"), ui.button("_close", "Fermer"))],
        }), async c => { if (c.customId === "_close") return "stop"; await c.deferUpdate(); if (c.customId === "_mine") return ctx.run("theme-perso"); await apply(c.values[0]); });
      },
    },
    {
      name: "banniere-panneau", aliases: ["panneau-image"], level: 3, desc: "Mettre une bannière sur un panneau : auto, off, un lien, ou une image jointe", cooldown: 5, options: [{ name: "panneau", type: "choice", choices: Object.keys(KINDS), required: true, desc: "Quel panneau ?" }, { name: "valeur", type: "string", desc: "auto, off ou lien d'image" }, { name: "image", type: "attachment", desc: "Ton image" }], examples: ["banniere-panneau tickets auto", "banniere-panneau verification off"],
      async run(ctx, { panneau, valeur, image }) {
        let mode;
        if (image) {
          if (!image.contentType?.startsWith("image/")) ctx.fail("Joins une image (PNG, JPG ou WebP).");
          if (image.size > 8e6 || image.width > 6000 || image.height > 6000) ctx.fail("Image trop lourde : 8 Mo et 6000 pixels maximum.");
          const data = await cards.shrink(image.url) || ctx.fail("Je n'arrive pas à lire cette image. Essaie en PNG ou en JPG.");
          store.media.put(ctx.guild.id, panneau, data); mode = "image";
        } else if (/^off$/i.test(valeur || "")) mode = null;
        else if (/^auto$/i.test(valeur || "")) { if (!cards.available()) ctx.fail("La création d'images n'est pas disponible sur cet hébergeur. Donne un lien ou joins une image."); mode = "auto"; }
        else if (valeur && isUrl(valeur)) mode = valeur;
        else ctx.fail("Écris `auto`, `off` ou un lien `https://…`, ou joins une image.");
        ctx.cfg.banners[panneau] = mode; ctx.save();
        const n = await refreshPanels(ctx.guild, panneau);
        return ctx.ok(`Bannière du panneau **${KINDS[panneau]}** ${mode ? "enregistrée" : "retirée"}. ${n ? `${n} panneau(x) mis à jour.` : "Elle apparaîtra à la prochaine publication."}`);
      },
    },
    { name: "mp-sanctions", level: 3, desc: "Prévenir ou non les membres sanctionnés en message privé", options: [{ name: "etat", type: "choice", choices: ["on", "off"], required: true, desc: "Activer ou non" }], async run(ctx, { etat }) { ctx.cfg.noDm = etat === "off"; ctx.save(); return ctx.ok(ctx.cfg.noDm ? "Les membres sanctionnés ne reçoivent plus de message privé." : "Les membres sanctionnés sont prévenus en message privé."); } },
    {
      name: "botprofil", aliases: ["setprofil"], level: 4, locked: true, desc: "Personnaliser le bot : statut, activité, nom, avatar (créateur du bot)", cooldown: 5, options: [{ name: "action", type: "choice", choices: ["statut", "joue", "regarde", "ecoute", "texte", "nom", "avatar", "reset"], required: true, desc: "Que changer ?" }, { name: "valeur", type: "text", desc: "Texte, ou online / idle / dnd / invisible" }, { name: "image", type: "attachment", desc: "Image pour l'avatar" }], examples: ["botprofil regarde le serveur", "botprofil statut dnd"],
      async run(ctx, { action, valeur, image }) {
        if (!isBotOwner(ctx)) ctx.fail("Réservé au créateur du bot : ce réglage concerne tous ses serveurs.");
        const g = store.global(), p = (g.presence ||= {});
        if (action === "avatar") { if (!image?.contentType?.startsWith("image/")) ctx.fail("Joins une image à la commande."); await ctx.client.user.setAvatar(image.url); return ctx.ok("Avatar changé."); }
        if (action !== "reset" && !valeur) ctx.fail("Il manque un argument : **valeur**.");
        if (action === "nom") { if (valeur.length < 2 || valeur.length > 32) ctx.fail("Le nom fait 2 à 32 caractères."); await ctx.client.user.setUsername(valeur); return ctx.ok(`Je m'appelle maintenant **${valeur}**.`); }
        if (action === "statut") { if (!["online", "idle", "dnd", "invisible"].includes(valeur)) ctx.fail("Choix : `online`, `idle`, `dnd`, `invisible`."); p.status = valeur; }
        else if (action === "reset") g.presence = null;
        else Object.assign(p, { type: { joue: ActivityType.Playing, regarde: ActivityType.Watching, ecoute: ActivityType.Listening, texte: ActivityType.Custom }[action], text: truncate(valeur, 120) });
        store.saveGlobal(); applyPresence(ctx.client); return ctx.ok("Profil mis à jour.");
      },
    },
    { name: "reset-config", level: 4, locked: true, desc: "Remettre tous les réglages du bot à zéro sur ce serveur", cooldown: 30, async run(ctx) { if (!isOwner(ctx.guild, ctx.user.id) || ctx.user.id !== ctx.guild.ownerId) ctx.fail("Réservé au propriétaire du serveur."); if (!await ctx.confirm("**Tout effacer** : antiraid, accès, sanctions, niveaux, argent, tickets, réglages…\nLes salons, les rôles et les sauvegardes du serveur ne sont pas touchés. C'est irréversible.", { label: "Tout remettre à zéro" })) return; store.reset(ctx.guild.id); return ctx.channel.send({ embeds: [ui.ok(ctx.guild, "Réglages remis à zéro. Le préfixe est de nouveau `+`, et l'antiraid est **désactivé**.")] }); } },
  ],
};

