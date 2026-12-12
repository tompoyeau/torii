use serde::{Deserialize, Serialize};

/// Jeu détecté par un scanner de plateforme, envoyé tel quel au frontend.
/// Sérialisé en camelCase pour coller au type TypeScript `GameDto`.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameDto {
    /// Identifiant unique préfixé par la plateforme, ex: "steam:440".
    pub id: String,
    pub title: String,
    /// Titre de repli faute de mieux (le nom du dossier d'un jeu du nouveau launcher Epic) :
    /// le compte en ligne le remplace dans `merge_owned`. Interne au scan, jamais envoyé au front.
    #[serde(skip)]
    pub provisional_title: bool,
    /// "steam" | "epic" | "gog" | "manual"
    pub platform: String,
    #[serde(default = "yes")]
    pub installed: bool,
    /// Présent dans la bibliothèque du compte (installé ou non).
    #[serde(default)]
    pub owned: bool,
    /// Jeu accessible via le partage familial Steam (possédé par un proche).
    #[serde(default)]
    pub family_shared: bool,
    /// SteamIDs des membres du groupe familial qui possèdent ce jeu (= nombre de
    /// copies dans la famille). Vide hors partage familial Steam.
    #[serde(default)]
    pub family_owners: Vec<String>,
    /// Temps de jeu total en minutes (compte Steam), si connu.
    #[serde(default)]
    pub playtime_minutes: Option<u32>,
    /// Taille sur disque en Go (base 1024³).
    #[serde(default)]
    pub size_gb: f64,
    #[serde(default)]
    pub install_dir: Option<String>,
    /// Jaquette portrait (grille) si disponible localement / via CDN.
    #[serde(default)]
    pub cover_url: Option<String>,
    /// Visuel paysage (hero, bannière de la fiche).
    #[serde(default)]
    pub hero_url: Option<String>,
    /// Cible de lancement : appid Steam, AppName Epic, chemin d'exécutable…
    pub launch_target: String,
    /// Arguments passés à la cible d'un jeu hors launcher (`-windowed`, la ROM d'un
    /// émulateur…). Absent partout ailleurs, et alors omis du JSON.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub launch_args: Option<String>,
    /// Horodatage Unix de la dernière partie, si connu.
    #[serde(default)]
    pub last_played: Option<i64>,
    // --- Métadonnées enrichies (fournisseur en ligne) ---
    #[serde(default)]
    pub genre: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub developer: Option<String>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub screenshots: Vec<String>,
    /// Type Steam ("game", "dlc", "music", "video", "demo"…) pour filtrer les non-jeux.
    #[serde(default)]
    pub app_type: Option<String>,
    /// Masqué par l'utilisateur (liste d'exclusion) : caché des vues normales.
    #[serde(default)]
    pub hidden: bool,
    /// Épinglé par l'utilisateur (filtre « Favoris »).
    #[serde(default)]
    pub favorite: bool,
}

impl GameDto {
    /// Un jeu Xbox auquel on a accès sans que rien ne dise qu'il a été acheté (Game Pass,
    /// jeu gratuit, achat non signalé) : il est dans la bibliothèque, mais pas à soi.
    pub fn acces_xbox(&self) -> bool {
        self.platform == "xbox" && !self.owned
    }

    pub fn bytes_to_gb(bytes: u64) -> f64 {
        (bytes as f64 / 1024.0_f64.powi(3) * 10.0).round() / 10.0
    }
}

/// Métadonnées récupérées en ligne et mises en cache sur disque.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameMeta {
    /// Nom officiel (résout les titres provisoires « App <id> » des jeux possédés).
    pub name: Option<String>,
    pub genre: Option<String>,
    pub description: Option<String>,
    pub developer: Option<String>,
    pub year: Option<i32>,
    pub cover_url: Option<String>,
    pub hero_url: Option<String>,
    #[serde(default)]
    pub screenshots: Vec<String>,
    #[serde(default)]
    pub app_type: Option<String>,
    /// Taille de téléchargement en Go (jeux possédés non installés ; GOG).
    #[serde(default)]
    pub size_gb: Option<f64>,
    /// Ces métadonnées viennent d'une source interrogée **en français** ET identifiée de
    /// façon certaine (appid Steam, id produit GOG).
    ///
    /// 🔑 C'est ce qui autorise le front à remplacer la description d'IGDB, qui n'existe
    /// qu'en anglais. Faux pour le repli « recherche Steam par titre » : ce rapprochement
    /// peut se tromper de jeu, et écraser une bonne description anglaise par la mauvaise
    /// description française serait un net recul.
    #[serde(default)]
    pub localized: bool,
    /// Horodatage Unix de la récupération (cache de `metadata::enrich_one`). 0 = entrée
    /// d'avant l'expiration du cache, considérée comme périmée.
    #[serde(default)]
    pub fetched_at: u64,
}

fn yes() -> bool {
    true
}
