const { PermissionFlagsBits: P, ChannelType: T, RoleSelectMenuBuilder, ChannelSelectMenuBuilder, EmbedBuilder } = require("discord.js");
const store = require("../core/store");
const ui = require("../core/ui");
const { askModal } = require("../core/handler");
const S = require("../features/structure");
const { publish } = require("../features/tickets");
const { publishVerify, welcomeMessage, leaveMessage, render } = require("../features/welcome");
const { rolemenuMsg, COUNTERS } = require("../features/community");
const { decorate } = require("../features/banners");
const { roleBlock, isDangerous } = require("../core/perms");
const { fmtDuration, parseDuration, ts, plural, truncate, isUrl, num, EMOJI } = require("../core/util");

const TEXT = [T.GuildText, T.GuildAnnouncement];
const ch = (desc = "Salon (ici par défaut)", kinds = TEXT) => ({ name: "salon", type: "channel", kinds, desc });
const toggleIn = (list, id) => { const at = list.indexOf(id); at < 0 ? list.push(id) : list.splice(at, 1); return at < 0; };
const parseColor = s => (/^#?[0-9a-f]{6}$/i.test(s) ? parseInt(s.replace("#", ""), 16) : null);

const EMPTY = "Clique sur **Texte** pour commencer, ou choisis un modèle.";
const isImage = f => Boolean(f?.contentType?.startsWith("image/"));
// Points de départ de +embed : tout reste modifiable avant de publier.
const MODELS = {
  reglement: { emoji: "📜", name: "Règlement", hint: "Les règles du serveur", title: "📜 Règlement du serveur", color: 0x5865f2, desc: "Merci de lire ces règles avant de participer.\nElles s'appliquent partout, y compris en vocal.", fields: [["🤝 1. Respect", "Pas d'insultes, de harcèlement ni de discrimination.", false], ["💬 2. Messages", "Pas de spam, et chaque sujet dans son salon.", false], ["📢 3. Publicité", "Aucune pub sans l'accord de l'équipe, même en privé.", false], ["🔞 4. Contenu", "Rien de choquant ni d'illégal.", false], ["🛡️ 5. Équipe", "Un souci ? Ouvre un ticket plutôt que de répondre.", false]] },
  evenement: { emoji: "🎉", name: "Événement", hint: "Soirée, tournoi, sortie", title: "🎉 Nom de l'événement", color: 0xeb459e, desc: "Explique en deux lignes ce qui est prévu.", fields: [["📅 Date", "Samedi 20 h", true], ["📍 Lieu", "Salon vocal", true], ["🎁 À gagner", "À compléter", true], ["✅ Participer", "Réagis à ce message pour t'inscrire.", false]] },
  nouveaute: { emoji: "✨", name: "Nouveautés", hint: "Ce qui change sur le serveur", title: "✨ Quoi de neuf ?", color: 0x57f287, desc: "Voici ce qui change sur le serveur.", fields: [["🆕 Ajouts", "> À compléter", false], ["🔧 Améliorations", "> À compléter", false]] },
  partenariat: { emoji: "🤝", name: "Partenariat", hint: "Présenter un partenaire", title: "🤝 Nouveau partenaire", color: 0xf0883e, desc: "Présente ton partenaire en quelques lignes.", fields: [["🎯 Thème", "À compléter", true], ["🔗 Lien", "À compléter", true]] },
  recrutement: { emoji: "📝", name: "Recrutement", hint: "Chercher de nouveaux membres du staff", title: "📝 On recrute !", color: 0xfee75c, desc: "L'équipe s'agrandit. Et si c'était toi ?", fields: [["🔎 Poste", "À compléter", true], ["📋 Conditions", "À compléter", true], ["📨 Postuler", "Ouvre un ticket et présente-toi.", false]] },
};

const MSG_LINK = /^<?https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)>?$/;

// Retrouve un embed du bot à partir de son lien, si l'auteur de la commande a le droit d'y toucher.
async function editable(ctx, lien) {
  const [, g, c, m] = lien.match(MSG_LINK) || ctx.fail("Donne le lien d'un message (clic droit → Copier le lien du message).");
  const channel = g === ctx.guild.id ? ctx.guild.channels.cache.get(c) : null;
  if (!channel?.isTextBased() || !channel.permissionsFor(ctx.member).has([P.ViewChannel, P.SendMessages])) ctx.fail("Ce message n'est pas sur ce serveur, ou tu n'as pas accès à son salon.");
  const msg = await channel.messages.fetch(m).catch(() => null) || ctx.fail("Message introuvable.");
  if (msg.author.id !== ctx.client.user.id || !msg.embeds.length) ctx.fail("Je ne peux modifier que mes propres embeds.");
  if (msg.components.some(r => r.components.some(x => x.customId))) ctx.fail("C'est un panneau du bot : change-le avec sa propre commande (`ticket-setup`, `rolemenu`…).");
  return msg;
}

module.exports = {
  category: "organisation",
  commands: [
    {
      name: "setup", aliases: ["installer", "modele"], level: 4, desc: "Construire un serveur complet à partir d'un modèle (rien n'est supprimé)", bot: [P.ManageChannels, P.ManageRoles], cooldown: 20,
      async run(ctx) {
        let key = "communaute", go = false;
        const msg = await ctx.panel(() => ({
          embeds: [ctx.card({ title: `${S.TEMPLATES[key].emoji} Modèle « ${S.TEMPLATES[key].name} »`, desc: [S.TEMPLATES[key].desc, "", "✅ Crée les rôles, salons et permissions **manquants**", "✅ Branche l'accueil, les tickets, les suggestions, les logs et les vocaux temporaires", "✅ **Ne supprime et ne modifie aucun salon existant**"], fields: [...S.preview(key), ["🎭 Rôles", ["👑 Fondateur", "🛡️ Administrateur", "🔨 Modérateur", "🌱 Assistant", ...S.TEMPLATES[key].roles.map(r => r[0])].join("\n")]] })],
          components: go ? [] : [ui.row(ui.select("_t", "Choisis un modèle", Object.entries(S.TEMPLATES).map(([k, t]) => ({ label: t.name, value: k, desc: t.desc, emoji: t.emoji, def: k === key })))), ui.row(ui.button("_go", "Construire", "green", "🏗️"), ui.button("_close", "Annuler", "grey"))],
        }), async (c, { stop }) => {
          if (c.customId === "_t") { key = c.values[0]; return; }
          if (c.customId === "_close") return "stop";
          if (go) return;
          go = true;
          await c.update({ embeds: [ctx.card({ title: "🏗️ Construction en cours…", desc: "Sauvegarde de l'existant, puis création des rôles et des salons. Compte environ une minute." })], components: [] });
          const saved = S.snapshot(ctx.guild, ctx.user.id);
          const { made, used, member } = await S.build(ctx.guild, key);
          const logs = await S.createLogs(ctx.guild);
          const posted = [];
          if (used.verify && !(await used.verify.messages.fetch({ limit: 1 })).size) { await publishVerify(ctx.guild, used.verify); posted.push("vérification"); }
          if (used.tickets && !ctx.cfg.tickets.message) { await publish(ctx.guild, used.tickets); posted.push("tickets"); }
          stop();
          await ctx.channel.send({ embeds: [ctx.card({
            color: ui.C.ok, title: "✅ Ton serveur est prêt", desc: ui.quote([`**${made.roles}** rôles créés`, `**${made.channels + logs}** salons créés`, posted.length && `Panneaux publiés : ${posted.join(", ")}`, `Sauvegarde d'avant : \`${saved.id}\``]),
            fields: [["À faire maintenant", [`1. Donne-toi le rôle Fondateur et distribue les rôles staff`, `2. Écris ton règlement avec \`${ctx.prefix}embed\``, `3. Active la protection : \`${ctx.prefix}antiraid on\``, `4. Tes membres déjà présents n'ont pas encore ${member} : \`${ctx.prefix}massrole add "${member.name}"\``].join("\n"), false]],
          })] });
        });
        return msg;
      },
    },
    {
      name: "logs-auto", aliases: ["autoconfiglog", "setlogs"], level: 3, desc: "Créer automatiquement tous les salons de logs", bot: [P.ManageChannels, P.ManageRoles], cooldown: 10,
      async run(ctx) { const n = await S.createLogs(ctx.guild); return n ? ctx.ok(`**${n}** salons de logs créés et branchés.`) : ctx.ok("Tous les logs ont déjà un salon."); },
    },
    {
      name: "backup", aliases: ["sauvegarde"], level: 4, locked: true, desc: "Sauvegarder les rôles et salons, puis recréer ce qui manque", bot: [P.ManageChannels, P.ManageRoles], cooldown: 5,
      options: [{ name: "action", type: "choice", choices: ["creer", "liste", "voir", "restaurer", "supprimer", "auto"], required: true, desc: "Que faire ?" }, { name: "valeur", type: "string", desc: "ID de la sauvegarde, ou fréquence pour auto (1j, off)" }], examples: ["backup creer", "backup liste", "backup restaurer abc123", "backup auto 1j"],
      async run(ctx, { action, valeur }) {
        const g = ctx.guild;
        if (action === "creer") { const b = S.snapshot(g, ctx.user.id); return ctx.reply(ctx.card({ color: ui.C.ok, title: "💾 Sauvegarde créée", desc: ui.quote([`**ID** · \`${b.id}\``, `**Rôles** · ${b.roles.length}`, `**Salons** · ${b.channels.length}`]) + `\n\nLes messages ne sont pas inclus.\nRestaurer : \`${ctx.prefix}backup restaurer ${b.id}\`` })); }
        if (action === "auto") {
          if (!valeur) return ctx.reply(ctx.card({ desc: ctx.cfg.autobackup ? `Sauvegarde automatique toutes les **${fmtDuration(ctx.cfg.autobackup)}**.` : "Sauvegarde automatique désactivée." }));
          const ms = /^off$/i.test(valeur) ? 0 : parseDuration(valeur); if (ms === null || ms && ms < 36e5) ctx.fail("Fréquence invalide : au moins `1h`, par exemple `1j`, ou `off`.");
          ctx.cfg.autobackup = ms; ctx.save(); return ctx.ok(ms ? `Une sauvegarde sera faite toutes les **${fmtDuration(ms)}** (5 gardées).` : "Sauvegarde automatique coupée.");
        }
        const list = store.backups.list(g.id);
        if (action === "liste") return ctx.reply(ctx.card({ title: "💾 Sauvegardes", desc: list.map(b => `\`${b.id}\` · ${ts(b.at, "f")} · ${b.roles.length} rôles, ${b.channels.length} salons${b.auto ? " · auto" : ""}`).join("\n") || "Aucune sauvegarde." }));
        const b = (valeur && store.backups.get(g.id, valeur)) || ctx.fail(valeur ? "Sauvegarde introuvable. Voir `backup liste`." : "Il manque un argument : l'**ID** de la sauvegarde.");
        const lost = { r: b.roles.filter(r => !g.roles.cache.has(r.id) && !g.roles.cache.some(x => x.name === r.name)), c: b.channels.filter(c => !g.channels.cache.has(c.id) && !g.channels.cache.some(x => x.name === c.name && x.type === c.type)) };
        if (action === "voir") return ctx.reply(ctx.card({ title: `💾 ${b.name}`, desc: `Créée ${ts(b.at)} par <@${b.by}>`, fields: [["Rôles manquants", lost.r.map(r => r.name).join("\n") || "Aucun"], ["Salons manquants", lost.c.map(c => c.name).join("\n") || "Aucun"]] }));
        if (action === "supprimer") { if (!await ctx.confirm(`Supprimer la sauvegarde \`${b.id}\` du ${ts(b.at, "f")} ?`)) return; store.backups.del(g.id, b.id); return ctx.ok("Sauvegarde supprimée."); }
        if (!await ctx.confirm(`Recréer ce qui manque depuis la sauvegarde du ${ts(b.at, "f")} ?\n\nEnviron **${lost.r.length}** rôles et **${lost.c.length}** salons. Rien ne sera supprimé.`, { label: "Restaurer", danger: false })) return;
        const m = await S.restore(g, b, `Restauration ${b.id}`);
        return ctx.ok(`Restauration terminée : **${m.roles}** rôles, **${m.channels}** salons recréés, **${m.given}** rôles rendus.${m.failed ? `\n⚠️ ${m.failed} élément(s) refusé(s) par Discord.` : ""}`);
      },
    },
    {
      name: "salon", aliases: ["channel-manage"], level: 3, desc: "Créer, renommer, cloner, déplacer ou supprimer un salon", bot: [P.ManageChannels],
      options: [{ name: "action", type: "choice", choices: ["creer", "vocal", "categorie", "renommer", "cloner", "deplacer", "synchroniser", "supprimer"], required: true, desc: "Que faire ?" }, { name: "cible", type: "channel", desc: "Salon concerné (ou catégorie pour créer)" }, { name: "nom", type: "text", desc: "Nom du salon, ou catégorie d'arrivée" }], examples: ["salon creer 💬・général", "salon renommer #ancien nouveau-nom", "salon deplacer #général Discussion"],
      async run(ctx, { action, cible, nom }) {
        const g = ctx.guild, reason = `Par ${ctx.user.username}`;
        const needName = () => { if (!nom) ctx.fail("Il manque un argument : **nom**."); if (nom.length > 100) ctx.fail("100 caractères maximum."); };
        if (["creer", "vocal", "categorie"].includes(action)) {
          if (!nom && cible) nom = cible.name;
          needName();
          const parent = cible?.type === T.GuildCategory && action !== "categorie" ? cible.id : undefined;
          return ctx.ok(`Créé : ${await g.channels.create({ name: nom, type: { creer: T.GuildText, vocal: T.GuildVoice, categorie: T.GuildCategory }[action], parent, reason })}`);
        }
        const c = cible || ctx.channel;
        if (action === "renommer") { needName(); const old = c.name; await c.setName(nom, reason); return ctx.ok(`\`${old}\` s'appelle maintenant **${nom}** (${c}).`); }
        if (action === "cloner") return ctx.ok(`Copie créée : ${await c.clone({ name: nom || c.name, reason })}`);
        if (action === "synchroniser") { if (!c.parent) ctx.fail("Ce salon n'est dans aucune catégorie."); await c.lockPermissions(); return ctx.ok(`${c} reprend les permissions de **${c.parent.name}**.`); }
        if (action === "deplacer") { needName(); const { find } = require("../core/handler"); const cat = await find.channel(g, nom) || g.channels.cache.find(x => x.type === T.GuildCategory && require("../core/util").slug(x.name) === require("../core/util").slug(nom)); if (cat?.type !== T.GuildCategory) ctx.fail("Catégorie introuvable."); await c.setParent(cat.id, { lockPermissions: false, reason }); return ctx.ok(`${c} est maintenant dans **${cat.name}**.`); }
        if (!cible) ctx.fail("Précise le salon à supprimer.");
        if (!await ctx.confirm(`Supprimer ${c.type === T.GuildCategory ? `la catégorie **${c.name}** (ses salons restent)` : `${c} et **tous ses messages**`} ? C'est irréversible.`, { label: "Supprimer" })) return;
        const name = c.name; await c.delete(reason);
        if (c.id !== ctx.channel.id) return ctx.ok(`\`${name}\` supprimé.`);
      },
    },
    {
      name: "role-creer", aliases: ["createrole"], level: 3, desc: "Créer un rôle avec une couleur", bot: [P.ManageRoles], options: [{ name: "couleur", type: "string", required: true, desc: "Couleur hexadécimale (#5865F2)" }, { name: "nom", type: "text", required: true, desc: "Nom du rôle" }], examples: ["role-creer #e91e63 💎 VIP"],
      async run(ctx, { nom, couleur }) { const c = parseColor(couleur) ?? ctx.fail("Couleur invalide. Exemple : `#5865F2`."); return ctx.ok(`Rôle créé : ${await ctx.guild.roles.create({ name: truncate(nom, 100), colors: { primaryColor: c }, permissions: [], reason: `Par ${ctx.user.username}` })}`); },
    },
    {
      name: "massrole", aliases: ["massiverole"], level: 4, desc: "Donner ou retirer un rôle à tous les membres", bot: [P.ManageRoles], cooldown: 30,
      options: [{ name: "action", type: "choice", choices: ["add", "del"], required: true, desc: "Donner ou retirer" }, { name: "role", type: "role", required: true, desc: "Rôle" }], examples: ["massrole add Membre"],
      async run(ctx, { action, role }) {
        const r = roleBlock(ctx.member, role); if (r) ctx.fail(r);
        if (isDangerous(role.permissions) && action === "add") ctx.fail("Ce rôle a des permissions dangereuses : je refuse de le donner à tout le monde.");
        const list = [...ctx.guild.members.cache.filter(m => !m.user.bot && m.roles.cache.has(role.id) !== (action === "add")).values()];
        if (!list.length) ctx.fail("Personne n'est concerné.");
        if (!await ctx.confirm(`${action === "add" ? "Donner" : "Retirer"} ${role} à **${plural(list.length, "membre")}** ?`, { danger: action === "del" })) return;
        let n = 0; for (const m of list) if (await m.roles[action === "add" ? "add" : "remove"](role, "massrole").then(() => true, () => false)) n++;
        return ctx.channel.send({ embeds: [ui.ok(ctx.guild, `${role} ${action === "add" ? "donné à" : "retiré à"} **${n}/${list.length}** membres.`)] });
      },
    },
    {
      name: "rolemenu", aliases: ["rolereact"], level: 3, desc: "Créer un panneau où les membres choisissent leurs rôles", bot: [P.ManageRoles],
      options: [ch("Salon où publier (ici par défaut)"), { name: "titre", type: "text", desc: "Titre du panneau" }], examples: ["rolemenu #rôles Tes notifications"],
      async run(ctx, { salon, titre }) {
        const m = { title: truncate(titre || "Choisis tes rôles", 200), desc: "", roles: [], style: "boutons", unique: false }, target = salon || ctx.channel;
        return ctx.panel(() => ({
          embeds: [ctx.card({ title: "🎭 Créateur de menu de rôles", desc: `Sélectionne les rôles, puis publie dans ${target}.`, fields: [["Titre", m.title], ["Affichage", m.style], ["Choix", m.unique ? "Un seul rôle" : "Plusieurs rôles"], ["Rôles", m.roles.map(r => `<@&${r}>`).join(" ") || "Aucun", false]] })],
          components: [ui.row(new RoleSelectMenuBuilder().setCustomId("_roles").setPlaceholder("Rôles proposés (20 maximum)").setMinValues(1).setMaxValues(20).setDefaultRoles(m.roles)), ui.row(ui.button("_text", "Textes", "blue", "✏️"), ui.button("_style", m.style === "menu" ? "Passer en boutons" : "Passer en menu"), ui.button("_uni", m.unique ? "Autoriser plusieurs" : "Un seul choix"), ui.button("_pub", "Publier", "green", "📨", !m.roles.length), ui.button("_close", "Annuler", "grey"))],
        }), async c => {
          if (c.customId === "_roles") {
            for (const id of c.values) { const r = ctx.guild.roles.cache.get(id), why = roleBlock(ctx.member, r); if (why) ctx.fail(why); if (isDangerous(r.permissions)) ctx.fail(`${r} a des permissions dangereuses : il ne peut pas être en libre-service.`); }
            m.roles = [...c.values];
          } else if (c.customId === "_style") m.style = m.style === "menu" ? "boutons" : "menu";
          else if (c.customId === "_uni") m.unique = !m.unique;
          else if (c.customId === "_text") { const r = await askModal(c, "Textes du panneau", [{ id: "t", label: "Titre", value: m.title, required: true, max: 200 }, { id: "d", label: "Description", value: m.desc, long: true, max: 1500 }]); if (r) { m.title = r.t; m.desc = r.d; } }
          else if (c.customId === "_pub") { const msg = await target.send(await decorate(ctx.guild, "roles", rolemenuMsg(ctx.guild, m))); m.channel = target.id; ctx.cfg.rolemenus[msg.id] = m; ctx.save(); return "stop"; }
          else return "stop";
        });
      },
    },
    {
      name: "embed", level: 2, desc: "Créer un bel embed pas à pas, ou modifier un embed déjà publié",
      options: [ch("Salon où publier (ici par défaut)"), { name: "lien", type: "string", desc: "Lien d'un embed du bot à modifier" }], examples: ["embed #annonces", "embed https://discord.com/channels/1/2/3"],
      async run(ctx, { salon, lien }) {
        const e = { title: "", desc: EMPTY, color: null, image: "", thumb: "", footer: "", fields: [], buttons: [] }, msg = lien ? await editable(ctx, lien) : null, orig = msg?.embeds[0];
        let target = msg?.channel || salon || ctx.channel;
        if (orig) Object.assign(e, { title: orig.title || "", desc: orig.description || "", color: orig.color, image: orig.image?.url || "", thumb: orig.thumbnail?.url || "", footer: orig.footer?.text || "", fields: orig.fields.map(f => [f.name, f.value, f.inline]), buttons: msg.components.flatMap(r => r.components).map(b => ({ label: b.label || "Lien", url: b.url, emoji: b.emoji ? b.emoji.id ? `<${b.emoji.animated ? "a" : ""}:${b.emoji.name}:${b.emoji.id}>` : b.emoji.name : "" })) });
        const build = () => {
          const b = orig ? EmbedBuilder.from(orig) : new EmbedBuilder();
          b.setTitle(e.title || null).setDescription(e.desc || null).setColor(e.color ?? ctx.cfg.color).setImage(e.image || null).setThumbnail(e.thumb || null).setFields(e.fields.map(([name, value, inline]) => ({ name, value, inline })));
          return !orig || e.footer !== (orig.footer?.text || "") ? b.setFooter(e.footer ? { text: e.footer } : null) : b;
        };
        const links = () => (e.buttons.length ? [ui.row(e.buttons.map(b => ui.link(b.url, b.label, b.emoji)))] : []);
        const models = () => [...Object.entries(MODELS).map(([k, m]) => ({ label: m.name, value: k, desc: m.hint, emoji: m.emoji })), ...Object.keys(ctx.cfg.embeds).map(n => ({ label: n, value: "s:" + n, desc: "Ton modèle", emoji: "⭐" }))];
        return ctx.panel(() => ({
          content: msg ? `✏️ **Aperçu** · modification de ${msg.url}` : `📝 **Aperçu** · publication dans ${target}`, embeds: [build()],
          components: [
            ...links(),
            ui.row(ui.button("_txt", "Texte", "blue", "✏️"), ui.button("_look", "Apparence", "blue", "🎨"), ui.button("_field", "Ajouter un champ", "grey", "➕"), ui.button("_unfield", "Retirer un champ", "grey", "➖", !e.fields.length)),
            ui.row(ui.select("_model", "Partir d'un modèle", models())),
            ...(msg ? [] : [ui.row(new ChannelSelectMenuBuilder().setCustomId("_to").setPlaceholder("Changer de salon").setChannelTypes(...TEXT))]),
            ui.row(ui.button("_send", msg ? "Enregistrer" : "Publier", "green", "📨"), ui.button("_btn", "Bouton", "grey", "🔗", e.buttons.length >= 5), ui.button("_unbtn", "Retirer", "grey", "✂️", !e.buttons.length), ui.button("_save", "Garder ce modèle", "grey", "⭐"), ui.button("_close", "Annuler", "red")),
          ],
        }), async c => {
          const id = c.customId;
          if (id === "_txt") { const r = await askModal(c, "Texte", [{ id: "t", label: "Titre", value: e.title }, { id: "d", label: "Description", value: e.desc === EMPTY ? "" : e.desc, long: true }, { id: "f", label: "Pied de page", value: e.footer, max: 500 }]); if (r) { if (!r.t && !r.d) ctx.fail("Il faut au moins un titre ou une description."); Object.assign(e, { title: r.t, desc: r.d, footer: r.f }); } }
          else if (id === "_look") {
            const r = await askModal(c, "Apparence", [{ id: "c", label: "Couleur (#5865F2)", value: e.color === null ? "" : "#" + e.color.toString(16).padStart(6, "0") }, { id: "i", label: "Grande image (lien)", value: e.image, max: 1000 }, { id: "m", label: "Miniature (lien)", value: e.thumb, max: 1000 }]); if (!r) return;
            const color = r.c ? parseColor(r.c) ?? ctx.fail("Couleur invalide. Exemple : `#5865F2`.") : null;
            for (const u of [r.i, r.m]) if (u && !isUrl(u)) ctx.fail("Le lien d'une image doit commencer par `https://`.");
            Object.assign(e, { color, image: r.i, thumb: r.m });
          } else if (id === "_field") { if (e.fields.length >= 25) ctx.fail("25 champs maximum."); const r = await askModal(c, "Nouveau champ", [{ id: "n", label: "Titre", required: true }, { id: "v", label: "Contenu", long: true, required: true, max: 1024 }, { id: "l", label: "Sur la même ligne ? (oui / non)", value: "oui", max: 3 }]); if (r) e.fields.push([r.n, r.v, !/^n/i.test(r.l)]); }
          else if (id === "_unfield") e.fields.pop();
          else if (id === "_btn") {
            const r = await askModal(c, "Bouton avec un lien", [{ id: "n", label: "Texte du bouton", required: true, max: 80 }, { id: "u", label: "Lien (https://…)", required: true, max: 500 }, { id: "e", label: "Emoji (facultatif)", max: 60 }]); if (!r) return;
            if (!isUrl(r.u)) ctx.fail("Le lien doit commencer par `https://`."); if (r.e && !EMOJI.test(r.e)) ctx.fail("Cet emoji n'est pas valide.");
            if (e.buttons.length < 5) e.buttons.push({ label: r.n, url: r.u, emoji: r.e });
          } else if (id === "_unbtn") e.buttons.pop();
          else if (id === "_save") {
            if (e.desc === EMPTY) ctx.fail("Écris d'abord ton texte.");
            const r = await askModal(c, "Garder ce modèle", [{ id: "n", label: "Nom du modèle", required: true, max: 50 }]); if (!r) return;
            if (!Object.hasOwn(ctx.cfg.embeds, r.n) && Object.keys(ctx.cfg.embeds).length >= 15) ctx.fail(`15 modèles maximum. Retires-en un avec \`${ctx.prefix}embed-modeles del\`.`);
            ctx.cfg.embeds[r.n] = structuredClone(e); ctx.save();
            await c.followUp({ embeds: [ui.ok(ctx.guild, `Modèle **${r.n}** enregistré. Tu le retrouveras dans le menu de \`${ctx.prefix}embed\`.`)], flags: 64 }).catch(() => {});
          } else if (id === "_model") { const k = c.values[0], m = k.startsWith("s:") ? ctx.cfg.embeds[k.slice(2)] : MODELS[k]; if (!m) ctx.fail("Ce modèle n'existe plus."); const { title, desc, color, fields, image = "", thumb = "", footer = "", buttons = [] } = structuredClone(m); Object.assign(e, { title, desc, color, fields, image, thumb, footer, buttons }); }
          else if (id === "_to") target = ctx.guild.channels.cache.get(c.values[0]);
          else if (id === "_send") {
            if (e.desc === EMPTY) ctx.fail("Écris d'abord ton texte, ou choisis un modèle.");
            if (!target.permissionsFor(ctx.member).has(P.SendMessages)) ctx.fail("Tu n'as pas le droit d'écrire dans ce salon.");
            const embed = build();
            // Une image jointe au message d'origine a un lien temporaire : on repointe vers la pièce jointe.
            const file = msg?.attachments.find(a => e.image.includes(`/${a.id}/`)); if (file) embed.setImage(`attachment://${file.name}`);
            await (msg ? msg.edit({ embeds: [embed, ...msg.embeds.slice(1)], components: links() }) : target.send({ embeds: [embed], components: links() }));
            return "stop";
          } else return "stop";
        });
      },
    },
    {
      name: "embed-modeles", aliases: ["modeles"], level: 2, desc: "Voir ou retirer les modèles gardés avec +embed", options: [{ name: "action", type: "choice", choices: ["list", "del"], desc: "Que faire ? (list par défaut)" }, { name: "nom", type: "text", desc: "Nom du modèle" }], examples: ["embed-modeles", "embed-modeles del Mon modèle"],
      async run(ctx, { action = "list", nom }) {
        const m = ctx.cfg.embeds;
        if (action === "list") return ctx.reply(ctx.card({ title: "⭐ Tes modèles d'embeds", desc: Object.keys(m).map(n => `• **${n}**`).join("\n") || `Aucun. Clique sur **Garder ce modèle** dans \`${ctx.prefix}embed\`.` }));
        if (!nom || !Object.hasOwn(m, nom)) ctx.fail(`Ce modèle n'existe pas. Voir \`${ctx.prefix}embed-modeles\`.`);
        delete m[nom]; ctx.save(); return ctx.ok(`Modèle **${nom}** retiré.`);
      },
    },
    {
      name: "annonce", aliases: ["announce"], level: 2, desc: "Publier une annonce soignée : titre | message", options: [{ name: "salon", type: "channel", kinds: TEXT, required: true, desc: "Salon de l'annonce" }, { name: "texte", type: "text", required: true, desc: "Titre | Message" }, { name: "image", type: "attachment", desc: "Image" }], examples: ["annonce #annonces Tournoi samedi | Inscriptions ouvertes !"],
      async run(ctx, { salon, texte, image }) {
        const at = texte.indexOf("|"), title = at > 0 ? texte.slice(0, at).trim() : "Annonce", desc = (at > 0 ? texte.slice(at + 1) : texte).trim();
        if (!desc) ctx.fail("Il manque le message après `|`.");
        // L'image est renvoyée en pièce jointe : le lien d'origine expire quand le message est supprimé.
        const files = image ? [{ attachment: image.url, name: image.name }] : [];
        const msg = await salon.send({ embeds: [ctx.card({ title: `📢 ${title}`, desc, image: isImage(image) ? `attachment://${image.name}` : null, thumb: ctx.guild.iconURL({ size: 256 }), author: { name: `Annonce de ${ctx.member.displayName}`, iconURL: ctx.user.displayAvatarURL({ size: 64 }) } })], files });
        if (salon.type === T.GuildAnnouncement) await msg.crosspost().catch(() => {});
        return ctx.ok(`Annonce publiée dans ${salon}.`);
      },
    },
    {
      name: "say", aliases: ["say-texte"], level: 3, desc: "Envoyer un message du bot dans un embed (say-texte : sans embed)", options: [{ name: "message", type: "text", desc: "#salon (facultatif), puis Titre | Message" }, { name: "image", type: "attachment", desc: "Image" }], examples: ["say Bonjour à tous", "say Soirée jeux | Rendez-vous à 21h en vocal !", "say #annonces Titre | Message", "say-texte Message sans embed"],
      async run(ctx, { message = "", image }) {
        // Seule une vraie mention choisit le salon : « say général… » reste un message.
        const to = message.match(/^<#(\d+)>\s*/), salon = to ? ctx.guild.channels.cache.get(to[1]) : ctx.channel, texte = to ? message.slice(to[0].length) : message;
        if (!salon?.isTextBased()) ctx.fail("Salon introuvable, ou ce n'est pas un salon textuel.");
        if (!salon.permissionsFor(ctx.member).has(P.SendMessages)) ctx.fail("Tu n'as pas le droit d'écrire dans ce salon.");
        if (!texte && !image) ctx.fail(`Écris un message, par exemple : \`${ctx.prefix}say Titre | Message\`.`);
        const files = image ? [{ attachment: image.url, name: image.name }] : [];
        if (ctx.usedName === "say-texte") await salon.send({ content: truncate(texte, 2000), files, allowedMentions: { parse: ["users"] } });
        else {
          const m = texte.match(/^([^|\n]{1,250})\|([\s\S]+)$/), pings = [...new Set(texte.match(/<@!?\d+>/g) || [])].slice(0, 20);
          // Une mention dans un embed ne prévient personne : on la répète au-dessus.
          await salon.send({ content: pings.join(" ") || undefined, embeds: [ctx.card({ title: m && m[1].trim(), desc: m ? m[2].trim() : texte, thumb: m && ctx.guild.iconURL({ size: 256 }), image: isImage(image) ? `attachment://${image.name}` : null })], files, allowedMentions: { parse: ["users"] } });
        }
        ctx.source.silent = true; // pas de « Message supprimé » dans les logs pour la commande elle-même
        await ctx.source.delete().catch(() => {});
        if (salon.id !== ctx.channel.id) return ctx.channel.send({ embeds: [ui.ok(ctx.guild, `Message envoyé dans ${salon}.`)] });
      },
    },
    {
      name: "autorole", level: 3, desc: "Rôles donnés automatiquement à l'arrivée (relancer pour retirer)", bot: [P.ManageRoles], options: [{ name: "role", type: "role", desc: "Rôle à ajouter ou retirer" }, { name: "pour", type: "choice", choices: ["membres", "bots"], desc: "Pour qui (membres par défaut)" }], examples: ["autorole Membre", "autorole \"Robot\" bots"],
      async run(ctx, { role, pour = "membres" }) {
        const w = ctx.cfg.welcome;
        if (!role) return ctx.reply(ctx.card({ title: "🎭 Rôles automatiques", fields: [["Membres", w.roles.map(r => `<@&${r}>`).join(" ") || "Aucun"], ["Bots", w.botRoles.map(r => `<@&${r}>`).join(" ") || "Aucun"]] }));
        const r = roleBlock(ctx.member, role); if (r) ctx.fail(r);
        if (isDangerous(role.permissions)) ctx.fail("Ce rôle a des permissions dangereuses : il ne peut pas être automatique.");
        const on = toggleIn(pour === "bots" ? w.botRoles : w.roles, role.id); ctx.save();
        return ctx.ok(on ? `${role} sera donné aux nouveaux ${pour}.` : `${role} n'est plus donné automatiquement.`);
      },
    },
    ...[["bienvenue", ["welcome"], "welcome", "d'arrivée"], ["depart", ["leave"], "leave", "de départ"]].map(([name, aliases, key, label]) => ({
      name, aliases, level: 3, desc: `Régler le message ${label} : salon, texte, test`,
      options: [{ name: "action", type: "choice", choices: key === "welcome" ? ["salon", "message", "carte", "image", "mp", "test", "off"] : ["salon", "message", "carte", "test", "off"], required: true, desc: "Que faire ?" }, { name: "valeur", type: "text", desc: "Salon, texte, lien d'image, on ou off" }], examples: [`${name} salon #bienvenue`, `${name} message ${key === "welcome" ? "Bienvenue {user} !" : "{username} est parti."}`, `${name} test`],
      async run(ctx, { action, valeur }) {
        const w = ctx.cfg[key], vars = "`{user}` `{username}` `{server}` `{count}` `{inviter}` `{invites}` `{created}`";
        if (action === "off") { w.channel = null; if (key === "welcome") w.dm = null; }
        else if (action === "salon") { const { find } = require("../core/handler"); const c = valeur ? await find.channel(ctx.guild, valeur) : ctx.channel; if (!c || !TEXT.includes(c.type)) ctx.fail("Salon introuvable, ou ce n'est pas un salon textuel."); w.channel = c.id; }
        else if (action === "message") { if (!valeur) return ctx.reply(ctx.card({ title: `Message ${label}`, desc: `${w.message}\n\n**Variables** : ${vars}` })); w.message = truncate(valeur, 2000); }
        else if (action === "image") { if (valeur && !/^off$/i.test(valeur) && !isUrl(valeur)) ctx.fail("Donne un lien `https://…`, ou `off`."); w.image = !valeur || /^off$/i.test(valeur) ? null : valeur; }
        else if (action === "carte") { if (!/^(on|off)$/i.test(valeur || "")) ctx.fail("Écris `on` ou `off`."); w.card = /^on$/i.test(valeur); if (w.card) w.image = null; }
        else if (action === "mp") w.dm = !valeur || /^off$/i.test(valeur) ? null : truncate(valeur, 2000);
        ctx.save();
        if (action === "off") return ctx.ok(`Message ${label} désactivé.`);
        const preview = key === "welcome" ? await welcomeMessage(ctx.member, { inviter: ctx.guild.ownerId, invites: 5 }) : await leaveMessage(ctx.member);
        return ctx.reply({ content: w.channel ? `Aperçu · salon : <#${w.channel}>${key === "welcome" && w.dm ? " · MP actif" : ""}` : `Aperçu · ⚠️ choisis un salon : \`${ctx.prefix}${name} salon #salon\``, ...preview });
      },
    })),
    {
      name: "tempvoc", aliases: ["vocaux-temp"], level: 3, desc: "Vocaux temporaires : chaque membre crée son propre salon", bot: [P.ManageChannels, P.MoveMembers], options: [{ name: "action", type: "choice", choices: ["on", "off", "nom"], required: true, desc: "Que faire ?" }, { name: "valeur", type: "text", desc: "Modèle de nom, avec {username}" }], examples: ["tempvoc on", "tempvoc nom 🎮 {username}"],
      async run(ctx, { action, valeur }) {
        const tv = ctx.cfg.tempvoc;
        if (action === "off") { tv.hub = null; ctx.save(); return ctx.ok("Vocaux temporaires coupés. Tu peux supprimer le salon créateur."); }
        if (action === "nom") { if (!valeur) ctx.fail("Donne un nom, par exemple `🎮 {username}`."); tv.name = truncate(valeur, 80); ctx.save(); return ctx.ok(`Les salons s'appelleront **${render(tv.name, ctx.member)}**.`); }
        if (ctx.guild.channels.cache.has(tv.hub)) ctx.fail(`Déjà actif : <#${tv.hub}>`);
        const cat = await ctx.guild.channels.create({ name: "🔊・VOCAUX TEMPORAIRES", type: T.GuildCategory }), hub = await ctx.guild.channels.create({ name: "➕・Créer ton salon", type: T.GuildVoice, parent: cat.id });
        tv.hub = hub.id; tv.category = cat.id; ctx.save();
        return ctx.ok(`C'est prêt ! Rejoins ${hub} pour créer ton salon.`);
      },
    },
    {
      name: "compteur", aliases: ["counter"], level: 3, desc: "Salon dont le nom affiche une statistique en direct", bot: [P.ManageChannels], options: [{ name: "type", type: "choice", choices: Object.keys(COUNTERS), required: true, desc: "Statistique" }, { name: "nom", type: "text", desc: "Texte avec {n} à la place du nombre" }], examples: ["compteur membres 👥 Membres : {n}"],
      async run(ctx, { type, nom }) {
        const name = nom || { membres: "👥 Membres : {n}", humains: "🙂 Humains : {n}", bots: "🤖 Bots : {n}", boosts: "💎 Boosts : {n}", salons: "📁 Salons : {n}", vocal: "🔊 En vocal : {n}" }[type];
        if (!name.includes("{n}")) ctx.fail("Le texte doit contenir `{n}`.");
        const c = await ctx.guild.channels.create({ name: truncate(name.replace("{n}", num(COUNTERS[type](ctx.guild))), 100), type: T.GuildVoice, position: 0, permissionOverwrites: [{ id: ctx.guild.id, type: 0, deny: [P.Connect] }] });
        ctx.cfg.counters[c.id] = { type, name: truncate(name, 90) }; ctx.save();
        return ctx.ok(`Compteur créé : ${c}\nIl se met à jour toutes les 10 minutes (limite de Discord). Supprime le salon pour l'arrêter.`);
      },
    },
    {
      name: "sticky", level: 2, desc: "Garder un message toujours en bas du salon (« off » pour l'enlever)", bot: [P.ManageMessages], options: [{ name: "texte", type: "text", required: true, desc: "Message, ou off" }], examples: ["sticky Lis le règlement avant de poster", "sticky off"],
      async run(ctx, { texte }) {
        const id = ctx.channel.id, old = ctx.cfg.sticky[id];
        if (old?.last) await ctx.channel.messages.delete(old.last).catch(() => {});
        if (/^off$/i.test(texte)) { if (!old) ctx.fail("Aucun message collant ici."); delete ctx.cfg.sticky[id]; ctx.save(); return ctx.ok("Message collant retiré."); }
        const m = await ctx.channel.send({ embeds: [ctx.card({ title: "📌 À lire", desc: texte, time: false })] }); ctx.cfg.sticky[id] = { text: truncate(texte, 2000), last: m.id }; ctx.save();
        return ctx.ok("Ce message restera en bas du salon.");
      },
    },
    {
      name: "autoreact", level: 2, desc: "Réagir automatiquement à chaque message du salon (« off » pour arrêter)", bot: [P.AddReactions], options: [{ name: "emojis", type: "text", required: true, desc: "Emojis séparés par des espaces, ou off" }], examples: ["autoreact 👍 👎", "autoreact off"],
      async run(ctx, { emojis }) {
        const id = ctx.channel.id;
        if (/^off$/i.test(emojis)) { delete ctx.cfg.autoreact[id]; ctx.save(); return ctx.ok("Réactions automatiques arrêtées ici."); }
        const list = emojis.split(/\s+/).filter(Boolean).slice(0, 5), test = await ctx.channel.send({ embeds: [ui.card(ctx.guild, { desc: "Test des emojis…", time: false })] });
        for (const e of list) if (!await test.react(e).then(() => true, () => false)) { await test.delete().catch(() => {}); ctx.fail(`Je ne peux pas utiliser cet emoji : ${truncate(e, 40)}`); }
        await test.delete().catch(() => {}); ctx.cfg.autoreact[id] = list; ctx.save();
        return ctx.ok(`Je réagirai avec ${list.join(" ")} à chaque message de ce salon.`);
      },
    },
    ...[["piconly", "piconly", "Réserver un salon aux images (relancer pour arrêter)", "est réservé aux images.", "accepte de nouveau tous les messages.", [P.ManageMessages]], ["autothread", "autothread", "Ouvrir un fil sous chaque message du salon (relancer pour arrêter)", "ouvre un fil sous chaque message.", "n'ouvre plus de fils automatiques.", [P.CreatePublicThreads]]].map(([name, key, desc, a, b, bot]) => ({
      name, level: 3, desc, bot, options: [ch()], examples: [`${name} #galerie`],
      async run(ctx, { salon }) { const c = salon || ctx.channel, on = toggleIn(ctx.cfg[key], c.id); ctx.save(); return ctx.ok(`${c} ${on ? a : b}`); },
    })),
    {
      name: "emoji-add", aliases: ["create"], level: 3, desc: "Ajouter un emoji depuis un autre emoji, un lien ou une image", bot: [P.CreateGuildExpressions], options: [{ name: "nom", type: "string", required: true, desc: "Nom de l'emoji" }, { name: "source", type: "string", desc: "Emoji ou lien d'image" }, { name: "image", type: "attachment", desc: "Image" }], examples: ["emoji-add content :emoji:"],
      async run(ctx, { nom, source, image }) {
        if (!/^\w{2,32}$/.test(nom)) ctx.fail("Le nom fait 2 à 32 caractères : lettres, chiffres et `_`.");
        const m = source?.match(/^<(a?):\w+:(\d+)>$/), url = m ? `https://cdn.discordapp.com/emojis/${m[2]}.${m[1] ? "gif" : "png"}` : image?.url;
        if (!url) ctx.fail(source && isUrl(source) ? "Pour ta sécurité, je n'ouvre pas de lien externe : envoie l'image en pièce jointe." : "Donne un emoji personnalisé, ou joins une image.");
        return ctx.ok(`Emoji ajouté : ${await ctx.guild.emojis.create({ attachment: url, name: nom, reason: `Par ${ctx.user.username}` })}`);
      },
    },
    {
      name: "custom", aliases: ["cc"], level: 3, desc: "Créer tes propres commandes (réponse texte avec variables)", options: [{ name: "action", type: "choice", choices: ["add", "del", "list"], required: true, desc: "Que faire ?" }, { name: "nom", type: "string", desc: "Nom de la commande" }, { name: "reponse", type: "text", desc: "Réponse du bot" }], examples: ["custom add site Notre site : https://exemple.fr", "custom list"],
      async run(ctx, { action, nom, reponse }) {
        const c = ctx.cfg.custom, n = nom?.toLowerCase().replace(ctx.prefix, "");
        if (action === "list") return ctx.reply(ctx.card({ title: "🧩 Commandes personnalisées", desc: Object.entries(c).map(([k, v]) => `\`${ctx.prefix}${k}\` · ${truncate(v, 60)}`).join("\n") || "Aucune." }));
        if (!n) ctx.fail("Il manque un argument : **nom**.");
        if (action === "del") { if (!Object.hasOwn(c, n)) ctx.fail("Cette commande n'existe pas."); delete c[n]; ctx.save(); return ctx.ok(`\`${ctx.prefix}${n}\` supprimée.`); }
        if (!/^[a-z0-9_àâçéèêëîïôûù-]{1,30}$/.test(n)) ctx.fail("Nom invalide : lettres, chiffres, `-` et `_`.");
        if (require("../core/registry").resolve(n)) ctx.fail("Une commande du bot porte déjà ce nom.");
        if (!reponse) ctx.fail("Il manque un argument : **reponse**.");
        if (Object.keys(c).length >= 100) ctx.fail("100 commandes maximum.");
        c[n] = truncate(reponse, 1900); ctx.save();
        return ctx.ok(`\`${ctx.prefix}${n}\` est prête.`);
      },
    },
  ],
};
