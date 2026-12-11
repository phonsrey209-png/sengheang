// --- Host side logic ---
// Flow: register -> wait for client request -> show consent popup ->
// ONLY on Accept: start screen capture + create WebRTC offer.

const ws = new WebSocket(`ws://${location.host}`);
let pc = null;
let dataChannel = null;
let localStream = null;

const sidOut = document.getElementById('sidOut');
const otpOut = document.getElementById('otpOut');
const sessionBox = document.getElementById('sessionBox');
const consentModal = document.getElementById('consentModal');
const requesterLabel = document.getElementById('requesterLabel');
const activeBanner = document.getElementById('activeBanner');
const preview = document.getElementById('preview');

document.getElementById('startBtn').onclick = () => {
  ws.send(JSON.stringify({ type: 'host-register' }));
};

document.getElementById('killSwitchBtn').onclick = () => {
  endSession();
  ws.send(JSON.stringify({ type: 'disconnect-session' }));
};

document.getElementById('acceptBtn').onclick = async () => {
  consentModal.style.display = 'none';
  ws.send(JSON.stringify({ type: 'host-consent-response', accepted: true }));
  await startSharingAndOffer();
};

document.getElementById('declineBtn').onclick = () => {
  consentModal.style.display = 'none';
  ws.send(JSON.stringify({ type: 'host-consent-response', accepted: false }));
};

ws.onmessage = async (ev) => {
  const msg = JSON.parse(ev.data);

  switch (msg.type) {
    case 'host-registered':
      sidOut.textContent = msg.sessionId;
      otpOut.textContent = msg.otp;
      sessionBox.style.display = 'block';
      break;

    case 'incoming-request':
      requesterLabel.textContent = `Request from: ${msg.fromLabel}`;
      consentModal.style.display = 'flex'; // the mandatory consent gate
      break;

    case 'signal':
      if (msg.data.type === 'answer') {
        await pc.setRemoteDescription(msg.data);
      } else if (msg.data.candidate) {
        await pc.addIceCandidate(msg.data.candidate);
      }
      break;

    case 'client-left':
    case 'session-ended':
      endSession();
      break;
  }
};

async function startSharingAndOffer() {
  // Browser's own screen-picker is a SECOND consent step the OS/browser enforces.
  localStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
  preview.srcObject = localStream;
  preview.style.display = 'block';
  activeBanner.style.display = 'block';

  pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  localStream.getTracks().forEach(track => pc.addTrack(track, localStream));

  // DataChannel carries mouse/keyboard events sent BY the client.
  dataChannel = pc.createDataChannel('input-events');
  dataChannel.onmessage = (e) => {
    const inputEvent = JSON.parse(e.data);
    // NOTE: Actually moving the mouse / pressing keys on the real OS requires
    // a native helper process (e.g. RobotJS inside an Electron shell) because
    // browsers cannot control the OS input stack directly. That native
    // integration is intentionally out of scope for this browser-based demo.
    // Wire it up only in a trusted, locally-built native wrapper you control.
    console.log('Received input event (not applied in this browser demo):', inputEvent);
  };

  pc.onicecandidate = (e) => {
    if (e.candidate) ws.send(JSON.stringify({ type: 'signal', data: { candidate: e.candidate } }));
  };

  // If the viewer stops sharing from the browser's own "Stop sharing" bar:
  localStream.getVideoTracks()[0].onended = () => {
    endSession();
    ws.send(JSON.stringify({ type: 'disconnect-session' }));
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  ws.send(JSON.stringify({ type: 'signal', data: offer }));
}

function endSession() {
  if (localStream) localStream.getTracks().forEach(t => t.stop());
  if (pc) pc.close();
  pc = null;
  activeBanner.style.display = 'none';
  preview.style.display = 'none';
}
