import type { Pool } from 'pg';

// Idempotent: existing dev catalogs and admin-adjusted cue prices stay intact.
// Run only from the HTTP entrypoint, never from the migration CLI.
export async function seedPoolCue(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`update bar_visitor_settings
set settings=jsonb_set(settings,'{products}',(settings->'products') ||
  '[{"id":"pool-cue-carbon","title":"Карбоновый кий","kind":"cue","amount":500,"coins":6450,"stars":129}]'::jsonb),
  revision=revision+1,updated_at=now()
where id=1 and not exists(select 1 from jsonb_array_elements(settings->'products') p where p->>'id'='pool-cue-carbon');`);
}
