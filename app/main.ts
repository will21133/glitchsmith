import { spawn } from 'node:child_process';
import { makeServer } from './server.ts';
import { home } from '../engine/chrome.ts';

const PORT = Number(process.env.GLITCHSMITH_PORT || 6188);
const url = `http://127.0.0.1:${PORT}`;
const show = () => {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  spawn(cmd, [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};
const server = makeServer(PORT);
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    // Started twice: show the one that runs
    if (process.argv.includes('--open')) show();
    console.error(`Port ${PORT} is in use. Glitchsmith may already be running: ${url}`);
  } else console.error(e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Glitchsmith is running: ${url}`);
  console.log(`Settings and cache: ${home()}`);
  if (process.argv.includes('--open')) show();
});
// Desktop app: quit when the window process exits
const parent = Number(process.env.GLITCHSMITH_PARENT_PID || 0);
if (parent > 0)
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      stop();
    }
  }, 2000).unref();
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  // The hidden browsers must not stay behind
  void server.stopAll().finally(() => process.exit(0));
  server.close();
  setTimeout(() => process.exit(0), 6000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
