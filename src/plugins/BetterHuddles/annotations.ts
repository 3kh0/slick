import type { CallState } from './huddleCall.ts';
import type { DrawingEvent, DrawingMessage, Stroke } from './media/drawing.ts';
import { createValueStore, type ValueStore } from './valueStore.ts';

export function createAnnotations(state: ValueStore<CallState>, send: (message: DrawingMessage) => void) {
  const allowed = createValueStore(new Set<string>());
  const pen = createValueStore(false);
  const overlay = createValueStore(false);
  const listeners = new Set<(event: DrawingEvent) => void>();
  let previous = state.get();
  let source: 'desktop:screen' | 'desktop:window' = 'desktop:screen';
  function allow(id: string, value: boolean) {
    if (!id || allowed.get().has(id) === value) return;
    const next = new Set(allowed.get());
    if (value) next.add(id);
    else next.delete(id);
    allowed.set(next);
  }
  function announce(enabled: boolean) {
    send({ kind: 'capability', enabled });
    if (enabled) send({ kind: 'source', source });
  }
  function host(enabled: boolean, kind = source) {
    const s = state.get();
    if (!s.screenSharing || s.status !== 'connected' || enabled === allowed.get().has(s.localAttendeeId)) return;
    source = kind;
    if (!enabled) pen.set(false);
    allow(s.localAttendeeId, enabled);
    announce(enabled);
  }
  state.subscribe(() => {
    const before = previous;
    const current = state.get();
    previous = current;
    if (current.status !== 'connected') {
      if (allowed.get().size) allowed.set(new Set());
      if (pen.get()) pen.set(false);
      return;
    }
    const me = current.localAttendeeId;
    if (before.screenSharing && !current.screenSharing) {
      pen.set(false);
      if (allowed.get().has(me)) {
        allow(me, false);
        announce(false);
      }
    }
    if (before.attendees !== current.attendees) {
      const ids = new Set(current.attendees.map((a) => a.attendeeId));
      for (const id of allowed.get()) if (id !== me && !ids.has(id)) allow(id, false);
      if (
        current.screenSharing &&
        allowed.get().has(me) &&
        current.attendees.some((a) => !before.attendees.some((b) => b.attendeeId === a.attendeeId))
      )
        announce(true);
    }
    if (before.tiles !== current.tiles && !current.audioOnly) {
      for (const tile of before.tiles) {
        const id = tile.attendeeId;
        if (id && id !== me && tile.isContent && !current.tiles.some((t) => t.isContent && t.attendeeId === id))
          allow(id, false);
      }
    }
  });
  function draw(sender: string, target: string, stroke: Stroke) {
    const s = state.get();
    if (!allowed.get().has(target) || s.status !== 'connected' || s.audioOnly) return false;
    if (target === s.localAttendeeId ? !s.screenSharing : !s.tiles.some((t) => t.isContent && t.attendeeId === target))
      return false;
    for (const receive of listeners) receive({ sender, target, stroke });
    return true;
  }
  return {
    allowed,
    pen,
    overlay,
    host,
    subscribe(listener: (event: DrawingEvent) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    receive(sender: string, message: DrawingMessage) {
      if (message.kind === 'capability') allow(sender, message.enabled);
      if (message.kind === 'drawing') draw(sender, message.target, message.stroke);
    },
    stroke(target: string, stroke: Stroke) {
      if (draw(state.get().localAttendeeId, target, stroke)) send({ kind: 'drawing', target, stroke });
    },
  };
}
export type Annotations = ReturnType<typeof createAnnotations>;
