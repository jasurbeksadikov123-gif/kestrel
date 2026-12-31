# Temir Qoʻriqchi

"Iron Guardian" in Uzbek. Use the plain spelling `temir-qoriqchi` in file names and links. Earlier name: Kestrel.

An original armored-flyer browser game: free flight, steady hand beams, a limited core blast.
Keep the name, suit and enemies original, not based on existing characters.

- Static site with no build step. `index.html`, `game.js` and `three.min.js` must work from any
  web host and when opened straight from disk.
- The suit flies on thrusters in the hands and feet only, none on the back.
- Greybox stage: plain boxes, flat world. Add detail only when asked.
- Planned, once the draft plays well: a boxy map based on Tashkent.
- three.js is r149, loaded as a plain script (`THREE` global). The skills in `.claude/skills`
  describe r188 modules, so check that an API exists in r149 before using it.
- Tuning numbers are at the top of `game.js` and appear in the in-game Tune panel.
- After a change, play it in a browser on desktop and on phone size, in both orientations.

Skills to load when the task calls for them: `game-feel`, `fps-shooter`, `camera-systems`,
`input-systems`, `physics-tuning`, `game-ai`, `level-design`, `audio-design`, `game-ui-ux`,
`game-visuals`, `create-game-assets`, `performance-optimization`, `threejs-*`, `web-game-playtest`.
