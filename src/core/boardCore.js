// src/core/boardCore.js - Núcleo Funcional Puro e Inmutable

export const createInitialState = () => Object.freeze({
  version: 0,
  elements: Object.freeze({}),
  history: Object.freeze([]),
});

const appendHistory = (history, entry) =>
  Object.freeze([Object.freeze(entry), ...history].slice(0, 40));

export const applyOperation = (state, op) => {
  if (!op || !op.type) {
    return { ok: false, error: 'Operación inválida o sin tipo', state };
  }

  const nextVersion = state.version + 1;
  const timestamp = op.timestamp || Date.now();
  const user = op.user || 'Anónimo';

  switch (op.type) {
    case 'ADD_NOTE': {
      const id = op.element?.id || `note-${timestamp}-${Math.random().toString(36).slice(2, 6)}`;
      const note = Object.freeze({
        id,
        kind: 'note',
        x: Number(op.element?.x ?? 120),
        y: Number(op.element?.y ?? 120),
        width: Number(op.element?.width ?? 210),
        height: Number(op.element?.height ?? 140),
        text: String(op.element?.text ?? 'Nueva nota'),
        color: op.element?.color || '#38bdf8',
        author: user,
        lastModifiedBy: user,
        updatedAt: timestamp,
        version: nextVersion,
        conflictResolved: false,
      });

      const nextElements = Object.freeze({ ...state.elements, [id]: note });
      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'ADD_NOTE',
        user,
        version: nextVersion,
        timestamp,
        elementId: id,
      });

      return {
        ok: true,
        state: Object.freeze({ version: nextVersion, elements: nextElements, history: nextHistory }),
        event: { type: 'ADD_NOTE', elementId: id },
      };
    }

    case 'ADD_STROKE': {
      const id = op.element?.id || `stroke-${timestamp}-${Math.random().toString(36).slice(2, 6)}`;
      const points = Array.isArray(op.element?.points)
        ? Object.freeze(op.element.points.map((p) => Object.freeze({ x: Number(p.x), y: Number(p.y) })))
        : Object.freeze([]);

      if (points.length === 0) {
        return { ok: false, error: 'Trazo vacío', state };
      }

      const stroke = Object.freeze({
        id,
        kind: 'stroke',
        points,
        color: op.element?.color || '#38bdf8',
        lineWidth: Number(op.element?.lineWidth ?? 3),
        author: user,
        lastModifiedBy: user,
        updatedAt: timestamp,
        version: nextVersion,
        conflictResolved: false,
      });

      const nextElements = Object.freeze({ ...state.elements, [id]: stroke });
      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'ADD_STROKE',
        user,
        version: nextVersion,
        timestamp,
        elementId: id,
      });

      return {
        ok: true,
        state: Object.freeze({ version: nextVersion, elements: nextElements, history: nextHistory }),
        event: { type: 'ADD_STROKE', elementId: id },
      };
    }

    case 'MOVE_ELEMENT': {
      const existing = state.elements[op.elementId];
      if (!existing) {
        return { ok: false, error: 'Elemento no encontrado para mover', state };
      }

      const baseVersion = Number(op.baseVersion ?? existing.version);
      const isConflict = baseVersion < existing.version;
      const incomingTs = Number(op.timestamp ?? timestamp);

      // Last-Write-Wins (LWW) determinista
      if (isConflict && incomingTs < existing.updatedAt) {
        return {
          ok: true,
          state,
          event: { type: 'MOVE_ELEMENT', elementId: existing.id, ignoredByLWW: true },
        };
      }

      const moved = Object.freeze({
        ...existing,
        x: Number(op.x),
        y: Number(op.y),
        lastModifiedBy: user,
        updatedAt: incomingTs,
        version: nextVersion,
        conflictResolved: isConflict,
      });

      const nextElements = Object.freeze({ ...state.elements, [existing.id]: moved });
      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'MOVE_ELEMENT',
        user,
        version: nextVersion,
        timestamp: incomingTs,
        elementId: existing.id,
        conflictResolved: isConflict,
      });

      return {
        ok: true,
        state: Object.freeze({ version: nextVersion, elements: nextElements, history: nextHistory }),
        event: { type: 'MOVE_ELEMENT', elementId: existing.id, conflictResolved: isConflict },
      };
    }

    case 'UPDATE_TEXT': {
      const existing = state.elements[op.elementId];
      if (!existing || existing.kind !== 'note') {
        return { ok: false, error: 'Nota no encontrada para editar', state };
      }

      const updated = Object.freeze({
        ...existing,
        text: String(op.text ?? ''),
        lastModifiedBy: user,
        updatedAt: timestamp,
        version: nextVersion,
        conflictResolved: false,
      });

      const nextElements = Object.freeze({ ...state.elements, [existing.id]: updated });
      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'UPDATE_TEXT',
        user,
        version: nextVersion,
        timestamp,
        elementId: existing.id,
      });

      return {
        ok: true,
        state: Object.freeze({ version: nextVersion, elements: nextElements, history: nextHistory }),
        event: { type: 'UPDATE_TEXT', elementId: existing.id },
      };
    }

    case 'DELETE_ELEMENT': {
      if (!state.elements[op.elementId]) {
        return { ok: false, error: 'Elemento ya eliminado', state };
      }
      const { [op.elementId]: _removed, ...rest } = state.elements;
      const nextElements = Object.freeze(rest);
      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'DELETE_ELEMENT',
        user,
        version: nextVersion,
        timestamp,
        elementId: op.elementId,
      });

      return {
        ok: true,
        state: Object.freeze({ version: nextVersion, elements: nextElements, history: nextHistory }),
        event: { type: 'DELETE_ELEMENT', elementId: op.elementId },
      };
    }

    case 'CLEAR_STROKES': {
      const remaining = {};
      let removedCount = 0;
      for (const [id, el] of Object.entries(state.elements)) {
        if (el.kind === 'stroke') {
          removedCount += 1;
        } else {
          remaining[id] = el;
        }
      }
      if (removedCount === 0) {
        return { ok: true, state, event: { type: 'CLEAR_STROKES', count: 0 } };
      }

      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'CLEAR_STROKES',
        user,
        version: nextVersion,
        timestamp,
      });

      return {
        ok: true,
        state: Object.freeze({
          version: nextVersion,
          elements: Object.freeze(remaining),
          history: nextHistory,
        }),
        event: { type: 'CLEAR_STROKES', count: removedCount },
      };
    }

    case 'CLEAR_BOARD': {
      const nextHistory = appendHistory(state.history, {
        opId: op.opId,
        type: 'CLEAR_BOARD',
        user,
        version: nextVersion,
        timestamp,
      });

      return {
        ok: true,
        state: Object.freeze({
          version: nextVersion,
          elements: Object.freeze({}),
          history: nextHistory,
        }),
        event: { type: 'CLEAR_BOARD' },
      };
    }

    default:
      return { ok: false, error: `Operación desconocida: ${op.type}`, state };
  }
};