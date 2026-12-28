import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import capacitorConfig from '../capacitor.config.js';
import { ANDROID_MIN_SDK } from './config.js';

const mobileRoot = fileURLToPath(new URL('..', import.meta.url));

describe('Android application configuration', () => {
  it('keeps the permanent identity and Android 8 compatibility floor', () => {
    const gradleVariables = readFileSync(`${mobileRoot}/android/variables.gradle`, 'utf8');

    expect(capacitorConfig.appId).toBe('ru.ultimatehockey.app');
    expect(capacitorConfig.appName).toBe('Ультимейт Хоккей');
    expect(ANDROID_MIN_SDK).toBe(26);
    expect(gradleVariables).toContain('minSdkVersion = 26');
  });

  it('embeds the production web build instead of a remote application URL', () => {
    expect(capacitorConfig.webDir).toBe('../web/dist');
    expect(capacitorConfig.server?.url).toBeUndefined();
  });

  it('ships the hockey goalie launcher asset used by the installer', () => {
    const icon = readFileSync(`${mobileRoot}/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`);
    expect(createHash('sha256').update(icon).digest('hex')).toBe(
      'ba6d308fde036dab0418e6dd31193989b13df553fcff906c49e45852df3a6593',
    );
  });

  it('locks the Android activity to portrait orientation', () => {
    const manifest = readFileSync(
      `${mobileRoot}/android/app/src/main/AndroidManifest.xml`,
      'utf8',
    );

    expect(manifest).toContain('android:screenOrientation="portrait"');
  });

  it('uses the dark launcher splash with the app icon before the web view is ready', () => {
    const styles = readFileSync(`${mobileRoot}/android/app/src/main/res/values/styles.xml`, 'utf8');

    expect(styles).toContain('<item name="windowSplashScreenBackground">#08182b</item>');
    expect(styles).toContain('<item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>');
    expect(styles).toContain('<item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>');
  });
});
