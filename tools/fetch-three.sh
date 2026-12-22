#!/bin/sh
# Oyunun oflayn işləməsi üçün three@0.160.0 paketini game/vendor/three-ə qoyur.
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
npm pack three@0.160.0 --silent --pack-destination "$tmp" > /dev/null
tar -xzf "$tmp"/three-0.160.0.tgz -C "$tmp"
mkdir -p game/vendor/three/build game/vendor/three/examples
cp "$tmp"/package/build/three.module.js game/vendor/three/build/
cp -r "$tmp"/package/examples/jsm game/vendor/three/examples/
cp "$tmp"/package/LICENSE game/vendor/three/
rm -rf "$tmp"
