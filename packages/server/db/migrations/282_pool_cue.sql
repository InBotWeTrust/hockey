create table bar_pool_cue_accounts (
  user_id uuid primary key references users(id) on delete cascade,
  selected text not null default 'standard' check (selected in ('standard','carbon')),
  remaining_shots integer not null default 0 check (remaining_shots >= 0),
  check (selected = 'standard' or remaining_shots > 0)
);

update bar_visitor_settings
set settings=jsonb_set(settings,'{products}',(settings->'products') ||
  '[{"id":"pool-cue-carbon","title":"Карбоновый кий","kind":"cue","amount":500,"coins":6450,"stars":129}]'::jsonb),
  revision=revision+1,updated_at=now()
where id=1 and not exists(select 1 from jsonb_array_elements(settings->'products') p where p->>'id'='pool-cue-carbon');
