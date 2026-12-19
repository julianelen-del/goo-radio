const FEEDS = [
  {
    id: 'jackpot',
    sectionName: 'Jackpot Cultural',
    url: 'https://jackpot-cultural-app.vercel.app/podcast.xml'
  }
  // Cuando tu socio te pase el Feed RSS de Encerrados Afuera, descomentá y pegalo acá:
  // ,{
  //   id: 'encerrados',
  //   sectionName: 'Encerrados Afuera Radio',
  //   url: 'https://URL_DEL_RSS_DE_ENCERRADOS_AFUERA'
  // }
];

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
  if (!clean) return 180;
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  const parts = clean.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 180;
}

function extractTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
  const episodes = [];

  for (const feed of FEEDS) {
    try {
      const response = await fetch(feed.url);
      if (!response.ok) continue;
      const xml = await response.text();
      const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];

      for (const item of items.slice(0, 15)) {
        const encMatch = item.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
        if (!encMatch) continue;
        episodes.push({
          id: extractTag(item, 'guid') || encMatch[1],
          section_id: feed.id,
          sectionName: feed.sectionName,
          title: extractTag(item, 'title') || feed.sectionName,
          description: extractTag(item, 'description'),
          audio_url: encMatch[1],
          duration: parseDuration(extractTag(item, 'itunes:duration'))
        });
      }
    } catch (e) {
      console.error('Error feed', feed.id, e);
    }
  }

  res.status(200).json({ episodes });
};