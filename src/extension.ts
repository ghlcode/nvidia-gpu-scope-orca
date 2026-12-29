import * as vscode from "vscode";
import { GpuMonitorService } from "./core/GpuMonitorService";
import { NvidiaProvider } from "./providers/NvidiaProvider";
import { DashboardProvider } from "./ui/DashboardProvider";
import { StatusBarController } from "./ui/StatusBarController";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const provider = new NvidiaProvider();
  const monitor = new GpuMonitorService(provider);
  const statusBar = new StatusBarController(monitor);
  const dashboard = new DashboardProvider(monitor, context.extensionUri);

  context.subscriptions.push(
    monitor,
    statusBar,
    dashboard,
    vscode.window.registerWebviewViewProvider(
      DashboardProvider.viewType,
      dashboard,
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    vscode.commands.registerCommand("gpuScope.refresh", () => monitor.refresh()),
    vscode.commands.registerCommand("gpuScope.start", () => monitor.start()),
    vscode.commands.registerCommand("gpuScope.stop", () => monitor.stop()),
    vscode.commands.registerCommand("gpuScope.openDashboard", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.gpuScope");
      await vscode.commands.executeCommand(`${DashboardProvider.viewType}.focus`);
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (
        event.affectsConfiguration("gpuScope.refreshInterval") ||
        event.affectsConfiguration("gpuScope.nvidiaSmiPath") ||
        event.affectsConfiguration("gpuScope.queryTimeout")
      ) {
        monitor.restart();
      }
    })
  );

  const firstSample = monitor.onDidUpdate(({ error }) => {
    firstSample.dispose();
    if (!error) return;
    const openSettings = "Open Settings";
    void vscode.window
      .showWarningMessage(
        `NVIDIA GPU Scope: ${error}`,
        openSettings
      )
      .then(choice => {
        if (choice === openSettings) {
          void vscode.commands.executeCommand(
            "workbench.action.openSettings",
            "gpuScope.nvidiaSmiPath"
          );
        }
      });
  });
  context.subscriptions.push(firstSample);
  monitor.start();

  const firstRunKey = "gpuScope.v0.2.dashboardOpened";
  if (!context.globalState.get<boolean>(firstRunKey, false)) {
    await context.globalState.update(firstRunKey, true);
    setTimeout(() => {
      void vscode.commands.executeCommand("workbench.view.extension.gpuScope");
    }, 700);
  }
}

export function deactivate(): void {}
