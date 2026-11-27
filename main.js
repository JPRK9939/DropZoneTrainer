'use strict';
const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const os = require('os');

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
  // test: trusted input sequence, e.g. DZT_REAL='3000:click,4000:I,5000:I,6000:log'
  if (process.env.DZT_REAL) for (const step of process.env.DZT_REAL.split(',')) {
    const [t, a] = step.split(':'); setTimeout(() => {
      const wc = win.webContents;
      if (a === 'click') { wc.sendInputEvent({ type: 'mouseDown', x: 800, y: 450, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: 800, y: 450, button: 'left', clickCount: 1 }); }
      else if (a === 'log') wc.executeJavaScript('window.__dbg && window.__dbg()');
      else if (a === 'quit') app.quit();
      else if (a === 'shot') wc.capturePage().then((img) => require('fs').writeFileSync(process.env.DZT_SHOT2, img.toPNG()));
      else if (/^(move|down|up)@/.test(a)) { const [k, x, y] = a.split('@'); wc.sendInputEvent({ type: k === 'move' ? 'mouseMove' : k === 'down' ? 'mouseDown' : 'mouseUp', x: +x, y: +y, button: 'left', clickCount: 1 }); }
      else { wc.sendInputEvent({ type: 'keyDown', keyCode: a }); wc.sendInputEvent({ type: 'keyUp', keyCode: a }); }
    }, +t);
  }
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
}
ipcMain.on('toggle-fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });
ipcMain.on('quit', () => app.quit());

// ---------------- Game server (runs on this PC) ----------------
// The relay itself lives in src/relay.js. 'Open server' starts it on port 7777 and, if
// cloudflared is installed, a Cloudflare quick tunnel so friends anywhere can connect
// (no account, no port forwarding, no VPN). The tunnel address is random per start.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { createRelay } = require('./src/relay');
let relay = null, tunnel = null, publicUrl = null;
function localIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
function findCloudflared() {
  const cands = [
    process.env.DZT_CLOUDFLARED,
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', 'cloudflared.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', 'cloudflared.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
    path.join(path.dirname(process.execPath), 'cloudflared.exe'),
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  try { return execFileSync('where', ['cloudflared'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim() || null; } catch (e) { return null; }
}
function sendStatus(extra) {
  if (win && !win.isDestroyed()) win.webContents.send('server-status', { running: !!relay, port: relay && relay.port, ips: localIPs(), publicUrl, ...extra });
}
function startTunnel(port) {
  const exe = findCloudflared();
  if (!exe) { sendStatus({ tunnel: 'missing' }); return; }
  publicUrl = null;
  sendStatus({ tunnel: 'starting' });
  tunnel = spawn(exe, ['tunnel', '--no-autoupdate', '--url', 'http://localhost:' + port], { windowsHide: true });
  const onData = (buf) => {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(buf.toString());
    if (m && !publicUrl) { publicUrl = m[0]; tunnelState = 'dns'; sendStatus({ tunnel: 'dns' }); waitPublic(publicUrl); }
  };
  tunnel.stdout.on('data', onData); tunnel.stderr.on('data', onData);
  tunnel.on('exit', () => { tunnel = null; if (relay) { publicUrl = null; sendStatus({ tunnel: 'stopped' }); } });
  tunnel.on('error', () => { tunnel = null; sendStatus({ tunnel: 'error' }); });
}
// A new quick-tunnel name takes ~1 minute to appear in DNS. A friend who tries too early can get
// "not found" cached by Windows for minutes, so only call the address ready once it really works.
// Checked via DNS-over-HTTPS (does not touch this PC's DNS cache), then a real request through it.
let tunnelState = 'off';
async function waitPublic(url) {
  const host = url.replace(/^https:\/\//, '');
  const t0 = Date.now();
  while (publicUrl === url && Date.now() - t0 < 5 * 60 * 1000) {
    try {
      const d = await (await fetch('https://cloudflare-dns.com/dns-query?type=A&name=' + host, { headers: { accept: 'application/dns-json' } })).json();
      if (d.Answer && d.Answer.length) {
        const ip = d.Answer.find((a) => a.type === 1);
        // request through the tunnel using the resolved IP (avoids this PC's negative DNS cache)
        const ok = await new Promise((res) => {
          const req = require('https').get({ host: ip ? ip.data : host, servername: host, headers: { Host: host }, path: '/rooms', timeout: 6000 }, (r) => { r.resume(); res(r.statusCode === 200); });
          req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); });
        });
        if (ok && publicUrl === url) { tunnelState = 'ready'; sendStatus({ tunnel: 'ready' }); return; }
      }
    } catch (e) { }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
async function stopServer() {
  if (tunnel) { try { tunnel.kill(); } catch (e) { } tunnel = null; }
  publicUrl = null;
  if (relay) { const r = relay; relay = null; await r.close(); }
}
ipcMain.handle('server-start', async (e, port) => {
  if (relay) { sendStatus({}); return { ok: true, port: relay.port, ips: localIPs(), publicUrl }; }
  try { relay = await createRelay(port || 7777, process.env.DZT_TEST ? (t) => console.log('RELAY ' + t) : undefined); }
  catch (err) { return { ok: false, error: err.code === 'EADDRINUSE' ? 'พอร์ต ' + port + ' ถูกใช้อยู่ (เปิดเกมซ้อนอยู่หรือเปล่า?)' : String(err.message || err) }; }
  if (!process.env.DZT_NOTUNNEL) startTunnel(relay.port);
  return { ok: true, port: relay.port, ips: localIPs(), publicUrl: null };
});
ipcMain.handle('server-stop', async () => { await stopServer(); sendStatus({}); return true; });
ipcMain.handle('server-status', () => ({ running: !!relay, port: relay && relay.port, ips: localIPs(), publicUrl, tunnel: tunnel ? (publicUrl ? tunnelState : 'starting') : (findCloudflared() ? 'off' : 'missing') }));

app.whenReady().then(createWindow);
app.on('window-all-closed', async () => { await stopServer(); app.quit(); });
process.on('exit', () => { if (tunnel) try { tunnel.kill(); } catch (e) { } });
