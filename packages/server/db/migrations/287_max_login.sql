alter table auth_providers drop constraint auth_providers_provider_check;
alter table auth_providers add constraint auth_providers_provider_check
  check (provider in ('telegram', 'vk', 'max'));
create unique index auth_max_one_per_player on auth_providers(user_id) where provider = 'max';

create table max_login_attempt (
  id text primary key,
  proof_hash text not null,
  link_user uuid references users(id) on delete cascade,
  max_uid text,
  first_name text,
  confirmed boolean not null default false,
  failures int not null default 0,
  expires_at timestamptz not null default now() + interval '5 minutes'
);
create index max_login_expiry on max_login_attempt(expires_at);
