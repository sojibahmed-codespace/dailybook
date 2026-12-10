// Web preview entry (never part of the Android app).
//
// 1. The browser version of SQLite needs a "cross-origin isolated" page.
//    public/coi-serviceworker.js makes the page isolated; the first visit
//    installs it and reloads once.
// 2. SQLite runs in a background worker that must finish loading before the
//    app opens the database synchronously (src/db/client.ts). Opening any
//    database asynchronously once waits for it.
import { openDatabaseAsync } from 'expo-sqlite';

const RELOAD_FLAG = 'daybook-coi-reload';

/** What the browser reports; printed to the console (and the Expo terminal). */
function diagnostics(): string {
  return [
    `crossOriginIsolated=${String(window.crossOriginIsolated)}`,
    `SharedArrayBuffer=${typeof SharedArrayBuffer}`,
    `secureContext=${String(window.isSecureContext)}`,
    `serviceWorkerActive=${String(!!navigator.serviceWorker?.controller)}`,
    `url=${window.location.origin}`,
    `browser=${navigator.userAgent}`,
  ].join(' | ');
}

/** SQLite's browser build needs SharedArrayBuffer; that's the real test. */
const hasSharedMemory = () => typeof SharedArrayBuffer !== 'undefined';

async function ensureCrossOriginIsolated(): Promise<boolean> {
  if (hasSharedMemory()) {
    sessionStorage.removeItem(RELOAD_FLAG);
    return true;
  }
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return false;
  await navigator.serviceWorker.register('/coi-serviceworker.js');
  await navigator.serviceWorker.ready;
  // Reload once so the page comes back through the service worker.
  if (!sessionStorage.getItem(RELOAD_FLAG)) {
    sessionStorage.setItem(RELOAD_FLAG, '1');
    window.location.reload();
    return new Promise<boolean>(() => {}); // page is reloading
  }
  return false;
}

function showProblem(message: string) {
  document.body.innerHTML = `
    <div style="font-family: system-ui, sans-serif; padding: 32px; max-width: 520px; color: #141210;">
      <h2>Web preview can't start</h2>
      <p>${message}</p>
    </div>`;
}

ensureCrossOriginIsolated()
  .then((isolated) => {
    console.log(`[Daybook web preview v3] ${diagnostics()}`);
    if (!isolated || !hasSharedMemory()) {
      showProblem(
        'This browser blocked the local database. Open the preview at <b>http://localhost:8081</b> ' +
          '(not a 10.x or 192.168.x network address) in Chrome or Edge, then reload the page normally ' +
          '(F5, not Ctrl+Shift+R).<br><br><small style="color:#6E655C">Details for Claude: ' +
          diagnostics() +
          '</small>',
      );
      return;
    }
    return openDatabaseAsync('warmup.db').then(() => import('expo-router/entry'));
  })
  .catch((e: unknown) => {
    console.error(e);
    showProblem(`Something went wrong while starting: ${String(e)}`);
  });
