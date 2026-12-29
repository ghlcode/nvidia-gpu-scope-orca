export interface GpuInfo {
  index: number;
  uuid: string;
  name: string;
  utilization: number;
  memoryUsedMiB: number;
  memoryTotalMiB: number;
  temperature?: number;
  powerDraw?: number;
  powerLimit?: number;
}

export interface GpuSnapshot {
  timestamp: number;
  utilization: number;
  memoryUsedMiB: number;
  memoryTotalMiB: number;
  temperature?: number;
  powerDraw?: number;
}

export interface GpuMonitorState {
  gpus: GpuInfo[];
  error?: string;
}

export interface SystemStats {
  cpuUsagePercent: number;
  cpuCoreCount: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  memoryUsagePercent: number;
}
