#!/usr/bin/env bash
# install.sh - set up the one-way Ventura -> Orbique FMS sync on Ventura's server.
#
#   bash install.sh            1) download the sync program, 2) make a MySQL login that can only READ the 'ventura'
#                              database, 3) make the settings file (without the FMS key: you paste that yourself)
#   bash install.sh --test     one dry run: reads the database and says what it would send; sends nothing
#   bash install.sh --verify   compares Ventura with FMS (every record, money totals, files) and says NOTHING LOST or
#                              what is missing; changes nothing
#   bash install.sh --catch-up adds to FMS what Ventura has and FMS does not (after FMS stopped taking the sync); records
#                              both have that differ are kept in FMS's sync_held table for checking, never overwritten
#   bash install.sh --start    one real run now, then every 5 minutes from cron
#   bash install.sh --stop     stops the 5-minute runs (FMS keeps what it has)
#   bash install.sh --remove   stops it and removes the program, its settings and the read-only MySQL login
#   bash install.sh --two-way  also write changes staff make in FMS (bookings, payments, customers, tasks, cars, car papers,
#                              company settings) into Ventura,
#                              through Ventura's own admin API with a Ventura staff login made for the sync (asks for it)
#   bash install.sh --one-way  back to one way (FMS changes are no longer written into Ventura)
#   bash install.sh --act-as   also write expenses, staff income, bank-ins and deposit refunds, credited to the FMS staff
#                              member who made them (needs Ventura's integration-login change; the sync login must be
#                              marked as the integration login in Ventura)
#   bash install.sh --no-act-as  stop writing those four
#
# It never changes Ventura's app, code, database tables or files. The only things it adds on this server:
#   /opt/ventura-sync (program), /etc/ventura-sync (settings, root only), /var/lib/ventura-sync (what was sent),
#   /etc/cron.d/ventura-sync (only after --start), /var/log/ventura-sync.log, MySQL login 'fms_sync' (SELECT only).
set -u -o pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run it as root (or with sudo)."; exit 1; }
COMMIT=54ee894646fdccfa346250613d6ddc2fa32efc62
RAW=https://raw.githubusercontent.com/arnobmridha90/orbiquefms-website/$COMMIT/tools
DIR=/opt/ventura-sync; CONF=/etc/ventura-sync; STATE=/var/lib/ventura-sync
PY="/usr/bin/python3 -I $DIR/ventura-sync/ventura_sync.py --config $CONF/env"
DEB=/etc/mysql/debian.cnf
q() { mysql --defaults-file=$DEB -N -B -e "$1"; }

case "${1:-}" in
  --test)  $PY --dry-run; exit $? ;;
  --verify) $PY --verify; exit $? ;;
  --catch-up) $PY --catch-up; exit $? ;;
  --start)
    grep -q '^FMS_SERVICE_KEY=.\+' $CONF/env || { echo "Paste the FMS key into $CONF/env first (nano $CONF/env)."; exit 1; }
    echo "First run (the first one sends everything; photos follow in 300 MB slices every 5 minutes)..."
    $PY | tee -a /var/log/ventura-sync.log
    echo "2-59/5 * * * * root $PY >> /var/log/ventura-sync.log 2>&1" > /etc/cron.d/ventura-sync
    chmod 644 /etc/cron.d/ventura-sync
    echo "STARTED: it now runs every 5 minutes. Progress: tail /var/log/ventura-sync.log"; exit 0 ;;
  --stop)  rm -f /etc/cron.d/ventura-sync; echo "STOPPED (FMS keeps what it has)."; exit 0 ;;
  --two-way)
    [ -s $CONF/env ] || { echo "Run bash $0 first."; exit 1; }
    while :; do
      read -r -p "Ventura admin address [https://admin.venturacars.my]: " API; API=${API:-https://admin.venturacars.my}
      case "$API" in http://*|https://*) break ;; *) echo "   That is not a web address (it must start with https://). Press Enter for the usual one." ;; esac
    done
    read -r -p "Ventura username made for the sync (Owner role): " VU
    read -r -s -p "Its password (not shown): " VP; echo
    [ -n "$VU" ] && [ -n "$VP" ] || { echo "FAILED: username and password are both needed"; exit 1; }
    sed -i '/^TWO_WAY=/d;/^VENTURA_API=/d;/^VENTURA_USER=/d;/^VENTURA_PASSWORD=/d' $CONF/env
    (umask 077; printf 'TWO_WAY=1\nVENTURA_API=%s\nVENTURA_USER=%s\nVENTURA_PASSWORD=%s\n' "$API" "$VU" "$VP" >> $CONF/env); unset VP
    code=$(/usr/bin/python3 -I -c '
import json, sys, urllib.request, urllib.error
c = dict(l.rstrip("\n").split("=", 1) for l in open(sys.argv[1]) if "=" in l and not l.startswith("#"))
r = urllib.request.Request(c["VENTURA_API"].rstrip("/") + "/api/auth/token/", json.dumps({"username": c["VENTURA_USER"], "password": c["VENTURA_PASSWORD"]}).encode(), {"Content-Type": "application/json"})
try:
    print(urllib.request.urlopen(r, timeout=30).status)
except urllib.error.HTTPError as e:
    print(e.code)
except Exception:
    print("no-answer")' $CONF/env)
    [ "$code" = 200 ] || { echo "FAILED: Ventura did not accept that login (answer $code). Nothing else changed; run --two-way again."; sed -i '/^TWO_WAY=/d' $CONF/env; exit 1; }
    echo "TWO-WAY ON: from the next run (within 5 minutes) changes made in FMS go into Ventura. Log: tail /var/log/ventura-sync.log"; exit 0 ;;
  --one-way) sed -i '/^TWO_WAY=/d' $CONF/env; echo "ONE-WAY again: FMS changes are no longer written into Ventura."; exit 0 ;;
  --act-as)
    grep -q '^TWO_WAY=1' $CONF/env 2>/dev/null || { echo "Run bash $0 --two-way first."; exit 1; }
    sed -i '/^VENTURA_ACT_AS=/d' $CONF/env; echo 'VENTURA_ACT_AS=1' >> $CONF/env
    echo "ACT-AS ON: from the next run, expenses, staff income, bank-ins and deposit refunds made in FMS go into Ventura too."; exit 0 ;;
  --no-act-as) sed -i '/^VENTURA_ACT_AS=/d' $CONF/env; echo "ACT-AS OFF: those four are no longer written into Ventura."; exit 0 ;;
  --remove)
    rm -f /etc/cron.d/ventura-sync; rm -rf $DIR $CONF $STATE
    q "DROP USER IF EXISTS 'fms_sync'@'localhost';" && echo "REMOVED: program, settings and the read-only login are gone."; exit 0 ;;
  "") ;;
  *) echo "Unknown option $1 (see the top of this file)"; exit 2 ;;
esac

command -v python3 >/dev/null || { echo "FAILED: python3 is missing"; exit 1; }
python3 -c 'import sys; sys.exit(sys.version_info < (3, 8))' || { echo "FAILED: python3 is older than 3.8"; exit 1; }

echo "== 1. Program ($COMMIT)"
mkdir -p $DIR/ventura-sync/vendor $DIR/ventura-import
while read -r sum path; do
  dest=$DIR/$path; mkdir -p "$(dirname "$dest")"
  curl -fsSL "$RAW/$path" -o "$dest.new" || { echo "FAILED: could not download $path"; exit 1; }
  echo "$sum  $dest.new" | sha256sum -c --quiet || { echo "FAILED: $path is not the expected file"; rm -f "$dest.new"; exit 1; }
  mv "$dest.new" "$dest"
done <<'SUMS'
9beca80a891ef14d63a3d0c0d0b71ebcfb7b80986d10921e84fe0370a967f295 ventura-sync/ventura_sync.py
33ddf5a5d2b5eea67b6ec092d55ec2a2b1b23c506d3f5234f9b5a103226d64fd ventura-sync/ventura_writeback.py
4de15da4c61dc132f4fb9ab763063e693d521a80fd0e87943b9a453dd4c19d6c ventura-sync/vendor/PyMySQL-1.1.1-py3-none-any.whl
325d2986f7b2b238b97b52cf69d71e6ad8bb64b001a472fc09800356b5c82f88 ventura-import/ventura_export.py
SUMS
chmod -R go-w $DIR; echo "   ok"

echo "== 2. Read-only MySQL login 'fms_sync'"
mkdir -p $CONF; chmod 700 $CONF
SOCK=$(q "SELECT @@socket") || { echo "FAILED: cannot log in to MySQL with $DEB"; exit 1; }
if [ ! -s $CONF/my.cnf ]; then
  # long and mixed (upper, lower, digits, a sign) so it passes MySQL's password policy; no quotes or # in it
  P="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-36)-Fs9.q"
  q "CREATE USER IF NOT EXISTS 'fms_sync'@'localhost' IDENTIFIED BY '$P'; ALTER USER 'fms_sync'@'localhost' IDENTIFIED BY '$P';" || { echo "FAILED: could not create the login"; exit 1; }
  (umask 077; printf '[client]\nuser=fms_sync\npassword=%s\nsocket=%s\n' "$P" "$SOCK" > $CONF/my.cnf); unset P
fi
q "GRANT SELECT ON \`ventura\`.* TO 'fms_sync'@'localhost';" || { echo "FAILED: could not give it read access"; exit 1; }
echo "   ok: $(q "SHOW GRANTS FOR 'fms_sync'@'localhost'" | grep -c 'SELECT ON') read grant, no other rights"

echo "== 3. Settings file $CONF/env"
mkdir -p $STATE; chmod 700 $STATE
if [ ! -s $CONF/env ]; then
  (umask 077; cat > $CONF/env <<CFG
MYSQL_DEFAULTS=$CONF/my.cnf
MYSQL_DB=ventura
FMS_URL=https://sxrbrmdbaczhluwlbupn.supabase.co
FMS_SLUG=ventura
MEDIA_ROOT=/var/www/ventura-api/media
PRIVATE_MEDIA_ROOT=$(grep -s '^PRIVATE_MEDIA_ROOT=.\+' /var/www/ventura-api/.env | cut -d= -f2- | tr -d '"' || true)
STATE_DIR=$STATE
FILE_BUDGET_MB=300
FMS_SERVICE_KEY=
CFG
  )
  sed -i 's#^PRIVATE_MEDIA_ROOT=$#PRIVATE_MEDIA_ROOT=/var/www/ventura-api/media_private#' $CONF/env
fi
echo "   ok"
echo
echo "INSTALLED (not running yet). Next: nano $CONF/env, paste the FMS key after FMS_SERVICE_KEY=, save,"
echo "then: bash $0 --test"
