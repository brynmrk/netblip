// Optional diagnostics for the stress runner. Do not alter filesystem outcomes.
const fs = require('node:fs');
const { join } = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
const write = fs.writeFileSync;
const directory = process.env.NETBLIP_DIAGNOSTIC_DIR;
if (directory) {
  for (const method of ['openSync', 'closeSync', 'readSync', 'writeFileSync', 'fsyncSync', 'renameSync', 'unlinkSync', 'mkdirSync', 'realpathSync', 'lstatSync', 'fstatSync']) {
    const original = fs[method];
    fs[method] = function (...args) {
      try { return original.apply(this, args); }
      catch (error) {
        const event = { type: 'filesystem-error', iteration: process.env.NETBLIP_DIAGNOSTIC_ITERATION, pid: process.pid, method, code: error.code, errno: error.errno, syscall: error.syscall, path: error.path, dest: error.dest, message: error.message };
        try { write(join(directory, `${process.env.NETBLIP_DIAGNOSTIC_ITERATION}-${process.pid}.jsonl`), JSON.stringify(event) + '\n', { flag: 'a' }); } catch {}
        throw error;
      }
    };
  }
  syncBuiltinESMExports();
}
