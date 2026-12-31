Write-Host "Installing Node dependencies..."
npm install
Write-Host "Running typecheck..."
npm run lint
Write-Host "Running unit tests..."
npx tsx --test tests/ml.test.ts
Write-Host "Setup complete! Run 'npm run dev' to start the server."