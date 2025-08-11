
'use client'
import React from 'react'

type Props = { onPress: (key: string, down: boolean)=>void }

export default function MobileControls({ onPress }: Props){
  const Btn = ({label, code}:{label:string;code:string}) => (
    <div
      className="btn"
      onPointerDown={(e)=>{ e.preventDefault(); onPress(code,true) }}
      onPointerUp={(e)=>{ e.preventDefault(); onPress(code,false) }}
      onPointerCancel={(e)=>{ e.preventDefault(); onPress(code,false) }}
      role="button" aria-label={label}
    >{label}</div>
  )

  return (
    <div className="mobile-controls">
      <div className="cluster">
        <div />
        <Btn label="↑" code="ArrowUp" />
        <div />
        <Btn label="←" code="ArrowLeft" />
        <div />
        <Btn label="→" code="ArrowRight" />
        <div />
        <Btn label="↓" code="ArrowDown" />
        <div />
      </div>
      <div className="right-controls">
        <Btn label="Snap" code="KeyS" />
        <Btn label="Bullet" code="KeyD" />
        <Btn label="Lob" code="KeyA" />
        <Btn label="Cycle" code="KeyQ" />
      </div>
    </div>
  )
}
