// src/shell/server.js
import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { createInitialRoomState, applyOperation } from '../core/boardCore.js';
import { createReactiveBus } from './reactivePipeline.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, '../../public')));

const rooms = new Map();
let currentMetrics = { totalEvents: 0 };

const getOrCreateRoom = (roomId) => {
  const cleanId = String(roomId).trim().toUpperCase();
  if (!rooms.has(cleanId)) {
    rooms.set(cleanId, {
      state: createInitialRoomState(cleanId),
      clients: new Map(),
    });
  }
  return rooms.get(cleanId);
};

const broadcastToRoom = (roomId, data, excludeUser = null) => {
  const room = rooms.get(roomId);
  if (!room) return;
  const serialized = JSON.stringify(data);
  for (const [clientWs, info] of room.clients.entries()) {
    if (clientWs.readyState === 1 && info.user !== excludeUser) {
      clientWs.send(serialized);
    }
  }
};

const reactiveBus = createReactiveBus({
  onBroadcastRoom: (roomId, event, excludeUser) => broadcastToRoom(roomId, event, excludeUser),
  onUpdateMetrics: (metrics) => {
    currentMetrics = metrics;
  },
});

const broadcastPresence = (roomId) => {
  const room = rooms.get(roomId);
  if (!room) return;
  const users = Array.from(room.clients.values());
  broadcastToRoom(roomId, { type: 'PRESENCE_UPDATE', users, metrics: currentMetrics });
};

wss.on('connection', (ws) => {
  let activeRoomId = null;
  let activeUser = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: 'ERROR', message: 'JSON malformado' }));
      return;
    }

    if (msg.type === 'JOIN_ROOM') {
      const roomId = String(msg.roomId || '').trim().toUpperCase();
      const user = String(msg.user || '').trim();
      if (!roomId || !user) {
        ws.send(JSON.stringify({ type: 'ERROR', message: 'Sala y usuario requeridos' }));
        return;
      }

      activeRoomId = roomId;
      activeUser = user;
      const room = getOrCreateRoom(roomId);
      room.clients.set(ws, { user, color: msg.color || '#38bdf8' });

      ws.send(JSON.stringify({
        type: 'SYNC_STATE',
        state: room.state,
        metrics: currentMetrics,
      }));
      broadcastPresence(roomId);
      return;
    }

    if (!activeRoomId || !activeUser) return;
    msg.roomId = activeRoomId;
    msg.user = activeUser;

    if (msg.type === 'CURSOR_MOVE') {
      reactiveBus.emit(msg);
      return;
    }

    const room = getOrCreateRoom(activeRoomId);
    const result = applyOperation(room.state, msg, Date.now());

    reactiveBus.emit(msg);

    if (!result.ok) {
      ws.send(JSON.stringify({ type: 'OP_REJECTED', opId: msg.opId, error: result.error }));
      return;
    }

    room.state = result.state;

    ws.send(JSON.stringify({
      type: 'OP_ACK',
      opId: msg.opId,
      version: room.state.version,
    }));

    broadcastToRoom(activeRoomId, {
      type: 'STATE_UPDATED',
      state: room.state,
      lastEvent: result.event,
      metrics: currentMetrics,
    });
  });

  ws.on('close', () => {
    if (activeRoomId && rooms.has(activeRoomId)) {
      const room = rooms.get(activeRoomId);
      room.clients.delete(ws);
      broadcastPresence(activeRoomId);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 SyncBoard corriendo en http://localhost:${PORT}`);
});
