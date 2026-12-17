import {ms, noop, sum} from "@welshman/lib"

// Frequencies played together in bursts, whose cadence alternates seconds on and seconds off and then repeats.
export type Tone = {
  frequencies: number[]
  cadence: number[]
  volume: number
}

// The North American ringback, which both the caller and the person called hear while a call rings.
export const RINGING: Tone = {frequencies: [440, 480], cadence: [2, 4], volume: 0.02}

// Plays the tone until the returned function stops it.
export const playTone = ({frequencies, cadence, volume}: Tone) => {
  const context = new AudioContext()
  const gain = context.createGain()
  const period = sum(cadence)
  const ramp = 0.02

  let start = context.currentTime

  // A short ramp at each edge of a burst keeps it from clicking.
  const scheduleCycle = () => {
    let time = start

    cadence.forEach((seconds, i) => {
      if (i % 2 === 0) {
        gain.gain.setValueAtTime(0, time)
        gain.gain.linearRampToValueAtTime(volume, time + ramp)
        gain.gain.setValueAtTime(volume, time + seconds - ramp)
        gain.gain.linearRampToValueAtTime(0, time + seconds)
      }

      time += seconds
    })

    start += period
  }

  gain.gain.value = 0
  gain.connect(context.destination)

  for (const frequency of frequencies) {
    const oscillator = context.createOscillator()

    oscillator.frequency.value = frequency
    oscillator.connect(gain)
    oscillator.start()
  }

  // Scheduling a cycle ahead keeps a late timer from leaving a gap.
  scheduleCycle()
  scheduleCycle()

  const timer = setInterval(scheduleCycle, ms(period))

  // Autoplay rules can keep a page the user hasn't touched from playing audio, which leaves the tone silent
  context.resume().catch(noop)

  return () => {
    clearInterval(timer)
    context.close().catch(noop)
  }
}
