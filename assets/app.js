(() => {
  'use strict';

  const STORAGE_KEY = 'dbd-tournament-control-v1';
  const TEAM_LIBRARY_KEY = 'dbd-tournament-team-library-v1';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('dbd-tournament-live') : null;
  const scoringDefaults = {
    killerFirstHookPoints: 2, killerFirstHookMax: 4,
    killerOtherHookPoints: 1, killerOtherHookMax: 8,
    killerMoriPoints: 2, killerFourKillPoints: 10,
    survivorGenPoints: 2, survivorGenMax: 5,
    survivorEscapePoints: 2, survivorEscapeMax: 4,
    survivorAllEscapePoints: 10, penaltyPoints: 5
  };

  const emptyScore = () => ({
    killerFirstHooks: 0, killerOtherHooks: 0, killerMori: false,
    killerFourKill: false, killerPenalties: 0, survivorGens: 0,
    survivorEscapes: 0, survivorFourEscape: false, survivorPenalties: 0
  });

  const freshState = () => ({
    teams: [], playersByTeam: {}, playerCardsByTeam: {}, teamCards: {}, settings: { groupSize: 3, tournamentFormat: 'groups', knockoutSize: 4, placementMatch: 0, qualifiersPerGroup: 2, seedingMode: 'cross-group', groupTiebreaker: 'head-to-head', knockoutTiebreaker: 'higher-seed', groupDoubleRound: true, knockoutDoubleRound: true, showPotentialPoints: false, showOverallStandings: true, yellowCardLimit: 2, scoring: { ...scoringDefaults } },
    groupDates: {}, rounds: [], drafts: {},
    current: {
      fixtureId: '', roundName: 'Aktuelle Runde', killerTeam: '',
      survivorTeam: '', killerPlayer: '', survivorPlayers: [], hooksByPlayer: {}, forfeitRole: '',
      score: emptyScore(), updatedAt: null
    }
  });

  function loadState() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!stored) return freshState();
      const originalTeams = Array.isArray(stored.teams) ? stored.teams : [];
      const legacyGrouped = stored.groups
        ? [...(stored.groups.A || []), ...(stored.groups.B || [])] : [];
      const teams = [...new Set(originalTeams.length ? originalTeams : legacyGrouped)].filter(Boolean);
      const { groups: legacyGroups, ...storedState } = stored;
      return {
        ...freshState(), ...storedState, teams,
        playersByTeam: Object.fromEntries(teams.map(team => [team,
          Array.isArray(stored.playersByTeam?.[team]) ? stored.playersByTeam[team] : []
        ])),
        playerCardsByTeam: Object.fromEntries(teams.map(team => [team, Object.fromEntries(
          (Array.isArray(stored.playersByTeam?.[team]) ? stored.playersByTeam[team] : []).map(player => [player, {
            yellow: Math.max(0, Number(stored.playerCardsByTeam?.[team]?.[player]?.yellow) || 0),
            red: Boolean(stored.playerCardsByTeam?.[team]?.[player]?.red)
          }])
        )])),
        teamCards: Object.fromEntries(teams.map(team => [team, {
          yellow: Math.max(0, Number(stored.teamCards?.[team]?.yellow) || 0),
          red: Boolean(stored.teamCards?.[team]?.red)
        }])),
        settings: {
          groupSize: Math.max(2, Math.min(12, Number(stored.settings?.groupSize) || 3)),
          tournamentFormat: stored.settings?.tournamentFormat === 'groups-ko' ? 'groups-ko' : 'groups',
          knockoutSize: [2, 4, 8, 16].includes(Number(stored.settings?.knockoutSize)) ? Number(stored.settings.knockoutSize) : 4,
          placementMatch: Number(stored.settings?.placementMatch) === 3 ? 3 : 0,
          qualifiersPerGroup: Math.max(1, Math.min(4, Number(stored.settings?.qualifiersPerGroup) || 2)),
          seedingMode: stored.settings?.seedingMode === 'overall' ? 'overall' : 'cross-group',
          groupTiebreaker: ['head-to-head', 'difference', 'wins'].includes(stored.settings?.groupTiebreaker) ? stored.settings.groupTiebreaker : 'head-to-head',
          knockoutTiebreaker: stored.settings?.knockoutTiebreaker === 'best-game' ? 'best-game' : 'higher-seed',
          groupDoubleRound: stored.settings?.groupDoubleRound !== false,
          knockoutDoubleRound: stored.settings?.knockoutDoubleRound !== false,
          showPotentialPoints: Boolean(stored.settings?.showPotentialPoints),
          showOverallStandings: stored.settings?.showOverallStandings !== false,
          yellowCardLimit: Math.max(1, Math.min(20, stored.settings?.yellowCardLimit == null ? 2 : Number(stored.settings.yellowCardLimit) || 2)),
          scoring: { ...scoringDefaults, ...(stored.settings?.scoring || {}) }
        },
        groupDates: stored.groupDates || {},
        drafts: stored.drafts && typeof stored.drafts === 'object' && !Array.isArray(stored.drafts) ? stored.drafts : {},
        current: {
          ...freshState().current, ...(stored.current || {}),
          survivorPlayers: Array.isArray(stored.current?.survivorPlayers) ? stored.current.survivorPlayers : [],
          hooksByPlayer: stored.current?.hooksByPlayer || {},
          score: { ...emptyScore(), ...(stored.current?.score || {}) }
        }
      };
    } catch { return freshState(); }
  }

  let state = loadState();
  function loadTeamLibrary() {
    try {
      const stored = JSON.parse(localStorage.getItem(TEAM_LIBRARY_KEY));
      return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    } catch { return {}; }
  }
  let teamLibrary = loadTeamLibrary();
  function saveTeamLibrary() { localStorage.setItem(TEAM_LIBRARY_KEY, JSON.stringify(teamLibrary)); }
  const byId = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[c]));
  const formatTime = iso => iso
    ? new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(iso))
    : 'Noch nicht aktualisiert';
  const formatDate = value => value
    ? new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${value}T12:00:00`))
    : 'Datum offen';

  function saveState(source = 'update') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    channel?.postMessage({ source, at: Date.now() });
  }

  function listenForUpdates(render) {
    window.addEventListener('storage', e => {
      if (e.key === STORAGE_KEY) { state = loadState(); render(); }
    });
    if (channel) channel.onmessage = () => { state = loadState(); render(); };
  }

  function scoring() { return state.settings.scoring; }
  function scoreLimits() {
    const s = scoring();
    return {
      killerFirstHooks: s.killerFirstHookMax,
      killerOtherHooks: s.killerOtherHookMax,
      survivorGens: s.survivorGenMax,
      survivorEscapes: s.survivorEscapeMax
    };
  }

  function maximumScores() {
    const s = scoring();
    return {
      killer: s.killerFirstHookMax * s.killerFirstHookPoints
        + s.killerOtherHookMax * s.killerOtherHookPoints
        + s.killerMoriPoints + s.killerFourKillPoints,
      survivor: s.survivorGenMax * s.survivorGenPoints
        + s.survivorEscapeMax * s.survivorEscapePoints
        + s.survivorAllEscapePoints
    };
  }

  function moneyScore(rawScore) {
    const score = { ...emptyScore(), ...(rawScore || {}) };
    const s = scoring();
    const firstHooks = Math.min(score.killerFirstHooks, s.killerFirstHookMax);
    const otherHooks = Math.min(score.killerOtherHooks, s.killerOtherHookMax);
    const gens = Math.min(score.survivorGens, s.survivorGenMax);
    const escapes = Math.min(score.survivorEscapes, s.survivorEscapeMax);
    return {
      killer: firstHooks * s.killerFirstHookPoints + otherHooks * s.killerOtherHookPoints
        + (score.killerMori ? s.killerMoriPoints : 0)
        + (score.killerFourKill && escapes === 0 ? s.killerFourKillPoints : 0)
        - score.killerPenalties * s.penaltyPoints,
      survivor: gens * s.survivorGenPoints + escapes * s.survivorEscapePoints
        + (s.survivorEscapeMax > 0 && score.survivorEscapes >= s.survivorEscapeMax ? s.survivorAllEscapePoints : 0)
        - score.survivorPenalties * s.penaltyPoints
    };
  }

  function teamDiscipline(team) {
    const stored = state.teamCards?.[team] || {};
    const playerCards = Object.values(state.playerCardsByTeam?.[team] || {});
    return {
      yellow: Math.max(0, Number(stored.yellow) || 0) + playerCards.reduce((sum, cards) => sum + Math.max(0, Number(cards.yellow) || 0), 0),
      red: Boolean(stored.red) || playerCards.some(cards => Boolean(cards.red))
    };
  }

  function isDisqualified(team) {
    const cards = teamDiscipline(team);
    return cards.red || cards.yellow >= state.settings.yellowCardLimit;
  }

  function forfeitPoints(role) {
    const maximum = maximumScores();
    if (role === 'killer') return { killer: 0, survivor: maximum.survivor };
    if (role === 'survivor') return { killer: maximum.killer, survivor: 0 };
    return null;
  }

  function disqualificationPoints(killerTeam, survivorTeam) {
    const killerDisqualified = Boolean(killerTeam) && isDisqualified(killerTeam);
    const survivorDisqualified = Boolean(survivorTeam) && isDisqualified(survivorTeam);
    if (!killerDisqualified && !survivorDisqualified) return null;
    if (killerDisqualified && survivorDisqualified) return { killer: 0, survivor: 0 };
    const maximum = maximumScores();
    return killerDisqualified ? { killer: 0, survivor: maximum.survivor } : { killer: maximum.killer, survivor: 0 };
  }

  function roundPoints(round) { return disqualificationPoints(round?.killerTeam, round?.survivorTeam) || forfeitPoints(round?.forfeitRole) || moneyScore(round?.score); }
  function currentPoints() { return disqualificationPoints(state.current.killerTeam, state.current.survivorTeam) || forfeitPoints(state.current.forfeitRole) || moneyScore(state.current.score); }
  function fixtureEvaluation(fixture) {
    const result = completedRound(fixture.id);
    const automatic = result ? null : disqualificationPoints(fixture.killerTeam, fixture.survivorTeam);
    return result ? { result, totals: roundPoints(result), automatic: false } : automatic ? { result: null, totals: automatic, automatic: true } : null;
  }

  function recalculateRounds() {
    state.rounds.forEach(round => {
      const totals = roundPoints(round);
      round.killerPoints = totals.killer;
      round.survivorPoints = totals.survivor;
    });
  }

  function groupName(index) {
    let n = index + 1, name = '';
    while (n > 0) { n--; name = String.fromCharCode(65 + (n % 26)) + name; n = Math.floor(n / 26); }
    return name;
  }

  function deriveGroups() {
    const groups = {};
    const size = state.settings.groupSize;
    for (let i = 0; i < state.teams.length; i += size) groups[groupName(i / size)] = state.teams.slice(i, i + size);
    return groups;
  }

  function teamGroup(team) {
    const groups = deriveGroups();
    return Object.keys(groups).find(group => groups[group].includes(team)) || '';
  }

  function fixtureKey(group, leg, killer, survivor) {
    const matchup = [killer, survivor].sort((a, b) => a.localeCompare(b, 'de'))
      .map(encodeURIComponent).join('__');
    return `${group}-${leg}-${matchup}`;
  }

  function buildSchedule(group) {
    const teams = deriveGroups()[group] || [];
    if (teams.length < 2) return [];
    const pairings = [];
    for (let i = 0; i < teams.length; i++) {
      for (let j = i + 1; j < teams.length; j++) pairings.push([i, j]);
    }
    const plans = pairings.map(([a, b], pairIndex) => {
      const firstKiller = (a + b) % 2 === 1 ? a : b;
      const firstSurvivor = firstKiller === a ? b : a;
      return { pairIndex, firstKiller, firstSurvivor };
    });
    const fixture = (plan, leg) => {
      const isReturn = leg === 'rueck';
      const killer = teams[isReturn ? plan.firstSurvivor : plan.firstKiller];
      const survivor = teams[isReturn ? plan.firstKiller : plan.firstSurvivor];
      const legName = state.settings.groupDoubleRound ? (isReturn ? 'Rückrunde · Rollenwechsel' : 'Hinrunde') : 'Einzelspiel';
      return {
        id: fixtureKey(group, leg, killer, survivor), group, leg, legName,
        matchNumber: plan.pairIndex + 1,
        label: `Gruppe ${group} · Paarung ${plan.pairIndex + 1} · ${legName}`,
        killerTeam: killer, survivorTeam: survivor
      };
    };
    const firstLegs = plans.map(plan => fixture(plan, 'hin'));
    if (!state.settings.groupDoubleRound) return firstLegs;
    let returnLegs = plans.map(plan => fixture(plan, 'rueck'));
    const lastFirstKiller = firstLegs.at(-1)?.killerTeam;
    const safeStart = returnLegs.findIndex(game => game.killerTeam !== lastFirstKiller);
    if (safeStart > 0) returnLegs = [...returnLegs.slice(safeStart), ...returnLegs.slice(0, safeStart)];
    return [...firstLegs, ...returnLegs];
  }

  function groupFixtures() { return Object.keys(deriveGroups()).flatMap(group => buildSchedule(group)); }
  function groupPhaseComplete() {
    const fixtures = groupFixtures();
    return fixtures.length > 0 && fixtures.every(fixture => fixtureEvaluation(fixture));
  }
  function knockoutOutcome(seriesId) {
    const results = state.rounds.filter(round => round.fixtureId?.startsWith(`${seriesId}-`));
    const requiredGames = state.settings.knockoutDoubleRound ? 2 : 1;
    const totals = {};
    results.forEach(result => {
      const points = roundPoints(result);
      totals[result.killerTeam] = (totals[result.killerTeam] || 0) + points.killer;
      totals[result.survivorTeam] = (totals[result.survivorTeam] || 0) + points.survivor;
    });
    const participants = [...new Set(results.flatMap(result => [result.killerTeam, result.survivorTeam]))];
    const active = participants.filter(team => !isDisqualified(team));
    const removed = participants.filter(isDisqualified);
    if (active.length === 1 && removed.length) return { winner: active[0], loser: removed[0], totals, disqualification: true };
    if (results.length < requiredGames) return null;
    const ranked = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    if (ranked.length < 2) return null;
    if (ranked[0][1] === ranked[1][1]) {
      const tiedTeams = ranked.slice(0, 2).map(entry => entry[0]);
      if (state.settings.knockoutTiebreaker === 'best-game') {
        const best = Object.fromEntries(tiedTeams.map(team => [team, Math.max(...results.map(result => {
          const points = roundPoints(result); return result.killerTeam === team ? points.killer : result.survivorTeam === team ? points.survivor : 0;
        }))]));
        if (best[tiedTeams[0]] !== best[tiedTeams[1]]) tiedTeams.sort((a, b) => best[b] - best[a]);
        else tiedTeams.sort((a, b) => knockoutSeeds(state.teams.length).indexOf(a) - knockoutSeeds(state.teams.length).indexOf(b));
      } else tiedTeams.sort((a, b) => knockoutSeeds(state.teams.length).indexOf(a) - knockoutSeeds(state.teams.length).indexOf(b));
      return { winner: tiedTeams[0], loser: tiedTeams[1], totals, tiebreak: true };
    }
    return { winner: ranked[0][0], loser: ranked[1][0], totals };
  }
  function knockoutSeeds(size) {
    const groups = Object.keys(deriveGroups());
    const rows = groups.map(group => calculateStandings(group).filter(row => !row.disqualified));
    const qualified = rows.flatMap((list, groupIndex) => list.slice(0, state.settings.qualifiersPerGroup).map((row, rank) => ({ ...row, group: groups[groupIndex], rank })));
    if (state.settings.seedingMode === 'overall') {
      return qualified.sort((a, b) => b.points - a.points || b.difference - a.difference || b.wins - a.wins || a.team.localeCompare(b.team, 'de')).slice(0, size).map(row => row.team);
    }
    const seeds = [];
    for (let rank = 0; seeds.length < size && rows.some(list => list[rank] && rank < state.settings.qualifiersPerGroup); rank++) {
      rows.forEach(list => { if (list[rank] && seeds.length < size) seeds.push(list[rank].team); });
    }
    return seeds;
  }
  function knockoutSeedLabels(size) {
    const groups = Object.keys(deriveGroups());
    const rows = groups.map(group => calculateStandings(group).filter(row => !row.disqualified));
    const qualified = rows.flatMap((list, groupIndex) => list.slice(0, state.settings.qualifiersPerGroup).map((row, rank) => ({ ...row, group: groups[groupIndex], rank })));
    if (state.settings.seedingMode === 'overall') {
      return qualified.sort((a, b) => b.points - a.points || b.difference - a.difference || b.wins - a.wins || a.team.localeCompare(b.team, 'de')).slice(0, size).map((row, index) => `${index + 1}. Gesamtrangliste`);
    }
    const labels = [];
    for (let rank = 0; labels.length < size && rows.some(list => list[rank] && rank < state.settings.qualifiersPerGroup); rank++) {
      groups.forEach((group, groupIndex) => { if (rows[groupIndex][rank] && labels.length < size) labels.push(`${rank + 1}. Gruppe ${group}`); });
    }
    return labels;
  }
  function buildKnockoutSeries() {
    if (state.settings.tournamentFormat !== 'groups-ko') return [];
    const qualifiedCount = Object.values(deriveGroups()).reduce((sum, teams) => sum + Math.min(teams.filter(team => !isDisqualified(team)).length, state.settings.qualifiersPerGroup), 0);
    const possibleSize = Math.max(2, Math.min(state.settings.knockoutSize, qualifiedCount));
    const size = 2 ** Math.floor(Math.log2(possibleSize));
    const seeds = knockoutSeeds(size), seedLabels = knockoutSeedLabels(size), rounds = Math.log2(size), series = [];
    for (let round = 0; round < rounds; round++) {
      const matchCount = size / (2 ** (round + 1));
      const roundName = matchCount === 1 ? 'Finale' : matchCount === 2 ? 'Halbfinale' : matchCount === 4 ? 'Viertelfinale' : 'Achtelfinale';
      for (let match = 0; match < matchCount; match++) {
        const id = `ko-r${round}-m${match}`;
        let teamA = '', teamB = '', teamALabel = '', teamBLabel = '';
        if (round === 0) {
          teamA = seeds[match] || ''; teamB = seeds[size - 1 - match] || '';
          teamALabel = seedLabels[match] || `Setzplatz ${match + 1}`; teamBLabel = seedLabels[size - 1 - match] || `Setzplatz ${size - match}`;
        } else {
          const left = series.find(item => item.id === `ko-r${round - 1}-m${match * 2}`);
          const right = series.find(item => item.id === `ko-r${round - 1}-m${match * 2 + 1}`);
          teamA = knockoutOutcome(left.id)?.winner || ''; teamB = knockoutOutcome(right.id)?.winner || '';
          teamALabel = `Sieger ${left.roundName} ${left.match + 1}`; teamBLabel = `Sieger ${right.roundName} ${right.match + 1}`;
        }
        const ready = groupPhaseComplete() && teamA && teamB;
        const allLegs = [
          { id: `${id}-hin`, seriesId: id, stage: 'ko', group: 'KO', leg: 'hin', legName: 'Spiel 1', matchNumber: match + 1, label: `${roundName} ${match + 1} · Spiel 1`, killerTeam: teamA, survivorTeam: teamB },
          { id: `${id}-rueck`, seriesId: id, stage: 'ko', group: 'KO', leg: 'rueck', legName: 'Spiel 2 · Rollenwechsel', matchNumber: match + 1, label: `${roundName} ${match + 1} · Spiel 2`, killerTeam: teamB, survivorTeam: teamA }
        ];
        const legs = ready ? allLegs.slice(0, state.settings.knockoutDoubleRound ? 2 : 1) : [];
        series.push({ id, round, roundName, match, teamA, teamB, teamALabel, teamBLabel, legs });
      }
    }
    if (state.settings.placementMatch === 3 && size >= 4) {
      const semis = series.filter(item => item.roundName === 'Halbfinale');
      const teamA = semis[0] ? knockoutOutcome(semis[0].id)?.loser || '' : '';
      const teamB = semis[1] ? knockoutOutcome(semis[1].id)?.loser || '' : '';
      const id = 'ko-place-3', ready = teamA && teamB;
      const allLegs = [
        { id: `${id}-hin`, seriesId: id, stage: 'placement', group: 'KO', leg: 'hin', legName: 'Spiel 1', matchNumber: 1, label: 'Spiel um Platz 3 · Spiel 1', killerTeam: teamA, survivorTeam: teamB },
        { id: `${id}-rueck`, seriesId: id, stage: 'placement', group: 'KO', leg: 'rueck', legName: 'Spiel 2 · Rollenwechsel', matchNumber: 1, label: 'Spiel um Platz 3 · Spiel 2', killerTeam: teamB, survivorTeam: teamA }
      ];
      const legs = ready ? allLegs.slice(0, state.settings.knockoutDoubleRound ? 2 : 1) : [];
      series.push({ id, round: rounds, roundName: 'Platz 3', match: 0, teamA, teamB, teamALabel: 'Verlierer Halbfinale 1', teamBLabel: 'Verlierer Halbfinale 2', legs });
    }
    return series;
  }
  function allFixtures() {
    return [...groupFixtures(), ...buildKnockoutSeries().flatMap(series => series.legs)];
  }
  function completedRound(fixtureId) { return state.rounds.find(r => r.fixtureId === fixtureId); }

  function initAdmin() {
    const scoreInputs = state.current.score;
    const teamForm = byId('teamForm');
    const teamName = byId('teamName');

    function message(text, type = '') {
      const node = byId('scoreMessage'); node.textContent = text; node.className = `form-message ${type}`;
    }

    function renderSettings() {
      byId('groupSize').value = state.settings.groupSize;
      byId('tournamentFormat').value = state.settings.tournamentFormat;
      byId('knockoutSize').value = String(state.settings.knockoutSize);
      byId('placementMatch').value = String(state.settings.placementMatch);
      byId('qualifiersPerGroup').value = String(state.settings.qualifiersPerGroup);
      byId('seedingMode').value = state.settings.seedingMode;
      byId('groupTiebreaker').value = state.settings.groupTiebreaker;
      byId('knockoutTiebreaker').value = state.settings.knockoutTiebreaker;
      byId('groupDoubleRound').checked = state.settings.groupDoubleRound;
      byId('knockoutDoubleRound').checked = state.settings.knockoutDoubleRound;
      byId('showOverallStandings').checked = state.settings.showOverallStandings;
      byId('yellowCardLimit').value = state.settings.yellowCardLimit;
      document.querySelectorAll('.ko-setting').forEach(node => node.hidden = state.settings.tournamentFormat !== 'groups-ko');
      const groups = Object.keys(deriveGroups());
      const qualification = state.settings.qualifiersPerGroup === 1 ? 'der Gruppensieger' : `die besten ${state.settings.qualifiersPerGroup} Teams`;
      const pairing = state.settings.seedingMode === 'cross-group' && groups.length >= 2
        ? ` Gruppen werden gekreuzt: A1–B${state.settings.qualifiersPerGroup} und B1–A${state.settings.qualifiersPerGroup}.`
        : ' Die Qualifikanten werden nach ihrer Gesamtleistung gesetzt.';
      byId('qualificationPreview').textContent = `Je Gruppe qualifizieren sich ${qualification}.${pairing}`;
      const groupGames = state.settings.groupDoubleRound ? 'zwei Spiele mit Rollenwechsel' : 'ein Einzelspiel';
      const koGames = state.settings.knockoutDoubleRound ? 'zwei Spiele mit Rollenwechsel' : 'ein Entscheidungsspiel';
      const logicExample = byId('logicCurrentExample');
      if (logicExample) logicExample.textContent = state.settings.tournamentFormat === 'groups-ko'
        ? `Aktuell: ${qualification} · ${state.settings.seedingMode === 'cross-group' ? 'A und B werden gekreuzt' : 'gemeinsame Setzliste'} · Gruppen: ${groupGames} · K.-o.: ${koGames}.`
        : `Aktuell: reine Gruppenphase · jede Paarung hat ${groupGames}.`;
      byId('showPotentialPoints').checked = state.settings.showPotentialPoints;
      document.querySelectorAll('[data-scoring]').forEach(input => {
        input.value = scoring()[input.dataset.scoring];
      });
      renderScoringLabels();
    }

    function renderScoringLabels() {
      const s = scoring();
      byId('killerFirstHooksRule').textContent = `${s.killerFirstHookPoints} Punkte · max. ${s.killerFirstHookMax}`;
      byId('killerOtherHooksRule').textContent = `${s.killerOtherHookPoints} Punkte · max. ${s.killerOtherHookMax}`;
      byId('killerMoriRule').textContent = `${s.killerMoriPoints} Punkte`;
      byId('killerFourKillRule').textContent = `${s.killerFourKillPoints} Bonuspunkte`;
      byId('survivorGensRule').textContent = `${s.survivorGenPoints} Punkte · max. ${s.survivorGenMax}`;
      byId('survivorEscapesRule').textContent = `${s.survivorEscapePoints} Punkte · max. ${s.survivorEscapeMax}`;
      byId('survivorAllEscapeRule').textContent = `${s.survivorAllEscapePoints} Bonuspunkte · automatisch beim Maximum`;
      byId('killerPenaltyRule').textContent = `Regelverstöße (−${s.penaltyPoints} Punkte je Verstoß)`;
      byId('survivorPenaltyRule').textContent = `Regelverstöße (−${s.penaltyPoints} Punkte je Verstoß)`;
      const { killer: killerMaximum, survivor: survivorMaximum } = maximumScores();
      byId('configKillerMaximum').textContent = killerMaximum;
      byId('configSurvivorMaximum').textContent = survivorMaximum;
      byId('configRoundMaximum').textContent = killerMaximum + survivorMaximum;
    }

    function renderTeams() {
      const groups = deriveGroups();
      byId('teamList').innerHTML = state.teams.length ? state.teams.map((team, i) => {
        const group = teamGroup(team);
        const players = state.playersByTeam[team] || [];
        const cards = teamDiscipline(team), disqualified = isDisqualified(team);
        const cardSummary = cards.yellow > 0 || cards.red ? `<span class="team-card-summary">${cards.yellow > 0 ? `<i class="yellow-card"></i>${cards.yellow}/${state.settings.yellowCardLimit}` : ''}${cards.red ? '<i class="red-card active"></i>' : ''}${disqualified ? '<b>DQ</b>' : ''}</span>` : '';
        return `<div class="team-roster-card ${disqualified ? 'team-disqualified' : ''}"><div class="team-item group-team-item"><span>${esc(team)}</span>${cardSummary}<span class="auto-group-badge">Gruppe ${esc(group)}</span><button class="icon-btn" type="button" data-remove-team="${i}">Löschen</button></div>
          <div class="roster-editor"><form data-roster-form="${i}"><input data-player-input maxlength="32" placeholder="Spielername"><button class="btn mini" type="submit">Spieler +</button></form>
          <div class="roster-chips">${players.length ? players.map((player, playerIndex) => `<span>${esc(player)}<button type="button" data-remove-player="${playerIndex}" data-team-index="${i}" aria-label="${esc(player)} entfernen">×</button></span>`).join('') : '<small>Noch keine Spieler im Kader</small>'}</div></div></div>`;
      }).join('') : '<div class="empty-state">Noch keine Teams angelegt.</div>';
      const count = Object.keys(groups).length;
      byId('teamPanel').querySelector('.badge').textContent = `${state.teams.length} Teams · ${count} Gruppen`;
      renderTeamSelectors();
    }

    function renderSavedTeams() {
      const names = Object.keys(teamLibrary).sort((a, b) => a.localeCompare(b, 'de'));
      byId('savedTeamSelect').innerHTML = names.length
        ? names.map(name => `<option value="${esc(name)}">${esc(name)} · ${(teamLibrary[name] || []).length} Spieler</option>`).join('')
        : '<option value="">Keine Teamvorlagen gespeichert</option>';
      byId('savedTeamSelect').disabled = !names.length;
      byId('loadSavedTeam').disabled = !names.length;
      byId('deleteSavedTeam').disabled = !names.length;
      byId('savedTeamSummary').textContent = names.length ? `${names.length} Teamvorlage${names.length === 1 ? '' : 'n'} gespeichert` : 'Noch keine Teams dauerhaft gespeichert';
    }

    function renderTeamSelectors() {
      const options = '<option value="">Team wählen …</option>' + state.teams.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
      ['killerTeam', 'survivorTeam'].forEach(id => {
        const el = byId(id); el.innerHTML = options; el.value = state.current[id] || '';
      });
      renderEntryNames();
    }

    function renderEntryNames() {
      byId('killerEntryName').textContent = state.current.killerTeam || 'Nicht gewählt';
      byId('survivorEntryName').textContent = state.current.survivorTeam || 'Nicht gewählt';
    }

    function resetLineup() {
      state.current.killerPlayer = '';
      state.current.survivorPlayers = [];
      state.current.hooksByPlayer = {};
      state.current.forfeitRole = '';
    }

    function saveCurrentDraft() {
      if (!state.current.fixtureId) return;
      state.drafts[state.current.fixtureId] = {
        killerTeam: state.current.killerTeam,
        survivorTeam: state.current.survivorTeam,
        killerPlayer: state.current.killerPlayer,
        survivorPlayers: [...state.current.survivorPlayers],
        hooksByPlayer: { ...state.current.hooksByPlayer },
        forfeitRole: state.current.forfeitRole,
        score: { ...scoreInputs }
      };
    }

    function loadFixtureDraft(fixture) {
      const storedDraft = state.drafts[fixture.id];
      const draft = storedDraft?.killerTeam === fixture.killerTeam && storedDraft?.survivorTeam === fixture.survivorTeam ? storedDraft : null;
      state.current.fixtureId = fixture.id;
      state.current.roundName = fixture.label;
      state.current.killerTeam = fixture.killerTeam;
      state.current.survivorTeam = fixture.survivorTeam;
      Object.assign(scoreInputs, emptyScore(), draft?.score || {});
      state.current.killerPlayer = draft?.killerPlayer || '';
      state.current.survivorPlayers = Array.isArray(draft?.survivorPlayers) ? [...draft.survivorPlayers] : [];
      state.current.hooksByPlayer = { ...(draft?.hooksByPlayer || {}) };
      state.current.forfeitRole = ['killer', 'survivor'].includes(draft?.forfeitRole) ? draft.forfeitRole : '';
      return Boolean(draft);
    }

    function renderLineup() {
      const killerRoster = state.playersByTeam[state.current.killerTeam] || [];
      const survivorRoster = state.playersByTeam[state.current.survivorTeam] || [];
      if (!killerRoster.includes(state.current.killerPlayer)) state.current.killerPlayer = '';
      state.current.survivorPlayers = state.current.survivorPlayers.filter(player => survivorRoster.includes(player)).slice(0, 4);
      const killerSelect = byId('killerPlayerSelect');
      killerSelect.innerHTML = '<option value="">Killer-Spieler wählen …</option>' + killerRoster.map(player => `<option value="${esc(player)}">${esc(player)}</option>`).join('');
      killerSelect.value = state.current.killerPlayer;
      killerSelect.disabled = !killerRoster.length;
      byId('survivorLineup').innerHTML = survivorRoster.length ? survivorRoster.map(player => {
        const active = state.current.survivorPlayers.includes(player);
        return `<label class="attendance-player ${active ? 'active' : ''}"><input type="checkbox" data-survivor-player="${esc(player)}" ${active ? 'checked' : ''}><span>${esc(player)}</span><small>${active ? 'tritt an' : 'Reserve'}</small></label>`;
      }).join('') : '<p class="lineup-empty">Noch keine Spielernamen im Survivor-Team.</p>';
      renderHookTracker();
    }

    function renderHookTracker() {
      const players = state.current.survivorPlayers;
      byId('hookTracker').innerHTML = players.length ? players.map(player => {
        const hooks = Math.max(0, Math.min(3, Number(state.current.hooksByPlayer[player]) || 0));
        return `<div class="player-hook-row"><div><b>${esc(player)}</b><small>${hooks === 0 ? 'noch nicht gehangen' : hooks === 1 ? '1. Hook vergeben' : `${hooks}. Hook vergeben`}</small></div><div class="stepper"><button type="button" data-player-hook="${esc(player)}" data-delta="-1" ${hooks <= 0 ? 'disabled' : ''}>−</button><output>${hooks}</output><button type="button" data-player-hook="${esc(player)}" data-delta="1" ${hooks >= 3 ? 'disabled' : ''}>+</button></div></div>`;
      }).join('') : '<p class="lineup-empty">Survivor als angetreten markieren, um Hooks pro Person zu zählen.</p>';
    }

    function recalculateHooksFromPlayers() {
      const lim = scoreLimits();
      const counts = state.current.survivorPlayers.map(player => Math.max(0, Math.min(3, Number(state.current.hooksByPlayer[player]) || 0)));
      scoreInputs.killerFirstHooks = Math.min(lim.killerFirstHooks, counts.filter(count => count >= 1).length);
      scoreInputs.killerOtherHooks = Math.min(lim.killerOtherHooks, counts.reduce((sum, count) => sum + Math.max(0, count - 1), 0));
    }

    function selectFixture(fixtureId) {
      const fixture = allFixtures().find(f => f.id === fixtureId); if (!fixture) return;
      saveCurrentDraft();
      const draftLoaded = loadFixtureDraft(fixture);
      saveState('fixture-selected'); syncForm(); renderGroupAdmin();
      message(draftLoaded ? `${fixture.label}: Gespeicherter Entwurf geladen.` : `${fixture.label} ist jetzt die aktuelle Runde.`, 'success');
    }

    function renderFixtureOptions() {
      const fixtures = allFixtures();
      if (!fixtures.some(f => f.id === state.current.fixtureId)) {
        const next = fixtures.find(f => !completedRound(f.id));
        if (next) {
          loadFixtureDraft(next);
        } else {
          state.current.fixtureId = ''; state.current.killerTeam = ''; state.current.survivorTeam = '';
        }
      }
      const select = byId('fixtureSelect');
      select.innerHTML = fixtures.length ? fixtures.map(f => {
        const done = completedRound(f.id), current = f.id === state.current.fixtureId;
        return `<option value="${esc(f.id)}" ${current ? 'selected' : ''} ${done && !current ? 'disabled' : ''}>${done ? '✓ ' : ''}${esc(f.label)} · ${esc(f.killerTeam)} (K) vs ${esc(f.survivorTeam)} (S)</option>`;
      }).join('') : '<option value="">Mindestens zwei Teams eingeben …</option>';
      select.disabled = !fixtures.length;
      byId('roundName').value = state.current.roundName || '';
      renderTeamSelectors();
    }

    function syncForm() {
      renderSettings(); renderTeams(); renderFixtureOptions();
      const lim = scoreLimits();
      Object.keys(lim).forEach(key => {
        scoreInputs[key] = Math.min(Number(scoreInputs[key]) || 0, lim[key]);
        byId(`${key}Value`).textContent = scoreInputs[key];
      });
      byId('killerMori').checked = scoreInputs.killerMori;
      byId('killerFourKill').checked = scoreInputs.killerFourKill;
      byId('killerPenalties').value = scoreInputs.killerPenalties;
      byId('survivorPenalties').value = scoreInputs.survivorPenalties;
      byId('forfeitRole').value = state.current.forfeitRole || '';
      renderLineup(); renderScore();
    }

    function renderScore() {
      const s = scoring(), lim = scoreLimits();
      const sacrificedSurvivors = state.current.survivorPlayers.filter(player => (Number(state.current.hooksByPlayer[player]) || 0) >= 3).length;
      const survivorSacrificed = sacrificedSurvivors > 0;
      const survivorEscapeLimit = Math.max(0, s.survivorEscapeMax - sacrificedSurvivors);
      scoreInputs.survivorEscapes = Math.min(scoreInputs.survivorEscapes, survivorEscapeLimit);
      byId('survivorEscapesValue').textContent = scoreInputs.survivorEscapes;
      byId('survivorEscapesRule').textContent = `${s.survivorEscapePoints} Punkte · aktuell max. ${survivorEscapeLimit}${sacrificedSurvivors ? ` · ${sacrificedSurvivors} gestorben` : ''}`;
      if (scoreInputs.survivorEscapes > 0) scoreInputs.killerFourKill = false;
      scoreInputs.survivorFourEscape = !survivorSacrificed && s.survivorEscapeMax > 0 && scoreInputs.survivorEscapes >= s.survivorEscapeMax;
      const totals = currentPoints();
      byId('killerTotal').textContent = totals.killer; byId('survivorTotal').textContent = totals.survivor;
      byId('killerFirstHooksPoints').textContent = `${scoreInputs.killerFirstHooks * s.killerFirstHookPoints} P`;
      byId('killerOtherHooksPoints').textContent = `${scoreInputs.killerOtherHooks * s.killerOtherHookPoints} P`;
      byId('survivorGensPoints').textContent = `${scoreInputs.survivorGens * s.survivorGenPoints} P`;
      byId('survivorEscapesPoints').textContent = `${scoreInputs.survivorEscapes * s.survivorEscapePoints} P`;
      byId('survivorFourEscape').checked = scoreInputs.survivorFourEscape;
      byId('survivorAllEscapeRule').textContent = survivorSacrificed ? 'Nicht mehr möglich, sobald mindestens ein Spieler gestorben ist.' : `${s.survivorAllEscapePoints} Bonuspunkte · automatisch beim Maximum`;
      byId('survivorFourEscape').closest('.toggle-row').classList.toggle('survivor-death-block', survivorSacrificed);
      byId('killerFourKill').checked = scoreInputs.killerFourKill;
      byId('killerFourKill').disabled = scoreInputs.survivorEscapes > 0;
      byId('killerFourKill').closest('.toggle-row').classList.toggle('blocked-toggle', scoreInputs.survivorEscapes > 0);
      const noShow = state.current.forfeitRole;
      document.querySelectorAll('[data-step]').forEach(btn => {
        const key = btn.dataset.step, delta = Number(btn.dataset.delta);
        const limit = key === 'survivorEscapes' ? survivorEscapeLimit : lim[key];
        btn.disabled = Boolean(noShow) || (delta < 0 ? scoreInputs[key] <= 0 : scoreInputs[key] >= limit);
      });
      byId('killerMori').disabled = Boolean(noShow);
      byId('killerFourKill').disabled = Boolean(noShow) || scoreInputs.survivorEscapes > 0;
      byId('killerPenalties').disabled = Boolean(noShow);
      byId('survivorPenalties').disabled = Boolean(noShow);
      document.querySelectorAll('[data-player-hook]').forEach(btn => {
        const hooks = Number(state.current.hooksByPlayer[btn.dataset.playerHook]) || 0;
        btn.disabled = Boolean(noShow) || (Number(btn.dataset.delta) < 0 ? hooks <= 0 : hooks >= 3);
      });
      byId('matchPanel').classList.toggle('forfeit-active', Boolean(noShow));
      const absentTeam = noShow === 'killer' ? state.current.killerTeam : noShow === 'survivor' ? state.current.survivorTeam : '';
      const winnerTeam = noShow === 'killer' ? state.current.survivorTeam : noShow === 'survivor' ? state.current.killerTeam : '';
      byId('forfeitPreview').textContent = noShow ? `${absentTeam || 'Team'} nicht angetreten · ${winnerTeam || 'Gegner'} erhält die volle Punktzahl` : 'Normale Punkteingabe';
    }

    function publish(showMessage = true) {
      state.current.updatedAt = new Date().toISOString(); saveState('live-score'); renderEntryNames();
      byId('syncStatus').textContent = `Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
      if (showMessage) message('Live-Punktestand wurde aktualisiert.', 'success');
    }

    byId('groupSize').addEventListener('input', e => {
      const next = Math.max(2, Math.min(12, Number(e.target.value) || 3));
      if (state.rounds.length && next !== state.settings.groupSize) {
        e.target.value = state.settings.groupSize;
        message('Die Gruppengröße kann nach Wertungen nur geändert werden, wenn die Runden gelöscht wurden.', 'error'); return;
      }
      state.settings.groupSize = next; state.current.fixtureId = ''; Object.assign(scoreInputs, emptyScore());
      saveState('group-size'); syncForm(); renderGroupAdmin();
    });

    byId('showPotentialPoints').addEventListener('change', e => {
      state.settings.showPotentialPoints = e.target.checked;
      saveState('potential-points'); publish(false);
      message(e.target.checked ? 'Mögliche Punkte sind jetzt in der Live-Anzeige sichtbar.' : 'Mögliche Punkte wurden in der Live-Anzeige ausgeblendet.', 'success');
    });

    byId('yellowCardLimit').addEventListener('input', e => {
      state.settings.yellowCardLimit = Math.max(1, Math.min(20, Number(e.target.value) || 2));
      e.target.value = state.settings.yellowCardLimit;
      saveState('yellow-card-limit'); renderTeams(); renderGroupAdmin();
      message(`Die ${state.settings.yellowCardLimit}. gelbe Karte führt automatisch zur Disqualifikation.`, 'success');
    });

    byId('tournamentFormat').addEventListener('change', e => {
      state.settings.tournamentFormat = e.target.value === 'groups-ko' ? 'groups-ko' : 'groups';
      state.current.fixtureId = ''; Object.assign(scoreInputs, emptyScore()); resetLineup();
      saveState('tournament-format'); syncForm(); renderGroupAdmin();
      message(state.settings.tournamentFormat === 'groups-ko' ? 'K.-o.-Runde wurde aktiviert und dem Turnierbaum hinzugefügt.' : 'Das Turnier besteht jetzt nur aus der Gruppenphase.', 'success');
    });
    byId('knockoutSize').addEventListener('change', e => {
      state.settings.knockoutSize = [2, 4, 8, 16].includes(Number(e.target.value)) ? Number(e.target.value) : 4;
      state.current.fixtureId = ''; saveState('knockout-size'); syncForm(); renderGroupAdmin();
      message(`Die K.-o.-Runde ist für ${state.settings.knockoutSize} Teams geplant.`, 'success');
    });
    byId('placementMatch').addEventListener('change', e => {
      state.settings.placementMatch = Number(e.target.value) === 3 ? 3 : 0;
      saveState('placement-match'); renderGroupAdmin();
      message(state.settings.placementMatch ? 'Das Spiel um Platz 3 wurde eingeplant.' : 'Das Platzierungsspiel wurde entfernt.', 'success');
    });
    byId('qualifiersPerGroup').addEventListener('change', e => {
      if (state.rounds.some(round => round.group === 'KO')) { e.target.value = state.settings.qualifiersPerGroup; message('Die Qualifikation kann nach Beginn der K.-o.-Runde nicht mehr geändert werden.', 'error'); return; }
      state.settings.qualifiersPerGroup = Math.max(1, Math.min(4, Number(e.target.value) || 2));
      state.current.fixtureId = ''; saveState('qualification-rules'); syncForm(); renderGroupAdmin();
      message(`Die besten ${state.settings.qualifiersPerGroup} Teams jeder Gruppe qualifizieren sich.`, 'success');
    });
    byId('seedingMode').addEventListener('change', e => {
      if (state.rounds.some(round => round.group === 'KO')) { e.target.value = state.settings.seedingMode; message('Das Setzverfahren kann nach Beginn der K.-o.-Runde nicht mehr geändert werden.', 'error'); return; }
      state.settings.seedingMode = e.target.value === 'overall' ? 'overall' : 'cross-group';
      state.current.fixtureId = ''; saveState('seeding-rules'); syncForm(); renderGroupAdmin();
      message(state.settings.seedingMode === 'cross-group' ? 'Die Gruppen werden in der K.-o.-Runde miteinander gekreuzt.' : 'Die K.-o.-Teams werden nach einer Gesamtrangliste gesetzt.', 'success');
    });
    byId('groupTiebreaker').addEventListener('change', e => {
      state.settings.groupTiebreaker = ['head-to-head', 'difference', 'wins'].includes(e.target.value) ? e.target.value : 'head-to-head';
      saveState('tiebreaker-rules'); renderStandingsHistory(); renderGroupAdmin();
      message('Die Regel für Punktgleichheit wurde aktualisiert.', 'success');
    });
    byId('knockoutTiebreaker').addEventListener('change', e => {
      state.settings.knockoutTiebreaker = e.target.value === 'best-game' ? 'best-game' : 'higher-seed';
      saveState('knockout-tiebreaker'); renderGroupAdmin();
      message('Die Gleichstandsregel für K.-o.-Duelle wurde aktualisiert.', 'success');
    });
    byId('groupDoubleRound').addEventListener('change', e => {
      if (state.rounds.some(round => round.group !== 'KO')) { e.target.checked = state.settings.groupDoubleRound; message('Die Gruppen-Spielanzahl kann nach der ersten Wertung nicht mehr geändert werden.', 'error'); return; }
      state.settings.groupDoubleRound = e.target.checked; state.current.fixtureId = ''; Object.assign(scoreInputs, emptyScore()); resetLineup();
      saveState('group-round-rules'); syncForm(); renderGroupAdmin();
      message(e.target.checked ? 'Erst werden alle Hinspiele gespielt, danach folgen die Rückspiele mit Rollenwechsel.' : 'Jede Gruppenpaarung besteht aus einem Einzelspiel.', 'success');
    });
    byId('knockoutDoubleRound').addEventListener('change', e => {
      if (state.rounds.some(round => round.group === 'KO')) { e.target.checked = state.settings.knockoutDoubleRound; message('Die K.-o.-Spielanzahl kann nach Beginn der K.-o.-Runde nicht mehr geändert werden.', 'error'); return; }
      state.settings.knockoutDoubleRound = e.target.checked; state.current.fixtureId = '';
      saveState('knockout-round-rules'); syncForm(); renderGroupAdmin();
      message(e.target.checked ? 'K.-o.-Duelle werden in beiden Rollen entschieden.' : 'K.-o.-Duelle werden in einem Spiel entschieden.', 'success');
    });
    byId('showOverallStandings').addEventListener('change', e => {
      state.settings.showOverallStandings = e.target.checked;
      saveState('overall-standings');
      message(e.target.checked ? 'Die gemeinsame Gesamttabelle ist jetzt in der Live-Wertung sichtbar.' : 'Die Gesamttabelle wurde ausgeblendet.', 'success');
    });

    document.querySelectorAll('[data-scoring]').forEach(input => input.addEventListener('input', e => {
      const key = e.target.dataset.scoring;
      state.settings.scoring[key] = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      recalculateRounds(); saveState('scoring'); syncForm(); renderStandingsHistory(); renderGroupAdmin();
      message('Die globale Punktevergabe wurde für alle Wertungen aktualisiert.', 'success');
    }));

    teamForm.addEventListener('submit', e => {
      e.preventDefault(); const name = teamName.value.trim(); if (!name) return;
      if (state.teams.some(t => t.toLowerCase() === name.toLowerCase())) { message('Dieses Team existiert bereits.', 'error'); return; }
      state.teams.push(name); state.playersByTeam[name] = []; state.playerCardsByTeam[name] = {}; state.teamCards[name] = { yellow: 0, red: false }; saveState('teams'); teamName.value = '';
      syncForm(); renderGroupAdmin(); renderStandingsHistory();
    });

    byId('saveTeamTemplates').addEventListener('click', () => {
      if (!state.teams.length) { message('Lege zuerst mindestens ein Team an.', 'error'); return; }
      state.teams.forEach(team => { teamLibrary[team] = [...(state.playersByTeam[team] || [])]; });
      saveTeamLibrary(); renderSavedTeams();
      message(`${state.teams.length} Team${state.teams.length === 1 ? '' : 's'} inklusive Kader dauerhaft gespeichert.`, 'success');
    });

    byId('loadSavedTeam').addEventListener('click', () => {
      const name = byId('savedTeamSelect').value; if (!name || !teamLibrary[name]) return;
      const existing = state.teams.find(team => team.toLowerCase() === name.toLowerCase());
      if (existing) { message(`${name} ist bereits in diesem Turnier.`, 'error'); return; }
      state.teams.push(name); state.playersByTeam[name] = [...teamLibrary[name]]; state.playerCardsByTeam[name] = {}; state.teamCards[name] = { yellow: 0, red: false };
      saveState('team-template-loaded'); syncForm(); renderGroupAdmin(); renderStandingsHistory();
      message(`${name} wurde mit ${(teamLibrary[name] || []).length} Spielern ins Turnier geladen.`, 'success');
    });

    byId('deleteSavedTeam').addEventListener('click', () => {
      const name = byId('savedTeamSelect').value; if (!name || !teamLibrary[name]) return;
      if (!confirm(`Teamvorlage „${name}“ wirklich löschen? Das Team im aktuellen Turnier bleibt bestehen.`)) return;
      delete teamLibrary[name]; saveTeamLibrary(); renderSavedTeams();
      message(`Die Vorlage ${name} wurde gelöscht.`, 'success');
    });

    byId('resetTournament').addEventListener('click', () => {
      if (!confirm('Aktuelles Turnier wirklich vollständig zurücksetzen? Teams, Termine und Wertungen werden entfernt. Gespeicherte Teamvorlagen bleiben erhalten.')) return;
      state.teams = []; state.playersByTeam = {}; state.playerCardsByTeam = {}; state.teamCards = {}; state.groupDates = {}; state.rounds = [];
      state.current.fixtureId = ''; state.current.roundName = 'Aktuelle Runde';
      state.current.killerTeam = ''; state.current.survivorTeam = '';
      state.current.updatedAt = null; state.drafts = {}; Object.assign(scoreInputs, emptyScore()); resetLineup();
      saveState('tournament-reset'); syncForm(); renderStandingsHistory(); renderGroupAdmin();
      byId('syncStatus').textContent = 'Live-Synchronisierung bereit';
      message('Das Turnier wurde zurückgesetzt. Teamvorlagen und Punktekonfiguration sind erhalten geblieben.', 'success');
    });

    byId('drawTeams').addEventListener('click', () => {
      if (state.teams.length < 2) { message('Für eine Auslosung werden mindestens zwei Teams benötigt.', 'error'); return; }
      if (state.rounds.length) { message('Nach bereits gewerteten Spielen ist keine neue Auslosung möglich. Lösche zuerst die Wertungen.', 'error'); return; }
      for (let i = state.teams.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [state.teams[i], state.teams[j]] = [state.teams[j], state.teams[i]];
      }
      state.current.fixtureId = ''; Object.assign(scoreInputs, emptyScore()); resetLineup();
      saveState('team-draw'); syncForm(); renderGroupAdmin(); renderStandingsHistory();
      message('Die Teams wurden zufällig ausgelost und neu auf die Gruppen verteilt.', 'success');
    });

    byId('teamList').addEventListener('keydown', e => {
      if (e.key !== 'Enter' || !e.target.matches('[data-player-input]')) return;
      e.preventDefault(); e.target.closest('form')?.requestSubmit();
    });

    byId('teamList').addEventListener('submit', e => {
      const form = e.target.closest('[data-roster-form]'); if (!form) return;
      e.preventDefault();
      const teamIndex = Number(form.dataset.rosterForm);
      const team = state.teams[teamIndex];
      const input = form.querySelector('[data-player-input]');
      const player = input.value.trim(); if (!player || !team) return;
      const roster = state.playersByTeam[team] || (state.playersByTeam[team] = []);
      if (roster.some(name => name.toLowerCase() === player.toLowerCase())) { message('Dieser Spieler ist bereits im Teamkader.', 'error'); return; }
      roster.push(player); (state.playerCardsByTeam[team] || (state.playerCardsByTeam[team] = {}))[player] = { yellow: 0, red: false }; saveState('roster'); renderTeams(); renderLineup();
      byId('teamList').querySelector(`[data-roster-form="${teamIndex}"] [data-player-input]`)?.focus({ preventScroll: true });
      message(`${player} wurde dem Kader von ${team} hinzugefügt.`, 'success');
    });

    byId('teamList').addEventListener('click', e => {
      const playerBtn = e.target.closest('[data-remove-player]');
      if (playerBtn) {
        const team = state.teams[Number(playerBtn.dataset.teamIndex)];
        const roster = state.playersByTeam[team] || [];
        const player = roster[Number(playerBtn.dataset.removePlayer)];
        state.playersByTeam[team] = roster.filter(name => name !== player); delete state.playerCardsByTeam?.[team]?.[player];
        if (state.current.killerPlayer === player && state.current.killerTeam === team) state.current.killerPlayer = '';
        if (state.current.survivorTeam === team) {
          state.current.survivorPlayers = state.current.survivorPlayers.filter(name => name !== player);
          delete state.current.hooksByPlayer[player]; recalculateHooksFromPlayers();
        }
        saveState('roster'); renderTeams(); renderLineup(); renderScore();
        return;
      }
      const btn = e.target.closest('[data-remove-team]'); if (!btn) return;
      if (state.rounds.length) { message('Teams können nach Wertungen erst entfernt werden, wenn die Runden gelöscht wurden.', 'error'); return; }
      const team = state.teams[Number(btn.dataset.removeTeam)];
      state.teams.splice(Number(btn.dataset.removeTeam), 1); delete state.playersByTeam[team]; delete state.playerCardsByTeam[team]; delete state.teamCards[team]; state.current.fixtureId = ''; resetLineup();
      saveState('teams'); syncForm(); renderGroupAdmin();
    });

    byId('fixtureSelect').addEventListener('change', e => selectFixture(e.target.value));
    byId('forfeitRole').addEventListener('change', e => {
      state.current.forfeitRole = ['killer', 'survivor'].includes(e.target.value) ? e.target.value : '';
      renderScore(); publish(false);
      message(state.current.forfeitRole ? 'Nichtantritt vorgemerkt: Das Gegnerteam erhält beim Abschließen die volle Punktzahl.' : 'Beide Teams wurden als angetreten markiert.', 'success');
    });
    byId('killerPlayerSelect').addEventListener('change', e => {
      state.current.killerPlayer = e.target.value; saveState('lineup'); publish(false);
    });
    byId('survivorLineup').addEventListener('change', e => {
      const checkbox = e.target.closest('[data-survivor-player]'); if (!checkbox) return;
      const player = checkbox.dataset.survivorPlayer;
      if (checkbox.checked) {
        if (state.current.survivorPlayers.length >= 4) {
          checkbox.checked = false; message('Es können maximal 4 Survivor als angetreten markiert werden.', 'error'); return;
        }
        if (!state.current.survivorPlayers.includes(player)) state.current.survivorPlayers.push(player);
        state.current.hooksByPlayer[player] = Number(state.current.hooksByPlayer[player]) || 0;
      } else {
        state.current.survivorPlayers = state.current.survivorPlayers.filter(name => name !== player);
        delete state.current.hooksByPlayer[player];
      }
      recalculateHooksFromPlayers(); saveState('lineup'); renderLineup(); renderScore(); publish(false);
    });
    byId('hookTracker').addEventListener('click', e => {
      const btn = e.target.closest('[data-player-hook]'); if (!btn) return;
      const player = btn.dataset.playerHook;
      const currentHooks = Number(state.current.hooksByPlayer[player]) || 0;
      state.current.hooksByPlayer[player] = Math.max(0, Math.min(3, currentHooks + Number(btn.dataset.delta)));
      recalculateHooksFromPlayers();
      byId('killerFirstHooksValue').textContent = scoreInputs.killerFirstHooks;
      byId('killerOtherHooksValue').textContent = scoreInputs.killerOtherHooks;
      saveState('player-hooks'); renderHookTracker(); renderScore(); publish(false);
    });
    document.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => {
      const key = btn.dataset.step, lim = scoreLimits();
      scoreInputs[key] = Math.max(0, Math.min(lim[key], scoreInputs[key] + Number(btn.dataset.delta)));
      byId(`${key}Value`).textContent = scoreInputs[key]; renderScore(); publish(false);
    }));
    ['killerMori', 'killerFourKill'].forEach(id => byId(id).addEventListener('change', e => {
      scoreInputs[id] = e.target.checked; renderScore(); publish(false);
    }));
    ['killerPenalties', 'survivorPenalties'].forEach(id => byId(id).addEventListener('input', e => {
      scoreInputs[id] = Math.max(0, Math.min(20, Number(e.target.value) || 0)); renderScore(); publish(false);
    }));
    byId('publishLive').addEventListener('click', () => publish(true));
    byId('resetScore').addEventListener('click', () => {
      Object.assign(scoreInputs, emptyScore()); state.current.hooksByPlayer = {}; state.current.forfeitRole = ''; syncForm(); publish(false); message('Punkteeingabe wurde zurückgesetzt.', 'success');
    });
    byId('finishRound').addEventListener('click', () => {
      const fixture = allFixtures().find(f => f.id === state.current.fixtureId);
      if (!fixture) { message('Bitte zuerst mindestens zwei Teams eingeben.', 'error'); return; }
      if (completedRound(fixture.id)) { message('Dieses Spiel wurde bereits gewertet.', 'error'); return; }
      const totals = currentPoints(); state.current.updatedAt = new Date().toISOString();
      state.rounds.push({
        id: `round-${Date.now()}`, fixtureId: fixture.id, group: fixture.group,
        leg: fixture.leg, roundName: fixture.label, killerTeam: fixture.killerTeam,
        survivorTeam: fixture.survivorTeam, killerPoints: totals.killer,
        survivorPoints: totals.survivor, killerPlayer: state.current.killerPlayer,
        survivorPlayers: [...state.current.survivorPlayers], hooksByPlayer: { ...state.current.hooksByPlayer },
        score: { ...scoreInputs }, forfeitRole: state.current.forfeitRole || '',
        forfeitTeam: state.current.forfeitRole === 'killer' ? fixture.killerTeam : state.current.forfeitRole === 'survivor' ? fixture.survivorTeam : '',
        finishedAt: state.current.updatedAt
      });
      delete state.drafts[fixture.id];
      saveState('round-finished'); renderStandingsHistory(); renderFixtureOptions(); renderGroupAdmin();
      message('Spiel gewertet – Spielplan und Gruppentabelle sind live aktualisiert.', 'success');
    });
    byId('roundHistory').addEventListener('click', e => {
      const btn = e.target.closest('[data-remove-round]'); if (!btn) return;
      state.rounds = state.rounds.filter(r => r.id !== btn.dataset.removeRound);
      saveState('rounds'); renderStandingsHistory(); renderFixtureOptions(); renderGroupAdmin(); renderTeams();
    });
    byId('clearRounds').addEventListener('click', () => {
      if (!state.rounds.length || !confirm('Wirklich alle gewerteten Spiele löschen?')) return;
      state.rounds = []; saveState('rounds'); renderStandingsHistory(); renderFixtureOptions(); renderGroupAdmin(); renderTeams();
    });

    function renderStandingsHistory() {
      recalculateRounds();
      byId('roundHistory').innerHTML = state.rounds.length ? [...state.rounds].reverse().map(r =>
        `<tr><td>${esc(r.roundName)}${r.forfeitTeam ? `<small class="table-lineup no-show-label">Nicht angetreten: ${esc(r.forfeitTeam)}</small>` : ''}</td><td>${esc(r.killerTeam)}${r.killerPlayer ? `<small class="table-lineup">${esc(r.killerPlayer)}</small>` : ''}</td><td class="points">${r.killerPoints}</td><td>${esc(r.survivorTeam)}${r.survivorPlayers?.length ? `<small class="table-lineup">${esc(r.survivorPlayers.join(', '))}</small>` : ''}</td><td class="points">${r.survivorPoints}</td><td><button type="button" class="icon-btn" data-remove-round="${esc(r.id)}">Löschen</button></td></tr>`
      ).join('') : '<tr><td colspan="6" class="empty-state">Noch kein Spiel abgeschlossen.</td></tr>';
    }

    function renderGroupAdmin() {
      const groups = deriveGroups();
      const groupHtml = Object.keys(groups).length ? Object.keys(groups).map(group => {
        const teams = groups[group], fixtures = buildSchedule(group);
        return `<section class="group-admin-column"><h3><span>Gruppe ${group} <small>${teams.length} Teams</small></span><label>Gruppentermin<input type="date" data-group-date="${esc(group)}" value="${esc(state.groupDates[group] || '')}"></label></h3>
          <div class="group-slots">${teams.map(team => `<span>${esc(team)}</span>`).join('')}</div>
          <div class="admin-fixtures">${fixtures.length ? fixtures.map(f => {
            const evaluation = fixtureEvaluation(f), result = evaluation?.result;
            return `<article class="admin-fixture ${evaluation ? 'done' : ''}"><div><small>Paarung ${f.matchNumber} · ${esc(f.legName)}${evaluation?.automatic ? ' · AUTOMATISCH WEGEN DQ' : result?.forfeitTeam ? ' · NICHT ANGETRETEN' : ''}</small><b>${esc(f.killerTeam)} <i>K</i> vs ${esc(f.survivorTeam)} <i>S</i></b></div>${evaluation ? `<strong>${evaluation.totals.killer}:${evaluation.totals.survivor}</strong>` : `<button type="button" class="text-btn" data-use-fixture="${esc(f.id)}">Auswählen</button>`}</article>`;
          }).join('') : '<p class="empty-state">Ein weiteres Team erzeugt den Spielplan.</p>'}</div></section>`;
      }).join('') : '<p class="empty-state">Teams eingeben – Gruppen und Spielplan entstehen automatisch.</p>';
      const koSeries = buildKnockoutSeries();
      const koGames = state.settings.knockoutDoubleRound ? 2 : 1;
      const koParticipant = (team, label) => team ? `${label} (${team})` : label;
      const koHtml = state.settings.tournamentFormat === 'groups-ko' ? `<section class="group-admin-column ko-admin"><h3><span>K.-o.-Runde <small>Top ${state.settings.qualifiersPerGroup} je Gruppe</small></span></h3><p class="muted">${groupPhaseComplete() ? 'Gruppenphase abgeschlossen. Freigeschaltete K.-o.-Spiele erscheinen oben in der Spielpaarung.' : 'Die K.-o.-Paarungen werden nach Abschluss aller Gruppenspiele automatisch freigeschaltet.'}</p><div class="qualification-route"><b>${state.settings.seedingMode === 'cross-group' ? 'Gruppenübergreifend' : 'Gesamtrangliste'}</b><span>${state.settings.seedingMode === 'cross-group' ? `A1 gegen B${state.settings.qualifiersPerGroup} · B1 gegen A${state.settings.qualifiersPerGroup}` : 'Bester gegen niedrigsten Setzplatz'}</span></div><div class="admin-fixtures">${koSeries.map(series => `<article class="admin-fixture ${knockoutOutcome(series.id) ? 'done' : ''}"><div><small>${esc(series.roundName)} · ${koGames === 2 ? 'Doppelspiel' : 'Einzelspiel'}</small><b>${esc(koParticipant(series.teamA, series.teamALabel))} vs ${esc(koParticipant(series.teamB, series.teamBLabel))}</b></div><strong>${series.legs.filter(leg => completedRound(leg.id)).length}/${koGames}</strong></article>`).join('')}</div></section>` : '';
      byId('bracketEditor').innerHTML = groupHtml + koHtml;
    }
    byId('bracketEditor').addEventListener('click', e => {
      const btn = e.target.closest('[data-use-fixture]'); if (btn) selectFixture(btn.dataset.useFixture);
    });
    byId('bracketEditor').addEventListener('change', e => {
      const input = e.target.closest('[data-group-date]'); if (!input) return;
      state.groupDates[input.dataset.groupDate] = input.value; saveState('group-date');
      message(`Termin für Gruppe ${input.dataset.groupDate} wurde gespeichert.`, 'success');
    });

    recalculateRounds(); syncForm(); renderSavedTeams(); renderStandingsHistory(); renderGroupAdmin();
    if (state.current.updatedAt) byId('syncStatus').textContent = `Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
  }

  function initTeamManager() {
    const messageNode = byId('manageMessage');
    const message = (text, type = '') => { messageNode.textContent = text; messageNode.className = `form-message manager-message ${type}`; };

    function syncHooksAfterRosterChange() {
      const active = state.current.survivorPlayers || [];
      const counts = active.map(player => Math.max(0, Math.min(3, Number(state.current.hooksByPlayer[player]) || 0)));
      state.current.score.killerFirstHooks = Math.min(scoring().killerFirstHookMax, counts.filter(count => count >= 1).length);
      state.current.score.killerOtherHooks = Math.min(scoring().killerOtherHookMax, counts.reduce((sum, count) => sum + Math.max(0, count - 1), 0));
    }

    function renderTeamManager() {
      const groups = deriveGroups();
      byId('manageTeamCount').textContent = `${state.teams.length} Teams · ${Object.keys(groups).length} Gruppen`;
      byId('manageTeamList').innerHTML = state.teams.length ? state.teams.map((team, teamIndex) => {
        const players = state.playersByTeam[team] || [];
        const cards = teamDiscipline(team), disqualified = isDisqualified(team);
        const directCards = state.teamCards[team] || { yellow: 0, red: false };
        return `<article class="manager-team-card ${disqualified ? 'team-disqualified' : ''}"><header><span>${String(teamIndex + 1).padStart(2, '0')}</span><div><small>Gruppe ${esc(teamGroup(team))}</small><h3>${esc(team)}</h3></div><button class="icon-btn" type="button" data-manage-remove-team="${teamIndex}">Team löschen</button></header>
          <div class="discipline-control"><div><small>Teamkarten gesamt</small><b>${disqualified ? `Disqualifiziert · ${cards.yellow} Gelb` : `${cards.yellow}/${state.settings.yellowCardLimit} bis DQ`}</b></div><div class="card-counter" title="Direkte Teamkarte"><button type="button" data-team-card="${teamIndex}" data-card-action="yellow-minus" ${directCards.yellow <= 0 ? 'disabled' : ''}>−</button><span><i class="yellow-card"></i>${directCards.yellow}</span><button type="button" data-team-card="${teamIndex}" data-card-action="yellow-plus">+</button></div><button class="red-card-toggle ${directCards.red ? 'active' : ''}" type="button" data-team-card="${teamIndex}" data-card-action="red"><i class="red-card"></i>${directCards.red ? 'Team-Rot aktiv' : 'Teamkarte Rot'}</button></div>
          <form data-manage-roster="${teamIndex}"><label>Spieler zum Kader hinzufügen<input data-manage-player maxlength="32" placeholder="Spielername · Enter speichert"></label><button class="btn mini" type="submit">Spieler +</button></form><div class="manager-roster player-discipline-list">${players.length ? players.map((player, playerIndex) => {
            const playerCards = state.playerCardsByTeam?.[team]?.[player] || { yellow: 0, red: false };
            return `<div class="manager-player-discipline"><b>${esc(player)}</b><div class="player-card-actions"><button type="button" data-player-card-team="${teamIndex}" data-player-card-index="${playerIndex}" data-player-card-action="yellow-minus" ${playerCards.yellow <= 0 ? 'disabled' : ''}>−</button><span><i class="yellow-card"></i>${playerCards.yellow}</span><button type="button" data-player-card-team="${teamIndex}" data-player-card-index="${playerIndex}" data-player-card-action="yellow-plus">+</button><button class="player-red-card ${playerCards.red ? 'active' : ''}" type="button" data-player-card-team="${teamIndex}" data-player-card-index="${playerIndex}" data-player-card-action="red" title="Rote Karte"><i class="red-card ${playerCards.red ? 'active' : ''}"></i></button></div><button class="remove-player-card" type="button" data-manage-remove-player="${playerIndex}" data-manage-team="${teamIndex}" aria-label="${esc(player)} entfernen">×</button></div>`;
          }).join('') : '<small>Noch keine Spieler eingetragen</small>'}</div></article>`;
      }).join('') : '<div class="empty-state manager-empty"><b>Noch keine Teams</b><span>Lege oben das erste Team für dieses Turnier an.</span></div>';
      const templates = Object.keys(teamLibrary).sort((a, b) => a.localeCompare(b, 'de'));
      byId('manageLibraryCount').textContent = `${templates.length} Vorlage${templates.length === 1 ? '' : 'n'}`;
      byId('manageLibraryList').innerHTML = templates.length ? templates.map(name => `<article class="manager-template-card"><div><small>${(teamLibrary[name] || []).length} Spieler</small><b>${esc(name)}</b></div><div><button class="text-btn" type="button" data-manage-load-template="${esc(name)}">Ins Turnier</button><button class="icon-btn" type="button" data-manage-delete-template="${esc(name)}">Löschen</button></div></article>`).join('') : '<div class="empty-state"><span>Noch keine Vorlagen gespeichert.</span></div>';
    }

    byId('manageTeamForm').addEventListener('submit', event => {
      event.preventDefault(); const input = byId('manageTeamName'), name = input.value.trim(); if (!name) return;
      if (state.teams.some(team => team.toLowerCase() === name.toLowerCase())) { message('Dieses Team ist bereits im Turnier.', 'error'); return; }
      state.teams.push(name); state.playersByTeam[name] = []; state.playerCardsByTeam[name] = {}; state.teamCards[name] = { yellow: 0, red: false }; state.current.fixtureId = '';
      saveState('team-manager-add'); input.value = ''; renderTeamManager(); input.focus({ preventScroll: true });
      message(`${name} wurde angelegt.`, 'success');
    });
    byId('manageTeamList').addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !event.target.matches('[data-manage-player]')) return;
      event.preventDefault(); event.target.closest('form')?.requestSubmit();
    });
    byId('manageTeamList').addEventListener('submit', event => {
      const form = event.target.closest('[data-manage-roster]'); if (!form) return; event.preventDefault();
      const teamIndex = Number(form.dataset.manageRoster), team = state.teams[teamIndex], input = form.querySelector('[data-manage-player]');
      const player = input.value.trim(); if (!team || !player) return;
      const roster = state.playersByTeam[team] || (state.playersByTeam[team] = []);
      if (roster.some(name => name.toLowerCase() === player.toLowerCase())) { message('Dieser Spieler steht bereits im Kader.', 'error'); return; }
      roster.push(player); (state.playerCardsByTeam[team] || (state.playerCardsByTeam[team] = {}))[player] = { yellow: 0, red: false }; saveState('team-manager-roster'); renderTeamManager();
      byId('manageTeamList').querySelector(`[data-manage-roster="${teamIndex}"] [data-manage-player]`)?.focus({ preventScroll: true });
      message(`${player} wurde bei ${team} eingetragen.`, 'success');
    });
    byId('manageTeamList').addEventListener('click', event => {
      const playerCardButton = event.target.closest('[data-player-card-action]');
      if (playerCardButton) {
        const team = state.teams[Number(playerCardButton.dataset.playerCardTeam)];
        const player = state.playersByTeam?.[team]?.[Number(playerCardButton.dataset.playerCardIndex)];
        if (!team || !player) return;
        const teamPlayers = state.playerCardsByTeam[team] || (state.playerCardsByTeam[team] = {});
        const cards = teamPlayers[player] || (teamPlayers[player] = { yellow: 0, red: false });
        if (playerCardButton.dataset.playerCardAction === 'yellow-plus') cards.yellow = Math.max(0, Number(cards.yellow) || 0) + 1;
        if (playerCardButton.dataset.playerCardAction === 'yellow-minus') cards.yellow = Math.max(0, (Number(cards.yellow) || 0) - 1);
        if (playerCardButton.dataset.playerCardAction === 'red') cards.red = !cards.red;
        saveState('player-discipline'); renderTeamManager();
        message(isDisqualified(team) ? `${team} ist durch die Spielerkarten disqualifiziert.` : `Kartenstatus von ${player} wurde aktualisiert.`, isDisqualified(team) ? 'error' : 'success'); return;
      }
      const cardButton = event.target.closest('[data-team-card]');
      if (cardButton) {
        const team = state.teams[Number(cardButton.dataset.teamCard)]; if (!team) return;
        const cards = state.teamCards[team] || (state.teamCards[team] = { yellow: 0, red: false });
        if (cardButton.dataset.cardAction === 'yellow-plus') cards.yellow = Math.max(0, Number(cards.yellow) || 0) + 1;
        if (cardButton.dataset.cardAction === 'yellow-minus') cards.yellow = Math.max(0, (Number(cards.yellow) || 0) - 1);
        if (cardButton.dataset.cardAction === 'red') cards.red = !cards.red;
        saveState('team-discipline'); renderTeamManager();
        message(isDisqualified(team) ? `${team} ist disqualifiziert. Die Punkte werden aus der Gesamtwertung entfernt.` : `Kartenstatus von ${team} wurde aktualisiert.`, isDisqualified(team) ? 'error' : 'success'); return;
      }
      const playerButton = event.target.closest('[data-manage-remove-player]');
      if (playerButton) {
        const team = state.teams[Number(playerButton.dataset.manageTeam)], roster = state.playersByTeam[team] || [];
        const player = roster[Number(playerButton.dataset.manageRemovePlayer)]; state.playersByTeam[team] = roster.filter(name => name !== player); delete state.playerCardsByTeam?.[team]?.[player];
        if (state.current.killerTeam === team && state.current.killerPlayer === player) state.current.killerPlayer = '';
        if (state.current.survivorTeam === team) { state.current.survivorPlayers = state.current.survivorPlayers.filter(name => name !== player); delete state.current.hooksByPlayer[player]; syncHooksAfterRosterChange(); }
        saveState('team-manager-roster'); renderTeamManager(); message(`${player} wurde aus dem Kader entfernt.`, 'success'); return;
      }
      const teamButton = event.target.closest('[data-manage-remove-team]'); if (!teamButton) return;
      if (state.rounds.length) { message('Teams können nach der ersten Wertung nicht mehr entfernt werden.', 'error'); return; }
      const teamIndex = Number(teamButton.dataset.manageRemoveTeam), team = state.teams[teamIndex];
      state.teams.splice(teamIndex, 1); delete state.playersByTeam[team]; delete state.playerCardsByTeam[team]; delete state.teamCards[team]; state.current.fixtureId = '';
      if ([state.current.killerTeam, state.current.survivorTeam].includes(team)) { state.current.killerTeam = ''; state.current.survivorTeam = ''; state.current.killerPlayer = ''; state.current.survivorPlayers = []; state.current.hooksByPlayer = {}; Object.assign(state.current.score, emptyScore()); }
      saveState('team-manager-remove'); renderTeamManager(); message(`${team} wurde aus dem Turnier entfernt.`, 'success');
    });
    byId('manageDrawTeams').addEventListener('click', () => {
      if (state.teams.length < 2) { message('Für die Auslosung werden mindestens zwei Teams benötigt.', 'error'); return; }
      if (state.rounds.length) { message('Nach der ersten Wertung kann nicht neu ausgelost werden.', 'error'); return; }
      for (let i = state.teams.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [state.teams[i], state.teams[j]] = [state.teams[j], state.teams[i]]; }
      state.current.fixtureId = ''; saveState('team-manager-draw'); renderTeamManager(); message('Teams wurden neu ausgelost und auf die Gruppen verteilt.', 'success');
    });
    byId('manageSaveAll').addEventListener('click', () => {
      if (!state.teams.length) { message('Lege zuerst mindestens ein Team an.', 'error'); return; }
      state.teams.forEach(team => { teamLibrary[team] = [...(state.playersByTeam[team] || [])]; }); saveTeamLibrary(); renderTeamManager();
      message('Alle aktuellen Teams und Kader wurden als Vorlagen gespeichert.', 'success');
    });
    byId('manageLibraryList').addEventListener('click', event => {
      const loadButton = event.target.closest('[data-manage-load-template]');
      if (loadButton) {
        const name = loadButton.dataset.manageLoadTemplate;
        if (state.teams.some(team => team.toLowerCase() === name.toLowerCase())) { message(`${name} ist bereits im Turnier.`, 'error'); return; }
        state.teams.push(name); state.playersByTeam[name] = [...(teamLibrary[name] || [])]; state.playerCardsByTeam[name] = {}; state.teamCards[name] = { yellow: 0, red: false }; state.current.fixtureId = '';
        saveState('team-manager-template'); renderTeamManager(); message(`${name} wurde inklusive Kader ins Turnier geladen.`, 'success'); return;
      }
      const deleteButton = event.target.closest('[data-manage-delete-template]'); if (!deleteButton) return;
      const name = deleteButton.dataset.manageDeleteTemplate;
      if (!confirm(`Vorlage „${name}“ wirklich löschen? Das aktuelle Turnier wird nicht verändert.`)) return;
      delete teamLibrary[name]; saveTeamLibrary(); renderTeamManager(); message(`${name} wurde aus den Vorlagen gelöscht.`, 'success');
    });
    renderTeamManager(); listenForUpdates(renderTeamManager);
  }

  function renderScoreboard() {
    const c = state.current, s = c.score, totals = currentPoints(), rules = scoring();
    const maximum = maximumScores();
    const killerDisqualified = Boolean(c.killerTeam) && isDisqualified(c.killerTeam);
    const survivorDisqualified = Boolean(c.survivorTeam) && isDisqualified(c.survivorTeam);
    byId('liveRoundName').textContent = c.roundName || 'Aktuelle Runde';
    byId('liveKillerName').textContent = c.killerTeam || 'Killer-Team';
    byId('liveSurvivorName').textContent = c.survivorTeam || 'Survivor-Team';
    byId('liveKillerPlayer').textContent = killerDisqualified ? 'Disqualifiziert' : survivorDisqualified ? 'Volle Punktzahl' : c.forfeitRole === 'killer' ? 'Nicht angetreten' : c.forfeitRole === 'survivor' ? 'Volle Punktzahl' : c.killerPlayer || 'Spieler offen';
    byId('liveSurvivorPlayers').textContent = survivorDisqualified ? 'Disqualifiziert' : killerDisqualified ? 'Volle Punktzahl' : c.forfeitRole === 'survivor' ? 'Nicht angetreten' : c.forfeitRole === 'killer' ? 'Volle Punktzahl' : c.survivorPlayers?.length ? c.survivorPlayers.join(' · ') : 'Aufstellung offen';
    const renderLiveCards = (id, team) => {
      const node = byId(id), cards = teamDiscipline(team);
      const hasCards = cards.yellow > 0 || cards.red;
      node.hidden = !team || !hasCards;
      node.innerHTML = !hasCards ? '' : `${cards.yellow > 0 ? `<span><i class="yellow-card"></i>${cards.yellow} Gelbe Karte${cards.yellow === 1 ? '' : 'n'}</span>` : ''}${cards.red ? '<strong><i class="red-card active"></i> Rote Karte · DQ</strong>' : ''}`;
    };
    renderLiveCards('liveKillerCards', c.killerTeam);
    renderLiveCards('liveSurvivorCards', c.survivorTeam);
    byId('liveKillerScore').textContent = totals.killer; byId('liveSurvivorScore').textContent = totals.survivor;
    byId('liveKillerPotential').hidden = !state.settings.showPotentialPoints;
    byId('liveSurvivorPotential').hidden = !state.settings.showPotentialPoints;
    const potential = (earned, max) => {
      const progress = max > 0 ? Math.max(0, Math.min(100, earned / max * 100)) : 0;
      return `<div class="potential-copy"><span>Mögliche Ausbeute</span><strong>${earned}<i>/</i>${max}</strong></div><div class="potential-track"><i style="--progress:${progress}%"></i></div>`;
    };
    byId('liveKillerPotential').innerHTML = potential(totals.killer, maximum.killer);
    byId('liveSurvivorPotential').innerHTML = potential(totals.survivor, maximum.survivor);
    const stat = (mark, label, value, detail, active = true) => `<article class="broadcast-stat${active ? '' : ' inactive'}"><span class="stat-mark">${esc(mark)}</span><div><small>${esc(label)}</small><strong>${esc(value)}</strong><em>${esc(detail)}</em></div></article>`;
    byId('liveKillerBreakdown').innerHTML = (killerDisqualified ? [
      stat('DQ', 'Disqualifiziert', 0, 'Keine Punkte')
    ] : survivorDisqualified ? [
      stat('MAX', 'Volle Punktzahl', maximum.killer, 'Gegner disqualifiziert')
    ] : c.forfeitRole === 'killer' ? [
      stat('!', 'Nicht angetreten', 0, 'Keine Wertung')
    ] : c.forfeitRole === 'survivor' ? [
      stat('MAX', 'Volle Punktzahl', maximum.killer, 'Gegner nicht angetreten')
    ] : [
      stat('I', 'Erste Hooks', s.killerFirstHooks, `${s.killerFirstHooks * rules.killerFirstHookPoints} Punkte`),
      stat('II', 'Weitere Hooks', s.killerOtherHooks, `${s.killerOtherHooks * rules.killerOtherHookPoints} Punkte`),
      stat('M', 'Mori', s.killerMori ? `+${rules.killerMoriPoints}` : '—', s.killerMori ? 'Gewertet' : 'Offen', s.killerMori),
      stat('4K', 'Komplett-Kill', s.killerFourKill ? `+${rules.killerFourKillPoints}` : '—', s.killerFourKill ? 'Bonus aktiv' : 'Nicht aktiv', s.killerFourKill)
    ]).join('');
    byId('liveSurvivorBreakdown').innerHTML = (survivorDisqualified ? [
      stat('DQ', 'Disqualifiziert', 0, 'Keine Punkte')
    ] : killerDisqualified ? [
      stat('MAX', 'Volle Punktzahl', maximum.survivor, 'Gegner disqualifiziert')
    ] : c.forfeitRole === 'survivor' ? [
      stat('!', 'Nicht angetreten', 0, 'Keine Wertung')
    ] : c.forfeitRole === 'killer' ? [
      stat('MAX', 'Volle Punktzahl', maximum.survivor, 'Gegner nicht angetreten')
    ] : [
      stat('G', 'Generatoren', s.survivorGens, `${s.survivorGens * rules.survivorGenPoints} Punkte`),
      stat('↗', 'Escapes', s.survivorEscapes, `${s.survivorEscapes * rules.survivorEscapePoints} Punkte`),
      stat('4E', 'Alle entkommen', s.survivorFourEscape ? `+${rules.survivorAllEscapePoints}` : '—', s.survivorFourEscape ? 'Bonus aktiv' : 'Nicht aktiv', s.survivorFourEscape),
      stat('−', 'Strafen', s.survivorPenalties || '—', s.survivorPenalties ? `−${s.survivorPenalties * rules.penaltyPoints} Punkte` : 'Keine', s.survivorPenalties > 0)
    ]).join('');
    byId('liveTimestamp').textContent = c.updatedAt ? `Update ${formatTime(c.updatedAt)}` : 'Warte auf Wertung …';
  }

  function calculateStandings(group) {
    const teams = deriveGroups()[group] || [];
    const map = new Map(teams.map(t => [t, { team: t, rounds: 0, points: 0, wins: 0, difference: 0, disqualified: isDisqualified(t) }]));
    const evaluatedFixtures = buildSchedule(group).map(fixture => ({ fixture, evaluation: fixtureEvaluation(fixture) })).filter(item => item.evaluation);
    evaluatedFixtures.forEach(({ fixture, evaluation }) => {
      const totals = evaluation.totals;
      [[fixture.killerTeam, totals.killer, totals.survivor], [fixture.survivorTeam, totals.survivor, totals.killer]].forEach(([team, points, opponentPoints]) => {
        if (!map.has(team)) return;
        const row = map.get(team); row.rounds++;
        if (row.disqualified) return;
        row.points += Number(points) || 0;
        row.difference += (Number(points) || 0) - (Number(opponentPoints) || 0);
        if (points > opponentPoints) row.wins++;
      });
    });
    const directPoints = (team, opponent) => evaluatedFixtures.filter(({ fixture }) => [fixture.killerTeam, fixture.survivorTeam].includes(team) && [fixture.killerTeam, fixture.survivorTeam].includes(opponent)).reduce((sum, { fixture, evaluation }) => {
      if (isDisqualified(team)) return sum;
      return sum + (fixture.killerTeam === team ? evaluation.totals.killer : evaluation.totals.survivor);
    }, 0);
    return [...map.values()].sort((a, b) => {
      if (a.disqualified !== b.disqualified) return a.disqualified ? 1 : -1;
      if (b.points !== a.points) return b.points - a.points;
      if (state.settings.groupTiebreaker === 'head-to-head') {
        const direct = directPoints(b.team, a.team) - directPoints(a.team, b.team); if (direct) return direct;
      }
      if (state.settings.groupTiebreaker === 'wins' && b.wins !== a.wins) return b.wins - a.wins;
      if (state.settings.groupTiebreaker === 'difference' && b.difference !== a.difference) return b.difference - a.difference;
      return b.difference - a.difference || b.wins - a.wins || a.team.localeCompare(b.team, 'de');
    });
  }

  function renderStandings() {
    const groups = deriveGroups();
    const groupNames = Object.keys(groups);
    const rowsByGroup = Object.fromEntries(groupNames.map(group => [group, calculateStandings(group).map(row => ({
      ...row, group, maxGames: Math.max(0, (groups[group].length - 1) * (state.settings.groupDoubleRound ? 2 : 1))
    }))]));
    const qualifyingTeams = new Set(state.settings.tournamentFormat === 'groups-ko' ? groupNames.flatMap(group => rowsByGroup[group].filter(row => !row.disqualified).slice(0, state.settings.qualifiersPerGroup).map(row => row.team)) : []);
    const renderSection = (title, subtitle, rows, overall = false) => `<section class="${overall ? 'overall-standings' : ''}"><h2><span>${esc(title)}</span><small>${esc(subtitle)}</small></h2><div class="standings-table"><div class="standing-row standing-head"><span>Rang</span><span>Team</span><span>Spiele</span><span>Punkte</span></div><div>${rows.map(r => {
        const qualified = qualifyingTeams.has(r.team);
        const rankedRows = rows.filter(row => !row.disqualified && row.rounds > 0);
        const samePointsIndex = rankedRows.findIndex(row => row.points === r.points);
        const rank = r.disqualified ? 'DQ' : r.rounds === 0 ? 'NW' : String(samePointsIndex + 1).padStart(2, '0');
        const cards = teamDiscipline(r.team);
        const podiumClass = ['01', '02', '03'].includes(rank) ? `podium-rank-${Number(rank)}` : '';
        const standingBadges = cards.yellow > 0 || cards.red || qualified ? `<span class="standing-cards">${cards.yellow > 0 ? `<b><i class="yellow-card"></i>${cards.yellow}</b>` : ''}${cards.red ? '<b><i class="red-card active"></i></b>' : ''}${qualified ? '<em>KO</em>' : ''}</span>` : '';
        return `<div class="standing-row ${rank === '01' ? 'top' : ''} ${podiumClass} ${qualified ? 'qualified' : ''} ${r.disqualified ? 'disqualified' : ''}"><span>${rank}</span><span class="standing-team"><i></i><span>${esc(r.team)}</span>${standingBadges}</span><span>${r.rounds}/${r.maxGames}</span><span>${r.disqualified ? '0' : r.points}</span></div>`;
      }).join('')}</div></div></section>`;
    const groupHtml = groupNames.map(group => renderSection(`Gruppe ${group}`, formatDate(state.groupDates[group]), rowsByGroup[group])).join('');
    const showOverall = state.settings.tournamentFormat === 'groups-ko' && state.settings.showOverallStandings;
    const overallRows = groupNames.flatMap(group => rowsByGroup[group]).sort((a, b) => {
      if (a.disqualified !== b.disqualified) return a.disqualified ? 1 : -1;
      return b.points - a.points || b.difference - a.difference || b.wins - a.wins || a.team.localeCompare(b.team, 'de');
    });
    const grid = byId('groupStandingsGrid');
    grid.classList.toggle('with-overall', showOverall);
    grid.innerHTML = groupNames.length ? groupHtml + (showOverall ? renderSection('Gesamtwertung', 'Alle Gruppen', overallRows, true) : '') : '<div class="empty-state">Noch keine Teams vorhanden.</div>';
    const last = state.rounds.at(-1)?.finishedAt;
    byId('standingsTimestamp').textContent = last ? `Letzte Wertung ${formatTime(last)}` : 'Noch keine Wertung';
  }

  function renderBracket() {
    const groups = deriveGroups();
    const fixtureCount = allFixtures().length;
    const koSeries = buildKnockoutSeries();
    byId('bracketSummary').textContent = `${state.teams.length} Teams · ${Object.keys(groups).length} Gruppen · ${state.settings.tournamentFormat === 'groups-ko' ? `Gruppenphase + K.-o. (${state.settings.knockoutSize})` : `${fixtureCount} Gruppenspiele`}`;
    const groupHtml = Object.keys(groups).length ? Object.keys(groups).map(group => {
      const fixtures = buildSchedule(group), teams = groups[group];
      const games = state.settings.groupDoubleRound
        ? `<div class="schedule-legs"><div><h3>Hinrunde · zuerst</h3>${renderFixtureLeg(fixtures.filter(f => f.leg === 'hin'))}</div><div><h3>Rückrunde · danach</h3>${renderFixtureLeg(fixtures.filter(f => f.leg === 'rueck'))}</div></div>`
        : `<div class="schedule-pairings">${renderFixtureLeg(fixtures)}</div>`;
      return `<section class="schedule-group"><header><div><p>Gruppe</p><h2>${group}</h2></div><span>${esc(formatDate(state.groupDates[group]))}</span></header>
        <div class="schedule-team-strip">${teams.map(team => `<span>${esc(team)}</span>`).join('')}</div>${games}</section>`;
    }).join('') : '<div class="empty-state">Teams und Gruppen werden in der Steuerung automatisch angelegt.</div>';
    const koHtml = state.settings.tournamentFormat === 'groups-ko' ? `<section class="knockout-stage"><header><div><p>Nach der Gruppenphase</p><h2>K.-o.-Runde</h2></div><span>${groupPhaseComplete() ? 'Freigeschaltet' : 'Qualifikation läuft'}</span></header><div class="knockout-rounds">${[...new Set(koSeries.map(series => series.roundName))].map(roundName => `<div class="knockout-round"><h3>${esc(roundName)}</h3>${koSeries.filter(series => series.roundName === roundName).map(series => renderKnockoutSeries(series)).join('')}</div>`).join('')}</div></section>` : '';
    byId('bracketView').innerHTML = groupHtml + koHtml;
  }

  function renderKnockoutSeries(series) {
    const outcome = knockoutOutcome(series.id);
    const score = team => outcome?.totals?.[team];
    const games = state.settings.knockoutDoubleRound ? 2 : 1;
    const participant = (team, label) => team ? `${label} (${team})` : label;
    return `<article class="ko-series ${outcome ? 'decided' : ''}"><div class="fixture-meta"><span>Match ${series.match + 1} · ${games} Spiel${games === 1 ? '' : 'e'}</span><strong>${outcome ? (outcome.tiebreak ? 'Tie-Break' : 'Entschieden') : series.legs.length ? `${series.legs.filter(leg => completedRound(leg.id)).length}/${games} gespielt` : 'Wartet'}</strong></div><div class="ko-team ${outcome?.winner === series.teamA ? 'winner' : ''}"><b>${esc(participant(series.teamA, series.teamALabel))}</b><span>${score(series.teamA) ?? '—'}</span></div><div class="ko-team ${outcome?.winner === series.teamB ? 'winner' : ''}"><b>${esc(participant(series.teamB, series.teamBLabel))}</b><span>${score(series.teamB) ?? '—'}</span></div><footer>${games === 2 ? 'Spiel 1: Team oben Killer · Spiel 2: Rollenwechsel' : 'Ein Spiel entscheidet über das Weiterkommen'}</footer></article>`;
  }

  function renderFixtureLeg(fixtures) {
    if (!fixtures.length) return '<div class="empty-state">Mindestens zwei Teams erforderlich.</div>';
    return fixtures.map(f => {
      const evaluation = fixtureEvaluation(f), result = evaluation?.result;
      return `<article class="fixture-card ${evaluation ? 'played' : ''}"><div class="fixture-meta"><span>${esc(f.legName)} · Paarung ${f.matchNumber}</span><strong>${evaluation?.automatic ? 'Automatisch · DQ' : result ? 'Gespielt' : 'Ausstehend'}</strong></div>
        <div class="fixture-team killer-role"><small>Killer${isDisqualified(f.killerTeam) ? ' · DISQUALIFIZIERT' : result?.forfeitRole === 'killer' ? ' · NICHT ANGETRETEN' : ''}</small><b>${esc(f.killerTeam)}</b><span>${evaluation ? evaluation.totals.killer : '—'}</span></div>
        <div class="fixture-team survivor-role"><small>Survivor${isDisqualified(f.survivorTeam) ? ' · DISQUALIFIZIERT' : result?.forfeitRole === 'survivor' ? ' · NICHT ANGETRETEN' : ''}</small><b>${esc(f.survivorTeam)}</b><span>${evaluation ? evaluation.totals.survivor : '—'}</span></div></article>`;
    }).join('');
  }

  function renderPlayerStats() {
    const killers = new Map(), survivors = new Map();
    const getPlayer = (map, team, player) => {
      const key = `${team}\u0000${player}`;
      if (!map.has(key)) map.set(key, { team, player, games: 0, hooks: 0, points: 0 });
      return map.get(key);
    };
    state.rounds.forEach(round => {
      const totals = roundPoints(round);
      if (round.killerPlayer && round.forfeitRole !== 'killer') {
        const killer = getPlayer(killers, round.killerTeam, round.killerPlayer);
        killer.games++; killer.points += totals.killer;
        killer.hooks += (Number(round.score?.killerFirstHooks) || 0) + (Number(round.score?.killerOtherHooks) || 0);
      }
      (round.forfeitRole === 'survivor' ? [] : round.survivorPlayers || []).forEach(player => {
        const survivor = getPlayer(survivors, round.survivorTeam, player);
        survivor.games++; survivor.points += totals.survivor;
        survivor.hooks += Math.max(0, Math.min(3, Number(round.hooksByPlayer?.[player]) || 0));
      });
    });
    const killerRows = [...killers.values()].sort((a, b) => b.hooks - a.hooks || b.points - a.points || b.games - a.games || a.player.localeCompare(b.player, 'de'));
    const survivorRows = [...survivors.values()].sort((a, b) => (a.hooks / a.games) - (b.hooks / b.games) || b.points - a.points || b.games - a.games || a.player.localeCompare(b.player, 'de'));
    const average = row => (row.hooks / row.games).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    byId('playerRoundCount').textContent = state.rounds.length;
    byId('killerPlayerCount').textContent = killerRows.length;
    byId('survivorPlayerCount').textContent = survivorRows.length;
    byId('killerPlayerRows').innerHTML = killerRows.length ? killerRows.map((row, index) => `<article class="player-stat-row ${index < 3 ? 'podium' : ''}"><span>${String(index + 1).padStart(2, '0')}</span><div><b>${esc(row.player)}</b><small>${esc(row.team)} · Ø ${average(row)} Hooks</small></div><span>${row.games}</span><strong>${row.hooks}</strong><em>${row.points}</em></article>`).join('') : '<div class="player-stat-empty"><b>Noch keine Killer-Statistik</b><span>Wähle bei einem Spiel den Killer-Spieler aus und schließe die Wertung ab.</span></div>';
    byId('survivorPlayerRows').innerHTML = survivorRows.length ? survivorRows.map((row, index) => {
      const avg = row.hooks / row.games;
      const rating = avg === 0 ? 'Unberührt' : avg <= 1 ? 'Schwer zu fangen' : avg <= 2 ? 'Unter Druck' : 'Stark gefährdet';
      return `<article class="player-stat-row ${index < 3 ? 'podium' : ''} ${avg <= 1 ? 'survivor-strong' : avg > 2 ? 'survivor-danger' : ''}"><span>${String(index + 1).padStart(2, '0')}</span><div><b>${esc(row.player)}</b><small>${esc(row.team)} · ${rating} · ${row.hooks} gesamt</small></div><span>${row.games}</span><strong>${average(row)}</strong><em>${row.points}</em></article>`;
    }).join('') : '<div class="player-stat-empty"><b>Noch keine Survivor-Statistik</b><span>Markiere die angetretenen Survivor und schließe anschließend ein Spiel ab.</span></div>';
    const last = state.rounds.at(-1)?.finishedAt;
    byId('playerStatsTimestamp').textContent = last ? `Letzte Wertung ${formatTime(last)}` : 'Noch keine Wertung';
  }

  function renderRules() {
    const s = scoring();
    byId('ruleFirstHook').textContent = `${s.killerFirstHookPoints} P`;
    byId('ruleFirstHookMax').textContent = `max. ${s.killerFirstHookMax * s.killerFirstHookPoints}`;
    byId('ruleOtherHook').textContent = `${s.killerOtherHookPoints} P`;
    byId('ruleOtherHookMax').textContent = `max. ${s.killerOtherHookMax * s.killerOtherHookPoints}`;
    byId('ruleMori').textContent = `${s.killerMoriPoints} P`;
    byId('ruleFourKill').textContent = `${s.killerFourKillPoints} P`;
    byId('ruleGen').textContent = `${s.survivorGenPoints} P`;
    byId('ruleGenMax').textContent = `max. ${s.survivorGenMax * s.survivorGenPoints}`;
    byId('ruleEscape').textContent = `${s.survivorEscapePoints} P`;
    byId('ruleEscapeMax').textContent = `max. ${s.survivorEscapeMax * s.survivorEscapePoints}`;
    byId('ruleAllEscape').textContent = `${s.survivorAllEscapePoints} P`;
    byId('ruleKillerTotal').textContent = s.killerFirstHookMax * s.killerFirstHookPoints + s.killerOtherHookMax * s.killerOtherHookPoints + s.killerMoriPoints + s.killerFourKillPoints;
    byId('ruleSurvivorTotal').textContent = s.survivorGenMax * s.survivorGenPoints + s.survivorEscapeMax * s.survivorEscapePoints + s.survivorAllEscapePoints;
    byId('rulePenalty').textContent = `−${s.penaltyPoints} Punkten`;
  }

  const page = document.body.dataset.page;
  if (page === 'admin') initAdmin();
  if (page === 'teams') initTeamManager();
  if (page === 'scoreboard') { renderScoreboard(); listenForUpdates(renderScoreboard); }
  if (page === 'standings') { renderStandings(); listenForUpdates(renderStandings); }
  if (page === 'bracket') { renderBracket(); listenForUpdates(renderBracket); }
  if (page === 'players') { renderPlayerStats(); listenForUpdates(renderPlayerStats); }
  if (page === 'rules') { renderRules(); listenForUpdates(renderRules); }
})();
