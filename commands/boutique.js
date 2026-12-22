// Aero Services — commandes boutique (annonces, stock, stats, say).
const ui = require("../ui");
const { truncate } = require("../util");

module.exports = [
  {
    name: "annonce",
    aliases: ["announce"],
    category: "boutique",
    level: "staff",
    usage: "<titre> | <message>",
    description: "Publier une annonce dans #annonces. Sépare le titre et le message par ` | `.",
    examples: ["{p}annonce Mise à jour | Le nouveau launcher est disponible !", "{p}annonce Maintenance demain 20h"],
    async run(ctx) {
      const raw = ctx.raw.trim();
      if (!raw) return ctx.fail("Indique un titre et un message.");
      let title;
      let message;
      const sep = raw.match(/\s+\|\s+/);
      if (sep) {
        title = raw.slice(0, sep.index).trim();
        message = raw.slice(sep.index + sep[0].length).trim();
      } else {
        const m = raw.match(/^(\S+)\s+([\s\S]+)$/);
        title = m ? m[1] : raw;
        message = m ? m[2] : "";
      }
      const stripQuotes = s => String(s).trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
      title = stripQuotes(title);
      message = stripQuotes(message);
      if (!title || !message) return ctx.fail("Il manque le titre ou le message. Format : `" + ctx.prefix + "annonce <titre> | <message>`.");
      const channel = await ctx.guild.channels.fetch(ctx.ids.annonces).catch(() => null);
      if (!channel) return ctx.fail("Salon annonces introuvable.");
      const embed = ui.card({ color: ui.COLORS.gold, title: "📢 " + truncate(title, 240), description: message });
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
      return ctx.ok("Annonce publiée", `L'annonce a été envoyée dans <#${channel.id}>.`);
    },
  },
  {
    name: "stock",
    category: "boutique",
    level: "staff",
    usage: "[disponible|rupture|maintenance]",
    description: "Afficher ou changer le statut du stock dans #stock.",
    examples: ["{p}stock", "{p}stock disponible", "{p}stock rupture"],
    async run(ctx) {
      const states = ctx.host.STOCK_STATES;
      const token = (ctx.args[0] || "").toLowerCase();
      if (!token) {
        const current = states[ctx.cfg.stock] || states.disponible;
        return ctx.reply({
          embeds: [ui.card({
            color: current.color,
            title: current.title,
            description: current.text,
            fields: [
              { name: "Valeurs possibles", value: "`disponible` · `rupture` · `maintenance`", inline: true },
              { name: "Changer", value: `\`${ctx.prefix}stock <état>\``, inline: true },
            ],
            footer: ui.BRAND + " • stock",
          })],
        }, { ttl: 15 });
      }
      if (!states[token]) return ctx.fail("État inconnu. Choisis `disponible`, `rupture` ou `maintenance`.");
      ctx.cfg.stock = token;
      ctx.host.saveCfg();
      const channel = await ctx.guild.channels.fetch(ctx.ids.stock).catch(() => null);
      if (channel) await ctx.host.setBotMessage(channel, ctx.host.stockPayload());
      await ctx.host.logTo(ctx.guild, { embeds: [ui.info("📦 Stock modifié", `Statut : **${states[token].title}** (par <@${ctx.author.id}>)`)] });
      return ctx.ok("Stock mis à jour", `Le panneau <#${ctx.ids.stock}> affiche maintenant **${states[token].title}**.`);
    },
  },
  {
    name: "stats",
    category: "boutique",
    level: "staff",
    usage: "",
    description: "Statistiques de la boutique : tickets ouverts / fermés et stock.",
    examples: ["{p}stats"],
    async run(ctx) {
      const states = ctx.host.STOCK_STATES;
      const open = ctx.guild.channels.cache.filter(c => c.parentId === ctx.ids.ticketsCat).size;
      const claimed = ctx.guild.channels.cache.filter(c => c.parentId === ctx.ids.ticketsCat && ctx.host.claimed.has(c.id)).size;
      return ctx.reply({
        embeds: [ui.card({
          color: ui.COLORS.accent,
          title: "📊 Statistiques " + ui.BRAND,
          description: "Tickets et activité de la boutique.",
          fields: [
            { name: "🎫 Tickets ouverts", value: String(open), inline: true },
            { name: "🙋 Pris en charge", value: String(claimed), inline: true },
            { name: "🗃️ Tickets fermés", value: String(ctx.cfg.ticketsClosed || 0), inline: true },
            { name: "📦 Stock", value: states[ctx.cfg.stock]?.title || ctx.cfg.stock, inline: true },
            { name: "👥 Membres", value: String(ctx.guild.memberCount), inline: true },
            { name: "🎮 Jeux", value: ctx.host.GAMES.join("\n"), inline: true },
          ],
          footer: ui.BRAND + " • stats",
        })],
      });
    },
  },
  {
    name: "say",
    category: "boutique",
    level: "staff",
    usage: "<message>",
    description: "Faire parler le bot dans le salon courant.",
    examples: ["{p}say Bienvenue à tous !"],
    async run(ctx) {
      const text = ctx.raw.trim();
      if (!text) return ctx.fail("Indique le message à envoyer.");
      await ctx.channel.send({ content: truncate(text, 2000), allowedMentions: { parse: [] } });
    },
  },
];
