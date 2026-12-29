import { useLocation } from 'react-router-dom';
import { isOpenRinkRoute } from '../components/BottomNav.js';
import { CardInviteToast } from './cards/CardInviteToast.js';
import { GameInvites } from './games/GameInvites.js';

export default function BarInvitations() {
  const location = useLocation();
  const sections = location.pathname === '/sections';
  return (
    <>
      <GameInvites suppressed={sections} />
      <CardInviteToast suppressed={sections || isOpenRinkRoute(location)} />
    </>
  );
}
