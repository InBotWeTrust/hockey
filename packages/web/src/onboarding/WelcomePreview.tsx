import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { InventoryState, InventoryItem } from '../api/inventory.js';
import { CareerLockerRoom } from '../screens/CareerLockerRoom.js';
import { AmateurStoryFlow } from './AmateurStoryFlow.js';

function sampleInventory(): InventoryState {
  const item = (kind: InventoryItem['kind'], title: string): InventoryItem => ({
    kind,
    title,
    id: kind,
    description: '',
    imageUrl: null,
    currencyPrice: 0,
    chargesPerPurchase: 500,
    rarity: 'common',
    powerScore: 1,
    duelPeriodCost: 1,
    chargesAvailable: 500,
    chargesReserved: 0,
  });
  return {
    equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
    balances: { tokens: 0, stars: 0 },
    items: {
      stick: [item('stick', 'Стартовая клюшка')],
      skates: [item('skates', 'Стартовые коньки')],
      nutrition: [item('nutrition', 'Спортпитание')],
      recovery: [],
    },
    goalieItems: [
      {
        ...item('skates', 'Коньки вратаря'),
        kind: 'goalie_skates',
        id: 'boots',
        itemId: 'boots',
        resourceCapacity: 500,
        resourceUnit: 'distance',
      },
      {
        ...item('stick', 'Защита вратаря'),
        kind: 'goalie_protection',
        id: 'pads',
        itemId: 'pads',
        resourceCapacity: 500,
        resourceUnit: 'shot',
      },
    ],
  };
}

export function WelcomePreview() {
  const [step, setStep] = useState<'story' | 'invitation' | 'done'>('story');
  if (new URLSearchParams(location.search).has('locker')) return <LockerPreview />;
  if (step === 'done')
    return (
      <button className="btn btn--cta" onClick={() => setStep('story')}>
        Повторить знакомство
      </button>
    );
  return (
    <AmateurStoryFlow
      key={step}
      mode="required"
      starterSet
      unlockGoalsRequired={100}
      invitation={step === 'invitation'}
      onCompleted={() => setStep(step === 'story' ? 'invitation' : 'done')}
    />
  );
}

function LockerPreview() {
  const [client] = useState(() => {
    const cache = new QueryClient();
    const athlete = {
      skills: Array.from({ length: 3 }, () => ({ units: 0, form: { percent: 80 } })),
      fatigue: { total: 0 },
    };
    cache.setQueryData(['career', 'preview'], { player: athlete, goalie: athlete });
    cache.setQueryData(['inventory', 'me'], sampleInventory());
    return cache;
  });
  return (
    <QueryClientProvider client={client}>
      <div className="app-shell app-shell--unified-glass app-shell--arena app-shell--venue">
        <div className="app-content">
          <CareerLockerRoom
            owner="preview"
            level="amateur"
            preview={async (patch) => {
              const state = client.getQueryData<InventoryState>(['inventory', 'me'])!;
              return { ...state, equipped: { ...state.equipped, ...patch } };
            }}
          />
        </div>
      </div>
    </QueryClientProvider>
  );
}
