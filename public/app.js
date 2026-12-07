// public/app.js
const state = {
  user: '',
  roomId: '',
  color: '#38bdf8',
  tool: 'select',
  board: { version: 0, elements: {}, history: [] },
  selectedId: null,
  draggingId: null,
  dragOffset: { x: 0, y: 0 },
  drawingPoints: null,
  remoteCursors: {},
};

let ws = null;
const pendingAcks = new Map();

const canvas = document.getElementById('board-canvas');
const ctx = canvas.getContext('2d');
const cursorsLayer = document.getElementById('cursors-layer');
const toastBanner = document.getElementById('toast-banner');

const showToast = (msg) => {
  toastBanner.textContent = msg;
  toastBanner.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastBanner.classList.add('hidden'), 2600);
};

const resizeCanvas = () => {
  const rect = canvas.parentElement.getBoundingClientRect();
  canvas.width = rect.width;
  canvas.height = rect.height;
  renderCanvas();
};
window.addEventListener('resize', resizeCanvas);

const sendOperationWithAck = (op) => {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('Sin conexión con el servidor'));
      return;
    }
    const opId = `${state.user}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const timer = setTimeout(() => {
      pendingAcks.delete(opId);
      reject(new Error('Tiempo de espera agotado (Timeout ACK > 3000ms)'));
    }, 3000);

    pendingAcks.set(opId, { resolve, reject, timer });
    ws.send(JSON.stringify({ ...op, opId }));
  });
};

const connectWebSocket = () => {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => {
    document.getElementById('conn-indicator').classList.remove('offline');
    ws.send(JSON.stringify({
      type: 'JOIN_ROOM',
      roomId: state.roomId,
      user: state.user,
      color: state.color,
    }));
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'OP_ACK') {
      const pending = pendingAcks.get(msg.opId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingAcks.delete(msg.opId);
        pending.resolve(msg);
      }
      return;
    }

    if (msg.type === 'OP_REJECTED') {
      const pending = pendingAcks.get(msg.opId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingAcks.delete(msg.opId);
        pending.reject(new Error(msg.error));
      }
      showToast(`⚠️ Operación rechazada: ${msg.error}`);
      return;
    }

    if (msg.type === 'SYNC_STATE' || msg.type === 'STATE_UPDATED') {
      state.board = msg.state;
      document.getElementById('display-version').textContent = `v${state.board.version}`;
      if (msg.metrics) updateMetricsUI(msg.metrics);
      updateHistoryUI(state.board.history);
      renderCanvas();

      const lastEl = msg.lastEvent?.elementId && state.board.elements[msg.lastEvent.elementId];
      if (lastEl?.conflictResolved) {
        showToast(`⚡ Conflicto resuelto por Last-Write-Wins (${lastEl.lastModifiedBy})`);
      }
      return;
    }

    if (msg.type === 'PRESENCE_UPDATE') {
      const bar = document.getElementById('users-list');
      bar.innerHTML = msg.users
        .map((u) => `<span class="user-pill" style="border-color:${u.color}">${u.user}</span>`)
        .join('');
      if (msg.metrics) updateMetricsUI(msg.metrics);
      return;
    }

    if (msg.type === 'REMOTE_CURSOR') {
      state.remoteCursors[msg.user] = msg.payload;
      renderCursors();
    }
  };

  ws.onclose = () => {
    document.getElementById('conn-indicator').classList.add('offline');
    showToast('🔌 Desconectado. Reintentando conexión en 2s...');
    setTimeout(connectWebSocket, 2000);
  };
};

function renderCanvas() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  Object.values(state.board.elements).forEach((el) => {
    if (el.kind === 'stroke' && el.points.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = el.color;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.moveTo(el.points[0].x, el.points[0].y);
      el.points.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.stroke();
    }

    if (el.kind === 'note') {
      const w = 170, h = 110;
      ctx.save();
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = el.id === state.selectedId ? '#ffffff' : el.color;
      ctx.lineWidth = el.id === state.selectedId ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(el.x, el.y, w, h, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = el.color;
      ctx.fillRect(el.x, el.y, w, 6);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 13px Segoe UI';
      ctx.fillText(el.text.slice(0, 22), el.x + 12, el.y + 34);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px Segoe UI';
      ctx.fillText(`Autor: ${el.author} (v${el.elementVersion})`, el.x + 12, el.y + 92);
      ctx.restore();
    }
  });

  if (state.drawingPoints && state.drawingPoints.length > 1) {
    ctx.beginPath();
    ctx.strokeStyle = state.color;
    ctx.lineWidth = 3;
    ctx.moveTo(state.drawingPoints[0].x, state.drawingPoints[0].y);
    state.drawingPoints.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.stroke();
  }
}

function renderCursors() {
  cursorsLayer.innerHTML = Object.entries(state.remoteCursors)
    .map(([user, pos]) => `
      <div class="remote-cursor" style="left:${pos.x}px; top:${pos.y}px;">
        <div class="cursor-label" style="background:${pos.color}">↖ ${user}</div>
      </div>
    `)
    .join('');
}

function updateMetricsUI(metrics) {
  document.getElementById('metric-room').textContent = metrics[state.roomId] || 0;
  document.getElementById('metric-total').textContent = metrics.totalEvents || 0;
}

function updateHistoryUI(history) {
  const list = document.getElementById('history-list');
  list.innerHTML = [...history]
    .reverse()
    .map((h) => {
      const time = new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return `<li><strong>${h.user}</strong> · ${h.type}<br><small>${time} · Versión #${h.version}</small></li>`;
    })
    .join('');
}

const findNoteAt = (x, y) => {
  const notes = Object.values(state.board.elements).filter((e) => e.kind === 'note');
  return notes.reverse().find((n) => x >= n.x && x <= n.x + 170 && y >= n.y && y <= n.y + 110);
};

canvas.addEventListener('mousedown', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  if (state.tool === 'note') {
    const text = prompt('Texto de la tarjeta:', 'Nueva tarea / idea');
    if (!text) return;
    const id = `note-${Date.now()}`;
    try {
      await sendOperationWithAck({
        type: 'ADD_NOTE',
        payload: { id, x, y, text, color: state.color },
      });
    } catch (err) {
      showToast(err.message);
    }
    return;
  }

  if (state.tool === 'draw') {
    state.drawingPoints = [{ x, y }];
    return;
  }

  if (state.tool === 'select') {
    const hit = findNoteAt(x, y);
    state.selectedId = hit ? hit.id : null;
    if (hit) {
      state.draggingId = hit.id;
      state.dragOffset = { x: x - hit.x, y: y - hit.y };
    }
    renderCanvas();
  }
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = Math.round(e.clientX - rect.left);
  const y = Math.round(e.clientY - rect.top);

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'CURSOR_MOVE', payload: { x, y, color: state.color } }));
  }

  if (state.tool === 'draw' && state.drawingPoints) {
    state.drawingPoints.push({ x, y });
    renderCanvas();
  }
});

canvas.addEventListener('mouseup', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = Math.round(e.clientX - rect.left);
  const y = Math.round(e.clientY - rect.top);

  if (state.tool === 'draw' && state.drawingPoints) {
    const points = state.drawingPoints;
    state.drawingPoints = null;
    if (points.length > 2) {
      await sendOperationWithAck({
        type: 'ADD_STROKE',
        payload: { id: `stroke-${Date.now()}`, points, color: state.color },
      }).catch((err) => showToast(err.message));
    }
    return;
  }

  if (state.draggingId) {
    const target = state.board.elements[state.draggingId];
    const id = state.draggingId;
    state.draggingId = null;
    if (target) {
      await sendOperationWithAck({
        type: 'MOVE_ELEMENT',
        payload: {
          id,
          x: x - state.dragOffset.x,
          y: y - state.dragOffset.y,
          baseVersion: target.elementVersion,
        },
      }).catch((err) => showToast(err.message));
    }
  }
});

canvas.addEventListener('dblclick', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const hit = findNoteAt(e.clientX - rect.left, e.clientY - rect.top);
  if (!hit) return;
  const newText = prompt('Editar texto de la nota:', hit.text);
  if (newText && newText !== hit.text) {
    await sendOperationWithAck({
      type: 'UPDATE_TEXT',
      payload: { id: hit.id, text: newText },
    }).catch((err) => showToast(err.message));
  }
});

document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.tool = btn.dataset.tool;
  });
});

document.getElementById('btn-delete').addEventListener('click', async () => {
  if (!state.selectedId) return showToast('Selecciona una nota primero');
  await sendOperationWithAck({
    type: 'DELETE_ELEMENT',
    payload: { id: state.selectedId },
  }).catch((err) => showToast(err.message));
  state.selectedId = null;
});

document.getElementById('btn-simulate-disconnect').addEventListener('click', () => {
  if (ws) ws.close();
});

document.getElementById('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  state.user = document.getElementById('username-input').value.trim();
  state.roomId = document.getElementById('room-input').value.trim().toUpperCase();
  state.color = document.getElementById('user-color').value;

  document.getElementById('display-room').textContent = state.roomId;
  document.getElementById('login-overlay').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');

  resizeCanvas();
  connectWebSocket();
});
