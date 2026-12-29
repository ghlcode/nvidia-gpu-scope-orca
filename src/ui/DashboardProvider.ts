import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { GpuMonitorService } from "../core/GpuMonitorService";
import { SystemMonitor } from "../core/SystemMonitor";

export class DashboardProvider implements vscode.WebviewViewProvider {
  static readonly viewType = "gpuScope.dashboard";

  private readonly system = new SystemMonitor();
  private view?: vscode.WebviewView;
  private subscriptions: vscode.Disposable[] = [];
  private ready = false;

  constructor(
    private readonly monitor: GpuMonitorService,
    private readonly extensionUri: vscode.Uri
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.dispose();
    this.view = view;

    const mediaRoot = vscode.Uri.joinPath(this.extensionUri, "media");
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [mediaRoot]
    };

    this.subscriptions = [
      this.monitor.onDidUpdate(() => this.sendUpdate()),
      view.onDidChangeVisibility(() => this.sendUpdate()),
      view.webview.onDidReceiveMessage(message => {
        if (message?.type === "ready") {
          this.ready = true;
          this.sendUpdate();
        }
      }),
      view.onDidDispose(() => this.dispose())
    ];
    view.webview.html = this.html(view.webview);
  }

  dispose(): void {
    this.ready = false;
    this.view = undefined;
    for (const subscription of this.subscriptions.splice(0)) subscription.dispose();
  }

  private sendUpdate(): void {
    if (!this.ready || !this.view?.visible) return;
    void this.view.webview.postMessage({
      type: "gpu-update",
      gpus: this.monitor.gpus,
      system: this.system.sample(),
      error: this.monitor.lastError
    });
  }

  private html(webview: vscode.Webview): string {
    const nonce = randomBytes(24).toString("base64");
    const cssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "dashboard.css")
    );
    const jsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "dashboard.js")
    );

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${cssUri}">
</head>
<body>
  <div id="error" class="error" hidden></div>
  <div id="content"><div class="empty">Waiting for GPU data…</div></div>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }
}
