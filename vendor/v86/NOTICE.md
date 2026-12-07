# v86 and the PC firmware

These files run the Linux guest. They are stored in the repository so Terminal does not fetch them from a CDN.

| File | What it is | Version | License |
| --- | --- | --- | --- |
| `libv86.js`, `v86.wasm`, `v86-fallback.wasm` | v86, an x86 PC emulator | 0.5.494 (npm `v86`, git `3d290f2`) | BSD-2-Clause, see `LICENSE` |
| `seabios.bin` | SeaBIOS | the build shipped in [copy/v86](https://github.com/copy/v86) `bios/seabios.bin` | LGPL-2.1, see `SeaBIOS-COPYING.LESSER` |
| `vgabios.bin` | SeaVGABIOS / Bochs VGA BIOS | the build shipped in [copy/v86](https://github.com/copy/v86) `bios/vgabios.bin` | LGPL-2.1, see `SeaBIOS-COPYING.LESSER` |

Source for v86: <https://github.com/copy/v86> (tag-equivalent commit `3d290f2`).

Source for SeaBIOS: <https://www.seabios.org/> and the build scripts in <https://github.com/copy/v86/tree/master/bios>. NEXUS does not modify these binaries.

`v86.wasm` sha256: `89743e8a7cceb91f8a702b0bd84b975711e7feacff7803f577cde3cb4087502a`

`libv86.js` sha256: `512855811e6888bc85dbd3d7a3b0b54f28232d9eb0ec7252bd9f01cc60691d04`

v86 also includes Berkeley SoftFloat and a zstd decompressor under their own licenses, as described in the v86 `LICENSE` and upstream readme.
