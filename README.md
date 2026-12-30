# Paydirt roadmap

[Open the development roadmap](https://dastari.github.io/roadmap/). This site contains selected, reviewed information about the game. Links to issues and pull requests require access to the game repository.

The public site reads a reviewed data file. No login, game build or access token is needed to browse. An open page checks for changes every 15 seconds. Times reflect the last change to the public feed. A missing date, model or estimate means no reviewed value is available.

The private tracker is authoritative. A trusted publisher sends only approved fields to this repository. New entries, revised descriptions, release evidence and media need separate review. Never upload an unscreened snapshot here. The public Actions workflow has no access to the private repository.

A push to the site branch runs validation and deploys the static files through GitHub Pages. A scheduled check every 15 minutes compares the deployed revision with the branch and retries missing deployments. To check a change locally run `python3 .github/check.py`, `node --check web/roadmap.js` and `actionlint .github/workflows/pages.yml`.

Paydirt branding and artwork belong to their owners. See the bundled Barlow font licence in web/assets/fonts.
