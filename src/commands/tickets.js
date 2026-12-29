const { PermissionFlagsBits: P, ChannelType: T, RoleSelectMenuBuilder, ChannelSelectMenuBuilder, OverwriteType } = require("discord.js");
const ui = require("../core/ui");
const { askModal } = require("../core/handler");
const K = require("../features/tickets");
const { defaultOptions } = require("../features/structure");
const { publishApply } = require("../features/applications");
const { roleBlock, isDangerous } = require("../core/perms");
const { truncate, bar, ts, parseDuration, fmtDuration } = require("../core/util");

const delay = v => (v ? fmtDuration(v) : "off"), readDelay = (ctx, s) => { if (/^(off|0|non)?$/i.test(s)) return 0; const v = parseDuration(s); if (!v || v < 36e5) ctx.fail("Délai invalide : au moins `1h`, par exemple `24h` ou `2j`, ou `off`."); return v; };

const staffOnly = ctx => { const x = K.current(ctx.channel); if (!K.isStaff(ctx.member, x)) ctx.fail("Réservé à l'équipe."); return x; };

module.exports = {
  category: "tickets",
  commands: [
    {
      name: "ticket-setup", aliases: ["ticket", "tickets", "ticket-settings"], level: 3, desc: "Panneau de configuration des tickets : motifs, équipe, apparence, publication", bot: [P.ManageChannels, P.ManageRoles],
      async run(ctx) {
        const t = ctx.cfg.tickets; let sel = null;
        if (!t.options.length) { t.options = defaultOptions(); ctx.save(); }
        let target = t.channel || ctx.channel.id;
        return ctx.panel(() => {
          const opt = t.options.find(o => o.id === sel);
          const embeds = [ctx.card({
            title: "🎫 Configuration des tickets", desc: ["Choisis un motif pour le modifier, puis clique sur **Publier**.", !t.roles.length && "\n⚠️ Aucun rôle d'équipe : seuls les administrateurs verront les tickets."].filter(Boolean),
            fields: [["Titre", t.title], ["Affichage", t.style === "menu" ? "Menu déroulant" : "Boutons"], ["Tickets par membre", String(t.max)], ["⏰ Relance", t.auto.remind ? `après ${delay(t.auto.remind)}` : "jamais"], ["🔒 Fermeture auto", t.auto.remind && t.auto.close ? `${delay(t.auto.close)} après la relance` : "jamais"], ["Équipe", t.roles.map(r => `<@&${r}>`).join(" ") || "Aucune"], ["Catégorie", t.category ? `<#${t.category}>` : "Aucune"], ["Publication", `<#${target}>`], ["Motifs", t.options.map(o => `${o.id === sel ? "▶ " : ""}${o.emoji || "🎫"} **${o.label}** — ${o.desc || "…"}`).join("\n") || "Aucun", false]],
          })];
          const components = [
            ui.row(ui.select("_opt", "Modifier un motif", [...t.options.map(o => ({ label: o.label, value: o.id, desc: o.desc, emoji: o.emoji || "🎫", def: o.id === sel })), ...(t.options.length < 15 ? [{ label: "Ajouter un motif", value: "+", emoji: "➕" }] : [])])),
            ui.row(new RoleSelectMenuBuilder().setCustomId("_roles").setPlaceholder("Rôles de l'équipe").setMinValues(0).setMaxValues(10).setDefaultRoles(t.roles.filter(r => ctx.guild.roles.cache.has(r)).slice(0, 10))),
            ui.row(new ChannelSelectMenuBuilder().setCustomId("_cat").setPlaceholder("Catégorie où créer les tickets").setChannelTypes(T.GuildCategory)),
            ui.row(new ChannelSelectMenuBuilder().setCustomId("_ch").setPlaceholder("Salon où publier le panneau").setChannelTypes(T.GuildText)),
            opt ? ui.row(ui.button("_edit", "Modifier ce motif", "blue", "✏️"), ui.button("_del", "Supprimer ce motif", "red", "🗑️"), ui.button("_back", "Retour"))
              : ui.row(ui.button("_text", "Textes", "blue", "✏️"), ui.button("_style", t.style === "menu" ? "En boutons" : "En menu"), ui.button("_rating", t.rating ? "Avis : oui" : "Avis : non", "grey", "⭐"), ui.button("_pub", "Publier", "green", "📨", !t.options.length), ui.button("_close", "Fermer")),
          ];
          return { embeds, components };
        }, async c => {
          const id = c.customId, opt = t.options.find(o => o.id === sel);
          const form = o => [{ id: "l", label: "Nom", value: o?.label, required: true, max: 80 }, { id: "e", label: "Emoji", value: o?.emoji || "🎫", max: 60 }, { id: "d", label: "Description courte", value: o?.desc, max: 100 }, { id: "m", label: "Message d'ouverture (facultatif)", value: o?.message, long: true, max: 1500 }];
          const read = r => {
            if (r.e && !/^(<a?:\w+:\d+>|\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]*|[\u{1f1e6}-\u{1f1ff}]{2})$/u.test(r.e)) ctx.fail("Cet emoji n'est pas valide.");
            return { label: r.l, emoji: r.e || "🎫", desc: r.d, message: r.m || null };
          };
          if (id === "_opt") {
            if (c.values[0] === "+") { const r = await askModal(c, "Nouveau motif", form()); if (r) t.options.push({ id: Date.now().toString(36), roles: [], ...read(r) }); }
            else sel = c.values[0];
          } else if (id === "_edit") { const r = await askModal(c, "Modifier le motif", form(opt)); if (r) Object.assign(opt, read(r)); }
          else if (id === "_del") { t.options = t.options.filter(o => o.id !== sel); sel = null; }
          else if (id === "_back") sel = null;
          else if (id === "_roles") t.roles = [...c.values].filter(r => r !== ctx.guild.id);
          else if (id === "_cat") t.category = c.values[0];
          else if (id === "_ch") target = c.values[0];
          else if (id === "_style") t.style = t.style === "menu" ? "boutons" : "menu";
          else if (id === "_rating") t.rating = !t.rating;
          else if (id === "_text") { const r = await askModal(c, "Textes du panneau", [{ id: "t", label: "Titre", value: t.title, required: true, max: 200 }, { id: "d", label: "Description", value: t.description, long: true, required: true, max: 1500 }, { id: "n", label: "Tickets ouverts par membre (1 à 10)", value: String(t.max), required: true, max: 2 }, { id: "a", label: "Relancer sans réponse après (24h, off)", value: delay(t.auto.remind), max: 12 }, { id: "z", label: "Puis fermer après (2j, off)", value: delay(t.auto.close), max: 12 }]); if (r) { const n = Number(r.n); if (!(n >= 1 && n <= 10)) ctx.fail("Le nombre de tickets doit être entre 1 et 10."); Object.assign(t, { title: r.t, description: r.d, max: n, auto: { remind: readDelay(ctx, r.a), close: readDelay(ctx, r.z) } }); } }
          else if (id === "_pub") { await c.deferUpdate(); await K.publish(ctx.guild, ctx.guild.channels.cache.get(target)); ctx.save(); await c.followUp({ embeds: [ui.ok(ctx.guild, `Panneau publié dans <#${target}>.`)], flags: 64 }); return; }
          else if (id === "_close") return "stop";
          ctx.save();
        });
      },
    },
    { name: "claim", aliases: ["prendre"], desc: "Prendre le ticket en charge", async run(ctx) { return ctx.reply(await K.claim(ctx.channel, ctx.member)); } },
    {
      name: "close", aliases: ["fermer"], desc: "Fermer le ticket et enregistrer la conversation", options: [{ name: "raison", type: "text", desc: "Raison" }], examples: ["close problème réglé"],
      async run(ctx, { raison }) {
        const x = K.current(ctx.channel); if (x.user !== ctx.user.id && !K.isStaff(ctx.member, x)) ctx.fail("Seuls le membre et l'équipe peuvent fermer ce ticket.");
        await ctx.reply(ctx.card({ desc: "🔒  Fermeture en cours…", time: false })); await K.close(ctx.channel, ctx.user, truncate(raison || "", 300));
      },
    },
    {
      name: "ticket-add", aliases: ["ajouter", "add"], desc: "Ajouter un membre au ticket", options: [{ name: "membre", type: "member", required: true, desc: "Membre" }], examples: ["add @membre"],
      async run(ctx, { membre }) { staffOnly(ctx); await ctx.channel.permissionOverwrites.create(membre.id, { ViewChannel: true, SendMessages: true, AttachFiles: true, ReadMessageHistory: true }, { type: OverwriteType.Member }); return ctx.reply({ content: `${membre}`, embeds: [ui.ok(ctx.guild, `${membre} a accès au ticket.`)], allowedMentions: { users: [membre.id] } }); },
    },
    {
      name: "ticket-remove", aliases: ["retirer", "remove"], desc: "Retirer un membre du ticket", options: [{ name: "membre", type: "member", required: true, desc: "Membre" }], examples: ["remove @membre"],
      async run(ctx, { membre }) { const x = staffOnly(ctx); if (membre.id === x.user) ctx.fail("C'est l'auteur du ticket. Ferme plutôt le ticket."); if (!ctx.channel.permissionOverwrites.cache.has(membre.id)) ctx.fail("Ce membre n'a pas été ajouté à ce ticket."); await ctx.channel.permissionOverwrites.delete(membre.id); return ctx.ok(`${membre} n'a plus accès au ticket.`); },
    },
    {
      name: "rename", aliases: ["renommer"], desc: "Renommer le ticket", options: [{ name: "nom", type: "text", required: true, desc: "Nouveau nom" }], examples: ["rename urgent-paiement"], cooldown: 5,
      async run(ctx, { nom }) { staffOnly(ctx); await ctx.channel.setName(truncate(nom, 90)); return ctx.ok(`Ticket renommé en **${truncate(nom, 90)}**.`); },
    },
    { name: "priorite", aliases: ["prio", "priority"], desc: "Changer la priorité du ticket", options: [{ name: "niveau", type: "choice", choices: Object.keys(K.PRIO), required: true, desc: "Priorité" }], examples: ["priorite urgent"], async run(ctx, { niveau }) { return ctx.reply(K.setPriority(ctx.channel, ctx.member, niveau)); } },
    {
      name: "reponse", aliases: ["rr"], desc: "Envoyer une réponse toute prête dans le ticket (sans nom : la liste)", options: [{ name: "nom", type: "string", desc: "Nom de la réponse" }], examples: ["reponse bonjour"],
      async run(ctx, { nom }) {
        if (!nom) { if (!K.isStaff(ctx.member)) ctx.fail("Réservé à l'équipe."); return ctx.reply(ctx.card({ title: "💬 Réponses toutes prêtes", desc: Object.entries(K.replies(ctx.guild)).map(([k, v]) => `**${k}**\n> ${truncate(v, 120).replace(/\n/g, " ")}`).join("\n") || "Aucune.", footer: `${ctx.prefix}reponse-add pour en ajouter` })); }
        await K.sendReply(ctx.channel, ctx.member, nom.toLowerCase()); ctx.source.silent = true; await ctx.source.delete().catch(() => {});
      },
    },
    {
      name: "reponse-add", level: 3, desc: "Ajouter ou changer une réponse toute prête ({user} mentionne le membre)", options: [{ name: "nom", type: "string", required: true, desc: "Nom court" }, { name: "texte", type: "text", required: true, desc: "Texte de la réponse" }], examples: ["reponse-add remboursement Ta demande est transmise, {user}."],
      async run(ctx, { nom, texte }) { const n = nom.toLowerCase(), t = ctx.cfg.tickets; if (!/^[\p{L}\p{N}_-]{1,30}$/u.test(n)) ctx.fail("Nom invalide : lettres, chiffres, `-` et `_`."); t.replies ||= { ...K.REPLIES }; if (!Object.hasOwn(t.replies, n) && Object.keys(t.replies).length >= 25) ctx.fail("25 réponses maximum."); t.replies[n] = truncate(texte, 1500); ctx.save(); return ctx.ok(`Réponse **${n}** enregistrée.`); },
    },
    {
      name: "reponse-del", level: 3, desc: "Retirer une réponse toute prête", options: [{ name: "nom", type: "string", required: true, desc: "Nom" }], examples: ["reponse-del patiente"],
      async run(ctx, { nom }) { const t = ctx.cfg.tickets, n = nom.toLowerCase(); t.replies ||= { ...K.REPLIES }; if (!Object.hasOwn(t.replies, n)) ctx.fail("Cette réponse n'existe pas."); delete t.replies[n]; ctx.save(); return ctx.ok(`Réponse **${n}** retirée.`); },
    },
    {
      name: "candidature-setup", aliases: ["candidature", "candidatures", "recrutement"], level: 3, desc: "Recrutement du staff : questions, rôle donné, salon des candidatures", bot: [P.ManageRoles],
      async run(ctx) {
        const a = ctx.cfg.apply; let target = a.channel || ctx.channel.id;
        const refresh = () => publishApply(ctx.guild).catch(() => {});
        return ctx.panel(() => ({
          embeds: [ctx.card({
            title: "📝 Recrutement du staff", desc: ["Les membres postulent avec un bouton, tu acceptes ou refuses en un clic.", !a.review && "\n⚠️ Choisis le salon où arrivent les candidatures.", a.role && isDangerous(ctx.guild.roles.cache.get(a.role)?.permissions) && "\n⚠️ Ce rôle a des permissions sensibles : il sera donné à chaque candidature acceptée."].filter(Boolean),
            fields: [["État", a.open ? "🟢 Ouvert" : "⚫ Fermé"], ["Rôle donné", a.role ? `<@&${a.role}>` : "Aucun"], ["Candidatures dans", a.review ? `<#${a.review}>` : "À choisir"], ["Panneau dans", `<#${target}>`], ["En attente", String(Object.values(a.items).filter(x => x.status === "open").length)], ["Questions", a.questions.map((q, n) => `**${n + 1}.** ${q}`).join("\n"), false]],
          })],
          components: [
            ui.row(new RoleSelectMenuBuilder().setCustomId("_role").setPlaceholder("Rôle donné si la candidature est acceptée").setMinValues(0).setMaxValues(1).setDefaultRoles(a.role && ctx.guild.roles.cache.has(a.role) ? [a.role] : [])),
            ui.row(new ChannelSelectMenuBuilder().setCustomId("_review").setPlaceholder("Salon privé où arrivent les candidatures").setChannelTypes(T.GuildText)),
            ui.row(new ChannelSelectMenuBuilder().setCustomId("_ch").setPlaceholder("Salon public du panneau").setChannelTypes(T.GuildText)),
            ui.row(ui.button("_text", "Textes et questions", "blue", "✏️"), ui.button("_open", a.open ? "Fermer le recrutement" : "Ouvrir le recrutement", a.open ? "red" : "green"), ui.button("_pub", "Publier", "green", "📨", !a.review), ui.button("_close", "Fermer")),
          ],
        }), async c => {
          const id = c.customId;
          if (id === "_role") { const r = ctx.guild.roles.cache.get(c.values[0]); if (r) { const why = roleBlock(ctx.member, r); if (why) ctx.fail(why); } a.role = r?.id || null; }
          else if (id === "_review") {
            const ch = ctx.guild.channels.cache.get(c.values[0]);
            if (ch.permissionsFor(ctx.guild.id)?.has(P.ViewChannel)) ctx.fail("Ce salon est visible par tout le monde : choisis un salon réservé au staff, les réponses des candidats y seront affichées.");
            a.review = ch.id;
          } else if (id === "_ch") target = c.values[0];
          else if (id === "_open") { a.open = !a.open; ctx.save(); await c.deferUpdate(); await refresh(); return; }
          else if (id === "_text") {
            const r = await askModal(c, "Textes et questions", [{ id: "t", label: "Titre", value: a.title, required: true, max: 200 }, { id: "d", label: "Description", value: a.desc, long: true, max: 1500 }, { id: "q", label: "Questions : une par ligne, 5 maximum", value: a.questions.join("\n"), long: true, required: true, max: 400 }]); if (!r) return;
            const q = r.q.split("\n").map(s => s.trim()).filter(Boolean);
            if (!q.length || q.length > 5) ctx.fail("Il faut 1 à 5 questions, une par ligne."); const long = q.find(s => s.length > 45); if (long) ctx.fail(`Question trop longue (45 caractères maximum) : « ${long} »`);
            Object.assign(a, { title: r.t, desc: r.d, questions: q }); ctx.save(); await refresh();
          } else if (id === "_pub") { await c.deferUpdate(); await publishApply(ctx.guild, ctx.guild.channels.cache.get(target)); await c.followUp({ embeds: [ui.ok(ctx.guild, `Panneau publié dans <#${target}>.`)], flags: 64 }); return; }
          else return "stop";
          ctx.save();
        });
      },
    },
    {
      name: "ticket-stats", level: 1, desc: "Statistiques des tickets et avis reçus",
      async run(ctx) {
        const t = ctx.cfg.tickets, r = t.ratings, avg = r.length ? r.reduce((a, x) => a + x.stars, 0) / r.length : 0, open = Object.entries(t.open).filter(([id]) => ctx.guild.channels.cache.has(id));
        return ctx.reply(ctx.card({ title: "🎫 Statistiques des tickets", fields: [["Total", String(t.count)], ["Ouverts", String(open.length)], ["Sans réponse", String(open.filter(([, x]) => !x.claimed).length)], ["Satisfaction", r.length ? `${bar(avg / 5, 15)}  **${avg.toFixed(1)}/5** (${r.length} avis)` : "Aucun avis", false], open.length && ["En cours", open.sort((a, b) => K.PRIO[a[1].prio || "normale"].rank - K.PRIO[b[1].prio || "normale"].rank).slice(0, 15).map(([id, x]) => `${K.PRIO[x.prio || "normale"].emoji} <#${id}> · <@${x.user}> · ${x.claimed ? `🙋 <@${x.claimed}>` : "⏳ en attente"} · ${ts(x.at)}`).join("\n"), false]] }));
      },
    },
  ],
};
