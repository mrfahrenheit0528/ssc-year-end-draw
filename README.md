# SSC Year-End Draw 2026 🎄

The Supreme Student Council's year-end gift exchange site. The draw itself happens **face to face**; this site is where everyone shares a **wishlist** so their Secret Santa knows what to get them.

## Features

- **Wishlists are the main page.** Anyone with the link can browse everyone's wishlists, with a search by nickname (full names are not shown), plus a party countdown.
- **Members log in with their student number only** (top-right "Log in" button). On their account page they edit their wishlist (1–5 items plus notes) and nickname.
- **"This is my monito/monita".** After the face-to-face draw, a member can pin who they drew. The pin is saved only on their own device (never sent to the server) and stays hidden until they tap "Show".
- **Admin panel at `/admin`**, not linked from the main site, with its own password login. Add or import members, see who has logged in and who still has no wishlist, clear an inappropriate wishlist, and remove members.
- Christmas theme with falling snow. Works on phones.
- **No third-party packages.** It uses only Node.js built-ins, which leaves less code that could be compromised.

## Run it on your computer

Requires **Node.js 22.13 or newer** (24 recommended).

```bash
cp .env.example .env          # then edit DEFAULT_PASSWORD (first-time admin password) and PARTY_AT
cp members.example.csv members.csv   # put the real members in here
npm run import -- members.csv
npm start                     # open http://127.0.0.1:3000
```

`members.csv` columns: `studentId,name,nickname,role`. Leave role blank for officers and advisers.

**Admin accounts are separate from officer accounts.** Add one row like `ADMIN,SSC Admin,Admin,admin`. The admin opens `/admin`, logs in as `ADMIN` with the `DEFAULT_PASSWORD` the first time, and then sets their own password. If you're an officer too, you also have your normal member row for your own wishlist. Forgot the admin password? On the server, run `npm run reset-account -- ADMIN`.

To preview with sample data: `npm run demo`.

To deploy on the Oracle Cloud server, see **[DEPLOY.md](DEPLOY.md)**.

## Privacy

| What | Who can see it |
|---|---|
| Nicknames and wishlists | Anyone with the site link (don't put anything private in a wishlist) |
| Full names and student numbers | Only the admin |
| Who your monito/monita is | Only you, on your own device |
| Admin password | Nobody. It is hashed in the browser; the server only stores an scrypt hash of a derived key. |

- **Student-number login is convenience, not security.** Anyone who knows a member's student number can log in as them and change their wishlist. That's acceptable for a wishlist; the admin can see the result and clear a wishlist if someone abuses it. Member logins are rate-limited per IP to slow down guessing.
- Pages are marked `noindex` so search engines don't list them, but anyone with the link can still view them.
- No request logs, and IP addresses are never stored (they are only kept in memory for the rate limit). Login cookies are HttpOnly and SameSite=Strict, and pages use a strict Content Security Policy.

## Project layout

```
server/server.js      HTTP server + API (no frameworks)
server/db.js          SQLite schema (Node's built-in node:sqlite)
server/users.js       member validation, CSV import, account reset
scripts/              import members, reset an account, run the demo
public/               the website (plain HTML/CSS/JS, no build step)
```
