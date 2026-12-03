# NewGen artwork sources

- `rusty-iron.webp` and `rusty-iron-02.webp`: owner-supplied rusted-iron texture images, optimized for the desktop shell and surfaces. Verify the owner's source/license before redistributing outside the owner's project.

- `metal.webp`: resized from the user-supplied rusty_iron.webp, identified by the user-provided Poly Haven source: https://polyhaven.com/a/rusty_iron . Confirm provenance before public release.
- `smoke.webp`: Kenney Smoke Particles, PNG/White puff/whitePuff01.png, resized. CC0.
- `particle.webp`: Kenney Particle Pack, PNG (Transparent)/circle_01.png, resized. CC0.
- `click.wav` and `notice.wav`: Kenney Interface Sounds, Audio/click_002.ogg, converted to mono PCM, second sound is a repeated variant. CC0.
- Kenney: https://kenney.nl/ ; CC0: https://creativecommons.org/publicdomain/zero/1.0/
- Tactical illustrations: original procedural SVG art for NewGen; not game screenshots or exact representations of map geography.

- Rajdhani and Exo 2 fonts: upstream Google Fonts repository, SIL Open Font License 1.1; full licenses bundled next to the fonts.

## Command deck renderer usage

- Window and navigation: owner-supplied `rusty_iron.webp` (bundled `rusty-iron.webp`).
- Cards, workspace panes, Settings, Backups, Logs, dialogs and notifications: owner-supplied `rusty_iron_02.webp` (bundled `rusty-iron-02.webp`).
- Map-card covers: existing bundled NewGen map cover assets from the supplied Assets archive; existing fallback map art is retained. The HUD palette is adapted from its `HUD-UI/design-tokens.css`. Confirm image provenance before external redistribution.
- Atmospheric accents: the existing Kenney smoke and particle conversions above. Existing interaction audio remains opt-in. The other supplied Kenney packs were reviewed, but not imported wholesale.

## MONOLITH V3 scene

- `assets/monolith/winter-scene.webp`: optimized from the owner's approved `13_53_25-1.png`; one common static photographic-style generated scene, no UI baked in.
- Motion: one CSS fog layer, paused while the renderer document is hidden; reduced motion leaves the scene static.

- `assets/monolith/astraeos-panorama.webp`: approved `13_53_26-2.png`, reserved for the detailed Astraeos header.
- `assets/monolith/Astraeos_WP.webp`: approved `14_05_07-1.png`, snowy coastal ruins for the Astraeos card and map-list thumbnail.
- Other `assets/monolith/*_WP.webp`: owner-supplied generated landscapes, associated by map token (Ragnarok, The Island, The Center, Valguero, Aberration, Scorched Earth, Extinction). Lost Colony and Genesis retain their existing bundled map art. The multi-biome picture is `cluster.webp`, used as general cluster art, never a Genesis cover.
- The `button-*`, `tile-*`, `status-*`, `panel-corner` and `separator` WebP files are individual crops of the supplied bronze-graphite UI sprite sheet. Controls remain interactive DOM components; artwork is decorative.
