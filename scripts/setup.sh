#!/usr/bin/env bash
set -euo pipefail

npm install
npm run lint
npx tsx --test tests/ml.test.ts
echo "Setup complete! Run 'npm run dev' to start the server."