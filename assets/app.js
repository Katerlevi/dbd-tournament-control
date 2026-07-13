(() => {
  'use strict';

  const STORAGE_KEY = 'dbd-tournament-control-v1';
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
    teams: [], settings: { groupSize: 3, scoring: { ...scoringDefaults } },
    groupDates: {}, rounds: [],
    current: {
      fixtureId: '', roundName: 'Aktuelle Runde', killerTeam: '',
      survivorTeam: '', score: emptyScore(), updatedAt: null
    }
  });

  function loadState() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!stored) return freshState();
      const originalTeams = Array.isArray(stored.teams) ? stored.teams : [];
      const legacyGrouped = stored.groups
        ? [...(stored.groups.A || []), ...(stored.groups.B || [])] : [];
      const teams = [...new Set([...legacyGrouped, ...originalTeams])].filter(Boolean);
      return {
        ...freshState(), ...stored, teams,
        settings: {
          groupSize: Math.max(2, Math.min(12, Number(stored.settings?.groupSize) || 3)),
          scoring: { ...scoringDefaults, ...(stored.settings?.scoring || {}) }
        },
        groupDates: stored.groupDates || {},
        current: {
          ...freshState().current, ...(stored.current || {}),
          score: { ...emptyScore(), ...(stored.current?.score || {}) }
        }
      };
    } catch { return freshState(); }
  }

  let state = loadState();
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
        + (score.killerFourKill ? s.killerFourKillPoints : 0)
        - score.killerPenalties * s.penaltyPoints,
      survivor: gens * s.survivorGenPoints + escapes * s.survivorEscapePoints
        + (s.survivorEscapeMax > 0 && score.survivorEscapes >= s.survivorEscapeMax ? s.survivorAllEscapePoints : 0)
        - score.survivorPenalties * s.penaltyPoints
    };
  }

  function recalculateRounds() {
    state.rounds.forEach(round => {
      const totals = moneyScore(round.score);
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
    const fixtures = [];
    ['Hinrunde', 'Rückrunde'].forEach((legName, legIndex) => {
      pairings.forEach(([a, b], pairIndex) => {
        const killer = legIndex === 0 ? teams[a] : teams[b];
        const survivor = legIndex === 0 ? teams[b] : teams[a];
        const leg = legIndex === 0 ? 'hin' : 'rueck';
        fixtures.push({
          id: fixtureKey(group, leg, killer, survivor), group, leg, legName,
          matchNumber: pairIndex + 1,
          label: `Gruppe ${group} · Spiel ${pairIndex + 1} · ${legName}`,
          killerTeam: killer, survivorTeam: survivor
        });
      });
    });
    return fixtures;
  }

  function allFixtures() {
    return Object.keys(deriveGroups()).flatMap(group => buildSchedule(group));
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
      const killerMaximum = s.killerFirstHookMax * s.killerFirstHookPoints
        + s.killerOtherHookMax * s.killerOtherHookPoints
        + s.killerMoriPoints + s.killerFourKillPoints;
      const survivorMaximum = s.survivorGenMax * s.survivorGenPoints
        + s.survivorEscapeMax * s.survivorEscapePoints
        + s.survivorAllEscapePoints;
      byId('configKillerMaximum').textContent = killerMaximum;
      byId('configSurvivorMaximum').textContent = survivorMaximum;
      byId('configRoundMaximum').textContent = killerMaximum + survivorMaximum;
    }

    function renderTeams() {
      const groups = deriveGroups();
      byId('teamList').innerHTML = state.teams.length ? state.teams.map((team, i) => {
        const group = teamGroup(team);
        return `<div class="team-item group-team-item"><span>${esc(team)}</span><span class="auto-group-badge">Gruppe ${esc(group)}</span><button class="icon-btn" type="button" data-remove-team="${i}">Löschen</button></div>`;
      }).join('') : '<div class="empty-state">Noch keine Teams angelegt.</div>';
      const count = Object.keys(groups).length;
      byId('teamPanel').querySelector('.badge').textContent = `${state.teams.length} Teams · ${count} Gruppen`;
      renderTeamSelectors();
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

    function selectFixture(fixtureId, reset = true) {
      const fixture = allFixtures().find(f => f.id === fixtureId); if (!fixture) return;
      state.current.fixtureId = fixture.id; state.current.roundName = fixture.label;
      state.current.killerTeam = fixture.killerTeam; state.current.survivorTeam = fixture.survivorTeam;
      if (reset) Object.assign(scoreInputs, emptyScore());
      saveState('fixture-selected'); syncForm(); renderGroupAdmin();
      message(`${fixture.label} ist jetzt die aktuelle Runde.`, 'success');
    }

    function renderFixtureOptions() {
      const fixtures = allFixtures();
      if (!fixtures.some(f => f.id === state.current.fixtureId)) {
        const next = fixtures.find(f => !completedRound(f.id));
        if (next) {
          state.current.fixtureId = next.id; state.current.roundName = next.label;
          state.current.killerTeam = next.killerTeam; state.current.survivorTeam = next.survivorTeam;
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
      renderScore();
    }

    function renderScore() {
      const s = scoring(), lim = scoreLimits();
      scoreInputs.survivorFourEscape = s.survivorEscapeMax > 0 && scoreInputs.survivorEscapes >= s.survivorEscapeMax;
      const totals = moneyScore(scoreInputs);
      byId('killerTotal').textContent = totals.killer; byId('survivorTotal').textContent = totals.survivor;
      byId('killerFirstHooksPoints').textContent = `${scoreInputs.killerFirstHooks * s.killerFirstHookPoints} P`;
      byId('killerOtherHooksPoints').textContent = `${scoreInputs.killerOtherHooks * s.killerOtherHookPoints} P`;
      byId('survivorGensPoints').textContent = `${scoreInputs.survivorGens * s.survivorGenPoints} P`;
      byId('survivorEscapesPoints').textContent = `${scoreInputs.survivorEscapes * s.survivorEscapePoints} P`;
      byId('survivorFourEscape').checked = scoreInputs.survivorFourEscape;
      document.querySelectorAll('[data-step]').forEach(btn => {
        const key = btn.dataset.step, delta = Number(btn.dataset.delta);
        btn.disabled = delta < 0 ? scoreInputs[key] <= 0 : scoreInputs[key] >= lim[key];
      });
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

    document.querySelectorAll('[data-scoring]').forEach(input => input.addEventListener('input', e => {
      const key = e.target.dataset.scoring;
      state.settings.scoring[key] = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      recalculateRounds(); saveState('scoring'); syncForm(); renderStandingsHistory(); renderGroupAdmin();
      message('Die globale Punktevergabe wurde für alle Wertungen aktualisiert.', 'success');
    }));

    teamForm.addEventListener('submit', e => {
      e.preventDefault(); const name = teamName.value.trim(); if (!name) return;
      if (state.teams.some(t => t.toLowerCase() === name.toLowerCase())) { message('Dieses Team existiert bereits.', 'error'); return; }
      state.teams.push(name); saveState('teams'); teamName.value = '';
      syncForm(); renderGroupAdmin(); renderStandingsHistory();
    });

    byId('teamList').addEventListener('click', e => {
      const btn = e.target.closest('[data-remove-team]'); if (!btn) return;
      if (state.rounds.length) { message('Teams können nach Wertungen erst entfernt werden, wenn die Runden gelöscht wurden.', 'error'); return; }
      state.teams.splice(Number(btn.dataset.removeTeam), 1); state.current.fixtureId = '';
      saveState('teams'); syncForm(); renderGroupAdmin();
    });

    byId('fixtureSelect').addEventListener('change', e => selectFixture(e.target.value, true));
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
      Object.assign(scoreInputs, emptyScore()); syncForm(); publish(false); message('Punkteeingabe wurde zurückgesetzt.', 'success');
    });
    byId('finishRound').addEventListener('click', () => {
      const fixture = allFixtures().find(f => f.id === state.current.fixtureId);
      if (!fixture) { message('Bitte zuerst mindestens zwei Teams eingeben.', 'error'); return; }
      if (completedRound(fixture.id)) { message('Dieses Spiel wurde bereits gewertet.', 'error'); return; }
      const totals = moneyScore(scoreInputs); state.current.updatedAt = new Date().toISOString();
      state.rounds.push({
        id: `round-${Date.now()}`, fixtureId: fixture.id, group: fixture.group,
        leg: fixture.leg, roundName: fixture.label, killerTeam: fixture.killerTeam,
        survivorTeam: fixture.survivorTeam, killerPoints: totals.killer,
        survivorPoints: totals.survivor, score: { ...scoreInputs }, finishedAt: state.current.updatedAt
      });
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
        `<tr><td>${esc(r.roundName)}</td><td>${esc(r.killerTeam)}</td><td class="points">${r.killerPoints}</td><td>${esc(r.survivorTeam)}</td><td class="points">${r.survivorPoints}</td><td><button type="button" class="icon-btn" data-remove-round="${esc(r.id)}">Löschen</button></td></tr>`
      ).join('') : '<tr><td colspan="6" class="empty-state">Noch kein Spiel abgeschlossen.</td></tr>';
    }

    function renderGroupAdmin() {
      const groups = deriveGroups();
      byId('bracketEditor').innerHTML = Object.keys(groups).length ? Object.keys(groups).map(group => {
        const teams = groups[group], fixtures = buildSchedule(group);
        return `<section class="group-admin-column"><h3><span>Gruppe ${group} <small>${teams.length} Teams</small></span><label>Gruppentermin<input type="date" data-group-date="${esc(group)}" value="${esc(state.groupDates[group] || '')}"></label></h3>
          <div class="group-slots">${teams.map(team => `<span>${esc(team)}</span>`).join('')}</div>
          <div class="admin-fixtures">${fixtures.length ? fixtures.map(f => {
            const result = completedRound(f.id);
            return `<article class="admin-fixture ${result ? 'done' : ''}"><div><small>${esc(f.legName)} · Spiel ${f.matchNumber}</small><b>${esc(f.killerTeam)} <i>K</i> vs ${esc(f.survivorTeam)} <i>S</i></b></div>${result ? `<strong>${result.killerPoints}:${result.survivorPoints}</strong>` : `<button type="button" class="text-btn" data-use-fixture="${esc(f.id)}">Auswählen</button>`}</article>`;
          }).join('') : '<p class="empty-state">Ein weiteres Team erzeugt den Spielplan.</p>'}</div></section>`;
      }).join('') : '<p class="empty-state">Teams eingeben – Gruppen und Spielplan entstehen automatisch.</p>';
    }
    byId('bracketEditor').addEventListener('click', e => {
      const btn = e.target.closest('[data-use-fixture]'); if (btn) selectFixture(btn.dataset.useFixture, true);
    });
    byId('bracketEditor').addEventListener('change', e => {
      const input = e.target.closest('[data-group-date]'); if (!input) return;
      state.groupDates[input.dataset.groupDate] = input.value; saveState('group-date');
      message(`Termin für Gruppe ${input.dataset.groupDate} wurde gespeichert.`, 'success');
    });

    recalculateRounds(); syncForm(); renderStandingsHistory(); renderGroupAdmin();
    if (state.current.updatedAt) byId('syncStatus').textContent = `Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
  }

  function renderScoreboard() {
    const c = state.current, s = c.score, totals = moneyScore(s), rules = scoring();
    byId('liveRoundName').textContent = c.roundName || 'Aktuelle Runde';
    byId('liveKillerName').textContent = c.killerTeam || 'Killer-Team';
    byId('liveSurvivorName').textContent = c.survivorTeam || 'Survivor-Team';
    byId('liveKillerScore').textContent = totals.killer; byId('liveSurvivorScore').textContent = totals.survivor;
    byId('liveKillerBreakdown').innerHTML = [
      `${s.killerFirstHooks} erste Hooks`, `${s.killerOtherHooks} weitere Hooks`,
      s.killerMori ? `Mori +${rules.killerMoriPoints}` : '',
      s.killerFourKill ? `Kill-Bonus +${rules.killerFourKillPoints}` : '',
      s.killerPenalties ? `${s.killerPenalties} Strafe(n)` : ''
    ].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
    byId('liveSurvivorBreakdown').innerHTML = [
      `${s.survivorGens} Generatoren`, `${s.survivorEscapes} Escapes`,
      rules.survivorEscapeMax > 0 && s.survivorEscapes >= rules.survivorEscapeMax ? `Alle entkommen +${rules.survivorAllEscapePoints}` : '',
      s.survivorPenalties ? `${s.survivorPenalties} Strafe(n)` : ''
    ].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
    byId('liveTimestamp').textContent = c.updatedAt ? `Update ${formatTime(c.updatedAt)}` : 'Warte auf Wertung …';
  }

  function calculateStandings(group) {
    const teams = deriveGroups()[group] || [];
    const map = new Map(teams.map(t => [t, { team: t, rounds: 0, points: 0 }]));
    state.rounds.filter(r => r.group === group).forEach(r => {
      const totals = moneyScore(r.score);
      [[r.killerTeam, totals.killer], [r.survivorTeam, totals.survivor]].forEach(([team, points]) => {
        if (!map.has(team)) return;
        const row = map.get(team); row.rounds++; row.points += Number(points) || 0;
      });
    });
    return [...map.values()].sort((a, b) => b.points - a.points || b.rounds - a.rounds || a.team.localeCompare(b.team, 'de'));
  }

  function renderStandings() {
    const groups = deriveGroups();
    byId('groupStandingsGrid').innerHTML = Object.keys(groups).length ? Object.keys(groups).map(group => {
      const rows = calculateStandings(group), maxGames = Math.max(0, (groups[group].length - 1) * 2);
      return `<section><h2><span>Gruppe ${group}</span><small>${esc(formatDate(state.groupDates[group]))}</small></h2><div class="standings-table"><div class="standing-row standing-head"><span>Rang</span><span>Team</span><span>Spiele</span><span>Punkte</span></div><div>${rows.map((r, i) => `<div class="standing-row ${i === 0 ? 'top' : ''}"><span>${String(i + 1).padStart(2, '0')}</span><span class="standing-team"><i></i>${esc(r.team)}</span><span>${r.rounds}/${maxGames}</span><span>${r.points}</span></div>`).join('')}</div></div></section>`;
    }).join('') : '<div class="empty-state">Noch keine Teams vorhanden.</div>';
    const last = state.rounds.at(-1)?.finishedAt;
    byId('standingsTimestamp').textContent = last ? `Letzte Wertung ${formatTime(last)}` : 'Noch keine Wertung';
  }

  function renderBracket() {
    const groups = deriveGroups();
    byId('bracketView').innerHTML = Object.keys(groups).length ? Object.keys(groups).map(group => {
      const fixtures = buildSchedule(group), teams = groups[group];
      return `<section class="schedule-group"><header><div><p>Gruppe</p><h2>${group}</h2></div><span>${esc(formatDate(state.groupDates[group]))}</span></header>
        <div class="schedule-team-strip">${teams.map(team => `<span>${esc(team)}</span>`).join('')}</div>
        <div class="schedule-legs"><div><h3>Hinrunde</h3>${renderFixtureLeg(fixtures.filter(f => f.leg === 'hin'))}</div><div><h3>Rückrunde · Rollenwechsel</h3>${renderFixtureLeg(fixtures.filter(f => f.leg === 'rueck'))}</div></div></section>`;
    }).join('') : '<div class="empty-state">Teams und Gruppen werden in der Steuerung automatisch angelegt.</div>';
  }

  function renderFixtureLeg(fixtures) {
    if (!fixtures.length) return '<div class="empty-state">Mindestens zwei Teams erforderlich.</div>';
    return fixtures.map(f => {
      const result = completedRound(f.id);
      return `<article class="fixture-card ${result ? 'played' : ''}"><div class="fixture-meta"><span>Spiel ${f.matchNumber}</span><strong>${result ? 'Gespielt' : 'Ausstehend'}</strong></div>
        <div class="fixture-team killer-role"><small>Killer</small><b>${esc(f.killerTeam)}</b><span>${result ? moneyScore(result.score).killer : '—'}</span></div>
        <div class="fixture-team survivor-role"><small>Survivor</small><b>${esc(f.survivorTeam)}</b><span>${result ? moneyScore(result.score).survivor : '—'}</span></div></article>`;
    }).join('');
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
  if (page === 'scoreboard') { renderScoreboard(); listenForUpdates(renderScoreboard); }
  if (page === 'standings') { renderStandings(); listenForUpdates(renderStandings); }
  if (page === 'bracket') { renderBracket(); listenForUpdates(renderBracket); }
  if (page === 'rules') { renderRules(); listenForUpdates(renderRules); }
})();
