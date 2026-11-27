PYTHON ?= python
PORT ?= 8000
PIP_ARGS ?=

.DEFAULT_GOAL := help
.PHONY: help install run test lint clean e2e

help: ## List available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-10s %s\n", $$1, $$2}'

install: ## Install app and dev dependencies
	$(PYTHON) -m pip install $(PIP_ARGS) -r requirements-dev.txt

run: ## Run the app with reload on PORT (reads .env)
	$(PYTHON) -m uvicorn app.main:create_app --factory --reload --port $(PORT) --env-file .env

test: ## Run the test suite
	$(PYTHON) -m pytest -q

e2e: ## Full flow against your Stripe sandbox (test keys in .env; E2E_ARGS=--keep keeps the account)
	PYTHONPATH=. $(PYTHON) scripts/e2e_sandbox.py $(E2E_ARGS)

lint: ## Lint and check formatting with ruff
	$(PYTHON) -m ruff check .
	$(PYTHON) -m ruff format --check .

clean: ## Remove caches
	rm -rf .pytest_cache .ruff_cache connect.db
	find . -path ./.venv -prune -o -name __pycache__ -type d -exec rm -rf {} +
