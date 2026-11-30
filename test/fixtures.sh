#!/bin/sh
set -eu
dest="${1:-./fixtures}"
ffmpeg="${FFMPEG:-ffmpeg}"
mkdir -p "$dest"
"$ffmpeg" -loglevel error -y -f lavfi -i 'testsrc2=size=240x320:rate=20:duration=8' \
  -vf "drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='lt(t,2.4)'" \
  -c:v libvpx -deadline realtime -an "$dest/clip-a.webm"
"$ffmpeg" -loglevel error -y -f lavfi -i 'smptebars=size=320x240:rate=20' \
  -vf "drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='gt(t,6.4)+lt(t,2.4)'" -t 8 \
  -c:v libvpx -deadline realtime -an "$dest/clip-b.webm"
"$ffmpeg" -loglevel error -y -f lavfi -i 'sine=frequency=330:duration=4' -c:a pcm_s16le "$dest/tone.wav"
"$ffmpeg" -loglevel error -y -f lavfi -i 'color=c=0x66938b:size=320x240' -frames:v 1 "$dest/still-a.png"
"$ffmpeg" -loglevel error -y -f lavfi -i 'color=c=0xC39678:size=240x320' -frames:v 1 "$dest/still-b.png"
printf 'Test file intentionally contains no image data.\n' > "$dest/broken.png"
