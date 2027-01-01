# PG Lock Check

Shows which tables a Postgres migration locks, and for how long, by running it.

**[Open in the browser](https://osmantugraseker35-lab.github.io/pg-lock-check/?lang=en)** · **[Download for Windows](https://github.com/osmantugraseker35-lab/pg-lock-check/releases/latest/download/pg-lock-check.exe)**

English · [Türkçe](#kilit)

![PG Lock Check](docs/screenshot-en.webp)

It finds which tables a Postgres migration file locks, and until when, by running the file. It carries Postgres inside ([PGlite](https://pglite.dev)), so no server or Docker is needed and your SQL stays on your machine. In Turkish the app is called kilit.

`ALTER TABLE ... ADD COLUMN` finishes instantly, but the lock it takes stays until the end of the transaction. If a `CREATE INDEX` further down the same file takes ten minutes, the table cannot be read for ten minutes. You cannot see this by looking at the file, and the test database is empty, so it goes unnoticed there too.

The interface opens in English; the button next to the theme button switches to Turkish. The command line writes in English; add `--lang tr` for Turkish.

## Download

For Windows: [pg-lock-check.exe](https://github.com/osmantugraseker35-lab/pg-lock-check/releases/latest/download/pg-lock-check.exe). Download and double-click; no installation, works offline. The file is unsigned, so Windows warns on first run: choose "More info", then "Run anyway". It needs Microsoft Edge WebView2, which Windows 11 includes. It checks GitHub for a new version at startup and updates itself.

If you still have `kilit.exe`, download `pg-lock-check.exe` once by hand; the old file cannot update itself. Your saved work stays.

## VS Code and Visual Studio

Open the .sql file that holds the migration. The command runs against an empty PostgreSQL, so add the table definitions it needs to the file. Needs Node.js 24+.

- **VS Code**: [download the VSIX package](https://github.com/osmantugraseker35-lab/editor-tools/releases/latest/download/Editor-Araclari.vsix). Install it with **Install from VSIX** in the Extensions menu. Right-click in the file and choose **Kilit: PostgreSQL kilitlerini denetle** (check PostgreSQL locks).
- **Visual Studio 2022 or 2026**: [download the ZIP package](https://github.com/osmantugraseker35-lab/editor-tools/releases/latest/download/VisualStudio.zip) and unpack it into a permanent folder. Add the Kilit command under **Tools → External Tools** with the settings in the [setup guide](https://github.com/osmantugraseker35-lab/editor-tools#readme) (in Turkish). Save the file and run it with **Tools → Kilit**.

## Usage

```sh
npx github:osmantugraseker35-lab/pg-lock-check migrations
```

```
migrations/002_kargo.sql

   3  alter table siparis alter column tutar set not null
      STOP  siparis: reads and writes blocked
            The ACCESS EXCLUSIVE lock is not released until siparis has been scanned. The time grows
            with the table size.
            Instead, each in its own transaction:
              ALTER TABLE siparis ADD CONSTRAINT siparis_tutar_dolu CHECK (tutar IS NOT NULL) NOT VALID;
              ALTER TABLE siparis VALIDATE CONSTRAINT siparis_tutar_dolu;
              ALTER TABLE siparis ALTER COLUMN tutar SET NOT NULL;
              ALTER TABLE siparis DROP CONSTRAINT siparis_tutar_dolu;

2 files: 1 blocker, 0 warnings, 0 notes
```

This says: `STOP`, the table `siparis` cannot be read or written, the ACCESS EXCLUSIVE lock is held until the table has been read from start to end, and the four statements shown, each in its own transaction, do the same without that. The summary line counts the files, blockers, warnings and notes.

The `.sql` files in the folder are ordered by the number in their names and run from the start. Prisma, Flyway, golang-migrate, dbmate and goose layouts are recognised; rollback files are skipped.

| Option | |
| --- | --- |
| `--schema schema.sql` | Load this schema first; may be the output of `pg_dump --schema-only` |
| `--since origin/main` | Check only the files added after this branch |
| `--last 1` | Check only the last file |
| `--no-transaction` | If your migration tool does not run the file in one transaction |
| `--format json` | All locks taken and work done |
| `--lang tr` | Write in Turkish; the default is English |

The Turkish option names (`--sema`, `--yeni`, `--son`, `--siki`, `--islemsiz`, `--bicim`) still work.

The exit code is 1 on a `STOP` finding. If you know a table is small, write `-- kilit: tamam` above the statement and it is skipped.

In GitHub Actions the findings appear next to the changed lines:

```yaml
on: pull_request
jobs:
  kilit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx --yes github:osmantugraseker35-lab/pg-lock-check migrations --since origin/${{ github.base_ref }}
```

## How it works

It does not interpret the SQL. After each statement it asks Postgres three things:

- `pg_locks`: which lock the transaction holds on which table at that moment
- `pg_class.relfilenode`: whether the table was rewritten into a new file
- `pg_stat_get_xact_numscans`: whether the table was read from start to end

An empty table gives the same answers, so the schema is enough. Statements running inside a `DO` block or a function show up this way too.

Suggestions are written from the difference between the system catalogs before and after the statement. The tests run every suggestion and look at two things: whether the same schema comes out at the end, and whether any step on the way still locks the table for long.

PGlite has a single connection, so it cannot show that a lock really makes another connection wait. CI therefore also runs the same scenarios on real Postgres servers from 14 to 19: one connection runs the statement and leaves the transaction open, a second tries to read and write the table ([test/gercek.test.ts](test/gercek.test.ts)).

## What it cannot know

- How many rows the table has. It may say `STOP` on a table of a hundred rows.
- Errors that depend on data: a duplicate value in a column to be made unique, text that cannot be converted.
- Extensions PGlite does not have (such as PostGIS, pgvector). `CREATE EXTENSION` fails.
- The queries running in production at that moment. How long waiting for the lock takes depends on them, which is what the `lock_timeout` warning is for.

## Development

```sh
npm ci
npm test
npm run sayfa    # dist/sayfa
PG_URL=postgres://... node --test test/gercek.test.ts    # drops the public schema
```

MIT. PGlite is licensed Apache 2.0, the Overpass font OFL 1.1.

## CI threshold

`--strict` returns 1 on warnings (`WARN`) as well as `STOP`. Notes (`INFO`) alone never fail the run. The default threshold stays `STOP`. The report is the same.

## Disclaimer

Software and documents may contain errors. Verify results and back up your data before important operations. To the extent permitted by applicable law, I accept no liability for wrong calculations, incomplete or incorrect results, data loss, user mistakes or other damage that may arise from using this material.

---

# kilit

Postgres taşıma dosyasını çalıştırıp hangi tabloyu ne kadar kapattığını gösterir.

**[Tarayıcıda aç](https://osmantugraseker35-lab.github.io/pg-lock-check/?lang=tr)** · **[Windows için indir](https://github.com/osmantugraseker35-lab/pg-lock-check/releases/latest/download/pg-lock-check.exe)**

[English](#pg-lock-check) · Türkçe

![PG Lock Check, Türkçe arayüz](docs/screenshot-tr.webp)

Postgres taşıma dosyasının hangi tabloyu, ne zamana kadar kapattığını dosyayı çalıştırarak bulur. Postgres'i kendi içinde taşır ([PGlite](https://pglite.dev)), sunucu ya da Docker istemez.

`ALTER TABLE ... ADD COLUMN` anında biter ama aldığı kilit işlemin sonuna kadar durur. Aynı dosyada arkasından gelen `CREATE INDEX` on dakika sürerse tablo on dakika okunamaz. Dosyaya bakınca bu görünmez, test veritabanı boş olduğu için orada da fark edilmez.

## İndir

Windows için [pg-lock-check.exe](https://github.com/osmantugraseker35-lab/pg-lock-check/releases/latest/download/pg-lock-check.exe): indirip çift tıkla, kurulum istemez, internetsiz çalışır. Dosya imzalı olmadığı için Windows ilk açılışta uyarır; "Ek bilgi", sonra "Yine de çalıştır" de. Microsoft Edge WebView2 gerekir, Windows 11'de hazır gelir. Program her açılışta yeni sürüm var mı diye GitHub'a bakar ve kendini günceller.

Eski `kilit.exe` sende duruyorsa `pg-lock-check.exe` dosyasını bir kez elle indir; eskisi kendini güncelleyemez. Kayıtların durur.

## VS Code ve Visual Studio

Taşımayı içeren .sql dosyasını aç. Komut boş bir PostgreSQL üzerinde çalışır. Gereken tablo tanımlarını dosyaya ekle. Node.js 24+ gerekir.

- **VS Code** için [VSIX paketini indir](https://github.com/osmantugraseker35-lab/editor-tools/releases/latest/download/Editor-Araclari.vsix). Eklentiler menüsünde **Install from VSIX** ile kur. Dosyada sağ tıkla ve **Kilit: PostgreSQL kilitlerini denetle** komutunu seç.
- **Visual Studio 2022 veya 2026** için [ZIP paketini indir](https://github.com/osmantugraseker35-lab/editor-tools/releases/latest/download/VisualStudio.zip) ve sabit bir klasöre çıkar. **Araçlar → Harici Araçlar** altında Kilit komutunu [kurulum kılavuzundaki](https://github.com/osmantugraseker35-lab/editor-tools#readme) ayarlarla ekle. Dosyayı kaydedip **Araçlar → Kilit** ile çalıştır.

## Kullanım

```sh
npx github:osmantugraseker35-lab/pg-lock-check migrations
```

```
migrations/002_kargo.sql

   3  alter table siparis alter column tutar set not null
      DUR   siparis okunamaz ve yazılamaz
            ACCESS EXCLUSIVE kilidi, siparis baştan sona okunana kadar bırakılmaz. Süre tablonun
            büyüklüğüyle uzar.
            Yerine, her biri ayrı işlemde:
              ALTER TABLE siparis ADD CONSTRAINT siparis_tutar_dolu CHECK (tutar IS NOT NULL) NOT VALID;
              ALTER TABLE siparis VALIDATE CONSTRAINT siparis_tutar_dolu;
              ALTER TABLE siparis ALTER COLUMN tutar SET NOT NULL;
              ALTER TABLE siparis DROP CONSTRAINT siparis_tutar_dolu;

2 dosya: 1 engel, 0 uyarı, 0 bilgi
```

Klasördeki `.sql` dosyaları adlarındaki sayıya göre sıralanıp baştan çalıştırılır. Prisma, Flyway, golang-migrate, dbmate ve goose düzenleri tanınır, geri alma dosyaları atlanır.

| Seçenek | |
| --- | --- |
| `--sema sema.sql` | Önce bu şemayı kurar, `pg_dump --schema-only` çıktısı olabilir |
| `--yeni origin/main` | Yalnızca bu daldan sonra eklenen dosyaları denetler |
| `--son 1` | Yalnızca son dosyayı denetler |
| `--islemsiz` | Taşıma aracın dosyayı tek işlemde çalıştırmıyorsa |
| `--bicim json` | Alınan bütün kilitler ve yapılan işler |

Komut satırı İngilizce yazar, `--lang tr` eklersen Türkçe. Seçeneklerin İngilizce adları da çalışır: `--schema`, `--since`, `--last`, `--strict`, `--no-transaction`, `--format`. `DUR` bulgusu varsa çıkış kodu 1 olur. Küçük olduğunu bildiğin bir tabloda komutun üstüne `-- kilit: tamam` yazarsan o komut geçilir.

GitHub Actions içinde bulgular değişen satırların yanında çıkar:

```yaml
on: pull_request
jobs:
  kilit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx --yes github:osmantugraseker35-lab/pg-lock-check migrations --yeni origin/${{ github.base_ref }}
```

## Nasıl çalışır

SQL'i yorumlamaz. Her komuttan sonra Postgres'e üç şey sorar:

- `pg_locks`: işlem o anda hangi tabloda hangi kilidi tutuyor
- `pg_class.relfilenode`: tablo yeni bir dosyaya baştan yazıldı mı
- `pg_stat_get_xact_numscans`: tablo baştan sona okundu mu

Boş tabloda da aynı yanıtlar gelir, bu yüzden şema yeter. `DO` bloğunun ya da fonksiyonun içinde çalışan komutlar da böylece görünür.

Öneriler, komutun öncesindeki ve sonrasındaki sistem kataloglarının farkından yazılır. Testler her öneriyi çalıştırıp iki şeye bakar: sonunda aynı şema çıkıyor mu, yolda tabloyu uzun süre kapatan bir adım kalıyor mu.

PGlite tek bağlantılıdır, kilidin başka bir bağlantıyı gerçekten beklettiği onunla görülemez. CI bu yüzden aynı senaryoları Postgres 14'ten 19'a kadar gerçek sunucularda da çalıştırır: bir bağlantı komutu çalıştırıp işlemi açık bırakır, ikincisi tabloyu okumaya ve yazmaya çalışır ([test/gercek.test.ts](test/gercek.test.ts)).

## Neyi bilemez

- Tablonun kaç satır olduğunu. Yüz satırlık tabloda `DUR` diyebilir.
- Veriye bağlı hataları: tekil olması istenen sütunda yinelenen değer, dönüştürülemeyen metin.
- PGlite'ta bulunmayan eklentileri (PostGIS, pgvector gibi). `CREATE EXTENSION` hata verir.
- Canlıda o sırada çalışan sorguları. Kilidi beklemenin ne kadar süreceği onlara bağlıdır, `lock_timeout` uyarısı bunun için var.

## Geliştirme

```sh
npm ci
npm test
npm run sayfa    # dist/sayfa
PG_URL=postgres://... node --test test/gercek.test.ts    # public şemasını siler
```

---

MIT. PGlite Apache 2.0, Overpass yazı tipi OFL 1.1 lisanslıdır.

## CI eşiği

`kilit migrations --siki` hem DUR hem UYAR bulgularında 1 döndürür. BİLGİ tek başına işi durdurmaz. Varsayılan eşik DUR olarak kalır. Rapor içeriği değişmez.

## Sorumluluk reddi

Yazılım ve belgeler hata içerebilir. Önemli işlemlerden önce sonuçları doğrulayın ve verilerinizi yedekleyin. Hatalı hesaplama, eksik veya yanlış sonuç, veri kaybı, kullanım hatası ya da bu içeriklerin kullanımından doğabilecek diğer zararlar için yürürlükteki hukukun izin verdiği ölçüde hiçbir sorumluluk kabul etmiyorum.
