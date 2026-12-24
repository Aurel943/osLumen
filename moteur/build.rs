fn main() {
    // Les bibliothèques sont rangées à côté du programme. DT_RPATH, et non RUNPATH : il vaut aussi pour celles
    // qu'elles demandent à leur tour, et pour la variante de calcul chargée au démarrage.
    println!("cargo:rustc-link-arg-bins=-Wl,--disable-new-dtags,-rpath,$ORIGIN");
}
