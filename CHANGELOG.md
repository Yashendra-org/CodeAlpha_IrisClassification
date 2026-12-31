# Changelog

All notable changes to **PetalID: Iris Species Classification** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-31

### Added
- React 19 + TypeScript + Tailwind CSS v4 frontend (src/) with interactive classifier, feature scatter plot, confusion matrix, cross-validation interval plot, dataset uploader, and prediction history.
- Express + TypeScript backend (server.ts, server/) with scrypt password hashing, Bearer token authentication, rate limiting, security headers, and pure-TypeScript ML inference (SVM RBF, Logistic Regression, KNN k=5, Random Forest).
- Django 5 + Django REST Framework + SimpleJWT + scikit-learn reference backend (django_backend/).
- Project documentation, Docker setup, CI workflow, and unit tests.