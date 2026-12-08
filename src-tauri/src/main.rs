#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::File;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

const MAX_OBJ_BYTES: u64 = 8 * 1024 * 1024;
const MAX_PROJECT_BYTES: u64 = 64 * 1024 * 1024;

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

fn read_text(path: PathBuf, max_bytes: u64, too_large: &str) -> Result<String, String> {
    let metadata = std::fs::metadata(&path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("请选择普通文件".into());
    }
    if metadata.len() > max_bytes {
        return Err(too_large.into());
    }
    let file = File::open(path).map_err(|error| error.to_string())?;
    let mut contents = Vec::new();
    file.take(max_bytes + 1)
        .read_to_end(&mut contents)
        .map_err(|error| error.to_string())?;
    if contents.len() as u64 > max_bytes {
        return Err(too_large.into());
    }
    String::from_utf8(contents).map_err(|_| "请选择 UTF-8 编码的文件".into())
}

#[tauri::command]
async fn read_scene(path: PathBuf) -> Result<String, String> {
    if !has_extension(&path, &["tao"]) {
        return Err("请选择 .tao 工程文件".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        read_text(path, MAX_PROJECT_BYTES, "陶工程超过 64 MiB，无法打开")
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn read_obj(path: PathBuf) -> Result<String, String> {
    if !has_extension(&path, &["obj"]) {
        return Err("请选择 .obj 文件".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        read_text(path, MAX_OBJ_BYTES, "OBJ 超过 8 MiB，无法导入")
    })
    .await
    .map_err(|error| error.to_string())?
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
        .invoke_handler(tauri::generate_handler![read_scene, read_obj, write_scene])
        .run(tauri::generate_context!())
        .expect("百工·陶启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn obj_reader_accepts_valid_utf8_and_rejects_wrong_extension() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("箱体.OBJ");
        let data = "o 箱体\nv 0 0 0\n";
        std::fs::write(&path, data).unwrap();
        let contents = tauri::async_runtime::block_on(read_obj(path)).unwrap();
        assert_eq!(contents, data);

        let project = directory.path().join("箱体.tao");
        assert!(
            tauri::async_runtime::block_on(read_obj(project))
                .unwrap_err()
                .contains(".obj")
        );
    }

    #[test]
    fn obj_reader_rejects_oversize_and_invalid_text() {
        let directory = tempfile::tempdir().unwrap();
        let huge = directory.path().join("huge.obj");
        File::create(&huge)
            .unwrap()
            .set_len(MAX_OBJ_BYTES + 1)
            .unwrap();
        assert!(
            tauri::async_runtime::block_on(read_obj(huge))
                .unwrap_err()
                .contains("8 MiB")
        );

        let invalid = directory.path().join("invalid.obj");
        std::fs::write(&invalid, [0xff]).unwrap();
        assert!(
            tauri::async_runtime::block_on(read_obj(invalid))
                .unwrap_err()
                .contains("UTF-8")
        );
    }
}
