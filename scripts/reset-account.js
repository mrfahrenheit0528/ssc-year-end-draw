// Put an account back to "first login" (shared password), from the server's command line.
// Use this if someone forgets their password (or the admin forgets the admin password).
//   npm run reset-account -- ADMIN
import { db } from '../server/db.js';
import { resetUser, studentId } from '../server/users.js';

const sid = studentId(process.argv[2]);
const u = db.prepare('SELECT id, name, role FROM users WHERE student_id = ?').get(sid);
if (!u) {
  console.error(`No account with ID ${sid}`);
  process.exit(1);
}
resetUser(u.id);
console.log(`${u.name} (${sid}, ${u.role}) was reset. They can log in again with the shared password.`);
