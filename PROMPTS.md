# Prompts for AI Coding Tools

Copy and paste these prompts into **Claude Code**, **Codex**, **Cursor**, or **Antigravity** while inside a copied template folder to customize your game and ship it with `minamisoft deploy`.

---

## 1. Deploy Any Template to Minami Soft Games

This is the One-Prompt Deploy prompt of Minami Soft Games, the same text as on [minamisoft.com/creators/](https://minamisoft.com/creators/#deploy) and in the Creator Studio's "Upload with AI":

```text
Deploy this game to Minami Soft Games (https://minamisoft.com) with the minamisoft CLI.

1. Install: `npm install -g minamisoft` (Node.js 18 or later).
2. Authenticate: `minamisoft whoami`. If not logged in, run `minamisoft login` and wait for me to click Allow in the browser.
3. Configure: if minamisoft.json is missing, run `minamisoft init`. Set "title", "description" (what the game is and how to play it) and "path" (the build output directory with index.html; build first if needed).
4. Cover: set "cover" (JPEG, 1280×720, max 600 KB; a list of up to 6 is shown in turn on hover) and "preview" (a gameplay clip played on hover without sound: MP4 or WebM, up to 12 seconds, 15 MB and 1920×1080). If the project has none, make them: run the game in a headless browser at 1280×720, play it, and save a screenshot of gameplay and about 8 seconds of play as the clip. Keep capture tools out of the folder you upload. If you cannot make them, continue without.
5. Deploy: `minamisoft deploy --json`. Return the "url" and, to put the game on another site, the "embedHtml" code; on error, show the "message" and stop.
```

---

## 2. Customize the LLM Visual Novel Starter (`templates/llm-story-vn/`)

### A. Change the Setting, Character, and Tone

```text
Customize this Minami Soft LLM visual novel starter (`index.html`, `style.css`, `game.js`, `minamisoft.json`) into a new interactive story:

- Title: [YOUR TITLE]
- Setting: [e.g., A quiet midnight observatory / A sunlit coastal train / A fantasy alchemy shop]
- Character: [Name, personality, speech style, relationship to the player]
- Language: [en / ja / zh-hans / zh-hant / ko]
- OpenRouter model: keep `STORY_CONFIG.model` configurable (default `google/gemini-2.5-flash`).

Keep all platform constraints intact:
1. Zero external URLs or CDN scripts/fonts (strict CSP: self, data:, blob:, and https://openrouter.ai only).
2. Keep the Minami Soft BYOK bridge intact: when `window.MinamiGames?.key` is true, call `fetch('https://openrouter.ai/api/v1/chat/completions', ...)` WITHOUT an Authorization header, and NEVER display an API key input when `typeof window.MinamiGames !== 'undefined'`.
3. Keep the local-dev `sessionStorage` key modal (shown only when `typeof window.MinamiGames === 'undefined'`) and offline scripted preview mode working.
4. Update `<title>`, `<meta name="description">`, `<html lang>`, and `minamisoft.json` (`title`, `description`, `language`, valid `online` tags).
5. Run `node --check game.js` and `minamisoft deploy --dry-run` to confirm everything validates.
```

### B. Add More Expressions, Scenes, or Relationship Meter

```text
Extend `templates/llm-story-vn/` with:
1. A scene/location switcher (`scene` field in the JSON response from OpenRouter) that updates the CSS/SVG background mood cleanly.
2. An affinity / trust indicator persisted inside the existing `localStorage` save object so it syncs automatically with My Game Space.
3. A subtle toggleable Web Audio ambient soundbed (e.g., soft rain) with zero external audio files.

Keep zero external dependencies and verify with `node --check game.js` and `minamisoft deploy --dry-run`.
```

---

## 3. Customize the HTML5 Arcade Starter (`templates/arcade-webgame/`)

### A. Reskin or Build a New Arcade Mechanic

```text
Turn this Minami Soft HTML5 Canvas arcade starter (`index.html`, `game.js`, `minamisoft.json`) into [YOUR GAME CONCEPT, e.g., a neon brick-breaker / endless rooftop runner / twin-stick arena survivor]:

Requirements:
1. Keep the 1280x720 `<canvas>` logical resolution with responsive viewport scaling and `touch-action: none`.
2. Support keyboard, mouse, and touch controls cleanly.
3. Keep zero external URLs or third-party scripts (all visuals on Canvas/SVG, all SFX via procedural Web Audio).
4. Persist best score and settings in `localStorage` so My Game Space cloud saves work automatically.
5. Keep the exact `window.MinamiGames.ad` hooks:
   - On Game Over, call `await window.MinamiGames?.ad?.interstitial({ name: 'game_over', beforeAd, afterAd })`.
   - Before rendering the optional Revive / Bonus button, check `await window.MinamiGames?.ad?.available()` and only show the button when `enabled && rewarded` is true (hide locally when `window.MinamiGames` is undefined).
   - In `beforeAd`, pause the loop and mute audio; in `afterAd`, reset the delta clock and restore audio.
6. Update `index.html` metadata and `minamisoft.json` (`category: "arcade"`, valid `arcade` tags), then verify with `node --check game.js` and `minamisoft deploy --dry-run`.
```

### B. Wire Minami Soft Ads into an Existing HTML5 Game

Paste this single prompt into Claude Code, Codex, Cursor, or Antigravity inside any existing free all-ages HTML5 Arcade project:

```text
Add Minami Soft browser ads using window.MinamiGames.ad (already injected automatically): call await window.MinamiGames.ad.interstitial({ beforeAd, afterAd }) on Game Over, and offer an optional button calling await window.MinamiGames.ad.rewarded({ beforeAd, afterAd }) to revive. Check await window.MinamiGames?.ad?.available() before showing the revive button, pause gameplay and mute audio in beforeAd, and resume in afterAd. Do not add any external ad scripts.
```

---

## 4. Add Multilingual Storefront Listings

```text
Add localized titles and descriptions in `minamisoft.json` under the `"languages"` field for `en`, `ja`, `zh-hans`, `zh-hant`, and `ko` (each title <= 80 chars, description <= 3,000 chars, no links in title/description). Then verify with `minamisoft deploy --dry-run --json`.
```

---

## 5. Regenerate a Custom 1280×720 Cover (`cover.jpg`)

```text
Generate a clean 1280x720 JPEG cover image saved as `cover.jpg` in this game folder matching the game's art direction and title. Verify that `cover.jpg` is valid 1280x720 JPEG, under 600 KB, all-ages safe, and passes `minamisoft deploy --dry-run`.
```
