// Aero Services — centre d'aide façon CrowBot : accueil, catégories paginées, fiches commandes.
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require("discord.js");
const ui = require("./ui");
const { truncate } = require("./util");

const PAGE_SIZE = 6;

const CATEGORIES = [
  { key: "moderation", label: "Modération", emoji: "🛡️", description: "Sanctions, salons, rôles et pseudos" },
  { key: "tickets", label: "Tickets", emoji: "🎫", description: "Prise en charge, ajout de membres et fermeture" },
  { key: "boutique", label: "Boutique", emoji: "🛒", description: "Annonces, stock et statistiques" },
  { key: "infos", label: "Informations", emoji: "ℹ️", description: "Aide, infos serveur et membres" },
  { key: "config", label: "Configuration", emoji: "⚙️", description: "Réglages du bot (Owner)" },
];

const LEVELS = {
  public: { label: "Tout le monde", emoji: "🌐" },
  staff: { label: "Staff", emoji: "🛠️" },
  owner: { label: "Owner", emoji: "👑" },
};

const FOOTER = ui.BRAND + " • Centre d'aide";
const catOf = key => CATEGORIES.find(c => c.key === key) || CATEGORIES[0];
const levelOf = cmd => LEVELS[cmd.level] || LEVELS.public;
const avatarOf = user => (user && typeof user.displayAvatarURL === "function" ? user.displayAvatarURL({ size: 128 }) : undefined);
const ex = (prefix, text) => String(text).replace(/\{p\}/g, prefix);
const usageLine = (prefix, cmd) => `${prefix}${cmd.name}${cmd.usage ? " " + cmd.usage : ""}`;
const pageCount = list => Math.max(1, Math.ceil(list.length / PAGE_SIZE));

function selectRow(ownerId, selected) {
  const select = new StringSelectMenuBuilder()
    .setCustomId(`help:select:${ownerId}`)
    .setPlaceholder("Choisis une catégorie…")
    .addOptions(CATEGORIES.map(c => ({
      label: c.label,
      value: c.key,
      description: c.description,
      emoji: c.emoji,
      default: c.key === selected,
    })));
  return new ActionRowBuilder().addComponents(select);
}

function navRow(ownerId, catKey, page, total) {
  const home = catKey === "home";
  const prevDisabled = home || page <= 0;
  const nextDisabled = home || page >= total - 1;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(prevDisabled ? `help:noop:${ownerId}:prev` : `help:nav:${ownerId}:${catKey}:${page - 1}`)
      .setEmoji("◀️").setStyle(ButtonStyle.Secondary).setDisabled(prevDisabled),
    new ButtonBuilder()
      .setCustomId(`help:page:${ownerId}`)
      .setLabel(home ? "Page —" : `Page ${page + 1}/${total}`)
      .setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder()
      .setCustomId(nextDisabled ? `help:noop:${ownerId}:next` : `help:nav:${ownerId}:${catKey}:${page + 1}`)
      .setEmoji("▶️").setStyle(ButtonStyle.Secondary).setDisabled(nextDisabled),
  );
}

function actionsRow(ownerId, { showAll = true } = {}) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`help:home:${ownerId}`).setLabel("Accueil").setEmoji("🏠").setStyle(ButtonStyle.Primary),
  );
  if (showAll) {
    row.addComponents(new ButtonBuilder().setCustomId(`help:all:${ownerId}`).setLabel("Toutes les commandes").setEmoji("📋").setStyle(ButtonStyle.Secondary));
  }
  row.addComponents(new ButtonBuilder().setCustomId(`help:close:${ownerId}`).setLabel("Fermer").setEmoji("✖️").setStyle(ButtonStyle.Danger));
  return row;
}

function homePayload(reg, prefix, botUser, ownerId) {
  const lines = [
    "Bienvenue dans l'aide **" + ui.BRAND + "**.",
    `Choisis une catégorie dans le menu ci-dessous, ou tape \`${prefix}help <commande>\` pour ouvrir la fiche d'une commande.`,
    "",
    ...CATEGORIES.map(c => `${c.emoji} **${c.label}** · ${reg.byCategory.get(c.key).length} commande(s)\n> ${c.description}`),
  ];
  const embed = ui.card({
    color: ui.COLORS.accent,
    author: { name: FOOTER, iconURL: avatarOf(botUser) },
    title: "📖 Aide · " + ui.BRAND,
    description: lines.join("\n"),
    fields: [
      { name: "Préfixe actuel", value: "`" + prefix + "`", inline: true },
      { name: "Fiches rapides", value: `\`${prefix}help avertir\` · \`${prefix}help stock\` · \`${prefix}helpall\``, inline: true },
    ],
    footer: FOOTER + ` • ${prefix}help <commande>`,
  });
  return {
    embeds: [embed],
    components: [selectRow(ownerId, null), navRow(ownerId, "home", 0, 1), actionsRow(ownerId, { showAll: false })],
  };
}

function categoryPayload(reg, prefix, botUser, ownerId, catKey, page = 0) {
  const cat = catOf(catKey);
  const list = reg.byCategory.get(cat.key) || [];
  const total = pageCount(list);
  const current = Math.min(Math.max(0, Number(page) || 0), total - 1);
  const slice = list.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const fields = slice.map(cmd => {
    const lv = levelOf(cmd);
    return {
      name: `${lv.emoji} ${prefix}${cmd.name}`,
      value: `\`${usageLine(prefix, cmd)}\`\n${truncate(cmd.description, 160)}`,
    };
  });
  const embed = ui.card({
    color: ui.COLORS.accent,
    author: { name: FOOTER, iconURL: avatarOf(botUser) },
    title: `${cat.emoji} ${cat.label}`,
    description: `${cat.description}\n\n\`${prefix}help <commande>\` pour la fiche détaillée d'une commande.`,
    fields,
    footer: `${ui.BRAND} • ${cat.label} • page ${current + 1}/${total}`,
  });
  return {
    embeds: [embed],
    components: [selectRow(ownerId, cat.key), navRow(ownerId, cat.key, current, total), actionsRow(ownerId)],
  };
}

function commandPayload(reg, prefix, botUser, ownerId, cmd) {
  const cat = catOf(cmd.category);
  const lv = levelOf(cmd);
  const list = reg.byCategory.get(cmd.category) || [cmd];
  const idx = list.indexOf(cmd);
  const prev = list[(idx - 1 + list.length) % list.length];
  const next = list[(idx + 1) % list.length];
  const single = list.length <= 1;
  const parts = [cmd.description, "", "**Utilisation**", "```", usageLine(prefix, cmd), "```"];
  if (cmd.examples && cmd.examples.length) {
    parts.push("", "**Exemples**", ...cmd.examples.map(e => "`" + ex(prefix, e) + "`"));
  }
  const fields = [
    { name: "Catégorie", value: `${cat.emoji} ${cat.label}`, inline: true },
    { name: "Accès", value: `${lv.emoji} ${lv.label}`, inline: true },
  ];
  if (cmd.aliases && cmd.aliases.length) {
    fields.push({ name: "Alias", value: cmd.aliases.map(a => `\`${prefix}${a}\``).join(" · "), inline: true });
  }
  const embed = ui.card({
    color: ui.COLORS.accent,
    author: { name: FOOTER, iconURL: avatarOf(botUser) },
    title: `${lv.emoji} ${prefix}${cmd.name}`,
    description: parts.join("\n"),
    fields,
    footer: `${ui.BRAND} • ${prefix}help ${cmd.name}`,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(single ? `help:noop:${ownerId}:cprev` : `help:cmd:${ownerId}:${prev.name}`).setLabel("Précédent").setEmoji("◀️").setStyle(ButtonStyle.Secondary).setDisabled(single),
    new ButtonBuilder().setCustomId(`help:home:${ownerId}`).setLabel("Aide").setEmoji("🏠").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(single ? `help:noop:${ownerId}:cnext` : `help:cmd:${ownerId}:${next.name}`).setLabel("Suivant").setEmoji("▶️").setStyle(ButtonStyle.Secondary).setDisabled(single),
  );
  return { embeds: [embed], components: [row] };
}

function helpAllPayload(reg, prefix, botUser, ownerId, isStaffViewer) {
  const visible = reg.commands.filter(c => isStaffViewer || c.level === "public");
  const fields = [];
  for (const cat of CATEGORIES) {
    const list = visible.filter(c => c.category === cat.key);
    if (!list.length) continue;
    const entries = list.map(cmd => `\`${prefix}${cmd.name}\` — ${truncate(cmd.description, 90)}`);
    const chunks = [];
    let cur = "";
    for (const line of entries) {
      const candidate = cur ? cur + "\n" + line : line;
      if (candidate.length > 1000 && cur) {
        chunks.push(cur);
        cur = line;
      } else {
        cur = candidate;
      }
    }
    if (cur) chunks.push(cur);
    chunks.forEach((value, i) => {
      fields.push({
        name: chunks.length > 1 ? `${cat.emoji} ${cat.label} (${i + 1}/${chunks.length})` : `${cat.emoji} ${cat.label}`,
        value,
      });
    });
  }
  const embed = ui.card({
    color: ui.COLORS.accent,
    author: { name: FOOTER, iconURL: avatarOf(botUser) },
    title: "📋 Toutes les commandes",
    description: isStaffViewer
      ? `Toutes les commandes du bot, préfixe \`${prefix}\`. Tape \`${prefix}help <commande>\` pour la fiche détaillée.`
      : `Commandes publiques, préfixe \`${prefix}\`. Tape \`${prefix}help <commande>\` pour la fiche détaillée.`,
    fields,
    footer: `${ui.BRAND} • ${visible.length} commande(s)`,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`help:home:${ownerId}`).setLabel("Accueil").setEmoji("🏠").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`help:close:${ownerId}`).setLabel("Fermer").setEmoji("✖️").setStyle(ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [row] };
}

module.exports = {
  CATEGORIES,
  LEVELS,
  PAGE_SIZE,
  catOf,
  levelOf,
  usageLine,
  homePayload,
  categoryPayload,
  commandPayload,
  helpAllPayload,
};
