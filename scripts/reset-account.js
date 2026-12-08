// Put an admin account back on the shared first-time password, from the server's command line.
// Use this if the admin forgets the admin password.
//   npm run reset-account -- ADMIN
import { db } from '../server/db.js';
import { resetUser, studentId } from '../server/users.js';

const sid = studentId(process.argv[2]);
const u = db.prepare("SELECT id, name, role FROM users WHERE student_id = ? AND role = 'admin'").get(sid);
if (!u) {
  console.error(`No admin account with ID ${sid}`);
  process.exit(1);
}
resetUser(u.id);
console.log(`${u.name} (${sid}, ${u.role}) was reset. Log in at /admin with the shared DEFAULT_PASSWORD.`);
