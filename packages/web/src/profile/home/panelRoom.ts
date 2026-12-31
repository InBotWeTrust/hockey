import type { ApartmentTarget } from './apartmentInteractiveObjects.js';

export const panelImage = '/apartment/panel-room-v2.webp';
export const panelBounds = { left: 0, top: 0, width: 1254, height: 1254, viewportWidth: 627 };
export const panelDoor = { x: 12, y: 203, width: 139, height: 860 };

type Target = Omit<ApartmentTarget, 'box'> & {
  focusX?: number;
  box: Pick<ApartmentTarget['box'], 'x' | 'y' | 'width' | 'height'>;
};

export const panelTargets: Target[] = [
  { id: 'profile', page: 'profile', label: 'Свитер: профиль', box: { x: 201, y: 453, width: 98, height: 242 } },
  // Center on the gold cup so the next dock item (phone) is to its right.
  { id: 'rewards', focusX: 419, page: 'rewards', label: 'Полка с кубками: награды', box: { x: 383, y: 426, width: 216, height: 94 } },
  { id: 'friends', page: 'friends', label: 'Телефон: друзья', box: { x: 426, y: 788, width: 84, height: 108 } },
  { id: 'settings', page: 'settings', label: 'Ноутбук: настройки', box: { x: 725, y: 581, width: 94, height: 72 } },
  { id: 'story', page: 'story', label: 'Телевизор: сюжет', box: { x: 1015, y: 461, width: 192, height: 238 } },
  { id: 'window', page: 'settings', label: 'Окно: город и погода', shortcut: 'city', box: { x: 673, y: 396, width: 210, height: 185 } },
  { id: 'lamp', page: 'settings', label: 'Лампа: тема приложения', shortcut: 'theme', box: { x: 562, y: 43, width: 136, height: 105 } },
  { id: 'desk-lamp', page: 'settings', label: 'Дальняя лампа: тема приложения', shortcut: 'theme', box: { x: 584, y: 243, width: 96, height: 84 } },
  { id: 'catalogue', page: 'settings', label: 'Каталог: оформление квартиры', shortcut: 'appearance', box: { x: 513, y: 840, width: 144, height: 72 } },
];
