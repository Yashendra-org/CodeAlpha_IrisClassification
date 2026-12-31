# Architecture Overview

## High-Level Structure

- **Frontend (src/)**: React 19 + TypeScript + Vite + Tailwind CSS v4 single-page application.
  - Communicates with the backend via /api/* endpoints (src/api.ts).
  - Interactive views for classification, dataset inspection, confusion matrix, CV intervals, scatter plots, and prediction history (src/components/).
- **Backend (server.ts, server/)**: Express + TypeScript REST API.
  - server/ml.ts: Pure-TypeScript ML engine (TrainedDatasetEngine) supporting svm_rbf, logistic_regression, knn_5, and andom_forest with stratified splitting and standardization.
  - server/auth.ts & server/security.ts: Scrypt password hashing, signed Bearer tokens, rate limiting, and security headers.
  - server/store.ts & server/irisData.ts: Dataset and per-user prediction persistence.
- **Django Reference Backend (django_backend/)**: Django 5 + DRF + SimpleJWT + scikit-learn implementation mirroring the REST API contract, complete with wsgi.py, sgi.py, uild.sh, migrations/, 	emplates/, static/, and media/.
- **ML Workspace (data/, 
otebooks/, models/, eports/figures/, config.yaml)**: Structured directories for raw/interim/processed datasets, EDA notebooks, saved model artifacts, exported figures, and centralized hyperparameters.