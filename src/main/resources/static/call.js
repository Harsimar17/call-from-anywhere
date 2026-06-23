// ---------------------------------------------------------------------------
// Call From Anywhere - browser side (WebRTC + WebSocket signaling)
//
// This file does the real work of capturing the mic and establishing a direct
// peer-to-peer audio connection. The Java server only relays the handshake.
// ---------------------------------------------------------------------------

const roomInput  = document.getElementById('room');
const joinBtn    = document.getElementById('joinBtn');
const hangBtn    = document.getElementById('hangBtn');
const statusEl   = document.getElementById('status');
const remoteAudio = document.getElementById('remoteAudio');

// Free public STUN server. It helps each browser discover its own public
// address so the two peers can find a path to each other. No TURN server here,
// so connections across strict firewalls may fail - fine for a personal project.
const RTC_CONFIG = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

let ws;              // WebSocket to the Java signaling server
let pc;              // RTCPeerConnection - the actual audio link
let localStream;     // our microphone audio

function setStatus(text, state) {
    // state: undefined | 'connecting' | 'connected'
    statusEl.innerHTML = `<span class="dot ${state || ''}"></span>${text}`;
}

joinBtn.onclick = startCall;
hangBtn.onclick = hangUp;

async function startCall() {
    const room = roomInput.value.trim();
    if (!room) {
        alert('Please enter a room code.');
        return;
    }

    joinBtn.disabled = true;
    roomInput.disabled = true;
    setStatus('Requesting microphone...', 'connecting');

    // 1) Ask for the microphone.
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
        setStatus('Microphone access denied.');
        resetUi();
        return;
    }

    // 2) Open the signaling WebSocket to the Java server.
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/signal`);

    ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'join', room }));
        setStatus('Waiting for a friend to join...', 'connecting');
        hangBtn.disabled = false;
    };

    ws.onmessage = handleSignal;
    ws.onclose = () => setStatus('Disconnected.');
    ws.onerror = () => setStatus('Connection error.');
}

// 3) Build the peer connection and wire up its event handlers.
function createPeerConnection() {
    pc = new RTCPeerConnection(RTC_CONFIG);

    // Send our mic audio to the peer.
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));

    // When the peer's audio arrives, play it.
    pc.ontrack = (event) => {
        remoteAudio.srcObject = event.streams[0];
        setStatus('Connected - you can talk now!', 'connected');
    };

    // Trade network path candidates as they are discovered.
    pc.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({ type: 'ice', candidate: event.candidate }));
        }
    };

    pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setStatus('Call dropped.');
        }
    };
}

// 4) React to signaling messages relayed by the Java server.
async function handleSignal(message) {
    const data = JSON.parse(message.data);

    switch (data.type) {
        case 'peer-joined':
            // A second person arrived. We become the caller and send the offer.
            createPeerConnection();
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            ws.send(JSON.stringify({ type: 'offer', sdp: offer }));
            setStatus('Calling...', 'connecting');
            break;

        case 'offer':
            // We are the callee. Accept the offer and answer back.
            createPeerConnection();
            await pc.setRemoteDescription(data.sdp);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            ws.send(JSON.stringify({ type: 'answer', sdp: answer }));
            setStatus('Connecting...', 'connecting');
            break;

        case 'answer':
            await pc.setRemoteDescription(data.sdp);
            break;

        case 'ice':
            if (data.candidate) {
                try {
                    await pc.addIceCandidate(data.candidate);
                } catch (err) {
                    console.warn('Failed to add ICE candidate', err);
                }
            }
            break;

        case 'peer-left':
            setStatus('Your friend left the call.');
            break;
    }
}

function hangUp() {
    if (pc) { pc.close(); pc = null; }
    if (ws) { ws.close(); ws = null; }
    if (localStream) {
        localStream.getTracks().forEach(t => t.stop());
        localStream = null;
    }
    remoteAudio.srcObject = null;
    resetUi();
    setStatus('Call ended.');
}

function resetUi() {
    joinBtn.disabled = false;
    roomInput.disabled = false;
    hangBtn.disabled = true;
}
