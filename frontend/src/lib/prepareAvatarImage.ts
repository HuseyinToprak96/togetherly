const maximumBytes = 1024 * 1024
const maximumDimension = 2048
const supportedTypes = ['image/png', 'image/jpeg', 'image/webp']

export async function prepareAvatarImage(file: File): Promise<File> {
  if (!supportedTypes.includes(file.type) || file.size === 0)
    throw new Error('PNG, JPEG veya WebP biçiminde geçerli bir görsel seç.')

  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Görsel açılamadı. Başka bir dosya seç.'))
      image.src = url
    })
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (!width || !height) throw new Error('Görselin boyutları okunamadı.')
    if (file.size <= maximumBytes && width <= maximumDimension && height <= maximumDimension) return file

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Görsel hazırlanamadı. Başka bir tarayıcıyla tekrar dene.')
    let scale = Math.min(1, maximumDimension / Math.max(width, height))
    while (true) {
      canvas.width = Math.max(1, Math.floor(width * scale))
      canvas.height = Math.max(1, Math.floor(height * scale))
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.95, 0.9, 0.85, 0.8]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
        if (!blob) throw new Error('Görsel hazırlanamadı. Başka bir görsel dene.')
        if (blob.size > 0 && blob.size <= maximumBytes && supportedTypes.includes(blob.type)) {
          const extension = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
          return new File([blob], `avatar.${extension}`, { type: blob.type })
        }
      }
      if (canvas.width === 1 && canvas.height === 1)
        throw new Error('Görsel uygun boyuta küçültülemedi. Başka bir görsel dene.')
      scale *= 0.9
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
