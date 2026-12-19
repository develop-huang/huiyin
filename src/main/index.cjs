const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("node:path");
function createWindow() {
  const window = new BrowserWindow({
    width: 1140,
    height: 800,
    minWidth: 720,
    minHeight: 600,
    backgroundColor: "#0c0c0e",
    title: "会音 Huiyin",
    titleBarStyle: "hidden",
    ...(process.platform === "darwin"
      ? { trafficLightPosition: { x: 18, y: 18 } }
      : {
          titleBarOverlay: {
            color: "#0c0c0e",
            symbolColor: "#c5c5ca",
            height: 48,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (!app.isPackaged && process.argv.includes("--dev"))
    window.loadURL("http://127.0.0.1:4178");
  else window.loadFile(path.join(__dirname, "../../dist/index.html"));
}
ipcMain.on("huiyin:color-mode", (event, mode) => {
  if (process.platform !== "win32" || (mode !== "light" && mode !== "dark"))
    return;
  const window = BrowserWindow.fromWebContents(event.sender);
  if (window)
    window.setTitleBarOverlay(
      mode === "light"
        ? { color: "#f3f2f7", symbolColor: "#48434f", height: 48 }
        : { color: "#0c0c0e", symbolColor: "#c5c5ca", height: 48 },
    );
});
app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
