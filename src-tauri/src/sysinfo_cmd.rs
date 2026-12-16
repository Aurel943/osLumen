//! Informations système réelles : processeur, mémoire, disque, réseau, batterie, processus.

use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use sysinfo::{Disks, Networks, ProcessRefreshKind, ProcessesToUpdate, System};

struct Probe {
    sys: System,
    nets: Option<Networks>,
}

/// Gardé entre deux appels : l'usage du processeur et le débit réseau se mesurent entre deux rafraîchissements.
#[derive(Default)]
pub struct SysState(Mutex<Option<Probe>>);

#[derive(Serialize)]
pub struct Battery {
    /// 0 à 100.
    pub level: f32,
    pub charging: bool,
}

#[derive(Serialize)]
pub struct Proc {
    pub name: String,
    pub cpu: f32,
    pub mem: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SysInfo {
    pub os: String,
    pub host: String,
    pub cpu_name: String,
    pub cores: usize,
    /// Usage global du processeur, 0 à 100.
    pub cpu: f32,
    pub mem_total: u64,
    pub mem_used: u64,
    pub disk_total: u64,
    pub disk_free: u64,
    /// Octets reçus et envoyés depuis le démarrage, toutes interfaces confondues.
    pub net_rx: u64,
    pub net_tx: u64,
    /// Secondes depuis le démarrage de l'ordinateur.
    pub uptime: u64,
    pub battery: Option<Battery>,
    /// Les processus les plus gourmands en processeur.
    pub procs: Vec<Proc>,
}

fn battery() -> Option<Battery> {
    let manager = starship_battery::Manager::new().ok()?;
    let b = manager.batteries().ok()?.flatten().next()?;
    Some(Battery {
        level: (b.state_of_charge().value * 100.0).clamp(0.0, 100.0),
        charging: matches!(b.state(), starship_battery::State::Charging | starship_battery::State::Full),
    })
}

/// Disque qui contient le dossier personnel : point de montage le plus long qui le préfixe.
fn disk_of(home: &Path) -> (u64, u64) {
    let Ok(mut disks) = Disks::new() else { return (0, 0) };
    disks.refresh(true);
    disks
        .iter()
        .filter(|d| home.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| (d.total_space(), d.available_space()))
        .unwrap_or((0, 0))
}

#[tauri::command]
pub fn system_info(app: tauri::AppHandle, state: tauri::State<SysState>) -> Result<SysInfo, String> {
    use tauri::Manager;
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    if guard.is_none() {
        let sys = System::new().map_err(|e| e.to_string())?;
        *guard = Some(Probe { sys, nets: Networks::new().ok() });
    }
    let p = guard.as_mut().expect("sonde initialisée");
    p.sys.refresh_cpu_all();
    p.sys.refresh_memory();
    p.sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cpu().with_memory());
    let (mut rx, mut tx) = (0, 0);
    if let Some(n) = p.nets.as_mut() {
        n.refresh(true);
        for (_, d) in n.iter() {
            rx += d.total_received();
            tx += d.total_transmitted();
        }
    }
    let cores = p.sys.cpus().len().max(1);
    let mut procs: Vec<Proc> = p
        .sys
        .processes()
        .values()
        .map(|x| Proc { name: x.name().to_string_lossy().into_owned(), cpu: x.cpu_usage() / cores as f32, mem: x.memory() })
        .collect();
    procs.sort_by(|a, b| b.cpu.total_cmp(&a.cpu).then(b.mem.cmp(&a.mem)));
    procs.truncate(12);
    let (disk_total, disk_free) = app.path().home_dir().map(|h| disk_of(&h)).unwrap_or((0, 0));
    Ok(SysInfo {
        os: System::long_os_version().unwrap_or_else(|_| std::env::consts::OS.to_string()),
        host: System::host_name().unwrap_or_default(),
        cpu_name: p.sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default(),
        cores,
        cpu: p.sys.global_cpu_usage(),
        mem_total: p.sys.total_memory(),
        mem_used: p.sys.used_memory(),
        disk_total,
        disk_free,
        net_rx: rx,
        net_tx: tx,
        uptime: System::uptime().unwrap_or(0),
        battery: battery(),
        procs,
    })
}
