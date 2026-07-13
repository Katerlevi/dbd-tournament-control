# DBD Tournament Control

Statische Turnier-Webapp für GitHub Pages und OBS. Enthalten sind:

- Admin-Steuerung mit begrenzter Punkteingabe
- Live-Punktestand für OBS
- automatisch sortierte Live-Tabelle
- beliebig viele Teams mit automatischer Gruppenbildung
- frei wählbare Gruppengröße und eigener Termin pro Gruppe
- automatischer Hin- und Rückrunden-Spielplan mit Rollenwechsel
- global konfigurierbare Punkte, Maximalwerte, Boni und Strafen
- Teamkader mit frei eintragbaren Spielernamen
- Rundenaufstellung mit Killer-Spieler und bis zu vier Survivor-Spielern
- personenbezogener Hook-Zähler mit automatischer Punkteberechnung
- optionale Zufallsauslosung mit neuer automatischer Gruppenverteilung
- dynamischer Turnierbaum mit allen Hin- und Rückspielen
- automatische Sperre des Komplett-Kill-Bonus ab dem ersten Escape
- optionaler Live-Hinweis „erreicht von maximal möglich“
- streamtaugliche Punkteregel-Ansicht

## Lokal starten

Im Projektordner:

```powershell
python -m http.server 8080
```

Danach `http://localhost:8080/` öffnen. Für OBS die gewünschte Seite als Browserquelle eintragen, zum Beispiel `http://localhost:8080/scoreboard.html`.

## GitHub Pages

1. Alle Dateien in ein GitHub-Repository hochladen.
2. Unter **Settings → Pages** bei **Build and deployment** die Option **Deploy from a branch** wählen.
3. Branch `main` und Ordner `/ (root)` auswählen.
4. Die von GitHub angezeigte URL öffnen.

OBS-Seiten:

- `scoreboard.html` – aktueller Live-Punktestand
- `standings.html` – Live-Tabelle
- `bracket.html` – dynamischer Turnierbaum mit allen Spielen
- `rules.html` – Punkteregeln

## Wichtiger Hinweis zur Live-Synchronisierung

Die App speichert ihre Daten im Browser und synchronisiert geöffnete Tabs/Fenster desselben Browserprofils sofort. Das ist ideal, wenn Admin-Steuerung und OBS auf demselben PC laufen. Für die gemeinsame Bearbeitung über mehrere PCs wäre später eine Datenbank bzw. ein Realtime-Dienst wie Supabase oder Firebase nötig.
