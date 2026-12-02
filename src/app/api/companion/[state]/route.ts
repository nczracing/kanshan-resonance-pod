import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { KANSHAN_ASSETS } from '@/lib/fsm';

export async function GET(request: Request, { params }: { params: { state: string } }) {
  const asset = Object.values(KANSHAN_ASSETS).find(({ state }) => state.toLowerCase() === params.state);
  if (!asset) return new Response(null, { status: 404 });

  const publicDir = path.join(process.cwd(), 'public');
  let filename = path.join(publicDir, asset.gifPath);
  let mime = 'image/gif';
  let info = await stat(filename).catch(() => null);
  if (!info?.isFile()) {
    filename = path.join(publicDir, asset.fallbackSvgPath);
    mime = 'image/svg+xml';
    info = await stat(filename).catch(() => null);
    if (!info?.isFile()) return new Response(null, { status: 404 });
  }
  const etag = `"${Math.trunc(info.mtimeMs).toString(36)}-${info.size.toString(36)}"`;
  const headers = {
    'Content-Type': mime,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
  };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const stream = Readable.toWeb(createReadStream(filename)) as ReadableStream<Uint8Array>;
  return new Response(stream, { headers: { ...headers, 'Content-Length': String(info.size) } });
}
