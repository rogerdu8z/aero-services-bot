// Point d'entrée du bot. Lancement : npm start
const fs = require("fs");
const path = require("path");

for (const file of [".env", "env.txt"]) {
  try {
    for (const line of fs.readFileSync(path.join(__dirname, file), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    break;
  } catch {}
}

const { Client, GatewayIntentBits: I, Partials, Events, Options } = require("discord.js");
const store = require("./src/core/store");

function createClient() {
  const client = new Client({
    intents: [I.Guilds, I.GuildMembers, I.GuildModeration, I.GuildMessages, I.MessageContent, I.GuildMessageReactions, I.GuildVoiceStates, I.GuildInvites, I.GuildExpressions],
    partials: [Partials.Message, Partials.Reaction, Partials.GuildMember, Partials.Channel],
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 100 }),
    allowedMentions: { parse: [], repliedUser: false },
  });
  const registry = require("./src/core/registry");
  const handler = require("./src/core/handler");
  const security = require("./src/features/security");
  const automod = require("./src/features/automod");
  const community = require("./src/features/community");
  const welcome = require("./src/features/welcome");
  const structure = require("./src/features/structure");
  const tickets = require("./src/features/tickets");
  const boost = require("./src/features/boost");
  const { applyPresence } = require("./src/commands/config");
  for (const f of [require("./src/features/logs"), security, automod, welcome, community, tickets, boost]) f.init(client);

  client.on(Events.MessageCreate, async m => {
    try {
      if (!m.guild || m.author.bot || m.webhookId || m.system) return;
      if (!m.member) await m.guild.members.fetch(m.author.id).catch(() => null);
      if (await security.onEveryone(m)) return;
      if (await automod.onMessage(m)) return;
      if (!await handler.onMessage(m)) await community.onMessage(m);
    } catch (e) { console.error("[message]", e); }
  });
  client.on(Events.InteractionCreate, i => handler.onInteraction(i).catch(e => console.error("[interaction]", e)));

  const prepare = async guild => {
    store.guild(guild.id);
    await guild.members.fetch().catch(e => console.warn(`[${guild.name}] membres :`, e.message));
    await welcome.cacheInvites(guild);
  };
  client.on(Events.GuildCreate, g => prepare(g));
  client.once(Events.ClientReady, async () => {
    applyPresence(client);
    await client.application.fetch().catch(() => {});
    // Tout passe par le préfixe : on efface les commandes slash que l'ancien bot aurait enregistrées.
    await client.application.commands.set([]).catch(() => {});
    for (const g of client.guilds.cache.values()) { await prepare(g); await g.commands.set([]).catch(() => {}); }
    community.start(client);
    setInterval(() => structure.autoBackup(client).catch(e => console.error("[sauvegarde]", e)), 600e3).unref();
    if (store.remote.enabled) setInterval(() => { store.flush(); store.remote.push(); }, 600e3).unref();
    console.log(`✅ ${client.user.tag} en ligne · ${registry.commands.length} commandes · ${client.guilds.cache.size} serveur(s)`);
  });
  client.on(Events.Error, e => console.error("[discord]", e.message));
  return client;
}

async function main() {
  if (!process.env.DISCORD_TOKEN) { console.error("❌ DISCORD_TOKEN manquant. Copie .env.example en .env et colle ton token."); process.exit(1); }
  await store.remote.hydrate();
  const client = createClient();
  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; store.flush(); await store.remote.push(); await client.destroy(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  process.on("unhandledRejection", e => console.error("[promesse]", e));
  process.on("exit", () => store.flush());
  // Certains hébergeurs exigent un port ouvert.
  if (process.env.PORT) require("http").createServer((_, r) => r.end("Bot en ligne")).listen(process.env.PORT);
  await client.login(process.env.DISCORD_TOKEN).catch(e => {
    console.error("❌ Connexion impossible :", e.message);
    if (/disallowed intents/i.test(e.message)) console.error("➜ Active « Server Members Intent » et « Message Content Intent » : discord.com/developers/applications → ton bot → Bot → Privileged Gateway Intents.");
    process.exit(1);
  });
}

if (require.main === module) main().catch(e => { console.error("❌ Démarrage impossible :", e.message); process.exit(1); });
module.exports = { createClient };
