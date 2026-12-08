// Usage: npm run import -- members.csv
// CSV columns: email, name, nickname, role
//   email = the officer's @my.cspc.edu.ph address (for an admin row: an Admin ID such as ADMIN, role = admin)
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
