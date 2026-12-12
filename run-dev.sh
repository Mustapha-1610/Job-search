#!/bin/sh
# Updates the code from GitHub and starts Job Finder from source (macOS/Linux).
cd "$(dirname "$0")" || exit 1
git pull --ff-only || echo "Could not update. Starting the version you already have."
npm install --no-audit --no-fund --ignore-scripts && node node_modules/electron/install.js && npm run dev
