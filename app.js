import { read, save } from './database.js'
import { connect, disconnect, equal, syncNow } from './sync.js'
import { types, apnea, styles, groups, muscles, defaultMuscles, initial, staticApnea, metrics, sorted, volume, points, valid } from './model.js'

const screen = document.querySelector('#screen')
const notice = document.querySelector('#notice')
const dateFmt = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'})
const dayFmt = new Intl.DateTimeFormat('pt-BR',{dateStyle:'full'})
const num = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2})
const fmt = value => num.format(value)
const clock = seconds => `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`
const valueLabel = (value,unit) => value == null ? '—' : unit === 's' ? clock(value) : `${fmt(value)} ${unit}`
const local = date => {
  const time = new Date(date)
  return new Date(time-time.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
const esc = value => String(value ?? '').replace(/[&<>"']/g,ch => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[ch])
const title = (name,label='') => `${label ? `<p class="eyebrow">${esc(label)}</p>` : ''}<h1 tabindex="-1">${esc(name)}</h1>`
const field = (name,label,value='',attrs='',type='number') =>
  `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`
const select = (name,label,items,value,required='') => `<label>${label}<select name="${name}" ${required}>
  ${items.map(([key,text]) => `<option value="${esc(key)}" ${key===value?'selected':''}>${esc(text)}</option>`).join('')}
  </select></label>`
const pairs = values => values.map(value => [value,value])
const card = (label,value) => `<article class="panel"><small>${esc(label)}</small><strong class="metric">${esc(value)}</strong></article>`
const saveButton = label => `<button class="primary">${label}</button>`
const action = (name,label,key='') => `<button type="button" data-action="${name}" data-key="${esc(key)}">${label}</button>`
const positive = 'min="0.01" step="0.01" required'
const effortField = (name,label,value) => field(name,label,value,'min="0" max="10" step="0.5"')
const nameField = (label,value) => field('name',label,value,'required maxlength="100"','text')
const activityCopy = ['Street Lifting, musculação e calistenia','Distância, tempo e ritmo por km',
  'Distância, tempo e ritmo por 100 m','Estática e dinâmica','Histórico de pesagens']
const tiles = `<div class="grid">${Object.entries(types).map(([key,label],index) =>
  `<button type="button" class="tile" data-action="activity" data-key="${key}"><strong>${label}</strong><small>${activityCopy[index]}</small></button>`
).join('')}</div>`

let state, timer
let view = 'Início'
let activity = 'force'
let editing = null
let routine = ''
let lastExercise = ''
let forceGroup = ''
let forceRecord = null
let lastSet = null
const forceGroups = ['Push', 'Pull', 'Legs', 'Core']
let filter = ''
let metric = 'apnea:dry'
let busy = false
let syncConfig, syncTimer
let syncMessage = ''
let planTarget = null

function say(message) {
  clearTimeout(timer)
  notice.textContent = message
  timer = setTimeout(() => { notice.textContent = '' },4500)
}

const exerciseName = key => state.exercises.find(item => item.id===key)?.name ?? 'Exercício'
const recordName = item => item.type==='force' ? exerciseName(item.exercise) :
  item.type==='apnea' ? apnea[item.category] : types[item.type]
const exerciseInfo = item => state.exercises.find(exercise => exercise.id===item.exercise)
const movementFor = item => item.movement ?? exerciseInfo(item)?.group ?? '—'
const musclesFor = item => item.muscles ?? exerciseInfo(item)?.muscles ??
  defaultMuscles(exerciseInfo(item)?.name,movementFor(item))
const maxPoint = entries => entries.length ? Math.max(...entries.map(point => point.value)) : null
const metricInfo = key => metrics(state).find(([option]) => option===key)
const setText = set => `${fmt(set.load)} kg × ${set.reps}${set.holdSeconds == null ? '' : ` · Isometria ${set.holdSeconds} s`}`

function durationFields(seconds) {
  return `<div class="fields">
    ${field('minutes','Minutos',seconds==null?'':Math.floor(seconds/60),'min="0" step="1" required')}
    ${field('seconds','Segundos',seconds==null?0:seconds%60,'min="0" max="59" step="1" required')}</div>`
}

const planDays=[
  ['Empurrada principal · puxada secundária',[['Paralelas com peso','Principal'],['Barra fixa com peso','Secundário'],['Supino reto','Terciário']]],
  ['Puxada principal · empurrada secundária',[['Barra fixa com peso','Principal'],['Paralelas com peso','Secundário'],['Rosca direta','Terciário']]],
  ['Pernas e core principal',[['Agachamento livre','Principal'],['Ab wheel','Secundário'],['Levantamento terra','Terciário']]],
  ['Empurrada e puxada · volume',[['Paralelas com peso','Terciário'],['Barra fixa com peso','Terciário'],['Elevação lateral','Terciário']]],
  ['Puxada de suporte · empurrada secundária',[['Barra fixa com peso','Secundário'],['Paralelas com peso','Secundário'],['Remada curvada','Terciário']]],
  ['Pernas e core secundário',[['Agachamento livre','Secundário'],['Elevação de pernas','Secundário'],['Panturrilha','Terciário']]]
]
const planPhases=[
  ['Hipertrofia','2 × 7–8 · RPE 10','Construção de volume'],
  ['Condicionamento','4 × 4–5 · RPE 8','Trabalho submáximo'],
  ['Força máxima específica','4–5 singles · RPE 9','Back-off: 1–2 × 5 · RPE 9'],
  ['Força submáxima pesada','3 × 3 · RPE 9–10','Back-off: 1–2 × 8'],
  ['Deload','3 × 3 · RPE 7–8','Carga e volume reduzidos']
]
function activePlanWeek(plan){
  const start=Date.parse(plan.startDate+'T00:00:00Z')
  return Math.max(1,Math.min(5,Math.floor((Date.now()-start)/604800000)+1))
}
function planView(){
  if(!state.plan)return title('Planejar ciclo','6 dias · 5 semanas')+
    '<p class="muted">Ative a estrutura de seis sessões. Cada exercício poderá ser registrado no histórico, associado à semana e ao dia do ciclo.</p>'+
    '<form id="plan-setup" class="panel">'+nameField('Nome do ciclo','Street lifting · 6 dias')+
    '<div class="fields">'+field('planStart','Início da semana 1',new Date().toISOString().slice(0,10),'required','date')+
    field('planBodyWeight','Peso corporal (kg)',state.records.find(item=>item.type==="weight")?.weight??70,'min="1" step="0.1" required')+'</div>'+
    '<h2>Divisão semanal sugerida</h2>'+planDays.map((session,index)=>'<p class="plan-row"><strong>Dia '+(index+1)+'</strong> · '+esc(session[0])+'</p>').join('')+
    '<p class="muted">Esta divisão é um ponto de partida. Registre também acessórios pela opção Treino. Para exercícios com peso corporal, registre no campo de carga somente o peso adicional; o peso corporal de referência fica guardado no ciclo.</p>'+
    '<div class="actions">'+saveButton('Ativar ciclo')+'</div></form>'
  const plan=state.plan,week=activePlanWeek(plan),phase=planPhases[week-1]
  const monday=Date.parse(plan.startDate+'T00:00:00Z')+(week-1)*604800000
  const historyByCycle=new Map()
  state.records.filter(item=>item.type==='force'&&item.planWeek===week&&item.planCycle).forEach(item=>{
    const group=historyByCycle.get(item.planCycle)??{date:item.date,sets:0,entries:0}
    group.date=item.date>group.date?item.date:group.date
    group.sets+=item.sets.length;group.entries++
    historyByCycle.set(item.planCycle,group)
  })
  const cycleHistory=[...historyByCycle.entries()].sort((a,b)=>b[1].date.localeCompare(a[1].date))
  const comparison=cycleHistory.length>1?'<section class="panel"><h2>Comparação da semana '+week+'</h2>'+
    cycleHistory.slice(0,4).map(([cycle,summary],index)=>'<p>'+(cycle===plan.cycleId?'Ciclo atual':'Ciclo anterior')+
      ' · '+new Date(summary.date).toLocaleDateString('pt-BR')+' · '+summary.sets+' séries registradas</p>').join('')+'</section>':''
  return title(plan.name,'Ciclo de 5 semanas')+'<div class="grid">'+card('Semana',week+' de 5')+
    card('Fase',phase[0])+card('Peso corporal de referência',fmt(plan.bodyWeight)+' kg')+'</div>'+
    '<section class="panel"><h2>Alvo do movimento principal</h2><p>'+esc(phase[1])+'</p><p class="muted">'+esc(phase[2])+
    '</p><p class="muted">Compare a semana equivalente entre ciclos. A carga registrada para a barra, paralelas ou agachamento é o peso adicional; o peso corporal de referência é exibido separadamente.</p></section>'+comparison+
    '<div class="actions">'+action('restart-plan','Iniciar novo ciclo')+action('remove-plan','Desativar ciclo')+'</div>'+
    planDays.map((session,day)=>'<section class="panel plan-day"><h2>Dia '+(day+1)+' · '+esc(session[0])+'</h2>'+
    '<p class="muted">Semana '+week+' · '+new Date(monday+day*86400000).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})+'</p>'+
    session[1].map((slot,index)=>{
      const exercise=state.exercises.find(item=>item.name===slot[0]&&item.active)
      const record=state.records.find(item=>item.type==='force'&&item.planCycle===plan.cycleId&&item.planWeek===week&&item.planDay===day&&item.planSlot===index)
      const text=slot[1]==='Principal'?phase[1]:slot[1]==='Secundário'?'3 × 5 · RPE 8 (sugestão editável)':'2 × 10 · RPE 8 (sugestão editável)'
      return '<div class="split plan-row"><span><strong>'+esc(slot[0])+'</strong><small> · '+esc(slot[1])+' · '+esc(text)+'</small></span>'+
        (record?'<span class="plan-status">Registrado · '+record.sets.length+' séries</span>':
        exercise?action('plan-log','Registrar',day+':'+index):'<small>Adicione este exercício à biblioteca para registrar.</small>')+'</div>'
    }).join('')+'</section>').join('')
}

function home() {
  const now = new Date()
  const week = new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getDay()+6)%7)
  const month = new Date(now.getFullYear(),now.getMonth(),1)
  const records = sorted(state.records).filter(item => new Date(item.date)<=now)
  const days = new Set(records.filter(item => item.type!=='weight' && new Date(item.date)>=week)
    .map(item => local(item.date).slice(0,10)))
  const total = type => records.filter(item => item.type===type && new Date(item.date)>=month)
    .reduce((sum,item) => sum+item.distance,0)
  return title('Meu desempenho',dayFmt.format(now))+`<div class="grid">
    ${card('Peso corporal',valueLabel(records.find(item => item.type==='weight')?.weight,'kg'))}
    ${card('Dias de treino nesta semana',days.size)}${card('Corrida no mês',valueLabel(total('run'),'km'))}
    ${card('Natação no mês',valueLabel(total('swim'),'m'))}</div>
    <h2>Iniciar treinamento</h2>${tiles}<h2>Minhas metas</h2>${goalCards()}`
}

function exerciseField(items,value) {
  return select('exercise','Exercício',[['','Selecione…'],...items.map(item => [item.id,`${item.name} · ${item.group}`])],value,'required')
}

function setRow(set={}) {
  return `<fieldset class="set"><legend>Série</legend><div class="fields">
    ${field('load','Carga (kg)',set.load ?? '', 'min="0" step="0.01" required')}
    ${field('reps','Repetições',set.reps,'min="1" step="1" required')}
    ${field('holdSeconds','Isometria (segundos, opcional)',set.holdSeconds ?? '', 'min="1" max="86400" step="1"')}
    ${select('scale','Escala',pairs(['RPE','RIR']),set.scale)}
    ${effortField('effort','Esforço (opcional)',set.effort)}</div>
    ${action('remove-set','Remover série')}</fieldset>`
}

function apneaFields(category,record) {
  const previous = record?.category===category ? record : undefined
  return staticApnea(category) ? durationFields(previous?.seconds) :
    field('distance','Distância (m)',previous?.distance,positive)
}

function apneaCards() {
  return `<h2>Recordes pessoais</h2><div class="grid">${Object.entries(apnea).map(([key,label]) =>
    card(label,valueLabel(maxPoint(points(state,`apnea:${key}`)),staticApnea(key)?'s':'m'))).join('')}</div>`
}

function available() {
  const selected = state.routines.find(item => item.id===routine)
  return state.exercises.filter(item => item.id===editing?.exercise ||
    item.active && (!selected || selected.exercises.includes(item.id)))
}

function forcePicker() {
  const options = available().filter(item => item.group === forceGroup)
  return title(forceGroup ? forceGroups[groups.indexOf(forceGroup)] : 'Treino de força') +
    select('routine','Organização',[['','Treino livre'],...state.routines.map(item => [item.id,item.name])],routine) +
    `<div class="grid">${groups.map((group,index) => `<button class="tile" data-action="force-group" data-key="${group}" aria-pressed="${group===forceGroup}">
      <strong>${forceGroups[index]}</strong><small>${group}</small></button>`).join('')}</div>` +
    (forceGroup ? `<h2>Exercícios</h2><div class="grid">${options.map(item =>
      `<button class="tile" data-action="force-exercise" data-key="${esc(item.id)}"><strong>${esc(item.name)}</strong></button>`
    ).join('') || '<p class="muted">Nenhum exercício ativo nesta categoria.</p>'}</div>` : '') +
    '<button data-view="Fichas">Fichas de treino</button>'
}

function training() {
  let fields
  const plannedTarget=planTarget ? (planTarget.role==='Principal' ? [
    {sets:2,reps:8,effort:10},{sets:4,reps:5,effort:8},{sets:5,reps:1,effort:9},{sets:3,reps:3,effort:9.5},{sets:3,reps:3,effort:7.5}
  ][planTarget.week-1] : planTarget.role==='Secundário' ? {sets:3,reps:5,effort:8} : {sets:2,reps:10,effort:8}) : null
  const initialSets=planTarget ? (planTarget.role==='Principal' && planTarget.week===3 ? [...Array.from({length:5},()=>({load:'',reps:1,effort:9,scale:'RPE'})),{load:'',reps:5,effort:9,scale:'RPE'}] : planTarget.role==='Principal' && planTarget.week===4 ? [...Array.from({length:3},()=>({load:'',reps:3,effort:9.5,scale:'RPE'})),{load:'',reps:8,effort:null,scale:'RPE'}] : Array.from({length:plannedTarget.sets},()=>({load:'',reps:plannedTarget.reps,effort:plannedTarget.effort,scale:'RPE'}))) : [lastSet ?? {}]
  if (activity==='force') {
    const exercises = available()
    fields = `${editing ? '' : action('back-force','Trocar exercício')}
      ${select('category','Modalidade',pairs(styles),editing?.category ?? forceRecord?.category,forceRecord?'disabled':'')}
      ${editing ? exerciseField(exercises,editing.exercise) : `<input type="hidden" name="exercise" value="${esc(lastExercise)}">`}
      <div id="reference"></div>
      ${forceRecord ? `<section class="panel"><h2>Séries salvas</h2>${forceRecord.sets.map((set,index) =>
        `<div class="split"><span>Série ${index+1} · ${esc(setText(set))}${set.effort==null?'':` · ${esc(set.scale)} ${fmt(set.effort)}`}</span>
        ${action('remove-saved-set','Remover',String(index))}</div>`).join('')}</section>` : ''}
      <div id="sets">${(editing?.sets ?? initialSets).map(setRow).join('')}</div>
      ${editing || planTarget ? action('add-set','Adicionar série') : ''}`
  } else if (activity==='apnea') {
    fields = select('category','Modalidade e ambiente',Object.entries(apnea),editing?.category) +
      `<div id="apnea-fields">${apneaFields(editing?.category ?? 'dry',editing)}</div>`
  } else if (activity==='weight') {
    fields = field('weight','Peso (kg)',editing?.weight,positive)
  } else {
    fields = field('distance',activity==='run'?'Distância (km)':'Distância (m)',editing?.distance,positive) +
      durationFields(editing?.seconds)+effortField('effort','RPE (opcional)',editing?.effort)
  }
  return title(editing?'Editar registro':activity==='force'?exerciseName(lastExercise):types[activity],planTarget ? 'Semana '+planTarget.week+' · '+planTarget.phase[0] : 'Registro de treino') +
    (activity==='apnea'?apneaCards():'') +
    `<form id="training" class="panel">${fields}
    <details ${editing?'open':''}><summary>Data e observações</summary>
    ${field('date','Data e horário',local(editing?.date ?? forceRecord?.date ?? Date.now()),'required','datetime-local')}
    <label>Observações (opcional)<textarea name="notes" rows="2">${esc(editing?.notes ?? forceRecord?.notes)}</textarea></label></details>
    <div class="actions">${saveButton(planTarget ? 'Salvar treino' : activity==='force' && !editing ? 'Salvar série' : 'Salvar registro')}
    ${forceRecord ? action('back-force','Concluir exercício') : ''}</div></form>
    ${activity==='force'?'<button data-view="Fichas">Fichas de treino</button>':''}`
}

function reference() {
  const key = screen.querySelector('[name="exercise"]').value
  const records = sorted(state.records.filter(item => item.type==='force' && item.exercise===key &&
    item.id!==editing?.id && item.id!==forceRecord?.id))
  const best = records.flatMap(item => item.sets).reduce((best,set) =>
    !best || set.load>best.load || set.load===best.load && set.reps>best.reps ? set : best,null)
  screen.querySelector('#reference').innerHTML = records.length ? `<div class="grid">
    ${card('Último treino',records[0].sets.map(setText).join(' · '))}${card('Recorde pessoal',setText(best))}</div>` :
    key ? '<p class="muted">Primeiro registro deste exercício.</p>' : ''
}

function summary(item) {
  if (item.type==='force') return item.sets.map(set =>
    setText(set)+(set.effort==null?'':` (${set.scale} ${fmt(set.effort)})`)).join(' · ')+` · Volume ${fmt(volume(item))} kg`
  if (item.type==='apnea') return item.seconds ? clock(item.seconds) : valueLabel(item.distance,'m')
  if (item.type==='weight') return valueLabel(item.weight,'kg')
  const running = item.type==='run'
  return `${valueLabel(item.distance,running?'km':'m')} · ${clock(item.seconds)} ·
    ${clock(Math.round(item.seconds/item.distance*(running?1:100)))} /${running?'km':'100 m'}`+
    (item.effort==null?'':` · RPE ${fmt(item.effort)}`)
}

function weeklyForceHistory() {
  const byWeek = new Map()
  state.records.filter(item => item.type==='force').forEach(item => {
    const date = new Date(item.date)
    const start = new Date(date.getFullYear(),date.getMonth(),date.getDate())
    start.setDate(start.getDate()-(start.getDay()+6)%7)
    const key = local(start).slice(0,10)
    if (!byWeek.has(key)) byWeek.set(key,{start,records:[]})
    byWeek.get(key).records.push(item)
  })
  const weeks = [...byWeek.entries()].sort(([a],[b]) => a.localeCompare(b))
  if (!weeks.length) return '<section class="panel"><h2>Séries semanais de força</h2>'+
    '<p class="muted">Registre um treino de força para acompanhar suas séries por semana.</p></section>'

  const dateRange = new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short'})
  const summaries = weeks.map(([key,week],index) => {
    const movementTotals = Object.fromEntries(groups.map(group => [group,0]))
    const muscleTotals = Object.fromEntries(muscles.map(muscle => [muscle,0]))
    const exerciseTotals = new Map()
    let totalSets = 0
    week.records.forEach(item => {
      const exercise = exerciseInfo(item)
      const count = item.sets.length
      const movement = movementFor(item)
      const workedMuscles = musclesFor(item)
      totalSets += count
      if (Object.hasOwn(movementTotals,movement)) movementTotals[movement] += count
      workedMuscles.forEach(muscle => {
        if (Object.hasOwn(muscleTotals,muscle)) muscleTotals[muscle] += count
      })
      const current = exerciseTotals.get(item.exercise) ?? {
        name:exercise?.name ?? 'Exercício removido', movement, sets:0, muscles:new Set()
      }
      current.sets += count
      workedMuscles.forEach(muscle => current.muscles.add(muscle))
      exerciseTotals.set(item.exercise,current)
    })
    const end = new Date(week.start)
    end.setDate(end.getDate()+6)
    const range = dateRange.format(week.start)+' – '+dateRange.format(end)+' '+end.getFullYear()
    const muscleCards = muscles.filter(muscle => muscleTotals[muscle] > 0)
      .map(muscle => card(muscle,muscleTotals[muscle])).join('')
    const exerciseRows = [...exerciseTotals.values()]
      .sort((a,b) => b.sets-a.sets || a.name.localeCompare(b.name))
      .map(item => '<div class="exercise-row"><div class="split">'+
        '<strong>'+esc(item.name)+'</strong><strong>'+item.sets+' '+(item.sets===1?'série':'séries')+'</strong></div>'+
        '<small>'+esc(item.movement)+' · '+esc([...item.muscles].join(', ') || 'Musculatura não definida')+'</small></div>').join('')
    return {number:index+1,range,totalSets,movementTotals,muscleCards,exerciseRows,latest:key===weeks.at(-1)[0]}
  }).reverse()

  return '<section><h2>Séries semanais de força</h2>'+
    '<p class="muted">Cada período vai de segunda a domingo e é numerado desde a primeira semana com registros. '+
    'Uma série conta para cada musculatura selecionada no exercício; por isso, os subtotais musculares se sobrepõem.</p>'+
    summaries.map(week => '<details class="panel weekly-summary" '+(week.latest?'open':'')+'>'+
      '<summary>Semana '+week.number+' · '+esc(week.range)+'</summary>'+
      '<div class="grid">'+card('Total de séries',week.totalSets)+'</div>'+
      '<h3>Séries por movimento</h3><div class="grid">'+groups.map(group =>
        card(group,week.movementTotals[group])).join('')+'</div>'+
      '<h3>Séries por musculatura</h3>'+
      '<div class="grid">'+(week.muscleCards || '<p class="muted">Sem musculatura classificada.</p>')+'</div>'+
      '<details><summary>Detalhamento por exercício</summary>'+
        '<div class="exercise-breakdown">'+week.exerciseRows+'</div>'+
      '</details></details>').join('')+'</section>'
}

function history() {
  const records = sorted(state.records.filter(item => !filter || item.type===filter))
  return title('Histórico')+select('filter','Modalidade',[['','Todas'],...Object.entries(types)],filter)+
    (!filter || filter==='force'?weeklyForceHistory():'')+
    (records.map(item => '<article class="panel">'+
      '<div class="split"><h2>'+esc(recordName(item))+'</h2><small>'+dateFmt.format(new Date(item.date))+'</small></div>'+
      '<p>'+esc(summary(item))+'</p>'+
      (item.type==='force'?'<small>'+esc(item.category)+' · '+esc(movementFor(item))+' · '+esc(musclesFor(item).join(', '))+'</small>':'')+
      (item.notes?'<p class="muted note">'+esc(item.notes)+'</p>':'')+
      '<div class="actions">'+action('edit','Editar',item.id)+action('delete-record','Excluir',item.id)+'</div>'+
    '</article>').join('') || '<p class="muted">Nenhum registro por aqui.</p>')
}

function chart(entries,unit) {
  const low = Math.min(...entries.map(item => item.value))
  const high = maxPoint(entries)
  const coords = entries.map(({value},index) => [
    entries.length===1?300:24+index*552/(entries.length-1), high===low?75:128-(value-low)/(high-low)*105
  ])
  return `<svg class="chart" viewBox="0 0 600 150" role="img" aria-label="Evolução dos valores listados abaixo">
    <path d="M24 23H576M24 75H576M24 128H576" stroke="#344151"></path>
    <polyline points="${coords.map(pair => pair.join(',')).join(' ')}" stroke="currentColor" stroke-width="3" fill="none"></polyline>
    ${coords.length<=40?coords.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="4" fill="currentColor"></circle>`).join(''):''}
    </svg><small>${valueLabel(low,unit)} a ${valueLabel(high,unit)}</small>`
}

function forceStats() {
  const today = new Date()
  const week = new Date(today.getFullYear(),today.getMonth(),today.getDate()-(today.getDay()+6)%7)
  const month = new Date(today.getFullYear(),today.getMonth(),1)
  const entries = state.records.filter(item => item.type==='force' && new Date(item.date)<=today)
  const weekly = entries.filter(item => new Date(item.date)>=week)
  const monthly = entries.filter(item => new Date(item.date)>=month)
  const total = list => valueLabel(list.reduce((sum,item) => sum+volume(item),0),'kg')
  return `<h2>Treino de força</h2><div class="grid">${card('Volume semanal',total(weekly))}${card('Volume mensal',total(monthly))}</div>
    <h2>Séries por grupo nesta semana</h2><div class="grid">${groups.map(group => card(group,weekly
      .filter(item => state.exercises.find(exercise => exercise.id===item.exercise)?.group===group)
      .reduce((sum,item) => sum+item.sets.length,0))).join('')}</div>`
}

function evolution() {
  if (!metricInfo(metric)) metric = 'apnea:dry'
  const [,label,unit] = metricInfo(metric)
  const entries = points(state,metric)
  const [type,exercise] = metric.split(':')
  const strength = type==='force' ? sorted(state.records.filter(item => item.exercise===exercise)) : []
  const estimate = strength.flatMap(item => item.sets).filter(set => set.load>0 && set.reps<=10)
    .reduce((best,set) => Math.max(best,set.reps===1?set.load:set.load*(1+set.reps/30)),0)
  return title('Evolução')+select('metric','Indicador',metrics(state),metric)+
    `<section class="panel"><h2>${esc(label)}</h2><div class="grid">
    ${card('Último registro',valueLabel(entries.at(-1)?.value,unit))}
    ${card(type==='weight'?'Maior peso registrado':'Melhor registro',valueLabel(maxPoint(entries),unit))}
    ${type==='force'?card('1RM estimado · carga registrada',valueLabel(estimate||null,'kg')):''}</div>
    ${entries.length?chart(entries,unit)+`<details><summary>Ver valores registrados</summary><ul>${[...entries].reverse().map(point =>
      `<li>${dateFmt.format(new Date(point.date))} · ${valueLabel(point.value,unit)}</li>`).join('')}</ul></details>`:
      '<p class="muted">Registre um resultado para acompanhar a evolução.</p>'}</section>
    ${strength.length?`<section class="panel"><h2>Comparar sessões recentes</h2>${strength.slice(0,2).map(item =>
      `<p><small>${dateFmt.format(new Date(item.date))}</small><br>${esc(summary(item))}</p>`).join('')}</section>`:''}
    ${forceStats()}`
}

function goalCards(manage=false) {
  return state.goals.map(item => {
    const [,,unit] = metricInfo(item.metric)
    const entries = points(state,item.metric)
    const current = item.metric==='weight' ? entries.at(-1)?.value : maxPoint(entries)
    const ratio = current==null ? 0 : item.down ? item.target/current : current/item.target
    const percent = Math.round(Math.min(ratio,1)*100)
    return `<article class="panel"><div class="split"><h3>${esc(item.name)}</h3><strong>${percent}%</strong></div>
      <progress max="100" value="${percent}" aria-label="${esc(item.name)}"></progress>
      <small>${valueLabel(current,unit)} / ${valueLabel(item.target,unit)}</small>
      ${manage?`<div class="actions">${action('delete-goal','Excluir meta',item.id)}</div>`:''}</article>`
  }).join('') || '<p class="muted">Nenhuma meta cadastrada.</p>'
}

function goalTarget(key) {
  const [,,unit] = metricInfo(key)
  return unit==='s'?durationFields():field('target',`Valor desejado (${unit})`,'',positive)+
    (key==='weight'?select('direction','Objetivo',[['up','Atingir ou superar'],['down','Atingir ou reduzir']]):'')
}

function goals() {
  return title('Metas')+goalCards(true)+`<form class="panel" id="goal"><h2>Nova meta</h2>
    ${nameField('Nome')}${select('goalMetric','Indicador',metrics(state),'run')}
    <div id="goal-target">${goalTarget('run')}</div>${saveButton('Salvar meta')}</form>`
}

function routines() {
  const active = state.exercises.filter(item => item.active)
  return title('Fichas de treino')+state.routines.map(item => `<article class="panel"><h2>${esc(item.name)}</h2>
    <p class="muted">${item.exercises.map(exerciseName).map(esc).join(' · ')}</p><div class="actions">
    ${action('routine','Usar ficha',item.id)}${action('delete-routine','Excluir ficha',item.id)}</div></article>`).join('')+
    `<form class="panel" id="routine"><h2>Nova ficha</h2>${nameField('Nome da ficha')}
    <div id="routine-exercises">${exerciseField(active)}</div>
    <div class="actions">${action('add-exercise','Adicionar exercício')}${saveButton('Salvar ficha')}</div></form>`
}

function muscleField(selected=[]) {
  return '<label>Musculaturas trabalhadas<select name="muscles" multiple required size="6">'+
    muscles.map(muscle => '<option value="'+esc(muscle)+'"'+(selected.includes(muscle)?' selected':'')+'>'+esc(muscle)+'</option>').join('')+
    '</select><small>Selecione uma ou mais musculaturas. Uma série será contada em cada opção.</small></label>'
}

function exerciseForm(item) {
  const group = item?.group ?? groups[0]
  const selectedMuscles = item?.muscles ?? defaultMuscles(item?.name,group)
  return '<form data-exercise="'+esc(item?.id)+'">'+nameField('Nome',item?.name)+
    select('group','Grupo de movimento',pairs(groups),group)+muscleField(selectedMuscles)+
    (item?select('active','Status',[['active','Ativo'],['inactive','Desativado']],item.active?'active':'inactive'):'')+
    saveButton(item?'Salvar alterações':'Cadastrar')+'</form>'
}

function dataView() {
  return title('Gerenciar dados')+`<section class="panel"><h2>Sincronização entre aparelhos</h2>
    <p class="muted" id="sync-status" role="status">${esc(syncStatus())}</p>
    ${syncConfig?.token ? `<div class="actions">${action('sync-now','Sincronizar agora')}
      ${action('disconnect-sync','Desconectar aparelho')}</div>` : `<form id="sync-login">
      <p>Configure um token refinado do GitHub em cada aparelho. Escolha somente o repositório privado
      <strong>street-lifting-coder-log-sync</strong> e permita <strong>Contents: Read and write</strong>.</p>
      <p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Criar token no GitHub</a></p>
      ${field('token','Token do GitHub','','required autocomplete="off" spellcheck="false"','password')}
      ${saveButton('Ativar neste aparelho')}</form>`}</section>
    <section class="panel"><h2>Backup e restauração</h2>
    <p class="muted">Os registros ficam neste navegador. Exporte um backup para levar os dados a outro dispositivo.</p>
    <div class="actions">${action('export','Exportar backup')}${action('import','Restaurar backup')}</div>
    <input type="file" accept=".json,application/json" hidden id="backup-file"></section>
    <section class="panel"><h2>Novo exercício</h2>${exerciseForm()}</section>
    <section class="panel"><h2>Biblioteca de exercícios</h2>${state.exercises.map(item =>
    `<details><summary>${esc(item.name)}${item.active?'':' (desativado)'}</summary>${exerciseForm(item)}</details>`).join('')}</section>`
}

function syncStatus() {
  if (syncMessage) return syncMessage
  if (!syncConfig?.token) return 'Sincronização desativada neste aparelho.'
  if (!navigator.onLine) return 'Sem internet. Os dados continuam salvos neste aparelho.'
  return syncConfig.syncedAt ? `Última sincronização: ${dateFmt.format(new Date(syncConfig.syncedAt))}.` :
    'Aguardando a primeira sincronização.'
}

function updateSyncStatus() {
  const label = screen.querySelector('#sync-status')
  if (label) label.textContent = syncStatus()
}

async function refreshSync() {
  if (busy) {
    scheduleSync()
    return
  }
  if (!syncConfig?.token || !navigator.onLine) {
    updateSyncStatus()
    return
  }
  try {
    const result = await syncNow()
    if (!result || !syncConfig?.token || result.sync.revision !== syncConfig.revision) return
    syncConfig = result.sync
    syncMessage = ''
    if (!busy && !equal(state, result.state)) {
      state = result.state
      if (['Início','Histórico','Evolução','Força'].includes(view) &&
          !(screen.contains(document.activeElement) &&
            document.activeElement.matches('select, input, textarea, button'))) render()
    }
  } catch (error) {
    syncMessage = error instanceof TypeError ? 'GitHub indisponível. Uma nova tentativa será feita automaticamente.' : error.message
  }
  updateSyncStatus()
}

function scheduleSync() {
  clearTimeout(syncTimer)
  syncTimer = setTimeout(refreshSync, 2500)
}

async function configureSync(token) {
  if (busy) return
  busy = true
  try {
    if (token) {
      await connect(token)
    } else {
      await disconnect()
    }
    syncConfig = (await read()).sync
    syncMessage = ''
    if (view==='Dados') render()
    if (token) scheduleSync()
  } catch (error) {
    syncMessage = error instanceof TypeError ? 'Não foi possível conectar ao GitHub. Verifique sua internet.' : error.message
    updateSyncStatus()
  } finally {
    busy = false
  }
}

function numberSets() {
  const sets = [...screen.querySelectorAll('.set')]
  sets.forEach((row,index) => {
    row.querySelector('legend').textContent = `Série ${(forceRecord?.sets.length ?? 0)+index+1}`
    row.querySelector('button').disabled = sets.length===1
  })
}

function render(focus=false) {
  const pages = { 'Início':home,'Plano':planView,'Treino':() => title('Escolher modalidade')+tiles, 'Força':forcePicker,'Registro':training,
    'Histórico':history,'Evolução':evolution,'Metas':goals,'Fichas':routines,'Dados':dataView }
  screen.innerHTML = pages[view]()
  document.querySelectorAll('nav button').forEach(button => {
    if (button.dataset.view=== (['Registro','Fichas','Força'].includes(view)?'Treino':view)) button.setAttribute('aria-current','page')
    else button.removeAttribute('aria-current')
  })
  if (view==='Registro' && activity==='force') {
    numberSets()
    reference()
  }
  if (focus) {
    screen.querySelector('h1').focus()
    window.scrollTo(0,0)
  }
}

function go(next) {
  view = next
  render(true)
}

async function update(fn,message,next=view,afterSave) {
  if (busy) return
  busy = true
  try {
    state = await save(current => {
      const draft = current ?? initial()
      fn(draft)
      if (!valid(draft)) throw new Error('Confira os campos e tente novamente.')
      return draft
    })
    afterSave?.()
    go(next)
    say(message)
    if (syncConfig?.token) scheduleSync()
  } catch (error) {
    say(error.message || 'Não foi possível salvar os dados.')
  } finally {
    busy = false
  }
}

function exportBackup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `street-lifting-backup-${local(Date.now()).slice(0,10)}.json`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url),3000)
}

function remove(collection,key,label) {
  if (confirm(`Excluir ${label}?`)) void update(draft => {
    draft[collection] = draft[collection].filter(item => item.id!==key)
  },'Excluído.')
}

document.addEventListener('click',event => {
  const button = event.target.closest('button')
  if (!button || !state || busy) return
  const {view:next,action:kind,key} = button.dataset
  if (next) go(next)
  switch (kind) {
    case 'plan-log': {
      const [day,slot]=key.split(':').map(Number)
      const plan=state.plan,week=activePlanWeek(plan),definition=planDays[day]?.[1][slot]
      const exercise=state.exercises.find(item=>item.name===definition?.[0]&&item.active)
      if(!exercise){say('Exercício não encontrado na biblioteca.');break}
      planTarget={cycle:plan.cycleId,week,day,slot,role:definition[1],phase:planPhases[week-1]}
      activity='force';lastExercise=exercise.id;forceRecord=null;lastSet=null;editing=null;go('Registro')
      break
    }
    case 'restart-plan':
      void update(draft=>{draft.plan.cycleId=id();draft.plan.startDate=new Date().toISOString().slice(0,10)},'Novo ciclo iniciado.','Plano')
      break
    case 'remove-plan':
      void update(draft=>{draft.plan=null},'Planejamento desativado.','Plano')
      break
    case 'activity':
    case 'routine':
      activity = kind==='routine'?'force':key
      routine = kind==='routine'?key:''
      editing = null
      forceRecord = null
      lastSet = null
      forceGroup = ''
      go(activity==='force'?'Força':'Registro')
      break
    case 'force-group':
      forceGroup = key
      go('Força')
      break
    case 'force-exercise':
      lastExercise = key
      forceRecord = null
      lastSet = null
      go('Registro')
      break
    case 'back-force':
      forceRecord = null
      lastSet = null
      planTarget = null
      go('Força')
      break
    case 'edit':
      editing = state.records.find(item => item.id===key)
      activity = editing.type
      routine = ''
      forceRecord = null
      lastSet = null
      go('Registro')
      break
    case 'delete-record': remove('records',key,'este registro'); break
    case 'delete-goal': remove('goals',key,'esta meta'); break
    case 'delete-routine': remove('routines',key,'esta ficha'); break
    case 'add-set':
      screen.querySelector('#sets').insertAdjacentHTML('beforeend',setRow())
      numberSets()
      screen.querySelector('.set:last-child input').focus()
      break
    case 'remove-set':
      button.closest('.set').remove()
      numberSets()
      screen.querySelector('[data-action="add-set"]').focus()
      break
    case 'remove-saved-set':
      if (forceRecord) {
        const index = Number(key)
        void update(draft => {
          const entry = draft.records.find(item => item.id===forceRecord.id)
          if (!entry || !Number.isInteger(index) || index<0 || index>=entry.sets.length) {
            throw new Error('Não foi possível localizar esta série.')
          }
          entry.sets.splice(index,1)
          if (!entry.sets.length) draft.records = draft.records.filter(item => item.id!==entry.id)
        },'Série removida.','Registro',() => {
          if (forceRecord.sets.length<=1) {
            forceRecord = null
            lastSet = null
          } else {
            forceRecord = {...forceRecord,sets:forceRecord.sets.filter((_,position)=>position!==index)}
            lastSet = forceRecord.sets.at(-1)
          }
        })
      }
      break
    case 'add-exercise':
      screen.querySelector('#routine-exercises').insertAdjacentHTML('beforeend',exerciseField(state.exercises.filter(item => item.active)))
      screen.querySelector('#routine-exercises label:last-child select').focus()
      break
    case 'export': exportBackup(); break
    case 'import': screen.querySelector('#backup-file').click(); break
    case 'sync-now': void refreshSync(); break
    case 'disconnect-sync': void configureSync(); break
  }
})

document.addEventListener('change',async event => {
  const control = event.target
  if (busy) return
  switch (control.name) {
    case 'exercise':
      if (view==='Registro') reference()
      break
    case 'category':
      if (activity==='apnea') screen.querySelector('#apnea-fields').innerHTML = apneaFields(control.value,editing)
      break
    case 'routine': {
      routine = control.value
      render()
      screen.querySelector('[name="routine"]').focus()
      break
    }
    case 'metric':
      metric = control.value
      render()
      screen.querySelector('[name="metric"]').focus()
      break
    case 'filter':
      filter = control.value
      render()
      screen.querySelector('[name="filter"]').focus()
      break
    case 'goalMetric':
      screen.querySelector('#goal-target').innerHTML = goalTarget(control.value)
      break
  }
  if (control.id==='backup-file' && control.files[0]) {
    try {
      const backup = JSON.parse(await control.files[0].text())
      if (!valid(backup)) throw new Error('O arquivo não é um backup válido do Coder Log.')
      if (!confirm(syncConfig?.token ?
        'Restaurar o backup e sincronizar a substituição dos dados com os outros aparelhos?' :
        'Restaurar o backup e substituir todos os dados locais?')) return
      metric = 'apnea:dry'
      await update(draft => {
        for (const key of ['records','goals','routines','exercises']) draft[key] = backup[key]
        draft.plan=backup.plan ?? null
      },'Backup restaurado.')
    } catch {
      say('Não foi possível ler um backup válido.')
    } finally {
      control.value = ''
    }
  }
})

const getSeconds = data => Number(data.get('minutes'))*60+Number(data.get('seconds'))
const optional = value => value===''?null:Number(value)
const id = () => crypto.randomUUID()

function submitTraining(data) {
  const date = data.get('date')
  const dateControl = screen.querySelector('[name="date"]')
  const timestamp = date===dateControl.defaultValue ? editing?.date ?? forceRecord?.date ?? new Date().toISOString() : new Date(date).toISOString()
  const record = { id:editing?.id ?? forceRecord?.id ?? id(), type:activity, date:timestamp, notes:data.get('notes').trim() }
  if (activity==='force') {
    const reps = data.getAll('reps')
    const efforts = data.getAll('effort')
    const scales = data.getAll('scale')
    const holdSeconds = data.getAll('holdSeconds')
    record.category = data.get('category') ?? forceRecord?.category
    record.exercise = data.get('exercise')
    const exercise = state.exercises.find(item => item.id===record.exercise)
    record.movement = editing?.movement ?? forceRecord?.movement ?? exercise?.group
    record.muscles = [...(editing?.muscles ?? forceRecord?.muscles ??
      exercise?.muscles ?? defaultMuscles(exercise?.name,exercise?.group))]
    if(planTarget) Object.assign(record,{planCycle:planTarget.cycle,planWeek:planTarget.week,planDay:planTarget.day,planSlot:planTarget.slot,planRole:planTarget.role})
    lastExercise = record.exercise
    record.sets = data.getAll('load').map((load,index) =>
      ({load:Number(load),reps:Number(reps[index]),effort:optional(efforts[index]),scale:scales[index],...(holdSeconds[index]===''?{}:{holdSeconds:Number(holdSeconds[index])})}))
    if (!editing && !planTarget) {
      const [nextSet] = record.sets
      void update(draft => {
        const previous = draft.records.find(item => item.id===record.id)
        if (forceRecord && !previous) throw new Error('Este exercício foi removido. Conclua e abra um novo registro.')
        record.sets = [...(previous?.sets ?? []), nextSet]
        draft.records = draft.records.filter(item => item.id!==record.id)
        draft.records.push(record)
      },'Série salva. Confira os valores da próxima série.','Registro',() => {
        forceRecord = record
        lastSet = nextSet
      })
      return
    }
  } else if (activity==='weight') {
    record.weight = Number(data.get('weight'))
  } else {
    if (activity==='apnea') record.category = data.get('category')
    if (data.has('distance')) record.distance = Number(data.get('distance'))
    if (data.has('minutes')) record.seconds = getSeconds(data)
    if (data.has('effort')) record.effort = optional(data.get('effort'))
  }
  if (record.seconds===0) {
    say('Informe uma duração maior que zero.')
    return
  }
  void update(draft => {
    draft.records = draft.records.filter(item => item.id!==record.id)
    draft.records.push(record)
  },'Registro salvo.',planTarget?'Plano':editing?'Histórico':'Registro',()=>{planTarget=null})
}

document.addEventListener('submit',event => {
  event.preventDefault()
  if (busy) return
  const form = event.target
  const data = new FormData(form)
  if (form.id==='sync-login') {
    const token = data.get('token').trim()
    if (token.startsWith('github_pat_')) void configureSync(token)
    else {
      syncMessage = 'Use um token refinado do GitHub (github_pat_…).'
      updateSyncStatus()
    }
    return
  }
  if (form.id==='plan-setup') {
    void update(draft=>{draft.plan={id:id(),cycleId:id(),name:data.get('name').trim(),startDate:data.get('planStart'),bodyWeight:Number(data.get('planBodyWeight'))}},'Ciclo ativado.','Plano')
    return
  }
  if (form.id==='training') {
    try { submitTraining(data) } catch { say('Confira a data e os valores informados.') }
    return
  }
  const name = data.get('name')?.trim()
  if (!name) {
    say('Informe um nome.')
    return
  }
  if (form.id==='goal') {
    const target = data.has('target')?Number(data.get('target')):getSeconds(data)
    void update(draft => draft.goals.push({
      id:id(),name,target,metric:data.get('goalMetric'),down:data.get('direction')==='down'
    }),'Meta salva.')
  } else if (form.id==='routine') {
    void update(draft => draft.routines.push({id:id(),name,exercises:[...new Set(data.getAll('exercise'))]}),'Ficha salva.')
  } else if (form.hasAttribute('data-exercise')) {
    void update(draft => {
      const existing = draft.exercises.find(item => item.id===form.dataset.exercise)
      const fields = {name,group:data.get('group'),muscles:data.getAll('muscles'),active:data.get('active')!=='inactive'}
      if (existing) Object.assign(existing,fields)
      else draft.exercises.push({...fields,id:id()})
    },'Exercício salvo.')
  }
})

try {
  const current = await read()
  state = current.state ?? initial()
  syncConfig = current.sync
  render()
  window.addEventListener('online', refreshSync)
  window.addEventListener('offline', updateSyncStatus)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshSync() })
  setInterval(() => { if (!document.hidden) void refreshSync() }, 60000)
  void refreshSync()
  navigator.serviceWorker?.register('./sw.js').catch(() => say('Modo offline indisponível neste navegador.'))
} catch {
  screen.innerHTML = title('Armazenamento indisponível')+
    '<p class="muted">Abra o aplicativo em um navegador com acesso ao armazenamento local e recarregue a página.</p>'
}
