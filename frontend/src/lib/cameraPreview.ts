export type CameraFacing = 'user' | 'environment'

export class CameraPreview {
  private stream: MediaStream | null = null
  private generation = 0
  private readonly getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>

  constructor(getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>) {
    this.getUserMedia = getUserMedia
  }

  current() {
    return this.stream
  }

  async open(facing: CameraFacing, exact = false): Promise<MediaStream | null> {
    const generation = ++this.generation
    const previous = this.stream
    const constraints: MediaStreamConstraints = { video: { facingMode: exact ? { exact: facing } : { ideal: facing } } }
    let stream: MediaStream
    try {
      stream = await this.getUserMedia(constraints)
    } catch (error) {
      if (generation !== this.generation) return null
      if (!previous || !(error instanceof DOMException) || !['NotReadableError', 'AbortError'].includes(error.name)) throw error

      const settings = previous.getVideoTracks()[0]?.getSettings()
      previous.getTracks().forEach((track) => track.stop())
      this.stream = null
      try {
        stream = await this.getUserMedia(constraints)
      } catch (switchError) {
        if (generation !== this.generation) return null
        try {
          const restored = await this.getUserMedia({
            video: settings?.deviceId
              ? { deviceId: { exact: settings.deviceId } }
              : { facingMode: { ideal: settings?.facingMode ?? 'user' } },
          })
          if (generation !== this.generation) restored.getTracks().forEach((track) => track.stop())
          else this.stream = restored
        } catch {
          throw new Error('Kamera değiştirilemedi ve önceki kamera yeniden açılamadı.')
        }
        throw switchError
      }
    }
    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => track.stop())
      return null
    }
    if (stream.getVideoTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop())
      throw new Error('Kamera görüntüsü alınamadı.')
    }
    this.stream = stream
    previous?.getTracks().forEach((track) => track.stop())
    return stream
  }

  take(): MediaStream | null {
    this.generation++
    const stream = this.stream
    this.stream = null
    return stream
  }

  close() {
    this.generation++
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
  }
}
