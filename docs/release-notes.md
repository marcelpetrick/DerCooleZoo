# Release notes

Each released version has a section named exactly like the version in
`package.json`. The release workflow publishes that section.

## 0.5.10

The first release of Der coole Zoo with a download: a kind, isometric zoo-building
game for children aged eight and up, in German and English.

[Play in your browser](https://marcelpetrick.github.io/DerCooleZoo/) or download
`DerCooleZoo-v0.5.10.zip`. The zip file is the complete website for a web server of
your own; browsers do not start it by opening `index.html` directly from disk.

### For players

The game plays exactly like version 0.5.0, and existing saves keep working. The 3D
engine was updated to Babylon.js 9.40.0.

### For developers

- All packages and GitHub Actions are up to date. `npm audit` reports no known
  vulnerabilities; before the update it reported 13.
- At least 99% of all lines and branches must be covered by tests, and at least 80%
  of all mutants must be detected before anything is published.
- The README shows the measured line coverage, branch coverage and mutation score.
- `ZOO_PORT` changes the port of the preview server and the browser tests.
- The plan and the vision are now in `docs/`, and all links between the documents
  are checked automatically.
- Updates that had to wait are listed in `docs/maintenance-deferrals.md`.
