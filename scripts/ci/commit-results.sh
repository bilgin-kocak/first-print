#!/usr/bin/env bash
# Commits what a live run changed and pushes it to $BRANCH.
#
#   BRANCH=main scripts/ci/commit-results.sh "chore(live): record due run 123"
#
# The branch may move on meanwhile. The generated documents are therefore
# written on top of what it holds at each try, so they never conflict. If the
# deployment file itself conflicts, nothing is pushed and this fails. The chain
# still has the results, and the next run finds them there.
set -euo pipefail

git config user.name "first-print-live[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add ops/live deployments
if git diff --cached --quiet; then
  echo "nothing to commit"
  exit 0
fi
git commit -q -m "$1"

for wait in ${WAITS:-5 10 20 40 0}; do
  if git pull -q --rebase origin "$BRANCH"; then
    data=$(git rev-parse HEAD)
    if pnpm -s readme; then
      git add README.md docs
      git commit -q --amend --no-edit
    else
      echo "::warning::the generated documents are not up to date"
      git checkout -q -- README.md docs
    fi
    if git push -q origin "HEAD:$BRANCH"; then
      # A push with this token starts no workflow, so ask for the site's update.
      if ! git diff --quiet HEAD~1 -- deployments; then
        gh workflow run web.yml --ref "$BRANCH" || echo "::warning::the site's update was not started"
      fi
      exit 0
    fi
    git reset -q --hard "$data"
  else
    git rebase --abort 2>/dev/null || true
  fi
  sleep "$wait"
done
echo "::error::could not push the results to $BRANCH"
exit 1
