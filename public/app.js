// public/app.js - Cliente Interactivo de SyncBoard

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
  manualLeave: false,
};

let ws = null;
let reconnectTimer = null;
const pendingAcks = new Map();

const loginScreen = document.getElementById('login-screen');
const appShell = document.getElementById('app-shell');
const canvas = document.getElementById('board-canvas');
const ctx = canvas.getContext('2d');
const cursorsLayer = document.getElementById('cursors-layer');
const toastBanner = document.getElementById('toast-banner');

const showToast = (msg) => {
  toastBanner.textContent = msg;
  toastBanner.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastBanner.classList.add('hidden'), 2800);
};

const resizeCanvas = () => {
  if (!canvas.parentElement) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  canvas.width = rect.width;
  canvas.height = rect.height;
  renderCanvas();
};
window.addEventListener('resize', resizeCanvas);

const setActiveTool = (tool) => {
  state.tool = tool;
  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  canvas.style.cursor = tool === 'draw' ? 'crosshair' : tool === 'note' ? 'copy' : 'default';
};

// Envío de operaciones con promesa y ACK del servidor
const sendOperationWithAck = (op) => {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('Sin conexión con el servidor'));
      return;
    }
    const opId = `${state.user}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const timer = setTimeout(() => {
      pendingAcks.delete(opId);
      reject(new Error('Timeout esperando confirmación del servidor'));
    }, 3500);

    pendingAcks.set(opId, { resolve, reject, timer });
    ws.send(JSON.stringify({ ...op, opId }));
  });
};

const updateMetricsUI = (metrics) => {
  if (!metrics) return;
  document.getElementById('metric-room-ops').textContent = metrics.roomOps ?? 0;
  document.getElementById('metric-global-ops').textContent = metrics.globalOps ?? 0;
};

const updateHistoryUI = (history = []) => {
  const list = document.getElementById('history-list');
  list.innerHTML = history
    .map((h) => {
      const time = new Date(h.timestamp).toLocaleTimeString('es-EC', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      return `
        <li class="history-item">
          <strong>${h.user}</strong> · ${h.type}
          <span class="history-meta">${time} · Versión #${h.version}</span>
        </li>
      `;
    })
    .join('');
};

const renderCursors = () => {
  cursorsLayer.innerHTML = Object.entries(state.remoteCursors)
    .map(
      ([user, pos]) => `
      <div class="remote-cursor" style="left:${pos.x}px;top:${pos.y}px;">
        <span class="cursor-tag" style="background:${pos.color || '#38bdf8'}">${user}</span>
      </div>
    `
    )
    .join('');
};

const wrapText = (text, maxWidth) => {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
};

const renderCanvas = () => {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const elements = Object.values(state.board?.elements || {});

  // 1. Dibujar trazos a lápiz
  for (const el of elements) {
    if (el.kind !== 'stroke' || !el.points?.length) continue;
    ctx.save();
    ctx.strokeStyle = el.color || '#38bdf8';
    ctx.lineWidth = el.lineWidth || 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    el.points.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // Trazo en progreso local
  if (state.drawingPoints && state.drawingPoints.length > 0) {
    ctx.save();
    ctx.strokeStyle = state.color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    state.drawingPoints.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // 2. Dibujar notas adhesivas
  for (const el of elements) {
    if (el.kind !== 'note') continue;
    const isSelected = el.id === state.selectedId;
    const w = el.width || 210;
    const h = el.height || 140;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = isSelected ? '#ffffff' : el.color || '#38bdf8';
    ctx.lineWidth = isSelected ? 2.5 : 1.5;

    ctx.beginPath();
    ctx.roundRect(el.x, el.y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    // Barra superior de color de la nota
    ctx.fillStyle = el.color || '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(el.x, el.y, w, 8, [12, 12, 0, 0]);
    ctx.fill();

    // Texto de la nota
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 14px Segoe UI, sans-serif';
    const lines = wrapText(el.text, w - 24);
    lines.slice(0, 4).forEach((ln, i) => {
      ctx.fillText(ln, el.x + 12, el.y + 32 + i * 20);
    });

    // Pie con autor y versión
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px Segoe UI, sans-serif';
    ctx.fillText(`Autor: ${el.lastModifiedBy || el.author} (v${el.version})`, el.x + 12, el.y + h - 12);
    ctx.restore();
  }
};

const findNoteAt = (x, y) => {
  const notes = Object.values(state.board?.elements || {}).filter((el) => el.kind === 'note');
  return [...notes].reverse().find((n) => {
    const w = n.width || 210;
    const h = n.height || 140;
    return x >= n.x && x <= n.x + w && y >= n.y && y <= n.y + h;
  });
};

// Conexión WebSocket
const connectWebSocket = () => {
  clearTimeout(reconnectTimer);
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);

  ws.onopen = () => {
    document.getElementById('conn-indicator').classList.remove('offline');
    ws.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        roomId: state.roomId,
        user: state.user,
        color: state.color,
      })
    );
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
      showToast(`⚠️ ${msg.error}`);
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
    if (state.manualLeave) return;
    showToast('🔌 Desconectado. Reintentando conexión en 2s...');
    reconnectTimer = setTimeout(connectWebSocket, 2000);
  };
};

// LOGIN Y CAMBIO DE SALA
document.querySelectorAll('.color-swatch').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.color-swatch').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.color = btn.dataset.color;
  });
});

document.getElementById('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const userVal = document.getElementById('input-user').value.trim();
  const roomVal = document.getElementById('input-room').value.trim().toUpperCase();
  if (!userVal || !roomVal) return;

  state.user = userVal;
  state.roomId = roomVal;
  state.manualLeave = false;
  state.selectedId = null;
  state.remoteCursors = {};
  state.board = { version: 0, elements: {}, history: [] };

  document.getElementById('display-room').textContent = state.roomId;
  document.getElementById('display-version').textContent = 'v0';
  document.getElementById('history-list').innerHTML = '';

  loginScreen.classList.add('hidden');
  appShell.classList.remove('hidden');
  resizeCanvas();
  connectWebSocket();
});

// Botón Cambiar de Sala: cierra sesión actual limpio y regresa al login
document.getElementById('btn-change-room').addEventListener('click', () => {
  state.manualLeave = true;
  clearTimeout(reconnectTimer);
  if (ws) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'LEAVE_ROOM' }));
    }
    ws.close(1000, 'Cambio de sala');
    ws = null;
  }
  state.selectedId = null;
  state.remoteCursors = {};
  cursorsLayer.innerHTML = '';
  appShell.classList.add('hidden');
  loginScreen.classList.remove('hidden');
});

// HERRAMIENTAS DE LA BARRA SUPERIOR
document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
});

// Borrar Nota seleccionada (o la última nota creada si no hay selección)
document.getElementById('btn-delete-note').addEventListener('click', async () => {
  const notes = Object.values(state.board?.elements || {}).filter((el) => el.kind === 'note');
  const targetId = state.selectedId || notes[notes.length - 1]?.id;
  if (!targetId) {
    showToast('Selecciona una nota para eliminarla');
    return;
  }
  try {
    await sendOperationWithAck({ type: 'DELETE_ELEMENT', elementId: targetId });
    if (state.selectedId === targetId) state.selectedId = null;
    showToast('🗑️ Nota eliminada');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

// Borrar solo los trazos a lápiz
document.getElementById('btn-clear-strokes').addEventListener('click', async () => {
  try {
    await sendOperationWithAck({ type: 'CLEAR_STROKES' });
    showToast('🧽 Trazos a lápiz eliminados');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

// Borrar toda la pizarra
document.getElementById('btn-clear-all').addEventListener('click', async () => {
  try {
    await sendOperationWithAck({ type: 'CLEAR_BOARD' });
    state.selectedId = null;
    showToast('🧹 Pizarra limpiada por completo');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

// Simular Corte de Red
document.getElementById('btn-simulate-cut').addEventListener('click', () => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
});

// EVENTOS DEL CANVAS
canvas.addEventListener('mousedown', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  if (state.tool === 'note') {
    const text = prompt('Escribe el contenido de la nota:', 'Idea clave de SyncBoard');
    if (text && text.trim()) {
      try {
        await sendOperationWithAck({
          type: 'ADD_NOTE',
          element: { x: Math.max(10, x - 90), y: Math.max(10, y - 40), text: text.trim(), color: state.color },
        });
        setActiveTool('select');
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    }
    return;
  }

  if (state.tool === 'draw') {
    state.drawingPoints = [{ x, y }];
    renderCanvas();
    return;
  }

  // Modo Mover / Seleccionar
  const hit = findNoteAt(x, y);
  if (hit) {
    state.selectedId = hit.id;
    state.draggingId = hit.id;
    state.dragOffset = { x: x - hit.x, y: y - hit.y };
  } else {
    state.selectedId = null;
  }
  renderCanvas();
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'CURSOR_MOVE', x, y }));
  }

  if (state.tool === 'draw' && state.drawingPoints) {
    state.drawingPoints.push({ x, y });
    renderCanvas();
    return;
  }

  if (state.draggingId && state.board.elements[state.draggingId]) {
    const note = state.board.elements[state.draggingId];
    state.board = {
      ...state.board,
      elements: {
        ...state.board.elements,
        [note.id]: { ...note, x: x - state.dragOffset.x, y: y - state.dragOffset.y },
      },
    };
    renderCanvas();
  }
});

canvas.addEventListener('mouseup', async () => {
  if (state.tool === 'draw' && state.drawingPoints) {
    const pts = state.drawingPoints;
    state.drawingPoints = null;
    if (pts.length > 1) {
      try {
        await sendOperationWithAck({
          type: 'ADD_STROKE',
          element: { points: pts, color: state.color, lineWidth: 3 },
        });
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    }
    renderCanvas();
    return;
  }

  if (state.draggingId) {
    const movedNote = state.board.elements[state.draggingId];
    const dragId = state.draggingId;
    state.draggingId = null;
    if (movedNote) {
      try {
        await sendOperationWithAck({
          type: 'MOVE_ELEMENT',
          elementId: dragId,
          x: movedNote.x,
          y: movedNote.y,
          baseVersion: movedNote.version,
        });
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    }
  }
});

canvas.addEventListener('dblclick', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const hit = findNoteAt(e.clientX - rect.left, e.clientY - rect.top);
  if (!hit) return;

  const updatedText = prompt('Editar texto de la nota:', hit.text);
  if (updatedText !== null && updatedText.trim()) {
    try {
      await sendOperationWithAck({
        type: 'UPDATE_TEXT',
        elementId: hit.id,
        text: updatedText.trim(),
      });
    } catch (err) {
      showToast(`⚠️ ${err.message}`);
    }
  }
});