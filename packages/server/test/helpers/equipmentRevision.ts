import type { Pool } from 'pg';
import { initialEconomy } from '../../src/progression/economy.js';

// Model a monthly publication boundary without changing the machine clock.
export async function publishTestEquipment(pool: Pool) {
  const config = initialEconomy();
  config.gear.nutrition[2]!.bonus = 7;
  config.gear.stick[0]!.replacement = false;
  const { rows } = await pool.query(
    `with fund as (
       insert into duel_fund_version(effective_month, rules) values('2000-01', $1) returning version
     )
     insert into career_economy_revision(config, checked_at, published_at, effective_month, fund_version)
     select $2, now(), now(), '2000-01', version from fund returning fund_version`,
    [config.funds, config],
  );
  return async () => {
    await pool.query('delete from career_economy_revision where fund_version=$1', [rows[0].fund_version]);
    await pool.query('delete from duel_fund_version where version=$1', [rows[0].fund_version]);
  };
}
