export async function readHistoricalArtifact(route, token, signal, transport = fetch) {
  const download = /^\/repos\/abinadwan\/RepoPulse\/actions\/artifacts\/[1-9]\d*\/zip$/.test(route);
  let response = await transport(`https://api.github.com${route}`, { redirect: download ? 'manual' : 'error', signal,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2026-03-10' } });
  if (download && response.status === 302 && !response.redirected) {
    const location = URL.parse(response.headers.get('location') ?? '');
    void response.body?.cancel().catch(() => {});
    // Follow the Actions storage redirect explicitly, without API headers or credentials.
    if (location?.protocol !== 'https:' || location.port || location.username || location.password || location.hash ||
        !/^[a-z0-9]+\.blob\.core\.windows\.net$/.test(location.hostname)) return { status: 302 };
    response = await transport(location, { redirect: 'error', signal });
  }
  if (response.status !== 200 || response.redirected || !response.body) {
    void response.body?.cancel().catch(() => {});
    return { status: response.redirected ? 302 : response.status };
  }
  const limit = download ? 65536 : 1048576;
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) return { status: 413 };
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks, size);
  return download ? { status: 200, body } :
    { status: 200, data: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) };
}
