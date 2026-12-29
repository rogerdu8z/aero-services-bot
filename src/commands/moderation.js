const { PermissionFlagsBits: P, ChannelType: T } = require("discord.js");
const ui = require("../core/ui");
const { record, notify, log, snipes, TITLES, who } = require("../features/logs");
const { blockReason, roleBlock, isDangerous } = require("../core/perms");
const { botAction } = require("../features/security");
const { strike } = require("../features/automod");
const { schedule, unschedule } = require("../features/community");
const { fmtDuration, ts, chunk, truncate, plural } = require("../core/util");

const MAX_MUTE = 28 * 864e5, TEXT = [T.GuildText, T.GuildAnnouncement, T.GuildForum];
const who1 = { name: "membre", type: "member", required: true, desc: "Membre (mention, ID ou pseudo)" };
const why = { name: "raison", type: "text", desc: "Raison" };
const salon = { name: "salon", type: "channel", desc: "Salon (ici par défaut)" };
const guard = (ctx, m) => { const r = blockReason(ctx.member, m); if (r) ctx.fail(r); };
const audit = (ctx, reason) => truncate(`${ctx.user.username} : ${reason || "aucune raison"}`, 500);
const done = (ctx, type, user, s) => {
  const [emoji, name, color] = TITLES[type];
  return ctx.reply(ui.card(ctx.guild, { color, author: who(user), title: `${emoji} ${name}`, desc: ui.quote([`**Membre** · <@${user.id}>`, `**Raison** · ${s.reason}`, s.dur && `**Durée** · ${fmtDuration(s.dur)} (fin ${ts(s.at + s.dur)})`]), footer: `Dossier n°${s.id}` }));
};

// Ferme ou cache un salon en mémorisant l'état exact de @everyone.
async function toggle(ctx, ch, kind, on) {
  const saved = ctx.cfg[kind], perms = kind === "locks" ? ["SendMessages", "Connect"] : ["ViewChannel"];
  if (on === !!saved[ch.id]) return false;
  const o = ch.permissionOverwrites.cache.get(ctx.guild.id);
  if (on) {
    const prev = Object.fromEntries(perms.map(p => [p, o?.allow.has(P[p]) ? true : o?.deny.has(P[p]) ? false : null]));
    await ch.permissionOverwrites.edit(ctx.guild.id, Object.fromEntries(perms.map(p => [p, false])), { reason: audit(ctx, "fermeture") });
    saved[ch.id] = prev;
  } else {
    await ch.permissionOverwrites.edit(ctx.guild.id, saved[ch.id], { reason: audit(ctx, "ouverture") });
    delete saved[ch.id];
  }
  ctx.save();
  return true;
}
const channelCmd = (name, aliases, kind, on, desc, text) => ({
  name, aliases, level: 2, desc, options: [salon], bot: [P.ManageChannels, P.ManageRoles], examples: [name, `${name} #général`],
  async run(ctx, { salon: s }) {
    const ch = s || ctx.channel;
    if (ch.isThread?.()) ctx.fail("Utilise cette commande dans un salon, pas dans un fil.");
    if (!await toggle(ctx, ch, kind, on)) ctx.fail(on ? "C'est déjà fait dans ce salon." : `Ce salon n'a pas été modifié avec \`${ctx.prefix}${kind === "locks" ? "lock" : "hide"}\`.`);
    return ctx.ok(`${ch} ${text}`);
  },
});
const allCmd = (name, on, desc) => ({
  name, level: 3, desc, bot: [P.ManageChannels, P.ManageRoles], cooldown: 15,
  async run(ctx) {
    if (!await ctx.confirm(on ? "Fermer **tous les salons** à @everyone ? L'état actuel sera mémorisé." : "Rouvrir tous les salons fermés avec le bot ?")) return;
    let n = 0; for (const c of ctx.guild.channels.cache.filter(c => !c.isThread() && c.type !== T.GuildCategory).values()) if (await toggle(ctx, c, "locks", on).catch(() => false)) n++;
    return ctx.ok(`**${n}** salons ${on ? "fermés" : "rouverts"}.`);
  },
});

module.exports = {
  category: "moderation",
  commands: [
    {
      name: "warn", aliases: ["avertir"], level: 1, desc: "Avertir un membre", options: [who1, why], examples: ["warn @membre spam"],
      async run(ctx, { membre, raison }) {
        guard(ctx, membre);
        const s = record(ctx.guild, { type: "warn", user: membre.user, mod: ctx.user, reason: raison });
        await notify(ctx.guild, membre.user, "warn", raison);
        await done(ctx, "warn", membre.user, s);
        await strike(membre, "avertissement");
      },
    },
    {
      name: "sanctions", aliases: ["avertissements", "warns", "historique"], level: 1, desc: "Voir l'historique des sanctions d'un membre", options: [{ name: "membre", type: "user", required: true, desc: "Membre ou ID" }], examples: ["sanctions @membre"],
      async run(ctx, { membre }) {
        const list = [...(ctx.cfg.sanctions[membre.id] || [])].reverse();
        if (!list.length) return ctx.reply(ctx.card({ color: ui.C.ok, author: who(membre), desc: "✨  Aucune sanction. Dossier vierge." }));
        const count = {}; for (const s of list) count[s.type] = (count[s.type] || 0) + 1;
        const head = Object.entries(count).map(([t, n]) => `${TITLES[t]?.[0] || "📌"} ${n}`).join("  ·  ");
        return ctx.pages(chunk(list, 6).map(p => ctx.card({ color: ui.C.mod, author: who(membre), title: "📋 Historique des sanctions", thumb: membre.displayAvatarURL({ size: 128 }), desc: `${head}\n\n` + p.map(s => `**${TITLES[s.type]?.[0] || "📌"} ${TITLES[s.type]?.[1] || s.type}** · n°${s.id} · ${ts(s.at)}\n> ${truncate(s.reason, 200)}\n> par <@${s.mod}>${s.dur ? ` · ${fmtDuration(s.dur)}` : ""}`).join("\n\n"), footer: plural(list.length, "sanction") })));
      },
    },
    {
      name: "delsanction", aliases: ["unwarn"], level: 2, desc: "Supprimer une sanction de l'historique par son numéro", options: [{ name: "membre", type: "user", required: true, desc: "Membre" }, { name: "numero", type: "int", min: 1, required: true, desc: "Numéro du dossier" }], examples: ["delsanction @membre 12"],
      async run(ctx, { membre, numero }) {
        const list = ctx.cfg.sanctions[membre.id] || [], at = list.findIndex(s => s.id === numero);
        if (at < 0) ctx.fail(`Aucune sanction n°${numero} pour ce membre.`);
        if (membre.id === ctx.user.id && ctx.level < 4) ctx.fail("Tu ne peux pas effacer tes propres sanctions.");
        const [s] = list.splice(at, 1); ctx.save();
        await log(ctx.guild, "mod", ctx.card({ color: ui.C.info, title: "🧽 Sanction effacée", desc: `n°${s.id} de <@${membre.id}> effacée par ${ctx.user}\n> ${s.reason}` }));
        return ctx.ok(`Sanction n°${numero} supprimée.`);
      },
    },
    {
      name: "clearsanctions", aliases: ["effacer-avertissements", "clearwarns"], level: 3, desc: "Effacer tout l'historique d'un membre", options: [{ name: "membre", type: "user", required: true, desc: "Membre" }], examples: ["clearsanctions @membre"],
      async run(ctx, { membre }) {
        const n = ctx.cfg.sanctions[membre.id]?.length || 0; if (!n) ctx.fail("Ce membre n'a aucune sanction.");
        if (membre.id === ctx.user.id && ctx.level < 4) ctx.fail("Tu ne peux pas effacer tes propres sanctions.");
        if (!await ctx.confirm(`Effacer définitivement les **${n}** sanctions de <@${membre.id}> ?`)) return;
        delete ctx.cfg.sanctions[membre.id]; delete ctx.cfg.strikes[membre.id]; ctx.save();
        await log(ctx.guild, "mod", ctx.card({ color: ui.C.info, title: "🧽 Historique effacé", desc: `${n} sanctions de <@${membre.id}> effacées par ${ctx.user}` }));
        return ctx.ok(`${plural(n, "sanction")} effacée(s).`);
      },
    },
    {
      name: "mute", aliases: ["timeout", "tempmute", "to"], level: 1, desc: "Exclure temporairement un membre (28 jours maximum)", bot: [P.ModerateMembers], options: [who1, { name: "duree", type: "duration", desc: "Durée (1 h par défaut)" }, why], examples: ["mute @membre 30m insultes", "mute @membre"],
      async run(ctx, { membre, duree = 36e5, raison }) {
        guard(ctx, membre);
        if (duree > MAX_MUTE) ctx.fail("Discord limite l'exclusion à **28 jours**.");
        if (membre.permissions.has(P.Administrator)) ctx.fail("Discord interdit d'exclure un administrateur. Retire d'abord son rôle.");
        await membre.timeout(duree, audit(ctx, raison));
        const s = record(ctx.guild, { type: "mute", user: membre.user, mod: ctx.user, reason: raison, dur: duree });
        await notify(ctx.guild, membre.user, "mute", raison, duree);
        return done(ctx, "mute", membre.user, s);
      },
    },
    {
      name: "unmute", aliases: ["untimeout"], level: 1, desc: "Lever l'exclusion d'un membre", bot: [P.ModerateMembers], options: [who1, why], examples: ["unmute @membre"],
      async run(ctx, { membre, raison }) {
        if (!membre.isCommunicationDisabled()) ctx.fail("Ce membre n'est pas exclu.");
        guard(ctx, membre);
        await membre.timeout(null, audit(ctx, raison));
        return done(ctx, "unmute", membre.user, record(ctx.guild, { type: "unmute", user: membre.user, mod: ctx.user, reason: raison }));
      },
    },
    {
      name: "mutelist", level: 1, desc: "Voir les membres actuellement exclus",
      async run(ctx) { const l = [...ctx.guild.members.cache.filter(m => m.isCommunicationDisabled()).values()]; return ctx.pages((l.length ? chunk(l, 15) : [[]]).map(p => ctx.card({ title: "🔇 Membres exclus", desc: p.map(m => `${m} · fin ${ts(m.communicationDisabledUntilTimestamp)}`).join("\n") || "Personne n'est exclu en ce moment." }))); },
    },
    {
      name: "kick", level: 2, desc: "Expulser un membre", bot: [P.KickMembers], options: [who1, why], examples: ["kick @membre pub"],
      async run(ctx, { membre, raison }) {
        guard(ctx, membre);
        if (await botAction(ctx.member, null)) ctx.fail("Limite d'expulsions dépassée : l'antiban s'est déclenché.");
        await notify(ctx.guild, membre.user, "kick", raison);
        await membre.kick(audit(ctx, raison));
        return done(ctx, "kick", membre.user, record(ctx.guild, { type: "kick", user: membre.user, mod: ctx.user, reason: raison }));
      },
    },
    ...[["ban", "Bannir un membre, même s'il a quitté le serveur (avec son ID)", false], ["tempban", "Bannir un membre pour une durée limitée", true]].map(([name, desc, temp]) => ({
      name, level: 2, desc, bot: [P.BanMembers], options: [{ name: "membre", type: "user", required: true, desc: "Membre (mention ou ID)" }, ...(temp ? [{ name: "duree", type: "duration", required: true, desc: "Durée (ex. 7j)" }] : []), why], examples: temp ? ["tempban @membre 7j toxicité"] : ["ban @membre scam", "ban 123456789012345678 raid"],
      async run(ctx, { membre, duree, raison }) {
        const m = await ctx.guild.members.fetch(membre.id).catch(() => null);
        if (m) guard(ctx, m); else if (await ctx.guild.bans.fetch(membre.id).catch(() => null)) ctx.fail("Cette personne est déjà bannie.");
        if (await botAction(ctx.member, membre.id)) ctx.fail("Limite de bannissements dépassée : l'antiban s'est déclenché.");
        if (m) await notify(ctx.guild, membre, name, raison, duree);
        await ctx.guild.bans.create(membre.id, { reason: audit(ctx, raison), deleteMessageSeconds: 86400 });
        unschedule(ctx.guild.id, t => t.type === "unban" && t.user === membre.id);
        if (temp) schedule(ctx.guild.id, "unban", Date.now() + duree, { user: membre.id });
        return done(ctx, name, membre, record(ctx.guild, { type: name, user: membre, mod: ctx.user, reason: raison, dur: duree }));
      },
    })),
    {
      name: "unban", level: 2, desc: "Débannir quelqu'un", bot: [P.BanMembers], options: [{ name: "membre", type: "user", required: true, desc: "ID de la personne" }, why], examples: ["unban 123456789012345678"],
      async run(ctx, { membre, raison }) {
        if (!await ctx.guild.bans.fetch(membre.id).catch(() => null)) ctx.fail("Cette personne n'est pas bannie.");
        if (ctx.cfg.security.blacklist[membre.id]) ctx.fail(`Cette personne est en liste noire. Un owner doit d'abord faire \`${ctx.prefix}unbl\`.`);
        await ctx.guild.bans.remove(membre.id, audit(ctx, raison));
        unschedule(ctx.guild.id, t => t.type === "unban" && t.user === membre.id);
        return done(ctx, "unban", membre, record(ctx.guild, { type: "unban", user: membre, mod: ctx.user, reason: raison }));
      },
    },
    {
      name: "banlist", aliases: ["bans"], level: 2, desc: "Voir les personnes bannies", bot: [P.BanMembers],
      async run(ctx) { const l = [...(await ctx.guild.bans.fetch({ limit: 1000 })).values()]; return ctx.pages((l.length ? chunk(l, 12) : [[]]).map(p => ctx.card({ title: "🔨 Bannissements", desc: p.map(b => `**${b.user.username}** \`${b.user.id}\`\n> ${truncate(b.reason || "Aucune raison", 90)}`).join("\n") || "Personne n'est banni.", footer: plural(l.length, "bannissement") }))); },
    },
    {
      name: "clear", aliases: ["purge"], level: 1, desc: "Supprimer des messages, avec filtre par membre ou par type", bot: [P.ManageMessages], cooldown: 3,
      options: [{ name: "nombre", type: "int", min: 1, max: 500, required: true, desc: "Nombre de messages (500 maximum)" }, { name: "membre", type: "user", desc: "Seulement ceux de ce membre" }, { name: "filtre", type: "choice", choices: ["bots", "images", "liens"], desc: "Seulement ce type" }], examples: ["clear 50", "clear 20 @membre", "clear 100 bots"],
      async run(ctx, { nombre, membre, filtre }) {
        await ctx.source.delete().catch(() => {});
        const test = m => !m.pinned && (!membre || m.author.id === membre.id) && (!filtre || (filtre === "bots" ? m.author.bot : filtre === "images" ? m.attachments.size > 0 : /https?:\/\//.test(m.content)));
        let left = nombre, before, n = 0, old = false;
        for (let page = 0; left > 0 && page < 10 && !old; page++) {
          const list = await ctx.channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
          if (!list.size) break;
          before = list.last().id;
          old = Date.now() - list.last().createdTimestamp > 14 * 864e5 - 6e4;
          const pick = [...list.filter(m => test(m) && Date.now() - m.createdTimestamp < 14 * 864e5 - 6e4).values()].slice(0, left);
          if (!pick.length) continue;
          n += (await ctx.channel.bulkDelete(pick, true)).size; left -= pick.length;
        }
        const note = old && left > 0 ? "\nDiscord refuse la suppression groupée des messages de plus de 14 jours." : "";
        const embed = n ? ui.ok(ctx.guild, `**${plural(n, "message")}** supprimé(s).${note}`) : ui.warn(ctx.guild, `Aucun message à supprimer.${note}`);
        const m = await ctx.channel.send({ embeds: [embed] }); setTimeout(() => m.delete().catch(() => {}), 5000).unref();
      },
    },
    channelCmd("lock", [], "locks", true, "Fermer un salon à @everyone", "est fermé. 🔒"),
    channelCmd("unlock", [], "locks", false, "Rouvrir un salon fermé", "est de nouveau ouvert. 🔓"),
    channelCmd("hide", [], "hides", true, "Cacher un salon à @everyone", "est caché. 👻"),
    channelCmd("unhide", [], "hides", false, "Rendre visible un salon caché", "est de nouveau visible. 👀"),
    allCmd("lockall", true, "Fermer tous les salons"), allCmd("unlockall", false, "Rouvrir tous les salons fermés"),
    {
      name: "slowmode", aliases: ["slow"], level: 2, desc: "Régler le mode lent d'un salon", bot: [P.ManageChannels], options: [{ name: "duree", type: "string", required: true, desc: "Durée (5s, 1m…) ou off, 6 h maximum" }, salon], examples: ["slowmode 10s", "slowmode off #général"],
      async run(ctx, { duree, salon: s }) {
        const ms = /^(off|0)$/i.test(duree) ? 0 : require("../core/util").parseDuration(duree) ?? ctx.fail("Durée invalide. Exemples : `10s`, `1m`, `off`."), c = s || ctx.channel;
        if (ms > 216e5) ctx.fail("Le mode lent est limité à 6 heures.");
        if (!TEXT.includes(c.type) && !c.isThread?.() && c.type !== T.GuildVoice) ctx.fail("Ce salon n'a pas de mode lent.");
        await c.setRateLimitPerUser(ms / 1000, audit(ctx, "mode lent"));
        return ctx.ok(ms ? `Mode lent de **${fmtDuration(ms)}** dans ${c}.` : `Mode lent désactivé dans ${c}.`);
      },
    },
    {
      name: "nick", aliases: ["pseudo"], level: 1, desc: "Changer le pseudo d'un membre (vide pour l'enlever)", bot: [P.ManageNicknames], options: [who1, { name: "pseudo", type: "text", desc: "Nouveau pseudo" }], examples: ["nick @membre Alex"],
      async run(ctx, { membre, pseudo }) {
        if (membre.id !== ctx.user.id) guard(ctx, membre); else if (membre.id === ctx.guild.ownerId) ctx.fail("Discord interdit de changer le pseudo du propriétaire.");
        if (pseudo?.length > 32) ctx.fail("Un pseudo fait 32 caractères maximum.");
        await membre.setNickname(pseudo || null, audit(ctx, "pseudo"));
        return ctx.ok(pseudo ? `${membre} s'appelle maintenant **${pseudo}**.` : `Pseudo de ${membre} retiré.`);
      },
    },
    ...[["addrole", true, "Donner un rôle à un membre"], ["delrole", false, "Retirer un rôle à un membre"]].map(([name, add, desc]) => ({
      name, level: 2, desc, bot: [P.ManageRoles], options: [who1, { name: "role", type: "role", required: true, desc: "Rôle" }], examples: [`${name} @membre VIP`],
      async run(ctx, { membre, role }) {
        const r = roleBlock(ctx.member, role); if (r) ctx.fail(r);
        if (add && isDangerous(role.permissions) && ctx.level < 4) ctx.fail("Ce rôle a des permissions dangereuses : seul un owner peut le donner avec le bot.");
        if (membre.id !== ctx.user.id && !add) guard(ctx, membre);
        if (membre.roles.cache.has(role.id) === add) ctx.fail(add ? "Ce membre a déjà ce rôle." : "Ce membre n'a pas ce rôle.");
        await membre.roles[add ? "add" : "remove"](role, audit(ctx, name));
        return ctx.ok(`${role} ${add ? "donné à" : "retiré à"} ${membre}.`);
      },
    })),
    {
      name: "temprole", level: 2, desc: "Donner un rôle pour une durée limitée", bot: [P.ManageRoles], options: [who1, { name: "duree", type: "duration", required: true, desc: "Durée (ex. 7j)" }, { name: "role", type: "role", required: true, desc: "Rôle" }], examples: ["temprole @membre 7j VIP"],
      async run(ctx, { membre, duree, role }) {
        const r = roleBlock(ctx.member, role); if (r) ctx.fail(r);
        if (isDangerous(role.permissions) && ctx.level < 4) ctx.fail("Ce rôle a des permissions dangereuses : seul un owner peut le donner avec le bot.");
        await membre.roles.add(role, audit(ctx, "rôle temporaire"));
        unschedule(ctx.guild.id, t => t.type === "unrole" && t.user === membre.id && t.role === role.id);
        schedule(ctx.guild.id, "unrole", Date.now() + duree, { user: membre.id, role: role.id });
        return ctx.ok(`${role} donné à ${membre} jusqu'à ${ts(Date.now() + duree, "f")}.`);
      },
    },
    {
      name: "derank", level: 3, desc: "Retirer tous les rôles d'un membre", bot: [P.ManageRoles], options: [who1, why], examples: ["derank @membre abus"],
      async run(ctx, { membre, raison }) {
        guard(ctx, membre);
        const top = ctx.guild.members.me.roles.highest, keep = membre.roles.cache.filter(r => r.id !== ctx.guild.id && (r.managed || r.comparePositionTo(top) >= 0));
        await membre.roles.set([...keep.keys()], audit(ctx, raison));
        return done(ctx, "derank", membre.user, record(ctx.guild, { type: "derank", user: membre.user, mod: ctx.user, reason: raison }));
      },
    },
    {
      name: "note", aliases: ["notes"], level: 1, desc: "Lire ou ajouter une note interne sur un membre (à utiliser dans un salon staff)", options: [{ name: "membre", type: "user", required: true, desc: "Membre" }, { name: "texte", type: "text", desc: "Note à ajouter (vide pour lire, « clear » pour effacer)" }], examples: ["note @membre à surveiller", "note @membre"],
      async run(ctx, { membre, texte }) {
        const list = (ctx.cfg.notes[membre.id] ||= []);
        if (texte?.toLowerCase() === "clear") { if (ctx.level < 2) ctx.fail("Effacer les notes demande la **Perm 2**."); delete ctx.cfg.notes[membre.id]; ctx.save(); return ctx.ok("Notes effacées."); }
        if (texte) { list.push({ text: truncate(texte, 500), by: ctx.user.id, at: Date.now() }); if (list.length > 25) list.shift(); ctx.save(); return ctx.ok(`Note ajoutée sur <@${membre.id}>.`); }
        return ctx.pages((list.length ? chunk([...list].reverse(), 6) : [[]]).map(p => ctx.card({ author: who(membre), title: "🗒️ Notes internes", desc: p.map(n => `> ${n.text}\n— <@${n.by}> ${ts(n.at)}`).join("\n\n") || "Aucune note." })));
      },
    },
    {
      name: "snipe", aliases: ["snip"], level: 1, desc: "Revoir les derniers messages supprimés du salon",
      async run(ctx) {
        const l = snipes.get(ctx.channel.id); if (!l?.length) ctx.fail("Aucun message supprimé récemment ici.");
        return ctx.pages(l.map((s, i) => ctx.card({ author: who(s.author), title: "👀 Message supprimé", desc: s.content || "*(sans texte)*", image: s.image, fields: [["Supprimé", ts(s.at)]], footer: `${i + 1}/${l.length}` })));
      },
    },
    {
      name: "renew", aliases: ["nuke"], level: 3, desc: "Recréer le salon à l'identique, vidé de ses messages", bot: [P.ManageChannels], cooldown: 15,
      async run(ctx) {
        const c = ctx.channel;
        if (![T.GuildText, T.GuildAnnouncement].includes(c.type)) ctx.fail("Utilise cette commande dans un salon textuel.");
        if ([ctx.guild.rulesChannelId, ctx.guild.publicUpdatesChannelId].includes(c.id)) ctx.fail("Discord interdit de supprimer ce salon : il est requis par le mode communauté.");
        if (Object.values(ctx.cfg.logs).includes(c.id) && ctx.level < 4) ctx.fail("Seul un owner peut recréer un salon de logs.");
        if (ctx.cfg.tickets.open[c.id]) ctx.fail(`C'est un ticket : utilise \`${ctx.prefix}close\`.`);
        if (!await ctx.confirm(`Recréer ${c} ? **Tous ses messages seront perdus définitivement.**`, { label: "Recréer le salon" })) return;
        const n = await c.clone({ reason: audit(ctx, "renew") }); await n.setPosition(c.rawPosition).catch(() => {});
        const swap = o => { for (const k of Object.keys(o)) { if (o[k] === c.id) o[k] = n.id; else if (o[k] && typeof o[k] === "object") swap(o[k]); } for (const k of Object.keys(o)) if (k === c.id) { o[n.id] = o[k]; delete o[k]; } };
        swap(ctx.cfg); ctx.save();
        await c.delete(audit(ctx, "renew"));
        const m = await n.send({ embeds: [ui.ok(ctx.guild, `Salon recréé par ${ctx.user}.`)] }); setTimeout(() => m.delete().catch(() => {}), 10e3).unref();
      },
    },
    {
      name: "voicekick", level: 1, desc: "Déconnecter un membre du vocal", bot: [P.MoveMembers], options: [who1], examples: ["voicekick @membre"],
      async run(ctx, { membre }) { guard(ctx, membre); if (!membre.voice.channel) ctx.fail("Ce membre n'est pas en vocal."); await membre.voice.disconnect(audit(ctx, "voicekick")); return ctx.ok(`${membre} a été déconnecté.`); },
    },
    {
      name: "bringall", aliases: ["voicemove"], level: 2, desc: "Déplacer tout un salon vocal vers un autre", bot: [P.MoveMembers], options: [{ name: "vers", type: "channel", kinds: [T.GuildVoice, T.GuildStageVoice], required: true, desc: "Salon d'arrivée" }, { name: "depuis", type: "channel", kinds: [T.GuildVoice, T.GuildStageVoice], desc: "Salon de départ (le tien par défaut)" }], examples: ["bringall \"Général 1\""],
      async run(ctx, { vers, depuis }) {
        const from = depuis || ctx.member.voice.channel || ctx.fail("Va dans un vocal, ou précise le salon de départ.");
        if (from.id === vers.id) ctx.fail("Le départ et l'arrivée sont le même salon.");
        let n = 0; for (const m of from.members.values()) if (await m.voice.setChannel(vers).then(() => true, () => false)) n++;
        return ctx.ok(`**${plural(n, "membre")}** déplacé(s) vers ${vers}.`);
      },
    },
  ],
};
