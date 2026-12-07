# Linux guest image

NEXUS boots this image locally. Nothing is downloaded from a third party when Terminal opens.

## What it is

Alpine Linux 3.25.0 (x86, 32-bit) with the Alpine `linux-virt` kernel 7.3.7-1-virt. v86 only emulates a 32-bit PC, so this is the 32-bit Alpine build, not the 64-bit one.

The kernel is the unmodified `vmlinuz-virt` from Alpine. The initrd is Alpine's official minirootfs plus four kernel modules needed to mount a shared folder (`netfs`, `9pnet`, `9pnet_virtio`, `9p`) and a small `/init` script. That script is also stored next to this file as `init`. NEXUS did not modify the kernel or the Alpine packages.

Boot lands in a root shell (`nexus:~#`). It does not start Alpine's full OpenRC service manager. That keeps memory use down on an iPhone. `uname`, `ls`, `cat`, and the rest of BusyBox are the real Alpine userland, and `/etc/alpine-release` reads `3.25.0`.

The initrd also contains three unmodified network modules from that same kernel package (`failover`, `net_failover`, `virtio_net`), gunzipped so `insmod` can load them. Virtio itself is already built into the kernel. They exist so the guest can use v86's fetch network. The `/init` script brings that interface up with BusyBox `udhcpc` and points `apk` at the package shelf under `vendor/linux/repo/`.

## Where the bytes came from

- Mini root filesystem: <https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/x86/alpine-minirootfs-3.25.0-x86.tar.gz>
- Kernel package (binary, unmodified): <https://dl-cdn.alpinelinux.org/alpine/v3.25/main/x86/linux-virt-7.3.7-r1.apk>
- Kernel recipe, including Alpine's patches and the `virt` config: <https://gitlab.alpinelinux.org/alpine/aports/-/tree/v3.25.0/main/linux-lts> built with `FLAVOR=virt`
- Upstream kernel source named by that recipe: <https://cdn.kernel.org/pub/linux/kernel/v7.x/linux-7.3.tar.xz>

## Licenses

- The Linux kernel is GPL-2.0. Source is available from the links above. NEXUS distributes the unmodified Alpine binary and does not offer a separate fork.
- Programs inside the minirootfs keep the licenses Alpine ships them under (BusyBox is GPL-2.0, musl is MIT, and other packages vary). Alpine's policy is at <https://www.alpinelinux.org/>.
- The `/init` script in this folder was written for NEXUS and is part of the NEXUS project.

## Checksums (sha256)

- `vmlinuz`: `bd19935d44d218be2e4bc5a11576e0404021ad7ec9af83f3cc599ee7552a4f87`
- `initrd.gz`: `38d8aa9defb116d610b811d1da770ea5c61f1ea9c8cc8ae02a3db25c9430c5e6`

## Package shelf

`vendor/linux/repo/v3.25/shelf/x86/` is a small Alpine v2 repository (an `APKINDEX.tar.gz` plus the `.apk` files it names). The packages are the official Alpine 3.25.0 x86 builds, unmodified, from `https://dl-cdn.alpinelinux.org/alpine/v3.25/main/x86/`. The index lists only this shelf, so `apk search` does not offer packages that are not here. It is not signed with Alpine's key; the guest runs `apk --allow-untrusted` for that reason. Each `.apk` is still the official file, and apk checks it against the checksum in the index.

Programs on the shelf: `nano`, `curl`, `less`, `htop`, and `file`, plus the libraries they need (`libncursesw`, `ncurses-terminfo-base`, `libcurl`, `brotli-libs`, `c-ares`, `libidn2`, `libunistring`, `libpsl`, `nghttp2-libs`, `zstd-libs`, `libmagic`, `lsof`). BusyBox `wget` is already in the base image. sha256 of each file:

| File | sha256 |
| --- | --- |
| `APKINDEX.tar.gz` | `b04b4d26c3a409c5e9a215bfce5bff382f9c59c9806c1f4c756a7eb57e9eb7f9` |
| `brotli-libs-1.2.1-r0.apk` | `cecb2446890a49f5dcaed0d996812a6a2040e4477a7d3a603af1c5d853c71052` |
| `c-ares-1.34.9-r0.apk` | `5bd885343460f06f4096ed367caef860459ad0c6858fa399c1894000a168006a` |
| `curl-8.23.0-r0.apk` | `289cb4746871d1fab737f103dcf242a11df59f0b61ca8ca826603c04386c8725` |
| `file-5.48-r0.apk` | `07d118a01e934170c7f8b73770b19b4a410b83120100422fd5af01479343b29f` |
| `htop-3.5.3-r0.apk` | `dc071d9c032e648bb5c45c079e82713454cd72f7caced8cd3d6156ba553b0583` |
| `less-710-r0.apk` | `ad7dc045e1092ef96dae382bdf3268ae3738e8998502e0a96e79ac74351a396d` |
| `libcurl-8.23.0-r0.apk` | `464268afa6661d62ab5ba0e3307c085fae883e60893a8a8b5437fcfd91d27706` |
| `libidn2-2.3.8-r0.apk` | `464dc918b47a45b06791c6dac4353f7dc663edfca379060a447ff2db42b2b533` |
| `libmagic-5.48-r0.apk` | `95af9673d5c08527b4961f3984db757ef80e1623184012bd5ca167387d105c9a` |
| `libncursesw-6.6_p20261114-r0.apk` | `37a1e9f45f83ca6a8b5f1e6d0f152f61009226cf865e5a85172cfb9b5f4bebf4` |
| `libpsl-0.21.5-r3.apk` | `e3300c20156ea5c2336ab457cfabbc068253bf873e379b4e5598cbb6c24c31c6` |
| `libunistring-1.4.2-r0.apk` | `556fab28ce8cda64c0812a9990f16dd698b5b7696ca30ad133adde02b292da16` |
| `lsof-4.99.7-r0.apk` | `63e164ee89603837002fe75b9bc09cef8923632dcc6ea7a8dc4f5d17dc94825e` |
| `nano-9.3-r0.apk` | `6412e0e79f78e78e9fcf9ff487f1ceea17d44992302793198c81a39d0877bac5` |
| `ncurses-terminfo-base-6.6_p20261114-r0.apk` | `f9d064a61e3fca59d33193d377ec48fe5ce58a506c83ef97774dab93d8e5ea12` |
| `nghttp2-libs-1.71.0-r0.apk` | `ce6e4b604d8c7797931bdecca78cd4c49ee0132748c4fd46cc2adcf997c8d62d` |
| `zstd-libs-1.6.0-r1.apk` | `21bcb8555a663da8696127acc013cbe178d48a37210fb9c154b787ce7f36b134` |
