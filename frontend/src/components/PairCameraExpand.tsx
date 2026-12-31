import { useEffect, useRef, useState, type ReactNode } from 'react'

export function PairCameraExpand({ stream, name, mirror, video }: { stream: MediaStream; name: string; mirror: boolean; video: ReactNode }) {
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (!dialog) return
    const tracks = stream.getVideoTracks()
    if (!tracks.some((track) => track.readyState === 'live')) {
      setOpen(false)
      return
    }
    dialog.showModal()
    const close = () => setOpen(false)
    tracks.forEach((track) => track.addEventListener('ended', close))
    return () => {
      tracks.forEach((track) => track.removeEventListener('ended', close))
      if (dialog.open) dialog.close()
    }
  }, [open, stream])

  return <>
    <button type="button" className="pair-camera-expand" aria-label={`${name} kamera görüntüsünü büyüt`}
      title="Kamera görüntüsünü büyüt" onClick={() => setOpen(true)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
      </svg>
    </button>
    {open && <dialog ref={dialogRef} className="pair-camera-dialog" aria-label={`${name} kamera görüntüsü`}
      onCancel={(event) => { event.preventDefault(); setOpen(false) }} onClose={() => setOpen(false)}>
      <header>
        <strong>{name}</strong>
        <button type="button" autoFocus onClick={() => setOpen(false)} aria-label="Büyütülmüş görüntüyü kapat">×</button>
      </header>
      <div className={`pair-camera-dialog-video${mirror ? ' self' : ''}`}>
        {video}
      </div>
    </dialog>}
  </>
}
