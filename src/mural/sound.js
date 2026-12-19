// Sons sintetizados na hora: nenhum arquivo, nenhuma licença de terceiro. Desligados por padrão.
let context
const voices = {
  pin: [
    [1800, 0.03, 0.12],
    [420, 0.06, 0.1],
  ],
  thread: [
    [240, 0.12, 0.07],
    [320, 0.1, 0.05],
  ],
  envelope: [
    [150, 0.22, 0.1],
    [520, 0.08, 0.05],
  ],
  ping: [
    [660, 0.16, 0.09],
    [880, 0.22, 0.07],
  ],
}
export function play(name, enabled) {
  if (!enabled || !voices[name]) return
  try {
    context ??= new AudioContext()
    let at = context.currentTime
    for (const [frequency, length, volume] of voices[name]) {
      const tone = context.createOscillator(),
        gain = context.createGain()
      tone.type = 'triangle'
      tone.frequency.setValueAtTime(frequency, at)
      tone.frequency.exponentialRampToValueAtTime(frequency * 0.6, at + length)
      gain.gain.setValueAtTime(volume, at)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
      tone.connect(gain).connect(context.destination)
      tone.start(at)
      tone.stop(at + length)
      at += length * 0.6
    }
  } catch {
    /* Navegador sem áudio. */
  }
}
