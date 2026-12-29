const { EventEmitter } = require("node:events");

exports.EventEmitter = class {
  events = new EventEmitter();
  event = listener => {
    this.events.on("update", listener);
    return { dispose: () => this.events.off("update", listener) };
  };
  fire(value) { this.events.emit("update", value); }
  dispose() { this.events.removeAllListeners(); }
};
exports.workspace = { getConfiguration: () => ({ get: (_, value) => value }) };
exports.StatusBarAlignment = { Left: 1 };
exports.window = { createStatusBarItem: () => ({ show() {}, dispose() {} }) };
exports.MarkdownString = class {
  value = "";
  appendMarkdown(text) { this.value += text; }
};
exports.Uri = { joinPath: () => ({}) };
