import { useNavigate } from 'react-router-dom';
import { AmateurStoryFlow } from './AmateurStoryFlow.js';
import { saveWelcome } from './welcomeProgress.js';

export default function AmateurWelcome({ owner, done }: { owner: string; done: () => void }) {
  const navigate = useNavigate();
  return (
    <AmateurStoryFlow
      mode="required"
      starterSet
      invitation
      onCompleted={() => {
        saveWelcome(owner, null);
        navigate('/?view=amateur&section=duels', { replace: true });
        done();
      }}
    />
  );
}
