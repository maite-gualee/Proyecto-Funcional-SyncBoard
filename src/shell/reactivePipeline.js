// src/shell/reactivePipeline.js
import { Subject, of } from 'rxjs';
import { filter, map, throttleTime, scan, catchError } from 'rxjs/operators';

export const createReactiveBus = ({ onBroadcastRoom, onUpdateMetrics }) => {
  const incomingStream$ = new Subject();

  const cursorSub = incomingStream$
    .pipe(
      filter((msg) => msg.type === 'CURSOR_MOVE'),
      throttleTime(50, undefined, { leading: true, trailing: true }),
      map((msg) => ({
        type: 'REMOTE_CURSOR',
        roomId: msg.roomId,
        user: msg.user,
        payload: msg.payload,
      })),
      catchError((err) => {
        console.error('Error en stream de cursores:', err);
        return of(null);
      })
    )
    .subscribe((event) => {
      if (event) onBroadcastRoom(event.roomId, event, event.user);
    });

  const metricsSub = incomingStream$
    .pipe(
      filter((msg) => msg.type !== 'CURSOR_MOVE'),
      scan((acc, msg) => {
        const roomCount = (acc[msg.roomId] || 0) + 1;
        return { ...acc, [msg.roomId]: roomCount, totalEvents: (acc.totalEvents || 0) + 1 };
      }, { totalEvents: 0 })
    )
    .subscribe((metrics) => {
      onUpdateMetrics(metrics);
    });

  return {
    emit: (event) => incomingStream$.next(event),
    dispose: () => {
      cursorSub.unsubscribe();
      metricsSub.unsubscribe();
      incomingStream$.complete();
    },
  };
};
