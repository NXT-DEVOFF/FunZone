<p align="center">
  <a href="https://funzone.bl-host.fr"><img src="branding/banner.png" alt="FunZone — La plateforme gaming de ta communauté Discord" width="100%"></a>
</p>

# FUNZONE — La plateforme gaming de ta communauté Discord

FunZone est une application web complète de divertissement gaming : tableau de bord, quiz, mini-jeux, défis, classement, blind test musical, salons de jeu en équipe en temps réel, roulette de défis, boutique de personnalisation et panneau d'administration. Tout est réel : les données sont stockées dans une base SQLite, l'authentification est sécurisée et les récompenses (points, XP, niveaux, classements) sont synchronisées.

## Démarrage rapide (développement)

Prérequis : **Node.js 22.5 ou plus récent** (testé avec Node 24) et npm.

```bash
npm install
SEED_DEMO=true npm run seed      # base de démo : 12 comptes, historique et salons fictifs
npm run dev                      # API + interface en développement (Vite sur http://127.0.0.1:5173)
```

Sans `SEED_DEMO=true`, une base vide reçoit uniquement le contenu de base (quiz, mini-jeux, défis, extraits audio, roulette, catalogue de la boutique) et un compte administrateur défini par `ADMIN_EMAIL` / `ADMIN_PASSWORD` : aucun compte de démo n'est créé. En développement avec le `.env` de production (`COOKIE_SECURE=true`), mets `COOKIE_SECURE=false` ou passe par HTTPS local.

## Mise en ligne (production)

Architecture : `Caddy (HTTPS 80/443)` → `Node sur 127.0.0.1:3001`. Le serveur Node n'est jamais exposé directement ; seul le proxy Caddy accepte les connexions.

- **HTTPS** : `FUNZONE_SITE_ADDRESS=localhost` utilise un certificat interne Caddy (reconnu après avoir démarré le proxy puis lancé `scripts\windows\trust-caddy.cmd`, une fois, en administrateur). Avec un vrai domaine (`FUNZONE_SITE_ADDRESS=funzone.mondomaine.fr`), Caddy obtient et renouvelle automatiquement un certificat Let's Encrypt : l'enregistrement DNS A/AAAA doit pointer vers le serveur et les ports 80/443 doivent être ouverts et redirigés vers lui. Caddy redirige aussi HTTP vers HTTPS.
- **Cookies sécurisés** : `COOKIE_SECURE=true` ajoute `Secure` au cookie de session `fz_session` (posé et effacé avec l'attribut), en plus de `HttpOnly` et `SameSite=Lax`. En HTTPS, l'application ajoute l'en-tête HSTS (`Strict-Transport-Security`).
- **Redémarrage automatique** : sur Windows, trois tâches planifiées ; sur Linux, unités systemd fournies.
- **Sauvegardes** : base SQLite (copie en ligne cohérente + contrôle d'intégrité) et audios (`data/uploads` et `public/audio`), avec rétention.
- **Comptes de démo** : jamais créés en production ; la page de connexion ne compile les boutons démo qu'en développement.

### 1. Configuration

```bash
cp .env.example .env
```

Renseigne dans `.env` : `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12 caractères minimum), `ADMIN_USERNAME`, `NODE_ENV=production`, `COOKIE_SECURE=true`, `SEED_DEMO=false`, `FUNZONE_SITE_ADDRESS` (`localhost` ou ton domaine), et `BACKUP_KEEP` / `BACKUP_DIR` si besoin. Au premier démarrage d'une base vide, le serveur crée le contenu de base et le compte administrateur. Sans `ADMIN_EMAIL` / `ADMIN_PASSWORD` valides, le démarrage s'arrête avec un message clair.

### 2. Installation et build

```bash
npm ci
npm run build        # compile l'interface dans dist/
```

### 3. Windows : tâches, HTTPS et redémarrage automatique

Caddy est fourni dans `deploy/bin/caddy.exe` (binaire officiel caddyserver.com ; s'il manque : `curl.exe -L -o deploy\bin\caddy.exe "https://caddyserver.com/api/download?os=windows&arch=amd64"`). Dans un PowerShell administrateur :

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\install-tasks.ps1 -Start
.\scripts\windows\trust-caddy.cmd        # approuve le certificat local (si FUNZONE_SITE_ADDRESS=localhost)
```

`install-tasks.ps1` enregistre trois tâches exécutées sous SYSTEM, ouvre les ports 80 et 443 dans le pare-feu Windows et démarre le serveur et le proxy. `trust-caddy.cmd` ajoute le certificat racine local de Caddy (`deploy\caddy-data\caddy\pki\authorities\local\root.crt`) au magasin Windows : à lancer une seule fois, après le premier démarrage du proxy :

| Tâche | Déclencheur | Rôle | Journal |
| --- | --- | --- | --- |
| `FunZone Server` | Démarrage de Windows | `scripts\windows\run-server.cmd` : lance `node server\index.js` et le relance 5 s après un arrêt (boucle + relance de tâche si échec) | `logs\server.log` |
| `FunZone Proxy` | Démarrage de Windows | `scripts\windows\run-proxy.cmd` : lance Caddy et le relance 5 s après un arrêt | `logs\proxy.log` |
| `FunZone Backup` | Tous les jours à 03:30 | `scripts\windows\backup.cmd` : `node scripts\backup.js` | `logs\backup.log` |

Commandes utiles : `Get-ScheduledTask -TaskName 'FunZone*'`, `Start-ScheduledTask -TaskName 'FunZone Backup'`, `Stop-ScheduledTask -TaskName 'FunZone Server'`. Les données Caddy (certificats) sont dans `deploy\caddy-data`. `run-proxy.cmd` charge `.env` dans Caddy (`--envfile .env`) : `FUNZONE_SITE_ADDRESS` et `PORT` y sont lus comme par Node. Après un changement de domaine ou de port, redémarre le proxy et le serveur : les boucles des tâches relancent automatiquement `caddy` et le processus `node` du port 3001 dans les 5 secondes qui suivent leur arrêt.

### 3 bis. Linux (VPS)

Installe Node 22.5+ et Caddy, copie le projet dans `/opt/funzone` (utilisateur `funzone`), puis :

```bash
sudo cp deploy/systemd/funzone.service deploy/systemd/funzone.caddy.service /etc/systemd/system/
sudo cp deploy/systemd/funzone-backup.service deploy/systemd/funzone-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now funzone funzone.caddy funzone-backup.timer
```

Le service `funzone` redémarre automatiquement (`Restart=always`), Caddy lit `.env` via `EnvironmentFile` et `funzone-backup.timer` lance la sauvegarde chaque jour à 03:30 (heure du serveur). Ouvre les ports 80/443 dans le pare-feu du fournisseur et pointe le DNS vers le serveur. Avec `FUNZONE_SITE_ADDRESS=localhost`, le certificat vient de l'autorité interne de Caddy : ajoute `root.crt` au magasin de confiance du système, ou utilise directement un vrai domaine pour Let's Encrypt.

### 3 ter. LumenWEB (Pterodactyl : nginx + PHP, accès SFTP uniquement)

L'œuf LumenWEB démarre nginx + PHP-FPM sur le port alloué par l'hébergeur et ne propose pas de SSH. Node 24, npm, nginx et PHP-FPM sont présents dans l'image. Les fichiers `deploy/lumenweb/` adaptent FUNZONE à cet environnement :

- `nginx.conf` : reverse proxy de tout le site (interface compilée, API, uploads, Socket.IO) vers `127.0.0.1:3001`, avec `error_page` vers le script de démarrage PHP si Node ne répond pas. Les lignes `listen <port>;` et `root /home/container/webroot;` sont réécrites par LumenWEB au démarrage du conteneur : ne pas les supprimer.
- `remote-boot.php` : appelé par nginx quand Node est arrêté ; il lance le superviseur, attend que Node réponde puis renvoie la requête (307). Après un redémarrage du conteneur, la première visite relance donc FUNZONE automatiquement, sans accès au panneau.
- `launcher.sh` : superviseur (verrou `flock`) qui relance Node 3 s après un arrêt, supervise aussi le bot Discord (`node bot/index.js`, journal `logs/bot.log`, relance 3 s après un arrêt) et lance une sauvegarde 5 min après le démarrage puis toutes les 24 h.

**Accès direct et HTTPS** : l'adresse directe du conteneur (`http://<hôte>:<port>`) sert le site en HTTP non chiffré : le mot de passe administrateur et le cookie de session y circulent en clair sur le réseau. Utilise un mot de passe dédié à ce serveur (c'est le cas de `ADMIN_PASSWORD` dans son `.env`, protégé par `chmod 600`) et évite cet accès direct pour te connecter. En production, le site passe par un tunnel Cloudflare (`funzone.bl-host.fr`, HTTPS) : renseigner `DOMAIN` dans les variables du panneau ne suffit pas, il faut aussi avoir fait `cloudflared login` dans la console du serveur (fichier `.cloudflared/cert.pem`) ; sans ce prérequis, renseigner `DOMAIN` peut bloquer le démarrage du conteneur. Avec le tunnel actif, mets `COOKIE_SECURE=true` dans `.env` et redémarre Node (ou le conteneur).

**Discord et bot sur LumenWEB** : renseigne dans `.env` `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI=https://funzone.bl-host.fr/api/auth/discord/callback`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` (recommandé), `FUNZONE_API_URL=http://127.0.0.1:3001` et `FUNZONE_SITE_URL=https://funzone.bl-host.fr`. Le bot lit ce même `.env` ; `launcher.sh` le démarre et le relance avec le site (journal `logs/bot.log`).

Installation (dossier persistant `/home/container/funzone`, sans `node_modules`, `data`, `backups` ni `tests`) :

```bash
# 1. Côté local : dépendances, build et archive
npm ci && npm run build
tar -czf funzone-app.tar.gz server bot dist public/audio scripts/backup.js scripts/create-admin.js scripts/retire-demo.js package.json package-lock.json deploy/lumenweb .env.example

# 2. Via SFTP : envoyer l'archive dans /home/container/, l'extraire dans /home/container/funzone,
#    puis envoyer .env (chmod 600) avec PORT=3001, HOST=127.0.0.1, NODE_ENV=production,
#    SEED_DEMO=false, ADMIN_EMAIL / ADMIN_PASSWORD (12 caractères minimum),
#    COOKIE_SECURE=true derrière HTTPS (tunnel Cloudflare), false en HTTP direct,
#    et les variables Discord / bot (voir ci-dessus).

# 3. Côté serveur (console LumenWEB si disponible, sinon via PHP-FPM) :
cd /home/container/funzone
npm ci --omit=dev                 # dépendances de production (HOME=/home/container)
cp /home/container/config/nginx.conf /home/container/config/nginx.conf.lumenweb.bak
cp deploy/lumenweb/nginx.conf /home/container/config/nginx.conf
/usr/sbin/nginx -t -c /home/container/config/nginx.conf
/usr/sbin/nginx -s reload -c /home/container/config/nginx.conf
```

Le site est alors joignable sur l'adresse HTTP directe du conteneur ; avec le tunnel Cloudflare, utilise `https://funzone.bl-host.fr`. Si `nginx.conf` est rechargé sans que Node tourne, la première requête répond 307 puis 200 après le démarrage automatique (environ une seconde). Journaux : `/home/container/funzone/logs/server.log`, `bot.log`, `launcher.log`, `backup.log` ; sauvegardes : `/home/container/funzone/backups/` ; configuration nginx d'origine conservée dans `/home/container/config/nginx.conf.lumenweb.bak`.

### Sauvegardes et restauration

```bash
npm run backup        # sauvegarde immédiate (aussi lancée par la tâche planifiée)
```

Chaque sauvegarde crée `backups/<horodatage>/` avec :

- `funzone.db` : copie cohérente de la base via l'API de sauvegarde SQLite (WAL inclus), suivie d'un `PRAGMA integrity_check` ; une copie corrompue est refusée et supprimée.
- `uploads/` : copie de `data/uploads` (extraits audio envoyés par l'administration).
- `public-audio/` : copie de `public/audio` (extraits du Blind Test fournis).
- `backup.json` : date, taille de la base et nombre de fichiers.

Seules les `BACKUP_KEEP` sauvegardes les plus récentes sont gardées (14 par défaut). Mets `BACKUP_DIR` sur un autre disque ou une destination synchronisée pour survivre à une panne du serveur.

Restauration : arrête le serveur (`Stop-ScheduledTask -TaskName 'FunZone Server', 'FunZone Proxy'` sous Windows, `sudo systemctl stop funzone` sous Linux), recopie `funzone.db` du dossier choisi vers `data/funzone.db` et supprime `data/funzone.db-wal` et `data/funzone.db-shm`, recopie `uploads/` vers `data/uploads/` et `public-audio/` vers `public/audio/` si nécessaire, puis redémarre. Vérifie ensuite `https://<ton-adresse>/api/health`. Sur LumenWEB, sans SSH : arrête le conteneur depuis le panneau Pterodactyl, remplace `data/funzone.db` par la copie `backups/<horodatage>/funzone.db` via SFTP, supprime `data/funzone.db-wal` et `data/funzone.db-shm`, recopie `uploads/` et `public-audio/` si nécessaire, puis redémarre le conteneur et ouvre le site (la première visite relance Node). Vérifie ensuite `/api/health`.

### Comptes de démonstration et administrateur

- **Production** : aucun compte de démo. Une base existante issue des démos se nettoie avec `npm run retire-demo` : suppression des comptes `is_demo = 1` et de leurs données (sessions, historique, salons, invitations, classements), conservation du contenu (quiz, défis, audios, mini-jeux, roulette) et création de l'admin défini par `ADMIN_EMAIL` / `ADMIN_PASSWORD` dans `.env`. `SEED_DEMO=true` est refusé quand `NODE_ENV=production`.
- **Créer ou réinitialiser un admin** : `npm run admin -- --email chef@exemple.fr --username chef` (mot de passe généré et affiché une seule fois ; `ADMIN_PASSWORD` du `.env` n'est pas réutilisé) ou `npm run admin -- --email chef@exemple.fr --password 'mon-mot-de-passe-solide'`. Le compte est retrouvé par e-mail (ou par pseudo) puis mis à jour ; l'e-mail, le pseudo et le nom affiché ne changent que s'ils sont fournis explicitement (`--email`, `--username`, `--display-name`).
- **Développement uniquement** : `SEED_DEMO=true npm run seed` (ou `node server/seed.js --reset --demo` avec `NODE_ENV` différent de `production`) crée les 12 comptes de démo, tous avec le mot de passe `Funzone2026!`, l'historique fictif et les salons de démo. Les boutons « Joueur démo » / « Admin démo » n'apparaissent que dans le serveur de développement (`npm run dev`) et sont absents du build de production.

## Tests automatisés

```bash
npm test
```

La commande lance la suite complète avec le lanceur de tests intégré à Node (aucune dépendance supplémentaire, aucun identifiant Discord requis). Chaque fichier démarre sa propre instance du serveur sur un port libre et une base SQLite temporaire dans le dossier temporaire du système : les tests ne touchent jamais `data/funzone.db` et il n'est pas nécessaire de lancer le serveur à côté.

- `tests/api.test.cjs` — API : santé, données publiques sans champs privés, inscription/connexion/session (cookie `HttpOnly`, `SameSite=Lax`, refus des formulaires urlencoded), comptes de démo, tableau de bord, quiz (aucune réponse envoyée avant validation, score calculé par le serveur), réclamation des défis, classements, mini-jeux (catalogue, pierre-feuille-ciseaux, devinettes, morpion), Blind Test (mauvaise réponse sans récompense, sessions invalides refusées), profils (recherche, consultation, modification), roulette, routes admin protégées, suspension immédiate d'un compte, CRUD administrateur (quiz, questions, défis, devinettes, cases de roulette, mini-jeux, extraits du Blind Test avec garde des 4 extraits actifs), réglages Discord sans fuite de secret (dont priorité des variables `.env`, non recopiées en base), API bot (503 sans jeton, 401 avec un mauvais jeton, 200 avec le bon, jeton jamais renvoyé, compte lié, points, défis et événements).
- `tests/caps.test.cjs` — plafonds quotidiens : quiz (8 parties récompensées), Blind Test (5), mini-jeux (30 par jour et par jeu), passage en mode entraînement sans points ni XP, plafonds propres à chaque jeu et à chaque joueur.
- `tests/anticheat.test.cjs` — anti-triche : anciennes routes `/memory/complete` et `/reflex/complete` supprimées (404), cartes de mémoire révélées une par une, coups, durée, score et récompense exacte calculés par le serveur, valeurs de score envoyées par le client ignorées, double retour de carte ou carte déjà appariée refusé, parties isolées par joueur, faux départ et temps de réaction calculés côté serveur pour les réflexes.
- `tests/realtime.test.cjs` — salons temps réel (Socket.IO) : refus des connexions sans session, création, invitation et acceptation, noms d'équipes, refus des non-membres, partie de 5 manches avec scores en direct, réponses invalides ou en double refusées, vainqueur et MVP, récompenses créditées (+20 pts/+50 XP pour tous, +40 pts/+100 XP pour l'équipe gagnante), relance du salon, puis cycle de vie d'un salon (exclusion, départ, transfert d'hôte, suppression).
- `tests/notifications.test.cjs` — notifications en direct (Socket.IO) : invitation de salon ciblée sur l'invité (toast et liste poussés, aucun autre joueur prévenu), disparition en direct après refus, acceptation, connexion par code, démarrage de la partie ou suppression du salon ; défi personnel terminé notifié au seul joueur concerné, mission communautaire terminée notifiée à tous les joueurs connectés, aucune notification en double pour un défi déjà terminé.
- `tests/activity.test.cjs` — activité Discord : configuration publique sans secret, en-têtes iframe (`frame-ancestors` Discord), refus sans configuration ; connexion automatique par faux serveur Discord local (échange du code sans `redirect_uri`, profil `/users/@me`, création ou rattachement du compte, jeton `Bearer` + cookie partitionné, Socket.IO par jeton, liaison par e-mail, conflit d'e-mail, compte banni, erreurs Discord sans fuite de secret) ; connexion/inscription/déconnexion classiques en mode activité ; conservation de la commande d'entrée `PRIMARY_ENTRY_POINT` lors de l'enregistrement des commandes du bot.

- `tests/production.test.cjs` — mise en production : base sans comptes de démo et admin créé depuis `ADMIN_*`, cookie `Secure` quand `COOKIE_SECURE=true`, refus de démarrer sans admin configuré, nettoyage `retire-demo` (contenu conservé, historique de démo supprimé, admin créé), création/réinitialisation d'admin, sauvegarde (copie intègre, audios, rétention `BACKUP_KEEP`).
- `tests/bot.test.cjs` — bot Discord : commandes slash et configuration, mise en forme des messages (profil, classement, défis, récap, bienvenue), réponses aux interactions (réponses publiques ou éphémères, erreurs), client REST Discord (routes, flags éphémères, limite 429, erreurs), passerelle Discord simulée (IDENTIFY, heartbeat, reprise de session, intent refusé), API bot réelle et liaison par code à usage unique (hash, normalisation, expiration, réutilisation, conflit, compte banni), fenêtre horaire et récap hebdomadaire sans doublon.
- `tests/shop.test.cjs` — boutique : migration d'une base existante (colonnes d'équipement, tables et catalogue de départ installé une seule fois), catalogue, achats (débit unique, transaction `shop`, points insuffisants, solde exact sans passage sous zéro, achat en double refusé), équipement automatique ou manuel par catégorie (titre, couleur, cadre), retrait, article non possédé ou mauvaise catégorie refusés, look exposé dans le classement et l'accueil public, CRUD administrateur avec validation, désactivation, article possédé toujours équipable, suppression protégée des articles achetés.
- `tests/questions-import.test.cjs` — import en masse de questions : accès réservé aux administrateurs, refus des fichiers vides, trop volumineux (1 Mo), mal encodés, de format inconnu, sans colonnes obligatoires ou avec JSON invalide ; vérification CSV (guillemets, virgules, point-virgule, alias français, numéro ou texte de bonne réponse, difficulté et activation par défaut) sans écriture en base ; rapport d'erreurs ligne par ligne (question trop courte, propositions manquantes, bonne réponse ou difficulté invalide, doublon dans le fichier ou déjà présent dans le quiz) ; import atomique après confirmation, puis refus des doublons ; import JSON en tableau ou en objet `questions` avec `correct` ou `correctIndex`.

Durée indicative : environ 3 minutes (le test temps réel attend les 5 manches). Code de sortie 0 si tout passe, non nul sinon.

Les tests API/caps/anti-triche/temps réel utilisent les données de démonstration générées dans une base temporaire (`SEED_DEMO=true` dans le serveur de test : 12 joueurs, 3 quiz, 8 défis, 5 extraits audio, niveau et points de Nova). Si ces données changent, certaines valeurs attendues sont à ajuster.

## Fonctionnalités

### Tableau de bord
- Logo FUNZONE, bouton Connexion Discord, bienvenue personnalisée.
- Profil du joueur, niveau et barre d'expérience XP, points.
- Invitations en attente, défis disponibles avec récompenses réclamables, jeux populaires, meilleurs joueurs et activité récente.
- Landing publique complète (présentation des 7 modules, chiffres réels, hall of fame, communauté Discord).

### Quiz
- Questions à choix multiples (4 propositions), chronomètre par question, 3 niveaux de difficulté.
- Points et XP selon les bonnes réponses, résultat immédiat, correction détaillée avec explications, records personnels.
- Les bonnes réponses ne sont jamais envoyées au navigateur avant la validation.
- Anti-abus : seules les 8 premières parties récompensées de la journée (tous quiz confondus) rapportent points et XP ; au-delà, la partie est enregistrée en mode entraînement (score et correction, sans récompense).

### Mini-jeux
- **Pierre-feuille-ciseaux** contre l'IA, **Devinettes** (réponses libres, indices), **Jeu de mémoire** (6 paires), **Test de réflexes** (3 manches, moyenne en ms), **Morpion** (IA invincible ou presque).
- Scores contrôlés par le serveur : pour le Morpion, le jeu de mémoire et le test de réflexes, le serveur crée la partie, valide chaque action (carte retournée, case jouée, clic), chronomètre et calcule le score ; le navigateur n'envoie jamais de score ni de durée.
- Récompenses en points et XP, plafonnées à 30 parties récompensées par jour et par jeu, statistiques personnelles et records.

### Défis
- Défis quotidiens, hebdomadaires et missions communautaires avec barres de progression automatiques.
- Récompenses XP et points à réclamer manuellement, réinitialisation par période (jour UTC, lundi, mission collective).

### Classement
- Top 10 général, hebdomadaire et mensuel, podium animé.
- Position du joueur connecté, profils détaillés avec statistiques (précision aux quiz, victoires, temps de réflexes, etc.), badges et graphique d'XP sur 7 jours.

### Blind Test
- 4 extraits tirés au sort parmi les extraits audio actifs, 4 propositions par extrait, 20 secondes par extrait.
- 100 points par bonne réponse + bonus de rapidité jusqu'à +100 points, XP associée, détail des réponses en fin de partie.
- Anti-abus : seules les 5 premières parties récompensées de la journée rapportent points et XP ; au-delà, la partie reste jouable en mode entraînement (score brut et détail, sans récompense).
- Seuls des extraits autorisés sont utilisés : 5 clips WAV originaux libres de droits fournis (`public/audio/blindtest/clip-01.wav` à `clip-05.wav`, générables avec `npm run audio`) et ceux ajoutés par l'administrateur (upload ou URL).

### Jeux en équipe (temps réel)
- Création de salons (2 à 4 équipes, jusqu'à 12 joueurs), code à 6 caractères et lien d'invitation.
- Invitation de membres par recherche, acceptation/refus, équipes personnalisables (noms et déplacement des joueurs), gestion par l'hôte.
- Partie en 5 manches de 15 secondes, questions à choix multiples, scores des équipes et des joueurs mis à jour en direct via Socket.IO.
- Résultats de fin de partie (équipe gagnante, MVP, classement des joueurs) ; récompenses : 20 pts + 50 XP pour chaque joueur, +40 pts + 100 XP pour l'équipe gagnante.

### Roulette de défis
- Roue animée pondérée par case, limite quotidienne de tours (5 par défaut, modifiable dans l'admin).
- Cases bonus/XP/défi/jackpot avec points et XP variables, historique des lancers.

### Notifications en direct
- Une seule connexion Socket.IO par joueur connecté (contexte `LiveProvider`, chargé à la demande), active sur toutes les pages sans recharger.
- **Invitations de salon** : un toast cliquable (« Invitation de … pour le salon … » avec un lien « Voir ») annonce l'invitation ; le compteur de la cloche, le badge du menu « Jeux en équipe », la liste des invitations de la page et l'encart du tableau de bord se mettent à jour instantanément. L'invitation disparaît de la même façon après refus, acceptation, connexion par code, démarrage de la partie ou suppression du salon.
- **Défis terminés** : un toast cliquable (« Défi terminé … » avec un lien « Voir les défis ») annonce le défi et les points et l'XP prêts à être réclamés. Un défi personnel n'est envoyé qu'à son joueur ; une mission communautaire terminée est annoncée à tous les joueurs connectés. Les pages Défis et Vue d'ensemble se mettent à jour toutes seules.
- Après une coupure réseau, la reconnexion automatique resynchronise les invitations et les défis ; l'actualisation des invitations toutes les 30 secondes reste un filet de sécurité.

### Boutique de récompenses (`/boutique`)
- Dépense tes points FunZone en **titres**, **couleurs de profil** et **cadres d'avatar**. Catalogue de départ de 20 articles (5 titres, 7 couleurs, 8 cadres) installé automatiquement au premier démarrage, puis géré dans l'administration.
- Achat immédiat : le prix est débité une seule fois (transaction `shop` visible dans l'activité récente du profil) et l'article rejoint définitivement la collection du joueur. Le premier article acheté dans une catégorie vide est équipé automatiquement.
- Un seul titre, une seule couleur et un seul cadre équipés à la fois ; changement ou retrait gratuits, à tout moment, depuis la boutique.
- Rendu : le titre s'affiche à côté du pseudo (profil, classement), la couleur colore le nom et la couverture du profil, le cadre entoure l'avatar (profil, classement, accueil, en-tête et listes d'administration).
- Un article désactivé disparaît de la boutique mais reste dans la collection de ceux qui l'ont acheté (et reste équipable) ; un article déjà acheté ne peut pas être supprimé pour ne pas perdre les collections.

### Espace administrateur (`/admin`, réservé au rôle admin)
- **Vue d'ensemble** et **Statistiques** : KPI réels, activité sur 7 jours, répartition des parties, classement, dernières récompenses et inscriptions.
- **Quiz & questions** : création/modification/suppression de quiz et de questions, activation, difficulté, temps, récompenses, et **import en masse de questions** depuis un fichier CSV ou JSON (vérification complète avant enregistrement, aperçu des questions valides, erreurs ligne par ligne, rien n'est enregistré si le fichier contient une erreur).
- **Mini-jeux** : activation/désactivation, édition des descriptions et récompenses, gestion de la banque de devinettes.
- **Défis** : création/modification/suppression, périodicité, déclencheur d'événement, objectif, récompenses.
- **Récompenses** : cases de la roulette (CRUD, poids, couleurs, limite journalière) et extraits du Blind Test (upload audio 10 Mo max ou URL, activation, difficulté).
- **Boutique** : création, modification et suppression des articles (titres, couleurs de profil, cadres d'avatar), prix en points, rareté, ordre d'affichage, activation/désactivation, aperçu du rendu et nombre d'achats par article.
- **Utilisateurs** : recherche, édition du nom, rôle, points, XP, suspension/désactivation (déconnexion immédiate, connexion bloquée).
- **Discord** : configuration OAuth2, bot, test du jeton, guide de configuration de l'activité Discord (URL Mapping, redirection `https://127.0.0.1`, commande d'entrée), documentation de l'API bot.
- Toutes les routes `/api/admin/*` sont protégées côté serveur (`requireAdmin`) et renvoient 403 aux joueurs non administrateurs.

## Technique

### Stack
- **Frontend** : React 19, Vite 7, React Router 7, Socket.IO Client, Lucide React, polices Fredoka et Nunito, CSS personnalisé responsive (thème cartoon). Les pages sont chargées à la demande (`React.lazy` + `Suspense`), y compris tout l'espace administrateur : le bundle initial ne contient que l'enveloppe de l'application. Le SDK Discord (`@discord/embedded-app-sdk`) est importé à la demande uniquement quand le site tourne comme activité Discord.
- **Backend** : Node.js, Express 5, Socket.IO 4, SQLite via `node:sqlite` (`DatabaseSync`), `bcryptjs`, `multer`, `dotenv`.

### Base de données
Fichier `data/funzone.db` (chemin modifiable avec `DB_PATH`). Le schéma couvre : `users`, `sessions`, `oauth_states`, `settings`, `quizzes`, `questions`, `quiz_attempts`, `quiz_answers`, `mini_games`, `riddles`, `riddle_solves`, `mini_game_plays`, `challenges`, `challenge_progress`, `community_progress`, `point_transactions`, `blind_tracks`, `blind_sessions`, `blind_plays`, `roulette_slices`, `roulette_spins`, `rooms`, `room_players`, `room_invites`, `room_results`, `discord_link_codes`, `shop_items`, `user_inventory`. La table `discord_link_codes` (créée automatiquement au démarrage) stocke uniquement le condensat SHA-256 des codes de liaison Discord, avec leur expiration. La boutique utilise `shop_items` (catalogue : catégorie, nom, description, prix, valeur, rareté, ordre, actif) et `user_inventory` (collection : joueur, article, prix payé, date d'achat) ; les colonnes `users.equipped_title_id`, `equipped_color_id` et `equipped_frame_id` mémorisent l'équipement actuel. Les bases existantes reçoivent ces colonnes et le catalogue de départ automatiquement au démarrage, une seule fois.

Chaque attribution de points/XP passe par `award()` dans `server/game.js` : mise à jour de l'utilisateur, recalcul du niveau, transaction dans `point_transactions`, progression des défis, ce qui garantit la synchronisation entre profil, défis et classements (général, hebdomadaire, mensuel calculés depuis l'historique).

### Authentification et sécurité
- Mots de passe hachés avec bcrypt ; sessions stockées en base avec jeton aléatoire hashé en SHA-256.
- Mise en ligne derrière Caddy : HTTPS automatique (Let's Encrypt pour un domaine, autorité interne pour `localhost`), redirection HTTP vers HTTPS, en-tête HSTS sur les réponses HTTPS, `trust proxy` pour l'IP réelle du client. Node n'écoute que sur `127.0.0.1:3001`.
- Cookie de session `fz_session` `httpOnly`, `SameSite=Lax`, 30 jours, attribut `Secure` dès que `COOKIE_SECURE=true` (obligatoire en production, le cookie est aussi effacé avec `Secure`). Les cookies OAuth Discord suivent la même option. Dans l'activité Discord, la session fonctionne aussi avec un cookie `Partitioned; SameSite=None; Secure` et un jeton renvoyé dans l'en-tête `Authorization: Bearer` (stocké en `sessionStorage`), car les cookies tiers de l'iframe Discord ne sont pas fiables.
- En-têtes de sécurité : `Content-Security-Policy: frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com` autorise l'affichage du site dans l'iframe Discord (sans l'ouvrir à d'autres origines) ; les autres en-têtes de sécurité restent actifs.
- Limitation de débit sur la connexion et l'inscription.
- Validation stricte des entrées côté serveur, API JSON uniquement (pas de formulaires urlencoded), requêtes SQL paramétrées, en-têtes de sécurité, routes admin protégées, uploads audio filtrés par type MIME et taille, données publiques limitées aux champs utiles (aucun e-mail, identifiant Discord ou bio exposé sans authentification).

### Connexion Discord OAuth2
Configurable de deux façons :
1. Depuis **Administration → Discord** (stocké en base, secrets jamais renvoyés au navigateur).
2. Via le fichier `.env` (voir `.env.example`), prioritaire sur les valeurs en base : `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, `DISCORD_GUILD_ID`, `DISCORD_INVITE_URL`. Les valeurs définies dans `.env` ne sont pas recopiées en base quand le formulaire d'administration est enregistré.

URL de redirection à autoriser dans le portail développeur Discord : `https://localhost/api/auth/discord/callback` (ou `https://<ton-domaine>/api/auth/discord/callback`). Scopes utilisés : `identify email`. Comportement sans configuration : le bouton Discord redirige vers `/login?auth_error=discord_not_configured` avec un message clair. Un compte Discord est lié par `discord_id`, ou rattaché à un compte FunZone existant si l'e-mail Discord vérifié est identique. L'ID du serveur Discord (`DISCORD_GUILD_ID` / champ admin) est enregistré pour référence (nom du serveur communautaire, invitation du bot) ; il n'est pas vérifié lors de la connexion OAuth.

### Activité Discord (jouer directement dans Discord)
FunZone peut s'ouvrir comme **activité Discord** (application intégrée dans un salon vocal ou le lanceur d'applications). Aucune saisie d'e-mail ni de mot de passe : l'activité récupère automatiquement le compte Discord connecté, crée ou rattache le compte FunZone correspondant, puis affiche le tableau de bord. Toutes les fonctionnalités restent disponibles (quiz, mini-jeux, défis, salons en temps réel, boutique, administration selon le rôle).

**Configuration unique dans le [portail développeur Discord](https://discord.com/developers/applications)** (même application que le bot et la connexion Discord) :
1. **Activities** : active **Activities** et coche les plateformes prises en charge (Desktop, Web).
2. **URL Mapping** : ajoute le préfixe `/` avec la cible `funzone.bl-host.fr` (ou ton domaine, **sans** `https://` et sans chemin `/api`). Tout le site (interface, API, Socket.IO) est ainsi servi dans l'iframe Discord.
3. **OAuth2 → Redirects** : ajoute `https://127.0.0.1` (adresse exigée par Discord pour le SDK des activités intégrées). Garde aussi `https://funzone.bl-host.fr/api/auth/discord/callback` pour la connexion classique.
4. **Commandes d'entrée** : dans **Activities**, ajoute une commande `PRIMARY_ENTRY_POINT` nommée par exemple « Lancer » (c'est l'entrée du lanceur d'applications). Le bot conserve cette commande lorsqu'il enregistre ses commandes slash (`/profil`, `/classement`, `/defis`, `/lier`).
5. Côté FunZone : renseigne `DISCORD_CLIENT_ID` et `DISCORD_CLIENT_SECRET` (`.env` ou **Administration → Discord**), puis redémarre le serveur si tu as modifié `.env`. L'onglet **Administration → Discord** rappelle ces étapes et affiche le domaine à copier.

**Lancement** : dans Discord, ouvre un salon vocal → bouton **Activités** (icône fusée) → FunZone, ou passe par le **lanceur d'applications** → « Lancer ». Le site se charge dans l'iframe Discord et la connexion est automatique.

**Fonctionnement technique** : quand la page est servie depuis `*.discordsays.com` (ou avec les paramètres `frame_id` et `instance_id`), l'interface charge le SDK Discord, obtient un code d'autorisation (`identify email`), l'envoie à `POST /api/auth/discord/activity` qui l'échange contre un jeton Discord (sans `redirect_uri`, comme le demande le SDK), lit `/users/@me`, puis renvoie une session FunZone (`accessToken` + `sessionToken`). Le jeton de session est envoyé dans `Authorization: Bearer` et l'en-tête `X-FZ-Client: activity` pour l'API, et dans `auth.token` pour Socket.IO, avec en complément un cookie `Partitioned; SameSite=None; Secure`. En cas d'échec (Discord injoignable, configuration absente), l'activité affiche la page de connexion FunZone avec un message clair ; la connexion par e-mail ou par mot de passe y fonctionne aussi. Le site classique (hors Discord) n'utilise ni SDK ni jeton `Bearer` : rien ne change pour lui. `DISCORD_API_BASE` permet aux tests d'utiliser un faux serveur Discord local ; ne le définis pas en production.

### Architecture bot Discord et API bot
Le bot peut lire et synchroniser les comptes via `/api/bot/*`, avec l'en-tête `Authorization: Bearer <jeton>` (jeton `BOT_API_TOKEN` si défini, sinon le jeton du bot Discord configuré). Sans jeton, l'API répond 503.

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/bot/members/:discordId` | Profil lié, niveau, points, rang, stats, défis |
| `GET` | `/api/bot/leaderboard?period=all\|week\|month&limit=10` | Classement (réponse : `{ period, leaderboard: [...] }`) |
| `POST` | `/api/bot/points` | `{ discordId, points, xp, reason }` — crédite/débite un compte lié |
| `GET` | `/api/bot/challenges/:discordId` | Défis actifs et progression |
| `POST` | `/api/bot/events` | `{ discordId, event, amount }` — fait progresser les défis liés à un événement |
| `POST` | `/api/bot/link` | `{ code, discordId, discordUsername, avatarUrl }` — lie un compte Discord à un compte FUNZONE avec un code à usage unique généré sur le profil (`POST /api/users/me/discord-link-code`) |

### Boutique de récompenses (API)
Routes `/api/shop/*` (session joueur requise) :

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/shop` | Catalogue (articles actifs + articles possédés), collection, équipement actuel et solde de points |
| `POST` | `/api/shop/purchase` | `{ itemId }` — achète un article (400 `insufficient_points` ou `inactive`, 409 `already_owned`) |
| `PUT` | `/api/shop/equipped` | `{ slot: 'title'\|'color'\|'frame', itemId }` — équipe un article possédé (`itemId: null` pour retirer) |

L'administration gère le catalogue via `/api/admin/shop-items` (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`, réservées aux administrateurs) : validation par catégorie (texte du titre 2 à 24 caractères, couleur `#RRGGBB`, cadre parmi 8 styles), prix de 1 à 1 000 000 points, rareté, ordre et activation. Les achats sont atomiques (débit, collection et transaction dans la même transaction SQLite) et le solde ne peut jamais devenir négatif.

### Import en masse de questions (CSV / JSON)
Depuis **Administration → Quiz & questions → « Importer CSV / JSON »**, l'administrateur choisit un quiz de destination puis un fichier `.csv` ou `.json` (1 Mo maximum, 500 questions maximum, encodé en UTF-8).

1. **Vérification** (`POST /api/admin/questions/import/preview`, multipart `file` + `quizId`) : le fichier est analysé sans aucune écriture en base. La réponse contient les questions valides prêtes à importer et la liste des erreurs avec leur ligne (CSV) ou entrée (JSON) : question trop courte, propositions manquantes, bonne réponse ou difficulté invalide, valeur d'activation incorrecte, doublon dans le fichier ou déjà présent dans le quiz de destination.
2. **Enregistrement** (`POST /api/admin/questions/import`, mêmes champs) : le serveur revérifie intégralement le fichier. Si une seule erreur existe, rien n'est enregistré (réponse 400 avec le rapport d'erreurs). Sinon, toutes les questions sont insérées dans le quiz en une seule transaction.

**Format CSV** : ligne d'en-tête obligatoire `question,option_a,option_b,option_c,option_d,correct,explanation,difficulty,active` (séparateur virgule, point-virgule ou tabulation ; champs entre guillemets si besoin, guillemets doublés à l'intérieur). Colonnes `explanation`, `difficulty` et `active` facultatives. `correct` accepte la lettre A à D, un numéro de 0 à 3 ou le texte exact d'une proposition. `difficulty` : `easy`, `medium` ou `hard` (par défaut celle du quiz). `active` : `true` ou `false` (par défaut `true`). Des alias simples sont acceptés (`prompt`, `option1`…`option4`, `correctIndex`, `explication`, `difficulté`, `actif`).

**Format JSON** : tableau de questions ou objet `{ "questions": [...] }`. Champs : `question` (ou `prompt`), `options` (tableau de 4 textes) ou `option_a`…`option_d`, `correct` (lettre, numéro 0 à 3 ou texte) ou `correctIndex` (0 à 3) ; `explanation`, `difficulty` et `active` facultatifs. Des modèles CSV et JSON téléchargeables sont proposés dans la fenêtre d'import.

### Bot Discord FUNZONE (dossier `bot/`)
Le projet fournit un bot Discord complet, sans dépendance en plus : il utilise `fetch` et `WebSocket` natifs (Node.js ≥ 22.5), le jeton `DISCORD_BOT_TOKEN` et l'API bot ci-dessus.

**Commandes slash** (enregistrées automatiquement au démarrage du bot) :
- `/profil [membre]` : profil FUNZONE du membre (ou d'un autre membre lié) — niveau, points, rang, statistiques, lien vers le site.
- `/classement [periode]` : top 10 du classement général, de la semaine en cours ou du mois en cours.
- `/defis` : défis actifs et progression (réponse visible uniquement par l'auteur).
- `/lier code:<code>` : lie le compte Discord au compte FUNZONE avec le code à usage unique affiché sur le profil (valable 10 minutes, réponse visible uniquement par l'auteur).

**Messages automatiques** :
- Récap hebdomadaire du classement de la semaine, chaque dimanche à 18 h (`Europe/Paris` par défaut), dans le salon d'annonces. Le classement hebdomadaire FUNZONE repart le lundi 00:00 UTC : le récap du dimanche résume donc la semaine qui s'achève (mets `BOT_WEEKLY_DAY=1` pour un envoi le lundi si tu préfères). Un seul envoi par semaine et par créneau : l'état est conservé dans `data/bot-state.json` (ignoré par git).
- Message de bienvenue aux nouveaux membres (optionnel : `BOT_MEMBER_INTENT=true` et intent privilégié « Server Members Intent » activé dans le portail développeur Discord).
- Salon d'annonces : `BOT_ANNOUNCE_CHANNEL_ID` s'il est défini, sinon le bot cherche un salon texte nommé `annonces`, `annonces-funzone`, `funzone`, `général` ou `general`. Le salon de bienvenue est `BOT_WELCOME_CHANNEL_ID`, sinon le salon d'annonces.

**Préparer Discord** :
1. Dans le [portail développeur Discord](https://discord.com/developers/applications), ouvre ton application → **Bot** → **Reset Token**, puis mets le jeton dans `DISCORD_BOT_TOKEN` (dans `.env`). Ne le communique à personne.
2. Intents : par défaut `BOT_MEMBER_INTENT=false`, aucun intent privilégié n'est nécessaire. Pour activer les messages de bienvenue, coche **Server Members Intent** (portail → Bot → Privileged Gateway Intents) et mets `BOT_MEMBER_INTENT=true`.
3. Invite le bot sur ton serveur avec : `https://discord.com/api/oauth2/authorize?client_id=<ID_APPLICATION>&permissions=7168&scope=bot%20applications.commands` (remplace `<ID_APPLICATION>` par l'ID de l'application, affiché par `npm run bot -- --check`). La permission 7168 couvre Voir les salons, Envoyer des messages et Intégrer des liens.
4. IDs des salons (facultatif) : active le mode développeur dans Discord (Paramètres → Avancés → Mode développeur), puis clic droit sur le salon → **Copier l'identifiant du salon** → `BOT_ANNOUNCE_CHANNEL_ID` / `BOT_WELCOME_CHANNEL_ID`. Sans ID, le bot détecte un salon nommé `annonces`, `funzone` ou `général`.
5. `DISCORD_GUILD_ID` (recommandé) : clic droit sur l'icône du serveur → **Copier l'identifiant du serveur**. Les commandes sont alors enregistrées immédiatement sur ce serveur ; sans lui, elles sont globales (Discord peut mettre jusqu'à 1 h à les afficher).

**Lancer le bot** :
```bash
npm install
npm run bot -- --check   # vérifie la configuration sans contacter Discord
npm run bot              # démarre le bot (Ctrl+C pour arrêter)
```
Le bot lit le `.env` du projet, se connecte à Discord, enregistre les commandes puis reste actif. Il doit joindre l'API FUNZONE (`FUNZONE_API_URL`, par défaut `http://127.0.0.1:3001`) avec un jeton accepté : `FUNZONE_API_TOKEN`, sinon `BOT_API_TOKEN`, sinon `DISCORD_BOT_TOKEN`. Garde le site FUNZONE démarré. En production locale derrière Caddy, utilise `FUNZONE_API_URL=http://127.0.0.1:3001` et `FUNZONE_SITE_URL=https://localhost` (sans `FUNZONE_SITE_URL`, les liens des embeds pointeraient vers `http://127.0.0.1:3001`). Pour viser un site en ligne, règle `FUNZONE_API_URL` et `FUNZONE_SITE_URL` sur son adresse publique et vérifie que ce site a été redéployé avec cette version (routes `/api/bot/link` et `/api/users/me/discord-link-code`, table `discord_link_codes`).

**Variables du bot** : `DISCORD_BOT_TOKEN` (obligatoire), `DISCORD_GUILD_ID`, `DISCORD_APPLICATION_ID` (facultatif, déduit du jeton), `FUNZONE_API_URL`, `FUNZONE_SITE_URL` (défaut : `FUNZONE_API_URL`), `FUNZONE_API_TOKEN`, `BOT_API_TOKEN`, `BOT_ANNOUNCE_CHANNEL_ID`, `BOT_WELCOME_CHANNEL_ID`, `BOT_MEMBER_INTENT` (`false`), `BOT_WEEKLY_ANNOUNCE` (`true`), `BOT_TIMEZONE` (`Europe/Paris`), `BOT_WEEKLY_DAY` (`1` = lundi … `7` = dimanche, défaut `7`), `BOT_WEEKLY_HOUR` (`18`). Voir `.env.example`.

### Multijoueur temps réel
Socket.IO authentifie chaque connexion par le cookie de session ou, dans l'activité Discord, par le jeton envoyé dans `auth.token`. Les événements `room:join`, `room:state` et `room:answer` sont validés côté serveur (membre du salon, manche en cours, délai, réponse unique) ; le score est calculé à partir du temps de réponse serveur. Les parties en cours sont remises en salle d'attente si le serveur redémarre.

### Variables d'environnement
Copiez `.env.example` vers `.env` et adaptez : `PORT`, `HOST`, `NODE_ENV`, `DB_PATH`, `COOKIE_SECURE`, `FUNZONE_SITE_ADDRESS`, `FUNZONE_ACME_EMAIL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `ADMIN_DISPLAY_NAME`, `SEED_DEMO`, `BACKUP_DIR`, `BACKUP_KEEP`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, `DISCORD_GUILD_ID`, `DISCORD_INVITE_URL`, `DISCORD_BOT_TOKEN`, `BOT_API_TOKEN`, `FUNZONE_API_URL`, `FUNZONE_SITE_URL`, `FUNZONE_API_TOKEN`, `DISCORD_APPLICATION_ID`, `BOT_ANNOUNCE_CHANNEL_ID`, `BOT_WELCOME_CHANNEL_ID`, `BOT_MEMBER_INTENT`, `BOT_WEEKLY_ANNOUNCE`, `BOT_TIMEZONE`, `BOT_WEEKLY_DAY`, `BOT_WEEKLY_HOUR`. Les variables `DISCORD_*` et `BOT_API_TOKEN` définies dans `.env` sont prioritaires sur la base et ne sont pas recopiées en base. `DISCORD_API_BASE` est réservé aux tests (faux serveur Discord local) et ne doit pas être défini en production. Les identifiants `ADMIN_*` servent à la création initiale de l'admin, à `retire-demo` et de valeurs par défaut pour `npm run admin` (sauf `ADMIN_PASSWORD`, que `npm run admin` n'utilise pas : fournis `--password` ou laisse-le générer un mot de passe).

## Identité visuelle

<p align="center">
  <img src="branding/logo.png" alt="Logo FunZone" width="620">
</p>

Les fichiers de marque sont dans `branding/` :

- `banner.png` — bannière 1280×640 style cartoon (en-tête du README ; à téléverser dans **Settings → Social preview** du dépôt pour l'aperçu de partage GitHub) ;
- `logo.png` — logo horizontal 1400×400 sur fond crème ;
- `logo-mark.svg` / `logo-mark.png` — emblème seul 512×512 (éclair mascotte sur pastille soleil) ; sa copie dans `public/favicon.svg` sert de favicon à l'application ;
- palette : encre bleu nuit `#1f2a4a`, crème `#fff7e8`, soleil `#ffcb45`, corail `#ff6b5a`, ciel `#2f7df6` / `#7fd4ff`, menthe `#2fcf9a`, violet `#7c5cff`, rose `#d93d8e` ; polices Fredoka (titres) et Nunito (texte) ; contours à l'encre, coins arrondis et ombres décalées.

## Structure du projet

```
server/
  index.js        API Express + Socket.IO + service de l'interface compilée
  db.js           schéma SQLite et utilitaires
  seed.js         contenu de base + admin (.env) ou données de démo (SEED_DEMO=true)
  game.js         niveaux, XP, attribution des récompenses, défis, classements
  auth.js         sessions, cookies, middlewares, Discord OAuth2, requireBot
  shop.js         boutique : catégories, styles de cadres, sérialisation, équipement des joueurs
  notifications.js  émission Socket.IO ciblée (invitations de salon, défis terminés)
  realtime.js     gestion des salons de jeu en temps réel et canaux personnels
  routes/         auth, public, dashboard, quiz, minigames, challenges, leaderboard,
                  blindtest, roulette, users, shop, rooms, admin, bot
bot/
  index.js        démarrage, enregistrement des commandes, événements Discord, messages automatiques
  lib/            config, client API bot, embeds, client REST Discord, passerelle WebSocket,
                  commandes slash, récap hebdomadaire
src/
  App.jsx         routes et protections
  api.js          client API (jeton d'activité Bearer + en-tête X-FZ-Client)
  discordActivity.js  connexion automatique à l'activité Discord (SDK Embedded App)
  styles*.css     thème cartoon lumineux responsive (base, jeux, admin + surcharges cartoon)
  context/        AuthContext, ToastContext, LiveContext
  components/     Layout, UI, Logo, Avatar, Icon, DiscordIcon, ShopPreview
  pages/          Landing, Login, Home, Quiz, MiniGames, mini-jeux, Challenges,
                  Leaderboard, BlindTest, Rooms, Room, Roulette, Profile, Shop
  pages/admin/    Overview, Questions, Games, Challenges, Rewards, Shop, Users, Stats, Discord
scripts/
  generate-audio.js   génération des 5 extraits WAV originaux du Blind Test
  backup.js           sauvegarde base (copie SQLite + intégrité) et audios, rétention
  retire-demo.js      retire les comptes/historiques de démo et crée l'admin de production
  create-admin.js     crée un admin ou réinitialise son mot de passe
  windows/            run-server.cmd, run-proxy.cmd, backup.cmd, install-tasks.ps1, trust-caddy.cmd
deploy/
  Caddyfile           reverse proxy HTTPS (localhost ou domaine, variables lues dans .env)
  systemd/            unités Linux : funzone.service, funzone.caddy.service, funzone-backup.service + timer
  lumenweb/           conteneur LumenWEB (nginx + PHP-FPM) : nginx.conf, remote-boot.php, launcher.sh
  bin/caddy.exe       binaire Caddy (ignoré par git)
branding/           logo, emblème et bannière de la marque
public/audio/blindtest/  clips audio libres de droits
tests/
  helpers/server.cjs  serveur de test isolé (port libre, base temporaire), client HTTP à cookies
  *.test.cjs          API, plafonds, anti-triche, salons temps réel, notifications en direct,
                      activité Discord, production, bot Discord, boutique, import de questions
logs/              journaux des tâches (ignoré par git)
backups/           sauvegardes horodatées (ignoré par git)
data/             base SQLite et uploads audio (ignorés par git)
```

## Remarques

- La connexion Discord réelle, le bot et l'activité Discord nécessitent vos propres identifiants Discord (application dans le portail développeur) ; sans eux, l'application reste pleinement utilisable avec un compte FunZone classique.
- Pour jouer depuis Discord, la configuration du portail (Activities activées, URL Mapping `/` vers le domaine, redirection `https://127.0.0.1`, commande d'entrée) reste à faire une fois dans le portail développeur : voir « Activité Discord » et **Administration → Discord**.
- Change le mot de passe administrateur généré dans `.env` après la première connexion (`npm run admin -- --email <ton-email> --password '<nouveau-mot-de-passe>'`), puis retire `ADMIN_PASSWORD` de `.env` si tu ne souhaites plus le conserver sur le disque.
- Les extraits du Blind Test fournis sont des créations originales générées par `scripts/generate-audio.js`. N'ajoutez que des extraits dont vous détenez les droits.
- Les uploads audio sont stockés dans `data/uploads/audio` et servis sous `/uploads/audio/...`.
- `node:sqlite` peut afficher un avertissement expérimental selon la version de Node ; il est normal et sans impact.
