import { spawn } from 'node:child_process';

const processes = [
  spawn('npm', ['run', 'dev'], { stdio: 'inherit', shell: false }),
  spawn('npm', ['--prefix', 'worker', 'run', 'dev'], {
    stdio: 'inherit',
    shell: false,
  }),
];

function shutdown(signal) {
  for (const child of processes) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

for (const child of processes) {
  child.on('exit', (code) => {
    if (code && code !== 0) {
      shutdown('SIGTERM');
      process.exit(code);
    }
  });
}
