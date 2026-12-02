export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { type, url, pin, q, id } = req.query;

  try {
    // 1. LISTA M3U (protetta da PIN o da URL)
    if (type === 'm3u') {
      let targetUrl = url;
      if (pin) {
    const expectedPin = process.env.DOMEPLAY_PIN || process.env.SECRET_PIN || process.env.PIN || '2305';
    if (pin !== expectedPin) {
      return res.status(401).json({ error: 'PIN non valido' });
    }
    targetUrl = process.env.M3U_URL || process.env.PLAYLIST_URL || process.env.IPTV_URL || process.env.M3U;
  }
      if (!targetUrl) return res.status(400).json({ error: 'URL M3U mancante' });

      const response = await fetch(targetUrl, {
        headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' }
      });
      if (!response.ok) return res.status(response.status).send('Errore download M3U');
      const text = await response.text();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(text);
    }

    // 2. RICERCA YOUTUBE
    if (type === 'yt') {
      if (!q) return res.status(400).json({ items: [] });
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const response = await fetch(searchUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'it-IT,it;q=0.9'
        }
      });
      const html = await response.text();
      const match = html.match(/var ytInitialData = ({.*?});<\/script>/);
      if (!match) return res.status(200).json({ items: [] });

      const data = JSON.parse(match[1]);
      const contents =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents || [];

      const items = [];
      for (const entry of contents) {
        const v = entry.videoRenderer;
        if (!v || !v.videoId) continue;
        items.push({
          id: v.videoId,
          title: v.title?.runs?.[0]?.text || 'Video YouTube',
          author: v.ownerText?.runs?.[0]?.text || '',
          thumb: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`
        });
        if (items.length >= 16) break;
      }
      return res.status(200).json({ items });
    }

    // 3. STREAM YOUTUBE VIA VERCEL (senza iframe esterno)
    if (type === 'ytstream') {
      if (!id) return res.status(400).send('ID video mancante');

      const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip'
        },
        body: JSON.stringify({
          videoId: id,
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '19.29.37',
              androidSdkVersion: 34,
              hl: 'it',
              gl: 'IT'
            }
          }
        })
      });

      const playerData = await playerRes.json();
      const formats = playerData?.streamingData?.formats || [];
      const chosen = formats.find(f => f.itag === 18) || formats[0];

      if (!chosen || !chosen.url) {
        return res.status(502).send('Flusso video non disponibile per questo contenuto');
      }

      const forwardHeaders = {
        'User-Agent': 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip'
      };
      if (req.headers.range) forwardHeaders['Range'] = req.headers.range;

      const mediaRes = await fetch(chosen.url, { headers: forwardHeaders });
      res.status(mediaRes.status);
      ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach(h => {
        const val = mediaRes.headers.get(h);
        if (val) res.setHeader(h, val);
      });

      const arrayBuffer = await mediaRes.arrayBuffer();
      return res.send(Buffer.from(arrayBuffer));
    }

    // 4. PROXY STREAM IPTV (per link http://)
    if (type === 'stream') {
      if (!url) return res.status(400).send('URL stream mancante');
      const forwardHeaders = { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' };
      if (req.headers.range) forwardHeaders['Range'] = req.headers.range;

      const upstream = await fetch(url, { headers: forwardHeaders });
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type') || 'application/octet-stream';
      res.setHeader('Content-Type', ct);

      if (ct.includes('mpegurl') || url.includes('.m3u8')) {
        let playlist = await upstream.text();
        const baseUrl = url.substring(0, url.lastIndexOf('/') + 1);
        playlist = playlist
          .split('\n')
          .map(line => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) return line;
            const abs = trimmed.startsWith('http') ? trimmed : baseUrl + trimmed;
            return `/api/proxy?type=stream&url=${encodeURIComponent(abs)}`;
          })
          .join('\n');
        return res.send(playlist);
      }

      const buf = await upstream.arrayBuffer();
      return res.send(Buffer.from(buf));
    }

    return res.status(400).json({ error: 'Parametro type non valido' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
