export const cityTourPlaces = [
  {
    id: 'yard',
    action: 'Во двор',
    title: 'Дворовый каток',
    copy: 'Здесь начинается твой путь в Любители. Играй ежедневные периоды и забей {target} шайб, чтобы открыть стадион «Центральный».',
  },
  {
    id: 'locker',
    action: 'В раздевалку',
    title: 'Раздевалка',
    copy: 'Здесь можно посмотреть инвентарь и подготовить экипировку перед выходом на лёд.',
  },
  {
    id: 'shop',
    action: 'В магазин',
    title: 'Магазин',
    copy: 'Загляни сюда, когда захочешь пополнить инвентарь. Для первой игры покупки не нужны.',
  },
  {
    id: 'tasks',
    action: 'К заданиям',
    title: 'Задания',
    copy: 'Здесь можно забрать награды. Посмотри подсказки у всех 13 мест на карте и получи одну звезду за знакомство с городом.',
  },
  {
    id: 'chat',
    action: 'Читать ленту',
    title: 'Лента',
    copy: 'Здесь можно узнать новости хоккейного города и общаться с другими игроками.',
  },
  {
    id: 'bank',
    action: 'В банк',
    title: 'Банк',
    copy: 'Здесь находятся пополнение игровой валюты и история операций. Начать играть можно без пополнения.',
  },
  {
    id: 'stadium',
    action: 'На стадион',
    title: 'Стадион «Центральный»',
    copy: 'Следующая ступень твоей карьеры. Он откроется после {target} зачётных шайб в дневной игре. У Любителей появятся дуэли и турниры.',
  },
  {
    id: 'gym',
    action: 'В спортзал',
    title: 'Спортзал',
    copy: 'Жми штангу, чтобы развить силу броска, и бегай на дорожке, чтобы повысить выносливость.',
  },
  {
    id: 'bar',
    action: 'В бар',
    title: 'Бар «4-й период»',
    copy: 'Место для перерыва между играми: знакомься с жителями города и играй с другими хоккеистами.',
  },
  {
    id: 'fame',
    action: 'Понятно',
    title: 'Зал славы',
    copy: 'Здесь появятся лучшие игроки города и их достижения. Раздел в разработке.',
  },
  {
    id: 'bonus',
    action: 'К играм',
    title: 'Бонусные игры',
    copy: 'Короткие игровые испытания для разнообразия. Прогресс к Любителям набирается отдельно – в ежедневной игре.',
  },
  {
    id: 'pro',
    action: 'Понятно',
    title: 'Арена Ультимейт',
    copy: 'Здесь будут проходить матчи профессионалов. Раздел в разработке.',
  },
  {
    id: 'profile',
    action: 'В квартиру',
    title: 'Моя квартира',
    copy: 'Здесь твой профиль, достижения и настройки.',
  },
] as const;
export type TourLocation = (typeof cityTourPlaces)[number]['id'];
export type TourAction =
  | { action: 'view'; location: TourLocation }
  | { action: 'dismiss' | 'finish' };
export interface TourState {
  viewed: string[];
  lastLocation: string;
  completed: boolean;
  gameStarted: boolean;
  eligible: boolean;
  target: number;
  autoShow?: boolean;
}
export interface CityTourApi {
  open: () => Promise<TourState>;
  action: (action: TourAction) => Promise<TourState>;
}
export function applyTourAction(state: TourState, action: TourAction): TourState {
  if (action.action === 'view') {
    const viewed = [...new Set([...state.viewed, action.location])];
    return {
      ...state,
      viewed,
      completed: cityTourPlaces.every((p) => viewed.includes(p.id)),
      lastLocation: action.location,
    };
  }
  if (action.action === 'finish')
    return {
      ...state,
      completed: cityTourPlaces.every((p) => state.viewed.includes(p.id)),
      lastLocation: 'yard',
    };
  return state;
}
