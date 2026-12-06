const test = require('node:test');
const assert = require('node:assert');
const F = require('../shared/filters');

test('every filter has a unique id and a name', () => {
  const ids = F.FILTERS.map(f => f.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const f of F.FILTERS) assert.ok(f.name, `${f.id} needs a name`);
});

test('unknown filter falls back to normal', () => {
  assert.strictEqual(F.get('does-not-exist').id, 'normal');
  assert.strictEqual(F.ffmpeg('normal'), 'null');
});

test('css and ffmpeg strings are built for every preset', () => {
  for (const f of F.FILTERS) {
    assert.match(F.css(f.id), /^brightness\(.+\) contrast\(.+\) saturate\(.+\) sepia\(.+\) hue-rotate\(.+deg\)$/);
    const chain = F.ffmpeg(f.id);
    assert.ok(chain.length > 0);
    assert.doesNotMatch(chain, /NaN|undefined/);
  }
});

test('golden uses sepia and saturation in ffmpeg', () => {
  const chain = F.ffmpeg('golden');
  assert.match(chain, /eq=contrast=1:saturation=1.3/);
  assert.match(chain, /colorchannelmixer=rr=0\.\d+:rg=/);
});
