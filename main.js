'use strict';
const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const os = require('os');
const { WebSocketServer } = require('ws');

app.commandLine.appendSwitch('disable-frame-rate-limit');
app.commandLine.appendSwitch('disable-gpu-vsync');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
Menu.setApplicationMenu(null);

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1600, height: 900, fullscreen: !process.env.DZT_TEST || !!process.env.DZT_FULL, backgroundColor: '#0b0f14', title: 'DropZone Trainer',
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  win.loadFile('index.html');
  if (process.env.DZT_TEST) win.webContents.on('console-message', (e, level, msg) => process.stdout.write(String(e.message || msg) + '\n'));
  if (process.env.DZT_SHOT) setTimeout(() => win.webContents.capturePage().then((img) => require('fs').writeFileSync(process.env.DZT_SHOT, img.toPNG())), +(process.env.DZT_SHOT_AT || 9000));
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
}
ipcMain.on('toggle-fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });
ipcMain.on('quit', () => app.quit());

// ---------------- Room relay server ----------------
// The host's game client is the authority; this server just relays messages.
let wss = null, hostSock = null, nextId = 1;
function localIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
function stopServer() {
  if (wss) { for (const c of wss.clients) try { c.close(); } catch (e) { } wss.close(); }
  wss = null; hostSock = null;
}
ipcMain.handle('host-start', (e, port) => new Promise((resolve) => {
  stopServer();
  nextId = 1;
  const s = new WebSocketServer({ port, host: '0.0.0.0', perMessageDeflate: false });
  s.on('error', (err) => resolve({ ok: false, error: String(err.message || err) }));
  s.on('listening', () => { wss = s; resolve({ ok: true, port, ips: localIPs() }); });
  s.on('connection', (ws) => {
    ws.cid = -1;
    ws.on('message', (data) => {
      let m; try { m = JSON.parse(data.toString()); } catch (err) { return; }
      if (m.t === 'hello-host' && !hostSock) { hostSock = ws; ws.cid = 0; ws.send(JSON.stringify({ t: 'welcome', id: 0 })); return; }
      if (ws === hostSock) {
        const str = JSON.stringify(m);
        if (m.to !== undefined) { for (const c of s.clients) if (c.cid === m.to && c.readyState === 1) c.send(str); }
        else for (const c of s.clients) if (c !== hostSock && c.cid > 0 && c.readyState === 1) c.send(str);
        return;
      }
      if (m.t === 'join' && ws.cid < 0) { ws.cid = nextId++; ws.send(JSON.stringify({ t: 'welcome', id: ws.cid })); }
      if (ws.cid < 0 || !hostSock || hostSock.readyState !== 1) return;
      m.from = ws.cid;
      hostSock.send(JSON.stringify(m));
    });
    ws.on('close', () => {
      if (ws === hostSock) { hostSock = null; for (const c of s.clients) try { c.send(JSON.stringify({ t: 'closed' })); c.close(); } catch (e) { } }
      else if (ws.cid > 0 && hostSock && hostSock.readyState === 1) hostSock.send(JSON.stringify({ t: 'leave', from: ws.cid }));
    });
  });
}));
ipcMain.handle('host-stop', () => { stopServer(); return true; });

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { stopServer(); app.quit(); });
