// Sayfanın İngilizce yazıları. Anahtar, yazının Türkçesidir; yeni yazı eklenince buraya da eklenir.
(() => {
  const KEY = 'pg-lock-check:language';
  const EN = {
    "Postgres açılıyor": "Starting PostgreSQL",
    "Taşıma dosyası boş.": "The migration file is empty.",
    "Uzun süren kapanma yok.": "No long blocking.",
    "Bununla değiştir": "Replace with this",
    "Kopyalandı": "Copied",
    "Adres çubuğundan kopyala": "Copy from the address bar",
    "kilit: Postgres taşıması hangi tabloyu kapatır": "PG Lock Check",
    "kilit": "PG Lock Check",
    "Postgres taşıması çalışırken hangi tablo kapanır, ne zaman açılır? SQL, bu sekmenin içindeki gerçek bir Postgres'te çalışır. Hiçbir yere gönderilmez.": "See which tables a migration locks and when it releases them. SQL runs locally in a real PostgreSQL instance in this tab.",
    "Kaynak kodu ve komut satırı": "Source and CLI",
    "VS Code ve Visual Studio’da kullan": "Use with VS Code and Visual Studio",
    "Taşımayı içeren .sql dosyasını aç. Komut boş bir PostgreSQL üzerinde çalışır. Gereken tablo tanımlarını dosyaya ekle. Node.js 24+ gerekir.": "Open your migration .sql file. Include table definitions because the database starts empty. Requires Node.js 24+.",
    "VS Code’da sağ tıkla ve “Kilit: PostgreSQL kilitlerini denetle” komutunu seç. Visual Studio’da Araçlar → Harici Araçlar menüsüne Kilit komutunu ekle.": "Right-click in VS Code and choose “Kilit: PostgreSQL kilitlerini denetle”. In Visual Studio, add Kilit under Tools → External Tools.",
    "Kurulum": "Installation",
    "Örnek": "Example",
    "Bağlantısını kopyala": "Copy link",
    "Taşıma dosyası": "Migration file",
    "Dosya tek işlemde çalışsın": "Use a single transaction",
    "Var olan şema": "Existing schema",
    "Şemayı dosyadan aç": "Open schema file",
    "Yol durumu": "Lock status",
    "Postgres iniyor": "Downloading PostgreSQL",
    "Açık": "Unlocked",
    "Okunur, yazılamaz": "Read only",
    "Okunamaz, yazılamaz": "Reads and writes blocked",
    "Postgres tarayıcıda çalıştığı için JavaScript gerekiyor.": "Enable JavaScript to run PostgreSQL locally.",
    "İndirilen": "Downloaded",
    "Koyu tema": "Dark theme",
    "Açık tema": "Light theme",
    "Tarayıcı kaydedemedi. Dosya olarak indirebilirsin.": "Your browser could not save this item. You can download it as a file.",
    "Kaydedildi": "Saved",
    "Kaydet": "Save",
    "Bu adda bir kayıt var, onun yerine geçer.": "Saving will overwrite the existing item with this name.",
    "Adı ": "Name ",
    "Vazgeç": "Cancel",
    "Dosya olarak indir": "Download as a file",
    "Bu tarayıcıda saklanır, hiçbir yere gönderilmez.": "Saved in this browser only. Nothing is uploaded.",
    "Yazdığını kaydedelim mi?": "Save changes?",
    "Kaydetmezsen geri gelmez.": "Unsaved changes will be lost.",
    "Kaydetme": "Discard changes",
    "Sil": "Delete",
    "Silinsin mi?": "Confirm deletion",
    "Aç": "Open",
    "Daha kaydettiğin bir şey yok. “Kaydet” ile sakladıkların burada durur.": "No saved items yet. Select Save to keep your work here.",
    "Bilgisayardan dosya aç": "Open a local file",
    "Kapat": "Close",
    "Taşıma SQL'ini tarayıcıdaki gerçek bir Postgres'te çalıştırır, hangi tablonun ne zaman okunamaz ya da yazılamaz olduğunu gösterir.": "Runs your migration SQL in a real Postgres in the browser and shows which table becomes unreadable or unwritable, and when.",
    "pg_dump --schema-only çıktısı olabilir": "Can be the output of pg_dump --schema-only",
    "tr": "en",
    "taşıma": "migration",
    "işçi yüklenemedi": "the worker could not be loaded",
    "SQL {0} saniyede bitmedi, durduruldu.": "The SQL did not finish within {0} seconds and was stopped.",
    "Postgres iniyor: {0} / {1} MB": "Downloading PostgreSQL: {0} / {1} MB",
    "Postgres açılamadı: {0}. Sayfayı yenileyip yeniden dene.": "PostgreSQL could not start: {0}. Reload the page and try again.",
    "Var olan şema kurulamadı. {0}": "The existing schema could not be created. {0}",
    "Bu sayfada bulunmayan eklenti atlandı: {0}.": "Skipped extensions that this page does not include: {0}.",
    "Dosya hata verdi, bu yüzden hiçbir değişikliği kalıcı olmaz.": "The file failed, so none of its changes will persist.",
    "{0} komut tabloyu büyüklüğüyle uzayan bir süre kapatıyor ya da dolu tabloda hata veriyor.": (n) => (n === 1 ? '1 statement blocks a table for a time that grows with its size, or fails on a table with rows.' : `${n} statements block a table for a time that grows with its size, or fail on a table with rows.`),
    "Uzun süren kapanma yok. Yine de bakılacak yerler var.": "No long blocking. There are still things to look at.",
    "Komut": "Statement",
    "okuma": "read",
    "yazma": "write",
    "okunamaz, yazılamaz": "no reads, no writes",
    "okunur, yazılamaz": "reads only",
    "açık": "open",
    "Komut hata verdi": "Statement failed",
    "{0} işlem içinde çalışamaz": "{0} cannot run inside a transaction",
    "{0} baştan sona okunuyor": "{0} is scanned from start to end",
    "Değişen satırlar işlem bitene kadar kilitli kalır, o satırlara yazmak isteyen herkes bekler. Koşula uyan indeks yok ya da koşul yok.": "Changed rows stay locked until the transaction ends, and anyone writing to them waits. There is no index matching the condition, or no condition.",
    "Birincil anahtar aralıklarıyla, her seferinde birkaç bin satır değiştirip arada işlemi bitir.": "Update a few thousand rows at a time by primary key range and commit in between.",
    "{0} doldurulamaz": "{0} cannot be filled",
    "Sütun boş olamaz ama varsayılan değeri de yok. Tabloda tek satır bile varsa komut hata verir.": "The column is NOT NULL but has no default. The statement fails if the table has even one row.",
    "Satırları doldurduktan sonra: {0}": "After filling the rows: {0}",
    "Taşıma çalışırken uygulamanın eski sürümü hâlâ ayakta. Bu adı kullanan sorguları o andan sonra hata verir.": "The old version of the application is still running during the migration. Its queries that use this name fail from then on.",
    "{0} için indeks yok": "No index for {0}",
    "Karşı tablodan her satır silindiğinde {0} baştan sona okunur.": "Every row deleted from the referenced table scans all of {0}.",
    "{0} kilidi süresiz bekleniyor": "The lock on {0} is awaited without a timeout",
    "{0} kilidi, tabloya yazan en uzun işlemin bitmesini bekler. O beklerken sonradan gelen yazmalar da onun arkasına dizilir.": "The {0} lock waits for the longest transaction writing to the table. While it waits, later writes queue behind it.",
    "{0} kilidi, tabloda süren en uzun sorgunun bitmesini bekler. O beklerken sonradan gelen bütün sorgular onun arkasına dizilir.": "The {0} lock waits for the longest running query on the table. While it waits, all later queries queue behind it.",
    "Dosyanın başına koy. Kilit iki saniyede alınamazsa taşıma hata verir, sonra yeniden denersin.": "Put this at the top of the file. If the lock is not acquired within two seconds the migration fails and you retry later.",
    "Bu dosya tek işlemde çalışmaz": "This file cannot run in one transaction",
    "İçinde kendi işlemini açan bir komut var. Her komut ayrı işlemde denendi. Taşıma aracında bu dosya için işlemi kapatman gerekir.": "It has a statement that opens its own transaction. Each statement was tried in its own transaction. Turn off transactions for this file in your migration tool.",
    "{0} baştan sona okunana kadar": "until {0} has been scanned",
    "{0} baştan yazılana kadar": "until {0} has been rewritten",
    "{0} üzerindeki indeks kurulana kadar": "until the index on {0} is built",
    "{0} yazılamaz": "{0}: writes blocked",
    "{0} okunamaz ve yazılamaz": "{0}: reads and writes blocked",
    "{0} kilidi, {1} bırakılmaz. Süre tablonun büyüklüğüyle uzar.": "The {0} lock is not released {1}. The time grows with the table size.",
    "Kilidi {0}. satırdaki komut aldı, işlem bitene kadar bırakmaz. Bu komut da {1} sürer.": "The statement on line {0} took the lock and keeps it until the transaction ends. This statement runs {1}.",
    "{0} tablo daha": "{0} more tables",
    "Bu komutu ayrı bir işleme, yani ayrı bir dosyaya al.": "Move this statement to its own transaction, that is, its own file.",
    "Bu komutu ayrı bir işleme al, yükün az olduğu zamanda çalıştır.": "Move this statement to its own transaction and run it when load is low.",
    "REFRESH MATERIALIZED VIEW CONCURRENTLY okumayı durdurmaz ama tekil (UNIQUE) bir indeks ister. Önce onu kur.": "REFRESH MATERIALIZED VIEW CONCURRENTLY does not block reads but needs a UNIQUE index. Create that first.",
    "Yer açmak için çoğu zaman sıradan VACUUM yeter. Dosyanın gerçekten küçülmesi ya da sıralanması gerekiyorsa Postgres 19'da REPACK (CONCURRENTLY), öncekilerde pg_repack eklentisi tabloyu yalnızca sonda kısa süre kapatır. Tabloda birincil anahtar olmalı.": "Plain VACUUM is usually enough to free space. If the file really has to shrink or be reordered, REPACK (CONCURRENTLY) on Postgres 19, or the pg_repack extension on earlier versions, blocks the table only briefly at the end. The table needs a primary key.",
    "Önce bağlanacak tabloya sınırını anlatan bir CHECK ekle (NOT VALID, sonra VALIDATE CONSTRAINT). Postgres kısıtı görünce tabloyu yeniden okumaz.": "First add a CHECK describing the bounds to the table being attached (NOT VALID, then VALIDATE CONSTRAINT). Postgres sees the constraint and does not scan the table again.",
    "{0} bölünmüş tablo: indeksi her parçada CONCURRENTLY ile kur, ana tabloda ON ONLY ile oluşturup parçaları ATTACH PARTITION ile bağla.": "{0} is partitioned: build the index CONCURRENTLY on each partition, create it ON ONLY the parent and attach the partitions with ATTACH PARTITION.",
    "EXCLUDE kısıtı tabloyu kapatmadan eklenemez. Yükün en az olduğu zamana bırak.": "An EXCLUDE constraint cannot be added without blocking the table. Do it when load is lowest.",
    "Yeni türde ikinci bir sütun ekle, tetikleyiciyle ikisini eşit tut, eski satırları parça parça kopyala, sonra adlarını değiştir.": "Add a second column with the new type, keep both in sync with a trigger, copy old rows in batches, then swap the names.",
    "Varsayılan değer her satır için ayrı hesaplandığından tablo baştan yazılıyor. Eski satırları sonra parça parça doldur, en son sütunu zorunlu yap.": "The default is computed separately for each row, so the table is rewritten. Fill old rows in batches afterwards and make the column NOT NULL last.",
    "Varsayılan değer her satır için ayrı hesaplandığından tablo baştan yazılıyor. Eski satırları sonra parça parça doldur.": "The default is computed separately for each row, so the table is rewritten. Fill old rows in batches afterwards.",
    "Sütunu önce boş ekle, eski satırları parça parça doldur, üretimi ve kısıtları sonra ekle.": "Add the column empty first, fill old rows in batches, then add generation and constraints.",
    "Komuttaki öbür değişiklikler ayrı bir komut olarak kalabilir.": "The other changes in the statement can stay as a separate statement.",
    "{0} siliniyor": "{0} is being dropped",
    "{0} tablosunun adı {1} oluyor": "Table {0} is renamed to {1}",
    "{0} sütununun adı {1} oluyor": "Column {0} is renamed to {1}",
    "Önce kullanmayan sürümü yayınla, silmeyi bir sonraki yayına bırak.": "First release the version that no longer uses it, and drop it in the next release.",
    "Eski adla bir view bırak, uygulama yeni ada geçince view'ı sil.": "Leave a view under the old name and drop it once the application uses the new one.",
    "Yeni adla ikinci bir sütun ekle, ikisine birden yaz, eski sütunu sonraki yayında sil.": "Add a second column under the new name, write to both, and drop the old one in a later release.",
  };
  // Bağlantıdaki ?lang, sonra kullanıcının seçimi, o da yoksa İngilizce. Sayfa çizilmeden uygulanır.
  let lang = new URL(location.href).searchParams.get('lang');
  try {
    if (lang === 'tr' || lang === 'en') localStorage.setItem(KEY, lang);
    else lang = localStorage.getItem(KEY);
  } catch {}
  lang = lang === 'tr' ? 'tr' : 'en';
  document.documentElement.lang = lang;

  const t = (tr, ...args) => {
    const found = lang === 'en' && Object.hasOwn(EN, tr) ? EN[tr] : tr;
    return typeof found === 'function' ? found(...args) : found.replace(/\{(\d)\}/g, (_, at) => args[at]);
  };
  globalThis.t = t;
  globalThis.metin = { lang, EN };

  if (lang === 'en') {
    const translate = (value) => {
      const text = value.trim();
      return Object.hasOwn(EN, text) ? value.replace(text, () => EN[text]) : value;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement.closest('script,style,pre,code,textarea,[contenteditable]')) node.data = translate(node.data);
    }
    for (const name of ['aria-label', 'title', 'placeholder']) {
      for (const element of document.querySelectorAll(`[${name}]`)) element.setAttribute(name, translate(element.getAttribute(name)));
    }
    document.title = translate(document.title);
    const description = document.querySelector('meta[name=description]');
    if (description) description.content = translate(description.content);
  }

  const theme = document.querySelector('#tema');
  if (!theme) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = theme.classList.contains('plain') ? 'plain' : 'language-switch';
  button.textContent = lang === 'en' ? 'Türkçe' : 'English';
  button.lang = lang === 'en' ? 'tr' : 'en';
  button.onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('lang', button.lang);
    // Sayfa, kaybolmaması gereken işi bu olayda saklar.
    dispatchEvent(new Event('dil'));
    location.assign(url.href);
  };
  theme.before(button);
})();
