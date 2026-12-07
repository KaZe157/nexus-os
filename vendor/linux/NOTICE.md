# Linux guest image

NEXUS boots this image locally. Nothing is downloaded from a third party when Terminal opens.

## What it is

Alpine Linux 3.25.0 (x86, 32-bit) with the Alpine `linux-virt` kernel 7.3.7-1-virt. v86 only emulates a 32-bit PC, so this is the 32-bit Alpine build, not the 64-bit one.

The kernel is the unmodified `vmlinuz-virt` from Alpine. The initrd is Alpine's official minirootfs plus four kernel modules needed to mount a shared folder (`netfs`, `9pnet`, `9pnet_virtio`, `9p`) and a small `/init` script. That script is also stored next to this file as `init`. NEXUS did not modify the kernel or the Alpine packages.

Boot lands in a root shell (`nexus:~#`). It does not start Alpine's full OpenRC service manager. That keeps memory use down on an iPhone. `uname`, `ls`, `cat`, and the rest of BusyBox are the real Alpine userland, and `/etc/alpine-release` reads `3.25.0`.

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
- `initrd.gz`: `33f784a3799c72fc0c7f12f929187953ef37d71aebc2285a47de6d2b480c34da`
