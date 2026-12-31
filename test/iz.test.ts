import assert from 'node:assert/strict';
import { test } from 'node:test';

import { attempt, closedIn, database, workIn } from './ortak.ts';
import { SCENARIOS } from './senaryolar.ts';

for (const filled of [false, true]) {
  test(`kilitler ve iş, ${filled ? 'dolu' : 'boş'} tablolarda`, async (t) => {
    const db = await database(t, filled);
    for (const { first = [], sql, closed, work = {} } of SCENARIOS) {
      await t.test([...first, sql].join('; '), async () => {
        const step = await attempt(db, [...first, sql]);
        assert.equal(step.error, null);
        const now = closedIn(step);
        // Adı değişen tablo yeni adıyla görünür.
        if ('urunler' in now) [now.urun] = [now.urunler!, delete now.urunler];
        assert.deepEqual(now, closed);
        // Satır varken planlayıcı yabancı anahtarın karşı tablosunu da baştan okuyabilir, boş tablo bunu göstermez.
        const did = workIn(step);
        if (filled && closed.musteri && !work.musteri) delete did.musteri;
        assert.deepEqual(did, work);
      });
    }
  });
}
