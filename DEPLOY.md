# Deploying on Oracle Cloud (Always Free)

These steps put the year-end draw site and, later, the council website on **one** free Oracle server, each with its own web address and HTTPS.

```
             ┌──────────────── one Oracle VM (Ubuntu) ────────────────┐
 visitors ──▶│ Caddy (ports 80/443, automatic HTTPS)                   │
             │   ├─ ssc-yearend.duckdns.org ──▶ this app (port 3000)   │
             │   └─ ssc-cspc.duckdns.org    ──▶ council site files     │
             └─────────────────────────────────────────────────────────┘
```

## 1. Create the server, and keep it free after the trial

1. Oracle Cloud console → **Compute → Instances → Create instance**.
2. **Image:** Canonical Ubuntu 24.04.
3. **Shape:** `VM.Standard.A1.Flex` (Ampere) with 1–2 OCPU and 6–12 GB RAM. It must show the **"Always Free-eligible"** label.
   - If you get "Out of capacity", try again later, try another availability domain, or use `VM.Standard.E2.1.Micro` (also Always Free; smaller, but enough for 57 people).
   - Always Free resources only work in your **home region**.
4. Download the SSH private key and keep it safe.
5. Note the **public IP address**.

> When the 30-day trial ends, Oracle deletes resources that are not Always Free. An Always Free VM keeps running. Check the label before you create the VM.

## 2. Open the web ports

Oracle blocks web traffic in **two** places, so open both.

**a) In the console:** Instance → Subnet → Security List → *Add Ingress Rules*: source `0.0.0.0/0`, TCP, destination ports `80` and `443`.

**b) On the server** (Oracle's Ubuntu images have their own firewall rules):

```bash
ssh -i your-key.key ubuntu@YOUR_IP
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

## 3. Get free web addresses (DuckDNS)

1. Go to <https://www.duckdns.org>, sign in, and create subdomains such as `ssc-yearend` and `ssc-cspc`. You get up to 5 for free.
2. Set each one to your server's public IP.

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
2. Create a project, for example `ssc-year-end`.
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

```bash
sudo apt install -y git
sudo useradd --system --create-home --home-dir /opt/yearend yearend
sudo -u yearend git clone https://github.com/mrfahrenheit0528/ssc-year-end-draw.git /opt/yearend/app
cd /opt/yearend/app
sudo -u yearend mkdir -p data
sudo -u yearend cp .env.example .env
sudo -u yearend nano .env     # see the list below
```

In `.env` on the server:

- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: the same keys as on your PC (step 5).
- `PUBLIC_URL=https://ssc-yearend.duckdns.org`
- `COOKIE_SECURE=1`
- `DEFAULT_PASSWORD`: change it to something only the admins know.

The music and the officer list are not in the GitHub repo (the songs are copyrighted; the list has emails). Copy them from your PC (run this on your PC, in the project folder):

```bash
scp -i your-key.key public/audio/*.mp3 members.csv ubuntu@YOUR_IP:/tmp/
```

Then on the server:

```bash
sudo mv /tmp/*.mp3 /opt/yearend/app/public/audio/
sudo mv /tmp/members.csv /opt/yearend/app/
sudo chown -R yearend:yearend /opt/yearend/app
cd /opt/yearend/app
sudo -u yearend npm run import -- members.csv
```

The import adds the officers and the admin account. `members.csv` needs at least the `ADMIN,SSC Admin,admin` row (see `members.example.csv`); you can add the officers later on the admin page instead.

Don't copy your PC's `.env` or `data/` folder: they point at localhost and hold your test cards.

Create `/etc/systemd/system/yearend.service`:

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
```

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
cd /opt/yearend/app
sudo -u yearend git pull
sudo systemctl restart yearend
```

## After the event

The server has officers' names, CSPC emails and wishlists. Under the Data Privacy Act, delete what you no longer need after the party (for example, a week after):

```bash
sudo systemctl stop yearend
sudo rm /opt/yearend/app/data/yearend.db*
```
