# Minami Soft Game Starter

Minimal, zero-dependency browser game templates ready to deploy to [Minami Soft Games](https://minamisoft.com/) with `minamisoft deploy`.

Each template is plain HTML, CSS, and JavaScript with no build step, no bundler, and no external CDN assets, so it works out of the box inside Minami Soft Games' sandboxed hosting and passes all automatic upload checks.

## Templates

| Template | Section (`category`) | What's included |
| --- | --- | --- |
| [`templates/llm-story-vn/`](./templates/llm-story-vn/) | **Online games** (`online`) | Interactive AI visual novel starter wired to Minami Soft's BYOK OpenRouter bridge (`window.MinamiGames.key` + transparent `fetch`), local-dev `sessionStorage` key fallback, offline scripted preview mode, SVG portrait with 5 expressions, ADV dialogue box, quick choices + free text input, backlog (`L`), and `localStorage` save/load slots (auto-synced to My Game Space). |
| [`templates/arcade-webgame/`](./templates/arcade-webgame/) | **Arcade** (`arcade`) | Playable 1280×720 HTML5 Canvas space-dodger (*Starlight Drift*) with keyboard/mouse/touch controls, procedural Web Audio SFX, `localStorage` best score persistence, and pre-wired `window.MinamiGames.ad` interstitial (Game Over) and optional rewarded revive hooks. |

## Quickstart

Requires Node.js 18 or later.

```sh
# 1. Install the Minami Soft CLI
npm install -g minamisoft

# 2. Authenticate once in your browser
minamisoft login

# 3. Copy a template into your own project folder
cp -r templates/arcade-webgame my-game && cd my-game

# 4. Pack, validate, and publish to minamisoft.com
minamisoft deploy
```

> On Windows PowerShell, copy a template with `Copy-Item -Recurse templates\arcade-webgame my-game; Set-Location my-game`.

Want to verify packaging and metadata locally before uploading?

```sh
minamisoft deploy --dry-run
```

## Testing Locally

Serve a template folder over `localhost` with any static file server:

```sh
# From inside templates/llm-story-vn or templates/arcade-webgame
npx serve .
# or: python -m http.server 8000
```

- **LLM Story VN (`templates/llm-story-vn/`):** Works immediately in **Offline Preview Mode** without an API key. When opened outside `minamisoft.com`, a **Local Dev Key** button lets you enter an OpenRouter key (`sk-or-...`) stored only in `sessionStorage` (cleared when the tab closes) so you can test live LLM turns locally. When hosted on `minamisoft.com`, that local-dev button is hidden automatically and requests use the player's encrypted account key via the host bridge.
- **Arcade Webgame (`templates/arcade-webgame/`):** Plays immediately with arrow keys / WASD, mouse, or touch. Outside `minamisoft.com`, `window.MinamiGames` is absent so interstitial calls are clean no-ops and the optional Rewarded Revive button stays hidden automatically.

## Runtime Contract on Minami Soft Games

When hosted on `minamisoft.com`, your browser game runs on its own isolated origin inside the work page iframe. The host automatically injects `/__ms/sdk.js` before your scripts — no npm package or `<script>` tag is needed:

### 1. BYOK OpenRouter Bridge (`llm-story-vn`)

- **Automatic detection:** Calling `https://openrouter.ai/api/v1/...` or checking `window.MinamiGames?.key` lets the platform detect that your game uses OpenRouter.
- **Transparent `fetch` proxy:** Call standard `fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(...) })` **without** an `Authorization` header when `window.MinamiGames?.key` is `true`. The injected SDK intercepts requests to `https://openrouter.ai/api/v1/*` and forwards them over `postMessage` to the parent host page, which attaches the player's encrypted OpenRouter key in host memory and streams the response back.
- **Security rule:** Hosted games never see the player's raw API key and must **never** prompt players for a password, payment details, or an API key inside the hosted game UI.

### 2. Free-to-Play Browser Ads (`arcade-webgame`)

Hosted free all-ages Arcade games receive `window.MinamiGames.ad` automatically (do not embed third-party ad scripts):

- `await window.MinamiGames?.ad?.available()` — returns `{ enabled, adFree, rewarded }` (check before showing an optional rewarded button).
- `await window.MinamiGames?.ad?.interstitial({ name, beforeAd, afterAd })` — shows a natural-break ad on Game Over or between levels (enforces 60s minimum play & cooldown automatically).
- `await window.MinamiGames?.ad?.rewarded({ name, beforeAd, afterAd })` — opt-in rewarded ad; grant the revive or bonus only when `res?.rewarded === true`.

Full ad SDK guide: [https://minamisoft.com/help/ad-sdk/](https://minamisoft.com/help/ad-sdk/)

### 3. Automatic Cloud Saves & Self-Contained Assets

- **My Game Space:** Anything written to `localStorage` or `IndexedDB` is encrypted in the host page and synced across devices automatically for signed-in players who enable My Game Space.
- **Self-contained assets:** Hosted games run under a strict Content Security Policy (`default-src 'self' data: blob:`, `connect-src 'self' data: blob: https://openrouter.ai`). Bundle all HTML, CSS, JS, fonts, images, and audio inside your game folder (up to 500 MB unpacked, 1,000 files).
- **Cover image:** 1280×720 JPEG up to 600 KB (`cover.jpg` at the folder root or set via `"cover"` in `minamisoft.json`).

## Building with AI Coding Tools

See [`PROMPTS.md`](./PROMPTS.md) for copy-paste prompts tailored for **Claude Code**, **Codex**, **Cursor**, and **Antigravity** to customize either template and deploy with `minamisoft`.

## Documentation (5 Languages)

| Language | Upload with AI / CLI | Creator Program |
| --- | --- | --- |
| English | [minamisoft.com/help/upload-with-cli/](https://minamisoft.com/help/upload-with-cli/) | [minamisoft.com/creators/](https://minamisoft.com/creators/) |
| 日本語 | [minamisoft.com/ja/help/upload-with-cli/](https://minamisoft.com/ja/help/upload-with-cli/) | [minamisoft.com/ja/creators/](https://minamisoft.com/ja/creators/) |
| 繁體中文 | [minamisoft.com/zh-hant/help/upload-with-cli/](https://minamisoft.com/zh-hant/help/upload-with-cli/) | [minamisoft.com/zh-hant/creators/](https://minamisoft.com/zh-hant/creators/) |
| 简体中文 | [minamisoft.com/zh-hans/help/upload-with-cli/](https://minamisoft.com/zh-hans/help/upload-with-cli/) | [minamisoft.com/zh-hans/creators/](https://minamisoft.com/zh-hans/creators/) |
| 한국어 | [minamisoft.com/ko/help/upload-with-cli/](https://minamisoft.com/ko/help/upload-with-cli/) | [minamisoft.com/ko/creators/](https://minamisoft.com/ko/creators/) |

## License

[MIT](./LICENSE) © 2026 Minami Soft Games
