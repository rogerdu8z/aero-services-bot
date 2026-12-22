# Aero Services — serveur Discord

Bot Discord (discord.js v14) qui construit et fait tourner le serveur de vente **Aero Services**.

Jeux actuels : **The Seven Deadly Sins: Origin** et **Minecraft — Aero Client** (liste `GAMES` en haut de `server.js`, un seul endroit à éditer pour ajouter des jeux).

## Setup

1. Bot : https://discord.com/developers/applications (aucun intent privilégié à activer).
2. Invite-le avec la permission **Administrateur** (OAuth2 → scopes `bot` + `applications.commands`) :
   `https://discord.com/api/oauth2/authorize?client_id=1584739962916573246&permissions=8&scope=bot%20applications.commands`
3. Lance (le bot lit automatiquement `.env` : `DISCORD_TOKEN`, `GUILD_ID`) :

```powershell
cd C:\Users\vatii\Desktop\Cheat\AeroService-Discord
node server.js
```

## Visuels

- `assets/icon.png` — logo du serveur (appliqué comme icône du serveur ; source : `icon.svg`).
- `assets/banner.png` — bannière des embeds `annonces` et `ouvrir-un-ticket` (source : `banner.svg`).
- Pour régénérer un PNG après édition du SVG (Chrome headless) :

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --hide-scrollbars --window-size=1024,1024 --screenshot="assets\icon.png" "file:///C:/Users/vatii/Desktop/Cheat/AeroService-Discord/assets/icon.svg"
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu --hide-scrollbars --window-size=1600,600 --screenshot="assets\banner.png" "file:///C:/Users/vatii/Desktop/Cheat/AeroService-Discord/assets/banner.svg"
```

## Structure du serveur

- **Rôles** : 👑 Owner (admin) · 🛠️ Staff · 💼 Revendeur · 🛒 Client · 👤 Membre
- **📢・INFORMATIONS** (visible par tous) : `règles`, `vérification` (bouton), `annonces`, `tarifs`, `faq`
- **🛒・BOUTIQUE** (membres vérifiés) : `catalogue`, `stock` (statut live), `aero-client` (Minecraft), `paiements`, `ouvrir-un-ticket` (3 boutons : Commander / Support / Revendeur)
- **💬・COMMUNAUTÉ** (membres vérifiés) : `général` (slowmode 5 s), `entraide`, `screenshots`, `🔊・vocal` (limite 25)
- **⭐・AVIS CLIENTS** (membres vérifiés) : `avis-clients` (slowmode 60 s), `preuves`
- **🎫・TICKETS** (privé) : salons `commande-<pseudo>` / `support-<pseudo>` / `revendeur-<pseudo>` créés à la demande
- **🛠️・STAFF** (privé) : `staff-chat`, `guide-staff`, `logs` (aussi canal système du serveur), `dev`

Chaque salon a un **topic** (description affichée en haut) ; slowmode et limite vocale configurés ; permissions par catégorie/salon.

## Fonctionnalités

- Vérification par bouton → rôle 👤 Membre + message de bienvenue dans `#général` + log.
- Tickets : 3 types, un seul ticket ouvert par membre, prise en charge par le staff, ajout de membres (`/ajouter`).
- Fermeture d'un ticket : transcript `.txt` posté dans `#logs` puis suppression du salon (5 s).
- Logs : vérifications, tickets ouverts, tickets fermés.
- Commandes slash (staff, `ManageChannels`) :
  - `/annonce titre message` — publie une annonce dans `#annonces`
  - `/ajouter @membre` — ajoute un membre au ticket courant
  - `/fermer` — ferme le ticket courant
  - `/stock etat` — statut du stock dans `#stock` : 🟢 disponible · 🔴 rupture · 🟡 maintenance
  - `/stats` — tickets ouverts / fermés / stock (compteurs persistants dans `config.json`)
- Relancer le script met à jour les messages/panneaux existants sans créer de doublons.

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
