// The navigation state machine of a running presentation. Pure: the presenter view feeds it keys, phone commands,
// video events and timers, and sends the result to the output window and the phones. Tested in nav.test.mjs.
//
// state  = { index, count, black, playing }
// slide  = { kind, video: { autoplay, loop, atEnd } | null, auto }   (see playlist.js → expandSlides)
// action = { type: 'next' | 'prev' | 'goto' (index) | 'home' | 'end' | 'black' | 'play' | 'pause'
//                 | 'videoEnded' (index) | 'auto' (index) }

const clamp = (i, count) => Math.min(Math.max(0, i), Math.max(0, count - 1));

/** Does a video start by itself when its slide appears? Only videos with "autoplay" on. */
export const autoplays = (slide) => slide?.kind === 'video' && slide.video?.autoplay !== false;

export function initNav(slides) {
  return { index: 0, count: slides.length, black: false, playing: autoplays(slides[0]) };
}

/** Land on slide `i`: the black screen ends and the slide starts as its own options say. */
function arrive(state, i, slides) {
  const index = clamp(i, state.count);
  if (index === state.index && !state.black) return state;
  return { ...state, index, black: false, playing: autoplays(slides[index]) };
}

/** The next state. An action that changes nothing returns the same object (so `===` tells). */
export function reduce(state, action, slides) {
  switch (action?.type) {
    case 'next': return state.index >= state.count - 1 ? state : arrive(state, state.index + 1, slides);
    case 'prev': return state.index <= 0 ? state : arrive(state, state.index - 1, slides);
    case 'goto': return Number.isInteger(action.index) && action.index >= 0 && action.index < state.count ? arrive(state, action.index, slides) : state;
    case 'home': return state.count ? arrive(state, 0, slides) : state;
    case 'end': return state.count ? arrive(state, state.count - 1, slides) : state;
    case 'black': return { ...state, black: !state.black };
    case 'play': return slides[state.index]?.kind === 'video' && !state.playing ? { ...state, playing: true } : state;
    case 'pause': return state.playing ? { ...state, playing: false } : state;
    case 'videoEnded': {
      // A late event from a slide we already left is ignored.
      if (action.index !== state.index) return state;
      const v = slides[state.index]?.video;
      if (!v || v.loop) return state;
      if (v.atEnd === 'next' && state.index < state.count - 1) return arrive({ ...state, playing: false }, state.index + 1, slides);
      return state.playing ? { ...state, playing: false } : state;
    }
    case 'auto': {
      // The timer of a slide we already left, or one under a black screen, does nothing.
      if (action.index !== state.index || state.black) return state;
      return reduce(state, { type: 'next' }, slides);
    }
    default: return state;
  }
}

/** Seconds after which this slide moves on by itself, or 0. Videos use their end-of-video option instead. */
export function autoSeconds(slide) {
  return slide && slide.kind !== 'video' && slide.auto > 0 ? slide.auto : 0;
}

/** A keyboard key → an action, or 'stop' for Esc; null for a key we do not use. Clickers send PageUp / PageDown. */
export function keyAction(key) {
  switch (key) {
    case 'ArrowRight': case ' ': case 'PageDown': case 'Enter': return { type: 'next' };
    case 'ArrowLeft': case 'PageUp': case 'Backspace': return { type: 'prev' };
    case 'b': case 'B': case '.': return { type: 'black' };
    case 'Home': return { type: 'home' };
    case 'End': return { type: 'end' };
    case 'p': case 'P': return { type: 'toggleplay' };
    case 'Escape': return { type: 'stop' };
    default: return null;
  }
}

/** A phone command (src-tauri/logic/src/remote.rs → ClientCmd) → an action; null for anything else. */
export function fromRemote(cmd) {
  switch (cmd?.cmd) {
    case 'next': return { type: 'next' };
    case 'prev': return { type: 'prev' };
    case 'goto': return Number.isInteger(cmd.index) ? { type: 'goto', index: cmd.index } : null;
    case 'black': return { type: 'black' };
    case 'play': return { type: 'play' };
    case 'pause': return { type: 'pause' };
    default: return null;
  }
}

/** 'toggleplay' needs the state: it is play when paused, pause when playing. */
export function resolve(action, state) {
  if (action?.type === 'toggleplay') return { type: state.playing ? 'pause' : 'play' };
  return action;
}

/** 65 → "01:05", 3725 → "1:02:05". */
export function clock(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const p = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}
