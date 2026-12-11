// --- Client side logic ---
// Flow: send Session ID + OTP -> wait for host's consent decision ->
// on acceptance, receive WebRTC offer, answer it, show video,
// forward local mouse/keyboard events over the DataChannel.

const ws = new WebSocket(`ws://${location.host}`);
let pc = null;
let dataChannel = null;

const statusEl = document.getElementById('status');
const remoteVideo = document.getElementById('remoteVideo');

document.getElementById('connectBtn').onclick = () => {
  const sessionId = document.getElementById('sidInput').value.trim();
  const otp = document.getElementById('otpInput').value.trim();
  const clientLabel = document.getElementById('labelInput').value.trim() || 'Guest';
  if (!sessionId || !otp) { statusEl.textContent = 'Enter Session ID and OTP.'; return; }
  ws.send(JSON.stringify({ type: 'client-request', sessionId, otp, clientLabel }));
  statusEl.textContent = 'Requesting connection...';
};

ws.onmessage = async (ev) => {
  const msg = JSON.parse(ev.data);

  switch (msg.type) {
    case 'waiting-for-consent':
      statusEl.textContent = 'Waiting for the host to accept your request...';
      break;

    case 'connection-declined':
      statusEl.textContent = 'Host declined the connection.';
      break;

    case 'error':
      statusEl.textContent = `Error: ${msg.message}`;
      break;

    case 'connection-accepted':
      statusEl.textContent = 'Accepted! Setting up secure connection...';
      setupPeerConnection();
      break;

    case 'signal':
      if (!pc) return;
      if (msg.data.type === 'offer') {
        await pc.setRemoteDescription(msg.data);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        ws.send(JSON.stringify({ type: 'signal', data: answer }));
      } else if (msg.data.candidate) {
        await pc.addIceCandidate(msg.data.candidate);
      }
      break;

    case 'session-ended':
      statusEl.textContent = 'Session ended by host.';
      remoteVideo.style.display = 'none';
      if (pc) pc.close();
      break;
  }
};

function setupPeerConnection() {
  pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });

  pc.ontrack = (e) => {
    remoteVideo.srcObject = e.streams[0];
    remoteVideo.style.display = 'block';
  };

  pc.ondatachannel = (e) => {
    dataChannel = e.channel;
    attachInputForwarding();
  };

  pc.onicecandidate = (e) => {
    if (e.candidate) ws.send(JSON.stringify({ type: 'signal', data: { candidate: e.candidate } }));
  };
}

function attachInputForwarding() {
  // Forward mouse moves/clicks and key presses made over the video to the host.
  // Coordinates are normalized (0-1) so they map correctly regardless of
  // the viewer's window size vs the host's real screen size.
  remoteVideo.addEventListener('mousemove', (e) => {
    const rect = remoteVideo.getBoundingClientRect();
    sendInput({ kind: 'mousemove', x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height });
  });
  remoteVideo.addEventListener('mousedown', (e) => sendInput({ kind: 'mousedown', button: e.button }));
  remoteVideo.addEventListener('mouseup', (e) => sendInput({ kind: 'mouseup', button: e.button }));
  window.addEventListener('keydown', (e) => sendInput({ kind: 'keydown', key: e.key }));
  window.addEventListener('keyup', (e) => sendInput({ kind: 'keyup', key: e.key }));
}

function sendInput(obj) {
  if (dataChannel && dataChannel.readyState === 'open') {
    dataChannel.send(JSON.stringify(obj));
  }
}
