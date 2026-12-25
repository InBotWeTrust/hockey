import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function repoFile(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
}

const caddy = repoFile('Caddyfile');
const compose = repoFile('docker-compose.yml');
const productionWorkflow = repoFile('.github/workflows/deploy.yml');
const productionSmoke = repoFile('deploy/smoke-production.sh');
const devWorkflow = repoFile('.github/workflows/deploy-dev.yml');

describe('production domain migration phase 1', () => {
  it('serves the Android association in a dedicated handle before the web fallback', () => {
    const block = caddy.match(/handle \/\.well-known\/assetlinks\.json\s*\{([\s\S]*?)\n\s*\}/)?.[1];
    expect(block).toContain('header Content-Type application/json');
    const links = JSON.parse(block!.split('`')[1]!);
    expect(links[0].target.package_name).toBe('ru.ultimatehockey.app');
    expect(links[0].target.sha256_cert_fingerprints[0].replaceAll(':','').toLowerCase()).toBe(
      '2893c7191ca877b0e71f16cf4e839d31db0d11c23ba9e9d2a8d751997c0b497f',
    );
  });

  it('serves canonical and legacy production hosts while redirecting www', () => {
    expect(caddy).toContain('{$APP_DOMAIN}, {$LEGACY_APP_DOMAIN}');
    expect(caddy).toContain('{$WWW_APP_DOMAIN}');
    expect(caddy).toContain('redir https://{$APP_DOMAIN}{uri} 308');
    expect(caddy).toContain('{$DEV_APP_DOMAIN}');
  });

  it('gives shared Caddy explicit safe hostname defaults', () => {
    expect(compose).toContain('APP_DOMAIN: ${APP_DOMAIN:-ultimatehockey.ru}');
    expect(compose).toContain(
      'LEGACY_APP_DOMAIN: ${LEGACY_APP_DOMAIN:-hockey.inbotwetrust.ru}',
    );
    expect(compose).toContain('WWW_APP_DOMAIN: ${WWW_APP_DOMAIN:-www.ultimatehockey.ru}');
    expect(compose).toContain(
      'DEV_APP_DOMAIN: ${DEV_APP_DOMAIN:-dev.ultimatehockey.ru}',
    );
  });

  it('smokes only the canonical production origin and preserves the Caddy compatibility host', () => {
    expect(productionWorkflow).toContain('APP_DOMAIN: ultimatehockey.ru');
    expect(productionWorkflow).toContain('LEGACY_APP_DOMAIN: hockey.inbotwetrust.ru');
    expect(productionWorkflow).toContain('WWW_APP_DOMAIN: www.ultimatehockey.ru');
    expect(productionWorkflow).toContain(
      'HEALTH_URL: https://ultimatehockey.ru/api/health',
    );
    expect(productionWorkflow).not.toContain('LEGACY_URL:');
    expect(productionWorkflow).toContain('run: bash deploy/smoke-production.sh');
    expect(productionSmoke).toContain('https://ultimatehockey.ru/api/health');
    expect(productionSmoke).not.toContain('hockey.inbotwetrust.ru');
    expect(productionWorkflow).toContain('DEV_APP_DOMAIN: dev.ultimatehockey.ru');
  });

  it('keeps dev on its current host and preserves production hosts for shared Caddy', () => {
    expect(devWorkflow).toContain('DEV_APP_DOMAIN: dev.hockey.inbotwetrust.ru');
    expect(devWorkflow).toContain('APP_DOMAIN: ultimatehockey.ru');
    expect(devWorkflow).toContain('LEGACY_APP_DOMAIN: hockey.inbotwetrust.ru');
    expect(devWorkflow).toContain('WWW_APP_DOMAIN: www.ultimatehockey.ru');
    expect(devWorkflow).toContain(
      'HEALTH_URL: https://dev.hockey.inbotwetrust.ru/api/health',
    );
  });
});
