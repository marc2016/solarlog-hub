# Mitarbeit

Jede Änderung geht denselben Weg:

1. **Issue:** Jede Anforderung wird als [GitHub-Issue](https://github.com/marc2016/solarlog-hub/issues) erfasst,
   auch wenn sie erst später umgesetzt wird.
2. **Spezifikation:** Wird ein Issue angegangen, entsteht zuerst eine Änderung mit
   [OpenSpec](https://github.com/Fission-AI/OpenSpec) unter `openspec/changes/<name>/`: Vorschlag, Spezifikation,
   Entwurf und Aufgaben. Der Vorschlag nennt das Issue.
3. **Umsetzung:** Code und Tests folgen der Spezifikation. Erledigte Aufgaben werden abgehakt.
4. **Archivieren:** `openspec archive <name>` übernimmt die Spezifikation nach `openspec/specs/`. Das gehört in
   denselben Pull Request, damit `openspec/specs/` immer den Stand von `main` beschreibt.
5. **Pull Request:** Ein Pull Request pro Issue, mit `Closes #<Nummer>`. Sind die Prüfungen grün, wird er
   gemergt, und das Issue schließt sich.

Nach dem Merge veröffentlicht GitHub Actions das Image `ghcr.io/marc2016/solarlog-hub:latest`. Ein Tag wie
`v1.2.3` veröffentlicht zusätzlich die Version `1.2.3`.

```bash
npm install -g @fission-ai/openspec
openspec list                    # laufende Änderungen
openspec validate --all --strict
```

Oberfläche, Anleitungen und Issues sind auf Deutsch, Code, Spezifikationen und Protokolle auf Englisch.
