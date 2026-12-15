#!/bin/bash
# Runner scream takes that all end like moan-g12 (owner 2026-12-15: "the end of g12, make more variations of it").
# Run in apps/client/public/audio/zombies. g12's ending = from ~1.05 s, where its pitch falls away (600 → 300 Hz).
set -e
E="-ac 1 -ar 44100 -b:a 64k"; X="acrossfade=d=0.12:c1=tri:c2=tri"
for g in 1 2 3 4 5 6; do ffmpeg -hide_banner -loglevel error -y -i moan-g$g.mp3 -i moan-g12.mp3 -filter_complex "[0]atrim=0:1.1,asetpts=PTS-STARTPTS[a];[1]atrim=start=1.0,asetpts=PTS-STARTPTS[b];[a][b]$X" $E scream-g12-s$g.mp3; done
mk() { ffmpeg -hide_banner -loglevel error -y -i moan-g12.mp3 -filter_complex "[0]atrim=0:1.1,asetpts=PTS-STARTPTS[a];[0]atrim=start=1.0,asetpts=PTS-STARTPTS,$2[b];[a][b]$X" $E scream-g12-$1.mp3; }
mk long "rubberband=tempo=0.74"; mk low "rubberband=pitch=0.86"; mk high "rubberband=pitch=1.12"; mk longlow "rubberband=tempo=0.78:pitch=0.88"
cp moan-g12.mp3 scream-g12.mp3
