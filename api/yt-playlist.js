function decodeHtml(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractPlaylistId(input = '') {
  const m = input.match(/[?&]list=([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{12,}$/.test(input.trim())) return input.trim();
  return null;
}

module.exports = async (req, res) => {
  const rawUrl = (req.query.url || '').trim();
  const listId = extractPlaylistId(rawUrl);
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (!apiKey) {
    return res.status(400).json({ error: 'Falta configurar YOUTUBE_API_KEY en Vercel.', items: [] });
  }
  if (!listId) {
    return res.status(400).json({ error: 'Link o ID de playlist de YouTube inválido.', items: [] });
  }

  try {
    const rawItems = [];
    let pageToken = '';

    // Trae hasta 100 canciones de la playlist (2 páginas de 50)
    for (let page = 0; page < 2; page++) {
      const apiUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(listId)}&key=${encodeURIComponent(apiKey)}${pageToken ? `&pageToken=${pageToken}` : ''}`;
      const r = await fetch(apiUrl);
      const data = await r.json();

      if (data.error) {
        return res.status(400).json({ error: data.error.message || 'Error leyendo playlist.', items: [] });
      }

      for (const it of (data.items || [])) {
        const videoId = it.snippet?.resourceId?.videoId;
        const title = decodeHtml(it.snippet?.title || '');
        if (!videoId || title === 'Deleted video' || title === 'Private video') continue;
        rawItems.push({ videoId, title });
      }

      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    // Verificar cuáles permiten embeberse en webs externas
    const embeddableIds = new Set();
    for (let i = 0; i < rawItems.length; i += 50) {
      const chunk = rawItems.slice(i, i + 50).map(x => x.videoId).join(',');
      const vRes = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${chunk}&key=${encodeURIComponent(apiKey)}`);
      const vData = await vRes.json();
      for (const v of (vData.items || [])) {
        if (v.status?.embeddable !== false) embeddableIds.add(v.id);
      }
    }

    const items = rawItems.filter(it => embeddableIds.has(it.videoId));
    return res.status(200).json({ items, totalFound: rawItems.length });
  } catch (e) {
    return res.status(500).json({ error: 'Error conectando con YouTube.', items: [] });
  }
};