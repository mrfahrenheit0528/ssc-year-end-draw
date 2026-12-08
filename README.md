# SSC Year-End Draw 2026 🎄

The Supreme Student Council's year-end gift exchange site. The draw itself happens **face to face**. On this site, every officer decorates a **wishlist card** so whoever draws them knows what to get.

## How it works

1. **Decorate first.** Anyone can open the site and press **Decorate my card**. In six steps they choose:
   - a nickname and a wishlist (1–5 items, plus notes);
   - a card design;
   - a font and color for their nickname;
   - an envelope;
   - a wax seal.
2. **Then save it with Google.** To save, the officer signs in with their **CSPC Google account** (`@my.cspc.edu.ph`). Only emails on the officer list are let in. There are no passwords for officers to remember. The card waits in their browser until they sign in.
3. **The main page is the wall of cards.** It has every officer's envelope with their nickname on the card, a search box and a party countdown. Tap a card to read it.
4. **Pin the officer you drew.** After the draw, an officer can pin that person's card so it stays at the top for them. The pin is saved only on their own device, so the server never knows who drew whom.
5. **The admin panel is at `/admin`.** It isn't linked from the main site and has its own password login. From there you can:
   - add or import officers;
   - see who has signed in and who has no card yet;
   - clear an inappropriate card;
   - remove officers.

**No third-party packages.** The site uses only Node.js built-ins, and all artwork is original CSS/SVG. Fonts are self-hosted ([licenses](public/fonts/LICENSE.txt)).

## Run it on your computer

Requires **Node.js 22.13 or newer** (24 recommended).

To preview with sample officers and cards (no Google setup needed):

```bash
npm run demo              # http://localhost:3000   (npm run demo -- --reset for fresh data)
```

In the demo, "Continue with Google" opens a fake account picker. The admin login is `ADMIN` / `demo-admin-2026`.

With the real officer list:

```bash
cp .env.example .env                 # fill in Google keys, DEFAULT_PASSWORD, PARTY_AT
cp members.example.csv members.csv   # put the real officers in here
npm run import -- members.csv
npm start                            # http://localhost:3000
```

Run the tests with `npm test`. They use a fake Google token server and a throwaway database.

### The officer list (`members.csv`)

```
email,name,role
ADMIN,SSC Admin,admin
juan.delacruz@my.cspc.edu.ph,Juan Dela Cruz,
```

- **Officers and advisers:** their CSPC email, full name, and a blank role. Officers choose their own nickname when they make their card (until then, the admin panel shows their first name). Emails must end in one of `ALLOWED_EMAIL_DOMAINS` (default `my.cspc.edu.ph, cspc.edu.ph`).
- **Admin accounts are separate.** An admin row has an Admin ID (such as `ADMIN`) instead of an email, and role `admin`.
  - The admin opens `/admin`, signs in with the `DEFAULT_PASSWORD` the first time, and then chooses their own password.
  - If the admin forgot it, run `npm run reset-account -- ADMIN` on the server.
  - An admin who is also an officer has a normal officer row too, for their own card.

### Google sign-in

Officers sign in with Google, so the site needs a Google OAuth client ID. It is free and takes about 10 minutes. The steps are in [DEPLOY.md, section 5](DEPLOY.md#5-set-up-google-sign-in).

## Privacy

| What | Who can see it |
|---|---|
| Nicknames, cards and wishlists | Anyone with the site link (don't put anything private in a wishlist) |
| Full names and CSPC emails | Only the admin |
| Who you drew (your pin) | Only you, on your own device |
| Your Google password | Never reaches this site. Google only tells it your email and that you signed in. |
| Admin password | Nobody. It is hashed in the browser, and the server only stores an scrypt hash of a derived key. |

- Only **school-managed** Google accounts on the allowed domains, whose email is on the officer list, can save a card. A personal Gmail is refused.
- Pages are marked `noindex` so search engines don't list them, but anyone with the link can still view them.
- No request logs, and IP addresses are never stored.
- Login cookies are HttpOnly and SameSite, and pages use a strict Content Security Policy.

## Project layout

```
server/server.js      HTTP server, Google sign-in, API (no frameworks)
server/db.js          SQLite schema (Node's built-in node:sqlite)
server/users.js       officer validation, CSV import, account reset
public/               the website (plain HTML/CSS/JS, no build step)
public/js/designs.js  the card/envelope/seal/font/color catalog (shared with the server)
scripts/              import officers, reset an admin, run the demo
test/e2e.js           end-to-end test (npm test)
```
