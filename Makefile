PYTHON ?= python
BACKEND := backend
install:
	cd $(BACKEND) && $(PYTHON) -m pip install -e .
migrate:
	cd $(BACKEND) && $(PYTHON) -m scripts.migrate
run:
	cd $(BACKEND) && $(PYTHON) -m uvicorn app.main:create_app --factory --reload --host 0.0.0.0 --port 8000
test:
	cd $(BACKEND) && $(PYTHON) -m pytest
lint:
	cd $(BACKEND) && $(PYTHON) -m compileall app tests
up:
	docker compose up -d
down:
	docker compose down
