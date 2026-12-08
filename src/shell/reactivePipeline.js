// src/shell/reactivePipeline.js - Pipeline Reactivo con RxJS
import { Subject } from 'rxjs';
import { filter, map, tap } from 'rxjs/operators';
import { createInitialState, applyOperation } from '../core/boardCore.js';

export const createSyncBoardPipeline = () => {
  const rooms = new Map();
  let globalOpsCount = 0;

  const incoming$ = new Subject();
  const outgoing$ = new Subject();

  const getOrCreateRoom = (roomId) => {
    const key = String(roomId || 'GENERAL').trim().toUpperCase();
    if (!rooms.has(key)) {
      rooms.set(key, {
        roomId: key,
        state: createInitialState(),
        clients: new Map(),
        opsCount: 0,
      });
    }
    return rooms.get(key);
  };

  const getMetrics = (room) => ({
    roomOps: room.opsCount,
    globalOps: globalOpsCount,
    activeUsers: room.clients.size,
  });

  const broadcastToRoom = (room, payload, excludeClientId = null) => {
    for (const [cid, client] of room.clients.entries()) {
      if (excludeClientId && cid === excludeClientId) continue;
      outgoing$.next({ ws: client.ws, payload });
    }
  };

  const broadcastPresence = (room) => {
    const users = Array.from(room.clients.values()).map((c) => ({
      clientId: c.clientId,
      user: c.user,
      color: c.color,
    }));
    broadcastToRoom(room, {
      type: 'PRESENCE_UPDATE',
      roomId: room.roomId,
      users,
      metrics: getMetrics(room),
    });
  };

  // Flujo JOIN_ROOM
  incoming$
    .pipe(
      filter(({ msg }) => msg?.type === 'JOIN_ROOM'),
      tap(({ clientId, ws, msg, session }) => {
        const room = getOrCreateRoom(msg.roomId);
        session.roomId = room.roomId;
        session.user = String(msg.user || 'Invitado').trim();
        session.color = msg.color || '#38bdf8';

        room.clients.set(clientId, {
          clientId,
          ws,
          user: session.user,
          color: session.color,
        });

        outgoing$.next({
          ws,
          payload: {
            type: 'SYNC_STATE',
            roomId: room.roomId,
            state: room.state,
            metrics: getMetrics(room),
          },
        });

        broadcastPresence(room);
      })
    )
    .subscribe();

  // Flujo CURSOR_MOVE
  incoming$
    .pipe(
      filter(({ msg, session }) => msg?.type === 'CURSOR_MOVE' && Boolean(session.roomId)),
      tap(({ clientId, msg, session }) => {
        const room = getOrCreateRoom(session.roomId);
        broadcastToRoom(
          room,
          {
            type: 'REMOTE_CURSOR',
            user: session.user,
            payload: { x: msg.x, y: msg.y, color: session.color },
          },
          clientId
        );
      })
    )
    .subscribe();

  // Flujo Operaciones Funcionales sobre el Tablero
  const BOARD_OPS = new Set([
    'ADD_NOTE',
    'ADD_STROKE',
    'MOVE_ELEMENT',
    'UPDATE_TEXT',
    'DELETE_ELEMENT',
    'CLEAR_STROKES',
    'CLEAR_BOARD',
  ]);

  incoming$
    .pipe(
      filter(({ msg, session }) => BOARD_OPS.has(msg?.type) && Boolean(session.roomId)),
      map(({ ws, msg, session }) => {
        const room = getOrCreateRoom(session.roomId);
        const result = applyOperation(room.state, {
          ...msg,
          user: session.user,
          timestamp: Date.now(),
        });
        return { ws, msg, room, result };
      }),
      tap(({ ws, msg, room, result }) => {
        if (!result.ok) {
          outgoing$.next({
            ws,
            payload: { type: 'OP_REJECTED', opId: msg.opId, error: result.error },
          });
          return;
        }

        room.state = result.state;
        room.opsCount += 1;
        globalOpsCount += 1;

        outgoing$.next({
          ws,
          payload: { type: 'OP_ACK', opId: msg.opId, version: room.state.version },
        });

        broadcastToRoom(room, {
          type: 'STATE_UPDATED',
          state: room.state,
          lastEvent: result.event,
          metrics: getMetrics(room),
        });
      })
    )
    .subscribe();

  const handleDisconnect = (clientId, session) => {
    if (!session.roomId) return;
    const room = rooms.get(session.roomId);
    if (!room) return;
    room.clients.delete(clientId);
    broadcastPresence(room);
    session.roomId = null;
  };

  return {
    incoming$,
    outgoing$,
    handleDisconnect,
    rooms,
  };
};