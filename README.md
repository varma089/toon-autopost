# Toon autopost
Makes a cartoon reel and posts it, on GitHub's free computers. No AI service and no fee.

- Times are in `.github/workflows/post.yml`. Turn all posting off with `"on": false` in `config.json`.
- To test: Actions, "Make and post", Run workflow, "test only, post nothing". The video is under "what-was-made".
- Keys go in Settings, Secrets and variables, Actions. Never put them in a file or a chat:
  `IG_TOKEN`, `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`
- `state.json` remembers what was posted. It also holds the renewed Instagram sign-in, locked with `IG_TOKEN`.
- The repository must be public, because Instagram collects each video from a public address (the `media` branch).
