# CloudPlay — Stream & Download from Any Cloud Storage

Stream and download videos from **DiskWala, Terabox, Flezen, MEGA**, and any direct video link — all from one web app.

---

## Features
- ▶ **Stream** videos directly in browser (proxied to bypass CORS)
- ↓ **Download** single files or entire playlists
- ☰ **Playlist loader** — paste a folder link and load all files at once
- 📋 **Queue** — add multiple videos, auto-advance, download all
- 🔍 **Auto-detects** DiskWala, Terabox, Flezen, MEGA, or any direct URL
- 🌙 Dark themed, mobile responsive

---

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install

# 2. Start server
npm start

# 3. Open browser
open http://localhost:3000
```

For development with auto-reload:
```bash
npm run dev
```

---

## Deploy to Railway (Recommended — Free)

1. Push this folder to a GitHub repo
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub
3. Select your repo — Railway auto-detects Node.js
4. Done! Your app gets a live URL like `https://cloudplay.up.railway.app`

---

## Deploy to Render (Free)

1. Push to GitHub
2. Go to [render.com](https://render.com) → New → Web Service
3. Connect your repo
4. Build command: `npm install`
5. Start command: `npm start`
6. Deploy!

---

## Deploy to Vercel

```bash
npm install -g vercel
vercel
```

---

## Deploy to VPS (DigitalOcean / AWS / any Linux)

```bash
# Install Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Clone / upload your project
git clone <your-repo> cloudplay
cd cloudplay
npm install

# Run with PM2 (keep alive)
npm install -g pm2
pm2 start server.js --name cloudplay
pm2 startup
pm2 save

# Set up Nginx reverse proxy
sudo apt install nginx
```

Nginx config (`/etc/nginx/sites-available/cloudplay`):
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Then enable SSL with Let's Encrypt:
```bash
sudo certbot --nginx -d yourdomain.com
```

---

## How It Works

### `/api/resolve` (POST)
Accepts a share URL, scrapes or calls the service API to return a list of direct file URLs.

Supported:
| Service | Method |
|---------|--------|
| DiskWala | HTML scraping + JSON extraction |
| Terabox | Public share API + fallback scraping |
| Flezen | HTML scraping + JSON extraction |
| Direct URL | Pass-through |

### `/api/stream` (GET)
Proxies the video stream through the server — bypasses browser CORS restrictions. Supports HTTP range requests (seek support).

### `/api/download` (GET)
Proxies the file with `Content-Disposition: attachment` to trigger browser download.

---

## Notes

- **MEGA** links use client-side encryption — the server can fetch the file but cannot decrypt it. For full MEGA support, use the [mega.js](https://www.npmjs.com/package/megajs) library and add a `/routes/mega.js` handler.
- Some Terabox links require login cookies. For private files, pass a `Cookie` header.
- Rate limit: 60 requests/minute per IP (configurable in `server.js`).

---

## Tech Stack
- **Backend:** Node.js + Express
- **Scraping:** Axios + Cheerio
- **Frontend:** Vanilla HTML/CSS/JS (no framework, no build step)
