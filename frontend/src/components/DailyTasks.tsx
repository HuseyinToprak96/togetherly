import { useEffect, useRef, useState } from 'react'
import { getDailyTasks, markDailyTasksSeen, type DailyTaskDefinition, type DailyTaskOverview } from '../lib/api'

const taskIcons: Record<string, string> = {
  'public-room': '🎙️', 'group-room': '🏠', 'music-room': '🎵', 'friend-message': '💬',
  'friend-call': '📞', taboo: '🎭', okey101: '🀄', 'pair-okey101': '🀄', pisti: '🃏', 'memory-match': '🧩', 'flag-game': '🚩',
  backgammon: '🎲', batak: '♠️', 'draw-guess': '🎨', 'team-quiz': '❓', 'team-ludo': '🎲',
  'word-chain': '🔤', 'element-parkour': '🔥',
}

function taskTitle(task: DailyTaskDefinition) {
  const minutes = Math.floor(task.target / 60)
  switch (task.type) {
    case 'public-room': return `Public odalarda ${minutes} dakika geçir`
    case 'group-room': return `Herkese açık özel odalarda ${minutes} dakika geçir`
    case 'music-room': return `Şarkı Dinle odasında ${minutes} dakika geçir`
    case 'friend-call': return `${task.target} arkadaşını ara`
    case 'friend-message': return `${task.target} farklı kişiyle mesajlaş`
    case 'taboo': return `${task.target} kez Tabu oyna`
    case 'okey101': return `${task.target} kez 101 oyna`
    case 'pair-okey101': return `İkili odada ${task.target} kez 101 eşleşmesi yap`
    case 'pisti': return `${task.target} kez Pişti oyna`
    case 'memory-match': return `${task.target} kez Eşini Bul oyna`
    case 'flag-game': return `Bayrakla ${task.target} oyuna katıl`
    case 'backgammon': return `${task.target} kez Tavla oyna`
    case 'batak': return `${task.target} kez Batak oyna`
    case 'draw-guess': return `${task.target} kez Çiz & Tahmin Et oyna`
    case 'team-quiz': return `${task.target} kez Takım Bilgi Yarışması oyna`
    case 'team-ludo': return `${task.target} kez Takım Ludo oyna`
    case 'word-chain': return `${task.target} kez Kelime Zinciri oyna`
    case 'element-parkour': return `${task.target} kez İkili Element Parkuru oyna`
    default: return 'Görev'
  }
}

function rewardTitle(task: DailyTaskDefinition) {
  if (task.reward === 'gold') return `+${task.rewardAmount} altın`
  const name = task.reward === 'friend' ? 'arkadaş ekleme' : task.reward === 'extension' ? 'süre uzatma' :
    task.reward === 'pair-match' ? 'ücretsiz eşleştirme' : 'sese çıkma'
  return `+${task.rewardAmount} ${name} hakkı`
}

function progressText(task: DailyTaskDefinition, current: number) {
  if (task.type.endsWith('-room')) {
    const format = (seconds: number) => `${Math.floor(seconds / 60)} dk`
    return `${format(current)} / ${format(task.target)}`
  }
  return `${current} / ${task.target}`
}

export function DailyTaskList({ overview }: { overview: DailyTaskOverview }) {
  const { definitions, progress } = overview
  const done = Math.min(progress.completed, definitions.length)
  return <section className="daily-tasks" aria-labelledby="daily-tasks-title">
    <div className="daily-tasks-hero">
      <div className="daily-tasks-hero-copy">
        <span className="daily-tasks-eyebrow">HER GÜN YENİ BİR FIRSAT ✨</span>
        <h1 id="daily-tasks-title">Günlük görevler</h1>
        <p>Görevleri sırayla tamamla, altın kazan.</p>
        <span className="daily-tasks-reset">◷ Her gün 12.00'de yenilenir</span>
      </div>
      <div className="daily-tasks-total" aria-label={`${done} / ${definitions.length} görev tamamlandı`}>
        <span>🏆</span><strong>{done}<small>/{definitions.length}</small></strong><small>tamamlandı</small>
      </div>
    </div>
    <div className="daily-tasks-heading"><div><h2>Bugünün listesi</h2><p>Her adımda yeni bir ödül seni bekliyor</p></div><span>{done}/{definitions.length}</span></div>
    <ol className="daily-tasks-list">
      {definitions.map((task, index) => {
        const taskCompleted = progress.taskCompleted?.[index] ?? index < done
        const rewardClaimed = progress.taskRewardClaimed?.[index] ?? index < done
        const complete = rewardClaimed
        const held = taskCompleted && !rewardClaimed
        const previousCompleted = index === 0 || (progress.taskCompleted?.[index - 1] ?? index - 1 < done)
        const locked = !previousCompleted && !taskCompleted && !complete
        const active = !locked && !taskCompleted && !complete
        const parallelCurrent = progress.taskCurrents?.[index]
        const current = taskCompleted || complete
          ? task.target
          : Math.min(parallelCurrent ?? (index === done ? progress.current : 0), task.target)
        const percent = Math.max(0, Math.min(100, Math.floor(current / task.target * 100)))
        return <li key={index} className={`daily-task-card${complete ? ' is-complete' : held ? ' is-held' : locked ? ' is-locked' : active ? ' is-active' : ''}`}>
          <div className="daily-task-top">
            <div className="daily-task-icon" aria-hidden="true">{complete ? '✅' : held ? '🎁' : locked ? '🔒' : taskIcons[task.type]}</div>
            <div className="daily-task-info"><div className="daily-task-kicker">{complete ? 'TAMAMLANDI' : held ? 'ÖDÜL SIRADA' : locked ? 'KİTLİ GÖREV' : 'YAPILABİLİR GÖREV'}</div>
              <h3>{taskTitle(task)}</h3>
              {task.type === 'friend-call' && <p>Her biriyle en az {task.callMinutes} dakika görüş</p>}
            </div>
            <span className="daily-task-percent">%{percent}</span>
          </div>
          <div className="daily-task-progress" role="progressbar" aria-label={`${taskTitle(task)} ilerlemesi`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="daily-task-footer"><span>{complete ? 'Harika, görevi tamamladın!' : held ? 'Görev tamamlandı · ödül sırası bekleniyor' : locked ? 'Önceki görev tamamlanınca açılır' : progressText(task, current)}</span>
            <span className="daily-task-reward"><span aria-hidden="true">🪙</span> {rewardTitle(task)}</span></div>
        </li>
      })}
    </ol>
    <p className="daily-tasks-note">
      Altınlar cüzdanına eklenir ve görevler her gün yenilenir.
      {progress.pairMatchRights > 0 && ` Ücretsiz eşleştirme hakkın: ${progress.pairMatchRights}.`}
    </p>
  </section>
}

export function DailyTasks() {
  const [overview, setOverview] = useState<DailyTaskOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const seenPeriod = useRef<string | null>(null)
  useEffect(() => {
    let active = true
    const load = () => getDailyTasks().then(async (result) => {
      if (!active) return
      setOverview(result)
      setError(null)
      if (seenPeriod.current !== result.period) {
        void markDailyTasksSeen(result.period).then(() => {
          if (!active) return
          seenPeriod.current = result.period
          window.dispatchEvent(new Event('togetherly:daily-tasks-seen'))
        }).catch((failure: unknown) => console.error('Günlük görevler görüldü olarak işaretlenemedi.', failure))
      }
    }).catch(() => {
      if (active) setError('Günlük görevler geçici olarak yüklenemedi.')
    })
    void load()
    return () => { active = false }
  }, [attempt])
  if (error) return <section className="account-card"><p className="form-error" role="alert">{error}</p>
    <button className="secondary-button" onClick={() => setAttempt((value) => value + 1)}>Tekrar dene</button></section>
  if (!overview) return <p className="account-empty">Görevler yükleniyor…</p>
  return <DailyTaskList overview={overview} />
}
