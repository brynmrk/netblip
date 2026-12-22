import { saveResult } from '../../src/history.js';
try {
  saveResult({ id: Number(process.argv[3]) }, process.argv[2]);
  console.log('saved');
} catch (error) {
  if (!error.message.startsWith('Persistence busy:')) throw error;
  console.log('busy');
  process.exitCode = 2;
}
