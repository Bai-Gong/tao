#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{self, Write};
use std::path::{Path, PathBuf};

fn has_extension(path: &Path, allowed: &[&str]) -> bool {
    path.extension()
        .and_then(|item| item.to_str())
        .is_some_and(|extension| {
            allowed
                .iter()
                .any(|item| extension.eq_ignore_ascii_case(item))
        })
}

fn write_atomically(path: &Path, contents: &str) -> io::Result<()> {
    let directory = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut file = tempfile::NamedTempFile::new_in(directory)?;
    file.write_all(contents.as_bytes())?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

#[tauri::command]
async fn read_scene(path: PathBuf) -> Result<String, String> {
    if !has_extension(&path, &["tao"]) {
        return Err("请选择 .tao 工程文件".into());
    }
    tauri::async_runtime::spawn_blocking(move || std::fs::read_to_string(path))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn write_scene(path: PathBuf, contents: String) -> Result<(), String> {
    if !has_extension(&path, &["tao", "obj"]) {
        return Err("请选择 .tao 工程或 .obj 导出文件".into());
    }
    tauri::async_runtime::spawn_blocking(move || write_atomically(&path, &contents))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read_scene, write_scene])
        .run(tauri::generate_context!())
        .expect("百工·陶启动失败");
}
