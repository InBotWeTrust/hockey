import {PoolCueControl} from './PoolCueControl.js';
import { VisitorGameGate } from '../VisitorGameGate.js';
import { visitorChanged } from '../visitorApi.js';
import { useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CHARACTER_GAME, type GameCharacter } from '@hockey/game-core';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { gameApi } from './api.js';
import { gameArt, gameCopy, gameNames, characterNames } from './content.js';
import { gameClose } from './GameModals.js';
import { OchkoStake } from './OchkoStake.js';
import {barLobbyPath} from '../barLobbyNavigation.js';
export function CharacterLaunch({
  character,
  close,
}: {
  character: GameCharacter;
  close: () => void;
}) {
  const request = useRef(crypto.randomUUID()),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const navigate = useNavigate(),
    kind = CHARACTER_GAME[character];
  const start = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await gameApi.start(character, request.current);
      navigate(`/bar/games/match/${r.id}`);
    } catch (e) {
      visitorChanged();
      setError(e instanceof Error ? e.message : 'Не удалось начать партию.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <AccessibleModal
      title={`${gameNames[kind]} с ${{ maria: 'Марией', daria: 'Дарьей', veronika: 'Вероникой', arsenich: 'Арсеничем', grigory: 'Григорием', oleg: 'Олегом', timofey: 'Тимофеем' }[character]}`}
      onRequestClose={close}
      cardClassName="bonus-game-preview-modal bonus-game-launch-modal"
      headerAction={gameClose(close)}
    >
      <img
        className="bar-game-invite-art"
        src={gameArt(kind, 'invite', character)}
        alt={characterNames[character]}
      />
      <VisitorGameGate character={character} greeting={gameCopy[kind].invite}>
        {character === 'grigory' ? (
          <OchkoStake onStarted={(r) => navigate(`/bar/games/match/${r.id}`)} />
        ) : (
          <>
            {kind==='billiards'&&<PoolCueControl disabled={busy}/>}
            {error && <p role="alert">{error}</p>}
            <div className="modal-actions">
              <button
                className="modal-primary btn btn--cta"
                onClick={() => void start()}
                disabled={busy}
              >
                Играть
              </button>
            </div>
          </>
        )}
      </VisitorGameGate>
    </AccessibleModal>
  );
}
// Compatibility for saved links; the standalone lobby is no longer rendered.
export function BarGamesPage() {
 const [params]=useSearchParams();return <Navigate to={barLobbyPath(params.get('game'))} replace/>;
}
