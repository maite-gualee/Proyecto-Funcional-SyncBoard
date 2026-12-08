import { describe, it, expect } from 'vitest';
import { createInitialState, applyOperation } from '../src/core/boardCore.js';

describe('SyncBoard Functional Core', () => {
  it('crea estado inicial inmutable en versión 0', () => {
    const state = createInitialState();
    expect(state.version).toBe(0);
    expect(Object.isFrozen(state)).toBe(true);
  });

  it('agrega notas y trazos sin mutar el estado previo', () => {
    const s0 = createInitialState();
    const r1 = applyOperation(s0, {
      opId: 'op-1',
      type: 'ADD_NOTE',
      user: 'Maite',
      element: { id: 'n1', text: 'Hola UPSE', x: 50, y: 60 },
    });
    expect(r1.ok).toBe(true);
    expect(r1.state.version).toBe(1);
    expect(s0.version).toBe(0);

    const r2 = applyOperation(r1.state, {
      opId: 'op-2',
      type: 'ADD_STROKE',
      user: 'David',
      element: { id: 'st1', points: [{ x: 10, y: 10 }, { x: 40, y: 40 }] },
    });
    expect(r2.ok).toBe(true);
    expect(r2.state.version).toBe(2);
    expect(Object.keys(r2.state.elements)).toHaveLength(2);
  });

  it('permite borrar solo trazos manteniendo las notas intactas', () => {
    let state = createInitialState();
    state = applyOperation(state, {
      type: 'ADD_NOTE',
      user: 'Maite',
      element: { id: 'n1', text: 'Conservar nota' },
    }).state;
    state = applyOperation(state, {
      type: 'ADD_STROKE',
      user: 'David',
      element: { id: 'st1', points: [{ x: 0, y: 0 }, { x: 20, y: 20 }] },
    }).state;

    const cleared = applyOperation(state, { type: 'CLEAR_STROKES', user: 'David' });
    expect(cleared.ok).toBe(true);
    expect(cleared.state.elements['n1']).toBeDefined();
    expect(cleared.state.elements['st1']).toBeUndefined();
  });

  it('resuelve conflictos concurrentes de movimiento mediante Last-Write-Wins', () => {
    let state = createInitialState();
    state = applyOperation(state, {
      type: 'ADD_NOTE',
      user: 'Maite',
      element: { id: 'n1', x: 10, y: 10 },
    }).state;

    state = applyOperation(state, {
      type: 'MOVE_ELEMENT',
      user: 'Maite',
      elementId: 'n1',
      x: 100,
      y: 100,
      baseVersion: 1,
      timestamp: 2000,
    }).state;

    const concurrent = applyOperation(state, {
      type: 'MOVE_ELEMENT',
      user: 'David',
      elementId: 'n1',
      x: 250,
      y: 250,
      baseVersion: 1,
      timestamp: 3000,
    });

    expect(concurrent.ok).toBe(true);
    expect(concurrent.state.elements['n1'].conflictResolved).toBe(true);
    expect(concurrent.state.elements['n1'].x).toBe(250);
  });
});