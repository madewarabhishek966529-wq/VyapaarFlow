const { spawn } = require('child_process');
const electronBinary = require('electron');

// Strip IDE-inherited ELECTRON_RUN_AS_NODE so Electron always boots in GUI app mode
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

// Ensure local loopback (Electron -> local Express server) never routes through an HTTP proxy
const loopbackHosts = 'localhost,127.0.0.1,::1';
env.NO_PROXY = env.NO_PROXY ? `${env.NO_PROXY},${loopbackHosts}` : loopbackHosts;
env.no_proxy = env.no_proxy ? `${env.no_proxy},${loopbackHosts}` : loopbackHosts;

const child = spawn(electronBinary, ['.', ...process.argv.slice(2)], {
  cwd: __dirname,
  stdio: 'inherit',
  env
});

child.on('exit', (code) => process.exit(code ?? 0));
