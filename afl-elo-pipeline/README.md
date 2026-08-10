# AFL Elo Pipeline

A small, always-on pipeline that keeps AFL Elo ratings and match predictions
up to date automatically, using the free [Squiggle API](https://api.squiggle.com.au/).
This is intentionally separate from the AFL Tables scraper project — different
data source, different repo, no shared code.

## What it does

Every 30 minutes, a GitHub Action:
1. Pulls this season's AFL games from Squiggle
2. Updates Elo ratings for any newly-completed games
3. Recalculates win-probability predictions for every game that hasn't finished yet
4. Commits the result to `data/afl-data.json`

That file becomes your live feed — read it from anywhere via its raw GitHub URL.

## Setup (one-time)

1. Create a new **public** GitHub repo (private repos work too, but the raw
   file URL won't be publicly fetchable without a token).
2. Push everything in this folder to that repo.
3. In the repo, go to **Settings → Actions → General → Workflow permissions**
   and set it to **"Read and write permissions"** — the Action needs this to
   commit the updated data file back to the repo.
4. Open **Actions** tab → you should see "Update AFL Elo Ratings" listed.
   Click **Run workflow** once manually to seed it immediately (don't wait
   30 minutes for the first run).
5. Open `scripts/update-ratings.js` and replace the placeholder contact email
   in `USER_AGENT` with a real one — Squiggle asks for this so they can reach
   you if your usage ever causes issues.

## Using the data elsewhere

Once it's run at least once, your live data is at:

```
https://raw.githubusercontent.com/YOUR_USERNAME/YOUR_REPO/main/data/afl-data.json
```

Fetch that URL from any front end (like the picks tool) and you'll always
be reading whatever the last automated run produced — no manual entry needed
for AFL specifically.

## Notes

- GitHub's free-tier cron schedules are not perfectly punctual under load —
  expect updates within a few minutes of the 30-minute mark, not to the second.
- `processedGameIds` prevents the same completed game from being applied to
  Elo twice, even if the Action runs more often than games finish.
- If you ever want faster-than-30-min updates, you can shorten the cron
  interval, but GitHub disables schedules on repos with no activity, so a bot
  commit every run also keeps the schedule alive.
