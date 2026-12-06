import { expect, it } from 'vitest';
import type { InventoryItem, InventoryState } from '../api/inventory.js';
import type { CosmeticState } from '../api/cosmetics.js';
import { lockerCabinetAppearance } from './lockerCabinetAppearance.js';

const inventory = (): InventoryState => ({
  balances: { tokens: 0, stars: 0 }, equipped: {stickItemId:null,skatesItemId:null,nutritionItemId:null},
  items: {stick:[],skates:[],nutrition:[],recovery:[]},
});
const item = (kind: InventoryItem['kind'], id: string, rarity: InventoryItem['rarity'] = 'rare'): InventoryItem => ({
  id, kind, title:id, description:'', imageUrl:null, currencyPrice:1, chargesPerPurchase:1,
  rarity, powerScore:1, duelPeriodCost:1, chargesAvailable:1, chargesReserved:0,
});
const cosmetics: CosmeticState = {
  selectedUniformId:'uniform-start',selectedArenaId:'arena-test',balances:{coins:0,stars:0},amateur:true,
  products:[
    {id:'uniform-start',kind:'uniform',title:'Кобальт',description:'',coins:1,starPrice:1,cover:'kit.webp',images:[],sprites:{},owned:true,available:true,lockedReason:null},
    {id:'arena-test',kind:'arena',title:'Каток',description:'',coins:1,starPrice:1,cover:'city.webp',images:[],sprites:{},owned:true,available:true,lockedReason:null},
  ],
};
it('shows street clothing and ordinary black skates for a beginner', () => {
  const result=lockerCabinetAppearance('beginner',cosmetics,inventory());
  expect(result.uniform).toBe('uniforms/yard');
  expect(result.skates).toBe('skates');
});
it('reflects owned selected clothing and arena in the amateur locker', () => {
  const result=lockerCabinetAppearance('amateur',cosmetics,inventory());
  expect(result.uniform).toBe('uniforms/start');
  expect(result.arenaCover).toBe('city.webp');
});
it('uses the equipped items rather than the most expensive owned items', () => {
  const state=inventory();
  state.items.stick=[item('stick','silver'),item('stick','gold','legendary')];
  state.items.skates=[item('skates','gold','legendary')];
  state.equipped.stickItemId='silver';state.equipped.skatesItemId='gold';
  const result=lockerCabinetAppearance('amateur',cosmetics,state);
  expect(result.stick).toBe('sticks/silver');expect(result.skates).toBe('skates/gold');
});
it('shows empty containers when stock is exhausted, and full ones after stock arrives', () => {
  const state=inventory();
  state.items.nutrition=[{...item('nutrition','food'),chargesAvailable:0}];
  expect(lockerCabinetAppearance('amateur',cosmetics,state)).toMatchObject({nutrition:'nutrition-empty',recovery:'recovery-empty'});
  state.items.nutrition[0]!.chargesAvailable=1;state.items.recovery=[item('recovery','bag')];
  expect(lockerCabinetAppearance('amateur',cosmetics,state)).toMatchObject({nutrition:'nutrition',recovery:'recovery'});
});
it('falls back to ordinary equipment when an equipped resource is exhausted', () => {
  const state=inventory();state.items.stick=[{...item('stick','used'),chargesAvailable:0}];state.equipped.stickItemId='used';
  expect(lockerCabinetAppearance('amateur',cosmetics,state).stick).toBe('stick');
});
it('shows the selected purchased equipment instance rather than reverting to base equipment', () => {
  const state = inventory();
  state.items.stick = [{...item('stick', 'catalog-stick', 'legendary'), instanceId: 'owned-stick-instance'}];
  state.items.skates = [{...item('skates', 'catalog-skates', 'rare'), instanceId: 'owned-skates-instance'}];
  state.equipped.stickItemId = 'owned-stick-instance';
  state.equipped.skatesItemId = 'owned-skates-instance';
  expect(lockerCabinetAppearance('amateur', cosmetics, state)).toMatchObject({stick: 'sticks/gold', skates: 'skates/silver'});
});
