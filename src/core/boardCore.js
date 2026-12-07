// src/core/boardCore.js

export const createInitialRoomState = (roomId) => Object.freeze({
  roomId,
  version: 0,
  elements: Object.freeze({}),
  history: Object.freeze([]),
});

export const validateOperation = (op) => {
  if (!op || typeof op !== 'object') return { valid: false, error: 'Operación inválida' };
  if (!op.type || !op.user || !op.roomId) {
    return { valid: false, error: 'Faltan campos obligatorios (type, user, roomId)' };
  }
  const validTypes = ['ADD_NOTE', 'MOVE_ELEMENT', 'UPDATE_TEXT', 'DELETE_ELEMENT', 'ADD_STROKE'];
  if (!validTypes.includes(op.type)) {
    return { valid: false, error: `Tipo de operación no soportado: ${op.type}` };
  }
  return { valid: true };
};

export const applyOperation = (state, op, timestamp) => {
  const validation = validateOperation(op);
  if (!validation.valid) {
    return { ok: false, error: validation.error, state };
  }

  const nextVersion = state.version + 1;
  let nextElements = { ...state.elements };

  switch (op.type) {
    case 'ADD_NOTE': {
      const { id, x, y, text, color } = op.payload;
      if (!id) return { ok: false, error: 'ID de nota requerido', state };
      nextElements[id] = Object.freeze({
        id,
        kind: 'note',
        x: Number(x) || 100,
        y: Number(y) || 100,
        text: String(text || 'Nueva idea'),
        color: color || '#38bdf8',
        author: op.user,
        elementVersion: 1,
        updatedAt: timestamp,
      });
      break;
    }

    case 'ADD_STROKE': {
      const { id, points, color } = op.payload;
      if (!id || !Array.isArray(points)) return { ok: false, error: 'Trazo inválido', state };
      nextElements[id] = Object.freeze({
        id,
        kind: 'stroke',
        points: Object.freeze([...points]),
        color: color || '#f472b6',
        author: op.user,
        elementVersion: 1,
        updatedAt: timestamp,
      });
      break;
    }

    case 'MOVE_ELEMENT': {
      const { id, x, y, baseVersion } = op.payload;
      const current = nextElements[id];
      if (!current) return { ok: false, error: 'Elemento no existe o fue eliminado', state };

      const conflictResolved = typeof baseVersion === 'number' && baseVersion < current.elementVersion;

      nextElements[id] = Object.freeze({
        ...current,
        x: Number(x),
        y: Number(y),
        elementVersion: current.elementVersion + 1,
        updatedAt: timestamp,
        lastModifiedBy: op.user,
        conflictResolved,
      });
      break;
    }

    case 'UPDATE_TEXT': {
      const { id, text } = op.payload;
      const current = nextElements[id];
      if (!current || current.kind !== 'note') {
        return { ok: false, error: 'Nota no encontrada', state };
      }
      nextElements[id] = Object.freeze({
        ...current,
        text: String(text),
        elementVersion: current.elementVersion + 1,
        updatedAt: timestamp,
        lastModifiedBy: op.user,
      });
      break;
    }

    case 'DELETE_ELEMENT': {
      const { id } = op.payload;
      if (!nextElements[id]) {
        return { ok: false, error: 'El elemento ya fue eliminado', state };
      }
      delete nextElements[id];
      break;
    }
  }

  const historyEntry = Object.freeze({
    version: nextVersion,
    type: op.type,
    user: op.user,
    elementId: op.payload?.id,
    timestamp,
  });

  const nextHistory = Object.freeze([...state.history.slice(-29), historyEntry]);

  const nextState = Object.freeze({
    ...state,
    version: nextVersion,
    elements: Object.freeze(nextElements),
    history: nextHistory,
  });

  return { ok: true, state: nextState, event: historyEntry };
};
