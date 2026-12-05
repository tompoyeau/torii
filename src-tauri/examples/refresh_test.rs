//! Valide la chaîne d'auth Steam sur la vraie installation, sans rien y écrire : jeton des
//! cookies stockés, cookies régénérés par le refresh token, puis bibliothèque, wishlist et
//! amis. N'affiche aucun secret. `cargo run --example refresh_test`

use torii_lib::accounts::{secrets, steam};

fn main() {
    let appdata = std::env::var("APPDATA").expect("APPDATA introuvable");
    let dir = std::path::Path::new(&appdata).join("fr.torii-app.torii");
    let creds = secrets::load(&dir);
    let steam_id = creds.steam_id.clone().expect("aucun steamId — connecte Steam dans l'app");
    let rt = creds.steam_refresh_token.clone().unwrap_or_default();

    let jeton = |nom: &str, cookie: Option<&str>| {
        let t = cookie.and_then(steam::session_access_token);
        println!("{nom:<28} cookie {:<5} jeton {}", cookie.is_some(), t.is_some());
        t
    };
    let stocke_magasin = jeton("magasin stocké", creds.steam_login_secure.as_deref());
    let stocke_communaute = jeton("communauté stockée", creds.steam_community.as_deref());
    let magasin = steam::refresh_store_cookie(&rt, &steam_id);
    let regen_magasin = jeton("magasin régénéré", magasin.as_deref());
    let communaute = steam::refresh_web_cookie(&rt, &steam_id);
    let regen_communaute = jeton("communauté régénérée", communaute.as_deref());

    let Some(token) = stocke_magasin.or(stocke_communaute).or(regen_magasin).or(regen_communaute)
    else {
        println!("\n❌ Aucun jeton : reconnecter Steam dans l'app.");
        return;
    };
    let lib = steam::library_with_token(&steam_id, &token);
    println!(
        "\nBibliothèque : {} jeux, {} « App <id> », {} de la famille, {} avec temps de jeu",
        lib.len(),
        lib.iter().filter(|g| g.title.starts_with("App ")).count(),
        lib.iter().filter(|g| g.family_shared).count(),
        lib.iter().filter(|g| g.playtime_minutes.is_some()).count()
    );
    println!("Possédés seuls : {}", steam::owned_with_token(&steam_id, &token).len());
    println!("Wishlist : {} jeux", steam::wishlist(&steam_id, &token).map_or(0, |w| w.len()));
    if let Some(c) = communaute.as_deref().or(creds.steam_community.as_deref()) {
        println!("Amis : {}", steam::friends(&steam_id, c).len());
    }
}
