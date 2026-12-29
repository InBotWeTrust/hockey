import {useInitialMap} from './InitialMapGate.js';
import {useEffect, useState} from 'react';
import {isCityImageReady, prepareCityImage} from './cityImageCache.js';

export function CityBackground({image}: {image: string}) {
  const launch = useInitialMap();
  const [layers, setLayers] = useState<{current: string | null; previous: string | null}>(() => ({
    current: isCityImageReady(image) ? image : null,
    previous: null,
  }));
  useEffect(() => {
    let disposed = false;
    const prepare = () => {
      void prepareCityImage(image).then(() => {
        if (!disposed) setLayers(old => old.current === image ? old : {current: image, previous: old.current});
      }).catch(() => { if (!disposed) launch?.fail(); });
    };
    prepare();
    window.addEventListener('focus', prepare);
    window.addEventListener('pageshow', prepare);
    return () => {
      disposed = true;
      launch?.background(false);
      window.removeEventListener('focus', prepare);
      window.removeEventListener('pageshow', prepare);
    };
  }, [image, launch]);
  useEffect(() => {
    if (!layers.previous) return;
    const timer = window.setTimeout(() => setLayers(old => ({...old, previous: null})), 1000);
    return () => window.clearTimeout(timer);
  }, [layers.current, layers.previous]);
  return <>
    {layers.previous && <img src={layers.previous} alt="" aria-hidden="true" draggable={false} decoding="sync"/>}
    {layers.current && <img key={layers.current} onLoad={() => launch?.background(true)} onError={launch?.fail} className={layers.previous ? 'district-light-enter' : undefined} src={layers.current} alt="Зимний хоккейный район" draggable={false} decoding="sync"/>}
  </>;
}
