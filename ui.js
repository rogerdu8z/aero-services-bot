// Aero Services — thème et helpers d'affichage (embeds, couleurs, formats).
const { EmbedBuilder } = require("discord.js");

const BRAND = "Aero Services";
const COLORS = {
  accent: 0x8ed8ff, // cyan wordmark AeroClient
  info: 0x8ed8ff,
  success: 0x2ecc71,
  warning: 0xf1c40f,
  error: 0xe74c3c,
  moderation: 0xe67e22,
  neutral: 0x2b2d31,
  blue: 0x3498db,
  purple: 0x9b59b6,
  gold: 0xf1c40f,
  green: 0x2ecc71,
  red: 0xe74c3c,
  orange: 0xe67e22,
  dark: 0x2b2d31,
};

function card({ color = COLORS.accent, title, description, fields, footer = BRAND, thumbnail, image, author, timestamp = true } = {}) {
  const e = new EmbedBuilder().setColor(color);
  if (title) e.setTitle(String(title).slice(0, 256));
  if (description) e.setDescription(String(description).slice(0, 4096));
  if (fields && fields.length) e.addFields(fields.slice(0, 25));
  if (footer) e.setFooter({ text: String(footer).slice(0, 2048) });
  if (thumbnail) e.setThumbnail(thumbnail);
  if (image) e.setImage(image);
  if (author) e.setAuthor(author);
  if (timestamp) e.setTimestamp();
  return e;
}

const success = (title, description, fields, extra = {}) =>
  card({ color: COLORS.success, title: "✅ " + title, description, fields, ...extra });
const error = (title, description, fields, extra = {}) =>
  card({ color: COLORS.error, title: "❌ " + title, description, fields, ...extra });
const info = (title, description, fields, extra = {}) =>
  card({ color: COLORS.info, title, description, fields, ...extra });
const warn = (title, description, fields, extra = {}) =>
  card({ color: COLORS.warning, title: "⚠️ " + title, description, fields, ...extra });
const moderation = (title, description, fields, extra = {}) =>
  card({ color: COLORS.moderation, title, description, fields, ...extra });

module.exports = { BRAND, COLORS, card, success, error, info, warn, moderation };
