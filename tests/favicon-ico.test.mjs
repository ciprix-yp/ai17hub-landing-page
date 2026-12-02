import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// /favicon.ico dadea 404 pe live (browserele il cer implicit, fara sa citeasca <link rel="icon">).
const ico = readFileSync(new URL('../public/favicon.ico', import.meta.url));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('public/favicon.ico: antet ICO (0,0,1,0) cu 3 intrari de 16, 32 si 48 px', () => {
  assert.equal(ico.readUInt16LE(0), 0, 'rezervat');
  assert.equal(ico.readUInt16LE(2), 1, 'tip = icon');
  assert.equal(ico.readUInt16LE(4), 3, 'numar de imagini');
  const sizes = [0, 1, 2].map((i) => {
    const e = ico.subarray(6 + 16 * i, 22 + 16 * i);
    assert.equal(e.readUInt8(0), e.readUInt8(1), `intrarea ${i}: patrata`);
    return e.readUInt8(0);
  });
  assert.deepEqual(sizes, [16, 32, 48]);
});

test('public/favicon.ico: fiecare intrare indica o imagine PNG intreaga, in fisier, de aceeasi dimensiune', () => {
  for (let i = 0; i < 3; i++) {
    const e = ico.subarray(6 + 16 * i, 22 + 16 * i);
    const size = e.readUInt8(0);
    const length = e.readUInt32LE(8);
    const offset = e.readUInt32LE(12);
    assert.ok(offset >= 6 + 16 * 3 && offset + length <= ico.length, `intrarea ${i}: in limitele fisierului`);
    const png = ico.subarray(offset, offset + length);
    assert.ok(png.subarray(0, 8).equals(PNG_SIGNATURE), `intrarea ${i}: semnatura PNG`);
    assert.equal(png.readUInt32BE(16), size, `intrarea ${i}: latime PNG`);
    assert.equal(png.readUInt32BE(20), size, `intrarea ${i}: inaltime PNG`);
  }
});
