// Чтение вопросов вслух системным голосом. Берём только голоса, которые работают на устройстве:
// некоторые браузеры предлагают и сетевые, а они отправили бы текст вопроса на чужой сервер.
const synth = globalThis.speechSynthesis;
let current = null; // ссылка нужна: без неё браузер может потерять событие конца

function pick() {
  const own = (synth?.getVoices() ?? []).filter((v) => v.localService && /^ru\b/i.test(v.lang.replace('_', '-')));
  return own.find((v) => /premium|enhanced|улучш/i.test(v.name)) ?? own[0];
}
// Список голосов появляется не сразу.
export const available = () => new Promise((resolve) => {
  if (!synth || pick()) return resolve(Boolean(synth));
  const done = () => { clearTimeout(timer); synth.removeEventListener?.('voiceschanged', check); resolve(Boolean(pick())); };
  const check = () => { if (pick()) done(); };
  const timer = setTimeout(done, 1500);
  synth.addEventListener?.('voiceschanged', check);
});
export function hush() { if (current) { current = null; synth.cancel(); } }
// true, если дочитал до конца; false, если прервали или голоса нет.
export function say(text) {
  hush();
  const voice = pick();
  if (!voice) return Promise.resolve(false);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang;
    u.onend = () => { const whole = current === u; if (whole) current = null; resolve(whole); };
    u.onerror = () => { if (current === u) current = null; resolve(false); };
    current = u;
    synth.speak(u);
  });
}
