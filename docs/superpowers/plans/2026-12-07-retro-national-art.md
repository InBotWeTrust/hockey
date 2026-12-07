# Retro National Artwork Implementation Plan

> Execute inline with superpowers:executing-plans. User explicitly instructed creation after approving the selected historical designs; no further approval gate is needed for this artwork scope.

**Goal:** Deliver five complete national uniform artwork sets and a local comparison gallery.
**Architecture:** Add versioned assets without replacing existing game/cabinet art. Store generation prompts, source paths and validation alongside artwork; serve a standalone local gallery.
**Tech Stack:** Built-in image_gen, existing WebP assets, Node/sharp for delivery conversion and geometry inspection, static HTML.
**Spec:** docs/superpowers/specs/2026-12-07-retro-national-art-design.md

## Global Constraints
- Generation only for artwork; preserve gameplay pose and camera.
- Five kits x thirteen separate assets; true transparency for sprites and cabinet parts.
- Local only; no prices, release notes, migrations, auth changes or deployment.

## Review Focus
- Distorted silhouette or stick/skate position: measure against original and show overlays.
- Historic markings: inspect fronts and keep front-only artwork off backs.
- Cabinet fit: inspect every separate part at existing registration.
- Helmet opening and folded shorts: visually inspect each output.
- Missing/corrupt outputs: decode and check complete manifest before reporting completion.

## Tasks
- [x] Record all source templates and historic references in artifacts/retro-national-v1.
- [x] For each country generate hanging jersey, other four cabinet parts, six player poses and two keeper poses with separate built-in calls; persist prompts and outputs after every call.
- [x] Inspect each output, regenerate concrete failures and preserve originals.
- [x] Convert selected outputs to bounded WebP sizes, validate transparency/dimensions/completeness and record silhouette metrics.
- [x] Build and open local HTML gallery with sprites, cabinet registration, original comparisons and country names.

## Delivery status

All65 local artwork outputs, surface corrections, six alignment retries, gallery and decode/alpha/dimension audit complete. Strict maximum-one-pixel silhouette acceptance remains unmet and is disclosed in qa.json, README and the gallery; no runtime integration or deployment.
