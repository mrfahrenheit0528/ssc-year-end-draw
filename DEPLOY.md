# Deploying on Oracle Cloud

These steps put the year-end draw site and, later, the council website on **one** Oracle server, each with its own web address and HTTPS.

```
             ┌──────────────── one Oracle VM (Ubuntu) ────────────────┐
 visitors ──▶│ Caddy (ports 80/443, automatic HTTPS)                   │
             │   ├─ ssc-yearend.duckdns.org ──▶ this app (port 3000)   │
             │   └─ ssc-cspc.duckdns.org    ──▶ council site files     │
             └─────────────────────────────────────────────────────────┘
```

## 1. Create the server

1. Oracle Cloud console → **Compute → Instances → Create instance**.
2. **Image:** Canonical Ubuntu 24.04 (the regular one, not aarch64, unless you pick the A1 shape).
3. **Shape**, in order of preference:
   - `VM.Standard.A1.Flex` (Ampere), 1–2 OCPU and 6–12 GB RAM. **Always Free.**
   - `VM.Standard.E2.1.Micro`. **Always Free**, small but enough for this site.
   - `VM.Standard.E5.Flex`, 1 OCPU and 4 GB RAM. **Paid** (about $25–30 a month), covered by the $300 trial credit.

   The free shapes often fail with "Out of capacity" in Singapore, which has only one availability domain. Upgrading the account to **Pay As You Go** (Billing → Upgrade) usually fixes that, and Always Free shapes stay free after upgrading.
4. Keep **Assign a public IPv4 address** on. Download the SSH private key and keep a backup.
5. Note the **public IP address** (instance → Networking tab).

> **If you used a paid shape (E5.Flex):** Oracle deletes it when the 30-day trial ends (see Billing → Subscriptions for the date). That's fine if the site is only needed until the party. To keep a server for the council website, upgrade to Pay As You Go before the trial ends, move to a free A1 or E2.1.Micro server (same steps), then **delete the E5 server**, or it is billed with real money. Set a small budget alert in Billing → Budgets.

## 2. Open the web ports

Oracle blocks web traffic in **two** places, so open both.

**a) In the console:** instance → **Networking** tab → click the **Subnet** → **Security** tab (or *Security Lists*) → **Default Security List** → **Security rules** → **Add Ingress Rules**:

- Source CIDR: `0.0.0.0/0`
- IP Protocol: TCP
- Destination Port Range: `80,443`

Leave the existing port 22 (SSH) rule alone.

**b) On the server.** Connect from PowerShell on your PC. ssh refuses a key that other Windows users can read, so first copy it into your `.ssh` folder and lock it down (once):

```powershell
mkdir $HOME/.ssh -Force
Copy-Item ./ssh-key-2026-12-09.key $HOME/.ssh/ssc-wishlist.key     # your key's file name
icacls $HOME/.ssh/ssc-wishlist.key /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i $HOME/.ssh/ssc-wishlist.key ubuntu@YOUR_IP
```

Then, on the server (Oracle's Ubuntu images have their own firewall rules):

```bash
# the new rules must go above the REJECT rule, so find its line number first
N=$(sudo iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')
sudo iptables -I INPUT $N -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT $N -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
sudo iptables -L INPUT -n --line-numbers     # 443 and 80 must be listed before REJECT
```

## 3. Get free web addresses (DuckDNS)

1. Go to <https://www.duckdns.org>, sign in, and create subdomains such as `ssc-yearend` and `ssc-cspc`. You get up to 5 for free.
2. Set each one to your server's public IP: type it in the **current ip** box and press **update ip**. (DuckDNS fills in your own home IP by default, which is wrong here.) Check on the server with `getent hosts ssc-yearend.duckdns.org`.

You now have `ssc-yearend.duckdns.org` and `ssc-cspc.duckdns.org`. If you buy a real domain later, or the school gives you a `cspc.edu.ph` subdomain, just change the names in the Caddyfile below.

> HTTPS is **required**: login cookies travel over it, and browsers only allow the admin password-hashing features on secure (https) pages.

## 4. Install Node.js and Caddy

```bash
# Node.js 24
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs

# Caddy (web server with automatic HTTPS)
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
```

## 5. Set up Google sign-in

Officers sign in with their `@my.cspc.edu.ph` Google account. For that, Google needs to know about the site. It's free.

1. Go to <https://console.cloud.google.com> and sign in with **any Google account** (a personal Gmail is fine; a school account may not be allowed to create projects).
2. Create a project, for example `ssc-wishlist`.
3. **APIs & Services → OAuth consent screen** (also called "Google Auth Platform"):
   - App name: `SSC Wishlist 2026`. Fill in a support email and a developer contact email. Leave the logo empty: uploading one makes Google review the app first, which takes days.
   - Audience / user type: **External**.
   - Scopes: you don't need to add any. The site only asks for `openid`, `email` and `profile`, which need no Google review.
   - Under **Audience**, press **Publish app** (status "In production"). Otherwise only the test users you list can sign in.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized redirect URIs:
     - `https://ssc-yearend.duckdns.org/auth/google/callback`
     - `http://localhost:3000/auth/google/callback` (only if you want to try real Google sign-in on your PC)
5. Copy the **Client ID** and **Client secret** into the server's `.env`:

```ini
GOOGLE_CLIENT_ID=1234567890-abc...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
PUBLIC_URL=https://ssc-yearend.duckdns.org
```

`PUBLIC_URL` must match the redirect URI exactly, without the `/auth/google/callback` part. Keep the client secret private: don't commit `.env` or post it in a group chat.

> Some schools block their students from signing in to outside apps. If an officer gets "Access blocked" or "admin_policy_enforced" from Google, ask the CSPC IT office to allow the app. Test it with your own CSPC account first.

## 6. Put the app on the server

All commands in this step run **on the server** (in the ssh window), except where it says "on your PC".

**a) Download the app** into `/opt/yearend/app`, owned by its own user `yearend`:

```bash
sudo apt-get install -y git
sudo useradd --system --create-home --home-dir /opt/yearend --shell /bin/bash yearend
sudo -u yearend git clone https://github.com/mrfahrenheit0528/ssc-year-end-draw.git /opt/yearend/app
sudo -u yearend mkdir -p /opt/yearend/app/data
sudo -u yearend cp /opt/yearend/app/.env.example /opt/yearend/app/.env
```

**b) Fill in the settings:**

```bash
sudo -u yearend nano /opt/yearend/app/.env
```

Change these lines, then save with **Ctrl+O, Enter** and exit with **Ctrl+X**:

- `GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=`: the same keys as in the `.env` on your PC (step 5).
- `PUBLIC_URL=https://ssc-yearend.duckdns.org`
- `COOKIE_SECURE=1`
- `DEFAULT_PASSWORD=`: something only the admins know. It's the first-time password for `ADMIN`.

Leave the rest as it is. Don't copy your PC's `.env` or `data/` folder: they point at localhost and hold your test cards.

**c) Copy the music** (it isn't in the GitHub repo because the songs are copyrighted). **On your PC**, in a new PowerShell window:

```powershell
scp -i $HOME/.ssh/ssc-wishlist.key -r "F:/GitHub Repo/ssc-year-end/public/audio" ubuntu@YOUR_IP:/tmp/
```

Then back **on the server**:

```bash
sudo cp /tmp/audio/* /opt/yearend/app/public/audio/
sudo chown -R yearend:yearend /opt/yearend/app/public/audio
rm -r /tmp/audio
```

**d) Create the admin account.** This adds `ADMIN` only; add the officers later on the admin page (one by one, or by uploading a CSV):

```bash
printf 'email,name,role\nADMIN,SSC Admin,admin\n' | sudo -u yearend tee /opt/yearend/app/admin.csv
sudo -u yearend bash -c 'cd /opt/yearend/app && npm run import -- admin.csv && rm admin.csv'
```

It should print `Added 1 member(s).`

**e) Run it as a service** so it starts on boot and restarts if it crashes:

```bash
sudo nano /etc/systemd/system/yearend.service
```

Paste this, then save and exit:

```ini
[Unit]
Description=SSC Wishlist 2026
After=network.target

[Service]
User=yearend
WorkingDirectory=/opt/yearend/app
ExecStart=/usr/bin/node --env-file-if-exists=.env --disable-warning=ExperimentalWarning server/server.js
Restart=always
# privacy: don't keep the app's output in the system journal
StandardOutput=null
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/opt/yearend/app/data
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now yearend
curl -s http://127.0.0.1:3000/api/music
```

The last line should print the three songs, like `{"music":["/audio/01%20Last%20Christmas.mp3",...]}`. If it prints nothing, see what went wrong with `sudo systemctl status yearend`.

## 7. Caddy: two sites on one server

Edit `/etc/caddy/Caddyfile`:

```caddy
ssc-yearend.duckdns.org {
    reverse_proxy 127.0.0.1:3000
    # No "log" line on purpose: Caddy keeps no access logs unless you add one.
}

ssc-cspc.duckdns.org {
    root * /var/www/ssc-site
    file_server
    # If the council site uses PHP (like on InfinityFree), install php-fpm and use:
    # php_fastcgi unix//run/php/php8.3-fpm.sock
}
```

```bash
sudo systemctl reload caddy
```

Open `https://ssc-yearend.duckdns.org/admin` and log in as `ADMIN` with the `DEFAULT_PASSWORD` from `.env`, then choose the admin password. The admin panel warns you if Google sign-in isn't set up.

Officers just open `https://ssc-yearend.duckdns.org`, decorate their card, and press **Continue with Google** to save it.

## Updating the app

```bash
sudo -u yearend git -C /opt/yearend/app pull
sudo systemctl restart yearend
```

## After the event

The server has officers' names, CSPC emails, wishlists, comments and card photos. Under the Data Privacy Act, delete what you no longer need after the party (for example, a week after):

```bash
sudo systemctl stop yearend
sudo rm /opt/yearend/app/data/yearend.db*
sudo rm -r /opt/yearend/app/data/photos
```
