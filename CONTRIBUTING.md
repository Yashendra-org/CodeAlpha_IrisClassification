# Contributing to PetalID

Thank you for your interest in contributing to **PetalID: Iris Species Classification**!

## Getting Started

1. Fork the repository and clone your fork locally.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```

## Development & Quality Checks

Before opening a Pull Request, please ensure all checks pass:

```bash
npm run lint
npx tsx --test tests/ml.test.ts
npm run build
```

## Submitting Changes

1. Create a feature branch from main (e.g., git checkout -b feat/your-feature).
2. Keep commits focused and descriptive.
3. Open a Pull Request describing the changes and how they were tested.