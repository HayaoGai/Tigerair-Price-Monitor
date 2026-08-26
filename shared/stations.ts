/**
 * 台灣虎航實際可售航線。
 * 本表由 appDailyPrices 端點逐一探測產生（回傳 amount > 0 者視為有效航線），
 * 而非人工抄寫，因此與訂位系統一致。虎航若開新航線，補一列即可。
 */
export interface Station {
  code: string
  zh: string
  en: string
  country: string
}

export const STATIONS: Station[] = [
  // 台灣
  { code: 'TPE', zh: '台北桃園', en: 'Taipei Taoyuan', country: '台灣' },
  { code: 'RMQ', zh: '台中', en: 'Taichung', country: '台灣' },
  { code: 'KHH', zh: '高雄', en: 'Kaohsiung', country: '台灣' },
  { code: 'TNN', zh: '台南', en: 'Tainan', country: '台灣' },
  // 日本
  { code: 'NRT', zh: '東京成田', en: 'Tokyo Narita', country: '日本' },
  { code: 'HND', zh: '東京羽田', en: 'Tokyo Haneda', country: '日本' },
  { code: 'KIX', zh: '大阪關西', en: 'Osaka Kansai', country: '日本' },
  { code: 'NGO', zh: '名古屋中部', en: 'Nagoya Chubu', country: '日本' },
  { code: 'FUK', zh: '福岡', en: 'Fukuoka', country: '日本' },
  { code: 'CTS', zh: '札幌新千歲', en: 'Sapporo New Chitose', country: '日本' },
  { code: 'HKD', zh: '函館', en: 'Hakodate', country: '日本' },
  { code: 'SDJ', zh: '仙台', en: 'Sendai', country: '日本' },
  { code: 'KMQ', zh: '小松', en: 'Komatsu', country: '日本' },
  { code: 'OKJ', zh: '岡山', en: 'Okayama', country: '日本' },
  { code: 'YGJ', zh: '米子', en: 'Yonago', country: '日本' },
  { code: 'OIT', zh: '大分', en: 'Oita', country: '日本' },
  { code: 'OKA', zh: '沖繩那霸', en: 'Okinawa Naha', country: '日本' },
  { code: 'ISG', zh: '石垣島', en: 'Ishigaki', country: '日本' },
  // 韓國
  { code: 'ICN', zh: '首爾仁川', en: 'Seoul Incheon', country: '韓國' },
  { code: 'PUS', zh: '釜山', en: 'Busan', country: '韓國' },
  { code: 'CJU', zh: '濟州', en: 'Jeju', country: '韓國' },
  // 越南
  { code: 'DAD', zh: '峴港', en: 'Da Nang', country: '越南' },
]

export const STATION_MAP: Record<string, Station> = Object.fromEntries(
  STATIONS.map((s) => [s.code, s]),
)

export function stationLabel(code: string): string {
  const s = STATION_MAP[code]
  return s ? `${s.zh} (${code})` : code
}
