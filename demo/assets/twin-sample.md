# Bundled twin sample

`twin-sample.glb` is the Adafruit 3777 TT gearmotor used in small 2WD chassis builds.
It is a static demonstration asset, not a reconstruction or inventory of the live camera frame.
`bob.twin()` continues to label this fallback `simulated: true` and `source: sample`.
The full workbench scene remains in the twin lane.

Source: [Adafruit CAD Parts, pinned revision](https://github.com/adafruit/Adafruit_CAD_Parts/tree/5ead410a8034146307aa99f2ab916bbd2a87114f/3777%20TT%20Motor).
The original STEP is distributed under the repository's MIT license; the notice is
preserved in `twin-sample-license.txt` and in the GLB metadata.

Converted using Cascadio 0.1.1 (Open CASCADE), `tol_linear=0.02`, `tol_angular=0.25`,
and `include_materials=True`. Original geometry and five CAD colors were retained.
PBR metalness/roughness were assigned for the yellow plastic, nylon shaft, steel
can, black end cap, and terminal metal. Units are meters; extents are
0.0224 x 0.0366 x 0.0706 m. No external buffers, textures, or decoder are required.

Verified with Khronos glTF Validator (zero errors and warnings), loaded and rendered
with Three.js GLTFLoader, and exercised by `node --test main/twin.test.js`.
