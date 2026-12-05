//! Les jeux hors launcher suivent le compte Torii : ceux qu'on a ajoutés à la main ou que Torii a
//! repérés, retrouvés après une réinstallation de Windows ou sur un autre PC.
//!
//! Les fichiers locaux (`manual_games.json`, `detected_games.json`) restent ce que lit la
//! bibliothèque ; ce module les tient alignés sur la liste du compte (`server/src/horsLauncher.js`).
//!
//! 🔑 FUSION À TROIS, comme la wishlist (`wishlist_compte`). On retient la liste sur laquelle ce PC
//! et le compte étaient d'accord à la dernière synchronisation (`hors_launcher_compte.json`, la
//! « base »). Comparé à elle, ce qui manque d'un côté y a été retiré, ce qui y est en plus y a été
//! ajouté, et un jeu qui diffère n'a changé que du côté qui ne ressemble plus à la base. Sans base
//! (premier passage de ce PC sur ce compte), les deux listes s'additionnent.
//!
//! 🔑 CE QUI EST À CE PC N'EN SORT PAS POUR ÉCRASER UN AUTRE. Le chemin de l'exécutable, ses
//! arguments et le dossier du jeu voyagent avec le jeu : un PC qui le découvre sur le compte le
//! reçoit avec, et le retrouve installé si le disque est le même (Windows réinstallé, disque de
//! jeux intact). Mais ils ne comptent pas pour dire si un jeu a changé, et ne remplacent jamais
//! ceux d'un jeu déjà là : deux PC rangent le même jeu à deux endroits sans se le disputer.
//! L'état installé et le marquage « désinstallé » ne voyagent pas du tout.
//!
//! Sans session Torii, rien de tout cela ne se fait : les jeux restent sur l'appareil.

use crate::models::GameDto;
use crate::platforms::{detected, manual};
use crate::social;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Un jeu hors launcher tel que le compte le garde (cf. `normaliserJeux` côté serveur, dont il
/// reprend les bornes : sans elles, un texte tronqué là-bas passerait ici pour un changement).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
struct JeuSauve {
    id: String,
    title: String,
    #[serde(default)]
    launch_target: String,
    #[serde(default)]
    launch_args: Option<String>,
    #[serde(default)]
    install_dir: Option<String>,
    #[serde(default)]
    cover_url: Option<String>,
    #[serde(default)]
    hero_url: Option<String>,
    #[serde(default)]
    genre: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    developer: Option<String>,
    #[serde(default)]
    year: Option<i32>,
    #[serde(default)]
    screenshots: Vec<String>,
}

/// Mêmes bornes que le serveur.
const MAX_TITRE: usize = 300;
const MAX_CHEMIN: usize = 1_000;
const MAX_COURT: usize = 200;
const MAX_DESCRIPTION: usize = 4_000;
const MAX_CAPTURES: usize = 20;

fn borne(s: &str, max: usize) -> String {
    s.trim().chars().take(max).collect::<String>().trim_end().to_string()
}

fn borne_opt(s: Option<&str>, max: usize) -> Option<String> {
    s.map(|t| borne(t, max)).filter(|t| !t.is_empty())
}

impl JeuSauve {
    fn depuis(g: &GameDto) -> Self {
        Self {
            id: g.id.clone(),
            title: borne(&g.title, MAX_TITRE),
            launch_target: borne(&g.launch_target, MAX_CHEMIN),
            launch_args: borne_opt(g.launch_args.as_deref(), MAX_CHEMIN),
            install_dir: borne_opt(g.install_dir.as_deref(), MAX_CHEMIN),
            cover_url: borne_opt(g.cover_url.as_deref(), MAX_CHEMIN),
            hero_url: borne_opt(g.hero_url.as_deref(), MAX_CHEMIN),
            genre: borne_opt(g.genre.as_deref(), MAX_COURT),
            description: borne_opt(g.description.as_deref(), MAX_DESCRIPTION),
            developer: borne_opt(g.developer.as_deref(), MAX_COURT),
            year: g.year.filter(|y| (1950..=2100).contains(y)),
            screenshots: g
                .screenshots
                .iter()
                .map(|s| borne(s, MAX_CHEMIN))
                .filter(|s| !s.is_empty())
                .take(MAX_CAPTURES)
                .collect(),
        }
    }

    /// Ce qui dit si le jeu a changé : tout, sauf ce qui n'appartient qu'à un PC (cf. l'en-tête).
    fn contenu(&self) -> JeuSauve {
        JeuSauve { launch_target: String::new(), launch_args: None, install_dir: None, ..self.clone() }
    }

    fn meme_contenu(&self, autre: &JeuSauve) -> bool {
        self.contenu() == autre.contenu()
    }

    /// Reporte sur un jeu de ce PC la fiche venue du compte, sans toucher à son exécutable.
    fn appliquer_fiche(&self, g: &mut GameDto) {
        g.title = self.title.clone();
        g.cover_url = self.cover_url.clone();
        g.hero_url = self.hero_url.clone();
        g.genre = self.genre.clone();
        g.description = self.description.clone();
        g.developer = self.developer.clone();
        g.year = self.year;
        g.screenshots = self.screenshots.clone();
    }

    /// Un jeu que ce PC ne connaissait pas, tel que la bibliothèque le gardera.
    fn en_jeu(&self) -> GameDto {
        let mut g = GameDto {
            id: self.id.clone(),
            platform: if self.id.starts_with("detected:") { "detected" } else { "manual" }.into(),
            installed: true,
            launch_target: self.launch_target.clone(),
            launch_args: self.launch_args.clone(),
            install_dir: self.install_dir.clone(),
            ..Default::default()
        };
        self.appliquer_fiche(&mut g);
        g
    }
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct ListeCompte {
    account_id: String,
    items: Vec<JeuSauve>,
    version: i64,
}

#[derive(Deserialize, Debug)]
struct Ecriture {
    applique: bool,
}

/// La liste sur laquelle ce PC et ce compte étaient d'accord la dernière fois.
#[derive(Serialize, Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
struct Base {
    account_id: String,
    items: Vec<JeuSauve>,
}

fn fichier_base(dir: &Path) -> PathBuf {
    dir.join("hors_launcher_compte.json")
}

fn lire_base(dir: &Path) -> Option<Base> {
    serde_json::from_str(&std::fs::read_to_string(fichier_base(dir)).ok()?).ok()
}

fn ecrire_base(dir: &Path, base: &Base) {
    if let Ok(texte) = serde_json::to_string(base) {
        let _ = std::fs::write(fichier_base(dir), texte);
    }
}

/// Ce qu'une synchronisation doit faire, d'après les trois listes.
#[derive(Debug, Default, PartialEq)]
struct Plan {
    /// Ajoutés ailleurs : à ajouter ici.
    ajouter: Vec<JeuSauve>,
    /// Fiche changée ailleurs : à reporter ici.
    remplacer: Vec<JeuSauve>,
    /// Retirés (oubliés) ailleurs : à retirer ici.
    retirer: Vec<String>,
    /// La liste que le compte doit avoir après la synchronisation, triée par id.
    finale: Vec<JeuSauve>,
}

/// La fusion à trois, sans effet de bord. `base` absente = premier passage : on additionne.
fn fusion(local: &[JeuSauve], compte: &[JeuSauve], base: Option<&[JeuSauve]>) -> Plan {
    let ici: HashMap<&str, &JeuSauve> = local.iter().map(|j| (j.id.as_str(), j)).collect();
    let la_bas: HashMap<&str, &JeuSauve> = compte.iter().map(|j| (j.id.as_str(), j)).collect();
    let avant: HashMap<&str, &JeuSauve> = base.unwrap_or_default().iter().map(|j| (j.id.as_str(), j)).collect();

    let mut plan = Plan::default();
    for l in local {
        match (la_bas.get(l.id.as_str()), avant.get(l.id.as_str())) {
            // D'accord sur la fiche : le compte ne bouge pas (pas même pour le chemin de ce PC).
            (Some(c), _) if l.meme_contenu(c) => plan.finale.push((*c).clone()),
            // Inchangé ici depuis la dernière fois : c'est ailleurs qu'il a changé. Ou bien les
            // deux côtés l'ont eu chacun de leur côté (premier passage d'un PC réinstallé, dont la
            // détection n'a qu'un titre deviné) : le compte, déjà revu, l'emporte.
            (Some(c), b) if b.is_none_or(|b| l.meme_contenu(b)) => {
                plan.remplacer.push((*c).clone());
                plan.finale.push((*c).clone());
            }
            // Changé ici depuis la dernière fois (ou des deux côtés : ce PC tranche, c'est là
            // qu'on vient de le toucher).
            (Some(_), _) => plan.finale.push(l.clone()),
            // Absent du compte mais connu de la base : oublié ailleurs.
            (None, Some(_)) => plan.retirer.push(l.id.clone()),
            // Nouveau ici.
            (None, None) => plan.finale.push(l.clone()),
        }
    }
    for c in compte {
        if ici.contains_key(c.id.as_str()) {
            continue;
        }
        // Connu de la base mais plus ici : retiré sur ce PC, il quitte le compte.
        if avant.contains_key(c.id.as_str()) {
            continue;
        }
        plan.ajouter.push(c.clone());
        plan.finale.push(c.clone());
    }
    plan.finale.sort_by(|a, b| a.id.cmp(&b.id));
    plan
}

/// Les jeux hors launcher de ce PC, tels que le compte les garde.
fn locaux(dir: &Path) -> Vec<GameDto> {
    manual::scan(dir).into_iter().chain(detected::scan(dir)).collect()
}

/// Écrit ici ce que le plan demande. Renvoie `true` si quelque chose a changé.
fn appliquer(dir: &Path, plan: &Plan) -> bool {
    let mut change = false;
    let jeux = locaux(dir);
    let deposer = |g: GameDto| {
        if g.id.starts_with("detected:") {
            detected::deposer(dir, g)
        } else {
            manual::deposer(dir, g)
        }
    };
    for c in &plan.ajouter {
        change |= deposer(c.en_jeu()).is_ok();
    }
    for c in &plan.remplacer {
        let Some(mut g) = jeux.iter().find(|g| g.id == c.id).cloned() else { continue };
        c.appliquer_fiche(&mut g);
        change |= deposer(g).is_ok();
    }
    for id in &plan.retirer {
        // Un jeu détecté oublié ailleurs l'est aussi ici : sans quoi la détection le reprendrait.
        let fait = if id.starts_with("detected:") { detected::forget(dir, id) } else { manual::remove(dir, id) };
        change |= fait.is_ok();
    }
    change
}

/// Aligne les jeux hors launcher de ce PC et ceux du compte. Renvoie `true` si ceux du PC ont
/// changé : la bibliothèque est alors à recomposer.
pub fn synchroniser(dir: &Path) -> Result<bool, String> {
    if social::token(dir).is_err() {
        return Ok(false);
    }
    let mut change = false;
    // Un autre PC peut écrire entre notre lecture et notre écriture : on refait alors la fusion
    // sur la liste à jour. Trois tours suffisent largement à deux PC.
    for _ in 0..3 {
        let compte: ListeCompte = social::call(dir, "GET", "/v1/me/hors-launcher", None)?;
        let local: Vec<JeuSauve> = locaux(dir).iter().map(JeuSauve::depuis).collect();
        let base = lire_base(dir).filter(|b| b.account_id == compte.account_id).map(|b| b.items);
        let plan = fusion(&local, &compte.items, base.as_deref());
        change |= appliquer(dir, &plan);

        let mut actuelle = compte.items.clone();
        actuelle.sort_by(|a, b| a.id.cmp(&b.id));
        if plan.finale != actuelle {
            let corps = serde_json::json!({ "items": plan.finale, "version": compte.version });
            let ecrit: Ecriture = social::call(dir, "PUT", "/v1/me/hors-launcher", Some(corps))?;
            if !ecrit.applique {
                continue;
            }
        }
        ecrire_base(dir, &Base { account_id: compte.account_id, items: plan.finale });
        return Ok(change);
    }
    Ok(change)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jeu(id: &str, titre: &str) -> JeuSauve {
        JeuSauve { id: id.into(), title: titre.into(), ..Default::default() }
    }

    fn ici(id: &str, titre: &str, exe: &str) -> JeuSauve {
        JeuSauve { launch_target: exe.into(), ..jeu(id, titre) }
    }

    fn ids(v: &[JeuSauve]) -> Vec<&str> {
        v.iter().map(|j| j.id.as_str()).collect()
    }

    #[test]
    fn premier_passage_additionne() {
        let plan = fusion(&[jeu("manual:a", "A")], &[jeu("manual:b", "B")], None);
        assert_eq!(ids(&plan.ajouter), ["manual:b"]);
        assert!(plan.retirer.is_empty() && plan.remplacer.is_empty());
        assert_eq!(ids(&plan.finale), ["manual:a", "manual:b"]);
    }

    #[test]
    fn un_jeu_oublie_ailleurs_part_d_ici_et_inversement() {
        let base = [jeu("manual:a", "A"), jeu("detected:b", "B")];
        // Le compte n'a plus b : oublié sur un autre PC.
        let plan = fusion(&base, &[jeu("manual:a", "A")], Some(&base));
        assert_eq!(plan.retirer, ["detected:b"]);
        assert_eq!(ids(&plan.finale), ["manual:a"]);
        // Ce PC n'a plus b : il quitte le compte.
        let plan = fusion(&[jeu("manual:a", "A")], &base, Some(&base));
        assert!(plan.ajouter.is_empty() && plan.retirer.is_empty());
        assert_eq!(ids(&plan.finale), ["manual:a"]);
    }

    #[test]
    fn une_fiche_corrigee_ailleurs_arrive_ici_sans_toucher_a_l_exe() {
        let base = [ici("detected:rdr2", "Rdr2", r"E:\Games\RDR2\RDR2.exe")];
        let compte = [ici("detected:rdr2", "Red Dead Redemption 2", r"D:\Jeux\RDR2\RDR2.exe")];
        let plan = fusion(&base, &compte, Some(&base));
        assert_eq!(plan.remplacer, compte);
        assert_eq!(plan.finale, compte, "le compte ne bouge pas");

        // Reporter la fiche garde l'exécutable de ce PC.
        let mut g = JeuSauve::en_jeu(&base[0]);
        plan.remplacer[0].appliquer_fiche(&mut g);
        assert_eq!(g.title, "Red Dead Redemption 2");
        assert_eq!(g.launch_target, r"E:\Games\RDR2\RDR2.exe");
    }

    #[test]
    fn deux_pc_qui_rangent_le_jeu_ailleurs_ne_se_le_disputent_pas() {
        let compte = [ici("manual:hades", "Hades", r"C:\Hades\Hades.exe")];
        let local = [ici("manual:hades", "Hades", r"D:\Jeux\Hades\Hades.exe")];
        let plan = fusion(&local, &compte, Some(&local));
        assert_eq!(plan, Plan { finale: compte.to_vec(), ..Default::default() }, "rien à écrire, d'un côté comme de l'autre");
    }

    #[test]
    fn au_premier_passage_le_compte_corrige_le_titre_devine() {
        let local = [jeu("detected:rdr2", "Rdr2")];
        let compte = [jeu("detected:rdr2", "Red Dead Redemption 2")];
        let plan = fusion(&local, &compte, None);
        assert_eq!(plan.remplacer, compte);
        assert_eq!(plan.finale, compte);
    }

    #[test]
    fn une_fiche_changee_ici_part_au_compte() {
        let base = [jeu("manual:a", "A")];
        let local = [jeu("manual:a", "A — Édition complète")];
        let plan = fusion(&local, &base, Some(&base));
        assert!(plan.remplacer.is_empty());
        assert_eq!(plan.finale, local);
    }

    #[test]
    fn les_bornes_du_serveur_ne_font_pas_un_changement() {
        let long = GameDto {
            id: "manual:a".into(),
            title: "A".into(),
            description: Some("x".repeat(MAX_DESCRIPTION + 50)),
            screenshots: vec![String::new(), "  https://a/1.jpg ".into()],
            year: Some(3000),
            ..Default::default()
        };
        let j = JeuSauve::depuis(&long);
        assert_eq!(j.description.as_ref().map(|d| d.len()), Some(MAX_DESCRIPTION));
        assert_eq!(j.screenshots, ["https://a/1.jpg"]);
        assert_eq!(j.year, None);
        // Ce que le serveur rend (déjà borné) et ce PC sont d'accord : rien à faire.
        let plan = fusion(std::slice::from_ref(&j), std::slice::from_ref(&j), None);
        assert_eq!(plan, Plan { finale: vec![j], ..Default::default() });
    }

    #[test]
    fn un_jeu_du_compte_arrive_avec_son_executable() {
        let c = ici("detected:rdr2", "Red Dead Redemption 2", r"E:\Games\RDR2\RDR2.exe");
        let g = c.en_jeu();
        assert_eq!(g.platform, "detected");
        assert!(g.installed, "pas marqué désinstallé : installé si l'exécutable est là");
        assert_eq!(g.launch_target, r"E:\Games\RDR2\RDR2.exe");
        assert_eq!(jeu("manual:x", "X").en_jeu().platform, "manual");
    }
}
