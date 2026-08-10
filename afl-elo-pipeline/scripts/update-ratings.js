// update-ratings.js
// Pulls AFL fixture/result data from the Squiggle API, updates Elo ratings
// from any newly-completed games, and writes predictions for upcoming games.
//
// Squiggle API: https://api.squiggle.com.au/
// No API key required, but Squiggle asks that requests carry a descriptive
// User-Agent identifying the app and a contact method.

const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '..', 'data', 'afl-data.json');
const YEAR = new Date().getFullYear();
const HOME_ADVANTAGE = 35; // Elo points added to the home team's rating
const K_FACTOR = 24;
const USER_AGENT = 'ed-afl-elo-pipeline (personal project, contact: set-your-email-here)';

function loadState() {
  if (fs.existsSync(DATA_FILE)) {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  }
  return { ratings: {}, processedGameIds: [], upcomingPicks: [], lastUpdated: null };
}

function saveState(state) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
}

function getRating(state, teamName) {
  if (!(teamName in state.ratings)) {
    state.ratings[teamName] = 1500;
  }
  return state.ratings[teamName];
}

function eloProb(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

async function fetchSquiggle(query) {
  const url = `https://api.squiggle.com.au/?${query}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT }
  });
  if (!res.ok) {
    throw new Error(`Squiggle request failed: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

function applyResult(state, game) {
  const home = game.hteam;
  const away = game.ateam;
  const margin = game.hscore - game.ascore;

  const ratingHome = getRating(state, home) + HOME_ADVANTAGE;
  const ratingAway = getRating(state, away);

  const expectedHome = eloProb(ratingHome, ratingAway);
  const actualHome = margin > 0 ? 1 : (margin < 0 ? 0 : 0.5);

  const marginMult = Math.min(Math.log(Math.abs(margin) + 1) / Math.log(20) + 0.5, 2.0);
  const delta = K_FACTOR * marginMult * (actualHome - expectedHome);

  state.ratings[home] = getRating(state, home) + delta;
  state.ratings[away] = getRating(state, away) - delta;
}

async function main() {
  const state = loadState();

  // 1. Pull all games for the current season.
  const { games } = await fetchSquiggle(`q=games;year=${YEAR}`);

  // 2. Apply any newly-completed games (complete === 100) we haven't processed yet.
  const completed = games.filter(g => g.complete === 100 && g.hscore != null && g.ascore != null);
  const newlyCompleted = completed.filter(g => !state.processedGameIds.includes(g.id));

  newlyCompleted
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .forEach(g => {
      applyResult(state, g);
      state.processedGameIds.push(g.id);
    });

  // 3. Build predictions for games that haven't finished yet.
  const upcoming = games.filter(g => g.complete < 100);
  state.upcomingPicks = upcoming.map(g => {
    const ratingHome = getRating(state, g.hteam) + HOME_ADVANTAGE;
    const ratingAway = getRating(state, g.ateam);
    const probHome = eloProb(ratingHome, ratingAway);
    const pick = probHome >= 0.5 ? g.hteam : g.ateam;
    const confidence = probHome >= 0.5 ? probHome : 1 - probHome;
    return {
      gameId: g.id,
      round: g.round,
      roundname: g.roundname,
      date: g.date,
      hteam: g.hteam,
      ateam: g.ateam,
      venue: g.venue,
      probHome: Math.round(probHome * 1000) / 1000,
      pick,
      confidence: Math.round(confidence * 1000) / 1000
    };
  });

  state.lastUpdated = new Date().toISOString();
  saveState(state);

  console.log(`Processed ${newlyCompleted.length} new completed game(s).`);
  console.log(`${state.upcomingPicks.length} upcoming fixture(s) with predictions.`);
  console.log(`Ratings snapshot:`, state.ratings);
}

main().catch(err => {
  console.error('Pipeline failed:', err);
  process.exit(1);
});
