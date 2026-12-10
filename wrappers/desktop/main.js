/**
 * Envoltorio de escritorio (Electron).
 * - Carga la PWA publicada (GitHub Pages): la interfaz se actualiza sola y el
 *   service worker la deja disponible sin conexión después del primer uso.
 * - El ejecutable se actualiza como un programa convencional con electron-updater
 *   (descarga desde GitHub Releases e instala encima, sin desinstalar).
 * - Permisos restringidos: solo geolocalización/cámara para el origen de la app.
 */
const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('node:path');
const { autoUpdater } = require('electron-updater');
const config = require('./config.json');

const ORIGEN = new URL(config.appUrl).origin;
let ventana = null;

if (!app.requestSingleInstanceLock()) app.quit();

function crearVentana() {
  ventana = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 600, show: false,
    title: 'Campaña', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  ventana.once('ready-to-show', () => ventana.show());
  const sinConexion = () => ventana.loadFile(path.join(__dirname, 'offline.html'), { query: { url: config.appUrl } });
  ventana.loadURL(config.appUrl).catch(sinConexion);
  ventana.webContents.on('did-fail-load', (e, codigo, desc, url, principal) => {
    if (principal && !url.startsWith('file:')) sinConexion();
  });
  // Enlaces externos (WhatsApp, SMS, Drive...) se abren en el sistema, no dentro de la app.
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:|tel:|sms:|whatsapp:)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  ventana.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGEN)) { e.preventDefault(); shell.openExternal(url); }
  });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, permiso, cb) => {
    const permitido = ['geolocation', 'media', 'notifications', 'clipboard-sanitized-write'].includes(permiso);
    cb(permitido && wc.getURL().startsWith(ORIGEN));
  });
  crearVentana();
  autoUpdater.autoDownload = true;
  autoUpdater.on('update-downloaded', (info) => {
    if (ventana) ventana.webContents.send('actualizacion-lista', { version: info.version });
  });
  autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
});

ipcMain.on('instalar-actualizacion', () => autoUpdater.quitAndInstall());
ipcMain.handle('version', () => app.getVersion());
app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) crearVentana(); });
