import { read, save } from './database.js'
import { connect, disconnect, equal, syncNow } from './sync.js'
import { types, apnea, styles, groups, muscles, defaultMuscles, initial, staticApnea, metrics, sorted, volume, points, valid } from './model.js'
import { periodization } from './periodization.js'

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
const activityCopy = {force:'Street Lifting',apnea:'Tentativas, intervalos e recordes'}
const tiles = `<div class="grid">${['force','apnea'].map(key => [key,types[key]]).map(([key,label]) =>
  `<button type="button" class="tile" data-action="activity" data-key="${key}"><strong>${label}</strong><small>${activityCopy[key]}</small></button>`
).join('')}</div>`
const bodyweightTile = '<div class="panel"><h2>Peso corporal</h2><p class="muted">Registre e acompanhe suas pesagens separadamente dos treinos.</p>'+action('activity','Registrar peso','weight')+'</div>'

let state, timer, apneaTimer, apneaTimerInterval, apneaWakeLock, apneaAudioContex
let view = 'Força'
let activity = 'force'
let editing = null
let routine = ''
let lastExercise = ''
let forceGroup = ''
let forceRecord = null
let lastSet = null
const forceGroups = ['Pull', 'Push', 'Legs', 'Core']
const movementOrder = [groups[1],groups[0],groups[2],groups[3]]
let filter = ''
let historyPeriod = 'all'
let historyWeek = ''
let historyBy = 'movement'
let evolutionPeriod = 'all'
let planWeek = 1
let planPrescription = null
let metric = 'force:base-1-0'
let evolutionGroup = groups[1]
let busy = false
let syncConfig, syncTimer
let syncMessage = ''

function say(message) {
  clearTimeout(timer)
  notice.textContent = message
  timer = setTimeout(() => { notice.textContent = '' },4500)
}

const exerciseName = key => state.exercises.find(item => item.id===key)?.name ?? 'Exercício'
const exerciseRecency = item => Math.max(item.lastUsedAt ?? 0,item.createdAt ?? 0)
const recentFirst = items => [...items].sort((a,b) => exerciseRecency(b)-exerciseRecency(a))
const recordName = item => item.type==='force' ? exerciseName(item.exercise) :
  item.type==='apnea' ? apnea[item.category] : types[item.type]
const exerciseInfo = item => state.exercises.find(exercise => exercise.id===item.exercise)
const movementFor = item => item.movement ?? exerciseInfo(item)?.group ?? '—'
const musclesFor = item => item.muscles ?? exerciseInfo(item)?.muscles ??
  defaultMuscles(exerciseInfo(item)?.name,movementFor(item))
const maxPoint = entries => entries.length ? Math.max(...entries.map(point => point.value)) : null
const metricInfo = key => metrics(state).find(([option]) => option===key)
const setText = set => `${fmt(set.load)} kg × ${set.reps}${set.holdSeconds == null ? '' : ` · Isometria ${set.holdSeconds} s`}`
const defaultIncludesBodyweight = exercise => /barra fixa|paralela com peso|agachamento|afundo|flexão|flexao|levantamento terra/i.test(exercise?.name ?? '')
const usesBodyweight = exercise => typeof exercise?.includeBodyweight==='boolean'?
  exercise.includeBodyweight:defaultIncludesBodyweight(exercise)
const externalLoadLabel = exercise => /barra fixa|paralela com peso/i.test(exercise?.name ?? '')?
  'Carga adicional no cinto (kg)':/agachamento|levantamento terra/i.test(exercise?.name ?? '')?
    'Carga na barra (kg)':/afundo/i.test(exercise?.name ?? '')?'Carga nos halteres (kg)':'Carga externa (kg)'
const bodyweightNow = () => sorted(state.records.filter(item=>item.type==='weight'))[0]?.weight ?? null
function addedOneRm(exercise) {
  const bodyweight=bodyweightNow()
  const estimate=bodyweight?state.records.filter(item=>item.type==='force'&&item.exercise===exercise.id)
    .flatMap(item=>item.sets).filter(set=>set.reps<=10)
    .reduce((best,set)=>Math.max(best,(bodyweight+set.load)*(1+set.reps/30)-bodyweight),0):0
  const maximum=exercise?.oneRm??estimate
  return maximum?Math.round(maximum):null
}
function exerciseOneRm(exercise) {
  if (!exercise) return null
  if (usesBodyweight(exercise)) return addedOneRm(exercise)
  const estimate=state.records.filter(item=>item.type==='force'&&item.exercise===exercise.id)
    .flatMap(item=>item.sets).filter(set=>set.reps<=10)
    .reduce((best,set)=>Math.max(best,set.load*(1+set.reps/30)),0)
  const maximum=exercise.oneRm??estimate
  return maximum?Math.round(maximum):null
}
const periodChoices = [['all','Todo o período'],['week','Últimas 4 semanas'],
  ['cycle','Último ciclo · 4 semanas'],['cycles','3 ciclos · 12 semanas'],
  ['month3','Últimos 3 meses'],['month6','Últimos 6 meses']]
function periodStart(period) {
  const date=new Date()
  if (period==='week'||period==='cycle') date.setDate(date.getDate()-28)
  else if (period==='cycles') date.setDate(date.getDate()-84)
  else if (period==='month3') date.setMonth(date.getMonth()-3)
  else if (period==='month6') date.setMonth(date.getMonth()-6)
  else return new Date(0)
  return date
}

function durationFields(seconds) {
  return `<div class="fields">
    ${field('minutes','Minutos',seconds==null?'':Math.floor(seconds/60),'min="0" step="1" required')}
    ${field('seconds','Segundos',seconds==null?0:seconds%60,'min="0" max="59" step="1" required')}</div>`
}

function durationConfig(prefix,label) {
  return `<fieldset class="set"><legend>${esc(label)}</legend><div class="fields">
    ${field(prefix+'Minutes','Minutos','','min="0" step="1"')}
    ${field(prefix+'Seconds','Segundos','0','min="0" max="59" step="1"')}</div></fieldset>`
}

function home() {
  const now = new Date()
  const week = new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getDay()+6)%7)
  const month = new Date(now.getFullYear(),now.getMonth(),1)
  const records = sorted(state.records).filter(item => new Date(item.date)<=now)
  const days = new Set(records.filter(item => ['force','apnea'].includes(item.type) && new Date(item.date)>=week)
    .map(item => local(item.date).slice(0,10)))
  return title('Meu desempenho',dayFmt.format(now))+`<div class="grid">
    ${card('Peso corporal',valueLabel(records.find(item => item.type==='weight')?.weight,'kg'))}
    ${card('Dias de treino nesta semana',days.size)}${card('Sessões de apneia no mês',records.filter(item=>item.type==='apnea'&&new Date(item.date)>=month).length)}</div>
    <h2>Iniciar treinamento</h2>${tiles}${bodyweightTile}<h2>Minhas metas</h2>${goalCards()}`
}

function exerciseField(items,value) {
  return select('exercise','Exercício',[['','Selecione…'],...recentFirst(items).map(item => [item.id,`${item.name} · ${item.group}`])],value,'required')
}

function setRow(set={}) {
  const exercise=state?.exercises.find(item=>item.id===(editing?.exercise??lastExercise))
  const loadRequired=usesBodyweight(exercise)?'':'required'
  return `<fieldset class="set"><legend>Série</legend><div class="fields">
    ${field('load',usesBodyweight(exercise)?'Carga externa (kg, opcional)':'Carga (kg)',set.load ?? '', `min="0" step="1" ${loadRequired}`)}
    ${field('reps','Repetições',set.reps,'min="1" step="1" required')}
    ${field('holdSeconds','Isometria (segundos, opcional)',set.holdSeconds ?? '', 'min="1" max="86400" step="1"')}
    ${effortField('effort','RPE (opcional)',set.effort)}</div>
    ${action('remove-set','Remover série')}</fieldset>`
}

function apneaFields(category,record) {
  const previous = record?.category===category ? record : undefined
  const attempts=previous?.attempts?.length?previous.attempts:[{
    value:staticApnea(category)?previous?.seconds:previous?.distance,restSeconds:previous?0:60
  }]
  return `${category==='dry'?`<section class="panel"><h2>Treino de apneia estática seca</h2>
      <p class="muted">Monte as séries com o tempo de apneia e de ventilação que você definiu. Os tempos não aumentam automaticamente.</p>
      ${field('timerRounds','Séries','','min="1" max="100" step="1"')}
      <div class="fields">${durationConfig('timerTarget','Apneia por série')}${durationConfig('timerRest','Ventilação/descanso')}</div>
      <label class="check-label"><input type="checkbox" name="timerSound" checked> Sinais sonoros do cronômetro</label>
      <div class="actions">${action('start-apnea-timer','Iniciar treino')}</div><div id="apnea-timer-status"></div></section>`:''}
    <p class="muted">Cada série fica registrada no treino; o recorde considera a melhor série.</p>
    <div id="apnea-sets">${attempts.map((attempt,index)=>apneaSet(category,attempt,index)).join('')}</div>
    <div class="actions">${action('add-apnea-set','Adicionar série')}</div>`
}

function apneaSet(category,attempt={},index=0) {
  const staticMode=staticApnea(category)
  return `<fieldset class="set apnea-set"><legend>Série ${index+1}</legend>
    ${staticMode?`<div class="fields">${field('attemptMinutes','Apneia · minutos',attempt.value==null?'':Math.floor(attempt.value/60),'min="0" step="1" required')}
      ${field('attemptSeconds','Apneia · segundos',attempt.value==null?0:attempt.value%60,'min="0" max="59" step="1" required')}</div>`:
      field('attemptDistance','Distância (m)',attempt.value,positive)}
    ${field('restSeconds','Ventilação/descanso após a série (segundos)',attempt.restSeconds??60,'min="0" step="1" required')}
    ${action('remove-apnea-set','Remover série')}</fieldset>`
}

function apneaCards() {
  return `<h2>Recordes pessoais</h2><div class="grid">${Object.entries(apnea).map(([key,label]) =>
    card(label,valueLabel(maxPoint(points(state,`apnea:${key}`)),staticApnea(key)?'s':'m'))).join('')}</div>`
}

function numberApneaSets() {
  const sets=[...screen.querySelectorAll('.apnea-set')]
  sets.forEach((row,index)=>{
    row.querySelector('legend').textContent=`Série ${index+1}`
    row.querySelector('[data-action="remove-apnea-set"]').disabled=sets.length===1
  })
}

function stopApneaTimer() {
  clearInterval(apneaTimerInterval)
  apneaTimerInterval=null
  apneaTimer=null
  void apneaWakeLock?.release().catch(()=>{})
  apneaWakeLock=null
}

function playApneaBeep(frequency=760,duration=.12,delay=0) {
  if(!apneaTimer?.sound) return
  const AudioContextClass=window.AudioContext||window.webkitAudioContex
  if(!AudioContextClass) return
  try {
    apneaAudioContext??=new AudioContextClass()
    if(apneaAudioContext.state==='suspended') void apneaAudioContext.resume()
    const oscillator=apneaAudioContext.createOscillator()
    const gain=apneaAudioContext.createGain()
    const start=apneaAudioContext.currentTime+delay
    oscillator.type='sine'
    oscillator.frequency.value=frequency
    gain.gain.setValueAtTime(.0001,start)
    gain.gain.exponentialRampToValueAtTime(.13,start+.015)
    gain.gain.exponentialRampToValueAtTime(.0001,start+duration)
    oscillator.connect(gain)
    gain.connect(apneaAudioContext.destination)
    oscillator.start(start)
    oscillator.stop(start+duration+.02)
  } catch {}
}

function apneaTimerStatus() {
  const target=screen.querySelector('#apnea-timer-status')
  if(!target || !apneaTimer) return
  const phase=apneaTimer.phase
  const labels={prepare:'Prepare-se · apneia em',hold:'Apneia · tempo restante',rest:'Ventilação · tempo restante',done:'Treino cronometrado concluído'}
  const remaining=phase==='done'?0:Math.max(0,Math.ceil((apneaTimer.endAt-Date.now())/1000))
  const cue=phase==='prepare'&&[10,3,2,1].includes(remaining)?remaining:
    phase==='hold'&&[30,3,2,1].includes(remaining)?remaining:
    phase==='rest'&&[10,3,2,1].includes(remaining)?remaining:null
  const cueKey=cue==null?'':`${phase}:${cue}`
  if(cueKey&&cueKey!==apneaTimer.lastCue) {
    apneaTimer.lastCue=cueKey
    playApneaBeep(cue===1?920:cue===2?760:cue===3?640:cue===30?560:480)
  }
  if(phase==='hold'&&apneaTimer.lastPhase!=='hold') playApneaBeep(880,.2)
  if(phase==='rest'&&apneaTimer.lastPhase!=='rest') playApneaBeep(420,.18)
  apneaTimer.lastPhase=phase
  target.innerHTML=`<article class="panel"><strong class="metric">${labels[phase]} ${phase==='done'?'':clock(remaining)}</strong>
    ${phase==='done'?'':`<p>Série ${apneaTimer.round} de ${apneaTimer.rounds}</p>`}
    <div class="actions">${phase==='hold'?action('stop-apnea-attempt','Encerrar série'):''}
    ${phase==='done'?'':action('cancel-apnea-timer','Cancelar cronômetro')}</div></article>`
}

function setTimedAttempt(index,seconds) {
  const row=screen.querySelectorAll('.apnea-set')[index]
  if(!row) return
  row.querySelector('[name="attemptMinutes"]').value=Math.floor(seconds/60)
  row.querySelector('[name="attemptSeconds"]').value=seconds%60
  row.querySelector('[name="restSeconds"]').value=apneaTimer.res
}

function startApneaPhase(phase,duration) {
  apneaTimer.phase=phase
  apneaTimer.phaseStarted=Date.now()
  apneaTimer.endAt=Date.now()+duration*1000
  apneaTimerStatus()
}

function advanceApneaTimer() {
  if(!apneaTimer || Date.now()<apneaTimer.endAt) { apneaTimerStatus(); return }
  if(apneaTimer.phase==='prepare') {
    startApneaPhase('hold',apneaTimer.target)
  } else if(apneaTimer.phase==='hold') {
    setTimedAttempt(apneaTimer.round-1,apneaTimer.target)
    if(apneaTimer.rest>0) startApneaPhase('rest',apneaTimer.rest)
    else nextTimedAttempt()
  } else if(apneaTimer.phase==='rest') nextTimedAttempt()
}

function nextTimedAttempt() {
  if(apneaTimer.round>=apneaTimer.rounds) {
    apneaTimer.phase='done'
    apneaTimerStatus()
    clearInterval(apneaTimerInterval)
    apneaTimerInterval=null
    playApneaBeep(520,.16,0)
    playApneaBeep(660,.16,.22)
    playApneaBeep(880,.2,.44)
    return
  }
  apneaTimer.round++
  startApneaPhase('prepare',3)
}

function beginApneaTimer() {
  const roundsField=screen.querySelector('[name="timerRounds"]')
  const rounds=Number(roundsField?.value)
  const targetMinutes=Number(screen.querySelector('[name="timerTargetMinutes"]').value||0)
  const targetSeconds=Number(screen.querySelector('[name="timerTargetSeconds"]').value||0)
  const restMinutes=Number(screen.querySelector('[name="timerRestMinutes"]').value||0)
  const restSeconds=Number(screen.querySelector('[name="timerRestSeconds"]').value||0)
  const target=targetMinutes*60+targetSeconds
  const rest=restMinutes*60+restSeconds
  if(!Number.isSafeInteger(rounds)||rounds<1||rounds>100||!Number.isSafeInteger(target)||target<1||target>3600||
    !Number.isSafeInteger(rest)||rest<0||rest>3600||!Number.isSafeInteger(targetMinutes)||targetMinutes<0||
    !Number.isSafeInteger(targetSeconds)||targetSeconds<0||targetSeconds>59||!Number.isSafeInteger(restMinutes)||
    restMinutes<0||!Number.isSafeInteger(restSeconds)||restSeconds<0||restSeconds>59) {
    say('Informe as séries, o tempo de apneia e o de ventilação.')
    return
  }
  const category=screen.querySelector('[name="category"]').value
  if(category!=='dry') { say('O cronômetro está disponível somente para apneia estática seca.'); return }
  clearInterval(apneaTimerInterval)
  const sound=screen.querySelector('[name="timerSound"]')?.checked??true
  apneaTimer={rounds,target,rest,round:1,sound,phase:'prepare',phaseStarted:Date.now(),endAt:Date.now()+10_000}
  screen.querySelector('#apnea-sets').innerHTML=Array.from({length:rounds},(_,index)=>apneaSet(category,{restSeconds:rest},index)).join('')
  numberApneaSets()
  if(sound) {
    const AudioContextClass=window.AudioContext||window.webkitAudioContex
    if(AudioContextClass) try { apneaAudioContext??=new AudioContextClass(); void apneaAudioContext.resume() } catch {}
  }
  if(navigator.wakeLock?.request) void navigator.wakeLock.request('screen').then(lock=>{
    if(apneaTimer) apneaWakeLock=lock
    else void lock.release()
  }).catch(()=>{})
  apneaTimerStatus()
  apneaTimerInterval=setInterval(advanceApneaTimer,250)
}

function available() {
  const selected = state.routines.find(item => item.id===routine)
  return recentFirst(state.exercises.filter(item => item.id===editing?.exercise ||
    item.active && (!selected || selected.exercises.includes(item.id))))
}

function forcePicker() {
  const options = recentFirst(available().filter(item => item.group === forceGroup))
  const orderedGroups=movementOrder
  return title(forceGroup ? forceGroups[orderedGroups.indexOf(forceGroup)] : 'Treino de força') +
    '<section class="panel"><h2>Periodização · 6 dias</h2>'+
    select('planWeek','Semana',periodization.map(item=>[String(item.week),`Semana ${item.week} · ${item.phase}`]),String(planWeek))+
    periodization[planWeek-1].days.filter((item,index,all)=>all.findIndex(other=>other.day===item.day)===index)
      .sort((a,b)=>a.day-b.day).map(day=>`<details class="panel"><summary>Dia ${day.day} · ${day.weekday}</summary>
      <div class="exercise-breakdown">${periodization[planWeek-1].days.filter(item=>item.day===day.day).map(item=>{
        const index=periodization[planWeek-1].days.indexOf(item)
        return `<div class="exercise-row"><div class="split"><strong>${esc(item.name)}</strong>${action('plan-start','Registrar',String(index))}</div>
        <small>${item.sets} séries · ${esc(item.reps)} reps · RPE ${esc(item.rpe)} · ${esc(item.percent)} de 1RM</small></div>`
      }).join('')}</div></details>`).join('')+`</section>`+
    '<section class="panel"><h2>Treino livre ou ficha</h2>'+select('routine','Organização',[['','Treino livre'],...state.routines.map(item => [item.id,item.name])],routine)+'</section>'+
    `<div class="grid">${orderedGroups.map((group,index) => `<button class="tile" data-action="force-group" data-key="${group}" aria-pressed="${group===forceGroup}">
      <strong>${forceGroups[index]}</strong><small>${group}</small></button>`).join('')}</div>` +
    (forceGroup ? `<h2>Exercícios</h2><div class="grid">${options.map(item =>
      `<button class="tile" data-action="force-exercise" data-key="${esc(item.id)}"><strong>${esc(item.name)}</strong></button>`
    ).join('') || '<p class="muted">Nenhum exercício ativo nesta categoria.</p>'}</div>` : '') +
    '<button data-view="Fichas">Fichas de treino</button>'
}

function training() {
  let fields
  const prescription=planPrescription
  const planReps=prescription?Number(prescription.reps.match(/\d+/)?.[0] ?? 1):undefined
  const initialSets=[lastSet ?? (prescription?{reps:planReps,effort:Number(prescription.rpe.match(/\d+/)?.[0]),scale:'RPE'}:{})]
  if (activity==='force') {
    const exercises = available()
    const currentExercise=state.exercises.find(item=>item.id===(editing?.exercise??lastExercise))
    const bodyweight=bodyweightNow()
    const oneRm=exerciseOneRm(currentExercise)
    const percent=Number(String(prescription?.percent??'').replace(',','.').replace('%',''))
    const loadSuggestion=oneRm&&percent>0?usesBodyweight(currentExercise)?
      bodyweight?Math.max(0,(bodyweight+oneRm)*percent/100-bodyweight):null:oneRm*percent/100:null
    fields = `${editing ? '' : action('back-force','Trocar exercício')}
      ${prescription?`<article class="panel"><h2>Prescrição · Semana ${planWeek} · Dia ${prescription.day}</h2>
      <p>${prescription.sets} séries · ${esc(prescription.reps)} repetições · RPE ${esc(prescription.rpe)} · ${esc(prescription.percent)} de 1RM</p>
      ${currentExercise?`<div class="fields">
        ${usesBodyweight(currentExercise)?field('bodyweightInput','Seu peso (kg)',bodyweight??'','min="1" step="0.1"'):''}
        ${field('oneRmInput',usesBodyweight(currentExercise)?'1RM da carga externa (kg)':'1RM do exercício (kg)',oneRm??'','min="0" step="1"')}
        </div><p id="load-estimate" class="load-estimate" data-percent="${percent}" data-bodyweight="${usesBodyweight(currentExercise)}">
        ${usesBodyweight(currentExercise)?`Carga sugerida no cinto: ${valueLabel(loadSuggestion,'kg')}`:`1RM: ${valueLabel(oneRm,'kg')} · Carga sugerida: ${valueLabel(loadSuggestion,'kg')}`}</p>
        ${action('save-load-reference','Salvar referência')}`:''}
      <small>A prescrição é uma referência. Registre abaixo o resultado realizado.</small></article>`:''}
      ${select('category','Modalidade',pairs(styles),editing?.category ?? forceRecord?.category,forceRecord?'disabled':'')}
      ${editing ? exerciseField(exercises,editing.exercise) : `<input type="hidden" name="exercise" value="${esc(lastExercise)}">`}
      <div id="reference"></div>
      ${forceRecord ? `<section class="panel"><h2>Séries salvas</h2>${forceRecord.sets.map((set,index) =>
        `<div class="split"><span>Série ${index+1} · ${esc(setText(set))}${set.effort==null?'':` · ${esc(set.scale)} ${fmt(set.effort)}`}</span>
        ${action('remove-saved-set','Remover',String(index))}</div>`).join('')}</section>` : ''}
      <div id="sets">${(editing?.sets ?? initialSets).map(setRow).join('')}</div>
      ${editing ? action('add-set','Adicionar série') : ''}`
  } else if (activity==='apnea') {
    fields = select('category','Modalidade e ambiente',Object.entries(apnea),editing?.category) +
      `<div id="apnea-fields">${apneaFields(editing?.category ?? 'dry',editing)}</div>`
  } else if (activity==='weight') {
    fields = field('weight','Peso (kg)',editing?.weight,positive)
  } else {
    fields = field('distance',activity==='run'?'Distância (km)':'Distância (m)',editing?.distance,positive) +
      durationFields(editing?.seconds)+effortField('effort','RPE (opcional)',editing?.effort)
  }
  return title(editing?'Editar registro':activity==='force'?exerciseName(lastExercise):types[activity],'Registro de treino') +
    (activity==='apnea'?apneaCards():'') +
    `<form id="training" class="panel">${fields}
    <details ${editing?'open':''}><summary>Data e observações</summary>
    ${field('date','Data e horário',local(editing?.date ?? forceRecord?.date ?? Date.now()),'required','datetime-local')}
    <label>Observações (opcional)<textarea name="notes" rows="2">${esc(editing?.notes ?? forceRecord?.notes)}</textarea></label></details>
    <div class="actions">${saveButton(activity==='force' && !editing ? 'Salvar série' : activity==='apnea'&&!editing ? 'Concluir treino' : 'Salvar registro')}
    ${forceRecord ? action('back-force','Concluir exercício') : ''}</div></form>
    ${activity==='force'?'<button data-view="Fichas">Fichas de treino</button>':''}`
}

function reference() {
  const key = screen.querySelector('[name="exercise"]').value
  const records = sorted(state.records.filter(item => item.type==='force' && item.exercise===key &&
    item.id!==editing?.id && item.id!==forceRecord?.id))
  const list=sets=>'<ul class="comparison-list">'+sets.map((set,index)=>
    '<li>Série '+(index+1)+' · '+esc(setText(set))+' · RPE '+(set.effort==null||set.effort===''?'—':esc(set.effort))+'</li>').join('')+'</ul>'
  screen.querySelector('#reference').innerHTML = records.length ? `<article class="panel">
    <h2>Última sessão</h2><small>${dateFmt.format(new Date(records[0].date))}</small>${list(records[0].sets)}
    </article>` :
    key ? '<p class="muted">Primeiro registro deste exercício.</p>' : ''
}

function summary(item) {
  if (item.type==='force') return item.sets.map(set =>
    setText(set)+(set.effort==null?'':` (RPE ${fmt(set.effort)})`)).join(' · ')+` · Volume ${fmt(volume(item))} kg`
  if (item.type==='apnea') {
    const best=item.seconds ? clock(item.seconds) : valueLabel(item.distance,'m')
    const attempts=item.attempts??[{value:item.seconds??item.distance,restSeconds:null}]
    const rests=[...new Set(attempts.map(attempt=>attempt.restSeconds).filter(value=>value!=null))]
    return `${attempts.length} ${attempts.length===1?'série':'séries'} · melhor ${best}`+
      (rests.length?` · descanso ${rests.map(value=>clock(value)).join(', ')}`:'')
  }
  if (item.type==='weight') return valueLabel(item.weight,'kg')
  const running = item.type==='run'
  return `${valueLabel(item.distance,running?'km':'m')} · ${clock(item.seconds)} ·
    ${clock(Math.round(item.seconds/item.distance*(running?1:100)))} /${running?'km':'100 m'}`+
    (item.effort==null?'':` · RPE ${fmt(item.effort)}`)
}

function weeklyForceHistory() {
  const byWeek = new Map()
  const startPeriod=periodStart(historyPeriod)
  state.records.filter(item => item.type==='force'&&new Date(item.date)>=startPeriod).forEach(item => {
    const date = new Date(item.date)
    const start = new Date(date.getFullYear(),date.getMonth(),date.getDate())
    start.setDate(start.getDate()-(start.getDay()+6)%7)
    const key = local(start).slice(0,10)
    if (!byWeek.has(key)) byWeek.set(key,{start,records:[]})
    byWeek.get(key).records.push(item)
  })
  const weeks = [...byWeek.entries()].sort(([a],[b]) => a.localeCompare(b))
  if (!weeks.length) return '<section class="panel"><h2>Resumo semanal</h2>'+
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
        name:exercise?.name ?? 'Exercício removido', movement, sets:0, volume:0, muscles:new Set()
      }
      current.sets += count
      current.volume += volume(item)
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
        '<small>'+esc(item.movement)+' · '+esc([...item.muscles].join(', ') || 'Musculatura não definida')+
        ' · '+fmt(item.volume)+' kg de volume</small></div>').join('')
    return {key,number:index+1,range,totalSets,movementTotals,muscleCards,exerciseRows,latest:key===weeks.at(-1)[0],
      totalVolume:[...exerciseTotals.values()].reduce((sum,item)=>sum+item.volume,0),
      exercises:[...exerciseTotals.values()].sort((a,b)=>b.sets-a.sets||a.name.localeCompare(b.name))}
  }).reverse()
  const selected=summaries.find(week=>week.key===historyWeek)??summaries[0]
  historyWeek=selected.key
  const exerciseRows=selected.exercises.map(item=>'<div class="exercise-row"><div class="split">'+
    '<strong>'+esc(item.name)+'</strong><strong>'+item.sets+' '+(item.sets===1?'série':'séries')+'</strong></div>'+
    '<small>'+esc(item.movement)+' · '+esc([...item.muscles].join(', ')||'Musculatura não definida')+
    ' · '+fmt(item.volume)+' kg de volume</small></div>').join('')
  let breakdown
  if(historyBy==='movement'){
    breakdown=groups.map(group=>'<section class="panel"><h3>'+esc(group)+'</h3>'+
      '<div class="exercise-breakdown">'+selected.exercises.filter(item=>item.movement===group).map(item=>
        '<div class="exercise-row"><div class="split"><strong>'+esc(item.name)+'</strong><strong>'+
        item.sets+' séries · '+fmt(item.volume)+' kg</strong></div><small>'+esc([...item.muscles].join(', '))+
        '</small></div>').join('')+'</div></section>').join('')
  }else if(historyBy==='muscle'){
    breakdown='<div class="grid">'+muscles.filter(muscle=>selected.exercises.some(item=>item.muscles.has(muscle)))
      .map(muscle=>card(muscle,selected.exercises.filter(item=>item.muscles.has(muscle))
        .reduce((sum,item)=>sum+item.sets,0)+' séries')).join('')+'</div>'+
      '<details class="panel"><summary>Exercícios desta semana</summary><div class="exercise-breakdown">'+exerciseRows+'</div></details>'
  }else breakdown='<div class="panel"><div class="exercise-breakdown">'+exerciseRows+'</div></div>'
  return '<section><h2>Resumo semanal</h2>'+
    select('historyWeek','Semana',summaries.map(week=>[week.key,'Semana '+week.number+' · '+week.range]),selected.key)+
    '<div class="grid">'+card('Total de séries',selected.totalSets)+card('Volume total',valueLabel(selected.totalVolume,'kg'))+'</div>'+
    '<div class="actions">'+action('history-by','Por movimento','movement')+
      action('history-by','Por musculatura','muscle')+action('history-by','Por exercício','exercise')+'</div>'+
    '<p class="muted">Resumo da semana de segunda a domingo. Os totais por musculatura se sobrepõem quando um exercício trabalha mais de um músculo.</p>'+
    breakdown+'</section>'
}

function history() {
  const start=periodStart(historyPeriod)
  const shownTypes=['force','apnea','weight']
  const records = sorted(state.records.filter(item => shownTypes.includes(item.type) && (!filter || item.type===filter) && new Date(item.date)>=start))
  return title('Histórico')+select('filter','Modalidade',[['','Todas'],['force','Treino de força'],['apnea','Apneia'],['weight','Peso corporal']],filter)+
    select('historyPeriod','Período',periodChoices,historyPeriod)+
    (!filter || filter==='force'?weeklyForceHistory():'')+
    '<details class="panel history-records"><summary>Sessões registradas · '+records.length+'</summary>'+
    (records.map(item => {
      const earlier=item.type==='force'?state.records.filter(entry=>entry.type==='force'&&entry.exercise===item.exercise&&entry.date<item.date):
        item.type==='apnea'?state.records.filter(entry=>entry.type==='apnea'&&entry.category===item.category&&entry.date<item.date):[]
      const previous=earlier.length?sorted(earlier)[0]:null
      const priorBest=item.type==='force'?Math.max(0,...earlier.flatMap(entry=>entry.sets.map(set=>set.load))):
        item.type==='apnea'?Math.max(0,...earlier.map(entry=>entry.seconds??entry.distance??0)):0
      const currentBest=item.type==='force'?Math.max(...item.sets.map(set=>set.load)):
        item.type==='apnea'?(item.seconds??item.distance??0):0
      const badge=(item.type==='force'||item.type==='apnea')&&currentBest>priorBest
      const previousBest=previous?(item.type==='force'?Math.max(...previous.sets.map(set=>set.load)):
        item.type==='apnea'?(previous.seconds??previous.distance??0):0):null
      const delta=previous?currentBest-previousBest:null
      const volumeDelta=previous&&item.type==='force'?volume(item)-volume(previous):null
      return '<article class="panel">'+
      '<div class="split"><h2>'+esc(recordName(item))+'</h2><small>'+dateFmt.format(new Date(item.date))+'</small></div>'+
      (badge?'<span class="badge">'+(item.type==='apnea'?'Recorde pessoal da sessão':'Recorde pessoal de carga')+'</span>':'')+
      '<p>'+esc(summary(item))+'</p>'+
      (previous&&item.type==='force'?'<small>Sessão anterior · carga '+(delta>=0?'+':'')+fmt(delta)+' kg · volume '+
        (volumeDelta>=0?'+':'')+fmt(volumeDelta)+' kg</small>':previous&&item.type==='apnea'?'<small>Sessão anterior · '+
        (delta>=0?'+':'')+valueLabel(Math.abs(delta),staticApnea(item.category)?'s':'m')+'</small>':'')+
      (item.type==='force'?'<small>'+esc(item.category)+' · '+esc(movementFor(item))+' · '+esc(musclesFor(item).join(', '))+'</small>':'')+
      (item.notes?'<p class="muted note">'+esc(item.notes)+'</p>':'')+
      '<div class="actions">'+action('edit','Editar',item.id)+action('delete-record','Excluir',item.id)+'</div>'+
    '</article>'
    }).join('') || '<p class="muted">Nenhum registro por aqui.</p>')+'</details>'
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

function metricSections() {
  const all=metrics(state)
  const force=all.filter(([key])=>key.startsWith('force:')&&key.split(':').length===2)
  return [
    ...movementOrder.map(group=>[group,force.filter(([key])=>state.exercises.find(item=>item.id===key.slice(6))?.group===group)]),
    ['Peso corporal',all.filter(([key])=>key==='weight')],
    ['Apneia · estática',all.filter(([key])=>key==='apnea:dry'||key==='apnea:water')],
    ['Apneia · dinâmica',all.filter(([key])=>key==='apnea:fins'||key==='apnea:nofins')]
  ].filter(([,items])=>items.length)
}
function recordOneRm(record,exercise) {
  const bodyweight=usesBodyweight(exercise)?bodyweightNow()??0:0
  const best=record.sets.filter(set=>set.reps<=10).reduce((value,set)=>Math.max(value,
    usesBodyweight(exercise)?(bodyweight+set.load)*(1+set.reps/30)-bodyweight:set.load*(1+set.reps/30)),0)
  return best?Math.round(best):null
}
function evolution() {
  if (!metricInfo(metric)) metric=state.exercises[0]?`force:${state.exercises[0].id}`:'apnea:dry'
  const period=periodStart(evolutionPeriod)
  const [type]=metric.split(':')
  const forceId=type==='force'?metric.split(':').at(-1):null
  let exercise=forceId?state.exercises.find(item=>item.id===forceId):null
  if(exercise) {
    evolutionGroup=exercise.group
    metric=`force:${exercise.id}`
  }
  const choices=recentFirst(state.exercises.filter(item=>item.group===evolutionGroup))
  if(!exercise&&type==='force') {
    exercise=choices[0]
    if(exercise) metric=`force:${exercise.id}`
  }
  const groupRecords=sorted(state.records.filter(item=>item.type==='force'&&movementFor(item)===evolutionGroup&&new Date(item.date)>=period))
  const exerciseRecords=exercise?sorted(state.records.filter(item=>item.type==='force'&&item.exercise===exercise.id&&new Date(item.date)>=period)):[]
  const rmPoints=exerciseRecords.slice().reverse().map(item=>({date:item.date,value:recordOneRm(item,exercise)})).filter(item=>item.value!=null)
  const groupSets=groupRecords.reduce((sum,item)=>sum+item.sets.length,0)
  const groupVolume=groupRecords.reduce((sum,item)=>sum+volume(item),0)
  const groupExerciseStats=choices.map(item=>{
    const records=groupRecords.filter(entry=>entry.exercise===item.id)
    return records.length?'<div class="exercise-row"><div class="split"><strong>'+esc(item.name)+'</strong><small>'+records.length+' sessões · '+
      records.reduce((sum,entry)=>sum+entry.sets.length,0)+' séries</small></div><small>Volume '+
      valueLabel(records.reduce((sum,entry)=>sum+volume(entry),0),'kg')+'</small></div>':''
  }).join('')
  const forceControls='<div class="actions movement-tabs">'+movementOrder.map(group=>'<button type="button" data-action="evolution-group" data-key="'+esc(group)+'" aria-pressed="'+(group===evolutionGroup)+'">'+esc(group)+'</button>').join('')+'</div>'+
    (choices.length?select('evolutionExercise','Exercício',choices.map(item=>[item.id,item.name]),exercise?.id):'<p class="muted">Cadastre exercícios neste movimento para acompanhar a evolução.</p>')
  const otherMetrics=metricSections().filter(([section])=>section==='Peso corporal'||section.startsWith('Apneia'))
    .map(([section,items])=>'<details class="panel"><summary>'+esc(section)+' · '+items.length+'</summary><div class="grid">'+items.map(([key,label])=>
      '<button type="button" class="tile" data-action="evolution-metric" data-key="'+esc(key)+'" aria-pressed="'+(key===metric)+'"><strong>'+esc(label)+'</strong></button>').join('')+'</div></details>').join('')
  const selectedMetric=metricInfo(metric)
  const otherEntries=type!=='force'&&selectedMetric?points(state,metric).filter(item=>new Date(item.date)>=period):[]
  const forceSummary='<section class="panel"><h2>Treino de força · '+esc(evolutionGroup)+'</h2>'+forceControls+
    (type==='force'?'<div class="grid">'+card('Sessões',groupRecords.length)+card('Séries',groupSets)+card('Volume',valueLabel(groupVolume,'kg'))+'</div>'+
    '<details><summary>Resumo por exercício</summary>'+ (groupExerciseStats||'<p class="muted">Sem sessões neste período.</p>')+'</details>':'')+'</section>'
  const otherView=type!=='force'&&selectedMetric?'<section class="panel"><h2>'+esc(selectedMetric[1])+'</h2><div class="grid">'+
    card('Último registro',valueLabel(otherEntries.at(-1)?.value,selectedMetric[2]))+
    card('Melhor registro',valueLabel(maxPoint(otherEntries),selectedMetric[2]))+'</div>'+
    (otherEntries.length?chart(otherEntries,selectedMetric[2]):'<p class="muted">Sem registros neste período.</p>')+'</section>':''
  return title('Evolução')+select('evolutionPeriod','Período',periodChoices,evolutionPeriod)+
    forceSummary+
    (type==='force'&&exercise?'<section class="panel"><h2>'+esc(exercise.name)+'</h2>'+
      '<div class="grid">'+card('1RM de referência',valueLabel(exerciseOneRm(exercise),'kg'))+
      card('Melhor 1RM estimado no período',valueLabel(maxPoint(rmPoints),'kg'))+
      card('Sessões no período',exerciseRecords.length)+'</div>'+
      (rmPoints.length?chart(rmPoints,'kg'):'<p class="muted">Registre séries para ver a evolução do 1RM.</p>')+
      '<details><summary>Sessões do período · '+exerciseRecords.length+'</summary>'+exerciseRecords.map(item=>
        '<article class="exercise-row"><div class="split"><strong>'+dateFmt.format(new Date(item.date))+'</strong><small>'+valueLabel(recordOneRm(item,exercise),'kg')+' · 1RM estimado</small></div><p>'+esc(summary(item))+'</p></article>').join('')+'</details></section>':'')+
    otherView+'<section class="panel"><h2>Apneia e peso corporal</h2>'+otherMetrics+'</section>'
}
function goalExerciseSelect(group,selected) {
  const items=recentFirst(state.exercises.filter(item=>item.active&&item.group===group))
  return select('goalExercise','Exercício',items.map(item=>[item.id,item.name]),selected??items[0]?.id,'required')
}

function goalCards(manage=false) {
  const sections=movementOrder.map(group=>{
    const goals=state.goals.map(goal=>({goal,exercise:state.exercises.find(item=>item.id===goal.metric.split(':').at(-1))}))
      .filter(item=>item.exercise?.group===group)
    if(!goals.length)return ''
    return '<section class="goal-section"><h2>'+esc(group)+'</h2>'+goals.map(({goal,exercise})=>{
      const current=exerciseOneRm(exercise)
      const percent=current==null?0:Math.round(Math.min(current/goal.target,1)*100)
      return '<article class="panel"><div class="split"><h3>'+esc(exercise.name)+'</h3><strong>'+percent+'%</strong></div>'+
        '<progress max="100" value="'+percent+'" aria-label="'+esc(exercise.name)+'"></progress>'+
        '<small>1RM atual '+valueLabel(current,'kg')+' · meta '+valueLabel(goal.target,'kg')+'</small>'+
        (manage?'<div class="actions">'+action('delete-goal','Excluir meta',goal.id)+'</div>':'')+'</article>'
    }).join('')+'</section>'
  }).join('')
  return sections||'<p class="muted">Nenhuma meta de 1RM cadastrada.</p>'
}

function goals() {
  const defaultGroup=movementOrder[0]
  return title('Metas')+'<p class="muted">Metas de 1RM agrupadas por movimento.</p>'+goalCards(true)+
    '<form class="panel" id="goal"><h2>Nova meta de 1RM</h2>'+select('goalGroup','Movimento',pairs(movementOrder),defaultGroup)+
    '<div id="goal-exercise">'+goalExerciseSelect(defaultGroup)+'</div>'+field('target','1RM desejado (kg)','','min="1" step="1" required')+
    saveButton('Salvar meta')+'</form>'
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
    '<label class="check-label"><input type="checkbox" name="includeBodyweight"'+(usesBodyweight(item)?' checked':'')+'> Somar meu peso corporal ao total deste exercício</label>'+
    field('oneRm',usesBodyweight(item)?'1RM da carga externa (kg)':'1RM do exercício (kg)',item?(item.oneRm??exerciseOneRm(item)??''):'','min="1" step="1"')+
    (item?select('active','Status',[['active','Ativo'],['inactive','Desativado']],item.active?'active':'inactive'):'')+
    saveButton(item?'Salvar alterações':'Cadastrar')+'</form>'+
    (item?'<div class="actions">'+action('delete-exercise','Excluir exercício',item.id)+'</div>':'')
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
    <section class="panel"><h2>Biblioteca de exercícios</h2>${recentFirst(state.exercises).map(item =>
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
      planWeek=Math.min(periodization.length,Math.max(1,Number(state.planWeek)||1))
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
  const pages = { 'Início':home,'Treino':() => title('Escolher modalidade')+tiles, 'Força':forcePicker,'Registro':training,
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
  if (view==='Registro' && activity==='apnea') numberApneaSets()
  if(view==='Histórico') screen.querySelectorAll('[data-action="history-by"]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.key===historyBy))
  })
  if (focus) {
    screen.querySelector('h1').focus()
    window.scrollTo(0,0)
  }
}

function go(next) {
  if(apneaTimer && next!=='Registro') stopApneaTimer()
  view = next
  render(true)
}

async function update(fn,message,next=view,afterSave,preservePosition=false) {
  if (busy) return
  busy = true
  const scrollPosition=window.scrollY
  const keepTrainingAnchor=(preservePosition||next===view)&&view==='Registro'&&activity==='force'
  const scrollAnchor=keepTrainingAnchor?screen.querySelector('#training .set [name="load"]'):null
  const anchorTop=scrollAnchor?.getBoundingClientRect().top
  try {
    state = await save(current => {
      const draft = current ?? initial()
      fn(draft)
      if (!valid(draft)) throw new Error('Confira os campos e tente novamente.')
      return draft
    })
    afterSave?.()
    if (preservePosition || next===view) {
      view=next
      render()
      if(keepTrainingAnchor) {
        const nextAnchor=screen.querySelector('#training .set [name="load"]')
        requestAnimationFrame(()=>{
          if(nextAnchor&&anchorTop!=null) window.scrollBy(0,nextAnchor.getBoundingClientRect().top-anchorTop)
          else window.scrollTo(0,scrollPosition)
        })
      } else requestAnimationFrame(()=>window.scrollTo(0,scrollPosition))
    } else go(next)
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
    case 'evolution-metric':
      metric=key
      go('Evolução')
      break
    case 'evolution-group': {
      evolutionGroup=key
      const first=recentFirst(state.exercises.filter(item=>item.group===key))[0]
      if(first) metric=`force:${first.id}`
      render()
      break
    }
    case 'force-group':
      forceGroup = key
      go('Força')
      break
    case 'force-exercise':
      lastExercise = key
      forceRecord = null
      lastSet = null
      void update(draft=>{const exercise=draft.exercises.find(item=>item.id===key);if(exercise)exercise.lastUsedAt=Date.now()},'Exercício selecionado.','Registro')
      break
    case 'plan-start': {
      const item=periodization[planWeek-1].days[Number(key)]
      if (!item) break
      const clean=item.name.replace(/^(Suporte|Isolado|Acessório|Acessorio|Bíceps|Biceps|Ombro|Core Heavy|Core|Panturrilhas):\s*/i,'')
        .replace(/\s*\([^)]*\)/g,'').split(' / ')[0].trim()
      const existing=state.exercises.find(exercise=>exercise.name.toLowerCase()===clean.toLowerCase())
      const group=/bar|rosca|remada|pull/i.test(clean)?'Puxada':/paralela|dips|tríceps|triceps|flexão|flexao|elevação|elevacao/i.test(clean)?'Empurrada':/agachamento|afundo|stiff|panturrilha/i.test(clean)?'Pernas':'Core'
      const nextExercise=existing??{id:id(),name:clean,group,muscles:defaultMuscles(clean,group),active:true,createdAt:Date.now()}
      const begin=()=>{
        activity='force';editing=null;routine='';forceGroup=group;lastExercise=nextExercise.id
        forceRecord=null;planPrescription=item;lastSet=null;go('Registro')
      }
      if(existing) begin()
      else void update(draft=>{draft.exercises.push(nextExercise)},'Exercício adicionado à biblioteca.','Registro',begin)
      break
    }
    case 'save-load-reference': {
      const exercise=state.exercises.find(item=>item.id===lastExercise)
      const weightField=screen.querySelector('[name="bodyweightInput"]')
      const weight=Number(weightField?.value)
      const oneRm=Number(screen.querySelector('[name="oneRmInput"]').value)
      if (!exercise || !(oneRm>0) || (weightField && !(weight>0))) {
        say(weightField?'Informe seu peso corporal e o 1RM da carga no cinto.':'Informe o 1RM do exercício.')
        break
      }
      void update(draft=>{
        if(weightField){
          draft.records=draft.records.filter(item=>!(item.type==='weight'&&
            new Date(item.date).toDateString()===new Date().toDateString()))
          draft.records.push({id:id(),type:'weight',weight,date:new Date().toISOString(),notes:'Peso informado na prescrição'})
        }
        draft.exercises.find(item=>item.id===exercise.id).oneRm=oneRm
      },'Referência salva.','Registro')
      break
    }
    case 'back-force':
      forceRecord = null
      lastSet = null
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
    case 'delete-exercise':
      if (confirm('Excluir este exercício, todos os registros e metas associados, e removê-lo das fichas?')) {
        void update(draft => {
          draft.exercises=draft.exercises.filter(item=>item.id!==key)
          draft.records=draft.records.filter(item=>item.type!=='force'||item.exercise!==key)
          draft.routines=draft.routines.map(item=>({...item,exercises:item.exercises.filter(id=>id!==key)}))
            .filter(item=>item.exercises.length)
          draft.goals=draft.goals.filter(item=>item.metric!==`force:${key}`)
        },'Exercício excluído.','Dados')
      }
      break
    case 'history-by':
      historyBy=key
      render()
      break
    case 'add-set':
      screen.querySelector('#sets').insertAdjacentHTML('beforeend',setRow())
      numberSets()
      screen.querySelector('.set:last-child input').focus()
      break
    case 'add-apnea-set': {
      const category=screen.querySelector('[name="category"]').value
      const count=screen.querySelectorAll('.apnea-set').length
      screen.querySelector('#apnea-sets').insertAdjacentHTML('beforeend',apneaSet(category,{},count))
      numberApneaSets()
      screen.querySelector('.apnea-set:last-child input').focus()
      break
    }
    case 'remove-apnea-set':
      button.closest('.apnea-set').remove()
      numberApneaSets()
      screen.querySelector('[data-action="add-apnea-set"]').focus()
      break
    case 'start-apnea-timer':
      beginApneaTimer()
      break
    case 'stop-apnea-attempt': {
      if(!apneaTimer || apneaTimer.phase!=='hold') break
      const elapsed=Math.max(1,Math.floor((Date.now()-apneaTimer.phaseStarted)/1000))
      setTimedAttempt(apneaTimer.round-1,elapsed)
      if(apneaTimer.rest>0) startApneaPhase('rest',apneaTimer.rest)
      else nextTimedAttempt()
      break
    }
    case 'cancel-apnea-timer':
      stopApneaTimer()
      screen.querySelector('#apnea-timer-status').innerHTML='<p class="muted">Cronômetro cancelado.</p>'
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
    case 'planWeek':
      planWeek=Number(control.value)
      void update(draft=>{draft.planWeek=planWeek},`Semana ${planWeek} selecionada.`)
      break
    case 'exercise':
      if (view==='Registro') reference()
      break
    case 'category':
      if (activity==='apnea') {
        stopApneaTimer()
        screen.querySelector('#apnea-fields').innerHTML = apneaFields(control.value,editing)
        numberApneaSets()
      }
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
    case 'historyPeriod':
      historyPeriod=control.value
      render()
      screen.querySelector('[name="historyPeriod"]').focus()
      break
    case 'historyWeek':
      historyWeek=control.value
      render()
      break
    case 'evolutionPeriod':
      evolutionPeriod=control.value
      render()
      screen.querySelector('[name="evolutionPeriod"]').focus()
      break
    case 'goalGroup':
      screen.querySelector('#goal-exercise').innerHTML=goalExerciseSelect(control.value)
      break
    case 'evolutionExercise':
      metric=`force:${control.value}`
      render()
      screen.querySelector('[name="evolutionExercise"]')?.focus()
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
        draft.planWeek=Math.min(periodization.length,Math.max(1,Number(backup.planWeek)||1))
      },'Backup restaurado.')
    } catch {
      say('Não foi possível ler um backup válido.')
    } finally {
      control.value = ''
    }
  }
})

document.addEventListener('input',event=>{
  if (event.target.name==='bodyweightInput'||event.target.name==='oneRmInput') {
    const weight=Number(screen.querySelector('[name="bodyweightInput"]')?.value)
    const oneRm=Number(screen.querySelector('[name="oneRmInput"]')?.value)
    const label=screen.querySelector('#load-estimate')
    const percent=Number(label?.dataset.percent)
    const bodyweightExercise=label?.dataset.bodyweight==='true'
    const total=bodyweightExercise?weight+oneRm:oneRm
    const target=total*percent/100
    if(label) label.textContent=bodyweightExercise?
      `Carga sugerida no cinto: ${valueLabel(weight&&oneRm&&percent>0?Math.max(0,target-weight):null,'kg')}`:
      `1RM: ${valueLabel(oneRm||null,'kg')} · Carga sugerida: ${valueLabel(target||null,'kg')}`
  }
  if(view==='Registro'&&activity==='force'&&event.target.closest('.set')) reference()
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
        lastExercise = record.exercise
    record.sets = data.getAll('load').map((load,index) =>
      ({load:Number(load),reps:Number(reps[index]),effort:optional(efforts[index]),scale:'RPE',...(holdSeconds[index]===''?{}:{holdSeconds:Number(holdSeconds[index])})}))
    if (!editing) {
      const [nextSet] = record.sets
      void update(draft => {
        const previous = draft.records.find(item => item.id===record.id)
        if (forceRecord && !previous) throw new Error('Este exercício foi removido. Conclua e abra um novo registro.')
        record.sets = [...(previous?.sets ?? []), nextSet]
        draft.records = draft.records.filter(item => item.id!==record.id)
        draft.records.push(record)
        const exercise=draft.exercises.find(item=>item.id===record.exercise)
        const bodyweight=usesBodyweight(exercise)?sorted(draft.records.filter(item=>item.type==='weight'))[0]?.weight??0:0
        const estimate=record.sets.filter(set=>set.reps<=10).reduce((best,set)=>
          Math.max(best,(bodyweight+set.load)*(1+set.reps/30)-bodyweight),0)
        if(exercise && estimate>(exercise.oneRm??0)) exercise.oneRm=Math.round(estimate)
      },'Série salva. Confira os valores da próxima série.','Registro',() => {
        forceRecord = record
        lastSet = nextSet
      },true)
      return
    }
  } else if (activity==='weight') {
    record.weight = Number(data.get('weight'))
  } else if (activity==='apnea') {
    if(apneaTimer && apneaTimer.phase!=='done') { say('Conclua ou cancele o cronômetro antes de salvar.'); return }
    record.category=data.get('category')
    const rests=data.getAll('restSeconds').map(Number)
    const attempts=staticApnea(record.category)?data.getAll('attemptMinutes').map((minutes,index)=>
      ({value:Number(minutes)*60+Number(data.getAll('attemptSeconds')[index]),restSeconds:rests[index]})):
      data.getAll('attemptDistance').map((distance,index)=>({value:Number(distance),restSeconds:rests[index]}))
    if(!attempts.length || attempts.some(attempt=>!Number.isFinite(attempt.value)||attempt.value<=0||
      !Number.isSafeInteger(attempt.restSeconds)||attempt.restSeconds<0)) {
      say('Confira as tentativas e os descansos informados.')
      return
    }
    record.attempts=attempts
    const best=Math.max(...attempts.map(attempt=>attempt.value))
    if(staticApnea(record.category)) record.seconds=best
    else record.distance=best
  } else {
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
  },'Registro salvo.',editing?'Histórico':'Registro',activity==='apnea'?stopApneaTimer:undefined)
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
  if (form.id==='training') {
    try { submitTraining(data) } catch { say('Confira a data e os valores informados.') }
    return
  }
  if(form.id==='goal') {
    const exercise=state.exercises.find(item=>item.id===data.get('goalExercise'))
    const target=Number(data.get('target'))
    if(!exercise||!Number.isSafeInteger(target)||target<1) {
      say('Selecione um exercício e informe o 1RM desejado em quilos inteiros.')
      return
    }
    void update(draft=>draft.goals.push({id:id(),name:`${exercise.name} · 1RM`,target,
      metric:`force:${exercise.id}`,down:false}),'Meta de 1RM salva.')
    return
  }
  const name = data.get('name')?.trim()
  if (!name) {
    say('Informe um nome.')
    return
  }
  if (form.id==='routine') {
    void update(draft => draft.routines.push({id:id(),name,exercises:[...new Set(data.getAll('exercise'))]}),'Ficha salva.')
  } else if (form.hasAttribute('data-exercise')) {
    void update(draft => {
      const existing = draft.exercises.find(item => item.id===form.dataset.exercise)
      const fields = {name,group:data.get('group'),muscles:data.getAll('muscles'),active:data.get('active')!=='inactive',
        includeBodyweight:data.has('includeBodyweight')}
      if (data.has('oneRm')) fields.oneRm=data.get('oneRm')===''?undefined:Number(data.get('oneRm'))
      if (existing) Object.assign(existing,fields)
      else draft.exercises.push({...fields,id:id(),createdAt:Date.now()})
    },'Exercício salvo.')
  }
})

try {
  const current = await read()
  state = current.state ?? initial()
  planWeek=Math.min(periodization.length,Math.max(1,Number(state.planWeek)||1))
  state.planWeek=planWeek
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
