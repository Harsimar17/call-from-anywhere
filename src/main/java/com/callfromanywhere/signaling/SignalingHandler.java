package com.callfromanywhere.signaling;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The signaling "switchboard".
 *
 * This server never touches audio. Its only job is to relay WebRTC handshake
 * messages (offer / answer / ice-candidate) between the two browsers that have
 * joined the same room. Once the handshake completes, audio flows directly
 * peer-to-peer between the browsers and this server is no longer involved.
 *
 * Message protocol (JSON over the WebSocket):
 *   from client on connect:  { "type": "join",  "room": "abc" }
 *   relayed to the other peer: { "type": "offer"  | "answer" | "ice", ... }
 *   server -> client info:   { "type": "peer-joined" }   // a second person arrived
 */
@Component
public class SignalingHandler extends TextWebSocketHandler {

    private final ObjectMapper mapper = new ObjectMapper();

    /** room id -> the sessions currently in that room */
    private final Map<String, Set<WebSocketSession>> rooms = new ConcurrentHashMap<>();

    /** session id -> the room it belongs to (for cleanup on disconnect) */
    private final Map<String, String> sessionRoom = new ConcurrentHashMap<>();

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        JsonNode node = mapper.readTree(message.getPayload());
        String type = node.path("type").asText();

        if ("join".equals(type)) {
            join(session, node.path("room").asText());
            return;
        }

        // Anything else (offer/answer/ice) is just forwarded to the other peer(s).
        relayToPeers(session, message);
    }

    private void join(WebSocketSession session, String room) throws IOException {
        if (room == null || room.isBlank()) {
            room = "lobby";
        }
        rooms.computeIfAbsent(room, r -> ConcurrentHashMap.newKeySet()).add(session);
        sessionRoom.put(session.getId(), room);

        // Tell everyone already in the room that a new peer arrived, so the
        // existing peer knows to kick off the WebRTC offer.
        for (WebSocketSession other : rooms.get(room)) {
            if (other != session && other.isOpen()) {
                other.sendMessage(new TextMessage("{\"type\":\"peer-joined\"}"));
            }
        }
    }

    private void relayToPeers(WebSocketSession session, TextMessage message) throws IOException {
        String room = sessionRoom.get(session.getId());
        if (room == null) {
            return;
        }
        Set<WebSocketSession> peers = rooms.get(room);
        if (peers == null) {
            return;
        }
        for (WebSocketSession peer : peers) {
            if (peer != session && peer.isOpen()) {
                peer.sendMessage(message);
            }
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        String room = sessionRoom.remove(session.getId());
        if (room == null) {
            return;
        }
        Set<WebSocketSession> peers = rooms.get(room);
        if (peers != null) {
            peers.remove(session);
            // Let the remaining peer know the call dropped.
            for (WebSocketSession peer : peers) {
                if (peer.isOpen()) {
                    try {
                        peer.sendMessage(new TextMessage("{\"type\":\"peer-left\"}"));
                    } catch (IOException ignored) {
                    }
                }
            }
            if (peers.isEmpty()) {
                rooms.remove(room);
            }
        }
    }
}
