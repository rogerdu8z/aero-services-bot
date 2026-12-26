// Synchronise cheats.data.json depuis les manifestes aero-cheat.json des projets cheat,
// valide avec scripts/dry-run.js, puis commit + push : le push redéploie le bot, qui réédite la fiche
// du salon et publie le patch dans #mises-à-jour.
// Usage : node scripts/sync-cheats.js [--dry]
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DATA_FILE = path.join(ROOT, "cheats.data.json");
const MANIFESTS = [
  { key: "minecraft", file: process.env.AERO_MANIFEST_MC || "C:\\Users\\vatii\\Desktop\\mincraft\\aero-cheat.json" },
  { key: "sds", file: process.env.AERO_MANIFEST_SDS || "C:\\Users\\vatii\\Desktop\\Cheat\\SDSExternal\\aero-cheat.json" },
  { key: "tof", file: process.env.AERO_MANIFEST_TOF || "C:\\Users\\vatii\\Desktop\\Cheat\\TOFExternal\\aero-cheat.json" },
  { key: "fortnite", file: process.env.AERO_MANIFEST_FN || "C:\\Users\\vatii\\Desktop\\Cheat\\FortniteExternal\\client\\aero-cheat.json" },
];
const DRY = process.argv.includes("--dry");

const semver = v => typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v);
const cmpSemver = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

function validateManifest(m, expectedKey, file) {
  const where = `${path.basename(file)} (${expectedKey})`;
  const bad = msg => { throw new Error(where + " : " + msg); };
  if (!m || typeof m !== "object") bad("JSON invalide");
  if (m.key !== expectedKey) bad(`"key" doit valoir "${expectedKey}"`);
  if (!semver(m.version)) bad(`"version" doit être au format x.y.z (reçu ${JSON.stringify(m.version)})`);
  if (typeof m.tagline !== "string" || !m.tagline.trim() || m.tagline.length > 1500) bad(`"tagline" manquant ou trop long`);
  if (!Array.isArray(m.features) || m.features.length < 1 || m.features.length > 20) bad(`"features" doit contenir 1 à 20 blocs`);
  for (const f of m.features) {
    if (!f || typeof f.name !== "string" || !f.name.trim() || f.name.length > 256) bad("feature sans nom valide");
    if (typeof f.value !== "string" || !f.value.trim() || f.value.length > 1024) bad(`valeur de feature invalide (${f.name})`);
  }
  if (!Array.isArray(m.changelog) || m.changelog.length < 1 || m.changelog.length > 50) bad(`"changelog" doit contenir 1 à 50 entrées`);
  const seen = new Set();
  m.changelog.forEach((e, i) => {
    if (!e || !semver(e.version)) bad(`changelog[${i}].version doit être au format x.y.z`);
    if (seen.has(e.version)) bad(`version ${e.version} en double dans le changelog`);
    seen.add(e.version);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "")) bad(`changelog[${i}].date doit être au format AAAA-MM-JJ`);
    if (e.title != null && (typeof e.title !== "string" || e.title.length > 200)) bad(`changelog[${i}].title invalide`);
    if (!Array.isArray(e.changes) || !e.changes.length || e.changes.some(c => typeof c !== "string" || !c.trim())) {
      bad(`changelog[${i}].changes doit lister au moins une modification (chaîne non vide)`);
    }
    if (i > 0 && cmpSemver(m.changelog[i - 1].version, e.version) <= 0) bad("changelog doit être trié du plus récent au plus ancien");
  });
  if (m.changelog[0].version !== m.version) {
    bad(`changelog[0].version (${m.changelog[0].version}) doit être égal à version (${m.version})`);
  }
  return { version: m.version, tagline: m.tagline, features: m.features, changelog: m.changelog };
}

function buildData() {
  let current = {};
  try { current = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch {}
  const data = {};
  const bumped = [];
  const changedWithoutBump = [];
  for (const { key, file } of MANIFESTS) {
    let raw = null;
    try { raw = fs.readFileSync(file, "utf8"); } catch {}
    if (!raw) {
      if (current[key]) { data[key] = current[key]; console.log(`  ${key}: manifeste absent (${file}) — données existantes conservées`); }
      else console.log(`  ${key}: manifeste absent (${file})`);
      continue;
    }
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { throw new Error(`JSON invalide dans ${file} : ${e.message}`); }
    const entry = validateManifest(parsed, key, file);
    data[key] = entry;
    const prev = current[key];
    const prevVersion = prev?.version;
    const newest = entry.changelog[0];
    if (prevVersion !== entry.version) {
      bumped.push(`${key} v${entry.version}`);
      console.log(`  ${key}: v${entry.version}${prevVersion ? ` (précédent v${prevVersion})` : ""} — ${entry.features.length} blocs features, ${entry.changelog.length} entrée(s) changelog → patch à publier : "${newest.title || newest.version}" (${newest.changes.length} changement(s))`);
    } else {
      const same = JSON.stringify(prev) === JSON.stringify(entry);
      console.log(`  ${key}: v${entry.version} inchangée (${entry.features.length} blocs features, ${entry.changelog.length} entrée(s) changelog)`);
      if (!same) changedWithoutBump.push(key);
    }
  }
  for (const key of changedWithoutBump) {
    console.warn(`  ⚠ ${key}: fiche modifiée sans changer de version → l'embed du salon sera mis à jour, mais aucun patch ne sera publié dans #mises-à-jour (incrémente version + ajoute une entrée changelog).`);
  }
  return { data, bumped };
}

const serialize = d => JSON.stringify(d, null, 2) + "\n";

function git(args) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}

function runDryRun() {
  const r = spawnSync(process.execPath, [path.join(__dirname, "dry-run.js")], { cwd: ROOT, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}

// Vérifie s'il reste un commit local non poussé (ex. push échoué au run précédent) et le pousse.
function pushIfAhead() {
  const ahead = git(["rev-list", "--count", "origin/main..HEAD"]);
  if (!ahead.ok || Number(ahead.out) <= 0) return false;
  let push = git(["push", "origin", "main"]);
  if (!push.ok) {
    git(["pull", "--rebase", "--autostash", "origin", "main"]);
    push = git(["push", "origin", "main"]);
  }
  if (!push.ok) { console.error("sync-cheats: push échoué : " + (push.err || push.out)); return false; }
  console.log("sync-cheats: poussé sur origin/main (" + git(["rev-parse", "--short", "HEAD"]).out + ")");
  return true;
}

function main() {
  const oldText = (() => { try { return fs.readFileSync(DATA_FILE, "utf8"); } catch { return null; } })();
  console.log("sync-cheats" + (DRY ? " (dry)" : "") + " :");
  let built;
  try { built = buildData(); } catch (e) { console.error("sync-cheats: " + e.message); process.exit(1); }
  const { data, bumped } = built;
  const newText = serialize(data);
  if (oldText === newText) {
    console.log("  cheats.data.json déjà à jour. (NOCHANGE)");
    if (!DRY) pushIfAhead();
    return;
  }
  if (DRY) {
    console.log("  (dry) cheats.data.json serait mis à jour" + (bumped.length ? " : " + bumped.join(", ") : ""));
    return;
  }
  fs.writeFileSync(DATA_FILE, newText, "utf8");
  const dr = runDryRun();
  if (!dr.ok) {
    if (oldText == null) fs.rmSync(DATA_FILE, { force: true });
    else fs.writeFileSync(DATA_FILE, oldText, "utf8");
    console.error("sync-cheats: dry-run en échec, cheats.data.json restauré :\n" + (dr.err || dr.out));
    process.exit(1);
  }
  console.log("  " + (dr.out.split(/\r?\n/).filter(Boolean).pop() || "dry-run ok"));
  const st = git(["status", "--porcelain", "--", "cheats.data.json"]);
  if (!st.ok) { console.error("sync-cheats: git status : " + st.err); process.exit(1); }
  if (st.out) {
    const add = git(["add", "--", "cheats.data.json"]);
    if (!add.ok) { console.error("sync-cheats: git add : " + add.err); process.exit(1); }
    const msg = "Auto-maj fiches cheats : " + (bumped.length ? bumped.join(", ") : "données");
    const commit = git(["commit", "-m", msg, "--", "cheats.data.json"]);
    if (!commit.ok) { console.error("sync-cheats: git commit : " + (commit.err || commit.out)); process.exit(1); }
    console.log("  commit : " + git(["rev-parse", "--short", "HEAD"]).out + " — " + msg);
  }
  pushIfAhead();
}

if (require.main === module) main();
module.exports = { validateManifest, buildData, serialize, MANIFESTS, DATA_FILE };
