const { ChannelType: T, PermissionFlagsBits: P } = require("discord.js");
const E = require("../features/events");
const Boost = require("../features/boost");
require("../features/appeals");
const { ts, truncate } = require("../core/util");

const TEXT = [T.GuildText, T.GuildAnnouncement];

module.exports = {
  category: "communaute",
  commands: [
    {
      name: "event", aliases: ["evenement"], level: 1, desc: "Créer un événement avec inscriptions et rappel : date, heure, titre | description",
      options: [{ name: "date", type: "string", required: true, desc: "Jour : 24/07, demain ou aujourd'hui" }, { name: "heure", type: "string", required: true, desc: "Heure : 21h ou 20h30" }, { name: "texte", type: "text", required: true, desc: "Titre | description" }], examples: ["event demain 21h Soirée jeux | On joue tous ensemble en vocal", "event 24/07 20h30 Tournoi"],
      async run(ctx, { date, heure, texte }) {
        const at = E.parseWhen(date, heure), [title, ...rest] = texte.split("|");
        if (!title.trim()) ctx.fail("Il manque le titre.");
        await E.createEvent(ctx.channel, ctx.user.id, { title: title.trim(), desc: rest.join("|").trim(), at });
        ctx.source.silent = true; await ctx.source.delete().catch(() => {});
      },
    },
    {
      name: "events", aliases: ["evenements", "agenda"], desc: "Voir les événements à venir",
      async run(ctx) { const l = Object.entries(ctx.cfg.events).filter(([, e]) => !e.status).sort((a, b) => a[1].at - b[1].at); return ctx.reply(ctx.card({ title: "📅 Événements à venir", desc: l.slice(0, 15).map(([id, e]) => `**[${truncate(e.title, 80).replace(/[[\]]/g, "")}](https://discord.com/channels/${ctx.guild.id}/${e.channel}/${id})**\n> ${ts(e.at, "f")} (${ts(e.at)}) · ${e.yes.length} inscrit(s)`).join("\n") || `Rien de prévu. Le staff peut en créer un avec \`${ctx.prefix}event\`.` })); },
    },
    {
      name: "boost-config", aliases: ["boosts"], level: 3, desc: "Remercier les boosters : salon, message, rôle personnel", bot: [P.ManageRoles],
      options: [{ name: "action", type: "choice", choices: ["salon", "message", "role", "test", "off"], required: true, desc: "Que faire ?" }, { name: "valeur", type: "text", desc: "Salon, texte, ou on / off pour le rôle" }], examples: ["boost-config salon #général", "boost-config message Merci {user} pour ton boost !", "boost-config role off"],
      async run(ctx, { action, valeur }) {
        const b = ctx.cfg.boost;
        if (action === "off") { b.channel = null; ctx.save(); return ctx.ok("Message de boost désactivé."); }
        if (action === "salon") { const c = valeur ? await require("../core/handler").find.channel(ctx.guild, valeur) : ctx.channel; if (!c || !TEXT.includes(c.type)) ctx.fail("Salon introuvable, ou ce n'est pas un salon textuel."); b.channel = c.id; }
        else if (action === "message") { if (!valeur) ctx.fail("Écris le message. Variables : `{user}` `{username}` `{server}`."); b.message = truncate(valeur, 1500); }
        else if (action === "role") { if (!/^(on|off)$/i.test(valeur || "")) ctx.fail("Écris `on` ou `off`."); b.custom = /^on$/i.test(valeur); ctx.save(); return ctx.ok(b.custom ? `Les boosters peuvent créer leur rôle avec \`${ctx.prefix}mon-role\`.` : "Les boosters ne peuvent plus créer de rôle."); }
        ctx.save();
        const m = await Boost.thanksMsg(ctx.member);
        return ctx.reply({ ...m, allowedMentions: { parse: [] }, content: b.channel ? `Aperçu · salon : <#${b.channel}>` : `Aperçu · ⚠️ choisis un salon : \`${ctx.prefix}boost-config salon #salon\`` });
      },
    },
    {
      name: "mon-role", aliases: ["myrole"], desc: "Boosters : créer ou changer ton rôle personnel (« off » pour le retirer)", cooldown: 30, bot: [P.ManageRoles],
      options: [{ name: "couleur", type: "string", required: true, desc: "Couleur (#ff73fa) ou off" }, { name: "nom", type: "text", desc: "Nom du rôle" }], examples: ["mon-role #ff73fa La Légende", "mon-role off"],
      async run(ctx, { couleur, nom }) {
        if (/^off$/i.test(couleur)) return await Boost.dropRole(ctx.guild, ctx.user.id, "Retiré par le booster") ? ctx.ok("Ton rôle personnel est retiré.") : ctx.fail("Tu n'as pas de rôle personnel.");
        if (!ctx.cfg.boost.custom) ctx.fail("Les rôles personnels sont désactivés sur ce serveur.");
        if (!ctx.member.premiumSinceTimestamp) ctx.fail("Réservé aux personnes qui boostent le serveur 💎");
        const m = couleur.match(/^#?([0-9a-f]{6})$/i); if (!m) ctx.fail("Couleur invalide. Exemple : `#ff73fa`.");
        const name = (nom || "").trim().replace(/^@+/, ""); if (!name || name.length > 40) ctx.fail("Donne un nom de 40 caractères maximum.");
        return ctx.ok(`Voici ton rôle : ${await Boost.setRole(ctx.member, parseInt(m[1], 16), name)}`);
      },
    },
    {
      name: "contestation-salon", aliases: ["contestations"], level: 3, category: "moderation", desc: "Salon privé où arrivent les contestations de sanction (vide pour désactiver)", options: [{ name: "salon", type: "channel", kinds: [T.GuildText], desc: "Salon réservé au staff" }], examples: ["contestation-salon #staff"],
      async run(ctx, { salon }) {
        if (salon?.permissionsFor(ctx.guild.id)?.has(P.ViewChannel)) ctx.fail("Ce salon est visible par tout le monde : choisis un salon réservé au staff.");
        Object.assign(ctx.cfg.appeals, { on: !!salon, channel: salon?.id || null }); ctx.save();
        return ctx.ok(salon ? `Les membres sanctionnés peuvent s'expliquer : leurs messages arrivent dans ${salon}.` : "Contestations désactivées.");
      },
    },
  ],
};
