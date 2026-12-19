const FEEDS = [
  {
    id: 'jackpot',
    sectionName: 'Jackpot Cultural',
    url: 'https://jackpot-cultural-app.vercel.app/podcast.xml',
    maxAgeDays: 7
  },
  {
    id: 'encerrados',
    sectionName: 'Encerrados Afuera Radio',
    url: 'https://feeds.feedburner.com/Encerrados_Afuera_Podcasts',
    maxAgeDays: 365
  }
];

function getLastSundayCutoffMs() {
  const arOffsetMs = -3 * 60 * 60 * 1000;
  const nowAr = new Date(Date.now() + arOffsetMs);
  const day = nowAr.getUTCDay(); // 0 = Domingo
  const sundayAr = new Date(Date.UTC(
    nowAr.getUTCFullYear(),
    nowAr.getUTCMonth(),
    nowAr.getUTCDate() - day,
    0, 0, 0, 0
  ));
  return sundayAr.getTime() - arOffsetMs;
}

function decodeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function parseDuration(raw = '') {
  const clean = decodeXml(raw);
  if (!clean) return 1800;
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  const parts = clean.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 1800;
}

function extractTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
  const lastSundayMs = getLastSundayCutoffMs();
  const grouped = [];

  for (const feed of FEEDS) {
    const list = [];
    const minPubMs = lastSundayMs - feed.maxAgeDays * 86400 * 1000;

    try {
      const response = await fetch(feed.url, {
        redirect: 'follow',
        headers: { 'User-Agent': 'GooRadio/1.0' }
      });
      if (!response.ok) {
        grouped.push(list);
        continue;
      }
      const xml = await response.text();
      const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) || [];

      for (const item of items) {
        const encMatch =
          item.match(/<enclosure[^>]+url=["']([^"']+)["']/i) ||
          item.match(/<media:content[^>]+url=["']([^"']+)["']/i);
        if (!encMatch) continue;

        const pubRaw = extractTag(item, 'pubDate');
        const pubTime = pubRaw ? new Date(pubRaw).getTime() || 0 : 0;
        if (pubTime && pubTime < minPubMs) continue;

        list.push({
          id: extractTag(item, 'guid') || encMatch[1],
          section_id: feed.id,
          sectionName: feed.sectionName,
          title: extractTag(item, 'title') || feed.sectionName,
          description: extractTag(item, 'description'),
          audio_url: encMatch[1],
          duration: parseDuration(extractTag(item, 'itunes:duration')),
          pubTime
        });
      }

      list.sort((a, b) => b.pubTime - a.pubTime);
    } catch (e) {
      console.error('Error feed', feed.id, e);
    }
    grouped.push(list);
  }

  const episodes = [];
  const maxLen = Math.max(...grouped.map(g => g.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of grouped) {
      if (list[i]) episodes.push(list[i]);
    }
  }

  res.status(200).json({ episodes });
};