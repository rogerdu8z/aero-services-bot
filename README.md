# Bot Discord : sécurité, modération et organisation

163 commandes, uniquement avec le préfixe `+`. L'ancien bot (`server.js`) et sa documentation (`README-ancien.md`) sont toujours là.

## Installation

1. Sur https://discord.com/developers/applications, ouvre ton bot, onglet **Bot**, et active **Server Members Intent** et **Message Content Intent**.
2. Invite-le avec la permission **Administrateur** (onglet OAuth2, scope `bot`).
3. Copie `.env.example` sous le nom `.env` et colle ton token après `DISCORD_TOKEN=`.
4. Dans ce dossier, lance `npm install` puis `npm start`. Node.js 20 ou plus récent est nécessaire.
5. Dans Discord : **Paramètres du serveur → Rôles**, et place le rôle du bot **tout en haut**. Sans ça, il ne peut pas sanctionner les personnes au-dessus de lui.

Ne lance pas l'ancien et le nouveau bot en même temps avec le même token : ils répondraient tous les deux.

## Premiers réglages (dans cet ordre)

| Commande | Effet |
|---|---|
| `+backup creer` | Sauvegarde ton serveur avant de commencer |
| `+panel` | Règle presque tout avec des boutons, sans retenir les commandes |
| `+setup` | Crée les salons et rôles manquants depuis un modèle, sans toucher à l'existant |
| `+logs-auto` | Crée les salons de logs |
| `+antiraid on` | Active l'antiraid (**coupé par défaut**) |
| `+wl @membre` | Autorise une personne de confiance à dépasser les limites de l'antiraid |
| `+automod on` | Active les filtres de messages |
| `+audit` | Note la sécurité du serveur et dit quoi corriger |

Un panneau de vérification ou un menu de rôles publié avant l'arrivée des thèmes doit être republié une fois pour suivre le thème et les bannières.

Si tu viens de l'ancien bot, republie les panneaux avec `+verification`, `+ticket-setup` et `+rolemenu` : les anciens boutons ne répondent plus.

## Apparence, tickets et recrutement

| Commande | Effet |
|---|---|
| `+theme` | Change d'un coup les couleurs, les emojis et les images (8 thèmes) |
| `+theme-perso` | Ton propre thème : couleurs, emojis et image de fond (joins une image à la commande) |
| `+bienvenue carte on` | Carte de bienvenue en image, avec la photo du membre (active par défaut) ; pareil pour `+depart carte on` |
| `+banniere-panneau tickets auto` | Bannière sur le panneau des tickets ; marche aussi pour `verification` et `roles`, avec un lien ou une image jointe |
| `+embed <lien du message>` | Modifie un embed déjà publié par le bot |
| `+ticket-setup` | Règle aussi la relance (24 h) et la fermeture automatique (2 jours après la relance) |
| `+reponse bonjour` | Envoie une réponse toute prête dans un ticket (`+reponse-add` pour créer les tiennes) |
| `+candidature-setup` | Recrutement du staff : questions, rôle donné, salon privé des candidatures |

Un ticket ne se ferme tout seul que si l'équipe a répondu en dernier. Si trois salons ou rôles sont supprimés en une minute, les owners peuvent tout recréer avec le bouton **Tout remettre** : l'alerte arrive dans le salon des logs `raid` et en message privé au propriétaire. Les anciens messages des salons ne peuvent pas être récupérés.

## Profils, badges et événements

| Commande | Effet |
|---|---|
| `+profil` | Carte avec le niveau, l'argent, la réputation, les invitations et les badges |
| `+badges` | Badges gagnés et progression vers les suivants |
| `+top` | Classement en image avec les photos et le podium |
| `+event demain 21h Titre \| Description` | Événement avec inscriptions, rappel 30 minutes avant et annonce du début |
| `+boost-config salon #salon` | Remercie les boosters ; ils peuvent créer leur rôle avec `+mon-role` |
| `+contestation-salon #staff` | Les membres sanctionnés peuvent s'expliquer, le staff accepte ou refuse |

- **Badges** : actifs par défaut, annoncés dans le salon des niveaux ou, à défaut, là où le membre écrit. `+niveaux` coupe les annonces. Les membres déjà présents reçoivent leurs badges sans annonce la première fois.
- **Contestations** : sans salon choisi, elles arrivent dans les logs de modération. Sans logs non plus, le bouton n'apparaît pas. Une seule contestation par sanction, pendant 30 jours.
- **Rôle de booster** : sans aucune permission, et supprimé quand le boost s'arrête.
- **Heures des événements** : heure de Paris, à changer avec `TZ_BOT` dans `.env`.

## Qui peut utiliser les commandes

| Commande | Effet |
|---|---|
| `+perm-add @membre 2` | Donne l'accès à un membre ou à un rôle (1 assistant, 2 modérateur, 3 admin) |
| `+perm-del @membre` | Retire l'accès |
| `+perms` | Liste les accès |
| `+prive on` | Seules les personnes autorisées peuvent utiliser le bot |
| `+cmd-niveau ban 3` | Change le niveau demandé par une commande |

Les administrateurs Discord ont le niveau 3 d'office. Le propriétaire du serveur a tous les droits.

## Hébergement 24 h/24

- **GitHub Actions** : ajoute le secret `DISCORD_TOKEN`, et de préférence `DATA_KEY` (un long mot de passe au choix). Les données sont chiffrées avant d'aller sur la branche `state`. Sans `DATA_KEY`, la clé vient du token : si tu changes de token, l'ancienne sauvegarde devient illisible.
- **Discloud** : envoie le dossier sans `node_modules`. `discloud.config` lance déjà `index.js`.
- **VPS ou PC** : `npm start`. Les données sont dans le dossier `data/`.

## Tests

`npm test` lance les commandes sur un faux Discord en mémoire, sans token et sans réseau.

## Toutes les commandes

`+help <commande>` donne les arguments, des exemples et les autres noms.

### 🛡️ Sécurité (12)

| Commande | Rôle | Accès |
|---|---|---|
| `+antiraid` | Panneau de sécurité : règle chaque protection, ou active tout d'un coup | Owner |
| `+protection` | Régler une protection antiraid en une ligne | Owner |
| `+whitelist` | Voir la whitelist, ou y ajouter un membre ou un rôle de confiance | Owner |
| `+unwhitelist` | Retirer quelqu'un ou un rôle de la whitelist (« tout » pour la vider) | Owner |
| `+raidping` | Rôle à mentionner à chaque alerte antiraid (vide pour retirer) | Owner |
| `+age-minimum` | Expulser à l'arrivée les comptes Discord trop récents | Owner |
| `+blacklist` | Bannir définitivement quelqu'un : il est rebanni s'il revient | Owner |
| `+unblacklist` | Retirer quelqu'un de la liste noire (il reste banni) | Owner |
| `+panique` | Urgence : ferme tout le serveur d'un coup, puis remet tout comme avant | Perm 3 |
| `+audit` | Analyser la sécurité du serveur : note sur 100 et corrections conseillées | Perm 3 |
| `+verification` | Publier le panneau de vérification anti-robot et choisir le rôle donné | Perm 3 |
| `+webhooks` | Lister les webhooks du serveur et pouvoir tous les supprimer | Owner |

### 🤖 Automodération (7)

| Commande | Rôle | Accès |
|---|---|---|
| `+automod` | Panneau d'automodération : spam, liens, mots interdits, majuscules… | Perm 3 |
| `+badword` | Ajouter, retirer ou lister les mots interdits | Perm 3 |
| `+automod-ignore` | Exclure (ou réinclure) un salon, une catégorie ou un rôle de l'automodération | Perm 3 |
| `+punir-auto` | Régler les sanctions automatiques selon le nombre d'infractions | Perm 3 |
| `+antihack` | Repérer les comptes piratés : arnaques, salon piège, messages dupliqués | Owner |
| `+automod-natif` | Règles AutoMod de Discord : elles filtrent même quand le bot est éteint | Perm 3 |
| `+strikes` | Voir ou remettre à zéro les infractions automatiques d'un membre (24 h) | Perm 1 |

### 🔨 Modération (31)

| Commande | Rôle | Accès |
|---|---|---|
| `+contestation-salon` | Salon privé où arrivent les contestations de sanction (vide pour désactiver) | Perm 3 |
| `+warn` | Avertir un membre | Perm 1 |
| `+sanctions` | Voir l'historique des sanctions d'un membre | Perm 1 |
| `+delsanction` | Supprimer une sanction de l'historique par son numéro | Perm 2 |
| `+clearsanctions` | Effacer tout l'historique d'un membre | Perm 3 |
| `+mute` | Exclure temporairement un membre (28 jours maximum) | Perm 1 |
| `+unmute` | Lever l'exclusion d'un membre | Perm 1 |
| `+mutelist` | Voir les membres actuellement exclus | Perm 1 |
| `+kick` | Expulser un membre | Perm 2 |
| `+ban` | Bannir un membre, même s'il a quitté le serveur (avec son ID) | Perm 2 |
| `+tempban` | Bannir un membre pour une durée limitée | Perm 2 |
| `+unban` | Débannir quelqu'un | Perm 2 |
| `+banlist` | Voir les personnes bannies | Perm 2 |
| `+clear` | Supprimer des messages, avec filtre par membre ou par type | Perm 1 |
| `+lock` | Fermer un salon à @everyone | Perm 2 |
| `+unlock` | Rouvrir un salon fermé | Perm 2 |
| `+hide` | Cacher un salon à @everyone | Perm 2 |
| `+unhide` | Rendre visible un salon caché | Perm 2 |
| `+lockall` | Fermer tous les salons | Perm 3 |
| `+unlockall` | Rouvrir tous les salons fermés | Perm 3 |
| `+slowmode` | Régler le mode lent d'un salon | Perm 2 |
| `+nick` | Changer le pseudo d'un membre (vide pour l'enlever) | Perm 1 |
| `+addrole` | Donner un rôle à un membre | Perm 2 |
| `+delrole` | Retirer un rôle à un membre | Perm 2 |
| `+temprole` | Donner un rôle pour une durée limitée | Perm 2 |
| `+derank` | Retirer tous les rôles d'un membre | Perm 3 |
| `+note` | Lire ou ajouter une note interne sur un membre (à utiliser dans un salon staff) | Perm 1 |
| `+snipe` | Revoir les derniers messages supprimés du salon | Perm 1 |
| `+renew` | Recréer le salon à l'identique, vidé de ses messages | Perm 3 |
| `+voicekick` | Déconnecter un membre du vocal | Perm 1 |
| `+bringall` | Déplacer tout un salon vocal vers un autre | Perm 2 |

### 🏗️ Organisation (22)

| Commande | Rôle | Accès |
|---|---|---|
| `+setup` | Construire un serveur complet à partir d'un modèle (rien n'est supprimé) | Owner |
| `+logs-auto` | Créer automatiquement tous les salons de logs | Perm 3 |
| `+backup` | Sauvegarder les rôles et salons, puis recréer ce qui manque | Owner |
| `+salon` | Créer, renommer, cloner, déplacer ou supprimer un salon | Perm 3 |
| `+role-creer` | Créer un rôle avec une couleur | Perm 3 |
| `+massrole` | Donner ou retirer un rôle à tous les membres | Owner |
| `+rolemenu` | Créer un panneau où les membres choisissent leurs rôles | Perm 3 |
| `+embed` | Créer un bel embed pas à pas, ou modifier un embed déjà publié | Perm 2 |
| `+embed-modeles` | Voir ou retirer les modèles gardés avec +embed | Perm 2 |
| `+annonce` | Publier une annonce soignée : titre \| message | Perm 2 |
| `+say` | Envoyer un message du bot dans un embed (say-texte : sans embed) | Perm 3 |
| `+autorole` | Rôles donnés automatiquement à l'arrivée (relancer pour retirer) | Perm 3 |
| `+bienvenue` | Régler le message d'arrivée : salon, texte, test | Perm 3 |
| `+depart` | Régler le message de départ : salon, texte, test | Perm 3 |
| `+tempvoc` | Vocaux temporaires : chaque membre crée son propre salon | Perm 3 |
| `+compteur` | Salon dont le nom affiche une statistique en direct | Perm 3 |
| `+sticky` | Garder un message toujours en bas du salon (« off » pour l'enlever) | Perm 2 |
| `+autoreact` | Réagir automatiquement à chaque message du salon (« off » pour arrêter) | Perm 2 |
| `+piconly` | Réserver un salon aux images (relancer pour arrêter) | Perm 3 |
| `+autothread` | Ouvrir un fil sous chaque message du salon (relancer pour arrêter) | Perm 3 |
| `+emoji-add` | Ajouter un emoji depuis un autre emoji, un lien ou une image | Perm 3 |
| `+custom` | Créer tes propres commandes (réponse texte avec variables) | Perm 3 |

### 🎫 Tickets (12)

| Commande | Rôle | Accès |
|---|---|---|
| `+ticket-setup` | Panneau de configuration des tickets : motifs, équipe, apparence, publication | Perm 3 |
| `+claim` | Prendre le ticket en charge | Tous |
| `+close` | Fermer le ticket et enregistrer la conversation | Tous |
| `+ticket-add` | Ajouter un membre au ticket | Tous |
| `+ticket-remove` | Retirer un membre du ticket | Tous |
| `+rename` | Renommer le ticket | Tous |
| `+priorite` | Changer la priorité du ticket | Tous |
| `+reponse` | Envoyer une réponse toute prête dans le ticket (sans nom : la liste) | Tous |
| `+reponse-add` | Ajouter ou changer une réponse toute prête ({user} mentionne le membre) | Perm 3 |
| `+reponse-del` | Retirer une réponse toute prête | Perm 3 |
| `+candidature-setup` | Recrutement du staff : questions, rôle donné, salon des candidatures | Perm 3 |
| `+ticket-stats` | Statistiques des tickets et avis reçus | Perm 1 |

### 🎉 Communauté (20)

| Commande | Rôle | Accès |
|---|---|---|
| `+giveaway` | Lancer un giveaway avec bouton de participation | Perm 2 |
| `+gend` | Terminer un giveaway tout de suite | Perm 2 |
| `+reroll` | Tirer un nouveau gagnant | Perm 2 |
| `+suggestion` | Proposer une idée, soumise au vote | Tous |
| `+suggestion-salon` | Choisir le salon des suggestions | Perm 3 |
| `+sondage` | Créer un sondage : question \| choix 1 \| choix 2… | Perm 1 |
| `+invites` | Voir combien de personnes un membre a invitées | Tous |
| `+top-invites` | Classement des meilleurs recruteurs | Tous |
| `+invites-bonus` | Ajouter ou retirer des invitations à un membre | Perm 3 |
| `+starboard` | Mettre en avant les messages qui reçoivent des ⭐ | Perm 3 |
| `+afk` | Signaler ton absence : le bot prévient ceux qui te mentionnent | Tous |
| `+anniversaire` | Enregistrer ton anniversaire, ou voir les prochains | Tous |
| `+anniversaire-config` | Salon et rôle des anniversaires | Perm 3 |
| `+report` | Signaler discrètement un membre à l'équipe | Tous |
| `+report-salon` | Choisir le salon des signalements | Perm 3 |
| `+rep` | Remercier un membre avec un point de réputation (1 par 12 h) | Tous |
| `+event` | Créer un événement avec inscriptions et rappel : date, heure, titre \| description | Perm 1 |
| `+events` | Voir les événements à venir | Tous |
| `+boost-config` | Remercier les boosters : salon, message, rôle personnel | Perm 3 |
| `+mon-role` | Boosters : créer ou changer ton rôle personnel (« off » pour le retirer) | Tous |

### 📈 Niveaux (8)

| Commande | Rôle | Accès |
|---|---|---|
| `+rank` | Voir ton niveau, ton XP et ton rang | Tous |
| `+top` | Classement des membres les plus actifs | Tous |
| `+niveaux` | Panneau des niveaux : activer, salon d'annonce, message, vitesse | Perm 3 |
| `+recompense` | Donner un rôle à partir d'un niveau (sans rôle : retire la récompense) | Perm 3 |
| `+xp` | Ajouter, retirer ou remettre à zéro l'XP d'un membre | Perm 3 |
| `+xp-ignore` | Ne plus donner d'XP dans un salon (relancer pour annuler) | Perm 3 |
| `+profil` | Ta carte de profil : niveau, argent, réputation, invitations et badges | Tous |
| `+badges` | Voir les badges gagnés et ceux qu'il reste à débloquer | Tous |

### 🪙 Économie (9)

| Commande | Rôle | Accès |
|---|---|---|
| `+solde` | Voir ton argent | Tous |
| `+daily` | Récupérer ta récompense du jour (plus grosse si tu reviens chaque jour) | Tous |
| `+travail` | Travailler pour gagner de l'argent (toutes les heures) | Tous |
| `+payer` | Donner de l'argent virtuel à un membre | Tous |
| `+top-argent` | Classement des plus riches | Tous |
| `+boutique` | Voir les rôles à acheter avec l'argent du serveur | Tous |
| `+acheter` | Acheter un rôle de la boutique | Tous |
| `+boutique-gerer` | Ajouter ou retirer un rôle de la boutique | Perm 3 |
| `+eco-gerer` | Donner ou retirer de l'argent virtuel à un membre | Perm 3 |

### 🎲 Fun (8)

| Commande | Rôle | Accès |
|---|---|---|
| `+8ball` | Poser une question à la boule magique | Tous |
| `+piece` | Lancer une pièce | Tous |
| `+de` | Lancer un ou plusieurs dés | Tous |
| `+choisir` | Laisser le bot choisir : option 1 \| option 2 \| option 3 | Tous |
| `+pfc` | Pierre, feuille, ciseaux contre le bot | Tous |
| `+love` | Calculer la compatibilité entre deux membres | Tous |
| `+morpion` | Jouer au morpion contre un membre ou contre le bot | Tous |
| `+devine` | Deviner un nombre entre 1 et 100 : le premier du salon gagne | Tous |

### 🧰 Utilitaires (14)

| Commande | Rôle | Accès |
|---|---|---|
| `+help` | Centre d'aide interactif | Tous |
| `+helpall` | Toutes les commandes, rangées par niveau de permission | Tous |
| `+ping` | Vérifier la rapidité du bot | Tous |
| `+serveur` | Informations sur le serveur | Tous |
| `+user` | Informations sur un membre | Tous |
| `+avatar` | Voir la photo de profil d'un membre en grand | Tous |
| `+banner` | Voir la bannière d'un membre | Tous |
| `+roleinfo` | Informations sur un rôle | Tous |
| `+membres` | Lister les admins, bots, boosters ou membres d'un rôle | Perm 1 |
| `+calc` | Calculatrice | Tous |
| `+rappel` | Te rappeler quelque chose plus tard | Tous |
| `+rappels` | Voir ou annuler tes rappels | Tous |
| `+stats` | Activité du serveur : messages, vocal, membres les plus actifs | Tous |
| `+botinfo` | Informations sur le bot et lien d'invitation | Tous |

### ⚙️ Configuration (20)

| Commande | Rôle | Accès |
|---|---|---|
| `+config` | Vue d'ensemble de tous les réglages du serveur | Perm 3 |
| `+prefix` | Voir ou changer le préfixe | Perm 3 |
| `+perm-add` | Donner l'accès au bot à un membre ou à un rôle, avec un niveau de 1 à 3 | Owner |
| `+perm-del` | Retirer l'accès d'un membre ou d'un rôle | Owner |
| `+perms` | Voir qui a accès au bot, et à quel niveau | Perm 1 |
| `+prive` | Réserver TOUTES les commandes aux membres autorisés | Owner |
| `+public` | Fermer ou rouvrir les commandes publiques dans un salon | Perm 3 |
| `+owner` | Voir les owners, en ajouter ou en retirer (propriétaire du serveur seulement) | Owner |
| `+cmd-niveau` | Changer le niveau demandé par une commande (0 = public, 4 = owner) | Owner |
| `+cmd-toggle` | Désactiver ou réactiver une commande | Owner |
| `+alias` | Créer un raccourci vers une commande (sans commande : le retire) | Perm 3 |
| `+logs` | Choisir le salon d'un type de logs | Perm 3 |
| `+couleur` | Changer la couleur des messages du bot | Perm 3 |
| `+theme` | Changer tout le style du bot : couleurs, emojis et images | Perm 3 |
| `+banniere-panneau` | Mettre une bannière sur un panneau : auto, off, un lien, ou une image jointe | Perm 3 |
| `+mp-sanctions` | Prévenir ou non les membres sanctionnés en message privé | Perm 3 |
| `+botprofil` | Personnaliser le bot : statut, activité, nom, avatar (créateur du bot) | Owner |
| `+reset-config` | Remettre tous les réglages du bot à zéro sur ce serveur | Owner |
| `+panel` | Tout régler avec des boutons, sans retenir les commandes | Perm 3 |
| `+theme-perso` | Créer ton propre thème : couleurs, emojis, image de fond (joins une image) | Perm 3 |
