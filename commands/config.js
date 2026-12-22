// Aero Services — configuration du bot (owner).
const ui = require("../ui");

module.exports = [
  {
    name: "prefix",
    aliases: ["setprefix"],
    category: "config",
    level: "owner",
    usage: "[nouveau préfixe]",
    description: "Afficher ou changer le préfixe des commandes du bot (1 à 3 caractères).",
    examples: ["{p}prefix", "{p}prefix !"],
    async run(ctx) {
      if (!ctx.args[0]) {
        return ctx.reply({
          embeds: [ui.card({
            color: ui.COLORS.accent,
            title: "⚙️ Préfixe du bot",
            description: `Préfixe actuel : \`${ctx.prefix}\`\n\nChange-le avec \`${ctx.prefix}prefix <nouveau>\` (1 à 3 caractères, sans espace).`,
            fields: [{ name: "Exemples", value: "`+prefix !` · `+prefix ?`", inline: true }],
            footer: ui.BRAND + " • config",
          })],
        }, { ttl: 15 });
      }
      const next = ctx.args[0];
      if (next.length < 1 || next.length > 3 || /\s/.test(next) || /[a-zA-Z0-9]/.test(next)) {
        return ctx.fail("Le préfixe doit faire 1 à 3 caractères, sans espace ni lettre/chiffre (ex. `!`, `?`, `.`, `++`).");
      }
      ctx.cfg.prefix = next;
      ctx.host.saveCfg();
      await ctx.host.logTo(ctx.guild, { embeds: [ui.info("⚙️ Préfixe modifié", `Nouveau préfixe : \`${next}\` (par <@${ctx.author.id}>).`)] });
      return ctx.ok("Préfixe modifié", `Les commandes commencent maintenant par \`${next}\`. Exemple : \`${next}help\`.`);
    },
  },
];
