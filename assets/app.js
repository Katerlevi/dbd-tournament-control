(() => {
  'use strict';

  const STORAGE_KEY = 'dbd-tournament-control-v1';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('dbd-tournament-live') : null;
  const limits = { killerFirstHooks: 4, killerOtherHooks: 8, survivorGens: 5, survivorEscapes: 4 };
  const pairs = [[0, 1], [1, 2], [2, 0]];

  const emptyScore = () => ({
    killerFirstHooks: 0, killerOtherHooks: 0, killerMori: false,
    killerFourKill: false, killerPenalties: 0, survivorGens: 0,
    survivorEscapes: 0, survivorFourEscape: false, survivorPenalties: 0
  });

  const freshState = () => ({
    teams: [], groups: { A: [], B: [] }, rounds: [],
    current: {
      fixtureId: '', roundName: 'Aktuelle Runde', killerTeam: '',
      survivorTeam: '', score: emptyScore(), updatedAt: null
    }
  });

  function loadState() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!stored) return freshState();
      const teams = Array.isArray(stored.teams) ? stored.teams : [];
      const fallbackGroups = { A: teams.slice(0, 3), B: teams.slice(3, 6) };
      const groups = stored.groups || fallbackGroups;
      return {
        ...freshState(), ...stored, teams,
        groups: {
          A: (groups.A || []).filter(t => teams.includes(t)).slice(0, 3),
          B: (groups.B || []).filter(t => teams.includes(t)).slice(0, 3)
        },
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

  function moneyScore(score) {
    return {
      killer: score.killerFirstHooks * 2 + score.killerOtherHooks
        + (score.killerMori ? 2 : 0) + (score.killerFourKill ? 10 : 0)
        - score.killerPenalties * 5,
      survivor: score.survivorGens * 2 + score.survivorEscapes * 2
        + (score.survivorEscapes === 4 ? 10 : 0) - score.survivorPenalties * 5
    };
  }

  function teamGroup(team) {
    if (state.groups.A.includes(team)) return 'A';
    if (state.groups.B.includes(team)) return 'B';
    return '';
  }

  function fixtureKey(group, leg, killer, survivor) {
    const matchup = [killer, survivor].sort((a, b) => a.localeCompare(b, 'de'))
      .map(encodeURIComponent).join('__');
    return `${group}-${leg}-${matchup}`;
  }

  function buildSchedule(group) {
    const teams = state.groups[group] || [];
    if (teams.length !== 3) return [];
    const fixtures = [];
    ['Hinrunde', 'Rückrunde'].forEach((legName, legIndex) => {
      pairs.forEach(([a, b], pairIndex) => {
        const killer = legIndex === 0 ? teams[a] : teams[b];
        const survivor = legIndex === 0 ? teams[b] : teams[a];
        const leg = legIndex === 0 ? 'hin' : 'rueck';
        fixtures.push({
          id: fixtureKey(group, leg, killer, survivor), group, leg,
          legName, matchNumber: pairIndex + 1,
          label: `Gruppe ${group} · Spiel ${pairIndex + 1} · ${legName}`,
          killerTeam: killer, survivorTeam: survivor
        });
      });
    });
    return fixtures;
  }

  function allFixtures() { return [...buildSchedule('A'), ...buildSchedule('B')]; }
  function completedRound(fixtureId) { return state.rounds.find(r => r.fixtureId === fixtureId); }

  function initAdmin() {
    const scoreInputs = state.current.score;
    const teamForm = byId('teamForm');
    const teamName = byId('teamName');

    function message(text, type = '') {
      const node = byId('scoreMessage');
      node.textContent = text;
      node.className = `form-message ${type}`;
    }

    function renderTeams() {
      byId('teamList').innerHTML = state.teams.length ? state.teams.map((team, i) => {
        const group = teamGroup(team);
        const locked = state.rounds.some(r => r.killerTeam === team || r.survivorTeam === team);
        return `<div class="team-item group-team-item"><span>${esc(team)}</span>
          <label>Gruppe<select data-team-group="${i}" ${locked ? 'disabled title="Gewertete Runden zuerst löschen"' : ''}>
            <option value="" ${!group ? 'selected' : ''}>Nicht zugeteilt</option>
            <option value="A" ${group === 'A' ? 'selected' : ''}>Gruppe A</option>
            <option value="B" ${group === 'B' ? 'selected' : ''}>Gruppe B</option>
          </select></label>
          <button class="icon-btn" type="button" data-remove-team="${i}">Löschen</button></div>`;
      }).join('') : '<div class="empty-state">Noch keine Teams angelegt.</div>';
      renderTeamSelectors();
    }

    function renderTeamSelectors() {
      const options = '<option value="">Team wählen …</option>'
        + state.teams.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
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
      const fixture = allFixtures().find(f => f.id === fixtureId);
      if (!fixture) return;
      state.current.fixtureId = fixture.id;
      state.current.roundName = fixture.label;
      state.current.killerTeam = fixture.killerTeam;
      state.current.survivorTeam = fixture.survivorTeam;
      if (reset) Object.assign(scoreInputs, emptyScore());
      saveState('fixture-selected');
      syncForm(); renderGroupAdmin();
      message(`${fixture.label} ist jetzt die aktuelle Runde.`, 'success');
    }

    function renderFixtureOptions() {
      const fixtures = allFixtures();
      const currentExists = fixtures.some(f => f.id === state.current.fixtureId);
      if (!currentExists) {
        const next = fixtures.find(f => !completedRound(f.id));
        if (next) {
          state.current.fixtureId = next.id;
          state.current.roundName = next.label;
          state.current.killerTeam = next.killerTeam;
          state.current.survivorTeam = next.survivorTeam;
        } else {
          state.current.fixtureId = ''; state.current.killerTeam = ''; state.current.survivorTeam = '';
        }
      }
      const select = byId('fixtureSelect');
      select.innerHTML = fixtures.length
        ? fixtures.map(f => {
            const done = completedRound(f.id);
            const current = f.id === state.current.fixtureId;
            return `<option value="${esc(f.id)}" ${current ? 'selected' : ''} ${done && !current ? 'disabled' : ''}>${done ? '✓ ' : ''}${esc(f.label)} · ${esc(f.killerTeam)} (K) vs ${esc(f.survivorTeam)} (S)</option>`;
          }).join('')
        : '<option value="">Je Gruppe genau 3 Teams zuweisen …</option>';
      select.disabled = !fixtures.length;
      byId('roundName').value = state.current.roundName || '';
      renderTeamSelectors();
    }

    function syncForm() {
      renderTeams(); renderFixtureOptions();
      Object.keys(limits).forEach(key => { byId(`${key}Value`).textContent = scoreInputs[key]; });
      byId('killerMori').checked = scoreInputs.killerMori;
      byId('killerFourKill').checked = scoreInputs.killerFourKill;
      byId('killerPenalties').value = scoreInputs.killerPenalties;
      byId('survivorPenalties').value = scoreInputs.survivorPenalties;
      renderScore();
    }

    function renderScore() {
      scoreInputs.survivorFourEscape = scoreInputs.survivorEscapes === 4;
      const totals = moneyScore(scoreInputs);
      byId('killerTotal').textContent = totals.killer;
      byId('survivorTotal').textContent = totals.survivor;
      byId('killerFirstHooksPoints').textContent = `${scoreInputs.killerFirstHooks * 2} P`;
      byId('killerOtherHooksPoints').textContent = `${scoreInputs.killerOtherHooks} P`;
      byId('survivorGensPoints').textContent = `${scoreInputs.survivorGens * 2} P`;
      byId('survivorEscapesPoints').textContent = `${scoreInputs.survivorEscapes * 2} P`;
      byId('survivorFourEscape').checked = scoreInputs.survivorFourEscape;
      document.querySelectorAll('[data-step]').forEach(btn => {
        const key = btn.dataset.step, delta = Number(btn.dataset.delta);
        btn.disabled = delta < 0 ? scoreInputs[key] <= 0 : scoreInputs[key] >= limits[key];
      });
    }

    function publish(showMessage = true) {
      state.current.updatedAt = new Date().toISOString();
      saveState('live-score'); renderEntryNames();
      byId('syncStatus').textContent = `Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
      if (showMessage) message('Live-Punktestand wurde aktualisiert.', 'success');
    }

    teamForm.addEventListener('submit', e => {
      e.preventDefault();
      const name = teamName.value.trim();
      if (!name) return;
      if (state.teams.length >= 6) { message('Das Format ist auf genau 6 Teams begrenzt.', 'error'); return; }
      if (state.teams.some(t => t.toLowerCase() === name.toLowerCase())) { message('Dieses Team existiert bereits.', 'error'); return; }
      state.teams.push(name);
      const openGroup = state.groups.A.length < 3 ? 'A' : state.groups.B.length < 3 ? 'B' : '';
      if (openGroup) state.groups[openGroup].push(name);
      saveState('teams'); teamName.value = '';
      syncForm(); renderGroupAdmin(); renderStandingsHistory();
    });

    byId('teamList').addEventListener('change', e => {
      const select = e.target.closest('[data-team-group]'); if (!select) return;
      const team = state.teams[Number(select.dataset.teamGroup)];
      const target = select.value;
      const old = teamGroup(team);
      if (target && state.groups[target].length >= 3 && old !== target) {
        select.value = old; message(`Gruppe ${target} hat bereits 3 Teams.`, 'error'); return;
      }
      state.groups.A = state.groups.A.filter(t => t !== team);
      state.groups.B = state.groups.B.filter(t => t !== team);
      if (target) state.groups[target].push(team);
      state.current.fixtureId = '';
      Object.assign(scoreInputs, emptyScore());
      saveState('groups'); syncForm(); renderGroupAdmin();
    });

    byId('teamList').addEventListener('click', e => {
      const btn = e.target.closest('[data-remove-team]'); if (!btn) return;
      const team = state.teams[Number(btn.dataset.removeTeam)];
      if (state.rounds.some(r => r.killerTeam === team || r.survivorTeam === team)) {
        message('Für dieses Team existieren Wertungen. Bitte diese zuerst löschen.', 'error'); return;
      }
      state.teams = state.teams.filter(t => t !== team);
      state.groups.A = state.groups.A.filter(t => t !== team);
      state.groups.B = state.groups.B.filter(t => t !== team);
      state.current.fixtureId = '';
      saveState('teams'); syncForm(); renderGroupAdmin();
    });

    byId('fixtureSelect').addEventListener('change', e => selectFixture(e.target.value, true));
    document.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => {
      const key = btn.dataset.step;
      scoreInputs[key] = Math.max(0, Math.min(limits[key], scoreInputs[key] + Number(btn.dataset.delta)));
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
      Object.assign(scoreInputs, emptyScore()); syncForm(); publish(false);
      message('Punkteeingabe wurde zurückgesetzt.', 'success');
    });
    byId('finishRound').addEventListener('click', () => {
      const fixture = allFixtures().find(f => f.id === state.current.fixtureId);
      if (!fixture) { message('Bitte zuerst beide Gruppen mit je 3 Teams vollständig besetzen.', 'error'); return; }
      if (completedRound(fixture.id)) { message('Dieses Spiel wurde bereits gewertet.', 'error'); return; }
      const totals = moneyScore(scoreInputs);
      state.current.updatedAt = new Date().toISOString();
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
      byId('roundHistory').innerHTML = state.rounds.length ? [...state.rounds].reverse().map(r =>
        `<tr><td>${esc(r.roundName)}</td><td>${esc(r.killerTeam)}</td><td class="points">${r.killerPoints}</td><td>${esc(r.survivorTeam)}</td><td class="points">${r.survivorPoints}</td><td><button type="button" class="icon-btn" data-remove-round="${esc(r.id)}">Löschen</button></td></tr>`
      ).join('') : '<tr><td colspan="6" class="empty-state">Noch kein Spiel abgeschlossen.</td></tr>';
    }

    function renderGroupAdmin() {
      byId('bracketEditor').innerHTML = ['A', 'B'].map(group => {
        const teams = state.groups[group];
        const fixtures = buildSchedule(group);
        return `<section class="group-admin-column"><h3>Gruppe ${group} <small>${teams.length}/3 Teams</small></h3>
          <div class="group-slots">${[0, 1, 2].map(i => `<span>${esc(teams[i] || `Team ${i + 1} fehlt`)}</span>`).join('')}</div>
          <div class="admin-fixtures">${fixtures.length ? fixtures.map(f => {
            const result = completedRound(f.id);
            return `<article class="admin-fixture ${result ? 'done' : ''}"><div><small>${esc(f.legName)} · Spiel ${f.matchNumber}</small><b>${esc(f.killerTeam)} <i>K</i> vs ${esc(f.survivorTeam)} <i>S</i></b></div>${result ? `<strong>${result.killerPoints}:${result.survivorPoints}</strong>` : `<button type="button" class="text-btn" data-use-fixture="${esc(f.id)}">Auswählen</button>`}</article>`;
          }).join('') : '<p class="empty-state">Für den Spielplan fehlen Teams.</p>'}</div></section>`;
      }).join('');
    }
    byId('bracketEditor').addEventListener('click', e => {
      const btn = e.target.closest('[data-use-fixture]'); if (btn) selectFixture(btn.dataset.useFixture, true);
    });

    syncForm(); renderStandingsHistory(); renderGroupAdmin();
    if (state.current.updatedAt) byId('syncStatus').textContent = `Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
  }

  function renderScoreboard() {
    const c = state.current, s = c.score, totals = moneyScore(s);
    byId('liveRoundName').textContent = c.roundName || 'Aktuelle Runde';
    byId('liveKillerName').textContent = c.killerTeam || 'Killer-Team';
    byId('liveSurvivorName').textContent = c.survivorTeam || 'Survivor-Team';
    byId('liveKillerScore').textContent = totals.killer;
    byId('liveSurvivorScore').textContent = totals.survivor;
    byId('liveKillerBreakdown').innerHTML = [
      `${s.killerFirstHooks} erste Hooks`, `${s.killerOtherHooks} weitere Hooks`,
      s.killerMori ? 'Mori +2' : '', s.killerFourKill ? '4K +10' : '',
      s.killerPenalties ? `${s.killerPenalties} Strafe(n)` : ''
    ].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
    byId('liveSurvivorBreakdown').innerHTML = [
      `${s.survivorGens} Generatoren`, `${s.survivorEscapes} Escapes`,
      s.survivorEscapes === 4 ? '4er Escape +10' : '',
      s.survivorPenalties ? `${s.survivorPenalties} Strafe(n)` : ''
    ].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
    byId('liveTimestamp').textContent = c.updatedAt ? `Update ${formatTime(c.updatedAt)}` : 'Warte auf Wertung …';
  }

  function calculateStandings(group) {
    const teams = state.groups[group] || [];
    const map = new Map(teams.map(t => [t, { team: t, rounds: 0, points: 0 }]));
    state.rounds.filter(r => r.group === group || (!r.group && teams.includes(r.killerTeam) && teams.includes(r.survivorTeam))).forEach(r => {
      [[r.killerTeam, r.killerPoints], [r.survivorTeam, r.survivorPoints]].forEach(([team, points]) => {
        if (!map.has(team)) return;
        const row = map.get(team); row.rounds++; row.points += Number(points) || 0;
      });
    });
    return [...map.values()].sort((a, b) => b.points - a.points || b.rounds - a.rounds || a.team.localeCompare(b.team, 'de'));
  }

  function renderStandings() {
    ['A', 'B'].forEach(group => {
      const rows = calculateStandings(group);
      byId(`standingsRows${group}`).innerHTML = rows.length ? rows.map((r, i) =>
        `<div class="standing-row ${i === 0 ? 'top' : ''}"><span>${String(i + 1).padStart(2, '0')}</span><span class="standing-team"><i></i>${esc(r.team)}</span><span>${r.rounds}/4</span><span>${r.points}</span></div>`
      ).join('') : '<div class="empty-state">Noch keine Teams zugewiesen.</div>';
    });
    const last = state.rounds.at(-1)?.finishedAt;
    byId('standingsTimestamp').textContent = last ? `Letzte Wertung ${formatTime(last)}` : 'Noch keine Wertung';
  }

  function renderBracket() {
    byId('bracketView').innerHTML = ['A', 'B'].map(group => {
      const fixtures = buildSchedule(group);
      const teams = state.groups[group];
      return `<section class="schedule-group"><header><div><p>Gruppe</p><h2>${group}</h2></div><span>${teams.length}/3 Teams</span></header>
        <div class="schedule-team-strip">${[0, 1, 2].map(i => `<span>${esc(teams[i] || 'Offen')}</span>`).join('')}</div>
        <div class="schedule-legs"><div><h3>Hinrunde</h3>${renderFixtureLeg(fixtures.filter(f => f.leg === 'hin'))}</div><div><h3>Rückrunde · Rollenwechsel</h3>${renderFixtureLeg(fixtures.filter(f => f.leg === 'rueck'))}</div></div>
      </section>`;
    }).join('');
  }

  function renderFixtureLeg(fixtures) {
    if (!fixtures.length) return '<div class="empty-state">Spielplan folgt nach Teamzuweisung.</div>';
    return fixtures.map(f => {
      const result = completedRound(f.id);
      return `<article class="fixture-card ${result ? 'played' : ''}"><div class="fixture-meta"><span>Spiel ${f.matchNumber}</span><strong>${result ? 'Gespielt' : 'Ausstehend'}</strong></div>
        <div class="fixture-team killer-role"><small>Killer</small><b>${esc(f.killerTeam)}</b><span>${result ? result.killerPoints : '—'}</span></div>
        <div class="fixture-team survivor-role"><small>Survivor</small><b>${esc(f.survivorTeam)}</b><span>${result ? result.survivorPoints : '—'}</span></div></article>`;
    }).join('');
  }

  const page = document.body.dataset.page;
  if (page === 'admin') initAdmin();
  if (page === 'scoreboard') { renderScoreboard(); listenForUpdates(renderScoreboard); }
  if (page === 'standings') { renderStandings(); listenForUpdates(renderStandings); }
  if (page === 'bracket') { renderBracket(); listenForUpdates(renderBracket); }
})();
