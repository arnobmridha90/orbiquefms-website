# Ventura → FMS sync (one way, every 5 minutes)

`ventura_sync.py` runs on Ventura's server from cron. It reads Ventura's database with a login that can only SELECT,
maps it with `../ventura-import/ventura_export.py` (the same mapping as the first import), and sends only what changed to
the FMS company (Supabase REST, service key). Photos and documents go up a few hundred MB per run until all are there.
Ventura's app, database and files are never changed. In FMS the company is view-only (`identity.mirror`, status `paused`).

Test without a server: `python3 fake_fms.py &` (port 8799), then run the script against a local MySQL copy with a config
whose `FMS_URL=http://127.0.0.1:8799` and `FMS_SERVICE_KEY=svc`; `curl 127.0.0.1:8799/dump` shows what arrived.

Install, switch off and undo steps are in INSTALL.md (given to the owner one step at a time; needs his go-ahead).

## Two-way (since 15 Dec 2026)

`bash install.sh --two-way` (asks for a Ventura staff login made for the sync, Owner role) turns on
`ventura_writeback.py`: before each pull, changes staff saved in FMS to bookings (incl. payments, slips, voids),
customers and tasks are written into Ventura through Ventura's own admin API, field by field. Records born in FMS keep
their FMS id (state `idmap`) and take Ventura's booking number. Ventura's refusals go to the company's `syncProblems`
and come back to the person as a notification. In FMS the company then has `identity.mirror.writable =
["bookings","customers","tasks","audit","staffChat"]` and status `active`; everything else stays view-only
(`can_write_coll`, migration 0003). `bash install.sh --one-way` turns it off again.

Test: a local Ventura (runserver :8765 on MariaDB, made-up data from seed_demo.py), `test/fake_fms2.py`, then
`python3 test/two_way_test.py <env> test` (18 checks).
