function decodeHtml(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

module.exports = async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'Falta texto de búsqueda', results: [] });

  const apiKey = process.env.YOUTUBE_API_KEY;

  // 1. Camino oficial y estable (100% gratis hasta 100 búsquedas/día)
  if (apiKey) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=5&q=${encodeURIComponent(q)}&key=${encodeURIComponent(apiKey)}`;
      const r = await fetch(url);
      const data = await r.json();
      if (data.items) {
        const results = data.items.map(it => ({
          videoId: it.id.videoId,
          title: decodeHtml(it.snippet.title),
          channel: decodeHtml(it.snippet.channelTitle)
        }));
        return res.status(200).json({ mode: 'api', results });
      }
    } catch (e) {
      console.error('YT API error', e);
    }
  }

  // 2. Fallback sin clave (puede ser limitado ocasionalmente por YouTube)
  try {
    const htmlRes = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'es-AR,es;q=0.9'
      }
    });
    const html = await htmlRes.text();
    const matches = [...html.matchAll(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]*?"title":\{"runs":\[\{"text":"([^"]+)"\}/g)];
    const seen = new Set();
    const results = [];

    for (const m of matches) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      results.push({
        videoId: m[1],
        title: m[2].replace(/\\u0026/g, '&').replace(/\\"/g, '"'),
        channel: 'YouTube'
      });
      if (results.length >= 5) break;
    }

    return res.status(200).json({ mode: 'fallback', results });
  } catch (e) {
    return res.status(200).json({ mode: 'error', results: [] });
  }
};