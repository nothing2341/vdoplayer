require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const rateLimit = require('express-rate-limit');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const limiter = rateLimit({ windowMs: 60 * 1000, max: 60 });
app.use('/api/', limiter);

// ─── Utility: detect service from URL ────────────────────────────────────────
function detectService(url) {
  if (!url) return 'unknown';
  if (url.includes('diskwala')) return 'diskwala';
  if (url.includes('terabox') || url.includes('1024tera') || url.includes('terafile') || url.includes('mirrobox')) return 'terabox';
  if (url.includes('flezen')) return 'flezen';
  if (url.includes('mega.nz') || url.includes('mega.co.nz')) return 'mega';
  return 'direct';
}

// ─── Proxy stream endpoint (avoids CORS issues) ──────────────────────────────
app.get('/api/stream', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'URL required' });

  try {
    const range = req.headers.range;
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Referer': new URL(url).origin,
    };
    if (range) headers['Range'] = range;

    const upstream = await axios.get(url, {
      responseType: 'stream',
      headers,
      timeout: 30000,
    });

    // Forward relevant headers
    const forwardHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
    forwardHeaders.forEach(h => {
      if (upstream.headers[h]) res.setHeader(h, upstream.headers[h]);
    });

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(upstream.status);
    upstream.data.pipe(res);
  } catch (err) {
    res.status(502).json({ error: 'Could not fetch stream', detail: err.message });
  }
});

// ─── Resolve share link → direct video URL ───────────────────────────────────
app.post('/api/resolve', async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'URL required' });

  const service = detectService(url);

  try {
    if (service === 'diskwala') {
      const result = await resolveDiskwala(url);
      return res.json(result);
    }
    if (service === 'terabox') {
      const result = await resolveTerabox(url);
      return res.json(result);
    }
    if (service === 'flezen') {
      const result = await resolveFlezen(url);
      return res.json(result);
    }
    // For direct links just return as-is
    return res.json({ files: [{ name: url.split('/').pop() || 'video', url, type: 'video' }], service });
  } catch (err) {
    res.status(502).json({ error: 'Could not resolve link', detail: err.message });
  }
});

// ─── DiskWala resolver ────────────────────────────────────────────────────────
async function resolveDiskwala(shareUrl) {
  const cheerio = require('cheerio');
  const resp = await axios.get(shareUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    timeout: 15000,
  });
  const $ = cheerio.load(resp.data);

  const files = [];

  // Try to find direct video sources
  $('video source, video').each((_, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src');
    if (src) files.push({ name: src.split('/').pop().split('?')[0] || 'video.mp4', url: src, type: 'video' });
  });

  // Try to find download links
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    const text = $(el).text().trim();
    if (href && (href.match(/\.(mp4|mkv|avi|mov|webm|flv)/i) || text.toLowerCase().includes('download'))) {
      const fullUrl = href.startsWith('http') ? href : new URL(href, shareUrl).href;
      files.push({ name: href.split('/').pop().split('?')[0] || text || 'file', url: fullUrl, type: 'video' });
    }
  });

  // Fallback: look for JSON data in page scripts
  const scripts = $('script:not([src])').map((_, el) => $(el).html()).get().join('\n');
  const urlMatches = scripts.matchAll(/"(https?:\/\/[^"]+\.(mp4|m3u8|mkv|webm)(?:[^"]*))"/gi);
  for (const m of urlMatches) {
    files.push({ name: m[1].split('/').pop().split('?')[0] || 'video', url: m[1], type: 'video' });
  }

  return { files: [...new Map(files.map(f => [f.url, f])).values()], service: 'diskwala' };
}

// ─── Terabox resolver ─────────────────────────────────────────────────────────
async function resolveTerabox(shareUrl) {
  const cheerio = require('cheerio');
  // Terabox public share API approach
  const shortcode = shareUrl.split('/s/').pop()?.split('?')[0] || shareUrl.split('/').pop();

  try {
    const apiUrl = `https://www.terabox.com/api/shorturlinfo?shorturl=${shortcode}&root=1`;
    const resp = await axios.get(apiUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Referer': 'https://www.terabox.com',
      },
      timeout: 15000,
    });

    const data = resp.data;
    const files = [];

    if (data.list) {
      for (const item of data.list) {
        files.push({
          name: item.server_filename || item.filename || 'file',
          url: item.dlink || item.path,
          size: item.size,
          type: item.isdir ? 'folder' : 'file',
        });
      }
    }
    return { files, service: 'terabox' };
  } catch {
    // Fallback: scrape page
    const resp = await axios.get(shareUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      timeout: 15000,
    });
    const $ = cheerio.load(resp.data);
    const files = [];
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (href && href.match(/\.(mp4|mkv|avi|webm)/i)) {
        files.push({ name: href.split('/').pop().split('?')[0], url: href, type: 'video' });
      }
    });
    return { files, service: 'terabox' };
  }
}

// ─── Flezen resolver ──────────────────────────────────────────────────────────
async function resolveFlezen(shareUrl) {
  const cheerio = require('cheerio');
  const resp = await axios.get(shareUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    timeout: 15000,
  });
  const $ = cheerio.load(resp.data);
  const files = [];

  $('video source, video[src]').each((_, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src');
    if (src) files.push({ name: src.split('/').pop().split('?')[0] || 'video.mp4', url: src, type: 'video' });
  });

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (href.match(/\.(mp4|mkv|avi|mov|webm)/i) || href.includes('/download/')) {
      const full = href.startsWith('http') ? href : new URL(href, shareUrl).href;
      files.push({ name: href.split('/').pop().split('?')[0] || 'file', url: full, type: 'video' });
    }
  });

  const scripts = $('script:not([src])').map((_, el) => $(el).html()).get().join('\n');
  const urlMatches = scripts.matchAll(/"(https?:\/\/[^"]+\.(mp4|m3u8|mkv|webm)(?:[^"]*))"/gi);
  for (const m of urlMatches) {
    files.push({ name: m[1].split('/').pop().split('?')[0] || 'video', url: m[1], type: 'video' });
  }

  return { files: [...new Map(files.map(f => [f.url, f])).values()], service: 'flezen' };
}

// ─── Download proxy (triggers browser download) ───────────────────────────────
app.get('/api/download', async (req, res) => {
  const { url, filename } = req.query;
  if (!url) return res.status(400).json({ error: 'URL required' });

  try {
    const upstream = await axios.get(url, {
      responseType: 'stream',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Referer': new URL(url).origin,
      },
      timeout: 30000,
    });

    const name = filename || url.split('/').pop().split('?')[0] || 'download';
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('Content-Type', upstream.headers['content-type'] || 'application/octet-stream');
    if (upstream.headers['content-length']) {
      res.setHeader('Content-Length', upstream.headers['content-length']);
    }
    upstream.data.pipe(res);
  } catch (err) {
    res.status(502).json({ error: 'Download failed', detail: err.message });
  }
});

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (_, res) => res.json({ status: 'ok', version: '1.0.0' }));

app.listen(PORT, () => console.log(`CloudPlay running on http://localhost:${PORT}`));
