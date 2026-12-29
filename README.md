# NVIDIA GPU Scope

NVIDIA GPU Scope is a lightweight NVIDIA GPU monitor for **Visual Studio Code**. It displays local or remote NVIDIA GPU metrics in a compact sidebar dashboard.

> NVIDIA GPU Scope is an independent community extension and is not affiliated with or endorsed by NVIDIA Corporation.

This is the `vscode` branch. Clone it with `git clone --branch vscode --single-branch https://github.com/ghlcode/nvidia-gpu-scope-orca.git gpu-scope-vscode`. The [main branch](https://github.com/ghlcode/nvidia-gpu-scope-orca/tree/main) contains the separate Orca plugin.

## Features

- Host CPU and memory usage at the top of the dashboard
- Live GPU utilization
- VRAM used, total capacity, and usage percentage
- GPU temperature
- Current power draw and configured power limit, such as `10W/250W`
- Multiple GPUs displayed simultaneously
- Pin any GPU to the top of the dashboard
- Compact `GPU Scope` status-bar entry
- Compact status-bar hover showing only utilization and VRAM usage
- Works as a workspace extension in Remote SSH, WSL, and Dev Containers
- No telemetry

## Requirements

The extension reads metrics through NVIDIA's `nvidia-smi` command. Verify the command before installation:

```bash
nvidia-smi
```

- **VS Code:** `nvidia-smi` must be available in the environment where the extension host runs. For a remote VS Code window, run the command in that remote environment.

## Installation

### Installation from the Marketplace

1. Open the Extensions view in VS Code (`Ctrl+Shift+X`).
2. Search for `NVIDIA GPU Scope`.
3. Select the extension published by `ghlcode` and click **Install**.

### Installation from a VSIX file

1. Choose a `.vsix` from a `vscode-vX.Y.Z` release or build one locally. [Earlier VSIX releases](https://github.com/ghlcode/NVIDIA-GPU-Scope/releases) are available in the original repository.
2. In VS Code, open the Extensions view.
3. Select **Views and More Actions (...)** and choose **Install from VSIX...**.
4. Reload VS Code if prompted.

## Settings

| Setting | Default | Description |
| --- | ---: | --- |
| `gpuScope.refreshInterval` | `1000` | Polling interval in milliseconds |
| `gpuScope.nvidiaSmiPath` | `nvidia-smi` | Path to the `nvidia-smi` executable |
| `gpuScope.queryTimeout` | `15000` | Maximum time in milliseconds to wait for a single `nvidia-smi` query |
| `gpuScope.historyLength` | `60` | Maximum number of utilization samples retained in memory |

## Commands

- `NVIDIA GPU Scope: Open Dashboard`
- `NVIDIA GPU Scope: Refresh`
- `NVIDIA GPU Scope: Start Monitoring`
- `NVIDIA GPU Scope: Stop Monitoring`

## Development

Use Node.js 22.15+ or 24 LTS. Release tags for this branch use `vscode-vX.Y.Z` so the two extension versions can advance independently.

```bash
npm ci
npm run check
npm test
npm run vsix
```

Open the project in VS Code and press `F5` to launch an Extension Development Host.

### Project layout

```text
src/           VS Code extension host and GPU provider code
media/         VS Code sidebar JavaScript, CSS, and activity-bar icon
images/        Marketplace extension icon
test/          Node.js regression tests
out/           Generated VS Code extension JavaScript (not committed)
```

Run `npm run vsix` to create the VSIX in this directory. The package contains only the compiled extension, dashboard assets, icon, manifest, and documentation.

## Limitations

- Only NVIDIA GPUs supported by `nvidia-smi` are detected.
- Metric availability varies by GPU model, driver, and operating mode; unavailable values are shown as `N/A`.

## License

MIT — see `LICENSE`.
