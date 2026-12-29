//! Vrai terminal : un shell dans un pseudo-terminal, relié à xterm.js par un canal.

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::Manager;

struct Session {
    /// Vers le fil qui écrit : un programme qui ne lit pas ce qu'on lui envoie ne bloque que ce fil, jamais l'interface.
    writer: Sender<Vec<u8>>,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
pub struct PtyState {
    next: AtomicU32,
    sessions: Mutex<HashMap<u32, Session>>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum PtyEvent {
    Data { d: Vec<u8> },
    Exit,
}

/// Shell de l'utilisateur : $SHELL (ou bash) sous Unix, PowerShell sous Windows.
fn shell() -> CommandBuilder {
    #[cfg(windows)]
    {
        CommandBuilder::new("powershell.exe")
    }
    #[cfg(not(windows))]
    {
        let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
        let mut c = CommandBuilder::new(sh);
        c.arg("-l");
        c
    }
}

/// Écrit dans un fil à part ce qui arrive ; s'arrête quand le terminal est fermé.
fn ecrivain(mut w: Box<dyn Write + Send>) -> Sender<Vec<u8>> {
    let (tx, rx) = channel::<Vec<u8>>();
    std::thread::spawn(move || { for b in rx { if w.write_all(&b).and_then(|_| w.flush()).is_err() { break; } } });
    tx
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }
}

#[tauri::command]
pub fn pty_spawn(app: tauri::AppHandle, state: tauri::State<PtyState>, cols: u16, rows: u16, on_event: Channel<PtyEvent>) -> Result<u32, String> {
    let pair = native_pty_system().openpty(size(cols, rows)).map_err(|e| e.to_string())?;
    let mut cmd = shell();
    if let Ok(home) = app.path().home_dir() {
        cmd.cwd(home);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    // Accents, € et emojis : le shell doit parler UTF-8, même lancé depuis le Finder (pas de LANG).
    if let Some(l) = crate::locale_utf8() {
        cmd.env("LANG", l);
    }
    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = ecrivain(pair.master.take_writer().map_err(|e| e.to_string())?);
    let id = state.next.fetch_add(1, Ordering::Relaxed);
    state.sessions.lock().unwrap_or_else(|e| e.into_inner()).insert(id, Session { writer, master: pair.master, child });
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if on_event.send(PtyEvent::Data { d: buf[..n].to_vec() }).is_err() {
                        break;
                    }
                }
            }
        }
        let _ = on_event.send(PtyEvent::Exit);
    });
    Ok(id)
}

#[tauri::command]
pub fn pty_write(state: tauri::State<PtyState>, id: u32, data: String) -> Result<(), String> {
    let s = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
    s.get(&id).ok_or("terminal fermé")?.writer.send(data.into_bytes()).map_err(|_| "terminal fermé".into())
}

#[tauri::command]
pub fn pty_resize(state: tauri::State<PtyState>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    let s = state.sessions.lock().unwrap_or_else(|e| e.into_inner());
    let sess = s.get(&id).ok_or("terminal fermé")?;
    sess.master.resize(size(cols, rows)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pty_kill(state: tauri::State<PtyState>, id: u32) {
    if let Some(mut sess) = state.sessions.lock().unwrap_or_else(|e| e.into_inner()).remove(&id) {
        // Hors du fil de l'interface : un programme qui tarde à finir est attendu, et ne reste pas dans la liste des processus.
        std::thread::spawn(move || { let _ = sess.child.kill(); drop((sess.writer, sess.master)); let _ = sess.child.wait(); });
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn un_programme_occupe_ne_bloque_pas_l_interface() {
        let p = native_pty_system().openpty(size(80, 24)).unwrap();
        let mut c = CommandBuilder::new("sleep"); c.arg("4");
        let mut e = p.slave.spawn_command(c).unwrap(); drop(p.slave);
        let mut lu = p.master.try_clone_reader().unwrap();
        std::thread::spawn(move || { let mut b = [0u8; 4096]; while lu.read(&mut b).is_ok_and(|n| n > 0) {} });
        let w = ecrivain(p.master.take_writer().unwrap());
        let t = Instant::now();
        w.send("une ligne collée\n".repeat(3000).into_bytes()).unwrap();
        assert!(t.elapsed() < Duration::from_secs(1));
        assert!(e.try_wait().unwrap().is_none(), "le programme tourne encore");
        let _ = e.kill(); let _ = e.wait();
    }
}
