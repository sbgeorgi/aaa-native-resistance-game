// The named captains of the higher corsair hunts: who they are, how they fight and what they say. No three.js here.

/** line: holds the broadside. astern: works round behind you. close: drives in to ram. far: stands off with chain. fire: heats her shot. grapple: hooks onto your side */
export type Habit = 'line' | 'astern' | 'close' | 'far' | 'fire' | 'grapple'
export type Captain = { id: string; name: string; ship: string; habit: Habit; trophy: string; before: string; won: string; lost: string }

const TWO: Captain[] = [
  { id: 'brasa', name: 'Inés “Brasa” Salcedo', ship: 'The Ember', habit: 'fire', trophy: 'Brasa’s slow match', before: 'I cook my shot first. Mind your sails.', won: 'Put it out, then. All of it. You win.', lost: 'Swim home. You smell of smoke.' },
  { id: 'ruy', name: 'Bartolomé Ruy', ship: 'The Iron Psalm', habit: 'close', trophy: 'Ruy’s iron psalter', before: 'Come close, pilot. My bow wants a word.', won: 'Sixty years afloat, and a paddler beats me.', lost: 'Say a psalm for your timbers.' },
  { id: 'garza', name: 'Mencía “Garza” Orta', ship: 'The Heron', habit: 'far', trophy: 'The Heron’s grey plume', before: 'I fish from far off. Hold still, little fish.', won: 'You waded out to me. Nobody wades that far.', lost: 'Too small to keep. Back you go.' },
  { id: 'sandbar', name: 'Old Sandbar', ship: 'The Slack Water', habit: 'astern', trophy: 'Sandbar’s lead line', before: 'I sit just behind you. Like bad luck.', won: 'High and dry. Keep the line, it knows the way.', lost: 'Never saw me move, did you?' },
]
const THREE: Captain[] = [
  { id: 'nadal', name: 'Rosa Nadal', ship: 'The Grey Widow', habit: 'astern', trophy: 'The Widow’s black flag', before: 'You will never see my side. Only my guns, behind you.', won: 'So you can turn after all. The flag is yours.', lost: 'Widowed again. Next time, watch your stern.' },
  { id: 'vos', name: 'Willem Vos', ship: 'The Long Reach', habit: 'far', trophy: 'Vos’s brass glass', before: 'I count your masts from here. Soon none.', won: 'You closed the range. Nobody closes the range.', lost: 'A ship with no sails is only a raft.' },
  { id: 'gil', name: 'One-Eyed Gil', ship: 'The Blind Bull', habit: 'close', trophy: 'Gil’s iron ram head', before: 'One eye is plenty to steer straight at you.', won: 'Ha. You came at my blind side.', lost: 'Straight through you. Told you.' },
  { id: 'cruz', name: 'Almirante Cruz', ship: 'The Santa Vigilia', habit: 'line', trophy: 'The Admiral’s baton', before: 'Form your line, pilot. Oh. You are the line.', won: 'A fleet could not. One hull did. Take it.', lost: 'Dismissed. Report ashore, and dry off.' },
]
export const CAPTAINS = [...TWO, ...THREE]
export const captainFor = (site: number, tier: number): Captain | undefined => (tier === 2 ? TWO : tier === 3 ? THREE : null)?.[site % 4]
