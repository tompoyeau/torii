# ARCHITECTURE.md — Torii

Launcher de jeux type Playnite, plus joli. **Tauri 2 + Vue 3 + TypeScript**, Windows.
Agrège jeux **installés** (fichiers locaux) et **possédés** (comptes en ligne), dont toute
la **bibliothèque familiale Steam**. Voir `README.md` pour la vue d'ensemble utilisateur.

## Commandes

```bash
npm run tauri dev                    # app complète (rebuild Rust auto au save)
npm run dev                          # frontend seul (données mock de secours)
npx vue-tsc --noEmit                 # type-check front (à lancer après toute modif front)

# Depuis src-tauri/ :
cargo check                          # compile-vérifier le natif
cargo test --lib                     # tests unitaires (parseurs)
cargo run --example scan             # jeux installés détectés
cargo run --example community        # jeux possédés + famille (via session stockée)
cargo run --example raccourci        # ce que l'ajout manuel tire d'un fichier ou des raccourcis du PC
cargo run --example suggestions      # les jeux que « Trouvés sur ce PC » proposerait
```

⚠️ **`cargo` n'est pas dans le PATH par défaut** dans un shell frais :
`export PATH="$HOME/.cargo/bin:$PATH"` avant tout cargo.

## Architecture

- **Front `src/`** : `types.ts`, `data/` (games.ts = fetchGames/enrichGames + mock, platforms.ts),
  `lib/` (tauri.ts pont commandes, covers.ts), `composables/` (useLibrary, useUi, useTheme),
  `components/` (AppShell, TopBar, VueBibliotheque, GameCard, GameDetail, SettingsView,
  ControlesFenetre, EtatJoueur).
- **Natif `src-tauri/src/`** : `lib.rs` (commandes + fenêtre login), `models.rs` (GameDto/GameMeta),
  `platforms/` (scan INSTALLÉS : steam/epic/gog/manual + agrégation `scan_all`),
  `accounts/` (POSSÉDÉS : secrets.rs = credentials.json, steam.rs = session/famille),
  `metadata/` (enrichissement Steam Store).
- Flux : front `fetchGames()` → commande `scan_library` → `platforms::scan_all` fusionne
  installés ∪ possédés (comptes) ∪ manuels, dédoublonné par id `"<plateforme>:<cible>"`.
- 🔑 `merge_owned` : un jeu **installé** Epic/GOG (scan local des manifestes/registre) n'a PAS de
  jaquette — seul le compte en ligne l'a. Donc merge_owned backfille `cover_url`/`hero_url` (+ playtime,
  last_played) depuis l'entrée possédée. Sinon Fortnite & co (installés) restent sans image. (Steam
  installé a déjà sa cover CDN par appid, pas concerné.)

## Conventions

- Rust : `GameDto`/`GameMeta` en `#[serde(rename_all = "camelCase")]` (le front reçoit du camelCase).
  Champs optionnels avec `#[serde(default)]`. `GameDto` dérive `Default` → construire avec
  `GameDto { ..Default::default() }`.
- Vue : `<script setup lang="ts">`, styles scoped, tokens CSS globaux dans `style.css`
  (thème clair/sombre via variables). Le modèle `Game` a beaucoup de champs **optionnels**
  (un scan local ne fournit pas genre/année/desc) → toujours garder les gardes `v-if`.
- Le front doit rester fonctionnel hors Tauri (navigateur) : les appels `invoke` sont
  try/catch → repli sur données mock. Ne pas casser ce chemin.
- Config/secrets stockés dans le dossier config de l'app (`%APPDATA%\fr.torii-app.torii\`).
- ⚠️ **L'identifiant `fr.torii-app.torii` (`tauri.conf.json`) ne change plus.** Il nomme ce
  dossier et celui de WebView2 (`%LOCALAPPDATA%`, où vivent les connexions aux launchers et le
  `localStorage`) ; l'éditeur (`bundle.publisher`, « Torii ») nomme la clé de registre de
  l'installeur. Jusqu'à la 0.30, c'était `com.tompo.ludo` (éditeur « tompo », déduit de
  l'identifiant) : `demenagement.rs` renomme les deux anciens dossiers au premier démarrage,
  **avant** le `Builder` (la WebView créerait sinon un profil vide), en réessayant pendant 3 s
  (processus WebView2 de l'ancienne version encore ouverts) ; à défaut, copie des réglages,
  et le profil WebView2 est perdu (seules les connexions web aux launchers se refont). Un
  nouveau dossier existant n'est jamais écrasé. DPAPI ne dépend pas de l'identifiant :
  `credentials.dat` se relit tel quel. Aucun chemin absolu vers ces dossiers n'est stocké.
- 🔒 **Les identifiants sont chiffrés au repos** : `accounts/secrets.rs` écrit `credentials.dat`
  via **DPAPI** (`CryptProtectData`, portée utilisateur + entropie applicative), en FFI directe
  sur `crypt32` (pas de nouvelle dépendance). Un ancien `credentials.json` en clair est migré
  puis **supprimé** au premier chargement. Un blob illisible (autre compte Windows, fichier
  copié) → identifiants vides, l'utilisateur se reconnecte ; on ne supprime rien.
- **Bibliothèque affichée avant le réseau** : `scan_library` persiste son résultat
  (`platforms/library_cache.rs` → `library_cache_v1.json`), et `cached_library` le relit
  instantanément. Le front (`useLibrary.load`) affiche ce cache puis le remplace par le scan
  frais — d'où l'écran de démarrage qui s'efface en ~0,3 s au lieu d'attendre Steam/GOG/Epic.
  Le repli cache ne joue qu'au **premier** chargement (pas sur `reload()`), et n'écrase jamais
  un scan frais déjà arrivé.
- 🔑 **Revendeurs masqués : le filtre est côté RUST.** La vitrine, la recherche et la wishlist
  ne renvoient qu'UN prix par jeu (la meilleure offre) — le front n'a donc rien à re-filtrer et
  ne le peut pas. `metadata::store::cheapest(entry, excluded)` est le seul endroit qui choisit
  une offre ; `deals()` re-tarife en plus les jeux dont l'offre ITAD vient d'un revendeur masqué
  (un appel groupé). Seule la fiche produit reçoit toutes les offres et filtre côté front (elle
  affiche les masquées dans un repli « réafficher »).

## Pièges de plomberie (NE PAS refaire les erreurs)

- 🔑 **Écriture wishlist Steam : `store.steampowered.com/api/addtowishlist` est MORT.**
  Mesuré : il répond `200 {"success":false,"wishlistCount":0}` même avec un cookie store
  fraîchement régénéré et correctement typé (`aud: ["web:store"]`), donc l'échec est
  silencieux. L'écriture passe par `IWishlistService/AddToWishlist/v1` et
  `RemoveFromWishlist/v1` (form `access_token` + `appid`, réponse
  `{"response":{"wishlist_count":N}}`) — la même famille d'API que la lecture
  `GetWishlist`, avec le même jeton de session (`accounts::steam_access_token`). Vérifié en
  aller-retour réel : ajout 46→47, retrait 47→46.

- 🔑 **La capsule Steam `library_600x900` n'existe PAS pour tout jeu** : mesuré sur une
  wishlist réelle, **22 jeux sur 43** renvoient un 404 (nouveautés, jeux non sortis). Toute
  jaquette construite depuis `cdn…/{appid}/library_600x900.jpg` doit donc avoir un repli.
  La wishlist demande donc à Steam l'adresse de la vraie capsule (`metadata/fiches_wishlist.rs`,
  `GetItems` par cent jeux, gardé 7 jours), et `WishlistItem` porte en plus `cover_fallback_url`
  (boxart ITAD, dont l'adresse se déduit de l'identifiant) : le front enchaîne capsule → boxart →
  dégradé.
- **Le fond des cartes à jaquette est mutualisé** dans `style.css` (`.cover-card` : rayon,
  ombre, survol, image, voile, titre incrusté, pastille de remise). Bibliothèque, Boutique
  et Wishlist l'utilisent ; chaque vue n'ajoute que ce qui lui est propre. Ne pas redéclarer
  `.cover`/`.cover-title` en scoped dans une vue : les trois grilles avaient divergé comme ça
  (rayon 12 vs 16, pas d'ombre, survol deux fois plus court, titre absent de la jaquette).
- 🔑 **Une classe partagée entre plusieurs vues vit dans `style.css`, jamais dans un
  `<style scoped>`.** `.chip` (puces de tri, filtres, « rafraîchir ») n'était déclarée que
  dans AppShell et StoreView : elle s'affichait donc en **bouton Windows brut** dans la
  bibliothèque d'un ami, dans « En commun » et dans la Wishlist, qui n'en déclaraient que
  les variantes (`.chip.refresh`). Un scoped ne porte QUE sur les éléments du composant —
  un enfant n'en hérite pas.
- **Les recherches locales passent par `ChampRecherche.vue`** (Wishlist, En commun, bibliothèque
  d'un ami) : le dessin de la recherche du bandeau (loupe, fond, arrondi, croix), plus basse pour
  s'aligner sur les puces. `type="text"` avec notre croix, et `data-recherche` pour Ctrl+F.
  Chaque vue avait son champ nu, d'un autre fond et sans loupe.
- 🔑 **`.cover-card` porte `width: 100%`, et ce n'est pas redondant.** La carte est un
  `<button>`, donc elle se dimensionne sur son contenu. Posée directement dans la grille
  elle est étirée par elle (bibliothèque, Boutique, Wishlist : rien ne se voyait) ;
  enveloppée dans un `<div>` — `FriendLibraryView` et `CommonView` mettent chaque carte
  dans une `.cell` pour lui accoler leurs pastilles — elle retombait sur la largeur de son
  texte, et chaque jaquette prenait la taille de sa ligne « Steam · 12 h · Non installé ».

- **Une commande Tauri qui touche au réseau ou au disque DOIT être `async` + `spawn_blocking`.**
  Une commande synchrone s'exécute sur le **thread principal** (`body_blocking` dans
  `tauri-macros`) : elle y bloque la boucle d'événements → fenêtre « ne répond pas », tray
  inerte, et toute opération `run_on_main_thread` mise en file derrière. C'était le cas de
  `scan_library` (scan complet, réseau des comptes compris) jusqu'à la correction.
- **Un scan n'est pas une lecture locale.** `platforms::scan_all` rejoue toute la séquence
  réseau des comptes, dont un refresh GOG qui **fait tourner** le refresh token. Ne jamais
  l'appeler pour « savoir quels jeux existent » : `scan_library` mémorise son résultat dans
  l'état `LastScan`, que `enrich_igdb` réutilise. Deux scans concurrents = token GOG grillé :
  tout relevé passe par `libwatch` (verrou `RELEVE`), voir « Veille de la bibliothèque ».
- **`@tauri-apps/api` s'importe sans erreur dans un navigateur nu** : c'est `invoke` qui échoue
  (il lit `window.__TAURI_INTERNALS__`). Le pont `lib/tauri.ts` teste donc ce global
  (`hasTauriRuntime`) pour distinguer « hors Tauri » (repli silencieux) d'une commande qui a
  vraiment échoué (`console.error`) — les envelopper dans un même `try/catch` déguisait les
  erreurs backend en mode preview, mocks compris.
- **Les cinq flux de login passent par les mêmes briques** (`open_login_window`,
  `probe_login_window`, `poll_login_window`, `wait_for_capture`, `capture_channel`,
  `forget_credentials` dans `lib.rs`). Ajouter un launcher = fournir son URL, son script de
  capture et sa sonde, pas recopier 60 lignes.

## Pièges Steam déjà résolus (NE PAS refaire les erreurs)

- **`connect_steam` doit être `async`** : une commande sync bloque le thread principal → la
  WebView de login reste **blanche**. La lecture des cookies WebView2 doit se faire **sur le
  thread principal** (`run_on_main_thread` + canal), le polling sur `spawn_blocking`.
- **`dynamicstore/userdata` renvoie une 302** qui pose les cookies `steamCountry`/`Steam_Language`
  requis sur la requête rejouée. Avec `ureq::builder().redirects(0)`, la 302 revient en **`Ok`**
  (statut 3xx, pas `Err`) → lire `resp.all("set-cookie")`, réinjecter, rejouer (cf. `fetch_text`).
  ⚠️ Il exige un cookie **du magasin** : celui de la communauté y passe pour anonyme
  (`rgOwnedApps` vide). Voir « Fiche d'un jeu de la bibliothèque ».
- **La page perso des succès est une application React depuis octobre 2026** : plus de
  `achieveRow` à lire, tout est dans le JSON `valve-ssr-data` (voir « Fiche d'un jeu de la
  bibliothèque »). Sa langue suit le cookie `Steam_Language`, plus `?l=`.
- **`ISteamApps/GetAppList` keyless est RETIRÉ** (404/403). Ne pas s'en servir pour les noms.
- **`?xml=1` de la page de jeux est MORT** (302 login, même profil public). La page React
  n'embarque que ~8 jeux récents. **Solution retenue** : un JWT Web API, puis la Web API avec
  `access_token=<jwt>`.
- 🔑 **Le jeton Web API, c'est le JWT du cookie `steamLoginSecure` lui-même**
  (`<steamid>||<jwt>`, `steam::session_access_token`) : `api.steampowered.com` l'accepte en
  `access_token=` pour la bibliothèque familiale, `GetOwnedGames` et la wishlist, que son `aud`
  soit `web:store` ou `web:community` (vérifié le 03/12/2026). Aucun appel réseau : on lit son
  `exp` et on régénère la session s'il expire dans moins de 5 minutes. Ordre dans
  `accounts::steam_access_token` : magasin stocké → communauté stockée → magasin régénéré →
  communauté régénérée.
  **Ne plus chercher le jeton dans une page Steam** : la page des jeux de la communauté n'a plus
  de `WebAPIToken` depuis fin novembre 2026, et `store.steampowered.com/pointssummary/ajaxgetasyncconfig`
  renvoie la page d'accueil du magasin depuis début décembre 2026. Les deux fois, la bibliothèque
  Steam est retombée sur `dynamicstore` (« App <id> », ni famille ni temps de jeu) et les jeux
  des amis ne se sont plus mis à jour.
- 🔑 **Un cookie par domaine, jamais l'un à la place de l'autre.** `steam_login_secure` = magasin,
  `steam_community` = communauté, chacun régénéré par son propre `settoken`
  (`refresh_store_cookie` / `refresh_web_cookie`). En novembre 2026, le renouvellement rangeait le
  cookie communauté dans les deux : quand la communauté a lâché, le repli par le magasin est devenu
  anonyme et la bibliothèque Steam s'est vidée. Le repli `dynamicstore/userdata` ne donne que des
  appids : les cartes s'appellent alors « App <id> » jusqu'à l'ouverture de leur fiche.
- **Jeux possédés + famille** : `IFamilyGroupsService/GetFamilyGroupForUser` → `GetSharedLibraryApps`.
  `app_type` y est **numérique** (1 = jeu ; tout est déjà jeux-only, pas de DLC).
  `rt_playtime` est en **minutes**. `owner_steamids` = strings (steamid > 2^53).
- **`appdetails` ne supporte pas le multi-appid** (renvoie seulement le 1er) et est **bridé**
  (~1 req/1.5s) → inutilisable pour nommer/typer des centaines de jeux. D'où l'approche WebAPI.
- Le profil Steam doit avoir « Détails du jeu » **public** pour que les possédés remontent.
- **DURÉES D'EXPIRATION (mesurées sur tokens réels)** : Steam cookie web `steamLoginSecure` = **~24 h**
  (JWT, pas d'auto-refresh → biblio famille casse chaque jour) ; GOG access = 1 h / refresh long
  (jusqu'à révocation) ; Epic access = 36 h / refresh = **365 j**. GOG+Epic OK (on redérive l'access
  à chaque scan via le refresh token stocké) ; Steam était le seul à casser quotidiennement.
- **Refresh token Steam (~200 j)** : `connect_steam` réunit des candidats, puis garde le premier
  qui régénère vraiment une session (`refresh_web_cookie`, rejeu `finalizelogin` → `settoken` ;
  `GenerateAccessTokenForApp` refuse nos tokens web). Candidats, dans l'ordre : le cookie
  `steamRefresh_*` que Steam pose sur `login.steampowered.com` (`<steamid>||<jwt>`, lu par le
  gestionnaire de cookies du WebView), puis ce que `STEAM_CAPTURE_JS` a vu passer (`nonce` d'un
  `FormData`, corps de `finalizelogin`, réponse de `PollAuthSessionStatus`), remonté par
  `document.title`. La reconnexion du 28/11/2026, sur la nouvelle page de connexion React de Steam,
  n'avait rien capté par le script seul. Le journal note ce qui a été obtenu (« connexion Steam :
  session magasin …, communauté …, refresh token … »).

## Comptes possédés — GOG (fait)

- **OAuth GOG Galaxy** (`accounts/gog.rs`) : client public `46899977096215655` (client_id +
  client_secret, les mêmes que tous les outils GOG open source — identifient l'app, pas l'user).
  `connect_gog` ouvre une `WebviewWindow` sur `auth.gog.com/auth`, **poll l'URL** (pas un cookie)
  jusqu'à la redirection `embed.gog.com/on_login_success?code=…`, échange le code contre des jetons.
- On stocke **seulement le refresh token** (`gog_refresh_token`) : l'access token expire en ~1 h,
  redérivé à chaque sync. GOG **fait tourner** le refresh token → `owned_games` persiste le nouveau.
- Jeux via `embed.gog.com/account/getFilteredProducts?mediaType=1&page=N` (Bearer token, paginé) :
  jeux-only, titres inclus. Jaquette portrait = `https:{image}_glx_vertical_cover.jpg` (transform CDN
  vérifiée). `image` de getFilteredProducts = préfixe `//images…/hash` sans extension.
- **Temps de jeu GOG** ✅ testé (compte réel : Witcher3 74h, Cyberpunk 62h) : `owned_games`
  fait UN appel bulk `gameplay.gog.com/users/{user_id}/statistics` (Bearer) → objet clé=game_id,
  valeur `{playtime (minutes), last_session (ISO), achievements?}`. `user_id` vient de la réponse
  du refresh token (peut être string OU number > 2^53). `last_session` ISO→Unix via `parse_iso_to_unix`
  (algorithme days_from_civil, testé). Appliqué par id produit dérivé de `GameDto.id` (« gog:<id> »).
- Lancement d'un jeu GOG **possédé non installé** (id produit numérique) → `goggalaxy://openGameView/{id}`.
- 🔑 Enrichissement GOG : utiliser l'id produit tiré de `game.id` (« gog:<id> »), PAS `launch_target`
  (= chemin exe pour un jeu installé). Sinon les jeux GOG installés ne s'enrichissent pas.
- 🔑 PIÈGE RÉSOLU (logins sociaux) : les boutons Google/Steam/Discord de GOG sont des
  `<a target="Login" class="ext-acc-*-popup-login">` → ils appellent `window.open`. Une
  `WebviewWindow` Tauri **ignore les popups par défaut** → le clic ne fait rien. Fix :
  `.on_new_window(|_,_| tauri::webview::NewWindowResponse::Allow)` sur le builder (WebView2
  crée la popup en partageant la session). Vaudra aussi pour les logins sociaux Epic.
- ⏳ NON testé end-to-end (login réel requis, `npm run tauri dev`). Compile + type-check + carte
  SettingsPanel fonctionnelle vérifiés.

## Compte Xbox — `accounts/xbox.rs`

Les jeux PC **déjà lancés** sur le compte (Store et Game Pass), installés ou non. Les jeux installés,
eux, sont relevés sans compte (`platforms/xbox.rs`).

- **Application inscrite chez Microsoft** (« Torii », comptes personnels, client public) : `CLIENT_ID`
  n'est pas un secret. `connect_xbox` ouvre la page officielle de Microsoft, en PKCE, et surveille
  l'adresse jusqu'à `…/oauth2/nativeclient?code=…`. On ne garde que `xbox_refresh_token`, que Microsoft
  fait tourner à chaque usage.
- 🔑 Portée `XboxLive.signin offline_access` : avec `XboxLive.offline_access`, cette autorité répond
  `server_error` sans explication.
- Jetons : Microsoft → `user.auth.xboxlive.com` → `xsts.auth.xboxlive.com`, puis
  `Authorization: XBL3.0 x=<uhs>;<jeton>`. Compte sans profil Xbox : `XErr` 2148916233, dit à la connexion.
- Jeux : `titlehub…/titlehistory/decoration/detail,image`. Retenus : type `Game`, appareil `PC`, et un `pfn`
  (famille du paquet). Les entrées sans `pfn` viennent d'autres launchers, vus par la Game Bar. Temps de jeu
  par lots de 50 via `userstats.xboxlive.com/batch` (`MinutesPlayed`).
- ⚠️ **Un historique, pas une liste d'achats** : un jeu jamais lancé n'y est pas, et rien ne distingue un jeu
  acheté d'un jeu du Game Pass. D'où `owned: false`. Les vraies listes d'achats sont réservées aux
  éditeurs (`collections.mp.microsoft.com` répond vide). L'état de l'abonnement n'est ni lu ni demandé : le
  champ `hasGamePass` du profil, non documenté, n'est pas fiable.
- 🔑 **Un jeu Xbox n'est jamais à soi, sauf si l'utilisateur le dit** (interrupteur « Acheté sur Xbox » de la fiche, ou clic droit, gardé
  dans `xbox_purchased.json`) : c'est la seule source de `owned` pour cette plateforme (`marquer_achats_xbox`).
  Côté interface, `xboxAccess` ; `estAMoi` (`data/games.ts`) est la seule définition de « mes jeux », commune à la
  vue, à la Boutique et à « En commun ». Une copie à soi sur un autre launcher l'emporte.
- **Amis et version web** : un jeu Xbox pas dit acheté n'est pas envoyé (`libsync::diffusable`), la liste déposée
  étant « ce que je possède ».
- **Vue « Xbox »** : le même filtre que la plateforme, à côté de « Famille », affichée s'il y a de tels jeux.
- **Repère « Game Pass »** : le PC Game Pass comprend le jeu aujourd'hui (`au_game_pass`, par identifiant de
  produit). Il parle du jeu, pas de l'abonnement, et disparaît une fois le jeu dit acheté. 🔑 La liste PC du
  catalogue ne suffit pas : elle cite parfois un lot (« Avowed Standard Edition ») ou une réédition au lieu du
  produit lancé. Pour un jeu absent de la liste, `gamepass::inclus_pc` lit sa licence au Store, qui nomme les
  abonnements qui le débloquent (PC Game Pass : `CFQ7TTC0KGQ8`). Réponses gardées 24 h dans `gamepass_cache_v2_*`.
- **Instantané** `xbox_library_v2.json`, rafraîchi à chaque relevé en ligne, gardé si Xbox ne répond pas ou
  répond vide. La fusion par id le réunit aux jeux installés. Les paquets d'ancien format (sans
  `MicrosoftGame.config`) y sont marqués installés, le compte étant seul à savoir que ce sont des jeux.
- Non installé : la cible est l'identifiant de produit, et « Installer » ouvre la page du jeu dans l'appli Xbox.
- Titres nettoyés (`titre_propre`) : « Fallout 4 (PC) » empêcherait la fusion avec un autre launcher.

## Comptes possédés — Epic (fait, calqué sur Legendary/Heroic)

- **OAuth Epic Launcher** (`accounts/epic.rs`) : client public `34a02cf8f4414e29b15921876da36f9a`
  (+ secret), Basic auth précalculé en base64. Token endpoint
  `account-public-service-prod03.ol.epicgames.com/account/api/oauth/token` (POST form,
  `token_type=eg1`). On stocke `epic_refresh_token` (access token ~8 h, redérivé à chaque sync).
- 🔑 CAPTURE DU CODE : Epic ne redirige pas avec `?code=` dans l'URL — il renvoie un **JSON**
  `{authorizationCode}` sur `/id/api/redirect`. Donc `connect_epic` ouvre la fenêtre sur `login_url()`
  (login?redirectUrl=…/id/api/redirect?clientId=…&responseType=code), injecte `EPIC_CAPTURE_JS`
  (`initialization_script`) qui lit le code dans `document.body.innerText` et le met dans
  `document.title` = `torii-epic:<code>`, capté via `.on_document_title_changed` → canal mpsc.
  Plus `.on_new_window(Allow)` pour les logins sociaux. Poll code/fermeture jusqu'à ~3 min.
- Jeux : `launcher-public-service-prod06…/launcher/api/public/assets/Windows?label=Live` (Bearer)
  → {appName, catalogItemId, namespace}. Filtre `namespace=="ue"` écarté. Résolution titre/jaquettes
  via `catalog-public-service-prod06…/catalog/api/shared/namespace/{ns}/bulk/items?id={id}` : jeu de
  base = catégorie **`games`** présente (🔑 filtre positif — les assets UE/Fab Marketplace ont
  `plugins`/`asset-format`, jamais `games`) ET pas de `mainGameItem` (DLC) ET pas de `mods`.
  🔑 DÉDUP par `catalogItemId` : un asset marketplace a 1 exemplaire par version de moteur (mêmes
  catalogItemId/titre, appName `_5.3`/`_5.4`…) → sans dédup, x10 doublons. Cache versionné
  `epic_catalog_cache_v2.json` (v2 = filtre `games`). 🔑 Jaquette = `keyImages` type
  **`DieselGameBoxTall`** (portrait) et **`DieselGameBox`** (paysage/hero) — PAS DieselStoreFront*.
  `id="epic:<appName>"` (dedup avec installés), `launch_target=appName`.
- ⚠️ 1 appel catalogue **par jeu** (namespaces uniques). Le user a **436 jeux/DLC Epic** → en
  séquentiel ça bloquait l'app ~2 min au démarrage (perçu comme un crash). Fix : `resolve_all` résout
  **en parallèle** (`RESOLVE_WORKERS=16` via `std::thread::scope`), CACHÉ sur disque
  `epic_catalog_cache.json` (non-jeux cachés aussi ; échec réseau non caché → réessai).
  ✅ 1er scan ~11 s (393 jeux), scans suivants ~2 s (refresh+assets, reste du cache).
- ✅ TESTÉ end-to-end sur compte réel (356 jeux, jaquettes OK). Suit le flux Legendary
  (endpoints/params vérifiés sur sa source + API sondée en live).
- **Temps de jeu Epic** ✅ testé (98/356 jeux) : `fetch_playtime` (1 appel bulk)
  `library-service…/library/api/public/playtime/account/{account_id}/all` (Bearer) → liste
  `{artifactId, totalTime}` (totalTime en **secondes**, artifactId = **appName**). `account_id` vient
  de la réponse du refresh token (ajouté à `Tokens`). Appliqué par `asset.app_name`.

## Jeux Epic installés — deux launchers (`platforms/epic.rs`)

- 🔑 **Depuis octobre 2026, deux launchers Epic coexistent.** Le nouveau (préversion, appli
  Tauri) reprend les jeux de l'ancien **puis le désinstalle** ; l'ancien reste téléchargeable.
  `epic::scan` lit donc les deux et dédoublonne par `epic:<appName>` :
  - ancien : manifestes `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item` (dossier
    supprimé par la migration) ;
  - nouveau : journal `%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl`.
- Le journal : ligne 1 = en-tête (`version`, `entries`), puis **une ligne par écriture**. La
  dernière ligne d'un `installationId` l'emporte, une ligne `deleted` (« tombstone ») le retire,
  et à `artifactId` égal on garde la dernière installation écrite — les règles du launcher, lues
  dans son exécutable. Écartés : `parentInstallationId` (DLC et composants : Fortnite en a trois),
  `isFab`, `complete: false`, dossier disparu. `artifactId` = l'ancien `AppName`, `itemId` =
  l'ancien `CatalogItemId` → même triplet `namespace%3AitemId%3AartifactId` pour les deeplinks.
- ⚠️ **Le journal n'a ni titre ni taille.** Titre = copie de l'ancien manifeste gardée pour les
  jeux repris (`import-scan\v1-items\<installationId>.item`), sinon le nom du dossier marqué
  `provisional_title` (champ interne, `serde(skip)`), que `merge_owned` remplace par le titre du
  compte. Taille = `dir_size` du dossier, mémorisée par installation + version (le relevé local
  est rejoué par `procwatch` à chaque exécutable inconnu).
- Inchangé : protocole `com.epicgames.launcher://` (le nouveau launcher le réenregistre, même
  `EpicGamesLauncher.exe`), connexion du compte (service web) et temps de jeu (API).
- Ne PAS utiliser l'API locale du nouveau launcher (`api.json` : port + secret) : non documentée.

## Enrichissement à la demande (fait)

- Commande `enrich_game(id, platform, launch_target, title)` → `metadata::enrich_one`, appelée à
  **l'ouverture de la vue détail**. (L'enrichissement en masse `enrich_metadata` / `enrich_covers`
  a été supprimé : plus aucun appelant depuis le passage à l'enrichissement à la demande + IGDB.) Même cache disque `metadata_cache.json`, clé = id du jeu.
- Sources par plateforme (`metadata::fetch`) : **Steam** = `steam_store::appdetails` ;
  **GOG** = `gog_store::product` (API v2 publique `api.gog.com/v2/games/{id}`, UN appel → description
  HTML nettoyée + tronquée, captures via URL templatée `{formatter}`→`product_card_screenshot_748`,
  hero = 1re capture en `1600`, développeur, année via `globalReleaseDate`, genre via `tags`) ;
  **Epic/manuel** = repli recherche Steam par titre.
- **Taille des jeux non installés** : `GameMeta.size_gb`. GOG = champ `size` de l'API v2 (en **Mo**,
  ÷1024 → Go, gratuit dans l'appel d'enrich) — testé (Witcher3 80 Go). Steam = 2e appel à l'API tierce
  publique **api.steamcmd.net** (`steam_store::install_size_gb`) : somme des `manifests.public.size`
  des dépôts Windows, hors DLC (`dlcappid`) et hors langues ≠ anglais → **estimation indicative**
  (Portal2 11.9 Go, Witcher3 44 Go). Appelée seulement si `!installed` (d'où le param `installed`
  de `enrich_game`). Appliqué si `size_gb == 0` (n'écrase pas la taille disque réelle d'un installé).
  Front : stat row « Taille », gros chiffre « sur le disque » (installé) / « taille du jeu » (sinon).
- ⚠️ Cache métadonnées **versionné** : `metadata_cache_v2.json` (incrémenter le suffixe à chaque
  évolution du schéma `GameMeta` — ici ajout `size_gb` — pour ignorer les anciennes entrées).
- Front : `useLibrary.ensureEnriched(id)` (une fois/jeu, anti-doublon `enrichedIds`, fusion réactive
  sans écraser l'existant, résout les titres « App <id> »), déclenché par un `watch` sur
  `selectedGameId` dans GameDetail.vue. `enrichingId` → état « Chargement des détails… ».
- **Visionneuse de captures** (GameDetail.vue) : clic sur une capture → lightbox plein écran
  (`.lightbox`, `zoomIndex`), flèches ←/→ pour naviguer, Échap/clic fond pour fermer. Les captures
  GOG sont récupérées en `product_card_screenshot_748_2x` pour un zoom net.

## Liste d'exclusion / jeux masqués (fait)

- Masquer un jeu non désiré ou un doublon cross-plateforme. Persisté dans `hidden.json`
  (`platforms/id_set.rs` : `HIDDEN.load(dir)` / `HIDDEN.set(dir, id, on)` → liste d'ids ; le même
  module sert aux favoris `FAVORITES` et aux revendeurs masqués `EXCLUDED_STORES`). `scan_all` marque
  `GameDto.hidden` d'après cette liste. Commande `set_game_hidden(id, hidden)` → liste à jour.
- Front : `Game.hidden`, `useLibrary.setHidden(id, hidden)` (maj réactive + persiste). `matches()`
  cache les masqués de toutes les vues SAUF le filtre `"hidden"` (qui ne montre qu'eux). Bouton
  œil-barré au survol des cartes (`GameCard`, `@click.stop`), filtre sidebar « Masqués » (visible
  si count>0), compteurs sidebar excluent les masqués. Testé : hide/unhide roundtrip (Rust) + UI.

## Fusion des doublons cross-plateforme (fait)

- Un même jeu possédé sur plusieurs launchers → **une seule carte** avec plusieurs `sources`
  (`Game.sources: {platform, launchTarget, installed}[]`). Front-only : `mergeDuplicates()` dans
  `data/games.ts`, appelé dans `useLibrary.load` après `fetchGames`.
- Rapprochement par **titre normalisé strict** (`titleKey` : minuscules + alphanumérique seul, retire
  ™®/ponctuation/espaces). Fusion seulement si ≥2 plateformes distinctes et clé ≥3 car (anti-collision
  sur titres courts). Ex : « The Witcher 3: Wild Hunt » (Steam) + « THE WITCHER 3: WILD HUNT™ » (Epic)
  → même clé. ⚠️ Tradeoff assumé : 2 jeux différents au même titre exact fusionneraient (rare).
- Carte primaire = installé d'abord, puis avec jaquette, puis ordre plateforme. `installed` = un des
  sources installé ; `hoursPlayed` = max ; `sizeGb` = source installée. `matches()`/compteurs sidebar :
  un jeu fusionné apparaît sous CHACUNE de ses plateformes (`sources.some`).
- Détail : bouton « Jouer » avec chevron → menu **« Jouer depuis… »** (une entrée par source, badge
  installé/non). `launchSource(platform, target)`. Carte : sous-titre « Steam · GOG · … ». Testé UI + algo.

## Riot Games (fait — installés uniquement)

- Riot = jeux **gratuits** → pas de bibliothèque possédée, pas d'API tierce de librairie/temps de jeu
  (RSO réservé aux devs approuvés). Donc **scan installé + lancement** seulement (pas de login).
- `platforms/riot.rs` : lit `%ProgramData%\Riot Games\RiotClientInstalls.json` (`associated_client` =
  dossiers installés, `rc_live`/`rc_default` = chemin `RiotClientServices.exe`). Catalogue fixe `KNOWN`
  (marqueur chemin → titre + id produit) : valorant, league_of_legends, bacon (LoR), teamfighttactics.
  `id="riot:<product>"`, `launch_target=<product>`, taille = `dir_size`. Testé : LoL 37.6 Go + Valorant 31 Go.
- Lancement (`platforms::launch` cas `"riot"`) : `RiotClientServices.exe --launch-product=<id> --launch-patchline=live`.
- ⚠️ Pas de jaquette (aucune source en ligne ; gradient de secours) ni temps de jeu. Front : PlatformId
  `"riot"`, couleur `--riot` (#ff4655), icône PlatformIcon, entrée sidebar, `PLATFORM_ORDER`.

## Tri de la bibliothèque (fait)

- Puces de tri fonctionnelles : **Récemment joué** (`lastPlayedAt` desc), **A → Z** (`title`
  localeCompare fr), **Temps de jeu** (`hoursPlayed` desc). État `sort: SortKey` dans `useUi`
  (défaut "recent"), `sortGames()` dans AppShell appliqué après `filtered()`.
- 🔑 `lastPlayedAt` (Unix, pour le tri) ajouté à `Game` en plus de `lastPlayed` (chaîne d'affichage) :
  `fromDto` gardait seulement la chaîne relative. Fusion : `lastPlayedAt`/`hoursPlayed` = max des sources.

## Ubisoft Connect (fait — installés uniquement)

- Comme Riot : biblio en ligne = login + scraping fragile → on fait **scan installé + lancement** seulement.
- `platforms/ubisoft.rs` : registre `HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<gameId>\InstallDir`
  (+ variante sans WOW6432Node). Titre = dernier segment du dossier d'install. `id="ubisoft:<gameId>"`,
  `launch_target=<gameId>`, taille = `dir_size`. Testé : R6 Siege 75 Go, AC Shadows 168 Go, AC Black Flag, Roller Champions.
- Lancement (`platforms::launch` cas `"ubisoft"`) : `open_uri("uplay://launch/<gameId>/0")`.
- Front : PlatformId `"ubisoft"`, couleur `--ubisoft` (#2aa3ee), icône swirl, entrée sidebar, `PLATFORM_ORDER`.
- 😎 « RollerChampions » (Ubisoft) fusionne avec « Roller Champions » (Epic) via le titre normalisé.

## Menu contextuel, ajout manuel, auto-update (fait)

- **Menu contextuel (clic droit)** : `useContextMenu.ts` (singleton `{open,x,y,game}`) + `ContextMenu.vue`
  monté globalement dans `App.vue`. Clic droit sur `GameCard` (`@contextmenu="openContext($event, game)"`).
  Items : Jouer, Voir la fiche, (Ré)favori, Masquer/Réafficher, puis **Désinstaller** (si `installed`) ou
  **Retirer de la bibliothèque** (si `platform==="manual"` → `removeManual`). Position rabattue dans le viewport
  (mesure après `nextTick`). Ferme au clic-fond/Échap/scroll.
- **Ajout manuel d'un jeu** : bouton « Ajouter » dans `TopBar` (ou Ctrl+N) → `useUi.addGameOpen` →
  `AddGameModal.vue`. Tout le détail dans « Ajout manuel d'un jeu » plus bas.
- **Auto-update de l'app** (plugin `updater` Tauri 2) : `useUpdater.ts` (check au démarrage → `available` →
  `downloadAndInstall` avec progression → `relaunch`) + `UpdateBanner.vue` (bannière bas-droite). Silencieux hors Tauri.
  - Rust : deps `tauri-plugin-updater` + `tauri-plugin-process`, enregistrés dans `lib.rs`. Permissions
    `updater:default`/`process:default`/`process:allow-restart` dans `capabilities/default.json`.
  - Config `tauri.conf.json` : `bundle.createUpdaterArtifacts:true` + `plugins.updater` (pubkey + endpoint
    `github.com/tompoyeau/torii/releases/latest/download/latest.json`, `windows.installMode:"passive"`).
  - **Clés de signature** : `~/.tauri/torii-updater.key` (+ `.pub`), mot de passe **vide**, hors repo (gitignore
    `*.key`). Régénérer : `node_modules/.bin/tauri signer generate -w <path> --ci -p ""`.
  - **Release** : `.github/workflows/release.yml` (tauri-action, déclenché sur tag `v*`) build+signe+publie la
    Release Windows avec `latest.json`. Secrets repo : `TAURI_SIGNING_PRIVATE_KEY` (+ password vide). Voir `RELEASE.md`.
  - ⚠️ La v0.1.0 (sans updater) ne s'auto-met pas à jour : 1re install manuelle de la v0.2.0, puis automatique.
    Bumper la version dans les **3** fichiers (package.json, tauri.conf.json, Cargo.toml) à chaque release.

## Installeur et désinstallation (`bundle.windows.nsis`, `src-tauri/windows/hooks.nsh`)

- **Un seul installeur, NSIS** (`bundle.targets: ["nsis"]`), par utilisateur, dans
  `%LOCALAPPDATA%\Torii`. Le `.msi` a été abandonné en 0.30.2 : son désinstalleur ne retirait
  ni les données ni l'entrée de démarrage automatique (qui pointait alors vers un exe disparu).
  Migration des installations `.msi` : leur updater cherche `windows-x86_64-msi` dans
  `latest.json`, ne le trouve plus et prend `windows-x86_64` (le setup NSIS) ; le modèle NSIS
  de Tauri repère l'ancienne installation WiX (même `DisplayName` et `Publisher` dans
  `HKLM\…\Uninstall`) et la désinstalle d'abord (`msiexec`, donc une demande UAC).
- **Ce que le désinstalleur de Tauri fait seul** : exe, `uninstall.exe`, raccourcis (menu
  Démarrer, bureau), AppUserModelId, ligne « Applications installées », valeur `Torii` de
  `HKCU\…\CurrentVersion\Run` (démarrage auto). Hors mise à jour seulement.
- **Les données** (`%APPDATA%\fr.torii-app.torii` : identifiants chiffrés, réglages, caches ;
  `%LOCALAPPDATA%\fr.torii-app.torii` : profil WebView2 avec les connexions aux launchers, ~400 Mo)
  ne partent que si `$DeleteAppDataCheckboxState = 1` (case du modèle, décochée par défaut).
  `NSIS_HOOK_PREUNINSTALL` pose donc la question par une boîte Oui/Non (Non par défaut) quand
  la case n'est pas cochée, et la coche si on répond Oui. Jamais avec `/UPDATE` (l'updater
  désinstalle avant de réinstaller : les données doivent survivre), `/P` ni `/S`.
  `NSIS_HOOK_POSTUNINSTALL` retire en plus `HKCU\…\Notifications\Settings\<identifiant>`, et
  les restes de l'ancien identifiant `com.tompo.ludo` (ses notifications, ses dossiers si le
  déménagement a échoué) — jamais depuis la variante d'essai, ce seraient ceux du vrai Torii.
- **Changement d'éditeur** (« tompo » → « Torii ») : le modèle range le dossier d'installation
  sous `Software\<éditeur>\<produit>` (`MANUPRODUCTKEY`). 🔑 Lors d'une mise à niveau
  manuelle, le choix par défaut est « désinstaller avant d'installer », et le modèle passe au
  désinstalleur le dossier lu dans cette clé (`_?=`) : vide, il partirait sans savoir quoi
  vider. `hooks.nsh` reprend donc l'ancienne valeur (`Software\tompo\Torii`) dans
  `.onGUIInit` (`MUI_CUSTOMFUNCTION_GUIINIT`), avant la page qui s'en sert ; `NSIS_HOOK_POSTINSTALL`
  efface ensuite l'ancienne clé. Le fichier étant inclus avant les `!define` du modèle, la
  nouvelle clé y est écrite en clair (`TORII_CLE`), et un `!error` à la compilation vérifie
  qu'elle égale toujours `MANUPRODUCTKEY`.
- **Images** : icône `icons/icon.ico` (installeur et désinstalleur), `windows/installeur-entete.bmp`
  (150 × 57, en-tête des pages) et `windows/installeur-laterale.bmp` (164 × 314, pages d'accueil
  et de fin). NSIS ne lit que le BMP 24 bits ; elles sont tirées de `public/torii.svg`.
- Le compte Torii en ligne n'est jamais touché par la désinstallation (la boîte le dit).
- **Langues** : `French` puis `English`. NSIS prend la langue de Windows ; le désinstalleur relit
  celle de l'installation (`HKCU\Software\Torii\Torii`, « Installer Language »). ⚠️ Le modèle de
  Tauri ne l'enregistre jamais : sans valeur, le désinstalleur ouvrait un sélecteur « Installer
  Language » (dès qu'il y a deux langues), et la valeur 1033 laissée par d'anciennes versions
  le gardait en anglais. `NSIS_HOOK_POSTINSTALL` l'écrit donc à chaque installation et mise à
  jour. Dans les crochets, le texte se choisit sur `$LANGUAGE` (1036 = français) : un
  `LangString` y est impossible, le fichier est inclus avant les `MUI_LANGUAGE`.
- ⚠️ `hooks.nsh` est en **UTF-8 avec BOM** : sans BOM, NSIS le lit dans la page de code ANSI et
  les accents sortent abîmés.
- Essayer sans toucher à la vraie installation : `npx tauri build --config <json>` avec
  `{"identifier":"fr.torii-app.torii.essai","productName":"Torii Essai","mainBinaryName":"ToriiEssai","bundle":{"createUpdaterArtifacts":false}}`
  (dossier `Torii Essai`, données `fr.torii-app.torii.essai`, valeur Run `Torii Essai`).
  ⚠️ `mainBinaryName` est indispensable : sans lui l'exe s'appelle encore `Torii.exe`, et
  l'installeur comme le désinstalleur d'essai **ferment le vrai Torii** (`CheckIfAppIsRunning`
  cherche le processus par son nom, et le tue sans demander en mode `/S`).
  Les boutons NSIS ne répondent pas à l'`InvokePattern` d'UI Automation : `BM_CLICK` par
  `PostMessage` sur le contrôle (1 = Désinstaller/Fermer, 6/7 = Oui/Non de la question).
  Vérifié le 05/12/2026 : `/S` garde les données ; Oui efface tout (données, Run, entrée,
  raccourci, réglages de notifications, `HKCU\Software\<éditeur>\<produit>`) ; Non ne retire que le
  programme ; `/P /UPDATE` ne demande rien et garde données et démarrage auto.

## Catégories = tags Steam (`metadata/categories.rs`, fait)

Le filtre ne lisait que le **premier genre IGDB** de chaque jeu : 16 catégories pour une
bibliothèque de 930 jeux, écrasées par « Tir » (285) et « Jeu de rôle » (199). Il lit
désormais les **tags Steam** de chaque jeu (Roguelike, Survie, Coop, Monde ouvert…),
plusieurs cochables à la fois. Le `genre` IGDB reste affiché sur la fiche et la vedette.

- **Un seul vocabulaire, celui de Steam**, déjà traduit (`tagdata/populartags/<langue>`,
  le cache des rayons de la Boutique) et le même que dans la Boutique. Trois chemins :
  1. jeu Steam : les tags de son appid ;
  2. jeu acheté ailleurs : l'appid Steam que lui connaît IGDB (`IgdbMeta::steam_appid`,
     lu dans `external_games`) — Epic, GOG, Ubisoft rejoignent les mêmes catégories ;
  3. jeu absent de Steam (Valorant, LoL, WoW) : genres, thèmes, modes et vues IGDB
     convertis par des **tables fermées** (`tags_igdb`, vocabulaires relevés le 24/10/2026,
     un test vérifie qu'aucun identifiant n'est oublié).
- `IStoreBrowseService/GetItems`, `include_tag_count: 20` (le maximum, ce que montre la page
  du jeu) : **200 appids par appel au plus** (300 = URL trop longue, 400). On en demande 150.
  Cache `steam_game_tags_cache_v1.json` : un mois, une semaine pour un jeu sans fiche Steam
  (`success` 15 : retiré de la vente). Écritures sous verrou.
- **Tags jamais catégories** (`EXCLUS`) : contenus (Gore, Violence, Nudité, Contenu sexuel,
  Hentai), appréciations (Super B.O., Addictif, Beau, Épopée, Culte, Mèmes), Accès anticipé.
- **Transport** : `MetaUpdate.tags` dans l'événement `igdb-batch`. Les jeux Steam partent
  d'abord, SEULS (une mise à jour qui ne porte que des tags), avant la passe IGDB qui peut
  durer des minutes. ⚠️ Conséquence côté front (`fillIgdb`) : un champ absent ne doit rien
  effacer — `coverAlt`/`heroAlt` étaient remis à `undefined` par une telle mise à jour.
- **Front** : `useUi.categories: string[]` (ET logique), `CategoryFilter.vue`. Compteurs **à
  facettes** : nombre de jeux qu'on obtiendrait en cochant la catégorie EN PLUS de la
  sélection, calculé sur la liste déjà filtrée (plateforme, recherche, installés) ; les
  catégories qui mèneraient à zéro ne sont pas proposées. Recherche sans accents, Entrée
  coche la première trouvée, flèches pour parcourir, Échap rend le focus au bouton.
- Mesuré le 24/10/2026 sur une vraie bibliothèque de 924 jeux : **97 % catégorisés** —
  836 par leurs tags Steam (dont 314 jeux Epic, 30 Ubisoft, 27 GOG via leur appid), 60 par
  la correspondance IGDB (Riot, Battle.net…), 28 sans rien (serveurs de test, bêtas,
  éditions que personne ne référence). **367 catégories**, dont 315 avec au moins 3 jeux :
  d'où le champ de recherche et les facettes plutôt qu'une simple liste.

### Les mêmes catégories dans la Boutique (`vitrine::parcourir`)

- Bouton « Catégories » collé à la recherche de la Boutique, même menu que la
  bibliothèque (`MenuCategories.vue`, partagé). Cocher remplace l'accueil par les jeux du
  catalogue Steam qui ont TOUS les tags cochés, triés par ventes (pays), notes ou
  nouveautés populaires, par pages de 24 (« Charger plus »), prix du comparateur compris.
- **`IStoreQueryService/Query`** avec `tagids_must_match` (un objet par tag = ET logique)
  donne aussi `metadata.total_matching_records` : le total s'affiche sans appel de plus.
  Mesuré le 24/10/2026 : Coop + Survie = 726 jeux, + Monde ouvert = 251 ; 0,5 à 1 s par
  page, résolution d'ids et prix groupés compris.
- ⚠️ **Valeurs de `sort` relevées à la main** (énumération non documentée) : 10 = ventes du
  pays, 21 = mieux notés, 20 = nouveautés populaires. 40 = date de sortie seule, écarté :
  il remonte des jeux sortis la veille, sans avis. 2 = date croissante, 1 = A→Z. Aucun
  tri par prix (et le prix affiché est celui du comparateur, pas celui de Steam).
- **Le menu** (`store_tags`) suit l'ordre de `tagdata/populartags` (les plus employés
  d'abord) — d'où le champ `ordre` ajouté au cache des noms, redemandé s'il manque —, sans
  les `EXCLUS` des catégories de la bibliothèque ni les tags de logiciels.
- **Un titre OU des catégories** : Steam filtre par tags sans chercher de texte, le
  comparateur cherche un titre sans connaître les tags. Cocher efface la recherche par
  titre ; lancer une recherche par titre décoche tout.
- **Raccourcis** : tags cliquables sous le titre de la fiche produit (`FicheSteam.etiquettes`,
  nom et id ensemble : `tags` et `tag_ids` ne s'alignent pas), « Tout voir » sur le rayon
  par genre. Les deux passent par `useStoreCategories.ouvrir`, qui referme les fiches.
- **Historique** : les catégories cochées font partie de l'étape (`Etape.boutique`) ; le
  retour depuis une catégorie ouverte par un tag ramène à la fiche, et le bouton dit
  « Revenir à : Coop + Survie ».
- Mémoire de 30 min côté front, par région, langue, tri et tags (quota du comparateur
  partagé). Démo web : `tagsDeDemo` / `parcoursDeDemo` sur le relevé de `storeMock.ts`.
- Exemple : `cargo run --example parcourir [tag tag…]` (défaut : Coop + Survie).
- ⚠️ Une grille de résultats montre beaucoup de jeux possédés ET en promo : la pastille
  « Dans ta bibliothèque » (`.coin`) recouvrait la remise (`.badge`) sur une jaquette de
  172 px. Règle commune dans `style.css` (`.cover:has(> .coin) > .badge`) : la remise
  passe dessous. Une jaquette en dégradé avec son titre, c'est une image encore en
  chargement (600×900, `loading="lazy"`), pas une image manquante — vérifié sur PUBG et
  Factorio, qu'on croyait sans visuel.

### Partager un jeu, partager une page (`lib/partage.ts`, `igdb::lien_partage`)

- **Bouton « Partager »** des fiches (bibliothèque : à côté de « Voir dans la boutique » ;
  Boutique : icône seule à droite d'« Acheter chez… », ou au bout des badges sous le titre
  quand aucune boutique ne vend le jeu). Copie la page du jeu à envoyer à un ami :
  **Steam, sinon Epic, sinon GOG, sinon le site officiel**. Avec un appid Steam connu, le
  lien se fait côté front ; sinon `lien_partage` relit la fiche IGDB (`igdb_id` en cache
  pour un jeu de la bibliothèque, recherche par titre exact pour la Boutique) et demande
  ses `external_games` (Steam = 1, GOG = 5, Epic = 26) et `websites` (officiel = 1,
  Steam = 13, Epic = 16, GOG = 17). Relevé le 24/10/2026 : Fortnite, VALORANT, LoL et Alan
  Wake 2 → Epic ; Overwatch 2 → Steam ; World of Warcraft → site officiel.
- La page Epic perd sa langue (`/en-US/` enverrait un ami français sur la page anglaise) :
  les trois formes d'adresse d'IGDB deviennent `store.epicgames.com/p/<slug>`.
- **« Copier le lien »** dans la barre de la page web intégrée. 🔑 **Ces pages sont
  connectées aux comptes de l'utilisateur** : à l'arrivée sur Epic, l'adresse est un
  instant `epicgames.com/id/exchange?exchangeCode=…`, un code qui ouvre sa session à qui
  l'utilise. `lienPartageable` partage alors la page visée (`redirectUrl`) ou rien, retire
  ailleurs les paramètres de session connus (`code`, `token`, `sessionid`…) et refuse ce
  qui n'est pas `http(s)`.
- Pas de presse-papiers natif : `navigator.clipboard.writeText`, comme le code d'ami.

### Le classement IGDB et la complétion du cache

- `IgdbMeta` gagne `igdb_id`, `steam_appid` et `classement` (identifiants bruts de genres,
  thèmes, modes, vues — quatre listes, car les identifiants se recouvrent d'une table à
  l'autre : 31 = « Adventure » chez les genres, « Drama » chez les thèmes).
- 🔑 **Pas de changement de nom du cache** (`igdb_meta_cache_v4.json`). Une fiche sans
  `classement` est une fiche d'avant : `fill_metadata` l'émet tout de suite (rien ne
  disparaît de l'écran) PUIS la redemande. Si IGDB ne la retrouve plus, elle est gardée,
  marquée complète (`noter_absent`) — jamais jetée.
- ⚠️ Le prix, une seule fois : les jeux hors Steam se recherchent par leur titre. Un par
  un, c'était ~0,5 jeu/s (mesuré sur 470 jeux hors Steam : un quart d'heure). D'où
  **`noms_exacts`** : la correspondance exacte de douze titres en UN appel (`name ~ "A" |
  alternative_names.name ~ "A" | name ~ "B" | …`, `limit 500`), puis titre par titre
  seulement pour le repli `search` des titres sans correspondance exacte. Même fiche que
  titre par titre (vérifié sur douze titres pièges : alias, homonymes, capitales), et douze
  fois moins d'appels au quota IGDB, partagé par tous les joueurs. Un lot en panne repasse
  entier par le chemin titre par titre : un titre que l'Apicalypse refuserait ne doit pas
  priver ses voisins. Profite aussi au premier lancement d'un nouveau joueur. Mesuré : la
  complétion de 1 100 fiches (470 hors Steam) passe d'un quart d'heure à 3 min 20 s.
- La passe **enregistre au fil de l'eau** (à chaque lot émis) : fermer Torii en cours de
  route perdait tout. `igdb_id` est là pour que la prochaine évolution du cache se fasse
  par lots de 500.
- Exemple : `cargo run --example categories -- <COPIE du dossier de config>` (couverture
  par plateforme, distribution, jeux sans catégorie). Il lit `library_cache_v1.json` au
  lieu de rescanner : rescanner dans une copie ferait tourner les jetons GOG/Epic dans la
  copie et invaliderait ceux de l'original.

## Métadonnée via IGDB + mini-proxy (fait) — SOURCE UNIQUE

- La métadonnée descriptive (genre, description, captures, hero, studio, année, jaquette) n'existe pas en local et
  Steam ignore les jeux hors-Steam (Fortnite/Valorant/WoW). Source = **IGDB** (base cross-plateforme, Twitch). Comme
  IGDB exige un token Twitch non-embarquable, on passe par un **mini-proxy Cloudflare** (`proxy/`, déployé sur
  `torii-igdb-proxy.toriiapp.workers.dev`) qui détient le secret — exactement l'approche Playnite. Setup dans `proxy/README.md`.
- `metadata/igdb.rs::fill_metadata` renvoie un `IgdbMeta` complet par jeu (genre/description/coverUrl/heroUrl/developer/
  year/screenshots). **Steam en masse** via `external_games` (`external_game_source = 1` & `uid = appids`) → `games`
  (exact, 2 appels/500 jeux) ; **non-Steam par nom** (`where name = "X"` exact, repli `search` + sélection du nom
  normalisé). Champs via const `FIELDS`. Images `images.igdb.com/.../t_{taille}/{image_id}.jpg` (cover=cover_big_2x,
  hero=1re artwork/capture en 1080p). Cache `igdb_meta_cache_v1.json`, throttle 300 ms (<4 req/s). Commande `enrich_igdb`
  (événement `igdb-batch`) ; front `enrichIgdb`/`useLibrary.fillIgdb`. Testé réel : **822/887 (93 %)**, dont 818 genre /
  821 jaquette / 821 description. `cargo run --example genres`.
- **Fusion front (`fillIgdb`)** : remplit chaque champ SANS écraser ce que le launcher a fourni. 🔑 Jaquette/hero =
  **launcher d'abord, IGDB en repli** (décision user) → capsules Steam conservées, IGDB comble les manquantes.
- Données JOUEUR (temps de jeu, installé, possédé, famille) = toujours 100 % des launchers, jamais IGDB.
  Taille de téléchargement (non-installés) conservée sur steamcmd.net/API GOG (IGDB ne l'a pas) via l'enrich lazy `enrich_game`.
- ⚠️ `search` IGDB est fuzzy (remonte DLC/jeux voisins) → toujours filtrer par nom normalisé, jamais le 1er résultat brut.
  `~"x"` sans wildcards ne matche pas (`~ *"x"*` = contains) ; `="x"` = exact sensible à la casse. Ratés : Overwatch 2
  (absent d'IGDB en jeu de base) + ~7 % niche. Proxy URL en dur (`PROXY_URL`). Recherche Steam-par-titre pour jaquettes RETIRÉE.

## Internationalisation — langue ≠ région (fait : français + anglais)

⚠️ **La section suivante (« Tout en français ») décrit l'état d'avant.** Ce qui y est
écrit reste exact sur *comment* chaque source se localise ; ce qui a changé, c'est que
plus rien n'est figé sur le français.

🔑 **DEUX RÉGLAGES, PAS UN.** « Français » voulait dire à la fois interface française,
descriptions françaises, prix en euros, tarification française et liens vers un revendeur
français. Ça tient tant qu'on ne s'adresse qu'à la France. Dès qu'on en sort, les deux se
séparent : un Belge veut le français et des prix belges, un Canadien anglophone veut
l'anglais et des dollars canadiens. Les lier obligerait chacun à choisir ce qui le dérange
le moins.

| | Où | Ce que ça pilote |
|---|---|---|
| **Langue** | `src/i18n/`, `locale.rs` | interface, `l=` Steam, `locale=` GOG, fichier de cache |
| **Région** | `src/i18n/regions.ts`, `locale.rs` | `country=` ITAD, devise, Instant Gaming |

- **Source de vérité = `localStorage`** (`usePreferences`, clés `language` / `region`).
  Région : `null` = suivre Windows. Langue : `"fr"`/`"en"` = choisie, `"system"` = suivre
  Windows (choix explicite), `null` = jamais choisie → **anglais**.
- 🔑 **L'ANGLAIS EST LE DÉFAUT, SAUF POUR LES UTILISATEURS D'AVANT LES LANGUES.** Une
  installation neuve démarre en anglais quelle que soit la langue de Windows. Mais Torii a
  été français pendant vingt versions sans réglage de langue : ses utilisateurs n'ont jamais
  « choisi » le français, et la mise à jour ne doit pas les basculer. Rust reconnaît une
  installation antérieure au démarrage (`locale::charger` : pas de `locale.json`, mais un
  cache de bibliothèque ou de métadonnées présent) ; l'interface le demande
  (`langue_heritee`) **avant** de choisir sa langue et épingle « fr » dans les préférences.
  ⚠️ Pas le journal comme indice : il est créé à chaque démarrage, y compris le premier.
  Vérifié sur une vraie installation (alors `%APPDATA%\com.tompo.ludo`) : pas de `locale.json`,
  `library_cache_v1.json` présent → reconnue. Le front la pousse vers Rust au démarrage et à chaque
  changement via la commande **`set_locale`**. `locale.rs` n'en est qu'une **copie**.
- 🔑 **`locale.rs` est un verrou global, et c'est délibéré.** Les paramètres partent dans
  des requêtes émises au fond de `metadata/`, depuis des fonctions libres appelées en
  tâche de fond. Faire descendre un `&State` jusque-là toucherait trente signatures dont
  aucune ne parle de Tauri. ⚠️ Toute la logique vit dans `Locale` (pur, testé) ; les
  fonctions globales ne font que lire le verrou — sans quoi un test qui change la langue
  change celle des autres tests, qui tournent en parallèle dans le même processus.
- 🔑 **LE CACHE DE MÉTADONNÉES EST SÉPARÉ PAR LANGUE.** Une entrée contient description et
  genres dans la langue demandée. Le problème s'est déjà posé (cf. le passage à v4
  ci-dessous, réglé en jetant tout le cache) ; le rejeter à chaque bascule serait absurde.
  ⚠️ **Le français garde le nom historique `metadata_cache_v5.json`**, l'anglais prend
  `_en` : suffixer les deux rendrait invisibles les centaines de fiches déjà en place chez
  les utilisateurs actuels, pour un changement dont ils n'ont que faire.
- ⚠️ **Instant Gaming n'est proposé qu'en zone euro** (`locale::zone_euro`). Ses prix sont
  en euros sans équivalent local : au milieu d'une liste en livres ou en dollars, sa ligne
  ne se compare à rien — alors que comparer est ce qu'on vient faire. Mieux vaut une offre
  de moins qu'une offre trompeuse.
- 🔑 **`fr.ts` est la langue source** : il définit les clés, `en.ts` les traduit. Une clé
  manquante en anglais est une erreur de compilation (voir « Catalogues » plus bas) ; le
  repli sur le français à l'exécution ne reste qu'en filet.
- **Pas de `vue-i18n`** : deux langues aux règles de pluriel identiques, aucun formatage à
  déléguer qu'`Intl` ne fasse déjà. L'API imite la sienne (`t("cle", { nom })`) pour que
  le remplacement reste un changement d'import.

### Catalogues (`src/i18n/fr/*.ts`, `src/i18n/en/*.ts`)

Une zone par partie de l'application : `commun`, `bibliotheque`, `fiche`, `boutique`,
`prix`, `amis`, `comptes`, `reglages`, `systeme`, `demo`.

- 🔑 **LES OUBLIS NE COMPILENT PAS.** `t()` n'accepte que les clés de `fr.ts` (type `Cle`,
  chemins pointés calculés depuis le catalogue), et chaque zone anglaise est déclarée
  `Forme<typeof fr>` — le catalogue racine `en.ts` aussi. Clé mal orthographiée, traduction
  manquante, clé en trop : `vue-tsc` échoue. Ajouter un texte = l'écrire dans `fr/`, puis
  dans `en/`, puis l'utiliser.
- ⚠️ **PAS DE CONCATÉNATION.** « Il y a » + nombre ne marche pas en anglais, où le nombre
  passe devant. Les dates relatives passent par `Intl.RelativeTimeFormat` (`ilYA` dans
  `lib/format.ts`, `relativeTime` dans `lib/covers.ts`), les pluriels par `"un | {n} plusieurs"`.
- ⚠️ **PAS DE BALISE DANS UNE TRADUCTION** (et pas de `v-html`). Un passage en gras au milieu
  d'une phrase est découpé en trois clés `…Avant` / `…Gras` / `…Apres`.
- ⚠️ **UNE LISTE DE LIBELLÉS DOIT ÊTRE UN `computed`**, pas une constante de module : figée
  au chargement, elle garde la langue du démarrage (tris, filtres, modes de présence,
  cartes de comptes…). Même raison pour `platformName()` : « Hors launcher » est lu à
  l'appel, pas rangé dans `PLATFORMS`.
- ⚠️ **`t` EST UN NOM PRIS dans les gabarits.** Une boucle `v-for="t in …"` masque la fonction
  de traduction — renommer la variable (`th`, `tost`…).
- **Français en source, anglais en « they ».** Le français accorde au masculin comme il l'a
  toujours fait ; l'anglais parle des amis au neutre (« their library »).
- La démo en ligne est traduite aussi (`demo.ts`) : genres, description, succès fictifs.
  Elle accepte `?lang=fr|en` (lu par `langueParDefaut`), pour que chaque page du site
  ouvre la démo dans sa langue quel que soit le navigateur — la page française passe
  `?lang=fr`, sans quoi la démo démarrerait en anglais. Sans effet dans l'application, et
  toujours derrière un choix explicite fait dans les Paramètres.
  Les dates de la bibliothèque fictive sont des horodatages (`lastPlayedAt`) mis en mots à
  l'appel, et `mockGames()` est une fonction pour la même raison que les `computed`.

### Changer de langue en cours de session

L'interface bascule instantanément. Ce qui **ne suit pas** : les descriptions, genres et
« dernière session » déjà rangés dans les jeux en mémoire. Les Paramètres affichent alors
une note et un bouton **Redémarrer maintenant** (`relaunchApp` ; dans la démo web, un
simple rechargement de page, qui reconstruit la bibliothèque fictive dans la bonne langue).
La note n'apparaît que si la langue **effective** a changé : passer de « Suivre Windows » à
« Français » sur un Windows français ne change rien à l'écran.

`main.ts` **attend** que la langue soit transmise à Rust avant de monter l'application :
sans ça, le premier chargement de métadonnées peut partir dans la langue de la session
précédente. Rust garde de son côté une copie disque (`locale.json`, relue en tout début de
`setup`) pour ce qui démarre avant la fenêtre : le menu de la zone de notification — qui se
retraduit à chaud, `TrayItems` — et la présence.

### Région : 61 pays, repli sur les États-Unis

- **`REGIONS` (`src/i18n/regions.ts`) est un relevé, pas une connaissance.** Chaque devise a
  été lue dans la réponse du comparateur (`scripts/sonde-regions.mjs`, 13 septembre 2026).
  ⚠️ Le relevé a contredit la mémoire : Suisse, Suède, Norvège, Danemark, Tchéquie,
  Hongrie, Roumanie, Bulgarie sont tarifées **en euros** ; Mexique, Chili, Singapour,
  Israël, Émirats… n'ont pas de tarif propre et reçoivent **les prix américains en
  dollars**. Refaire la sonde avant d'ajouter un pays ; un pays en EUR entre aussi dans
  `locale::zone_euro` (Instant Gaming). Pas de Russie : pas de tarif local, et Steam y
  bloque des jeux.
- 🔑 **Repli sur les États-Unis, plus sur la France** (`regionDuSysteme`, `Locale::region`)
  quand Windows n'indique pas de pays ou un pays hors table.
- ⚠️ **Les utilisateurs d'avant les langues sont épinglés en région France** en même temps
  qu'en français : leurs prix étaient français en dur, et « Suivre Windows » aurait donné
  des dollars à un Français équipé d'un Windows anglais.
- ⚠️ **`cc=` DE STEAM NE SUIT PAS LA RÉGION** (`CATALOGUE_STEAM = "us"`). Torii ne lit aucun
  prix Steam, seulement description et genres — et Steam masque des jeux selon le pays :
  avec `cc=ru`, la fiche de Cyberpunk 2077 échoue (mesuré). La région ne pilote que le
  comparateur.
- ⚠️ **`formatPrix` ne force pas de décimales** : le yen, le won, la roupie indonésienne
  n'en ont pas, et « ¥8,499.00 » pour un vrai prix japonais était le résultat des deux
  décimales imposées.

### Devise

- Rust lit `price.currency` dans chaque réponse ITAD et la transmet (`currency` sur
  `StoreItem`, `StorePrice`, `StoreGame`, `WishlistItem`). L'interface formate avec
  `formatPrix(montant, devise)` — la devise de la région n'est qu'un repli pour les données
  qui n'en portent pas (démo).
- ⚠️ **LE NOTIFICATEUR DE PRIX MÉMORISE DES MONTANTS NUS.** Passer de la France aux
  États-Unis comparait 59,99 € à 49,99 $ et annonçait une fausse baisse. La devise des
  relevés est mémorisée à part ; si elle change, on réamorce en silence.
- Instant Gaming : zone euro seulement, et en anglais on n'interroge que `/en/` (le repli
  vers l'anglais n'existe que parce que le site français traduit certains titres).
- Genres IGDB : `genre_fr` en français, `genre_en` en anglais — IGDB est déjà en anglais,
  mais `clean_genre` abrège « RTS », « TBS », « RPG » ; `genre_en` les redéplie.

### Textes émis par Rust

Paires sur place avec `locale::tr("…", "…")` (ou `if locale::en() { format!… }`) — pas de
catalogue côté Rust : chaque message n'a de sens qu'à l'endroit où il est émis, et la
traduction reste sous les yeux de qui le modifie. Les **journaux restent en français** :
ils sont lus par le développeur, pas par l'utilisateur.

⚠️ **LES MESSAGES DU SERVEUR SONT TRADUITS CÔTÉ CLIENT** (`social::message_serveur`), en
reconnaissant la phrase française exacte que renvoie `fail(...)` dans `server/src`. Pas par
le code `error` : `introuvable`, `requete_invalide`, `trop_gros` et `mal_configure` couvrent
chacun plusieurs messages. **Un `fail(...)` ajouté ou reformulé côté serveur doit être
reporté dans cette table**, sinon il s'affiche en français à un utilisateur anglophone.

### ⚠️ `cargo test` en parallèle et les exemples

Avec `crate-type = ["staticlib", "cdylib", "rlib"]` (le défaut de Tauri), l'édition de
liens des 23 exemples échoue par intermittence quand ils sont construits en parallèle
(« crate X required to be available in rlib format » / « found staticlib instead of
rlib ») — selon l'état du cache, pas selon le code. `cargo check --examples` et
`cargo test --lib` passent ; `cargo test -j 1` passe en entier. Ne pas y chercher une
régression.

## Tout en français, au possible

Les prix étaient déjà en euros (ITAD interrogé en `country=FR`), mais tout le reste
arrivait en anglais. Source par source, ce qui est francisable et ce qui ne l'est pas :

- **Steam** (`steam_store.rs`) : `l=french&cc=fr` sur `appdetails` ET `storesearch`.
  Description, genres et date de sortie deviennent français. 🔑 Le champ `name`, lui,
  n'est **pas** localisé par Steam (vérifié) — aucun risque de renommer la bibliothèque.
  ⚠️ La date devient « 24 févr. 2017 » : `parse_year` cherche 4 chiffres en 19xx/20xx, il
  s'en moque.
- **GOG** (`gog_store.rs`) : `?locale=fr-FR` sur l'API v2 → description et tags français.
  `globalReleaseDate` reste une date ISO.
- **Instant Gaming** : 🔑 **le chemin de recherche change avec la langue** —
  `/fr/rechercher/` et `/en/search/`. Mesuré : `/fr/search/` et `/fr/recherche/` répondent
  404 ; l'adresse française se lit dans le formulaire de la page d'accueil FR. On cherche
  en français **puis en anglais** : IG traduit certains titres (« Shadow of the Erdtree »
  → « L'ombre de l'Arbre-monde ») et le rapprochement par titre exact échouerait, ce qui
  ferait DISPARAÎTRE des offres. 🔑 L'URL d'un résultat venu du repli est francisée par
  simple remplacement `/en/` → `/fr/` : IG redirige (301) le slug anglais vers son
  équivalent français. Le suffixe « - PC (Steam) » et le marqueur `addtocart` sont
  identiques sur les deux sites, le parseur et le test de stock ne bougent pas.
  🔑 **Second nom : celui de Steam.** Le titre cherché vient du comparateur, qui ne nomme
  pas toujours le jeu comme IG : « Dying Light: The Beast Restored Land » contre « Dying
  Light: The Beast » — et chercher le premier chez IG ne ramène RIEN. Faute de résultat,
  `instant_gaming::price` réessaie avec le nom anglais du jeu sur Steam
  (`steam_store::nom`, `appdetails` en `filters=basic`), toujours en titre exact. Mesuré le
  23/10/2026 sur 60 jeux payants populaires : 4 noms différents, 1 offre IG perdue
  (Crimson Desert), récupérée par ce repli. Aucun appel de plus quand le premier nom suffit.
- **IGDB** : ⚠️ **ne localise RIEN** — ni les résumés, ni les genres. Les descriptions IGDB
  restent donc en anglais. Les **genres**, eux, sont traduits par une table
  (`genre_fr`) : leur vocabulaire est **fermé** (23 entrées relevées sur `/genres`), donc
  la table est exhaustive et testée. 🔑 Elle s'applique **en sortie** (`traduire_lot`) et
  non à l'écriture : le cache garde les libellés d'origine, donc compléter la table plus
  tard ne coûte pas un retéléchargement de toute la bibliothèque.

- **Boutique** (`store::game`) : la fiche produit est enrichie par IGDB, donc son **genre**
  est déjà français (table `genre_fr`) mais sa description ne l'était pas. Quand le jeu
  porte un appid, on repasse par `metadata::enrich_one` pour prendre la description
  française de Steam. 🔑 C'est le **même cache disque que la bibliothèque** : un jeu déjà
  possédé ne coûte aucune requête, et consulter une fiche de la vitrine réchauffe le cache
  pour plus tard. ⚠️ Le **genre** n'y est volontairement pas remplacé — celui d'IGDB sert
  de clé au filtre par catégorie, et prendre celui de Steam ferait dire deux choses
  différentes au même jeu selon l'écran. ⚠️ Conséquence assumée : ouvrir la fiche d'un jeu
  Steam encore inconnu déclenche aussi l'appel taille (`api.steamcmd.net`), comme dans la
  bibliothèque.
- Le reste de la Boutique n'a rien à traduire : titres de jeux, noms de boutiques et studios
  sont des noms propres.

### 🔑 Le piège : IGDB gagnait toujours

Franciser les sources n'aurait presque rien changé à l'écran. IGDB remplit les
descriptions **en masse au chargement**, et `useLibrary.ensureEnriched` ne remplaçait
jamais une valeur déjà là (`cur.description ?? meta.description`) : la version française,
arrivée plus tard à l'ouverture de la fiche, partait à la poubelle.

D'où `GameMeta.localized` : vrai quand les métadonnées viennent d'une source interrogée en
français **et** identifiée par un identifiant sûr (appid Steam, id produit GOG). Dans ce
cas seulement, la description remplace celle d'IGDB.

⚠️ Le repli « recherche Steam par titre » (Epic, manuel) est explicitement remis à
`localized = false` dans `metadata::fetch` : son contenu est bien français, mais le **jeu
est deviné**. Une description française du mauvais jeu est pire qu'une bonne description
anglaise.

⚠️ `metadata_cache_v3` → **v4** : les entrées existantes contiennent des descriptions et
des genres anglais. Sans le bump, personne ne verrait le changement.

## Détection des parties — `procwatch.rs` (fait)

- Un **seul fil** surveille les process et date « Récemment joué », **y compris pour les
  parties lancées hors de Torii** (Steam, bureau, raccourci). Remplace l'ancien
  `game_watch_loop` (sysinfo) ET complète l'enregistrement au clic sur « Jouer ».
- 🔑 **Ne pas revenir à `sysinfo`.** Mesuré sur 370 process : `refresh_processes_specifics`
  avec chemins = **11,9 ms** par passage, et l'ancien suivi le faisait toutes les 3 s
  *pendant la partie*. Ici : `K32EnumProcesses` (tableau de PID brut) puis
  `QueryFullProcessImageNameW` sur les seuls PID **nouveaux** → **0,42 ms** par tick
  mesuré, 28× moins. FFI directe sur `kernel32`, aucune dépendance (comme la DPAPI).
  `sysinfo` a été retiré du `Cargo.toml`.
- Rythme : 5 s au repos, **15 s dès qu'un jeu tourne** (on n'attend plus qu'une fermeture,
  autant se faire oublier pendant que le joueur joue). Zéro appel système tant que la
  bibliothèque n'a pas été scannée (`targets` vide).
- 🔑 La date posée est l'**heure de démarrage réelle du process** (`GetProcessTimes`,
  FILETIME → Unix), pas l'instant de la détection : ça absorbe la latence du sondage et
  date correctement un jeu déjà lancé quand Torii s'ouvre. `playhistory::record_at` ne
  **recule** jamais une date connue.
- Rapprochement par préfixe de chemin sur `install_dir` (repli : l'exe pour un jeu manuel
  sans dossier). Le `\` final dans `under()` évite qu'un dossier voisin plus long
  (« Portal 2 Demo ») passe pour le jeu (« Portal 2 »).
- `start_game_watch` ne détecte plus rien : il **arme** juste le jeu dont la fermeture doit
  ramener la fenêtre (option « revenir à la fermeture »). Sans ça, Torii surgirait à la fin
  de n'importe quelle partie lancée ailleurs.
- Front : événement `game-launched` → `useLibrary.notePlayed(id, at)` (maj du store sans
  re-persister, le backend l'a déjà fait).
- ⚠️ Comportement assumé : une application Steam permanente (Wallpaper Engine…) est bien
  détectée comme « en cours » — c'est ce que fait Steam aussi. Elle est datée de son vrai
  démarrage, pas remise en tête à chaque ouverture de Torii.
- Diagnostic : `cargo run --release --example watch` (jeux détectés + heure de démarrage).

## Dernière session « maison » (fait)

- Pour les jeux sans stats de launcher (Riot/EA/Battle.net/Ubisoft/manuel…), Torii enregistre l'instant du
  **clic sur Jouer** comme date de dernière session. `platforms/playhistory.rs` : `last_played.json` (id → Unix),
  `record(dir, id)`/`load(dir)`. Commande `record_launch(id)`. `scan_all` fusionne : `last_played = max(launcher, maison)`.
- Front : `useLibrary.markPlayed(id)` (maj optimiste `lastPlayedAt`/`recent` + persiste via `recordLaunch`), appelé à
  chaque point de lancement (GameDetail onPlay/playFrom, ContextMenu, HeroFeatured). Le jeu remonte aussitôt
  dans « Récemment joué ». ⚠️ Limite assumée : lancement HORS Torii = non capté (le user était OK). Piste future :
  surveiller le process du jeu pour le vrai temps de jeu (plus fragile).

## Veille de la bibliothèque — `libwatch.rs` (fait)

Désinstaller, acheter ou télécharger un jeu obligeait à appuyer sur F5. La bibliothèque
suit désormais toute seule, en séparant ce qui se lit sur la machine de ce qu'il faut
demander en ligne.

- 🔑 **Deux moitiés de scan.** `platforms::ReleveLocal` = installés + possédés gardés sur le
  disque (cache Ubisoft, instantanés EA et Battle.net, dont le statut installé est relevé à
  l'instant : `accounts::owned_local`). `accounts::owned_online` = Steam, GOG, Epic, le
  seul morceau réseau. `platforms::assembler(local, &en_ligne, dir)` compose la
  bibliothèque **sans réseau** ; `scan_all` n'est plus que les deux mis bout à bout.
- **Veille locale, toutes les 10 s** : relit `ReleveLocal`, compare son `empreinte()`
  (id, installé, dossier) à celle de la bibliothèque publiée et, si elle diffère,
  recompose avec les possédés du **dernier relevé en ligne**. Un jeu installé, désinstallé
  ou dont le téléchargement finit apparaît en ≤ 10 s, sans aucun appel réseau. Rien ne se
  passe tant que le premier relevé en ligne (celui du démarrage) n'a pas eu lieu.
- **Relevé en ligne** (`relever_en_ligne`) : `Demande` = `scan_library` (démarrage, F5,
  connexion/déconnexion d'un compte) ; `Auto` = retour sur la fenêtre (`Focused(true)`,
  si le dernier date de ≥ 2 min), page web intégrée refermée (≥ 20 s), toutes les 30 min.
  C'est ce qui fait apparaître un jeu **acheté**. Un relevé `Auto` publie par l'événement
  `library-updated` et laisse une ligne au journal (raison, nombre de jeux, durée).
- 🔑 **Un seul relevé à la fois, local compris** (`RELEVE`). `Demande` attend son tour ;
  `Auto` et la veille locale renoncent si un relevé tourne. Deux relevés en ligne
  simultanés grillent le jeton GOG ; un relevé local qui finirait après un relevé en
  ligne republierait les possédés d'avant.
- 🔑 **Un compte muet ne vide pas l'écran** (`garder_les_muets`, testé) : en relevé `Auto`,
  une plateforme qui rendait des jeux et n'en rend plus aucun (réseau coupé au réveil du
  PC, session expirée) garde sa liste précédente. ⚠️ Jamais en `Demande` : c'est par F5 ou
  la déconnexion qu'un compte perd ses jeux.
- **Tailles mémorisées** (`platforms::taille_dossier`) : additionner un dossier, c'est en
  parcourir chaque fichier — mesuré à ~0,5 s pour six jeux GOG/Riot/Ubisoft, presque tout
  le coût de `scan_installed`. Mémoire vidée à chaque relevé en ligne (`oublier_tailles`).
  Epic garde sa propre mémoire, par installation **et version**.
- **Steam : installé = bit 4 de `StateFlags`** (FullyInstalled, comme Playnite). Steam écrit
  le manifeste dès le début d'un téléchargement : sans ce test, la carte passait sur
  « Jouer » au premier octet. Une mise à jour laisse le bit en place.
- `publier()` rend chaque nouvelle bibliothèque à tous : cache disque, `LastScan`,
  `procwatch::set_targets`, `libsync` — et au front si elle vient d'un relevé `Auto`.
- Front : `useLibrary.applyUpdate` remplace la liste **sans** écran de chargement et
  reprend de la carte d'avant tout ce que les enrichissements avaient apporté (genre,
  description, captures, visuels de réserve, titre « App <id> » résolu…) ; IGDB ne
  repasse que s'il y a un jeu jamais vu. `byId` retrouve aussi une carte par l'id de l'une
  de ses copies : une carte fusionnée change d'id quand sa copie installée change, et sa
  fiche ouverte doit rester ouverte. `fillIgdb` ne fait qu'une passe à la fois (une
  demande pendant une passe en relance une seule à la fin).

## Service social — `server/` (côté serveur fait, client à brancher)

- **Worker distinct du `proxy/`** : celui-ci détient comptes, amis et présence (base D1),
  l'autre relaie IGDB/ITAD sans rien retenir. Secrets et risques différents → deux
  déploiements. Toutes les routes sont préfixées `/v1` (l'auto-updater fait cohabiter des
  versions, et le mobile viendra s'y brancher). Détail complet dans `server/README.md`.
- **Connexion par code à 6 chiffres reçu par e-mail**, jamais de mot de passe : rien de
  réutilisable à voler côté serveur, et la récupération de compte EST la connexion. Codes
  et jetons ne sont stockés que hachés (SHA-256 + poivre `PEPPER`).
- 🔑 **On ajoute un ami par code d'ami, jamais par e-mail** : chercher par adresse
  transformerait le service en annuaire de « qui utilise Torii ». Même raison pour les
  suggestions par SteamID, qui exigent que **les deux** comptes soient découvrables.
- 🔑 **`PUT /v1/presence` renvoie le cercle complet** : le battement de cœur (30 s) sert
  aussi de lecture, ce qui divise le trafic par deux. ~2 880 requêtes/jour et par personne,
  pour 100 000 offertes → une trentaine de testeurs avant de devoir passer au push.
- **Aucun historique** : la présence porte sa date de péremption et n'est jamais archivée.
  Un compte sans battement depuis 90 s repasse `offline`, ce qui veut dire « Torii fermé »
  et non « ne joue pas » — vocabulaire à respecter dans l'interface.
- ⚠️ **`DEV_CODES=1` rend le code dans la réponse HTTP** (pour tester sans domaine
  d'expédition). Actif en production, il laisse entrer n'importe qui.
- Le vrai envoi d'e-mails exige **un domaine à soi** (impossible depuis `*.workers.dev`)
  et wrangler 4 (`wrangler email sending enable <domaine>`).

- 🔑 **Suggestions Steam** : `POST /v1/friends/invite` accepte `{ accountId }` en plus de
  `{ friendCode }`. Sans ça, une suggestion (qui rend un identifiant) ne pouvait pas mener
  à une invitation — le tuyau existait sans robinet. Aucun risque d'énumération : un
  identifiant fait 25 caractères aléatoires, et on ne l'obtient que par une suggestion,
  laquelle exige la découvrabilité des DEUX comptes.
- ⚠️ Le SteamID d'un ami n'est renvoyé dans le cercle que s'il est découvrable : c'est ce
  champ qui permet à `useFriendList` de fusionner sa ligne Torii et sa ligne Steam.

### Bibliothèques synchronisées — `server/src/library.js` + `libsync.rs` + vue Amis

- **Charge utile dans R2, index dans D1.** Une ligne par jeu et par personne = ~1 000
  écritures D1 par resynchronisation, contre 100 000/jour offertes : le service s'arrêterait
  à une centaine de joueurs. Dans R2 c'est **un objet par appareil**
  (`lib/<compte>/<appareil>.json`, ~120 Ko, 1 opération), 10 Go-mois gratuits et **trafic
  sortant gratuit** — ce dernier point est ce qui rend le mobile viable.
- La table `libraries` ne garde que l'**index** (empreinte, date, nombre de jeux) : savoir
  si une bibliothèque a changé **sans la télécharger**. R2 ne sait pas chercher, donc le
  croisement « qui possède ce jeu » se fait côté client, comme `useFriendsCommon` le fait
  déjà pour Steam.
- 🔑 **Un objet par APPAREIL, jamais par compte** : deux PC n'ont pas la même bibliothèque,
  et au même endroit le dernier passé effacerait l'autre indéfiniment. « La bibliothèque de
  quelqu'un » = l'union de ses appareils, faite côté client. Plafond de 5 appareils.
- 🔑 **Synchroniser ≠ partager.** *Synchroniser* est une préférence **client** (envoyer sa
  bibliothèque, pour la retrouver sur son propre mobile) ; *partager* est un drapeau
  **serveur** (`accounts.share_library`, éteint par défaut) qui ouvre la lecture aux amis
  acceptés. Sa propre bibliothèque se lit toujours, partage éteint ou non.
- ⚠️ **Première donnée durable du service** : la promesse « aucun historique » ne couvre que
  la présence. Ici on sait ce que les gens **possèdent**, pas ce qu'ils jouent ni quand, sauf sur
  option (voir plus bas). Le README du serveur a été réécrit en conséquence, ne pas le laisser mentir.
- 🔑 **Le temps de jeu, sur option et à part** (`SocialPrefs::sync_playtime`, éteinte par défaut :
  ceux qui ont activé la synchronisation n'ont pas accepté plus que la liste). Une valeur par jeu,
  écrasée à chaque envoi, dans un objet R2 distinct : la route de lecture ne prend pas de compte en
  paramètre, un ami ne peut donc pas l'atteindre. ⚠️ L'envoi ne touche pas à l'index : la date et
  l'empreinte de la bibliothèque sont visibles des amis, et les faire bouger trahirait qu'on vient
  de jouer, présence éteinte ou non. D'où `jouer_ne_change_pas_l_empreinte_de_la_bibliotheque`.
- 🔑 **Le Worker est l'unique porte** : le bucket R2 est privé (aucun domaine `r2.dev`), un
  objet n'en sort qu'après vérification jeton + amitié + partage.
- 🔑 **Ordre des suppressions** : l'objet R2 part AVANT sa ligne d'index (l'index est la
  seule carte qui y mène) ; à l'inverse, l'index est écrit APRÈS l'objet. `deleteMe` appelle
  `forgetAllLibraries` **hors transaction et en premier** — un compte effacé qui laisse ses
  bibliothèques dans le bucket, c'est une promesse rompue.
- Le serveur **normalise et tronque** tout ce qu'il reçoit (clé, titre, plateformes,
  jaquette HTTPS ; 5 000 jeux max) et jette les champs inconnus : une route authentifiée qui
  écrit dans R2 est sinon un hébergement de fichiers gratuit.
- L'empreinte cliente sert d'**ETag** → `If-None-Match` renvoie `304` sans lecture R2.
- ⚠️ `schema.sql` ne modifie pas une base existante (tout en `IF NOT EXISTS`) : les
  changements de schéma vivent aussi dans `server/migrations/` (`npm run migrate`).
- Testé de bout en bout contre `wrangler dev --local` (33 vérifications : normalisation,
  ETag/304, 404 sans amitié, 403 sans partage, plafonds, suppressions — bucket local
  vérifié vide après coup).

#### Côté client — `libsync.rs`

- `partageables()` = **fonction pure et testée**, au même titre que `presence_for` : c'est
  elle qui tient la promesse « un jeu masqué ou muet ne sort pas d'ici ». Elle regroupe
  aussi les entrées par clé de jeu → c'est ce qui produit « je l'ai sur Steam ET sur GOG »
  (le scan rend une entrée par launcher, l'ami veut une ligne par jeu).
- **Empreinte FNV-1a 64 bits** (`empreinte()`), volontairement non cryptographique et sans
  dépendance nouvelle : elle répond à « est-ce que ça a changé ? », rien d'autre. Sans
  elle, chaque démarrage réécrirait le même objet. 🔑 Elle est mémorisée **avec l'id du
  compte** (`SocialPrefs::last_library_sync`) : sinon, changer de compte laisserait le
  nouveau vide pour toujours. Un `BTreeMap` + tri des plateformes rendent l'empreinte
  indépendante de l'ordre du scan — sinon on renverrait tout à chaque fois.
  🔑 **Et `partageables` parcourt les jeux dans l'ordre de leurs ids.** Pour un jeu sur
  plusieurs launchers, titre et jaquette sont ceux de la première copie vue ; le scan sort
  d'une table de hachage dont l'ordre change à chaque fois (à titre égal). Jusqu'au
  31/10/2026, l'empreinte changeait donc presque à chaque scan (51 jeux sur 941 concernés)
  et la bibliothèque repartait au serveur pour rien — ce que les relevés automatiques de
  `libwatch` auraient multiplié. Test `meme_titre_et_jaquette_quel_que_soit_l_ordre`.
- Déclenchée **après chaque relevé de la bibliothèque** (`libwatch::publier`), dans un fil détaché : un scan ne doit jamais
  attendre le réseau. `sync()` ne renvoie une erreur que si l'envoi échoue vraiment —
  « éteint » et « pas connecté » sont des situations normales (`skipped`).
- Commandes : `library_sync(force)`, `library_index`, `library_of`, `library_forget_device`,
  `library_set_sync(enabled)`. ⚠️ **Couper la synchronisation efface le serveur** : une
  bibliothèque figée que les amis continueraient de voir serait pire que pas de
  bibliothèque du tout.
- Interface : deux interrupteurs dans Réglages → Réseau Torii (« Synchroniser ma
  bibliothèque » = pref locale, « Visible par mes amis Torii » = `share_library` serveur,
  désactivé tant que la synchro est éteinte), état du dernier envoi, bouton « Synchroniser
  maintenant », liste des autres appareils avec « Retirer ». Validé en preview.
  🔑 PIÈGE CSS : `.pane-hint` porte un `margin-top: -10px` (il est fait pour se glisser
  **sous un titre**) — l'utiliser après une ligne d'interrupteur le fait chevaucher le
  bouton. D'où `.sync-state` pour la ligne d'état.

#### Vue « bibliothèque d'un ami » — `FriendLibraryView.vue` + `useFriendLibrary.ts`

- Section à part entière (`friendLibrary` dans `useUi`), pas une modale : elle se parcourt
  et se filtre comme la sienne. 🔑 `friendLibraryId` fait partie de l'**instantané de
  navigation** — sans lui, le retour souris restaurait la section mais pas de qui il
  s'agit, et rejouait la bibliothèque du dernier ami consulté.
- `useFriendLibrary` fait l'**union des appareils** d'une personne (deux PC = deux
  instantanés) et le croisement avec notre bibliothèque. C'est ici que ça se passe et pas
  côté serveur : R2 ne sait pas chercher, c'est le compromis assumé du choix d'archi.
  Cache mémoire par compte pour ne pas retélécharger à chaque aller-retour.
- « Tu l'as aussi » repose sur `gameKeyOf`, **troisième copie** de `social::game_key()`
  (Rust, `useFriendList`, ici). Les trois doivent rester d'accord, sinon le croisement ne
  se déclenche jamais.
- Filtres : Tous / Que tu n'as pas / Vous l'avez tous les deux. Le jeu qu'on possède
  affiche NOTRE fiche (clic → détail) ; sinon une carte synthétique, comme `CommonView`.
- Point d'entrée : bouton au survol sur les fiches et lignes d'amis, **uniquement** si la
  personne partage (`hasLibrary`) — proposer un écran vide serait pire que rien.
- 🔑 L'index est chargé dans `useTorii.start()` **et** à l'ouverture de la vue Amis. Il ne
  l'était d'abord qu'à l'ouverture des Réglages : le bouton n'apparaissait donc qu'après un
  détour par les Réglages, c'est-à-dire jamais. Attrapé en preview.
- ⚠️ PIÈGE CSS : dimensionner `.platform-icon`, **pas** `svg` — Epic et Ubisoft rendent une
  image, pas un SVG, et le PNG s'affichait en pleine taille.

#### « En commun » alimenté par les deux sources — `useFriendsCommon.ts`

- La vue croisait uniquement **mes jeux Steam × mes amis Steam** (commande Rust
  `friends_common`). Les bibliothèques Torii s'y ajoutent comme **deuxième source**, ce qui
  élargit la vue des deux côtés : un ami absent de Steam peut désormais apparaître, et un
  de MES jeux GOG/Epic/manuel peut enfin être « en commun ».
- Fusion par **clé de titre** (`keyOfTitle`, encore la même normalisation que
  `social::game_key`) : un jeu possédé des deux côtés donne UNE carte dont les
  propriétaires sont cumulés, jamais deux. Vérifié en preview en forçant le cas.
- Identité des amis : un ami Torii dont le SteamID est connu ET déjà présent dans la liste
  Steam compte sous son SteamID (une seule pastille pour une seule personne) ; sinon
  `torii:<accountId>`, avec une pastille « Torii » pour expliquer d'où il sort. ⚠️ Un ami
  Torii **non découvrable** qui est aussi ami Steam apparaîtra deux fois : on n'a aucun
  moyen de savoir que c'est la même personne (même limite que `useFriendList`).
- `commonCount` est **recalculé** sur la liste fusionnée (le backend ne connaît que Steam).
- ⚠️ Le garde « Steam non connecté » ne bloque plus toute la vue : il ne s'affiche que si
  `readable` est vide aussi — sinon la vue serait inaccessible à quelqu'un qui n'a pas
  Steam mais dont les amis partagent leur bibliothèque Torii.
- `ownersOf` (utilisé par la fiche d'un jeu) croise désormais par clé de titre et non par
  appid, sans quoi un jeu GOG/Epic n'aurait jamais de propriétaire.
- ⚠️ Asymétrie à connaître : le côté Steam vient du backend (qui a déjà fait
  « mes jeux ∩ amis »), le côté Torii est filtré contre `useLibrary.games`. Un jeu que le
  backend croit à moi mais absent du scan local (ou masqué) ne reçoit donc pas de
  propriétaires Torii.


#### « En commun » : le partage familial n'est pas de la possession

Une copie familiale Steam n'appartient pas à celui qui l'emprunte, et c'est **une** licence
— elle ne se joue qu'à une personne à la fois. Comptés comme possédés, ces jeux
produisaient des lignes illisibles : impossible de savoir, en les regardant, qui possède
vraiment quoi, ni si deux personnes d'une même famille pourraient y jouer ensemble.

🔑 **La règle est donc : « en commun » = possédé des deux côtés.** Les jeux du partage
familial sont exclus de la vue, des deux côtés, dans `useFriendsCommon` :
`myByKey` saute `g.familyShared`, et `toriiOwnersByKey` saute `jeu.familyShared`.

- ⚠️ Le croisement Steam (`friends_games::fetch_live`) était **déjà** propre : il passe par
  `GetOwnedGames` pour moi comme pour mes amis, et cet endpoint ne rend que le possédé.
  Seule la source Torii pouvait faire entrer du familial — inutile d'aller filtrer côté
  Rust.
- Ces jeux restent **visibles ailleurs**, là où c'est leur place : dans la bibliothèque
  d'un ami (avec la pastille « Famille Steam ») et dans la sienne propre, sous le filtre
  « Famille » de la bibliothèque. C'est « ce qu'il peut jouer » ; « En commun », c'est
  « ce que vous possédez ».
- 💭 Une première version affichait au contraire ces jeux avec des pastilles de provenance
  et un avertissement « une seule licence », en conservant les membres du groupe familial
  pour savoir si l'ami puisait au même pot. Abandonné : beaucoup de machinerie, un
  avertissement subtil à lire, et une dépendance à un endpoint Steam non documenté — pour
  un résultat moins clair que de simplement ne pas les compter.

#### Invitation à partager — `LibraryInvite.vue`

- Le partage est éteint par défaut (et le reste après mise à jour : `sync_library` faux,
  `share_library` à 0 en base). Conséquence assumée mais gênante : **personne ne découvre
  la fonctionnalité**. D'où un bandeau dans la vue Amis, à l'endroit où la proposition a
  du sens, calqué sur `ToriiPanel`.
- 🔑 **Une proposition se fait une fois** : « Non merci » est définitif
  (`libraryInviteDismissed` dans `torii-prefs`), même principe que `steam_auto_linked`.
- 🔑 Le bandeau propose les **deux usages séparément** — « Partager avec mes amis »
  (synchro + partage) et « Seulement mes appareils » (synchro seule, pour retrouver sa
  bibliothèque sur son mobile sans la montrer à personne). Il allumait d'abord les deux
  d'un bloc, ce qui laissait croire qu'emporter sa bibliothèque impliquait de la partager,
  alors que le modèle les distingue depuis le début.
- ⚠️ CSS : `.invite` en `align-items: stretch` et `.sub` **sans `max-width`** — en
  `flex-start` avec une colonne de 60 caractères, le texte laissait une bande vide à
  droite alors que le bandeau, lui, va jusqu'au bord.
- ⚠️ N'apparaît que si la synchro n'a **jamais** été activée. Quelqu'un qui synchronise
  pour son mobile sans partager a fait un choix délibéré ; le bandeau ne le harcèle pas.


#### Présence **par source** dans la vue Amis — `useFriendList` + `FriendsView`

- `UnifiedFriend` porte `steamState` et `toriiState` (`null` = pas ami de ce côté) en plus
  de `state`, qui reste l'agrégat servant au classement. 🔑 L'agrégat seul effaçait
  l'essentiel : quelqu'un d'ami des deux côtés, en ligne sur Steam avec Torii fermé,
  s'affichait « en ligne » sans qu'on puisse savoir que Torii ne voit rien de ce qu'il joue.
- La vue rend donc **une pastille par canal** (Torii, Steam) au lieu d'une pastille
  « Torii + Steam » : allumée = présent sur ce canal, éteinte = relation existante mais pas
  connecté. L'infobulle donne la phrase exacte (« Torii fermé : ce qu'il joue hors Steam
  reste invisible »). `offlineHint` distingue aussi le cas « des deux côtés ».
- Vérifié en preview sur les trois cas : ami des deux côtés présent partout, ami des deux
  côtés présent d'un seul (pastille Steam éteinte), ami d'une seule source.

#### Partage familial Steam : accès n'est pas possession

- `LibGame.familyShared` dit qu'un jeu n'arrive QUE par le groupe familial Steam. Sans lui,
  « ce que mon ami possède » comptait comme sien un jeu qui appartient à son frère et qui
  repartira le jour où celui-ci le retire du partage.
- 🔑 **Une seule source possédée suffit à faire du jeu le sien** : `partageables()` amorce
  le drapeau à vrai puis fait un `&=` sur chaque source de la même clé (le `merge()` des
  appareils côté front applique la même règle avec `&&`). Un jeu emprunté sur Steam mais
  acheté sur GOG est bien à lui.
- ⚠️ Il entre dans `empreinte()`. Sans ça, une bibliothèque dont seul le statut familial
  change ne repartirait jamais. Conséquence attendue : au premier scan après cette version,
  toutes les bibliothèques sont réenvoyées une fois.
- Le serveur ne retient `familyShared` que **strictement égal à `true`** : la route écrit
  dans R2, un client ne doit pas pouvoir y glisser une chaîne. Absent = possédé, donc
  l'immense majorité des lignes n'a pas ce champ. ⚠️ Le drapeau vient du client de l'ami :
  tant qu'il n'est pas à jour, ses jeux familiaux restent indistincts.

#### Page profil d'un ami — `FriendProfileView.vue`

- Cliquer sur quelqu'un ouvrait sa **page Steam dans le navigateur** : on quittait Torii
  pour une page qui ne connaît que Steam, ne dit rien de ses jeux GOG/Epic et n'a aucun
  bouton « voir sa bibliothèque ». Tout le monde a désormais sa page dans l'application
  (section `friendProfile`).
- 🔑 `friendProfileKey` porte la **clé unifiée** (`UnifiedFriend.key` : `torii:<id>` ou
  `steam:<id>`), **pas** un identifiant de compte Torii. C'est ce qui permet à un ami Steam
  sans compte Torii d'avoir lui aussi une page. Un ami qui a un compte Torii a toujours la
  clé `torii:<toriiId>` (la fusion des deux sources garde la clé Torii) — d'où le
  `` `torii:${friendLibraryId}` `` du retour de `FriendLibraryView`.
- 🔑 **La page d'un ami Steam est presque vide, et c'est le propos** : elle dit ce que Torii
  ne peut pas savoir de lui **et pourquoi**, et propose le geste qui y remédie (ton code
  d'ami, copiable sur place). Le renvoyer vers Steam sans explication se lisait comme une
  panne.
- ⚠️ **Ne jamais écrire « il n'a pas de compte Torii »** : on n'en sait rien. `toriiId`
  absent veut seulement dire qu'il n'est pas dans TES amis Torii — il peut très bien
  utiliser Torii sans que vous y soyez liés. Les deux écrans vides s'en tiennent à ce qui
  est vérifiable (« pas dans tes amis Torii », « le partage est éteint »).
- ⚠️ `friendProfileKey` fait partie de l'**instantané de navigation**, exactement comme
  `friendLibraryId` : sans lui, le retour souris restaurerait la section mais pas de qui
  il s'agit.
- **Hiérarchie Amis → Profil → Bibliothèque.** Le retour de `FriendLibraryView` pointe donc
  sur le profil (« Profil »), pas sur la liste. Les **boutons bibliothèque et corbeille des
  lignes d'amis ont été retirés** : tout ce qui concerne une personne se fait sur sa page,
  la liste ne fait que mener à elle.
- **Retirer un ami vit derrière l'écrou** de la page profil, avec une **modale** de
  confirmation (et non plus la confirmation en place des lignes) : le geste est
  indéfaisable — il faudra une nouvelle demande acceptée des deux côtés. L'écrou n'apparaît
  que s'il a quelque chose dedans, donc jamais pour un ami Steam pur.
- 🔑 La page **relit l'index des bibliothèques** à l'ouverture. Tout son contenu en dépend
  (partage-t-il, combien de jeux) et l'index n'est chargé qu'au démarrage et à l'ouverture
  de la vue Amis — même piège que celui qui avait rendu le bouton « voir sa bibliothèque »
  invisible en pratique.
- 🔑 **L'aperçu tient sur UNE rangée, en CSS pur** (`.strip`) : première rangée explicite,
  rangées suivantes en `grid-auto-rows: 0` et `overflow: hidden`. `row-gap: 0` est
  indispensable — sinon les rangées invisibles laissent quand même leurs gouttières, soit
  une bande vide sous la ligne. Le nombre de tuiles visibles suit la largeur tout seul,
  sans mesure JS ; le `slice(0, 16)` ne sert qu'à ne pas construire 464 tuiles cachées.
- La présence par canal vit dans `lib/friendPresence.ts` (`sourcesOf`, `offlineHintOf`),
  partagée avec `FriendsView` : deux écrans qui décriraient différemment la même personne
  se liraient comme une contradiction.

#### Profil Steam : fenêtre Torii, et pourquoi pas intégré — `open_web_window`

- 🔑 **Une page Steam ne PEUT PAS être intégrée dans l'interface.** Mesuré :
  `steamcommunity.com` sert `X-Frame-Options: SAMEORIGIN` et
  `frame-ancestors 'self' https://steamloopback.host https://store.steampowered.com/`.
  C'est un refus de Steam, pas une limite de Tauri — inutile de réessayer en iframe. La
  seule voie technique restante serait une WebView enfant native (multiwebview Tauri 2,
  derrière la feature `unstable`), qui flotte **au-dessus** de l'interface Vue, ne défile
  pas avec la page et doit être repositionnée à la main à chaque redimensionnement.
- Le profil s'ouvre donc dans une **fenêtre Torii** (label `torii-web`, réutilisée d'un
  profil à l'autre) au lieu du navigateur — sortir de l'application pour une information
  qu'on venait y chercher, c'était la perdre au passage.
- 🔑 **Liste blanche de domaines** (`DOMAINES_WEB`), pas un simple « c'est de l'HTTPS » :
  la WebView partage la session de l'application, cookies Steam compris. Y charger une
  adresse quelconque venue du front reviendrait à offrir un navigateur — et une session
  connectée — à qui saurait glisser une URL dans une liste d'amis.
- Le front retombe sur `openExternal` si le natif refuse (hors Tauri, domaine hors liste) :
  un clic sans effet serait pire que le navigateur.
- ⚠️ `on_window_event` ne s'applique qu'au label `main`, donc fermer cette fenêtre ne
  déclenche ni la règle du tray ni `exit(0)`.

- **RESTE À FAIRE** : l'application mobile.

### Côté client — `social.rs`

- Client de l'API + **battement de cœur** (30 s) qui publie la présence et reçoit le cercle
  en retour, réémis au front par l'événement `torii-circle`. `TORII_API` surcharge l'URL
  pour développer contre `npx wrangler dev` sans recompiler.
- 🔑 Le jeton de session vit dans `credentials.dat` (donc chiffré DPAPI), comme les jetons
  des launchers — jamais dans le `localStorage` de la WebView.
- 🔑 **`share_presence` est faux par défaut** (`social_prefs.json`) : le fil tourne mais
  n'envoie RIEN tant que l'utilisateur n'a pas activé le partage. Le couper efface la
  présence immédiatement au lieu d'attendre la péremption serveur.
- Jeux jamais diffusés : `id_set::PRESENCE_MUTED` (`presence_muted.json`), même mécanique
  que masqués/favoris. Indispensable pour les applications permanentes type Wallpaper
  Engine, qui annonceraient une partie 24 h sur 24.
- La décision de publication est isolée dans `presence_for()` — fonction pure, testée :
  c'est là que se joue la promesse faite à l'utilisateur, elle doit être vérifiable.
- « Absent » = `GetLastInputInfo` (un appel système, aucun hook clavier). Une partie en
  cours prime toujours sur l'inactivité.
- Clé de jeu cross-launcher : `game_key()` normalise le titre (minuscules, alphanumérique)
  → « THE WITCHER 3: WILD HUNT™ » et « The Witcher 3: Wild Hunt » se rejoignent. À
  remplacer par l'id IGDB quand il sera persisté.
- ⚠️ Les ponts `torii*` de `lib/tauri.ts` **laissent remonter les erreurs**, contrairement
  au reste du fichier : les messages du serveur sont écrits pour être affichés tels quels.

## Fenêtre et zone de notification

- 🔑 **`close_to_tray` est VRAI par défaut** (`impl Default for WindowPrefs`) : fermer la
  fenêtre garde Torii en tâche de fond. Sinon la détection de parties et la présence
  s'arrêtent dès qu'on range la fenêtre — ce que personne n'associe à un clic sur la croix.
  Décocher la case rétablit une vraie fermeture ; « Quitter » reste dans le menu du tray.
- ⚠️ Un `window_prefs.json` existant garde ses valeurs : le nouveau défaut ne vaut que pour
  les fichiers absents ou incomplets (donc les nouvelles installations).

## Journal et bandeau de notification

- **`journal.rs`** : `logs/torii.log` dans le dossier de config. Ligne au démarrage,
  **paniques Rust** (emplacement + pile), et erreurs d'interface remontées par
  `main.ts` (`window.onerror`, promesses rejetées, `app.config.errorHandler`) via la
  commande `log_front_error`. Rotation à 512 Ko vers `torii.log.1`. Bouton « Ouvrir le
  journal » dans Réglages → À propos.
- 🔑 Ce que le journal NE capte PAS : un arrêt violent du process (violation d'accès,
  plantage WebView2). Le signe est alors **deux lignes de démarrage sans ligne d'arrêt
  entre elles** — d'où la journalisation des arrêts volontaires (tray, fermeture).
- `journal::init` est appelé en TOUT DÉBUT de `setup` : une panique plus tôt ne laisserait
  aucune trace.
- **`toast.rs`** : bandeau en haut à droite, fenêtre sans décoration, `always_on_top`,
  `skip_taskbar`, et surtout **`focused(false)`** — voler le clavier à quelqu'un qui joue
  serait pire que de ne rien afficher. Contenu injecté par `initialization_script`
  (`window.__TOAST__`) plutôt que par la query string : pas d'échappement d'URL, et
  `public/toast.html` écrit le texte avec `textContent` — un pseudo vient d'ailleurs, il
  ne doit jamais être interprété comme du HTML.
- 🔑 Le fond de `toast.html` doit être **opaque** : la fenêtre n'est pas déclarée
  transparente, donc un fond transparent laisse apparaître le blanc par défaut de la
  WebView (cadre clair autour du bandeau). Même raison pour l'absence d'arrondi.
- ⚠️ Un jeu en plein écran **exclusif** masque le bandeau : Steam y arrive en s'injectant
  dans le jeu, ce qu'on ne fait pas. En fenêtré sans bordure, ça marche.
- 🔑🔑 **Ne JAMAIS construire la fenêtre depuis le fil principal.** Une commande Tauri
  synchrone s'exécute sur le fil principal ; y appeler `WebviewWindowBuilder::build()`
  fige la boucle d'évènements, car la création d'une WebView2 attend une réponse que
  seule cette boucle pourrait délivrer. Symptômes vécus, et tous trompeurs : la fenêtre
  **existe** mais reste invisible et non positionnée, l'interface devient blanche, Windows
  la déclare pourtant « répond » (boucle de messages imbriquée), et **aucune ligne de
  journal** n'est écrite après l'appel. `toast::show` fait donc tout sur un fil dédié.
- 🔑 Le placement doit lire `position()` de l'écran, pas seulement `size()` : sur plusieurs
  écrans, celui de gauche a des coordonnées **négatives** et le bandeau atterrissait sur
  l'écran voisin. L'écran de référence est celui de la fenêtre `main`, à défaut le principal.
- Le journal du bandeau est volontairement bavard (construction / placé / affiché / fermé) :
  c'est une ligne `demande :` **sans suite** qui a désigné le coupable ci-dessus.
- Déclencheur : `social::signaler_lancements` compare le couple (ami, jeu) d'un battement
  à l'autre. 🔑 Le **premier** cercle reçu ne notifie rien (`amorce`) — sinon tous ceux qui
  jouent déjà paraîtraient venir de commencer au démarrage de Torii. Réglage
  `notify_friend_launch`, activé par défaut.
- **Demandes d'ami** : `social::signaler_demandes` compare `circle.incoming` aux demandes
  déjà annoncées, gardées dans `demandes_annoncees.json`. 🔑 Sur disque, pas en mémoire :
  une demande reçue Torii fermé s'annonce au démarrage suivant, une seule fois. Le fichier ne
  garde que les demandes en attente (une personne refusée qui redemande est réannoncée) et
  se tient à jour même bandeau éteint (`notify_friend_request`), sans quoi le rallumer ferait
  tout ressortir. Plusieurs demandes d'un coup = un seul bandeau.
- **Bandeau cliquable** : `toast::show_action` ajoute `action` à `window.__TOAST__` ; un clic
  appelle la commande `toast_action`, qui n'accepte que les actions de la liste fermée
  `toast::action_connue` (aujourd'hui `amis`), ferme les bandeaux, ramène la fenêtre
  (`reveal_window`) et émet `torii-ouvrir`, que `App.vue` change en page Amis. Les commandes
  de l'app ne sont pas restreintes par fenêtre (pas de manifeste d'app dans `build.rs`) :
  la fenêtre du bandeau peut l'appeler sans capacité. `toast_action` est asynchrone pour ne
  pas tourner sur le fil principal, puisqu'elle détruit la fenêtre même qui l'appelle.

## Cycle de vie d'un compte Torii

### Inscription différée (le compte naît au pseudo, pas avant)

- `POST /v1/auth/verify` avec `deferProfile: true` **ne crée rien**. Il renvoie
  `{ created, needsProfile, signupToken }` ; le compte est créé par
  `POST /v1/auth/signup { signupToken, displayName }`, et seulement là.
- 🔑 C'est ce qui permet à la fenêtre d'inscription (`ToriiSignInDialog`) de verrouiller
  l'étape du pseudo — ni croix, ni Échap, ni clic à côté — **sans piéger personne** :
  fermer Torii à ce moment n'abandonne rien à nettoyer, puisque rien n'existe.
- Le laissez-passer est **signé, pas stocké** : `<adresse base64url>.<expiration>.<HMAC au
  poivre>`, 15 minutes. Aucune table, donc aucune ligne morte à ramasser.
- Rejouer un laissez-passer ne crée pas de doublon : le compte existant l'emporte, sous
  son pseudo d'origine, et on se contente d'ouvrir une session.
- ⚠️ **Sans le drapeau, comportement d'avant à l'identique.** Les clients déjà installés
  chez les joueurs s'inscrivent comme ils l'ont toujours fait. Ne pas casser ça.

### Un compte Steam = un compte Torii

- `steam_id` porte un **index UNIQUE partiel**, et `updateMe` refuse en 409
  (`steam_deja_lie`) avec la marche à suivre. Les deux, pas l'un ou l'autre : le contrôle
  applicatif ne voit pas deux requêtes simultanées.
- Ce que ça réparait : deux comptes portant le même SteamID rendaient les suggestions
  ambiguës, la fusion côté client arbitraire (le premier arrivé absorbe l'identité Steam,
  le second s'affiche en double et paraît mort) et la présence contradictoire.
- ⚠️ Ça reste du **premier arrivé, premier servi** : rien ne prouve encore qu'on possède
  le compte Steam déclaré. La vraie réponse est une connexion Steam OpenID au moment du
  lien — non fait.

### Suppression

- `DELETE /v1/me` efface présence, amitiés (les deux sens), sessions (tous les appareils),
  code de connexion en cours, puis le compte. En `batch()`, donc en transaction.
- 🔑 Suppression **explicite table par table** plutôt que de s'en remettre au
  `ON DELETE CASCADE` : des clés étrangères non appliquées ne lèvent aucune erreur, elles
  laissent juste des lignes orphelines. La cascade reste, comme filet.
- Côté client, le jeton local n'est effacé qu'**en cas de succès** (l'inverse de la
  déconnexion) : sinon un échec réseau laisserait un compte vivant que plus personne ne
  peut atteindre pour le supprimer.
- L'interface demande de **recopier son pseudo**. C'est la seule action indéfaisable de
  l'application, et elle voisine un « Déconnecter » anodin.

## Rapprochement Steam ↔ Torii

- `useTorii.reconcilierSteam()` fait remonter le SteamID dans le compte Torii dès que les
  **deux** connexions existent. Appelé aux trois moments où l'état change : démarrage,
  connexion Torii, et juste après une connexion Steam (`AccountsSettings.onConnect`).
- 🔑 **Une seule fois**, mémorisé par `steamAutoLinked` dans `social_prefs.json`. Sans ce
  drapeau, « jamais lié » et « visibilité éteinte à la main » sont indiscernables — le
  SteamID est vide dans les deux cas — et on rallumerait à chaque démarrage ce que la
  personne vient d'éteindre. Un défaut se propose, il ne se réimpose pas.
- 🔑 SteamID et visibilité partent **ensemble** : se déclarer visible sans identifiant lié
  afficherait un interrupteur allumé qui ne rapproche rien.

## Jeux du Microsoft Store et du Game Pass — `platforms/xbox.rs`

Plateforme `xbox` (« Xbox ») : les jeux du Store au format actuel (GDK, tout le Game Pass PC)
installés pour l'utilisateur, relevés **dès leur installation**, sans connexion à un compte.

- **Aucun chemin supposé.** L'appli Xbox installe où l'utilisateur veut (`C:\XboxGames` par
  défaut, `E:\Games`, `D:\Xbox`… : le choix est dans un `.GamingRoot` à la racine du disque),
  et la Game Bar ne note pas le chemin de ces jeux. La liste vient du dépôt de paquets de
  Windows (`HKCU\…\AppModel\Repository\Packages` : une sous-clé par paquet, avec
  `PackageRootFolder`) ; un paquet est un jeu s'il porte un `MicrosoftGame.config` à sa
  racine. Ce fichier documenté donne le titre (`ShellVisuals DefaultDisplayName`, sauf
  `ms-resource:`), l'exécutable à lancer (`Executable Id`, PC d'abord) et le `StoreId`.
- **Le vrai dossier.** `C:\Program Files\WindowsApps\<paquet>` est une suite de jonctions
  (vers `E:\WindowsApps\…`, puis vers `E:\Games\<jeu>\Content`) : `canonicalize` la résout,
  et on garde le dossier qui contient `Content`. Il sert à la taille et au filet anti-sosie.
- **Les parties.** Le surveillant reconnaît un process par la **famille de son paquet**
  (`GetPackageFamilyName`, même droit minimal que le chemin), quel que soit le chemin sous
  lequel Windows le montre ; le dossier reste un second moyen. Interrogé seulement si au
  moins un jeu du Store est surveillé.
- **Id** `xbox:<famille en minuscules>` (stable d'une version à l'autre, et commun avec le compte
  Xbox, qui n'écrit pas forcément la même casse), cible `Famille!IdApplication`.
  Lancement `shell:AppsFolder\<cible>` (comme le menu Démarrer : lancer l'exe du paquet
  échoue souvent) ; désinstallation = page du jeu dans l'appli Xbox
  (`msxbox://game/?productId=<StoreId>`), repli sur les applications installées de Windows.
- **Coût.** Des centaines de paquets par PC, relus toutes les 10 s par la veille : chaque
  paquet n'est lu qu'une fois (son nom complet contient sa version, il ne change jamais),
  ensuite seuls les noms sont listés. Mesuré : ~100 ms au premier relevé, ~5 ms ensuite.
- 🔑 **Accès n'est pas possession.** Rien sur le disque ne dit si le jeu a été acheté ou vient
  de l'abonnement : `installed` sans `owned`, il quitte la bibliothèque à la désinstallation (il
  y reste « non installé » si un compte Xbox est connecté),
  et la Boutique ne le compte pas comme possédé (`usePossession`), le bandeau Game Pass en parle.
- Propre à Windows (`#[cfg(windows)]` pour le registre et le process) : sans objet ailleurs,
  le relevé y est vide.

## Jeux détectés hors launcher — `platforms/detected.rs`

Un jeu qui ne vient d'aucun launcher scanné (Genshin, Dofus, un `.exe` posé sur le
disque) n'existait pas pour Torii : ni « Récemment joué », ni présence chez
les amis. Le surveillant l'adopte désormais tout seul.

- **Classifieur = Windows lui-même.** `HKCU\System\GameConfigStore\Children` est la liste
  de la Game Bar (une entrée par jeu lancé au moins une fois : `MatchedExeFullPath`,
  `WorkingDirectory`, `LastAccessed`). Relevé réel : 278 entrées, **zéro** navigateur /
  Discord / IDE. Un exécutable rangé dans un jeu du Store (un dossier parent porte un
  `MicrosoftGame.config`) est écarté : il appartient à la plateforme `xbox` (section
  suivante), sinon le même jeu apparaîtrait deux fois. Index en
  mémoire, relu au plus toutes les 30 s — l'entrée d'un jeu **naît à son premier
  lancement**, donc un index périmé doit être rafraîchi avant de conclure « pas un jeu ».
- **Garde-fous** (`plausible`) : dossiers système, clients de launcher (steam.exe,
  upc.exe, riotclientservices.exe…), utilitaires embarqués (crashhandler, updater,
  easyanticheat…).
- **Moteurs partagés** (`runtime_partage` : java/javaw/python/node) : le même exécutable
  fait tourner n'importe quel jeu, donc ni son nom ni son dossier n'apprennent rien.
  C'est là que les autres champs de la fiche Game Bar tranchent — `Title` s'il existe,
  sinon **`Arguments`** (`minecraft` pour Minecraft, relevé en réel). Sans nom
  exploitable (argument long, chemin, tirets) on s'abstient plutôt que d'inventer, et la
  racine surveillée est le **chemin exact du moteur**, jamais son dossier — sans quoi
  tout programme Java du même dossier passerait pour le jeu.
  ⚠️ Écarter `javaw.exe` (ce que faisait la 0.16.0) revient à écarter Minecraft.
- **Titre deviné** (`title_and_root`) : on remonte les dossiers en sautant les étages
  techniques (`Binaries\Win64`, `runtime`…), on s'arrête sur une étagère (`E:\Games`,
  `steamapps\common`, `AppData\Local`), et on retient le dossier qui parle du même jeu
  que l'exécutable. Si aucun ne parle, le **nom le plus informatif** l'emporte entre
  dossier et exécutable (`…\Ubisoft\r6s\RainbowSix.exe` → « Rainbow Six », pas « r6s »).
  Puis `pretty()` : décollage `motMot`, séparateurs, mots parasites finaux (win64,
  shipping, launcher, vulkan…), MAJUSCULES capitalisées sauf sigle d'un seul mot.
- **Correction par IGDB** : `igdb::recognize(titre deviné, exécutable)` rend le vrai nom et
  la jaquette. Tourne sur son propre fil et **renomme aussi la cible en cours**, sinon les
  amis garderaient le titre deviné jusqu'au prochain démarrage. Règles (`igdb::choisir`) :
  nom ou alias exact, sinon inclusion d'un nom dans l'autre (≥ 5 caractères) parmi les
  **jeux de plein droit** (ni `parent_game` — DLC, saisons — ni `version_parent` —
  éditions), à condition qu'elle n'en désigne **qu'un**. Sinon l'exécutable départage
  s'il est l'alias de l'un d'eux (IGDB en range : « RainbowSix.exe » chez Siege) ; sinon
  rien, et le jeu garde son titre deviné.
  ⚠️ « Le premier qui contient le titre » laissait trancher le classement d'IGDB : cinq jeux
  contiennent « Rainbow Six ». Et sans `version_parent`, « Return to Moria » et sa
  « Collector's Edition » compteraient pour deux jeux.
- **Rattrapage des noms d'avant** (`procwatch::reverifier_noms`, au démarrage) : la
  reconnaissance ne tourne qu'à la découverte, donc un nom donné par une version plus
  permissive restait pour toujours (0.20.0, sans filtre des DLC : Rainbow Six Siege →
  « Take-Down - Missions in Korea », DLC de 2001). Chaque jeu détecté est revu une fois
  (`detected_verifies_v1.json`, dont le `_v1` versionne les règles) : titre deviné
  retrouvé par `identify`, sinon par le slug de l'id ; aucun appel si le titre n'a pas
  changé. 🔑 Un titre qui n'est le nom d'**aucun** résultat de la recherche n'a pas été
  donné par la reconnaissance : saisi à la main, on le garde. Sinon les champs venus
  d'IGDB sont **écrasés** (jaquette et bannière seulement si ce sont des images IGDB) et
  les fiches mémorisées sous l'id oubliées. Une panne laisse le jeu à revoir ; une
  reconnaissance ou une édition à la main le marquent comme revu.
  ⚠️ `fill_metadata` **attend la fin du rattrapage** (20 s au plus) : il charge le cache
  IGDB en entrant et le réécrit en sortant, il remettrait donc la fiche du mauvais jeu —
  que le front, qui comble les champs vides avec elle, réafficherait sur le jeu corrigé.
- **Cycle de vie** : entrée `detected:<slug>` dans `detected_games.json` (plateforme
  `detected`, « Hors launcher » côté front), reprise par `scan_all`. L'id ne change
  jamais, même quand IGDB corrige le titre (favoris / masqués / historique / présence en
  dépendent). « Ce n'est pas un jeu, l'oublier » range l'exécutable dans
  `detected_ignored.json` — sans quoi la partie suivante le ferait revenir. Les Réglages
  (Jeux masqués → Jeux oubliés) reviennent sur un refus : `forgotten_games` /
  `restore_forgotten_game` → `detected::oublies` / `remettre` (titre retrouvé par la Game
  Bar, qui se souvient des jeux désinstallés, sinon tiré du chemin ; même id qu'avant).
  Édition possible : `update_manual_game` / `remove_manual_game` routent sur le préfixe de l'id.
- Événement `game-detected` (DTO complet) émis deux fois — à la découverte puis après
  IGDB ; `useLibrary.noteDetected` insère/rafraîchit la carte sans re-scanner.
- **Sursis** (`SURSIS`, `MAX_SURSIS` dans `procwatch`) : Windows n'inscrit un jeu dans sa
  liste qu'au moment où il le remarque, ce qui arrive souvent APRÈS le démarrage du
  process à la toute première partie. Un process inconnu au profil de jeu est donc
  rejugé à chaque passage pendant 2 min, et non une seule fois. Table plafonnée à 24
  entrées, le plus ancien évincé au profit du nouveau venu (c'est lui qui vient de
  démarrer).
- **Cible provisoire** (`Target.provisoire`) : un jeu tout juste découvert est tenu hors
  de la présence tant qu'IGDB n'a pas tranché. Sinon les amis reçoivent le titre deviné
  puis le vrai quelques secondes plus tard, et `signaler_lancements` (qui compare les
  titres) leur compte deux lancements. `liberer()` lève la réserve dans TOUS les cas —
  succès, jeu introuvable, panne réseau — sans quoi une recherche infructueuse
  retiendrait la présence pour toute la session.
- Diagnostic : `cargo run --release --example detect` — ce que Torii ferait de la liste
  Game Bar, sans rien écrire. Sur la machine de dev : 31 exécutables encore installés,
  27 déjà dans la bibliothèque, 0 écarté, 3 jeux détectés (Minecraft, Dolphin,
  Rainbow Six).

### « Hors launcher » = une catégorie, deux plateformes (fait)

Ajout manuel et détection automatique sont deux façons d'arriver au même endroit — un jeu
qu'aucun launcher ne fournit. Ils ne font donc plus qu'**une entrée** dans le menu
Plateforme, un seul libellé sur les cartes, une seule icône et une seule couleur.

- 🔑 **Fusion d'AFFICHAGE seulement. Les identifiants `manual:` et `detected:` restent
  distincts en base, et il ne faut pas y toucher** : ils décident de qui sait éditer et
  supprimer le jeu (`manual::update` / `detected::forget`, qui n'ont pas le même effet —
  le second inscrit l'exécutable chez les refusés), et un id de jeu détecté ne change
  JAMAIS, sous peine d'orpheliner favoris, historique, présence et jeux muets.
- `HORS_LAUNCHER` / `estHorsLauncher` (`data/platforms.ts`) : **une seule définition** des
  membres de la catégorie. Le menu Plateforme, son compteur, le filtre de la grille et les
  menus « Modifier » / « Retirer » s'y réfèrent tous. Deux listes écrites à la main, et un
  jeu finit par apparaître dans la catégorie sans y être éditable.
- Le filtre `horsLauncher` n'est **pas** un `PlatformId` : la liste des plateformes
  (`useFiltresBibliotheque`) porte donc un `id` (le filtre) **et** un `icon` (la plateforme
  dont elle emprunte l'icône). Ils coïncident partout sauf ici.
- Rien à migrer : le filtre courant n'est jamais persisté sur disque (`DefaultFilter` se
  limite à `all` / `recent` / `favorite` / `installed`).
- ⚠️ Ce qu'on perd, assumé : l'icône radar disait « Torii l'a trouvé tout seul ». C'est une
  information sur la mécanique de Torii, pas sur le jeu — et deux icônes de couleurs
  différentes dans une catégorie unique se lisaient comme un défaut d'affichage.

### 🔑 Possédé n'est pas installé — `platforms/hors_launcher.rs`

Un jeu de launcher désinstallé reste dans la bibliothèque, parce que le compte du launcher
dit qu'on l'a. Un jeu hors launcher n'a que Torii pour s'en souvenir : il reste donc lui
aussi, **« Non installé »**, quand son exécutable disparaît. Seul « l'oublier » (détecté)
ou « Retirer de la bibliothèque » (manuel) le fait partir.

- **Installé = cible présente ET pas marqué désinstallé** (`hors_launcher::installe`). La
  présence (fichier existant, ou adresse `steam://…`, invérifiable donc présente) est
  relue à chaque composition, jamais enregistrée. Le champ `installed` des fichiers ne
  retient plus que le marquage « Marquer comme désinstallé » : un dossier laissé par un
  désinstalleur ne ramène pas un jeu qu'on a dit parti. Il tombe avec « Localiser le
  jeu… » (`locate_game`) ou dès qu'une partie démarre (`remis_en_service`, appelé par
  `procwatch`).
- `assembler` passe chaque jeu hors launcher par `hors_launcher::montre` (installé relu,
  `owned = true`), et les commandes qui les modifient rendent la même chose : jamais
  l'état brut du fichier à l'interface.
- `ReleveLocal` y ajoute **id, cible et présence** de ces jeux : la veille (10 s) voit un
  exécutable disparaître ou revenir (disque débranché, jeu réinstallé au même endroit)
  sans scan.
- Un jeu manuel peut être ajouté **sans exécutable** (« Je l'ai, mais il n'est pas
  installé sur ce PC ») : `launch_target` vide, pas de contrôle de doublon (deux jeux sans
  cible ne lancent rien de commun).
- Front : pour un jeu hors launcher non installé, `launchOrInstall` ouvre « Localiser le
  jeu… » au lieu d'une installation par launcher (fiche, vedette, clic droit, menu
  multi-source).

### Les jeux hors launcher suivent le compte — `hors_launcher_compte.rs`

Retrouvés après une réinstallation de Windows ou sur un autre PC. Le compte garde la liste
entière (`GET` / `PUT /v1/me/hors-launcher`, `server/src/horsLauncher.js`) ; le PC fusionne
à trois comme pour la wishlist (base `hors_launcher_compte.json`) et réécrit le résultat
d'un coup, avec la **version** qu'il a lue : un autre PC passé entre-temps fait refuser
l'écriture (`applique: false`), et la fusion se refait sur la liste à jour.

- 🔒 **Ce qui se lance ne vient jamais du compte.** Exécutable, arguments et dossier du jeu
  restent sur le PC : ils ne partent pas au serveur, qui jette ce qu'un ancien client
  enverrait encore, et un jeu reçu arrive « Non installé », à localiser. Sinon une session
  volée (ou le serveur) pourrait glisser un « jeu » qui lance `cmd.exe /c …` au clic sur
  Jouer, ou un chemin vers une autre machine du réseau que la vérification de présence (toutes
  les 10 s) ouvrirait seule, en livrant l'empreinte du mot de passe Windows. Les images ne
  passent qu'en `https://` (un `file:` viserait un fichier du PC). Installé, marqué
  désinstallé, favori, masqué : rien de tout ça ne voyage non plus.
- Un jeu présent des deux côtés sans être dans la base (premier passage d'un PC) prend la
  fiche du **compte**, déjà revue par IGDB, plutôt que le titre deviné par la détection.
- Un jeu détecté oublié ailleurs est oublié ici aussi (`detected::forget`) ; un jeu reçu du
  compte quitte la liste des refusés (`detected::deposer`).
- `JeuSauve::depuis` reprend les **bornes du serveur** (titre, description…) : un texte
  tronqué là-bas passerait sinon ici pour un changement, à chaque fois.
- Déclencheurs (`useHorsLauncherCompte`, PC seulement) : connexion au compte, retour sur
  la fenêtre (une fois par minute au plus), et 3 s après une modification ici (ajout,
  correction, localisation, oubli, jeu détecté). Si le PC a changé,
  `libwatch::hors_launcher_recus` recompose et envoie `library-updated`.
- Le web n'en a pas besoin : il voit ces jeux dans la bibliothèque déposée par le PC.

### 🔑 Le sosie : un jeu de launcher pris pour un jeu hors launcher

Le doublon le plus visible de Torii. On achète un jeu, on le lance depuis Steam dans la
foulée ; la bibliothèque date d'avant l'achat, donc `match_id` ne le reconnaît pas et
`adopt` le classe « Hors launcher ». Le scan suivant ajoute le **vrai** jeu Steam à côté
de son sosie : le même jeu, deux fois, pour toujours.

Deux réponses, et il faut les deux — l'une évite le mal, l'autre répare ce qui existe déjà.

- **Prévention** (`procwatch::jeu_de_launcher_frais`) : avant de déclarer un exécutable
  hors launcher, on **rejoue le relevé des jeux installés** et on regarde s'il tombe
  dedans. 🔑 C'est possible parce que `platforms::scan_installed` ne coûte **aucun appel
  réseau** — manifestes et registre seulement. Un vrai rafraîchissement, lui, interroge
  Steam, GOG et Epic en ligne : impensable au moment où une partie démarre.
  Si c'est un jeu de launcher, on l'adopte sous sa **vraie identité** (`Adoption::Rattrape`)
  : la présence annonce le bon titre, la carte apparaît tout de suite, et **rien** n'est
  écrit dans `detected_games.json`. La cible étant posée, le relevé ne se rejoue pas au
  passage suivant — sans quoi il tournerait à chaque tick pendant les deux minutes de sursis.
- **Filet** (`platforms::est_un_sosie`, appelé par `scan_all`) : un jeu détecté dont le
  dossier vit sous celui d'un vrai jeu est écarté **et effacé**. C'est ce qui répare les
  doublons déjà en base. ⚠️ Son exécutable ne rejoint **pas** les refusés — contrairement à
  `forget` : le jeu n'est pas indésirable, il est déjà connu par ailleurs. L'y mettre
  empêcherait une détection légitime le jour où il serait désinstallé du launcher.
- ⚠️ `normalize` / `sous` sont désormais **définies une seule fois**, dans `platforms`.
  Elles l'étaient en trois exemplaires (procwatch, detected, mod) dont un qui ne coupait
  pas le `\` final. Prévention et filet doivent comparer les chemins à l'identique : deux
  versions qui divergent, et l'une déclare hors launcher ce que l'autre reconnaît.
- `est_un_sosie` est isolée et testée parce que c'est **la seule règle de l'application qui
  supprime une entrée de bibliothèque**. Le test qui compte est celui du dossier voisin :
  « Portal 2 Demo » ne doit pas disparaître parce que « Portal 2 » existe.

## Ajout manuel d'un jeu — `platforms/manual.rs`, `raccourci.rs`, `AddGameModal.vue` (fait)

L'ancien formulaire (titre, exécutable, dossier, jaquette) avait cinq défauts : deux jeux
du même titre s'écrasaient (même id), un fichier introuvable passait, le dossier d'un jeu
ajouté par son raccourci était **le Bureau** (le surveillant de process lui attribuait
alors tout ce qui en démarrait), le jeu n'était connu du surveillant et d'IGDB qu'au relevé
en ligne suivant (jusqu'à 30 min), et les erreurs du backend étaient avalées — la modale se
fermait sans rien ajouter ni rien dire.

- **Parcours en deux temps.** En création, on désigne d'abord le fichier (bouton ou
  glisser-déposer depuis l'Explorateur, `lib/tauri.onFileDrop`) ; `inspect_game_target`
  (`manual::inspecter`) en tire titre, cible, options et dossier ; une recherche de fiche
  part une fois ; le formulaire s'affiche ensuite, options avancées (options de lancement,
  dossier, jaquette) repliées. « Saisir un chemin ou une adresse à la main » saute la
  première étape (`steam://…`). En édition, le formulaire s'ouvre directement.
  ⚠️ La modale est montée en permanence : un dépôt n'est traité que si elle est ouverte.
- **Raccourcis** (`raccourci.rs`) : lus par l'API du shell (`IShellLinkW` + `IPersistFile`,
  crate `windows` 0.61, celle de wry, sans `Resolve`). 🔑 **Ne pas revenir à un lecteur
  maison du format `.lnk`** : essayé, il manquait 23 raccourcis sur 225 relevés sur une
  vraie machine (Battle.net, Riot, Rockstar posent une cible qui n'existe que sous forme de
  liste d'identifiants du shell). Avec l'API : 0 écart avec ce que Windows en dit.
  Un raccourci est **remplacé par sa cible et ses arguments** seulement si la cible est un
  `.exe` qui existe, qui n'est pas un client de launcher (`detected::peut_etre_un_jeu`), et
  que « Démarrer dans » est son propre dossier (c'est ce que fait `launch_executable`).
  Sinon on lance le raccourci tel quel, mais le dossier surveillé reste celui de la vraie
  cible. Le titre est le nom du raccourci, sans « - Raccourci ».
- **Dossier du jeu.** `detected::decrire` (titre de la Game Bar ou deviné, dossier par
  `title_and_root`), **jamais une étagère** (`E:\Games`, le Bureau, la racine d'un disque)
  ni le dossier d'un moteur partagé : sans dossier, le surveillant se rabat sur l'exécutable
  exact. Quand le titre vient d'un humain (nom d'un raccourci), `detected::dossier_nomme`
  prend l'ancêtre le plus haut qui porte ce titre : un jeu lancé par
  `…\Soulframe\Downloaded\Public\Tools\Launcher.exe` vit dans `…\Soulframe`. Seuil : le
  dossier contient tout le titre, ou en fait au moins la moitié (sinon le `bin` d'un autre
  jeu passerait pour celui de « Robin Hood »).
- **Garde-fous à l'enregistrement** (`manual::add` / `appliquer`) : titre non vide, cible
  existante (une adresse n'est pas vérifiable, elle passe ; en édition, la cible n'est
  revérifiée que si elle change — on doit pouvoir renommer un jeu dont le disque est
  débranché), guillemets d'un chemin collé retirés, **id libre** (`manual:titre-2`…).
  🔑 Doublon (`deja_present`) = même **lancement réel** (`lancement_reel` : la cible d'un
  raccourci lisible et ses arguments), cherché aussi parmi les jeux détectés : un jeu ajouté
  autrefois par son raccourci et le même ajouté par son exécutable sont un seul jeu (vu à
  l'essai). Les arguments distinguent : un émulateur sert autant de jeux qu'il a de ROM.
- **Options de lancement** : `GameDto.launch_args` (omis du JSON quand absent, donc rien ne
  change pour les launchers), passées à `launch_game`. 🔑 Ajoutées **telles quelles**
  (`Command::raw_arg`, ou les paramètres de `ShellExecuteW` pour un raccourci / une adresse),
  sans guillemets ni découpage de notre part — c'est ce que fait un raccourci Windows.
  Testé en lançant un vrai programme (`les_options_de_lancement_arrivent_telles_quelles`).
  Un `.exe` qui exige les droits d'administrateur (`CreateProcess` → erreur 740) est relancé
  par `ShellExecuteW`, qui affiche l'invite de Windows.
- **Fiche du jeu** : `search_game_sheets` → `igdb::chercher`. Différence avec `recognize`,
  qui décide seul et doit être strict : ici quelqu'un choisit, on montre donc jusqu'à 8
  fiches (DLC écartés sauf nom exact), marquées `exact` / `proche`. 🔑 **Présélection
  seulement si une seule fiche est exacte** (sinon une seule proche) : « Ocarina of Time »
  désigne à la fois le jeu de 1998 et son remake, et l'ordre d'IGDB ne dit pas lequel on
  possède. ⚠️ **Un appel par action, jamais à la frappe** : le quota IGDB est partagé.
  La fiche choisie voyage dans `ManualInput.fiche` (hero, genre, description, studio,
  année, captures) ; absente, rien ne bouge ; **présente mais vide, elle efface** (« Aucune
  de ces fiches »). Sa jaquette remplit le champ sauf image choisie à la main. Un titre
  deviné peut être remplacé par le nom de la fiche, un titre tapé jamais.
- **Publication immédiate** (`libwatch::hors_launcher_modifie`, appelé par les trois
  commandes, devenues `async`) : les jeux manuels ne font pas partie de l'empreinte locale,
  la veille ne les voit donc pas changer. On recompose tout de suite avec les possédés du
  dernier relevé en ligne ; si un relevé tourne, un fil attend la fin et publie par-dessus
  (en prévenant l'interface, à qui ce relevé a pu rendre une liste sans le jeu). Une
  modification qui change le titre ou la fiche oublie l'entrée du cache IGDB (`oublier`).
- **Front.** `addManualGame` / `updateManualGame` laissent remonter l'erreur (`callOrThrow`),
  affichée dans la modale. `updateManual` ne remplace que ce que le formulaire édite : repartir
  du jeu relu du fichier effaçait de l'écran favori, catégories et visuels de réserve.
  `fromDto` garde `coverSource` (la jaquette telle que stockée) : sans elle, « Modifier »
  présentait un champ vide et enregistrer effaçait la jaquette. ⚠️ Les boutons
  « Rechercher » et « Ajouter le jeu » ne sont **pas désactivés** pendant l'attente (la
  fonction ignore un second clic, `aria-busy` le dit) : un bouton désactivé perd le focus,
  qui retombait sur la page.
- **Réparation au démarrage** (`manual::reparer`, dans `setup`, avant le premier scan) : les
  jeux ajoutés avec l'ancien formulaire dont le dossier est celui du fichier lancé, quand ce
  fichier est un raccourci ou vit sur une étagère, reçoivent le dossier de la vraie cible —
  ou plus de dossier du tout. Seul le dossier change, la cible marche déjà. Idempotente.
- **Essai de bout en bout** dans un profil séparé : `npm run tauri dev -- --config <fichier>`
  avec `{ "identifier": "fr.torii-app.torii.essai" }` (dossier de config à part, aucune donnée
  réelle touchée), pilotage par CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`).
  Un dépôt de fichier se simule en émettant `tauri://drag-drop` (`plugin:event|emit`).
  ⚠️ Via `npm run`, le `--` est mangé sous PowerShell : passer par `npx tauri dev --config …`,
  sinon l'appli démarre avec le vrai identifiant.
- ⚠️ **Limite connue** : le suivi de session rattache un process à un jeu par son dossier.
  Plusieurs jeux d'un même émulateur partagent ce dossier, donc la partie est attribuée au
  premier d'entre eux.

### Trouvés sur ce PC — `platforms/suggestions.rs` (fait)

Sous la zone de dépôt de « Ajouter un jeu », la liste des jeux présents sur la machine que
la bibliothèque n'a pas : cases à cocher, « Ajouter les n jeux cochés », « Ignorer ». Rien
n'est ajouté sans qu'on coche, et rien ne part en ligne.

- **Deux sources, choisies sur mesure** (machine de dev) :
  - les **dossiers de jeux** désignés par l'utilisateur (`game_folders.json`, pastilles dans
    la modale) : chaque sous-dossier est un jeu possible. Sur 22 sous-dossiers réels :
    11 déjà connus, 8 sans exécutable (restes de désinstallation, installeurs, ROM), 3 jeux ;
  - la **liste de la Game Bar** (`detected::executables_de_la_game_bar` + `identify`) : les
    jeux que Windows a vus tourner, y compris avant l'installation de Torii. Le surveillant
    ne les adopte qu'à leur prochain lancement ; ici on peut les ajouter tout de suite.
  - ⚠️ **Pas les raccourcis du Bureau et du menu Démarrer** : 197 vers un `.exe`, 115 après
    filtrage, dont une demi-douzaine de jeux. Rien de fiable n'y distingue un jeu d'Office.
- **Déjà connu** (`Connus`) : un sous-dossier qui contient le dossier d'un jeu de la
  bibliothèque ou vit dans le sien ; un exécutable sous le dossier d'un jeu connu ; un titre
  identique. 🔑 Pour la Game Bar, un titre **contenu** dans celui d'un jeu connu suffit
  (6 lettres au moins de part et d'autre) : son titre est deviné, et « Rainbow Six » y est le
  sosie de « Tom Clancy's Rainbow Six Siege » installé ailleurs par Ubisoft Connect. Les jeux
  manuels et détectés sont relus sur le disque en plus du dernier relevé : un ajout tout
  frais disparaît des propositions avant même que le relevé ne suive.
- **L'exécutable d'un dossier** (`executable_principal`) : jusqu'à 4 niveaux, 4 000 entrées
  au plus, sans les dossiers annexes (`_CommonRedist`, `Redist`, `MD5`…) ni les outils
  (`peut_etre_un_jeu` + `QuickSFV`, `config`, `benchmark`…). Préférence : un nom qui parle du
  jeu (comparé au dossier), puis **le moins profond** — le lanceur à la racine, que vise le
  raccourci de l'éditeur, plutôt que le binaire caché dans `bin\` —, puis le plus gros.
  Un dossier sans exécutable est tu, pas proposé « à compléter ».
- **Titre** : le nom de l'exécutable quand le dossier le contient avec du bruit en plus
  (`LanternKeeperX7k2\Lantern Keeper.exe` → « Lantern Keeper » : un exécutable est nommé par
  l'éditeur, un dossier souvent par une archive), sinon la devinette de la détection.
- **Ajout** : `add_manual_games` → `manual::add_plusieurs` (mêmes contrôles qu'un ajout seul,
  un refus n'empêche pas les autres, un message par refus), puis **une seule** publication.
  Les fiches arrivent par la passe IGDB habituelle, qui cherche douze titres par appel :
  aucun appel de plus que pour un jeu ajouté autrement.
- **Ignorer** : `suggestions_ignored.json` (exécutables normalisés), « Réafficher les n jeux
  ignorés » vide la liste. Un exécutable retiré de la bibliothèque après détection
  (`detected_ignored.json`) n'est pas reproposé non plus.
- Front : focus rendu après chaque bouton qui disparaît (croix d'un dossier, « Ignorer »,
  « Réafficher ») — la case suivante, sinon « Ajouter un dossier de jeux ». ⚠️ Pour
  « Ignorer », après la mise à jour de la liste : `nextTick` appelé avant passait avant que la
  ligne ne disparaisse, et le focus partait sur la case retirée.
- Coût mesuré : 70 à 160 ms pour deux dossiers de jeux et la Game Bar, à chaque ouverture de
  la modale (hors thread principal).
- Diagnostic : `cargo run --example suggestions [-- <dossier>…]`, sans rien écrire.

## Durcissement du proxy — cache, limites par IP, listes blanches (fait)

Préparation d'une diffusion large. Le constat de départ : `PROXY_TOKEN` était « optionnel »
et n'avait **jamais été posé en production** — le proxy IGDB/ITAD répondait 200 à n'importe
quel `curl`. Et il ne pouvait pas en être autrement : son URL part en clair dans chaque
binaire installé, donc aucun secret partagé ne distingue Torii d'un script.

- 🔑 **Deux défenses, pas trois.** Le **cache** (une réponse servie depuis le cache ne
  coûte ni appel IGDB, ni token Twitch — et elle sert aussi les joueurs, puisque tout le
  monde demande les mêmes jeux populaires) et une **limite par IP**. Le reste est du
  théâtre. `PROXY_TOKEN` est conservé comme interrupteur d'urgence, et le README dit
  désormais qu'il n'est pas une protection.
- **IGDB n'avait aucun cache** (seul `/itad/` en avait un). Une requête POST ne se cache
  pas telle quelle : la clé est une URL GET synthétique `<origin>/__cache/igdb/<endpoint>?q=<sha256(corps)>`.
  🔑 Bâtie sur l'`origin` **entrante** — le cache Cloudflare est cloisonné par zone, une
  clé pointant ailleurs ne serait jamais relue.
- ⚠️ Contrairement à ce que laisse croire la doc Cloudflare, le cache **fonctionne bien
  sur `*.workers.dev`** (vérifié : `CF-Cache-Status: HIT` sur le déploiement réel). Pas
  besoin de domaine personnalisé pour ça.
- `RL_AMONT` (600/min) n'est décomptée **qu'en cas de miss** — un joueur croise surtout des
  jeux déjà demandés par d'autres, un script fabrique des requêtes inédites et paie
  chacune des siennes. `RL_TOTAL` (900/min) compte tout et protège le quota de requêtes du
  compte (100 000/jour, **partagé avec `torii-api`**).
- 🔑 CALIBRAGE : le client se throttle à 300 ms/appel (`CALL_DELAY_MS`) et une recherche par
  nom coûte 2 appels → plafond légitime ≈ **200 appels/min**, au tout premier lancement
  seulement. Les limites laissent 3× de marge (colocation, réseau familial).
- ⚠️ **wrangler 4 obligatoire** : wrangler 3 ignore *silencieusement* `[[ratelimits]]` et
  déploie un Worker sans limite (`--dry-run` affiche « No bindings found »). Le Worker
  répond donc **503** si les bindings manquent, plutôt que de tourner grand ouvert — c'est
  précisément l'erreur de `PROXY_TOKEN` qu'on ne refait pas.
- Listes blanches : les endpoints ITAD sont désormais bornés comme ceux d'IGDB (relevés sur
  **tout l'historique** de `store.rs`, pas seulement la version courante — les anciens
  clients doivent continuer de marcher). Corps borné à 16 Ko, vérifié **après lecture**
  aussi (un envoi `chunked` n'annonce aucune taille). Pas d'en-têtes CORS : aucun client
  n'est un navigateur, et les annoncer aurait permis à une page tierce de faire marteler le
  proxy par le navigateur de ses visiteurs — donc depuis autant d'IP différentes.

### 🔑 Le piège corrigé au passage : une panne était mémorisée comme une absence

`igdb_meta_cache_v1.json` est un `HashMap<String, Option<IgdbMeta>>` où `None` signifie
« cherché, absent d'IGDB — ne plus chercher ». Or `query()` renvoyait `Option` et
**écrasait la différence** entre « IGDB a répondu, rien trouvé » et « l'appel a échoué » :
un Wi-Fi coupé au premier lancement privait définitivement les jeux concernés de
description, genre et jaquette. Le cache n'a pas d'expiration — c'était sans retour.

Poser une limite sans corriger ça aurait transformé chaque 429 en dégât permanent.

- `query` renvoie maintenant `Reponse::{Corps, Panne, Limite}` ; `name_meta` renvoie
  `Issue::{Trouve, Absent, Panne, Limite}`. **Seul `Absent` entre en cache.**
- `steam_metas` renvoie une `PasseSteam { metas, interroges, limite }` : `interroges` liste
  les appids réellement tranchés. Un appid absent d'un lot dont l'appel a échoué reste
  inconnu ; un appid qu'`external_games` n'a rattaché à rien est, lui, vraiment absent.
- Sur `Panne` au 1ᵉʳ appel de `name_meta`, on ne tente pas le repli `search` : un « rien
  trouvé » au second appel ne prouverait rien de plus, et mémoriserait une absence fausse.
- `Limite` interrompt la passe (les appels suivants seraient refusés pareillement et
  compteraient quand même), et la passe incomplète est tracée dans le journal.

## Durcissement de l'API sociale (fait) — sessions, ménage, limites, appareils

- **Les sessions ne mouraient jamais.** `authenticate` ne regardait pas l'âge du jeton,
  `last_seen_at` n'était jamais mis à jour, rien ne purgeait la table. Désormais
  `SESSION_TTL` = 6 mois **d'inactivité** (Torii bat le cœur toutes les 30 s : un appareil
  utilisé ne tombe jamais), la session morte est supprimée au moment où on la découvre, et
  le ménage nocturne ramasse le reste.
- 🔑 `REFRESH_MIN` = 24 h, et **surtout pas une écriture par requête** : à 30 s de
  battement ce serait 2 880 écritures/jour et par appareil, contre 100 000/jour offertes
  pour TOUT le service. Une écriture par appareil et par jour suffit à distinguer un
  appareil vivant d'un appareil abandonné.
- **Écran « mes appareils »** (Réglages → Réseau Torii) : `GET /v1/sessions`,
  `DELETE /v1/sessions/{id}`, `DELETE /v1/sessions` (tous les autres). Colonne `id`
  ajoutée (migration `0002`) — un identifiant **public**, distinct de `token_hash` qui ne
  sort jamais du serveur. `current` marque cet appareil : sans lui, le seul faux pas
  possible de l'écran serait de se déconnecter soi-même.
  ⚠️ Ne pas confondre avec les appareils de `libraryIndex` juste au-dessus dans les mêmes
  réglages : ceux-là ont **déposé une bibliothèque**, ceux-ci ont une **session ouverte**.
- **Limites à la minute** (`RL_API` 300 et `RL_CODE` 5 par connexion, `RL_CODE_GLOBAL` 20 pour le
  web et 20 pour l'application), complétées par des compteurs journaliers (troisième passe, plus bas). 🔑 La globale n'est pas un doublon : les garde-fous de `login_codes`
  sont **par adresse e-mail**, donc 10 000 adresses les traversent sans en déclencher un
  seul, et une attaque distribuée a autant d'IP qu'elle veut. Ce qu'on protège, c'est le
  compte Resend — suspendu, plus personne ne se connecte, comptes existants compris.
- **HMAC** pour le laissez-passer d'inscription, au lieu de `SHA256(poivre + message)`.
  ⚠️ NE PAS étendre `hmac` aux jetons ni aux codes : `hash` y range des valeurs à forte
  entropie qu'on ne fait que comparer, et changer sa formule invaliderait d'un coup toutes
  les sessions ouvertes. HMAC ne sert que là où le CLIENT rapporte le message.
- **`body()` borne la lecture après coup**, pas seulement sur `content-length` : un envoi
  `chunked` n'annonce aucune taille et traversait l'ancien contrôle. 🔑 `updateMe` est le
  seul appelant qui distingue « corps vide » de « corps illisible » — les autres finissent
  de toute façon en 400 faute du champ attendu, alors que lui répondait **200 avec le
  compte inchangé** : un appel refusé qui a l'air d'avoir réussi.
- Déclencheur cron `17 4 * * *` → `menage()`. `presence` n'est purgée qu'au bout d'un mois :
  une ligne par compte, réécrite au même endroit, donc elle ne croît pas — l'effacer plus
  tôt coûterait une écriture pour la recréer au retour de la personne.

### Deuxième passe (migration `0009`) — pseudos, connexion, amis, quotas

- **Pseudos** (`server/src/pseudo.js`, seule porte d'entrée : inscription, `PATCH /v1/me`,
  compte d'un ancien client). 🔑 **Liste blanche** : lettres, chiffres, espace, `- _ . '`,
  2 à 40 caractères ; tout le reste est refusé (emoji, invisibles, U+202E, accents
  empilés). On refuse, on ne corrige pas en silence. Pas deux alphabets dans un pseudo
  (« а » cyrillique = sosie du « a » latin), sauf latin + écritures d'Asie de l'Est (règle
  très restrictive de l'UTS #39). Noms de l'équipe réservés, insultes refusées, même
  déguisés (« t0r11 ») ; ⚠️ les mots courts ou ambigus ne sont cherchés que comme mot
  entier, pour laisser vivre « Badminton » ou « Scunthorpe ».
- **Pseudo unique** : colonne `display_name_key` (sans casse, accents ni séparateurs) sous
  index unique. Les pseudos d'avant reçoivent leur clé au passage horaire du cron
  (`remplirClesPseudos`, le calcul est en JS) ; deux comptes qui portaient déjà le même la
  gardent tous deux, le second avec une clé `ancien:<id>`.
- **Un changement tous les 30 jours**, contrôlé par le serveur (`display_name_changed_at`) ;
  le premier est libre, renvoyer le même pseudo ne coûte rien. Le compte expose
  `displayNameChangeableAt`, l'appli grise le champ et fait confirmer le changement.
- Le pseudo d'office d'un **ancien client** n'est plus le début de l'adresse e-mail (que
  les amis voyaient) mais « Joueur 123456 ».
- **Connexion** : 10 codes faux en 24 h par adresse, tous codes confondus
  (`login_echecs`), puis plus aucun code jusqu'au lendemain. Avant, redemander un code
  remettait le compteur à zéro : 600 essais par jour, une chance sur 1 700 de tomber juste.
- **Demandes d'ami** : 20 nouvelles par jour (`invitations_jour`). Les refus se comptent par
  couple (`refus_amis.refus`) : les deux premiers ne bloquent rien, le 3e interdit de
  redemander pendant 10 jours (`refusee_plusieurs_fois`, avec `retryAt`), puis le compteur
  repart de zéro ; un mois sans refus et le cron les oublie. Supprimer une demande reçue
  compte comme un refus.
- **Blocage** (`blocages`, `POST /v1/friends/block`, `GET /v1/friends/blocked`,
  `DELETE /v1/friends/blocked/{id}`) : l'amitié, les demandes et les refus entre les deux
  disparaissent. Le bloqué reçoit `introuvable` en invitant (code d'ami ou identifiant), ne
  voit plus la personne dans ses suggestions ni son profil (réservé aux amis), et n'est pas
  prévenu ; celui qui bloque doit débloquer pour inviter (`bloque_par_moi`). Débloquer ne
  refait ni l'amitié ni la demande.
- **Limites par compte** (`RL_COMPTE` 120/min, `RL_ECRITURE` 30/min pour tout ce qui
  écrit, battement de présence excepté) : les limites par IP ne voient pas un compte qui
  change de connexion, et un seul compte qui boucle épuiserait les quotas gratuits.
- Texte montré aux amis (titre du jeu en cours) nettoyé des caractères invisibles
  (`texteAffichable`). Réponses `no-store` et `nosniff`. Codes de connexion et codes d'ami
  tirés **sans biais de modulo** (`uniforme`). Site web : HSTS d'un an avec sous-domaines,
  `Cross-Origin-Opener-Policy`.

### Troisième passe (migration `0010`) — compteurs journaliers

Ajoutée avec la création de compte sur le web. 🔑 Les limites à la minute laissaient vider les 100
e-mails quotidiens en 5 minutes, et la limite globale était comptée avant l'anti-robot : de fausses
demandes suffisaient à bloquer les connexions de tous. `server/src/quotas.js` tient en base 50 e-mails
par jour pour le web et 50 pour l'application, 10 codes et 3 comptes par connexion internet (IPv4, ou
/64 en IPv6 ; une empreinte qui change chaque jour, jamais l'adresse). Adresses jetables courantes
refusées (`jetables.js`). Côté Boutique, un compte ne prend pas plus de 40 appels par minute au
comparateur (`RL_COMPTE` du proxy), et un visiteur 12. Les tests de bout en bout (`server/test/inscription.test.js`) font
tourner le vrai Worker sur SQLite en mémoire : Node 22.13 au moins.

## Accessibilité (fait) — langue, contrastes, focus, modales

- **`<html lang="fr">`** ([index.html](index.html)). C'était `en` : un lecteur d'écran lisait
  toute l'interface avec une voix anglaise. Une ligne, et c'est la plus rentable du lot.
- **Contrastes.** Mesurés dans l'application qui tourne, pire cas sur les quatre fonds
  (`--bg`, `--surface`, `--surface-2`, `--surface-3`) :

  | | avant (pire cas) | après |
  |---|---|---|
  | `--text-faint` sombre | 3,01 | **4,60** |
  | `--text-faint` clair | 2,69 | **4,54** |
  | `--accent` comme texte, clair | 3,31 | **4,60** |
  | `--accent-ink` sur `--accent`, clair | 3,74 | **5,45** |

  🔑 Vérifier sur `--surface-3` et pas sur `--bg` : un texte peut passer sur le fond de page
  et échouer dans un menu, et c'est le cas qu'on ne voit jamais à l'œil.
  ⚠️ L'accent du thème CLAIR a été assombri (#ec4b30 → #c63118) : le blanc posé dessus ne
  passait pas sur les boutons d'action, et l'accent sert aussi de couleur de TEXTE à
  49 endroits. Le thème sombre était déjà bon (6,7:1) et ne bouge pas. Remonter
  `--text-faint` rapproche forcément « faint » de « dim » — c'est le prix d'un texte
  lisible, pas un réglage à défaire.
- **`outline: none` retiré des 9 champs de saisie.** Ils retombent sur l'anneau global
  `:focus-visible` de `style.css` : un seul style de focus pour toute l'application, au
  lieu d'un simple changement de bordure — qui était le seul indice dans la recherche.
- **`useFocusTrap`** ([src/composables/useFocusTrap.ts](src/composables/useFocusTrap.ts)),
  posé sur 6 surfaces : AddGameModal, ToriiSignInDialog, SettingsView, GameDetail,
  StoreGameDetail, confirmation de retrait d'ami. Trois responsabilités, et il faut les
  trois : entrer (le focus va dans la modale), tourner en rond (Tab du dernier revient au
  premier), **rendre** (à la fermeture, le focus retourne au bouton qui a ouvert).
  ⚠️ Le conteneur doit porter `tabindex="-1"` — repli quand la modale n'a aucun élément
  focusable, sans quoi le focus retombe sur `<body>`. Écouteur en **capture** sur le
  document : un champ de la modale peut traiter Tab lui-même, on décide avant lui.
- **`role="status"` + `aria-live="polite"`** sur le conteneur des toasts. 🔑 Sur le
  CONTENEUR, qui existe en permanence : une région live ajoutée en même temps que son
  contenu n'est pas annoncée.
- Échap ferme le menu des catégories et rend le focus au bouton. Il ne se fermait qu'au
  clic à côté — un geste que le clavier n'a pas.
- ⚠️ **Correction d'un constat d'audit erroné** : les menus déroulants (catégories,
  lancement, écrou, présence) SONT accessibles au clavier — ce sont de vrais `<button>`
  portant déjà `aria-expanded`. Il n'y manquait que `aria-haspopup` et Échap. Ne pas
  repartir de l'idée qu'ils sont à refaire.

## Durcissement de la WebView (fait) — CSP et portée du protocole `asset`

`tauri.conf.json` avait `"csp": null` et `assetProtocol.scope: ["**"]` : aucune barrière
dans la WebView, et la possibilité d'y lire **n'importe quel fichier du disque**. Rien
d'exploitable — un seul `v-html`, sur des SVG locaux — mais dans Tauri une injection front
donne accès à `invoke`, donc au lancement de processus. C'est le genre de dette qu'on paie
le jour où quelqu'un ajoute un `v-html` de trop.

- **La directive qui compte, c'est `script-src 'self'`** : sans `'unsafe-inline'`, un
  `<img onerror=…>` injecté ne s'exécute pas. Le reste est du renfort.
- ⚠️ **`img-src` reste large (`https:`), et c'est délibéré.** Les jaquettes viennent de CDN
  qu'on ne construit pas : Steam, IGDB, GOG, Epic, ITAD, Instant Gaming renvoient leurs URL
  dans leurs réponses d'API, et leurs noms d'hôtes changent. Une liste blanche incomplète =
  des jaquettes manquantes chez certains, en silence. Un hôte d'images n'exécute rien : on
  échange une protection quasi nulle contre un risque de régression réel.
- `connect-src 'self' ipc: http://ipc.localhost` peut, lui, être serré : **le front ne fait
  aucun `fetch`** (vérifié), tout passe par le pont Tauri.
- 🔑 **`dangerousDisableAssetCspModification: ["style-src"]`** — le piège du lot. Tauri
  ajoute ses propres hachages aux directives, et la spec CSP dit qu'une directive
  contenant un hash **ignore `'unsafe-inline'`**. Or l'application a 13 liaisons `:style`
  (le dégradé de chaque jaquette, la position du menu contextuel…) : si `'unsafe-inline'`
  devenait inerte, la grille perdrait tous ses fonds. Le drapeau interdit à Tauri de
  toucher `style-src`, donc notre `'unsafe-inline'` reste effectif.
- `devCsp` est posée en parallèle (Vite + HMR : `'unsafe-inline'`, `'unsafe-eval'`,
  `ws://localhost:1420`) pour que `npm run tauri dev` continue de marcher.
- **Portée `asset` = les extensions d'images, pas `**`.** La liste reflète exactement le
  filtre du sélecteur de jaquette (`AddGameModal.browseCover`). Les motifs sont écrits en
  classes de caractères (`**/*.[jJ][pP][gG]`) parce que les globs sont **sensibles à la
  casse** et qu'un chemin peut être saisi à la main. Ça ne protège pas d'une lecture
  d'image, mais ça ferme `credentials.dat`, les documents et le code source.
  ⚠️ Ne pas restreindre à un dossier : la jaquette d'un jeu manuel est un fichier que
  l'utilisateur choisit **où il veut** et qui reste sur place (cf. `displayableCover`).
- Vérifié : le `dist/index.html` produit ne contient **aucun script ni style en ligne**
  (un `<script src>` et un `<link rel=stylesheet>`), donc `script-src 'self'` passe sans
  hachage. Et la politique appliquée telle quelle dans un navigateur ne produit **aucune
  violation** sur la grille, une fiche de jeu et les Paramètres.

**✅ Vérifié sur un vrai binaire de production** (`npm run tauri build`, `dev=0`, lancé seul
le 2026-09-06) : « démarrage » à 09:00:50, « bibliothèque synchronisée (848 jeux) » à
09:00:55, et cinq fichiers de configuration réécrits — dont `library_cache_v1.json` **cinq
secondes** après le lancement, contre sept au démarrage de référence. Le front atteint donc
bien le natif à travers l'IPC sous la CSP de production.

⚠️ **Reste non exercé : la portée `asset`.** Il n'y a aucun jeu manuel avec une jaquette
locale sur la machine de dev, donc le protocole `asset` n'a jamais été sollicité. Si les
motifs étaient faux, le symptôme serait une jaquette manquante sur un jeu ajouté à la main
— jamais une application cassée.

### 🔑 `cargo build --release` NE teste PAS la CSP de production

Piège coûteux, qui m'a fait annoncer à tort que la CSP cassait l'application. `tauri-build`
émet `cargo:rustc-cfg=dev` pour **tout** build lancé hors du CLI Tauri — `cargo check`,
`cargo build`, **et `cargo build --release`**. Et `dev` veut dire que c'est la `devCsp`,
la permissive, qui s'applique. Un binaire release construit à la main ne prouve donc
**rien** sur la politique réelle.

Le vérifier en une commande, avant de conclure quoi que ce soit :

```bash
for d in src-tauri/target/release/build/torii-*/; do
  printf '%s dev=%s\n' "$d" "$(grep -c 'cfg=dev' "$d/output")"
done
```

Seul `npm run tauri build` produit un `dev=0`. ⚠️ Il finit en erreur sur la signature de
l'updater sans `TAURI_SIGNING_PRIVATE_KEY` — mais **le `.exe` est écrit avant** cette
étape, donc il reste testable (le bundle NSIS aussi).

Corollaire à retenir : chercher la politique dans le `.exe` ne marche pas non plus, les
assets du front y sont **compressés** (ni le titre HTML ni le nom du bundle JS ne s'y
retrouvent). L'absence d'une directive dans le binaire ne prouve rien.

## Cadence adaptative du battement (fait) — le plafond passe de ~34 à ~160 joueurs

Le battement était à **30 s en permanence**, et chacun fait une requête Worker **et** une
écriture D1 : 2 880 par jour et par joueur laissant Torii ouvert, contre 100 000/jour
offertes pour *chacune* de ces deux ressources — donc **~34 joueurs allumés en continu**.
⚠️ Ce n'était pas une découverte : `server/README.md` écrivait déjà « soit une trentaine de
testeurs ». Le calcul était posé, il n'avait simplement jamais été suivi d'effet.

- **Trois rythmes** (`cadence_pour`, pur et testé, comme `presence_for` juste à côté) :
  **30 s** si quelqu'un joue (moi ou un ami), **90 s** si des amis sont en ligne sans
  jouer, **5 min** si personne n'est en ligne. Journée réaliste (2 h de jeu, 4 h avec des
  amis, 18 h seul) : ~620 requêtes/jour au lieu de 2 880 → **~160 joueurs**, ~350 pour une
  journée sans personne.
- 🔑 **Ce qu'on ne ralentit pas** : le bandeau « un ami lance un jeu ». Son délai est borné
  par le rythme, donc 90 s au pire *quand des amis sont connectés* — le seul moment où ça
  compte. Dès que quelqu'un joue, on est à 30 s. C'est tout l'objet des trois paliers
  plutôt qu'un seul repli.
- 🔑 **La rétention voyage avec le battement** (`Presence.ttl`, borné 60–900 s par le
  serveur). Une valeur fixe ne peut pas convenir aux deux extrêmes : à 90 s un joueur au
  repos disparaîtrait entre deux battements, à 900 s quelqu'un qui ferme Torii en pleine
  partie resterait « en jeu » un quart d'heure. ⚠️ Le champ **absent** = ancien
  comportement (90 s) : les versions déjà installées ne changent pas d'un iota, et un test
  vérifie qu'il ne part pas quand il n'est pas posé.
- ⚠️ **Poule et œuf, résolu par le rythme PRÉCÉDENT** : la rétention doit couvrir l'attente
  qui suit, mais celle-ci dépend du cercle… qui arrive dans la réponse de cette requête. On
  se fie donc au rythme précédent (exactement la durée qu'on vient d'attendre, et le
  meilleur prédicteur), plancher à `NORMAL`. Exception volontaire : en partie on annonce la
  rétention la plus COURTE, pour ne pas rester « en jeu » après avoir fermé Torii.
- 🔑 **L'attente est découpée en tranches de 10 s** et on bat immédiatement si le jeu local
  a changé. Sans ça, lancer un jeu au rythme de repos mettrait cinq minutes à s'afficher
  chez les amis. C'est aussi ce qui rattrape le démarrage : `procwatch` n'a pas encore
  scanné au premier battement, donc un jeu déjà lancé est publié ≤10 s après.
- Le battement a lieu **avant** la première attente : la boucle dormait d'abord, ce qui
  laissait 30 s avant d'apparaître en ligne (et aurait fait 5 min avec les nouveaux rythmes).

Au-delà de quelques centaines de joueurs, il restera le push (WebSocket + Durable Objects)
ou le plan payant (5 $/mois, 50 M d'écritures D1/mois).

## Boutique — accueil façon Steam (`metadata/vitrine.rs`)

L'accueil de la Boutique n'est plus une grille de promos : vedette en carrousel, promos du
moment, classements à onglets (meilleures ventes, nouveautés populaires, jeux les plus
attendus), jeux offerts, rayons par genre, free-to-play, puis la grille « Toutes les
offres » d'avant (tris, « Au hasard », « Charger plus »). La recherche remplace le tout
par la grille de résultats, comme avant.

- 🔑 **La recherche garde les jeux qu'aucune boutique ne vend** (prix `null`,
  `StoreGridItem` côté interface) : c'est le cas de tout jeu pas encore sorti, qu'il faut
  pouvoir trouver pour le mettre en wishlist. Un jeu vendu seulement par des revendeurs
  masqués, lui, reste écarté (sinon des dizaines de « Aucune offre » noient les résultats).
  ITAD ne date pas un jeu à venir (`releaseDate` nul) : pour les 3 premiers jeux sans
  offre, `games/info/v2` donne l'appid, puis un seul `GetItems` (`include_release`) donne
  la sortie annoncée (`vitrine::sorties`), affichée à la place du prix. La fiche fait
  pareil (`FicheSteam.sortie`, jeux à venir seulement) et garde le bouton wishlist sans
  offre. Mêmes règles côté web (`store/src/offres.js`).

- 🔑 **Steam choisit les jeux, ITAD donne le prix.** Le comparateur ne sait pas ce qui se
  vend ni ce qui sort ; Steam ne connaît que son propre prix. Chaque rayon Steam passe
  donc par `ids_itad` (appid → id ITAD) puis un `games/prices/v3` groupé, et la meilleure
  offre est choisie par `store::cheapest` — revendeurs masqués exclus, comme partout.
- **Endpoints Steam sans clé** : `IStoreQueryService/Query` (filtres et tri, visuels,
  tags, avis, description dans la langue), `IStoreBrowseService/GetItems`,
  `tagdata/populartags/<langue>` (noms des tags, `steam_tags_cache_v1.json`, 30 j).
  `country_code` = la région : ici, contrairement à `steam_store.rs`, on VEUT ce que
  Steam vend dans le pays.
- ⚠️ **`GetWeeklyTopSellers` est MONDIAL** (mêmes listes FR/US/JP malgré `country_code`)
  et figé pour la semaine. Les meilleures ventes viennent de `Query` `sort: 10`, qui, lui,
  dépend du pays (mesuré).
- ⚠️ **`sort` n'est pas documenté** : 10 = ventes du moment (pays), 13 = popularité
  (meilleur classement des jeux à venir). `release_date_filter` est **ignoré** sans un
  `release_date_type` inconnu : les nouveautés = top 150 des ventes filtré sur une sortie
  de moins de 75 jours, puis `GetItems` pour ces seuls jeux.
- **Contenu adulte** : descripteurs 3 et 4 exclus (`content_descriptors_excluded` ET
  relecture côté Rust). Tags masqués sur les cartes : nudité, sexe, gore, violence,
  free-to-play (la carte dit déjà « Gratuit »). `type != 0` (matériel, Steam Deck) écarté.
- ⚠️ **ITAD marque « H » (plus bas historique) un jeu à plein tarif** qui n'a jamais été
  moins cher (Call of Duty à 69,99 €, -0 %). `record` exige donc une remise. Le drapeau
  `S` (plus bas d'UNE boutique) n'est jamais affiché comme record.
- **Vedette** : populaires, promo Steam ≥ 20 %, avis ≥ 75 %, bannière présente — ET
  meilleure offre toutes boutiques encore ≥ 20 % (`garder_vraies_promos` : Disney
  Dreamlight Valley ressortait à -4 % chez un autre vendeur). L'interface retire les jeux
  déjà possédés. Défilement 8 s, en pause au survol, au focus, fenêtre cachée ou
  « réduire les animations ».
- **Jeux offerts** : `deals/v2?sort=price`, seulement `type: "game"` à 0 € (la tête de
  liste contient aussi DLC, démos et bandes-son à 0 €).
- 🔑 **appid → id ITAD : un appel groupé `POST lookup/id/shop/61/v1`**. Cache
  `itad_ids_cache_v1.json` (trouvé : 90 j, absent : 1 j, panne : rien), écritures sous verrou
  (plusieurs rayons en parallèle). Pas de repli jeu par jeu s'il échoue : c'était une salve de
  plus sur un comparateur déjà en difficulté.
- ⚠️ **LE QUOTA DU COMPARATEUR EST PARTAGÉ PAR TOUS LES UTILISATEURS** (une seule clé, dans
  le proxy). Le 22/10/2026, deux saturations de plusieurs minutes (ITAD répond 429, corps
  vide, sans `Retry-After` — à ne pas confondre avec le 429 du proxy, qui a un texte et
  `Retry-After: 60`) pendant une soirée d'essais de la Boutique, quand chaque jeu jamais
  vu se résolvait en un appel séparé. Deux protections depuis :
  - `store::get_json` / `post_json` **se mettent en pause** après un 429 (`Retry-After`,
    60 s par défaut) : plus aucun appel au comparateur pendant ce temps ;
  - l'appel groupé ci-dessus (une douzaine d'appels → un seul par rayon).
- 🔑 **LA WISHLIST FAISAIT SATURER LE COMPARATEUR** (mesuré le 19/12/2026 sur le journal et le
  trafic du proxy) : `games/lookup/v1` appelé UNE FOIS PAR JEU à chaque chargement, soit 80
  requêtes en quelques secondes pour 70 jeux, et presque tous les refus arrivaient deux ou trois
  minutes après une telle salve. `store::wishlist` fait maintenant **deux appels quelle que soit
  la taille de la liste** : les identifiants manquants, puis les prix de tous les jeux (Steam et
  Torii ensemble, 200 par appel). Les titres et jaquettes viennent de Steam. Les versions
  jusqu'à la 0.34.0 appellent toujours jeu par jeu : le proxy garde ces réponses 30 jours.
- ⚠️ **Les conditions d'IsThereAnyDeal** (docs.isthereanydeal.com) : les citer (`SourcePrix.vue`, partout où
  des prix s'affichent, et le pied du site), ne pas modifier prix ni liens, ne pas leur faire concurrence, et
  ne jamais contourner les limites (une deuxième clé = bannissement).
- 🔑 **LA MÉMOIRE COMMUNE : UN JEU DEMANDÉ PAR L'UN SERT À TOUS LES AUTRES** (`proxy/src/memoire.js`,
  base D1 `torii-memoire`). Le proxy range les réponses d'ITAD **jeu par jeu** : sur une liste de 70
  jeux dont 65 sont connus, il n'en demande que 5, en un appel. Elle vaut pour le web et pour toutes
  les versions installées, et pour tous les centres de données de Cloudflare (leur cache, lui, est
  local). Toutes les 15 min, le proxy rafraîchit seul les jeux les plus demandés.
  - Prix : 20 min dans une liste, 5 min pour un jeu seul (une fiche). Une promo terminée n'est
    jamais rendue. ⚠️ Un jeu absent d'une réponse de prix est retenu comme « sans offre ».
  - ⚠️ Des abonnements ne sortent jamais à moitié : pour l'application, un jeu absent n'en a pas.
  - ⚠️ La base partage le quota gratuit de D1 avec celle des comptes : le proxy compte ses écritures
    et s'arrête à `MAX_ECRITURES` par jour. Sans base, ou base en panne, il redemande à ITAD.
- 🔑 **COMPARATEUR SATURÉ : LES DERNIERS PRIX CONNUS, DATÉS, PUIS UN RAFRAÎCHISSEMENT TOUT SEUL.**
  Trois étages, du plus commun au plus proche :
  - le **proxy** garde la dernière réponse à chaque question (`proxy/src/secours.js`) et la rend
    quand ITAD refuse, avec l'heure du relevé (`x-torii-releve`) et le délai (`x-torii-reprise`) ;
  - l'**application** garde les prix déjà vus (`metadata/secours.rs`, `itad_secours_cache_v1.json`).
    `store::prix` est le seul chemin vers les prix : moins de 5 min, il ressert sans appel ; sur un
    refus, jusqu'à 24 h. Les recherches ne sont jamais écrites sur le disque ;
  - l'**interface** (`useReprise`) demande à `store_reprise` quand revenir et recharge l'écran
    affiché, sans rien effacer. `PrixReleves.vue` dit l'heure des prix.
  - ⚠️ Un prix de secours porte TOUJOURS `releve`, de ITAD jusqu'à la carte : ne jamais composer un
    prix sans le reporter. Une offre terminée depuis est retirée, et `useWishlistNotifier` ignore
    ces prix : une notification enverrait vers une promo finie.
  - ⚠️ `store_deals` et `store_search` rendent une liste VIDE quand le comparateur ne répond pas.
    Seul `store_reprise` distingue « rien trouvé » d'une panne.
- 🔑 **DANS L'APPLICATION, UNE PANNE N'EST JAMAIS REMPLACÉE PAR LA DÉMO.** Le pont
  `lib/tauri.ts` renvoie `null` hors Tauri ET sur une commande en échec ; les `?? mock`
  de `useStore` et `useWishlist` affichaient donc, comparateur saturé, la fiche de
  Baldur's Gate 3 (premier jeu de la démo) pour n'importe quel jeu cliqué, ou la
  wishlist fictive. Les données de démo ne servent plus que si `!hasTauriRuntime()` ;
  sinon les derniers prix connus, ou « Le comparateur de prix ne répond pas pour l'instant ».
- **Coût réseau** : à l'ouverture, 2 appels Steam + 2 vitrines ITAD (cache proxy 10 min) +
  la résolution d'ids (souvent nulle) + 1 prix groupé. Onglets, genres et free-to-play ne
  sont demandés qu'au clic ou à l'arrivée à l'écran (`useQuandVisible`). Le front garde
  tout 30 min, indexé par région + langue (`useStoreHome`) ; masquer un revendeur
  recharge l'accueil et périme les rayons.
- ⚠️ **`useStore()` ne charge plus la vitrine à l'instanciation** : `App.vue` l'instancie
  au démarrage, ce qui coûtait un appel au comparateur à chaque lancement de Torii.
  `StoreView` appelle `ensureDeals()` à l'ouverture.
- **Personnel, calculé sur le PC** : badge « Dans ta bibliothèque » / « Partage familial »
  (`usePossession` : appid pour les rayons Steam, titre normalisé pour les offres ITAD),
  ordre des genres selon la bibliothèque (genres IGDB FR **et** EN), « Ta wishlist en
  promo » (mêmes données que la page Wishlist, chargées une fois par session). Pas de
  rayon de recommandations (refusé par l'utilisateur).
- Une carte sans id ITAD ouvre la page Steam (`pageSteam`) au lieu de la fiche produit.
- **Démo web** : `data/storeMock.ts` = relevé réel du 22/10/2026 (titres, visuels à
  empreinte, avis, prix) ; seules les dates de fin des jeux offerts sont recalculées.
  Dans l'application, une panne s'affiche (« Réessayer ») : jamais de données de démo.
- Exemple : `cargo run --example vitrine [FR|US|JP] [fr|en]` (dossier temporaire, les
  caches de l'application installée ne sont pas touchés).
- **Calendrier des sorties** (page Wishlist, bouton « Calendrier des sorties », choix retenu dans
  `prefs.wishlistCalendrier`) : une frise, les jeux rangés par `lib/calendrier.ts` (pur, testé par
  `npm test`). Les dates viennent de Steam (`GetItems`, `include_release`) à l'ouverture seulement,
  par tranches de 100 appids (`vitrine::sorties_par_tranches` / `wishlist_sorties`, `/v1/releases`
  sur le web : 414 à 300) ; ITAD n'est jamais sollicité. 🔑 La précision de l'éditeur est gardée :
  un trimestre ou une année ont leur colonne après les mois qu'ils couvrent, « Prochainement » la
  sienne, et un jeu sans appid Steam va dans « Date inconnue » (pas « à venir »). Les jeux sortis
  depuis plus d'un an sont groupés par année ; seules les colonnes qui ont des jeux existent.
- **Game Pass** (et autres abonnements) : un bandeau vert « Game Pass » en haut des jaquettes
  (`BandeauAbonnement.vue`, posé dans `.cover` / `.visuel` de toutes les cartes de la Boutique, de
  la Wishlist et du calendrier ; les pastilles du haut descendent par `translate`, `style.css`) et un
  encart dans la fiche (`EncartAbonnements.vue` : le Game Pass d'abord, la date où il en sort, les
  autres abonnements). Source : ITAD `POST games/subs/v1?country=` (200 ids au plus). 🔑 Les cartes ne
  demandent pas jeu par jeu : `useAbonnements` regroupe ce qui s'affiche dans le même instant (60 ms)
  et n'envoie qu'un appel par lot ; un jeu n'est demandé qu'une fois par session, même en cas
  d'échec. Cache : 12 h sur disque par région (`metadata/abonnements.rs`, `itad_subs_cache_v1_*.json`),
  6 h au proxy (seul POST qu'il garde, clé = empreinte du pays et du corps) et au Worker (`/v1/subs`).
- **Formules du Game Pass** (fiche seulement) : l'encart liste les formules qui comprennent le jeu
  (Essential, Premium, Ultimate, PC Game Pass). ITAD ne les donne pas : elles viennent de Microsoft,
  par deux adresses non documentées, celles de la page catalogue de xbox.com. Les listes de produits
  par formule viennent de `catalog.gamepass.com/sigls/v2` (identifiants dans `xgpcatPopulate-2025.js`,
  objet `guidAmpt`). Les produits du jeu viennent de la recherche du Microsoft Store
  (`displaycatalog…/productFamilies/autosuggest`, environ 1 Ko). On garde les produits dont le titre
  réduit (`titre_normalise` : sans édition, plateforme ni marque déposée) égale celui du jeu. La
  version console et la version PC, deux produits, se rejoignent ; Hades et Hades II restent
  distincts. 🔑 Demandées seulement quand ITAD a déjà dit le jeu dans le Game Pass, une fois par
  session. Introuvable ou panne : l'encart garde « Inclus dans le Game Pass », sans formule (la
  recherche du Store ne rend pas toujours le jeu, ex. Batman: Arkham Knight). Même calcul en Rust
  (`metadata/gamepass.rs`, appel direct sans proxy, cache 24 h `gamepass_cache_v2_*.json`) et dans
  le Worker (`store/src/gamepass.js`, `/v1/gamepass?titre=`, listes 24 h) : les cas de test de la
  réduction des titres sont communs aux deux.
- **« Installer avec le Game Pass »** (encart, application seulement) : la même recherche rend aussi le produit de
  la liste PC (`JeuGamePass::produit_pc`), dont la page s'ouvre dans l'appli Xbox (`install_game`, plateforme
  `xbox`). 🔑 Le bouton est montré à tous, l'abonnement n'étant jamais lu. Il devient « Jouer » si la
  bibliothèque a ce titre installé par Xbox. Produit introuvable : pas de bouton.
- **Page « Game Pass »** (`GamePassView.vue`, section `gamePass`, bouton dans l'en-tête de la Boutique ; application
  seulement) : ajouts récents, bientôt retirés, plus populaires, puis tout le catalogue du PC Game Pass, avec
  recherche, tri et « Masquer mes jeux ». `metadata/gamepass_catalogue.rs` lit les listes de Microsoft, qui ne sont
  que des identifiants, puis titres et jaquettes au Store (gabarit `StoreSDK`). 🔑 Plus de 600 fiches : le front
  (`useCatalogueGamePass`) les demande par paquets de 60, les sélections d'abord, et affiche ce qui arrive. Ensuite
  tout sort de `gamepass_catalogue_cache_v1_<région>_<langue>.json` (listes 24 h, fiches 30 jours).
  - Installé ? Reconnu par le paquet (`xbox:<PackageFamilyName>`), sinon par le titre (`useInstallationXbox`, partagé
    avec l'encart).
  - La jaquette ouvre la fiche de la Boutique par titre exact, en anglais, seule langue du comparateur
    (`openForTitles`). Sans fiche de prix (League of Legends), un message le dit et la page reste.

## Boutique — fiche produit étoffée (`metadata/fiche.rs`)

La fiche d'un jeu de la Boutique montre, en plus du comparatif : notes Steam, Metacritic
et OpenCritic, classification d'âge, badge « Dans ta bibliothèque » (et bouton vers la
carte du jeu), aperçu vidéo et toutes les captures Steam, description complète, « En
bref » (modes, manette, ta langue, joueurs, accessibilité, nombre de personnes qui le
suivent), contenus additionnels, configuration requise, jeux similaires, et dans la
colonne des prix un encadré « Bon moment pour acheter ? » (plus bas 3 mois / 1 an /
record), l'activation de chaque offre (« Sans DRM », « Activation : GOG »), sa date de
fin et son code promo.

- **Déjà reçu, rien de plus à demander** : `games/info/v2` donnait déjà notes, joueurs,
  sortie, studios, nombre de suiveurs ; `games/prices/v3` donne `historyLow.{all,y1,m3}`
  et, par offre, `drm`, `expiry`, `voucher`. La fiche ne les affichait pas.
- **+ 2 appels Steam sans clé**, en parallèle (`fiche::fiche`) : `GetItems` (captures,
  bandes-annonces, langues avec voix/sous-titres, tags, avis) et `appdetails` (configuration,
  catégories traduites par Steam, succès, classification, DLC, site, description).
- `store::game` lance tout **en parallèle** une fois `games/info/v2` reçu (prix, Instant
  Gaming, description traduite, fiche Steam) et attend le plus lent.
- 🔑 **LA FICHE N'ATTEND PAS IGDB** pour un jeu vendu sur Steam. Mesuré le 20/12/2026 sur huit
  jeux jamais ouverts : IGDB répondait en 1,1 à 1,8 s, tout le reste en 0,3 à 0,4 s. Elle part
  donc avec `aCompleter`, et `useStore.completerFiche` demande la suite
  (`store_game_complement`) : 0,4 à 0,5 s au lieu de 1,25 à 1,9 s, 1 s quand Instant Gaming
  nomme le jeu autrement.
  - IGDB **comble, il ne remplace pas** (`lib/complement.ts`). Seule la bannière l'attend :
    montrer celle de Steam d'abord la ferait changer sous les yeux.
  - Déjà connu d'IGDB (`igdb::deja_su`) : tout part ensemble. Absent de Steam : la fiche attend
    IGDB, sa seule source de texte et de captures.
  - Les 300 ms entre deux appels à IGDB ne valent que pour une passe de plusieurs jeux
    (`igdb::espacer`).
  - Le Worker `store/` attend toujours IGDB : il n'a pas ces pauses.
- 🔑 **AUCUN HTML NE PASSE À L'INTERFACE.** La description et la configuration de Steam
  sont du HTML : `fiche::blocs` et `fiche::configuration` les convertissent en blocs
  typés (paragraphe, intertitre, puce, image, vidéo) et en lignes « libellé : valeur ».
  Seules les images et vidéos des hôtes `*.steamstatic.com` sont gardées. Jamais de
  `v-html` sur du contenu tiers : la WebView a accès aux commandes Tauri.
- ⚠️ **Beaucoup de descriptions ne contiennent que des images et des vidéos en boucle**
  (celle de Cyberpunk 2077 n'a pas un mot de texte) : sans le bloc `video`, il n'en
  restait qu'une image.
- 🔑 **Bandes-annonces avec le son : le HLS, lu NATIVEMENT par le WebView2.** Steam ne sert
  plus de mp4 pour ses bandes-annonces, seulement des flux adaptatifs (`adaptive_trailers` :
  DASH AV1/H.264, HLS H.264) avec une piste son séparée. J'avais d'abord cru qu'il fallait
  une bibliothèque de lecture (hls.js) : FAUX. Mesuré le 23/10/2026 sur Edge 155 (même
  version que le WebView2) piloté par le protocole de débogage : `canPlayType` HLS =
  « maybe », et 11 s de lecture décodent image ET son de la bande-annonce de Cyberpunk
  2077. Le DASH, lui, n'est pas lu (`canPlayType` vide).
  - Au repos : l'aperçu muet (« microtrailer », mp4/webm) tourne en boucle sous un bouton
    de lecture (affiche fixe si « réduire les animations »).
  - Au clic : le flux HLS avec le son, dans `StoreTrailerPlayer.vue` — des commandes aux
    couleurs de Torii plutôt que celles, grises, de Windows : lecture, progression (avec ce
    qui est déjà chargé), temps, volume retenu pour la session, plein écran ; au clavier
    Espace/K, ← →, ↑ ↓, M, F. Les curseurs sont de vrais `<input type="range">` (clavier
    et lecteurs d'écran sans rien réécrire). Jamais de son sans geste de l'utilisateur.
  - Repli (`lib/boutique.ts::hlsLisible` faux, ou erreur du flux) : l'aperçu muet est joué,
    avec un mot d'explication et le lien vers Steam.
  - Certains noms de bandes-annonces sont des noms de fichiers de montage
    (« 032_2_1_UpdateTrailer_FR_PEGI 18_16x9_1080… ») : affichés « Bande-annonce 4 ».
- **CSP** : `media-src 'self' https://video.akamai.steamstatic.com
  https://shared.akamai.steamstatic.com`, dans `csp` ET `devCsp` (sans elle, `default-src
  'self'` bloque toute vidéo). Rappel : seul `npm run tauri build` exerce la CSP de
  production (voir plus haut).
- **Langues** : `GetItems` renvoie l'énumération `ELanguage` de Steam (0 anglais, 1
  allemand, 2 français…), convertie en BCP 47 (`code_langue`, ordre vérifié contre la
  liste lisible d'`appdetails`) ; l'interface en tire le nom avec `Intl.DisplayNames`.
- **Captures** : Steam sert chaque capture en `.600x338.jpg` et `.1920x1080.jpg` en
  suffixant le nom de fichier ; l'original pèse 1 à 2 Mo.
- **Taille des médias** (`StoreSheetMedia`, commun aux deux fiches) : la grande vue est
  bornée (860 px de large, la moitié de la hauteur de fenêtre environ) et les miniatures
  remplissent la place libre à sa droite, en galerie ; sous 720 px de large, elles
  repassent en bande dessous. ⚠️ Pas d'`overflow: hidden` sur une miniature de la galerie :
  dans une grille, un élément qui rogne son contenu perd la hauteur minimale de son
  `aspect-ratio`, et les rangées s'écrasent (miniatures superposées).
- **Classification** : celle de la région (PEGI en Europe, USK en Allemagne, ESRB en
  Amérique du Nord…), avec repli sur PEGI puis ESRB. Descripteurs PEGI traduits côté
  interface (`lib/boutique.ts::descripteur`), les autres affichés tels quels.
- **Bas de fiche** : commande `store_game_extras`, demandée quand la fiche défile
  jusque-là. Similaires = `Query` sur les deux tags principaux (tags génériques écartés :
  solo, multijoueur, bande-son…), complétés par la paire suivante s'ils sont moins de 6.
  **Contenus additionnels : TOUS** (`FicheSteam.dlc`, plus coupé à 12 : 82 pour Hunt),
  par pages de 5 en onglets, prix demandés page par page (`useContenusAdditionnels`,
  commun avec la fiche d'un jeu possédé — voir plus bas).
- **Mémoire** : fiches gardées 15 min (`useStore.fichesVues`), bas de fiche pour la
  session (`useFicheExtras`), indexés par région + langue.
- **Verdict** (`lib/boutique.ts::verdict`) : au plus bas (au centime près), à 10 % du
  record, au plus bas des 3 mois, à 10 % du plus bas de l'année, sinon « déjà vu moins
  cher ». Les plus bas du comparateur incluent les revendeurs, même masqués.
- **Pas encore** (demande de déployer le proxy) : historique des prix sur 12 mois
  (`games/history/v2`) et « Inclus dans un abonnement » (`games/subs/v1`).
- Exemple : `cargo run --example fiche [id ITAD] [région] [langue]`.
- 🔑 **« Voir dans la boutique » (fiche d'un jeu, bibliothèque d'un ami) : JAMAIS le premier
  résultat d'une recherche.** `useStore.openForTitle` ouvrait la première suggestion du
  comparateur : « Icarus » donnait « Guns of Icarus Online » (le bon jeu arrive 3ᵉ).
  Désormais : appid Steam connu (jeu Steam ou relié avec certitude) → identifiant exact
  par `store_id_for_steam` (`vitrine::id_itad`, le même cache que les rayons) ; sinon,
  titre identique après `normaliserTitre` (un titre qui se réduit à rien, japonais par
  exemple, ne correspond à rien) ; sinon, la grille de résultats, pour choisir soi-même.

### Démos (fait)

- 🔑 **Aucun appel de plus.** Steam donne les démos d'office dans `related_items.demo_appid`
  de chaque item de `GetItems` et de `Query` (pas besoin d'un `data_request`) : la fiche
  (`FicheSteam::demos`, repli sur `demos` d'`appdetails`) et les rayons
  (`ShelfItem::has_demo`) les ont donc gratuitement. Une démo, elle, porte son jeu complet
  dans `appdetails.fullgame` (appid **en texte**) → `FicheSteam::jeu_complet`.
- **Fiche Boutique** : encadré « Démo gratuite » en tête de la colonne d'achat, **même sans
  offre** (jeu « Prochainement », cas fréquent des démos), bouton secondaire — acheter reste
  l'action principale. Le bouton suit la bibliothèque : « Télécharger la démo »
  (`steam://install/<appid>`, Steam ajoute la démo gratuite et l'installe), « Installer »
  si elle y est sans être installée, « Jouer » sinon. Après un téléchargement, la veille
  de la bibliothèque fait passer le bouton à « Jouer » toute seule.
- **Mention « ▶ Démo gratuite »** (`.demo-dispo`, dans `style.css` car partagée) : cartes
  des rayons Steam, classements, vedette. Masquée pour un jeu déjà possédé. Absente des
  rayons du comparateur (promos, jeux offerts), qui n'ont pas l'info.
- **Bibliothèque** : la fiche d'une démo affiche « Démo de X · Voir le jeu complet → »
  sous le titre : la carte du jeu complet s'il est possédé (`idBibliotheque`), sinon sa
  fiche Boutique par-dessus (`openForTitle` avec l'appid, comme « Voir dans la boutique »).
- Démos **Steam seulement** : GOG, Epic et le comparateur n'en exposent pas de façon fiable.

### Note Steam sur les jaquettes (fait)

- Pastille « 👍 87 % » en haut à **gauche** des jaquettes des rayons Steam (`StoreShelfCard`,
  format portrait : genres, catégories, jeux similaires), appréciation et nombre
  d'évaluations au survol. Déjà dans `ShelfItem` (`review_score`, `review_percent`) : zéro
  appel. Rien tant que Steam ne note pas le jeu (`review_score` à 0, trop peu d'avis).
- 🔑 **Pas de note sur un jeu possédé ou prêté par la famille** : elle n'aide plus à choisir,
  et le coin gauche est à « Dans ta bibliothèque ». La place est comptée sur une jaquette
  de 172 px : un coin, une information.
- `.haut-gauche` = note puis cœur de la wishlist (visible au survol ou une fois coché) en
  ligne ; la remise garde le coin droit seule, avec son placement de `style.css`. Fond
  sombre et teintes claires codées en dur : la pastille est sur l'image dans les deux
  thèmes, et les teintes `--manual`/`--riot` du thème clair y seraient illisibles.
- Les cartes paysage, les classements et la vedette affichaient déjà la note en texte.
- ⚠️ Les jaquettes du **comparateur** (recherche, « Toutes les offres », promos) n'ont pas la
  note : ITAD ne donne pas d'appid dans ses listes. Il faudrait `lookup/shop/61/id/v1`
  (absent de la liste blanche du proxy, donc un déploiement) + `GetItems` : écarté pour
  l'instant (31/10/2026), à reproposer seulement si on le demande.

## Fiche d'un jeu de la bibliothèque (`metadata/possede.rs`, `GameDetail.vue`)

Sous le titre, un **bandeau** (temps de jeu et sa source, dernière session, taille,
succès avec barre) puis les **notes** (Steam, Metacritic, classification). Dessous : médias
(le même lecteur que la Boutique), **actualités** de l'éditeur, **succès** (les plus rares
qu'on a, les prochains à viser, la liste triée par rareté), **contenus additionnels**
possédés ou non (avec leur meilleur prix), À propos + description complète + « En bref »,
configuration requise si le jeu n'est pas installé, amis qui l'ont. À droite : la carte de
stats et les liens (page Steam, site officiel, communauté).

- 🔑 **UNE SEULE FICHE, QUI RACCOURCIT.** Les launchers ne donnent pas tous autant que
  Steam : chaque bloc n'apparaît que si sa donnée existe, sans case vide ni « — ». Trois cas
  validés en maquette : Hunt: Showdown (Steam, tout), Control (Epic, données publiques de
  Steam par un lien sûr, sans succès ni contenus possédés), League of Legends (Riot, IGDB
  seul : captures, description anglaise étiquetée « en anglais · IGDB »).
- **Commande `owned_game_sheet`** : la fiche Steam (`fiche::fiche`, la même que la
  Boutique) et les annonces (`ISteamNews/GetNewsForApp`, filtre `feeds=
  steam_community_announcements` : sans lui, le fil mêle les articles de presse de
  PCGamesN & co). Sans clé, hors du quota du comparateur. Gardée pour la session
  (`useFichePossede`, par région + langue) ; une réponse vide n'est pas retenue.
- 🔑 **LE LIEN AVEC STEAM N'EST JAMAIS DEVINÉ PAR LE TITRE.** Chercher « Control » sur
  Steam ramène CONTROL Resonant ; « League of Legends » ramène CONVERGENCE: A League of
  Legends Story (relevé dans `metadata_cache_v5.json`). Liens admis : jeu aussi possédé
  sur Steam (l'interface passe l'appid de la source Steam), table Battle.net, ou
  `igdb::steam_appid` — nom EXACT (ou alias), DLC et éditions écartés, et un seul appid
  Steam parmi les candidats (IGDB a deux « Hades », un seul sur Steam : lien ; deux jeux
  du même nom sur Steam : aucun lien). Mémorisé dans `igdb_steam_cache_v1.json` (30 j, une
  semaine pour « aucun lien », rien sur une panne ; « Actualiser les infos » l'oublie).
- **Succès et contenus possédés : seulement pour un jeu possédé SUR Steam.** Pour un jeu
  Epic relié à Steam, « En bref » tait aussi « N succès Steam » et « Steam Cloud ».
- **Contenus additionnels** : `appdetails` donne la liste complète (`FicheSteam.dlc`,
  82 pour Hunt), croisée avec les appids possédés et renvoyée en entier, possédés d'abord.
  Les deux fiches (Boutique et jeu possédé) les présentent **par pages de 5, en onglets**
  (`StorePages.vue` : ‹ 1 2 3 … 16 ›). Prix via `store_game_extras` (tags vides → pas de
  jeux similaires), **page par page** : la première quand la section arrive à l'écran, les
  autres quand on les ouvre. `useContenusAdditionnels` ne redemande jamais un appid, et
  son cache est commun aux deux fiches. Seul appel de la fiche au comparateur. Un contenu
  que Steam ne décrit plus (retiré de la vente) est sauté.
- ⚠️ **Possessions = `dynamicstore/userdata` avec un cookie du MAGASIN.** Le cookie de la
  communauté (que `refresh_community_cookie` range aussi dans `steam_login_secure`) y est
  traité en visiteur anonyme : `rgOwnedApps` vide (vérifié le 23/10/2026). On régénère donc
  un cookie pour `store.steampowered.com` (`steam::refresh_store_cookie`, non enregistré),
  et la liste est gardée 10 min en mémoire (`accounts::steam_owned_appids`).
- ⚠️ **Page des succès refaite par Steam (octobre 2026)** : application React rendue côté
  serveur, plus de `achieveRow` — l'ancien lecteur ne trouvait plus rien et la fiche
  n'affichait plus aucun succès. `<script id="valve-ssr-data">` contient un JSON dont
  `renderContext.queryData` est une **chaîne** JSON de requêtes : `["achievements", appid,
  "schema"]` (noms, descriptions, icônes, `hidden`, `archived`, `max_progress`),
  `[…, "user_achievements", steamid]` (`unlocked`, `unlock_time`, `progress`) et
  `[…, "globalpercentages"]` (rareté), toutes indexées par `internal_key`. Un seul appel,
  rareté comprise. La langue suit le cookie `Steam_Language` (le paramètre `?l=` est
  ignoré). `UserConfig.logged_in` faux = session expirée → l'appelant régénère le cookie.
  Un succès caché encore verrouillé n'est ni nommé ni décrit, comme sur Steam.
- **Description** : `Game.descriptionSource` dit d'où vient le texte gardé (`locale` : Steam,
  GOG ou Epic dans la langue de l'interface ; `igdb`). Ordre : source sûre traduite → résumé
  Steam d'un jeu relié → IGDB, étiquetée quand elle reste en anglais.
- **Démo web** : pas de fiche Steam (la commande n'existe pas hors Tauri) ; succès fictifs
  avec rareté. `StoreSheetBlocs` et `StoreSheetConfig` sont partagés avec la Boutique.

## Navigation — historique et raccourcis clavier (`useNavigation.ts`, `useRaccourcis.ts`)

- **Un historique à deux piles**, comme un navigateur : précédent (bouton retour de la
  souris, Alt+←, bouton retour des fiches) et suivant (bouton avant, Alt+→). Pas de flèches
  dans la barre du haut depuis la 0.29. Une nouvelle navigation vide la pile « suivant ».
- 🔑 **Une étape = tout ce qui se voit** : section (+ ami consulté), filtre, fiche d'un jeu,
  **fiche Boutique**, pop-in Paramètres. La fiche Boutique vit dans `useStore` et manquait à
  l'ancien historique (`navStack` de `useUi`, supprimé) : un jeu similaire remplaçait la
  fiche sans rien retenir, et le retour renvoyait sur la vitrine au lieu du premier jeu.
- Les étapes s'enregistrent **seules** (un `watch` sur ces états) : aucun bouton n'a à
  appeler l'historique. Exceptions voulues :
  - la fiche `__loading__` de « Voir dans la boutique » n'est pas une étape ;
  - changer d'onglet dans les Paramètres **remplace** l'étape (le retour ferme la pop-in) ;
  - **fermer** (Échap, croix, clic à côté) revient à l'étape d'avant l'ouverture au lieu
    d'en ajouter une — sinon le retour suivant rouvrait la fiche.
- **Bouton retour d'une fiche = une étape** (fiche B → fiche A), et son libellé nomme la
  destination ; **Échap = sortir de la fiche** (B → vitrine). Échap ne ferme que la
  surcouche du dessus : Paramètres > fiche Boutique > fiche d'un jeu.
- **Les fiches (jeu, Boutique) couvrent toute la fenêtre, la barre du haut restant
  par-dessus** (voir « Barre du haut et fenêtre ») : ce sont des écrans, pas des fenêtres
  posées sur tout. Conséquences : un onglet de la barre referme d'abord les fiches
  (`quitterLesSurcouches`, une seule étape), entrer dans la recherche aussi ; elles ne sont
  pas modales — `<main>` passe `inert` derrière elles et `useFocusTrap(…, { boucle: false })`
  y fait entrer le focus sans l'y enfermer, pour que la barre, hors de `<main>`, reste
  joignable au clavier. Les vraies modales (Paramètres, ajout d'un jeu ou d'un ami,
  visionneuse) couvrent toujours toute la fenêtre.
- **Défilement retenu par étape** (page + chacune des deux fiches, repérées par
  `data-defilement`), relevé en continu et restauré au retour, avec quelques images de
  rattrapage le temps que le contenu arrive.
- **Modales hors historique** (`useModaleDeNavigation`) : ajout d'un jeu, connexion Torii,
  menu contextuel, visionneuses de captures. Le retour les ferme d'abord ; suivant et les
  raccourcis de navigation attendent qu'elles le soient.
- ⚠️ **Échap : `preventDefault` = « déjà servi ».** Les raccourcis écoutent `window`, les
  composants `document` : à la remontée, `document` passe avant, quel que soit l'ordre de
  montage. Un composant qui consomme Échap (modale, menu, visionneuse) DOIT appeler
  `preventDefault()`, sinon la fiche du dessous se ferme avec lui.
- **Raccourcis** : Ctrl+F (recherche de l'écran, sinon celle de la bibliothèque — champs
  marqués `data-recherche`), Ctrl+1…3 (Bibliothèque, Boutique, Contacts), Ctrl+N,
  Ctrl+, , F5/Ctrl+R (resynchroniser — **dans l'application seulement**, la démo web garde
  le rechargement), F1 ou ? (Paramètres > Raccourcis clavier, alimenté par
  `listeRaccourcis()`). Les chiffres se lisent par `e.code` (AZERTY : Ctrl+1 = « & ») et
  Ctrl+Alt est écarté (AltGr).

## Barre du haut et fenêtre (0.29 — `TopBar.vue`, `ControlesFenetre.vue`, `EtatJoueur.vue`)

- **Plus de barre latérale.** Les sections sont des onglets dans la barre du haut :
  Bibliothèque, Boutique, Contacts (icônes seules sous 1180 px, nom en infobulle).
  La Wishlist n'a pas d'onglet : un bouton de l'en-tête de la Boutique (`StoreView`) l'ouvre,
  l'onglet Boutique reste allumé sur elle, et sa page a un bouton de retour à la Boutique.
  Contacts réunit amis et jeux en commun sur une page (`FriendsView`, avec `CommonView` en
  slot) ; la section `common` y mène et descend jusqu'aux jeux en commun. Le bouton Amis de la
  barre a disparu : la pastille des amis en ligne est sur l'onglet.
- **Filtres de la bibliothèque sur une ligne** (`FiltresBibliotheque.vue`) : vues en commande
  segmentée (Tous, Mes jeux, Famille, Favoris), plateforme et tri en menus déroulants
  (`MenuChoix.vue`), Catégories, et « Installés uniquement », qui vaut pour **toutes** les vues
  (il n'y a plus de vue « Installés » ; la préférence de démarrage qui la choisissait ouvre
  « Tous », bascule allumée). Toujours **un seul filtre** à la fois (`useUi().filter`).
- **Barre de titre dessinée par Torii** : `decorations: false` (`tauri.conf.json`) et les
  permissions `core:window:*` correspondantes (`capabilities/default.json`).
  `ControlesFenetre` pose réduire / agrandir / fermer au coin haut droit, à la place exacte de
  Windows (46 × 32 px, glyphes Segoe Fluent Icons), au-dessus de tout (z 450). « Fermer »
  déclenche `CloseRequested` comme la croix de Windows : la règle « fermer = réduire dans la
  zone de notification » s'applique telle quelle. La barre est la poignée de la fenêtre
  (`data-tauri-drag-region` sur son fond, son espace vide et le logo ; seule la cible directe
  compte). ⚠️ Les règles qui dépendent de ces commandes vivent dans `style.css`
  (`html.fenetre-perso`, `--hauteur-titre`) : dans un `<style scoped>`, `:global(html.x) .y`
  est réduit par Vue à `html.x`, et la règle s'appliquait à toute la page.
- **Bande du haut** (32 px) : à gauche l'état du joueur (`EtatJoueur`), à droite les commandes
  de la fenêtre ; le contenu de la barre passe dessous. Une seule ligne pour tout s'est révélée
  trop serrée. `EtatJoueur` dit « En jeu · titre · durée » (un clic ouvre la fiche), sinon la
  présence Torii (un clic ouvre un petit menu des trois modes), et « Synchronisation… ».
- 🔑 **Une seule règle pour la partie à montrer**, à soi comme aux amis :
  `procwatch::partie_a_montrer` (commande `jeu_en_cours` pour la bande, battement de cœur de la
  présence). Elle écarte les jeux réduits au silence et les **logiciels rangés parmi les jeux
  Steam** (`categories::est_logiciel` : tag Utilitaires 87 ou Logiciel 8013 parmi les cinq plus
  votés — Steam renvoie `type: "game"` pour Wallpaper Engine). Un jeu écarté laisse la place au
  suivant. Mesuré sur 911 jeux : seul Wallpaper Engine est concerné.
- **Barre en verre** : transparente au repos, verre dépoli (teinte et liseré du bouton retour
  des fiches) dès que la page ou la fiche défile dessous. Tout en haut d'une fiche, seuls ses
  boutons sont en verre, sur la bannière. Les fiches posent leur bouton retour et leur colonne
  de droite sous la barre (`--hauteur-barre-fiche`, mesurée par `TopBar`).
- **Onglets gardés en mémoire** (`<KeepAlive>` dans `AppShell` ; hors cache : la page web et
  les pages d'un ami). Revenir à la Bibliothèque ne reconstruit plus la grille (mesuré sur 364
  jeux : ~200 ms → ~6 ms avec `content-visibility: auto` sur les cartes). Ce qui tourne en
  fond s'arrête quand l'onglet est caché (`onActivated` / `onDeactivated` : sondage Steam des
  amis, carrousel de la Boutique).
- `html { scrollbar-gutter: stable }` : une vue trop courte pour défiler ne gagne plus les
  10 px de la barre de défilement, qui faisaient passer la grille à une colonne de plus (toutes
  les jaquettes rétrécissaient).

## Page web intégrée (`page_web.rs`, `PageWeb.vue`, `usePageWeb.ts`)

- Les pages des launchers (boutique et communauté Steam, actualités, profils Steam des
  amis) **et les pages d'achat des revendeurs** s'ouvrent DANS la fenêtre, section `web`,
  sous une barre Torii : ← → ⟳, domaine + cadenas, « Ouvrir dans le navigateur », ✕.
  Depuis le 24/10/2026, aussi les notes Metacritic/OpenCritic et le site
  officiel d'un jeu. Restent dans le navigateur : « Signaler un problème » (GitHub), le
  bouton « Ouvrir dans le navigateur », un profil d'ami hors `steamcommunity.com`, et
  toute adresse sans HTTPS.
- **WebView enfant native** (`Window::add_child`, feature Tauri **`unstable`**), posée sur
  la place que mesure `PageWeb.vue` (`getBoundingClientRect` → `page_bornes`, recalée par
  `ResizeObserver`). Pas d'`iframe` : Steam et la plupart des boutiques l'interdisent
  (`X-Frame-Options`). Remplace l'ancienne `open_web_window` (fenêtre à part, réservée au
  profil Steam d'un ami), supprimée.
- ⚠️ **Elle passe au-dessus de toute l'interface.** Cachée dès qu'une surcouche s'ouvre
  (fiche, Paramètres, modale) ; les notifications montent en haut pendant qu'elle est
  affichée ; le bandeau de mise à jour lui rogne le bas. Toute nouvelle surcouche Torii
  doit entrer dans `recouverte` (`PageWeb.vue`), sinon elle s'ouvrira SOUS la page.
- 🔑 **Sessions : seul Steam en a une durable.** Même profil WebView2 que les fenêtres de
  connexion, mais relevé le 24/10/2026 : Steam garde `steamLoginSecure` + `steamRefresh_steam`
  (des mois) ; Epic n'avait plus que des cookies techniques (sa session web, `EPIC_SSO`, dure
  quelques HEURES) ; rien pour EA, GOG ni Battle.net (la connexion Steam « fraîche » fait
  `clear_all_browsing_data`, qui efface tout le profil).
- 🔑 **Epic est connecté à la demande** (`session_epic`) : à la première arrivée sur
  `*.epicgames.com` (lien direct ou redirection d'un lien d'achat `itad.link`), la
  navigation est suspendue, un **code d'échange** est tiré du jeton Epic de Torii
  (`accounts::epic::url_connectee`, comme le launcher Epic pour ses pages web) et la page
  repart par `www.epicgames.com/id/exchange?exchangeCode=…&redirectUrl=<cible>`. Une fois
  par page. ⚠️ Si rien n'est encore affiché, on fait `location.replace` et pas `navigate` :
  sinon la page blanche de départ restait dans l'historique et « précédent » y menait.
- 🔑 **Chaque page a son propre nom** (`torii-page-N`), oublié dès la fermeture. Un nom
  fixe faisait retomber une réouverture sur la page détruite (place vide, aucune erreur).
- 🔑 **Aucun accès aux commandes** : la capability `default` n'a pas de `remote`, Tauri
  refuse l'IPC à l'origine distante (vérifié depuis la page : « not allowed »). Ne JAMAIS
  ajouter de `remote` à une capability sans y repenser.
- **Ce qu'on y ouvre** : seulement des adresses que Torii fournit (`ouvrirPage`), jamais
  une adresse venue d'un ami (le profil Steam d'un ami n'y passe que s'il est sur
  `steamcommunity.com`). **Dans** la page, navigation libre en HTTPS — un paiement passe
  par PayPal, Stripe, la banque ; c'est le domaine affiché par la barre Torii qui dit où
  l'on est. http et protocoles des launchers → Windows ; le reste est refusé. Fenêtre
  surgissante avec taille (PayPal, 3-D Secure) → vraie fenêtre ; lien « nouvel onglet » →
  suivi dans la page.
- **Un seul historique** : précédent/suivant reculent d'abord DANS la page (historique
  WebView2 lu par `HistoryChanged`/`SourceChanged`, via `webview2-com`), puis dans Torii.
  Les liens suivis dans la page mettent à jour l'étape sans en créer ; ✕ et Échap
  (`fermer("page")`) reviennent à l'écran d'avant la page.
- Vérifier en vrai avec le port de débogage :
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333 npm run tauri dev`,
  puis `http://127.0.0.1:9333/json/list` (une cible par WebView). ⚠️ Ce port donne la main
  sur les sessions connectées à tout programme du PC : ne jamais le laisser ouvert.

## Tuto du premier lancement (`useTuto.ts`, `TutoAssistant.vue`, `TutoVisite.vue`)

Un assistant où l'on règle vraiment les choses (langue et région, launchers, compte Torii), puis une
visite en bulles sur la vraie interface. Application seulement, et tout se passe d'un clic.

- 🔑 **Seulement à une installation neuve.** `locale::installation_neuve` regarde le dossier en tout
  début de `setup` : ni `locale.json` (version récente), ni les traces d'une plus ancienne. Elle crée
  alors `tuto_a_faire`, que `tuto_fait` retire : quelqu'un qui met à jour ne voit rien, et fermer
  Torii en plein tuto le reprendra au lancement suivant.
- ⚠️ **Un fichier, pas une préférence** : après un redémarrage, WebView2 peut relire un `localStorage`
  antérieur (voir « Changer de langue »), et le tuto reviendrait alors qu'il a été fait.
- **La langue d'abord** : une installation neuve démarre en anglais. La changer à cette étape relit
  la bibliothèque, sans le redémarrage que proposent les Paramètres.
- **Les launchers** réutilisent `AccountsSettings`. Son `fermer("parametres")` ne fait rien ici : les
  Paramètres ne sont pas ouverts.
- **La visite montre et n'ouvre rien** : afficher la Boutique pour la présenter coûterait des appels
  au comparateur à chaque nouvel utilisateur. Les cibles portent `data-tuto` ; une cible cachée
  (fenêtre étroite de la démo) est sautée.
- Se revoit depuis Paramètres → Général, y compris dans la démo : c'est là qu'on l'essaie sans
  repartir d'une installation neuve.

## Version web (`npm run dev:web`, `npm run build:web`)

Le même front que l'application, depuis n'importe quel navigateur, avec un compte Torii : la
bibliothèque synchronisée, la wishlist et la Boutique.

- 🔑 **Trois cas, pas deux.** L'application (pont natif), la démo du site (navigateur nu, données
  fictives) et la version web (navigateur nu, vraies données). `MODE_WEB` (`lib/mode.ts`) vient de la
  compilation (`.env.web`) ; `modeDemo()` (`lib/tauri.ts`) remplace `!hasTauriRuntime()` partout où
  l'on retombe sur des données fictives. Une panne n'affiche donc jamais les jeux de la démo.
- 🔑 **`lib/tauri.ts` reste le seul point d'entrée.** `call`, `callOrThrow` et `social` envoient les
  commandes à `lib/web.ts` au lieu de Rust : les composables ne voient pas la différence. Une commande
  absente de `COMMANDES` n'existe pas sur le web : `call` rend sa valeur de repli, les autres lèvent.
- 🔑 **Tout est derrière la connexion, pour l'instant.** Ouvrir les prix à n'importe qui demande l'accord
  d'IsThereAnyDeal. Deux interrupteurs, à basculer ensemble : `VISITEURS_ADMIS` (`lib/mode.ts`) et
  `VISITEURS` (`store/wrangler.toml`). Fermé, `App.vue` ne montre qu'`EcranConnexion.vue`, et la fenêtre
  de connexion ne se referme pas.
- **Visiteurs admis** : un visiteur arrive directement sur la Boutique ; la bibliothèque et la
  wishlist l'invitent à se connecter. Le cœur d'un jeu ouvre la connexion, et le jeu s'ajoute une fois
  connecté (`useToriiWishlist`). ⚠️ `useLibrary` se dit prêt (`booted`) sans rien charger pour un
  visiteur, sinon l'écran de démarrage ne partirait jamais. `lib/web.ts` n'appelle pas la wishlist
  sans session : ce serait un 401.
- 🔑 **Chaque jeu a son adresse** (`lib/adresses.ts`) : `/jeu/<appid Steam>/<titre>`, ou l'id du
  comparateur quand le jeu n'est pas sur Steam. « Partager », sur une fiche Boutique, copie cette
  adresse, sur le web comme dans l'application ; un jeu de la bibliothèque garde sa page de boutique.
  `useNavigation` tient l'adresse du navigateur. Sans compte, le lien passe par la connexion ou la
  création de compte, puis ouvre la fiche. ⚠️ L'adresse reste dans la barre jusque-là : un téléphone
  recharge souvent la page au retour des mails, où l'on est allé chercher son code. La Boutique prend l'étape de
  départ et la fiche la suivante : le retour mène à la Boutique, pas hors de Torii. Un appid inconnu
  devient une recherche sur le titre du lien. Pages rend `index.html` pour ces adresses tant qu'il
  n'y a pas de `404.html` dans `public-web/`.
- **Les robots restent dehors** (`public-web/robots.txt`) : chaque page visitée par un moteur de
  recherche coûterait des appels au comparateur.
- 🔑 **Un compte se crée aussi sur le web**, par le même parcours que l'application (adresse, code,
  pseudo) : rien n'existe côté serveur avant le pseudo. Il s'y supprime aussi. Un contrôle anti-robot
  (Cloudflare Turnstile, `CaptchaTurnstile.vue`) précède l'envoi du code : c'est le serveur qui l'impose,
  à tout appel portant l'en-tête `Origin` (`server/src/captcha.js`). Ce qui borne les robots est dans
  `server/README.md`, « Ce qui borne l'abus ». Sans PC synchronisé, la bibliothèque reste vide et le dit.
- **La session est dans le `localStorage`** : pas de cookie, l'API et la page n'étant pas sur le même
  site. Un 401 efface le jeton et recharge la page : rien du compte précédent ne reste en
  mémoire.
- **La bibliothèque** est l'union des appareils du compte (`scan_library` → `lib/libraries.ts`),
  convertie en `GameDto` pour passer par `mergeDuplicates` comme un scan. ⚠️ Le serveur ne sait pas ce
  qui est installé (la liste est lisible par les amis) : ni catégories ni vedette. Le menu Trier
  (Récemment joué, A → Z, Temps de jeu) y est, sur le temps de jeu du compte ; à égalité, et donc
  sans temps de jeu partagé, l'ordre alphabétique.
- **Un jeu s'ouvre sur sa fiche** (`GameDetail.vue`, la même que sur PC), sans jouer, installer ni
  options, et « Voir les prix » mène à la Boutique. Le temps de jeu vient de `GET /v1/library-stats`
  s'il a été autorisé. Le reste passe par le Worker : `owned_game_sheet` (Steam et annonces, par
  l'appid que le PC envoie, sinon par un nom exact sur IGDB), `enrich_game` (IGDB, pour un jeu que
  Steam ne connaît pas). **Pas de succès ni de contenus possédés** : ils supposent le cookie Steam,
  qui reste sur le PC.
- **Les revendeurs masqués suivent le compte** (`accounts.hidden_stores`), sur le PC comme sur le
  web, par un seul module : `useRevendeursCompte`, appuyé sur `lib/revendeurs.ts` (`npm test`).
  L'interface lit et écrit toujours la liste locale, que ce module tient alignée. La première
  rencontre entre un appareil et un compte additionne les deux listes ; ensuite le compte a raison,
  sauf changement local pas encore parti. Sur le web, la liste part au Worker à chaque appel (`exclus`).
- **Pas sur le web, faute de PC** : lancer ou installer un jeu, connecter un launcher, ajouter un jeu.
  **Pas encore** : amis, favoris, jeux masqués.
- **La wishlist suit le compte**, sur le PC comme sur le web (`server/src/wishlist.js`, migration 0007).
  Deux listes : la wishlist **Torii** (table `wishlist`, un jeu par ligne, écrite cœur par cœur en
  `PUT`/`DELETE` : deux appareils ne s'effacent pas l'un l'autre) et une **copie de la wishlist Steam**
  (`wishlist_steam`), que le PC dépose à chaque lecture (`wishlist_all`, notification des promos toutes
  les 6 h) : le web ne peut pas lire Steam, la session Steam ne quitte pas le PC. ⚠️ Seulement si
  Steam a répondu (`steam_wishlist_appids` rend `None` en cas de panne) : une panne ne vide pas la copie.
- 🔑 **Sur le PC, fusion à trois** (`wishlist_compte.rs`) : le fichier local reste ce que lit
  l'interface, et `wishlist_compte.json` retient la liste sur laquelle PC et compte étaient d'accord.
  Comparé à elle, un jeu absent d'un côté y a été retiré, un jeu en plus y a été ajouté ; sans elle
  (premier passage d'un PC sur un compte), les deux listes s'additionnent. Synchro à la connexion et au
  retour sur la fenêtre (une fois par minute au plus, `suivreWishlistDuCompte`), et chaque cœur du PC
  part aussitôt au compte. Hors ligne, la base ne bouge pas : la synchro suivante renvoie le changement.
- 🔑 **Le PC suit** : un jeu ajouté ou retiré sur le web passe, à la synchro, par le même chemin qu'un
  clic sur le PC (`ajouter_ici`, `retirer_ici`) : il est aussi ajouté à la vraie wishlist Steam, ou
  retiré. Sur le web, `wishlist_add` rend donc toujours `false` (pas encore sur Steam). Un retrait
  enlève aussi le jeu de la copie Steam côté serveur, sinon il y resterait jusqu'au passage du PC.
- **Sur le web, le compte est la wishlist** (`lib/web.ts`) : la page se compose de la copie Steam puis
  des jeux Torii qu'elle n'a pas (même jeu ITAD ou même appid), et les prix viennent de `/v1/prices`
  du Worker Boutique, qui reste public et sans état. Un échec d'enregistrement se dit et remet le cœur
  comme avant (`wishlistAdd` rend `null`). Sur écran tactile (`hover: none`), seul un cœur coché reste
  sur les jaquettes : un cœur invisible s'y toucherait par mégarde.
- **Sur téléphone, sous 820 px** : les onglets de la barre du haut cèdent la place à
  `BarreMobile.vue` (Boutique, Bibliothèque, Paramètres) ; les filtres (`FiltresBibliotheque`,
  sur les compteurs de `useFiltresBibliotheque`) passent à la ligne. `--barre-mobile` (`style.css`) vaut sa hauteur, 0 ailleurs : fiches,
  Paramètres, messages et visionneuse s'arrêtent au-dessus. Ce qui dépend d'elle est limité à
  `html.web` ou à la classe `.web` : la démo, sans barre, garde ses boutons. L'application n'est pas
  concernée : sa fenêtre ne descend pas sous 940 px.
- 🔑 **Le retour du téléphone recule dans Torii** (`suivreLeNavigateur`, `useNavigation.ts`). Chaque
  étape pousse une entrée numérotée dans l'historique du navigateur, et le `popstate` rejoue l'écart.
  Les flèches et le bouton des fiches passent par `history.go` : une seule voie, les deux historiques
  ne peuvent pas diverger. Le bouton retour de la souris et Alt+← sont laissés au navigateur. Une
  modale se ferme au retour et l'entrée quittée est reprise. ⚠️ Chromium saute les entrées poussées
  sans geste de l'utilisateur : `element.click()` depuis un script fausse donc un essai du retour.
- **Installable sur l'écran d'accueil** : `public-web/` (manifeste, icônes) remplace `public/` en mode
  web, et `pageInstallable` (`vite.config.ts`) ajoute les balises au HTML. Pas de service worker : tout
  vient du réseau, et une Boutique hors ligne n'aurait aucun prix à montrer.
- **Publier** : `npm run build:web`, puis `wrangler pages deploy dist-web --project-name torii-app
  --branch main`. Sans `--branch main`, wrangler prend la branche git courante et ne fait qu'une
  prévisualisation. Projet Cloudflare Pages `torii-app`, et `app.torii-app.fr` en CNAME chez OVH vers
  `torii-app.pages.dev`. ⚠️ Déclarer le domaine dans Pages AVANT le CNAME, sinon erreur 522. Pages et
  pas Workers : Workers refuse un domaine dont le DNS n'est pas chez Cloudflare. L'adresse
  `torii-app.pages.dev` reste joignable, sans connexion possible : `TURNSTILE_HOSTNAMES` l'exclut.
- **En-têtes** : `public-web/_headers`. ⚠️ Un nouveau service appelé par le front se déclare aussi dans
  `connect-src`, un nouvel hôte de vidéos dans `media-src`. `wrangler pages dev` les applique en local :
  c'est là qu'on les essaie, Vite ne les lit pas.
- Pour essayer sur des services locaux, `.env.web.local` : `VITE_TORII_API`, `VITE_TORII_STORE`,
  `VITE_TURNSTILE_SITE_KEY` (clé d'essai, voir `server/README.md`).

## Boutique pour la version web (`store/`)

Worker `torii-store`, qui rend à un navigateur ce que les commandes `store_*` rendent à
l'interface de l'application : mêmes réponses, mêmes noms de champs. Détail, routes et
protections du quota dans `store/README.md`.

- 🔑 **Le Rust reste la référence** : une règle changée dans `metadata/` se reporte dans `store/src/`.
  Les fonctions portent les mêmes noms de l'un à l'autre, et les tests reprennent les mêmes relevés.
- Ni clé ni compte : ITAD et IGDB passent par `proxy/`, les jetons par `server/`, en service binding.
- ⚠️ **Le quota du comparateur est partagé avec l'application** : une vingtaine d'appels en 4 s le
  saturent pour tout le monde (mesuré le 01/11/2026). D'où le cache partagé par région et langue ici,
  et tout le reste dans le proxy, seul à voir l'ensemble : mémoire commune, pause après un refus,
  plafonds du web, des comptes et des visiteurs. `store/` lui dit pour qui il demande, dans
  `x-torii-part` (un compte, ou `visiteur`).
- **Sans jeton, on est un visiteur** : si `VISITEURS` vaut "1", les routes de la Boutique lui répondent
  (`OUVERTES`). Toutes les autres rendent 401. Un jeton refusé reste un 401, jamais une visite.
- Les réponses de secours du proxy sortent datées (`releve`) comme dans l'application, et ne sont jamais mémorisées.
- Mesuré depuis Cloudflare le 01/11/2026 : Steam et Instant Gaming y répondent comme à un PC.
  L'accueil coûte 6 à 8 ms de calcul et une fiche 4 à 9 ms, pour une lecture simplifiée.

## Prochaines étapes

1. **Comparateur de prix** : wishlist (à capter) × CheapShark / IsThereAnyDeal.
2. Temps de jeu Steam local (`localconfig.vdf`).
3. ~~Peupler les genres plus largement~~ : fait, les catégories sont les tags Steam.

### Diffusion à grande échelle — lots restants

(les quatre lots sont faits ; voir les sections dédiées plus haut)
