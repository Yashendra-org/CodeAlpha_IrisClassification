.PHONY: install dev lint test build django-migrate django-run

install:
	npm install

dev:
	npm run dev

lint:
	npm run lint

test:
	npx tsx --test tests/ml.test.ts

build:
	npm run build

django-migrate:
	cd django_backend && python manage.py makemigrations classifier && python manage.py migrate

django-run:
	cd django_backend && python manage.py runserver 8000