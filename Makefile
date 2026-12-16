.PHONY: serve test all lint tutor tutor-dry status next diagnostic review \
        lab-01 lab-02 lab-03 lab-04 lab-05 lab-06

PORT ?= 4174
PYTHON ?= python3

serve:
	@echo "Serving Telephony to SIP PBX at http://127.0.0.1:$(PORT)/"
	@$(PYTHON) -m http.server $(PORT) --bind 127.0.0.1 --directory site

test: lint
	@$(PYTHON) -m unittest discover -s labs -p "test_*.py" -v
	@$(PYTHON) -m unittest discover -s tutor/tests -p "test_*.py" -v

lint:
	@$(PYTHON) scripts/lint_site.py

all: lab-01 lab-02 lab-03 lab-04 lab-05 lab-06

lab-01:
	@$(PYTHON) labs/01-sip-parser-fsm/cmd/main.py

lab-02:
	@$(PYTHON) labs/02-registrar-digest/cmd/main.py

lab-03:
	@$(PYTHON) labs/03-rtp-jitter-dtmf/cmd/main.py

lab-04:
	@$(PYTHON) labs/04-nat-symmetric-rtp/cmd/main.py

lab-05:
	@$(PYTHON) labs/05-mini-b2bua-pbx/cmd/main.py

lab-06:
	@$(PYTHON) labs/06-edge-security-scale/cmd/main.py

status:
	@$(PYTHON) tutor/tutor.py status

next:
	@$(PYTHON) tutor/tutor.py next

diagnostic:
	@$(PYTHON) tutor/tutor.py diagnostic

review:
	@$(PYTHON) tutor/tutor.py review

tutor:
	@$(PYTHON) tutor/tutor.py session

tutor-dry:
	@$(PYTHON) tutor/tutor.py session --dry-run
