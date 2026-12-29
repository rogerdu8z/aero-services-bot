const { ChannelType: T } = require("discord.js");
const ui = require("../core/ui");
const cards = require("../features/cards");
const { askModal } = require("../core/handler");
const { progress, xpOf, addXp } = require("../features/community");
const { roleBlock, isDangerous } = require("../core/perms");
const { bar, num, chunk, fmtDuration } = require("../core/util");

const medal = i => ["🥇", "🥈", "🥉"][i] || `\`${i + 1}\``;
const ranking = cfg => Object.entries(cfg.xp).filter(x => x[1].xp > 0).sort((a, b) => b[1].xp - a[1].xp);

module.exports = {
  category: "niveaux",
  commands: [
    {
      name: "rank", aliases: ["level", "niveau"], desc: "Voir ton niveau, ton XP et ton rang", options: [{ name: "membre", type: "member", desc: "Membre (toi par défaut)" }], examples: ["rank @membre"],
      async run(ctx, { membre = ctx.member }) {
        if (!ctx.cfg.levels.on) ctx.fail(`Les niveaux sont désactivés. Un admin peut les activer avec \`${ctx.prefix}niveaux\`.`);
        const u = ctx.cfg.xp[membre.id] || { xp: 0, msgs: 0, voice: 0 }, p = progress(u.xp), pos = ranking(ctx.cfg).findIndex(x => x[0] === membre.id) + 1;
        const next = Object.entries(ctx.cfg.levels.rewards).map(([l, r]) => [Number(l), r]).filter(x => x[0] > p.level).sort((a, b) => a[0] - b[0])[0];
        const gift = next && `🎁 Prochaine récompense : <@&${next[1]}> au niveau ${next[0]}`;
        const png = await cards.rank(membre, { ...p, pos, msgs: u.msgs, voice: u.voice ? fmtDuration(u.voice * 6e4) : "" });
        if (png) return ctx.reply({ embeds: [ctx.card({ desc: [`${membre} · **Niveau ${p.level}** · ${num(u.xp)} XP au total`, gift].filter(Boolean), image: "attachment://niveau.png", time: false })], files: [{ attachment: png, name: "niveau.png" }] });
        return ctx.reply(ctx.card({ author: { name: membre.displayName, iconURL: membre.user.displayAvatarURL({ size: 64 }) }, thumb: membre.user.displayAvatarURL({ size: 256 }), color: membre.displayColor || undefined, desc: `# Niveau ${p.level}\n${bar(p.rest / p.next, 16)}\n**${num(p.rest)}** / ${num(p.next)} XP`, fields: [["🏆 Rang", pos ? `#${pos}` : "—"], ["✨ XP totale", num(u.xp)], ["💬 Messages", num(u.msgs)], ["🔊 Vocal", fmtDuration(u.voice * 6e4)], next && ["🎁 Prochaine récompense", `<@&${next[1]}> au niveau ${next[0]}`, false]] }));
      },
    },
    {
      name: "top", aliases: ["leaderboard", "classement"], desc: "Classement des membres les plus actifs", options: [{ name: "type", type: "choice", choices: ["xp", "messages", "vocal"], desc: "Critère (XP par défaut)" }],
      async run(ctx, { type = "xp" }) {
        const key = { xp: "xp", messages: "msgs", vocal: "voice" }[type], l = Object.entries(ctx.cfg.xp).filter(x => x[1][key] > 0).sort((a, b) => b[1][key] - a[1][key]).slice(0, 200), me = l.findIndex(x => x[0] === ctx.user.id);
        const show = u => ({ xp: `niveau **${progress(u.xp).level}** · ${num(u.xp)} XP`, messages: `**${num(u.msgs)}** messages`, vocal: `**${fmtDuration(u.voice * 6e4)}**` }[type]);
        const card = (p, n) => ctx.card({ title: `🏆 Classement · ${type}`, thumb: ctx.guild.iconURL({ size: 256 }), desc: p.map(([id, u], i) => `${medal(n * 10 + i)} <@${id}>\n> ${show(u)}`).join("\n") || "Personne pour l'instant.", footer: me >= 0 ? `Ton rang : #${me + 1}` : undefined });
        const pages = (l.length ? chunk(l, 10) : [[]]).map(card), who = id => { const m = ctx.guild.members.cache.get(id), u = m?.user || ctx.client.users.cache.get(id); return { name: m?.displayName || u?.username || "Ancien membre", url: (m || u)?.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }) }; };
        const png = l.length ? await cards.top(ctx.guild, `CLASSEMENT · ${{ xp: "XP", messages: "MESSAGES", vocal: "VOCAL" }[type]}`, l.slice(0, 10).map(([id, u]) => ({ ...who(id), value: show(u).replace(/\*/g, "") }))) : null;
        if (png) pages[0] = { embed: ctx.card({ title: `🏆 Classement · ${type}`, image: "attachment://classement.png", footer: me >= 0 ? `Ton rang : #${me + 1}` : undefined }), files: [{ attachment: png, name: "classement.png" }] };
        return ctx.pages(pages);
      },
    },
    {
      name: "niveaux", aliases: ["levels", "niveaux-config"], level: 3, desc: "Panneau des niveaux : activer, salon d'annonce, message, vitesse",
      async run(ctx) {
        const l = ctx.cfg.levels;
        return ctx.panel(() => ({
          embeds: [ctx.card({ title: "📈 Système de niveaux", color: l.on ? ui.C.ok : ui.C.error, desc: "XP gagnée en écrivant (15 à 25 par minute active) et en vocal (8 par minute, à plusieurs).", fields: [["État", l.on ? "🟢 Actif" : "⚫ Inactif"], ["Vitesse", `×${l.mult}`], ["Annonces", l.channel ? `<#${l.channel}>` : "Dans le salon du message"], ["Message", l.message || "Aucun", false], ["🎁 Récompenses", Object.entries(l.rewards).sort((a, b) => a[0] - b[0]).map(([n, r]) => `Niveau **${n}** → <@&${r}>`).join("\n") || `Aucune. Ajoute avec \`${ctx.prefix}recompense 5 @role\``, false]] })],
          components: [ui.row(ui.button("_on", l.on ? "Désactiver" : "Activer", l.on ? "red" : "green"), ui.button("_here", l.channel ? "Annoncer sur place" : "Annoncer dans ce salon"), ui.button("_msg", "Message", "blue", "✏️"), ui.button("_mult", `Vitesse ×${l.mult}`), ui.button("_close", "Fermer")), ui.row(ui.button("_card", "Cartes en image", l.card ? "green" : "grey", "🖼️"), ui.button("_badges", "Annoncer les badges", ctx.cfg.badgesOn ? "green" : "grey", "🏅"))],
        }), async c => {
          if (c.customId === "_card") l.card = !l.card;
          else if (c.customId === "_badges") ctx.cfg.badgesOn = !ctx.cfg.badgesOn;
          else if (c.customId === "_on") l.on = !l.on;
          else if (c.customId === "_here") l.channel = l.channel ? null : ctx.channel.id;
          else if (c.customId === "_mult") l.mult = { 0.5: 1, 1: 1.5, 1.5: 2, 2: 3, 3: 0.5 }[l.mult] || 1;
          else if (c.customId === "_msg") { const r = await askModal(c, "Message de niveau", [{ id: "m", label: "Variables : {user} {username} {level}", value: l.message, long: true, max: 1000 }]); if (r) l.message = r.m; }
          else return "stop";
          ctx.save();
        });
      },
    },
    {
      name: "recompense", aliases: ["role-level"], level: 3, desc: "Donner un rôle à partir d'un niveau (sans rôle : retire la récompense)", options: [{ name: "niveau", type: "int", min: 1, max: 500, required: true, desc: "Niveau" }, { name: "role", type: "role", desc: "Rôle" }], examples: ["recompense 10 @Actif"],
      async run(ctx, { niveau, role }) {
        const r = ctx.cfg.levels.rewards;
        if (!role) { if (!r[niveau]) ctx.fail("Aucune récompense à ce niveau."); delete r[niveau]; ctx.save(); return ctx.ok(`Récompense du niveau ${niveau} retirée.`); }
        const why = roleBlock(ctx.member, role); if (why) ctx.fail(why); if (isDangerous(role.permissions)) ctx.fail("Ce rôle a des permissions dangereuses.");
        r[niveau] = role.id; ctx.save(); return ctx.ok(`${role} sera donné au **niveau ${niveau}**.`);
      },
    },
    {
      name: "xp", level: 3, desc: "Ajouter, retirer ou remettre à zéro l'XP d'un membre", options: [{ name: "action", type: "choice", choices: ["add", "del", "reset"], required: true, desc: "Que faire ?" }, { name: "membre", type: "member", required: true, desc: "Membre" }, { name: "nombre", type: "int", min: 1, max: 1000000, desc: "Quantité" }], examples: ["xp add @membre 500"],
      async run(ctx, { action, membre, nombre }) {
        if (action === "reset") { delete ctx.cfg.xp[membre.id]; ctx.save(); return ctx.ok(`XP de ${membre} remise à zéro.`); }
        if (!nombre) ctx.fail("Il manque un argument : **nombre**."); await addXp(membre, action === "add" ? nombre : -nombre, ctx.channel);
        const u = xpOf(ctx.cfg, membre.id); return ctx.ok(`${membre} a **${num(u.xp)} XP** (niveau ${progress(u.xp).level}).`);
      },
    },
    { name: "xp-ignore", level: 3, desc: "Ne plus donner d'XP dans un salon (relancer pour annuler)", options: [{ name: "salon", type: "channel", kinds: [T.GuildText, T.GuildVoice, T.GuildAnnouncement], desc: "Salon (ici par défaut)" }], examples: ["xp-ignore #spam"], async run(ctx, { salon }) { const c = salon || ctx.channel, l = ctx.cfg.levels, had = l.ignored.includes(c.id); l.ignored = had ? l.ignored.filter(x => x !== c.id) : [...l.ignored, c.id]; ctx.save(); return ctx.ok(had ? `${c} donne de nouveau de l'XP.` : `${c} ne donne plus d'XP.`); } },
  ],
};

