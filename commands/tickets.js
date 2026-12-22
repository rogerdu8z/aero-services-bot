// Aero Services — commandes de tickets (préfixe +, staff uniquement, dans un salon ticket).
const ui = require("../ui");
const { truncate } = require("../util");

function inTicket(ctx) {
  return ctx.channel?.parentId === ctx.ids.ticketsCat;
}

async function ticketGuard(ctx) {
  if (!inTicket(ctx)) {
    await ctx.fail("Cette commande s'utilise uniquement dans un salon ticket.");
    return false;
  }
  return true;
}

module.exports = [
  {
    name: "claim",
    aliases: ["prendre"],
    category: "tickets",
    level: "staff",
    usage: "",
    description: "Prendre en charge le ticket courant (même effet que le bouton 🙋).",
    examples: ["{p}claim"],
    async run(ctx) {
      if (!(await ticketGuard(ctx))) return;
      const prev = ctx.host.claimed.get(ctx.channel.id);
      if (prev) return ctx.fail(`Déjà pris en charge par <@${prev}>.`);
      ctx.host.claimed.set(ctx.channel.id, ctx.author.id);
      try {
        const msgs = await ctx.channel.messages.fetch({ limit: 50 });
        const panel = msgs.find(m => m.author.id === ctx.client.user.id && m.components?.some(r => r.components.some(c => c.customId === "ticket_claim")));
        if (panel) await panel.edit({ components: [ctx.host.ticketRow(ctx.author.id)] }).catch(() => {});
      } catch {}
      await ctx.host.logTo(ctx.guild, { embeds: [ui.card({ color: ui.COLORS.info, title: "🙋 Ticket pris en charge", description: `<@${ctx.author.id}> prend en charge <#${ctx.channel.id}>.` })] });
      return ctx.reply(ui.success("Ticket pris en charge", `🙋 <@${ctx.author.id}> s'occupe de ce ticket.`), { ttl: 15, allowMentions: true });
    },
  },
  {
    name: "ajouter",
    aliases: ["add"],
    category: "tickets",
    level: "staff",
    usage: "<membre>",
    description: "Ajouter un membre au ticket courant.",
    examples: ["{p}ajouter @Jean"],
    async run(ctx) {
      if (!(await ticketGuard(ctx))) return;
      if (!ctx.args[0]) return ctx.fail("Indique le membre à ajouter.");
      const member = await ctx.resolveMember(ctx.args[0]);
      if (!member) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      await ctx.channel.permissionOverwrites.edit(member.id, {
        ViewChannel: true, SendMessages: true, AttachFiles: true, EmbedLinks: true, ReadMessageHistory: true,
      }, `Ajouté au ticket par ${ctx.author.tag}`);
      return ctx.reply(ui.success("Membre ajouté", `<@${member.id}> peut maintenant voir et écrire dans ce ticket.`), { ttl: 12, allowMentions: true });
    },
  },
  {
    name: "retirer",
    aliases: ["remove"],
    category: "tickets",
    level: "staff",
    usage: "<membre>",
    description: "Retirer un membre du ticket courant.",
    examples: ["{p}retirer @Jean"],
    async run(ctx) {
      if (!(await ticketGuard(ctx))) return;
      if (!ctx.args[0]) return ctx.fail("Indique le membre à retirer.");
      const member = await ctx.resolveMember(ctx.args[0]);
      if (!member) return ctx.fail(`Membre introuvable : \`${truncate(ctx.args[0], 40)}\`.`);
      if (member.id === ctx.author.id) return ctx.fail("Tu ne peux pas te retirer toi-même du ticket.");
      if (ctx.host.isStaff(member)) return ctx.deny("Impossible de retirer un membre du staff d'un ticket.");
      await ctx.channel.permissionOverwrites.delete(member.id, `Retiré du ticket par ${ctx.author.tag}`).catch(() => {});
      return ctx.reply(ui.success("Membre retiré", `<@${member.id}> n'a plus accès à ce ticket.`), { ttl: 12 });
    },
  },
  {
    name: "rename",
    aliases: ["renommer"],
    category: "tickets",
    level: "staff",
    usage: "<nouveau-nom>",
    description: "Renommer le salon du ticket (Discord limite à 2 renommages par 10 minutes).",
    examples: ["{p}rename remboursement-jean"],
    async run(ctx) {
      if (!(await ticketGuard(ctx))) return;
      if (!ctx.args.length) return ctx.fail("Indique le nouveau nom du salon.");
      const name = ctx.args.join("-").toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9-_]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 90);
      if (!name) return ctx.fail("Nom invalide.");
      try {
        await ctx.channel.setName(name, `Renommé par ${ctx.author.tag}`);
      } catch (error) {
        return ctx.fail("Impossible de renommer ce salon (limite Discord de 2 renommages par 10 minutes ou permissions).");
      }
      return ctx.ok("Ticket renommé", `Le salon s'appelle maintenant **${name}**.`);
    },
  },
  {
    name: "fermer",
    aliases: ["close"],
    category: "tickets",
    level: "staff",
    usage: "[raison]",
    description: "Fermer le ticket courant : transcript dans #logs, copie en MP au client, puis suppression du salon.",
    examples: ["{p}fermer problème résolu", "{p}close"],
    async run(ctx) {
      if (!(await ticketGuard(ctx))) return;
      const reason = ctx.args.join(" ").trim();
      await ctx.reply(ui.card({
        color: ui.COLORS.warning,
        title: "🔒 Ticket fermé",
        description: `Fermé par <@${ctx.author.id}>${reason ? "\nMotif : " + reason : ""}.\nLe transcript est envoyé dans les logs, ce salon sera supprimé dans 5 secondes.`,
      }), { allowMentions: true });
      await ctx.host.closeTicket(ctx.channel, ctx.guild, ctx.author, reason);
    },
  },
];
