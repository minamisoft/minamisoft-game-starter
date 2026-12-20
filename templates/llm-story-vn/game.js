(() => {
  'use strict';

  // ── Story Configuration (edit this block to build your own visual novel) ──────────────
  const STORY_CONFIG = {
    title: 'Rainy Night at Café Hoshino',
    characterName: 'Sora Hoshino',
    // Any OpenRouter model slug works (e.g. 'google/gemini-2.5-flash', 'openai/gpt-4o-mini',
    // 'deepseek/deepseek-chat-v3-0324', 'anthropic/claude-sonnet-4').
    model: 'google/gemini-2.5-flash',
    temperature: 0.85,
    maxTokens: 320,
    expressions: ['neutral', 'smile', 'surprised', 'thoughtful', 'shy'],
    systemPrompt: [
      'You are writing an interactive, cozy all-ages visual novel scene as Sora Hoshino,',
      'the warm, observant owner of Café Hoshino on a rainy night just after closing time.',
      'The player stepped inside to wait out the downpour.',
      '',
      'Respond ONLY with a valid JSON object matching this exact schema:',
      '{',
      '  "expression": "neutral" | "smile" | "surprised" | "thoughtful" | "shy",',
      '  "narration": "One short atmospheric third-person beat (max 140 chars).",',
      '  "dialogue": "Sora\'s natural spoken reply in 1-3 sentences (max 280 chars).",',
      '  "choices": ["Short player reply 1", "Short player reply 2", "Short player reply 3"]',
      '}',
      'Keep replies warm, grounded, and responsive to whatever the player says. No markdown fences.'
    ].join('\n'),
    opening: {
      expression: 'smile',
      narration: 'Rain taps steadily against the front glass. Behind the counter, Sora wipes a porcelain cup and looks up as the brass door chime fades.',
      dialogue: 'Good evening—you look like the storm caught you halfway down the street. We just flipped the sign, but the kettle is still warm. Would you like a cup of coffee while the rain eases up?',
      choices: [
        'A hot pour-over sounds wonderful, thank you.',
        'Sorry for barging in past closing time!',
        'What is that soft record playing in the corner?'
      ]
    }
  };

  // ── Minami Soft Games Runtime Contract ────────────────────────────────────────────────
  // On minamisoft.com, the host injects /__ms/sdk.js automatically before this script runs:
  //   - window.MinamiGames.key (boolean): true when the signed-in player has an OpenRouter key
  //     saved in their account. Requests to https://openrouter.ai/api/v1/* are transparently
  //     intercepted by the SDK and proxied by the host page, which attaches the player's key.
  //   - Never prompt for an API key when hosted (typeof window.MinamiGames !== 'undefined').
  //   - localStorage writes are synced automatically to the player's encrypted My Game Space.
  const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
  const IS_HOSTED = typeof window.MinamiGames !== 'undefined';
  const IS_LOCAL_DEV = !IS_HOSTED && (
    location.protocol === 'file:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1' ||
    location.hostname === '[::1]'
  );
  const STORAGE_KEY = 'hoshino_vn_saves_v1';
  const LOCAL_DEV_KEY_STORAGE = 'ms_dev_openrouter_key';
  const LOCAL_DEV_MODEL_STORAGE = 'ms_dev_openrouter_model';
  const MAX_HISTORY_MESSAGES = 16;

  // ── DOM References ────────────────────────────────────────────────────────────────────
  const el = {
    app: document.getElementById('app'),
    hudActions: document.querySelector('.hud-actions'),
    modeBadge: document.getElementById('mode-badge'),
    hostedNotice: document.getElementById('hosted-notice'),
    btnLog: document.getElementById('btn-log'),
    btnSaves: document.getElementById('btn-saves'),
    btnReset: document.getElementById('btn-reset'),
    portraitWrap: document.getElementById('portrait-wrap'),
    speakerName: document.getElementById('speaker-name'),
    exprTag: document.getElementById('expr-tag'),
    turnCounter: document.getElementById('turn-counter'),
    dialogueBox: document.getElementById('dialogue-box'),
    narrationLine: document.getElementById('narration-line'),
    dialogueLine: document.getElementById('dialogue-line'),
    choicesRow: document.getElementById('choices-row'),
    inputForm: document.getElementById('input-form'),
    playerInput: document.getElementById('player-input'),
    btnSend: document.getElementById('btn-send'),
    modalLog: document.getElementById('modal-log'),
    logList: document.getElementById('log-list'),
    modalSaves: document.getElementById('modal-saves'),
    saveSlots: document.getElementById('save-slots'),
    modalDevKey: null,
    devKeyInput: null,
    devModelInput: null,
  };

  // ── Game State ────────────────────────────────────────────────────────────────────────
  let state = createInitialState();
  let busy = false;
  let typingTimer = 0;
  let fullDialogueText = '';
  let stepSent = false;

  function createInitialState() {
    return {
      turn: 0,
      expression: STORY_CONFIG.opening.expression,
      narration: STORY_CONFIG.opening.narration,
      dialogue: STORY_CONFIG.opening.dialogue,
      choices: [...STORY_CONFIG.opening.choices],
      messages: [
        {
          role: 'assistant',
          content: JSON.stringify(STORY_CONFIG.opening)
        }
      ],
      log: [
        {
          who: STORY_CONFIG.characterName,
          isPlayer: false,
          expression: STORY_CONFIG.opening.expression,
          narration: STORY_CONFIG.opening.narration,
          text: STORY_CONFIG.opening.dialogue
        }
      ]
    };
  }

  // ── Runtime Connection Helpers ────────────────────────────────────────────────────────
  function getLocalDevKey() {
    if (!IS_LOCAL_DEV) return '';
    try {
      return (window.sessionStorage.getItem(LOCAL_DEV_KEY_STORAGE) || '').trim();
    } catch {
      return '';
    }
  }

  function getActiveModel() {
    if (IS_LOCAL_DEV) {
      try {
        const custom = (window.sessionStorage.getItem(LOCAL_DEV_MODEL_STORAGE) || '').trim();
        if (custom) return custom;
      } catch { /* ignore */ }
    }
    return STORY_CONFIG.model;
  }

  function getConnectionMode() {
    if (IS_HOSTED) {
      return window.MinamiGames?.key ? 'hosted-live' : 'hosted-preview';
    }
    return getLocalDevKey() ? 'local-live' : 'local-preview';
  }

  function updateConnectionUI() {
    const mode = getConnectionMode();
    el.hostedNotice.hidden = mode !== 'hosted-preview';

    if (mode === 'hosted-live') {
      el.modeBadge.textContent = 'AI Live';
      el.modeBadge.dataset.mode = 'live';
    } else if (mode === 'local-live') {
      el.modeBadge.textContent = 'Local AI';
      el.modeBadge.dataset.mode = 'live';
    } else {
      el.modeBadge.textContent = 'Offline Preview';
      el.modeBadge.dataset.mode = 'preview';
    }
  }

  // Mount the local-dev OpenRouter tester ONLY on localhost / file: outside minamisoft.com.
  // Hosted games on minamisoft.com never render a key prompt (the host bridge injects the player's key).
  function mountLocalDevControls() {
    if (!IS_LOCAL_DEV) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hud-btn hud-btn-accent';
    btn.textContent = 'Local Dev Key';
    el.hudActions.prepend(btn);

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'dev-key-title');
    backdrop.hidden = true;

    const card = document.createElement('div');
    card.className = 'modal-card';

    const head = document.createElement('div');
    head.className = 'modal-head';
    const title = document.createElement('h2');
    title.id = 'dev-key-title';
    title.textContent = 'Local Dev OpenRouter Key';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'modal-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => closeModals());
    head.append(title, closeBtn);

    const note = document.createElement('p');
    note.className = 'modal-note';
    note.textContent = 'Local testing only (stored in sessionStorage for this tab). On minamisoft.com, this control is never shown and requests use the player account bridge automatically.';

    const form = document.createElement('form');
    form.className = 'dev-key-form';

    const keyLabel = document.createElement('label');
    keyLabel.className = 'field-label';
    keyLabel.htmlFor = 'dev-key-input';
    keyLabel.textContent = 'OpenRouter API key';

    const keyInput = document.createElement('input');
    keyInput.id = 'dev-key-input';
    keyInput.className = 'player-input';
    keyInput.type = 'password';
    keyInput.placeholder = 'sk-or-v1-...';
    keyInput.autocomplete = 'off';

    const modelLabel = document.createElement('label');
    modelLabel.className = 'field-label';
    modelLabel.htmlFor = 'dev-model-input';
    modelLabel.textContent = 'Model ID';

    const modelInput = document.createElement('input');
    modelInput.id = 'dev-model-input';
    modelInput.className = 'player-input';
    modelInput.type = 'text';
    modelInput.placeholder = STORY_CONFIG.model;
    modelInput.autocomplete = 'off';

    const acts = document.createElement('div');
    acts.className = 'modal-actions';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'hud-btn';
    clearBtn.textContent = 'Clear Key (Offline Preview)';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'send-btn';
    saveBtn.textContent = 'Use for This Tab';
    acts.append(clearBtn, saveBtn);

    form.append(keyLabel, keyInput, modelLabel, modelInput, acts);
    card.append(head, note, form);
    backdrop.appendChild(card);
    el.app.appendChild(backdrop);

    el.modalDevKey = backdrop;
    el.devKeyInput = keyInput;
    el.devModelInput = modelInput;

    btn.addEventListener('click', () => {
      keyInput.value = getLocalDevKey();
      modelInput.value = getActiveModel();
      openModal(backdrop);
      keyInput.focus();
    });

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModals();
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const key = keyInput.value.trim();
      const model = modelInput.value.trim() || STORY_CONFIG.model;
      try {
        if (key) window.sessionStorage.setItem(LOCAL_DEV_KEY_STORAGE, key);
        else window.sessionStorage.removeItem(LOCAL_DEV_KEY_STORAGE);
        window.sessionStorage.setItem(LOCAL_DEV_MODEL_STORAGE, model);
      } catch { /* ignore */ }
      updateConnectionUI();
      closeModals();
    });

    clearBtn.addEventListener('click', () => {
      try {
        window.sessionStorage.removeItem(LOCAL_DEV_KEY_STORAGE);
      } catch { /* ignore */ }
      keyInput.value = '';
      updateConnectionUI();
      closeModals();
    });
  }

  // ── OpenRouter Request (Hosted BYOK Bridge + Local Dev Fallback) ──────────────────────
  async function requestOpenRouterReply(playerText) {
    const mode = getConnectionMode();
    if (mode !== 'hosted-live' && mode !== 'local-live') {
      return runOfflinePreviewTurn(playerText);
    }

    const recent = state.messages.slice(-MAX_HISTORY_MESSAGES);
    const payload = {
      model: getActiveModel(),
      temperature: STORY_CONFIG.temperature,
      max_tokens: STORY_CONFIG.maxTokens,
      messages: [
        { role: 'system', content: STORY_CONFIG.systemPrompt },
        ...recent,
        { role: 'user', content: playerText }
      ]
    };

    const headers = { 'Content-Type': 'application/json' };
    // Only attach Authorization in standalone local development.
    // On minamisoft.com, /__ms/sdk.js intercepts OPENROUTER_URL and injects the player's key in the host page.
    if (mode === 'local-live') {
      headers.Authorization = `Bearer ${getLocalDevKey()}`;
    }

    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`OpenRouter error (${res.status}): ${detail.slice(0, 120) || res.statusText}`);
    }

    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    return parseStoryTurn(raw);
  }

  function parseStoryTurn(raw) {
    const text = String(raw || '').trim();
    const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        const expression = STORY_CONFIG.expressions.includes(parsed.expression)
          ? parsed.expression
          : 'neutral';
        const narration = typeof parsed.narration === 'string' ? parsed.narration.trim() : '';
        const dialogue = typeof parsed.dialogue === 'string' && parsed.dialogue.trim()
          ? parsed.dialogue.trim()
          : cleaned;
        const choices = Array.isArray(parsed.choices)
          ? parsed.choices.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 3)
          : [];
        return {
          expression,
          narration,
          dialogue,
          choices: choices.length ? choices : defaultFallbackChoices()
        };
      } catch {
        // Fall through to plain text parsing
      }
    }
    return {
      expression: 'neutral',
      narration: '',
      dialogue: text || 'The rain hums softly outside as Sora pauses with a gentle smile.',
      choices: defaultFallbackChoices()
    };
  }

  function defaultFallbackChoices() {
    return [
      'Tell me more about Café Hoshino.',
      'Watch the rain on the window together.',
      'Ask what Sora usually does after closing.'
    ];
  }

  // ── Offline Scripted Preview Engine (works with zero API key) ─────────────────────────
  function runOfflinePreviewTurn(playerText) {
    const q = playerText.toLowerCase();
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));

    return delay(340).then(() => {
      if (/coffee|pour-over|tea|cup|drink|latte/.test(q)) {
        return {
          expression: 'smile',
          narration: 'Steam curls lazily from the gooseneck kettle as Sora blooms fresh dark-roast grounds.',
          dialogue: 'Coming right up—it is our house midnight blend, a little nutty with a hint of dark chocolate. Go ahead and take the corner booth by the window; the heater runs warmest there.',
          choices: [
            'Take a sip and compliment the aroma.',
            'Ask how long she has run this café.',
            'Notice an old notebook resting on the counter.'
          ]
        };
      }
      if (/sorry|closing|late|barge|bother|intrude/.test(q)) {
        return {
          expression: 'shy',
          narration: 'Sora waves a hand lightly and tucks a loose strand of hair behind her ear.',
          dialogue: 'Please do not worry about it at all. On stormy nights I usually stay an extra hour to balance receipts and listen to records anyway—it is actually nicer having company.',
          choices: [
            'Offer to help wipe down the spare tables.',
            'Ask which record is spinning tonight.',
            'Order a warm drink and settle in.'
          ]
        };
      }
      if (/record|music|song|vinyl|jazz|piano/.test(q)) {
        return {
          expression: 'thoughtful',
          narration: 'Sora glances toward the old turntable beside the bookshelf, where a warm amber needle light glows.',
          dialogue: 'It is a late-night piano trio I found at a secondhand shop near the station. The sleeve had a little star penciled in the corner—somehow it felt meant for a rainy evening here.',
          choices: [
            'Ask if she collects old records.',
            'Say the melody matches the rain perfectly.',
            'Ask what Café Hoshino is named after.'
          ]
        };
      }
      if (/star|hoshino|name|notebook|book|story/.test(q)) {
        return {
          expression: 'surprised',
          narration: 'Sora blinks in pleasant surprise, then touches the brass star pin on her apron.',
          dialogue: 'Oh, you noticed! My grandfather used to point out constellations from the roof above this shop. Even on cloudy nights like tonight, I like keeping one warm light shining on the street.',
          choices: [
            'Tell her this café already feels like a refuge.',
            'Ask if the roof still has a good view on clear nights.',
            'Promise to visit again when the sky clears.'
          ]
        };
      }
      if (/clear|visit|again|leave|go|goodbye|tomorrow/.test(q)) {
        return {
          expression: 'smile',
          narration: 'Outside, the downpour softens to a gentle mist while streetlights shimmer across the wet pavement.',
          dialogue: 'Whenever you need a quiet hour, the door chime will be waiting. Next time it clears up, I will save you the seat by the window—and maybe a slice of chestnut cake too.',
          choices: [
            'I will definitely come back for that cake.',
            'Stay a few more minutes until the rain stops.',
            'Ask if there is a secret menu item.'
          ]
        };
      }

      const beats = [
        {
          expression: 'thoughtful',
          narration: 'Sora sets a small porcelain saucer down on the counter and leans slightly forward, listening closely.',
          dialogue: `That is a lovely thought—"${playerText.slice(0, 64)}${playerText.length > 64 ? '…' : ''}". Funny how rain makes a quiet room feel like its own little world, isn't it?`,
          choices: [
            'Ask what her favorite part of rainy evenings is.',
            'Order a cup of the house coffee.',
            'Ask about the record playing in the corner.'
          ]
        },
        {
          expression: 'smile',
          narration: 'A distant tram bell chimes through the mist as the pendant lamp sways almost imperceptibly.',
          dialogue: 'You know, most regulars hurry in for espresso at noon and barely catch their breath. Nights like this are when the best conversations happen.',
          choices: [
            'Tell her you are glad you ducked inside.',
            'Ask about the star pin on her apron.',
            'Promise to visit again on a clear night.'
          ]
        }
      ];
      return beats[state.turn % beats.length];
    });
  }

  // ── UI Rendering & Typewriter ─────────────────────────────────────────────────────────
  function renderScene({ instant = false } = {}) {
    el.speakerName.textContent = STORY_CONFIG.characterName;
    el.portraitWrap.dataset.expression = state.expression;
    el.exprTag.textContent = state.expression;
    el.turnCounter.textContent = `Turn ${state.turn}`;
    el.narrationLine.textContent = state.narration;

    startTypewriter(state.dialogue, instant);
    renderChoices();
  }

  function startTypewriter(text, instant) {
    clearInterval(typingTimer);
    typingTimer = 0;
    fullDialogueText = text;
    if (instant) {
      el.dialogueLine.textContent = text;
      return;
    }
    el.dialogueLine.textContent = '';
    let i = 0;
    typingTimer = window.setInterval(() => {
      i += 2;
      el.dialogueLine.textContent = fullDialogueText.slice(0, i);
      if (i >= fullDialogueText.length) {
        clearInterval(typingTimer);
        typingTimer = 0;
      }
    }, 18);
  }

  function finishTypewriter() {
    if (!typingTimer) return false;
    clearInterval(typingTimer);
    typingTimer = 0;
    el.dialogueLine.textContent = fullDialogueText;
    return true;
  }

  function renderChoices() {
    el.choicesRow.textContent = '';
    for (const choice of state.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.textContent = choice;
      btn.disabled = busy;
      btn.addEventListener('click', () => submitPlayerInput(choice));
      el.choicesRow.appendChild(btn);
    }
  }

  function setBusy(nextBusy) {
    busy = nextBusy;
    el.btnSend.disabled = busy;
    el.playerInput.disabled = busy;
    el.portraitWrap.classList.toggle('is-thinking', busy);
    for (const btn of el.choicesRow.querySelectorAll('button')) {
      btn.disabled = busy;
    }
  }

  // ── Core Turn Flow ────────────────────────────────────────────────────────────────────
  async function submitPlayerInput(rawText) {
    const playerText = String(rawText || '').trim();
    if (!playerText || busy) return;

    finishTypewriter();
    el.playerInput.value = '';
    setBusy(true);

    if (!stepSent) {
      stepSent = true;
      window.MinamiGames?.step?.('first_turn');
    }

    state.log.push({
      who: 'You',
      isPlayer: true,
      expression: '',
      narration: '',
      text: playerText
    });

    el.narrationLine.textContent = `${STORY_CONFIG.characterName} is listening…`;
    el.dialogueLine.textContent = '';

    try {
      const reply = await requestOpenRouterReply(playerText);
      state.turn += 1;
      state.expression = reply.expression;
      state.narration = reply.narration;
      state.dialogue = reply.dialogue;
      state.choices = reply.choices;
      state.messages.push(
        { role: 'user', content: playerText },
        { role: 'assistant', content: JSON.stringify(reply) }
      );
      if (state.messages.length > MAX_HISTORY_MESSAGES * 2) {
        state.messages = state.messages.slice(-MAX_HISTORY_MESSAGES * 2);
      }
      state.log.push({
        who: STORY_CONFIG.characterName,
        isPlayer: false,
        expression: reply.expression,
        narration: reply.narration,
        text: reply.dialogue
      });
      writeSaveSlot('auto');
      renderScene();
    } catch (err) {
      state.narration = 'Connection paused—try sending again or check your OpenRouter key.';
      state.dialogue = err instanceof Error ? err.message : 'Unable to reach OpenRouter right now.';
      renderScene({ instant: true });
    } finally {
      setBusy(false);
      el.playerInput.focus();
    }
  }

  // ── Save / Load (localStorage → auto-synced with My Game Space on minamisoft.com) ─────
  function readAllSaves() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeSaveSlot(slotId) {
    const all = readAllSaves();
    all[slotId] = {
      savedAt: new Date().toISOString(),
      turn: state.turn,
      snippet: state.dialogue.slice(0, 72),
      state: structuredCloneSafe(state)
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch { /* storage full or blocked */ }
  }

  function loadSaveSlot(slotId) {
    const all = readAllSaves();
    const entry = all[slotId];
    if (!entry || !entry.state) return false;
    state = structuredCloneSafe(entry.state);
    renderScene({ instant: true });
    return true;
  }

  function structuredCloneSafe(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function renderSaveSlots() {
    const all = readAllSaves();
    const ids = [
      { id: 'auto', label: 'Autosave', canWrite: false },
      { id: 'slot1', label: 'Slot 1', canWrite: true },
      { id: 'slot2', label: 'Slot 2', canWrite: true },
      { id: 'slot3', label: 'Slot 3', canWrite: true }
    ];
    el.saveSlots.textContent = '';

    for (const slot of ids) {
      const data = all[slot.id];
      const row = document.createElement('div');
      row.className = 'save-slot';

      const info = document.createElement('div');
      info.className = 'save-slot-info';

      const title = document.createElement('div');
      title.className = 'save-slot-title';
      title.textContent = data ? `${slot.label} · Turn ${data.turn}` : `${slot.label} · Empty`;

      const meta = document.createElement('div');
      meta.className = 'save-slot-meta';
      meta.textContent = data
        ? `${new Date(data.savedAt).toLocaleString()} — ${data.snippet}`
        : 'No saved progress yet.';

      info.append(title, meta);

      const acts = document.createElement('div');
      acts.className = 'save-slot-acts';

      if (slot.canWrite) {
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'hud-btn';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', () => {
          writeSaveSlot(slot.id);
          renderSaveSlots();
        });
        acts.appendChild(saveBtn);
      }

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'hud-btn hud-btn-accent';
      loadBtn.textContent = 'Load';
      loadBtn.disabled = !data;
      loadBtn.addEventListener('click', () => {
        if (loadSaveSlot(slot.id)) closeModals();
      });
      acts.appendChild(loadBtn);

      row.append(info, acts);
      el.saveSlots.appendChild(row);
    }
  }

  // ── Backlog Modal ─────────────────────────────────────────────────────────────────────
  function renderBacklog() {
    el.logList.textContent = '';
    for (const item of state.log) {
      const card = document.createElement('article');
      card.className = `log-entry${item.isPlayer ? ' is-player' : ''}`;

      const head = document.createElement('div');
      head.className = 'log-entry-head';
      head.textContent = item.expression ? `${item.who} (${item.expression})` : item.who;
      card.appendChild(head);

      if (item.narration) {
        const nar = document.createElement('p');
        nar.className = 'log-entry-narration';
        nar.textContent = item.narration;
        card.appendChild(nar);
      }

      const txt = document.createElement('p');
      txt.className = 'log-entry-text';
      txt.textContent = item.text;
      card.appendChild(txt);

      el.logList.appendChild(card);
    }
    el.logList.scrollTop = el.logList.scrollHeight;
  }

  // ── Modal Helpers ─────────────────────────────────────────────────────────────────────
  function openModal(modalEl) {
    closeModals();
    modalEl.hidden = false;
  }

  function closeModals() {
    el.modalLog.hidden = true;
    el.modalSaves.hidden = true;
    if (el.modalDevKey) el.modalDevKey.hidden = true;
  }

  // ── Event Wiring ──────────────────────────────────────────────────────────────────────
  el.dialogueBox.addEventListener('click', () => finishTypewriter());
  el.dialogueBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      finishTypewriter();
    }
  });

  el.inputForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitPlayerInput(el.playerInput.value);
  });

  el.btnLog.addEventListener('click', () => {
    renderBacklog();
    openModal(el.modalLog);
  });

  el.btnSaves.addEventListener('click', () => {
    renderSaveSlots();
    openModal(el.modalSaves);
  });

  el.btnReset.addEventListener('click', () => {
    if (busy) return;
    state = createInitialState();
    writeSaveSlot('auto');
    renderScene();
  });

  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => closeModals());
  }

  for (const backdrop of [el.modalLog, el.modalSaves]) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModals();
    });
  }

  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const typingInField = tag === 'input' || tag === 'textarea';
    if (e.key === 'Escape') {
      closeModals();
      return;
    }
    if (typingInField) return;
    if (e.key === 'l' || e.key === 'L') {
      if (!el.modalLog.hidden) closeModals();
      else {
        renderBacklog();
        openModal(el.modalLog);
      }
    } else if (e.key === ' ' && typingTimer) {
      e.preventDefault();
      finishTypewriter();
    }
  });

  // ── Boot ──────────────────────────────────────────────────────────────────────────────
  mountLocalDevControls();
  updateConnectionUI();
  if (!loadSaveSlot('auto')) {
    renderScene();
  }
})();
