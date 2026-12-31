import { AvatarImage } from '../components/AvatarImage.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { ApiError } from '../api/apiFetch.js';
import { GlassSelect } from '../components/GlassSelect.js';
import {
  createAdminTournament,
  fetchAdminTournamentDuelTemplates,
  fetchAdminTournamentUsers,
  fetchAdminTournaments,
  fetchTournamentEconomyPreset,
  publishAdminTournament,
  uploadAdminTournamentArtwork,
  updateAdminTournament,
  type AdminTournament,
  type AdminTournamentUserOption,
  type TournamentEconomyPreset,
} from './adminApi.js';
import { tournamentTimezoneLabel, tournamentTimezoneOptionLabel } from './timezoneLabel.js';
import { playoffSeriesLabel } from './playoffSeriesLabels.js';
import { FundingSummary } from '../admin/TournamentBudget.js';
import { TournamentPrizeImport, replaceAmounts } from './TournamentPrizeImport.js';
import { TournamentOperations } from './TournamentOperations.js';
import { participantsCountLabel, tournamentStatusLabel } from './labels.js';
import type { TournamentRegularSource } from '../api/tournament.js';
import { TournamentAdminField, TournamentAdminGroupHelp } from './TournamentAdminField.js';
import {
  TournamentDraftSaveQueue,
  type TournamentDraftSaveStatus,
} from './tournamentDraftSaveQueue.js';
import {
  DEFAULT_TOURNAMENT_DESCRIPTION,
  DEFAULT_TOURNAMENT_RULES_TEXT,
} from './TournamentDescription.js';

const stages = [
  'Основное',
  'Доступ',
  'Регулярка',
  'Плей-офф',
  'Сроки',
  'Награды',
  'Уведомления',
  'Проверка',
] as const;

function tournamentSaveErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'playoff_round_started') {
    const roundNumber = error.details?.roundNumber;
    if (typeof roundNumber === 'number' && Number.isInteger(roundNumber) && roundNumber > 0) {
      return `Раунд ${roundNumber} уже начался. Перенесите оставшиеся игры отдельно в календаре.`;
    }
  }
  if (error instanceof ApiError) return error.message;
  return 'Не удалось сохранить изменения. Проверьте соединение и попробуйте ещё раз.';
}
type RegistrationMode = 'open' | 'approval' | 'invite_only';
type Visibility = 'public' | 'hidden';
type DailyMetric = 'goals_sum' | 'accuracy_average' | 'daily_place_points';
type PlayoffSize = 2 | 4 | 8 | 16;
type NumericDraftValue = number | '';
type EconomyPresetState = 'loading' | 'pristine' | 'custom' | 'error';
type ClassicIncompletePolicy = 'all_shots' | 'completed_periods' | 'completed_game';

interface ClassicPeriodDraft {
  goalSpeed: NumericDraftValue;
  goalieSpeed: NumericDraftValue;
  playerSpeed: NumericDraftValue;
  puckSpeed: NumericDraftValue;
}

interface PlayoffScheduleDayDraft {
  localDate: string;
  firstWaveLocalTime: string;
  maxResultGames: NumericDraftValue;
  pairStartTimes?: Record<string, string>;
}

interface PlayoffRoundDraft {
  winsRequired: NumericDraftValue;
  duelTemplateId: string;
  homeSequence: string;
  daysPerRound: NumericDraftValue;
  maxGamesPerDay: NumericDraftValue;
  readinessMinutes: NumericDraftValue;
  gameDurationMinutes: NumericDraftValue;
  plannedStartIntervalMinutes: NumericDraftValue;
  gameWindowMinutes: NumericDraftValue;
  gameBreakMinutes: NumericDraftValue;
  roundBreakMinutes: NumericDraftValue;
  firstGameNotBefore: string;
  scheduleDays: PlayoffScheduleDayDraft[];
  preserveLegacySchedule?: boolean;
  scheduleTouched?: boolean;
}

interface TournamentDraftOrigin {
  timezone: string;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  startsAt: string | null;
}

interface TournamentDraft {
  slug: string;
  title: string;
  description: string;
  rulesText: string;
  imageUrl: string | null;
  regularSource: TournamentRegularSource;
  registrationMode: RegistrationMode;
  visibility: Visibility;
  participantLimit: NumericDraftValue;
  playoffSize: PlayoffSize;
  entryFeeCoins: NumericDraftValue;
  minLevel: string;
  maxLevel: string;
  minGoals: NumericDraftValue;
  minExperience: NumericDraftValue;
  invitedUserIds: string;
  bannedUserIds: string;
  timezone: string;
  registrationOpensAt: string;
  registrationClosesAt: string;
  startsAt: string;
  roundRobinCycles: NumericDraftValue;
  roundsPerDay: NumericDraftValue;
  firstRoundLocalTime: string;
  fixtureWindowMinutes: NumericDraftValue;
  roundBreakMinutes: NumericDraftValue;
  dailyDays: NumericDraftValue;
  dailyMetric: DailyMetric;
  bestDays: string;
  classicShotsPerPeriod: NumericDraftValue;
  classicPeriodMinutes: NumericDraftValue;
  classicBreakMinutes: NumericDraftValue;
  classicIncompletePolicy: ClassicIncompletePolicy;
  classicPeriods: [ClassicPeriodDraft, ClassicPeriodDraft, ClassicPeriodDraft];
  regularDuelTemplateId: string;
  regulationWin: NumericDraftValue;
  overtimeWin: NumericDraftValue;
  overtimeLoss: NumericDraftValue;
  draw: NumericDraftValue;
  loss: NumericDraftValue;
  technicalLoss: NumericDraftValue;
  tieBreakCriteria: string;
  dailyPlacePoints: string;
  playoffRounds: PlayoffRoundDraft[];
  regularRewards: string;
  playoffRewards: string;
  reminderMinutes: string;
  deadlineLeadMinutes: NumericDraftValue;
  notificationOverrides: string;
  origin?: TournamentDraftOrigin;
}

const defaultPlayoffRound = (): PlayoffRoundDraft => ({
  winsRequired: 4,
  duelTemplateId: '',
  homeSequence: 'H-H-A-A-H-A-H',
  daysPerRound: 2,
  maxGamesPerDay: 4,
  readinessMinutes: 5,
  gameDurationMinutes: 20,
  plannedStartIntervalMinutes: 30,
  gameWindowMinutes: 60,
  gameBreakMinutes: 15,
  roundBreakMinutes: 0,
  firstGameNotBefore: '',
  scheduleDays: [],
  preserveLegacySchedule: false,
  scheduleTouched: false,
});

const defaultClassicPeriods = (): [ClassicPeriodDraft, ClassicPeriodDraft, ClassicPeriodDraft] => [
  { goalSpeed: 0.5, goalieSpeed: 0.6, playerSpeed: 0.75, puckSpeed: 0.85 },
  { goalSpeed: 0.5, goalieSpeed: 0.6, playerSpeed: 0.7, puckSpeed: 0.85 },
  { goalSpeed: 0.5, goalieSpeed: 0.6, playerSpeed: 0.65, puckSpeed: 0.85 },
];

const defaultDraft: TournamentDraft = {
  slug: '',
  title: '',
  description: DEFAULT_TOURNAMENT_DESCRIPTION,
  rulesText: DEFAULT_TOURNAMENT_RULES_TEXT,
  imageUrl: null,
  regularSource: 'head_to_head',
  registrationMode: 'open',
  visibility: 'public',
  participantLimit: 16,
  playoffSize: 8,
  entryFeeCoins: 0,
  minLevel: '',
  maxLevel: '',
  minGoals: 0,
  minExperience: 0,
  invitedUserIds: '',
  bannedUserIds: '',
  timezone: 'Europe/Moscow',
  registrationOpensAt: '',
  registrationClosesAt: '',
  startsAt: '',
  roundRobinCycles: 1,
  roundsPerDay: 1,
  firstRoundLocalTime: '19:00',
  fixtureWindowMinutes: 60,
  roundBreakMinutes: 15,
  dailyDays: 14,
  dailyMetric: 'goals_sum',
  bestDays: '',
  classicShotsPerPeriod: 30,
  classicPeriodMinutes: 3,
  classicBreakMinutes: 1,
  classicIncompletePolicy: 'completed_game',
  classicPeriods: defaultClassicPeriods(),
  regularDuelTemplateId: '',
  regulationWin: 3,
  overtimeWin: 2,
  overtimeLoss: 1,
  draw: 1,
  loss: 0,
  technicalLoss: 0,
  tieBreakCriteria: 'points,wins,goal_difference,goals_for',
  dailyPlacePoints: '',
  playoffRounds: Array.from({ length: 4 }, defaultPlayoffRound),
  regularRewards: '',
  playoffRewards: '',
  reminderMinutes: '30,5',
  deadlineLeadMinutes: 30,
  notificationOverrides: '',
};

function splitList(value: string, separator = ','): string[] {
  return value
    .split(separator)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function optionalNumber(value: string): number | null {
  return value.trim() === '' ? null : Number(value);
}

function optionalPositiveNumber(value: string): number | null {
  const parsed = optionalNumber(value);
  return parsed === null || parsed <= 0 ? null : parsed;
}

function editableNumber(value: string): NumericDraftValue {
  return value === '' ? '' : Number(value);
}

function draftNumber(value: NumericDraftValue): number {
  return value === '' ? 0 : value;
}

function requiredInteger(
  value: NumericDraftValue,
  label: string,
  min: number,
  max?: number,
): number {
  if (value === '') throw new Error(`Заполните поле «${label}».`);
  if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
    const range = max === undefined ? `не меньше ${min}` : `от ${min} до ${max}`;
    throw new Error(`Поле «${label}» должно быть целым числом ${range}.`);
  }
  return value;
}

function requiredNumber(value: NumericDraftValue, label: string, min: number, max: number): number {
  if (value === '') throw new Error(`Заполните поле «${label}».`);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Поле «${label}» должно быть числом от ${min} до ${max}.`);
  }
  return value;
}

type WallClockParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function timeZoneParts(date: Date, timezone: string): WallClockParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

function wallClockAsUtc(parts: WallClockParts): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function wallClockToIso(value: string, timezone: string): string {
  const parsed = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!parsed) throw new Error('Некорректные локальные дата и время');
  const desiredParts: WallClockParts = {
    year: Number(parsed[1]),
    month: Number(parsed[2]),
    day: Number(parsed[3]),
    hour: Number(parsed[4]),
    minute: Number(parsed[5]),
    second: 0,
  };
  const desired = wallClockAsUtc(desiredParts);
  let candidate = desired;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const observed = wallClockAsUtc(timeZoneParts(new Date(candidate), timezone));
    const correction = desired - observed;
    candidate += correction;
    if (correction === 0) break;
  }
  const resolved = new Date(candidate);
  if (wallClockAsUtc(timeZoneParts(resolved, timezone)) !== desired) {
    throw new Error(
      `Такого времени нет в часовом поясе «${tournamentTimezoneOptionLabel(timezone)}». Выберите другое время.`,
    );
  }
  return resolved.toISOString();
}

function dateOrNull(
  value: string,
  timezone: string,
  original?: { iso: string | null; timezone: string },
): string | null {
  if (value === '') return null;
  if (
    original?.iso &&
    original.timezone === timezone &&
    localDateTimeValue(original.iso, timezone) === value
  ) {
    return original.iso;
  }
  return wallClockToIso(value, timezone);
}

type RewardDraftRow = Record<'place' | 'experience' | 'coins' | 'stars', string>;

function rewardDraftRows(value: string): RewardDraftRow[] {
  return value
    .split(/\n|;/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [place = '', experience = '', coins = '', stars = ''] = line
        .split(',')
        .map((part) => part.trim());
      return { place, experience, coins, stars };
    });
}

function serializeRewardRows(rows: RewardDraftRow[]): string {
  return rows.map((row) => [row.place, row.experience, row.coins, row.stars].join(',')).join('\n');
}

function rewardValidationError(value: string, label = ''): string | null {
  const suffix = label ? ` ${label}` : '';
  for (const row of rewardDraftRows(value)) {
    if (row.place.trim() === '') return `Заполните место награды${suffix}.`;
    if ([row.experience, row.coins, row.stars].some((item) => item.trim() === '')) {
      return `Заполните все значения награды${suffix}.`;
    }
    const numbers = [row.place, row.experience, row.coins, row.stars].map(Number);
    if (
      !numbers.every(Number.isInteger) ||
      numbers[0]! <= 0 ||
      numbers.slice(1).some((item) => item < 0)
    ) {
      return `Награда${suffix} должна содержать целые неотрицательные значения и место от 1.`;
    }
  }
  return null;
}

function parseRewards(
  value: string,
): Array<{ place: number; experience: number; coins: number; stars: number }> {
  const error = rewardValidationError(value);
  if (error !== null) throw new Error(error);
  return rewardDraftRows(value).map((row) => ({
    place: Number(row.place),
    experience: Number(row.experience),
    coins: Number(row.coins),
    stars: Number(row.stars),
  }));
}

type NotificationOverrideDraft = Record<string, { title: string; body: string; url: string }>;

function decodeNotificationOverrides(value: string): NotificationOverrideDraft {
  if (value.trim() === '') return {};
  if (value.trimStart().startsWith('{')) {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Проверьте уведомления.');
    }
    return Object.fromEntries(
      Object.entries(parsed).map(([key, raw]) => {
        const item = objectValue(raw);
        return [
          key,
          {
            title: typeof item.title === 'string' ? item.title : '',
            body: typeof item.body === 'string' ? item.body : '',
            url: typeof item.url === 'string' ? item.url : '',
          },
        ];
      }),
    );
  }
  return Object.fromEntries(
    value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [key = '', title = '', body = '', url = ''] = line
          .split('|')
          .map((part) => part.trim());
        return [key, { title, body, url }];
      }),
  );
}

function parseNotificationOverrides(value: string): NotificationOverrideDraft {
  const overrides = decodeNotificationOverrides(value);
  for (const [key, item] of Object.entries(overrides)) {
    if (!key.startsWith('tournament.')) throw new Error('Выберите событие уведомления.');
    if (!item.title) throw new Error('Заполните заголовок уведомления.');
    if (!item.body) throw new Error('Заполните текст уведомления.');
  }
  return Object.fromEntries(
    Object.entries(overrides).map(([key, item]) => [
      key,
      { ...item, url: item.url || '/?view=amateur&section=tournaments' },
    ]),
  );
}

function notificationOverridesDraft(value: unknown): string {
  const overrides = objectValue(value);
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(overrides).map(([key, setting]) => {
        const override = objectValue(setting);
        return [
          key,
          {
            title: String(override.title ?? ''),
            body: String(override.body ?? ''),
            url: String(override.url ?? ''),
          },
        ];
      }),
    ),
  );
}

function playoffRoundCount(size: PlayoffSize): number {
  return Math.log2(size);
}

function freshDraft(): TournamentDraft {
  return {
    ...defaultDraft,
    playoffRounds: defaultDraft.playoffRounds.map((round) => ({
      ...round,
      scheduleDays: round.scheduleDays.map((day) => ({ ...day })),
    })),
    classicPeriods: defaultClassicPeriods(),
  };
}

function objectValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numberValue(value: unknown, fallback: NumericDraftValue): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback === '' ? 0 : fallback;
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function localDateTimeValue(value: string | null | undefined, timezone: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = timeZoneParts(date, timezone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

function localDateValue(value: string | null | undefined, timezone: string): string {
  return localDateTimeValue(value, timezone).slice(0, 10);
}

function rewardsDraft(value: unknown): string {
  return Array.isArray(value)
    ? value
        .map((entry) => {
          const reward = objectValue(entry);
          return [reward.place, reward.experience, reward.coins, reward.stars]
            .map((item) => numberValue(item, 0))
            .join(',');
        })
        .join('\n')
    : '';
}

function economyPresetDraft(
  preset: TournamentEconomyPreset,
): Pick<TournamentDraft, 'entryFeeCoins' | 'regularRewards' | 'playoffRewards'> {
  return {
    entryFeeCoins: preset.entryFeeCoins,
    regularRewards: rewardsDraft(preset.regularRewards),
    playoffRewards: rewardsDraft(preset.playoffRewards),
  };
}

function isEconomyPresetParticipantLimit(value: NumericDraftValue): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 10_000;
}

const UNSUPPORTED_REGULAR_SOURCE_NOTICE =
  'Этот турнир использует неподдерживаемый формат регулярного сезона и не может быть отредактирован.';

class UnsupportedRegularSourceError extends Error {
  constructor() {
    super(UNSUPPORTED_REGULAR_SOURCE_NOTICE);
  }
}

function editableRegularSource(
  tournament: AdminTournament,
  config: Record<string, unknown>,
): TournamentRegularSource {
  const regularSource = config.regularSource ?? tournament.regularSource;
  if (regularSource === 'head_to_head' || regularSource === 'classic') return regularSource;
  throw new UnsupportedRegularSourceError();
}

function draftFromTournament(tournament: AdminTournament): TournamentDraft {
  const next = freshDraft();
  const rules = objectValue(tournament.rules);
  const config = objectValue(rules.config);
  const eligibility = objectValue(rules.eligibility);
  const scoring = objectValue(rules.regularScoring);
  const rewards = objectValue(rules.stageRewards);
  const classicRules = objectValue(config.classicRules);
  const classicSpeedPresets = Array.isArray(classicRules.periodSpeedPresets)
    ? classicRules.periodSpeedPresets
    : [];
  const configuredRounds = Array.isArray(rules.playoffRounds) ? rules.playoffRounds : [];
  const playoffSizeValue = numberValue(config.playoffSize, next.playoffSize);
  const playoffSize = ([2, 4, 8, 16] as number[]).includes(playoffSizeValue)
    ? (playoffSizeValue as PlayoffSize)
    : next.playoffSize;
  const timezone = stringValue(config.timezone, next.timezone);
  return {
    ...next,
    slug: tournament.slug,
    title: tournament.title,
    description: tournament.description,
    rulesText: tournament.rulesText?.trim() || DEFAULT_TOURNAMENT_RULES_TEXT,
    imageUrl: tournament.imageUrl ?? null,
    regularSource: editableRegularSource(tournament, config),
    registrationMode:
      config.registrationMode === 'approval' || config.registrationMode === 'invite_only'
        ? config.registrationMode
        : 'open',
    visibility: config.visibility === 'hidden' ? 'hidden' : 'public',
    participantLimit: numberValue(config.participantLimit, next.participantLimit),
    playoffSize,
    entryFeeCoins: numberValue(config.entryFeeCoins, 0),
    minLevel: eligibility.minLevel === null ? '' : String(eligibility.minLevel ?? ''),
    maxLevel: eligibility.maxLevel === null ? '' : String(eligibility.maxLevel ?? ''),
    minGoals: numberValue(eligibility.minGoals, 0),
    minExperience: numberValue(eligibility.minExperience, 0),
    invitedUserIds: Array.isArray(eligibility.invitedUserIds)
      ? eligibility.invitedUserIds.map(String).join(',')
      : '',
    bannedUserIds: Array.isArray(eligibility.bannedUserIds)
      ? eligibility.bannedUserIds.map(String).join(',')
      : '',
    timezone,
    registrationOpensAt: localDateTimeValue(tournament.registrationOpensAt, timezone),
    registrationClosesAt: localDateTimeValue(tournament.registrationClosesAt, timezone),
    startsAt: localDateValue(tournament.startsAt, timezone),
    origin: {
      timezone,
      registrationOpensAt: tournament.registrationOpensAt ?? null,
      registrationClosesAt: tournament.registrationClosesAt ?? null,
      startsAt: tournament.startsAt ?? null,
    },
    roundRobinCycles: numberValue(config.roundRobinCycles, next.roundRobinCycles),
    roundsPerDay: numberValue(config.roundsPerDay, next.roundsPerDay),
    firstRoundLocalTime: stringValue(config.firstRoundLocalTime, next.firstRoundLocalTime),
    fixtureWindowMinutes:
      numberValue(config.fixtureWindowMs, draftNumber(next.fixtureWindowMinutes) * 60_000) / 60_000,
    roundBreakMinutes:
      numberValue(config.roundBreakMs, draftNumber(next.roundBreakMinutes) * 60_000) / 60_000,
    dailyDays: numberValue(config.dailyDays, next.dailyDays),
    dailyMetric:
      config.dailyMetric === 'accuracy_average' || config.dailyMetric === 'daily_place_points'
        ? config.dailyMetric
        : 'goals_sum',
    bestDays:
      config.bestDays === null || config.bestDays === undefined ? '' : String(config.bestDays),
    classicShotsPerPeriod: numberValue(classicRules.shotsPerPeriod, next.classicShotsPerPeriod),
    classicPeriodMinutes:
      numberValue(classicRules.periodDurationMs, draftNumber(next.classicPeriodMinutes) * 60_000) /
      60_000,
    classicBreakMinutes:
      numberValue(classicRules.breakDurationMs, draftNumber(next.classicBreakMinutes) * 60_000) /
      60_000,
    classicIncompletePolicy:
      classicRules.incompleteResultPolicy === 'all_shots' ||
      classicRules.incompleteResultPolicy === 'completed_periods'
        ? classicRules.incompleteResultPolicy
        : 'completed_game',
    classicPeriods: next.classicPeriods.map((fallback, index) => {
      const preset = objectValue(
        classicSpeedPresets.find((candidate) => objectValue(candidate).periodNumber === index + 1),
      );
      return {
        goalSpeed: numberValue(preset.goalFrequency, fallback.goalSpeed),
        goalieSpeed: numberValue(preset.goalieFrequency, fallback.goalieSpeed),
        playerSpeed: numberValue(preset.shooterFrequency, fallback.playerSpeed),
        puckSpeed: numberValue(preset.puckSpeedPerMs, fallback.puckSpeed),
      };
    }) as [ClassicPeriodDraft, ClassicPeriodDraft, ClassicPeriodDraft],
    regularDuelTemplateId: stringValue(rules.regularDuelTemplateId),
    regulationWin: numberValue(scoring.regulationWin, next.regulationWin),
    overtimeWin: numberValue(scoring.overtimeWin, next.overtimeWin),
    overtimeLoss: numberValue(scoring.overtimeLoss, next.overtimeLoss),
    draw: numberValue(scoring.draw, next.draw),
    loss: numberValue(scoring.loss, next.loss),
    technicalLoss: numberValue(scoring.technicalLoss, next.technicalLoss),
    tieBreakCriteria: Array.isArray(rules.tieBreakCriteria)
      ? rules.tieBreakCriteria.map(String).join(',')
      : next.tieBreakCriteria,
    dailyPlacePoints: Array.isArray(rules.dailyPlacePoints)
      ? rules.dailyPlacePoints.map(String).join(',')
      : '',
    playoffRounds: next.playoffRounds.map((fallback, index) => {
      const configured = objectValue(
        configuredRounds.find((entry) => objectValue(entry).roundNumber === index + 1),
      );
      const scheduleDays = Array.isArray(configured.scheduleDays)
        ? configured.scheduleDays.map(objectValue)
        : [];
      const firstScheduleDay = scheduleDays[0];
      const firstGameStartsAt =
        typeof configured.firstGameStartsAt === 'string'
          ? localDateTimeValue(configured.firstGameStartsAt, timezone)
          : typeof firstScheduleDay?.localDate === 'string' &&
              typeof firstScheduleDay.firstWaveLocalTime === 'string'
            ? `${firstScheduleDay.localDate}T${firstScheduleDay.firstWaveLocalTime}`
            : '';
      const winsRequired = numberValue(configured.winsRequired, fallback.winsRequired);
      const totalGames = Math.max(1, winsRequired * 2 - 1);
      const scheduleDayDrafts: PlayoffScheduleDayDraft[] = scheduleDays.map((day) => ({
        pairStartTimes: Object.fromEntries(
          Object.entries(objectValue(day.pairStartTimes)).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        ),
        localDate: stringValue(day.localDate),
        firstWaveLocalTime: stringValue(day.firstWaveLocalTime),
        maxResultGames: numberValue(day.maxResultGames, 1),
      }));
      if (scheduleDayDrafts.length === 0 && firstGameStartsAt !== '') {
        const legacyStart = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(firstGameStartsAt);
        if (legacyStart !== null) {
          scheduleDayDrafts.push({
            localDate: legacyStart[1]!,
            firstWaveLocalTime: legacyStart[2]!,
            maxResultGames: totalGames,
          });
        }
      }
      return {
        winsRequired,
        duelTemplateId: stringValue(configured.duelTemplateId),
        homeSequence: Array.isArray(configured.homeSequence)
          ? configured.homeSequence.map(String).join('-')
          : fallback.homeSequence,
        gameWindowMinutes:
          numberValue(configured.gameWindowMs, draftNumber(fallback.gameWindowMinutes) * 60_000) /
          60_000,
        gameBreakMinutes:
          numberValue(configured.gameBreakMs, draftNumber(fallback.gameBreakMinutes) * 60_000) /
          60_000,
        roundBreakMinutes:
          numberValue(configured.roundBreakMs, draftNumber(fallback.roundBreakMinutes) * 60_000) /
          60_000,
        daysPerRound:
          scheduleDays.length || Math.min(draftNumber(fallback.daysPerRound), totalGames),
        maxGamesPerDay:
          scheduleDays.length === 0
            ? Math.min(draftNumber(fallback.maxGamesPerDay), totalGames)
            : scheduleDays.reduce(
                (maximum, day) => Math.max(maximum, numberValue(day.maxResultGames, 0)),
                0,
              ),
        readinessMinutes: numberValue(configured.readinessMinutes, fallback.readinessMinutes),
        gameDurationMinutes: numberValue(
          configured.gameDurationMinutes,
          fallback.gameDurationMinutes,
        ),
        plannedStartIntervalMinutes: numberValue(
          configured.plannedStartIntervalMinutes,
          fallback.plannedStartIntervalMinutes,
        ),
        firstGameNotBefore: firstGameStartsAt,
        scheduleDays: scheduleDayDrafts,
        preserveLegacySchedule: scheduleDays.length === 0,
        scheduleTouched: false,
      };
    }),
    regularRewards: rewardsDraft(rewards.regular),
    playoffRewards: rewardsDraft(rewards.playoff),
    reminderMinutes: Array.isArray(rules.notificationReminderOffsetsMs)
      ? rules.notificationReminderOffsetsMs.map((value) => numberValue(value, 0) / 60_000).join(',')
      : next.reminderMinutes,
    deadlineLeadMinutes:
      numberValue(
        rules.notificationDeadlineLeadMs,
        draftNumber(next.deadlineLeadMinutes) * 60_000,
      ) / 60_000,
    notificationOverrides: notificationOverridesDraft(rules.notificationOverrides),
  };
}

function serializeDraft(draft: TournamentDraft): Record<string, unknown> {
  const participantLimit = requiredInteger(
    draft.participantLimit,
    'Лимит участников',
    2,
    draft.regularSource === 'head_to_head' ? 64 : 10_000,
  );
  const entryFeeCoins = requiredInteger(draft.entryFeeCoins, 'Вступительный взнос, монеты', 0);
  const minGoals = requiredInteger(draft.minGoals, 'Минимум голов', 0);
  const minExperience = requiredInteger(draft.minExperience, 'Минимум опыта', 0);
  const deadlineLeadMinutes = requiredInteger(
    draft.deadlineLeadMinutes,
    'Напоминание о дедлайне, минуты',
    0,
    1_440,
  );
  const roundRobinCycles =
    draft.regularSource === 'head_to_head'
      ? requiredInteger(draft.roundRobinCycles, 'Количество кругов', 1, 20)
      : null;
  const roundsPerDay =
    draft.regularSource === 'head_to_head'
      ? requiredInteger(draft.roundsPerDay, 'Туров в день', 1, 24)
      : null;
  const fixtureWindowMinutes =
    draft.regularSource === 'head_to_head'
      ? requiredInteger(draft.fixtureWindowMinutes, 'Окно игры, минуты', 1, 1_440)
      : null;
  const roundBreakMinutes =
    draft.regularSource === 'head_to_head'
      ? requiredInteger(draft.roundBreakMinutes, 'Пауза между турами, минуты', 0, 1_440)
      : null;
  const dailyDays =
    draft.regularSource === 'classic'
      ? requiredInteger(draft.dailyDays, 'Дней регулярки', 1, 366)
      : null;
  const classicRules =
    draft.regularSource === 'classic'
      ? {
          goalieId: 'rookie',
          shotsPerPeriod: requiredInteger(draft.classicShotsPerPeriod, 'Бросков в периоде', 1, 100),
          periodDurationMs:
            requiredInteger(draft.classicPeriodMinutes, 'Длительность периода, минуты', 1, 180) *
            60_000,
          breakDurationMs:
            requiredInteger(draft.classicBreakMinutes, 'Длительность перерыва, минуты', 0, 180) *
            60_000,
          incompleteResultPolicy: draft.classicIncompletePolicy,
          periodSpeedPresets: draft.classicPeriods.map((period, index) => ({
            periodNumber: index + 1,
            goalFrequency: requiredNumber(
              period.goalSpeed,
              `${index + 1}-й период: ворота`,
              0.1,
              3,
            ),
            goalieFrequency: requiredNumber(
              period.goalieSpeed,
              `${index + 1}-й период: вратарь`,
              0.1,
              3,
            ),
            shooterFrequency: requiredNumber(
              period.playerSpeed,
              `${index + 1}-й период: игрок`,
              0.1,
              3,
            ),
            puckSpeedPerMs: requiredNumber(
              period.puckSpeed,
              `${index + 1}-й период: шайба`,
              0.2,
              5,
            ),
          })),
        }
      : null;
  const regularScoring = {
    regulationWin: requiredInteger(draft.regulationWin, 'Очки: победа в основное время', 0),
    overtimeWin: requiredInteger(draft.overtimeWin, 'Очки: победа в овертайме', 0),
    overtimeLoss: requiredInteger(draft.overtimeLoss, 'Очки: поражение в овертайме', 0),
    draw: requiredInteger(draft.draw, 'Очки: ничья', 0),
    loss: requiredInteger(draft.loss, 'Очки: обычное поражение', 0),
    technicalLoss: requiredInteger(draft.technicalLoss, 'Очки: техническое поражение', 0),
  };
  const configuredPlayoffRounds = draft.playoffRounds
    .slice(0, playoffRoundCount(draft.playoffSize))
    .map((round, index) => {
      const prefix = `Раунд ${index + 1}`;
      const winsRequired = requiredInteger(round.winsRequired, `${prefix}: побед для серии`, 1, 20);
      const gameDurationMinutes = requiredInteger(
        round.gameDurationMinutes,
        `${prefix}: длительность игры, минуты`,
        1,
        1_440,
      );
      const plannedStartIntervalMinutes = requiredInteger(
        round.plannedStartIntervalMinutes,
        `${prefix}: интервал стартов, минуты`,
        1,
        1_440,
      );
      if (plannedStartIntervalMinutes < gameDurationMinutes) {
        throw new Error(`${prefix}: интервал стартов не может быть короче длительности игры`);
      }
      return {
        roundNumber: index + 1,
        winsRequired,
        homeSequence: normalizedHomeSequence(round.homeSequence, winsRequired),
        duelTemplateId: round.duelTemplateId || null,
        gameWindowMs:
          requiredInteger(round.gameWindowMinutes, `${prefix}: окно игры, минуты`, 1) * 60_000,
        gameBreakMs:
          requiredInteger(round.gameBreakMinutes, `${prefix}: пауза между играми, минуты`, 0) *
          60_000,
        roundBreakMs:
          round.preserveLegacySchedule === true && round.scheduleTouched !== true
            ? requiredInteger(round.roundBreakMinutes, `${prefix}: пауза после раунда, минуты`, 0) *
              60_000
            : 0,
        firstGameStartsAt: dateOrNull(round.firstGameNotBefore, draft.timezone),
        readinessMinutes: requiredInteger(
          round.readinessMinutes,
          `${prefix}: минут на готовность`,
          1,
          120,
        ),
        gameDurationMinutes,
        plannedStartIntervalMinutes,
        scheduleDays:
          round.preserveLegacySchedule === true && round.scheduleTouched !== true
            ? undefined
            : round.scheduleDays.length > 0
              ? serializePlayoffScheduleDays(round.scheduleDays, winsRequired, prefix)
              : playoffScheduleDays(round, winsRequired, prefix),
      };
    });
  return {
    title: draft.title,
    description: draft.description,
    rulesText: draft.rulesText,
    imageUrl: draft.imageUrl,
    startsAt: dateOrNull(
      draft.startsAt === ''
        ? ''
        : `${draft.startsAt}T${draft.regularSource === 'head_to_head' ? draft.firstRoundLocalTime : '00:00'}`,
      draft.timezone,
      draft.origin && { iso: draft.origin.startsAt, timezone: draft.origin.timezone },
    ),
    registrationOpensAt: dateOrNull(
      draft.registrationOpensAt,
      draft.timezone,
      draft.origin && { iso: draft.origin.registrationOpensAt, timezone: draft.origin.timezone },
    ),
    registrationClosesAt: dateOrNull(
      draft.registrationClosesAt,
      draft.timezone,
      draft.origin && { iso: draft.origin.registrationClosesAt, timezone: draft.origin.timezone },
    ),
    rules: {
      config:
        draft.regularSource === 'head_to_head'
          ? {
              regularSource: 'head_to_head',
              participantLimit,
              playoffSize: draft.playoffSize,
              timezone: draft.timezone,
              registrationMode: draft.registrationMode,
              visibility: draft.visibility,
              entryFeeCoins,
              roundRobinCycles,
              roundsPerDay,
              firstRoundLocalTime: draft.firstRoundLocalTime,
              fixtureWindowMs: fixtureWindowMinutes! * 60_000,
              roundBreakMs: roundBreakMinutes! * 60_000,
              dailyDays: null,
              dailyMetric: null,
              bestDays: null,
            }
          : {
              regularSource: 'classic',
              participantLimit,
              playoffSize: draft.playoffSize,
              timezone: draft.timezone,
              registrationMode: draft.registrationMode,
              visibility: draft.visibility,
              entryFeeCoins,
              roundRobinCycles: null,
              roundsPerDay: null,
              firstRoundLocalTime: null,
              fixtureWindowMs: null,
              roundBreakMs: null,
              dailyDays,
              dailyMetric: draft.dailyMetric,
              bestDays: optionalNumber(draft.bestDays),
              ...(classicRules === null ? {} : { classicRules }),
            },
      eligibility: {
        minLevel: optionalPositiveNumber(draft.minLevel),
        maxLevel: optionalPositiveNumber(draft.maxLevel),
        minGoals,
        minExperience,
        invitedUserIds: splitList(draft.invitedUserIds),
        bannedUserIds: splitList(draft.bannedUserIds),
      },
      regularDuelTemplateId: draft.regularDuelTemplateId || null,
      regularScoring,
      tieBreakCriteria: splitList(draft.tieBreakCriteria),
      dailyPlacePoints: splitList(draft.dailyPlacePoints).map(Number).filter(Number.isFinite),
      playoffRounds: configuredPlayoffRounds,
      stageRewards: {
        regular: parseRewards(draft.regularRewards),
        playoff: parseRewards(draft.playoffRewards),
      },
      notificationReminderOffsetsMs: splitList(draft.reminderMinutes)
        .map(Number)
        .filter((minutes) => Number.isInteger(minutes) && minutes >= 0 && minutes <= 1_440)
        .map((minutes) => minutes * 60_000),
      notificationDeadlineLeadMs: deadlineLeadMinutes * 60_000,
      notificationOverrides: parseNotificationOverrides(draft.notificationOverrides),
    },
  };
}

const tieBreakLabels: Record<string, string> = {
  points: 'Очки',
  wins: 'Победы',
  goal_difference: 'Разница голов',
  goals_for: 'Забитые голы',
};

function TieBreakEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const criteria = splitList(value).filter((criterion) => tieBreakLabels[criterion]);
  const move = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= criteria.length) return;
    const next = [...criteria];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next.join(','));
  };
  return (
    <fieldset className="tournament-ordered-list">
      <legend>Критерии равенства</legend>
      <div className="tournament-ordered-list__hint">Применяются сверху вниз</div>
      {criteria.map((criterion, index) => (
        <div key={criterion} className="tournament-ordered-list__row">
          <strong>
            {index + 1}. {tieBreakLabels[criterion]}
          </strong>
          <div>
            <button
              type="button"
              className="admin-compact-btn"
              aria-label={`Поднять ${tieBreakLabels[criterion]}`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              Выше
            </button>
            <button
              type="button"
              className="admin-compact-btn"
              aria-label={`Опустить ${tieBreakLabels[criterion]}`}
              disabled={index === criteria.length - 1}
              onClick={() => move(index, 1)}
            >
              Ниже
            </button>
          </div>
        </div>
      ))}
    </fieldset>
  );
}

function normalizedHomeSequence(value: string, winsRequired: number): Array<'H' | 'A'> {
  const desired = Math.max(1, winsRequired * 2 - 1);
  const configured = splitList(value, '-').map((side) => (side === 'A' ? 'A' : 'H'));
  return Array.from(
    { length: desired },
    (_, index) => configured[index] ?? (index % 2 ? 'A' : 'H'),
  );
}

function addDateOnlyDays(localDate: string, days: number): string {
  const [year, month, day] = localDate.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day! + days));
  return date.toISOString().slice(0, 10);
}

function serializePlayoffScheduleDays(
  days: PlayoffScheduleDayDraft[],
  winsRequired: number,
  prefix: string,
): Array<{
  localDate: string;
  firstWaveLocalTime: string;
  maxResultGames: number;
  pairStartTimes?: Record<string, string>;
}> {
  const serialized = days.map((day, index) => {
    const dayPrefix = `${prefix}, день ${index + 1}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day.localDate)) {
      throw new Error(`${dayPrefix}: укажите дату`);
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.firstWaveLocalTime)) {
      throw new Error(`${dayPrefix}: укажите время начала`);
    }
    if (index > 0 && day.localDate <= days[index - 1]!.localDate) {
      throw new Error(`${prefix}: даты дней должны идти по возрастанию`);
    }
    return {
      ...(Object.keys(day.pairStartTimes ?? {}).length === 0
        ? {}
        : { pairStartTimes: day.pairStartTimes }),
      localDate: day.localDate,
      firstWaveLocalTime: day.firstWaveLocalTime,
      maxResultGames: requiredInteger(
        day.maxResultGames,
        `${dayPrefix}: количество игр`,
        1,
        winsRequired * 2 - 1,
      ),
    };
  });
  const expectedGames = winsRequired * 2 - 1;
  const scheduledGames = serialized.reduce((total, day) => total + day.maxResultGames, 0);
  if (scheduledGames !== expectedGames) {
    throw new Error(`${prefix}: распределите ровно ${expectedGames} игр по дням`);
  }
  return serialized;
}

function playoffScheduleDays(
  round: PlayoffRoundDraft,
  winsRequired: number,
  prefix: string,
): Array<{ localDate: string; firstWaveLocalTime: string; maxResultGames: number }> | null {
  if (round.firstGameNotBefore === '') return null;
  const start = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(round.firstGameNotBefore);
  if (start === null) throw new Error(`${prefix}: укажите дату и время первой игры`);
  const totalGames = winsRequired * 2 - 1;
  const daysPerRound = requiredInteger(
    round.daysPerRound,
    `${prefix}: дней на раунд`,
    1,
    totalGames,
  );
  const maxGamesPerDay = requiredInteger(
    round.maxGamesPerDay,
    `${prefix}: максимум игр в день`,
    1,
    totalGames,
  );
  if (daysPerRound * maxGamesPerDay < totalGames) {
    throw new Error(`${prefix}: выбранных дней не хватит для всех игр серии`);
  }
  let remaining = totalGames;
  return Array.from({ length: daysPerRound }, (_, index) => {
    const daysAfter = daysPerRound - index - 1;
    const maxResultGames = Math.min(maxGamesPerDay, remaining - daysAfter);
    remaining -= maxResultGames;
    return {
      localDate: addDateOnlyDays(start[1]!, index),
      firstWaveLocalTime: start[2]!,
      maxResultGames,
    };
  });
}

function HomeSequenceEditor({
  roundNumber,
  winsRequired,
  value,
  onChange,
}: {
  roundNumber: number;
  winsRequired: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const sequence = normalizedHomeSequence(value, winsRequired);
  return (
    <fieldset className="tournament-home-sequence">
      <legend>{`Раунд ${roundNumber}: порядок площадок`}</legend>
      <TournamentAdminGroupHelp>
        Нажмите на игру, чтобы переключить площадку. «Дом» использует арену игрока с более высоким
        посевом.
      </TournamentAdminGroupHelp>
      <div>
        {sequence.map((side, index) => (
          <button
            key={index}
            type="button"
            className={side === 'H' ? 'chip chip--active' : 'chip'}
            aria-label={`Раунд ${roundNumber}, игра ${index + 1}: ${side === 'H' ? 'Дома' : 'В гостях'}`}
            onClick={() => {
              const next = [...sequence];
              next[index] = side === 'H' ? 'A' : 'H';
              onChange(next.join('-'));
            }}
          >
            {index + 1}. {side === 'H' ? 'Дом' : 'Гости'}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function PlayoffScheduleDaysEditor(props: {
  roundNumber: number;
  winsRequired: number;
  playoffSize: number;
  days: PlayoffScheduleDayDraft[];
  onChange: (dayIndex: number, patch: Partial<PlayoffScheduleDayDraft>) => void;
  onAdd: () => void;
  onRemove: (dayIndex: number) => void;
}) {
  const maximumGames = props.winsRequired * 2 - 1;
  return (
    <section className="tournament-playoff-days" aria-label={`Дни раунда ${props.roundNumber}`}>
      <div className="tournament-playoff-days__header">
        <strong>Дни раунда</strong>
        <span>Максимум игр в серии — {maximumGames}</span>
      </div>
      <div className="tournament-playoff-days__list">
        {props.days.map((day, dayIndex) => (
          <div className="tournament-playoff-day" key={dayIndex}>
            <div className="tournament-playoff-day__title">
              <strong>День {dayIndex + 1}</strong>
              {props.days.length > 1 && (
                <button
                  type="button"
                  className="admin-compact-btn"
                  aria-label={`Удалить день ${dayIndex + 1} из раунда ${props.roundNumber}`}
                  onClick={() => props.onRemove(dayIndex)}
                >
                  Удалить
                </button>
              )}
            </div>
            <TournamentAdminField
              label="Дата"
              help="Дата игр по часовому поясу турнира. Сегодняшнюю дату можно выбрать, если время первой игры ещё не наступило."
            >
              <input
                aria-label={`Раунд ${props.roundNumber}, день ${dayIndex + 1}: дата`}
                type="date"
                value={day.localDate}
                onChange={(event) => props.onChange(dayIndex, { localDate: event.target.value })}
              />
            </TournamentAdminField>
            <TournamentAdminField
              label="Начало первой игры"
              help="Следующие игры дня начнутся с настроенным интервалом."
            >
              <input
                aria-label={`Раунд ${props.roundNumber}, день ${dayIndex + 1}: время начала`}
                type="time"
                value={day.firstWaveLocalTime}
                onChange={(event) =>
                  props.onChange(dayIndex, { firstWaveLocalTime: event.target.value })
                }
              />
            </TournamentAdminField>
            <TournamentAdminField
              label="Количество игр"
              help="Максимальное число игр серии в этот день."
            >
              <input
                aria-label={`Раунд ${props.roundNumber}, день ${dayIndex + 1}: количество игр`}
                type="number"
                min="1"
                max={maximumGames}
                value={day.maxResultGames}
                onChange={(event) =>
                  props.onChange(dayIndex, { maxResultGames: editableNumber(event.target.value) })
                }
              />
            </TournamentAdminField>
            <div>
              <strong>Начало дневной нормы для серий</strong>
              <p>
                Пустое поле использует общее время раунда. В скобках указаны места в регулярке или
                серии, из которых определятся участники.
              </p>
              {[
                ...Array.from({ length: props.playoffSize / 2 ** props.roundNumber }, (_, i) => ({
                  key: `R${props.roundNumber}S${i + 1}`,
                  label: playoffSeriesLabel(props.playoffSize, props.roundNumber, i + 1),
                })),
                ...(props.playoffSize >= 4 && props.roundNumber === Math.log2(props.playoffSize)
                  ? [{ key: 'BRONZE', label: 'За третье место (проигравшие полуфиналов)' }]
                  : []),
              ].map((slot) => (
                <TournamentAdminField
                  key={slot.key}
                  label={slot.label}
                  help="Время по часовому поясу турнира. Пустое поле использует время раунда."
                >
                  <input
                    type="time"
                    aria-label={`Раунд ${props.roundNumber}, день ${dayIndex + 1}: ${slot.label}`}
                    value={day.pairStartTimes?.[slot.key] ?? ''}
                    onChange={(event) => {
                      const times = { ...day.pairStartTimes };
                      if (event.target.value) times[slot.key] = event.target.value;
                      else delete times[slot.key];
                      props.onChange(dayIndex, { pairStartTimes: times });
                    }}
                  />
                </TournamentAdminField>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="admin-compact-btn admin-compact-btn--primary tournament-playoff-days__add"
        aria-label={`Добавить день в раунд ${props.roundNumber}`}
        disabled={props.days.length >= maximumGames}
        onClick={props.onAdd}
      >
        Добавить день
      </button>
    </section>
  );
}

function DailyPlacePointsEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const points = splitList(value).map(Number).filter(Number.isFinite);
  return (
    <fieldset className="tournament-structured-editor">
      <legend>Очки за места дня</legend>
      <TournamentAdminGroupHelp>
        Применяется только для метрики «Очки за место». Ничья делит среднее очков занятых позиций.
      </TournamentAdminGroupHelp>
      {points.map((pointsValue, index) => (
        <div className="tournament-table-row" key={index}>
          <span>{index + 1} место</span>
          <input
            aria-label={`Очки за ${index + 1} место`}
            type="number"
            min="0"
            value={pointsValue}
            onChange={(event) => {
              const next = [...points];
              next[index] = Number(event.target.value);
              onChange(next.join(','));
            }}
          />
          <button
            type="button"
            className="admin-compact-btn"
            aria-label={`Удалить ${index + 1} место`}
            onClick={() => onChange(points.filter((_, itemIndex) => itemIndex !== index).join(','))}
          >
            Удалить
          </button>
        </div>
      ))}
      <button
        type="button"
        className="admin-compact-btn"
        onClick={() => onChange([...points, 0].join(','))}
      >
        Добавить место
      </button>
    </fieldset>
  );
}

function DraftFund({ draft }: { draft: TournamentDraft }) {
  const { participantLimit, entryFeeCoins, regularRewards, playoffRewards } = draft;
  if (
    participantLimit === '' ||
    entryFeeCoins === '' ||
    !Number.isInteger(participantLimit) ||
    !Number.isInteger(entryFeeCoins) ||
    participantLimit < 2 ||
    entryFeeCoins < 0 ||
    rewardValidationError(regularRewards) ||
    rewardValidationError(playoffRewards)
  )
    return null;
  const rewards = [...parseRewards(regularRewards), ...parseRewards(playoffRewards)];
  const coins = rewards.reduce((sum, reward) => sum + reward.coins, 0);
  const stars = rewards.reduce((sum, reward) => sum + reward.stars, 0);
  return (
    <div className="tournament-admin-note tour-import">
      <strong>Фонд черновика</strong>
      <span>
        {coins.toLocaleString('ru-RU')} монет и {stars.toLocaleString('ru-RU')} ★
      </span>
      <FundingSummary limit={participantLimit} fee={entryFeeCoins} coins={coins} stars={stars} />
    </div>
  );
}

function RewardsEditor({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const rewards = rewardDraftRows(value);
  const update = (
    index: number,
    field: 'place' | 'experience' | 'coins' | 'stars',
    fieldValue: string,
  ) => {
    const next = rewards.map((reward, rewardIndex) =>
      rewardIndex === index ? { ...reward, [field]: fieldValue } : reward,
    );
    onChange(serializeRewardRows(next));
  };
  const validationError = rewardValidationError(value, label);
  return (
    <fieldset className="tournament-structured-editor">
      <legend>Награды {label}</legend>
      <TournamentAdminGroupHelp>
        Укажите итоговое место и точное количество опыта, монет и звёзд. Пустая таблица означает
        отсутствие наград.
      </TournamentAdminGroupHelp>
      <div className="tournament-table-head">
        <span>Место</span>
        <span>Опыт</span>
        <span>Монеты</span>
        <span>Звёзды</span>
        <span />
      </div>
      {rewards.map((reward, index) => (
        <div className="tournament-table-row tournament-table-row--rewards" key={index}>
          {(['place', 'experience', 'coins', 'stars'] as const).map((field) => (
            <input
              key={field}
              type="number"
              min={field === 'place' ? 1 : 0}
              value={reward[field]}
              aria-label={`${field === 'place' ? 'Место' : field === 'experience' ? 'Опыт' : field === 'coins' ? 'Монеты' : 'Звёзды'} награды ${label} ${index + 1}`}
              onChange={(event) => update(index, field, event.target.value)}
            />
          ))}
          <button
            type="button"
            className="admin-compact-btn"
            aria-label={`Удалить награду ${label} ${index + 1}`}
            onClick={() =>
              onChange(
                serializeRewardRows(rewards.filter((_, rewardIndex) => rewardIndex !== index)),
              )
            }
          >
            Удалить
          </button>
        </div>
      ))}
      {validationError !== null && <div role="alert">{validationError}</div>}
      <button
        type="button"
        className="admin-compact-btn"
        onClick={() =>
          onChange(
            serializeRewardRows([
              ...rewards,
              { place: String(rewards.length + 1), experience: '0', coins: '0', stars: '0' },
            ]),
          )
        }
      >
        Добавить награду {label}
      </button>
    </fieldset>
  );
}

const notificationEvents = [
  ['tournament.application_approved', 'Заявка подтверждена'],
  ['tournament.schedule_published', 'Календарь опубликован'],
  ['tournament.fixture_opened', 'Окно игры открыто'],
  ['tournament.live_soon', 'Скоро начало игры'],
  ['tournament.deadline', 'Срок игры заканчивается'],
  ['tournament.result_ready', 'Результат'],
  ['tournament.rescheduled', 'Перенос'],
  ['tournament.playoff_started', 'Плей-офф'],
  ['tournament.next_series_game', 'Следующая игра серии'],
  ['tournament.completed', 'Итог турнира'],
] as const;

function NotificationEditor({
  reminders,
  overrides,
  onRemindersChange,
  onOverridesChange,
}: {
  reminders: string;
  overrides: string;
  onRemindersChange: (value: string) => void;
  onOverridesChange: (value: string) => void;
}) {
  const [eventToAdd, setEventToAdd] = useState('');
  const reminderValues = splitList(reminders).map(Number).filter(Number.isFinite);
  let parsed: NotificationOverrideDraft = {};
  let validationError: string | null = null;
  try {
    parsed = decodeNotificationOverrides(overrides);
    parseNotificationOverrides(overrides);
  } catch (error) {
    validationError = error instanceof Error ? error.message : 'Проверьте уведомления.';
  }
  const selected = Object.keys(parsed);
  const serialize = (next: NotificationOverrideDraft) => JSON.stringify(next);
  return (
    <>
      <fieldset className="tournament-structured-editor">
        <legend>Напоминания до старта</legend>
        <TournamentAdminGroupHelp>
          Можно заранее напомнить игрокам о начале игры. Каждое время создаёт отдельное уведомление
          на телефон.
        </TournamentAdminGroupHelp>
        {reminderValues.map((minutes, index) => (
          <div className="tournament-table-row" key={index}>
            <input
              type="number"
              min="0"
              max="1440"
              aria-label={`Напоминание ${index + 1}, минуты`}
              value={minutes}
              onChange={(event) => {
                const next = [...reminderValues];
                next[index] = Number(event.target.value);
                onRemindersChange(next.join(','));
              }}
            />
            <span>минут</span>
            <button
              type="button"
              className="admin-compact-btn"
              onClick={() =>
                onRemindersChange(
                  reminderValues.filter((_, itemIndex) => itemIndex !== index).join(','),
                )
              }
            >
              Удалить
            </button>
          </div>
        ))}
        <button
          type="button"
          className="admin-compact-btn"
          onClick={() => onRemindersChange([...reminderValues, 15].join(','))}
        >
          Добавить напоминание
        </button>
      </fieldset>
      <fieldset className="tournament-structured-editor">
        <legend>Уведомления</legend>
        <TournamentAdminGroupHelp>
          Настройте собственный текст только для событий, где глобального шаблона недостаточно.
        </TournamentAdminGroupHelp>
        {selected.map((key) => {
          const item = parsed[key]!;
          return (
            <div className="tournament-notification-card" key={key}>
              <strong>{notificationEvents.find(([event]) => event === key)?.[1] ?? key}</strong>
              <TournamentAdminField
                label="Заголовок"
                help="Короткая строка, которую игрок увидит первой."
              >
                <input
                  aria-label={`${notificationEvents.find(([event]) => event === key)?.[1] ?? key}: заголовок`}
                  value={item.title}
                  onChange={(event) =>
                    onOverridesChange(
                      serialize({ ...parsed, [key]: { ...item, title: event.target.value } }),
                    )
                  }
                />
              </TournamentAdminField>
              <TournamentAdminField
                label="Текст"
                help="Основное сообщение; можно использовать переменные турнира."
              >
                <textarea
                  aria-label={`${notificationEvents.find(([event]) => event === key)?.[1] ?? key}: текст`}
                  className="tournament-admin-textarea tournament-admin-textarea--compact"
                  value={item.body}
                  onChange={(event) =>
                    onOverridesChange(
                      serialize({ ...parsed, [key]: { ...item, body: event.target.value } }),
                    )
                  }
                />
              </TournamentAdminField>
              <TournamentAdminField
                label="Ссылка"
                help="Экран, который откроется после нажатия на уведомление."
              >
                <input
                  aria-label={`${notificationEvents.find(([event]) => event === key)?.[1] ?? key}: ссылка`}
                  value={item.url}
                  onChange={(event) =>
                    onOverridesChange(
                      serialize({ ...parsed, [key]: { ...item, url: event.target.value } }),
                    )
                  }
                />
              </TournamentAdminField>
              <button
                type="button"
                className="admin-compact-btn"
                onClick={() => {
                  const next = { ...parsed };
                  delete next[key];
                  onOverridesChange(serialize(next));
                }}
              >
                Удалить настройку
              </button>
            </div>
          );
        })}
        {validationError !== null && <div role="alert">{validationError}</div>}
        <TournamentAdminField
          label="Событие"
          help="Выберите событие, для которого нужен отдельный текст уведомления."
        >
          <GlassSelect
            ariaLabel="Событие уведомления"
            value={eventToAdd}
            options={[
              { value: '', label: 'Выберите событие' },
              ...notificationEvents
                .filter(([key]) => !selected.includes(key))
                .map(([value, label]) => ({ value, label })),
            ]}
            onChange={setEventToAdd}
          />
        </TournamentAdminField>
        <button
          type="button"
          className="admin-compact-btn"
          disabled={!eventToAdd}
          onClick={() => {
            const key = eventToAdd;
            if (key)
              onOverridesChange(
                serialize({
                  ...parsed,
                  [key]: {
                    title: 'Турнир',
                    body: 'Новое событие турнира',
                    url: '/?view=amateur&section=tournaments',
                  },
                }),
              );
            setEventToAdd('');
          }}
        >
          Настроить событие
        </button>
      </fieldset>
    </>
  );
}

function TournamentPlayerPicker({
  kind,
  value,
  excludedValue,
  onChange,
}: {
  kind: 'invited' | 'banned';
  value: string;
  excludedValue: string;
  onChange: (value: string) => void;
}): JSX.Element {
  const [search, setSearch] = useState('');
  const selectedIds = splitList(value);
  const excludedIds = new Set(splitList(excludedValue));
  const users = useQuery({
    queryKey: ['admin', 'tournament-user-picker', search],
    queryFn: () => fetchAdminTournamentUsers(search),
    enabled: search.trim().length >= 2,
  });
  const selectedUsers = useQuery({
    queryKey: ['admin', 'tournament-selected-users', selectedIds],
    queryFn: async () => {
      const results = await Promise.all(
        selectedIds.map((userId) => fetchAdminTournamentUsers(userId)),
      );
      return results
        .flatMap((result) => result.users)
        .filter(
          (user, index, all) =>
            selectedIds.includes(user.id) &&
            all.findIndex((candidate) => candidate.id === user.id) === index,
        );
    },
    enabled: selectedIds.length > 0,
  });
  const resultById = new Map(
    [...(selectedUsers.data ?? []), ...(users.data?.users ?? [])].map(
      (user) => [user.id, user] as const,
    ),
  );
  const label = kind === 'invited' ? 'Приглашённые игроки' : 'Запрещённые игроки';
  const searchLabel =
    kind === 'invited' ? 'Найти приглашённого игрока' : 'Найти запрещённого игрока';

  const userLabel = (user: AdminTournamentUserOption): string => {
    const username = user.identities.find((identity) => identity.username)?.username;
    return username ? `${user.displayName} · @${username}` : user.displayName;
  };

  return (
    <fieldset className="tournament-picker">
      <legend>{label}</legend>
      <TournamentAdminGroupHelp>
        {kind === 'invited'
          ? 'Найдите игрока по имени или нику в Telegram/VK.'
          : 'Эти игроки не смогут подать заявку или принять приглашение.'}
      </TournamentAdminGroupHelp>
      <input
        type="search"
        aria-label={searchLabel}
        placeholder="Имя или ник в Telegram/VK"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {selectedIds.length > 0 && (
        <div className="tournament-picker__selected">
          {selectedIds.map((userId) => (
            <button
              key={userId}
              type="button"
              className="chip"
              aria-label={`Убрать ${resultById.get(userId)?.displayName ?? 'выбранного игрока'}`}
              onClick={() => onChange(selectedIds.filter((id) => id !== userId).join(','))}
            >
              {resultById.get(userId)?.avatarUrl && (
                <AvatarImage src={resultById.get(userId)!.avatarUrl!} alt="" />
              )}
              {resultById.get(userId)?.displayName ?? 'Загрузка игрока…'} ×
            </button>
          ))}
        </div>
      )}
      {search.trim().length >= 2 && (
        <div className="tournament-picker__results">
          {(users.data?.users ?? []).map((user) => {
            const unavailable =
              selectedIds.includes(user.id) ||
              excludedIds.has(user.id) ||
              (kind === 'invited' && user.isBlocked);
            return (
              <button
                key={user.id}
                type="button"
                className="tournament-picker__result"
                aria-label={`Добавить ${user.displayName}`}
                disabled={unavailable}
                onClick={() => onChange([...selectedIds, user.id].join(','))}
              >
                {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
                <span>{userLabel(user)}</span>
                <small>Уровень {user.level}</small>
              </button>
            );
          })}
          {users.isSuccess && users.data.users.length === 0 && <span>Никого не нашли</span>}
        </div>
      )}
    </fieldset>
  );
}

export function TournamentAdmin(): JSX.Element {
  const client = useQueryClient();
  const [wizardOpen, setWizardOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const tournaments = useQuery({
    queryKey: ['admin', 'tournaments'],
    queryFn: fetchAdminTournaments,
  });
  const duelTemplates = useQuery({
    queryKey: ['admin', 'duel-templates', 'tournament-picker'],
    queryFn: fetchAdminTournamentDuelTemplates,
    enabled: wizardOpen,
  });
  const [stage, setStage] = useState(0);
  const [maxStage, setMaxStage] = useState(0);
  const [saveState, setSaveState] = useState<TournamentDraftSaveStatus>('idle');
  const [saveError, setSaveError] = useState<unknown>(null);
  const [finishing, setFinishing] = useState(false);
  const [validationNotice, setValidationNotice] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState(freshDraft);
  const [economyPresetState, setEconomyPresetState] = useState<EconomyPresetState>('pristine');
  const [pendingInitialCreate, setPendingInitialCreate] = useState(false);
  const [editingTournament, setEditingTournament] = useState<AdminTournament | null>(null);
  const [playoffScheduleOnly, setPlayoffScheduleOnly] = useState(false);
  const [selectedTournament, setSelectedTournament] = useState<AdminTournament | null>(null);
  const lastSavedSnapshot = useRef('');
  const saveQueue =
    useRef<
      TournamentDraftSaveQueue<ReturnType<typeof serializeDraft>, { tournament: AdminTournament }>
    >();
  const saveDebounce = useRef<number>();
  const saveQueueGeneration = useRef(0);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rulesTextTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const createInFlight = useRef(false);
  const artworkUploadGeneration = useRef(0);
  const economyPresetRequestGeneration = useRef(0);
  const appliedEconomyPresetParticipantLimit = useRef<number | null>(null);
  const currentParticipantLimit = useRef<NumericDraftValue>(draft.participantLimit);
  const wrapDescriptionSelection = (marker: '**' | '*') => {
    const field = descriptionTextareaRef.current;
    if (field === null) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    if (start === end) return;
    setDraft((current) => ({
      ...current,
      description: `${current.description.slice(0, start)}${marker}${current.description.slice(start, end)}${marker}${current.description.slice(end)}`,
    }));
  };
  const wrapRulesTextSelection = (marker: '**' | '*') => {
    const field = rulesTextTextareaRef.current;
    if (field === null) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    if (start === end) return;
    setDraft((current) => ({
      ...current,
      rulesText: `${current.rulesText.slice(0, start)}${marker}${current.rulesText.slice(start, end)}${marker}${current.rulesText.slice(end)}`,
    }));
  };
  currentParticipantLimit.current = draft.participantLimit;
  const economyReady =
    economyPresetState === 'custom' ||
    (economyPresetState === 'pristine' &&
      appliedEconomyPresetParticipantLimit.current === draft.participantLimit);
  const liveDraft = useRef({ draft, ready: economyReady, wizardOpen });
  liveDraft.current = { draft, ready: playoffScheduleOnly || economyReady, wizardOpen };
  const markEconomyCustom = () => {
    economyPresetRequestGeneration.current += 1;
    setEconomyPresetState('custom');
  };
  const artworkUpload = useMutation({
    mutationFn: ({ file }: { file: File; generation: number }) =>
      uploadAdminTournamentArtwork(file),
    onSuccess: ({ url }, { generation }) => {
      if (artworkUploadGeneration.current !== generation) return;
      setDraft((current) => ({ ...current, imageUrl: url }));
    },
  });

  const initializeSaveQueue = (tournament: AdminTournament, snapshot: string) => {
    const generation = saveQueueGeneration.current + 1;
    saveQueueGeneration.current = generation;
    saveQueue.current = new TournamentDraftSaveQueue({
      initialRevision: tournament.revision,
      initialSnapshotKey: snapshot,
      canDispatch: () => liveDraft.current.ready && liveDraft.current.wizardOpen,
      save: (body, expectedRevision) =>
        updateAdminTournament(tournament.id, expectedRevision, body),
      revisionOf: (result) => result.tournament.revision,
      onStatusChange: (status, error) => {
        if (saveQueueGeneration.current === generation) {
          setSaveState(status);
          setSaveError(status === 'error' ? error : null);
        }
      },
      onSaved: (result, savedSnapshot) => {
        if (saveQueueGeneration.current !== generation) return;
        lastSavedSnapshot.current = savedSnapshot;
        setEditingTournament(result.tournament);
        void client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
      },
    });
  };

  const create = useMutation({
    mutationFn: ({ body }: { body: ReturnType<typeof serializeDraft>; snapshot: string }) =>
      createAdminTournament(body),
    onMutate: () => setSaveState('saving'),
    onSuccess: ({ tournament }, variables) => {
      lastSavedSnapshot.current = variables.snapshot;
      initializeSaveQueue(tournament, variables.snapshot);
      setEditingTournament(tournament);
      setStage(1);
      setMaxStage(1);
      setSaveState('saved');
      void client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
    },
    onError: () => setSaveState('error'),
    onSettled: () => {
      createInFlight.current = false;
    },
  });

  const requestEconomyPreset = useCallback((participantLimit: NumericDraftValue, force = false) => {
    if (!force && appliedEconomyPresetParticipantLimit.current === participantLimit) return;
    liveDraft.current.ready = false;
    saveQueue.current?.pause();
    if (!isEconomyPresetParticipantLimit(participantLimit)) {
      setEconomyPresetState('error');
      return;
    }
    const generation = economyPresetRequestGeneration.current + 1;
    economyPresetRequestGeneration.current = generation;
    setValidationNotice(null);
    setEconomyPresetState('loading');
    void fetchTournamentEconomyPreset(participantLimit)
      .then((preset) => {
        if (
          economyPresetRequestGeneration.current !== generation ||
          currentParticipantLimit.current !== participantLimit ||
          preset.participantLimit !== participantLimit
        ) {
          return;
        }
        appliedEconomyPresetParticipantLimit.current = participantLimit;
        setDraft((current) => ({ ...current, ...economyPresetDraft(preset) }));
        setEconomyPresetState('pristine');
      })
      .catch(() => {
        if (
          economyPresetRequestGeneration.current === generation &&
          currentParticipantLimit.current === participantLimit
        ) {
          setEconomyPresetState('error');
          setValidationNotice(
            'Не удалось загрузить стандартные награды и взнос. Проверьте лимит участников и попробуйте ещё раз.',
          );
        }
      });
  }, []);

  useEffect(() => {
    if (!wizardOpen || economyPresetState !== 'pristine') return;
    requestEconomyPreset(draft.participantLimit);
  }, [draft.participantLimit, economyPresetState, requestEconomyPreset, wizardOpen]);

  useEffect(() => {
    if (
      !pendingInitialCreate ||
      economyPresetState === 'loading' ||
      economyPresetState === 'error' ||
      (economyPresetState === 'pristine' &&
        appliedEconomyPresetParticipantLimit.current !== draft.participantLimit)
    ) {
      return;
    }
    setPendingInitialCreate(false);
    if (!draft.title.trim() || createInFlight.current || create.isPending) return;
    let body: ReturnType<typeof serializeDraft>;
    try {
      body = serializeDraft(draft);
    } catch (error) {
      setValidationNotice(error instanceof Error ? error.message : 'Проверьте заполненные поля.');
      return;
    }
    createInFlight.current = true;
    create.mutate({ body, snapshot: JSON.stringify(body) });
  }, [create, draft, economyPresetState, pendingInitialCreate]);

  useEffect(() => {
    if (!economyReady && !playoffScheduleOnly) saveQueue.current?.pause();
    if (
      !wizardOpen ||
      editingTournament === null ||
      create.isPending ||
      playoffScheduleOnly ||
      !economyReady
    )
      return;
    setValidationNotice(null);
    let snapshot: string;
    let body: ReturnType<typeof serializeDraft>;
    try {
      body = serializeDraft(draft);
      snapshot = JSON.stringify(body);
    } catch {
      setSaveState('idle');
      return;
    }
    if (snapshot === lastSavedSnapshot.current) {
      const queueStatus = saveQueue.current?.status;
      if (queueStatus === 'saving' || queueStatus === 'error') {
        saveQueue.current?.resume(body, snapshot);
      } else {
        saveQueue.current?.resume(body, snapshot);
        setSaveState('saved');
      }
      return;
    }
    setSaveState('saving');
    saveDebounce.current = window.setTimeout(() => {
      saveQueue.current?.resume(body, snapshot);
    }, 600);
    return () => window.clearTimeout(saveDebounce.current);
  }, [
    draft,
    editingTournament?.id,
    wizardOpen,
    create.isPending,
    playoffScheduleOnly,
    economyReady,
  ]);
  const updatePlayoffRound = (index: number, patch: Partial<PlayoffRoundDraft>) => {
    setDraft((current) => ({
      ...current,
      playoffRounds: current.playoffRounds.map((round, roundIndex) =>
        roundIndex === index ? { ...round, ...patch, scheduleTouched: true } : round,
      ),
    }));
  };
  const updatePlayoffScheduleDay = (
    roundIndex: number,
    dayIndex: number,
    patch: Partial<PlayoffScheduleDayDraft>,
  ) => {
    setDraft((current) => ({
      ...current,
      playoffRounds: current.playoffRounds.map((round, currentRoundIndex) =>
        currentRoundIndex === roundIndex
          ? {
              ...round,
              scheduleTouched: true,
              scheduleDays: round.scheduleDays.map((day, currentDayIndex) =>
                currentDayIndex === dayIndex ? { ...day, ...patch } : day,
              ),
            }
          : round,
      ),
    }));
  };
  const addPlayoffScheduleDay = (roundIndex: number) => {
    setDraft((current) => ({
      ...current,
      playoffRounds: current.playoffRounds.map((round, currentRoundIndex) => {
        if (currentRoundIndex !== roundIndex) return round;
        const days = round.scheduleDays.map((day) => ({ ...day }));
        const maximumGames = Number(round.winsRequired || 1) * 2 - 1;
        const scheduledGames = days.reduce(
          (total, day) => total + Number(day.maxResultGames || 0),
          0,
        );
        const remainingGames = maximumGames - scheduledGames;
        let newDayGames = remainingGames;
        if (remainingGames <= 0) {
          let donorIndex = -1;
          for (let index = days.length - 1; index >= 0; index -= 1) {
            const day = days[index]!;
            if (day.maxResultGames !== '' && day.maxResultGames > 1) {
              donorIndex = index;
              break;
            }
          }
          if (donorIndex < 0) return round;
          const donor = days[donorIndex]!;
          donor.maxResultGames = Number(donor.maxResultGames) - 1;
          newDayGames = 1;
        }
        const previous = days.at(-1)!;
        days.push({
          localDate: addDateOnlyDays(previous.localDate, 1),
          firstWaveLocalTime: previous.firstWaveLocalTime,
          maxResultGames: newDayGames,
        });
        return { ...round, scheduleTouched: true, scheduleDays: days };
      }),
    }));
  };
  const removePlayoffScheduleDay = (roundIndex: number, dayIndex: number) => {
    setDraft((current) => ({
      ...current,
      playoffRounds: current.playoffRounds.map((round, currentRoundIndex) => {
        if (currentRoundIndex !== roundIndex || round.scheduleDays.length <= 1) return round;
        const days = round.scheduleDays.map((day) => ({ ...day }));
        const [removed] = days.splice(dayIndex, 1);
        const recipientIndex = Math.max(0, dayIndex - 1);
        const recipient = days[recipientIndex]!;
        recipient.maxResultGames =
          Number(recipient.maxResultGames || 0) + Number(removed?.maxResultGames || 0);
        return { ...round, scheduleTouched: true, scheduleDays: days };
      }),
    }));
  };
  const updateClassicPeriod = (index: number, patch: Partial<ClassicPeriodDraft>) => {
    setDraft((current) => ({
      ...current,
      classicPeriods: current.classicPeriods.map((period, periodIndex) =>
        periodIndex === index ? { ...period, ...patch } : period,
      ) as [ClassicPeriodDraft, ClassicPeriodDraft, ClassicPeriodDraft],
    }));
  };
  const closeWizard = (tournament: AdminTournament | null = editingTournament) => {
    if (saveDebounce.current !== undefined) window.clearTimeout(saveDebounce.current);
    saveQueueGeneration.current += 1;
    saveQueue.current = undefined;
    setSaveError(null);
    artworkUploadGeneration.current += 1;
    artworkUpload.reset();
    economyPresetRequestGeneration.current += 1;
    appliedEconomyPresetParticipantLimit.current = null;
    setWizardOpen(false);
    setConfirmClose(false);
    setFinishing(false);
    setPendingInitialCreate(false);
    setPlayoffScheduleOnly(false);
    if (tournament !== null) setSelectedTournament(tournament);
    setEditingTournament(null);
  };
  const requestClose = () => {
    let currentSnapshot = '';
    try {
      currentSnapshot = JSON.stringify(serializeDraft(draft));
    } catch {
      /* invalid input is unsaved */
    }
    if (
      saveState === 'saving' ||
      saveState === 'error' ||
      currentSnapshot !== (saveQueue.current?.snapshotKey ?? lastSavedSnapshot.current)
    ) {
      setConfirmClose(true);
      return;
    }
    closeWizard();
  };

  const finishWizard = async () => {
    if (
      !draft.title.trim() ||
      finishing ||
      artworkUpload.isPending ||
      (!playoffScheduleOnly && !economyReady)
    )
      return;
    let body: ReturnType<typeof serializeDraft>;
    try {
      body = serializeDraft(draft);
    } catch (error) {
      setValidationNotice(error instanceof Error ? error.message : 'Проверьте заполненные поля.');
      return;
    }
    setValidationNotice(null);
    setFinishing(true);
    const snapshot = JSON.stringify(body);
    const presetGeneration = economyPresetRequestGeneration.current;
    const queueGeneration = saveQueueGeneration.current;
    const stillCurrent = () => {
      try {
        return (
          liveDraft.current.wizardOpen &&
          liveDraft.current.ready &&
          economyPresetRequestGeneration.current === presetGeneration &&
          JSON.stringify(serializeDraft(liveDraft.current.draft)) === snapshot
        );
      } catch {
        return false;
      }
    };
    if (saveDebounce.current !== undefined) window.clearTimeout(saveDebounce.current);
    let publishingDraft = false;
    try {
      if (editingTournament === null) {
        if (createInFlight.current) return;
        createInFlight.current = true;
        const result = await create.mutateAsync({ body, snapshot: JSON.stringify(body) });
        if (!stillCurrent()) {
          setFinishing(false);
          return;
        }
        publishingDraft = true;
        const published = await publishAdminTournament(
          result.tournament.id,
          result.tournament.revision,
        );
        await client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
        const refreshed = await client.fetchQuery({
          queryKey: ['admin', 'tournaments'],
          queryFn: fetchAdminTournaments,
        });
        setSaveNotice('Турнир опубликован.');
        closeWizard(
          refreshed.tournaments.find((item) => item.id === result.tournament.id) ?? {
            ...result.tournament,
            status: published.status,
            revision: published.revision,
          },
        );
        return;
      }
      const result = await saveQueue.current?.flushSnapshot(body, snapshot, stillCurrent);
      if (
        !stillCurrent() ||
        saveQueueGeneration.current !== queueGeneration ||
        saveQueue.current?.snapshotKey !== snapshot
      ) {
        setFinishing(false);
        return;
      }
      const savedTournament = result?.tournament ?? editingTournament;
      if (savedTournament.status === 'draft') {
        publishingDraft = true;
        const published = await publishAdminTournament(
          savedTournament.id,
          savedTournament.revision,
        );
        await client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
        const refreshed = await client.fetchQuery({
          queryKey: ['admin', 'tournaments'],
          queryFn: fetchAdminTournaments,
        });
        setSaveNotice('Турнир опубликован.');
        closeWizard(
          refreshed.tournaments.find((item) => item.id === savedTournament.id) ?? {
            ...savedTournament,
            status: published.status,
            revision: published.revision,
          },
        );
        return;
      }
      setSaveNotice('Изменения сохранены.');
      closeWizard(savedTournament);
    } catch {
      if (publishingDraft) {
        setValidationNotice('Не удалось опубликовать турнир.');
      }
      setFinishing(false);
    }
  };

  const refreshSelectedTournament = async (tournamentId: string) => {
    await client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
    const refreshed = await client.fetchQuery({
      queryKey: ['admin', 'tournaments'],
      queryFn: fetchAdminTournaments,
    });
    const current = refreshed.tournaments.find((item) => item.id === tournamentId);
    if (current !== undefined) setSelectedTournament(current);
  };

  if (selectedTournament !== null) {
    return (
      <TournamentOperations
        tournament={selectedTournament}
        onBack={() => {
          setSaveNotice(null);
          setSelectedTournament(null);
        }}
        notice={saveNotice}
        onEdit={(initialStage = 0, scheduleOnly = false) => {
          setSaveNotice(null);
          let nextDraft: TournamentDraft;
          try {
            nextDraft = draftFromTournament(selectedTournament);
          } catch (error) {
            if (error instanceof UnsupportedRegularSourceError) {
              setSaveNotice(error.message);
              return;
            }
            throw error;
          }
          artworkUploadGeneration.current += 1;
          artworkUpload.reset();
          economyPresetRequestGeneration.current += 1;
          appliedEconomyPresetParticipantLimit.current = null;
          setEditingTournament(selectedTournament);
          setDraft(nextDraft);
          setEconomyPresetState('custom');
          const snapshot = JSON.stringify(serializeDraft(nextDraft));
          lastSavedSnapshot.current = snapshot;
          initializeSaveQueue(selectedTournament, snapshot);
          setStage(scheduleOnly ? 3 : initialStage);
          setMaxStage(scheduleOnly ? 3 : 7);
          setPlayoffScheduleOnly(scheduleOnly);
          setSaveState('saved');
          setSaveError(null);
          setValidationNotice(null);
          setPendingInitialCreate(false);
          setWizardOpen(true);
          setSelectedTournament(null);
        }}
        onRemoved={() => setSelectedTournament(null)}
        onTournamentUpdated={() => refreshSelectedTournament(selectedTournament.id)}
      />
    );
  }
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
      >
        <div>
          <div className="section-label" style={{ margin: 0 }}>
            Турниры
          </div>
          <h2 className="screen-title-on-arena" style={{ margin: '4px 0 0' }}>
            Управление сезонами
          </h2>
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--dark"
          aria-label="Создать"
          onClick={() => {
            setSaveNotice(null);
            artworkUploadGeneration.current += 1;
            artworkUpload.reset();
            economyPresetRequestGeneration.current += 1;
            appliedEconomyPresetParticipantLimit.current = null;
            saveQueueGeneration.current += 1;
            saveQueue.current = undefined;
            setEditingTournament(null);
            const nextDraft = freshDraft();
            setDraft(nextDraft);
            setEconomyPresetState('pristine');
            lastSavedSnapshot.current = JSON.stringify(serializeDraft(nextDraft));
            setStage(0);
            setMaxStage(0);
            setSaveState('idle');
            setValidationNotice(null);
            setFinishing(false);
            setPendingInitialCreate(false);
            setPlayoffScheduleOnly(false);
            setWizardOpen(true);
          }}
        >
          +
        </button>
      </div>
      {tournaments.data?.tournaments.length === 0 && (
        <div className="tournament-admin-empty">Турниров пока нет</div>
      )}
      {tournaments.data?.tournaments.map((tournament) => (
        <button
          key={tournament.id}
          type="button"
          aria-label={`Открыть ${tournament.title}`}
          className="glass tournament-admin-card"
          onClick={() => {
            setSaveNotice(null);
            setSelectedTournament(tournament);
          }}
        >
          <div className="tournament-admin-card__status">
            {tournamentStatusLabel(tournament.status)}
          </div>
          <div className="tournament-admin-card__title">{tournament.title}</div>
          <div className="tournament-admin-card__meta">
            {participantsCountLabel(tournament.participantCount)}
            {(tournament.pendingApplicationCount ?? 0) > 0 && (
              <> · Заявки: {tournament.pendingApplicationCount}</>
            )}
          </div>
        </button>
      ))}
      {wizardOpen &&
        createPortal(
          <div className="modal-backdrop admin-screen" role="presentation">
            <section
              className={`modal-card tournament-wizard${playoffScheduleOnly ? ' tournament-wizard--schedule-only' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-label={playoffScheduleOnly ? 'Расписание плей-офф' : 'Создание турнира'}
              style={{ height: 'min(var(--app-viewport-height, 100dvh), 860px)' }}
            >
              <div className="modal-header tournament-wizard__header">
                <h2 className="modal-title" style={{ margin: 0 }}>
                  {playoffScheduleOnly
                    ? 'Расписание плей-офф'
                    : editingTournament === null
                      ? 'Новый турнир'
                      : 'Редактирование турнира'}
                </h2>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Закрыть"
                  disabled={finishing}
                  onClick={requestClose}
                >
                  <X size={16} />
                </button>
              </div>
              {!playoffScheduleOnly && (
                <div className="tournament-wizard__steps" aria-label="Этапы создания турнира">
                  {stages.map((label, index) => (
                    <button
                      key={label}
                      type="button"
                      className={stage === index ? 'chip chip--active' : 'chip'}
                      disabled={finishing || index > maxStage}
                      onClick={() => setStage(index)}
                    >
                      {index + 1}. {label}
                    </button>
                  ))}
                </div>
              )}
              <fieldset
                className="modal-copy tournament-wizard__body"
                disabled={finishing}
                style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
              >
                {stage === 0 && (
                  <div className="tournament-admin-grid tournament-admin-grid--single">
                    <TournamentAdminField
                      label="Название"
                      help="Так турнир будет называться в каталоге, календаре и уведомлениях. До 60 символов."
                    >
                      <input
                        aria-label="Название"
                        maxLength={60}
                        value={draft.title}
                        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Изображение турнира"
                      help="Необязательная квадратная картинка для каталога. Рекомендуемый размер — 1024 × 1024 пикселя."
                    >
                      <div className="tournament-artwork-field">
                        <img
                          className="tournament-artwork-field__preview"
                          src={draft.imageUrl ?? '/modes/tournaments.webp'}
                          alt="Изображение турнира"
                        />
                        <label className="admin-compact-btn tournament-artwork-field__upload">
                          {artworkUpload.isPending ? 'Загрузка…' : 'Выбрать изображение'}
                          <input
                            aria-label="Изображение турнира"
                            type="file"
                            accept="image/webp,.webp"
                            disabled={artworkUpload.isPending}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file !== undefined) {
                                artworkUpload.mutate({
                                  file,
                                  generation: artworkUploadGeneration.current,
                                });
                              }
                              event.currentTarget.value = '';
                            }}
                          />
                        </label>
                        {draft.imageUrl !== null && (
                          <button
                            type="button"
                            className="admin-compact-btn"
                            onClick={() => setDraft((current) => ({ ...current, imageUrl: null }))}
                          >
                            Убрать
                          </button>
                        )}
                        {artworkUpload.isError && (
                          <span role="alert" className="tournament-artwork-field__error">
                            {artworkUpload.error instanceof Error
                              ? artworkUpload.error.message
                              : 'Не удалось загрузить изображение.'}
                          </span>
                        )}
                      </div>
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Описание"
                      help="Коротко объясните формат и главную идею турнира для участников. Поддерживаются жирный текст и курсив."
                    >
                      <div
                        className="tournament-description-editor__toolbar"
                        aria-label="Форматирование описания"
                      >
                        <button
                          type="button"
                          className="admin-compact-btn"
                          aria-label="Жирный"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => wrapDescriptionSelection('**')}
                        >
                          Жирный
                        </button>
                        <button
                          type="button"
                          className="admin-compact-btn"
                          aria-label="Курсив"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => wrapDescriptionSelection('*')}
                        >
                          Курсив
                        </button>
                      </div>
                      <textarea
                        aria-label="Описание"
                        className="tournament-admin-textarea"
                        ref={descriptionTextareaRef}
                        value={draft.description}
                        onChange={(event) =>
                          setDraft({ ...draft, description: event.target.value })
                        }
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Правила турнира"
                      help="Этот текст увидят участники на вкладке «Правила». Поддерживаются заголовки ##, жирный текст и курсив."
                    >
                      <div
                        className="tournament-description-editor__toolbar"
                        aria-label="Форматирование правил турнира"
                      >
                        <button
                          type="button"
                          className="admin-compact-btn"
                          aria-label="Жирный текст правил"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => wrapRulesTextSelection('**')}
                        >
                          Жирный
                        </button>
                        <button
                          type="button"
                          className="admin-compact-btn"
                          aria-label="Курсив правил"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => wrapRulesTextSelection('*')}
                        >
                          Курсив
                        </button>
                      </div>
                      <textarea
                        aria-label="Правила турнира"
                        className="tournament-admin-textarea"
                        ref={rulesTextTextareaRef}
                        value={draft.rulesText}
                        onChange={(event) => setDraft({ ...draft, rulesText: event.target.value })}
                      />
                    </TournamentAdminField>
                  </div>
                )}
                {stage === 1 && (
                  <div className="tournament-admin-grid">
                    <TournamentAdminField
                      label="Регистрация"
                      help="Открытая принимает всех, одобрение требует решения администратора, приглашения закрывают свободную подачу."
                    >
                      <GlassSelect
                        ariaLabel="Регистрация"
                        value={draft.registrationMode}
                        options={[
                          { value: 'open', label: 'Открытая' },
                          { value: 'approval', label: 'С одобрением' },
                          { value: 'invite_only', label: 'Только по приглашению' },
                        ]}
                        onChange={(registrationMode: RegistrationMode) =>
                          setDraft({ ...draft, registrationMode })
                        }
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Видимость"
                      help="Публичный турнир виден в каталоге; скрытый доступен только по прямому приглашению."
                    >
                      <GlassSelect
                        ariaLabel="Видимость"
                        value={draft.visibility}
                        options={[
                          { value: 'public', label: 'Публичный' },
                          { value: 'hidden', label: 'Скрытый' },
                        ]}
                        onChange={(visibility: Visibility) => setDraft({ ...draft, visibility })}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Вступительный взнос, монеты"
                      help="Фиксированная сумма списывается при подтверждении участия; 0 означает бесплатно."
                    >
                      <input
                        aria-label="Вступительный взнос, монеты"
                        type="number"
                        min="0"
                        value={draft.entryFeeCoins}
                        onChange={(event) => {
                          setDraft({ ...draft, entryFeeCoins: editableNumber(event.target.value) });
                          markEconomyCustom();
                        }}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Минимальный уровень"
                      help="Игроки ниже этого уровня не смогут участвовать; пусто — без ограничения."
                    >
                      <input
                        aria-label="Минимальный уровень"
                        type="number"
                        min="1"
                        value={draft.minLevel}
                        onChange={(event) => setDraft({ ...draft, minLevel: event.target.value })}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Максимальный уровень"
                      help="Игроки выше этого уровня не смогут участвовать; пусто — без ограничения."
                    >
                      <input
                        aria-label="Максимальный уровень"
                        type="number"
                        min="1"
                        value={draft.maxLevel}
                        onChange={(event) => setDraft({ ...draft, maxLevel: event.target.value })}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Минимум голов"
                      help="Минимальное число голов за всё время, необходимое для допуска."
                    >
                      <input
                        aria-label="Минимум голов"
                        type="number"
                        min="0"
                        value={draft.minGoals}
                        onChange={(event) =>
                          setDraft({ ...draft, minGoals: editableNumber(event.target.value) })
                        }
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Минимум опыта"
                      help="Минимальный накопленный опыт игрока для подачи заявки."
                    >
                      <input
                        aria-label="Минимум опыта"
                        type="number"
                        min="0"
                        value={draft.minExperience}
                        onChange={(event) =>
                          setDraft({ ...draft, minExperience: editableNumber(event.target.value) })
                        }
                      />
                    </TournamentAdminField>
                    <div className="tournament-admin-grid__wide">
                      <TournamentPlayerPicker
                        kind="invited"
                        value={draft.invitedUserIds}
                        excludedValue={draft.bannedUserIds}
                        onChange={(invitedUserIds) => setDraft({ ...draft, invitedUserIds })}
                      />
                      <TournamentPlayerPicker
                        kind="banned"
                        value={draft.bannedUserIds}
                        excludedValue={draft.invitedUserIds}
                        onChange={(bannedUserIds) => setDraft({ ...draft, bannedUserIds })}
                      />
                    </div>
                  </div>
                )}
                {stage === 2 && (
                  <div className="tournament-admin-grid">
                    <TournamentAdminField
                      label="Формат"
                      help="«Каждый с каждым» создаёт личные дуэли; «Классика» запускает отдельную турнирную игру с вашими настройками."
                    >
                      <GlassSelect
                        ariaLabel="Формат"
                        value={draft.regularSource}
                        options={[
                          { value: 'head_to_head', label: 'Каждый с каждым' },
                          { value: 'classic', label: 'Классика' },
                        ]}
                        onChange={(regularSource: TournamentRegularSource) =>
                          setDraft({ ...draft, regularSource })
                        }
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Участников"
                      help="Максимум подтверждённых участников: до 64 для дуэлей и до 10 000 для Классики."
                    >
                      <input
                        aria-label="Участников"
                        type="number"
                        min="2"
                        max={draft.regularSource === 'head_to_head' ? 64 : 10_000}
                        value={draft.participantLimit}
                        onChange={(event) => {
                          setDraft({
                            ...draft,
                            participantLimit: editableNumber(event.target.value),
                          });
                          appliedEconomyPresetParticipantLimit.current = null;
                          if (economyPresetState !== 'custom') {
                            liveDraft.current.ready = false;
                            saveQueue.current?.pause();
                            setEconomyPresetState('pristine');
                          }
                        }}
                      />
                    </TournamentAdminField>
                    {draft.regularSource === 'head_to_head' ? (
                      <>
                        <TournamentAdminField
                          label="Кругов"
                          help="Сколько раз каждый сыграет с каждым. Чётные круги делятся поровну дома и в гостях; лишний нечётный — нейтральный."
                        >
                          <input
                            aria-label="Кругов"
                            type="number"
                            min="1"
                            max="20"
                            value={draft.roundRobinCycles}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                roundRobinCycles: editableNumber(event.target.value),
                              })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Туров в день"
                          help="Сколько последовательных туров календарь поставит в одни календарные сутки."
                        >
                          <input
                            aria-label="Туров в день"
                            type="number"
                            min="1"
                            max="24"
                            value={draft.roundsPerDay}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                roundsPerDay: editableNumber(event.target.value),
                              })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Первый тур дня"
                          help="Локальное время открытия первого игрового окна каждого дня."
                        >
                          <input
                            aria-label="Первый тур дня"
                            type="time"
                            value={draft.firstRoundLocalTime}
                            onChange={(event) =>
                              setDraft({ ...draft, firstRoundLocalTime: event.target.value })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Окно игры, минуты"
                          help="Сколько времени игрокам даётся на завершение одной турнирной дуэли."
                        >
                          <input
                            aria-label="Окно игры, минуты"
                            type="number"
                            min="1"
                            value={draft.fixtureWindowMinutes}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                fixtureWindowMinutes: editableNumber(event.target.value),
                              })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Пауза между турами, минуты"
                          help="Перерыв после закрытия окна тура до открытия следующего."
                        >
                          <input
                            aria-label="Пауза между турами, минуты"
                            type="number"
                            min="0"
                            value={draft.roundBreakMinutes}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                roundBreakMinutes: editableNumber(event.target.value),
                              })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Шаблон дуэли регулярки"
                          help="Определяет периоды и число бросков. В списке только активные шаблоны; ранее выбранный архивный сохраняется."
                        >
                          <GlassSelect
                            ariaLabel="Шаблон дуэли регулярки"
                            value={draft.regularDuelTemplateId}
                            options={[
                              { value: '', label: 'Выберите шаблон' },
                              ...(duelTemplates.data?.templates ?? [])
                                .filter(
                                  (template) =>
                                    template.isActive ||
                                    template.id === draft.regularDuelTemplateId,
                                )
                                .map((template) => ({
                                  value: template.id,
                                  label: `${template.title} · ${template.totalPeriods} пер. · ${template.shotsPerPeriod} бросков${!template.isActive ? ' · архивный' : ''}`,
                                })),
                            ]}
                            onChange={(regularDuelTemplateId) =>
                              setDraft({ ...draft, regularDuelTemplateId })
                            }
                          />
                        </TournamentAdminField>
                        <details className="tournament-admin-details tournament-admin-grid__wide">
                          <summary>Тонкие настройки очков</summary>
                          <TournamentAdminGroupHelp>
                            Эти значения определяют таблицу регулярки. Если схема стандартная,
                            оставьте значения по умолчанию.
                          </TournamentAdminGroupHelp>
                          <div className="tournament-admin-grid">
                            {(
                              [
                                [
                                  'regulationWin',
                                  'Победа в основное время',
                                  'Полные очки за победу без овертайма.',
                                ],
                                [
                                  'overtimeWin',
                                  'Победа в овертайме',
                                  'Очки победителю после овертайма или буллитов.',
                                ],
                                [
                                  'overtimeLoss',
                                  'Поражение в овертайме',
                                  'Компенсационные очки проигравшему в овертайме.',
                                ],
                                [
                                  'draw',
                                  'Ничья',
                                  'Очки каждому, если формат допускает ничейный итог.',
                                ],
                                [
                                  'loss',
                                  'Обычное поражение',
                                  'Очки за поражение в основное время.',
                                ],
                                [
                                  'technicalLoss',
                                  'Техническое поражение',
                                  'Очки неявившемуся или снятому участнику.',
                                ],
                              ] as const
                            ).map(([field, label, help]) => (
                              <TournamentAdminField key={field} label={label} help={help}>
                                <input
                                  aria-label={`Очки: ${label.toLowerCase()}`}
                                  type="number"
                                  value={draft[field]}
                                  onChange={(event) =>
                                    setDraft({
                                      ...draft,
                                      [field]: editableNumber(event.target.value),
                                    })
                                  }
                                />
                              </TournamentAdminField>
                            ))}
                            <div className="tournament-admin-grid__wide">
                              <TieBreakEditor
                                value={draft.tieBreakCriteria}
                                onChange={(tieBreakCriteria) =>
                                  setDraft({ ...draft, tieBreakCriteria })
                                }
                              />
                            </div>
                          </div>
                        </details>
                      </>
                    ) : (
                      <>
                        <TournamentAdminField
                          label="Дней регулярки"
                          help="Сколько календарных дней учитывается до формирования итоговой таблицы."
                        >
                          <input
                            aria-label="Дней регулярки"
                            type="number"
                            min="1"
                            max="366"
                            value={draft.dailyDays}
                            onChange={(event) =>
                              setDraft({ ...draft, dailyDays: editableNumber(event.target.value) })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Метрика дня"
                          help="Что именно сравнивать: голы, точность или заранее заданные очки за занятое место."
                        >
                          <GlassSelect
                            ariaLabel="Метрика дня"
                            value={draft.dailyMetric}
                            options={[
                              { value: 'goals_sum', label: 'Сумма голов' },
                              { value: 'accuracy_average', label: 'Средняя точность' },
                              { value: 'daily_place_points', label: 'Очки за место' },
                            ]}
                            onChange={(dailyMetric: DailyMetric) =>
                              setDraft({ ...draft, dailyMetric })
                            }
                          />
                        </TournamentAdminField>
                        <TournamentAdminField
                          label="Учитывать лучшие N дней"
                          help="Оставьте пустым, чтобы считать все дни; число исключит худшие результаты."
                        >
                          <input
                            aria-label="Учитывать лучшие N дней"
                            type="number"
                            min="1"
                            value={draft.bestDays}
                            onChange={(event) =>
                              setDraft({ ...draft, bestDays: event.target.value })
                            }
                            placeholder="Пусто — все дни"
                          />
                        </TournamentAdminField>
                        <div className="tournament-admin-grid__wide">
                          <DailyPlacePointsEditor
                            value={draft.dailyPlacePoints}
                            onChange={(dailyPlacePoints) =>
                              setDraft({ ...draft, dailyPlacePoints })
                            }
                          />
                        </div>
                        {draft.regularSource === 'classic' && (
                          <>
                            <TournamentAdminField
                              label="Бросков в периоде"
                              help="Одинаковое количество бросков в каждом из трёх периодов."
                            >
                              <input
                                aria-label="Бросков в периоде"
                                type="number"
                                min="1"
                                max="100"
                                value={draft.classicShotsPerPeriod}
                                onChange={(event) =>
                                  setDraft({
                                    ...draft,
                                    classicShotsPerPeriod: editableNumber(event.target.value),
                                  })
                                }
                              />
                            </TournamentAdminField>
                            <TournamentAdminField
                              label="Длительность периода, минуты"
                              help="Время на каждый период. Всего в игре всегда три периода."
                            >
                              <input
                                aria-label="Длительность периода, минуты"
                                type="number"
                                min="1"
                                max="180"
                                value={draft.classicPeriodMinutes}
                                onChange={(event) =>
                                  setDraft({
                                    ...draft,
                                    classicPeriodMinutes: editableNumber(event.target.value),
                                  })
                                }
                              />
                            </TournamentAdminField>
                            <TournamentAdminField
                              label="Длительность перерыва, минуты"
                              help="Пауза между периодами. Можно поставить 0."
                            >
                              <input
                                aria-label="Длительность перерыва, минуты"
                                type="number"
                                min="0"
                                max="180"
                                value={draft.classicBreakMinutes}
                                onChange={(event) =>
                                  setDraft({
                                    ...draft,
                                    classicBreakMinutes: editableNumber(event.target.value),
                                  })
                                }
                              />
                            </TournamentAdminField>
                            <TournamentAdminField
                              label="Если игрок не закончил игру"
                              help="Определяет, какая часть незавершённой попытки попадёт в таблицу после закрытия тура."
                            >
                              <GlassSelect
                                ariaLabel="Если игрок не закончил игру"
                                value={draft.classicIncompletePolicy}
                                options={[
                                  { value: 'completed_game', label: 'Не учитывать результат' },
                                  {
                                    value: 'completed_periods',
                                    label: 'Учесть завершённые периоды',
                                  },
                                  { value: 'all_shots', label: 'Учесть все сделанные броски' },
                                ]}
                                onChange={(classicIncompletePolicy: ClassicIncompletePolicy) =>
                                  setDraft({ ...draft, classicIncompletePolicy })
                                }
                              />
                            </TournamentAdminField>
                            {draft.classicPeriods.map((period, index) => (
                              <fieldset
                                key={index}
                                className="tournament-playoff-round tournament-admin-grid__wide"
                              >
                                <legend>{index + 1}-й период</legend>
                                <TournamentAdminGroupHelp>
                                  Скорость движения. Чем больше значение, тем быстрее объект.
                                </TournamentAdminGroupHelp>
                                <div className="tournament-admin-grid">
                                  {(
                                    [
                                      ['goalSpeed', 'Ворота', 0.1, 3],
                                      ['goalieSpeed', 'Вратарь', 0.1, 3],
                                      ['playerSpeed', 'Игрок', 0.1, 3],
                                      ['puckSpeed', 'Шайба', 0.2, 5],
                                    ] as const
                                  ).map(([field, label, min, max]) => (
                                    <TournamentAdminField
                                      key={field}
                                      label={label}
                                      help={`Скорость: от ${min} до ${max}.`}
                                    >
                                      <input
                                        aria-label={`${index + 1}-й период: ${label.toLowerCase()}`}
                                        type="number"
                                        min={min}
                                        max={max}
                                        step="0.01"
                                        value={period[field]}
                                        onChange={(event) =>
                                          updateClassicPeriod(index, {
                                            [field]: editableNumber(event.target.value),
                                          })
                                        }
                                      />
                                    </TournamentAdminField>
                                  ))}
                                </div>
                              </fieldset>
                            ))}
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
                {stage === 3 && (
                  <div className="tournament-admin-grid tournament-admin-grid--single">
                    {playoffScheduleOnly && (
                      <TournamentAdminGroupHelp>
                        Массово можно изменить только раунд, который ещё не начался. Если в раунде
                        уже подтверждали готовность или играли, переносите оставшиеся игры по одной
                        через календарь. Изменения применятся после нажатия «Сохранить расписание».
                      </TournamentAdminGroupHelp>
                    )}
                    {!playoffScheduleOnly && (
                      <TournamentAdminField
                        label="Размер плей-офф"
                        help="Сколько лучших игроков попадут в фиксированную сетку: 2, 4, 8 или 16."
                      >
                        <GlassSelect
                          ariaLabel="Размер плей-офф"
                          value={String(draft.playoffSize)}
                          options={[2, 4, 8, 16].map((size) => ({
                            value: String(size),
                            label: `${size} участников`,
                          }))}
                          onChange={(value) =>
                            setDraft({ ...draft, playoffSize: Number(value) as PlayoffSize })
                          }
                        />
                      </TournamentAdminField>
                    )}
                    {draft.playoffRounds
                      .slice(0, playoffRoundCount(draft.playoffSize))
                      .map((round, index) => (
                        <section
                          key={index}
                          className="tournament-playoff-round"
                          aria-label={`Раунд ${index + 1}`}
                        >
                          <h3 className="tournament-playoff-round__title">Раунд {index + 1}</h3>
                          <TournamentAdminGroupHelp>
                            {playoffScheduleOnly
                              ? 'Укажите только время и распределение уже настроенных игр по раунду.'
                              : 'Настройте серию, дни и точное время игр. Ничьей в плей-офф нет: при полном равенстве игра проводится заново.'}
                          </TournamentAdminGroupHelp>
                          {!playoffScheduleOnly && (
                            <>
                              <TournamentAdminField
                                label="Побед для серии"
                                help="Серия завершится, когда один игрок первым наберёт это число побед."
                              >
                                <input
                                  aria-label={`Раунд ${index + 1}: побед для серии`}
                                  type="number"
                                  min="1"
                                  max="20"
                                  value={round.winsRequired}
                                  onChange={(event) =>
                                    updatePlayoffRound(index, {
                                      winsRequired: editableNumber(event.target.value),
                                    })
                                  }
                                />
                              </TournamentAdminField>
                              <TournamentAdminField
                                label="Шаблон дуэли"
                                help="Периоды и броски для каждой игры этого раунда."
                              >
                                <GlassSelect
                                  ariaLabel={`Раунд ${index + 1}: шаблон дуэли`}
                                  value={round.duelTemplateId}
                                  options={[
                                    { value: '', label: 'Выберите шаблон' },
                                    ...(duelTemplates.data?.templates ?? [])
                                      .filter(
                                        (template) =>
                                          template.isActive || template.id === round.duelTemplateId,
                                      )
                                      .map((template) => ({
                                        value: template.id,
                                        label: `${template.title}${!template.isActive ? ' · архивный' : ''}`,
                                      })),
                                  ]}
                                  onChange={(duelTemplateId) =>
                                    updatePlayoffRound(index, { duelTemplateId })
                                  }
                                />
                              </TournamentAdminField>
                              <HomeSequenceEditor
                                roundNumber={index + 1}
                                winsRequired={round.winsRequired === '' ? 1 : round.winsRequired}
                                value={round.homeSequence}
                                onChange={(homeSequence) =>
                                  updatePlayoffRound(index, { homeSequence })
                                }
                              />
                            </>
                          )}
                          {playoffScheduleOnly ? (
                            <PlayoffScheduleDaysEditor
                              playoffSize={draft.playoffSize}
                              roundNumber={index + 1}
                              winsRequired={round.winsRequired === '' ? 1 : round.winsRequired}
                              days={round.scheduleDays}
                              onChange={(dayIndex, patch) =>
                                updatePlayoffScheduleDay(index, dayIndex, patch)
                              }
                              onAdd={() => addPlayoffScheduleDay(index)}
                              onRemove={(dayIndex) => removePlayoffScheduleDay(index, dayIndex)}
                            />
                          ) : (
                            <>
                              <TournamentAdminField
                                label="Начало первой игры"
                                help="Дата и время первой игры раунда. Остальные игры распределятся по выбранным дням."
                              >
                                <input
                                  aria-label={`Раунд ${index + 1}: начало первой игры`}
                                  type="datetime-local"
                                  value={round.firstGameNotBefore}
                                  onChange={(event) =>
                                    updatePlayoffRound(index, {
                                      firstGameNotBefore: event.target.value,
                                    })
                                  }
                                />
                              </TournamentAdminField>
                              <div className="tournament-admin-grid">
                                {(
                                  [
                                    [
                                      'daysPerRound',
                                      'Дней на раунд',
                                      1,
                                      'Сколько календарных дней отводится на всю серию.',
                                    ],
                                    [
                                      'maxGamesPerDay',
                                      'Максимум игр в день',
                                      1,
                                      'Ограничение на один день. В последний день система оставит только нужное число игр.',
                                    ],
                                  ] as Array<
                                    ['daysPerRound' | 'maxGamesPerDay', string, number, string]
                                  >
                                ).map(([field, label, min, help]) => (
                                  <TournamentAdminField key={field} label={label} help={help}>
                                    <input
                                      aria-label={`Раунд ${index + 1}: ${label.toLowerCase()}`}
                                      type="number"
                                      min={min}
                                      value={round[field]}
                                      onChange={(event) =>
                                        updatePlayoffRound(index, {
                                          [field]: editableNumber(event.target.value),
                                        })
                                      }
                                    />
                                  </TournamentAdminField>
                                ))}
                              </div>
                            </>
                          )}
                          <h4 className="tournament-playoff-round__timing-title">
                            Время игр раунда {index + 1}
                          </h4>
                          <div className="tournament-admin-grid tournament-admin-grid--playoff-timing">
                            {(
                              [
                                [
                                  'readinessMinutes',
                                  'Минут на готовность',
                                  'Столько времени есть у обоих игроков, чтобы подтвердить готовность.',
                                ],
                                [
                                  'gameDurationMinutes',
                                  'Длительность игры, минуты',
                                  'Общее окно игры от старта готовности до закрытия. Интервал стартов не может быть короче.',
                                ],
                                [
                                  'plannedStartIntervalMinutes',
                                  'Интервал стартов, минуты',
                                  'Через сколько минут по расписанию начинается следующая игра серии.',
                                ],
                              ] as Array<
                                [
                                  (
                                    | 'readinessMinutes'
                                    | 'gameDurationMinutes'
                                    | 'plannedStartIntervalMinutes'
                                  ),
                                  string,
                                  string,
                                ]
                              >
                            ).map(([field, label, help]) => (
                              <TournamentAdminField key={field} label={label} help={help}>
                                <input
                                  aria-label={`Раунд ${index + 1}: ${label.toLowerCase()}`}
                                  type="number"
                                  min={1}
                                  max={field === 'readinessMinutes' ? 120 : 1_440}
                                  value={round[field]}
                                  onChange={(event) =>
                                    updatePlayoffRound(index, {
                                      [field]: editableNumber(event.target.value),
                                    })
                                  }
                                />
                              </TournamentAdminField>
                            ))}
                          </div>
                        </section>
                      ))}
                  </div>
                )}
                {stage === 4 && (
                  <div className="tournament-admin-grid">
                    <TournamentAdminField
                      label="Часовой пояс"
                      help="Все даты мастера вводятся в этом локальном времени и сохраняются на сервере без двусмысленности."
                    >
                      <GlassSelect
                        ariaLabel="Часовой пояс"
                        value={draft.timezone}
                        options={[
                          'Europe/Moscow',
                          'Europe/Kaliningrad',
                          'Europe/Samara',
                          'Asia/Yekaterinburg',
                          'Asia/Omsk',
                          'Asia/Krasnoyarsk',
                          'Asia/Irkutsk',
                          'Asia/Yakutsk',
                          'Asia/Vladivostok',
                          'Asia/Magadan',
                          'Asia/Kamchatka',
                          'America/New_York',
                        ].map((timezone) => ({
                          value: timezone,
                          label: tournamentTimezoneOptionLabel(timezone),
                        }))}
                        onChange={(timezone) => setDraft((current) => ({ ...current, timezone }))}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Открытие регистрации"
                      help="С этого момента игроки увидят доступное действие подачи заявки."
                    >
                      <input
                        aria-label="Открытие регистрации"
                        type="datetime-local"
                        value={draft.registrationOpensAt}
                        onChange={(event) => {
                          const registrationOpensAt = event.target.value;
                          setDraft((current) => ({ ...current, registrationOpensAt }));
                        }}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Закрытие регистрации"
                      help="После этого момента новые заявки и отмена участия недоступны."
                    >
                      <input
                        aria-label="Закрытие регистрации"
                        type="datetime-local"
                        value={draft.registrationClosesAt}
                        onChange={(event) => {
                          const registrationClosesAt = event.target.value;
                          setDraft((current) => ({ ...current, registrationClosesAt }));
                        }}
                      />
                    </TournamentAdminField>
                    <TournamentAdminField
                      label="Первый тур"
                      help="День, когда начнётся турнир. Для формата «каждый с каждым» время первого тура задаётся отдельно в настройках регулярки."
                    >
                      <input
                        aria-label="Первый тур"
                        type="date"
                        value={draft.startsAt}
                        onChange={(event) => {
                          const startsAt = event.target.value;
                          setDraft((current) => ({ ...current, startsAt }));
                        }}
                      />
                    </TournamentAdminField>
                  </div>
                )}
                {stage === 5 && (
                  <>
                    <div className="tournament-admin-note">
                      {economyPresetState === 'loading'
                        ? 'Загружаем стандартные награды и взнос…'
                        : economyPresetState === 'error'
                          ? 'Не удалось загрузить стандартные награды и взнос. Проверьте лимит участников и попробуйте ещё раз.'
                          : economyPresetState === 'custom'
                            ? 'Заданы свои награды. Кнопка ниже вернёт стандартные награды и взнос.'
                            : 'Стандартный взнос зависит от лимита участников.'}
                      <button
                        type="button"
                        className="admin-compact-btn"
                        disabled={finishing || economyPresetState === 'loading'}
                        onClick={() => requestEconomyPreset(draft.participantLimit, true)}
                      >
                        Применить стандартные награды и взнос
                      </button>
                    </div>
                    {editingTournament?.status === 'draft' && !playoffScheduleOnly && (
                      <DraftFund draft={draft} />
                    )}
                    {editingTournament?.status === 'draft' && !playoffScheduleOnly && (
                      <TournamentPrizeImport
                        limit={draftNumber(draft.participantLimit)}
                        fee={draftNumber(draft.entryFeeCoins)}
                        size={draft.playoffSize}
                        wins={draft.playoffRounds
                          .slice(0, playoffRoundCount(draft.playoffSize))
                          .map((r) => draftNumber(r.winsRequired))}
                        headToHead={draft.regularSource === 'head_to_head'}
                        games={
                          draft.regularSource === 'classic'
                            ? draftNumber(draft.dailyDays)
                            : (draftNumber(draft.participantLimit) - 1) *
                              draftNumber(draft.roundRobinCycles)
                        }
                        disabled={
                          finishing ||
                          economyPresetState === 'loading' ||
                          !!rewardValidationError(draft.regularRewards) ||
                          !!rewardValidationError(draft.playoffRewards)
                        }
                        onApply={(regular, playoff) => {
                          markEconomyCustom();
                          setDraft({
                            ...draft,
                            regularRewards: rewardsDraft(
                              replaceAmounts(parseRewards(draft.regularRewards), regular),
                            ),
                            playoffRewards: rewardsDraft(
                              replaceAmounts(parseRewards(draft.playoffRewards), playoff),
                            ),
                          });
                        }}
                      />
                    )}
                    <RewardsEditor
                      label="регулярки"
                      value={draft.regularRewards}
                      onChange={(regularRewards) => {
                        setDraft({ ...draft, regularRewards });
                        markEconomyCustom();
                      }}
                    />
                    <RewardsEditor
                      label="плей-офф"
                      value={draft.playoffRewards}
                      onChange={(playoffRewards) => {
                        setDraft({ ...draft, playoffRewards });
                        markEconomyCustom();
                      }}
                    />
                  </>
                )}
                {stage === 6 && (
                  <div className="tournament-admin-grid tournament-admin-grid--single">
                    <NotificationEditor
                      reminders={draft.reminderMinutes}
                      overrides={draft.notificationOverrides}
                      onRemindersChange={(reminderMinutes) =>
                        setDraft({ ...draft, reminderMinutes })
                      }
                      onOverridesChange={(notificationOverrides) =>
                        setDraft({ ...draft, notificationOverrides })
                      }
                    />
                    <TournamentAdminField
                      label="Напоминание о дедлайне, минуты"
                      help="За сколько минут до закрытия игрового окна отправить последнее предупреждение."
                    >
                      <input
                        aria-label="Напоминание о дедлайне, минуты"
                        type="number"
                        min="0"
                        max="1440"
                        value={draft.deadlineLeadMinutes}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            deadlineLeadMinutes: editableNumber(event.target.value),
                          })
                        }
                      />
                    </TournamentAdminField>
                    <div className="tournament-admin-note">
                      Если свой текст не задан, игрок получит стандартное уведомление.
                    </div>
                  </div>
                )}
                {stage === 7 && (
                  <div className="tournament-review-card">
                    <strong>{draft.title || 'Без названия'}</strong>
                    <span>
                      {
                        {
                          open: 'Открытая регистрация',
                          approval: 'Заявки с одобрением',
                          invite_only: 'По приглашениям',
                        }[draft.registrationMode]
                      }{' '}
                      · {draft.visibility === 'public' ? 'виден в каталоге' : 'скрытый'}
                    </span>
                    <span>
                      {draft.regularSource === 'head_to_head' ? 'Каждый с каждым' : 'Классика'} ·{' '}
                      {draft.participantLimit} участников · плей-офф {draft.playoffSize}
                    </span>
                    <span>
                      {tournamentTimezoneLabel(draft.timezone)} ·{' '}
                      {draft.startsAt || 'старт не задан'}
                    </span>
                    <span>
                      Изменения сохраняются автоматически. Кнопка ниже сохранит последние правки и
                      опубликует турнир. Регистрация откроется и закроется по указанным датам, а
                      регулярный сезон вы начнёте вручную, когда всё будет готово.
                    </span>
                  </div>
                )}
              </fieldset>
              <div className="modal-actions">
                <div
                  className="tournament-wizard__save-state"
                  role={validationNotice === null && saveState !== 'error' ? 'status' : 'alert'}
                  aria-live={
                    validationNotice === null && saveState !== 'error' ? 'polite' : 'assertive'
                  }
                >
                  {validationNotice !== null && <span>{validationNotice}</span>}
                  {validationNotice === null &&
                    finishing &&
                    (playoffScheduleOnly
                      ? 'Сохраняем расписание…'
                      : editingTournament?.status === 'draft'
                        ? 'Публикуем…'
                        : 'Сохраняем изменения и закрываем…')}
                  {validationNotice === null &&
                    !finishing &&
                    saveState === 'saving' &&
                    'Сохраняем изменения…'}
                  {validationNotice === null &&
                    !finishing &&
                    saveState === 'saved' &&
                    (playoffScheduleOnly
                      ? 'Расписание применится после сохранения'
                      : editingTournament?.status === 'draft'
                        ? 'Черновик сохранён автоматически'
                        : 'Изменения сохранены автоматически')}
                  {validationNotice === null && !finishing && saveState === 'error' && (
                    <>
                      <span>{tournamentSaveErrorMessage(saveError)}</span>
                      {!playoffScheduleOnly && saveQueue.current !== undefined && (
                        <button
                          type="button"
                          className="admin-compact-btn"
                          disabled={!economyReady}
                          onClick={() => {
                            if (economyReady) saveQueue.current?.retry();
                          }}
                        >
                          Повторить сохранение
                        </button>
                      )}
                    </>
                  )}
                  {economyPresetState === 'error' && (
                    <button
                      type="button"
                      className="admin-compact-btn"
                      onClick={() => requestEconomyPreset(draft.participantLimit, true)}
                    >
                      Повторить подбор экономики
                    </button>
                  )}
                </div>
                {!playoffScheduleOnly && stage > 0 && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={finishing}
                    onClick={() => setStage(stage - 1)}
                  >
                    Назад
                  </button>
                )}
                {!playoffScheduleOnly && stage < stages.length - 1 ? (
                  <button
                    type="button"
                    className="modal-primary btn btn--cta"
                    disabled={
                      finishing ||
                      artworkUpload.isPending ||
                      (stage === 0 && (draft.title.trim() === '' || create.isPending))
                    }
                    onClick={() => {
                      if (stage === 0 && editingTournament === null) {
                        if (!createInFlight.current) setPendingInitialCreate(true);
                        return;
                      }
                      try {
                        serializeDraft(draft);
                      } catch (error) {
                        setValidationNotice(
                          error instanceof Error ? error.message : 'Проверьте заполненные поля.',
                        );
                        return;
                      }
                      setValidationNotice(null);
                      const next = stage + 1;
                      setStage(next);
                      setMaxStage((current) => Math.max(current, next));
                    }}
                  >
                    Далее
                  </button>
                ) : (
                  <button
                    type="button"
                    className="modal-primary btn btn--cta"
                    disabled={
                      !draft.title.trim() ||
                      create.isPending ||
                      artworkUpload.isPending ||
                      finishing ||
                      (!playoffScheduleOnly && !economyReady)
                    }
                    onClick={() => void finishWizard()}
                  >
                    {finishing
                      ? playoffScheduleOnly
                        ? 'Сохраняем расписание…'
                        : editingTournament?.status === 'draft'
                          ? 'Публикуем…'
                          : 'Сохраняем и закрываем…'
                      : playoffScheduleOnly
                        ? saveState === 'error'
                          ? 'Повторить сохранение'
                          : 'Сохранить расписание'
                        : editingTournament?.status === 'draft'
                          ? 'Сохранить и опубликовать'
                          : 'Сохранить и закрыть'}
                  </button>
                )}
              </div>
            </section>
            {confirmClose && (
              <div className="modal-backdrop modal-backdrop--nested" role="presentation">
                <section
                  className="modal-card"
                  role="alertdialog"
                  aria-modal="true"
                  aria-label="Закрыть без сохранения?"
                >
                  <h3 className="modal-title">Закрыть без сохранения?</h3>
                  <p className="modal-copy">Последние изменения могут быть потеряны.</p>
                  <div className="modal-actions">
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => setConfirmClose(false)}
                    >
                      Продолжить редактирование
                    </button>
                    <button
                      type="button"
                      className="modal-primary btn btn--cta"
                      onClick={() => closeWizard()}
                    >
                      Закрыть без сохранения
                    </button>
                  </div>
                </section>
              </div>
            )}
          </div>,
          document.body,
        )}
    </section>
  );
}
