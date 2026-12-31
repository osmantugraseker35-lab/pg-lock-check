export const SCHEMA = `create table musteri (
  id bigint primary key,
  eposta text
);

create table siparis (
  id bigserial primary key,
  musteri_id bigint,
  tutar int,
  durum text
);

create index siparis_musteri on siparis (musteri_id);`;

export const SAMPLES: [name: string, sql: string][] = [
  ['Küçük görünen dosya', `alter table siparis add column kargo text;

update siparis set kargo = 'bilinmiyor';

create index siparis_kargo on siparis (kargo);`],
  ['Sütunu zorunlu yapmak', `alter table siparis
  alter column tutar set not null;`],
  ['Yabancı anahtar', `alter table siparis
  add constraint siparis_musteri_fk
  foreign key (musteri_id) references musteri (id);`],
  ['Tekil kısıt', `alter table musteri
  add constraint musteri_eposta_tek unique (eposta);`],
  ['Sütunun türünü değiştirmek', `alter table siparis
  alter column tutar type bigint;`],
  ['Kendi dosyan', ''],
];
