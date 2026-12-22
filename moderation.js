// Aero Services — stockage de modération (avertissements, verrous, historique) + AutoMod.
const fs = require("fs");
const path = require("path");
const {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  PermissionFlagsBits: P,
} = require("discord.js");
const persist = require("./persist");

const DB_PATH = path.join(__dirname, "moderation.json");
const RULE_PREFIX = "Aero | ";
const MAX_ENTRIES = 500;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

function emptyStore() {
  return { warnings: {}, locks: {}, hides: {}, history: {} };
}

function normalizeStore(value) {
  return {
    warnings: isObj(value.warnings) ? value.warnings : {},
    locks: isObj(value.locks) ? value.locks : {},
    hides: isObj(value.hides) ? value.hides : {},
    history: isObj(value.history) ? value.history : {},
  };
}

function loadModerationStore() {
  try {
    const value = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    if (!isObj(value)) return emptyStore();
    // Migration de l'ancien format : les avertissements étaient stockés à la racine.
    if (isObj(value.warnings)) return normalizeStore(value);
    return { ...emptyStore(), warnings: value };
  } catch (error) {
    if (error.code !== "ENOENT") console.error("moderation.json:", error.message);
    return emptyStore();
  }
}

let moderationStore = loadModerationStore();

function reloadModerationStore() {
  moderationStore = loadModerationStore();
}

function saveModerationStore() {
  persist.save("moderation.json", JSON.stringify(moderationStore, null, 2));
}

const store = () => moderationStore;

function listFor(root, guildId, userId) {
  const byGuild = root[guildId];
  return Array.isArray(byGuild?.[userId]) ? byGuild[userId] : [];
}

function pushFor(root, guildId, userId, entry) {
  let byGuild = root[guildId];
  if (!byGuild) byGuild = root[guildId] = {};
  const list = Array.isArray(byGuild[userId]) ? byGuild[userId] : (byGuild[userId] = []);
  list.push(entry);
  if (list.length > MAX_ENTRIES) list.splice(0, list.length - MAX_ENTRIES);
  return list;
}

const warningsFor = (guildId, userId) => listFor(moderationStore.warnings, guildId, userId);
const historyFor = (guildId, userId) => listFor(moderationStore.history, guildId, userId);

function addWarning(guildId, userId, entry) {
  const list = pushFor(moderationStore.warnings, guildId, userId, entry);
  saveModerationStore();
  return list.length;
}

function clearWarnings(guildId, userId) {
  const count = warningsFor(guildId, userId).length;
  if (moderationStore.warnings[guildId]) delete moderationStore.warnings[guildId][userId];
  saveModerationStore();
  return count;
}

// Historique complet des sanctions (warn, timeout, kick, ban, unban…).
function recordSanction(guildId, userId, entry) {
  pushFor(moderationStore.history, guildId, userId, { timestamp: Date.now(), ...entry });
  saveModerationStore();
}

function clearHistory(guildId, userId) {
  const count = historyFor(guildId, userId).length;
  if (moderationStore.history[guildId]) delete moderationStore.history[guildId][userId];
  saveModerationStore();
  return count;
}

// --- Verrous de salon (+lock / +unlock) et masquage (+hide / +unhide) :
// mémorise l'état précédent de l'overwrite @everyone pour le restaurer.
function getChannelState(root, guildId, channelId) {
  const byGuild = root[guildId];
  const saved = !!byGuild && Object.prototype.hasOwnProperty.call(byGuild, channelId);
  return { saved, value: saved ? byGuild[channelId] : undefined };
}

function setChannelState(root, guildId, channelId, value) {
  let byGuild = root[guildId];
  if (!byGuild) byGuild = root[guildId] = {};
  byGuild[channelId] = value;
  saveModerationStore();
}

function deleteChannelState(root, guildId, channelId) {
  const byGuild = root[guildId];
  if (!byGuild) return;
  delete byGuild[channelId];
  if (!Object.keys(byGuild).length) delete root[guildId];
  saveModerationStore();
}

const getLock = (guildId, channelId) => getChannelState(moderationStore.locks, guildId, channelId);
const setLock = (guildId, channelId, value) => setChannelState(moderationStore.locks, guildId, channelId, value);
const deleteLock = (guildId, channelId) => deleteChannelState(moderationStore.locks, guildId, channelId);
const getHide = (guildId, channelId) => getChannelState(moderationStore.hides, guildId, channelId);
const setHide = (guildId, channelId, value) => setChannelState(moderationStore.hides, guildId, channelId, value);
const deleteHide = (guildId, channelId) => deleteChannelState(moderationStore.hides, guildId, channelId);

// --- AutoMod Discord : anti-spam, invitations, mentions excessives.
async function applyAutoMod(guild, botUserId, enabled, logChannelId, exemptRoleIds) {
  const manager = guild.autoModerationRules;
  const actions = customMessage => {
    const list = [{ type: AutoModerationActionType.BlockMessage, metadata: { customMessage } }];
    if (logChannelId) {
      list.push({ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: logChannelId } });
    }
    return list;
  };
  const definitions = [
    {
      name: RULE_PREFIX + "Anti-spam",
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Spam,
      actions: actions("Ton message a été bloqué par la protection anti-spam."),
      exemptRoles: exemptRoleIds,
    },
    {
      name: RULE_PREFIX + "Invitations Discord",
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: { keywordFilter: ["discord.gg/", "discord.com/invite/"] },
      actions: actions("Les invitations Discord ne sont pas autorisées ici."),
      exemptRoles: exemptRoleIds,
    },
    {
      name: RULE_PREFIX + "Mentions excessives",
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.MentionSpam,
      triggerMetadata: { mentionTotalLimit: 5, mentionRaidProtectionEnabled: true },
      actions: actions("Ton message a été bloqué car il contient trop de mentions."),
      exemptRoles: exemptRoleIds,
    },
  ];

  const existing = await manager.fetch();
  const conflict = definitions.find(definition => {
    const rule = existing.find(item => item.name === definition.name);
    return rule && rule.creatorId !== botUserId;
  });
  if (conflict) {
    const error = new Error(`Une règle AutoMod nommée « ${conflict.name} » appartient à un autre modérateur.`);
    error.code = "AUTOMOD_NAME_CONFLICT";
    throw error;
  }

  for (const definition of definitions) {
    const rule = existing.find(item => item.name === definition.name) || null;
    if (!enabled) {
      if (rule?.enabled) await rule.edit({ enabled: false, reason: "Protections Aero désactivées par le staff" });
      continue;
    }
    if (rule && rule.triggerType === definition.triggerType) {
      const { triggerType, ...editable } = definition;
      await rule.edit({ ...editable, enabled: true, reason: "Configuration des protections Aero" });
    } else {
      if (rule) await rule.delete("Remplacement de la règle Aero");
      await manager.create({ ...definition, enabled: true, reason: "Activation des protections Aero" });
    }
  }
}

const PERM_LABELS = {
  [P.ManageRoles]: "Gérer les rôles",
  [P.ManageNicknames]: "Gérer les pseudos",
  [P.ManageMessages]: "Gérer les messages",
  [P.KickMembers]: "Expulser des membres",
  [P.BanMembers]: "Bannir des membres",
  [P.ModerateMembers]: "Timeout des membres",
  [P.ManageChannels]: "Gérer les salons",
};

module.exports = {
  RULE_PREFIX,
  PERM_LABELS,
  reloadModerationStore,
  store,
  warningsFor,
  historyFor,
  addWarning,
  clearWarnings,
  recordSanction,
  clearHistory,
  getLock,
  setLock,
  deleteLock,
  getHide,
  setHide,
  deleteHide,
  applyAutoMod,
};
