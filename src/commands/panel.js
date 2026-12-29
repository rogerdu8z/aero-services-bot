// +panel : tous les réglages courants au même endroit. +theme-perso : créer son propre style.
const { ChannelType: T, PermissionFlagsBits: P, ChannelSelectMenuBuilder, RoleSelectMenuBuilder } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const cards = require("../features/cards");
const { askModal } = require("../core/handler");
const { THEMES, themeOf, readable } = require("../core/themes");
const { KINDS, refreshPanels } = require("../features/banners");
const { TYPES } = require("../features/logs");
const { MODULES } = require("../features/security");
const { RULES } = require("../features/automod");
const { publishVerify } = require("../features/welcome");
const { roleBlock, isDangerous } = require("../core/perms");
const { fmtDuration, truncate, EMOJI } = require("../core/util");

const TEXT = [T.GuildText, T.GuildAnnouncement];
const dot = x => (x ? "🟢" : "⚫");

// Salons réglables depuis le panneau. `priv` : ne doit pas être visible par tout le monde.
const SALONS = {
  suggestions: { cmd: "suggestion-salon", label: "Suggestions", emoji: "💡", get: c => c.suggestions.channel, set: (c, id) => { c.suggestions.channel = id; } },
  starboard: { cmd: "starboard", label: "Meilleurs messages (⭐)", emoji: "⭐", get: c => c.starboard.channel, set: (c, id) => { c.starboard.channel = id; } },
  anniversaires: { cmd: "anniversaire-config", label: "Anniversaires", emoji: "🎂", get: c => c.birthdayChannel, set: (c, id) => { c.birthdayChannel = id; } },
  boosts: { cmd: "boost-config", label: "Merci aux boosters", emoji: "💎", get: c => c.boost.channel, set: (c, id) => { c.boost.channel = id; } },
  niveaux: { cmd: "niveaux", label: "Annonces de niveaux et badges", emoji: "📈", get: c => c.levels.channel, set: (c, id) => { c.levels.channel = id; } },
  signalements: { cmd: "report-salon", label: "Signalements", emoji: "🚨", priv: true, get: c => c.reportChannel, set: (c, id) => { c.reportChannel = id; } },
  contestations: { cmd: "contestation-salon", label: "Contestations de sanction", emoji: "⚖️", priv: true, get: c => c.appeals.channel, set: (c, id) => { Object.assign(c.appeals, { on: !!id, channel: id }); } },
  ...Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [`logs-${k}`, { cmd: "logs", label: `Logs · ${t.name}`, emoji: t.emoji, priv: true, get: c => c.logs[k], set: (c, id) => { c.logs[k] = id; } }])),
};

const SECTIONS = {
  bienvenue: { cmd: "bienvenue", emoji: "👋", name: "Bienvenue et départ", desc: "Messages d'arrivée et de départ", on: c => c.welcome.channel },
  tickets: { cmd: "ticket-setup", emoji: "🎫", name: "Tickets et recrutement", desc: "Support, relances, candidatures", on: c => c.tickets.message },
  securite: { cmd: "antiraid", emoji: "🛡️", name: "Sécurité", desc: "Antiraid, comptes piratés, audit", on: c => Object.values(c.security.modules).some(m => m.state !== "off") },
  automod: { cmd: "automod", emoji: "🤖", name: "Filtres de messages", desc: "Spam, liens, mots interdits", on: c => Object.keys(RULES).some(k => c.automod[k].on) },
  verification: { cmd: "verification", emoji: "🔐", name: "Vérification", desc: "Bloquer les robots à l'entrée", on: c => c.verify.role },
  niveaux: { cmd: "niveaux", emoji: "📈", name: "Niveaux et badges", desc: "XP, cartes, annonces", on: c => c.levels.on },
  salons: { cmd: "config", emoji: "📁", name: "Salons et logs", desc: "Choisir où le bot écrit quoi", on: c => Object.values(c.logs).some(Boolean) },
  theme: { cmd: "theme", emoji: "🎨", name: "Apparence", desc: "Thème, images et bannières", on: () => true },
  acces: { cmd: "perms", emoji: "👑", name: "Accès au bot", desc: "Qui peut utiliser les commandes", on: () => true },
  sauvegarde: { cmd: "backup", emoji: "💾", name: "Sauvegardes", desc: "Garder une copie des rôles et salons", on: c => c.autobackup },
};

const chanSel = (id, text, kinds = TEXT) => ui.row(new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(text).setChannelTypes(...kinds));

module.exports = {
  category: "config",
  commands: [
    {
      name: "panel", aliases: ["panneau", "menu"], level: 3, desc: "Tout régler avec des boutons, sans retenir les commandes",
      async run(ctx) {
        const c = ctx.cfg, g = ctx.guild; let page = null, pick = "suggestions", role = c.verify.role, chan = c.verify.channel;
        const salon = id => (id && g.channels.cache.has(id) ? `<#${id}>` : "Pas encore choisi"), count = o => Object.values(o).filter(Boolean).length;

        const view = {
          bienvenue: () => [[["Arrivées", salon(c.welcome.channel)], ["Départs", salon(c.leave.channel)], ["Cartes en image", `${dot(c.welcome.card)} arrivée\n${dot(c.leave.card)} départ`], ["Message d'arrivée", truncate(c.welcome.message, 500), false], ["Message de départ", truncate(c.leave.message, 300), false]],
            [chanSel("_w", "Salon des arrivées"), chanSel("_l", "Salon des départs"), ui.row(ui.button("_msg", "Textes", "blue", "✏️"), ui.button("_card", c.welcome.card ? "Couper les images" : "Activer les images", "grey", "🖼️"), ui.button("_test", "Aperçu", "grey", "👀"), ui.button("_woff", "Tout couper", "red"))]],
          tickets: () => { const t = c.tickets; return [[["Panneau", salon(t.message && t.channel)], ["Ouverts", String(Object.keys(t.open).length)], ["Relance", t.auto.remind ? `après ${fmtDuration(t.auto.remind)}` : "Coupée"], ["Avis des membres", dot(t.rating)], ["Recrutement", c.apply.review ? (c.apply.open ? "🟢 Ouvert" : "⚫ Fermé") : "Pas réglé"]],
            [ui.row(ui.button("_open:ticket-setup", "Régler les tickets", "blue", "🎫"), ui.button("_remind", t.auto.remind ? "Couper la relance" : "Activer la relance"), ui.button("_rating", t.rating ? "Couper les avis" : "Demander un avis"), ui.button("_open:candidature-setup", "Recrutement", "blue", "📝"))]]; },
          securite: () => { const n = Object.values(c.security.modules).filter(m => m.state !== "off").length; return [[["Antiraid", `${dot(n)} ${n}/${Object.keys(MODULES).length} protections`], ["Antihack", dot(c.antihack.phishing || c.antihack.duplicate || c.antihack.honeypot)], ["Alertes", salon(c.logs.raid)]],
            [ui.row(ui.button("_open:antiraid:on", "Tout activer", "green", "🛡️"), ui.button("_open:antiraid", "Régler", "blue", "🎚️"), ui.button("_open:antihack", "Antihack", "blue", "🧬"), ui.button("_open:audit", "Noter ma sécurité", "grey", "🔍"), ui.button("_open:antiraid:off", "Tout couper", "red", undefined, !n))]]; },
          automod: () => [[["Filtres", Object.entries(RULES).map(([k, r]) => `${dot(c.automod[k].on)} ${r.name}`).join("\n"), false]],
            [ui.row(ui.button("_am:on", "Tout activer", "green"), ui.button("_open:automod", "Régler chaque filtre", "blue", "🎚️"), ui.button("_am:off", "Tout couper", "red"))]],
          verification: () => [[["Rôle donné", role ? `<@&${role}>` : "Pas encore choisi"], ["Salon", salon(chan)], ["Méthode", c.verify.mode === "captcha" ? "Captcha (conseillé)" : "Simple bouton"], ["État", c.verify.message ? "🟢 Panneau publié" : "⚫ Pas publié"]],
            [ui.row(new RoleSelectMenuBuilder().setCustomId("_vrole").setPlaceholder("Rôle donné après la vérification")), chanSel("_vchan", "Salon du panneau", [T.GuildText]), ui.row(ui.button("_vmode", c.verify.mode === "captcha" ? "Passer en simple bouton" : "Passer en captcha"), ui.button("_vpub", "Publier", "green", "📨", !role || !chan))]],
          niveaux: () => [[["Niveaux", dot(c.levels.on)], ["Cartes en image", dot(c.levels.card)], ["Annonces de badges", dot(c.badgesOn)], ["Salon", c.levels.channel ? salon(c.levels.channel) : "Dans le salon du message"], ["Récompenses", `${Object.keys(c.levels.rewards).length} rôle(s)`]],
            [ui.row(ui.button("_lvl", c.levels.on ? "Désactiver" : "Activer", c.levels.on ? "red" : "green"), ui.button("_lcard", "Cartes en image", c.levels.card ? "green" : "grey", "🖼️"), ui.button("_badges", "Annoncer les badges", c.badgesOn ? "green" : "grey", "🏅"), ui.button("_open:niveaux", "Plus de réglages", "blue", "🎚️"))]],
          salons: () => [[["Réglages", Object.values(SALONS).map(s => `${s.emoji} ${s.label} : ${s.get(c) && g.channels.cache.has(s.get(c)) ? `<#${s.get(c)}>` : "—"}`).join("\n"), false]],
            [ui.row(ui.select("_pick", "Quel réglage ?", Object.entries(SALONS).map(([k, s]) => ({ label: s.label, value: k, emoji: s.emoji, def: k === pick })))), chanSel("_set", `Salon pour : ${SALONS[pick].label}`), ui.row(ui.button("_unset", "Retirer ce salon", "red", undefined, !SALONS[pick].get(c)), ui.button("_open:logs-auto", "Créer tous les logs", "green", "✨"))]],
          theme: () => { const t = themeOf(c), auto = Object.values(c.banners).every(Boolean); return [[["Thème", `${t.emoji} ${t.name}`], ["Bannières", `${count(c.banners)}/3 panneaux`]],
            [ui.row(ui.select("_theme", "Changer de thème", [...Object.entries(THEMES), ...(c.customTheme ? [["perso", c.customTheme]] : [])].map(([k, x]) => ({ label: x.name, value: k, desc: x.desc, emoji: x.emoji, def: k === c.theme })))), ui.row(ui.button("_banners", auto ? "Retirer les bannières" : "Bannières partout", auto ? "red" : "green", "🖼️"), ui.button("_open:theme-perso", "Créer mon thème", "blue", "🖌️"))]]; },
          acces: () => [[["Mode", c.private ? "🔒 Réservé aux personnes autorisées" : "🌍 Commandes publiques ouvertes à tous", false], ["Accès donnés", `${Object.keys(c.perms).length} membre(s) ou rôle(s)`], ["Donner un accès", `\`${ctx.prefix}perm-add @membre 1\``]],
            [ui.row(ui.button("_priv", c.private ? "Ouvrir à tous" : "Réserver aux autorisés", c.private ? "green" : "red", "🔒"), ui.button("_open:perms", "Voir les accès", "blue", "📋"))]],
          sauvegarde: () => { const l = store.backups.list(g.id); return [[["Sauvegardes", String(l.length)], ["Dernière", l[0] ? `<t:${Math.floor(l[0].at / 1000)}:R>` : "Aucune"], ["Automatique", c.autobackup ? `toutes les ${fmtDuration(c.autobackup)}` : "Coupée"]],
            [ui.row(ui.button("_open:backup:creer", "Sauvegarder", "green", "💾"), ui.button("_auto", c.autobackup ? "Couper l'automatique" : "Une par jour"), ui.button("_open:backup:liste", "Voir la liste", "blue", "📋"))]]; },
        };

        const nav = () => ui.row(ui.select("_page", "Que veux-tu régler ?", Object.entries(SECTIONS).map(([k, s]) => ({ label: s.name, value: k, desc: s.desc, emoji: s.emoji, def: k === page }))));
        const foot = () => ui.row(ui.button("_home", "Accueil", "grey", "🏠", !page), ui.button("_close", "Fermer", "grey", "✖️"));
        const render = () => {
          if (!page) return { embeds: [ctx.card({ title: "🎛️ Panneau du serveur", thumb: g.iconURL({ size: 256 }), desc: "Choisis une partie dans le menu, tout se règle avec des boutons.", fields: Object.values(SECTIONS).map(s => [`${s.emoji} ${s.name}`, `${dot(s.on(c))} ${s.desc}`]) })], components: [nav(), foot()] };
          const s = SECTIONS[page], [fields, rows] = view[page]();
          return { embeds: [ctx.card({ title: `${s.emoji} ${s.name}`, desc: s.desc, fields })], components: [nav(), ...rows, foot()] };
        };

        return ctx.panel(render, async i => {
          const [id, a, b] = i.customId.split(":"), v = i.values?.[0];
          if (id === "_close") return "stop";
          if (id === "_home") { page = null; return; }
          if (id === "_page") { ctx.allow(SECTIONS[v].cmd); page = v; return; }
          if (id === "_open") {
            const arg = { antiraid: "mode", backup: "action" }[a];
            await i.deferUpdate(); await ctx.run(a, b ? { [arg]: b } : {}); return;
          }
          if (id === "_pick") { pick = v; return; }
          ctx.allow(["_set", "_unset"].includes(id) ? SALONS[pick].cmd : id === "_priv" ? "prive" : id === "_l" ? "depart" : id === "_banners" ? "banniere-panneau" : SECTIONS[page].cmd);
          switch (id) {
            case "_w": c.welcome.channel = v; break;
            case "_l": c.leave.channel = v; break;
            case "_woff": c.welcome.channel = c.leave.channel = c.welcome.dm = null; break;
            case "_card": { const on = !c.welcome.card; c.welcome.card = c.leave.card = on; if (on) c.welcome.image = null; break; }
            case "_test": await i.deferUpdate(); await ctx.run("bienvenue", { action: "test" }); return;
            case "_msg": { const r = await askModal(i, "Textes", [{ id: "w", label: "Arrivée : {user} {username} {server} {count}", value: c.welcome.message, long: true, required: true, max: 2000 }, { id: "l", label: "Départ : {username} {server} {count}", value: c.leave.message, long: true, required: true, max: 2000 }]); if (r) { c.welcome.message = r.w; c.leave.message = r.l; } break; }
            case "_remind": c.tickets.auto.remind = c.tickets.auto.remind ? 0 : 864e5; break;
            case "_rating": c.tickets.rating = !c.tickets.rating; break;
            case "_am": for (const k of Object.keys(RULES)) c.automod[k].on = a === "on"; break;
            case "_vrole": { const r = g.roles.cache.get(v), why = roleBlock(ctx.member, r); if (why) ctx.fail(why); if (isDangerous(r.permissions)) ctx.fail("Ce rôle a des permissions dangereuses : il ne doit pas être donné automatiquement."); role = v; return; }
            case "_vchan": chan = v; return;
            case "_vmode": c.verify.mode = c.verify.mode === "captcha" ? "bouton" : "captcha"; if (c.verify.message) { ctx.save(); await i.deferUpdate(); await refreshPanels(g, "verification"); } break;
            case "_vpub": { const to = g.channels.cache.get(chan) || ctx.fail("Ce salon n'existe plus."); if (!g.roles.cache.has(role)) ctx.fail("Ce rôle n'existe plus."); await i.deferUpdate(); c.verify.role = role; await publishVerify(g, to); break; }
            case "_lvl": c.levels.on = !c.levels.on; break;
            case "_lcard": c.levels.card = !c.levels.card; break;
            case "_badges": c.badgesOn = !c.badgesOn; break;
            case "_set":
              if (SALONS[pick].priv && g.channels.cache.get(v).permissionsFor(g.id)?.has(P.ViewChannel)) ctx.fail("Ce salon est visible par tout le monde : choisis un salon réservé au staff.");
              SALONS[pick].set(c, v); break;
            case "_unset": SALONS[pick].set(c, null); break;
            case "_theme": await i.deferUpdate(); c.theme = v; c.color = themeOf(c).color; await refreshPanels(g); break;
            case "_banners": { const on = !Object.values(c.banners).every(Boolean); if (on && !cards.available()) ctx.fail("La création d'images n'est pas disponible sur cet hébergeur."); await i.deferUpdate(); for (const k of Object.keys(KINDS)) c.banners[k] = on ? c.banners[k] || "auto" : null; await refreshPanels(g); break; }
            case "_priv": c.private = !c.private; break;
            case "_auto": c.autobackup = c.autobackup ? 0 : 864e5; break;
          }
          ctx.save();
        }, 900e3);
      },
    },
    {
      name: "theme-perso", aliases: ["mon-theme"], level: 3, cooldown: 5, desc: "Créer ton propre thème : couleurs, emojis, image de fond (joins une image)", options: [{ name: "image", type: "attachment", desc: "Image de fond des cartes" }], examples: ["theme-perso"],
      async run(ctx, { image }) {
        const c = ctx.cfg, old = c.customTheme || themeOf(c);
        const t = { emoji: "🖌️", name: "Mon thème", desc: "Créé par toi", color: c.customTheme ? old.color : c.color, bg: [...old.bg], accent: old.accent, text: old.text, icons: { ...old.icons }, image: !!old.image };
        if (image) {
          if (!image.contentType?.startsWith("image/")) ctx.fail("Joins une image (PNG, JPG ou WebP).");
          if (image.size > 8e6 || image.width > 6000 || image.height > 6000) ctx.fail("Image trop lourde : 8 Mo et 6000 pixels maximum.");
          store.media.put(ctx.guild.id, "theme-draft", await cards.shrink(image.url) || ctx.fail("Je n'arrive pas à lire cette image. Essaie en PNG ou en JPG.")); t.image = t.draft = true;
        }
        const ICONS = [["👋", "Bienvenue"], ["🎫", "Tickets"], ["🔐", "Vérification"], ["🎁", "Giveaways"], ["💡", "Suggestions"]], hex = n => "#" + n.toString(16).padStart(6, "0");
        const apply = async () => { if (t.draft) store.media.put(ctx.guild.id, "theme", store.media.get(ctx.guild.id, "theme-draft")); delete t.draft; c.customTheme = t; c.theme = "perso"; c.color = t.color; ctx.save(); await refreshPanels(ctx.guild); };
        let png = null; const draw = async () => { png = await cards.sample(ctx.member, t); };
        await draw();
        return ctx.panel(() => ({
          embeds: [ui.card(ctx.guild, { color: t.color, title: "🖌️ Ton thème", desc: "Règle les couleurs et les emojis, puis clique sur **Utiliser ce thème**.\nPour une image de fond, relance la commande avec une image jointe.", image: png ? "attachment://theme.png" : undefined, time: false, fields: [["Couleur", `\`${hex(t.color)}\``], ["Fond", `\`${t.bg[0]}\` → \`${t.bg[1]}\``], ["Image de fond", t.image ? "Oui" : "Non"], ["Emojis", ICONS.map(([k, n]) => `${t.icons[k] || k} ${n}`).join("\n"), false]] })],
          files: png ? [{ attachment: png, name: "theme.png" }] : [],
          components: [ui.row(ui.button("_colors", "Couleurs", "blue", "🎨"), ui.button("_icons", "Emojis", "blue", "😀"), ui.button("_noimg", "Retirer l'image", "grey", undefined, !t.image), ui.button("_use", "Utiliser ce thème", "green", "✅"), ui.button("_close", "Annuler", "red"))],
        }), async (i, { stop }) => {
          if (i.customId === "_close") return "stop";
          if (i.customId === "_colors") {
            const r = await askModal(i, "Couleurs", [{ id: "m", label: "Couleur principale", value: hex(t.color), required: true, max: 7 }, { id: "a", label: "Fond : début du dégradé", value: t.bg[0], required: true, max: 7 }, { id: "b", label: "Fond : fin du dégradé", value: t.bg[1], required: true, max: 7 }]); if (!r) return;
            const [m, a, b] = [r.m, r.a, r.b].map(s => { const x = s.match(/^#?([0-9a-f]{6})$/i); if (!x) ctx.fail(`Couleur invalide : \`${truncate(s, 10)}\`. Exemple : \`#5865F2\`.`); return "#" + x[1].toLowerCase(); });
            Object.assign(t, { color: parseInt(m.slice(1), 16), accent: m, bg: [a, b], text: readable(a, b) });
          } else if (i.customId === "_icons") {
            const r = await askModal(i, "Emojis", ICONS.map(([k, n], x) => ({ id: "e" + x, label: n, value: t.icons[k] || k, required: true, max: 60 }))); if (!r) return;
            const bad = Object.values(r).find(e => !EMOJI.test(e)); if (bad) ctx.fail(`Ce n'est pas un emoji : \`${truncate(bad, 20)}\`.`);
            ICONS.forEach(([k], x) => { t.icons[k] = r["e" + x]; });
          } else if (i.customId === "_noimg") { await i.deferUpdate(); t.image = false; }
          else if (i.customId === "_use") {
            await i.deferUpdate(); await apply();
            await i.followUp({ embeds: [ui.ok(ctx.guild, `Ton thème est en place. Pour revenir en arrière : \`${ctx.prefix}theme\`.`)], flags: 64 }); stop(); return;
          }
          await draw();
        });
      },
    },
  ],
};
