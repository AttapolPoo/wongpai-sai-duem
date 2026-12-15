// Tiny in-process pub/sub that feeds the Server-Sent Events streams.
type Listener = (event: string, data: unknown) => void;

const channels = new Map<string, Set<Listener>>();

export function subscribe(channel: string, fn: Listener): () => void {
  let set = channels.get(channel);
  if (!set) channels.set(channel, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) channels.delete(channel);
  };
}

export function publish(channel: string, event: string, data: unknown): void {
  for (const fn of channels.get(channel) ?? []) fn(event, data);
}
