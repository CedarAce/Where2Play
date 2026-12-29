// Counts what gets used, so the site can improve. No cookies and nothing that identifies a visitor.
const quiet = navigator.globalPrivacyControl || navigator.doNotTrack === '1';
let queue = [];
let timer;

function send() {
  clearTimeout(timer);
  timer = null;
  if (queue.length) navigator.sendBeacon('/api/track', JSON.stringify(queue.splice(0, 50)));
}

export function track(type, value) {
  if (quiet) return;
  queue.push([type, value]);
  timer ??= setTimeout(send, 10_000);
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(); });

// ?from=name on a link says where it was posted, for example ?from=r-gamepass
const from = new URLSearchParams(location.search).get('from')?.toLowerCase();
let source = 'direct';
try { source = new URL(document.referrer).hostname.replace(/^www\./, ''); } catch { /* no referrer */ }
if (source !== location.hostname || from) {
  track('source', from && /^[a-z0-9._-]{1,60}$/.test(from) ? from : source);
  const touch = matchMedia('(pointer: coarse)').matches;
  track('device', !touch ? 'computer' : Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet');
  try {
    const today = new Date().toDateString();
    const first = localStorage.getItem('where2play.first') ?? today;
    track('returning', first === today ? 'no' : 'yes');
    localStorage.setItem('where2play.first', first);
  } catch { /* private browsing */ }
}
