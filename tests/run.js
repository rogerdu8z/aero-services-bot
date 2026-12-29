// npm test : lance chaque groupe de tests dans son propre processus, en parallèle.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const { spawn } = require("child_process");
const suites = require("./suites");

async function child(name) {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bot-test-"));
  const quiet = []; for (const k of ["log", "warn", "error"]) { const o = console[k]; console["_" + k] = o; console[k] = (...a) => quiet.push(a.map(x => x?.stack || String(x)).join(" ")); }
  global.fetch = require("undici").fetch = async () => new Response(Buffer.from("89504e47", "hex")); // aucune requête réseau pendant les tests
  const { createClient } = require("../index.js"), { Fake, text } = require("./fake"), store = require("../src/core/store");
  for (const c of require("../src/core/registry").commands) c.cooldown = 0.001;
  const f = new Fake(createClient()); await f.start();
  let ok = 0, ko = 0;
  const t = async (label, fn) => {
    const e0 = f.errors.length, q0 = quiet.length;
    try { await fn(); assert.deepEqual(f.errors.slice(e0), []); const bad = quiet.slice(q0).filter(x => /\[(erreur|message|interaction|antiraid|vocal|tâche|promesse)|at .*src[\\/]/.test(x)); assert.deepEqual(bad, [], "erreur interne"); ok++; }
    catch (e) { ko++; console._log(`  ✗ ${name} · ${label}\n      ${String(e.message).slice(0, 900).replace(/\n/g, "\n      ")}`); }
  };
  await suites[name]({ f, t, text, assert, store, cfg: () => store.guild(f.gid) });
  if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, name + ".json"), JSON.stringify(f.sent.map(({ files, ...m }) => m)));
  console._log(`${ko ? "✗" : "✓"} ${name} : ${ok} réussis, ${ko} échoués`);
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
  process.exit(ko ? 1 : 0);
}

if (process.argv[2]) child(process.argv[2]).catch(e => { (console._log || console.log)(`✗ ${process.argv[2]} : plantage`, e.stack); process.exit(1); });
else Promise.all(Object.keys(suites).map(n => new Promise(r => spawn(process.execPath, [__filename, n], { stdio: "inherit" }).on("exit", r)))).then(c => { const bad = c.filter(Boolean).length; console.log(bad ? `\n❌ ${bad} groupe(s) en échec` : "\n✅ Tous les tests passent"); process.exit(bad ? 1 : 0); });
