//! Ce qui vaut pour tous les jeux **hors launcher**, ajoutés à la main ([`super::manual`]) ou
//! détectés ([`super::detected`]) : leur état « installé ».
//!
//! 🔑 POSSÉDÉ N'EST PAS INSTALLÉ. Un jeu de launcher désinstallé reste dans la bibliothèque,
//! puisque le compte dit qu'on l'a. Un jeu hors launcher n'a pas de compte pour s'en souvenir :
//! Torii est seul à le savoir. Il reste donc lui aussi, « Pas installé », quand son exécutable
//! disparaît, et redevient installé dès qu'il revient (même chemin, nouveau disque branché) ou
//! qu'on le localise ailleurs. Seul « l'oublier » le retire pour de bon.
//!
//! Deux choses font un jeu installé, et il les faut toutes les deux :
//! - **la cible existe** sur ce PC (une adresse `steam://…` ne se vérifie pas : elle compte
//!   pour présente). Relu à chaque composition de la bibliothèque, jamais enregistré ;
//! - **personne ne l'a marqué désinstallé** : le champ `installed` du fichier, qui ne retient
//!   plus que ça. Un dossier laissé derrière par un désinstalleur ne doit pas suffire à
//!   ramener un jeu qu'on a dit parti. Le marquage tombe quand on localise le jeu, ou quand
//!   on y joue (cf. [`remis_en_service`]).

use super::{detected, manual};
use crate::models::GameDto;
use std::path::Path;

/// Le jeu est-il là, sur ce PC ? Cf. l'en-tête du module.
pub fn installe(game: &GameDto) -> bool {
    game.installed && cible_presente(&game.launch_target)
}

/// La cible mène-t-elle quelque part ? Un fichier introuvable (exécutable désinstallé, disque
/// débranché) ou une cible vide (jeu ajouté sans exécutable) : non.
fn cible_presente(cible: &str) -> bool {
    let cible = cible.trim();
    !cible.is_empty() && (manual::est_une_adresse(cible) || Path::new(cible).is_file())
}

/// Les jeux tels que la bibliothèque les montre : l'état installé relu sur le disque, et
/// possédés (Torii est seul à le savoir, mais il le sait). Ce que rendent les commandes qui
/// les modifient, pour que l'interface n'affiche pas l'état brut du fichier.
pub fn montres(games: Vec<GameDto>) -> Vec<GameDto> {
    games.into_iter().map(montre).collect()
}

/// Cf. [`montres`].
pub fn montre(mut game: GameDto) -> GameDto {
    game.installed = installe(&game);
    game.owned = true;
    game
}

/// Le jeu, quel que soit le fichier où il vit, modifié par `apply`. `None` s'il n'existe pas.
fn modifier(dir: &Path, id: &str, apply: impl FnOnce(&mut GameDto)) -> Option<GameDto> {
    if id.starts_with("detected:") {
        detected::refine(dir, id, apply)
    } else {
        manual::refine(dir, id, apply)
    }
}

fn introuvable(id: &str) -> String {
    if crate::locale::en() {
        format!("Game not found: {id}")
    } else {
        format!("Jeu introuvable : {id}")
    }
}

/// « Marquer comme désinstallé » : le jeu reste dans la bibliothèque, « Pas installé ».
/// Renvoie le jeu tel que la bibliothèque le montre désormais.
pub fn marquer_desinstalle(dir: &Path, id: &str) -> Result<GameDto, String> {
    modifier(dir, id, |g| g.installed = false).map(montre).ok_or_else(|| introuvable(id))
}

/// « Localiser le jeu… » : la nouvelle cible remplace l'ancienne, et le jeu redevient installé.
///
/// Le fichier est lu comme à l'ajout (un raccourci donne sa vraie cible et ses arguments), mais
/// le jeu garde son titre, sa fiche et son id. Les arguments d'avant restent quand le fichier
/// choisi n'en apporte pas : un émulateur déplacé lance toujours la même ROM.
pub fn localiser(dir: &Path, id: &str, chemin: &str) -> Result<GameDto, String> {
    let vu = manual::inspecter(chemin)?;
    modifier(dir, id, |g| {
        g.install_dir = manual::dossier_du_jeu(&vu.launch_target, &g.title).or(vu.install_dir);
        g.launch_target = vu.launch_target;
        if vu.launch_args.is_some() {
            g.launch_args = vu.launch_args;
        }
        g.installed = true;
    })
    .map(montre)
    .ok_or_else(|| introuvable(id))
}

/// Une partie de ce jeu vient de démarrer : s'il était marqué désinstallé, il ne l'est plus.
/// Renvoie `true` si quelque chose a changé (la bibliothèque est alors à recomposer).
pub fn remis_en_service(dir: &Path, id: &str) -> bool {
    if !id.starts_with("detected:") && !id.starts_with("manual:") {
        return false;
    }
    let marque = manual::scan(dir)
        .into_iter()
        .chain(detected::scan(dir))
        .any(|g| g.id == id && !g.installed);
    marque && modifier(dir, id, |g| g.installed = true).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn bac(nom: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("torii-hors-launcher-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn ajout(titre: &str, cible: &str) -> manual::ManualInput {
        manual::ManualInput {
            title: titre.into(),
            launch_target: cible.into(),
            launch_args: None,
            install_dir: None,
            cover_url: None,
            fiche: None,
        }
    }

    #[test]
    fn un_executable_disparu_rend_le_jeu_non_installe_sans_l_oublier() {
        let dir = bac("disparu");
        let exe = dir.join("jeu.exe");
        fs::write(&exe, b"MZ").unwrap();
        manual::add(&dir, ajout("Mon Jeu", &exe.to_string_lossy())).unwrap();
        assert!(installe(&manual::scan(&dir)[0]));

        fs::remove_file(&exe).unwrap();
        let jeux = manual::scan(&dir);
        assert_eq!(jeux.len(), 1, "le jeu reste dans la bibliothèque");
        assert!(!installe(&jeux[0]));

        // L'exécutable revient (disque rebranché) : installé de nouveau, sans rien faire.
        fs::write(&exe, b"MZ").unwrap();
        assert!(installe(&manual::scan(&dir)[0]));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn marquer_desinstalle_tient_jusqu_a_la_prochaine_partie() {
        let dir = bac("marque");
        let exe = dir.join("jeu.exe");
        fs::write(&exe, b"MZ").unwrap();
        manual::add(&dir, ajout("Mon Jeu", &exe.to_string_lossy())).unwrap();
        let id = manual::scan(&dir)[0].id.clone();

        let jeu = marquer_desinstalle(&dir, &id).unwrap();
        assert!(!jeu.installed, "le fichier est encore là, mais on a dit qu'il était parti");
        assert!(!installe(&manual::scan(&dir)[0]));

        assert!(remis_en_service(&dir, &id));
        assert!(installe(&manual::scan(&dir)[0]));
        assert!(!remis_en_service(&dir, &id), "rien à changer une seconde fois");
        assert!(!remis_en_service(&dir, "steam:620"));
        assert!(marquer_desinstalle(&dir, "manual:inconnu").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn localiser_donne_une_nouvelle_cible_et_garde_le_reste() {
        let dir = bac("localiser");
        manual::add(&dir, ajout("Red Dead Redemption 2", "")).unwrap();
        let id = manual::scan(&dir)[0].id.clone();
        assert!(!installe(&manual::scan(&dir)[0]), "ajouté sans exécutable : pas installé");

        let jeu_dir = dir.join("Red Dead Redemption 2");
        fs::create_dir_all(&jeu_dir).unwrap();
        let exe = jeu_dir.join("RDR2.exe");
        fs::write(&exe, b"MZ").unwrap();

        let jeu = localiser(&dir, &id, &exe.to_string_lossy()).unwrap();
        assert!(jeu.installed);
        assert_eq!(jeu.id, id);
        assert_eq!(jeu.title, "Red Dead Redemption 2");
        assert_eq!(jeu.launch_target, exe.to_string_lossy());
        assert_eq!(jeu.install_dir.as_deref(), Some(&*jeu_dir.to_string_lossy()));

        assert!(localiser(&dir, &id, r"Z:\nulle\part.exe").is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
