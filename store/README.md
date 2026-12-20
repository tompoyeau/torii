# Torii — la Boutique pour la version web

Worker Cloudflare qui rend, à un navigateur, ce que les commandes `store_*` de l'application
rendent à son interface : mêmes réponses, mêmes noms de champs. Steam choisit les jeux, le
comparateur (IsThereAnyDeal) donne le prix.

> Un navigateur ne peut pas faire ce que fait l'application installée : Steam n'autorise pas les
> appels depuis une page, et le proxy IGDB/ITAD non plus, volontairement. Tout ce qui se fait en
> Rust dans `src-tauri/src/metadata/` pour la Boutique se refait donc ici, côté serveur.

Trois Workers, trois rôles :

| Worker | Détient | Rôle |
|---|---|---|
| `proxy/` | les clés IGDB et ITAD | relaie, sans rien composer |
| `server/` | les comptes | sessions, amis, présence, bibliothèques |
| `store/` (celui-ci) | rien | compose la Boutique, à travers les deux autres |

## Ce que le service garantit

- **Aucune clé, aucun compte ici.** ITAD et IGDB passent par le proxy, la vérification d'un jeton
  par `torii-api`, tous deux en service binding.
- **La Boutique est ouverte aux visiteurs**, une fois passés par un contrôle anti-robot. Sans compte, on a l'accueil, les rayons, la recherche et les
  fiches. Les routes qui servent une bibliothèque ou une wishlist demandent un jeton.
- **Rien de personnel dans ce qui est mémorisé.** Une réponse ne dépend que de la région, de la
  langue et des revendeurs masqués : ce qu'un utilisateur a demandé sert aux autres.
- **Aucun HTML tiers ne sort d'ici.** Les descriptions et configurations de Steam sont converties
  en blocs typés ; seules les images et vidéos des serveurs de Steam sont gardées.

## Le quota du comparateur

🔑 **C'est la ressource la plus fragile, et elle n'est pas à nous seuls.** La clé ITAD est la même
pour le web et pour toutes les applications installées. Mesuré le 01/11/2026 : une vingtaine
d'appels en 4 secondes la saturent pour tout le monde, pendant une à deux minutes.

| Protection | Où | Ce qu'elle fait |
|---|---|---|
| Cache des réponses | `memo` | Dix minutes pour l'essentiel, par région, langue et revendeurs masqués |
| Mémoire commune | `proxy/` | Le proxy garde chaque jeu demandé, pour le web et toutes les applications |
| Vraie adresse du proxy | `versProxy` | Ce qu'une application PC a demandé sert au web, et inversement |
| Pause après un refus | `proxy/` | Plus d'appel pendant `Retry-After`, 60 s par défaut ; `x-torii-reprise` dit quand revenir |
| Prix de secours | `dater` | Le proxy rend sa dernière réponse connue : chaque jeu sort avec l'heure du relevé (`releve`) |
| Plafonds | `proxy/` | Le service entier, chaque compte, chaque visiteur et tous les visiteurs ensemble. `x-torii-part` dit au proxy pour qui on demande |

⚠️ Pour essayer ce Worker sur le vrai comparateur : **pas de rafale**. Au moins 30 secondes entre
deux chargements de page qui ne sont pas déjà en cache.

🔑 **Une réponse incomplète ne se mémorise jamais.** Si une source ne répond pas, la réponse part
quand même, avec l'en-tête `x-torii-partiel: 1`, mais elle ne sera servie qu'à celui qui l'a
demandée. `x-torii-reprise` dit dans combien de secondes revenir, et le front le fait tout seul.

## Routes

Tout est préfixé `/v1`, et tout est en `GET`. `Authorization: Bearer <jeton>` porte le jeton de session
de `torii-api` ; `Authorization: Visite <laissez-passer>` celui d'un visiteur (`POST /v1/visite` de
`torii-api`, voir `server/README.md`). Un visiteur reçoit 401 sur `prices`, `releases`, `owned`, `meta` et
`players`, et les autres routes répondent. Sans l'un ni l'autre, 403 `visite_requise` ; un jeton de session
refusé rend toujours 401.

Paramètres communs : `region` (`FR` ; `US` par défaut), `langue` (`fr` ou `en` ; `en` par défaut),
et `exclus`, répété pour chaque revendeur masqué.

| Route | Commande de l'application | Rend |
|---|---|---|
| `GET /v1/home` | `store_home` | `StoreHome` |
| `GET /v1/shelf?kind=&tag=` | `store_shelf` | `StoreShelfItem[]` |
| `GET /v1/deals?page=&sort=` | `store_deals` | `StoreItem[]` |
| `GET /v1/tags` | `store_tags` | `StoreTag[]` |
| `GET /v1/browse?tags=1,2&sort=&page=` | `store_browse` | `StoreBrowse` |
| `GET /v1/game/{id}` | `store_game` | `StoreGame`, 503 sans le comparateur |
| `GET /v1/extras?appId=&dlc=1,2&tags=3,4` | `store_game_extras` | `StoreExtras` |
| `GET /v1/search?q=` | `store_search` | `StoreItem[]` |
| `GET /v1/suggest?q=` | `store_suggest` | `StoreSuggestion[]` |
| `GET /v1/id-for-steam/{appid}` | `store_id_for_steam` | `{ id }` |
| `GET /v1/share?titre=` | `lien_partage` | `{ lien }` |
| `GET /v1/instant-gaming?titre=&appId=` | `store_instant_gaming` | `{ lien }` : l'adresse du jeu sur Instant Gaming (édition PC, Steam d'abord), `null` s'il n'y est pas, 503 si le site ne répond pas. ⚠️ Une adresse, jamais un prix (accord avec IsThereAnyDeal) ; une semaine de cache |
| `GET /v1/prices?ids=a,b` | `wishlist_all` (prix) | `{ prices: { [id]: … } }` : 200 identifiants ITAD au plus, le front découpe |
| `GET /v1/subs?ids=a,b` | `store_abonnements` | `{ subs: { [id]: Abonnement[] } }` : 200 identifiants ITAD au plus, liste vide = aucun abonnement, 503 si le comparateur ne répond pas |
| `GET /v1/gamepass?titre=Hades` | `store_gamepass_formules` | `{ formules: ["essential", "premium", "ultimate", "pc"] }` : les formules du Game Pass selon Microsoft, liste vide si le jeu n'y est pas trouvé, 503 si Microsoft ne répond pas |
| `GET /v1/releases?appids=1,2` | `wishlist_sorties` | `{ releases: { [appid]: Sortie } }` : 100 appids au plus (Steam refuse une adresse plus longue), le front découpe |
| `GET /v1/owned?appId=` ou `?titre=` | `owned_game_sheet` | `{ fiche }` : `OwnedGameSheet`, `null` sans lien sûr avec Steam |
| `GET /v1/meta?appId=` ou `?titre=` | `enrich_game` | `{ meta }` : le descriptif IGDB, `null` s'il ne connaît pas le jeu |
| `GET /v1/players/{appid}` | `steam_current_players` | `{ joueurs }` |

Les types sont ceux de `src/types.ts`. Une erreur rend `{ error, message }`, avec un code stable :
`non_connecte` (401), `visite_requise` (403), `trop_de_requetes` (429), `indisponible` (503).

La wishlist n'est pas ici : elle vit sur le compte (`server/`), et ce Worker ne retient rien.

⚠️ **Une panne de `torii-api` répond 503, pas 401.** Répondre 401 déconnecterait chaque visiteur qui
passe à ce moment-là.

## Mise en place

Prérequis : `proxy/` et `server/` déployés sur le même compte Cloudflare, sous leurs noms actuels.
⚠️ `proxy/` d'abord : c'est lui qui borne les visiteurs. Puis `server/`, qui leur donne leur laissez-passer.

```bash
cd store
npm install
npx wrangler deploy
```

`wrangler.toml` déclare le domaine `torii-store.topo-host.com` et les pages autorisées à appeler
le Worker depuis un navigateur (`ORIGINES`). Il n'y a aucun secret à poser.

⚠️ wrangler 4 obligatoire : wrangler 3 ignore les limites sans rien dire. Le Worker répond 500
« mal configuré » si un binding manque.

## Développer

```bash
npm test
```

Les tests tournent hors réseau, sous Node, sans rien à installer. Ils reprennent ceux de
`src-tauri/src/metadata/`, avec les mêmes relevés de réponses réelles.

🔑 **Le Rust reste la référence**, et les deux doivent dire la même chose : un changement de règle
dans `store.rs`, `vitrine.rs`, `fiche.rs` ou `igdb.rs` se reporte ici. Les
fonctions portent les mêmes noms, pour qu'on s'y retrouve de l'un à l'autre.

Ce qui diffère, et pourquoi :

- **La région et la langue sont passées en argument** (`ctx`), au lieu d'un état global : ici, les
  requêtes de deux utilisateurs différents tournent dans le même processus.
- **Pas de repli jeu par jeu pour les identifiants ITAD.** L'application le garde pour un proxy
  pas encore à jour ; ici, le proxy est déployé d'avance, et le repli serait une rafale.
- **`appdetails` n'est demandé qu'une fois par fiche**, là où l'application l'appelle deux fois :
  une réponse sert à la fiche Steam et à la description traduite.
- **La taille d'installation n'est pas demandée** à `api.steamcmd.net` : la fiche Boutique ne l'affiche pas.
