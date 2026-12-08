-- Align Classic intermissions with the one-minute rule.
-- Absolute match/fixture deadlines and breaks BETWEEN games are not changed.
update amateur_duel_template
   set break_duration_ms = 60000,
       description = case
         when description = 'Три периода как ежедневная игра, перерыв 2 минуты.'
           then 'Три периода как ежедневная игра, перерыв 1 минута.'
         else description
       end,
       updated_at = now()
 where duel_kind = 'classic' and deleted_at is null;

update amateur_duel_match
   set rules_snapshot = jsonb_set(rules_snapshot, '{breakDurationMs}', '60000'::jsonb),
       updated_at = now()
 where duel_kind = 'classic' and status in ('invited', 'ready_check', 'active');

-- Both the published rules and the latest draft must use the new duration.
update tournament_revision revision
   set rules_snapshot = jsonb_set(revision.rules_snapshot, '{config,classicRules,breakDurationMs}', '60000'::jsonb)
  from tournament t
 where revision.tournament_id = t.id
   and t.status not in ('completed', 'cancelled', 'archived')
   and (revision.id = t.published_revision_id or revision.revision = t.current_revision)
   and revision.rules_snapshot->'config'->>'regularSource' = 'classic'
   and jsonb_typeof(revision.rules_snapshot->'config'->'classicRules') = 'object';

update tournament_classic_session session
   set rules_snapshot = jsonb_set(session.rules_snapshot, '{breakDurationMs}', '60000'::jsonb),
       updated_at = now()
  from tournament t
 where session.tournament_id = t.id
   and t.status not in ('completed', 'cancelled', 'archived')
   and session.state in ('idle', 'period_active', 'break_active');

-- Scheduled regular-season, playoff and replay attempts keep their own template
-- snapshots. Update these too, otherwise they would recreate the old breaks.
update tournament_fixture_attempt attempt
   set result_snapshot = jsonb_set(
         jsonb_set(attempt.result_snapshot, '{templateSnapshot,breakDurationMs}', '60000'::jsonb),
         '{breakDurationsMs}',
         case when jsonb_typeof(attempt.result_snapshot->'breakDurationsMs') = 'array'
           then coalesce((select jsonb_agg(60000 order by ordinal)
                            from jsonb_array_elements(attempt.result_snapshot->'breakDurationsMs') with ordinality as durations(value, ordinal)), '[]'::jsonb)
           else '[]'::jsonb
         end
       ),
       updated_at = now()
 where attempt.status in ('pending', 'ready_check', 'active', 'needs_reschedule', 'needs_admin_decision')
   and attempt.result_snapshot->'templateSnapshot'->>'duelKind' = 'classic';

update tournament_fixture_segment segment
   set rules_snapshot = jsonb_set(
         jsonb_set(segment.rules_snapshot, '{templateSnapshot,breakDurationMs}', '60000'::jsonb),
         '{breakDurationsMs}',
         case when jsonb_typeof(segment.rules_snapshot->'breakDurationsMs') = 'array'
           then coalesce((select jsonb_agg(60000 order by ordinal)
                            from jsonb_array_elements(segment.rules_snapshot->'breakDurationsMs') with ordinality as durations(value, ordinal)), '[]'::jsonb)
           else '[]'::jsonb
         end
       )
 where segment.status in ('pending', 'scheduled', 'active')
   and segment.rules_snapshot->'templateSnapshot'->>'duelKind' = 'classic';
