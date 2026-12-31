/** Bütün senaryoların başladığı şema. */
export const SCHEMA = `
create table musteri (id bigint primary key, ad text not null, eposta text);
create table siparis (id bigserial primary key, musteri_id bigint, tutar int, durum varchar(10), adres text, "Not" text);
create index siparis_musteri on siparis (musteri_id);
create table urun (kod text, ad text);
create table olay (id int, gun date) partition by range (gun);
create table olay_2026 (id int, gun date);
create materialized view ozet as select durum, count(*) as adet from siparis group by durum;
create unique index ozet_durum on ozet (durum);
create materialized view ozet_indekssiz as select count(*) as adet from siparis;
create domain pozitif as int check (value > 0);
`;

export const ROWS = `
insert into musteri select i, 'ad ' || i, i || '@ornek.test' from generate_series(1, 50) i;
insert into siparis (musteri_id, tutar, durum, adres) select 1 + i % 50, i, 'yeni', 'adres' from generate_series(1, 400) i;
insert into urun select 'u' || i, 'ürün ' || i from generate_series(1, 30) i;
insert into olay_2026 select i, '2026-01-01'::date + i from generate_series(1, 30) i;
refresh materialized view ozet;
`;

export interface Scenario {
  /** Aynı işlemde önceden çalışanlar. */
  first?: string[];
  sql: string;
  /** Komut sürerken tabloların durumu. Yazılmayan tablo açık kalır. */
  closed: Record<string, 'yazma' | 'okuma-yazma'>;
  /** Büyüklüğe bağlı iş. */
  work?: Record<string, 'tarama' | 'yeniden-yazma' | 'indeks'>;
}

export const SCENARIOS: Scenario[] = [
  { sql: 'alter table siparis add column kargo text', closed: { siparis: 'okuma-yazma' } },
  { sql: `alter table siparis add column kargo text not null default 'yok'`, closed: { siparis: 'okuma-yazma' } },
  { sql: 'alter table siparis add column zaman timestamptz default clock_timestamp()', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'yeniden-yazma' } },
  { sql: 'alter table siparis add column iki_kat int generated always as (tutar * 2) stored', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'yeniden-yazma' } },
  { sql: 'alter table siparis add column sira bigint generated always as identity', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'yeniden-yazma' } },
  { sql: 'alter table siparis alter column tutar type bigint', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'yeniden-yazma' } },
  { sql: 'alter table musteri alter column eposta type varchar(200)', closed: { musteri: 'okuma-yazma' }, work: { musteri: 'yeniden-yazma' } },
  { sql: 'alter table siparis alter column tutar set not null', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'tarama' } },
  { sql: 'alter table siparis alter column "Not" set default 1', closed: { siparis: 'okuma-yazma' } },
  { sql: 'alter table siparis add constraint tutar_arti check (tutar >= 0)', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'tarama' } },
  { sql: 'alter table siparis add constraint tutar_arti check (tutar >= 0) not valid', closed: { siparis: 'okuma-yazma' } },
  { sql: 'alter table siparis add constraint musteri_fk foreign key (musteri_id) references musteri (id) on delete cascade', closed: { siparis: 'yazma', musteri: 'yazma' }, work: { siparis: 'tarama' } },
  { sql: 'alter table siparis add constraint musteri_fk foreign key (musteri_id) references musteri (id) not valid', closed: { siparis: 'yazma', musteri: 'yazma' } },
  { sql: 'alter table musteri add constraint eposta_tek unique (eposta)', closed: { musteri: 'okuma-yazma' }, work: { musteri: 'indeks' } },
  { sql: 'alter table musteri add constraint eposta_tek unique (eposta) deferrable initially deferred', closed: { musteri: 'okuma-yazma' }, work: { musteri: 'indeks' } },
  { sql: 'alter table urun add primary key (kod)', closed: { urun: 'okuma-yazma' }, work: { urun: 'indeks' } },
  { sql: 'alter table siparis add constraint tek_tutar exclude using btree (id with =)', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'indeks' } },
  { sql: 'create index siparis_tutar on siparis (tutar) where durum is not null', closed: { siparis: 'yazma' }, work: { siparis: 'indeks' } },
  { sql: 'create unique index eposta_kucuk on musteri (lower(eposta)) include (ad)', closed: { musteri: 'yazma' }, work: { musteri: 'indeks' } },
  { sql: 'drop index siparis_musteri', closed: { siparis: 'okuma-yazma' } },
  { sql: 'reindex table siparis', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'indeks' } },
  { sql: 'reindex index siparis_musteri', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'indeks' } },
  { sql: 'cluster siparis using siparis_musteri', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'yeniden-yazma' } },
  { sql: 'alter table siparis drop column adres', closed: { siparis: 'okuma-yazma' } },
  { sql: 'alter table siparis rename column adres to teslimat', closed: { siparis: 'okuma-yazma' } },
  { sql: 'alter table urun rename to urunler', closed: { urun: 'okuma-yazma' } },
  { sql: 'drop table urun', closed: { urun: 'okuma-yazma' } },
  { sql: 'truncate urun', closed: { urun: 'okuma-yazma' } },
  { sql: 'alter table siparis set (fillfactor = 80)', closed: {} },
  { sql: 'comment on table siparis is $$tüm siparişler; hepsi$$', closed: {} },
  { sql: 'create trigger dokunma before update on siparis for each row execute function suppress_redundant_updates_trigger()', closed: { siparis: 'yazma' } },
  { sql: 'lock table siparis in exclusive mode', closed: { siparis: 'yazma' } },
  { sql: 'create view acik as select * from siparis', closed: {} },
  { sql: `alter table olay attach partition olay_2026 for values from ('2026-01-01') to ('2027-01-01')`, closed: { olay_2026: 'okuma-yazma' }, work: { olay_2026: 'tarama' } },
  { sql: 'refresh materialized view ozet', closed: { ozet: 'okuma-yazma' }, work: { ozet: 'yeniden-yazma', siparis: 'tarama' } },
  { sql: 'refresh materialized view concurrently ozet', closed: { ozet: 'yazma' }, work: { ozet: 'tarama', siparis: 'tarama' } },
  { sql: `update siparis set durum = 'eski'`, closed: {}, work: { siparis: 'tarama' } },
  { sql: `update siparis set durum = 'eski' where musteri_id = 5`, closed: {} },
  { sql: 'delete from urun where ad is null', closed: {}, work: { urun: 'tarama' } },
  // Aynı işlemde art arda gelenler
  { first: ['create index siparis_tutar on siparis (tutar)'], sql: 'create index urun_ad on urun (ad)', closed: { siparis: 'yazma', urun: 'yazma' }, work: { urun: 'indeks' } },
  { first: ['create index siparis_tutar on siparis (tutar)'], sql: 'drop index siparis_tutar', closed: { siparis: 'okuma-yazma' } },
  { first: ['reindex index siparis_musteri'], sql: 'select 1', closed: { siparis: 'okuma-yazma' } },
  { first: ['alter table siparis add column kargo text'], sql: 'create index siparis_kargo on siparis (kargo)', closed: { siparis: 'okuma-yazma' }, work: { siparis: 'indeks' } },
  { first: ['create index siparis_tutar on siparis (tutar)', 'savepoint a', 'alter table siparis add column kargo text', 'rollback to savepoint a'], sql: 'select 1', closed: { siparis: 'yazma' } },
];
