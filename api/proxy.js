export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { type, q, url, pin } = req.query;

  try {
    // 1. Ricerca YouTube
    if (type === 'yt' && q) {
      const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const response = await fetch(ytUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8'
        }
      });
      const html = await response.text();
      const match = html.match(/var ytInitialData = ({.*?});<\/script>/);
      if (!match) return res.status(500).json({ error: 'Dati YouTube non trovati' });

      const data = JSON.parse(match[1]);
      const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
      const results = [];

      for (const sec of sections) {
        const items = sec?.itemSectionRenderer?.contents || [];
        for (const item of items) {
          const v = item.videoRenderer;
          if (v && v.videoId) {
            results.push({
              id: v.videoId,
              title: v.title?.runs?.[0]?.text || 'Video YouTube',
              author: v.ownerText?.runs?.[0]?.text || '',
              thumb: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`
            });
          }
          if (results.length >= 16) break;
        }
        if (results.length >= 16) break;
      }
      return res.status(200).json({ items: results });
    }

    // 2. Scarica lista M3U principale (da URL inserito manualmente oppure da variabile Vercel protetta da PIN)
    if (type === 'm3u') {
      let targetUrl = url;
      if (!targetUrl) {
        const expectedPin = process.env.APP_PIN || '';
        if (!process.env.DEFAULT_M3U_URL || (expectedPin && pin !== expectedPin)) {
          return res.status(401).send('PIN non valido o lista privata');
        }
        targetUrl = process.env.DEFAULT_M3U_URL;
      }

      const response = await fetch(targetUrl, {
        headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' }
      });
      if (!response.ok) return res.status(response.status).send('Errore download M3U');
      const text = await response.text();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(text);
    }

    // 3. Proxy HLS (.m3u8 e segmenti .ts) per bypassare il blocco HTTP su HTTPS
    if (type === 'stream' && url) {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' },
        redirect: 'follow'
      });
      if (!response.ok) return res.status(response.status).end();

      const finalUrl = response.url || url;
      const contentType = response.headers.get('content-type') || '';

      if (finalUrl.includes('.m3u8') || contentType.includes('mpegurl') || contentType.includes('x-mpegURL')) {
        const text = await response.text();
        const baseUrl = new URL(finalUrl);
        const rewritten = text.split(/\r?\n/).map(line => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) return line;
          const absolute = new URL(trimmed, baseUrl).href;
          return `/api/proxy?type=stream&url=${encodeURIComponent(absolute)}`;
        }).join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        return res.status(200).send(rewritten);
      }

      res.setHeader('Content-Type', contentType || 'video/mp2t');
      const arrayBuffer = await response.arrayBuffer();
      return res.status(200).send(Buffer.from(arrayBuffer));
    }

    return res.status(400).json({ error: 'Parametri mancanti' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
