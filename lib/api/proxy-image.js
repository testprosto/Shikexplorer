module.exports = async (req, res) => {
  const url = req.query.url;
  if (!url || !url.startsWith('http')) {
    res.statusCode = 400;
    return res.end('Invalid URL');
  }

  try {
    const upstream = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://shikimori.io/'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!upstream.ok) {
      res.statusCode = upstream.status;
      return res.end();
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');

    const buffer = await upstream.arrayBuffer();
    res.end(Buffer.from(buffer));
  } catch (err) {
    res.statusCode = 502;
    res.end();
  }
};
