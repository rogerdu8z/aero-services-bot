// Aero Services — fiches des cheats : salons dédiés, fonctionnalités et tarifs.
// Pour ajouter un cheat : dupliquer une entrée, mettre un `key` / `channel` unique (le salon sera créé au démarrage).
const { COLORS, BRAND, card } = require("./ui");

const PRICE_UNITS = ["1 jour", "1 semaine", "1 mois", "À vie"];

const CHEATS = [
  {
    key: "minecraft",
    short: "AeroMinecraft",
    emoji: "🧱",
    channel: "aero-client-minecraft",
    title: "Aero Client — Minecraft 1.8.9",
    label: "Aero Client — Minecraft",
    game: "Minecraft 1.8.9 · Lunar Client",
    topic: "🧱 Aero Client — Minecraft : fonctionnalités, tarifs et commande",
    aliases: ["minecraft", "mc", "aerominecraft", "aeroclientminecraft", "aero mc"],
    tagline:
      "Le client **Aero Client** pour Minecraft, compatible **Lunar Client 1.8.9** sous Windows.\n" +
      "Le launcher détecte le jeu, injecte le module et ouvre le menu des modules.",
    features: [
      {
        name: "⚙️ Autoclicker",
        value:
          "• Cadence de **1 à 20 CPS** (min / max réglables)\n" +
          "• Clics aléatoires pour un rythme naturel\n" +
          "• Maintenir le clic gauche\n" +
          "• Armes uniquement\n" +
          "• Éviter les blocs · casser les blocs",
      },
      {
        name: "🎯 Aim Assist",
        value:
          "• Vitesse de visée réglable (5 à 180 °/s)\n" +
          "• Champ de vision (5 à 120°)\n" +
          "• Distance maximale jusqu'à 6 blocs\n" +
          "• Cibles visibles uniquement\n" +
          "• Visée verticale optionnelle\n" +
          "• Actif seulement clic gauche maintenu (option)",
      },
      {
        name: "🎛️ Confort",
        value:
          "• Launcher dédié : détection de Lunar Client 1.8.9 et diagnostic de connexion\n" +
          "• Raccourcis clavier / souris configurables pour chaque module\n" +
          "• Thèmes et palettes de couleurs\n" +
          "• Déchargement propre du module à la fermeture",
      },
    ],
    prices: { "1 jour": "2 €", "1 semaine": "5 €", "1 mois": "10 €", "À vie": "25 €" },
  },
  {
    key: "sds",
    short: "AeroSDS",
    emoji: "⚔️",
    channel: "aeroclient-sds-origin",
    title: "AeroClient — The Seven Deadly Sins: Origin",
    label: "AeroClient — The Seven Deadly Sins: Origin",
    game: "The Seven Deadly Sins: Origin",
    topic: "⚔️ AeroClient — The Seven Deadly Sins: Origin : fonctionnalités, tarifs et commande",
    aliases: ["sds", "sdsorigin", "aerosds", "aeroclient", "aeroclientsds", "origin", "seven", "thesevendeadlyssinsorigin"],
    tagline:
      "Cheat **externe** pour **The Seven Deadly Sins: Origin** : aucune injection dans le jeu.\n" +
      "Lecture mémoire via le driver kernel maison **RbShield**, overlay D3D11 et menu ImGui en français.",
    features: [
      {
        name: "👁️ ESP",
        value:
          "• Monstres, objets & ressources et autres joueurs\n" +
          "• Sous-catégories d'objets : coffres, livres, papillons, éclats Stella, champignons, fleurs, autres\n" +
          "• Boîtes, étiquettes, distance et snaplines (désactivées par défaut)\n" +
          "• Portée jusqu'à 250 m, filtres par catégorie\n" +
          "• Style réglable : largeur des boîtes, épaisseur des traits, taille du texte, fond des étiquettes\n" +
          "• Découpé sur la fenêtre du jeu (aucun débordement sur un second écran)",
      },
      {
        name: "⚔️ Kill Aura (PvE)",
        value:
          "• Cible uniquement les monstres, le plus proche dans un rayon de 10 m (3D)\n" +
          "• Alignement caméra + clics automatiques (70 ms par défaut)\n" +
          "• Réglages : rayon, dénivelé max, tolérance, intervalle de clic, pas souris, gain, échelle sensibilité, hauteur de visée\n" +
          "• Touche par défaut : **F2** (maintenir) ou toujours actif\n" +
          "• 100 % externe : uniquement des entrées souris, aucune écriture mémoire",
      },
      {
        name: "🎛️ Confort & discrétion",
        value:
          "• 100 % externe : aucune injection dans le jeu\n" +
          "• Lecture mémoire via le driver kernel maison **RbShield** (compatible XIGNCODE3 — charger le driver avant le jeu)\n" +
          "• Overlay D3D11 click-through, menu ImGui en français (`INSERT`), mode maître `F1`\n" +
          "• Launcher automatique : vérification du driver, attente du jeu, compte à rebours 5 s\n" +
          "• Configuration sauvegardée automatiquement (`aeroclient_config.json`)",
      },
    ],
    prices: { "1 jour": "3 €", "1 semaine": "6 €", "1 mois": "12 €", "À vie": "30 €" },
  },
];

const priceField = cheat => ({
  name: "💎 Tarifs",
  value: PRICE_UNITS.map(unit => `**${unit}** — ${cheat.prices[unit]}`).join("\n"),
  inline: false,
});

const priceSummary = cheat => PRICE_UNITS.map(unit => `${cheat.prices[unit]} / ${unit.toLowerCase()}`).join(" · ");

// Embed affiché dans le salon dédié au cheat.
function cheatEmbed(cheat, { ticketPanelId, iconURL } = {}) {
  const order = ticketPanelId
    ? `Ouvre un ticket dans <#${ticketPanelId}> → bouton **🛒 Commander**, puis indique la formule souhaitée.\nPaiement : **PayPal** · **Crypto (BTC · ETH · USDT · LTC)**.`
    : "Ouvre un ticket dans le salon **ouvrir-un-ticket** → bouton **🛒 Commander**, puis indique la formule souhaitée.\nPaiement : **PayPal** · **Crypto (BTC · ETH · USDT · LTC)**.";
  return card({
    color: COLORS.accent,
    author: iconURL ? { name: `${BRAND} • ${cheat.game}`, iconURL } : { name: `${BRAND} • ${cheat.game}` },
    title: `${cheat.emoji} ${cheat.title}`,
    description: cheat.tagline,
    fields: [
      ...cheat.features,
      priceField(cheat),
      { name: "🛒 Commander", value: order, inline: false },
    ],
    footer: `${BRAND} • ${cheat.short}`,
  });
}

module.exports = { CHEATS, PRICE_UNITS, priceField, priceSummary, cheatEmbed };
