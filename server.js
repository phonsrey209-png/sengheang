/**
 * Secure Remote Desktop — Signaling Server
 * -----------------------------------------
 * Responsibilities ONLY:
 *   1. Issue a random Session ID + One-Time Password (OTP) to a Host.
 *   2. Verify a Client's Session ID + OTP before letting it contact a Host.
 *   3. Relay WebRTC SDP/ICE messages between a paired Host and Client.
 *   4. NEVER touch screen pixels or input events itself — those travel
 *      peer-to-peer over an encrypted WebRTC connection once both sides
 *      agree to connect. The server cannot see or control anything.
 *
 * This server does not grant any remote-control capability by itself.
 * The actual screen share / input control only starts after the HOST
 * clicks "Accept" in host.js (see handleIncomingRequest()).
 */

const http = require('http');
const crypto = require('crypto');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const PORT = process.env.PORT || 8080;

// sessionId -> { otp, hostSocket, expires, pendingClient }
const sessions = new Map();

const OTP_TTL_MS = 5 * 60 * 1000; // OTP valid for 5 minutes, then must regenerate

function randomSessionId() {
  return crypto.randomInt(100000000, 999999999).toString(); // 9 digits, AnyDesk-style
}
function randomOtp() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0'); // 6-digit OTP
}

// ---- Minimal static file server for the demo pages ----
const server = http.createServer((req, res) => {
  let filePath = path.join(__dirname, 'public', req.url === '/' ? 'index.html' : req.url);
  if (!filePath.startsWith(path.join(__dirname, 'public'))) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    const type = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }[ext] || 'text/plain';
    res.writeHead(200, { 'Content-Type': type });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

function send(ws, msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

wss.on('connection', (ws) => {
  ws.role = null;
  ws.sessionId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {
      // --- HOST: start sharing, get a fresh Session ID + OTP ---
      case 'host-register': {
        const sessionId = randomSessionId();
        const otp = randomOtp();
        sessions.set(sessionId, {
          otp,
          hostSocket: ws,
          expires: Date.now() + OTP_TTL_MS,
          pendingClient: null,
        });
        ws.role = 'host';
        ws.sessionId = sessionId;
        send(ws, { type: 'host-registered', sessionId, otp, expiresInMs: OTP_TTL_MS });
        break;
      }

      // --- HOST: user clicked Accept/Decline on the consent popup ---
      case 'host-consent-response': {
        const session = sessions.get(ws.sessionId);
        if (!session || !session.pendingClient) return;
        const clientWs = session.pendingClient;
        if (msg.accepted) {
          send(clientWs, { type: 'connection-accepted' });
          // From here on, SDP/ICE relay is allowed for this pair.
          session.clientSocket = clientWs;
          clientWs.approved = true;
          ws.approved = true;
        } else {
          send(clientWs, { type: 'connection-declined' });
          session.pendingClient = null;
        }
        break;
      }

      // --- CLIENT: wants to connect using Session ID + OTP ---
      case 'client-request': {
        const session = sessions.get(msg.sessionId);
        if (!session) { send(ws, { type: 'error', message: 'Session ID not found.' }); return; }
        if (Date.now() > session.expires) { send(ws, { type: 'error', message: 'OTP expired. Ask host to reopen the app.' }); return; }
        if (msg.otp !== session.otp) { send(ws, { type: 'error', message: 'Incorrect OTP.' }); return; }
        if (session.pendingClient) { send(ws, { type: 'error', message: 'Host is already handling another request.' }); return; }

        ws.role = 'client';
        ws.sessionId = msg.sessionId;
        session.pendingClient = ws;

        // Ask the HOST user for explicit consent — nothing proceeds until
        // they click Accept. This is the mandatory consent gate.
        send(session.hostSocket, { type: 'incoming-request', fromLabel: msg.clientLabel || 'Unknown client' });
        send(ws, { type: 'waiting-for-consent' });
        break;
      }

      // --- WebRTC SDP/ICE relay — only after consent was given ---
      case 'signal': {
        const session = sessions.get(ws.sessionId);
        if (!session) return;
        if (!ws.approved) return; // hard block: no signaling before Accept
        const target = ws.role === 'host' ? session.clientSocket : session.hostSocket;
        send(target, { type: 'signal', data: msg.data });
        break;
      }

      // --- Either side ends the session ---
      case 'disconnect-session': {
        const session = sessions.get(ws.sessionId);
        if (session) {
          const other = ws.role === 'host' ? session.clientSocket : session.hostSocket;
          send(other, { type: 'session-ended' });
          if (ws.role === 'host') sessions.delete(ws.sessionId);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!ws.sessionId) return;
    const session = sessions.get(ws.sessionId);
    if (!session) return;
    if (ws.role === 'host') {
      send(session.clientSocket, { type: 'session-ended' });
      sessions.delete(ws.sessionId);
    } else if (ws.role === 'client') {
      send(session.hostSocket, { type: 'client-left' });
      session.pendingClient = null;
    }
  });
});

server.listen(PORT, () => {
  console.log(`Signaling server running on http://localhost:${PORT}`);
});
