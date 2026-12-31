import { readAim } from '../profile/aim.js';
import { officialShot } from '@hockey/game-core';
import { assertShotVersion } from '../progression/coreVersion.js';
import { readCareer, settleCareerClassicPeriod } from '../progression/career.js';
import { equipmentSnapshot } from '../progression/economy.js';
import { spendMatchStick, type EquipmentSnapshot, type WearPlan } from '../progression/wear.js';
import { projectKit, publicAthlete } from '../progression/classic.js';
import { restoreScoredSceneClocks } from '../duel/amateur/scoredFormats.js';
import type { Pool, PoolClient } from 'pg';
import {
  GAME_CORE_VERSION,
  classicSkater, classicMotion, classicCondition, soloShotEffects,
  PUCK_START, GOAL_OPENING, type ClassicSkater,
  DEFAULT_DUEL_INVENTORY_TIMING,
  SHOOTER_AMPLITUDE,
  getDuelPlayerCondition,
  getGoalie,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtShot,
} from '@hockey/game-core';
import {
  grantStatAchievements,
  observeCareerActivityStreak,
  observeCareerGoal,
} from '../achievements/service.js';
import { reconcileReferralQualification } from '../referrals/service.js';
import { deriveClassicTournamentSeed, deriveShotSeed } from '../duel/seed.js';
import { mergeEquipmentSelection, type EquipmentSelection } from '../duel/equipmentSelection.js';
import {
  assertGameplayActionAllowed,
  getGameplayLockState,
  toGameplayLockDto,
  lockUserGameplay,
  type GameplayLockDTO,
} from '../duel/gameplayLocks.js';
import { AppError } from '../plugins/errors.js';
import { appendEvent } from '../duel/eventLog.js';
import { parseTournamentConfig } from './config.js';
import { resolveClassicResult } from './classic.js';
import { rebuildClassicStandings, refreshClassicDayPlacements } from './classicStandings.js';
import type { ClassicTournamentConfig, TournamentClassicRules } from './types.js';
import type { DuelInventoryTiming } from '@hockey/game-core';

type ClassicSessionState = 'idle' | 'period_active' | 'break_active' | 'closed' | 'expired';
type ShotResult = 'goal' | 'save' | 'miss';

interface TournamentRulesSnapshot {
  config: unknown;
  dailyPlacePoints?: number[];
}

interface ClassicContext {
  tournamentId: string;
  tournamentTitle: string;
  participantId: string;
  matchdayId: string;
  tournamentDay: number;
  localDate: string;
  startsAt: Date;
  endsAt: Date;
  rulesSnapshot: TournamentRulesSnapshot;
  config: ClassicTournamentConfig;
  userId: string;
}

interface ClassicSessionRow {
  id: string;
  tournament_id: string;
  participant_id: string;
  matchday_id: string;
  tournament_day: number;
  state: ClassicSessionState;
  current_period: number;
  rules_snapshot: TournamentClassicRules & { careerGear?: EquipmentSnapshot; aim?: number };
  game_core_version: number;
  session_seed: string;
  period_started_at: Date | null;
  break_started_at: Date | null;
  closes_at: Date;
  closed_at: Date | null;
}

interface ClassicPeriodRow {
  period_number: number;
  shots_taken: number;
  goals: number;
  closed_reason: 'quota' | 'timeout' | 'day_end';
  started_at: Date;
  ended_at: Date;
}

export interface ClassicPeriodLogEntry {
  period_number: number;
  shots_taken: number;
  goals: number;
  closed_reason: 'quota' | 'timeout' | 'day_end';
  duration_ms: number;
  ended_at: string;
}

export interface ClassicGameState {
  aim?: number;
  careerFatigue?: number;
  career?: ClassicSkater & {
    amateur: true; gearVersion: number; sceneMs: number; skaterMs: number;
    pauseStart?: string; pauseEnd?: string; flightRemainingMs: number;
  };
  tournament_id: string;
  tournament_title: string;
  tournament_day: number;
  player_id: string;
  session_id: string;
  state: 'idle' | 'period_active' | 'break_active' | 'closed';
  expired: boolean;
  current_period: number;
  current_period_shots: number;
  current_period_goals: number;
  daily_total_shots: number;
  daily_total_goals: number;
  lifetime_total_shots: number;
  lifetime_total_goals: number;
  period_started_at: string | null;
  period_ends_at: string | null;
  break_ends_at: string | null;
  day_date: string;
  closes_at: string;
  next_day_starts_at: string;
  server_now: string;
  daily_seed: string;
  goalie_id: string;
  shots_per_period: number;
  period_duration_ms: number;
  break_duration_ms: number;
  total_periods: 3;
  period_speed_presets: TournamentClassicRules['periodSpeedPresets'];
  base_period_speed_presets: TournamentClassicRules['periodSpeedPresets'];
  recent_periods: ClassicPeriodLogEntry[];
  previous_game: null;
  training_cooldown_ends_at: string | null;
  gameplay_lock: GameplayLockDTO | null;
  loadout: ClassicLoadoutSnapshot;
  loadout_editable: boolean;
  inventory_available: ClassicInventoryAvailabilityItem[];
  inventory_consumption: ClassicInventoryConsumptionItem[];
  current_period_inventory_consumption: ClassicInventoryConsumptionItem[];
  result: {
    goals: number;
    shots: number;
    accuracy: number;
    counted: boolean;
    game_completed: boolean;
  } | null;
}

export interface ClassicLoadoutSelection {
  stick?: string | null;
  skates?: string | null;
  nutrition?: string | null;
}

export interface ClassicLoadoutItemSnapshot {
  id: string;
  itemId: string;
  instanceId: string | null;
  kind: 'stick' | 'skates' | 'nutrition';
  title: string;
  imageUrl: string | null;
  resourceUnit: 'period' | 'shot' | 'distance' | 'energy_ms';
  resourceAvailable: number;
  effectPuckSpeedPoints: number;
  effectShooterFrequencyDelta: number;
  effectGoalieFrequencyDelta: number;
  effectGoalFrequencyDelta: number;
  timing: DuelInventoryTiming;
}

type ClassicInventoryRow = {
  id: string;
  item_id: string;
  instance_id: string | null;
  item_kind: 'stick' | 'skates' | 'nutrition';
  title: string;
  image_url: string | null;
  resource_unit: 'period' | 'shot' | 'distance' | 'energy_ms';
  charges_available: number;
  effect_puck_speed_points: number;
  effect_shooter_frequency_delta: number | string;
  effect_goalie_frequency_delta: number | string;
  effect_goal_frequency_delta: number | string;
  effect_stumble_interval_min_rolls: number | string;
  effect_stumble_interval_max_rolls: number | string;
  effect_stumble_interval_min_ms: number;
  effect_stumble_interval_max_ms: number;
  effect_stumble_duration_min_ms: number;
  effect_stumble_duration_max_ms: number;
  effect_stumble_offset_min_px: number;
  effect_stumble_offset_max_px: number;
  effect_stumble_recovery_min_ms: number;
  effect_stumble_recovery_max_ms: number;
  effect_nutrition_slowdown_ms: number;
  effect_nutrition_stop_ms: number;
  effect_energy_baseline_speed: number | string;
  effect_fatigue_delay_ms: number;
  effect_fatigue_speed_multiplier: number | string;
  effect_fatigue_grace_ms: number;
  effect_fatigue_slowdown_start_ms: number;
  effect_fatigue_heavy_slowdown_start_ms: number;
  effect_fatigue_stop_start_ms: number;
  effect_fatigue_stop_duration_ms: number;
  effect_fatigue_after_rest_ms: number;
  effect_fatigue_slow_multiplier: number | string;
  effect_fatigue_heavy_multiplier: number | string;
};

const CLASSIC_INVENTORY_TIMING_COLUMNS = `
  item.effect_stumble_interval_min_rolls, item.effect_stumble_interval_max_rolls,
  item.effect_stumble_interval_min_ms, item.effect_stumble_interval_max_ms,
  item.effect_stumble_duration_min_ms, item.effect_stumble_duration_max_ms,
  item.effect_stumble_offset_min_px, item.effect_stumble_offset_max_px,
  item.effect_stumble_recovery_min_ms, item.effect_stumble_recovery_max_ms,
  item.effect_nutrition_slowdown_ms, item.effect_nutrition_stop_ms,
  item.effect_energy_baseline_speed,
  item.effect_fatigue_delay_ms, item.effect_fatigue_speed_multiplier,
  item.effect_fatigue_grace_ms, item.effect_fatigue_slowdown_start_ms,
  item.effect_fatigue_heavy_slowdown_start_ms, item.effect_fatigue_stop_start_ms,
  item.effect_fatigue_stop_duration_ms, item.effect_fatigue_after_rest_ms,
  item.effect_fatigue_slow_multiplier, item.effect_fatigue_heavy_multiplier`;

function classicInventoryTiming(row: ClassicInventoryRow): DuelInventoryTiming {
  return {
    stumbleIntervalMinRolls: Number(row.effect_stumble_interval_min_rolls),
    stumbleIntervalMaxRolls: Number(row.effect_stumble_interval_max_rolls),
    stumbleIntervalMinMs: Number(row.effect_stumble_interval_min_ms),
    stumbleIntervalMaxMs: Number(row.effect_stumble_interval_max_ms),
    stumbleDurationMinMs: Number(row.effect_stumble_duration_min_ms),
    stumbleDurationMaxMs: Number(row.effect_stumble_duration_max_ms),
    stumbleOffsetMinPx: Number(row.effect_stumble_offset_min_px),
    stumbleOffsetMaxPx: Number(row.effect_stumble_offset_max_px),
    stumbleRecoveryMinMs: Number(row.effect_stumble_recovery_min_ms),
    stumbleRecoveryMaxMs: Number(row.effect_stumble_recovery_max_ms),
    nutritionSlowdownMs: Number(row.effect_nutrition_slowdown_ms),
    nutritionStopMs: Number(row.effect_nutrition_stop_ms),
    energyBaselineSpeed: Number(row.effect_energy_baseline_speed),
    fatigueDelayMs: Number(row.effect_fatigue_delay_ms),
    fatigueSpeedMultiplier: Number(row.effect_fatigue_speed_multiplier),
    fatigueGraceMs: Number(row.effect_fatigue_grace_ms),
    fatigueSlowdownStartMs: Number(row.effect_fatigue_slowdown_start_ms),
    fatigueHeavySlowdownStartMs: Number(row.effect_fatigue_heavy_slowdown_start_ms),
    fatigueStopStartMs: Number(row.effect_fatigue_stop_start_ms),
    fatigueStopDurationMs: Number(row.effect_fatigue_stop_duration_ms),
    fatigueAfterRestMs: Number(row.effect_fatigue_after_rest_ms),
    fatigueSlowMultiplier: Number(row.effect_fatigue_slow_multiplier),
    fatigueHeavyMultiplier: Number(row.effect_fatigue_heavy_multiplier),
  };
}

type PeriodPlan = WearPlan & { skater: ClassicSkater };

export interface ClassicLoadoutSnapshot {
  careerPlan?: PeriodPlan;
  items: ClassicLoadoutItemSnapshot[];
  profileSelection?: EquipmentSelection;
}

export interface ClassicInventoryAvailabilityItem extends ClassicLoadoutItemSnapshot {}

export interface ClassicInventoryConsumptionItem {
  id: string;
  itemId: string;
  kind: 'stick' | 'skates' | 'nutrition';
  title: string;
  charges: number;
}

export interface ActiveClassicGame {
  kind: 'classic';
  tournament_id: string;
  tournament_title: string;
  tournament_day: number;
  starts_at: string;
  closes_at: string;
  break_ends_at: string | null;
  state: 'available' | 'idle' | 'period_active' | 'break_active' | 'closed';
  current_period: number;
  total_shots: number;
  total_goals: number;
}

export interface ActivePlayoffGame {
  kind: 'playoff';
  my_ready: boolean;
  my_completed: boolean;
  tournament_id: string;
  fixture_id: string;
  duel_match_id: string | null;
  tournament_title: string;
  tournament_day: number;
  round_stage: 'playoff' | 'third_place';
  round_number: number;
  final_round_number: number;
  total_periods: number;
  starts_at: string;
  readiness_ends_at: string;
  closes_at: string;
  break_ends_at: string | null;
  state: 'scheduled' | 'ready_check' | 'active' | 'inter_game_break' | 'paused' | 'closed';
  current_period: 0;
  total_shots: 0;
  total_goals: 0;
}

export type ActiveTournamentGame = ActiveClassicGame | ActivePlayoffGame;

export interface ClassicShotInput {
  tapTime: number;
  shooterTapTime?: number;
  puckSpeedPerMs?: number;
  shooterFrequency?: number;
  goalieFrequency?: number;
  goalFrequency?: number;
}

export interface ClassicShotResponse {
  server_result: ShotResult;
  state: ClassicGameState;
}

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function asClassicConfig(snapshot: TournamentRulesSnapshot): ClassicTournamentConfig {
  const config = parseTournamentConfig(snapshot.config);
  if (config.regularSource !== 'classic') {
    throw new AppError('not_found', 'classic tournament not found', 404);
  }
  return config;
}

async function fetchCurrentContext(
  client: PoolClient,
  userId: string,
  tournamentId: string,
  now: Date,
): Promise<ClassicContext | null> {
  const { rows } = await client.query<{
    tournament_id: string;
    tournament_title: string;
    participant_id: string;
    matchday_id: string;
    tournament_day: number;
    local_date: string;
    starts_at: Date;
    ends_at: Date;
    rules_snapshot: TournamentRulesSnapshot;
  }>(
    `select t.id as tournament_id, t.title as tournament_title,
            participant.id as participant_id, matchday.id as matchday_id,
            matchday.number as tournament_day, matchday.local_date::text,
            matchday.starts_at, matchday.ends_at, revision.rules_snapshot
       from tournament t
       join tournament_revision revision on revision.id = t.published_revision_id
       join tournament_participant participant
         on participant.tournament_id = t.id
        and participant.user_id = $2
        and participant.state in ('approved', 'withdrawn', 'removed', 'disqualified')
       join tournament_matchday matchday
         on matchday.tournament_id = t.id
        and matchday.starts_at <= $3
        and matchday.ends_at > $3
        and matchday.status <> 'cancelled'
      where t.id = $1
        and t.regular_source = 'classic'
        and t.status = 'regular'
      order by matchday.number
      limit 1`,
    [tournamentId, userId, now],
  );
  const row = rows[0];
  if (!row) return null;
  const config = asClassicConfig(row.rules_snapshot);
  return {
    tournamentId: row.tournament_id,
    tournamentTitle: row.tournament_title,
    participantId: row.participant_id,
    matchdayId: row.matchday_id,
    tournamentDay: Number(row.tournament_day),
    localDate: row.local_date,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    rulesSnapshot: row.rules_snapshot,
    config,
    userId,
  };
}

async function fetchSessionContext(
  client: PoolClient,
  userId: string,
  tournamentId: string,
): Promise<ClassicContext | null> {
  const { rows } = await client.query<{
    tournament_id: string;
    tournament_title: string;
    participant_id: string;
    matchday_id: string;
    tournament_day: number;
    local_date: string;
    starts_at: Date;
    ends_at: Date;
    rules_snapshot: TournamentRulesSnapshot;
  }>(
    `select t.id as tournament_id, t.title as tournament_title,
            participant.id as participant_id, matchday.id as matchday_id,
            session.tournament_day, matchday.local_date::text,
            matchday.starts_at, matchday.ends_at, revision.rules_snapshot
       from tournament_classic_session session
       join tournament t on t.id = session.tournament_id
       join tournament_revision revision on revision.id = t.published_revision_id
       join tournament_participant participant on participant.id = session.participant_id
       join tournament_matchday matchday on matchday.id = session.matchday_id
      where t.id = $1 and participant.user_id = $2
      order by session.tournament_day desc
      limit 1`,
    [tournamentId, userId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    tournamentId: row.tournament_id,
    tournamentTitle: row.tournament_title,
    participantId: row.participant_id,
    matchdayId: row.matchday_id,
    tournamentDay: Number(row.tournament_day),
    localDate: row.local_date,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    rulesSnapshot: row.rules_snapshot,
    config: asClassicConfig(row.rules_snapshot),
    userId,
  };
}

async function requireContext(
  client: PoolClient,
  userId: string,
  tournamentId: string,
  now: Date,
): Promise<ClassicContext> {
  const context =
    (await fetchCurrentContext(client, userId, tournamentId, now)) ??
    (await fetchSessionContext(client, userId, tournamentId));
  if (!context) throw new AppError('not_found', 'classic tournament game is not available', 404);
  return context;
}

async function getOrCreateSession(
  client: PoolClient,
  context: ClassicContext,
  userId: string,
  seedSecret: string,
): Promise<ClassicSessionRow> {
  const loadSession = async () => (await client.query<ClassicSessionRow>(
    `select * from tournament_classic_session
      where tournament_id = $1 and participant_id = $2 and tournament_day = $3
      for update`,
    [context.tournamentId, context.participantId, context.tournamentDay],
  )).rows[0];
  const existing = await loadSession();
  if (existing) return existing;
  const seed = deriveClassicTournamentSeed(
    context.tournamentId,
    userId,
    context.tournamentDay,
    seedSecret,
  );
  const inserted = await client.query<ClassicSessionRow>(
    `insert into tournament_classic_session
       (tournament_id, participant_id, matchday_id, tournament_day, rules_snapshot,
        game_core_version, session_seed, closes_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (tournament_id, participant_id, tournament_day) do nothing returning *`,
    [
      context.tournamentId,
      context.participantId,
      context.matchdayId,
      context.tournamentDay,
      JSON.stringify({ ...context.config.classicRules, careerGear: await equipmentSnapshot(client) }),
      GAME_CORE_VERSION,
      seed,
      context.endsAt,
    ],
  );
  // A concurrent first visit may have inserted the session while we were waiting.
  const session = inserted.rows[0] ?? await loadSession();
  if (!session) throw new AppError('internal_error', 'classic session was not created', 500);
  return session;
}

async function aggregateCurrentPeriod(
  client: PoolClient,
  sessionId: string,
  periodNumber: number,
): Promise<{ shots: number; goals: number; lastTapTime: number | null }> {
  const { rows } = await client.query<{
    shots: number | string;
    goals: number | string;
    last_tap_time: number | string | null;
  }>(
    `select count(*)::int as shots,
            count(*) filter (where server_result = 'goal')::int as goals,
            (array_agg((input_payload->>'tapTime')::double precision order by shot_index desc))[1]
              as last_tap_time
       from shot_session
      where mode = 'tournament_classic'
        and tournament_classic_session_id = $1
        and period_number = $2`,
    [sessionId, periodNumber],
  );
  const row = rows[0]!;
  return {
    shots: Number(row.shots),
    goals: Number(row.goals),
    lastTapTime: row.last_tap_time === null ? null : Number(row.last_tap_time),
  };
}

async function hasAcceptedClassicShot(client: PoolClient, sessionId: string): Promise<boolean> {
  const { rows } = await client.query<{ accepted: boolean }>(
    `select exists(
       select 1
         from shot_session
        where mode = 'tournament_classic'
          and tournament_classic_session_id = $1
     ) as accepted`,
    [sessionId],
  );
  return rows[0]?.accepted === true;
}

async function fetchPeriods(client: PoolClient, sessionId: string): Promise<ClassicPeriodRow[]> {
  const { rows } = await client.query<ClassicPeriodRow>(
    `select period_number, shots_taken, goals, closed_reason, started_at, ended_at
       from tournament_classic_period
      where session_id = $1 order by period_number`,
    [sessionId],
  );
  return rows;
}

async function resolveClassicLoadout(
  client: PoolClient,
  userId: string,
  selection?: ClassicLoadoutSelection,
  explicitSelection = selection !== undefined,
): Promise<ClassicLoadoutSnapshot> {
  let resolved = selection;
  if (resolved === undefined) {
    resolved = await profileClassicSelection(client, userId);
  }
  const requested = [
    { kind: 'stick' as const, id: resolved.stick ?? null },
    { kind: 'skates' as const, id: resolved.skates ?? null },
    { kind: 'nutrition' as const, id: resolved.nutrition ?? null },
  ].filter(
    (entry): entry is { kind: 'stick' | 'skates' | 'nutrition'; id: string } => entry.id !== null,
  );
  if (requested.length === 0) return { items: [] };
  const ids = requested.map((entry) => entry.id);
  const { rows } = await client.query<ClassicInventoryRow>(
    `select coalesce(instance.id, item.id) as id, item.id as item_id,
            instance.id as instance_id, item.item_kind, item.title,
            nullif(item.photo_url, '') as image_url, item.resource_unit,
            case when instance.id is not null then instance.charges_available
                 else coalesce(legacy.charges_available, 0) end::int as charges_available,
            item.effect_puck_speed_points, item.effect_shooter_frequency_delta,
            item.effect_goalie_frequency_delta, item.effect_goal_frequency_delta,
            ${CLASSIC_INVENTORY_TIMING_COLUMNS}
       from admin_inventory_items item
       left join lateral (
         select owned.id, owned.charges_available
           from user_inventory_instance owned
          where owned.user_id = $1 and owned.inventory_item_id = item.id
            and (owned.id = any($2::uuid[]) or item.id = any($2::uuid[]))
          order by case when owned.id = any($2::uuid[]) then 0 else 1 end,
                   case when owned.charges_available > 0 then 0 else 1 end,
                   owned.created_at, owned.id limit 1
       ) instance on true
       left join user_inventory_item legacy
         on legacy.user_id = $1 and legacy.inventory_item_id = item.id and instance.id is null
      where (item.id = any($2::uuid[]) or instance.id = any($2::uuid[]))
        and item.deleted_at is null`,
    [userId, ids],
  );
  const byId = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    byId.set(row.id, row);
    byId.set(row.item_id, row);
  }
  const items: ClassicLoadoutItemSnapshot[] = [];
  for (const entry of requested) {
    const row = byId.get(entry.id);
    if (!row || row.item_kind !== entry.kind) {
      if (!explicitSelection) continue;
      throw new AppError('conflict', `invalid ${entry.kind} classic loadout item`, 409);
    }
    items.push({
      id: row.id,
      itemId: row.item_id,
      instanceId: row.instance_id,
      kind: row.item_kind,
      title: row.title,
      imageUrl: row.image_url,
      resourceUnit: row.resource_unit,
      resourceAvailable: Number(row.charges_available),
      effectPuckSpeedPoints: Number(row.effect_puck_speed_points),
      effectShooterFrequencyDelta: Number(row.effect_shooter_frequency_delta),
      effectGoalieFrequencyDelta: Number(row.effect_goalie_frequency_delta),
      effectGoalFrequencyDelta: Number(row.effect_goal_frequency_delta),
      timing: classicInventoryTiming(row),
    });
  }
  return { items };
}

async function profileClassicSelection(
  client: PoolClient,
  userId: string,
): Promise<EquipmentSelection> {
  const { rows } = await client.query<{
    stick: string | null;
    skates: string | null;
    nutrition: string | null;
  }>(
    `select coalesce(equipped_stick_instance_id, equipped_stick_item_id) as stick,
            coalesce(equipped_skates_instance_id, equipped_skates_item_id) as skates,
            coalesce(equipped_nutrition_instance_id, equipped_nutrition_item_id) as nutrition
       from user_equipment where user_id = $1`,
    [userId],
  );
  return rows[0] ?? { stick: null, skates: null, nutrition: null };
}

function classicSelectionFromSnapshot(snapshot: ClassicLoadoutSnapshot): EquipmentSelection {
  return {
    stick: snapshot.items.find((item) => item.kind === 'stick')?.id ?? null,
    skates: snapshot.items.find((item) => item.kind === 'skates')?.id ?? null,
    nutrition: snapshot.items.find((item) => item.kind === 'nutrition')?.id ?? null,
  };
}

async function resolveClassicBoundaryLoadout(
  client: PoolClient,
  sessionId: string,
  userId: string,
  periodNumber: number,
  changes: ClassicLoadoutSelection = {},
): Promise<ClassicLoadoutSnapshot> {
  const profile = await profileClassicSelection(client, userId);
  const previous =
    periodNumber > 1
      ? ((await fetchClassicPeriodLoadout(client, sessionId, periodNumber - 1))?.snapshot ?? null)
      : null;
  const selected = mergeEquipmentSelection(
    previous ? classicSelectionFromSnapshot(previous) : profile,
    previous?.profileSelection ?? null,
    profile,
    changes,
  );
  const loadout = await resolveClassicLoadout(
    client,
    userId,
    selected,
    Object.keys(changes).length > 0,
  );
  return { ...loadout, profileSelection: profile };
}

async function fetchClassicInventoryAvailability(
  client: PoolClient,
  userId: string,
): Promise<ClassicInventoryAvailabilityItem[]> {
  const { rows } = await client.query<ClassicInventoryRow>(
    `select coalesce(instance.id, item.id) as id, item.id as item_id,
            instance.id as instance_id, item.item_kind, item.title,
            nullif(item.photo_url, '') as image_url, item.resource_unit,
            coalesce(instance.charges_available, legacy.charges_available, 0)::int as charges_available,
            item.effect_puck_speed_points, item.effect_shooter_frequency_delta,
            item.effect_goalie_frequency_delta, item.effect_goal_frequency_delta,
            ${CLASSIC_INVENTORY_TIMING_COLUMNS}
       from admin_inventory_items item
       left join user_inventory_instance instance
         on instance.user_id = $1 and instance.inventory_item_id = item.id
       left join user_inventory_item legacy
         on legacy.user_id = $1 and legacy.inventory_item_id = item.id and instance.id is null
      where item.deleted_at is null
        and coalesce(instance.charges_available, legacy.charges_available, 0) > 0
      order by item.item_kind, item.title, item.id,
               instance.created_at nulls first, instance.id`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    itemId: row.item_id,
    instanceId: row.instance_id,
    kind: row.item_kind,
    title: row.title,
    imageUrl: row.image_url,
    resourceUnit: row.resource_unit,
    resourceAvailable: Number(row.charges_available),
    effectPuckSpeedPoints: Number(row.effect_puck_speed_points),
    effectShooterFrequencyDelta: Number(row.effect_shooter_frequency_delta),
    effectGoalieFrequencyDelta: Number(row.effect_goalie_frequency_delta),
    effectGoalFrequencyDelta: Number(row.effect_goal_frequency_delta),
    timing: classicInventoryTiming(row),
  }));
}

async function fetchClassicPeriodLoadout(
  client: PoolClient,
  sessionId: string,
  periodNumber: number,
): Promise<{
  snapshot: ClassicLoadoutSnapshot;
  consumption: ClassicInventoryConsumptionItem[];
} | null> {
  const { rows } = await client.query<{
    snapshot: ClassicLoadoutSnapshot;
    consumption: ClassicInventoryConsumptionItem[];
  }>(
    `select snapshot, consumption from tournament_classic_period_loadout
      where session_id = $1 and period_number = $2`,
    [sessionId, periodNumber],
  );
  return rows[0] ?? null;
}

async function syncClassicLegacyInventory(
  client: PoolClient,
  userId: string,
  itemId: string,
): Promise<void> {
  await client.query(
    `insert into user_inventory_item
       (user_id, inventory_item_id, charges_available, charges_reserved, updated_at)
     select $1, $2, coalesce(sum(charges_available), 0)::int,
            coalesce(sum(charges_reserved), 0)::int, now()
       from user_inventory_instance
      where user_id = $1 and inventory_item_id = $2
     on conflict (user_id, inventory_item_id) do update
       set charges_available = excluded.charges_available,
           charges_reserved = excluded.charges_reserved,
           updated_at = now()`,
    [userId, itemId],
  );
}

function periodClocks(plan: PeriodPlan, elapsed: number) {
  const last = plan.lastShot;
  const clocks = restoreScoredSceneClocks(elapsed, last, last?.flightMs ?? 0);
  const contact = last ? last.periodTapTime + last.flightMs : 0;
  return {
    sceneMs: clocks.scene_elapsed_ms,
    skaterMs: clocks.shooter_elapsed_ms,
    flightRemainingMs: Math.max(0, contact - elapsed),
    contact,
  };
}

async function pinPeriodGear(client: PoolClient, userId: string, session: ClassicSessionRow, loadout: ClassicLoadoutSnapshot) {
  if (session.game_core_version < 151) return;
  const career = await readCareer(client, userId);
  if (!career) return;
  const plan: WearPlan = {
    ...session.rules_snapshot.careerGear,
    replacementRules: career.replacementRules,
    nutritionFor: career.nutritionFor === 'both' ? 'player' : career.nutritionFor,
    selected: { stick: null, skates: null, nutrition: null },
  };
  loadout.items = loadout.items.filter(item => item.resourceAvailable > 0);
  for (const item of loadout.items) {
    if (!item.instanceId) throw new AppError('conflict', 'Проверь выбранный инвентарь.', 409);
    plan.selected[item.kind] = item.instanceId;
  }
  const kit = await projectKit(client, userId, plan);
  loadout.careerPlan = { ...plan, skater: classicSkater(publicAthlete(career.player), kit) };
}

async function advancePeriodGear(
  client: PoolClient, session: ClassicSessionRow, userId: string, loadout: ClassicLoadoutSnapshot,
  plan: PeriodPlan, tapTime: number, shooterTapTime: number, previousShots: number,
) {
  const skater = plan.skater;
  plan.lastShot = {
    tapTime, shooterTapTime, periodTapTime: tapTime + previousShots * skater.resultMs,
    resultPauseMs: skater.resultMs, flightMs: (PUCK_START.y - GOAL_OPENING.y) / skater.puck,
  };
  if (plan.selected.stick) {
    const change = await spendMatchStick(client, userId, plan, plan.selected.stick);
    if (change) {
      plan.selected.stick = change.to;
      (plan.changes ??= []).push(change);
      const next = await resolveClassicLoadout(client, userId, { stick: change.to });
      loadout.items = [...loadout.items.filter(i => i.kind !== 'stick'), ...next.items];
      const kit = await projectKit(client, userId, { ...plan, selected: { stick: change.to } });
      const { puck, postCut } = classicSkater(skater.player, kit);
      Object.assign(skater, { puck, postCut });
    }
  }
  await client.query(
    'update tournament_classic_period_loadout set snapshot=$3 where session_id=$1 and period_number=$2',
    [session.id, session.current_period, loadout],
  );
}

async function consumeClassicInventoryForShot(
  client: PoolClient,
  userId: string,
  sessionId: string,
  periodNumber: number,
  loadout: ClassicLoadoutSnapshot,
  consumption: ClassicInventoryConsumptionItem[],
  targets: { stick: number; skates: number; nutrition: number },
  now: Date,
): Promise<void> {
  const next = [...consumption];
  const career = loadout.items.length && (await client.query('select 1 from amateur_career where user_id=$1',[userId])).rowCount;
  for (const item of loadout.items) {
    const previous = consumption.find((entry) => entry.id === item.id)?.charges ?? 0;
    const target = Math.min(item.resourceAvailable, Math.max(previous, targets[item.kind]));
    const reportedDelta = Math.max(0, target - previous);
    if (reportedDelta <= 0) continue;
    const availableDelta =
      item.resourceUnit === 'distance'
        ? Math.max(0, Math.floor(target) - Math.floor(previous))
        : Math.max(0, Math.ceil(target) - Math.ceil(previous));
    const update =
      career || availableDelta <= 0
        ? null
        : item.instanceId
          ? await client.query(
              `update user_inventory_instance set charges_available = charges_available - $3, updated_at = $4
            where user_id = $1 and id = $2 and charges_available >= $3`,
              [userId, item.instanceId, availableDelta, now],
            )
          : await client.query(
              `update user_inventory_item set charges_available = charges_available - $3, updated_at = $4
            where user_id = $1 and inventory_item_id = $2 and charges_available >= $3`,
              [userId, item.itemId, availableDelta, now],
            );
    if (update !== null && update.rowCount !== 1) continue;
    if (update !== null && item.instanceId) {
      await syncClassicLegacyInventory(client, userId, item.itemId);
    }
    const index = next.findIndex((entry) => entry.id === item.id);
    const value = {
      id: item.id,
      itemId: item.itemId,
      kind: item.kind,
      title: item.title,
      charges: target,
    };
    if (index >= 0) next[index] = value;
    else next.push(value);
  }
  await client.query(
    `update tournament_classic_period_loadout set consumption = $3, updated_at = $4
      where session_id = $1 and period_number = $2`,
    [sessionId, periodNumber, JSON.stringify(next), now],
  );
}

async function consumeClassicInventoryAtPeriodEnd(
  client: PoolClient,
  context: ClassicContext,
  session: ClassicSessionRow,
  endedAt: Date,
): Promise<void> {
  if (session.period_started_at === null) return;
  const periodLoadout = await fetchClassicPeriodLoadout(client, session.id, session.current_period);
  if (!periodLoadout) return;
  const preset = session.rules_snapshot.periodSpeedPresets.find(
    (candidate) => candidate.periodNumber === session.current_period,
  );
  if (!preset) throw new AppError('internal_error', 'classic period speed is missing', 500);
  const consumedFor = (id: string): number =>
    periodLoadout.consumption.find((item) => item.id === id)?.charges ?? 0;
  const remainingFor = (item: ClassicLoadoutItemSnapshot): number =>
    Math.max(0, item.resourceAvailable - consumedFor(item.id));
  const activeItems = periodLoadout.snapshot.items.filter((item) => remainingFor(item) > 0);
  const shooterFrequency =
    preset.shooterFrequency +
    activeItems.reduce((sum, item) => sum + item.effectShooterFrequencyDelta, 0);
  const elapsedMs = Math.max(0, endedAt.getTime() - session.period_started_at.getTime());
  const plan = periodLoadout.snapshot.careerPlan;
  const clocks = plan && periodClocks(plan, elapsedMs);
  const condition = plan && clocks ? classicCondition(plan.skater, clocks.skaterMs) : getDuelPlayerCondition({
    seed: session.session_seed,
    userId: context.userId,
    periodNumber: session.current_period,
    elapsedMs,
    movementDistancePx: (elapsedMs * SHOOTER_AMPLITUDE * 4 * Math.max(0, shooterFrequency)) / 1000,
    baseLaneWidthPx: SHOOTER_AMPLITUDE * 2,
    baselineShooterSpeed: preset.shooterFrequency,
    currentShooterSpeed: shooterFrequency,
    loadout: {
      stick: null,
      skates: periodLoadout.snapshot.items.find((item) => item.kind === 'skates') ?? null,
      nutrition: periodLoadout.snapshot.items.find((item) => item.kind === 'nutrition') ?? null,
      fallbackSkatesTiming: DEFAULT_DUEL_INVENTORY_TIMING,
      fallbackNutritionTiming: DEFAULT_DUEL_INVENTORY_TIMING,
    },
  });
  await consumeClassicInventoryForShot(
    client,
    context.userId,
    session.id,
    session.current_period,
    periodLoadout.snapshot,
    periodLoadout.consumption,
    { stick: 0, skates: condition.skatesConsumed,
      nutrition: plan && clocks ? (plan.nutritionFor === 'player' ? clocks.sceneMs : 0) : condition.nutritionConsumed },
    endedAt,
  );
}

async function finalizeSessionResult(
  client: PoolClient,
  context: ClassicContext,
  session: ClassicSessionRow,
  finalizedAt: Date,
): Promise<void> {
  await client.query(`select pg_advisory_xact_lock(hashtext($1))`, [
    `tournament-daily:${context.tournamentId}:${context.tournamentDay}`,
  ]);
  const periods = await fetchPeriods(client, session.id);
  const completedPeriods = periods
    .filter((period) => period.closed_reason !== 'day_end')
    .map((period) => ({
      periodNumber: Number(period.period_number),
      shots: Number(period.shots_taken),
      goals: Number(period.goals),
    }));
  const dayEnd = periods.find((period) => period.closed_reason === 'day_end');
  const result = resolveClassicResult({
    policy: session.rules_snapshot.incompleteResultPolicy,
    completedPeriods,
    activePeriod:
      dayEnd === undefined
        ? null
        : { shots: Number(dayEnd.shots_taken), goals: Number(dayEnd.goals) },
  });
  const includedPeriods = result.gameCompleted
    ? periods
    : session.rules_snapshot.incompleteResultPolicy === 'all_shots'
      ? periods
      : periods.filter((period) => period.closed_reason !== 'day_end');
  const activeDurationMs = result.counted
    ? includedPeriods.reduce(
        (total, period) =>
          total + Math.max(0, period.ended_at.getTime() - period.started_at.getTime()),
        0,
      )
    : null;
  await client.query(
    `insert into tournament_daily_result
       (tournament_id, participant_id, tournament_day, player_local_date,
        goals, shots, accuracy, place, place_points, completed, source_snapshot, finalized_at)
     values ($1, $2, $3, $4, $5, $6, $7, null, 0, $8, $9, $10)
     on conflict (tournament_id, participant_id, tournament_day) do update
       set goals = excluded.goals, shots = excluded.shots, accuracy = excluded.accuracy,
           completed = excluded.completed, source_snapshot = excluded.source_snapshot,
           finalized_at = excluded.finalized_at`,
    [
      context.tournamentId,
      context.participantId,
      context.tournamentDay,
      context.localDate,
      result.goals,
      result.shots,
      result.shots === 0 ? 0 : result.goals / result.shots,
      result.counted,
      JSON.stringify({
        source: 'tournament_classic',
        sessionId: session.id,
        gameCompleted: result.gameCompleted,
        incompleteResultPolicy: session.rules_snapshot.incompleteResultPolicy,
        provisional: finalizedAt.getTime() < context.endsAt.getTime(),
        ...(activeDurationMs === null ? {} : { activeDurationMs }),
      }),
      finalizedAt,
    ],
  );
  await refreshClassicDayPlacements(client, context.tournamentId, context.tournamentDay, {
    config: {
      regularSource: context.config.regularSource,
      dailyDays: context.config.dailyDays,
      dailyMetric: context.config.dailyMetric,
      bestDays: context.config.bestDays,
    },
    ...(context.rulesSnapshot.dailyPlacePoints === undefined
      ? {}
      : { dailyPlacePoints: context.rulesSnapshot.dailyPlacePoints }),
  });
  await rebuildClassicStandings(client, context.tournamentId, {
    config: {
      regularSource: context.config.regularSource,
      dailyDays: context.config.dailyDays,
      dailyMetric: context.config.dailyMetric,
      bestDays: context.config.bestDays,
    },
    ...(context.rulesSnapshot.dailyPlacePoints === undefined
      ? {}
      : { dailyPlacePoints: context.rulesSnapshot.dailyPlacePoints }),
  });
}

async function closePeriod(
  client: PoolClient,
  context: ClassicContext,
  session: ClassicSessionRow,
  endedAt: Date,
  reason: 'quota' | 'timeout' | 'day_end',
): Promise<ClassicSessionRow> {
  if (session.period_started_at === null) {
    throw new AppError('internal_error', 'classic period start is missing', 500);
  }
  await consumeClassicInventoryAtPeriodEnd(client, context, session, endedAt);
  const aggregate = await aggregateCurrentPeriod(client, session.id, session.current_period);
  const closed = await client.query(
    `insert into tournament_classic_period
       (session_id, period_number, started_at, ended_at, shots_taken, goals, closed_reason)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (session_id, period_number) do nothing`,
    [
      session.id,
      session.current_period,
      session.period_started_at,
      endedAt,
      aggregate.shots,
      aggregate.goals,
      reason,
    ],
  );
  if (closed.rowCount) {
    const loadout = await fetchClassicPeriodLoadout(client, session.id, session.current_period);
    if (loadout) {
      const preset = session.rules_snapshot.periodSpeedPresets.find(
        (p) => p.periodNumber === session.current_period,
      )!;
      const hz =
        preset.shooterFrequency +
        loadout.snapshot.items.reduce((sum, item) => sum + item.effectShooterFrequencyDelta, 0);
      // A disconnected player may be settled by the day-end job long after timeout.
      const iceEnd = Math.min(
        endedAt.getTime(),
        session.period_started_at.getTime() + session.rules_snapshot.periodDurationMs,
      );
      const plan = loadout.snapshot.careerPlan;
      const clocks = plan && periodClocks(plan, Math.max(0, iceEnd - session.period_started_at.getTime()));
      await settleCareerClassicPeriod(client, context.userId, {
        equipment: session.rules_snapshot.careerGear,
        id: session.id,
        period: session.current_period,
        shots: aggregate.shots,
        ms: Math.max(0, iceEnd - session.period_started_at.getTime()),
        hz: plan?.skater.shooterHz ?? hz,
        ...(plan && clocks ? { paidPlan: plan, nutritionMs: clocks.sceneMs, skatingMs: classicMotion(plan.skater, clocks.skaterMs).motion } : {}),
        items: loadout.snapshot.items,
        endedAt: new Date(iceEnd),
      });
    }
  }
  const finalPeriod = session.current_period >= 3;
  const nextState: ClassicSessionState = finalPeriod ? 'closed' : 'break_active';
  const { rows } = await client.query<ClassicSessionRow>(
    `update tournament_classic_session
        set state = $2,
            period_started_at = null,
            break_started_at = case when $2 = 'break_active' then $3::timestamptz else null end,
            closed_at = case when $2 = 'closed' then $3::timestamptz else closed_at end,
            updated_at = $3
      where id = $1 returning *`,
    [session.id, nextState, endedAt],
  );
  const updated = rows[0]!;
  if (finalPeriod) await finalizeSessionResult(client, context, updated, endedAt);
  return updated;
}

async function expireSession(
  client: PoolClient,
  context: ClassicContext,
  session: ClassicSessionRow,
): Promise<ClassicSessionRow> {
  let current = session;
  if (current.state === 'period_active') {
    current = await closePeriod(client, context, current, current.closes_at, 'day_end');
  }
  if (current.state !== 'closed') {
    const { rows } = await client.query<ClassicSessionRow>(
      `update tournament_classic_session
          set state = 'expired', closed_at = closes_at,
              period_started_at = null, break_started_at = null, updated_at = closes_at
        where id = $1 returning *`,
      [current.id],
    );
    current = rows[0]!;
    await finalizeSessionResult(client, context, current, current.closes_at);
  }
  return current;
}

async function reconcileSession(
  client: PoolClient,
  context: ClassicContext,
  session: ClassicSessionRow,
  now: Date,
): Promise<ClassicSessionRow> {
  let current = session;
  for (let pass = 0; pass < 6; pass += 1) {
    if (current.state === 'closed' || current.state === 'expired') return current;
    if (now.getTime() >= current.closes_at.getTime()) {
      return expireSession(client, context, current);
    }
    if (current.state === 'period_active' && current.period_started_at !== null) {
      const aggregate = await aggregateCurrentPeriod(client, current.id, current.current_period);
      if (aggregate.shots >= current.rules_snapshot.shotsPerPeriod) {
        current = await closePeriod(client, context, current, now, 'quota');
        continue;
      }
      const periodEndsAt = new Date(
        current.period_started_at.getTime() + current.rules_snapshot.periodDurationMs,
      );
      if (now.getTime() >= periodEndsAt.getTime()) {
        current = await closePeriod(client, context, current, periodEndsAt, 'timeout');
        continue;
      }
      return current;
    }
    if (current.state === 'break_active' && current.break_started_at !== null) {
      const breakEndsAt = new Date(
        current.break_started_at.getTime() + current.rules_snapshot.breakDurationMs,
      );
      if (now.getTime() >= breakEndsAt.getTime()) {
        const { rows } = await client.query<ClassicSessionRow>(
          `update tournament_classic_session
              set state = 'idle', break_started_at = null, updated_at = $2
            where id = $1 returning *`,
          [current.id, breakEndsAt],
        );
        current = rows[0]!;
        continue;
      }
    }
    return current;
  }
  throw new AppError('internal_error', 'classic session reconciliation did not converge', 500);
}

async function buildState(
  client: PoolClient,
  context: ClassicContext,
  session: ClassicSessionRow,
  userId: string,
  now: Date,
): Promise<ClassicGameState> {
  // Once this session has an accepted shot it must remain playable through completion.
  const gameplayLock = (await hasAcceptedClassicShot(client, session.id))
    ? null
    : toGameplayLockDto(
        await getGameplayLockState(client, { userId, now, action: 'start_classic' }),
      );
  const periods = await fetchPeriods(client, session.id);
  const allShots = await client.query<{ shots: number | string; goals: number | string }>(
    `select count(*)::int as shots,
            count(*) filter (where server_result = 'goal')::int as goals
       from shot_session
      where mode = 'tournament_classic' and tournament_classic_session_id = $1`,
    [session.id],
  );
  const lifetime = await client.query<{ shots: number; goals: number }>(
    `select lifetime_shots_total as shots, lifetime_goals_total as goals
       from users where id = $1`,
    [userId],
  );
  const current =
    session.state === 'period_active'
      ? await aggregateCurrentPeriod(client, session.id, session.current_period)
      : { shots: 0, goals: 0, lastTapTime: null };
  const storedResult = await client.query<{
    goals: number;
    shots: number;
    accuracy: string | number;
    completed: boolean;
    source_snapshot: { gameCompleted?: boolean };
  }>(
    `select goals, shots, accuracy, completed, source_snapshot
       from tournament_daily_result
      where tournament_id = $1 and participant_id = $2 and tournament_day = $3`,
    [context.tournamentId, context.participantId, context.tournamentDay],
  );
  const result = storedResult.rows[0];
  const periodEndsAt =
    session.state === 'period_active' && session.period_started_at !== null
      ? new Date(
          Math.min(
            session.period_started_at.getTime() + session.rules_snapshot.periodDurationMs,
            session.closes_at.getTime(),
          ),
        ).toISOString()
      : null;
  const breakEndsAt =
    session.state === 'break_active' && session.break_started_at !== null
      ? new Date(
          Math.min(
            session.break_started_at.getTime() + session.rules_snapshot.breakDurationMs,
            session.closes_at.getTime(),
          ),
        ).toISOString()
      : null;
  const boundaryPeriod = Math.min(
    3,
    Math.max(
      1,
      session.state === 'period_active' ? session.current_period : session.current_period + 1,
    ),
  );
  const storedLoadout = await fetchClassicPeriodLoadout(client, session.id, boundaryPeriod);
  const loadout =
    storedLoadout?.snapshot ??
    (await resolveClassicBoundaryLoadout(client, session.id, userId, boundaryPeriod));
  const allConsumption = await client.query<{ consumption: ClassicInventoryConsumptionItem[] }>(
    `select consumption from tournament_classic_period_loadout
      where session_id = $1 order by period_number`,
    [session.id],
  );
  const consumptionById = new Map<string, ClassicInventoryConsumptionItem>();
  for (const row of allConsumption.rows) {
    for (const item of row.consumption ?? []) {
      const previous = consumptionById.get(item.id);
      consumptionById.set(item.id, {
        ...item,
        charges: (previous?.charges ?? 0) + Number(item.charges),
      });
    }
  }
  const currentConsumption = storedLoadout?.consumption ?? [];
  const currentConsumedFor = (id: string): number =>
    currentConsumption.find((item) => item.id === id)?.charges ?? 0;
  const activeLoadoutItems = loadout.items.filter(
    (item) => item.resourceAvailable > currentConsumedFor(item.id),
  );
  const { careerPlan, ...publicLoadout } = loadout;
  const plan = session.state === 'period_active' ? careerPlan : undefined;
  const start = session.period_started_at?.getTime() ?? 0;
  const clocks = plan && periodClocks(plan, Math.max(0, now.getTime() - start));
  const effectivePeriodSpeedPresets = session.rules_snapshot.periodSpeedPresets.map((preset) => plan ? {
    ...preset, shooterFrequency: plan.skater.shooterHz, puckSpeedPerMs: plan.skater.puck,
  } : ({
    ...preset,
    shooterFrequency:
      preset.shooterFrequency +
      activeLoadoutItems.reduce((sum, item) => sum + item.effectShooterFrequencyDelta, 0),
    goalieFrequency:
      preset.goalieFrequency +
      activeLoadoutItems.reduce((sum, item) => sum + item.effectGoalieFrequencyDelta, 0),
    goalFrequency:
      preset.goalFrequency +
      activeLoadoutItems.reduce((sum, item) => sum + item.effectGoalFrequencyDelta, 0),
  })) as TournamentClassicRules['periodSpeedPresets'];
  const career = session.state === 'idle' || session.state === 'break_active'
    ? await readCareer(client, userId) : null;
  return {
    ...(career ? { careerFatigue: career.player.fatigue.total } : {}),
    ...(plan && clocks ? { career: {
      ...plan.skater, amateur: true as const, gearVersion: session.game_core_version,
      sceneMs: clocks.sceneMs, skaterMs: clocks.skaterMs, flightRemainingMs: clocks.flightRemainingMs,
      ...(plan.lastShot && now.getTime() < start + clocks.contact + plan.skater.resultMs ? {
        pauseStart: new Date(start + clocks.contact).toISOString(),
        pauseEnd: new Date(start + clocks.contact + plan.skater.resultMs).toISOString(),
      } : {}),
    } } : {}),
    tournament_id: context.tournamentId,
    tournament_title: context.tournamentTitle,
    tournament_day: context.tournamentDay,
    player_id: userId,
    session_id: session.id,
    state: session.state === 'expired' ? 'closed' : session.state,
    expired: session.state === 'expired',
    current_period: session.current_period,
    current_period_shots: current.shots,
    current_period_goals: current.goals,
    daily_total_shots: Number(allShots.rows[0]?.shots ?? 0),
    daily_total_goals: Number(allShots.rows[0]?.goals ?? 0),
    lifetime_total_shots: Number(lifetime.rows[0]?.shots ?? 0),
    lifetime_total_goals: Number(lifetime.rows[0]?.goals ?? 0),
    period_started_at: session.period_started_at?.toISOString() ?? null,
    period_ends_at: periodEndsAt,
    break_ends_at: breakEndsAt,
    day_date: context.localDate,
    closes_at: session.closes_at.toISOString(),
    next_day_starts_at: session.closes_at.toISOString(),
    server_now: now.toISOString(),
    daily_seed: session.session_seed,
    ...(session.game_core_version >= 155 && session.rules_snapshot.aim !== undefined ? { aim: session.rules_snapshot.aim } : {}),
    goalie_id: session.rules_snapshot.goalieId,
    shots_per_period: session.rules_snapshot.shotsPerPeriod,
    period_duration_ms: session.rules_snapshot.periodDurationMs,
    break_duration_ms: session.rules_snapshot.breakDurationMs,
    total_periods: 3,
    period_speed_presets: effectivePeriodSpeedPresets,
    base_period_speed_presets: session.rules_snapshot.periodSpeedPresets,
    recent_periods: periods.map((period) => ({
      period_number: Number(period.period_number),
      shots_taken: Number(period.shots_taken),
      goals: Number(period.goals),
      closed_reason: period.closed_reason,
      duration_ms: Math.max(0, period.ended_at.getTime() - period.started_at.getTime()),
      ended_at: period.ended_at.toISOString(),
    })),
    previous_game: null,
    // Compatibility for one release; use gameplay_lock for new clients.
    training_cooldown_ends_at:
      gameplayLock?.reason === 'recent_gameplay' ? gameplayLock.ends_at : null,
    gameplay_lock: gameplayLock,
    loadout: publicLoadout,
    loadout_editable: session.state === 'idle' || session.state === 'break_active',
    inventory_available: await fetchClassicInventoryAvailability(client, userId),
    inventory_consumption: [...consumptionById.values()].filter((item) => item.charges > 0),
    current_period_inventory_consumption: currentConsumption,
    result:
      result === undefined
        ? null
        : {
            goals: Number(result.goals),
            shots: Number(result.shots),
            accuracy: Number(result.accuracy),
            counted: result.completed,
            game_completed: result.source_snapshot.gameCompleted === true,
          },
  };
}

export async function listActiveClassicGames(
  pool: Pool,
  input: { userId: string; now: Date; includeCompleted?: boolean },
): Promise<ActiveTournamentGame[]> {
  const { rows } = await pool.query<{
    tournament_id: string;
    tournament_title: string;
    tournament_day: number;
    starts_at: Date;
    ends_at: Date;
    state: ClassicSessionState | null;
    current_period: number | null;
    break_started_at: Date | null;
    break_duration_ms: number | string | null;
    total_shots: number | string;
    total_goals: number | string;
  }>(
    `select t.id as tournament_id, t.title as tournament_title,
            matchday.number as tournament_day, matchday.starts_at, matchday.ends_at,
            session.state, session.current_period, session.break_started_at,
            (session.rules_snapshot->>'breakDurationMs')::bigint as break_duration_ms,
            count(shot.id)::int as total_shots,
            count(shot.id) filter (where shot.server_result = 'goal')::int as total_goals
       from tournament t
       join tournament_participant participant
         on participant.tournament_id = t.id
        and participant.user_id = $1
        and participant.state in ('approved', 'withdrawn', 'removed', 'disqualified')
       join tournament_matchday matchday
         on matchday.tournament_id = t.id
        and matchday.starts_at <= $2
        and matchday.ends_at > $2
        and matchday.status <> 'cancelled'
       left join tournament_classic_session session
         on session.tournament_id = t.id
        and session.participant_id = participant.id
        and session.tournament_day = matchday.number
       left join shot_session shot
         on shot.mode = 'tournament_classic'
        and shot.tournament_classic_session_id = session.id
      where t.regular_source = 'classic' and t.status = 'regular'
      group by t.id, t.title, matchday.number, matchday.starts_at, matchday.ends_at,
               session.state, session.current_period, session.break_started_at,
               session.rules_snapshot
      order by
        case session.state
          when 'period_active' then 0 when 'break_active' then 1 when 'idle' then 2
          when 'closed' then 4 when 'expired' then 4 else 3
        end,
        matchday.ends_at, t.title`,
    [input.userId, input.now],
  );
  const classicGames: ActiveClassicGame[] = rows.map((row) => {
    const breakEndsAt =
      row.state === 'break_active' &&
      row.break_started_at !== null &&
      row.break_duration_ms !== null
        ? new Date(
            Math.min(
              row.ends_at.getTime(),
              row.break_started_at.getTime() + Number(row.break_duration_ms),
            ),
          ).toISOString()
        : null;
    return {
      kind: 'classic',
      tournament_id: row.tournament_id,
      tournament_title: row.tournament_title,
      tournament_day: Number(row.tournament_day),
      starts_at: row.starts_at.toISOString(),
      closes_at: row.ends_at.toISOString(),
      break_ends_at: breakEndsAt,
      state: row.state === null ? 'available' : row.state === 'expired' ? 'closed' : row.state,
      current_period: Number(row.current_period ?? 0),
      total_shots: Number(row.total_shots),
      total_goals: Number(row.total_goals),
    };
  });
  const playoff = await pool.query<{
    my_ready: boolean;
    my_completed: boolean;
    tournament_id: string;
    fixture_id: string;
    duel_match_id: string | null;
    tournament_title: string;
    tournament_day: number;
    round_stage: 'playoff' | 'third_place';
    round_number: number;
    final_round_number: number;
    total_periods: number | null;
    scheduled_starts_at: Date;
    readiness_expires_at: Date;
    hard_deadline_at: Date;
    attempt_status:
      | 'pending'
      | 'ready_check'
      | 'active'
      | 'needs_reschedule'
      | 'needs_admin_decision'
      | 'settled';
    attempt_number: number;
  }>(
    `select distinct on (
              fixture.tournament_id,
              participant.user_id,
              coalesce(
                round_game_day.local_date,
                (coalesce(attempt.scheduled_starts_at, fixture.scheduled_starts_at)
                  at time zone coalesce(revision.rules_snapshot->'config'->>'timezone', 'UTC'))::date
              )
            )
            tournament.id as tournament_id, fixture.id as fixture_id,
            attempt.amateur_duel_match_id as duel_match_id,
            case when participant.id = fixture.home_participant_id
              then attempt.home_ready_at is not null
              else attempt.away_ready_at is not null end as my_ready,
            coalesce(duel_participant.state = 'completed', false) as my_completed,
            tournament.title as tournament_title,
            coalesce(round_game_day.day_number, round.number) as tournament_day,
            round.stage as round_stage, round.number as round_number,
            (select max(final_round.number)
               from tournament_round final_round
              where final_round.tournament_id = tournament.id
                and final_round.stage = 'playoff') as final_round_number,
            (attempt.result_snapshot->'templateSnapshot'->>'totalPeriods')::int as total_periods,
            coalesce(attempt.scheduled_starts_at, fixture.scheduled_starts_at) as scheduled_starts_at,
            coalesce(attempt.readiness_expires_at, fixture.scheduled_starts_at) as readiness_expires_at,
            coalesce(attempt.hard_deadline_at, fixture.window_ends_at) as hard_deadline_at,
            coalesce(attempt.status, 'pending') as attempt_status,
            coalesce(attempt.attempt_number, 1) as attempt_number
       from tournament_fixture fixture
       join tournament tournament on tournament.id = fixture.tournament_id
       join tournament_revision revision on revision.id = tournament.published_revision_id
       join tournament_round round on round.id = fixture.round_id
       left join lateral (
         select candidate.* from tournament_fixture_attempt candidate
          where candidate.fixture_id = fixture.id
          order by candidate.attempt_number desc limit 1
       ) attempt on true
       left join tournament_round_game_day round_game_day on round_game_day.id = attempt.round_game_day_id
       join tournament_participant participant
         on participant.id in (fixture.home_participant_id, fixture.away_participant_id)
        and participant.user_id = $1 and participant.state = 'approved'
       left join amateur_duel_participant duel_participant
         on duel_participant.match_id = attempt.amateur_duel_match_id
        and duel_participant.user_id = participant.user_id
      where (tournament.status = 'playoff' or ($3::boolean and tournament.status = 'finished'))
        and round.stage in ('playoff', 'third_place')
        and (fixture.status in ('scheduled', 'open', 'active', 'paused') or ($3::boolean and fixture.status='settled'))
        and (attempt.status is null or attempt.status in (
          'pending', 'ready_check', 'active', 'needs_reschedule', 'needs_admin_decision'
        ) or ($3::boolean and attempt.status='settled' and coalesce(round_game_day.local_date,(attempt.scheduled_starts_at at time zone coalesce(revision.rules_snapshot->'config'->>'timezone','UTC'))::date)=($2::timestamptz at time zone coalesce(revision.rules_snapshot->'config'->>'timezone','UTC'))::date))
        and coalesce(
              round_game_day.local_date,
              (coalesce(attempt.scheduled_starts_at, fixture.scheduled_starts_at)
                at time zone coalesce(revision.rules_snapshot->'config'->>'timezone', 'UTC'))::date
            ) <= ($2::timestamptz
              at time zone coalesce(revision.rules_snapshot->'config'->>'timezone', 'UTC'))::date
        and (
          attempt.status in ('needs_reschedule', 'needs_admin_decision')
          or ($3::boolean and attempt.status='settled')
          or coalesce(attempt.hard_deadline_at, fixture.window_ends_at) > $2::timestamptz
        )
      order by fixture.tournament_id, participant.user_id,
               coalesce(
                 round_game_day.local_date,
                 (coalesce(attempt.scheduled_starts_at, fixture.scheduled_starts_at)
                   at time zone coalesce(revision.rules_snapshot->'config'->>'timezone', 'UTC'))::date
               ),
               case when attempt.status='settled' then 1 else 0 end,
               coalesce(attempt.scheduled_starts_at, fixture.scheduled_starts_at),
               coalesce(attempt.attempt_number, 1)`,
    [input.userId, input.now, input.includeCompleted === true],
  );
  const playoffGames: ActivePlayoffGame[] = playoff.rows.map((row) => {
    const beforeStart = input.now < row.scheduled_starts_at;
    return {
      kind: 'playoff',
      my_ready: row.my_ready,
      my_completed: row.my_completed,
      tournament_id: row.tournament_id,
      fixture_id: row.fixture_id,
      duel_match_id: row.duel_match_id,
      tournament_title: row.tournament_title,
      tournament_day: Number(row.tournament_day),
      round_stage: row.round_stage,
      round_number: Number(row.round_number),
      final_round_number: Number(row.final_round_number),
      total_periods: Math.max(1, Number(row.total_periods ?? 1)),
      starts_at: row.scheduled_starts_at.toISOString(),
      readiness_ends_at: row.readiness_expires_at.toISOString(),
      closes_at: row.hard_deadline_at.toISOString(),
      break_ends_at: beforeStart ? row.scheduled_starts_at.toISOString() : null,
      state:
        row.attempt_status === 'settled' ? 'closed' : row.attempt_status === 'needs_reschedule' || row.attempt_status === 'needs_admin_decision'
          ? 'paused'
          : beforeStart
            ? Number(row.attempt_number) > 1
              ? 'inter_game_break'
              : 'scheduled'
            : row.attempt_status === 'active'
              ? 'active'
              : 'ready_check',
      current_period: 0,
      total_shots: 0,
      total_goals: 0,
    };
  });
  return [...playoffGames, ...classicGames];
}

export async function getClassicGameState(
  pool: Pool,
  input: { userId: string; tournamentId: string; now: Date; seedSecret: string },
): Promise<ClassicGameState> {
  return transaction(pool, async (client) => {
    const context = await requireContext(client, input.userId, input.tournamentId, input.now);
    let session = await getOrCreateSession(client, context, input.userId, input.seedSecret);
    session = await reconcileSession(client, context, session, input.now);
    return buildState(client, context, session, input.userId, input.now);
  });
}

export async function startClassicGamePeriod(
  pool: Pool,
  input: {
    userId: string;
    tournamentId: string;
    now: Date;
    seedSecret: string;
    loadout?: ClassicLoadoutSelection;
  },
): Promise<ClassicGameState> {
  return transaction(pool, async (client) => {
    const context = await requireContext(client, input.userId, input.tournamentId, input.now);
    let session = await getOrCreateSession(client, context, input.userId, input.seedSecret);
    session = await reconcileSession(client, context, session, input.now);
    if (session.state !== 'idle') {
      throw new AppError(
        'conflict',
        `cannot start classic period in state '${session.state}'`,
        409,
      );
    }
    assertShotVersion(session.game_core_version);
    if (session.current_period >= 3) {
      throw new AppError('conflict', 'all classic periods are completed', 409);
    }
    const periodNumber = session.current_period + 1;
    const loadout = await resolveClassicBoundaryLoadout(
      client,
      session.id,
      input.userId,
      periodNumber,
      input.loadout ?? {},
    );
    await pinPeriodGear(client, input.userId, session, loadout);
    await client.query(
      `insert into tournament_classic_period_loadout
         (session_id, period_number, selection, snapshot, consumption, created_at, updated_at)
       values ($1, $2, $3, $4, '[]'::jsonb, $5, $5)`,
      [
        session.id,
        periodNumber,
        JSON.stringify(input.loadout ?? {}),
        JSON.stringify(loadout),
        input.now,
      ],
    );
    // A preview can exist long before play. Pin aim only when period one starts.
    const aim = session.game_core_version >= 155 && periodNumber === 1
      ? (await readAim(client, input.userId)).aim
      : null;
    const { rows } = await client.query<ClassicSessionRow>(
      `update tournament_classic_session
          set state = 'period_active', current_period = current_period + 1,
              rules_snapshot = case when $3::float8 is null then rules_snapshot
                else jsonb_set(rules_snapshot, '{aim}', to_jsonb($3::float8)) end,
              period_started_at = $2, break_started_at = null, updated_at = $2
        where id = $1 returning *`,
      [session.id, input.now, aim],
    );
    session = rows[0]!;
    await appendEvent(client, input.userId, 'tournament_classic_period_started', {
      tournament_id: context.tournamentId,
      tournament_day: context.tournamentDay,
      session_id: session.id,
      period_number: session.current_period,
    });
    return buildState(client, context, session, input.userId, input.now);
  });
}

export async function submitClassicGameShot(
  pool: Pool,
  input: {
    userId: string;
    tournamentId: string;
    now: Date;
    seedSecret: string;
    shotIndex: number;
    input: ClassicShotInput;
    claimedResult: ShotResult;
  },
): Promise<ClassicShotResponse> {
  return transaction(pool, async (client) => {
    await lockUserGameplay(client, input.userId);
    const now = new Date();
    const context = await requireContext(client, input.userId, input.tournamentId, now);
    let session = await getOrCreateSession(client, context, input.userId, input.seedSecret);
    session = await reconcileSession(client, context, session, now);
    if (session.state !== 'period_active' || session.period_started_at === null) {
      throw new AppError('conflict', `cannot submit classic shot in state '${session.state}'`, 409);
    }
    assertShotVersion(session.game_core_version);
    if (!(await hasAcceptedClassicShot(client, session.id))) {
      await assertGameplayActionAllowed(client, {
        userId: input.userId,
        action: 'start_classic',
        now,
      });
    }
    const current = await aggregateCurrentPeriod(client, session.id, session.current_period);
    const expectedShotIndex = current.shots + 1;
    if (input.shotIndex !== expectedShotIndex) {
      throw new AppError(
        'conflict',
        `classic shot index mismatch: expected ${expectedShotIndex}, got ${input.shotIndex}`,
        409,
      );
    }
    if (!Number.isFinite(input.input.tapTime) || input.input.tapTime < 0) {
      throw new AppError('bad_request', 'invalid classic shot time', 400);
    }
    const elapsed = Math.max(0, now.getTime() - session.period_started_at.getTime());
    if (
      input.input.tapTime > elapsed + 2_500 ||
      (current.lastTapTime !== null && input.input.tapTime < current.lastTapTime)
    ) {
      throw new AppError('conflict', 'classic shot time is stale', 409);
    }
    const preset = session.rules_snapshot.periodSpeedPresets.find(
      (candidate) => candidate.periodNumber === session.current_period,
    );
    if (!preset) throw new AppError('internal_error', 'classic period speed is missing', 500);
    const periodLoadout = await fetchClassicPeriodLoadout(
      client,
      session.id,
      session.current_period,
    );
    if (!periodLoadout) {
      throw new AppError('internal_error', 'classic period loadout is missing', 500);
    }
    const consumedFor = (id: string): number =>
      periodLoadout.consumption.find((item) => item.id === id)?.charges ?? 0;
    const remainingFor = (item: ClassicLoadoutItemSnapshot): number =>
      Math.max(0, item.resourceAvailable - consumedFor(item.id));
    const activeItems = periodLoadout.snapshot.items.filter((item) => remainingFor(item) > 0);
    const stick = periodLoadout.snapshot.items.find((item) => item.kind === 'stick');
    const skates = periodLoadout.snapshot.items.find((item) => item.kind === 'skates');
    const nutrition = periodLoadout.snapshot.items.find((item) => item.kind === 'nutrition');
    const shooterFrequency =
      preset.shooterFrequency +
      activeItems.reduce((sum, item) => sum + item.effectShooterFrequencyDelta, 0);
    const plan = periodLoadout.snapshot.careerPlan;
    const skater = plan?.skater;
    const last = plan?.lastShot;
    const priorFlight = last ? last.tapTime - last.shooterTapTime + last.flightMs : 0;
    const shooterMs = Math.max(0, input.input.tapTime - priorFlight);
    if (skater && ((last && input.input.tapTime + 0.001 < last.tapTime + last.flightMs) ||
      input.input.tapTime + current.shots * skater.resultMs > elapsed + 2500)) {
      throw new AppError('conflict', 'Дождись завершения броска.', 409);
    }
    const condition = skater ? classicCondition(skater, shooterMs) : getDuelPlayerCondition({
      seed: session.session_seed,
      userId: input.userId,
      periodNumber: session.current_period,
      elapsedMs: input.input.tapTime,
      movementDistancePx:
        (Math.max(0, input.input.tapTime) * SHOOTER_AMPLITUDE * 4 * Math.max(0, shooterFrequency)) /
        1000,
      baseLaneWidthPx: SHOOTER_AMPLITUDE * 2,
      baselineShooterSpeed: preset.shooterFrequency,
      currentShooterSpeed: shooterFrequency,
      loadout: {
        stick:
          stick && stick.resourceUnit !== 'period'
            ? {
                id: stick.id,
                title: stick.title,
                resourceUnit: stick.resourceUnit,
                resourceAvailable: remainingFor(stick),
                effectPuckSpeedPoints: stick.effectPuckSpeedPoints,
                timing: stick.timing,
              }
            : null,
        skates:
          skates && skates.resourceUnit !== 'period'
            ? {
                id: skates.id,
                title: skates.title,
                resourceUnit: skates.resourceUnit,
                resourceAvailable: skates.resourceAvailable,
                effectPuckSpeedPoints: skates.effectPuckSpeedPoints,
                timing: skates.timing,
              }
            : null,
        nutrition:
          nutrition && nutrition.resourceUnit !== 'period'
            ? {
                id: nutrition.id,
                title: nutrition.title,
                resourceUnit: nutrition.resourceUnit,
                resourceAvailable: nutrition.resourceAvailable,
                effectPuckSpeedPoints: nutrition.effectPuckSpeedPoints,
                timing: nutrition.timing,
              }
            : null,
        fallbackSkatesTiming: DEFAULT_DUEL_INVENTORY_TIMING,
        fallbackNutritionTiming: DEFAULT_DUEL_INVENTORY_TIMING,
      },
    });
    if (!condition.canShoot) {
      throw new AppError(
        'conflict',
        `player cannot shoot during classic inventory status '${condition.status}'`,
        409,
      );
    }
    const shotSeed = deriveShotSeed(session.session_seed, session.current_period, input.shotIndex);
    const shotInput = skater ? {
      tapTime: input.input.tapTime, shooterTapTime: shooterMs, shooterMotionTime: classicMotion(skater, shooterMs).motion,
      puckSpeedPerMs: skater.puck, shooterFrequency: skater.shooterHz,
      goalieFrequency: preset.goalieFrequency, goalFrequency: preset.goalFrequency,
    } : {
      tapTime: input.input.tapTime,
      ...(input.input.shooterTapTime === undefined
        ? {}
        : { shooterTapTime: input.input.shooterTapTime }),
      puckSpeedPerMs: preset.puckSpeedPerMs + condition.puckSpeedDelta,
      shooterFrequency: shooterFrequency * condition.shooterSpeedMultiplier,
      goalieFrequency:
        preset.goalieFrequency +
        activeItems.reduce((sum, item) => sum + item.effectGoalieFrequencyDelta, 0),
      goalFrequency:
        preset.goalFrequency +
        activeItems.reduce((sum, item) => sum + item.effectGoalFrequencyDelta, 0),
    };
    const effects = { ...soloShotEffects(session.game_core_version, skater), aim: session.game_core_version >= 155 ? session.rules_snapshot.aim : undefined };
    const result = resolvePerspectiveCourtShot(
      shotInput,
      getGoalie(session.rules_snapshot.goalieId),
      shotSeed,
      input.shotIndex,
      effects,
      getSessionPhaseOffsets(session.session_seed),
    );
    const serverResult: ShotResult = result.type;
    await client.query(
      `insert into shot_session
         (user_id, mode, tournament_classic_session_id, period_number, shot_index,
          seed, input_payload, server_result, game_core_version, created_at)
       values ($1, 'tournament_classic', $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        input.userId,
        session.id,
        session.current_period,
        input.shotIndex,
        shotSeed,
        JSON.stringify({
          ...shotInput,
          official: officialShot({
            input: shotInput, skater, goalie: getGoalie(session.rules_snapshot.goalieId),
            seed: shotSeed, index: input.shotIndex, offsets: getSessionPhaseOffsets(session.session_seed),
            goal: serverResult === 'goal', effects,
          }),
        }),
        serverResult,
        session.game_core_version,
        now,
      ],
    );
    await consumeClassicInventoryForShot(
      client,
      input.userId,
      session.id,
      session.current_period,
      periodLoadout.snapshot,
      periodLoadout.consumption,
      {
        stick:
          (stick ? consumedFor(stick.id) : 0) +
          (stick?.resourceUnit === 'shot' && remainingFor(stick) > 0 ? 1 : 0),
        skates: condition.skatesConsumed,
        nutrition: plan ? (plan.nutritionFor === 'player' ? input.input.tapTime : 0) : condition.nutritionConsumed,
      },
      now,
    );
    if (plan) await advancePeriodGear(client, session, input.userId, periodLoadout.snapshot,
      plan, input.input.tapTime, shooterMs, current.shots);
    const updatedUser = await client.query<{
      lifetime_shots_total: number;
      lifetime_goals_total: number;
      level: number;
    }>(
      `update users
          set lifetime_shots_total = lifetime_shots_total + 1,
              lifetime_goals_total = lifetime_goals_total + $2
        where id = $1
      returning lifetime_shots_total, lifetime_goals_total, level`,
      [input.userId, serverResult === 'goal' ? 1 : 0],
    );
    const user = updatedUser.rows[0]!;
    await observeCareerActivityStreak(client, input.userId, now);
    await grantStatAchievements(client, input.userId, {
      lifetimeShots: Number(user.lifetime_shots_total),
      lifetimeGoals: Number(user.lifetime_goals_total),
      level: Number(user.level),
    });
    await reconcileReferralQualification(client, input.userId);
    if (serverResult === 'goal') {
      await observeCareerGoal(client, input.userId, {
        eventKey: `tournament-classic:${session.id}:${session.current_period}:${input.shotIndex}`,
        occurredAt: now,
        mode: 'tournament_classic',
        lifetimeTotal: Number(user.lifetime_goals_total),
      });
    }
    if (input.claimedResult !== serverResult) {
      await appendEvent(
        client,
        input.userId,
        'shot_mismatch',
        {
          mode: 'tournament_classic',
          tournament_id: context.tournamentId,
          session_id: session.id,
          period_number: session.current_period,
          shot_index: input.shotIndex,
          claimed: input.claimedResult,
          server: serverResult,
        },
        now,
      );
    }
    if (input.shotIndex >= session.rules_snapshot.shotsPerPeriod) {
      session = await closePeriod(client, context, session, now, 'quota');
      session = await reconcileSession(client, context, session, now);
    }
    return {
      server_result: serverResult,
      state: await buildState(client, context, session, input.userId, now),
    };
  });
}

export async function finalizeClassicTournamentDay(
  pool: Pool,
  input: {
    tournamentId: string;
    tournamentDay: number;
    now: Date;
    seedSecret: string;
  },
): Promise<{ tournamentId: string; tournamentDay: number; finalized: number }> {
  return transaction(pool, async (client) => {
    const { rows } = await client.query<{
      tournament_id: string;
      tournament_title: string;
      participant_id: string;
      user_id: string;
      matchday_id: string;
      tournament_day: number;
      local_date: string;
      starts_at: Date;
      ends_at: Date;
      rules_snapshot: TournamentRulesSnapshot;
    }>(
      `select t.id as tournament_id, t.title as tournament_title,
              participant.id as participant_id, participant.user_id,
              matchday.id as matchday_id, matchday.number as tournament_day,
              matchday.local_date::text, matchday.starts_at, matchday.ends_at,
              revision.rules_snapshot
         from tournament t
         join tournament_revision revision on revision.id = t.published_revision_id
         join tournament_matchday matchday
           on matchday.tournament_id = t.id and matchday.number = $2
         join tournament_participant participant on participant.tournament_id = t.id
        where t.id = $1
          and t.regular_source = 'classic'
          and t.status = 'regular'
          and matchday.status <> 'cancelled'
          and matchday.ends_at <= $3
          and participant.state in ('approved', 'withdrawn', 'removed', 'disqualified')
        order by participant.id`,
      [input.tournamentId, input.tournamentDay, input.now],
    );
    let finalized = 0;
    for (const row of rows) {
      const config = asClassicConfig(row.rules_snapshot);
      const context: ClassicContext = {
        tournamentId: row.tournament_id,
        tournamentTitle: row.tournament_title,
        participantId: row.participant_id,
        matchdayId: row.matchday_id,
        tournamentDay: Number(row.tournament_day),
        localDate: row.local_date,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        rulesSnapshot: row.rules_snapshot,
        config,
        userId: row.user_id,
      };
      let session = await getOrCreateSession(client, context, row.user_id, input.seedSecret);
      if (session.state === 'closed' || session.state === 'expired') continue;
      session = await expireSession(client, context, session);
      if (session.state === 'expired' || session.state === 'closed') finalized += 1;
    }
    return {
      tournamentId: input.tournamentId,
      tournamentDay: input.tournamentDay,
      finalized,
    };
  });
}

export async function finalizeDueClassicTournamentDays(
  pool: Pool,
  input: { now: Date; seedSecret: string },
): Promise<{ finalizedDays: number; finalizedParticipants: number }> {
  const { rows } = await pool.query<{ tournament_id: string; tournament_day: number }>(
    `select matchday.tournament_id, matchday.number as tournament_day
       from tournament_matchday matchday
       join tournament t on t.id = matchday.tournament_id
      where t.status = 'regular'
        and t.regular_source = 'classic'
        and matchday.status <> 'cancelled'
        and matchday.ends_at <= $1
        and exists (
          select 1
            from tournament_participant participant
           where participant.tournament_id = t.id
             and participant.state in ('approved', 'withdrawn', 'removed', 'disqualified')
             and not exists (
               select 1
                 from tournament_daily_result result
                where result.tournament_id = t.id
                  and result.participant_id = participant.id
                  and result.tournament_day = matchday.number
             )
        )
      order by matchday.ends_at, matchday.tournament_id, matchday.number`,
    [input.now],
  );
  let finalizedDays = 0;
  let finalizedParticipants = 0;
  for (const row of rows) {
    const result = await finalizeClassicTournamentDay(pool, {
      tournamentId: row.tournament_id,
      tournamentDay: Number(row.tournament_day),
      now: input.now,
      seedSecret: input.seedSecret,
    });
    if (result.finalized > 0) finalizedDays += 1;
    finalizedParticipants += result.finalized;
  }
  return { finalizedDays, finalizedParticipants };
}
