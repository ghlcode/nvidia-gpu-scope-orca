import { GpuInfo } from "../core/types";

export interface GpuProvider {
  getGpus(): Promise<GpuInfo[]>;
}
