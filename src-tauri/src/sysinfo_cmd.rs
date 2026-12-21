//! Informations système réelles : processeur, mémoire, disque, réseau, batterie, processus.

use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use sysinfo::{Disks, Networks, Pid, Process, ProcessRefreshKind, ProcessesToUpdate, Signal, System, UpdateKind};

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
    pub pid: u32,
    pub name: String,
    pub cpu: f32,
    pub mem: u64,
    /// Peut être arrêté depuis le Moniteur : même utilisateur, et ni Lumen OS ni un de ses parents.
    pub killable: bool,
}

/// Processus qui ne doivent jamais être arrêtés d'ici : Lumen OS lui-même et ses parents (session, terminal…).
fn protected(sys: &System) -> Vec<Pid> {
    let mut out = Vec::new();
    let mut cur = sysinfo::get_current_pid().ok();
    while let Some(pid) = cur {
        if out.contains(&pid) {
            break;
        }
        out.push(pid);
        cur = sys.process(pid).and_then(|p| p.parent());
    }
    out
}

/// Règle d'arrêt : un vrai processus (pas un fil d'exécution), du même utilisateur, non protégé.
fn can_kill(p: &Process, me: Option<&sysinfo::Uid>, protect: &[Pid]) -> bool {
    p.thread_kind().is_none() && me.is_some() && p.user_id() == me && !protect.contains(&p.pid()) && p.pid().as_u32() > 1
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
    p.sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cpu().with_memory().with_user(UpdateKind::OnlyIfNotSet));
    let (mut rx, mut tx) = (0, 0);
    if let Some(n) = p.nets.as_mut() {
        n.refresh(true);
        for (_, d) in n.iter() {
            rx += d.total_received();
            tx += d.total_transmitted();
        }
    }
    let cores = p.sys.cpus().len().max(1);
    let protect = protected(&p.sys);
    let me = protect.first().and_then(|pid| p.sys.process(*pid)).and_then(|x| x.user_id()).cloned();
    let mut procs: Vec<Proc> = p
        .sys
        .processes()
        .values()
        .filter(|x| x.thread_kind().is_none())
        .map(|x| Proc {
            pid: x.pid().as_u32(),
            name: x.name().to_string_lossy().into_owned(),
            cpu: x.cpu_usage() / cores as f32,
            mem: x.memory(),
            killable: can_kill(x, me.as_ref(), &protect),
        })
        .collect();
    procs.sort_by(|a, b| b.cpu.total_cmp(&a.cpu).then(b.mem.cmp(&a.mem)));
    procs.truncate(20);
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

/// `invoke('kill_process', { pid, name })` : demande à un processus de s'arrêter (SIGTERM, sinon arrêt forcé).
/// Le nom doit correspondre, pour ne pas arrêter un autre programme qui aurait repris le même numéro.
#[tauri::command]
pub fn kill_process(state: tauri::State<SysState>, pid: u32, name: String) -> Result<(), String> {
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    let p = guard.as_mut().ok_or("mesures pas encore prêtes")?;
    let target = Pid::from_u32(pid);
    p.sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_user(UpdateKind::OnlyIfNotSet),
    );
    let protect = protected(&p.sys);
    let me = protect.first().and_then(|x| p.sys.process(*x)).and_then(|x| x.user_id()).cloned();
    let proc_ = p.sys.process(target).ok_or("ce processus est déjà terminé")?;
    if proc_.name().to_string_lossy() != name {
        return Err("ce processus est déjà terminé".into());
    }
    if !can_kill(proc_, me.as_ref(), &protect) {
        return Err("ce processus appartient au système ou à un autre utilisateur".into());
    }
    let ok = proc_.kill_with(Signal::Term).unwrap_or_else(|| proc_.kill());
    if ok { Ok(()) } else { Err("arrêt refusé par le système".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protege_lumen_et_ses_parents() {
        let mut sys = System::new().unwrap();
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_user(UpdateKind::OnlyIfNotSet));
        let protect = protected(&sys);
        let me_pid = sysinfo::get_current_pid().unwrap();
        assert_eq!(protect.first(), Some(&me_pid));
        let me = sys.process(me_pid).and_then(|x| x.user_id()).cloned();
        let lumen = sys.process(me_pid).unwrap();
        assert!(!can_kill(lumen, me.as_ref(), &protect));
        if let Some(parent) = lumen.parent().and_then(|x| sys.process(x)) {
            assert!(!can_kill(parent, me.as_ref(), &protect));
        }
    }

    #[cfg(unix)]
    #[test]
    fn arrete_un_processus_du_meme_utilisateur() {
        let mut child = std::process::Command::new("sleep").arg("30").spawn().unwrap();
        let mut sys = System::new().unwrap();
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_user(UpdateKind::OnlyIfNotSet));
        let protect = protected(&sys);
        let me = sys.process(protect[0]).and_then(|x| x.user_id()).cloned();
        let p = sys.process(Pid::from_u32(child.id())).unwrap();
        assert!(can_kill(p, me.as_ref(), &protect));
        assert!(p.kill_with(Signal::Term).unwrap_or_else(|| p.kill()));
        assert!(!child.wait().unwrap().success());
    }
}
