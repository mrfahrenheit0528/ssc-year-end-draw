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

## 5. Put the app on the server

```bash
sudo useradd --system --create-home --home-dir /opt/yearend yearend
# copy the project there, e.g. with git clone, or scp from your PC:
#   scp -i your-key.key -r ssc-year-end ubuntu@YOUR_IP:/tmp/
sudo cp -r /tmp/ssc-year-end/. /opt/yearend/
sudo chown -R yearend:yearend /opt/yearend
cd /opt/yearend
sudo -u yearend cp .env.example .env
sudo -u yearend nano .env     # set DEFAULT_PASSWORD (first-time admin password), PARTY_AT, and COOKIE_SECURE=1
sudo -u yearend npm run import -- members.csv
```

Create `/etc/systemd/system/yearend.service`:

```ini
[Unit]
Description=SSC Year-End Draw
After=network.target

[Service]
User=yearend
WorkingDirectory=/opt/yearend
ExecStart=/usr/bin/node --env-file-if-exists=.env --disable-warning=ExperimentalWarning server/server.js
Restart=always
# privacy: don't keep the app's output in the system journal
StandardOutput=null
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/opt/yearend/data
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now yearend
```

## 6. Caddy: two sites on one server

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

Open `https://ssc-yearend.duckdns.org/admin` and log in as `ADMIN` with the `DEFAULT_PASSWORD` from `.env`, then choose the admin password. Members just open `https://ssc-yearend.duckdns.org` and log in with their student number.

## Updating the app

```bash
# copy new files in, then:
sudo systemctl restart yearend
```

## After the event

The server has members' names, student IDs and wishlists. Under the Data Privacy Act, delete what you no longer need after the party (for example, a week after):

```bash
sudo systemctl stop yearend
sudo rm /opt/yearend/data/yearend.db*
```
