# Aero Services — serveur Discord

Bot Discord (discord.js v14) qui construit et fait tourner le serveur de vente **Aero Services**.

Jeux actuels : **The Seven Deadly Sins: Origin**, **Tower of Fantasy** et **Minecraft — Aero Client** (liste `GAMES` en haut de `server.js`, un seul endroit à éditer pour ajouter des jeux).

## Setup

1. Bot : https://discord.com/developers/applications → application **AeroBot** (`1584739962916573246`) → onglet **Bot** → **Privileged Gateway Intents** → active **Message Content Intent** et **Server Members Intent** → **Save Changes**.
   ⚠️ Obligatoire : les commandes à préfixe `+` lisent le contenu des messages ; Server Members Intent permet de retrouver les membres par pseudo (modération) et de garder rôles/pseudos à jour. Sans ces intents, le bot refuse de se connecter ou la modération par pseudo échoue.
2. Invite-le avec la permission **Administrateur** (OAuth2 → scope `bot`) :
   `https://discord.com/api/oauth2/authorize?client_id=1584739962916573246&permissions=8&scope=bot`
3. Lance (le bot lit automatiquement `.env` : `DISCORD_TOKEN`, `GUILD_ID`) :

```powershell
cd C:\Users\vatii\Desktop\Cheat\AeroService-Discord
node server.js
```

## Site vitrine (Cloudflare Pages)

- **Adresse principale : https://aero-services.pages.dev/** — projet Cloudflare Pages `aero-services` (compte `bernaud8@gmail.com`, upload direct depuis `docs/` via Wrangler, branche de prod `main`). Miroir : GitHub Pages (`main` / `docs`) sur `https://rogerdu8z.github.io/aero-services-bot/`.
- `site/` : template du site (`index.html`, `style.css`, `app.js`) + captures `shots/` — thème Aurora Glass, responsive.
- `site.config.json` : nom, tagline, URL du site (`siteUrl`), invitation Discord, état du stock (`disponible` / `rupture` / `attente`) et bloc PayPal (`url` vide = compte et montant communiqués dans le ticket).
- `node scripts/build-site.js` : régénère `docs/` (données lues depuis `cheats.js` + `cheats.data.json` + `site.config.json`) — à relancer après chaque mise à jour de cheat ou changement de config.
- Déploiement : `git push origin main` met à jour le miroir GitHub Pages ; pour Cloudflare Pages, après le build :
  `npx.cmd wrangler pages deploy docs --project-name=aero-services --branch=main --commit-dirty=true` (auth Wrangler déjà enregistrée sur ce PC ; ne jamais committer de token, `.wrangler`/`.env` restent hors dépôt). Vérifier ensuite `https://aero-services.pages.dev/`.
- Paiement affiché : **PayPal entre amis & proches uniquement** ; toutes les commandes passent par un ticket Discord (invitation `discord.gg/Q948sgzNAg`).
- Aperçu avant push : ouvrir `docs/index.html` dans Chrome (ou capture headless `--headless=new --window-size=1440,6800 --screenshot=...`).

## Visuels

- `assets/icon.png` — logo du serveur (appliqué comme icône du serveur ; source : `icon.svg`).
- `assets/banner.png` — bannière des embeds `annonces` et `ouvrir-un-ticket` (source : `banner.svg`).
- Pour régénérer un PNG après édition du SVG (Chrome headless) :

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --hide-scrollbars --window-size=1024,1024 --screenshot="assets\icon.png" "file:///C:/Users/vatii/Desktop/Cheat/AeroService-Discord/assets/icon.svg"
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --hide-scrollbars --window-size=1600,600 --screenshot="assets\banner.png" "file:///C:/Users/vatii/Desktop/Cheat/AeroService-Discord/assets/banner.svg"
```

## Structure du serveur

- **Rôles** : 👑 Owner (admin) · 🛠️ Staff · 💎 VIP · 🤝 Partenaire · 💼 Revendeur · 🛒 Client · 👤 Membre · rôles libre-service : 🔔 Annonces · 🔄 Mises à jour · 🎁 Promotions · ⚔️ SDS Origin · 🗼 Tower of Fantasy · 🧱 Minecraft
- **📢・INFORMATIONS** (visible par tous) : `règles`, `vérification` (bouton), `annonces`, `mises-à-jour` (mises à jour des clients), `tarifs`, `faq`
- **🛒・BOUTIQUE** (membres vérifiés) : `catalogue`, `stock` (statut live), `aero-client-minecraft`, `aeroclient-sds-origin` et `aeroclient-tof` (un salon par cheat : fonctionnalités + tarifs), `paiements`, `ouvrir-un-ticket` (3 boutons : Commander / Support / Revendeur)
- **💬・COMMUNAUTÉ** (membres vérifiés) : `général` (slowmode 5 s), `entraide`, `screenshots`, `rôles` (boutons libre-service), `🔊・vocal` (limite 25)
- **⭐・AVIS CLIENTS** (membres vérifiés) : `avis-clients` (slowmode 60 s), `preuves`
- **🎫・TICKETS** (privé) : salons `commande-<pseudo>` / `support-<pseudo>` / `revendeur-<pseudo>` créés à la demande
- **🛠️・STAFF** (privé) : `staff-chat`, `guide-staff`, `logs` (aussi canal système du serveur), `dev`

Chaque salon a un **topic** (description affichée en haut) ; slowmode et limite vocale configurés ; permissions par catégorie/salon.

## Fonctionnalités

- Vérification par bouton → rôle 👤 Membre + message de bienvenue dans `#général` + log.
- Tickets : Commander / Support / Revendeur, un ticket ouvert par membre, prise en charge (bouton ou `+claim`), ajout / retrait de membres (`+ajouter`, `+retirer`), renommage (`+rename`) et fermeture (`+fermer [raison]`) avec transcript dans `#logs` + copie en MP au client.
- Boutique : messages des panneaux, état du stock (`+stock`), statistiques (`+stats`), annonces (`+annonce titre | message`), mises à jour des clients (`+maj AeroMinecraft [détails]` / `+maj AeroSDS` / `+maj AeroToF`, publiées dans `#mises-à-jour`, dernière mise à jour mémorisée par client) et `+say`.
- Fiches cheats : un salon par cheat (`#aero-client-minecraft`, `#aeroclient-sds-origin`, `#aeroclient-tof`) avec un embed du bot qui détaille les fonctionnalités (autoclicker + aim assist pour Minecraft 1.8.9 Lunar Client ; ESP + Kill Aura PvE + discrétion pour Seven Deadly Sins: Origin ; ESP + radar + aimbot + triggerbot + Kill Aura PvE pour Tower of Fantasy) et la grille tarifaire **1 jour / 1 semaine / 1 mois / À vie** (Minecraft : 2 € / 5 € / 10 € / 25 € ; SDS Origin et Tower of Fantasy : 3 € / 6 € / 12 € / 30 €). Les infos fixes (salon, emoji, tarifs, alias) sont dans `cheats.js` ; les fonctionnalités, la version et le changelog viennent de `cheats.data.json`, généré depuis les manifestes `aero-cheat.json` des projets cheat (`Desktop\mincraft\aero-cheat.json`, `Desktop\Cheat\SDSExternal\aero-cheat.json` et `Desktop\Cheat\TOFExternal\aero-cheat.json`). Le salon et l'embed sont créés / mis à jour au démarrage du bot, et le `+maj` réutilise la même liste de clients. L'ancien salon `aero-client` est repris (renommé) pour Minecraft.
- **Mises à jour automatiques des cheat** : quand une feature est ajoutée à un cheat, on met à jour son manifeste `aero-cheat.json` (bloc `features`, nouvelle `version` + entrée en tête du `changelog`) puis on lance `node scripts/sync-cheats.js` (ou la tâche planifiée `AeroCheatSync`, toutes les 5 min) : `cheats.data.json` est régénéré, validé par le dry-run, commité et poussé. Le bot redémarre, réédite l'embed du salon du cheat et publie dans `#mises-à-jour` le patch de la nouvelle version (bon client, version, date, liste des ajouts/correctifs, lien vers la fiche) — une seule fois par version grâce à l'état `published` de `config.json` (branche `state`). Le script `scripts/sync-cheats.js` accepte `--dry` (simulation sans écriture) ; la tâche planifiée lance `wscript.exe scripts\run-hidden.vbs` (aucune fenêtre, PowerShell en SW_HIDE) qui exécute `scripts/sync-cheats.ps1` et log dans `%LOCALAPPDATA%\AeroServices\cheat-sync.log`. Ne pas modifier `cheats.data.json` à la main : éditer les manifestes puis resynchroniser.
- Rôles libre-service : le salon `#rôles` affiche un panneau à boutons (clic = ajoute le rôle, reclic = le retire) pour **🔔 Annonces**, **🔄 Mises à jour**, **🎁 Promotions** (mentionnables ; ping automatique de 🔔 Annonces sur `+annonce` et de 🔄 Mises à jour sur `+maj` et les publications automatiques de versions) et **⚔️ SDS Origin** / **🗼 Tower of Fantasy** / **🧱 Minecraft** (rôles d'intérêt). Les rôles **💎 VIP** et **🤝 Partenaire** (affichés en haut de la liste des membres) s'attribuent avec `+addrole`.
- Modération : avertissements persistants (`+avertir`, `+avertissements`, `+effacer-avertissements`), historique complet (`+sanctions`), timeout (`+timeout`, `+mute`, `+tempmute`, `+untimeout`), kick (`+kick`), ban (`+ban`), unban (`+unban`, `+banlist`) et purge (`+purge`/`+clear`). Les données sont stockées dans `moderation.json` (fichier local ignoré par Git, persisté sur la branche `state` en Actions).
- Persistance sur GitHub Actions : le runner est éphémère, donc `persist.js` sauvegarde `moderation.json` et `config.json` (stock, compteurs, verrous, préfixe) dans la branche **`state`** du dépôt (commit auto à chaque changement, sans relancer le workflow) et les restaure au démarrage (`hydrate`). Le workflow a `permissions: contents: write` et passe `GITHUB_TOKEN`. En local (sans `GITHUB_TOKEN`/`GITHUB_REPOSITORY`), `persist.js` se contente d'écrire les fichiers sur le disque. ⚠️ La branche `state` est publique comme le dépôt : elle contient les motifs d'avertissement et les IDs Discord.
- Outils staff : `+lock` refuse l’envoi au rôle `@everyone` (les permissions de rôles existantes peuvent garder certains accès), `+unlock` restaure l’état précédent, `+hide`/`+unhide` (mémorise et restaure l’état de visibilité précédent de `@everyone`), `+slowmode`, `+snipe`, `+addrole`/`+delrole`, `+nick` et `+automod activer|desactiver` (règles natives Discord : anti-spam, invitations, mentions excessives ; alertes dans `#logs`). Le rôle **🛠️ Staff** reçoit les permissions Gérer les salons/messages/rôles/pseudos, Expulser, Bannir et Timeout (le bot complète ces permissions au démarrage si le rôle existe déjà).
- Informations publiques : `+help` (centre d'aide paginé avec menu de catégories et boutons, style CrowBot), `+help <commande>`, `+helpall`, `+ping`, `+serveur`, `+user`, `+member`, `+avatar`, `+banner`, `+calc`.
- Configuration : `+prefix` (Owner) change le préfixe (`+` par défaut, 1 à 3 caractères), persisté dans `config.json`.
- Les anciennes commandes slash sont supprimées au démarrage ; les boutons (vérification, tickets, aide) restent des interactions.
- Pour valider hors connexion le registre des commandes `+`, l'aide et les parseurs : `npm run dry-run`.

## Commandes à préfixe `+`

Tape **`+help`** en jeu : accueil avec menu déroulant des catégories (Modération, Tickets, Boutique, Informations, Configuration), pagination ◀ ▶, fiche par commande avec syntaxe `<obligatoire> [optionnel]`, exemples et alias. Les arguments acceptent mention, ID, pseudo ou nom (entre guillemets si plusieurs mots : `+warn "Jean Pierre" spam`).

- **Modération** : `+avertir` (`+warn`), `+avertissements`, `+sanctions`, `+effacer-avertissements`, `+timeout` (`+mute`, `+tempmute`), `+untimeout` (`+unmute`), `+kick`, `+ban`, `+unban`, `+banlist`, `+purge` (`+clear`), `+snipe`, `+lock`, `+unlock`, `+hide`, `+unhide`, `+slowmode`, `+addrole`, `+delrole`, `+nick`, `+automod`.
- **Tickets** (dans un salon ticket) : `+claim`, `+ajouter`, `+retirer`, `+rename`, `+fermer` (`+close`).
- **Boutique** : `+annonce`, `+maj` (`+mise-a-jour`, `+mise a jour`, `+update`) — clients `AeroMinecraft` / `AeroSDS` / `AeroToF`, `+stock`, `+stats`, `+say`.
- **Informations** : `+help` (`+aide`), `+helpall`, `+ping`, `+serveur`, `+user`, `+member`, `+avatar` (`+pic`), `+banner`, `+calc`.
- **Configuration** : `+prefix` (Owner).
## Note

Si l'attribution du rôle échoue à la vérification, place le rôle du bot au-dessus des rôles créés (Paramètres du serveur → Rôles).

## Hébergement 24/7 (PC éteint)

Le bot doit tourner quelque part en permanence. Trois options :

### Option A — Discloud (le plus simple, gratuit, sans carte bancaire)

1. Crée un compte sur le site **Discloud** (discloud.app).
2. Upload le fichier **`AeroServices-discloud.zip`** (déjà prêt dans ce dossier : `server.js`, `package.json`, `assets/`, `env.txt`, `discloud.config`). ⚠️ Le zip contient ton token : ne le partage pas. Le zip utilise des chemins `/` standard et aucun fichier caché (`.env` y est remplacé par `env.txt`, lu automatiquement par le bot).
3. Discloud lit `discloud.config` (`MAIN=server.js`, `RAM=512`, `AUTORESTART=true`), installe les dépendances et démarre le bot. Si le plan gratuit impose moins de RAM, passe `RAM=256`.
4. Tu peux ensuite éteindre ton PC : le bot reste en ligne.

### Option B — GitHub Actions (gratuit, repo **public** obligatoire pour être illimité en minutes)

Le workflow est déjà prêt : `.github/workflows/bot.yml` (cron toutes les heures + redémarrage automatique, quasi 24/7 avec ~30 s de coupure au redémarrage).

1. Crée un compte GitHub et un dépôt **public** (ex. `aero-services-discord`).
2. Pousse le contenu de ce dossier **sans `.env`** (déjà dans `.gitignore`) et sans le zip.
3. Dépôt → Settings → Secrets and variables → Actions → New repository secret :
   - `DISCORD_TOKEN` = ton token de bot
   - `GUILD_ID` = `1584740469458600151`
4. Onglet Actions → active les workflows. Push ou "Run workflow" pour démarrer. Le bot tourne sur les serveurs GitHub, PC éteint.

### Option C — VPS 24/7 réel (Oracle Cloud Always Free, ou VPS ~3 €/mois)

Sur un VM Linux avec Node 20+ : copie du dossier (`server.js`, `package.json`, `assets/`, `.env`), `npm install`, puis service systemd :

```ini
[Unit]
Description=Aero Services Discord Bot
After=network-online.target

[Service]
WorkingDirectory=/opt/aero-bot
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

`systemctl enable --now aero-bot` puis `journalctl -u aero-bot -f` pour les logs.
