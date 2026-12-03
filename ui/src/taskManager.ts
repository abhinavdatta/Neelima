export interface TaskManagerProcess {
  id: string;
  pid: number;
  parent_pid: number | null;
  name: string;
  kind: string;
  cpu_percent: number | null;
  gpu_percent: number | null;
  working_set_bytes: number | null;
  private_bytes: number | null;
  disk_read_bytes_per_sec: number | null;
  disk_write_bytes_per_sec: number | null;
  status: string;
  can_terminate: boolean;
  terminal_session_id: number | null;
  metrics_note: string | null;
}

export interface TaskManagerBrowserTab {
  id: string;
  profile_id: string;
  adapter_id: string;
  url: string;
  host: string | null;
  status: string;
  process_ids: number[];
  process_count: number;
  cpu_percent: number | null;
  working_set_bytes: number | null;
  attribution_note: string;
}

export interface TaskManagerResources {
  cpu_percent: number | null;
  gpu_percent: number | null;
  memory_bytes: number | null;
  disk_read_bytes_per_sec: number | null;
  disk_write_bytes_per_sec: number | null;
}

export interface CpuCoreMetric { name: string; usage_percent: number | null; frequency_mhz: number | null }
export interface DiskVolumeMetric { name: string; mount_point: string; file_system: string; total_bytes: number; available_bytes: number; removable: boolean }
export interface NetworkInterfaceMetric { name: string; received_bytes_per_sec: number | null; transmitted_bytes_per_sec: number | null }
export interface SystemProcessMetric { pid: number; parent_pid: number | null; name: string; cpu_percent: number | null; memory_bytes: number; executable_path: string | null; status: string }
export interface SystemMetrics {
  cpu_name: string | null;
  logical_cores: number;
  cpu_percent: number | null;
  cpu_frequency_mhz: number | null;
  cores: CpuCoreMetric[];
  memory_total_bytes: number | null;
  memory_used_bytes: number | null;
  memory_available_bytes: number | null;
  memory_percent: number | null;
  swap_total_bytes: number | null;
  swap_used_bytes: number | null;
  swap_percent: number | null;
  disks: DiskVolumeMetric[];
  network_interfaces: NetworkInterfaceMetric[];
  processes: SystemProcessMetric[];
  network_received_bytes_per_sec: number | null;
  network_transmitted_bytes_per_sec: number | null;
}

export interface TaskManagerSnapshot {
  sampled_at_ms: number;
  refresh_interval_ms: number;
  active_agent_tasks: number;
  processes: TaskManagerProcess[];
  browser_tabs: TaskManagerBrowserTab[];
  resources: TaskManagerResources;
  system: SystemMetrics;
  metrics_available: boolean;
  limitations: string[];
}

export type ProcessSort = "name" | "cpu" | "memory" | "status";

export function formatTaskManagerBytes(bytes: number | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "Not available";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatTaskManagerCpu(value: number | null): string {
  return value == null || !Number.isFinite(value) ? "Not available" : `${value.toFixed(1)}%`;
}

export function formatTaskManagerRate(bytesPerSecond: number | null): string {
  if (bytesPerSecond == null || !Number.isFinite(bytesPerSecond) || bytesPerSecond < 0) return "Not available";
  if (bytesPerSecond < 1024) return `${Math.round(bytesPerSecond)} B/s`;
  if (bytesPerSecond < 1024 * 1024) return `${(bytesPerSecond / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSecond / (1024 * 1024)).toFixed(2)} MB/s`;
}

export function taskManagerChartPath(values: Array<number | null>, width = 320, height = 90, maximum = 100): string {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value) && value >= 0);
  if (!known.length) return "";
  const scale = Math.max(maximum, ...known, 1);
  let drawing = false;
  return values.map((value, index) => {
    if (value == null || !Number.isFinite(value) || value < 0) {
      drawing = false;
      return "";
    }
    const x = values.length === 1 ? width : (index / (values.length - 1)) * width;
    const y = height - (Math.min(value, scale) / scale) * height;
    const point = `${x.toFixed(1)},${y.toFixed(1)}`;
    const command = `${drawing ? "L" : "M"} ${point}`;
    drawing = true;
    return command;
  }).filter(Boolean).join(" ");
}

export function sortTaskManagerProcesses(
  processes: TaskManagerProcess[],
  sort: ProcessSort,
  direction: "asc" | "desc" = "desc",
): TaskManagerProcess[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...processes].sort((a, b) => {
    if (sort === "cpu") return sign * ((a.cpu_percent ?? -1) - (b.cpu_percent ?? -1));
    if (sort === "memory") return sign * ((a.working_set_bytes ?? -1) - (b.working_set_bytes ?? -1));
    if (sort === "status") return sign * a.status.localeCompare(b.status);
    return sign * a.name.localeCompare(b.name);
  });
}
