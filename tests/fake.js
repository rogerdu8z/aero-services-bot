// Faux Discord en mémoire : le vrai discord.js tourne dessus, sans réseau ni token.
// Il refuse les messages invalides avec les mêmes limites que la vraie API.
const { DiscordAPIError, Collection } = require("discord.js");

let seq = 0n;
const snow = (age = 0) => String(((BigInt(Date.now() - age) - 1420070400000n) << 22n) + (seq = (seq + 1n) % 4096n));
const ALL = String((1n << 53n) - 1n), BASIC = String((1n << 10n) | (1n << 11n) | (1n << 16n) | (1n << 20n) | (1n << 6n) | (1n << 31n));

function invalid(body) {
  const bad = [];
  const len = (v, max, w) => { if (typeof v === "string" && v.length > max) bad.push(`${w} : ${v.length} > ${max}`); };
  len(body.content, 2000, "content");
  if ((body.embeds || []).length > 10) bad.push("plus de 10 embeds");
  let total = 0;
  for (const e of body.embeds || []) {
    len(e.title, 256, "titre"); len(e.description, 4096, "description"); len(e.footer?.text, 2048, "footer"); len(e.author?.name, 256, "auteur");
    if ((e.fields || []).length > 25) bad.push("plus de 25 champs");
    for (const f of e.fields || []) { len(f.name, 256, "nom de champ"); len(f.value, 1024, "valeur de champ"); if (!f.name || !f.value) bad.push("champ vide"); total += (f.name + f.value).length; }
    total += (e.title || "").length + (e.description || "").length + (e.footer?.text || "").length + (e.author?.name || "").length;
    if (!e.title && !e.description && !e.fields?.length && !e.image && !e.author && !e.thumbnail) bad.push("embed vide");
    if (/undefined|\[object |NaN|\bnull\b/.test(JSON.stringify([e.title, e.description, e.fields, e.footer?.text]).replace(/:null|,null|\[null/g, ""))) bad.push("texte cassé : " + JSON.stringify(e).slice(0, 300));
  }
  if (total > 6000) bad.push(`embeds : ${total} > 6000`);
  if ((body.components || []).length > 5) bad.push("plus de 5 rangées");
  const ids = new Set();
  for (const r of body.components || []) {
    if (!r.components?.length || r.components.length > 5) bad.push("rangée vide ou > 5");
    for (const c of r.components || []) {
      if (c.custom_id) { if (ids.has(c.custom_id)) bad.push("custom_id en double " + c.custom_id); ids.add(c.custom_id); len(c.custom_id, 100, "custom_id"); }
      if (c.type === 2) { if (!c.label && !c.emoji) bad.push("bouton sans texte"); len(c.label, 80, "bouton"); }
      if (c.type === 3) {
        if (!c.options.length || c.options.length > 25) bad.push("menu : options"); if (new Set(c.options.map(o => o.value)).size !== c.options.length) bad.push("menu : valeurs en double");
        if (c.max_values > c.options.length) bad.push("menu : max_values"); if (c.options.filter(o => o.default).length > (c.max_values ?? 1)) bad.push("menu : trop de valeurs par défaut");
        for (const o of c.options) { len(o.label, 100, "option"); len(o.description, 100, "option"); if (!o.label) bad.push("option vide"); }
      }
      if (c.type === 6 && (c.default_values || []).length > (c.max_values ?? 1)) bad.push("menu de rôles : trop de valeurs par défaut");
    }
  }
  return bad;
}

class Fake {
  constructor(client) {
    this.client = client; this.calls = []; this.sent = []; this.dms = []; this.errors = []; this.deny = new Set(); this.modals = [];
    const user = (name, o = {}) => ({ id: snow(o.age ?? 400 * 864e5), username: name, discriminator: "0", global_name: name[0].toUpperCase() + name.slice(1), avatar: null, bot: !!o.bot, public_flags: 0 });
    this.user = user; this.users = new Map(); this.members = new Map(); this.roles = new Map(); this.channels = new Map(); this.messages = new Map(); this.bans = new Map(); this.invites = new Map(); this.webhooks = new Map(); this.rules = new Map();
    this.gid = snow(800 * 864e5);
    this.addRole({ id: this.gid, name: "@everyone", permissions: BASIC, position: 0 });
    this.bot = this.member("superbot", { bot: true });
    this.botRole = this.addRole({ name: "SuperBot", permissions: ALL, position: 50, managed: true }); this.bot.roles.push(this.botRole.id);
    this.owner = this.member("proprio");
    this.roleOf = {};
    const role = (k, name, perms, position) => (this.roleOf[k] = this.addRole({ name, permissions: String(perms), position }));
    role("admin", "Admin", 8n, 40); role("mod", "Modérateur", (1n << 1n) | (1n << 2n) | (1n << 13n), 30); role("vip", "VIP Gold", 0n, 10); role("membre", "Membre", 0n, 5);
    this.admin = this.member("alice", { roles: ["admin"] }); this.mod = this.member("marc", { roles: ["mod"] }); this.bob = this.member("bob"); this.zoe = this.member("zoe"); this.jean = this.member("jean pierre");
    this.cat = this.addChannel({ name: "Discussion", type: 4 }); this.general = this.addChannel({ name: "général", type: 0, parent_id: this.cat.id }); this.other = this.addChannel({ name: "blabla", type: 0, parent_id: this.cat.id, topic: "Un sujet" });
    this.third = this.addChannel({ name: "divers", type: 0 }); this.fourth = this.addChannel({ name: "clips", type: 0 }); this.voice = this.addChannel({ name: "Vocal 1", type: 2, bitrate: 64000 }); this.voice2 = this.addChannel({ name: "Vocal 2", type: 2, bitrate: 64000 });
    this.shard = { id: 0, status: 0, ping: 42, checkReady() {}, send: p => this.gateway(p) };
    client.rest.request = o => this.request(o); client.ws.broadcast = () => {}; client.token = "x"; client.rest.setToken("x");
  }
  // ---- Données
  addRole(o) { const r = { id: snow(), name: "role", color: 0, colors: { primary_color: 0, secondary_color: null, tertiary_color: null }, hoist: false, position: 1, permissions: "0", managed: false, mentionable: false, flags: 0, ...o }; this.roles.set(r.id, r); return r; }
  addChannel(o) { const c = { id: snow(), guild_id: this.gid, type: 0, position: this.channels.size, permission_overwrites: [], nsfw: false, parent_id: null, topic: null, rate_limit_per_user: 0, ...o }; this.channels.set(c.id, c); return c; }
  member(name, o = {}) { const u = this.user(name, o); this.users.set(u.id, u); const m = { user: u, nick: null, roles: (o.roles || []).map(k => this.roleOf[k].id), joined_at: new Date(Date.now() - 100 * 864e5).toISOString(), deaf: false, mute: false, flags: 0, avatar: null, premium_since: null, communication_disabled_until: null, pending: false }; this.members.set(u.id, m); return m; }
  packet(t, d) { this.client.ws.handlePacket({ op: 0, t, d: structuredClone(d) }, this.shard); }
  guildData() { return { id: this.gid, name: "Serveur Test", icon: "a".repeat(32), owner_id: this.owner.user.id, verification_level: 1, mfa_level: 0, premium_tier: 0, premium_subscription_count: 3, features: [], emojis: [], stickers: [], roles: [...this.roles.values()], channels: [...this.channels.values()], members: [this.bot, this.owner], threads: [], voice_states: [], presences: [], member_count: this.members.size, large: false, unavailable: false, joined_at: new Date().toISOString(), preferred_locale: "fr", nsfw_level: 0, system_channel_flags: 0, default_message_notifications: 0, explicit_content_filter: 0 }; }
  gateway(p) { if (p.op === 8) setImmediate(() => { const q = p.d.query?.toLowerCase(), ids = [].concat(p.d.user_ids || []); const list = [...this.members.values()].filter(m => ids.length ? ids.includes(m.user.id) : !q || m.user.username.toLowerCase().startsWith(q)); this.packet("GUILD_MEMBERS_CHUNK", { guild_id: this.gid, members: list, chunk_index: 0, chunk_count: 1, nonce: p.d.nonce }); }); }
  async start() {
    this.client.ws.shards.set(0, this.shard); this.client.ws.status = 0;
    this.client.ws.handlePacket({ t: "READY", d: { user: this.bot.user, guilds: [], application: { id: this.bot.user.id, flags: 0 } } }, this.shard);
    this.packet("GUILD_CREATE", this.guildData());
    this.client.readyTimestamp = Date.now(); this.client.emit("clientReady", this.client);
    await this.idle(250);
    this.guild = this.client.guilds.cache.get(this.gid);
  }
  idle(ms = 60) { return new Promise(r => setTimeout(r, ms)); }
  // ---- API REST
  error(status, code, message, route, method) { return new DiscordAPIError({ code, message }, code, status, method, route, {}); }
  async request({ method, fullRoute, body, files, query }) {
    const b = body ? JSON.parse(JSON.stringify(body, (_, v) => typeof v === "bigint" ? String(v) : v)) : {};
    this.calls.push({ method, route: fullRoute, body: b });
    for (const d of this.deny) if (d.test(`${method} ${fullRoute}`)) throw this.error(403, 50013, "Missing Permissions", fullRoute, method);
    await new Promise(r => setImmediate(r));
    const p = fullRoute.split("/").slice(1), no = (code = 10008, m = "Unknown") => { throw this.error(404, code, m, fullRoute, method); };
    const later = (t, d) => setImmediate(() => this.packet(t, d));
    if (p[0] === "channels") {
      const id = p[1], c = this.channels.get(id) || this.dm?.get(id) || no(10003, "Unknown Channel");
      if (p[2] === "messages") {
        const list = this.messages.get(id) || this.messages.set(id, []).get(id);
        if (p[3] === "bulk-delete") { if (b.messages.length < 2 || b.messages.length > 100) throw this.error(400, 50016, "bulk 2-100", fullRoute, method); this.messages.set(id, list.filter(m => !b.messages.includes(m.id))); later("MESSAGE_DELETE_BULK", { ids: b.messages, channel_id: id, guild_id: this.gid }); return; }
        if (method === "POST" && !p[3]) return this.post(c, b, files);
        if (!p[3]) { const q = new URLSearchParams(query), before = q.get("before"); return [...list].reverse().filter(m => !before || BigInt(m.id) < BigInt(before)).slice(0, Number(q.get("limit") || 50)); }
        const m = list.find(x => x.id === p[3]) || no();
        if (p[4] === "reactions") return; if (p[4] === "threads") return { id: m.id, type: 11, guild_id: this.gid, parent_id: id, name: b.name, owner_id: this.bot.user.id, thread_metadata: { archived: false, auto_archive_duration: 60, archive_timestamp: new Date().toISOString(), locked: false } };
        if (method === "PATCH") { this.validate(b, fullRoute); Object.assign(m, b); this.sent.push({ edit: true, channel: id, ...m }); return m; }
        if (method === "DELETE") { this.messages.set(id, list.filter(x => x !== m)); later("MESSAGE_DELETE", { id: m.id, channel_id: id, guild_id: this.gid }); return; }
        return m;
      }
      if (p[2] === "permissions") { c.permission_overwrites = c.permission_overwrites.filter(o => o.id !== p[3]); if (method === "PUT") c.permission_overwrites.push({ id: p[3], type: b.type, allow: String(b.allow ?? 0), deny: String(b.deny ?? 0) }); this.packet("CHANNEL_UPDATE", c); return; }
      if (method === "PATCH") { Object.assign(c, b); this.packet("CHANNEL_UPDATE", c); return c; }
      if (method === "DELETE") { this.channels.delete(id); this.packet("CHANNEL_DELETE", c); return c; }
      return c;
    }
    if (p[0] === "guilds") {
      if (!p[2]) { if (method === "PATCH") return { ...this.guildData(), ...b }; return this.guildData(); }
      if (p[2] === "channels") { if (method === "PATCH") return; if (!b.name || b.name.length > 100) throw this.error(400, 50035, "Invalid name", fullRoute, method); const c = this.addChannel({ ...b, permission_overwrites: (b.permission_overwrites || []).map(o => ({ ...o, allow: String(o.allow ?? 0), deny: String(o.deny ?? 0) })) }); this.packet("CHANNEL_CREATE", c); return c; }
      if (p[2] === "roles") {
        if (method === "POST") { const r = this.addRole({ name: b.name, permissions: String(b.permissions ?? 0), hoist: !!b.hoist, mentionable: !!b.mentionable, colors: { primary_color: b.colors?.primary_color || 0, secondary_color: null, tertiary_color: null }, color: b.colors?.primary_color || 0 }); this.packet("GUILD_ROLE_CREATE", { guild_id: this.gid, role: r }); return r; }
        if (method === "PATCH" && !p[3]) { for (const x of body) { this.roles.get(x.id).position = x.position; this.packet("GUILD_ROLE_UPDATE", { guild_id: this.gid, role: this.roles.get(x.id) }); } return [...this.roles.values()]; }
        if (!p[3]) return [...this.roles.values()];
        const r = this.roles.get(p[3]) || no(10011, "Unknown Role");
        if (method === "PATCH") { if (b.permissions !== undefined && b.permissions !== null) r.permissions = String(b.permissions); if (b.name) r.name = b.name; this.packet("GUILD_ROLE_UPDATE", { guild_id: this.gid, role: r }); return r; }
        if (method === "DELETE") { this.dropRole(r.id); return; }
        return r;
      }
      if (p[2] === "members") {
        const m = this.members.get(p[3]) || no(10007, "Unknown Member");
        if (p[4] === "roles") { m.roles = m.roles.filter(r => r !== p[5]); if (method === "PUT") { if (!this.roles.has(p[5])) no(10011); m.roles.push(p[5]); } this.updateMember(m); return; }
        if (method === "PATCH") { if ("roles" in b) m.roles = b.roles; if ("nick" in b) m.nick = b.nick; if ("communication_disabled_until" in b) m.communication_disabled_until = b.communication_disabled_until; if ("channel_id" in b) this.move(m, b.channel_id); this.updateMember(m); return m; }
        if (method === "DELETE") { this.remove(m); return; }
        return m;
      }
      if (p[2] === "bans") {
        if (!p[3]) return [...this.bans.values()];
        if (method === "PUT") { const u = this.users.get(p[3]) || no(10013); this.bans.set(p[3], { user: u, reason: null }); if (this.members.has(p[3])) this.remove(this.members.get(p[3])); return; }
        if (!this.bans.has(p[3])) no(10026, "Unknown Ban");
        if (method === "DELETE") { this.bans.delete(p[3]); return; }
        return this.bans.get(p[3]);
      }
      if (p[2] === "invites") return [...this.invites.values()];
      if (p[2] === "webhooks") return [...this.webhooks.values()];
      if (p[2] === "audit-logs") return { audit_log_entries: [], users: [], webhooks: [], integrations: [], application_commands: [], guild_scheduled_events: [], auto_moderation_rules: [], threads: [] };
      if (p[2] === "auto-moderation") { if (method === "GET") return [...this.rules.values()]; const r = p[4] ? Object.assign(this.rules.get(p[4]), b) : { id: snow(), guild_id: this.gid, creator_id: this.bot.user.id, exempt_channels: [], ...b }; this.rules.set(r.id, r); return r; }
      if (p[2] === "emojis") return { id: snow(), name: b.name, animated: false, available: true, managed: false, roles: [] };
    }
    if (p[0] === "users") {
      if (p[1] === "@me") { if (p[2] === "channels") { (this.dm ||= new Map()); const c = { id: snow(), type: 1, recipients: [this.users.get(b.recipient_id)] }; this.dm.set(c.id, c); return c; } return { ...this.bot.user, ...(b.username ? { username: b.username } : {}) }; }
      return { ...(this.users.get(p[1]) || no(10013, "Unknown User")), banner: null };
    }
    if (p[0] === "webhooks") {
      if (p[2] && p[3] !== undefined || p.length > 2) {
        const it = this.interactions?.get(p[2]);
        if (method === "PATCH") { this.validate(b, fullRoute); if (it.message) { Object.assign(it.message, b); this.sent.push({ edit: true, channel: it.channel, ...it.message }); return it.message; } return (it.message = await this.post(this.channels.get(it.channel), b, files, it.ephemeral)); }
        if (method === "POST") return this.post(this.channels.get(it.channel), b, files, !!(b.flags & 64));
        if (method === "GET") return it.message;
      }
      if (method === "DELETE") { if (!this.webhooks.delete(p[1])) no(10015); return; }
    }
    if (p[0] === "interactions") {
      const it = this.interactions.get(p[2]); if (it.done) throw this.error(400, 40060, "Interaction already acknowledged", fullRoute, method); it.done = true;
      if (b.type === 9) { this.validateModal(b.data); this.modals.push(b.data); return; }
      if (b.type === 5) { it.ephemeral = !!(b.data?.flags & 64); return; }
      if (b.type === 4) { it.message = await this.post(this.channels.get(it.channel), b.data, files, !!(b.data.flags & 64)); return { interaction: { id: p[1], type: 3 }, resource: { type: 4, message: it.message } }; }
      if (b.type === 7) { this.validate(b.data, fullRoute); Object.assign(it.origin, b.data); this.sent.push({ edit: true, channel: it.channel, ...it.origin }); }
      if (b.type === 6 || b.type === 7) it.message = it.origin;
      return;
    }
    if (p[0] === "applications") { if (/commands/.test(fullRoute)) { this.slash = b; return []; } return { id: this.bot.user.id, name: "SuperBot", owner: this.owner.user, flags: 0 }; }
    throw new Error(`Route non simulée : ${method} ${fullRoute}`);
  }
  validateModal(d) {
    const bad = []; if (d.title.length > 45) bad.push("titre > 45"); if (d.custom_id.length > 100) bad.push("custom_id > 100"); if (!d.components.length || d.components.length > 5) bad.push("1 à 5 champs");
    for (const { label, component: c } of d.components) { if (!label || label.length > 45) bad.push("libellé : " + label); if ((c.placeholder || "").length > 100) bad.push("exemple > 100"); if (c.value !== undefined && c.value.length > (c.max_length ?? 4000)) bad.push("valeur trop longue"); if (c.value && c.value.length < (c.min_length ?? 0)) bad.push("valeur trop courte"); }
    if (bad.length) { this.errors.push("fenêtre → " + bad.join(" ; ")); throw this.error(400, 50035, "Invalid modal", "", "POST"); }
  }
  validate(b, where) { const bad = invalid(b); if (bad.length) { this.errors.push(`${where} → ${bad.join(" ; ")}`); throw this.error(400, 50035, "Invalid Form Body : " + bad.join(" ; "), where, "POST"); } }
  async post(c, b, files, ephemeral = false) {
    this.validate(b, `message #${c.name || "MP"}`);
    if (!b.content && !b.embeds?.length && !b.components?.length && !files?.length && !b.poll) { this.errors.push("message vide"); throw this.error(400, 50006, "Cannot send an empty message", "", "POST"); }
    const m = { id: snow(), channel_id: c.id, author: this.bot.user, content: "", embeds: [], attachments: (files || []).map(f => ({ id: snow(), filename: f.name, size: 10, url: "https://cdn.discordapp.com/x", proxy_url: "https://cdn.discordapp.com/x" })), mentions: [], mention_roles: [], mention_everyone: false, pinned: false, tts: false, type: 0, timestamp: new Date().toISOString(), edited_timestamp: null, flags: ephemeral ? 64 : 0, components: [], ...b, files, ...(b.poll ? { poll: { ...b.poll, answers: b.poll.answers.map((a, i) => ({ answer_id: i + 1, ...a })), expiry: new Date(Date.now() + 1e7).toISOString() } } : {}) };
    delete m.message_reference;
    if (this.dm?.has(c.id)) { this.dms.push(m); return m; }
    if (!ephemeral) { const l = this.messages.get(c.id) || this.messages.set(c.id, []).get(c.id); l.push(m); }
    this.sent.push({ channel: c.id, ...m });
    return m;
  }
  // ---- Actions des utilisateurs
  updateMember(m) { this.packet("GUILD_MEMBER_UPDATE", { guild_id: this.gid, ...m }); }
  remove(m) { this.members.delete(m.user.id); this.packet("GUILD_MEMBER_REMOVE", { guild_id: this.gid, user: m.user }); }
  dropRole(id) { this.roles.delete(id); this.packet("GUILD_ROLE_DELETE", { guild_id: this.gid, role_id: id }); for (const m of this.members.values()) if (m.roles.includes(id)) { m.roles = m.roles.filter(r => r !== id); this.updateMember(m); } }
  dropChannel(id) { const c = this.channels.get(id); this.channels.delete(id); this.packet("CHANNEL_DELETE", c); }
  move(m, channel_id) { this.packet("VOICE_STATE_UPDATE", { guild_id: this.gid, channel_id, user_id: m.user.id, member: m, session_id: "s", deaf: false, mute: false, self_deaf: false, self_mute: false, suppress: false }); }
  join(name, o) { const m = this.member(name, o); this.packet("GUILD_MEMBER_ADD", { guild_id: this.gid, ...m }); return m; }
  audit(action_type, by, target_id, changes = []) { this.packet("GUILD_AUDIT_LOG_ENTRY_CREATE", { id: snow(), guild_id: this.gid, action_type, user_id: by.user.id, target_id, changes }); }
  // Envoie un message et renvoie les réponses du bot.
  async say(m, content, { channel = this.general, attachments = [], wait = 60, everyone = false } = {}) {
    const from = this.sent.length, ids = [...content.matchAll(/<@!?(\d+)>/g)].map(x => x[1]);
    const msg = { id: snow(), channel_id: channel.id, guild_id: this.gid, author: m.user, member: (({ user, ...rest }) => rest)(m), content, embeds: [], attachments, mentions: ids.map(i => this.users.get(i)).filter(Boolean), mention_roles: [...content.matchAll(/<@&(\d+)>/g)].map(x => x[1]), mention_everyone: everyone, pinned: false, tts: false, type: 0, timestamp: new Date().toISOString(), edited_timestamp: null, flags: 0, components: [] };
    (this.messages.get(channel.id) || this.messages.set(channel.id, []).get(channel.id)).push(msg);
    this.packet("MESSAGE_CREATE", msg);
    await this.idle(wait);
    return this.sent.slice(from);
  }
  async interact(m, channel, type, data, origin, wait = 60) {
    (this.interactions ||= new Map()); const token = "t" + snow(), from = this.sent.length; this.interactions.set(token, { channel: channel.id, origin });
    const perms = ALL;
    this.packet("INTERACTION_CREATE", { id: snow(), application_id: this.bot.user.id, type, token, version: 1, guild_id: this.gid, channel_id: channel.id, channel: { ...channel, permissions: perms }, member: { ...m, permissions: perms }, app_permissions: perms, locale: "fr", guild_locale: "fr", entitlements: [], authorizing_integration_owners: {}, context: 0, attachment_size_limit: 1e7, data, ...(origin ? { message: origin } : {}) });
    await this.idle(wait);
    return this.sent.slice(from);
  }
  find(id, text) { return (this.messages.get(id) || []).findLast(x => !text || JSON.stringify(x).includes(text)); }
  click(m, msg, custom_id, values, wait) { const comp = (msg.components || []).flatMap(r => r.components).find(c => c.custom_id === custom_id); if (!comp) throw new Error(`Bouton absent : ${custom_id}`); if (comp.disabled) throw new Error(`Bouton désactivé : ${custom_id}`); return this.interact(m, this.channels.get(msg.channel_id), 3, { custom_id, component_type: comp.type, ...(values ? { values, resolved: { roles: Object.fromEntries(values.filter(v => this.roles.has(v)).map(v => [v, this.roles.get(v)])), channels: Object.fromEntries(values.filter(v => this.channels.has(v)).map(v => [v, { ...this.channels.get(v), permissions: "0" }])) } } : {}) }, msg, wait); }
  submitDM(m, dm, values, wait) { const md = this.modals.at(-1); return this.clickDM(m, dm, null, wait, { custom_id: md.custom_id, components: md.components.map(l => ({ type: 18, id: 1, component: { type: 4, id: 2, custom_id: l.component.custom_id, value: values[l.component.custom_id] ?? "" } })) }); }
  async clickDM(m, dm, custom_id, wait = 100, modal = null) {
    const token = "d" + snow(); (this.interactions ||= new Map()).set(token, { channel: this.general.id, origin: dm }); const from = this.sent.length;
    this.packet("INTERACTION_CREATE", { id: snow(), application_id: this.bot.user.id, type: modal ? 5 : 3, token, version: 1, channel_id: dm.channel_id, channel: { id: dm.channel_id, type: 1 }, user: m.user, app_permissions: "0", locale: "fr", entitlements: [], authorizing_integration_owners: {}, context: 1, attachment_size_limit: 1, data: modal || { custom_id, component_type: 2 }, message: dm });
    await this.idle(wait); return this.sent.slice(from);
  }
  submit(m, channel, values, origin, wait) { const md = this.modals.at(-1); return this.interact(m, channel, 5, { custom_id: md.custom_id, components: md.components.map(l => ({ type: 18, id: 1, component: { type: 4, id: 2, custom_id: l.component.custom_id, value: values[l.component.custom_id] ?? l.component.value ?? "" } })) }, origin, wait); }
}
const text = list => [].concat(list).map(m => [m.content, ...(m.embeds || []).flatMap(e => [e.title, e.description, e.author?.name, ...(e.fields || []).flatMap(f => [f.name, f.value]), e.footer?.text])].filter(Boolean).join("\n")).join("\n");
module.exports = { Fake, text, snow, Collection };
