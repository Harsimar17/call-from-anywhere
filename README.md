# 📞 Call From Anywhere

A peer-to-peer voice calling web app. Two people open the page, enter the same
room code, and talk to each other in real time — the audio travels **directly
between the two browsers**.

## Tech

- **Spring Boot 3** (Java 17) — WebSocket **signaling server**
- **WebRTC** (browser-native) — captures the mic and carries the live audio
- **Google STUN** — helps the two peers find each other across NAT

The Java server is a *switchboard*: it only relays the WebRTC handshake
(offer / answer / ICE candidates) between the two browsers. Once they're
connected, audio is peer-to-peer and the server is no longer in the path.

## Architecture

```
Browser A  <====== direct P2P WebRTC audio ======>  Browser B
    \                                                  /
     \---> Spring Boot signaling server (/signal) <---/
              relays offer / answer / ice only
```

## Run it

```bash
mvn spring-boot:run
```

Then open **http://localhost:8080** in two browser tabs (or two devices on the
same WiFi — use your machine's LAN IP, e.g. `http://192.168.1.20:8080`).

1. Type the same room code in both tabs.
2. Click **Join & Call** in each.
3. Allow microphone access.
4. You're connected — talk!

## Known limitation (intentional)

There is no TURN server, only STUN. On the same network or most home networks
this works fine. Across strict corporate/firewalled networks the direct
connection can fail — adding a TURN relay (e.g. `coturn`) would fix that and is
the natural next step.

## Possible next steps

- Add a TURN server for reliable cross-network calls
- Mute / unmute button
- Text chat alongside the call
- Video (just request `video: true` in `getUserMedia`)
- User accounts and a contact list
