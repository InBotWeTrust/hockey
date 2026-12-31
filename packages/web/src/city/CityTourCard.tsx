import { cityTourPlaces, type TourState } from './cityTour.js';
import './city-tour.css';
import '../components/guide-bubble.css';

export function CityTourCard({
  state,
  intro,
  location,
  onEnter,
  onExplore,
  syncError,
  onRetry,
  gymAvailable,
}: {
  state: TourState;
  intro: boolean;
  location: string;
  onEnter: () => void;
  onExplore: () => void;
  syncError: boolean;
  onRetry: () => void;
  gymAvailable: boolean;
}) {
  const place = cityTourPlaces.find((p) => p.id === location) ?? cityTourPlaces[0];
  const lockedGym = place.id === 'gym' && !gymAvailable;
  return (
    <aside className="city-tour guide-bubble" aria-label="Знакомство с городом">
      <div className="guide-heading">
        <h2>{place.title}</h2>
      </div>
      <p>
        {lockedGym
          ? 'В спортзале можно развивать силу и выносливость. Тренировки откроются с переходом в Любители.'
          : place.copy.replaceAll('{target}', String(state.target))}
      </p>
      <div className="guide-buttons">
        <button type="button" onClick={onEnter}>
          {lockedGym ? 'Понятно' : place.action}
        </button>
        {intro && (
          <button type="button" className="secondary" onClick={onExplore}>
            Осмотреть город
          </button>
        )}
      </div>
      {syncError && (
        <p className="city-tour-sync" role="status">
          Не удалось сохранить прогресс. <button onClick={onRetry}>Повторить</button>
        </p>
      )}
    </aside>
  );
}
