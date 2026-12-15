// Sound, vibration and system notifications. Browsers only allow sound after the
// person has tapped something on the page, so call unlockAudio() from a tap.

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* no Web Audio */
  }
}

export function audioReady(): boolean {
  return !!ctx && ctx.state === 'running';
}

/** A short "ding-dong"; `times` repeats it. */
export function chime(times = 1): void {
  if (!ctx) return;
  const notes = [880, 660];
  for (let r = 0; r < times; r++) {
    notes.forEach((freq, i) => {
      const t = ctx!.currentTime + r * 0.9 + i * 0.28;
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }
}

export function vibrate(pattern: number[] = [300, 120, 300, 120, 600]): void {
  navigator.vibrate?.(pattern);
}

export async function askNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

export function notify(title: string, body: string): void {
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try {
      new Notification(title, { body, tag: 'order', requireInteraction: true } as NotificationOptions);
    } catch {
      /* some phones only allow notifications from a service worker */
    }
  }
}

/** Blinks the tab title until the page is looked at again. */
export function flashTitle(text: string): void {
  const original = document.title;
  let on = false;
  const timer = setInterval(() => {
    document.title = (on = !on) ? text : original;
  }, 900);
  const stop = () => {
    if (document.hidden) return;
    clearInterval(timer);
    document.title = original;
    document.removeEventListener('visibilitychange', stop);
  };
  document.addEventListener('visibilitychange', stop);
  setTimeout(stop, 1500);
}
