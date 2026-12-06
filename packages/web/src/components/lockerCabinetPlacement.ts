import landmarks from './locker-cabinet-landmarks.json';

/** Fit the room to its viewport, preserving the aspect ratio of every equipment layer. */
export function lockerCabinetPlacement(
  placement: { left: number; top: number; width: number; height: number },
  anchor: { x: number; y: number },
  viewport: { width: number; height: number },
) {
  const baseHeight = viewport.width * 1586 / 992;
  const scale = baseHeight > 0 ? Math.min(1, viewport.height / baseHeight) : 1;
  return {
    left: `${(anchor.x + (placement.left - anchor.x) * scale) * 100}%`,
    top: `${anchor.y * viewport.height + (placement.top - anchor.y) * baseHeight * scale}px`,
    width: `${placement.width * scale * 100}%`,
    height: `${placement.height * baseHeight * scale}px`,
  };
}

export interface LockerArtRegion {
  bounds: {left:number;top:number;width:number;height:number};
  anchor: {x:number;y:number};
}
export interface LockerUniformPart extends LockerArtRegion {
  file: string;
  /** Logical registration space; decoded WebPs may be smaller at the same aspect. */
  canvas: {width:number;height:number};
  clipPath: string;
}
export interface LockerUniformRegistration {
  canvas: {width:number;height:number};
  parts: Record<string, LockerUniformPart>;
}
export type LockerUniformRole = 'helmet' | 'gloves' | 'jersey' | 'shorts' | 'socks' | 'folded';

/** Each physical object has its own support point; transparent shadows never set its floor. */
export function lockerUniformPlacement(
  canvas: {width:number;height:number},
  region: LockerArtRegion,
  role: LockerUniformRole,
  level: 'beginner' | 'amateur' | 'professional',
  viewport: {width:number;height:number},
) {
  const unit=viewport.width/landmarks.canvas.width;
  const {bounds,anchor}=region;
  let scale: number;
  let top: number;
  let left: number;
  if(role==='jersey') {
    const hookX=landmarks.hook.x*unit;
    const hookY=landmarks.hook.y/landmarks.canvas.height*viewport.height;
    const benchY=landmarks.benchY[level]/landmarks.canvas.height*viewport.height;
    const bottom=benchY-(landmarks.slots.shorts.height+landmarks.jersey.clearanceAboveShorts)*unit;
    scale=Math.min(
      (hookX-landmarks.jersey.left*unit)/Math.max(1,anchor.x-bounds.left),
      (landmarks.jersey.right*unit-hookX)/Math.max(1,bounds.left+bounds.width-anchor.x),
      (bottom-hookY)/Math.max(1,bounds.top+bounds.height-anchor.y),
    );
    scale=Math.max(0,scale);
    left=hookX-anchor.x*scale;
    top=hookY-anchor.y*scale;
  } else {
    const slot=role==='folded'?{centerX:486,width:440,height:190}:landmarks.slots[role];
    const shelfY=(role==='helmet'?landmarks.helmetShelfY:role==='gloves'?landmarks.upperShelfY:landmarks.benchY[level])/landmarks.canvas.height*viewport.height;
    scale=Math.min(slot.width*unit/bounds.width,slot.height*unit/bounds.height);
    left=slot.centerX*unit-anchor.x*scale;
    top=shelfY-anchor.y*scale;
  }
  return {left:`${left}px`,top:`${top}px`,width:`${canvas.width*scale}px`,height:`${canvas.height*scale}px`};
}
