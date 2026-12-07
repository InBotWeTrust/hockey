import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {spawnSync} from 'node:child_process';

const workflow=readFileSync('.github/workflows/deploy.yml','utf8');
const step=workflow.split('      - name: Smoke test\n')[1];
const run=step?.match(/^        run: (.*)$/m);
assert.ok(run,'Production smoke step is missing');
const command=run[1]==='|'
  ? step.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n')
  : run[1];

function runSmoke(scenario='healthy') {
  const directory=mkdtempSync(join(tmpdir(),'hockey-smoke-'));
  const log=join(directory,'requests');
  writeFileSync(join(directory,'sleep'),'#!/bin/sh\nexit 0\n',{mode:0o755});
  writeFileSync(join(directory,'curl'),`#!${process.execPath}
import fs from 'node:fs';
const url=process.argv.find(value=>value.startsWith('https://'));
fs.appendFileSync(process.env.HOCKEY_SMOKE_REQUESTS,url+'\\n');
const target=new URL(url);
if(target.hostname!=='ultimatehockey.ru')process.exit(6);
const scenario=process.env.HOCKEY_SMOKE_SCENARIO;
if(target.pathname==='/api/health'){
 if(scenario==='backend-down')process.exit(22);
 console.log(JSON.stringify({ok:scenario!=='backend-unhealthy'}));
}else if(target.pathname==='/'){
 console.log((scenario==='no-manifest'?'':'<link rel="manifest" href="/manifest.webmanifest">')+'<script src="/assets/index-test.js"></script>'+(scenario==='blocking-mini-app'?'<script src="https://telegram.org/js/telegram-web-app.js"></script>':''));
}else if(target.pathname==='/assets/index-test.js'){
 if(scenario==='missing-entry')process.exit(22);
 console.log('const label="Загрузка";'+(scenario==='missing-route'?'':'const screen="DailyScreen-test";')+(scenario==='large-entry'?'\\n'+'/* payload */'.repeat(200000):''));
}else process.exit(22);
`,{mode:0o755});
  // Treat the extensionless curl fixture as ESM on Node 20 as well as newer Node.
  writeFileSync(join(directory,'package.json'),'\u007b"type":"module"\u007d');
  try {
    const result=spawnSync('bash',['-e','-o','pipefail','-c',command],{
      cwd:process.cwd(),encoding:'utf8',timeout:15000,
      env:{...process.env,PATH:directory+delimiter+process.env.PATH,
        HEALTH_URL:'https://ultimatehockey.ru/api/health',LEGACY_URL:'https://hockey.inbotwetrust.ru',
        HOCKEY_SMOKE_SCENARIO:scenario,HOCKEY_SMOKE_REQUESTS:log},
    });
    return {...result,requests:readFileSync(log,'utf8').trim().split('\n')};
  } finally {rmSync(directory,{recursive:true,force:true});}
}

test('passes for healthy canonical production even when the retired domain cannot resolve',()=>{
  const result=runSmoke();
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(result.requests,['https://ultimatehockey.ru/api/health','https://ultimatehockey.ru/','https://ultimatehockey.ru/assets/index-test.js']);
});
test('accepts a large healthy JavaScript entry under pipefail',()=>{
  const result=runSmoke('large-entry');
  assert.equal(result.status,0,result.stderr);
});
for(const scenario of ['backend-down','backend-unhealthy','missing-entry','missing-route','no-manifest','blocking-mini-app']){
  test(`rejects canonical production failure: ${scenario}`,()=>{
    const result=runSmoke(scenario);
    assert.notEqual(result.status,0,`Smoke accepted ${scenario}`);
  });
}
