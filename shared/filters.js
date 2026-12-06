/*
 * Filter presets shared by the browser (live preview) and the server (ffmpeg render),
 * so what you see in the editor is what gets burned into the clip.
 * Values adapted from CSSgram by Una Kravets (https://github.com/una/CSSgram, MIT),
 * plus three hookd originals in the app palette.
 * b = brightness, c = contrast, s = saturate, p = sepia, h = hue-rotate (deg),
 * tint = colour wash laid over the frame (drawn into the overlay layer).
 */
(function (root) {
  const FILTERS = [
    { id: 'normal',    name: 'Normal' },
    { id: 'candy',     name: 'Candy',    s: 1.2, b: 1.04, tint: 'rgba(249,198,220,0.22)' },
    { id: 'sky',       name: 'Sky',      b: 1.06, c: 1.05, tint: 'rgba(159,216,245,0.20)' },
    { id: 'golden',    name: 'Golden',   p: 0.2, s: 1.3, b: 1.05, tint: 'rgba(255,213,79,0.18)' },
    { id: 'clarendon', name: 'Clarendon', c: 1.2, s: 1.35, tint: 'rgba(127,187,227,0.12)' },
    { id: 'gingham',   name: 'Gingham',  b: 1.05, h: -10, tint: 'rgba(230,230,250,0.22)' },
    { id: 'juno',      name: 'Juno',     b: 1.15, c: 1.15, s: 1.8, p: 0.35, tint: 'rgba(127,187,227,0.10)' },
    { id: 'lark',      name: 'Lark',     c: 0.9, tint: 'rgba(242,242,242,0.10)' },
    { id: 'valencia',  name: 'Valencia', b: 1.08, c: 1.08, p: 0.08, tint: 'rgba(58,3,57,0.10)' },
    { id: 'xpro2',     name: 'X-Pro II', p: 0.3, tint: 'rgba(0,0,0,0.12)' },
    { id: 'lofi',      name: 'Lo-Fi',    c: 1.5, s: 1.1 },
    { id: 'ludwig',    name: 'Ludwig',   b: 1.05, c: 1.05, s: 2 },
    { id: 'moon',      name: 'Moon',     b: 1.1, c: 1.1, s: 0 },
  ];
  const get = id => FILTERS.find(f => f.id === id) || FILTERS[0];
  const n = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

  // CSS filter string, applied in the same order as the ffmpeg chain below.
  function css(id) {
    const f = get(id);
    return `brightness(${n(f.b, 1)}) contrast(${n(f.c, 1)}) saturate(${n(f.s, 1)}) sepia(${n(f.p, 0)}) hue-rotate(${n(f.h, 0)}deg)`;
  }

  // ffmpeg filter chain (comma separated) for the same look.
  function ffmpeg(id) {
    const f = get(id), out = [];
    const b = n(f.b, 1), c = n(f.c, 1), s = n(f.s, 1), p = n(f.p, 0), h = n(f.h, 0);
    if (b !== 1) out.push(`colorchannelmixer=rr=${b}:gg=${b}:bb=${b}`);
    if (c !== 1 || s !== 1) out.push(`eq=contrast=${c}:saturation=${s}`);
    if (p > 0) {
      const q = 1 - p; // CSS sepia(p) matrix
      const m = [
        0.393 + 0.607 * q, 0.769 - 0.769 * q, 0.189 - 0.189 * q,
        0.349 - 0.349 * q, 0.686 + 0.314 * q, 0.168 - 0.168 * q,
        0.272 - 0.272 * q, 0.534 - 0.534 * q, 0.131 + 0.869 * q,
      ].map(v => v.toFixed(4));
      out.push(`colorchannelmixer=rr=${m[0]}:rg=${m[1]}:rb=${m[2]}:gr=${m[3]}:gg=${m[4]}:gb=${m[5]}:br=${m[6]}:bg=${m[7]}:bb=${m[8]}`);
    }
    if (h) out.push(`hue=h=${h}`);
    return out.join(',') || 'null';
  }

  const api = { FILTERS, get, css, ffmpeg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HookdFilters = api;
})(typeof self !== 'undefined' ? self : this);
