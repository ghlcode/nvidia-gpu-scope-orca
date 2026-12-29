import * as vscode from "vscode";
import { GpuInfo, GpuMonitorState, GpuSnapshot } from "./types";
import { GpuProvider } from "../providers/GpuProvider";

export class GpuMonitorService implements vscode.Disposable {
  private timer?: NodeJS.Timeout;
  private pending?: Promise<void>;
  private disposed = false;
  private readonly history = new Map<string, GpuSnapshot[]>();
  private readonly emitter = new vscode.EventEmitter<GpuMonitorState>();

  gpus: GpuInfo[] = [];
  lastError?: string;

  readonly onDidUpdate = this.emitter.event;

  constructor(private readonly provider: GpuProvider) {}

  start(): void {
    if (this.timer || this.disposed) {
      return;
    }

    void this.refresh();
    this.resetTimer();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.timer = undefined;
  }

  restart(): void {
    if (!this.timer) return;
    this.stop();
    this.start();
  }

  refresh(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.pending ??= this.collect().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async collect(): Promise<void> {
    try {
      const gpus = await this.provider.getGpus();
      if (this.disposed) return;
      this.gpus = gpus;
      this.lastError = undefined;
      this.recordHistory(this.gpus);
      this.emitter.fire({ gpus: this.gpus, error: undefined });
    } catch (error) {
      if (this.disposed) return;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.emitter.fire({ gpus: this.gpus, error: this.lastError });
    }
  }

  getHistory(uuid: string): readonly GpuSnapshot[] {
    return this.history.get(uuid) ?? [];
  }

  private resetTimer(): void {
    const configured = vscode.workspace
      .getConfiguration("gpuScope")
      .get<number>("refreshInterval", 1000);

    const interval = Math.max(500, Math.min(10000, Number(configured) || 1000));
    this.timer = setInterval(() => void this.refresh(), interval);
  }

  private recordHistory(gpus: GpuInfo[]): void {
    const configured = vscode.workspace
      .getConfiguration("gpuScope")
      .get<number>("historyLength", 60);

    const maxSamples = Math.max(10, Math.min(600, Number(configured) || 60));
    const now = Date.now();

    const active = new Set(gpus.map(gpu => gpu.uuid));
    for (const uuid of this.history.keys()) {
      if (!active.has(uuid)) this.history.delete(uuid);
    }
    for (const gpu of gpus) {
      const list = this.history.get(gpu.uuid) ?? [];
      list.push({
        timestamp: now,
        utilization: gpu.utilization,
        memoryUsedMiB: gpu.memoryUsedMiB,
        memoryTotalMiB: gpu.memoryTotalMiB,
        temperature: gpu.temperature,
        powerDraw: gpu.powerDraw
      });

      if (list.length > maxSamples) {
        list.splice(0, list.length - maxSamples);
      }

      this.history.set(gpu.uuid, list);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.history.clear();
    this.emitter.dispose();
  }
}
