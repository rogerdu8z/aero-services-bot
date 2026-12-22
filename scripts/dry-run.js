// Validation hors connexion : registre des commandes +, aide, parseurs.
const assert = require("node:assert/strict");
const registry = require("../commands");
const help = require("../help");
const ui = require("../ui");
const { tokenize, parseDuration, fmtDuration, calc, truncate } = require("../util");

const botUser = { displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
const prefix = "+";
const ownerId = "123456789012345678";

// 1) Registre : noms uniques, catégories, niveaux, descriptions, commandes attendues.
const required = [
  "annonce", "mise-a-jour", "stock", "stats", "say",
  "claim", "ajouter", "retirer", "rename", "fermer",
  "avertir", "avertissements", "sanctions", "effacer-avertissements", "timeout", "untimeout",
  "kick", "ban", "unban", "banlist", "purge", "snipe", "lock", "unlock", "hide", "unhide",
  "slowmode", "addrole", "delrole", "nick", "automod",
  "help", "helpall", "ping", "serveur", "user", "member", "avatar", "banner", "calc",
  "prefix",
];
const names = registry.commands.map(c => c.name);
assert.equal(new Set(names).size, names.length, "Noms de commandes uniques");
for (const name of required) assert.ok(names.includes(name), "Commande manquante : " + name);
for (const [alias, cmd] of registry.byName) {
  if (alias !== cmd.name) assert.ok(!names.includes(alias), "Alias en collision avec une commande : " + alias);
}
assert.equal(registry.resolve("+warn")?.name, "avertir");
assert.equal(registry.resolve("CLEAR")?.name, "purge");
assert.equal(registry.resolve("inconnue"), null);
assert.ok(registry.suggest("avertirr").some(c => c.name === "avertir"), "Suggestion de faute de frappe");
for (const cmd of registry.commands) {
  assert.ok(cmd.description && cmd.description.length > 5, "Description : " + cmd.name);
  assert.ok(["public", "staff", "owner"].includes(cmd.level), "Niveau : " + cmd.name);
  assert.ok(help.CATEGORIES.some(c => c.key === cmd.category), "Catégorie : " + cmd.name);
}

// 2) Parseurs.
assert.deepEqual(tokenize("avertir @Jean spam ici"), ["avertir", "@Jean", "spam", "ici"]);
assert.deepEqual(tokenize('annonce "Mise à jour" | Le nouveau launcher'), ["annonce", "Mise à jour", "|", "Le", "nouveau", "launcher"]);
assert.deepEqual(tokenize("annonce Nouveautés d'été | super"), ["annonce", "Nouveautés", "d'été", "|", "super"]);
assert.equal(parseDuration("10m"), 600000);
assert.equal(parseDuration("1h30m"), 5400000);
assert.equal(parseDuration("7j"), 7 * 86400000);
assert.equal(parseDuration("30", { defaultUnit: "m" }), 1800000);
assert.equal(parseDuration("30", { defaultUnit: "s" }), 30000);
assert.equal(parseDuration("abc"), null);
assert.equal(parseDuration("1h30"), null);
assert.equal(fmtDuration(5400000), "1h 30m");
assert.equal(fmtDuration(0), "0s");
assert.equal(calc("2*(3+4)"), 14);
assert.equal(calc("2^3+1"), 9);
assert.equal(calc("-5 + 10/2"), 0);
assert.throws(() => calc("process.exit()"));
assert.throws(() => calc("1/0"));
assert.equal(truncate("abcdef", 4), "abc…");

// 3) Rendu de l'aide : limites Discord (embed, fields, components, customId <= 100).
const checkPayload = (label, payload) => {
  assert.ok(payload.embeds?.length >= 1 && payload.embeds.length <= 10, label + " : embeds");
  const json = JSON.parse(JSON.stringify(payload.embeds[0].toJSON ? payload.embeds[0].toJSON() : payload.embeds[0]));
  assert.ok((json.title || "").length <= 256, label + " : titre");
  assert.ok((json.description || "").length <= 4096, label + " : description");
  assert.ok((json.fields || []).length <= 25, label + " : fields count");
  for (const f of json.fields || []) {
    assert.ok(f.name.length <= 256 && f.value.length <= 1024, label + " : field " + f.name);
    assert.ok(f.value.length > 0, label + " : field vide " + f.name);
  }
  const rows = payload.components || [];
  assert.ok(rows.length <= 5, label + " : lignes de composants");
  const seenIds = new Set();
  for (const row of rows) {
    const comps = row.toJSON ? row.toJSON().components : row.components;
    assert.ok(comps.length >= 1 && comps.length <= 5, label + " : composants par ligne");
    for (const c of comps) {
      assert.ok(c.custom_id && c.custom_id.length <= 100, label + " : customId trop long " + c.custom_id);
      assert.ok(c.custom_id.startsWith("help:"), label + " : customId préfixe help:");
      assert.ok(!seenIds.has(c.custom_id), label + " : customId dupliqué " + c.custom_id);
      seenIds.add(c.custom_id);
    }
  }
  return json;
};

const home = checkPayload("home", help.homePayload(registry, prefix, botUser, ownerId));
assert.match(home.title, /Aide/);
for (const cat of help.CATEGORIES) {
  const count = registry.byCategory.get(cat.key).length;
  const pages = Math.max(1, Math.ceil(count / help.PAGE_SIZE));
  for (let p = 0; p < pages; p++) {
    const payload = help.categoryPayload(registry, prefix, botUser, ownerId, cat.key, p);
    const json = checkPayload("cat:" + cat.key + ":" + p, payload);
    assert.ok(json.footer.text.includes("page " + (p + 1) + "/" + pages), "footer pagination " + cat.key);
    const select = payload.components[0].toJSON().components[0];
    assert.equal(select.options.find(o => o.default)?.value, cat.key, "catégorie sélectionnée " + cat.key);
  }
}
for (const cmd of registry.commands) {
  const payload = help.commandPayload(registry, prefix, botUser, ownerId, cmd);
  const json = checkPayload("cmd:" + cmd.name, payload);
  assert.ok(json.description.includes(prefix + cmd.name), "fiche contient l'usage : " + cmd.name);
  assert.ok(json.fields.some(f => f.name === "Catégorie"), "fiche catégorie : " + cmd.name);
}
const allStaff = checkPayload("helpall staff", help.helpAllPayload(registry, prefix, botUser, ownerId, true));
assert.ok(allStaff.fields.some(f => f.name.includes("Modération")), "helpall staff inclut Modération");
const allPublic = checkPayload("helpall public", help.helpAllPayload(registry, prefix, botUser, ownerId, false));
assert.ok(!allPublic.fields.some(f => f.name.includes("Modération")), "helpall public exclut Modération");
assert.ok(allPublic.fields.some(f => f.name.includes("Informations")), "helpall public inclut Informations");

// 4) Thème : embeds valides.
const sample = ui.success("Titre", "Desc", [{ name: "A", value: "B", inline: true }]).toJSON();
assert.ok(sample.title.startsWith("✅") && sample.color === ui.COLORS.success);
assert.ok(ui.error("Titre", "Desc").toJSON().title.startsWith("❌"));

// 5) Fiches cheats (salons dédiés) : données complètes + limites Discord.
const { CHEATS, PRICE_UNITS, priceSummary, cheatEmbed } = require("../cheats");
assert.ok(CHEATS.length >= 2, "au moins deux cheats");
assert.equal(new Set(CHEATS.map(c => c.key)).size, CHEATS.length, "clés de cheats uniques");
assert.equal(new Set(CHEATS.map(c => c.channel)).size, CHEATS.length, "salons de cheats uniques");
for (const cheat of CHEATS) {
  assert.match(cheat.channel, /^[a-z0-9-]{2,98}$/, "nom de salon valide : " + cheat.channel);
  assert.ok(cheat.title && cheat.emoji && cheat.topic && cheat.tagline && cheat.label, "fiche complète : " + cheat.key);
  assert.ok(cheat.features.length >= 2, "fonctionnalités : " + cheat.key);
  for (const unit of PRICE_UNITS) assert.ok(cheat.prices[unit], `prix ${unit} : ${cheat.key}`);
  assert.ok(priceSummary(cheat).includes(cheat.prices[PRICE_UNITS[0]]), "résumé des prix : " + cheat.key);
  const json = cheatEmbed(cheat, { ticketPanelId: "123456789012345678", iconURL: botUser.displayAvatarURL() }).toJSON();
  assert.ok(json.title.length <= 256 && json.description.length <= 4096, "titre/description : " + cheat.key);
  assert.ok(json.fields.length <= 25, "fields : " + cheat.key);
  let total = (json.title || "").length + (json.description || "").length + (json.footer?.text || "").length + (json.author?.name || "").length;
  for (const f of json.fields) {
    assert.ok(f.name.length <= 256 && f.value.length > 0 && f.value.length <= 1024, "field : " + cheat.key + " / " + f.name);
    total += f.name.length + f.value.length;
  }
  assert.ok(total <= 6000, "total embed <= 6000 : " + cheat.key + " (" + total + ")");
  assert.ok(json.fields.some(f => f.name === "💎 Tarifs" && PRICE_UNITS.every(u => f.value.includes(cheat.prices[u]))), "tarifs dans l'embed : " + cheat.key);
  assert.ok(json.fields.some(f => f.name === "🛒 Commander" && f.value.includes("123456789012345678")), "commande dans l'embed : " + cheat.key);
  assert.ok(!/undefined|\[object/.test(JSON.stringify(json)), "pas de valeur undefined : " + cheat.key);
}

console.log(`Dry run OK : ${registry.commands.length} commandes +, ${registry.byName.size} noms/alias, ${CHEATS.length} fiches cheats, aide et parseurs validés.`);
