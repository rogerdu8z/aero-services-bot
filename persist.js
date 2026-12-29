// Persistance de l'etat du bot (moderation.json, config.json) dans la branche "state" du depot GitHub.
// Active uniquement sur GitHub Actions (GITHUB_TOKEN + GITHUB_REPOSITORY definis). En local : fichiers disque seuls.
// - hydrate() : au demarrage, telecharge l'etat distant vers le disque (le runner Actions est ephemere).
// - save()    : ecrit en local puis pousse vers la branche "state" (file d'attente serialisee, retry sur conflit).
// Les commits de la branche "state" ne declenchent pas le workflow (on: push: branches: [main, master]).

const fs = require("fs");
const path = require("path");

const TOKEN = process.env.GITHUB_TOKEN || "";
const REPO = process.env.GITHUB_REPOSITORY || "";
const BRANCH = process.env.STATE_BRANCH || "state";
const API = "https://api.github.com";
const enabled = Boolean(TOKEN && REPO);

async function api(method, route, body) {
  const res = await fetch(API + route, {
    method,
    headers: {
      Authorization: "Bearer " + TOKEN,
      Accept: "application/vnd.github+json",
      "User-Agent": "aero-services-bot",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

let branchReady = false;
async function ensureBranch() {
  if (branchReady) return true;
  const ref = await api("GET", `/repos/${REPO}/git/ref/heads/${BRANCH}`);
  if (ref.ok) { branchReady = true; return true; }
  if (ref.status !== 404) return false;
  const main = await api("GET", `/repos/${REPO}/git/ref/heads/main`);
  const sha = main.data?.object?.sha;
  if (!sha) return false;
  const created = await api("POST", `/repos/${REPO}/git/refs`, { ref: "refs/heads/" + BRANCH, sha });
  if (!created.ok && created.status !== 422) return false;
  branchReady = true;
  return true;
}

async function remoteGet(name) {
  const r = await api("GET", `/repos/${REPO}/contents/${name}?ref=${BRANCH}`);
  if (!r.ok || !r.data?.content) return null;
  return Buffer.from(r.data.content, "base64").toString("utf8");
}

// Telecharge les fichiers d'etat distants vers le disque local. Retourne les noms effectivement mis a jour.
async function hydrate(names) {
  if (!enabled) return [];
  const touched = [];
  try {
    if (!(await ensureBranch())) return [];
    for (const name of names) {
      const text = await remoteGet(name);
      if (text == null) continue;
      const target = path.join(__dirname, name);
      let cur = null;
      try { cur = fs.readFileSync(target, "utf8"); } catch {}
      if (cur === text) continue;
      fs.writeFileSync(target, text, "utf8");
      touched.push(name);
    }
  } catch (e) {
    console.warn("persist hydrate:", e.message);
  }
  return touched;
}

async function pushRemote(name, text) {
  if (!(await ensureBranch())) throw new Error("branche " + BRANCH + " indisponible");
  const content = Buffer.from(text, "utf8").toString("base64");
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await api("GET", `/repos/${REPO}/contents/${name}?ref=${BRANCH}`);
    const sha = cur.ok ? cur.data?.sha : undefined;
    const r = await api("PUT", `/repos/${REPO}/contents/${name}`, {
      message: "chore(state): " + name + " [skip ci]",
      content,
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    });
    if (r.ok) return;
    if (r.status === 409 || r.status === 422) continue; // sha perime -> on relit et on reessaie
    throw new Error("HTTP " + r.status);
  }
  throw new Error("conflit persistant");
}

// File d'attente serialisee : une seule ecriture distante a la fois, la derniere version gagne.
const pending = new Map();
let worker = null;
function schedule() {
  if (worker) return worker;
  worker = (async () => {
    while (pending.size) {
      const [name, text] = pending.entries().next().value;
      pending.delete(name);
      try { await pushRemote(name, text); }
      catch (e) { console.warn("persist push " + name + ":", e.message); }
    }
    worker = null;
  })();
  return worker;
}

function save(name, text) {
  try { fs.writeFileSync(path.join(__dirname, name), text, "utf8"); }
  catch (e) { console.error("ecriture " + name + ":", e.message); }
  if (!enabled) return;
  pending.set(name, text);
  schedule();
}

async function flush() {
  if (worker) await worker;
}

// Lit un fichier d'etat distant (toute taille). null = absent ; toute autre erreur est levee.
async function read(name) {
  if (!(await ensureBranch())) throw new Error("branche " + BRANCH + " indisponible");
  const res = await fetch(`${API}/repos/${REPO}/contents/${name}?ref=${BRANCH}`, {
    headers: { Authorization: "Bearer " + TOKEN, Accept: "application/vnd.github.raw+json", "User-Agent": "discord-bot" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("lecture " + name + " : HTTP " + res.status);
  return res.text();
}

module.exports = { enabled, hydrate, save, flush, read, pushRemote };
