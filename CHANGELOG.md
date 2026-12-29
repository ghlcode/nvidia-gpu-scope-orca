# NVIDIA GPU Scope for Orca

## Unreleased

- Moved VS Code development to the separate `vscode` branch. Orca keeps the original repository, manifest and release tags on `main`.
- Reduced redundant SSH sampling, improved recovery from driver and status bar failures, and limited remote output buffering.

## 1.0.0

- Added **Monitored servers** to track multiple SSH hosts alongside the current workspace. Each host refreshes independently.
- Added host and GPU pinning. The status bar shows an icon and the pinned name, defaulting to **Local host**.
- Made the status bar open device details with native usage bars, clock speeds, and driver versions. Click again to return to the compact view.

## 0.3.2

- Made Orca CLI discovery cross-platform for remote workspace resolution: bundled `orca.exe` or `orca` on Windows, `orca` on macOS, and `orca`/`orca-ide` on Linux, with `ORCA_CLI_COMMAND` as an override.
- Updated installation and packaging documentation with Windows PowerShell, macOS, and Linux commands.

## 0.3.1

- Added host CPU and RAM usage to the Orca status bar text and tooltip.
- Showed per-GPU VRAM separately for multi-GPU systems on the status bar instead of summing cards together.
- Compactly formatted status bar numbers to keep the item short.

## 0.3.0

- Added a top status bar item synced with the panel; hovering shows per-GPU utilization, VRAM, temperature, and power, and clicking it refreshes immediately.
- Added the `NVIDIA GPU Scope: Refresh` command used by the status bar item.
- Kept the status bar updating while the plugin is enabled, even with the panel closed, using one shared background poller for the status bar and panel.

## 0.2.0

- Added a native Orca plugin in `orca-plugin/` with a `GPU Scope` sidebar panel and trusted worker.
- Added local NVIDIA GPU, host CPU, and memory monitoring using `nvidia-smi`.
- Added remote monitoring that follows the focused Orca workspace: SSH targets and paired Remote Orca Server workspaces query the remote host over a persistent SSH session and show the active source label.
- Added GPU pinning, manual refresh, error retention on failed queries, and `refreshInterval`, `nvidiaSmiPath`, `remoteNvidiaSmiPath`, and `queryTimeout` settings.
- Restored Windows variables such as `ProgramFiles` for the worker's `nvidia-smi` child process so NVML initializes inside Orca.
- Requested `settings:own` and `workspace:read` access.
