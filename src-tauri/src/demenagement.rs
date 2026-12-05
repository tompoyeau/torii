//! Déménagement des données après le changement d'identifiant de l'application.
//!
//! Jusqu'à la 0.30, Torii s'appelait `com.tompo.ludo` pour Windows : c'est le nom des
//! dossiers de données (`%APPDATA%\com.tompo.ludo` pour les réglages et les identifiants,
//! `%LOCALAPPDATA%\com.tompo.ludo` pour le profil WebView2 et ses connexions aux
//! launchers). L'identifiant est devenu `fr.torii-app.torii` ; sans déménagement, une mise
//! à jour repartirait de zéro — déconnectée de tout.
//!
//! 🔑 Le déménagement a lieu au démarrage, AVANT que Tauri ne crée la moindre fenêtre :
//! après, la WebView aurait déjà ouvert (et créé vide) le nouveau dossier.
//!
//! Le chiffrement des identifiants (DPAPI) ne dépend pas de l'identifiant : un fichier
//! déplacé se relit tel quel.

use std::path::{Path, PathBuf};
use std::time::Duration;

/// Identifiant d'avant le changement, pour cet identifiant-ci. La variante d'essai
/// (`….essai`) avait la sienne ; on garde le suffixe pour ne jamais mélanger les deux.
fn ancien_identifiant(identifiant: &str) -> Option<String> {
    identifiant
        .strip_prefix("fr.torii-app.torii")
        .map(|suffixe| format!("com.tompo.ludo{suffixe}"))
}

/// Ce qu'il faut faire d'un dossier, d'après ce qui existe déjà.
#[derive(Debug, PartialEq)]
enum Plan {
    /// Rien à déplacer : pas d'ancien dossier, ou le nouveau existe déjà (déménagement
    /// fait, ou nouvelle installation qui a déjà servi). On ne touche jamais à un dossier
    /// nouveau existant : écraser des données plus récentes serait pire que d'en perdre
    /// d'anciennes.
    Rien,
    Deplacer,
}

fn plan(ancien: &Path, nouveau: &Path) -> Plan {
    if nouveau.exists() || !ancien.is_dir() {
        Plan::Rien
    } else {
        Plan::Deplacer
    }
}

/// Renomme, en réessayant : juste après une mise à jour, les processus WebView2 de
/// l'ancienne version peuvent tenir le profil ouvert encore une ou deux secondes.
fn renommer(ancien: &Path, nouveau: &Path) -> std::io::Result<()> {
    let mut essai = 0;
    loop {
        match std::fs::rename(ancien, nouveau) {
            Ok(()) => return Ok(()),
            Err(e) if essai >= 15 => return Err(e),
            Err(_) => {
                essai += 1;
                std::thread::sleep(Duration::from_millis(200));
            }
        }
    }
}

/// Copie récursive, en dernier recours pour les réglages (quelques Mo). L'ancien
/// dossier reste en place : il ne coûte que de la place.
fn copier(source: &Path, cible: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(cible)?;
    for entree in std::fs::read_dir(source)? {
        let entree = entree?;
        let chemin = entree.path();
        let destination = cible.join(entree.file_name());
        if entree.file_type()?.is_dir() {
            copier(&chemin, &destination)?;
        } else {
            std::fs::copy(&chemin, &destination)?;
        }
    }
    Ok(())
}

/// Déplace un dossier de données. Renvoie la ligne à écrire au journal, s'il s'est passé
/// quelque chose.
fn demenager_dossier(racine: &Path, ancien_id: &str, id: &str, copie_permise: bool) -> Option<String> {
    let ancien = racine.join(ancien_id);
    let nouveau = racine.join(id);
    if plan(&ancien, &nouveau) == Plan::Rien {
        return None;
    }
    match renommer(&ancien, &nouveau) {
        Ok(()) => Some(format!("INFO|{} déplacé vers {}", ancien.display(), nouveau.display())),
        Err(e) if copie_permise => match copier(&ancien, &nouveau) {
            Ok(()) => Some(format!("INFO|{} copié vers {} (renommage impossible : {e})", ancien.display(), nouveau.display())),
            Err(e2) => {
                // Copie partielle : on la retire, sinon le prochain démarrage la prendrait
                // pour un déménagement réussi.
                let _ = std::fs::remove_dir_all(&nouveau);
                Some(format!("ERREUR|déménagement de {} impossible : {e} ; {e2}", ancien.display()))
            }
        },
        // Le profil WebView2 (centaines de Mo) ne se copie pas au démarrage : on perd
        // seulement les connexions web aux launchers, qui se refont.
        Err(e) => Some(format!("ERREUR|déménagement de {} impossible : {e}", ancien.display())),
    }
}

/// Déménage les deux dossiers de données si besoin. À appeler avant `tauri::Builder`.
pub fn demenager(identifiant: &str) {
    let Some(ancien_id) = ancien_identifiant(identifiant) else {
        return;
    };
    let racine = |var: &str| std::env::var_os(var).map(PathBuf::from);
    let Some(roaming) = racine("APPDATA") else {
        return;
    };

    let mut lignes = Vec::new();
    lignes.extend(demenager_dossier(&roaming, &ancien_id, identifiant, true));
    if let Some(local) = racine("LOCALAPPDATA") {
        lignes.extend(demenager_dossier(&local, &ancien_id, identifiant, false));
    }

    let config = roaming.join(identifiant);
    for ligne in lignes {
        let (niveau, message) = ligne.split_once('|').unwrap_or(("INFO", &ligne));
        crate::journal::write(&config, niveau, message);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ancien_identifiant_garde_la_variante() {
        assert_eq!(ancien_identifiant("fr.torii-app.torii").as_deref(), Some("com.tompo.ludo"));
        assert_eq!(
            ancien_identifiant("fr.torii-app.torii.essai").as_deref(),
            Some("com.tompo.ludo.essai")
        );
        assert_eq!(ancien_identifiant("com.autre.appli"), None);
    }

    fn dossier_temporaire(nom: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("torii-demenagement-{nom}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn deplace_l_ancien_dossier() {
        let racine = dossier_temporaire("deplace");
        std::fs::create_dir_all(racine.join("com.tompo.ludo/logs")).unwrap();
        std::fs::write(racine.join("com.tompo.ludo/social_prefs.json"), "{}").unwrap();

        assert!(demenager_dossier(&racine, "com.tompo.ludo", "fr.torii-app.torii", true).is_some());
        assert!(racine.join("fr.torii-app.torii/social_prefs.json").is_file());
        assert!(racine.join("fr.torii-app.torii/logs").is_dir());
        assert!(!racine.join("com.tompo.ludo").exists());
        // Deuxième démarrage : plus rien à faire.
        assert!(demenager_dossier(&racine, "com.tompo.ludo", "fr.torii-app.torii", true).is_none());
        let _ = std::fs::remove_dir_all(&racine);
    }

    /// Un nouveau dossier existant n'est jamais écrasé par l'ancien.
    #[test]
    fn ne_touche_pas_un_nouveau_dossier_existant() {
        let racine = dossier_temporaire("existant");
        std::fs::create_dir_all(racine.join("com.tompo.ludo")).unwrap();
        std::fs::create_dir_all(racine.join("fr.torii-app.torii")).unwrap();
        std::fs::write(racine.join("fr.torii-app.torii/a.json"), "neuf").unwrap();

        assert!(demenager_dossier(&racine, "com.tompo.ludo", "fr.torii-app.torii", true).is_none());
        assert_eq!(std::fs::read_to_string(racine.join("fr.torii-app.torii/a.json")).unwrap(), "neuf");
        assert!(racine.join("com.tompo.ludo").exists());
        let _ = std::fs::remove_dir_all(&racine);
    }

    #[test]
    fn copie_recursive() {
        let racine = dossier_temporaire("copie");
        std::fs::create_dir_all(racine.join("a/b")).unwrap();
        std::fs::write(racine.join("a/b/c.txt"), "x").unwrap();
        copier(&racine.join("a"), &racine.join("z")).unwrap();
        assert_eq!(std::fs::read_to_string(racine.join("z/b/c.txt")).unwrap(), "x");
        let _ = std::fs::remove_dir_all(&racine);
    }
}
