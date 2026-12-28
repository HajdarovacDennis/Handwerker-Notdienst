
# NOTDIENST 24 – TECHNISCHE ARCHITEKTUR UND VERÖFFENTLICHUNG

**Stand: 28. Dezember 2026 – Release-Demoprototyp**

## 1. Projektziel

Notdienst 24 ist eine digitale Plattform zur Vermittlung von Handwerker-Notdiensten. Sie übernimmt die organisatorischen Aufgaben eines automatisierten Callcenters: Anfrage entgegennehmen, passende Partner ermitteln, Angebote sammeln und den Kunden über das Ergebnis informieren.

Die zentrale Datenhaltung erfolgt in Supabase. Der Browser dient der Bedienung. Die Teilnehmer können auf unterschiedlichen Geräten arbeiten.

Es handelt sich nicht mehr um einen reinen localStorage-Prototyp.

## 2. Dateien im GitHub-Repository

Alle folgenden Webdateien müssen direkt im Hauptverzeichnis (Root) des Repositories Handwerker-Notdienst liegen. Groß- und Kleinschreibung beachten.

| Datei | Funktion |
|---|---|
| index.html | Startseite mit Leistungsübersicht und FAQ |
| Kunden.html | Gast- und Kontoanfrage, Angebotssammlung und Auswahl |
| Kundenkonto.html | Anmeldung, Demo-Bestellung, Auftragsverfolgung und Historie |
| Partner.html | Partner-Cockpit, Einsatzgebiete und Auftragshistorie |
| Verwaltung.html | Verwaltung und Partnerfreischaltung |
| Rechtliches.html | Impressum, Datenschutz, AGB, Widerruf und Kontakt |
| nd24-sw.js | Service Worker für Web-Push |
| nd24-manifest.json | Installationsinformationen der Partner-Web-App |
| nd24-icon-192.png | App-Icon |
| nd24-icon-512.png | App-Icon |
| START_HIER.txt | Projektbeschreibung |

Bestehende Dateien nicht durch ältere localStorage-Versionen ersetzen. Nur die jeweils aktuellen, zusammenpassenden Versionen verwenden.

## 3. Supabase – serverseitige Infrastruktur

Das Backend enthält die Datenbank, Partneranmeldung und Auftragslogik.

Kundenanfragen werden über die aktuelle RPC-Funktion nd24_create_customer_job_v4 angelegt. AGB-Bestätigung und Kenntnisnahme der Datenschutzhinweise werden mit Textversion und Zeitstempel gespeichert.

Die früheren öffentlichen Anfragefunktionen V1, V2 und V3 sind gesperrt. V1 und V2 bleiben für die interne Aufrufkette erhalten. Die Zugriffsrechte der geschützten Tabellen dürfen nicht geöffnet werden.

Der Push-Versand für Partner läuft über nd24-send-push, eine geschützte Warteschlange und einen automatischen Cron-Aufruf im 15-Sekunden-Takt.

Der aktuelle Versand ist auf bis zu zehn Zustellungen pro Aufruf ausgelegt.

Supabase-Änderungen werden separat über SQL Editor und Edge Functions eingespielt. HTML-Dateien allein installieren das Backend nicht.

Private Schlüssel, Worker-Secrets und Service-Role-Schlüssel gehören ausschließlich in geschützte Serverkonfigurationen, niemals ins Repository.

## 4. Veröffentlichung der Demo

1. GitHub-Repository öffnen.
2. Aktuelle Webdateien direkt im Root hochladen oder gezielt ersetzen.
3. Commit changes ausführen.
4. Settings > Pages: Deploy from a branch, Branch main, Folder /(root).
5. Erfolgreiches GitHub-Pages-Deployment abwarten.

**Demo-Website:**

https://hajdarovacdennis.github.io/Handwerker-Notdienst/

## 5. Funktionstest

1. Partnerbereich öffnen, mit einem Testbetrieb anmelden und sicherstellen, dass der Betrieb durch die Verwaltung freigeschaltet ist.
2. Gewerk, Einsatzgebiete und Notdienstkonditionen hinterlegen.
3. Partner online setzen und Push-Benachrichtigungen aktivieren.
4. Kundenbereich auf einem anderen Gerät öffnen.
5. Passendes Gewerk, PLZ, Problem und fiktive Kontaktdaten eingeben.
6. AGB und Datenschutz öffnen und schließen. Die Eingaben bleiben erhalten.
7. Beide Pflichtbestätigungen setzen und Anfrage absenden.
8. Prüfen, ob der passende Partner die Anfrage und Push-Nachricht erhält.
9. Angebot erstellen, im Kundenbereich vergleichen und auswählen.
10. Mit dem Kundenkonto der Anfrage anmelden, Konditionen prüfen, Demo-Bestellung bestätigen und Zuordnung zum Partner prüfen.
11. Auftrag bearbeiten, abschließen und in der Auftragshistorie prüfen.

## 6. Aktueller Demostand

Bereits umgesetzt:

- Zentrale, geräteübergreifende Anfrage- und Angebotsverwaltung
- Partneranmeldung und Freischaltung
- Verfügbarkeit und mehrere Einsatz-PLZ
- Ein gemeinsames 30-Minuten-Zeitfenster für Angebote und Demo-Bestätigung, ohne Verlängerung
- Angebotsauswahl durch den Kunden
- Push-Benachrichtigungen an Partner über eine Versandwarteschlange
- Serverseitige Angebotsbestätigung nur mit zugeordnetem, verifiziertem Kundenkonto und Auftragszuordnung
- AGB- und Datenschutznachweise
- Muster-Rechtstexte und vorbereitete SEO-Struktur
- Auftragshistorie und Verwaltungsfunktionen
- Simulierte Vermittlungsgebühr von 49 Euro

## 7. Geplante Zielarchitektur

Notdienst 24 soll als asynchrone, automatisierte und skalierbare Serviceplattform betrieben werden.

Geplanter Ablauf:

Kundenanfrage → Eingangsbestätigung → zentrale Warteschlange → regionale Partnerzuordnung → Push-Benachrichtigungen → Angebotssammlung → Kundenbenachrichtigung → Auftragsbestätigung.

Nächste Entwicklungsaufgaben:

- Kunden-Push bei neuen Angeboten und beim Abschluss der Suche
- Dauerhafter, sicherer Kundenzugang zu bereits abgegebenen Anfragen
- Vollständige serverseitige Ablaufsteuerung, auch bei geschlossener App
- Optimierung der Warteschlangen, Versandkapazitäten und Statusabfragen
- Angebotssammlung bis zu 15 Minuten als geplante Option
- Einsatzgebietskarte mit Radius und automatischer PLZ-Auswahl
- Belastungstests in getrennter Testumgebung
- Prüfung des Sicherheits-, Datenschutz- und Löschkonzepts

**Architekturprinzip:** Jede Anfrage muss dauerhaft gespeichert werden und einen eindeutigen Abschlussstatus erhalten: Auftrag bestätigt, nicht vermittelt oder beendet.

Der Kunde soll die App schließen können, ohne dass die Verarbeitung unterbrochen wird. Dieses Ziel erfordert noch die genannten Erweiterungen.

## 8. Hinweise zum Realbetrieb

Die Plattform befindet sich im Demobetrieb. Ausschließlich fiktive Testdaten verwenden. Es werden keine echten Zahlungen oder Notdienste vermittelt.

Die Rechtstexte enthalten ausdrücklich fiktive Anbieterinformationen.

Vor dem kommerziellen Start sind die Rechtstexte, Produktionshosting, Zahlungsanbieter, Sicherheit, Backups, Löschprozesse und tatsächliche Systemkapazität zu überprüfen.

Ein erfolgreicher Demo-Test ersetzt keinen Belastungs- oder Sicherheitstest. Die Suchmaschinenindexierung ist während der Demophase deaktiviert.

## 9. Folgeprojekt – Digitales B2B-Servicemanagement

Als eigenständige Unternehmenslösung ist eine zweite Plattform geplant. Sie nutzt die Architektur von Notdienst 24 als technische Grundlage.

**Zielgruppe:** Hersteller und Installationsunternehmen mit deutschlandweit installierten Anlagen, beispielsweise Wärmepumpen, Photovoltaik oder Heizsysteme.

**Geplanter Ablauf:**

Kunde meldet Störung per App → Zuordnung zur Anlage und zum Unternehmen → passende Servicetechniker erhalten Push → Techniker übernimmt Auftrag → Kunde erhält Statusmeldungen → Servicebericht und Anlagenhistorie.

**Geplante Funktionen:**

- Unternehmensbezogen getrennte Kunden-, Anlagen- und Mitarbeiterdaten
- Anlagenimport und individuelle QR-Codes
- Garantie- und Serviceverwaltung
- Regionale Technikerzuweisung
- Digitale Serviceberichte und Statistiken
- Unabhängige Warteschlangen und sicherer Zugriff pro Unternehmen
- Optional eigene Firmen-App mit Firmenlogo (White Label)

**Vorgeschlagenes Lizenzmodell:**

| Paket | Maximaler Anlagenbestand | Monatspreis |
|---|---:|---:|
| Starter | 500 | 149 € |
| Professional | 2.500 | 299 € |
| Business | 10.000 | 599 € |
| Enterprise | Über 10.000 | Individuell |

Abrechnung nach Anlagenbestand, nicht pro Störung. Störungsmeldungen bei gewöhnlicher Nutzung ohne zusätzliche Fallgebühr.

Das Professional-Paket entspricht bei vollständiger Auslastung rund 12 Cent pro Anlage und Monat.

Das Lizenzmodell ist noch nicht kommerziell validiert. Das B2B-Projekt ist geplant und noch nicht als eigenständige Plattform implementiert.

Zunächst wird Notdienst 24 fertiggestellt und abgesichert.
