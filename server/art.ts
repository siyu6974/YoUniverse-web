// AI line art for a figure: asks Claude for a small SVG drawn around the figure's stars.
// The reply is untrusted text, so cleanSvg accepts only plain drawing elements before anything reaches a browser.
import Anthropic from '@anthropic-ai/sdk';

export interface ArtRequest { name: string; story?: string; culture?: string; stars: [number, number][]; lines: number[][]; }

const DEFAULT_MODEL = 'claude-opus-5-5';
const ALLOWED = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect']);
const ATTRS = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'transform',
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'viewBox', 'xmlns']);

/** Returns a safe SVG built only from plain shapes, or null when the text holds no usable drawing. */
export function cleanSvg(text: string): string | null {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m || m[0].length > 60_000) return null;
  let shapes = 0, bad = false;
  const body = m[0].replace(/<!--[\s\S]*?-->/g, '').replace(/<(\/?)([a-zA-Z][\w:-]*)([^<>]*?)(\/?)>/g, (_all, close: string, tag: string, attrs: string, selfClose: string) => {
    const t = tag.toLowerCase();
    if (!ALLOWED.has(t)) { bad = true; return ''; }
    if (close) return `</${t}>`;
    if (t !== 'svg' && t !== 'g') shapes++;
    const kept: string[] = [];
    for (const a of attrs.matchAll(/([a-zA-Z][\w:-]*)\s*=\s*"([^"]*)"/g)) {
      if (!ATTRS.has(a[1]) || /url\(|javascript:|[<>&]/i.test(a[2]) || a[2].length > 20_000) continue;
      kept.push(`${a[1]}="${a[2]}"`);
    }
    return t === 'svg'
      ? '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">'
      : `<${t}${kept.length ? ' ' + kept.join(' ') : ''}${selfClose ? '/' : ''}>`;
  });
  // Anything that was not a known shape (text, scripts, images, styles) makes the whole drawing unusable.
  if (bad || shapes < 1 || /<(?!\/?(?:svg|g|path|circle|ellipse|line|polyline|polygon|rect)\b)/i.test(body)) return null;
  return body.replace(/>[^<]+</g, '><');
}

export function validArtRequest(b: unknown): ArtRequest | null {
  const r = b as Partial<ArtRequest> | null;
  if (!r || typeof r.name !== 'string' || !r.name.trim() || !Array.isArray(r.stars) || !Array.isArray(r.lines)) return null;
  if (r.stars.length < 3 || r.stars.length > 40 || r.lines.length > 40) return null;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= -64 && v <= 576;
  if (!r.stars.every((s) => Array.isArray(s) && s.length === 2 && num(s[0]) && num(s[1]))) return null;
  if (!r.lines.every((l) => Array.isArray(l) && l.length <= 40 && l.every((i) => Number.isInteger(i) && i >= 0 && i < r.stars!.length))) return null;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);
  return { name: text(r.name, 80)!, story: text(r.story, 600), culture: text(r.culture, 400), stars: r.stars as [number, number][], lines: r.lines as number[][] };
}

const SYSTEM = `You draw constellation illustrations for a star atlas, as SVG line art.

The user gives a figure's name, optionally its story and the culture it belongs to, and the positions of its stars on a 512x512 canvas (x right, y down), with the lines that join them. Draw the thing the figure is named for so that it fits those stars: important parts of the drawing (head, joints, tips, corners) should land on the star positions, and the pose should follow the lines.

Rules for the SVG:
- Reply with one <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"> element and nothing else.
- Use only path, circle, ellipse, line, polyline, polygon, rect and g. No text, images, styles, gradients, filters or scripts.
- Engraved line-art look: strokes in #cfe0ff, stroke-width 2 to 4, round caps and joins, fill="none" or a very faint fill (fill-opacity at most 0.1). The picture is shown glowing over a black sky, so dark colours are invisible and solid fills hide the stars.
- A recognisable silhouette drawn with curves, plus a little inner detail (an eye, folds, feathers, spokes). Do not just retrace the star lines, and do not draw the stars themselves.
- Keep everything at least 20 px inside the canvas edge.`;

export function artGeneratorReady(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

let client: Anthropic | undefined;

/** Asks Claude for line art. Returns a cleaned SVG, or throws with a message that is safe to show. */
export async function generateArt(req: ArtRequest): Promise<string> {
  client ??= new Anthropic();
  const model = process.env.YO_ART_MODEL || DEFAULT_MODEL;
  const prompt = [
    `Figure: ${req.name}`,
    req.story && `Its story: ${req.story}`,
    req.culture && `The culture it belongs to: ${req.culture}`,
    'Stars (index: x, y):',
    ...req.stars.map((s, i) => `  ${i}: ${Math.round(s[0])}, ${Math.round(s[1])}`),
    'Lines between star indexes:',
    ...req.lines.map((l) => '  ' + l.join(' - ')),
  ].filter(Boolean).join('\n');
  let text = '';
  try {
    // On the default model a declined request is retried on a fallback model inside the same call.
    const res = await client.beta.messages.create({
      model, max_tokens: 16000,
      output_config: { effort: 'medium' },
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
      ...(model === DEFAULT_MODEL ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
    if (res.stop_reason === 'refusal') throw new Error('The artist declined to draw that. Try another name, or draw it yourself.');
    for (const block of res.content) if (block.type === 'text') text += block.text;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('The artwork generator is not set up correctly on this server.');
    if (err instanceof Anthropic.RateLimitError) throw new Error('The artwork generator is busy. Try again in a minute.');
    if (err instanceof Anthropic.APIError) throw new Error('The artwork generator could not be reached. Try again.');
    throw err;
  }
  const svg = cleanSvg(text);
  if (!svg) throw new Error('That drawing did not come out right. Try again.');
  return svg;
}
