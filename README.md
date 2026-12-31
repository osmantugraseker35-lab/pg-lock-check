# PG Lock Check

Runs a Postgres migration and shows which table becomes unreadable or unwritable, and for how long. Postgres runs inside, so no server is needed and your SQL stays on your machine.

**[Try it in the browser](https://osmantugraseker35-lab.github.io/pg-lock-check/)** · [Türkçe](#kilit)

Windows: [download pg-lock-check.exe](https://github.com/osmantugraseker35-lab/pg-lock-check/releases/latest/download/pg-lock-check.exe). No installer, works offline, needs WebView2 (included in Windows 11). The file is unsigned, so Windows warns on first run. It checks GitHub for a new version at startup and updates itself.

If you have an older `kilit.exe`, download `pg-lock-check.exe` once by hand: the old file cannot update itself. Your saved work is kept.

The interface opens in English; the button next to the theme button switches to Turkish. Command line: `npx github:osmantugraseker35-lab/pg-lock-check migrations`. Its output is in Turkish.

---

# kilit

Postgres taşıma dosyasının hangi tabloyu, ne zamana kadar kapattığını dosyayı çalıştırarak bulur. Postgres'i kendi içinde taşır ([PGlite](https://pglite.dev)), sunucu ya da Docker istemez.

**[Tarayıcıda dene](https://osmantugraseker35-lab.github.io/pg-lock-check/)**

![Deneme sayfası: siparis tablosu yabancı anahtarda yazmaya, sütun eklenince okumaya da kapanıyor, indeks kurulurken kapalı kalıyor](docs/sayfa.png)

`ALTER TABLE ... ADD COLUMN` anında biter ama aldığı kilit işlemin sonuna kadar durur. Aynı dosyada arkasından gelen `CREATE INDEX` on dakika sürerse tablo on dakika okunamaz. Dosyaya bakınca bu görünmez, test veritabanı boş olduğu için orada da fark edilmez.

## İndir

Windows için [pg-lock-check.exe](https://github.com/osmantugraseker35-lab/pg-lock-check/releases/latest/download/pg-lock-check.exe): indirip çift tıkla, kurulum istemez, internetsiz çalışır. Dosya imzalı olmadığı için Windows ilk açılışta uyarır; "Ek bilgi", sonra "Yine de çalıştır" de. Microsoft Edge WebView2 gerekir, Windows 11'de hazır gelir. Program her açılışta yeni sürüm var mı diye GitHub'a bakar ve kendini günceller.

Eski `kilit.exe` sende duruyorsa `pg-lock-check.exe` dosyasını bir kez elle indir; eskisi kendini güncelleyemez. Kayıtların durur.

## VS Code ve Visual Studio

Taşımayı içeren .sql dosyasını aç. Komut boş bir PostgreSQL üzerinde çalışır. Gereken tablo tanımlarını dosyaya ekle. Node.js 24+ gerekir.

- **VS Code** için [VSIX paketini indir](https://github.com/osmantugraseker35-lab/editor-araclari/releases/latest/download/Editor-Araclari.vsix). Eklentiler menüsünde **Install from VSIX** ile kur. Dosyada sağ tıkla ve **Kilit: PostgreSQL kilitlerini denetle** komutunu seç.
- **Visual Studio 2022 veya 2026** için [ZIP paketini indir](https://github.com/osmantugraseker35-lab/editor-araclari/releases/latest/download/VisualStudio.zip) ve sabit bir klasöre çıkar. **Araçlar → Harici Araçlar** altında Kilit komutunu [kurulum kılavuzundaki](https://github.com/osmantugraseker35-lab/editor-araclari#readme) ayarlarla ekle. Dosyayı kaydedip **Araçlar → Kilit** ile çalıştır.

## Kullanım

```sh
npx github:osmantugraseker35-lab/kilit migrations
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

`DUR` bulgusu varsa çıkış kodu 1 olur. Küçük olduğunu bildiğin bir tabloda komutun üstüne `-- kilit: tamam` yazarsan o komut geçilir.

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
      - run: npx --yes github:osmantugraseker35-lab/kilit migrations --yeni origin/${{ github.base_ref }}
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

**In English:** kilit runs your Postgres migrations inside an embedded Postgres (PGlite) and reports which tables each statement really locks, rewrites or scans, and until when. It reads `pg_locks` and the statistics counters instead of matching SQL patterns, then suggests an online equivalent built from the catalog. The predictions are checked in CI against real Postgres 14 to 19 with a second connection. Messages are in Turkish.

MIT. PGlite Apache 2.0, Overpass yazı tipi OFL 1.1 lisanslıdır.

## CI eşiği

`kilit migrations --siki` hem DUR hem UYAR bulgularında 1 döndürür. BİLGİ tek başına işi durdurmaz. Varsayılan eşik DUR olarak kalır. Rapor içeriği değişmez.

## Sorumluluk reddi

Yazılım ve belgeler hata içerebilir. Önemli işlemlerden önce sonuçları doğrulayın ve verilerinizi yedekleyin. Hatalı hesaplama, eksik veya yanlış sonuç, veri kaybı, kullanım hatası ya da bu içeriklerin kullanımından doğabilecek diğer zararlar için yürürlükteki hukukun izin verdiği ölçüde hiçbir sorumluluk kabul etmiyorum.
