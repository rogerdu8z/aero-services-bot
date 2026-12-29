// Thèmes visuels : couleur des embeds, emojis des titres, et dégradé des images générées.
const set = (hi, ticket, lock, gift, shield, idea, roles) => ({ "👋": hi, "🎫": ticket, "🔐": lock, "🎁": gift, "🛡️": shield, "💡": idea, "🎭": roles });

const THEMES = {
  classique: { emoji: "🔵", name: "Classique", desc: "Les couleurs de Discord", color: 0x5865f2, bg: ["#1e1f2e", "#3b3f8f"], accent: "#7b87ff", text: "#ffffff", icons: {} },
  sombre: { emoji: "⚫", name: "Sombre", desc: "Sobre, noir et gris", color: 0x4e5058, bg: ["#0e0f11", "#2b2d31"], accent: "#d0d3d8", text: "#ffffff", icons: set("🌑", "✉️", "🗝️", "🎲", "⚙️", "🔎", "🏷️") },
  neon: { emoji: "⚡", name: "Néon", desc: "Violet et cyan électriques", color: 0x00e5ff, bg: ["#12002f", "#6a00b8"], accent: "#00e5ff", text: "#ffffff", icons: set("⚡", "🎟️", "🔮", "💥", "🔰", "✨", "🌀") },
  pastel: { emoji: "🌸", name: "Pastel", desc: "Rose et lilas tout doux", color: 0xffb3d9, bg: ["#ffd9ec", "#d9d2ff"], accent: "#e0569b", text: "#4a2b52", icons: set("🌸", "💌", "🎀", "🧁", "🦋", "🌼", "🍬") },
  gaming: { emoji: "🎮", name: "Gaming", desc: "Noir et vert manette", color: 0x39d353, bg: ["#07130c", "#12653a"], accent: "#39ff88", text: "#ffffff", icons: set("🎮", "🕹️", "🔑", "🏆", "🛡️", "🧠", "👾") },
  ocean: { emoji: "🌊", name: "Océan", desc: "Bleus profonds", color: 0x1ca9e6, bg: ["#04202f", "#0b6e99"], accent: "#5fe0ff", text: "#ffffff", icons: set("🌊", "🐚", "⚓", "🐠", "🔱", "🐬", "🐙") },
  luxe: { emoji: "👑", name: "Luxe", desc: "Noir et or", color: 0xd4af37, bg: ["#0d0b07", "#3a2f14"], accent: "#f0cd62", text: "#ffffff", icons: set("👑", "📜", "🗝️", "💎", "⚜️", "🕯️", "💍") },
  sunset: { emoji: "🌅", name: "Coucher de soleil", desc: "Orange et rose", color: 0xff7a45, bg: ["#3a0f3d", "#d9512c"], accent: "#ffc857", text: "#ffffff", icons: set("🌅", "🎟️", "🔥", "🍹", "☀️", "🌴", "🎨") },
};

const themeOf = cfg => (cfg.theme === "perso" && cfg.customTheme) || THEMES[cfg.theme] || THEMES.classique;
// Texte clair ou foncé selon la luminosité du fond.
const readable = (...bg) => { const l = bg.map(h => [1, 3, 5].reduce((s, i, n) => s + parseInt(h.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0)); return l.reduce((a, b) => a + b) / l.length > 150 ? "#2b2338" : "#ffffff"; };
// Une couleur choisie avec +couleur passe devant celle du thème.
const accentOf = cfg => { const t = themeOf(cfg); return cfg.color === t.color ? t.accent : "#" + cfg.color.toString(16).padStart(6, "0"); };
function themed(cfg, title) {
  const first = title.split(" ", 1)[0], icon = themeOf(cfg).icons[first];
  return icon ? icon + title.slice(first.length) : title;
}

module.exports = { THEMES, themeOf, accentOf, readable, themed };
