// Written by tools/make_eleven.py: each recorded line, who says it, and how long it runs.
export type Speaker = 'ship' | 'boss'
export const VOICE_LINES = {
  'vo-breach': { speaker: 'ship', text: "Warning. Specimen Seven has breached containment.", seconds: 3.42 },
  'vo-security': { speaker: 'ship', text: "Security teams to the capture bay.", seconds: 2.23 },
  'vo-bay-clear': { speaker: 'ship', text: "Capture bay lost. Sealing the control room.", seconds: 2.75 },
  'vo-lockdown': { speaker: 'ship', text: "Intruder in the control room. Lockdown engaged.", seconds: 3.18 },
  'vo-cores': { speaker: 'ship', text: "Caution. Shield cores exposed.", seconds: 2.13 },
  'vo-generator': { speaker: 'ship', text: "Generator offline.", seconds: 1.63 },
  'vo-lifted': { speaker: 'ship', text: "Lockdown lifted. Command deck access granted.", seconds: 3.14 },
  'vo-low': { speaker: 'ship', text: "Specimen vital signs critical.", seconds: 2.58 },
  'vo-armor': { speaker: 'ship', text: "Overseer armour integrity failing.", seconds: 2.41 },
  'vo-win': { speaker: 'ship', text: "Overseer life signs: none. Escape pod released. Goodbye, Specimen Seven.", seconds: 5.23 },
  'vo-lose': { speaker: 'ship', text: "Specimen recaptured. Resuming the experiment.", seconds: 3.22 },
  'vo-boss-intro': { speaker: 'boss', text: "You were chosen, human. You should feel honoured.", seconds: 3.6 },
  'vo-boss-phase2': { speaker: 'boss', text: "Enough! Burn.", seconds: 1.13 },
  'vo-boss-phase3': { speaker: 'boss', text: "I will tear this ship apart before I let you leave!", seconds: 3.32 },
  'vo-boss-final': { speaker: 'boss', text: "Then you die with me!", seconds: 1.54 },
  'vo-boss-taunt': { speaker: 'boss', text: "Back in your cage.", seconds: 1.38 },
} as const
export type VoiceLine = keyof typeof VOICE_LINES
