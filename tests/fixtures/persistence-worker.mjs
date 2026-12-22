import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { saveResult } from '../../src/history.js';

// Stop exactly after the temporary file is flushed and closed, before rename.
fs.renameSync = () => {
  process.send('before-rename');
  // Keep the event loop available to deliver IPC, without committing.
  throw new Error('pause before rename');
};
// A synchronous hook must not unwind the transaction before the parent kills us.
// Send IPC synchronously through the underlying channel, then block.
fs.renameSync = () => {
  process.send('before-rename');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000);
  throw new Error('parent did not terminate worker');
};
syncBuiltinESMExports();
saveResult({ id: 99 }, process.argv[2]);
