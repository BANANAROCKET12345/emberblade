# Character model generator

The ten character models in `public/models/` are built by the code in this folder. No mesh is
downloaded or hand-sculpted: every head, hair strand, coat and weapon is a list of cross-sections
in `chars.py`, and every face is painted by `face.py`.

| File | What it does |
| --- | --- |
| `lib.py` | Mesh helpers: lofted rings, hair strands, blades, skin weights, vertex colours |
| `chars.py` | One function per character (`CHARS` lists them) |
| `face.py` | Paints the 1024 px face texture for a style |
| `build.py` | Runs inside Blender: skins the mesh to the skeleton and exports a `.glb` |
| `rig.glb` | The skeleton only (Quaternius Universal Base Characters, CC0) |

## Rebuild a model

Needs Blender 4.2 or newer, Python 3 with Pillow, and Node.

```sh
cd tools/models
python face.py hero face.png
blender -b --python build.py -- hero rig.glb hero_raw.glb face.png
npx @gltf-transform/cli optimize hero_raw.glb ../../public/models/hero.glb \
  --compress meshopt --texture-compress webp --texture-size 1024 \
  --simplify false --join false --palette false --instance false --flatten false
```

| Character (`build.py`) | Face style (`face.py`) | File in `public/models/` |
| --- | --- | --- |
| `hero` | `hero` | `hero.glb` |
| `thrall` | `ghoul` | `thrall.glb` |
| `acolyte` | `mask` | `acolyte.glb` |
| `wraith` | `shade` | `wraith.glb` |
| `bomber` | `goblin` | `bomber.glb` |
| `warden` | `plain` | `warden.glb` |
| `crusher` | `brute` | `crusher.glb` |
| `boss_iron_reaper` | `reaper` | `boss_iron_reaper.glb` |
| `boss_storm_twins` | `twin` | `boss_storm_twins.glb` |
| `boss_crimson_sovereign` | `queen` | `boss_crimson_sovereign.glb` |

Delete `face.png` and `*_raw.glb` afterwards; they are not part of the game.

## Conventions

- Blender space: Z up, the character faces −Y, its left side is +X, feet on Z = 0, T-pose.
- Colour is the vertex colour multiplied by the face texture. Everything except the face maps to
  the white strip at the bottom of the texture.
- Models draw with cel shading and an ink outline when their manifest entry has `"toon": true`.
