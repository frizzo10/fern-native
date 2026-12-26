#!/bin/bash
# Random-tap test of the whole app in a simulated iPhone (no real phone, no real server). Works in a copy at /tmp/bug.
# Usage: tools/smoke/run.sh [first seed] [last seed] [taps per seed]   Run one at a time: it needs a lot of memory.
set -e
R=$(cd "$(dirname "$0")/../.." && pwd); rm -rf /tmp/bug; mkdir /tmp/bug; cd "$R"; tar cf - --exclude=node_modules --exclude=.git . | tar xf - -C /tmp/bug
cd /tmp/bug; cp -r tools/smoke/. .; npm ci --no-audit --no-fund
npm i -D --legacy-peer-deps --no-audit --no-fund jest-expo@56 jest@29 babel-preset-expo@56 @react-native/jest-preset@0.85 react-test-renderer@19.2.3 @testing-library/react-native@13
FROM=${1:-1} TO=${2:-8} STEPS=${3:-240} npx jest monkey || true
node show.js
