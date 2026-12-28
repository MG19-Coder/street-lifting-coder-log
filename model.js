export const types = { force:'Força', run:'Corrida', swim:'Natação', apnea:'Apneia', weight:'Peso corporal' }
export const apnea = {
  dry:'Estática seca', water:'Estática na água',
  fins:'Dinâmica com nadadeiras', nofins:'Dinâmica sem nadadeiras'
}
export const styles = ['Street Lifting','Musculação','Calistenia']
export const groups = ['Empurrada','Puxada','Pernas','Core']
const library = [
  'Supino reto|Supino inclinado|Desenvolvimento militar|Paralelas com peso|Flexão de braço|Elevação lateral',
  'Barra fixa com peso|Barra fixa pronada|Barra fixa supinada|Remada curvada|Remada unilateral|Rosca direta',
  'Agachamento livre|Levantamento terra|Leg press|Afundo|Panturrilha',
  'Prancha|Abdominal|Elevação de pernas|Ab wheel|Prancha lateral'
]
export const initial = () => ({
  version:1, records:[], goals:[], routines:[],
  exercises:library.flatMap((names,index) => names.split('|').map((name,position) =>
    ({id:`base-${index}-${position}`, name, group:groups[index], active:true})))
})
export const staticApnea = key => key === 'dry' || key === 'water'
export const metrics = state => [
  ['run','Corrida · distância','km'],['swim','Natação · distância','m'],['weight','Peso corporal','kg'],
  ...Object.entries(apnea).map(([key,label]) => [`apnea:${key}`,label,staticApnea(key)?'s':'m']),
  ...state.exercises.map(item => [`force:${item.id}`,item.name,'kg'])
]
export const sorted = entries => [...entries].sort((a,b) => b.date.localeCompare(a.date))
export const volume = entry => entry.sets.reduce((sum,set) => sum+set.load*set.reps,0)
export function points(state,key) {
  const [type,category] = key.split(':')
  return sorted(state.records).reverse().filter(item => item.type === type &&
    (type !== 'force' || item.exercise === category) && (type !== 'apnea' || item.category === category)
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
  if (!state || state.version !== 1 ||
      !list(state.exercises,item => str(item.name) && groups.includes(item.group) && typeof item.active === 'boolean')) return false
  const exercise = key => state.exercises.some(item => item.id === key)
  return list(state.routines,item => str(item.name) && Array.isArray(item.exercises) &&
    item.exercises.length && item.exercises.every(exercise)) &&
    list(state.goals,item => str(item.name) && num(item.target,.01) && typeof item.down === 'boolean' &&
      metrics(state).some(([key]) => key === item.metric)) &&
    list(state.records,item => {
      if (!Object.hasOwn(types,item.type) || !str(item.notes) || !str(item.date) ||
          !Number.isFinite(Date.parse(item.date)) || new Date(item.date).toISOString() !== item.date) return false
      if (item.type === 'force') return exercise(item.exercise) && styles.includes(item.category) &&
        Array.isArray(item.sets) && item.sets.length > 0 && item.sets.every(set => set && num(set.load,0) &&
          time(set.reps) && effort(set.effort) && ['RPE','RIR'].includes(set.scale) &&
          (set.isometric === undefined || Number.isSafeInteger(set.isometric) && set.isometric >= 0))
      if (item.type === 'weight') return num(item.weight,.01)
      if (item.type === 'apnea') return Object.hasOwn(apnea,item.category) && (staticApnea(item.category) ?
        time(item.seconds) && item.distance === undefined : num(item.distance,.01) && item.seconds === undefined)
      return num(item.distance,.01) && time(item.seconds) && effort(item.effort)
    })
}
