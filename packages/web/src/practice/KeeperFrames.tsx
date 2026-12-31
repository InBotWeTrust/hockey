import { Puck } from './Shooters';
import { glovePocket, sideUrl } from '../game/savePose';
import { useCallback, useRef, useState } from 'react';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork';
import { goalkeeperSpriteLayout } from '../game/goalkeeperSpriteLayout';
import { TRAINING_AMATEUR_GOALIE_OPTIONS as club } from '../game/PlayView';
import { useAthleteSprite } from '../gym/AthleteCondition';
import { idleSize, saveOffset, saveSize } from './geometry';

export type KeeperPose = 'ready' | 'save' | 'stick' | 'glove' | 'impact' | 'fall';
export { savePose } from '../game/savePose';

// Animation loops update the DOM position every tick, but only switch frames on transitions.
export function useKeeperPose() {
  const last = useRef<KeeperPose>('ready');
  const [pose, setPose] = useState<KeeperPose>('ready');
  const show = useCallback((next: KeeperPose) => {
    if (last.current !== next) {
      last.current = next;
      setPose(next);
    }
  }, []);
  return [pose, show] as const;
}

export function KeeperFrames({ skating, pose }: { skating: boolean; pose: KeeperPose }) {
  const { src } = useAthleteSprite(true);
  return <KeeperArtwork skating={skating} pose={pose} src={src} />;
}

export function KeeperArtwork({
  skating,
  pose,
  src,
}: {
  skating: boolean;
  pose: KeeperPose;
  src: string;
}) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const path = src.split(/[?#]/)[0]!;
  const kit = /^\/shop\/cosmetics\/uniforms\/[a-z0-9-]+\/goalie-ready\.webp$/.test(path);
  const url = (action: KeeperPose) => {
    if (!kit) return undefined;
    const asset = path.replace('goalie-ready.webp', 'goalie-' + action + '.webp');
    const versioned = cosmeticArtworkUrl(asset);
    return versioned === asset || failed.has(versioned) ? undefined : versioned;
  };
  const ready = url('ready') ?? club.idleSpriteUrl!;
  const save = url('save') ?? club.saveSpriteUrl!;
  const frames: KeeperPose[] = skating
    ? ['ready', 'impact', 'fall']
    : ['ready', 'save', 'stick', 'glove'];
  return (
    <>
      {frames.map((action) => {
        const fallback = action === 'ready' || action === 'impact' ? ready : save;
        const side = action === 'stick' || action === 'glove' ? sideUrl(save, action) : undefined;
        const href = side ? (failed.has(side) ? save : side) : (url(action) ?? fallback);
        // All saves share the original butterfly canvas and ice line.
        const butterfly = href === save || (!skating && action !== 'ready');
        const layout = goalkeeperSpriteLayout(butterfly ? save : href);
        const size = butterfly ? saveSize : idleSize;
        const edge = size * layout.scale;
        const custom = action !== 'ready' && !butterfly && href !== ready;
        // The V5 masters share a baseline at row 789 of 832. Keep the skates planted.
        const y = skating
          ? custom
            ? (-edge * 789) / 832
            : -edge / 2 - size * (butterfly ? 0.32 : 0.34) + size * layout.offsetY
          : (butterfly ? saveOffset : 0) + size * layout.offsetY - edge / 2;
        return (
          <image
            key={action}
            data-pose={action}
            visibility={pose === action ? 'visible' : 'hidden'}
            href={href}
            x={-edge / 2 + size * layout.offsetX}
            y={y}
            width={edge}
            height={edge}
            onError={() => {
              if (href !== club.idleSpriteUrl && href !== club.saveSpriteUrl)
                setFailed((old) => new Set(old).add(href));
            }}
          />
        );
      })}
      {!skating && pose === 'glove' && (() => {
        const url = sideUrl(save, 'glove');
        const [u, v] = glovePocket(url && !failed.has(url) ? url : '');
        const layout = goalkeeperSpriteLayout(save);
        const x = saveSize * (layout.offsetX + (u! - 0.5) * layout.scale);
        const y = saveOffset + saveSize * (layout.offsetY + (v! - 0.5) * layout.scale);
        return <g transform={`translate(${x} ${y})`}><Puck caught /></g>;
      })()}
    </>
  );
}
