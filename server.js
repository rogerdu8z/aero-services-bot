// Aero Services — constructeur de serveur Discord + bot complet (vérification, tickets, transcripts, logs, stock, commandes +)
// Setup : npm i
// 1) Bot Discord : https://discord.com/developers/applications → Bot → Privileged Gateway Intents → « Message Content Intent » ON (+ « Server Members Intent » pour résoudre les membres par pseudo)
// 2) Invite-le sur ton serveur avec la permission Administrateur (scopes bot + applications.commands)
// 3) Remplis .env (DISCORD_TOKEN, GUILD_ID) puis : node server.js   (sans GUILD_ID : premier serveur du bot)

const fs = require("fs");
const path = require("path");
const {
  Client, GatewayIntentBits, ChannelType, PermissionFlagsBits: P,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events, OverwriteType,
} = require("discord.js");
const { reloadModerationStore } = require("./moderation");
const { handlePrefixMessage, handleHelpComponent, installSnipe, getSnipe } = require("./prefix");
const persist = require("./persist");
const { CHEATS, priceSummary, cheatEmbed, publishPendingUpdates } = require("./cheats");

// charge les variables d'env depuis .env ou env.txt (sans dépendance externe)
for (const file of [".env", "env.txt"]) {
  try {
    for (const line of fs.readFileSync(path.join(__dirname, file), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    break;
  } catch {}
}

const BRAND = "Aero Services";
const GAMES = ["The Seven Deadly Sins: Origin", "Minecraft — Aero Client", "Tower of Fantasy", "Fortnite"];
const GAMES_TXT = GAMES.join(" · ");
const ASSETS = path.join(__dirname, "assets");

// serveur HTTP minimal pour les hébergeurs qui exigent un port (Render, Koyeb, Railway…)
if (process.env.PORT) {
  require("http").createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(BRAND + " — bot en ligne");
  }).listen(process.env.PORT, () => console.log("HTTP keepalive sur le port " + process.env.PORT));
}

const C = { gold: 0xf1c40f, blue: 0x3498db, purple: 0x9b59b6, green: 0x2ecc71, red: 0xe74c3c, dark: 0x2b2d31, orange: 0xe67e22 };

const CFG_PATH = path.join(__dirname, "config.json");
let cfg = { ticketsClosed: 0, stock: "disponible", prefix: "+" };
const reloadCfg = () => { try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CFG_PATH, "utf8")) }; } catch {} };
reloadCfg();
const saveCfg = () => { try { persist.save("config.json", JSON.stringify(cfg, null, 2)); } catch (e) { console.error("config:", e); } };

// MessageContent et GuildMembers sont des intents privilégiés : à activer dans le Discord Developer Portal (Bot → Privileged Gateway Intents).
// GuildMembers permet de résoudre les membres par pseudo et de garder rôles/pseudos à jour pour la modération.
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});
installSnipe(client);
let ids = {};               // ids rôles / salons (remplis au démarrage)
const claimed = new Map();  // channelId ticket -> staffId qui a pris en charge

const findAsset = base => {
  for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
    const f = base + ext;
    if (fs.existsSync(path.join(ASSETS, f))) return f;
  }
  return null;
};

const embed = (color, title, description, fields) => {
  const b = new EmbedBuilder().setColor(color).setTitle(title).setFooter({ text: BRAND });
  if (description) b.setDescription(description);
  if (fields) b.addFields(fields);
  return b;
};

// construit un payload avec pièces jointes (bannière / icône) si les assets existent
const withAssets = (build, { banner = false, thumb = false } = {}) => {
  const files = [];
  const ref = f => { if (!f) return undefined; files.push({ attachment: path.join(ASSETS, f), name: f }); return "attachment://" + f; };
  const bannerFile = banner ? findAsset("banner") : null;
  const iconFile = thumb ? findAsset("icon") : null;
  const embeds = build({ banner: ref(bannerFile), thumb: ref(iconFile) });
  return files.length ? { embeds, files } : { embeds };
};

const STOCK_STATES = {
  disponible:  { color: C.green,  title: "🟢 STOCK DISPONIBLE", text: "**" + GAMES_TXT + "** est disponible à la commande." },
  rupture:     { color: C.red,    title: "🔴 RUPTURE DE STOCK",  text: "**" + GAMES_TXT + "** est momentanément épuisé. Reviens vite !" },
  maintenance: { color: C.gold,   title: "🟡 MAINTENANCE EN COURS", text: "Mise à jour en cours — commandes temporairement suspendues." },
};
const stockPayload = () => {
  const s = STOCK_STATES[cfg.stock] || STOCK_STATES.disponible;
  return { embeds: [embed(s.color, s.title, s.text, [
    { name: "🎮 Jeux", value: GAMES_TXT, inline: true },
    { name: "🛒 Commander", value: ids.panel ? "<#" + ids.panel + ">" : "Ticket", inline: true },
  ]).setTimestamp()] };
};
// Retrouve le panneau stock même si son titre a changé (disponible / rupture / maintenance).
const stockMatch = m => {
  const e = m.embeds?.[0];
  return !!e && (e.footer?.text || "") === BRAND && Object.values(STOCK_STATES).some(s => s.title === e.title);
};
const stockOpts = { title: "🟢 STOCK DISPONIBLE", match: stockMatch };

const TICKET_TYPES = {
  ticket_order:   { prefix: "commande",  title: "🛒 Nouvelle commande",  desc: "Jeux : **" + GAMES_TXT + "**. Indique le jeu et la **formule** souhaitée (Jour / Semaine / Mois / Lifetime) et pose tes questions — le staff te communique le prix et le moyen de paiement." },
  ticket_support: { prefix: "support",   title: "🆘 Demande de support", desc: "Explique ton problème le plus précisément possible (jeu, erreur, capture si besoin)." },
  ticket_resell:  { prefix: "revendeur", title: "💼 Demande revendeur",  desc: "Présente-toi (volume souhaité, jeux visés, expérience). L'Owner prend le relais." },
};

// Rôles libre-service du panneau #rôles (boutons) — aussi utilisés pour les pings automatiques.
const SELF_ROLES = [
  { key: "annonces",  label: "Annonces",      emoji: "🔔", desc: "Nouveautés et annonces du serveur", style: ButtonStyle.Primary },
  { key: "updates",   label: "Mises à jour",  emoji: "🔄", desc: "Nouvelles versions des clients",   style: ButtonStyle.Primary },
  { key: "promos",    label: "Promotions",    emoji: "🎁", desc: "Offres et promotions",             style: ButtonStyle.Primary },
  { key: "sds",       label: "SDS Origin",    emoji: "⚔️", desc: "The Seven Deadly Sins: Origin",     style: ButtonStyle.Secondary },
  { key: "minecraft", label: "Minecraft",     emoji: "🧱", desc: "Aero Client — Minecraft",          style: ButtonStyle.Secondary },
  { key: "tof",       label: "Tower of Fantasy", emoji: "🗼", desc: "AeroClient — Tower of Fantasy", style: ButtonStyle.Secondary },
  { key: "fortnite",  label: "Fortnite",      emoji: "🪂", desc: "AeroClient — Fortnite",            style: ButtonStyle.Secondary },
];

const ticketRow = claimedBy => new ActionRowBuilder().addComponents(
  new ButtonBuilder()
    .setCustomId("ticket_claim")
    .setLabel(claimedBy ? "✅ Pris en charge" : "🙋 Prendre en charge")
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(!!claimedBy),
  new ButtonBuilder().setCustomId("ticket_close").setLabel("🔒 Fermer le ticket").setStyle(ButtonStyle.Danger),
);

const isStaff = member =>
  !!member?.roles?.cache?.has(ids.staff) ||
  !!member?.roles?.cache?.has(ids.owner) ||
  !!member?.permissions?.has(P.ManageChannels);

// Édite le message panneau du bot dans un salon sans jamais toucher aux autres messages du bot
// (annonces auto de #mises-à-jour, +say, +help, +annonce…). L'id du panneau est mémorisé dans cfg.panels (config.json) ;
// à défaut (premier passage ou panneau supprimé), on retrouve l'ancien panneau par son titre exact + footer de marque.
async function setBotMessage(channel, payload, opts = {}) {
  const embJson = (() => { const e = payload?.embeds?.[0]; try { return e?.toJSON ? e.toJSON() : e; } catch { return e; } })();
  const expectedTitle = typeof opts.title === "string" ? opts.title : embJson?.title || null;
  const defaultMatch = m => {
    const emb = m.embeds?.[0];
    if (!emb) return false;
    if (!String(emb.footer?.text || "").startsWith(BRAND)) return false;
    return expectedTitle ? emb.title === expectedTitle : true;
  };
  const match = opts.match || defaultMatch;
  if (!cfg.panels || typeof cfg.panels !== "object") cfg.panels = {};
  const key = channel.id;

  const knownId = cfg.panels[key];
  if (knownId) {
    const known = await channel.messages.fetch(knownId).catch(() => null);
    if (known && known.author?.id === client.user.id) {
      await known.edit(payload).catch(e => console.warn("panneau " + channel.name + ":", e.message));
      return known;
    }
  }
  const msgs = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  const mine = msgs ? msgs.find(m => m.author.id === client.user.id && match(m)) : null;
  if (mine) {
    await mine.edit(payload).catch(e => console.warn("panneau " + channel.name + ":", e.message));
    if (cfg.panels[key] !== mine.id) { cfg.panels[key] = mine.id; saveCfg(); }
    return mine;
  }
  const sent = await channel.send(payload);
  cfg.panels[key] = sent.id;
  saveCfg();
  return sent;
}

const logTo = async (guild, payload) => {
  if (!ids.logs) return;
  const c = await guild.channels.fetch(ids.logs).catch(() => null);
  if (c) await c.send(payload);
};

const waitGuild = async id => {
  for (let n = 0; n < 100; n++) {
    const g = client.guilds.cache.get(id);
    if (g && g.roles.cache.size >= 1) return g;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("Serveur introuvable — vérifie GUILD_ID et que le bot est bien invité.");
};

client.once(Events.ClientReady, async () => {
  try {
    // État persistant (avertissements, verrous, stock, compteurs) : branche "state" du dépôt GitHub.
    // Sur GitHub Actions le runner est éphémère : on restaure l'état avant de publier les embeds.
    if (persist.enabled) {
      const touched = await persist.hydrate(["config.json", "moderation.json"]);
      if (touched.includes("config.json")) { reloadCfg(); console.log("état restauré : config.json (stock=" + cfg.stock + ", tickets fermés=" + (cfg.ticketsClosed || 0) + ")"); }
      if (touched.includes("moderation.json")) { reloadModerationStore(); console.log("état restauré : moderation.json"); }
    }

    let g = null;
    if (process.env.GUILD_ID) {
      g = await waitGuild(process.env.GUILD_ID);
    } else {
      for (let n = 0; n < 100 && !g; n++) {
        g = client.guilds.cache.find(x => x.roles.cache.size >= 1);
        if (!g) await new Promise(r => setTimeout(r, 100));
      }
      if (!g) throw new Error("Aucun serveur trouvé — invite le bot sur ton serveur puis relance.");
    }

    // nom + icône du serveur
    if (g.name !== BRAND) await g.setName(BRAND).catch(e => console.warn("nom:", e.message));
    const iconFile = findAsset("icon");
    if (iconFile && !g.icon) await g.setIcon(path.join(ASSETS, iconFile)).catch(e => console.warn("icône:", e.message));

    const role = async (name, color, hoist, permissions = [], mentionable = false) =>
      g.roles.cache.find(r => r.name === name) || await g.roles.create({ name, colors: { primaryColor: color }, hoist, permissions, mentionable });

    const STAFF_PERMS = [P.ManageChannels, P.ManageMessages, P.KickMembers, P.BanMembers, P.ModerateMembers, P.ManageRoles, P.ManageNicknames];
    const rOwner  = await role("👑 Owner", C.gold, true, [P.Administrator]);
    const rStaff  = await role("🛠️ Staff", C.blue, true, STAFF_PERMS);
    const rVip    = await role("💎 VIP", C.gold, true);
    const rPartner = await role("🤝 Partenaire", C.orange, true);
    const rResell = await role("💼 Revendeur", C.purple, true);
    const rBuyer  = await role("🛒 Client", C.green, true);
    const rMembre = await role("👤 Membre", 0x95a5a6, false);
    // Rôles de notification / intérêt (mentionnables, libre-service via #rôles).
    const rPingAnnonces = await role("🔔 Annonces", C.blue, false, [], true);
    const rPingUpdates  = await role("🔄 Mises à jour", 0x00b8d4, false, [], true);
    const rPingPromos   = await role("🎁 Promotions", 0xe91e63, false, [], true);
    const rPingSds      = await role("⚔️ SDS Origin", C.purple, false, [], true);
    const rPingMc       = await role("🧱 Minecraft", C.green, false, [], true);
    const rPingTof      = await role("🗼 Tower of Fantasy", 0x8ed8ff, false, [], true);
    const rPingFn       = await role("🪂 Fortnite", 0xad88d5, false, [], true);
    // Complète les permissions des rôles déjà existants (sans retirer celles ajoutées à la main).
    const ensurePerms = async (r, perms) => {
      const wanted = perms.reduce((acc, perm) => acc | perm, 0n);
      if ((r.permissions.bitfield & wanted) === wanted) return;
      await r.setPermissions(r.permissions.bitfield | wanted, "Permissions de modération Aero").catch(e => console.warn("permissions rôle " + r.name + ":", e.message));
    };
    await ensurePerms(rOwner, [P.Administrator]);
    await ensurePerms(rStaff, STAFF_PERMS);
    for (const r of [rPingAnnonces, rPingUpdates, rPingPromos, rPingSds, rPingMc, rPingTof, rPingFn]) {
      if (!r.mentionable) await r.setMentionable(true, "Rôle de notification Aero").catch(e => console.warn("mentionnable " + r.name + ":", e.message));
    }
    const pingRoles = {
      annonces: rPingAnnonces.id,
      updates: rPingUpdates.id,
      promos: rPingPromos.id,
      sds: rPingSds.id,
      minecraft: rPingMc.id,
      tof: rPingTof.id,
      fortnite: rPingFn.id,
    };

    ids = { owner: rOwner.id, staff: rStaff.id, membre: rMembre.id, pingRoles };

    // hiérarchie : Owner > Staff > VIP > Partenaire > Revendeur > Client > Membre, sous le rôle du bot
    try {
      const meRole = g.members.me?.roles?.highest;
      const ordered = [rOwner, rStaff, rVip, rPartner, rResell, rBuyer, rMembre];
      if (meRole) {
        const topTarget = Math.max(ordered.length + 1, g.roles.cache.size - 1);
        let top = meRole.position;
        if (top < topTarget) {
          await meRole.setPosition(topTarget, "Hiérarchie des rôles Aero").catch(() => {});
          top = (await g.roles.fetch(meRole.id).catch(() => meRole))?.position ?? top;
        }
        if (top > ordered.length) {
          const freshRoles = await g.roles.fetch().catch(() => null);
          for (let k = 0; k < ordered.length; k++) {
            const target = top - 1 - k;
            const current = freshRoles?.get(ordered[k].id)?.position ?? ordered[k].position;
            if (current !== target) await ordered[k].setPosition(target, "Hiérarchie des rôles Aero").catch(() => {});
          }
        }
      }
    } catch (e) { console.warn("hiérarchie rôles:", e.message); }

    const gid = g.id;
    const readOnly = [{ id: gid, deny: [P.SendMessages] }];
    const staffOnly = [
      { id: gid, deny: [P.ViewChannel] },
      { id: ids.staff, allow: [P.ViewChannel, P.SendMessages, P.ManageMessages] },
      { id: ids.owner, allow: [P.ViewChannel, P.SendMessages] },
    ];
    const memberCat = [
      { id: gid, deny: [P.ViewChannel] },
      { id: ids.membre, allow: [P.ViewChannel] },
      { id: ids.staff, allow: [P.ViewChannel, P.SendMessages] },
    ];
    const memberRO = [
      { id: gid, deny: [P.ViewChannel] },
      { id: ids.membre, allow: [P.ViewChannel], deny: [P.SendMessages] },
      { id: ids.staff, allow: [P.ViewChannel, P.SendMessages] },
    ];

    const cat = async (name, ow = []) => {
      let c = g.channels.cache.find(x => x.type === ChannelType.GuildCategory && x.name === name);
      if (!c) c = await g.channels.create({ name, type: ChannelType.GuildCategory, permissionOverwrites: ow });
      return c;
    };

    const ch = async ({ name, parent, ow = [], type = ChannelType.GuildText, topic, slow, userLimit }) => {
      let c = g.channels.cache.find(x => x.name === name && x.parentId === parent.id);
      if (!c) {
        c = await g.channels.create({
          name, type, parent, permissionOverwrites: ow,
          topic: type === ChannelType.GuildText ? topic : undefined,
          rateLimitPerUser: type === ChannelType.GuildText ? (slow || 0) : undefined,
          userLimit: type === ChannelType.GuildVoice ? userLimit : undefined,
        });
      } else if (type === ChannelType.GuildText) {
        if (topic && c.topic !== topic) await c.setTopic(topic).catch(() => {});
        if ((slow || 0) !== c.rateLimitPerUser) await c.setRateLimitPerUser(slow || 0).catch(() => {});
      }
      return c;
    };

    // 📢・INFORMATIONS — visibles par tous, avant vérification
    const info = await cat("📢・INFORMATIONS");
    const regles = await ch({ name: "règles", parent: info, ow: readOnly, topic: "📜 Règles du serveur — à lire avant toute chose" });
    const verif = await ch({ name: "vérification", parent: info, ow: readOnly, topic: "✅ Accepte les règles pour débloquer le serveur" });
    const annonces = await ch({ name: "annonces", parent: info, ow: readOnly, topic: "📢 Annonces officielles et mises à jour " + BRAND });
    const majCh = await ch({ name: "mises-à-jour", parent: info, ow: readOnly, topic: "🔄 Mises à jour des clients — nouvelles versions et changelog" });
    const tarifs = await ch({ name: "tarifs", parent: info, ow: readOnly, topic: "💎 Formules et tarifs — détail via ticket" });
    const faq = await ch({ name: "faq", parent: info, ow: readOnly, topic: "❓ Questions fréquentes" });

    // 🛒・BOUTIQUE — membres vérifiés uniquement
    const shop = await cat("🛒・BOUTIQUE", memberCat);
    const catalogue = await ch({ name: "catalogue", parent: shop, ow: memberRO, topic: "🗂️ Jeux et produits disponibles" });
    const stockCh = await ch({ name: "stock", parent: shop, ow: memberRO, topic: "🟢 Statut du stock en temps réel" });
    // Un salon par cheat (fiche fonctionnalités + tarifs) — l'ancien salon "aero-client" est repris pour Minecraft.
    const legacyClientCh = g.channels.cache.find(x => x.type === ChannelType.GuildText && x.name === "aero-client" && x.parentId === shop.id);
    const mcCheat = CHEATS.find(c => c.key === "minecraft");
    if (legacyClientCh && mcCheat) await legacyClientCh.setName(mcCheat.channel).catch(e => console.warn("rename aero-client:", e.message));
    const cheatChannels = {};
    for (const cheat of CHEATS) {
      if (mcCheat && cheat.key === mcCheat.key && legacyClientCh && legacyClientCh.name === cheat.channel) {
        cheatChannels[cheat.key] = legacyClientCh; // salon historique repris (renommé), on réédite son message
      } else {
        cheatChannels[cheat.key] = await ch({ name: cheat.channel, parent: shop, ow: memberRO, topic: cheat.topic });
      }
    }
    const aeroClient = cheatChannels.minecraft;
    const aeroSds = cheatChannels.sds;
    const aeroTof = cheatChannels.tof;
    const aeroFn = cheatChannels.fortnite;
    const paiement = await ch({ name: "paiements", parent: shop, ow: memberRO, topic: "💳 Moyens de paiement acceptés" });
    const ticketPanel = await ch({ name: "ouvrir-un-ticket", parent: shop, ow: memberRO, topic: "🎫 Ouvre un ticket pour commander ou contacter le staff" });

    // 🎫・TICKETS — privé, chaque ticket porte ses propres overwrites
    const ticketsCat = await cat("🎫・TICKETS", staffOnly);

    // 💬・COMMUNAUTÉ — membres vérifiés
    const commu = await cat("💬・COMMUNAUTÉ", memberCat);
    const general = await ch({ name: "général", parent: commu, topic: "💬 Discussion libre avec la communauté", slow: 5 });
    await ch({ name: "entraide", parent: commu, topic: "🆘 Aide entre membres et réglages" });
    await ch({ name: "screenshots", parent: commu, topic: "📸 Partage tes plus belles actions" });
    const rolesCh = await ch({ name: "rôles", parent: commu, ow: memberRO, topic: "🔔 Choisis tes rôles de notification et de jeu (boutons ci-dessous)" });
    await ch({ name: "🔊・vocal", parent: commu, ow: [], type: ChannelType.GuildVoice, userLimit: 25 });

    // ⭐・AVIS CLIENTS — membres vérifiés
    const avisCat = await cat("⭐・AVIS CLIENTS", memberCat);
    const avis = await ch({ name: "avis-clients", parent: avisCat, topic: "⭐ Laisse ton avis après un achat", slow: 60 });
    const preuves = await ch({ name: "preuves", parent: avisCat, topic: "🧾 Preuves d'achat et de livraison" });

    // 🛠️・STAFF — privé
    const staffCat = await cat("🛠️・STAFF", staffOnly);
    await ch({ name: "staff-chat", parent: staffCat, ow: staffOnly, topic: "🛠️ Discussion interne de l'équipe" });
    const staffGuide = await ch({ name: "guide-staff", parent: staffCat, ow: staffOnly, topic: "📘 Procédures et commandes du staff" });
    await ch({ name: "dev", parent: staffCat, ow: staffOnly, topic: "💻 Développement et tests" });
    const logs = await ch({ name: "logs", parent: staffCat, ow: staffOnly, topic: "📋 Logs automatiques du bot" });

    ids = {
      ...ids, annonces: annonces.id, updates: majCh.id, logs: logs.id, ticketsCat: ticketsCat.id,
      general: general.id, panel: ticketPanel.id, stock: stockCh.id, roles: rolesCh.id,
      cheats: Object.fromEntries(CHEATS.map(c => [c.key, cheatChannels[c.key].id])),
      aeroMc: aeroClient.id, aeroSds: aeroSds.id, aeroTof: aeroTof.id, aeroFn: aeroFn.id,
    };
    await g.setSystemChannel(logs.id).catch(() => {});

    // messages des panneaux (édités au redémarrage, sans doublon)
    await setBotMessage(annonces, withAssets(({ banner }) => [
      embed(C.gold, "📣 Bienvenue chez " + BRAND,
        "**" + BRAND + "** — cheats et services gaming premium.\n\n" +
        "🎮 **Jeux disponibles :** " + GAMES_TXT + "\n" +
        "🚀 **D'autres jeux arrivent bientôt.**\n\n" +
        "• ✅ Vérification : <#" + verif.id + ">\n" +
        "• 📜 Règles : <#" + regles.id + ">\n" +
        "• 💎 Tarifs : <#" + tarifs.id + ">\n" +
        "• 🔄 Mises à jour : <#" + majCh.id + ">\n" +
        "• 🛒 Commandes : <#" + ticketPanel.id + ">").setImage(banner || null),
    ], { banner: true }));

    await setBotMessage(majCh, { embeds: [embed(C.blue, "🔄 Mises à jour des clients",
      "Toutes les nouvelles versions des clients **" + BRAND + "** sont annoncées ici.\n\n" +
      "• 🧱 **Aero Client — Minecraft**\n" +
      "• ⚔️ **AeroClient — The Seven Deadly Sins: Origin**\n" +
      "• 🗼 **AeroClient — Tower of Fantasy**\n" +
      "• 🪂 **AeroClient — Fortnite**\n\n" +
      "**Publication automatique** : dès qu'une nouvelle version d'un client est poussée (changelog du projet), le bot publie ici le patch — client concerné, version et liste des ajouts / correctifs. Le staff peut aussi annoncer manuellement avec `+maj <client> [détails]`.\n" +
      "Pense à vérifier ce salon avant de signaler un bug ou de redemander une version.",
      [
        { name: "🔄 Dernière mise à jour", value: "Chaque annonce indique le client concerné, la version, la date et les nouveautés.", inline: false },
        { name: "🛒 Commander / renouveler", value: "Ouvre un ticket dans <#" + ticketPanel.id + ">.", inline: false },
      ])] });

    await setBotMessage(regles, { embeds: [embed(C.red, "📜 Règles du serveur",
      "En restant sur **" + BRAND + "**, tu acceptes ces règles.",
      [
        { name: "1️⃣ Respect & comportement", value: "Respect entre tous les membres — pas d'insultes, pas de drama, pas de spam." },
        { name: "2️⃣ Achats & commandes", value: "Toute commande passe par un ticket. Aucun remboursement une fois le produit / la clé livré(e)." },
        { name: "3️⃣ Sécurité", value: "Ne partage jamais un fichier, une clé ou une méthode reçue du staff. Aucun scam ni arnaque." },
        { name: "4️⃣ Publicité & revente", value: "Pas de pub ni de revente sans accord écrit de l'Owner." },
        { name: "5️⃣ Sanctions", value: "Le staff peut mute / kick / ban / blacklist selon la gravité." },
        { name: "6️⃣ Produits", value: "Les cheats sont vendus en l'état — lis bien la description avant achat." },
      ])] });

    await setBotMessage(verif, {
      ...withAssets(({ thumb }) => [
        embed(C.green, "✅ Vérification requise",
          "Pour débloquer la boutique et la communauté :\n\n" +
          "**1.** Lis les <#" + regles.id + ">\n" +
          "**2.** Clique sur le bouton ci-dessous\n\n" +
          "Tu recevras instantanément le rôle **👤 Membre**.").setThumbnail(thumb || null),
      ], { thumb: true }),
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("verify_accept").setLabel("J'accepte les règles").setEmoji("✅").setStyle(ButtonStyle.Success)
      )],
    });

    await setBotMessage(tarifs, { embeds: [embed(C.gold, "💎 Tarifs",
      "Grille tarifaire **" + BRAND + "** — formules **1 jour / 1 semaine / 1 mois / À vie**.\n\n" +
      "Le détail des fonctionnalités de chaque cheat est dans son salon dédié.\n" +
      "Moyens de paiement : <#" + paiement.id + ">.",
      [
        ...CHEATS.map(c => ({
          name: `${c.emoji} ${c.short}`,
          value: priceSummary(c) + `\nFonctionnalités : <#${cheatChannels[c.key].id}>`,
          inline: false,
        })),
        { name: "🛒 Commander", value: "Ouvre un ticket dans <#" + ticketPanel.id + "> → bouton **🛒 Commander**.", inline: false },
      ])] });

    await setBotMessage(faq, { embeds: [embed(C.blue, "❓ FAQ", "Les questions les plus fréquentes. Pour le reste, ouvre un ticket.", [
      { name: "Quels jeux sont disponibles ?", value: "Actuellement : **" + GAMES_TXT + "**. Fonctionnalités et tarifs : <#" + aeroSds.id + ">, <#" + aeroClient.id + ">, <#" + aeroTof.id + "> et <#" + aeroFn.id + ">. D'autres jeux arrivent bientôt." },
      { name: "Combien coûte un cheat ?", value: "Formules **1 jour / 1 semaine / 1 mois / À vie** — grille complète dans <#" + tarifs.id + "> et dans le salon de chaque cheat." },
      { name: "Comment commander ?", value: "Ouvre un ticket dans <#" + ticketPanel.id + "> → bouton 🛒 Commander." },
      { name: "Quels moyens de paiement ?", value: "Voir <#" + paiement.id + ">." },
      { name: "Délai de livraison ?", value: "Le staff te répond dans le ticket et livre après paiement." },
      { name: "Remboursement ?", value: "Aucun une fois le produit / la clé livré(e)." },
      { name: "Devenir revendeur ?", value: "Ticket → bouton 💼 Revendeur." },
      { name: "Un cheat est détecté ?", value: "Les cheats sont vendus en l'état — consulte le <#" + catalogue.id + "> et les <#" + avis.id + ">." },
    ])] });

    const cheat = key => CHEATS.find(c => c.key === key);
    await setBotMessage(catalogue, { embeds: [embed(C.blue, "🗂️ Catalogue " + BRAND,
      "Jeux actuellement couverts par **" + BRAND + "**. Chaque cheat a son salon dédié avec ses fonctionnalités et sa grille tarifaire.",
      [
        { name: "⚔️ " + GAMES[0], value: `Fonctionnalités et tarifs dans <#${aeroSds.id}>.\nÀ partir de **${cheat("sds").prices["1 jour"]} / jour** — aussi en semaine, mois et à vie.` },
        { name: "🧱 " + GAMES[1], value: `Client Minecraft maison — fonctionnalités et tarifs dans <#${aeroClient.id}>.\nÀ partir de **${cheat("minecraft").prices["1 jour"]} / jour** — aussi en semaine, mois et à vie.` },
        { name: "🗼 " + GAMES[2], value: `Cheat externe user-mode (ESP 3D, squelettes, radar, aimbot, kill aura, téléportation) — fonctionnalités et tarifs dans <#${aeroTof.id}>.\nÀ partir de **${cheat("tof").prices["1 jour"]} / jour** — aussi en semaine, mois et à vie.` },
        { name: "🪂 " + GAMES[3], value: `Client externe hyperviseur (canal CPUID Ophion, lecture seule) — fonctionnalités et tarifs dans <#${aeroFn.id}>.\nÀ partir de **${cheat("fortnite").prices["1 jour"]} / jour** — aussi en semaine, mois et à vie.` },
        { name: "💎 Tarifs & formules", value: "Grille complète dans <#" + tarifs.id + "> · commande via <#" + ticketPanel.id + ">." },
        { name: "🚀 Prochainement", value: "D'autres jeux sont en préparation — surveille <#" + annonces.id + ">." },
      ])] });

    // Fiche fonctionnalités + tarifs dans le salon dédié de chaque cheat (un message du bot par salon, édité au redémarrage).
    const botIcon = client.user?.displayAvatarURL?.({ size: 64 });
    for (const c of CHEATS) {
      await setBotMessage(cheatChannels[c.key], {
        embeds: [cheatEmbed(c, { ticketPanelId: ticketPanel.id, iconURL: botIcon })],
      });
    }

    // Publication automatique des nouvelles versions : compare le changelog (cheats.data.json) à l'état `published`
    // (config.json persisté sur la branche state). Une entrée n'est publiée qu'une seule fois.
    try {
      const publishedCount = await publishPendingUpdates({
        cfg,
        send: payload => {
          const ping = ids.pingRoles?.updates;
          return majCh.send(ping
            ? { ...payload, content: `<@&${ping}>`, allowedMentions: { roles: [ping] } }
            : payload);
        },
        cheatChannelId: key => cheatChannels[key]?.id,
        ticketPanelId: ticketPanel.id,
        iconURL: botIcon,
        log: async (c, entry) => {
          console.log(`mise à jour auto publiée : ${c.short} v${entry.version}`);
          await logTo(g, { embeds: [embed(C.blue, "🔄 Mise à jour publiée", `**${c.short}** **v${entry.version}** annoncé automatiquement dans <#${majCh.id}>.`)] });
        },
      });
      if (publishedCount) saveCfg();
    } catch (e) { console.error("publication mises à jour:", e); }

    await setBotMessage(stockCh, stockPayload(), stockOpts);

    await setBotMessage(paiement, { embeds: [embed(C.purple, "💳 Moyens de paiement",
      "**PayPal** · **Crypto (BTC · ETH · USDT · LTC)** · autres sur demande.\n\n" +
      "⚠️ Aucun remboursement une fois le produit / la clé livré(e).",
      [
        { name: "🔒 Sécurité", value: "Toute transaction se fait uniquement via un ticket" },
        { name: "🧾 Preuve", value: "Conserve ta preuve de paiement jusqu'à la fin de la livraison" },
      ])] });

    await setBotMessage(ticketPanel, {
      ...withAssets(({ banner, thumb }) => [
        embed(C.green, "🎫 Support & Commandes",
          "🎮 **Jeux disponibles :** " + GAMES_TXT + "\n\n" +
          "Choisis le type de ticket ci-dessous :\n" +
          "• 🛒 **Commander** — achat d'un cheat / service\n" +
          "• 🆘 **Support** — aide, problème, question\n" +
          "• 💼 **Revendeur** — demande de partenariat\n\n" +
          "Un membre du staff te répondra ici même.").setImage(banner || null).setThumbnail(thumb || null),
      ], { banner: true, thumb: true }),
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket_order").setLabel("Commander").setEmoji("🛒").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("ticket_support").setLabel("Support").setEmoji("🆘").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("ticket_resell").setLabel("Revendeur").setEmoji("💼").setStyle(ButtonStyle.Secondary),
      )],
    });

    // Rôles libre-service : panneau à boutons dans #rôles (toggle Annonces / Mises à jour / Promotions / jeux).
    const roleButtons = SELF_ROLES.map(r => new ButtonBuilder()
      .setCustomId("role_toggle:" + r.key).setLabel(r.label).setEmoji(r.emoji).setStyle(r.style));
    await setBotMessage(rolesCh, {
      embeds: [embed(C.blue, "🔔 Rôles & notifications",
        "Choisis les rôles qui t'intéressent en cliquant sur les boutons ci-dessous.\n\n" +
        SELF_ROLES.map(r => `${r.emoji} **${r.label}** — ${r.desc}`).join("\n") +
        "\n\nClique une fois pour obtenir le rôle, reclique pour le retirer.\nLes rôles **💎 VIP** et **🤝 Partenaire** sont attribués par le staff.")],
      components: [
        new ActionRowBuilder().addComponents(...roleButtons.slice(0, 3)),
        new ActionRowBuilder().addComponents(...roleButtons.slice(3)),
      ],
    });

    await setBotMessage(avis, withAssets(({ thumb }) => [
      embed(C.green, "⭐ Avis clients",
        "Tu as commandé chez **" + BRAND + "** ?\nPoste ici une capture + ton retour d'expérience.\n\nLes avis sont vérifiés par le staff.").setThumbnail(thumb || null),
    ], { thumb: true }));

    await setBotMessage(preuves, { embeds: [embed(C.blue, "🧾 Preuves & livraisons",
      "Retrouve ici les preuves d'achat et de livraison vérifiées par le staff.\nLes membres peuvent poster leurs captures.")] });

    await setBotMessage(staffGuide, { embeds: [embed(C.purple, "🛠️ Guide staff", [
      "🎮 Jeux disponibles : **" + GAMES_TXT + "**",
      "",
      "**Commandes à préfixe `+`** — tape **`+help`** pour le centre d'aide complet, **`+help <commande>`** pour une fiche.",
      "",
      "**🙋 `+claim`** ou bouton : prends en charge le ticket courant.",
      "**`+ajouter @membre`** / **`+retirer @membre`** : gère les membres du ticket.",
      "**`+rename nom`** : renomme le salon du ticket.",
      "**`+fermer [raison]`** ou bouton **🔒** : transcript dans <#" + logs.id + ">, copie en MP au client, puis suppression du salon.",
      "**`+annonce titre | message`** : publie une annonce dans <#" + annonces.id + ">.",
      "**`+maj AeroMinecraft [détails]`** (ou `+mise a jour AeroMinecraft`) : annonce une mise à jour client dans <#" + majCh.id + "> (`AeroMinecraft`, `AeroSDS`, `AeroToF`, `AeroFortnite`).",
      "**`+maj`** : affiche la dernière mise à jour de chaque client.",
      "Fiches cheats (fonctionnalités + tarifs, éditées au redémarrage depuis `cheats.js`) : <#" + aeroClient.id + ">, <#" + aeroSds.id + ">, <#" + aeroTof.id + "> et <#" + aeroFn.id + ">.",
      "**`+stock etat`** : change le statut dans <#" + stockCh.id + "> (🟢 disponible / 🔴 rupture / 🟡 maintenance).",
      "**`+stats`** : tickets ouverts / fermés et stock.",
      "**`+avertir @membre raison`** / **`+avertissements @membre`** / **`+sanctions @membre`** / **`+effacer-avertissements @membre`** : avertissements et historique.",
      "**`+timeout @membre 1h raison`** (`+mute`, `+tempmute`) / **`+untimeout @membre`** / **`+kick`** / **`+ban`** / **`+unban`** / **`+banlist`** : actions de modération.",
      "**`+purge 50`** (`+clear`) / **`+lock`** / **`+unlock`** / **`+hide`** / **`+unhide`** / **`+slowmode 10s`** / **`+snipe`** : outils de salon.",
      "**`+addrole @membre rôle`** / **`+delrole @membre rôle`** / **`+nick @membre pseudo`** : rôles et pseudos.",
      "**`+automod activer|desactiver`** : anti-spam, invitations Discord et mentions excessives.",
      "Rôles : <#" + rolesCh.id + "> (boutons libre-service 🔔 Annonces / 🔄 Mises à jour / 🎁 Promotions / ⚔️ SDS Origin / 🧱 Minecraft / 🗼 Tower of Fantasy / 🪂 Fortnite) ; 💎 VIP et 🤝 Partenaire via `+addrole`.",
      "",
      "Rappels : jamais de vente hors ticket · jamais de remboursement après livraison · attribue le rôle 🛒 Client après un achat.",
    ].join("\n"))] });

    // Les commandes slash sont remplacées par les commandes à préfixe (+) : on nettoie celles déjà enregistrées.
    await client.application.commands.set([], g.id).catch(e => console.warn("reset commandes guild:", e.message));
    await client.application.commands.set([]).catch(e => console.warn("reset commandes globales:", e.message));

    console.log(`✅ Serveur prêt : ${g.name} (${g.id})`);
  } catch (err) {
    console.error("❌", err);
    process.exit(1);
  }
});

async function closeTicket(channel, guild, closer, reason = "") {
  claimed.delete(channel.id);
  // Retrouve le client qui a ouvert le ticket : topic ("ouvert par <@id>") sinon overwrite membre.
  let openerId = null;
  const topicMatch = String(channel.topic || "").match(/<@!?(\d+)>/);
  if (topicMatch) openerId = topicMatch[1];
  if (!openerId && channel.permissionOverwrites?.cache) {
    const ow = channel.permissionOverwrites.cache.find(o =>
      o.type === OverwriteType.Member &&
      o.id !== client.user.id && o.id !== ids.staff && o.id !== ids.owner &&
      o.allow.has(P.ViewChannel));
    if (ow) openerId = ow.id;
  }
  let transcriptFile = null;
  let messageCount = 0;
  try {
    const msgs = await channel.messages.fetch({ limit: 100 });
    messageCount = msgs.size;
    const lines = [...msgs.values()].reverse().map(m => {
      const pj = m.attachments.size ? " | PJ: " + [...m.attachments.values()].map(a => a.url).join(" ") : "";
      return `[${new Date(m.createdTimestamp).toLocaleString("fr-FR")}] ${m.author.tag}: ${m.content || "(embed / sans texte)"}${pj}`;
    });
    transcriptFile = { attachment: Buffer.from(lines.join("\n"), "utf8"), name: `${channel.name}.txt` };
    const logCh = ids.logs && await guild.channels.fetch(ids.logs).catch(() => null);
    if (logCh) await logCh.send({
      embeds: [embed(C.dark, "🗃️ Ticket fermé",
        `Salon : **${channel.name}**\nFermé par : <@${closer.id}>` +
        (openerId ? `\nOuvert par : <@${openerId}>` : "") +
        `\nRaison : ${reason || "Aucune raison indiquée."}\nMessages : ${messageCount}`)],
      files: [transcriptFile],
    });
    // Copie du transcript en MP au client qui a ouvert le ticket (best-effort).
    if (openerId) {
      const opener = await client.users.fetch(openerId).catch(() => null);
      if (opener) {
        await opener.send({
          content: `📄 Transcript de ton ticket **${channel.name}** sur **${guild.name}**${reason ? " — motif : " + reason : ""}.`,
          files: [transcriptFile],
        }).catch(() => {});
      }
    }
  } catch (e) { console.error("transcript:", e); }
  cfg.ticketsClosed = (cfg.ticketsClosed || 0) + 1;
  saveCfg();
  setTimeout(() => channel.delete().catch(() => {}), 5000);
}

// Contexte partagé avec les commandes à préfixe (+) — les getters suivent les réassignations d'ids/cfg.
const prefixHost = {
  getIds: () => ids,
  getCfg: () => cfg,
  saveCfg,
  logTo,
  closeTicket,
  ticketRow,
  claimed,
  isStaff,
  setBotMessage,
  stockPayload,
  stockOpts,
  getSnipe,
  STOCK_STATES,
  GAMES,
};

client.on(Events.InteractionCreate, async i => {
  try {
    if (i.isStringSelectMenu() || i.isButton()) {
      if (typeof i.customId === "string" && i.customId.startsWith("help:")) {
        return await handleHelpComponent(i, prefixHost);
      }
      if (i.isButton()) return await onButton(i);
    }
  } catch (e) {
    console.error("interaction:", e);
    if (i.isRepliable() && !i.replied && !i.deferred)
      i.reply({ content: "⚠️ Erreur interne, réessaie.", ephemeral: true }).catch(() => {});
  }
});

client.on(Events.MessageCreate, message => {
  handlePrefixMessage(message, prefixHost).catch(e => console.error("prefix:", e));
});

async function onButton(i) {
  if (!i.inGuild()) return;

  if (i.customId === "verify_accept") {
    if (i.member.roles.cache.has(ids.membre)) return i.reply({ content: "Tu es déjà vérifié ✅", ephemeral: true });
    await i.member.roles.add(ids.membre);
    await logTo(i.guild, { embeds: [embed(C.green, "✅ Vérification", `<@${i.user.id}> a accepté les règles.`)] });
    const gen = await i.guild.channels.fetch(ids.general).catch(() => null);
    if (gen) await gen.send(`👋 Bienvenue <@${i.user.id}> chez **${BRAND}** !`).catch(() => {});
    return i.reply({ content: `✅ Accès débloqué — bienvenue chez **${BRAND}** ! Direction <#${ids.general}> et <#${ids.panel}>.`, ephemeral: true });
  }

  if (i.customId.startsWith("role_toggle:")) {
    const key = i.customId.slice("role_toggle:".length);
    const roleId = ids.pingRoles?.[key];
    const meta = SELF_ROLES.find(r => r.key === key);
    if (!roleId || !meta) return i.reply({ content: "Ce rôle n'est plus disponible.", ephemeral: true });
    const has = i.member.roles.cache.has(roleId);
    if (has) await i.member.roles.remove(roleId, "Rôle de notification retiré");
    else await i.member.roles.add(roleId, "Rôle de notification ajouté");
    return i.reply({
      content: has ? `➖ Rôle **${meta.emoji} ${meta.label}** retiré.` : `➕ Rôle **${meta.emoji} ${meta.label}** ajouté.`,
      ephemeral: true,
    });
  }

  if (TICKET_TYPES[i.customId]) {
    const t = TICKET_TYPES[i.customId];
    const slug = (i.user.username.toLowerCase().replace(/[^a-z0-9]/g, "") || i.user.id.slice(-6)).slice(0, 16);
    const existing = i.guild.channels.cache.find(c => c.parentId === ids.ticketsCat && c.name.endsWith("-" + slug));
    if (existing) return i.reply({ content: `Tu as déjà un ticket ouvert : <#${existing.id}>`, ephemeral: true });

    const ow = [
      { id: i.guild.id, deny: [P.ViewChannel] },
      { id: i.user.id, allow: [P.ViewChannel, P.SendMessages, P.AttachFiles, P.EmbedLinks, P.ReadMessageHistory] },
      { id: ids.staff, allow: [P.ViewChannel, P.SendMessages, P.AttachFiles, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages] },
      { id: ids.owner, allow: [P.ViewChannel, P.SendMessages, P.AttachFiles, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages] },
    ];
    let c;
    try {
      c = await i.guild.channels.create({
        name: `${t.prefix}-${slug}`,
        type: ChannelType.GuildText,
        parent: ids.ticketsCat,
        permissionOverwrites: ow,
        topic: `Ticket de ${i.user.tag} • ouvert par <@${i.user.id}> • ${t.prefix}`,
      });
    } catch (e) {
      console.error("création ticket:", e);
      return i.reply({ content: "❌ Impossible de créer le ticket — vérifie que le bot peut gérer les salons (permission Gérer les salons).", ephemeral: true });
    }
    await c.send({
      content: `<@${i.user.id}> • <@&${ids.staff}>`,
      embeds: [embed(C.green, t.title, t.desc)],
      components: [ticketRow(null)],
    });
    await logTo(i.guild, { embeds: [embed(C.blue, "🎫 Ticket ouvert", `<@${i.user.id}> → <#${c.id}> (${t.prefix})`)] });
    return i.reply({ content: `Ticket créé : <#${c.id}>`, ephemeral: true });
  }

  if (i.customId === "ticket_claim") {
    if (!isStaff(i.member)) return i.reply({ content: "Réservé au staff.", ephemeral: true });
    const prev = claimed.get(i.channel.id);
    if (prev) return i.reply({ content: `Déjà pris en charge par <@${prev}>.`, ephemeral: true });
    claimed.set(i.channel.id, i.user.id);
    await i.message.edit({ components: [ticketRow(i.user.id)] }).catch(() => {});
    return i.reply({ content: `🙋 <@${i.user.id}> prend en charge ce ticket.` });
  }

  if (i.customId === "ticket_close") {
    if (!isStaff(i.member)) return i.reply({ content: "Seul le staff peut fermer ce ticket.", ephemeral: true });
    await i.reply({ content: `🔒 Ticket fermé par <@${i.user.id}>. Suppression dans 5 secondes.` });
    return closeTicket(i.channel, i.guild, i.user);
  }
}

process.on("unhandledRejection", e => console.error("unhandledRejection:", e));
process.on("uncaughtException", e => console.error("uncaughtException:", e));

if (!process.env.DISCORD_TOKEN) {
  console.error("DISCORD_TOKEN manquant");
  process.exit(1);
}
client.login(process.env.DISCORD_TOKEN).catch(e => {
  console.error("Connexion Discord échouée:", e.message);
  if (/disallowed intents/i.test(String(e.message))) {
    console.error("➜ Active l'intent privilégié « Message Content » : https://discord.com/developers/applications/1584739962916573246/bot → Privileged Gateway Intents → Message Content Intent → Save Changes, puis relance.");
  }
  process.exit(1);
});
