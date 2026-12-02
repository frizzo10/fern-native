#!/bin/bash
# Makes Fern's spoken arrival notification sounds (EN + ES) with Fern's own voice (fern-speak),
# converts them to WAV (iOS notification sounds: WAV/AIFF/CAF, max 30 s) and commits them.
# Run on a Mac (uses the built-in afconvert). app.config.js adds them to the build when the files exist.
set -e
cd "$(dirname "$0")/.."
mkdir -p assets/sounds
say() {
  curl -sf -X POST https://app.clickpickandcook.com/.netlify/functions/fern-speak \
    -H 'Content-Type: application/json' \
    -d "{\"text\":\"$2\",\"locale\":\"$1\"}" -o "/tmp/fern_arrival_$1.mp3"
  afconvert -f WAVE -d LEI16@22050 "/tmp/fern_arrival_$1.mp3" "assets/sounds/fern_arrival_$1.wav"
  echo "made assets/sounds/fern_arrival_$1.wav ($(afinfo "assets/sounds/fern_arrival_$1.wav" | grep duration))"
}
say en "Hi, it's Fern. You're at the store. Tap the notification and I'll open this week's sale ad. If nobody has scanned it yet, hold up the circular and say ready."
say es "Hola, soy Fern. Ya estás en la tienda. Toca la notificación y abriré las ofertas de esta semana. Si nadie ha escaneado el folleto, sostenlo y di listo."
git add assets/sounds/fern_arrival_en.wav assets/sounds/fern_arrival_es.wav
git commit -m "Fern's spoken arrival notification sounds"
git push
