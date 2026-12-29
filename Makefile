.PHONY: help install check check-fast check-unwrapped light build browser
.DEFAULT_GOAL := help

help: ## Show targets
	@awk 'BEGIN{FS=":.*##"; printf "Targets:\n"} /^[a-zA-Z_-]+:.*##/ {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: check-unwrapped ## Install from the lockfile
	bun install --frozen-lockfile

# The test and build steps hold a host test slot when `factory` is installed (CI has none and runs the bare command), so
# run these targets bare: a slot run around them would swallow their step names.
slot = $(if $(shell command -v factory 2>/dev/null),factory slot run --name "basalt-ui-startpage $(1)" --,)

build: ## Build the web client. Needs make install first
	$(call slot,build) bun run build

browser: build ## The painting's acceptance in a real Chrome over the built files. Not part of check
	$(call slot,browser) bun run --cwd apps/web browser

check: check-fast build ## Run all local validation: check-fast, then the web build. Non-zero on failure

check-fast: install ## Fmt, lint, typecheck, public scan, doctors and tests, without the build
	bun run fmt:check
	bun run lint:basalt
	bun run typecheck
	bun run basalt-public-scan
	bun run --cwd apps/server doctor
	$(call slot,light) make --no-print-directory light

check-unwrapped:
	@if [ "$$FACTORY_SLOT_ACTIVE" = 1 ] && [ "$$FACTORY_ROLE" = lead ]; then \
		echo "make check and check-fast take their own test slots: run them bare, not under \`factory slot run\`" >&2; exit 2; fi

light: ## Tests, in the test slot
	bun run test
