# SSC Year-End Draw 2026 🎄

The Supreme Student Council's year-end gift exchange site. The draw itself happens **face to face**; this site is where everyone shares a **wishlist** so their Secret Santa knows what to get them.

## Features

- **Login with student ID.** Everyone starts with one shared password and must make their own before they can use the site.
- **Wishlist** right after first login (1–5 items plus notes). Members can edit it anytime and see the gift budget.
- **Everyone's wishlists** in one searchable page. After the draw, a member can mark who their monito/monita is. That mark is saved only on their own device (never sent to the server) and stays hidden until they tap "Show".
- **Separate admin accounts** that manage the site but don't have a wishlist.
- **Admin panel.** Add or import members, set the event title, party date and budget, see who still has no wishlist, reset forgotten passwords (the wishlist is kept), and remove members.
- Christmas theme with falling snow and a party countdown. Works on phones.
- **No third-party packages.** It uses only Node.js built-ins, which leaves less code that could be compromised.

## Run it on your computer

Requires **Node.js 22.13 or newer** (24 recommended).

```bash
cp .env.example .env          # then edit DEFAULT_PASSWORD
cp members.example.csv members.csv   # put the real members in here
npm run import -- members.csv
npm start                     # open http://127.0.0.1:3000
```

`members.csv` columns: `studentId,name,nickname,role`. Leave role blank for officers and advisers.

**Admin accounts are separate from officer accounts.** Add one row like `ADMIN,SSC Admin,Admin,admin`. The admin logs in with the ID `ADMIN` and manages the site. If you're an officer too, you also have your normal member row for your own wishlist. Forgot the admin password? On the server, run `npm run reset-account -- ADMIN`.

To preview with sample data: `npm run demo`.

To deploy on the Oracle Cloud server, see **[DEPLOY.md](DEPLOY.md)**.

## Privacy

| What | Who can see it |
|---|---|
| Wishlists | All council members (don't put anything private there) |
| Who your monito/monita is | Only you, on your own device |
| Passwords | Nobody. The server never receives them. |

- Passwords are hashed in the browser (PBKDF2-SHA256, 600,000 rounds). The server only receives a derived login key and stores an scrypt hash of it.
- The browser downloads every wishlist at once, so the server can't tell whose wishlist you looked at.
- No request logs, no IP addresses stored. Login cookies are HttpOnly and SameSite=Strict, and pages use a strict Content Security Policy.
- The shared first-time password means anyone who knows it and a member's student ID could claim that account first. Ask everyone to log in soon. If an account was taken, the admin can reset it.

## Project layout

```
server/server.js      HTTP server + API (no frameworks)
server/db.js          SQLite schema (Node's built-in node:sqlite)
server/users.js       member validation, CSV import, account reset
scripts/              import members, reset an account, run the demo
public/               the website (plain HTML/CSS/JS, no build step)
```
