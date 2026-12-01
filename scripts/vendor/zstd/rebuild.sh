#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || $3 != *.wasm ]]; then
    printf '%s\n' 'Usage: bash rebuild.sh ZSTD_TARBALL WASI_SDK_LINUX_X64_TARBALL OUTPUT.wasm' >&2
    exit 2
fi

directory=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source_archive=$(realpath -- "$1")
sdk_archive=$(realpath -- "$2")
output=$(realpath -m -- "$3")

# Hash the original release archives before extracting them.
provenance=$(node -e 'const p = require(process.argv[1]); console.log([p.zstandard.version, p.zstandard.sha256, p.wasiSdk.version, p.wasiSdk.sha256].join(" "));' "$directory/provenance.json")
read -r source_version source_hash sdk_version sdk_hash <<< "$provenance"
printf '%s  %s\n' "$source_hash" "$source_archive" "$sdk_hash" "$sdk_archive" | sha256sum -c --strict -

work=$(mktemp -d /tmp/chv-zstd.XXXXXX)
trap 'rm -rf -- "${work:?}"' EXIT
tar -xzf "$source_archive" -C "$work"
tar -xzf "$sdk_archive" -C "$work"
source="$work/zstd-$source_version"
compiler="$work/wasi-sdk-$sdk_version-x86_64-linux/bin/clang"

# A single-threaded, no-import reactor keeps decompression inside WASM linear memory.
"$compiler" -mexec-model=reactor -O2 -DNDEBUG -DZSTD_DISABLE_ASM -I"$source/lib" \
    -Wl,--max-memory=268435456 -Wl,--strip-all \
    -Wl,--export=malloc -Wl,--export=free -Wl,--export=ZSTD_versionNumber \
    -Wl,--export=ZSTD_isError -Wl,--export=ZSTD_createDCtx -Wl,--export=ZSTD_DStreamOutSize \
    -Wl,--export=ZSTD_compressBound -Wl,--export=ZSTD_compress \
    -Wl,--export=chv_zstd_reset -Wl,--export=chv_zstd_decode -Wl,--export=chv_zstd_limit_error \
    "$directory/bridge.c" "$source"/lib/{common,compress,decompress}/*.c -o "$output"
sha256sum -- "$output"
