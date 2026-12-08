# SSC Year-End Draw 2026 🎄

The Supreme Student Council's year-end gift exchange (bunutan / Secret Santa) site, the **Year-End Draw**, with **end-to-end encrypted anonymous letters**.

## Features

- **Login with student ID.** Everyone starts with one shared password and must make their own before they can use the site.
- **Wishlist** right after first login. Members can edit it anytime and see the gift budget.
- **Members draw for themselves.** The admin opens a *drawing period*, then each member presses **Draw** on their own page (with a gift-box animation) whenever they're ready. Nobody draws themselves, and there are no A↔B swaps. **The admin cannot see who drew whom**, only who has drawn so far.
- **Anonymous letters** to any member:
  - The admin cannot read them or tell who sent them.
  - Letters from your monito/monita's Secret Santa are labeled **"🎅 From your Secret Santa"**. The label can't be faked.
  - The sender can choose to sign with their nickname (`— Nickname ✓`). The signature is verified, so nobody can sign as someone else.
  - Letters can open right away or be **sealed until party time** (default Dec 19, 6:00 PM).
- **Recovery code** for forgotten passwords, plus password change.
- **Separate admin accounts** that manage the event but don't take part in it.
- **Admin panel.** Add or import members, set the party date and budget, open, restart or cancel the drawing period, and track who has set up, made a wishlist and drawn.
- Christmas theme with falling snow. Works on phones.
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

**Admin accounts are separate from officer accounts.** Add one row like `ADMIN,SSC Admin,Admin,admin`. The admin logs in with the ID `ADMIN`, manages the event, and does *not* join the draw or get letters. If you're an officer too, you also have your normal member row. Forgot the admin password? On the server, run `npm run reset-account -- ADMIN`.

To preview with sample data: `npm run demo`.

To deploy on the Oracle Cloud server, see **[DEPLOY.md](DEPLOY.md)**.

## How the privacy works

| What | Who can see it |
|---|---|
| Letter contents | Only the recipient |
| Who sent a letter | Nobody, unless the sender signs it (then only the recipient) |
| Who a letter is for | The server (needed to deliver it) |
| Who drew whom | Only each giver, for their own match |
| Wishlists | All members (they're for your Secret Santa, so don't put secrets there) |
| Passwords | Nobody. The server never receives them. |

How it is built:

1. On first setup, your browser creates a **personal key pair**. The private key is encrypted with a key derived from your password (PBKDF2, 600,000 rounds) before it is uploaded. The server only ever receives a separate *login key*, derived from the password, that cannot be turned back into the password or the encryption key.
2. **Letters** are encrypted in the sender's browser to the recipient's public key (ECDH P-256 + AES-256-GCM), using a throw-away key for every letter. They are sent to `/anon/send` **without the login cookie**. The database stores no sender column, no timestamp and no IP address, and storage order is random.
3. **The draw.** When the admin opens the drawing period, the whole circle of matches is made at once in server memory. Each result is encrypted to the giver's own key and the plain list is discarded. Pressing **Draw** opens your sealed result. The server never decides a match *at the moment you draw*: if it did, it would see who received whom, and the last person to draw could be left with only themselves. The "From your Secret Santa" label uses a secret token from the draw that only the real Secret Santa holds.
4. The browser downloads *all* wishlists and the whole member list, so the server can't tell whose wishlist you looked at.

### Honest limits (tell members the truth)

- **The admin runs the code.** A dishonest admin could change the code to spy. This is true of every website. Publishing this code and keeping deploys transparent is how members can check it.
- **Timing.** The web server sees requests arrive. If only one person is online, a letter sent at that moment probably came from them. No request logs are kept (see DEPLOY.md), which removes the record. With 57 members active around the party, this is a minor risk.
- **Lost password and recovery code = lost letters.** The admin can reset the account, but letters sent to the old key are gone for good. That is the point of the design.
- The shared first-time password means anyone who knows it and a member's student ID could claim that account first. Ask everyone to log in and set up soon. If someone's account was taken, the admin can reset it.

## Project layout

```
server/server.js      HTTP server + API (no frameworks)
server/db.js          SQLite schema (Node's built-in node:sqlite)
server/users.js       member validation + CSV import
scripts/import-users.js
public/               the website (plain HTML/CSS/JS, no build step)
public/js/crypto-core.js   all the cryptography, shared by browser and server
```
