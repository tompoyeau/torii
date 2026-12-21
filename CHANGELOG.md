# Changelog

Les notes de chaque version sont extraites automatiquement par la CI (section
`## X.Y.Z` correspondant au tag) et affichées dans la bannière de mise à jour.
Ajoute une section en tête avant de tagger une nouvelle version — **et sa traduction
dans `CHANGELOG.en.md`**, qui alimente la page anglaise des notes de version.

## 0.35.2
- **Le bouton Instant Gaming mène à la fiche du jeu.** Sur une fiche de la Boutique, « Voir sur Instant Gaming » ouvre directement la page du jeu, en version PC, au lieu de la recherche. Si le jeu n'y est pas trouvé, le bouton ouvre la recherche, comme avant.
- **Un bouton qui se voit.** Il était tout en bas de la colonne des prix ; il est maintenant juste sous la comparaison, dans son propre encadré, toujours sans prix.
- **D'où viennent les prix, dès le titre.** La comparaison d'une fiche s'intitule maintenant « Prix comparés grâce à IsThereAnyDeal ».

## 0.35.1
- **Les prix viennent tous d'IsThereAnyDeal.** La Boutique et la wishlist ne comparent plus que les prix fournis par IsThereAnyDeal (Steam, GOG, Epic, Humble, Fanatical et bien d'autres). Les prix d'Instant Gaming n'y figurent plus ; un bouton « Chercher sur Instant Gaming », à part, ouvre leur site sur le jeu, sans prix.
- **Un lien partagé s'ouvre sans compte.** Le lien d'un jeu copié avec « Partager » ouvre maintenant directement sa fiche sur la version web, sans connexion. Le compte reste nécessaire pour la wishlist.
- **La version web filtre les robots.** Avant d'entrer sans compte, une vérification de Cloudflare s'assure que tu n'es pas un robot. La plupart du temps, il n'y a rien à faire.
- **Les contenus additionnels ne tournent plus en boucle.** Quand les DLC d'un jeu ne chargeaient pas, Torii les redemandait sans arrêt. Il s'arrête maintenant, et un bouton « Réessayer » relance la demande.

## 0.35.0
- **Les prix ne tombent presque plus en panne.** Torii demande maintenant les prix de toute ta wishlist en deux fois, au lieu d'une demande par jeu, et ce qu'un joueur vient de consulter sert aussi aux autres. Le message « Le comparateur de prix ne répond pas » devrait devenir rare.
- **Les derniers prix connus plutôt qu'une page vide.** Si le comparateur ne répond quand même pas, la Boutique et la wishlist affichent les derniers prix relevés, avec leur heure, et se mettent à jour toutes seules dès qu'il revient. Aucune alerte de promo ne part sur un de ces prix.
- **Les fiches de la Boutique s'ouvrent plus vite** : deux à quatre fois plus vite pour un jeu que tu n'avais jamais ouvert.
- **Partager un jeu de la Boutique.** Le bouton « Partager » d'une fiche de la Boutique copie maintenant un lien vers ce jeu sur la version web de Torii, avec ses prix comparés. Ton ami se connecte ou crée son compte gratuit, et la fiche s'ouvre.
- **D'où viennent les prix.** La Boutique et la wishlist citent IsThereAnyDeal, le service qui les compare.

## 0.34.0
- **La page « Game Pass » de la Boutique.** Un bouton « Game Pass », à côté de la wishlist, ouvre tout le catalogue du PC Game Pass : les ajouts récents, les jeux bientôt retirés, les plus populaires, puis la liste complète. Tu peux y chercher un jeu ou un studio, la trier de A à Z ou par ajouts récents, et masquer les jeux que tu as déjà. Un clic sur une jaquette ouvre la fiche du jeu et ses prix.
- **Installer avec le Game Pass.** Sur cette page comme sur la fiche d'un jeu de la Boutique, un bouton ouvre le jeu dans l'appli Xbox, d'où tu l'installes. S'il est déjà installé par l'appli Xbox, le bouton devient « Jouer ». Torii ne sait pas si tu es abonné : sans abonnement, le jeu reste payant.
- **Les formules du Game Pass trouvées plus souvent.** Les éditions spéciales (« Skyrim Special Edition », « New Vegas Ultimate Edition »…) sont maintenant reconnues comme le même jeu.

## 0.33.1
- **Des jeux du Game Pass passaient inaperçus.** Avowed, Resident Evil Village, Minecraft et quelques autres n'avaient pas leur bandeau « Game Pass », parce que le catalogue de Microsoft les liste sous une autre édition. Torii vérifie maintenant aussi leur fiche au Microsoft Store, et les reconnaît.

## 0.33.0
- **Tes jeux Xbox et Game Pass installés.** Un jeu installé depuis l'appli Xbox ou le Microsoft Store apparaît dans ta bibliothèque dès son installation, quel que soit le disque ou le dossier, sans compte à connecter. Torii le lance, retient ta dernière partie et ouvre sa page dans l'appli Xbox pour le désinstaller.
- **Ton compte Xbox.** Connecte ton compte Microsoft dans Paramètres › Comptes & launchers : les jeux PC Xbox et Game Pass que tu as déjà lancés arrivent avec leur temps de jeu et leur dernière session, installés ou non. Tu te connectes sur la page officielle de Microsoft, et Torii ne voit jamais ton mot de passe.
- **Acheté ou Game Pass ?** Microsoft ne le dit pas. Les jeux Xbox ont donc leur propre vue, à côté de « Famille », et ne comptent pas dans « Mes jeux ». Si tu en as acheté un, active « Acheté sur Xbox » sur sa fiche : il rejoint tes jeux, et tes amis peuvent le voir si tu partages ta bibliothèque. Un bandeau « Game Pass » signale ceux qui sont au catalogue PC du jour.
- **Ton compte Torii se crée aussi sur la version web.** Sur app.torii-app.fr, une adresse e-mail suffit pour ouvrir la Boutique et ta wishlist, même sans PC. Tu peux aussi y supprimer ton compte.
- **L'e-mail de connexion parle ta langue.** Le code arrive en anglais si Torii est en anglais.
- **Ton compte Torii mieux protégé.** Le nombre de codes demandés et de comptes créés depuis une même connexion internet est limité chaque jour, et les adresses e-mail jetables les plus courantes ne permettent plus d'en créer un.

## 0.32.0
- **Le calendrier des sorties.** Un bouton « Calendrier des sorties », dans la page Wishlist, range ta wishlist sur une frise par date de sortie : ce qui est sorti à gauche, « Aujourd'hui » au milieu, et à droite ce qui arrive, mois par mois. Un jeu annoncé pour un trimestre ou une année a sa propre colonne, et un jeu sans date annoncée va dans « Date inconnue ».
- **Le Game Pass dans la Boutique.** Un bandeau vert « Game Pass » en haut des jaquettes signale les jeux inclus dans le Game Pass, dans la Boutique comme dans ta wishlist. Leur fiche indique les formules qui les comprennent (Essential, Premium, Ultimate, PC Game Pass), et la date à laquelle ils quittent le Game Pass quand elle est annoncée.
- **La wishlist sur téléphone**, sur la version web : l'en-tête tient sur deux lignes au lieu de déborder, et les jeux s'affichent sur deux colonnes.
- **Une Boutique vide laisse une trace.** Quand le comparateur de prix ne répond pas, le journal de diagnostic dit maintenant pourquoi.

## 0.31.1
- **Les jeux pas encore sortis dans la Boutique.** La recherche les écartait faute de prix, et leur fiche n'avait pas de bouton wishlist : impossible de les y ajouter. Ils apparaissent maintenant avec leur date de sortie annoncée (« Sortie : 2027 », « Prochainement »…) à la place du prix, et la fiche garde « Ajouter à la wishlist ».

## 0.31.0
- **Tes jeux Steam reviennent pour de bon.** Steam a encore changé une de ses pages début décembre : la bibliothèque repassait en « App 2567870 », sans les jeux de la famille ni le temps de jeu, et les jeux de tes amis ne se mettaient plus à jour. Torii ne dépend plus de cette page. Rien à faire de ton côté : pas besoin de reconnecter Steam.
- **Une désinstallation propre.** En désinstallant Torii, une question te propose d'effacer aussi tes données de ce PC (comptes de launchers connectés, réglages, favoris, caches). Le désinstalleur parle maintenant français, et rien n'est effacé pendant une mise à jour.
- **Un seul installeur.** Torii ne se publie plus en .msi, dont le désinstalleur laissait tout derrière lui. Si tu l'avais installé avec le .msi, la mise à jour passe sur l'installeur normal et retire l'ancienne version (Windows peut te demander ton autorisation).
- **Ta wishlist sur la version web.** Elle suit ton compte Torii : un cœur posé sur le téléphone se retrouve sur le PC, et Torii l'ajoute aussi à ta wishlist Steam quand tu le rouvres. La version web montre aussi ta wishlist Steam, telle que Torii l'a lue la dernière fois sur ton PC.
- **Tes jeux hors launcher ne disparaissent plus.** Un jeu ajouté à la main ou trouvé par Torii reste dans ta bibliothèque quand tu le désinstalles, en « Non installé », comme un jeu Steam. « Localiser le jeu… » lui redonne son exécutable, et il redevient installé tout seul quand tu le réinstalles au même endroit. Le menu propose « Marquer comme désinstallé », et « Ce n'est pas un jeu, l'oublier » pour ce qui n'en est pas un.
- **Ajouter un jeu que tu n'as pas installé.** Dans « Ajouter un jeu », l'exécutable devient facultatif : un jeu que tu possèdes sans l'avoir sur ce PC entre en « Non installé ».
- **Retrouver un jeu oublié par erreur.** Les Réglages (Jeux masqués) listent les jeux que tu as dit oublier, avec un bouton pour les remettre dans ta bibliothèque, même désinstallés.
- **Tes jeux hors launcher suivent ton compte Torii.** Après une réinstallation de Windows ou sur un autre PC, connecte-toi : ils reviennent avec leur fiche, en « Non installé ». « Localiser le jeu… » leur redonne leur exécutable. Par sécurité, ce qui lance un jeu (son chemin, ses arguments) ne quitte jamais ton PC.
- **Un pseudo par mois.** Ton pseudo se change une fois tous les 30 jours (le premier changement est libre), et il est unique : deux joueurs ne portent plus le même. Il s'écrit avec des lettres, des chiffres, des espaces et - _ . ' : plus d'emoji, de caractères invisibles ni de texte à l'envers, et les noms qui se font passer pour l'équipe de Torii sont refusés, comme les insultes. Les pseudos déjà choisis restent tels quels.
- **Ton compte Torii mieux protégé.** Après 10 codes de connexion faux en une journée, ton adresse ne reçoit plus de code jusqu'au lendemain. Un compte ne peut pas envoyer plus de 20 demandes d'ami par jour, et le service se protège des comptes qui l'inondent de requêtes.
- **Tu sais quand on te demande en ami.** Un bandeau « Pseudo veut t'ajouter en ami » s'affiche en haut à droite de l'écran, et un clic ouvre la page Amis ; une demande arrivée pendant que Torii était fermé s'annonce au démarrage suivant. L'onglet Contacts affiche le nombre de demandes en attente. Le bandeau se coupe dans Paramètres › Réseau Torii.
- **Accepter, refuser ou bloquer.** Refuser trois fois la même personne l'empêche de te redemander pendant 10 jours. Bloquer (depuis une demande, ou depuis le profil d'un ami) met fin à l'amitié : la personne ne peut plus t'inviter ni voir ton profil, et elle n'en est pas prévenue. Tes comptes bloqués se retrouvent dans Paramètres › Réseau Torii, d'où tu peux les débloquer.
- **Un installeur aux couleurs de Torii**, avec son logo à la place de celui par défaut. Torii range désormais ses données sous son propre nom : elles déménagent toutes seules au premier démarrage, sans que tu aies à te reconnecter.
- **La vedette de la Boutique ne saute plus.** Sa hauteur ne change plus d'un jeu à l'autre : un titre long tient sur deux lignes, et les tags et le prix sur une seule.

## 0.30.1
- **Tes jeux Steam reviennent, avec leur nom.** Steam a changé une de ses pages fin novembre : la bibliothèque Steam pouvait disparaître, puis revenir en « App 2567870 » au lieu des vrais titres. Torii lit désormais ta bibliothèque autrement, et la retrouve d'elle-même dans la plupart des cas.
- **Si tes jeux Steam manquent encore**, déconnecte puis reconnecte ton compte Steam dans Paramètres › Comptes & launchers : la connexion, elle aussi corrigée, garde ta session pendant des mois.
- **Plus de point vert à côté de « En jeu ».** Pendant une partie, c'est la pastille « En jeu » qui ouvre le menu de présence : un clic pour passer invisible, ou pour ouvrir la fiche du jeu. Invisible, elle passe en gris.

## 0.30.0
- **La Wishlist rejoint la Boutique.** Elle n'a plus d'onglet : un bouton « Wishlist » l'ouvre depuis l'en-tête de la Boutique, et sa page a un bouton de retour. Ctrl+3 ouvre désormais Contacts.
- **Les catégories d'un jeu sur sa fiche.** Sous le titre, ses catégories (Coop, Survie, Monde ouvert…) ; un clic affiche tes jeux de la même catégorie.
- **Contacts** : quand un ami joue à un jeu que tu n'as pas, sa carte propose « Voir dans la boutique » pour en comparer les prix.
- **Trier ta bibliothèque sur le web** : Récemment joué, A → Z ou Temps de jeu, comme dans l'application. À égalité, les jeux sont rangés par ordre alphabétique, ici comme sur le PC.
- **Des recherches identiques partout** : celles de la Wishlist, des jeux en commun et de la bibliothèque d'un ami prennent le dessin de la barre du haut, avec sa loupe et sa croix pour effacer.
- **Un seul point vert en haut à gauche pendant une partie**, au lieu de deux côte à côte.
- **« Voir dans la boutique » tombe juste**, même quand la Boutique n'a pas encore été ouverte : la recherche du jeu n'est plus remplacée par l'accueil.

## 0.29.0
- **Une nouvelle navigation.** Le menu de gauche laisse la place à des onglets en haut de la fenêtre : Bibliothèque, Boutique, Wishlist et Contacts. Tes jeux gagnent toute la largeur, et la barre du haut se pare d'un effet verre quand la page défile dessous.
- **Torii a sa propre barre de titre.** Réduire, agrandir et fermer restent à leur place habituelle, mais se fondent dans l'application. On déplace la fenêtre en tirant la barre du haut, et un double-clic l'agrandit.
- **Ton état en un coup d'œil.** En haut à gauche, Torii affiche le jeu en cours et depuis combien de temps (un clic ouvre sa fiche), sinon ce que tes amis voient de toi : un clic suffit pour passer en ligne, montrer ton jeu ou devenir invisible.
- **Des filtres plus simples.** Les vues tiennent sur une ligne, la plateforme et le tri passent dans des menus, et « Installés uniquement » fonctionne avec toutes les vues, Favoris compris.
- **Contacts réunit tes amis et vos jeux en commun** sur une seule page : qui joue en ce moment, les jeux que vous partagez, la liste de tes amis et ton code d'ami. Ajouter un ami se fait dans une fenêtre dédiée.
- **Changer d'onglet est instantané.** Un écran déjà visité revient tel que tu l'as laissé, sans tout recharger, même avec une grande bibliothèque.
- **Boutique** : « Ta wishlist en promo » devient un rayon comme les autres, sous « Promos du moment », et tes jeux suivis gardent leur jaquette partout. L'accueil est plus épuré, et les tris passent dans des menus.
- **Wallpaper Engine n'apparaît plus comme un jeu en cours**, ni chez toi ni chez tes amis. Les logiciels rangés parmi les jeux Steam sont reconnus et laissés de côté.
- **Des jaquettes de la même taille dans toutes les vues** : une vue avec peu de jeux ne les rétrécit plus.
- **Fiches** : « À propos » passe avant les actualités, et la colonne de droite ne glisse plus sous la barre du haut.
- **Des Paramètres plus clairs**, avec des explications courtes qui disent ce que chaque réglage change pour toi.

## 0.28.0
- **Ajouter un jeu en partant du fichier.** Dépose l'exécutable ou le raccourci du jeu dans « Ajouter un jeu », ou choisis-le : Torii en tire le titre, le dossier et les options de lancement, puis te propose sa fiche (jaquette, description, captures) à choisir parmi les jeux qui portent ce nom.
- **Les jeux déjà sur ton PC, à cocher.** Indique où tu ranges tes jeux : Torii y trouve ceux qu'aucun launcher ne connaît, avec ceux que Windows a déjà vus tourner, et tu ajoutes ceux que tu veux d'un coup. « Ignorer » ne les repropose plus.
- **Des options de lancement** pour un jeu ajouté à la main (`-windowed`, la ROM d'un émulateur…), dans les options avancées.
- **Un raccourci du Bureau devient le vrai jeu.** Torii lit sa cible et suit tes parties dans le dossier du jeu, plus sur le Bureau. Les jeux déjà ajoutés par un raccourci sont corrigés au premier lancement.
- **Plus d'ajout raté sans prévenir.** Un fichier introuvable ou un jeu déjà dans ta bibliothèque est signalé, deux jeux du même titre ne s'écrasent plus, et modifier un jeu garde sa jaquette.
- **Un jeu ajouté est suivi tout de suite** : sa première partie compte dans « Récemment joué » et chez tes amis, sans attendre l'actualisation suivante.
- **Les jeux détectés hors launcher gardent leur vrai nom.** Torii ne les baptise plus d'après un contenu additionnel ou un jeu voisin, et corrige ceux qui l'avaient été.

## 0.27.0
- **Un accueil au premier lancement.** Un petit assistant t'aide à choisir ta langue et ta région, à connecter tes launchers et à créer ton compte Torii si tu le souhaites, puis une courte visite te montre où tout se trouve. Tout se passe d'un clic, et il se revoit dans Paramètres → Général.
- **Torii sur ton téléphone.** Avec un compte Torii, retrouve la Boutique et ta bibliothèque depuis n'importe quel navigateur, sur app.torii-app.fr. Le site s'installe sur l'écran d'accueil, et chaque jeu y a sa fiche. Pour y voir tes jeux, active la synchronisation dans Paramètres → Réseau Torii.
- **Ton temps de jeu sur tes autres appareils, si tu le veux.** Une nouvelle option dans Paramètres → Réseau Torii, éteinte par défaut, l'affiche sur le web avec ta dernière session. Tes amis ne les voient jamais, et la couper les efface du serveur.
- **Tes revendeurs masqués te suivent.** Avec un compte Torii, la liste est la même sur ton PC, sur le web et sur ton téléphone.
- **Un signal de chargement sur la fiche d'un jeu**, le temps que ses informations arrivent.
- **Boutique** : dans une fenêtre étroite, la recherche passe sous le titre au lieu de se réduire à quelques lettres.

## 0.26.0
- **Ta bibliothèque se met à jour toute seule.** Un jeu que tu installes, désinstalles ou finis de télécharger apparaît ou change d'état en quelques secondes, sans appuyer sur F5. Un jeu acheté arrive quand tu reviens sur Torii, quand tu refermes une page web ouverte dans Torii, ou au plus tard une demi-heure après.
- **Un jeu Steam en cours de téléchargement n'est plus marqué installé** : son bouton reste sur « Installer » jusqu'à la fin, au lieu de proposer de jouer dès le premier octet.
- **Les démos dans la Boutique.** La fiche d'un jeu qui a une démo gratuite sur Steam l'annonce en tête de la colonne d'achat, même s'il n'est pas encore en vente : « Télécharger la démo » ouvre Steam pour l'installer, puis le bouton devient « Jouer à la démo ». Les jaquettes, les classements et la vedette signalent « Démo gratuite ».
- **La page d'une démo mène au jeu complet** : dans ta bibliothèque, « Démo de … · Voir le jeu complet » ouvre sa fiche Boutique, ou sa carte si tu l'as déjà.
- **La note Steam sur les jaquettes de la Boutique**, en haut à gauche : la part d'avis positifs, et l'appréciation au survol. Elle laisse la place à « Dans ta bibliothèque » pour un jeu que tu as déjà.
- **Ta bibliothèque n'est plus renvoyée à tes amis Torii quand rien n'a changé.** Avec un même jeu sur plusieurs launchers, Torii croyait souvent qu'elle avait bougé et la renvoyait à chaque démarrage.

## 0.25.0
- **Des catégories qui disent vraiment à quoi tu joues.** Le filtre de la bibliothèque utilise maintenant les tags que les joueurs posent sur Steam : Roguelike, Survie, Coop, Monde ouvert, Metroidvania… Des centaines de catégories au lieu d'une quinzaine, y compris pour tes jeux Epic, GOG, Ubisoft ou EA, et même pour ceux qui ne sont pas sur Steam.
- **Plusieurs catégories à la fois.** Coche « Coop » et « Survie » pour ne garder que les jeux qui ont les deux. Le menu se cherche au clavier, et chaque catégorie dit combien de jeux il resterait : impossible de tomber sur une grille vide par hasard.
- **Parcourir la Boutique par catégories.** Un bouton « Catégories » à côté de la recherche ouvre tout le catalogue : les jeux qui ont toutes les catégories cochées, triés par meilleures ventes, mieux notés ou nouveautés populaires, chacun avec sa meilleure offre toutes boutiques.
- **Les tags des fiches sont cliquables** : dans la fiche d'un jeu de la Boutique, « Survie » affiche tous les jeux de survie. Le rayon « Parcourir par genre » gagne un lien « Tout voir ». Le retour ramène à la fiche, puis aux catégories d'avant.
- **Partager un jeu.** Un bouton dans la fiche d'un jeu copie un lien à envoyer à un ami : sa page Steam, sinon Epic, GOG ou son site officiel.
- **Partager une page.** La barre des pages web ouvertes dans Torii gagne « Copier le lien », qui ne copie jamais un code de connexion à tes comptes.
- **Au premier lancement**, Torii complète en arrière-plan ce qu'il sait de tes jeux pour les ranger dans leurs catégories. Rien ne disparaît pendant ce temps, et cette recherche est bien plus rapide qu'avant : quelques minutes pour un millier de jeux, au lieu d'un quart d'heure.
- **Boutique** : la remise d'un jeu que tu possèdes déjà n'est plus cachée par la pastille « Dans ta bibliothèque ».

## 0.24.0
- **Précédent et suivant, partout.** Boutons retour et avant de la souris, Alt+← et Alt+→, ou les nouvelles flèches en haut à gauche : Torii se parcourt comme un navigateur. Depuis un jeu similaire, le retour ramène au premier jeu ouvert, là où tu en étais, et non plus à la vitrine de la Boutique. Le bouton retour d'une fiche dit où il mène.
- **Des raccourcis clavier** : Ctrl+F pour aller dans la recherche, Ctrl+1 à 4 pour la Bibliothèque, la Boutique, la Wishlist et les Amis, Ctrl+N pour ajouter un jeu, F5 pour resynchroniser (il ne recharge plus toute l'application), Ctrl+, pour les paramètres. F1 ou ? les rappelle tous dans Paramètres > Raccourcis clavier.
- **Les pages web s'ouvrent dans Torii** : page Steam d'un jeu, actualités, profils Steam de tes amis, notes Metacritic et OpenCritic, site officiel, et même les pages d'achat des revendeurs. Une barre Torii affiche toujours le site où tu es, avec « Ouvrir dans le navigateur » à portée de clic.
- **Steam et Epic y sont déjà connectés à ton compte** : pas besoin de te reconnecter pour acheter.
- **La barre latérale reste affichée** quand tu ouvres la fiche d'un jeu, de ta bibliothèque comme de la Boutique : la fiche s'ouvre à sa droite. Le bouton Jouer passe à la hauteur de la ligne des stats.
- **Échap ne ferme plus que ce qui est au-dessus** : il refermait d'un coup la fiche Boutique et la fiche du jeu en dessous. Et une fiche ou les Paramètres refermés ne se rouvrent plus au retour suivant.

## 0.23.0
- **La fiche d'un jeu de ta bibliothèque, entièrement repensée.** Sous le titre, ton rapport au jeu : temps de jeu, dernière session, place sur le disque et progression des succès. Juste dessous, les notes Steam et Metacritic et la classification d'âge. Viennent ensuite les amis qui ont aussi le jeu, les vraies bandes-annonces avec le son et toutes les captures, les dernières annonces de l'éditeur, les extensions, la description complète et un « En bref » (modes de jeu, manette, ta langue).
- **Des succès plus parlants** : tes succès les plus rares, avec la part des joueurs qui les ont, les prochains à viser (les plus faciles parmi ceux qui te manquent, avec ton avancement), et la liste complète triée par rareté. Les succès cachés restent cachés.
- **Les succès Steam s'affichent de nouveau.** Steam a refait sa page des succès, et Torii ne savait plus la lire : ils avaient disparu de la fiche des jeux.
- **Les extensions que tu as déjà sont marquées** et passent en tête de liste ; les autres affichent leur meilleur prix.
- **Un jeu acheté ailleurs profite aussi de ce que Steam en sait**, quand Torii est sûr qu'il s'agit du même jeu : Control sur Epic reçoit notes, bandes-annonces, captures et annonces. Sinon, la fiche s'en tient à ce que le launcher et IGDB connaissent, sans case vide, et signale une description restée en anglais.
- **Toutes les extensions d'un jeu**, dans la fiche de la Boutique comme dans celle de ta bibliothèque, par pages de cinq. La Boutique s'arrêtait aux douze premières.
- **Un lecteur plus compact** : la vidéo ne prend plus tout l'écran, et les miniatures se rangent à côté.
- **« Voir dans la boutique » ouvre le bon jeu.** Le bouton ouvrait le premier résultat de la recherche : Icarus donnait Guns of Icarus Online. Torii passe maintenant par l'identifiant Steam du jeu, ou par son titre exact.
- **Plus de prix Instant Gaming.** Quand le comparateur nomme un jeu autrement qu'Instant Gaming (Dying Light: The Beast, Crimson Desert…), Torii le retrouve sous son nom Steam.

## 0.22.0
- **Une Boutique repensée, à la façon de Steam.** En haut, une vedette qui fait défiler de gros jeux en promo et bien notés. Ensuite viennent les promos du moment, des classements (meilleures ventes, nouveautés populaires, jeux les plus attendus), les jeux offerts à récupérer avant la date limite, des rayons par genre et les free-to-play populaires. La grille de toutes les offres reste en bas, avec un bouton « Charger plus ».
- **Les classements sont ceux de ton pays**, et chaque jeu affiche sa meilleure offre toutes boutiques confondues, sans les vendeurs que tu as masqués.
- **La Boutique tient compte de ce que tu as déjà.** Un jeu de ta bibliothèque porte un badge « Dans ta bibliothèque » (ou « Partage familial ») et n'apparaît jamais en vedette. Les genres que tu joues le plus passent en premier, et les jeux de ta wishlist en promo s'affichent en haut de la page.
- **Une fiche de jeu bien plus complète** : notes Steam, Metacritic et OpenCritic, classification PEGI, toutes les captures, description complète, un « En bref » (modes de jeu, manette, ta langue avec voix ou sous-titres, joueurs, accessibilité), contenus additionnels, configuration requise et jeux similaires.
- **Les vraies bandes-annonces, avec le son**, dans un lecteur aux couleurs de Torii. Il se pilote aussi au clavier : Espace pour lecture/pause, flèches pour avancer et régler le volume, M pour le son, F pour le plein écran.
- **« Bon moment pour acheter ? »** compare le meilleur prix aux plus bas des 3 derniers mois, de l'année et de tous les temps. Chaque offre dit aussi comment elle s'active (« Sans DRM », « Activation : GOG »…), jusqu'à quand elle court et si elle demande un code promo.
- **Plus de fiche de Baldur's Gate 3 à la place du jeu cliqué.** Quand le comparateur de prix ne répondait pas, Torii montrait les données de sa démo. Il le dit maintenant, avec un bouton « Réessayer », et laisse le comparateur souffler une minute au lieu d'insister. La wishlist ne montre plus de jeux fictifs non plus.
- **Torii démarre sans rien demander à la Boutique** : la vitrine ne se charge qu'à l'ouverture de la Boutique.

## 0.21.3
- **Tes jeux Epic installés reviennent avec le nouveau launcher d'Epic.** Epic propose en avant-première une nouvelle version de son launcher, qui remplace l'ancienne quand on l'installe. Torii ne trouvait plus les jeux qu'elle gère : ils passaient pour non installés, ou disparaissaient si ton compte Epic n'était pas connecté. Torii lit maintenant les deux versions du launcher, et « Jouer », « Installer » et « Désinstaller » marchent avec la nouvelle comme avec l'ancienne.
- **Ce que le nouveau launcher ne note pas, Torii le retrouve.** La taille de chaque jeu est mesurée sur le disque. Son nom vient de ton compte Epic : sans compte connecté, un jeu installé avec le nouveau launcher porte le nom de son dossier.
- **Nouveau logo pour GOG** : un anneau en dégradé, du magenta au violet.

## 0.21.2
- **Les jeux Steam récents retrouvent leur jaquette et leur bannière.** Steam range désormais les images des nouveaux jeux à une adresse que Torii ne savait pas deviner : Aniimo, par exemple, s'affichait sur un simple dégradé. Torii demande maintenant la bonne adresse à Steam. Et si une image ne se charge pas, celle d'IGDB prend le relais avant le dégradé.
- **Les fiches de jeux se mettent à jour.** Une description récupérée une fois l'était pour toujours : un jeu ouvert le jour de sa sortie gardait une fiche vide, et un texte traduit depuis restait en anglais. Les fiches sont maintenant redemandées au bout d'un mois, dès le lendemain quand elles sont vides, et un jeu introuvable est recherché de nouveau après une semaine.
- **Un bouton « Actualiser les infos »**, dans le menu ⚙ de la fiche d'un jeu, redemande tout sans attendre. Ce menu apparaît aussi pour les jeux non installés.
- **Plus de descriptions en français pour les jeux hors Steam et GOG.** Les jeux Epic sont décrits par le catalogue Epic quand ton compte Epic est connecté (Control, Fortnite, Disco Elysium…). Les jeux Battle.net aussi vendus sur Steam (Overwatch, Diablo IV, Sea of Thieves…) prennent leur fiche Steam. Un jeu possédé sur deux launchers, comme Rainbow Six Siege sur Ubisoft et Steam, passe par sa copie Steam. Valorant reste en anglais : aucune source ne le décrit en français.
- **Les fiches vides de certains gros jeux se remplissent.** Quand Steam a regroupé les éditions d'un jeu, il répond sous un autre numéro que celui demandé, et Torii ne reconnaissait pas la réponse. Overwatch, Diablo IV et Call of Duty en faisaient partie.

## 0.21.1
- **La langue choisie tient après le redémarrage.** Passer en français ou sur « Suivre Windows », puis cliquer sur « Redémarrer maintenant », pouvait ramener Torii en anglais : au démarrage, il relisait parfois un réglage antérieur au changement. Le choix est maintenant retenu à un endroit qui ne peut plus prendre de retard. Si c'est arrivé chez toi, choisis ta langue une dernière fois : elle restera.
- **« Suivre Windows » donne bien des euros à un Windows français.** Quand Windows annonçait la langue sans le pays, Torii retombait sur les prix américains. Il se fie désormais au pays de la langue.

## 0.21.0
- **Torii parle anglais.** Toute l'interface est traduite, jusqu'aux messages d'erreur, au menu de l'icône près de l'horloge et au bandeau qui annonce qu'un ami joue. La langue se choisit dans Paramètres → Paramètres généraux : Français, English, ou suivre celle de Windows.
- **Si tu utilisais déjà Torii, rien ne change pour toi** : il reste en français, avec les prix français. Seules les nouvelles installations démarrent en anglais — la langue que le plus de monde pourra lire.
- **Les descriptions et les genres des jeux suivent la langue choisie.** Torii les redemande à Steam et à GOG dans cette langue, et garde de côté ce qu'il a déjà obtenu dans l'autre : revenir en arrière ne retélécharge rien. Les fiches déjà affichées changent au redémarrage, et un bouton le propose tout de suite.
- **Une région, séparée de la langue.** C'est elle qui décide des prix de la Boutique et de la wishlist : on peut lire Torii en anglais avec des prix en euros. Soixante et un pays sont proposés, avec les montants et la devise que le comparateur pratique réellement pour chacun — la Suisse et la Suède sont en euros, le Mexique en dollars. Un pays inconnu retombe sur les prix américains.
- **Chaque prix s'affiche dans sa devise, à sa façon** : « 44,99 € », « $44.99 », « ¥8,499 » — le yen n'a pas de centimes.
- **Instant Gaming n'apparaît que quand les autres prix sont en euros.** Ce revendeur ne vend qu'en euros : au milieu de prix en dollars ou en livres, sa ligne ne se comparerait à rien. Le comparatif le dit, au lieu de laisser croire à une offre manquante.
- **Les alertes de prix ne s'emballent plus quand tu changes de région.** Passer d'une devise à une autre aurait fait comparer des euros à des dollars et annoncer de fausses baisses : le suivi repart de zéro, en silence.
- **Des fiches de jeux qui manquaient peuvent revenir.** Les descriptions sont désormais demandées au catalogue Steam le plus large, et plus à celui de ton pays, où certains jeux sont masqués.

## 0.20.3
- **Overwatch 2 retrouve sa fiche : jaquette, description, captures et genre.** Les deux versions précédentes avaient chacune écarté une mauvaise réponse sans réussir à trouver la bonne. La raison : la base de données ne connaît ce jeu que sous le nom « Overwatch », et sa recherche ne remonte jamais cette fiche-là quand on lui demande « Overwatch 2 » — elle ne renvoie que des extensions. Torii demande donc maintenant explicitement les autres noms d'un jeu, au lieu d'espérer les voir passer. Les jeux restés sans fiche pour cette raison se rattrapent tout seuls au prochain lancement.

## 0.20.2
- **Plus aucune trame sur les jaquettes.** La version précédente avait ramené ces traits blancs à leur discrétion d'origine ; ils restaient visibles pour qui les avait remarqués. Ils sont simplement retirés : une jaquette est une image finie, elle n'a pas besoin qu'on la retouche.
- **Les fiches qui affichaient un DLC sont enfin réparées.** La 0.20.1 corrigeait bien la recherche, mais la mauvaise réponse restait mémorisée sur ton disque — Overwatch 2 continuait donc de montrer une description de lot de pièces. Les fiches devinées à partir du titre sont maintenant reprises ; celles de Steam et GOG, qui ne peuvent pas se tromper de jeu, sont conservées telles quelles.

## 0.20.1
- **Les jaquettes retrouvent leur netteté.** Une trame diagonale blanche s'était posée sur toutes les vignettes de la bibliothèque — un effet de texture qui devait rester invisible et qui, à la faveur d'une optimisation, s'était mis à se voir. Il redevient imperceptible, sans reperdre la fluidité gagnée.
- **Le jeu mis en avant a enfin sa bannière.** Un jeu que tu n'avais jamais ouvert s'affichait sur un simple dégradé, alors que sa fiche, elle, montrait bien son image. Les deux vont maintenant chercher la même chose.
- **Les jeux qu'on ne trouvait pas sous leur nom commercial sont reconnus.** Overwatch 2 en est l'exemple : la base de données ne connaît ce jeu que sous le nom « Overwatch », avec « Overwatch 2 » en second nom — il restait donc sans jaquette ni description, pour toujours. Les seconds noms sont désormais pris en compte, et les fiches manquantes se rattrapent toutes seules au prochain lancement.
- **Une fiche de jeu ne peut plus afficher le contenu d'un DLC.** Pour les jeux venus d'un launcher sans catalogue propre, Torii devinait la fiche en cherchant le titre sur le Steam Store — et pouvait tomber sur un lot de pièces ou un pass de combat, dont il reprenait la description, l'image et l'année. Overwatch 2 en était l'exemple. Les extensions, lots et contenus additionnels sont désormais écartés, et la recherche cherche le nom exact partout avant de se contenter d'un nom approchant.
- **Un jeu détecté ne peut plus prendre le nom d'un DLC.** Même famille de problème dans la reconnaissance automatique des jeux hors launcher : « Overwatch 2: Invasion Bundle » y ressemblait assez à « Overwatch 2 » pour l'emporter.
- **Les accents ne font plus échouer la reconnaissance.** « Hadès » et « Hades » désignaient deux jeux différents pour Torii, à une lettre près.
- **Sur les cartes, masquer et mettre en favori ont échangé leur place.** L'étoile passe à droite : comme c'est le seul des deux boutons qui reste affiché quand tu ne survoles pas la carte, elle se cale enfin dans le coin de la jaquette au lieu d'en être écartée par un bouton invisible.

## 0.20.0
- **Les fiches de jeux perdues à cause d'une coupure réseau reviennent.** Quand la connexion lâchait au mauvais moment, Torii retenait « ce jeu n'existe pas » au lieu de « je n'ai pas pu demander » — et ne rouvrait plus jamais la question : le jeu restait sans description, sans genre et sans jaquette, définitivement. C'est corrigé depuis un moment pour les nouveaux, mais les fiches déjà perdues le restaient. Elles sont maintenant recherchées à nouveau, une fois, au prochain lancement. Les fiches que tu as déjà ne sont pas retéléchargées : seules les manquantes le sont.
- **Un bouton « Signaler un problème »**, dans Paramètres → À propos & maintenance. Il ouvre un rapport déjà rempli avec ta version de Torii et te rappelle où trouver le journal. Jusqu'ici, rencontrer un bug et savoir où le dire étaient deux choses différentes.

## 0.19.0
- **Un jeu acheté puis lancé depuis son launcher n'apparaît plus en double.** Tu achètes un jeu sur Steam, tu le lances dans la foulée : Torii ne l'avait pas encore vu passer et le rangeait dans « Hors launcher ». Le scan suivant ajoutait le vrai jeu Steam à côté — le même jeu, deux fois, définitivement. Torii vérifie maintenant s'il ne s'agit pas d'un jeu tout juste installé avant de conclure, et les doublons déjà présents disparaissent d'eux-mêmes au prochain scan.
- **« Manuel » et « Hors launcher » ne font plus qu'une catégorie.** Deux entrées dans la barre latérale pour la même idée — un jeu qu'aucun launcher ne fournit — et deux libellés différents sur des cartes voisines. Il n'y en a plus qu'une.
- **« En commun » a quitté « Découvrir » pour rejoindre ta bibliothèque**, sous « Famille ». Il n'y est pas question d'achat : cette vue compare tes jeux à ceux de tes amis.
- **La Wishlist et « En commun » ont enfin une recherche qui marche.** Celle du bandeau filtrait ta bibliothèque : sur ces deux écrans, qui montrent autre chose, y taper ne produisait rien. Chacun a désormais la sienne.
- **Une croix pour vider la recherche du bandeau d'un geste**, au lieu de tout sélectionner à la main.
- **Tu peux voir et fermer les appareils connectés à ton compte Torii** (Réglages → Réseau Torii). Une session ouverte était jusqu'ici invisible : impossible de savoir qu'un vieux PC l'était encore, donc impossible de le déconnecter. Une session inutilisée pendant six mois s'éteint maintenant toute seule.
- **Torii se laisse enfin utiliser au clavier et se dit correctement à voix haute.** L'application se déclarait en anglais, ce qui faisait lire toute l'interface avec une voix anglaise par un lecteur d'écran. Les fenêtres retiennent le focus au lieu de laisser la tabulation parcourir la page derrière elles, et le rendent au bouton d'origine en se fermant. Les messages de confirmation sont annoncés. Les champs de saisie montrent à nouveau qu'ils ont le focus.
- **Les textes gris clair sont lisibles.** Dates, compteurs et sous-titres passaient sous le seuil de contraste recommandé, dans les deux thèmes. ⚠️ En thème clair, la couleur d'accent est un peu plus profonde : le blanc posé dessus n'était pas assez lisible sur les boutons d'action.
- **Tes amis te voient toujours lancer une partie, mais Torii parle beaucoup moins.** Il envoyait sa présence toutes les 30 secondes en permanence, y compris la nuit quand personne n'est connecté. Il adapte maintenant son rythme : 30 secondes dès que quelqu'un joue, une minute et demie quand des amis sont là, cinq minutes quand tu es seul. À l'usage rien ne change, sauf que le service peut tenir cinq fois plus de monde.
- **Un jeu ne perd plus définitivement sa description parce que le réseau a toussé.** Une coupure au mauvais moment était retenue comme « ce jeu n'existe pas », et le jeu restait sans description, sans genre et sans jaquette pour toujours. Seule une absence avérée est désormais mémorisée.
- **Corrections d'affichage** : dans les Paramètres, l'espacement entre le titre d'un réglage et son explication était différent d'une section à l'autre, au point que certaines descriptions touchaient leur titre.
- Sous le capot, ce sont surtout les fondations d'une diffusion plus large : le service qui fournit les jaquettes et les descriptions n'est plus consommable par n'importe qui, l'API du réseau Torii est protégée contre l'abus, et la fenêtre de l'application applique une politique de sécurité stricte.

## 0.18.0
- **Chaque ami a sa page dans Torii.** Cliquer sur quelqu'un ouvrait sa fiche Steam dans ton navigateur — une page qui ne connaît que Steam, ne dit rien de ses jeux GOG ou Epic, et n'a évidemment aucun bouton « voir sa bibliothèque ». Tout ce que Torii sait d'une personne vit maintenant au même endroit : son avatar, ce qu'il joue, par quel canal il est connecté, ses jeux en commun avec toi et un aperçu de sa bibliothèque.
- **Même les amis Steam ont leur page**, et elle est volontairement presque vide : elle explique ce que Torii ne peut pas savoir d'eux, et te propose ton code d'ami à copier sur place pour y remédier.
- **La liste d'amis s'est allégée** : les boutons « bibliothèque » et « retirer » ont quitté chaque ligne. Tout ce qui concerne une personne se fait depuis sa page ; la liste ne fait plus que mener à elle. Retirer un ami vit désormais derrière l'écrou de son profil, avec une vraie confirmation — c'est la seule action indéfaisable de l'application.
- **Le profil Steam s'ouvre dans une fenêtre Torii**, plus dans ton navigateur : chercher dehors une information qu'on venait chercher dedans, c'était perdre l'application au passage.
- **Les jeux du partage familial Steam ne comptent plus comme des jeux possédés.** Un jeu emprunté à sa famille apparaissait dans « En commun » comme s'il appartenait à ton ami : impossible de savoir qui possédait quoi, ni si vous pouviez y jouer ensemble. « En commun » veut maintenant dire ce qu'il annonce — vous le possédez tous les deux. Ces jeux restent visibles dans la bibliothèque de ton ami, où ils portent la mention « Famille Steam ».
- **Dans la bibliothèque d'un ami, cliquer sur un jeu que tu n'as pas ouvre enfin quelque chose** : son comparatif de prix, par-dessus la page. Jusqu'ici le clic ne faisait rien du tout — alors qu'on parcourt la bibliothèque de quelqu'un précisément pour trouver ce qu'on n'a pas.
- **Plus d'étoile ni d'œil barré sur les jeux des autres.** Ces boutons agissent sur TA bibliothèque ; les proposer sur les jaquettes de quelqu'un d'autre laissait croire le contraire. Le clic droit aussi, qui offrait « Désinstaller » sur le jeu d'un ami.
- **Les textes sont en français.** Descriptions et genres des jeux Steam et GOG, catégories, et les liens Instant Gaming pointent vers le site français. Les descriptions des jeux absents de Steam et de GOG restent en anglais : la base qui les fournit n'existe que dans cette langue.
- **Correctifs d'affichage** : les boutons de filtre s'affichaient en boutons Windows bruts dans la bibliothèque d'un ami, dans « En commun » et dans la Wishlist ; les jaquettes y prenaient la largeur de leur texte au lieu d'une taille uniforme ; et l'aperçu d'une bibliothèque suit maintenant la taille de jaquette choisie dans les réglages.

## 0.17.0
- **Tes amis voient enfin ce que tu possèdes, et pas seulement ce que tu joues.** Ta bibliothèque peut être déposée sur ton compte Torii : tes amis la parcourent depuis la vue Amis, avec tes jeux Steam, GOG, Epic, Ubisoft et ceux ajoutés à la main réunis dans une seule liste. Un filtre montre ce que tu as et qu'ils n'ont pas, ou ce que vous avez tous les deux.
- **Deux réglages, pas un.** *Synchroniser* dépose ta bibliothèque pour que tu la retrouves sur tes autres appareils ; *partager* autorise en plus tes amis à la consulter. L'un va sans l'autre, et les deux sont **éteints par défaut** : après cette mise à jour, rien ne quitte ton PC tant que tu ne l'as pas demandé. Tout se coupe d'un clic, et couper efface ce qui a été envoyé.
- **Tes jeux masqués restent masqués.** Eux et ceux marqués « ne pas diffuser » ne sont jamais envoyés, même partage activé.
- **« En commun » ne se limite plus à Steam.** La vue croise maintenant les deux sources : un ami qui n'est pas sur Steam peut y apparaître, et un jeu GOG, Epic ou installé à la main peut enfin être « en commun ». Chaque ami y est compté une seule fois.
- **La vue Amis dit par où chacun est connecté** : Steam, Torii, ou les deux. Une pastille éteinte signale un ami de ce côté qui n'y est pas connecté en ce moment — utile pour savoir quand Torii ne peut pas voir ce qu'il joue.
- Sous le capot, ces bibliothèques sont ce sur quoi s'appuiera l'application mobile pour connaître la tienne.

## 0.16.1
- **Minecraft est enfin détecté.** Il tourne dans une machine virtuelle Java, que Torii écartait par prudence : le chemin du fichier ne parle que du moteur, jamais du jeu. Torii demande maintenant son nom à Windows, qui le connaît. Même chose pour les autres jeux lancés par un moteur partagé.
- **Un jeu tout neuf est vu dès sa première partie.** Windows n'inscrit un jeu dans sa liste qu'au moment où il le remarque, parfois quelques secondes après son lancement — Torii concluait trop vite et attendait la partie suivante. Il laisse désormais sa chance à un jeu inconnu pendant deux minutes.
- **Plus de double notification chez tes amis.** Un jeu fraîchement détecté n'est annoncé qu'une fois son vrai titre connu, au lieu de partir sous son nom provisoire puis d'être corrigé — ce qui comptait deux lancements.

## 0.16.0
- **Tes amis voient enfin les jeux qui ne viennent d'aucun launcher.** Genshin Impact, Dofus, un jeu du Game Pass, un jeu installé à la main : jusqu'ici Torii ne les voyait pas, donc personne ne savait que tu y jouais. Ils sont maintenant repérés tout seuls, ajoutés à ta bibliothèque sous « Hors launcher », avec leur vrai titre et leur jaquette — et ils comptent dans « Récemment joué » comme les autres.
- Torii ne devine pas au hasard : il s'appuie sur la liste de jeux que **Windows tient déjà** pour sa barre de jeu. Un navigateur ou un traitement de texte ne risque donc pas d'être annoncé à tes amis. Si un titre tombe quand même à côté, il se corrige depuis la fiche du jeu, et « Retirer de la bibliothèque » l'écarte pour de bon.
- **Nouvel écran d'ouverture** : la porte se construit — les piliers montent, les traverses s'ouvrent, le linteau se pose.
- **Le mode Salon a été retiré.** Personne ne s'en servait, et il tirait sa propre navigation, ses propres écrans et ses propres réglages derrière lui. Torii n'a plus qu'une interface, et le réglage « Mode au démarrage » a disparu des Paramètres.

## 0.15.0
- **Création de compte repensée** : tout se passe dans une fenêtre unique — adresse, code reçu par e-mail, puis pseudo. Le pseudo n'est plus une suggestion qu'on pouvait sauter : ton compte est créé avec celui que tu choisis, et pas avec un nom déduit de ton adresse e-mail.
- **Rien n'est créé tant que tu n'as pas fini.** Si tu fermes Torii au milieu de l'inscription, aucun compte n'est enregistré et ton adresse reste libre.
- **Supprimer son compte Torii**, depuis Réglages → Réseau Torii. Pseudo, code d'ami et relations disparaissent du serveur ; ta bibliothèque et tes réglages restent sur ton ordinateur. Il faut recopier son pseudo pour confirmer — c'est définitif.
- **Retirer un ami** : une corbeille apparaît au survol de chaque ami Torii, dans la vue Amis, avec une confirmation sur place. Le retrait vaut des deux côtés. Les amis Steam, eux, se gèrent depuis Steam.
- **Un compte Steam ne peut plus être relié à deux comptes Torii.** Ça produisait des doublons chez tes amis — dont une ligne inerte — et permettait de porter l'avatar Steam de quelqu'un d'autre.
- Barres de défilement aux couleurs de l'application, en thème clair comme en sombre.
- Vue Amis : bouton aligné en bas des cartes, et « en ce moment » pour tout le monde.

## 0.14.0
- **Un ami lance un jeu, tu le vois** : un bandeau s'affiche quelques secondes en haut à droite de l'écran, par-dessus les autres fenêtres, sans jamais te voler le clavier. Désactivable dans Réglages → Réseau Torii. Un jeu en plein écran exclusif peut le masquer.
- **Journal de diagnostic** : Torii écrit désormais ce qui lui arrive dans un fichier (Réglages → À propos → « Ouvrir le journal »). Si l'application se ferme toute seule ou qu'un écran reste blanc, ce fichier dit pourquoi. Trois pannes rencontrées par des joueurs n'avaient laissé aucune trace jusqu'ici.
- **Ton compte Steam et ton compte Torii se retrouvent tout seuls** : dès que les deux sont connectés, ton identifiant Steam remonte dans ton compte Torii et tes amis Steam déjà sur Torii peuvent te retrouver. Ça n'arrive qu'une fois : si tu éteins cette visibilité, elle reste éteinte.
- Vue Amis : le bouton « Jouer » est aligné en bas de chaque carte, et tous les amis en partie affichent « en ce moment » — la durée n'était connue que pour une partie d'entre eux, ce qui donnait l'impression d'une information manquante.

## 0.13.0
- **Vue Amis repensée** : ceux qui jouent apparaissent en premier, sur des cartes qui montrent le jeu en grand et depuis combien de temps. Les hors ligne sont repliés, les disponibles tiennent en une ligne.
- **« Tu l'as aussi »** : quand un ami joue à un jeu que tu possèdes, sa carte te le signale et te propose de le lancer — même si vous ne l'avez pas sur le même launcher. C'est ce que Torii sait faire et que personne d'autre ne fait.
- **Choisis ce que tes amis voient** : jeu visible, en ligne seulement, ou invisible. En mode « en ligne », personne ne sait à quoi tu joues, même en pleine partie.
- **Un pseudo** : choisi à l'inscription et modifiable dans les réglages. Avant, ton nom était déduit de ton adresse e-mail sans que tu l'aies voulu.
- Le bouton de ton compte, en haut à droite, ouvre désormais les réglages de ton compte Torii au lieu de ton profil Steam dans le navigateur.
- **« Ne pas diffuser ce jeu »** est maintenant aussi dans la roue crantée de la fiche d'un jeu, pas seulement au clic droit.
- Le menu contextuel de Windows (« Inspecter », « Enregistrer sous »…) ne s'ouvre plus dans l'application. Il reste disponible dans les champs de saisie, pour pouvoir coller.

## 0.12.2
- **Correctif** : le bouton « Visible par mes amis Steam » ne répondait plus une fois qu'on l'avait éteint. Il est de nouveau fiable, dans les deux sens.
- **Correctif** : délier son compte Steam de Torii ne fonctionnait pas — l'identifiant restait enregistré côté serveur alors que l'application affichait le contraire.
- Le bouton devient cliquable dès qu'on connecte Steam, sans avoir à redémarrer Torii.

## 0.12.1
- **Correctif majeur** : Torii se fermait tout seul juste après une connexion à Steam (ou à GOG / Epic). La fenêtre de connexion, en se refermant, était prise pour la fenêtre principale et faisait quitter l'application. Ça touchait toutes les nouvelles installations.
- **Retrouver ses amis Steam** fonctionne enfin : la recherche existait côté serveur mais aucun écran ne l'appelait. Elle est maintenant dans Réglages → Réseau Torii, et on peut ajouter directement les personnes trouvées.
- L'option « visible par mes amis Steam » est désactivée, avec explication, tant qu'aucun compte Steam n'est connecté — elle n'avait aucun effet dans ce cas.
- **Torii reste maintenant en tâche de fond** quand on ferme la fenêtre, pour continuer à détecter tes parties. Ça se désactive dans les Paramètres, et « Quitter » reste disponible par clic droit sur l'icône près de l'horloge.

## 0.12.0
- **Réseau Torii** : crée un compte et vois à quoi jouent tes amis **quel que soit leur launcher** — Steam, Epic, GOG, Riot, un jeu ajouté à la main… Ce que ni Steam ni Discord ne savent faire.
- **Connexion sans mot de passe** : tu saisis ton adresse, tu reçois un code à 6 chiffres, et c'est tout. Rien à retenir, rien à perdre.
- **Ajouter un ami** se fait avec un code court que tu lui donnes de la main à la main. Personne ne peut te retrouver en devinant ton adresse e-mail.
- **Le partage est coupé par défaut.** Tant que tu ne l'actives pas, absolument rien de ce que tu joues ne quitte ton PC. Une pastille « Visible / Invisible » permet de disparaître en un clic, et le clic droit sur un jeu suffit à ne jamais le diffuser.
- **Une seule liste d'amis**, alimentée par Steam et par Torii : la même personne n'apparaît qu'une fois, avec son avatar Steam et le jeu vu par Torii. Aucune des deux sources ne remplace l'autre — Steam sait qui est en ligne même quand Torii est fermé, Torii voit les jeux de tous les launchers.
- **Aucun historique** n'est conservé : ta présence expire au bout de 90 secondes et n'est jamais archivée.

## 0.11.0
- **« Récemment joué » enfin juste** : Torii repère les parties lancées **depuis n'importe où** — Steam, le bureau, un raccourci — et plus seulement celles démarrées depuis Torii. Un jeu apparaît en tête de liste dans les secondes qui suivent, daté de l'heure réelle à laquelle il a démarré (et non de l'instant où Torii s'en aperçoit).
- **Plus léger pendant que tu joues** : la surveillance des parties consomme désormais environ 140 fois moins qu'avant. Concrètement, elle est invisible pour les performances en jeu.
- Un jeu déjà en cours au démarrage de Torii est daté correctement, au lieu de remonter en tête à chaque ouverture de l'application.

## 0.10.0
- **Ajout à la wishlist Steam réparé** : ajouter un jeu depuis la Boutique le pousse enfin sur ta vraie wishlist Steam. L'API que Torii utilisait a été retirée par Valve et refusait chaque ajout sans rien dire ; le message de confirmation précise désormais si Steam a bien suivi.
- **Jaquettes manquantes dans la wishlist** : plus de la moitié des jeux (nouveautés, jeux pas encore sortis) n'ont pas de jaquette sur le CDN Steam et s'affichaient en dégradé. Torii bascule maintenant sur une jaquette de secours.
- **Affichage uniformisé** : les jeux de la wishlist ont la même carte que la bibliothèque et la Boutique (même taille, même titre incrusté, même survol).
- **Revendeurs masqués respectés partout** : un revendeur masqué n'était écarté que sur la fiche d'un jeu — il revenait comme meilleur prix dans la vitrine, la recherche et la wishlist. C'est corrigé.
- **Démarrage instantané** : ta bibliothèque s'affiche immédiatement au lancement, sans attendre la synchronisation des comptes, puis se met à jour toute seule.
- **Identifiants protégés** : les jetons de connexion de tes comptes (Steam, GOG, Epic) sont désormais chiffrés sur le disque par Windows. La conversion est automatique au premier démarrage, tes comptes restent connectés.
- **Ajouter un jeu à la main, sans taper de chemin** : « Parcourir… » ouvre l'explorateur Windows pour choisir l'exécutable, le dossier et la jaquette (une image de ton disque fait l'affaire). Le titre et le dossier sont devinés à partir du fichier choisi.
- **Modifier un jeu ajouté à la main** : titre, exécutable, dossier et jaquette se corrigent après coup, depuis sa fiche ou par clic droit. Favori et masquage sont conservés.
- **Correctif** : sur la fiche d'un jeu ajouté à la main, le bouton « Désinstaller » ne faisait rien. Il devient « Retirer de la bibliothèque » et fonctionne.
- **Retour depuis le comparatif de prix** : consulter les prix d'un jeu de ta bibliothèque puis revenir en arrière te ramène à la fiche du jeu, au lieu de te laisser sur la vitrine de la Boutique.
- **Correctif d'affichage** : la barre de défilement de la bibliothèque restait visible — et utilisable — derrière la fiche d'un jeu ou les Paramètres.
- **Alertes de prix** : correction d'un suivi qui pouvait confondre plusieurs jeux ajoutés depuis la Boutique.

## 0.9.9
- **Wishlist universelle** : ajoute n'importe quel jeu à ta wishlist depuis la Boutique (bouton ♥ sur la fiche et sur les cartes). Si le jeu existe sur Steam, il est aussi ajouté à ta wishlist Steam. Un petit message confirme l'ajout.
- **Alertes de prix** : elles suivent désormais toute ta wishlist (Steam + jeux ajoutés dans Torii).
- **Instant Gaming** : les offres en rupture de stock sont signalées (« Rupture de stock ») et ne sont plus proposées comme meilleur prix.
- **Écran de démarrage** pendant le chargement de la bibliothèque.
- **Correctifs zone de notification** : plus d'instance « fantôme » qui reste dans le tray, la relance rouvre bien la fenêtre existante, et le démarrage ne fait plus clignoter la fenêtre.
- Retrait de la catégorie « Récents » et du bouton grille/liste (l'affichage par défaut se règle dans les Paramètres).

## 0.9.8
- **Correctif** : quand Torii reste actif en arrière-plan (option « fermer dans la zone de notification »), le relancer ramène désormais la fenêtre existante au premier plan au lieu d'ouvrir une seconde instance qui empêchait l'ouverture.

## 0.9.7
- **Paramètres repensés** : une vraie fenêtre de paramètres avec navigation par catégories (Généraux, Jeux masqués, Revendeurs masqués, Comptes & launchers, À propos). La gestion des connexions de launchers y est intégrée.
- **Lancer Torii au démarrage de Windows** (option).
- **Zone de notification** : Torii peut démarrer minimisé et/ou se réduire dans la zone de notification à la fermeture au lieu de quitter.
- **Revenir à la fermeture d'un jeu** (option) : Torii se minimise pendant la partie puis rouvre la fiche du jeu quand tu le fermes.
- **Nouveaux réglages** : mode au démarrage (Bureau/Salon), filtre/tri/affichage par défaut, densité de la bibliothèque, thème (clair/sombre/système), réduire les animations.
- **À propos & maintenance** : numéro de version, vérification manuelle des mises à jour, bouton pour vider le cache.
- **Boutique** : possibilité de masquer les revendeurs de ton choix dans le comparatif de prix (liste gérable depuis les Paramètres), et flèches de défilement sur la galerie de captures.
- **Navigation** : le bouton « précédent » de la souris revient en arrière dans l'application.
- **Battle.net** : « Désinstaller » ouvre désormais le client sur la page du jeu au lieu de l'explorateur de fichiers.
- Retrait de la catégorie « Récents » de la barre latérale.

## 0.9.6
- **Battle.net** : « Jouer » et « Installer » fonctionnent désormais même quand le client Battle.net est déjà ouvert (avant, rien ne se passait). « Jouer » lance directement le jeu.

## 0.9.5
- **Installer un jeu depuis Torii** : pour un jeu possédé mais non installé, le bouton devient « Installer » et lance l'installation via le launcher (sans compter ça comme une partie jouée).
- **Correction du lancement/installation Epic** des jeux non installés (ex. Just Cause 4).
- **Détection des jeux EA installés** (l'app EA), pour un vrai « Jouer / Installer » comme les autres launchers.
- **Boutique** : bouton « Au hasard » pour afficher une sélection de jeux au hasard.
- **Fiche d'un jeu** : flèches pour faire défiler la galerie de captures d'écran.

## 0.9.4
- **Succès Steam sur la fiche d'un jeu** : tes vrais succès (icône, description, date de déblocage) avec la progression réelle et un aperçu repliable.
- **Joueurs en ce moment** : le nombre de joueurs en direct sur les jeux Steam, dans les stats de la fiche.
- **Vrais logos des launchers** : Epic, Ubisoft, Battle.net et Riot affichent désormais leur logo officiel.
- **Fiche d'un jeu** : bouton d'options remis à la bonne taille, nouvel accès « Ouvrir l'emplacement du fichier », et les menus Jouer / Options ne restent plus ouverts en même temps.
- **Boutique** : un bouton « Au hasard » pour piocher une sélection de jeux à découvrir.

## 0.9.3
- **Barre latérale repensée** : navigation plus nette, icônes officielles des launchers, et un élément sélectionné bien plus lisible.
- **Amis** déplacé dans la barre du haut, avec une pastille indiquant le nombre d'amis en ligne.
- Nouveau clic droit **« Ouvrir l'emplacement du fichier »** sur un jeu installé, pour ouvrir son dossier dans l'explorateur.
- Correction : certains jeux **Epic désinstallés apparaissaient encore comme installés** (ex. Palia) — ils sont désormais correctement détectés.
- L'**icône de profil** en haut affiche maintenant ta vraie identité Steam (pseudo et avatar).
- Nettoyage de l'interface : la fausse barre de stockage a été retirée ; le bouton en bas de la barre indique désormais **« Connecter un launcher »** ou **« Gérer les connexions »** selon l'état de tes comptes.
- Réduction des **faux positifs antivirus** (Windows Defender).

## 0.9.2
- Nouvelle section **Wishlist** : ta liste de souhaits Steam avec, pour chaque jeu, le meilleur prix du moment, la remise et le plus bas prix historique — pour repérer d'un coup d'œil ce qui est en promo.
- Correction de la **liste d'amis Steam** qui restait vide pour les comptes ayant une URL personnalisée.
- Boutique : **flèches de navigation** (et clavier) dans la visionneuse de captures d'écran.
- Nouveau bouton **« Voir dans la boutique »** sur la fiche d'un jeu, pour comparer ses prix en un clic.

## 0.9.1
- Correction de la **liste d'amis Steam vide** chez certains utilisateurs : la session communautaire est désormais régénérée automatiquement (comme la bibliothèque), et la connexion Steam génère un cookie propre même en présence d'une ancienne session héritée d'une version antérieure. Si ta liste d'amis n'apparaissait pas, reconnecte ton compte Steam une fois.

## 0.9.0
- Nouvelle section **En commun** : retrouve tous les jeux que tu partages avec tes amis Steam, avec un filtre multi-amis pour voir ce que vous possédez tous et jouer ensemble.
- Sur chaque fiche de jeu : les **amis qui possèdent aussi le jeu** (cliquables vers leur profil Steam) et, pour les jeux du partage familial, le **nombre de copies disponibles dans la famille**.
- Correction de la **désinstallation des jeux Epic** : Epic s'ouvre désormais directement sur le bon jeu.
- Nouvelles icônes plus reconnaissables pour Riot, Ubisoft Connect et Battle.net.

## 0.8.0
- Nouvelle **Boutique** : découvre des jeux à acheter et compare les prix sur toutes les boutiques PC (Steam, GOG, Epic, Humble, Fanatical…) en euros, avec le plus bas prix historique et un lien d'achat direct. Recherche avec suggestions instantanées. Les prix Instant Gaming sont aussi affichés sur la fiche produit.
- Nouveau panneau **Amis** : retrouve tes amis Steam au même endroit, vois qui est en ligne et à quoi il joue, avec un rafraîchissement en direct.

## 0.7.0
- Dernière session enregistrée au lancement depuis Torii : les jeux sans statistiques (Riot, EA, Battle.net…) affichent désormais leur dernière date de jeu et remontent dans « Récemment joué ».

## 0.6.1
- Fiche de jeu : correction du bandeau de statistiques qui sortait de l'écran quand il y avait des captures, et zone « À propos » élargie.

## 0.6.0
- Métadonnées enrichies via IGDB pour tous les jeux : description, captures d'écran, studio, année et jaquette de secours — y compris pour les jeux hors Steam (Fortnite, Valorant, Battle.net…) qui n'avaient rien jusqu'ici.

## 0.5.0
- Genres via IGDB : le filtre par catégorie fonctionne désormais pour toute la bibliothèque, y compris les jeux hors Steam (Fortnite, Valorant, WoW…).

## 0.4.0
- Bannière de mise à jour repensée (affichage corrigé : boutons pleine largeur, notes lisibles).
- Notes de version enrichies (vrai changelog par version).

## 0.3.0
- Filtre par catégorie : filtre les jeux par genre, combinable avec les plateformes et la recherche.

## 0.2.0
- Menu contextuel (clic droit) sur les jeux : jouer, favori, masquer, désinstaller.
- Ajout manuel d'un jeu (titre, exécutable, jaquette).
- Mises à jour automatiques de l'application.
