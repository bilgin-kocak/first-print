# ops/

How the live deployment on testnet is run, and the record of every run. GitHub Actions derives its keys from the secret `FP_MASTER_SEED`, and nothing in the repository holds them.

| File | What it is |
|---|---|
| `live/request.json` | A push that changes it starts [live.yml](../.github/workflows/live.yml) with the action it names. The top of that workflow lists the actions. |
| `live/watch.json` | A push that changes it starts [watch.yml](../.github/workflows/watch.yml), which waits for Commerce's next posting until the end date in it. |
| `live/weather.json` | The first and the last day of the season with markets on New York's high |
| `live/last-run.json` | The latest request with its outcome, its log and a link to the run |
| `live/logs/` | What each run printed. [docs/LIVE_CAPTURE.md](../docs/LIVE_CAPTURE.md) is made from these. |
| `live/captured/` | The documents that a run attested, as they were downloaded. It appears with the first of them. |

[due.yml](../.github/workflows/due.yml) needs no request. It runs every hour in the week after each release in `fixtures/schedule/next.json`.

[weather.yml](../.github/workflows/weather.yml) needs none either. It runs hourly while the weather service's reports come out, during the season in `live/weather.json`.

[confirm.yml](../.github/workflows/confirm.yml) runs four times a day. It has GitHub read the figures again for [the witness](../docs/TRUST_MODEL.md#the-witness), and needs none of our keys for that.

A run commits what it changed: the deployment file of `testnet-live`, `testnet-weather` or `testnet-open`, its log and the documents generated from them. The commands themselves are in `scripts/live.ts`, and [scripts/README.md](../scripts/README.md) has the map.
