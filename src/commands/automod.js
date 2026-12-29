const { PermissionFlagsBits: P, ChannelType, AutoModerationActionType: AA, AutoModerationRuleEventType: AE, AutoModerationRuleTriggerType: AT } = require("discord.js");
const ui = require("../core/ui");
const { askModal } = require("../core/handler");
const { RULES } = require("../features/automod");
const { parseRate, fmtDuration, bar } = require("../core/util");

const keys = Object.keys(RULES);
const detail = (k, r) => ({ antispam: `${r.n} messages / ${fmtDuration(r.per || 0)}`, antilink: r.mode === "all" ? "tous les liens" : "invitations Discord", antibadword: `${r.words?.length || 0} mot(s)`, antimention: `${r.n} mentions`, anticaps: `${r.n} % de majuscules`, antiemoji: `${r.n} emojis` }[k]);
const ACTIONS = { mute: "exclusion", kick: "expulsion", ban: "bannissement" };
const punishText = p => `**${p.n}** infractions en ${fmtDuration(p.per)} → ${ACTIONS[p.action]}${p.action === "mute" ? ` ${fmtDuration(p.dur)}` : ""}`;
const native = "Bot | ";

module.exports = {
  category: "automod",
  commands: [
    {
      name: "automod", level: 3, desc: "Panneau d'automodération : spam, liens, mots interdits, majuscules…",
      options: [{ name: "mode", type: "choice", choices: ["on", "off"], desc: "Tout activer ou tout couper" }], examples: ["automod", "automod on"], bot: [P.ManageMessages, P.ModerateMembers],
      async run(ctx, { mode }) {
        const a = ctx.cfg.automod;
        if (mode) { for (const k of keys) a[k].on = mode === "on"; ctx.save(); }
        let sel = "antispam";
        const embed = () => {
          const n = keys.filter(k => a[k].on).length;
          return ctx.card({
            title: "🤖 Automodération", color: n ? ui.C.ok : ui.C.error,
            desc: [`${bar(n / keys.length, 18)}  **${n}/${keys.length}** filtres actifs`, "Le staff (Perm 1 et plus) n'est pas filtré.", ""],
            fields: [...keys.map(k => [`${RULES[k].emoji} ${RULES[k].name}${k === sel ? "  ◀" : ""}`, `${a[k].on ? "🟢 Actif" : "⚫ Inactif"}\n${detail(k, a[k])}`]),
              ["⚖️ Sanctions automatiques", a.punishments.map(punishText).join("\n") || "Aucune", false],
              a.ignored.length && ["🙈 Ignorés", a.ignored.map(id => ctx.guild.channels.cache.has(id) ? `<#${id}>` : `<@&${id}>`).join(" "), false]],
          });
        };
        return ctx.panel(() => ({
          embeds: [embed()], components: [
            ui.row(ui.select("_sel", "Choisis un filtre", keys.map(k => ({ label: RULES[k].name, value: k, desc: RULES[k].desc, emoji: RULES[k].emoji, def: k === sel })))),
            ui.row(ui.button("_toggle", a[sel].on ? "Désactiver" : "Activer", a[sel].on ? "red" : "green"), ui.button("_edit", "Régler", "blue", "🎚️"), ui.button("_all", "Tout activer", "grey", "🛡️"), ui.button("_close", "Fermer", "grey", "✖️")),
          ],
        }), async c => {
          if (c.customId === "_sel") sel = c.values[0];
          else if (c.customId === "_toggle") { if (sel === "antibadword" && !a[sel].on && !a[sel].words.length) ctx.fail("Ajoute d'abord des mots avec le bouton **Régler**."); a[sel].on = !a[sel].on; }
          else if (c.customId === "_all") for (const k of keys) a[k].on = true;
          else if (c.customId === "_close") return "stop";
          else if (c.customId === "_edit") {
            if (sel === "antilink") a.antilink.mode = a.antilink.mode === "all" ? "invite" : "all";
            else {
              const forms = {
                antispam: { label: "Messages / durée", value: `${a.antispam.n}/${a.antispam.per / 1000}s`, placeholder: "5/5s" },
                antibadword: { label: "Mots interdits, séparés par des virgules", value: a.antibadword.words.join(", "), long: true },
                antimention: { label: "Mentions maximum", value: String(a.antimention.n) }, anticaps: { label: "Pourcentage de majuscules", value: String(a.anticaps.n) }, antiemoji: { label: "Emojis maximum", value: String(a.antiemoji.n) },
              };
              const r = await askModal(c, RULES[sel].name, [{ id: "v", ...forms[sel] }]);
              if (!r) return;
              if (sel === "antispam") Object.assign(a.antispam, (p => p && p.n >= 2 && p.per <= 6e5 ? p : null)(parseRate(r.v)) || ctx.fail("Format attendu : `5/5s` (au moins 2 messages, 10 minutes maximum)."));
              else if (sel === "antibadword") a.antibadword.words = [...new Set(r.v.split(/[,\n]/).map(x => x.trim().toLowerCase()).filter(x => x.length > 1))].slice(0, 500);
              else { const n = Number(r.v); if (!Number.isInteger(n) || n < 2 || n > 100) ctx.fail("Donne un nombre entre 2 et 100."); a[sel].n = n; }
            }
          }
          ctx.save();
        });
      },
    },
    {
      name: "badword", aliases: ["antibadword", "motinterdit"], level: 3, desc: "Ajouter, retirer ou lister les mots interdits", options: [{ name: "action", type: "choice", choices: ["add", "del", "list", "clear"], required: true, desc: "Que faire ?" }, { name: "mot", type: "text", desc: "Mot ou expression" }], examples: ["badword add insulte", "badword list"],
      async run(ctx, { action, mot }) {
        const b = ctx.cfg.automod.antibadword, w = mot?.trim().toLowerCase();
        if (action === "list") return ctx.reply(ctx.card({ title: "🤬 Mots interdits", desc: b.words.length ? b.words.map(x => `||${x}||`).join(" · ") : "La liste est vide.", footer: b.on ? "Filtre actif" : "Filtre inactif" }));
        if (action === "clear") { b.words = []; b.on = false; ctx.save(); return ctx.ok("Liste vidée et filtre désactivé."); }
        if (!w) ctx.fail("Il manque un argument : **mot**.");
        if (action === "add") { if (b.words.includes(w)) ctx.fail("Ce mot est déjà dans la liste."); if (w.length < 2) ctx.fail("Mot trop court."); b.words.push(w); b.on = true; }
        else { if (!b.words.includes(w)) ctx.fail("Ce mot n'est pas dans la liste."); b.words = b.words.filter(x => x !== w); }
        ctx.save();
        return ctx.ok(action === "add" ? `||${w}|| est interdit. Le filtre est actif.` : `||${w}|| est de nouveau autorisé.`);
      },
    },
    {
      name: "automod-ignore", aliases: ["spam-allow", "link-allow"], level: 3, desc: "Exclure (ou réinclure) un salon, une catégorie ou un rôle de l'automodération", options: [{ name: "salon", type: "channel", desc: "Salon ou catégorie" }, { name: "role", type: "role", desc: "Rôle" }], examples: ["automod-ignore #jeux", "automod-ignore @VIP"],
      async run(ctx, { salon, role }) {
        const x = salon || role; if (!x) ctx.fail("Il manque un argument : **salon** ou **role**.");
        if (x.id === ctx.guild.id) ctx.fail("Ignorer @everyone couperait toute l'automodération.");
        const a = ctx.cfg.automod, had = a.ignored.includes(x.id);
        a.ignored = had ? a.ignored.filter(i => i !== x.id) : [...a.ignored, x.id]; ctx.save();
        return ctx.ok(had ? `${x} est de nouveau filtré.` : `${x} est ignoré par l'automodération.`);
      },
    },
    {
      name: "punir-auto", aliases: ["punish", "strikes-config"], level: 3, desc: "Régler les sanctions automatiques selon le nombre d'infractions",
      options: [{ name: "action", type: "choice", choices: ["list", "add", "del", "defaut"], required: true, desc: "Que faire ?" }, { name: "seuil", type: "string", desc: "Infractions / durée (3/1h), ou numéro à supprimer" }, { name: "sanction", type: "choice", choices: ["mute", "kick", "ban"], desc: "Sanction" }, { name: "duree", type: "duration", desc: "Durée de l'exclusion (mute)" }],
      examples: ["punir-auto add 3/1h mute 10m", "punir-auto list", "punir-auto del 1"],
      async run(ctx, { action, seuil, sanction, duree }) {
        const a = ctx.cfg.automod;
        if (action === "defaut") a.punishments = require("../core/store").guildDefaults().automod.punishments;
        else if (action === "del") { const n = Number(seuil); if (!a.punishments[n - 1]) ctx.fail("Donne le numéro de la sanction à supprimer (voir `punir-auto list`)."); a.punishments.splice(n - 1, 1); }
        else if (action === "add") {
          const r = parseRate(seuil) || ctx.fail("Seuil invalide. Exemple : `3/1h` = 3 infractions en 1 heure.");
          if (!sanction) ctx.fail("Il manque un argument : **sanction** (mute, kick ou ban).");
          if (r.per > 864e5) ctx.fail("La période ne peut pas dépasser 24 heures.");
          if (sanction === "mute" && (!duree || duree > 24192e5)) ctx.fail("Donne une durée d'exclusion entre 1 s et 28 jours. Exemple : `10m`.");
          if (a.punishments.length >= 8) ctx.fail("8 sanctions maximum.");
          a.punishments.push({ ...r, action: sanction, dur: duree }); a.punishments.sort((x, y) => x.n - y.n);
        }
        ctx.save();
        return ctx.reply(ctx.card({ title: "⚖️ Sanctions automatiques", desc: a.punishments.map((p, i) => `\`${i + 1}\` ${punishText(p)}`).join("\n") || "Aucune sanction automatique." }));
      },
    },
    {
      name: "antihack", aliases: ["compromised"], level: 4, desc: "Repérer les comptes piratés : arnaques, salon piège, messages dupliqués", bot: [P.ManageMessages, P.ModerateMembers],
      async run(ctx) {
        const h = ctx.cfg.antihack, dot = x => (x ? "🟢" : "⚫");
        return ctx.panel(() => ({
          embeds: [ctx.card({
            title: "🧬 Antihack", color: h.phishing || h.duplicate || h.honeypot ? ui.C.ok : ui.C.error, desc: "Un compte piraté est souvent celui d'un membre de confiance : ici, **seuls les owners sont exemptés**.",
            fields: [[`${dot(h.phishing)} Anti-arnaque`, "Faux Nitro, faux sites Discord ou Steam"], [`${dot(h.duplicate)} Messages dupliqués`, `Même message dans ${h.n} salons en ${fmtDuration(h.per)}`], [`${dot(h.honeypot)} Salon piège`, h.honeypot ? `<#${h.honeypot}>` : "Un salon où personne ne doit écrire"], ["⚖️ Sanction", h.action === "mute" ? `Exclusion ${fmtDuration(h.dur)}` : ACTIONS[h.action], false]],
          })],
          components: [
            ui.row(ui.button("_ph", "Anti-arnaque", h.phishing ? "green" : "grey", "🎣"), ui.button("_dup", "Dupliqués", h.duplicate ? "green" : "grey", "📑"), ui.button("_trap", h.honeypot ? "Retirer le piège" : "Créer le salon piège", h.honeypot ? "green" : "grey", "🪤"), ui.button("_close", "Fermer", "grey", "✖️")),
            ui.row(ui.select("_act", "Sanction", [["mute:36e5", "Exclusion 1 heure"], ["mute:864e5", "Exclusion 24 heures"], ["mute:6048e5", "Exclusion 7 jours"], ["kick:0", "Expulsion"], ["ban:0", "Bannissement"]].map(([value, label]) => ({ value, label, def: value.startsWith(h.action) && (h.action !== "mute" || Number(value.split(":")[1]) === h.dur) })))),
          ],
        }), async c => {
          if (c.customId === "_ph") h.phishing = !h.phishing;
          else if (c.customId === "_dup") h.duplicate = !h.duplicate;
          else if (c.customId === "_act") { const [a, d] = c.values[0].split(":"); h.action = a; if (a === "mute") h.dur = Number(d); }
          else if (c.customId === "_close") return "stop";
          else if (h.honeypot) h.honeypot = null; // le salon reste, il n'est juste plus piégé
          else {
            await c.deferUpdate();
            const ch = await ctx.guild.channels.create({ name: "🚫・ne-pas-écrire", type: ChannelType.GuildText, topic: "Salon piège : tout message ici est sanctionné automatiquement.", permissionOverwrites: [{ id: ctx.guild.id, type: 0, allow: [P.ViewChannel, P.SendMessages] }] });
            await ch.send({ embeds: [ctx.card({ color: ui.C.error, title: "🚫 N'écris pas ici", desc: "Ce salon sert à repérer les comptes piratés.\n**Tout message envoyé ici est sanctionné automatiquement.**", time: false })] });
            h.honeypot = ch.id;
          }
          ctx.save();
        });
      },
    },
    {
      name: "automod-natif", level: 3, desc: "Règles AutoMod de Discord : elles filtrent même quand le bot est éteint", options: [{ name: "etat", type: "choice", choices: ["on", "off"], required: true, desc: "Activer ou couper" }], bot: [P.ManageGuild], examples: ["automod-natif on"],
      async run(ctx, { etat }) {
        const m = ctx.guild.autoModerationRules, rules = await m.fetch();
        const actions = t => [{ type: AA.BlockMessage, metadata: { customMessage: t } }, ...(ctx.cfg.logs.mod ? [{ type: AA.SendAlertMessage, metadata: { channel: ctx.cfg.logs.mod } }] : [])];
        const exemptRoles = Object.keys(ctx.cfg.perms).filter(id => ctx.guild.roles.cache.has(id)).slice(0, 20);
        const defs = [
          { name: native + "Spam", triggerType: AT.Spam, actions: actions("Message bloqué : spam.") },
          { name: native + "Invitations", triggerType: AT.Keyword, triggerMetadata: { keywordFilter: ["*discord.gg/*", "*discord.com/invite/*"] }, actions: actions("Les invitations ne sont pas autorisées.") },
          { name: native + "Mentions", triggerType: AT.MentionSpam, triggerMetadata: { mentionTotalLimit: 6, mentionRaidProtectionEnabled: true }, actions: actions("Trop de mentions.") },
        ];
        const done = [], kept = [];
        for (const d of defs) {
          const old = rules.find(r => r.name === d.name && r.creatorId === ctx.client.user.id);
          if (old) { await old.edit({ enabled: etat === "on", actions: d.actions, exemptRoles }); done.push(d.name.slice(native.length)); }
          else if (etat === "on") {
            // Discord n'accepte qu'une seule règle « spam » et une seule règle « mentions » par serveur.
            if (d.triggerType !== AT.Keyword && rules.some(r => r.triggerType === d.triggerType)) { kept.push(d.name.slice(native.length)); continue; }
            await m.create({ ...d, eventType: AE.MessageSend, enabled: true, exemptRoles }); done.push(d.name.slice(native.length));
          }
        }
        return ctx.ok(`Règles Discord ${etat === "on" ? "activées" : "coupées"} : ${done.join(", ") || "aucune"}.${kept.length ? `\nDéjà gérées par une règle existante, laissées telles quelles : ${kept.join(", ")}.` : ""}`);
      },
    },
    {
      name: "strikes", level: 1, desc: "Voir ou remettre à zéro les infractions automatiques d'un membre (24 h)", options: [{ name: "membre", type: "member", required: true, desc: "Membre" }, { name: "action", type: "choice", choices: ["reset"], desc: "Remettre à zéro" }], examples: ["strikes @membre", "strikes @membre reset"],
      async run(ctx, { membre, action }) {
        if (action) { delete ctx.cfg.strikes[membre.id]; ctx.save(); return ctx.ok(`Infractions de ${membre} remises à zéro.`); }
        const n = (ctx.cfg.strikes[membre.id] || []).filter(t => Date.now() - t < 864e5).length;
        return ctx.reply(ctx.card({ desc: `${membre} a **${n}** infraction(s) automatique(s) sur les dernières 24 h.` }));
      },
    },
  ],
};

