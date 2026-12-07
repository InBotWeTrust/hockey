# Retro national hockey artwork — local review

Approved historical sources and national symbols: Canada1972, USA1980, Sweden1978, Finland1980, Czech Republic1998. Exact source links and original prompt set are in config.json. User instructed creation of the five collections, not a deployment or pricing change.

## Deliverables

Five country folders contain thirteen WebPs each: six player poses, two keeper poses, and five independent locker parts (helmet, gloves, hanging jersey, folded shorts, socks). All65 requested outputs are present. Open index.html through a localhost static server rooted at this repository; the gallery includes all countries, existing cabinet landmarks for courtyard/amateur/pro backgrounds, light/dark theme and an original-sprite overlay.

Built-in image_gen was used for every artwork and correction. Raw outputs remain in the default Codex generated_images directory; selected source paths are persisted in manifest.json. Selected deliverables are saved here in the project. Original game sprites, source equipment and production catalogs are not replaced. No code recoloring, source-silhouette compositing or garment-design masks were used. Delivery normalization uniformly scales generated content into the reference canvas and converts to bounded WebP.

## Generation record

- config.json: original prompts, historical source URLs, physical templates.
- first-pass-manifest.json: all65 initial outputs before surface corrections.
- corrections.json: input paths and requested changes for eight targeted surface corrections.
- before-alignment-retries.json: selected outputs before six focused silhouette retries.
- alignment-retry-prompts.json and alignment-attempts.json: retry prompts, results and selection decisions.
- manifest.json: selected delivery paths, source images, sizes, alpha bounds, IoU and mismatch counts.
- qa.json: complete decode/transparency/dimension audit and limitations.

Finland calf socks were standardized to one broad blue band. Czech socks use white/navy/white bands. The first Swedish keeper badges matched the hanging jersey's bear and wording; the user later requested three blue crowns on goalkeeper jerseys only, superseding those badges. Czech keeper mask is cream in both poses.

## Acceptance limits

The original maximum-one-pixel sprite invariant is NOT met. After uniform-scale normalization, game silhouette IoU ranges from about93.6% to98.9%, with nonzero contour mismatch in every game sprite. This collection is local visual-review artwork, not validated production gameplay art. The overlay makes this gap visible. No real-match/device acceptance, purchase, ownership, auth, migration, dev or production change is claimed.

Templates adapt historical jersey designs to the existing player's body and approved helmet/equipment construction. They are inspired game kits rather than exact photographed full historical equipment reconstructions.

## Portability

The selected65 WebPs and existing repository templates are sufficient to rebuild the gallery/audit with `node artifacts/retro-national-v1/build-gallery.cjs` from any checkout root. Template paths are repository-relative. Raw full-resolution generated PNGs are intentionally not duplicated in the repo: they are provenance references to the original Codex output directory, not portable bundled inputs. Re-running normalization requires those original PNGs (or explicitly supplying replacement input paths); exact generative reproduction is not promised.

## Final read-only review

An independent reviewer confirmed all65 unique requested keys, selected-file existence, sizes, WebP decode and transparency, and disclosure of the one-pixel acceptance gap. Follow-up fixes made template paths portable and updated the execution checklist. Browser checks cover five countries, light/dark theme, all three cabinet backgrounds, original-overlay toggle, no horizontal overflow at the observed desktop viewport and no remaining broken images after reloading the initial interrupted fetches. No real-device or gameplay acceptance is claimed.

## Approved jersey color swap

USA1980 and Finland1980 now use the approved dark-navy/white and royal-blue/white jersey variants. White/blue jersey panels and lettering were exchanged; red USA details and Finnish lion/shield identity were retained. Six player poses, two goalie poses and the hanging jersey were updated per country (18 outputs); the other four cabinet items per country retain their previous artwork. Original white variants and manifests are saved in color-swap-v1/before. Prompts and generation provenance are in color-swap-v1. Gallery artwork URLs include content revisions to avoid showing stale previews. The original maximum-one-pixel acceptance limitation remains.

## Swedish goalkeeper crowns

Both Swedish goalkeeper sprites now have three blue crowns, two above and one below, replacing the bear shield and lettering. The initial flat rendering was rejected; the selected correction uses thin woven fabric appliques with stitching, cloth shading and perspective. Other Swedish images are unchanged. Source, prompts and provenance: sweden-crowns-v1/prompts.json. Original and flat versions are preserved there for comparison. This remains local visual-review artwork; no runtime/deployment changes.

The hanging Swedish jersey was subsequently updated to the same three sewn blue crowns at the user's request. Gallery thumbnail and cabinet preview consume this single jersey asset. Prompt/source: sweden-crowns-v1/jersey-prompt.json.
