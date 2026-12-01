export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { type, q, url } = req.query;

  try {
    // 1. Ricerca diretta su YouTube lato server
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

    // 2. Proxy per scaricare liste M3U senza blocchi HTTP/CORS
    if (type === 'm3u' && url) {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' }
      });
      if (!response.ok) return res.status(response.status).send('Errore download M3U');
      const text = await response.text();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(text);
    }

    return res.status(400).json({ error: 'Parametri mancanti' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
