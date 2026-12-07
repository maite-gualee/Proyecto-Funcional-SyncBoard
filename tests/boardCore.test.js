// tests/boardCore.test.js
import { describe, it, expect } from 'vitest';
import { createInitialRoomState, applyOperation } from '../src/core/boardCore.js';

describe('Núcleo Funcional SyncBoard (FCIS)', () => {
  it('debe agregar una nota de forma inmutable e incrementar la versión', () => {
    const initial = createInitialRoomState('SALA-01');
    const op = {
      type: 'ADD_NOTE',
      roomId: 'SALA-01',
      user: 'Maite',
      payload: { id: 'n1', x: 120, y: 150, text: 'Arquitectura FCIS', color: '#38bdf8' },
    };

    const res = applyOperation(initial, op, 1000);
    expect(res.ok).toBe(true);
    expect(res.state.version).toBe(1);
    expect(res.state.elements['n1'].text).toBe('Arquitectura FCIS');
    expect(initial.version).toBe(0);
    expect(initial.elements['n1']).toBeUndefined();
  });

  it('debe resolver conflictos de edición concurrente marcando conflictResolved', () => {
    let state = createInitialRoomState('SALA-01');
    state = applyOperation(state, {
      type: 'ADD_NOTE',
      roomId: 'SALA-01',
      user: 'Maite',
      payload: { id: 'n1', x: 100, y: 100, text: 'Idea' },
    }, 1000).state;

    state = applyOperation(state, {
      type: 'MOVE_ELEMENT',
      roomId: 'SALA-01',
      user: 'Javier',
      payload: { id: 'n1', x: 200, y: 200, baseVersion: 1 },
    }, 1005).state;

    const conflictRes = applyOperation(state, {
      type: 'MOVE_ELEMENT',
      roomId: 'SALA-01',
      user: 'Maite',
      payload: { id: 'n1', x: 300, y: 300, baseVersion: 1 },
    }, 1010);

    expect(conflictRes.ok).toBe(true);
    expect(conflictRes.state.elements['n1'].x).toBe(300);
    expect(conflictRes.state.elements['n1'].conflictResolved).toBe(true);
    expect(conflictRes.state.elements['n1'].elementVersion).toBe(3);
  });

  it('debe rechazar operaciones sobre elementos eliminados', () => {
    let state = createInitialRoomState('SALA-01');
    state = applyOperation(state, {
      type: 'ADD_NOTE',
      roomId: 'SALA-01',
      user: 'Javier',
      payload: { id: 'n1', x: 50, y: 50, text: 'Borrar' },
    }, 1000).state;

    state = applyOperation(state, {
      type: 'DELETE_ELEMENT',
      roomId: 'SALA-01',
      user: 'Maite',
      payload: { id: 'n1' },
    }, 1010).state;

    const moveDeleted = applyOperation(state, {
      type: 'MOVE_ELEMENT',
      roomId: 'SALA-01',
      user: 'Javier',
      payload: { id: 'n1', x: 90, y: 90 },
    }, 1020);

    expect(moveDeleted.ok).toBe(false);
    expect(moveDeleted.error).toContain('no existe');
  });
});
