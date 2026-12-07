// Usage: npm run import -- members.csv
// CSV columns: studentId, name, nickname, role   (role = "admin" or blank)
import { readFileSync } from 'node:fs';
import { importCsv } from '../server/users.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run import -- members.csv');
  process.exit(1);
}
const { added, errors } = importCsv(readFileSync(file, 'utf8'));
console.log(`Added ${added} member(s).`);
for (const e of errors) console.log('  ' + e);
