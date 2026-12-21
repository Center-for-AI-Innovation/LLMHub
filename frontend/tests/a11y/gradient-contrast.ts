import type { Page } from '@playwright/test';

/**
 * Settles the contrast results axe leaves "incomplete" because the text sits on
 * a gradient or image (messageKey bgGradient / bgImage).
 *
 * For each such element it hides all text on the page, screenshots the area
 * under the element's own line boxes (clipped to what is actually visible), and
 * compares the text colour with every sampled background pixel. The lowest
 * ratio found is the worst case the reader sees. Hiding all text, not just the
 * element's, keeps neighbouring glyphs that reach into a line box (tight
 * line-height, clamped lines) from being counted as background.
 * The threshold is WCAG's: 4.5:1, or 3:1 for large text (24px, or 18.66px
 * bold).
 */

export const MEASURABLE_REASONS = new Set(['bgGradient', 'bgImage']);

export type ContrastMeasurement =
  | {
      target: string;
      ok: boolean;
      ratio: number;
      required: number;
      fg: string;
      worstBg: string;
    }
  | { target: string; error: string };

const PROBE = 'data-a11y-contrast-probe';
const HIDE_STYLE_ID = 'a11y-contrast-probe-style';
/** Cap on pixels compared per element; spread evenly over its text boxes. */
const MAX_SAMPLES = 6000;

export async function measureTextOverBackground(
  page: Page,
  targets: string[],
): Promise<ContrastMeasurement[]> {
  const results: ContrastMeasurement[] = [];
  for (const target of targets) {
    try {
      results.push(await measureOne(page, target));
    } catch (error) {
      results.push({
        target,
        error:
          error instanceof Error ? error.message.split('\n')[0] : String(error),
      });
    } finally {
      await page
        .evaluate(
          ([probe, styleId]) => {
            document.getElementById(styleId)?.remove();
            for (const el of document.querySelectorAll(`[${probe}]`))
              el.removeAttribute(probe);
          },
          [PROBE, HIDE_STYLE_ID],
        )
        .catch(() => {});
    }
  }
  return results;
}

async function measureOne(
  page: Page,
  target: string,
): Promise<ContrastMeasurement> {
  const el = page.locator(target).first();
  await el.scrollIntoViewIfNeeded({ timeout: 2000 });

  // Wait for fades to finish (card entrances, dialogs opening or closing):
  // the effective opacity must hold steady across two reads.
  const opacityOf = () =>
    el.evaluate((node) => {
      let o = 1;
      for (let n: Element | null = node; n; n = n.parentElement)
        o *= Number.parseFloat(getComputedStyle(n).opacity || '1');
      return Math.round(o * 1000) / 1000;
    });
  let last = await opacityOf();
  for (let settled = false, tries = 0; !settled; tries++) {
    if (tries >= 30) return { target, error: 'still animating' };
    await page.waitForTimeout(100);
    const now = await opacityOf();
    settled = now === last;
    last = now;
  }

  // Read the text colour and where the text is, then hide all text (and
  // currentColor icons) so only backgrounds are left on screen.
  const info = await el.evaluate(
    (node, [probe, styleId]) => {
      const element = node as HTMLElement;
      const style = getComputedStyle(element);
      // getComputedStyle is live: read the colour before the text is hidden.
      const textColor = style.color;
      let opacity = 1;
      for (let n: Element | null = element; n; n = n.parentElement) {
        opacity *= Number.parseFloat(getComputedStyle(n).opacity || '1');
      }
      const size = Number.parseFloat(style.fontSize);
      const weight = Number.parseInt(style.fontWeight, 10) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);

      let rects: DOMRect[];
      if (
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement
      ) {
        const r = element.getBoundingClientRect();
        const pad = (p: string) =>
          Number.parseFloat(style.getPropertyValue(p)) || 0;
        rects = [
          new DOMRect(
            r.x + pad('padding-left') + pad('border-left-width'),
            r.y + pad('padding-top') + pad('border-top-width'),
            r.width -
              pad('padding-left') -
              pad('padding-right') -
              pad('border-left-width') -
              pad('border-right-width'),
            r.height -
              pad('padding-top') -
              pad('padding-bottom') -
              pad('border-top-width') -
              pad('border-bottom-width'),
          ),
        ];
      } else {
        const range = document.createRange();
        range.selectNodeContents(element);
        rects = [...range.getClientRects()];
      }
      // Only the part of each line box the reader can see: inside the element
      // (line-clamp hides the rest), any ancestor that clips its overflow, and
      // the viewport.
      let visible = new DOMRect(0, 0, innerWidth, innerHeight);
      const intersect = (a: DOMRect, b: DOMRect) => {
        const x = Math.max(a.left, b.left);
        const y = Math.max(a.top, b.top);
        return new DOMRect(
          x,
          y,
          Math.min(a.right, b.right) - x,
          Math.min(a.bottom, b.bottom) - y,
        );
      };
      for (let n: Element | null = element; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (n === element || cs.overflow !== 'visible' || cs.overflowX !== 'visible')
          visible = intersect(visible, n.getBoundingClientRect());
      }
      rects = rects
        .map((r) => intersect(r, visible))
        .filter((r) => r.width >= 1 && r.height >= 1);

      element.setAttribute(probe, '');
      const hide = document.createElement('style');
      hide.id = styleId;
      hide.textContent = `*, *::before, *::after, *::placeholder, *::marker {
        color: transparent !important; -webkit-text-fill-color: transparent !important;
        text-shadow: none !important; caret-color: transparent !important;
        text-decoration-color: transparent !important; }`;
      document.head.append(hide);

      return {
        color: textColor,
        opacity,
        large,
        rects: rects.map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
      };
    },
    [PROBE, HIDE_STYLE_ID] as const,
  );

  if (info.rects.length === 0)
    return { target, error: 'no visible text boxes' };

  // One screenshot of the box around all the text, in CSS pixels.
  const x0 = Math.floor(Math.min(...info.rects.map((r) => r.x)));
  const y0 = Math.floor(Math.min(...info.rects.map((r) => r.y)));
  const x1 = Math.ceil(Math.max(...info.rects.map((r) => r.x + r.w)));
  const y1 = Math.ceil(Math.max(...info.rects.map((r) => r.y + r.h)));
  const clip = {
    x: x0,
    y: y0,
    width: Math.max(1, x1 - x0),
    height: Math.max(1, y1 - y0),
  };
  const png = await page.screenshot({
    clip,
    scale: 'css',
    animations: 'disabled',
    caret: 'hide',
  });

  // Decode in the page (it has a canvas) and compare against every sample.
  return page.evaluate(
    async ({ b64, clip, rects, color, opacity, large, target, maxSamples }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no 2d canvas');
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height).data;

      const parse = (c: string) => {
        const m = c.match(/rgba?\(([^)]+)\)/);
        if (!m) throw new Error(`unparsed colour ${c}`);
        const [r, g, b, a = '1'] = m[1].split(/[\s,/]+/).filter(Boolean);
        return [Number(r), Number(g), Number(b), Number(a)];
      };
      const lin = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const lum = (r: number, g: number, b: number) =>
        0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const hex = (r: number, g: number, b: number) =>
        `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

      // Modern browsers may report color(srgb ...) or oklch; fall back via canvas.
      let fgColor = color;
      if (!/^rgba?\(/.test(fgColor)) {
        ctx.fillStyle = color;
        fgColor = ctx.fillStyle; // normalised to #rrggbb or rgba()
        if (fgColor.startsWith('#')) {
          const n = Number.parseInt(fgColor.slice(1), 16);
          fgColor = `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
        }
      }
      const [fr, fg, fb, fa] = parse(fgColor);
      const alpha = fa * opacity;

      const area = rects.reduce((s, r) => s + r.w * r.h, 0);
      const step = Math.max(1, Math.sqrt(area / maxSamples));
      let worst = Number.POSITIVE_INFINITY;
      let worstBg = '';
      for (const r of rects) {
        for (let y = r.y; y < r.y + r.h; y += step) {
          for (let x = r.x; x < r.x + r.w; x += step) {
            const px = Math.min(
              img.width - 1,
              Math.max(0, Math.floor(x - clip.x)),
            );
            const py = Math.min(
              img.height - 1,
              Math.max(0, Math.floor(y - clip.y)),
            );
            const i = (py * img.width + px) * 4;
            const br = data[i];
            const bg = data[i + 1];
            const bb = data[i + 2];
            // Translucent text is blended over the pixel it sits on.
            const tr = fr * alpha + br * (1 - alpha);
            const tg = fg * alpha + bg * (1 - alpha);
            const tb = fb * alpha + bb * (1 - alpha);
            const l1 = lum(tr, tg, tb);
            const l2 = lum(br, bg, bb);
            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            if (ratio < worst) {
              worst = ratio;
              worstBg = hex(br, bg, bb);
            }
          }
        }
      }
      const required = large ? 3 : 4.5;
      const ratio = Math.floor(worst * 100) / 100;
      return {
        target,
        ok: ratio >= required,
        ratio,
        required,
        fg:
          alpha < 1
            ? `${hex(fr, fg, fb)} at ${Math.round(alpha * 100)}%`
            : hex(fr, fg, fb),
        worstBg,
      };
    },
    {
      b64: png.toString('base64'),
      clip,
      rects: info.rects,
      color: info.color,
      opacity: info.opacity,
      large: info.large,
      target,
      maxSamples: MAX_SAMPLES,
    },
  );
}
