// Catalogo dischi per Mac e Windows: una finestra che apre il catalogo online.
// Account, dischi e sincronizzazione sono quelli del sito; la copia dei dischi resta salvata nel computer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("errore all'avvio del Catalogo dischi");
}
