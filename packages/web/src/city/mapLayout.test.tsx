import {render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {CityMap} from './CityMap.js';
import {GameMenuProvider} from './GameMenuContext.js';

it('matches new building centers and keeps the arena behind foreground hit areas',()=>{
 render(<GameMenuProvider><CityMap level="beginner" owner="layout-check" daily="" training="" tasks="" bonus="" onNavigate={vi.fn()}/></GameMenuProvider>);
 const shop=screen.getByRole('button',{name:'На карте: Магазин'});
 expect(shop.style.left).toBe('28.67103429185496%');
 expect(shop.style.top).toBe('61.139598994525066%');
 const arena=screen.getByRole('button',{name:'На карте: Арена Ультимейт'});
 const fame=screen.getByRole('button',{name:'На карте: Зал славы'});
 expect(Number(arena.style.zIndex)).toBeLessThan(Number(fame.style.zIndex));
 const locker=screen.getByRole('button',{name:'На карте: Раздевалка'});
 expect(parseFloat(locker.style.left)).toBeCloseTo(21.2197,3);
 expect(parseFloat(locker.style.top)).toBeCloseTo(59.7824,3);
});

// Coordinates from saved workshop refreshes ad848357 and 9ad65e32.
it('uses the saved workshop arena, task building and phone booth',()=>{
 render(<GameMenuProvider><CityMap level="beginner" daily="" training="" tasks="" bonus="" onNavigate={vi.fn()}/></GameMenuProvider>);
 expect(screen.getByRole('button',{name:'На карте: Арена Ультимейт'})).toHaveStyle({left:'86.62486113391556%',top:'40.25314452946448%'});
 expect(screen.getByRole('button',{name:'На карте: Задания'})).toHaveStyle({left:'39.395719929442386%',top:'60.39220355130808%'});
 expect(screen.getByRole('button',{name:'На карте: Лента'})).toHaveStyle({left:'20.866899807993367%',top:'47.145508124081516%'});
});
