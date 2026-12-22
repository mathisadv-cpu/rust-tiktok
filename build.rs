fn main() {
    println!("cargo:rerun-if-changed=assets/icon.ico");
    println!("cargo:rerun-if-env-changed=TTR_TEST");
    println!("cargo:rerun-if-env-changed=TTR_UPDATE_URL");
    let mut res = winresource::WindowsResource::new();
    // Tao charge l'icône de la fenêtre depuis cette même ressource (ordinal 1).
    res.set_icon_with_id("assets/icon.ico", "1");
    res.set("ProductName", "TikTok Rust");
    res.set("FileDescription", "TikTok Rust");
    res.compile().expect("échec de la compilation des ressources Windows");
}
