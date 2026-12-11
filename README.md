# Secure Remote Desktop — Educational Prototype

ឯកសារនេះពន្យល់ពីស្ថាបត្យកម្ម និងវិធីដំណើរការកម្មវិធីគំរូនេះ តាមលក្ខខណ្ឌក្នុង `prompt_remote_desktop.md`។

## ១. ស្ថាបត្យកម្ម (Workflow)

```
 Host (browser)              Signaling Server              Client (browser)
      │                          (Node.js/ws)                      │
      │──host-register─────────────▶│                               │
      │◀── sessionId + OTP ─────────│                               │
      │        (shown to host, shared out-of-band, e.g. phone call) │
      │                              │◀───client-request(sid, otp)──│
      │◀──incoming-request───────────│                               │
      │   [HOST sees Accept/Decline popup — nothing else happens    │
      │    until the host clicks Accept]                            │
      │──host-consent-response(accepted)──▶│                        │
      │                              │──connection-accepted────────▶│
      │ (now captures screen via browser's getDisplayMedia,         │
      │  creates WebRTC PeerConnection + DataChannel)                │
      │──signal(offer)──────────────▶│──signal(offer)───────────────▶│
      │◀─signal(answer)──────────────│◀──signal(answer)──────────────│
      │◀────ICE candidates exchanged both ways via the server───────▶│
      │                                                              │
      │═══════ Direct, DTLS-encrypted WebRTC P2P connection ════════│
      │   Video: host's screen → client                             │
      │   DataChannel: client's mouse/keyboard → host (log only)    │
```

**ចំណុចសំខាន់៖** server (`server.js`) គ្រាន់តែជា "អ្នកណែនាំផ្លូវ" (signaling) ប៉ុណ្ណោះ។ វាមិនឃើញ ឬប៉ះពាល់រូបភាពអេក្រង់ ឬព្រឹត្តិការណ៍ mouse/keyboard ដែលហូរដោយផ្ទាល់រវាង Host និង Client តាម WebRTC (encrypted) ទេ។

## ២. របៀបដែលលក្ខខណ្ឌសុវត្ថិភាពនីមួយៗត្រូវបានអនុវត្ត

| លក្ខខណ្ឌក្នុង prompt | កន្លែងអនុវត្តក្នុងកូដ |
|---|---|
| Session ID + OTP ថ្មីរាល់ដង | `server.js` → `randomSessionId()`, `randomOtp()`, TTL 5 នាទី |
| ការយល់ព្រមច្បាស់លាស់ (Explicit Consent) | `server.js` block លើ `signal` រហូតដល់ `approved = true`; `host.js` បង្ហាញ `#consentModal` |
| Encryption | WebRTC ប្រើ DTLS/SRTP ដោយស្វ័យប្រវត្តិ (built-in, មិនអាចបិទបាន) |
| សញ្ញាបង្ហាញ + Disconnect ភ្លាមៗ | `host.js` → `#activeBanner` + `killSwitchBtn` → `endSession()` |

## ៣. របៀបដំណើរការសាកល្បង (Local Demo)

```bash
npm install
npm start
# បើក http://localhost:8080/host.html ក្នុងថេបមួយ
# បើក http://localhost:8080/client.html ក្នុងថេបមួយទៀត (ឬកុំព្យូទ័រផ្សេង ប្រសិនបើ deploy លើ server ដែលមាន IP សាធារណៈ/HTTPS)
```

**ចំណាំសុវត្ថិភាពសម្រាប់ប្រើក្រៅ localhost៖** `getDisplayMedia` និង WebRTC ទាមទារ **HTTPS** (លើកលែង localhost)។ ត្រូវដាក់ server នេះពីក្រោយ reverse proxy ដែលមាន TLS certificate (ឧ. Caddy, nginx+certbot) មុននឹងប្រើជាមួយម៉ាស៊ីនពីរផ្សេងគ្នាពិតប្រាកដ។

## ៤. អ្វីដែលមិនទាន់បានអនុវត្ត (ចំពោះអ្នកសិក្សា)

- **OS-level mouse/keyboard injection**: ក្នុង browser demo នេះ ព្រឹត្តិការណ៍ mouse/keyboard ត្រូវបាន log ប៉ុណ្ណោះ មិនបានអនុវត្តលើ OS ពិតទេ ព្រោះ browser មិនអនុញ្ញាតឱ្យវេបសាយគ្រប់គ្រង OS input ដោយផ្ទាល់។ ការធ្វើបែបនេះពិតប្រាកដតម្រូវឱ្យសាងសង់ជា **native desktop app** (ឧ. Electron + `robotjs`, ឬ Python + `pyautogui`) ដែលដំណើរការក្រៅ sandbox របស់ browser។ ប្រសិនបើអ្នកសាងសង់ផ្នែកនេះ សូមរក្សាគោលការណ៍ដូចគ្នា៖ អនុវត្តតែក្រោយពេលទទួល Accept ប៉ុណ្ណោះ និងបង្ហាញ kill switch ជានិច្ច។
- **Authentication បន្ថែម** ដូចជា 2FA សម្រាប់ Unattended Access, allow-list ឧបករណ៍ដែលទុកចិត្ត (public-key pairing) ជំនួសការវាយ OTP រាល់ដង — អាចបន្ថែមជំហានក្រោយ។
- **TURN server** សម្រាប់ករណី NAT/Firewall តឹងរឹង (បច្ចុប្បន្នប្រើតែ STUN public server របស់ Google សម្រាប់សាកល្បង)។

## ៥. បច្ចេកវិទ្យាដែលបានប្រើ

- **Node.js + `ws`** — signaling server
- **WebRTC** (`getDisplayMedia`, `RTCPeerConnection`, `RTCDataChannel`) — video stream + input channel, encrypted by default (DTLS/SRTP)
- Vanilla HTML/JS នៅភាគី client (មិនប្រើ framework ដើម្បីងាយស្រួលតាមដានលំហូរ)
