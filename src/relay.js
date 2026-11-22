'use strict';
// DropZone Trainer server: runs on the player's own PC (inside the game's main process).
// Friends reach it on the LAN (ws://IP:7777) or from anywhere through a Cloudflare quick tunnel.
//
// Each room's host player is still the authority (bots, loot, ring); the server only keeps
// the room list and relays messages between a room's host and its friends.
//
//   GET /        -> health text      GET /rooms -> JSON list of open rooms
//   WS  /host        -> create a room: server replies {t:'room', code}; host then sends
//                       {t:'hello-host', room:{name, pw, host, ver, diff, total}} (pw optional)
//   WS  /join/CODE   -> join a room: friend sends {t:'join', name, legend, ver, pw}
//
// Routing (same as the old single-room relay): host 'hello-host' -> welcome 0; friend 'join'
// -> welcome N; host msgs with `to` go to that friend, others to every friend; friend msgs
// are tagged `from` and sent to the host; host leaving -> friends get 'closed'; friend
// leaving -> host gets 'leave'.
const http = require('http');
const { WebSocketServer } = require('ws');

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L

function createRelay(port, log = () => { }) {
  const rooms = new Map(); // code -> room
  const newCode = () => {
    for (; ;) {
      let s = ''; for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!rooms.has(s)) return s;
    }
  };
  const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); };
  const listRooms = () => [...rooms.values()].filter((r) => r.meta).map((r) => ({
    code: r.code, name: r.meta.name, host: r.meta.host, ver: r.meta.ver, diff: r.meta.diff, total: r.meta.total,
    players: 1 + [...r.clients.values()].filter((c) => c.cid > 0).length, started: r.started, locked: !!r.pw,
  })).sort((a, b) => (a.started - b.started) || (b.players - a.players));

  const server = http.createServer((req, res) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (req.url.split('?')[0] === '/rooms') { res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }); res.end(JSON.stringify(listRooms())); return; }
    res.writeHead(200, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('DropZone Trainer server OK');
  });
  const wss = new WebSocketServer({ server, perMessageDeflate: false, maxPayload: 1 << 20 });
  wss.on('error', () => { }); // listen errors (e.g. port in use) are reported through the promise below, not thrown

  wss.on('connection', (ws, req) => {
    const path = (req.url || '/').split('?')[0];
    ws.on('error', () => { });
    if (path === '/host') {
      const code = newCode();
      const room = { code, host: ws, clients: new Map(), nextId: 1, meta: null, pw: '', started: false };
      rooms.set(code, room);
      log('room ' + code + ' created');
      send(ws, { t: 'room', code });
      ws.on('message', (buf) => {
        const data = buf.toString();
        let m; try { m = JSON.parse(data); } catch (e) { return; }
        if (m.t === 'hello-host') {
          const r = m.room || {};
          room.pw = String(r.pw || '').slice(0, 32);
          room.meta = { name: String(r.name || 'ห้องของ ' + (r.host || 'Host')).slice(0, 32), host: String(r.host || 'Host').slice(0, 16), ver: String(r.ver || '?'), diff: r.diff || 'normal', total: +r.total || 60 };
          send(ws, { t: 'welcome', id: 0 });
          return;
        }
        if (m.t === 'lobby' && m.cfg && room.meta) { room.meta.diff = m.cfg.diff; room.meta.total = m.cfg.total; }
        if (m.t === 'start') room.started = true;
        if (m.t === 'end') room.started = false;
        if (m.to !== undefined) { for (const c of room.clients.keys()) if (room.clients.get(c).cid === m.to) send(c, data); }
        else for (const [c, info] of room.clients) if (info.cid > 0) send(c, data);
      });
      ws.on('close', () => {
        for (const c of room.clients.keys()) { send(c, { t: 'closed' }); try { c.close(); } catch (e) { } }
        rooms.delete(code);
        log('room ' + code + ' closed');
      });
      return;
    }
    const mj = /^\/join\/([A-Za-z0-9]{4,6})$/.exec(path);
    if (mj) {
      const room = rooms.get(mj[1].toUpperCase());
      if (!room) { send(ws, { t: 'reject', msg: 'ไม่พบห้อง ' + mj[1].toUpperCase() + ' (รหัสผิด หรือห้องปิดไปแล้ว)' }); ws.close(); return; }
      const info = { cid: -1 };
      room.clients.set(ws, info);
      ws.on('message', (buf) => {
        let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
        if (m.t === 'join' && info.cid < 0) {
          if (room.pw && String(m.pw || '') !== room.pw) { send(ws, { t: 'reject', msg: m.pw ? 'รหัสผ่านไม่ถูกต้อง' : 'ห้องนี้ต้องใส่รหัสผ่าน', pw: 1 }); ws.close(); return; }
          delete m.pw; // never forward the password to the host
          info.cid = room.nextId++;
          send(ws, { t: 'welcome', id: info.cid });
        }
        if (info.cid < 0) return;
        m.from = info.cid;
        send(room.host, m);
      });
      ws.on('close', () => {
        room.clients.delete(ws);
        if (info.cid > 0) send(room.host, { t: 'leave', from: info.cid });
      });
      return;
    }
    ws.close();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => resolve({
      port,
      rooms,
      close: () => new Promise((r) => { for (const c of wss.clients) try { c.terminate(); } catch (e) { } wss.close(); server.close(() => r()); }),
    }));
  });
}

module.exports = { createRelay };
