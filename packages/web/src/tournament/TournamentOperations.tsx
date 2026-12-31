import { AvatarImage } from '../components/AvatarImage.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Ellipsis, Pencil, X } from 'lucide-react';
import { ApiError } from '../api/apiFetch.js';
import type { TournamentFixture, TournamentStatus } from '../api/tournament.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { GlassSelect } from '../components/GlassSelect.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import {
  archiveAdminTournament,
  approveAllAdminTournamentApplications,
  approveAdminTournamentParticipant,
  cancelAdminTournament,
  deleteAdminTournamentDraft,
  dispatchAdminTournamentCommunication,
  disqualifyAdminTournamentParticipant,
  duplicateAdminTournament,
  fetchAdminTournamentBracket,
  fetchAdminTournamentDispatches,
  fetchAdminTournamentParticipants,
  fetchAdminTournamentSchedule,
  fetchAdminTournamentStandings,
  fetchAdminTournamentUsers,
  generateAdminTournamentSchedule,
  generateAdminTournamentManualSchedule,
  inviteAdminTournamentParticipant,
  pauseAdminTournament,
  previewAdminTournamentAudience,
  confirmAdminTournamentSeriesWinner,
  rejectAdminTournamentApplication,
  requestAdminTournamentSeriesWinner,
  resolveAdminTournamentNoShow,
  resumeAdminTournament,
  rescheduleAdminTournamentFixture,
  startAdminTournamentRegularSeason,
  shiftAdminTournamentSchedule,
  updateAdminTournamentRewards,
  type AdminTournament,
  type AdminTournamentFixture,
  type AdminTournamentParticipant,
  type AdminTournamentBracketSeries,
  type AdminTournamentSeriesDecision,
} from './adminApi.js';
import { tournamentTimezoneLabel } from './timezoneLabel.js';
import { PlayoffPairScheduleEditor } from './PlayoffPairScheduleEditor.js';
import {
  participantStateLabel,
  paymentStateLabel,
  russianPlural,
  tournamentStatusLabel,
} from './labels.js';
import { TournamentStandingsTable } from './TournamentStandingsTable.js';
import { TournamentPlayoffBracket } from './TournamentPlayoffBracket.js';
import { TournamentScheduleCalendar } from './TournamentScheduleCalendar.js';

type OperationsTab =
  | 'participants'
  | 'schedule'
  | 'standings'
  | 'bracket'
  | 'rewards'
  | 'dispatches';

type ParticipantFilter = 'all' | 'approved' | 'applied' | 'rejected';
type PlayoffSize = 2 | 4 | 8 | 16;

const PLAYOFF_SIZES: PlayoffSize[] = [2, 4, 8, 16];
const MANUAL_SCHEDULE_RECOVERY_ERROR =
  'Не удалось создать календарь. Проверьте число подтверждённых игроков и выбранный размер плей-офф, затем повторите.';

function selectedManualPlayoffSize(approvedCount: number, currentSize: number): PlayoffSize {
  const available = PLAYOFF_SIZES.filter((size) => size <= approvedCount);
  const current = currentSize as PlayoffSize;
  if (available.includes(current)) return current;
  return available[available.length - 1] ?? 2;
}

function playoffSizeLabel(size: PlayoffSize): string {
  return `${size} ${russianPlural(size, 'игрок', 'игрока', 'игроков')}`;
}

const participantFilters: Array<{ id: ParticipantFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'approved', label: 'Подтверждены' },
  { id: 'applied', label: 'Требуют подтверждения' },
  { id: 'rejected', label: 'Отклонены' },
];

const tabs: Array<{ key: OperationsTab; label: string }> = [
  { key: 'participants', label: 'Заявки и оплаты' },
  { key: 'schedule', label: 'Календарь' },
  { key: 'standings', label: 'Таблица' },
  { key: 'bracket', label: 'Сетка' },
  { key: 'rewards', label: 'Награды' },
  { key: 'dispatches', label: 'Рассылки' },
];

function applicationWord(count: number): string {
  return russianPlural(count, 'заявку', 'заявки', 'заявок');
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function approveAllErrorMessage(
  error: Error | null,
  tournament: AdminTournament,
  participants: AdminTournamentParticipant[] | undefined,
  pendingApplicationCount: number,
): string {
  const code = error instanceof ApiError ? error.code : null;
  if (code === 'insufficient_coins') {
    return 'Не удалось принять заявки: у одного или нескольких игроков недостаточно монет для взноса.';
  }
  if (code === 'registration_closed') {
    return 'Заявки нельзя принять: регистрация на турнир уже закрыта.';
  }
  if (code === 'capacity_reached') {
    const details = error instanceof ApiError ? error.details : undefined;
    const approvedFromError = nonNegativeInteger(details?.approvedCount);
    const limitFromError = nonNegativeInteger(details?.participantLimit);
    const slotsFromError = nonNegativeInteger(details?.availableSlots);
    const pendingFromError = nonNegativeInteger(details?.pendingCount);
    const rawLimit = tournament.rules?.config?.participantLimit;
    const localLimit = typeof rawLimit === 'number' ? rawLimit : null;
    const localApprovedCount = participants?.filter(
      (participant) => participant.state === 'approved',
    ).length;
    const approvedCount = approvedFromError ?? localApprovedCount ?? null;
    const participantLimit = limitFromError ?? localLimit;
    const availableSlots =
      slotsFromError ??
      (approvedCount !== null && participantLimit !== null
        ? Math.max(0, participantLimit - approvedCount)
        : null);
    const pendingCount = pendingFromError ?? pendingApplicationCount;
    if (approvedCount !== null && participantLimit !== null && availableSlots !== null) {
      const recommendation =
        availableSlots > 0
          ? `Примите ${availableSlots} ${applicationWord(availableSlots)} по одной или увеличьте максимум участников.`
          : 'Освободите места или увеличьте максимум участников.';
      return `Нельзя принять все заявки: подтверждено ${approvedCount} из ${participantLimit}, свободно ${availableSlots} ${russianPlural(availableSlots, 'место', 'места', 'мест')}, а заявок ${pendingCount}. ${recommendation}`;
    }
    return 'Нельзя принять все заявки: в турнире недостаточно свободных мест. Примите часть заявок по одной или увеличьте максимум участников.';
  }
  return 'Не удалось принять заявки. Обновите страницу и попробуйте ещё раз.';
}

function fixtureDate(value: string | null): Date | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function fixtureTime(value: string | null, timezone: string): string | null {
  const date = fixtureDate(value);
  if (date === null) return null;
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function fixtureTimeRange(fixture: AdminTournamentFixture, timezone: string): string {
  const start = fixtureTime(fixture.scheduledStartsAt, timezone);
  if (start === null) return 'Время не назначено';
  const end = fixtureTime(fixture.windowEndsAt, timezone);
  return end === null ? start : `${start}–${end}`;
}

function fixtureStageLabel(fixture: AdminTournamentFixture): string {
  if (fixture.stage === 'regular') return `${fixture.roundNumber}-й тур`;
  if (fixture.stage === 'tiebreak') return `Тай-брейк · ${fixture.roundNumber}-й раунд`;
  if (fixture.stage === 'third_place') return 'Плей-офф · матч за 3-е место';
  if (fixture.stage === 'playoff') return `Плей-офф · ${fixture.roundNumber}-й раунд`;
  return `Этап · ${fixture.roundNumber}-й раунд`;
}

function fixturePlayersLabel(fixture: AdminTournamentFixture): string {
  const home = fixture.home?.name?.trim();
  const away = fixture.away?.name?.trim();
  return home && away ? `${home} — ${away}` : 'Пара сформируется по итогам предыдущего раунда';
}

function matchdayCountLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  const word =
    lastTwo >= 11 && lastTwo <= 14
      ? 'туров'
      : last === 1
        ? 'тур'
        : last >= 2 && last <= 4
          ? 'тура'
          : 'туров';
  return `${count} ${word}`;
}

function tournamentDate(value: string | null | undefined, timezone: string): string {
  if (!value) return 'Не задано';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Не задано';
  try {
    return `${new Intl.DateTimeFormat('ru-RU', {
      timeZone: timezone,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)} (${tournamentTimezoneLabel(timezone)})`;
  } catch {
    return date.toLocaleString('ru-RU');
  }
}

function currentTournamentLocalDate(timezone: string, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = Number(parts.find((part) => part.type === 'year')?.value);
    const month = Number(parts.find((part) => part.type === 'month')?.value);
    const day = Number(parts.find((part) => part.type === 'day')?.value);
    if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
      return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
    }
  } catch {
    // Fall back to UTC when an old browser does not recognize the tournament timezone.
  }
  return now.toISOString().slice(0, 10);
}

function readableDateOnly(value: string): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function lifecycleDate(value: string | null, timezone: string): string | null {
  if (value === null) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const day = new Intl.DateTimeFormat('ru-RU', {
      timeZone: timezone,
      day: 'numeric',
      month: 'long',
    }).format(date);
    const time = new Intl.DateTimeFormat('ru-RU', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
    return `${day} в ${time} ${tournamentTimezoneLabel(timezone).toLocaleLowerCase('ru-RU')}`;
  } catch {
    return null;
  }
}

function lifecycleMessage(tournament: AdminTournament, timezone: string): string | null {
  const { action, dueAt, approvedParticipantCount, requiredParticipantCount } =
    tournament.lifecycle;
  switch (action) {
    case 'registration_waiting': {
      const due = lifecycleDate(dueAt, timezone);
      return due === null
        ? 'Регистрация откроется автоматически.'
        : `Регистрация откроется ${due}.`;
    }
    case 'registration_open': {
      const due = lifecycleDate(dueAt, timezone);
      return due === null
        ? 'Регистрация открыта. После закрытия календарь создастся автоматически.'
        : `Регистрация открыта до ${due}. После закрытия календарь создастся автоматически.`;
    }
    case 'generate_schedule':
      return 'Регистрация завершена. Календарь создаётся автоматически.';
    case 'block_registration':
      return `Подтверждено ${approvedParticipantCount} из ${requiredParticipantCount}. Уменьшите размер плей-офф, продлите регистрацию или пригласите игроков.`;
    case 'await_manual_regular_start':
      return 'Календарь готов. Регулярный сезон начнётся после вашего подтверждения.';
    case 'regular_active':
      return 'Регулярный сезон идёт. Результаты обновляются после каждой завершённой игры.';
    case 'await_regular_results':
      return 'Плей-офф начнётся автоматически после завершения всех игр.';
    case 'playoff_schedule_missing':
      return 'Укажите дату и время первого раунда плей-офф в настройках турнира.';
    case 'await_playoff_time': {
      const due = lifecycleDate(dueAt, timezone);
      return due === null
        ? 'Плей-офф начнётся автоматически.'
        : `Плей-офф начнётся автоматически ${due}.`;
    }
    case 'start_playoff':
      return 'Плей-офф сформирован по итогам регулярного сезона.';
    case 'playoff_active':
      return 'Плей-офф идёт по расписанию.';
    case 'terminal':
      return 'Турнир завершён. Итоги и награды доступны в разделах турнира.';
    case 'unchanged':
      return tournament.status === 'regular'
        ? 'Регулярный сезон идёт. Результаты обновляются после каждой завершённой игры.'
        : tournament.status === 'playoff'
          ? 'Плей-офф идёт по расписанию.'
          : tournament.status === 'completed'
            ? 'Турнир завершён. Итоги и награды доступны в разделах турнира.'
            : null;
    case 'legacy_requires_audit':
      return 'Турнир создан по старым правилам. Нужна проверка администратора.';
    default:
      return null;
  }
}

function fixtureStatusLabel(status: string, participantsKnown = true): string {
  if (!participantsKnown && ['conditional', 'scheduled', 'open', 'active'].includes(status)) {
    return 'Ожидает определения пары';
  }
  const labels: Record<string, string> = {
    conditional: 'Если серия продолжится',
    scheduled: 'Запланирована',
    open: 'Можно начинать',
    active: 'Идёт игра',
    completed: 'Завершена',
    settled: 'Завершена',
    cancelled: 'Отменена',
    forfeit: 'Технический результат',
    blocked: 'Ожидает решения',
    paused: 'Приостановлена',
    needs_reschedule: 'Нужно назначить новое время',
    needs_admin_decision: 'Нужно решение администратора',
  };
  return labels[status] ?? 'Статус уточняется';
}

function AdminScheduleFixtureCard({
  fixture,
  timezone,
  onSelect,
}: {
  fixture: AdminTournamentFixture;
  timezone: string;
  onSelect: (fixture: AdminTournamentFixture) => void;
}): JSX.Element {
  const players = fixturePlayersLabel(fixture);
  const participantsKnown = fixture.home !== null && fixture.away !== null;
  const presentationStatus =
    participantsKnown || fixture.status === 'cancelled' ? fixture.status : 'conditional';
  const showScore =
    participantsKnown && ['active', 'completed', 'settled', 'forfeit'].includes(fixture.status);
  return (
    <button
      type="button"
      className="tournament-schedule-fixture"
      aria-label={`Игра №${fixture.fixtureNumber}: ${players}`}
      onClick={() => onSelect(fixture)}
    >
      <span className="tournament-schedule-fixture__heading">
        <span>Игра №{fixture.fixtureNumber}</span>
        <span className={`tournament-schedule-fixture__status is-${presentationStatus}`}>
          {fixtureStatusLabel(fixture.status, participantsKnown)}
        </span>
      </span>
      <strong>{players}</strong>
      <span className="tournament-schedule-fixture__meta">
        <span>{fixtureStageLabel(fixture)}</span>
        <span>{fixtureTimeRange(fixture, timezone)}</span>
        {showScore && (
          <span>
            Счёт {fixture.score.home}:{fixture.score.away}
          </span>
        )}
      </span>
    </button>
  );
}

function dispatchKindLabel(kind: unknown): string {
  const labels: Record<string, string> = {
    push: 'Уведомление на телефон',
    direct_message: 'Личные сообщения',
    official_news: 'Официальные новости',
  };
  return labels[String(kind)] ?? 'Рассылка';
}

function dispatchStatusLabel(status: unknown): string {
  const labels: Record<string, string> = {
    pending: 'Готовится',
    processing: 'Отправляется',
    sending: 'Отправляется',
    sent: 'Отправлена',
    partial: 'Отправлена частично',
    partially_failed: 'Отправлена частично',
    failed: 'Ошибка отправки',
  };
  return labels[String(status)] ?? 'Статус уточняется';
}

function participantPaymentLabel(state: string, coins: number): string {
  if (coins === 0 || state === 'not_required') return 'Без взноса';
  return `Взнос: ${coins} монет · ${paymentStateLabel(state, coins)}`;
}

type RewardStage = 'regular' | 'playoff';
type RewardRow = { place: number; experience: number; coins: number; stars: number };

function tournamentRewardRows(tournament: AdminTournament, stage: RewardStage): RewardRow[] {
  const stageRewards =
    typeof tournament.rules?.stageRewards === 'object' &&
    tournament.rules.stageRewards !== null &&
    !Array.isArray(tournament.rules.stageRewards)
      ? (tournament.rules.stageRewards as Record<string, unknown>)
      : {};
  const rows = Array.isArray(stageRewards[stage]) ? stageRewards[stage] : [];
  return rows.flatMap((value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
    const row = value as Record<string, unknown>;
    const place = Number(row.place);
    if (!Number.isInteger(place) || place < 1) return [];
    return [
      {
        place,
        experience: Math.max(0, Number(row.experience) || 0),
        coins: Math.max(0, Number(row.coins) || 0),
        stars: Math.max(0, Number(row.stars) || 0),
      },
    ];
  });
}

function RewardStageTable({
  title,
  rows,
  editing,
  paid,
  onChange,
}: {
  title: string;
  rows: RewardRow[];
  editing: boolean;
  paid: boolean;
  onChange: (rows: RewardRow[]) => void;
}): JSX.Element {
  const change = (index: number, field: keyof RewardRow, value: number) => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)));
  };
  return (
    <section className="tournament-operation-rewards">
      <div className="tournament-operation-rewards__heading">
        <strong>{title}</strong>
        <span>{paid ? 'Выплачены' : 'Ещё не выплачены'}</span>
      </div>
      {rows.length === 0 && !editing && (
        <div className="tournament-admin-empty">Призы пока не назначены.</div>
      )}
      {rows.length > 0 && (
        <div className="tournament-operation-rewards__table">
          <div className="tournament-operation-rewards__labels">
            <span>Место</span>
            <span>Опыт</span>
            <span>Монеты</span>
            <span>Звёзды</span>
            <span />
          </div>
          {rows.map((row, index) => (
            <div key={`${row.place}:${index}`} className="tournament-operation-rewards__row">
              {(['place', 'experience', 'coins', 'stars'] as const).map((field) =>
                editing && !paid ? (
                  <input
                    key={field}
                    type="number"
                    min={field === 'place' ? 1 : 0}
                    aria-label={`${title}: ${field} ${index + 1}`}
                    value={row[field]}
                    onChange={(event) => change(index, field, Number(event.target.value))}
                  />
                ) : (
                  <span key={field}>{row[field]}</span>
                ),
              )}
              {editing && !paid ? (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Удалить награду: ${title}, место ${row.place}`}
                  onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
                >
                  <X size={13} />
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
      )}
      {editing && !paid && (
        <button
          type="button"
          className="admin-compact-btn"
          onClick={() =>
            onChange([...rows, { place: rows.length + 1, experience: 0, coins: 0, stars: 0 }])
          }
        >
          Добавить место
        </button>
      )}
    </section>
  );
}

export function TournamentOperations({
  tournament,
  onBack,
  onEdit,
  onRemoved,
  onTournamentUpdated,
  notice,
}: {
  tournament: AdminTournament;
  onBack: () => void;
  onEdit: (stage?: number, scheduleOnly?: boolean) => void;
  onRemoved: () => void;
  onTournamentUpdated?: () => Promise<void> | void;
  notice?: string | null;
}): JSX.Element {
  const client = useQueryClient();
  const [tab, setTab] = useState<OperationsTab>('participants');
  const [status, setStatus] = useState(tournament.status);
  useEffect(() => setStatus(tournament.status), [tournament.status]);
  const approvedParticipantCount = tournament.lifecycle.approvedParticipantCount;
  const configuredPlayoffSize = Number(tournament.rules?.config?.playoffSize ?? 0);
  const [manualScheduleRecoveryOpen, setManualScheduleRecoveryOpen] = useState(false);
  const [manualScheduleRecoveryError, setManualScheduleRecoveryError] = useState<string | null>(
    null,
  );
  const [manualPlayoffSize, setManualPlayoffSize] = useState<PlayoffSize>(() =>
    selectedManualPlayoffSize(approvedParticipantCount, configuredPlayoffSize),
  );
  const [scheduleShiftOpen, setScheduleShiftOpen] = useState(false);
  const [scheduleShiftDate, setScheduleShiftDate] = useState('');
  const [scheduleShiftError, setScheduleShiftError] = useState<string | null>(null);
  useEffect(() => {
    setManualPlayoffSize(
      selectedManualPlayoffSize(approvedParticipantCount, configuredPlayoffSize),
    );
  }, [approvedParticipantCount, configuredPlayoffSize]);
  const [reason, setReason] = useState('Решение администратора');
  const [participantFilter, setParticipantFilter] = useState<ParticipantFilter>('all');
  const [rejectingApplication, setRejectingApplication] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [disqualifyingParticipant, setDisqualifyingParticipant] = useState(false);
  const [disqualificationReason, setDisqualificationReason] = useState('');
  const [selectedFixture, setSelectedFixture] = useState<AdminTournamentFixture | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<AdminTournamentBracketSeries | null>(null);
  const [seriesWinnerParticipantId, setSeriesWinnerParticipantId] = useState('');
  const [seriesDecisionReason, setSeriesDecisionReason] = useState('');
  const [preparedSeriesDecision, setPreparedSeriesDecision] =
    useState<AdminTournamentSeriesDecision | null>(null);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [absent, setAbsent] = useState<'home' | 'away' | 'both'>('home');
  const [audience, setAudience] = useState<'approved' | 'all_participants' | 'all_players'>(
    'approved',
  );
  const [dispatchKind, setDispatchKind] = useState<'push' | 'direct_message' | 'official_news'>(
    'push',
  );
  const [dispatchBody, setDispatchBody] = useState('');
  const [includeTournamentButton, setIncludeTournamentButton] = useState(false);
  const dispatchInFlightRef = useRef(false);
  const dispatchSequenceRef = useRef(0);
  const [inviteSearch, setInviteSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [selectedParticipant, setSelectedParticipant] = useState<AdminTournamentParticipant | null>(
    null,
  );
  const [editingRewards, setEditingRewards] = useState(false);
  const [lifecycleFeedback, setLifecycleFeedback] = useState<string | null>(null);
  const [lifecycleFailed, setLifecycleFailed] = useState(false);
  const [rewardRevision, setRewardRevision] = useState(tournament.revision);
  const [regularRewards, setRegularRewards] = useState(() =>
    tournamentRewardRows(tournament, 'regular'),
  );
  const [playoffRewards, setPlayoffRewards] = useState(() =>
    tournamentRewardRows(tournament, 'playoff'),
  );
  const participantsKey = ['admin', 'tournaments', tournament.id, 'participants'] as const;
  const scheduleKey = ['admin', 'tournaments', tournament.id, 'schedule'] as const;
  const standingsKey = ['admin', 'tournaments', tournament.id, 'standings'] as const;
  const bracketKey = ['admin', 'tournaments', tournament.id, 'bracket'] as const;
  const dispatchesKey = ['admin', 'tournaments', tournament.id, 'dispatches'] as const;

  const participants = useQuery({
    queryKey: participantsKey,
    queryFn: () => fetchAdminTournamentParticipants(tournament.id),
    enabled: tab === 'participants' || tab === 'bracket',
  });
  const pendingApplicationCount =
    participants.data?.participants.filter((participant) => participant.state === 'applied')
      .length ??
    tournament.pendingApplicationCount ??
    0;
  const filteredParticipants =
    participants.data?.participants.filter(
      (participant) => participantFilter === 'all' || participant.state === participantFilter,
    ) ?? [];
  const schedule = useQuery({
    queryKey: scheduleKey,
    queryFn: () => fetchAdminTournamentSchedule(tournament.id),
    enabled: tab === 'schedule',
  });
  const standings = useQuery({
    queryKey: standingsKey,
    queryFn: () => fetchAdminTournamentStandings(tournament.id),
    enabled: tab === 'standings',
  });
  const bracket = useQuery({
    queryKey: bracketKey,
    queryFn: () => fetchAdminTournamentBracket(tournament.id),
    enabled: tab === 'bracket',
  });
  const audiencePreview = useQuery({
    queryKey: ['admin', 'tournaments', tournament.id, 'audience', audience],
    queryFn: () => previewAdminTournamentAudience(tournament.id, audience),
    enabled: tab === 'dispatches',
  });
  const dispatches = useQuery({
    queryKey: dispatchesKey,
    queryFn: () => fetchAdminTournamentDispatches(tournament.id),
    enabled: tab === 'dispatches',
  });
  const invitedUsers = useQuery({
    queryKey: ['admin', 'tournament-invite-search', inviteSearch],
    queryFn: () => fetchAdminTournamentUsers(inviteSearch),
    enabled:
      tab === 'participants' &&
      ['draft', 'registration', 'registration_blocked'].includes(status) &&
      inviteSearch.trim().length >= 2,
  });

  const refreshOperations = () => {
    void client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
    void client.invalidateQueries({ queryKey: ['admin', 'tournaments', tournament.id] });
  };
  const openManualScheduleRecovery = () => {
    setManualScheduleRecoveryError(null);
    setManualScheduleRecoveryOpen(true);
  };
  const closeManualScheduleRecovery = () => {
    setManualScheduleRecoveryError(null);
    setManualScheduleRecoveryOpen(false);
  };
  const lifecycle = useMutation({
    mutationFn: (
      action: 'generate' | 'manual_generate' | 'start_regular',
    ): Promise<{
      tournamentId: string;
      status: string;
      participantCount?: number;
      matchdayCount?: number;
      roundCount?: number;
      fixtureCount?: number;
    }> => {
      if (action === 'generate')
        return generateAdminTournamentSchedule(tournament.id, tournament.revision);
      if (action === 'manual_generate') {
        return generateAdminTournamentManualSchedule(
          tournament.id,
          tournament.revision,
          manualPlayoffSize,
        );
      }
      return startAdminTournamentRegularSeason(tournament.id);
    },
    onMutate: (action) => {
      setLifecycleFeedback(null);
      setLifecycleFailed(false);
      if (action === 'manual_generate') setManualScheduleRecoveryError(null);
    },
    onSuccess: async (result, action) => {
      if (
        typeof result === 'object' &&
        result !== null &&
        typeof (result as { status?: unknown }).status === 'string'
      ) {
        setStatus((result as { status: string }).status);
      }
      if (
        (action === 'generate' || action === 'manual_generate') &&
        typeof result === 'object' &&
        result !== null
      ) {
        const generated = result as {
          status?: string;
          participantCount?: number;
          matchdayCount?: number;
          fixtureCount?: number;
        };
        if (generated.status === 'registration_blocked') {
          setLifecycleFeedback(
            `Календарь не создан: подтверждено только ${generated.participantCount ?? 0} участников. Проверьте заявки и размер плей-офф.`,
          );
        } else if ((generated.matchdayCount ?? 0) > 0) {
          const matchdayCount = generated.matchdayCount ?? 0;
          setLifecycleFeedback(
            generated.fixtureCount === 0
              ? `Календарь создан: ${matchdayCountLabel(matchdayCount)}.`
              : `Календарь создан: ${matchdayCount} игровых дней, ${generated.fixtureCount} матчей.`,
          );
        }
      }
      if (action === 'start_regular') {
        setLifecycleFeedback('Регулярный сезон начался.');
      }
      if (action === 'manual_generate') closeManualScheduleRecovery();
      refreshOperations();
      await onTournamentUpdated?.();
    },
    onError: (_error, action) => {
      if (action === 'manual_generate') {
        setManualScheduleRecoveryError(MANUAL_SCHEDULE_RECOVERY_ERROR);
        return;
      }
      setLifecycleFailed(true);
      setLifecycleFeedback(
        action === 'start_regular'
          ? 'Не удалось начать регулярный сезон. Обновите страницу и попробуйте ещё раз.'
          : 'Не удалось создать календарь. Проверьте подтверждённые заявки, даты и настройки турнира.',
      );
    },
  });
  const refreshTournamentAfterRosterMutation = async () => {
    await client.invalidateQueries({ queryKey: ['admin', 'tournaments'] });
    await client.invalidateQueries({ queryKey: ['admin', 'tournaments', 'pending-applications'] });
    await onTournamentUpdated?.();
  };
  const shiftSchedule = useMutation({
    mutationFn: () =>
      shiftAdminTournamentSchedule(tournament.id, {
        expectedRevision: tournament.revision,
        firstMatchdayLocalDate: scheduleShiftDate,
      }),
    onMutate: () => setScheduleShiftError(null),
    onSuccess: async () => {
      setScheduleShiftOpen(false);
      setScheduleShiftDate('');
      void client.invalidateQueries({ queryKey: scheduleKey });
      refreshOperations();
      await onTournamentUpdated?.();
    },
    onError: (error) => {
      setScheduleShiftError(
        error instanceof ApiError
          ? error.message
          : 'Не удалось перенести расписание. Обновите данные и повторите.',
      );
    },
  });
  const approve = useMutation({
    mutationFn: (participantId: string) =>
      approveAdminTournamentParticipant(tournament.id, participantId),
    onSuccess: async () => {
      setSelectedParticipant(null);
      await refreshTournamentAfterRosterMutation();
      await client.invalidateQueries({ queryKey: participantsKey });
    },
  });
  const approveAll = useMutation({
    mutationFn: () => approveAllAdminTournamentApplications(tournament.id),
    onSuccess: async () => {
      await refreshTournamentAfterRosterMutation();
      await client.invalidateQueries({ queryKey: participantsKey });
    },
  });
  const rejectApplication = useMutation({
    mutationFn: (participantId: string) =>
      rejectAdminTournamentApplication(tournament.id, participantId, rejectionReason.trim()),
    onSuccess: async () => {
      setSelectedParticipant(null);
      setRejectingApplication(false);
      setRejectionReason('');
      await refreshTournamentAfterRosterMutation();
      await client.invalidateQueries({ queryKey: participantsKey });
    },
  });
  const disqualify = useMutation({
    mutationFn: (participantId: string) =>
      disqualifyAdminTournamentParticipant(
        tournament.id,
        participantId,
        disqualificationReason.trim(),
      ),
    onSuccess: async () => {
      setSelectedParticipant(null);
      setDisqualifyingParticipant(false);
      setDisqualificationReason('');
      await refreshTournamentAfterRosterMutation();
      await client.invalidateQueries({ queryKey: participantsKey });
    },
  });
  const reschedule = useMutation({
    mutationFn: () =>
      rescheduleAdminTournamentFixture(tournament.id, selectedFixture!.id, {
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        reason,
      }),
    onSuccess: () => {
      setSelectedFixture(null);
      void client.invalidateQueries({ queryKey: scheduleKey });
    },
  });
  const noShow = useMutation({
    mutationFn: () =>
      resolveAdminTournamentNoShow(tournament.id, selectedFixture!.id, { absent, reason }),
    onSuccess: () => {
      setSelectedFixture(null);
      void client.invalidateQueries({ queryKey: scheduleKey });
    },
  });
  const requestSeriesWinner = useMutation({
    mutationFn: () =>
      requestAdminTournamentSeriesWinner(tournament.id, selectedSeries!.id, {
        winnerParticipantId: seriesWinnerParticipantId,
        reason: seriesDecisionReason.trim(),
        idempotencyKey: `${tournament.id}:${selectedSeries!.id}:${Date.now()}`,
      }),
    onSuccess: setPreparedSeriesDecision,
  });
  const confirmSeriesWinner = useMutation({
    mutationFn: () =>
      confirmAdminTournamentSeriesWinner(
        tournament.id,
        selectedSeries!.id,
        preparedSeriesDecision!.id,
      ),
    onSuccess: () => {
      setSelectedSeries(null);
      setSeriesWinnerParticipantId('');
      setSeriesDecisionReason('');
      setPreparedSeriesDecision(null);
      void client.invalidateQueries({ queryKey: bracketKey });
      void client.invalidateQueries({ queryKey: scheduleKey });
    },
  });
  const dispatch = useMutation({
    mutationFn: (idempotencyKey: string) =>
      dispatchAdminTournamentCommunication(tournament.id, {
        idempotencyKey,
        kind: dispatchKind,
        audience,
        title: `Турнир: ${tournament.title}`,
        body: dispatchBody,
        includeTournamentButton,
      }),
    onSuccess: () => {
      setDispatchBody('');
      setIncludeTournamentButton(false);
      void client.invalidateQueries({ queryKey: dispatchesKey });
    },
    onSettled: () => {
      dispatchInFlightRef.current = false;
    },
  });
  const submitDispatch = () => {
    if (dispatchInFlightRef.current || !dispatchBody.trim()) return;
    dispatchInFlightRef.current = true;
    const sequence = dispatchSequenceRef.current++;
    dispatch.mutate(`${tournament.id}:${Date.now()}:${sequence}`);
  };
  const duplicate = useMutation({
    mutationFn: () =>
      duplicateAdminTournament(tournament.id, {
        title: `Копия: ${tournament.title}`,
      }),
    onSuccess: refreshOperations,
  });
  const removeDraft = useMutation({
    mutationFn: () => deleteAdminTournamentDraft(tournament.id),
    onSuccess: () => {
      refreshOperations();
      onRemoved();
    },
  });
  const cancel = useMutation({
    mutationFn: () => cancelAdminTournament(tournament.id, tournament.revision),
    onSuccess: (result) => {
      if (typeof result === 'object' && result !== null && 'status' in result) {
        setStatus(String(result.status));
      }
      refreshOperations();
    },
  });
  const archive = useMutation({
    mutationFn: () => archiveAdminTournament(tournament.id),
    onSuccess: () => {
      setStatus('archived');
      refreshOperations();
    },
  });
  const invite = useMutation({
    mutationFn: (userId: string) => inviteAdminTournamentParticipant(tournament.id, userId),
    onSuccess: async () => {
      setInviteSearch('');
      await refreshTournamentAfterRosterMutation();
      await client.invalidateQueries({ queryKey: participantsKey });
    },
  });
  const pause = useMutation({
    mutationFn: () => pauseAdminTournament(tournament.id, reason),
    onSuccess: () => {
      setStatus('paused');
      refreshOperations();
    },
  });
  const resume = useMutation({
    mutationFn: () => resumeAdminTournament(tournament.id, reason),
    onSuccess: (result) => {
      setStatus(result.status);
      refreshOperations();
    },
  });
  const rewards = useMutation({
    mutationFn: () =>
      updateAdminTournamentRewards(tournament.id, rewardRevision, {
        ...(tournament.rewardEditability?.regular !== 'paid' ? { regular: regularRewards } : {}),
        ...(tournament.rewardEditability?.playoff !== 'paid' ? { playoff: playoffRewards } : {}),
      }),
    onSuccess: ({ tournament: updated }) => {
      setRewardRevision(updated.revision);
      setRegularRewards(tournamentRewardRows(updated, 'regular'));
      setPlayoffRewards(tournamentRewardRows(updated, 'playoff'));
      setEditingRewards(false);
      refreshOperations();
    },
  });

  const panelIsEmpty =
    (tab === 'schedule' &&
      !schedule.isLoading &&
      !schedule.isError &&
      schedule.data?.fixtures.length === 0 &&
      (schedule.data.matchdays?.length ?? 0) === 0) ||
    (tab === 'standings' && standings.data?.standings.length === 0) ||
    (tab === 'bracket' && bracket.data?.series.length === 0);
  const canEditRules = ['draft', 'registration', 'registration_blocked'].includes(status);
  const canEditPlayoffSchedule = ['regular', 'playoff'].includes(status);
  const tournamentTimezone = String(tournament.rules?.config?.timezone ?? 'Europe/Moscow');
  const minimumScheduleShiftDate = currentTournamentLocalDate(tournamentTimezone);
  const currentLifecycleMessage = lifecycleMessage(tournament, tournamentTimezone);
  const canGenerateBlockedHeadToHeadSchedule =
    tournament.regularSource === 'head_to_head' &&
    status === 'registration_blocked' &&
    tournament.lifecycle.action === 'block_registration' &&
    tournament.lifecycle.approvedParticipantCount >= 2;
  const incidentStatuses = new Set([
    'paused',
    'blocked',
    'needs_reschedule',
    'needs_admin_decision',
  ]);
  const incidentFixtures =
    schedule.data?.fixtures.filter((fixture) => incidentStatuses.has(fixture.status)) ?? [];
  const calendarAdminFixtures = schedule.data?.fixtures ?? [];
  const calendarFixtureById = new Map(
    calendarAdminFixtures.map((fixture) => [fixture.id, fixture]),
  );
  const calendarFixtures: TournamentFixture[] = calendarAdminFixtures.map((fixture) => ({
    ...fixture,
    venueMode: 'home_selected',
  }));
  const calendarStatus: TournamentStatus = [
    'registration',
    'registration_blocked',
    'scheduling',
    'regular',
    'playoff',
    'paused',
    'completed',
    'cancelled',
  ].includes(status)
    ? (status as TournamentStatus)
    : 'registration';

  return (
    <section className="tournament-operations">
      <div className="tournament-operations__header">
        <button
          type="button"
          className="icon-btn"
          aria-label="Назад к турнирам"
          title="Назад к турнирам"
          onClick={onBack}
        >
          <ArrowLeft size={17} />
        </button>
        <div className="tournament-operations__heading">
          <span>{tournamentStatusLabel(status)}</span>
          <h2>{tournament.title}</h2>
        </div>
        <div className="tournament-operations__actions">
          <button
            type="button"
            className="icon-btn tournament-operations__actions-trigger"
            aria-label="Действия турнира"
            title="Действия турнира"
            onClick={() => setActionsOpen(true)}
          >
            <Ellipsis size={18} />
          </button>
        </div>
      </div>
      {(notice || lifecycleFeedback) && (
        <div className="tournament-operations__notice" role={lifecycleFailed ? 'alert' : 'status'}>
          {notice ?? lifecycleFeedback}
        </div>
      )}
      {currentLifecycleMessage !== null && (
        <section className="tournament-lifecycle-panel" aria-live="polite">
          <p>{currentLifecycleMessage}</p>
          {status === 'scheduling' &&
            tournament.lifecycle.action === 'await_manual_regular_start' && (
              <button
                type="button"
                className="btn tournament-lifecycle-panel__primary-action"
                disabled={lifecycle.isPending}
                onClick={() => lifecycle.mutate('start_regular')}
              >
                {lifecycle.isPending ? 'Начинаем регулярный сезон…' : 'Начать регулярный сезон'}
              </button>
            )}
          {tournament.lifecycle.action === 'playoff_schedule_missing' && (
            <button type="button" className="admin-compact-btn" onClick={() => onEdit(3, true)}>
              Настроить расписание плей-офф
            </button>
          )}
          {canGenerateBlockedHeadToHeadSchedule && (
            <button
              type="button"
              className="admin-compact-btn"
              disabled={lifecycle.isPending}
              onClick={openManualScheduleRecovery}
            >
              {lifecycle.isPending ? 'Создаём календарь…' : 'Создать календарь'}
            </button>
          )}
        </section>
      )}
      <SegmentedTabs
        ariaLabel="Управление турниром"
        activeTab={tab}
        items={tabs.map((item) => ({
          id: item.key,
          label:
            item.key === 'participants' && pendingApplicationCount > 0
              ? `${item.label} (${pendingApplicationCount})`
              : item.label,
        }))}
        onChange={setTab}
        scrollable
      />
      <div
        className={
          panelIsEmpty ? 'tournament-operations__empty-panel' : 'glass tournament-operations__panel'
        }
      >
        {tab === 'participants' && (
          <>
            {['draft', 'registration', 'registration_blocked'].includes(status) && (
              <div className="tournament-player-search">
                <input
                  type="search"
                  aria-label="Найти игрока"
                  placeholder="Имя или номер профиля в Telegram/VK"
                  value={inviteSearch}
                  onChange={(event) => setInviteSearch(event.target.value)}
                />
                {inviteSearch.trim().length >= 2 && (
                  <div className="tournament-player-search__results">
                    {invitedUsers.isLoading && <span>Ищем игроков…</span>}
                    {invitedUsers.data?.users.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        aria-label={`Пригласить ${user.displayName}`}
                        disabled={user.isBlocked || invite.isPending}
                        onClick={() => invite.mutate(user.id)}
                      >
                        {user.avatarUrl ? (
                          <AvatarImage src={user.avatarUrl} alt="" />
                        ) : (
                          <span aria-hidden="true">{user.displayName.slice(0, 1)}</span>
                        )}
                        <strong>{user.displayName}</strong>
                        <span>Пригласить</span>
                      </button>
                    ))}
                    {invitedUsers.isSuccess && invitedUsers.data.users.length === 0 && (
                      <span>Игроки не найдены.</span>
                    )}
                  </div>
                )}
              </div>
            )}
            <SegmentedTabs
              ariaLabel="Фильтр заявок"
              activeTab={participantFilter}
              items={participantFilters}
              onChange={setParticipantFilter}
              scrollable
            />
            {pendingApplicationCount > 0 &&
              ['registration', 'registration_blocked'].includes(status) && (
                <button
                  type="button"
                  className="admin-compact-btn admin-compact-btn--primary tournament-approve-all"
                  disabled={approveAll.isPending}
                  onClick={() => approveAll.mutate()}
                >
                  Принять все заявки ({pendingApplicationCount})
                </button>
              )}
            {approveAll.isSuccess && (
              <div className="tournament-dispatch-feedback" role="status">
                Принято заявок: {approveAll.data.approvedCount}.
              </div>
            )}
            {approveAll.isError && (
              <div
                className="tournament-dispatch-feedback tournament-dispatch-feedback--error"
                role="alert"
              >
                {approveAllErrorMessage(
                  approveAll.error,
                  tournament,
                  participants.data?.participants,
                  pendingApplicationCount,
                )}
              </div>
            )}
            {filteredParticipants.map((participant) => (
              <button
                key={participant.id}
                type="button"
                className="tournament-participant-admin-row"
                aria-label={`Управление: ${participant.display_name}`}
                onClick={() => {
                  setSelectedParticipant(participant);
                  setRejectingApplication(false);
                  setRejectionReason('');
                  setDisqualifyingParticipant(false);
                  setDisqualificationReason('');
                }}
              >
                <div className="tournament-participant-admin-row__identity">
                  <strong>{participant.display_name}</strong>
                  <span>
                    {participantStateLabel(participant.state)} ·{' '}
                    {participantPaymentLabel(
                      participant.entry_fee_state,
                      participant.entry_fee_coins,
                    )}
                  </span>
                </div>
                <span className="tournament-participant-admin-row__manage">Управление</span>
              </button>
            ))}
            {participants.data?.participants.length === 0 && (
              <div className="tournament-admin-empty">Заявок пока нет.</div>
            )}
            {(participants.data?.participants.length ?? 0) > 0 &&
              filteredParticipants.length === 0 && (
                <div className="tournament-admin-empty">В этом разделе заявок нет.</div>
              )}
          </>
        )}
        {tab === 'schedule' && (
          <>
            {status === 'playoff' && (
              <PlayoffPairScheduleEditor
                tournamentId={tournament.id}
                onSaved={onTournamentUpdated}
              />
            )}
            <dl className="tournament-operation-dates">
              <div>
                <dt>Открытие регистрации</dt>
                <dd>{tournamentDate(tournament.registrationOpensAt, tournamentTimezone)}</dd>
              </div>
              <div>
                <dt>Закрытие регистрации</dt>
                <dd>{tournamentDate(tournament.registrationClosesAt, tournamentTimezone)}</dd>
              </div>
              <div>
                <dt>Первый тур</dt>
                <dd>{tournamentDate(tournament.startsAt, tournamentTimezone)}</dd>
              </div>
              <div>
                <dt>{tournament.completedAt ? 'Завершён' : 'Плановое окончание'}</dt>
                <dd>
                  {tournamentDate(
                    tournament.completedAt ?? tournament.projectedEndsAt,
                    tournamentTimezone,
                  )}
                </dd>
              </div>
            </dl>
            {canEditRules && (
              <button
                type="button"
                className="admin-compact-btn tournament-operations__quick-edit"
                onClick={() => onEdit(4)}
              >
                Изменить сроки
              </button>
            )}
            {!canEditRules && status !== 'scheduling' && (
              <div className="tournament-operation-hint">
                Календарь уже опубликован. Чтобы изменить время, выберите конкретную игру и укажите
                причину переноса — участники получат уведомление.
              </div>
            )}
            {schedule.isLoading && <div>Загрузка календаря…</div>}
            {schedule.isError && <div role="alert">Не удалось загрузить календарь.</div>}
            {!schedule.isLoading &&
              !schedule.isError &&
              schedule.data?.fixtures.length === 0 &&
              (schedule.data.matchdays?.length ?? 0) === 0 && (
                <div className="tournament-admin-empty">Календарь пока пуст.</div>
              )}
            {incidentFixtures.length > 0 && (
              <section className="tournament-operation-incidents">
                <h3>Требуют решения</h3>
                <p>
                  Эти игры не продолжатся, пока администратор не назначит новое время или исход.
                </p>
                {incidentFixtures.map((fixture) => (
                  <button
                    key={fixture.id}
                    type="button"
                    className="tournament-operation-list-row tournament-operation-list-row--incident"
                    aria-label={`Игра №${fixture.fixtureNumber}: ${fixtureStatusLabel(fixture.status)}`}
                    onClick={() => setSelectedFixture(fixture)}
                  >
                    <strong>Игра №{fixture.fixtureNumber}</strong>
                    <span>
                      {fixture.home?.name ?? 'Соперник не определён'} —{' '}
                      {fixture.away?.name ?? 'Соперник не определён'}
                    </span>
                    <span>{fixtureStatusLabel(fixture.status)}</span>
                  </button>
                ))}
              </section>
            )}
            {(calendarFixtures.length > 0 || (schedule.data?.matchdays?.length ?? 0) > 0) && (
              <TournamentScheduleCalendar
                fixtures={calendarFixtures}
                matchdays={schedule.data?.matchdays ?? []}
                regularSource={tournament.regularSource}
                tournamentStatus={calendarStatus}
                currentUserId={null}
                isParticipant={false}
                timezone={tournamentTimezone}
                rangeStartsAt={tournament.startsAt ?? null}
                rangeEndsAt={tournament.completedAt ?? tournament.projectedEndsAt ?? null}
                playoffStartsAt={calendarFixtures
                  .filter(
                    (fixture) =>
                      ['playoff', 'third_place'].includes(fixture.stage) &&
                      fixture.scheduledStartsAt !== null,
                  )
                  .map((fixture) => fixture.scheduledStartsAt!)}
                fixtureDetailsMode="inline"
                formatDateTime={(value) => tournamentDate(value, tournamentTimezone)}
                renderFixture={(fixture) => {
                  const adminFixture = calendarFixtureById.get(fixture.id);
                  return adminFixture === undefined ? null : (
                    <AdminScheduleFixtureCard
                      key={adminFixture.id}
                      fixture={adminFixture}
                      timezone={tournamentTimezone}
                      onSelect={setSelectedFixture}
                    />
                  );
                }}
              />
            )}
            {selectedFixture !== null && (
              <div className="tournament-operation-editor">
                <strong>Управление игрой №{selectedFixture.fixtureNumber}</strong>
                <input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(event) => setStartsAt(event.target.value)}
                />
                <input
                  type="datetime-local"
                  value={endsAt}
                  onChange={(event) => setEndsAt(event.target.value)}
                />
                <input value={reason} onChange={(event) => setReason(event.target.value)} />
                <button
                  type="button"
                  className="admin-compact-btn"
                  disabled={!startsAt || !endsAt || reason.length < 3 || reschedule.isPending}
                  onClick={() => reschedule.mutate()}
                >
                  Перенести матч
                </button>
                <GlassSelect
                  ariaLabel="Неявка"
                  value={absent}
                  options={[
                    { value: 'home', label: 'Неявка хозяина' },
                    { value: 'away', label: 'Неявка гостя' },
                    { value: 'both', label: 'Двойная неявка' },
                  ]}
                  onChange={setAbsent}
                />
                <button
                  type="button"
                  className="admin-compact-btn admin-compact-btn--danger"
                  disabled={reason.length < 3 || noShow.isPending}
                  onClick={() => noShow.mutate()}
                >
                  Зафиксировать неявку
                </button>
              </div>
            )}
          </>
        )}
        {tab === 'standings' &&
          (standings.data?.standings.length ? (
            <TournamentStandingsTable
              rows={standings.data.standings}
              regularSource={tournament.regularSource}
              playoffSize={Number(tournament.rules?.config?.playoffSize ?? 0)}
              dailyMetric={
                typeof tournament.rules?.config?.dailyMetric === 'string'
                  ? tournament.rules.config.dailyMetric
                  : null
              }
            />
          ) : (
            <div className="tournament-admin-empty">Таблица пуста.</div>
          ))}
        {tab === 'bracket' &&
          (bracket.data?.series.length ? (
            <TournamentPlayoffBracket
              tournamentId={tournament.id}
              currentUserId={null}
              onOpenFixture={() => {}}
              series={bracket.data.series}
              timezone={String(tournament.rules?.config?.timezone ?? 'Europe/Moscow')}
              {...(tournament.playoffFormats === undefined
                ? {}
                : { formats: tournament.playoffFormats })}
              renderSeriesAction={(row) => {
                const higherParticipant = participants.data?.participants.find(
                  (participant) => participant.user_id === row.higher_user_id,
                );
                const lowerParticipant = participants.data?.participants.find(
                  (participant) => participant.user_id === row.lower_user_id,
                );
                const isFinished = ['completed', 'settled'].includes(row.status);
                if (isFinished || !higherParticipant || !lowerParticipant) return null;
                return (
                  <button
                    type="button"
                    className="admin-compact-btn tournament-bracket-series__admin-action"
                    onClick={() => {
                      setSelectedSeries(row);
                      setSeriesWinnerParticipantId(higherParticipant.id);
                      setSeriesDecisionReason('');
                      setPreparedSeriesDecision(null);
                    }}
                  >
                    Решить серию вручную
                  </button>
                );
              }}
            />
          ) : (
            <div className="tournament-admin-empty">Сетка ещё не создана.</div>
          ))}
        {tab === 'rewards' && (
          <div className="tournament-reward-status">
            <div className="tournament-reward-status__header">
              <div>
                <strong>Награды выдаются автоматически.</strong>
                <span>Регулярка — при переходе в плей-офф, плей-офф — после финала.</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Изменить награды"
                title="Изменить награды"
                onClick={() => {
                  if (status === 'draft') onEdit(5);
                  else setEditingRewards((value) => !value);
                }}
              >
                <Pencil size={15} />
              </button>
            </div>
            <RewardStageTable
              title="Регулярный чемпионат"
              rows={regularRewards}
              editing={editingRewards}
              paid={tournament.rewardEditability?.regular === 'paid'}
              onChange={setRegularRewards}
            />
            <RewardStageTable
              title="Плей-офф"
              rows={playoffRewards}
              editing={editingRewards}
              paid={tournament.rewardEditability?.playoff === 'paid'}
              onChange={setPlayoffRewards}
            />
            {editingRewards && status !== 'draft' && (
              <div className="tournament-reward-status__actions">
                <button
                  type="button"
                  className="admin-compact-btn"
                  onClick={() => setEditingRewards(false)}
                  disabled={rewards.isPending}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="admin-compact-btn admin-compact-btn--primary"
                  onClick={() => rewards.mutate()}
                  disabled={rewards.isPending}
                >
                  Сохранить награды
                </button>
              </div>
            )}
            {rewards.isError && (
              <div role="alert">Не удалось сохранить награды. Обновите страницу и повторите.</div>
            )}
          </div>
        )}
        {tab === 'dispatches' && (
          <>
            <label className="tournament-operations__field">
              <span>Аудитория</span>
              <GlassSelect
                ariaLabel="Аудитория"
                value={audience}
                options={[
                  { value: 'approved', label: 'Подтверждённые участники' },
                  { value: 'all_participants', label: 'Все заявки и участники' },
                  { value: 'all_players', label: 'Все игроки' },
                ]}
                onChange={setAudience}
              />
            </label>
            <div className="tournament-dispatch-recipient-count">
              Получателей: {audiencePreview.data?.count ?? '…'}
            </div>
            <label className="tournament-operations__field">
              <span>Способ отправки</span>
              <GlassSelect
                ariaLabel="Способ отправки"
                value={dispatchKind}
                options={[
                  { value: 'push', label: 'Уведомление на телефон' },
                  { value: 'direct_message', label: 'Личные сообщения' },
                  { value: 'official_news', label: 'Новость в официальном канале' },
                ]}
                onChange={setDispatchKind}
              />
            </label>
            <label className="tournament-operations__field">
              <span>Сообщение</span>
              <textarea
                aria-label="Сообщение"
                className="tournament-dispatch-message"
                placeholder="Напишите сообщение участникам"
                value={dispatchBody}
                onChange={(event) => {
                  dispatch.reset();
                  setDispatchBody(event.target.value);
                }}
              />
            </label>
            <label className="tournament-dispatch-tournament-button">
              <input
                type="checkbox"
                checked={includeTournamentButton}
                onChange={(event) => {
                  dispatch.reset();
                  setIncludeTournamentButton(event.target.checked);
                }}
              />
              <span>Кнопка перехода в турнир</span>
            </label>
            <button
              type="button"
              className="admin-compact-btn tournament-dispatch-submit"
              disabled={!dispatchBody.trim() || dispatch.isPending}
              onClick={submitDispatch}
            >
              Отправить рассылку
            </button>
            {dispatch.isError && (
              <div
                className="tournament-dispatch-feedback tournament-dispatch-feedback--error"
                role="alert"
              >
                Не удалось отправить рассылку. Попробуйте ещё раз.
              </div>
            )}
            {dispatch.isSuccess && (
              <div className="tournament-dispatch-feedback" role="status">
                {dispatch.data.failed === 0
                  ? `Рассылка отправлена: ${dispatch.data.delivered} из ${dispatch.data.recipients}.`
                  : `Доставлено ${dispatch.data.delivered} из ${dispatch.data.recipients}. Не удалось отправить: ${dispatch.data.failed}.`}
              </div>
            )}
            {dispatches.data?.dispatches.map((item, index) => (
              <div className="tournament-dispatch-history-row" key={String(item.id ?? index)}>
                {dispatchKindLabel(item.kind)} · {dispatchStatusLabel(item.status)} · доставлено{' '}
                {String(item.delivered_count ?? 0)} / {String(item.recipient_count ?? 0)}
              </div>
            ))}
          </>
        )}
      </div>
      {selectedSeries !== null && (
        <AccessibleModal
          title="Решение по серии"
          ariaLabel="Решение по серии"
          onClose={() => {
            setSelectedSeries(null);
            setSeriesWinnerParticipantId('');
            setSeriesDecisionReason('');
            setPreparedSeriesDecision(null);
          }}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть решение по серии"
              onClick={() => {
                setSelectedSeries(null);
                setSeriesWinnerParticipantId('');
                setSeriesDecisionReason('');
                setPreparedSeriesDecision(null);
              }}
            >
              <X size={16} />
            </button>
          }
        >
          <div className="tournament-series-decision">
            <div className="tournament-series-decision__score">
              <span>Фактический счёт серии</span>
              <strong>
                {selectedSeries.higher_seed_wins}:{selectedSeries.lower_seed_wins}
              </strong>
            </div>
            {preparedSeriesDecision === null ? (
              <>
                <label className="tournament-operations__field">
                  <span>Назначить победителем</span>
                  <GlassSelect
                    ariaLabel="Победитель серии"
                    value={seriesWinnerParticipantId}
                    options={(participants.data?.participants ?? [])
                      .filter(
                        (participant) =>
                          participant.user_id === selectedSeries.higher_user_id ||
                          participant.user_id === selectedSeries.lower_user_id,
                      )
                      .map((participant) => ({
                        value: participant.id,
                        label: participant.display_name,
                      }))}
                    onChange={setSeriesWinnerParticipantId}
                  />
                </label>
                <label className="tournament-operations__field">
                  <span>Причина решения</span>
                  <textarea
                    aria-label="Причина решения"
                    value={seriesDecisionReason}
                    placeholder="Например, игрок дисквалифицирован"
                    onChange={(event) => setSeriesDecisionReason(event.target.value)}
                  />
                </label>
                <p className="modal-copy">
                  Сначала решение будет только подготовлено. Результат серии изменится после
                  отдельного подтверждения.
                </p>
                <button
                  type="button"
                  className="admin-compact-btn admin-compact-btn--danger"
                  disabled={
                    seriesWinnerParticipantId.length === 0 ||
                    seriesDecisionReason.trim().length < 3 ||
                    requestSeriesWinner.isPending
                  }
                  onClick={() => requestSeriesWinner.mutate()}
                >
                  Подготовить решение
                </button>
              </>
            ) : (
              <div className="tournament-series-decision__confirmation">
                <strong>Решение ещё не применено</strong>
                <p>
                  Победителем будет назначен{' '}
                  {participants.data?.participants.find(
                    (participant) => participant.id === preparedSeriesDecision.winnerParticipantId,
                  )?.display_name ?? 'выбранный игрок'}
                  . Фактический счёт {preparedSeriesDecision.factualScore.higherSeedWins}:
                  {preparedSeriesDecision.factualScore.lowerSeedWins} сохранится в истории.
                </p>
                <p>Причина: {preparedSeriesDecision.reason}</p>
                <button
                  type="button"
                  className="admin-compact-btn admin-compact-btn--danger"
                  disabled={confirmSeriesWinner.isPending}
                  onClick={() => confirmSeriesWinner.mutate()}
                >
                  Подтвердить победителя серии
                </button>
              </div>
            )}
            {(requestSeriesWinner.isError || confirmSeriesWinner.isError) && (
              <div role="alert">Не удалось применить решение. Обновите данные и повторите.</div>
            )}
          </div>
        </AccessibleModal>
      )}
      {manualScheduleRecoveryOpen && (
        <AccessibleModal
          title="Создать календарь"
          ariaLabel="Создать календарь"
          onClose={closeManualScheduleRecovery}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть создание календаря"
              onClick={closeManualScheduleRecovery}
            >
              <X size={16} />
            </button>
          }
        >
          <div className="tournament-series-decision">
            <p className="modal-copy">
              Подтверждённые игроки: {approvedParticipantCount}. Перед созданием календаря выберите
              размер плей-офф. Этот выбор станет частью опубликованных правил турнира.
            </p>
            <label className="tournament-operations__field">
              <span>Размер плей-офф</span>
              <GlassSelect
                ariaLabel="Размер плей-офф"
                value={String(manualPlayoffSize)}
                options={PLAYOFF_SIZES.filter((size) => size <= approvedParticipantCount).map(
                  (size) => ({ value: String(size), label: playoffSizeLabel(size) }),
                )}
                onChange={(value) => setManualPlayoffSize(Number(value) as PlayoffSize)}
              />
            </label>
            {manualScheduleRecoveryError !== null && (
              <div className="tournament-operations__recovery-error" role="alert">
                {manualScheduleRecoveryError}
              </div>
            )}
            <div className="modal-actions tournament-operations__recovery-actions">
              <button
                type="button"
                className="modal-primary btn btn--cta"
                disabled={lifecycle.isPending}
                onClick={() => lifecycle.mutate('manual_generate')}
              >
                {lifecycle.isPending
                  ? 'Создаём календарь…'
                  : 'Подтвердить размер плей-офф и создать календарь'}
              </button>
            </div>
          </div>
        </AccessibleModal>
      )}
      {scheduleShiftOpen && (
        <AccessibleModal
          title="Перенести регулярный сезон"
          ariaLabel="Перенести регулярный сезон"
          onClose={() => {
            setScheduleShiftOpen(false);
            setScheduleShiftError(null);
          }}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть перенос расписания"
              onClick={() => {
                setScheduleShiftOpen(false);
                setScheduleShiftError(null);
              }}
            >
              <X size={16} />
            </button>
          }
        >
          <div className="tournament-schedule-shift">
            <p className="modal-copy">
              Укажите новую дату первого тура. Весь регулярный сезон и плей-офф сдвинутся на
              одинаковое число дней. Время игр и интервалы сохранятся.
            </p>
            <dl className="tournament-schedule-shift__summary">
              <div>
                <dt>Текущий первый тур</dt>
                <dd>{tournamentDate(tournament.startsAt, tournamentTimezone)}</dd>
              </div>
            </dl>
            <label className="tournament-operations__field">
              <span>Новая дата первого тура</span>
              <input
                type="date"
                aria-label="Новая дата первого тура"
                min={minimumScheduleShiftDate}
                value={scheduleShiftDate}
                onChange={(event) => setScheduleShiftDate(event.target.value)}
              />
            </label>
            <p className="tournament-schedule-shift__note">
              Можно выбрать сегодняшний или будущий день. Самая ранняя дата —{' '}
              {readableDateOnly(minimumScheduleShiftDate)} Регистрация останется без изменений.
              Перенос доступен только до фактического старта игр.
            </p>
            {scheduleShiftError !== null && (
              <div className="tournament-operations__recovery-error" role="alert">
                {scheduleShiftError}
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="modal-primary btn btn--cta"
                disabled={scheduleShiftDate < minimumScheduleShiftDate || shiftSchedule.isPending}
                onClick={() => shiftSchedule.mutate()}
              >
                {shiftSchedule.isPending ? 'Переносим…' : 'Перенести расписание'}
              </button>
            </div>
          </div>
        </AccessibleModal>
      )}
      {actionsOpen && (
        <AccessibleModal
          title="Действия турнира"
          ariaLabel="Действия турнира"
          onClose={() => setActionsOpen(false)}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть действия турнира"
              onClick={() => setActionsOpen(false)}
            >
              <X size={16} />
            </button>
          }
        >
          <div className="tournament-action-list">
            {canEditRules && (
              <button
                type="button"
                className="admin-compact-btn"
                onClick={() => {
                  setActionsOpen(false);
                  onEdit();
                }}
              >
                Редактировать турнир
              </button>
            )}
            {canEditPlayoffSchedule && (
              <button
                type="button"
                className="admin-compact-btn"
                onClick={() => {
                  setActionsOpen(false);
                  onEdit(3, true);
                }}
              >
                Изменить расписание плей-офф
              </button>
            )}
            {status === 'scheduling' && (
              <button
                type="button"
                className="admin-compact-btn"
                onClick={() => {
                  setActionsOpen(false);
                  setScheduleShiftError(null);
                  setScheduleShiftOpen(true);
                }}
              >
                Перенести регулярный сезон
              </button>
            )}
            <button
              type="button"
              className="admin-compact-btn"
              disabled={duplicate.isPending}
              onClick={() => {
                setActionsOpen(false);
                duplicate.mutate();
              }}
            >
              Дублировать турнир
            </button>
            {canGenerateBlockedHeadToHeadSchedule && (
              <button
                type="button"
                className="admin-compact-btn"
                onClick={() => {
                  setActionsOpen(false);
                  openManualScheduleRecovery();
                }}
              >
                Создать календарь
              </button>
            )}
            {!['draft', 'paused', 'completed', 'cancelled', 'archived'].includes(status) && (
              <button
                type="button"
                className="admin-compact-btn"
                disabled={reason.length < 3 || pause.isPending}
                onClick={() => {
                  setActionsOpen(false);
                  pause.mutate();
                }}
              >
                Приостановить турнир
              </button>
            )}
            {status === 'paused' && (
              <button
                type="button"
                className="admin-compact-btn"
                disabled={reason.length < 3 || resume.isPending}
                onClick={() => {
                  setActionsOpen(false);
                  resume.mutate();
                }}
              >
                Возобновить турнир
              </button>
            )}
            {!['cancelled', 'completed', 'archived'].includes(status) &&
              (status !== 'draft' || tournament.participantCount > 0) && (
                <button
                  type="button"
                  className="admin-compact-btn admin-compact-btn--danger"
                  disabled={cancel.isPending}
                  onClick={() => {
                    setActionsOpen(false);
                    cancel.mutate();
                  }}
                >
                  Отменить турнир
                </button>
              )}
            {['cancelled', 'completed'].includes(status) && (
              <button
                type="button"
                className="admin-compact-btn"
                disabled={archive.isPending}
                onClick={() => {
                  setActionsOpen(false);
                  archive.mutate();
                }}
              >
                Архивировать турнир
              </button>
            )}
            {status === 'draft' && tournament.participantCount === 0 && (
              <button
                type="button"
                className="admin-compact-btn admin-compact-btn--danger"
                disabled={removeDraft.isPending}
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  setActionsOpen(false);
                  removeDraft.mutate();
                }}
              >
                {confirmDelete ? 'Подтвердить удаление черновика' : 'Удалить черновик'}
              </button>
            )}
          </div>
        </AccessibleModal>
      )}
      {selectedParticipant !== null && (
        <AccessibleModal
          title={selectedParticipant.display_name}
          ariaLabel={selectedParticipant.display_name}
          onClose={() => {
            setSelectedParticipant(null);
            setRejectingApplication(false);
            setRejectionReason('');
            setDisqualifyingParticipant(false);
            setDisqualificationReason('');
          }}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть управление участником"
              onClick={() => {
                setSelectedParticipant(null);
                setRejectingApplication(false);
                setRejectionReason('');
                setDisqualifyingParticipant(false);
                setDisqualificationReason('');
              }}
            >
              <X size={16} />
            </button>
          }
        >
          <div className="tournament-participant-actions">
            <p>
              {participantStateLabel(selectedParticipant.state)} ·{' '}
              {participantPaymentLabel(
                selectedParticipant.entry_fee_state,
                selectedParticipant.entry_fee_coins,
              )}
            </p>
            {['applied', 'invited'].includes(selectedParticipant.state) && (
              <button
                type="button"
                className="admin-compact-btn"
                disabled={approve.isPending}
                onClick={() => approve.mutate(selectedParticipant.id)}
              >
                Одобрить заявку
              </button>
            )}
            {selectedParticipant.state === 'applied' && !rejectingApplication && (
              <button
                type="button"
                className="admin-compact-btn admin-compact-btn--danger"
                onClick={() => setRejectingApplication(true)}
              >
                Отклонить заявку
              </button>
            )}
            {selectedParticipant.state === 'applied' && rejectingApplication && (
              <div className="tournament-participant-rejection">
                <label className="tournament-operations__field">
                  <span>Причина отклонения</span>
                  <textarea
                    aria-label="Причина отклонения"
                    value={rejectionReason}
                    placeholder="Напишите причину для игрока"
                    onChange={(event) => setRejectionReason(event.target.value)}
                  />
                </label>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="admin-compact-btn"
                    onClick={() => {
                      setRejectingApplication(false);
                      setRejectionReason('');
                    }}
                  >
                    Назад
                  </button>
                  <button
                    type="button"
                    className="admin-compact-btn admin-compact-btn--danger"
                    disabled={rejectionReason.trim().length < 3 || rejectApplication.isPending}
                    onClick={() => rejectApplication.mutate(selectedParticipant.id)}
                  >
                    Подтвердить отклонение
                  </button>
                </div>
              </div>
            )}
            {selectedParticipant.state === 'approved' && !disqualifyingParticipant && (
              <button
                type="button"
                className="admin-compact-btn admin-compact-btn--danger"
                onClick={() => setDisqualifyingParticipant(true)}
              >
                Дисквалифицировать участника
              </button>
            )}
            {selectedParticipant.state === 'approved' && disqualifyingParticipant && (
              <div className="tournament-participant-rejection">
                <label className="tournament-operations__field">
                  <span>Причина дисквалификации</span>
                  <textarea
                    aria-label="Причина дисквалификации"
                    value={disqualificationReason}
                    placeholder="Напишите причину для игрока"
                    onChange={(event) => setDisqualificationReason(event.target.value)}
                  />
                </label>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="admin-compact-btn"
                    onClick={() => {
                      setDisqualifyingParticipant(false);
                      setDisqualificationReason('');
                    }}
                  >
                    Назад
                  </button>
                  <button
                    type="button"
                    className="admin-compact-btn admin-compact-btn--danger"
                    disabled={disqualificationReason.trim().length < 3 || disqualify.isPending}
                    onClick={() => disqualify.mutate(selectedParticipant.id)}
                  >
                    Подтвердить дисквалификацию
                  </button>
                </div>
              </div>
            )}
          </div>
        </AccessibleModal>
      )}
    </section>
  );
}
