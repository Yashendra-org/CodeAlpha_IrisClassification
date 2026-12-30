# PetalID: Iris Species Classification

Full-stack web application and machine learning workbench classifying *Iris setosa*, *Iris versicolor*, and *Iris virginica* from sepal and petal measurements. Built for the CodeAlpha Data Science Internship (Task 1).

## Highlights

- **Verified scikit-learn Pipeline (`main.py` reference)**: Stratified 80/20 split (`SEED = 42`), in-fold `StandardScaler`, stratified 5-fold cross-validation across SVM (RBF), Logistic Regression, KNN (`k=5`), and Random Forest, followed by a single holdout test evaluation (**0.967 test accuracy**, 29 of 30 correct, with one *versicolor* predicted as *virginica*).
- **Live Full-Stack Web Application**: React 19 + TypeScript + Tailwind CSS v4 frontend paired with an Express + TypeScript REST API featuring scrypt-hashed user authentication, signed Bearer tokens, live pure-TypeScript ML inference, interactive feature scatter plot, CSV export, and persistent per-user prediction history.
- **Django REST Framework Backend (`django_backend/`)**: Complete Django 5 + DRF + SimpleJWT + scikit-learn backend mirroring the exact REST API contract for local Python execution or deployment.

## Benchmark Results (scikit-learn reference, `SEED = 42`)

| Model | CV accuracy (mean ± std) |
|---|---|
| **SVM (RBF)** | **0.967 ± 0.017** |
| Logistic Regression | 0.958 ± 0.026 |
| KNN (k=5) | 0.958 ± 0.026 |
| Random Forest | 0.950 ± 0.031 |

The four pipelines score within roughly 2 percentage points on this 150-specimen dataset, so SVM's lead is modest rather than decisive.

## Run the Web Application

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Run the Django Backend Locally

```bash
cd django_backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export DJANGO_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
python manage.py makemigrations classifier
python manage.py migrate
python manage.py runserver 8000
```
