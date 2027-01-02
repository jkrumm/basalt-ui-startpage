.PHONY: help install check check-fast check-unwrapped light build extension browser browser-run paint paint-run deps image deploy release release-dry version verify verify-demo logs
.DEFAULT_GOAL := help
PKG ?= basalt-ui-startpage

help: ## Show targets
	@awk 'BEGIN{FS=":.*##"; printf "Targets:\n"} /^[a-zA-Z_-]+:.*##/ {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: check-unwrapped deps ## Install from the lockfile

deps:
	bun install --frozen-lockfile

# The test and build steps hold a host test slot when `factory` is installed (CI has none and runs the bare command), so
# run these targets bare: a slot run around them would swallow their step names.
slot = $(if $(shell command -v factory 2>/dev/null),factory slot run --name "basalt-ui-startpage $(1)" --,)

build: ## Build the web client and the demo with its gate on names. Needs make install first
	$(call slot,build) bun run build
	$(call slot,demo) bun run --cwd apps/web demo

extension: ## The browser extension: apps/extension/dist/unpacked and its zip. Needs make install first
	$(call slot,extension) bun run --cwd apps/extension build

# One slot around the builds and the tests that read them, so all run on one host: a slot run inside a held slot takes
# none and is placed nowhere. --mac: the step hosts have no Chrome.
browser: ## What the painting and the extension do in a real Chrome. Not part of check: CI runs it (check.yml)
	$(subst slot run,slot run --mac,$(call slot,browser)) $(MAKE) --no-print-directory browser-run

# What CI runs, so it installs too; `install` would refuse inside a lead's slot.
browser-run: deps build extension
	bun run --cwd apps/web browser
	bun run --cwd apps/extension browser

paint: ## The paint times against their bars, by hand; the mini runs it once a night (scripts/paint-nightly.sh)
	$(subst slot run,slot run --mac,$(call slot,paint)) $(MAKE) --no-print-directory paint-run

paint-run: deps build extension
	bun run --cwd apps/web paint
	bun run --cwd apps/extension paint

image: ## The Docker image through compose.yaml: build, start, token, restart, size. Needs Docker and a Chrome
	$(call slot,image) bun run --cwd apps/web compose

check: check-fast build extension ## Run all local validation: check-fast, then the web and extension builds. Non-zero on failure

check-fast: install ## Fmt, lint, typecheck, public scan, doctors and tests, without the build
	bun run fmt:check
	bun run lint:basalt
	bun run typecheck
	bun run basalt-public-scan
	bun run --cwd apps/server doctor
	[ ! -f $(HOME)/SourceRoot/dotfiles/scripts/mini-registry.ts ] || bun $(HOME)/SourceRoot/dotfiles/scripts/mini-registry.ts lint
	$(call slot,light) make --no-print-directory light

release-dry: install ## Preview the next release of PKG (default basalt-ui-startpage) from origin/master; changes nothing
	@bun run basalt-release dry "$(PKG)"

release: install ## Release PKG: preview, confirm the version, publish from CI, wait for npm. Needs gh signed in
	@bun run basalt-release release "$(PKG)"

deploy: ## Release origin/master on the mini, back to the previous release if it is not healthy (REF=<commit> for another)
	zsh scripts/deploy.sh

version: ## Print the commit the live server runs
	@curl -fsS -m 5 http://127.0.0.1:7750/health | jq -er .version

verify: ## Prove the live server runs the last deploy and serves the page
	@zsh scripts/verify.sh

verify-demo: ## Prove the public demo serves the last release (CI deploys it twice a day)
	@bash scripts/verify-demo.sh https://start.basalt-ui.com

logs: ## Last 100 lines of the server's two logs
	@tail -n 100 $(HOME)/Library/Logs/startpage.out.log $(HOME)/Library/Logs/startpage.err.log

check-unwrapped:
	@if [ "$$FACTORY_SLOT_ACTIVE" = 1 ] && [ "$$FACTORY_ROLE" = lead ]; then \
		echo "make check and check-fast take their own test slots: run them bare, not under \`factory slot run\`" >&2; exit 2; fi

light: ## Tests, in the test slot
	bun run test
