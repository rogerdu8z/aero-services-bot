// Bannières des panneaux (tickets, vérification, menus de rôles) et mise à jour des panneaux déjà publiés.
const store = require("../core/store");
const cards = require("./cards");

const KINDS = { tickets: "tickets", verification: "vérification", roles: "menus de rôles" };

// Ajoute la bannière choisie à un panneau. Réglage : null, "auto", "image" (gardée par le bot) ou un lien.
async function decorate(guild, kind, payload) {
  const mode = store.guild(guild.id).banners[kind], embed = payload.embeds[0];
  if (!mode) return payload;
  if (mode !== "auto" && mode !== "image") { embed.setImage(mode); return payload; }
  const data = mode === "auto" ? await cards.banner(guild, embed.data.title) : store.media.get(guild.id, kind);
  if (!data) return payload;
  const name = mode === "auto" ? "banniere.png" : "banniere.webp";
  embed.setImage(`attachment://${name}`);
  if (mode === "auto") embed.setThumbnail(null); // l'icône du serveur est déjà dans l'image
  return { ...payload, files: [{ attachment: data, name }] };
}

// Redessine les panneaux publiés. Renvoie combien ont été mis à jour.
async function refreshPanels(guild, only) {
  const cfg = store.guild(guild.id), jobs = [];
  if (cfg.tickets.message) jobs.push(["tickets", cfg.tickets.channel, cfg.tickets.message, () => require("./tickets").panel(guild)]);
  if (cfg.verify.message) jobs.push(["verification", cfg.verify.channel, cfg.verify.message, () => require("./welcome").verifyPanel(guild)]);
  for (const [id, m] of Object.entries(cfg.rolemenus)) if (m.channel) jobs.push(["roles", m.channel, id, () => require("./community").rolemenuMsg(guild, m)]);
  let n = 0;
  for (const [kind, channel, id, make] of jobs) {
    if (only && kind !== only) continue;
    const msg = await guild.channels.cache.get(channel)?.messages.fetch(id).catch(() => null);
    if (msg && await decorate(guild, kind, make()).then(p => msg.edit({ attachments: [], ...p })).then(() => true, e => (console.warn("[panneau]", e.message), false))) n++;
  }
  return n;
}

module.exports = { KINDS, decorate, refreshPanels };
