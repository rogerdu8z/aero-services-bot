const assert = require("node:assert/strict");
const { buildSlashCommands } = require("../slash-commands");
require("../moderation");

const commands = buildSlashCommands();
const names = commands.map(command => command.name);
const required = [
  "annonce", "ajouter", "fermer", "stock", "stats",
  "avertir", "avertissements", "effacer-avertissements", "timeout", "untimeout",
  "kick", "ban", "purge", "lock", "unlock", "slowmode", "automod",
  "aide", "serveur", "userinfo", "avatar",
];

assert.equal(new Set(names).size, names.length, "Les noms de commandes doivent être uniques.");
for (const name of required) assert.ok(names.includes(name), `Commande manquante : ${name}`);
for (const command of commands) {
  assert.ok(command.description, `Description manquante : ${command.name}`);
  assert.doesNotThrow(() => JSON.stringify(command), `Commande non sérialisable : ${command.name}`);
}

console.log(`Dry run OK : ${commands.length} commandes slash construites, noms uniques et schémas sérialisables.`);
