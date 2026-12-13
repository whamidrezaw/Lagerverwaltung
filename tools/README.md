# tools/

Die Hilfsskripte für den laufenden Betrieb und die dokumentierten
Einrichtungsskripte aus `Edeka.lager/BETRIEB.md`.

## Hilfsskripte im Betrieb

| Skript | Zweck |
| --- | --- |
| `sicherung.sh` | nächtliche Sicherung mit Wiederherstellungsprobe (`edeka-sicherung.timer`); Zurückspielen siehe `Edeka.lager/BETRIEB.md` |
| `duckdns.sh` | hält `<name>.duckdns.org` auf der Adresse des Servers (`edeka-duckdns.timer`) |
| `extern-sicherung.sh` | verschlüsselte Kopie jeder geprüften Sicherung ins private Sicherungs-Repository (`edeka-extern.service`, nach jeder erfolgreichen Sicherung) |
| `alarm.sh` | Lebenszeichen und Fehlermeldungen an Healthchecks.io (Herzschlag, Zertifikat, nach Sicherung und Kopie) |
| `abnahme.sh` | läuft alles? Eine Prüfung über den ganzen Betrieb — liest nur, jede Zeile ✓ oder ✗ |

## Einrichtungsskripte (aus `BETRIEB.md`)

| Skript | Zweck |
| --- | --- |
| `apply-d4-zugang.sh` | HTTPS über DuckDNS, nginx und Let's Encrypt einrichten bzw. DuckDNS-Token erneuern (überschreibt vorhandenes `duckdns.sh` nicht) |
| `apply-h3-extern.sh` | Kopie außer Haus ins private Sicherungs-Repository einrichten bzw. prüfen (überschreibt vorhandenes `extern-sicherung.sh` nicht) |
| `apply-h4-abschluss.sh` | Einmaliges Aufräumen nach dem Umzug und Endabnahme (überschreibt vorhandenes `abnahme.sh` nicht) |

## Historische Migrationsskripte

Die 37 einmaligen Entwicklungs- und Patch-Skripte der Phasen A–I wurden nach
Abschluss der v2.0-Härtung aus dem Arbeitsverzeichnis entfernt, um versehentliche
Ausführungen im Betrieb auszuschließen. Sie bleiben vollständig in der
Git-Historie unter Commit `57fb6f5` archiviert.
