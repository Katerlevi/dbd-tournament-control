(() => {
  'use strict';

  const STORAGE_KEY = 'dbd-tournament-control-v1';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('dbd-tournament-live') : null;
  const limits = { killerFirstHooks: 4, killerOtherHooks: 8, survivorGens: 5, survivorEscapes: 4 };

  const defaultBracket = [
    { id:'qf1', stage:'Viertelfinale', title:'Match 1', team1:'Team A', team2:'Team B', score1:'', score2:'' },
    { id:'qf2', stage:'Viertelfinale', title:'Match 2', team1:'Team C', team2:'Team D', score1:'', score2:'' },
    { id:'qf3', stage:'Viertelfinale', title:'Match 3', team1:'Team E', team2:'Team F', score1:'', score2:'' },
    { id:'qf4', stage:'Viertelfinale', title:'Match 4', team1:'Team G', team2:'Team H', score1:'', score2:'' },
    { id:'sf1', stage:'Halbfinale', title:'Match 5', team1:'Sieger Match 1', team2:'Sieger Match 2', score1:'', score2:'' },
    { id:'sf2', stage:'Halbfinale', title:'Match 6', team1:'Sieger Match 3', team2:'Sieger Match 4', score1:'', score2:'' },
    { id:'f1', stage:'Finale', title:'Das Finale', team1:'Sieger Match 5', team2:'Sieger Match 6', score1:'', score2:'' }
  ];

  const emptyScore = () => ({ killerFirstHooks:0, killerOtherHooks:0, killerMori:false, killerFourKill:false, killerPenalties:0, survivorGens:0, survivorEscapes:0, survivorFourEscape:false, survivorPenalties:0 });
  const freshState = () => ({ teams:[], rounds:[], current:{ roundName:'Aktuelle Runde', killerTeam:'', survivorTeam:'', score:emptyScore(), updatedAt:null }, bracket:defaultBracket });

  function loadState() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!stored) return freshState();
      return {
        ...freshState(), ...stored,
        current: { ...freshState().current, ...(stored.current || {}), score:{...emptyScore(), ...(stored.current?.score || {})} },
        bracket: Array.isArray(stored.bracket) && stored.bracket.length ? stored.bracket : defaultBracket
      };
    } catch { return freshState(); }
  }

  let state = loadState();

  function saveState(source = 'update') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    channel?.postMessage({ source, at:Date.now() });
  }

  function moneyScore(score) {
    const killer = score.killerFirstHooks * 2 + score.killerOtherHooks + (score.killerMori ? 2 : 0) + (score.killerFourKill ? 10 : 0) - score.killerPenalties * 5;
    const survivor = score.survivorGens * 2 + score.survivorEscapes * 2 + (score.survivorEscapes === 4 ? 10 : 0) - score.survivorPenalties * 5;
    return { killer, survivor };
  }

  const byId = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const formatTime = iso => iso ? new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(iso)) : 'Noch nicht aktualisiert';

  function listenForUpdates(render) {
    window.addEventListener('storage', e => { if (e.key === STORAGE_KEY) { state = loadState(); render(); } });
    if (channel) channel.onmessage = () => { state = loadState(); render(); };
  }

  function initAdmin() {
    const scoreInputs = state.current.score;
    const teamForm = byId('teamForm');
    const teamName = byId('teamName');

    function message(text, type='') {
      const node = byId('scoreMessage'); node.textContent = text; node.className = `form-message ${type}`;
    }

    function renderTeams() {
      byId('teamList').innerHTML = state.teams.length ? state.teams.map((team,i) => `<div class="team-item"><span>${esc(team)}</span><button class="icon-btn" type="button" data-remove-team="${i}" aria-label="${esc(team)} löschen">Löschen</button></div>`).join('') : '<div class="empty-state">Noch keine Teams angelegt.</div>';
      const options = '<option value="">Team wählen …</option>' + state.teams.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
      ['killerTeam','survivorTeam'].forEach(id => { const el=byId(id); const old=state.current[id]; el.innerHTML=options; el.value=state.teams.includes(old)?old:''; });
      renderEntryNames();
    }

    function renderEntryNames() {
      byId('killerEntryName').textContent = state.current.killerTeam || 'Nicht gewählt';
      byId('survivorEntryName').textContent = state.current.survivorTeam || 'Nicht gewählt';
    }

    function syncForm() {
      byId('roundName').value = state.current.roundName || '';
      renderTeams();
      Object.keys(limits).forEach(key => { byId(`${key}Value`).textContent = scoreInputs[key]; });
      byId('killerMori').checked = scoreInputs.killerMori;
      byId('killerFourKill').checked = scoreInputs.killerFourKill;
      byId('survivorFourEscape').checked = scoreInputs.survivorEscapes === 4;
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
        const key=btn.dataset.step, delta=Number(btn.dataset.delta);
        btn.disabled = delta < 0 ? scoreInputs[key] <= 0 : scoreInputs[key] >= limits[key];
      });
    }

    function captureMeta() {
      state.current.roundName = byId('roundName').value.trim() || 'Aktuelle Runde';
      state.current.killerTeam = byId('killerTeam').value;
      state.current.survivorTeam = byId('survivorTeam').value;
    }

    function publish(showMessage=true) {
      captureMeta(); state.current.updatedAt = new Date().toISOString(); saveState('live-score'); renderEntryNames();
      byId('syncStatus').textContent = `Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
      if (showMessage) message('Live-Punktestand wurde aktualisiert.', 'success');
    }

    teamForm.addEventListener('submit', e => {
      e.preventDefault(); const name=teamName.value.trim(); if (!name) return;
      if (state.teams.some(t => t.toLowerCase() === name.toLowerCase())) { message('Dieses Team existiert bereits.', 'error'); return; }
      state.teams.push(name); saveState('teams'); teamName.value=''; renderTeams(); renderStandingsHistory();
    });
    byId('teamList').addEventListener('click', e => {
      const btn=e.target.closest('[data-remove-team]'); if (!btn) return;
      const removed=state.teams.splice(Number(btn.dataset.removeTeam),1)[0];
      if(state.current.killerTeam===removed)state.current.killerTeam=''; if(state.current.survivorTeam===removed)state.current.survivorTeam=''; saveState('teams'); renderTeams();
    });
    ['killerTeam','survivorTeam'].forEach(id => byId(id).addEventListener('change', () => { captureMeta(); saveState('match-meta'); renderEntryNames(); }));
    byId('roundName').addEventListener('input', () => { captureMeta(); saveState('match-meta'); });
    document.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => {
      const key=btn.dataset.step; scoreInputs[key]=Math.max(0,Math.min(limits[key],scoreInputs[key]+Number(btn.dataset.delta))); byId(`${key}Value`).textContent=scoreInputs[key]; renderScore(); publish(false);
    }));
    ['killerMori','killerFourKill'].forEach(id => byId(id).addEventListener('change', e => { scoreInputs[id]=e.target.checked; renderScore(); publish(false); }));
    ['killerPenalties','survivorPenalties'].forEach(id => byId(id).addEventListener('input', e => { scoreInputs[id]=Math.max(0,Math.min(20,Number(e.target.value)||0)); renderScore(); publish(false); }));
    byId('publishLive').addEventListener('click', () => publish(true));
    byId('resetScore').addEventListener('click', () => {
      Object.assign(scoreInputs,emptyScore()); syncForm(); publish(false); message('Punkteeingabe wurde zurückgesetzt.','success');
    });
    byId('finishRound').addEventListener('click', () => {
      captureMeta();
      if (!state.current.killerTeam || !state.current.survivorTeam) { message('Bitte Killer- und Survivor-Team auswählen.','error'); return; }
      if (state.current.killerTeam === state.current.survivorTeam) { message('Ein Team kann nicht beide Seiten derselben Runde spielen.','error'); return; }
      const totals=moneyScore(scoreInputs);
      state.current.updatedAt=new Date().toISOString();
      state.rounds.push({ id:`round-${Date.now()}`, roundName:state.current.roundName, killerTeam:state.current.killerTeam, survivorTeam:state.current.survivorTeam, killerPoints:totals.killer, survivorPoints:totals.survivor, score:{...scoreInputs}, finishedAt:state.current.updatedAt });
      saveState('round-finished'); renderStandingsHistory(); message('Runde gewertet – die Live-Tabelle ist aktualisiert.','success');
    });
    byId('roundHistory').addEventListener('click', e => { const btn=e.target.closest('[data-remove-round]'); if(!btn)return; state.rounds=state.rounds.filter(r=>r.id!==btn.dataset.removeRound); saveState('rounds'); renderStandingsHistory(); });
    byId('clearRounds').addEventListener('click', () => { if(!state.rounds.length || !confirm('Wirklich alle gewerteten Runden löschen?'))return; state.rounds=[]; saveState('rounds'); renderStandingsHistory(); });

    function renderStandingsHistory() {
      byId('roundHistory').innerHTML = state.rounds.length ? [...state.rounds].reverse().map(r => `<tr><td>${esc(r.roundName)}</td><td>${esc(r.killerTeam)}</td><td class="points">${r.killerPoints}</td><td>${esc(r.survivorTeam)}</td><td class="points">${r.survivorPoints}</td><td><button type="button" class="icon-btn" data-remove-round="${esc(r.id)}">Löschen</button></td></tr>`).join('') : '<tr><td colspan="6" class="empty-state">Noch keine Runde abgeschlossen.</td></tr>';
    }

    function renderBracketEditor() {
      byId('bracketEditor').innerHTML=state.bracket.map((m,i)=>`<article class="bracket-edit-card" data-bracket-index="${i}"><h3>${esc(m.stage)} · ${esc(m.title)}</h3><label>Match-Titel<input data-field="title" maxlength="30" value="${esc(m.title)}"></label><label>Team oben<input data-field="team1" maxlength="32" value="${esc(m.team1)}"></label><label>Team unten<input data-field="team2" maxlength="32" value="${esc(m.team2)}"></label><div class="score-pair"><label>Punkte oben<input data-field="score1" maxlength="5" value="${esc(m.score1)}"></label><label>Punkte unten<input data-field="score2" maxlength="5" value="${esc(m.score2)}"></label></div></article>`).join('');
    }
    byId('bracketEditor').addEventListener('input',e=>{const input=e.target.closest('[data-field]');if(!input)return;const card=input.closest('[data-bracket-index]');state.bracket[Number(card.dataset.bracketIndex)][input.dataset.field]=input.value;saveState('bracket');});
    syncForm(); renderStandingsHistory(); renderBracketEditor();
    if(state.current.updatedAt)byId('syncStatus').textContent=`Zuletzt live aktualisiert: ${formatTime(state.current.updatedAt)}`;
  }

  function renderScoreboard() {
    const c=state.current,s=c.score,totals=moneyScore(s);
    byId('liveRoundName').textContent=c.roundName||'Aktuelle Runde'; byId('liveKillerName').textContent=c.killerTeam||'Killer-Team'; byId('liveSurvivorName').textContent=c.survivorTeam||'Survivor-Team';
    byId('liveKillerScore').textContent=totals.killer; byId('liveSurvivorScore').textContent=totals.survivor;
    byId('liveKillerBreakdown').innerHTML=[`${s.killerFirstHooks} erste Hooks`,`${s.killerOtherHooks} weitere Hooks`,s.killerMori?'Mori +2':'',s.killerFourKill?'4K +10':'',s.killerPenalties?`${s.killerPenalties} Strafe(n)`:'' ].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('');
    byId('liveSurvivorBreakdown').innerHTML=[`${s.survivorGens} Generatoren`,`${s.survivorEscapes} Escapes`,s.survivorEscapes===4?'4er Escape +10':'',s.survivorPenalties?`${s.survivorPenalties} Strafe(n)`:'' ].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('');
    byId('liveTimestamp').textContent=c.updatedAt?`Update ${formatTime(c.updatedAt)}`:'Warte auf Wertung …';
  }

  function calculateStandings() {
    const map=new Map(state.teams.map(t=>[t,{team:t,rounds:0,points:0}]));
    state.rounds.forEach(r=>{[[r.killerTeam,r.killerPoints],[r.survivorTeam,r.survivorPoints]].forEach(([team,points])=>{if(!map.has(team))map.set(team,{team,rounds:0,points:0});const row=map.get(team);row.rounds++;row.points+=Number(points)||0;});});
    return [...map.values()].sort((a,b)=>b.points-a.points||b.rounds-a.rounds||a.team.localeCompare(b.team,'de'));
  }
  function renderStandings() {
    const rows=calculateStandings(); byId('standingsRows').innerHTML=rows.length?rows.map((r,i)=>`<div class="standing-row ${i===0?'top':''}"><span>${String(i+1).padStart(2,'0')}</span><span class="standing-team"><i></i>${esc(r.team)}</span><span>${r.rounds}</span><span>${r.points}</span></div>`).join(''):'<div class="empty-state">Noch keine Teams oder Wertungen vorhanden.</div>';
    const last=state.rounds.at(-1)?.finishedAt; byId('standingsTimestamp').textContent=last?`Letzte Wertung ${formatTime(last)}`:'Noch keine Wertung';
  }

  function renderBracket() {
    const stages=['Viertelfinale','Halbfinale','Finale'];
    byId('bracketView').innerHTML=stages.map(stage=>`<section class="bracket-column"><h2>${stage}</h2>${state.bracket.filter(m=>m.stage===stage).map(m=>{const n1=Number(m.score1),n2=Number(m.score2),has1=m.score1!==''&&m.score2!==''&&n1>n2,has2=m.score1!==''&&m.score2!==''&&n2>n1;return `<article class="match-card"><div class="match-title"><span>${esc(m.title)}</span><span>${m.score1!==''||m.score2!==''?'Gespielt':'Ausstehend'}</span></div><div class="match-team ${has1?'winner':''} ${m.team1.toLowerCase().startsWith('sieger')?'placeholder':''}"><span>${esc(m.team1)||'—'}</span><span>${esc(m.score1)}</span></div><div class="match-team ${has2?'winner':''} ${m.team2.toLowerCase().startsWith('sieger')?'placeholder':''}"><span>${esc(m.team2)||'—'}</span><span>${esc(m.score2)}</span></div></article>`}).join('')}</section>`).join('');
  }

  const page=document.body.dataset.page;
  if(page==='admin')initAdmin();
  if(page==='scoreboard'){renderScoreboard();listenForUpdates(renderScoreboard)}
  if(page==='standings'){renderStandings();listenForUpdates(renderStandings)}
  if(page==='bracket'){renderBracket();listenForUpdates(renderBracket)}
})();
