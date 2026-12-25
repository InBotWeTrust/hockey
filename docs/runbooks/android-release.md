# Android release runbook

This runbook publishes a signed APK to `ultimatehockey.ru`. A green candidate build is not permission to publish. The protected `android-production` environment must require an owner approval after physical-device acceptance of the exact candidate SHA-256.

## Permanent configuration

Create the permanent signing identity once in an owner-controlled secure location. Independently verify and retain its SHA-256 certificate fingerprint. The candidate job is restricted to `main` and uses the separately protected `android-signing` environment. Configure its environment secrets without printing them in workflow logs:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_PASSWORD`

Configure these `android-production` environment secrets:

- `ANDROID_MANIFEST_PRIVATE_KEY`

The workflow continues to use the existing repository deploy secrets `DEPLOY_HOST`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, and `DEPLOY_PATH`.

Configure the non-secret repository variables `ANDROID_SIGNING_CERT_SHA256`,
`ANDROID_MANIFEST_KEY_ID`, and `ANDROID_MANIFEST_PUBLIC_KEYS_JSON`. Protect both environments with a required owner reviewer and restrict
them to `main`. The signing approval allows building the candidate; the later
`android-production` approval allows publication only after physical-device acceptance.

The public manifest key matching `ANDROID_MANIFEST_KEY_ID` must already be present in the application and in `ANDROID_MANIFEST_PUBLIC_KEYS_JSON`. Never rotate the Android keystore: losing or replacing it permanently breaks in-place updates.

Current production identities (verify them against GitHub Variables before every candidate):

- APK signing certificate SHA-256: `2893c7191ca877b0e71f16cf4e839d31db0d11c23ba9e9d2a8d751997c0b497f`
- manifest key id: `android-manifest-554cef5a349b36e9`

## Android provider registration

Before testing native login, register the Android package `ru.ultimatehockey.app` and the certificate for the exact build with both providers. Keep debug and release registrations separate. Use the existing game bot and VK ID application so the server can resolve the same accounts. Do not change the bot webhook or existing browser callbacks.

- [Telegram Android login](https://github.com/TelegramMessenger/telegram-login-android) uses BotFather → Bot Settings → Login Widget. Set the GitHub variable `ANDROID_TELEGRAM_ID` to the numeric client ID matching the bot. Register the Android SHA-256 fingerprint. Use the App URL from Native Login with `/tglogin` appended. The production return link is `https://app761665447-login.tg.dev/tglogin`. Its numeric app ID is independent of the client ID. Verify the package and certificate at `/.well-known/assetlinks.json` on that host. The app uses Telegram's cross-app protocol with a server-held PKCE verifier. The server needs outbound HTTPS access to Telegram OAuth and its public signing keys.
- [VK ID Android SDK](https://github.com/VKCOM/vkid-android-sdk) uses the Android platform for the game’s existing VK ID project. Set `ANDROID_VK_ID` to the server's VK_APP_ID (defaults to 54571497) and `ANDROID_VK_SDK_KEY` in android-signing to the mobile SDK key intended for inclusion in the APK. Never supply a privileged server secret. Check `vk<client_id>://vk.ru/blank.html` and register the signing fingerprint required by VK ID.
- Verify the updated server supports `POST /api/mobile/auth/native/complete` before distributing the APK. Without provider configuration, installed clients get a manual browser retry. With no supported provider installed the existing browser flow is used.
- Test each installed provider with a real device. Confirm account identity, cancellation, switching back, process restart, invitation code, repeated link handling and session persistence. Test the fallback separately with the provider absent. A simulated provider response does not prove a real login.

## MAX для Android и PWA

- До выпуска отдельно перенесите из dev серверный вход MAX вместе с миграцией `287_max_login.sql` и проверьте её номер относительно актуальной ветки main. Для каждой среды проверьте настройки бота и секрета вебхука, доставку событий на `/api/auth/max/webhook` и ответ `max: true` от `GET /api/auth/providers`. Сохраните действующие подписки Кубка и dev. Одного APK для включения MAX недостаточно.
- На экране входа проверьте один ряд иконок Telegram, VK и MAX. С установленным MAX кнопка «Открыть MAX» должна открыть бота в `ru.oneme.app`. Сверьте номер, подтвердите запрос и вернитесь в игру. Проверьте повторный запуск игры во время ожидания и отмену. Без приложения браузер открывается только по отдельному нажатию.
- Проверьте существующую карьеру MAX и отдельное подтверждение для нового игрока. Вход через MAX не привязывает карьеру Telegram или VK.

## 1. Select versions

Choose a unique `versionCode` greater than every APK ever published. Choose a filename-safe `versionName`. This workflow requires `minimumSupportedVersionCode` to remain at the currently active value (or `1` for the first release). Raising it requires a separate explicitly approved mandatory-update change after the replacement is public and accepted. Write concise Russian release notes.

Do not reuse a versioned APK filename or version code. Android downgrade rollback is prohibited. A bad release is superseded by a new build with a higher `versionCode`.

## 2. Build the unpublished candidate

Run the `Android Release` workflow from the exact reviewed Git SHA with the four inputs. The candidate job runs repository checks, reconstructs the keystore only in the runner temporary directory, builds and verifies the signed APK, then removes the keystore in an `always()` cleanup step.

Record from the Actions summary and downloaded candidate artifact:

- workflow URL, run id, attempt, and Git SHA;
- `versionName`, `versionCode`, and `minimumSupportedVersionCode`;
- APK SHA-256 and byte size;
- package id `ru.ultimatehockey.app` and minimum SDK 26;
- signing certificate fingerprint.

Stop if any value differs from the requested or permanent value. Do not rebuild on the VPS and do not copy signing material to the VPS.

## 3. Physical-device acceptance

Install the candidate artifact on a real Android 8.0+ device. Record PASS against its exact SHA-256 for launch, embedded assets, VK login, Telegram login, session persistence, FCM notification and deep link, background/resume, and user-confirmed APK update. Confirm an in-place update preserves application data and uses the same signer.

Before changing any VK or Telegram callback, verify the signed candidate's App Link:

```bash
adb shell pm get-app-links ru.ultimatehockey.app
```

The canonical `ultimatehockey.ru` association must be verified. Confirm browser Telegram/VK flows continue to work; provider callback changes remain a separate explicitly approved action.

## 4. Approve protected publication

Approve the waiting `Publish accepted candidate` job only when the physical-device checklist says PASS for the exact SHA-256 shown by that workflow run. Reject or cancel it if the candidate was rebuilt, the artifact hash differs, or any required evidence is missing.

Publication uploads the already-built APK to a private staging directory outside the Caddy web root, checks size, hash, and manifest signature, moves the APK to its immutable versioned filename, verifies the public HTTPS bytes, and atomically renames the signed manifest to `current.json` last. A failure before the final rename leaves clients on the previous manifest.

Never overwrite an existing versioned APK. Never activate the manifest before the public artifact read-back succeeds.

## 5. Public read-back

After the workflow is green, independently verify:

```bash
curl -fsSL https://ultimatehockey.ru/api/mobile/android/release | jq .
curl -fsSL https://ultimatehockey.ru/.well-known/assetlinks.json | jq .
curl -fsSL https://ultimatehockey.ru/download/android
```

Download the exact manifest `apkUrl`, compare its byte size and SHA-256 with the accepted candidate, and confirm the manifest signature in a production client. Check canonical, legacy, `www`, and dev routing; publication must not enable the legacy-domain Phase 2 redirect.

Only after this read-back and repeat device acceptance may a later higher release raise `minimumSupportedVersionCode`. Raising it makes older clients mandatory-update, so treat that change as its own release decision.

## Failure stops

Stop without activation when signing identity, extracted package/version/minimum SDK, candidate hash, physical-device acceptance, public APK bytes, App Link association, or protected approval is missing or mismatched. Preserve evidence and diagnose; do not bypass checks.

If an activated release is bad, publish a corrected APK with a higher `versionCode`. Do not rotate the keystore, overwrite the old APK, build on the server, lower the public artifact in place, or attempt an Android downgrade rollback.

## Переход Telegram на OpenID Connect

Переключение Login Widget в BotFather затрагивает весь бот. Сначала проверьте переход на отдельном тестовом боте и тестовой базе. Убедитесь, что dev и прод используют разные токены. Смена вебхука, адресов VK и настроек Mini App для этого перехода не требуется.

1. Выложите согласованную версию клиента и сервера с выключенным флагом. Проверьте прежний вход и обновление установленной PWA. Старая открытая вкладка может потребовать перезагрузки.
2. На тестовом боте в BotFather откройте Bot Settings → Login Widget → Switch to OpenID Connect Login. В Allowed URLs добавьте фактический HTTPS-адрес тестовой PWA. Проверьте все точки входа SDK на этом домене — `/login`, `/demo` и `/mobile-auth/telegram`. SDK передаёт текущий путь без параметров. Заголовок Cross-Origin-Opener-Policy: same-origin блокирует связь с окном Telegram.
3. Для dev задайте `STAGING_TELEGRAM_OIDC_ENABLED=true` и пересоздайте сервер в рамках согласованного релиза. Проверьте `GET /api/auth/providers` — `telegramOidc: true`, числовой `telegramId` соответствует Client ID бота. Секреты Telegram в клиент не передаются. Для Android отдельно зарегистрируйте пакет и сертификат соответствующей сборки, как указано выше.
4. На прежнем игроке сверьте ID и прогресс, проверьте отмену, повторный вход, вход после демо, возврат на телефоне и запасной путь через браузер. Отдельно проверьте Mini App, VK и MAX. При отсутствии подписанного поля `id` вход должен завершиться ошибкой. Использовать `sub` вместо Telegram ID нельзя.
5. Только после приёмки и согласования переключите рабочего бота и `TELEGRAM_OIDC_ENABLED=true` в одном окне обслуживания. Зарегистрируйте `https://ultimatehockey.ru` и каждый дополнительный рабочий домен PWA по результатам проверки. Между переключениями возможен перерыв во входе через Telegram. Заранее проверьте на тестовом боте доступность возврата к старому виджету. Для отката требуется восстановить режим бота и выключить серверный флаг. Если BotFather не позволяет вернуться, сохраняйте OIDC и исправляйте конфигурацию, оставив доступными остальные способы входа.
