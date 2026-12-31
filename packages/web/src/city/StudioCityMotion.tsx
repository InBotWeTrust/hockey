import { sound } from '../audio/world.js';
import {useEffect,useRef} from 'react';
import {useInitialMap} from './InitialMapGate.js';
import {studioMapManifest} from './studioMapManifest.js';
import {useCityAccident} from './useCityAccident.js';
type Options={newYear:boolean;traffic:boolean;accident:boolean;plane:boolean;grigory:boolean;preview:boolean};
type Motion={update:(options:Options)=>void;dispose:()=>void};
type Scene={environment:{time:string};assets:Array<{src:string}>};
type Runtime={mountCityMotion:(input:{world:HTMLElement;getState:()=>Scene;image:(src:string)=>Promise<HTMLImageElement>})=>Motion};
let resources:Promise<{runtime:Runtime;scene:Scene}>|undefined;
const images=new Map<string,Promise<HTMLImageElement>>();
export function loadMotionImage(src:string):Promise<HTMLImageElement>{
 const cached=images.get(src);if(cached)return cached;
 const image=new Image();image.decoding='async';image.src=src;
 const pending=image.decode().then(()=>image).catch(error=>{images.delete(src);throw error;});
 images.set(src,pending);return pending;
}
function loadResources(){
 if(!resources)resources=Promise.all([
  import(/* @vite-ignore */ new URL(studioMapManifest.motionUrl, window.location.origin).href) as Promise<Runtime>,
  fetch(studioMapManifest.sceneUrl).then(response=>{if(!response.ok)throw Error('Map motion unavailable');return response.json() as Promise<Scene>;})
 ]).then(([runtime,scene])=>({runtime,scene})).catch(error=>{resources=undefined;throw error;});
 return resources;
}
export function StudioCityMotion({phase,owner,newYear=false,preview=false,accidentPreview=false,flood=false}:{phase:string;newYear?:boolean;owner?:string|undefined;preview?:boolean;accidentPreview?:boolean;flood?:boolean}){
 const host=useRef<HTMLSpanElement>(null),motion=useRef<Motion>();
 const initialLaunch=useRef(useInitialMap());
 const incident=useCityAccident(owner,false,accidentPreview);
  useEffect(()=>{
   if(!incident||!host.current?.parentElement)return;
   const root=host.current.parentElement;
   let last:string|undefined;
   const timer=window.setInterval(()=>{
     const phase=root.querySelector<HTMLCanvasElement>('canvas[data-accident-phase]')?.dataset.accidentPhase;
     if(phase===last)return;
     if(phase==='closing')sound('brake',.32);
     if(phase==='waiting'&&last==='closing')sound('crash',.54);
     if(phase==='police'&&last==='waiting')sound('police',.27);
     if(phase==='departing'&&last==='investigating')sound('auto',.23);
     last=phase;
   },90);
   return ()=>window.clearInterval(timer);
 },[!!incident]);
 const live=useRef({phase,options:{newYear,traffic:true,accident:Boolean(incident),plane:true,grigory:flood,preview}});
 live.current={phase,options:{newYear,traffic:true,accident:Boolean(incident),plane:true,grigory:flood,preview}};
 useEffect(()=>{
  let disposed=false;
  void loadResources().then(({runtime,scene})=>{
   const world=host.current?.parentElement;if(disposed||!world)return;
   // Only collect sprites requested by the first draw, not future traffic and events.
   let firstFrame: Promise<HTMLImageElement>[] | null = [];
   const image = (src:string) => {
    const pending = loadMotionImage(src);
    firstFrame?.push(pending);
    return pending;
   };
   motion.current=runtime.mountCityMotion({world,getState:()=>({...scene,environment:{time:live.current.phase}}),image});
   motion.current.update(live.current.options);
   const ready = Promise.allSettled(firstFrame);
   firstFrame = null;
   return ready;
  }).catch(()=>{/* Static map and navigation remain usable; retry on the next visit. */})
    .finally(()=>{if(!disposed)initialLaunch.current?.motion(true);});
  return()=>{disposed=true;initialLaunch.current?.motion(false);motion.current?.dispose();motion.current=undefined;};
 },[]);
 useEffect(()=>{motion.current?.update(live.current.options);},[phase,incident,flood,preview,newYear]);
 return <span ref={host} data-testid="studio-city-motion" data-phase={phase} hidden/>;
}
