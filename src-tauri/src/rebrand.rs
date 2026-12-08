//! Hasta la 0.4 la app se llamaba «IMPLANTA Manage», con el identificador
//! `com.implanta.manage`. Al cambiarlo, el sistema le da carpetas de datos nuevas; la primera
//! vez que arranca la versión nueva se copian las antiguas (proyectos recientes y copias de
//! trabajo, que pueden tener cambios aún sin publicar). No se borra nada de la carpeta antigua.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

const OLD_IDENTIFIER: &str = "com.implanta.manage";

pub fn carry_over_data<R: Runtime>(app: &AppHandle<R>) {
    let paths = app.path();
    let dirs = [paths.app_config_dir(), paths.app_local_data_dir(), paths.app_data_dir()];
    let mut seen: Vec<PathBuf> = Vec::new();
    for dir in dirs.into_iter().flatten() {
        if seen.contains(&dir) {
            continue;
        }
        seen.push(dir.clone());
        let Some(old) = dir.parent().map(|p| p.join(OLD_IDENTIFIER)) else { continue };
        if old == dir || !old.is_dir() || dir.join(".migrado").exists() {
            continue;
        }
        if let Err(e) = copy_missing(&old, &dir) {
            eprintln!("no se pudieron copiar los datos de {}: {e}", old.display());
            continue;
        }
        let _ = std::fs::write(dir.join(".migrado"), OLD_IDENTIFIER);
    }
}

/// Copia `from` dentro de `to` sin pisar lo que ya exista en `to`.
fn copy_missing(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() && entry.file_name() == "EBWebView" {
            continue; // perfil de WebView2 en Windows: lo recrea el sistema
        }
        if kind.is_dir() {
            copy_missing(&entry.path(), &target)?;
        } else if kind.is_file() && !target.exists() {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::copy_missing;

    #[test]
    fn copia_sin_pisar() {
        let base = std::env::temp_dir().join(format!("manage-rebrand-{}", std::process::id()));
        let (old, new) = (base.join("old"), base.join("new"));
        std::fs::create_dir_all(old.join("trabajo")).unwrap();
        std::fs::write(old.join("recientes.json"), "viejo").unwrap();
        std::fs::write(old.join("trabajo/a.manage"), "a").unwrap();
        std::fs::create_dir_all(&new).unwrap();
        std::fs::write(new.join("recientes.json"), "nuevo").unwrap();
        copy_missing(&old, &new).unwrap();
        assert_eq!(std::fs::read_to_string(new.join("recientes.json")).unwrap(), "nuevo");
        assert_eq!(std::fs::read_to_string(new.join("trabajo/a.manage")).unwrap(), "a");
        let _ = std::fs::remove_dir_all(base);
    }
}
