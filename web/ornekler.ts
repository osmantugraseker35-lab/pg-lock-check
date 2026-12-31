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

export const SCHEMA_EN = `create table customers (
  id bigint primary key,
  email text
);

create table orders (
  id bigserial primary key,
  customer_id bigint,
  total int,
  status text
);

create index orders_customer on orders (customer_id);`;

export const SAMPLES_EN: typeof SAMPLES = [
  ['A file that looks small', `alter table orders add column carrier text;

update orders set carrier = 'unknown';

create index orders_carrier on orders (carrier);`],
  ['Making a column required', `alter table orders
  alter column total set not null;`],
  ['Foreign key', `alter table orders
  add constraint orders_customer_fk
  foreign key (customer_id) references customers (id);`],
  ['Unique constraint', `alter table customers
  add constraint customers_email_key unique (email);`],
  ['Changing a column type', `alter table orders
  alter column total type bigint;`],
  ['Your own file', ''],
];
