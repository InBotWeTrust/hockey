import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen,fireEvent,act } from '@testing-library/react';
import { MemoryRouter,useLocation } from 'react-router-dom';
import { BarAccessGate } from './BarAccessGate.js';
import { fetchBarAccess } from './olegFightApi.js';
import {cityTimeOfDay} from '../city/lighting.js';
vi.mock('./OlegFightPanel.js',()=>({OlegFightPanel:({onDone}:{onDone:(access:{blockedUntil:string|null;fightId:string|null})=>void})=><div>Fight result fixture<button onClick={()=>onDone({blockedUntil:'2026-10-12T00:00:00Z',fightId:null})}>Close loss</button></div>}));
vi.mock('./olegFightApi.js', () => ({ fetchBarAccess: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
});
it('uses the themed inline retry state when access cannot be checked', async () => {
  vi.mocked(fetchBarAccess).mockRejectedValue(new Error('offline'));
  render(<MemoryRouter><BarAccessGate><p>Private bar contents</p></BarAccessGate></MemoryRouter>);
  const error = await screen.findByRole('alert');
  expect(error).toHaveClass('section-loading');
  expect(error).toHaveTextContent('Не удалось проверить доступ в бар.');
  expect(screen.queryByText('Private bar contents')).not.toBeInTheDocument();
});
it('does not mount bar contents while access is blocked or being checked', async () => {
  vi.mocked(fetchBarAccess).mockResolvedValue({
    blockedUntil: '2026-10-12T00:00:00Z',
    fightId: null,
  });
  render(
    <MemoryRouter>
      <BarAccessGate>
        <p>Private bar contents</p>
      </BarAccessGate>
    </MemoryRouter>,
  );
  expect(screen.queryByText('Private bar contents')).not.toBeInTheDocument();
  expect(await screen.findByText('«4-й период» закрыт для тебя')).toBeInTheDocument();
  expect(screen.queryByText('Private bar contents')).not.toBeInTheDocument();
});
it('allows bar entry only after a successful server check', async () => {
  vi.mocked(fetchBarAccess).mockResolvedValue({ blockedUntil: null, fightId: null });
  render(
    <MemoryRouter>
      <BarAccessGate>
        <p>Private bar contents</p>
      </BarAccessGate>
    </MemoryRouter>,
  );
  expect(await screen.findByText('Private bar contents')).toBeInTheDocument();
});
it('rechecks access changes received while a request is pending', async () => {
  let resolve!: (value: { blockedUntil: string | null; fightId: null }) => void;
  vi.mocked(fetchBarAccess)
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    )
    .mockResolvedValue({ blockedUntil: '2026-10-12T00:00:00Z', fightId: null });
  render(
    <MemoryRouter>
      <BarAccessGate>
        <p>Private bar contents</p>
      </BarAccessGate>
    </MemoryRouter>,
  );
  window.dispatchEvent(new Event('bar-access-changed'));
  resolve({ blockedUntil: null, fightId: null });
  expect(await screen.findByText('«4-й период» закрыт для тебя')).toBeInTheDocument();
});

it('keeps the fight result visible despite access refreshes announcing a block',async()=>{
 vi.mocked(fetchBarAccess).mockResolvedValueOnce({blockedUntil:null,fightId:'fight'}).mockResolvedValue({blockedUntil:'2026-10-12T00:00:00Z',fightId:null});
 render(<MemoryRouter><BarAccessGate><p>Private bar contents</p></BarAccessGate></MemoryRouter>);
 await screen.findByText('Fight result fixture');
 await act(async()=>{window.dispatchEvent(new Event('bar-access-changed'));});
 expect(screen.getByText('Fight result fixture')).toBeInTheDocument();
 expect(screen.queryByText('«4-й период» закрыт для тебя')).not.toBeInTheDocument();
});

function Location(){const location=useLocation();return <p data-testid="location">{location.pathname}</p>;}
it('returns a closed loss result to the second main-menu tab',async()=>{
 vi.mocked(fetchBarAccess).mockResolvedValue({blockedUntil:null,fightId:'fight'});
 render(<MemoryRouter initialEntries={['/bar']}><BarAccessGate><p>Private bar contents</p></BarAccessGate><Location/></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:'Close loss'}));
 expect(screen.getByTestId('location')).toHaveTextContent('/sections');
});
it('shows a blocked re-entry in a modal with Oleg at the entrance',async()=>{
 vi.mocked(fetchBarAccess).mockResolvedValue({blockedUntil:'2026-10-12T00:00:00Z',fightId:null});
 render(<MemoryRouter><BarAccessGate><p>Private bar contents</p></BarAccessGate></MemoryRouter>);
 expect(await screen.findByRole('dialog',{name:'Бар закрыт'})).toBeInTheDocument();
 expect(screen.getByRole('img',{name:'Олег стоит у входа и не пускает в бар'})).toHaveAttribute('src',`/bar/city-v3/oleg-blocked-${cityTimeOfDay(new Date())}-v3.webp`);
});

it('checks access at countdown zero and waits for server confirmation before entering',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-12T20:59:58Z'));
 let confirm!:(access:{blockedUntil:string|null;fightId:string|null})=>void;
 vi.mocked(fetchBarAccess).mockResolvedValueOnce({blockedUntil:'2026-10-12T21:00:00Z',fightId:null}).mockImplementation(()=>new Promise(resolve=>{confirm=resolve;}));
 const view=render(<MemoryRouter><BarAccessGate><p>Private bar contents</p></BarAccessGate></MemoryRouter>);
 try {
  await act(async()=>{});expect(screen.getByRole('timer')).toHaveTextContent('00:00:02');
  await act(()=>vi.advanceTimersByTimeAsync(2000));
  expect(fetchBarAccess).toHaveBeenCalledTimes(2);expect(screen.queryByText('Private bar contents')).not.toBeInTheDocument();
  await act(async()=>confirm({blockedUntil:null,fightId:null}));
  expect(screen.getByText('Private bar contents')).toBeInTheDocument();
 } finally {view.unmount();vi.useRealTimers();}
});

it('keeps access loading local and preserves ready contents on background refresh', async () => {
 let resolve!: (access:{blockedUntil:null;fightId:null})=>void;
 vi.mocked(fetchBarAccess).mockReturnValueOnce(new Promise(done=>{resolve=done;}));
 render(<MemoryRouter><BarAccessGate><p>Ready bar</p></BarAccessGate></MemoryRouter>);
 expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
 expect(screen.getByRole('status')).toHaveTextContent('Идёт загрузка');
 await act(async()=>resolve({blockedUntil:null,fightId:null}));
 expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
 expect(screen.getByText('Ready bar')).toBeVisible();
 vi.mocked(fetchBarAccess).mockReturnValueOnce(new Promise(()=>{}));
 act(()=>window.dispatchEvent(new Event('bar-access-changed')));
 expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
 expect(screen.getByText('Ready bar')).toBeVisible();
});

it('reuses access checks for visible bar visits and never bridges a hidden interval', async () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const read = vi.mocked(fetchBarAccess).mockResolvedValue({ blockedUntil: null, fightId: null });
  const view = render(<MemoryRouter><BarAccessGate><p>Bar</p></BarAccessGate></MemoryRouter>);
  try {
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(read).toHaveBeenCalledTimes(7);
    const visits = () => read.mock.calls.flatMap(args => args[0] ? [args[0]] : []);
    expect(visits()).toHaveLength(2);
    const first = visits()[0]!.visitId;
    expect(visits()).toEqual([{ visitId: first, step: 0 }, { visitId: first, step: 1 }]);
    await act(async () => vi.advanceTimersByTimeAsync(12000));
    visibility.mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(visits().at(-1)).toEqual({ visitId: first, step: 2 });
    await act(async () => vi.advanceTimersByTimeAsync(90000));
    expect(visits()).toHaveLength(3);
    visibility.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(visits().at(-1)?.visitId).not.toBe(first);
    expect(visits().at(-1)?.step).toBe(0);
    await act(async () => vi.advanceTimersByTimeAsync(7500));
    view.unmount();
    expect(visits().at(-1)?.step).toBe(1);
    const count = read.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(read).toHaveBeenCalledTimes(count);
  } finally {
    view.unmount();
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

it('keeps the existing access checks available when a server only supports GET', async () => {
  vi.useFakeTimers();
  const read = vi.mocked(fetchBarAccess)
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValue({ blockedUntil: null, fightId: null });
  const view = render(<MemoryRouter><BarAccessGate><p>Bar</p></BarAccessGate></MemoryRouter>);
  try {
    await act(async () => vi.advanceTimersByTimeAsync(35000));
    expect(screen.getByText('Bar')).toBeVisible();
    expect(read.mock.calls.filter(([visit]) => visit)).toHaveLength(1);
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it('keeps bar access available on devices without randomUUID', async () => {
  vi.stubGlobal('crypto', {});
  vi.mocked(fetchBarAccess).mockResolvedValue({ blockedUntil: null, fightId: null });
  const view = render(<MemoryRouter><BarAccessGate><p>Bar</p></BarAccessGate></MemoryRouter>);
  try {
    expect(await screen.findByText('Bar')).toBeVisible();
    expect(vi.mocked(fetchBarAccess).mock.calls[0]?.[0]).toBeUndefined();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

it.each(['offline', 'pagehide'])('starts a new visit after %s even between access checks', async event => {
  vi.useFakeTimers();
  const read = vi.mocked(fetchBarAccess).mockResolvedValue({ blockedUntil: null, fightId: null });
  const view = render(<MemoryRouter><BarAccessGate><p>Bar</p></BarAccessGate></MemoryRouter>);
  try {
    await act(() => vi.advanceTimersByTimeAsync(31000));
    const visits = () => read.mock.calls.flatMap(args => args[0] ? [args[0]] : []);
    const first = visits()[0]!.visitId;
    await act(async () => { window.dispatchEvent(new Event(event)); });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await act(async () => { window.dispatchEvent(new Event(event === 'offline' ? 'online' : 'pageshow')); });
    const next = visits().at(-1)!;
    expect(next.visitId).not.toBe(first);
    expect(next.step).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(33000));
    expect(visits().at(-1)).toEqual({ visitId: next.visitId, step: 1 });
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it('does not let a stalled check from before disconnect overwrite the reconnected visit', async () => {
  vi.useFakeTimers();
  let resolve!: (value: { blockedUntil: string; fightId: null }) => void;
  const read = vi.mocked(fetchBarAccess)
    .mockReturnValueOnce(new Promise(done => { resolve = done; }))
    .mockResolvedValue({ blockedUntil: null, fightId: null });
  const view = render(<MemoryRouter><BarAccessGate><p>Bar</p></BarAccessGate></MemoryRouter>);
  try {
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Bar')).toBeVisible();
    await act(async () => resolve({ blockedUntil: '2099-01-01T00:00:00Z', fightId: null }));
    expect(screen.getByText('Bar')).toBeVisible();
  } finally { view.unmount(); vi.useRealTimers(); }
});

it('recovers after a stalled confirmation even without a browser offline event', async () => {
  vi.useFakeTimers();
  const read = vi.mocked(fetchBarAccess)
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValue({ blockedUntil: null, fightId: null });
  const view = render(<MemoryRouter><BarAccessGate><p>Bar</p></BarAccessGate></MemoryRouter>);
  try {
    await act(() => vi.advanceTimersByTimeAsync(20000));
    expect(screen.queryByText('Bar')).toBeVisible();
    const visits = read.mock.calls.flatMap(args => args[0] ? [args[0]] : []);
    expect(visits).toHaveLength(2);
    expect(visits[1]?.visitId).not.toBe(visits[0]?.visitId);
    expect(visits[1]?.step).toBe(0);
  } finally { view.unmount(); vi.useRealTimers(); }
});
