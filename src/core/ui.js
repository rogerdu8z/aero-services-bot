// Thème visuel : tous les messages du bot passent par ici, pour un rendu homogène.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, LabelBuilder } = require("discord.js");
const store = require("./store");
const { truncate } = require("./util");
const { themed } = require("./themes");

const C = { ok: 0x57f287, error: 0xed4245, warn: 0xfee75c, mod: 0xf0883e, raid: 0xff3b5c, info: 0x5dade2, grey: 0x4e5058 };

// Embed de base. `fields` accepte des tuples [nom, valeur, inline=true].
function card(guild, { color, title, desc, fields, thumb, image, author, footer, time = true, url } = {}) {
  const e = new EmbedBuilder().setColor(color ?? (guild ? store.guild(guild.id).color : 0x5865f2));
  if (title) e.setTitle(truncate(guild ? themed(store.guild(guild.id), title) : title, 256));
  if (url) e.setURL(url);
  if (desc) e.setDescription(truncate(Array.isArray(desc) ? desc.filter(x => x !== null && x !== undefined).join("\n") : desc, 4096));
  const list = (fields || []).filter(Boolean).slice(0, 25).map(f => Array.isArray(f) ? { name: f[0], value: f[1], inline: f[2] ?? true } : f)
    .map(f => ({ name: truncate(f.name, 256) || "\u200b", value: truncate(f.value, 1024) || "—", inline: !!f.inline }));
  if (list.length) e.addFields(list);
  if (thumb) e.setThumbnail(thumb);
  if (image) e.setImage(image);
  if (author) e.setAuthor(typeof author === "string" ? { name: truncate(author, 256) } : { ...author, name: truncate(author.name, 256) });
  if (guild || footer) {
    const text = [guild?.name, footer].filter(Boolean).join("  •  ");
    const icon = guild?.iconURL?.({ size: 64 });
    e.setFooter({ text: truncate(text, 2048), ...(icon ? { iconURL: icon } : {}) });
  }
  if (time) e.setTimestamp();
  return e;
}

const ok = (g, text) => card(g, { color: C.ok, desc: `✅  ${text}`, time: false });
const err = (g, text) => card(g, { color: C.error, desc: `❌  ${text}`, time: false });
const warn = (g, text) => card(g, { color: C.warn, desc: `⚠️  ${text}`, time: false });
const quote = lines => lines.filter(Boolean).map(l => `> ${l}`).join("\n");

const STYLE = { blue: ButtonStyle.Primary, grey: ButtonStyle.Secondary, green: ButtonStyle.Success, red: ButtonStyle.Danger };
function button(id, label, style = "grey", emoji, disabled = false) {
  const b = new ButtonBuilder().setCustomId(id).setStyle(STYLE[style]).setDisabled(disabled);
  if (label) b.setLabel(truncate(label, 80));
  if (emoji) b.setEmoji(emoji);
  return b;
}
const link = (url, label, emoji) => { const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label); if (emoji) b.setEmoji(emoji); return b; };
const row = (...items) => new ActionRowBuilder().addComponents(...items.flat());
function select(id, placeholder, options, { min = 1, max = 1 } = {}) {
  return new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(truncate(placeholder, 150)).setMinValues(min).setMaxValues(Math.min(max, options.length))
    .addOptions(options.slice(0, 25).map(o => ({ label: truncate(o.label, 100), value: String(o.value), ...(o.desc ? { description: truncate(o.desc, 100) } : {}), ...(o.emoji ? { emoji: o.emoji } : {}), ...(o.def ? { default: true } : {}) })));
}
// inputs : { id, label, value, long, required, max, placeholder }
function modal(id, title, inputs) {
  const m = new ModalBuilder().setCustomId(id).setTitle(truncate(title, 45));
  m.addLabelComponents(...inputs.map(i => {
    const t = new TextInputBuilder().setCustomId(i.id).setStyle(i.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(i.required ?? false).setMaxLength(i.max || (i.long ? 4000 : 256));
    if (i.value) t.setValue(truncate(i.value, i.max || (i.long ? 4000 : 256)));
    if (i.placeholder) t.setPlaceholder(truncate(i.placeholder, 100));
    return new LabelBuilder().setLabel(truncate(i.label, 45)).setTextInputComponent(t);
  }));
  return m;
}

module.exports = { C, card, ok, err, warn, quote, button, link, row, select, modal };
