# Torii — mini-proxy IGDB + IsThereAnyDeal

Petit Cloudflare Worker qui donne à Torii l'accès à :
- **IGDB** (métadonnées : genres cross-plateforme, descriptions, jaquettes…) sans exposer le secret Twitch ;
- **IsThereAnyDeal (ITAD)** (prix multi-boutiques de la Boutique) sans exposer la clé ITAD.

Même approche que Playnite. Gratuit (offre gratuite Cloudflare Workers).

> ⚠️ Après toute modification (y compris l'ajout de la partie ITAD ci-dessous),
> **redéploie le Worker** : `npx wrangler deploy` depuis ce dossier.

## Mise en place (une seule fois)

### 1. Créer une application Twitch (pour la clé IGDB)

IGDB appartient à Twitch → l'accès passe par une app Twitch.

1. Va sur **https://dev.twitch.tv/console/apps** (connexion avec ton compte Twitch,
   activation de la 2FA requise par Twitch).
2. **Register Your Application** :
   - **Name** : `Torii` (ou ce que tu veux, unique)
   - **OAuth Redirect URLs** : `http://localhost` (non utilisé, mais requis)
   - **Category** : Application Integration
   - **Client Type** : Confidential
3. Récupère le **Client ID**, puis **New Secret** → récupère le **Client Secret**.

### 2. Déployer le Worker sur Cloudflare

Prérequis : un compte **Cloudflare** (gratuit). Depuis le dossier `proxy/` :

```bash
npm install
npx wrangler login          # ouvre le navigateur pour autoriser Cloudflare
```

Poser les secrets (colle les valeurs quand demandé) :

```bash
npx wrangler secret put TWITCH_CLIENT_ID
npx wrangler secret put TWITCH_CLIENT_SECRET
```

### 2 bis. Clé IsThereAnyDeal (pour la Boutique)

1. Va sur **https://isthereanydeal.com/apps/my/** (crée un compte gratuit si besoin).
2. **Register a new app** : nom `Torii`, coche les scopes de lecture proposés, valide.
3. Récupère la **clé d'API** affichée, puis pose-la comme secret (depuis `proxy/`) :

```bash
npx wrangler secret put ITAD_API_KEY
```

Déployer :

```bash
npx wrangler deploy
```

Wrangler affiche l'URL publique, du type
`https://torii-igdb-proxy.<ton-sous-domaine>.workers.dev`.
**C'est cette URL qu'il faut donner à Torii** (voir intégration côté app).

Vérifie au passage que les six limites sont bien attachées — wrangler les liste à la fin
du déploiement :

```
env.RL_TOTAL (900 requests/60s)      Rate Limit
env.RL_AMONT (600 requests/60s)      Rate Limit
env.RL_WEB (10 requests/10s)         Rate Limit
env.RL_COMPTE (40 requests/60s)      Rate Limit
env.RL_VISITEURS (15 requests/60s)   Rate Limit
env.RL_VISITEUR (12 requests/60s)    Rate Limit
```

⚠️ Si elles n'apparaissent pas, le Worker répond **503** à tout : c'est voulu (voir
« Protection » plus bas). Elles exigent **wrangler 4** ; wrangler 3 ignore silencieusement
la section `[[ratelimits]]`.

### 2 ter. La mémoire commune (base D1)

Les réponses d'ITAD y sont gardées jeu par jeu, pour tous les joueurs (voir « La mémoire commune »).
Une seule fois :

```bash
npx wrangler d1 create torii-memoire          # reporter l'identifiant dans wrangler.toml
npx wrangler d1 migrations apply torii-memoire --remote
```

Puis redéployer. ⚠️ Dans cet ordre, et **avant** `store/` et la version web : la Boutique ne s'ouvre
aux visiteurs que parce que ce Worker les compte.

### 3. Tester

```bash
curl -X POST "https://torii-igdb-proxy.<sous-domaine>.workers.dev/games" \
  --data 'search "Fortnite"; fields name, genres.name; limit 1;'
```

Réponse attendue : un JSON avec `name: "Fortnite"` et `genres` (dont *Shooter*).
Relance la même commande avec `-D -` : la seconde doit afficher `CF-Cache-Status: HIT`.

## Fonctionnement

- L'app Torii POST une requête **Apicalypse** vers `/<endpoint>` du Worker.
- Le Worker obtient/met en cache un token d'app Twitch (client_credentials, ~60 j),
  ajoute les en-têtes `Client-ID` + `Authorization: Bearer`, et relaie vers
  `api.igdb.com/v4/<endpoint>`.
- Endpoints IGDB autorisés : `games`, `external_games`, `genres`, `covers`, `multiquery`.
- **ITAD** : `/itad/<endpoint>` (GET ou POST) est relayé vers
  `api.isthereanydeal.com/<endpoint>` avec la clé `ITAD_API_KEY` injectée. Endpoints
  autorisés : `deals/v2` (vitrine), `games/search/v1`, `games/info/v2`,
  `games/overview/v2`, `games/prices/v3`, `games/lookup/v1`, `lookup/id/shop/61/v1`,
  `games/subs/v1` (abonnements : Game Pass…).
- Les secrets (Twitch + ITAD) restent **côté Cloudflare** (jamais dans l'app ni le dépôt git).
- **Pas d'en-têtes CORS** : aucun client de Torii n'est un navigateur (tout part de Rust,
  et demain d'un client mobile). Les annoncer aurait surtout permis à une page web tierce
  de faire marteler ce proxy par le navigateur de ses visiteurs — autant d'adresses IP
  différentes, donc autant de limites contournées.

## Protection

L'URL de ce Worker part **en clair dans chaque version installée** : elle s'extrait du
binaire en quelques secondes. Aucun secret partagé ne peut donc distinguer Torii d'un
script. Deux mécanismes seulement tiennent la porte :

1. **Le cache.** Une réponse servie depuis le cache ne coûte ni appel IGDB, ni appel ITAD,
   ni token Twitch. C'est la meilleure défense parce qu'elle sert aussi les joueurs : tout
   le monde possède Fortnite ou Minecraft, et la première personne qui les demande paie
   pour toutes les suivantes. IGDB : 24 h (7 jours pour `genres`). ITAD : de 5 min à 30 jours
   selon l'endpoint (`DUREES_ITAD`, `src/secours.js`), **rien** pour les prix. Les réponses en
   POST ont pour clé l'empreinte du pays et de la liste. Ce cache est propre à chaque centre de
   données ; la mémoire commune, plus bas, vaut pour tous.
2. **Deux limites par adresse IP.** `RL_AMONT` (600/min) ne compte que ce qui sort
   vraiment vers IGDB ou ITAD — un cache-hit ne consomme donc rien. `RL_TOTAL` (900/min)
   compte tout, et protège le quota de requêtes du compte Cloudflare, que le Worker
   `torii-api` partage avec celui-ci. Dépassement → **429** avec `Retry-After`.

La version web passe par `torii-store`, donc par une adresse commune : `RL_WEB` borne le service,
`RL_COMPTE` chaque compte, `RL_VISITEUR` chaque connexion internet sans compte, et `RL_VISITEURS` tous
les visiteurs ensemble. Une foule de visiteurs ne prend donc pas la part des joueurs. `store/` dit pour
qui il demande dans `x-torii-part` ; l'en-tête ne sert qu'à restreindre, l'envoyer soi-même ne donne rien.
Comme les autres, ces limites ne comptent que ce qui part vraiment vers ITAD.

Calibrage : le client se throttle déjà à 300 ms par appel, et une recherche par nom coûte
au plus deux appels — le plafond d'un Torii légitime est donc d'environ **200 appels/min**,
atteint seulement au tout premier lancement d'une grosse bibliothèque hors Steam. Les
limites laissent 3× cette marge, pour que plusieurs joueurs derrière la même IP
(colocation, réseau familial, campus) ne se gênent pas.

`PROXY_TOKEN` (secret optionnel) n'est **pas** une protection : il coupe le proxy pour tout
ce qui n'envoie pas le jeton, donc aussi pour toutes les versions de Torii déjà installées.
C'est un interrupteur d'urgence, à n'utiliser que pour fermer la porte en attendant mieux.

⚠️ L'enjeu n'est pas la facture — tout tient sur l'offre gratuite. C'est que **Twitch
révoque l'application IGDB** en cas d'abus : Torii perdrait d'un coup toute sa métadonnée
descriptive, pour tout le monde, sans recours rapide.

## Limites des API amont

- IGDB : **4 req/s**, jusqu'à **500 résultats/requête** (largement suffisant en batch).
- ITAD : 1 000 requêtes par 5 min annoncées, moins si l'adresse e-mail du compte n'est pas vérifiée.
  Mesuré en décembre 2026 : des refus dès une centaine de requêtes en quelques minutes.

## La mémoire commune

Le premier joueur qui demande un jeu paie pour tous les autres (`src/memoire.js`, base D1
`torii-memoire`). La question est découpée **jeu par jeu** : les jeux connus sortent de la base, et les
autres partent vers ITAD en **un seul appel**.

| Réponse | Gardée | De secours, si ITAD refuse |
|---|---|---|
| Prix dans une liste | 20 min | 6 h |
| Prix d'un jeu seul (une fiche) | 5 min | 6 h |
| Abonnements | 6 h | 1 jour |
| Identifiant d'un jeu Steam | 30 jours, 1 jour s'il est inconnu | 90 jours |
| Recherche | 6 h | 6 h |
| Description d'un jeu | 1 jour | 1 jour |

- Une promo terminée n'est jamais rendue, même gardée depuis une minute.
- Toutes les **15 min** (`scheduled`), les jeux demandés au moins deux fois sont rafraîchis, 200 au plus
  et en trois appels au plus. Un jeu que personne ne demande plus en sort. La nuit, le vieux est purgé.
- **Aucune question n'y est écrite** : une recherche a pour clé son empreinte, et rien ne dit qui a
  demandé quoi.
- ⚠️ D1 gratuit : 100 000 écritures par jour **pour tout le compte Cloudflare**, comptes Torii compris.
  Le Worker compte les siennes et s'arrête à 40 000 (`MAX_ECRITURES`) ; il lit toujours.
- Une base absente ou en panne ne coupe rien : le Worker redemande à ITAD.

## Quand ITAD refuse

La clé est la même pour tous les joueurs : un refus (429) les touche tous. `src/secours.js` :

- **met ITAD en pause** pour le centre de données entier, pendant le `Retry-After` annoncé (60 s par
  défaut, 10 min au plus). Plus aucun appel ne part pendant ce temps ;
- **sert la dernière réponse connue** à la même question : 6 h au plus pour des prix, un jour pour le
  reste, offres terminées retirées. Elle part en 200 avec `x-torii-releve` (heure du relevé, Unix en
  secondes) et `x-torii-reprise` (secondes avant de redemander) ;
- sinon **relaie le refus** avec le vrai délai, dans `Retry-After` et `x-torii-reprise`. Ce second
  en-tête dit au client que la pause est tenue ici : il peut poser ses autres questions.

Une panne d'ITAD (5xx, réseau) sert aussi la dernière réponse, sans mettre en pause.

`npx wrangler tail` montre chaque refus, avec les en-têtes de limite d'ITAD et jamais la clé.

```bash
npm test     # node --test, sans réseau ; Node 22.13 au moins (la base tourne sur node:sqlite)
```
