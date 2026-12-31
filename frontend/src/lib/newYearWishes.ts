export const NEW_YEAR_WISHES = [
  { icon: '✨', text: 'Yeni yılda kalbinin istediği güzellikler birer birer kapını çalsın.' },
  { icon: '🎄', text: 'Her günün huzurla başlasın, yüzünde güzel bir gülümsemeyle bitsin.' },
  { icon: '🌟', text: 'Emek verdiğin her şey bu yıl sana mutlulukla geri dönsün.' },
  { icon: '🎁', text: 'Beklemediğin güzel sürprizler yıl boyunca seni bulsun.' },
  { icon: '❄️', text: 'Yeni yıl sana ferahlık, içini ısıtan anlar ve bolca umut getirsin.' },
  { icon: '🎊', text: 'Kahkahaların çoğalsın, güzel anıların her güne yayılsın.' },
  { icon: '💫', text: 'Hayalini kurduğun başlangıçlar için cesaretin ve şansın hep yanında olsun.' },
  { icon: '🕊️', text: 'Sevdiklerinle birlikte sağlık, huzur ve sevgi dolu bir yıl geçir.' },
  { icon: '🌈', text: 'Zor günlerin ardından içini aydınlatan rengârenk güzellikler gelsin.' },
  { icon: '💖', text: 'Kendine gösterdiğin sevgi büyüsün, sana iyi gelen insanlar çoğalsın.' },
  { icon: '☀️', text: 'Her sabah yeni bir umutla uyanacağın güzel bir yıl senin olsun.' },
  { icon: '🍀', text: 'Şansın açık, yolun güzel, gönlün daima rahat olsun.' },
  { icon: '🎶', text: 'Bu yıl hayatının fon müziği neşeli şarkılar ve güzel haberler olsun.' },
  { icon: '🌷', text: 'Küçük mutluluklar kocaman sevinçlere dönüşsün.' },
  { icon: '🧡', text: 'Paylaştığın iyilik ve sıcaklık sana katlanarak geri dönsün.' },
  { icon: '🚀', text: 'Yeni yılda kendinle gurur duyacağın nice güzel adım at.' },
  { icon: '🌙', text: 'Gecelerin dingin, gündüzlerin keyifli, kalbin umutla dolu olsun.' },
  { icon: '🥂', text: 'Birlikte kutlayacağın, yıllar sonra bile gülümseyerek hatırlayacağın anlar biriktir.' },
  { icon: '🪄', text: 'Güzel bir tesadüf, doğru bir karşılaşma ve tam zamanında gelen bir fırsat seni bulsun.' },
  { icon: '💌', text: 'Bu yıl kendine ayırdığın her güzel an sana iyi gelsin.' },
] as const

export function randomNewYearWishIndex(previousIndex: number | null, random = Math.random): number {
  const count = NEW_YEAR_WISHES.length
  const index = Math.min(count - 1, Math.floor(random() * count))
  return index === previousIndex ? (index + 1) % count : index
}
