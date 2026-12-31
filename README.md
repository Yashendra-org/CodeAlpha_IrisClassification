# PetalID: Iris Species Classification

Full-stack web application and machine learning workbench classifying *Iris setosa*, *Iris versicolor*, and *Iris virginica* from sepal and petal measurements. Built for the CodeAlpha Data Science Internship (Task 1).

## Highlights

- **Verified scikit-learn Pipeline (main.py reference)**: Stratified 80/20 split (SEED = 42), in-fold StandardScaler, stratified 5-fold cross-validation across SVM (RBF), Logistic Regression, KNN (k=5), and Random Forest, followed by a single holdout test evaluation (**0.967 test accuracy**, 29 of 30 correct, with one *versicolor* predicted as *virginica*).
- **Live Full-Stack Web Application**: React 19 + TypeScript + Tailwind CSS v4 frontend paired with an Express + TypeScript REST API featuring scrypt-hashed user authentication, signed Bearer tokens, live pure-TypeScript ML inference, interactive feature scatter plot, CSV export, and persistent per-user prediction history.
- **Django REST Framework Backend (django_backend/)**: Complete Django 5 + DRF + SimpleJWT + scikit-learn backend mirroring the exact REST API contract for local Python execution or deployment.

## Preview & Walkthrough

![PetalID Frontend Preview](reports/figures/frontend-preview.png)

- **Complete Website Walkthrough Video:** [website-walkthrough.webm](reports/figures/website-walkthrough.webm)

## Benchmark Results (scikit-learn reference, SEED = 42)

| Model | CV accuracy (mean ± std) |
|---|---|
| **SVM (RBF)** | **0.967 ± 0.017** |
| Logistic Regression | 0.958 ± 0.026 |
| KNN (k=5) | 0.958 ± 0.026 |
| Random Forest | 0.950 ± 0.031 |

The four pipelines score within roughly 2 percentage points on this 150-specimen dataset, so SVM's lead is modest rather than decisive.

## Project Structure

```text
CodeAlpha_IrisClassification/
├── .github/                 # CI workflows & issue templates
├── config/                  # Environment configuration (app.config.json)
├── data/                    # raw/, interim/, processed/ datasets
├── django_backend/          # Django 5 + DRF + scikit-learn backend (WSGI/ASGI, build.sh)
├── docs/                    # Architecture & technical documentation
├── models/                  # Saved ML model artifacts
├── notebooks/               # Jupyter notebooks (iris_eda.ipynb)
├── public/                  # Static public assets
├── reports/figures/         # Exported evaluation plots
├── scripts/                 # Setup automation scripts (setup.ps1, setup.sh)
├── server/                  # Express auth, ML engine, security, and store modules
├── src/                     # React 19 + TypeScript + Tailwind frontend
├── tests/                   # Unit tests (ml.test.ts)
├── CHANGELOG.md             # Version history
├── CONTRIBUTING.md          # Contribution guidelines
├── Dockerfile               # Container image definition
├── LICENSE                  # MIT License
├── Makefile                 # Workflow automation commands
├── config.yaml              # Centralized ML hyperparameters & paths
├── docker-compose.yml       # Docker Compose service definition
└── server.ts                # Express + Vite server entry point
```

## Run the Web Application

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Run with Docker

```bash
docker compose up --build
```

### Lint, Test & Build

```bash
npm run lint
npx tsx --test tests/ml.test.ts
npm run build
```

## Run the Django Backend Locally

```bash
cd django_backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export DJANGO_SECRET_KEY="Zgb6t6FB5qqiZRGUMBgYjTchRSvOkzTOirT9OP0IZ3IEKM1-ii753jqCJ8TqPBsG"
python manage.py makemigrations classifier
python manage.py migrate
python manage.py runserver 8000
```

## Documentation & License

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Contributing Guidelines](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [MIT License](LICENSE)