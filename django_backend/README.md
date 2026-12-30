# PetalID — Django REST Framework Backend

Production-ready Django 5 + DRF + SimpleJWT + scikit-learn backend mirroring the exact REST API contract used by the React frontend.

## Quickstart (Local Python Environment)

```bash
cd django_backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export DJANGO_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
export DJANGO_DEBUG="true"
python manage.py makemigrations classifier
python manage.py migrate
python manage.py runserver 8000
```

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a new researcher account and issue JWT |
| `POST` | `/api/auth/login` | Public | Authenticate user and return access/refresh tokens |
| `POST` | `/api/auth/refresh` | Public | Rotate refresh token |
| `GET` | `/api/auth/me` | Bearer | Retrieve current authenticated profile |
| `GET` | `/api/models` | Public | Return 5-fold CV benchmarks and test accuracy |
| `POST` | `/api/predict` | Optional | Run live prediction across scikit-learn pipelines |
| `GET` | `/api/predictions` | Bearer | List user-scoped saved predictions |
| `POST` | `/api/predictions` | Bearer | Classify and persist prediction record |
| `DELETE` | `/api/predictions/<id>` | Bearer | Delete an owned prediction record |
