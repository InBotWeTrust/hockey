import { expect, it } from 'vitest';
import type { InventoryItem, InventoryState } from '../api/inventory.js';
import type { CosmeticState } from '../api/cosmetics.js';
import { lockerCabinetStock } from './lockerCabinetStock.js';
const inventory = (): InventoryState => ({
  balances: { tokens: 0, stars: 0 }, equipped: {stickItemId:null,skatesItemId:null,nutritionItemId:null},
  items: {stick:[],skates:[],nutrition:[],recovery:[]},
});
const item = (changes: Partial<InventoryItem> = {}): InventoryItem => ({
  id:'item',instanceId:'instance',kind:'nutrition',title:'',description:'',imageUrl:null,
  currencyPrice:1,chargesPerPurchase:60000,rarity:'common',powerScore:0,duelPeriodCost:0,
  chargesAvailable:30000,chargesReserved:0,...changes,
});
it('keeps missing data distinct from an empty collection', () => {
  expect(Object.values(lockerCabinetStock(null, undefined))).toEqual([null,null,null,null,null,null]);
  const cosmetics = {products:[]} as unknown as CosmeticState;
  expect(lockerCabinetStock(cosmetics, inventory())).toEqual({uniform:1,arena:1,stick:1,skates:1,nutrition:0,recovery:0});
});
it('counts owned cosmetics and base options, excluding unowned shop products', () => {
  const cosmetics = {products:[{kind:'uniform',owned:true},{kind:'uniform',owned:false},{kind:'arena',owned:true}]} as CosmeticState;
  expect(lockerCabinetStock(cosmetics, inventory())).toMatchObject({uniform:2,arena:2});
});
it('counts partially used and reserved instances as items rather than resource units', () => {
  const state=inventory();
  state.items.nutrition=[item(),item({id:'reserved',chargesAvailable:0,chargesReserved:5000}),item({id:'empty',chargesAvailable:0})];
  state.items.stick=[item({kind:'stick',chargesAvailable:99})];
  state.items.skates=[item({kind:'skates',chargesAvailable:0})];
  state.items.recovery=[item({kind:'recovery',chargesAvailable:3,chargesReserved:1})];
  expect(lockerCabinetStock(null,state)).toMatchObject({stick:2,skates:1,nutrition:2,recovery:4});
});
it('converts legacy aggregated resources to remaining packs', () => {
  const state=inventory();state.items.nutrition=[item({instanceId:null,chargesAvailable:90000})];
  expect(lockerCabinetStock(null,state).nutrition).toBe(2);
});
