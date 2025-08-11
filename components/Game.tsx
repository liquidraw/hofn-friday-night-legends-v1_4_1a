
'use client'
import React, { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { TEAMS } from '@/lib/teams'
import type { Controls } from '@/lib/types'
import MobileControls from './MobileControls'
import { Sfx } from './Audio'

const FIELD = { width: 100, height: 53.3 }
const CANVAS_W = 960
const CANVAS_H = 540
const SCALE_X = CANVAS_W / FIELD.width
const SCALE_Y = CANVAS_H / FIELD.height

type Player = { x:number; y:number; vx?:number; vy?:number; speed?:number; team:'HOME'|'AWAY'; hasBall?:boolean; color?:string }
type Ball = { x:number; y:number; vx:number; vy:number; inAir:boolean }
type Shell = 'cover3'|'cover2'|'man'
type GameState = {
  quarter: number
  clock: number
  possession: 'HOME'|'AWAY'
  los: number
  down: number
  yardsToGo: number
  ball: Ball
  qb: Player
  receivers: Player[]
  defenders: Player[]
  scores: { HOME:number; AWAY:number }
  colors: { home:[string,string]; away:[string,string] }
  snapped: boolean
  paused: boolean
  targetIndex: number
  shell: Shell
}

const sfx = new Sfx()

function clamp(v:number, min:number, max:number){ return Math.max(min, Math.min(max, v)) }
function dist(ax:number,ay:number,bx:number,by:number){ return Math.hypot(ax-bx, ay-by) }

export default function Game({
  initialHomeIndex=16,
  initialAwayIndex=3,
  locked=false,
  onFinal
}:{
  initialHomeIndex?: number
  initialAwayIndex?: number
  locked?: boolean
  onFinal?: (homeIndex:number, awayIndex:number, homeScore:number, awayScore:number)=>void
}){
  const [homeIndex, setHomeIndex] = useState(initialHomeIndex)
  const [awayIndex, setAwayIndex] = useState(initialAwayIndex)
  const [len, setLen] = useState(120)
  const [homeScore, setHomeScore] = useState(0)
  const [awayScore, setAwayScore] = useState(0)
  const [showOverlay, setShowOverlay] = useState(true)
  const [running, setRunning] = useState(false)
  const [selectedPlay, setSelectedPlay] = useState<'go'|'post'|'slant'|'run'>('go')
  const [shell, setShell] = useState<Shell>('cover3')
  const [recording, setRecording] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState | null>(null)
  const controls = useRef<Controls>({
    left:false,right:false,up:false,down:false,
    snap:false, passBullet:false, passLob:false, cycle:false, pause:false, reset:false
  })
  const lastTs = useRef(0)
  const recorderRef = useRef<MediaRecorder|null>(null)
  const chunksRef = useRef<Blob[]>([])

  useEffect(()=>{ setHomeScore(0); setAwayScore(0) }, [homeIndex, awayIndex])

  const home = TEAMS[homeIndex]
  const away = TEAMS[awayIndex]

  const onKey = (e: KeyboardEvent, down:boolean)=>{
    const code = e.code
    if (code === 'ArrowLeft') controls.current.left = down
    if (code === 'ArrowRight') controls.current.right = down
    if (code === 'ArrowUp') controls.current.up = down
    if (code === 'ArrowDown') controls.current.down = down
    if (code === 'KeyS') { controls.current.snap = down; if (down) sfx.snap() }
    if (code === 'KeyD') { controls.current.passBullet = down }
    if (code === 'KeyA') { controls.current.passLob = down }
    if (code === 'KeyQ') { controls.current.cycle = down }
    if (code === 'KeyP') controls.current.pause = down
    if (code === 'KeyR') controls.current.reset = down
  }

  useEffect(()=>{
    const down = (e:KeyboardEvent)=>onKey(e,true)
    const up = (e:KeyboardEvent)=>onKey(e,false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return ()=>{ window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  },[])

  const yardX = (yards:number)=> yards * SCALE_X
  const yardY = (yards:number)=> yards * SCALE_Y

  function initGame(){
    const H = home, A = away
    const qbColor = H.colors[0]
    const defenders = Array.from({length:7}, (_,i)=>({
      x: 35 + i*3,
      y: FIELD.height/2 + (Math.random()*20-10),
      team:'AWAY' as const, color: A.colors[0]
    }))
    stateRef.current = {
      quarter: 1, clock: len, possession: 'HOME', los: 25, down: 1, yardsToGo: 10,
      ball: { x: 25, y: FIELD.height/2, vx: 0, vy: 0, inAir:false },
      qb: { x: 25, y: FIELD.height/2, speed: 3.2, color: qbColor, team:'HOME', hasBall: true },
      receivers: [
        { x: 30, y: FIELD.height/2 - 8, team:'HOME', speed: 2.6 },
        { x: 30, y: FIELD.height/2, team:'HOME', speed: 2.6 },
        { x: 30, y: FIELD.height/2 + 8, team:'HOME', speed: 2.6 }
      ],
      defenders,
      scores: { HOME: homeScore, AWAY: awayScore },
      colors: { home: H.colors, away: A.colors },
      snapped: false, paused: false, targetIndex: 0,
      shell
    }
    setShowOverlay(false)
    setRunning(true)
    lastTs.current = performance.now()
    requestAnimationFrame(loop)
  }

  function resetRoutes(state: GameState){
    const yMid = FIELD.height/2
    state.qb.x = state.los - 5; state.qb.y = yMid; state.qb.hasBall = false
    state.receivers = [
      { x: state.los - 2, y: yMid - 8, team:'HOME', speed: 2.6 },
      { x: state.los - 2, y: yMid,     team:'HOME', speed: 2.6 },
      { x: state.los - 2, y: yMid + 8, team:'HOME', speed: 2.6 }
    ]
    state.defenders = Array.from({length:7}, (_,i)=>({ x: state.los + 5 + i*2.5, y: yMid + (Math.random()*20-10), team:'AWAY' as const, color: state.colors.away[0] }))
    state.ball.inAir = false
    state.shell = shell
  }

  function switchPossession(state: GameState){
    state.possession = state.possession === 'HOME' ? 'AWAY' : 'HOME'
    state.los = 25; state.down = 1; state.yardsToGo = 10; state.snapped = false
    const offense = state.possession === 'HOME' ? state.colors.home : state.colors.away
    const defense = state.possession === 'HOME' ? state.colors.away : state.colors.home
    state.qb.color = offense[0] as string
    state.defenders.forEach(d=>{ d.color = defense[0] })
    resetRoutes(state)
  }

  function nextDrive(state: GameState, scored:boolean){
    if(scored){
      if(state.possession==='HOME') state.scores.HOME += 7; else state.scores.AWAY += 7
      sfx.td()
    }
    switchPossession(state)
  }

  function endGame(state: GameState){
    state.paused = true; setShowOverlay(true)
    setHomeScore(state.scores.HOME); setAwayScore(state.scores.AWAY)
    sfx.whistle()
    if (onFinal) onFinal(homeIndex, awayIndex, state.scores.HOME, state.scores.AWAY)
  }

  function aiDefenders(state: GameState, dt:number){
    const target = state.ball.inAir ? state.ball : state.qb
    for (let i=0;i<state.defenders.length;i++){
      const d = state.defenders[i]
      let tx = target.x, ty = (target as any).y
      if (state.shell==='cover3'){
        const lanes = [FIELD.height*0.25, FIELD.height*0.5, FIELD.height*0.75]
        ty = lanes[i%3]; tx = state.los + 8 + (i*2.5)%18
      } else if (state.shell==='cover2'){
        ty = (i%2===0) ? FIELD.height*0.25 : FIELD.height*0.75; tx = state.los + 10 + (i*3)%20
      } else {
        // man
        const r = state.receivers[i%state.receivers.length]
        tx = r.x; ty = r.y
      }
      const ax = tx - d.x; const ay = ty - d.y
      const L = Math.hypot(ax, ay)||1
      const sp = state.shell==='man' ? 0.7 : 0.45
      d.x += (ax/L)*sp; d.y += (ay/L)*sp
      d.x = clamp(d.x, 0, 99); d.y = clamp(d.y, 4, FIELD.height-4)
    }
  }

  function runRoutes(state: GameState, dt:number, play:'go'|'post'|'slant'|'run'){
    for (let i=0;i<state.receivers.length;i++){
      const r = state.receivers[i]
      if (play==='run'){ r.x += 0.5 }
      else if (play==='go'){ r.x += 0.9 }
      else if (play==='post'){ r.x += 0.8; r.y += (i===1?-0.12:0) }
      else if (play==='slant'){ r.x += 0.7; r.y += (i===2?0.12:(i===0?-0.12:0)) }
      r.x = clamp(r.x, 0, 99); r.y = clamp(r.y, 4, FIELD.height-4)
    }
  }

  function physics(dt:number){
    const st = stateRef.current; if (!st || st.paused) return
    st.clock -= dt; if (st.clock <= 0){ st.clock = 0; return endGame(st) }

    const c = controls.current

    if (!st.snapped){
      const sp = (st.qb.speed||3.2) * dt * 12 / (1/60)
      if (c.left) st.qb.x -= sp/10
      if (c.right) st.qb.x += sp/10
      if (c.up) st.qb.y -= sp/10
      if (c.down) st.qb.y += sp/10
      st.qb.x = clamp(st.qb.x, st.los-3, st.los+2)
      st.qb.y = clamp(st.qb.y, 6, FIELD.height-6)
      if (c.snap){ st.snapped = true; st.qb.hasBall = true; sfx.crowd() }
      if (c.cycle){ st.targetIndex = (st.targetIndex+1)%st.receivers.length; c.cycle = false }
      return
    }

    const sp = (st.qb.speed||3.2) * dt * 12 / (1/60)
    if (c.left) st.qb.x -= sp/10
    if (c.right) st.qb.x += sp/10
    if (c.up) st.qb.y -= sp/10
    if (c.down) st.qb.y += sp/10
    st.qb.x = clamp(st.qb.x, 0, 99)
    st.qb.y = clamp(st.qb.y, 4, FIELD.height-4)

    runRoutes(st, dt, selectedPlay)
    aiDefenders(st, dt)

    if (st.qb.hasBall && (c.passBullet || c.passLob)){
      const r = st.receivers[st.targetIndex]
      const dx = r.x - st.qb.x, dy = r.y - st.qb.y
      const bullet = c.passBullet && !c.passLob
      const lob = c.passLob && !c.passBullet
      const speed = bullet ? 0.45 : (lob ? 0.25 : 0.35)
      st.ball.x = st.qb.x; st.ball.y = st.qb.y
      st.ball.vx = dx * speed; st.ball.vy = dy * speed; st.ball.inAir = true
      st.qb.hasBall = false
      sfx.pass()
      c.passBullet = false; c.passLob = false
    }

    if (st.ball.inAir){
      st.ball.x += st.ball.vx * dt * 6
      st.ball.y += st.ball.vy * dt * 6

      for (const r of st.receivers){
        if (dist(r.x,r.y, st.ball.x,st.ball.y) < 2.2){
          st.qb.x = r.x; st.qb.y = r.y; st.qb.hasBall = true; st.ball.inAir = false
          sfx.catch()
          const gain = Math.max(0, Math.floor(r.x - st.los))
          advanceDown(st, gain)
          return
        }
      }
      for (const d of st.defenders){
        if (dist(d.x,d.y, st.ball.x,st.ball.y) < 1.8){
          sfx.tackle()
          st.los = Math.max(1, Math.floor(st.ball.x))
          switchPossession(st)
          return
        }
      }
      if (st.ball.x < 0 || st.ball.x > 100 || st.ball.y < 0 || st.ball.y > FIELD.height){
        incomplete(st); return
      }
    }

    for (const d of st.defenders){
      if (dist(d.x,d.y, st.qb.x,st.qb.y) < 1.8){
        sfx.tackle()
        const gain = Math.max(0, Math.floor(st.qb.x - st.los))
        advanceDown(st, gain)
        break
      }
    }
  }

  function advanceDown(st: GameState, gain:number){
    st.los += gain
    if (st.los >= 100){
      nextDrive(st, true); return
    }
    st.yardsToGo -= gain
    if (st.yardsToGo <= 0){
      st.down = 1; st.yardsToGo = 10; st.snapped = false; resetRoutes(st)
    } else {
      st.down += 1
      if (st.down > 4){
        switchPossession(st)
      } else {
        st.snapped = false; resetRoutes(st)
      }
    }
  }

  function incomplete(st: GameState){
    st.down += 1
    if (st.down > 4){ switchPossession(st) } else { st.snapped = false; resetRoutes(st) }
  }

  function loop(ts:number){
    const st = stateRef.current
    if (!st) return
    const dt = Math.min(0.1, (ts - lastTs.current)/1000); lastTs.current = ts
    if (!controls.current.pause) physics(dt)
    draw()
    if (running) requestAnimationFrame(loop)
  }

  function draw(){
    const st = stateRef.current; const canvas = canvasRef.current
    if (!st || !canvas) return
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#083b12'; ctx.fillRect(0,0,CANVAS_W,CANVAS_H)
    ctx.fillStyle = '#0d4d1c'; ctx.fillRect(0,0, 10*SCALE_X, CANVAS_H)
    ctx.fillRect(CANVAS_W - 10*SCALE_X,0, 10*SCALE_X, CANVAS_H)
    ctx.strokeStyle = '#e8f5e9'; ctx.lineWidth = 2; ctx.globalAlpha = 0.85
    for (let y=10; y<=90; y+=5){ const x = yardX(y); ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,CANVAS_H); ctx.stroke() }
    ctx.globalAlpha = 1
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    for (let y=11; y<=89; y++){ const x = yardX(y); for (const yy of [CANVAS_H*0.22, CANVAS_H*0.78]) ctx.fillRect(x-1, yy-2, 2, 4) }
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.setLineDash([8,6])
    ctx.beginPath(); ctx.moveTo(yardX(st.los), 0); ctx.lineTo(yardX(st.los), CANVAS_H); ctx.stroke(); ctx.setLineDash([])
    const drawPlayer = (p:Player, color:string)=>{ const ctx2 = ctx; ctx2.fillStyle=color; ctx2.beginPath(); ctx2.arc(yardX(p.x), yardY(p.y), 8, 0, Math.PI*2); ctx2.fill() }
    drawPlayer(st.qb, st.qb.color||'#fff')
    st.receivers.forEach((r,i)=>{ drawPlayer(r, i===st.targetIndex ? '#ffd100' : st.colors.home[1]) })
    st.defenders.forEach(d => drawPlayer(d, st.colors.away[0]))
    if (st.qb.hasBall || st.ball.inAir){ ctx.fillStyle = '#8b4513'; ctx.beginPath(); ctx.ellipse(yardX(st.ball.x), yardY(st.ball.y), 6, 4, 0, Math.PI*2); ctx.fill() }
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(10, 10, 380, 96)
    ctx.fillStyle = '#ffd100'; ctx.font = 'bold 16px system-ui'
    ctx.fillText(`Down: ${st.down}`, 16, 32)
    ctx.fillText(`To Go: ${st.yardsToGo}yd`, 110, 32)
    ctx.fillStyle = '#fff'
    ctx.fillText(`Poss: ${st.possession}`, 16, 54)
    const mm = String(Math.floor(st.clock/60)).padStart(2,'0')
    const ss = String(Math.floor(st.clock%60)).padStart(2,'0')
    ctx.fillText(`Q${st.quarter} ${mm}:${ss}`, 16, 72)
    ctx.fillText(`Play: ${selectedPlay.toUpperCase()} • Shell: ${st.shell.toUpperCase()}`, 16, 90)
  }

  function handleMobilePress(code:string, down:boolean){
    const fakeEvent = { code } as KeyboardEvent
    onKey(fakeEvent, down)
  }

  function startRecording(){
    const canvas = canvasRef.current
    if (!canvas) return
    const stream = canvas.captureStream(60)
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' })
    chunksRef.current = []
    rec.ondataavailable = e => { if (e.data.size>0) chunksRef.current.push(e.data) }
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: 'video/webm' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = 'hofn-highlight.webm'; a.click()
      URL.revokeObjectURL(url)
    }
    rec.start()
    recorderRef.current = rec
    setRecording(true)
  }
  function stopRecording(){
    recorderRef.current?.stop()
    setRecording(false)
  }

  const [hud, setHud] = useState({ hName: home.name, aName: away.name, hColor: home.colors[0], aColor: away.colors[0] })
  useEffect(()=>{
    setHud({ hName: home.name, aName: away.name, hColor: home.colors[0], aColor: away.colors[0] })
  },[homeIndex, awayIndex])

  return (
    <div>
      <header>
        <div className="logo">
          <Image alt="HOF Network" src="http://halloffame.network/wp-content/uploads/2025/04/cropped-HOF-Network-logo_stack.png" width={164} height={64} />
        </div>
        <div>
          <h1>HOF Network — Friday Night Legends (Tecmo-Style)</h1>
          <div className="legend">
            <span className="pill">Move: <span className="kbd">←</span> <span className="kbd">→</span> <span className="kbd">↑</span> <span className="kbd">↓</span></span>
            <span className="pill">Snap: <span className="kbd">S</span></span>
            <span className="pill">Pass (bullet): <span className="kbd">D</span></span>
            <span className="pill">Pass (lob): <span className="kbd">A</span></span>
            <span className="pill">Cycle Receiver: <span className="kbd">Q</span></span>
            <span className="pill">Pause: <span className="kbd">P</span></span>
            <span className="pill">Reset: <span className="kbd">R</span></span>
          </div>
        </div>
      </header>

      <div className="grid">
        <div className="card controls">
          {!locked && <>
            <label>Home Team</label>
            <select value={homeIndex} onChange={e=>setHomeIndex(+e.target.value)}>
              {TEAMS.map((t,i)=>(<option key={i} value={i}>{t.name}</option>))}
            </select>
            <label>Away Team</label>
            <select value={awayIndex} onChange={e=>setAwayIndex(+e.target.value)}>
              {TEAMS.map((t,i)=>(<option key={i} value={i}>{t.name}</option>))}
            </select>
            <div className="row">
              <div>
                <label>Game Length</label>
                <select value={len} onChange={e=>setLen(+e.target.value)}>
                  <option value={60}>Short (60s)</option>
                  <option value={120}>Standard (120s)</option>
                  <option value={180}>Extended (180s)</option>
                </select>
              </div>
              <div>
                <label>Playbook</label>
                <select value={selectedPlay} onChange={e=>setSelectedPlay(e.target.value as any)}>
                  <option value="go">Go (Verts)</option>
                  <option value="post">Post</option>
                  <option value="slant">Slant</option>
                  <option value="run">Draw (Run)</option>
                </select>
              </div>
            </div>
            <div className="row">
              <div>
                <label>Defense Shell</label>
                <select value={shell} onChange={e=>setShell(e.target.value as any)}>
                  <option value="cover3">Cover 3</option>
                  <option value="cover2">Cover 2</option>
                  <option value="man">Man</option>
                </select>
              </div>
            </div>
          </>}
          {locked && <div className="card">Season mode match-up locked.</div>}

          <div style={{height:8}} />
          <button onClick={initGame}>Kickoff</button>
          <div style={{height:12}} />

          <div className="row">
            {!recording ? <button onClick={startRecording}>Start Recording</button> : <button onClick={stopRecording}>Stop & Save Clip</button>}
          </div>

          <div className="card" style={{background:'rgba(255,255,255,.03)', borderRadius:12, marginTop:12}}>
            <strong>Tip:</strong> Pick play & shell pre‑snap. Snap <span className="kbd">S</span>, then <span className="kbd">D</span> for bullet or <span className="kbd">A</span> for lob. <span className="kbd">Q</span> cycles receivers.
          </div>
        </div>

        <div className="hud" style={{position:'relative'}}>
          <div className="scorebar">
            <div className="team-pill"><span className="team-swatch" style={{background:home.colors[0]}} /> <span>{home.name}</span> – <span>{homeScore}</span></div>
            <div className="team-pill">Live</div>
            <div className="team-pill"><span className="team-swatch" style={{background:away.colors[0]}} /> <span>{away.name}</span> – <span>{awayScore}</span></div>
          </div>

          <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H} aria-label="Football Field"></canvas>

          {showOverlay && (
            <div className="overlay">
              <div className="overlay-inner card">
                <h2>Press Kickoff to start</h2>
                <p>Choose a play and defense, then snap and execute. Touch controls appear on mobile. Use Start/Stop to capture a WebM highlight.</p>
              </div>
            </div>
          )}

          <MobileControls onPress={handleMobilePress} />
        </div>
      </div>

      <footer>Built for the Hall of Fame Network • v1.4.1 • © {new Date().getFullYear()}</footer>
    </div>
  )
}
