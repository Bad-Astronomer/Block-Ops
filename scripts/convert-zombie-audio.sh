#!/bin/bash
# usage: convert.sh <raw dir> <out dir>
# The raw packs (CC0, OpenGameArt; list in apps/client/public/audio/zombies/License.txt) unzipped into <raw dir>.
R="$1"; O="$2"; mkdir -p "$O"
conv() { # src out [ss to]
  local src="$1" out="$2"; shift 2
  ffmpeg -hide_banner -loglevel error -y "$@" -i "$src" -ac 1 -ar 44100 \
    -af "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=1:stop_threshold=-45dB:stop_duration=0.15,highpass=f=60,loudnorm=I=-18:TP=-1.5:LRA=11,afade=t=in:d=0.01,areverse,afade=t=in:d=0.04,areverse" \
    -b:a 64k "$O/$out.mp3"
}
Z="$R/x_zombies/zombies"; M="$R/x_monster-sounds-volume-2/Monster-Sounds-Volume-2"
# moans
segs="0:4.42 5.34:7.70 8.38:10.92 11.87:14.21 15.08:17.45 18.35:20.70 21.78:22.62 23.29:24.32 24.92:25.92 26.48:27.59 28.39:30.67 32.0:34.6"
i=1; for s in $segs; do conv "$R/hungry-ghoul_0.ogg" "moan-g$i" -ss "${s%:*}" -to "${s#*:}"; i=$((i+1)); done
conv "$R/darsycho__zombie-moans_0.ogg" moan-d1 -ss 0 -to 3.15
conv "$R/darsycho__zombie-moans_0.ogg" moan-d2 -ss 3.6 -to 9.5
conv "$R/darsycho__zombie-moans_0.ogg" moan-d3 -ss 9.5 -to 15.8
for n in 1 2 3 4; do conv "$R/x_undead-moans/undead-$n.ogg" "moan-u$n"; done
for n in 16 17 18 21; do conv "$Z/zombie-$n.wav" "moan-z$n"; done
conv "$R/06_zombey.mp3" moan-y6; conv "$R/07_zombey.mp3" moan-y7
conv "$R/x_zombienoises/zombienoise1.ogg" moan-n1; conv "$R/x_zombienoises/zombienoise2.ogg" moan-n2
# growls
for n in 1 2 4 7 8 9 10 12 14 15 19 20 22 23; do conv "$Z/zombie-$n.wav" "growl-z$n"; done
conv "$R/01_zombey.mp3" growl-y1; conv "$R/02_zombey.mp3" growl-y2; conv "$R/03_zombey.mp3" growl-y3; conv "$R/04_zombey_0.mp3" growl-y4
# screeches (the lower, less shrill monster takes)
for n in 1 3 5 9 10 11 12 13 14 17; do f=$(ls "$M" | grep -i "^monster-$n.wav$"); conv "$M/$f" "screech-m$n"; done
conv "$R/x_zombienoises/fastzombie1.ogg" screech-f1
# deaths
for n in 3 5 6 11 13 24; do conv "$Z/zombie-$n.wav" "death-z$n"; done
