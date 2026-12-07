# Locker menu size and dev smoke correction

## Scope

Continue the user-authorized dev correction. Preserve the approved release notes: no new product or gameplay behavior. Production deployment is outside scope. Exclude unrelated local artwork and historical release receipts.

## Evidence

- Previous release c18036c ran healthy on dev, but two Actions frontend checks timed out after 15 seconds at 24677 of 788047 JavaScript bytes. Exact complete HTTP downloads and container inspection independently confirmed that release.
- The workflow performed one uncompressed frontend download with no retry. A workflow-level regression test using an interrupted curl response observed RED (exit 28 instead of recovery).
- Extracted smoke validation into a strict shell script. Requests negotiate compression, have connection and total time bounds, and allow at most three attempts. JavaScript has a 60-second bound. Each attempt writes a fresh temporary response file; validation runs only after a complete successful download. Missing development markers, unhealthy API and exhausted downloads still fail.
- Six smoke regressions pass, including interrupted response recovery, persistent partial responses containing both expected strings, and preventing partial bytes from contaminating the next response. The same script passes against the actual dev API/frontend using read-only requests.
- Existing locker-only shrink overrides were removed, restoring shared 46px circles, 10px labels, 56px item widths and horizontal scrolling. Separate cabinet/navigation rows and symmetric selection remain. Prior browser check measured RED 34px then GREEN 46px, scrolled the menu to the arena item without opening a modal, and opened its selector by clicking. Twenty-four relevant web tests pass.

## Release status

Awaiting final local checks, PR merge and exact-commit dev deployment verification.
