type Listener = (event: { type: string; tripId: string; timestamp: string }) => void;

const listenersByTrip = new Map<string, Set<Listener>>();

export function subscribeTripUpdates(tripId: string, listener: Listener): () => void {
  let set = listenersByTrip.get(tripId);
  if (!set) {
    set = new Set();
    listenersByTrip.set(tripId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      listenersByTrip.delete(tripId);
    }
  };
}

export function broadcastTripUpdate(tripId: string, type = 'trip_updated'): void {
  const set = listenersByTrip.get(tripId);
  if (!set || set.size === 0) return;
  const payload = { type, tripId, timestamp: new Date().toISOString() };
  for (const fn of set) {
    try {
      fn(payload);
    } catch {
      // ignore broken client listener
    }
  }
}
