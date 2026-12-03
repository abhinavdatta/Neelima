//! Bounded, read-only process monitoring for Neelima's Task Manager.
//!
//! Lists Neelima plus its verified process descendants and managed terminals.
//! Agent loops run inside Neelima. WebView2 renderer resources are attributed
//! to the Neelima process group, never to individual pages.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sysinfo::{CpuRefreshKind, Disks, Networks, System};

const SAMPLE_WINDOW: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, Serialize)]
pub struct ProcessRow {
    pub id: String,
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub kind: String,
    pub cpu_percent: Option<f64>,
    pub gpu_percent: Option<f64>,
    pub working_set_bytes: Option<u64>,
    pub private_bytes: Option<u64>,
    pub disk_read_bytes_per_sec: Option<u64>,
    pub disk_write_bytes_per_sec: Option<u64>,
    pub status: String,
    pub can_terminate: bool,
    pub terminal_session_id: Option<u32>,
    pub metrics_note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BrowserTabRow {
    pub id: String,
    pub profile_id: String,
    pub adapter_id: String,
    pub url: String,
    pub host: Option<String>,
    pub status: String,
    pub process_ids: Vec<u32>,
    pub process_count: usize,
    pub cpu_percent: Option<f64>,
    pub working_set_bytes: Option<u64>,
    pub attribution_note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResourceMetrics {
    pub cpu_percent: Option<f64>,
    pub gpu_percent: Option<f64>,
    pub memory_bytes: Option<u64>,
    pub disk_read_bytes_per_sec: Option<u64>,
    pub disk_write_bytes_per_sec: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CpuCoreMetric {
    pub name: String,
    pub usage_percent: Option<f32>,
    pub frequency_mhz: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiskVolumeMetric {
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub removable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct NetworkInterfaceMetric {
    pub name: String,
    pub received_bytes_per_sec: Option<u64>,
    pub transmitted_bytes_per_sec: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SystemProcessMetric {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub cpu_percent: Option<f32>,
    pub memory_bytes: u64,
    pub executable_path: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SystemMetrics {
    pub cpu_name: Option<String>,
    pub logical_cores: usize,
    pub cpu_percent: Option<f32>,
    pub cpu_frequency_mhz: Option<u64>,
    pub cores: Vec<CpuCoreMetric>,
    pub memory_total_bytes: Option<u64>,
    pub memory_used_bytes: Option<u64>,
    pub memory_available_bytes: Option<u64>,
    pub memory_percent: Option<f32>,
    pub swap_total_bytes: Option<u64>,
    pub swap_used_bytes: Option<u64>,
    pub swap_percent: Option<f32>,
    pub disks: Vec<DiskVolumeMetric>,
    pub network_interfaces: Vec<NetworkInterfaceMetric>,
    pub processes: Vec<SystemProcessMetric>,
    pub network_received_bytes_per_sec: Option<u64>,
    pub network_transmitted_bytes_per_sec: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TaskManagerSnapshot {
    pub sampled_at_ms: u128,
    pub refresh_interval_ms: u64,
    pub active_agent_tasks: usize,
    pub processes: Vec<ProcessRow>,
    pub browser_tabs: Vec<BrowserTabRow>,
    pub resources: ResourceMetrics,
    pub system: SystemMetrics,
    pub metrics_available: bool,
    pub limitations: Vec<String>,
}

#[derive(Clone, Copy)]
struct CpuSample {
    creation_time: u64,
    total_cpu_100ns: u64,
    captured_at: Instant,
    disk_read_bytes: Option<u64>,
    disk_write_bytes: Option<u64>,
}

pub struct TaskManagerState {
    samples: Mutex<HashMap<String, CpuSample>>,
    system: Mutex<SystemCollector>,
    #[cfg(windows)]
    gpu_counter: Mutex<GpuCounter>,
}

impl Default for TaskManagerState {
    fn default() -> Self {
        Self {
            samples: Mutex::default(),
            system: Mutex::new(SystemCollector::default()),
            #[cfg(windows)]
            gpu_counter: Mutex::new(GpuCounter::default()),
        }
    }
}

impl TaskManagerState {
    pub fn snapshot(
        &self,
        terms: &crate::terminal::TermState,
        webview: &crate::webprov::WebviewState,
        active_agent_tasks: usize,
    ) -> TaskManagerSnapshot {
        let system = self.system.lock().map(|mut collector| collector.snapshot()).unwrap_or_else(|_| SystemMetrics::unavailable());
        let mut roots = vec![OwnedProcess {
            id: "neelima".into(),
            pid: std::process::id(),
            name: std::env::current_exe()
                .ok()
                .and_then(|path| {
                    path.file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                })
                .unwrap_or_else(|| "Neelima".into()),
            kind: "Neelima".into(),
            session_id: None,
            expected_creation_time: None,
            parent_pid: None,
        }];

        if let Ok(sessions) = terms.sessions.lock() {
            for (session_id, session) in sessions.iter() {
                if let Some(pid) = session.process_id {
                    roots.push(OwnedProcess {
                        id: format!("terminal:{session_id}"),
                        pid,
                        name: session.process_name.clone(),
                        kind: "Terminal session".into(),
                        session_id: Some(*session_id),
                        expected_creation_time: session.process_creation_time,
                        parent_pid: None,
                    });
                }
            }
        }

        let owned = enumerate_owned_processes(roots);
        #[cfg(windows)]
        let gpu_by_pid = self.gpu_percentages(&owned.iter().map(|row| row.pid).collect::<Vec<_>>());
        #[cfg(not(windows))]
        let gpu_by_pid = HashMap::new();

        let mut rows = Vec::with_capacity(owned.len());
        let mut next_samples = HashMap::new();
        let mut metrics_available = false;
        let mut cpu_values = Vec::new();
        let mut gpu_values = Vec::new();
        let mut disk_read_values = Vec::new();
        let mut disk_write_values = Vec::new();
        let mut memory_total = 0u64;
        let mut memory_count = 0usize;
        for process in owned {
            let metrics =
                if process.session_id.is_some() && process.expected_creation_time.is_none() {
                    None
                } else {
                    read_process_metrics(process.pid).filter(|metrics| {
                        identity_matches(metrics.creation_time, process.expected_creation_time)
                    })
                };
            match metrics {
                Some(metrics) => {
                    metrics_available = true;
                    let rates = self.process_rates(&process.id, metrics, &mut next_samples);
                    let gpu_percent = gpu_by_pid.get(&process.pid).copied();
                    if let Some(cpu) = rates.cpu_percent {
                        cpu_values.push(cpu);
                    }
                    if let Some(gpu) = gpu_percent {
                        gpu_values.push(gpu);
                    }
                    if let Some(rate) = rates.disk_read_bytes_per_sec {
                        disk_read_values.push(rate);
                    }
                    if let Some(rate) = rates.disk_write_bytes_per_sec {
                        disk_write_values.push(rate);
                    }
                    memory_total = memory_total.saturating_add(metrics.working_set_bytes);
                    memory_count += 1;
                    rows.push(ProcessRow {
                        id: process.id,
                        pid: process.pid,
                        parent_pid: process.parent_pid,
                        name: process.name,
                        kind: process.kind,
                        cpu_percent: rates.cpu_percent,
                        gpu_percent,
                        working_set_bytes: Some(metrics.working_set_bytes),
                        private_bytes: Some(metrics.private_bytes),
                        disk_read_bytes_per_sec: rates.disk_read_bytes_per_sec,
                        disk_write_bytes_per_sec: rates.disk_write_bytes_per_sec,
                        status: "Running".into(),
                        can_terminate: can_terminate(process.session_id),
                        terminal_session_id: process.session_id,
                        metrics_note: rates
                            .cpu_percent
                            .is_none()
                            .then(|| "CPU sample warming up".into()),
                    });
                }
                _ => rows.push(ProcessRow {
                    id: process.id,
                    pid: process.pid,
                    parent_pid: process.parent_pid,
                    name: process.name,
                    kind: process.kind,
                    cpu_percent: None,
                    gpu_percent: None,
                    working_set_bytes: None,
                    private_bytes: None,
                    disk_read_bytes_per_sec: None,
                    disk_write_bytes_per_sec: None,
                    status: "Unavailable".into(),
                    can_terminate: can_terminate(process.session_id),
                    terminal_session_id: process.session_id,
                    metrics_note: Some("Process exited or metrics access was denied".into()),
                }),
            }
        }
        if let Ok(mut samples) = self.samples.lock() {
            *samples = next_samples;
        }

        let browser_tabs = mounted_provider_tab(webview, &rows);
        let resources = ResourceMetrics {
            cpu_percent: (!cpu_values.is_empty())
                .then(|| cpu_values.iter().sum::<f64>().clamp(0.0, 100.0)),
            gpu_percent: (!gpu_values.is_empty())
                .then(|| gpu_values.iter().sum::<f64>().clamp(0.0, 100.0)),
            memory_bytes: (memory_count > 0).then_some(memory_total),
            disk_read_bytes_per_sec: (!disk_read_values.is_empty())
                .then(|| disk_read_values.iter().sum()),
            disk_write_bytes_per_sec: (!disk_write_values.is_empty())
                .then(|| disk_write_values.iter().sum()),
        };
        let mut limitations = vec![
            "System CPU, memory, disk volume, network, and process telemetry is read locally and is never sent to a provider.".into(),
            "Process command lines and environment variables are not collected; executable paths may be unavailable under OS access restrictions.".into(),
            "Network rates use successive 2-second samples; disk volume capacity refreshes every 30 seconds.".into(),
            "Agent tasks execute inside Neelima and do not appear as separate operating-system processes.".into(),
            "GPU and disk measurements are for processes Windows confirms as Neelima descendants; unavailable counters are left blank.".into(),
            "WebView2 renderer processes are included in the Neelima process group; shared resource use is not assigned to individual pages.".into(),
            "The current provider architecture exposes one mounted WebView session, not multiple browser tabs, and does not expose page titles.".into(),
            "Only Neelima, its current descendants, and active managed terminal sessions are listed; unrelated system processes are not inspected.".into(),
            "Disk graphs show process I/O throughput, not drive capacity or whole-device activity.".into(),
        ];
        if !cfg!(windows) {
            limitations.push(
                "Per-process CPU and memory metrics are currently available only on Windows."
                    .into(),
            );
        }

        TaskManagerSnapshot {
            sampled_at_ms: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis(),
            refresh_interval_ms: 2000,
            active_agent_tasks,
            processes: rows,
            browser_tabs,
            resources,
            system,
            metrics_available,
            limitations,
        }
    }

    fn process_rates(
        &self,
        id: &str,
        metrics: ProcessMetrics,
        next_samples: &mut HashMap<String, CpuSample>,
    ) -> ProcessRates {
        let now = Instant::now();
        let previous = self
            .samples
            .lock()
            .ok()
            .and_then(|samples| samples.get(id).copied());
        next_samples.insert(
            id.to_string(),
            CpuSample {
                creation_time: metrics.creation_time,
                total_cpu_100ns: metrics.total_cpu_100ns,
                captured_at: now,
                disk_read_bytes: metrics.disk_read_bytes,
                disk_write_bytes: metrics.disk_write_bytes,
            },
        );
        let previous = previous.filter(|sample| {
            sample.creation_time == metrics.creation_time
                && now.duration_since(sample.captured_at) >= SAMPLE_WINDOW
        });
        let Some(previous) = previous else {
            return ProcessRates::default();
        };
        let elapsed_100ns = now.duration_since(previous.captured_at).as_secs_f64() * 10_000_000.0;
        if elapsed_100ns <= 0.0 || metrics.total_cpu_100ns < previous.total_cpu_100ns {
            return ProcessRates::default();
        }
        let elapsed_seconds = elapsed_100ns / 10_000_000.0;
        ProcessRates {
            cpu_percent: Some(calculate_cpu_percent(
                metrics.total_cpu_100ns - previous.total_cpu_100ns,
                elapsed_seconds,
                logical_cpu_count(),
            )),
            disk_read_bytes_per_sec: rate_bytes(
                metrics.disk_read_bytes,
                previous.disk_read_bytes,
                elapsed_seconds,
            ),
            disk_write_bytes_per_sec: rate_bytes(
                metrics.disk_write_bytes,
                previous.disk_write_bytes,
                elapsed_seconds,
            ),
        }
    }

    #[cfg(windows)]
    fn gpu_percentages(&self, pids: &[u32]) -> HashMap<u32, f64> {
        self.gpu_counter
            .lock()
            .map(|mut counter| counter.sample(pids))
            .unwrap_or_default()
    }
}

struct SystemCollector {
    system: Option<System>,
    disks: Option<Disks>,
    networks: Option<Networks>,
    last_sample: Option<Instant>,
    last_disk_refresh: Instant,
    cpu_warmed: bool,
    network_warmed: bool,
}

impl Default for SystemCollector {
    fn default() -> Self {
        let mut system = System::new().ok();
        if let Some(system) = system.as_mut() {
            system.refresh_cpu_list(CpuRefreshKind::everything());
            system.refresh_memory();
        }
        let now = Instant::now();
        Self {
            system,
            disks: Disks::new_with_refreshed_list().ok(),
            networks: Networks::new_with_refreshed_list().ok(),
            last_sample: Some(now),
            last_disk_refresh: now,
            cpu_warmed: false,
            network_warmed: false,
        }
    }
}

impl SystemCollector {
    fn snapshot(&mut self) -> SystemMetrics {
        let now = Instant::now();
        let elapsed = self.last_sample.map(|sample| now.duration_since(sample).as_secs_f64()).unwrap_or(0.0);
        let Some(system) = self.system.as_mut() else { return SystemMetrics::unavailable() };
        system.refresh_cpu_usage();
        system.refresh_memory();
        system.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
        let cpu_ready = self.cpu_warmed;
        self.cpu_warmed = true;
        let cpus = system.cpus();
        let cores = cpus.iter().map(|cpu| CpuCoreMetric {
            name: cpu.name().to_string(),
            usage_percent: cpu_ready.then_some(cpu.usage()),
            frequency_mhz: (cpu.frequency() > 0).then_some(cpu.frequency()),
        }).collect::<Vec<_>>();
        let cpu_percent = if cpu_ready && !cpus.is_empty() {
            Some(cpus.iter().map(|cpu| cpu.usage()).sum::<f32>() / cpus.len() as f32)
        } else { None };
        let cpu_name = cpus.iter().find_map(|cpu| {
            let brand = cpu.brand().trim();
            (!brand.is_empty()).then(|| brand.to_string())
        });
        let frequency_values = cpus.iter().map(|cpu| cpu.frequency()).filter(|value| *value > 0).collect::<Vec<_>>();
        let cpu_frequency_mhz = (!frequency_values.is_empty()).then(|| frequency_values.iter().sum::<u64>() / frequency_values.len() as u64);

        if now.duration_since(self.last_disk_refresh) >= Duration::from_secs(30) {
            if let Some(disks) = self.disks.as_mut() { disks.refresh(true); }
            self.last_disk_refresh = now;
        }
        let disks = self.disks.as_ref().map(|disks| disks.iter().map(|disk| DiskVolumeMetric {
            name: disk.name().to_string_lossy().into_owned(),
            mount_point: disk.mount_point().to_string_lossy().into_owned(),
            file_system: disk.file_system().to_string_lossy().into_owned(),
            total_bytes: disk.total_space(),
            available_bytes: disk.available_space(),
            removable: disk.is_removable(),
        }).collect()).unwrap_or_default();

        let network_ready = self.network_warmed && elapsed > 0.0;
        let network_interfaces = self.networks.as_mut().map(|networks| {
            networks.refresh(true);
            networks.iter().map(|(name, data)| NetworkInterfaceMetric {
                name: name.to_string_lossy().into_owned(),
                received_bytes_per_sec: network_ready.then(|| (data.received() as f64 / elapsed) as u64),
                transmitted_bytes_per_sec: network_ready.then(|| (data.transmitted() as f64 / elapsed) as u64),
            }).collect::<Vec<_>>()
        }).unwrap_or_default();
        self.network_warmed = true;
        self.last_sample = Some(now);
        let network_received_bytes_per_sec = network_interfaces.iter().filter_map(|item| item.received_bytes_per_sec).sum::<u64>();
        let network_transmitted_bytes_per_sec = network_interfaces.iter().filter_map(|item| item.transmitted_bytes_per_sec).sum::<u64>();
        let mut processes = system.processes().iter().map(|(pid, process)| SystemProcessMetric {
            pid: pid.as_u32(),
            parent_pid: process.parent().map(|parent| parent.as_u32()),
            name: process.name().to_string_lossy().into_owned(),
            cpu_percent: cpu_ready.then_some(process.cpu_usage()),
            memory_bytes: process.memory(),
            executable_path: process.exe().map(|path| path.to_string_lossy().into_owned()),
            status: format!("{:?}", process.status()),
        }).collect::<Vec<_>>();
        processes.sort_by(|left, right| right.cpu_percent.unwrap_or(-1.0).total_cmp(&left.cpu_percent.unwrap_or(-1.0)));
        processes.truncate(2000);
        SystemMetrics {
            cpu_name,
            logical_cores: cpus.len(),
            cpu_percent,
            cpu_frequency_mhz,
            cores,
            memory_total_bytes: Some(system.total_memory()),
            memory_used_bytes: Some(system.used_memory()),
            memory_available_bytes: Some(system.available_memory()),
            memory_percent: usage_percent(system.used_memory(), system.total_memory()),
            swap_total_bytes: Some(system.total_swap()),
            swap_used_bytes: Some(system.used_swap()),
            swap_percent: usage_percent(system.used_swap(), system.total_swap()),
            disks,
            network_interfaces,
            processes,
            network_received_bytes_per_sec: network_ready.then_some(network_received_bytes_per_sec),
            network_transmitted_bytes_per_sec: network_ready.then_some(network_transmitted_bytes_per_sec),
        }
    }
}

impl SystemMetrics {
    fn unavailable() -> Self {
        Self {
            cpu_name: None, logical_cores: 0, cpu_percent: None, cpu_frequency_mhz: None,
            cores: Vec::new(), memory_total_bytes: None, memory_used_bytes: None,
            memory_available_bytes: None, memory_percent: None, swap_total_bytes: None, swap_used_bytes: None, swap_percent: None,
            disks: Vec::new(), network_interfaces: Vec::new(),
            processes: Vec::new(),
            network_received_bytes_per_sec: None, network_transmitted_bytes_per_sec: None,
        }
    }
}

fn usage_percent(used: u64, total: u64) -> Option<f32> {
    (total > 0).then(|| (used as f64 * 100.0 / total as f64).clamp(0.0, 100.0) as f32)
}

#[derive(Default, Clone, Copy)]
struct ProcessRates {
    cpu_percent: Option<f64>,
    disk_read_bytes_per_sec: Option<u64>,
    disk_write_bytes_per_sec: Option<u64>,
}

struct OwnedProcess {
    id: String,
    pid: u32,
    name: String,
    kind: String,
    session_id: Option<u32>,
    expected_creation_time: Option<u64>,
    parent_pid: Option<u32>,
}

#[derive(Clone, Copy)]
struct ProcessMetrics {
    creation_time: u64,
    total_cpu_100ns: u64,
    working_set_bytes: u64,
    private_bytes: u64,
    disk_read_bytes: Option<u64>,
    disk_write_bytes: Option<u64>,
}

fn rate_bytes(current: Option<u64>, previous: Option<u64>, elapsed_seconds: f64) -> Option<u64> {
    let (Some(current), Some(previous)) = (current, previous) else {
        return None;
    };
    (elapsed_seconds > 0.0)
        .then(|| ((current.saturating_sub(previous) as f64) / elapsed_seconds).round() as u64)
}

#[cfg(windows)]
#[derive(Clone, Copy)]
struct ProcessEntry {
    pid: u32,
    parent_pid: u32,
    name: [u16; 260],
}

#[cfg(windows)]
fn enumerate_owned_processes(mut roots: Vec<OwnedProcess>) -> Vec<OwnedProcess> {
    use std::collections::{HashMap, VecDeque};

    const MAX_TRACKED_PROCESSES: usize = 256;
    let entries = read_process_entries();
    let mut children: HashMap<u32, Vec<ProcessEntry>> = HashMap::new();
    for entry in entries {
        children.entry(entry.parent_pid).or_default().push(entry);
    }

    let mut creation_by_pid = HashMap::new();
    let mut queue = VecDeque::new();
    for root in &mut roots {
        let actual = process_creation_time(root.pid);
        if identity_matches(actual.unwrap_or_default(), root.expected_creation_time) {
            let created = root.expected_creation_time.or(actual);
            if let Some(created) = created {
                root.expected_creation_time = Some(created);
                creation_by_pid.insert(root.pid, (created, root.kind.clone(), root.session_id));
                queue.push_back(root.pid);
            }
        }
    }

    while let Some(parent_pid) = queue.pop_front() {
        if roots.len() >= MAX_TRACKED_PROCESSES {
            break;
        }
        let Some((parent_created, parent_kind, session_id)) =
            creation_by_pid.get(&parent_pid).cloned()
        else {
            continue;
        };
        for entry in children.get(&parent_pid).into_iter().flatten() {
            if creation_by_pid.contains_key(&entry.pid) || roots.len() >= MAX_TRACKED_PROCESSES {
                continue;
            }
            let Some(metrics) = read_process_metrics(entry.pid) else {
                continue;
            };
            // A recycled parent PID created after its alleged child cannot own it.
            if parent_created >= metrics.creation_time {
                continue;
            }
            let name = String::from_utf16_lossy(
                &entry.name[..entry
                    .name
                    .iter()
                    .position(|c| *c == 0)
                    .unwrap_or(entry.name.len())],
            );
            let kind = if name.eq_ignore_ascii_case("msedgewebview2.exe") {
                "WebView2 process".to_string()
            } else if parent_kind.starts_with("WebView2") {
                "WebView2 subprocess".to_string()
            } else if session_id.is_some() {
                "Terminal child process".to_string()
            } else {
                "Neelima child process".to_string()
            };
            let id = format!("process:{}:{}", entry.pid, metrics.creation_time);
            creation_by_pid.insert(entry.pid, (metrics.creation_time, kind.clone(), session_id));
            roots.push(OwnedProcess {
                id,
                pid: entry.pid,
                name,
                kind,
                session_id: None,
                expected_creation_time: Some(metrics.creation_time),
                parent_pid: Some(parent_pid),
            });
            queue.push_back(entry.pid);
        }
    }
    roots
}

#[cfg(not(windows))]
fn enumerate_owned_processes(roots: Vec<OwnedProcess>) -> Vec<OwnedProcess> {
    roots
}

#[cfg(windows)]
fn read_process_entries() -> Vec<ProcessEntry> {
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Vec::new();
        }
        let mut entry: PROCESSENTRY32W = zeroed();
        entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
        let mut rows = Vec::new();
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                rows.push(ProcessEntry {
                    pid: entry.th32ProcessID,
                    parent_pid: entry.th32ParentProcessID,
                    name: entry.szExeFile,
                });
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
        rows
    }
}

#[cfg(windows)]
struct GpuCounter {
    query: isize,
    counter: isize,
}

#[cfg(windows)]
impl Default for GpuCounter {
    fn default() -> Self {
        Self {
            query: 0,
            counter: 0,
        }
    }
}

#[cfg(windows)]
impl Drop for GpuCounter {
    fn drop(&mut self) {
        if self.query != 0 {
            unsafe {
                windows_sys::Win32::System::Performance::PdhCloseQuery(self.query);
            }
        }
    }
}

#[cfg(windows)]
impl GpuCounter {
    fn sample(&mut self, pids: &[u32]) -> HashMap<u32, f64> {
        use std::mem::size_of;
        use windows_sys::Win32::System::Performance::{
            PdhAddEnglishCounterW, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
            PdhOpenQueryW, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA,
            PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_MORE_DATA,
        };
        if self.query == 0 {
            let mut query = 0;
            if unsafe { PdhOpenQueryW(std::ptr::null(), 0, &mut query) } != 0 {
                return HashMap::new();
            }
            let mut counter = 0;
            let path: Vec<u16> = "\\GPU Engine(*)\\Utilization Percentage\0"
                .encode_utf16()
                .collect();
            if unsafe { PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter) } != 0 {
                unsafe {
                    windows_sys::Win32::System::Performance::PdhCloseQuery(query);
                }
                return HashMap::new();
            }
            self.query = query;
            self.counter = counter;
        }
        if unsafe { PdhCollectQueryData(self.query) } != 0 {
            return HashMap::new();
        }
        let mut bytes = 0u32;
        let mut count = 0u32;
        let first = unsafe {
            PdhGetFormattedCounterArrayW(
                self.counter,
                PDH_FMT_DOUBLE,
                &mut bytes,
                &mut count,
                std::ptr::null_mut(),
            )
        };
        if first != PDH_MORE_DATA || count == 0 {
            return HashMap::new();
        }
        // PDH returns both the counter rows and their UTF-16 instance names
        // inside the caller-owned buffer. Allocating only the row structs lets
        // PDH write names past the allocation and corrupt the heap.
        let words = (bytes as usize).div_ceil(size_of::<u64>());
        let mut buffer = vec![0u64; words];
        let result = unsafe {
            PdhGetFormattedCounterArrayW(
                self.counter,
                PDH_FMT_DOUBLE,
                &mut bytes,
                &mut count,
                buffer.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>(),
            )
        };
        if result != 0 {
            return HashMap::new();
        }
        let rows = unsafe {
            std::slice::from_raw_parts(
                buffer.as_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>(),
                count as usize,
            )
        };
        let mut usage: HashMap<u32, f64> = HashMap::new();
        for row in rows {
            if row.szName.is_null() {
                continue;
            }
            if row.FmtValue.CStatus != PDH_CSTATUS_VALID_DATA
                && row.FmtValue.CStatus != PDH_CSTATUS_NEW_DATA
            {
                continue;
            }
            let mut len = 0usize;
            unsafe {
                while *row.szName.add(len) != 0 {
                    len += 1;
                }
            }
            let name =
                String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(row.szName, len) });
            let Some(pid) = name.split('_').find_map(|part| {
                part.strip_prefix("pid_")
                    .and_then(|value| value.parse::<u32>().ok())
            }) else {
                continue;
            };
            if !pids.contains(&pid) {
                continue;
            }
            let value = unsafe { row.FmtValue.Anonymous.doubleValue };
            if value.is_finite() && value >= 0.0 {
                // Windows reports multiple engine instances per PID. The
                // busiest engine is the conventional per-process GPU figure.
                usage
                    .entry(pid)
                    .and_modify(|current| *current = current.max(value))
                    .or_insert(value);
            }
        }
        usage
    }
}

#[cfg(windows)]
fn read_process_metrics(pid: u32) -> Option<ProcessMetrics> {
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME};
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX,
    };
    use windows_sys::Win32::System::Threading::{
        GetProcessIoCounters, GetProcessTimes, OpenProcess, IO_COUNTERS,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut created: FILETIME = zeroed();
        let mut exited: FILETIME = zeroed();
        let mut kernel: FILETIME = zeroed();
        let mut user: FILETIME = zeroed();
        let mut memory: PROCESS_MEMORY_COUNTERS_EX = zeroed();
        let mut io: IO_COUNTERS = zeroed();
        memory.cb = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let ok = GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) != 0
            && K32GetProcessMemoryInfo(
                handle,
                (&mut memory as *mut PROCESS_MEMORY_COUNTERS_EX).cast(),
                memory.cb,
            ) != 0;
        let io_available = GetProcessIoCounters(handle, &mut io) != 0;
        let _ = CloseHandle(handle);
        if !ok {
            return None;
        }
        Some(ProcessMetrics {
            creation_time: filetime_value(created),
            total_cpu_100ns: filetime_value(kernel).saturating_add(filetime_value(user)),
            working_set_bytes: memory.WorkingSetSize as u64,
            private_bytes: memory.PrivateUsage as u64,
            disk_read_bytes: io_available.then_some(io.ReadTransferCount),
            disk_write_bytes: io_available.then_some(io.WriteTransferCount),
        })
    }
}

#[cfg(not(windows))]
fn read_process_metrics(_pid: u32) -> Option<ProcessMetrics> {
    None
}

#[cfg(windows)]
pub(crate) fn process_creation_time(pid: u32) -> Option<u64> {
    use std::mem::zeroed;
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME};
    use windows_sys::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut created: FILETIME = zeroed();
        let mut exited: FILETIME = zeroed();
        let mut kernel: FILETIME = zeroed();
        let mut user: FILETIME = zeroed();
        let ok = GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) != 0;
        let _ = CloseHandle(handle);
        ok.then(|| filetime_value(created))
    }
}

#[cfg(not(windows))]
pub(crate) fn process_creation_time(_pid: u32) -> Option<u64> {
    None
}

#[cfg(windows)]
fn filetime_value(value: windows_sys::Win32::Foundation::FILETIME) -> u64 {
    ((value.dwHighDateTime as u64) << 32) | value.dwLowDateTime as u64
}

#[cfg(windows)]
fn logical_cpu_count() -> f64 {
    use std::mem::zeroed;
    use windows_sys::Win32::System::SystemInformation::{GetSystemInfo, SYSTEM_INFO};
    unsafe {
        let mut info: SYSTEM_INFO = zeroed();
        GetSystemInfo(&mut info);
        f64::from(info.dwNumberOfProcessors.max(1))
    }
}

#[cfg(not(windows))]
fn logical_cpu_count() -> f64 {
    1.0
}

fn identity_matches(actual_creation_time: u64, expected_creation_time: Option<u64>) -> bool {
    expected_creation_time.map_or(true, |expected| expected == actual_creation_time)
}

fn can_terminate(terminal_session_id: Option<u32>) -> bool {
    terminal_session_id.is_some()
}

fn calculate_cpu_percent(delta_cpu_100ns: u64, elapsed_seconds: f64, logical_cpus: f64) -> f64 {
    if elapsed_seconds <= 0.0 || logical_cpus <= 0.0 {
        return 0.0;
    }
    ((delta_cpu_100ns as f64 / (elapsed_seconds * 10_000_000.0)) * 100.0 / logical_cpus)
        .clamp(0.0, 100.0)
}

fn mounted_provider_tab(
    webview: &crate::webprov::WebviewState,
    processes: &[ProcessRow],
) -> Vec<BrowserTabRow> {
    let mounted = webview
        .mounted
        .lock()
        .ok()
        .and_then(|mounted| mounted.clone());
    let Some(mounted) = mounted else {
        return Vec::new();
    };
    let login = webview.login.lock().ok().map(|state| state.clone());
    let (url, status) = match login {
        Some(crate::webprov::LoginState::Loading { url, .. }) => (url, "Loading"),
        Some(crate::webprov::LoginState::Unknown { url, .. }) => (url, "Status unknown"),
        Some(crate::webprov::LoginState::LoggedIn { url }) => (url, "Ready"),
        Some(crate::webprov::LoginState::LoggedOut { url }) => (url, "Sign in required"),
        Some(crate::webprov::LoginState::Challenge { url, .. }) => (url, "Provider challenge"),
        None => (String::new(), "Status unavailable"),
    };
    let (display_url, host) = safe_display_url(&url);
    let webview_processes: Vec<&ProcessRow> = processes
        .iter()
        .filter(|process| process.kind.starts_with("WebView2"))
        .collect();
    let process_ids: Vec<u32> = webview_processes
        .iter()
        .map(|process| process.pid)
        .collect();
    let cpu_values: Vec<f64> = webview_processes
        .iter()
        .filter_map(|process| process.cpu_percent)
        .collect();
    let memory_values: Vec<u64> = webview_processes
        .iter()
        .filter_map(|process| process.working_set_bytes)
        .collect();
    vec![BrowserTabRow {
        id: format!("provider:{}:{}", mounted.profile_id, mounted.generation),
        profile_id: mounted.profile_id,
        adapter_id: mounted.adapter_id,
        url: display_url,
        host,
        status: if webview.page_ready.load(std::sync::atomic::Ordering::Acquire) { status } else { "Loading" }.into(),
        process_count: process_ids.len(),
        process_ids,
        cpu_percent: (!cpu_values.is_empty()).then(|| cpu_values.iter().sum::<f64>().clamp(0.0, 100.0)),
        working_set_bytes: (!memory_values.is_empty()).then(|| memory_values.iter().sum()),
        attribution_note: "CPU and memory are aggregated across this provider WebView2 process group. Windows does not provide reliable per-page attribution for shared renderers.".into(),
    }]
}

fn safe_display_url(raw: &str) -> (String, Option<String>) {
    let Ok(mut parsed) = reqwest::Url::parse(raw) else {
        return (String::new(), None);
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return (String::new(), None);
    }
    let host = parsed.host_str().map(str::to_string);
    parsed.set_username("").ok();
    parsed.set_password(None).ok();
    parsed.set_query(None);
    parsed.set_fragment(None);
    (parsed.to_string(), host)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_terminal_session_rows_are_marked_terminable() {
        let app = OwnedProcess {
            id: "neelima".into(),
            pid: 1,
            name: "neelima.exe".into(),
            kind: "Neelima".into(),
            session_id: None,
            expected_creation_time: None,
            parent_pid: None,
        };
        let terminal = OwnedProcess {
            id: "terminal:1".into(),
            pid: 2,
            name: "powershell.exe".into(),
            kind: "Terminal session".into(),
            session_id: Some(1),
            expected_creation_time: None,
            parent_pid: None,
        };
        assert!(!can_terminate(app.session_id));
        assert!(can_terminate(terminal.session_id));
    }

    #[test]
    fn cpu_is_unavailable_until_two_samples_for_same_process_identity() {
        let manager = TaskManagerState::default();
        let mut next_samples = HashMap::new();
        let measured = manager.process_rates(
            "app",
            ProcessMetrics {
                creation_time: 1,
                total_cpu_100ns: 10,
                working_set_bytes: 0,
                private_bytes: 0,
                disk_read_bytes: Some(0),
                disk_write_bytes: Some(0),
            },
            &mut next_samples,
        );
        assert!(measured.cpu_percent.is_none());
        assert_eq!(next_samples["app"].creation_time, 1);
    }

    #[test]
    fn process_identity_changes_reset_cpu_baseline() {
        assert!(identity_matches(1, Some(1)));
        assert!(
            !identity_matches(2, Some(1)),
            "recycled PIDs with another start time are rejected"
        );
        assert!(
            identity_matches(1, None),
            "an unbound main-process sample has no PID-reuse comparison"
        );
    }

    #[test]
    fn cpu_percentage_is_normalized_by_elapsed_time_and_logical_cpus() {
        let one_core = calculate_cpu_percent(5_000_000, 1.0, 1.0);
        let four_cores = calculate_cpu_percent(5_000_000, 1.0, 4.0);
        assert!((one_core - 50.0).abs() < 0.01);
        assert!((four_cores - 12.5).abs() < 0.01);
    }

    #[test]
    fn provider_tab_resource_attribution_is_never_fabricated() {
        let webview = crate::webprov::WebviewState::default();
        *webview.mounted.lock().unwrap() = Some(crate::webprov::MountedProfile {
            profile_id: "profile-a".into(),
            adapter_id: "chatgpt".into(),
            generation: 4,
        });
        *webview.login.lock().unwrap() = crate::webprov::LoginState::LoggedIn {
            url: "https://chatgpt.com/".into(),
        };
        let tabs = mounted_provider_tab(&webview, &[]);
        assert_eq!(tabs.len(), 1);
        assert_eq!(tabs[0].host.as_deref(), Some("chatgpt.com"));
        assert_eq!(tabs[0].url, "https://chatgpt.com/");
        assert!(tabs[0].cpu_percent.is_none());
        assert!(tabs[0].working_set_bytes.is_none());
        assert!(tabs[0].attribution_note.contains("per-page attribution"));
    }

    #[test]
    fn provider_view_reports_the_actual_webview_process_group() {
        let webview = crate::webprov::WebviewState::default();
        *webview.mounted.lock().unwrap() = Some(crate::webprov::MountedProfile {
            profile_id: "profile-a".into(),
            adapter_id: "chatgpt".into(),
            generation: 1,
        });
        let rows = vec![ProcessRow {
            id: "process:15:100".into(),
            pid: 15,
            parent_pid: Some(1),
            name: "msedgewebview2.exe".into(),
            kind: "WebView2 process".into(),
            cpu_percent: Some(2.0),
            gpu_percent: Some(4.0),
            working_set_bytes: Some(170_000_000),
            private_bytes: Some(100_000_000),
            disk_read_bytes_per_sec: Some(0),
            disk_write_bytes_per_sec: Some(0),
            status: "Running".into(),
            can_terminate: false,
            terminal_session_id: None,
            metrics_note: None,
        }];
        let tabs = mounted_provider_tab(&webview, &rows);
        assert_eq!(tabs[0].process_ids, vec![15]);
        assert_eq!(tabs[0].process_count, 1);
        assert_eq!(tabs[0].working_set_bytes, Some(170_000_000));
        assert_eq!(tabs[0].cpu_percent, Some(2.0));
    }

    #[test]
    fn disk_rates_are_not_invented_when_io_counters_are_unavailable() {
        assert_eq!(rate_bytes(None, Some(10), 2.0), None);
        assert_eq!(rate_bytes(Some(20), Some(10), 2.0), Some(5));
    }

    #[test]
    fn system_usage_percent_handles_zero_and_bounds_invalid_counters() {
        assert_eq!(usage_percent(25, 100), Some(25.0));
        assert_eq!(usage_percent(0, 0), None);
        assert_eq!(usage_percent(120, 100), Some(100.0));
    }

    #[test]
    fn system_snapshot_keeps_initial_cpu_and_network_rates_unknown() {
        let mut collector = SystemCollector::default();
        let first = collector.snapshot();
        assert_eq!(first.cpu_percent, None, "first CPU sample needs a baseline");
        assert_eq!(first.network_received_bytes_per_sec, None, "first network sample needs a baseline");
        assert_eq!(first.network_transmitted_bytes_per_sec, None, "first network sample needs a baseline");
        assert!(first.cores.iter().all(|core| core.usage_percent.is_none()));
        assert!(first.memory_percent.is_none() || (0.0..=100.0).contains(&first.memory_percent.unwrap()));
        assert!(first.swap_percent.is_none() || (0.0..=100.0).contains(&first.swap_percent.unwrap()));
        let encoded = serde_json::to_string(&first).unwrap();
        assert!(!encoded.contains("command_line"));
        assert!(!encoded.contains("environment"));
    }

    #[test]
    fn snapshot_discloses_single_provider_webview_and_missing_page_titles() {
        let snapshot = TaskManagerState::default().snapshot(
            &crate::terminal::TermState::default(),
            &crate::webprov::WebviewState::default(),
            0,
        );
        assert!(snapshot.limitations.iter().any(|note| note
            .contains("one mounted WebView session")
            && note.contains("page titles")));
    }

    #[test]
    fn browser_tab_display_strips_credentials_queries_and_fragments() {
        let (url, host) =
            safe_display_url("https://user:secret@example.test/path?access_token=secret#frag");
        assert_eq!(host.as_deref(), Some("example.test"));
        assert_eq!(url, "https://example.test/path");
        assert!(!url.contains("secret"));
    }
}
