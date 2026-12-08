import { readFile } from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestPool, hasIntegrationEnv } from '../../helpers/testDb.js';

describe.skipIf(!hasIntegrationEnv)('Classic one-minute break migration', () => {
  const pool = hasIntegrationEnv ? createTestPool() : null;
  afterAll(async () => { await pool?.end(); });
  it('updates ordinary, tournament and replay rules while preserving results and scheduling', async () => {
    const client = await pool!.connect();
    try {
      await client.query('begin');
      await client.query(`
        create temp table amateur_duel_template (id text,duel_kind text,description text,break_duration_ms int,deleted_at timestamptz,updated_at timestamptz);
        create temp table amateur_duel_match (id text,duel_kind text,status text,rules_snapshot jsonb,ends_at timestamptz default '2030-01-01T00:00:00Z',updated_at timestamptz);
        create temp table tournament (id text,status text,current_revision int,published_revision_id text);
        create temp table tournament_revision (id text,tournament_id text,revision int,rules_snapshot jsonb);
        create temp table tournament_classic_session (id text,tournament_id text,state text,rules_snapshot jsonb,updated_at timestamptz);
        create temp table tournament_fixture_attempt (id text,status text,result_snapshot jsonb,hard_deadline_at timestamptz default '2030-01-01T00:00:00Z',updated_at timestamptz);
        create temp table tournament_fixture_segment (id text,status text,rules_snapshot jsonb);
        insert into amateur_duel_template values ('classic','classic','Три периода как ежедневная игра, перерыв 2 минуты.',120000,null,null),('mix','express_plus','Mix',120000,null,null);
        insert into amateur_duel_match(id,duel_kind,status,rules_snapshot) values
          ('ordinary','classic','active','{"breakDurationMs":120000}'),
          ('tournament','classic','ready_check','{"breakDurationMs":900000}'),
          ('finished','classic','settled','{"breakDurationMs":120000}'),
          ('mix','express_plus','active','{"breakDurationMs":120000}');
        insert into tournament values ('running','regular',2,'published'),('finished','completed',1,'finished');
        insert into tournament_revision values
          ('published','running',1,'{"config":{"regularSource":"classic","classicRules":{"breakDurationMs":900000}},"playoffRounds":[{"interGameBreakMinutes":5}]}'),
          ('draft','running',2,'{"config":{"regularSource":"classic","classicRules":{"breakDurationMs":900000}}}'),
          ('finished','finished',1,'{"config":{"regularSource":"classic","classicRules":{"breakDurationMs":900000}}}');
        insert into tournament_classic_session values ('running','running','break_active','{"breakDurationMs":900000}',null),('closed','running','closed','{"breakDurationMs":900000}',null);
      `);
      const old = { duelKind: 'classic', templateSnapshot: { duelKind: 'classic', breakDurationMs: 120000 }, breakDurationsMs: [120000,120000], interGameBreakMinutes: 5 };
      for (const [id,status] of [['regular','pending'],['playoff','ready_check'],['replay','active'],['settled','settled']]) {
        await client.query('insert into tournament_fixture_attempt(id,status,result_snapshot) values($1,$2,$3)',[id,status,JSON.stringify(old)]);
        await client.query('insert into tournament_fixture_segment(id,status,rules_snapshot) values($1,$2,$3)',[id,status === 'ready_check' ? 'scheduled' : status,JSON.stringify(old)]);
      }
      const migration = await readFile('db/migrations/280_classic_duel_one_minute_break.sql','utf8');
      await client.query(migration);
      const templates = (await client.query('select * from amateur_duel_template order by id')).rows;
      expect(templates[0].break_duration_ms).toBe(60000);
      expect(templates[0].description).toContain('1 минута');
      expect(templates[1].break_duration_ms).toBe(120000);
      const matches = (await client.query('select * from amateur_duel_match')).rows;
      for (const id of ['ordinary','tournament']) expect(matches.find(row=>row.id===id).rules_snapshot.breakDurationMs).toBe(60000);
      for (const id of ['finished','mix']) expect(matches.find(row=>row.id===id).rules_snapshot.breakDurationMs).toBe(120000);
      expect(matches.every(row=>row.ends_at.toISOString()==='2030-01-01T00:00:00.000Z')).toBe(true);
      const revisions = (await client.query('select * from tournament_revision')).rows;
      for (const id of ['published','draft']) expect(revisions.find(row=>row.id===id).rules_snapshot.config.classicRules.breakDurationMs).toBe(60000);
      expect(revisions.find(row=>row.id==='published').rules_snapshot.playoffRounds[0].interGameBreakMinutes).toBe(5);
      expect(revisions.find(row=>row.id==='finished').rules_snapshot.config.classicRules.breakDurationMs).toBe(900000);
      const sessions = (await client.query('select * from tournament_classic_session')).rows;
      expect(sessions.find(row=>row.id==='running').rules_snapshot.breakDurationMs).toBe(60000);
      expect(sessions.find(row=>row.id==='closed').rules_snapshot.breakDurationMs).toBe(900000);
      for (const table of ['tournament_fixture_attempt','tournament_fixture_segment']) {
        const rows=(await client.query(`select * from ${table}`)).rows;
        for(const row of rows) {
          const snapshot=row.result_snapshot??row.rules_snapshot;
          expect(snapshot.templateSnapshot.breakDurationMs).toBe(row.id==='settled'?120000:60000);
          expect(snapshot.breakDurationsMs).toEqual(row.id==='settled'?[120000,120000]:[60000,60000]);
          expect(snapshot.interGameBreakMinutes).toBe(5);
          if(row.hard_deadline_at) expect(row.hard_deadline_at.toISOString()).toBe('2030-01-01T00:00:00.000Z');
        }
      }
      await client.query(migration);
      expect((await client.query("select break_duration_ms from amateur_duel_template where id='classic'")).rows[0].break_duration_ms).toBe(60000);
    } finally { await client.query('rollback'); client.release(); }
  });
});
