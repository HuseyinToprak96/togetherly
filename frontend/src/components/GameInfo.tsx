import './GameInfo.css'

const instructions = {
  batak: {
    title: 'Eşli Batak nasıl oynanır?',
    rules: [
      'Dört oyuncu iki takıma ayrılır; eşler karşılıklı oturur.',
      'İhalede en az 8 el almayı vaat et. En yüksek ihaleyi alan koz rengini seçer.',
      'Sırandaki renkten kartın varsa o renkten oyna; mümkünse yerdeki en yüksek kartı geç.',
      '13 el sonunda ihale ekibinin aldığı el sayısına göre takım puanı hesaplanır. Beş el oynanır.',
    ],
  },
  pisti: {
    title: 'Eşli Pişti nasıl oynanır?',
    rules: [
      'Oyun iki veya dört kişiyle oynanır. Başlangıçta yere üçü kapalı, biri açık dört kart konur.',
      'Sıranda bir kartı ortaya at. Yerdeki son kartla aynı değerde kart atarsan ortadaki kartları alırsın.',
      'Vale yerdeki kartların tamamını alır ama Pişti sayılmaz. Tek kartı başka bir aynı değerli kartla almak Pişti sayılır.',
      'Aldığınız kartlar takımınızın puanına eklenir; deste bitince en yüksek puanlı takım kazanır.',
    ],
  },
  drawguess: {
    title: 'Çiz & Tahmin Et nasıl oynanır?',
    rules: [
      'Sırası gelen oyuncu gizli kelimeyi çizerek anlatır; kelimeyi yalnızca çizen görür.',
      'Takım arkadaşı çizimi izler ve kelimeyi tahmin eder.',
      'Harf, sayı veya kelime yazmadan çiz. Doğru tahmin takıma puan kazandırır.',
    ],
  },
  quiz: {
    title: 'Takım Bilgi Yarışı nasıl oynanır?',
    rules: [
      'Sırası gelen oyuncu çoktan seçmeli soruyu yanıtlar.',
      'Her yarışmada 20 soru sorulur; her takım 10 soru yanıtlar.',
      'Doğru yanıt takımına puan kazandırır; sıradaki soru diğer oyuncuya geçer.',
      'Sorular tamamlandığında en yüksek takım puanı kazanır.',
    ],
  },
  ludo: {
    title: 'Takım Ludo nasıl oynanır?',
    rules: [
      'Dört oyuncu iki takım halinde oynar; eşler karşılıklı oturur.',
      '6 atınca yeni taşını oyuna çıkar. Zar kadar ilerle ve rakip taşını yakalayarak başlangıca gönder.',
      'Güvenli karedeki taşlar yakalanmaz. Takım arkadaşınla birlikte taşlarını bitişe ulaştır.',
    ],
  },
  wordchain: {
    title: 'Kelime Zinciri nasıl oynanır?',
    rules: [
      'Sıradaki kelime, ekranda gösterilen son harfle başlamalıdır.',
      'Kelimeyi gönder. Yerel Türkçe sözlükte olmayan veya daha önce oynanan kelimeler kabul edilmez.',
      'Geçerli her kelime takımına puan kazandırır; sıra iki takım arasında ilerler.',
    ],
  },
} as const

type Props = { game: keyof typeof instructions }

export function GameInfo({ game }: Props) {
  const info = instructions[game]
  return <details className="game-info">
    <summary aria-label={`${info.title} oyun kuralları`}>
      <span aria-hidden="true">ⓘ</span><span className="game-info-label">Nasıl oynanır?</span>
    </summary>
    <div className="game-info-popover" role="region" aria-label={info.title}>
      <strong>{info.title}</strong>
      <ol>{info.rules.map((rule) => <li key={rule}>{rule}</li>)}</ol>
    </div>
  </details>
}
