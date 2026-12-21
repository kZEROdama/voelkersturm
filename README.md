# Völkersturm: Aufstieg der Imperien I

Rundenbasiertes Online-Strategiespiel für bis zu 10 Spieler pro Welt. Läuft im Browser, Server in Node.js, Daten in MySQL.

## Was die erste Version kann

- Konten (E-Mail, Passwort), Welten gründen, beitreten (öffentlich oder per Link), starten
- Normalwelt (12-h-Runden, Ende um 8:00 und 20:00 Schweizer Zeit) und Schnellwelt (5-Min-Runden)
- «Alle bereit» beendet die Runde sofort
- Weltkarte mit 175 Gebieten (Natural Earth, gemeinfrei), Nachbarn, Seewegen, Kontinenten und Gelände
- Ernte nach Losnummern (zwei Zahlen pro Runde, volle Ernte bei Treffer, sonst 30 %)
- Rathaus-Stufen I bis XII, Gebäude (Kaserne, Stadtmauer, Festung, Hafen, Stadtrechte)
- Ausbilden, Verlegen, Angreifen mit Heerführer-Limit, Kampf nach den bestätigten Regeln, Rückzugsgrenze
- Missionen (Landziel 75 %, Städtezerstörer, Kontinente, Allianzbrecher), Gleichstand nach Gebieten
- Allianzen (max. 4), Allianzpflicht mit automatischer Zuteilung, Welt- und Allianz-Chat
- Nebel des Krieges: Truppen sieht man nur in eigenen, verbündeten und benachbarten Gebieten

## Entwickeln

```bash
npm install
npm run dev        # Server auf :3000 (ohne DB im Arbeitsspeicher) und Oberfläche auf :5173
npm test           # Spielregeln und API
npm run build      # baut dist/client und dist/server.js
npm start          # startet den gebauten Server
```

Die Karte wird aus `data/world110.json` erzeugt: `npm run map`.

## Betrieb

Umgebungsvariablen siehe `.env.example`. Runden werden bei jedem Aufruf nachgerechnet; zusätzlich alle 30 Sekunden im Server und, falls eingerichtet, über einen Zeitplaner, der `/api/cron/tick?key=CRON_KEY` aufruft.

## Aufbau

- `shared/` Spielregeln (`rules.ts`), Spiel-Engine (`engine.ts`, ohne Ein-/Ausgabe), Sicht eines Spielers (`view.ts`)
- `server/` Express-API, Speicher (MySQL oder Arbeitsspeicher)
- `client/` Oberfläche (React, Vite), Karte mit d3-geo
- `tests/` Tests mit Vitest
