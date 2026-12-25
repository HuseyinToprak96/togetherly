import { Avatar } from '../lib/Avatar'
import { Icon } from './Icons'

const previewGuests = [
  { avatarId: 'star-owl', name: 'Luna' },
  { avatarId: 'cloud-dragon', name: 'Mavi' },
]

export function VoiceRoomPreview({ avatarId, name }: { avatarId?: string | null; name: string }) {
  return (
    <section className="voice-avatar-preview" aria-label="Ses odası avatar önizlemesi">
      <header>
        <div>
          <h4>Ses odasında böyle görünür</h4>
          <p>Bir koltuğa oturduğunda avatarın öne çıkar.</p>
        </div>
        <span className="voice-avatar-preview-count">3 kişi · ses açık</span>
      </header>
      <div className="voice-avatar-preview-stage">
        <article className="voice-avatar-preview-card current">
          <div className="voice-avatar-preview-art">
            <Avatar avatarId={avatarId} name={name} />
            <span className="voice-avatar-preview-mic" role="img" aria-label="Mikrofon açık"><Icon name="microphone" /></span>
          </div>
          <strong>{name || 'Sen'}</strong>
          <small>Sen · Mikrofon açık</small>
        </article>
        {previewGuests.map((guest) => (
          <article className="voice-avatar-preview-card" key={guest.avatarId}>
            <div className="voice-avatar-preview-art">
              <Avatar avatarId={guest.avatarId} name={guest.name} />
              <span className="voice-avatar-preview-mic" role="img" aria-label="Mikrofon açık"><Icon name="microphone" /></span>
            </div>
            <strong>{guest.name}</strong>
            <small>Mikrofon açık</small>
          </article>
        ))}
      </div>
    </section>
  )
}
