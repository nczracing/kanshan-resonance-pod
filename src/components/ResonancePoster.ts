import QRCode from 'qrcode';

interface PosterContent {
  title: string;
  author: string;
  quote: string;
  highlightCount: number;
  footerNote: string;
  mascotUrl: string;
  qr: { url: string; label: string } | null;
}

const width = 640;
const inset = 40;
const contentWidth = width - inset * 2;
const fontStack = 'system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const palette = {
  paper: '#f2f3ea',
  surface: '#fbfaf5',
  ink: '#20392f',
  muted: '#465e52',
  accent: '#28624e',
  rule: '#d4dfd1',
};

function setText(ctx: CanvasRenderingContext2D, size: number, weight: number, color: string) {
  ctx.font = `${weight} ${size}px ${fontStack}`;
  ctx.fillStyle = color;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, lineWidth: number, maxLines: number) {
  const lines: string[] = [];
  let line = '';
  for (const character of text.replace(/\s+/g, ' ').trim()) {
    if (ctx.measureText(line + character).width > lineWidth) {
      if (lines.length >= maxLines - 1) {
        const condensed = Array.from(line);
        while (condensed.length && ctx.measureText(`${condensed.join('')}…`).width > lineWidth) {
          condensed.pop();
        }
        lines.push(`${condensed.join('').trimEnd()}…`);
        return lines;
      }
      lines.push(line.trimEnd());
      line = character.trimStart();
    } else {
      line += character;
    }
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.fill();
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

export async function createResonancePoster(content: PosterContent): Promise<Blob> {
  const [mascot, qr] = await Promise.all([
    loadImage(content.mascotUrl),
    content.qr ? QRCode.toCanvas(content.qr.url, {
      width: 182,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: palette.ink, light: palette.surface },
    }).catch(() => null) : null,
  ]);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE');

  setText(ctx, 36, 750, palette.ink);
  const title = wrapText(ctx, content.title, contentWidth, 4);
  setText(ctx, 21, 500, palette.muted);
  const author = wrapText(ctx, content.author, contentWidth, 2);
  setText(ctx, 25, 500, palette.ink);
  const quotes = wrapText(ctx, `「${content.quote}」`, contentWidth - 64, 6);

  const titleTop = 112;
  const authorTop = titleTop + title.length * 47 + 4;
  const quoteTop = authorTop + author.length * 29 + 28;
  const quoteHeight = quotes.length * 36 + 42;
  const footerTop = quoteTop + quoteHeight + 28;
  const height = footerTop + 147;
  const resolution = 2;
  canvas.width = width * resolution;
  canvas.height = height * resolution;
  ctx.scale(resolution, resolution);
  ctx.textBaseline = 'top';

  ctx.fillStyle = palette.paper;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = palette.accent;
  roundRect(ctx, inset, 36, 174, 42, 21);
  setText(ctx, 22, 700, palette.surface);
  ctx.fillText('看山同频舱', inset + 23, 43);
  setText(ctx, 22, 600, palette.accent);
  ctx.textAlign = 'right';
  ctx.fillText('同频共振卡', width - inset, 45);
  ctx.textAlign = 'left';

  setText(ctx, 36, 750, palette.ink);
  title.forEach((line, index) => ctx.fillText(line, inset, titleTop + index * 47));
  setText(ctx, 21, 500, palette.muted);
  author.forEach((line, index) => ctx.fillText(line, inset, authorTop + index * 29));

  ctx.fillStyle = palette.surface;
  roundRect(ctx, inset, quoteTop, contentWidth, quoteHeight, 16);
  ctx.fillStyle = palette.accent;
  roundRect(ctx, inset + 4, quoteTop + 10, 4, quoteHeight - 20, 2);
  setText(ctx, 25, 500, palette.ink);
  quotes.forEach((line, index) => ctx.fillText(line, inset + 32, quoteTop + 22 + index * 36));

  ctx.fillStyle = palette.rule;
  ctx.fillRect(inset, footerTop, contentWidth, 1);
  if (mascot) ctx.drawImage(mascot, inset, footerTop + 22, 90, 90);

  const statsX = inset + (mascot ? 108 : 0);
  setText(ctx, 24, 700, palette.accent);
  ctx.fillText(`点亮 ${content.highlightCount} 段`, statsX, footerTop + 35);
  setText(ctx, 19, 500, palette.muted);
  ctx.fillText(content.footerNote, statsX, footerTop + 72, 310);

  if (qr && content.qr) {
    const qrSize = 91;
    const qrX = width - inset - qrSize;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, qrX, footerTop + 17, qrSize, qrSize);
    setText(ctx, 16, 600, palette.muted);
    ctx.textAlign = 'center';
    ctx.fillText(content.qr.label, qrX + qrSize / 2, footerTop + 112);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG_EXPORT_FAILED'));
    }, 'image/png');
  });
}
