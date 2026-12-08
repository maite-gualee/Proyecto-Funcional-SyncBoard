// src/shell/server.js - Capa Imperativa Express + ws
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { createSyncBoardPipeline } from './reactivePipeline.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, '../../public')));

const pipeline = createSyncBoardPipeline();

pipeline.outgoing$.subscribe(({ ws, payload }) => {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
});

let clientSeq = 0;

wss.on('connection', (ws) => {
  const clientId = `client-${++clientSeq}`;
  const session = { roomId: null, user: '', color: '#38bdf8' };

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'LEAVE_ROOM') {
        pipeline.handleDisconnect(clientId, session);
        return;
      }
      pipeline.incoming$.next({ clientId, ws, msg, session });
    } catch (err) {
      ws.send(JSON.stringify({ type: 'OP_REJECTED', error: 'JSON inválido' }));
    }
  });

  ws.on('close', () => {
    pipeline.handleDisconnect(clientId, session);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 SyncBoard corriendo en http://localhost:${PORT}`);
});