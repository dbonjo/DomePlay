// Memoria temporanea per i link inviati dall'Oppo all'Auto
let sharedLinks = {};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { type, url, pin, q } = req.query;
  const validPin = process.env.ACCESS_PIN || '2305';

  try {
    // 1. LISTA M3U PRIVATA O PUBBLICA (TV O RADIO)
    if (type === 'm3u') {
      let targetUrl = url;
      if (pin) {
        if (pin !== validPin) return res.status(401).json({ error: 'PIN non valido' });
        targetUrl = process.env.M3U_URL;
      }
      if (!targetUrl) return res.status(400).json({ error: 'URL M3U mancante' });

      const response = await fetch(targetUrl, {
        headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' }
      });
      const text = await response.text();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(text);
    }

    // 2. PROXY FLUSSI HTTP -> HTTPS
    if (type === 'stream' && url) {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' }
      });
      const contentType = response.headers.get('content-type') || 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      const buffer = Buffer.from(await response.arrayBuffer());
      return res.status(200).send(buffer);
    }

    // 3. RICERCA YOUTUBE LEGGERA
    if (type === 'yt' && q) {
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const response = await fetch(searchUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept-Language': 'it-IT,it;q=0.9'
        }
      });
      const html = await response.text();
      const match = html.match(/var ytInitialData = ({.*?});<\/script>/);
      const items = [];
      if (match) {
        const data = JSON.parse(match[1]);
        const contents =
          data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents?.[0]
            ?.itemSectionRenderer?.contents || [];
        for (const entry of contents) {
          const v = entry.videoRenderer;
          if (v && v.videoId) {
            items.push({
              id: v.videoId,
              title: v.title?.runs?.[0]?.text || 'Video YouTube',
              author: v.ownerText?.runs?.[0]?.text || '',
              thumb: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`
            });
          }
          if (items.length >= 12) break;
        }
      }
      return res.status(200).json({ items });
    }

    // 4. PONTE LINK RAPIDI OPPO -> AUTO (Car Mode)
    if (type === 'links') {
      const room = pin || '2305';
      if (room !== validPin) return res.status(401).json({ error: 'PIN non valido' });
      return res.status(200).json({ items: sharedLinks[room] || [] });
    }

    if (type === 'push' && req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const room = body.pin || pin || '2305';
      if (room !== validPin) return res.status(401).json({ error: 'PIN non valido' });

      if (!sharedLinks[room]) sharedLinks[room] = [];

      if (body.action === 'clear') {
        sharedLinks[room] = [];
        return res.status(200).json({ ok: true, items: [] });
      }

      if (body.action === 'delete' && body.id) {
        sharedLinks[room] = sharedLinks[room].filter(item => item.id !== body.id);
        return res.status(200).json({ ok: true, items: sharedLinks[room] });
      }

      if (body.url) {
        sharedLinks[room].unshift({
          id: Date.now().toString(),
          url: body.url.trim(),
          label: (body.label || body.url).trim(),
          time: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
        });
        sharedLinks[room] = sharedLinks[room].slice(0, 20);
      }
      return res.status(200).json({ ok: true, items: sharedLinks[room] });
    }

    return res.status(400).json({ error: 'Richiesta non valida' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
