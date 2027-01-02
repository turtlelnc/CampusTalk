#!/usr/bin/env bash
# Rehearse with generated data in two fresh data directories. No host volumes,
# published ports, production credentials or commands against a running database.
set -euo pipefail
cd "$(dirname "$0")/.."
{
  cat <<'SETUP'
set -euo pipefail
umask 077
start_database() {
  local dir="/tmp/$1"
  mkdir "$dir"
  mysqld --no-defaults --initialize-insecure --datadir="$dir" --log-error="$dir/init.log"
  local token
  token=$(cat /proc/sys/kernel/random/uuid)
  printf "ALTER USER 'root'@'localhost' IDENTIFIED BY '%s';\n" "$token" > "$dir/bootstrap.sql"
  printf '[client]\nprotocol=tcp\nhost=127.0.0.1\nport=3344\nuser=root\npassword=%s\n' "$token" > /tmp/client.cnf
  mysqld --no-defaults --daemonize --datadir="$dir" --socket="$dir/mysql.sock" \
    --log-error="$dir/mysql.log" --pid-file="$dir/mysql.pid" --init-file="$dir/bootstrap.sql" \
    --bind-address=127.0.0.1 --port=3344 --mysqlx=0 --skip-log-bin --innodb-buffer-pool-size=64M
  mysql --defaults-file=/tmp/client.cnf -e 'CREATE DATABASE campustalk_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
}
dump() {
  mysqldump --defaults-file=/tmp/client.cnf --single-transaction --hex-blob --skip-comments \
    --no-tablespaces --set-gtid-purged=OFF --skip-add-drop-table --order-by-primary campustalk_test
}
# MySQL can print an explicit character set after restoring a column with
# this collation. The collation already specifies utf8mb4. Normalize only
# that spelling in column declarations and keep every data row.
fingerprint() {
  sed -E 's/^([[:blank:]]+`[^`]+` [a-z]+(\([0-9]+\))?) CHARACTER SET utf8mb4 (COLLATE utf8mb4_unicode_ci)([ ,])/\1 \3\4/' "$1" |
    sha256sum
}
start_database original
mysql --defaults-file=/tmp/client.cnf campustalk_test <<'SQL'
SETUP
  for migration in apps/api/prisma/migrations/*/migration.sql; do
    cat "$migration"
    printf '\n'
  done
  cat <<'CHECK'
INSERT INTO User(id,schoolId,username,password,role) VALUES ('teacher','school','demo','disabled','TEACHER');
INSERT INTO ClassRoom(id,schoolId,name,createdBy) VALUES ('room','school','Fixture','teacher');
INSERT INTO Document(id,owner,kind,body,bytes) VALUES ('task','teacher','task','{"seq":1,"status":"interrupted"}',0x00FF1234);
INSERT INTO TaskEvent(taskId,seq,type,payload) VALUES ('task',1,'task.interrupted','{}');
INSERT INTO Audit(id,owner,target,action,details) VALUES ('audit','teacher','task','interrupted','{}');
INSERT INTO PointLedger(id,schoolId,classId,recipientType,recipientId,points,kind,reason,evidence,status,businessKey,operatorId)
  VALUES ('points','school','room','class','room',2,'public','fixture','[]','approved','unique','teacher');
INSERT INTO LearningEvent(id,classId,sourceKey,version,authorId,content,state)
  VALUES ('event','room',REPEAT('a',64),1,'teacher','{"title":"练习"}','published');
INSERT INTO LearningRecipient(id,eventId,studentId,progress,updatedAt) VALUES ('recipient','event','student','{}',NOW(3));
SQL
dump > /tmp/snapshot.sql
mysqladmin --defaults-file=/tmp/client.cnf shutdown
start_database restored
mysql --defaults-file=/tmp/client.cnf campustalk_test < /tmp/snapshot.sql
dump > /tmp/restored.sql
original=$(fingerprint /tmp/snapshot.sql)
restored=$(fingerprint /tmp/restored.sql)
if [[ "$original" != "$restored" ]]; then
  echo "Restored schema or data differs from the source dump." >&2
  exit 1
fi
mysql --defaults-file=/tmp/client.cnf campustalk_test <<'SQL'
SELECT VERSION() AS mysql, COUNT(*) AS tables_restored FROM information_schema.tables WHERE table_schema = DATABASE();
SELECT COUNT(*) AS events, HEX(MAX(d.bytes)) AS attachment FROM TaskEvent t JOIN Document d ON d.id = t.taskId;
SELECT COUNT(*) AS recipients FROM LearningRecipient r JOIN LearningEvent e ON e.id = r.eventId;
SELECT SUM(points) AS points FROM PointLedger;
SQL
mysqladmin --defaults-file=/tmp/client.cnf shutdown
echo "Fresh data directory restore matched the normalized source schema and data."
CHECK
} | docker run --rm -i --pull=never --network none --user mysql --entrypoint /bin/bash mysql:8.4 -s
