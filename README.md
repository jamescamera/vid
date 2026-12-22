# One More Acorn

A first-person browser game. You are a red squirrel in an oak wood: run along limbs, leap between trees, bring enough acorns home before dark, and freeze when the hawk comes over. Every acorn you carry shortens your next leap.

It is built on the world of [Squirrel View](https://github.com/Zambrini/squirrel-view-opus-5-6) by Daniel Zambrini, a 30-second film made entirely of code. The bark, leaves, trees, ferns, acorns, furred paws and sounds all come from his generators, reduced to about 5 MB for real-time use.

## Play

```sh
tools/bake.sh     # once: grows the assets into assets/ (needs git, ffmpeg, Python 3.11+)
npm start         # then open http://localhost:8080
```

| | Desktop | Phone |
|---|---|---|
| Run, climb | W A S D, walk into a trunk | left thumb |
| Look | mouse | right thumb |
| Leap | hold Space, let go | hold Leap, let go |
| Sprint | Shift | push the stick to its edge |
| Smell out acorns | E | Sniff |
| Pause, sound | Esc or P, M | II |

## How it works

- `src/world.js`: tree layout, limbs, and one signed-distance function over everything solid
- `src/player.js`: the squirrel walks on the zero surface of that function, so trunk, limb and ground join without special cases
- `src/scene.js`, `src/materials.js`: bark meshes shrunk onto the same surface, leaves, floor, light, air
- `src/paws.js`, `src/hawk.js`, `src/sound.js`, `src/main.js`: paws, hawk, audio, rules and interface
- `tools/bake.py`: calls Squirrel View's modules and packs the results
- `npm test`: sends a simulated squirrel through the wood and checks that it never falls through anything and that every gap can be leapt

## Licence note

Squirrel View has no licence file at the time of writing, so none of its code or generated assets are committed here; `bake.sh` fetches the project and generates them on your machine. Ask its author before you publish or sell a build. three.js is included under the MIT licence (`vendor/three.LICENSE`).
