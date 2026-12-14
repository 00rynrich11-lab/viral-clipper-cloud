#!/data/data/com.termux/files/usr/bin/sh
# poll a GitHub Actions run until completed (max 30 min)
RUN=${1:-49283211671}
LOG="$HOME/projects/viral-clipper-cloud/cloud/poll-$RUN.log"
: > "$LOG"
i=0
while [ $i -lt 40 ]; do
  i=$((i+1))
  J=$(gh run view "$RUN" --json status,conclusion,url 2>&1)
  echo "$(date -u +%H:%M:%SZ) poll#$i $J" >> "$LOG"
  S=$(echo "$J" | sed -n 's/.*"status":"\([a-z_]*\)".*/\1/p')
  [ "$S" = "completed" ] && { echo "DONE $J" >> "$LOG"; exit 0; }
  sleep 45
done
echo "TIMEOUT after 30min" >> "$LOG"
exit 1
