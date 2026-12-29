export const types = { force:'Força', run:'Corrida', swim:'Natação', apnea:'Apneia', weight:'Peso corporal' }
export const apnea = {
  dry:'Estática seca', water:'Estática na água',
  fins:'Dinâmica com nadadeiras', nofins:'Dinâmica sem nadadeiras'
}
export const styles = ['Street Lifting']
const supportedHistoryStyles = [...styles,'Musculação','Calistenia']
export const groups = ['Empurrada','Puxada','Pernas','Core']
export const muscles = ['Peitoral','Costas','Ombros','Bíceps','Tríceps','Antebraços',
  'Quadríceps','Posterior de coxa','Glúteos','Panturrilhas','Abdômen','Oblíquos','Lombar']
const groupMuscles = {
  Empurrada:['Peitoral','Ombros','Tríceps'],
  Puxada:['Costas','Bíceps'],
  Pernas:['Quadríceps','Posterior de coxa','Glúteos'],
  Core:['Abdômen','Oblíquos','Lombar']
}
const exerciseMuscles = {
  'Supino reto':['Peitoral','Tríceps','Ombros'],
  'Supino inclinado':['Peitoral','Ombros','Tríceps'],
  'Desenvolvimento militar':['Ombros','Tríceps'],
  'Paralelas com peso':['Peitoral','Tríceps','Ombros'],
  'Flexão de braço':['Peitoral','Tríceps','Ombros'],
  'Elevação lateral':['Ombros'],
  'Barra fixa com peso':['Costas','Bíceps','Antebraços'],
  'Barra fixa pronada':['Costas','Bíceps','Antebraços'],
  'Barra fixa supinada':['Costas','Bíceps','Antebraços'],
  'Remada curvada':['Costas','Bíceps','Ombros'],
  'Remada unilateral':['Costas','Bíceps','Ombros'],
  'Rosca direta':['Bíceps','Antebraços'],
  'Agachamento livre':['Quadríceps','Glúteos'],
  'Levantamento terra':['Posterior de coxa','Glúteos','Lombar'],
  'Leg press':['Quadríceps','Glúteos'],
  'Afundo':['Quadríceps','Glúteos'],
  'Panturrilha':['Panturrilhas'],
  'Prancha':['Abdômen','Oblíquos'],
  'Abdominal':['Abdômen'],
  'Elevação de pernas':['Abdômen'],
  'Ab wheel':['Abdômen','Oblíquos'],
  'Prancha lateral':['Oblíquos']
}
export const defaultMuscles = (name,group) =>
  [...(exerciseMuscles[name] ?? groupMuscles[group] ?? [])]
const library = [
  'Supino reto|Supino inclinado|Desenvolvimento militar|Paralelas com peso|Flexão de braço|Elevação lateral',
  'Barra fixa com peso|Barra fixa pronada|Barra fixa supinada|Remada curvada|Remada unilateral|Rosca direta',
  'Agachamento livre|Levantamento terra|Leg press|Afundo|Panturrilha',
  'Prancha|Abdominal|Elevação de pernas|Ab wheel|Prancha lateral'
]
export const initial = () => ({
  version:1, planWeek:1, records:[], goals:[], routines:[],
  exercises:library.flatMap((names,index) => names.split('|').map((name,position) =>
    ({id:`base-${index}-${position}`, name, group:groups[index], muscles:defaultMuscles(name,groups[index]), active:true})))
})
export const staticApnea = key => key === 'dry' || key === 'water'
export const metrics = state => [
  ['run','Corrida · distância','km'],['swim','Natação · distância','m'],['weight','Peso corporal','kg'],
  ...Object.entries(apnea).map(([key,label]) => [`apnea:${key}`,label,staticApnea(key)?'s':'m']),
  ...state.exercises.flatMap(item => [
    [`force:${item.id}`,item.name,'kg'],
    ...supportedHistoryStyles.map(style => [`force:${style}:${item.id}`,`${item.name} · ${style}`,'kg'])
  ])
]
export const sorted = entries => [...entries].sort((a,b) => b.date.localeCompare(a.date))
export const volume = entry => entry.sets.reduce((sum,set) => sum+set.load*set.reps,0)
export function points(state,key) {
  const [type,category,exercise] = key.split(':')
  return sorted(state.records).reverse().filter(item => item.type === type &&
    (type !== 'force' || (exercise ? item.exercise === exercise && item.category === category : item.exercise === category)) && (type !== 'apnea' || item.category === category)
  ).map(item => ({
    date:item.date, value:type === 'force' ? Math.max(...item.sets.map(set => set.load)) :
      type === 'weight' ? item.weight : item.distance ?? item.seconds
  }))
}
export function valid(state) {
  const str = value => typeof value === 'string'
  const num = (value,min) => Number.isFinite(value) && value >= min
  const list = (value,check) => Array.isArray(value) &&
    value.every(item => item && str(item.id) && item.id && check(item)) &&
    new Set(value.map(item => item.id)).size === value.length
  const time = value => Number.isSafeInteger(value) && value > 0
  const effort = value => value === null || num(value,0) && value <= 10
  const muscleList = value => Array.isArray(value) && value.length > 0 &&
    new Set(value).size === value.length && value.every(key => muscles.includes(key))
  if (!state || state.version !== 1 ||
      (state.planWeek !== undefined && (!Number.isSafeInteger(state.planWeek) || state.planWeek<1 || state.planWeek>100)) ||
      !list(state.exercises,item => str(item.name) && groups.includes(item.group) && typeof item.active === 'boolean' &&
    (item.muscles === undefined || muscleList(item.muscles)))) return false
  const exercise = key => state.exercises.some(item => item.id === key)
  return list(state.routines,item => str(item.name) && Array.isArray(item.exercises) &&
    item.exercises.length && item.exercises.every(exercise)) &&
    list(state.goals,item => str(item.name) && num(item.target,.01) && typeof item.down === 'boolean' &&
      metrics(state).some(([key]) => key === item.metric)) &&
    list(state.records,item => {
      if (!Object.hasOwn(types,item.type) || !str(item.notes) || !str(item.date) ||
          !Number.isFinite(Date.parse(item.date)) || new Date(item.date).toISOString() !== item.date) return false
      if (item.type === 'force') return exercise(item.exercise) && supportedHistoryStyles.includes(item.category) &&
        (item.movement === undefined || groups.includes(item.movement)) &&
        (item.muscles === undefined || muscleList(item.muscles)) && Array.isArray(item.sets) && item.sets.length > 0 && item.sets.every(set => set && num(set.load,0) &&
          time(set.reps) && effort(set.effort) && ['RPE','RIR'].includes(set.scale) && (set.holdSeconds == null || time(set.holdSeconds)))
      if (item.type === 'weight') return num(item.weight,.01)
      if (item.type === 'apnea') {
        const staticMode=staticApnea(item.category)
        const attempts=item.attempts
        const attemptsValid=attempts===undefined || Array.isArray(attempts) && attempts.length>0 &&
          attempts.every(attempt=>attempt && num(attempt.value,.01) && Number.isSafeInteger(attempt.restSeconds) && attempt.restSeconds>=0)
        return Object.hasOwn(apnea,item.category) && attemptsValid && (staticMode ?
          time(item.seconds) && item.distance === undefined : num(item.distance,.01) && item.seconds === undefined)
      }
      return num(item.distance,.01) && time(item.seconds) && effort(item.effort)
    })
}
