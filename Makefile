PYTHON ?= python
# Every folder under templates/ with a Makefile is a template.
TEMPLATES := $(patsubst templates/%/Makefile,%,$(wildcard templates/*/Makefile))

.DEFAULT_GOAL := help
.PHONY: help list new install test lint check-catalog

help: ## List available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

list: ## List the templates
	@for t in $(TEMPLATES); do echo "  $$t"; done

new: ## Scaffold a new template: make new NAME=subscriptions-trial
	@test -n "$(NAME)" || { echo "Usage: make new NAME=my-template"; exit 1; }
	@echo "$(NAME)" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$$' || { echo "NAME must be kebab-case"; exit 1; }
	@test ! -e templates/$(NAME) || { echo "templates/$(NAME) already exists"; exit 1; }
	cp -r scaffold templates/$(NAME)
	sed -i 's/__NAME__/$(NAME)/g' templates/$(NAME)/README.md templates/$(NAME)/pyproject.toml templates/$(NAME)/app/main.py
	@echo "Created templates/$(NAME). Add a row for it to the Templates table in README.md."

install: ## Install dependencies of every template
	@for t in $(TEMPLATES); do $(MAKE) -C templates/$$t install || exit 1; done

test: ## Test every template
	@for t in $(TEMPLATES); do echo "== $$t"; $(MAKE) -C templates/$$t test || exit 1; done

lint: ## Lint every template
	@for t in $(TEMPLATES); do echo "== $$t"; $(MAKE) -C templates/$$t lint || exit 1; done

check-catalog: ## Fail if a template is missing from the README table
	@missing=0; for t in $(TEMPLATES); do \
		grep -q "](templates/$$t)" README.md || { echo "README.md has no row for templates/$$t"; missing=1; }; \
	done; exit $$missing
