PYTHON ?= python
PORT ?= 8000
PIP_ARGS ?=
NPM ?= npm

.DEFAULT_GOAL := help
.PHONY: help install run build serve test lint clean e2e

help: ## List available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-10s %s\n", $$1, $$2}'

install: ## Install back-end and front-end dependencies
	$(PYTHON) -m pip install $(PIP_ARGS) -r requirements-dev.txt
	$(NPM) --prefix frontend ci

run: ## Dev: API on :8000 + Vite on :5173 (open http://localhost:5173; reads .env)
	$(PYTHON) scripts/dev.py

build: ## Build the front end into frontend/dist
	$(NPM) --prefix frontend run build

serve: build ## Build, then serve app + API from FastAPI on PORT (reads .env)
	SERVE_FRONTEND=frontend/dist $(PYTHON) -m uvicorn app.api:create_app --factory --port $(PORT) --env-file .env

test: ## Run the back-end and front-end test suites
	$(PYTHON) -m pytest -q
	$(NPM) --prefix frontend test

e2e: ## Full flow against your Stripe sandbox (test keys in .env; E2E_ARGS=--keep keeps the account)
	PYTHONPATH=. $(PYTHON) scripts/e2e_sandbox.py $(E2E_ARGS)

lint: ## Lint and check formatting (ruff), lint and type-check the front end
	$(PYTHON) -m ruff check .
	$(PYTHON) -m ruff format --check .
	$(NPM) --prefix frontend run lint

clean: ## Remove caches and the front-end build
	rm -rf .pytest_cache .ruff_cache connect.db frontend/dist
	find . -path ./.venv -prune -o -path ./frontend/node_modules -prune -o -name __pycache__ -type d -exec rm -rf {} +
